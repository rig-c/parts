import { assemblyFieldDigest, isSplitTakeMetadataField } from './assembly-reading.ts';
import { compareRemovedRegions, editedPartReceiptProblem, orderedEditedPartReceipt, type EditedPartRemovedRegion } from './editedparts.ts';
import { takenSourceProblems, type TakenLayerSource } from './takesource.ts';
import { AUTOMATIC_WRITERS, provenanceAddsUp, type PixelProvenance, type CutOwnership } from './provenance.ts';
import { baseAnchorProblems, orderedBaseAnchor, type BaseAnchor } from './baseanchor.ts';
import { REPLACEMENT_RECORD_PATH } from './replacementrecord.ts';
import { partDepthProblems, type PartDepthReference } from './depthsheets.ts';
/**
 * The output contract of the assemble stage: `parts.json`, one record per
 * part, beside `parts/<name>.png`.
 *
 * It is a MEASUREMENT record as much as a manifest. Each part says where it
 * came from (`from` = `<run>:<tag>`, the See-through run and tag — the only
 * thing downstream stages classify a part by — or `painting:<name>` for an
 * `assemble.patches` entry, cut from the painting itself and named for the
 * part it made, which no tag classifies; a part from a layer the author made
 * is `<run>:author:<label>`, issue #256, which no tag classifies either),
 * where it sits in rig pixels
 * (`x`/`y`/`w`/`h`, y down, origin top-left: the PNG's own box), and what the
 * assembler did to its pixels, counted:
 *
 * - `opaque_px` — pixels with alpha above 8 in the written PNG;
 * - `visible_px` — of those, the ones no later layer of their See-through run
 *   is opaque (alpha >= 250) in front of: what the painting shows of this
 *   layer, and so what projection can reach;
 * - `occluded_px` — the rest of `opaque_px`: art the painting does not show,
 *   so See-through's synthesis by necessity. `visible_px + occluded_px =
 *   opaque_px`;
 * - `projected_core_px` — pixels where this layer was the top-most opaque layer
 *   of its own run, eroded: the candidates for taking the source painting's
 *   pixel instead of See-through's repaint;
 * - `source_px_taken` — of those, the ones that did take it;
 * - `visible_not_projected_px` — visible pixels that did not take it (too thin
 *   for the core, a fringe below alpha 250, refused for drift): synthesis where
 *   the painting was there to be taken. At most `visible_px`;
 * - `refused_drift_px` — of those, the ones refused because See-through's
 *   pixel and the painting's disagreed by more than the drift limit;
 * - `merged_px` — pixels brought in from the other run below the head crop;
 *   on a subset set's limb part, less those the set's exclusion (issue #587)
 *   cleared, so it counts the written PNG's (issue #603);
 * - `seam_override_px` — pixels whose colour the seam pass replaced;
 * - `fringe_pushed_back` — written only when not empty: the pixels of this
 *   part's fringe (alpha below 250) made transparent because the painting
 *   shows another part there, as `{part, px}` — the part beneath that holds
 *   them at alpha >= 250 and how many (`src/assemble.ts` `pushBackFringe`,
 *   issue #119). They are not in `opaque_px`: the counts above are taken
 *   after it.
 *
 * One field names a part rather than counting pixels: `cut_from`, written only
 * on a piece an `assemble.cuts` entry made (issue #230) — the plan part it was
 * cut from, which shares its `from`. The record is in draw order, and a piece
 * drawn `"back"` comes before its base, so order cannot say which of two parts
 * sharing a layer is the piece; this field does. A `parts.json` written before
 * 1.6.0 has none, and still reads. A piece cut from a part a limb took
 * (issue #564) names that part, which is not written itself: its base is the
 * limb segments whose `limb.of` it is, with the same `from`. `limb`, written only on a part a
 * `config.limbs` segment made (issue #349), names the limb, the segment's
 * index (0 the upper), the part it was cut from (`of`), the one bone it rides
 * and, below a joint, the joint, its declared `range` when there is one
 * (issue #360) and its cap ({@link LimbRecord}).
 *
 * ⭐ **A patch is 100 % source.** Every pixel of a `painting:` part is the
 * painting's own, so it is all visible (the painting shows it; nothing of it
 * is synthesis), all candidates and all taken: `visible_px =
 * projected_core_px = source_px_taken = opaque_px`, and `occluded_px`,
 * `visible_not_projected_px`, `refused_drift_px` and `merged_px` are 0. The
 * reader holds a `painting:` record to exactly that.
 *
 * The three visibility counts are this port's, not the reference's: a
 * `parts.json` the reference wrote has none of them and reads as it always
 * did, and a record holds all three or none.
 *
 * `rig_size` is the rig canvas in pixels, `scale_rig_per_source` the rig pixels
 * per source-painting pixel, and `ghost_px` the sub-threshold specks removed
 * from each `<run>:<tag>` layer before anything else.
 *
 * `single_run_pad` (issue #366), written only for one run whose file is not
 * the `seethrough.resolution` square, says where the file sat on the run's
 * square ({@link SingleRunPad}); the rig itself holds no pad.
 *
 * `recomposite` is the flat stack of every part against the painting (this
 * port's, issue #25; a `parts.json` the reference wrote has none and reads as
 * it did): the four figures the assemble summary prints, the limits they were
 * measured at, and the largest uncovered holes — 8-connected components of the
 * error pixels no part covers, each with its box and the parts bordering it.
 * A hole is a class of defect no gate downstream can see: `check`'s seam
 * compares the setup pose with the flat stack of parts, so a pixel missing
 * from every part is missing from both sides. `check` reports it
 * (`RECOMPOSITE_HOLES`) from this block.
 *
 * This file is types, a writer and a reader; the assembly that fills it in is
 * a later stage. The writer's key order is fixed, so two runs over the same
 * inputs write the same bytes.
 */
import { motionSeamProblems, type MotionSeamDeclaration } from './motionseams.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { decodePngBytes } from './raster/png.ts';
import { foldName, type Problem, refuseIfAny } from './errors.ts';
import { KEYPOINT_NAMES, type PosePoints } from './skeleton.ts';
import { readLayerTag } from './tags.ts';
import { edgeLength } from './length.ts';
import { recordedFocusProblems } from './setfocus.ts';

export const SOURCE_UNDECIDED_REASONS = ['partial-top', 'depth-tie', 'mixed-source-states'] as const;

export interface PartSourceVisibility {
  source_layers: string[];
  visible_px: number;
  occluded_px: number;
  undecided_px: Record<typeof SOURCE_UNDECIDED_REASONS[number], number>;
  unrecorded_px: number;
}

/** The per-texel state map of a part with `source_visibility` (#1473): `parts/<image>`, bound by its SHA-256. */
export interface PartSourceStateMap {
  image: string;
  sha256: string;
}

/** One part drawn in front of the carrying part, over pixels both parts make opaque (issue #1474). */
export interface PartSourceOverlap {
  front: string;
  source_layers: string[];
  overlap_px: number;
  inverted_px: number;
  agreeing_px: number;
  unordered_px: number;
  undecided_px: Record<typeof SOURCE_UNDECIDED_REASONS[number], number>;
  unrecorded_px: number;
  /** Directly attributable overlap and inversions on the registered full run's native grid. */
  native_samples?: { overlap_px: number; inverted_px: number };
}

export interface PartRecord {
  /** Verified donor sources, including sources of cuts, limbs and extensions. */
  taken_layers?: TakenLayerSource[];
  /** Report-only final last-writer census (#817); absent on older records. */
  provenance?: PixelProvenance;
  /** Painting ownership gained by #848, independent of final raw-value equality. */
  painting_extension_px?: number;
  /** Optional #773 input reference; production geometry does not consume it yet. */
  depth?: PartDepthReference;
  name: string;
  from: string;
  /**
   * Written only on a piece an `assemble.cuts` entry made (issue #230): the
   * name of the plan part it was cut from, which has the same `from`. Absent
   * on every other part, and in a `parts.json` written before 1.6.0.
   */
  cut_from?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  opaque_px: number;
  /** On a post-assembly replacement, the original scope of the mandatory assembly counters and authored-unit provenance. */
  assembly_opaque_px?: number;
  source_visibility?: PartSourceVisibility;
  source_state_map?: PartSourceStateMap;
  /** With `source_visibility` only: every later part this one overlaps, in draw order (issue #1474). */
  source_overlaps?: PartSourceOverlap[];
  /** Absent in a `parts.json` the reference wrote; `assemble` always writes it. */
  visible_px?: number;
  /** Absent in a `parts.json` the reference wrote; `assemble` always writes it. */
  occluded_px?: number;
  projected_core_px: number;
  source_px_taken: number;
  /** Absent in a `parts.json` the reference wrote; `assemble` always writes it. */
  visible_not_projected_px?: number;
  refused_drift_px: number;
  merged_px: number;
  seam_override_px: number;
  /** Absent when the part had no fringe pushed back (and in a `parts.json` the reference wrote). */
  fringe_pushed_back?: Array<{ part: string; px: number }>;
  /** Written only on a part a `config.limbs` segment made (issue #349). */
  limb?: LimbRecord;
}

/**
 * A limb segment's provenance (issue #349): the limb, the segment's index
 * (0 the upper), the part its pixels were cut from (`of`), the bone it rides
 * with weight 1, and, on a segment below a joint, the joint's name, the
 * `range` its config segment declares (issue #360: `[min, max]` degrees from
 * rest, written only when declared; `check` poses the joint there) and its cap.
 */
export interface LimbRecord {
  name: string;
  segment: number;
  of: string;
  bone: string;
  joint?: string;
  range?: [number, number];
  cap?: CapRecord;
  /** Issue #399: the rigid lower segment references the band instead of a cap. */
  hybrid?: HybridBandRecord & { part: string };
  /** Only the generated band has this role; ordinary segments remain rigid. */
  band?: HybridBandRecord;
}

/** Source-measured joint geometry, in rig pixels, used for the band's axial weights and the unchanged range disc. */
export interface HybridBandRecord {
  upper: string;
  width: number;
  /** The centered source-run width before applying an override, including a nonpositive reading the default would refuse. */
  measured_width?: number;
  radius: number;
  at: [number, number];
  axis: [number, number];
}

/**
 * The cap a lower segment carries past its joint (issue #349): the disc's
 * centre (the joint, rig px), its radius (half the limb's width across the
 * joint line, `width`), the box its image covers `[x, y, w, h]`, and its
 * pixels on the upper side of the joint line counted by where each came from
 * — the layer (`layer_px`), the config's cap image (`image_px`, only with one)
 * — or none (`missing_px`: no pixel in the layer and none in an image).
 */
export interface CapRecord {
  at: [number, number];
  width: number;
  radius: number;
  box: [number, number, number, number];
  layer_px: number;
  image_px?: number;
  /** Issue #359: with `image_px`, the hidden-art layer the cap's image came from (`<run>:<layer>:hidden`), when it came from one rather than the config's cap file. */
  image_layer?: string;
  missing_px: number;
  /**
   * Issue #557, written only when `missing_px` is above 0: the missing pixels
   * — the disc's on the upper side of the cut that no layer of the limb gives
   * — by side of the limb's axis at the joint line, `left` where a pixel
   * centre's offset across the axis (`jointOffsets` in `src/limbs.ts`) is 0 or
   * above (the side toward smaller x when the limb hangs down the rig) and
   * `right` the other; the two add up to `missing_px`. A full cap writes no key.
   */
  short_px?: { left: number; right: number };
  /**
   * Issue #603, written only when above 0: the cap's pixels a subset set's
   * exclusion (issue #587) or preceding ownership assignment (issue #637)
   * cleared, each taken out of the count it was in
   * (`layer_px`, `image_px`, `upper_px`, `lower_px`, `lower_kept_px`), so
   * those counts are the written PNG's. The disc's pixels are then the
   * counts above, `upper_px`, the lower half's and `excluded_px` together.
   * A cap neither step touched writes no key.
   */
  excluded_px?: number;
  /**
   * Issue #360, written only under the segment's `cap_shape: "disc"`: the
   * shape; the cap's pixels taken from the upper segment's art where the
   * lower's layer had none (`upper_px`). `radius` is then the half-width about the
   * joint, at most half of `width`. Issue #557: without the shape the half-disc
   * takes them too, and `upper_px` is written there only when above 0.
   * Issue #579: `"ball"` under the segment's `cap_shape: "ball"` — the same
   * disc and upper half, and its half on the lower side of the cut too: the
   * pixels written there into the lower piece from the cap image where the
   * piece's own pixel was transparent (alpha 0, `lower_px`), those left as
   * painted (`lower_kept_px`), and those the image gave none for
   * (`lower_missing_px`), which `missing_px` and `short_px` count as well.
   */
  shape?: 'disc' | 'ball';
  upper_px?: number;
  lower_px?: number;
  lower_kept_px?: number;
  lower_missing_px?: number;
  /**
   * Issue #360, written only under the segment's `edge: "feather"`: the edge,
   * the radius of the band it fades over (the disc the lower piece covers at
   * every turn, `coveredRadius` in `src/limbs.ts`), and the upper piece's
   * pixels whose alpha it lowered.
   */
  edge?: 'feather';
  feather_radius?: number;
  feathered_px?: number;
  /**
   * Issue #360 (item 14), written only under the segment's `cut_band`: the
   * band; the chosen line's offset along the axis from the joint (above 0:
   * past it, toward the lower segment) and a point it passes through; the
   * stroke pixels it crosses and those the joint line crosses; the art
   * pixels the band's lines cross, each once; and the stroke class's largest
   * luma, absent when the band's art has no split (`placeCut` in
   * `src/limbs.ts`). `at`, `width` and `radius` stay the joint's.
   */
  cut_band?: number;
  cut_offset?: number;
  cut_at?: [number, number];
  cut_crossed?: number;
  joint_crossed?: number;
  band_px?: number;
  stroke_luma_max?: number;
}

const LIMB_KEYS = ['name', 'segment', 'of', 'bone', 'joint', 'range', 'cap', 'hybrid', 'band'] as const;
const CAP_KEYS = [
  'at',
  'width',
  'radius',
  'box',
  'layer_px',
  'image_px',
  'image_layer',
  'missing_px',
  'short_px',
  'excluded_px',
  'shape',
  'upper_px',
  'lower_px',
  'lower_kept_px',
  'lower_missing_px',
  'edge',
  'feather_radius',
  'feathered_px',
  'cut_band',
  'cut_offset',
  'cut_at',
  'cut_crossed',
  'joint_crossed',
  'band_px',
  'stroke_luma_max',
] as const;
/** The cap keys only `cap_shape: "ball"` writes (issue #579). */
const BALL_KEYS = ['lower_px', 'lower_kept_px', 'lower_missing_px'] as const;
/** The cap keys only `cut_band` writes (issue #360, item 14). */
const CUT_KEYS = ['cut_offset', 'cut_at', 'cut_crossed', 'joint_crossed', 'band_px', 'stroke_luma_max'] as const;

