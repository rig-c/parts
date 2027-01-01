/** Browser-free replacement record schema and deterministic parts-tree digest. */
import { lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CUT_MATERIAL_SOURCES } from './cutmaterial.ts';
import { depthSheetProblems, type DepthReading, type PartDepthReference } from './depthsheets.ts';
import { SHA256_PATTERN } from './editreceipt.ts';
import { editedPartReceiptProblem, type EditedPartReceipt, type EditedPixelCounts } from './editedparts.ts';
import { foldName, PartsError, refuseIfAny, type Problem } from './errors.ts';
import { declaredPartsFiles, depthImageReference, readPartsManifest, type PartRecord, type PartsFile } from './parts.ts';
import { inventoryPath, partsInventoryDigest, partsSha256, readRegularFile, walkPartsFiles, type PartsInventoryRow } from './partsfiles.ts';
import { decodePngBytes } from './raster/png.ts';
import { receiptObject } from './receiptproducer.ts';

export const REPLACEMENT_RECORD_SPEC = 'rig-parts-replacement/1';
export const REPLACEMENT_RECORD_PATH = /^\.parts-replacements\/[0-9a-f]{64}\.json$/;

export interface ReplacementRow extends EditedPixelCounts {
  part: string;
  receipt: EditedPartReceipt;
  depth?: {
    from_sha256: string;
    sha256: string;
    reseeded: boolean;
    support?: 'alpha-nonzero' | 'alpha-at-least-128';
    reading?: DepthReading;
  };
  /** Original manifest fields removed from live metadata during replacement. */
  historical?: Record<string, unknown>;
}

interface ReplacementRecordBase {
  spec: typeof REPLACEMENT_RECORD_SPEC;
  source_sha256: string;
  result_sha256: string;
  rig_size: [number, number];
  copied: string[];
  rederived: string[];
  omitted: string[];
}

export interface ReplacementRecord extends ReplacementRecordBase {
  change?: never;
  replaced: ReplacementRow[];
}

interface DepthUnits { near: PartDepthReference['near']; zScale: number }

export interface DepthChangeSide extends DepthUnits {
  path: string;
  bytes: number;
  sha256: string;
}

export interface DepthReplacementRecord extends ReplacementRecordBase {
  change: 'depth';
  depth_changes: Array<{ part: string; group: string | null; before: DepthChangeSide | null; after: DepthChangeSide | null }>;
  groups: Array<DepthUnits & { group: string }>;
}

export const replacementRecordPath = (source: string): string => `.parts-replacements/${source}.json`;
export const replacementHash = (value: unknown): value is string => typeof value === 'string' && SHA256_PATTERN.test(value);
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const grid = (value: unknown): value is [number, number] => Array.isArray(value) && value.length === 2 && value.every(n => count(n) && n > 0);
const changedKeys = ['changed_px', 'changed_counted_px', 'changed_excluded_px', 'removed_opaque_px'] as const;
export const REPLACEMENT_HISTORICAL_FIELDS = [
  'visible_px', 'occluded_px', 'visible_not_projected_px', 'painting_extension_px', 'provenance', 'taken_layers',
  'fringe_pushed_back', 'source_visibility', 'source_state_map', 'source_overlaps',
] as const;

