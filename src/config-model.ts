import type { EditedParts } from './editedparts.ts';
import type { HiddenExtentDeclaration } from './hiddenextent.ts';
import type { OccluderDeclaration } from './occluders.ts';
import type { SeamRule } from './seamrule.ts';
import type { Ground, ProjectRule } from './projectrule.ts';
import type { TakeDeclaration } from './takeregion.ts';
import type { PaintingExtension } from './paintingextension.ts';
import type { EdgeSplit } from './edgesplit.ts';
import type { BaseAnchor } from './baseanchor.ts';
import type { RigBoneInherit, RigSkinConstraintKey } from '@rig-c/core/rig';
import { edgeLength } from './length.ts';
import type { EditorReceipts } from './editreceipt.ts';
import type { KeypointName, SkeletonName } from './skeleton.ts';
import type { MeshInfluences } from './weights.ts';

export type Point = [number, number];

/** A rigid binding; the object form can keep an exclusive rider in authored order (#680). */
export type RegionSpec = string | { bone: string; gather?: false };

/** Read a declared region binding without changing the authored representation. */
export function regionBone(region: RegionSpec): string {
  return typeof region === 'string' ? region : region.bone;
}

export interface Lora {
  name: string;
  strength: number;
  strength_clip?: number;
}

export interface Sampler {
  steps: number;
  cfg: number;
  sampler: string;
  scheduler: string;
}

export interface Control {
  /**
   * A built-in skeleton's name, or the path of a pose file relative to the
   * config's directory (issue #198; {@link readControlPose} reads it). A
   * string that is not a built-in name is a path.
   */
  skeleton: SkeletonName | string;
  strength: number;
  end_percent: number;
  model?: string;
}

export interface Generation {
  checkpoint: string;
  loras: Lora[];
  trigger: string;
  identity: string;
  sampler: Sampler;
  costume: string;
  negative_extra: string;
  pose?: string;
  style: string;
  negative_pose: string;
  latent: [number, number];
  seed: number;
  control?: Control;
}

export type ArmSplitTag = 'handwear-r' | 'handwear-l';
export const ARM_SPLIT_TAGS: readonly ArmSplitTag[] = ['handwear-r', 'handwear-l'];

/**
 * Issue #439: an optional declaration on `config.seethrough` that separates
 * overlapping arms in the full run into `handwear-r` (smaller image x, the
 * character's right as they face the viewer) and `handwear-l` (larger image x,
 * the character's left) in the draw order `order` states, back to front.
 * Exactly one of `x` (an integer column on the full run's canvas) or `line`
 * (a polyline of at least two `[x, y]` integer points on the full run's
 * canvas) is given.
 */
export interface ArmSplit {
  x?: number;
  line?: Array<[number, number]>;
  order: ['handwear-r', 'handwear-l'] | ['handwear-l', 'handwear-r'];
}

export interface SeeThrough {
  /** Square crop `[x0, y0, x1, y1]` in source pixels for the second, head-only run. */
  head_box?: [number, number, number, number];
  /** Issue #439: arm separation when both arms overlap in the full run. */
  arm_split?: ArmSplit;
  resolution: number;
  steps?: number;
  seed?: number;
  offload?: boolean;
}

export type Run = 'full' | 'head';

/** One part: its name, which run it comes from, and the See-through tag it is. Order = draw order, back to front. */
export type PlanEntry = [string, Run, string];

export const CROP_EDGES = ['left', 'right', 'top', 'bottom'] as const;
export type CropEdge = typeof CROP_EDGES[number];

export interface Extend {
  part: string;
  run: Run;
  tag: string;
  /** Explicit crop edges; absent, retain the original below-crop component and rim rule. */
  edges?: CropEdge[];
}

/** Which pixels of a patch's box it takes: the painting's figure silhouette inside the box, or the whole box. */
export type PatchAlpha = 'silhouette' | 'box';
export const PATCH_ALPHAS: readonly PatchAlpha[] = ['silhouette', 'box'];

/** Where a patch is drawn: behind every part, in front of every part, or immediately behind a named plan part. */
export type PatchDraw = 'back' | 'front' | { before: string };

/**
 * An extra part cut from the PAINTING rather than from a See-through layer —
 * for a piece of the figure no layer holds (a hem the runs dropped). Its
 * `box` is `[x0, y0, x1, y1]` in RIG pixels, the space `parts.json` and the
 * recomposite are in, `x1`/`y1` exclusive. Its bone is `regions.<name>`, as
 * for every region part: a patch is always a region, never a mesh.
 */
export interface Patch {
  name: string;
  box: [number, number, number, number];
  alpha: PatchAlpha;
  draw: PatchDraw;
}

/**
 * A declared cut of a plan part (issue #170): the pixels of `from`'s layer
 * whose centre lies inside `polygon` leave `from` and make the part `into`,
 * a part like any other — its own `parts.json` record and PNG, a `meshes` or
 * `regions` entry, its own place in the draw order. `polygon` is `[[x, y],
 * …]`, at least three points, in non-negative integer RIG pixels (the space
 * of `parts.json` and the patches' boxes), even-odd, a pixel inside when its
 * centre `(x + 0.5, y + 0.5)` is. `draw` places `into` exactly as a patch's
 * `draw` places a patch. What the config alone cannot know — whether the
 * polygon lies inside the rig, takes any of the layer's art, or overlaps
 * another cut of the same part — the assemble stage refuses
 * (`ASSEMBLE_CUT_INSIDE`, `ASSEMBLE_CUT_PIXELS`, `ASSEMBLE_CUT_OVERLAP`), and,
 * for a `from` a limb takes (issue #564), whether the polygon takes a pixel a
 * segment of the limb holds (`ASSEMBLE_CUT_CROSSES_LIMB`).
 */