/** The limb record with its keys in the fixed order, so two runs write the same bytes. */
function orderedLimb(l: LimbRecord): Record<string, unknown> {
  const cap = l.cap === undefined ? undefined : Object.fromEntries(CAP_KEYS.filter((k) => (l.cap as CapRecord)[k] !== undefined).map((k) => [k, (l.cap as CapRecord)[k]]));
  const band = (value: HybridBandRecord & { part?: string }): Record<string, unknown> => Object.fromEntries(
    (['part', 'upper', 'width', 'measured_width', 'radius', 'at', 'axis'] as const).filter((k) => value[k] !== undefined).map((k) => [k, value[k]]));
  const values = { ...l, cap, ...(l.hybrid === undefined ? {} : { hybrid: band(l.hybrid) }), ...(l.band === undefined ? {} : { band: band(l.band) }) };
  return Object.fromEntries(LIMB_KEYS.filter((k) => values[k] !== undefined).map((k) => [k, values[k]]));
}

/** One listed hole: its area, its box in rig pixels, and the parts beside it (`src/assemble.ts` `uncoveredHoles`). */
export interface HoleRecord {
  px: number;
  x: number;
  y: number;
  w: number;
  h: number;
  borders: Array<{ part: string; px: number }>;
}

export interface RecompositeRecord {
  mean_abs: number;
  within_limit: number;
  within_share: number;
  error_limit: number;
  error_px: number;
  covered_alpha: number;
  uncovered_error_px: number;
  hole_count: number;
  holes_listed: number;
  holes: HoleRecord[];
}

export interface AlternateSetMap {
  base_anchor?: BaseAnchor;
  /** Authored point in setup-world coordinates, only when supplied (issue #719). */
  focus?: [number, number];
  slots: Record<string, string>;
  hides?: string[];
  drawn?: Record<string, number>;
  /** Issue #539: each covered limb bone's skeleton length over its base length, when the set gives `skeleton`. */
  drawnLength?: Record<string, number>;
  /** Issue #539: the measured transform onto the base's torso (within the bar), when the set gives `skeleton`. */
  registration?: { offset: [number, number]; scale: number };
  threshold?: { yaw: number; pitch: number };
}

/**
 * Issue #664: the suffix of a limb segment part's front slot — a second slot on
 * the segment's bone, empty at setup, that a gesture set draws the part on.
 */
export const FRONT_SUFFIX = '_front';

export interface AlternatePartsRecord {
  cut_ownership?: CutOwnership[];
  name: string;
  base_anchor?: BaseAnchor;
  /** Original authored painting point and its source size, only when supplied. */
  focus?: [number, number];
  focus_source_size?: [number, number];
  parts?: string[];
  hides?: string[];
  /**
   * Issue #664: the covered parts this set draws on their front slot: each `p`
   * is mapped as `slots["<p>_front"]` (never `slots[p]`) and listed in `hides`.
   * Written only when the set declares `front`.
   */
  front?: string[];
  slots: Record<string, string>;
  records: PartRecord[];
  ghost_px: Record<string, number>;
  recomposite: RecompositeRecord;
  scene?: SceneRecord;
  single_run_pad?: SingleRunPad;
  skeleton?: PosePoints;
  /** Explicit endpoints normalized once into this parts file's rig-crop frame. */
  tips?: Record<string, [number, number]>;
  /** Source dimensions used to normalize tips onto rig_size; required with tips. */
  tips_source_size?: [number, number];
  drawn?: Record<string, number>;
  /** Issue #539: as `sets.json`'s; written only when `skeleton` placed the set's limb bones. */
  drawnLength?: Record<string, number>;
  /** Issue #539: as `sets.json`'s; written only when `skeleton` placed the set's limb bones. */
  registration?: { offset: [number, number]; scale: number };
}

export const FIGURE_MASK_FILE = 'figure_rig.png';
export const PAINTING_IN_RIG_FILE = 'painting_in_rig.png';
export interface PaintingInRig {
  path: typeof PAINTING_IN_RIG_FILE;
  sha256: string;
  resample: 'lanczos3-rgb-opaque';
}

export interface OccluderPlateRecord {
  /** The plate receipt's path as declared (`<plate>/receipt.json`, POSIX separators). */
  receipt: string;
  /** SHA-256 of `receipt.json` bytes on disk. */
  receipt_sha256: string;
  /** `receipt.occluder.sha256` (bound to `config.assemble.occluders[i].sha256`). */
  occluder_sha256: string;
  /** `receipt.painting.sha256` (bound to `--source` painting bytes). */
  painting_sha256: string;
  /** `receipt.output.sha256` (bound to the base `--full` See-through run's `meta.json` `image_sha256`). */
  output_sha256: string;
  /** `receipt.mask.sha256` (from the verified plate receipt). */
  mask_sha256: string;
}

export interface OccluderGrowRecord {
  /** Zero-based index into `config.assemble.occluders`. */
  occluder: number;
  /** The declared `config.assemble.occluders[occluder].image` path. */
  image: string;
  /** The declared positive integer `config.assemble.occluders[occluder].grow` radius in rig px. */
  grow: number;
  /** Rig pixels of the occluder core (`alpha > 128`) before the dilation. */
  covered_px_before: number;
  /** Rig pixels of the occluder core (`alpha > 128`) after the `(2 * grow + 1)^2` dilation. */
  covered_px_after: number;
}

export interface OccluderGuardRecord {
  /** Zero-based index into `config.assemble.occluders`. */
  occluder: number;
  /** The declared `config.assemble.occluders[occluder].image` path. */
  image: string;
  /** The declared positive integer `config.assemble.occluders[occluder].guard` radius in rig px. */
  guard: number;
  /** Rig pixels of the occluder core (`alpha > 128`) before the dilation. */
  guarded_px_before: number;
  /** Rig pixels of the under keep mask (`alpha > 128` dilated by `max(grow, guard)`) for this entry. */
  guarded_px_after: number;
}

export interface AssemblyConfigRecord {
  sha256: string;
  fields: Array<{ name: string; sha256: string }>;
}

export interface PartsFile {
  assembly_config?: AssemblyConfigRecord;
  /** Current derivation attestation, relative to the directory holding parts.json. */
  replacement_record?: string;
  /** Optional on legacy packages; binds the opaque RGB raster assemble actually read. */
  painting_in_rig?: PaintingInRig;
  /** Structural moves, independent of per-pixel value equality. */
  cut_ownership?: CutOwnership[];
  rig_size: [number, number];
  scale_rig_per_source: number;
  parts: PartRecord[];
  ghost_px: Record<string, number>;
  /** Explicit observations only; check never regenerates a removed declaration. */
  motion_seams?: MotionSeamDeclaration[];
  /** Absent in a `parts.json` the reference wrote; `assemble` always writes it. */
  recomposite?: RecompositeRecord;
  /** Written only under `config.scene` (issue #242): the recomposite was read inside this figure; absent otherwise. */
  scene?: SceneRecord;
  /** Written only for one run whose file is not the resolution square (issue #366): where the file sat on the run's square; absent otherwise. */
  single_run_pad?: SingleRunPad;
  /** Written only when an `assemble.occluders` entry declares `plate` (issue #1237); absent otherwise. */
  occluder_plates?: OccluderPlateRecord[];
  /** Written only when an `assemble.occluders` entry declares `grow > 0` (issue #1251); absent otherwise. */
  occluder_grow?: OccluderGrowRecord[];
  /** Written only when an `assemble.occluders` entry declares `guard > 0` (issue #1259); absent otherwise. */
  occluder_guard?: OccluderGuardRecord[];
  /** Written only when alternate painting sets were assembled (issue #454); absent otherwise. */
  alternates?: AlternatePartsRecord[];
}

/**
 * `parts.json`'s `single_run_pad` block (issue #366): one run (no `--head`)
 * whose file — the artist's PSD or its wrapper export — is not the
 * `seethrough.resolution` square was padded to it, centred, before it was
 * read: `file_size` is the file's `[w, h]` (and the painting's), `side` the
 * square's, `left` and `top` the margins (`floor((side - w) / 2)` and
 * `floor((side - h) / 2)`, `squarePad`'s centring; the right and the bottom
 * take the remainder). Run pixel `(x, y)` is file pixel `(x - left, y - top)`,
 * and the rig is the file times `scale_rig_per_source` with no pad in it, so a
 * part's box over the scale is its box in the file. Absent for two runs and
 * for a file that is the square, whose run pixel is its file pixel.
 */
export interface SingleRunPad {
  file_size: [number, number];
  side: number;
  left: number;
  top: number;
}

/**
 * `parts.json`'s `scene` block (issue #242): the painting is a scene, so the
 * `recomposite` block beside it was measured inside the figure — the rig pixels
 * where a full-run layer's alpha is above `figure_alpha_above` — and `check`
 * reads `RECOMPOSITE_HOLES` and the seam that way. `figure_px` is the figure's
 * size; `figure_mask` the image `assemble` wrote of it, beside the recomposite.
 */
export interface SceneRecord {
  figure_alpha_above: number;
  figure_px: number;
  figure_mask: string;
}

const TOP_KEYS = ['assembly_config', 'painting_in_rig', 'rig_size', 'scale_rig_per_source', 'parts', 'ghost_px', 'recomposite', 'scene', 'occluder_plates', 'occluder_grow', 'occluder_guard', 'single_run_pad', 'alternates', 'motion_seams', 'cut_ownership', 'replacement_record'] as const;
const REQUIRED_TOP_KEYS = TOP_KEYS.filter((k) => k !== 'assembly_config' && k !== 'painting_in_rig' && k !== 'recomposite' && k !== 'scene' && k !== 'single_run_pad' && k !== 'occluder_plates' && k !== 'occluder_grow' && k !== 'occluder_guard' && k !== 'alternates' && k !== 'motion_seams' && k !== 'cut_ownership' && k !== 'replacement_record');
export const OCCLUDER_PLATE_KEYS = ['receipt', 'receipt_sha256', 'occluder_sha256', 'painting_sha256', 'output_sha256', 'mask_sha256'] as const;
export const OCCLUDER_GROW_KEYS = ['occluder', 'image', 'grow', 'covered_px_before', 'covered_px_after'] as const;
export const OCCLUDER_GUARD_KEYS = ['occluder', 'image', 'guard', 'guarded_px_before', 'guarded_px_after'] as const;
export const SINGLE_RUN_PAD_KEYS = ['file_size', 'side', 'left', 'top'] as const;
export const SCENE_KEYS = ['figure_alpha_above', 'figure_px', 'figure_mask'] as const;
export const RECOMPOSITE_KEYS = ['mean_abs', 'within_limit', 'within_share', 'error_limit', 'error_px', 'covered_alpha', 'uncovered_error_px', 'hole_count', 'holes_listed', 'holes'] as const;
const RECOMPOSITE_COUNTS = ['within_limit', 'error_limit', 'error_px', 'covered_alpha', 'uncovered_error_px', 'hole_count', 'holes_listed'] as const;
export const HOLE_KEYS = ['px', 'x', 'y', 'w', 'h', 'borders'] as const;
const BORDER_KEYS = ['part', 'px'] as const;
export const PART_KEYS = [
  'name',
  'from',
  'cut_from',
  'taken_layers',
  'x',
  'y',
  'w',
  'h',
  'opaque_px',
  'assembly_opaque_px',
  'source_visibility',
  'source_state_map',
  'source_overlaps',
  'provenance',
  'painting_extension_px',
  'visible_px',
  'occluded_px',
  'projected_core_px',
  'source_px_taken',
  'visible_not_projected_px',
  'refused_drift_px',
  'merged_px',
  'seam_override_px',
  'fringe_pushed_back',
  'limb',
  'depth',
] as const;
/** The one part field that is not a count: a list of `{part, px}`, written only when it is not empty. */
const FRINGE_KEY = 'fringe_pushed_back';
/** The one part field that names another part: a cut's piece names its base, written only on a piece. */
const CUT_FROM_KEY = 'cut_from';
/** The one part field that is a record of its own: a limb segment's provenance (issue #349), written only on one. */
const LIMB_KEY = 'limb';
const COUNT_KEYS = PART_KEYS.slice(2).filter((k) => k !== FRINGE_KEY && k !== CUT_FROM_KEY && k !== LIMB_KEY && k !== 'depth' && k !== 'provenance' && k !== 'taken_layers' && k !== 'source_visibility' && k !== 'source_state_map' && k !== 'source_overlaps') as ReadonlyArray<(typeof PART_KEYS)[number]>;
/** The port's own counts: all three or none (none = a record the reference wrote). */
export const VISIBILITY_KEYS = ['visible_px', 'occluded_px', 'visible_not_projected_px'] as const;
const REQUIRED_KEYS = PART_KEYS.filter((k) => k !== 'assembly_opaque_px' && k !== 'painting_extension_px' && !(VISIBILITY_KEYS as readonly string[]).includes(k) && k !== FRINGE_KEY && k !== CUT_FROM_KEY && k !== LIMB_KEY && k !== 'depth' && k !== 'provenance' && k !== 'taken_layers' && k !== 'source_visibility' && k !== 'source_state_map' && k !== 'source_overlaps');

/** Where a part came from: a See-through run and a v3 tag or an author-made layer's `author:<label>` (issue #256), or the painting itself for a patch. */
export type From = { run: 'full' | 'head'; tag: string } | { run: 'painting'; patch: string };

/** The `from` a patch's record carries. */
export const PAINTING_RUN = 'painting';

/** `<run>:<tag>` with run `full` or `head` and a v3 tag or an `author:<label>` (`full:author:hand`), `painting:<patch name>`, or null. */
export function readFrom(from: string): From | null {
  const p = /^painting:(.+)$/.exec(from);
  if (p !== null) return { run: 'painting', patch: p[1] };
  const m = /^(full|head):(.+)$/.exec(from);
  if (m === null || readLayerTag(m[2]) === null) return null;
  return { run: m[1] as 'full' | 'head', tag: m[2] };
}

/** The tag a part came from — a See-through tag, or an author-made layer's `author:<label>`, which no role reader matches — or null for a `painting:` patch (or a `from` that is neither). */
export function tagOf(from: string): string | null {
  const f = readFrom(from);
  return f === null || f.run === 'painting' ? null : f.tag;
}

