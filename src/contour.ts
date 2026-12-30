/**
 * The contour mesh: a part's alpha outline, traced and simplified by
 * rig-c's own functions, with interior vertices placed where they are
 * declared and a triangulation that never crosses the outline (issue #84). The
 * rig stage builds it for a mesh whose config entry says `contour` (step 2,
 * `src/rig.ts`); the lattice (`src/mesh.ts`) is untouched and stays the mode
 * of every entry that says `grid`.
 *
 * ## What it does, in order
 *
 * 1. **Art.** A pixel is art when its alpha is ABOVE `threshold` — the
 *    lattice's reading (`ART_ALPHA` in `src/mesh.ts`, the reference's
 *    `alpha > 8`). rig-c's tracer and fit counter read "at or above", so
 *    they are handed `threshold + 1`, which is the same set of pixels.
 * 2. **Islands and holes.** The art's 4-connected islands are counted
 *    (`connectedComponents`, 4-connectivity, rigc's own island rule); a second
 *    island holding any art pixel is refused with every island's pixel count
 *    (`CONTOUR_ONE_ISLAND`). Nothing is discarded and nothing falls back to the
 *    lattice — unless the caller declares `stray`, the largest island that may
 *    be left out ({@link strayIslands}): then islands other than the largest
 *    at or under that figure are taken out of the art before the trace, and
 *    the report says how many and how many pixels (`strayIslands`,
 *    `strayPixels`). A hole is filled, as rigc's trace and the lattice both
 *    fill it, and its area is reported (`filledHolePixels`). Or the caller
 *    declares `bridges` (issue #326), and every island is meshed and the
 *    pieces joined into one outline by bridges ({@link bridgedMesh}).
 * 3. **The outline** ({@link contourOutline}; issue #106 replaced rigc's
 *    `offsetPolygon`, which folded the outline over any notch narrower than
 *    twice the margin): the silhouette F — the kept island with its holes
 *    filled — is read by rigc's `traceAlphaOutline` first (a diagonal pinch in
 *    F itself stays rigc's refusal), then grown by the margin, centre to
 *    centre, and the diagonal pinches the growth made are filled
 *    ({@link growSilhouette}); that silhouette is traced by
 *    `traceAlphaOutline` → `simplifyClosedPolygon(tolerance)` → clamped to the
 *    part window → snapped to the {@link GRID} → `prunePolygon`, rigc's
 *    functions imported and never copied. A grown silhouette is a set of
 *    pixels, so its trace cannot cross itself; a notch narrower than about
 *    twice the margin grows shut. A margin above 0 and below 1 px adds no
 *    pixel and is refused by name. This module does not raise a margin by
 *    itself: a margin that clips art is refused (`CONTOUR_COVERAGE`). With
 *    `maxEdge` declared (issue #265), every simplified edge longer than it is
 *    then cut into equal pieces ({@link capOutlineEdges}); undeclared, nothing is.
 * 4. **Interior vertices are declared**, never inferred: see
 *    {@link interiorCandidates} for the candidates and {@link KEEP_FRACTION}
 *    for the one rule that keeps or drops each. Where the outline passes
 *    through a region's support, points are inserted on the outline at the
 *    region's spacing ({@link outlineInRegions}, issue #110): exactly on its
 *    edges, so the outline encloses the same set and only gains vertices.
 * 5. **Triangulation**: rigc's `earClip` of the outline (clockwise on screen,
 *    as the outline is), made constrained
 *    Delaunay by flipping; then each kept point inserted in order — the
 *    triangle that holds it is split in three, or the two that share the edge
 *    it lies on in four — and the Delaunay condition restored by flipping
 *    interior edges only. An outline edge belongs to one triangle and is never
 *    flipped, so no triangle crosses the outline. A last pass over every edge
 *    flips whatever is still not locally Delaunay, and the report counts what
 *    is left (`nonDelaunayEdges`, 0 on every mesh this module returns).
 * 6. **Refusals**, each naming the part, the rule, the value found and the
 *    value required (the settled comment on issue #84, §1): coverage — any art
 *    pixel outside the mesh; overshoot — past `margin + tolerance + 1` px;
 *    budget; topology ({@link contourTopologyProblems}); islands; and the
 *    parameters themselves. Every problem found is returned at once.
 * 7. **The report** ({@link ContourReport}): what the settled comment's §2
 *    lists, measured on the mesh that would be written.
 *
 * ## What margin a tolerance needs — measured, not raised
 *
 * `bun tools/contour_survey.ts` sweeps tolerance x margin (0, 1, 1.5, 2, 2.5,
 * 3) over five generated shapes (a disc, a ~70° triangle, a two-horned
 * crescent, a 2 px spike, a diagonal bar). The smallest margin that covers
 * every art pixel, over the five: 0 at tolerance 0.5; 1 at tolerance 1 and
 * 1.5; 1.5 at 2; 3 at 3 (the crescent; the others 1.5). No cell refuses
 * overshoot, and along each row, once a margin passes every larger one in the
 * sweep passes: before simplification a grown pixel lies within the margin of
 * art by definition (selftest `CE09`), where rigc's offset moved an acute
 * corner up to 4 x margin. That is the sweep's shapes; on a real part a
 * larger margin can close a gap whose enclosure lies further from the art than
 * the bound, which the overshoot check refuses (the issue #106 survey: one
 * public part passes at margin 1 and refuses at 1.5). Hence the module never
 * adjusts a margin; it refuses, and the author's figures are the ones it ran
 * at.
 *
 * ## Exactness, and what happens at every tie
 *
 * Every coordinate this module produces is snapped to {@link GRID} — integer
 * multiples of 1/256 px — and every predicate that decides topology runs on
 * those integers: orientation in doubles, exact because a part is at most
 * {@link MAX_SIDE} px a side, so a coordinate difference is under 2^24 units,
 * a product under 2^48 and a difference of two products under 2^49 < 2^53;
 * in-circle and point-to-segment distance in `BigInt`, which is exact at any
 * size. On those coordinates rig-c's own float predicates (`earClip`,
 * `prunePolygon`, `findSelfIntersection`, with their 1e-9 and 1e-12 slacks)
 * are exact too: a non-zero cross product of two grid differences is at least
 * 2^-16 px², far above either slack. So no topological decision here is made
 * by rounding noise. The growth is exact too: a squared pixel distance, a whole
 * number, against the margin's exact binary value ({@link withinMarginSquared}),
 * and the pinch fill is a set operation on pixels. The ties, each decided by a
 * stated rule:
 *
 * - **in-circle = 0** (four cocircular points — every square of a grid): the
 *   edge is NOT flipped, so a cocircular quad keeps the diagonal it had, which
 *   the fixed insertion order decides.
 * - **a point exactly on an interior edge**: the two triangles sharing it are
 *   split into four. A point on an outline edge cannot occur: every kept point
 *   is at least its keep radius (≥ 1 grid unit) from the outline.
 * - **two candidates at once**: none — candidates are tried one at a time in a
 *   fixed order, and the first triangle in index order that holds a point is
 *   the one split.
 * - **keep radius exactly met**: kept (the rule is `≥`).
 * - **smallest angle / largest edge ratio**: the first triangle in output
 *   order with the extreme value.
 *
 * What is NOT exact, said where it is: the circle region's boundary samples use
 * `Math.cos` / `Math.sin`, which an engine need not round correctly, so a
 * different engine could move a sampled point by one grid unit where the
 * value lies within an ulp of a rounding boundary; rigc's
 * `simplifyClosedPolygon` (and `offsetPolygon`, for a polygon region's band)
 * use `Math.hypot`, the same kind of function; and the
 * report's angles use `Math.acos` (reported to 6 decimals, decide nothing). All
 * other arithmetic is IEEE `+ − × ÷ √`, which every conforming engine rounds the
 * same way. Two runs on one engine are byte-identical (selftest `CT20`).
 *
 * ## The output's order
 *
 * Vertices: the outline first, in rigc's walk order (the hull Spine needs:
 * `hull` is a count, and the first `hull` vertices are the outline, in order),
 * then the kept interior points in the order they were kept. The outline's
 * shape does not depend on the regions; its vertices do only where a region's
 * support reaches it, which inserts points on the edges there
 * ({@link outlineInRegions}). So adding a region whose support reaches no
 * outline edge renumbers no hull vertex (`CT21`, `CE14`); one whose support
 * does keeps every hull vertex, in the same cyclic order and position from
 * index 0, and moves a vertex's index only by the points inserted before it in
 * walk order (`CE13`). Triangles: built wound as the outline is (clockwise on
 * screen) — the triangulation's predicates are written for that winding —,
 * rotated to start at its smallest index, and sorted, so the list does not
 * depend on the order the flips happened in; then written with each triple's
 * last two corners swapped (`counterClockwiseInSpineWorld`, `src/mesh.ts`), so
 * every triangle is counter-clockwise in Spine world, the winding rig-c's
 * `MQ_ORIENTATION` and its `SourceMesh` read (issue #126). The y flip does not
 * turn a loop over: before the swap, rig-c 2.20.3 read every triangle of
 * every contour mesh on the three public examples as clockwise in Spine world
 * (2,553 of 2,553 on demo). The swap keeps the order of the list and the first
 * index of every triple, so it is exactly `[a, b, c]` → `[a, c, b]`. The
 * automatic mode hands these triangles to rig-c as they are.
 */