export interface CutUnderPlate {
  plate: string;
}

export type CutUnder = string | CutUnderPlate;

export interface Cut {
  from: string;
  into: string;
  polygon: Array<[number, number]>;
  draw: PatchDraw;
  /**
   * The band, in rig px, inside the cut's edge that the from part keeps as
   * well as the piece (`cutBand` in `src/assemble.ts`), so the piece's
   * resampled edge has art under it. Required, 0 allowed: 0 makes the two
   * abut, which `check`'s seam bar reads.
   */
  overlap: number;
  /**
   * Issue #193 / #1230, optional: a PNG, its path relative to the config's
   * directory, of what lies under the piece — in rig pixels over the polygon's
   * bounding box (`underBox` in `src/assemble.ts`) — or `{"plate": "<dir>"}`
   * naming a `comfy plate --mode occluder` output directory whose `plate.png`
   * is resampled to rig pixels and cropped to `underBox`. Where the cut
   * removed pixels from the base (the piece's pixels less the band), the base
   * takes this image's pixels; it is read nowhere else. Absent: the base keeps
   * only its band.
   */
  under?: CutUnder;
  /**
   * Issue #360 (item 11), optional, one value: `"colour"` — where the under
   * fills a removed pixel, the base takes the under's colour and keeps the
   * alpha the cut removed there, so the part's silhouette is the uncut
   * layer's and never grows. The under is `under`'s image or the part's
   * hidden-art layer (issue #359); a cut with neither is refused by the
   * assemble stage (`ASSEMBLE_UNDER_FILL_SOURCE`). Absent: the base takes the
   * under's colour and alpha, issue #193's rule.
   */
  under_fill?: 'colour';
}

export interface AlternateSetConfig {
  name: string;
  /** Opt-in base region offsets on explicitly selected local axes, with paired painting patches. */
  base_anchor?: BaseAnchor;
  /** Authored point on this painting, x right/y down; omitted means no focus. */
  focus?: Point;
  source?: string;
  full?: string;
  head?: string;
  parts?: string[];
  /** Per covered output part, the layer in its existing source run (issue #666). */
  layers?: Record<string, string>;
  hides?: string[];
  head_box?: [number, number, number, number];
  cuts?: Cut[];
  skeleton?: string;
  /** One or two skeleton keypoints paired with declared base-bone origins (issue #543). */
  anchor?: Partial<Record<KeypointName, string>>;
  drawn?: Record<string, number>;
  /** Explicit bone endpoints on this alternate painting, full source-crop pixels, x right/y down. */
  tips?: Record<string, Point>;
  /**
   * Issue #664: covered limb segment parts this set draws on their front slot
   * (`<part>_front`, declared by `config.limbs.<limb>.front`) instead of the
   * base slot, which the set hides. Absent, the set draws every covered part
   * in its base slot.
   */
  front?: string[];
}

export interface Assemble {
  /** Optional per-character seam rule; an explicit CLI flag wins. */
  seam?: SeamRule;
  /** Optional per-character projection rule (issue #953); an explicit CLI flag wins. */
  project?: ProjectRule;
  /** Optional per-character painting ground (issue #996); absent, `plain`. Read by `visible` only. */
  ground?: Ground;
  /** Whole-layer replacements (#866) or seeded, painting-matched region takes (#1000). */
  take?: TakeDeclaration[];
  /** Issue #946: receipts for images edited in an image editor; absent, no file is read and no byte moves. */
  editor_receipts?: EditorReceipts;
  /** Whole-file rig-space edits; config-relative directory, directory-relative files. */
  edited_parts?: EditedParts;
  /** Rig pixels per source pixel. */
  rig_scale: number;
  plan: PlanEntry[];
  extend_below_crop?: Extend[];
  /** Bounded base-painting samples assigned to named final output parts (#848). */
  extend_painting?: PaintingExtension[];
  /** Painting-edge splits between plan parts before projection (#1231). */
  edge_splits?: EdgeSplit[];
  patches?: Patch[];
  cuts?: Cut[];
  alternates?: AlternateSetConfig[];
  /** Issue #492: composite full:face under head:face on the head canvas to fill transparent holes inside the face silhouette. */
  head_face_underfill?: boolean;
  /** Opt-in: yield original drift-refused front cores and connected non-core rims to an opaque behind holder matching the painting. */
  yield_refused?: boolean | string[];
  /** Emit the report-only last-writer sidecar; absent or false is off. */
  stage_map?: boolean;
  /** Named plan parts retain their own pixels beneath a drawn-in-front soft occluder. */
  keep_under_occluders?: string[];
  /** Require original material in enclosed source holes beneath a named moving cover. */
  require_hidden_extent?: HiddenExtentDeclaration[];
  /** Issue #1230: declared RGBA occluders on the painting's grid and the plan parts they stand over. */
  occluders?: OccluderDeclaration[];
}