/**
 * Issue #1383: `removed_opaque_regions`, when present, is a non-empty list of
 * `{box: [x, y, w, h], px}` inside the part box, in the writer's order, whose
 * `px` sum to `removed_opaque_px`. Absent is a manifest written before the
 * field existed, or an edit that removed nothing.
 */
function editedRemovedRegions(value: unknown, removed: number, w: unknown, h: unknown, object: string, fail: (code: string, object: string, detail: string) => void): void {
  const int = (n: unknown): n is number => Number.isSafeInteger(n);
  const rows = Array.isArray(value) ? value as unknown[] : null;
  const shaped = rows !== null && rows.length > 0 && int(w) && int(h) && rows.every(r => r !== null && typeof r === 'object' && !Array.isArray(r) &&
    Object.keys(r).sort().join(',') === 'box,px' && Array.isArray((r as EditedPartRemovedRegion).box) && (r as EditedPartRemovedRegion).box.length === 4 &&
    (r as EditedPartRemovedRegion).box.every(int) && int((r as EditedPartRemovedRegion).px));
  if (!shaped) {
    fail('PARTS_FIELD_TYPE', object, `is ${show(value)}; a non-empty list of {box: [x, y, w, h], px} with safe integers is required`);
    return;
  }
  const regions = rows as EditedPartRemovedRegion[];
  regions.forEach((r, i) => {
    const [x, y, bw, bh] = r.box;
    if (x < 0 || y < 0 || bw < 1 || bh < 1 || x + bw > (w as number) || y + bh > (h as number) || r.px < 1 || r.px > bw * bh) {
      fail('PARTS_COUNTS_ADD_UP', `${object}[${i}]`, `is box [${r.box.join(', ')}] px ${r.px}; a box of at least 1x1 inside the part's ${w as number}x${h as number} pixels and px from 1 to its area ${bw * bh} is required`);
    }
    if (i > 0 && compareRemovedRegions(regions[i - 1], r) > 0) fail('PARTS_FIELD_TYPE', `${object}[${i}]`, `box [${r.box.join(', ')}] follows box [${regions[i - 1].box.join(', ')}]; the order y, x, h, w, px is required`);
  });
  const sum = regions.reduce((n, r) => n + r.px, 0);
  if (sum !== removed) fail('PARTS_COUNTS_ADD_UP', object, `px sum to ${sum}; removed_opaque_px ${removed} is required`);
}

const OWNERSHIP_KEYS = ['edit', 'from', 'into', 'moved_in_opaque_px', 'retained_band_opaque_px', 'cleared_opaque_px', 'under_filled_px', 'under_filled_opaque_px', 'net_cleared_opaque_px', 'under_plate'] as const;
const REQUIRED_OWNERSHIP_KEYS = OWNERSHIP_KEYS.filter((k) => k !== 'under_plate');
function orderedOwnership(rows: readonly CutOwnership[]): Array<Record<string, unknown>> {
  return rows.map((r) => ({
    ...Object.fromEntries(REQUIRED_OWNERSHIP_KEYS.map((k) => [k, r[k]])),
    ...(r.under_plate === undefined
      ? {}
      : {
          under_plate: Object.fromEntries(OCCLUDER_PLATE_KEYS.map((k) => [k, r.under_plate![k]])),
        }),
  }));
}
function checkOccluderPlateEntry(entry: unknown, at: string, fail: (code: string, object: string, detail: string) => void): void {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(entry)}; an object is required`);
    return;
  }
  const r = entry as Record<string, unknown>;
  for (const k of Object.keys(r)) if (!(OCCLUDER_PLATE_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${at} key "${k}"`, `is not an occluder_plates field; known: ${OCCLUDER_PLATE_KEYS.join(', ')}`);
  for (const k of OCCLUDER_PLATE_KEYS) if (!(k in r)) fail('PARTS_FIELD_PRESENT', `${at} field "${k}"`, 'is absent and required');
  if ('receipt' in r && (typeof r.receipt !== 'string' || r.receipt.length === 0)) fail('PARTS_FIELD_TYPE', `${at} field "receipt"`, `is ${show(r.receipt)}; a non-empty string path is required`);
  for (const k of ['receipt_sha256', 'occluder_sha256', 'painting_sha256', 'output_sha256', 'mask_sha256'] as const) {
    if (k in r && (typeof r[k] !== 'string' || !/^[a-f0-9]{64}$/.test(r[k] as string))) {
      fail('PARTS_FIELD_TYPE', `${at} field "${k}"`, `is ${show(r[k])}; 64 lowercase hex characters are required`);
    }
  }
}
function checkOwnership(raw: unknown, object: string, fail: (code: string, object: string, detail: string) => void): void {
  if (!Array.isArray(raw)) { fail('PARTS_FIELD_TYPE', object, `is ${show(raw)}; an array of indexed cut ownership records is required`); return; }
  const seen = new Set<string>();
  raw.forEach((row, i) => {
    const r = row as CutOwnership | null;
    const keys = r !== null && typeof r === 'object' && !Array.isArray(r) ? Object.keys(r).filter((k) => k !== 'under_plate').sort().join(',') : '';
    const shape = r !== null && typeof r === 'object' && !Array.isArray(r) && keys === [...REQUIRED_OWNERSHIP_KEYS].sort().join(',') &&
      typeof r.edit === 'string' && /^cuts\[\d+\]$/.test(r.edit) && !seen.has(r.edit) && typeof r.from === 'string' && r.from !== '' && typeof r.into === 'string' && r.into !== '' &&
      REQUIRED_OWNERSHIP_KEYS.slice(3).every(k => Number.isSafeInteger(r[k]) && (k === 'net_cleared_opaque_px' || (r[k] as number) >= 0));
    if (!shape) { fail('PARTS_FIELD_TYPE', `${object}[${i}]`, `is ${show(row)}; a distinct cuts[i] with from/into names, nonnegative move/clear/fill counts and signed net_cleared_opaque_px is required`); return; }
    const q = r as CutOwnership; seen.add(q.edit);
    if ('under_plate' in q && q.under_plate !== undefined) checkOccluderPlateEntry(q.under_plate, `${object}[${i}].under_plate`, fail);
    if (q.moved_in_opaque_px - q.retained_band_opaque_px !== q.cleared_opaque_px || q.cleared_opaque_px - q.under_filled_opaque_px !== q.net_cleared_opaque_px || q.under_filled_opaque_px > q.under_filled_px) {
      fail('PARTS_COUNTS_ADD_UP', `${object}[${i}]`, `moved ${q.moved_in_opaque_px} - retained ${q.retained_band_opaque_px} = ${q.moved_in_opaque_px - q.retained_band_opaque_px} (gross cleared ${q.cleared_opaque_px} required); cleared - opaque fill ${q.under_filled_opaque_px} = ${q.cleared_opaque_px - q.under_filled_opaque_px} (net ${q.net_cleared_opaque_px} required); opaque fill must be at most total fill ${q.under_filled_px}`);
    }
  });
}

function orderedProvenance(p: PixelProvenance): PixelProvenance {
  return { unchanged_layer_px: p.unchanged_layer_px, hand_px: p.hand_px, automatic_px: p.automatic_px,
    edits: p.edits.map(e => ({ edit: e.edit, px: e.px })), automatic: p.automatic.map(e => ({ stage: e.stage, px: e.px })),
    ...(p.depth === undefined ? {} : { depth: { kind: p.depth.kind, values: p.depth.values.map(v => ({ group: v.group, ...(v.bone === undefined ? {} : { bone: v.bone }), value: v.value })) } }),
    ...(p.edited_part === undefined ? {} : { edited_part: {
      edit: p.edited_part.edit, dir: p.edited_part.dir,
      receipt: orderedEditedPartReceipt(p.edited_part.receipt),
      changed_px: p.edited_part.changed_px, changed_counted_px: p.edited_part.changed_counted_px,
      changed_excluded_px: p.edited_part.changed_excluded_px, removed_opaque_px: p.edited_part.removed_opaque_px,
      ...(p.edited_part.removed_opaque_regions === undefined ? {} : {
        removed_opaque_regions: p.edited_part.removed_opaque_regions.map(r => ({ box: [r.box[0], r.box[1], r.box[2], r.box[3]] as [number, number, number, number], px: r.px })),
      }),
    } }) };
}

function orderedTakenSource(source: TakenLayerSource): TakenLayerSource {
  const transport = source.transport;
  const split = source.split;
  return {
    run: source.run, tag: source.tag, run_dir: source.run_dir, st_input: source.st_input,
    prompt_id: source.prompt_id, seed: source.seed, support_px: source.support_px,
    checked_px: source.checked_px, differing_px: source.differing_px,
    ...(transport === undefined ? {} : { transport: {
      crop: transport.crop, donor_canvas: transport.donor_canvas,
      target_canvas: transport.target_canvas, scale: transport.scale,
      translate: transport.translate, filter: transport.filter,
      input_rgba_sha256: transport.input_rgba_sha256,
      before_rgba_sha256: transport.before_rgba_sha256,
      after_rgba_sha256: transport.after_rgba_sha256,
    } }),
    ...(split === undefined ? {} : { split: {
      occluder: split.occluder, image: split.image, sha256: split.sha256,
      covered_px: split.covered_px, visible_px: split.visible_px,
    } }),
  };
}

export function orderedSourceVisibility(value: PartSourceVisibility): PartSourceVisibility {
  return {
    source_layers: [...value.source_layers].sort(),
    visible_px: value.visible_px,
    occluded_px: value.occluded_px,
    undecided_px: {
      'partial-top': value.undecided_px['partial-top'],
      'depth-tie': value.undecided_px['depth-tie'],
      'mixed-source-states': value.undecided_px['mixed-source-states'],
    },
    unrecorded_px: value.unrecorded_px,
  };
}

export function orderedSourceOverlap(value: PartSourceOverlap): PartSourceOverlap {
  return {
    front: value.front,
    source_layers: [...value.source_layers].sort(),
    overlap_px: value.overlap_px,
    inverted_px: value.inverted_px,
    agreeing_px: value.agreeing_px,
    unordered_px: value.unordered_px,
    undecided_px: {
      'partial-top': value.undecided_px['partial-top'],
      'depth-tie': value.undecided_px['depth-tie'],
      'mixed-source-states': value.undecided_px['mixed-source-states'],
    },
    unrecorded_px: value.unrecorded_px,
    ...(value.native_samples === undefined ? {} : { native_samples: {
      overlap_px: value.native_samples.overlap_px, inverted_px: value.native_samples.inverted_px,
    } }),
  };
}

function serializePartList(parts: readonly PartRecord[]): Array<Record<string, unknown>> {
  return parts.map((p) =>
    Object.fromEntries(PART_KEYS.filter((k) => p[k] !== undefined).map((k) => [k, k === FRINGE_KEY ? (p.fringe_pushed_back ?? []).map((q) => ({ part: q.part, px: q.px })) : k === LIMB_KEY ? orderedLimb(p.limb as LimbRecord) : k === 'taken_layers' ? p.taken_layers?.map(orderedTakenSource) : k === 'provenance' ? orderedProvenance(p.provenance as PixelProvenance) : k === 'source_visibility' ? orderedSourceVisibility(p.source_visibility!) : k === 'source_overlaps' ? p.source_overlaps!.map(orderedSourceOverlap) : k === 'source_state_map' ? { image: p.source_state_map!.image, sha256: p.source_state_map!.sha256 } : p[k]])),
  );
}

function serializeRecomposite(r: RecompositeRecord): Record<string, unknown> {
  return {
    ...Object.fromEntries(RECOMPOSITE_KEYS.filter((k) => k !== 'holes').map((k) => [k, r[k]])),
    holes: r.holes.map((h) => ({ ...Object.fromEntries(HOLE_KEYS.filter((k) => k !== 'borders').map((k) => [k, h[k]])), borders: h.borders.map((b) => ({ part: b.part, px: b.px })) })),
  };
}

