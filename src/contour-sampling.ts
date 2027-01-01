import { type Problem } from './errors.ts';
import { edgeLength } from './length.ts';
import { type Mask } from './raster/index.ts';
import { type AlphaMask, findSelfIntersection, offsetPolygon, signedArea } from '@rig-c/core/mesh';

/** Grid units per pixel: every coordinate this module writes is an integer multiple of 1/GRID px. */
export const GRID = 256;

/**
 * The largest part side, in px, the exactness argument above holds for: a
 * coordinate is at most `MAX_SIDE * GRID` = 2^23 units and the outline may sit
 * up to a margin outside the window before the clamp, so every difference
 * stays under 2^24. A larger part is refused by name, not computed inexactly.
 */
export const MAX_SIDE = 32768;

/**
 * The keep rule's one constant — a de-duplication radius, not a quality
 * threshold. **Definition:** a candidate interior point with spacing `s` is
 * kept when it lies strictly inside the outline AND its distance to every
 * outline edge AND to every point already kept is at least
 * `KEEP_FRACTION × s`, that radius snapped to the {@link GRID}
 * (`round(KEEP_FRACTION × s × GRID)` units, which must be at least 1). Each
 * candidate is held to ITS OWN spacing's radius, so a background point keeps a
 * background distance from a region's fine points, and a region's points keep
 * a fine distance from each other.
 */
export const KEEP_FRACTION = 0.5;

/**
 * The largest keep radius, in grid units, whose square is exact in a double
 * (2^26, so the square is at most 2^52): a spacing of 2^19 = 524288 px.
 * Derived, not chosen — a larger spacing is refused, not computed inexactly.
 */
export const MAX_RADIUS = 2 ** 26;

/** A refinement region: a circle in part-image px. */
export interface ContourCircleRegion {
  name: string;
  shape: 'circle';
  /** Centre, part-image px, y down. */
  cx: number;
  cy: number;
  /** Radius, px. */
  r: number;
  /** Interior spacing inside the region and its band, px. */
  spacing: number;
  /** Width of the transition band around the region that gets the region's spacing too, px; 0 is no band. */
  band: number;
}

/** A refinement region: a simple polygon in part-image px, either winding. */
export interface ContourPolygonRegion {
  name: string;
  shape: 'polygon';
  points: Array<[number, number]>;
  spacing: number;
  band: number;
}

export type ContourRegion = ContourCircleRegion | ContourPolygonRegion;

export interface ContourParams {
  /** A pixel is art when its alpha is above this; a whole number in 0..254. */
  threshold: number;
  /** rigc's Douglas–Peucker tolerance, px, 0 or more (0 keeps every traced corner). */
  tolerance: number;
  /** rigc's outward offset, px, 0 or more. */
  margin: number;
  /** The background interior spacing, px, above 0. */
  spacing: number;
  /**
   * The longest outline edge, px (issue #265): every edge of the simplified outline longer than this is cut into
   * `ceil(length / maxEdge)` equal pieces ({@link capOutlineEdges}), before any region or rib touches the outline.
   * Absent, nothing is cut and the mesh is byte for byte the one it was before the field existed; there is no default.
   */
  maxEdge?: number;
  /** Refuse a mesh with more vertices than this; absent is no budget. */
  budget?: number;
  /**
   * The largest island, in art pixels, that may be left out of the mesh (the
   * stray-island amendment on issue #84). Absent, a second island refuses as
   * the settled rule says; there is no default. See {@link strayIslands}.
   */
  stray?: number;
  /**
   * Issue #326: `true` meshes every island the art holds (past those `stray` leaves out) and joins them into the one
   * outline rig-c takes by bridges ({@link bridgedMesh}). Absent, a second island refuses as the settled rule says,
   * and the mesh is byte for byte the one it was before the field existed; there is no `false`.
   */
  bridges?: true;
  /** Refinement regions, in the order their points are placed. */
  regions: readonly ContourRegion[];
  /**
   * How {@link contourFit} floods the background to find the filled
   * silhouette overshoot is measured from — rig-c's `measureAuthoredMeshFit`
   * `connectivity` (2.23.0, rigc#1262). Absent is 4, the fill the contour
   * mode has always read, and the report then carries no
   * `fitConnectivity`; `8` is the fill rig-c's `MQ_OVERSHOOT` row reads (P12),
   * so a background pocket joined to the outside only at a corner counts as
   * outside. The automatic mode's source declares 8 ({@link
   * AUTO_SOURCE_FIT_CONNECTIVITY} in `src/automesh.ts`).
   */
  fitConnectivity?: 4 | 8;
  /**
   * The chains a row of vertices is placed across, at each link joint and at
   * `stations` points between (issue #188; {@link placeRibs}). Absent or empty
   * places none, and the mesh is byte for byte the one it was before the field
   * existed.
   */
  ribs?: readonly ContourChainRibs[];
}

/**
 * One chain the ribs are placed along (issue #188): its link origins then its
 * tip, in part-image px, as the config declares them less the part's offset —
 * link k runs from `points[k]` to `points[k + 1]` — and the stations per link.
 */
export interface ContourChainRibs {
  chain: string;
  points: ReadonlyArray<readonly [number, number]>;
  /** Ribs between a link's origin and its end, evenly spaced; a whole number, 0 or more. */
  stations: number;
}

/** One rib as placed (issue #188): its name and its vertices, in mesh vertex indices, from one end across to the other. */
export interface ContourRib {
  name: string;
  vertices: number[];
}

/** A triangle and a figure measured on it, by its index in `triangles`. */
export interface TriangleFigure {
  triangle: number;
  value: number;
}