export interface SingleBone {
  name: string;
  parent: string;
  at: Point;
  tip?: Point;
  /**
   * What the bone takes from its parent's transform (issue #348): one of rig-c's
   * own mode names (`RIG_BONE_INHERIT`, rig-c's `RigBone.inherit`), passed to
   * rig.json as written. Absent, rig.json carries no `inherit` and the bone
   * takes the parent's whole transform (rig-c's default, `normal`). A spelling
   * outside rig-c's table is refused by name (`CONFIG_BONE_INHERIT`): the
   * runtime would fold the first letter, and this loader folds and maps nothing.
   */
  inherit?: RigBoneInherit;
}

export interface ChainBones {
  /** The links are named `<chain>0`, `<chain>1`, … in `points` order. */
  chain: string;
  parent: string;
  points: Point[];
  tip: Point;
  /** Expanded link name -> rig-c inherit mode (issue #369); absent links keep normal inheritance. */
  link_inherit?: Record<string, RigBoneInherit>;
}

export type BoneEntry = SingleBone | ChainBones;

/** A chain name, a bone name, or an explicit segment `[bone, from, to]`. */
export type Segment = string | [string, Point, Point];

/**
 * One mesh: exactly one of three modes (issue #84, issue #126). `r` and
 * `segments` mean the same in all three. Which mode is the author's choice on
 * every entry; nothing picks one, and `propose` still writes `grid`.
 *
 * - `grid`: the lattice (`src/mesh.ts`), as it has always been — every byte it
 *   writes is unchanged by the second mode existing.
 * - `contour`: the part's alpha outline through rig-c's tracer, with
 *   interior vertices placed where they are declared (`src/contour.ts`), and
 *   local deformation regions weighted to their own bones
 *   (`src/localweights.ts`).
 * - `auto`: the contour mesh at alpha 1 and above as the source, reduced and
 *   locally refined by rig-c's `reduceMesh` under the author's declared
 *   bounds (`src/automesh.ts`).
 */
export type MeshSpec = (LatticeMeshSpec | ContourMeshSpec | AutoMeshSpec | InfluenceMeshSpec | ExplicitMeshSpec) & { gather?: false; fixed_above?: FixedAbove };

/** Candidate bones for vertices at or above the cloth root, in rig pixels. */
export interface FixedAbove {
  row: number;
  bones: string[];
}

/**
 * One mesh in the influence mode (issue #378): rig-c's `segments` lattice over the part at `cell` px, every vertex
 * pulled by every chain link within `radius` px of it, falling to zero there (`shape`), the strongest `max` kept —
 * `buildSegmentsLattice` and `influenceShares` from `@rig-c/core/mesh`, promised for this call (rig-c/core#1450), so the
 * rule is core's and the mesh is written with explicit weights like every other mode (`src/rig.ts`). `segments`
 * names the links as in every mode; each entry is one of rig-c's `bones` entries, which `across: false` keeps apart.
 * `hold_tip: true` (issue #615, optional, written by `propose --cloth` from the recipe's `split.hold_tip`) smooths the
 * pulled shares by the lattice's held-fork passes, capped at `max`; absent, the shares are rig-c's as pulled.
 */
/** One island slot of a multi-island explicit mesh payload (issue #734). */
export interface ExplicitMeshIslandSpec {
  slot: string;
  bone?: string;
  before?: string;
  uvs: number[];
  triangles: number[];
  hull: number;
  weights: Array<Array<{ bone: string; x: number; y: number; weight: number }>>;
}

/** An accepted mesh transferred without regenerating topology or bone-local bind positions (issue #658, #734). */
export interface ExplicitMeshSpec {
  /** Direct bone names: the first is the default slot bone; all weighted and island slot bones must be declared here. No segment geometry is regenerated. */
  segments: Segment[];
  explicit: {
    /** SHA-256 over the unpadded part's decoded RGBA bytes. */
    image_sha256: string;
    /** SHA-256 of JSON.stringify([rig width, rig height, x, y, w, h]). */
    region_sha256: string;
    /** Normalized UVs over the ordinary PAD-padded rig image, as rig-c reads them (single-slot payload). */
    uvs?: number[];
    triangles?: number[];
    hull?: number;
    /** rig-c by-name weights, in bone-local Spine pixels, copied without rounding (single-slot payload). */
    weights?: Array<Array<{ bone: string; x: number; y: number; weight: number }>>;
    /** Per-island payloads when a part splits across <part> and <part>__island2..<part>__island<N> (issue #734). */
    islands?: ExplicitMeshIslandSpec[];
  };
}

/** Every vertex weight row of an explicit mesh, across either its single-slot payload or its `islands` (issue #734). */
export function explicitWeightRows(m: ExplicitMeshSpec): Array<Array<{ bone: string; x: number; y: number; weight: number }>> {
  if (m.explicit.islands !== undefined) return m.explicit.islands.flatMap((isl) => isl.weights);
  return m.explicit.weights ?? [];
}

