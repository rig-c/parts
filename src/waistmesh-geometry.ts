import { PartsError } from './errors.ts';
import { counterClockwiseInSpineWorld, type LatticeMesh } from './mesh.ts';

export type Q = readonly [bigint, bigint];
export type P = readonly [Q, Q];
export type Line = readonly [Q, Q, Q];
export function fail(code: string, object: string, detail: string): never { throw new PartsError([{ code, object, detail }]); }
const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b !== 0n) [a, b] = [b, a % b]; return a; };
export const q = (n: bigint, d = 1n): Q => { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d); return [n / g, d / g]; };
export const add = (a: Q, b: Q): Q => q(a[0] * b[1] + b[0] * a[1], a[1] * b[1]);
export const sub = (a: Q, b: Q): Q => q(a[0] * b[1] - b[0] * a[1], a[1] * b[1]);
export const mul = (a: Q, b: Q): Q => q(a[0] * b[0], a[1] * b[1]);
export const div = (a: Q, b: Q): Q => q(a[0] * b[1], a[1] * b[0]);
export const number = (a: Q): number => Number(a[0]) / Number(a[1]);
export const decimal = (v: number): Q => {
  if (!Number.isFinite(v)) fail('RIG_WAIST_GEOMETRY', 'waist arrangement', `coordinate ${v} is not finite`);
  const [m, e = '0'] = String(v).split('e'), places = (m.split('.')[1] ?? '').length - Number(e);
  const n = BigInt(m.replace('.', ''));
  return places >= 0 ? q(n, 10n ** BigInt(places)) : q(n * 10n ** BigInt(-places));
};
export const point = (x: number, y: number): P => [decimal(x), decimal(y)];
export const key = (p: P): string => p.map((v) => `${v[0]}/${v[1]}`).join(',');
export const cross = (a: P, b: P, c: P): Q => sub(mul(sub(b[0], a[0]), sub(c[1], a[1])), mul(sub(b[1], a[1]), sub(c[0], a[0])));
export const lineOf = (a: P, b: P): Line => [sub(a[1], b[1]), sub(b[0], a[0]), sub(mul(a[0], b[1]), mul(b[0], a[1]))];
export const at = (l: Line, p: P): Q => add(add(mul(l[0], p[0]), mul(l[1], p[1])), l[2]);
export const lineKey = (l: Line): string => { const first = l.find((x) => x[0] !== 0n); return first === undefined ? '' : l.map((x) => div(x, first).join('/')).join(','); };
export function clip(poly: readonly P[], line: Line, side: bigint): P[] {
  const out: P[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], da = at(line, a), db = at(line, b);
    if (da[0] * side >= 0n) out.push(a);
    if (da[0] * db[0] < 0n) {
      const t = div(da, sub(da, db));
      out.push([add(a[0], mul(t, sub(b[0], a[0]))), add(a[1], mul(t, sub(b[1], a[1])))]);
    }
  }
  return out.filter((p, i) => key(p) !== key(out[(i + out.length - 1) % out.length]));
}
export function split(polys: P[][], line: Line): P[][] {
  return polys.flatMap((poly) => {
    const sides = poly.map((p) => at(line, p)[0]);
    return sides.some((n) => n < 0n) && sides.some((n) => n > 0n) ? [clip(poly, line, 1n), clip(poly, line, -1n)] : [poly];
  });
}
/** Exact binary64 value, including the float32 values native UV arrays hold. */
export function binary(value: number): Q {
  if (!Number.isFinite(value)) fail('RIG_WAIST_STORED_UV', 'native waist UV', `non-finite value ${value}`);
  const v = new DataView(new ArrayBuffer(8)); v.setFloat64(0, value);
  const bits = v.getBigUint64(0), exponent = Number((bits >> 52n) & 2047n), fraction = bits & ((1n << 52n) - 1n);
  let n = exponent === 0 ? fraction : fraction | (1n << 52n);
  if ((bits >> 63n) !== 0n) n = -n;
  const e = (exponent === 0 ? -1022 : exponent - 1023) - 52;
  return e >= 0 ? q(n << BigInt(e)) : q(n, 1n << BigInt(-e));
}
export const twiceArea = (poly: readonly P[]): Q => {
  const a = poly.reduce((sum, p, i) => add(sum, sub(mul(p[0], poly[(i + 1) % poly.length][1]), mul(p[1], poly[(i + 1) % poly.length][0]))), q(0n));
  return a[0] < 0n ? q(-a[0], a[1]) : a;
};