export interface ContourReport {
  /** Vertices on the outline — Spine's `hull`. */
  boundaryVertices: number;
  /** Kept interior points. */
  interiorVertices: number;
  /** Kept interior points by where they were declared: each region in order, then the background. */
  interiorBySource: Array<{ source: string; vertices: number }>;
  triangles: number;
  /** Corner-lattice vertices rigc's trace produced, before simplification. */
  tracedVertices: number;
  /** Pixels with alpha above the threshold. */
  artPixels: number;
  /** How many of them a triangle covers — rigc's `measureAuthoredMeshFit`: a pixel is covered when its centre is in or on a triangle. */
  coveredArtPixels: number;
  /** `coveredArtPixels / artPixels`, unrounded. */
  coverage: number;
  /** rigc's `measureAuthoredMeshFit` overshoot: the furthest a covered pixel's centre sits from the nearest pixel of the filled silhouette, px. */
  overshoot: number;
  /** `margin + tolerance + 1`, px — the settled bound overshoot is refused past. */
  overshootBound: number;
  /** The fill overshoot was read against, as declared in {@link ContourParams.fitConnectivity}; absent when none was declared (4, the contour mode's). */
  fitConnectivity?: 4 | 8;
  /** The area the outline encloses, px² (exact: the grid's shoelace sum). */
  meshArea: number;
  /** `meshArea − coveredArtPixels`, px²: the transparent area the mesh draws over. */
  enclosedTransparentArea: number;
  /** Transparent pixels enclosed by the island and filled into the outline (rigc's `holePixels`). */
  filledHolePixels: number;
  /** The smallest interior angle of any triangle, degrees (6 decimals), and that triangle. */
  smallestAngle: TriangleFigure;
  /** The largest longest-edge / shortest-edge ratio of any triangle (6 decimals), and that triangle. */
  largestEdgeRatio: TriangleFigure;
  /** Interior edges whose opposite vertex lies strictly inside the neighbouring circumcircle after the last pass — 0 when the triangulation is constrained Delaunay. */
  nonDelaunayEdges: number;
  /** Islands left out of the mesh under a declared `stray` figure — 0 when none is declared or none was left out. */
  strayIslands: number;
  /** The art pixels those islands hold; they are not meshed, so not drawn, and `artPixels` does not count them. */
  strayPixels: number;
  /**
   * Transparent pixels the margin's growth added round the filled silhouette
   * ({@link growSilhouette}): centre within `margin` of a pixel of it. The
   * silhouette the outline is traced from holds, each pixel counted once:
   * `artPixels` + `filledHolePixels` + `grownPixels` + `pinchFilledPixels` +
   * `grownHolePixels`.
   */
  grownPixels: number;
  /** Transparent pixels the pinch fill added after the growth — both clear pixels of every pinch the growth made. */
  pinchFilledPixels: number;
  /** Transparent pixels the grown silhouette encloses without holding them (a notch the growth closed), which the trace fills — rigc's `holePixels` of that trace. Not the art's own holes, which are `filledHolePixels`. */
  grownHolePixels: number;
  /** Only when ribs were declared (issue #188): every rib, in placement order, with its vertices. Absent otherwise, so a mesh without ribs reports what it always reported. */
  ribs?: ContourRib[];
  /** Only when `maxEdge` was declared (issue #265): the outline vertices the cap added. Absent otherwise, so a mesh without it reports what it always reported. */
  outlineCut?: number;
  /**
   * Only when `bridges` was declared (issue #326): the islands kept, the grown silhouettes traced and the bridges
   * that join them. Absent otherwise, so a mesh without it reports what it always reported. Under `bridges` the fit
   * figures above (`coveredArtPixels`, `overshoot`) are read on the silhouettes' triangles alone: a bridge covers no
   * art by construction, and its area is `meshArea`'s and is reported here per bridge.
   */
  bridges?: ContourBridges;
}

/** One bridge (issue #326): the quad that joins a grown silhouette to the outline of the ones joined before it. */
export interface ContourBridge {
  /** The silhouette joined, by its index in {@link ContourBridges.units} (1 or more: the outline starts as unit 0's). */
  unit: number;
  /** The quad's two crossing edges, px: the joined outline's vertex to the unit's, and the unit's back to the joined outline's next. */
  span: [number, number];
  /** The quad's area, px² (exact on the grid), drawn over no art. */
  area: number;
  /** The quad's vertices in the mesh as written: the joined outline's a and a′, the unit's b and b′ (the outline runs a → b … b′ → a′). */
  vertices: [number, number, number, number];
  /** The pair's rank among every pair of a joined outline vertex and a vertex of a unit still apart, nearest first (1: the nearest pair was taken). */
  pair: number;
}

/** What a bridged mesh was made of (issue #326). */
export interface ContourBridges {
  /** The art px of every island kept, largest first. */
  islands: number[];
  /** The grown silhouettes traced, numbered by art px (most first, then raster order): the art px of each one's islands, largest first. */
  units: number[][];
  /** One per unit but unit 0, in the order they were joined. */
  joins: ContourBridge[];
  /**
   * Only when one was left out (HQ's ruling on #326): each faint island — every pixel's alpha under
   * {@link FAINT_ALPHA} — largest first. Its pixels stay in the image and are not meshed, so not drawn, as `stray`
   * leaves dust; `artPixels` does not count them.
   */
  faint?: ContourFaintIsland[];
}

/** A faint island a bridged mesh left out (issue #326): its art px, its brightest pixel's alpha, and its box in part-image px `[x, y, w, h]`. */
export interface ContourFaintIsland {
  art: number;
  maxAlpha: number;
  box: [number, number, number, number];
}

/**
 * Issue #326, HQ's ruling: under `bridges`, an island whose every pixel has alpha below this is faint, left out and
 * named; any island with one pixel at or above it is visible and bridged, whatever the bridge costs. 64/255 is a
 * quarter of full opacity — a faint pixel moves the composite by at most 63/255 of the colour beneath it — and it
 * sits below the 128 that assemble and `check` read as covered (`FRONT_ALPHA`, `COVERED_ALPHA`, check's coverage),
 * so nothing those readings count as drawn is left out. Read over what a bridged draft reaches on the public figures
 * (the four examples and rig-c/trailer 6e2de45), the faint islands peak at 11–17 and the visible ones at 255.
 */
export const FAINT_ALPHA = 64;

export interface ContourMesh {
  /** Part-image px, y down, every value a multiple of 1/{@link GRID}; the first `hull` are the outline, in walk order. */
  vertices: Array<[number, number]>;
  /** Three vertex indices per triangle. */
  triangles: number[];
  hull: number;
  report: ContourReport;
  /**
   * The mask the mesh was traced and measured on: the input mask with every island left out under a declared
   * `stray` set to alpha 0 (issue #172), so a reader of the mesh's art reads the art the trace read. When nothing
   * was left out it is the input mask itself, the same object, so nothing downstream of a part without stray moves.
   */
  mask: AlphaMask;
  /** Only when ribs were declared (issue #188): the report's list, the same objects. */
  ribs?: ContourRib[];
}

// ---------------------------------------------------------------------------
// the parameters
// ---------------------------------------------------------------------------

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The keep radius of a spacing, in grid units. */
export function keepRadius(spacing: number): number {
  return Math.round(KEEP_FRACTION * spacing * GRID);
}

/** Check the containers before parameterProblems iterates them. Array methods skip
 * holes, but the geometry readers address each vertex and region by index. */
