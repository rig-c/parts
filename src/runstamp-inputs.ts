import { statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { WrapperManifestReading } from './layers.ts';
import { recordedInputPath } from './outputpaths.ts';
import { sha256OnDisk } from './runstamp-outputs.ts';
import type { AssembleWrapperInputs, BuildRunInputs, BuildRunInputRole, RunStampAssembleInputs, RunStampInputEntry, RunStampInputRole } from './runstamp-types.ts';

type RunInputPaths<Role extends string> = Array<readonly [Role, string | null | undefined]>;

/** Name and hash the same file. A See-through directory names its manifest (issue #1554). */
function recordInputs<Role extends string>(paths: RunInputPaths<Role>, outDir: string, cwd: string,
  manifests?: Partial<Record<Role, WrapperManifestReading>>,
): RunStampInputEntry<Role>[] {
  const entries: RunStampInputEntry<Role>[] = [];
  for (const [role, given] of paths) {
    if (given === undefined || given === null) continue;
    const resolved = resolve(cwd, given);
    const manifest = manifests !== undefined && Object.hasOwn(manifests, role) ? manifests[role] : undefined;
    const isDir = manifest?.givenAsDirectory ?? statSync(resolved).isDirectory();
    entries.push({
      role,
      path: recordedInputPath(given, outDir, cwd, isDir),
      sha256: manifest?.sha256 ?? sha256OnDisk(isDir ? join(resolved, 'layers.json') : resolved),
    });
  }
  return entries;
}

/** The ordered inputs (`source`, `full`, and `head` when given) for an `assemble` run stamp. */
export function buildAssembleInputs(inputs: RunStampAssembleInputs, outDir: string, manifests?: AssembleWrapperInputs['manifests']): RunStampInputEntry[] {
  return recordInputs<RunStampInputRole>([
    ['source', inputs.source],
    ['full', inputs.full],
    ['head', inputs.head],
  ], outDir, inputs.cwd ?? process.cwd(), manifests);
}

export function buildRunInputs(inputs: BuildRunInputs, outDir: string): RunStampInputEntry<BuildRunInputRole>[] {
  const paths: RunInputPaths<BuildRunInputRole> = [
    ['source', inputs.source],
    ['full', inputs.full],
    ['head', inputs.head],
    ['requirements', inputs.requirements],
    ['environment', inputs.environment],
    ['wind-band', inputs.windBand],
  ];
  inputs.alts?.forEach(({ source, full, head }, i) => {
    paths.push([`alt[${i}].source`, source], [`alt[${i}].full`, full], [`alt[${i}].head`, head]);
  });
  return recordInputs(paths, outDir, inputs.cwd ?? process.cwd());
}
