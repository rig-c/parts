import type { ProjectRule, SeamRule } from './assemble.ts';
import type { AssemblyRules } from './assembly-reading.ts';
import type { Reducer } from './automesh.ts';
import type { PackShape, PageEdges } from './check.ts';
import type { PaintingAllocationEvent } from './paintingedges.ts';
import type { IdleKeys, RigCommand } from './rig-model.ts';

/** Where a stage's lines go. The commands hand it `console.log`; `build` hands it a prefixing wrapper. */
export type Log = (line: string) => void;

/** One `--alt <name>=<source>:<full>[:<head>]` argument (issue #454). */
export interface AlternateCliInput {
  name: string;
  source: string;
  full: string;
  head?: string;
}

export interface AssembleStageInput {
  /** Internal build protocol: reset owned outputs only after assembly is green. */
  resetBuildOutput?: boolean;
  /** A null set identifies the primary assembly evaluation. */
  allocationEvent?: (event: PaintingAllocationEvent, set: string | null) => void;
  /** Write source-edge evidence only when cut_material is explicitly declared. */
  requirements?: string;
  source: string;
  full: string;
  /** The head run, or null for one run that holds the face (issue #359). */
  head: string | null;
  config: string;
  seam?: SeamRule;
  /** `--project`; absent, `config.assemble.project`, then {@link DEFAULT_PROJECT_RULE} (issue #953). */
  project?: ProjectRule;
  /** `--alt` entries, merged with `config.assemble.alternates` by set name (issue #454). */
  alts?: readonly AlternateCliInput[];
  /**
   * How an alternate set with a `skeleton` is cut (issue #539): `"skeleton"`
   * (the default, the only one the CLI runs) at the skeleton's own joint
   * positions, registered on the base's torso; `"angles"` at the base's joints
   * posed to the skeleton's angles, the rule before #539 — kept for the
   * selftest's control that shows a foreshortened segment refused under it.
   */
  altPlacement?: 'skeleton' | 'angles';
  /**
   * What a subset set's limb parts take under a base part the set does not replace (issue #587): `"base"` (the
   * default, the only one the CLI runs) excludes the pixels that base part covers at setup ({@link setExclusions});
   * `"none"` takes them, the rule before #587 — kept for the selftest's control that shows the count go red under it.
   */
  setExclusion?: 'base' | 'none';
  /** Issue #637: the CLI protects assigned source/cap art under covers; painting is the unprotected test mutant only. */
  setCover?: 'layer' | 'painting';
  /** Issue #637: source is the skipped-cap ownership test mutant, never a CLI/config option. */
  setCapOwnership?: 'target' | 'source';
  /**
   * What a subset set's limb parts keep of a layer of more than one island when the set names one limb side (issue
   * #588): `"joints"` (the default, the only one the CLI runs) the island the segment's joints fall on
   * ({@link setIslandSources}); `"all"` every island, the rule before #588 — kept for the selftest's control that
   * shows the island count go red under it.
   */
  setIslands?: 'joints' | 'all';
  /**
   * How a subset set's limb parts share a layer of one island with a limb the set does not carry (issue #609):
   * `"nearest"` (the default, the only one the CLI runs) by the nearest segment line in the set's pose, the other limb
   * placed by the set's skeleton ({@link OtherLimbs}); `"connectivity"` every pixel on the set's limb, the rule before
   * #609 — kept for the selftest's control that shows the second-limb share go red under it. Issue #638's
   * `"whole-limb"` mutant uses the pre-fix line, including segments taking other sources, to reproduce its measured
   * default-cap case. Neither mutant is a CLI/config option or bypasses the rig-c gate.
   */
  setSplit?: 'nearest' | 'connectivity' | 'whole-limb';
}

/** Where the assemble stage writes: `parts.json`, the directory of part PNGs, the recomposite, and its error map. */
export interface AssembleOutputs {
  partsJson: string;
  partsDir: string;
  recomposite: string;
  errorMap: string;
}

export interface EmitFillMasksInput {
  requirements?: string;
  source: string;
  full: string;
  head: string | null;
  config: string;
  outDir: string;
  seam?: SeamRule;
  project?: ProjectRule;
}

export interface RigStageInput {
  assemblyRules?: AssemblyRules;
  config: string;
  /** The directory holding parts.json and parts/<name>.png. */
  parts: string;
  out: string;
  /** Where the idle's keys on mesh-driving bones go; `ctl` when absent. See `IDLE_KEYS` in `src/rig.ts`. */
  idleKeys?: IdleKeys;
  /** The gate build's `--page-edges`; {@link DEFAULT_PAGE_EDGES} when absent. The pack is scratch here; the gate is what it is for. */
  pageEdges?: PageEdges;
  /** The gate build's `--pack-shape`; {@link DEFAULT_PACK_SHAPE} when absent. */
  packShape?: PackShape;
  /** The gate build's `--page-size`; rigc's default when absent (issue #1273). */
  pageSize?: number;
  /** The command running the stage, which {@link ctlRemedies} names beside the flag; `rig` when absent. It moves no byte written. */
  command?: RigCommand;
  /**
   * How `buildRig` runs each automatic part's reduction (`src/automesh.ts`);
   * `runReduction` when absent. A caller that already ran the reduction on the
   * same input hands `reuseReductions` over it (`tools/auto_matrix.ts`), so the
   * same `reduceMesh` call is not run twice (issue #135). It moves no byte
   * written: the same input is the same result.
   */
  reduce?: Reducer;
}

