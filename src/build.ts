/**
 * The stages as callable units, and `build`, which runs three of them in a row.
 *
 * Each command in `cli.ts` — `assemble`, `rig`, `check`, `loop` — is a thin
 * flag parser over one function here, and `build` calls the same functions in
 * the same process. That is the whole reason this file exists: a driver that
 * re-implemented a stage (or re-spawned the CLI and parsed its text) would be a
 * second copy that could drift from the command it claims to run. What a
 * stage prints, it prints through the `Log` it is handed, so `build` reads the
 * very lines the command prints, under a `[stage]` prefix.
 *
 *     build = assemble -> rig -> check [-> loop]
 *
 * `propose` is deliberately not a step. A config with bones is the input to
 * `build`: the proposal is a starting point to be corrected against its
 * overlay, and a driver that fed the proposal straight to `rig` would turn a
 * draft into a rig with nobody having looked at it.
 *
 * `build --out <dir>` receives:
 *
 * | path | from |
 * | --- | --- |
 * | `parts/<name>.png`, `parts.json`, `recomposite_rig.png`, `recomposite_error_rig.png` | assemble — the loose parts, an intermediate, and the error map of their flat stack |
 * | `rig/` (`rig.json`, `motion.json`, `mesh_report.json`, `images/`) | rig |
 * | `check/` (`build/` with the packed atlas, both gate files, `idle_frames/`, `contact.png`, `motion_heat.png`, `check.json`) | check |
 * | `idle.png` (lossless APNG), `idle-indexed.png` (indexed APNG), `idle.gif` | loop, with `--loop`, from `check/idle_frames/` |
 * | `loop-seam/receipt.json`, `loop-seam/first.png`, `loop-seam/wrap.png` | loop, with `--loop --lead-in` — the hash-bound physics-on wrap reading (`rig-parts-loop-seam/1`) |
 *
 * The artifact is `check/build/skeleton.json`, `.atlas` and the packed page
 * (issue #2): the last lines of a green build are the pack line and those
 * three paths.
 *
 * Emit only after green, stage by stage: each stage writes only after its own
 * checks, and `build` stops at the first stage that refuses — printing that
 * stage's own FAIL lines — so nothing downstream of a red is written. The paths
 * `build` owns under `--out` (the table above, and nothing else) are removed
 * before the first stage runs, so a file left by an earlier run cannot sit
 * beside a later run's refusal looking current.
 *
 * Pure in the sense `src/` is held to: no clock, no randomness, no network and
 * no child process. rig-c runs as a process, but the process is injected
 * as a {@link RigcRunner}, exactly as `src/check.ts` takes it.
 */
import { changedAssemblyFields, effectiveAssemblyRules, projectAssemblyConfig, readProjectedAssemblyConfig, type AssemblyLimb, refuseStaleAssembly, type AssemblyRules } from './assembly-reading.ts';
import { editedPartFrontColourLines, readEditedParts } from './editedparts.ts';
import { SOURCE_COVER_FILE, sourceCoverReport, type SourceCoverSet } from './sourcecover.ts';
import { ownershipLines, provenanceLines, STAGE_MAP_FILE } from './provenance.ts';
import { readSetupFigureMask } from './setupfiguremask.ts';
import { EDGE_RESIDUAL_FILE, edgeResidualLines } from './edgeresidual.ts';
import { SUPPORT_DOMAINS_FILE, writeSupportDomains } from './supportdomains.ts';
import { type PaintingAllocationReading, type PaintingAllocationEvent, EDGE_CONTRAST, PAINTING_ALLOCATION_FILE, PAINTING_EDGE_COVERAGE_TRANSFER } from './paintingedges.ts';
import { writeMaterialSources } from './cutmaterialio.ts';
import { CUT_MATERIAL_SOURCES, materialLines } from './cutmaterial.ts';
import { applyTakenLayers } from './takelayers.ts';
import { applyTakenRegions } from './takeregion.ts';
import { bindOccluderPlates, occluderStageWarnings, readOccluderInputs } from './occluderstage.ts';
import { PLATE_RECEIPT_FILE, type PlateReceipt, verifyPlateReceipt } from './plate.ts';
import { readSourceDepth } from './depthsheets.ts';
import { orderedBaseAnchor } from './baseanchor.ts';
import { alternateLayerSources, alternateLayerIslands, alternateLayerOthers } from './alternatelayers.ts';
import { setFocusProblems } from './setfocus.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { makeOutDir } from './outputpaths.ts';
import { assemble, type AssembleResult, boxOf, capOwnershipLines, cutLines, edgeSplitLines, ERROR_LIMIT, type ExcludedCount, excludedLines, setExclusions, islandLines, setIslandSources, type IslandCount, hiddenLines, type OtherLimbs, SINGLE_RUN_FACE_TAGS, singleRunHeadBox, softOcclusionLine, splitLines, type SplitCount, driftLine, limbLines, FIGURE_MASK_FILE, figureMaskLines, figuresLine, groundWarning, holeKindsLine, holeLines, measurePinholes, measureRecomposite, pinholeProblems, pinholesLine, type ProjectRule, recomposite, recompositeRecord, scenePhrase, type SeamRule, sourceInRig, projectedStageFields, stageFields, uncoveredLine, underBox } from './assemble.ts';
import { allocationClause, type Reducer, stageBClause, unboundedClause } from './automesh.ts';
import { residualClause } from './autoenvelope.ts';
import { type AutoMotionCase, motionClause } from './automotion.ts';
import { finalVerdict, type MultiIntervalRow, readingText, type ReplayRow, roleReadings, rolesProblem, splitSchedule } from './autoreplay.ts';
import { inputFileRecord, type InputFileRecord, type CheckReport, type PackLine, DEFAULT_PACK_SHAPE, DEFAULT_PAGE_EDGES, type PackMode, parsePageSize, readCheckEnvironment, readWindBand, type PackShape, type PageEdges, rigcRanClause, type RigcRunner } from './check.ts';
import { type BoneEntry, type Cut, type Extend, loadConfigAndAnimations, loadConfigWithBytes, loadEarlyConfig, type Patch, type PlanEntry } from './config.ts';
import { failLine, foldName, PartsError, type Problem, refuseIfAny } from './errors.ts';
import { editedConfigImages, editedRunImages, missingReceipts, readEditorReceipts } from './editreceipt.ts';
import { untracedPartSources } from './partsource.ts';
import { withAnimations } from './motion.ts';
import { type PaletteError } from './palette.ts';
import { PartVisibility } from './partvisibility.ts';
import { readRunVisibility } from './visibility.ts';
import { type LayerSet, OPAQUE_ALPHA_ABOVE, readLayers, type WrapperReadings } from './layers.ts';
import { placeBoneEntriesForSkeleton, poseBoneEntriesForDrawn, REGISTER_OFFSET_BAR, REGISTER_SCALE_BAR, registeredWithinBar, registerSkeleton, SKELETON_LIMB_BONES, skeletonDrawnLength, skeletonLimbJoints } from './limbs.ts';
import { type AlternatePartsRecord, PAINTING_IN_RIG_FILE, FRONT_SUFFIX, type OccluderPlateRecord, type PartRecord, partImageReference, depthImageReference, readParts, readPartsManifest, type RecompositeRecord, type SingleRunPad, tagOf, writeParts } from './parts.ts';
import { encodePngBytes, readPng, writePng } from './raster/png.ts';
import { verifyReplacementRecord } from './replaceparts.ts';
import { type Mask, newMask, type Raster } from './raster/types.ts';
import { pinholesRequired, readRequirements } from './requirements.ts';
import { buildRig, DEFAULT_IDLE_KEYS, type IdleKeys, rebindRigMotion, type RigCommand, rigJsonText, type RigOutput, type RigSpec, SETS_FILE } from './rig.ts';
import { KEYPOINT_NAMES, type KeypointName, type PosePoints } from './skeleton.ts';
import { AUTHOR_NO_ROLE, isAuthorTag } from './tags.ts';
import { BODY_TURN_ANIM } from './turn.ts';
import { pyRound } from './round.ts';
import { LAYOUT_FILE, layoutCompanion, refreshLimbLayout } from './limblayout.ts';
import { type GateRun, gateThroughRigc, ctlRemedies, contourBodyTurnRemedies, type MotionGateRun, motionGates, withMotion, replaySearch, RIGC_MODEL_DOCUMENT, modelAt } from './build-gates.ts';
import { checkStage } from './build-check.ts';
import { strayClause, packLines, faceAxisLine, turnLine } from './build-lines.ts';
import { leadInFrames, loopStage, type LeadInSeamReading, writeLoopSeamReceipt, runLoopStage } from './build-loop.ts';

export { type GateRun, REFERENCE_BUILD_ARGS, REFERENCE_BUILD_LABEL, gateThroughRigc, ctlRemedies, RIG_CONTOUR_BODY_TURN_WINDING, contourBodyTurnRemedies, type MotionGateRun, stimulusTexts, motionGates, withMotion, type ReplaySearchRun, replaySearch, RIGC_MODEL_DOCUMENT } from './build-gates.ts';
export { type CheckStageInput, checkStage } from './build-check.ts';
export { strayClause, packLines, faceAxisLine, turnLine, judgementLine, foldsLines, levelLines, limbCheckLines, sweepCheckLines, motionSeamLines, clothLines, requirementText, checkWrote } from './build-lines.ts';
export { type LoopFormat, type LoopResult, LEAD_IN_ANIMATION, type LoopWindow, repeatIdle, leadInFrames, loopCheckLine, loopJumpLine, loopStage } from './build-loop.ts';

/** Where a stage's lines go. The commands hand it `console.log`; `build` hands it a prefixing wrapper. */
export type Log = (line: string) => void;

// ---------------------------------------------------------------------------
// assemble
// ---------------------------------------------------------------------------

/** The painting, refused by name when it is missing or is not a PNG. */
export function readSource(path: string): Raster {
  if (!existsSync(path)) {
    throw new PartsError([{ code: 'ASSEMBLE_SOURCE_PRESENT', object: path, detail: 'no such file; the painting the two runs were made from is required' }]);
  }
  try {
    return readPng(path);
  } catch (err) {
    throw new PartsError([{ code: 'ASSEMBLE_SOURCE_DECODES', object: path, detail: `${(err as Error).message}; a PNG is required` }]);
  }
}

export type BuildWrapperRole = 'full' | 'head' | `alt[${number}].full` | `alt[${number}].head`;

export interface AssembleWrapperReadings {
  full: WrapperReadings;
  head: WrapperReadings;
  alts?: Array<{ full: WrapperReadings; head: WrapperReadings }>;
  route?: import('./runstamp.ts').PartsRoute;
}

/** Use the stage's actual inputs. Single-run wrappers without a PSD export declaration remain ambiguous. */
function measuredPartsRoute(runs: ReturnType<typeof readRuns>, full?: WrapperReadings): AssembleWrapperReadings['route'] {
  if (runs.single) return runs.full.form === 'psd' || full?.exportedFromPsd === true ? 'layered-file' : undefined;
  const numericWrapper = (set: LayerSet): boolean =>
    set.form === 'wrapper' && set.layers.some(layer => layer.depth !== null);
  if (runs.visibility !== undefined || numericWrapper(runs.full) || numericWrapper(runs.head)) return 'see-through';
}

/**
 * Read both runs, collecting the refusals of both before throwing. With no
 * head run (`head` null, issue #359) the full run is read once and stands for
 * both, and `single` says so: the stage then holds it to `checkSingleRun`.
 */
export function readRuns(full: string, head: string | null, recordVisibility = false, wrapperReadings?: Record<'full' | 'head', WrapperReadings>): {
  full: LayerSet; head: LayerSet; single: boolean; visibility?: PartVisibility;
} {
  const problems: Problem[] = [];
  let recorded: ReturnType<typeof readRunVisibility>;
  const one = (path: string, verify: boolean, readings?: WrapperReadings): LayerSet | null => {
    try {
      if (verify && !/\.psd$/i.test(path) && existsSync(path)) {
        const isDirectory = statSync(path).isDirectory();
        const wrapperDir = isDirectory ? path : basename(path) === 'layers.json' ? dirname(path) : undefined;
        if (wrapperDir !== undefined) {
          recorded = readRunVisibility(wrapperDir, readings);
          if (recorded !== undefined) {
            // Visibility takes the wrapper directory even when the CLI names its manifest.
            if (readings?.manifest !== undefined) readings.manifest.givenAsDirectory = isDirectory;
            return recorded.set;
          }
        }
      }
      return readLayers(path, undefined, readings);
    } catch (err) {
      if (err instanceof PartsError) {
        problems.push(...err.problems);
        return null;
      }
      throw err;
    }
  };
  const f = one(full, recordVisibility, wrapperReadings?.full);
  const h = head === null ? f : one(head, false, wrapperReadings?.head);
  if (problems.length > 0) throw new PartsError(problems);
  const runs = { full: f as LayerSet, head: h as LayerSet, single: head === null };
  if (recorded === undefined) return runs;
  const visibility = new PartVisibility();
  const { manifest, masks } = recorded;
  const byTag = new Map(manifest.layers.map((layer, i) => [layer.tag, masks[i]]));
  for (const layer of [...runs.full.layers, ...runs.full.hidden]) {
    visibility.layer(layer.pixels, `full:${layer.name}`, byTag.get(layer.name));
  }
  if (!runs.single) for (const layer of [...runs.head.layers, ...runs.head.hidden]) visibility.layer(layer.pixels, `head:${layer.name}`);
  return { ...runs, visibility };
}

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

/** The error map's file name beside a recomposite: `recomposite_rig.png` -> `recomposite_error_rig.png`. */
export const ERROR_MAP_FILE = 'recomposite_error_rig.png';
const ASSEMBLE_YIELD_NOTHING = 'ASSEMBLE_YIELD_NOTHING';

/**
 * One line per part whose fringe `pushBackFringe` cleared (issue #119), in
 * draw order: `  fringe pushed back: "topwear" 723 px, where the painting
 * shows "handwear_l" 460 px, "bottomwear" 257 px`. No line when no part had
 * one, so a stack the rule did not touch prints what it printed before.
 */
export function fringeLines(parts: readonly PartRecord[]): string[] {
  return parts
    .filter((p) => p.fringe_pushed_back !== undefined && p.fringe_pushed_back.length > 0)
    .map((p) => {
      const list = p.fringe_pushed_back ?? [];
      const n = list.reduce((a, q) => a + q.px, 0);
      return `  fringe pushed back: "${p.name}" ${n} px, where the painting shows ${list.map((q) => `"${q.part}" ${q.px} px`).join(', ')}`;
    });
}

/**
 * One line per part whose layer the author made (issue #256), in draw order:
 * `  author-made: part "hand" (full:author:hand) — an author-made layer, …`.
 * No line when no part came from one, so a plan of See-through layers prints
 * what it printed before.
 */
export function authorPartLines(parts: readonly PartRecord[]): string[] {
  return parts.filter((p) => isAuthorTag(tagOf(p.from) ?? '')).map((p) => `  author-made: part "${p.name}" (${p.from}) — ${AUTHOR_NO_ROLE}`);
}

/**
 * Each cut's `under` image (issue #193), read from its path relative to the
 * config's directory, null for a cut without one. Every cut is read before
 * one refusal names them all: no such file (`ASSEMBLE_UNDER_PRESENT`), or a
 * file that does not decode as a PNG (`ASSEMBLE_UNDER_DECODES`). The stage
 * itself holds the image to the polygon's box and the removed pixels.
 */