export function serializeParts(file: PartsFile): string {
  const ordered = {
    rig_size: file.rig_size,
    scale_rig_per_source: file.scale_rig_per_source,
    ...(file.painting_in_rig === undefined ? {} : { painting_in_rig: {
      path: file.painting_in_rig.path, sha256: file.painting_in_rig.sha256, resample: file.painting_in_rig.resample,
    } }),
    parts: serializePartList(file.parts),
    ...(file.assembly_config === undefined ? {} : { assembly_config: { sha256: file.assembly_config.sha256, fields: file.assembly_config.fields.map(({ name, sha256 }) => ({ name, sha256 })) } }),
    ...(file.replacement_record === undefined ? {} : { replacement_record: file.replacement_record }),
    ...(file.cut_ownership === undefined ? {} : { cut_ownership: orderedOwnership(file.cut_ownership) }),
    ...(file.motion_seams === undefined ? {} : { motion_seams: file.motion_seams.map(({ part, neighbour }) => ({ part, neighbour })) }),
    ghost_px: Object.fromEntries(Object.keys(file.ghost_px).sort().map((k) => [k, file.ghost_px[k]])),
    ...(file.recomposite === undefined ? {} : { recomposite: serializeRecomposite(file.recomposite) }),
    ...(file.scene === undefined ? {} : { scene: Object.fromEntries(SCENE_KEYS.map((k) => [k, (file.scene as SceneRecord)[k]])) }),
    ...(file.occluder_plates === undefined ? {} : { occluder_plates: file.occluder_plates.map((p) => Object.fromEntries(OCCLUDER_PLATE_KEYS.map((k) => [k, p[k]]))) }),
    ...(file.occluder_grow === undefined ? {} : { occluder_grow: file.occluder_grow.map((g) => Object.fromEntries(OCCLUDER_GROW_KEYS.map((k) => [k, g[k]]))) }),
    ...(file.occluder_guard === undefined ? {} : { occluder_guard: file.occluder_guard.map((g) => Object.fromEntries(OCCLUDER_GUARD_KEYS.map((k) => [k, g[k]]))) }),
    ...(file.single_run_pad === undefined ? {} : { single_run_pad: Object.fromEntries(SINGLE_RUN_PAD_KEYS.map((k) => [k, (file.single_run_pad as SingleRunPad)[k]])) }),
    ...(file.alternates === undefined
      ? {}
      : {
          alternates: file.alternates.map((a) => ({
            name: a.name,
            ...(a.base_anchor === undefined ? {} : { base_anchor: orderedBaseAnchor(a.base_anchor) }),
            ...(a.parts === undefined ? {} : { parts: a.parts }),
            ...(a.hides === undefined ? {} : { hides: a.hides }),
            ...(a.front === undefined ? {} : { front: a.front }),
            slots: a.slots,
            records: serializePartList(a.records),
            ...(a.cut_ownership === undefined ? {} : { cut_ownership: orderedOwnership(a.cut_ownership) }),
            ghost_px: Object.fromEntries(Object.keys(a.ghost_px).sort().map((k) => [k, a.ghost_px[k]])),
            recomposite: serializeRecomposite(a.recomposite),
            ...(a.scene === undefined ? {} : { scene: Object.fromEntries(SCENE_KEYS.map((k) => [k, (a.scene as SceneRecord)[k]])) }),
            ...(a.single_run_pad === undefined ? {} : { single_run_pad: Object.fromEntries(SINGLE_RUN_PAD_KEYS.map((k) => [k, (a.single_run_pad as SingleRunPad)[k]])) }),
            ...(a.skeleton === undefined ? {} : { skeleton: Object.fromEntries(KEYPOINT_NAMES.map((k) => [k, (a.skeleton as PosePoints)[k]])) }),
            ...(a.drawn === undefined ? {} : { drawn: a.drawn }),
            ...(a.focus === undefined ? {} : { focus: a.focus }),
            ...(a.focus_source_size === undefined ? {} : { focus_source_size: a.focus_source_size }),
            ...(a.tips_source_size === undefined ? {} : { tips_source_size: a.tips_source_size }),
            ...(a.tips === undefined ? {} : { tips: Object.fromEntries(Object.keys(a.tips).sort().map((bone) => [bone, (a.tips as Record<string, [number, number]>)[bone]])) }),
            ...(a.drawnLength === undefined ? {} : { drawnLength: a.drawnLength }),
            ...(a.registration === undefined ? {} : { registration: { offset: a.registration.offset, scale: a.registration.scale } }),
          })),
        }),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}

/** Write `parts.json`. The record is checked first, so nothing unreadable is ever written. */
export function writeParts(path: string, file: PartsFile): void {
  const text = serializeParts(file);
  checkParts(JSON.parse(text), path);
  writeFileSync(path, text);
}

/** A declared PNG path relative to the directory holding parts.json. */
export interface PartsFileReference {
  path: string;
  role: 'part' | 'alternate' | 'depth' | 'painting' | 'figure_mask' | 'source_state_map';
}

/** Shared with the PNG readers, including their alternate attachment names. */
export function partImageReference(part: PartRecord, set?: string): PartsFileReference {
  const colon = part.name.indexOf(':');
  const stem = colon < 0 ? part.name : part.name.slice(colon + 1);
  return { path: `parts/${set === undefined ? stem : `${set}_${stem}`}.png`, role: set === undefined ? 'part' : 'alternate' };
}

export function depthImageReference(depth: PartDepthReference): PartsFileReference {
  return { path: `parts/${depth.image}`, role: 'depth' };
}

export function sourceStateMapReference(map: PartSourceStateMap): PartsFileReference {
  return { path: `parts/${map.image}`, role: 'source_state_map' };
}

function paintingImageReference(painting: PaintingInRig): PartsFileReference {
  return { path: painting.path, role: 'painting' };
}

/** Read the manifest without opening, hashing or decoding its PNG references. */
export function partsFileReferences(dir: string): PartsFileReference[] {
  return declaredPartsFiles(readPartsManifest(join(dir, 'parts.json')));
}

export function declaredPartsFiles(file: PartsFile): PartsFileReference[] {
  const references: PartsFileReference[] = [];
  const addScene = (scene: SceneRecord | undefined): void => {
    if (scene !== undefined) references.push({ path: scene.figure_mask, role: 'figure_mask' });
  };
  addScene(file.scene);
  if (file.painting_in_rig !== undefined) references.push(paintingImageReference(file.painting_in_rig));
  const add = (part: PartRecord, set?: string): void => {
    references.push(partImageReference(part, set));
    if (part.depth !== undefined) references.push(depthImageReference(part.depth));
    if (part.source_state_map !== undefined) references.push(sourceStateMapReference(part.source_state_map));
  };
  for (const part of file.parts) add(part);
  for (const alternate of file.alternates ?? []) {
    addScene(alternate.scene);
    for (const part of alternate.records) add(part, alternate.name);
  }
  const unique = new Map(references.map(reference => [`${reference.path}\0${reference.role}`, reference]));
  return [...unique.values()].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : a.role < b.role ? -1 : a.role > b.role ? 1 : 0);
}

/** Read the manifest before checking any sidecar files beside it. */
export function readPartsManifest(path: string): PartsFile {
  if (!existsSync(path)) refuseIfAny([{ code: 'PARTS_FILE_PRESENT', object: path, detail: 'no such file; --parts names the directory holding parts.json and parts/ (work/rig from assemble --out work, or out from build --out out)' }]);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    refuseIfAny([{ code: 'PARTS_IS_JSON', object: path, detail: `does not parse as JSON: ${(err as Error).message}` }]);
  }
  return checkParts(raw, path);
}

export function readParts(path: string): PartsFile {
  const file = readPartsManifest(path);
  const declared = file.painting_in_rig;
  if (declared !== undefined) {
    const imagePath = join(dirname(path), paintingImageReference(declared).path);
    const problems: Problem[] = [];
    const fail = (code: string, detail: string): void => { problems.push({ code, object: imagePath, detail }); };
    let bytes: Uint8Array | undefined;
    try { bytes = new Uint8Array(readFileSync(imagePath)); }
    catch { fail('PARTS_PAINTING_PRESENT', 'declared painting_in_rig file is not readable; re-run assemble'); }
    if (bytes !== undefined) {
      const actual = createHash('sha256').update(bytes).digest('hex');
      if (actual !== declared.sha256) fail('PARTS_PAINTING_SHA256', `sha256 is ${actual}; declared ${declared.sha256} is required`);
      let image;
      try { image = decodePngBytes(bytes, imagePath); }
      catch { fail('PARTS_PAINTING_PNG', 'declared painting_in_rig file is not a decodable PNG'); }
      if (image !== undefined) {
        if (image.width !== file.rig_size[0] || image.height !== file.rig_size[1]) fail('PARTS_PAINTING_SIZE', `is ${image.width}x${image.height}; rig_size ${file.rig_size.join('x')} is required`);
        if (image.data.some((value, index) => index % 4 === 3 && value !== 255)) fail('PARTS_PAINTING_OPAQUE', 'has alpha below 255; lanczos3-rgb-opaque requires alpha 255 everywhere');
      }
    }
    refuseIfAny(problems);
  }
  return file;
}

/**
 * Pairwise source visibility over overlapping opaque pixels (issue #1474); names resolve within the carrying list.
 * The primary list is the draw order, so a front part comes later in it. An alternate set draws a front-slot part
 * after a target parts.json does not record (`pairs` is given): there a front is another record of the set, and
 * each pair of records is reported once.
 */
function checkSourceOverlaps(raw: unknown, r: Record<string, unknown>, names: ReadonlyArray<unknown>, index: number, label: string, fail: (code: string, object: string, detail: string) => void, pairs?: Set<string>): void {
  const at = label + ' source_overlaps';
  if (!('source_visibility' in r)) fail('PARTS_FIELD_PRESENT', `${label} field "source_visibility"`, 'is absent; source_overlaps is written only beside it');
  if (!Array.isArray(raw)) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(raw)}; an array of overlap rows is required`);
    return;
  }
  const count = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
  const fields = ['front', 'source_layers', 'overlap_px', 'inverted_px', 'agreeing_px', 'unordered_px', 'undecided_px', 'unrecorded_px'];
  let previous = index;
  raw.forEach((row: unknown, i) => {
    const rowAt = `${at}[${i}]`;
    const value = row as Record<string, unknown> | null;
    if (value === null || typeof value !== 'object' || Array.isArray(value) ||
        !fields.every(k => Object.hasOwn(value, k)) || Object.keys(value).some(k => k !== 'native_samples' && !fields.includes(k))) {
      fail('PARTS_FIELD_TYPE', rowAt, `is ${show(row)}; requires ${fields.join(', ')} and accepts optional native_samples`);
      return;
    }
    const front = names.indexOf(value.front);
    if (pairs !== undefined) {
      const key = JSON.stringify([String(r.name), String(value.front)].sort());
      if (typeof value.front !== 'string' || front < 0 || front === index || pairs.has(key)) {
        fail('PARTS_FIELD_TYPE', `${rowAt} front`, `is ${show(value.front)}; another record of the set, each pair of records once, is required`);
      } else pairs.add(key);
    } else if (typeof value.front !== 'string' || front <= previous) {
      const later = names.slice(index + 1).filter(n => typeof n === 'string').map(n => JSON.stringify(n)).join(', ') || 'none';
      fail('PARTS_FIELD_TYPE', `${rowAt} front`, `is ${show(value.front)}; a part drawn later than this one, once each in draw order, is required (later parts: ${later})`);
    } else previous = front;
    const layers = value.source_layers;
    if (!Array.isArray(layers) || layers.some(k => typeof k !== 'string' || !/^(full|head):.+$/.test(k)) ||
        new Set(layers).size !== layers.length) {
      fail('PARTS_FIELD_TYPE', `${rowAt} source_layers`, `is ${show(layers)}; requires unique full: or head: layer names`);
    }
    const undecided = value.undecided_px as Record<string, unknown> | null;
    const counts = ['overlap_px', 'inverted_px', 'agreeing_px', 'unordered_px', 'unrecorded_px'];
    if (undecided === null || typeof undecided !== 'object' || Array.isArray(undecided) ||
        Object.keys(undecided).length !== SOURCE_UNDECIDED_REASONS.length || !SOURCE_UNDECIDED_REASONS.every(k => count(undecided[k])) ||
        !counts.every(k => count(value[k]))) {
      fail('PARTS_FIELD_TYPE', rowAt, `is ${show(row)}; overlap counts must be non-negative safe integers for each class and undecided reason`);
      return;
    }
    const [overlap, inverted, agreeing, unordered, unrecorded] = counts.map(k => value[k] as number);
    const total = inverted + agreeing + unordered + unrecorded + SOURCE_UNDECIDED_REASONS.reduce((n, k) => n + Number(undecided[k]), 0);
    if (overlap === 0 || total !== overlap) fail('PARTS_COUNTS_ADD_UP', rowAt, `classes sum to ${total}; a positive overlap_px equal to that sum is required, found ${overlap}`);
    if (count(r.opaque_px) && overlap > r.opaque_px) fail('PARTS_COUNTS_ADD_UP', rowAt, `overlap_px ${overlap} is above opaque_px ${r.opaque_px}; at most opaque_px is required`);
    if (Array.isArray(layers) && (layers.length === 0) !== (inverted === 0)) {
      fail('PARTS_COUNTS_ADD_UP', `${rowAt} source_layers`, `lists ${layers.length} layer(s) for inverted_px ${inverted}; the layers of the inverted pixels, none exactly when there are none, are required`);
    }
    if (Object.hasOwn(value, 'native_samples')) {
      const native = value.native_samples as Record<string, unknown> | null;
      const nativeAt = `${rowAt} native_samples`;
      if (native === null || typeof native !== 'object' || Array.isArray(native) ||
          Object.keys(native).length !== 2 || !count(native.overlap_px) || !count(native.inverted_px)) {
        fail('PARTS_FIELD_TYPE', nativeAt, `is ${show(native)}; requires exactly overlap_px and inverted_px as non-negative safe integers`);
      } else if (native.overlap_px === 0 || native.inverted_px > native.overlap_px) {
        fail('PARTS_COUNTS_ADD_UP', nativeAt,
          `has inverted_px ${native.inverted_px} and overlap_px ${native.overlap_px}; a positive overlap_px at least as large as inverted_px is required`);
      }
    }
  });
}

/** Additive ownership census; not another term in the value partition. */
function checkSourceVisibility(raw: unknown, opaque: unknown, label: string, fail: (code: string, object: string, detail: string) => void): void {
  const value = raw as Record<string, unknown> | null;
  const count = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
  const fields = ['source_layers', 'visible_px', 'occluded_px', 'undecided_px', 'unrecorded_px'];
  const at = label + ' source_visibility';
  if (value === null || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== fields.length || !fields.every(k => Object.hasOwn(value, k))) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(raw)}; requires exactly ${fields.join(', ')}`);
    return;
  }
  const layers = value.source_layers;
  if (!Array.isArray(layers) || layers.some(k => typeof k !== 'string' || !/^(full|head):.+$/.test(k)) ||
      new Set(layers).size !== layers.length) {
    fail('PARTS_FIELD_TYPE', at, `source_layers is ${show(layers)}; requires unique full: or head: layer names`);
  }
  const undecided = value.undecided_px as Record<string, unknown> | null;
  if (undecided === null || typeof undecided !== 'object' || Array.isArray(undecided) ||
      Object.keys(undecided).length !== SOURCE_UNDECIDED_REASONS.length || !SOURCE_UNDECIDED_REASONS.every(k => count(undecided[k])) ||
      !count(value.visible_px) || !count(value.occluded_px) || !count(value.unrecorded_px)) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(raw)}; visibility counts must be non-negative safe integers for each state and undecided reason`);
    return;
  }
  const total = value.visible_px + value.occluded_px + value.unrecorded_px +
    SOURCE_UNDECIDED_REASONS.reduce((n, k) => n + Number(undecided[k]), 0);
  if (!count(opaque)) fail('PARTS_FIELD_TYPE', at, `opaque_px is ${show(opaque)}; a non-negative safe integer is required`);
  else if (total !== opaque) fail('PARTS_COUNTS_ADD_UP', at, `state counts sum to ${total}; opaque_px ${opaque} is required`);
}

/** The map's reference only; `readSourceStateMap` (src/sourcestates.ts) reads the file it names. */
function checkSourceStateMap(r: Record<string, unknown>, label: string, fail: (code: string, object: string, detail: string) => void): void {
  const at = label + ' source_state_map';
  const v = r.source_state_map as Record<string, unknown> | null;
  if (!('source_visibility' in r)) fail('PARTS_FIELD_TYPE', at, 'is present without source_visibility; the map locates source_visibility\'s counts, and a record without them has nothing for it to locate');
  if (v === null || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join(',') !== 'image,sha256' ||
      typeof v.image !== 'string' || !/^[^/\\]+\.png$/.test(v.image) || v.image.startsWith('.') ||
      typeof v.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(v.sha256)) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(v)}; exactly image (one PNG filename in parts/) and sha256 (lowercase 64-hex) are required`);
  }
}

