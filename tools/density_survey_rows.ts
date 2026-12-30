import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { contourTopologyProblems, GRID } from '../src/contour.ts';
import { ART_ALPHA, counterClockwiseInSpineWorld, latticeMesh } from '../src/mesh.ts';
import { alphaAbove, readPng } from '../src/raster/index.ts';
import { OFFSET_PLACES, PAD, rigJsonText } from '../src/rig.ts';
import { pyRound } from '../src/round.ts';
import { DEFAULT_LIMITS, type InfluenceLimits, influences, type Segment } from '../src/weights.ts';
import {
  type Obj,
  obj,
  arr,
  num,
  str,
  readJson,
  nums,
  type PartBox,
  type BoneMatrix,
  type Geometry,
  type P2,
  resolveSegments,
} from './density_survey_inputs.ts';

// ---------------------------------------------------------------------------
// arm 2: rows across the chain
// ---------------------------------------------------------------------------

export function orient(a: P2, b: P2, c: P2): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function insidePolygon(p: P2, poly: readonly P2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segmentsMeet(a: P2, b: P2, c: P2, d: P2): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  const on = (p: P2, q: P2, r: P2): boolean => Math.min(p[0], q[0]) <= r[0] && r[0] <= Math.max(p[0], q[0]) && Math.min(p[1], q[1]) <= r[1] && r[1] <= Math.max(p[1], q[1]);
  return (o1 === 0 && on(a, b, c)) || (o2 === 0 && on(a, b, d)) || (o3 === 0 && on(c, d, a)) || (o4 === 0 && on(c, d, b));
}

/** The in-circle test of d against the triangle a, b, c with orient(a, b, c) > 0: positive when d is strictly inside. */
function inCircle(a: P2, b: P2, c: P2, d: P2): number {
  const [adx, ady] = [a[0] - d[0], a[1] - d[1]];
  const [bdx, bdy] = [b[0] - d[0], b[1] - d[1]];
  const [cdx, cdy] = [c[0] - d[0], c[1] - d[1]];
  const ad = adx * adx + ady * ady;
  const bd = bdx * bdx + bdy * bdy;
  const cd = cdx * cdx + cdy * cdy;
  return adx * (bdy * cd - bd * cdy) - ady * (bdx * cd - bd * cdx) + ad * (bdx * cdy - bdy * cdx);
}

/** Ear clipping of one simple polygon (vertex indices), strict ears only; null when no ear is left. */
function earClip(cycle: readonly number[], V: readonly P2[]): number[] | null {
  const poly = [...cycle];
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = V[poly[i]];
    const [x1, y1] = V[poly[(i + 1) % poly.length]];
    area += x0 * y1 - x1 * y0;
  }
  const sign = area > 0 ? 1 : -1;
  const out: number[] = [];
  while (poly.length > 3) {
    let cut = -1;
    for (let i = 0; i < poly.length && cut < 0; i++) {
      const [p, q, r] = [poly[(i + poly.length - 1) % poly.length], poly[i], poly[(i + 1) % poly.length]];
      if (sign * orient(V[p], V[q], V[r]) <= 1e-12) continue;
      let clear = true;
      for (const o of poly) {
        if (o === p || o === q || o === r) continue;
        const s1 = sign * orient(V[p], V[q], V[o]);
        const s2 = sign * orient(V[q], V[r], V[o]);
        const s3 = sign * orient(V[r], V[p], V[o]);
        if (s1 >= -1e-12 && s2 >= -1e-12 && s3 >= -1e-12) {
          clear = false;
          break;
        }
      }
      if (clear) cut = i;
    }
    if (cut < 0) return null;
    const [p, q, r] = [poly[(cut + poly.length - 1) % poly.length], poly[cut], poly[(cut + 1) % poly.length]];
    out.push(p, q, r);
    poly.splice(cut, 1);
  }
  if (Math.abs(orient(V[poly[0]], V[poly[1]], V[poly[2]])) <= 1e-12) return null;
  out.push(poly[0], poly[1], poly[2]);
  return out;
}

