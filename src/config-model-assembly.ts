import type { EditedParts } from './editedparts.ts';
import type { HiddenExtentDeclaration } from './hiddenextent.ts';
import type { OccluderDeclaration } from './occluders.ts';
import type { SeamRule } from './seamrule.ts';
import type { Ground, ProjectRule } from './projectrule.ts';
import type { TakeDeclaration } from './takeregion.ts';
import type { PaintingExtension } from './paintingextension.ts';
import type { EdgeSplit } from './edgesplit.ts';
import type { BaseAnchor } from './baseanchor.ts';
import type { EditorReceipts } from './editreceipt.ts';
import type { KeypointName } from './skeleton.ts';
import type { Point } from './config-model-skeleton.ts';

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
