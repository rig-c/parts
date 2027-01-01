import type { Problem } from './errors.ts';
import type { Mask } from './raster/index.ts';
import { GRID, snap } from './contour-sampling.ts';
import { type AlphaMask, findSelfIntersection, MeshError, prunePolygon, signedArea, simplifyClosedPolygon, traceAlphaOutline } from '@rig-c/core/mesh';

/**
 * Is the whole number `k` (0 ≤ k < 2^53) at most `margin²`, exactly? `margin`
 * is a finite double ≥ 0, which is exactly `n / 2^s` for whole numbers n and
 * s (doubling a double is exact, and a finite one becomes whole within 1074
 * doublings); the comparison is `k · 4^s ≤ n²` in `BigInt`. No square is
 * rounded, so a margin of exactly √2's double, or 1.5, decides the pixel at
 * squared distance 2 by its exact value, not by `margin * margin`'s rounding.
 */
export function withinMarginSquared(k: number, margin: number): boolean {
  let n = margin;
  let s = 0n;
  while (!Number.isInteger(n)) {
    n *= 2;
    s++;
  }
  const whole = BigInt(n);
  return BigInt(k) * 4n ** s <= whole * whole;
}

/**
 * The offsets `(dx, dy)` of the margin's disc: every pair of whole numbers
 * with `dx² + dy² ≤ margin²` ({@link withinMarginSquared}), row-major from
 * (−r, −r), r = ⌊margin⌋. Margin 1: the four neighbours and the centre;
 * √2 ≤ margin < 2: the 3x3 block; margin 2: the 3x3 block and (±2, 0), (0, ±2).
 */
export function marginDisc(margin: number): Array<[number, number]> {
  const r = Math.floor(margin);
  const out: Array<[number, number]> = [];
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (withinMarginSquared(dx * dx + dy * dy, margin)) out.push([dx, dy]);
  return out;
}

/** Half-widths for nonnegative row offsets, bounded by the largest offsets the mask can contain. */
function discHalfWidths(margin: number, w: number, h: number): number[] {
  const r = Math.floor(margin);
  const maxDy = Math.min(r, h - 1);
  let dx = Math.min(r, w - 1);
  const widths: number[] = [];
  for (let dy = 0; dy <= maxDy; dy++) {
    // The width cannot increase as the vertical offset grows, and dx = 0 always fits.
    while (!withinMarginSquared(dx * dx + dy * dy, margin)) dx--;
    widths.push(dx);
  }
  return widths;
}

/** The silhouette grown by the margin, and what each step added (see {@link growSilhouette}). */
export interface GrownSilhouette {
  mask: Mask;
  /** Pixels the growth added: centre within the margin of a pixel of the filled silhouette, not in it. */
  grownPixels: number;
  /** Pixels the pinch fill added, after the growth. */
  pinchFilledPixels: number;
  /** Passes of the pinch fill that added a pixel (0 when the growth made no pinch). */
  pinchFillPasses: number;
}

/** Every pixel corner where two set pixels meet diagonally with both others clear — rig-c's diagonal pinch — as the clear pixels' indices. */
function pinchPixels(data: Uint8Array, w: number, h: number): number[] {
  const out: number[] = [];
  for (let y = 0; y + 1 < h; y++) {
    for (let x = 0; x + 1 < w; x++) {
      const tl = y * w + x;
      const tr = tl + 1;
      const bl = tl + w;
      const br = bl + 1;
      if (data[tl] && data[br] && !data[tr] && !data[bl]) out.push(tr, bl);
      else if (data[tr] && data[bl] && !data[tl] && !data[br]) out.push(tl, br);
    }
  }
  return out;
}

