/** Issue #1635: recorded-set replacement through the CLI and its downstream readers. */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { REPLACEMENT_RECORD_SPEC, readReplacementRecord, replacementTreeDigest } from '@rig-c/parts/replace-parts';
import { rigConfig } from '../fixtures/rig.ts';
import { PartsError } from '../src/errors.ts';
import { readParts, writeParts, type PartRecord, type PartsFile } from '../src/parts.ts';
import type { PartsCheckReport } from '../src/partscheck.ts';
import { encodePngBytes, readPng } from '../src/raster/png.ts';
import { newRaster, type Raster } from '../src/raster/types.ts';
import { editedPartPngBytes } from './check_edited_parts.ts';

type RunCli = (args: string[]) => { status: number; out: string };
type Say = (name: string, ok: boolean, detail: string) => void;
type Receipt = { part: string; file: string; sha256: string; from_sha256: string; editor: string };
type EditFile = { rig_size: PartsFile['rig_size']; dir: string; edits: Array<{ box: [number, number, number, number]; receipt: Receipt }> };
type InventoryRow = { path: string; bytes: number; sha256: string };

const manifest = 'parts.json';
const underPng = 'parts/under.png';
const frontPng = 'parts/front.png';
const neighbourPng = 'parts/held.png';
const depthPng = 'parts/under_depth.png';
const paintingPng = 'painting_in_rig.png';
const compositePng = 'recomposite_rig.png';
const errorPng = 'recomposite_error_rig.png';
const stalePaths = ['check/check.json', 'depth-report.json', 'rig/rig.json'];
const absentHash = 'f'.repeat(64);
const hash = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex');
const fileHash = (root: string, path: string): string => hash(readFileSync(join(root, path)));
const same = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);
const save = (path: string, value: unknown): void => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');

/** Independent inventory oracle, including encoded PNG bytes and POSIX relative paths. */
function inventory(root: string): InventoryRow[] {
  const files: InventoryRow[] = [];
  function walk(dir: string, prefix: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), path + '/');
      else {
        const bytes = readFileSync(join(dir, entry.name));
        files.push({ path, bytes: bytes.length, sha256: hash(bytes) });
      }
    }
  }
  walk(root, '');
  return files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

function digest(rows: InventoryRow[]): string {
  return hash(JSON.stringify(rows) + '\n');
}

function greyRow(levels: readonly (number | null)[]): Raster {
  const pixels = newRaster(levels.length, 1);
  levels.forEach((n, i) => { if (n !== null) pixels.data.set([n, n, n, 255], i * 4); });
  return pixels;
}

function receipt(part: string, file: string, bytes: Uint8Array, from: string): Receipt {
  return { part, file, sha256: hash(bytes), from_sha256: from, editor: 'fixture-retouch' };
}

function editFile(size: PartsFile['rig_size'], part: PartRecord, binding: Receipt): EditFile {
  return { rig_size: size, dir: '.', edits: [{ box: [part.x, part.y, part.w, part.h], receipt: binding }] };
}

function cliLine(run: ReturnType<RunCli>, code?: string): string {
  const lines = run.out.trim().split('\n').map(line => line.trim());
  return (code === undefined ? lines.find(line => line.startsWith('FAIL  ')) ?? lines.at(-1) :
    lines.find(line => line.startsWith(`FAIL  ${code}:`)))?.slice(0, 460) ?? '';
}

function replace(run: RunCli, source: string, edits: string, out: string, sourceSha?: string): ReturnType<RunCli> {
  return run(['replace-parts', '--parts', source, '--edits', edits, '--out', out,
    ...(sourceSha === undefined ? [] : ['--source-sha256', sourceSha])]);
}