export function contourInputProblems(part: string, mask: AlphaMask, params: ContourParams): Problem[] {
  const out: Problem[] = [];
  const bad = (field: string, detail: string): void => {
    out.push({ code: 'CONTOUR_PARAMETER', object: `contour mesh "${part}", ${field}`, detail });
  };
  const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  const own = (value: object, path: string, keys: string[]): void => {
    for (const key of keys) if (key in value && !Object.hasOwn(value, key)) {
      bad(path + key, 'is inherited; an own field is required');
    }
  };
  if (!record(mask)) bad('mask', 'requires a record with width, height and alpha bytes');
  else {
    own(mask, 'mask.', ['width', 'height', 'alpha']);
    if (!(mask.alpha instanceof Uint8Array)) bad('mask.alpha', 'requires a Uint8Array of alpha bytes');
  }
  if (!record(params)) {
    bad('params', 'requires a contour parameter record');
    return out;
  }
  own(params, '', ['threshold', 'tolerance', 'margin', 'spacing', 'maxEdge', 'budget', 'stray', 'bridges', 'regions', 'fitConnectivity', 'ribs']);
  for (const field of ['regions', 'ribs'] as const) {
    const rows = params[field];
    if (field === 'ribs' && rows === undefined) continue;
    if (!Array.isArray(rows)) { bad(field, 'requires an array of records'); continue; }
    for (let i = 0; i < rows.length; i++) {
      const at = `${field}[${i}]`;
      if (!Object.hasOwn(rows, i) || !record(rows[i])) { bad(at, 'requires an own record at this index'); continue; }
      const row = rows[i];
      own(row, at + '.', field === 'ribs' ? ['chain', 'stations', 'points'] : ['name', 'shape', 'spacing', 'band', 'cx', 'cy', 'r', 'points']);
      if (field === 'regions' && row.shape !== 'polygon') continue;
      const points = row.points;
      if (!Array.isArray(points)) continue; // parameterProblems names a missing or malformed point list.
      for (let j = 0; j < points.length; j++) {
        const point = points[j];
        if (!Object.hasOwn(points, j) || (Array.isArray(point) && point.length === 2 && (!Object.hasOwn(point, 0) || !Object.hasOwn(point, 1)))) {
          bad(`${at}.points[${j}]`, 'requires an own [x, y] pair with both coordinates present');
        }
      }
    }
  }
  return out;
}

/** Every problem with the mask and the parameters, before anything is traced. */
export function parameterProblems(part: string, mask: AlphaMask, p: ContourParams): Problem[] {
  const out: Problem[] = [];
  const bad = (field: string, detail: string): void => {
    out.push({ code: 'CONTOUR_PARAMETER', object: `contour mesh "${part}", ${field}`, detail });
  };
  const { width: w, height: h } = mask;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > MAX_SIDE || h > MAX_SIDE) {
    bad('mask', `is ${w}x${h}; whole numbers from 1 to ${MAX_SIDE} px a side are required (the exact predicates are proved up to that size)`);
  } else if (mask.alpha.length !== w * h) {
    bad('mask', `holds ${mask.alpha.length} alpha bytes for a ${w}x${h} part; ${w * h} are required`);
  }
  if (!Number.isInteger(p.threshold) || p.threshold < 0 || p.threshold > 254) bad('threshold', `is ${p.threshold}; a whole number in 0..254 is required (art is alpha above it)`);
  if (!finite(p.tolerance) || p.tolerance < 0) bad('tolerance', `is ${p.tolerance}; a number of px, 0 or more, is required`);
  if (!finite(p.margin) || p.margin < 0) bad('margin', `is ${p.margin}; a number of px, 0 or more, is required`);
  else if (p.margin > 0 && p.margin < 1) bad('margin', `is ${p.margin}; 0, or 1 px or more, is required — the silhouette grows by the pixels whose centre lies within the margin of an art pixel's centre, and no centre lies closer than 1 px, so a margin under 1 px adds nothing`);
  const spacingOk = (field: string, s: number): void => {
    if (!finite(s) || s <= 0) bad(field, `is ${s}; a number of px above 0 is required`);
    else if (keepRadius(s) < 1) bad(field, `is ${s}; its keep radius ${KEEP_FRACTION} x ${s} px snaps to 0 grid units of 1/${GRID} px, and at least 1 is required`);
    else if (keepRadius(s) > MAX_RADIUS) bad(field, `is ${s}; its keep radius is ${keepRadius(s)} grid units, past the ${MAX_RADIUS} (${MAX_RADIUS / GRID} px) whose square is exact in a double`);
  };
  spacingOk('spacing', p.spacing);
  // issue #265: a cut piece must be longer than one grid unit, so two cut points never snap onto one another.
  if (p.maxEdge !== undefined && (!finite(p.maxEdge) || p.maxEdge * GRID < 2)) {
    bad('maxEdge', `is ${p.maxEdge}; a number of px of at least 2/${GRID} is required — each edge is cut into pieces longer than half of it, and a piece must be longer than one 1/${GRID} px grid unit for its two ends to stay apart once snapped`);
  }
  if (p.budget !== undefined && (!Number.isInteger(p.budget) || p.budget < 3)) bad('budget', `is ${p.budget}; a whole number of vertices, 3 or more, is required`);
  if (p.fitConnectivity !== undefined && p.fitConnectivity !== 4 && p.fitConnectivity !== 8) bad('fitConnectivity', `is ${JSON.stringify(p.fitConnectivity)}; 4 or 8 is required (how the background is flooded when overshoot is measured)`);
  if (p.bridges !== undefined && p.bridges !== true) bad('bridges', `is ${JSON.stringify(p.bridges)}; true is required — remove the field for the one-island rule`);
  if (p.bridges === true && (p.ribs ?? []).length > 0) bad('bridges', `is declared beside ribs on ${(p.ribs ?? []).map((r) => r.chain).join(', ')}; the two are not combined — a rib is placed across one outline, and a bridged mesh's outline runs round several silhouettes — so declare one of them`);
  if (p.stray !== undefined && (!Number.isInteger(p.stray) || p.stray < 0)) bad('stray', `is ${p.stray}; a whole number of art pixels, 0 or more, is required (the largest island that may be left out)`);
  ribProblems(part, p, out);
  const names = new Set<string>();
  p.regions.forEach((r, i) => {
    const at = `regions[${i}]`;
    if (typeof r.name !== 'string' || r.name === '') bad(`${at}.name`, `is ${JSON.stringify(r.name)}; a non-empty name is required`);
    else if (names.has(r.name)) bad(`${at}.name`, `"${r.name}" is declared twice; each region needs its own name`);
    else names.add(r.name);
    spacingOk(`${at}.spacing`, r.spacing);
    if (!finite(r.band) || r.band < 0) bad(`${at}.band`, `is ${r.band}; a number of px, 0 or more, is required`);
    if (r.shape === 'circle') {
      if (!finite(r.cx) || !finite(r.cy)) bad(`${at}`, `centre (${r.cx}, ${r.cy}); finite px are required`);
      if (!finite(r.r) || r.r <= 0) bad(`${at}.r`, `is ${r.r}; a radius of px above 0 is required`);
    } else if (r.shape === 'polygon') {
      if (!Array.isArray(r.points) || r.points.length < 3 || !r.points.every((q) => Array.isArray(q) && q.length === 2 && finite(q[0]) && finite(q[1]))) {
        bad(`${at}.points`, `has ${Array.isArray(r.points) ? r.points.length : 'no'} point(s); 3 or more [x, y] pairs of finite px are required`);
      } else {
        const ring = r.points.map(([x, y]) => [x, y] as [number, number]);
        const crossing = findSelfIntersection(ring);
        if (Math.abs(signedArea(ring)) === 0) bad(`${at}.points`, 'enclose no area; a simple polygon is required');
        else if (crossing !== null) bad(`${at}.points`, `edge ${crossing[0]} meets edge ${crossing[1]}; a simple polygon (no edge touching another) is required`);
        else if (finite(r.band) && r.band > 0 && findSelfIntersection(bandRing(ring, r.band)) !== null) {
          const c = findSelfIntersection(bandRing(ring, r.band)) as [number, number];
          bad(`${at}.band`, `${r.band} px pushed out of the polygon by rigc's offsetPolygon crosses itself (edge ${c[0]} meets edge ${c[1]}); a band the polygon can be offset by without crossing is required`);
        }
      }
    } else {
      bad(`${at}.shape`, `is ${JSON.stringify((r as { shape: unknown }).shape)}; "circle" or "polygon" is required`);
    }
  });
  return out;
}

