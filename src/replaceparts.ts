/** Post-assemble edits of a recorded parts set, with byte-bound lineage. */
import { lstatSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { measureRecomposite, recomposite, recompositeRecord, type PlacedPart } from './assemble.ts';
import { CUT_MATERIAL_SOURCES } from './cutmaterial.ts';
import { readMaterialSources, writeMaterialSources } from './cutmaterialio.ts';
import { alphaSupport } from './depthmaps.ts';
import { depthReading, depthSheetProblems, extendDepthSilhouette, readSourceDepth } from './depthsheets.ts';
import { decodeEditedPart, editedPartReceiptProblem, editedPixelChanged, editedPixelCounts, removedOpaqueRegions, type EditedPartReceipt } from './editedparts.ts';
import { foldName, PartsError, refuseIfAny, type Problem } from './errors.ts';
import { CORE_ALPHA, OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { declaredPartsFiles, depthImageReference, partImageReference, readParts, sourceStateMapReference, VISIBILITY_KEYS, type PartRecord, type PartsFile } from './parts.ts';
import { checkPartsStage } from './partscheck.ts';
import { partsSha256, readRegularFile, withinPartsPath, type PartsInventoryRow } from './partsfiles.ts';
import { receiptObject } from './receiptproducer.ts';
import { captureReplacementTree, digestReplacementInventory, readBoundReplacementFile, readReplacementRecord, replacementRecordPath,
  REPLACEMENT_HISTORICAL_FIELDS, REPLACEMENT_RECORD_PATH, REPLACEMENT_RECORD_SPEC, type ReplacementRecord, type ReplacementRow } from './replacementrecord.ts';
import { opaqueCount } from './rig.ts';
import { decodePngBytes, encodePngBytes } from './raster/png.ts';
import { newRaster, type Raster } from './raster/types.ts';
import { SOURCE_COVER_FILE } from './sourcecover.ts';
import { encodeSourceStateMap, readSourceStateMap, SOURCE_STATE, sourceStateCounts } from './sourcestates.ts';

type Inventory = ReadonlyMap<string, PartsInventoryRow>;
type Box = [number, number, number, number];
interface Edit { box: unknown; receipt: EditedPartReceipt; bytes: Uint8Array; image: Raster }
type PendingEdit = Pick<Edit, 'box' | 'receipt'> & Partial<Pick<Edit, 'bytes' | 'image'>>;
interface PreparedEdit extends Edit {
  part: PartRecord;
  old: Raster;
  changed: Uint8Array;
  sourceStates?: Uint8Array;
  row: ReplacementRow;
}

function fail(code: string, object: string, detail: string): never {
  throw new PartsError([{ code, object, detail }]);
}

function lstatIfPresent(path: string): ReturnType<typeof lstatSync> | undefined {
  try { return lstatSync(path); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

/** Pin an existing path to its real parent and refuse a linked leaf. */
function inputPath(path: string, directory: boolean): string {
  const full = resolve(path);
  const object = directory ? '--parts' : '--edits';
  const stat = lstatIfPresent(full);
  if (stat === undefined || !(directory ? stat.isDirectory() : stat.isFile())) {
    fail('REPLACE_PART_INPUT', object, `requires a readable regular ${directory ? 'directory' : 'file'}`);
  }
  return realpathSync(full);
}

function prospectivePath(path: string): string {
  const stat = lstatIfPresent(path);
  if (stat !== undefined) {
    if (!stat.isDirectory()) fail('REPLACE_PART_OUTPUT', '--out', 'requires regular directory ancestors');
    return realpathSync(path);
  }
  return join(prospectivePath(dirname(path)), basename(path));
}

function scopedEditPath(root: string, path: string, file: boolean): string {
  if (isAbsolute(path) || /[\\\0]/.test(path) || /^[A-Za-z]:/.test(path)) throw new Error('requires a scoped relative path');
  let current = root;
  for (const segment of path.split('/')) {
    if (segment === '.' || segment === '') continue;
    if (segment === '..') throw new Error('requires a path inside the edits directory');
    current = join(current, segment);
    const stat = lstatIfPresent(current);
    if (stat === undefined || stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) throw new Error('requires a regular path without symlinks');
  }
  const stat = lstatIfPresent(current);
  if (stat === undefined || !(file ? stat.isFile() : stat.isDirectory())) throw new Error(`requires a regular ${file ? 'file' : 'directory'}`);
  return current;
}

function loadEdits(path: string): { grid: unknown; edits: PendingEdit[]; problems: Problem[] } {
  let raw: unknown;
  try { raw = JSON.parse(readRegularFile(path).toString('utf8')); }
  catch { return fail('REPLACE_PART_RECEIPT', '--edits', 'requires a readable JSON edits file'); }
  if (!receiptObject(raw) || Object.keys(raw).sort().join(',') !== 'dir,edits,rig_size' || typeof raw.dir !== 'string' ||
      raw.dir.trim() === '' || !Array.isArray(raw.edits) || raw.edits.length === 0) {
    return fail('REPLACE_PART_RECEIPT', '--edits', 'requires rig_size, a relative dir, and a nonempty edits array');
  }
  let home: string;
  try { home = scopedEditPath(dirname(path), raw.dir, false); }
  catch { return fail('REPLACE_PART_RECEIPT', '--edits dir', 'requires a regular directory inside the edits file directory, without symlinks'); }
  const edits: PendingEdit[] = [], problems: Problem[] = [], seen = new Set<string>();
  for (const [index, row] of raw.edits.entries()) {
    const receipt = receiptObject(row) ? row.receipt : undefined;
    const label = receiptObject(receipt) && typeof receipt.part === 'string' ? receipt.part : `edits[${index}]`;
    const reject = (detail: string): void => { problems.push(receiptProblem(label, detail)); };
    const invalid = editedPartReceiptProblem(receipt);
    if (!receiptObject(row) || Object.keys(row).some(key => key !== 'box' && key !== 'receipt') || invalid !== undefined) {
      reject(invalid ?? 'unexpected edit row field');
      continue;
    }
    const valid = receipt as EditedPartReceipt;
    if (seen.has(valid.part)) { reject('duplicate receipt'); continue; }
    seen.add(valid.part);
    const pending: PendingEdit = { box: row.box, receipt: valid };
    edits.push(pending);
    if (valid.sha256 === valid.from_sha256) { reject('replacement and source sha256 are identical'); continue; }
    let bytes: Uint8Array;
    try { bytes = readRegularFile(scopedEditPath(home, valid.file, true)); }
    catch { reject(`file ${JSON.stringify(valid.file)} is unreadable or outside dir`); continue; }
    const decoded = decodeEditedPart(bytes, valid);
    if ('kind' in decoded) { reject(decoded.detail); continue; }
    pending.image = decoded.image;
    pending.bytes = bytes;
  }
  return { grid: raw.rig_size, edits, problems };
}

function receiptProblem(part: string, detail: string): Problem {
  return { code: 'REPLACE_PART_RECEIPT', object: `part "${part}"`,
    detail: `found ${detail} — required one valid receipt binding the part and both PNG SHA-256 values` };
}

function prepareEdits(file: PartsFile, inventory: Inventory, edits: ReturnType<typeof loadEdits>, images: ReadonlyMap<string, Raster>): Map<string, PreparedEdit> {
  const prepared = new Map<string, PreparedEdit>();
  for (const edit of edits.edits) {
    const part = file.parts.find(p => p.name === edit.receipt.part);
    if (part === undefined) {
      edits.problems.push({ code: 'REPLACE_PART_UNKNOWN', object: `part "${edit.receipt.part}"`,
        detail: 'found no source entry — required a named source part' });
      continue;
    }
    const path = partImageReference(part).path;
    const actual = inventory.get(path)?.sha256;
    if (actual !== edit.receipt.from_sha256) edits.problems.push(receiptProblem(part.name, `source PNG sha256 ${actual ?? 'missing'}, receipt from_sha256 ${edit.receipt.from_sha256}`));
    const old = images.get(part.name)!;
    const { image, bytes } = edit, box: Box = [part.x, part.y, part.w, part.h];
    const same = (a: unknown, b: number[]): boolean => Array.isArray(a) && a.length === b.length && b.every((n, i) => a[i] === n);
    if ((image !== undefined && (image.width !== old.width || image.height !== old.height)) ||
        !same(edit.box, box) || !same(edits.grid, file.rig_size)) {
      edits.problems.push({ code: 'REPLACE_PART_GRID', object: `part "${part.name}"`,
        detail: `found PNG ${image === undefined ? 'unavailable' : `${image.width}x${image.height}`}, box ${JSON.stringify(edit.box) ?? 'absent'}, rig ${JSON.stringify(edits.grid)} — required PNG ${part.w}x${part.h}, box ${JSON.stringify(box)}, rig ${JSON.stringify(file.rig_size)}` });
      continue;
    }
    if (image === undefined || bytes === undefined) continue;
    const counts = editedPixelCounts(), removed = new Uint8Array(part.w * part.h), changed = new Uint8Array(removed.length);
    for (let p = 0; p < changed.length; p++) if (editedPixelChanged(old, image, p, counts, removed)) changed[p] = 1;
    if (counts.removed_opaque_px > 0) counts.removed_opaque_regions = removedOpaqueRegions(removed, part.w, part.h);
    prepared.set(part.name, { ...edit, part, image, bytes, old, changed, row: { part: part.name, receipt: edit.receipt, ...counts } });
  }
  refuseIfAny(edits.problems);
  return prepared;
}

function neighbourProblem(part: string, neighbour: string, dependency: string, state: 'changed' | 'unverifiable', location: string): Problem {
  return { code: 'REPLACE_PART_NEIGHBOUR', object: `part "${part}", neighbour "${neighbour}"`,
    detail: `found ${dependency} ${state} at ${location} — required unchanged retained derivation` };
}

function firstChanged(edit: PreparedEdit, box?: Box): string | undefined {
  for (let p = 0; p < edit.changed.length; p++) {
    if (!edit.changed[p] || Math.max(edit.old.data[p * 4 + 3], edit.image.data[p * 4 + 3]) === 0) continue;
    const x = edit.part.x + p % edit.part.w, y = edit.part.y + Math.floor(p / edit.part.w);
    if (box === undefined || (x >= box[0] && y >= box[1] && x < box[0] + box[2] && y < box[1] + box[3])) return `(${x}, ${y})`;
  }
  return undefined;
}

function overlapChange(back: PartRecord, backImage: Raster, front: PreparedEdit): { at: string; state: 'changed' | 'unverifiable' } | undefined {
  const oldEvidence = back.source_overlaps?.find(row => row.front === front.part.name);
  const x0 = Math.max(back.x, front.part.x), y0 = Math.max(back.y, front.part.y);
  const x1 = Math.min(back.x + back.w, front.part.x + front.part.w), y1 = Math.min(back.y + back.h, front.part.y + front.part.h);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const b = (y - back.y) * back.w + x - back.x, f = (y - front.part.y) * front.part.w + x - front.part.x;
    if (backImage.data[b * 4 + 3] <= OPAQUE_ALPHA_ABOVE || !front.changed[f]) continue;
    const before = front.old.data[f * 4 + 3] > OPAQUE_ALPHA_ABOVE;
    const after = front.image.data[f * 4 + 3] > OPAQUE_ALPHA_ABOVE;
    if (before !== after) return { at: `(${x}, ${y})`, state: 'changed' };
    if (before && (front.sourceStates?.[f] !== SOURCE_STATE.unrecorded || oldEvidence === undefined || oldEvidence.native_samples !== undefined)) {
      return { at: `(${x}, ${y})`, state: 'unverifiable' };
    }
  }
  return undefined;
}

function guardNeighbours(file: PartsFile, images: ReadonlyMap<string, Raster>, edits: ReadonlyMap<string, PreparedEdit>): void {
  const problems: Problem[] = [];
  for (const [i, part] of file.parts.entries()) {
    const edit = edits.get(part.name);
    if (edit === undefined || edit.row.changed_px === 0) continue;
    // A retained back row owns the overlap census, including its declared empty list.
    for (const back of file.parts.slice(0, i)) {
      if (back.source_overlaps === undefined || edits.get(back.name)?.row.changed_px) continue;
      const impact = overlapChange(back, images.get(back.name)!, edit);
      if (impact !== undefined) problems.push(neighbourProblem(part.name, back.name, 'source overlap', impact.state, impact.at));
    }
    const at = firstChanged(edit);
    if (at === undefined) continue;
    const lineage = (p: PartRecord): string => p.cut_from ?? p.limb?.of ?? p.name;
    for (const other of file.parts) {
      if (other.name === part.name || edits.get(other.name)?.row.changed_px) continue;
      const cut = (lineage(part) === lineage(other) && (part.cut_from !== undefined || other.cut_from !== undefined)) ||
        file.cut_ownership?.some(row => (row.from === lineage(part) && row.into === other.name) ||
          (row.from === lineage(other) && row.into === part.name));
      if (cut) problems.push(neighbourProblem(part.name, other.name, 'cut ownership', 'unverifiable', at));
      if (other.fringe_pushed_back?.some(r => r.part === part.name)) {
        // The aggregate names a holder at an originally cleared fringe texel.
        // Newly supported texels could not have held that original fringe.
        const lostSupport = edit.changed.some((changed, p) => changed !== 0 &&
          edit.old.data[p * 4 + 3] >= CORE_ALPHA && edit.image.data[p * 4 + 3] < CORE_ALPHA);
        if (lostSupport) problems.push(neighbourProblem(part.name, other.name, 'fringe holder', 'unverifiable', at));
      }
      if (part.limb === undefined || other.limb === undefined || part.limb.of !== other.limb.of) continue;
      const capAt = [part.limb.cap, other.limb.cap].flatMap(cap => cap === undefined ? [] : [firstChanged(edit, cap.box)]).find(where => where !== undefined);
      if (capAt !== undefined || part.limb.hybrid !== undefined || part.limb.band !== undefined ||
          other.limb.hybrid !== undefined || other.limb.band !== undefined) {
        problems.push(neighbourProblem(part.name, other.name, 'limb cap or band', 'unverifiable', capAt ?? at));
      }
    }
    for (const alt of file.alternates ?? []) {
      if (alt.parts !== undefined && !alt.hides?.includes(part.name) && !alt.records.some(p => p.name === part.name)) {
        problems.push(neighbourProblem(part.name, alt.name, 'alternate recomposite with inherited base art', 'unverifiable', at));
      }
    }
  }
  refuseIfAny(problems);
}

function readArt(root: string, inventory: Inventory, part: PartRecord, set?: string): Raster {
  const path = partImageReference(part, set).path;
  let image: Raster;
  try { image = decodePngBytes(readBoundReplacementFile(root, inventory, path), path); }
  catch (error) {
    if (error instanceof PartsError) throw error;
    return fail('REPLACE_PART_INPUT', path, 'requires a decodable source PNG');
  }
  const opaque = opaqueCount(image);
  if (image.width !== part.w || image.height !== part.h || opaque !== part.opaque_px) {
    fail('REPLACE_PART_INPUT', path, `PNG ${image.width}x${image.height} with ${opaque} opaque pixels does not match parts.json's ${part.w}x${part.h} box and ${part.opaque_px} opaque pixels`);
  }
  return image;
}

function sourceStates(part: PartRecord, target: PartRecord, edit: PreparedEdit, writes: Map<string, Uint8Array>): void {
  if (part.source_state_map === undefined || edit.sourceStates === undefined) {
    delete target.source_visibility;
    return;
  }
  const codes = edit.sourceStates.slice();
  let changedSourceMembership = false;
  for (let p = 0; p < codes.length; p++) if (edit.changed[p]) {
    if (codes[p] !== SOURCE_STATE.none) changedSourceMembership = true;
    codes[p] = edit.image.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE ? SOURCE_STATE.unrecorded : SOURCE_STATE.none;
  }
  const { bytes, sha256 } = encodeSourceStateMap(codes, part.w, part.h);
  target.source_visibility = {
    source_layers: changedSourceMembership ? [] : part.source_visibility!.source_layers,
    ...sourceStateCounts(codes),
  };
  target.source_state_map = { ...part.source_state_map, sha256 };
  if (sha256 !== part.source_state_map.sha256) writes.set(sourceStateMapReference(part.source_state_map).path, bytes);
}

function numericDepthBinding(report: unknown, edit: PreparedEdit, sha: string): boolean {
  return receiptObject(report) && report.spec === 'rig-parts-depth-report/1' && report.alpha === 128 &&
    Array.isArray(report.parts) && report.parts.some(row => receiptObject(row) && row.part === edit.part.name && row.sheetSha256 === sha &&
      edit.part.depth?.sources.some(source => source.sha256 === row.mapSha256));
}

function rederiveDepth(root: string, inventory: Inventory, edit: PreparedEdit, target: PartRecord, writes: Map<string, Uint8Array>, report: unknown, prior?: ReplacementRecord): void {
  const ref = edit.part.depth;
  if (ref === undefined) return;
  const path = depthImageReference(ref).path;
  const source = readSourceDepth(join(root, path), edit.old, null);
  if (source.sha256 !== inventory.get(path)?.sha256) fail('REPLACE_PART_INPUT', path, 'depth sheet changed after reading the source inventory');
  const previous = prior?.replaced.find(row => row.part === edit.part.name)?.depth;
  const registered = previous?.sha256 === source.sha256 && previous.support !== undefined ? previous.support === 'alpha-at-least-128' :
    numericDepthBinding(report, edit, source.sha256) || ref.sources.every(s => s.image.toLowerCase().endsWith('.json'));
  const support = registered ? 'alpha-at-least-128' : 'alpha-nonzero';
  const mask = (image: Raster): Uint8Array => registered ? alphaSupport(image) :
    Uint8Array.from({ length: edit.changed.length }, (_, p) => Number(image.data[p * 4 + 3] > 0));
  const oldSupport = mask(edit.old), newSupport = mask(edit.image);
  let sheet = source.pixels, hash = source.sha256;
  const reseeded = oldSupport.some((value, p) => value !== newSupport[p]);
  if (reseeded) {
    const seeds = newRaster(edit.part.w, edit.part.h);
    let surviving = 0;
    for (let p = 0; p < oldSupport.length; p++) if (oldSupport[p] && newSupport[p]) {
      seeds.data[p * 4 + 3] = 255;
      surviving++;
    }
    if (surviving === 0) fail('REPLACE_PART_DEPTH_SUPPORT', `part "${edit.part.name}"`,
      'found zero surviving depth seeds — required shared old and new depth support');
    sheet = extendDepthSilhouette(source.pixels, seeds);
    refuseIfAny(depthSheetProblems(sheet, [edit.part.w, edit.part.h], path));
    if (sheet.data.some((pixel, i) => pixel !== source.pixels.data[i])) {
      const bytes = encodePngBytes(sheet);
      hash = partsSha256(bytes);
      writes.set(path, bytes);
    }
  }
  // Transported source readings describe the original input sheet. A registered
  // map's one reading is of the emitted sheet and must follow the changed art.
  const reading = depthReading(sheet, edit.image, registered ? ref.sources[0].reading.orderingMedian : null);
  if (registered) target.depth = { ...ref, sources: ref.sources.map((s, i) => i === 0 ? { ...s, reading } : s) };
  edit.row.depth = { from_sha256: source.sha256, sha256: hash, reseeded, support, reading };
}

function deriveManifest(root: string, inventory: Inventory, file: PartsFile, images: ReadonlyMap<string, Raster>, edits: ReadonlyMap<string, PreparedEdit>, writes: Map<string, Uint8Array>, prior?: ReplacementRecord): PartsFile {
  const optionalReport = 'depth-report.json';
  let depthReport: unknown;
  if (inventory.has(optionalReport) && [...edits.values()].some(edit => edit.part.depth !== undefined)) {
    const bytes = readBoundReplacementFile(root, inventory, optionalReport);
    try { depthReport = JSON.parse(bytes.toString('utf8')); }
    catch { /* An unrecognized report supplies no producer binding. */ }
  }

  const parts = file.parts.map(part => {
    const edit = edits.get(part.name);
    if (edit === undefined) return part;
    const target = { ...part };
    writes.set(partImageReference(part).path, edit.bytes);
    if (edit.row.changed_px > 0) {
      target.assembly_opaque_px ??= part.opaque_px;
      target.opaque_px = opaqueCount(edit.image);
      const historical = Object.fromEntries(REPLACEMENT_HISTORICAL_FIELDS.flatMap(key => part[key] === undefined ? [] : [[key, part[key]]]));
      if (Object.keys(historical).length > 0) edit.row.historical = historical;
      for (const key of VISIBILITY_KEYS) delete target[key];
      delete target.painting_extension_px;
      // depth-apply still consumes authored-unit declarations here. The original
      // value census remains scoped by assembly_opaque_px in this case.
      if (target.provenance?.depth === undefined) delete target.provenance;
      delete target.taken_layers;
      delete target.fringe_pushed_back;
      delete target.source_overlaps;
      sourceStates(part, target, edit, writes);
    }
    rederiveDepth(root, inventory, edit, target, writes, depthReport, prior);
    return target;
  });
  const result: PartsFile = { ...file, parts };
  if (file.recomposite !== undefined && [...edits.values()].some(edit => firstChanged(edit) !== undefined)) {
    if (file.painting_in_rig === undefined) {
      if (file.scene !== undefined) fail('REPLACE_PART_INPUT', 'scene recomposite', 'requires a bound painting_in_rig to preserve the declared figure comparison');
      delete result.recomposite;
    } else {
      const [w, h] = file.rig_size, path = file.painting_in_rig.path;
      const painting = decodePngBytes(readBoundReplacementFile(root, inventory, path), path);
      const inside = file.scene === undefined ? null : readFigure(root, inventory, file.scene.figure_mask, file.scene.figure_px, w, h);
      const placed: PlacedPart[] = parts.map(record => ({ record, image: edits.get(record.name)?.image ?? images.get(record.name)! }));
      result.recomposite = recompositeRecord(measureRecomposite(recomposite(placed, w, h), painting, placed, inside));
    }
  }
  return result;
}

function readFigure(root: string, inventory: Inventory, path: string, expected: number, w: number, h: number): Uint8Array {
  const raster = decodePngBytes(readBoundReplacementFile(root, inventory, path), path);
  if (raster.width !== w || raster.height !== h) fail('REPLACE_PART_INPUT', path, `requires a scene mask on the recorded ${w}x${h} rig grid`);
  const mask = new Uint8Array(w * h);
  let white = 0;
  for (let p = 0; p < mask.length; p++) {
    const [r, g, b, a] = raster.data.subarray(p * 4, p * 4 + 4);
    if ((r !== 0 && r !== 255) || g !== r || b !== r || a !== 255) fail('REPLACE_PART_INPUT', path, 'requires the recorded opaque binary scene mask');
    if (r === 255) { mask[p] = 1; white++; }
  }
  if (white !== expected) fail('REPLACE_PART_INPUT', path, `found ${white} figure pixels — required the recorded ${expected}`);
  return mask;
}

function outputPlan(file: PartsFile, result: PartsFile, inventory: Inventory, writes: ReadonlyMap<string, Uint8Array>, previous?: ReplacementRecord): Set<string> {
  // Include only files with a verified role in the current parts set. Source
  // cover is a projection-input measurement, independent of final part pixels.
  const declared = declaredPartsFiles(result).map(reference => reference.path);
  const keep = new Set(declared);
  for (const path of declared) if (!inventory.has(path)) fail('REPLACE_PART_INPUT', path, 'declared asset is absent from the source inventory');
  if (inventory.has(SOURCE_COVER_FILE)) keep.add(SOURCE_COVER_FILE);
  if (file.replacement_record !== undefined) keep.add(file.replacement_record);
  for (const path of previous?.copied ?? []) if (REPLACEMENT_RECORD_PATH.test(path)) keep.add(path);
  for (const path of writes.keys()) keep.add(path);
  return keep;
}

function refuseChangedAliases(file: PartsFile, writes: ReadonlyMap<string, Uint8Array>): void {
  const owners = new Map<string, string[]>();
  const append = (path: string, who: string): void => {
    const key = foldName(path);
    const seen = owners.get(key) ?? [];
    seen.push(who);
    owners.set(key, seen);
  };
  const visit = (p: PartRecord, set?: string): void => {
    const label = set === undefined ? p.name : `${set}/${p.name}`;
    append(partImageReference(p, set).path, label);
    if (p.depth !== undefined) append(depthImageReference(p.depth).path, label + ' depth');
    if (p.source_state_map !== undefined) append(sourceStateMapReference(p.source_state_map).path, label + ' source state map');
  };
  for (const p of file.parts) visit(p);
  for (const alt of file.alternates ?? []) for (const p of alt.records) visit(p, alt.name);
  const problems: Problem[] = [];
  for (const path of writes.keys()) {
    const refs = owners.get(foldName(path)) ?? [];
    if (refs.length > 1) problems.push(neighbourProblem(refs[0], refs[1], 'shared asset binding', 'unverifiable', path));
  }
  refuseIfAny(problems);
}

function verifyRecord(root: string, parts: PartsFile, inventory: Inventory): ReplacementRecord | undefined {
  const pointer = parts.replacement_record;
  if (pointer === undefined) return undefined;
  if (!REPLACEMENT_RECORD_PATH.test(pointer) || !inventory.has(pointer)) {
    fail('REPLACE_PART_RECORD', 'parts.json replacement_record', 'requires a path to an existing replacement record inside the set');
  }
  const manifest = readBoundReplacementFile(root, inventory, 'parts.json');
  if (JSON.stringify(JSON.parse(manifest.toString('utf8'))) !== JSON.stringify(parts)) {
    fail('REPLACE_PART_RECORD', 'parts.json', 'manifest changed after it was read');
  }
  const record = readReplacementRecord(readBoundReplacementFile(root, inventory, pointer));
  const problems: Problem[] = [];
  const reject = (object: string, detail: string): void => { problems.push({ code: 'REPLACE_PART_RECORD', object, detail }); };
  if (pointer !== replacementRecordPath(record.source_sha256)) reject(pointer, 'filename must equal the recorded source sha256');
  if (record.rig_size.some((n, i) => n !== parts.rig_size[i])) reject(pointer, 'record grid must match the manifest grid');
  const actual = digestReplacementInventory(inventory, pointer);
  if (actual !== record.result_sha256) reject(pointer, `result sha256 is ${actual}; record requires ${record.result_sha256}`);
  const retained = [...record.copied, ...record.rederived].sort();
  const output = [...inventory.keys()].filter(path => path !== pointer).sort();
  if (retained.length !== output.length || retained.some((path, i) => output[i] !== path) || !record.rederived.includes('parts.json')) {
    reject(pointer, 'copied and rederived must classify every emitted file except this record, including rederived parts.json');
  }
  if (record.omitted.some(path => inventory.has(path))) reject(pointer, 'omitted paths must be absent from the emitted set');
  for (const row of record.replaced) {
    const part = parts.parts.find(p => p.name === row.part);
    if (part === undefined) { reject(row.part, 'receipt names no part in parts.json'); continue; }
    const path = partImageReference(part).path;
    if (!record.rederived.includes(path) || inventory.get(path)?.sha256 !== row.receipt.sha256) {
      reject(path, 'replacement PNG must be rederived and match its receipt sha256');
    } else {
      const art = readArt(root, inventory, part);
      if (part.source_state_map !== undefined) readSourceStateMap(join(root, 'parts'), part, art);
    }
    if (row.changed_counted_px > part.opaque_px || row.changed_excluded_px > part.w * part.h - part.opaque_px ||
        (row.changed_px > 0 && part.assembly_opaque_px === undefined) ||
        row.removed_opaque_regions?.some(({ box: [x, y, w, h] }) => x + w > part.w || y + h > part.h)) {
      reject(path, 'replacement change counts, region boxes or assembly scope disagree with the manifest');
    }
    if (part.depth === undefined ? row.depth !== undefined : row.depth === undefined ||
        inventory.get(depthImageReference(part.depth).path)?.sha256 !== row.depth.sha256) {
      reject(path, 'scalar depth presence and bytes must match the replacement record');
    }
  }
  refuseIfAny(problems);
  return record;
}

/** The directory is the parts root holding parts.json, as in --parts. */
export function verifyReplacementRecord(partsDir: string, parts: PartsFile): void {
  const home = resolve(partsDir);
  if (parts.replacement_record === undefined) {
    if (lstatIfPresent(join(home, '.parts-replacements')) !== undefined) {
      fail('REPLACE_PART_RECORD', 'parts.json replacement_record', 'the set has a replacement lineage directory without an active record pointer');
    }
    return;
  }
  verifyRecord(home, parts, captureReplacementTree(home));
}

function stageFile(home: string, path: string, bytes: Uint8Array): void {
  const destination = join(home, path);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, bytes, { flag: 'wx' });
}

export function replaceParts(input: { parts: string; sourceSha256?: string; edits: string; out: string }): ReplacementRecord {
  const source = inputPath(input.parts, true), editsPath = inputPath(input.edits, false);
  const out = prospectivePath(resolve(input.out));
  if (lstatIfPresent(out) !== undefined || withinPartsPath(source, out) || withinPartsPath(out, source) || withinPartsPath(out, editsPath)) {
    fail('REPLACE_PART_OUTPUT', '--out', 'requires an absent directory disjoint from the source parts and edits');
  }
  const inventory = captureReplacementTree(source), sourceHash = digestReplacementInventory(inventory);
  if (input.sourceSha256 !== undefined && input.sourceSha256 !== sourceHash) {
    fail('REPLACE_PART_SOURCE_HASH', 'recorded set', `found sha256 ${sourceHash} — required sha256 ${input.sourceSha256}`);
  }
  const file = readParts(join(source, 'parts.json'));
  if (JSON.stringify(file) !== JSON.stringify(JSON.parse(readBoundReplacementFile(source, inventory, 'parts.json').toString('utf8')))) {
    fail('REPLACE_PART_INPUT', 'parts.json', 'manifest changed while reading the source inventory');
  }
  const previous = verifyRecord(source, file, inventory);
  if (previous === undefined && [...inventory.keys()].some(path => REPLACEMENT_RECORD_PATH.test(path))) {
    fail('REPLACE_PART_RECORD', 'parts.json replacement_record', 'the source has replacement lineage files without an active record pointer');
  }
  const pointer = replacementRecordPath(sourceHash);
  if (inventory.has(pointer)) fail('REPLACE_PART_OUTPUT', pointer, 'a new record path must be absent from the source tree');

  const requested = loadEdits(editsPath);
  const images = new Map(file.parts.map(part => [part.name, readArt(source, inventory, part)]));
  const edits = prepareEdits(file, inventory, requested, images);
  for (const edit of edits.values()) {
    if (edit.part.source_state_map !== undefined) edit.sourceStates = readSourceStateMap(join(source, 'parts'), edit.part, edit.old);
  }
  guardNeighbours(file, images, edits);
  const writes = new Map<string, Uint8Array>();
  const result = deriveManifest(source, inventory, file, images, edits, writes, previous);
  refuseChangedAliases(file, writes);
  result.replacement_record = pointer;
  writes.set('parts.json', Buffer.from(JSON.stringify(result, null, 2) + '\n'));

  const keep = outputPlan(file, result, inventory, writes, previous);
  const material = inventory.has(CUT_MATERIAL_SOURCES) ? readMaterialSources(source, file) : null;
  // Copy policy is closed. In particular derived config, old reports and
  // diagnostic images never occupy live reader names in the output.
  const newPaths = new Set(writes.keys());
  if (material !== null) {
    keep.add(CUT_MATERIAL_SOURCES);
    newPaths.add(CUT_MATERIAL_SOURCES);
  }
  const copied = [...keep].filter(path => !newPaths.has(path)).sort();
  const rederived = [...newPaths].sort();
  const omitted = [...inventory.keys()].filter(path => !keep.has(path)).sort();

  const parent = dirname(out);
  mkdirSync(parent, { recursive: true });
  if (realpathSync(parent) !== parent) fail('REPLACE_PART_OUTPUT', '--out', 'destination parent changed or became a symlink');
  const scratch = mkdtempSync(join(parent, '.replace-parts-'));
  try {
    const stage = join(scratch, 'parts-set'), stagedFiles = new Map<string, PartsInventoryRow>();
    const emit = (path: string, bytes: Uint8Array): void => {
      stageFile(stage, path, bytes);
      stagedFiles.set(path, { path, bytes: bytes.length, sha256: partsSha256(bytes) });
    };
    for (const path of copied) emit(path, readBoundReplacementFile(source, inventory, path));
    for (const [path, bytes] of writes) emit(path, bytes);
    if (material !== null) {
      writeMaterialSources(join(stage, 'parts.json'), join(stage, 'parts'), result, material);
      const bytes = readRegularFile(join(stage, CUT_MATERIAL_SOURCES));
      stagedFiles.set(CUT_MATERIAL_SOURCES, { path: CUT_MATERIAL_SOURCES, bytes: bytes.length, sha256: partsSha256(bytes) });
      readMaterialSources(stage, result);
    }
    const record: ReplacementRecord = { spec: REPLACEMENT_RECORD_SPEC, source_sha256: sourceHash,
      result_sha256: digestReplacementInventory(stagedFiles), rig_size: file.rig_size,
      replaced: [...edits.values()].map(edit => edit.row), copied, rederived, omitted };
    stageFile(stage, pointer, Buffer.from(JSON.stringify(record, null, 2) + '\n'));
    const staged = readParts(join(stage, 'parts.json'));
    verifyReplacementRecord(stage, staged);
    const checked = checkPartsStage(stage, join(scratch, 'report'), () => {});
    if (checked.exit_code !== 0) refuseIfAny(checked.refusals.map(({ code, object, detail }) => ({ code, object, detail })));
    if (digestReplacementInventory(captureReplacementTree(source)) !== sourceHash) {
      fail('REPLACE_PART_INPUT', '--parts', 'source tree changed during replacement; no output was published');
    }
    if (realpathSync(parent) !== parent || lstatIfPresent(out) !== undefined) fail('REPLACE_PART_OUTPUT', '--out', 'destination changed before publication');
    try { renameSync(stage, out); }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EEXIST' || code === 'ENOTEMPTY' || code === 'ENOTDIR' || code === 'EISDIR') {
        fail('REPLACE_PART_OUTPUT', '--out', 'destination became occupied before publication');
      }
      throw error;
    }
    return record;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
