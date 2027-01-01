import type { WrapperManifestReading } from './layers.ts';

export const RUN_STAMP_SPEC = 'rig-run/1' as const;
export const RUN_STAMP_FILE = 'run.json' as const;
export const COMPOSE_RUN_SPEC = 'rig-compose-run/1' as const;
export const COMPOSE_RUN_FILE = 'compose-run.json' as const;
export const RUN_STAMP_INPUT_ROLES = ['source', 'full', 'head'] as const;

export type RunStampCommand = 'rig' | 'assemble';
export type RunStampInputRole = (typeof RUN_STAMP_INPUT_ROLES)[number];
export type PartsRoute = 'see-through' | 'layered-file';

export interface RunStampPackage {
  name: string;
  version: string;
}

export interface RunStampFileEntry {
  path: string;
  sha256: string;
}

/** Compose's consumed inputs, producer version and placement, with the output profile recorded on success. */
export interface ComposeRun {
  spec: typeof COMPOSE_RUN_SPEC;
  parts_version?: string;
  scene: RunStampFileEntry;
  characters: Array<{
    id: string;
    build: string;
    files: RunStampFileEntry[];
    placement?: {
      canvas_clip: true;
      bounds: [number, number, number, number];
      clipped_bounds: [number, number, number, number];
    };
  }>;
  plate: RunStampFileEntry | null;
  plates: Array<{ name: string; path: string; sha256: string }>;
  output_profile?: 'preview' | 'no-extremes';
}

export interface RunStampInputEntry<Role extends string = RunStampInputRole> {
  role: Role;
  path: string;
  sha256: string;
}

export interface RunStampAssembleInputs {
  cwd?: string;
  source: string;
  full: string;
  head?: string | null;
}

export type WrapperRole = 'full' | 'head';
export interface BoundWrapperInputs<Role extends string = WrapperRole> {
  manifests: Partial<Record<Role, WrapperManifestReading>>;
  pngs: RunStampInputEntry<Role>[];
}
export type AssembleWrapperInputs = BoundWrapperInputs<WrapperRole>;

export interface RunStamp {
  spec: typeof RUN_STAMP_SPEC;
  package: RunStampPackage;
  command: RunStampCommand;
  route?: PartsRoute;
  started_at: string;
  finished_at: string;
  config: RunStampFileEntry;
  parts_input?: RunStampFileEntry;
  inputs?: RunStampInputEntry[];
  wrapper_pngs?: RunStampInputEntry<WrapperRole>[];
  outputs: RunStampFileEntry[];
}

export interface RunStampInput {
  pkg: RunStampPackage;
  command: RunStampCommand;
  route?: PartsRoute;
  startedAt: string;
  finishedAt: string;
  outDir: string;
  configPath: string;
  /** The parts directory as supplied to the stage and its pre-stage digest. */
  partsInput?: RunStampFileEntry;
  inputs?: RunStampAssembleInputs;
  wrapperInputs?: AssembleWrapperInputs;
  outputPaths: readonly string[];
}

export const RUN_RECORD_SPEC = 'rig-run/2' as const;
export const BUILD_RUN_RECORD_SPEC = 'rig-run/3' as const;
/** The record `check` writes in its `--out`; `build` writes `build-run.json`. Neither can be the rig's `run.json`. */
export const CHECK_RUN_FILE = 'check-run.json' as const;

export type RunRecordCommand = 'check' | 'build';

/** Both records carry the arguments to reproduce the run with the same version, run from `--out`. */
interface RunRecordFields {
  package: RunStampPackage;
  started_at: string;
  finished_at: string;
  outputs: RunStampFileEntry[];
  argv: string[];
}

export type BuildRunInputRole = RunStampInputRole | 'requirements' | 'environment' | 'wind-band' | `alt[${number}].${RunStampInputRole}`;

export type RunRecord =
  | (RunRecordFields & { spec: typeof RUN_RECORD_SPEC; command: 'check'; parts_input?: RunStampFileEntry })
  | (RunRecordFields & {
      spec: typeof BUILD_RUN_RECORD_SPEC;
      command: 'build';
      route?: PartsRoute;
      config: RunStampFileEntry;
      inputs: RunStampInputEntry<BuildRunInputRole>[];
      wrapper_pngs?: RunStampInputEntry<BuildRunInputRole>[];
    });

interface RunRecordInputFields {
  pkg: RunStampPackage;
  startedAt: string;
  finishedAt: string;
  outDir: string;
  /** What the run wrote under `outDir`, relative, a directory standing for every file under it. */
  outputs: readonly string[];
  argv: readonly string[];
}

export interface BuildRunInputs extends RunStampAssembleInputs {
  requirements?: string;
  environment?: string;
  windBand?: string;
  alts?: readonly Omit<RunStampAssembleInputs, 'cwd'>[];
}

export type RunRecordInput = RunRecordInputFields & (
  | { command: 'check'; partsInput?: RunStampFileEntry }
  | {
      command: 'build';
      route?: PartsRoute;
      configPath: string;
      inputs: BuildRunInputs;
      wrapperPngs?: readonly RunStampInputEntry<BuildRunInputRole>[];
    }
);
