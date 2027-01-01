import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import type { AssembleResult } from './assemble.ts';
import { BUILD_RUN_FILE, ERROR_MAP_FILE } from './build.ts';
import type { AssembleWrapperReadings, BuildWrapperRole } from './build-sources.ts';
import { CUT_MATERIAL_SOURCES } from './cutmaterial.ts';
import { EDGE_RESIDUAL_FILE } from './edgeresidual.ts';
import { PartsError } from './errors.ts';
import type { WrapperManifestReading, WrapperReadings } from './layers.ts';
import { LAYOUT_FILE } from './limblayout.ts';
import { PAINTING_ALLOCATION_FILE } from './paintingedges.ts';
import { FIGURE_MASK_FILE, PAINTING_IN_RIG_FILE } from './parts.ts';
import { STAGE_MAP_FILE } from './provenance.ts';
import { rigJsonText } from './rig-flatten.ts';
import { type RigOutput, SETS_FILE } from './rig-model.ts';
import { sortCodeUnits } from './runstamp-outputs.ts';
import { buildRunRecord, buildRunStamp } from './runstamp-records.ts';
import {
  CHECK_RUN_FILE, COMPOSE_RUN_FILE, RUN_STAMP_FILE, type RunRecord, type RunRecordInput, type RunStamp, type RunStampInput, type RunStampPackage,
  type AssembleWrapperInputs, type BoundWrapperInputs, type RunStampInputEntry, type WrapperRole,
} from './runstamp-types.ts';
import { SOURCE_COVER_FILE } from './sourcecover.ts';
import { SUPPORT_DOMAINS_FILE } from './supportdomains.ts';

export type { BuildWrapperRole };
export { argvPathFromOut, linkRuleFor, type PlatformPath, realWhereItExists, recordedConfigPath, recordedInputPath } from './outputpaths.ts';
export { type ArgvTable, argvReplayProblems, effectiveArgv, recordArgv } from './runstamp-argv.ts';
export { buildAssembleInputs } from './runstamp-inputs.ts';
export { isRunRecordFile } from './runstamp-outputs.ts';
export { buildRunRecord, buildRunStamp };
export type { BoundWrapperInputs, RunStampInputEntry };
export { BUILD_RUN_FILE, CHECK_RUN_FILE, COMPOSE_RUN_FILE, RUN_STAMP_FILE };
export {
  BUILD_RUN_RECORD_SPEC, COMPOSE_RUN_SPEC, RUN_RECORD_SPEC, RUN_STAMP_INPUT_ROLES, RUN_STAMP_SPEC,
  type BuildRunInputRole, type ComposeRun, type PartsRoute, type RunRecord, type RunRecordCommand,
  type RunRecordInput, type RunStamp, type RunStampAssembleInputs, type RunStampCommand, type RunStampFileEntry,
  type RunStampInput, type RunStampInputRole, type RunStampPackage,
} from './runstamp-types.ts';

function refuseWrapperPath(object: string, detail: string): never {
  throw new PartsError([{ code: 'ASSEMBLE_WRAPPER_PNG_PATH', object, detail }]);
}