/** A polygon wound clockwise on screen (positive `signedArea`), rigc's `offsetPolygon`'s requirement. */
function clockwise(ring: Array<[number, number]>): Array<[number, number]> {
  return signedArea(ring) > 0 ? ring : [...ring].reverse();
}

/** The outer edge of a polygon region's band: rigc's `offsetPolygon` by `band`, on the clockwise ring. */
function bandRing(ring: Array<[number, number]>, band: number): Array<[number, number]> {
  return offsetPolygon(clockwise(ring), band);
}

// ---------------------------------------------------------------------------
// exact predicates on grid units
// ---------------------------------------------------------------------------

/** Twice the signed area of a, b, c in grid units: exact in doubles below 2^24 units a difference. */
export function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/**
 * The in-circle determinant of d against a, b, c, in `BigInt`. Positive when d
 * is strictly inside the circle through a, b, c and `orient(a, b, c) > 0`;
 * zero when the four are cocircular.
 */
export function inCircle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): bigint {
  const adx = BigInt(ax - dx);
  const ady = BigInt(ay - dy);
  const bdx = BigInt(bx - dx);
  const bdy = BigInt(by - dy);
  const cdx = BigInt(cx - dx);
  const cdy = BigInt(cy - dy);
  return (
    (adx * adx + ady * ady) * (bdx * cdy - cdx * bdy) +
    (bdx * bdx + bdy * bdy) * (cdx * ady - adx * cdy) +
    (cdx * cdx + cdy * cdy) * (adx * bdy - bdx * ady)
  );
}

/** Is the squared distance from p to the segment a–b at least `r2`? Exact, in grid units. */
function farFromSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number, r2: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const vx = px - ax;
  const vy = py - ay;
  const along = vx * dx + vy * dy;
  const len2 = dx * dx + dy * dy;
  if (along <= 0) return vx * vx + vy * vy >= r2;
  if (along >= len2) return (px - bx) * (px - bx) + (py - by) * (py - by) >= r2;
  // Inside the span: distance² = cross² / len2, compared without dividing.
  const cross = dx * vy - dy * vx;
  const square = cross * cross;
  const limit = r2 * len2;
  // Rounded products retain their exact order whenever they differ.
  if (square !== limit && Number.isInteger(cross) && Number.isInteger(r2) && Number.isInteger(len2)) return square > limit;
  const exactCross = BigInt(cross);
  return exactCross * exactCross >= BigInt(r2) * BigInt(len2);
}

/** Is p strictly inside the closed ring (even–odd crossing rule, exact on grid units)? A point on an edge is not asked. */
function insideRing(px: number, py: number, xs: readonly number[], ys: readonly number[]): boolean {
  let inside = false;
  const n = xs.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const ay = ys[j];
    const by = ys[i];
    if (ay > py === by > py) continue;
    const o = orient(xs[j], ay, xs[i], by, px, py);
    if (by > ay ? o > 0 : o < 0) inside = !inside;
  }
  return inside;
}

/** The same rule in plain doubles, for a region's own shape (a membership test, not topology). */
function insideFloatRing(px: number, py: number, ring: ReadonlyArray<readonly [number, number]>): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [ax, ay] = ring[j];
    const [bx, by] = ring[i];
    if (ay > py === by > py) continue;
    const o = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
    if (by > ay ? o > 0 : o < 0) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------------------
// interior candidates
// ---------------------------------------------------------------------------

/** One candidate interior point: grid units, the keep radius it is held to, and where it was declared. */
export interface Candidate {
  x: number;
  y: number;
  radius: number;
  source: string;
}

export const snap = (v: number): number => Math.round(v * GRID);

/** Points along a closed ring, `ceil(edge length / spacing)` per edge (at least 1), starting at each edge's first vertex. */
function alongRing(ring: ReadonlyArray<readonly [number, number]>, spacing: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let k = 0; k < ring.length; k++) {
    const [ax, ay] = ring[k];
    const [bx, by] = ring[(k + 1) % ring.length];
    const n = Math.max(1, Math.ceil(Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) / spacing));
    for (let m = 0; m < n; m++) out.push([ax + ((bx - ax) * m) / n, ay + ((by - ay) * m) / n]);
  }
  return out;
}

/** `max(3, ceil(2πr / spacing))` points round a circle, from angle 0 (+x), increasing (clockwise on screen). */
function alongCircle(cx: number, cy: number, r: number, spacing: number): Array<[number, number]> {
  const n = Math.max(3, Math.ceil((2 * Math.PI * r) / spacing));
  const out: Array<[number, number]> = [];
  for (let k = 0; k < n; k++) {
    const t = (2 * Math.PI * k) / n;
    out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
  }
  return out;
}

/** Append the grid points `(i·s, j·s)` inside a box, row-major, testing membership before snapping. */
function appendGridCandidates(
  out: Candidate[], x0: number, y0: number, x1: number, y1: number,
  s: number, source: string, contains?: (x: number, y: number) => boolean,
): void {
  const radius = keepRadius(s);
  const firstColumn = Math.ceil(x0 / s);
  for (let j = Math.ceil(y0 / s); j * s <= y1; j++) {
    const y = j * s;
    for (let i = firstColumn; i * s <= x1; i++) {
      const x = i * s;
      if (contains === undefined || contains(x, y)) out.push({ x: snap(x), y: snap(y), radius, source });
    }
  }
}

/**
 * Every candidate interior point, in the order the keep rule tries them:
 *
 * 1. each region, in the order declared: points along its boundary at its
 *    spacing; then points along the outer edge of its band at its spacing
 *    (when the band is above 0); then the points `(i·s, j·s)` of its own
 *    spacing's grid, anchored at the part image's origin, that lie in the
 *    region or its band, row-major. A circle's band edge is the circle of
 *    radius `r + band`; a polygon's is rigc's `offsetPolygon` of it by `band`
 *    (mitred, clamped), and "in the band" means inside that ring;
 * 2. the background: `(i·s, j·s)` for the background spacing over the whole
 *    part image, row-major.
 *
 * Each is snapped to the {@link GRID}; nothing here looks at the art.
 */
