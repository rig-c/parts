import type { PlanEntry } from './config.ts';
import { CORE_ALPHA, OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { fillHoles, newMask, newRaster, type Raster } from './raster/index.ts';
import { COVERED_ALPHA, ERROR_LIMIT, maxDiff } from './assemble-pixels.ts';
import type { PlacedPart } from './assemble-seam.ts';
import { assertMask, assertRaster, gridPixels, placedAlphaMask } from './assemble-recomposite-grid.ts';
import { type HoleKindSummary, summarizeKindMask } from './assemble-recomposite-holes.ts';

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
  const n = gridPixels(W, H, 'scene figure canvas');
  const inside = new Uint8Array(n);
  for (const [i, r] of fullRig.entries()) {
    assertRaster(r, W, H, `full-run raster[${i}]`);
    for (let p = 0; p < n; p++) if (r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) inside[p] = 1;
  }
  return inside;
}

/** The figure as an image, the mask `assemble` writes beside the recomposite: opaque white where the figure is, opaque black elsewhere. */
export function figureImage(inside: Uint8Array, W: number, H: number): Raster {
  gridPixels(W, H, 'figure canvas');
  assertMask(inside, W, H, 'figure mask');
  const r = newRaster(W, H);
  for (let p = 0; p < W * H; p++) {
    const v = inside[p] === 1 ? 255 : 0;
    r.data.set([v, v, v, 255], p * 4);
  }
  return r;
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
  const n = gridPixels(W, H, 'figure canvas');
  assertRaster(srcr, W, H, 'source painting');
  assertMask(inside, W, H, 'figure mask');
  let figurePx = 0;
  for (let p = 0; p < n; p++) figurePx += inside[p];
  const core = newMask(W, H);
  for (const { rig } of fullRig) {
    assertRaster(rig, W, H, 'full-run figure raster');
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
  const partSupport = placedAlphaMask(parts, W, H, OPAQUE_ALPHA_ABOVE);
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
