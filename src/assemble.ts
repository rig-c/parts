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
import { replaceEditedParts, type EditedPartContext } from './editedparts.ts';
import { paintingReceivers, rawPaintingOwner, type PaintingOwner } from './paintingowner.ts';
import { hiddenExtentProblems, type HiddenExtentDeclaration, type HiddenExtentSource } from './hiddenextent.ts';
import { edgePairResiduals } from './edgeresidual.ts';
import { type SupportDomain } from './coincide.ts';
import { type Ground } from './projectrule.ts';
import { paintingEdges, type PaintingAllocationReading } from './paintingedges.ts';
import { materialSource, type MaterialSource, materialRows, polygonMaterialEdges, type MaterialRow, type PlacedArt } from './cutmaterial.ts';
import { unionTakenSources } from './takesource.ts';
import { authoredUnitDepths, type AuthoredUnitDepth } from './authoredunit.ts';
import { paintingExtensionMasks, paintingExtensionProblems, type PaintingExtension } from './paintingextension.ts';
import { applyEdgeSplits, edgeSplitLines, edgeSplitProblems, type EdgeSplit } from './edgesplit.ts';
import { AUTOMATIC_WRITERS as AW, compactValueBaseline, pixelProvenance, rgbaEqual, type ValueBaseline, type StageMap } from './provenance.ts';
import { encodeSourceStateMap, sourceStateMapImage } from './sourcestates.ts';
import { bindDepthRun, registerDepthRun, transportPartDepth, type RegisteredDepth } from './depthsheets.ts';
import { COPIED_ALPHA_ABOVE, OCCLUDER_EMPTY, type OccluderDeclaration, occluderUnheldWarning } from './occluders.ts';
import {
  type ArmSplit,
  type BoneEntry,
  type ControlSkeleton,
  controlSkeletonOf,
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
import { CORE_ALPHA, layerFigures, type LayerSet, NEAR_WHITE_MIN, OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { type MotionSeamDeclaration } from './motionseams.ts';
import {
  type LimbRecord,
  FIGURE_MASK_FILE,
  type OccluderGrowRecord,
  type OccluderGuardRecord,
  PAINTING_RUN,
  type PartRecord,
  type SceneRecord,
} from './parts.ts';
import { growMask } from './plate.ts';
import { crop, dilate, gaussianKernelSize, type Mask, newMask, newRaster, type Raster, resize } from './raster/index.ts';
import { warpSupport } from './raster/warp.ts';
import { DRIFT_LIMIT, FEATHER_SIGMA, FRONT_ALPHA, PROPOSE_MIN_PX, ERROR_LIMIT, COVERED_ALPHA } from './assemble-pixels.ts';
import { singleRunHeadBox, padSingleRun, singleRunPadRecord, checkGeometry } from './assemble-geometry.ts';
import {
  type ExcludedCount,
  ISLAND_FLOOR_SHARE,
  keepJointIslands,
  assignCapOwnership,
  type Built,
  CAP_FROM_UPPER,
  excludeCapPixel,
} from './assemble-ownership.ts';
import {
  placeLayer,
  type RunLayer,
  runLayers,
  applyArmSplit,
  armSplitPlan,
  splitMergedArmRuns,
  mergedArmSplitPlan,
  runMap,
  layerToRig,
  occluderCoreMask,
  layerToRigSplit,
  prepareHeadFace,
  sourceInRig,
  visibilityCrop,
} from './assemble-layers.ts';
import {
  type ProjectionStats,
  finishYieldedProjection,
  planRanks,
  frontOf,
  projectSource,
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
  recomposite,
  coveredMask,
  errorMask,
  measureRecomposite,
  sceneFigure,
  figureImage,
  recompositeErrorMap,
  holeKinds,
  type FigureMaskReading,
  measureFigureMask,
  recompositeRecord,
} from './assemble-recomposite.ts';
import { cropClippedLines, type DriftBodies, driftBodies, bodyMinPx, uncoveredErrorLayers } from './assemble-bodies.ts';
import { type DrawSlot, drawOrder, pixelsInPolygon, type CutCount, underBox, cutFillMask, fillUnder, cutBand } from './assemble-cuts.ts';
import { limbOrder, limbBands, cutLimbs, boxOf } from './assemble-limbs.ts';
import {
  type AssembleInput,
  type DriftYieldReading,
  type SoftOcclusionReading,
  type AssembleResult,
  type PaintingEdgeReading,
} from './assemble-readings.ts';
import { hiddenArtByPart, checkPlanAgainstRuns, checkSingleRun, regionTakeTargets, retainRegionNeighbours } from './assemble-runs.ts';
export {
  type AssembleInput,
  type DriftYieldReading,
  type SoftOcclusionReading,
  softOcclusionLine,
  type AssembleResult,
  type PaintingEdgeReading,
} from './assemble-readings.ts';
export {
  type HiddenArtUse,
  hiddenArtByPart,
  hiddenLines,
  checkPlanAgainstRuns,
  checkSingleRun,
  regionTakeTargets,
  retainRegionNeighbours,
} from './assemble-runs.ts';
export {
  uncoveredNote,
  PROPOSE_HEAD_TAGS,
  fullPlanBand,
  type PlanProposal,
  type HeadGarmentOverlap,
  headGarmentOverlaps,
  HEAD_GARMENT_WARNING,
  headGarmentWarning,
  proposePlan,
  proposeSinglePlan,
  UNPLANNED_PX,
} from './assemble-plan.ts';

export {
  type PlanSlot,
  type DrawSlot,
  drawOrder,
  pixelsInPolygon,
  type CutCount,
  cutLines,
  underBox,
  cutFillMask,
  fillUnder,
  cutBand,
} from './assemble-cuts.ts';
export { type LimbCount, shortCapLint, limbLines, limbOrder, boxOf } from './assemble-limbs.ts';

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
