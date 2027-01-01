import { OpRefused } from './remeshdelta-common.ts';
import type { ReplayMesh } from './remeshdelta-mesh.ts';
import type { ReplayVertices } from './remeshdelta-vertices.ts';

export function removeVertex(mesh: ReplayMesh, vertices: ReplayVertices, v: number): void {
  const { constrained, hull, starOf, tris, orient, dropTri, newTri, legalize, edgesOf } = mesh;
  const { live, moved, removed, mustLive } = vertices;
  mustLive(v, 'vertex');
  const held = [...constrained].find((k) => k.split(':').map(Number).includes(v));
  if (held !== undefined) throw new OpRefused('REMESH_DELTA_OP', '', `removes vertex ${v}, an end of constraint edge ${held.replace(':', '-')}; unedge it first`);
  const remaining = live.filter(Boolean).length - 1;
  const onHull = hull.includes(v);
  if (remaining < 3 || (onHull && hull.length - 1 < 3)) throw new OpRefused('REMESH_DELTA_OP', '', `removes vertex ${v}, which would leave ${onHull && hull.length - 1 < 3 ? `a hull of ${hull.length - 1}` : `${remaining} vertices`}; at least 3 are required`);
  const star = starOf(v);
  if (star.length === 0) throw new OpRefused('REMESH_DELTA_OP', '', `removes vertex ${v}, which belongs to no triangle`);
  const next = new Map<number, number>();
  for (const t of star) {
    const r = tris[t] as [number, number, number];
    const k = r.indexOf(v);
    next.set(r[(k + 1) % 3], r[(k + 2) % 3]);
  }
  const ys = new Set(next.values());
  const starts = [...next.keys()].filter((x) => !ys.has(x));
  const start = onHull ? starts[0] : (tris[star[0]] as number[])[((tris[star[0]] as number[]).indexOf(v) + 1) % 3];
  if (start === undefined || (onHull && starts.length !== 1) || (!onHull && starts.length !== 0)) throw new OpRefused('REMESH_DELTA_OP', '', `removes vertex ${v}, whose ring is not one ${onHull ? 'open' : 'closed'} fan`);
  const ring: number[] = [start];
  for (let cur = start; next.has(cur); ) {
    cur = next.get(cur) as number;
    if (cur === start) break;
    ring.push(cur);
    if (ring.length > star.length + 1) throw new OpRefused('REMESH_DELTA_OP', '', `removes vertex ${v}, whose ring does not close`);
  }
  if (onHull) {
    const n = hull.length;
    const k = hull.indexOf(v);
    if (ring[0] !== hull[(k + 1) % n] || ring[ring.length - 1] !== hull[(k - 1 + n) % n]) throw new OpRefused('REMESH_DELTA_OP', '', `removes hull vertex ${v}, whose fan does not run from one hull neighbour to the other`);
  }
  // ear clipping, exact: the polygon is wound > 0; the first ear in ring order is cut each time.
  const poly = [...ring];
  const made: Array<[number, number, number]> = [];
  while (poly.length > 3) {
    let cut = -1;
    for (let j = 0; j < poly.length && cut < 0; j++) {
      const p = poly[(j - 1 + poly.length) % poly.length];
      const c = poly[j];
      const q = poly[(j + 1) % poly.length];
      if (orient(p, c, q) <= 0) continue;
      const blocked = poly.some((r) => r !== p && r !== c && r !== q && orient(p, c, r) >= 0 && orient(c, q, r) >= 0 && orient(q, p, r) >= 0);
      if (!blocked) cut = j;
    }
    if (cut < 0) throw new OpRefused('REMESH_DELTA_OP', '', `removes vertex ${v}, whose ring (${poly.join(', ')}) has no ear to clip: it cannot be triangulated without the vertex`);
    made.push([poly[(cut - 1 + poly.length) % poly.length], poly[cut], poly[(cut + 1) % poly.length]]);
    poly.splice(cut, 1);
  }
  if (poly.length === 3) {
    if (orient(poly[0], poly[1], poly[2]) <= 0) throw new OpRefused('REMESH_DELTA_OP', '', `removes vertex ${v}, whose ring closes on a flat triangle (${poly.join(', ')})`);
    made.push([poly[0], poly[1], poly[2]]);
  }
  for (const t of star) dropTri(t);
  live[v] = false;
  removed.add(v);
  moved.delete(v);
  if (onHull) hull.splice(hull.indexOf(v), 1);
  const ts = made.map(([a, b, c]) => newTri(a, b, c));
  legalize(edgesOf(ts));
}
