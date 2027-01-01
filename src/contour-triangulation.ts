import { type Problem } from './errors.ts';
import { checkHullOrder, findSelfIntersection, MeshError, traceOutline } from '@rig-c/core/mesh';
import { GRID, MAX_SIDE, orient, inCircle, snap } from './contour-sampling.ts';

// ---------------------------------------------------------------------------
// the triangulation
// ---------------------------------------------------------------------------

/**
 * A triangulation under construction: triangles as vertex triples wound with
 * `orient > 0`, and every directed edge a→b mapped to the triangle that holds
 * it. The neighbour across a→b is the owner of b→a; an outline edge has none,
 * which is what makes it unflippable.
 */
export class Triangulation {
  readonly tri: number[] = [];
  private readonly owner = new Map<number, number>();
  /** Edges never flipped, beside the outline's (issue #188: the ribs' rows), by their smaller-index-first key. */
  private readonly locked = new Set<number>();

  constructor(
    readonly X: readonly number[],
    readonly Y: readonly number[],
  ) {}

  private key(a: number, b: number): number {
    return a * this.X.length + b;
  }

  get count(): number {
    return this.tri.length / 3;
  }

  /** Is the undirected edge a–b one {@link constrain} locked? */
  isLocked(a: number, b: number): boolean {
    return this.locked.size > 0 && this.locked.has(this.key(Math.min(a, b), Math.max(a, b)));
  }

  /** Lock the undirected edge a–b, so no flip ever removes it. */
  lock(a: number, b: number): void {
    this.locked.add(this.key(Math.min(a, b), Math.max(a, b)));
  }

  /**
   * Make a–b an edge of the triangulation and lock it (issue #188). While it
   * is not one, the first interior edge in triangle order that crosses the
   * open segment a–b strictly (exact orientations) and whose two triangles form
   * a strictly convex quad is flipped (Sloan's edge recovery). Requires that
   * no vertex lies on the open segment, which the rib rule ensures: every
   * other interior point is kept its keep radius off a rib, and a rib's ends
   * are the outline's first contact on each side. Returns false, without
   * locking, when no crossing edge can be flipped or `limit` flips pass first.
   */
  constrain(a: number, b: number, limit: number): boolean {
    for (let step = 0; step <= limit; step++) {
      if (this.ownerOf(a, b) !== undefined || this.ownerOf(b, a) !== undefined) {
        this.lock(a, b);
        return true;
      }
      let flipped = false;
      for (let t = 0; t < this.count && !flipped; t++) {
        for (let k = 0; k < 3; k++) {
          const u = this.tri[3 * t + k];
          const v = this.tri[3 * t + ((k + 1) % 3)];
          if (u === a || u === b || v === a || v === b) continue;
          const o = this.ownerOf(v, u);
          if (o === undefined || o < t || this.isLocked(u, v)) continue;
          const s1 = Math.sign(this.orient(a, b, u)) * Math.sign(this.orient(a, b, v));
          const s2 = Math.sign(this.orient(u, v, a)) * Math.sign(this.orient(u, v, b));
          if (s1 >= 0 || s2 >= 0) continue;
          const c = this.third(t, u);
          const d = this.third(o, v);
          if (!(this.orient(u, d, c) > 0 && this.orient(v, c, d) > 0)) continue;
          this.flip(t, o, u, v, c, d);
          flipped = true;
          break;
        }
      }
      if (!flipped) return false;
    }
    return false;
  }

  ownerOf(a: number, b: number): number | undefined {
    return this.owner.get(this.key(a, b));
  }

  private link(t: number): void {
    const [a, b, c] = [this.tri[3 * t], this.tri[3 * t + 1], this.tri[3 * t + 2]];
    this.owner.set(this.key(a, b), t);
    this.owner.set(this.key(b, c), t);
    this.owner.set(this.key(c, a), t);
  }

  private unlink(t: number): void {
    const [a, b, c] = [this.tri[3 * t], this.tri[3 * t + 1], this.tri[3 * t + 2]];
    this.owner.delete(this.key(a, b));
    this.owner.delete(this.key(b, c));
    this.owner.delete(this.key(c, a));
  }

  /** Overwrite triangle `t` (or append when `t` is the count). */
  set(t: number, a: number, b: number, c: number): void {
    if (t < this.count) this.unlink(t);
    this.tri[3 * t] = a;
    this.tri[3 * t + 1] = b;
    this.tri[3 * t + 2] = c;
    this.link(t);
  }

  orient(a: number, b: number, c: number): number {
    return orient(this.X[a], this.Y[a], this.X[b], this.Y[b], this.X[c], this.Y[c]);
  }