export interface BuildInput {
  config: string;
  source: string;
  full: string;
  /** The head run, or null for one run that holds the face (issue #359). */
  head: string | null;
  out: string;
  seam?: SeamRule;
  /** `--project`; absent, `config.assemble.project`, then {@link DEFAULT_PROJECT_RULE} (issue #953). */
  project?: ProjectRule;
  loop: boolean;
  /** `--page-edges` for both packed builds, the rig stage's gate and the check's artifact. */
  pageEdges: PageEdges;
  /** `--pack-shape` for both packed builds, as `pageEdges`; {@link DEFAULT_PACK_SHAPE} when absent. */
  packShape?: PackShape;
  /** `--page-size` for both packed builds, as `pageEdges`; rigc's default when absent (issue #1273). */
  pageSize?: number;
  /** `--requirements`, forwarded to the check (issue #93): read before assemble runs, so a file check would refuse is refused first; absent, `config.requirements` is read in its place (issue #556, {@link buildRequirements}), and with neither nothing moves. */
  requirements?: string;
  /** `--idle-keys`, forwarded to the rig stage as `rig` takes it (issue #95); {@link DEFAULT_IDLE_KEYS} when absent. */
  idleKeys?: IdleKeys;
  /**
   * `--lead-in <n>`, with `loop` only: the loop is encoded from the last of n + 1
   * idle periods played back to back ({@link leadInFrames}) instead of from
   * `check/idle_frames/`; absent, the loop is as before.
   */
  leadIn?: number;
  /** `--seam-pairs`, forwarded to the check as `check` takes it (issue #257): the seam split by pair on a pass too; absent, nothing moves. */
  seamPairs?: boolean;
  /** `--keep-stills`, forwarded to the check as `check` takes it (issue #257): the setup-pose still under `check/setup_still/`; absent, nothing moves. */
  keepStills?: boolean;
  /** Skip the extra extremes renders and remove stale extremes outputs (issue #829). */
  noExtremes?: boolean;
  /** `--alt`, forwarded to the assemble stage as `assemble` takes it (issue #454). */
  alts?: readonly AlternateCliInput[];
  /** `--set <name>`, forwarded to the check as `check` takes it (issue #454). */
  set?: string;
  /** `--all-sets`, forwarded to the check as `check` takes it (issue #454). */
  allSets?: boolean;
  /** `--environment <file>`, forwarded to the check as `check` takes it (issue #538): read before assemble runs, so a schedule check would refuse is refused first; absent, nothing moves. */
  environment?: string;
  /** `--wind-band <spec.json>`, forwarded to the check as `check` takes it (issue #590): read before assemble runs, so a spec check would refuse is refused first; absent, nothing moves. */
  windBand?: string;
}

/** What `build` does with a flag `check` takes: forwards it, takes it as its own, or refuses it by name. */
export type CheckFlagInBuild =
  | { as: 'forwarded' }
  | { as: 'own'; why: string }
  | { as: 'supplied'; why: string };

/**
 * Every flag `check` takes and what `build` does with it (issue #257). `cli.ts`
 * refuses a `supplied` flag on `build` with its `why`; the selftest holds the
 * table's keys to the flags `check`'s own refusal lists, so a flag added to
 * `check` without a line here is a named failure, not a flag `build` drops.
 */
export const CHECK_FLAGS_IN_BUILD: Readonly<Record<string, CheckFlagInBuild>> = {
  '--rig': { as: 'supplied', why: 'its check reads the rig its rig stage writes, <out>/rig; run check --rig to measure another rig' },
  '--out': { as: 'own', why: 'build\'s own --out; its check writes under <out>/check' },
  '--parts': { as: 'supplied', why: 'its check reads the parts its assemble stage writes, <out>; run check --parts to measure against others' },
  '--source': { as: 'own', why: 'the painting assemble reads; it is handed to the check only when the requirements file declares setup_painting (issue #978), so check.json otherwise carries no SETUP_POSE_VS_SOURCE — run check --rig <out>/rig --parts <out> --source <painting> for that line' },
  '--page-edges': { as: 'forwarded' },
  '--pack-shape': { as: 'forwarded' },
  '--page-size': { as: 'forwarded' },
  '--requirements': { as: 'forwarded' },
  '--set': { as: 'forwarded' },
  '--all-sets': { as: 'forwarded' },
  '--seam-pairs': { as: 'forwarded' },
  '--keep-stills': { as: 'forwarded' },
  '--no-extremes': { as: 'forwarded' },
  '--environment': { as: 'forwarded' },
  '--wind-band': { as: 'forwarded' },
  '--loop-seam-bar': { as: 'supplied', why: 'run check or compose with --loop-seam-bar and --loop-seam-cap to measure the shipped idle' },
  '--loop-seam-cap': { as: 'supplied', why: 'run check or compose with --loop-seam-bar and --loop-seam-cap to measure the shipped idle' },
  '--clip-stretch': { as: 'supplied', why: 'run check --clip-stretch <scene.json> to measure the scene declaration' },
  '--json': { as: 'supplied', why: 'build supplies its multi-stage text report; run check --rig <out>/rig --parts <out> --out <dir> --json for the completed check object' },
};

/** The `build` refusal of a check-only flag ({@link CHECK_FLAGS_IN_BUILD}), or null for any other flag. */
export function suppliedCheckFlag(flag: string): string | null {
  const row = Object.hasOwn(CHECK_FLAGS_IN_BUILD, flag) ? CHECK_FLAGS_IN_BUILD[flag] : undefined;
  return row?.as === 'supplied' ? `build does not take "${flag}"; ${row.why}` : null;
}