import { type Problem } from './errors.ts';
import { counterClockwiseInSpineWorld } from './mesh.ts';
import { type Components, connectedComponents, fillHoles, type Mask } from './raster/index.ts';
import {
  type AlphaMask,
  earClip,
  findSelfIntersection,
  measureAuthoredMeshFit,
  MeshError,
  prunePolygon,
  signedArea,
  simplifyClosedPolygon,
  traceAlphaOutline,
} from '@rig-c/core/mesh';
import {
  GRID,
  type ContourParams,
  type TriangleFigure,
  type ContourBridge,
  type ContourFaintIsland,
  FAINT_ALPHA,
  type ContourMesh,
  parameterProblems,
  orient,
  type Candidate,
  snap,
  interiorCandidates,
  outlineInRegions,
  capOutlineEdges,
  keepPoints,
  segmentsMeet,
  type RibPlacement,
  placeRibs,
} from './contour-sampling.ts';
import { Triangulation, delaunayViolations, canonicalTriangles, twiceAreaUnits, unitsToPx2, contourTopologyProblems } from './contour-triangulation.ts';

export {
  GRID,
  MAX_SIDE,
  KEEP_FRACTION,
  MAX_RADIUS,
  type ContourCircleRegion,
  type ContourPolygonRegion,
  type ContourRegion,
  type ContourParams,
  type ContourChainRibs,
  type ContourRib,
  type TriangleFigure,
  type ContourReport,
  type ContourBridge,
  type ContourBridges,
  type ContourFaintIsland,
  FAINT_ALPHA,
  type ContourMesh,
  keepRadius,
  inCircle,
  type Candidate,
  interiorCandidates,
  outlineInRegions,
  capOutlineEdges,
  keepPoints,
  type RibPlacement,
  placeRibs,
} from './contour-sampling.ts';
export { delaunayViolations, contourTopologyProblems } from './contour-triangulation.ts';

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
 *    to the outside pixel), so stamping the {@link marginDisc} at the edge
 *    pixels of F is exact. Margin 0 grows nothing.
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
  const disc = marginDisc(margin);
  if (disc.length > 1) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!data[i]) continue;
        if (x > 0 && data[i - 1] && x < w - 1 && data[i + 1] && y > 0 && data[i - w] && y < h - 1 && data[i + w]) continue;
        for (const [dx, dy] of disc) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h) out[ny * w + nx] = 1;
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

