/** Browser-free replacement record schema and deterministic parts-tree digest. */
import { join, resolve } from 'node:path';
import { SHA256_PATTERN } from './editreceipt.ts';
import { editedPartReceiptProblem, type EditedPartReceipt, type EditedPixelCounts } from './editedparts.ts';
import { PartsError, refuseIfAny, type Problem } from './errors.ts';
import { inventoryPath, partsInventoryDigest, partsSha256, readRegularFile, walkPartsFiles, type PartsInventoryRow } from './partsfiles.ts';
import { receiptObject } from './receiptproducer.ts';
import type { DepthReading } from './depthsheets.ts';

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

export interface ReplacementRecord {
  spec: typeof REPLACEMENT_RECORD_SPEC;
  source_sha256: string;
  result_sha256: string;
  rig_size: [number, number];
  replaced: ReplacementRow[];
  copied: string[];
  rederived: string[];
  omitted: string[];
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

export function readReplacementRecord(bytes: Uint8Array): ReplacementRecord {
  const problems: Problem[] = [];
  const fail = (object: string, detail: string): void => { problems.push({ code: 'REPLACE_PART_RECORD', object, detail }); };
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { fail('replacement record', 'requires a readable UTF-8 JSON object'); }
  if (!receiptObject(raw)) {
    if (problems.length === 0) fail('replacement record', 'requires a JSON object');
    throw new PartsError(problems);
  }
  const fields = ['spec', 'source_sha256', 'result_sha256', 'rig_size', 'replaced', 'copied', 'rederived', 'omitted'];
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