export interface Correspondence { indices: number[]; barycentric: number[] }
export interface Arrangement { exact: P[]; vertices: Array<[number, number]>; triangles: number[]; hull: number }
export const exactVertices = new WeakMap<object, P[]>();
export function arrangement(polys: P[][]): Arrangement {
  const pts: P[] = [], ids = new Map<string, number>(), triangles: number[] = [];
  const id = (p: P): number => { const k = key(p), old = ids.get(k); if (old !== undefined) return old; const v = pts.length; pts.push(p); ids.set(k, v); return v; };
  for (let poly of polys) {
    if (poly.length < 3) continue;
    const area = poly.reduce((sum, p, i) => add(sum, sub(mul(p[0], poly[(i + 1) % poly.length][1]), mul(p[1], poly[(i + 1) % poly.length][0]))), q(0n));
    if (area[0] === 0n) continue;
    if (area[0] < 0n) poly = [...poly].reverse();
    const collinear = poly.some((p, i) => cross(poly[(i + poly.length - 1) % poly.length], p, poly[(i + 1) % poly.length])[0] === 0n);
    if (collinear) {
      const centre: P = [div(poly.reduce((s, p) => add(s, p[0]), q(0n)), q(BigInt(poly.length))), div(poly.reduce((s, p) => add(s, p[1]), q(0n)), q(BigInt(poly.length)))];
      for (let i = 0; i < poly.length; i++) triangles.push(id(centre), id(poly[i]), id(poly[(i + 1) % poly.length]));
    } else for (let i = 1; i + 1 < poly.length; i++) triangles.push(id(poly[0]), id(poly[i]), id(poly[i + 1]));
  }
  const edges = new Map<string, { a: number; b: number; n: number }>();
  for (let t = 0; t < triangles.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = triangles[t + k], b = triangles[t + (k + 1) % 3], ek = `${Math.min(a, b)},${Math.max(a, b)}`, old = edges.get(ek);
    if (old === undefined) edges.set(ek, { a, b, n: 1 }); else old.n++;
  }
  const adj = new Map<number, number[]>();
  for (const e of edges.values()) {
    if (e.n > 2) fail('RIG_WAIST_TOPOLOGY', 'waist arrangement', `edge ${e.a}/${e.b} belongs to ${e.n} triangles, expected one or two`);
    if (e.n === 1) { adj.set(e.a, [...(adj.get(e.a) ?? []), e.b]); adj.set(e.b, [...(adj.get(e.b) ?? []), e.a]); }
  }
  if (adj.size === 0 || [...adj.values()].some((v) => v.length !== 2)) fail('RIG_WAIST_TOPOLOGY', 'waist arrangement', 'boundary is not a closed non-pinched loop');
  const order: number[] = [], seen = new Set<number>();
  let cur = adj.keys().next().value as number;
  while (!seen.has(cur)) { seen.add(cur); order.push(cur); cur = (adj.get(cur) as number[]).find((n) => !seen.has(n)) ?? order[0]; }
  if (seen.size !== adj.size) fail('RIG_WAIST_TOPOLOGY', 'waist arrangement', `has more than one boundary loop (${seen.size}/${adj.size} boundary vertices reached)`);
  const hull = order.length;
  for (let i = 0; i < pts.length; i++) if (!seen.has(i)) order.push(i);
  const remap = new Map(order.map((v, i) => [v, i]));
  const exact = order.map((i) => pts[i]);
  const vertices = exact.map((p) => [number(p[0]), number(p[1])] as [number, number]);
  exactVertices.set(vertices, exact);
  return { exact, vertices, triangles: counterClockwiseInSpineWorld(triangles.map((i) => remap.get(i) as number)), hull };
}
export function checkTriangleIndices(triangles: readonly number[], count: number, code: string, object: string): void {
  if (triangles.length % 3 !== 0) fail(code, `${object} triangles`, `has ${triangles.length} indices; complete triples are required`);
  for (let i = 0; i < triangles.length; i++) {
    const index = Object.hasOwn(triangles, i) ? triangles[i] : undefined;
    if (index === undefined || !Number.isInteger(index) || index < 0 || index >= count) {
      fail(code, `${object} triangles[${i}]`, `found ${String(index)}; requires an own integer index in [0, ${count})`);
    }
  }
}