function fixture(source: string): PartsFile {
  mkdirSync(join(source, 'parts'), { recursive: true });
  const under = encodePngBytes(greyRow([40, 40, null, null]));
  const previous = encodePngBytes(greyRow([39, 40, null, null]));
  const front = encodePngBytes(greyRow([null, 120, 120, null]));
  const depth = encodePngBytes(greyRow([40, 80, 17, 23]));
  writeFileSync(join(source, underPng), under);
  writeFileSync(join(source, frontPng), front);
  writeFileSync(join(source, neighbourPng), encodePngBytes(greyRow([null, 70, null, 70])));
  writeFileSync(join(source, depthPng), depth);

  // The front covers x=2 and x=3. The retained middle part also covers x=2 and is exposed at x=4.
  const painting = newRaster(8, 4);
  painting.data.fill(255);
  painting.data.set(greyRow([40, 120, 120, 70]).data, (8 + 1) * 4);
  const paintingBytes = encodePngBytes(painting);
  writeFileSync(join(source, paintingPng), paintingBytes);
  writeFileSync(join(source, compositePng), paintingBytes);
  painting.data.set(greyRow([202, 222, 222, 209]).data, (8 + 1) * 4);
  writeFileSync(join(source, errorPng), encodePngBytes(painting));
  for (const path of stalePaths) {
    const file = join(source, path);
    mkdirSync(dirname(file), { recursive: true });
    save(file, { pixels_from_parent: hash(under) });
  }
  const common = { x: 1, y: 1, w: 4, h: 1, opaque_px: 2, visible_px: 2, occluded_px: 0, visible_not_projected_px: 0,
    projected_core_px: 0, source_px_taken: 0, merged_px: 0, refused_drift_px: 0, seam_override_px: 0 };
  const undecided = { 'partial-top': 0, 'depth-tie': 0, 'mixed-source-states': 0 };
  const visibility = { source_layers: [], visible_px: 0, occluded_px: 0, undecided_px: undecided, unrecorded_px: 2 };
  const overlap = (front: string) => ({ front, source_layers: [], overlap_px: 1, inverted_px: 0, agreeing_px: 0, unordered_px: 0,
    undecided_px: undecided, unrecorded_px: 1 });
  const parts: PartsFile = {
    rig_size: [8, 4], scale_rig_per_source: 1, ghost_px: {},
    painting_in_rig: { path: paintingPng, sha256: hash(paintingBytes), resample: 'lanczos3-rgb-opaque' },
    recomposite: { mean_abs: 0, within_limit: 8, within_share: 1, error_limit: 40, error_px: 0, covered_alpha: 128,
      uncovered_error_px: 0, hole_count: 0, holes_listed: 5, holes: [] },
    parts: [{
      ...common, name: 'under', from: 'full:topwear',
      source_visibility: visibility,
      source_overlaps: [overlap('held'), overlap('front')],
      provenance: { unchanged_layer_px: 1, hand_px: 1, automatic_px: 0, edits: [{ edit: 'edited_parts[0]', px: 1 }], automatic: [],
        edited_part: { edit: 'edited_parts[0]', dir: 'edits', receipt: receipt('under', 'under.png', under, hash(previous)),
          changed_px: 1, changed_counted_px: 1, changed_excluded_px: 0, removed_opaque_px: 0 } },
      depth: { image: 'under_depth.png', near: 'white', zScale: 7,
        sources: [{ from: 'full:topwear', image: 'layer_depth.png', crop: [0, 0, 4, 1], sha256: hash(depth),
          reading: { orderingMedian: 80 / 255, sheetMedian: 60 / 255, relation: 'indeterminate' } }] },
    }, { ...common, name: 'held', from: 'full:topwear', source_visibility: visibility, source_overlaps: [overlap('front')] },
    { ...common, name: 'front', from: 'full:bottomwear' }],
  };
  writeParts(join(source, manifest), parts);
  return readParts(join(source, manifest));
}