/** Every slot bone an explicit mesh attaches to: `segments[0]` when single-slot, or each island's `bone ?? segments[0]` (issue #734). */
export function explicitSlotBones(m: ExplicitMeshSpec): string[] {
  const seg0 = typeof m.segments[0] === 'string' ? m.segments[0] : m.segments[0][0];
  if (m.explicit.islands === undefined) return [seg0];
  const out: string[] = [];
  for (const isl of m.explicit.islands) {
    const b = isl.bone ?? seg0;
    if (!out.includes(b)) out.push(b);
  }
  return out;
}

export interface InfluenceMeshSpec {
  influence: { cell: number; radius: number; across: boolean; max: number; shape: 'linear' | 'smooth'; hold_tip?: true };
  segments: Segment[];
}

/**
 * `meshes.<part>.rule` (issue #161): how a mesh's vertices are weighted. `"distance"` is `influences()`
 * (`src/weights.ts`), and what an absent field means; `"heat"` is bone heat over the part's silhouette
 * (`src/heat.ts`), in every mode. Nothing else is a rule.
 */
export type WeightRule = 'distance' | 'heat';

export const WEIGHT_RULES: readonly WeightRule[] = ['distance', 'heat'];

export interface LatticeMeshSpec {
  grid: number;
  r: number;
  segments: Segment[];
  /** The distance rule's exponent, `w = 1/(d + r)^exponent`, above 0 (issue #161); absent is 2, the rule as it always was. */
  exponent?: number;
  /** Absent: `"distance"`. */
  rule?: WeightRule;
  /** The cap and the floor's form (issue #284); absent is 4 and the cut at 0.03, the rule as it always was. */
  influences?: MeshInfluences;
  /**
   * The largest island, in art pixels, that may be left out of the lattice (issue #303) — the contour mode's
   * `contour.stray`, with the same meaning (`latticeStray`, `src/mesh.ts`); absent leaves none out.
   */
  stray?: number;
}

export interface ContourMeshSpec {
  contour: ContourSpec;
  r: number;
  segments: Segment[];
  /** The distance rule's exponent, `w = 1/(d + r)^exponent`, above 0 (issue #161); absent is 2, the rule as it always was. */
  exponent?: number;
  /** Absent: `"distance"`. */
  rule?: WeightRule;
  /** As the lattice's (issue #284). */
  influences?: MeshInfluences;
  /** Rows of vertices across the part along the chains named here (issue #188); absent places none. */
  ribs?: RibsSpec;
}

/**
 * `meshes.<part>.ribs` (issue #188): per chain the mesh's `segments` name, how
 * many ribs each link carries between its origin and its end (`stations`, a
 * whole number, 0 or more; required — a rib at each joint is always placed).
 * The contour and automatic modes only; a lattice's vertices are its grid's
 * corners, and a lattice mesh that declares ribs is refused.
 */
export type RibsSpec = Record<string, { stations: number }>;

/**
 * `meshes.<part>.contour`. Lengths and positions are RIG pixels, like every
 * other length in the config; the rig stage carries a position into the part
 * image by a translation only (the part's box less the pad), so a length means
 * the same number of pixels in both. Art is `ART_ALPHA`, the lattice's and
 * `check`'s; it is not a field.
 */
export interface ContourSpec {
  /** rig-c's Douglas–Peucker tolerance on the traced outline, px, 0 or more. */
  tolerance: number;
  /** rig-c's outward offset of the simplified outline, px, 0 or more. */
  margin: number;
  /** The background interior spacing, px, above 0. */
  spacing: number;
  /** The longest outline edge, px (issue #265): a longer simplified edge is cut into equal pieces; absent cuts nothing. */
  maxEdge?: number;
  /** The most vertices the mesh may have; absent is no budget. */
  budget?: number;
  /** The largest island, in art pixels, that may be left out of the mesh; absent leaves none out. */
  stray?: number;
  /**
   * Issue #326: `true` meshes every island past those `stray` leaves out and joins them into one outline by bridges
   * (`src/contour.ts`); absent, a second island refuses as it always has. There is no `false`.
   */
  bridges?: true;
  /** Local deformation regions; absent is none. */
  regions?: ContourRegionSpec[];
  /**
   * Issue #475: derives the `bust_r` and `bust_l` circle regions from three required landmarks (`apex_r`, `apex_l`,
   * `cleavage`) and two constants (`alpha`, `clearance`). Mutually exclusive with hand-written `bust_r` or `bust_l`
   * in `regions`.
   */
  bust?: ContourBustSpec;
}

/** Default solid-core ratio `α = r / (r + band)` fitted across the five calibrated example characters (issue #475). */
export const DEFAULT_BUST_ALPHA = 0.22;
/** Default cleavage clearance `ε` (rig px) fitted across the five calibrated example characters (issue #475). */
export const DEFAULT_BUST_CLEARANCE = 3.8;
/** Default interior refinement spacing (rig px) for derived `bust_r` and `bust_l` regions (issue #475). */
export const DEFAULT_BUST_SPACING = 14;
/** Default control bone names for derived `bust_r` and `bust_l` regions (issue #475). */
export const DEFAULT_BUST_BONE_R = 'boob_r';
export const DEFAULT_BUST_BONE_L = 'boob_l';

/**
 * Landmark shorthand for the `bust_r` and `bust_l` contour regions (issue #475):
 * `R_s = round(|apex_s - cleavage| - clearance)`, `r_s = round(alpha * R_s)`, `band_s = R_s - r_s`.
 */
