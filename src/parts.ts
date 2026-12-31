import { assemblyFieldDigest, isSplitTakeMetadataField } from './assembly-reading.ts';
import { takenSourceProblems, type TakenLayerSource } from './takesource.ts';
import type { CutOwnership, PixelProvenance } from './provenance.ts';
import { baseAnchorProblems, type BaseAnchor } from './baseanchor.ts';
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
import { checkOccluderGrow, checkOccluderGuard, checkOccluderPlates, checkOwnership } from './parts-occluders.ts';
import { checkPaintingExtensionCount, checkProvenance } from './parts-provenance.ts';
import { show, LIMB_KEY, SINGLE_RUN_PAD_KEYS, RECOMPOSITE_KEYS, HOLE_KEYS, checkLimbRecords, checkCap, checkSingleRunPad, checkRecomposite } from './parts-records.ts';
import { COUNT_KEYS, CUT_FROM_KEY, FRINGE_KEY, PART_KEYS, readFrom, REQUIRED_KEYS, SCENE_KEYS, tagOf, VISIBILITY_KEYS } from './parts-schema.ts';
import { serializeParts } from './parts-serialization.ts';
import { checkSourceOverlaps, checkSourceStateMap, checkSourceVisibility, SOURCE_UNDECIDED_REASONS } from './parts-source-states.ts';
import { recordedFocusProblems } from './setfocus.ts';
import type { PosePoints } from './skeleton.ts';

export { OCCLUDER_PLATE_KEYS, OCCLUDER_GROW_KEYS, OCCLUDER_GUARD_KEYS } from './parts-occluders.ts';
export { SINGLE_RUN_PAD_KEYS, RECOMPOSITE_KEYS, HOLE_KEYS };
export { PART_KEYS, readFrom, SCENE_KEYS, tagOf, VISIBILITY_KEYS };
export { serializeParts };
export { orderedSourceOverlap, orderedSourceVisibility } from './parts-source-states.ts';
export { SOURCE_UNDECIDED_REASONS };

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

/** Where a part came from: a See-through run and a v3 tag or an author-made layer's `author:<label>` (issue #256), or the painting itself for a patch. */
export type From = { run: 'full' | 'head'; tag: string } | { run: 'painting'; patch: string };

/** The `from` a patch's record carries. */
export const PAINTING_RUN = 'painting';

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

function checkFigureMask(value: unknown, object: string, fail: (code: string, object: string, detail: string) => void): void {
  if (value !== FIGURE_MASK_FILE) fail('PARTS_FIELD_TYPE', object, `is ${show(value)}; exactly "${FIGURE_MASK_FILE}" is required`);
}