function plantedRefusals(home: string, source: string, sourceSha: string, good: EditFile, run: RunCli, say: Say): void {
  const edit = good.edits[0];
  function plant(name: string, request: unknown, code: string, detail: readonly string[], expectedDigest?: string): void {
    const edits = join(home, `${name}.json`), out = join(home, name);
    save(edits, request);
    const result = replace(run, source, edits, out, expectedDigest);
    const line = cliLine(result, code);
    const absent = !existsSync(out);
    say(name, result.status === 1 && line !== '' && detail.every(part => line.includes(part)) && absent,
      `exit ${result.status}, output ${absent ? 'absent' : 'exists'}, ${line || cliLine(result)}`);
  }
  const withReceipt = (row: object): EditFile => ({ ...good, edits: [{ ...edit, receipt: { ...edit.receipt, ...row } }] });
  plant('SOURCE_DIGEST_MISMATCH_REFUSED', good, 'REPLACE_PART_SOURCE_HASH', [sourceSha, absentHash], absentHash);
  plant('RIG_GRID_MISMATCH_REFUSED', { ...good, rig_size: [9, 4] }, 'REPLACE_PART_GRID', ['part "under"', 'rig [9,4]', 'rig [8,4]']);
  plant('BOX_MISMATCH_REFUSED', { ...good, edits: [{ ...edit, box: [2, 1, 4, 1] }] }, 'REPLACE_PART_GRID',
    ['part "under"', 'box [2,1,4,1]', 'box [1,1,4,1]']);
  plant('PNG_SIZE_MISMATCH_REFUSED', withReceipt(writeEdit('short.png', [40, 40, 40])), 'REPLACE_PART_GRID', ['part "under"', '3x1', '4x1']);
  plant('UNKNOWN_PART_REFUSED', withReceipt({ part: 'missing' }), 'REPLACE_PART_UNKNOWN', ['part "missing"']);
  plant('MISSING_RECEIPT_REFUSED', { ...good, edits: [{ box: edit.box }] }, 'REPLACE_PART_RECEIPT', []);
  const { from_sha256: _from, ...missingFrom } = edit.receipt;
  plant('MISSING_FROM_SHA256_REFUSED_WITHOUT_SOURCE_DIGEST', { ...good, edits: [{ ...edit, receipt: missingFrom }] }, 'REPLACE_PART_RECEIPT', ['from_sha256']);
  plant('DUPLICATE_RECEIPT_REFUSED', { ...good, edits: [edit, edit] }, 'REPLACE_PART_RECEIPT', ['part "under"']);
  plant('FROM_SHA256_MISMATCH_REFUSED', withReceipt({ from_sha256: absentHash }), 'REPLACE_PART_RECEIPT', ['part "under"', 'from_sha256']);
  plant('EDIT_SHA256_MISMATCH_REFUSED', withReceipt({ sha256: absentHash }), 'REPLACE_PART_RECEIPT', ['part "under"', 'sha256']);
  plant('ZERO_SURVIVING_DEPTH_SEEDS_REFUSED', withReceipt(writeEdit('no-seeds.png', [null, null, 40, 40])),
    'REPLACE_PART_DEPTH_SUPPORT', ['part "under"', 'zero surviving depth seeds']);
  const front = writeEdit('new-front.png', [120, 120, 120, null]);
  plant('RETAINED_OVERLAP_DEPENDENCY_REFUSED', withReceipt({ ...front, part: 'front', from_sha256: fileHash(source, frontPng) }),
    'REPLACE_PART_NEIGHBOUR', ['part "front"', 'neighbour "under"', 'source overlap', '(1, 1)']);
  const changedThird = writeEdit('front-over-third.png', [null, 120, 121, 120]);
  const frontEdit = good.edits[1];
  plant('TWO_EDITS_REFUSE_CHANGED_RETAINED_THIRD_PART', { ...good, edits: [edit, {
    ...frontEdit, receipt: { ...frontEdit.receipt, ...changedThird },
  }] }, 'REPLACE_PART_NEIGHBOUR', ['part "front"', 'neighbour "held"', 'source overlap', '(4, 1)']);

  const fringeSource = join(home, 'fringe-source'), fringe = fixture(fringeSource);
  fringe.parts[1].fringe_pushed_back = [{ part: 'under', px: 1 }];
  writeParts(join(fringeSource, manifest), fringe);
  const addedSupport = replace(run, fringeSource, join(home, 'good.json'), join(home, 'fringe-added'));
  const lostSupport = writeEdit('lost-fringe-support.png', [null, 40, 40, null]);
  const fringeEdits = join(home, 'lost-fringe-support.json'), fringeOut = join(home, 'fringe-lost');
  save(fringeEdits, withReceipt(lostSupport));
  const lost = replace(run, fringeSource, fringeEdits, fringeOut);
  const lostLine = cliLine(lost, 'REPLACE_PART_NEIGHBOUR');
  say('RETAINED_FRINGE_HOLDER_DISTINGUISHES_ADDITION_FROM_LOSS',
    addedSupport.status === 0 && lost.status === 1 && lostLine.includes('fringe holder') && !existsSync(fringeOut),
    `holder expansion exit ${addedSupport.status}; holder loss exit ${lost.status}; ${lostLine}`);

  const missing = join(home, 'missing-source-output');
  const missingRun = replace(run, join(home, 'no-source'), join(home, 'good.json'), missing);
  say('MISSING_SOURCE_REFUSED', missingRun.status === 1 && cliLine(missingRun, 'REPLACE_PART_INPUT') !== '' && !existsSync(missing),
    `exit ${missingRun.status}; ${cliLine(missingRun)}`);
  const occupied = join(home, 'occupied');
  mkdirSync(occupied);
  writeFileSync(join(occupied, 'sentinel'), 'keep these bytes');
  const occupiedBefore = inventory(occupied);
  const occupiedRun = replace(run, source, join(home, 'good.json'), occupied);
  say('EXISTING_DESTINATION_REFUSED_UNCHANGED', occupiedRun.status === 1 && cliLine(occupiedRun, 'REPLACE_PART_OUTPUT') !== '' &&
    same(inventory(occupied), occupiedBefore), `exit ${occupiedRun.status}; ${cliLine(occupiedRun)}`);
  function writeEdit(file: string, levels: readonly (number | null)[]): Pick<Receipt, 'file' | 'sha256'> {
    const bytes = encodePngBytes(greyRow(levels));
    writeFileSync(join(home, file), bytes);
    return { file, sha256: hash(bytes) };
  }
}