function checkPaintingExtensionCount(r: Record<string, unknown>, label: string, fail: (code: string, object: string, detail: string) => void): void {
  if (!('painting_extension_px' in r)) return;
  const n = r.painting_extension_px;
  if (!Number.isSafeInteger(n) || (n as number) < 0) fail('PARTS_FIELD_TYPE', label + ' painting_extension_px', `is ${show(n)}; a nonnegative safe integer is required`);
  else if (!Number.isSafeInteger(r.opaque_px) || (n as number) > (r.opaque_px as number)) fail('PARTS_COUNTS_ADD_UP', label + ' painting_extension_px', `is ${show(n)}; at most opaque_px ${show(r.opaque_px)} is required`);
}

function checkFigureMask(value: unknown, object: string, fail: (code: string, object: string, detail: string) => void): void {
  if (value !== FIGURE_MASK_FILE) fail('PARTS_FIELD_TYPE', object, `is ${show(value)}; exactly "${FIGURE_MASK_FILE}" is required`);
}

function isPartName(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && !/[\\/]/.test(value) && !value.startsWith('.');
}

function show(v: unknown): string {
  return v === undefined ? 'absent' : JSON.stringify(v);
}

/** The same optional measurement contract for base and alternate records. */
function checkProvenance(raw: unknown, opaque: unknown, object: string, fail: (code: string, object: string, detail: string) => void, hasScalar = false, identity?: { name: unknown; w: unknown; h: unknown }): void {
  const v = raw as PixelProvenance | null;
  const count = (n: unknown): boolean => Number.isSafeInteger(n) && (n as number) >= 0;
  const edit = (name: string): boolean => /^(cuts\[\d+\]|patches\[\d+\])$/.test(name) ||
    (/^edited_parts\[\d+\]$/.test(name) && name === v?.edited_part?.edit) ||
    (/^(full|head):author:/.test(name) && readFrom(name) !== null);
  const shape = v !== null && typeof v === 'object' && !Array.isArray(v) &&
    Object.keys(v).filter(k => k !== 'depth' && k !== 'edited_part').sort().join(',') === 'automatic,automatic_px,edits,hand_px,unchanged_layer_px' &&
    [v.unchanged_layer_px, v.hand_px, v.automatic_px].every(count) && Array.isArray(v.edits) && Array.isArray(v.automatic) &&
    v.edits.every(e => e !== null && typeof e === 'object' && Object.keys(e).sort().join(',') === 'edit,px' && typeof e.edit === 'string' && edit(e.edit) && count(e.px) && e.px > 0) &&
    v.automatic.every(e => e !== null && typeof e === 'object' && Object.keys(e).sort().join(',') === 'px,stage' && typeof e.stage === 'string' && Object.hasOwn(AUTOMATIC_WRITERS, e.stage) && count(e.px) && e.px > 0) &&
    new Set(v.edits.map(e => e.edit)).size === v.edits.length && new Set(v.automatic.map(e => e.stage)).size === v.automatic.length;
  if (!shape) {
    fail('PARTS_FIELD_TYPE', object, `is ${show(raw)}; unchanged_layer_px, hand_px and automatic_px as nonnegative safe integers, edits as distinct cuts[i]/patches[i]/<run>:author:<label> entries, and automatic as distinct known stage entries, each with a positive integer px, are required`);
  } else if (!count(opaque)) {
    fail('PARTS_FIELD_TYPE', object, `opaque_px is ${show(opaque)}; a nonnegative safe integer opaque_px is required beside provenance`);
  } else if (!provenanceAddsUp(v as PixelProvenance, opaque as number)) {
    const p = v as PixelProvenance;
    const total = p.unchanged_layer_px + p.hand_px + p.automatic_px;
    const hand = p.edits.reduce((n, e) => n + e.px, 0), automatic = p.automatic.reduce((n, e) => n + e.px, 0);
    fail('PARTS_COUNTS_ADD_UP', object, `unchanged_layer_px ${p.unchanged_layer_px} + hand_px ${p.hand_px} + automatic_px ${p.automatic_px} = ${total}; opaque_px ${opaque} is required; edit subtotal ${hand} (hand_px ${p.hand_px} required), stage subtotal ${automatic} (automatic_px ${p.automatic_px} required)`);
  }
  if (v !== null && typeof v === 'object' && 'edited_part' in v) {
    const e = v.edited_part;
    const keys = 'changed_counted_px,changed_excluded_px,changed_px,dir,edit,receipt,removed_opaque_px';
    const withRegions = 'changed_counted_px,changed_excluded_px,changed_px,dir,edit,receipt,removed_opaque_px,removed_opaque_regions';
    const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
    const relativePath = (value: unknown): boolean => nonempty(value) && !/^(?:[\\/]|[A-Za-z]:[\\/])/.test(value);
    const valid = e !== null && e !== undefined && typeof e === 'object' && !Array.isArray(e) && [keys, withRegions].includes(Object.keys(e).sort().join(',')) &&
      typeof e.edit === 'string' && /^edited_parts\[\d+\]$/.test(e.edit) && relativePath(e.dir) &&
      [e.changed_px, e.changed_counted_px, e.changed_excluded_px, e.removed_opaque_px].every(count) &&
      editedPartReceiptProblem(e.receipt) === undefined && e.receipt.part === identity?.name;
    if (!valid) fail('PARTS_FIELD_TYPE', object + ' edited_part', 'requires edited_parts[i], a config-relative dir, a receipt with the enclosing part name, dir-relative file, two lowercase sha256 hashes and either editor or producer, and four nonnegative safe integer change counts');
    else {
      const area = typeof identity?.w === 'number' && typeof identity.h === 'number' ? identity.w * identity.h : NaN;
      if (!Number.isSafeInteger(area) || !count(opaque) || e.changed_px !== e.changed_counted_px + e.changed_excluded_px ||
          e.changed_px > area || e.changed_counted_px > (opaque as number) || e.changed_excluded_px > area - (opaque as number) ||
          e.removed_opaque_px > e.changed_excluded_px) {
        fail('PARTS_COUNTS_ADD_UP', object + ' edited_part', `changed_px ${e.changed_px} must equal counted ${e.changed_counted_px} + excluded ${e.changed_excluded_px}; counted must fit opaque_px ${show(opaque)}, excluded must fit the remaining box pixels (area ${area}), and removed_opaque_px ${e.removed_opaque_px} must be at most changed_excluded_px`);
      }
      if ('removed_opaque_regions' in e) editedRemovedRegions(e.removed_opaque_regions, e.removed_opaque_px, identity?.w, identity?.h, object + ' edited_part.removed_opaque_regions', fail);
    }
  }
  if (v !== null && typeof v === 'object' && 'depth' in v) {
    const d = v.depth;
    const valid = !hasScalar && d !== null && typeof d === 'object' && !Array.isArray(d) &&
      Object.keys(d).sort().join(',') === 'kind,values' && d.kind === 'authored-unit' && Array.isArray(d.values) && d.values.length > 0 &&
      d.values.every(q => q !== null && typeof q === 'object' && !Array.isArray(q) &&
        Object.keys(q).sort().join(',') === (Object.hasOwn(q, 'bone') ? 'bone,group,value' : 'group,value') &&
        (q.group === 'head' || q.group === 'body') && typeof q.value === 'number' && Number.isFinite(q.value) &&
        (!Object.hasOwn(q, 'bone') || (typeof q.bone === 'string' && q.bone.length > 0))) &&
      new Set(d.values.map(q => `${q.group}:${q.bone ?? ''}`)).size === d.values.length &&
      d.values.every(q => q.bone !== undefined || d.values.filter(r => r.group === q.group).length === 1);
    if (!valid) fail('PARTS_FIELD_TYPE', object + ' depth', 'requires authored-unit with nonempty distinct head/body finite values, optional nonempty bone names, and no transported scalar reference');
  }
}