/** Lawson's flips to the constrained Delaunay triangulation: an edge in `locked` is never flipped. Triangles come back with orient > 0. */
export function delaunay(tri: number[], V: readonly P2[], locked: ReadonlySet<string>): number[] {
  const T: Array<[number, number, number]> = [];
  for (let t = 0; t < tri.length; t += 3) {
    const [a, b, c] = [tri[t], tri[t + 1], tri[t + 2]];
    T.push(orient(V[a], V[b], V[c]) > 0 ? [a, b, c] : [a, c, b]);
  }
  const key = (a: number, b: number): string => `${a},${b}`;
  const owner = new Map<string, number>();
  const own = (t: number): void => {
    const [a, b, c] = T[t];
    owner.set(key(a, b), t);
    owner.set(key(b, c), t);
    owner.set(key(c, a), t);
  };
  T.forEach((_, t) => own(t));
  for (let pass = 0; pass < 100000; pass++) {
    let flipped = false;
    for (let t = 0; t < T.length && !flipped; t++) {
      for (let e = 0; e < 3 && !flipped; e++) {
        const a = T[t][e];
        const b = T[t][(e + 1) % 3];
        const c = T[t][(e + 2) % 3];
        if (locked.has(key(a, b)) || locked.has(key(b, a))) continue;
        const u = owner.get(key(b, a));
        if (u === undefined) continue;
        const d = T[u].find((x) => x !== a && x !== b) as number;
        if (inCircle(V[a], V[b], V[c], V[d]) <= 1e-9) continue;
        if (orient(V[a], V[d], V[c]) <= 1e-12 || orient(V[d], V[b], V[c]) <= 1e-12) continue;
        for (const [x, y] of [[a, b], [b, c], [c, a]] as const) owner.delete(key(x, y));
        for (const [x, y] of [[b, a]] as const) owner.delete(key(x, y));
        const [ua, ub, uc] = T[u];
        owner.delete(key(ua, ub));
        owner.delete(key(ub, uc));
        owner.delete(key(uc, ua));
        T[t] = [a, d, c];
        T[u] = [d, b, c];
        own(t);
        own(u);
        flipped = true;
      }
    }
    if (!flipped) return T.flat();
  }
  throw new Error('delaunay: no fixed point within the flip bound');
}

/** A point onto the 1/256 px grid every contour coordinate sits on (`GRID`, `src/contour.ts`), so the topology checks are exact. */
export function snap(p: P2): P2 {
  return [Math.round(p[0] * GRID) / GRID, Math.round(p[1] * GRID) / GRID];
}

export interface Row { name: string; ends: [P2, P2]; point: P2 }
export interface RowMesh {
  vertices: P2[];
  triangles: number[];
  hull: number;
  rows: Array<{ name: string; vertices: number }>;
  dropped: string[];
}

/**
 * The rows of one mesh, in part-image px: for each bound segment from origin a
 * to end b, a row at a and at a + m/(k+1)·(b − a), m = 1..k, across the
 * segment's direction (at a chain joint, across the bisector of the two links,
 * as the ribs rule); a row whose point is not inside the outline, or whose line
 * meets the outline on one side only, or that meets an earlier row, is dropped
 * and named.
 */