function diagnosticsRevised(result: string, rederived: string[], omitted: string[]): boolean {
  const pixel = (path: string): number[] => [...readPng(join(result, path)).data.subarray((8 + 1) * 4, (8 + 2) * 4)];
  const expected = [[compositePng, [200, 200, 200, 255]], [errorPng, [0, 0, 255, 255]]] as const;
  return expected.every(([path, rgba]) => omitted.includes(path) ? !existsSync(join(result, path)) :
    rederived.includes(path) && existsSync(join(result, path)) && same(pixel(path), rgba));
}

function checkReplacementRoutes(home: string, source: string, edits: string, run: RunCli, say: Say): void {
  const stamps = [
    { path: 'build-run.json', spec: 'rig-run/3', command: 'build' },
    { path: 'run.json', spec: 'rig-run/1', command: 'assemble' },
  ];
  const plateHoles = [
    ['PARTS_PLATE_GHOST', 'no adopted plate-ghost discriminator; assemble outputs do not bind a background plate or composed figure outline'],
    ['PARTS_PLATE_STRUCTURE', 'no adopted background-structure continuation measure or reference'],
    ['PARTS_PLATE_SMEAR', 'no adopted plate-smear discriminator'],
    ['PARTS_PLATE_STEPS', 'no adopted plate-fill continuity measure'],
  ].map(([code, reason]) => ({ code, object: 'parts', reason, line: `${code}: HOLE — ${reason}` }));
  const check = (parts: string, name: string) => {
    const { status, out } = run(['check-parts', '--parts', parts, '--out', join(home, name), '--json']);
    const report = out.trimStart().startsWith('{') ? JSON.parse(out) as PartsCheckReport : undefined;
    return { status, report };
  };
  const plateRows = (report: PartsCheckReport) => report.holes.filter(row => row.code.startsWith('PARTS_PLATE_'));
  const unknownRoute = ({ status, report }: ReturnType<typeof check>): boolean =>
    status === 0 && report?.spec === 'rig-parts-parts-check/2' && report.exit_code === 0 &&
    same(report.route, { value: 'unknown', source: null }) && same(plateRows(report), plateHoles) &&
    report.not_applicable.length === 0;

  const stampedSource = join(home, 'stamped-source'), revised = join(home, 'stamped-result');
  cpSync(source, stampedSource, { recursive: true });
  for (const { path, spec, command } of stamps) {
    save(join(stampedSource, path), { spec, command, route: 'layered-file' });
  }
  const replaced = replace(run, stampedSource, edits, revised);
  const checked = check(revised, 'stamped-result-report');
  const present = stamps.filter(({ path }) => existsSync(join(revised, path))).map(({ path }) => path);
  const edited = existsSync(join(revised, underPng)) && fileHash(revised, underPng) !== fileHash(stampedSource, underPng);
  say('REPLACEMENT_OMITS_SOURCE_ROUTE_STAMPS', replaced.status === 0 && edited && present.length === 0 && unknownRoute(checked),
    `replace exit ${replaced.status}, edited ${edited}, check exit ${checked.status}, stamps ${JSON.stringify(present)}, ` +
    `route ${JSON.stringify(checked.report?.route)}, plate HOLEs ${checked.report && plateRows(checked.report).length}, ` +
    `exclusions ${checked.report?.not_applicable.length}`);

  const restored = stamps.map(({ path }) => {
    const clone = join(home, `restored-${path}`);
    if (replaced.status !== 0) return { path, ok: false, detail: `replace exit ${replaced.status}` };
    cpSync(revised, clone, { recursive: true });
    cpSync(join(stampedSource, path), join(clone, path));
    const planted = check(clone, `restored-${path}-report`);
    const { status, report } = planted;
    const ok = !unknownRoute(planted) && status === 0 && report?.route.value === 'layered-file' &&
      report.route.source === path && plateRows(report).length === 0 &&
      report.inputs.some(input => input.path === path && input.sha256 === fileHash(stampedSource, path)) &&
      same(report.not_applicable.map(row => row.code), plateHoles.map(row => row.code));
    return { path, ok, detail: `check exit ${status}, route ${JSON.stringify(report?.route)}` };
  });
  say('RESTORED_SOURCE_STAMPS_REJECT_UNKNOWN_ROUTE', restored.every(({ ok }) => ok),
    restored.map(({ path, detail }) => `${path}: ${detail}`).join(' | '));

  const malformed = join(home, 'malformed-stamp-source'), derived = join(home, 'malformed-stamp-result');
  cpSync(source, malformed, { recursive: true });
  writeFileSync(join(malformed, 'build-run.json'), '{');
  const refused = check(malformed, 'malformed-source-report');
  const fromMalformed = replace(run, malformed, edits, derived);
  const checkedDerived = check(derived, 'malformed-result-report');
  say('REPLACEMENT_IGNORES_MALFORMED_SOURCE_ROUTE_STAMP', refused.status === 1 && refused.report?.exit_code === 1 &&
    same(refused.report.refusals.map(({ code, object, found }) => [code, object, found]),
      [['PARTS_ROUTE_DECLARED', 'build-run.json.route', 'invalid JSON']]) &&
    fromMalformed.status === 0 && stamps.every(({ path }) => !existsSync(join(derived, path))) && unknownRoute(checkedDerived),
    `source check exit ${refused.status}, refusal ${refused.report?.refusals[0]?.code}, replace exit ${fromMalformed.status}, ` +
      `derived check exit ${checkedDerived.status}, route ${JSON.stringify(checkedDerived.report?.route)}`);
}