/**
 * The silhouette the outline is traced from (the ruling on issue #106). `filled`
 * is the kept island with its holes filled, F.
 *
 * 1. **Growth.** A pixel joins when its centre lies within `margin` of the
 *    centre of a pixel of F — Euclidean, centre to centre, decided exactly
 *    ({@link withinMarginSquared}). That is the distance `measureAuthoredMeshFit`
 *    measures overshoot in, so every grown pixel has an overshoot of at most
 *    the margin. The pixel of F nearest to a pixel outside it is on F's edge
 *    (a pixel of F whose four neighbours are all in F has one strictly nearer
 *    to the outside pixel), so stamping the disc at the edge pixels of F is
 *    exact. Each disc row is a contiguous span, clipped to the mask's row.
 *    Margin 0 grows nothing.
 * 2. **Pinch fill.** Growth can leave two grown pixels meeting only at a
 *    corner (a 1 px crack running diagonally between two strands), which
 *    rig-c's tracer refuses. Every such pinch is the growth's: F has none
 *    (a 4-connected island touching itself at a corner encloses one of the two
 *    clear pixels, which is then a hole and filled; selftest `CE08` checks it
 *    over every 4x4 mask), and at margin ≥ 1 a pixel of F would put its four
 *    neighbours in G. **Rule:** one pass finds every pinch of the current set
 *    and adds BOTH clear pixels of each — both, because choosing one of two
 *    symmetric pixels is a choice nothing decides; all of a pass at once, so
 *    no scan order decides anything — and passes repeat until one finds no
 *    pinch. **Termination:** a pass that finds a pinch adds at least two
 *    pixels not yet set, so there are at most `w·h / 2` passes. A filled pixel
 *    is a 4-neighbour of a grown one; how far it lies from the art is what the
 *    overshoot check measures, not assumed.
 */
export function growSilhouette(filled: Mask, margin: number): GrownSilhouette {
  const { width: w, height: h, data } = filled;
  const out = new Uint8Array(data);
  if (margin >= 1 && w > 0 && h > 0) {
    const widths = discHalfWidths(margin, w, h);
    const maxDy = widths.length - 1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!data[i]) continue;
        if (x > 0 && data[i - 1] && x < w - 1 && data[i + 1] && y > 0 && data[i - w] && y < h - 1 && data[i + w]) continue;
        const last = Math.min(h - 1, y + maxDy);
        for (let ny = Math.max(0, y - maxDy); ny <= last; ny++) {
          const dx = widths[Math.abs(ny - y)];
          const row = ny * w;
          out.fill(1, row + Math.max(0, x - dx), row + Math.min(w, x + dx + 1));
        }
      }
    }
  }
  let grownPixels = 0;
  for (let i = 0; i < out.length; i++) if (out[i] && !data[i]) grownPixels++;
  let pinchFilledPixels = 0;
  let pinchFillPasses = 0;
  for (let found = pinchPixels(out, w, h); found.length > 0; found = pinchPixels(out, w, h)) {
    for (const i of found) {
      if (out[i]) continue;
      out[i] = 1;
      pinchFilledPixels++;
    }
    pinchFillPasses++;
  }
  return { mask: { width: w, height: h, data: out }, grownPixels, pinchFilledPixels, pinchFillPasses };
}

/** The art a threshold makes: alpha above it, as a 0/1 mask. */
export function artMask(mask: AlphaMask, threshold: number): Mask {
  const data = new Uint8Array(mask.width * mask.height);
  for (let i = 0; i < data.length; i++) data[i] = mask.alpha[i] > threshold ? 1 : 0;
  return { width: mask.width, height: mask.height, data };
}
/** The outline stage's result: the outline in walk order (px, on the {@link GRID}) and what the silhouette was. */
export interface ContourOutline {
  outline: Array<[number, number]>;
  /** Corner-lattice points of the traced silhouette, before simplification. */
  tracedVertices: number;
  grown: GrownSilhouette;
  /** rigc's `holePixels` of the grown silhouette's trace (0 at margin 0, where the trace is F's and F has no hole). */
  grownHolePixels: number;
}