function placeRows(outline: readonly P2[], segs: ReadonlyArray<{ bone: string; a: P2; b: P2; chainJoint: P2 | null }>, k: number): { rows: Row[]; dropped: string[] } {
  const rows: Row[] = [];
  const dropped: string[] = [];
  for (const s of segs) {
    const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
    const dir: P2 = [(s.b[0] - s.a[0]) / len, (s.b[1] - s.a[1]) / len];
    for (let m = 0; m <= k; m++) {
      const name = `${s.bone} station ${m}`;
      const t = m / (k + 1);
      const q: P2 = [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t];
      let d = dir;
      if (m === 0 && s.chainJoint !== null) {
        const pl = Math.hypot(s.a[0] - s.chainJoint[0], s.a[1] - s.chainJoint[1]);
        d = [dir[0] + (s.a[0] - s.chainJoint[0]) / pl, dir[1] + (s.a[1] - s.chainJoint[1]) / pl];
      }
      const dl = Math.hypot(d[0], d[1]);
      const n: P2 = [-d[1] / dl, d[0] / dl];
      if (!insidePolygon(q, outline)) {
        dropped.push(`${name}: its point (${pyRound(q[0], 2)}, ${pyRound(q[1], 2)}) is outside the outline`);
        continue;
      }
      let lo: P2 | null = null;
      let hi: P2 | null = null;
      let loS = -Infinity;
      let hiS = Infinity;
      for (let i = 0; i < outline.length; i++) {
        const [ax, ay] = outline[i];
        const [bx, by] = outline[(i + 1) % outline.length];
        const ex = bx - ax;
        const ey = by - ay;
        const den = n[0] * ey - n[1] * ex;
        if (den === 0) continue;
        const wx = ax - q[0];
        const wy = ay - q[1];
        const sv = (wx * ey - wy * ex) / den;
        const u = (wx * n[1] - wy * n[0]) / den;
        if (u < 0 || u > 1 || sv === 0) continue;
        if (sv > 0 && sv < hiS) [hiS, hi] = [sv, [q[0] + sv * n[0], q[1] + sv * n[1]]];
        if (sv < 0 && sv > loS) [loS, lo] = [sv, [q[0] + sv * n[0], q[1] + sv * n[1]]];
      }
      if (lo === null || hi === null) {
        dropped.push(`${name}: its line meets the outline on one side only`);
        continue;
      }
      const ends: [P2, P2] = [lo, hi];
      const hit = rows.find((r) => segmentsMeet(r.ends[0], r.ends[1], ends[0], ends[1]));
      if (hit !== undefined) {
        dropped.push(`${name}: meets ${hit.name}`);
        continue;
      }
      rows.push({ name, ends, point: q });
    }
  }
  return { rows, dropped };
}

/**
 * Arm 2's mesh for one part: arm 0's lattice outline, the rows' ends put on it,
 * each row's own point and its halves cut at `spacing` as interior vertices,
 * every new vertex on the contour mode's 1/256 px grid (an end moves off its
 * edge by at most 1/512 px, as a rib's does), the polygon split along every row
 * and each piece ear-clipped, then flipped to
 * the constrained Delaunay triangulation with every outline and row edge
 * locked. Vertices are part-image px; triangles are wound as the lattice's
 * (clockwise on screen, then {@link counterClockwiseInSpineWorld}).
 */