export interface ContourBustSpec {
  apex_r: Point;
  apex_l: Point;
  cleavage: Point;
  /** Core-to-outer radius ratio `r / (r + band)` in `(0, 1)`; absent is {@link DEFAULT_BUST_ALPHA} (`0.22`). */
  alpha?: number;
  /** Cleavage clearance `ε` in rig px (`> 0`, with `R_r + R_l < D`); absent is {@link DEFAULT_BUST_CLEARANCE} (`3.8`). */
  clearance?: number;
  /** Control bone for `bust_r`; absent is {@link DEFAULT_BUST_BONE_R} (`"boob_r"`). */
  bone_r?: string;
  /** Control bone for `bust_l`; absent is {@link DEFAULT_BUST_BONE_L} (`"boob_l"`). */
  bone_l?: string;
  /** Region refinement spacing in rig px (`> 0`); absent is {@link DEFAULT_BUST_SPACING} (`14`). */
  spacing?: number;
}

/**
 * Derive the `[bust_r, bust_l]` circle contour regions from {@link ContourBustSpec} (issue #475).
 * Read by both `propose` and `rig` through {@link contourRegionsOf}.
 */
export function deriveBustRegions(bust: ContourBustSpec): [ContourRegionSpec, ContourRegionSpec] {
  const alpha = bust.alpha ?? DEFAULT_BUST_ALPHA;
  const clearance = bust.clearance ?? DEFAULT_BUST_CLEARANCE;
  const spacing = bust.spacing ?? DEFAULT_BUST_SPACING;
  const boneR = bust.bone_r ?? DEFAULT_BUST_BONE_R;
  const boneL = bust.bone_l ?? DEFAULT_BUST_BONE_L;
  const [rx, ry] = bust.apex_r;
  const [lx, ly] = bust.apex_l;
  const [kx, ky] = bust.cleavage;
  const dR = edgeLength(kx - rx, ky - ry);
  const dL = edgeLength(kx - lx, ky - ly);
  const RR = Math.round(dR - clearance);
  const RL = Math.round(dL - clearance);
  const rR = Math.round(alpha * RR);
  const rL = Math.round(alpha * RL);
  return [
    { name: 'bust_r', shape: 'circle', cx: rx, cy: ry, r: rR, spacing, band: RR - rR, bone: boneR },
    { name: 'bust_l', shape: 'circle', cx: lx, cy: ly, r: rL, spacing, band: RL - rL, bone: boneL },
  ];
}

/**
 * Every contour region on `spec`: its hand-given `regions` (in declared order) followed by `deriveBustRegions(spec.bust)`
 * when `spec.bust` is declared (issue #475). When `spec.bust` is absent, returns `spec.regions ?? []`.
 */
export function contourRegionsOf(spec: ContourSpec): ContourRegionSpec[] {
  if (spec.bust === undefined) return spec.regions ?? [];
  return [...(spec.regions ?? []), ...deriveBustRegions(spec.bust)];
}

/**
 * A local deformation region: a shape in rig px, a control bone, the spacing
 * the mesh is refined at inside it and its band, and the band the bone's
 * weight falls across. `falloff: 'linear'` keeps the nominal linear share
 * throughout the band. By default contour weighting eases its outer half.
 * Every coordinate and length is a multiple of 1/256 px: the nominal share's
 * 0 and 1 are decided exactly on that grid.
 */
export type ContourRegionSpec =
  | { name: string; shape: 'circle'; cx: number; cy: number; r: number; spacing: number; band: number; bone: string; cover?: string; falloff?: 'linear' }
  | { name: string; shape: 'polygon'; points: Point[]; spacing: number; band: number; bone: string; cover?: string; falloff?: 'linear' };

/**
 * One mesh in the automatic mode (issue #126, item 2): the contour mesh over
 * the part at alpha 1 and above is the source, and rig-c's `reduceMesh`
 * (`@rig-c/core/mesh`, 2.28.x) refines it inside the declared regions and
 * removes what the declared bounds allow (`src/automesh.ts`); the result is
 * kept only when its motion passes `motion` (`src/automotion.ts`). Every quality
 * input is a number the author wrote, named as rig-c's contract
 * (docs/MESH_REDUCTION.md) names it; none has a default inside this package
 * but the two the agreement fixed for parts's policy — `protect.hull` is false
 * when absent (P20) — and the lists of `protect`, which are empty when absent,
 * as an absent `regions` is "none" everywhere in this config.
 */
export interface AutoMeshSpec {
  auto: AutoSpec;
  r: number;
  segments: Segment[];
  /** The distance rule's exponent, `w = 1/(d + r)^exponent`, above 0 (issue #161); absent is 2, the rule as it always was. */
  exponent?: number;
  /** Absent: `"distance"`. */
  rule?: WeightRule;
  /** As the contour mode's (issue #188): rows across the source along the chains named, kept by the reduction; absent places none. */
  ribs?: RibsSpec;
}

