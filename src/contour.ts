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
import { type Components, connectedComponents, fillHoles } from './raster/index.ts';
import { type AlphaMask, earClip, MeshError, traceAlphaOutline } from '@rig-c/core/mesh';
import { artMask, contourOutline, growSilhouette, simplifiedOutline } from './contour-outline.ts';
import { contourFit, r6, triangleQuality } from './contour-fit.ts';
import {
  GRID,
  type ContourParams,
  type ContourBridge,
  type ContourFaintIsland,
  FAINT_ALPHA,
  type ContourMesh,
  contourInputProblems,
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
export { artMask, contourOutline, growSilhouette, withinMarginSquared, marginDisc, type GrownSilhouette, type ContourOutline } from './contour-outline.ts';
export { contourFit, triangleQuality } from './contour-fit.ts';

/**
 * The contour mesh of one part, or every problem that refuses it. `part` is
 * the name each refusal carries. Pure: same mask and parameters, same bytes.
 */
export function contourMesh(part: string, mask: AlphaMask, params: ContourParams): ContourMesh | Problem[] {
  const object = `contour mesh "${part}"`;
  const malformed = contourInputProblems(part, mask, params);
  if (malformed.length > 0) return malformed;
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

/** Heapify all pair indices once, then visit only the ranks the bridge search needs. */
function* rankedBridgePairs(
  hx: readonly number[],
  hy: readonly number[],
  units: readonly BridgeUnit[],
  waiting: readonly number[],
  pairCount: number,
): Generator<[unit: number, position: number, vertex: number]> {
  const distances = new Float64Array(pairCount);
  const heap = new Uint32Array(pairCount);
  const starts = new Uint32Array(waiting.length + 1);
  let index = 0;
  for (const [waitingIndex, k] of waiting.entries()) {
    const unit = units[k];
    for (let p = 0; p < hx.length; p++) {
      for (let j = 0; j < unit.hx.length; j++) {
        const dx = hx[p] - unit.hx[j];
        const dy = hy[p] - unit.hy[j];
        distances[index] = dx * dx + dy * dy;
        heap[index] = index;
        index++;
      }
    }
    starts[waitingIndex + 1] = index;
  }
  // Pair indices increase in (unit, ring position, vertex) order. Grid squared distances are exact doubles.
  const before = (a: number, b: number): boolean =>
    distances[a] < distances[b] || (distances[a] === distances[b] && a < b);
  const siftDown = (hole: number, length: number, pair: number): void => {
    for (let child = 2 * hole + 1; child < length; child = 2 * hole + 1) {
      if (child + 1 < length && before(heap[child + 1], heap[child])) child++;
      if (!before(heap[child], pair)) break;
      heap[hole] = heap[child];
      hole = child;
    }
    heap[hole] = pair;
  };
  for (let p = Math.floor(pairCount / 2) - 1; p >= 0; p--) siftDown(p, pairCount, heap[p]);
  for (let length = pairCount; length > 0;) {
    const pair = heap[0];
    let low = 0;
    let high = waiting.length;
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if (pair < starts[mid]) high = mid;
      else low = mid;
    }
    const k = waiting[low];
    const local = pair - starts[low];
    const hull = units[k].hx.length;
    yield [k, Math.floor(local / hull), local % hull];
    length--;
    if (length > 0) siftDown(0, length, heap[length]);
  }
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
    const pairCount = R * waiting.reduce((n, k) => n + units[k].hx.length, 0);
    // Preserve Bun's Array.push overflow at the former pair limit, before a heap index could wrap.
    if (pairCount > 0xffff_ffff) throw new RangeError('Length exceeded the maximum array length');
    const pairs = rankedBridgePairs(ring.map(X), ring.map(Y), units, waiting, pairCount);
    // Every outline edge of every unit, for the crossing test: the joined ring's and every waiting unit's.
    const edges: Array<[Ref, Ref]> = [];
    for (let i = 0; i < R; i++) edges.push([ring[i], ring[(i + 1) % R]]);
    for (const u of waiting) for (let i = 0; i < units[u].hx.length; i++) edges.push([[u, i], [u, (i + 1) % units[u].hx.length]]);
    const others: Ref[] = [];
    for (let u = 0; u < units.length; u++) for (let i = 0; i < units[u].hx.length; i++) others.push([u, i]);
    const same = (p: Ref, q: Ref): boolean => p[0] === q[0] && p[1] === q[1];
    let taken: { k: number; p: number; j: number; rank: number; ring: Ref[] } | null = null;
    let rank = 0;
    for (const [k, p, j] of pairs) {
      rank++;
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
      break;
    }
    if (taken === null) {
      const px = (k: number): number => units[k].islands.reduce((t, x) => t + x, 0);
      return [
        {
          code: 'CONTOUR_BRIDGE',
          object,
          detail: `its ${units.length} grown silhouettes cannot all be joined: of the ${pairCount} pairs of a vertex on the outline joined so far (${R} vertices round ${joinedUnits.map(px).join(' + ')} art px) and one on a silhouette still apart (${waiting.map(px).join(', ')} art px), none gives a bridge quad wound as the mesh that crosses no outline, holds no other vertex and leaves one closed outline; a bridge is required, because rig-c takes one closed outline per mesh — lower the tolerance (a simplified outline can cut across a neighbour), or keep the lattice mode for this part`,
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
    joins.push({ unit: k, span: [len(a, b), len(bp, a2)], area: twice / 2 / (GRID * GRID), pair: taken.rank });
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