export function runReplacePartsChecks(home: string, run: RunCli, say: Say): void {
  const source = join(home, 'source'), result = join(home, 'result'), pinned = join(home, 'pinned');
  const base = fixture(source);
  const sourceRows = inventory(source), sourceSha = digest(sourceRows);
  // Recolour the exposed first texel and add one opaque texel below the front at rig (3,1).
  // The other replacement changes only the front's RGB at (3,1), away from the retained middle part.
  const newBytes = editedPartPngBytes(greyRow([200, 40, 40, null]));
  const frontBytes = editedPartPngBytes(greyRow([null, 120, 121, null]));
  const binding = receipt('under', 'new-under.png', newBytes, fileHash(source, underPng));
  const frontBinding = receipt('front', 'recoloured-front.png', frontBytes, fileHash(source, frontPng));
  writeFileSync(join(home, binding.file), newBytes);
  writeFileSync(join(home, frontBinding.file), frontBytes);
  const good = editFile(base.rig_size, base.parts[0], binding);
  good.edits.push(editFile(base.rig_size, base.parts[2], frontBinding).edits[0]);
  const edits = join(home, 'good.json');
  save(edits, good);

  const unpinned = replace(run, source, edits, result);
  const matching = replace(run, source, edits, pinned, sourceSha);
  say('OPTIONAL_SET_DIGEST_ABSENT_AND_MATCHING', unpinned.status === 0 && matching.status === 0 &&
    existsSync(result) && existsSync(pinned) && same(inventory(result), inventory(pinned)),
  `without digest exit ${unpinned.status}: ${cliLine(unpinned)} | matching digest exit ${matching.status}: ${cliLine(matching)}`);
  plantedRefusals(home, source, sourceSha, good, run, say);
  checkReplacementRoutes(home, source, edits, run, say);
  say('SOURCE_SET_IS_UNCHANGED', same(inventory(source), sourceRows), `${sourceRows.length} original path and byte-hash rows`);
  if (unpinned.status !== 0 || !existsSync(join(result, manifest))) return;

  const after = readParts(join(result, manifest));
  const pointer = after.replacement_record;
  const expectedPointer = `.parts-replacements/${sourceSha}.json`;
  say('RECORD_POINTER_BINDS_SOURCE_INVENTORY', pointer === expectedPointer && existsSync(join(result, expectedPointer)),
    `found ${String(pointer)}, independently measured source ${sourceSha}`);
  if (pointer !== expectedPointer || !existsSync(join(result, pointer))) return;
  const recordBytes = readFileSync(join(result, pointer));
  const record = readReplacementRecord(recordBytes);
  if (record.change === 'depth') { say('COLOUR_REPLACEMENT_VARIANT', false, 'replace-parts wrote a depth record'); return; }
  const resultRows = inventory(result).filter(row => row.path !== pointer);
  const resultSha = digest(resultRows);
  let parserProblems: PartsError['problems'] = [];
  try { readReplacementRecord(Buffer.from(JSON.stringify({ ...record, spec: 'rig-parts-replacement/0', rig_size: [0, 4] }))); }
  catch (error) { if (error instanceof PartsError) parserProblems = error.problems; else throw error; }
  const exportedSource = replacementTreeDigest(source), exportedResult = replacementTreeDigest(result, { result: true });
  say('PUBLIC_DIGEST_AND_STRICT_READER_AGREE', record.spec === REPLACEMENT_RECORD_SPEC && record.spec === 'rig-parts-replacement/1' &&
    record.source_sha256 === sourceSha && record.source_sha256 === exportedSource && record.result_sha256 === resultSha &&
    record.result_sha256 === exportedResult && same(parserProblems.map(p => [p.code, p.object]),
      [['REPLACE_PART_RECORD', 'spec'], ['REPLACE_PART_RECORD', 'rig_size']]),
  `source ${sourceSha}; result ${resultSha}; planted record: ${parserProblems.map(p => `${p.code}: ${p.object}`).join(' | ') || 'accepted'}`);

  const { copied, rederived, omitted } = record;
  const afterByPath = new Map(resultRows.map(row => [row.path, row]));
  const beforeByPath = new Map(sourceRows.map(row => [row.path, row]));
  const accounted = [...copied, ...rederived, ...omitted];
  say('SET_FILE_CLASSES_COVER_THE_TREE_WITHOUT_STALE_CLAIMS', new Set(accounted).size === accounted.length &&
    [copied, rederived, omitted].every(paths => same(paths, [...paths].sort())) &&
    [...new Set([...beforeByPath.keys(), ...afterByPath.keys()])].every(path => accounted.includes(path)) &&
    copied.every(path => beforeByPath.has(path) && same(beforeByPath.get(path), afterByPath.get(path))) &&
    rederived.every(path => afterByPath.has(path)) && omitted.every(path => beforeByPath.has(path) && !afterByPath.has(path)) &&
    [paintingPng, neighbourPng].every(path => copied.includes(path)) && [manifest, underPng, frontPng, depthPng].every(path => rederived.includes(path)) &&
    stalePaths.every(path => omitted.includes(path)) && diagnosticsRevised(result, rederived, omitted),
  JSON.stringify({ copied, rederived, omitted }));
  say('RECOMPOSITE_BLOCK_READS_THE_REVISED_PIXELS', after.recomposite?.error_px === 1 && after.recomposite?.uncovered_error_px === 0 &&
    after.recomposite?.mean_abs === 5.031 && after.recomposite?.hole_count === 0,
  `exposed changes of 160 and 1 levels over 32 texels; hidden addition contributes zero; got ${JSON.stringify(after.recomposite)}`);

  const [under, held, front] = after.parts, revisedDepth = readPng(join(result, depthPng));
  const levels = [0, 4, 8].map(i => revisedDepth.data[i]);
  const [row, frontRow] = record.replaced;
  const alphas = (raster: Raster): number[] => [3, 7, 11, 15].map(i => raster.data[i]);
  say('UNDER_ALPHA_AND_SCALAR_REDERIVE_WITH_FRONT_RGB_ONLY', same(after.rig_size, base.rig_size) && same(record.rig_size, base.rig_size) &&
    same([under.x, under.y, under.w, under.h], good.edits[0].box) && under.opaque_px === 3 &&
    under.assembly_opaque_px === 2 && same(under.depth, base.parts[0].depth) && same(levels, [40, 80, 80]) &&
    row?.depth?.reading?.sheetMedian === 80 / 255 && same(held, base.parts[1]) && fileHash(source, neighbourPng) === fileHash(result, neighbourPng) &&
    front.opaque_px === 2 && same(alphas(readPng(join(source, frontPng))), alphas(readPng(join(result, frontPng)))) &&
    fileHash(result, frontPng) === frontBinding.sha256 && Buffer.from(newBytes).equals(readFileSync(join(result, underPng))),
  `under opaque ${under.opaque_px}, front opaque ${front.opaque_px}; held entry and bytes compared; revised depth levels ${levels.join(',')}`);
  say('RECORD_HOLDS_RECEIPT_DEPTH_HASHES_AND_PIXEL_COUNTS', record.replaced.length === 2 && row?.part === 'under' &&
    same(row.receipt, binding) && row.depth?.from_sha256 === fileHash(source, depthPng) && row.depth?.sha256 === fileHash(result, depthPng) &&
    row.depth.reseeded && row.depth.sha256 !== row.depth.from_sha256 && row.changed_px === 2 && row.changed_counted_px === 2 &&
    row.changed_excluded_px === 0 && row.removed_opaque_px === 0 && frontRow?.part === 'front' && same(frontRow.receipt, frontBinding) &&
    frontRow.depth === undefined && frontRow.changed_px === 1 && frontRow.changed_counted_px === 1 &&
    frontRow.changed_excluded_px === 0 && frontRow.removed_opaque_px === 0, JSON.stringify(record.replaced));
  say('OLD_RECEIPT_AND_AGGREGATE_VISIBILITY_ARE_HISTORICAL', under.provenance === undefined && under.visible_px === undefined &&
    under.occluded_px === undefined && under.visible_not_projected_px === undefined && under.source_visibility === undefined &&
    under.source_overlaps === undefined && same(row?.historical?.provenance, base.parts[0].provenance) &&
    same(row?.historical?.source_overlaps, base.parts[0].source_overlaps),
  `original editor receipt: ${JSON.stringify(base.parts[0].provenance?.edited_part?.receipt)}; historical fields: ${Object.keys(row?.historical ?? {}).join(', ')}`);

  const secondBytes = encodePngBytes(greyRow([201, 40, 40, null]));
  const secondBinding = receipt('under', 'second-under.png', secondBytes, binding.sha256);
  const secondEdits = join(home, 'second.json'), second = join(home, 'second');
  writeFileSync(join(home, secondBinding.file), secondBytes);
  save(secondEdits, editFile(after.rig_size, under, secondBinding));
  const secondRun = replace(run, result, secondEdits, second);
  const secondPointer = secondRun.status === 0 ? readParts(join(second, manifest)).replacement_record : undefined;
  const nextRecord = secondPointer === undefined ? undefined : readReplacementRecord(readFileSync(join(second, secondPointer)));
  const parentSha = digest(inventory(result));
  say('REPEAT_REPLACEMENT_RETAINS_PRIOR_RECORD_AND_UNCHANGED_DEPTH_BYTES', secondRun.status === 0 && secondPointer !== pointer &&
    secondPointer === `.parts-replacements/${parentSha}.json` && nextRecord?.source_sha256 === parentSha &&
    nextRecord.change === undefined &&
    nextRecord.copied.includes(pointer) && fileHash(result, pointer) === fileHash(second, pointer) &&
    nextRecord.result_sha256 === replacementTreeDigest(second, { result: true }) &&
    nextRecord.result_sha256 === digest(inventory(second).filter(row => row.path !== secondPointer)) &&
    nextRecord.copied.includes(depthPng) && nextRecord.replaced[0].depth?.sha256 === row?.depth?.sha256 &&
    nextRecord.replaced[0].depth?.from_sha256 === row?.depth?.sha256 && nextRecord.replaced[0].depth?.reseeded === false,
  `exit ${secondRun.status}; current record ${String(secondPointer)} and prior record ${pointer}; ${cliLine(secondRun)}`);

  // Alter only RGB in a valid same-size PNG, leaving shape and opacity checks green.
  writeFileSync(join(result, underPng), secondBytes);
  const config = join(home, 'rig-config.json'), rig = join(home, 'tampered-rig');
  save(config, rigConfig());
  const tampered = run(['rig', '--parts', result, '--config', config, '--out', rig]);
  const line = cliLine(tampered, 'REPLACE_PART_RECORD');
  say('RIG_REFUSES_TAMPERED_DERIVED_PNG', tampered.status === 1 && /sha256|digest/i.test(line) && !existsSync(join(rig, 'rig.json')),
    `exit ${tampered.status}; ${line || cliLine(tampered)}`);
}