export interface AutoSpec {
  /** The source mesh: the contour mode's own parameters, px. */
  source: { tolerance: number; margin: number; spacing: number; stray?: number };
  /** What the source must already satisfy (correction 3). */
  sourceBounds: ArtFitBoundsSpec;
  /** What the result must satisfy. */
  targets: { artFit: ArtFitBoundsSpec; maxBoundaryDeviation: number; minAngle?: number };
  protect?: {
    hull?: boolean;
    vertices?: number[];
    edges?: Array<[number, number]>;
    regionBoundaries?: string[];
    weightJump?: number | null;
    influences?: string[];
  };
  influences: { maxInfluences: number; minWeight: number };
  budget: { maxCandidates: number };
  minArtSamples: number;
  regions?: AutoRegionSpec[];
  /**
   * The motion gate's bounds (issue #126, item 3; `src/automotion.ts`). The
   * loader requires it on every auto mesh (`CONFIG_FIELD_PRESENT`): the mode is
   * accepted into a build only when its motion is measured and passes. It is
   * optional in the type only because `buildRig`, which measures geometry
   * alone, does not read it; the rig stage refuses a spec without it by the
   * same code.
   */
  motion?: AutoMotionSpec;
  /**
   * Stage B of rigc#1271 (rig-c 2.25.0–2.27.0), each opt-in and each the
   * author's: absent, the field is not sent to `reduceMesh` and the call is the
   * one it was before the field existed. `boundaryRuns.maxVertices` (a whole
   * number, 2 or more; no default) lets each removal pass replace a run of 2 to
   * that many consecutive source-hull vertices with one chord, as one step held
   * to every declared row; `retriangulate: 'delaunay'` re-triangulates the kept
   * vertices by Delaunay flips once the reduction ends, taken whole only when
   * every declared row still passes; `removalOrder: 'deformation-load'` tries the
   * single removals in ascending predicted load instead of ascending source
   * index. What each promises and does not is rig-c's (docs/MESH_REDUCTION.md
   * §8, the three *Stage B* subsections).
   */
  boundaryRuns?: { maxVertices: number };
  retriangulate?: 'delaunay';
  removalOrder?: 'deformation-load';
  /**
   * The declared stimulus of a part no idle key deforms (issue #196): each
   * link of the named chain rotated by +`degrees` and by −`degrees` about its
   * joint, poses the motion gate measures against beside the idle's
   * (`src/automotion.ts`). A list for a part bound to several chains. Absent:
   * none, and the stage is byte for byte the one it was before the field
   * existed — nothing here derives a motion.
   */
  stimulus?: StimulusSpec | StimulusSpec[];
}

/** `meshes.<part>.auto.stimulus` (issue #196): a chain this mesh's segments name, and the bend, degrees above 0. */
export interface StimulusSpec {
  chain: string;
  degrees: number;
}

/**
 * `meshes.<part>.auto.motion` — what rig-c's `compareMeshesInMotion`
 * holds the reduced mesh to against its unreduced source on the idle:
 * `maxLocalDeformation` in rig px (the rig's world units: its bones carry no
 * scale), required; `maxStretch` / `minStretch` (ratios) gate only when
 * written — absent, the rows are reported and not gated, the contract's own
 * rule; `deformMayFold` lets the part's folds be listed instead of refused,
 * false when absent — the one non-numeric default, echoed in the row.
 * `gradation` (px per px, 0 or more, or null) is the author's G for rig-c's
 * `MQ_ALLOCATION_CONTRAST` (docs/MESH_REDUCTION.md §8, *G — what it derives
 * from*): how fast the mesh may coarsen away from something that needs
 * density — at d px from a need of size h, edges up to h + G · d, the form of
 * a region's `grade`. Nothing a rig declares fixes it (rigc#1291), so it is
 * never derived: left out (or null) it is sent as null, and the row reads
 * `not-measurable` naming it while `MQ_DEFORM_LOAD` is measured.
 */
export interface AutoMotionSpec {
  maxLocalDeformation: number;
  maxStretch?: number;
  minStretch?: number;
  deformMayFold?: boolean;
  gradation?: number | null;
  /**
   * How the acceptance loop (`src/autoreplay.ts`) chooses a replayed step when
   * the full result fails the gate (issue #148). Absent: the bisection, and the
   * stage is byte for byte the one it was before the field existed.
   * `{ policy: 'multi-interval', maxProbes }` probes up to `maxProbes` distinct
   * removal steps (a whole number, 1 or more; the author's, never derived) in
   * a fixed order and keeps the fewest-vertex candidate among those that
   * passed — the best among tested candidates, never the last, the minimal
   * or a complete walk.
   */
  selection?: AutoSelectionSpec;
  /**
   * The skinning residual as a per-step veto (issue #126, rig-c 2.31.0's
   * `targets.skinning`, rigc#1295; `src/autoenvelope.ts`). Absent: nothing is
   * sent and the stage is byte for byte the one it was before the field
   * existed. `{ maxResidual }` (drawing px, 0 or more; the author's, never
   * derived) asks rig-c to refuse every removal, boundary run and post-pass
   * whose `MQ_SKINNING_RESIDUAL` against the original source exceeds it, under
   * the envelope derived from the declared idle. The residual is a pose-free
   * bound, not the motion verdict: the motion comparison still runs and still
   * decides.
   */
  residual?: AutoResidualSpec;
}

/** `meshes.<part>.auto.motion.residual` (issue #126, rigc#1295): the author's bound on the skinning residual, drawing px. */
export interface AutoResidualSpec {
  maxResidual: number;
}