export function geometryPoints(vertices: readonly (readonly [number, number])[]): P[] {
  const exact = exactVertices.get(vertices);
  if (exact !== undefined) return exact;
  const points: P[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const vertex = Object.hasOwn(vertices, i) ? vertices[i] : undefined;
    if (vertex === undefined || !Object.hasOwn(vertex, 0) || !Object.hasOwn(vertex, 1)) {
      fail('RIG_WAIST_GEOMETRY', `waist arrangement vertices[${i}]`, 'requires an own point with two coordinates');
    }
    points.push(point(vertex[0], vertex[1]));
  }
  return points;
}

export function trianglePoints(vertices: readonly (readonly [number, number])[], triangles: readonly number[]): P[] {
  checkTriangleIndices(triangles, vertices.length, 'RIG_WAIST_TOPOLOGY', 'waist arrangement');
  return geometryPoints(vertices);
}

export function polygons(vertices: readonly (readonly [number, number])[], triangles: readonly number[]): P[][] {
  const pts = trianglePoints(vertices, triangles), out: P[][] = [];
  for (let t = 0; t < triangles.length; t += 3) out.push(triangles.slice(t, t + 3).map((i) => pts[i]));
  return out;
}
export function locate(p: P, pts: readonly P[], triangles: readonly number[]): Correspondence | null {
  for (let t = 0; t < triangles.length; t += 3) {
    const indices = triangles.slice(t, t + 3), [a, b, c] = indices.map((i) => pts[i]), area = cross(a, b, c);
    if (area[0] === 0n) fail('RIG_WAIST_TOPOLOGY', `waist arrangement triangle ${t / 3}`, `source indices [${indices.join(', ')}] enclose zero area and cannot define barycentric weights`);
    const bary = [div(cross(b, c, p), area), div(cross(c, a, p), area), div(cross(a, b, p), area)];
    if (bary.every((v) => v[0] >= 0n)) return { indices, barycentric: bary.map(number) };
  }
  return null;
}
/** Subdivide ORIGINAL triangles at the driver rows, retaining their diagonal/UV partition. */
export function refineWaistMesh(old: LatticeMesh, rows: readonly number[]): LatticeMesh {
  let polys = polygons(old.vertices, old.triangles);
  for (const y of [...new Set(rows)]) polys = split(polys, [q(0n), q(1n), mul(q(-1n), decimal(y))]);
  const a = arrangement(polys);
  return { ...old, vertices: a.vertices, triangles: a.triangles, hull: a.hull };
}
export function waistCorrespondence(vertices: readonly (readonly [number, number])[], old: LatticeMesh): Correspondence[] {
  const points = trianglePoints(old.vertices, old.triangles);
  return geometryPoints(vertices).map((p, i) => {
    const hit = locate(p, points, old.triangles);
    if (hit === null) fail('RIG_WAIST_CORRESPONDENCE', 'topwear subdivision', `point [${vertices[i].join(', ')}] is outside its original supplied triangle domain`);
    return hit;
  });
}