export function interiorCandidates(width: number, height: number, params: ContourParams): Candidate[] {
  const out: Candidate[] = [];
  const add = (pts: Array<[number, number]>, spacing: number, source: string): void => {
    const radius = keepRadius(spacing);
    for (const [x, y] of pts) out.push({ x: snap(x), y: snap(y), radius, source });
  };
  for (const r of params.regions) {
    const source = `region "${r.name}"`;
    if (r.shape === 'circle') {
      const outer = r.r + r.band;
      add(alongCircle(r.cx, r.cy, r.r, r.spacing), r.spacing, source);
      if (r.band > 0) add(alongCircle(r.cx, r.cy, outer, r.spacing), r.spacing, source);
      appendGridCandidates(
        out, r.cx - outer, r.cy - outer, r.cx + outer, r.cy + outer, r.spacing, source,
        (x, y) => (x - r.cx) * (x - r.cx) + (y - r.cy) * (y - r.cy) <= outer * outer,
      );
    } else {
      const ring = r.points.map(([x, y]) => [x, y] as [number, number]);
      const edge = r.band > 0 ? bandRing(ring, r.band) : ring;
      add(alongRing(ring, r.spacing), r.spacing, source);
      if (r.band > 0) add(alongRing(edge, r.spacing), r.spacing, source);
      const xs = edge.map((q) => q[0]);
      const ys = edge.map((q) => q[1]);
      appendGridCandidates(out, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), r.spacing, source,
        (x, y) => insideFloatRing(x, y, edge));
    }
  }
  appendGridCandidates(out, 0, 0, width, height, params.spacing, 'background');
  return out;
}

// ---------------------------------------------------------------------------
// the outline inside a region's support
// ---------------------------------------------------------------------------

/** The greatest common divisor of two whole numbers, by Euclid. */
function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) [x, y] = [y, x % y];
  return x;
}

/**
 * The parameter intervals `[t0, t1]` (0 ≤ t0 < t1 ≤ 1) over which the segment
 * a → b (px) lies in a region's support — the region and its band, the set
 * {@link interiorCandidates} fills: for a circle the disc of radius `r + band`;
 * for a polygon the inside of its band ring (rigc's `offsetPolygon` by `band`),
 * or of the polygon itself when the band is 0.
 */
function supportIntervals(ax: number, ay: number, bx: number, by: number, r: ContourRegion): Array<[number, number]> {
  const dx = bx - ax;
  const dy = by - ay;
  if (r.shape === 'circle') {
    const R = r.r + r.band;
    const fx = ax - r.cx;
    const fy = ay - r.cy;
    const A = dx * dx + dy * dy;
    const B = 2 * (fx * dx + fy * dy);
    const disc = B * B - 4 * A * (fx * fx + fy * fy - R * R);
    if (disc <= 0) return [];
    const sq = Math.sqrt(disc);
    const t0 = Math.max(0, (-B - sq) / (2 * A));
    const t1 = Math.min(1, (-B + sq) / (2 * A));
    return t0 < t1 ? [[t0, t1]] : [];
  }
  const poly = r.points.map(([x, y]) => [x, y] as [number, number]);
  const ring = r.band > 0 ? bandRing(poly, r.band) : poly;
  const ts = [0, 1];
  for (let k = 0; k < ring.length; k++) {
    const [cx, cy] = ring[k];
    const [ex, ey] = ring[(k + 1) % ring.length];
    const den = dx * (ey - cy) - dy * (ex - cx);
    if (den === 0) continue;
    const t = ((cx - ax) * (ey - cy) - (cy - ay) * (ex - cx)) / den;
    const u = ((cx - ax) * dy - (cy - ay) * dx) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  ts.sort((p, q) => p - q);
  const out: Array<[number, number]> = [];
  for (let k = 0; k + 1 < ts.length; k++) {
    const [u, v] = [ts[k], ts[k + 1]];
    if (!(u < v) || !insideFloatRing(ax + ((u + v) / 2) * dx, ay + ((u + v) / 2) * dy, ring)) continue;
    const last = out[out.length - 1];
    if (last !== undefined && last[1] === u) last[1] = v;
    else out.push([u, v]);
  }
  return out;
}

/**
 * The outline with points inserted where it passes through a region's support
 * (issue #110). A region's weight ramps from 1 to 0 across its band; where an
 * outline edge crosses that ramp, the art beside the edge is held by the
 * edge's two ends alone (no interior point may sit within its keep radius of
 * the outline), so one long edge with one end at g = 1 and the other at g = 0
 * spreads the region's motion over its whole length. Measured on a public
 * part (demo/hair_front, issue #110): a 35 px edge through a radius-11 region
 * held the worst local pixel in every pose. The outline is therefore sampled
 * there the way the region's own boundary is:
 *
 * - **On the edge, exactly.** The outline's vertices are on the {@link GRID};
 *   the grid points ON an edge a → b are `a + j (b − a) / G`, j = 0..G, with
 *   G the greatest common divisor of the edge's two grid-unit differences.
 *   Every point inserted is one of them, so it is collinear with its edge
 *   exactly and the outline encloses the same set as before: coverage,
 *   overshoot, area and every interior point's keep test are unchanged by it.
 * - **Rule.** For each outline edge, in walk order, and each region, in the
 *   order declared: the intervals `[t0, t1]` of the edge inside the region's
 *   support ({@link supportIntervals}), their ends taken to the nearest grid
 *   points on the edge, `j0 = round(t0 G)` and `j1 = round(t1 G)`; that span
 *   is cut into `k = max(1, ceil(length × (j1 − j0) / G / spacing))` equal
 *   parts at the region's spacing (as {@link interiorCandidates} samples a
 *   region's boundary, `ceil(length / spacing)` per edge), and every cut
 *   `j0 + round(m (j1 − j0) / k)`, m = 0..k, strictly between the edge's
 *   ends (0 < j < G) is a candidate. Reading the span on the grid first makes
 *   the count exact where the span is: on an axis-aligned edge a 16 px span at
 *   spacing 4 is 4 parts, not 5 because a square root rounded up (selftest
 *   `CE10`; the mutant that counts the float span is caught there).
 * - **Kept** by the keep rule's own radius ({@link KEEP_FRACTION} × the
 *   region's spacing): a candidate at least that far from the edge's two ends
 *   and from every point already inserted on the outline, in walk order and,
 *   on one edge, in order of `j` (regions in declared order at a tie).
 *
 * What is not exact: the intervals use `Math.sqrt` (a circle) or rigc's
 * `offsetPolygon` (a polygon's band), so an engine that rounds a square root
 * differently could move a span's end by one grid step, and so a cut, or the
 * count `k` where `length × span / spacing` lies within an ulp of a whole
 * number on a slanted edge (`length` is a square root there); every position written is
 * an exact grid point on the edge whatever `j` is. **The hull's order:** every
 * vertex of the outline without regions is in the outline with them, in the
 * same cyclic order at the same position, and the first one (index 0) is
 * first; an inserted point sits between the two ends of its edge. A hull
 * vertex is renumbered only by the inserted points before it in walk order —
 * none when no region's support reaches the outline, which then is the same
 * list (selftest `CE14`).
 */
export function outlineInRegions(outline: ReadonlyArray<readonly [number, number]>, regions: readonly ContourRegion[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const placed: Array<{ x: number; y: number }> = [];
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = outline[i];
    const [bx, by] = outline[(i + 1) % n];
    out.push([ax, ay]);
    if (regions.length === 0) continue;
    const A = { x: snap(ax), y: snap(ay) };
    const B = { x: snap(bx), y: snap(by) };
    const G = gcd(B.x - A.x, B.y - A.y);
    if (G === 0) continue;
    const length = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    const cands: Array<{ j: number; radius: number }> = [];
    for (const r of regions) {
      const radius = keepRadius(r.spacing);
      for (const [t0, t1] of supportIntervals(ax, ay, bx, by, r)) {
        const j0 = Math.round(t0 * G);
        const j1 = Math.round(t1 * G);
        if (j1 <= j0) continue;
        const k = Math.max(1, Math.ceil(((j1 - j0) * length) / G / r.spacing));
        for (let m = 0; m <= k; m++) {
          const j = j0 + Math.round((m * (j1 - j0)) / k);
          if (j > 0 && j < G) cands.push({ j, radius });
        }
      }
    }
    cands.sort((p, q) => p.j - q.j);
    for (const c of cands) {
      const x = A.x + (c.j * (B.x - A.x)) / G;
      const y = A.y + (c.j * (B.y - A.y)) / G;
      const r2 = c.radius * c.radius;
      const far = (q: { x: number; y: number }): boolean => (q.x - x) * (q.x - x) + (q.y - y) * (q.y - y) >= r2;
      if (!far(A) || !far(B) || !placed.every(far)) continue;
      placed.push({ x, y });
      out.push([x / GRID, y / GRID]);
    }
  }
  return out;
}

/**
 * An outline with every edge longer than `maxEdge` px cut into `n = ceil(length / maxEdge)` equal pieces (issue
 * #265): between each edge's two ends, the points `a + (b − a)·k/n` for k = 1..n−1, each snapped to the {@link GRID}.
 * Every vertex of the outline is kept, in the same cyclic order and position from index 0, and an edge at or under
 * `maxEdge` gains nothing. The length is {@link edgeLength}'s. The snap moves a cut point off its edge by at most
 * half a grid unit (1/512 px); the mesh's topology and coverage checks read the cut outline as they read any other.
 * The measured reference is `capOutline` in `tools/outline_survey.ts` (issue #265, (G′)), which this states in `src/`.
 */
export function capOutlineEdges(outline: ReadonlyArray<readonly [number, number]>, maxEdge: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < outline.length; i++) {
    const [ax, ay] = outline[i];
    const [bx, by] = outline[(i + 1) % outline.length];
    out.push([ax, ay]);
    const n = Math.ceil(edgeLength(bx - ax, by - ay) / maxEdge);
    for (let k = 1; k < n; k++) out.push([snap(ax + ((bx - ax) * k) / n) / GRID, snap(ay + ((by - ay) * k) / n) / GRID]);
  }
  return out;
}

