import { projectAssemblyConfig, type AssemblyLimb, type AssemblySource, type AssemblyView } from './assembly-reading.ts';
import { sourceCoverRun, type SourceCoverReading } from './sourcecover.ts';
import { replaceEditedParts, type EditedPartContext, type EditedPartFrontColourReading, type VerifiedEditedPart } from './editedparts.ts';
import { paintingReceivers, rawPaintingOwner, type PaintingOwner } from './paintingowner.ts';
import { hiddenExtentProblems, type HiddenExtentDeclaration, type HiddenExtentSource } from './hiddenextent.ts';
import { headBoxInside } from './headbox.ts';
import { edgePairResiduals, type EdgeResidualReport } from './edgeresidual.ts';
import type { SupportDomain } from './coincide.ts';
import { type SeamRule } from './seamrule.ts';
import { DEFAULT_GROUND, DEFAULT_PROJECT_RULE, type Ground, type ProjectRule } from './projectrule.ts';
import { paintingEdges, type PaintingAllocationReading, type PaintingAllocationEvent, type PaintingEdgeSkips } from './paintingedges.ts';
import { edgeLength } from './length.ts';
import { materialSource, type MaterialSource, materialRows, polygonMaterialEdges, type MaterialRow, type MaterialEdge, type PlacedArt } from './cutmaterial.ts';
import { unionTakenSources } from './takesource.ts';
import { authoredUnitDepths, type AuthoredUnitDepth } from './authoredunit.ts';
import { paintingExtensionMasks, paintingExtensionProblems, type PaintingExtension } from './paintingextension.ts';
import { applyEdgeSplits, edgeSplitLines, edgeSplitProblems, type EdgeSplit, type EdgeSplitReading } from './edgesplit.ts';
import { AUTOMATIC_WRITERS as AW, compactValueBaseline, pixelProvenance, rgbaEqual, type ValueBaseline, type StageMap } from './provenance.ts';
import type { PartVisibility } from './partvisibility.ts';
import { encodeSourceStateMap, sourceStateMapImage } from './sourcestates.ts';
import { bindDepthRun, copyDepthMaterial, registerDepthRun, transportPartDepth, type DepthConfig, type RegisteredDepth } from './depthsheets.ts';
import { COPIED_ALPHA_ABOVE, OCCLUDER_EMPTY, occluderDrawCycleProblems, type OccluderDeclaration, occluderUnheldWarning, orderPlanForOccluders } from './occluders.ts';
/**
 * The assemble stage: two See-through runs over one painting — a FULL-body run
 * and a HEAD-crop run — merged into one set of rig-space parts, each part one
 * RGBA image cropped to its own alpha box, plus the `parts.json` measurement
 * record (`src/parts.ts`) and a flat recomposite to compare with the painting.
 *
 * Rig space is source pixels times `assemble.rig_scale`, y down, origin
 * top-left; the rig canvas is `trunc(w * s) x trunc(h * s)`. The painting is
 * resampled into it once (`sourceInRig`) and every "source" pixel below is a
 * pixel of that resample.
 *
 * Each See-through layer goes through five steps, each its own function with
 * its invariant stated where it is written:
 *
 *   1. `cleanGhosts`      — drop sub-threshold specks from a run-space layer;
 *   2. `layerToRig`       — resample the layer into rig space through its run's geometry;
 *   3. `projectSource`    — where the layer is the top-most opaque layer of its run,
 *                           take the painting's pixel instead of See-through's repaint;
 *   4. `mergeBelowCrop`   — a head-run part below the head crop is continued from a
 *                           full-run layer (whole components, `belowCrop`), and its
 *                           seam closed by `growRim`;
 *   4b. `pushBackFringe`  — a fringe below alpha 250 that keeps the stack off the
 *                           painting where a part beneath holds the pixel in the
 *                           painting's colour is cleared (not in the reference);
 *   5. `seamOverride`     — where the flat composite of the parts still differs from
 *                           the painting, the top-most part takes the painting's colour.
 *
 * This is a port of a reference implementation, and it is faithful to it by
 * default — measured against its outputs (ORACLE_assemble.md at the root of
 * the change that added this file). The places it deliberately is NOT are
 * named here, so none is found by accident:
 *
 * - **Refusals where the reference guessed or skipped.** A plan or extend
 *   entry naming a tag its run does not hold (the reference raised a KeyError),
 *   a part left with no opaque pixel (the reference printed `EMPTY` and wrote a
 *   `parts.json` without it), a head box outside the painting (the reference
 *   read row `-1` as the last row), a run whose canvas is not the configured
 *   resolution (the reference assumed 1024).
 * - **A landscape painting is mapped back, not refused.** The reference
 *   refused one as a bare exit; here the full run's input is the painting on a
 *   square of its longer side (`squarePad`, `src/inputs.ts`), and the full
 *   run's map carries the vertical pad exactly as it carries the horizontal
 *   one. A portrait painting's vertical pad is 0, so its map is the
 *   reference's.
 * - **One run's file need not be square** (issue #366): with no head run the
 *   file is padded to the `resolution` square by the same centring
 *   (`padToSquare`, `padSingleRun`) and mapped back one run pixel to one
 *   source pixel, so the rig is the file with no pad in it; `parts.json`
 *   records the pad (`single_run_pad`) and the painting must be the file's
 *   size. A file that is the square is read as it was.
 * - **`seamRule: 'silhouette'`** is available beside the faithful
 *   `'near-white'` rule. The reference's seam override skips every pixel whose
 *   painting colour is near-white (min channel above 235), which protects the
 *   background and also every white garment. The silhouette rule skips a
 *   near-white pixel only OUTSIDE the figure (`figureSilhouette`). Which one
 *   is the default is decided by measurement, recorded beside
 *   `DEFAULT_SEAM_RULE`.
 * - **`projectRule: 'visible'`** is available beside the faithful `'core'`
 *   rule (`ProjectRule`): the reference erodes every layer's top-most opaque
 *   area before projecting, so a part a few pixels wide takes nothing from the
 *   painting; `visible` erodes only along a rim with a later layer in front.
 * - **The visibility counts** (`visible_px`, `occluded_px`,
 *   `visible_not_projected_px`) are this port's, derived from the masks
 *   `projectSource` and `mergeBelowCrop` already build (`visibilityCounts`).
 * - **The recomposite's holes and error map** (`uncoveredHoles`,
 *   `recompositeErrorMap`) are this port's: the reference printed the
 *   uncovered count alone, which says a hole exists but not where.
 * - **The fringe push-back** (`pushBackFringe`, issue #119) is this port's,
 *   and it is on by default: the reference left a fringe below alpha 250 in
 *   another part's colour on the rig, where neither projection nor the seam
 *   override (both at alpha >= 250) could reach it. Its effect on the public
 *   examples is counted in the pull request that added it; a stack it does
 *   not touch assembles to the reference's bytes.
 * - **Patches** (`assemble.patches`, `cutPatch`) are this port's: an extra
 *   part cut from the painting itself, for a piece of the figure no layer
 *   holds, recorded as `painting:<name>` and 100 % source.
 * - **Cuts** (`assemble.cuts`, `cutPart`, issue #170) are this port's: a
 *   declared polygon takes a plan part's pixels out of it into a new part,
 *   recorded with the same `<run>:<tag>` (its pixels came from that layer).
 *   The cut is made after step 4, so the new part takes the merged pixels and
 *   every later step treats it as a part of its own.
 * - **The owner of a pixel follows the plan** (`pixelOwners`, issue #255):
 *   where two planned layers of one run are both opaque, the one the plan
 *   draws in front owns the pixel for projection; the reference went by
 *   See-through's depth alone. The proposer writes each run's parts in depth
 *   order, so the two differ only where an author reorders a plan; on the
 *   public examples no pixel changes owner, and they assemble to the bytes
 *   they did.
 * - **The drift line** (`driftBodies`, issue #255) is this port's: a part
 *   whose `DRIFT_LIMIT` refusals hold a body another part holds in the draw
 *   order is named, with the body and that part; the reference printed the
 *   refused count alone.
 * - **What lies under a piece** (`cuts[].under`, `fillUnder`, issue #193) is
 *   this port's: an authored image the base takes where the cut removed its
 *   pixels, so a piece that swings away leaves no hole. The stage reads that
 *   image only there and never invents a pixel. With `under_fill: "colour"`
 *   (issue #360) the base takes the image's colour only and keeps the alpha
 *   the cut removed, so the part's silhouette is the uncut layer's.
 *
 * Pure: no clock, no randomness, no file access. The CLI reads and writes.
 */
import { sourceLimbTarget, nearestTargetPart } from './limbownership.ts';
import { type ArmSplit, type BoneEntry, type ControlSkeleton, controlSkeletonOf, type CropEdge, type Cut, type EarlyConfig, type Extend, type MeshSpec, type Patch, type PlanEntry, type RegionSpec, type Run, type SeeThrough, turnMovingPartPair, type TurnSpec } from './config.ts';
import { foldName, PartsError, type Problem, refuseIfAny } from './errors.ts';
import { CORE_ALPHA, figuresPhrase, implausibleRules, type Layer, type LayerFigures, layerFigures, type LayerSet, NEAR_WHITE_MIN, OPAQUE_ALPHA_ABOVE, ruleSummary } from './layers.ts';
import { padToSquare, squarePad } from './inputs.ts';
import type { MotionSeamDeclaration } from './motionseams.ts';
import { type CapRecord, type LimbRecord, FIGURE_MASK_FILE, type OccluderGrowRecord, type OccluderGuardRecord, PAINTING_RUN, type PartRecord, type PartsFile, type RecompositeRecord, type SceneRecord, type SingleRunPad } from './parts.ts';
import { growMask } from './plate.ts';
import { assignCrossedLimbs, assignOverlappingHands, type BonePlace, bonePlaces, capBox, coveredRadius, type CutPlacement, featherWeight, halfWidthAbout, inDisc, jointLine, type JointLine, jointOffsets, limbPolyline, limbRun, luma601, nearestLimb, nearestOnLine, offLineFigure, pastJoint, placeCut, polylineDist2, segmentOf } from './limbs.ts';
import {
  alphaComposite,
  type Components,
  connectedComponents,
  crop,
  dilate,
  erode,
  fillHoles,
  gaussianBlur,
  gaussianKernelSize,
  type Mask,
  morphClose,
  newFloatImage,
  newMask,
  newRaster,
  type Raster,
  resize,
  warpAffine,
} from './raster/index.ts';
import { warpSupport } from './raster/warp.ts';
import { pyRound } from './round.ts';
import { ARM_MERGED_SPLIT_TAGS, AUTHOR_NO_ROLE, type LayerTagReading, readAuthorTag, readLayerTag } from './tags.ts';

const f32 = Math.fround;

// ---------------------------------------------------------------------------
// the reference's constants, each named once
// ---------------------------------------------------------------------------

/** A ghost component is kept when its area is at least this many pixels … */
export const GHOST_MIN_AREA = 40;
/** … and at least this fraction of the layer's largest component. */
export const GHOST_MIN_FRACTION = 0.01;
/** The side of the square erosion that makes a projection core, and of the closing that fills speckle refusals. */
export const CORE_KERNEL = 5;
/** Projection is refused where See-through's pixel and the painting's differ by more than this, max channel. */
export const DRIFT_LIMIT = 90;
/** The Gaussian sigma that feathers the projection weight. */
export const FEATHER_SIGMA = 1.0;
/** Head-run projection stays this many rig pixels inside the head crop. */
export const HEAD_WINDOW_INSET = 3;
/** The head crop's bottom line in rig pixels is `trunc(y1 * s) - HEAD_BOTTOM_INSET`. */
export const HEAD_BOTTOM_INSET = 4;
/** `belowCrop` probes the head part this many rows above the crop line … */
export const CROP_PROBE_ROWS = 2;
/** … seeds components in this many rows from the crop line down … */
export const CROP_SEED_ROWS = 6;
/** … within this many columns of a column where the head part reaches the line. */
export const CROP_SEED_COLUMNS = 12;
/** Alpha above this counts as "the head part reaches the crop line". */
export const CROP_PROBE_ALPHA = 128;
/** Alpha at or above this in a later plan part keeps `growRim`'s ring off the pixel. */
export const FRONT_ALPHA = 128;
/** A painting pixel whose min channel is above this is "near-white" (the faithful rim and seam guard). Defined beside the layer reader, which applies the same test to a layer's colour (`layerFigures`). */
export { CORE_ALPHA, NEAR_WHITE_MIN };
/** The seam override acts where the flat composite differs from the painting by more than this, max channel. */
export const SEAM_LIMIT = 60;
/** `--propose-plan` drops a tag with fewer run-space opaque pixels than this after ghost clean-up. */
export const PROPOSE_MIN_PX = 150;
/** The recomposite's "error pixel": max-channel difference from the painting above this. */
export const ERROR_LIMIT = 40;
/** The recomposite's "within" figure: mean-channel difference at or below this. */
export const WITHIN_LIMIT = 8;
/**
 * An error pixel is "uncovered" when no part has alpha above this there. The
 * definition is the one the reference's own demo report measured with, and it
 * reproduces that report's figure exactly (1,564 on the reference's demo
 * output; with "no part has alpha above 0" the same output reads 105).
 */
export const COVERED_ALPHA = 128;
/** `figureSilhouette`: the border ring whose median colour is the background, in rig pixels. */
export const SILHOUETTE_BORDER = 8;
/** `figureSilhouette`: a pixel is figure where it differs from that median by more than this, max channel. */
export const SILHOUETTE_LIMIT = 40;

export { DEFAULT_SEAM_RULE, SEAM_RULES, type SeamRule } from './seamrule.ts';

export { DEFAULT_GROUND, DEFAULT_PROJECT_RULE, GROUNDS, type Ground, PROJECT_RULES, type ProjectRule } from './projectrule.ts';

// ---------------------------------------------------------------------------
// inputs
// ---------------------------------------------------------------------------

export interface Geometry {
  /** The painting's size in source pixels. */
  sourceW: number;
  sourceH: number;
  /** `seethrough.resolution`: both runs' canvas side. */
  resolution: number;
  /** `seethrough.head_box`, source pixels. */
  headBox: [number, number, number, number];
  /** `assemble.rig_scale`: rig pixels per source pixel. */
  rigScale: number;
  /**
   * One run, no head crop (issue #359): `headBox` is {@link singleRunHeadBox},
   * the full run's own frame, and is not held inside the painting (on a
   * non-square painting the frame reaches past it). Absent: two runs.
   *
   * Issue #366: the run is the artist's file itself, so its frame is the file
   * centred on the `resolution` square ({@link padToSquare}) at one run pixel
   * per source pixel, and the painting must be the file's size.
   */
  single?: boolean;
  /** `seethrough.arm_split` (issue #439): separates overlapping arms on the full run into `handwear-r` and `handwear-l` in the declared order. */
  armSplit?: ArmSplit;
  /** `generation.control.skeleton` (issue #490): the pose keypoints on the `latent` canvas, read for merged arm layers (`splitMergedArmRuns`). */
  keySkeleton?: ControlSkeleton;
  /** `assemble.head_face_underfill` (issue #492): composite `full:face` under `head:face` on the head canvas to fill transparent bare-skin holes. */
  headFaceUnderfill?: boolean;
  /** `assemble.yield_refused`, default false; transfer of refused cores/rims, finishing nearby accepted projection RGB. */
  yieldRefused?: boolean | readonly string[];
  /** Plan parts whose own samples survive source re-take beneath soft front cover. */
  keepUnderOccluders?: readonly string[];
  /** `assemble.occluders` as declared (issue #1247; `AssembleInput.occluders` carries the decoded images): declared occluder entries whose `over` parts sit after their `under` parts in a proposed plan. */
  occluderDeclarations?: readonly OccluderDeclaration[];
  /** Declared part/tag name -> taken layer See-through tag for `orderPlanForOccluders` (issue #1251). */
  occluderTakenTags?: Readonly<Record<string, string>>;
  /** Occluder-split takes (issue #1251, Codex review): the proposed row for `tag` on `run` keeps the take's declared `part` name, so the proposal assembles. */
  occluderSplitParts?: ReadonlyArray<{ run: Run; part: string; tag: string }>;
}

/**
 * Issue #492: minimum share of the full run's hole-filled `face` silhouette
 * (mapped onto the head canvas) that the head run's `face` layer must cover
 * (`alpha > OPAQUE_ALPHA_ABOVE = 8`). Across the 5 public examples the ratio is
 * `0.804..0.986` and across the 6 non-hollow standees `0.816..0.974`, whereas
 * the 3 hollow standee runs sit at `0.000..0.486` — a `0.486 ↔ 0.804` gap of
 * `31.8` percentage points.
 */
export const HEAD_FACE_COVERAGE_FLOOR = 0.75;

/**
 * The tags a single run must hold, each as a layer with an opaque pixel
 * (issue #359): `face`, which places the face box, and the eye group
 * (`EYE_GROUP_TAGS` in `src/propose.ts`, held equal to this list's tail by
 * the selftest), from which the eye bones, the eye line and the blink come.
 * The head run exists because See-through cannot separate these at
 * full-figure scale; a file that already separates them needs no second run.
 */
export const SINGLE_RUN_FACE_TAGS: readonly string[] = ['face', 'eyewhite-r', 'eyewhite-l'];

/**
 * The head box of a single run (issue #359): the full run's own frame on the
 * painting, `[-left, -top, side - left, side - top]` from {@link padToSquare},
 * so the head run's map is the full run's, pixel for pixel. On a square
 * painting it is `[0, 0, w, h]`. Derived, never read from the config: a
 * single run has no crop.
 *
 * `side` is the square the file is padded to, `seethrough.resolution` (issue
 * #366); left out, it is the longer side, {@link squarePad}'s square — the two
 * agree whenever the longer side is the resolution.
 */
export function singleRunHeadBox(w: number, h: number, side: number = Math.max(w, h)): [number, number, number, number] {
  const { left, top } = padToSquare(w, h, side);
  return [-left, -top, side - left, side - top];
}

/**
 * A single run's file padded to the `resolution` square (issue #366): every
 * drawn and hidden-art layer moved by the frame's pad, the canvas the square.
 * No pixel changes; the pad holds none, so it is transparent. The same set
 * comes back when there is no pad, so a square file at the resolution is read
 * exactly as it was.
 */
export function padSingleRun(set: LayerSet, frame: Pick<Frame, 'fullPad' | 'fullPadTop'>, resolution: number): LayerSet {
  const dx = frame.fullPad;
  const dy = frame.fullPadTop;
  if (dx === 0 && dy === 0 && set.canvas.w === resolution && set.canvas.h === resolution) return set;
  const shiftLayer = (l: Layer): Layer => ({
    ...l,
    left: l.left + dx,
    top: l.top + dy,
    right: l.right + dx,
    bottom: l.bottom + dy,
    ...(l.occluderSplit === undefined
      ? {}
      : { occluderSplit: { occluder: l.occluderSplit.occluder, base: shiftLayer(l.occluderSplit.base), donor: shiftLayer(l.occluderSplit.donor), merged: l.occluderSplit.merged } }),
  });
  return {
    ...set,
    canvas: { w: resolution, h: resolution },
    layers: set.layers.map(shiftLayer),
    hidden: set.hidden.map((l) => ({ ...l, left: l.left + dx, top: l.top + dy, right: l.right + dx, bottom: l.bottom + dy })),
  };
}

/**
 * What `parts.json` records of a single run's pad (issue #366), or null when
 * there is none — two runs, or a file that is the resolution square — so that
 * every such `parts.json` keeps its bytes. Run pixel `(x, y)` is file pixel
 * `(x - left, y - top)`; the rig is the file times `scale_rig_per_source`.
 */
export function singleRunPadRecord(single: boolean, sourceW: number, sourceH: number, resolution: number, frame: Pick<Frame, 'fullPad' | 'fullPadTop'>): SingleRunPad | null {
  if (!single || (sourceW === resolution && sourceH === resolution)) return null;
  return { file_size: [sourceW, sourceH], side: resolution, left: frame.fullPad, top: frame.fullPadTop };
}

export interface AssembleInput {
  visibility?: PartVisibility;
  /** Verified whole-file base-part edits, placed after all normal raster passes. */
  editedParts?: readonly VerifiedEditedPart[];
  /** Observe allocation decisions after guarding and restoration. */
  allocationEvent?: (event: PaintingAllocationEvent) => void;
  /** Counterfactual before seeded takes, with whole-layer takes already applied. */
  regionTake?: { full: LayerSet; head: LayerSet; targets: string[] };
  /** Turn context for the exact part/carrier declarations, never an exemption flag. */
  turn?: TurnSpec;
  regions?: Record<string, RegionSpec>;
  meshes?: Record<string, MeshSpec>;
  motion?: AssemblyView['motion'];
  depth?: DepthConfig;
  /** Config-relative user sheet paths; caller supplies its actual base. */
  depthBase?: string;
  /** The painting. Legacy RGB stages ignore alpha; explicit paintingExtension requires opaque source alpha. */
  source: Raster;
  full: LayerSet;
  head: LayerSet;
  resolution: number;
  headBox: [number, number, number, number];
  rigScale: number;
  plan: PlanEntry[];
  extend: Extend[];
  /** `assemble.patches`: extra parts cut from the painting, placed per their `draw` (`placePatches`). */
  patches: Patch[];
  /** `assemble.cuts`: plan parts' pixels taken into new parts by polygon (`cutPart`), placed per their `draw`. */
  cuts: Cut[];
  motion_seams?: MotionSeamDeclaration[];
  /** Internal alternate selection: piece layer by cut output; polygon subtraction and under stay on from. */
  cutLayers?: ReadonlyMap<string, string>;
  /**
   * `cuts[i].under`'s image, decoded by the caller (the stage reads no file),
   * at the cut's index: null for a cut without `under`. Absent = every cut
   * without one. A cut that names `under` with no image here is refused
   * (`ASSEMBLE_UNDER_PRESENT`), never assembled as if it named none.
   */
  under?: ReadonlyArray<Raster | null>;
  seamRule: SeamRule;
  projectRule: ProjectRule;
  /** `config.assemble.ground` (issue #996), read by `paintingEdges` under `visible` only; absent, `plain`. */
  ground?: Ground;
  /** Verified requirements figure support on the rig grid, for busy visible restoration. */
  declaredFigure?: Mask;
  /** `config.scene` (issue #242): the painting is a scene, so the recomposite is read inside the figure ({@link sceneFigure}). Absent or false: nothing changes. */
  scene?: boolean;
  /** `config.limbs` (issue #349): the parts cut at their joints ({@link LimbCount}). Absent or empty: nothing changes. */
  limbs?: Record<string, AssemblyLimb>;
  /** Alternate sources with different layers retain the original joint cut bounds. */
  limbSourceGroups?: ReadonlyMap<string, string>;
  /** `config.bones`, read for the limbs' joints; required with `limbs`. */
  bones?: BoneEntry[];
  /** Already normalized alternate endpoints; applied after bones have been posed. */
  boneTips?: Record<string, [number, number]>;
  /** Each segment's `cap` image, decoded by the caller, keyed `<limb>/<segment index>`; a segment naming a cap with none here is refused (`ASSEMBLE_LIMB_CAP_PRESENT`). */
  caps?: ReadonlyMap<string, Raster>;
  /** One run (issue #359): `head` is `full`, `headBox` {@link singleRunHeadBox}, and {@link checkSingleRun} holds the plan to it. Absent: two runs. */
  single?: boolean;
  /** `seethrough.arm_split` (issue #439): separates overlapping arms on the full run into `handwear-r` and `handwear-l` in the declared order. */
  armSplit?: ArmSplit;
  /** `generation.control.skeleton` (issue #490): the pose keypoints on the `latent` canvas, read for merged arm layers (`splitMergedArmRuns`). */
  keySkeleton?: ControlSkeleton;
  /** `assemble.head_face_underfill` (issue #492): composite `full:face` under `head:face` on the head canvas to fill transparent bare-skin holes. */
  headFaceUnderfill?: boolean;
  /** `assemble.yield_refused`, default false; transfer of refused cores/rims, finishing nearby accepted projection RGB. */
  yieldRefused?: boolean | readonly string[];
  /** Report-only last-writer sidecar, default off. */
  stageMap?: boolean;
  /** Plan parts whose own samples survive source re-take beneath soft front cover. */
  keepUnderOccluders?: readonly string[];
  /** Original selected material must cover its enclosed holes beneath this source pair. */
  requireHiddenExtent?: readonly HiddenExtentDeclaration[];
  /** Base painting only; named final parts, explicit band and path bound (#848). */
  paintingExtension?: readonly PaintingExtension[];
  /** Painting-edge splits between plan parts before projection (#1231). */
  edgeSplits?: readonly EdgeSplit[];
  /**
   * Issue #587: rig pixels taken out of named parts once the cuts and the limbs are made, before the fringe pass and
   * every figure a part's record holds — each entry clears `part`'s pixels (alpha, colour and region) where `mask` is
   * 1 (except owned source/cap art protected by issue #637). {@link AssembleResult.excluded} counts the ones
   * above `OPAQUE_ALPHA_ABOVE` it took, in entry order (a pixel
   * an earlier entry cleared is not counted again). The set build passes {@link setExclusions}. An entry naming a part
   * this run did not make clears nothing and counts 0. Absent or empty: nothing changes. Issue #603: the part's
   * `merged_px` and, on a limb segment's part, its `cap` record are counted after it, so they add up to the PNG written
   * ({@link CapRecord} `excluded_px`).
   */
  exclude?: readonly SetExclusion[];
  /**
   * Issue #603: `"after"` (the default, the only one the stages pass) counts `merged_px` and a limb segment's `cap`
   * record after `exclude`; `"before"` leaves them as counted before it, the rule before #603, which counted pixels the
   * exclusion took out of the PNG — kept for the selftest's control that shows the counts go red under it.
   */
  exclusionCounts?: 'after' | 'before';
  /**
   * Issue #588: the parts a limb takes on which a subset set names one limb side ({@link setIslandSources}). On each
   * that holds more than one island, every limb segment part cut from it keeps the island its joints fall on and
   * loses the rest ({@link AssembleResult.islands}), once the limbs are cut and before `exclude`. Absent or empty:
   * nothing changes.
   */
  limbIslands?: readonly string[];
  /**
   * Issue #608: the share of a layer's largest island under which `limbIslands` reads an island as a speck. Absent:
   * {@link ISLAND_FLOOR_SHARE}. Kept for the selftest's mutant, which passes 0 to read every island as a candidate,
   * the rule before #608; no config field and no command reaches it.
   */
  islandFloor?: number;
  /**
   * Issue #609: the config's limbs a subset set does not carry that take one of `limbIslands` — the other leg of a
   * two-leg layer — with what the set says of their place. On a `limbIslands` part of one island, every limb segment
   * part cut from it keeps the pixels nearer its own limb's segment line than the other limb's ({@link OtherLimbs}),
   * once the limbs are cut and in place of the island rule, which needs two islands. Absent: nothing changes.
   */
  otherLimbs?: OtherLimbs;
  /** Issue #637: preserve owned source/cap art under covers after limb assignment. Base builds omit it. */
  limbUnderCover?: boolean;
  /** Issue #637: `source` is the pre-fix test mutant that skips source-transparent cap ownership; stages use target. */
  capOwnership?: 'target' | 'source';
  /** Issue #791: pairs of parts a turn moves relative to each other, whose fringe and seam colour stay untouched. */
  turnMovingPair?: ((a: string, b: string) => boolean) | null;
  /** Issue #1246: declared occluders with their decoded source-grid RGBA images. */
  occluders?: ReadonlyArray<{ declaration: OccluderDeclaration; image: Raster }>;
}

/**
 * Issue #609: the limbs of a layer a subset set names one side of, which the set does not carry, as the set build
 * hands them to {@link assemble}.
 */
export interface OtherLimbs {
  /** Issue #638's test-only pre-fix mutant; absent uses only segments taking the source. No CLI/config field. */
  line?: 'whole-limb';
  /** The config's limbs, by name, that the set does not carry and that take one of `limbIslands`. */
  limbs: Readonly<Record<string, AssemblyLimb>>;
  /**
   * Per limb, its segment bones the set does not place: neither its skeleton names it (`SKELETON_LIMB_BONES`) nor
   * its `drawn`, nor an ancestor of it. Empty: the limb stands where the set's own bones (`bones`) put it.
   */
  unposed: Readonly<Record<string, readonly string[]>>;
  /** Per limb, the rig pixels where the base build's parts of that limb hold art (alpha above `OPAQUE_ALPHA_ABOVE`) at setup. */
  baseArt: Readonly<Record<string, Mask>>;
  /** The base build's parts in draw order (`parts.json`'s order): a later one is drawn in front. */
  drawOrder: readonly string[];
  /** How the set states its pose, for the refusal's words: a `skeleton` file, `drawn` angles, or neither. */
  pose: 'skeleton' | 'drawn' | 'none';
}

/** One base part's cover over one of a subset set's limb parts (issue #587): `part` loses its pixels where `mask` is 1. */
export interface SetExclusion {
  /** The set's part (a limb segment's `part`). */
  part: string;
  /** The base part drawn in front of it that the set does not replace. */
  under: string;
  /** Rig pixels where `under` covers at setup: its PNG's alpha above `OPAQUE_ALPHA_ABOVE`, at its parts.json x, y. */
  mask: Mask;
}

/** What one {@link SetExclusion} took (issue #587): `px` pixels of `part` with alpha above `OPAQUE_ALPHA_ABOVE`, under `under`. */
export interface ExcludedCount {
  part: string;
  under: string;
  px: number;
}

/**
 * Issue #587: what a subset set's limb parts may not take from the set's painting.
 *
 * ⚖️ Invariant: for each of `segmentParts` (the set's limb segment parts, in the order given), one entry per base part
 * drawn after that part in the base's draw order (`base`, the base build's placed parts, which is parts.json's order)
 * whose name is not in `replaced` (the set's covered parts and its hides) and which covers at least one rig pixel: the
 * pixels where that base part's PNG has alpha above `OPAQUE_ALPHA_ABOVE` (the `op=` count's threshold), placed at its
 * parts.json x, y. The set's attachment is drawn in the base slot's place, so a base part drawn after that slot is
 * drawn over the set's art as well, and what the set's painting shows there is that base part, which the base already
 * draws. The set's painting is on the base's canvas (`ASSEMBLE_ALT_CANVAS_SIZE`) at the base's rig_scale, so a rig
 * pixel is the same pixel in both; a skeleton set is held to the base's torso within the registration bar
 * (`ASSEMBLE_ALT_SKELETON_REGISTERED`) and is not moved. A part with no base part in front of it gets no entry.
 */
export function setExclusions(base: readonly PlacedPart[], W: number, H: number, segmentParts: readonly string[], replaced: ReadonlySet<string>): SetExclusion[] {
  const out: SetExclusion[] = [];
  for (const part of segmentParts) {
    const at = base.findIndex((q) => q.record.name === part);
    if (at < 0) continue;
    for (const { record, image } of base.slice(at + 1)) {
      if (replaced.has(record.name)) continue;
      const mask = newMask(W, H);
      let any = false;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const rx = record.x + x;
          const ry = record.y + y;
          if (rx < 0 || ry < 0 || rx >= W || ry >= H || image.data[(y * image.width + x) * 4 + 3] <= OPAQUE_ALPHA_ABOVE) continue;
          mask.data[ry * W + rx] = 1;
          any = true;
        }
      }
      if (any) out.push({ part, under: record.name, mask });
    }
  }
  return out;
}

/**
 * What one limb segment part kept of a layer that holds more than one island (issue #588): the layer's island count,
 * the joints the kept island lies under, and the part's pixels (alpha above `OPAQUE_ALPHA_ABOVE`) on it and on the
 * islands dropped. Issue #608: `islands` counts the candidates (islands at or above the floor, {@link readIslands});
 * `specks` the islands under it, each of which goes with the candidate nearest it, and `dust` those of them equally
 * near two, which go with none; a joint on no island that was assigned to the nearest within its cap's radius carries
 * `off`, its distance and that radius; `droppedIslands` counts the islands (candidates, and dust specks) the part lost a
 * pixel above `OPAQUE_ALPHA_ABOVE` from.
 */
export interface IslandCount {
  part: string;
  /** The part the limb took (the segment's `from`). */
  of: string;
  islands: number;
  specks: number;
  dust: number;
  /** The floor in pixels: `ISLAND_FLOOR_SHARE` of the largest island's area. */
  floor: number;
  joints: Array<{ bone: string; at: [number, number]; off?: { distance: number; margin: number } }>;
  kept: number;
  dropped: number;
  droppedIslands: number;
}

/**
 * Issue #588: the parts a subset set's limbs take on which the set names one limb side — every `from` of `setLimbs`
 * (in their order, each once) that more of `limbs` (the config's) take than of `setLimbs`. In the base build every
 * limb that takes a part shares its pixels by the nearest polyline, so each limb gets its own side; a set that carries
 * fewer of them puts every pixel of the part on the limbs it carries, both legs of a two-leg layer on one leg.
 */
export function setIslandSources(limbs: Readonly<Record<string, AssemblyLimb>>, setLimbs: Readonly<Record<string, AssemblyLimb>>): string[] {
  const takes = (all: Readonly<Record<string, AssemblyLimb>>, src: string): number => Object.values(all).filter((l) => l.segments.some((sg) => sg.from === src)).length;
  const froms = [...new Set(Object.values(setLimbs).flatMap((l) => l.segments.map((sg) => sg.from)))];
  return froms.filter((src) => takes(limbs, src) > takes(setLimbs, src));
}

/** The rig pixels whose square holds the point `[x, y]` (a pixel's centre is at `x + 0.5`): one, two on an edge, four on a corner. */
function pixelsAt(at: readonly [number, number], W: number, H: number): number[] {
  const along = (v: number, n: number): number[] => (Number.isInteger(v) ? [v - 1, v] : [Math.floor(v)]).filter((i) => i >= 0 && i < n);
  const out: number[] = [];
  for (const y of along(at[1], H)) for (const x of along(at[0], W)) out.push(y * W + x);
  return out;
}

/**
 * Issue #608: the share of a layer's largest island under which an island is a speck, not a candidate for a limb to
 * keep — the ghost clean-up's own share (`GHOST_MIN_FRACTION`, the card's "under 1 %"), over the same islands (8-connected,
 * alpha above `OPAQUE_ALPHA_ABOVE`). A share rather than a pixel count because the islands are read in rig pixels,
 * whose size is the config's `rig_scale`, while the clean-up's `GHOST_MIN_AREA` is a count of run pixels.
 */
export const ISLAND_FLOOR_SHARE = GHOST_MIN_FRACTION;

/** How {@link readIslands} sorted a layer's islands. */
export interface IslandReading {
  /** The candidates' labels, numbered as the LINT and the refusals number them: by area, largest first, then top row, then left column. */
  candidates: number[];
  /** The specks' labels, in the same order. */
  specks: number[];
  /** Per label: the candidate it goes with — itself for a candidate, the nearest candidate for a speck, 0 for a speck equally near two (dust) and for the background. */
  owner: Int32Array;
  /** `share` of the largest island's area, in pixels. */
  floor: number;
}

/**
 * Issue #608: a layer's islands sorted into candidates and specks.
 *
 * ⚖️ Invariant: an island is a candidate when its area is at least `share` times the largest island's — the
 * inequality `cleanGhosts` keeps a component by — and a speck otherwise. A speck goes with the candidate nearest it:
 * the one holding the pixel whose centre is nearest a centre of the speck's (squared distances, which are integers);
 * equally near two, it goes with none. A speck beside a leg is the leg's whichever side of it the joints are, and one
 * nearer the other leg is the other leg's; none is a candidate a joint could choose. `share` is
 * {@link ISLAND_FLOOR_SHARE} but in the selftest's mutant, which reads the floor off (0) to show what it decides.
 */
export function readIslands(cc: Components, W: number, H: number, share: number): IslandReading {
  const order = cc.stats.slice(1).sort((a, c) => c.area - a.area || a.top - c.top || a.left - c.left);
  const big = order.length === 0 ? 0 : order[0].area;
  const floor = share * big;
  const candidates = order.filter((st) => st.area >= floor).map((st) => st.label);
  const specks = order.filter((st) => st.area < floor).map((st) => st.label);
  const owner = new Int32Array(cc.count);
  for (const l of candidates) owner[l] = l;
  if (specks.length > 0) {
    // The nearest pixel of a set to a point outside it is on the set's edge (a step toward the point from any other
    // pixel of it lands on one of its pixels, nearer), so only the candidates' edge pixels are read.
    const isSpeck = new Uint8Array(cc.count);
    for (const l of specks) isSpeck[l] = 1;
    const edge: Array<[number, number, number]> = [];
    const speckPx = new Map<number, Array<[number, number]>>(specks.map((l) => [l, []]));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const l = cc.labels[y * W + x];
        if (l === 0) continue;
        if (isSpeck[l] === 1) {
          speckPx.get(l)?.push([x, y]);
          continue;
        }
        const inside = (u: number, v: number): boolean => u >= 0 && v >= 0 && u < W && v < H && cc.labels[v * W + u] === l;
        if (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) edge.push([x, y, l]);
      }
    }
    for (const s of specks) {
      let best = Infinity;
      let to = 0;
      for (const [ex, ey, l] of edge) {
        for (const [sx, sy] of speckPx.get(s) ?? []) {
          const d = (ex - sx) ** 2 + (ey - sy) ** 2;
          if (d < best) {
            best = d;
            to = l;
          } else if (d === best && l !== to) {
            to = 0;
          }
        }
      }
      owner[s] = to;
    }
  }
  return { candidates, specks, owner, floor };
}

/** The squared distance from the point `at` to the nearest pixel centre of island `label` (Infinity for none). */
function squaredDistanceTo(cc: Components, W: number, label: number, at: readonly [number, number]): number {
  const st = cc.stats[label];
  let best = Infinity;
  for (let y = st.top; y < st.top + st.height; y++) {
    for (let x = st.left; x < st.left + st.width; x++) {
      if (cc.labels[y * W + x] !== label) continue;
      const d = (x + 0.5 - at[0]) ** 2 + (y + 0.5 - at[1]) ** 2;
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * Issue #588: on each of `sources` that holds more than one island, keep in every limb segment part cut from it the
 * island its joints fall on, and clear the rest (alpha, colour and region).
 *
 * ⚖️ Invariant: an island is an 8-connected component of the part's pixels with alpha above `OPAQUE_ALPHA_ABOVE` —
 * the ghost clean-up's own rule (`cleanGhosts`); a pixel at or below it is on no island and is kept. Issue #608: an
 * island under `floorShare` of the largest is a speck, which goes with its nearest candidate ({@link readIslands}); the
 * rule runs on a source of two candidates or more, so a speck never makes a layer of one leg a layer of two. A
 * segment's joints are its bone's origin and, when a segment follows it, the next segment's bone's origin (a bone's
 * tip is no joint: the limb ends there), placed by `bones` — the set's bones, posed or placed as its cut. A joint is
 * on the island of a pixel whose square holds the point (a speck's pixel puts it on that speck's candidate); with
 * 8-connectivity the pixels that share a point are one island, so a joint is on one island or on none. A joint on
 * none goes to the candidate whose nearest pixel centre lies within the radius of the cap cut at that joint (the
 * lower segment's `cap.radius`, its disc's own reach, the inequality `inDisc` reads) when exactly one does; with none
 * within it, two within it, or no cap at the joint (a limb's first joint carries none), `ASSEMBLE_ALT_LIMB_ISLAND`
 * names the joint, the distances and the radius. A segment whose joints fall on two islands names no island to keep
 * either, and is refused rather than guessed. A source with one candidate is left as cut and counted nowhere, so a
 * set whose layer holds its one leg writes what it wrote before. A pixel the limbs wrote where the source is
 * transparent (a `cap_shape: "ball"` lower half from the cap image) is on no island and kept.
 */
/** Layer variants share the original source's segment line for ownership, without changing its pixel source. */
function logicalSourceLimb(limb: AssemblyLimb, source: string, groups: ReadonlyMap<string, string>): AssemblyLimb {
  if (!groups.has(source)) return limb;
  const original = groups.get(source);
  return { ...limb, segments: limb.segments.map(s => (groups.get(s.from) ?? s.from) === original ? { ...s, from: source } : s) };
}

function keepJointIslands(
  sources: readonly string[],
  limbs: Readonly<Record<string, AssemblyLimb>>,
  bones: readonly BoneEntry[],
  parts: readonly LimbPart[],
  pieces: readonly Built[],
  sourceOf: (name: string) => Built | null,
  W: number,
  H: number,
  floorShare: number,
  others?: OtherLimbs,
  tips?: Record<string, [number, number]>,
  sourceGroups: ReadonlyMap<string, string> = new Map(),
): { counts: IslandCount[]; splits: SplitCount[]; problems: Problem[] } {
  const counts: IslandCount[] = [];
  const splits: SplitCount[] = [];
  const problems: Problem[] = [];
  const places = bonePlaces(bones, tips);
  for (const src of sources) {
    const b = sourceOf(src);
    if (b === null) continue;
    const m = newMask(W, H);
    for (let p = 0; p < W * H; p++) m.data[p] = b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE ? 1 : 0;
    const cc = connectedComponents(m, 8);
    const reading = readIslands(cc, W, H, floorShare);
    const n = reading.candidates.length;
    if (n < 2) {
      // Issue #609: one island may hold both limbs, overlapping; the island rule cannot part them, the segment lines can.
      if (n === 1 && others !== undefined) splitOneIsland(src, b, limbs, places, parts, pieces, others, W, H, splits, problems, sourceGroups);
      continue;
    }
    const numberOf = new Map(reading.candidates.map((l, i) => [l, i + 1]));
    const islandText = (label: number): string => {
      const st = cc.stats[label];
      return `island ${numberOf.get(label)} (${st.area} px at ${st.left},${st.top} ${st.width}x${st.height})`;
    };
    const speckText =
      reading.specks.length === 0
        ? ''
        : `, and ${reading.specks.length} speck${reading.specks.length === 1 ? '' : 's'} under ${pyRound(floorShare * 100, 3)} % of the largest (${pyRound(reading.floor, 3)} px), each with the island nearest it`;
    const all = reading.candidates.map((l) => islandText(l)).join(', ');
    const dust = reading.specks.filter((l) => reading.owner[l] === 0).length;
    parts.forEach((q, i) => {
      if (q.of !== src) return;
      const segs = limbs[q.limb].segments;
      const object = `config.limbs.${q.limb}.segments[${q.segment}] (part "${q.part}")`;
      const jointSegs = [q.segment, ...(q.segment + 1 < segs.length ? [q.segment + 1] : [])];
      const head = `takes "${src}", which holds ${n} islands (8-connected, alpha above ${OPAQUE_ALPHA_ABOVE}): ${all}${speckText}; the set names one of the limbs that take "${src}", so the segment keeps the island its joints fall on`;
      const joints: Array<{ bone: string; at: [number, number]; label: number; off?: { distance: number; margin: number } }> = [];
      for (const k of jointSegs) {
        const bone = segs[k].bone;
        const at = (places.get(bone) as BonePlace).at;
        const rounded: [number, number] = [pyRound(at[0], 3), pyRound(at[1], 3)];
        const where = `"${bone}"'s origin at [${rounded.join(', ')}]`;
        const on = [...new Set(pixelsAt(at, W, H).map((p) => reading.owner[cc.labels[p]]).filter((l) => l > 0))];
        if (on.length > 0) {
          joints.push({ bone, at: rounded, label: on[0] });
          continue;
        }
        // Issue #608: a joint on no island goes to the one candidate within its cap's radius.
        const cap = k === 0 ? undefined : parts.find((r) => r.limb === q.limb && r.segment === k)?.record.cap;
        const d2 = reading.candidates.map((l) => ({ l, d2: squaredDistanceTo(cc, W, l, at) }));
        const figures = d2.map((e) => `island ${numberOf.get(e.l)} at ${pyRound(Math.sqrt(e.d2), 3)} px`).join(', ');
        const stem = `${head}, and its joint ${where} is on none of them — no pixel touching the point has alpha above ${OPAQUE_ALPHA_ABOVE}; the nearest pixel centre of each: ${figures}`;
        const fix = 'a bone origin on its limb\'s art is required (move the bone onto the joint), or a layer that holds this limb alone';
        if (cap === undefined) {
          problems.push({ code: 'ASSEMBLE_ALT_LIMB_ISLAND', object, detail: `${stem}; no cap is cut at this joint (a limb's first joint carries none), so no radius says which island is near enough to be the limb's; ${fix}` });
          return;
        }
        const within = d2.filter((e) => e.d2 <= cap.radius * cap.radius);
        if (within.length !== 1) {
          problems.push({
            code: 'ASSEMBLE_ALT_LIMB_ISLAND',
            object,
            detail: `${stem}; ${within.length === 0 ? 'none lies' : `${within.length} lie`} within the radius of the cap cut at it, ${pyRound(cap.radius, 3)} px, and exactly one is required to take a joint off the art; ${fix}`,
          });
          return;
        }
        joints.push({ bone, at: rounded, label: within[0].l, off: { distance: pyRound(Math.sqrt(within[0].d2), 3), margin: pyRound(cap.radius, 3) } });
      }
      const on = [...new Set(joints.map((j) => j.label))];
      if (on.length > 1) {
        problems.push({
          code: 'ASSEMBLE_ALT_LIMB_ISLAND',
          object,
          detail: `${head}, and they fall on ${on.length}: ${joints.map((j) => `"${j.bone}"'s origin at [${j.at.join(', ')}] ${j.off === undefined ? 'on' : `${j.off.distance} px off, within its cap's radius ${j.off.margin} of`} ${islandText(j.label)}`).join(', ')}; every joint of a segment on one island is required — one stroke of art from joint to joint, or a layer that holds this limb alone`,
        });
        return;
      }
      const keep = on[0];
      const piece = pieces[i];
      let kept = 0;
      let dropped = 0;
      const lost = new Set<number>();
      for (let p = 0; p < W * H; p++) {
        const a = piece.r.data[p * 4 + 3];
        const l = cc.labels[p];
        if (a === 0 || l === 0) continue;
        const o = reading.owner[l];
        if (o === keep) {
          if (a > OPAQUE_ALPHA_ABOVE) kept++;
          continue;
        }
        if (a > OPAQUE_ALPHA_ABOVE) {
          dropped++;
          // A dust speck is an island of its own; any other pixel counts as its candidate's.
          lost.add(o === 0 ? -l : o);
        }
        piece.r.data.fill(0, p * 4, p * 4 + 4);
        if (piece.region !== null) piece.region.data[p] = 0;
      }
      counts.push({
        part: q.part,
        of: src,
        islands: n,
        specks: reading.specks.length,
        dust,
        floor: pyRound(reading.floor, 3),
        joints: joints.map((j) => ({ bone: j.bone, at: j.at, ...(j.off === undefined ? {} : { off: j.off }) })),
        kept,
        dropped,
        droppedIslands: lost.size,
      });
    });
  }
  return { counts, splits, problems };
}

/**
 * Issue #609: the overlap band's width — a pixel whose centre's distances to the two limbs' segment lines differ by at
 * most this is equally near both, and goes to the limb drawn in front. Half a pixel: the reach by which `src/limbs.ts`
 * reads a pixel centre as on a line (`limbWidth`: the pixels "whose centre lies within half a pixel of the joint
 * line"), here read on the line of points equally near both.
 */
export const OVERLAP_BAND_PX = 0.5;

/**
 * Issue #609: the share of the overlap at which the two limbs' segment lines run closer than the limb's half-width
 * over most of it — more than half, the plain majority. A straight crossing at angle θ reads cos θ / 2 of its overlap
 * there ({@link skeletonsTooClose}), under half at any angle; only lines that run alongside each other reach it.
 */
export const OVERLAP_TOO_CLOSE_SHARE = 0.5;

/** What one limb segment part kept of a layer of one island that also holds another limb (issue #609). */
export interface SplitCount {
  part: string;
  /** The part the limb took (the segment's `from`). */
  of: string;
  /** The part's own limb. */
  limb: string;
  /** The part's pixels (alpha above `OPAQUE_ALPHA_ABOVE`) kept, and those given to each other limb, in `config.limbs` order. */
  kept: number;
  given: Array<{ limb: string; px: number }>;
  /** Of `kept` and `given`, the pixels in the overlap band ({@link OVERLAP_BAND_PX}), which went to the limb drawn in front: those kept, those given. */
  bandKept: number;
  bandGiven: number;
}

/** A point and its distance to a set of line pieces. */
type LinePt = readonly [number, number];

/** The distance from `p` along the unit normal `n` to the piece `c`–`d` (|t| with `p + t n` on it), or Infinity when the normal line misses it. */
function normalGap(p: LinePt, n: LinePt, c: LinePt, d: LinePt): number {
  const ex = d[0] - c[0];
  const ey = d[1] - c[1];
  const cx = c[0] - p[0];
  const cy = c[1] - p[1];
  const det = ex * n[1] - n[0] * ey;
  const len = Math.sqrt(ex * ex + ey * ey);
  if (Math.abs(det) <= 1e-9 * len) {
    // The piece is parallel to the normal: it meets the normal line only when it lies on it.
    if (Math.abs(cx * n[1] - cy * n[0]) > 1e-9) return Infinity;
    const tc = cx * n[0] + cy * n[1];
    const td = (d[0] - p[0]) * n[0] + (d[1] - p[1]) * n[1];
    return tc * td <= 0 ? 0 : Math.min(Math.abs(tc), Math.abs(td));
  }
  const t = (ex * cy - ey * cx) / det;
  const v = (n[0] * cy - n[1] * cx) / det;
  return v < 0 || v > 1 ? Infinity : Math.abs(t);
}

/**
 * Issue #609: whether two limbs' segment lines run closer than `half` (the own limb's half-width) over most of where
 * their art can overlap. The own line is read every 1 px along each of its pieces, from the piece's start; a reading
 * is in the overlap when the other line passes within `2 * half` of it (two limbs of that half-width can meet there),
 * and close when the other line crosses the own limb's normal there within `half` — the gap measured across the
 * limb, as its width is. A crossing at angle θ is close over cos θ / 2 of its overlap; two lines alongside each other
 * less than `half` apart, over all of it.
 */
function skeletonsTooClose(own: readonly LinePt[], other: readonly LinePt[], half: number): { overlap: number; close: number } {
  let overlap = 0;
  let close = 0;
  for (let i = 0; i + 1 < own.length; i++) {
    const a = own[i];
    const b = own[i + 1];
    const len = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
    if (len === 0) continue;
    const u: LinePt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const n: LinePt = [-u[1], u[0]];
    for (let k = 0; k <= Math.floor(len); k++) {
      const s: LinePt = [a[0] + k * u[0], a[1] + k * u[1]];
      if (Math.sqrt(polylineDist2(other as Array<[number, number]>, s[0], s[1])) >= 2 * half) continue;
      overlap++;
      let gap = Infinity;
      for (let j = 0; j + 1 < other.length; j++) gap = Math.min(gap, normalGap(s, n, other[j], other[j + 1]));
      if (other.length === 1) gap = Math.sqrt((other[0][0] - s[0]) ** 2 + (other[0][1] - s[1]) ** 2);
      if (gap < half) close++;
    }
  }
  return { overlap, close };
}

/**
 * Issue #609: on a layer of one island that the set's limbs take and `others`' limbs take too, give each pixel of the
 * set's limb parts to the limb whose segment line is nearest it, in the set's pose, and keep the set's.
 *
 * ⚖️ Invariant: a limb's segment line is the polyline of its segments taking this source ({@link limbPolyline}:
 * those segments' bone origins, then the last bone's end or the next segment's joint) at `places`, the set's own
 * bones — the set's limb where the set cut it, the other limb where the set
 * placed it (its skeleton's keypoints). A pixel of a part (alpha above 0, where the layer has art) is nearer the
 * other limb when its centre's distance to that limb's line is less than its distance to its own limb's by more than
 * {@link OVERLAP_BAND_PX}; within it, in the overlap band, it goes to the limb whose part there (the part of the
 * segment nearest it) is drawn later in the base's draw order. A pixel given away is cleared (alpha, colour and
 * region). An other limb the set does not place is never put at the base's place: when the layer has art where the
 * base build draws that limb, the layer holds it and the set is refused by name (`ASSEMBLE_ALT_LIMB_POSE`); when it
 * has none, nothing says the layer holds it, and it takes no pixel. Two limbs whose lines run closer than the limb's
 * half-width (the least `cap.radius` of its joints) over more than {@link OVERLAP_TOO_CLOSE_SHARE} of their overlap
 * ({@link skeletonsTooClose}) have no line between them to split by, and are refused by name
 * (`ASSEMBLE_ALT_LIMB_OVERLAP`) rather than cut down the middle.
 */
function splitOneIsland(
  src: string,
  source: Built,
  limbs: Readonly<Record<string, AssemblyLimb>>,
  places: ReadonlyMap<string, BonePlace>,
  parts: readonly LimbPart[],
  pieces: readonly Built[],
  others: OtherLimbs,
  W: number,
  H: number,
  splits: SplitCount[],
  problems: Problem[],
  sourceGroups: ReadonlyMap<string, string> = new Map(),
): void {
  const mine = parts.map((q, i) => ({ q, i })).filter(({ q }) => q.of === src);
  if (mine.length === 0) return;
  const ownNames = [...new Set(mine.map(({ q }) => q.limb))];
  const otherNames = Object.keys(others.limbs).filter((l) => others.limbs[l].segments.some((sg) => sg.from === src));
  if (otherNames.length === 0) return;
  const owners = ownNames.map((l) => `config.limbs.${l}`).join(' and ');
  const problemsBefore = problems.length;
  let refused = false;
  const posed: string[] = [];
  for (const l of otherNames) {
    const unposed = others.unposed[l] ?? [];
    if (unposed.length === 0) {
      posed.push(l);
      continue;
    }
    const art = others.baseArt[l];
    let on = 0;
    for (let p = 0; p < W * H; p++) if (source.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE && art !== undefined && art.data[p] === 1) on++;
    if (on === 0) continue;
    const baseParts = others.limbs[l].segments.map((sg) => `"${sg.part}"`).join(', ');
    const stated =
      others.pose === 'skeleton'
        ? `its skeleton places none of ${unposed.map((b) => `"${b}"`).join(', ')} (the body-18 table names only the arm and leg bones), nor an ancestor of one`
        : others.pose === 'drawn'
          ? `its drawn names none of ${unposed.map((b) => `"${b}"`).join(', ')}, nor an ancestor of one`
          : `it gives neither skeleton nor drawn, so none of ${unposed.map((b) => `"${b}"`).join(', ')} is placed`;
    problems.push({
      code: 'ASSEMBLE_ALT_LIMB_POSE',
      object: `part "${src}" (${owners}, and config.limbs.${l})`,
      detail: `holds one island (8-connected, alpha above ${OPAQUE_ALPHA_ABOVE}), and ${on} of its px lie where the base build draws ${l} (${baseParts}) at setup, so the layer holds both ${ownNames.join(', ')} and ${l}; the set carries ${ownNames.join(', ')} alone, so each pixel goes to the limb whose segment line is nearest it in the set's pose, and the set does not pose ${l}: ${stated}; its place in the set is never taken from the base's — drawn would need ${unposed.map((b) => `"${b}"`).join(', ')}, which a subset set may not state for a bone it does not cover (CONFIG_SET_COVERS_BONE), so a skeleton file whose keypoints place ${l} is required, or a set that carries ${l}'s parts too, or a layer that holds ${ownNames.join(', ')} alone`,
    });
    refused = true;
  }
  if (refused || posed.length === 0) return;
  // Issue #638: a separate footwear layer belongs to the ankle-to-toe segments, not to a nearby thigh or shin.
  // The same source selection applies to every segment, without reading a part name or a layer tag.
  const taking = (l: string, all: Readonly<Record<string, AssemblyLimb>>): AssemblyLimb => others.line === 'whole-limb'
    ? all[l]
    : { ...all[l], segments: logicalSourceLimb(all[l], src, sourceGroups).segments.filter((sg) => sg.from === src) };
  const polyOf = (l: string, all: Readonly<Record<string, AssemblyLimb>>): Array<[number, number]> =>
    others.line === 'whole-limb' ? limbPolyline(all[l], places) : sourceLimbTarget(logicalSourceLimb(all[l], src, sourceGroups), src, places).line;
  for (const [l, all] of [...ownNames.map((l) => [l, limbs] as const), ...posed.map((l) => [l, others.limbs] as const)]) {
    const selected = taking(l, all);
    const line = polyOf(l, all);
    if (line.length <= selected.segments.length) {
      const bone = selected.segments[selected.segments.length - 1].bone;
      problems.push({
        code: 'ASSEMBLE_ALT_LIMB_POSE',
        object: `config.limbs.${l} (part "${src}", bone "${bone}")`,
        detail: `takes this shared one-island source on a segment with no end: "${bone}" has no tip, so its origin alone cannot place the segment line; an explicit bone tip in the set's pose is required to assign the pixels, never another layer's segment line`,
      });
    }
  }
  if (problems.length > problemsBefore) return;
  // The too-close refusal, per own limb and other limb, on the own limb's half-width.
  for (const own of ownNames) {
    const radii = parts.filter((q) => q.limb === own && q.record.cap !== undefined).map((q) => (q.record.cap as CapRecord).radius);
    for (const l of posed) {
      if (radii.length === 0) {
        problems.push({
          code: 'ASSEMBLE_ALT_LIMB_OVERLAP',
          object: `config.limbs.${own} (part "${src}", and config.limbs.${l})`,
          detail: `takes "${src}", which holds ${own} and ${l} in one island; no joint of ${own} carries a cap, so no half-width is measured to tell whether the two segment lines run apart; a limb of two segments or more is required`,
        });
        continue;
      }
      const half = Math.min(...radii);
      const t = skeletonsTooClose(polyOf(own, limbs), polyOf(l, others.limbs), half);
      if (t.overlap > 0 && t.close > OVERLAP_TOO_CLOSE_SHARE * t.overlap) {
        problems.push({
          code: 'ASSEMBLE_ALT_LIMB_OVERLAP',
          object: `config.limbs.${own} (part "${src}", and config.limbs.${l})`,
          detail: `takes "${src}", which holds ${own} and ${l} in one island, and in the set's pose ${l}'s segment line runs within ${pyRound(half, 3)} px (${own}'s half-width, the least cap radius of its joints) of ${own}'s, across ${own}, at ${t.close} of the ${t.overlap} readings 1 px apart along ${own}'s line where ${l}'s passes within ${pyRound(2 * half, 3)} px (${pyRound(t.close / t.overlap, 3)}; more than ${OVERLAP_TOO_CLOSE_SHARE} is most); the two limbs lie over each other there, so no line between them says whose a pixel is — a layer that holds ${own} alone, or a set that carries ${l}'s parts too, is required`,
        });
      }
    }
  }
  if (problems.length > problemsBefore) return;
  const drawAt = new Map(others.drawOrder.map((name, i) => [name, i]));
  // Each other limb's pieces, and the part each piece's segment is.
  const otherLines = posed.map((l) => ({ l, line: polyOf(l, others.limbs), segs: taking(l, others.limbs).segments }));
  for (const { q, i } of mine) {
    const piece = pieces[i];
    const ownLine = polyOf(q.limb, limbs);
    const ownAt = drawAt.get(q.part) ?? -1;
    let kept = 0;
    let bandKept = 0;
    let bandGiven = 0;
    const given = new Map<string, number>(posed.map((l) => [l, 0]));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        const a = piece.r.data[p * 4 + 3];
        if (a === 0) continue;
        if (source.r.data[p * 4 + 3] === 0) {
          if (a > OPAQUE_ALPHA_ABOVE) kept++;
          continue;
        }
        const dOwn = Math.sqrt(polylineDist2(ownLine, x + 0.5, y + 0.5));
        let best: { l: string; d: number; part: string } | null = null;
        for (const o of otherLines) {
          // The nearest piece of the other limb's line, and so its segment's part.
          let dk = Infinity;
          let seg = 0;
          for (let k = 0; k + 1 < o.line.length; k++) {
            const d = polylineDist2([o.line[k], o.line[k + 1]], x + 0.5, y + 0.5);
            if (d < dk) {
              dk = d;
              seg = k;
            }
          }
          if (o.line.length === 1) dk = polylineDist2(o.line, x + 0.5, y + 0.5);
          const d = Math.sqrt(dk);
          if (best === null || d < best.d) best = { l: o.l, d, part: o.segs[Math.min(seg, o.segs.length - 1)].part };
        }
        const nearest = best as { l: string; d: number; part: string };
        const inBand = Math.abs(nearest.d - dOwn) <= OVERLAP_BAND_PX;
        const give = inBand ? (drawAt.get(nearest.part) ?? -1) > ownAt : nearest.d < dOwn;
        if (!give) {
          if (a > OPAQUE_ALPHA_ABOVE) {
            kept++;
            if (inBand) bandKept++;
          }
          continue;
        }
        if (a > OPAQUE_ALPHA_ABOVE) {
          given.set(nearest.l, (given.get(nearest.l) ?? 0) + 1);
          if (inBand) bandGiven++;
        }
        piece.r.data.fill(0, p * 4, p * 4 + 4);
        if (piece.region !== null) piece.region.data[p] = 0;
      }
    }
    splits.push({ part: q.part, of: src, limb: q.limb, kept, given: posed.map((l) => ({ limb: l, px: given.get(l) ?? 0 })), bandKept, bandGiven });
  }
}

/**
 * Assign only live, source-transparent cap pixels after the existing source-art
 * assignment. Both the nearest-line and island doors leave such pixels without
 * a source verdict. Cap origin is provenance, never proof of ownership.
 */
function assignCapOwnership(
  sources: readonly string[], limbs: Readonly<Record<string, AssemblyLimb>>, bones: readonly BoneEntry[],
  parts: readonly LimbPart[], pieces: readonly Built[], sourceOf: (name: string) => Built | null,
  capFrom: ReadonlyArray<CapFrom | null>, W: number, H: number, others?: OtherLimbs, tips?: Record<string, [number, number]>,
  sourceGroups: ReadonlyMap<string, string> = new Map(),
): { counts: SplitCount[]; problems: Problem[] } {
  const counts: SplitCount[] = [], problems: Problem[] = [];
  if (others === undefined) return { counts, problems };
  const places = bonePlaces(bones, tips);
  const drawAt = new Map(others.drawOrder.map((name, i) => [name, i]));
  parts.forEach((q, i) => {
    const from = capFrom[i], source = sourceOf(q.of), piece = pieces[i];
    if (from === null || source === null || !sources.includes(q.of)) return;
    const otherNames = Object.keys(others.limbs).filter((l) => others.limbs[l].segments.some((sg) => sg.from === q.of));
    if (otherNames.length === 0) return;
    const [bx, by, bw, bh] = from.box;
    const candidates: number[] = [];
    for (let y = Math.max(0, by); y < Math.min(H, by + bh); y++) for (let x = Math.max(0, bx); x < Math.min(W, bx + bw); x++) {
      const p = y * W + x;
      if (from.codes[(y - by) * bw + x - bx] !== 0 && piece.r.data[p * 4 + 3] > 0 && source.r.data[p * 4 + 3] === 0) candidates.push(p);
    }
    if (candidates.length === 0) return;
    const before = problems.length;
    const posed: string[] = [];
    for (const l of otherNames) {
      const unposed = others.unposed[l] ?? [];
      if (unposed.length === 0) { posed.push(l); continue; }
      // Same evidence boundary as #609: without a posed other limb, overlap
      // with its base art requires a pose. No overlap retains the compatible
      // path; the missing limb is never silently placed at its base bones.
      const on = candidates.filter((p) => piece.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE && others.baseArt[l]?.data[p] === 1).length;
      if (on > 0) problems.push({ code: 'ASSEMBLE_ALT_LIMB_POSE', object: `part "${q.part}" (config.limbs.${q.limb}, source-transparent cap, and config.limbs.${l})`,
        detail: `holds ${on} cap pixels where the base draws ${l}, but the set does not pose ${unposed.map((b) => `"${b}"`).join(', ')}; a supplied pose for the other limb is required to assign the cap by its target source segments, never its base place` });
    }
    if (problems.length > before || posed.length === 0) return;
    const own = sourceLimbTarget(logicalSourceLimb(limbs[q.limb], q.of, sourceGroups), q.of, places);
    const other = posed.map((l) => ({ l, target: sourceLimbTarget(logicalSourceLimb(others.limbs[l], q.of, sourceGroups), q.of, places) }));
    for (const { l, target } of [{ l: q.limb, target: own }, ...other]) {
      if (target.missingEndBone !== null) problems.push({ code: 'ASSEMBLE_ALT_LIMB_POSE', object: `config.limbs.${l} (part "${q.part}", source-transparent cap, bone "${target.missingEndBone}")`,
        detail: `takes "${q.of}" on a segment with no supplied end; an explicit bone tip or the following segment's joint in the set's pose is required to assign its cap, never an invented endpoint` });
    }
    if (problems.length > before) return;
    let kept = 0, bandKept = 0, bandGiven = 0;
    const given = new Map(posed.map((l) => [l, 0]));
    for (const p of candidates) {
      const x = p % W + 0.5, y = Math.floor(p / W) + 0.5;
      const dOwn = Math.sqrt(polylineDist2(own.line, x, y));
      let best: { l: string; distance: number; part: string } | null = null;
      for (const o of other) {
        const near = nearestTargetPart(o.target, x, y);
        if (best === null || near.distance < best.distance) best = { l: o.l, ...near };
      }
      if (best === null) continue;
      const inBand = Math.abs(best.distance - dOwn) <= OVERLAP_BAND_PX;
      const give = inBand ? (drawAt.get(best.part) ?? -1) > (drawAt.get(q.part) ?? -1) : best.distance < dOwn;
      const opaque = piece.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE;
      if (!give) {
        if (opaque) { kept++; if (inBand) bandKept++; }
      } else {
        if (opaque) { given.set(best.l, (given.get(best.l) ?? 0) + 1); if (inBand) bandGiven++; }
        piece.r.data.fill(0, p * 4, p * 4 + 4);
        if (piece.region !== null) piece.region.data[p] = 0;
      }
    }
    counts.push({ part: q.part, of: q.of, limb: q.limb, kept, given: posed.map((l) => ({ limb: l, px: given.get(l) ?? 0 })), bandKept, bandGiven });
  });
  return { counts, problems };
}

/** Only actual cap reassignments are reported; source-art split counts remain their own stage's. */
export function capOwnershipLines(set: string, counts: readonly SplitCount[]): string[] {
  return counts.filter((c) => c.given.some((g) => g.px > 0)).map((c) =>
    `  LINT set "${set}" ${c.part}: source-transparent cap assigned by target source segments at the set's bones: kept ${c.kept} px, ${c.given.map((g) => `gave ${g.px} px to ${g.limb}`).join(', ')}; overlap band ${OVERLAP_BAND_PX} px, ${c.bandKept} kept and ${c.bandGiven} given by draw order`);
}

/**
 * One `LINT` line per {@link SplitCount} (issue #609), in `config.limbs` order: the part's pixels kept and given to each
 * other limb, each with its share of the part's pixels before the split (3 places), and the overlap band's pixels and
 * which way they went.
 */
export function splitLines(set: string, counts: readonly SplitCount[]): string[] {
  return counts.map((c) => {
    const all = c.kept + c.given.reduce((s, g) => s + g.px, 0);
    const share = (n: number): string => (all === 0 ? '0' : String(pyRound(n / all, 3)));
    const gave = c.given.map((g) => `gave ${g.px} px (${share(g.px)}) to ${g.limb}`).join(', ');
    return `  LINT set "${set}" ${c.part}: ${c.of} holds ${c.limb} and ${c.given.map((g) => g.limb).join(', ')} in one island (8-connected, alpha above ${OPAQUE_ALPHA_ABOVE}), split by the nearest segment line at the set's bones: kept ${c.kept} px (${share(c.kept)}), ${gave}; ${c.bandKept + c.bandGiven} px in the overlap band (nearer one line than the other by ${OVERLAP_BAND_PX} px or less) went to the limb drawn in front, ${c.bandKept} kept and ${c.bandGiven} given`;
  });
}

/**
 * One `LINT` line per {@link IslandCount} (issue #588), in `config.limbs` order. Issue #608: the specks under the floor
 * are named when there are any, a joint taken to the nearest island carries its distance and its cap's radius, and
 * the islands dropped are the ones the part lost a pixel from — `dropped none` when it lost none, never `dropped 1 (0 px)`.
 */
export function islandLines(set: string, counts: readonly IslandCount[]): string[] {
  return counts.map((c) => {
    const specks =
      c.specks === 0
        ? ''
        : `, and ${c.specks} speck${c.specks === 1 ? '' : 's'} under ${pyRound(ISLAND_FLOOR_SHARE * 100, 3)} % of the largest (${c.floor} px), each with the island nearest it${c.dust === 0 ? '' : ` (${c.dust} equally near two, with none)`}`;
    const joints = c.joints.map((j) => `${j.bone} [${j.at.join(', ')}]${j.off === undefined ? '' : ` (${j.off.distance} px off it, within its cap's radius ${j.off.margin})`}`).join(' and ');
    const dropped = c.droppedIslands === 0 ? 'dropped none' : `dropped ${c.droppedIslands} (${c.dropped} px)`;
    return `  LINT set "${set}" ${c.part}: ${c.of} holds ${c.islands} islands (8-connected, alpha above ${OPAQUE_ALPHA_ABOVE})${specks}, kept the one under ${joints} (${c.kept} px), ${dropped}`;
  });
}

/** One `LINT` line per {@link ExcludedCount} that took a pixel (issue #587); none for a count of 0. */
export function excludedLines(set: string, counts: readonly ExcludedCount[]): string[] {
  return counts.filter((c) => c.px > 0).map((c) => `  LINT set "${set}" ${c.part}: ${c.px} px under ${c.under} excluded`);
}

/** The derived numbers of the two runs' geometry. */
interface Frame {
  W: number;
  H: number;
  S: number;
  /** Full run: the painting was centred on a white `side x side` square (`squarePad`), padded this much on the left… */
  fullPad: number;
  /** …and this much on top, in source px. At most one of the two is non-zero. */
  fullPadTop: number;
  fullK: number;
  headBox: [number, number, number, number];
  headK: number;
  /** The crop line in rig pixels. */
  headBottom: number;
}

/**
 * Check the geometry and derive the frame, refusing by name what the
 * reference would have mis-read. Every problem is collected.
 */
export function checkGeometry(g: Geometry, runs?: { full: LayerSet; head: LayerSet }): Frame {
  const problems: Problem[] = [];
  const fail = (code: string, object: string, detail: string): void => {
    problems.push({ code, object, detail });
  };
  const { sourceW: w, sourceH: h, resolution, headBox, rigScale: S } = g;
  // Issue #366: one run is the file itself, centred on the resolution square at one run px per source px.
  const pad = g.single === true ? padToSquare(w, h, resolution) : squarePad(w, h);
  const W = Math.trunc(w * S);
  const H = Math.trunc(h * S);
  if (W < 1 || H < 1) fail('ASSEMBLE_RIG_SIZE', 'config.assemble.rig_scale', `${S} makes a ${W}x${H} rig from a ${w}x${h} painting; at least 1x1 is required`);
  const [x0, y0, x1, y1] = headBox;
  // A single run (issue #359) has no crop: its box is the full run's frame, derived, and may reach past the painting.
  if (g.single !== true && !headBoxInside(headBox, w, h)) {
    fail('ASSEMBLE_HEAD_BOX_INSIDE', 'config.seethrough.head_box', `is [${headBox.join(', ')}]; a non-empty box inside the ${w}x${h} painting is required`);
  }
  const headBottom = Math.trunc(y1 * S) - HEAD_BOTTOM_INSET;
  if (g.single !== true && headBottom - CROP_PROBE_ROWS < 0 && y1 > y0) {
    fail(
      'ASSEMBLE_HEAD_BOX_INSIDE',
      'config.seethrough.head_box',
      `bottom ${y1} is rig row ${Math.trunc(y1 * S)}; the crop line (that row - ${HEAD_BOTTOM_INSET}) probes ${CROP_PROBE_ROWS} rows above itself, so a bottom at rig row ${HEAD_BOTTOM_INSET + CROP_PROBE_ROWS} or further down is required`,
    );
  }
  if (runs !== undefined && g.single === true) {
    // Issue #366: a single run's file is padded to the resolution square, so a side below it is fixed; a side above it
    // is not, and a painting of another size would map no part back to the file.
    const c = runs.full.canvas;
    if (c.w > resolution || c.h > resolution) {
      fail(
        'ASSEMBLE_RUN_CANVAS',
        `the full run (${runs.full.source})`,
        `has a ${c.w}x${c.h} canvas; with one run the file is padded to the ${resolution}x${resolution} square config.seethrough.resolution ${resolution} makes, and padding cannot shrink a canvas, so no side above ${resolution} is required — a resolution of at least ${Math.max(c.w, c.h)}, the file's longer side`,
      );
    }
    if (c.w !== w || c.h !== h) {
      fail(
        'ASSEMBLE_SINGLE_RUN_SOURCE',
        `the painting (--source, ${w}x${h})`,
        `is not the size of the full run's file (${runs.full.source}), ${c.w}x${c.h}; with one run the painting is that file flattened, and every part's box maps back to the file through it, so a ${c.w}x${c.h} painting is required`,
      );
    }
  } else if (runs !== undefined) {
    for (const run of ['full', 'head'] as const) {
      const c = runs[run].canvas;
      if (c.w !== resolution || c.h !== resolution) {
        fail('ASSEMBLE_RUN_CANVAS', `the ${run} run (${runs[run].source})`, `has a ${c.w}x${c.h} canvas; config.seethrough.resolution ${resolution} makes ${resolution}x${resolution} required`);
      }
    }
  }
  refuseIfAny(problems);
  return {
    W,
    H,
    S,
    fullPad: pad.left,
    fullPadTop: pad.top,
    fullK: pad.side / resolution,
    headBox,
    headK: (x1 - x0) / resolution,
    headBottom,
  };
}

// ---------------------------------------------------------------------------
// step 1 — ghost clean-up
// ---------------------------------------------------------------------------

/**
 * Place a layer's pixels on its run's `resolution x resolution` canvas.
 * `readWrapperLayers`/`readPsdLayers` already refused a box outside it.
 */
export function placeLayer(layer: Pick<Layer, 'pixels' | 'left' | 'top'>, resolution: number, visibility?: PartVisibility): Raster {
  const out = newRaster(resolution, resolution);
  const p = layer.pixels;
  for (let y = 0; y < p.height; y++) {
    out.data.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), ((layer.top + y) * resolution + layer.left) * 4);
  }
  visibility?.rows(out, p, 0, 0, p.width, p.height, layer.left, layer.top);
  return out;
}

/**
 * Step 1. See-through writes every tag, and an empty tag still carries a few
 * dozen sub-threshold pixels scattered at the canvas edge.
 *
 * ⚖️ Invariant: afterwards the layer's alpha is non-zero only on the 8-connected
 * components of `alpha > 8` whose area is at least `GHOST_MIN_AREA` and at
 * least `GHOST_MIN_FRACTION` of the largest component's; every other pixel —
 * including every pixel of alpha 8 or less — has alpha 0. Colour channels are
 * untouched. `ghostPx` counts the `alpha > 8` pixels removed. A layer with no
 * `alpha > 8` pixel comes back fully transparent with `ghostPx` 0.
 * (`assemble_parts.py` `clean`.)
 */
export function cleanGhosts(canvas: Raster, visibility?: PartVisibility): { canvas: Raster; ghostPx: number } {
  const { width: w, height: h } = canvas;
  const out: Raster = { width: w, height: h, data: new Uint8ClampedArray(canvas.data) };
  visibility?.clone(canvas, out);
  const m = newMask(w, h);
  let any = false;
  for (let i = 0; i < w * h; i++) {
    if (canvas.data[i * 4 + 3] > OPAQUE_ALPHA_ABOVE) {
      m.data[i] = 1;
      any = true;
    }
  }
  if (!any) {
    for (let i = 0; i < w * h; i++) out.data[i * 4 + 3] = 0;
    return { canvas: out, ghostPx: 0 };
  }
  const cc = connectedComponents(m, 8);
  let big = 0;
  for (let l = 1; l < cc.count; l++) big = Math.max(big, cc.stats[l].area);
  const keep = new Uint8Array(cc.count);
  for (let l = 1; l < cc.count; l++) keep[l] = cc.stats[l].area >= Math.max(GHOST_MIN_AREA, GHOST_MIN_FRACTION * big) ? 1 : 0;
  let ghostPx = 0;
  for (let i = 0; i < w * h; i++) {
    const l = cc.labels[i];
    if (keep[l] === 0) {
      if (m.data[i] === 1) ghostPx++;
      out.data[i * 4 + 3] = 0;
    }
  }
  return { canvas: out, ghostPx };
}

export interface RunLayer {
  tag: string;
  /** The cleaned run-space canvas. */
  canvas: Raster;
  drawOrder: number;
  ghostPx: number;
  /** `alpha > 8` pixels after clean-up, in run pixels. */
  opaqueRunPx: number;
}

/** Every layer of a run, placed and cleaned, in draw order (back to front). */
export function runLayers(set: LayerSet, resolution: number, visibility?: PartVisibility): RunLayer[] {
  return set.layers.map((layer) => {
    const { canvas, ghostPx } = cleanGhosts(placeLayer(layer, resolution, visibility), visibility);
    let opaqueRunPx = 0;
    for (let i = 3; i < canvas.data.length; i += 4) if (canvas.data[i] > OPAQUE_ALPHA_ABOVE) opaqueRunPx++;
    return { tag: layer.name, canvas, drawOrder: layer.drawOrder, ghostPx, opaqueRunPx };
  });
}

/**
 * The integer split column(s) `armSplit` defines on run row `y`: pixels with
 * `x < col` lie on the `handwear-r` side (left of the split in the image) and
 * pixels with `x >= col` lie on the `handwear-l` side.
 */
function splitColumnsAtRow(y: number, armSplit: ArmSplit): number[] {
  if (armSplit.x !== undefined) return [Math.ceil(armSplit.x)];
  const pts = armSplit.line ?? [];
  if (pts.length === 0) return [0];
  const cols: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [xA, yA] = pts[i];
    const [xB, yB] = pts[i + 1];
    if (y < Math.min(yA, yB) || y > Math.max(yA, yB)) continue;
    if (yA === yB) {
      cols.push(Math.ceil(Math.min(xA, xB)));
      if (xA !== xB) cols.push(Math.ceil(Math.max(xA, xB)));
    } else {
      cols.push(Math.ceil(xA + ((y - yA) * (xB - xA)) / (yB - yA)));
    }
  }
  if (cols.length === 0) {
    let minY = pts[0][1];
    let minX = pts[0][0];
    let maxY = pts[0][1];
    let maxX = pts[0][0];
    for (const [px, py] of pts) {
      if (py < minY) {
        minY = py;
        minX = px;
      }
      if (py > maxY) {
        maxY = py;
        maxX = px;
      }
    }
    cols.push(Math.ceil(y < minY ? minX : maxX));
  }
  return [...new Set(cols)].sort((a, b) => a - b);
}

/**
 * Separate an overlapping handwear layer of the full run into `handwear-r` and
 * `handwear-l` along `seethrough.arm_split` (issue #439), placed in the draw
 * order `armSplit.order` declares.
 *
 * Refuses under `ASSEMBLE_ARM_SPLIT_CUTS_ARM` when:
 * - the polyline crosses a single horizontal opaque run at two or more columns;
 * - on a row where the two arms already have separate horizontal opaque runs,
 *   the split falls strictly inside one of those runs;
 * - either resulting arm layer is left with 0 opaque pixels, or an arm is cut
 *   into disconnected components.
 */
export function applyArmSplit(set: LayerSet, resolution: number, armSplit: ArmSplit, visibility?: PartVisibility): LayerSet {
  const handLayers = set.layers.filter((l) => l.name === 'handwear-r' || l.name === 'handwear-l');
  if (handLayers.length === 0) {
    refuseIfAny([
      {
        code: 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
        object: 'config.seethrough.arm_split',
        detail: `the full run (${set.source}) holds neither "handwear-r" nor "handwear-l"; a handwear layer with opaque pixels on both sides of the split is required`,
      },
    ]);
  }
  const combinedRaw = newRaster(resolution, resolution);
  const scalarOwners = handLayers.some(l => l.depthSheet !== undefined) ? new Int32Array(resolution * resolution).fill(-1) : null;
  for (const [layerIndex, l] of handLayers.entries()) {
    const { canvas } = cleanGhosts(placeLayer(l, resolution, visibility), visibility);
    for (let p = 0; p < resolution * resolution; p++) {
      if (canvas.data[p * 4 + 3] === 0) continue;
      combinedRaw.data.set(canvas.data.subarray(p * 4, p * 4 + 4), p * 4);
      if (scalarOwners !== null) scalarOwners[p] = layerIndex;
      visibility?.copy(combinedRaw, p, canvas);
    }
  }
  const { canvas: combined } = cleanGhosts(combinedRaw, visibility);
  const rightCanvas = newRaster(resolution, resolution);
  const leftCanvas = newRaster(resolution, resolution);
  let firstCutRun: { y: number; rx0: number; rx1: number; col: number } | null = null;
  for (let y = 0; y < resolution; y++) {
    const runs: Array<[number, number]> = [];
    let x = 0;
    while (x < resolution) {
      if (combined.data[(y * resolution + x) * 4 + 3] <= OPAQUE_ALPHA_ABOVE) {
        x++;
        continue;
      }
      const rx0 = x;
      while (x + 1 < resolution && combined.data[(y * resolution + x + 1) * 4 + 3] > OPAQUE_ALPHA_ABOVE) x++;
      runs.push([rx0, x]);
      x++;
    }
    const cols = splitColumnsAtRow(y, armSplit);
    for (const [rx0, rx1] of runs) {
      const cutting = cols.filter((c) => rx0 < c && c <= rx1);
      if (cutting.length >= 2) {
        refuseIfAny([
          {
            code: 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
            object: 'config.seethrough.arm_split',
            detail: `cuts the pixel run x = ${rx0}..${rx1} on run row ${y} at columns ${cutting.join(', ')}, splitting one arm's pixel run into multiple parts; a line that crosses each horizontal pixel run at most once is required`,
          },
        ]);
      }
      if (runs.length >= 2 && cutting.length > 0) {
        refuseIfAny([
          {
            code: 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
            object: 'config.seethrough.arm_split',
            detail: `cuts the pixel run x = ${rx0}..${rx1} on run row ${y} at column ${cutting[0]} into ${rx0}..${cutting[0] - 1} and ${cutting[0]}..${rx1} (row ${y} holds separate arm runs ${runs.map(([a, b]) => `${a}..${b}`).join(', ')}); a split between the arms (${runs[0][1] + 1} <= x <= ${runs[runs.length - 1][0]}) is required so no pixel run of one arm is cut into two parts`,
          },
        ]);
      }
      if (cutting.length === 1 && firstCutRun === null) firstCutRun = { y, rx0, rx1, col: cutting[0] };
    }
    const col = (runs.length === 1 ? cols.find((c) => runs[0][0] < c && c <= runs[0][1]) : undefined) ?? cols[0];
    for (let cx = 0; cx < resolution; cx++) {
      const p = (y * resolution + cx) * 4;
      if (combined.data[p + 3] === 0) continue;
      const dst = cx < col ? rightCanvas : leftCanvas;
      dst.data.set(combined.data.subarray(p, p + 4), p);
      visibility?.copy(dst, p / 4, combined);
    }
  }
  const maskOf = (r: Raster): { mask: Mask; opaque: number; x0: number; y0: number; x1: number; y1: number } => {
    const mask = newMask(resolution, resolution);
    let opaque = 0;
    let x0 = resolution;
    let y0 = resolution;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const a = r.data[(y * resolution + x) * 4 + 3];
        if (a > OPAQUE_ALPHA_ABOVE) {
          mask.data[y * resolution + x] = 1;
          opaque++;
        }
        if (a > 0) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    return { mask, opaque, x0, y0, x1, y1 };
  };
  const mr = maskOf(rightCanvas);
  const ml = maskOf(leftCanvas);
  if (mr.opaque === 0 || ml.opaque === 0) {
    const emptyTag = mr.opaque === 0 ? 'handwear-r' : 'handwear-l';
    const fullTag = mr.opaque === 0 ? 'handwear-l' : 'handwear-r';
    refuseIfAny([
      {
        code: 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
        object: 'config.seethrough.arm_split',
        detail: `leaves "${emptyTag}" with 0 opaque pixels and "${fullTag}" with ${mr.opaque + ml.opaque}; a split that separates the overlapping handwear into two non-empty arm layers is required`,
      },
    ]);
  }
  const ccR = connectedComponents(mr.mask, 8);
  const ccL = connectedComponents(ml.mask, 8);
  for (const [tag, cc] of [
    ['handwear-r', ccR],
    ['handwear-l', ccL],
  ] as const) {
    const comps = cc.count - 1;
    if (comps > 1) {
      const cutNote = firstCutRun !== null ? ` (cutting pixel run x = ${firstCutRun.rx0}..${firstCutRun.rx1} on run row ${firstCutRun.y} at column ${firstCutRun.col})` : '';
      refuseIfAny([
        {
          code: 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
          object: 'config.seethrough.arm_split',
          detail: `cuts "${tag}" into ${comps} disconnected components${cutNote}; a split that separates the two arms without cutting one arm into two parts is required`,
        },
      ]);
    }
  }
  const refLayer = handLayers.reduce((best, l) => (l.opaquePx > best.opaquePx ? l : best), handLayers[0]);
  const makeLayer = (name: 'handwear-r' | 'handwear-l', canvas: Raster, m: ReturnType<typeof maskOf>): Layer => copyDepthMaterial({
    name,
    tag: readLayerTag(name) as LayerTagReading,
    file: refLayer.file,
    takenLayers: unionTakenSources(handLayers.map(l => l.takenLayers)),
    pixels: visibilityCrop(canvas, m.x0, m.y0, m.x1 - m.x0 + 1, m.y1 - m.y0 + 1, visibility),
    left: m.x0,
    top: m.y0,
    right: m.x1 + 1,
    bottom: m.y1 + 1,
    depth: refLayer.depth,
    drawOrder: 0,
    opaquePx: m.opaque,
  }, handLayers, (x, y) => { const owner = scalarOwners?.[Math.floor(y) * resolution + Math.floor(x)] ?? -1; return owner < 0 ? [] : [{ layer: handLayers[owner], x, y, weight: 1 }]; });
  const byTag = {
    'handwear-r': makeLayer('handwear-r', rightCanvas, mr),
    'handwear-l': makeLayer('handwear-l', leftCanvas, ml),
  };
  const insertAt = set.layers.findIndex((l) => l === refLayer);
  const nextLayers: Layer[] = [];
  set.layers.forEach((l, i) => {
    if (i === insertAt) nextLayers.push(byTag[armSplit.order[0]], byTag[armSplit.order[1]]);
    if (l.name !== 'handwear-r' && l.name !== 'handwear-l') nextLayers.push({ ...l });
  });
  nextLayers.forEach((l, i) => {
    l.drawOrder = i;
  });
  return { ...set, layers: nextLayers };
}

/**
 * Apply `seethrough.arm_split`'s draw order to `assemble.plan` (issue #439):
 * a lone `full:handwear-*` row is expanded into `[handwear_r, handwear_l]` in
 * `armSplit.order`, and two `full:handwear-*` rows are ordered as `armSplit.order`
 * declares.
 */
function armSplitPlan(plan: readonly PlanEntry[], armSplit: ArmSplit | undefined): PlanEntry[] {
  if (armSplit === undefined) return [...plan];
  const fullHwIndices = plan.map((e, i) => (e[1] === 'full' && (e[2] === 'handwear-r' || e[2] === 'handwear-l') ? i : -1)).filter((i) => i >= 0);
  if (fullHwIndices.length === 1) {
    const idx = fullHwIndices[0];
    const [t0, t1] = armSplit.order;
    return [...plan.slice(0, idx), [aliasOf(t0), 'full', t0], [aliasOf(t1), 'full', t1], ...plan.slice(idx + 1)];
  }
  if (fullHwIndices.length === 2) {
    const [i0, i1] = fullHwIndices;
    const e0 = plan[i0];
    const e1 = plan[i1];
    if (e0[2] !== e1[2] && e0[2] !== armSplit.order[0]) {
      const out = [...plan];
      out[i0] = e1;
      out[i1] = e0;
      return out;
    }
  }
  return [...plan];
}

/**
 * Issue #490: the minimum Euclidean RGB distance between the sleeve above the
 * wrist and the non-skin overgarment drape extending more than one forearm
 * length below the wrist for `splitMergedArmRuns` to split the merged
 * `handwear-r` / `handwear-l` layer into `drape-<s>`, `handwear-<s>` and
 * `hand-<s>` instead of refusing with `SEETHROUGH_ARM_RUN_MERGED`.
 *
 * Measured across the 9-standee corpus (issue #490, `forearm = 211.3` run px):
 * the 6 clean standees hold `spanBelowWrist <= 94.9` px (`<= 0.45x` forearm) and
 * the 3 merged standees hold `264.9..425.9` px (`1.25x..2.02x` forearm), placing
 * the `1.0x` forearm threshold inside the `0.45x..1.25x` gap; on the 3 merged
 * standees (`780..4,787` skin hand px vs the `GHOST_MIN_AREA = 40` px floor),
 * the two with distinct sleeve and drape colours measure Euclidean RGB distance
 * `103.6 / 106.9` (`standee-1`) and `215.7 / 236.0` (`standee-2`), while the
 * one whose outer robe shares the sleeve's colour measures `20.8 / 28.2`
 * (`standee-5`), placing `80` between `28.2` and `103.6`.
 */
export const ARM_DRAPE_COLOR_DISTANCE = 80;

function medianChannelRgb(pixels: ReadonlyArray<readonly [number, number, number]>): [number, number, number] | null {
  if (pixels.length === 0) return null;
  const rs = pixels.map((p) => p[0]).sort((a, b) => a - b);
  const gs = pixels.map((p) => p[1]).sort((a, b) => a - b);
  const bs = pixels.map((p) => p[2]).sort((a, b) => a - b);
  const mid = Math.floor(pixels.length / 2);
  return [rs[mid], gs[mid], bs[mid]];
}

function rgbDist(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function faceMedianRgb(set: LayerSet, resolution: number): [number, number, number] {
  const face = set.layers.find((l) => l.name === 'face');
  if (face === undefined) return [250, 225, 210];
  const { canvas } = cleanGhosts(placeLayer(face, resolution));
  const px: Array<[number, number, number]> = [];
  for (let i = 0; i < resolution * resolution; i++) {
    const a = canvas.data[i * 4 + 3];
    if (a < CORE_ALPHA) continue;
    const r = canvas.data[i * 4];
    const g = canvas.data[i * 4 + 1];
    const b = canvas.data[i * 4 + 2];
    if (Math.min(r, g, b) > NEAR_WHITE_MIN) continue;
    px.push([r, g, b]);
  }
  return medianChannelRgb(px) ?? [250, 225, 210];
}

/**
 * Issue #490: inspect `handwear-r` and `handwear-l` in the full run against the
 * pose keypoints (`generation.control.skeleton`). When an arm layer holds a
 * skin-coloured hand cluster at `<s>_wrist` (`>= GHOST_MIN_AREA` = `40` opaque
 * run px) and its non-skin pixels reach more than `1.0x` the forearm length
 * (`|wrist - elbow|`) below `<s>_wrist`, See-through merged the sleeve, the
 * hand and the overgarment drape into one arm layer.
 *
 * - When the Euclidean RGB distance between the sleeve above the wrist and the
 *   drape below the wrist is at least {@link ARM_DRAPE_COLOR_DISTANCE} (`80`),
 *   splits `handwear-<s>` into three layers in draw order (back to front):
 *   `drape-<s>` (overgarment below the cut), `handwear-<s>` (the sleeve above
 *   the cut) and `hand-<s>` (the skin hand cluster at the wrist).
 * - When that distance is below {@link ARM_DRAPE_COLOR_DISTANCE}, refuses with
 *   `SEETHROUGH_ARM_RUN_MERGED` naming the layer, the span below the wrist vs
 *   the forearm length, the sleeve and drape RGBs and their Euclidean distance.
 */
export function splitMergedArmRunsWithNotes(
  set: LayerSet,
  resolution: number,
  frame: Pick<Frame, 'fullPad' | 'fullPadTop' | 'fullK'>,
  sourceW: number,
  sourceH: number,
  keySkeleton: ControlSkeleton,
  visibility?: PartVisibility,
): { set: LayerSet; notes: string[] } {
  const [latentW, latentH] = keySkeleton.latent;
  const sx = sourceW / latentW;
  const sy = sourceH / latentH;
  const toRun = (pt: readonly [number, number]): { x: number; y: number } => ({
    x: (pt[0] * sx + frame.fullPad) / frame.fullK,
    y: (pt[1] * sy + frame.fullPadTop) / frame.fullK,
  });
  const fRGB = faceMedianRgb(set, resolution);
  const problems: Problem[] = [];
  const notes: string[] = [];
  const replacements = new Map<'handwear-r' | 'handwear-l', Layer[]>();

  for (const s of ['r', 'l'] as const) {
    const tag = `handwear-${s}` as const;
    const hwLayer = set.layers.find((l) => l.name === tag);
    if (hwLayer === undefined) continue;
    const { canvas: cleaned } = cleanGhosts(placeLayer(hwLayer, resolution, visibility), visibility);
    const sh = toRun(keySkeleton.points[`${s}_shoulder`]);
    const el = toRun(keySkeleton.points[`${s}_elbow`]);
    const wr = toRun(keySkeleton.points[`${s}_wrist`]);
    const fdx = wr.x - el.x;
    const fdy = wr.y - el.y;
    const forearm = Math.sqrt(fdx * fdx + fdy * fdy);
    if (!(forearm > 0)) continue;

    // 1. Skin-coloured hand cluster in the wrist window.
    const skinRaw = newMask(resolution, resolution);
    const winX0 = Math.max(0, Math.floor(wr.x - 0.45 * forearm));
    const winX1 = Math.min(resolution - 1, Math.ceil(wr.x + 0.45 * forearm));
    const winY0 = Math.max(0, Math.floor(wr.y - 0.65 * forearm));
    const winY1 = Math.min(resolution - 1, Math.ceil(wr.y + 0.35 * forearm));
    for (let y = winY0; y <= winY1; y++) {
      for (let x = winX0; x <= winX1; x++) {
        const idx = (y * resolution + x) * 4;
        const a = cleaned.data[idx + 3];
        if (a <= OPAQUE_ALPHA_ABOVE) continue;
        const r = cleaned.data[idx];
        const g = cleaned.data[idx + 1];
        const b = cleaned.data[idx + 2];
        if (Math.min(r, g, b) > NEAR_WHITE_MIN) continue;
        const fDist = rgbDist([r, g, b], fRGB);
        const warmOrder = r >= g && g >= b && r - b >= 12 && g - b <= 45;
        if (warmOrder && (fDist < 65 || (r > 145 && g > 95 && b > 55 && r - b <= 95))) {
          skinRaw.data[y * resolution + x] = 1;
        }
      }
    }
    const skinClosed = fillHoles(morphClose(skinRaw, CORE_KERNEL));
    const cc = connectedComponents(skinClosed, 8);
    const keepHand = new Uint8Array(cc.count);
    for (let c = 1; c < cc.count; c++) {
      const st = cc.stats[c];
      if (st.area < GHOST_MIN_AREA) continue;
      const dx = wr.x < st.left ? st.left - wr.x : wr.x > st.left + st.width - 1 ? wr.x - (st.left + st.width - 1) : 0;
      const dy = wr.y < st.top ? st.top - wr.y : wr.y > st.top + st.height - 1 ? wr.y - (st.top + st.height - 1) : 0;
      if (Math.sqrt(dx * dx + dy * dy) <= 0.35 * forearm) keepHand[c] = 1;
    }
    const handMask = newMask(resolution, resolution);
    let handPx = 0;
    let handMinY = resolution;
    let handMaxY = -1;
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const i = y * resolution + x;
        if (keepHand[cc.labels[i]] === 1 && cleaned.data[i * 4 + 3] > OPAQUE_ALPHA_ABOVE) {
          handMask.data[i] = 1;
          handPx++;
          if (y < handMinY) handMinY = y;
          if (y > handMaxY) handMaxY = y;
        }
      }
    }
    if (handPx < GHOST_MIN_AREA) continue;

    // 2. Non-skin span below the wrist vs forearm length.
    let nonSkinMaxY = -1;
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const i = y * resolution + x;
        if (cleaned.data[i * 4 + 3] > OPAQUE_ALPHA_ABOVE && handMask.data[i] === 0) {
          if (y > nonSkinMaxY) nonSkinMaxY = y;
        }
      }
    }
    const spanBelowWrist = nonSkinMaxY - wr.y;
    if (!(spanBelowWrist > forearm)) continue;

    // 3. Sleeve vs drape colour distance.
    const midArmY = Math.round((sh.y + wr.y) / 2);
    const band1Px: Array<[number, number, number]> = [];
    const band2Px: Array<[number, number, number]> = [];
    const drapePx: Array<[number, number, number]> = [];
    const wrFloor = Math.floor(wr.y);
    const drapeStart = Math.floor(wr.y + 0.15 * forearm);
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const i = y * resolution + x;
        if (handMask.data[i] === 1) continue;
        const a = cleaned.data[i * 4 + 3];
        if (a < CORE_ALPHA) continue;
        const r = cleaned.data[i * 4];
        const g = cleaned.data[i * 4 + 1];
        const b = cleaned.data[i * 4 + 2];
        if (Math.min(r, g, b) > NEAR_WHITE_MIN) continue;
        if (y <= wrFloor) {
          if (y < midArmY) band1Px.push([r, g, b]);
          else band2Px.push([r, g, b]);
        } else if (y >= drapeStart) {
          drapePx.push([r, g, b]);
        }
      }
    }
    const c1 = medianChannelRgb(band1Px);
    const c2 = medianChannelRgb(band2Px);
    const drapeRGB = medianChannelRgb(drapePx);
    const d1 = c1 !== null && drapeRGB !== null ? rgbDist(c1, drapeRGB) : 0;
    const d2 = c2 !== null && drapeRGB !== null ? rgbDist(c2, drapeRGB) : 0;
    const bestDist = Math.max(d1, d2);
    const sleeveRGB = (d1 >= d2 ? c1 ?? c2 : c2 ?? c1) ?? [0, 0, 0];
    const drapeShown = drapeRGB ?? [0, 0, 0];

    if (drapeRGB === null || (c1 === null && c2 === null) || bestDist < ARM_DRAPE_COLOR_DISTANCE) {
      problems.push({
        code: 'SEETHROUGH_ARM_RUN_MERGED',
        object: `the full run (${set.source}) layer "${tag}"`,
        detail:
          `merges the sleeve, the hand (${handPx} skin px around ${s}_wrist at (${Math.round(wr.x)}, ${Math.round(wr.y)}), rows y=${handMinY}..${handMaxY}) and the overgarment into one arm layer: non-skin pixels reach y=${nonSkinMaxY}, ${spanBelowWrist.toFixed(1)} px (${(spanBelowWrist / forearm).toFixed(2)}x the forearm length ${forearm.toFixed(1)} px from ${s}_elbow to ${s}_wrist) below ${s}_wrist, and the sleeve above ${s}_wrist (rgb(${sleeveRGB.join(', ')})) and the drape below ${s}_wrist (rgb(${drapeShown.join(', ')})) have Euclidean RGB distance ${bestDist.toFixed(1)} (< ${ARM_DRAPE_COLOR_DISTANCE}); ` +
          `non-skin pixels reaching at most 1.0x the forearm length (${forearm.toFixed(1)} px) below ${s}_wrist, or a sleeve-to-drape Euclidean RGB distance of at least ${ARM_DRAPE_COLOR_DISTANCE} so the stage can split "${tag}" into "drape-${s}", "${tag}" and "hand-${s}", is required — change config.seethrough.seed and re-run comfy seethrough --config <config.json> (or pass --seed <n>), split the merged layer into author: layers in the full run, or cut the overgarment from the sleeve in config.assemble.cuts`,
      });
      continue;
    }

    // 4. Split into drape-<s>, handwear-<s> and hand-<s> (back to front).
    const cutY = Math.max(Math.round(wr.y), handMaxY);
    const elY = Math.round(el.y);
    const drapeCanvas = newRaster(resolution, resolution);
    const sleeveCanvas = newRaster(resolution, resolution);
    const handCanvas = newRaster(resolution, resolution);
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const i = y * resolution + x;
        const p = i * 4;
        if (cleaned.data[p + 3] === 0) continue;
        if (handMask.data[i] === 1) {
          handCanvas.data.set(cleaned.data.subarray(p, p + 4), p);
        } else if (y > cutY) {
          drapeCanvas.data.set(cleaned.data.subarray(p, p + 4), p);
        } else if (d2 < ARM_DRAPE_COLOR_DISTANCE && y > elY) {
          const px: [number, number, number] = [cleaned.data[p], cleaned.data[p + 1], cleaned.data[p + 2]];
          const dst = rgbDist(px, drapeRGB) < rgbDist(px, sleeveRGB) ? drapeCanvas.data : sleeveCanvas.data;
          dst.set(cleaned.data.subarray(p, p + 4), p);
        } else {
          sleeveCanvas.data.set(cleaned.data.subarray(p, p + 4), p);
        }
      }
    }
    const buildSplitLayer = (name: string, canvas: Raster): Layer | null => {
      let opaque = 0;
      let x0 = resolution;
      let y0 = resolution;
      let x1 = -1;
      let y1 = -1;
      for (let y = 0; y < resolution; y++) {
        for (let x = 0; x < resolution; x++) {
          const a = canvas.data[(y * resolution + x) * 4 + 3];
          if (a > OPAQUE_ALPHA_ABOVE) opaque++;
          if (a > 0) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      if (opaque === 0 || x1 < x0) return null;
      visibility?.clone(cleaned, canvas);
      visibility?.forgetNative(canvas); // The split discarded part of the source before the warp.
      return copyDepthMaterial({
        name,
        tag: readLayerTag(name) as LayerTagReading,
        file: hwLayer.file,
        ...(hwLayer.takenLayers === undefined ? {} : { takenLayers: hwLayer.takenLayers }),
        pixels: visibilityCrop(canvas, x0, y0, x1 - x0 + 1, y1 - y0 + 1, visibility),
        left: x0,
        top: y0,
        right: x1 + 1,
        bottom: y1 + 1,
        depth: hwLayer.depth,
        drawOrder: 0,
        opaquePx: opaque,
      }, [hwLayer], (x, y) => [{ layer: hwLayer, x, y, weight: 1 }]);
    };
    const drapeLayer = buildSplitLayer(`drape-${s}`, drapeCanvas);
    const sleeveLayer = buildSplitLayer(tag, sleeveCanvas);
    const handLayer = buildSplitLayer(`hand-${s}`, handCanvas);
    if (drapeLayer !== null && sleeveLayer !== null && handLayer !== null) {
      replacements.set(tag, [drapeLayer, sleeveLayer, handLayer]);
      notes.push(
        `${tag}: merged arm layer (${handPx} skin hand px at ${s}_wrist y=${handMinY}..${handMaxY}, non-skin reaching y=${nonSkinMaxY}, ${(spanBelowWrist / forearm).toFixed(2)}x forearm ${forearm.toFixed(1)} px; sleeve rgb(${sleeveRGB.join(', ')}) vs drape rgb(${drapeRGB.join(', ')}) Euclidean distance ${bestDist.toFixed(1)} >= ${ARM_DRAPE_COLOR_DISTANCE}) -> split into drape-${s} (${drapeLayer.opaquePx} px), ${tag} (${sleeveLayer.opaquePx} px) and hand-${s} (${handLayer.opaquePx} px)`,
      );
    }
  }

  refuseIfAny(problems);
  if (replacements.size === 0) return { set, notes };

  const nextLayers: Layer[] = [];
  for (const l of set.layers) {
    const rep = (l.name === 'handwear-r' || l.name === 'handwear-l') ? replacements.get(l.name) : undefined;
    if (rep !== undefined) nextLayers.push(...rep);
    else nextLayers.push({ ...l });
  }
  nextLayers.forEach((l, i) => {
    l.drawOrder = i;
  });
  return { set: { ...set, layers: nextLayers }, notes };
}

export function splitMergedArmRuns(
  set: LayerSet,
  resolution: number,
  frame: Pick<Frame, 'fullPad' | 'fullPadTop' | 'fullK'>,
  sourceW: number,
  sourceH: number,
  keySkeleton: ControlSkeleton,
  visibility?: PartVisibility,
): LayerSet {
  return splitMergedArmRunsWithNotes(set, resolution, frame, sourceW, sourceH, keySkeleton, visibility).set;
}

/**
 * Issue #490: when `splitMergedArmRuns` split `full:handwear-<s>` into
 * `drape-<s>`, `handwear-<s>` and `hand-<s>`, expand a lone `full:handwear-<s>`
 * row in `assemble.plan` (when `drape-<s>` and `hand-<s>` are not already in
 * `plan`) into `[["drape_<s>", "full", "drape-<s>"], [name, "full", "handwear-<s>"], ["hand_<s>", "full", "hand-<s>"]]`.
 */
export function mergedArmSplitPlan(plan: readonly PlanEntry[], full: LayerSet): PlanEntry[] {
  const fullTags = new Set(full.layers.map((l) => l.name));
  const plannedFullTags = new Set(plan.filter(([, run]) => run === 'full').map(([, , tag]) => tag));
  const out: PlanEntry[] = [];
  for (const entry of plan) {
    const [name, run, tag] = entry;
    if (run === 'full' && (tag === 'handwear-r' || tag === 'handwear-l')) {
      const s = tag === 'handwear-r' ? 'r' : 'l';
      const drapeTag = `drape-${s}`;
      const handTag = `hand-${s}`;
      if (fullTags.has(drapeTag) && fullTags.has(handTag) && !plannedFullTags.has(drapeTag) && !plannedFullTags.has(handTag)) {
        out.push([aliasOf(drapeTag), 'full', drapeTag], [name, 'full', tag], [aliasOf(handTag), 'full', handTag]);
        continue;
      }
    }
    out.push(entry);
  }
  return out;
}

// ---------------------------------------------------------------------------
// step 2 — resample into rig space
// ---------------------------------------------------------------------------

/** The run-to-rig map: `rig = k * run + (tx, ty)`, in float32 as the reference's `np.float32` matrix holds it. */
export function runMap(frame: Frame, run: Run): { k: number; sx: number; tx: number; ty: number } {
  if (run === 'full') {
    const k = frame.fullK * frame.S;
    // A portrait painting's top pad is 0, and its ty is the reference's literal 0 rather than f32(-0).
    return { k, sx: f32(k), tx: f32(-frame.fullPad * frame.S), ty: frame.fullPadTop === 0 ? 0 : f32(-frame.fullPadTop * frame.S) };
  }
  const k = frame.headK * frame.S;
  return { k, sx: f32(k), tx: f32(frame.headBox[0] * frame.S), ty: f32(frame.headBox[1] * frame.S) };
}

/**
 * Step 2. Warp a run-space layer into the `W x H` rig, premultiplied.
 *
 * ⚖️ Invariant: the result is `cv2.warpAffine` of the premultiplied layer
 * through `runMap` — bicubic when the map enlarges (`k >= 1`), and the
 * reference's `INTER_AREA` otherwise, which `warpAffine` answers with its
 * bilinear filter (`src/raster/warp.ts` measured that) — clipped to 0..255,
 * un-premultiplied, and truncated to 8 bits. Premultiplying and
 * un-premultiplying are done in float32, as numpy does them on a float32
 * array. A layer with no non-zero alpha maps to a fully transparent rig layer
 * without being warped: every tap would read 0.
 * (`assemble_parts.py` `to_rig`.)
 */
export function layerToRig(canvas: Raster, frame: Frame, run: Run, visibility?: PartVisibility): Raster {
  const { W, H } = frame;
  const n = canvas.width * canvas.height;
  let any = false;
  for (let i = 0; i < n && !any; i++) if (canvas.data[i * 4 + 3] !== 0) any = true;
  if (!any) return newRaster(W, H);
  const pre = newFloatImage(canvas.width, canvas.height, 4);
  for (let i = 0; i < n; i++) {
    const a = canvas.data[i * 4 + 3];
    const af = f32(a / 255);
    for (let c = 0; c < 3; c++) pre.data[i * 4 + c] = f32(canvas.data[i * 4 + c] * af);
    pre.data[i * 4 + 3] = a;
  }
  const m = runMap(frame, run);
  const map = { sx: m.sx, sy: m.sx, tx: m.tx, ty: m.ty };
  const filter = m.k < 1 ? 'bilinear' : 'bicubic';
  const wr = warpAffine(pre, map, W, H, filter);
  const out = newRaster(W, H);
  const eps = f32(1e-3);
  const clip = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let i = 0; i < W * H; i++) {
    const a = f32(clip(wr.data[i * 4 + 3]));
    for (let c = 0; c < 3; c++) {
      const v = f32(clip(wr.data[i * 4 + c]));
      out.data[i * 4 + c] = a > 0 ? Math.trunc(clip(f32(f32(v * 255) / Math.max(a, eps)))) : 0;
    }
    out.data[i * 4 + 3] = Math.trunc(a);
  }
  visibility?.warp(canvas, out, map, filter, undefined, run === 'full' ? frame : undefined);
  return out;
}

/**
 * Resample an occluder image (on the painting's grid) onto the `W x H` rig grid
 * by nearest centre (`alpha > COPIED_ALPHA_ABOVE`), before any `grow`.
 */
export function occluderCoreMask(image: Raster, W: number, H: number): { coreBefore: Mask; coveredBefore: number } {
  const occSx = (x: number): number => Math.min(image.width - 1, Math.floor((x + 0.5) * image.width / W));
  const occSy = (y: number): number => Math.min(image.height - 1, Math.floor((y + 0.5) * image.height / H));
  const coreBefore = newMask(W, H);
  let coveredBefore = 0;
  for (let y = 0; y < H; y++) {
    const srcY = occSy(y);
    for (let x = 0; x < W; x++) {
      const a = image.data[(srcY * image.width + occSx(x)) * 4 + 3];
      const p = y * W + x;
      if (a > COPIED_ALPHA_ABOVE) {
        coreBefore.data[p] = 1;
        coveredBefore++;
      }
    }
  }
  return { coreBefore, coveredBefore };
}

/**
 * Issue #1251: place a layer on the rig grid, warping an occluder-split layer's
 * base and donor runs through {@link layerToRig} separately and picking between
 * them on the rig grid using the occluder's boolean core (`alpha > 128`, before
 * any `grow`) so resampling never blends base and donor across the occluder edge.
 */
export function layerToRigSplit(
  layer: Layer,
  resolution: number,
  frame: Frame,
  run: Run,
  occluderCoreMasks: readonly Mask[],
  cleaned = false,
  visibility?: PartVisibility,
): Raster {
  const toRig = (l: Layer): Raster => {
    const placed = placeLayer(l, resolution, visibility);
    if (!cleaned) visibility?.forgetNative(placed);
    return layerToRig(cleaned ? cleanGhosts(placed, visibility).canvas : placed, frame, run, visibility);
  };
  const split = layer.occluderSplit;
  const mask = split === undefined ? undefined : occluderCoreMasks[split.occluder];
  if (split === undefined || layer.pixels !== split.merged || mask === undefined) return toRig(layer);
  // Ghost clean-up reads the merged layer, as before the split moved to the rig grid: a donor fragment joined to the
  // base across the occluder edge is one component there. What the merged clean-up drops is dropped from both sides.
  const kept = cleaned ? cleanGhosts(placeLayer(layer, resolution)).canvas : null;
  const sideToRig = (l: Layer): Raster => {
    const placed = placeLayer(l, resolution, visibility);
    visibility?.forgetNative(placed);
    if (kept !== null) for (let p = 0; p < resolution * resolution; p++) if (kept.data[p * 4 + 3] === 0) placed.data[p * 4 + 3] = 0;
    return layerToRig(placed, frame, run, visibility);
  };
  const baseRig = sideToRig(split.base);
  const donorRig = sideToRig(split.donor);
  const out = newRaster(frame.W, frame.H);
  for (let p = 0; p < frame.W * frame.H; p++) {
    const src = mask.data[p] === 1 ? baseRig : donorRig;
    out.data.set(src.data.subarray(p * 4, p * 4 + 4), p * 4);
    visibility?.copy(out, p, src);
  }
  return out;
}

/**
 * Issue #492: warp a full-run layer (`resolution x resolution`) onto the head
 * run's `resolution x resolution` canvas using the same premultiplied float32
 * `warpAffine` round-trip as {@link layerToRig} (`head = (fullK / headK) * full
 * - (headBox + fullPad) / headK`).
 */
export function fullLayerToHead(
  canvas: Raster,
  frame: Pick<Frame, 'fullK' | 'fullPad' | 'fullPadTop' | 'headBox' | 'headK'>,
  resolution: number,
  visibility?: PartVisibility,
): Raster {
  const n = canvas.width * canvas.height;
  let any = false;
  for (let i = 0; i < n && !any; i++) if (canvas.data[i * 4 + 3] !== 0) any = true;
  if (!any) return newRaster(resolution, resolution);
  const pre = newFloatImage(canvas.width, canvas.height, 4);
  for (let i = 0; i < n; i++) {
    const a = canvas.data[i * 4 + 3];
    const af = f32(a / 255);
    for (let c = 0; c < 3; c++) pre.data[i * 4 + c] = f32(canvas.data[i * 4 + c] * af);
    pre.data[i * 4 + 3] = a;
  }
  const k = frame.fullK / frame.headK;
  const sx = f32(k);
  const tx = f32(-(frame.headBox[0] + frame.fullPad) / frame.headK);
  const ty = frame.fullPadTop === 0 && frame.headBox[1] === 0 ? 0 : f32(-(frame.headBox[1] + frame.fullPadTop) / frame.headK);
  const map = { sx, sy: sx, tx, ty };
  const filter = k < 1 ? 'bilinear' : 'bicubic';
  const wr = warpAffine(pre, map, resolution, resolution, filter);
  const out = newRaster(resolution, resolution);
  const eps = f32(1e-3);
  const clip = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let i = 0; i < resolution * resolution; i++) {
    const a = f32(clip(wr.data[i * 4 + 3]));
    for (let c = 0; c < 3; c++) {
      const v = f32(clip(wr.data[i * 4 + c]));
      out.data[i * 4 + c] = a > 0 ? Math.trunc(clip(f32(f32(v * 255) / Math.max(a, eps)))) : 0;
    }
    out.data[i * 4 + 3] = Math.trunc(a);
  }
  // Underfill reads this warp's RGB even when positive filtered alpha truncates to zero.
  visibility?.warp(canvas, out, map, filter, p => wr.data[p * 4 + 3] > 0);
  return out;
}

/**
 * Issue #492: compare the head run's `face` layer against the full run's
 * hole-filled `face` silhouette on the head canvas (`resolution x resolution`),
 * optionally compositing `full:face` under `head:face` when
 * `config.assemble.head_face_underfill: true` is declared and the head run
 * provides a `face` outline (`opaqueRunPx >= minPx`), and refusing with
 * `SEETHROUGH_HEAD_RUN_HOLLOW` when the head run's `face` covers less than
 * {@link HEAD_FACE_COVERAGE_FLOOR} (`0.75`) of the full run's face silhouette.
 */
function prepareHeadFace(
  full: LayerSet,
  head: LayerSet,
  frame: Pick<Frame, 'fullK' | 'fullPad' | 'fullPadTop' | 'headBox' | 'headK'>,
  resolution: number,
  underfill: boolean,
  minPx = PROPOSE_MIN_PX,
  visibility?: PartVisibility,
): { head: LayerSet; underfillPx: number; underfillNote: string | null } {
  if (full.source !== '' && full.source === head.source) return { head, underfillPx: 0, underfillNote: null };
  const fullFaceLayer = full.layers.find((l) => l.name === 'face');
  if (fullFaceLayer === undefined) return { head, underfillPx: 0, underfillNote: null };
  const cleanedFull = cleanGhosts(placeLayer(fullFaceLayer, resolution, visibility), visibility);
  let fullOpaqueRunPx = 0;
  for (let i = 3; i < cleanedFull.canvas.data.length; i += 4) {
    if (cleanedFull.canvas.data[i] > OPAQUE_ALPHA_ABOVE) fullOpaqueRunPx++;
  }
  if (fullOpaqueRunPx < minPx) return { head, underfillPx: 0, underfillNote: null };

  const warpedFull = fullLayerToHead(cleanedFull.canvas, frame, resolution, visibility);
  const rawFullMask = newMask(resolution, resolution);
  for (let p = 0; p < resolution * resolution; p++) {
    if (warpedFull.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) rawFullMask.data[p] = 1;
  }
  const fullSil = fillHoles(rawFullMask);
  let fullPx = 0;
  let minY = resolution;
  let maxY = -1;
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      if (fullSil.data[y * resolution + x] === 1) {
        fullPx++;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (fullPx < minPx) return { head, underfillPx: 0, underfillNote: null };

  const headFaceLayer = head.layers.find((l) => l.name === 'face');
  const cleanedHead =
    headFaceLayer === undefined
      ? { canvas: newRaster(resolution, resolution), ghostPx: 0 }
      : cleanGhosts(placeLayer(headFaceLayer, resolution, visibility), visibility);
  let headRawOpaquePx = 0;
  for (let i = 3; i < cleanedHead.canvas.data.length; i += 4) {
    if (cleanedHead.canvas.data[i] > OPAQUE_ALPHA_ABOVE) headRawOpaquePx++;
  }

  const measureCoverage = (canvas: Raster): { headOv: number; cov: number; upCov: number; loCov: number } => {
    const midY = (minY + maxY) / 2;
    let fullUpPx = 0;
    let fullLoPx = 0;
    let headOv = 0;
    let headUpOv = 0;
    let headLoOv = 0;
    for (let y = minY; y <= maxY; y++) {
      for (let x = 0; x < resolution; x++) {
        const p = y * resolution + x;
        if (fullSil.data[p] !== 1) continue;
        if (y <= midY) fullUpPx++;
        else fullLoPx++;
        if (canvas.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) {
          headOv++;
          if (y <= midY) headUpOv++;
          else headLoOv++;
        }
      }
    }
    return {
      headOv,
      cov: headOv / fullPx,
      upCov: fullUpPx > 0 ? headUpOv / fullUpPx : 0,
      loCov: fullLoPx > 0 ? headLoOv / fullLoPx : 0,
    };
  };

  const rawStats = measureCoverage(cleanedHead.canvas);
  let activeHead = head;
  let activeCanvas = cleanedHead.canvas;
  let underfillPx = 0;
  let underfillNote: string | null = null;

  if (underfill && headFaceLayer !== undefined && headRawOpaquePx >= minPx) {
    const comp = newRaster(resolution, resolution);
    let compOpaquePx = 0;
    let x0 = resolution;
    let y0 = resolution;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const p = y * resolution + x;
        const i = p * 4;
        const ta = cleanedHead.canvas.data[i + 3];
        const ua = warpedFull.data[i + 3];
        const a = Math.max(ta, ua);
        if (a === 0) continue;
        const tf = ta / 255;
        for (let c = 0; c < 3; c++) {
          comp.data[i + c] = Math.trunc(cleanedHead.canvas.data[i + c] * tf + warpedFull.data[i + c] * (1 - tf));
        }
        comp.data[i + 3] = a;
        visibility?.underfill(comp, p, cleanedHead.canvas, warpedFull, ta, ua);
        if (ta <= OPAQUE_ALPHA_ABOVE && a > OPAQUE_ALPHA_ABOVE) underfillPx++;
        if (a > OPAQUE_ALPHA_ABOVE) compOpaquePx++;
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
    if (x1 >= x0 && y1 >= y0) {
      activeCanvas = comp;
      const postStats = measureCoverage(comp);
      const replacedLayer: Layer = {
        ...headFaceLayer,
        takenLayers: unionTakenSources([headFaceLayer.takenLayers, fullFaceLayer.takenLayers]),
        pixels: visibilityCrop(comp, x0, y0, x1 - x0 + 1, y1 - y0 + 1, visibility),
        left: x0,
        top: y0,
        right: x1 + 1,
        bottom: y1 + 1,
        opaquePx: compOpaquePx,
      };
      const copiedLayer = copyDepthMaterial(replacedLayer, [headFaceLayer, fullFaceLayer], (x, y) => {
        const ta = cleanedHead.canvas.data[(Math.floor(y) * resolution + Math.floor(x)) * 4 + 3] / 255;
        const sx = f32(frame.fullK / frame.headK), tx = f32(-(frame.headBox[0] + frame.fullPad) / frame.headK), ty = frame.fullPadTop === 0 && frame.headBox[1] === 0 ? 0 : f32(-(frame.headBox[1] + frame.fullPadTop) / frame.headK);
        return [{ layer: headFaceLayer, x, y, weight: ta }, { layer: fullFaceLayer, x: (x - 0.5 - tx) / sx + 0.5, y: (y - 0.5 - ty) / sx + 0.5, weight: 1 - ta }];
      });
      activeHead = {
        ...head,
        layers: head.layers.map((l) => (l.name === 'face' ? copiedLayer : l)),
      };
      if (underfillPx > 0) {
        underfillNote = `face: head_face_underfill composited full:face under head:face on the head canvas, filling ${underfillPx} transparent px (${rawStats.headOv} / ${fullPx} px, ${(rawStats.cov * 100).toFixed(1)}% -> ${postStats.headOv} / ${fullPx} px, ${(postStats.cov * 100).toFixed(1)}%)`;
      }
    }
  }

  const finalStats = activeCanvas === cleanedHead.canvas ? rawStats : measureCoverage(activeCanvas);
  if (finalStats.cov < HEAD_FACE_COVERAGE_FLOOR) {
    const covStr = `${finalStats.headOv} / ${fullPx} px (${(finalStats.cov * 100).toFixed(1)}%, upper half ${(finalStats.upCov * 100).toFixed(1)}%, lower half ${(finalStats.loCov * 100).toFixed(1)}%)`;
    const floorStr = `${(HEAD_FACE_COVERAGE_FLOOR * 100).toFixed(1)}% (HEAD_FACE_COVERAGE_FLOOR = ${HEAD_FACE_COVERAGE_FLOOR})`;
    const detail =
      headFaceLayer === undefined || headRawOpaquePx < minPx
        ? `${headFaceLayer === undefined ? 'holds no layer "face"' : `holds ${headRawOpaquePx} opaque px (alpha > ${OPAQUE_ALPHA_ABOVE}, below PROPOSE_MIN_PX = ${minPx})`}, covering ${covStr} of the full run's "face" silhouette on the head canvas (${fullOpaqueRunPx} full-run px); at least ${floorStr} is required — the head run omitted the face layer (so config.assemble.head_face_underfill cannot supply a jawline); change config.seethrough.seed and re-run comfy seethrough --config <config.json> (or pass --seed <n>)`
        : `covers ${covStr} of the full run's "face" silhouette on the head canvas (${headRawOpaquePx} head-run px vs ${fullOpaqueRunPx} full-run px) — See-through left bare skin inside the face silhouette transparent; at least ${floorStr} is required — change config.seethrough.seed and re-run comfy seethrough --config <config.json> (or pass --seed <n>), or set "head_face_underfill": true in config.assemble to composite full:face under head:face on the head canvas`;
    refuseIfAny([
      {
        code: 'SEETHROUGH_HEAD_RUN_HOLLOW',
        object: `the head run (${head.source}) layer "face"`,
        detail,
      },
    ]);
  }

  return { head: activeHead, underfillPx, underfillNote };
}

/**
 * The painting in rig space: `PIL.Image.resize(..., LANCZOS)` of its RGB, as
 * an opaque raster. (`src/raster/resize.ts` `lanczos3` is PIL's, bit-exact;
 * with alpha 255 its premultiply round trip is the identity.)
 */
export function sourceInRig(source: Raster, W: number, H: number): Raster {
  const rgb: Raster = { width: source.width, height: source.height, data: new Uint8ClampedArray(source.data) };
  for (let i = 3; i < rgb.data.length; i += 4) rgb.data[i] = 255;
  return resize(rgb, W, H, 'lanczos3');
}

// ---------------------------------------------------------------------------
// step 3 — source projection
// ---------------------------------------------------------------------------

export interface ProjectionStats {
  core: number;
  taken: number;
  refused: number;
  /**
   * Where no layer of the run in front of this one (`frontOf`) owns the
   * pixel (`pixelOwners`): the owner is this layer, one behind it, or none. A
   * pixel of this layer with alpha above 8 is VISIBLE exactly where this is
   * set, and OCCLUDED everywhere else.
   */
  clear: Mask;
  /** The pixels counted in `taken`: the accepted set, cut to the core. */
  takenMask: Mask;
  /** The pixels counted in `core`, and in `refused`; null when the layer has no top-most pixel (both counts 0). A cut splits the counts by these. */
  coreMask: Mask | null;
  refusedMask: Mask | null;
}

/** Finish accepted source RGB near an actually yielded core (#841).
 * The caller freezes the Gaussian footprint before clearing any rim, and passes
 * only the original connected support. Recheck material ownership at the write:
 * a copied sample or another derived piece never inherits the source's acceptance.
 * Alpha and the projection counts are unchanged; the callback records RGB writes.
 */
export function finishYieldedProjection(
  image: Raster, source: Raster, projection: ProjectionStats, footprint: Mask,
  support: Int32Array,
  own: { kept: Mask | null; region: Mask | null; merged: Int32Array; ring: Mask; behind: Int32Array },
  changed?: (pixel: number) => void,
): number {
  let finished = 0;
  for (const p of support) {
    if (footprint.data[p] !== 1 || projection.coreMask?.data[p] !== 1 || projection.takenMask.data[p] !== 1 || projection.refusedMask?.data[p] !== 0 || image.data[p * 4 + 3] < CORE_ALPHA || own.behind[p] < 0) continue;
    if (own.kept?.data[p] === 1 || (own.region !== null && own.region.data[p] !== 1) || own.merged[p] >= 0 || own.ring.data[p] !== 0) continue;
    if (maxDiff(image.data, p * 4, source.data, p * 4) === 0) continue;
    for (let c = 0; c < 3; c++) image.data[p * 4 + c] = source.data[p * 4 + c];
    changed?.(p);
    finished++;
  }
  return finished;
}

function maxDiff(a: Uint8ClampedArray, i: number, b: Uint8ClampedArray, j: number): number {
  return Math.max(Math.abs(a[i] - b[j]), Math.abs(a[i + 1] - b[j + 1]), Math.abs(a[i + 2] - b[j + 2]));
}

/**
 * The plan's rank of each layer of one run (issue #255): the index of the
 * last plan entry that takes the layer from this run, or -1 for a layer no
 * plan entry takes (an `extend_below_crop` layer included: its pixels are
 * copied into another part, and it keeps See-through's depth).
 */
export function planRanks(tags: readonly string[], run: Run, plan: readonly PlanEntry[]): number[] {
  return tags.map((tag) => {
    let r = -1;
    plan.forEach(([, ru, tg], i) => {
      if (ru === run && tg === tag) r = i;
    });
    return r;
  });
}

/**
 * Whether layer `o` of a run is in front of layer `i` of the same run: by the
 * plan when both are planned (`rank` >= 0 for both; the later plan entry is
 * drawn in front), by See-through's depth (the run's own order) otherwise.
 * `rank` null is depth throughout, the reference's rule.
 */
export function frontOf(o: number, i: number, rank: readonly number[] | null): boolean {
  if (rank !== null && rank[o] >= 0 && rank[i] >= 0) return rank[o] > rank[i];
  return o > i;
}

/**
 * Who owns each rig pixel of one run, for projection (issue #255).
 *
 * ⚖️ Invariant: per pixel, the DEPTH owner is the run's top-most layer with
 * alpha >= `CORE_ALPHA` there (-1: none), the reference's rule. When `rank`
 * is given and the depth owner is a planned layer, the owner is instead the
 * planned layer at alpha >= `CORE_ALPHA` there with the greatest rank: where
 * two planned parts both hold a pixel, the one the plan draws in front takes
 * it, whatever See-through's depth says. A depth owner no plan entry takes is
 * kept — the painting there shows a layer the rig does not draw, and no
 * planned part may take it. Where plan and depth agree the owner is the
 * reference's, pixel for pixel.
 */
export function pixelOwners(rigLayers: readonly Raster[], rank: readonly number[] | null): Int32Array {
  const n = rigLayers.length === 0 ? 0 : rigLayers[0].width * rigLayers[0].height;
  const owner = new Int32Array(n).fill(-1);
  for (let p = 0; p < n; p++) {
    let depth = -1;
    let best = -1;
    for (let i = 0; i < rigLayers.length; i++) {
      if (rigLayers[i].data[p * 4 + 3] < CORE_ALPHA) continue;
      depth = i;
      if (rank !== null && rank[i] >= 0 && (best < 0 || rank[i] > rank[best])) best = i;
    }
    owner[p] = rank !== null && depth >= 0 && rank[depth] >= 0 ? best : depth;
  }
  return owner;
}

/**
 * Step 3, over one run's layers in draw order. Modifies each rig layer's
 * colour in place and returns its counts.
 *
 * ⚖️ Invariant: a layer's CORE is where it is the pixel's owner
 * (`pixelOwners`: the top-most `alpha >= 250` layer of its own run, or, with
 * `rank`, the planned one the plan draws in front — issue #255, not in the
 * reference, which is the same wherever plan and depth agree), eroded by a
 * 5x5 square. Inside the core, the pixels
 * that agree with the painting (max channel difference <= `DRIFT_LIMIT`),
 * closed by 5x5 and cut back to the core — and, for the head run, kept
 * `HEAD_WINDOW_INSET` pixels inside the head crop — are the ACCEPTED set. The
 * colour becomes `w * painting + (1 - w) * layer`, truncated, with `w` the
 * accepted set blurred by a Gaussian of sigma 1 and zeroed outside the core;
 * outside the core nothing changes, alpha never changes, and occluded pixels
 * keep See-through's synthesis. `core`, `taken` (accepted) and `refused` (core
 * pixels over the drift limit, before closing) are counted.
 * (`assemble_parts.py` `main`, the per-run loop.)
 *
 * With `rule: 'visible'` (NOT in the reference) the core is the top-most
 * `alpha >= 250` set less every pixel within the 5x5 square of a pixel where a
 * layer in front of it (`frontOf`) is the owner — the erosion kept only along a rim with
 * a neighbour in front, where the painting's pixel may be that neighbour's
 * edge. Every other step is the same. Fringe pixels (alpha below 250) are not
 * projected under either rule: the painting there is this layer blended with
 * what is behind it.
 *
 * Both rules return `clear` (no layer in front of this one, by `frontOf`, is the owner) and `takenMask`, the
 * masks the part counts in `parts.json` are derived from; `takenMask` is a
 * subset of the top-most set, and so of `clear`. Issue #637's optional `keep`
 * masks mark own-layer art under a subset set's actual cover (alpha above 8);
 * those pixels are occluded, outside every projection core, and never recoloured.
 */
export function projectSource(rigLayers: Raster[], srcr: Raster, frame: Frame, run: Run, rule: ProjectRule = DEFAULT_PROJECT_RULE, rank: readonly number[] | null = null, keep: ReadonlyArray<Mask | null> | null = null, changed?: (layer: number, rigPixel: number) => void, observeOwners?: (owner: ArrayLike<number>) => void, visibility?: PartVisibility): ProjectionStats[] {
  const { W, H } = frame;
  const owner = pixelOwners(rigLayers, rank);
  observeOwners?.(owner);
  const inFront = (o: number, i: number): boolean => frontOf(o, i, rank);
  let win: Mask | null = null;
  if (run === 'head') {
    win = newMask(W, H);
    const [bx0, by0, bx1, by1] = frame.headBox;
    const x0 = Math.max(0, Math.trunc(bx0 * frame.S) + HEAD_WINDOW_INSET);
    const y0 = Math.max(0, Math.trunc(by0 * frame.S) + HEAD_WINDOW_INSET);
    const x1 = Math.min(W, Math.trunc(bx1 * frame.S) - HEAD_WINDOW_INSET);
    const y1 = Math.min(H, Math.trunc(by1 * frame.S) - HEAD_WINDOW_INSET);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) win.data[y * W + x] = 1;
  }
  return rigLayers.map((r, i) => {
    const top = newMask(W, H);
    const clear = newMask(W, H);
    const takenMask = newMask(W, H);
    let anyTop = false;
    for (let p = 0; p < W * H; p++) {
      if (keep?.[i]?.data[p] !== 1 && (owner[p] === -1 || owner[p] === i || !inFront(owner[p], i))) clear.data[p] = 1;
      if (keep?.[i]?.data[p] !== 1 && owner[p] === i && r.data[p * 4 + 3] >= CORE_ALPHA) {
        top.data[p] = 1;
        anyTop = true;
      }
    }
    if (!anyTop) return { core: 0, taken: 0, refused: 0, clear, takenMask, coreMask: null, refusedMask: null };
    let core: Mask;
    if (rule === 'core') core = erode(top, CORE_KERNEL);
    else {
      const front = newMask(W, H);
      for (let p = 0; p < W * H; p++) if (owner[p] >= 0 && owner[p] !== i && inFront(owner[p], i)) front.data[p] = 1;
      const rim = dilate(front, CORE_KERNEL);
      core = newMask(W, H);
      for (let p = 0; p < W * H; p++) if (top.data[p] === 1 && rim.data[p] === 0) core.data[p] = 1;
    }
    const ok = newMask(W, H);
    const refusedMask = newMask(W, H);
    let coreN = 0;
    let refused = 0;
    for (let p = 0; p < W * H; p++) {
      if (core.data[p] === 0) continue;
      coreN++;
      if (maxDiff(r.data, p * 4, srcr.data, p * 4) <= DRIFT_LIMIT) ok.data[p] = 1;
      else {
        refused++;
        refusedMask.data[p] = 1;
      }
    }
    const closed = morphClose(ok, CORE_KERNEL);
    const okf = newFloatImage(W, H, 1);
    let taken = 0;
    for (let p = 0; p < W * H; p++) {
      const v = closed.data[p] === 1 && core.data[p] === 1 && (win === null || win.data[p] === 1) ? 1 : 0;
      okf.data[p] = v;
      takenMask.data[p] = v;
      taken += v;
    }
    const blurred = gaussianBlur(okf, FEATHER_SIGMA);
    for (let p = 0; p < W * H; p++) {
      if (core.data[p] === 0) continue;
      const w = blurred.data[p];
      const rest = f32(1 - w);
      let different = false;
      for (let c = 0; c < 3; c++) {
        const v = f32(f32(w * srcr.data[p * 4 + c]) + f32(rest * r.data[p * 4 + c]));
        const next = Math.trunc(v < 0 ? 0 : v > 255 ? 255 : v);
        different ||= next !== r.data[p * 4 + c];
        r.data[p * 4 + c] = next;
      }
      if (w !== 0) visibility?.painting(r, p, 'rgb', rest !== 0);
      if (different) changed?.(i, p);
    }
    return { core: coreN, taken, refused, clear, takenMask, coreMask: core, refusedMask };
  });
}

// ---------------------------------------------------------------------------
// step 4 — merge below the head crop
// ---------------------------------------------------------------------------

/**
 * The pixels of `extra` (a full-run layer in rig space) that continue `part`
 * below the crop line.
 *
 * ⚖️ Invariant: the result is every 8-connected component of `extra`'s
 * `alpha > 8` pixels at or below row `headBottom` that has a pixel in rows
 * `headBottom .. headBottom + 5` within `CROP_SEED_COLUMNS` columns of a column
 * where `part` has alpha above 128 on row `headBottom - 2`. Whole components,
 * so a long lock keeps its own outline to the tip. Empty when `part` does not
 * reach the line or `extra` has nothing below it.
 * (`assemble_parts.py` `below_crop`.)
 */
export function belowCrop(part: Raster, extra: Raster, headBottom: number): Mask {
  const { width: W, height: H } = part;
  const sel = newMask(W, H);
  const below = newMask(W, H);
  let anyBelow = false;
  for (let y = Math.max(0, headBottom); y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (extra.data[(y * W + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE) {
        below.data[y * W + x] = 1;
        anyBelow = true;
      }
    }
  }
  const probe = headBottom - CROP_PROBE_ROWS;
  const near = new Uint8Array(W);
  let anyCol = false;
  for (let x = 0; x < W; x++) {
    if (part.data[(probe * W + x) * 4 + 3] > CROP_PROBE_ALPHA) {
      anyCol = true;
      for (let c = Math.max(0, x - CROP_SEED_COLUMNS); c <= Math.min(W - 1, x + CROP_SEED_COLUMNS); c++) near[c] = 1;
    }
  }
  if (!anyCol || !anyBelow) return sel;
  const cc = connectedComponents(below, 8);
  const chosen = new Uint8Array(cc.count);
  for (let y = Math.max(0, headBottom); y < Math.min(H, headBottom + CROP_SEED_ROWS); y++) {
    for (let x = 0; x < W; x++) {
      const l = cc.labels[y * W + x];
      if (l > 0 && near[x] === 1) chosen[l] = 1;
    }
  }
  for (let p = 0; p < W * H; p++) if (chosen[cc.labels[p]] === 1 && extra.data[p * 4 + 3] > 0) sel.data[p] = 1;
  return sel;
}

/** The declared crop rectangle, in rig pixels; the legacy inset bottom is separate. */
export function cropBounds(frame: Pick<Frame, 'headBox' | 'S'>): [number, number, number, number] {
  return frame.headBox.map(v => v * frame.S) as [number, number, number, number];
}

/** Copy full-run alpha >= 128 only where pixel centres lie outside the half-open crop. */
export function beyondCrop(extra: Raster, box: readonly number[], edges: readonly CropEdge[]): Mask {
  const sel = newMask(extra.width, extra.height);
  const [left, top, right, bottom] = box;
  for (let y = 0; y < extra.height; y++) for (let x = 0; x < extra.width; x++) {
    const p = y * extra.width + x;
    if (extra.data[p * 4 + 3] < 128) continue;
    const cx = x + 0.5, cy = y + 0.5;
    if (edges.some(edge => edge === 'left' ? cx < left : edge === 'right' ? cx >= right : edge === 'top' ? cy < top : cy >= bottom)) sel.data[p] = 1;
  }
  return sel;
}

/** Keep the original merge byte-for-byte when no explicit edge is declared. */
function mergeCropEntries(part: Raster, extras: Raster[], front: Mask, srcr: Raster, frame: Frame, entries: Extend[], trace: MergeTrace, changed: (rigPixel: number, stage: 'extend' | 'growRim') => void): number {
  if (entries.every(e => e.edges === undefined)) return mergeBelowCrop(part, extras, front, srcr, frame.headBottom, trace, changed);
  let merged = 0;
  entries.forEach((entry, e) => {
    if (entry.edges === undefined) {
      const local: MergeTrace = { from: new Int32Array(part.width * part.height).fill(-1), ring: newMask(part.width, part.height) };
      merged = mergeBelowCrop(part, [extras[e]], front, srcr, frame.headBottom, local, changed);
      for (let p = 0; p < local.from.length; p++) if (local.from[p] >= 0) { trace.from[p] = e; trace.ring.data[p] = local.ring.data[p]; }
      trace.lastSel = local.lastSel;
      trace.lastRing = local.lastRing;
      return;
    }
    const sel = beyondCrop(extras[e], cropBounds(frame), entry.edges);
    merged = 0;
    for (let p = 0; p < sel.data.length; p++) {
      if (sel.data[p] === 0) continue;
      if (!rgbaEqual(part.data, p * 4, extras[e].data, p * 4)) changed(p, 'extend');
      part.data.set(extras[e].data.subarray(p * 4, p * 4 + 4), p * 4);
      trace.from[p] = e;
      trace.ring.data[p] = 0;
      merged++;
    }
    trace.lastSel = sel;
    trace.lastRing = newMask(part.width, part.height);
  });
  return merged;
}

/** Informational line registered by the authoring rule ledger. */
export const CROP_CLIPPED_LINE = 'ASSEMBLE_CROP_CLIPPED';

/** Name uncovered full-run support outside each head part's crop; no raster writes. */
export function cropClippedLines(plan: readonly PlanEntry[], extend: readonly Extend[], rigOf: (run: Run, tag: string) => Raster | null, frame: Frame): string[] {
  const lines: string[] = [];
  const box = cropBounds(frame);
  const covered = planCoverage(plan, extend, (run, tag) => rigOf(run, tag)!, frame.headBottom, box);
  for (const [name, run, tag] of plan) {
    if (run !== 'head') continue;
    const extra = rigOf('full', tag), part = rigOf('head', tag);
    if (extra === null || part === null) continue;
    const legacy = belowCrop(part, extra, frame.headBottom);
    const counts: Record<CropEdge, number> = { left: 0, right: 0, top: 0, bottom: 0 };
    let total = 0, legacyPx = 0;
    for (let y = 0; y < extra.height; y++) for (let x = 0; x < extra.width; x++) {
      const p = y * extra.width + x;
      if (extra.data[p * 4 + 3] < 128 || covered[p] === 1) continue;
      const edges: CropEdge[] = [];
      if (x + 0.5 < box[0]) edges.push('left');
      if (x + 0.5 >= box[2]) edges.push('right');
      if (y + 0.5 < box[1]) edges.push('top');
      if (y + 0.5 >= box[3]) edges.push('bottom');
      if (edges.length === 0) continue;
      total++;
      for (const edge of edges) counts[edge]++;
      if (legacy.data[p] === 1) legacyPx++;
    }
    if (total > 0) lines.push(`  ${CROP_CLIPPED_LINE}: part "${name}" (full:${tag}) has ${total} uncovered px at alpha >= 128 outside the head crop; edges ${Object.entries(counts).filter(([, n]) => n > 0).map(([e, n]) => `${e} ${n}`).join(', ')}; legacy extend_below_crop selects ${legacyPx}/${total} (bottom seeded components only; side/top require explicit edges)`);
  }
  return lines;
}

/**
 * Close the half-pixel seam round a merged-in piece: the full run's silhouette
 * is a few pixels narrower than the painting, and a renderer's sub-pixel
 * resample shows the layer beneath along that edge.
 *
 * ⚖️ Invariant: the RING is the 3x3 dilation of `sel`'s `alpha >= 250` pixels,
 * restricted to pixels where `part` has alpha below 250, the painting is not
 * near-white (min channel <= 235) and no later plan part covers
 * (`front`, alpha >= 128). Every ring pixel takes the painting's colour at
 * alpha 255, so the flat composite there equals the painting; the count is
 * returned. Nothing changes when `sel` is empty. When `touched` is given,
 * every ring pixel written is set in it.
 * (`assemble_parts.py` `grow_rim`.)
 */
export function growRim(part: Raster, sel: Mask, srcr: Raster, front: Mask | null, touched?: Mask): number {
  const { width: W, height: H } = part;
  const core = newMask(W, H);
  let anySel = false;
  for (let p = 0; p < W * H; p++) {
    if (sel.data[p] === 1) {
      anySel = true;
      if (part.data[p * 4 + 3] >= CORE_ALPHA) core.data[p] = 1;
    }
  }
  if (!anySel) return 0;
  const ring = dilate(core, 3);
  let grown = 0;
  for (let p = 0; p < W * H; p++) {
    if (ring.data[p] === 0 || part.data[p * 4 + 3] >= CORE_ALPHA) continue;
    const s = p * 4;
    if (Math.min(srcr.data[s], srcr.data[s + 1], srcr.data[s + 2]) > NEAR_WHITE_MIN) continue;
    if (front !== null && front.data[p] === 1) continue;
    part.data[s] = srcr.data[s];
    part.data[s + 1] = srcr.data[s + 1];
    part.data[s + 2] = srcr.data[s + 2];
    part.data[s + 3] = 255;
    if (touched !== undefined) touched.data[p] = 1;
    grown++;
  }
  return grown;
}

/**
 * Step 4 for one part. Modifies `part` in place and returns `merged_px`.
 *
 * ⚖️ Invariant: for each `extend_below_crop` entry naming this part, the
 * `belowCrop` pixels are copied from the extend layer (colour and alpha), then
 * `growRim` closes their seam against the later plan parts. `merged_px` is the
 * copied pixels plus the ring of the LAST such entry — the reference assigns
 * rather than adds, and that is kept (a part with one entry, the only case the
 * reference's corpus has, is unaffected).
 *
 * When `trace` is given, every pixel an entry wrote (copied or ring) has
 * `trace.from` set to that entry's index in `extras`, a later entry
 * overwriting an earlier one — the layer whose run says whether the pixel is
 * visible — and `trace.ring` set when the last write was the ring's.
 */
export function mergeBelowCrop(part: Raster, extras: Raster[], front: Mask, srcr: Raster, headBottom: number, trace?: MergeTrace, changed?: (rigPixel: number, stage: 'extend' | 'growRim') => void): number {
  let merged = 0;
  extras.forEach((extra, e) => {
    const sel = belowCrop(part, extra, headBottom);
    let copied = 0;
    for (let p = 0; p < sel.data.length; p++) {
      if (sel.data[p] === 0) continue;
      copied++;
      if (!rgbaEqual(part.data, p * 4, extra.data, p * 4)) changed?.(p, 'extend');
      part.data.set(extra.data.subarray(p * 4, p * 4 + 4), p * 4);
      if (trace !== undefined) {
        trace.from[p] = e;
        trace.ring.data[p] = 0;
      }
    }
    const ring = newMask(part.width, part.height);
    merged = copied + growRim(part, sel, srcr, front, ring);
    if (trace !== undefined) {
      trace.lastSel = sel;
      trace.lastRing = ring;
      for (let p = 0; p < ring.data.length; p++) {
        if (ring.data[p] === 1) {
          changed?.(p, 'growRim');
          trace.from[p] = e;
          trace.ring.data[p] = 1;
        }
      }
    }
  });
  return merged;
}

/** Which extend entry last wrote each pixel (-1: none), and whether that write was the ring's. */
export interface MergeTrace {
  from: Int32Array;
  ring: Mask;
  /**
   * The last entry's copied pixels and its ring: `merged_px` is their two
   * counts added (the reference assigns per entry), so a cut splits it by
   * where these lie. Absent when no entry ran.
   */
  lastSel?: Mask;
  lastRing?: Mask;
}

export interface VisibilityCounts {
  visible_px: number;
  occluded_px: number;
  visible_not_projected_px: number;
  /** The part's projected pixels, the part layer's and any a merge copied in. */
  projected: number;
}

/**
 * The visibility counts of one part, from the masks its pixels were made
 * with, refusing — as a bug, not a report — when they do not add up.
 *
 * ⚖️ Invariant: `opaque` is the part's `alpha > 8` pixels; `visible` the pixels
 * set in `visible`; `occluded` the opaque pixels NOT set in it; `projected` the
 * pixels set in `projected`. Required: `visible + occluded = opaque` (so every
 * visible pixel is opaque) and every projected pixel is visible;
 * `visible_not_projected = visible - projected`. The assembler builds
 * `visible` as the opaque pixels no later layer of their run is in front of,
 * and `projected` as the accepted set of `projectSource`, so both hold by
 * construction and a refusal here names a mask that escaped its definition.
 */
export function visibilityCounts(object: string, part: Raster, visible: Mask, projected: Mask): VisibilityCounts {
  const n = part.width * part.height;
  let opaque = 0;
  let vis = 0;
  let occ = 0;
  let proj = 0;
  let projHidden = 0;
  for (let p = 0; p < n; p++) {
    const o = part.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE;
    if (o) opaque++;
    if (visible.data[p] === 1) vis++;
    else if (o) occ++;
    if (projected.data[p] === 1) {
      proj++;
      if (visible.data[p] !== 1) projHidden++;
    }
  }
  const problems: Problem[] = [];
  if (vis + occ !== opaque) {
    problems.push({
      code: 'ASSEMBLE_COUNTS_ADD_UP',
      object,
      detail: `visible ${vis} + occluded ${occ} = ${vis + occ}, opaque (alpha above ${OPAQUE_ALPHA_ABOVE}) ${opaque}; equal is required — the visible mask holds ${vis + occ - opaque} pixel(s) that are not opaque (a bug in the assembler, not in the inputs)`,
    });
  }
  if (projHidden > 0) {
    problems.push({
      code: 'ASSEMBLE_COUNTS_ADD_UP',
      object,
      detail: `${projHidden} of ${proj} projected pixel(s) are not visible; projected <= visible, pixel by pixel, is required — a pixel a later layer covers was taken from the painting (a bug in the assembler, not in the inputs)`,
    });
  }
  refuseIfAny(problems);
  return { visible_px: vis, occluded_px: occ, visible_not_projected_px: vis - proj, projected: proj };
}

/** Reuse assembly's rig-sized painting only when its alpha is fully opaque.
 * Transparent inputs retain source-over-white before the Lanczos resize. */
export function sourceSupportFigure(source: Raster, width: number, height: number, opaquePainting?: Raster): Mask {
  let painting = opaquePainting;
  for (let p = 3; painting !== undefined && p < source.data.length; p += 4) if (source.data[p] !== 255) painting = undefined;
  if (painting === undefined) {
    const white = newRaster(source.width, source.height);
    for (let p = 0; p < source.width * source.height; p++) {
      const alpha = source.data[p * 4 + 3] / 255;
      for (let c = 0; c < 3; c++) white.data[p * 4 + c] = Math.round(source.data[p * 4 + c] * alpha + 255 * (1 - alpha));
      white.data[p * 4 + 3] = 255;
    }
    painting = sourceInRig(white, width, height);
  }
  const painted = paintedFigure(painting), figure = figureSilhouette(painting, painted);
  for (let p = 0; p < painted.length; p++) figure.data[p] &= painted[p];
  return figure;
}

// ---------------------------------------------------------------------------
// step 5 — seam override
// ---------------------------------------------------------------------------

/**
 * The figure, as a mask over the rig: the pixels whose colour differs from
 * the median colour of the painting's outer `SILHOUETTE_BORDER`-pixel ring by
 * more than `SILHOUETTE_LIMIT` (max channel), opened twice by a 3x3 square
 * (erode twice, dilate twice) to drop edge noise, with every enclosed hole
 * filled — so a white blouse inside the figure's outline is figure, and the
 * white page round it is not. Computed once, from the painting alone.
 *
 * This is NOT in the reference. It is the input of `seamRule: 'silhouette'`.
 */
export function figureSilhouette(srcr: Raster, painted = paintedFigure(srcr)): Mask {
  const { width: W, height: H } = srcr;
  const fig = newMask(W, H);
  fig.data.set(painted);
  const opened = dilate(dilate(erode(erode(fig, 3), 3), 3), 3);
  return fillHoles(opened);
}

/**
 * `figureSilhouette`'s own per-pixel test, before its opening and its hole
 * fill: 1 where the painting (rig-sized) differs from the median colour of its
 * outer `SILHOUETTE_BORDER`-pixel ring by more than `SILHOUETTE_LIMIT` (max
 * channel). `figureSilhouette` opens and fills this mask; `measurePinholes`
 * (issue #944) reads it as it is, so a pixel the painting shows as ground
 * (between arm and body, between the legs, inside a hair loop) is never
 * "painted".
 */
export function paintedFigure(srcr: Raster): Uint8Array {
  const { width: W, height: H } = srcr;
  const ring: number[][] = [[], [], []];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (y >= SILHOUETTE_BORDER && y < H - SILHOUETTE_BORDER && x >= SILHOUETTE_BORDER && x < W - SILHOUETTE_BORDER) continue;
      for (let c = 0; c < 3; c++) ring[c].push(srcr.data[(y * W + x) * 4 + c]);
    }
  }
  const median = ring.map((v) => {
    const s = [...v].sort((a, b) => a - b);
    const n = s.length;
    return n % 2 === 1 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  });
  const painted = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) {
    const d = Math.max(...[0, 1, 2].map((c) => Math.abs(srcr.data[p * 4 + c] - median[c])));
    if (d > SILHOUETTE_LIMIT) painted[p] = 1;
  }
  return painted;
}

/**
 * Issue #996: the share of the border ring that `paintedFigure`'s own one-colour
 * test reads as figure — the ring's pixels (the outer `SILHOUETTE_BORDER` rig
 * pixels) whose `paintedFigure` value is 1, over the ring's pixel count. A plain
 * ground reads near 0; a ground of many colours, or a figure crossing the
 * border, reads more.
 */
export function groundRingShare(srcr: Raster, painted = paintedFigure(srcr)): number {
  const { width: W, height: H } = srcr;
  let ring = 0;
  let figure = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (y >= SILHOUETTE_BORDER && y < H - SILHOUETTE_BORDER && x >= SILHOUETTE_BORDER && x < W - SILHOUETTE_BORDER) continue;
      ring++;
      figure += painted[y * W + x];
    }
  }
  return ring === 0 ? 0 : figure / ring;
}

/**
 * Share of the border ring that paintedFigure's own one-colour test reads as figure. Plain grounds measured at most 0.001 and the busy fixtures 0.464; 0.02 sits near the geometric middle of that gap, an order of magnitude from each side. A figure crossing the border counts too, so the WARN names both causes and leaves the ground as declared.
 */
export const GROUND_RING_SHARE_LIMIT = 0.02;

/**
 * Issue #996: the WARN for a ground declared or defaulted `plain` whose border ring
 * is not one colour (more than {@link GROUND_RING_SHARE_LIMIT} of it reads as
 * figure). Report-level only: it never changes the ground and never refuses. Null
 * when the ground is declared `busy` or the share is at or under the limit, and under
 * `project: core`: only the visible rule's paintingEdges reads the ground, so under
 * core the declaration changes nothing and there is nothing to warn about.
 */
export function groundWarning(share: number, ground: Ground | undefined, rule: ProjectRule): Problem | null {
  if (rule !== 'visible' || (ground ?? DEFAULT_GROUND) !== 'plain' || share <= GROUND_RING_SHARE_LIMIT) return null;
  const pct = (100 * share).toFixed(1);
  return { code: 'ASSEMBLE_GROUND_PLAIN', object: 'config.assemble.ground', detail: `${pct} % of the border ring is not one colour: either the ground is not plain or the figure crosses the border; if it is the ground, declare assemble.ground: busy` };
}

export interface PlacedPart {
  /** Verified edited PNG bytes; emit verbatim rather than encoding image again. */
  encodedBytes?: Uint8Array;
  depthImage?: Raster;
  /** Issue #1473: the per-texel source-state map, written as `record.source_state_map.image`; present exactly when that is. */
  sourceStates?: Raster;
  record: PartRecord;
  image: Raster;
}

/** The seam pass's view of a stack of parts, before anything is recoloured (`seamCandidates`). */
export interface SeamCandidates {
  /** Per rig pixel: the index of the top-most part with alpha above 0 there, or -1. */
  top: Int32Array;
  /** Per rig pixel: the index of the top-most part with alpha >= `CORE_ALPHA` there, or -1. */
  holder: Int32Array;
  /** Per rig pixel: 1 where the seam rule admits the pixel as a candidate (`seamOverride`'s invariant). */
  cand: Uint8Array;
}

/**
 * The candidates of the seam pass over `parts` in draw order, exactly as
 * `seamOverride` defines them (its invariant): the flat composite on white,
 * in float as the reference composites; a candidate differs from the
 * painting by more than `SEAM_LIMIT` (max channel), is covered by some part
 * (alpha > 0) and is admitted by the rule. Also returned: which part is the
 * top-most cover of each pixel, and which is the top-most at alpha >=
 * `CORE_ALPHA` — the part that holds the pixel.
 */
export function seamCandidates(parts: PlacedPart[], srcr: Raster, rule: SeamRule, silhouette: Mask | null): SeamCandidates {
  const { width: W, height: H } = srcr;
  const top = new Int32Array(W * H).fill(-1);
  const holder = new Int32Array(W * H).fill(-1);
  const can = new Float64Array(W * H * 3).fill(255);
  parts.forEach(({ record: p, image }, i) => {
    for (let y = 0; y < p.h; y++) {
      for (let x = 0; x < p.w; x++) {
        const s = (y * p.w + x) * 4;
        const d = (p.y + y) * W + p.x + x;
        const alpha = image.data[s + 3];
        if (alpha > 0) top[d] = i;
        if (alpha >= CORE_ALPHA) holder[d] = i;
        const a = f32(alpha / 255);
        const one = f32(1 - a);
        for (let c = 0; c < 3; c++) can[d * 3 + c] = can[d * 3 + c] * one + f32(image.data[s + c] * a);
      }
    }
  });
  const cand = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) {
    if (top[p] < 0) continue;
    const s = p * 4;
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(can[p * 3 + c] - srcr.data[s + c]));
    if (!(d > SEAM_LIMIT)) continue;
    const painted = Math.min(srcr.data[s], srcr.data[s + 1], srcr.data[s + 2]) <= NEAR_WHITE_MIN;
    const admitted = rule === 'near-white' ? painted : painted || (silhouette !== null && silhouette.data[p] === 1);
    if (admitted) cand[p] = 1;
  }
  return { top, holder, cand };
}

/** Pixels of one part's fringe that `pushBackFringe` cleared, counted by the part that holds them. */
export interface FringePushed {
  /** The part drawn beneath, at alpha >= `CORE_ALPHA`, that the painting shows there. */
  part: string;
  px: number;
}

/** The art mask the contour mesher reads (alpha above 8), and its 4-connected islands. */
function artIslands(image: Raster): { labels: Int32Array; count: number; core: Uint8Array; area: Int32Array } {
  const n = image.width * image.height;
  const art = newMask(image.width, image.height);
  for (let q = 0; q < n; q++) if (image.data[q * 4 + 3] > OPAQUE_ALPHA_ABOVE) art.data[q] = 1;
  const cc = connectedComponents(art, 4);
  const core = new Uint8Array(cc.count);
  const area = new Int32Array(cc.count);
  for (let q = 0; q < n; q++) {
    const l = cc.labels[q];
    if (l === 0) continue;
    area[l]++;
    if (image.data[q * 4 + 3] >= CORE_ALPHA) core[l] = 1;
  }
  return { labels: cc.labels, count: cc.count, core, area };
}

/** One pixel `pushBackFringe` cleared: its index in the part's box, its RGBA before, its holder's index in the stack, and whether it is still clear. */
interface Cleared {
  q: number;
  rgba: number[];
  h: number;
  on: boolean;
}

/**
 * `pushBackFringe`'s after-step on one part: clearing a fringe never splits
 * an island of the part's art. The art is the contour mesher's reading —
 * alpha above 8, 4-connected (`src/contour.ts`, `CONTOUR_ONE_ISLAND`) — and
 * the islands before the clearing are the part's islands with every cleared
 * pixel put back.
 *
 * ⚖️ Invariant: afterwards every island the part had before is at most one
 * island. Where the clearing left one in several pieces, the largest piece
 * (by area; the first in scan order on a tie) stays, and each other piece is
 * either
 * - a CRUMB — every pixel below `CORE_ALPHA`, and every pixel either held
 *   by some part at alpha >= `CORE_ALPHA` (`holderAt` >= 0) or not covering
 *   (alpha <= `COVERED_ALPHA`), so clearing it uncovers nothing — which is
 *   cleared too: a piece of the same fringe, cut off from its part. Its
 *   pixels are counted against the holder of the first cleared pixel beside
 *   it, the clearing that cut it off; or
 * - anything else (it holds a pixel at alpha >= `CORE_ALPHA`, or a covering
 *   pixel nothing holds), in which case every cleared pixel 4-adjacent to it
 *   is put back as it was.
 * Repeated until no island is split: the pieces were joined only through
 * cleared pixels, and each round clears a crumb or puts a pixel back, so the
 * loop ends.
 * So the part's island count never rises, and `CONTOUR_ONE_ISLAND` reads
 * the islands it read before. Without the bridge put back, the clearing cut a
 * 7 px piece of opaque art off demo's `sleeves` (the pull request that added
 * this step); a fringe cleared along a long edge leaves a crumb wherever the
 * edge was two pixels wide, and selftest `AS47` plants both.
 */
function keepArtWhole(part: PlacedPart, cleared: Cleared[], holderAt: (q: number) => number): void {
  if (cleared.length === 0) return;
  const { image } = part;
  const { width: w, height: h } = image;
  const n = w * h;
  const whole: Raster = { width: w, height: h, data: new Uint8ClampedArray(image.data) };
  for (const c of cleared) whole.data.set(c.rgba, c.q * 4);
  const before = artIslands(whole);
  for (;;) {
    const after = artIslands(image);
    // Per piece: its island before, and whether it is a crumb; per island before: its pieces and the largest.
    const islandOf = new Int32Array(after.count).fill(-1);
    const crumb = new Uint8Array(after.count).fill(1);
    const pieces = new Int32Array(before.count);
    const largest = new Int32Array(before.count).fill(-1);
    for (let q = 0; q < n; q++) {
      const l = after.labels[q];
      if (l === 0) continue;
      if (islandOf[l] < 0) {
        const b = before.labels[q];
        islandOf[l] = b;
        pieces[b]++;
        if (largest[b] < 0 || after.area[l] > after.area[largest[b]]) largest[b] = l;
      }
      const a = image.data[q * 4 + 3];
      if (a >= CORE_ALPHA || (a > COVERED_ALPHA && holderAt(q) < 0)) crumb[l] = 0;
    }
    const split = (l: number): boolean => l > 0 && pieces[islandOf[l]] > 1 && largest[islandOf[l]] !== l;
    const beside = (c: Cleared): number[] => {
      const x = c.q % w;
      const y = (c.q - x) / w;
      return [x > 0 ? c.q - 1 : -1, x < w - 1 ? c.q + 1 : -1, y > 0 ? c.q - w : -1, y < h - 1 ? c.q + w : -1].filter((m) => m >= 0 && split(after.labels[m])).map((m) => after.labels[m]);
    };
    // A crumb is counted against the holder of the first cleared pixel beside it: the clearing that cut it off.
    const cutBy = new Int32Array(after.count).fill(-1);
    for (const c of cleared) if (c.on) for (const l of beside(c)) if (crumb[l] === 1 && cutBy[l] < 0) cutBy[l] = c.h;
    for (let l = 1; l < after.count; l++) if (cutBy[l] < 0) crumb[l] = 0;
    const restore = cleared.filter((c) => c.on && beside(c).some((l) => crumb[l] === 0));
    let changed = 0;
    for (let q = 0; q < n; q++) {
      const l = after.labels[q];
      if (!split(l) || crumb[l] === 0) continue;
      cleared.push({ q, rgba: Array.from(image.data.subarray(q * 4, q * 4 + 4)), h: cutBy[l], on: true });
      image.data.fill(0, q * 4, q * 4 + 4);
      changed++;
    }
    for (const c of restore) {
      image.data.set(c.rgba, c.q * 4);
      c.on = false;
      changed++;
    }
    if (changed === 0) break;
  }
}

/**
 * Step 4b (issue #119), over every part in draw order, before the seam
 * override. Issue #637's optional `keep` masks protect own-layer art under a set cover.
 * Modifies the part images in place and returns, per part, the
 * pixels it cleared, by holder.
 *
 * ⚖️ Invariant: a pixel is PUSHED BACK in a part when, over the stack as it
 * stands (`seamCandidates`): (1) the pixel is a seam candidate — the flat
 * composite differs from the painting by more than `SEAM_LIMIT` (max
 * channel) and the seam rule admits it; (2) this part is drawn after the
 * pixel's HOLDER — the top-most part at alpha >= `CORE_ALPHA` there — with
 * alpha above 0, which makes it a fringe (below `CORE_ALPHA`, or it would be
 * the holder) that the seam override, recolouring only at alpha >=
 * `CORE_ALPHA`, cannot reach; and (3) the holder is in the painting's colour
 * — its own RGB within `SEAM_LIMIT` of the painting's (max channel): the
 * painting shows the holder there. Every such pixel becomes transparent (all
 * four channels 0). Then `keepArtWhole` holds each part's art to the islands
 * it had: a crumb the clearing cut off is cleared too, and a cleared bridge
 * to opaque art is put back. No constant is new: (1) and (2) are the seam
 * override's own candidate set and alpha, (3) is the seam override's own
 * limit, applied to the part the pixel falls back to, and the islands are the
 * contour mesher's reading of the art. Where the holder is itself the top
 * cover, nothing is drawn after it and nothing is cleared: a pixel at alpha
 * >= `CORE_ALPHA` is the seam override's, as before.
 *
 * Why (3) asks for the holder's colour: without it a fringe that is too
 * faint rather than the wrong colour — an earring's edge over hair, where the
 * painting shows the earring — is cleared too, and the seam override then
 * paints the earring's colour onto the hair beneath, which moves with the
 * hair: the sliver this rule exists to remove, moved to the other part.
 * Measured on the public examples (the pull request that closed issue #119):
 * without (3) the holders' `seam_override_px` rose from 47 to 617 on demo's
 * `hair_back` and from 20 to 222 on sample's `bottomwear`; with it, and with
 * the crumbs `keepArtWhole` clears, no part's `seam_override_px` moved by
 * more than 1 on either example under either seam rule.
 *
 * Why it is right to clear rather than to recolour: the holder is opaque
 * there, so no pixel loses cover (`COVERED_ALPHA` is below `CORE_ALPHA`) and
 * no uncovered error pixel appears; and the colour the painting shows there
 * belongs to the holder, which moves with the holder's bones. A fringe
 * recoloured to the painting would carry the holder's colour on the part in
 * front, as a translucent rim that leaves the holder when the two move apart.
 *
 * Left alone: a pixel whose stack composites to within `SEAM_LIMIT` of the
 * painting (an anti-aliased edge that is the painting's edge); a fringe no
 * part holds beneath (the figure's outline over the page — nothing would
 * hold the pixel after it); and every pixel at alpha >= `CORE_ALPHA`, which
 * is the seam override's.
 */
export function pushBackFringe(
  parts: PlacedPart[],
  srcr: Raster,
  rule: SeamRule,
  silhouette: Mask | null,
  feathered: ReadonlyArray<Mask | null> | null = null,
  keep: ReadonlyArray<Mask | null> | null = null,
  turnMovingPair: ((a: string, b: string) => boolean) | null = null,
  restored?: (part: number, rigPixel: number) => void,
): FringePushed[][] {
  const { width: W } = srcr;
  const { holder, cand } = seamCandidates(parts, srcr, rule, silhouette);
  const at = (i: number, d: number): number => {
    const p = parts[i].record;
    const x = (d % W) - p.x;
    const y = Math.floor(d / W) - p.y;
    return x >= 0 && x < p.w && y >= 0 && y < p.h ? (y * p.w + x) * 4 : -1;
  };
  /** The holder shows the painting at rig pixel `d`: it exists and its own colour is within `SEAM_LIMIT` of the painting's. */
  const shows = (d: number): boolean => holder[d] >= 0 && maxDiff(parts[holder[d]].image.data, at(holder[d], d), srcr.data, d * 4) <= SEAM_LIMIT;
  /** Per part, every pixel cleared: its index in the part's box, its colour before, its holder, and whether it is still clear. */
  const cleared: Cleared[][] = parts.map(() => []);
  for (let d = 0; d < cand.length; d++) {
    // Every part drawn after the holder is below CORE_ALPHA there, by the holder's definition; when the holder is the top
    // cover itself the loop below has nothing to clear, and the seam override acts on the pixel as before.
    if (cand[d] === 0 || !shows(d)) continue;
    for (let i = holder[d] + 1; i < parts.length; i++) {
      if (feathered?.[i]?.data[d] === 1 || keep?.[i]?.data[d] === 1) continue;
      if (turnMovingPair !== null && turnMovingPair(parts[i].record.name, parts[holder[d]].record.name)) continue;
      const s = at(i, d);
      if (s < 0) continue;
      const img = parts[i].image.data;
      if (img[s + 3] === 0) continue;
      cleared[i].push({ q: s / 4, rgba: Array.from(img.subarray(s, s + 4)), h: holder[d], on: true });
      img.fill(0, s, s + 4);
    }
  }
  parts.forEach((part, i) => keepArtWhole(part, cleared[i], (q) => {
    const d = (part.record.y + Math.floor(q / part.record.w)) * W + part.record.x + (q % part.record.w);
    const h = holder[d];
    return h >= 0 && turnMovingPair !== null && turnMovingPair(part.record.name, parts[h].record.name) ? -1 : h;
  }));
  const counts: Array<Map<number, number>> = parts.map(() => new Map());
  cleared.forEach((list, i) => {
    for (const c of list) {
      if (c.on) counts[i].set(c.h, (counts[i].get(c.h) ?? 0) + 1);
      else restored?.(i, (parts[i].record.y + Math.floor(c.q / parts[i].record.w)) * W + parts[i].record.x + c.q % parts[i].record.w);
    }
  });
  return counts.map((m) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .map(([h, px]) => ({ part: parts[h].record.name, px })),
  );
}

/**
 * Step 5, over every part in plan order. Modifies the part images in place and
 * sets each record's `seam_override_px`.
 *
 * ⚖️ Invariant: over the flat composite of the parts on white (float, as the
 * reference composites), a CANDIDATE is a pixel differing from the painting by
 * more than `SEAM_LIMIT` (max channel) that some part covers (alpha > 0) and
 * that the rule admits — `near-white` (the reference's): the painting's min
 * channel is <= 235; `silhouette`: that, OR the pixel is inside
 * `figureSilhouette` — so a near-white painting pixel is protected only
 * outside the figure, which is the background the reference's guard exists
 * to protect. (Replacing the whiteness test by the silhouette outright was
 * measured and rejected: the opened mask loses figure-edge pixels the
 * whiteness test admits, and error px rose on eight of ten oracle
 * characters — ORACLE_assemble.md.)
 * Each candidate is recoloured to the painting's colour in the TOP-MOST part
 * covering it, and only where that part's alpha is >= 250; alpha never
 * changes. Candidates are chosen once, before any recolouring. Issue #637's
 * optional `keep` masks, indexed by part in rig space, preserve own-layer art
 * under a subset set's actual cover instead of recolouring it to the painting.
 * (`assemble_parts.py` `main`, "5. seam override".)
 */
interface RegionSeamDecisions {
  record?: Map<string, Uint8Array>;
  baseline?: ReadonlyMap<string, Uint8Array>;
  support?: ReadonlyMap<string, Mask>;
}

export function seamOverride(
  parts: PlacedPart[],
  srcr: Raster,
  rule: SeamRule,
  silhouette: Mask | null,
  keep: ReadonlyArray<Mask | null> | null = null,
  turnMovingPair: ((a: string, b: string) => boolean) | null = null,
  written?: (part: number, rigPixel: number) => void,
  decisions?: RegionSeamDecisions,
  visibility?: PartVisibility,
): void {
  const { width: W } = srcr;
  const { top, cand } = seamCandidates(parts, srcr, rule, silhouette);
  const r = (CORE_KERNEL - 1) >> 1;
  parts.forEach(({ record: p, image }, i) => {
    const movingPeers =
      turnMovingPair === null
        ? []
        : parts.map((_, j) => j).filter((j) => j !== i && turnMovingPair(p.name, parts[j].record.name));
    const decided = decisions?.record === undefined ? undefined : new Uint8Array(srcr.width * srcr.height);
    if (decided !== undefined) decisions!.record!.set(p.name, decided);
    const baseline = decisions?.baseline?.get(p.name), support = decisions?.support?.get(p.from);
    let n = 0;
    for (let y = 0; y < p.h; y++) {
      for (let x = 0; x < p.w; x++) {
        const rx = p.x + x;
        const ry = p.y + y;
        const d = ry * W + rx;
        const s = (y * p.w + x) * 4;
        let admitted = !(keep?.[i]?.data[d] === 1 || cand[d] === 0 || top[d] !== i || image.data[s + 3] < CORE_ALPHA);
        if (admitted &&
          movingPeers.some((j) => {
            const pj = parts[j].record;
            const imgJ = parts[j].image.data;
            const x0 = Math.max(pj.x, rx - r);
            const x1 = Math.min(pj.x + pj.w - 1, rx + r);
            const y0 = Math.max(pj.y, ry - r);
            const y1 = Math.min(pj.y + pj.h - 1, ry + r);
            for (let ny = y0; ny <= y1; ny++) {
              for (let nx = x0; nx <= x1; nx++) {
                if (imgJ[((ny - pj.y) * pj.w + (nx - pj.x)) * 4 + 3] > 0) return true;
              }
            }
            return false;
          })
        ) admitted = false;
        if (baseline !== undefined && support !== undefined && support.data[d] === 0) admitted = baseline[d] === 1;
        if (!admitted) continue;
        if (decided !== undefined) decided[d] = 1;
        const different = image.data[s] !== srcr.data[d * 4] || image.data[s + 1] !== srcr.data[d * 4 + 1] || image.data[s + 2] !== srcr.data[d * 4 + 2];
        image.data[s] = srcr.data[d * 4];
        image.data[s + 1] = srcr.data[d * 4 + 1];
        image.data[s + 2] = srcr.data[d * 4 + 2];
        visibility?.painting(image, s / 4, 'rgb');
        if (different) written?.(i, d);
        n++;
      }
    }
    p.seam_override_px = n;
  });
}

// ---------------------------------------------------------------------------
// the recomposite
// ---------------------------------------------------------------------------

export interface RecompositeFigures {
  /** Mean over pixels of the mean-channel |recomposite - painting|. */
  meanAbs: number;
  /** Fraction of pixels whose mean-channel difference is <= `WITHIN_LIMIT`. */
  within: number;
  /** Pixels whose max-channel difference is > `ERROR_LIMIT`. */
  errorPx: number;
  /** Of those, the ones no part covers (no part has alpha above `COVERED_ALPHA`). */
  uncoveredErrorPx: number;
  /** The 8-connected components of the uncovered error pixels: how many there are … */
  holeCount: number;
  /** … and the largest `HOLES_LISTED` of them, largest first (`uncoveredHoles`). */
  holes: RecompositeHole[];
}

/** How many uncovered holes the assemble summary and `parts.json` list, largest first. */
export const HOLES_LISTED = 5;

/** A part beside an uncovered hole: how many of its covered pixels touch the hole. */
export interface HoleBorder {
  part: string;
  px: number;
}

/** One 8-connected component of the uncovered error pixels, in rig pixels (y down, origin top-left). */
export interface RecompositeHole {
  px: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Every part bordering the hole, most border pixels first, then plan order; empty when it borders none. */
  borders: HoleBorder[];
}

/** The parts composited in plan order onto opaque white, as `PIL.Image.alpha_composite` does it. */
export function recomposite(parts: PlacedPart[], W: number, H: number): Raster {
  let can = newRaster(W, H);
  can.data.fill(255);
  for (const { record: p, image } of parts) can = alphaComposite(can, image, p.x, p.y);
  return can;
}

/** Per rig pixel: 1 where some part has alpha above `COVERED_ALPHA`. */
export function coveredMask(parts: PlacedPart[], W: number, H: number): Uint8Array {
  const covered = new Uint8Array(W * H);
  for (const { record: p, image } of parts) {
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (image.data[(y * p.w + x) * 4 + 3] > COVERED_ALPHA) covered[(p.y + y) * W + p.x + x] = 1;
  }
  return covered;
}

/** Per rig pixel: 1 where the recomposite's max-channel difference from the painting is above `ERROR_LIMIT` — and, with `inside` (a scene, issue #242), the pixel is the figure's. */
export function errorMask(can: Raster, srcr: Raster, inside: Uint8Array | null = null, threshold = ERROR_LIMIT): Uint8Array {
  const n = srcr.width * srcr.height;
  const err = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    if (inside !== null && inside[p] === 0) continue;
    let m = 0;
    for (let c = 0; c < 3; c++) m = Math.max(m, Math.abs(can.data[p * 4 + c] - srcr.data[p * 4 + c]));
    if (m > threshold) err[p] = 1;
  }
  return err;
}

/**
 * The uncovered error pixels as holes: every 8-connected component of the
 * pixels whose recomposite differs from the painting by more than
 * `ERROR_LIMIT` (max channel) and that no part covers (alpha above
 * `COVERED_ALPHA`) — the pixels `uncoveredErrorPx` counts, so the components'
 * areas sum to it.
 *
 * ⚖️ Invariant: a hole's box is its pixels' bounding box; its `borders` are
 * the parts with a covered pixel 8-adjacent to one of its pixels, each with
 * the number of such pixels it covers (a pixel two parts cover counts for
 * both), most first and then in plan order. Holes are sorted by area, largest
 * first, then by the box's top row and left column, so the order is a
 * function of the pixels and not of a labelling scan. 8-connectivity is the
 * reference's own for blobs (`cv2.connectedComponentsWithStats(…, 8)` in
 * ghost clean-up): a hole joined only at a corner is one hole.
 *
 * This is not in the reference, whose report stopped at the count. The count
 * cannot say where to look; a box and the parts round it can.
 */
export function uncoveredHoles(can: Raster, srcr: Raster, parts: PlacedPart[], inside: Uint8Array | null = null): { count: number; holes: RecompositeHole[] } {
  const { width: W, height: H } = srcr;
  const covered = coveredMask(parts, W, H);
  const err = errorMask(can, srcr, inside);
  const mask = newMask(W, H);
  for (let p = 0; p < W * H; p++) if (err[p] === 1 && covered[p] === 0) mask.data[p] = 1;
  const cc = connectedComponents(mask, 8);
  const all = cc.stats.slice(1).filter((s) => s.area > 0);
  all.sort((a, b) => b.area - a.area || a.top - b.top || a.left - b.left);
  const listed = all.slice(0, HOLES_LISTED);
  const holes = listed.map((s): RecompositeHole => ({ px: s.area, x: s.left, y: s.top, w: s.width, h: s.height, borders: holeBorders(parts, cc, s, W, H, COVERED_ALPHA) }));
  return { count: all.length, holes };
}

/**
 * The parts bordering one labelled component: every part with a pixel of
 * alpha above `above` 8-adjacent to one of the component's pixels, each with
 * the number of such pixels, most first and then in plan order (a pixel two
 * parts hold counts for both). `uncoveredHoles` reads it at `COVERED_ALPHA`,
 * `measurePinholes` (issue #944) at 0.
 */
export function holeBorders(parts: readonly PlacedPart[], cc: Components, s: Components['stats'][number], W: number, H: number, above: number): HoleBorder[] {
  const borders: HoleBorder[] = [];
  parts.forEach(({ record: p, image }) => {
    let n = 0;
    // A part pixel can touch the hole only inside the hole's box grown by one.
    const x0 = Math.max(p.x, s.left - 1);
    const x1 = Math.min(p.x + p.w - 1, s.left + s.width);
    const y0 = Math.max(p.y, s.top - 1);
    const y1 = Math.min(p.y + p.h - 1, s.top + s.height);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (image.data[((y - p.y) * p.w + (x - p.x)) * 4 + 3] <= above) continue;
        let touches = false;
        for (let dy = -1; dy <= 1 && !touches; dy++) {
          for (let dx = -1; dx <= 1 && !touches; dx++) {
            const u = x + dx;
            const v = y + dy;
            if (u >= 0 && u < W && v >= 0 && v < H && cc.labels[v * W + u] === s.label) touches = true;
          }
        }
        if (touches) n++;
      }
    }
    if (n > 0) borders.push({ part: p.name, px: n });
  });
  // Array.prototype.sort is stable, so equal counts keep plan order.
  borders.sort((a, b) => b.px - a.px);
  return borders;
}

/**
 * The pinholes of the flat parts stack at rest (issue #944): every 8-connected
 * component of the stack's openings — the pixels no part has any alpha at
 * (alpha 0 on every part) that the union of the parts' alpha above 0, its
 * holes filled (`fillHoles`), encloses — of which every pixel is painted
 * (`paintedFigure`: the painting differs from its border ring's median by more
 * than `SILHOUETTE_LIMIT`, `figureSilhouette`'s test without its opening and
 * hole fill). An opening with one pixel the painting shows as ground is a
 * deliberate gap (between arm and body, between the legs, inside a hair loop)
 * and is not a pinhole. No size threshold: one pixel is a pinhole.
 *
 * ⚖️ Invariant: each pinhole is a `RecompositeHole` — its box is its pixels'
 * bounding box, its `borders` the parts with a pixel of alpha above 0
 * 8-adjacent to it (`holeBorders`) — and the list is every pinhole, largest
 * first, then by top row and left column, so the order is a function of the
 * pixels. The painting is the rig-sized one assemble reads (`sourceInRig`).
 */
export function measurePinholes(srcr: Raster, parts: readonly PlacedPart[]): RecompositeHole[] {
  const { width: W, height: H } = srcr;
  const stack = newMask(W, H);
  for (const { record: p, image } of parts) {
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (image.data[(y * p.w + x) * 4 + 3] > 0) stack.data[(p.y + y) * W + p.x + x] = 1;
  }
  const filled = fillHoles(stack);
  const openings = newMask(W, H);
  for (let p = 0; p < W * H; p++) if (filled.data[p] === 1 && stack.data[p] === 0) openings.data[p] = 1;
  const cc = connectedComponents(openings, 8);
  const painted = paintedFigure(srcr);
  const allPainted = new Uint8Array(cc.stats.length).fill(1);
  for (let p = 0; p < W * H; p++) if (cc.labels[p] > 0 && painted[p] === 0) allPainted[cc.labels[p]] = 0;
  const pins = cc.stats.slice(1).filter((s) => s.area > 0 && allPainted[s.label] === 1);
  pins.sort((a, b) => b.area - a.area || a.top - b.top || a.left - b.left);
  return pins.map((s) => ({ px: s.area, x: s.left, y: s.top, w: s.width, h: s.height, borders: holeBorders(parts, cc, s, W, H, 0) }));
}

/**
 * The recomposite's four figures and its holes. With `inside` (a scene, issue
 * #242; {@link sceneFigure}) every one is read over the figure's pixels alone:
 * the mean and the within share are over them, and a pixel outside is neither an
 * error pixel nor a hole's. Without it, over the whole rig, as always.
 */
export function measureRecomposite(can: Raster, srcr: Raster, parts: PlacedPart[], inside: Uint8Array | null = null): RecompositeFigures {
  const { width: W, height: H } = srcr;
  const covered = coveredMask(parts, W, H);
  let sum = 0;
  let within = 0;
  let errorPx = 0;
  let uncoveredErrorPx = 0;
  let read = 0;
  for (let p = 0; p < W * H; p++) {
    if (inside !== null && inside[p] === 0) continue;
    read++;
    let s = 0;
    let m = 0;
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(can.data[p * 4 + c] - srcr.data[p * 4 + c]);
      s += d;
      m = Math.max(m, d);
    }
    const mean = s / 3;
    sum += mean;
    if (mean <= WITHIN_LIMIT) within++;
    if (m > ERROR_LIMIT) {
      errorPx++;
      if (covered[p] === 0) uncoveredErrorPx++;
    }
  }
  const { count, holes } = uncoveredHoles(can, srcr, parts, inside);
  // Over the whole rig `read` is W * H, and the two quotients are the ones they always were.
  return { meanAbs: inside === null ? sum / (W * H) : read === 0 ? 0 : sum / read, within: inside === null ? within / (W * H) : read === 0 ? 0 : within / read, errorPx, uncoveredErrorPx, holeCount: count, holes };
}

/** The figure mask's file name, beside the recomposite (issue #242): `recomposite_rig.png` -> `figure_rig.png`. */
export { FIGURE_MASK_FILE } from './parts.ts';

/**
 * The figure of a scene painting (issue #242): per rig pixel, 1 where any
 * full-run layer — See-through's decomposition of the whole figure, each layer
 * placed on the rig as the stage places it — has alpha above
 * `OPAQUE_ALPHA_ABOVE` (8), the cut this package already reads a layer's
 * painted pixels by (ghost clean-up, the sheets, every part's opaque count).
 * The threshold is that one, not a new one: a pixel no layer paints is the
 * scene's, and a pixel any layer paints is the figure's, by the same rule that
 * says what a layer holds. The head run is not read: it is a crop of the same
 * figure, inside the full run's.
 */
export function sceneFigure(fullRig: readonly Raster[], W: number, H: number): Uint8Array {
  const inside = new Uint8Array(W * H);
  for (const r of fullRig) for (let p = 0; p < W * H; p++) if (r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) inside[p] = 1;
  return inside;
}

/** The figure as an image, the mask `assemble` writes beside the recomposite: opaque white where the figure is, opaque black elsewhere. */
export function figureImage(inside: Uint8Array, W: number, H: number): Raster {
  const r = newRaster(W, H);
  for (let p = 0; p < W * H; p++) {
    const v = inside[p] === 1 ? 255 : 0;
    r.data.set([v, v, v, 255], p * 4);
  }
  return r;
}

/** What a scene declaration says first on each recomposite line (issue #242): where it was read, and the figure's size against the rig's. */
export function scenePhrase(s: SceneRecord, rigPx: number): string {
  return `inside the figure (config.scene: the union of the full run's layers at alpha above ${s.figure_alpha_above}, ${s.figure_px} of ${rigPx} rig px)`;
}

/** The error map's colour for an uncovered error pixel: no part is there, so the page shows through. */
export const MAP_UNCOVERED: readonly [number, number, number] = [255, 0, 0];
/** … for a covered error pixel: a part is there, in a colour more than `ERROR_LIMIT` off the painting's. */
export const MAP_MISMATCHED: readonly [number, number, number] = [0, 0, 255];

/**
 * The error map, `recomposite_error_rig.png`: the rig canvas, opaque, with
 * every uncovered error pixel `MAP_UNCOVERED` (red), every covered error pixel
 * `MAP_MISMATCHED` (blue), and every other pixel the painting in grey, dimmed
 * to the top quarter of the range — `192 + floor(luma / 4)`, luma the integer
 * BT.601 `(299 R + 587 G + 114 B + 500) / 1000` truncated.
 *
 * Why the painting dimmed rather than transparent: the map is read at contact-
 * sheet size, and a red blob on nothing says a hole exists but not where on
 * the figure it is; on a faint grey figure it sits between the legs it falls
 * between. Why grey and light: no pixel of the dimmed painting can be either
 * flag colour (a grey has equal channels, and at 192..255 it is lighter than
 * both), so the two colours mean exactly the two masks. Integer arithmetic
 * only, so the bytes are deterministic.
 */
export function recompositeErrorMap(can: Raster, srcr: Raster, parts: PlacedPart[], inside: Uint8Array | null = null): Raster {
  const { width: W, height: H } = srcr;
  const covered = coveredMask(parts, W, H);
  const err = errorMask(can, srcr, inside);
  const map = newRaster(W, H);
  for (let p = 0; p < W * H; p++) {
    const s = p * 4;
    let rgb: readonly [number, number, number];
    if (err[p] === 1) rgb = covered[p] === 0 ? MAP_UNCOVERED : MAP_MISMATCHED;
    else {
      const luma = Math.floor((299 * srcr.data[s] + 587 * srcr.data[s + 1] + 114 * srcr.data[s + 2] + 500) / 1000);
      const g = 192 + Math.floor(luma / 4);
      rgb = [g, g, g];
    }
    map.data[s] = rgb[0];
    map.data[s + 1] = rgb[1];
    map.data[s + 2] = rgb[2];
    map.data[s + 3] = 255;
  }
  return map;
}

export function figuresLine(f: RecompositeFigures, scene: string | null = null): string {
  return (
    `${scene === null ? '' : `${scene}: `}recomposite vs source: mean |d|=${f.meanAbs.toFixed(2)}, within ${WITHIN_LIMIT}: ${(100 * f.within).toFixed(1)}%, ` +
    `error px > ${ERROR_LIMIT}: ${f.errorPx}, uncovered error px: ${f.uncoveredErrorPx}`
  );
}

/** Issue #944: the name of `assemble`'s pinhole bar — its console line and its refusal. */
export const PINHOLES_RULE = 'ASSEMBLE_PINHOLES';

/** Issue #944: what a pinhole is, said once for the line and the refusal. */
const PINHOLE_IS = `an 8-connected opening of the flat parts stack — alpha 0 on every part, enclosed by the parts' alpha above 0 — whose every pixel the painting shows as figure, more than ${SILHOUETTE_LIMIT} off its border ring's median (max channel)`;

/**
 * Issue #944: one `ASSEMBLE_PINHOLES` refusal per pinhole, largest first — the
 * pinhole's box, its pixel count and the parts bordering it, against the bar
 * of 0 the requirements file `requirements` declares required.
 */
export function pinholeProblems(pinholes: readonly RecompositeHole[], requirements: string): Problem[] {
  return pinholes.map((h, i) => ({
    code: PINHOLES_RULE,
    object: `pinhole ${i + 1} of ${pinholes.length} at ${holeBox(h)}`,
    detail:
      `is ${h.px} px ${h.borders.length === 0 ? 'bordering no part' : `between ${h.borders.map((b) => `"${b.part}" ${b.px} px`).join(', ')}`} — ${PINHOLE_IS}; ` +
      `${requirements} declares pinholes.required: true, so 0 pinholes are required. Cover it from a layer that holds its pixels (AUTHORING, Source before scissors), or drop the declaration and the bar reports SKIP`,
  }));
}

/**
 * Issue #944: the `ASSEMBLE_PINHOLES` line under the hole lines. `null` is the
 * bar not declared — SKIP with the reason and the declaration remedy, never a
 * pass; an empty list is the declared bar met. A non-empty list never reaches
 * here: it was refused (`pinholeProblems`). Alternate sets are not measured, and
 * the PASS line names them.
 */
export function pinholesLine(pinholes: readonly RecompositeHole[] | null, alternates: readonly string[]): string {
  if (pinholes === null) return `${PINHOLES_RULE}: SKIP — not measured, not a pass: no requirements file declares pinholes.required: true; declare {"pinholes": {"required": true}} in the --requirements file (config.requirements under build) to refuse every pinhole, ${PINHOLE_IS}`;
  if (pinholes.length > 0) throw new Error(`pinholesLine: ${pinholes.length} pinhole(s) reached the PASS line; pinholeProblems refuses them`);
  return `${PINHOLES_RULE}: PASS — 0 pinholes in the base set's flat parts stack, bar 0 (pinholes.required: true)${alternates.length === 0 ? '' : `; alternate set(s) ${alternates.map((a) => `"${a}"`).join(', ')} not measured`}; a pinhole is ${PINHOLE_IS}`;
}

/** A hole's box as the part lines and refusals print a box: `x,y wxh`. */
export function holeBox(h: RecompositeHole): string {
  return `${h.x},${h.y} ${h.w}x${h.h}`;
}

/**
 * The hole lines under `figuresLine`: the count, then one line per listed
 * hole — `uncovered hole 1: 2340 px at 412,1088 30x78 (between "legwear_r"
 * 120 px, "legwear_l" 96 px)`, or `(borders no part)`.
 */
export function holeLines(f: RecompositeFigures, scene: string | null = null): string[] {
  const head = `${scene === null ? '' : `${scene}: `}uncovered holes (8-connected): ${f.holeCount}${f.holeCount > f.holes.length ? `, the largest ${f.holes.length} listed` : ''}`;
  return [
    head,
    ...f.holes.map(
      (h, i) =>
        `  uncovered hole ${i + 1}: ${h.px} px at ${holeBox(h)} (${h.borders.length === 0 ? 'borders no part' : `between ${h.borders.map((b) => `"${b.part}" ${b.px} px`).join(', ')}`})`,
    ),
  ];
}

/** One kind of uncovered error pixel (issue #351): total pixel count, 8-connected component count, and largest component box. */
export interface HoleKindSummary {
  px: number;
  count: number;
  largest: { px: number; x: number; y: number; w: number; h: number } | null;
}

/**
 * The partition of uncovered error pixels into two disjoint causes (issue #351):
 * - `noLayer`: pixels where no See-through layer in either run has `alpha > OPAQUE_ALPHA_ABOVE` (an `assemble.patches` box from the painting is the only repair).
 * - `betweenLayers`: pixels where at least one See-through layer has `alpha > OPAQUE_ALPHA_ABOVE`, but no placed part covers the pixel at `alpha > COVERED_ALPHA`.
 */
export interface HoleKinds {
  noLayer: HoleKindSummary;
  betweenLayers: HoleKindSummary;
}

function summarizeKindMask(mask: Mask): HoleKindSummary {
  let px = 0;
  for (let p = 0; p < mask.data.length; p++) px += mask.data[p];
  if (px === 0) return { px: 0, count: 0, largest: null };
  const cc = connectedComponents(mask, 8);
  const all = cc.stats.slice(1).filter((s) => s.area > 0);
  all.sort((a, b) => b.area - a.area || a.top - b.top || a.left - b.left);
  const s = all[0];
  return { px, count: all.length, largest: s === undefined ? null : { px: s.area, x: s.left, y: s.top, w: s.width, h: s.height } };
}

export function holeKinds(err: Uint8Array, covered: Uint8Array, anyLayer: Uint8Array, W: number, H: number): HoleKinds {
  const noLayerMask = newMask(W, H);
  const betweenMask = newMask(W, H);
  for (let p = 0; p < W * H; p++) {
    if (err[p] !== 1 || covered[p] !== 0) continue;
    if (anyLayer[p] === 0) noLayerMask.data[p] = 1;
    else betweenMask.data[p] = 1;
  }
  return { noLayer: summarizeKindMask(noLayerMask), betweenLayers: summarizeKindMask(betweenMask) };
}

/**
 * The summary line under `holeLines` (issue #351): partitions `uncoveredErrorPx`
 * into pixels where no See-through layer has `alpha > 8` (`noLayer`, repaired
 * only by `assemble.patches`) and pixels where a layer has `alpha > 8` (`betweenLayers`).
 */
export function holeKindsLine(k: HoleKinds, scene: string | null = null): string {
  const fmt = (s: HoleKindSummary): string =>
    s.px === 0 || s.largest === null
      ? '0 px'
      : `${s.px} px in ${s.count} component(s) (largest ${s.largest.px} px at ${s.largest.x},${s.largest.y} ${s.largest.w}x${s.largest.h})`;
  return (
    `${scene === null ? '' : `${scene}: `}uncovered error by cause: no layer (alpha <= ${OPAQUE_ALPHA_ABOVE} on every layer; only assemble.patches from the painting can cover): ${fmt(k.noLayer)}; ` +
    `on a layer (alpha > ${OPAQUE_ALPHA_ABOVE} on a layer, below covered alpha ${COVERED_ALPHA} in the parts): ${fmt(k.betweenLayers)}`
  );
}

/** One full-run layer's outer soft rim in `figure_rig.png` (issue #1297). */
export interface FigureRimLayer {
  /** The full-run layer tag. */
  tag: string;
  /** The plan part that takes `full:<tag>` directly, or null when no plan row does. */
  part: string | null;
  /** Layer pixels at alpha `OPAQUE_ALPHA_ABOVE + 1 .. COVERED_ALPHA - 1` (9..127) in the 4-connected exterior of the union `alpha >= CORE_ALPHA` core. */
  rimPx: number;
  /** Those rim pixels whose max absolute RGB channel difference from the painting in the rig is above `ERROR_LIMIT`. */
  farPx: number;
  /** Total pixels of this full-run layer on the rig grid with alpha above `OPAQUE_ALPHA_ABOVE`. */
  maskPx: number;
}

/**
 * What `figure_rig.png` holds beyond the union `alpha >= CORE_ALPHA` core and
 * beyond the emitted parts' support (issue #1297).
 */
export interface FigureMaskReading {
  /** Total pixels in `figure_rig.png` (`inside[p] === 1`, union of full-run layers at alpha above `OPAQUE_ALPHA_ABOVE`). */
  figurePx: number;
  /** Total pixels in the union of full-run layers at alpha >= `CORE_ALPHA` (250). */
  corePx: number;
  /** Union of full-run layer rim pixels (alpha 9..127 in the 4-connected exterior of the union alpha >= 250 core). */
  rimPx: number;
  /** Union of full-run layer far-rim pixels (rim pixels with max-channel RGB difference from the painting in the rig > `ERROR_LIMIT`). */
  farPx: number;
  /** Full-run layers with `rimPx > 0`, largest `rimPx` first (then `farPx`, then `tag`). */
  layers: FigureRimLayer[];
  /** Figure-mask pixels that no emitted part carries at alpha above `OPAQUE_ALPHA_ABOVE` (8), 8-connected. */
  outsideParts: HoleKindSummary;
  /** Pixels in both the union rim and `outsideParts`. */
  alsoInRimPx: number;
  /** Pixels in the union rim or `outsideParts` (overlap counted once). */
  rimOrOutsidePx: number;
}

/**
 * Measure the figure mask's outer soft rim (`alpha 9..127` in the 4-connected
 * exterior of the union `alpha >= CORE_ALPHA` core), its far-rim subset (`max`
 * RGB channel difference from `srcr` > `ERROR_LIMIT`), and the mask pixels
 * outside every emitted part at `alpha > OPAQUE_ALPHA_ABOVE` (issue #1297).
 */
export function measureFigureMask(
  inside: Uint8Array,
  fullRig: ReadonlyArray<{ tag: string; rig: Raster }>,
  srcr: Raster,
  parts: readonly PlacedPart[],
  plan: readonly PlanEntry[],
): FigureMaskReading {
  const { width: W, height: H } = srcr;
  const n = W * H;
  let figurePx = 0;
  for (let p = 0; p < n; p++) figurePx += inside[p];
  const core = newMask(W, H);
  for (const { rig } of fullRig) {
    for (let p = 0; p < n; p++) {
      if (rig.data[p * 4 + 3] >= CORE_ALPHA) core.data[p] = 1;
    }
  }
  let corePx = 0;
  for (let p = 0; p < n; p++) corePx += core.data[p];
  const filledCore = fillHoles(core);
  const unionRim = new Uint8Array(n);
  const unionFar = new Uint8Array(n);
  const layers: FigureRimLayer[] = [];
  for (const { tag, rig } of fullRig) {
    let rimPx = 0;
    let farPx = 0;
    let maskPx = 0;
    for (let p = 0; p < n; p++) {
      const a = rig.data[p * 4 + 3];
      if (a > OPAQUE_ALPHA_ABOVE) maskPx++;
      if (filledCore.data[p] === 0 && a > OPAQUE_ALPHA_ABOVE && a < COVERED_ALPHA) {
        rimPx++;
        unionRim[p] = 1;
        if (maxDiff(rig.data, p * 4, srcr.data, p * 4) > ERROR_LIMIT) {
          farPx++;
          unionFar[p] = 1;
        }
      }
    }
    if (rimPx > 0) {
      const part = plan.find(([, run, t]) => run === 'full' && t === tag)?.[0] ?? null;
      layers.push({ tag, part, rimPx, farPx, maskPx });
    }
  }
  layers.sort((a, b) => b.rimPx - a.rimPx || b.farPx - a.farPx || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  let rimPx = 0;
  let farPx = 0;
  for (let p = 0; p < n; p++) {
    rimPx += unionRim[p];
    farPx += unionFar[p];
  }
  const partSupport = new Uint8Array(n);
  for (const { image, record } of parts) {
    for (let y = 0; y < record.h; y++) {
      const ry = record.y + y;
      if (ry < 0 || ry >= H) continue;
      for (let x = 0; x < record.w; x++) {
        const rx = record.x + x;
        if (rx < 0 || rx >= W) continue;
        if (image.data[(y * record.w + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE) partSupport[ry * W + rx] = 1;
      }
    }
  }
  const outsideMask = newMask(W, H);
  let alsoInRimPx = 0;
  let rimOrOutsidePx = 0;
  for (let p = 0; p < n; p++) {
    const out = inside[p] === 1 && partSupport[p] === 0;
    if (out) {
      outsideMask.data[p] = 1;
      if (unionRim[p] === 1) alsoInRimPx++;
    }
    if (unionRim[p] === 1 || out) rimOrOutsidePx++;
  }
  return {
    figurePx,
    corePx,
    rimPx,
    farPx,
    layers,
    outsideParts: summarizeKindMask(outsideMask),
    alsoInRimPx,
    rimOrOutsidePx,
  };
}

/**
 * The measurement line and per-layer rows when `assemble` writes
 * `figure_rig.png` (issue #1297): the union `alpha >= CORE_ALPHA` core, the
 * outer `alpha 9..127` soft rim and its pixels more than `ERROR_LIMIT` off the
 * painting in the rig, the mask pixels outside every emitted part at
 * `alpha > OPAQUE_ALPHA_ABOVE`, and one row per full-run layer with a nonzero
 * rim count.
 */
export function figureMaskLines(m: FigureMaskReading, scene: string | null = null): string[] {
  const outside =
    m.outsideParts.px === 0 || m.outsideParts.largest === null
      ? '0 px'
      : `${m.outsideParts.px} px in ${m.outsideParts.count} component(s) (8-connected, largest ${m.outsideParts.largest.px} px at ${m.outsideParts.largest.x},${m.outsideParts.largest.y} ${m.outsideParts.largest.w}x${m.outsideParts.largest.h})`;
  const head =
    `${scene === null ? '' : `${scene}: `}figure mask (${FIGURE_MASK_FILE}): ` +
    `core (alpha >= ${CORE_ALPHA}) ${m.corePx} px; ` +
    `soft rim (alpha ${OPAQUE_ALPHA_ABOVE + 1}..${COVERED_ALPHA - 1} in the 4-connected exterior of the union alpha >= ${CORE_ALPHA} core): union ${m.rimPx} px, far (max channel > ${ERROR_LIMIT} from the painting in the rig) ${m.farPx} px; ` +
    `outside all parts (no part at alpha > ${OPAQUE_ALPHA_ABOVE}): ${outside} (${m.alsoInRimPx} px also in rim, rim or outside ${m.rimOrOutsidePx} px); ` +
    `measurement, no declared limit`;
  return [
    head,
    ...m.layers.map(
      (l) =>
        `  figure rim full:${l.tag} (${l.part === null ? 'no full-run plan part' : `part "${l.part}"`}): rim ${l.rimPx} px, far ${l.farPx} px (of ${l.maskPx} layer mask px)`,
    ),
  ];
}

/** The `parts.json` `recomposite` block: the four figures, the limits they were measured at, and the listed holes. */
export function recompositeRecord(f: RecompositeFigures): RecompositeRecord {
  return {
    mean_abs: pyRound(f.meanAbs, 3),
    within_limit: WITHIN_LIMIT,
    within_share: pyRound(f.within, 4),
    error_limit: ERROR_LIMIT,
    error_px: f.errorPx,
    covered_alpha: COVERED_ALPHA,
    uncovered_error_px: f.uncoveredErrorPx,
    hole_count: f.holeCount,
    holes_listed: HOLES_LISTED,
    holes: f.holes.map((h) => ({ px: h.px, x: h.x, y: h.y, w: h.w, h: h.h, borders: h.borders.map((b) => ({ part: b.part, px: b.px })) })),
  };
}

// ---------------------------------------------------------------------------
// patches — extra parts cut from the painting
// ---------------------------------------------------------------------------

/**
 * One `assemble.patches` entry as a part: the painting's own pixels over its
 * box, taken where its alpha rule says.
 *
 * ⚖️ Invariant: a pixel of the rig is in the patch exactly when it lies in
 * `box` (`[x0, y0, x1, y1]`, rig pixels, `x1`/`y1` exclusive) and, for
 * `alpha: "silhouette"`, `figureSilhouette(srcr)` holds it; there its colour
 * is the painting's (`srcr`) and its alpha 255, everywhere else the pixel is
 * transparent. The silhouette is the painting's, not the union of the
 * layers' alpha: the pixels a patch exists for are exactly the ones no layer
 * holds, so the layers' union is empty over them by definition. The record is
 * the patch's alpha box and its counts, all of them `opaque_px` or 0 — a
 * patch is 100 % source (`src/parts.ts`). `seam_override_px` is set later by
 * `seamOverride`, as for every part.
 */
export function cutPatch(patch: Patch, srcr: Raster, silhouette: Mask | null): { record: PartRecord; image: Raster } | null {
  const { width: W, height: H } = srcr;
  const [bx0, by0, bx1, by1] = patch.box;
  const r = newRaster(W, H);
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  let n = 0;
  for (let y = by0; y < by1; y++) {
    for (let x = bx0; x < bx1; x++) {
      const p = y * W + x;
      if (patch.alpha === 'silhouette' && (silhouette === null || silhouette.data[p] === 0)) continue;
      r.data.set(srcr.data.subarray(p * 4, p * 4 + 3), p * 4);
      r.data[p * 4 + 3] = 255;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (n === 0) return null;
  const record: PartRecord = {
    name: patch.name,
    from: `${PAINTING_RUN}:${patch.name}`,
    x: x0,
    y: y0,
    w: x1 - x0 + 1,
    h: y1 - y0 + 1,
    opaque_px: n,
    visible_px: n,
    occluded_px: 0,
    projected_core_px: n,
    source_px_taken: n,
    visible_not_projected_px: 0,
    refused_drift_px: 0,
    merged_px: 0,
    seam_override_px: 0,
  };
  return { record, image: crop(r, x0, y0, record.w, record.h) };
}

/** One place in the draw order: a plan part, a patch or a cut's new part, by its index in its list. */
export type PlanSlot = { plan: number } | { patch: number } | { cut: number };

/** A slot of the draw order once the limbs are in it (issue #349, {@link limbOrder}). */
export type DrawSlot = PlanSlot | { limb: number };

/**
 * The draw order of plan parts, patches and cuts together, back to front:
 * every `"back"` patch in `patches` order, then every `"back"` cut in `cuts`
 * order; then each plan part preceded by the patches drawn `{before: <that
 * part>}` in `patches` order and then the cuts drawn so in `cuts` order; then
 * every `"front"` patch, then every `"front"` cut. With no cuts it is the
 * order of plan parts and patches it always was. The loader has already
 * refused a `before` that names no plan part.
 */
export function drawOrder(plan: readonly string[], patches: readonly Patch[], cuts: readonly Cut[] = []): PlanSlot[] {
  const out: PlanSlot[] = [];
  const place = (at: (draw: Patch['draw']) => boolean): void => {
    patches.forEach((q, i) => {
      if (at(q.draw)) out.push({ patch: i });
    });
    cuts.forEach((q, i) => {
      if (at(q.draw)) out.push({ cut: i });
    });
  };
  place((d) => d === 'back');
  plan.forEach((name, pi) => {
    place((d) => typeof d === 'object' && d.before === name);
    out.push({ plan: pi });
  });
  place((d) => d === 'front');
  return out;
}

// ---------------------------------------------------------------------------
// cuts — a plan part's pixels taken into a new part by a declared polygon
// ---------------------------------------------------------------------------

/**
 * The rig pixels a polygon holds: pixel `(x, y)` is inside when its centre
 * `(x + 0.5, y + 0.5)` is inside the polygon by the even-odd rule: on each
 * row, the polygon's edges cross the centre line at sorted x, and the centres
 * strictly between the first and second crossing, the third and fourth, …
 * are inside. An edge crosses when exactly one of its ends lies below the
 * line; the vertices are integers and the line is at a half, so no vertex
 * lies on it and a horizontal edge never crosses. A centre exactly on a
 * crossing is outside. Pure arithmetic on the declared integers: the same
 * polygon holds the same pixels on every machine.
 */
export function pixelsInPolygon(polygon: ReadonlyArray<readonly [number, number]>, W: number, H: number): Mask {
  const m = newMask(W, H);
  const n = polygon.length;
  for (let y = 0; y < H; y++) {
    const cy = y + 0.5;
    // The crossings of this row's centre line, sorted; pixels between pairs are inside.
    const xs: number[] = [];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, yi] = polygon[i];
      const [xj, yj] = polygon[j];
      if (yi > cy !== yj > cy) xs.push(xi + ((cy - yi) * (xj - xi)) / (yj - yi));
    }
    if (xs.length === 0) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      // Centres x + 0.5 with xs[k] < x + 0.5 < xs[k + 1]; a centre exactly on a crossing is outside.
      const from = Math.max(0, Math.floor(xs[k] - 0.5) + 1);
      const to = Math.min(W - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
      for (let x = from; x <= to; x++) m.data[y * W + x] = 1;
    }
  }
  return m;
}

/** What one cut did, counted when it was made: the from part's opaque pixels before, what it kept, what the cut took. */
export interface CutCount {
  from: string;
  into: string;
  /** The from part's `alpha > 8` pixels before any of its cuts. */
  before: number;
  /** What the from part kept after all its cuts; the same on every cut of one part. */
  kept: number;
  /** What this cut took. */
  taken: number;
  /** Of `taken`, the band the from part keeps as well (`cutBand`); counted in neither `kept` nor `before` twice. */
  band: number;
  /** With `under` only (issue #193): the base pixels filled from the under image (`fillUnder`); absent without it. */
  under?: number;
  /** Filled pixels with final alpha above the opaque threshold (report-only). */
  underOpaque?: number;
  /** With `under` only: the removed pixels the image left empty (its alpha below the alpha removed); `under + underEmpty` is the removed count. */
  underEmpty?: number;
  /** With `under_fill: "colour"` only (issue #360): the `under` pixels took the image's colour at the alpha the cut removed; absent without it. */
  underFill?: 'colour';
  /** Issue #564, only on a cut from a part a limb takes, lying past the limb: the joint it lies past and the segment below it, with its bone. */
  limb?: { limb: string; joint: string; part: string; bone: string };
}

/**
 * The cut lines the assemble stage prints, one per plan part with cuts, in
 * the `pixels:` line's shape: `  cut: "<from>" opaque <before> = "<from>"
 * <kept> + "<into>" <taken> …`. Empty without cuts, so a config with none
 * prints what it printed before. With a cut of `under_fill: "colour"`
 * (issue #360) the filled count says how many of its pixels took the colour
 * only; without one the line is issue #193's.
 */
export function cutLines(cuts: readonly CutCount[]): string[] {
  const byFrom = new Map<string, CutCount[]>();
  for (const c of cuts) byFrom.set(c.from, [...(byFrom.get(c.from) ?? []), c]);
  return [...byFrom.entries()].map(([from, cs]) => {
    const colour = cs.some((c) => c.underFill === 'colour') ? ` (${cs.reduce((a, c) => a + (c.underFill === 'colour' ? (c.under ?? 0) : 0), 0)} colour only, at the alpha the cut removed)` : '';
    return (
      `  cut: "${from}" opaque ${cs[0].before} = "${from}" ${cs[0].kept} + ${cs.map((c) => `"${c.into}" ${c.taken}`).join(' + ')}; band ${cs.reduce((a, c) => a + c.band, 0)} px held by both` +
      (cs.some((c) => c.under !== undefined) ? `; under ${cs.reduce((a, c) => a + (c.under ?? 0), 0)} px filled${colour}, ${cs.reduce((a, c) => a + (c.underEmpty ?? 0), 0)} px left empty` : '') +
      cs.map((c) => (c.limb === undefined ? '' : `; "${c.into}" lies past joint "${c.limb.joint}" of limb "${c.limb.limb}", in the band of "${c.limb.part}" on bone "${c.limb.bone}"`)).join('')
    );
  });
}

/**
 * The box a cut's `under` image covers (issue #193): the polygon's bounding
 * box in rig pixels, its corners the polygon's least and greatest x and y —
 * the image is `x1 - x0` by `y1 - y0` and its pixel `(i, j)` is rig pixel
 * `(x0 + i, y0 + j)`. Every pixel the polygon holds lies in it: a pixel is
 * held by its centre, and the centres inside lie strictly between the
 * extreme vertices.
 */
export function underBox(polygon: ReadonlyArray<readonly [number, number]>): { x0: number; y0: number; w: number; h: number } {
  const xs = polygon.map((q) => q[0]);
  const ys = polygon.map((q) => q[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x0, y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}

/**
 * Issue #1230: the fill mask on the painting's grid (`sourceW x sourceH`) for a
 * cut piece `piece` (in rig space, `polygon ∩ from alpha > 0`, including the
 * overlap band): opaque white `[255, 255, 255, 255]` where a painting pixel
 * whose sampled rig pixel has `alpha > 0` (identity at `rig_scale: 1`), and
 * transparent `[0, 0, 0, 0]` everywhere else.
 */
export function cutFillMask(piece: Raster, sourceW: number, sourceH: number): Raster {
  const { width: W, height: H } = piece;
  // Issue #1230: each painting pixel reads the rig pixel it samples, so the mask covers the
  // piece's whole footprint on the painting grid at any rig_scale (a forward rig -> painting
  // mapping leaves gaps whenever the rig is smaller than the painting).
  const rigX = (sx: number): number => Math.min(W - 1, Math.floor((sx + 0.5) * W / sourceW));
  const rigY = (sy: number): number => Math.min(H - 1, Math.floor((sy + 0.5) * H / sourceH));
  const mask = newRaster(sourceW, sourceH);
  for (let sy = 0; sy < sourceH; sy++) {
    const ry = rigY(sy);
    for (let sx = 0; sx < sourceW; sx++) {
      if (piece.data[(ry * W + rigX(sx)) * 4 + 3] === 0) continue;
      const q = (sy * sourceW + sx) * 4;
      mask.data[q] = 255;
      mask.data[q + 1] = 255;
      mask.data[q + 2] = 255;
      mask.data[q + 3] = 255;
    }
  }
  return mask;
}

/**
 * Fill the base where a cut removed its pixels (issue #193). The removed
 * pixels are those the piece holds (alpha above 0) and the band does not —
 * the pixels the cut cleared in the base. At each, when the under image's
 * alpha is at least the alpha the cut removed there, the base takes the
 * image's pixel, colour and alpha (filled); otherwise the base stays cleared
 * there (left empty): a transparent pixel is the author's "nothing lies under
 * here", and a pixel less opaque than the layer was is not half-filled. That
 * is the only place the image is read: its pixels over the band, over pixels
 * the layer never had, and over the box outside the polygon change nothing.
 * `filled + empty` is the removed count.
 *
 * With `fill` `"colour"` (issue #360, `cuts[].under_fill`) the same pixels are
 * filled and left empty, and a filled pixel takes the image's colour at the
 * alpha the cut removed there instead of the image's alpha: the part's alpha
 * is the uncut layer's wherever the image fills, so its silhouette does not
 * grow over a soft edge an opaque image covers.
 */
export function fillUnder(base: Raster, piece: Raster, band: Mask, under: Raster, box: { x0: number; y0: number }, fill?: 'colour', visibility?: PartVisibility): { filled: number; empty: number } {
  const W = base.width;
  let filled = 0;
  let empty = 0;
  for (let p = 0; p < W * base.height; p++) {
    const a = piece.data[p * 4 + 3];
    if (a === 0 || band.data[p] === 1) continue;
    const u = ((Math.floor(p / W) - box.y0) * under.width + (p % W) - box.x0) * 4;
    if (under.data[u + 3] < a) {
      empty++;
      continue;
    }
    if (fill === 'colour') {
      base.data.set(under.data.subarray(u, u + 3), p * 4);
      base.data[p * 4 + 3] = a;
      visibility?.copy(base, p, piece, p, 'alpha');
      visibility?.copy(base, p, under, u / 4, 'rgb');
    } else {
      base.data.set(under.data.subarray(u, u + 4), p * 4);
      visibility?.copy(base, p, under, u / 4);
    }
    filled++;
  }
  return { filled, empty };
}

/**
 * A cut's band (issue #170, `overlap`): the polygon's pixels within `overlap`
 * rig px of its edge, distance read as Chebyshev distance — a pixel of the
 * polygon is in the band when the `(2 * overlap + 1)`-square centred on it
 * holds a pixel the polygon does not, i.e. the polygon's mask less its
 * `erode` by that square (`cv2.erode`'s border: the rig's edge is not the
 * polygon's edge). Empty at `overlap` 0. The base part keeps its pixels there
 * as well as the piece, so the piece's resampled edge has art under it.
 */
export function cutBand(polygonMask: Mask, overlap: number): Mask {
  const band = newMask(polygonMask.width, polygonMask.height);
  if (overlap === 0) return band;
  const inner = erode(polygonMask, 2 * overlap + 1);
  for (let p = 0; p < band.data.length; p++) band.data[p] = polygonMask.data[p] === 1 && inner.data[p] === 0 ? 1 : 0;
  return band;
}

/** One layer's part as the stage builds it, before it is placed: its key, pixels, projection figures, merge trace and, when the layer is cut, the rig pixels it owns. */
interface Built {
  /** Report-only last writer at each rig coordinate; never read by raster arithmetic. */
  writers?: Int32Array;
  key: string;
  r: Raster;
  st: ProjectionStats;
  extendKeys: string[];
  trace: MergeTrace;
  merged: number;
  /** The rig pixels this piece of the layer owns when the layer is cut, null when it is not: the counts are split by it. */
  region: Mask | null;
  /** The rig pixels on an upper limb segment whose alpha `edge: "feather"` scaled down (issue #444). */
  feathered?: Mask;
}

// ---------------------------------------------------------------------------
// limbs — a declared limb's parts cut at its joints (issue #349, src/limbs.ts)
// ---------------------------------------------------------------------------

/** One part a limb segment makes, in `config.limbs` order (limb, then segment). */
export interface LimbPart {
  limb: string;
  segment: number;
  part: string;
  /** The part whose pixels it takes. */
  of: string;
  /** Issue #446: true when this limb declares `split` and covers the other limb(s) taking `of`. */
  covering?: boolean;
  record: LimbRecord;
}

/**
 * Issue #603: which count of a cap record each pixel of its box was counted in — {@link CAP_FROM_LAYER} and the
 * constants after it, 0 where the pixel is off the disc or was counted missing (the cap wrote no pixel there) — the
 * box's pixel (i, j) at `codes[j * box[2] + i]`, rig pixel `(box[0] + i, box[1] + j)`.
 */
interface CapFrom {
  box: [number, number, number, number];
  codes: Uint8Array;
}
/** Issue #603: a {@link CapFrom} code per count of {@link CapRecord} a pixel the cap wrote or kept was counted in. */
const CAP_FROM_LAYER = 1;
const CAP_FROM_IMAGE = 2;
const CAP_FROM_UPPER = 3;
const CAP_FROM_LOWER = 4;
const CAP_FROM_LOWER_KEPT = 5;

/**
 * Issues #603/#637: ownership or set exclusion cleared rig pixel `(x, y)` of a lower segment's part; when the cap wrote or kept it,
 * move it from the count it was in to `excluded_px`, so the record's counts are the PNG's. A pixel off the cap's disc,
 * or one the cap counted missing (it wrote none), changes nothing.
 */
function excludeCapPixel(cap: CapRecord, from: CapFrom, x: number, y: number): void {
  const [bx, by, bw, bh] = from.box;
  if (x < bx || y < by || x >= bx + bw || y >= by + bh) return;
  const i = (y - by) * bw + (x - bx);
  const code = from.codes[i];
  if (code === 0) return;
  from.codes[i] = 0;
  if (code === CAP_FROM_LAYER) cap.layer_px--;
  else if (code === CAP_FROM_IMAGE) cap.image_px = (cap.image_px as number) - 1;
  else if (code === CAP_FROM_UPPER) {
    cap.upper_px = (cap.upper_px as number) - 1;
    // Without a shape, upper_px is written only above 0 (issue #557).
    if (cap.upper_px === 0 && cap.shape === undefined) delete cap.upper_px;
  }
  else if (code === CAP_FROM_LOWER) cap.lower_px = (cap.lower_px as number) - 1;
  else cap.lower_kept_px = (cap.lower_kept_px as number) - 1;
  cap.excluded_px = (cap.excluded_px ?? 0) + 1;
}

/** What the limbs did to one part they took: its opaque pixels and each segment's share (`limbLines`). */
export interface LimbCount {
  of: string;
  before: number;
  shares: Array<{ part: string; px: number }>;
  /** The joints whose cap this part's segments carry, in `config.limbs` order. */
  joints: Array<{
    limb: string;
    joint: string;
    part: string;
    upper: string;
    cap: CapRecord;
    /** Issue #557: the parts the lower and the upper segment take, the half-width about the joint, and the short pixels within it. */
    from?: string;
    upperFrom?: string;
    half?: number;
    shortInHalf?: number;
  }>;
}

/**
 * What `cut_band` did at a joint (issue #360, item 14), for the `limb cap:`
 * line: the line chosen — its offset from the joint line and a point it
 * passes through — the stroke pixels it crosses, those the joint line
 * crosses, and the split that made a pixel a stroke.
 */
function cutPhrase(k: CapRecord, upper: string, lower: string): string {
  const off = k.cut_offset ?? 0;
  const where = off === 0 ? 'on the joint line' : `${Math.abs(off)} px ${off < 0 ? `before the joint line (toward "${upper}")` : `past the joint line (toward "${lower}")`}`;
  const stroke =
    k.stroke_luma_max === undefined
      ? `no stroke: the ${k.band_px ?? 0} px of the limb's art the band's lines cross hold one luma, so nothing splits from it`
      : `stroke: luma ${k.stroke_luma_max} or below, the Otsu split of the ${k.band_px ?? 0} px of the limb's art the band's lines cross`;
  return `cut_band ${k.cut_band ?? 0}: the cut ${where}, through [${(k.cut_at ?? k.at).join(', ')}], crosses ${k.cut_crossed ?? 0} stroke px; the joint line crosses ${k.joint_crossed ?? 0} (${stroke})`;
}

/**
 * Issue #557: the `LINT` line of a short cap — one whose disc, on the upper
 * side of the cut, holds pixels no layer of the limb gives (`short_px`, by
 * side of the limb's axis: `left` where a pixel centre's offset across the
 * axis is 0 or above, the side toward smaller x when the limb hangs down the
 * rig, `right` the other) — naming the limb, the joint, the part, both
 * figures, the radius and what filled the rest; with the half-disc, how many
 * of them `cap_shape: "disc"` would keep. Null for a cap that is not short.
 */
export function shortCapLint(j: LimbCount['joints'][number]): string | null {
  const k = j.cap;
  if (k.short_px === undefined) return null;
  const n = k.short_px.left + k.short_px.right;
  const where =
    j.from === undefined || j.upperFrom === undefined || j.upperFrom === j.from
      ? `the layer of "${j.from ?? j.part}" has no pixel of the limb`
      : `neither the layer of "${j.from}" nor that of "${j.upperFrom}" has a pixel of the limb`;
  const filled = [
    ...(k.image_px === undefined ? [] : [`${k.image_px} px from ${k.image_layer === undefined ? 'the cap image' : `the hidden-art layer ${k.image_layer}`}`]),
    `${k.layer_px} px from "${j.part}"'s layer`,
    `${k.upper_px ?? 0} px from "${j.upper}"`,
    // Issue #579: under cap_shape "ball", the lower half's written and kept pixels.
    ...(k.shape === 'ball' ? [`on the lower side ${k.lower_px ?? 0} px written, ${k.lower_kept_px ?? 0} px left as painted`] : []),
  ].join(', ');
  const lowerMiss = k.lower_missing_px ?? 0;
  const which =
    lowerMiss === 0
      ? `${n} px of the disc on the upper side of the cut, where ${where}`
      : lowerMiss === n
        ? `${n} px of the disc on the lower side of the cut (cap_shape "ball"), where "${j.part}"'s layer is transparent and no cap image gives a pixel`
        : `${n} px of the disc, ${n - lowerMiss} on the upper side of the cut, where ${where}, and ${lowerMiss} on the lower side (cap_shape "ball"), where "${j.part}"'s layer is transparent and no cap image gives a pixel`;
  const half = j.half ?? 0;
  const disc =
    k.shape !== undefined || j.shortInHalf === undefined
      ? ''
      : j.shortInHalf === 0
        ? `; under cap_shape "disc" the disc is the half-width about the joint, ${half} px, and none of them lies within it`
        : `; under cap_shape "disc" the disc is the half-width about the joint, ${half} px, and ${j.shortInHalf} of them lie within it`;
  return (
    `  LINT "${j.part}" cap at [${k.at[0]}, ${k.at[1]}] (limb "${j.limb}", joint "${j.joint}", radius ${k.radius} px): short_px left ${k.short_px.left}, right ${k.short_px.right}: ` +
    `no layer gives them — ${which}; the rest of the disc is filled, ${filled}${disc}`
  );
}

/**
 * The lines `assemble` prints for the limbs (issue #349), one per part a limb
 * took — `  limb cut: "<of>" opaque <n> = "<part>" <px> + …` — and one per
 * joint, its cap's pixels by where they came from. Empty without limbs.
 */
export function limbLines(counts: readonly LimbCount[]): string[] {
  const out: string[] = [];
  for (const c of counts) {
    out.push(`  limb cut: "${c.of}" opaque ${c.before} = ${c.shares.map((q) => `"${q.part}" ${q.px}`).join(' + ')}`);
    for (const j of c.joints) {
      const k = j.cap;
      const base = k.image_px === undefined ? `${k.layer_px} px from the layer` : `${k.image_px} px from ${k.image_layer === undefined ? 'the cap image' : `the hidden-art layer ${k.image_layer}`}, ${k.layer_px} px from the layer`;
      // Issue #360: what cap_shape "disc" and edge "feather" did, said only when declared, so a limb without them prints what it did.
      // Issue #557: the half-disc says it only when the neighbouring segment gave a pixel, so a full cap prints what it printed.
      const from = k.upper_px === undefined ? base : `${base}, ${k.upper_px} px from "${j.upper}"`;
      const radius =
        k.shape === undefined
          ? `a disc of radius ${k.radius} px (the limb ${k.width} px across the joint line)`
          : `a disc of radius ${k.radius} px (cap_shape "${k.shape}": the joint's distance to the nearer side of the limb, ${k.width} px across the joint line)`;
      // Issue #579: the ball's lower half, counted apart; the missing pixels the line names on the upper side are that side's.
      const lowerMiss = k.lower_missing_px ?? 0;
      const upperMiss = k.missing_px - lowerMiss;
      const paintThem = `paint them into a ${k.box[2]}x${k.box[3]} image whose pixel (i, j) is rig pixel (${k.box[0]} + i, ${k.box[1]} + j), and name it in the segment's "cap"`;
      const shaped = [
        ...(k.shape === 'ball'
          ? [
              `cap_shape "ball": on the lower side of the line ${k.lower_px ?? 0} px written into "${j.part}" from ${k.image_px === undefined ? 'a cap image (none is named)' : k.image_layer === undefined ? 'the cap image' : `the hidden-art layer ${k.image_layer}`} where its layer is transparent (alpha 0), ${k.lower_kept_px ?? 0} px left as painted, ${lowerMiss === 0 ? 'none missing' : `${lowerMiss} px missing — the layer is transparent there and no cap image gives a pixel, and the tool invents none: ${paintThem}`}`,
            ]
          : []),
        ...(k.edge === undefined ? [] : [`edge "feather": ${k.feathered_px ?? 0} px of "${j.upper}" faded across the ${k.feather_radius ?? 0} px about the joint that "${j.part}" covers at every turn`]),
        ...(k.cut_band === undefined ? [] : [cutPhrase(k, j.upper, j.part)]),
      ];
      const miss = upperMiss === 0 ? 'none missing' : `${upperMiss} px missing — the layer has no pixel there (hidden in the painting, or past the limb's outline), and the tool invents none: ${paintThem}`;
      out.push(
        `  limb cap: "${j.limb}" joint "${j.joint}" at [${k.at[0]}, ${k.at[1]}], on "${j.part}": ${radius}, box [${k.box.join(', ')}] — on the upper side of the line ${from}, ${miss}${shaped.map((q) => `; ${q}`).join('')}`,
      );
      const lint = shortCapLint(j);
      if (lint !== null) out.push(lint);
    }
  }
  return out;
}

/**
 * The draw order with the limbs in it (issue #349): each part a limb takes
 * leaves the order, and each limb's parts stand where its first segment's
 * part stood, lowest segment first (drawn behind), so the upper is drawn over
 * the lower at every joint; limbs whose first segment takes one part stand
 * there in `config.limbs` order (or with the `split` covering limb drawn in
 * front, issue #446). Without limbs, `order` as it was.
 */
export function limbOrder(order: readonly DrawSlot[], plan: readonly PlanEntry[], cuts: readonly Cut[], parts: readonly LimbPart[]): DrawSlot[] {
  if (parts.length === 0) return [...order];
  const nameOf = (d: DrawSlot): string | null => ('plan' in d ? plan[d.plan][0] : 'cut' in d ? cuts[d.cut].into : null);
  const taken = new Set(parts.map((q) => q.of));
  const out: DrawSlot[] = [];
  for (const d of order) {
    const n = nameOf(d);
    if (n === null || !taken.has(n)) {
      out.push(d);
      continue;
    }
    const limbs = [...new Set(parts.filter((q) => q.segment === 0 && q.of === n).map((q) => q.limb))].sort(
      (a, b) => (parts.some((q) => q.limb === a && q.of === n && q.covering === true) ? 1 : 0) - (parts.some((q) => q.limb === b && q.of === n && q.covering === true) ? 1 : 0),
    );
    for (const l of limbs) {
      const mine = parts.map((q, i) => ({ q, i })).filter(({ q }) => q.limb === l);
      for (const { i } of [...mine].reverse()) out.push({ limb: i });
    }
  }
  return out;
}

/** The point a joint line moved `offset` px along its axis passes through, to 3 places (issue #360, `cut_band`). */
function shiftedAt(line: JointLine, offset: number): [number, number] {
  return [pyRound(line.at[0] + offset * line.axis[0], 3), pyRound(line.at[1] + offset * line.axis[1], 3)];
}

/**
 * Issue #564: where an `assemble.cuts` entry from a part a limb takes lies
 * against that limb. The segments of a limb that take the part are a run
 * `k0 .. k1` (`CONFIG_LIMB_FROM_RUN` keeps them consecutive), and the run's
 * pixels lie between two joint lines: the line of the joint above `k0` when
 * `k0` sits below one (a joint between two layers), and the line of the joint
 * below `k1` when a segment follows it (the ankle under a shin that takes the
 * legwear). A pixel the cut takes (alpha above 0 in its piece) is outside the
 * run when it lies past the lower line, or not past the upper line and — read
 * after the limbs are cut, with `caps` — outside the disc of that joint's cap,
 * which the run's own layer fills there first. Anything else lies in a
 * segment's band, and the cut is refused: the pixels would leave a segment
 * that holds them, and the bend would open where the layer was cut. Every
 * limb taking the part is read. `past` is the segment a taken pixel lies in
 * when every one lies past the lower line — the one below that joint, or
 * below the deepest joint line all of them are past — and is what the `cut:`
 * line names. Without `caps` the lines alone are read; with them only the
 * discs, for the pixels the lines let through.
 */
function limbBands(
  cuts: readonly Cut[],
  pieces: ReadonlyArray<Built | null>,
  limbs: Readonly<Record<string, AssemblyLimb>>,
  bones: readonly BoneEntry[],
  W: number,
  H: number,
  caps: ((limb: string, segment: number) => CapRecord | undefined) | null,
  tips?: Record<string, [number, number]>,
): { problems: Problem[]; past: Map<number, { limb: string; joint: string; part: string; bone: string }> } {
  const problems: Problem[] = [];
  const past = new Map<number, { limb: string; joint: string; part: string; bone: string }>();
  const places = bonePlaces(bones, tips);
  const lineAbove = (l: string, k: number): JointLine | null => {
    const segs = limbs[l].segments;
    const up = places.get(segs[k - 1].bone);
    const me = places.get(segs[k].bone);
    if (up === undefined || me === undefined) return null;
    const end = me.end ?? (k + 1 < segs.length ? (places.get(segs[k + 1].bone)?.at ?? null) : null);
    return jointLine(up.at, me.at, end);
  };
  const fmt = (q: readonly number[]): string => `[${q.map((n) => pyRound(n, 3)).join(', ')}]`;
  cuts.forEach((q, i) => {
    const piece = pieces[i];
    if (piece === null) return;
    const taken: number[] = [];
    for (let p = 0; p < W * H; p++) if (piece.r.data[p * 4 + 3] > 0) taken.push(p);
    for (const l of Object.keys(limbs)) {
      const segs = limbs[l].segments;
      const k0 = segs.findIndex((sg) => sg.from === q.from);
      if (k0 < 0) continue;
      let k1 = k0;
      while (k1 + 1 < segs.length && segs[k1 + 1].from === q.from) k1++;
      const upper = k0 > 0 ? lineAbove(l, k0) : null;
      const lower = k1 + 1 < segs.length ? lineAbove(l, k1 + 1) : null;
      // A joint with no line is ASSEMBLE_LIMB_JOINT, refused by cutLimbs by name; nothing is read about it here.
      if ((k0 > 0 && upper === null) || (k1 + 1 < segs.length && lower === null)) continue;
      const cap = caps === null || upper === null ? undefined : caps(l, k0);
      const inside: number[] = [];
      let below = 0;
      for (const p of taken) {
        const x = p % W;
        const y = Math.floor(p / W);
        if (lower !== null && pastJoint(lower, x, y)) {
          below++;
          continue;
        }
        if (upper !== null && !pastJoint(upper, x, y)) {
          if (caps === null || cap === undefined || !inDisc(cap.at, cap.radius, x, y)) continue;
        } else if (caps !== null) continue;
        inside.push(p);
      }
      const object = `config.assemble.cuts[${i}] (part "${q.into}")`;
      const wanted = [
        ...(lower === null ? [] : [`past joint "${String(segs[k1 + 1].joint)}"'s line (through ${fmt(lower.at)}, axis ${fmt(lower.axis)})`]),
        ...(upper === null ? [] : [`before joint "${String(segs[k0].joint)}"'s line (through ${fmt(upper.at)}, axis ${fmt(upper.axis)})${cap === undefined ? '' : ` and outside its cap's disc, radius ${cap.radius} px about ${fmt(cap.at)}`}`]),
      ];
      if (inside.length > 0) {
        const f = inside[0];
        const fx = f % W;
        const fy = Math.floor(f / W);
        let k = k0;
        if (caps === null) {
          for (let ln = k < k1 ? lineAbove(l, k + 1) : null; ln !== null && pastJoint(ln, fx, fy); ln = k < k1 ? lineAbove(l, k + 1) : null) k++;
        }
        const band =
          caps !== null
            ? `the cap of joint "${String(segs[k0].joint)}" on "${segs[k0].part}" (radius ${(cap as CapRecord).radius} px about ${fmt((cap as CapRecord).at)}), which "${q.from}"'s pixels fill there`
            : `the band of "${segs[k].part}"${k > 0 ? ` below joint "${String(segs[k].joint)}"` : ''}${k + 1 < segs.length ? `${k > 0 ? ' and' : ''} above joint "${String(segs[k + 1].joint)}"` : ' to the limb\'s end'}`;
        problems.push({
          code: 'ASSEMBLE_CUT_CROSSES_LIMB',
          object,
          detail: `takes ${inside.length} of its ${taken.length} pixel(s) of "${q.from}" inside limb "${l}", the first at ${fx},${fy}, in ${band}; "${q.from}" is the layer config.limbs.${l} cuts at its joints, and a cut from it may lie only where no segment of the limb holds it — every pixel it takes ${wanted.length === 0 ? `outside the limb, and the limb has no joint before or past its segments that take "${q.from}" (they are all of it), so no pixel is` : wanted.join(', or ')} is required: move the polygon, or give the pixels to a segment of the limb instead`,
        });
      } else if (caps === null && lower !== null && below === taken.length && taken.length > 0) {
        let j = k1 + 1;
        for (let ln = j + 1 < segs.length ? lineAbove(l, j + 1) : null; ln !== null && taken.every((p) => pastJoint(ln as JointLine, p % W, Math.floor(p / W))); ln = j + 1 < segs.length ? lineAbove(l, j + 1) : null) j++;
        if (!past.has(i)) past.set(i, { limb: l, joint: String(segs[j].joint), part: segs[j].part, bone: segs[j].bone });
      }
    }
  });
  return { problems, past };
}

/**
 * Cut every declared limb (module comment of `src/limbs.ts`): each part a limb
 * takes is split among the limbs that take it (nearest polyline), then each
 * limb's share among its segments (the joint lines), and each segment below a
 * joint gets its cap. Every refusal is collected and thrown at once:
 * `ASSEMBLE_LIMB_TAKES` (a limb takes a part with no pixel), `ASSEMBLE_LIMB_JOINT`
 * (no joint line: the upper bone has no length, or the limb folds back on
 * itself), `ASSEMBLE_LIMB_JOINT_ON_ART` (the joint is not on the limb's art,
 * so it has no width), `ASSEMBLE_LIMB_PIXELS` (a segment gets no opaque
 * pixel), `ASSEMBLE_LIMB_CAP_PRESENT`, `ASSEMBLE_LIMB_CAP_SIZE` and
 * `ASSEMBLE_LIMB_CAP_EMPTY` (a cap image the caller did not hand over, not the
 * box's size, or transparent over every cap pixel).
 */
function cutLimbs(
  limbs: Readonly<Record<string, AssemblyLimb>>,
  bones: readonly BoneEntry[],
  caps: ReadonlyMap<string, Raster>,
  W: number,
  H: number,
  builtOf: (name: string) => Built | null,
  opaqueOf: (r: Raster) => number,
  mergedIn: (b: Built, region: Mask) => number,
  count: (m: Mask | null, region: Mask) => number,
  hiddenOf: (part: string) => HiddenArt | null = () => null,
  readHidden: (layer: string, by: string) => void = () => undefined,
  tips?: Record<string, [number, number]>,
  sourceGroups: ReadonlyMap<string, string> = new Map(),
  emptyTargets?: ReadonlySet<string>,
  visibility?: PartVisibility,
): { parts: LimbPart[]; pieces: Built[]; counts: LimbCount[]; capFrom: Array<CapFrom | null>; material: MaterialRow[]; sources: MaterialSource[] } {
  const logical = (source: string): string => sourceGroups.get(source) ?? source;
  const names = Object.keys(limbs);
  if (names.length === 0) return { parts: [], pieces: [], counts: [], capFrom: [], material: [], sources: [] };
  const problems: Problem[] = [];
  const places = bonePlaces(bones, tips);
  const parts: LimbPart[] = [];
  for (const l of names) {
    const covering = limbs[l].split !== undefined;
    limbs[l].segments.forEach((sg, k) =>
      parts.push({ limb: l, segment: k, part: sg.part, of: sg.from, ...(covering ? { covering: true } : {}), record: { name: l, segment: k, of: logical(sg.from), bone: sg.bone, ...(k === 0 ? {} : { joint: sg.joint as string, ...(sg.range === undefined ? {} : { range: [sg.range[0], sg.range[1]] as [number, number] }) }) } }),
    );
  }
  const polylines = new Map(names.map((l) => [l, limbPolyline(limbs[l], places)]));
  // The joint line above each segment (null above the first).
  const lines = new Map<string, Array<JointLine | null>>();
  for (const l of names) {
    const segs = limbs[l].segments;
    lines.set(
      l,
      segs.map((sg, k) => {
        if (k === 0) return null;
        const up = places.get(segs[k - 1].bone) as BonePlace;
        const me = places.get(sg.bone) as BonePlace;
        const end = me.end ?? (k + 1 < segs.length ? (places.get(segs[k + 1].bone) as BonePlace).at : null);
        const line = jointLine(up.at, me.at, end);
        if (line === null) {
          problems.push({
            code: 'ASSEMBLE_LIMB_JOINT',
            object: `config.limbs.${l}.segments[${k}] (joint "${String(sg.joint)}")`,
            detail: `has no joint line: "${segs[k - 1].bone}" at [${up.at.join(', ')}] and "${sg.bone}" at [${me.at.join(', ')}]${end === null ? '' : ` ending at [${end.join(', ')}]`} ${up.at[0] === me.at[0] && up.at[1] === me.at[1] ? 'stand on one point, so the upper bone has no direction' : 'point straight back at each other, so the two directions cancel'}; bones that give the limb an axis at the joint are required`,
          });
        }
        return line;
      }),
    );
  }
  refuseIfAny(problems);
  // The line each segment's pixels are split by: the joint line, or where cut_band placed the cut (issue #360).
  const cutLines = new Map([...lines].map(([l, ls]) => [l, [...ls]]));
  const placements = new Map<string, Extract<CutPlacement, { ok: true }>>();
  // Each part a limb takes, in the order the limbs first take them.
  const sources = [...new Set(parts.map((q) => q.of))];
  const pieces: Array<Built | null> = parts.map(() => null);
  const rasters = parts.map(() => newRaster(W, H));
  const regions = parts.map(() => newMask(W, H));
  /** For each part taken, which limb (index into names) owns each pixel, -1 where it has none. */
  const owners = new Map<string, Int32Array>();
  const counts: LimbCount[] = [];
  // Issue #603: which count of its cap each pixel of a lower segment's cap box was counted in, for the set exclusion.
  const capFrom: Array<CapFrom | null> = parts.map(() => null);
  const jobs: Array<{ src: string; b: Built; on: string[]; own: Int32Array; before: number }> = [];
  for (const src of sources) {
    const b = builtOf(src);
    if (b === null) continue;
    const on = names.filter((l) => limbs[l].segments.some((sg) => logical(sg.from) === logical(src)));
    const own = new Int32Array(W * H).fill(-1);
    const before = opaqueOf(b.r);
    if (before === 0 && !emptyTargets?.has(src)) {
      problems.push({ code: 'ASSEMBLE_LIMB_TAKES', object: `part "${src}" (config.limbs.${on[0]})`, detail: 'has no opaque pixel to cut; a part with art is required — the limb takes its pixels' });
      continue;
    }
    const lns = on.map((l) => polylines.get(l) as Array<[number, number]>);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (b.r.data[p * 4 + 3] === 0) continue;
        own[p] = names.indexOf(on[on.length === 1 ? 0 : nearestLimb(lns, x, y)]);
      }
    }
    // Issue #446: when a covering limb on `src` declares `split` (`line` or `edge: "painting"`), reassign `own` so
    // the covering limb's pixels across the crossing stay on the covering limb and the seam follows the declared split.
    const coverLimb = on.find((l) => limbs[l].split !== undefined);
    if (coverLimb !== undefined && on.length >= 2) {
      const coverIdx = names.indexOf(coverLimb);
      const underNames = on.filter((l) => l !== coverLimb);
      const underIndices = underNames.map((l) => names.indexOf(l));
      const underPolys = underNames.map((l) => polylines.get(l) as Array<[number, number]>);
      assignCrossedLimbs(coverIdx, polylines.get(coverLimb) as Array<[number, number]>, limbs[coverLimb].split as NonNullable<AssemblyLimb['split']>, underIndices, underPolys, b.r, OPAQUE_ALPHA_ABOVE, own);
    }
    owners.set(src, own);
    jobs.push({ src, b, on, own, before });
  }
  // Place every cut on the selected lower source before any source is split.
  // A per-part layer change does not turn a logical elbow into two uncut layers.
  for (const { src, b, on, own } of jobs) {
    // Issue #360 (item 14): each joint of this part that declares cut_band has its cut placed, on the limb's own art.
    for (const l of on) {
      const li = names.indexOf(l);
      limbs[l].segments.forEach((sg, k) => {
        if (k === 0 || sg.cut_band === undefined || sg.from !== src || logical(limbs[l].segments[k - 1].from) !== logical(src)) return;
        const line = (lines.get(l) as Array<JointLine | null>)[k] as JointLine;
        const art = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && own[y * W + x] === li && b.r.data[(y * W + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE;
        const luma = (x: number, y: number): number => luma601(b.r.data[(y * W + x) * 4], b.r.data[(y * W + x) * 4 + 1], b.r.data[(y * W + x) * 4 + 2]);
        // The joint line on no art is ASSEMBLE_LIMB_JOINT_ON_ART at the caps; nothing is placed about it.
        if (limbRun(line, art, [0, 0, W - 1, H - 1]) === null) return;
        const placed = placeCut(line, sg.cut_band, art, luma, [0, 0, W - 1, H - 1]);
        if (!placed.ok) {
          problems.push({
            code: 'ASSEMBLE_LIMB_CUT_BAND',
            object: `config.limbs.${l}.segments[${k}] (joint "${String(sg.joint)}", part "${sg.part}").cut_band`,
            detail: `is ${sg.cut_band}, and the line ${Math.abs(placed.offset)} px ${placed.offset < 0 ? 'before' : 'past'} the joint line, through [${shiftedAt(line, placed.offset).join(', ')}], crosses none of the limb's art within 1 px of that point — the band reaches past the limb there, and a cut placed off the art is no cut; a band whose every line crosses the limb is required — ${Math.abs(placed.offset) > 1 ? `cut_band ${Math.abs(placed.offset) - 1} or less` : 'leave cut_band out'}`,
          });
          return;
        }
        (cutLines.get(l) as Array<JointLine | null>)[k] = placed.line;
        placements.set(`${l}/${k}`, placed);
      });
    }
  }
  for (const { src, b, on, own, before: wholeBefore } of jobs) {
    let selectedBefore = 0;
    const segOverride = new Int32Array(W * H).fill(-1);
    const segAt = (l: string, x: number, y: number): number => {
      const segs = limbs[l].segments;
      const first = segs.findIndex((sg) => logical(sg.from) === logical(src));
      let last = first;
      while (last + 1 < segs.length && logical(segs[last + 1].from) === logical(src)) last++;
      return segmentOf(cutLines.get(l) as Array<JointLine | null>, first, last, x, y);
    };
    // Issue #400: when two forearm segments share `src` and their hand regions overlap, the overlap goes to the front
    // piece (the limb later in config.limbs) in one piece, and the back piece ends at its cuff.
    const forearms = on.flatMap((l) => {
      const li = names.indexOf(l);
      return limbs[l].segments.flatMap((sg, k) => {
        if (k === 0 || sg.joint !== 'elbow' || logical(sg.from) !== logical(src)) return [];
        const me = places.get(sg.bone) as BonePlace;
        return me.end === null ? [] : [{ limb: li, seg: k, elbow: me.at, wrist: me.end, isSeg: (x: number, y: number): boolean => segAt(l, x, y) === k }];
      });
    });
    for (let i = 0; i < forearms.length; i++) {
      for (let j = i + 1; j < forearms.length; j++) {
        assignOverlappingHands(forearms[i], forearms[j], W, H, own, segOverride);
      }
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (b.r.data[p * 4 + 3] === 0) continue;
        const l = names[own[p]];
        const k = segOverride[p] >= 0 ? segOverride[p] : segAt(l, x, y);
        const at = parts.findIndex((q) => q.limb === l && q.segment === k);
        if (parts[at].of !== src) continue;
        if (b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) selectedBefore++;
        rasters[at].data.set(b.r.data.subarray(p * 4, p * 4 + 4), p * 4);
        visibility?.copy(rasters[at], p, b.r);
        if (b.region === null || b.region.data[p] === 1) regions[at].data[p] = 1;
      }
    }
    owners.set(src, own);
    const shares = parts.map((q, i) => ({ q, i })).filter(({ q }) => q.of === src);
    const counted = shares.map(({ q, i }) => ({ part: q.part, px: opaqueOf(rasters[i]) }));
    const before = sourceGroups.has(src) ? selectedBefore : wholeBefore;
    const sum = counted.reduce((a, c) => a + c.px, 0);
    if (sum !== before) {
      problems.push({ code: 'ASSEMBLE_COUNTS_ADD_UP', object: `part "${src}" (config.limbs)`, detail: `opaque px: ${before} before the limbs, ${sum} over their parts; equal is required (a bug in the assembler, not in the inputs)` });
    }
    for (const { q, i } of shares) {
      const writers = b.writers?.slice();
      pieces[i] = { ...b, writers, r: rasters[i], region: regions[i], merged: mergedIn(b, regions[i]) };
      if (count(regions[i], regions[i]) === 0 && opaqueOf(rasters[i]) === 0 && !emptyTargets?.has(q.part)) {
        problems.push({
          code: 'ASSEMBLE_LIMB_PIXELS',
          object: `config.limbs.${q.limb}.segments[${q.segment}] (part "${q.part}")`,
          detail: `takes 0 of "${src}"'s ${before} opaque pixel(s); a segment with art is required — the joint lines through the bones' origins put none of the limb's pixels on this segment, or another limb's polyline lies nearer every one: move the bones onto the limb's art`,
        });
      }
    }
    counts.push({ of: src, before, shares: counted, joints: [] });
  }
  refuseIfAny(problems);
  // The caps, after every part is split, so a cap reads the limb's art in the layer as the painting has it.
  for (const l of names) {
    const segs = limbs[l].segments;
    segs.forEach((sg, k) => {
      if (k === 0) return;
      const line = (lines.get(l) as Array<JointLine | null>)[k] as JointLine;
      const li = names.indexOf(l);
      const upFrom = segs[k - 1].from;
      const art = (x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const p = y * W + x;
        for (const src of new Set([upFrom, sg.from])) {
          const b = builtOf(src);
          if (b !== null && owners.get(src)?.[p] === li && b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) return true;
        }
        return false;
      };
      const sharedArt = (x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const p = y * W + x;
        for (const src of new Set([upFrom, sg.from])) {
          const b = builtOf(src);
          if (b !== null && b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) return true;
        }
        return false;
      };
      const hasCoverSplit = names.some((other) => other !== l && limbs[other].split !== undefined && limbs[other].segments.some((osg) => osg.from === upFrom || osg.from === sg.from));
      const object = `config.limbs.${l}.segments[${k}] (joint "${String(sg.joint)}", part "${sg.part}")`;
      const run = limbRun(line, art, [0, 0, W - 1, H - 1]) ?? (hasCoverSplit ? limbRun(line, sharedArt, [0, 0, W - 1, H - 1]) : null);
      if (run === null && emptyTargets?.has(sg.part)) return;
      if (run === null) {
        problems.push({
          code: 'ASSEMBLE_LIMB_JOINT_ON_ART',
          object,
          detail: `the joint, "${sg.bone}"'s origin at [${line.at.join(', ')}], lies on none of the limb's art within 1 px along its joint line (${offLineFigure(nearestOnLine(line, art, [0, 0, W - 1, H - 1]))}), so the limb has no width there to size the cap by; a bone origin on the limb's art (alpha above ${OPAQUE_ALPHA_ABOVE}) is required — move the bone onto the joint`,
        });
        return;
      }
      // The width to 3 places (src/round.ts): a measured length, and a radius the line and the record print as read.
      const w3 = pyRound(run[1] - run[0] + 1, 3);
      // Issue #360: under cap_shape "disc" the radius is the half-width about the joint (src/limbs.ts), to 3 places as well.
      // Issue #579: cap_shape "ball" is that disc and its upper half, and its lower half too (below).
      const ball = sg.cap_shape === 'ball';
      const disc = sg.cap_shape === 'disc' || ball;
      const half = halfWidthAbout(run);
      if (disc && half <= 0) {
        problems.push({
          code: 'ASSEMBLE_LIMB_JOINT_ON_ART',
          object,
          detail: `the joint, "${sg.bone}"'s origin at [${line.at.join(', ')}], lies on the edge of the limb's art along its joint line — the run of art reaches ${pyRound(run[1] + 0.5, 3)} px from it one way and ${pyRound(0.5 - run[0], 3)} px the other — so cap_shape "${String(sg.cap_shape)}" has no half-width about it; a bone origin inside the limb's art is required — move the bone onto the joint`,
        });
        return;
      }
      const radius = disc ? pyRound(half, 3) : w3 / 2;
      const box = capBox(line.at, radius);
      const at = parts.findIndex((q) => q.limb === l && q.segment === k);
      const upAt = parts.findIndex((q) => q.limb === l && q.segment === k - 1);
      const upper = rasters[upAt];
      if (sg.hybrid !== undefined) {
        // Geometry only: the band replaces the cap, and never reads hidden fill.
        parts[at].record.cap = { at: [...line.at], width: w3, radius, box, layer_px: 0, missing_px: 0 };
        return;
      }
      // Issue #359: the lower segment's part's hidden-art layer is its cap when the segment names no cap image; with one named, a refusal.
      const hidden = hiddenOf(sg.from);
      if (hidden !== null && sg.cap !== undefined) {
        problems.push({ code: 'ASSEMBLE_HIDDEN_ONE_SOURCE', object: `${object}.cap`, detail: `names ${sg.cap}, and "${sg.from}" also has the hidden-art layer ${hidden.layer}; one source of the cap's art is required — remove cap, or the hidden-art layer` });
        return;
      }
      const img = sg.cap === undefined ? (hidden === null ? null : boxOf(hidden.raster, box[0], box[1], box[2], box[3], visibility)) : (caps.get(`${l}/${k}`) ?? null);
      if (sg.cap !== undefined && img === null) {
        problems.push({ code: 'ASSEMBLE_LIMB_CAP_PRESENT', object: `${object}.cap`, detail: `names ${sg.cap}, and no image was handed to the stage for it; the decoded PNG is required (a caller of assemble() reads the file)` });
        return;
      }
      if (img !== null && (img.width !== box[2] || img.height !== box[3])) {
        problems.push({
          code: 'ASSEMBLE_LIMB_CAP_SIZE',
          object: `${object}.cap`,
          detail: `${String(sg.cap)} is ${img.width}x${img.height}; the cap's box is ${box[2]}x${box[3]} at ${box[0]},${box[1]} (the pixels within ${radius} px of the joint, in rig pixels), and an image of exactly that size is required — its pixel (i, j) is rig pixel (${box[0]} + i, ${box[1]} + j)`,
        });
        return;
      }
      const lower = rasters[at];
      const capWrite = (p: number, data: Uint8ClampedArray, offset: number): void => {
        const ids = (pieces[at] as Built).writers;
        if (ids !== undefined && !rgbaEqual(lower.data, p * 4, data, offset)) ids[p] = AW.limbCap;
      };
      const lowerSrc = builtOf(sg.from) as Built;
      // Issue #360 (cut_band): the cap's pixels are the disc's on the upper side of the cut, wherever it was placed.
      const cut = (cutLines.get(l) as Array<JointLine | null>)[k] as JointLine;
      const placed = placements.get(`${l}/${k}`);
      const ownLower = owners.get(sg.from) as Int32Array;
      let layerPx = 0;
      let imagePx = 0;
      let upperPx = 0;
      let missing = 0;
      // Issue #557: the cap's shortfall by side of the limb's axis (left: across >= 0), and how much of it lies within
      // the half-width about the joint, the disc cap_shape "disc" would keep.
      let shortLeft = 0;
      let shortRight = 0;
      let shortInHalf = 0;
      // Issue #579: the ball's lower half — written from the image where the lower piece's pixel is transparent, kept
      // where the piece has a pixel, missing where neither gives one.
      let lowerPx = 0;
      let lowerKept = 0;
      let lowerMissing = 0;
      const from: CapFrom = { box, codes: new Uint8Array(Math.max(0, box[2]) * Math.max(0, box[3])) };
      const mark = (x: number, y: number, code: number): void => {
        from.codes[(y - box[1]) * box[2] + (x - box[0])] = code;

      };
      for (let y = Math.max(0, box[1]); y < Math.min(H, box[1] + box[3]); y++) {
        for (let x = Math.max(0, box[0]); x < Math.min(W, box[0] + box[2]); x++) {
          if (!inDisc(line.at, radius, x, y)) continue;
          const p = y * W + x;
          const u = img === null ? -1 : ((y - box[1]) * img.width + (x - box[0])) * 4;
          if (pastJoint(cut, x, y)) {
            if (!ball) continue;
            // Transparent is alpha 0, the reading the upper half's fill gives a layer's and the image's pixel: no pixel the
            // lower piece paints, however faint, changes.
            if (lower.data[p * 4 + 3] > 0) {
              lowerKept++;
              mark(x, y, CAP_FROM_LOWER_KEPT);
            } else if (img !== null && img.data[u + 3] > 0) {
              capWrite(p, img.data, u);
              lower.data.set(img.data.subarray(u, u + 4), p * 4);
              visibility?.copy(lower, p, img, u / 4);
              lowerPx++;
              mark(x, y, CAP_FROM_LOWER);
            } else {
              lowerMissing++;
              missing++;
              if (jointOffsets(line, x, y).across >= 0) shortLeft++;
              else shortRight++;
            }
            continue;
          }
          if (img !== null && img.data[u + 3] > 0) {
            capWrite(p, img.data, u);
              lower.data.set(img.data.subarray(u, u + 4), p * 4);
              visibility?.copy(lower, p, img, u / 4);
            imagePx++;
            mark(x, y, CAP_FROM_IMAGE);
          } else if (ownLower[p] === li && lowerSrc.r.data[p * 4 + 3] > 0) {
            capWrite(p, lowerSrc.r.data, p * 4);
            lower.data.set(lowerSrc.r.data.subarray(p * 4, p * 4 + 4), p * 4);
            visibility?.copy(lower, p, lowerSrc.r);
            layerPx++;
            mark(x, y, CAP_FROM_LAYER);
          } else if (upper.data[p * 4 + 3] > 0) {
            // Issue #360: the disc is filled from the art — the upper segment's, where the lower's layer has none.
            // Issue #557: under either shape — the half-disc too takes the neighbouring segment's pixels, so a cap is
            // short only where no layer of the limb gives a pixel.
            capWrite(p, upper.data, p * 4);
            lower.data.set(upper.data.subarray(p * 4, p * 4 + 4), p * 4);
            visibility?.copy(lower, p, upper);
            upperPx++;
            mark(x, y, CAP_FROM_UPPER);
          } else {
            missing++;
            if (jointOffsets(line, x, y).across >= 0) shortLeft++;
            else shortRight++;
            if (inDisc(line.at, half, x, y)) shortInHalf++;
          }
        }
      }
      if (img !== null && imagePx + lowerPx === 0 && hidden === null && !emptyTargets?.has(sg.part)) {
        problems.push({
          code: 'ASSEMBLE_LIMB_CAP_EMPTY',
          object: `${object}.cap`,
          detail: ball
            ? `${String(sg.cap)} gives none of the cap's pixels: it is transparent over the disc's upper half and over every pixel of its lower half where "${sg.part}"'s layer is transparent (cap_shape "ball", issue #579); an image that gives at least one is required — to keep the layer's cap, drop cap`
            : `${String(sg.cap)} is transparent over every one of the cap's pixels; an image that gives at least one is required — to keep the layer's cap, drop cap`,
        });
        return;
      }
      // Issue #360: under edge "feather", the upper piece fades out across the cap, over the lower's opaque pixels only.
      let featheredPx = 0;
      let band = 0;
      if (sg.edge === 'feather') {
        const upperRegion = regions[upAt];
        const upPiece = pieces[upAt] as Built;
        const featheredMask = (upPiece.feathered ??= newMask(W, H));
        band = pyRound(Math.max(0, coveredRadius(line.at, radius, (x, y) => x >= 0 && y >= 0 && x < W && y < H && lower.data[(y * W + x) * 4 + 3] === 255)), 3);
        const fb = capBox(line.at, band);
        for (let y = Math.max(0, fb[1]); y < Math.min(H, fb[1] + fb[3]); y++) {
          for (let x = Math.max(0, fb[0]); x < Math.min(W, fb[0] + fb[2]); x++) {
            if (band === 0 || !inDisc(line.at, band, x, y) || pastJoint(cut, x, y)) continue;
            const p = y * W + x;
            const ua = upper.data[p * 4 + 3];
            if (ua === 0) continue;
            const o = jointOffsets(line, x, y);
            const na = Math.floor(ua * featherWeight(band, o.along, o.across, placed?.offset ?? 0) + 0.5);
            if (na === ua) continue;
            if (na === 0) upper.data.fill(0, p * 4, p * 4 + 4);
            else upper.data[p * 4 + 3] = na;
            visibility?.forgetNative(upper, p);
            // Issue #444: a pixel the feather ramp fades to alpha <= OPAQUE_ALPHA_ABOVE is no longer opaque on the
            // upper piece (its opacity is carried by the lower segment's opaque cap beneath), so it leaves the upper
            // piece's region and its remaining ramp is marked feathered so pushBackFringe does not clear the fade.
            if (na <= OPAQUE_ALPHA_ABOVE) upperRegion.data[p] = 0;
            else featheredMask.data[p] = 1;
            if (upPiece.writers !== undefined) upPiece.writers[p] = AW.limbFeather;
            featheredPx++;
          }
        }
      }
      const cap: CapRecord = {
        at: [line.at[0], line.at[1]],
        width: w3,
        radius,
        box,
        layer_px: layerPx,
        ...(img === null ? {} : { image_px: imagePx }),
        ...(hidden === null ? {} : { image_layer: hidden.layer }),
        missing_px: missing,
        ...(missing === 0 ? {} : { short_px: { left: shortLeft, right: shortRight } }),
        ...(ball
          ? { shape: 'ball' as const, upper_px: upperPx, lower_px: lowerPx, lower_kept_px: lowerKept, lower_missing_px: lowerMissing }
          : disc
            ? { shape: 'disc' as const, upper_px: upperPx }
            : upperPx === 0
              ? {}
              : { upper_px: upperPx }),
        ...(sg.edge === 'feather' ? { edge: 'feather' as const, feather_radius: band, feathered_px: featheredPx } : {}),
        ...(placed === undefined
          ? {}
          : {
              cut_band: sg.cut_band as number,
              cut_offset: placed.offset,
              cut_at: shiftedAt(line, placed.offset),
              cut_crossed: placed.crossed,
              joint_crossed: placed.jointCrossed,
              band_px: placed.bandPx,
              ...(placed.strokeLumaMax === null ? {} : { stroke_luma_max: placed.strokeLumaMax }),
            }),
      };
      if (hidden !== null) readHidden(hidden.layer, `config.limbs.${l}.segments[${k}].cap (part "${sg.part}")`);
      parts[at].record.cap = cap;
      capFrom[at] = from;
      const c = counts.find((q) => q.of === sg.from);
      if (c !== undefined && sg.hybrid === undefined) c.joints.push({ limb: l, joint: String(sg.joint), part: sg.part, upper: segs[k - 1].part, cap, from: sg.from, upperFrom: upFrom, half: pyRound(half, 3), shortInHalf });
    });
  }
  refuseIfAny(problems);
  // Issue #399: transfer the continuous source band after the cut control has
  // measured its joint. Remove its caps: only immutable source pixels enter the band.
  for (const l of names) {
    const segs = limbs[l].segments;
    segs.forEach((sg, k) => {
      if (sg.hybrid === undefined || k === 0) return;
      const object = `config.limbs.${l}.segments[${k}].hybrid`;
      if (sg.from !== segs[k - 1].from) {
        problems.push({ code: 'ASSEMBLE_HYBRID_SOURCE', object, detail: `takes "${sg.from}" below and "${segs[k - 1].from}" above; one continuous source layer is required — select the same layer for both rigid neighbours` });
        return;
      }
      const line = (lines.get(l) as Array<JointLine | null>)[k] as JointLine;
      const source = builtOf(sg.from) as Built;
      const li = names.indexOf(l), own = owners.get(sg.from) as Int32Array;
      const art = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && own[y * W + x] === li && source.r.data[(y * W + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE;
      const run = limbRun(line, art, [0, 0, W - 1, H - 1]);
      if (run === null && emptyTargets?.has(sg.hybrid.part)) return;
      const measuredWidth = run === null ? 0 : 2 * halfWidthAbout(run);
      const width = sg.hybrid.width ?? measuredWidth;
      const upper = places.get(segs[k - 1].bone) as BonePlace;
      const lower = places.get(sg.bone) as BonePlace;
      const reach = (p: readonly number[]): number => Math.abs((p[0] - line.at[0]) * line.axis[0] + (p[1] - line.at[1]) * line.axis[1]);
      const end = lower.end;
      const prev = k > 1 ? segs[k - 1].hybrid?.width : undefined;
      if (run === null || !(width > 0) || end === null || width / 2 >= Math.min(reach(upper.at), reach(end)) || (prev !== undefined && (prev + width) / 2 >= reach(upper.at))) {
        problems.push({ code: 'ASSEMBLE_HYBRID_WIDTH', object, detail: `width ${width} rig px at [${line.at.join(', ')}]; a positive art crossing and a band strictly inside both bone spans, without adjacent-band overlap, are required` });
        return;
      }
      const upAt = parts.findIndex((q) => q.limb === l && q.segment === k - 1 && q.record.band === undefined);
      const loAt = parts.findIndex((q) => q.limb === l && q.segment === k && q.record.band === undefined);
      const earlier = parts.filter((q) => q.limb === l && q.record.band !== undefined);
      const overlap = earlier.find((q) => {
        const h = q.record.band as NonNullable<LimbRecord['band']>;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          if (!art(x, y)) continue;
          const d = Math.abs((x + 0.5 - h.at[0]) * h.axis[0] + (y + 0.5 - h.at[1]) * h.axis[1]);
          if (d <= h.width / 2 + 1 && Math.abs(jointOffsets(line, x, y).along) <= width / 2 + 1) return true;
        }
        return false;
      });
      if (overlap !== undefined) {
        problems.push({ code: 'ASSEMBLE_HYBRID_OVERLAP', object, detail: `overlaps band "${overlap.part}" on source art; disjoint joint bands are required — reduce their widths` });
        return;
      }
      const r = newRaster(W, H), region = newMask(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (own[p] !== li) continue;
        const along = jointOffsets(line, x, y).along;
        // One source pixel of overlap at each boundary keeps bilinear samples
        // opaque. The overlap is wholly bound to the matching rigid carrier.
        if (Math.abs(along) <= width / 2 + 1) {
          r.data.set(source.r.data.subarray(p * 4, p * 4 + 4), p * 4);
          visibility?.copy(r, p, source.r);
          region.data[p] = source.region === null ? 1 : source.region.data[p];
        }
        if (along > -width / 2) { rasters[upAt].data.fill(0, p * 4, p * 4 + 4); regions[upAt].data[p] = 0; }
        if (along < width / 2) { rasters[loAt].data.fill(0, p * 4, p * 4 + 4); regions[loAt].data[p] = 0; }
      }
      const base = parts[loAt].record;
      const geometry = {
        upper: segs[k - 1].bone, width, measured_width: measuredWidth,
        radius: (base.cap as CapRecord).radius,
        at: [...line.at] as [number, number], axis: [...line.axis] as [number, number],
      };
      delete base.cap;
      base.hybrid = { part: sg.hybrid.part, ...geometry };
      capFrom[loAt] = null;
      parts.push({ limb: l, segment: k, part: sg.hybrid.part, of: sg.from, record: { name: l, segment: k, of: base.of, bone: sg.bone, joint: sg.joint, band: geometry } });
      const writers = source.writers?.slice();
      pieces.push({ ...source, writers, r, region, merged: mergedIn(source, region) });
      capFrom.push(null);
      // Existing piece objects refer to the same raster and mask.
      for (const i of [upAt, loAt]) (pieces[i] as Built).merged = mergedIn(pieces[i] as Built, regions[i]);
    });
  }
  refuseIfAny(problems);
  const material: MaterialRow[] = [];
  const sourceReadings: MaterialSource[] = [];
  for (const l of names) limbs[l].segments.forEach((sg, k) => {
    if (k === 0) return;
    const line = (lines.get(l) as Array<JointLine | null>)[k];
    if (line === null) return;
    const lo = parts.findIndex(p => p.part === sg.part);
    const source = [...new Set([limbs[l].segments[k - 1].from, sg.from])].flatMap(name => {
      const b = builtOf(name);
      if (b === null) return [];
      // Match segmentation and cap source ownership, after crossing/hand reassignment.
      // Evidence must never borrow another limb's island or mutate its source raster.
      const image = { ...b.r, data: b.r.data.slice() };
      const owned = owners.get(name), li = names.indexOf(l);
      for (let p = 0; p < W * H; p++) if (owned?.[p] !== li) image.data.fill(0, p * 4, p * 4 + 4);
      return [{ x: 0, y: 0, image }];
    });
    const own = [lo, ...(sg.hybrid === undefined ? [] : [parts.findIndex(p => p.part === sg.hybrid?.part)])].filter(i => i >= 0).map(i => ({ x: 0, y: 0, image: (pieces[i] as Built).r }));
    const t: [number, number] = [-line.axis[1], line.axis[0]], r = edgeLength(W, H);
    const edge: MaterialEdge = { a: [line.at[0] - r * t[0], line.at[1] - r * t[1]], b: [line.at[0] + r * t[0], line.at[1] + r * t[1]], inward: line.axis };
    sourceReadings.push(materialSource(sg.part, [...new Set([limbs[l].segments[k - 1].from, sg.from])], [edge], source));
    material.push(...materialRows(sg.part, undefined, [edge], source, own).map(row => ({ ...row, joint: String(sg.joint) })));
  });
  return { parts, pieces: pieces as Built[], counts, capFrom, material, sources: sourceReadings };
}

// ---------------------------------------------------------------------------
// the stage
// ---------------------------------------------------------------------------

/** Opt-in ownership accounting, separate from source projection and authored provenance. */
export interface DriftYieldReading {
  part: string;
  from: string;
  refusedCandidates: number;
  yielded: number;
  /** Non-core pixels on an original 8-connected part body seeded by a yielded core. Included in yielded. */
  yieldedRim: number;
  /** Yielded refusals also accepted by projection closing; removed from the written projected count. */
  yieldedTaken: number;
  /** Accepted own-core samples finished to painting RGB near a yielded core (#841); alpha is unchanged. */
  finishedProjection?: number;
  /** Original refused pixels explicitly kept from their own layer (#825). */
  preserved?: number;
  skipped: { merge: number; ring: number; notOpaque: number; noMatchingBehind: number };
  /** Informational only: no fixed global-holder eligibility guard is used. */
  originalGlobalHolderWouldSkip: number;
  originalHolders: Array<{ part: string | null; px: number }>;
  finalHolders: Array<{ part: string | null; px: number }>;
}

export interface SoftOcclusionReading {
  part: string;
  /** Config accepts original plan names, not derived cut/limb output names. */
  sourcePart?: string;
  from: string;
  changed: number;
  kept: number;
  front: Array<{ part: string; px: number }>;
}

/** Informational source/layer disagreement under actual soft front cover; no gate. */
export function softOcclusionLine(r: SoftOcclusionReading): string {
  return `drift: "${r.part}" source re-take changed ${r.changed} own-layer px of ${r.from} under soft front cover (${r.front.map(q => `"${q.part}" ${q.px} px`).join(', ')}; alpha > 0 and < ${CORE_ALPHA}); ${r.kept > 0 ? `kept ${r.kept} original own-layer px (assemble.keep_under_occluders)` : `inspect its own amodal layer and motion extremes; to retain those samples ${r.sourcePart === undefined ? `resolve ${r.from} to its original assemble.plan part before setting assemble.keep_under_occluders` : `set assemble.keep_under_occluders: ["${r.sourcePart}"]`}`}; informational, not a drift-refusal or uncovered-hole gate`;
}

export interface AssembleResult {
  /** Direct projection-input cover; separate from final output visibility. */
  sourceCover: SourceCoverReading;
  /** Compressed per-pixel classification, present only when requested. */
  stageMap?: StageMap;
  /** The already-resampled opaque painting used by this assembly. */
  paintingInRig: Raster;
  /** Report-only residual candidates, present after the visible edge pass. */
  edgeResiduals?: EdgeResidualReport;
  /** Report-only source re-take under actual soft front support (#825). */
  softOcclusion?: SoftOcclusionReading[];
  /** Informational only; never serialized into parts.json. */
  cropClipped?: string[];
  /** Report-only front-part painting colour carried by an edited part (#1290). */
  editedPartFrontColours?: EditedPartFrontColourReading[];
  parts: PartsFile;
  /** In plan order, each cropped to its record's box. */
  images: PlacedPart[];
  recomposite: Raster;
  /** `recompositeErrorMap`: uncovered error pixels red, covered ones blue, the painting dimmed grey. */
  errorMap: Raster;
  /** Under `config.scene` (issue #242), the figure the recomposite was read inside ({@link figureImage}); null otherwise. */
  figure: Raster | null;
  /** Under `config.scene` (issue #1297), the figure mask's soft rim and outside-all-parts counts; absent otherwise. */
  figureMask?: FigureMaskReading;
  figures: RecompositeFigures;
  /** What each `assemble.cuts` entry took, counted when it was made (`cutLines`); empty without cuts. */
  cuts: CutCount[];
  /** Console-only source-edge support (#888); never serialized into parts.json. */
  cutMaterial: MaterialRow[];
  materialSources: MaterialSource[];
  /** Independent authored masks frozen before any art-dependent partition. */
  supportDomains: SupportDomain[];
  /** Transient native source observation reused by build, never serialized. */
  supportFigure?: Mask;
  /** What each `config.limbs` limb cut, per part it took and per joint (`limbLines`); empty without limbs (issue #349). */
  limbs: LimbCount[];
  /** The full-run layers the plan does not take from the full run whose uncovered error holds a body (`uncoveredErrorLayers`); empty otherwise. */
  uncovered: UncoveredErrorLayer[];
  /** The partition of uncovered error pixels into no-layer and on-a-layer components (`holeKinds`, issue #351). */
  holeKinds: HoleKinds;
  /** The parts whose `DRIFT_LIMIT` refusals hold a body another part holds in the draw order (`driftBodies`), in draw order; empty otherwise. */
  drift: DriftBodies[];
  /** Present only under the opt-in; includes skipped original-source populations and actual holders. */
  yieldReadings?: DriftYieldReading[];
  /** Every hidden-art layer of the runs read (issue #359) and what read it (`hiddenLines`); empty when the runs hold none. */
  hidden: HiddenArtUse[];
  seamRule: SeamRule;
  projectRule: ProjectRule;
  /** Issue #953: what `paintingEdges` resolved, under `projectRule: 'visible'` only. */
  paintingEdges?: PaintingEdgeReading;
  /** Issue #996: {@link groundRingShare} of the painting in the rig, read by the ground WARN. */
  groundShare: number;
  depthReadings?: Array<{ from: string; reading: import('./depthsheets.ts').DepthReading }>;
  /** Visible registered samples clamped within <1 source pixel of a crop. */
  depthClamps?: Array<{ part: string; samples: number }>;
  /** Issue #492: head-canvas pixels filled by `config.assemble.head_face_underfill: true` when > 0. */
  headFaceUnderfillPx?: number;
  /** Issue #587: what each `exclude` entry took, in entry order; empty without one. */
  excluded: ExcludedCount[];
  /** Issue #588: what each limb segment part cut from a `limbIslands` part of more than one island kept; empty otherwise. */
  islands: IslandCount[];
  /** Issue #609: what each limb segment part cut from a `limbIslands` part of one island that `otherLimbs` take kept; empty otherwise. */
  splits: SplitCount[];
  /** Issue #637: source-transparent cap pixels assigned before preservation, in either source-art door. */
  capSplits: SplitCount[];
  /** Issue #1231: what each `edge_splits` entry moved before projection; empty without one. */
  edgeSplits: EdgeSplitReading[];
  /** Issue #1246: `ASSEMBLE_OCCLUDER_UNHELD` WARN lines when `part` is omitted and occluder px are unheld at rest. */
  occluderUnheldWarnings?: string[];
  /** Issue #1230: each cut's derived fill mask on the painting's grid (`source.width x source.height`), in cut order; present when `cuts` is non-empty. */
  cutFillMasks?: Array<{ into: string; from: string; mask: Raster }>;
}

/** Issue #953: the edge pixels `paintingEdges` resolved, the part pixels it changed, and the edge pixels it left, by reason. */
export interface PaintingEdgeReading {
  allocation: PaintingAllocationReading;
  resolved: number;
  unseparated: number;
  changed: number;
  skipped: PaintingEdgeSkips;
}

/** A hidden-art layer of a run (issue #359) and what read it: `cuts[i].under`, or a limb segment's cap; none is said. */
export interface HiddenArtUse {
  /** `<run>:<layer>:hidden`. */
  layer: string;
  readBy: string[];
}

/** A part's hidden art in rig space (issue #359): the layer's `<run>:<name>`, and the layer warped as its run's layers are. */
interface HiddenArt {
  layer: string;
  raster: Raster;
}

/**
 * The hidden art each part may read (issue #359, `HIDDEN_SUFFIX` in
 * `src/tags.ts`), by part name: a plan part takes the hidden-art layer of
 * the layer its row takes, from the same run, and a cut's piece takes its
 * base's. The layer is placed and warped into the rig exactly as its run's
 * drawn layers are (`placeLayer`, `layerToRig`) — no ghost clean-up, because
 * it is the artist's own art, not See-through's.
 */
export function hiddenArtByPart(plan: readonly PlanEntry[], cuts: readonly Cut[], sets: { full: LayerSet; head: LayerSet }, frame: Frame, resolution: number, visibility?: PartVisibility): Map<string, HiddenArt> {
  const out = new Map<string, HiddenArt>();
  const warped = new Map<string, HiddenArt>();
  for (const [name, run, tag] of plan) {
    const h = sets[run].hidden.find((x) => x.of === tag);
    if (h === undefined) continue;
    const key = `${run}:${h.name}`;
    let art = warped.get(key);
    if (art === undefined) {
      art = { layer: key, raster: layerToRig(placeLayer(h, resolution, visibility), frame, run, visibility) };
      warped.set(key, art);
    }
    out.set(name, art);
  }
  for (const q of cuts) {
    const art = out.get(q.from);
    if (art !== undefined) out.set(q.into, art);
  }
  return out;
}

function visibilityCrop(image: Raster, x: number, y: number, w: number, h: number, visibility?: PartVisibility): Raster {
  const result = crop(image, x, y, w, h);
  visibility?.rows(result, image, x, y, w, h);
  return result;
}

/** Pixels over the box, transparent where the box reaches past the image. */
export function boxOf(r: Raster, x0: number, y0: number, w: number, h: number, visibility?: PartVisibility): Raster {
  const out = newRaster(w, h);
  for (let y = 0; y < h; y++) {
    const sy = y0 + y;
    if (sy < 0 || sy >= r.height) continue;
    for (let x = 0; x < w; x++) {
      const sx = x0 + x;
      if (sx < 0 || sx >= r.width) continue;
      out.data.set(r.data.subarray((sy * r.width + sx) * 4, (sy * r.width + sx) * 4 + 4), (y * w + x) * 4);
      visibility?.copy(out, y * w + x, r, sy * r.width + sx);
    }
  }
  return out;
}

/**
 * One line per hidden-art layer (issue #359), in the runs' order:
 * `  hidden art: full:topwear:hidden -> cuts[0].under (part "tail")`, or,
 * read by nothing, the two places that would read it. No line when the runs
 * hold none, so an input without one prints what it printed before.
 */
export function hiddenLines(uses: readonly HiddenArtUse[]): string[] {
  return uses.map((u) =>
    u.readBy.length > 0
      ? `  hidden art: ${u.layer} -> ${u.readBy.join(', ')}`
      : `  hidden art: ${u.layer} -> read by nothing: no cut takes a piece of its layer's part and no limb segment below a joint takes that part, so it fills no under and no cap`,
  );
}

function tagsOf(set: LayerSet): Set<string> {
  return new Set(set.layers.map((l) => l.name));
}

/**
 * Refuse, by name, every plan and extend entry whose tag its run does not
 * hold. Collected before any pixel work.
 */
export function checkPlanAgainstRuns(plan: PlanEntry[], extend: Extend[], full: LayerSet, head: LayerSet): void {
  const tags = { full: tagsOf(full), head: tagsOf(head) };
  const problems: Problem[] = [];
  const known = (run: Run): string => [...tags[run]].sort().join(', ');
  plan.forEach(([name, run, tag], i) => {
    if (!tags[run].has(tag)) {
      problems.push({
        code: 'ASSEMBLE_PLAN_TAG_IN_RUN',
        object: `config.assemble.plan[${i}] (part "${name}")`,
        detail: `takes ${run}:${tag}; the ${run} run has no layer "${tag}" — it holds ${known(run)}`,
      });
    }
  });
  extend.forEach((e, i) => {
    if (!tags[e.run].has(e.tag)) {
      problems.push({
        code: 'ASSEMBLE_EXTEND_TAG_IN_RUN',
        object: `config.assemble.extend_below_crop[${i}] (part "${e.part}")`,
        detail: `takes ${e.run}:${e.tag}; the ${e.run} run has no layer "${e.tag}" — it holds ${known(e.run)}`,
      });
    }
  });
  refuseIfAny(problems);
}

/**
 * What a single run (issue #359, no `--head`) is held to, every refusal at
 * once:
 *
 * - `ASSEMBLE_SINGLE_RUN_FACE`: the run holds no layer with an opaque pixel
 *   for one of {@link SINGLE_RUN_FACE_TAGS} — the parts the head run exists
 *   to separate. One problem per tag missing.
 * - `ASSEMBLE_SINGLE_RUN_PLAN`: a plan row takes the head run, or an
 *   `extend_below_crop` entry continues a part below a head crop. There is
 *   no head run and no crop; every row takes `full`.
 *
 * `plan` and `extend` are null for `--propose-plan`, which writes them.
 */
export function checkSingleRun(full: LayerSet, plan: readonly PlanEntry[] | null, extend: readonly Extend[] | null): void {
  const problems: Problem[] = [];
  for (const tag of SINGLE_RUN_FACE_TAGS) {
    const l = full.layers.find((x) => x.name === tag);
    if (l === undefined || l.opaquePx === 0) {
      problems.push({
        code: 'ASSEMBLE_SINGLE_RUN_FACE',
        object: `the full run (${full.source})`,
        detail: `${l === undefined ? `holds no layer "${tag}"` : `holds a layer "${tag}" with no opaque pixel (alpha above ${OPAQUE_ALPHA_ABOVE})`}; with no --head, one run must hold the face parts — ${SINGLE_RUN_FACE_TAGS.join(', ')}, each painted — or a head run (--head) is required`,
      });
    }
  }
  (plan ?? []).forEach(([name, run], i) => {
    if (run === 'head') problems.push({ code: 'ASSEMBLE_SINGLE_RUN_PLAN', object: `config.assemble.plan[${i}] (part "${name}")`, detail: 'takes the head run, and with no --head there is none; "full" is required — the one run holds every layer' });
  });
  (extend ?? []).forEach((e, i) => {
    problems.push({ code: 'ASSEMBLE_SINGLE_RUN_PLAN', object: `config.assemble.extend_below_crop[${i}] (part "${e.part}")`, detail: 'continues a part below the head crop, and with no --head there is no crop; no extend_below_crop entry is required — remove it' });
  });
  refuseIfAny(problems);
}

/** All output pieces that consume a taken source, including cut-to-limb paths.
 * Painting patches have no source-part edge in the supported Patch schema. */
export function regionTakeTargets(names: readonly string[], cuts: readonly Cut[], limbs: Readonly<Record<string, AssemblyLimb>> = {}): ReadonlySet<string> {
  const targets = new Set(names);
  const edges = cuts.map(c => ({ from: c.from, into: c.into }));
  for (const limb of Object.values(limbs)) for (const [index, segment] of limb.segments.entries()) {
    edges.push({ from: segment.from, into: segment.part });
    // A lower cap can copy the upper segment's source art.
    if (index > 0) edges.push({ from: limb.segments[index - 1].from, into: segment.part });
    if (segment.hybrid !== undefined) edges.push({ from: segment.from, into: segment.hybrid.part });
  }
  // Set iteration visits newly added descendants and terminates on cycles.
  for (const source of targets) for (const edge of edges) if (edge.from === source) targets.add(edge.into);
  return targets;
}

/** Retain neighbour pixels and their matching records after every coupled edit. */
export function retainRegionNeighbours(placed: PlacedPart[], before: readonly PlacedPart[], targets: ReadonlySet<string>): void {
  const originals = new Map(before.map(p => [p.record.name, p]));
  for (let i = 0; i < placed.length; i++) {
    if (targets.has(placed[i].record.name)) continue;
    const original = originals.get(placed[i].record.name);
    if (original === undefined) throw new PartsError([{
      code: 'ASSEMBLE_REGION_TAKE_CONTAINMENT', object: `part "${placed[i].record.name}"`,
      detail: 'has no pre-take counterpart; unchanged neighbour pixels and their measurements are required',
    }]);
    placed[i] = original;
  }
  if (before.some(p => !targets.has(p.record.name) && !placed.some(q => q.record.name === p.record.name))) throw new PartsError([{
    code: 'ASSEMBLE_REGION_TAKE_CONTAINMENT', object: 'config.assemble.take',
    detail: 'removed a non-target part; unchanged neighbour pixels and their measurements are required',
  }]);
}

/**
 * Run the stage in memory. Everything that can be refused is refused before
 * this returns; nothing here writes a file, so a caller that writes only
 * after this returned writes only after green.
 */
export function assemble(input: AssembleInput): AssembleResult {
  const contexts = (input.editedParts?.length ?? 0) === 0 ? undefined : new Map<PlacedPart, EditedPartContext>();
  // The internal map preserves classifications across region restoration even
  // when the caller does not request the report-only sidecar.
  const working = contexts === undefined ? input : { ...input, stageMap: true };
  if (input.regionTake === undefined) {
    const result = assembleParts(working, undefined, null, undefined, contexts);
    if (contexts !== undefined && input.stageMap !== true) delete result.stageMap;
    return result;
  }
  const targets = regionTakeTargets(input.regionTake.targets, input.cuts, input.limbs);
  const counterfactual = input.projectRule === 'core' ? { cleanup: new Map<string, RunLayer[]>(), seam: new Map<string, Uint8Array>() } : undefined;
  const before = assembleParts({ ...working, editedParts: undefined, full: input.regionTake.full, head: input.regionTake.head, regionTake: undefined, requireHiddenExtent: undefined }, targets, null, counterfactual, contexts);
  const result = assembleParts(working, targets, before, counterfactual, contexts);
  if (contexts !== undefined && input.stageMap !== true) delete result.stageMap;
  return result;
}

/** The counterfactual is internal and is never emitted. Empty taken targets
 * may be recovered by a take, so only that counterfactual permits them. */
function assembleParts(input: AssembleInput, targets?: ReadonlySet<string>, beforeTake: AssembleResult | null = null, counterfactual?: { cleanup: Map<string, RunLayer[]>; seam: Map<string, Uint8Array> }, editContexts?: Map<PlacedPart, EditedPartContext>): AssembleResult {
  const emptyTargets = beforeTake === null ? targets : undefined;
  const { source, extend, patches, seamRule, projectRule, visibility } = input;
  const authoredDepths = input.depth === undefined ? new Map<string, AuthoredUnitDepth>() : authoredUnitDepths(input);
  if (input.paintingExtension !== undefined) refuseIfAny(paintingExtensionProblems(input.paintingExtension));
  if (input.edgeSplits !== undefined) refuseIfAny(edgeSplitProblems(input.edgeSplits, new Set(input.plan.map(([name]) => name))));
  const single = input.single === true;
  const frame = checkGeometry(
    { sourceW: source.width, sourceH: source.height, resolution: input.resolution, headBox: input.headBox, rigScale: input.rigScale, ...(single ? { single: true } : {}) },
    { full: input.full, head: input.head },
  );
  if (input.depthBase === undefined && (input.depth?.full !== undefined || input.depth?.head !== undefined)) refuseIfAny([{ code: 'DEPTH_SOURCE_BASE', object: 'assemble depthBase', detail: 'user sheet paths require the actual config-directory base; no process-cwd guess is made' }]);
  const depthInputProblems: Problem[] = [];
  const bind = (set: LayerSet, run: 'full' | 'head'): LayerSet => {
    try { return bindDepthRun(set, run, input.depth, input.depthBase ?? ''); }
    catch (error) { if (error instanceof PartsError) { depthInputProblems.push(...error.problems); return set; } throw error; }
  };
  const depthFullInput = bind(input.full, 'full');
  const depthHeadInput = single ? depthFullInput : bind(input.head, 'head');
  refuseIfAny(depthInputProblems);
  // Issue #366: one run's file, padded to the resolution square; read as both runs, as before.
  const fullPadded = single ? padSingleRun(depthFullInput, frame, input.resolution) : depthFullInput;
  const { W, H } = frame;
  const occluderGrowRecords: OccluderGrowRecord[] = [];
  const occluderGuardRecords: OccluderGuardRecord[] = [];
  const occluderEntries = (input.occluders ?? []).map(({ declaration, image }, index) => {
    const { coreBefore, coveredBefore } = occluderCoreMask(image, W, H);
    const grow = declaration.grow ?? 0;
    const guard = declaration.guard ?? 0;
    let copiedMask = coreBefore;
    if (grow > 0) {
      const grown = growMask({ width: W, height: H, inside: coreBefore.data }, grow);
      copiedMask = newMask(W, H);
      copiedMask.data.set(grown.inside);
      let coveredAfter = 0;
      for (let p = 0; p < W * H; p++) if (copiedMask.data[p] === 1) coveredAfter++;
      occluderGrowRecords.push({
        occluder: index,
        image: declaration.image,
        grow,
        covered_px_before: coveredBefore,
        covered_px_after: coveredAfter,
      });
    }
    let guardMask = copiedMask;
    if (guard > 0) {
      if (guard > grow) {
        const guarded = growMask({ width: W, height: H, inside: coreBefore.data }, guard);
        guardMask = newMask(W, H);
        guardMask.data.set(guarded.inside);
      }
      let guardedAfter = 0;
      for (let p = 0; p < W * H; p++) if (guardMask.data[p] === 1) guardedAfter++;
      occluderGuardRecords.push({
        occluder: index,
        image: declaration.image,
        guard,
        guarded_px_before: coveredBefore,
        guarded_px_after: guardedAfter,
      });
    }
    return { index, declaration, coreBefore, copiedMask, guardMask };
  });
  const occluderCoreMasks = occluderEntries.map((e) => e.coreBefore);
  if ((input.requireHiddenExtent?.length ?? 0) > 0) {
    // Read the selected original layers, before split/underfill/cleanup can replace their material.
    const originals = input.plan.map(([name, run, tag]): HiddenExtentSource => {
      const set = run === 'full' ? fullPadded : depthHeadInput;
      const layer = set.layers.find(candidate => candidate.name === tag);
      return { name, from: `${run}:${tag}`, image: layer === undefined ? null : layerToRigSplit(layer, input.resolution, frame, run, occluderCoreMasks) };
    });
    const painting = patches.length === 0 ? null : sourceInRig(source, frame.W, frame.H);
    const silhouette = painting === null ? null : figureSilhouette(painting);
    const sources: HiddenExtentSource[] = [];
    for (const slot of drawOrder(input.plan.map(([name]) => name), patches)) {
      if ('plan' in slot) sources.push(originals[slot.plan]);
      if ('patch' in slot) {
        const patch = patches[slot.patch];
        const placed = cutPatch(patch, painting as Raster, silhouette);
        sources.push({ name: patch.name, from: 'painting:patch', image: placed?.image ?? newRaster(1, 1), x: placed?.record.x ?? 0, y: placed?.record.y ?? 0 });
      }
    }
    refuseIfAny(hiddenExtentProblems(input.requireHiddenExtent!, sources, frame.W, frame.H));
  }
  // Issue #439: when seethrough.arm_split is declared, split the full run's overlapping handwear into handwear-r and handwear-l.
  const fullArmSplit = input.armSplit === undefined ? fullPadded : applyArmSplit(fullPadded, input.resolution, input.armSplit, visibility);
  // Issue #490: when generation.control.skeleton is present, split merged arm layers (or refuse when sleeve and drape share one colour).
  const full = input.keySkeleton === undefined ? fullArmSplit : splitMergedArmRuns(fullArmSplit, input.resolution, frame, source.width, source.height, input.keySkeleton, visibility);
  const plan = mergedArmSplitPlan(armSplitPlan(input.plan, input.armSplit), full);
  const cutLayerPlan: PlanEntry[] = input.cuts.flatMap(c => {
    const tag = input.cutLayers?.get(c.into);
    const parent = plan.find(([name]) => name === c.from);
    return tag === undefined || parent === undefined ? [] : [[c.into, parent[1], tag]];
  });
  const sourcePlan = plan.flatMap(row => [row, ...cutLayerPlan.filter(([name]) => input.cuts.some(c => c.into === name && c.from === row[0]))]);
  // Issue #492: in two-run mode, check that head:face covers >= 75% of full:face's silhouette on the head canvas
  // (after applying head_face_underfill when declared). A plan selecting full:face does not consume head:face (#863).
  const checkHeadFace =
    !single &&
    (plan.some(([, r, t]) => r === 'head' && t === 'face') ||
      (!plan.some(([, r, t]) => r === 'full' && t === 'face') && plan.some(([, r]) => r === 'full') && plan.some(([, r]) => r === 'head')));
  const headFacePrep = checkHeadFace
    ? prepareHeadFace(full, depthHeadInput, frame, input.resolution, input.headFaceUnderfill === true, PROPOSE_MIN_PX, visibility)
    : { head: single ? full : depthHeadInput, underfillPx: 0, underfillNote: null };
  const head = headFacePrep.head;
  const padRecord = singleRunPadRecord(single, source.width, source.height, input.resolution, frame);
  const depthFull = registerDepthRun(full, 'full', input.depth, input.depthBase ?? '');
  const depthHead = single ? new Map<string, RegisteredDepth>() : registerDepthRun(head, 'head', input.depth, input.depthBase ?? '');
  const registeredDepth = new Map([...depthFull, ...depthHead]);
  if (single) checkSingleRun(full, plan, extend);
  checkPlanAgainstRuns(sourcePlan, extend, full, head);
  const srcr = sourceInRig(source, W, H);
  const supportPainted = paintedFigure(srcr);
  const groundShare = groundRingShare(srcr, supportPainted);
  const occluderUnderKeepByPlanPart = new Map<string, Mask>();
  if (projectRule === 'visible') {
    for (const { declaration, guardMask } of occluderEntries) {
      for (const u of declaration.under) {
        let m = occluderUnderKeepByPlanPart.get(u);
        if (m === undefined) {
          m = newMask(W, H);
          occluderUnderKeepByPlanPart.set(u, m);
        }
        for (let p = 0; p < W * H; p++) if (guardMask.data[p] === 1) m.data[p] = 1;
      }
    }
  }
  // Issue #359: a part's hidden-art layer is the under of a cut that names none — and, with one named, a refusal, since
  // reading either would be a guess. Its uses are counted for `hiddenLines`.
  const hiddenArt = hiddenArtByPart(plan, input.cuts, { full, head }, frame, input.resolution, visibility);
  const hiddenUses = new Map<string, string[]>();
  for (const [run, set] of single ? ([['full', full]] as const) : ([['full', full], ['head', head]] as const)) for (const h of set.hidden) hiddenUses.set(`${run}:${h.name}`, []);
  const hiddenProblems: Problem[] = [];
  const showCutUnder = (u: Cut['under']): string => typeof u === 'object' && u !== null ? `{"plate": ${JSON.stringify(u.plate)}}` : String(u);
  const unders = input.cuts.map((q, i) => {
    const art = hiddenArt.get(q.from);
    if (art === undefined) return input.under?.[i] ?? null;
    if (q.under !== undefined) {
      hiddenProblems.push({ code: 'ASSEMBLE_HIDDEN_ONE_SOURCE', object: `config.assemble.cuts[${i}].under (part "${q.into}")`, detail: `names ${showCutUnder(q.under)}, and "${q.from}" also has the hidden-art layer ${art.layer}; one source of what lies under the piece is required — remove under, or the hidden-art layer` });
      return null;
    }
    const box = underBox(q.polygon);
    hiddenUses.get(art.layer)?.push(`cuts[${i}].under (part "${q.into}")`);
    return boxOf(art.raster, box.x0, box.y0, box.w, box.h, visibility);
  });
  const cuts = input.cuts.map((q): Cut => {
    const art = hiddenArt.get(q.from);
    return art === undefined || q.under !== undefined ? q : { ...q, under: `the hidden-art layer ${art.layer}` };
  });
  refuseIfAny(hiddenProblems);

  // Issue #637: only subset limb sources, and only where a layer in front actually holds art.
  // Never extend an absent limb pixel or borrow a base layer's colour. The mask survives cuts by
  // the source key; only the resulting limb pieces read it, after #609 has assigned their pixels.
  const underCover = new Map<string, Mask>();
  const coverFootprints = new Map<string, Mask>();
  const limbSources = new Set(Object.values(input.limbs ?? {}).flatMap((l) => l.segments.map((sg) => sg.from)));
  const limbPlans = new Set([...limbSources, ...cuts.filter((c) => limbSources.has(c.into)).map((c) => c.from)]);
  const editNames: string[] = [];
  const editId = (name: string): number => {
    const old = editNames.indexOf(name);
    if (old >= 0) return old + 1;
    editNames.push(name);
    return editNames.length;
  };
  const cutIds = cuts.map((_, i) => editId(`cuts[${i}]`));
  const patchIds = patches.map((_, i) => editId(`patches[${i}]`));
  const layerWriters = new Map<string, Int32Array>();
  const valueBaselines = new Map<string, ValueBaseline | null>();
  // Extend-only rasters are still projected/merged, but are never emitted as own sources.
  const readKeys = new Set(sourcePlan.map(([, run, tag]) => `${run}:${tag}`));
  const trackedKeys = visibility === undefined ? undefined : new Set([...readKeys, ...extend.map(e => `${e.run}:${e.tag}`)]);
  const restoreParts = new Set(input.keepUnderOccluders ?? []);
  const restoreKeys = new Set(input.plan.filter(([name]) => restoreParts.has(name)).map(([, run, tag]) => `${run}:${tag}`));
  const sourceCover: SourceCoverReading = { sources: [], parts: [] };
  const rig = new Map<string, Raster>();
  const stats = new Map<string, ProjectionStats>();
  const ghost: Record<string, number> = {};
  /** The full run's layers with an opaque pixel, in draw order: the candidates `uncoveredErrorLayers` reads. */
  const fullTags: string[] = [];
  const preparedRuns: Array<{ run: Run; set: LayerSet; layers: ReturnType<typeof runLayers>; rigLayers: Raster[]; rank: number[]; keep: Array<Mask | null>; writes: Array<Int32Array | null> }> = [];
  // A single run (issue #359) is read once: there is no head run to place, project or count ghosts for.
  for (const [run, set] of single ? ([['full', full]] as const) : ([['full', full], ['head', head]] as const)) {
    const layers = runLayers(set, input.resolution, visibility);
    if (beforeTake === null) counterfactual?.cleanup.set(run, layers);
    else if (counterfactual !== undefined) for (const layer of layers) {
      const sourceLayer = set.layers.find(q => q.name === layer.tag);
      const selection = sourceLayer?.regionSelection;
      const baseline = counterfactual.cleanup.get(run)?.find(q => q.tag === layer.tag);
      if (selection === undefined || baseline === undefined) continue;
      const raw = placeLayer(sourceLayer!, input.resolution);
      layer.opaqueRunPx = 0;
      layer.ghostPx = 0;
      const dx = single ? frame.fullPad : 0, dy = single ? frame.fullPadTop : 0;
      for (let y = 0; y < input.resolution; y++) for (let x = 0; x < input.resolution; x++) {
        const sx = x - dx, sy = y - dy, p = y * input.resolution + x;
        if (sx < 0 || sy < 0 || sx >= selection.width || sy >= selection.height || selection.data[sy * selection.width + sx] === 0) {
          layer.canvas.data[p * 4 + 3] = baseline.canvas.data[p * 4 + 3];
          visibility?.copy(layer.canvas, p, baseline.canvas, p, 'alpha');
        }
        if (layer.canvas.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) layer.opaqueRunPx++;
        else if (raw.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) layer.ghostPx++;
      }
    }
    if (run === 'full') fullTags.push(...layers.filter((l) => l.opaqueRunPx > 0).map((l) => l.tag));
    const rigLayers = layers.map((l) => {
      const srcLayer = set.layers.find((q) => q.name === l.tag);
      const tracked = trackedKeys?.has(`${run}:${l.tag}`) ? visibility : undefined;
      return srcLayer?.occluderSplit !== undefined &&
        srcLayer.pixels === srcLayer.occluderSplit.merged &&
        srcLayer.regionSelection === undefined
        ? layerToRigSplit(srcLayer, input.resolution, frame, run, occluderCoreMasks, true, tracked)
        : layerToRig(l.canvas, frame, run, tracked);
    });
    const rank = planRanks(layers.map((l) => l.tag), run, sourcePlan);
    const keep = layers.map((l, i): Mask | null => {
      let mask: Mask | null = null;
      if (input.limbUnderCover === true && [...plan, ...cutLayerPlan].some(([name, ru, tag]) => (limbPlans.has(name) || limbSources.has(name)) && ru === run && tag === l.tag)) {
        mask = newMask(W, H);
        const cover = newMask(W, H);
        for (let p = 0; p < W * H; p++) {
          if (!rigLayers.some((r, j) => frontOf(j, i, rank) && r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE)) continue;
          cover.data[p] = 1;
          if (rigLayers[i].data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) mask.data[p] = 1;
        }
        underCover.set(`${run}:${l.tag}`, mask);
        coverFootprints.set(`${run}:${l.tag}`, cover);
      }
      const occParts = [
        ...sourcePlan.filter(([, ru, tag]) => ru === run && tag === l.tag).map(([name]) => name),
        ...extend.filter((e) => e.run === run && e.tag === l.tag).map((e) => e.part),
      ].filter((name) => occluderUnderKeepByPlanPart.has(name));
      if (occParts.length > 0) {
        if (mask === null) mask = newMask(W, H);
        for (const name of occParts) {
          const occKeep = occluderUnderKeepByPlanPart.get(name)!;
          for (let p = 0; p < W * H; p++) {
            if (occKeep.data[p] === 1 && rigLayers[i].data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) mask.data[p] = 1;
          }
        }
      }
      return mask;
    });
    // Normalize the unedited input to the same rig grid. Cleanup effects on
    // retained samples are named; split/underfill outputs are prepared writes.
    const writes = layers.map((l, i): Int32Array | null => {
      const key = `${run}:${l.tag}`;
      if (!readKeys.has(key)) return null;
      const ids = new Int32Array(W * H);
      const originalSet = run === 'full' ? fullPadded : depthHeadInput;
      const original = originalSet.layers.find(q => q.name === l.tag);
      const prepared = set.layers.find(q => q.name === l.tag);
      let preparedWriter = 0;
      if (run === 'head' && prepared?.pixels !== original?.pixels) preparedWriter = AW.headFaceUnderfill;
      if (run === 'full') {
        const arm = fullArmSplit.layers.find(q => q.name === l.tag);
        if (prepared?.pixels !== arm?.pixels || arm?.pixels !== original?.pixels) preparedWriter = AW.armSplit;
      }
      const author = l.tag.startsWith('author:') ? editId(key) : 0;
      // Split-generated tags retain their actual original run contributors,
      // never the prepared/split raster as their baseline. arm_split copies
      // hand layers in input order; the merged-arm split inherits that source.
      const splitTag = /^(handwear|drape|hand)-[rl]$/.test(l.tag);
      const parentTag = l.tag.replace(/^(drape|hand)-/, 'handwear-');
      const sourceLayers = run === 'full' && splitTag && preparedWriter === AW.armSplit
        ? input.armSplit === undefined ? fullPadded.layers.filter(q => q.name === parentTag) : fullPadded.layers.filter(q => q.name === 'handwear-r' || q.name === 'handwear-l')
        : original === undefined ? [] : [original];
      const trackBaseline = restoreKeys.has(key) ? visibility : undefined;
      let raw: Raster | null = null;
      if (author === 0 && sourceLayers.length > 0) {
        if (
          sourceLayers.length === 1 &&
          sourceLayers[0].occluderSplit !== undefined &&
          sourceLayers[0].pixels === sourceLayers[0].occluderSplit.merged
        ) {
          raw = layerToRigSplit(sourceLayers[0], input.resolution, frame, run, occluderCoreMasks, false, trackBaseline);
        } else {
          // A sole layer needs no composite copy: layerToRig premultiplies,
          // so discarded RGB at alpha 0 has exactly the same float32 input.
          const canvas = sourceLayers.length === 1 ? placeLayer(sourceLayers[0], input.resolution, trackBaseline) : newRaster(input.resolution, input.resolution);
          if (sourceLayers.length > 1) for (const originalLayer of sourceLayers) {
            const sourceCanvas = placeLayer(originalLayer, input.resolution, trackBaseline);
            for (let p = 0; p < input.resolution * input.resolution; p++) if (sourceCanvas.data[p * 4 + 3] > 0) {
              canvas.data.set(sourceCanvas.data.subarray(p * 4, p * 4 + 4), p * 4);
              trackBaseline?.copy(canvas, p, sourceCanvas);
            }
          }
          // The restoration baseline deliberately uses uncleaned layer alpha.
          trackBaseline?.forgetNative(canvas);
          raw = layerToRig(canvas, frame, run, trackBaseline);
        }
      }
      // Reuse only a proved identical placed input, never wrapper identity.
      const samePlacedSource = raw !== null && sourceLayers.length === 1 && prepared !== undefined &&
        sourceLayers[0].pixels === prepared.pixels && sourceLayers[0].left === prepared.left && sourceLayers[0].top === prepared.top &&
        sourceLayers[0].occluderSplit === prepared.occluderSplit;
      const preparedRig = samePlacedSource ? raw : prepared === undefined ? null : layerToRigSplit(prepared, input.resolution, frame, run, occluderCoreMasks);
      for (let p = 0; p < W * H; p++) {
        if (rigLayers[i].data[p * 4 + 3] === 0) continue;
        ids[p] = author;
        if (preparedWriter !== 0 && (raw === null || preparedRig !== null && !rgbaEqual(raw.data, p * 4, preparedRig.data, p * 4))) ids[p] = preparedWriter;
        if (preparedRig !== null && !rgbaEqual(preparedRig.data, p * 4, rigLayers[i].data, p * 4)) ids[p] = AW.ghostCleanup;
      }
      // Keep only samples that could equal a final opaque pixel; full raw and
      // prepared normalization temporaries end with this layer's callback.
      const baseline = raw === null ? null : compactValueBaseline(raw);
      if (baseline !== null && raw !== null) trackBaseline?.rows(baseline.image, raw, baseline.x, baseline.y, baseline.image.width, baseline.image.height);
      valueBaselines.set(key, baseline);
      return ids;
    });
    preparedRuns.push({ run, set, layers, rigLayers, rank, keep, writes });
  }
  const edgeSplitNewSampleParts = new Set<string>();
  const edgeSplits = (input.edgeSplits?.length ?? 0) === 0 ? [] : applyEdgeSplits(
    input.edgeSplits!,
    new Map(sourcePlan.flatMap(([name, r, tag]) => {
      const prep = preparedRuns.find(p => p.run === r);
      const idx = prep?.layers.findIndex(l => l.tag === tag) ?? -1;
      return prep !== undefined && idx >= 0 ? [[name, prep.rigLayers[idx]] as [string, Raster]] : [];
    })),
    srcr,
    (part, pixel, cleared, priorAlpha) => {
      if (!cleared && priorAlpha <= OPAQUE_ALPHA_ABOVE) edgeSplitNewSampleParts.add(part);
      const row = sourcePlan.find(([name]) => name === part);
      if (row === undefined) return;
      const prep = preparedRuns.find(p => p.run === row[1]);
      const idx = prep?.layers.findIndex(l => l.tag === row[2]) ?? -1;
      const w = prep !== undefined && idx >= 0 ? prep.writes[idx] : null;
      if (w !== null && w !== undefined) w[pixel] = cleared ? 0 : AW.sourceProjection;
      if (!cleared && prep !== undefined && idx >= 0) visibility?.painting(prep.rigLayers[idx], pixel, 'both');
    },
  );
  const edgeSplitDepthProblems: Problem[] = [];
  for (const part of edgeSplitNewSampleParts) {
    const row = sourcePlan.find(([name]) => name === part);
    if (row === undefined) continue;
    const keys = [`${row[1]}:${row[2]}`, ...extend.filter(e => e.part === part).map(e => `${e.run}:${e.tag}`)];
    if (keys.some(k => registeredDepth.has(k))) {
      edgeSplitDepthProblems.push({
        code: 'DEPTH_PART_SUPPORT',
        object: `part "${part}"`,
        detail: 'edge split (config.assemble.edge_splits) gives new painting samples to a part with a layer depth sheet; remove the split or the target layer depth, never extrapolate a layer sheet onto new painting samples',
      });
    }
  }
  refuseIfAny(edgeSplitDepthProblems);
  for (const { run, set, layers, rigLayers, rank, keep, writes } of preparedRuns) {
    const st = projectSource(rigLayers, srcr, frame, run, projectRule, rank, keep, (i, p) => { if (writes[i] !== null) (writes[i] as Int32Array)[p] = AW.sourceProjection; }, owners => {
      if (targets !== undefined && beforeTake === null) return;
      const reading = sourceCoverRun(run, set, run === 'full' ? fullPadded : depthHeadInput,
        rigLayers, rank, sourcePlan, extend, owners, (o, i) => frontOf(o, i, rank), keep);
      sourceCover.sources.push(...reading.sources);
      sourceCover.parts.push(...reading.parts);
    }, visibility);
    writes.forEach((ids, i) => { if (ids !== null) layerWriters.set(`${run}:${layers[i].tag}`, ids); });
    writes.length = 0;
    layers.forEach((l, i) => {
      rig.set(`${run}:${l.tag}`, rigLayers[i]);
      stats.set(`${run}:${l.tag}`, st[i]);
      ghost[`${run}:${l.tag}`] = l.ghostPx;
    });
  }

  // Patches are checked against the rig before any pixel work, like the plan.
  const patchProblems: Problem[] = [];
  patches.forEach((q, i) => {
    const [, , bx1, by1] = q.box;
    if (bx1 > W || by1 > H) {
      patchProblems.push({
        code: 'ASSEMBLE_PATCH_BOX_INSIDE',
        object: `config.assemble.patches[${i}] (patch "${q.name}")`,
        detail: `box is [${q.box.join(', ')}]; the rig is ${W}x${H} (the painting times rig_scale ${frame.S}), so x1 <= ${W} and y1 <= ${H} are required — the box is in rig pixels, x1 and y1 exclusive`,
      });
    }
  });
  // Cuts too: a polygon past the rig is in some other space (source pixels,
  // most likely), and two cuts of one part that share a pixel would give it
  // to both. Every pair is named.
  const cutMasks = cuts.map((q) => pixelsInPolygon(q.polygon, W, H));
  const supportDomains: SupportDomain[] = cuts.map((cut, i) => ({ part: cut.into,
    mask: { width: W, height: H, data: cutMasks[i].data.slice() },
    provenance: { kind: 'cut-polygon', entry: `config.assemble.cuts[${i}].polygon` } }));
  cuts.forEach((q, i) => {
    const out = q.polygon.filter(([x, y]) => x > W || y > H);
    if (out.length > 0) {
      patchProblems.push({
        code: 'ASSEMBLE_CUT_INSIDE',
        object: `config.assemble.cuts[${i}] (part "${q.into}")`,
        detail: `polygon point(s) ${out.map(([x, y]) => `[${x}, ${y}]`).join(', ')} lie past the ${W}x${H} rig (the painting times rig_scale ${frame.S}); x <= ${W} and y <= ${H} are required — the polygon is in rig pixels, the space of parts.json`,
      });
    }
    for (let j = 0; j < i; j++) {
      if (cuts[j].from !== q.from) continue;
      let shared = 0;
      let first = -1;
      for (let p = 0; p < W * H; p++) {
        if (cutMasks[i].data[p] === 1 && cutMasks[j].data[p] === 1) {
          shared++;
          if (first < 0) first = p;
        }
      }
      if (shared > 0) {
        patchProblems.push({
          code: 'ASSEMBLE_CUT_OVERLAP',
          object: `config.assemble.cuts[${i}] (part "${q.into}")`,
          detail: `shares ${shared} rig pixel(s) with cuts[${j}] (part "${cuts[j].into}"), the first at ${first % W},${Math.floor(first / W)}; both cut "${q.from}", and a pixel goes to one part — polygons of one part that do not overlap are required`,
        });
      }
    }
  });
  // A cut's under image (issue #193), before any pixel work too: it must have
  // been read, be exactly the polygon's bounding box, and the piece must be
  // drawn in front of the part it fills — drawn behind, the fill would hide
  // the piece where it was painted.
  const order0 = drawOrder(
    plan.map((e) => e[0]),
    patches,
    cuts,
  );
  cuts.forEach((q, i) => {
    if (q.under === undefined) {
      // Issue #360: under_fill says how an under fills; a cut with no under (no file, no hidden-art layer) has nothing it could say it of.
      if (q.under_fill !== undefined) {
        patchProblems.push({
          code: 'ASSEMBLE_UNDER_FILL_SOURCE',
          object: `config.assemble.cuts[${i}].under_fill (part "${q.into}")`,
          detail: `is "${q.under_fill}", and the cut has no under: it names no under file and "${q.from}" has no hidden-art layer; under_fill says how an under fills the pixels the cut removed, so one is required — name under, or drop under_fill`,
        });
      }
      return;
    }
    const object = `config.assemble.cuts[${i}].under (part "${q.into}")`;
    const u = unders[i];
    if (u === null) {
      patchProblems.push({ code: 'ASSEMBLE_UNDER_PRESENT', object, detail: `names ${showCutUnder(q.under)}, and no image was handed to the stage for it; the decoded PNG is required (a caller of assemble() reads the file)` });
      return;
    }
    const box = underBox(q.polygon);
    if (u.width !== box.w || u.height !== box.h) {
      patchProblems.push({
        code: 'ASSEMBLE_UNDER_SIZE',
        object,
        detail: `${showCutUnder(q.under)} is ${u.width}x${u.height}; the polygon's bounding box is ${box.w}x${box.h} at ${box.x0},${box.y0} (least and greatest polygon x and y, in rig pixels), and an image of exactly that size is required — its pixel (i, j) is rig pixel (${box.x0} + i, ${box.y0} + j)`,
      });
    }
    const at = order0.findIndex((d) => 'cut' in d && d.cut === i);
    const base = order0.findIndex((d) => 'plan' in d && plan[d.plan][0] === q.from);
    if (at < base) {
      patchProblems.push({
        code: 'ASSEMBLE_UNDER_DRAW',
        object: `config.assemble.cuts[${i}].draw (part "${q.into}")`,
        detail: `is ${JSON.stringify(q.draw)}, which draws "${q.into}" behind "${q.from}"; with under, "${q.from}" is filled where the piece was painted and would hide it, so a draw in front of "${q.from}" is required — "front", or {"before": "<the plan part after ${q.from}>"} to keep the setup pose`,
      });
    }
  });
  refuseIfAny(patchProblems);

  const built: Array<Built | null> = plan.map(() => null);
  const empty: Problem[] = [];
  /** The part's alpha box and its `alpha > 8` count, over the whole rig. */
  const measureBox = (r: Raster): { x0: number; y0: number; x1: number; y1: number; opaque: number } => {
    let x0 = W;
    let y0 = H;
    let x1 = -1;
    let y1 = -1;
    let opaque = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const a = r.data[(y * W + x) * 4 + 3];
        if (a > OPAQUE_ALPHA_ABOVE) opaque++;
        if (a > 0) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    return { x0, y0, x1, y1, opaque };
  };
  const buildSource = (name: string, run: Run, tag: string, pi: number): Built | null => {
    const key = `${run}:${tag}`;
    const src = rig.get(key) as Raster;
    const r: Raster = { width: W, height: H, data: new Uint8ClampedArray(src.data) };
    visibility?.clone(src, r);
    const st = stats.get(key) as ProjectionStats;
    const extendKeys = extend.filter((e) => e.part === name).map((e) => `${e.run}:${e.tag}`);
    const extras = extendKeys.map((k) => rig.get(k) as Raster);
    let merged = 0;
    const writers = (layerWriters.get(key) as Int32Array).slice();
    const trace: MergeTrace = { from: new Int32Array(W * H).fill(-1), ring: newMask(W, H) };
    if (extras.length > 0) {
      const front = newMask(W, H);
      for (const [, run2, tag2] of plan.slice(pi + 1)) {
        const f = rig.get(`${run2}:${tag2}`) as Raster;
        for (let p = 0; p < W * H; p++) if (f.data[p * 4 + 3] >= FRONT_ALPHA) front.data[p] = 1;
      }
      const occKeep = occluderUnderKeepByPlanPart.get(name);
      if (occKeep !== undefined) {
        for (let p = 0; p < W * H; p++) if (occKeep.data[p] === 1) front.data[p] = 1;
      }
      merged = mergeCropEntries(r, extras, front, srcr, frame, extend.filter(e => e.part === name), trace, (p, stage) => { writers[p] = AW[stage]; });
      if (visibility !== undefined) for (let p = 0; p < trace.from.length; p++) {
        const e = trace.from[p];
        if (e < 0) continue;
        if (trace.ring.data[p] === 1) visibility.painting(r, p, 'both');
        else visibility.copy(r, p, extras[e]);
      }
    }
    const { x1, opaque } = measureBox(r);
    if (opaque === 0 && !emptyTargets?.has(name)) {
      empty.push({
        code: 'ASSEMBLE_PART_OPAQUE',
        object: `part "${name}" (${key}, config.assemble.plan[${pi}])`,
        detail: `has 0 pixels with alpha above ${OPAQUE_ALPHA_ABOVE} in the rig (${x1 < 0 ? 'no pixel at all' : 'only fringe below it'}; ${ghost[key]} ghost px removed in the run); a part with at least one opaque pixel is required — drop it from the plan or take the tag from the other run`,
      });
      return null;
    }
    return { key, r, st, extendKeys, trace, merged, region: null, writers };
  };
  plan.forEach(([name, run, tag], pi) => { built[pi] = buildSource(name, run, tag, pi); });
  // Snapshot independent piece pixels before any parent's subtraction or under fill.
  const cutSources = cuts.map(c => {
    const pi = plan.findIndex(([name]) => name === c.from);
    const row = plan[pi], tag = input.cutLayers?.get(c.into);
    return tag === undefined ? null : buildSource(c.from, row[1], tag, pi);
  });
  // Every Built owns its writer slice. No source-map lookup follows this
  // last cut-layer build; drop originals before cut/limb working sets grow.
  layerWriters.clear();
  const silhouette = seamRule === 'silhouette' || patches.some((q) => q.alpha === 'silhouette') ? figureSilhouette(srcr, supportPainted) : null;
  const cut = patches.map((q, i) => {
    const c = cutPatch(q, srcr, silhouette);
    if (c === null) {
      empty.push({
        code: 'ASSEMBLE_PATCH_OPAQUE',
        object: `patch "${q.name}" (config.assemble.patches[${i}])`,
        detail: `takes 0 pixels: ${q.alpha === 'silhouette' ? `the painting's figure silhouette does not reach its box [${q.box.join(', ')}]` : 'its box is empty'}; a patch with at least one pixel is required — move the box onto the figure, or take "alpha": "box"`,
      });
    }
    return c;
  });

  // The cuts (issue #170), after step 4 so a piece takes the merged pixels
  // too: every pixel of the part with alpha above 0 whose centre a cut's
  // polygon holds moves to that cut's piece, colour and alpha, and is cleared
  // in the part. The polygons of one part are disjoint (refused above), so
  // each pixel goes to exactly one piece, and the counts printed are taken
  // here, before steps 4b and 5.
  const count = (m: Mask | null, region: Mask): number => {
    if (m === null) return 0;
    let n = 0;
    for (let p = 0; p < W * H; p++) if (m.data[p] === 1 && region.data[p] === 1) n++;
    return n;
  };
  const opaqueOf = (r: Raster): number => {
    let n = 0;
    for (let p = 0; p < W * H; p++) if (r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) n++;
    return n;
  };
  const mergedIn = (b: Built, region: Mask): number => count(b.trace.lastSel ?? null, region) + count(b.trace.lastRing ?? null, region);
  const pieces: Array<Built | null> = cuts.map(() => null);
  const cutCounts: CutCount[] = [];
  const cutMaterial: MaterialRow[] = [];
  const materialSources: MaterialSource[] = [];
  plan.forEach(([name], pi) => {
    const mine = cuts.map((_q, i) => i).filter((i) => cuts[i].from === name);
    const b = built[pi];
    if (mine.length === 0 || b === null) return;
    const before = opaqueOf(b.r);
    const sourceBeforeCuts: PlacedArt = { x: 0, y: 0, image: { ...b.r, data: b.r.data.slice() } };
    const rest = newMask(W, H);
    rest.data.fill(1);
    // The base's own pixels: `rest`, and every cut's band, which it keeps as well as the piece.
    const own = newMask(W, H);
    const bands: number[] = [];
    const taken = mine.map((i) => {
      const m = cutMasks[i];
      const band = cutBand(m, cuts[i].overlap);
      const r = newRaster(W, H);
      let n = 0;
      let nb = 0;
      for (let p = 0; p < W * H; p++) {
        rest.data[p] &= 1 - m.data[p];
        if (band.data[p] === 1) own.data[p] = 1;
        const a = b.r.data[p * 4 + 3];
        if (m.data[p] === 0 || a === 0) continue;
        r.data.set(b.r.data.subarray(p * 4, p * 4 + 4), p * 4);
        visibility?.copy(r, p, b.r);
        if (band.data[p] === 0) b.r.data.fill(0, p * 4, p * 4 + 4);
        if (a > OPAQUE_ALPHA_ABOVE) {
          n++;
          if (band.data[p] === 1) nb++;
        }
      }
      const writers = (b.writers as Int32Array).slice();
      // A retained base band is not written: it keeps its earlier writer.
      pieces[i] = { ...b, r, writers, region: m, merged: mergedIn(b, m) };
      bands.push(nb);
      return n;
    });
    for (let p = 0; p < W * H; p++) if (rest.data[p] === 1) own.data[p] = 1;
    const bandSum = bands.reduce((a, n) => a + n, 0);
    // What the base kept of the strict partition; its image also holds the bands.
    const kept = opaqueOf(b.r) - bandSum;
    const sum = taken.reduce((a, n) => a + n, 0);
    const object = `part "${name}" (${b.key}, config.assemble.plan[${pi}])`;
    // By construction: the pieces partition the layer, so their counts add up to the layer's. A refusal here is a bug.
    const split = [
      ['opaque px', before, kept + sum],
      ['merged_px', b.merged, mergedIn(b, rest) + mine.reduce((a, i) => a + (pieces[i] as Built).merged, 0)],
      ['projected_core_px', b.st.core, count(b.st.coreMask, rest) + mine.reduce((a, i) => a + count(b.st.coreMask, cutMasks[i]), 0)],
      ['source_px_taken', b.st.taken, count(b.st.takenMask, rest) + mine.reduce((a, i) => a + count(b.st.takenMask, cutMasks[i]), 0)],
      ['refused_drift_px', b.st.refused, count(b.st.refusedMask, rest) + mine.reduce((a, i) => a + count(b.st.refusedMask, cutMasks[i]), 0)],
    ] as const;
    for (const [what, whole, parts] of split) {
      if (whole !== parts) empty.push({ code: 'ASSEMBLE_COUNTS_ADD_UP', object, detail: `${what}: ${whole} before its cuts, ${parts} over the pieces; equal is required (a bug in the assembler, not in the inputs)` });
    }
    mine.forEach((i, k) => {
      if (taken[k] === 0 && !emptyTargets?.has(cuts[i].into)) {
        empty.push({
          code: 'ASSEMBLE_CUT_PIXELS',
          object: `config.assemble.cuts[${i}] (part "${cuts[i].into}")`,
          detail: `takes 0 of "${name}"'s ${before} opaque pixel(s) (alpha above ${OPAQUE_ALPHA_ABOVE}); its polygon holds ${count(cutMasks[i], cutMasks[i])} rig pixel(s) and none is that layer's art — a cut that takes at least one is required: draw the polygon over the art (parts/${name}.png, placed at its parts.json x, y, is the layer in rig pixels)`,
        });
      }
    });
    if (kept === 0 && !emptyTargets?.has(name)) {
      empty.push({
        code: 'ASSEMBLE_CUT_PIXELS',
        object,
        detail: `keeps 0 of its ${before} opaque pixel(s): ${mine.map((i, k) => `cuts[${i}] ("${cuts[i].into}") takes ${taken[k]}`).join(', ')}; a part that keeps at least one is required — to move the whole layer, rename the plan part instead`,
      });
    }
    b.region = own;
    b.merged = mergedIn(b, own);
    // Issue #193: the base takes the under image where the cut removed its
    // pixels, after the counts above were taken from the cut alone. A filled
    // pixel lies outside the base's region, so it is counted occluded (the
    // piece is drawn over it) and never projected.
    const filled = mine.map((i) => {
      const u = unders[i];
      if (u === null) return undefined;
      // Filled where the image is at least as opaque as the layer was; left empty elsewhere (`fillUnder`).
      // With under_fill "colour" (issue #360) a filled pixel keeps the alpha the cut removed and takes the image's colour only.
      const f = fillUnder(b.r, (pieces[i] as Built).r, cutBand(cutMasks[i], cuts[i].overlap), u, underBox(cuts[i].polygon), cuts[i].under_fill, visibility);
      const band = cutBand(cutMasks[i], cuts[i].overlap);
      let opaqueFilled = 0;
      // The under operation wrote only removed pixels it actually filled.
      for (let p = 0; p < W * H; p++) if (cutMasks[i].data[p] === 1 && band.data[p] === 0 && (pieces[i] as Built).r.data[p * 4 + 3] > 0 && b.r.data[p * 4 + 3] > 0) { (b.writers as Int32Array)[p] = cutIds[i]; if (b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) opaqueFilled++; }
      // A hidden-art layer (issue #359) is the whole layer's covered art, read by every cut of its part: a cut it holds nothing
      // under fills 0, which the cut line counts, and is not refused as a file made for this one cut would be.
      if (f.filled === 0 && input.cuts[i].under !== undefined && !emptyTargets?.has(cuts[i].into)) {
        empty.push({
          code: 'ASSEMBLE_UNDER_EMPTY',
          object: `config.assemble.cuts[${i}].under (part "${cuts[i].into}")`,
          detail: `${showCutUnder(cuts[i].under)} fills 0 of the ${f.empty} pixel(s) the cut removed from "${name}": at every one its alpha is below the alpha removed (an all-transparent image, or another file); an image that fills at least one is required — to leave the whole hole, drop under`,
        });
      }
      return { ...f, opaqueFilled };
    });
    mine.forEach((i, k) => {
      const c: CutCount = { from: name, into: cuts[i].into, before, kept, taken: taken[k], band: bands[k] };
      const f = filled[k];
      if (f !== undefined) {
        c.under = f.filled;
        c.underOpaque = f.opaqueFilled;
        c.underEmpty = f.empty;
        if (cuts[i].under_fill === 'colour') c.underFill = 'colour';
      }
      cutCounts.push(c);
      const piece = pieces[i];
      if (piece !== null) { materialSources.push(materialSource(cuts[i].into, [b.key], polygonMaterialEdges(cuts[i].polygon), [sourceBeforeCuts])); cutMaterial.push(...materialRows(cuts[i].into, undefined, polygonMaterialEdges(cuts[i].polygon), [sourceBeforeCuts], [{ x: 0, y: 0, image: piece.r }])); }
    });
  });
  const cutFillMasks = cuts.map((q, i) => ({
    into: q.into,
    from: q.from,
    mask: pieces[i] === null ? newRaster(source.width, source.height) : cutFillMask((pieces[i] as Built).r, source.width, source.height),
  }));
  // Parent partition counts and under use the removed parent art above. Only
  // the emitted piece (and any limb cut from it) reads this independent source.
  cutSources.forEach((source, i) => {
    if (source === null) return;
    const m = cutMasks[i], r = newRaster(W, H);
    for (let p = 0; p < W * H; p++) if (m.data[p] === 1) {
      r.data.set(source.r.data.subarray(p * 4, p * 4 + 4), p * 4);
      visibility?.copy(r, p, source.r);
    }
    if (opaqueOf(r) === 0 && !emptyTargets?.has(cuts[i].into)) empty.push({ code: 'ASSEMBLE_CUT_PIXELS', object: `config.assemble.cuts[${i}] (part "${cuts[i].into}")`, detail: `takes 0 opaque pixels from selected ${source.key}; draw its polygon over that layer's art` });
    const writers = (source.writers as Int32Array).slice();
    pieces[i] = { ...source, r, writers, region: m, merged: mergedIn(source, m) };
    for (let j = materialSources.length - 1; j >= 0; j--) if (materialSources[j].part === cuts[i].into) materialSources.splice(j, 1);
    materialSources.push(materialSource(cuts[i].into, [source.key], polygonMaterialEdges(cuts[i].polygon), [{ x: 0, y: 0, image: source.r }]));
    for (let j = cutMaterial.length - 1; j >= 0; j--) if (cutMaterial[j].part === cuts[i].into) cutMaterial.splice(j, 1);
    cutMaterial.push(...materialRows(cuts[i].into, undefined, polygonMaterialEdges(cuts[i].polygon), [{ x: 0, y: 0, image: source.r }], [{ x: 0, y: 0, image: r }]));
  });
  refuseIfAny(empty);
  // In cut order, as the config lists them.
  cutCounts.sort((a, b) => cuts.findIndex((q) => q.into === a.into) - cuts.findIndex((q) => q.into === b.into));

  // Issue #564: a cut from a part a limb takes lies outside the limb's segments, read before the limbs are cut.
  const bands = input.limbs === undefined || cuts.length === 0 ? null : limbBands(cuts, pieces, input.limbs, input.bones ?? [], W, H, null, input.boneTips);
  if (bands !== null) {
    refuseIfAny(bands.problems);
    for (const [i, at] of bands.past) {
      const c = cutCounts.find((q) => q.into === cuts[i].into);
      if (c !== undefined) c.limb = at;
    }
  }
  // Issue #349: the limbs, after the cuts (a limb may take a cut's piece, and a cut's under image fills its base first).
  const limbSource = (name: string): Built | null => {
    const pi = plan.findIndex((e) => e[0] === name);
    if (pi >= 0) return built[pi];
    const ci = cuts.findIndex((q) => q.into === name);
    return ci >= 0 ? pieces[ci] : null;
  };
  const lim = cutLimbs(input.limbs ?? {}, input.bones ?? [], input.caps ?? new Map(), W, H, limbSource, opaqueOf, mergedIn, count, (name) => hiddenArt.get(name) ?? null, (layer, by) => hiddenUses.get(layer)?.push(by), input.boneTips, input.limbSourceGroups, emptyTargets, visibility);
  // Issue #564: and the cap a run's own layer fills above its upper joint, read once the limbs are cut.
  if (bands !== null) refuseIfAny(limbBands(cuts, pieces, input.limbs ?? {}, input.bones ?? [], W, H, (l, k) => lim.parts.find((q) => q.limb === l && q.segment === k)?.record.cap, input.boneTips).problems);
  const limbPieces = lim.pieces;
  const order = limbOrder(order0, plan, cuts, lim.parts);
  const pieceAt = (d: { plan: number } | { cut: number } | { limb: number }): { name: string; b: Built } =>
    'plan' in d ? { name: plan[d.plan][0], b: built[d.plan] as Built } : 'cut' in d ? { name: cuts[d.cut].into, b: pieces[d.cut] as Built } : { name: lim.parts[d.limb].part, b: limbPieces[d.limb] as Built };
  const rootPlanPartOfSlot = (d: DrawSlot): string | null => {
    if ('plan' in d) return plan[d.plan][0];
    if ('cut' in d) return cuts[d.cut].from;
    if ('limb' in d) {
      const ofName = lim.parts[d.limb].of;
      const cutParent = cuts.find((c) => c.into === ofName);
      return cutParent !== undefined ? cutParent.from : ofName;
    }
    return null;
  };

  // Issue #588: a set that names one limb side keeps, in each part cut from a layer of more than one island, the island its joints fall on.
  // Issue #609: on a layer of one island that also holds a limb the set does not carry, by the nearest segment line.
  const islandKept =
    (input.limbIslands ?? []).length === 0
      ? { counts: [], splits: [], problems: [] }
      : keepJointIslands(input.limbIslands ?? [], input.limbs ?? {}, input.bones ?? [], lim.parts, limbPieces, limbSource, W, H, input.islandFloor ?? ISLAND_FLOOR_SHARE, input.otherLimbs, input.boneTips, input.limbSourceGroups);
  refuseIfAny(islandKept.problems);
  const capAssigned = input.capOwnership === 'source' ? { counts: [], problems: [] }
    : assignCapOwnership(input.limbIslands ?? [], input.limbs ?? {}, input.bones ?? [], lim.parts, limbPieces, limbSource, lim.capFrom, W, H, input.otherLimbs, input.boneTips, input.limbSourceGroups);
  refuseIfAny(capAssigned.problems);


  // Issue #637: protection belongs to the assigned piece, never to a component guessed from
  // its size or colour. After target assignment, a retained upper-copy cap is the limb's connecting art beneath
  // its upper segment (limbOrder draws the upper over the lower). Other cap provenance is
  // protected only beneath an actual front layer, including where the lower source is
  // transparent. Source art still needs both its own alpha and that actual cover.
  // Read this after island/nearest-line assignment: a cleared pixel is never brought back.
  const recount = input.exclusionCounts !== 'before';
  // Assignment owns its bookkeeping even when cover preservation is not requested
  // (for example a direct assemble caller). Only the explicit historical mutant
  // with neither protection nor target assignment retains the old count path.
  if (recount && (input.limbUnderCover === true || input.capOwnership !== 'source')) {
    limbPieces.forEach((b, i) => {
      if (b.region !== null) b.merged = mergedIn(b, b.region);
      const cap = lim.parts[i].record.cap, from = lim.capFrom[i];
      if (cap === undefined || from === null) return;
      const [bx, by, bw, bh] = from.box;
      for (let y = Math.max(0, by); y < Math.min(H, by + bh); y++) for (let x = Math.max(0, bx); x < Math.min(W, bx + bw); x++) {
        if (b.r.data[(y * W + x) * 4 + 3] === 0) excludeCapPixel(cap, from, x, y);
      }
    });
  }
  const limbKeep = limbPieces.map((b, i): Mask | null => {
    if (input.limbUnderCover !== true) return null;
    const keep = newMask(W, H);
    const sourceKeep = underCover.get(b.key);
    if (sourceKeep !== undefined) keep.data.set(sourceKeep.data);
    const cap = lim.parts[i].record.cap;
    const from = lim.capFrom[i];
    if (cap === undefined || from === null) return keep;
    const [bx, by, bw, bh] = from.box;
    for (let y = Math.max(0, by); y < Math.min(H, by + bh); y++) {
      for (let x = Math.max(0, bx); x < Math.min(W, bx + bw); x++) {
        const code = from.codes[(y - by) * bw + x - bx];
        if (code === 0) continue;
        const p = y * W + x;
        if (b.r.data[p * 4 + 3] > 0 && (code === CAP_FROM_UPPER || coverFootprints.get(b.key)?.data[p] === 1)) keep.data[p] = 1;
      }
    }
    return keep;
  });

  // Issue #587: unprotected pixels under base parts not replaced by the set still leave.
  // Issue #603: merged_px and cap counts lose exactly the pixels cleared from the PNG.
  const excluded: ExcludedCount[] = [];
  for (const ex of input.exclude ?? []) {
    const d = order.find((q) => !('patch' in q) && pieceAt(q).name === ex.part);
    const b = d === undefined || 'patch' in d ? null : pieceAt(d).b;
    const capOf = d !== undefined && 'limb' in d ? lim.parts[d.limb].record.cap : undefined;
    const from = d !== undefined && 'limb' in d ? lim.capFrom[d.limb] : null;
    const keep = d !== undefined && 'limb' in d ? limbKeep[d.limb] : null;
    let px = 0;
    if (b !== null) {
      if (b.region === null) {
        b.region = newMask(W, H);
        b.region.data.fill(1);
      }
      let mergedOut = 0;
      for (let p = 0; p < W * H; p++) {
        if (ex.mask.data[p] === 0 || b.r.data[p * 4 + 3] === 0 || keep?.data[p] === 1) continue;
        if (b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) px++;
        // merged_px counts the last merge's copied pixels and its ring inside the part's region (`mergedIn`).
        if (b.region.data[p] === 1) mergedOut += (b.trace.lastSel?.data[p] ?? 0) + (b.trace.lastRing?.data[p] ?? 0);
        b.r.data.fill(0, p * 4, p * 4 + 4);
        b.region.data[p] = 0;
        if (recount && capOf !== undefined && from !== null) excludeCapPixel(capOf, from, p % W, Math.floor(p / W));
      }
      if (recount) b.merged -= mergedOut;
    }
    excluded.push({ part: ex.part, under: ex.under, px });
  }

  // Step 4b: push back a fringe the painting shows another part through, over
  // the plan parts still uncropped and the patches, in draw order.
  const stack: PlacedPart[] = order.map((d) => {
    if ('patch' in d) return cut[d.patch] as PlacedPart;
    const { name, b } = pieceAt(d);
    const whole: PartRecord = { name, from: b.key, x: 0, y: 0, w: W, h: H, opaque_px: 0, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
    return { record: whole, image: b.r };
  });
  const featheredInOrder: Array<Mask | null> = order.map((d) => ('patch' in d ? null : (pieceAt(d).b.feathered ?? null)));
  // #825: decide ownership on the final draw stack, after merges, cuts,
  // limb splits and exclusions. Restore only original own-layer samples:
  // no merge/ring, under-fill, cap, patch or authored replacement is borrowed.
  refuseIfAny([...restoreParts].filter(name => !input.plan.some(([n]) => n === name)).map(name => ({ code: 'CONFIG_NAME_RESOLVES', object: 'config.assemble.keep_under_occluders', detail: `names "${name}"; a source part in assemble.plan is required` })));
  const keptRetake: Array<Mask | null> = order.map(() => null);
  const softOcclusion: SoftOcclusionReading[] = [];
  const keepInOrder = order.map((d, i): Mask | null => {
    const rootPart = rootPlanPartOfSlot(d);
    const occKeep = rootPart === null ? undefined : occluderUnderKeepByPlanPart.get(rootPart);
    const withOccKeep = (base: Mask | null): Mask | null => {
      if (occKeep === undefined) return base;
      const out = newMask(W, H);
      if (base !== null) out.data.set(base.data);
      for (let p = 0; p < W * H; p++) if (occKeep.data[p] === 1) out.data[p] = 1;
      return out;
    };
    const limb = 'limb' in d ? limbKeep[d.limb] : null;
    if ('patch' in d) return withOccKeep(limb);
    const b = pieceAt(d).b, baseline = valueBaselines.get(b.key);
    if (baseline === undefined || baseline === null) return withOccKeep(limb);
    const enabled = restoreKeys.has(b.key);
    const mask = enabled ? newMask(W, H) : limb;
    if (enabled && limb !== null) mask!.data.set(limb.data);
    const restored = enabled ? newMask(W, H) : null;
    const sourcePart = input.plan.find(([, run, tag]) => `${run}:${tag}` === b.key)?.[0];
    const reading: SoftOcclusionReading = { part: pieceAt(d).name, ...(sourcePart === undefined ? {} : { sourcePart }), from: b.key, changed: 0, kept: 0, front: [] };
    const holders = new Map<string, number>();
    for (let by = 0; by < baseline.image.height; by++) for (let bx = 0; bx < baseline.image.width; bx++) {
      const p = (baseline.y + by) * W + baseline.x + bx;
      if (b.trace.from[p] >= 0 || b.trace.ring.data[p] !== 0 || (b.region !== null && b.region.data[p] === 0)) continue;
      const x = p % W - baseline.x, y = Math.floor(p / W) - baseline.y;
      if (x < 0 || y < 0 || x >= baseline.image.width || y >= baseline.image.height) continue;
      const q = (y * baseline.image.width + x) * 4, raw = baseline.image.data;
      if (raw[q + 3] < CORE_ALPHA || b.r.data[p * 4 + 3] !== raw[q + 3]) continue;
      const writer = b.writers?.[p] ?? 0;
      if (!enabled && (writer !== AW.sourceProjection || rgbaEqual(b.r.data, p * 4, raw, q))) continue;
      if (writer !== AW.sourceProjection && !rgbaEqual(b.r.data, p * 4, raw, q)) continue;
      for (let j = stack.length - 1; j > i; j--) {
        const alpha = stack[j].image.data[p * 4 + 3];
        if (alpha === 0) continue;
        if (alpha < CORE_ALPHA) {
          const different = !rgbaEqual(b.r.data, p * 4, raw, q);
          if (different) reading.changed++;
          if (different || enabled) holders.set(stack[j].record.name, (holders.get(stack[j].record.name) ?? 0) + 1);
          if (enabled) {
            b.r.data.set(raw.subarray(q, q + 4), p * 4);
            visibility?.copy(b.r, p, baseline.image, q / 4);
            mask!.data[p] = 1;
            restored!.data[p] = 1;
            reading.kept++;
          }
        }
        break;
      }
    }
    keptRetake[i] = restored;
    if (reading.changed > 0 || reading.kept > 0) {
      reading.front = [...holders].map(([part, px]) => ({ part, px }));
      softOcclusion.push(reading);
    }
    return withOccKeep(mask);
  });
  const retakeByName = new Map(order.flatMap((d, i) => 'patch' in d ? [] : [[pieceAt(d).name, keptRetake[i]] as const]));
  const patchWriters = patches.map((_, i) => new Int32Array(W * H).fill(patchIds[i]));
  const writersInOrder = order.map(d => 'patch' in d ? patchWriters[d.patch] : pieceAt(d).b.writers as Int32Array);
  const pushedBy = pushBackFringe(stack, srcr, seamRule, seamRule === 'silhouette' ? silhouette : null, featheredInOrder, keepInOrder, input.turnMovingPair ?? null, (i, p) => { writersInOrder[i][p] = AW.fringeRestore; });
  // Issue #255: a part's drift refusals in a body, and who holds the body in the draw order (the push-back clears
  // only fringe below CORE_ALPHA; these are the holders before the opt-in yield, and the seam override only recolours).
  const holderAt = new Int32Array(W * H).fill(-1);
  stack.forEach(({ image }, i) => {
    for (let p = 0; p < W * H; p++) if (image.data[p * 4 + 3] >= CORE_ALPHA) holderAt[p] = i;
  });
  const stackNames = stack.map((q) => q.record.name);
  const drift: DriftBodies[] = [];
  const yields = new Map<string, { mask: Mask; reading: DriftYieldReading }>();
  const yieldSelection = typeof input.yieldRefused === 'object' ? new Set(input.yieldRefused) : null;
  order.forEach((d, orderIdx) => {
    if ('patch' in d) return;
    const { name, b } = pieceAt(d);
    const yieldPart = input.yieldRefused === true || yieldSelection?.has(name) === true;
    if (b.st.refusedMask === null) return;
    const refused = newMask(W, H);
    for (let p = 0; p < W * H; p++) if (b.st.refusedMask.data[p] === 1 && (b.region === null || b.region.data[p] === 1)) refused.data[p] = 1;
    const behindAt = new Int32Array(W * H).fill(-1);
    for (let j = 0; j < orderIdx; j++) {
      const under = stack[j].image.data;
      for (let p = 0; p < W * H; p++) {
        if (under[p * 4 + 3] < CORE_ALPHA) continue;
        // The opt-in resolves the actual exposed opaque holder before comparing its colour.
        // Keep the legacy matching-holder diagnostic unchanged when the setting is off.
        if (yieldPart) { behindAt[p] = j; continue; }
        const dMax = Math.max(
          Math.abs(under[p * 4] - srcr.data[p * 4]),
          Math.abs(under[p * 4 + 1] - srcr.data[p * 4 + 1]),
          Math.abs(under[p * 4 + 2] - srcr.data[p * 4 + 2]),
        );
        if (dMax <= DRIFT_LIMIT) behindAt[p] = j;
      }
    }
    if (yieldPart) {
      for (let p = 0; p < W * H; p++) {
        if (behindAt[p] < 0) continue;
        const under = stack[behindAt[p]].image.data;
        const dMax = Math.max(
          Math.abs(under[p * 4] - srcr.data[p * 4]),
          Math.abs(under[p * 4 + 1] - srcr.data[p * 4 + 1]),
          Math.abs(under[p * 4 + 2] - srcr.data[p * 4 + 2]),
        );
        if (dMax > DRIFT_LIMIT) behindAt[p] = -1;
      }
    }
    // The refusal belongs to b.key. A copied/ring replacement cannot inherit that source's refusal.
    // "Front" is relative to behindAt, not the fixed global top holder: another run may cover this source.
    let yielded = 0;
    if (yieldPart) {
      const mask = newMask(W, H);
      const reading: DriftYieldReading = { part: name, from: b.key, refusedCandidates: 0, yielded: 0, yieldedRim: 0, yieldedTaken: 0, skipped: { merge: 0, ring: 0, notOpaque: 0, noMatchingBehind: 0 }, originalGlobalHolderWouldSkip: 0, originalHolders: [], finalHolders: [] };
      const holders = new Map<string | null, number>();
      for (let p = 0; p < W * H; p++) {
        if (refused.data[p] !== 1) continue;
        reading.refusedCandidates++;
        if (keptRetake[orderIdx]?.data[p] === 1) { reading.preserved = (reading.preserved ?? 0) + 1; continue; }
        if (b.trace.from[p] >= 0) { reading.skipped.merge++; continue; }
        if (b.trace.ring.data[p] !== 0) { reading.skipped.ring++; continue; }
        if (b.r.data[p * 4 + 3] < CORE_ALPHA) { reading.skipped.notOpaque++; continue; }
        if (behindAt[p] < 0) { reading.skipped.noMatchingBehind++; continue; }
        if (holderAt[p] !== orderIdx) reading.originalGlobalHolderWouldSkip++;
        const holder = holderAt[p] < 0 ? null : stackNames[holderAt[p]];
        holders.set(holder, (holders.get(holder) ?? 0) + 1);
        mask.data[p] = 1;
        if (b.st.takenMask.data[p] === 1) reading.yieldedTaken++;
        b.r.data[p * 4 + 3] = 0;
        yielded++;
      }
      if (yielded > 0) {
        // The same finite support as projectSource's Gaussian: only original
        // yielded cores seed this neighbourhood, never a subsequently cleared rim.
        const finish = dilate(mask, gaussianKernelSize(FEATHER_SIGMA));
        // Connectivity reads the original part support, including the opaque
        // band outside the eroded projection core. Only non-core rim pixels
        // may additionally yield: traversing an opaque pixel never clears it.
        // Merge/ring replacements, kept samples and another piece's region
        // cannot connect a rim to this source's refused body.
        const seen = new Uint8Array(W * H), queue = new Int32Array(W * H);
        let end = 0;
        for (let p = 0; p < W * H; p++) if (mask.data[p] === 1) { seen[p] = 1; queue[end++] = p; }
        for (let at = 0; at < end; at++) {
          const p = queue[at], x = p % W, y = Math.floor(p / W);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
            const q = ny * W + nx;
            if (seen[q] === 1) continue;
            seen[q] = 1;
            const alpha = b.r.data[q * 4 + 3];
            if (alpha === 0 || (b.region !== null && b.region.data[q] === 0) || keptRetake[orderIdx]?.data[q] === 1 || b.trace.from[q] >= 0 || b.trace.ring.data[q] !== 0) continue;
            queue[end++] = q;
            if (alpha >= CORE_ALPHA || behindAt[q] < 0) continue;
            const holder = holderAt[q] < 0 ? null : stackNames[holderAt[q]];
            holders.set(holder, (holders.get(holder) ?? 0) + 1);
            if (holderAt[q] !== orderIdx) reading.originalGlobalHolderWouldSkip++;
            mask.data[q] = 1;
            if (b.st.takenMask.data[q] === 1) reading.yieldedTaken++;
            b.r.data[q * 4 + 3] = 0;
            reading.yieldedRim++;
            yielded++;
          }
        }
        const finished = finishYieldedProjection(b.r, srcr, b.st, finish, queue.subarray(0, end),
          { kept: keptRetake[orderIdx], region: b.region, merged: b.trace.from, ring: b.trace.ring, behind: behindAt },
          p => { writersInOrder[orderIdx][p] = AW.sourceProjection; visibility?.painting(b.r, p, 'rgb'); });
        if (finished > 0) reading.finishedProjection = finished;
      }
      reading.yielded = yielded;
      reading.originalHolders = [...holders].map(([part, px]) => ({ part, px }));
      yields.set(name, { mask, reading });
    }
    const found = driftBodies(name, b.key, refused, bodyMinPx(frame), holderAt, stackNames, behindAt, yieldPart ? yielded : undefined);
    if (found !== null) drift.push(yieldPart && yieldSelection !== null ? { ...found, scopedYield: true } : found);
  });
  if (input.yieldRefused === true || yields.size > 0) {
    const finalAt = new Int32Array(W * H).fill(-1);
    stack.forEach(({ image }, i) => { for (let p = 0; p < W * H; p++) if (image.data[p * 4 + 3] >= CORE_ALPHA) finalAt[p] = i; });
    for (const { mask, reading } of yields.values()) {
      const holders = new Map<string | null, number>();
      for (let p = 0; p < W * H; p++) if (mask.data[p] === 1) {
        const part = finalAt[p] < 0 ? null : stackNames[finalAt[p]];
        holders.set(part, (holders.get(part) ?? 0) + 1);
      }
      reading.finalHolders = [...holders].map(([part, px]) => ({ part, px }));
    }
  }
  // #848: read one frozen final stack after every ownership-changing pass.
  // The ordinary RGB painting still ignores alpha, as before. Only this opt-in
  // stage reads separately resampled painting alpha; its RGB is never used.
  const paintingAlpha = (input.paintingExtension?.length ?? 0) === 0 ? null : resize(source, W, H, 'lanczos3');
  const paintingGains = paintingAlpha === null ? new Map<string, Mask>()
    : paintingExtensionMasks(input.paintingExtension!, stack.map(p => ({ name: p.record.name, image: p.image, x: p.record.x, y: p.record.y, canExtend: !p.record.from.startsWith('painting:') })), paintingAlpha);
  stack.forEach(({ record, image }, i) => {
    const gain = paintingGains.get(record.name);
    if (gain === undefined) return;
    const d = order[i];
    if (!('patch' in d)) {
      const b = pieceAt(d).b;
      if (gain.data.some(v => v === 1) && [b.key, ...b.extendKeys].some(k => registeredDepth.has(k))) {
        refuseIfAny([{ code: 'DEPTH_PART_SUPPORT', object: `part "${record.name}"`, detail: 'painting extension has no declared painting depth material; remove this extension or the target layer depth, never extrapolate a layer sheet onto new painting samples' }]);
      }
    }
    for (let p = 0; p < W * H; p++) if (gain.data[p] === 1) {
      image.data.set(srcr.data.subarray(p * 4, p * 4 + 3), p * 4);
      image.data[p * 4 + 3] = paintingAlpha!.data[p * 4 + 3];
      writersInOrder[i][p] = AW.paintingExtension;
      visibility?.painting(image, p, 'both');
      if (!('patch' in d)) {
        const region = pieceAt(d).b.region;
        if (region !== null) region.data[p] = 1;
      }
    }
  });
  // Issue #953: under `visible`, the parts' visible edges are the painting's (`paintingEdges`); See-through keeps the hidden surface.
  const visibleFigure = projectRule === 'visible' ? sourceSupportFigure(source, W, H, srcr) : undefined;
  const edged = new Map<string, Mask>();
  let edgeReading: PaintingEdgeReading | null = null;
  const onRig = (q: PlacedPart): Raster => {
    const { image, record } = q;
    if (image.width === W && image.height === H && record.x === 0 && record.y === 0) return image;
    const whole = newRaster(W, H);
    for (let y = 0; y < image.height; y++) {
      const ry = record.y + y;
      if (ry < 0 || ry >= H) continue;
      for (let x = 0; x < image.width; x++) {
        const rx = record.x + x;
        if (rx < 0 || rx >= W) continue;
        const s = (y * image.width + x) * 4;
        whole.data.set(image.data.subarray(s, s + 4), (ry * W + rx) * 4);
      }
    }
    return whole;
  };
  const rawPaintingOwnerForPlan = (): PaintingOwner => {
    let keepByPlanPart: ReadonlyMap<string, Mask> = occluderUnderKeepByPlanPart;
    if (projectRule !== 'visible' && occluderEntries.length > 0) {
      const localKeep = new Map<string, Mask>();
      for (const { declaration, guardMask } of occluderEntries) {
        for (const u of declaration.under) {
          let m = localKeep.get(u);
          if (m === undefined) {
            m = newMask(W, H);
            localKeep.set(u, m);
          }
          for (let p = 0; p < W * H; p++) if (guardMask.data[p] === 1) m.data[p] = 1;
        }
      }
      keepByPlanPart = localKeep;
    }
    const rawPlan = input.plan.map(([name, run, tag]) => {
      const layer = (run === 'full' ? fullPadded : depthHeadInput).layers.find(l => l.name === tag)!;
      return { name, raster: layerToRigSplit(layer, input.resolution, frame, run, occluderCoreMasks), keep: keepByPlanPart.get(name) ?? null };
    });
    if ((input.edgeSplits?.length ?? 0) > 0) applyEdgeSplits(input.edgeSplits!, new Map(rawPlan.map(p => [p.name, p.raster])), srcr);
    return rawPaintingOwner(rawPlan, W * H);
  };
  let paintingOwner: PaintingOwner | undefined;
  if (projectRule === 'visible') {
    // paintingEdges reads every image as the whole rig canvas. A plan part's image already is one; a patch is its cut,
    // placed at record.x / record.y, so it is placed on a canvas here. The step never writes a patch, so a copy is enough.
    const canvases = stack.map(onRig);
    const owner = (paintingOwner = rawPaintingOwnerForPlan());
    const lineage: Array<[string, string]> = [
      ...input.cuts.map(c => [c.from, c.into] as [string, string]),
      ...Object.values(input.limbs ?? {}).flatMap(l => l.segments.flatMap(segment => [
        [segment.from, segment.part] as [string, string],
        ...(segment.hybrid === undefined ? [] : [[segment.from, segment.hybrid.part] as [string, string]]),
      ])),
    ];
    const receivers = paintingReceivers(owner, order.map((d, i) => ({
      name: stack[i].record.name, image: canvases[i], region: 'patch' in d ? null : pieceAt(d).b.region,
    })), lineage);
    const e = paintingEdges(canvases, srcr, {
      owner: receivers,
      allocationEvent: input.allocationEvent,
      visibility,
      painted: supportPainted,
      figure: visibleFigure,
      ...(input.declaredFigure === undefined ? {} : { declaredFigure: input.declaredFigure }),
      ...(input.ground === undefined ? {} : { ground: input.ground }),
      editable: order.map((d) => !('patch' in d)),
      keep: keepInOrder,
      feathered: featheredInOrder,
      movingPair: input.turnMovingPair === undefined || input.turnMovingPair === null ? null : (a, b) => (input.turnMovingPair as (x: string, y: string) => boolean)(stack[a].record.name, stack[b].record.name),
      written: (i, p) => {
        writersInOrder[i][p] = AW.paintingEdge;
        const d = order[i];
        if (!('patch' in d)) {
          const region = pieceAt(d).b.region;
          if (region !== null && stack[i].image.data[p * 4 + 3] > 0) region.data[p] = 1;
        }
      },
    });
    order.forEach((d, i) => {
      if (!('patch' in d) && e.changed[i].data.some((v) => v === 1)) edged.set(pieceAt(d).name, e.changed[i]);
    });
    edgeReading = { resolved: e.resolved, unseparated: e.unseparated, changed: e.changed.reduce((a, m) => a + m.data.reduce((x, v) => x + v, 0), 0), skipped: e.skipped, allocation: e.allocation as PaintingAllocationReading };
  }
  const pushedOf: FringePushed[][] = plan.map(() => []);
  const pushedOfCut: FringePushed[][] = cuts.map(() => []);
  const pushedOfLimb: FringePushed[][] = lim.parts.map(() => []);
  order.forEach((d, i) => {
    if ('plan' in d) pushedOf[d.plan] = pushedBy[i];
    if ('cut' in d) pushedOfCut[d.cut] = pushedBy[i];
    if ('limb' in d) pushedOfLimb[d.limb] = pushedBy[i];
  });

  const planned: Array<PlacedPart | null> = plan.map(() => null);
  const depthClamps: NonNullable<AssembleResult['depthClamps']> = [];
  const cutPlaced: Array<PlacedPart | null> = cuts.map(() => null);
  // A cut's piece records the plan part it was cut from (issue #230): parts.json is in draw order, so a piece drawn
  // "back" comes before its base, and nothing else in the file says which of the two is the piece.
  const limbPlaced: Array<PlacedPart | null> = lim.parts.map(() => null);
  // A part a limb takes is not made itself (issue #349): its pixels are the limb's parts'.
  const taken = new Set(lim.parts.map((q) => q.of));
  const pieceList: Array<{ name: string; b: Built; pushed: FringePushed[]; at: string; cutFrom: string | null; limb?: LimbRecord; set: (p: PlacedPart) => void }> = [
    ...plan.map(([name], pi) => ({ name, b: built[pi] as Built, pushed: pushedOf[pi], at: `config.assemble.plan[${pi}]`, cutFrom: null, set: (q: PlacedPart) => (planned[pi] = q) })),
    ...cuts.map((q, i) => ({ name: q.into, b: pieces[i] as Built, pushed: pushedOfCut[i], at: `config.assemble.cuts[${i}]`, cutFrom: q.from, set: (pp: PlacedPart) => (cutPlaced[i] = pp) })),
    ...lim.parts.map((q, i) => ({ name: q.part, b: limbPieces[i] as Built, pushed: pushedOfLimb[i], at: `config.limbs.${q.limb}.segments[${q.segment}]`, cutFrom: null, limb: q.record, set: (pp: PlacedPart) => (limbPlaced[i] = pp) })),
  ].filter((q) => !taken.has(q.name));
  /** Issue #953: the part's projected pixels `paintingEdges` rewrote, less those an earlier exclusion already took out of `source_px_taken`. */
  const edgedTaken = (name: string, st: ProjectionStats, region: Mask | null): number => {
    const m = edged.get(name);
    if (m === undefined) return 0;
    let k = 0;
    for (let p = 0; p < W * H; p++) {
      if (m.data[p] !== 1 || st.takenMask.data[p] !== 1 || (region !== null && region.data[p] !== 1)) continue;
      if (paintingGains.get(name)?.data[p] === 1 || retakeByName.get(name)?.data[p] === 1 || yields.get(name)?.mask.data[p] === 1) continue;
      k++;
    }
    return k;
  };
  const stackCanvases = occluderEntries.length === 0 ? [] : stack.map(onRig);
  const occluderWithSlot = occluderEntries.map((entry) => {
    let lastUnderIdx = -1;
    let firstOverIdx = -1;
    order.forEach((d, idx) => {
      const root = rootPlanPartOfSlot(d);
      if (root === null) return;
      if (entry.declaration.under.includes(root)) lastUnderIdx = idx;
      if (firstOverIdx < 0 && (entry.declaration.over?.includes(root) ?? false)) firstOverIdx = idx;
    });
    const insertBeforeIdx = firstOverIdx >= 0 ? firstOverIdx : lastUnderIdx + 1;
    return { ...entry, lastUnderIdx, firstOverIdx, insertBeforeIdx };
  });
  const builtOccluderParts: Array<{ index: number; insertBeforeIdx: number; canvas: Raster; placed: PlacedPart }> = [];
  for (const entry of [...occluderWithSlot].filter((e) => e.declaration.part !== undefined).sort((a, b) => b.insertBeforeIdx - a.insertBeforeIdx || b.index - a.index)) {
    const partName = entry.declaration.part!;
    const occCanvas = newRaster(W, H);
    const occVisible = newMask(W, H);
    const occProjected = newMask(W, H);
    for (let p = 0; p < W * H; p++) {
      if (entry.copiedMask.data[p] !== 1) continue;
      let heldInFront = false;
      for (let j = entry.insertBeforeIdx; j < stackCanvases.length; j++) {
        if (stackCanvases[j].data[p * 4 + 3] >= CORE_ALPHA) {
          heldInFront = true;
          break;
        }
      }
      if (!heldInFront) {
        for (const frontOcc of builtOccluderParts) {
          if ((frontOcc.insertBeforeIdx > entry.insertBeforeIdx || (frontOcc.insertBeforeIdx === entry.insertBeforeIdx && frontOcc.index > entry.index)) && frontOcc.canvas.data[p * 4 + 3] >= CORE_ALPHA) {
            heldInFront = true;
            break;
          }
        }
      }
      if (heldInFront) continue;
      occCanvas.data.set(srcr.data.subarray(p * 4, p * 4 + 3), p * 4);
      occCanvas.data[p * 4 + 3] = 255;
      occVisible.data[p] = 1;
      occProjected.data[p] = 1;
    }
    const { x0, y0, x1, y1, opaque } = measureBox(occCanvas);
    if (opaque === 0 && emptyTargets?.has(partName)) {
      builtOccluderParts.push({
        index: entry.index,
        insertBeforeIdx: entry.insertBeforeIdx,
        canvas: occCanvas,
        placed: {
          record: {
            name: partName, from: `${PAINTING_RUN}:${partName}`, x: 0, y: 0, w: 1, h: 1,
            opaque_px: 0, visible_px: 0, occluded_px: 0, projected_core_px: 0,
            source_px_taken: 0, visible_not_projected_px: 0, refused_drift_px: 0,
            merged_px: 0, seam_override_px: 0,
          },
          image: newRaster(1, 1),
        },
      });
      continue;
    }
    if (opaque === 0) {
      empty.push({
        code: OCCLUDER_EMPTY,
        object: `config.assemble.occluders[${entry.index}].part (part "${partName}")`,
        detail: `has 0 rig pixels of occluder "${entry.declaration.image}" (alpha > ${COPIED_ALPHA_ABOVE}) after excluding the held pixels (alpha >= ${CORE_ALPHA}) of parts drawn in front of it; omit config.assemble.occluders[${entry.index}].part when front parts already hold the entire occluder at rest`,
      });
      continue;
    }
    const vc = visibilityCounts(`part "${partName}" (${PAINTING_RUN}:${partName})`, occCanvas, occVisible, occProjected);
    const record: PartRecord = {
      name: partName,
      from: `${PAINTING_RUN}:${partName}`,
      x: x0,
      y: y0,
      w: x1 - x0 + 1,
      h: y1 - y0 + 1,
      opaque_px: opaque,
      visible_px: vc.visible_px,
      occluded_px: vc.occluded_px,
      projected_core_px: opaque,
      source_px_taken: opaque,
      visible_not_projected_px: vc.visible_not_projected_px,
      refused_drift_px: 0,
      merged_px: 0,
      seam_override_px: 0,
    };
    builtOccluderParts.push({
      index: entry.index,
      insertBeforeIdx: entry.insertBeforeIdx,
      canvas: occCanvas,
      placed: { record, image: crop(occCanvas, x0, y0, record.w, record.h) },
    });
  }
  builtOccluderParts.sort((a, b) => a.insertBeforeIdx - b.insertBeforeIdx || a.index - b.index);
  pieceList.forEach(({ name, b, pushed: pushedHere, at, cutFrom, limb, set }) => {
    const { key, r, st, extendKeys, trace, merged, region } = b;
    // A pixel the merge wrote is judged in the extend layer's run, every other
    // in the part's own. Projected = the colour came from projectSource's
    // accepted set: the part layer's, or for a copied pixel the extend
    // layer's (its rig layer was projected before it was copied). A ring pixel
    // is growRim's, counted in merged_px, and is not projection.
    const visible = newMask(W, H);
    const projected = newMask(W, H);
    const slotIdx = builtOccluderParts.length === 0 ? -1 : order.findIndex((d) => !('patch' in d) && pieceAt(d).name === name);
    for (let p = 0; p < W * H; p++) {
      const e = trace.from[p];
      const own = e < 0 ? st : (stats.get(extendKeys[e]) as ProjectionStats);
      // A pixel outside the piece's region is a base pixel filled from a cut's under image (issue #193): occluded, never visible.
      if (r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE && own.clear.data[p] === 1 && (region === null || region.data[p] === 1)) visible.data[p] = 1;
      if (paintingGains.get(name)?.data[p] === 1) visible.data[p] = 1;
      if (edged.get(name)?.data[p] !== 1 && paintingGains.get(name)?.data[p] !== 1 && retakeByName.get(name)?.data[p] !== 1 && yields.get(name)?.mask.data[p] !== 1 && trace.ring.data[p] === 0 && own.takenMask.data[p] === 1 && (region === null || region.data[p] === 1)) projected.data[p] = 1;
      if (slotIdx >= 0) {
        for (const occPart of builtOccluderParts) {
          if (occPart.insertBeforeIdx > slotIdx && occPart.canvas.data[p * 4 + 3] >= CORE_ALPHA) {
            visible.data[p] = 0;
            projected.data[p] = 0;
            break;
          }
        }
      }
    }
    const { x0, y0, x1, y1, opaque } = measureBox(r);
    if (opaque === 0 && emptyTargets?.has(name)) {
      set({
        record: {
          name, from: key, x: 0, y: 0, w: 1, h: 1,
          opaque_px: 0, visible_px: 0, occluded_px: 0, projected_core_px: 0,
          source_px_taken: 0, visible_not_projected_px: 0, refused_drift_px: 0,
          merged_px: 0, seam_override_px: 0,
        },
        image: newRaster(1, 1),
      });
      return;
    }
    if (opaque === 0) {
      const pushed = pushedHere.reduce((a, q) => a + q.px, 0);
      empty.push({
        code: 'ASSEMBLE_PART_OPAQUE',
        object: `part "${name}" (${key}, ${at})`,
        detail: `has 0 pixels with alpha above ${OPAQUE_ALPHA_ABOVE} in the rig once its fringe is pushed back: every one of its pixels was below alpha ${CORE_ALPHA} where the painting shows another part (${pushed} px pushed back, held by ${pushedHere.map((q) => `"${q.part}" ${q.px} px`).join(', ')}); a part with at least one opaque pixel is required — drop it from the plan or take the tag from the other run`,
      });
      return;
    }
    const vc = visibilityCounts(`part "${name}" (${key})`, r, visible, projected);
    const record: PartRecord = {
      name,
      from: key,
      ...(cutFrom === null ? {} : { cut_from: cutFrom }),
      x: x0,
      y: y0,
      w: x1 - x0 + 1,
      h: y1 - y0 + 1,
      opaque_px: opaque,
      visible_px: vc.visible_px,
      occluded_px: vc.occluded_px,
      projected_core_px: region === null ? st.core : count(st.coreMask, region),
      source_px_taken: (region === null ? st.taken : count(st.takenMask, region)) - (yields.get(name)?.reading.yieldedTaken ?? 0) - (retakeByName.get(name) == null ? 0 : count(st.takenMask, retakeByName.get(name)!)) - (paintingGains.has(name) ? count(st.takenMask, paintingGains.get(name)!) : 0) - edgedTaken(name, st, region),
      visible_not_projected_px: vc.visible_not_projected_px,
      refused_drift_px: region === null ? st.refused : count(st.refusedMask, region),
      merged_px: merged,
      seam_override_px: 0,
    };
    const sourceKeys = new Set([key, ...extendKeys.filter((_, i) => trace.from.some(v => v === i))]);
    const takenLayers = unionTakenSources([...sourceKeys].map(k => {
      const colon = k.indexOf(':');
      const run = k.slice(0, colon) as Run;
      return (run === 'full' ? full : head).layers.find(l => l.name === k.slice(colon + 1))?.takenLayers;
    }));
    if (takenLayers.length > 0) record.taken_layers = takenLayers;
    const paintingGain = paintingGains.get(name);
    if (paintingGain !== undefined) record.painting_extension_px = paintingGain.data.reduce((sum, value) => sum + value, 0);
    if (pushedHere.length > 0) record.fringe_pushed_back = pushedHere;
    if (limb !== undefined) record.limb = limb;
    const image = visibilityCrop(r, x0, y0, record.w, record.h, visibility);
    const limbIndex = limb === undefined ? -1 : lim.parts.findIndex(q => q.record.name === limb.name && q.record.segment === limb.segment);
    const upperIndex = limb === undefined ? -1 : lim.parts.findIndex(q => q.record.name === limb.name && q.record.segment === limb.segment - 1);
    const capSource = limbIndex < 0 ? null : lim.capFrom[limbIndex];
    const authoredDepth = authoredDepths.get(name);
    const scalarFor = (art: Raster) => authoredDepth === undefined ? transportPartDepth(record, art, registeredDepth, {
      map: run => runMap(frame, run), width: W, extend: extendKeys, owner: trace.from,
      ring: trace.ring.data, region: region?.data ?? null,
      copiedSource: (x, y) => {
        if (capSource === null || upperIndex < 0) return null;
        const [bx, by, bw, bh] = capSource.box;
        if (x < bx || y < by || x >= bx + bw || y >= by + bh || capSource.codes[(y - by) * bw + x - bx] !== CAP_FROM_UPPER) return null;
        const upper = limbPieces[upperIndex], p = y * W + x, e = upper.trace.from[p];
        return { key: e < 0 ? upper.key : upper.extendKeys[e], ring: upper.trace.ring.data[p] !== 0 };
      },
      ...((limb?.cap?.image_px ?? 0) > 0 || (limb?.cap?.lower_px ?? 0) > 0 ? { unsupported: `cap copies ${(limb?.cap?.image_px ?? 0) + (limb?.cap?.lower_px ?? 0)} pixels from a separate cap image whose scalar grid is undeclared` } : {}),
    }) : undefined;
    const scalar = scalarFor(image);
    if (capSource !== null && upperIndex >= 0 && capSource.codes.some(code => code === CAP_FROM_UPPER)) {
      const upper = limbPieces[upperIndex];
      const keys = [upper.key, ...upper.extendKeys.filter((_, i) => upper.trace.from.some(v => v === i))];
      const sources = unionTakenSources([record.taken_layers, ...keys.map(k => {
        const colon = k.indexOf(':');
        return (k.slice(0, colon) === 'full' ? full : head).layers.find(l => l.name === k.slice(colon + 1))?.takenLayers;
      })]);
      if (sources.length > 0) record.taken_layers = sources;
    }
    if (scalar !== undefined) record.depth = scalar.reference;
    if (scalar !== undefined && scalar.clampedSamples > 0) depthClamps.push({ part: name, samples: scalar.clampedSamples });
    const placedPart = { record, image, ...(scalar === undefined ? {} : { depthImage: scalar.image }) };
    if (editContexts !== undefined) editContexts.set(placedPart, { baseline: null, visible, projected, paintingGain, ...(scalar === undefined ? {} : { depthForEdit: scalarFor }) });
    set(placedPart);
  });
  refuseIfAny(empty);
  const placed: PlacedPart[] = order.map((d) => ('plan' in d ? planned[d.plan] : 'cut' in d ? cutPlaced[d.cut] : 'limb' in d ? limbPlaced[d.limb] : cut[d.patch]) as PlacedPart);
  let spliceOffset = 0;
  for (const occPart of builtOccluderParts) {
    const insertAt = occPart.insertBeforeIdx + spliceOffset;
    placed.splice(insertAt, 0, occPart.placed);
    keepInOrder.splice(insertAt, 0, null);
    writersInOrder.splice(insertAt, 0, new Int32Array(W * H).fill(AW.sourceProjection));
    spliceOffset++;
  }
  const occluderUnheldWarnings: string[] = [];
  if (beforeTake === null && occluderWithSlot.some((e) => e.declaration.part === undefined)) {
    const placedCanvases = placed.map(onRig);
    for (const entry of occluderWithSlot) {
      if (entry.declaration.part !== undefined) continue;
      const frontStart = entry.insertBeforeIdx + builtOccluderParts.filter((o) => o.insertBeforeIdx < entry.insertBeforeIdx || (o.insertBeforeIdx === entry.insertBeforeIdx && o.index < entry.index)).length;
      let unheldPx = 0;
      let firstP = -1;
      for (let p = 0; p < W * H; p++) {
        if (entry.copiedMask.data[p] !== 1) continue;
        let held = false;
        for (let j = frontStart; j < placedCanvases.length; j++) {
          if (placedCanvases[j].data[p * 4 + 3] >= CORE_ALPHA) {
            held = true;
            break;
          }
        }
        if (!held) {
          if (firstP < 0) firstP = p;
          unheldPx++;
        }
      }
      if (unheldPx > 0) {
        occluderUnheldWarnings.push(occluderUnheldWarning(entry.index, entry.declaration.image, entry.declaration.under, unheldPx, [firstP % W, Math.floor(firstP / W)], CORE_ALPHA));
      }
    }
  }
  const artFiles = new Map<string, string>(); for (const p of placed) { const k = foldName(`${p.record.name}.png`), prev = artFiles.get(k); if (prev !== undefined) refuseIfAny([{ code: 'DEPTH_SHEET_UNAMBIGUOUS', object: `${p.record.name}.png`, detail: `part "${prev}" ("${prev}.png") and part "${p.record.name}" ("${p.record.name}.png") collides with a part artwork filename; choose noncolliding part names before sheet emission` }]); artFiles.set(k, p.record.name); }
  for (const p of placed) if (p.record.depth !== undefined && artFiles.has(foldName(p.record.depth.image))) refuseIfAny([{ code: 'DEPTH_SHEET_UNAMBIGUOUS', object: p.record.depth.image, detail: `part "${p.record.name}" sheet "${p.record.depth.image}" and part "${artFiles.get(foldName(p.record.depth.image))}" ("${artFiles.get(foldName(p.record.depth.image))}.png") collides with a part artwork filename; choose noncolliding part names before sheet emission` }]);


  const regionSupport = new Map<string, Mask>();
  if (beforeTake !== null && counterfactual !== undefined) for (const [run, set] of [['full', input.full], ['head', input.head]] as const) {
    if (single && run === 'head') continue;
    const map = runMap(frame, run), dx = single ? frame.fullPad : 0, dy = single ? frame.fullPadTop : 0;
    for (const layer of set.layers) if (layer.regionSelection !== undefined) regionSupport.set(`${run}:${layer.name}`, warpSupport(layer.regionSelection, { sx: map.sx, sy: map.sx, tx: map.tx + dx * map.sx, ty: map.ty + dy * map.sx }, W, H, map.k < 1 ? 'bilinear' : 'bicubic'));
  }
  const preSeamWriters = input.stageMap === true ? new Map<number, Map<number, number>>() : undefined;
  seamOverride(placed, srcr, seamRule, seamRule === 'silhouette' ? silhouette : null, keepInOrder, input.turnMovingPair ?? null, (i, p) => {
    if (preSeamWriters !== undefined) {
      const changed = preSeamWriters.get(i) ?? new Map<number, number>();
      changed.set(p, writersInOrder[i][p]);
      preSeamWriters.set(i, changed);
    }
    writersInOrder[i][p] = AW.seamOverride;
  }, counterfactual === undefined ? undefined : beforeTake === null ? { record: counterfactual.seam } : { baseline: counterfactual.seam, support: regionSupport }, visibility);
  const stageMap: StageMap | undefined = input.stageMap !== true ? undefined : {
    schema: 'rig-parts-stage-map/1', rig_size: [W, H], automatic: AW, edits: [...editNames], parts: [],
  };
  placed.forEach((p, i) => {
    const map = stageMap === undefined ? undefined : {
      name: p.record.name, x: p.record.x, y: p.record.y, w: p.record.w, h: p.record.h,
      excluded_px: 0, runs: [] as Array<[number, number]>, pre_seam_writer_runs: [] as Array<[number, number]>,
    };
    p.record.provenance = pixelProvenance(p.image, p.record.x, p.record.y, W, writersInOrder[i], editNames, 0, valueBaselines.get(p.record.from) ?? null, map, preSeamWriters?.get(i));
    if (editContexts?.has(p)) editContexts.get(p)!.baseline = valueBaselines.get(p.record.from) ?? null;
    if (map !== undefined) stageMap!.parts.push(map);
    const depth = authoredDepths.get(p.record.name);
    if (depth !== undefined) p.record.provenance.depth = depth;
  });
  if (beforeTake !== null) {
    retainRegionNeighbours(placed, beforeTake.images, targets!);
    if (stageMap !== undefined) stageMap.parts = stageMap.parts.map(p => {
      if (targets!.has(p.name)) return p;
      const previous = beforeTake.stageMap!;
      const original = previous.parts.find(q => q.name === p.name)!;
      const remap = ([id, length]: [number, number]): [number, number] => {
        if (id <= 0) return [id, length];
        const edit = previous.edits[id - 1];
        let index = stageMap.edits.indexOf(edit);
        if (index < 0) { index = stageMap.edits.length; stageMap.edits.push(edit); }
        return [index + 1, length];
      };
      return { ...original, runs: original.runs.map(remap), pre_seam_writer_runs: original.pre_seam_writer_runs.map(remap) };
    });
  }
  const editedPartFrontColours = (input.editedParts?.length ?? 0) > 0
    ? replaceEditedParts(placed, input.editedParts!, new Set(input.plan.map(([name]) => name)), stageMap!, editContexts!, srcr, paintingOwner ?? rawPaintingOwnerForPlan(), ERROR_LIMIT, visibility)
    : [];
  if (visibility !== undefined) {
    for (const part of placed) {
      part.record.source_visibility = visibility.summarize(part.image);
      // Issue #1473: where each counted state lies, bound by the bytes build writes.
      const map = encodeSourceStateMap(visibility.states(part.image).codes, part.image.width, part.image.height);
      part.record.source_state_map = { image: sourceStateMapImage(part.record.name), sha256: map.sha256 };
      part.sourceStates = map.image;
    }
    // Issue #1474: each pair of overlapping parts, in draw order.
    const overlaps = visibility.overlaps(placed.map(({ record, image }) => ({ name: record.name, x: record.x, y: record.y, image })));
    placed.forEach((part, i) => { part.record.source_overlaps = overlaps[i]; });
  }
  if (editContexts !== undefined) for (const p of placed) {
    const samples = editContexts.get(p)?.depthClampedSamples;
    if (samples === undefined) continue;
    const previous = depthClamps.findIndex(row => row.part === p.record.name);
    if (previous >= 0) depthClamps.splice(previous, 1);
    if (samples > 0) depthClamps.push({ part: p.record.name, samples });
  }
  // Provenance is now numbers/labels only. No later raster/figure operation
  // reads report buffers; release all aliases before recomposite/error work.
  valueBaselines.clear();
  preSeamWriters?.clear();
  writersInOrder.length = 0;
  patchWriters.length = 0;
  for (const group of [built, pieces, cutSources, limbPieces]) for (const b of group) if (b !== null) b.writers = undefined;
  const can = recomposite(placed, W, H);
  // Issue #242: on a scene painting the figure is read off the full run, and every recomposite figure inside it.
  const fullRigAll = [...rig.entries()].filter(([k]) => k.startsWith('full:')).map(([k, r]) => ({ tag: k.slice('full:'.length), rig: r }));
  const inside = input.scene === true ? sceneFigure(fullRigAll.map((l) => l.rig), W, H) : null;
  const sceneRecord: SceneRecord | null = inside === null ? null : { figure_alpha_above: OPAQUE_ALPHA_ABOVE, figure_px: inside.reduce((a, b) => a + b, 0), figure_mask: FIGURE_MASK_FILE };
  const figureMask = inside === null ? undefined : measureFigureMask(inside, fullRigAll, srcr, placed, plan);
  const figures = measureRecomposite(can, srcr, placed, inside);
  const covered = coveredMask(placed, W, H);
  const err = errorMask(can, srcr, inside);
  const anyLayer = new Uint8Array(W * H);
  for (const r of rig.values()) for (let p = 0; p < W * H; p++) if (r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) anyLayer[p] = 1;
  const kinds = holeKinds(err, covered, anyLayer, W, H);
  const fullRig = fullTags.map((tag) => ({ tag, rig: rig.get(`full:${tag}`) as Raster }));
  const uncovered = uncoveredErrorLayers(
    fullRig,
    covered,
    err,
    figures.uncoveredErrorPx,
    plan,
    extend,
    layerFigures(full),
    (tag) => rig.get(`head:${tag}`) ?? null,
    frame.headBottom,
    bodyMinPx(frame),
  );
  // This observation belongs to the source painting. Reuse the mask already
  // read for ground coverage without changing the assembly silhouette.
  let opaqueSource = true;
  for (let p = 3; p < source.data.length; p += 4) if (source.data[p] !== 255) { opaqueSource = false; break; }
  const supportSilhouette = opaqueSource && visibleFigure === undefined ? silhouette ?? figureSilhouette(srcr, supportPainted) : null;
  const supportFigure = visibleFigure ?? (supportSilhouette === null ? undefined : newMask(W, H));
  if (supportFigure !== undefined && supportSilhouette !== null) for (let p = 0; p < supportPainted.length; p++) supportFigure.data[p] = supportSilhouette.data[p] & supportPainted[p];
  sourceCover.parts.sort((a, b) => sourcePlan.findIndex(([name]) => name === a.part) - sourcePlan.findIndex(([name]) => name === b.part));
  return {
    sourceCover,
    ...(softOcclusion.length === 0 ? {} : { softOcclusion }),
    ...(!single ? { cropClipped: cropClippedLines(plan, extend, (run, tag) => rig.get(`${run}:${tag}`) ?? null, frame) } : {}),
    ...(editedPartFrontColours.length === 0 ? {} : { editedPartFrontColours }),
    paintingInRig: srcr,
    ...(stageMap === undefined ? {} : { stageMap }),
    parts: {
      rig_size: [W, H],
      scale_rig_per_source: frame.S,
      ...(input.motion_seams === undefined ? {} : { motion_seams: input.motion_seams.map(({ part, neighbour }) => ({ part, neighbour })) }),
      parts: placed.map((p) => p.record),
      ...(cutCounts.length === 0 ? {} : { cut_ownership: cutCounts.map((c, i) => ({ edit: `cuts[${i}]`, from: c.from, into: c.into, moved_in_opaque_px: c.taken,
        retained_band_opaque_px: c.band, cleared_opaque_px: c.taken - c.band, under_filled_px: c.under ?? 0,
        under_filled_opaque_px: c.underOpaque ?? 0, net_cleared_opaque_px: c.taken - c.band - (c.underOpaque ?? 0) })) }),
      ghost_px: ghost,
      recomposite: recompositeRecord(figures),
      ...(sceneRecord === null ? {} : { scene: sceneRecord }),
      ...(occluderGrowRecords.length === 0 ? {} : { occluder_grow: occluderGrowRecords }),
      ...(occluderGuardRecords.length === 0 ? {} : { occluder_guard: occluderGuardRecords }),
      ...(padRecord === null ? {} : { single_run_pad: padRecord }),
    },
    images: placed,
    ...(projectRule === 'visible' ? { edgeResiduals: edgePairResiduals(placed.map(p => ({ name: p.record.name, x: p.record.x, y: p.record.y, image: p.image })), srcr, can, ERROR_LIMIT) } : {}),
    ...(registeredDepth.size === 0 ? {} : { depthReadings: ([['full', depthFullInput], ...(single ? [] : [['head', depthHeadInput]])] as Array<['full' | 'head', LayerSet]>).flatMap(([run, set]) => set.layers.flatMap(layer => layer.depthSheet === undefined ? [] : [{ from: `${run}:${layer.name}`, reading: layer.depthSheet.reading }])) }),
    ...(depthClamps.length === 0 ? {} : { depthClamps }),
    recomposite: can,
    errorMap: recompositeErrorMap(can, srcr, placed, inside),
    figure: inside === null ? null : figureImage(inside, W, H),
    ...(figureMask === undefined ? {} : { figureMask }),
    figures,
    cuts: cutCounts,
    cutMaterial: [...cutMaterial, ...lim.material],
    materialSources: [...materialSources, ...lim.sources],
    supportDomains,
    ...(supportFigure === undefined ? {} : { supportFigure }),
    limbs: lim.counts,
    uncovered,
    holeKinds: kinds,
    drift,
    ...(input.yieldRefused === true || yieldSelection !== null ? { yieldReadings: [...yields.values()].map(q => q.reading) } : {}),
    ...(occluderUnheldWarnings.length === 0 ? {} : { occluderUnheldWarnings }),
    hidden: [...hiddenUses].map(([layer, readBy]) => ({ layer, readBy })),
    seamRule,
    projectRule,
    groundShare,
    ...(edgeReading === null ? {} : { paintingEdges: edgeReading }),
    ...(headFacePrep.underfillPx > 0 ? { headFaceUnderfillPx: headFacePrep.underfillPx } : {}),
    excluded,
    islands: islandKept.counts,
    splits: islandKept.splits,
    capSplits: capAssigned.counts,
    edgeSplits,
    ...(cutFillMasks.length === 0 ? {} : { cutFillMasks }),
  };
}

export { edgeSplitLines };

// ---------------------------------------------------------------------------
// refused bodies: a part whose layer is not what the painting shows (issue #255)
// ---------------------------------------------------------------------------

/** A part whose `DRIFT_LIMIT` refusals hold a body, and which parts the draw order puts there. */
export interface DriftBodies {
  /** An explicit part list enabled the yield reading for this part. */
  scopedYield?: true;
  /** The part, and its `<run>:<tag>`. */
  part: string;
  from: string;
  /** The part's `refused_drift_px`, in a body or not. */
  refusedPx: number;
  /** Original refused front pixels cleared under the opt-in; absent when it is off. */
  yieldedPx?: number;
  /** The bar the bodies were held to (`bodyMinPx`, the uncovered line's). */
  minPx: number;
  /** The bodies, largest first (`bodiesOf`). */
  bodies: UncoveredBody[];
  /**
   * Over every pixel of the bodies, the part that holds it in the draw order
   * — the top-most at alpha >= `CORE_ALPHA`, as the seam pass reads a holder
   * (`seamCandidates`) — with its pixel count, most first, then by name.
   */
  holders: Array<{ part: string; px: number }>;
  /**
   * Over every pixel of the bodies, the top-most part drawn behind `part` at
   * alpha >= `CORE_ALPHA` whose colour is within `DRIFT_LIMIT` of the painting
   * (issue #351), with its pixel count, most first, then by name.
   */
  behind?: Array<{ part: string; px: number }>;
}

/**
 * A part's refused bodies that another part holds in the draw order (issue
 * #255) or that a part drawn behind it matches within `DRIFT_LIMIT` of the
 * painting (issue #351).
 *
 * ⚖️ Invariant: `refused` is the part's projection core pixels whose layer
 * colour is more than `DRIFT_LIMIT` off the painting (`projectSource`'s
 * `refusedMask`, cut to the part's region); its bodies are `bodiesOf(refused,
 * minPx)` — the pixels that survive a `BODY_KERNEL` opening, in 8-connected
 * components of at least `minPx` — the same reading of "a body" as an
 * uncovered layer's, and the stage passes the same bar (`bodyMinPx`).
 * `holderAt` is, per rig pixel, the index into `names` of the top-most part
 * at alpha >= `CORE_ALPHA` in draw order (-1: none), as the seam pass reads a
 * holder. `behindAt` (optional) is, per rig pixel, the index into `names` of
 * the top-most part drawn behind `part` at alpha >= `CORE_ALPHA` whose colour
 * is within `DRIFT_LIMIT` of the painting (-1: none). The result is non-null
 * also retained for a nonzero opt-in `yieldedPx`, including refusals smaller than the body bar; otherwise exactly when the bodies hold a pixel whose holder is another part or whose
 * `behindAt` names a part drawn behind `part` that matches the painting.
 */
export function driftBodies(part: string, from: string, refused: Mask, minPx: number, holderAt: Int32Array, names: readonly string[], behindAt?: Int32Array, yieldedPx?: number): DriftBodies | null {
  let refusedPx = 0;
  for (let p = 0; p < refused.data.length; p++) refusedPx += refused.data[p];
  if (refusedPx === 0) return null;
  const { bodies, pixels } = bodiesWithPixels(refused, minPx);
  if (bodies.length === 0 && (yieldedPx ?? 0) === 0) return null;
  const count = new Map<string, number>();
  const behindCount = new Map<string, number>();
  for (let p = 0; p < pixels.data.length; p++) {
    if (pixels.data[p] === 0) continue;
    if (holderAt[p] >= 0) {
      const n = names[holderAt[p]];
      count.set(n, (count.get(n) ?? 0) + 1);
    }
    if (behindAt !== undefined && behindAt[p] >= 0) {
      const b = names[behindAt[p]];
      if (b !== part) behindCount.set(b, (behindCount.get(b) ?? 0) + 1);
    }
  }
  const hasFront = [...count.keys()].some((n) => n !== part);
  if (!hasFront && behindCount.size === 0 && (yieldedPx ?? 0) === 0) return null;
  const holders = [...count.entries()].map(([q, px]) => ({ part: q, px })).sort((a, b) => b.px - a.px || (a.part < b.part ? -1 : a.part > b.part ? 1 : 0));
  const behind = [...behindCount.entries()].map(([q, px]) => ({ part: q, px })).sort((a, b) => b.px - a.px || (a.part < b.part ? -1 : a.part > b.part ? 1 : 0));
  return { part, from, refusedPx, minPx, bodies, holders, ...(behind.length > 0 ? { behind } : {}), ...(yieldedPx === undefined ? {} : { yieldedPx }) };
}

/**
 * One `drift` line under the `uncovered` lines: the part, its refused pixels,
 * their bodies, and the parts the plan's draw order puts on them —
 * `drift: "topwear" refuses 196 px of full:topwear (its colour more than 90
 * off the painting, max channel), in a body of 196 px at 16,12 14x14 (at
 * least 150 px past a 5x5 opening); by the plan's draw order "face" holds 196
 * px of it (the top-most part at alpha >= 250), "face" drawn in front of
 * "topwear"; informational: no gate reads this. Swapping the plan order of the
 * parts named here can clear it (when only the front one differs from the
 * painting) or move it to the other part (when both do): swap, rebuild and read
 * this line again; if it moves, removing it needs different input layers. At
 * rest, the seam pass repaints the holder's pixels that pass its rule from the
 * painting`.
 * When `behind` is non-empty (issue #351), names the part(s) drawn behind
 * `part` whose colour is within `DRIFT_LIMIT` of the painting.
 */
export function driftLine(d: DriftBodies): string {
  const total = d.bodies.reduce((a, b) => a + b.px, 0);
  const big = d.bodies[0];
  const held = d.bodies.length === 0 ? 'no body at this bar' : d.bodies.length > 1 ? `${d.bodies.length} bodies of ${total} px, the largest ${big.px} px at ${bodyBox(big)}` : `a body of ${big.px} px at ${bodyBox(big)}`;
  const others = d.holders.filter((h) => h.part !== d.part).map((h) => `"${h.part}"`);
  const frontClause = others.length > 0 ? `, ${others.join(', ')} drawn in front of "${d.part}"` : '';
  const behindClause =
    d.behind !== undefined && d.behind.length > 0
      ? `; the painting is within ${DRIFT_LIMIT} of ${d.behind.map((h) => `"${h.part}" (${h.px} px at alpha >= ${CORE_ALPHA}, drawn behind "${d.part}")`).join(', ')}`
      : '';
  return (
    `drift: "${d.part}" refuses ${d.refusedPx} px of ${d.from} (its colour more than ${DRIFT_LIMIT} off the painting, max channel), in ${held} (at least ${fmtPx(d.minPx)} px past a ${BODY_KERNEL}x${BODY_KERNEL} opening); ` +
    `by the plan's draw order ${d.holders.map((h) => `"${h.part}" holds ${h.px} px`).join(', ')} of it (the top-most part at alpha >= ${CORE_ALPHA})${frontClause}${behindClause}; ` +
    "informational: no gate reads this. Swapping the plan order of the parts named here can clear it (when only the front one differs from the painting) or move it to the other part (when both do): swap, rebuild and read this line again; if it moves, removing it needs different input layers. At rest, the seam pass repaints the holder's pixels that pass its rule from the painting" +
    (d.yieldedPx === undefined
      ? '; set assemble.yield_refused: true to yield original refused front pixels and their connected non-core rims only where the top-most opaque behind holder matches the painting, before considering a cut'
      : `; yielded ${d.yieldedPx} px to top-most opaque behind holders matching the painting (${d.scopedYield ? 'listed in assemble.yield_refused' : 'assemble.yield_refused: true'}; alpha only)`)
  );
}

/** A rig-pixel bar as the lines print it: a whole number as it is, otherwise to one decimal. */
function fmtPx(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

// ---------------------------------------------------------------------------
// uncovered bodies: a full-run layer the plan leaves out (issue #233)
// ---------------------------------------------------------------------------

/**
 * The kernel that separates a body from a seam: a full-run pixel no planned
 * part covers counts toward a body only where it survives an opening (erode,
 * then dilate) by this square. It is `CORE_KERNEL`, the stage's own measure of
 * "a few pixels wide": the two runs' silhouettes of one layer differ by a band
 * that narrow all along their outline (the full run is resampled up, the head
 * run down), and that band, joined end to end, is one long component that
 * holds no hair.
 */
export const BODY_KERNEL = CORE_KERNEL;

/**
 * The smallest uncovered body, in rig pixels: `PROPOSE_MIN_PX` full-run pixels
 * carried into the rig by the full run's map (each run pixel spans `k * k`
 * rig pixels, `k = fullK * rig_scale`). It is the bar below which the proposer
 * drops a whole tag as too small to be a part, so a body under it is one the
 * proposer would not have made a part of had it been a layer of its own.
 */
export function bodyMinPx(frame: Frame, minPx = PROPOSE_MIN_PX): number {
  return minPx * (frame.fullK * frame.S) ** 2;
}

/** One 8-connected body of a full-run layer that no planned part covers, rig pixels (y down, origin top-left). */
export interface UncoveredBody {
  px: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A full-run layer whose uncovered bodies the plan leaves out, and the rule that left them out. */
export interface UncoveredLayer {
  /** The full-run tag. */
  tag: string;
  /** Its bodies, largest first (then top row, then left column); each at least `bodyMinPx`. */
  bodies: UncoveredBody[];
  /** The rule that skipped it (`skippedBy`). */
  rule: string;
}

/**
 * The bodies of `mask`: its pixels that survive an opening by `BODY_KERNEL`,
 * as 8-connected components of at least `minPx` pixels, largest first, then by
 * the box's top row and left column.
 */
export function bodiesOf(mask: Mask, minPx: number): UncoveredBody[] {
  return bodiesWithPixels(mask, minPx).bodies;
}

/** `bodiesOf`, and the mask of every pixel that lies in one of the bodies it returns. */
export function bodiesWithPixels(mask: Mask, minPx: number): { bodies: UncoveredBody[]; pixels: Mask } {
  const opened = dilate(erode(mask, BODY_KERNEL), BODY_KERNEL);
  for (let p = 0; p < opened.data.length; p++) if (mask.data[p] === 0) opened.data[p] = 0;
  const cc = connectedComponents(opened, 8);
  const keep = cc.stats.map((s, l) => l > 0 && s.area > 0 && s.area >= minPx);
  const all = cc.stats.filter((_s, l) => keep[l]);
  all.sort((a, b) => b.area - a.area || a.top - b.top || a.left - b.left);
  const pixels = newMask(mask.width, mask.height);
  for (let p = 0; p < pixels.data.length; p++) if (keep[cc.labels[p]]) pixels.data[p] = 1;
  return { bodies: all.map((s) => ({ px: s.area, x: s.left, y: s.top, w: s.width, h: s.height })), pixels };
}

/** A body's box as the hole lines print one: `x,y wxh`. */
export function bodyBox(b: UncoveredBody): string {
  return `${b.x},${b.y} ${b.w}x${b.h}`;
}

/**
 * Which rule left the full-run layer `tag` out of the plan's coverage, in
 * words that name it. `headPart` is the head-run part's rig raster when the
 * plan takes `tag` from the head run; `why` is the proposer's reason for not
 * proposing an extend entry, when the caller is the proposer.
 *
 * ⚖️ Invariant: the legacy path has four cases, decided in this order — the
 * plan takes no part from `tag`; it takes one from the head run and no
 * `extend_below_crop` entry continues that part from the full run's `tag`;
 * an entry does, and the head-run part has no pixel of alpha above
 * `CROP_PROBE_ALPHA` on the probe row (`headBottom - CROP_PROBE_ROWS`), so
 * `belowCrop` seeds nothing; or it reaches the line and the body is not one
 * of the components `belowCrop` seeds. Explicit-edge entries instead name
 * their declared edges and alpha threshold; they do not use bottom seeding.
 */
export function skippedBy(tag: string, plan: readonly PlanEntry[], extend: readonly Extend[], headPart: Raster | null, headBottom: number, why: string | null): string {
  const entry = plan.find((e) => e[2] === tag);
  if (entry === undefined) return `the plan takes no part from "${tag}"`;
  const part = entry[0];
  const taken = `${part} takes the head run's "${tag}"`;
  if (!extend.some((e) => e.part === part && e.run === 'full' && e.tag === tag)) {
    return `${taken}, and no extend_below_crop entry continues it from the full run${why === null ? '' : ` (${why})`}`;
  }
  const explicit = extend.filter(e => e.part === part && e.run === 'full' && e.tag === tag && e.edges !== undefined);
  if (explicit.length > 0) {
    const edges = [...new Set(explicit.flatMap(e => e.edges ?? []))];
    return `${taken}; extend_below_crop edges [${edges.join(', ')}] copy full-run pixels at alpha >= 128 beyond the declared crop edges only; this body remains outside their coverage`;
  }
  const probe = headBottom - CROP_PROBE_ROWS;
  let reaches = false;
  if (headPart !== null && probe >= 0 && probe < headPart.height) {
    for (let x = 0; x < headPart.width && !reaches; x++) if (headPart.data[(probe * headPart.width + x) * 4 + 3] > CROP_PROBE_ALPHA) reaches = true;
  }
  if (!reaches) {
    return `${taken}; extend_below_crop continues a head-run part only from the columns where it reaches the head crop's bottom line (alpha above ${CROP_PROBE_ALPHA} on rig row ${probe}), and ${part} reaches it nowhere`;
  }
  return `${taken}; extend_below_crop continues only the full-run components that touch rig rows ${headBottom}..${headBottom + CROP_SEED_ROWS - 1} within ${CROP_SEED_COLUMNS} columns of where ${part} reaches the head crop's bottom line, and this body is not one of them`;
}

/**
 * The full-run layers holding a body no planned part covers. `covered` is 1
 * where some planned part has alpha above `COVERED_ALPHA` (the recomposite's
 * own "covered"); `fullRig` maps each full-run tag to its rig raster. A layer
 * is a candidate when no plan entry takes its tag from the full run and it
 * crosses no plausibility rule (a layer that does is noted by the proposer
 * and refused as a part by `layers`, so it is no continuation). Its body
 * pixels are its alpha-above-`COVERED_ALPHA` pixels where `covered` is 0;
 * `bodiesOf` keeps the bodies of at least `minPx`. Layers in the full run's
 * draw order.
 */
export function uncoveredLayers(
  fullRig: ReadonlyArray<{ tag: string; rig: Raster }>,
  covered: Uint8Array,
  plan: readonly PlanEntry[],
  extend: readonly Extend[],
  figures: readonly LayerFigures[],
  headRig: (tag: string) => Raster | null,
  headBottom: number,
  minPx: number,
  why: (tag: string) => string | null,
): UncoveredLayer[] {
  const out: UncoveredLayer[] = [];
  for (const { tag, rig } of fullRig) {
    if (plan.some((e) => e[1] === 'full' && e[2] === tag)) continue;
    const f = figures.find((x) => x.name === tag);
    if (f !== undefined && implausibleRules(f).length > 0) continue;
    const mask = newMask(rig.width, rig.height);
    let any = false;
    for (let p = 0; p < covered.length; p++) {
      if (covered[p] === 0 && rig.data[p * 4 + 3] > COVERED_ALPHA) {
        mask.data[p] = 1;
        any = true;
      }
    }
    if (!any) continue;
    const bodies = bodiesOf(mask, minPx);
    if (bodies.length === 0) continue;
    const entry = plan.find((e) => e[2] === tag);
    out.push({ tag, bodies, rule: skippedBy(tag, plan, extend, entry !== undefined && entry[1] === 'head' ? headRig(tag) : null, headBottom, why(tag)) });
  }
  return out;
}

/**
 * Where the plan's parts cover the rig before any pixel is projected: 1 where
 * some plan entry's layer, warped into the rig (`layerToRig`), has alpha above
 * `COVERED_ALPHA`, or where an `extend_below_crop` entry's `belowCrop`
 * selection copies such a pixel into its part. Projection never changes alpha,
 * so this is the stage's own coverage less what `growRim`'s ring, the fringe
 * push-back and the seam override add or clear along an outline — a pixel
 * wide, below any body (`BODY_KERNEL`).
 */
export function planCoverage(plan: readonly PlanEntry[], extend: readonly Extend[], rigOf: (run: Run, tag: string) => Raster, headBottom: number, box?: readonly number[]): Uint8Array {
  let covered: Uint8Array | null = null;
  const mark = (r: Raster, sel: Mask | null): void => {
    if (covered === null) covered = new Uint8Array(r.width * r.height);
    for (let p = 0; p < covered.length; p++) if (r.data[p * 4 + 3] > COVERED_ALPHA && (sel === null || sel.data[p] === 1)) covered[p] = 1;
  };
  for (const [name, run, tag] of plan) {
    const part = rigOf(run, tag);
    mark(part, null);
    for (const e of extend) {
      if (e.part !== name) continue;
      const extra = rigOf(e.run, e.tag);
      mark(extra, e.edges === undefined ? belowCrop(part, extra, headBottom) : beyondCrop(extra, box!, e.edges));
    }
  }
  return covered ?? new Uint8Array(0);
}

/** A full-run layer the recomposite's uncovered error lies on in a body (`uncoveredErrorLayers`). */
export interface UncoveredErrorLayer {
  /** The layer, its uncovered error bodies, and the rule that skipped it. */
  layer: UncoveredLayer;
  /** Every uncovered error pixel under the layer's alpha above `COVERED_ALPHA`, in a body or not … */
  errorPx: number;
  /** … of the recomposite's `uncoveredErrorPx`. */
  of: number;
}

/**
 * The full-run layers the plan does not take from the full run that the
 * recomposite's uncovered error lies on in a body.
 *
 * ⚖️ Invariant: exactly `uncoveredLayers` with "covered" widened to every
 * pixel that is covered or is not an error pixel — so a layer is listed when
 * its uncovered ERROR pixels hold a body of at least `minPx` (`bodiesOf`), the
 * proposer's bar for an uncovered layer applied to what the recomposite shows.
 * `covered` and `err` are the recomposite's own masks (`coveredMask`,
 * `errorMask`). Draw order of the full run.
 *
 * Not "a layer holding most of the uncovered error": on the public examples'
 * proposed plans the seam scatter along every outline outweighs a missing
 * lock (the pull request that added this has the figures), so a majority
 * test would stay silent exactly where the proposer's note fires.
 */
export function uncoveredErrorLayers(
  fullRig: ReadonlyArray<{ tag: string; rig: Raster }>,
  covered: Uint8Array,
  err: Uint8Array,
  of: number,
  plan: readonly PlanEntry[],
  extend: readonly Extend[],
  figures: readonly LayerFigures[],
  headRig: (tag: string) => Raster | null,
  headBottom: number,
  minPx: number,
): UncoveredErrorLayer[] {
  if (of === 0) return [];
  const quiet = new Uint8Array(covered.length);
  for (let p = 0; p < quiet.length; p++) quiet[p] = covered[p] === 1 || err[p] === 0 ? 1 : 0;
  return uncoveredLayers(fullRig, quiet, plan, extend, figures, headRig, headBottom, minPx, () => null).map((layer) => {
    const rig = (fullRig.find((l) => l.tag === layer.tag) as { rig: Raster }).rig;
    let n = 0;
    for (let p = 0; p < err.length; p++) if (quiet[p] === 0 && rig.data[p * 4 + 3] > COVERED_ALPHA) n++;
    return { layer, errorPx: n, of };
  });
}

/**
 * One `uncovered` line under the hole lines: the layer, its share of the
 * uncovered error, its bodies, and the rule that skipped it — `uncovered: 240
 * of the 240 uncovered error px lie on the full run's "back hair", in a body
 * of 240 px at 36,22 8x30; hair_back takes the head run's "back hair"; …`.
 */
export function uncoveredLine(d: UncoveredErrorLayer, scene: string | null = null): string {
  const u = d.layer;
  const total = u.bodies.reduce((a, b) => a + b.px, 0);
  const big = u.bodies[0];
  const held = u.bodies.length > 1 ? `${u.bodies.length} bodies of ${total} px, the largest ${big.px} px at ${bodyBox(big)}` : `a body of ${big.px} px at ${bodyBox(big)}`;
  return `${scene === null ? '' : `${scene}: `}uncovered: ${d.errorPx} of the ${d.of} uncovered error px lie on the full run's "${u.tag}", in ${held}; ${u.rule}`;
}

/**
 * The proposer's note for an uncovered layer: the layer, its pixel count and
 * largest body, the rule that skipped it, and the continuations — the plan is
 * not changed, because which one fits (the full run's resolution for the whole
 * part, or a second part behind it) is the author's to choose.
 */
export function uncoveredNote(u: UncoveredLayer, plan: readonly PlanEntry[], minPx: number): string {
  const total = u.bodies.reduce((a, b) => a + b.px, 0);
  const big = u.bodies[0];
  const held =
    u.bodies.length > 1 ? `${u.bodies.length} bodies of ${total} rig px, the largest ${big.px} px at ${bodyBox(big)},` : `a body of ${big.px} rig px at ${bodyBox(big)}`;
  const entry = plan.find((e) => e[2] === u.tag);
  const fix =
    entry === undefined
      ? `take it as a part: ["${aliasOf(u.tag)}", "full", "${u.tag}"]`
      : `take ${entry[0]} from the full run (["${entry[0]}", "full", "${u.tag}"]), or add the full-run layer as a second part drawn just behind ${entry[0]}`;
  return `${u.tag}: the full run's layer holds ${held} that no planned part covers (a body: at least ${fmt0(minPx)} rig px past a ${BODY_KERNEL}x${BODY_KERNEL} opening); ${u.rule} -> ${fix}`;
}

// ---------------------------------------------------------------------------
// --propose-plan
// ---------------------------------------------------------------------------

/**
 * The tags the reference proposes from the HEAD run. Its own set, kept
 * verbatim — it is not `src/tags.ts`'s head group: it adds the hair and the
 * neck, and it holds only the split forms of the eye, brow and ear tags, and
 * neither `eyewear` nor `nose`. So an unsplit `eyebrow`, or `eyewear`, is
 * proposed from the full run.
 */
export const PROPOSE_HEAD_TAGS: readonly string[] = [
  'back hair',
  'front hair',
  'face',
  'ears-r',
  'ears-l',
  'headwear',
  'earwear',
  'mouth',
  'neck',
  'eyewhite-r',
  'eyewhite-l',
  'irides-r',
  'irides-l',
  'eyelash-r',
  'eyelash-l',
  'eyebrow-r',
  'eyebrow-l',
];

/** #869: two-run full rows are body rows or head fallbacks, regardless of part spelling.
 * Within one band the run's depth order survives; the bands encode the proposer's roles.
 */
export function fullPlanBand(tag: string): number {
  if (tag === 'back hair') return 0;
  if (!PROPOSE_HEAD_TAGS.includes(tag)) return 1;
  if (tag === 'headwear' || tag === 'earwear') return 2;
  if (tag === 'face') return 3;
  if (tag === 'front hair') return 5;
  return 4;
}

/** #863: prefer suitable head layers; only unusable head candidates may fall back for these tags. */
const HEAD_FALLBACK_TAGS: readonly string[] = ['back hair', 'face', 'front hair'];

/** The part name the reference proposes for a tag; any other tag becomes its own name with spaces and hyphens as underscores. */
export const PROPOSE_ALIAS: Readonly<Record<string, string>> = {
  'back hair': 'hair_back',
  'front hair': 'hair_front',
  footwear: 'shoes',
  'irides-r': 'iris_r',
  'irides-l': 'iris_l',
  'eyelash-r': 'lash_r',
  'eyelash-l': 'lash_l',
  'eyebrow-r': 'brow_r',
  'eyebrow-l': 'brow_l',
  'ears-r': 'ear_r',
  'ears-l': 'ear_l',
  headwear: 'hairpin',
  earwear: 'earring',
};

/** An author-made layer's part is named by its label as the author wrote it (issue #256): the label is already a part name (`authorLabelOk`). */
function aliasOf(tag: string): string {
  const author = readAuthorTag(tag);
  if (author !== null) return author.label;
  return PROPOSE_ALIAS[tag] ?? tag.replaceAll(' ', '_').replaceAll('-', '_');
}

export interface PlanProposal {
  plan: PlanEntry[];
  extend_below_crop: Extend[];
  notes: string[];
}

/** Python's `%.0f`: round half to even on the binary value. */
function fmt0(v: number): string {
  const f = Math.floor(v);
  const d = v - f;
  const r = d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;
  return String(r);
}

/**
 * A default `assemble.plan` and `extend_below_crop` from the two runs, with
 * notes on every choice that was not the default.
 *
 * ⚖️ Invariant (`assemble_parts.py` `propose_plan`): a tag is proposable when
 * it is not `nose` and holds at least `PROPOSE_MIN_PX` run pixels of alpha
 * above 8 after ghost clean-up. Head tags (`PROPOSE_HEAD_TAGS`) come from the
 * head run, the rest from the full run. Order, back to front: `back hair`;
 * the body layers in the full run's draw order, with `neck` placed just before
 * the first of topwear, bottomwear or neckwear; then the remaining head layers
 * in the head run's draw order. Missing, below-floor or guard-refused head
 * `back hair`, `face` and `front hair` use a full-run candidate only if it
 * passes the same floor and plausibility guards (#863); back hair stays
 * behind the body, face before head details, front hair in front of the face.
 * A suitable head candidate is retained. Every fallback names the two rig
 * areas and the reason. A `headwear`/`earwear` the head run drops or
 * shrinks (its rig-pixel area below 0.8 of the full run's) is taken from the
 * full run instead, drawn after the body and before the face — noted. `front hair` and
 * `back hair` taken from the head run are extended below the crop from the
 * full run when the full run's layer reaches more than 8 rig pixels below the
 * crop line. A lone `handwear` layer is named `sleeves`.
 *
 * ⚖️ This port's, not the reference's: a layer that crosses a plausibility
 * rule (`implausibleRules` in `src/layers.ts` — mostly translucent, a pale
 * background-coloured haze, or out of proportion with the rest of its run's
 * figure) is neither proposed, nor taken as the head-run fallback, nor extended
 * below the crop, and a note names the layer, its three figures and every rule
 * it crossed with the bar. Those notes come last. [observed] No layer of a
 * public example crosses a rule.
 *
 * ⚖️ This port's too (issue #233): the proposer measures what its own plan
 * leaves uncovered before it prints it. Every plan entry's layer is warped
 * into the rig and every extend entry's `belowCrop` selection added
 * (`planCoverage`); a full-run layer no entry takes from the full run whose
 * uncovered pixels hold a body (`uncoveredLayers`, `bodyMinPx`) gets a note
 * after the reference's, naming the body, the rule that skipped it
 * (`skippedBy`) and the two continuations (`uncoveredNote`). The plan is not
 * changed. [observed] reference-sample's proposal is the reference's byte for
 * byte; demo's, reference-demo's and scarf's each gain one note, on the hair
 * their configs had already corrected by hand.
 *
 * ⚖️ This port's too (issue #256): an author-made layer (`author:<label>`,
 * `src/tags.ts`) is proposed from the run that holds it, at its place in that
 * run's draw order, as the part named by its label, under the same floor and
 * plausibility rules as any layer — its draw position is then the plan's,
 * where the author moves it. A note per such part says it has no tag and so
 * no role. One both runs hold is proposed once, from the full run, and a note
 * says how to take the head run's too. No public example holds one, so no
 * proposal of theirs moves.
 *
 * ⚖️ This port's too (issue #308): every tag a layer of either run holds that
 * no plan row or extend entry takes is named once, with why, run by run
 * (`unplannedNotes`), after the uncovered bodies and before the plausibility
 * drops. The plan is not changed. [observed] On the four public examples the
 * plan, the extend entries and every earlier note are byte for byte as
 * before; each gains one such note per tag left out (demo 6, scarf 9,
 * reference-demo 7, reference-sample 9).
 */
/** Source alpha intersection, not an art classifier. One opaque texel can carry a second contour. */
export interface HeadGarmentOverlap { part: string; layer: string; px: number; box: [number, number, number, number] }

/** #812: register full garments onto the declared crop; count only planned source pairs. */
export function headGarmentOverlaps(full: LayerSet, head: LayerSet, g: Geometry, plan: readonly PlanEntry[]): HeadGarmentOverlap[] {
  if (g.single === true) return [];
  const frame = checkGeometry(g, { full, head });
  const garments = plan.filter(([, run, tag]) => run === 'full' && ['topwear', 'neckwear', 'collar'].includes(tag));
  const out: HeadGarmentOverlap[] = [];
  for (const [part, run, tag] of plan) {
    if (run !== 'head') continue;
    const layer = head.layers.find(l => l.name === tag);
    if (layer === undefined) continue;
    const a = placeLayer(layer, g.resolution);
    for (const [, , name] of garments) {
      const garment = full.layers.find(l => l.name === name);
      if (garment === undefined) continue;
      const b = fullLayerToHead(placeLayer(garment, g.resolution), frame, g.resolution);
      let px = 0, left = g.resolution, top = g.resolution, right = 0, bottom = 0;
      for (let y = 0; y < g.resolution; y++) for (let x = 0; x < g.resolution; x++) {
        const k = (y * g.resolution + x) * 4 + 3;
        if (a.data[k] < CORE_ALPHA || b.data[k] < CORE_ALPHA) continue;
        px++; left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
      }
      if (px > 0) out.push({ part, layer: name, px, box: [left, top, right, bottom] });
    }
  }
  return out;
}

export const HEAD_GARMENT_WARNING = 'PLAN_HEAD_GARMENT_OVERLAP';

export function headGarmentWarning(w: HeadGarmentOverlap): string {
  return `WARN  ${HEAD_GARMENT_WARNING}: part "${w.part}" (head run) overlaps full-run layer "${w.layer}" — ${w.px} opaque crop px (alpha >= ${CORE_ALPHA}), box [${w.box.join(', ')}] (right/bottom exclusive, head-canvas px); take this part from the full run, then inspect the source and rebuild (AUTHORING: A neck that moves on its own)`;
}

export function proposePlan(full0: LayerSet, head0: LayerSet, g: Geometry, minPx = PROPOSE_MIN_PX): PlanProposal {
  const frame = checkGeometry(g, { full: full0, head: head0 });
  if (g.occluderDeclarations !== undefined && g.occluderDeclarations.length > 0) {
    refuseIfAny(occluderDrawCycleProblems(g.occluderDeclarations));
  }
  // Issue #366: one run's file, padded to the resolution square as the stage pads it.
  const fullPadded = g.single === true ? padSingleRun(full0, frame, g.resolution) : full0;
  // Issue #439: when seethrough.arm_split is declared, split the full run's overlapping handwear into handwear-r and handwear-l.
  const fullArmSplit = g.armSplit === undefined ? fullPadded : applyArmSplit(fullPadded, g.resolution, g.armSplit);
  // Issue #490: when generation.control.skeleton is present, split merged arm layers (or refuse when sleeve and drape share one colour).
  const mergedSplit = g.keySkeleton === undefined ? { set: fullArmSplit, notes: [] as string[] } : splitMergedArmRunsWithNotes(fullArmSplit, g.resolution, frame, g.sourceW, g.sourceH, g.keySkeleton);
  const full = mergedSplit.set;
  const fullLayers = runLayers(full, g.resolution);
  const fullFigures = layerFigures(full);
  // A hollow head face must not block a usable full-run candidate before selection (#863).
  // Preserve every other preparation refusal, and preserve this one when the full candidate fails.
  let headFaceRefusal: Problem | null = null;
  let headFacePrep = { head: g.single === true ? full : head0, underfillPx: 0, underfillNote: null as string | null };
  if (g.single !== true) {
    try {
      headFacePrep = prepareHeadFace(full, head0, frame, g.resolution, g.headFaceUnderfill === true, minPx);
    } catch (err) {
      const face = fullLayers.find(l => l.tag === 'face');
      const f = fullFigures.find(l => l.name === 'face');
      if (!(err instanceof PartsError) || err.problems.length !== 1 || err.problems[0].code !== 'SEETHROUGH_HEAD_RUN_HOLLOW' ||
          face === undefined || face.opaqueRunPx < minPx || f === undefined || implausibleRules(f).length > 0) throw err;
      headFaceRefusal = err.problems[0];
    }
  }
  const head = headFacePrep.head;
  const runs = { full: fullLayers, head: runLayers(head, g.resolution) };
  const find = (run: Run, tag: string): RunLayer | undefined => runs[run].find((l) => l.tag === tag);
  const figures: Record<Run, LayerFigures[]> = { full: fullFigures, head: layerFigures(head) };
  const dropNotes: string[] = [];
  const noted = new Set<string>();
  /** The plausibility rules `run:tag` crosses; the first time a consulted layer crosses any, a note says so. */
  const implausible = (run: Run, tag: string, what: string): boolean => {
    const f = figures[run].find((x) => x.name === tag);
    const rules = f === undefined ? [] : implausibleRules(f);
    if (f === undefined || rules.length === 0) return false;
    if (!noted.has(`${run}:${tag}`)) {
      noted.add(`${run}:${tag}`);
      dropNotes.push(`${tag}: ${run} run layer ${figuresPhrase(f)} -> ${what} by ${rules.map((r) => `${r} (${ruleSummary(r)})`).join(', ')}`);
    }
    return true;
  };
  const ok = (run: Run, tag: string): boolean => {
    const l = find(run, tag);
    const floor = ARM_MERGED_SPLIT_TAGS.some((p) => tag === `${p}-r` || tag === `${p}-l`) ? 1 : minPx;
    return tag !== 'nose' && !(run === 'head' && tag === 'face' && headFaceRefusal !== null) &&
      l !== undefined && l.opaqueRunPx >= floor && !implausible(run, tag, 'not proposed');
  };
  const body = runs.full.filter((l) => fullPlanBand(l.tag) === 1 && ok('full', l.tag)).map((l) => l.tag);
  // Issue #256: an author-made layer is proposed from the run that holds it, at its place in that run's draw order,
  // like any layer; one both runs hold is proposed once, from the full run when the full run's is proposed, and the note says so.
  const authorBoth = runs.head.filter((l) => readAuthorTag(l.tag) !== null && body.includes(l.tag)).map((l) => l.tag);
  const heads = runs.head.filter((l) => (PROPOSE_HEAD_TAGS.includes(l.tag) || (readAuthorTag(l.tag) !== null && !authorBoth.includes(l.tag))) && ok('head', l.tag)).map((l) => l.tag);
  const fallback = new Set(HEAD_FALLBACK_TAGS.filter(t => !ok('head', t) && ok('full', t)));
  // Full-run back hair stays behind the body; face precedes head details, front hair follows the face.
  if (fallback.has('back hair')) heads.unshift('back hair');
  if (fallback.has('face')) heads.unshift('face');
  if (fallback.has('front hair')) heads.push('front hair');
  const headRun = (t: string): Run => fallback.has(t) ? 'full' : 'head';
  const hw = body.filter((t) => t.startsWith('handwear'));
  const plan: PlanEntry[] = [];
  const drop = (t: string): void => {
    const i = heads.indexOf(t);
    if (i >= 0) heads.splice(i, 1);
  };
  if (heads.includes('back hair')) {
    plan.push([PROPOSE_ALIAS['back hair'], headRun('back hair'), 'back hair']);
    drop('back hair');
  }
  let neckDone = !heads.includes('neck');
  for (const t of body) {
    if (!neckDone && (t === 'topwear' || t === 'bottomwear' || t === 'neckwear')) {
      plan.push(['neck', 'head', 'neck']);
      drop('neck');
      neckDone = true;
    }
    plan.push([t.startsWith('handwear') && hw.length === 1 ? 'sleeves' : aliasOf(t), 'full', t]);
  }
  const notes: string[] = [...mergedSplit.notes, ...(headFacePrep.underfillNote === null ? [] : [headFacePrep.underfillNote])];
  const headArea = (frame.headK * frame.S) ** 2;
  const fullArea = (frame.fullK * frame.S) ** 2;
  for (const t of HEAD_FALLBACK_TAGS) {
    if (!fallback.has(t)) continue;
    const hl = find('head', t);
    const hp = (hl?.opaqueRunPx ?? 0) * headArea;
    const fp = (find('full', t)?.opaqueRunPx ?? 0) * fullArea;
    const f = figures.head.find(l => l.name === t);
    const reason = t === 'face' && headFaceRefusal !== null
      ? `${headFaceRefusal.code}: ${headFaceRefusal.detail}`
      : hl === undefined ? 'missing layer'
      : hl.opaqueRunPx < minPx ? `${hl.opaqueRunPx} run px below ${minPx} (PROPOSE_MIN_PX)`
      : (f === undefined ? [] : implausibleRules(f)).join(', ');
    const draw = t === 'back hair' ? 'behind the body and face' : t === 'face' ? 'before head details and front hair' : 'in front of the face';
    notes.push(`${t}: head run ${fmt0(hp)} rig px (${reason}); full run ${fmt0(fp)} rig px -> full-run layer, drawn ${draw}`);
  }
  // Keep the full run's order inside the accessory band, including mixed donors.
  for (const { tag: t } of runs.full.filter(l => fullPlanBand(l.tag) === 2)) {
    const hl = find('head', t);
    const fl = find('full', t);
    const hp = hl !== undefined ? hl.opaqueRunPx * headArea : 0;
    const fp = fl !== undefined ? fl.opaqueRunPx * fullArea : 0;
    if (ok('full', t) && hp < 0.8 * fp) {
      drop(t);
      plan.push([PROPOSE_ALIAS[t], 'full', t]);
      notes.push(`${t}: head run ${fmt0(hp)} rig px < 0.8 x full run ${fmt0(fp)} -> full-run layer, drawn behind the face`);
    }
  }
  for (const t of heads) plan.push([aliasOf(t), headRun(t), t]);
  for (const split of g.occluderSplitParts ?? []) {
    const row = plan.find(([, run, tag]) => run === split.run && tag === split.tag);
    if (row === undefined) {
      notes.push(`assemble.take occluder split "${split.part}" (${split.run}:${split.tag}) matched no proposed row`);
    } else if (row[0] !== split.part) {
      if (plan.some((r) => r !== row && r[0] === split.part)) {
        notes.push(`assemble.take occluder split "${split.part}" (${split.run}:${split.tag}): the name is already a proposed row, so the row stays "${row[0]}"`);
      } else {
        notes.push(`${split.tag}: proposed as "${split.part}", the part its occluder-split take declares`);
        row[0] = split.part;
      }
    }
  }
  const occluderTakenTags: Record<string, string> = { ...g.occluderTakenTags };
  for (const l of [...full0.layers, ...head0.layers]) {
    if (l.takenLayers !== undefined && l.takenLayers.length > 0) occluderTakenTags[l.name] = l.name;
  }
  notes.push(...orderPlanForOccluders(plan, g.occluderDeclarations, Object.keys(occluderTakenTags).length > 0 ? occluderTakenTags : undefined));
  for (const [part, run, tag] of plan) {
    if (readAuthorTag(tag) !== null) notes.push(`${tag}: ${AUTHOR_NO_ROLE}; proposed as "${part}" from the ${run} run, at its place in that run's draw order`);
  }
  for (const tag of authorBoth) {
    notes.push(`${tag}: the head run holds a layer of this name too, and the proposer drafts one part per author-made layer, from the full run; to take the head run's as well, add ["<a part name>", "head", "${tag}"] to the plan`);
  }
  const extend: Extend[] = [];
  /** A hair tag the proposer did not continue below the crop: how far its full-run layer reaches, rig px (null: no opaque row). */
  const reaches = new Map<string, number | null>();
  for (const t of ['front hair', 'back hair']) {
    const fl = find('full', t);
    if (fl === undefined || !plan.some((p) => p[1] === 'head' && p[2] === t)) continue;
    if (implausible('full', t, 'not extended below the crop')) continue;
    let last = -1;
    const n = g.resolution;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (fl.canvas.data[(y * n + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE) {
          last = y;
          break;
        }
      }
    }
    // The run row maps to the rig as the warp maps it: k * row, less the top pad in rig px.
    const reach = (last + 1) * frame.fullK * frame.S - frame.fullPadTop * frame.S;
    if (last >= 0 && reach > frame.headBottom + 8) extend.push({ part: PROPOSE_ALIAS[t], run: 'full', tag: t });
    else reaches.set(t, last < 0 ? null : reach);
  }
  // What the plan leaves uncovered (issue #233): a full-run layer whose body no planned part covers is named, never dropped in silence.
  const rigs = new Map<string, Raster>();
  const rigOf = (run: Run, tag: string): Raster => {
    const key = `${run}:${tag}`;
    let r = rigs.get(key);
    if (r === undefined) {
      r = layerToRig((find(run, tag) as RunLayer).canvas, frame, run);
      rigs.set(key, r);
    }
    return r;
  };
  // Explicit edges use the actual crop rectangle, never the legacy inset line.
  const box = cropBounds(frame);
  const edgeReaches = new Map<string, Record<CropEdge, number>>();
  for (const [name, run, tag] of plan) {
    if (run !== 'head' || !['front hair', 'back hair'].includes(tag) || find('full', tag) === undefined || noted.has(`full:${tag}`)) continue;
    const extra = rigOf('full', tag);
    const reach: Record<CropEdge, number> = { left: 0, right: 0, top: 0, bottom: 0 };
    for (let y = 0; y < extra.height; y++) for (let x = 0; x < extra.width; x++) {
      if (extra.data[(y * extra.width + x) * 4 + 3] < 128) continue;
      reach.left = Math.max(reach.left, box[0] - (x + 0.5));
      reach.right = Math.max(reach.right, x + 0.5 - box[2]);
      reach.top = Math.max(reach.top, box[1] - (y + 0.5));
      reach.bottom = Math.max(reach.bottom, y + 0.5 - box[3]);
    }
    edgeReaches.set(tag, reach);
    const edges = (['left', 'right', 'top'] as const).filter(edge => reach[edge] > 8);
    // Legacy bottom entries retain their inset line, seeding, rim and order.
    // Side/top continuation is additive; it never replaces that entry.
    if (edges.length > 0) extend.push({ part: name, run: 'full', tag, edges });
  }
  const covered = planCoverage(plan, extend, rigOf, frame.headBottom, box);
  const minBody = bodyMinPx(frame, minPx);
  const why = (tag: string): string => {
    const edge = edgeReaches.get(tag);
    if (edge !== undefined && (edge.left > 8 || edge.right > 8 || edge.top > 8)) return `the proposer continues ${tag} beyond each crop edge only when its full-run alpha >= 128 reaches more than 8 rig px beyond it; reaches ${Object.entries(edge).map(([name, px]) => `${name} ${px} rig px`).join(', ')}`;
    if (!reaches.has(tag)) return 'the proposer continues only front hair and back hair below the head crop';
    const r = reaches.get(tag);
    return `the proposer continues ${tag} only when its full-run layer reaches more than 8 rig px below the crop line, rig row ${frame.headBottom}; it reaches ${r === null || r === undefined ? 'no row' : `rig row ${fmt0(r)}`}`;
  };
  const left =
    covered.length === 0
      ? []
      : uncoveredLayers(
          runs.full.filter((l) => l.opaqueRunPx > 0).map((l) => ({ tag: l.tag, rig: rigOf('full', l.tag) })),
          covered,
          plan,
          extend,
          figures.full,
          (tag) => rigOf('head', tag),
          frame.headBottom,
          minBody,
          why,
        );
  const bodyNotes = left.map((u) => uncoveredNote(u, plan, minBody));
  const unplanned = unplannedNotes(runs, plan, extend, noted, figures, minPx, (run, tag) => (find(run, tag)?.opaqueRunPx ?? 0) * (run === 'head' ? headArea : fullArea), new Set(left.map((u) => u.tag)));
  // The reference's notes, then the uncovered bodies, then the layers in no row (issue #308), then the plausibility drops — a drop note is last, as it was.
  return { plan, extend_below_crop: extend, notes: [...notes, ...bodyNotes, ...unplanned, ...dropNotes, ...headGarmentOverlaps(full, head, g, plan).map(headGarmentWarning)] };
}

/**
 * `--propose-plan` over one run (issue #359): the run is held to
 * {@link checkSingleRun}, proposed as both runs (`proposePlan(full, full)`,
 * whose two maps are one when `g` is {@link singleRunHeadBox}'s), and every
 * row the proposer drafts from the head run is written from the full run —
 * there is no other. No row is dropped and none moves: the plan is the
 * proposer's, in its order. The first note says so, because the notes after
 * it still speak of a head run, meaning this same file.
 */
export function proposeSinglePlan(full: LayerSet, g: Geometry, minPx = PROPOSE_MIN_PX): PlanProposal {
  checkSingleRun(full, null, null);
  const p = proposePlan(full, full, { ...g, single: true }, minPx);
  const plan = p.plan.map(([name, , tag]): PlanEntry => [name, 'full', tag]);
  return {
    plan,
    extend_below_crop: p.extend_below_crop,
    // The proposer's note offering a head-run row for an author-made layer both runs hold is about two runs; with one it offers a row the stage refuses.
    notes: [`one run: no --head, so ${full.source} is read as both runs; every row is written from the full run, and "the head run" in a note below is this same file`, ...p.notes.filter((n) => !n.includes(': the head run holds a layer of this name too'))],
  };
}

/** What every `--propose-plan` note on a layer in no row says its pixel figures are. */
export const UNPLANNED_PX = 'px: run pixels of alpha above 8 after ghost clean-up';

/**
 * One note per tag that a layer of either run holds and no plan row or
 * extend entry takes (issue #308), in the full run's draw order and then the
 * head run's, saying for each run why: it holds no such layer; the proposer
 * takes the tag from the other run only (`PROPOSE_HEAD_TAGS`); its layer is
 * empty, its opaque count below the floor (`PROPOSE_MIN_PX`); it crosses a
 * plausibility rule (that layer's own note, which follows, names its figures);
 * or, for a full-run `headwear` or `earwear`, the head run's was not below 0.8
 * of it in rig px. A tag every holding run of which a plausibility note
 * already names gets no second note. `nose`, which the proposer never plans
 * (the reference's rule), gets a note of its own: the counts, and the row that
 * lets `propose` read the head's pitch, the only reading in this package made
 * off a part tagged `nose` (`headFrameNotes`, `src/propose.ts`). The plan is
 * not changed.
 */
function unplannedNotes(
  runs: Record<Run, RunLayer[]>,
  plan: readonly PlanEntry[],
  extend: readonly Extend[],
  noted: ReadonlySet<string>,
  figures: Record<Run, LayerFigures[]>,
  minPx: number,
  rigPx: (run: Run, tag: string) => number,
  bodies: ReadonlySet<string>,
): string[] {
  const inRow = new Set<string>([...plan.map((p) => p[2]), ...extend.map((e) => e.tag)]);
  const find = (run: Run, tag: string): RunLayer | undefined => runs[run].find((l) => l.tag === tag);
  const floor = minPx === PROPOSE_MIN_PX ? `the proposer's floor of ${minPx} (PROPOSE_MIN_PX, src/assemble.ts)` : `the floor of ${minPx} this proposal was given`;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const { tag } of [...runs.full, ...runs.head]) {
    if (seen.has(tag) || inRow.has(tag)) continue;
    seen.add(tag);
    const held = (['full', 'head'] as const).filter((r) => find(r, tag) !== undefined);
    const body = bodies.has(tag) ? "; the full run's layer holds a body no planned part covers, named in its note above" : '';
    if (tag === 'nose') {
      const counts = (['full', 'head'] as const).map((r) => `${r} run ${find(r, tag)?.opaqueRunPx ?? 'no layer'}${find(r, tag) === undefined ? '' : ' px'}`).join(', ');
      const best = (['head', 'full'] as const).reduce((a, b) => ((find(b, tag)?.opaqueRunPx ?? 0) > (find(a, tag)?.opaqueRunPx ?? 0) ? b : a));
      const most = find(best, tag)?.opaqueRunPx ?? 0;
      const after = plan.some((p) => p[2] === 'face') ? ` after the row that takes "face"` : '';
      const how =
        most === 0
          ? 'neither run\'s layer holds a pixel, so there is no nose part to add'
          : `propose reads the head's pitch (where the nose sits between the eye midpoint and the mouth) only off a part tagged nose, and without one prints "not read: no part tagged nose"; to have it read, add ["nose", "${best}", "nose"] to assemble.plan${after} (the ${best} run's layer holds the more of it) and run assemble and propose again`;
      out.push(`nose: in no plan row — the proposer never plans nose (the reference implementation's rule, which this port keeps); ${counts} (${UNPLANNED_PX}); ${how}${body}`);
      continue;
    }
    if (held.every((r) => noted.has(`${r}:${tag}`))) continue;
    const reason = (run: Run): string => {
      const l = find(run, tag);
      if (l === undefined) return `${run} run: no layer`;
      const px = `${run} run: ${l.opaqueRunPx} px`;
      const headTag = PROPOSE_HEAD_TAGS.includes(tag);
      const fallback = tag === 'headwear' || tag === 'earwear' || HEAD_FALLBACK_TAGS.includes(tag);
      if (run === 'full' && headTag && !fallback) return `${px}, but the proposer takes ${tag} from the head run only (PROPOSE_HEAD_TAGS, src/assemble.ts)`;
      if (run === 'head' && !headTag && readAuthorTag(tag) === null) return `${px}, but the proposer takes ${tag} from the full run only (it is not one of PROPOSE_HEAD_TAGS, src/assemble.ts)`;
      if (l.opaqueRunPx < minPx) return `${px}, empty: below ${floor}`;
      if (noted.has(`${run}:${tag}`)) {
        const f = figures[run].find((x) => x.name === tag) as LayerFigures;
        return `${px}, crosses ${implausibleRules(f).join(', ')} (named with its figures in the note below)`;
      }
      if (run === 'full' && HEAD_FALLBACK_TAGS.includes(tag)) return `${px}, but the proposer retains a suitable head-run layer; full-run fallback requires a missing, below-floor or guard-refused head layer`;
      if (run === 'full' && fallback) {
        return `${px}, but the proposer takes ${tag} from the full run only when the head run's is below 0.8 of it in rig px (head run ${fmt0(rigPx('head', tag))}, full run ${fmt0(rigPx('full', tag))})`;
      }
      throw new Error(`unplannedNotes: no rule left ${run}:${tag} out of the plan, yet no row takes it`);
    };
    out.push(`${tag}: in no plan row — ${(['full', 'head'] as const).map(reason).join('; ')} (${UNPLANNED_PX})${body}`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// what the stage reads from a config
// ---------------------------------------------------------------------------

/**
 * Select the assembly view before deriving geometry. A full-loader config may
 * omit seethrough, and an early config can precede the head-box declaration.
 * Keep those refusals here, where the run shape is known.
 */
export function stageFields(
  cfg: Omit<AssemblySource, 'key' | 'proposed_rig_scale'>,
  single: { w: number; h: number } | null = null,
): ReturnType<typeof projectedStageFields> {
  return projectedStageFields(projectAssemblyConfig(cfg).config, single);
}

export function projectedStageFields(
  cfg: AssemblyView,
  single: { w: number; h: number } | null = null,
): {
  resolution: number;
  headBox: [number, number, number, number];
  rigScale: number;
  plan: PlanEntry[];
  extend: Extend[];
  patches: Patch[];
  cuts: Cut[];
  motion_seams?: MotionSeamDeclaration[];
  scene?: boolean;
  limbs?: Record<string, AssemblyLimb>;
  bones?: BoneEntry[];
  single?: boolean;
  armSplit?: ArmSplit;
  keySkeleton?: ControlSkeleton;
  headFaceUnderfill?: boolean;
  /** `assemble.yield_refused`, default false; transfer of refused cores/rims, finishing nearby accepted projection RGB. */
  yieldRefused?: boolean | readonly string[];
  /** Report-only last-writer sidecar, default off. */
  stageMap?: boolean;
  /** Plan parts whose own samples survive source re-take beneath soft front cover. */
  keepUnderOccluders?: readonly string[];
  /** Original selected material must cover its enclosed holes beneath this source pair. */
  requireHiddenExtent?: readonly HiddenExtentDeclaration[];
  /** Base painting only; named final parts, explicit band and path bound (#848). */
  paintingExtension?: readonly PaintingExtension[];
  /** Painting-edge splits between plan parts before projection (#1231). */
  edgeSplits?: readonly EdgeSplit[];
  turnMovingPair?: (a: string, b: string) => boolean;
  turn?: TurnSpec;
  regions?: Record<string, RegionSpec>;
  meshes?: Record<string, MeshSpec>;
  motion?: AssemblyView['motion'];
  /** `assemble.ground` (issue #996); absent, `plain`. */
  ground?: Ground;
} {
  const problems: Problem[] = [];
  if (cfg.seethrough === undefined) {
    problems.push({ code: 'ASSEMBLE_FIELD_PRESENT', object: 'config.seethrough', detail: 'is absent; assemble reads seethrough.resolution and seethrough.head_box, which place the two runs on the painting' });
  } else if (single !== null) problems.push(...singleRunHeadBoxProblems(cfg.seethrough));
  else if (cfg.seethrough.head_box === undefined) {
    problems.push({ code: 'ASSEMBLE_FIELD_PRESENT', object: 'config.seethrough.head_box', detail: 'is absent; the head run cannot be placed on the painting without the box it was cropped from' });
  }
  refuseIfAny(problems);
  const st = cfg.seethrough!;
  const keySkeleton = cfg.keySkeleton;
  const turnMovingPair = turnMovingPartPair(cfg);
  return {
    resolution: st.resolution,
    headBox: single !== null ? singleRunHeadBox(single.w, single.h, st.resolution) : (st.head_box as [number, number, number, number]),
    ...(single !== null ? { single: true } : {}),
    ...(st.arm_split === undefined ? {} : { armSplit: st.arm_split }),
    ...(keySkeleton === undefined ? {} : { keySkeleton }),
    ...(cfg.assemble.head_face_underfill === undefined ? {} : { headFaceUnderfill: cfg.assemble.head_face_underfill }),
    ...(cfg.assemble.yield_refused === undefined ? {} : { yieldRefused: cfg.assemble.yield_refused }),
    ...(cfg.assemble.stage_map === undefined ? {} : { stageMap: cfg.assemble.stage_map }),
    ...(cfg.assemble.keep_under_occluders === undefined ? {} : { keepUnderOccluders: cfg.assemble.keep_under_occluders }),
    ...(cfg.assemble.require_hidden_extent === undefined ? {} : { requireHiddenExtent: cfg.assemble.require_hidden_extent }),
    ...(cfg.assemble.ground === undefined ? {} : { ground: cfg.assemble.ground }),
    ...(cfg.assemble.extend_painting === undefined ? {} : { paintingExtension: cfg.assemble.extend_painting }),
    ...(cfg.assemble.edge_splits === undefined ? {} : { edgeSplits: cfg.assemble.edge_splits }),
    ...(turnMovingPair === null ? {} : { turnMovingPair }),
    ...(cfg.turn === undefined ? {} : { turn: cfg.turn, regions: cfg.regions, meshes: cfg.meshes, motion: cfg.motion }),
    rigScale: cfg.assemble.rig_scale,
    plan: cfg.assemble.plan,
    extend: cfg.assemble.extend_below_crop ?? [],
    patches: cfg.assemble.patches ?? [],
    cuts: cfg.assemble.cuts ?? [],
    ...(cfg.motion_seams === undefined ? {} : { motion_seams: cfg.motion_seams }),
    ...(cfg.scene === undefined ? {} : { scene: cfg.scene }),
    ...(cfg.limbs === undefined ? {} : { limbs: cfg.limbs, bones: cfg.bones ?? [] }),
  };
}

/**
 * The three numbers `--propose-plan` reads, from a config that does not have a
 * plan yet. The config comes through `parseEarlyConfig` (`src/config.ts`), the
 * one partial entry point, which has already checked the fields with the full
 * loader's rules; what is left here is that this stage needs the head box,
 * which that loader leaves optional.
 */
function occluderTakenTagsOf(cfg: EarlyConfig): Readonly<Record<string, string>> | undefined {
  const take = cfg.assemble.take;
  if (take === undefined || take.length === 0) return undefined;
  const out: Record<string, string> = {};
  for (const item of take) {
    if ('tags' in item) {
      for (const tag of item.tags) out[tag] = tag;
    } else if ('occluder' in item) {
      out[item.part] = item.tag;
      out[item.tag] = item.tag;
    }
  }
  const rawPlan = (cfg.assemble as { plan?: unknown }).plan;
  if (Array.isArray(rawPlan)) {
    for (const row of rawPlan) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || typeof row[1] !== 'string' || typeof row[2] !== 'string') continue;
      const [part, run, tag] = row;
      const taken = take.some(
        (item) =>
          ('tags' in item && item.run === run && item.tags.includes(tag)) ||
          ('occluder' in item && item.run === run && item.tag === tag),
      );
      if (taken) out[part] = tag;
    }
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

export function proposeFields(
  cfg: EarlyConfig,
  single: { w: number; h: number } | null = null,
): { resolution: number; headBox: [number, number, number, number]; rigScale: number; single?: boolean; armSplit?: ArmSplit; keySkeleton?: ControlSkeleton; headFaceUnderfill?: boolean; occluderDeclarations?: readonly OccluderDeclaration[]; occluderTakenTags?: Readonly<Record<string, string>>; occluderSplitParts?: ReadonlyArray<{ run: Run; part: string; tag: string }> } {
  const armSplit = cfg.seethrough.arm_split === undefined ? {} : { armSplit: cfg.seethrough.arm_split };
  const keySkeleton = controlSkeletonOf(cfg);
  const skelField = keySkeleton === undefined ? {} : { keySkeleton };
  const underfillField = cfg.assemble.head_face_underfill === undefined ? {} : { headFaceUnderfill: cfg.assemble.head_face_underfill };
  const occludersField = cfg.assemble.occluders === undefined ? {} : { occluderDeclarations: cfg.assemble.occluders };
  const takenTags = occluderTakenTagsOf(cfg);
  const takenTagsField = takenTags === undefined ? {} : { occluderTakenTags: takenTags };
  const splitParts = (cfg.assemble.take ?? []).flatMap((item) => ('occluder' in item ? [{ run: item.run, part: item.part, tag: item.tag }] : []));
  const splitField = splitParts.length === 0 ? {} : { occluderSplitParts: splitParts };
  if (single !== null) {
    refuseIfAny(singleRunHeadBoxProblems(cfg.seethrough));
    return { resolution: cfg.seethrough.resolution, headBox: singleRunHeadBox(single.w, single.h, cfg.seethrough.resolution), rigScale: cfg.assemble.rig_scale, single: true, ...armSplit, ...skelField, ...underfillField, ...occludersField, ...takenTagsField, ...splitField };
  }
  if (cfg.seethrough.head_box === undefined) {
    refuseIfAny([{ code: 'ASSEMBLE_FIELD_PRESENT', object: 'config.seethrough.head_box', detail: 'is absent; the plan is proposed from both runs, and the head run cannot be placed on the painting without the box it was cropped from — run `propose --head-box` first' }]);
  }
  return { resolution: cfg.seethrough.resolution, headBox: cfg.seethrough.head_box as [number, number, number, number], rigScale: cfg.assemble.rig_scale, ...armSplit, ...skelField, ...underfillField, ...occludersField, ...takenTagsField, ...splitField };
}

/**
 * A single run's config (issue #359) sets no `seethrough.head_box`: the box
 * places a head run cut from the painting, and with no `--head` there is none,
 * so a box there would be a value nothing reads (`ASSEMBLE_SINGLE_RUN_HEAD_BOX`).
 */
function singleRunHeadBoxProblems(st: Pick<SeeThrough, 'head_box'>): Problem[] {
  if (st.head_box === undefined) return [];
  return [
    {
      code: 'ASSEMBLE_SINGLE_RUN_HEAD_BOX',
      object: 'config.seethrough.head_box',
      detail: `is [${st.head_box.join(', ')}], and with no --head there is no head run for it to place; no head_box is required with one run — remove it, or give the head run with --head`,
    },
  ];
}