export function rowMesh(outline0: readonly P2[], segs: ReadonlyArray<{ bone: string; a: P2; b: P2; chainJoint: P2 | null }>, k: number, spacing: number): RowMesh {
  const { rows, dropped } = placeRows(outline0, segs, k);
  const n = outline0.length;
  // the ends onto the outline, edge by edge, in order along each edge
  const onEdge: Array<Array<{ u: number; p: P2; row: number; side: 0 | 1 }>> = Array.from({ length: n }, () => []);
  rows.forEach((r, ri) => {
    r.ends.forEach((p, side) => {
      let best = -1;
      let bestD = Infinity;
      let bestU = 0;
      for (let i = 0; i < n; i++) {
        const a = outline0[i];
        const b = outline0[(i + 1) % n];
        const ex = b[0] - a[0];
        const ey = b[1] - a[1];
        const l2 = ex * ex + ey * ey;
        const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2));
        const dd = Math.hypot(a[0] + u * ex - p[0], a[1] + u * ey - p[1]);
        if (dd < bestD) [best, bestD, bestU] = [i, dd, u];
      }
      onEdge[best].push({ u: bestU, p, row: ri, side: side as 0 | 1 });
    });
  });
  const V: P2[] = [];
  const endAt = rows.map(() => [-1, -1]);
  const startOf: number[] = [];
  const toNext: Array<{ row: number; side: 0 | 1; edge: number }> = [];
  for (let i = 0; i < n; i++) {
    startOf.push(V.length);
    V.push([outline0[i][0], outline0[i][1]]);
    for (const e of onEdge[i].sort((p, q) => p.u - q.u || p.row - q.row || p.side - q.side)) {
      if (e.u <= 1e-9) endAt[e.row][e.side] = startOf[i];
      else if (e.u >= 1 - 1e-9) toNext.push({ row: e.row, side: e.side, edge: (i + 1) % n });
      else {
        endAt[e.row][e.side] = V.length;
        V.push(snap(e.p));
      }
    }
  }
  for (const t of toNext) endAt[t.row][t.side] = startOf[t.edge];
  const H = V.length;
  const rowVerts: number[][] = [];
  rows.forEach((r, ri) => {
    const line = [endAt[ri][0]];
    const half = (a: P2, b: P2, last: boolean): void => {
      const parts = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / spacing));
      for (let j = 1; j < parts; j++) {
        line.push(V.length);
        V.push(snap([a[0] + ((b[0] - a[0]) * j) / parts, a[1] + ((b[1] - a[1]) * j) / parts]));
      }
      if (!last) {
        line.push(V.length);
        V.push(snap(b));
      }
    };
    half(r.ends[0], r.point, false);
    half(r.point, r.ends[1], true);
    line.push(endAt[ri][1]);
    rowVerts.push(line);
  });
  // split the outline polygon along every row
  let polys: number[][] = [Array.from({ length: H }, (_, i) => i)];
  for (const line of rowVerts) {
    const [u, v] = [line[0], line[line.length - 1]];
    const pi = polys.findIndex((p) => p.includes(u) && p.includes(v));
    if (pi < 0) throw new Error(`rowMesh: no piece holds both ends of a row (${u}, ${v})`);
    const p = polys[pi];
    const iu = p.indexOf(u);
    const iv = p.indexOf(v);
    const walk = (from: number, to: number): number[] => {
      const out: number[] = [];
      for (let i = from; ; i = (i + 1) % p.length) {
        out.push(p[i]);
        if (i === to) break;
      }
      return out;
    };
    const inner = line.slice(1, -1);
    const a = [...walk(iu, iv), ...[...inner].reverse()];
    const b = [...walk(iv, iu), ...inner];
    polys = [...polys.slice(0, pi), a, b, ...polys.slice(pi + 1)];
  }
  const tri: number[] = [];
  for (const p of polys) {
    const t = earClip(p, V);
    if (t === null) throw new Error(`rowMesh: a piece of ${p.length} vertices has no ear`);
    tri.push(...t);
  }
  const locked = new Set<string>();
  for (let i = 0; i < H; i++) locked.add(`${i},${(i + 1) % H}`);
  for (const line of rowVerts) for (let j = 0; j + 1 < line.length; j++) locked.add(`${line[j]},${line[j + 1]}`);
  const cdt = delaunay(tri, V, locked);
  return { vertices: V, triangles: counterClockwiseInSpineWorld(cdt), hull: H, rows: rows.map((r, i) => ({ name: r.name, vertices: rowVerts[i].length })), dropped };
}

/** A 2D affine map fitted by least squares: p -> (a·x + b·y + c, d·x + e·y + f). */
export function fitAffine(from: readonly P2[], to: readonly P2[]): (p: P2) => P2 {
  const solve3 = (rhs: (i: number) => number): [number, number, number] => {
    let [sxx, sxy, sx, syy, sy, s1, bx, by, b1] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    from.forEach(([x, y], i) => {
      const r = rhs(i);
      sxx += x * x;
      sxy += x * y;
      sx += x;
      syy += y * y;
      sy += y;
      s1 += 1;
      bx += x * r;
      by += y * r;
      b1 += r;
    });
    const M = [
      [sxx, sxy, sx, bx],
      [sxy, syy, sy, by],
      [sx, sy, s1, b1],
    ];
    for (let c = 0; c < 3; c++) {
      let p = c;
      for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < 3; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let j = c; j < 4; j++) M[r][j] -= f * M[c][j];
      }
    }
    return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
  };
  const [a, b, c] = solve3((i) => to[i][0]);
  const [d, e, f] = solve3((i) => to[i][1]);
  return ([x, y]) => [a * x + b * y + c, d * x + e * y + f];
}