/**
 * The keep rule ({@link KEEP_FRACTION}) over the candidates in order, against
 * an outline in grid units. Exact: inside by the crossing rule on integers,
 * squared distances compared exactly, with `BigInt` to resolve rounded ties.
 */
export function keepPoints(hx: readonly number[], hy: readonly number[], candidates: readonly Candidate[], ribs: ReadonlyArray<readonly [number, number, number, number]> = []): Candidate[] {
  const kept: Candidate[] = [];
  const n = hx.length;
  for (const c of candidates) {
    const r2 = c.radius * c.radius;
    if (!insideRing(c.x, c.y, hx, hy)) continue;
    let ok = true;
    for (let i = 1; i < n && ok; i++) ok = farFromSegment(c.x, c.y, hx[i - 1], hy[i - 1], hx[i], hy[i], r2);
    if (ok) ok = farFromSegment(c.x, c.y, hx[n - 1], hy[n - 1], hx[0], hy[0], r2);
    // issue #188: a rib is held like the outline — no candidate within its keep radius of one, so nothing sits on a rib's row.
    for (let i = 0; i < ribs.length && ok; i++) ok = farFromSegment(c.x, c.y, ribs[i][0], ribs[i][1], ribs[i][2], ribs[i][3], r2);
    for (let k = 0; k < kept.length && ok; k++) {
      const dx = c.x - kept[k].x;
      const dy = c.y - kept[k].y;
      ok = dx * dx + dy * dy >= r2;
    }
    if (ok) kept.push(c);
  }
  return kept;
}

// ---------------------------------------------------------------------------
// ribs along a chain (issue #188)
// ---------------------------------------------------------------------------

/**
 * The declared ribs' own problems, before anything is traced: the shape of
 * each entry (`CONTOUR_PARAMETER`), and each link that cannot carry a rib
 * (`CONTOUR_RIB_LINK`) — one shorter than the outline's `tolerance` (or of no
 * length), where a row would sit within the outline's own simplification error
 * of the next, and a joint where the chain turns straight back on itself,
 * which has no direction across it.
 */
function ribProblems(part: string, p: ContourParams, out: Problem[]): void {
  const object = `contour mesh "${part}"`;
  const names = new Set<string>();
  (p.ribs ?? []).forEach((rb, i) => {
    const at = `${object}, ribs[${i}]`;
    if (typeof rb.chain !== 'string' || rb.chain === '' || names.has(rb.chain)) {
      out.push({ code: 'CONTOUR_PARAMETER', object: `${at}.chain`, detail: `is ${JSON.stringify(rb.chain)}; a chain name, non-empty and given once, is required` });
    } else names.add(rb.chain);
    if (!Number.isInteger(rb.stations) || rb.stations < 0) out.push({ code: 'CONTOUR_PARAMETER', object: `${at}.stations`, detail: `is ${rb.stations}; a whole number, 0 or more, is required (the ribs between a link's origin and its end)` });
    const pts = rb.points;
    if (!Array.isArray(pts) || pts.length < 2 || !pts.every((q) => Array.isArray(q) && q.length === 2 && finite(q[0]) && finite(q[1]))) {
      out.push({ code: 'CONTOUR_PARAMETER', object: `${at}.points`, detail: `has ${Array.isArray(pts) ? pts.length : 'no'} point(s); the chain's points and its tip, 2 or more finite [x, y] pairs, are required` });
      return;
    }
    const unit: Array<[number, number]> = [];
    for (let k = 0; k + 1 < pts.length; k++) {
      const dx = pts[k + 1][0] - pts[k][0];
      const dy = pts[k + 1][1] - pts[k][1];
      const len = Math.sqrt(dx * dx + dy * dy);
      unit.push(len > 0 ? [dx / len, dy / len] : [0, 0]);
      if (!(len > 0) || len < p.tolerance) {
        out.push({
          code: 'CONTOUR_RIB_LINK',
          object: `${object}, chain "${rb.chain}" link ${k}`,
          detail: `runs ${len} px from (${pts[k][0]}, ${pts[k][1]}) to ${k + 2 < pts.length ? `points[${k + 1}]` : 'the tip'} (${pts[k + 1][0]}, ${pts[k + 1][1]}); a link longer than 0 and at least the outline tolerance ${p.tolerance} px (contour.tolerance, or auto.source.tolerance) is required — a row of vertices closer than that to the next sits inside the outline's own simplification error`,
        });
      }
    }
    for (let k = 1; k < unit.length; k++) {
      if (unit[k - 1][0] + unit[k][0] === 0 && unit[k - 1][1] + unit[k][1] === 0 && (unit[k][0] !== 0 || unit[k][1] !== 0)) {
        out.push({ code: 'CONTOUR_RIB_LINK', object: `${object}, chain "${rb.chain}" link ${k}`, detail: `turns straight back along link ${k - 1} at (${pts[k][0]}, ${pts[k][1]}), so the joint has no direction across it; a chain that does not fold back on itself is required` });
      }
    }
  });
}