function checkParts(raw: unknown, path: string): PartsFile {
  const problems: Problem[] = [];
  const fail = (code: string, object: string, detail: string): void => {
    problems.push({ code, object, detail });
  };
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    fail('PARTS_FIELD_TYPE', path, `holds ${show(raw)}; an object is required`);
    refuseIfAny(problems);
  }
  const o = raw as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!(TOP_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${path} key "${k}"`, `is not a parts.json field; known: ${TOP_KEYS.join(', ')}`);
  for (const k of REQUIRED_TOP_KEYS) if (!(k in o)) fail('PARTS_FIELD_PRESENT', `${path} field "${k}"`, 'is absent and required');
  if ('replacement_record' in o && (typeof o.replacement_record !== 'string' || !REPLACEMENT_RECORD_PATH.test(o.replacement_record))) {
    fail('PARTS_FIELD_TYPE', `${path} field "replacement_record"`, 'requires a .parts-replacements/<lowercase sha256>.json path');
  }
  if ('assembly_config' in o) {
    const value = o.assembly_config as Partial<AssemblyConfigRecord> | null;
    const digest = (input: unknown): input is string => typeof input === 'string' && /^[a-f0-9]{64}$/.test(input);
    if (value === null || typeof value !== 'object' || Object.keys(value).some(key => key !== 'sha256' && key !== 'fields') ||
        !digest(value.sha256) || !Array.isArray(value.fields) || value.fields.length === 0 ||
        !value.fields.every((row, i) => row !== null && typeof row === 'object' && Object.keys(row).length === 2 &&
          typeof row.name === 'string' && (/^[a-z_]+(?:\.[a-z_]+)*$/.test(row.name) || isSplitTakeMetadataField(row.name)) &&
          digest(row.sha256) && (i === 0 || value.fields![i - 1].name < row.name)) ||
        assemblyFieldDigest(value.fields) !== value.sha256) {
      fail('PARTS_FIELD_TYPE', `${path} field "assembly_config"`, 'requires sorted distinct field names with lowercase SHA-256 digests and their matching aggregate digest');
    }
  }

  if ('painting_in_rig' in o) {
    const p = o.painting_in_rig;
    if (typeof p !== 'object' || p === null || Array.isArray(p) ||
        Object.keys(p).sort().join(',') !== 'path,resample,sha256' ||
        (p as Record<string, unknown>).path !== PAINTING_IN_RIG_FILE ||
        (p as Record<string, unknown>).resample !== 'lanczos3-rgb-opaque' ||
        typeof (p as Record<string, unknown>).sha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test((p as Record<string, unknown>).sha256 as string)) {
      fail('PARTS_FIELD_TYPE', `${path} field "painting_in_rig"`, 'requires exactly path "painting_in_rig.png", lowercase 64-hex sha256 and resample "lanczos3-rgb-opaque"');
    }
  }
  const size = o.rig_size;
  const sizeOk = Array.isArray(size) && size.length === 2 && size.every((n) => Number.isInteger(n) && (n as number) > 0);
  if ('rig_size' in o && !sizeOk) fail('PARTS_FIELD_TYPE', `${path} field "rig_size"`, `is ${show(size)}; [width, height] in positive integers is required`);
  const scale = o.scale_rig_per_source;
  if ('scale_rig_per_source' in o && !(typeof scale === 'number' && Number.isFinite(scale) && scale > 0)) {
    fail('PARTS_FIELD_TYPE', `${path} field "scale_rig_per_source"`, `is ${show(scale)}; a number above 0 is required`);
  }
  if ('ghost_px' in o) {
    const g = o.ghost_px;
    if (typeof g !== 'object' || g === null || Array.isArray(g)) fail('PARTS_FIELD_TYPE', `${path} field "ghost_px"`, `is ${show(g)}; an object of "<run>:<tag>" -> pixels is required`);
    else {
      for (const [k, v] of Object.entries(g as Record<string, unknown>)) {
        if (tagOf(k) === null) fail('PARTS_FROM_KNOWN', `${path} ghost_px key "${k}"`, 'is not "<full|head>:<v3 tag>" or "<full|head>:author:<label>" (a patch has no See-through layer, so no ghost count)');
        if (!(Number.isInteger(v) && (v as number) >= 0)) fail('PARTS_FIELD_TYPE', `${path} ghost_px "${k}"`, `is ${show(v)}; a pixel count is required`);
      }
    }
  }
  if ('parts' in o && !(Array.isArray(o.parts) && o.parts.length > 0)) fail('PARTS_FIELD_TYPE', `${path} field "parts"`, `is ${show(o.parts)}; a non-empty array is required`);
  if (Array.isArray(o.parts)) {
    const seen = new Map<string, { index: number; name: string }>();
    const partNames = o.parts.map(p => (p as Record<string, unknown> | null)?.name);
    o.parts.forEach((p, i) => {
      const at = `${path} parts[${i}]`;
      if (typeof p !== 'object' || p === null || Array.isArray(p)) {
        fail('PARTS_FIELD_TYPE', at, `is ${show(p)}; an object is required`);
        return;
      }
      const r = p as Record<string, unknown>;
      if ('taken_layers' in r) problems.push(...takenSourceProblems(r.taken_layers, `${at}.taken_layers`));
      if ('depth' in r) problems.push(...partDepthProblems(r.depth, `${path} part depth`));
      const label = typeof r.name === 'string' ? `part "${r.name}"` : at;
      for (const k of Object.keys(r)) if (!(PART_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${label} key "${k}"`, `is not a part field; known: ${PART_KEYS.join(', ')}`);
      for (const k of REQUIRED_KEYS) if (!(k in r)) fail('PARTS_FIELD_PRESENT', `${label} field "${k}"`, 'is absent and required');
      const held = VISIBILITY_KEYS.filter((k) => k in r);
      if (held.length > 0 && held.length < VISIBILITY_KEYS.length) {
        fail('PARTS_FIELD_PRESENT', `${label} fields ${VISIBILITY_KEYS.map((k) => `"${k}"`).join(', ')}`, `only ${held.join(', ')} present; all three (assemble writes them) or none (the reference's record) is required`);
      }
      if (!isPartName(r.name)) {
        fail('PARTS_FIELD_TYPE', `${label} field "name"`, `is ${show(r.name)}; a file-name-safe part name is required`);
      } else if (seen.has(foldName(r.name))) fail('PARTS_NAME_UNIQUE', label, `appears at parts[${seen.get(foldName(r.name))!.index}] ("${seen.get(foldName(r.name))!.name}") and parts[${i}] ("${r.name}")`);
      else seen.set(foldName(r.name), { index: i, name: r.name });
      const from = typeof r.from === 'string' ? readFrom(r.from) : null;
      if (from === null) fail('PARTS_FROM_KNOWN', `${label} field "from"`, `is ${show(r.from)}; "<full|head>:<v3 tag>", "<full|head>:author:<label>" for a layer the author made, or "painting:<the part's own name>" for a patch, is required`);
      else if (from.run === 'painting' && from.patch !== r.name) {
        fail('PARTS_FROM_KNOWN', `${label} field "from"`, `is ${show(r.from)}; a patch's provenance names the patch itself, so "painting:${String(r.name)}" is required`);
      }
      for (const k of COUNT_KEYS) {
        if (k in r && !(Number.isInteger(r[k]) && (r[k] as number) >= 0)) fail('PARTS_FIELD_TYPE', `${label} field "${k}"`, `is ${show(r[k])}; a non-negative integer is required`);
      }
      const count = (k: string): number | null => (Number.isInteger(r[k]) && (r[k] as number) >= 0 ? (r[k] as number) : null);
      const assemblyOpaque = count('assembly_opaque_px');
      if ('assembly_opaque_px' in r && (!('replacement_record' in o) || assemblyOpaque === null || !Number.isSafeInteger(assemblyOpaque) ||
          (typeof r.w === 'number' && typeof r.h === 'number' && assemblyOpaque > r.w * r.h))) {
        fail('PARTS_FIELD_TYPE', label + ' assembly_opaque_px', 'requires a replacement record and an original opaque count within the crop');
      }
      if ('provenance' in r) checkProvenance(r.provenance, assemblyOpaque ?? r.opaque_px, label + ' provenance', fail, 'depth' in r, { name: r.name, w: r.w, h: r.h });
      checkPaintingExtensionCount(r, label, fail);
      if ('source_visibility' in r) checkSourceVisibility(r.source_visibility, r.opaque_px, label, fail);
      if ('source_state_map' in r) checkSourceStateMap(r, label, fail);
      if ('source_overlaps' in r) checkSourceOverlaps(r.source_overlaps, r, partNames, i, label, fail);
      const [op, vis, occ, vnp] = ['opaque_px', 'visible_px', 'occluded_px', 'visible_not_projected_px'].map(count);
      if (held.length === VISIBILITY_KEYS.length && op !== null && vis !== null && occ !== null && vnp !== null) {
        if (vis + occ !== op) fail('PARTS_COUNTS_ADD_UP', `${label}`, `visible_px ${vis} + occluded_px ${occ} = ${vis + occ}; opaque_px ${op} is required`);
        if (vnp > vis) fail('PARTS_COUNTS_ADD_UP', `${label}`, `visible_not_projected_px ${vnp} is above visible_px ${vis}; at most visible_px is required`);
      }
      if (from !== null && from.run === 'painting' && op !== null) {
        // A patch is 100 % source: every count is opaque_px or 0 (module doc).
        const whole = ['visible_px', 'projected_core_px', 'source_px_taken'].filter((k) => k in r && count(k) !== (k === 'visible_px' ? op : assemblyOpaque ?? op));
        const none = ['occluded_px', 'visible_not_projected_px', 'refused_drift_px', 'merged_px'].filter((k) => k in r && count(k) !== 0);
        if (whole.length > 0 || none.length > 0) {
          const said = [...whole.map((k) => `${k} ${show(r[k])} (${assemblyOpaque === null || k === 'visible_px' ? 'opaque_px' : 'assembly_opaque_px'} ${k === 'visible_px' ? op : assemblyOpaque ?? op} required)`), ...none.map((k) => `${k} ${show(r[k])} (0 required)`)].join(', ');
          fail('PARTS_COUNTS_ADD_UP', `${label}`, `is a painting patch (${String(r.from)}), which is 100 % source; ${said}`);
        }
      }
      if (FRINGE_KEY in r) {
        const list = r[FRINGE_KEY];
        const ok =
          Array.isArray(list) &&
          list.length > 0 &&
          list.every((q) => typeof q === 'object' && q !== null && !Array.isArray(q) && Object.keys(q).join(',') === 'part,px' && typeof q.part === 'string' && q.part !== r.name && Number.isInteger(q.px) && q.px > 0);
        if (!ok) fail('PARTS_FIELD_TYPE', `${label} field "${FRINGE_KEY}"`, `is ${show(list)}; a non-empty list of {"part": <another part's name>, "px": <a count above 0>} is required (the field is absent when no fringe was pushed back)`);
      }
      if (sizeOk && [r.x, r.y, r.w, r.h].every((n) => Number.isInteger(n))) {
        const [W, H] = size as [number, number];
        const [x, y, w, h] = [r.x, r.y, r.w, r.h] as number[];
        if (w < 1 || h < 1 || x + w > W || y + h > H) {
          fail('PARTS_BOX_INSIDE_RIG', label, `box ${x},${y} ${w}x${h}; a non-empty box inside the ${W}x${H} rig is required`);
        }
      }
    });
  }
  if (Array.isArray(o.parts)) {
    const named = new Set(o.parts.map((p) => (typeof p === 'object' && p !== null ? (p as Record<string, unknown>).name : undefined)));
    o.parts.forEach((p) => {
      if (typeof p !== 'object' || p === null || !Array.isArray((p as Record<string, unknown>)[FRINGE_KEY])) return;
      const r = p as Record<string, unknown>;
      for (const q of r[FRINGE_KEY] as unknown[]) {
        const held = typeof q === 'object' && q !== null ? (q as Record<string, unknown>).part : undefined;
        if (typeof held === 'string' && !named.has(held)) fail('PARTS_FROM_KNOWN', `part "${String(r.name)}" field "${FRINGE_KEY}"`, `names "${held}", which is no part of this file; the part that holds a pushed-back pixel is one of its parts`);
      }
    });
  }
  if (Array.isArray(o.parts)) {
    // A cut's piece (issue #230) names its base: a part of this file, with the
    // same "<run>:<tag>", that is not itself a piece (a cut of a cut has no
    // single plan part behind it; the config loader refuses one).
    const recs = o.parts.filter((p): p is Record<string, unknown> => typeof p === 'object' && p !== null && !Array.isArray(p));
    const byName = new Map<unknown, Record<string, unknown>>(recs.map((r) => [r.name, r]));
    // Issue #564: a plan part a limb took is not written itself; its segments are, each naming it (`limb.of`) with its layer.
    const limbOf = new Map<string, Record<string, unknown>>();
    for (const r of recs) {
      const l = r[LIMB_KEY];
      if (typeof l !== 'object' || l === null || Array.isArray(l)) continue;
      const of = (l as Record<string, unknown>).of;
      if (typeof of === 'string' && !limbOf.has(of)) limbOf.set(of, r);
    }
    for (const r of recs) {
      if (!(CUT_FROM_KEY in r)) continue;
      const object = `part "${String(r.name)}" field "${CUT_FROM_KEY}"`;
      const base = r[CUT_FROM_KEY];
      if (typeof base !== 'string' || base === '') {
        fail('PARTS_FIELD_TYPE', object, `is ${show(base)}; the name of the part the cut took it from is required (the field is absent on a part no cut made)`);
        continue;
      }
      const b = byName.get(base);
      const seg = b === undefined ? limbOf.get(base) : undefined;
      if (seg !== undefined) {
        if (seg.from !== r.from) fail('PARTS_CUT_FROM_KNOWN', object, `names "${base}", which limb segment "${String(seg.name)}" was cut from, with from ${show(seg.from)}; this piece's is ${show(r.from)}, and a piece shares its base's layer`);
      } else if (b === undefined) fail('PARTS_CUT_FROM_KNOWN', object, `names "${base}", which is no part of this file and no limb segment's "of"; the plan part the cut took this piece from is required`);
      else if (base === r.name) fail('PARTS_CUT_FROM_KNOWN', object, `names the piece itself; the plan part the cut took it from is required`);
      else if (CUT_FROM_KEY in b) fail('PARTS_CUT_FROM_KNOWN', object, `names "${base}", which is itself a piece (cut from ${show(b[CUT_FROM_KEY])}); a plan part is required, as a cut of a cut has no single layer behind it`);
      else if (b.from !== r.from) fail('PARTS_CUT_FROM_KNOWN', object, `names "${base}", whose from is ${show(b.from)}; this piece's is ${show(r.from)}, and a piece shares its base's layer`);
    }
  }
  if (Array.isArray(o.parts)) checkLimbRecords(o.parts, '', fail);
  if ('motion_seams' in o) {
    const names = new Set((Array.isArray(o.parts) ? o.parts : []).flatMap(p => typeof p === 'object' && p !== null && typeof p.name === 'string' ? [p.name] : []));
    problems.push(...motionSeamProblems(o.motion_seams, names, `${path} motion_seams`, 'PARTS_MOTION_SEAM'));
  }
  if ('scene' in o) {
    const sc = o.scene;
    if (typeof sc !== 'object' || sc === null || Array.isArray(sc)) fail('PARTS_FIELD_TYPE', `${path} field "scene"`, `is ${show(sc)}; an object is required`);
    else {
      const r = sc as Record<string, unknown>;
      for (const k of Object.keys(r)) if (!(SCENE_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${path} scene key "${k}"`, `is not a scene field; known: ${SCENE_KEYS.join(', ')}`);
      for (const k of SCENE_KEYS) if (!(k in r)) fail('PARTS_FIELD_PRESENT', `${path} scene field "${k}"`, 'is absent and required');
      for (const k of ['figure_alpha_above', 'figure_px'] as const) if (k in r && !(Number.isInteger(r[k]) && (r[k] as number) >= 0)) fail('PARTS_FIELD_TYPE', `${path} scene field "${k}"`, `is ${show(r[k])}; a non-negative integer is required`);
      if ('figure_mask' in r) checkFigureMask(r.figure_mask, `${path} scene field "figure_mask"`, fail);
      if (!('recomposite' in o)) fail('PARTS_FIELD_PRESENT', `${path} field "recomposite"`, 'is absent; a scene block says how the recomposite block beside it was measured, so it is required with one');
    }
  }
  if ('cut_ownership' in o) checkOwnership(o.cut_ownership, `${path} cut_ownership`, fail);
  if ('single_run_pad' in o) checkSingleRunPad(o.single_run_pad, path, sizeOk ? (size as [number, number]) : null, typeof scale === 'number' ? scale : null, fail);
  if ('occluder_plates' in o) {
    if (!Array.isArray(o.occluder_plates) || o.occluder_plates.length === 0) {
      fail('PARTS_FIELD_TYPE', `${path} field "occluder_plates"`, `is ${show(o.occluder_plates)}; a non-empty array of occluder plate records is required`);
    } else {
      o.occluder_plates.forEach((entry, i) => checkOccluderPlateEntry(entry, `${path} occluder_plates[${i}]`, fail));
    }
  }
  if ('occluder_grow' in o) {
    if (!Array.isArray(o.occluder_grow) || o.occluder_grow.length === 0) {
      fail('PARTS_FIELD_TYPE', `${path} field "occluder_grow"`, `is ${show(o.occluder_grow)}; a non-empty array of occluder grow records is required`);
    } else {
      o.occluder_grow.forEach((entry, i) => {
        const at = `${path} occluder_grow[${i}]`;
        if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
          fail('PARTS_FIELD_TYPE', at, `is ${show(entry)}; an object is required`);
          return;
        }
        const r = entry as Record<string, unknown>;
        for (const k of Object.keys(r)) if (!(OCCLUDER_GROW_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${at} key "${k}"`, `is not an occluder_grow field; known: ${OCCLUDER_GROW_KEYS.join(', ')}`);
        for (const k of OCCLUDER_GROW_KEYS) if (!(k in r)) fail('PARTS_FIELD_PRESENT', `${at} field "${k}"`, 'is absent and required');
        if ('occluder' in r && !(typeof r.occluder === 'number' && Number.isInteger(r.occluder) && r.occluder >= 0)) {
          fail('PARTS_FIELD_TYPE', `${at} field "occluder"`, `is ${show(r.occluder)}; a non-negative integer index is required`);
        }
        if ('image' in r && (typeof r.image !== 'string' || r.image.length === 0)) {
          fail('PARTS_FIELD_TYPE', `${at} field "image"`, `is ${show(r.image)}; a non-empty string path is required`);
        }
        if ('grow' in r && !(typeof r.grow === 'number' && Number.isInteger(r.grow) && r.grow > 0)) {
          fail('PARTS_FIELD_TYPE', `${at} field "grow"`, `is ${show(r.grow)}; a positive integer is required`);
        }
        for (const k of ['covered_px_before', 'covered_px_after'] as const) {
          if (k in r && !(typeof r[k] === 'number' && Number.isInteger(r[k]) && (r[k] as number) >= 0)) {
            fail('PARTS_FIELD_TYPE', `${at} field "${k}"`, `is ${show(r[k])}; a non-negative integer is required`);
          }
        }
      });
    }
  }
  if ('occluder_guard' in o) {
    if (!Array.isArray(o.occluder_guard) || o.occluder_guard.length === 0) {
      fail('PARTS_FIELD_TYPE', `${path} field "occluder_guard"`, `is ${show(o.occluder_guard)}; a non-empty array of occluder guard records is required`);
    } else {
      o.occluder_guard.forEach((entry, i) => {
        const at = `${path} occluder_guard[${i}]`;
        if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
          fail('PARTS_FIELD_TYPE', at, `is ${show(entry)}; an object is required`);
          return;
        }
        const r = entry as Record<string, unknown>;
        for (const k of Object.keys(r)) if (!(OCCLUDER_GUARD_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${at} key "${k}"`, `is not an occluder_guard field; known: ${OCCLUDER_GUARD_KEYS.join(', ')}`);
        for (const k of OCCLUDER_GUARD_KEYS) if (!(k in r)) fail('PARTS_FIELD_PRESENT', `${at} field "${k}"`, 'is absent and required');
        if ('occluder' in r && !(typeof r.occluder === 'number' && Number.isInteger(r.occluder) && r.occluder >= 0)) {
          fail('PARTS_FIELD_TYPE', `${at} field "occluder"`, `is ${show(r.occluder)}; a non-negative integer index is required`);
        }
        if ('image' in r && (typeof r.image !== 'string' || r.image.length === 0)) {
          fail('PARTS_FIELD_TYPE', `${at} field "image"`, `is ${show(r.image)}; a non-empty string path is required`);
        }
        if ('guard' in r && !(typeof r.guard === 'number' && Number.isInteger(r.guard) && r.guard > 0)) {
          fail('PARTS_FIELD_TYPE', `${at} field "guard"`, `is ${show(r.guard)}; a positive integer is required`);
        }
        for (const k of ['guarded_px_before', 'guarded_px_after'] as const) {
          if (k in r && !(typeof r[k] === 'number' && Number.isInteger(r[k]) && (r[k] as number) >= 0)) {
            fail('PARTS_FIELD_TYPE', `${at} field "${k}"`, `is ${show(r[k])}; a non-negative integer is required`);
          }
        }
      });
    }
  }
  if ('recomposite' in o && sizeOk) {
    const names = Array.isArray(o.parts) ? new Set(o.parts.map((p) => (typeof p === 'object' && p !== null ? (p as Record<string, unknown>).name : undefined)).filter((n): n is string => typeof n === 'string')) : new Set<string>();
    checkRecomposite(o.recomposite, path, size as [number, number], names, fail);
  }
  if ('alternates' in o && !Array.isArray(o.alternates)) {
    fail('PARTS_FIELD_TYPE', `${path} field "alternates"`, `is ${show(o.alternates)}; an array of alternate set records is required`);
  }
  if (Array.isArray(o.alternates)) {
    // Issue #620: a set record's cap is a cap, so it is held to the base records' rule; the object names the set and the part.
    o.alternates.forEach((a, i) => {
      if (typeof a !== 'object' || a === null || Array.isArray(a)) {
        fail('PARTS_FIELD_TYPE', `${path} alternates[${i}]`, `is ${show(a)}; an alternate set object is required`);
        return;
      }
      const set = a as Record<string, unknown>;
      const at = `${path} alternates[${i}]${typeof set.name === 'string' ? ` (set "${set.name}")` : ''}`;
      if (!isPartName(set.name)) fail('PARTS_FIELD_TYPE', `${at} field "name"`, `is ${show(set.name)}; a file-name-safe set name is required`);
      if (!Array.isArray(set.records)) fail('PARTS_FIELD_TYPE', `${at} field "records"`, `is ${show(set.records)}; an array of alternate part records is required`);
      if ('scene' in set) {
        const scene = set.scene;
        if (typeof scene !== 'object' || scene === null || Array.isArray(scene)) fail('PARTS_FIELD_TYPE', `${at} field "scene"`, `is ${show(scene)}; an object is required`);
        else checkFigureMask((scene as Record<string, unknown>).figure_mask, `${at} scene field "figure_mask"`, fail);
      }
      if ('cut_ownership' in set) checkOwnership(set.cut_ownership, `${at} cut_ownership`, fail);
      if ('base_anchor' in set) {
        const names = new Set(Array.isArray(set.records) ? set.records.flatMap(v => typeof v === 'object' && v !== null && typeof v.name === 'string' ? [v.name] : []) : []);
        const patches = new Set(Array.isArray(set.records) ? set.records.flatMap(v => typeof v === 'object' && v !== null && typeof v.name === 'string' && typeof v.from === 'string' && v.from.startsWith('painting:') ? [v.name] : []) : []);
        problems.push(...baseAnchorProblems(set.base_anchor, `${at}.base_anchor`, names, patches, undefined, 'PARTS_ALT_BASE_ANCHOR'));
      }
      if (sizeOk && typeof scale === 'number') problems.push(...recordedFocusProblems(set, `${at}.focus`, size as number[], scale));
      if ('tips' in set || 'tips_source_size' in set) {
        const sourceSize = set.tips_source_size;
        if (!('tips' in set) || !Array.isArray(sourceSize) || sourceSize.length !== 2 || !sourceSize.every((n) => typeof n === 'number' && Number.isInteger(n) && n > 0)) {
          fail('PARTS_ALT_TIPS_SOURCE', `${at} tips_source_size`, 'requires the positive integer [source_width, source_height] used to normalize the tips; re-run assemble');
        } else if (sizeOk && typeof scale === 'number' && (Math.trunc(sourceSize[0] * scale) !== (size as number[])[0] || Math.trunc(sourceSize[1] * scale) !== (size as number[])[1])) {
          fail('PARTS_ALT_TIPS_SOURCE', `${at} tips_source_size`, 'does not produce rig_size at scale_rig_per_source; re-run assemble rather than guessing the normalization ratio');
        }
      }
      if ('tips' in set) {
        const t = set.tips;
        if (typeof t !== 'object' || t === null || Array.isArray(t) || Object.keys(t).length === 0) {
          fail('PARTS_ALT_TIPS', `${at} tips`, 'requires a non-empty bone-name map of finite [x, y] endpoints in rig-crop pixels');
        } else for (const [bone, point] of Object.entries(t)) {
          if (!Array.isArray(point) || point.length !== 2 || !point.every((n) => typeof n === 'number' && Number.isFinite(n))) {
            fail('PARTS_ALT_TIPS', `${at} tips.${bone}`, 'requires a finite [x, y] endpoint in rig-crop pixels');
          }
        }
      }
      // Issue #664: each front part is drawn on its front slot and hidden on its base slot, never both.
      if ('front' in set) {
        const slots = typeof set.slots === 'object' && set.slots !== null && !Array.isArray(set.slots) ? (set.slots as Record<string, unknown>) : {};
        const hides = Array.isArray(set.hides) ? set.hides : [];
        if (!Array.isArray(set.front) || set.front.length === 0 || !set.front.every((p) => typeof p === 'string')) {
          fail('PARTS_FIELD_TYPE', `${at} front`, `is ${show(set.front)}; a nonempty array of part names is required`);
        } else {
          for (const p of set.front as string[]) {
            if (!Object.hasOwn(slots, `${p}${FRONT_SUFFIX}`) || !hides.includes(p)) {
              fail('PARTS_FIELD_TYPE', `${at} front "${p}"`, `requires slots."${p}${FRONT_SUFFIX}" and "${p}" in hides; re-run assemble`);
            }
          }
        }
      }
      if (!Array.isArray(set.records)) return;
      if (set.records.some((p) => typeof p === 'object' && p !== null && !Array.isArray(p) && typeof p.limb === 'object' && p.limb !== null && ('hybrid' in p.limb || 'band' in p.limb))) checkLimbRecords(set.records, `${at} `, fail, false);
      const setPairs = new Set<string>();
      set.records.forEach((p, j) => {
        if (typeof p !== 'object' || p === null || Array.isArray(p)) {
          fail('PARTS_FIELD_TYPE', `${at} records[${j}]`, `is ${show(p)}; a part object is required`);
          return;
        }
        const r = p as Record<string, unknown>;
        const recordAt = `${at} records[${j}]`;
        if (!isPartName(r.name)) fail('PARTS_FIELD_TYPE', `${recordAt} field "name"`, `is ${show(r.name)}; a file-name-safe part name is required`);
        if ('depth' in r) problems.push(...partDepthProblems(r.depth, `${recordAt} depth`));
        const part817 = typeof r.name === 'string' ? `part "${r.name}"` : `records[${j}]`;
        if ('provenance' in r) checkProvenance(r.provenance, r.opaque_px, `${at} ${part817} provenance`, fail, 'depth' in r, { name: r.name, w: r.w, h: r.h });
        checkPaintingExtensionCount(r, `${at} ${part817}`, fail);
        if ('source_visibility' in r) checkSourceVisibility(r.source_visibility, r.opaque_px, `${at} ${part817}`, fail);
        if ('source_state_map' in r) checkSourceStateMap(r, `${at} ${part817}`, fail);
        if ('source_overlaps' in r) checkSourceOverlaps(r.source_overlaps, r, (set.records as unknown[]).map(q => (q as Record<string, unknown> | null)?.name), j, `${at} ${part817}`, fail, setPairs);
        const l = r[LIMB_KEY];
        if (typeof l !== 'object' || l === null || Array.isArray(l) || !('cap' in l)) return;
        const part = typeof r.name === 'string' ? `part "${r.name}"` : `records[${j}]`;
        checkCap((l as Record<string, unknown>).cap, `${at} ${part} field "${LIMB_KEY}" "cap"`, fail);
      });
    });
  }
  refuseIfAny(problems);
  return raw as PartsFile;
}

/** Same opt-in provenance rules on the base and a set; caps are already checked by the legacy set reader. */
function checkLimbRecords(recordsRaw: unknown[], prefix: string, fail: (code: string, object: string, detail: string) => void, caps = true): void {
  {
    // A limb segment (issue #349) names its limb, its index, the part it was cut from, its bone, and below a joint the joint and its cap.
    for (const p of recordsRaw) {
      if (typeof p !== 'object' || p === null || Array.isArray(p) || !(LIMB_KEY in p)) continue;
      const r = p as Record<string, unknown>;
      const object = `${prefix}part "${String(r.name)}" field "${LIMB_KEY}"`;
      const l = r[LIMB_KEY];
      if (typeof l !== 'object' || l === null || Array.isArray(l)) {
        fail('PARTS_FIELD_TYPE', object, `is ${show(l)}; an object {name, segment, of, bone, joint?, cap?} is required`);
        continue;
      }
      const q = l as Record<string, unknown>;
      for (const k of Object.keys(q)) if (!(LIMB_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${object} key "${k}"`, `is not a limb field; known: ${LIMB_KEYS.join(', ')}`);
      for (const k of ['name', 'of', 'bone'] as const) if (!(typeof q[k] === 'string' && q[k] !== '')) fail('PARTS_FIELD_TYPE', `${object} "${k}"`, `is ${show(q[k])}; a non-empty string is required`);
      if (!isCount(q.segment)) fail('PARTS_FIELD_TYPE', `${object} "segment"`, `is ${show(q.segment)}; the segment's index, a non-negative integer, is required`);
      const below = isCount(q.segment) && q.segment > 0;
      if (below !== ('joint' in q) || below !== ('cap' in q || 'hybrid' in q || 'band' in q) || ['cap', 'hybrid', 'band'].filter((k) => k in q).length > 1) fail('PARTS_FIELD_PRESENT', object, `segment ${show(q.segment)} with${'joint' in q ? '' : 'out'} a joint and with${'cap' in q ? '' : 'out'} a cap; a segment below a joint requires its joint and exactly one of cap, hybrid, or band; the upper segment has neither`);
      if ('joint' in q && !(typeof q.joint === 'string' && q.joint !== '')) fail('PARTS_FIELD_TYPE', `${object} "joint"`, `is ${show(q.joint)}; the joint's name is required`);
      // Issue #360: a declared range rides below a joint only, and holds the loader's rule — two degrees, rest in it.
      if ('range' in q) {
        const r = q.range;
        if (!below) fail('PARTS_FIELD_PRESENT', `${object} "range"`, `is on segment ${show(q.segment)}; a range is the bend of a joint, so only a segment below one (index above 0) carries it`);
        else if (!(Array.isArray(r) && r.length === 2 && r.every((n) => typeof n === 'number' && Number.isFinite(n)) && (r[0] as number) <= 0 && 0 <= (r[1] as number))) {
          fail('PARTS_FIELD_TYPE', `${object} "range"`, `is ${show(r)}; [min, max], two finite degrees from rest with min <= 0 <= max, is required — config.limbs' rule (CONFIG_LIMB_RANGE)`);
        }
      }
      for (const field of ['hybrid', 'band']) if (field in q) {
        const h = q[field];
        if (!below || typeof h !== 'object' || h === null || Array.isArray(h)) fail('PARTS_FIELD_TYPE', `${object} ${field}`, 'a band below a joint with {upper, width, at, axis} is required');
        else {
          const b = h as Record<string, unknown>;
          const pair = (v: unknown): v is number[] => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
          const keys = Object.keys(b).filter((k) => k !== 'measured_width').sort().join(',');
          if (keys !== (field === 'hybrid' ? 'at,axis,part,radius,upper,width' : 'at,axis,radius,upper,width') || (field === 'hybrid' && (typeof b.part !== 'string' || b.part === '')) || !(typeof b.radius === 'number' && Number.isFinite(b.radius) && b.radius > 0) || typeof b.upper !== 'string' || b.upper === '' || b.upper === q.bone || !(typeof b.width === 'number' && Number.isFinite(b.width) && b.width > 0) || !pair(b.at) || !pair(b.axis) || Math.abs(edgeLength(b.axis[0], b.axis[1]) - 1) > 1e-6 || (field === 'band' && 'range' in q)) fail('PARTS_FIELD_TYPE', `${object} ${field}`, `is ${show(h)}; distinct upper carrier, positive width, finite at, unit axis and no duplicate range are required`);
          if (Object.hasOwn(b, 'measured_width') && !(typeof b.measured_width === 'number' && Number.isFinite(b.measured_width))) {
            fail('PARTS_FIELD_TYPE', `${object} ${field}.measured_width`, `is ${show(b.measured_width)}; a finite centered source-run width is required`);
          }
        }
      }
      if (caps && 'cap' in q) checkCap(q.cap, `${object} "cap"`, fail);
    }
  }
  {
    const records = recordsRaw.filter((p): p is Record<string, unknown> => typeof p === 'object' && p !== null && !Array.isArray(p));
    for (const r of records) {
      const limb = r.limb;
      if (typeof limb !== 'object' || limb === null || Array.isArray(limb)) continue;
      const l = limb as Record<string, unknown>, h = l.hybrid;
      if (typeof l.band === 'object' && l.band !== null && !Array.isArray(l.band)) {
        const referring = records.filter((q) => {
          const ql = q.limb;
          if (typeof ql !== 'object' || ql === null || Array.isArray(ql)) return false;
          const qh = (ql as Record<string, unknown>).hybrid;
          return typeof qh === 'object' && qh !== null && !Array.isArray(qh) && (qh as Record<string, unknown>).part === r.name;
        });
        if (referring.length !== 1) fail('PARTS_HYBRID_PAIR', `${prefix}band "${String(r.name)}"`, `has ${referring.length} referring joints; exactly one matching rigid joint record is required — re-run assemble`);
      }
      if (typeof h !== 'object' || h === null || Array.isArray(h)) continue;
      const joint = h as Record<string, unknown>;
      const target = records.find((q) => q.name === joint.part);
      const record = (v: unknown): Record<string, unknown> | undefined => typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
      const bl = record(target?.limb);
      const b = record(bl?.band);
      const same = b !== undefined && b.measured_width === joint.measured_width && ['upper', 'width', 'radius', 'at', 'axis'].every((k) => JSON.stringify(b[k]) === JSON.stringify(joint[k]));
      if (bl === undefined || bl.name !== l.name || bl.segment !== l.segment || bl.bone !== l.bone || bl.of !== l.of || bl.joint !== l.joint || !same) fail('PARTS_HYBRID_PAIR', `${prefix}part "${String(r.name)}" hybrid "${String(joint.part)}"`, 'requires its matching band on the same source, joint, carriers and measured geometry');
    }
  }

}

const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/**
 * A limb segment's `cap` record (issue #349, with #360's disc, edge and band, #557's short_px and #579's ball): every key
 * a cap key, its fields of their kinds, and its counts consistent — one refusal naming `object` when any is not. A base
 * part's cap and a set record's cap (issue #620) are held to this one rule.
 */
function checkCap(c: unknown, object: string, fail: (code: string, object: string, detail: string) => void): void {
  const co = typeof c === 'object' && c !== null && !Array.isArray(c) ? (c as Record<string, unknown>) : null;
  const pt = (v: unknown, n: number): boolean => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));
  const ok =
    co !== null &&
    Object.keys(co).every((k) => (CAP_KEYS as readonly string[]).includes(k)) &&
    pt(co.at, 2) &&
    typeof co.width === 'number' &&
    typeof co.radius === 'number' &&
    pt(co.box, 4) &&
    isCount(co.layer_px) &&
    isCount(co.missing_px) &&
    (!('image_px' in co) || isCount(co.image_px)) &&
    (!('image_layer' in co) || ('image_px' in co && typeof co.image_layer === 'string' && co.image_layer !== '')) &&
    // Issue #360: a disc cap carries its count, a feathered edge its band and count, and neither carries them alone.
    ('shape' in co ? (co.shape === 'disc' || co.shape === 'ball') && isCount(co.upper_px) : !('upper_px' in co) || (isCount(co.upper_px) && co.upper_px > 0)) &&
    // Issue #579: a ball cap carries its lower half's three counts, its missing ones inside missing_px; no other cap carries them.
    (co.shape === 'ball'
      ? isCount(co.lower_px) && isCount(co.lower_kept_px) && isCount(co.lower_missing_px) && isCount(co.missing_px) && co.lower_missing_px <= co.missing_px
      : BALL_KEYS.every((k) => !(k in co))) &&
    // Issue #557: the shortfall by side, when written, adds up to the missing pixels, and is never written for none.
    (!('short_px' in co) || shortSides(co.short_px, co.missing_px)) &&
          // Issue #603: the pixels a set's exclusion took from the cap, written only when it took one.
          (!('excluded_px' in co) || (isCount(co.excluded_px) && co.excluded_px > 0)) &&
    ('edge' in co ? co.edge === 'feather' && typeof co.feather_radius === 'number' && Number.isFinite(co.feather_radius) && co.feather_radius >= 0 && isCount(co.feathered_px) : !('feather_radius' in co) && !('feathered_px' in co)) &&
    // Issue #360 (item 14): a placed cut carries its band, line and counts, the line inside the band; none of them rides alone.
    ('cut_band' in co
      ? isCount(co.cut_band) &&
        co.cut_band >= 1 &&
        Number.isInteger(co.cut_offset) &&
        Math.abs(co.cut_offset as number) <= co.cut_band &&
        pt(co.cut_at, 2) &&
        isCount(co.cut_crossed) &&
        isCount(co.joint_crossed) &&
        isCount(co.band_px) &&
        (co.cut_crossed as number) <= (co.joint_crossed as number) &&
        (!('stroke_luma_max' in co) || (isCount(co.stroke_luma_max) && co.stroke_luma_max <= 255))
      : CUT_KEYS.every((k) => !(k in co)));
  if (!ok) {
    fail(
      'PARTS_FIELD_TYPE',
      object,
      `is ${show(c)}; {at: [x, y], width, radius, box: [x, y, w, h], layer_px, image_px?, image_layer? (with image_px), missing_px, short_px? ({left, right}, adding up to missing_px, above 0), excluded_px? (above 0), shape? ("disc" or "ball", with upper_px; "ball" with lower_px, lower_kept_px and lower_missing_px, at most missing_px; without it upper_px? above 0), edge? ("feather", with feather_radius and feathered_px), cut_band? (with cut_offset inside the band, cut_at, cut_crossed at most joint_crossed, band_px, stroke_luma_max? 0..255)} is required`,
    );
  }
}
/** Issue #557: a cap's `short_px` — `{left, right}`, two counts and no other key, adding up to `missing`, above 0. */
function shortSides(v: unknown, missing: unknown): boolean {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return Object.keys(o).sort().join(',') === 'left,right' && isCount(o.left) && isCount(o.right) && o.left + o.right === missing && o.left + o.right > 0;
}