  /** The vertex of triangle `t` that is not on its directed edge a→b. */
  third(t: number, a: number): number {
    const v = [this.tri[3 * t], this.tri[3 * t + 1], this.tri[3 * t + 2]];
    const k = v.indexOf(a);
    return v[(k + 2) % 3];
  }

  /**
   * Is the edge a→b (of triangle `t`, opposite vertex c) not locally Delaunay —
   * the vertex d across it strictly inside the circumcircle of a, b, c — and
   * flippable (a, d, c and b, c, d both strictly wound)? Exact; a tie (d on the
   * circle) is not a violation.
   */
  illegal(a: number, b: number, c: number, d: number): boolean {
    const { X, Y } = this;
    if (inCircle(X[a], Y[a], X[b], Y[b], X[c], Y[c], X[d], Y[d]) <= 0n) return false;
    return this.orient(a, d, c) > 0 && this.orient(b, c, d) > 0;
  }

  /** Flip the edge a→b shared by t = (a, b, c) and u = (b, a, d) into c–d: t becomes (a, d, c), u becomes (b, c, d). */
  flip(t: number, u: number, a: number, b: number, c: number, d: number): void {
    this.unlink(t);
    this.unlink(u);
    this.tri[3 * t] = a;
    this.tri[3 * t + 1] = d;
    this.tri[3 * t + 2] = c;
    this.tri[3 * u] = b;
    this.tri[3 * u + 1] = c;
    this.tri[3 * u + 2] = d;
    this.link(t);
    this.link(u);
  }

  /** Restore the Delaunay condition around a new point p, from the edges opposite it, last pushed first. */
  legalize(p: number, edges: Array<[number, number]>): void {
    while (edges.length > 0) {
      const [x, y] = edges.pop() as [number, number];
      const t = this.ownerOf(x, y);
      const u = this.ownerOf(y, x);
      if (t === undefined || u === undefined) continue; // an outline edge: never flipped
      if (this.isLocked(x, y)) continue; // a rib's edge (issue #188): never flipped
      if (this.third(t, x) !== p) continue; // the edge was flipped away since it was pushed
      const d = this.third(u, y);
      if (!this.illegal(x, y, p, d)) continue;
      this.flip(t, u, x, y, p, d);
      edges.push([x, d], [d, y]);
    }
  }

  /** Flip every interior edge that is not locally Delaunay, scanning in triangle order, until a pass flips none. Returns the flips. */
  legalizeAll(): number {
    let flips = 0;
    for (let changed = true; changed; ) {
      changed = false;
      for (let t = 0; t < this.count; t++) {
        for (let k = 0; k < 3; k++) {
          const a = this.tri[3 * t + k];
          const b = this.tri[3 * t + ((k + 1) % 3)];
          const u = this.ownerOf(b, a);
          if (u === undefined || u < t || this.isLocked(a, b)) continue;
          const c = this.third(t, a);
          const d = this.third(u, b);
          if (!this.illegal(a, b, c, d)) continue;
          this.flip(t, u, a, b, c, d);
          flips++;
          changed = true;
          break;
        }
      }
    }
    return flips;
  }

  /** Interior edges that are not locally Delaunay — the count the report carries. */
  violations(): number {
    let n = 0;
    for (let t = 0; t < this.count; t++) {
      for (let k = 0; k < 3; k++) {
        const a = this.tri[3 * t + k];
        const b = this.tri[3 * t + ((k + 1) % 3)];
        const u = this.ownerOf(b, a);
        if (u === undefined || u < t || this.isLocked(a, b)) continue;
        const { X, Y } = this;
        const c = this.third(t, a);
        const d = this.third(u, b);
        if (inCircle(X[a], Y[a], X[b], Y[b], X[c], Y[c], X[d], Y[d]) > 0n) n++;
      }
    }
    return n;
  }

  /**
   * Insert vertex p: split the first triangle (in index order) that holds it,
   * in three, or — when it lies on an interior edge — that triangle and its
   * neighbour across the edge, in four; then legalize.
   */
  insert(p: number): void {
    for (let t = 0; t < this.count; t++) {
      const a = this.tri[3 * t];
      const b = this.tri[3 * t + 1];
      const c = this.tri[3 * t + 2];
      // A negative side rejects the triangle. Keep zero for the edge split below.
      const o1 = this.orient(a, b, p);
      if (o1 < 0) continue;
      const o2 = this.orient(b, c, p);
      if (o2 < 0) continue;
      const o3 = this.orient(c, a, p);
      if (o3 < 0) continue;
      const zero = o1 === 0 ? [a, b, c] : o2 === 0 ? [b, c, a] : o3 === 0 ? [c, a, b] : null;
      if (zero === null) {
        this.set(t, a, b, p);
        const t2 = this.count;
        this.set(t2, b, c, p);
        this.set(t2 + 1, c, a, p);
        this.legalize(p, [[a, b], [b, c], [c, a]]);
        return;
      }
      const [e0, e1, e2] = zero; // p on e0→e1, e2 opposite
      const u = this.ownerOf(e1, e0);
      if (u === undefined) throw new Error(`contour: vertex ${p} lies on outline edge ${e0}-${e1}, which the keep radius rules out`);
      const d = this.third(u, e1);
      this.set(t, e2, e0, p);
      this.set(u, e1, e2, p);
      const t3 = this.count;
      this.set(t3, d, e1, p);
      this.set(t3 + 1, e0, d, p);
      this.legalize(p, [[e2, e0], [e1, e2], [d, e1], [e0, d]]);
      return;
    }
    throw new Error(`contour: no triangle holds vertex ${p}, which the keep rule placed strictly inside the outline`);
  }
}

