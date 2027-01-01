import { realpathSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { recordedConfigPath } from './outputpaths.ts';
import { copyRunArgv } from './runstamp-argv.ts';
import { buildAssembleInputs, buildRunInputs } from './runstamp-inputs.ts';
import { recordOutputFiles, sha256OnDisk, stampOutputFiles } from './runstamp-outputs.ts';
import { BUILD_RUN_RECORD_SPEC, RUN_RECORD_SPEC, RUN_STAMP_SPEC, type RunRecord, type RunRecordInput, type RunStamp, type RunStampInput } from './runstamp-types.ts';

function relativeToOutRoot(outDir: string, targetPath: string): string {
  const realOut = realpathSync(resolve(outDir));
  const realTarget = realpathSync(resolve(targetPath));
  return relative(realOut, realTarget).split(sep).join('/');
}

/**
 * Build a `rig-run/1` run stamp from the files actually written by the stage under `outDir`
 * and the config file on disk, using the caller-supplied package metadata and
 * UTC ISO-8601 timestamps. Pure with respect to the clock: no time is read here.
 */
export function buildRunStamp(input: RunStampInput): RunStamp {
  const outputs = stampOutputFiles(input.outDir, input.outputPaths);
  const wrapperInputs = input.command === 'assemble' ? input.wrapperInputs : undefined;
  const inputs = input.inputs === undefined ? undefined : buildAssembleInputs(input.inputs, input.outDir, wrapperInputs?.manifests);
  return {
    spec: RUN_STAMP_SPEC,
    package: {
      name: input.pkg.name,
      version: input.pkg.version,
    },
    command: input.command,
    ...(input.command === 'assemble' && input.route !== undefined ? { route: input.route } : {}),
    started_at: input.startedAt,
    finished_at: input.finishedAt,
    config: {
      path: relativeToOutRoot(input.outDir, input.configPath),
      sha256: sha256OnDisk(input.configPath),
    },
    ...(input.command !== 'rig' || input.partsInput === undefined ? {} : {
      parts_input: {
        path: relativeToOutRoot(input.outDir, input.partsInput.path) || '.',
        sha256: input.partsInput.sha256,
      },
    }),
    ...(inputs === undefined ? {} : { inputs }),
    ...(wrapperInputs === undefined ? {} : { wrapper_pngs: wrapperInputs.pngs }),
    outputs,
  };
}

/** Build a run record from the files on disk using the caller's timestamps. */
export function buildRunRecord(input: RunRecordInput): RunRecord {
  const pkg = { name: input.pkg.name, version: input.pkg.version };
  const times = {
    started_at: input.startedAt,
    finished_at: input.finishedAt,
  };
  const tail = {
    outputs: recordOutputFiles(input.outDir, input.outputs),
    argv: copyRunArgv(input.command, input.argv),
  };
  if (input.command === 'check') return {
    spec: RUN_RECORD_SPEC,
    package: pkg,
    command: 'check',
    ...times,
    ...(input.partsInput === undefined ? {} : {
      parts_input: {
        path: recordedConfigPath(input.outDir, input.partsInput.path) || '.',
        sha256: input.partsInput.sha256,
      },
    }),
    ...tail,
  };
  return {
    spec: BUILD_RUN_RECORD_SPEC,
    package: pkg,
    command: 'build',
    ...(input.route === undefined ? {} : { route: input.route }),
    ...times,
    config: { path: recordedConfigPath(input.outDir, input.configPath), sha256: sha256OnDisk(input.configPath) },
    inputs: buildRunInputs(input.inputs, input.outDir),
    ...(input.wrapperPngs === undefined || input.wrapperPngs.length === 0
      ? {}
      : { wrapper_pngs: input.wrapperPngs.map(({ role, path, sha256 }) => ({ role, path, sha256 })) }),
    ...tail,
  };
}
