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

import { projectAssemblyConfig, type AssemblyLimb, type AssemblySource, type AssemblyView } from './assembly-reading.ts';
import { sourceCoverRun, type SourceCoverReading } from './sourcecover.ts';
import {
  replaceEditedParts,
  type EditedPartContext,
  type EditedPartFrontColourReading,
  type VerifiedEditedPart,
} from './editedparts.ts';
import { paintingReceivers, rawPaintingOwner, type PaintingOwner } from './paintingowner.ts';
import { hiddenExtentProblems, type HiddenExtentDeclaration, type HiddenExtentSource } from './hiddenextent.ts';
import { edgePairResiduals, type EdgeResidualReport } from './edgeresidual.ts';
import type { SupportDomain } from './coincide.ts';
import type { SeamRule } from './seamrule.ts';
import type { Ground, ProjectRule } from './projectrule.ts';
import { paintingEdges, type PaintingAllocationReading, type PaintingAllocationEvent, type PaintingEdgeSkips } from './paintingedges.ts';
import { edgeLength } from './length.ts';
import {
  materialSource,
  type MaterialSource,
  materialRows,
  polygonMaterialEdges,
  type MaterialRow,
  type MaterialEdge,
  type PlacedArt,
} from './cutmaterial.ts';
import { unionTakenSources } from './takesource.ts';
import { authoredUnitDepths, type AuthoredUnitDepth } from './authoredunit.ts';
import { paintingExtensionMasks, paintingExtensionProblems, type PaintingExtension } from './paintingextension.ts';
import { applyEdgeSplits, edgeSplitLines, edgeSplitProblems, type EdgeSplit, type EdgeSplitReading } from './edgesplit.ts';
import {
  AUTOMATIC_WRITERS as AW,
  compactValueBaseline,
  pixelProvenance,
  rgbaEqual,
  type ValueBaseline,
  type StageMap,
} from './provenance.ts';
import type { PartVisibility } from './partvisibility.ts';
import { encodeSourceStateMap, sourceStateMapImage } from './sourcestates.ts';
import { bindDepthRun, registerDepthRun, transportPartDepth, type DepthConfig, type RegisteredDepth } from './depthsheets.ts';
import {
  COPIED_ALPHA_ABOVE,
  OCCLUDER_EMPTY,
  occluderDrawCycleProblems,
  type OccluderDeclaration,
  occluderUnheldWarning,
  orderPlanForOccluders,
} from './occluders.ts';
import {
  type ArmSplit,
  type BoneEntry,
  type ControlSkeleton,
  controlSkeletonOf,
  type CropEdge,
  type Cut,
  type EarlyConfig,
  type Extend,
  type MeshSpec,
  type Patch,
  type PlanEntry,
  type RegionSpec,
  type Run,
  type SeeThrough,
  turnMovingPartPair,
  type TurnSpec,
} from './config.ts';
import { foldName, PartsError, type Problem, refuseIfAny } from './errors.ts';
import {
  CORE_ALPHA,
  figuresPhrase,
  implausibleRules,
  type LayerFigures,
  layerFigures,
  type LayerSet,
  NEAR_WHITE_MIN,
  OPAQUE_ALPHA_ABOVE,
  ruleSummary,
} from './layers.ts';
import type { MotionSeamDeclaration } from './motionseams.ts';
import {
  type CapRecord,
  type LimbRecord,
  FIGURE_MASK_FILE,
  type OccluderGrowRecord,
  type OccluderGuardRecord,
  PAINTING_RUN,
  type PartRecord,
  type PartsFile,
  type SceneRecord,
} from './parts.ts';
import { growMask } from './plate.ts';
import {
  assignCrossedLimbs,
  assignOverlappingHands,
  type BonePlace,
  bonePlaces,
  capBox,
  coveredRadius,
  type CutPlacement,
  featherWeight,
  halfWidthAbout,
  inDisc,
  jointLine,
  type JointLine,
  jointOffsets,
  limbPolyline,
  limbRun,
  luma601,
  nearestLimb,
  nearestOnLine,
  offLineFigure,
  pastJoint,
  placeCut,
  segmentOf,
} from './limbs.ts';
import { crop, dilate, erode, gaussianKernelSize, type Mask, newMask, newRaster, type Raster, resize } from './raster/index.ts';
import { warpSupport } from './raster/warp.ts';
import { pyRound } from './round.ts';
import { ARM_MERGED_SPLIT_TAGS, AUTHOR_NO_ROLE, readAuthorTag } from './tags.ts';
import { DRIFT_LIMIT, FEATHER_SIGMA, FRONT_ALPHA, PROPOSE_MIN_PX, ERROR_LIMIT, COVERED_ALPHA } from './assemble-pixels.ts';
import {
  type Geometry,
  SINGLE_RUN_FACE_TAGS,
  singleRunHeadBox,
  padSingleRun,
  singleRunPadRecord,
  type Frame,
  checkGeometry,
} from './assemble-geometry.ts';
import {
  type OtherLimbs,
  type SetExclusion,
  type ExcludedCount,
  type IslandCount,
  ISLAND_FLOOR_SHARE,
  keepJointIslands,
  type SplitCount,
  assignCapOwnership,
  type Built,
  type LimbPart,
  type CapFrom,
  CAP_FROM_LAYER,
  CAP_FROM_IMAGE,
  CAP_FROM_UPPER,
  CAP_FROM_LOWER,
  CAP_FROM_LOWER_KEPT,
  excludeCapPixel,
} from './assemble-ownership.ts';
import {
  placeLayer,
  type RunLayer,
  runLayers,
  applyArmSplit,
  armSplitPlan,
  splitMergedArmRunsWithNotes,
  splitMergedArmRuns,
  mergedArmSplitPlan,
  runMap,
  layerToRig,
  occluderCoreMask,
  layerToRigSplit,
  fullLayerToHead,
  prepareHeadFace,
  sourceInRig,
  visibilityCrop,
  PROPOSE_ALIAS,
  aliasOf,
} from './assemble-layers.ts';
import {
  type ProjectionStats,
  finishYieldedProjection,
  planRanks,
  frontOf,
  projectSource,
  cropBounds,
  mergeCropEntries,
  type MergeTrace,
  visibilityCounts,
} from './assemble-projection.ts';
import {
  sourceSupportFigure,
  figureSilhouette,
  paintedFigure,
  groundRingShare,
  type PlacedPart,
  type FringePushed,
  pushBackFringe,
  seamOverride,
} from './assemble-seam.ts';
import {
  type RecompositeFigures,
  recomposite,
  coveredMask,
  errorMask,
  measureRecomposite,
  sceneFigure,
  figureImage,
  recompositeErrorMap,
  type HoleKinds,
  holeKinds,
  type FigureMaskReading,
  measureFigureMask,
  recompositeRecord,
} from './assemble-recomposite.ts';
import {
  cropClippedLines,
  type DriftBodies,
  driftBodies,
  BODY_KERNEL,
  bodyMinPx,
  type UncoveredLayer,
  bodyBox,
  uncoveredLayers,
  planCoverage,
  type UncoveredErrorLayer,
  uncoveredErrorLayers,
} from './assemble-bodies.ts';