/**
 * The outline of a filled silhouette F (a 0/1 mask of the part's size: the
 * kept island with its holes filled), or every problem that refuses it:
 *
 * 1. rig-c's `traceAlphaOutline` reads F itself first, so a diagonal
 *    pinch in F is refused in rigc's words (`CONTOUR_TRACE`) at every margin,
 *    before the growth could hide it — the pinch fill below resolves only the
 *    pinches the growth made. (F built from one 4-connected island by
 *    `fillHoles` has none, `CE08`; this is the guard, and `CE07` plants one.)
 * 2. F grows by `margin` and the growth's pinches are filled
 *    ({@link growSilhouette}); at margin 0 nothing grows and F's own trace is
 *    the one used.
 * 3. That silhouette is traced (`traceAlphaOutline`), simplified at
 *    `tolerance` (`simplifyClosedPolygon`), clamped to the window, snapped to
 *    the {@link GRID} and pruned (`prunePolygon`). There is no offset: the
 *    trace runs on whole pixel corners, so clamp and snap move nothing.
 * 4. Douglas–Peucker can still cross an outline over itself, and an outline
 *    under three vertices or enclosing no area is no outline: both
 *    `CONTOUR_SELF_INTERSECTION`, before any triangle is made.
 */
export function contourOutline(part: string, filled: Mask, threshold: number, tolerance: number, margin: number): ContourOutline | Problem[] {
  const object = `contour mesh "${part}"`;
  const { width: w, height: h } = filled;
  const trace = (m: Mask): ReturnType<typeof traceAlphaOutline> | Problem[] => {
    try {
      return traceAlphaOutline({ width: w, height: h, alpha: m.data }, 1);
    } catch (err) {
      if (!(err instanceof MeshError)) throw err;
      return [{ code: 'CONTOUR_TRACE', object, detail: `rig-c's traceAlphaOutline refused it at alpha above ${threshold}: ${err.message}` }];
    }
  };
  const silhouette = trace(filled);
  if (Array.isArray(silhouette)) return silhouette;
  const grown = growSilhouette(filled, margin);
  const traced = margin === 0 ? silhouette : trace(grown.mask);
  if (Array.isArray(traced)) return traced;
  const simple = simplifiedOutline(object, traced.outline, w, h, tolerance, margin);
  if ('problems' in simple) return simple.problems;
  return { outline: simple.outline, tracedVertices: traced.outline.length, grown, grownHolePixels: margin === 0 ? 0 : traced.holePixels };
}

/**
 * A traced outline simplified at `tolerance` (`simplifyClosedPolygon`), clamped to the window, snapped to the
 * {@link GRID} and pruned (`prunePolygon`) — {@link contourOutline}'s step 3 — or the `CONTOUR_SELF_INTERSECTION`
 * that refuses it (step 4). `object` is the refusal's object.
 */
export function simplifiedOutline(object: string, traced: Array<[number, number]>, w: number, h: number, tolerance: number, margin: number): { outline: Array<[number, number]> } | { problems: Problem[] } {
  const simplified = simplifyClosedPolygon(traced, tolerance);
  const snapped = simplified.map(([x, y]) => [snap(Math.min(w, Math.max(0, x))) / GRID, snap(Math.min(h, Math.max(0, y))) / GRID] as [number, number]);
  const outline = prunePolygon(snapped);
  if (outline.length < 3 || signedArea(outline) <= 0 || findSelfIntersection(outline) !== null) {
    const crossing = outline.length < 3 ? null : findSelfIntersection(outline);
    return {
      problems: [
        {
          code: 'CONTOUR_SELF_INTERSECTION',
          object,
          detail:
            crossing !== null
              ? `after margin ${margin} px and tolerance ${tolerance} px its simplified outline's edge ${crossing[0]} meets edge ${crossing[1]}; an outline that touches itself nowhere is required — lower the tolerance`
              : `after margin ${margin} px and tolerance ${tolerance} px its outline has ${outline.length} vertices enclosing ${outline.length < 3 ? 0 : signedArea(outline)} px² (clockwise on screen is positive); 3 or more enclosing a positive area are required — lower the tolerance`,
        },
      ],
    };
  }
  return { outline };
}
