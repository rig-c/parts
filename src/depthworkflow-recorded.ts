import { existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { CUT_MATERIAL_SOURCES } from './cutmaterial.ts';
import { depthMapFail as fail } from './depthmaps.ts';
import { foldName, PartsError } from './errors.ts';
import type { PartsFile, readParts } from './parts.ts';
import { withinPartsPath, type PartsInventoryRow } from './partsfiles.ts';
import type { verifyReplacementRecord } from './replaceparts.ts';
import { text } from './depthworkflow-io.ts';
import { object, type Group, type Obj } from './depthworkflow-recipe.ts';

type ReplacementIO = Pick<typeof import('./replacementrecord.ts'),
  'captureReplacementTree' | 'digestReplacementInventory' | 'readBoundReplacementFile' |
  'replacementRecordPath' | 'createDepthReplacementRecord'> & {
  readParts: typeof readParts;
  verifyReplacementRecord: typeof verifyReplacementRecord;
};

export interface RecordedDepthSource {
  root: string;
  requestedOut: string;
  out: string;
  digest: string;
  pointer: string;
  inventory: ReadonlyMap<string, PartsInventoryRow>;
  file: PartsFile;
  manifest: Obj;
}

function depthBundlePath(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  return join(depthBundlePath(dirname(path)), basename(path));
}

function depthBundleOutput(path: string, source: string, inputs: readonly string[]): string {
  const target = resolve(path);
  const refuse = (): never => fail('DEPTH_RECORD_OUTPUT', '--out', 'found an unavailable, occupied or overlapping path; required an absent directory disjoint from all inputs');
  try {
    if (lstatSync(target, { throwIfNoEntry: false }) !== undefined) return refuse();
    const out = depthBundlePath(target);
    if (withinPartsPath(source, out)) return refuse();
    for (const input of [source, ...inputs]) {
      const full = resolve(input);
      if (withinPartsPath(target, full) || withinPartsPath(out, depthBundlePath(full))) return refuse();
    }
    return out;
  } catch (error) {
    if (error instanceof PartsError) throw error;
    return refuse();
  }
}

export function recordedDepthSource(
  input: { parts: string; out: string }, digest: string, paths: readonly string[], io: ReplacementIO,
): RecordedDepthSource {
  const path = resolve(input.parts);
  if (!lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) {
    fail('REPLACE_PART_INPUT', '--parts', 'found a missing, linked or non-directory source; required a regular parts root');
  }
  const root = realpathSync(path);
  const out = depthBundleOutput(input.out, root, paths);
  if (lstatSync(join(root, CUT_MATERIAL_SOURCES), { throwIfNoEntry: false }) !== undefined) {
    fail('DEPTH_RECORD_MANIFEST_BOUND', CUT_MATERIAL_SOURCES, 'found a source manifest binding; required a source set without cut_material_sources.json');
  }
  const inventory = io.captureReplacementTree(root), actual = io.digestReplacementInventory(inventory);
  if (actual !== digest) {
    fail('REPLACE_PART_SOURCE_HASH', 'recorded set', `found sha256 ${actual} — required sha256 ${digest}`);
  }
  const file = io.readParts(join(root, 'parts.json'));
  const manifest = object(JSON.parse(io.readBoundReplacementFile(root, inventory, 'parts.json').toString('utf8')), 'parts.json');
  if (text(file) !== text(manifest)) fail('REPLACE_PART_INPUT', 'parts.json', 'manifest changed while reading the source inventory');
  io.verifyReplacementRecord(root, file);
  const pointer = io.replacementRecordPath(digest);
  if ([...inventory.keys()].some(path => foldName(path) === pointer)) {
    fail('DEPTH_RECORD_OUTPUT', pointer, 'found an existing source receipt path; required a new active receipt path');
  }
  return { root, requestedOut: resolve(input.out), out, digest, pointer, inventory, file, manifest };
}

export function writeDepthBundle(
  source: RecordedDepthSource, parts: Obj, config: Obj, report: Obj,
  writes: ReadonlyMap<string, Uint8Array>, removed: ReadonlySet<string>,
  groups: ReadonlyMap<string, Group>, partGroups: ReadonlyMap<string, string | null>, io: ReplacementIO,
): void {
  const parent = dirname(source.out);
  const refuse = (): never => fail('DEPTH_RECORD_OUTPUT', '--out', 'found an unavailable or occupied destination; required an absent directory in a writable, stable parent');
  const available = (): boolean => realpathSync(parent) === parent && depthBundlePath(source.requestedOut) === source.out &&
    lstatSync(source.out, { throwIfNoEntry: false }) === undefined;
  let scratch: string;
  try {
    mkdirSync(parent, { recursive: true });
    if (!available()) return refuse();
    scratch = mkdtempSync(join(parent, '.depth-apply-'));
  } catch (error) {
    if (error instanceof PartsError) throw error;
    return refuse();
  }
  try {
    const stage = join(scratch, 'bundle');
    const set = join(stage, 'set');
    const emit = (path: string, bytes: Uint8Array | string): void => {
      const target = join(set, path);
      try {
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, bytes, { flag: 'wx' });
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code === 'EEXIST' || code === 'ENOTDIR' || code === 'EISDIR') {
          fail('DEPTH_RECORD_DELTA', path, 'found a file or directory alias in the staged set; required a unique owned path');
        }
        refuse();
      }
    };
    for (const path of source.inventory.keys()) {
      if (path !== 'parts.json' && !removed.has(path)) emit(path, io.readBoundReplacementFile(source.root, source.inventory, path));
    }
    for (const [file, bytes] of writes) emit(`parts/${file}`, bytes);
    parts.replacement_record = source.pointer;
    emit('parts.json', text(parts));
    const record = io.createDepthReplacementRecord(source.root, set, groups, partGroups);
    emit(source.pointer, text(record));
    io.verifyReplacementRecord(set, io.readParts(join(set, 'parts.json')));
    try {
      writeFileSync(join(stage, 'config.json'), text(config), { flag: 'wx' });
      writeFileSync(join(stage, 'depth-report.json'), text(report), { flag: 'wx' });
    } catch { return refuse(); }

    const actual = io.digestReplacementInventory(io.captureReplacementTree(source.root));
    if (actual !== source.digest) {
      fail('REPLACE_PART_SOURCE_HASH', 'recorded set', `found sha256 ${actual} before publication — required sha256 ${source.digest}`);
    }
    try {
      if (!available()) return refuse();
      renameSync(stage, source.out);
    } catch (error) {
      if (error instanceof PartsError) throw error;
      return refuse();
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