function bindWrapperRoleReadings<Role extends string>(
  entries: ReadonlyArray<readonly [Role, WrapperReadings | undefined]>,
): BoundWrapperInputs<Role> | undefined {
  const manifests: Partial<Record<Role, WrapperManifestReading>> = {};
  const pngs: RunStampInputEntry<Role>[] = [];
  let anyManifest = false;
  let badDigest: { object: string; detail: string } | undefined;
  for (const [role, reading] of entries) {
    if (reading?.manifest === undefined) continue;
    const manifest = reading.manifest;
    if (manifest === null || typeof manifest !== 'object' || !Object.hasOwn(reading, 'manifest') ||
        !Object.hasOwn(manifest, 'path') || typeof manifest.path !== 'string') {
      refuseWrapperPath(`${role} wrapper manifest`, 'has no explicit path string; the selected manifest path is required');
    }
    if (manifest.path === '' || manifest.path.includes('\0')) {
      refuseWrapperPath(`${role} wrapper manifest`, 'is empty or contains a NUL; a non-empty path without NUL is required');
    }
    anyManifest = true;
    manifests[role] = manifest;
    const dir = dirname(manifest.path);
    const hashes = new Map<string, string>();
    if (!Array.isArray(reading.pngs)) {
      refuseWrapperPath(`${role} wrapper PNGs`, 'has no array of selected files; an explicit array is required');
    }
    for (let i = 0; i < reading.pngs.length; i++) {
      const png = Object.hasOwn(reading.pngs, i) ? reading.pngs[i] : undefined;
      if (png === undefined || png === null || !Object.hasOwn(png, 'path') || typeof png.path !== 'string') {
        refuseWrapperPath(`${role} wrapper PNG[${i}]`, 'has no explicit path string; the selected PNG path is required');
      }
      const file = png.path;
      const object = `${role} wrapper PNG ${JSON.stringify(file)}`;
      const path = relative(dir, file).split(sep).join('/');
      if (file === '' || path === '' || path === '..' || path.startsWith('../') || path.startsWith('/') ||
          /^[a-z]:/i.test(path) || path.includes('\\') || path.includes('\0')) {
        refuseWrapperPath(object,
          `relative path ${JSON.stringify(path)} found; a canonical slash-delimited path within ${JSON.stringify(dir)} without a drive prefix, backslash or NUL is required`);
      }
      const sha256 = Object.hasOwn(png, 'sha256') ? png.sha256 : undefined;
      if (typeof sha256 !== 'string' || sha256.length !== 64 || /[^0-9a-f]/.test(sha256)) {
        // Legacy path and digest conflicts retain precedence over new malformed-row checks.
        badDigest ??= {
          object,
          detail: `found ${typeof sha256 === 'string' ? `a string of length ${sha256.length}` : sha256 === null ? 'null' : typeof sha256}; a lowercase hexadecimal SHA-256 digest is required`,
        };
        continue;
      }
      const previous = hashes.get(path);
      if (previous !== undefined && previous !== sha256) {
        throw new PartsError([{
          code: 'ASSEMBLE_WRAPPER_PNG_CONFLICT',
          object: `${role} wrapper PNG ${JSON.stringify(path)}`,
          detail: `found SHA-256 ${previous} and ${sha256}; one digest per role and path is required`,
        }]);
      }
      hashes.set(path, sha256);
    }
    for (const path of [...hashes.keys()].sort()) pngs.push({ role, path, sha256: hashes.get(path)! });
  }
  if (badDigest !== undefined) {
    throw new PartsError([{ code: 'ASSEMBLE_WRAPPER_PNG_DIGEST', ...badDigest }]);
  }
  return anyManifest ? { manifests, pngs } : undefined;
}

/** Validate the primary wrappers' consumed files before assemble can publish its outputs. */
export function bindAssembleWrapperInputs(readings: AssembleWrapperReadings): AssembleWrapperInputs | undefined {
  return bindWrapperRoleReadings<WrapperRole>([
    ['full', readings.full],
    ['head', readings.head],
  ]);
}

/** Validate the primary and `--alt` wrappers' consumed files before build's assemble worker publishes its outputs. */
export function bindBuildWrapperInputs(readings: AssembleWrapperReadings): BoundWrapperInputs<BuildWrapperRole> | undefined {
  const entries: Array<readonly [BuildWrapperRole, WrapperReadings | undefined]> = [
    ['full', readings.full],
    ['head', readings.head],
  ];
  readings.alts?.forEach((alt, i) => {
    entries.push([`alt[${i}].full`, alt.full], [`alt[${i}].head`, alt.head]);
  });
  return bindWrapperRoleReadings(entries);
}

/** Remove `<outDir>/run.json` before a stage starts so a refused run never leaves a stale stamp behind. */
export function clearRunStamp(outDir: string): void {
  rmSync(join(outDir, RUN_STAMP_FILE), { force: true });
}

/** Remove a previous compose record before CLI prevalidation or the compose stage begins. */
export function clearComposeRun(outDir: string): void {
  rmSync(join(outDir, COMPOSE_RUN_FILE), { force: true });
}

/**
 * Read package `name` and `version` from `package.json`, refusing with `RUN_STAMP_PACKAGE`
 * when the file is missing, invalid JSON, or lacks a non-empty string `name` or `version`.
 */
export function readPackageIdentity(pkgPath: string): RunStampPackage {
  if (!existsSync(pkgPath)) {
    throw new PartsError([{ code: 'RUN_STAMP_PACKAGE', object: pkgPath, detail: 'no such file; a package.json with non-empty string "name" and "version" is required to write run.json' }]);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(pkgPath, 'utf8'));
  } catch (err) {
    throw new PartsError([{ code: 'RUN_STAMP_PACKAGE', object: pkgPath, detail: `${(err as Error).message}; valid JSON with non-empty string "name" and "version" is required to write run.json` }]);
  }
  const obj = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  const name = obj !== null && Object.hasOwn(obj, 'name') && typeof obj.name === 'string' ? obj.name.trim() : '';
  const version = obj !== null && Object.hasOwn(obj, 'version') && typeof obj.version === 'string' ? obj.version.trim() : '';
  if (name === '' || version === '') {
    const missing = [...(name === '' ? ['name'] : []), ...(version === '' ? ['version'] : [])].join(' and ');
    throw new PartsError([{ code: 'RUN_STAMP_PACKAGE', object: pkgPath, detail: `missing non-empty string ${missing}; both "name" and "version" are required to write run.json` }]);
  }
  return { name, version };
}