export function readUnders(
  configPath: string,
  cuts: readonly Cut[],
  options?: { sourcePath?: string; rigSize?: readonly [number, number]; cutsAt?: string; platesOut?: Array<OccluderPlateRecord | null> },
): Array<Raster | null> {
  const problems: Problem[] = [];
  const base = dirname(resolve(configPath));
  const cutsAt = options?.cutsAt ?? 'config.assemble.cuts';
  const sourceSha = options?.sourcePath !== undefined && existsSync(options.sourcePath) && statSync(options.sourcePath).isFile()
    ? createHash('sha256').update(readFileSync(options.sourcePath)).digest('hex')
    : null;
  const out = cuts.map((q, i): Raster | null => {
    options?.platesOut?.push(null);
    if (q.under === undefined) return null;
    const object = `${cutsAt}[${i}].under (part "${q.into}")`;
    if (typeof q.under === 'object') {
      const plateRel = q.under.plate;
      const plateDir = resolve(base, plateRel);
      const receiptFile = join(plateDir, PLATE_RECEIPT_FILE);
      if (!existsSync(receiptFile) || !statSync(receiptFile).isFile()) {
        problems.push({
          code: 'CONFIG_FILE_PRESENT',
          object,
          detail: `names ${plateRel} (${plateDir}), which holds no ${PLATE_RECEIPT_FILE}; a comfy plate --mode occluder output directory relative to the config's directory is required`,
        });
        return null;
      }
      const receiptProblems = verifyPlateReceipt(receiptFile);
      if (receiptProblems.length > 0) {
        problems.push(...receiptProblems);
        return null;
      }
      const receiptBytes = readFileSync(receiptFile);
      const receipt = JSON.parse(receiptBytes.toString('utf8')) as PlateReceipt;
      if (receipt.mode !== 'occluder' || receipt.occluder === undefined) {
        problems.push({
          code: 'PLATE_RECEIPT_KEYS',
          object: `${cutsAt}[${i}].under.plate`,
          detail: `names ${receiptFile} with mode ${JSON.stringify(receipt.mode)}; an occluder plate receipt (mode "occluder") is required for ${object}`,
        });
        return null;
      }
      if (sourceSha !== null && receipt.painting.sha256 !== sourceSha) {
        problems.push({
          code: 'ASSEMBLE_UNDER_PLATE_PAINTING',
          object,
          detail: `cut ${i} ("${q.into}") receipt ${receiptFile} records painting.sha256 ${receipt.painting.sha256}, while --source (${options?.sourcePath}) is ${sourceSha}; re-run rig-parts assemble --emit-fill-masks then rig-parts comfy plate --mode occluder`,
        });
        return null;
      }
      const platePng = readPng(resolve(plateDir, receipt.output.path));
      const [W, H] = options?.rigSize ?? [platePng.width, platePng.height];
      const rigPlate = sourceInRig(platePng, W, H);
      const box = underBox(q.polygon);
      const record: OccluderPlateRecord = {
        receipt: `${plateRel.replace(/\\/g, '/').replace(/\/+$/, '')}/${PLATE_RECEIPT_FILE}`,
        receipt_sha256: createHash('sha256').update(receiptBytes).digest('hex'),
        occluder_sha256: receipt.occluder.sha256,
        painting_sha256: receipt.painting.sha256,
        output_sha256: receipt.output.sha256,
        mask_sha256: receipt.mask.sha256,
      };
      if (options?.platesOut !== undefined) options.platesOut[i] = record;
      return boxOf(rigPlate, box.x0, box.y0, box.w, box.h);
    }
    const file = resolve(base, q.under);
    if (!existsSync(file) || !statSync(file).isFile()) {
      problems.push({ code: 'ASSEMBLE_UNDER_PRESENT', object, detail: `names ${file}, which is no such file; a PNG of what lies under the piece, its path relative to the config's directory, is required` });
      return null;
    }
    try {
      return readPng(file);
    } catch (err) {
      problems.push({ code: 'ASSEMBLE_UNDER_DECODES', object, detail: `${file}: ${(err as Error).message.split('\n')[0]}; a PNG is required` });
      return null;
    }
  });
  refuseIfAny(problems);
  return out;
}