export interface WeightEntry { bone: string; x: number; y: number; weight: number }

/** The rig stage's distance-rule weights at a part-image point, bound in each bone's setup frame. */
export function weightsAt(p: P2, offset: P2, segs: readonly Segment[], r: number, toWorld: (q: P2) => P2, bones: ReadonlyMap<string, BoneMatrix>, exponent?: number, limits: InfluenceLimits = DEFAULT_LIMITS): WeightEntry[] {
  const [wx, wy] = toWorld(p);
  const ent = influences([p[0] + offset[0], p[1] + offset[1]], segs, r, limits, exponent).map(({ bone, weight }) => {
    const m = bones.get(bone);
    if (m === undefined) throw new Error(`weightsAt: bone "${bone}" is not in the setup geometry`);
    const det = m.a * m.d - m.b * m.c;
    const dx = wx - m.x;
    const dy = wy - m.y;
    const lx = (m.d * dx - m.b * dy) / det;
    const ly = (-m.c * dx + m.a * dy) / det;
    const z = (v: number): number => (pyRound(v, OFFSET_PLACES) === 0 ? 0 : pyRound(v, OFFSET_PLACES));
    return { bone, x: z(lx), y: z(ly), weight: pyRound(weight, 5) };
  });
  let others = 0;
  for (let i = 0; i < ent.length - 1; i++) others += ent[i].weight;
  ent[ent.length - 1].weight = pyRound(1 - others, 5);
  return ent;
}

export interface ArmTwoPart { part: string; vertices: number; triangles: number; hull: number; rows: Array<{ name: string; vertices: number }>; dropped: string[]; weightControl: number }

/**
 * Arm 2's rig: arm 0's rig directory copied, each named mesh's attachment
 * replaced by {@link rowMesh}'s. Two controls run first, on arm 0's own mesh:
 * the lattice recomputed here from the part's image must be the one arm 0 wrote
 * (its UVs, to their 6 places), and the weights recomputed here at arm 0's
 * vertices must be arm 0's (largest difference, reported); either failing is
 * an exit 1, not a row.
 */