/**
 * The `single_run_pad` block (issue #366): every key known and present, each
 * an integer of its kind, and the block consistent with its definition and
 * with the rig — the margins are the centring of `file_size` on `side`
 * (`PARTS_SINGLE_RUN_PAD`, with the margins that centring gives), no side of
 * the file above `side`, and `rig_size` the file times `scale_rig_per_source`,
 * truncated, as `assemble` makes it. A record that disagrees would map a part
 * back to somewhere else in the file.
 */
function checkSingleRunPad(r: unknown, path: string, size: [number, number] | null, scale: number | null, fail: (code: string, object: string, detail: string) => void): void {
  const at = `${path} field "single_run_pad"`;
  if (typeof r !== 'object' || r === null || Array.isArray(r)) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(r)}; an object is required`);
    return;
  }
  const o = r as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!(SINGLE_RUN_PAD_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${path} single_run_pad key "${k}"`, `is not a single_run_pad field; known: ${SINGLE_RUN_PAD_KEYS.join(', ')}`);
  for (const k of SINGLE_RUN_PAD_KEYS) if (!(k in o)) fail('PARTS_FIELD_PRESENT', `${path} single_run_pad field "${k}"`, 'is absent and required');
  const fs = o.file_size;
  const fsOk = Array.isArray(fs) && fs.length === 2 && fs.every((n) => Number.isInteger(n) && (n as number) > 0);
  if ('file_size' in o && !fsOk) fail('PARTS_FIELD_TYPE', `${path} single_run_pad field "file_size"`, `is ${show(fs)}; [width, height] in positive integers is required`);
  const sideOk = Number.isInteger(o.side) && (o.side as number) > 0;
  if ('side' in o && !sideOk) fail('PARTS_FIELD_TYPE', `${path} single_run_pad field "side"`, `is ${show(o.side)}; a positive integer is required`);
  for (const k of ['left', 'top'] as const) if (k in o && !isCount(o[k])) fail('PARTS_FIELD_TYPE', `${path} single_run_pad field "${k}"`, `is ${show(o[k])}; a non-negative integer is required`);
  if (!fsOk || !sideOk || !isCount(o.left) || !isCount(o.top)) return;
  const [w, h] = fs as [number, number];
  const side = o.side as number;
  if (w > side || h > side) {
    fail('PARTS_SINGLE_RUN_PAD', at, `file_size is ${w}x${h} and side ${side}; a file no side of which is above the square it was padded to is required`);
    return;
  }
  if (w === side && h === side) {
    fail('PARTS_SINGLE_RUN_PAD', at, `file_size is ${w}x${h}, the ${side} square itself; a file that is the square has no pad, and no single_run_pad is written for it`);
    return;
  }
  const left = Math.floor((side - w) / 2);
  const top = Math.floor((side - h) / 2);
  if (o.left !== left || o.top !== top) {
    fail('PARTS_SINGLE_RUN_PAD', at, `has left ${String(o.left)}, top ${String(o.top)}; a ${w}x${h} file centred on a ${side} square is padded left ${left}, top ${top} (each margin floors, the right and the bottom take the remainder), and those are required`);
  }
  if (size !== null && scale !== null && (Math.trunc(w * scale) !== size[0] || Math.trunc(h * scale) !== size[1])) {
    fail('PARTS_SINGLE_RUN_PAD', at, `file_size ${w}x${h} times scale_rig_per_source ${scale} makes a ${Math.trunc(w * scale)}x${Math.trunc(h * scale)} rig, and rig_size is ${size[0]}x${size[1]}; the rig is the file at that scale, so they must agree`);
  }
}