function verifyUnderPlateMasks(
  result: AssembleResult,
  cuts: readonly Cut[],
  plates: ReadonlyArray<OccluderPlateRecord | null>,
  cutsAt = 'config.assemble.cuts',
): Problem[] {
  const problems: Problem[] = [];
  const masks = result.cutFillMasks ?? [];
  cuts.forEach((q, i) => {
    const plate = plates[i] ?? null;
    if (plate === null) return;
    const entry = masks[i];
    const maskBytes = encodePngBytes(entry.mask);
    const maskSha = createHash('sha256').update(maskBytes).digest('hex');
    if (plate.occluder_sha256 !== maskSha) {
      problems.push({
        code: 'ASSEMBLE_UNDER_PLATE_MASK',
        object: `${cutsAt}[${i}].under (part "${q.into}")`,
        detail: `cut ${i} ("${q.into}") receipt ${plate.receipt} records occluder.sha256 ${plate.occluder_sha256}, while the fill mask derived from the current cut is ${maskSha}; re-run rig-parts assemble --emit-fill-masks then rig-parts comfy plate --mode occluder`,
      });
      return;
    }
    const row = result.parts.cut_ownership?.find((r) => r.into === q.into);
    if (row !== undefined) row.under_plate = plate;
  });
  return problems;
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

function resolveAssemblyRequirements(
  input: { requirements?: string; config: string },
  cfg: Pick<ReturnType<typeof loadEarlyConfig>, 'requirements' | 'assemble'>,
  project: ProjectRule,
  requirementsFile: ReturnType<typeof readRequirements> | null = input.requirements === undefined ? null : readRequirements(input.requirements),
): { requirements: BuildRequirements | null; effectiveSetup: ReturnType<typeof readRequirements>['setup_painting'] } {
  const busyVisible = cfg.assemble.ground === 'busy' && project === 'visible';
  const regionTake = (cfg.assemble.take ?? []).some(take => 'seed' in take);
  // Issue #1418: a requirements file whose content reaches assembly must be the one config.requirements names,
  // because assembly_config reads only config.requirements.
  refuseUnnamedAssemblyRequirements(input.requirements, cfg.requirements, input.config, [
    ...(regionTake ? ['setup_painting.rgb_tolerance (a region take)'] : []),
    ...(busyVisible && requirementsFile?.setup_painting?.figure_mask !== undefined ? ['setup_painting.figure_mask (busy-visible)'] : []),
  ]);
  // Where requirements reach assembly, assemble reads them as build does: config.requirements, or the flag when the
  // config declares none, the two being one file when both are given (buildRequirements). Elsewhere nothing here reads them.
  const requirements = busyVisible || regionTake
    ? buildRequirements(input.requirements, cfg.requirements, input.config) : null;
  const effectiveSetup = requirements === null ? undefined : readRequirements(requirements.read).setup_painting;
  return { requirements, effectiveSetup };
}

export function emitFillMasksStage(input: EmitFillMasksInput, log: Log): Array<{ into: string; path: string; sha256: string; opaquePx: number }> {
  const requirementsFile = input.requirements === undefined ? null : readRequirements(input.requirements);
  const cfg = loadEarlyConfig(input.config, 'assemble', input.project);
  const { seam, project } = effectiveAssemblyRules(cfg.assemble, input);
  const { requirements, effectiveSetup } = resolveAssemblyRequirements(input, cfg, project, requirementsFile);
  const src = readSource(input.source);
  const read = readRuns(input.full, input.head);
  const takenRuns = applyTakenLayers(read, src, cfg, input.config);
  const receipts = readEditorReceipts(cfg.assemble.editor_receipts, input.config);
  const editedParts = readEditedParts(cfg.assemble.edited_parts, input.config, cfg.assemble.plan ?? []);
  const runs = applyTakenRegions(takenRuns, src, cfg, input.config, effectiveSetup, receipts, input.source, requirements?.read);
  const fields = stageFields(cfg, runs.single ? { w: src.width, h: src.height } : null);
  const strippedCuts = fields.cuts.map((q) => ({ from: q.from, into: q.into, polygon: q.polygon, draw: q.draw, overlap: q.overlap }));
  const caps = fields.limbs === undefined ? undefined : readCaps(input.config, fields.limbs);
  const occluders = cfg.assemble.occluders === undefined ? undefined : readOccluderInputs(cfg.assemble.occluders, input.config, src);
  const result = assemble({
    editedParts,
    source: src,
    full: runs.full,
    head: runs.head,
    depth: cfg.depth,
    depthBase: dirname(resolve(input.config)),
    ...fields,
    cuts: strippedCuts,
    ...(caps === undefined ? {} : { caps }),
    ...(occluders === undefined ? {} : { occluders }),
    seamRule: seam,
    projectRule: project,
  });
  mkdirSync(input.outDir, { recursive: true });
  const out: Array<{ into: string; path: string; sha256: string; opaquePx: number }> = [];
  for (const entry of result.cutFillMasks ?? []) {
    const bytes = encodePngBytes(entry.mask);
    const sha = createHash('sha256').update(bytes).digest('hex');
    const file = join(input.outDir, `${entry.into}.png`);
    writeFileSync(file, bytes);
    let opaquePx = 0;
    for (let i = 3; i < entry.mask.data.length; i += 4) if (entry.mask.data[i] > 0) opaquePx++;
    log(`  fill mask: "${entry.from}" -> "${entry.into}" ${entry.mask.width}x${entry.mask.height}, ${opaquePx} opaque px -> ${file} (sha256 ${sha})`);
    out.push({ into: entry.into, path: file, sha256: sha, opaquePx });
  }
  return out;
}

/**
 * Each limb segment's `cap` image (issue #349), read from its path relative to
 * the config's directory and keyed `<limb>/<segment index>`. Every one is read
 * before one refusal names them all: no such file
 * (`ASSEMBLE_LIMB_CAP_PRESENT`), or a file that does not decode as a PNG
 * (`ASSEMBLE_LIMB_CAP_DECODES`). The stage holds the image to the cap's box.
 */
export function readCaps(configPath: string, limbs: Readonly<Record<string, AssemblyLimb>>): Map<string, Raster> {
  const problems: Problem[] = [];
  const out = new Map<string, Raster>();
  for (const [l, limb] of Object.entries(limbs)) {
    limb.segments.forEach((sg, k) => {
      if (sg.cap === undefined) return;
      const file = resolve(dirname(resolve(configPath)), sg.cap);
      const object = `config.limbs.${l}.segments[${k}].cap (part "${sg.part}")`;
      if (!existsSync(file) || !statSync(file).isFile()) {
        problems.push({ code: 'ASSEMBLE_LIMB_CAP_PRESENT', object, detail: `names ${file}, which is no such file; a PNG of the cap, its path relative to the config's directory, is required` });
        return;
      }
      try {
        out.set(`${l}/${k}`, readPng(file));
      } catch (err) {
        problems.push({ code: 'ASSEMBLE_LIMB_CAP_DECODES', object, detail: `${file}: ${(err as Error).message.split('\n')[0]}; a PNG is required` });
      }
    });
  }
  refuseIfAny(problems);
  return out;
}

/**
 * Issue #664: `items` (in parts.json's order) with each part named in `front`
 * moved to just after the part `after` maps it to — where its front slot draws
 * it. Several front parts after one target keep `items`' order. A part whose
 * target is not among `items` stays where it is. With `front` empty, `items`.
 */
export function frontOrdered<T extends { record: { name: string } }>(items: readonly T[], front: ReadonlySet<string>, after: ReadonlyMap<string, string>): T[] {
  if (front.size === 0) return [...items];
  const names = new Set(items.map((x) => x.record.name));
  const moving = items.filter((x) => front.has(x.record.name) && names.has(after.get(x.record.name) ?? '') && after.get(x.record.name) !== x.record.name);
  const out: T[] = [];
  const place = (x: T): void => {
    if (out.includes(x)) return;
    out.push(x);
    for (const m of moving) if (after.get(m.record.name) === x.record.name) place(m);
  };
  for (const x of items) if (!moving.includes(x)) place(x);
  // Front parts whose targets form a cycle have no anchor: they are appended at the end, in items' order.
  for (const x of items) place(x);
  return out;
}

/** Bind the pure owner reading to the exact stage inputs. */
function sourceCoverSet(result: AssembleResult, set: string | null, painting: string,
  runs: ReturnType<typeof readRuns>, wrapperReadings?: Record<'full' | 'head', WrapperReadings>): SourceCoverSet {
  const inputs: SourceCoverSet['inputs'] = [];
  for (const run of (runs.single ? ['full'] : ['full', 'head']) as Array<'full' | 'head'>) {
    const layers = runs[run];
    inputs.push({ run, file: basename(layers.source),
      sha256: wrapperReadings?.[run].manifest?.sha256 ?? createHash('sha256').update(readFileSync(layers.source)).digest('hex'),
      layers: layers.layers.map(layer => ({ layer: layer.name,
        image: layer.file === null ? null : relative(dirname(layers.source), layer.file).split(sep).join('/') })) });
  }
  return { set, painting_sha256: createHash('sha256').update(readFileSync(painting)).digest('hex'),
    grid: result.parts.rig_size, inputs, ...result.sourceCover,
    inherited_parts: [], hidden_parts: [],
    output_assets: result.parts.parts.map(part => ({ part: part.name, image: `${part.name}.png` })) };
}

/** Read, assemble, and write only after every refusal has had its chance. Throws a PartsError on a refusal, having written nothing. */
export function assembleStage(input: AssembleStageInput, outs: AssembleOutputs, log: Log,
  onWrapperReadings?: (readings: AssembleWrapperReadings) => void,
): AssembleResult {
  // A --requirements file that reaches assembly must be the one config.requirements
  // names (#1418), so the assembly reading sees what assemble read.
  const requirementsFile = input.requirements === undefined ? null : readRequirements(input.requirements);
  const materialAsked = requirementsFile?.cut_material !== undefined;
  // Issue #944: the pinhole bar is measured only when the requirements file declares it required.
  const pinholesAsked = requirementsFile !== null && pinholesRequired(requirementsFile);
  // The early door: assemble runs before propose has drafted bones, meshes,
  // regions and motion, so it requires only what it reads (issue #20).
  const projection = projectAssemblyConfig(loadEarlyConfig(input.config, 'assemble', input.project));
  // The assemble loader requires seethrough before projection.
  const cfg = { ...projection.config, seethrough: projection.config.seethrough! };
  const supportDeclarations = JSON.stringify(cfg.assemble.cuts ?? []);
  const { seam, project } = effectiveAssemblyRules(cfg.assemble, input);
  const { requirements, effectiveSetup } = resolveAssemblyRequirements(input, cfg, project, requirementsFile);
  const src = readSource(input.source);
  const cliAlts = input.alts ?? [];
  const wrapperReadings: AssembleWrapperReadings | undefined = onWrapperReadings === undefined
    ? undefined
    : {
        full: { pngs: [] },
        head: { pngs: [] },
        ...(cliAlts.length === 0 ? {} : { alts: cliAlts.map(() => ({ full: { pngs: [] }, head: { pngs: [] } })) }),
      };
  const read = readRuns(input.full, input.head, true, wrapperReadings);
  if (wrapperReadings !== undefined) wrapperReadings.route = measuredPartsRoute(read, wrapperReadings.full);
  // Issue #946: every declared receipt is held to its file, and under `required` every edited image needs one, before anything is assembled.
  const receipts = readEditorReceipts(cfg.assemble.editor_receipts, input.config);
  const editedParts = readEditedParts(cfg.assemble.edited_parts, input.config, cfg.assemble.plan ?? []);
  // Issue #947: under `trace_parts`, a shape drawn in the config through a part's pixels is refused with them.
  refuseIfAny([...receipts.problems, ...missingReceipts(receipts, [...editedRunImages(read), ...editedConfigImages(input.config, cfg.assemble.cuts ?? [], cfg.limbs)]), ...untracedPartSources(cfg)]);
  const takenRuns = applyTakenLayers(read, src, cfg, input.config, read.visibility);
  const runs = applyTakenRegions(takenRuns, src, cfg, input.config, effectiveSetup, receipts, input.source, requirements?.read, read.visibility);
  for (const note of runs.notes) log(note.startsWith('WARN  ') ? note : `note: ${note}`);
  const fields = projectedStageFields(cfg, runs.single ? { w: src.width, h: src.height } : null);
  const setupPainting = requirements === null || fields.ground !== 'busy' || project !== 'visible' ? undefined
    : effectiveSetup;
  const figureSupport = setupPainting === undefined ? undefined
    : readSetupFigureMask(setupPainting, requirements!.read, src, Math.trunc(src.width * fields.rigScale), Math.trunc(src.height * fields.rigScale));
  const rigSize: [number, number] = [Math.trunc(src.width * fields.rigScale), Math.trunc(src.height * fields.rigScale)];
  const declaredFigure = figureSupport === undefined ? undefined : { width: rigSize[0], height: rigSize[1], data: figureSupport };
  const underPlates: Array<OccluderPlateRecord | null> = [];
  const under = readUnders(input.config, fields.cuts, { sourcePath: input.source, rigSize, platesOut: underPlates });
  const caps = fields.limbs === undefined ? undefined : readCaps(input.config, fields.limbs);
  const occluders = cfg.assemble.occluders === undefined ? undefined : readOccluderInputs(cfg.assemble.occluders, input.config, src);
  const result = assemble({ editedParts, allocationEvent: input.allocationEvent === undefined ? undefined : event => input.allocationEvent!(event, null), source: src, full: runs.full, head: runs.head, visibility: read.visibility, depth: cfg.depth, depthBase: dirname(resolve(input.config)), ...fields, under, ...(declaredFigure === undefined ? {} : { declaredFigure }),
    ...((cfg.assemble.take ?? []).some(t => 'seed' in t) ? { regionTake: { full: takenRuns.full, head: takenRuns.head, targets: (cfg.assemble.take ?? []).flatMap(t => 'seed' in t ? [t.part] : []) } } : {}), ...(caps === undefined ? {} : { caps }), ...(occluders === undefined ? {} : { occluders }), seamRule: seam, projectRule: project });
  refuseIfAny(verifyUnderPlateMasks(result, fields.cuts, underPlates));

  // Issue #1230 / #1237 / #1246: copied occluder colour in a declared occluder's under parts and unheld occluder px are named, never kept silent;
  // when `plate` is declared on an occluder entry, its receipt is verified and bound to occluder, painting and base run.
  if (cfg.assemble.occluders !== undefined) {
    for (const line of occluderStageWarnings({ occluders: cfg.assemble.occluders, configPath: input.config, source: src, runs, plan: fields.plan, resolution: fields.resolution, headBox: fields.headBox, rigScale: fields.rigScale })) log(line);
    for (const line of result.occluderUnheldWarnings ?? []) log(line);
    const boundPlates = bindOccluderPlates({ occluders: cfg.assemble.occluders, configPath: input.config, sourcePath: input.source, fullPath: input.full });
    if (boundPlates.length > 0) result.parts.occluder_plates = boundPlates;
  }

  const sourceCoverSets = [sourceCoverSet(result, null, input.source, read, wrapperReadings)];

  // Issue #454: alternate painting sets, assembled before any file is written.
  const configDir = dirname(resolve(input.config));
  const cfgAlts = cfg.assemble.alternates ?? [];
  const cliByName = new Map<string, AlternateCliInput>();
  const cliIndexByName = new Map<string, number>();
  cliAlts.forEach((a, idx) => {
    cliByName.set(a.name, a);
    cliIndexByName.set(a.name, idx);
  });
  const mergedAlts: Array<{
    name: string;
    cliIndex?: number;
    base_anchor?: NonNullable<typeof cfg.assemble.alternates>[number]['base_anchor'];
    at: string;
    source?: string;
    full?: string;
    head?: string;
    parts?: string[];
    layers?: Record<string, string>;
    hides?: string[];
    head_box?: [number, number, number, number];
    cuts?: Cut[];
    skeleton?: string;
    anchor?: NonNullable<typeof cfg.assemble.alternates>[number]['anchor'];
    drawn?: Record<string, number>;
    tips?: Record<string, [number, number]>;
    focus?: [number, number];
    front?: string[];
  }> = cfgAlts.map((a, i) => {
    const cli = cliByName.get(a.name);
    if (cli !== undefined) cliByName.delete(a.name);
    return {
      name: a.name,
      ...(cli === undefined ? {} : { cliIndex: cliIndexByName.get(cli.name) }),
      base_anchor: a.base_anchor,
      at: `config.assemble.alternates[${i}] (set "${a.name}")`,
      source: cli?.source ?? (a.source === undefined ? undefined : resolve(configDir, a.source)),
      full: cli?.full ?? (a.full === undefined ? undefined : resolve(configDir, a.full)),
      head: cli !== undefined ? cli.head : a.head === undefined ? undefined : resolve(configDir, a.head),
      parts: a.parts,
      layers: a.layers,
      hides: a.hides,
      head_box: a.head_box,
      cuts: a.cuts,
      skeleton: a.skeleton === undefined ? undefined : resolve(configDir, a.skeleton),
      anchor: a.anchor,
      drawn: a.drawn,
      tips: a.tips,
      focus: a.focus,
      front: a.front,
    };
  });
  for (const cli of cliByName.values()) {
    mergedAlts.push({
      name: cli.name,
      cliIndex: cliIndexByName.get(cli.name),
      at: `--alt ${cli.name}`,
      source: cli.source,
      full: cli.full,
      head: cli.head,
    });
  }

  const scopedYield = typeof fields.yieldRefused === 'object' ? fields.yieldRefused : [];
  const yieldedParts = new Set(result.yieldReadings?.filter(row => row.yielded > 0).map(row => row.part));
  const altProblems: Problem[] = [];
  const allocationReports: Array<{ file: string; report: { set: string; coverageTransfers: PaintingAllocationReading['coverageTransfers'] } & Record<string, unknown> }> = [];
  const altBuilt: Array<{ record: AlternatePartsRecord; images: Array<{ name: string; image: Raster }>; excluded: ExcludedCount[]; islands: IslandCount[]; splits: SplitCount[]; capSplits: SplitCount[]; depthClamps: AssembleResult['depthClamps'] }> = [];
  const baseSlots = result.parts.parts.map((p) => p.name);
  // Issue #664: each limb segment part with a declared front slot -> the part its front slot follows.
  const frontAfter = new Map<string, string>();
  for (const limb of Object.values(fields.limbs ?? {})) for (const p of limb.front?.parts ?? []) frontAfter.set(p, (limb.front as { after: string }).after);
  const primaryPaintingHash = declaredFigure === undefined ? null : createHash('sha256').update(readFileSync(input.source)).digest('hex');
  for (const alt of mergedAlts) {
    if (alt.source === undefined || alt.full === undefined) {
      altProblems.push({
        code: 'ASSEMBLE_ALT_INPUT_PRESENT',
        object: alt.at,
        detail: 'is missing source or full; declare source and full on the alternate set in config.assemble.alternates, or supply --alt <name>=<source>:<full>[:<head>]',
      });
      continue;
    }
    if (!existsSync(alt.source)) {
      altProblems.push({
        code: 'ASSEMBLE_ALT_INPUT_PRESENT',
        object: `${alt.source} (alternate set "${alt.name}")`,
        detail: 'no such file; the alternate painting is required',
      });
      continue;
    }
    if (!existsSync(alt.full)) {
      altProblems.push({
        code: 'ASSEMBLE_ALT_INPUT_PRESENT',
        object: `${alt.full} (alternate set "${alt.name}")`,
        detail: 'no such file or directory; the alternate full run is required',
      });
      continue;
    }
    if (alt.head !== undefined && !existsSync(alt.head)) {
      altProblems.push({
        code: 'ASSEMBLE_ALT_INPUT_PRESENT',
        object: `${alt.head} (alternate set "${alt.name}")`,
        detail: 'no such file or directory; the alternate head run is required when named',
      });
      continue;
    }
    let altSkeleton: PosePoints | undefined;
    if (alt.skeleton !== undefined) {
      if (!existsSync(alt.skeleton) || !statSync(alt.skeleton).isFile()) {
        altProblems.push({
          code: 'ASSEMBLE_ALT_INPUT_PRESENT',
          object: `${alt.skeleton} (alternate set "${alt.name}")`,
          detail: 'no such file; the alternate pose skeleton is required when named',
        });
        continue;
      }
      try {
        const rawSkel: unknown = JSON.parse(readFileSync(alt.skeleton, 'utf8'));
        const skObj = typeof rawSkel === 'object' && rawSkel !== null && !Array.isArray(rawSkel) ? (rawSkel as Record<string, unknown>) : null;
        const sw = skObj !== null && typeof skObj.width === 'number' && skObj.width > 0 ? skObj.width : null;
        const sh = skObj !== null && typeof skObj.height === 'number' && skObj.height > 0 ? skObj.height : null;
        const spts = skObj !== null && typeof skObj.points === 'object' && skObj.points !== null && !Array.isArray(skObj.points) ? (skObj.points as Record<string, unknown>) : null;
        if (sw === null || sh === null || spts === null || KEYPOINT_NAMES.some((k) => !Array.isArray(spts[k]) || (spts[k] as unknown[]).length !== 2)) {
          altProblems.push({
            code: 'ASSEMBLE_ALT_SKELETON',
            object: `${alt.skeleton} (alternate set "${alt.name}")`,
            detail: 'must hold {"width": W, "height": H, "points": {…the 18 body-18 keypoints}}',
          });
          continue;
        }
        const [rW, rH] = result.parts.rig_size;
        const sx = rW / sw;
        const sy = rH / sh;
        const scaled = {} as Record<KeypointName, readonly [number, number]>;
        for (const k of KEYPOINT_NAMES) {
          const [px, py] = spts[k] as [number, number];
          scaled[k] = [pyRound(px * sx, 6), pyRound(py * sy, 6)];
        }
        altSkeleton = scaled;
      } catch (err) {
        altProblems.push({
          code: 'ASSEMBLE_ALT_SKELETON',
          object: `${alt.skeleton} (alternate set "${alt.name}")`,
          detail: `does not parse as JSON: ${(err as Error).message}`,
        });
        continue;
      }
    }
    const altSrc = readSource(alt.source);
    if (altSrc.width !== src.width || altSrc.height !== src.height) {
      altProblems.push({
        code: 'ASSEMBLE_ALT_CANVAS_SIZE',
        object: `${alt.source} (alternate set "${alt.name}")`,
        detail: `is ${altSrc.width}x${altSrc.height}, while the primary painting ${input.source} is ${src.width}x${src.height}; an alternate painting must share the primary painting's canvas size so its parts land in the same rig frame`,
      });
      continue;
    }
    if (alt.focus !== undefined) {
      const invalidFocus = setFocusProblems(alt.focus, `${alt.at}.focus`, [altSrc.width, altSrc.height]);
      if (invalidFocus.length > 0) { altProblems.push(...invalidFocus); continue; }
    }
    const altWrapperReadings = alt.cliIndex === undefined
      ? (wrapperReadings?.route === undefined ? undefined : { full: { pngs: [] }, head: { pngs: [] } })
      : wrapperReadings?.alts?.[alt.cliIndex];
    const altRuns = readRuns(alt.full, alt.head ?? null, true, altWrapperReadings);
    // A single route must describe the whole set before it can exclude any plate rows.
    if (wrapperReadings?.route !== undefined && measuredPartsRoute(altRuns, altWrapperReadings?.full) !== wrapperReadings.route) {
      delete wrapperReadings.route;
    }
    altProblems.push(...missingReceipts(receipts, [...editedRunImages(altRuns, `alternate set "${alt.name}" `), ...editedConfigImages(input.config, alt.cuts ?? [], undefined, `${alt.at}.cuts`)]));
    const hidesSet = new Set(alt.hides ?? []);
    const declaredSlots = alt.parts !== undefined ? alt.parts.filter((p) => !hidesSet.has(p)) : baseSlots.filter((p) => !hidesSet.has(p));
    const coveredSet = new Set(declaredSlots);
    const generatedBands: string[] = [];
    for (const limb of Object.values(fields.limbs ?? {})) if (limb.segments.every((sg) => coveredSet.has(sg.part))) {
      for (const sg of limb.segments) if (sg.hybrid !== undefined) { coveredSet.add(sg.hybrid.part); generatedBands.push(sg.hybrid.part); }
    }
    let rawCuts = alt.cuts !== undefined ? alt.cuts : fields.cuts.filter((c) => coveredSet.has(c.into) && coveredSet.has(c.from)).map((c) => ({ ...c, under: undefined }));
    let altLimbs: Record<string, AssemblyLimb> = {};
    if (fields.limbs !== undefined) {
      for (const [ln, limb] of Object.entries(fields.limbs)) {
        if (limb.segments.every((sg) => coveredSet.has(sg.part))) {
          altLimbs[ln] = { ...limb, segments: limb.segments.map((sg) => ({ ...sg, cap: undefined })) };
        }
      }
    }
    const neededPlan = new Set<string>();
    for (const [name] of fields.plan) {
      if (
        coveredSet.has(name) ||
        rawCuts.some((c) => c.from === name) ||
        Object.values(altLimbs).some((l) => l.segments.some((sg) => sg.from === name))
      ) {
        neededPlan.add(name);
      }
    }
    let altPlan: PlanEntry[] = fields.plan
      .filter(([name]) => neededPlan.has(name))
      .map(([name, run, tag]): PlanEntry => (altRuns.single ? [name, 'full', tag] : [name, run, tag]));
    const originalAltLimbs = altLimbs;
    const selectedLayers = alternateLayerSources(altPlan, rawCuts, altLimbs, coveredSet, alt.layers);
    altPlan = selectedLayers.plan;
    rawCuts = selectedLayers.cuts;
    altLimbs = selectedLayers.limbs;
    let missingLayer = false;
    const selectedCutLayers: PlanEntry[] = rawCuts.flatMap(c => {
      const tag = selectedLayers.cutLayers.get(c.into);
      const parent = altPlan.find(([name]) => name === c.from);
      return tag === undefined || parent === undefined ? [] : [[c.into, parent[1], tag]];
    });
    for (const [name, run, tag] of [...altPlan, ...selectedCutLayers]) {
      const l = altRuns[run].layers.find((x) => x.name === tag);
      if (l === undefined || l.opaquePx === 0) {
        altProblems.push({
          code: 'ASSEMBLE_ALT_INPUT_PRESENT',
          object: `alternate set "${alt.name}" (part "${name}")`,
          detail: `takes ${run}:${tag}, which ${l === undefined ? 'is absent' : 'has 0 opaque pixels'} in ${altRuns[run].source}; every covered part of the alternate set must be present in its runs, or listed in hides`,
        });
        missingLayer = true;
      }
    }
    if (missingLayer) continue;
    const altPlanNames = new Set(altPlan.map((e) => e[0]));
    const remapDraw = (d: Patch['draw']): Patch['draw'] => {
      if (typeof d !== 'object') return d;
      if (altPlanNames.has(d.before)) return d;
      const baseIdx = fields.plan.findIndex((e) => e[0] === d.before);
      for (let i = Math.max(0, baseIdx); i < fields.plan.length; i++) {
        if (altPlanNames.has(fields.plan[i][0])) return { before: fields.plan[i][0] };
      }
      return 'front';
    };
    const altExtend: Extend[] = altRuns.single ? [] : fields.extend.filter((e) => altPlanNames.has(e.part));
    const altPatches: Patch[] = fields.patches.filter((p) => coveredSet.has(p.name)).map((p) => ({ ...p, draw: remapDraw(p.draw) }));
    const altCuts: Cut[] = rawCuts.map((c) => ({ ...c, draw: remapDraw(c.draw) }));
    const altUnderPlates: Array<OccluderPlateRecord | null> = [];
    const altUnder = alt.cuts !== undefined ? readUnders(input.config, altCuts, { sourcePath: alt.source, rigSize: result.parts.rig_size, cutsAt: `${alt.at}.cuts`, platesOut: altUnderPlates }) : altCuts.map(() => null);
    const altHeadBox = alt.head_box ?? (altRuns.single ? singleRunHeadBox(altSrc.width, altSrc.height, fields.resolution) : fields.headBox);
    let altBones = fields.bones;
    let altDrawnLength: Record<string, number> | undefined;
    let altRegistration: { offset: [number, number]; scale: number } | undefined;
    // Issue #588: a subset set that names one limb side keeps, of a layer that holds more than one island, the one its joints fall on.
    const originalIslands = alt.parts === undefined || input.setIslands === 'all' ? [] : setIslandSources(fields.limbs ?? {}, originalAltLimbs);
    const altIslands = alternateLayerIslands(originalIslands, selectedLayers.groups);
    // Issue #609: the limbs of those layers the set does not carry — the other leg of a two-leg layer.
    const otherLimbs: Record<string, AssemblyLimb> =
      input.setSplit === 'connectivity'
        ? {}
        : Object.fromEntries(Object.entries(fields.limbs ?? {}).filter(([ln, l]) => !(ln in altLimbs) && l.segments.some((sg) => originalIslands.includes(sg.from))));
    const otherBones = new Set(Object.values(otherLimbs).flatMap((l) => l.segments.map((sg) => sg.bone)));
    // The bones the set places: by its skeleton, or by the angles it states; every other bone keeps the base's place unless an ancestor moved.
    const setPlaced = new Set<string>();
    if (Object.keys(altLimbs).length > 0 && fields.bones !== undefined && (altSkeleton !== undefined || alt.drawn !== undefined)) {
      const coveredLimbBones = new Set(Object.values(altLimbs).flatMap((l) => l.segments.map((sg) => sg.bone)));
      const limbDrawn: Record<string, number> = {};
      const joints = altSkeleton === undefined ? [] : skeletonLimbJoints(altSkeleton);
      if (altSkeleton !== undefined) {
        const deg = (a: readonly [number, number], b: readonly [number, number]): number =>
          (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / Math.PI;
        for (const [bName, a, b] of joints) {
          if (alt.parts === undefined || coveredLimbBones.has(bName)) limbDrawn[bName] = deg(a, b);
        }
      }
      if (alt.drawn !== undefined) {
        for (const [bName, degVal] of Object.entries(alt.drawn)) limbDrawn[bName] = degVal;
      }
      const placedBySkeleton = altSkeleton !== undefined && input.altPlacement !== 'angles' && SKELETON_LIMB_BONES.some(([b]) => coveredLimbBones.has(b));
      if (placedBySkeleton && altSkeleton !== undefined) {
        // Issue #539: the painting must sit where the base figure sits before its own joints are cut at.
        const reg = registerSkeleton(fields.bones, altSkeleton, alt.anchor);
        if (!reg.ok) {
          const read = reg.anchors.map((a) => `${a.keypoint} on "${a.bone}"`).join(', ') || 'none';
          altProblems.push({
            code: 'ASSEMBLE_ALT_SKELETON_REGISTERED',
            object: `${alt.skeleton} (alternate set "${alt.name}")`,
            detail:
              reg.missing.length > 0
                ? `cannot be registered on the base's torso: config.bones declares no bone rooted at the torso's ${reg.missing.join(' or ')} (the shoulders r_shoulder / l_shoulder root sleeve_r0, arm_r0, sleeve_l0, arm_l0; the hips r_hip / l_hip root leg_r0, leg_l0; read: ${read}); a base that declares a bone at each end of the torso is required, or drawn in place of skeleton`
                : `cannot be registered on the base's torso: its torso keypoints (${read}) stand on one point, so the torso has no length; a skeleton whose shoulders and hips are apart is required`,
          });
          continue;
        }
        if (!registeredWithinBar(reg)) {
          altProblems.push({
            code: 'ASSEMBLE_ALT_SKELETON_REGISTERED',
            object: `${alt.skeleton} (alternate set "${alt.name}")`,
            detail: `puts the set's torso off the base's: the painting would need offset [${reg.offset.join(', ')}] rig px and scale ${reg.scale} (p -> scale * p + offset, about the canvas origin; read on ${reg.anchors.map((a) => `${a.keypoint} = "${a.bone}"`).join(', ')}), over the bar of ${REGISTER_OFFSET_BAR} rig px and ${REGISTER_SCALE_BAR * 100} % in scale; a registered painting is required — the set's figure at the base figure's torso place and scale on the same canvas`,
          });
          continue;
        }
        altRegistration = { offset: [reg.offset[0], reg.offset[1]], scale: reg.scale };
        altDrawnLength = skeletonDrawnLength(fields.bones, coveredLimbBones, joints);
        // Issue #609: the other limb of a shared layer stands at the set's own keypoints too, so its segment line is the
        // set's; the skeleton file holds them. Only its place widens: drawn and drawnLength stay the covered bones'.
        const placed = new Set([...coveredLimbBones, ...[...otherBones].filter((b) => SKELETON_LIMB_BONES.some(([t]) => t === b))]);
        for (const b of placed) if (SKELETON_LIMB_BONES.some(([t]) => t === b)) setPlaced.add(b);
        altBones = placeBoneEntriesForSkeleton(fields.bones, placed, joints, limbDrawn);
      } else {
        altBones = poseBoneEntriesForDrawn(fields.bones, limbDrawn);
      }
      for (const b of Object.keys(limbDrawn)) setPlaced.add(b);
    }
    // Source-crop endpoints are final evidence, not angles or origin placement.
    // Resize exactly onto the accepted raster, after skeleton/drawn placement.
    const altTips: Record<string, [number, number]> | undefined = alt.tips === undefined ? undefined
      : Object.fromEntries(Object.keys(alt.tips).sort().map((bone) => [bone, [
          (alt.tips as Record<string, [number, number]>)[bone][0] * (result.parts.rig_size[0] / altSrc.width),
          (alt.tips as Record<string, [number, number]>)[bone][1] * (result.parts.rig_size[1] / altSrc.height),
        ] as [number, number]]));
    const invalidTip = Object.entries(altTips ?? {}).find(([, tip]) => !tip.every(Number.isFinite));
    if (invalidTip !== undefined) {
      altProblems.push({ code: 'ASSEMBLE_ALT_TIP_POINT', object: `${alt.at}.tips.${invalidTip[0]}`, detail: 'does not normalize to a finite [x, y] endpoint on the accepted rig canvas' });
      continue;
    }
    const altOthers = Object.keys(otherLimbs).length === 0 ? undefined : otherLimbsOf(otherLimbs, setPlaced, fields.bones ?? [], result.images, result.parts.rig_size, altSkeleton !== undefined ? 'skeleton' : alt.drawn !== undefined ? 'drawn' : 'none');
    if (altOthers !== undefined && input.setSplit === 'whole-limb') altOthers.line = 'whole-limb';
    // Issue #587: a subset set's limb part takes nothing a base part it does not replace covers at setup.
    const [exW, exH] = result.parts.rig_size;
    // Issue #664: a part the set draws on its front slot is drawn after its front slot's target, so only base parts
    // drawn after that target cover it; every other segment part keeps the base order.
    const altFront = new Set(alt.front ?? []);
    const altSegParts = Object.values(altLimbs).flatMap((l) => l.segments.map((sg) => sg.part));
    const replacedSet = new Set([...coveredSet, ...hidesSet]);
    const altExclude =
      alt.parts === undefined || input.setExclusion === 'none'
        ? []
        : altFront.size === 0
          ? setExclusions(result.images, exW, exH, altSegParts, replacedSet)
          : altSegParts.flatMap((sp) => setExclusions(altFront.has(sp) ? frontOrdered(result.images, new Set([sp]), frontAfter) : result.images, exW, exH, [sp], replacedSet));
    const alternateFigure = declaredFigure !== undefined &&
      createHash('sha256').update(readFileSync(alt.source)).digest('hex') === primaryPaintingHash ? declaredFigure : undefined;
    if (declaredFigure !== undefined && alternateFigure === undefined) {
      const notice = {
        code: 'ASSEMBLE_ALT_FIGURE_MASK_OMITTED',
        object: `alternate "${alt.name}"`,
        detail: 'has different painting bytes; the primary figure mask is omitted',
      };
      log(`${notice.code}: ${notice.object} ${notice.detail}`);
    }
    const hiddenExtent = fields.requireHiddenExtent?.filter(({ part, occluder }) => altPlanNames.has(part) || altPlanNames.has(occluder));
    const incompleteExtent = hiddenExtent?.filter(({ part, occluder }) => !altPlanNames.has(part) || !altPlanNames.has(occluder)) ?? [];
    if (incompleteExtent.length > 0) {
      for (const { part, occluder } of incompleteExtent) altProblems.push({
        code: 'ASSEMBLE_HIDDEN_EXTENT_UNMEASURED',
        object: `alternate set "${alt.name}", part "${part}" under "${occluder}"`,
        detail: 'replaces only one declared source family; original selected material for both families is required to measure their enclosed overlap',
      });
      continue;
    }
    let altRes: ReturnType<typeof assemble>;
    try {
      altRes = assemble({
        allocationEvent: input.allocationEvent === undefined ? undefined : event => input.allocationEvent!(event, alt.name),
        source: altSrc,
        depth: cfg.depth, depthBase: configDir,
        limbUnderCover: alt.parts !== undefined && input.setCover !== 'painting',
        ...(altTips === undefined ? {} : { boneTips: altTips }),
        capOwnership: input.setCapOwnership ?? 'target',
        full: altRuns.full,
        head: altRuns.head,
        visibility: altRuns.visibility,
        ...(hiddenExtent === undefined ? {} : { requireHiddenExtent: hiddenExtent }),
        ...(fields.keepUnderOccluders === undefined ? {} : { keepUnderOccluders: fields.keepUnderOccluders.filter(name => altPlanNames.has(name)) }),
        resolution: fields.resolution,
        headBox: altHeadBox,
        rigScale: fields.rigScale,
        plan: altPlan,
        ...(selectedLayers.groups.size === 0 ? {} : { limbSourceGroups: selectedLayers.groups }),
        extend: altExtend,
        patches: altPatches,
        cuts: altCuts,
        ...(selectedLayers.cutLayers.size === 0 ? {} : { cutLayers: selectedLayers.cutLayers }),
        under: altUnder,
        ...(Object.keys(altLimbs).length > 0 ? { limbs: altLimbs, bones: altBones } : {}),
        ...(fields.scene === undefined ? {} : { scene: fields.scene }),
        ...(fields.armSplit !== undefined && altPlan.some((e) => e[1] === 'full' && (e[2] === 'handwear-r' || e[2] === 'handwear-l')) ? { armSplit: fields.armSplit } : {}),
        ...(fields.headFaceUnderfill === undefined ? {} : { headFaceUnderfill: fields.headFaceUnderfill }),
        ...(fields.yieldRefused === undefined ? {} : { yieldRefused: fields.yieldRefused }),
        ...(fields.stageMap === undefined ? {} : { stageMap: fields.stageMap }),
        ...(fields.ground === undefined ? {} : { ground: fields.ground }),
        ...(alternateFigure === undefined ? {} : { declaredFigure: alternateFigure }),
        ...(fields.turnMovingPair === undefined ? {} : { turnMovingPair: fields.turnMovingPair }),
        ...(fields.turn === undefined ? {} : { turn: fields.turn, regions: fields.regions, meshes: fields.meshes, motion: fields.motion }),
        seamRule: seam,
        projectRule: project,
        ...(altExclude.length === 0 ? {} : { exclude: altExclude }),
        ...(altIslands.length === 0 ? {} : { limbIslands: altIslands }),
        ...(altOthers === undefined ? {} : { otherLimbs: alternateLayerOthers(altOthers, selectedLayers.groups) }),
      });
    } catch (err) {
      if (err instanceof PartsError) {
        for (const p of err.problems) {
          altProblems.push({
            ...p,
            object: `${p.object} (alternate set "${alt.name}")`,
          });
        }
        continue;
      }
      throw err;
    }
    for (const row of altRes.yieldReadings ?? []) if (row.yielded > 0) yieldedParts.add(row.part);
    const altMaskProblems = verifyUnderPlateMasks(altRes, altCuts, altUnderPlates, `${alt.at}.cuts`);
    if (altMaskProblems.length > 0) {
      altProblems.push(...altMaskProblems);
      continue;
    }
    // Issue #1474: a set's overlap rows pair its kept parts in the order the set draws them, the order of its
    // recomposite and its rig slots: base order, with a part the set draws on its front slot after that slot's target.
    const keptOverlaps = altRuns.visibility === undefined ? undefined : (() => {
      const rank = new Map(frontOrdered(result.images, altFront, frontAfter).map(({ record }, i) => [record.name, i]));
      const kept = altRes.images.filter(({ record }) => coveredSet.has(record.name))
        .map((item, i) => ({ item, at: rank.get(item.record.name) ?? rank.size + i }))
        .sort((a, b) => a.at - b.at).map(({ item }) => item);
      const rows = altRuns.visibility.overlaps(kept.map(({ record, image }) => ({ name: record.name, x: record.x, y: record.y, image })));
      return new Map(kept.map(({ record }, i) => [record.name, rows[i]]));
    })();
    const keptImages = altRes.images
      .filter(({ record }) => coveredSet.has(record.name))
      .flatMap(({ record, image, depthImage, sourceStates }) => [{ name: `${alt.name}_${record.name}`, image }, ...(depthImage === undefined || record.depth === undefined ? [] : [{ name: `${alt.name}_${record.depth.image.slice(0, -4)}`, image: depthImage }]),
        ...(sourceStates === undefined || record.source_state_map === undefined ? [] : [{ name: `${alt.name}_${record.source_state_map.image.slice(0, -4)}`, image: sourceStates }])]);
    const keptRecords = altRes.parts.parts.filter((p) => coveredSet.has(p.name)).map(p => {
      const rows = keptOverlaps?.get(p.name);
      const overlaps = rows === undefined ? p : { ...p, source_overlaps: rows };
      const depth = overlaps.depth === undefined ? overlaps : { ...overlaps, depth: { ...overlaps.depth, image: `${alt.name}_${overlaps.depth.image}` } };
      return p.source_state_map === undefined ? depth : { ...depth, source_state_map: { ...p.source_state_map, image: `${alt.name}_${p.source_state_map.image}` } };
    });
    if (result.stageMap !== undefined && altRes.stageMap !== undefined) {
      altRes.stageMap.parts = altRes.stageMap.parts.filter(p => coveredSet.has(p.name));
      (result.stageMap.alternates ??= []).push({ name: alt.name, map: altRes.stageMap });
    }
    const slots: Record<string, string> = {};
    for (const r of keptRecords) slots[altFront.has(r.name) ? `${r.name}${FRONT_SUFFIX}` : r.name] = `${alt.name}_${r.name}`;
    let altRecomposite = altRes.parts.recomposite as RecompositeRecord;
    if (alt.parts !== undefined) {
      const [rW, rH] = result.parts.rig_size;
      const altByName = new Map(altRes.images.map((x) => [x.record.name, x]));
      const fullSetPlaced = frontOrdered(result.images, altFront, frontAfter)
        .filter(({ record }) => !hidesSet.has(record.name))
        .map((baseItem) => altByName.get(baseItem.record.name) ?? baseItem);
      const altSrcRig = sourceInRig(altSrc, rW, rH);
      const altCan = recomposite(fullSetPlaced, rW, rH);
      altRecomposite = recompositeRecord(measureRecomposite(altCan, altSrcRig, fullSetPlaced));
    }
    const coverSet = sourceCoverSet(altRes, alt.name, alt.source, altRuns);
    const sourceRows = altRes.sourceCover.parts;
    coverSet.parts = keptRecords.flatMap(record => {
      const direct = sourceRows.find(row => row.part === record.name);
      if (direct !== undefined) return [direct];
      const parent = record.cut_from ?? record.limb?.of;
      const reading = sourceRows.find(row => row.part === parent);
      return reading === undefined ? [] : [{ ...reading, part: record.name, source_of: reading.part }];
    });
    coverSet.inherited_parts = baseSlots.filter(name => !coveredSet.has(name) && !hidesSet.has(name)).map(part => ({ part, set: null }));
    coverSet.hidden_parts = [...hidesSet];
    coverSet.output_assets = [...new Set([...altRes.parts.parts.map(part => part.name), ...baseSlots])].map(name => ({ part: name,
      image: hidesSet.has(name) ? null : keptRecords.some(record => record.name === name)
        ? `${alt.name}_${name}.png` : !coveredSet.has(name) && baseSlots.includes(name) ? `${name}.png` : null }));
    sourceCoverSets.push(coverSet);
    const alternateAllocation = altRes.paintingEdges?.allocation;
    if (alternateAllocation !== undefined) {
      allocationReports.push({
        file: `painting_allocation.${encodeURIComponent(alt.name)}.json`,
        report: {
          spec: 'rig-parts-painting-allocation/1', code: PAINTING_EDGE_COVERAGE_TRANSFER,
          set: alt.name, grid: altRes.parts.rig_size,
          source: { painting_sha256: createHash('sha256').update(readFileSync(alt.source)).digest('hex') },
          stage: 'paintingEdges after piece guarding and restoration',
          membership: 'pre-filter-alternate-assembly',
          output_assets: coverSet.output_assets,
          inherited_parts: baseSlots.filter(name => !coveredSet.has(name) && !hidesSet.has(name)),
          hidden_parts: [...hidesSet],
          ...alternateAllocation,
        },
      });
    }
    altBuilt.push({
      record: {
        name: alt.name,
        ...(alt.base_anchor === undefined ? {} : { base_anchor: orderedBaseAnchor(alt.base_anchor) }),
        ...(alt.parts === undefined ? {} : { parts: [...alt.parts, ...generatedBands.filter((n) => !(alt.parts as string[]).includes(n))] }),
        ...(alt.hides === undefined || alt.hides.length === 0 ? (altFront.size === 0 ? {} : { hides: [...altFront] }) : { hides: [...alt.hides, ...[...altFront].filter((p) => !(alt.hides as string[]).includes(p))] }),
        ...(altFront.size === 0 ? {} : { front: [...altFront] }),
        slots,
        records: keptRecords,
        ...(altRes.parts.cut_ownership === undefined ? {} : { cut_ownership: altRes.parts.cut_ownership }),
        ghost_px: altRes.parts.ghost_px,
        recomposite: altRecomposite,
        ...(altRes.parts.scene === undefined ? {} : { scene: altRes.parts.scene }),
        ...(altRes.parts.single_run_pad === undefined ? {} : { single_run_pad: altRes.parts.single_run_pad }),
        ...(altSkeleton === undefined ? {} : { skeleton: altSkeleton }),
        ...(alt.drawn === undefined ? {} : { drawn: { ...alt.drawn } }),
        ...(altTips === undefined ? {} : { tips_source_size: [altSrc.width, altSrc.height], tips: altTips }),
        ...(alt.focus === undefined ? {} : { focus: [...alt.focus], focus_source_size: [altSrc.width, altSrc.height] }),
        ...(altDrawnLength === undefined ? {} : { drawnLength: altDrawnLength }),
        ...(altRegistration === undefined ? {} : { registration: altRegistration }),
      },
      images: keptImages,
      excluded: altRes.excluded,
      islands: altRes.islands,
      splits: altRes.splits,
      capSplits: altRes.capSplits,
      depthClamps: altRes.depthClamps,
    });
  }
  const emittedAssets = [
    ...result.images.flatMap(({ record, depthImage, sourceStates }) => [
      `${record.name}.png`,
      ...(depthImage !== undefined && record.depth !== undefined ? [record.depth.image] : []),
      ...(sourceStates !== undefined && record.source_state_map !== undefined ? [record.source_state_map.image] : []),
    ]),
    ...altBuilt.flatMap((b) => b.images.map(({ name }) => `${name}.png`)),
  ];
  const assetIndices = new Map<string, number>();
  emittedAssets.forEach((file, index) => {
    const previous = assetIndices.get(foldName(file));
    if (previous !== undefined) {
      altProblems.push({
        code: 'DEPTH_SHEET_UNAMBIGUOUS',
        object: file,
        detail: `output assets[${previous}] ("${emittedAssets[previous]}") and [${index}] ("${file}") require the same filename; choose distinct base, alternate and sheet names`,
      });
    } else {
      assetIndices.set(foldName(file), index);
    }
  });
  const outputFiles = new Map([
    outs.partsJson, outs.recomposite, outs.errorMap,
    join(dirname(outs.partsJson), PAINTING_ALLOCATION_FILE),
    join(dirname(outs.partsJson), SOURCE_COVER_FILE),
    join(dirname(outs.partsJson), PAINTING_IN_RIG_FILE),
    join(dirname(outs.partsJson), SUPPORT_DOMAINS_FILE),
    join(dirname(outs.partsJson), CUT_MATERIAL_SOURCES),
    join(dirname(outs.partsJson), STAGE_MAP_FILE),
    join(dirname(outs.partsJson), EDGE_RESIDUAL_FILE),
    ...emittedAssets.map(file => join(outs.partsDir, file)),
  ].map((file): [string, string] => [foldName(resolve(file)), `"${basename(file)}"`]));
  for (const { file, report } of allocationReports) {
    const k = foldName(resolve(dirname(outs.partsJson), `painting_allocation.${encodeURIComponent(foldName(report.set))}.json`));
    if (outputFiles.has(k) || outputFiles.has(foldName(resolve(dirname(outs.partsJson), file)))) altProblems.push({ code: 'PAINTING_ALLOCATION_UNAMBIGUOUS',
      object: `alternate set "${report.set}" report "${file}"`,
      detail: `${outputFiles.get(k) ?? outputFiles.get(foldName(resolve(dirname(outs.partsJson), file)))} and alternate set "${report.set}" report "${file}" share an output path with another artifact; choose distinct output paths and set names` });
    else outputFiles.set(k, `alternate set "${report.set}" report "${file}"`);
  }
  // Issue #944: under pinholes.required, every pinhole of the base set's flat parts stack is refused by name, with the
  // alternate sets' refusals, before anything is written.
  const pinholes = pinholesAsked ? measurePinholes(sourceInRig(src, result.parts.rig_size[0], result.parts.rig_size[1]), result.images) : null;
  if (pinholes !== null) altProblems.push(...pinholeProblems(pinholes, input.requirements as string));
  refuseIfAny(altProblems);
  if (altBuilt.length > 0) {
    result.parts.alternates = altBuilt.map((b) => b.record);
  }

  const reading = readProjectedAssemblyConfig(projection, result.parts, input.config, { seam, project });
  let previousAssembly = undefined;
  if (existsSync(outs.partsJson)) {
    try { previousAssembly = readPartsManifest(outs.partsJson).assembly_config; }
    catch (error) { if (!(error instanceof PartsError)) throw error; }
  }
  result.parts.assembly_config = reading;

  const allocationPath = join(dirname(outs.partsJson), PAINTING_ALLOCATION_FILE);
  let previousAllocationFiles: string[] = [];
  if (existsSync(allocationPath)) {
    try {
      const previous: unknown = JSON.parse(readFileSync(allocationPath, 'utf8'));
      if (previous !== null && typeof previous === 'object' && 'spec' in previous &&
          previous.spec === 'rig-parts-painting-allocation/1' && 'written_reports' in previous &&
          Array.isArray(previous.written_reports)) {
        previousAllocationFiles = previous.written_reports.filter((file): file is string =>
          typeof file === 'string' && file.startsWith('painting_allocation.') &&
          file.endsWith('.json') && basename(file) === file);
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }

  if (wrapperReadings !== undefined) onWrapperReadings?.(wrapperReadings);
  // Emit only after green: every refusal above has already thrown.
  if (input.resetBuildOutput === true) resetBuildOutput(dirname(outs.partsJson));
  makeOutDir(outs.partsDir);
  makeOutDir(dirname(outs.partsJson));
  makeOutDir(dirname(outs.recomposite));
  makeOutDir(dirname(outs.errorMap));
  const paintingBytes = encodePngBytes(result.paintingInRig);
  result.parts.painting_in_rig = { path: PAINTING_IN_RIG_FILE,
    sha256: createHash('sha256').update(paintingBytes).digest('hex'), resample: 'lanczos3-rgb-opaque' };
  writeFileSync(join(dirname(outs.partsJson), PAINTING_IN_RIG_FILE), paintingBytes);
  writeParts(outs.partsJson, result.parts);
  if (previousAssembly !== undefined) {
    const changes = changedAssemblyFields(previousAssembly, reading);
    if (changes.length > 0) log(`note: reassembled parts after changes to ${changes.map(name => `config.${name}`).join(', ')}`);
  }
  writeFileSync(join(dirname(outs.partsJson), SOURCE_COVER_FILE), JSON.stringify(sourceCoverReport(sourceCoverSets), null, 2) + '\n');
  const stageMapPath = join(dirname(outs.partsJson), STAGE_MAP_FILE);
  if (result.stageMap === undefined) rmSync(stageMapPath, { force: true });
  else writeFileSync(stageMapPath, JSON.stringify(result.stageMap) + '\n');
  const residualPath = join(dirname(outs.partsJson), EDGE_RESIDUAL_FILE);
  if (result.edgeResiduals === undefined) rmSync(residualPath, { force: true });
  else writeFileSync(residualPath, JSON.stringify(result.edgeResiduals, null, 2) + '\n');
  const allocation = result.paintingEdges?.allocation;
  const currentAllocationFiles = new Set(allocation === undefined ? [] : allocationReports.map(report => foldName(report.file)));
  for (const file of previousAllocationFiles) {
    if (!currentAllocationFiles.has(foldName(file)) && !outputFiles.has(foldName(resolve(dirname(outs.partsJson), file)))) {
      rmSync(join(dirname(outs.partsJson), file), { force: true });
    }
  }
  if (allocation === undefined) {
    rmSync(allocationPath, { force: true });
  } else {
    writeFileSync(allocationPath, JSON.stringify({ spec: 'rig-parts-painting-allocation/1',
      code: PAINTING_EDGE_COVERAGE_TRANSFER,
      stage: 'paintingEdges after piece guarding and restoration', grid: result.parts.rig_size,
      ...allocation, written_reports: allocationReports.map(report => report.file) }, null, 2) + '\n');
    for (const { file, report } of allocationReports) {
      writeFileSync(join(dirname(outs.partsJson), file), JSON.stringify(report, null, 2) + '\n');
      const count = report.coverageTransfers.reduce((n, row) => n + row.pixels.count, 0);
      log(`${PAINTING_EDGE_COVERAGE_TRANSFER}: set "${report.set}" ${count} native rig px; membership in ${file}`);
    }
  }
  for (const { record, image, depthImage, encodedBytes } of result.images) {
    if (encodedBytes === undefined) writePng(join(outs.partsDir, `${record.name}.png`), image);
    else writeFileSync(join(outs.partsDir, `${record.name}.png`), encodedBytes);
    if (depthImage !== undefined && record.depth !== undefined) writePng(join(outs.partsDir, record.depth.image), depthImage);
  }
  for (const { record, sourceStates } of result.images) if (sourceStates !== undefined && record.source_state_map !== undefined) writePng(join(outs.partsDir, record.source_state_map.image), sourceStates);
  for (const row of result.depthReadings ?? []) log(`  depth reading ${row.from}: ${row.reading.relation}; ordering median ${row.reading.orderingMedian}, source-sheet median ${row.reading.sheetMedian} (half-level quantization; reading only, polarity declared)`);
  for (const row of result.depthClamps ?? []) log(`  depth edge clamp ${row.part}: ${row.samples} visible samples less than 1 source pixel outside the crop; edge texels retained`);
  for (const b of altBuilt) for (const row of b.depthClamps ?? []) log(`  set "${b.record.name}" depth edge clamp ${row.part}: ${row.samples} visible samples less than 1 source pixel outside the crop; edge texels retained`);
  for (const b of altBuilt) {
    for (const { name, image } of b.images) writePng(join(outs.partsDir, `${name}.png`), image);
  }
  if (materialAsked) writeMaterialSources(outs.partsJson, outs.partsDir, result.parts, result.materialSources);
  else rmSync(join(dirname(outs.partsJson), CUT_MATERIAL_SOURCES), { force: true });
  writeSupportDomains(outs.partsJson, outs.partsDir, result.parts, result.supportDomains, supportDeclarations);
  writePng(outs.recomposite, result.recomposite);
  writePng(outs.errorMap, result.errorMap);
  // Issue #242: under config.scene, the figure the recomposite was read inside, beside the recomposite (and beside parts.json when separate, #1177).
  const figurePath = result.figure === null ? null : join(dirname(outs.recomposite), FIGURE_MASK_FILE);
  if (figurePath !== null) {
    const figureBytes = encodePngBytes(result.figure as Raster);
    writeFileSync(figurePath, figureBytes);
    if (resolve(dirname(outs.partsJson)) !== resolve(dirname(outs.recomposite))) writeFileSync(join(dirname(outs.partsJson), FIGURE_MASK_FILE), figureBytes);
  } else if (resolve(dirname(outs.partsJson)) !== resolve(dirname(outs.recomposite))) {
    rmSync(join(dirname(outs.partsJson), FIGURE_MASK_FILE), { force: true });
  }
  const [W, H] = result.parts.rig_size;
  log(`rig-parts assemble: ${result.images.length} part(s) on a ${W}x${H} rig (${result.parts.scale_rig_per_source} rig px per source px), seam rule ${result.seamRule}, projection rule ${result.projectRule}`);
  // Issue #996: a ground declared or defaulted plain whose border ring is not one colour, under project: visible only.
  const groundWarn = groundWarning(result.groundShare, fields.ground, result.projectRule);
  if (groundWarn !== null) log(`  WARN  ${groundWarn.code}: ${groundWarn.object} — ${groundWarn.detail}`);
  // Issue #953: what the painting's edges resolved, under the visible rule only.
  if (result.paintingEdges !== undefined) {
    const e = result.paintingEdges;
    log(`painting edges: ${e.resolved} edge px resolved from the painting (${e.unseparated} against the two reference colours where the window's far sides overlap), ${e.changed} part px changed; left as they were: ${e.skipped.cover} under a part the two-layer model does not carry, ${e.skipped.contrast} where the painting draws no edge (contrast below ${EDGE_CONTRAST}), ${e.skipped.locked} kept, feathered, a patch or a turn's moving pair, ${e.skipped.noBehind} with no behind pixel in the window; ${e.skipped.pieces} part px not written so a part's art keeps its pieces`);
    const a = e.allocation;
    log(`painting owner: ${a.supplier}; ${a.fallbackHeld} clean-fallback part px held by piece preservation`);
    log(`${PAINTING_EDGE_COVERAGE_TRANSFER}: ${a.coverageTransfers.reduce((n, row) => n + row.pixels.count, 0)} native rig px; membership in ${PAINTING_ALLOCATION_FILE}`);
    for (const [reason, px] of Object.entries(a.refused)) log(`  painting owner refused: ${reason}, ${px} edge px`);
    for (const fault of a.lineage) log(`  painting receiver refused: "${fault.receiver}", ${fault.reason}; one declared raw-plan ancestor is required`);
    // Issue #996: under a declared busy ground, what the two ground rules left.
    if (fields.ground === 'busy') log(`  busy ground (assemble.ground): ${e.skipped.mix} behind-side px left that are not a mix of the two reference colours, ${e.skipped.support} part px not raised outside the part's own support`);
  }
  if (result.edgeResiduals !== undefined) for (const line of edgeResidualLines(result.edgeResiduals)) log(line);
  // Issue #359: one run, said, so a reader of the lines knows no head run was placed.
  if (runs.single) log(`  one run: ${input.full} holds the face (${SINGLE_RUN_FACE_TAGS.join(', ')}), so no head run is read; every part comes from the full run`);
  // Issue #366: a file that is not the resolution square was padded to it; said, with where parts.json records it. None for a square file.
  const pad = result.parts.single_run_pad;
  if (pad !== undefined) log(singleRunPadLine(input.full, pad));
  for (const p of result.parts.parts) {
    const underfillSuffix = p.from === 'head:face' && (result.headFaceUnderfillPx ?? 0) > 0 ? ` underfill=${result.headFaceUnderfillPx}px(full:face)` : '';
    log(
      `  ${p.name.padEnd(11)} ${p.from.padEnd(16)} ${`${p.w}x${p.h}`.padEnd(9)} @${String(p.x).padStart(4)},${String(p.y).padStart(4)} ` +
        `op=${String(p.opaque_px).padStart(6)} vis=${String(p.visible_px).padStart(6)} src=${String(p.source_px_taken).padStart(6)}/${String(p.projected_core_px).padStart(6)} ` +
        `unproj=${String(p.visible_not_projected_px).padStart(5)} drift=${String(p.refused_drift_px).padStart(5)} ${driftShare(p.refused_drift_px, p.projected_core_px)} merged=${p.merged_px} seam=${p.seam_override_px}${underfillSuffix}`,
    );
  }
  for (const line of provenanceLines(result.parts.parts)) log(line);
  for (const line of editedPartFrontColourLines(result.editedPartFrontColours ?? [], ERROR_LIMIT)) log(line);
  for (const line of ownershipLines(result.parts.cut_ownership ?? [])) log(line);
  for (const alt of altBuilt) for (const line of [...provenanceLines(alt.record.records), ...ownershipLines(alt.record.cut_ownership ?? [])]) log(`  set "${alt.record.name}" ${line.trimStart()}`);
  // Issue #256: one line per part from an author-made layer, so it never reads as See-through's. None without one.
  for (const l of authorPartLines(result.parts.parts)) log(l);
  for (const l of edgeSplitLines(result.edgeSplits)) log(l);
  // One line per plan part an assemble.cuts entry cut, before the fringe lines: the cut is made first. None without cuts.
  for (const l of cutLines(result.cuts)) log(l);
  if (materialAsked) for (const line of materialLines({ status: 'SKIP', rows: result.cutMaterial, reason: 'assemble source readings only; check --requirements judges declared joint material' })) log(`  ${line}`);
  // Issue #349: one line per part a limb took, and one per joint with its cap's pixels. None without limbs.
  for (const l of limbLines(result.limbs)) log(l);
  for (const l of fringeLines(result.parts.parts)) log(l);
  // Issue #359: one line per hidden-art layer and what read it. None without one.
  for (const l of hiddenLines(result.hidden)) log(l);
  const total = (k: 'opaque_px' | 'visible_px' | 'occluded_px' | 'source_px_taken' | 'visible_not_projected_px'): number => result.parts.parts.reduce((a, p) => a + (p[k] ?? 0), 0);
  const [op, vis, occ, taken, unproj] = (['opaque_px', 'visible_px', 'occluded_px', 'source_px_taken', 'visible_not_projected_px'] as const).map(total);
  const pct = (n: number): string => `${((100 * n) / op).toFixed(1)}%`;
  log(
    `  pixels: opaque ${op} = visible ${vis} + occluded ${occ} (${pct(occ)}); taken from the painting ${taken} (${pct(taken)}); ` +
      `visible but not projected ${unproj} (${pct(unproj)})`,
  );
  const ghosts = Object.values(result.parts.ghost_px).reduce((a, b) => a + b, 0);
  log(`  ghost px removed: ${ghosts} over ${Object.keys(result.parts.ghost_px).length} layer(s)`);
  const scene = result.parts.scene === undefined ? null : scenePhrase(result.parts.scene, W * H);
  log(figuresLine(result.figures, scene));
  for (const l of holeLines(result.figures, scene)) log(l);
  if (result.figures.uncoveredErrorPx > 0) log(holeKindsLine(result.holeKinds, scene));
  for (const u of result.uncovered) log(uncoveredLine(u, scene));
  if (result.figureMask !== undefined) for (const l of figureMaskLines(result.figureMask, scene)) log(l);
  log(pinholesLine(pinholes, altBuilt.map((b) => b.record.name)));
  for (const d of result.drift) log(driftLine(d));
  for (const part of scopedYield) {
    if (!yieldedParts.has(part)) log(`${ASSEMBLE_YIELD_NOTHING}: part ${JSON.stringify(part)} — no eligible projection refusal to yield in the base or alternate sets`);
  }
  for (const d of result.softOcclusion ?? []) log(softOcclusionLine(d));
  for (const line of result.cropClipped ?? []) log(line);
  // Issue #588: per subset set, one line per limb part cut from a layer of more than one island, then (issue #587) one
  // per limb part and base part over it that took a pixel. None otherwise.
  // Issue #609: then one per limb part cut from a layer of one island that also holds a limb the set does not carry.
  for (const b of altBuilt) for (const l of [...islandLines(b.record.name, b.islands), ...splitLines(b.record.name, b.splits), ...capOwnershipLines(b.record.name, b.capSplits), ...excludedLines(b.record.name, b.excluded)]) log(l);
  log(`wrote ${outs.partsJson}, ${result.images.length} PNG(s) in ${outs.partsDir}, ${outs.recomposite}, ${outs.errorMap} (uncovered error px red, covered error px blue, the painting grey)${figurePath === null ? '' : `, ${figurePath} (the figure, white, the recomposite was read inside)`}`);
  return result;
}

/**
 * Issue #609: what a subset set says of the limbs of its shared layers it does not carry ({@link OtherLimbs}). A bone
 * is placed by the set when the set places it (`setPlaced`: its skeleton's table bones, its drawn bones) or an
 * ancestor of it — the rule `placeBoneEntriesForSkeleton` and `poseBoneEntriesForDrawn` move a child by; any other
 * bone keeps the base's place, which is not the set's, so a limb with one is `unposed`. The base art is each limb's
 * base parts at alpha above `OPAQUE_ALPHA_ABOVE`, at their `parts.json` x, y.
 */
function otherLimbsOf(
  limbs: Readonly<Record<string, AssemblyLimb>>,
  setPlaced: ReadonlySet<string>,
  bones: readonly BoneEntry[],
  base: ReadonlyArray<{ record: PartRecord; image: Raster }>,
  rigSize: readonly [number, number],
  pose: OtherLimbs['pose'],
): OtherLimbs {
  const parent = new Map<string, string>();
  for (const b of bones) {
    if ('chain' in b) b.points.forEach((_, k) => parent.set(`${b.chain}${k}`, k === 0 ? b.parent : `${b.chain}${k - 1}`));
    else parent.set(b.name, b.parent);
  }
  const placed = (b: string): boolean => {
    for (let at: string | undefined = b, n = 0; at !== undefined && n <= parent.size; at = parent.get(at), n++) if (setPlaced.has(at)) return true;
    return false;
  };
  const [W, H] = rigSize;
  const unposed: Record<string, string[]> = {};
  const baseArt: Record<string, Mask> = {};
  for (const [ln, l] of Object.entries(limbs)) {
    unposed[ln] = l.segments.map((sg) => sg.bone).filter((b) => !placed(b));
    const names = new Set(l.segments.map((sg) => sg.part));
    const m = newMask(W, H);
    for (const { record, image } of base) {
      if (!names.has(record.name)) continue;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const rx = record.x + x;
          const ry = record.y + y;
          if (rx >= 0 && ry >= 0 && rx < W && ry < H && image.data[(y * image.width + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE) m.data[ry * W + rx] = 1;
        }
      }
    }
    baseArt[ln] = m;
  }
  return { limbs, unposed, baseArt, drawOrder: base.map((q) => q.record.name), pose };
}

/**
 * The line `assemble` prints under `one run:` when the file was padded (issue
 * #366): its size, the square and the four margins, and that `parts.json`'s
 * `single_run_pad` records them.
 */
export function singleRunPadLine(file: string, pad: SingleRunPad): string {
  const [w, h] = pad.file_size;
  return `  padded: ${file} is ${w}x${h}, centred on the ${pad.side}x${pad.side} run square (left ${pad.left}, right ${pad.side - w - pad.left}, top ${pad.top}, bottom ${pad.side - h - pad.top}); parts.json single_run_pad records it, and every part's box is in the file's pixels times scale_rig_per_source`;
}

/**
 * The scale the per-part line prints `drift=` with (issue #314): `refused_drift_px` counts the part's projection
 * candidates (`projected_core_px`, the `src=` column's second figure) refused because See-through's colour sits more
 * than the drift limit off the painting's, so it is read against them — `(<p>% of core)`, one decimal; a part with no
 * candidate has nothing to refuse and says so. No bar reads either figure (AUTHORING §5, `assemble`).
 */
export function driftShare(refused: number, core: number): string {
  return core === 0 ? '(no core)' : `(${((100 * refused) / core).toFixed(1)}% of core)`;
}

// ---------------------------------------------------------------------------
// rig
// ---------------------------------------------------------------------------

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

/**
 * Author the rig, gate it through rigc in `scratch`, and write `out` only when
 * the gate is green — and, for every automatic mesh, only when its motion gate
 * accepted it (issue #126 item 3; {@link motionGates}).
 */
/** What the rig stage reads before it builds anything: the config with its `animations_from` table, parts.json, and each part's PNG (and each alternate set's) that exists. */
export interface RigInputs {
  cfg: ReturnType<typeof loadConfigAndAnimations>['config'];
  from: ReturnType<typeof loadConfigAndAnimations>['animations'];
  parts: ReturnType<typeof readParts>;
  images: Map<string, Raster>;
}

/**
 * The rig stage's inputs, read as {@link rigStage} reads them: `rigStage` and `mesh-stats` (issue #566,
 * `src/meshstats.ts`) both start here, so the two read the same config, the same parts and the same images, and a
 * PNG that is missing is left out of the map for `buildRig` to refuse by name (`RIG_PNG_PRESENT`).
 */
export function readRigInputs(config: string, partsDir: string, assemblyRules?: AssemblyRules): RigInputs {
  const { config: cfg, animations: from } = loadConfigAndAnimations(config);
  const parts = readParts(join(partsDir, 'parts.json'));
  verifyReplacementRecord(partsDir, parts);
  refuseStaleAssembly(config, parts, cfg, assemblyRules);
  const images = new Map<string, Raster>();
  const depthProblems: Problem[] = [];
  for (const p of parts.parts) {
    const png = join(partsDir, partImageReference(p).path);
    if (existsSync(png)) images.set(p.name, readPng(png));
    if (p.depth !== undefined && images.has(p.name)) { try { images.set(p.depth.image, readSourceDepth(join(partsDir, depthImageReference(p.depth).path), images.get(p.name) as Raster, null).pixels); } catch (error) { if (error instanceof PartsError) depthProblems.push(...error.problems); else throw error; } }
  }
  for (const alt of parts.alternates ?? []) {
    for (const p of alt.records) {
      const attName = `${alt.name}_${p.name}`;
      const png = join(partsDir, partImageReference(p, alt.name).path);
      if (existsSync(png)) images.set(attName, readPng(png));
      if (p.depth !== undefined && images.has(attName)) { try { images.set(p.depth.image, readSourceDepth(join(partsDir, depthImageReference(p.depth).path), images.get(attName) as Raster, null).pixels); } catch (error) { if (error instanceof PartsError) depthProblems.push(...error.problems); else throw error; } }
    }
  }
  refuseIfAny(depthProblems);
  return { cfg, from, parts, images };
}

/** Final candidate serialization shared by initial and settled motion replay. */
export function rigOutputTexts(r: RigOutput, animations: Parameters<typeof withAnimations>[1]): Array<[string, string]> {
    const mergedMotion = withAnimations(r.motion, animations);
    if (r.layout !== undefined) r.layout = refreshLimbLayout(r.layout, r.rig);
    return [
      ['rig.json', rigJsonText(r.rig)],
      ['motion.json', rigJsonText(mergedMotion)],
      ['mesh_report.json', rigJsonText(r.meshReport)],
      ...(r.depthReferences === undefined ? [] : [['depth_sheets.json', rigJsonText({ spec: 'rig-parts-depth-sheets/1', parts: r.depthReferences })] as [string, string]]),
      ...(r.sets === undefined ? [] : [[SETS_FILE, rigJsonText(r.sets)] as [string, string]]),
    ];
}

export function rigStage(input: RigStageInput, rigc: RigcRunner, scratch: string, log: Log): RigOutput {
  const pageSize = parsePageSize(input.pageSize);
  const { cfg, from, parts, images } = readRigInputs(input.config, input.parts, input.assemblyRules);
  const first = buildRig(cfg, parts, images, undefined, input.idleKeys ?? DEFAULT_IDLE_KEYS, input.reduce);
  const textsOf = (r: RigOutput): Array<[string, string]> => rigOutputTexts(r, from === null ? null : from.table);
  const firstTexts = textsOf(first);
  // The gate runs before the lines are printed, and its lines print where they always did: an automatic part's motion
  // gate compares the model document of this very build, the one written (issue #126 item 3). mesh_report.json is staged
  // as buildRig wrote it; rigc reads only rig.json, motion.json and images/.
  const pngs = first.images.map(([file, img]) => [file, encodePngBytes(img)] as const);
  const mode: PackMode = { pageEdges: input.pageEdges ?? DEFAULT_PAGE_EDGES, packShape: input.packShape ?? DEFAULT_PACK_SHAPE, ...(pageSize === undefined ? {} : { pageSize }) };
  let firstModel: string | null = null;
  const firstGate = gateThroughRigc(pngs, firstTexts, rigc, scratch, mode, first.autoMotion.length === 0 ? undefined : (dir) => (firstModel = modelAt(dir)));
  const firstRed = firstGate.filter((g) => g.status !== 0);
  const firstMotion = firstRed.length > 0 ? [] : motionGates(first, pngs, firstTexts, firstModel, rigc, scratch);
  // The acceptance loop (src/autoreplay.ts): a part whose full result the motion gate refused, and only such a part, is
  // searched for a replayed step. Where no part is, nothing below runs and the stage is the one it always was.
  const searches = firstMotion
    .filter((r) => r.report !== null && r.problems.some((p) => p.code === 'AUTO_MESH_MOTION'))
    .map((r) => replaySearch(first, first.autoMotion.find((c) => c.part === r.part) as AutoMotionCase, r, pngs, firstTexts, rigc, scratch));
  const searched = new Set(searches.map((s) => s.part));
  const chosen = searches.flatMap((s) => (s.chosen === null ? [] : [{ part: s.part, ...s.chosen }]));
  const settled = searches.length > 0 && chosen.length === searches.length && firstMotion.every((r) => searched.has(r.part) || r.problems.length === 0);
  // Every part's search chose a step: the rig with those steps in place goes through the gate again, as written, and
  // each automatic part through the motion gate again — a chosen one on the whole idle with its grid frames as selection.
  let rig = first;
  let texts = firstTexts;
  let gate = firstGate;
  let motion: MotionGateRun[] = firstMotion.map((r) => (searched.has(r.part) ? { ...r, problems: searches.find((s) => s.part === r.part)?.problems ?? r.problems } : r));
  let finalGate: GateRun[] | null = null;
  let finalMotion: MotionGateRun[] = [];
  const replays = new Map<string, ReplayRow | MultiIntervalRow>();
  if (settled) {
    const swapped = JSON.parse(rigJsonText(first.rig)) as RigSpec;
    for (const k of chosen) swapped.skins.default[k.part] = { ...swapped.skins.default[k.part], [k.part]: k.candidate.attachment };
    rig = { ...first, rig: swapped, meshReport: first.meshReport.map((m) => chosen.find((k) => k.part === m.part)?.candidate.row ?? m) };
    // The staged contour rows survive an automatic-mesh replacement. Rebind
    // only when the first gate actually received adjusted shared-band keys.
    if (first.meshReport.some(row => row.coupled_turn_bands?.some(band => band.outcome === 'adjusted'))) {
      rebindRigMotion(rig);
    }
    texts = textsOf(rig);
    let model: string | null = null;
    finalGate = gateThroughRigc(pngs, texts, rigc, scratch, mode, (dir) => (model = modelAt(dir)));
    gate = finalGate;
    finalMotion = gate.some((g) => g.status !== 0) ? [] : motionGates(rig, pngs, texts, model, rigc, scratch, new Map(chosen.map((k) => [k.part, splitSchedule(k.grid)])));
    motion = finalMotion.map((r) => {
      const k = chosen.find((x) => x.part === r.part);
      if (k === undefined || r.report === null) return r;
      const roles = roleReadings(r.report);
      replays.set(r.part, { ...k.row, selection: roles.selection, held_out: roles.held_out });
      // issue #148: a multi-interval choice holds its roles — no probe read a frame the final comparison holds out.
      const c = rig.autoMotion.find((x) => x.part === r.part) as AutoMotionCase;
      const leaked = k.probeFrames === undefined ? null : rolesProblem(c.object, k.row.chosen_step, k.probeFrames, r.report);
      if (leaked !== null) return { ...r, problems: [leaked] };
      if (!r.problems.some((p) => p.code === 'AUTO_MESH_MOTION')) return r;
      const held = finalVerdict(c.object, k.row.chosen_step, k.row.accepted_steps, r.report);
      return { ...r, problems: held === null ? [] : [held] };
    });
  }
  const red = gate.filter((g) => g.status !== 0);
  log(`rig-parts rig: ${cfg.key}, rig ${parts.rig_size[0]}x${parts.rig_size[1]}, ${parts.parts.length} part(s)`);
  let vertices = 0;
  for (const m of rig.meshReport) {
    vertices += m.vertices;
    const head = `  mesh ${m.part.padEnd(12)} v=${String(m.vertices).padStart(4)} t=${String(m.triangles).padStart(4)} hull=${String(m.hull).padStart(3)} `;
    const infl = `bones=${m.bones.length} infl max ${m.max_influences} mean ${m.mean_influences.toFixed(2)} cover ${m.art_coverage.toFixed(5)}`;
    if ('mode' in m && m.mode === 'auto') {
      const s = m.source.counts;
      const r = m.result.counts;
      const t = m.termination;
      const tried = t.reason === 'no-further-valid-reduction' || t.reason === 'budget-exhausted' || t.reason === 'replayed-to-accepted-step' ? ` after ${t.candidatesTried} candidate(s)` : '';
      const worst = m.worst_residual === null ? 'none declared' : `${m.worst_residual.code}${m.worst_residual.region === null ? '' : `[${m.worst_residual.region}]`} ${m.worst_residual.value} ${m.worst_residual.bound?.op} ${m.worst_residual.bound?.value}`;
      const from = s === null ? 'unread' : `${s.boundaryVertices}+${s.interiorVertices}`;
      const run = motion.find((x) => x.part === m.part);
      const moved = run === undefined ? 'motion not compared (the gate is red)' : run.report !== null ? motionClause(run.report) : `motion not compared (${run.notCompared ?? 'refused'})`;
      const rp = replays.get(m.part);
      const replayed =
        rp === undefined || run?.report === null || run === undefined
          ? ''
          : `; replayed to accepted step ${rp.chosen_step} of ${rp.accepted_steps} after ${rp.replays} replay(s); selection ${readingText(rp.selection, roleReadings(run.report).bound)}; held out ${readingText(rp.held_out, roleReadings(run.report).bound)}`;
      log(`${head}auto ${from} -> ${r.boundaryVertices}+${r.interiorVertices} (hull+interior) bindings ${r.bindings} ${infl} ${t.reason}${tried}; worst ${worst}${unboundedClause(m.residuals, m.settings.targets.artFit)}${allocationClause(m.residuals)}${stageBClause(m.settings, m.result)}${residualClause(m.skinning_residual)}${strayClause(m.stray_cleared)}; ${moved}${replayed}`);
    } else if ('mode' in m && m.mode === 'explicit') {
      log(`${head}explicit ${infl} image sha256 ${m.image_sha256} region sha256 ${m.region_sha256}`);
    } else if ('mode' in m && m.mode === 'influence') {
      // issue #378: rig-c's segments lattice and pull, the figures its own build prints for the generator (AUTHORING §3.4.7).
      const i = m.influence;
      const l = m.lattice;
      log(`${head}influence cell=${i.cell} radius=${i.radius} ${i.shape} ${i.across ? 'across entries' : 'within the nearest entry'} max ${i.max} ${infl}`);
      log(`        reach      farthest vertex ${m.reach.farthest}px from its nearest link "${m.reach.nearest}" at (${m.reach.at.join(', ')}), radius ${i.radius}px: ${m.reach.capped} of ${m.vertices} vertices had more links in reach than max (widest ${m.reach.widest})`);
      log(`        lattice    cell ${i.cell}px, ${l.cols}x${l.rows} cells, ${l.artCells} with art, ${l.keptCells} kept${l.islands > 1 ? ` (${l.islands} island(s) joined into one outline)` : ''}`);
    } else if ('mode' in m) {
      const c = m.contour;
      const stray = c.strayIslands === 0 ? '' : ` left out ${c.strayIslands} island(s), ${c.strayPixels} px`;
      const regions = m.regions.map((rg) => ` region ${rg.name}->${rg.bone} reaches ${rg.reached} (${rg.whole} whole)`).join('');
      log(`${head}contour tol=${m.params.tolerance} margin=${m.params.margin} spacing=${m.params.spacing}${m.params.maxEdge === undefined ? '' : ` maxEdge=${m.params.maxEdge} (outline +${c.outlineCut ?? 0})`} ${infl} overshoot ${c.overshoot} min angle ${c.smallestAngle.value}${stray}${regions}`);
    } else {
      // issue #303: only beside a declared stray, so a lattice line without one reads as it always did.
      const stray = m.stray_cleared === undefined ? '' : ` stray ${m.stray} left out ${m.stray_cleared.islands} island(s), ${m.stray_cleared.pixels} of ${m.stray_cleared.art_pixels} art px`;
      log(`${head}grid=${m.grid} ${infl} loop passes ${rig.loopPasses[m.part]}${stray}`);
    }
    for (const band of m.coupled_turn_bands ?? []) {
      const target = `${band.slot ?? m.part}/${band.attachment ?? m.part}`;
      log(`  RIG_TURN_COUPLED_BAND: "${target}" region "${band.region}" ${band.outcome}, ${band.vertices_adjusted} adjusted vertices, largest share change ${band.largest_share_change}`);
      for (const tuple of band.triggering_tuples) log(`    mesh triggering tuple: ${tuple.map(({ slider, value }) => `${slider}=${value}`).join(', ')}`);
    }
  }
  const regions = rig.rig.slots.length - rig.meshReport.length;
  const tracks = rig.motion.animations.idle.tracks;
  const keys = tracks.reduce((n, t) => n + t.keys.length, 0);
  log(
    `  bones ${rig.rig.bones.length} (${rig.controls.length} control) slots ${rig.rig.slots.length} meshes ${rig.meshReport.length} regions ${regions} vertices ${vertices}; idle ${rig.motion.animations.idle.duration} s, ${tracks.length} track(s), ${keys} key(s)`,
  );
  const importedClipNames = from === null ? [] : Object.keys(from.table);
  if (from !== null) log(`  animations beside the idle, from ${from.file} as written: ${importedClipNames.join(', ') || 'none'}`);
  log(faceAxisLine(rig.faceAxis));
  if (rig.turn !== null) log(turnLine(rig.turn));
  for (const w of rig.turnWarnings ?? []) log(`  WARN  ${w.code}: ${w.object} — ${w.detail}`);
  log(
    rig.idleKeys === 'ctl'
      ? `  idle keys ctl: ${rig.meshKeyed.length} mesh-driving bone(s) keyed by the idle, each keyed through a same-origin <bone>_ctl parent`
      : `  idle keys direct: ${rig.meshKeyed.length} mesh-driving bone(s) keyed in place, ${rig.rig.invariants === undefined ? 'so no invariants.idleDrivesMeshes is declared (it would switch nothing off)' : 'invariants.idleDrivesMeshes declared'}`,
  );
  for (const g of firstGate) {
    log(`  rigc ${g.label}: exit ${g.status}`);
    for (const l of g.lines) log(`    ${l.trim()}`);
  }
  for (const r of firstMotion) {
    if (r.candidate !== undefined) {
      log(`  rigc ${r.candidate.label}, candidate "${r.part}" with its declared stimulus: exit ${r.candidate.status}`);
      for (const l of r.candidate.lines) log(`    ${l.trim()}`);
    }
    if (r.reference === null) continue;
    log(`  rigc ${r.reference.label}, reference "${r.part}" (its unreduced source mesh): exit ${r.reference.status}`);
    for (const l of r.reference.lines) log(`    ${l.trim()}`);
  }
  for (const s of searches) for (const l of s.lines) log(`  ${l}`);
  if (finalGate !== null) {
    for (const g of finalGate) {
      log(`  rigc ${g.label}, the rig with its replayed step(s): exit ${g.status}`);
      for (const l of g.lines) log(`    ${l.trim()}`);
    }
    for (const r of finalMotion) {
      if (r.candidate !== undefined) {
        log(`  rigc ${r.candidate.label}, candidate "${r.part}" with its declared stimulus and replayed step(s): exit ${r.candidate.status}`);
        for (const l of r.candidate.lines) log(`    ${l.trim()}`);
      }
      if (r.reference === null) continue;
      log(`  rigc ${r.reference.label}, reference "${r.part}" against the rig with its replayed step(s): exit ${r.reference.status}`);
      for (const l of r.reference.lines) log(`    ${l.trim()}`);
    }
  }
  if (red.length > 0) {
    const problems: Problem[] = red.map((g) => ({
      code: 'RIG_RIGC_GREEN',
      object: `rigc ${g.label}`,
      detail: `exited ${g.status}${g.lines.length > 0 ? `: ${g.lines.map((l) => l.trim()).join(' | ')}` : ', and it printed nothing'}${rigcRanClause(g)}; ${[...ctlRemedies(g.lines, rig.controls, input.command ?? 'rig'), ...(from?.table[BODY_TURN_ANIM] === undefined ? contourBodyTurnRemedies(g.lines, cfg, rig) : [])].map((s) => `${s}; `).join('')}exit 0 is required before anything is written, and nothing was`,
    }));
    throw new PartsError(problems);
  }
  // Emit only after green: a part the motion gate did not accept refuses the stage, every part's problem named at once.
  refuseIfAny(motion.flatMap((r) => r.problems));
  if (motion.length > 0) {
    const rows = withMotion(rig.meshReport, motion, rig.autoMotion, replays);
    rig.meshReport.splice(0, rig.meshReport.length, ...rows);
    texts[2] = ['mesh_report.json', rigJsonText(rig.meshReport)];
  }
  const layout = rig.layout === undefined ? undefined : layoutCompanion(rig.layout, rig.rig, texts[0][1], texts.find(([n]) => n === SETS_FILE)?.[1]);
  // This stage owns the companion. A red run reaches neither cleanup nor emit.
  if (layout === undefined) rmSync(join(input.out, LAYOUT_FILE), { force: true });
  mkdirSync(join(input.out, 'images'), { recursive: true });
  for (const [file, img] of rig.images) writePng(join(input.out, 'images', file), img);
  for (const [file, text] of texts) writeFileSync(join(input.out, file), text);
  if (layout !== undefined) writeFileSync(join(input.out, LAYOUT_FILE), rigJsonText(layout));
  if (importedClipNames.length > 0 || Object.keys(rig.motion.animations).some(name => name !== 'idle')) {
    log('  Side clips have not been measured for texture stretch. Run rig-parts check --clip-stretch <scene.json> to measure them.');
  }
  if (rig.rig.constraints?.some(constraint => constraint.type === 'slider') === true) {
    log('  Slider dial ranges have not been measured for texture stretch. Run rig-parts check on this rig or rig-parts check --clip-stretch <scene.json>.');
  }
  log(`rig-parts rig: wrote ${join(input.out, 'rig.json')}, motion.json, mesh_report.json and ${rig.images.length} image(s) under ${join(input.out, 'images')}`);
  return rig;
}

// ---------------------------------------------------------------------------
// build
// ---------------------------------------------------------------------------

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

/** The requirements file build's check reads (issue #556): `read` is where it is opened, `recorded` what `check.json` names it by. */
export interface BuildRequirements {
  read: string;
  recorded: string;
}

/**
 * Which requirements file a build reads (issue #556): the `--requirements`
 * flag as typed, else `config.requirements` resolved against the config's
 * directory and recorded as declared, else none. Both given, they must name
 * one file — the same path once resolved, or a file of the same bytes — and the
 * declaration is the one read and recorded, so the build writes what a rebuild
 * from the config alone writes; two files of different bytes are
 * `BUILD_REQUIREMENTS_CONFLICT`, naming both.
 */
export function buildRequirements(flag: string | undefined, declared: string | undefined, configPath: string): BuildRequirements | null {
  if (declared === undefined) return flag === undefined ? null : { read: flag, recorded: flag };
  const fromConfig = resolve(dirname(resolve(configPath)), declared);
  if (flag === undefined || resolve(flag) === fromConfig) return { read: fromConfig, recorded: declared };
  const digestOf = (path: string): string | null => (existsSync(path) && statSync(path).isFile() ? createHash('sha256').update(readFileSync(path)).digest('hex') : null);
  const flagDigest = digestOf(resolve(flag));
  const configDigest = digestOf(fromConfig);
  if (flagDigest !== null && flagDigest === configDigest) return { read: fromConfig, recorded: declared };
  const shown = (d: string | null): string => (d === null ? 'no such file' : `sha256 ${d.slice(0, 16)}`);
  throw new PartsError([
    {
      code: 'BUILD_REQUIREMENTS_CONFLICT',
      object: `--requirements ${flag} and config.requirements "${declared}"`,
      detail: `the flag names ${resolve(flag)} (${shown(flagDigest)}) and the config declares ${fromConfig} (${shown(configDigest)}). assemble and build read one requirements file, the one config.requirements names, so the flag must name the same file (the same resolved file, or a file of the same bytes) — drop the flag to read the config's file, or point config.requirements at the flag's`,
    },
  ]);
}

/**
 * Issue #1418: `assemble` and `build` read a region take's tolerance and the
 * busy-visible figure mask from the `--requirements` file, while
 * `assembly_config` reads `config.requirements` only. So when `reaching` names
 * a field of that file that assembly uses, the flag must name the file the
 * config declares: the same file once resolved (the flag against the current
 * directory, the declaration against the config's directory), or a file of the
 * same bytes, the rule {@link buildRequirements} holds. With no declaration it
 * is `ASSEMBLE_REQUIREMENTS_UNDECLARED`; two different files are
 * `BUILD_REQUIREMENTS_CONFLICT`, naming the fields. A flag none of whose
 * content reaches assembly is not judged here.
 */
export function refuseUnnamedAssemblyRequirements(flag: string | undefined, declared: string | undefined, configPath: string, reaching: readonly string[]): void {
  if (flag === undefined || reaching.length === 0) return;
  const fields = reaching.join(' and ');
  if (declared === undefined) {
    const path = resolve(flag);
    const digest = existsSync(path) && statSync(path).isFile() ? `sha256 ${createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 16)}` : 'no such file';
    throw new PartsError([{
      code: 'ASSEMBLE_REQUIREMENTS_UNDECLARED',
      object: `--requirements ${flag}`,
      detail: `${path} (${digest}) gives assembly ${fields}, and config.requirements is absent; assembly_config reads only config.requirements, so a file that reaches assembly must be named there — add "requirements": ${JSON.stringify(relative(dirname(resolve(configPath)), path).split(sep).join('/'))} to ${configPath}`,
    }]);
  }
  try { buildRequirements(flag, declared, configPath); } catch (error) {
    if (!(error instanceof PartsError)) throw error;
    throw new PartsError(error.problems.map(problem => ({ ...problem, detail: `${problem.detail}; the flag's file gives assembly ${fields}` })));
  }
}

/** The `build` refusal of a check-only flag ({@link CHECK_FLAGS_IN_BUILD}), or null for any other flag. */
export function suppliedCheckFlag(flag: string): string | null {
  const row = Object.hasOwn(CHECK_FLAGS_IN_BUILD, flag) ? CHECK_FLAGS_IN_BUILD[flag] : undefined;
  return row?.as === 'supplied' ? `build does not take "${flag}"; ${row.why}` : null;
}

/**
 * The rigc process for each stage: `rig` gates through one, `check` measures
 * through the other. `cli.ts` hands both the same runner, the `rigc` binary
 * rig-c's launcher answers for; they are two fields so a caller can tell
 * the stages' calls apart (the selftest counts them).
 */
/** Stage implementations may run outside this process; assembly may return its transient source observation; check returns its report. */
export interface BuildStages {
  assemble: (input: AssembleStageInput, outputs: AssembleOutputs, log: Log) => { supportFigure?: Mask } | void;
  rig: (input: RigStageInput, rigc: RigcRunner, scratch: string, log: Log) => void;
  check: typeof checkStage;
}

export interface BuildRunners {
  rig: RigcRunner;
  check: RigcRunner;
  /** The CLI isolates stages; API callers keep the same in-process functions by default. */
  stages?: BuildStages;
  /** Where the check's rigc binary is, for its header line. */
  checkBin: string;
  /** A directory the rig stage may stage its gate in, and the loop its lead-in render after it; emptied before and after each. */
  scratch: string;
}

/** The `rig-run/3` record `build` writes beside its outputs after the check report (issues #1541, #1556). */
export const BUILD_RUN_FILE = 'build-run.json';
/** Every path `build` writes under `--out`, relative — and so every path it clears first. */
export const BUILD_OWNS: readonly string[] = ['parts', 'parts.json', SOURCE_COVER_FILE, PAINTING_IN_RIG_FILE, 'recomposite_rig.png', ERROR_MAP_FILE, 'rig', 'check', 'idle.gif', 'idle.png', 'idle-indexed.png', 'loop-seam', BUILD_RUN_FILE];
/** The single files a build may also write at the top of its `--out`, cleared with {@link BUILD_OWNS}. */
export const BUILD_OWNS_FILES: readonly string[] = [CUT_MATERIAL_SOURCES, EDGE_RESIDUAL_FILE, SUPPORT_DOMAINS_FILE, FIGURE_MASK_FILE];

function resetBuildOutput(out: string): void {
  makeOutDir(out);
  // Bun on Windows returned EINVAL removing a relative path through a junction (BU1556C).
  // Resolve the spelling against cwd so the path is absolute and keeps the junction.
  const cleanupOut = sep === '\\' ? resolve(out) : out;
  for (const p of BUILD_OWNS) rmSync(join(cleanupOut, p), { recursive: true, force: true });
  for (const p of BUILD_OWNS_FILES) rmSync(join(cleanupOut, p), { force: true });
}

/** Only selects when cleanup occurs; the real config loader still decides validity. */
function declaresEditedParts(path: string): boolean {
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    return raw !== null && typeof raw === 'object' && 'assemble' in raw &&
      raw.assemble !== null && typeof raw.assemble === 'object' && 'edited_parts' in raw.assemble;
  } catch { return false; }
}

export type BuildStage = 'assemble' | 'rig' | 'check' | 'loop' | 'artifact';

export interface BuildResult {
  /** The stage that refused, or null when the build is green. */
  stoppedAt: BuildStage | null;
  check: CheckReport | null;
  /** The artifact's paths, on green: skeleton JSON, atlas, then each packed page. */
  artifact: string[];
}

/**
 * rigc's run stamp (`rigc-run/1`), which `build` writes beside the artifact
 * since rig-c 3.5.0: a record of the run, not a Spine file, so it is not
 * counted as a second skeleton JSON either.
 */
export const RIGC_RUN_STAMP = 'run.json';

/** The three artifact files of a packed build, each refused by name when absent. */
export function artifactPaths(buildDir: string, pack: readonly PackLine[]): string[] {
  const problems: Problem[] = [];
  const names = existsSync(buildDir) ? readdirSync(buildDir).sort() : [];
  const json = names.filter((n) => n.endsWith('.json') && n !== RIGC_MODEL_DOCUMENT && n !== RIGC_RUN_STAMP);
  const atlas = names.filter((n) => n.endsWith('.atlas'));
  if (json.length !== 1) problems.push({ code: 'BUILD_ARTIFACT_PRESENT', object: `${buildDir} skeleton JSON`, detail: `holds ${json.length} .json file(s) [${json.join(', ')}]; the packed build writes exactly one besides rigc's ${RIGC_MODEL_DOCUMENT} and ${RIGC_RUN_STAMP}` });
  if (atlas.length !== 1) problems.push({ code: 'BUILD_ARTIFACT_PRESENT', object: `${buildDir} atlas`, detail: `holds ${atlas.length} .atlas file(s) [${atlas.join(', ')}]; the packed build writes exactly one` });
  if (pack.length === 0) problems.push({ code: 'BUILD_ARTIFACT_PRESENT', object: `${buildDir} packed page`, detail: 'rigc printed no pack line, so no packed page is named; the build runs with --pack and must print one' });
  for (const p of pack) {
    if (!names.includes(p.page)) problems.push({ code: 'BUILD_ARTIFACT_PRESENT', object: `${buildDir} packed page`, detail: `the pack line names ${p.page}, which is not on disk` });
  }
  if (problems.length > 0) throw new PartsError(problems);
  return [join(buildDir, json[0]), join(buildDir, atlas[0]), ...pack.map((p) => join(buildDir, p.page))];
}

/**
 * assemble -> rig -> check [-> loop], each stage's lines under its prefix,
 * stopping at the first stage that refuses. Returns where it stopped; the
 * caller turns that into the exit status. A crash that is not a refusal is
 * rethrown: it is not a stage's message and must not be printed as one.
 */
export function build(input: BuildInput, run: BuildRunners, log: Log): BuildResult {
  const stages: BuildStages = run.stages ?? { assemble: assembleStage, rig: rigStage, check: checkStage };
  const prefixed = (stage: BuildStage): Log => (line) => log(`[${stage}] ${line}`);
  const refused = (stage: BuildStage, err: unknown, check: CheckReport | null = null): BuildResult => {
    if (!(err instanceof PartsError)) throw err;
    const say = prefixed(stage);
    for (const p of err.problems) say(failLine(p));
    say(`refused: ${err.problems.length} problem(s)`);
    log(`build: stopped at ${stage}; no later stage ran`);
    return { stoppedAt: stage, check, artifact: [] };
  };
  const out = input.out;
  const deferReset = declaresEditedParts(input.config);
  if (!deferReset) resetBuildOutput(out);
  // The idle-keys value is named only when it is not the default, so a build without the flag, or with the default, prints the line it printed before issue #95.
  const idleKeys = input.idleKeys ?? DEFAULT_IDLE_KEYS;

  let req: BuildRequirements | null = null;
  let configRecord: InputFileRecord | null = null;
  let pageSize: number | undefined;
  // Issue #978: the painting is handed to the check only when the requirements file declares setup_painting, which
  // cannot be measured without it; a build without that declaration hands it nothing, as before, and writes the same bytes.
  let paintingForCheck: string | null = null;
  let supportFigure: Mask | undefined;
  let assemblyRules: Required<AssemblyRules>;
  try {
    pageSize = parsePageSize(input.pageSize);
    // build runs rig next, which needs the whole config, so the full loader is
    // asked first: a config rig would refuse is refused before assemble writes
    // anything, and under [assemble], as it was before the stage had its own
    // narrower door.
    // Issue #556: the flag, or the config's declaration when there is none; both naming other bytes is refused here.
    // Issue #607: the bytes this read parsed are the ones check.json's config record hashes, under the path as typed.
    const loaded = loadConfigWithBytes(input.config);
    assemblyRules = effectiveAssemblyRules(loaded.config.assemble, input);
    const { seam, project } = assemblyRules;
    log(`rig-parts build: ${input.config} -> ${out}, seam rule ${seam}, projection rule ${project}, page edges ${input.pageEdges}, pack shape ${input.packShape ?? DEFAULT_PACK_SHAPE}${idleKeys === DEFAULT_IDLE_KEYS ? '' : `, idle keys ${idleKeys}`}${input.loop ? `, with the idle loop${input.leadIn === undefined ? '' : ` after a lead-in of ${input.leadIn} period(s)`}` : ''}`);
    configRecord = inputFileRecord(loaded.bytes, input.config);
    req = buildRequirements(input.requirements, loaded.config.requirements, input.config);
    // The same for the requirements file's own shape; its names resolve against the rig, in the check, before it builds.
    if (req !== null && readRequirements(req.read).setup_painting !== undefined) paintingForCheck = input.source;
    // And the schedule (issue #538), by rigc's own reader, as check reads it.
    if (input.environment !== undefined) readCheckEnvironment(input.environment);
    // And the steady-wind band spec (issue #590), as check reads it.
    if (input.windBand !== undefined) readWindBand(input.windBand);
    const assembled = stages.assemble(
      { source: input.source, full: input.full, head: input.head, config: input.config, seam, project, ...(deferReset ? { resetBuildOutput: true } : {}), ...(req === null ? {} : { requirements: req.read }), ...(input.alts === undefined ? {} : { alts: input.alts }) },
      { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, ERROR_MAP_FILE) },
      prefixed('assemble'),
    );
    supportFigure = assembled?.supportFigure;
  } catch (err) {
    return refused('assemble', err);
  }

  try {
    stages.rig({ config: input.config, assemblyRules, parts: out, out: join(out, 'rig'), idleKeys, pageEdges: input.pageEdges, packShape: input.packShape, ...(pageSize === undefined ? {} : { pageSize }), command: 'build' }, run.rig, run.scratch, prefixed('rig'));
  } catch (err) {
    return refused('rig', err);
  }

  let report: CheckReport;
  try {
    report = stages.check({ rig: join(out, 'rig'), assemblyRules, parts: out, supportSource: input.source, ...(supportFigure === undefined ? {} : { supportFigure }), out: join(out, 'check'), pageEdges: input.pageEdges, packShape: input.packShape, ...(pageSize === undefined ? {} : { pageSize }), ...(req === null ? {} : { requirements: req.read, requirementsAs: req.recorded }), ...(paintingForCheck === null ? {} : { source: paintingForCheck }), seamPairs: input.seamPairs === true, keepStills: input.keepStills === true, noExtremes: input.noExtremes === true, ...(input.set === undefined ? {} : { set: input.set }), allSets: input.allSets === true, ...(input.environment === undefined ? {} : { environment: input.environment }), ...(input.windBand === undefined ? {} : { windBand: input.windBand }), ...(configRecord === null ? {} : { config: configRecord }) }, run.check, run.checkBin, prefixed('check'));
  } catch (err) {
    return refused('check', err);
  }
  if (!report.figures.PASS) {
    log(`build: stopped at check; ${report.problems.length} bar(s) not met, so no loop was encoded and no artifact is reported`);
    return { stoppedAt: 'check', check: report, artifact: [] };
  }

  let leadInSeam: LeadInSeamReading | null = null;
  if (input.loop) {
    try {
      const say = prefixed('loop');
      const window = input.leadIn === undefined ? undefined : { periods: input.leadIn };
      if (window !== undefined) rmSync(run.scratch, { recursive: true, force: true });
      const frames = window === undefined ? join(out, 'check', 'idle_frames') : leadInFrames(join(out, 'rig'), run.scratch, window.periods, run.check, { pageEdges: input.pageEdges, packShape: input.packShape ?? DEFAULT_PACK_SHAPE, ...(pageSize === undefined ? {} : { pageSize }) });
      const physics = report.figures.loop_physics?.length ?? 0;
      const losslessRun = runLoopStage(frames, join(out, 'idle.png'), 'apng', say, window, physics, window !== undefined);
      const lossless = losslessRun.result;
      leadInSeam = losslessRun.seam;
      const indexed = loopStage(frames, join(out, 'idle-indexed.png'), 'indexed', say, window, physics);
      const gif = loopStage(frames, join(out, 'idle.gif'), 'gif', say, window, physics);
      if (window !== undefined) rmSync(run.scratch, { recursive: true, force: true });
      const fig = (e: PaletteError | null): string => (e === null ? 'lossless' : `max ${e.max}, mean ${e.mean.toFixed(3)}`);
      say(`loop: idle.png ${lossless.bytes} B (${fig(lossless.error)}); idle-indexed.png ${indexed.bytes} B (${fig(indexed.error)}); idle.gif ${gif.bytes} B (${fig(gif.error)}) — palette error per channel over all frames`);
    } catch (err) {
      return refused('loop', err, report);
    }
  }

  let artifact: string[];
  try {
    artifact = artifactPaths(join(out, 'check', 'build'), report.pack);
  } catch (err) {
    return refused('artifact', err, report);
  }
  if (leadInSeam !== null) writeLoopSeamReceipt(out, leadInSeam);
  log(`build: PASS — the packed atlas is the artifact; parts/ and rig/ are the intermediates it was made from`);
  for (const l of packLines(report)) log(`  ${l}`);
  for (const a of artifact) log(`  ${a}`);
  return { stoppedAt: null, check: report, artifact };
}