/** The exact relative output paths `rigStage` writes under `--out`, derived from its returned `RigOutput`. */
export function rigOutputFiles(rig: RigOutput): string[] {
  return sortCodeUnits([
    'rig.json',
    'motion.json',
    'mesh_report.json',
    ...(rig.depthReferences === undefined ? [] : ['depth_sheets.json']),
    ...(rig.sets === undefined ? [] : [SETS_FILE]),
    ...(rig.layout === undefined ? [] : [LAYOUT_FILE]),
    ...rig.images.map(([file]) => `images/${file}`),
  ]);
}

function writtenAllocationReports(allocationPath: string): string[] {
  if (!existsSync(allocationPath)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(allocationPath, 'utf8'));
    if (
      parsed !== null &&
      typeof parsed === 'object' &&
      'written_reports' in parsed &&
      Array.isArray(parsed.written_reports)
    ) {
      return parsed.written_reports
        .filter((f): f is string => typeof f === 'string' && f.startsWith('painting_allocation.') && f.endsWith('.json') && basename(f) === f);
    }
  } catch {
    return [];
  }
  return [];
}

/** Build writes the allocation beside parts.json and names its current alternate reports there. */
export function buildAllocationOutputFiles(outDir: string): string[] {
  const allocationPath = join(outDir, PAINTING_ALLOCATION_FILE);
  if (!existsSync(allocationPath)) return [];
  return [PAINTING_ALLOCATION_FILE, ...writtenAllocationReports(allocationPath)];
}

/** The exact relative output paths `assembleStage` writes under `--out`, derived from its returned `AssembleResult`. */
export function assembleOutputFiles(outDir: string, result: AssembleResult): string[] {
  return sortCodeUnits([
    'rig/parts.json',
    `rig/${PAINTING_IN_RIG_FILE}`,
    `rig/${SOURCE_COVER_FILE}`,
    `rig/${SUPPORT_DOMAINS_FILE}`,
    ...(result.stageMap === undefined ? [] : [`rig/${STAGE_MAP_FILE}`]),
    ...(result.edgeResiduals === undefined ? [] : [`rig/${EDGE_RESIDUAL_FILE}`]),
    ...(result.paintingEdges?.allocation === undefined ? [] : [
      `rig/${PAINTING_ALLOCATION_FILE}`,
      ...writtenAllocationReports(join(outDir, 'rig', PAINTING_ALLOCATION_FILE)).map((file) => `rig/${file}`),
    ]),
    ...(existsSync(join(outDir, 'rig', CUT_MATERIAL_SOURCES)) ? [`rig/${CUT_MATERIAL_SOURCES}`] : []),
    ...result.parts.parts.flatMap((p) => [`rig/parts/${p.name}.png`, ...(p.depth === undefined ? [] : [`rig/parts/${p.depth.image}`]), ...(p.source_state_map === undefined ? [] : [`rig/parts/${p.source_state_map.image}`])]),
    ...(result.parts.alternates ?? []).flatMap((alt) =>
      alt.records.flatMap((p) => [`rig/parts/${alt.name}_${p.name}.png`, ...(p.depth === undefined ? [] : [`rig/parts/${p.depth.image}`]), ...(p.source_state_map === undefined ? [] : [`rig/parts/${p.source_state_map.image}`])]),
    ),
    'render/recomposite_rig.png',
    `render/${ERROR_MAP_FILE}`,
    ...(result.figure === null ? [] : [`render/${FIGURE_MASK_FILE}`, `rig/${FIGURE_MASK_FILE}`]),
  ]);
}

/**
 * Format and write `<outDir>/run.json` (`spec: "rig-run/1"`). Called by the CLI
 * only after the command's gate and output writes have succeeded.
 */
export function writeRunStamp(input: RunStampInput): RunStamp {
  const stamp = buildRunStamp(input);
  writeFileSync(join(input.outDir, RUN_STAMP_FILE), rigJsonText(stamp));
  return stamp;
}

/** Remove a previous record before the command starts, so a refused run leaves none behind. */
export function clearRunRecord(outDir: string, file: string): void {
  rmSync(join(outDir, file), { force: true });
}

/** Write `<outDir>/check-run.json` or `<outDir>/build-run.json`, after the command's report is on disk. */
export function writeRunRecord(input: RunRecordInput): RunRecord {
  const record = buildRunRecord(input);
  writeFileSync(join(input.outDir, input.command === 'check' ? CHECK_RUN_FILE : BUILD_RUN_FILE), rigJsonText(record));
  return record;
}