/**
 * Coverage and overshoot, the two fit refusals, measured by rig-c's
 * `measureAuthoredMeshFit` (the settled comment names it): a pixel is covered
 * when its centre is in or on a triangle, and overshoot is the furthest a
 * covered pixel's centre sits from the nearest pixel of the filled silhouette
 * (all art plus what it encloses), centre to centre. That is the convention
 * the bound's `+ 1` is for — a pixel whose centre lands inside can sit up to a
 * pixel from the true edge (rigc's `contourOvershootBound`, whose `margin`
 * term is `margin × 4`, its offset's miter clamp; the settled bound here is
 * `margin`, and this module's grown silhouette keeps it before simplification).
 * The refusal on coverage is any art pixel uncovered, not rigc's 99.5 %.
 *
 * `connectivity` is how the background is flooded to find that silhouette
 * (rig-c 2.23.0's argument): 4 — the default, every reading this function
 * made before — or 8, the fill rig-c's `MQ_OVERSHOOT` reads, where a pocket
 * of background joined to the outside only at a corner is outside, so a mesh
 * spanning it overshoots. The two agree on every mask without such a pocket.
 * Only the overshoot depends on it; coverage counts art pixels, which no fill
 * moves.
 */
export function contourFit(
  part: string,
  mask: AlphaMask,
  threshold: number,
  bound: { margin: number; tolerance: number },
  vertices: ReadonlyArray<readonly [number, number]>,
  triangles: readonly number[],
  connectivity: 4 | 8 = 4,
): { problems: Problem[]; artPixels: number; coveredArt: number; coverage: number; overshoot: number; overshootBound: number } {
  const fit = measureAuthoredMeshFit(
    mask,
    threshold + 1,
    vertices.map(([x, y]) => [x, y] as [number, number]),
    [...triangles],
    connectivity,
  );
  const overshootBound = bound.margin + bound.tolerance + 1;
  const problems: Problem[] = [];
  const object = `contour mesh "${part}"`;
  if (fit.coveredArt < fit.artPixels) {
    problems.push({
      code: 'CONTOUR_COVERAGE',
      object,
      detail: `${fit.artPixels - fit.coveredArt} of ${fit.artPixels} art pixel(s) (alpha above ${threshold}) lie outside the mesh at tolerance ${bound.tolerance} px and margin ${bound.margin} px; every art pixel inside is required — art is never clipped, so raise the margin or lower the tolerance`,
    });
  }
  if (fit.overshoot > overshootBound) {
    problems.push({
      code: 'CONTOUR_OVERSHOOT',
      object,
      detail: `the mesh reaches ${fit.overshoot} px past the art${connectivity === 8 ? " (the background flooded 8-connected, as rig-c's MQ_OVERSHOOT reads it)" : ''}; at most margin ${bound.margin} + tolerance ${bound.tolerance} + 1 = ${overshootBound} px is required`,
    });
  }
  return { problems, artPixels: fit.artPixels, coveredArt: fit.coveredArt, coverage: fit.artPixels === 0 ? 0 : fit.coveredArt / fit.artPixels, overshoot: fit.overshoot, overshootBound };
}

const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;

/** The smallest angle and the largest edge ratio over the triangles, each with the first triangle that has it. */
export function triangleQuality(vertices: ReadonlyArray<readonly [number, number]>, triangles: readonly number[]): { smallestAngle: TriangleFigure; largestEdgeRatio: TriangleFigure } {
  let minAngle = Infinity;
  let minAt = -1;
  let maxRatio = -Infinity;
  let maxAt = -1;
  for (let t = 0; t < triangles.length; t += 3) {
    const p = [vertices[triangles[t]], vertices[triangles[t + 1]], vertices[triangles[t + 2]]];
    const len2 = [0, 1, 2].map((k) => {
      const a = p[(k + 1) % 3];
      const b = p[(k + 2) % 3];
      return (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]);
    });
    const len = len2.map(Math.sqrt);
    for (let k = 0; k < 3; k++) {
      // The angle at corner k, opposite side k, by the law of cosines.
      const cos = (len2[(k + 1) % 3] + len2[(k + 2) % 3] - len2[k]) / (2 * len[(k + 1) % 3] * len[(k + 2) % 3]);
      const deg = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
      if (deg < minAngle) {
        minAngle = deg;
        minAt = t / 3;
      }
    }
    const ratio = Math.max(...len) / Math.min(...len);
    if (ratio > maxRatio) {
      maxRatio = ratio;
      maxAt = t / 3;
    }
  }
  return { smallestAngle: { triangle: minAt, value: r6(minAngle) }, largestEdgeRatio: { triangle: maxAt, value: r6(maxRatio) } };
}