export {
  GHOST_MIN_AREA,
  GHOST_MIN_FRACTION,
  CORE_KERNEL,
  DRIFT_LIMIT,
  FEATHER_SIGMA,
  HEAD_WINDOW_INSET,
  HEAD_BOTTOM_INSET,
  CROP_PROBE_ROWS,
  CROP_SEED_ROWS,
  CROP_SEED_COLUMNS,
  CROP_PROBE_ALPHA,
  FRONT_ALPHA,
  SEAM_LIMIT,
  PROPOSE_MIN_PX,
  ERROR_LIMIT,
  WITHIN_LIMIT,
  COVERED_ALPHA,
  SILHOUETTE_BORDER,
  SILHOUETTE_LIMIT,
} from './assemble-pixels.ts';
export {
  type Geometry,
  HEAD_FACE_COVERAGE_FLOOR,
  SINGLE_RUN_FACE_TAGS,
  singleRunHeadBox,
  padSingleRun,
  singleRunPadRecord,
  checkGeometry,
} from './assemble-geometry.ts';
export {
  type OtherLimbs,
  type SetExclusion,
  type ExcludedCount,
  setExclusions,
  type IslandCount,
  setIslandSources,
  ISLAND_FLOOR_SHARE,
  type IslandReading,
  readIslands,
  OVERLAP_BAND_PX,
  OVERLAP_TOO_CLOSE_SHARE,
  type SplitCount,
  capOwnershipLines,
  splitLines,
  islandLines,
  excludedLines,
  type LimbPart,
} from './assemble-ownership.ts';
export {
  placeLayer,
  cleanGhosts,
  type RunLayer,
  runLayers,
  applyArmSplit,
  ARM_DRAPE_COLOR_DISTANCE,
  splitMergedArmRunsWithNotes,
  splitMergedArmRuns,
  mergedArmSplitPlan,
  runMap,
  layerToRig,
  occluderCoreMask,
  layerToRigSplit,
  fullLayerToHead,
  sourceInRig,
  PROPOSE_ALIAS,
} from './assemble-layers.ts';
export {
  type ProjectionStats,
  finishYieldedProjection,
  planRanks,
  frontOf,
  pixelOwners,
  projectSource,
  belowCrop,
  cropBounds,
  beyondCrop,
  growRim,
  mergeBelowCrop,
  type MergeTrace,
  type VisibilityCounts,
  visibilityCounts,
} from './assemble-projection.ts';
export {
  sourceSupportFigure,
  figureSilhouette,
  paintedFigure,
  groundRingShare,
  GROUND_RING_SHARE_LIMIT,
  groundWarning,
  type PlacedPart,
  type SeamCandidates,
  seamCandidates,
  type FringePushed,
  pushBackFringe,
  seamOverride,
} from './assemble-seam.ts';
export {
  type RecompositeFigures,
  HOLES_LISTED,
  type HoleBorder,
  type RecompositeHole,
  recomposite,
  coveredMask,
  errorMask,
  uncoveredHoles,
  holeBorders,
  measurePinholes,
  measureRecomposite,
  sceneFigure,
  figureImage,
  scenePhrase,
  MAP_UNCOVERED,
  MAP_MISMATCHED,
  recompositeErrorMap,
  figuresLine,
  PINHOLES_RULE,
  pinholeProblems,
  pinholesLine,
  holeBox,
  holeLines,
  type HoleKindSummary,
  type HoleKinds,
  holeKinds,
  holeKindsLine,
  type FigureRimLayer,
  type FigureMaskReading,
  measureFigureMask,
  recompositeRecord,
} from './assemble-recomposite.ts';
export {
  CROP_CLIPPED_LINE,
  cropClippedLines,
  type DriftBodies,
  driftBodies,
  driftLine,
  BODY_KERNEL,
  bodyMinPx,
  type UncoveredBody,
  type UncoveredLayer,
  bodiesOf,
  bodiesWithPixels,
  bodyBox,
  skippedBy,
  uncoveredLayers,
  planCoverage,
  type UncoveredErrorLayer,
  uncoveredErrorLayers,
  uncoveredLine,
} from './assemble-bodies.ts';

/** A painting pixel whose min channel is above this is "near-white" (the faithful rim and seam guard). Defined beside the layer reader, which applies the same test to a layer's colour (`layerFigures`). */
export { CORE_ALPHA, NEAR_WHITE_MIN };
export { DEFAULT_SEAM_RULE, SEAM_RULES, type SeamRule } from './seamrule.ts';

export { DEFAULT_GROUND, DEFAULT_PROJECT_RULE, GROUNDS, type Ground, PROJECT_RULES, type ProjectRule } from './projectrule.ts';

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

/** The figure mask's file name, beside the recomposite (issue #242): `recomposite_rig.png` -> `figure_rig.png`. */
export { FIGURE_MASK_FILE } from './parts.ts';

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

// ---------------------------------------------------------------------------
// limbs — a declared limb's parts cut at its joints (issue #349, src/limbs.ts)
// ---------------------------------------------------------------------------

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