/**
 * The `recomposite` block: every key known and present, every figure its
 * type, and the counts consistent with one another — the listed holes are the
 * largest `holes_listed` of `hole_count` (so there are `min` of the two),
 * largest first, their areas sum to at most `uncovered_error_px` (to exactly
 * it when every hole is listed), each area fits its box, each box is inside
 * the rig, and each bordering part is a part of this file.
 */
function checkRecomposite(r: unknown, path: string, [W, H]: [number, number], names: ReadonlySet<string>, fail: (code: string, object: string, detail: string) => void): void {
  const at = `${path} field "recomposite"`;
  if (typeof r !== 'object' || r === null || Array.isArray(r)) {
    fail('PARTS_FIELD_TYPE', at, `is ${show(r)}; an object is required`);
    return;
  }
  const b = r as Record<string, unknown>;
  for (const k of Object.keys(b)) if (!(RECOMPOSITE_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${at} key "${k}"`, `is not a recomposite field; known: ${RECOMPOSITE_KEYS.join(', ')}`);
  for (const k of RECOMPOSITE_KEYS) if (!(k in b)) fail('PARTS_FIELD_PRESENT', `${at} field "${k}"`, 'is absent and required');
  for (const k of RECOMPOSITE_COUNTS) if (k in b && !isCount(b[k])) fail('PARTS_FIELD_TYPE', `${at} field "${k}"`, `is ${show(b[k])}; a non-negative integer is required`);
  if ('mean_abs' in b && !(typeof b.mean_abs === 'number' && b.mean_abs >= 0 && b.mean_abs <= 255)) fail('PARTS_FIELD_TYPE', `${at} field "mean_abs"`, `is ${show(b.mean_abs)}; a number from 0 to 255 is required`);
  if ('within_share' in b && !(typeof b.within_share === 'number' && b.within_share >= 0 && b.within_share <= 1)) fail('PARTS_FIELD_TYPE', `${at} field "within_share"`, `is ${show(b.within_share)}; a number from 0 to 1 is required`);
  const [err, unc, count, listed] = [b.error_px, b.uncovered_error_px, b.hole_count, b.holes_listed].map((v) => (isCount(v) ? v : null));
  if (err !== null && err > W * H) fail('PARTS_COUNTS_ADD_UP', at, `error_px ${err} is above the ${W}x${H} rig's ${W * H} pixels`);
  if (err !== null && unc !== null && unc > err) fail('PARTS_COUNTS_ADD_UP', at, `uncovered_error_px ${unc} is above error_px ${err}; at most error_px is required`);
  if (unc !== null && count !== null && (count > unc || (count === 0) !== (unc === 0))) {
    fail('PARTS_COUNTS_ADD_UP', at, `hole_count ${count} with uncovered_error_px ${unc}; at least one pixel per hole, and no hole exactly when no uncovered pixel, is required`);
  }
  if (!('holes' in b)) return;
  if (!Array.isArray(b.holes)) {
    fail('PARTS_FIELD_TYPE', `${at} field "holes"`, `is ${show(b.holes)}; an array is required`);
    return;
  }
  if (count !== null && listed !== null && b.holes.length !== Math.min(count, listed)) {
    fail('PARTS_COUNTS_ADD_UP', `${at} field "holes"`, `lists ${b.holes.length} hole(s); the largest min(hole_count ${count}, holes_listed ${listed}) = ${Math.min(count, listed)} is required`);
  }
  let sum = 0;
  let prev: number | null = null;
  b.holes.forEach((h, i) => {
    const hat = `${at} holes[${i}]`;
    if (typeof h !== 'object' || h === null || Array.isArray(h)) {
      fail('PARTS_FIELD_TYPE', hat, `is ${show(h)}; an object is required`);
      return;
    }
    const o = h as Record<string, unknown>;
    for (const k of Object.keys(o)) if (!(HOLE_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${hat} key "${k}"`, `is not a hole field; known: ${HOLE_KEYS.join(', ')}`);
    for (const k of HOLE_KEYS) if (!(k in o)) fail('PARTS_FIELD_PRESENT', `${hat} field "${k}"`, 'is absent and required');
    for (const k of ['px', 'x', 'y', 'w', 'h'] as const) if (k in o && !isCount(o[k])) fail('PARTS_FIELD_TYPE', `${hat} field "${k}"`, `is ${show(o[k])}; a non-negative integer is required`);
    const [px, x, y, w, hh] = [o.px, o.x, o.y, o.w, o.h].map((v) => (isCount(v) ? v : null));
    if (px !== null) {
      sum += px;
      if (px < 1) fail('PARTS_COUNTS_ADD_UP', hat, 'px 0; a hole has at least one pixel');
      if (prev !== null && px > prev) fail('PARTS_HOLES_LARGEST_FIRST', hat, `px ${px} is above holes[${i - 1}]'s ${prev}; the holes are listed largest first`);
      prev = px;
    }
    if (x !== null && y !== null && w !== null && hh !== null) {
      if (w < 1 || hh < 1 || x + w > W || y + hh > H) fail('PARTS_BOX_INSIDE_RIG', hat, `box ${x},${y} ${w}x${hh}; a non-empty box inside the ${W}x${H} rig is required`);
      else if (px !== null && px > w * hh) fail('PARTS_COUNTS_ADD_UP', hat, `px ${px} is above its ${w}x${hh} box's ${w * hh} pixels`);
    }
    if (!('borders' in o)) return;
    if (!Array.isArray(o.borders)) {
      fail('PARTS_FIELD_TYPE', `${hat} field "borders"`, `is ${show(o.borders)}; an array of {part, px} is required`);
      return;
    }
    o.borders.forEach((bd, j) => {
      const bat = `${hat} borders[${j}]`;
      if (typeof bd !== 'object' || bd === null || Array.isArray(bd)) {
        fail('PARTS_FIELD_TYPE', bat, `is ${show(bd)}; an object {part, px} is required`);
        return;
      }
      const q = bd as Record<string, unknown>;
      for (const k of Object.keys(q)) if (!(BORDER_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${bat} key "${k}"`, `is not a border field; known: ${BORDER_KEYS.join(', ')}`);
      for (const k of BORDER_KEYS) if (!(k in q)) fail('PARTS_FIELD_PRESENT', `${bat} field "${k}"`, 'is absent and required');
      if ('px' in q && !(isCount(q.px) && q.px >= 1)) fail('PARTS_FIELD_TYPE', `${bat} field "px"`, `is ${show(q.px)}; a pixel count of at least 1 is required`);
      if ('part' in q && !(typeof q.part === 'string' && names.has(q.part))) fail('PARTS_HOLE_PART_KNOWN', `${bat} field "part"`, `is ${show(q.part)}; a part this file lists is required`);
    });
  });
  if (unc !== null && sum > unc) fail('PARTS_COUNTS_ADD_UP', `${at} field "holes"`, `the listed holes hold ${sum} px, above uncovered_error_px ${unc}`);
  if (unc !== null && count !== null && b.holes.length === count && sum !== unc && sum <= unc) {
    fail('PARTS_COUNTS_ADD_UP', `${at} field "holes"`, `every one of the ${count} hole(s) is listed and they hold ${sum} px; uncovered_error_px ${unc} is required`);
  }
}