/** Inputs are pin-checked by the expected-files caller. Reuse its build or a standalone assemble root. */
export function runPublicReplacePartsChecks(home: string, example: string, run: RunCli, say: Say, assembledDir?: string): void {
  mkdirSync(home, { recursive: true });
  const config = join(example, 'config.json');
  const assembled = assembledDir ?? join(home, 'assembled');
  if (assembledDir === undefined) {
    const inputs = join(example, 'inputs');
    const assembly = run(['assemble', '--config', config, '--source', join(inputs, 'painting.png'),
      '--full', join(inputs, 'layers', 'full'), '--head', join(inputs, 'layers', 'head'), '--out', assembled]);
    say('PUBLIC_ASSEMBLE', assembly.status === 0, `exit ${assembly.status}; ${cliLine(assembly)}`);
    if (assembly.status !== 0) return;
  }
  const source = existsSync(join(assembled, manifest)) ? assembled : join(assembled, 'rig');
  const before = readParts(join(source, manifest));
  const part = before.parts.find(row => row.name === 'shoes');
  if (part === undefined) { say('PUBLIC_EXPOSED_SHOE_PIXEL', false, 'demo has no shoes entry'); return; }
  const partFile = `parts/${part.name}.png`, pixels = readPng(join(source, partFile));
  const neighbours = before.parts.filter(row => row.name !== part.name);
  let at = -1;
  for (let i = 0; i < pixels.width * pixels.height && at < 0; i++) {
    if (pixels.data[i * 4 + 3] !== 255) continue;
    const x = part.x + (i % pixels.width), y = part.y + Math.floor(i / pixels.width);
    if (neighbours.every(row => x < row.x || x >= row.x + row.w || y < row.y || y >= row.y + row.h)) at = i;
  }
  say('PUBLIC_EXPOSED_SHOE_PIXEL', at >= 0, `demo shoes opaque texel outside every other part box: ${at}`);
  if (at < 0) return;
  pixels.data[at * 4] ^= 1;
  const bytes = editedPartPngBytes(pixels);
  const binding = receipt(part.name, 'shoes.png', bytes, fileHash(source, partFile));
  const edits = join(home, 'edits.json'), result = join(home, 'result');
  writeFileSync(join(home, binding.file), bytes);
  save(edits, editFile(before.rig_size, part, binding));
  const replaced = replace(run, source, edits, result);
  say('PUBLIC_REPLACE', replaced.status === 0, `exit ${replaced.status}; ${cliLine(replaced)}`);
  if (replaced.status !== 0) return;

  const after = readParts(join(result, manifest));
  const keptEntries = after.parts.filter(row => row.name !== part.name);
  const retainedAssets = (root: string): InventoryRow[] =>
    inventory(root).filter(({ path }) => path.startsWith('parts/') && path !== partFile);
  const keptFiles = retainedAssets(source);
  const derived = after.parts.find(row => row.name === part.name);
  say('PUBLIC_RETAINED_FILE_HASHES_AND_ENTRIES_MATCH', keptFiles.length >= neighbours.length && neighbours.length > 0 &&
    same(keptFiles, retainedAssets(result)) && same(keptEntries, neighbours) &&
    derived?.opaque_px === part.opaque_px && derived.assembly_opaque_px === part.opaque_px && fileHash(result, partFile) === binding.sha256,
  `${keptFiles.length} retained asset hashes; ${keptEntries.length} retained entries`);
  const rig = join(home, 'rig'), check = join(home, 'check');
  const rigRun = run(['rig', '--parts', result, '--config', config, '--out', rig]);
  say('PUBLIC_RIG_GREEN', rigRun.status === 0 && existsSync(join(rig, 'rig.json')), `exit ${rigRun.status}; ${cliLine(rigRun)}`);
  if (rigRun.status !== 0) return;
  const checkRun = run(['check', '--parts', result, '--rig', rig, '--out', check]);
  const report = join(check, 'check.json');
  const reading = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) as { PASS?: boolean; gate_spine_html_green?: boolean } : null;
  say('PUBLIC_CHECK_GREEN', checkRun.status === 0 && reading?.PASS === true && reading.gate_spine_html_green === true,
    `exit ${checkRun.status}; PASS ${String(reading?.PASS)}, core gate ${String(reading?.gate_spine_html_green)}; ${cliLine(checkRun)}`);
}
