import { type AssemblyLimb, type AssemblyView } from './assembly-reading.ts';
import { type SourceCoverReading } from './sourcecover.ts';
import { type EditedPartFrontColourReading, type VerifiedEditedPart } from './editedparts.ts';
import { type HiddenExtentDeclaration } from './hiddenextent.ts';
import { type EdgeResidualReport } from './edgeresidual.ts';
import { type SupportDomain } from './coincide.ts';
import { type SeamRule } from './seamrule.ts';
import { type Ground, type ProjectRule } from './projectrule.ts';
import { type PaintingAllocationReading, type PaintingAllocationEvent, type PaintingEdgeSkips } from './paintingedges.ts';
import { type MaterialSource, type MaterialRow } from './cutmaterial.ts';
import { type PaintingExtension } from './paintingextension.ts';
import { type EdgeSplit, type EdgeSplitReading } from './edgesplit.ts';
import { type StageMap } from './provenance.ts';
import { type PartVisibility } from './partvisibility.ts';
import { type DepthConfig } from './depthsheets.ts';
import { type OccluderDeclaration } from './occluders.ts';
import {
  type ArmSplit,
  type BoneEntry,
  type ControlSkeleton,
  type Cut,
  type Extend,
  type MeshSpec,
  type Patch,
  type PlanEntry,
  type RegionSpec,
  type TurnSpec,
} from './config.ts';
import { CORE_ALPHA, type LayerSet } from './layers.ts';
import { type MotionSeamDeclaration } from './motionseams.ts';
import { type PartsFile } from './parts.ts';
import { type Mask, type Raster } from './raster/index.ts';
import {
  type OtherLimbs,
  type SetExclusion,
  type ExcludedCount,
  type IslandCount,
  type SplitCount,
} from './assemble-ownership.ts';
import { type PlacedPart } from './assemble-seam.ts';
import { type RecompositeFigures, type HoleKinds, type FigureMaskReading } from './assemble-recomposite.ts';
import { type DriftBodies, type UncoveredErrorLayer } from './assemble-bodies.ts';
import { type CutCount } from './assemble-cuts.ts';
import { type LimbCount } from './assemble-limbs.ts';
import { type HiddenArtUse } from './assemble-runs.ts';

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