/** Do the closed segments a–b and c–d (grid units) meet — cross or touch? Exact: orientations of grid integers. */
export function segmentsMeet(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const o1 = Math.sign(orient(ax, ay, bx, by, cx, cy));
  const o2 = Math.sign(orient(ax, ay, bx, by, dx, dy));
  const o3 = Math.sign(orient(cx, cy, dx, dy, ax, ay));
  const o4 = Math.sign(orient(cx, cy, dx, dy, bx, by));
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  const on = (px: number, py: number, qx: number, qy: number, rx: number, ry: number): boolean => Math.min(px, qx) <= rx && rx <= Math.max(px, qx) && Math.min(py, qy) <= ry && ry <= Math.max(py, qy);
  return (o1 === 0 && on(ax, ay, bx, by, cx, cy)) || (o2 === 0 && on(ax, ay, bx, by, dx, dy)) || (o3 === 0 && on(cx, cy, dx, dy, ax, ay)) || (o4 === 0 && on(cx, cy, dx, dy, bx, by));
}

/** Where the ribs went (issue #188): the outline with their ends on it, their interior points, and their rows. */
export interface RibPlacement {
  /** The outline (px) with every rib's two ends inserted on the edge each lands on. */
  outline: Array<[number, number]>;
  /** The ribs' interior points, grid units, in rib order: they are the first interior vertices, from index `outline.length`. */
  points: Candidate[];
  /** Each rib's segment from end to end, grid units: no other interior point is kept within its keep radius of one. */
  segments: Array<[number, number, number, number]>;
  /** Each rib's vertices, end to end, in the mesh's vertex indices. */
  ribs: ContourRib[];
}

/**
 * The ribs of every declared chain (issue #188): a row of vertices across the
 * part at each link joint and at `stations` points between, placed on the
 * outline the mode traced. **The rule**, in part-image px (y down):
 *
 * 1. **Where.** Link k runs from `points[k]` to `points[k + 1]` (the last to
 *    the tip). Each link carries a rib at its origin (station 0) and at
 *    `points[k] + m/(stations + 1) · (points[k + 1] − points[k])`, m =
 *    1..stations — so a chain of L links carries L × (stations + 1) ribs, in
 *    chain order, then link, then station. The tip carries none: it is the
 *    strand's end, which the outline already holds.
 * 2. **Across.** The rib's direction d is the link's at a station and at the
 *    chain's root; at a joint between two links it is the sum of the two
 *    links' unit directions, the bisector of the bend. The rib is the line
 *    through the point along n = (−d_y, d_x) / |d|.
 * 3. **Clipped to the art.** The point must be on the part's art — its pixel
 *    (the floor of each coordinate) has alpha above the threshold — and
 *    strictly inside the outline (`CONTOUR_RIB_ART` otherwise: a rib that
 *    leaves the art entirely). From it the line runs both ways to the first
 *    point where it meets the outline (an edge or a vertex); those two points,
 *    snapped to the {@link GRID}, are the rib's ends. The outline is the art
 *    at the mode's threshold, holes filled, grown by the margin and simplified
 *    at the tolerance; a rib's ends are on it because a vertex off it would be
 *    no part of the mesh's boundary.
 * 4. **The ends join the outline.** Each end is inserted between the two ends
 *    of the outline edge it lands on (in order along the edge), or is that
 *    edge's vertex when it snaps onto one. Snapping moves an end off its edge
 *    by at most half a grid unit, 1/512 px; the outline is then held to every
 *    check it always was (self-intersection here, coverage and overshoot on the
 *    mesh), so a move that mattered is refused, not hidden.
 * 5. **Between the ends**, at the mode's background spacing s: the rib's own
 *    point (the joint or the station, snapped to the grid) is an interior
 *    vertex, and each half — from an end to the point — of length ℓ is cut
 *    into k = max(1, ⌈ℓ / s⌉) equal parts, whose k − 1 cuts, each snapped,
 *    are interior vertices too. So the joint itself is on its row, where the
 *    two links' weights meet. Each must lie inside the outline at least one
 *    grid unit from every outline edge (`CONTOUR_RIB_ART` otherwise).
 * 6. **No two ribs meet** — cross, touch or share an end, ends as snapped
 *    (`CONTOUR_RIB_CROSSING`, naming both): two rows through one point are no
 *    longer two cross-sections.
 *
 * The triangulation then makes every consecutive pair of a rib an edge and
 * never flips it ({@link Triangulation.constrain}), and keeps every other
 * interior point at least its keep radius from every rib ({@link keepPoints}),
 * so each rib is a row of edges across the strand. Nothing here reads a weight.
 */