/** `meshes.<part>.auto.motion.selection` (issue #148): the one policy besides the bisection, and its probe budget. */
export interface AutoSelectionSpec {
  policy: 'multi-interval';
  maxProbes: number;
}

/**
 * An art-fit bound set. `maxOvershoot` and `maxUndercut` are a number (px) or
 * `null`, "declared absent": rig-c measures the residual, reports its row
 * `undeclared` and gates nothing on it. Left out, either is refused by name —
 * absence is never read as "not bounded". `minCoverage` is always a number.
 */
export interface ArtFitBoundsSpec {
  minCoverage: number;
  maxOvershoot: number | null;
  maxUndercut: number | null;
}

/**
 * A region of the automatic mode, in one of two forms (issue #155).
 *
 * - **Weight and density** ({@link AutoWeightRegionSpec}): a shape and a
 *   control bone as a contour region has them, the bone's linear weight
 *   `band` (`src/localweights.ts`), and the density rig-c holds the
 *   mesh to (§5 of its contract): every edge meeting the region at most
 *   `maxEdgeLength` px (L0), relaxing as `L0 + grade·d` across `transition` px
 *   outside it, and the region's art sample floor (P9).
 * - **Density only** ({@link AutoDensityRegionSpec}): the same shape and
 *   density with no `bone` and no `band`. It is handed to rig-c exactly as the
 *   first form's density is, and it takes no part in the weights: no vertex's
 *   `g` comes from it, it adds no bone to `protect.influences`, and a source
 *   vertex inside it is weighted as one no region reaches. A vertex rig-c
 *   inserts there carries rig-c's interpolation of its source triangle (§6),
 *   as every inserted vertex does in either form.
 *
 * The two are told apart by `bone`: the loader takes `bone` and `band`
 * together or neither, and refuses either alone by name. Coordinates and
 * `band` are multiples of 1/256 px, as a contour region's.
 */
export type AutoRegionSpec = AutoWeightRegionSpec | AutoDensityRegionSpec;

/** An automatic-mode region that weights its bone and asks for density (the one form before issue #155). */
export type AutoWeightRegionSpec =
  | { name: string; shape: 'circle'; cx: number; cy: number; r: number; band: number; bone: string; maxEdgeLength: number; transition: number; grade: number; minArtSamples: number }
  | { name: string; shape: 'polygon'; points: Point[]; band: number; bone: string; maxEdgeLength: number; transition: number; grade: number; minArtSamples: number };

/** An automatic-mode region that asks for density and weights nothing (issue #155): no `bone`, no `band`. */
export type AutoDensityRegionSpec =
  | { name: string; shape: 'circle'; cx: number; cy: number; r: number; maxEdgeLength: number; transition: number; grade: number; minArtSamples: number }
  | { name: string; shape: 'polygon'; points: Point[]; maxEdgeLength: number; transition: number; grade: number; minArtSamples: number };

/** Whether an automatic-mode region weights a bone: the loader admits `bone` and `band` together or neither (issue #155). */
export function weightsABone(rg: AutoRegionSpec): rg is AutoWeightRegionSpec {
  return 'bone' in rg;
}

export interface SingleTrack {
  bone: string;
  prop: SingleProp;
  amp: number;
  period: number;
  phase: number;
  base?: number;
}

export interface ChainTrack {
  chain: string;
  amps: number[];
  period: number;
  phase: number;
  lag: number;
}

export type Track = SingleTrack | ChainTrack;

/**
 * A region part the blink moves, cut at a rig row: the rows above `row` are
 * drawn by a second slot `<part>_still` on `bone`, which the blink does not
 * key, and the rows from `row` down stay on the part's own slot and blink.
 * For an eyelash layer that also carries the eyelid crease (issue #26).
 */
export interface BlinkStill {
  row: number;
  bone: string;
}

/**
 * The idle's authored blinks. `eyes` names at least one bone; `brows` and
 * `brow_drop` are stated together or not at all, and a stated `brows` names
 * at least one bone — rigc refuses a group with no members, and a
 * `brow_drop` with no brows is a value nothing reads. A figure with no eye
 * bone has no blink: leave `blink` out (`CONFIG_BLINK_GROUP_MEMBERS`).
 */
export interface Blink {
  t: number;
  /** Further authored times, strictly increasing after t; omitted for one blink. */
  more?: number[];
  eyes: string[];
  brows?: string[];
  squash: number;
  brow_drop?: number;
  still?: Record<string, BlinkStill>;
}

export interface Motion {
  duration: number;
  tracks: Track[];
  blink?: Blink;
  /**
   * A file in rig-c's motion-spec shape whose `animations` are written beside
   * the idle (issue #183), its path relative to the config file's directory.
   * Absent, `motion.json` holds the idle alone.
   */
  animations_from?: string;
}

/** The motion-spec version a file `motion.animations_from` names must state: rig-c's, the one `motion.json` states. */
export const ANIMATIONS_FROM_SPEC = 'rigc-motion/1';

/**
 * The animations `motion.animations_from` names, as read: `table` is the file's
 * `animations` object itself, each animation untouched, in the order
 * `JSON.parse` gives its keys (the file's order, except that a name that is an
 * array index, `"0"` to `"4294967294"`, comes first, in numeric order — the
 * JavaScript object's own key order, which no writer here can change).
 */