/**
 * Interior edges of a mesh in this module's form that are not locally
 * Delaunay: the vertex across the edge strictly inside the circumcircle of the
 * triangle on this side. Exact on {@link GRID} coordinates; 0 for a
 * constrained Delaunay triangulation (the outline's edges, which have no
 * neighbour, are not asked). Being Delaunay does not depend on winding, so
 * each triangle is read in the order that is clockwise on screen — the order
 * the triangulation's predicates are written for — whichever way it is listed:
 * the module's output (counter-clockwise in Spine world) and a list wound as
 * the outline read the same. A `constrained` edge (issue #188: a rib's) is
 * not asked, as an outline edge is not: it is kept whatever its circle holds.
 */
export function delaunayViolations(vertices: ReadonlyArray<readonly [number, number]>, triangles: readonly number[], constrained: ReadonlyArray<readonly [number, number]> = []): number {
  const X = vertices.map((v) => snap(v[0]));
  const Y = vertices.map((v) => snap(v[1]));
  const mesh = new Triangulation(X, Y);
  for (const [a, b] of constrained) mesh.lock(a, b);
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    if (orient(X[a], Y[a], X[b], Y[b], X[c], Y[c]) < 0) mesh.set(t / 3, a, c, b);
    else mesh.set(t / 3, a, b, c);
  }
  return mesh.violations();
}

/** Each triangle rotated to start at its smallest index (winding kept), and the list sorted. */
export function canonicalTriangles(tri: readonly number[]): number[] {
  const rows: Array<[number, number, number]> = [];
  for (let t = 0; t < tri.length; t += 3) {
    const v = [tri[t], tri[t + 1], tri[t + 2]];
    const k = v.indexOf(Math.min(...v));
    rows.push([v[k], v[(k + 1) % 3], v[(k + 2) % 3]]);
  }
  rows.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
  return rows.flat();
}

// ---------------------------------------------------------------------------
// the checks a returned mesh is held to
// ---------------------------------------------------------------------------

/** Twice the area a closed ring of grid units encloses, exactly: the shoelace sum in `BigInt`. */
export function twiceAreaUnits(xs: readonly number[], ys: readonly number[]): bigint {
  let sum = 0n;
  for (let i = 0; i < xs.length; i++) {
    const j = (i + 1) % xs.length;
    sum += BigInt(xs[i]) * BigInt(ys[j]) - BigInt(xs[j]) * BigInt(ys[i]);
  }
  return sum;
}

/** A twice-area in grid units², as px² for a message or the report (rounded once, at the end). */
export const unitsToPx2 = (twice: bigint): number => Number(twice) / 2 / (GRID * GRID);

/**
 * The topology refusals of the settled comment, on any mesh in this module's
 * form (part-image px, y down, the outline first), each naming the part:
 *
 * - `CONTOUR_INDEX` — a triangle index that is not a whole number in range;
 * - `CONTOUR_GRID` — a vertex that is not on the {@link GRID} inside
 *   ±{@link MAX_SIDE} px: every exact predicate below is exact only there;
 * - `CONTOUR_COINCIDENT_VERTICES` — two vertices at the same point;
 * - `CONTOUR_ZERO_AREA_TRIANGLE` — a triangle whose corners are collinear;
 * - `CONTOUR_SELF_INTERSECTION` — the first `hull` vertices, as a ring, meet
 *   themselves (rigc's `findSelfIntersection`, touching included);
 * - `CONTOUR_ONE_LOOP` — rigc's own `traceOutline` and `checkHullOrder`, the
 *   functions its gate runs on an authored mesh: one closed loop, `2V − hull −
 *   2` triangles, the outline first and in order, and a `hull` that agrees;
 * - `CONTOUR_TILING` — a triangle that is not counter-clockwise in Spine world
 *   (y up: a negative area in this module's y-down units), or triangle areas
 *   that do not sum to the area the outline encloses: with every triangle
 *   wound one way and the boundary the outline, the sum is what rules out an
 *   overlap. rigc's
 *   `traceOutline` counts edge USES, so a triangle listed four times over (its
 *   edges then used four times, "interior") passes it; the sum does not
 *   (selftest `CT18`).
 *
 * Orientation is computed on grid integers (exact, see the module header);
 * the two area sums in `BigInt`.
 */