export function armTwoRig(arm0: string, out: string, config: Obj, parts: readonly PartBox[], geom: Geometry, names: readonly string[], k: number, spacing: number): ArmTwoPart[] {
  rmSync(out, { recursive: true, force: true });
  cpSync(join(arm0, 'rig'), out, { recursive: true });
  const rigPath = join(out, 'rig.json');
  const rig = obj(readJson(rigPath), rigPath);
  const skin = obj(obj(rig.skins, 'skins').default, 'skins.default');
  const rows: ArmTwoPart[] = [];
  for (const part of names) {
    const att = obj(obj(skin[part], `skin ${part}`)[part], `attachment ${part}`);
    const box = parts.find((p) => p.name === part);
    if (box === undefined) throw new Error(`armTwoRig: no part "${part}" in parts.json`);
    const mesh = obj(obj(config.meshes, 'meshes')[part], `meshes.${part}`);
    const grid = num(mesh.grid, `meshes.${part}.grid (arm 2 takes lattice parts only)`);
    const r = num(mesh.r, `meshes.${part}.r`);
    const img = readPng(join(arm0, 'rig', 'images', str(att.image, 'image')));
    const lm = latticeMesh(part, alphaAbove(img, ART_ALPHA), grid);
    if ('code' in lm) throw new Error(`armTwoRig: ${lm.code} ${lm.detail}`);
    const w = num(att.width, 'width');
    const h = num(att.height, 'height');
    const uvs = nums(att.uvs, 'uvs');
    let uvOff = 0;
    lm.vertices.forEach(([x, y], i) => (uvOff = Math.max(uvOff, Math.abs(pyRound(x / w, 6) - uvs[2 * i]), Math.abs(pyRound(y / h, 6) - uvs[2 * i + 1]))));
    if (uvs.length !== lm.vertices.length * 2 || uvOff !== 0) throw new Error(`armTwoRig: control — the lattice of "${part}" recomputed here is not arm 0's (${uvs.length / 2} vs ${lm.vertices.length} vertices, uv off by ${uvOff})`);
    const offset: P2 = [box.x - PAD, box.y - PAD];
    const setup = geom.setup.get(part) as number[];
    const toWorld = fitAffine(
      lm.vertices.map((v) => [v[0], v[1]] as P2),
      lm.vertices.map((_, i) => [setup[2 * i], setup[2 * i + 1]] as P2),
    );
    const segs = resolveSegments(config, part);
    const wsegs: Segment[] = segs.map((s) => ({ bone: s.bone, a: s.a, b: s.b }));
    // control: arm 0's own weights, recomputed
    const w0 = arr(att.weights, 'weights');
    let weightControl = 0;
    lm.vertices.forEach((v, i) => {
      const mine = weightsAt([v[0], v[1]], offset, wsegs, r, toWorld, geom.setupBones);
      const theirs = arr(w0[i], 'weights[i]').map((e) => obj(e, 'entry'));
      if (mine.length !== theirs.length) throw new Error(`armTwoRig: control — vertex ${i} of "${part}" has ${mine.length} influences here, ${theirs.length} in arm 0`);
      mine.forEach((m, j) => {
        if (m.bone !== str(theirs[j].bone, 'bone')) throw new Error(`armTwoRig: control — vertex ${i} of "${part}" names ${m.bone} here, ${str(theirs[j].bone, 'bone')} in arm 0`);
        weightControl = Math.max(weightControl, Math.abs(m.x - num(theirs[j].x, 'x')), Math.abs(m.y - num(theirs[j].y, 'y')), Math.abs(m.weight - num(theirs[j].weight, 'weight')));
      });
    });
    if (weightControl > 1e-3) throw new Error(`armTwoRig: control — the weights recomputed at arm 0's vertices of "${part}" differ from arm 0's by ${weightControl}`);
    const outline = lm.vertices.slice(0, lm.hull).map((v) => [v[0], v[1]] as P2);
    const local = segs.map((s) => ({ bone: s.bone, a: [s.a[0] - offset[0], s.a[1] - offset[1]] as P2, b: [s.b[0] - offset[0], s.b[1] - offset[1]] as P2, chainJoint: s.chainJoint === null ? null : ([s.chainJoint[0] - offset[0], s.chainJoint[1] - offset[1]] as P2) }));
    const m = rowMesh(outline, local, k, spacing);
    const problems = contourTopologyProblems(part, m.vertices, m.triangles, m.hull);
    if (problems.length > 0) throw new Error(`armTwoRig: the row mesh of "${part}" fails topology: ${problems.map((p) => `${p.code} ${p.detail}`).join('; ')}`);
    skin[part] = {
      [part]: {
        type: 'mesh',
        image: str(att.image, 'image'),
        width: w,
        height: h,
        uvs: m.vertices.flatMap(([x, y]) => [pyRound(x / w, 6), pyRound(y / h, 6)]),
        triangles: m.triangles,
        hull: m.hull,
        weights: m.vertices.map((v) => weightsAt(v, offset, wsegs, r, toWorld, geom.setupBones).map((e) => ({ bone: e.bone, x: e.x, y: e.y, weight: e.weight }))),
      },
    };
    rows.push({ part, vertices: m.vertices.length, triangles: m.triangles.length / 3, hull: m.hull, rows: m.rows, dropped: m.dropped, weightControl });
  }
  writeFileSync(rigPath, rigJsonText(rig));
  return rows;
}

/** One vertex's position after skinning by its weights at one frame. */
export function skin(ws: readonly WeightEntry[], bones: ReadonlyMap<string, BoneMatrix>): P2 {
  let x = 0;
  let y = 0;
  for (const e of ws) {
    const m = bones.get(e.bone) as BoneMatrix;
    x += e.weight * (m.a * e.x + m.b * e.y + m.x);
    y += e.weight * (m.c * e.x + m.d * e.y + m.y);
  }
  return [x, y];
}