// ---------------------------------------------------------------------------
// the mesh
// ---------------------------------------------------------------------------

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
function simplifiedOutline(object: string, traced: Array<[number, number]>, w: number, h: number, tolerance: number, margin: number): { outline: Array<[number, number]> } | { problems: Problem[] } {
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

/**
 * The contour mesh of one part, or every problem that refuses it. `part` is
 * the name each refusal carries. Pure: same mask and parameters, same bytes.
 */
export function contourMesh(part: string, mask: AlphaMask, params: ContourParams): ContourMesh | Problem[] {
  const object = `contour mesh "${part}"`;
  const early = parameterProblems(part, mask, params);
  if (early.length > 0) return early;
  const { width: w, height: h } = mask;
  const { threshold, tolerance, margin } = params;

  const art = artMask(mask, threshold);
  const comp = connectedComponents(art, 4);
  const islands = comp.count - 1;
  if (islands === 0) {
    return [{ code: 'CONTOUR_PART_HAS_ART', object, detail: `its ${w}x${h} image has no pixel with alpha above ${threshold}; a mesh needs at least one art pixel` }];
  }
  if (params.bridges === true) return bridgedMesh(part, mask, params, comp);
  const split = strayIslands(comp.stats.map((s) => s.area), params.stray);
  if (split.refused !== null) {
    const sizes = comp.stats.slice(1).map((s) => `${s.area} px at (${s.left}, ${s.top})`);
    const declared = params.stray === undefined ? '' : ` With stray ${params.stray} px declared, ${split.refused}.`;
    return [
      {
        code: 'CONTOUR_ONE_ISLAND',
        object,
        detail: `its art (alpha above ${threshold}) is ${islands} separate 4-connected islands — ${sizes.join(', ')}; one island is required, because rig-c takes one closed outline per mesh.${declared} Nothing was discarded; the lattice mode stays available for this part`,
      },
    ];
  }
  // The islands left out are taken out of the art before anything is traced or measured: alpha 0 there, so the
  // trace, the coverage and the overshoot all read the one island that remains. Nothing else of the mask moves.
  let meshed = mask;
  let strayPixels = 0;
  if (split.leave.length > 0) {
    const out = new Set(split.leave);
    const alpha = new Uint8Array(mask.alpha);
    for (let i = 0; i < alpha.length; i++) if (out.has(comp.labels[i])) alpha[i] = 0;
    meshed = { width: w, height: h, alpha };
    for (const l of split.leave) strayPixels += comp.stats[l].area;
  }

  // The silhouette F: the kept island with its holes filled; contourOutline grows it, fills the growth's own
  // pinches, traces and simplifies it.
  const island = artMask(meshed, threshold);
  const filled = fillHoles(island);
  let filledHolePixels = 0;
  for (let i = 0; i < filled.data.length; i++) if (filled.data[i] && !island.data[i]) filledHolePixels++;
  const stage = contourOutline(part, filled, threshold, tolerance, margin);
  if (Array.isArray(stage)) return stage;
  const { grown } = stage;
  // issue #265: the cap cuts the simplified outline's long edges first; undeclared, the outline is the stage's own.
  const capped = params.maxEdge === undefined ? stage.outline : capOutlineEdges(stage.outline, params.maxEdge);
  let outline = outlineInRegions(capped, params.regions);
  // issue #188: the ribs' ends join the outline, and their interior points come first among the interior vertices.
  // None declared, nothing here runs and every list below is the one it always was.
  let ribs: RibPlacement | null = null;
  if ((params.ribs ?? []).length > 0) {
    const placed = placeRibs(part, outline, meshed, island, params);
    if (Array.isArray(placed)) return placed;
    ribs = placed;
    outline = placed.outline;
  }
  const held = ribs?.points ?? [];

  const hx = outline.map((q) => snap(q[0]));
  const hy = outline.map((q) => snap(q[1]));
  // A candidate outside the part window cannot be inside the outline (clamped to it), and dropping it first keeps
  // every coordinate the predicates see within the window — the exactness bound.
  const kept = keepPoints(hx, hy, interiorCandidates(w, h, params).filter((c) => c.x >= 0 && c.y >= 0 && c.x <= w * GRID && c.y <= h * GRID), ribs?.segments ?? []);
  const X = [...hx, ...held.map((c) => c.x), ...kept.map((c) => c.x)];
  const Y = [...hy, ...held.map((c) => c.y), ...kept.map((c) => c.y)];
  const H = outline.length;

  const mesh = new Triangulation(X, Y);
  const ears = earClip(outline);
  for (let t = 0; t < ears.length; t += 3) mesh.set(t / 3, ears[t], ears[t + 1], ears[t + 2]);
  mesh.legalizeAll();
  for (let k = 0; k < held.length + kept.length; k++) mesh.insert(H + k);
  const ribEdges: Array<[number, number]> = [];
  for (const rib of ribs?.ribs ?? []) {
    for (let k = 0; k + 1 < rib.vertices.length; k++) {
      const [a, b] = [rib.vertices[k], rib.vertices[k + 1]];
      ribEdges.push([a, b]);
      if (!mesh.constrain(a, b, mesh.count * mesh.count)) {
        return [{ code: 'CONTOUR_RIB_EDGE', object: `${object}, ${rib.name}`, detail: `its vertices ${a} and ${b} could not be joined by an edge — no edge crossing the segment between them could be flipped; a rib whose consecutive vertices the triangulation can join is required` }];
      }
    }
  }
  mesh.legalizeAll();

  const vertices = X.map((x, i) => [x / GRID, Y[i] / GRID] as [number, number]);
  const triangles = counterClockwiseInSpineWorld(canonicalTriangles(mesh.tri));
  const problems = contourTopologyProblems(part, vertices, triangles, H);
  const fit = contourFit(part, meshed, threshold, { margin, tolerance }, vertices, triangles, params.fitConnectivity ?? 4);
  problems.push(...fit.problems);
  if (params.budget !== undefined && vertices.length > params.budget) {
    problems.push({
      code: 'CONTOUR_BUDGET',
      object,
      detail: `has ${vertices.length} vertices (${H} on the outline, ${held.length + kept.length} inside); the declared budget is ${params.budget} — nothing is thinned to fit, so raise the spacing or the tolerance, or the budget`,
    });
  }
  if (problems.length > 0) return problems;

  const bySource = new Map<string, number>();
  for (const r of params.regions) bySource.set(`region "${r.name}"`, 0);
  bySource.set('background', 0);
  for (const c of kept) bySource.set(c.source, (bySource.get(c.source) as number) + 1);
  if (ribs !== null) bySource.set('ribs', held.length);
  const meshArea = unitsToPx2(twiceAreaUnits(hx, hy));
  return {
    vertices,
    triangles,
    hull: H,
    mask: meshed,
    ...(ribs === null ? {} : { ribs: ribs.ribs }),
    report: {
      boundaryVertices: H,
      interiorVertices: held.length + kept.length,
      interiorBySource: [...bySource].map(([source, n]) => ({ source, vertices: n })),
      triangles: triangles.length / 3,
      tracedVertices: stage.tracedVertices,
      artPixels: fit.artPixels,
      coveredArtPixels: fit.coveredArt,
      coverage: fit.coverage,
      overshoot: fit.overshoot,
      overshootBound: fit.overshootBound,
      ...(params.fitConnectivity === undefined ? {} : { fitConnectivity: params.fitConnectivity }),
      meshArea,
      enclosedTransparentArea: meshArea - fit.coveredArt,
      filledHolePixels,
      ...triangleQuality(vertices, triangles),
      nonDelaunayEdges: delaunayViolations(vertices, triangles, ribEdges),
      strayIslands: split.leave.length,
      strayPixels,
      grownPixels: grown.grownPixels,
      pinchFilledPixels: grown.pinchFilledPixels,
      grownHolePixels: stage.grownHolePixels,
      ...(ribs === null ? {} : { ribs: ribs.ribs }),
      ...(params.maxEdge === undefined ? {} : { outlineCut: capped.length - stage.outline.length }),
    },
  };
}

/**
 * The stray-island rule (issue #84, the amendment to the settled comment), on
 * the pixel counts of a part's 4-connected art islands — `areas[0]` is the
 * background and is not read, as `connectedComponents` numbers them.
 *
 * - One island: kept, nothing left out, whatever is declared.
 * - `stray` absent: a second island refuses, as the settled rule says.
 * - `stray` declared: the largest island is kept; every OTHER island holding
 *   `stray` art pixels or fewer is left out; any other island above the figure
 *   refuses. **Ties:** when two or more islands share the largest count, none
 *   of them is "the largest" — keeping one of two equal pieces would be a
 *   choice the declaration does not make — so the part refuses, naming the
 *   tie. A stray island that sits inside a hole of the kept island is left out
 *   of the art like any other; the hole it sits in is then filled as every
 *   hole is, so the mesh still spans it (its pixels count as filled hole).
 *
 * `leave` lists the labels left out, in label (raster-scan) order; `refused`
 * is null or the reason, in words a refusal can carry.
 */
export function strayIslands(areas: readonly number[], stray: number | undefined): { keep: number; leave: number[]; refused: string | null } {
  const n = areas.length - 1;
  if (n <= 1) return { keep: 1, leave: [], refused: null };
  if (stray === undefined) return { keep: -1, leave: [], refused: 'no stray figure is declared' };
  let largest = 0;
  for (let l = 1; l <= n; l++) largest = Math.max(largest, areas[l]);
  const tied: number[] = [];
  for (let l = 1; l <= n; l++) if (areas[l] === largest) tied.push(l);
  if (tied.length > 1) return { keep: -1, leave: [], refused: `${tied.length} islands share the largest count, ${largest} px, so no one island is the largest and none of them is left out` };
  const keep = tied[0];
  const leave: number[] = [];
  const above: number[] = [];
  for (let l = 1; l <= n; l++) {
    if (l === keep) continue;
    if (areas[l] <= stray) leave.push(l);
    else above.push(l);
  }
  if (above.length > 0) {
    return { keep: -1, leave: [], refused: `besides the largest (${largest} px) ${above.length} island(s) hold more than ${stray} px — ${above.map((l) => `${areas[l]} px`).join(', ')} — and only an island at or under the figure may be left out` };
  }
  return { keep, leave, refused: null };
}

// ---------------------------------------------------------------------------
// several islands joined by bridges (issue #326)
// ---------------------------------------------------------------------------

/** One grown silhouette of a bridged mesh: its outline (grid units, walk order), its kept interior points and its own triangles (local indices, wound as the triangulation builds them). */
interface BridgeUnit {
  hx: number[];
  hy: number[];
  kept: Candidate[];
  tri: number[];
  islands: number[];
}

/**
 * The bridged mesh (issue #326, Stage B; `bridges: true`). Stage A (`docs/evidence/island-draft.md`) measured the
 * join this builds by hand: rig-c reads one closed outline per mesh, and a bridge is what a join costs.
 *
 * 1. **Islands**, in this order. Dust first: an island that is not the largest (nor tied with it) and holds `stray`
 *    art px or fewer is left out as the one-island rule leaves it out. Then faint islands: one that is not the
 *    largest and whose every pixel has alpha under {@link FAINT_ALPHA} is left out the same way and named in
 *    `bridges.faint`. Every other island is kept, and step 3 bridges it whatever its bridge costs — overdraw is
 *    reported (`joins[].area`), never a reason to drop art.
 * 2. **Silhouettes, in the trace.** The kept islands with their holes filled grow together by the margin
 *    ({@link growSilhouette}, its pinch fill included), and each 4-connected piece of the grown set is one unit,
 *    traced on its own. Islands closer than about twice the margin grow into one unit and are traced as one
 *    silhouette; nothing is painted between them. A unit is traced, simplified, capped, refined in regions and
 *    triangulated exactly as a one-island mesh is (steps 3–5 of the module header).
 * 3. **Bridges.** The units are numbered by art px (most first, then raster order). The outline starts as unit
 *    0's; then, while a unit is apart, it takes the nearest pair of a vertex a on the joined outline and a vertex b
 *    of a unit still apart (squared distance on the grid, then the unit's number, a's position, b's index) whose
 *    quad holds: the joined outline runs a → b round the unit to b′ → a′, the quad (a, b, b′, a′) is two triangles
 *    wound as the mesh's, it crosses no outline edge of the joined outline or of any unit still apart and holds no
 *    other vertex, and the join passes {@link contourTopologyProblems}. Nearest first, so a unit is not joined
 *    across one still apart. Each bridge adds two triangles and keeps `2V − hull − 2`. When no pair holds,
 *    `CONTOUR_BRIDGE` names the silhouettes joined and apart (selftest `CT44` plants one: a tolerance that cuts an
 *    outline across its notch and through the unit sitting in it).
 * 4. **Readings.** Topology and the budget read the whole mesh; coverage and overshoot read the units' triangles
 *    only (a bridge spans the gap between islands by design, so it covers no art and reaches past it — its area
 *    is reported per bridge, `bridges.joins[].area`, and in `meshArea`). The three interior edges each bridge
 *    makes (its diagonal and the two outline edges it opens) are not asked to be Delaunay, as an outline edge
 *    is not.
 *
 * The F-level pinch guard of {@link contourOutline} is not run: a pinch between two islands is two islands, which
 * the growth joins (its pinch fill) or the bridge check reads as outlines that touch.
 */
function bridgedMesh(part: string, mask: AlphaMask, params: ContourParams, comp: Components): ContourMesh | Problem[] {
  const object = `contour mesh "${part}"`;
  const { width: w, height: h } = mask;
  const { threshold, tolerance, margin } = params;
  const n = comp.count - 1;
  let largest = 0;
  for (let l = 1; l <= n; l++) largest = Math.max(largest, comp.stats[l].area);
  const leave: number[] = [];
  for (let l = 1; l <= n; l++) if (comp.stats[l].area !== largest && params.stray !== undefined && comp.stats[l].area <= params.stray) leave.push(l);
  // Issue #326 (HQ's ruling): after dust, a faint island — every pixel's alpha under FAINT_ALPHA — is left out and
  // named; every other island is bridged whatever its bridge costs. The largest island (or a tie for it) is never left out.
  const peak = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < comp.labels.length; i++) if (comp.labels[i] > 0) peak[comp.labels[i]] = Math.max(peak[comp.labels[i]], mask.alpha[i]);
  const faint: number[] = [];
  for (let l = 1; l <= n; l++) if (comp.stats[l].area !== largest && !leave.includes(l) && peak[l] < FAINT_ALPHA) faint.push(l);
  let meshed = mask;
  let strayPixels = 0;
  if (leave.length > 0 || faint.length > 0) {
    const out = new Set([...leave, ...faint]);
    const alpha = new Uint8Array(mask.alpha);
    for (let i = 0; i < alpha.length; i++) if (out.has(comp.labels[i])) alpha[i] = 0;
    meshed = { width: w, height: h, alpha };
    for (const l of leave) strayPixels += comp.stats[l].area;
  }
  const keptIslands = new Set<number>();
  for (let l = 1; l <= n; l++) if (!leave.includes(l) && !faint.includes(l)) keptIslands.add(l);
  const left: ContourFaintIsland[] = faint
    .map((l) => ({ art: comp.stats[l].area, maxAlpha: peak[l], box: [comp.stats[l].left, comp.stats[l].top, comp.stats[l].width, comp.stats[l].height] as [number, number, number, number] }))
    .sort((a, b) => b.art - a.art || a.box[1] - b.box[1] || a.box[0] - b.box[0]);

  const island = artMask(meshed, threshold);
  const filled = fillHoles(island);
  let filledHolePixels = 0;
  for (let i = 0; i < filled.data.length; i++) if (filled.data[i] && !island.data[i]) filledHolePixels++;
  const grown = growSilhouette(filled, margin);
  const gc = connectedComponents(grown.mask, 4);
  // Each grown piece and the kept islands in it (an island inside another's hole is filled into that one's piece).
  const members = new Map<number, number[]>();
  for (let i = 0; i < comp.labels.length; i++) {
    const l = comp.labels[i];
    if (l === 0 || !keptIslands.has(l)) continue;
    const g = gc.labels[i];
    const list = members.get(g) ?? [];
    if (!list.includes(l)) list.push(l);
    members.set(g, list);
  }
  const order = [...members.keys()]
    .map((g) => ({ g, px: (members.get(g) as number[]).reduce((t, l) => t + comp.stats[l].area, 0) }))
    .sort((p, q) => q.px - p.px || p.g - q.g);

  const candidates = interiorCandidates(w, h, params).filter((c) => c.x >= 0 && c.y >= 0 && c.x <= w * GRID && c.y <= h * GRID);
  const units: BridgeUnit[] = [];
  let tracedVertices = 0;
  let grownHolePixels = 0;
  let outlineCut = 0;
  for (const [k, { g, px }] of order.entries()) {
    const at = `${object} (silhouette ${k + 1} of ${order.length}, ${px} art px)`;
    const data = new Uint8Array(w * h);
    for (let i = 0; i < data.length; i++) data[i] = gc.labels[i] === g ? 1 : 0;
    let traced: ReturnType<typeof traceAlphaOutline>;
    try {
      traced = traceAlphaOutline({ width: w, height: h, alpha: data }, 1);
    } catch (err) {
      if (!(err instanceof MeshError)) throw err;
      return [{ code: 'CONTOUR_TRACE', object: at, detail: `rig-c's traceAlphaOutline refused the grown silhouette at alpha above ${threshold}: ${err.message}` }];
    }
    const simple = simplifiedOutline(at, traced.outline, w, h, tolerance, margin);
    if ('problems' in simple) return simple.problems;
    tracedVertices += traced.outline.length;
    grownHolePixels += margin === 0 ? 0 : traced.holePixels;
    const capped = params.maxEdge === undefined ? simple.outline : capOutlineEdges(simple.outline, params.maxEdge);
    outlineCut += capped.length - simple.outline.length;
    const outline = outlineInRegions(capped, params.regions);
    const hx = outline.map((q) => snap(q[0]));
    const hy = outline.map((q) => snap(q[1]));
    const kept = keepPoints(hx, hy, candidates);
    const mesh = new Triangulation([...hx, ...kept.map((c) => c.x)], [...hy, ...kept.map((c) => c.y)]);
    const ears = earClip(outline);
    for (let t = 0; t < ears.length; t += 3) mesh.set(t / 3, ears[t], ears[t + 1], ears[t + 2]);
    mesh.legalizeAll();
    for (let q = 0; q < kept.length; q++) mesh.insert(outline.length + q);
    mesh.legalizeAll();
    units.push({ hx, hy, kept, tri: [...mesh.tri], islands: (members.get(g) as number[]).map((l) => comp.stats[l].area).sort((a, b) => b - a) });
  }

  // The join: `ring` is the outline as [unit, hull index] in walk order; it starts as unit 0's.
  type Ref = readonly [number, number];
  let ring: Ref[] = units[0].hx.map((_x, i) => [0, i] as const);
  const quads: Array<[Ref, Ref, Ref, Ref]> = [];
  const joins: Array<Omit<ContourBridge, 'vertices'>> = [];
  const X = (r: Ref): number => units[r[0]].hx[r[1]];
  const Y = (r: Ref): number => units[r[0]].hy[r[1]];
  const ori = (p: Ref, q: Ref, r: Ref): number => orient(X(p), Y(p), X(q), Y(q), X(r), Y(r));
  /** The mesh of the units joined so far: vertices (px) in ring order then each joined unit's interior points, and its triangles, wound as the triangulation's. */
  const assemble = (r: readonly Ref[], joined: readonly number[], q: ReadonlyArray<readonly [Ref, Ref, Ref, Ref]>): { vertices: Array<[number, number]>; tri: number[]; own: number; bridgeEdges: Array<[number, number]> } => {
    const index = new Map<string, number>();
    r.forEach((ref, i) => index.set(`${ref[0]}:${ref[1]}`, i));
    const vertices = r.map((ref) => [X(ref) / GRID, Y(ref) / GRID] as [number, number]);
    const tri: number[] = [];
    for (const u of joined) {
      const U = units[u];
      const base = vertices.length;
      for (const c of U.kept) vertices.push([c.x / GRID, c.y / GRID]);
      const H = U.hx.length;
      for (const v of U.tri) tri.push(v < H ? (index.get(`${u}:${v}`) as number) : base + v - H);
    }
    const own = tri.length;
    const bridgeEdges: Array<[number, number]> = [];
    for (const [a, a2, b, bp] of q) {
      const [ia, ia2, ib, ibp] = [a, a2, b, bp].map((ref) => index.get(`${ref[0]}:${ref[1]}`) as number);
      tri.push(ia, ib, ibp, ia, ibp, ia2);
      bridgeEdges.push([ia, ibp], [ia, ia2], [ib, ibp]);
    }
    return { vertices, tri, own, bridgeEdges };
  };
  const joinedUnits = [0];
  while (joinedUnits.length < units.length) {
    const R = ring.length;
    const waiting = units.map((_u, k) => k).filter((k) => !joinedUnits.includes(k));
    // Every pair of a joined outline vertex and a waiting unit's: nearest first, then the waiting unit, the ring position, the unit's vertex.
    const pairs: Array<[number, number, number, number]> = [];
    for (const k of waiting) {
      const B = units[k];
      for (let p = 0; p < R; p++) {
        for (let j = 0; j < B.hx.length; j++) {
          const dx = X(ring[p]) - B.hx[j];
          const dy = Y(ring[p]) - B.hy[j];
          pairs.push([dx * dx + dy * dy, k, p, j]);
        }
      }
    }
    pairs.sort((s, t) => s[0] - t[0] || s[1] - t[1] || s[2] - t[2] || s[3] - t[3]);
    // Every outline edge of every unit, for the crossing test: the joined ring's and every waiting unit's.
    const edges: Array<[Ref, Ref]> = [];
    for (let i = 0; i < R; i++) edges.push([ring[i], ring[(i + 1) % R]]);
    for (const u of waiting) for (let i = 0; i < units[u].hx.length; i++) edges.push([[u, i], [u, (i + 1) % units[u].hx.length]]);
    const others: Ref[] = [];
    for (let u = 0; u < units.length; u++) for (let i = 0; i < units[u].hx.length; i++) others.push([u, i]);
    const same = (p: Ref, q: Ref): boolean => p[0] === q[0] && p[1] === q[1];
    let taken: { k: number; p: number; j: number; rank: number; ring: Ref[] } | null = null;
    for (let rank = 0; rank < pairs.length && taken === null; rank++) {
      const [, k, p, j] = pairs[rank];
      const HB = units[k].hx.length;
      const a = ring[p];
      const a2 = ring[(p + 1) % R];
      const b: Ref = [k, j];
      const bp: Ref = [k, (j - 1 + HB) % HB];
      if (ori(a, b, bp) <= 0 || ori(a, bp, a2) <= 0) continue;
      const crosses = (s: Ref, t: Ref): boolean =>
        edges.some(([e0, e1]) => !same(e0, s) && !same(e1, s) && !same(e0, t) && !same(e1, t) && segmentsMeet(X(s), Y(s), X(t), Y(t), X(e0), Y(e0), X(e1), Y(e1)));
      if (crosses(a, b) || crosses(bp, a2)) continue;
      const inside = (v: Ref, t0: Ref, t1: Ref, t2: Ref): boolean => ori(t0, t1, v) >= 0 && ori(t1, t2, v) >= 0 && ori(t2, t0, v) >= 0;
      if (others.some((v) => !same(v, a) && !same(v, a2) && !same(v, b) && !same(v, bp) && (inside(v, a, b, bp) || inside(v, a, bp, a2)))) continue;
      const next: Ref[] = [...ring.slice(0, p + 1)];
      for (let s = 0; s < HB; s++) next.push([k, (j + s) % HB]);
      next.push(...ring.slice(p + 1));
      const trial = assemble(next, [...joinedUnits, k], [...quads, [a, a2, b, bp]]);
      if (contourTopologyProblems(part, trial.vertices, counterClockwiseInSpineWorld(canonicalTriangles(trial.tri)), next.length).length > 0) continue;
      taken = { k, p, j, rank, ring: next };
    }
    if (taken === null) {
      const px = (k: number): number => units[k].islands.reduce((t, x) => t + x, 0);
      return [
        {
          code: 'CONTOUR_BRIDGE',
          object,
          detail: `its ${units.length} grown silhouettes cannot all be joined: of the ${pairs.length} pairs of a vertex on the outline joined so far (${R} vertices round ${joinedUnits.map(px).join(' + ')} art px) and one on a silhouette still apart (${waiting.map(px).join(', ')} art px), none gives a bridge quad wound as the mesh that crosses no outline, holds no other vertex and leaves one closed outline; a bridge is required, because rig-c takes one closed outline per mesh — lower the tolerance (a simplified outline can cut across a neighbour), or keep the lattice mode for this part`,
        },
      ];
    }
    const { k } = taken;
    const HB = units[k].hx.length;
    const a = ring[taken.p];
    const a2 = ring[(taken.p + 1) % R];
    const b: Ref = [k, taken.j];
    const bp: Ref = [k, (taken.j - 1 + HB) % HB];
    const len = (s: Ref, t: Ref): number => r6(Math.sqrt((X(s) - X(t)) ** 2 + (Y(s) - Y(t)) ** 2) / GRID);
    const twice = ori(a, b, bp) + ori(a, bp, a2);
    joins.push({ unit: k, span: [len(a, b), len(bp, a2)], area: twice / 2 / (GRID * GRID), pair: taken.rank + 1 });
    quads.push([a, a2, b, bp]);
    ring = taken.ring;
    joinedUnits.push(k);
  }

  const all = assemble(ring, joinedUnits, quads);
  const vertices = all.vertices;
  const triangles = counterClockwiseInSpineWorld(canonicalTriangles(all.tri));
  const ownTriangles = counterClockwiseInSpineWorld(canonicalTriangles(all.tri.slice(0, all.own)));
  const H = ring.length;
  const problems = contourTopologyProblems(part, vertices, triangles, H);
  const fit = contourFit(part, meshed, threshold, { margin, tolerance }, vertices, ownTriangles, params.fitConnectivity ?? 4);
  problems.push(...fit.problems);
  if (params.budget !== undefined && vertices.length > params.budget) {
    problems.push({
      code: 'CONTOUR_BUDGET',
      object,
      detail: `has ${vertices.length} vertices (${H} on the outline, ${vertices.length - H} inside); the declared budget is ${params.budget} — nothing is thinned to fit, so raise the spacing or the tolerance, or the budget`,
    });
  }
  if (problems.length > 0) return problems;

  const index = new Map<string, number>();
  ring.forEach((ref, i) => index.set(`${ref[0]}:${ref[1]}`, i));
  const at = (r: Ref): number => index.get(`${r[0]}:${r[1]}`) as number;
  const bySource = new Map<string, number>();
  for (const r of params.regions) bySource.set(`region "${r.name}"`, 0);
  bySource.set('background', 0);
  for (const u of joinedUnits) for (const c of units[u].kept) bySource.set(c.source, (bySource.get(c.source) as number) + 1);
  const hx = ring.map(X);
  const hy = ring.map(Y);
  const meshArea = unitsToPx2(twiceAreaUnits(hx, hy));
  return {
    vertices,
    triangles,
    hull: H,
    mask: meshed,
    report: {
      boundaryVertices: H,
      interiorVertices: vertices.length - H,
      interiorBySource: [...bySource].map(([source, v]) => ({ source, vertices: v })),
      triangles: triangles.length / 3,
      tracedVertices,
      artPixels: fit.artPixels,
      coveredArtPixels: fit.coveredArt,
      coverage: fit.coverage,
      overshoot: fit.overshoot,
      overshootBound: fit.overshootBound,
      ...(params.fitConnectivity === undefined ? {} : { fitConnectivity: params.fitConnectivity }),
      meshArea,
      enclosedTransparentArea: meshArea - fit.coveredArt,
      filledHolePixels,
      ...triangleQuality(vertices, triangles),
      nonDelaunayEdges: delaunayViolations(vertices, triangles, all.bridgeEdges),
      strayIslands: leave.length,
      strayPixels,
      grownPixels: grown.grownPixels,
      pinchFilledPixels: grown.pinchFilledPixels,
      grownHolePixels,
      ...(params.maxEdge === undefined ? {} : { outlineCut }),
      bridges: {
        islands: [...keptIslands].map((l) => comp.stats[l].area).sort((a, b) => b - a),
        units: units.map((u) => u.islands),
        joins: joins.map((j, i) => ({ ...j, vertices: quads[i].map(at) as [number, number, number, number] })),
        ...(left.length === 0 ? {} : { faint: left }),
      },
    },
  };
}