export function readReplacementRecord(bytes: Uint8Array): ReplacementRecord | DepthReplacementRecord {
  const problems: Problem[] = [];
  const fail = (object: string, detail: string): void => { problems.push({ code: 'REPLACE_PART_RECORD', object, detail }); };
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { fail('replacement record', 'requires a readable UTF-8 JSON object'); }
  if (!receiptObject(raw)) {
    if (problems.length === 0) fail('replacement record', 'requires a JSON object');
    throw new PartsError(problems);
  }
  const fields = ['spec', 'source_sha256', 'result_sha256', 'rig_size', 'copied', 'rederived', 'omitted',
    ...(raw.change === 'depth' ? ['change', 'depth_changes', 'groups'] : ['replaced'])];
  for (const key of Object.keys(raw)) if (!fields.includes(key)) fail(key, 'unknown replacement record field');
  if (raw.spec !== REPLACEMENT_RECORD_SPEC) fail('spec', `requires ${REPLACEMENT_RECORD_SPEC}`);
  for (const key of ['source_sha256', 'result_sha256']) if (!replacementHash(raw[key])) fail(key, 'requires a lowercase SHA-256');
  if (!grid(raw.rig_size)) fail('rig_size', 'requires two positive safe integers');
  const paths = new Set<string>();
  for (const key of ['copied', 'rederived', 'omitted']) {
    const list = raw[key];
    if (!Array.isArray(list)) { fail(key, 'requires a sorted list of relative file paths'); continue; }
    let previous: string | undefined;
    for (const value of list) {
      if (typeof value !== 'string' || !inventoryPath(value)) { fail(key, 'requires safe relative file paths'); continue; }
      if (previous !== undefined && value <= previous) fail(key, `path ${JSON.stringify(value)} must be in code-unit order without repeats`);
      if (paths.has(value)) fail(key, `path ${JSON.stringify(value)} was already classified`);
      previous = value;
      paths.add(value);
    }
  }
  if (raw.change === 'depth') {
    checkDepthRecordFields(raw, fail);
    refuseIfAny(problems);
    return raw as unknown as DepthReplacementRecord;
  }
  const seen = new Set<string>();
  if (!Array.isArray(raw.replaced) || raw.replaced.length === 0) fail('replaced', 'requires at least one replacement row');
  else for (const [index, row] of raw.replaced.entries()) {
    const at = `replaced[${index}]`;
    if (!receiptObject(row)) { fail(at, 'requires a replacement row object'); continue; }
    const allowed = ['part', 'receipt', ...changedKeys, 'removed_opaque_regions', 'depth', 'historical'];
    for (const key of Object.keys(row)) if (!allowed.includes(key)) fail(`${at}.${key}`, 'unknown replacement row field');
    if (typeof row.part !== 'string' || row.part.trim() === '' || /[\\/\0]/.test(row.part) || row.part.startsWith('.') || seen.has(row.part)) fail(`${at}.part`, 'requires a unique file-name-safe part name');
    if (typeof row.part === 'string') seen.add(row.part);
    const invalidReceipt = editedPartReceiptProblem(row.receipt);
    if (invalidReceipt !== undefined || !receiptObject(row.receipt) || row.receipt.part !== row.part || row.receipt.sha256 === row.receipt.from_sha256) {
      fail(`${at}.receipt`, invalidReceipt ?? 'requires the enclosing part and distinct replacement and source hashes');
    }
    if (!changedKeys.every(key => count(row[key])) ||
        Number(row.changed_px) !== Number(row.changed_counted_px) + Number(row.changed_excluded_px) ||
        Number(row.removed_opaque_px) > Number(row.changed_excluded_px)) fail(at, 'change counts must be nonnegative integers and add up');
    if (Object.hasOwn(row, 'removed_opaque_regions')) {
      const regions = row.removed_opaque_regions;
      if (!Array.isArray(regions) || regions.length === 0 || !regions.every(region => receiptObject(region) &&
          Object.keys(region).sort().join(',') === 'box,px' && Array.isArray(region.box) && region.box.length === 4 &&
          region.box.every(count) && region.box[2] > 0 && region.box[3] > 0 && count(region.px) &&
          region.px > 0 && region.px <= region.box[2] * region.box[3]) ||
          regions.reduce((sum, region) => sum + Number(region.px), 0) !== row.removed_opaque_px) {
        fail(`${at}.removed_opaque_regions`, 'requires bounded nonempty region rows whose counts sum to removed_opaque_px');
      }
    }
    if (Object.hasOwn(row, 'depth')) {
      const depth = row.depth;
      if (!receiptObject(depth) || Object.keys(depth).some(key => !['from_sha256', 'sha256', 'reseeded', 'support', 'reading'].includes(key)) ||
          !replacementHash(depth.from_sha256) || !replacementHash(depth.sha256) || typeof depth.reseeded !== 'boolean' ||
          (Object.hasOwn(depth, 'support') && depth.support !== 'alpha-nonzero' && depth.support !== 'alpha-at-least-128') ||
          (Object.hasOwn(depth, 'reading') && !validDepthReading(depth.reading))) {
        fail(`${at}.depth`, 'requires both lowercase depth hashes, a boolean reseeded, and valid support or reading if present');
      }
    }
    if (Object.hasOwn(row, 'historical') && (!receiptObject(row.historical) || Object.keys(row.historical).length === 0 ||
        Object.keys(row.historical).some(key => !(REPLACEMENT_HISTORICAL_FIELDS as readonly string[]).includes(key)))) {
      fail(`${at}.historical`, 'requires original values of recognized assembly fields');
    }
  }
  refuseIfAny(problems);
  return raw as unknown as ReplacementRecord;
}