export function contourTopologyProblems(part: string, vertices: ReadonlyArray<readonly [number, number]>, triangles: readonly number[], hull: number): Problem[] {
  const out: Problem[] = [];
  const object = `contour mesh "${part}"`;
  const V = vertices.length;
  const badIndex = triangles.findIndex((i) => !Number.isInteger(i) || i < 0 || i >= V);
  if (triangles.length % 3 !== 0 || badIndex >= 0) {
    out.push({
      code: 'CONTOUR_INDEX',
      object,
      detail:
        triangles.length % 3 !== 0
          ? `has ${triangles.length} triangle indices; a multiple of 3 is required`
          : `triangle ${Math.floor(badIndex / 3)} names vertex ${triangles[badIndex]}; whole numbers in 0..${V - 1} are required`,
    });
    return out;
  }
  const X = vertices.map((v) => v[0] * GRID);
  const Y = vertices.map((v) => v[1] * GRID);
  const off = X.findIndex((x, i) => !Number.isInteger(x) || !Number.isInteger(Y[i]) || Math.abs(x) > MAX_SIDE * GRID || Math.abs(Y[i]) > MAX_SIDE * GRID);
  if (off >= 0) {
    out.push({ code: 'CONTOUR_GRID', object, detail: `vertex ${off} is at (${vertices[off][0]}, ${vertices[off][1]}); every coordinate must be a multiple of 1/${GRID} px within ±${MAX_SIDE} px, where the predicates are exact` });
    return out;
  }
  const seen = new Map<string, number>();
  for (let i = 0; i < V; i++) {
    const k = `${X[i]},${Y[i]}`;
    const j = seen.get(k);
    if (j !== undefined) {
      out.push({ code: 'CONTOUR_COINCIDENT_VERTICES', object, detail: `vertices ${j} and ${i} are both at (${vertices[i][0]}, ${vertices[i][1]}); distinct positions are required` });
      break;
    }
    seen.set(k, i);
  }
  let against = -1;
  let sum = 0n;
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]];
    const s = orient(X[a], Y[a], X[b], Y[b], X[c], Y[c]);
    if (s === 0) {
      out.push({ code: 'CONTOUR_ZERO_AREA_TRIANGLE', object, detail: `triangle ${t / 3} (${a}, ${b}, ${c}) has zero area; every triangle needs a non-zero area` });
      break;
    }
    // Counter-clockwise in Spine world is a NEGATIVE orientation in y-down units (the y flip changes the sign).
    if (s > 0 && against < 0) against = t / 3;
    sum -= BigInt(s);
  }
  const ring = vertices.slice(0, hull).map(([x, y]) => [x, y] as [number, number]);
  const crossing = hull >= 3 ? findSelfIntersection(ring) : null;
  if (crossing !== null) {
    out.push({ code: 'CONTOUR_SELF_INTERSECTION', object, detail: `outline edge ${crossing[0]} meets outline edge ${crossing[1]}; an outline that touches itself nowhere is required` });
  }
  try {
    const outline = traceOutline(V, triangles);
    if (outline.hull !== hull) throw new MeshError(`it declares hull ${hull} and its triangles outline ${outline.hull} vertices`);
    checkHullOrder(outline, V);
  } catch (err) {
    if (!(err instanceof MeshError)) throw err;
    out.push({ code: 'CONTOUR_ONE_LOOP', object, detail: `rig-c's traceOutline/checkHullOrder: ${err.message}; one closed loop of the first ${hull} vertices in order, with 2 x ${V} - ${hull} - 2 = ${2 * V - hull - 2} triangles, is required` });
  }
  const listed = twiceAreaUnits(X.slice(0, hull), Y.slice(0, hull));
  const outlineTwice = listed < 0n ? -listed : listed;
  if (against >= 0 || (out.length === 0 && sum !== outlineTwice)) {
    out.push({
      code: 'CONTOUR_TILING',
      object,
      detail:
        against >= 0
          ? `triangle ${against} (${triangles[3 * against]}, ${triangles[3 * against + 1]}, ${triangles[3 * against + 2]}) is clockwise in Spine world; every triangle must be counter-clockwise in Spine world (y up), the winding rig-c reads a mesh in`
          : `its triangles' areas sum to ${unitsToPx2(sum)} px² and its outline encloses ${unitsToPx2(outlineTwice)} px²; equal is required, or triangles overlap`,
    });
  }
  return out;
}
