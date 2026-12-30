// Shared pixel thresholds and arithmetic for projection, seams and measurements.
export const f32 = Math.fround;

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

export function maxDiff(a: Uint8ClampedArray, i: number, b: Uint8ClampedArray, j: number): number {
  return Math.max(Math.abs(a[i] - b[j]), Math.abs(a[i + 1] - b[j + 1]), Math.abs(a[i + 2] - b[j + 2]));
}