export interface AnimationsFrom {
  /** The file, resolved against the config's directory. */
  file: string;
  table: Record<string, unknown>;
}

/**
 * One entry of `config.constraints`: a constraint in rig-c's rig-spec
 * shape. The loader vouches for `type`, `name` and the bone names in the
 * fields {@link CONSTRAINT_BONE_FIELDS} lists; every other field is carried
 * unread and is rigc's to accept or refuse.
 */
export interface ConfigConstraint {
  type: RigSkinConstraintKey;
  name: string;
  [field: string]: unknown;
}

/**
 * One entry of `config.stops` (issue #404): rig-c's `RigStop` (`rig-c` 2.56.0),
 * a cloth chain's rotation clamped against a leg bone so the skirt cannot swing
 * into the leg. `chain` names a chain declared in `config.bones`; `links` is
 * the stopped links along it (when omitted, every link of `chain` in link
 * order); `against` is the leg bone the point rides on; `at` is `[x, y]` in
 * `against`'s local space; `inward` and `outward` are the first link's clamp
 * bounds in degrees (positive away from `against`), and `lower` the lower
 * links' bounds when more than one link is stopped.
 */
export interface ConfigStop {
  chain: string;
  links?: string[];
  against: string;
  at: Point;
  inward: number;
  outward: number;
  lower?: { inward: number; outward: number };
}

/**
 * One segment of a limb (issue #349): the part it makes, the part whose
 * pixels it takes (`from`: a plan part or a cut's piece), and the one bone it
 * rides with weight 1. Every segment after the first sits below a joint at
 * its bone's origin: `joint` names it, `range` is the bend the joint may take
 * from rest, `[min, max]` degrees (carried into `parts.json` and posed by
 * `check`'s `SEAM_OVER_RANGE`, issue #360; not read by rig-c), and `cap` an
 * image, relative to the config's directory, of the cap that overlaps the
 * joint (`limbCaps` in `src/assemble.ts`). Two opt-in fields shape the cut at
 * the joint (issue #360, `src/limbs.ts`): `edge: "feather"` fades the upper
 * piece out across the cap, and `cap_shape: "disc"` sizes the cap by the
 * limb's half-width about the joint and fills it from the art, the upper
 * segment's included; `cap_shape: "ball"` (issue #579) is that disc on both
 * sides of the joint line, its lower half written into the lower piece from
 * the cap image where the piece's layer is transparent. Absent, the cut
 * is hard and the cap the layer's half-disc of half the limb's width. A third,
 * `cut_band: N` (issue #360, item 14), places the cut on the line within N px
 * of the joint line that crosses the fewest stroke pixels; absent, the cut is
 * the joint line.
 */
export interface LimbSegment {
  part: string;
  from: string;
  bone: string;
  joint?: string;
  range?: [number, number];
  cap?: string;
  edge?: 'feather';
  cap_shape?: 'disc' | 'ball';
  /** Issue #360 (item 14): the half-width, whole rig px, of the band about the joint line the cut is placed in (`placeCut` in `src/limbs.ts`). Absent, the cut is the joint line. */
  cut_band?: number;
  /** Issue #399: one generated mesh across this joint; width is full axial rig px. */
  hybrid?: { part: string; width?: number };
}

/**
 * Issue #446: a per-limb split declared on the covering limb where two limbs
 * share one part and cross: either `line` (a polyline of two or more `[x, y]`
 * points in rig px along the covering limb's seam) or `edge: "painting"`
 * (traces the covering limb's painted stroke or silhouette across the crossing).
 */
export interface LimbSplit {
  line?: Array<[number, number]>;
  edge?: 'painting';
}

/** A limb (issue #349): its segments, upper first; each segment's bone is the child of the one before. */
export interface Limb {
  segments: LimbSegment[];
  split?: LimbSplit;
  /** Explicit rig-stage adjacency; absent, the existing limb closure is unchanged. */
  layout?: LimbLayout;
  /** Issue #664: a second, empty-at-setup slot per named segment part; absent, no slot is added and no byte moves. */
  front?: LimbFront;
}

/**
 * Issue #664: `parts` are this limb's own segment parts; each gets a slot
 * `<part>_front` on its base slot's bone with no setup attachment, placed in the
 * final setup slot order immediately after `after`'s whole slot family.
 */
export interface LimbFront {
  parts: string[];
  after: string;
}

export type LimbLayoutTarget = { limb: string; part?: never } | { part: string; limb?: never };
export type LimbLayout = { parts?: string[] } & (
  { before: LimbLayoutTarget; after?: never } | { after: LimbLayoutTarget; before?: never }
);

export interface WaistDeclaration {
  top: string;
  bottom: string;
  upper: string;
  lower: string;
  bone: string;
  constraint: string;
}

/** The single-value bone properties a sine track may drive — rigc's one-channel bone timelines. */
export const SINGLE_PROPS = ['rotate', 'translatex', 'translatey', 'scalex', 'scaley', 'shearx', 'sheary'] as const;
export type SingleProp = (typeof SINGLE_PROPS)[number];

/** The bone every rig has and no config declares. */
export const ROOT_BONE = 'root';