function validDepthUnits(row: Record<string, unknown>): boolean {
  return (row.near === 'black' || row.near === 'white') &&
    typeof row.zScale === 'number' && Number.isFinite(row.zScale) && row.zScale > 0;
}

function validDepthSide(side: unknown): boolean {
  return side === null || (receiptObject(side) && Object.keys(side).sort().join(',') === 'bytes,near,path,sha256,zScale' &&
    typeof side.path === 'string' && /^parts\/[^/]+\.png$/.test(side.path) && inventoryPath(side.path) &&
    count(side.bytes) && side.bytes > 0 && replacementHash(side.sha256) && validDepthUnits(side));
}

function checkDepthRecordFields(raw: Record<string, unknown>, fail: (object: string, detail: string) => void): void {
  const groups = new Map<string, Record<string, unknown>>();
  let previousGroup: string | undefined;
  if (!Array.isArray(raw.groups)) fail('groups', 'requires a sorted list of depth group rows');
  else for (const [index, row] of raw.groups.entries()) {
    const at = `groups[${index}]`;
    if (!receiptObject(row) || Object.keys(row).sort().join(',') !== 'group,near,zScale' ||
        (row.group !== 'head' && row.group !== 'body') || !validDepthUnits(row)) {
      fail(at, 'requires a head or body group, black or white near, and positive finite zScale');
      continue;
    }
    if (previousGroup !== undefined && row.group <= previousGroup) fail(at, 'groups must be in code-unit order without repeats');
    previousGroup = row.group;
    groups.set(row.group, row);
  }
  let previousPart: string | undefined;
  if (!Array.isArray(raw.depth_changes)) fail('depth_changes', 'requires a sorted list of base part depth changes');
  else for (const [index, row] of raw.depth_changes.entries()) {
    const at = `depth_changes[${index}]`;
    if (!receiptObject(row) || Object.keys(row).sort().join(',') !== 'after,before,group,part' ||
        typeof row.part !== 'string' || row.part.trim() === '' || /[\\/\0]/.test(row.part) || row.part.startsWith('.')) {
      fail(at, 'requires part, group, before and after for a file-name-safe base part');
      continue;
    }
    if (previousPart !== undefined && row.part <= previousPart) fail(at, 'parts must be in code-unit order without repeats');
    previousPart = row.part;
    if (!validDepthSide(row.before) || !validDepthSide(row.after) || (row.before === null && row.after === null)) {
      fail(at, 'requires bound depth sides or null, with at least one sheet');
    }
    if (row.after === null ? row.group !== null : typeof row.group !== 'string' || !groups.has(row.group)) {
      fail(`${at}.group`, 'requires null for a clear or a declared group for an applied sheet');
    } else if (receiptObject(row.after) && typeof row.group === 'string') {
      const units = groups.get(row.group);
      if (units === undefined || row.after.near !== units.near || row.after.zScale !== units.zScale) {
        fail(`${at}.after`, 'near and zScale must match the declared group');
      }
    }
  }
}

function validDepthReading(raw: unknown): boolean {
  const level = (value: unknown): boolean => value === null || (typeof value === 'number' && Number.isFinite(value));
  return receiptObject(raw) && Object.keys(raw).sort().join(',') === 'orderingMedian,relation,sheetMedian' &&
    level(raw.orderingMedian) && level(raw.sheetMedian) &&
    (raw.relation === 'same' || raw.relation === 'opposite' || raw.relation === 'indeterminate');
}

export function captureReplacementTree(root: string): Map<string, PartsInventoryRow> {
  const files = new Map<string, PartsInventoryRow>(), problems: Problem[] = [];
  const invalid = (path: string, detail: string): void => {
    problems.push({ code: 'REPLACE_PART_INPUT', object: path, detail });
  };
  walkPartsFiles(root, new Set(), (name, path) => {
    if (!inventoryPath(name)) { invalid(name, 'requires a safe relative file path'); return; }
    const bytes = readRegularFile(path);
    files.set(name, { path: name, bytes: bytes.length, sha256: partsSha256(bytes) });
  }, (name, error) => invalid(name, error === undefined
    ? 'found a link or special file; regular files and directories are required'
    : 'could not read a regular file or directory'));
  refuseIfAny(problems);
  return files;
}

