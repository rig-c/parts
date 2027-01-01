import { COVERED_ALPHA } from './assemble-pixels.ts';
import { paintedFigure, type PlacedPart } from './assemble-seam.ts';
import { assertMask, assertRaster, coveredMask, errorMask, gridPixels, placedAlphaMask } from './assemble-recomposite-grid.ts';
import { type Components, connectedComponents, fillHoles, type Mask, newMask, type Raster } from './raster/index.ts';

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
    const x0 = Math.max(0, p.x, s.left - 1);
    const x1 = Math.min(W - 1, p.x + p.w - 1, s.left + s.width);
    const y0 = Math.max(0, p.y, s.top - 1);
    const y1 = Math.min(H - 1, p.y + p.h - 1, s.top + s.height);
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
  assertRaster(srcr, W, H, 'source painting');
  const stack = { width: W, height: H, data: placedAlphaMask(parts, W, H, 0) };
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

export function summarizeKindMask(mask: Mask): HoleKindSummary {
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
  gridPixels(W, H, 'uncovered error canvas');
  assertMask(err, W, H, 'recomposite error mask');
  assertMask(covered, W, H, 'part coverage mask');
  assertMask(anyLayer, W, H, 'layer coverage mask');
  const noLayerMask = newMask(W, H);
  const betweenMask = newMask(W, H);
  for (let p = 0; p < W * H; p++) {
    if (err[p] !== 1 || covered[p] !== 0) continue;
    if (anyLayer[p] === 0) noLayerMask.data[p] = 1;
    else betweenMask.data[p] = 1;
  }
  return { noLayer: summarizeKindMask(noLayerMask), betweenLayers: summarizeKindMask(betweenMask) };
}