export function placeRibs(part: string, outline: ReadonlyArray<readonly [number, number]>, mask: AlphaMask, art: Mask, params: ContourParams): RibPlacement | Problem[] {
  const object = `contour mesh "${part}"`;
  const out: Problem[] = [];
  const n = outline.length;
  const hx = outline.map((q) => snap(q[0]));
  const hy = outline.map((q) => snap(q[1]));
  interface Hit { edge: number; u: number; x: number; y: number }
  interface Planned { name: string; qx: number; qy: number; lo: Hit; hi: Hit }
  const planned: Planned[] = [];
  for (const rb of params.ribs ?? []) {
    const P = rb.points;
    const unit = (k: number): [number, number] => {
      const dx = P[k + 1][0] - P[k][0];
      const dy = P[k + 1][1] - P[k][1];
      const len = Math.sqrt(dx * dx + dy * dy);
      return [dx / len, dy / len];
    };
    for (let k = 0; k + 1 < P.length; k++) {
      for (let m = 0; m <= rb.stations; m++) {
        const name = `rib ${rb.chain} link ${k} station ${m}`;
        let qx: number;
        let qy: number;
        let dx: number;
        let dy: number;
        if (m === 0) {
          [qx, qy] = [P[k][0], P[k][1]];
          if (k === 0) [dx, dy] = unit(0);
          else {
            const a = unit(k - 1);
            const b = unit(k);
            [dx, dy] = [a[0] + b[0], a[1] + b[1]];
          }
        } else {
          const t = m / (rb.stations + 1);
          [qx, qy] = [P[k][0] + (P[k + 1][0] - P[k][0]) * t, P[k][1] + (P[k + 1][1] - P[k][1]) * t];
          [dx, dy] = unit(k);
        }
        const dl = Math.sqrt(dx * dx + dy * dy);
        const nx = -dy / dl;
        const ny = dx / dl;
        const px = Math.floor(qx);
        const py = Math.floor(qy);
        const inWindow = px >= 0 && py >= 0 && px < art.width && py < art.height;
        const onArt = inWindow && art.data[py * art.width + px] !== 0;
        if (!onArt || !insideRing(snap(qx), snap(qy), hx, hy)) {
          out.push({
            code: 'CONTOUR_RIB_ART',
            object: `${object}, ${name}`,
            detail: `${m === 0 ? (k === 0 ? "the chain's root" : 'the joint') : `station ${m} of the link`} is at (${qx}, ${qy}) in the part image (${inWindow ? `pixel (${px}, ${py}), alpha ${mask.alpha[py * art.width + px]}` : `outside its ${art.width}x${art.height} px`})${onArt ? ', on the art but not inside the outline' : `, not art (alpha above ${params.threshold})`}; a rib is the part's cross-section through the chain, so its point must lie on the part's art, inside the outline — move the chain onto the part, or leave the chain "${rb.chain}" out of ribs`,
          });
          continue;
        }
        let lo: Hit | null = null;
        let hi: Hit | null = null;
        let loS = -Infinity;
        let hiS = Infinity;
        for (let i = 0; i < n; i++) {
          const [ax, ay] = outline[i];
          const [bx, by] = outline[(i + 1) % n];
          const ex = bx - ax;
          const ey = by - ay;
          const den = nx * ey - ny * ex;
          if (den === 0) continue;
          const wx = ax - qx;
          const wy = ay - qy;
          const s = (wx * ey - wy * ex) / den;
          const u = (wx * ny - wy * nx) / den;
          if (u < 0 || u > 1 || s === 0) continue;
          if (s > 0 && s < hiS) [hiS, hi] = [s, { edge: i, u, x: snap(qx + s * nx), y: snap(qy + s * ny) }];
          if (s < 0 && s > loS) [loS, lo] = [s, { edge: i, u, x: snap(qx + s * nx), y: snap(qy + s * ny) }];
        }
        if (lo === null || hi === null) {
          out.push({ code: 'CONTOUR_RIB_ART', object: `${object}, ${name}`, detail: `the line across the chain at (${qx}, ${qy}) meets the outline on ${lo === null && hi === null ? 'neither side' : 'one side only'}; a point inside the outline is required` });
          continue;
        }
        planned.push({ name, qx: snap(qx), qy: snap(qy), lo, hi });
      }
    }
  }
  if (out.length > 0) return out;
  for (let i = 0; i < planned.length; i++) {
    for (let j = i + 1; j < planned.length; j++) {
      const a = planned[i];
      const b = planned[j];
      if (segmentsMeet(a.lo.x, a.lo.y, a.hi.x, a.hi.y, b.lo.x, b.lo.y, b.hi.x, b.hi.y)) {
        out.push({
          code: 'CONTOUR_RIB_CROSSING',
          object: `${object}, ${a.name}`,
          detail: `from (${a.lo.x / GRID}, ${a.lo.y / GRID}) to (${a.hi.x / GRID}, ${a.hi.y / GRID}) meets ${b.name}, from (${b.lo.x / GRID}, ${b.lo.y / GRID}) to (${b.hi.x / GRID}, ${b.hi.y / GRID}); ribs that cross, touch or share an end are required to be apart — two rows through one point are not two cross-sections (fewer stations, or a chain that bends less sharply inside a wide part)`,
        });
      }
    }
  }
  if (out.length > 0) return out;

  // The ends onto the outline, edge by edge, in order along each edge (rib, then the lo end first, at a tie).
  const onEdge: Array<Array<{ u: number; x: number; y: number; rib: number; side: 0 | 1 }>> = Array.from({ length: n }, () => []);
  planned.forEach((r, k) => {
    onEdge[r.lo.edge].push({ u: r.lo.u, x: r.lo.x, y: r.lo.y, rib: k, side: 0 });
    onEdge[r.hi.edge].push({ u: r.hi.u, x: r.hi.x, y: r.hi.y, rib: k, side: 1 });
  });
  const next: Array<[number, number]> = [];
  const start: number[] = [];
  const endAt = planned.map(() => [-1, -1]);
  const toNext: Array<{ rib: number; side: 0 | 1; edge: number }> = [];
  for (let i = 0; i < n; i++) {
    start.push(next.length);
    next.push([outline[i][0], outline[i][1]]);
    const list = onEdge[i].sort((p, q) => p.u - q.u || p.rib - q.rib || p.side - q.side);
    for (const e of list) {
      const j = (i + 1) % n;
      if (e.x === hx[i] && e.y === hy[i]) endAt[e.rib][e.side] = start[i];
      else if (e.x === hx[j] && e.y === hy[j]) toNext.push({ rib: e.rib, side: e.side, edge: j });
      else {
        endAt[e.rib][e.side] = next.length;
        next.push([e.x / GRID, e.y / GRID]);
      }
    }
  }
  for (const t of toNext) endAt[t.rib][t.side] = start[t.edge];
  if (signedArea(next) <= 0 || findSelfIntersection(next) !== null) {
    const c = findSelfIntersection(next);
    return [{ code: 'CONTOUR_SELF_INTERSECTION', object, detail: `with the ribs' ends put on it, its outline ${c === null ? 'encloses no positive area' : `edge ${c[0]} meets edge ${c[1]}`}; an outline that touches itself nowhere is required — each end moves at most 1/512 px off its edge, so fewer stations or a lower tolerance` }];
  }
  const H = next.length;
  const nx = next.map((q) => snap(q[0]));
  const ny = next.map((q) => snap(q[1]));
  const points: Candidate[] = [];
  const segments: Array<[number, number, number, number]> = [];
  const ribs: ContourRib[] = [];
  const radius = keepRadius(params.spacing);
  planned.forEach((r, k) => {
    const vertices = [endAt[k][0]];
    // The rib's own point, then each half cut at the spacing: lo end -> point -> hi end, every cut snapped.
    const along: Array<[number, number]> = [];
    const half = (ax: number, ay: number, bx: number, by: number, last: boolean): void => {
      const parts = Math.max(1, Math.ceil(Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)) / GRID / params.spacing));
      for (let j = 1; j < parts; j++) along.push([Math.round(ax + ((bx - ax) * j) / parts), Math.round(ay + ((by - ay) * j) / parts)]);
      if (!last) along.push([bx, by]);
    };
    half(r.lo.x, r.lo.y, r.qx, r.qy, false);
    half(r.qx, r.qy, r.hi.x, r.hi.y, true);
    along.forEach(([x, y], j) => {
      let ok = insideRing(x, y, nx, ny);
      for (let i = 0; i < H && ok; i++) ok = farFromSegment(x, y, nx[i], ny[i], nx[(i + 1) % H], ny[(i + 1) % H], 1);
      if (!ok) {
        out.push({ code: 'CONTOUR_RIB_ART', object: `${object}, ${r.name}`, detail: `its point ${j + 1} of ${along.length} between the ends, (${x / GRID}, ${y / GRID}), is outside the outline or within 1/${GRID} px of it; every point between a rib's ends inside the outline is required` });
        return;
      }
      vertices.push(H + points.length);
      points.push({ x, y, radius, source: 'ribs' });
    });
    vertices.push(endAt[k][1]);
    segments.push([r.lo.x, r.lo.y, r.hi.x, r.hi.y]);
    ribs.push({ name: r.name, vertices });
  });
  if (out.length > 0) return out;
  return { outline: next, points, segments, ribs };
}