export function digestReplacementInventory(files: ReadonlyMap<string, PartsInventoryRow>, recordPath?: string): string {
  return partsInventoryDigest([...files.values()].filter(row => row.path !== recordPath));
}

export function readBoundReplacementFile(root: string, files: ReadonlyMap<string, PartsInventoryRow>, path: string): Buffer {
  const row = files.get(path);
  let bytes: Buffer | undefined;
  if (row !== undefined) {
    try { bytes = readRegularFile(join(root, path)); }
    catch { /* A read failure invalidates the inventory binding. */ }
    if (bytes !== undefined && bytes.length === row.bytes && partsSha256(bytes) === row.sha256) return bytes;
  }
  throw new PartsError([{ code: 'REPLACE_PART_INPUT', object: path,
    detail: row === undefined ? 'file is absent from the input inventory' : 'file changed or became unreadable after the input inventory' }]);
}

/** The source digest covers all files. The result digest omits precisely the active record. */
export function replacementTreeDigest(root: string, options?: { result?: boolean }): string {
  const home = resolve(root), files = captureReplacementTree(home);
  if (options?.result !== true) return digestReplacementInventory(files);
  let raw: unknown;
  try { raw = JSON.parse(readBoundReplacementFile(home, files, 'parts.json').toString('utf8')); }
  catch { /* The result digest requires a readable manifest and an existing record. */ }
  if (!receiptObject(raw) || typeof raw.replacement_record !== 'string' || !REPLACEMENT_RECORD_PATH.test(raw.replacement_record) ||
      !files.has(raw.replacement_record)) {
    throw new PartsError([{ code: 'REPLACE_PART_RECORD', object: 'parts.json replacement_record',
      detail: 'a result digest requires a valid pointer to an existing replacement record inside the set' }]);
  }
  return digestReplacementInventory(files, raw.replacement_record);
}

type Inventory = ReadonlyMap<string, PartsInventoryRow>;
type DepthChange = DepthReplacementRecord['depth_changes'][number];
type Reject = (object: string, detail: string) => never;

function refuseRecord(code: string, object: string, detail: string): never {
  throw new PartsError([{ code, object, detail }]);
}

const refuseDepthDelta: Reject = (object, detail) => refuseRecord('DEPTH_RECORD_DELTA', object, detail);
const refuseActiveRecord: Reject = (object, detail) => refuseRecord('REPLACE_PART_RECORD', object, detail);

/** Cut-material evidence binds the whole manifest, including its active receipt pointer. */
export function refuseDepthManifestBinding(root: string, side: 'source' | 'result' = 'source', inventory?: Inventory): void {
  if (inventory?.has(CUT_MATERIAL_SOURCES) || lstatSync(join(root, CUT_MATERIAL_SOURCES), { throwIfNoEntry: false }) !== undefined) {
    refuseRecord('DEPTH_RECORD_MANIFEST_BOUND', CUT_MATERIAL_SOURCES,
      `found a ${side} manifest binding; required a ${side} set without ${CUT_MATERIAL_SOURCES}`);
  }
}

export function replacementResultProblems(pointer: string, parts: PartsFile, inventory: Inventory, record: ReplacementRecordBase): Problem[] {
  const problems: Problem[] = [];
  const reject = (object: string, detail: string): void => { problems.push({ code: 'REPLACE_PART_RECORD', object, detail }); };
  if (pointer !== replacementRecordPath(record.source_sha256)) reject(pointer, 'filename must equal the recorded source sha256');
  if (record.rig_size.some((n, i) => n !== parts.rig_size[i])) reject(pointer, 'record grid must match the manifest grid');
  const actual = digestReplacementInventory(inventory, pointer);
  if (actual !== record.result_sha256) reject(pointer, `result sha256 is ${actual}; record requires ${record.result_sha256}`);
  const retained = [...record.copied, ...record.rederived];
  const output = new Set(inventory.keys());
  output.delete(pointer);
  // Consume each path once so a duplicate cannot stand in for an unclassified file.
  if (retained.length !== output.size || retained.some(path => !output.delete(path)) || !record.rederived.includes('parts.json')) {
    reject(pointer, 'copied and rederived must classify every emitted file except this record, including rederived parts.json');
  }
  if (record.omitted.some(path => inventory.has(path))) reject(pointer, 'omitted paths must be absent from the emitted set');
  return problems;
}

