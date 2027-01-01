import { ekey, OpRefused } from './remeshdelta-common.ts';
import type { ReplayMesh } from './remeshdelta-mesh.ts';
import type { ReplayVertices } from './remeshdelta-vertices.ts';

export function constrainEdge(mesh: ReplayMesh, vertices: ReplayVertices, a: number, b: number): void {
  const { live, X, Y, mustLive } = vertices;
  const { isEdge, isHullEdge, tris, orient, owner, dkey, constrained, third, setTri, legalize, edgesOf } = mesh;
  mustLive(a, 'vertex');
  mustLive(b, 'vertex');
  const key = ekey(a, b);
  if (constrained.has(key)) throw new OpRefused('REMESH_DELTA_OP', '', `duplicates constraint edge ${a}-${b}`);
  if (isHullEdge(a, b)) throw new OpRefused('REMESH_DELTA_OP', '', `constrains hull edge ${a}-${b}, which no flip ever removes`);
  if (!isEdge(a, b)) {
    const on = live.findIndex((l, k) => l && k !== a && k !== b && orient(a, b, k) === 0 && (X[k] - X[a]) * (X[b] - X[k]) + (Y[k] - Y[a]) * (Y[b] - Y[k]) > 0);
    if (on >= 0) throw new OpRefused('REMESH_DELTA_OP', '', `constrains ${a}-${b}, whose segment runs through vertex ${on}; constrain ${a}-${on} and ${on}-${b}`);
    const changed = new Set<number>();
    let guard = 0;
    for (;;) {
      if (isEdge(a, b)) break;
      if (++guard > 4 * tris.length + 16) throw new OpRefused('REMESH_DELTA_OP', '', `constrains ${a}-${b}, which edge flips could not recover`);
      let crossing: { t: number; u: number; p: number; q: number } | null = null;
      let flipped = false;
      for (let t = 0; t < tris.length && !flipped; t++) {
        const r = tris[t];
        if (r === null) continue;
        for (let k = 0; k < 3 && !flipped; k++) {
          const p = r[k];
          const q = r[(k + 1) % 3];
          if (p === a || p === b || q === a || q === b) continue;
          if (!(Math.sign(orient(a, b, p)) * Math.sign(orient(a, b, q)) < 0 && Math.sign(orient(p, q, a)) * Math.sign(orient(p, q, b)) < 0)) continue;
          const u = owner.get(dkey(q, p));
          if (u === undefined) throw new OpRefused('REMESH_DELTA_OP', '', `constrains ${a}-${b}, whose segment crosses hull edge ${p}-${q}: it would leave the mesh`);
          if (constrained.has(ekey(p, q))) throw new OpRefused('REMESH_DELTA_OP', '', `constrains ${a}-${b}, whose segment crosses constraint edge ${p}-${q}`);
          crossing ??= { t, u, p, q };
          const c = third(t, p, q);
          const d = third(u, q, p);
          if (!(orient(p, d, c) > 0 && orient(q, c, d) > 0)) continue;
          setTri(t, p, d, c);
          setTri(u, q, c, d);
          changed.add(t).add(u);
          flipped = true;
        }
      }
      if (!flipped) throw new OpRefused('REMESH_DELTA_OP', '', crossing === null ? `constrains ${a}-${b}, whose segment crosses no edge and is no edge: it runs outside the mesh` : `constrains ${a}-${b}: no edge it crosses can be flipped`);
    }
    constrained.add(key);
    legalize(edgesOf([...changed]));
  } else constrained.add(key);
}

export function releaseEdge(mesh: ReplayMesh, vertices: ReplayVertices, a: number, b: number): void {
  const { mustLive } = vertices;
  const { isHullEdge, constrained, legalize } = mesh;
  mustLive(a, 'vertex');
  mustLive(b, 'vertex');
  if (isHullEdge(a, b)) throw new OpRefused('REMESH_DELTA_OP', '', `unedges hull edge ${a}-${b}; the hull is the mesh's outline and is never removed`);
  if (!constrained.has(ekey(a, b))) throw new OpRefused('REMESH_DELTA_OP', '', `unedges ${a}-${b}: unedge names an edge this delta did not constrain; the producer owns the triangulation`);
  constrained.delete(ekey(a, b));
  legalize([[a, b]]);
}