function isPartName(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && !/[\\/]/.test(value) && !value.startsWith('.');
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
  // The returned manifest is the parsed object. A consumer must never see
  // an unvalidated inherited optional field as a declaration.
  for (const k of TOP_KEYS) {
    if (!Object.hasOwn(o, k) && k in o && !REQUIRED_TOP_KEYS.some(required => required === k)) {
      fail('PARTS_FIELD_PRESENT', `${path} field "${k}"`, 'is inherited; a declaration must be written in parts.json');
    }
  }
  for (const k of REQUIRED_TOP_KEYS) if (!Object.hasOwn(o, k)) fail('PARTS_FIELD_PRESENT', `${path} field "${k}"`, 'is absent and required');
  if (Object.hasOwn(o, 'replacement_record') && (typeof o.replacement_record !== 'string' || !REPLACEMENT_RECORD_PATH.test(o.replacement_record))) {
    fail('PARTS_FIELD_TYPE', `${path} field "replacement_record"`, 'requires a .parts-replacements/<lowercase sha256>.json path');
  }
  if (Object.hasOwn(o, 'assembly_config')) {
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

  if (Object.hasOwn(o, 'painting_in_rig')) {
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
  if (Object.hasOwn(o, 'rig_size') && !sizeOk) fail('PARTS_FIELD_TYPE', `${path} field "rig_size"`, `is ${show(size)}; [width, height] in positive integers is required`);
  const scale = o.scale_rig_per_source;
  if (Object.hasOwn(o, 'scale_rig_per_source') && !(typeof scale === 'number' && Number.isFinite(scale) && scale > 0)) {
    fail('PARTS_FIELD_TYPE', `${path} field "scale_rig_per_source"`, `is ${show(scale)}; a number above 0 is required`);
  }
  if (Object.hasOwn(o, 'ghost_px')) {
    const g = o.ghost_px;
    if (typeof g !== 'object' || g === null || Array.isArray(g)) fail('PARTS_FIELD_TYPE', `${path} field "ghost_px"`, `is ${show(g)}; an object of "<run>:<tag>" -> pixels is required`);
    else {
      for (const [k, v] of Object.entries(g as Record<string, unknown>)) {
        if (tagOf(k) === null) fail('PARTS_FROM_KNOWN', `${path} ghost_px key "${k}"`, 'is not "<full|head>:<v3 tag>" or "<full|head>:author:<label>" (a patch has no See-through layer, so no ghost count)');
        if (!(Number.isInteger(v) && (v as number) >= 0)) fail('PARTS_FIELD_TYPE', `${path} ghost_px "${k}"`, `is ${show(v)}; a pixel count is required`);
      }
    }
  }
  if (Object.hasOwn(o, 'parts') && !(Array.isArray(o.parts) && o.parts.length > 0)) fail('PARTS_FIELD_TYPE', `${path} field "parts"`, `is ${show(o.parts)}; a non-empty array is required`);
  if (Object.hasOwn(o, 'parts') && Array.isArray(o.parts)) {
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
      for (const k of REQUIRED_KEYS) if (!Object.hasOwn(r, k)) fail('PARTS_FIELD_PRESENT', `${label} field "${k}"`, 'is absent and required');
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
      if ('assembly_opaque_px' in r && (!Object.hasOwn(o, 'replacement_record') || assemblyOpaque === null || !Number.isSafeInteger(assemblyOpaque) ||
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
  if (Object.hasOwn(o, 'parts') && Array.isArray(o.parts)) {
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
  if (Object.hasOwn(o, 'parts') && Array.isArray(o.parts)) {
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
  if (Object.hasOwn(o, 'parts') && Array.isArray(o.parts)) checkLimbRecords(o.parts, '', fail);
  if (Object.hasOwn(o, 'motion_seams')) {
    const names = new Set((Array.isArray(o.parts) ? o.parts : []).flatMap(p => typeof p === 'object' && p !== null && typeof p.name === 'string' ? [p.name] : []));
    problems.push(...motionSeamProblems(o.motion_seams, names, `${path} motion_seams`, 'PARTS_MOTION_SEAM'));
  }
  if (Object.hasOwn(o, 'scene')) {
    const sc = o.scene;
    if (typeof sc !== 'object' || sc === null || Array.isArray(sc)) fail('PARTS_FIELD_TYPE', `${path} field "scene"`, `is ${show(sc)}; an object is required`);
    else {
      const r = sc as Record<string, unknown>;
      for (const k of Object.keys(r)) if (!(SCENE_KEYS as readonly string[]).includes(k)) fail('PARTS_KEY_KNOWN', `${path} scene key "${k}"`, `is not a scene field; known: ${SCENE_KEYS.join(', ')}`);
      for (const k of SCENE_KEYS) if (!(k in r)) fail('PARTS_FIELD_PRESENT', `${path} scene field "${k}"`, 'is absent and required');
      for (const k of ['figure_alpha_above', 'figure_px'] as const) if (k in r && !(Number.isInteger(r[k]) && (r[k] as number) >= 0)) fail('PARTS_FIELD_TYPE', `${path} scene field "${k}"`, `is ${show(r[k])}; a non-negative integer is required`);
      if ('figure_mask' in r) checkFigureMask(r.figure_mask, `${path} scene field "figure_mask"`, fail);
      if (!Object.hasOwn(o, 'recomposite')) fail('PARTS_FIELD_PRESENT', `${path} field "recomposite"`, 'is absent; a scene block says how the recomposite block beside it was measured, so it is required with one');
    }
  }
  if (Object.hasOwn(o, 'cut_ownership')) checkOwnership(o.cut_ownership, `${path} cut_ownership`, fail);
  if (Object.hasOwn(o, 'single_run_pad')) checkSingleRunPad(o.single_run_pad, path, sizeOk ? (size as [number, number]) : null, typeof scale === 'number' ? scale : null, fail);
  if (Object.hasOwn(o, 'occluder_plates')) checkOccluderPlates(o.occluder_plates, path, fail);
  if (Object.hasOwn(o, 'occluder_grow')) checkOccluderGrow(o.occluder_grow, path, fail);
  if (Object.hasOwn(o, 'occluder_guard')) checkOccluderGuard(o.occluder_guard, path, fail);
  if (Object.hasOwn(o, 'recomposite') && sizeOk) {
    const names = Array.isArray(o.parts) ? new Set(o.parts.map((p) => (typeof p === 'object' && p !== null ? (p as Record<string, unknown>).name : undefined)).filter((n): n is string => typeof n === 'string')) : new Set<string>();
    checkRecomposite(o.recomposite, path, size as [number, number], names, fail);
  }
  if (Object.hasOwn(o, 'alternates') && !Array.isArray(o.alternates)) {
    fail('PARTS_FIELD_TYPE', `${path} field "alternates"`, `is ${show(o.alternates)}; an array of alternate set records is required`);
  }
  if (Object.hasOwn(o, 'alternates') && Array.isArray(o.alternates)) {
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