interface DepthSnapshot {
  root: string;
  files: Inventory;
  parts: PartsFile;
  owners: ReadonlyMap<string, number>;
  foldedPaths: ReadonlyMap<string, ReadonlySet<string>>;
}

function depthSnapshot(root: string, files: Inventory, parts: PartsFile): DepthSnapshot {
  const owners = new Map<string, number>(), foldedPaths = new Map<string, Set<string>>();
  const addOwner = (path: string): void => {
    const key = foldName(path);
    owners.set(key, (owners.get(key) ?? 0) + 1);
  };
  for (const path of files.keys()) for (const prefix of pathPrefixes(path)) {
    const key = foldName(prefix);
    const names = foldedPaths.get(key) ?? new Set<string>();
    names.add(prefix);
    foldedPaths.set(key, names);
  }
  for (const { path, role } of declaredPartsFiles(parts)) if (role !== 'depth') addOwner(path);
  // declaredPartsFiles deduplicates references of the same role. Count every sheet owner here.
  for (const part of [...parts.parts, ...(parts.alternates ?? []).flatMap(set => set.records)]) {
    if (part.depth !== undefined) addOwner(depthImageReference(part.depth).path);
  }
  return { root, files, parts, owners, foldedPaths };
}

function pathPrefixes(path: string): string[] {
  const paths = [path];
  for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) paths.push(path.slice(0, i));
  return paths;
}

function hasUniquePath(snapshot: DepthSnapshot, path: string): boolean {
  return pathPrefixes(path).every(prefix => snapshot.foldedPaths.get(foldName(prefix))?.size === 1);
}

function readDepthSnapshot(root: string, files: Inventory): DepthSnapshot {
  let raw: unknown, parts: PartsFile;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readBoundReplacementFile(root, files, 'parts.json')));
    parts = readPartsManifest(join(root, 'parts.json'));
  } catch (error) {
    return refuseDepthDelta('parts.json', `requires a readable parts manifest: ${(error as Error).message}`);
  }
  if (!isDeepStrictEqual(raw, parts)) refuseDepthDelta('parts.json', 'manifest changed after inventory capture');
  return depthSnapshot(root, files, parts);
}

function sameFile(before: PartsInventoryRow | undefined, after: PartsInventoryRow | undefined): boolean {
  return before?.bytes === after?.bytes && before?.sha256 === after?.sha256;
}

function readDepthSide(snapshot: DepthSnapshot, part: PartRecord, reject: Reject): DepthChangeSide | null {
  if (part.depth === undefined) return null;
  const { near, zScale } = part.depth;
  const path = depthImageReference(part.depth).path, folded = foldName(path);
  const file = snapshot.files.get(path);
  if (file === undefined) return reject(path, `part "${part.name}" requires its declared depth sheet in the tree`);
  if (snapshot.owners.get(folded) !== 1 || !hasUniquePath(snapshot, path)) {
    return reject(path, `part "${part.name}" requires an unaliased depth sheet owned only by that part`);
  }
  let png;
  try { png = decodePngBytes(readBoundReplacementFile(snapshot.root, snapshot.files, path), path); }
  catch { return reject(path, `part "${part.name}" requires a readable depth PNG bound to the inventory`); }
  const problems = depthSheetProblems(png, [part.w, part.h], path);
  if (problems.length > 0) return reject(path, problems.map(problem => problem.detail).join('; '));
  return { path, bytes: file.bytes, sha256: file.sha256, near, zScale };
}

function absentSheet(snapshot: DepthSnapshot, path: string, reject: Reject): void {
  const key = foldName(path);
  if (snapshot.foldedPaths.has(key) || snapshot.owners.has(key)) {
    reject(path, 'a one-sided depth sheet path must be unused and absent on the other side of the derivation');
  }
}

function depthFileChanges(changes: readonly DepthChange[], reject: Reject): { rederived: Set<string>; omitted: Set<string> } {
  const rederived = new Set(['parts.json']), omitted = new Set<string>(), owners = new Map<string, string>();
  for (const { part, before, after } of changes) {
    for (const side of [before, after]) {
      if (side === null) continue;
      const key = foldName(side.path), owner = owners.get(key);
      if ((owner !== undefined && owner !== part) ||
          (before !== null && after !== null && before.path !== after.path && foldName(before.path) === foldName(after.path))) {
        reject(side.path, 'depth change rows must own distinct paths without case or Unicode aliases');
      }
      owners.set(key, part);
    }
    if (before !== null && before.path !== after?.path) omitted.add(before.path);
    if (after !== null && (after.path !== before?.path || !sameFile(before ?? undefined, after))) rederived.add(after.path);
  }
  return { rederived, omitted };
}

