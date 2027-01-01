import { GRID, inCircle } from './contour-sampling.ts';
import { delaunayViolations } from './contour-triangulation.ts';
import { ekey, OpRefused } from './remeshdelta-common.ts';
import type { Vec } from './remeshdelta-document-fields.ts';

type Triangle = [number, number, number];

export function createReplayMesh(triangles: readonly number[], hullLength: number, X: number[], Y: number[], object: string) {
  if (!Array.isArray(triangles) || triangles.length % 3 !== 0) {
    throw new OpRefused('REMESH_DELTA_TOPOLOGY', `${object} triangles`, 'requires an array of triangle indices in groups of three');
  }
  if (!Number.isInteger(hullLength) || hullLength < 3 || hullLength > X.length) {
    throw new OpRefused('REMESH_DELTA_TOPOLOGY', `${object} hull`, `is ${hullLength}; a whole number in 3..${X.length} is required`);
  }

  // Triangles in the replay's winding: orient > 0 in y-down grid units. The input's winding is measured and kept.
  const orient = (a: number, b: number, c: number): number => (X[b] - X[a]) * (Y[c] - Y[a]) - (Y[b] - Y[a]) * (X[c] - X[a]);
  let sign = 0;
  for (let t = 0; t < triangles.length; t += 3) {
    for (let k = t; k < t + 3; k++) {
      const id = triangles[k];
      if (!Object.hasOwn(triangles, k) || !Number.isSafeInteger(id) || id < 0 || id >= X.length) {
        throw new OpRefused('REMESH_DELTA_TOPOLOGY', `${object} triangle ${t / 3}`,
          `names vertex ${id} at index ${k}; a whole number in 0..${X.length - 1} is required`);
      }
    }
    const s = Math.sign(orient(triangles[t], triangles[t + 1], triangles[t + 2]));
    if (s === 0 || (sign !== 0 && s !== sign)) {
      throw new OpRefused('REMESH_DELTA_TOPOLOGY', `${object} triangle ${t / 3}`, s === 0 ? 'has zero area in the input; the replay needs every input triangle wound one way' : 'is wound against the triangles before it in the input; the replay needs every input triangle wound one way');
    }
    sign = s;
  }
  const tris: Array<Triangle | null> = [];
  const owner = new Map<string, number>();
  const dkey = (a: number, b: number): string => `${a},${b}`;
  const link = (t: number): void => {
    const r = tris[t] as Triangle;
    owner.set(dkey(r[0], r[1]), t);
    owner.set(dkey(r[1], r[2]), t);
    owner.set(dkey(r[2], r[0]), t);
  };
  const unlink = (t: number): void => {
    const r = tris[t];
    if (r === null || r === undefined) return;
    // a key the triangle no longer owns (a flip's partner took it first) is left to its owner.
    for (const k of [dkey(r[0], r[1]), dkey(r[1], r[2]), dkey(r[2], r[0])]) if (owner.get(k) === t) owner.delete(k);
  };
  const setTri = (t: number, a: number, b: number, c: number): void => {
    unlink(t);
    tris[t] = [a, b, c];
    link(t);
  };
  for (let t = 0; t < triangles.length; t += 3) {
    const a = triangles[t];
    const [b, c] = sign > 0 ? [triangles[t + 1], triangles[t + 2]] : [triangles[t + 2], triangles[t + 1]];
    for (const [from, to] of [[a, b], [b, c], [c, a]]) {
      const first = owner.get(dkey(from, to));
      if (first !== undefined) {
        throw new OpRefused('REMESH_DELTA_TOPOLOGY', `${object} triangle ${t / 3}`,
          `uses directed edge ${from}-${to}, already owned by triangle ${first}; at most one triangle may own each side`);
      }
    }
    setTri(t / 3, a, b, c);
  }
  const freeSlots: number[] = [];
  const newTri = (a: number, b: number, c: number): number => {
    const t = freeSlots.length > 0 ? (freeSlots.shift() as number) : tris.length;
    setTri(t, a, b, c);
    return t;
  };
  const dropTri = (t: number): void => {
    unlink(t);
    tris[t] = null;
    freeSlots.push(t);
    freeSlots.sort((p, q) => p - q);
  };
  const third = (t: number, a: number, b: number): number => {
    const r = tris[t] as Triangle;
    return r.find((x) => x !== a && x !== b) as number;
  };
  const hull: number[] = Array.from({ length: hullLength }, (_, i) => i);
  const constrained = new Set<string>();
  const isEdge = (a: number, b: number): boolean => owner.has(dkey(a, b)) || owner.has(dkey(b, a));
  const isHullEdge = (a: number, b: number): boolean => isEdge(a, b) && (!owner.has(dkey(a, b)) || !owner.has(dkey(b, a)));
  const starOf = (v: number): number[] => tris.flatMap((r, t) => (r !== null && r.includes(v) ? [t] : []));
  const violations = (): number => {
    const n = (r: readonly number[]): Vec[] => r.map((id) => [X[id] / GRID, Y[id] / GRID] as Vec);
    const ids = X.map((_, i) => i);
    const flat = tris.flatMap((r) => (r === null ? [] : r));
    return delaunayViolations(n(ids), flat, [...constrained].map((k) => k.split(':').map(Number) as [number, number]));
  };

  /** Lawson flips from the queued edges: an interior, unconstrained edge whose far vertex lies inside the circle is flipped. */
  const legalize = (queue: Array<[number, number]>): void => {
    let guard = 0;
    while (queue.length > 0) {
      if (++guard > 1_000_000) throw new OpRefused('REMESH_DELTA_OP', '', 'edge flips did not settle');
      const [a, b] = queue.pop() as [number, number];
      if (constrained.has(ekey(a, b))) continue;
      const t = owner.get(dkey(a, b));
      const u = owner.get(dkey(b, a));
      if (t === undefined || u === undefined) continue;
      const c = third(t, a, b);
      const d = third(u, b, a);
      if (inCircle(X[a], Y[a], X[b], Y[b], X[c], Y[c], X[d], Y[d]) <= 0n) continue;
      if (!(orient(a, d, c) > 0 && orient(b, c, d) > 0)) continue;
      setTri(t, a, d, c);
      setTri(u, b, c, d);
      queue.push([a, d], [d, b], [b, c], [c, a]);
    }
  };
  const edgesOf = (ts: readonly number[]): Array<[number, number]> =>
    ts.flatMap((t) => {
      const r = tris[t];
      return r === null || r === undefined ? [] : ([[r[0], r[1]], [r[1], r[2]], [r[2], r[0]]] as Array<[number, number]>);
    });

  return { tris, owner, dkey, setTri, newTri, dropTri, third, hull, constrained, isEdge, isHullEdge,
    starOf, violations, legalize, edgesOf, orient, sign };
}

export type ReplayMesh = ReturnType<typeof createReplayMesh>;