/** Check the live claims using only the result. Earlier claims bind their own snapshots. */
export function verifyDepthReplacementResult(root: string, parts: PartsFile, files: Inventory, record: DepthReplacementRecord): void {
  refuseDepthManifestBinding(root, 'result', files);
  const pointer = replacementRecordPath(record.source_sha256);
  refuseIfAny(replacementResultProblems(parts.replacement_record ?? '', parts, files, record));
  const result = depthSnapshot(root, files, parts);
  if (!files.has(pointer) || !hasUniquePath(result, pointer)) {
    refuseActiveRecord(pointer, 'requires one unaliased active depth receipt');
  }
  const { rederived, omitted } = depthFileChanges(record.depth_changes, refuseActiveRecord);
  if (!isDeepStrictEqual(record.rederived, [...rederived].sort()) || !isDeepStrictEqual(record.omitted, [...omitted].sort())) {
    refuseActiveRecord(pointer, 'rederived and omitted must classify only parts.json and the sheet byte changes in depth_changes');
  }
  const baseParts = new Map(parts.parts.map(part => [part.name, part]));
  for (const { part, before, after } of record.depth_changes) {
    const entry = baseParts.get(part);
    if (entry === undefined) refuseActiveRecord(part, 'depth change names no base part in parts.json');
    const actual = readDepthSide(result, entry, refuseActiveRecord);
    if (!isDeepStrictEqual(after, actual)) refuseActiveRecord(part, 'after side must match the manifest depth, sheet byte length and sha256');
    if (before !== null && before.path !== after?.path) absentSheet(result, before.path, refuseActiveRecord);
  }
}

function manifestWithoutChanges(file: PartsFile, changed: ReadonlySet<string>): object {
  const { replacement_record: _pointer, parts, ...rest } = file;
  return { ...rest, parts: parts.map(part => {
    if (!changed.has(part.name)) return part;
    const { depth: _depth, ...unchanged } = part;
    return unchanged;
  }) };
}

function deriveDepthRecord(
  source: DepthSnapshot, result: DepthSnapshot, sourceHash: string, groups: ReadonlyMap<string, DepthUnits>,
  partGroups: ReadonlyMap<string, string | null>,
): DepthReplacementRecord {
  refuseDepthManifestBinding(source.root, 'source', source.files);
  refuseDepthManifestBinding(result.root, 'result', result.files);
  const pointer = replacementRecordPath(sourceHash);
  if (result.parts.replacement_record !== pointer || source.foldedPaths.has(foldName(pointer))) {
    refuseDepthDelta('parts.json replacement_record', 'requires a new receipt path named by the source digest');
  }
  const prior = source.parts.replacement_record;
  if (prior === undefined ? [...source.files.keys()].some(path => REPLACEMENT_RECORD_PATH.test(path)) : !source.files.has(prior)) {
    refuseActiveRecord('parts.json replacement_record', 'the source receipt history requires an existing active record');
  }
  const resultParts = new Map(result.parts.parts.map(part => [part.name, part]));
  const changes = new Map<string, DepthChange>();
  for (const part of source.parts.parts) {
    const next = resultParts.get(part.name);
    if (next === undefined) refuseDepthDelta(part.name, 'the result must keep every source base part');
    const from = part.depth === undefined ? undefined : source.files.get(depthImageReference(part.depth).path);
    const to = next.depth === undefined ? undefined : result.files.get(depthImageReference(next.depth).path);
    if (isDeepStrictEqual(part.depth, next.depth) && sameFile(from, to)) continue;
    const group = partGroups.get(part.name);
    if (group === undefined) refuseDepthDelta(part.name, 'changed depth requires an explicit group or clear');
    const before = readDepthSide(source, part, refuseDepthDelta), after = readDepthSide(result, next, refuseDepthDelta);
    if (before !== null && before.path !== after?.path) absentSheet(result, before.path, refuseDepthDelta);
    if (after !== null && after.path !== before?.path) absentSheet(source, after.path, refuseDepthDelta);
    changes.set(part.name, { part: part.name, group, before, after });
  }
  const changed = new Set(changes.keys());
  if (!isDeepStrictEqual(manifestWithoutChanges(source.parts, changed), manifestWithoutChanges(result.parts, changed))) {
    refuseDepthDelta('parts.json', 'the manifests differ outside the active receipt pointer and the changed base part depth subtrees');
  }
  const depth_changes = [...changes.keys()].sort().map(part => changes.get(part)!);
  const groupRows = [...groups.keys()].sort().map(group => {
    const { near, zScale } = groups.get(group)!;
    return { group, near, zScale };
  });
  checkDepthRecordFields({ depth_changes, groups: groupRows }, refuseDepthDelta);
  const { rederived, omitted } = depthFileChanges(depth_changes, refuseDepthDelta);
  const copied: string[] = [];
  const paths = new Set([...source.files.keys(), ...result.files.keys()]);
  paths.delete(pointer);
  for (const path of [...paths].sort()) {
    if (rederived.has(path) || omitted.has(path)) continue;
    const before = source.files.get(path), after = result.files.get(path);
    if (before === undefined || after === undefined || !sameFile(before, after)) {
      refuseDepthDelta(path, 'non-depth files, including prior receipts, must keep their paths, byte lengths and sha256 values');
    }
    copied.push(path);
  }
  return { spec: REPLACEMENT_RECORD_SPEC, change: 'depth', source_sha256: sourceHash,
    result_sha256: digestReplacementInventory(result.files, pointer), rig_size: result.parts.rig_size,
    depth_changes, groups: groupRows, copied, rederived: [...rederived].sort(), omitted: [...omitted].sort() };
}

/** Derive the record for a staged result whose active pointer is set and whose receipt is still absent. */
export function createDepthReplacementRecord(
  sourceRoot: string, resultRoot: string, groups: ReadonlyMap<string, DepthUnits>, partGroups: ReadonlyMap<string, string | null>,
): DepthReplacementRecord {
  const sourceHome = resolve(sourceRoot), resultHome = resolve(resultRoot);
  const source = readDepthSnapshot(sourceHome, captureReplacementTree(sourceHome));
  const result = readDepthSnapshot(resultHome, captureReplacementTree(resultHome));
  const sourceHash = digestReplacementInventory(source.files), pointer = replacementRecordPath(sourceHash);
  if (result.foldedPaths.has(foldName(pointer))) refuseDepthDelta(pointer, 'the staged result must leave the new receipt path unused');
  return deriveDepthRecord(source, result, sourceHash, groups, partGroups);
}

/** Verify that the active receipt proves exactly the observed depth-only derivation. */
export function verifyDepthReplacementDelta(sourceRoot: string, resultRoot: string): DepthReplacementRecord {
  const sourceHome = resolve(sourceRoot), resultHome = resolve(resultRoot);
  const sourceFiles = captureReplacementTree(sourceHome);
  const result = readDepthSnapshot(resultHome, captureReplacementTree(resultHome));
  const pointer = result.parts.replacement_record;
  if (pointer === undefined || !result.files.has(pointer)) refuseActiveRecord('parts.json replacement_record', 'requires an active depth receipt in the result');
  const record = readReplacementRecord(readBoundReplacementFile(result.root, result.files, pointer));
  if (record.change !== 'depth') refuseActiveRecord(pointer, 'requires an active depth receipt');
  if (pointer !== replacementRecordPath(record.source_sha256)) refuseActiveRecord(pointer, 'filename must equal the recorded source sha256');
  const sourceHash = digestReplacementInventory(sourceFiles);
  if (sourceHash !== record.source_sha256) {
    refuseRecord('REPLACE_PART_SOURCE_HASH', 'recorded set', `found sha256 ${sourceHash} — required sha256 ${record.source_sha256}`);
  }
  const source = readDepthSnapshot(sourceHome, sourceFiles);
  const groups = new Map(record.groups.map(row => [row.group, row]));
  const partGroups = new Map(record.depth_changes.map(row => [row.part, row.group]));
  const observed = deriveDepthRecord(source, result, sourceHash, groups, partGroups);
  for (const key of ['depth_changes', 'copied', 'rederived', 'omitted'] as const) {
    if (!isDeepStrictEqual(observed[key], record[key])) refuseDepthDelta(key, 'receipt claims must match the observed source and result delta');
  }
  verifyDepthReplacementResult(result.root, result.parts, result.files, record);
  return record;
}
