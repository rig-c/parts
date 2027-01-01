import { MAX_SIDE, snap } from './contour-sampling.ts';
import { pyRound } from './round.ts';
import { onReplayGrid, OpRefused } from './remeshdelta-common.ts';
import type { MeshEditOp, Vec } from './remeshdelta-document-fields.ts';
import type { ReplayMesh } from './remeshdelta-mesh.ts';
import type { ReplayVertices } from './remeshdelta-vertices.ts';

export function placementOps(mesh: ReplayMesh, vertices: ReplayVertices, skipBind: boolean) {
  const { X, Y, PX, PY, w, h, ox, oy, uv, wt, moved, setPos, bind, tolerance, crop, inImage,
    mustLive, blend, addVertex } = vertices;
  const { owner, dkey, third, setTri, newTri, hull, legalize, edgesOf, isEdge, tris, orient, starOf } = mesh;
  const requireReplayGrid = (x: number, y: number): void => {
    if (!onReplayGrid(x, y)) throw new OpRefused('REMESH_DELTA_OP', '',
      `places a vertex at part (${x}, ${y}); replay predicates require snapped coordinates within ±${MAX_SIDE} px`);
  };

  /** The split of edge a–b at (x, y): its one or two triangles become two or four. */
  const splitEdge = (a: number, b: number, x: number, y: number): void => {
    const t = owner.get(dkey(a, b));
    const u = owner.get(dkey(b, a));
    const dx = PX[b] - PX[a];
    const dy = PY[b] - PY[a];
    const s = Math.min(1, Math.max(0, ((x - PX[a]) * dx + (y - PY[a]) * dy) / (dx * dx + dy * dy)));
    const sx = snap(x);
    const sy = snap(y);
    const sides: Array<[number, number, number]> = [];
    if (t !== undefined) sides.push([a, b, third(t, a, b)]);
    if (u !== undefined) sides.push([b, a, third(u, b, a)]);
    for (const [p, q, c] of sides) {
      // the new point must be strictly inside the triangles' union on each side: (p, new, c) and (new, q, c) wound > 0.
      const o1 = (sx - X[p]) * (Y[c] - Y[p]) - (sy - Y[p]) * (X[c] - X[p]);
      const o2 = (X[q] - sx) * (Y[c] - sy) - (Y[q] - sy) * (X[c] - sx);
      if (!(o1 > 0 && o2 > 0)) throw new OpRefused('REMESH_DELTA_OP', '', `puts the vertex at crop (${pyRound(x + ox, 4)}, ${pyRound(y + oy, 4)}), outside the triangles on edge ${a}-${b} (it would fold triangle ${p}, ${q}, ${c})`);
    }
    const id = addVertex(x, y, blend([[a, 1 - s], [b, s]]));
    const made: number[] = [];
    if (t !== undefined) {
      const c = third(t, a, b);
      setTri(t, a, id, c);
      made.push(t, newTri(id, b, c));
    }
    if (u !== undefined) {
      const d = third(u, b, a);
      setTri(u, b, id, d);
      made.push(u, newTri(id, a, d));
    }
    if (t === undefined || u === undefined) {
      const ia = hull.indexOf(a);
      const ib = hull.indexOf(b);
      const n = hull.length;
      if (ia < 0 || ib < 0 || ((ia + 1) % n !== ib && (ib + 1) % n !== ia)) throw new OpRefused('REMESH_DELTA_TOPOLOGY', '', `splits boundary edge ${a}-${b}, which is not consecutive on the hull loop`);
      const first = (ia + 1) % n === ib ? ia : ib;
      hull.splice(first + 1, 0, id);
    }
    legalize(edgesOf(made));
  };
  const move = (op: Extract<MeshEditOp, { op: 'move' }>): void => {
    mustLive(op.v, 'vertex');
    const [fx, fy] = crop(op.v);
    if (Math.abs(fx - op.from[0]) > tolerance || Math.abs(fy - op.from[1]) > tolerance) {
      throw new OpRefused('REMESH_DELTA_OP', '', `moves vertex ${op.v} from (${op.from[0]}, ${op.from[1]}); its live position is (${pyRound(fx, 4)}, ${pyRound(fy, 4)}) — from does not match within ${tolerance} px, so the delta was made over another mesh`);
    }
    const x = op.to[0] - ox;
    const y = op.to[1] - oy;
    if (!inImage(x, y)) throw new OpRefused('REMESH_DELTA_OP', '', `moves vertex ${op.v} to crop (${op.to[0]}, ${op.to[1]}), outside the part's image (crop ${ox}..${ox + w} x ${oy}..${oy + h}); the texture has no sample there`);
    requireReplayGrid(x, y);
    const keep: Vec = [PX[op.v], PY[op.v]];
    const keepG: Vec = [X[op.v], Y[op.v]];
    setPos(op.v, x, y);
    const star = starOf(op.v);
    const folded = star.find((t) => {
      const r = tris[t] as [number, number, number];
      return orient(r[0], r[1], r[2]) <= 0;
    });
    if (folded !== undefined) {
      PX[op.v] = keep[0];
      PY[op.v] = keep[1];
      X[op.v] = keepG[0];
      Y[op.v] = keepG[1];
      throw new OpRefused('REMESH_DELTA_OP', '', `moves vertex ${op.v} across an edge of its own ring: triangle ${(tris[folded] as number[]).join(', ')} would fold; move it in smaller steps, or remove and add it`);
    }
    uv[op.v] = [pyRound(x / w, 6), pyRound(y / h, 6)];
    if (!skipBind) wt[op.v] = bind(wt[op.v], x, y);
    moved.add(op.v);
    legalize(edgesOf(star));
  };

  const add = (op: Extract<MeshEditOp, { op: 'add' }>): void => {
    const x = op.at[0] - ox;
    const y = op.at[1] - oy;
    if (!inImage(x, y)) throw new OpRefused('REMESH_DELTA_OP', '', `adds a vertex at crop (${op.at[0]}, ${op.at[1]}), outside the part's image (crop ${ox}..${ox + w} x ${oy}..${oy + h}); the texture has no sample there`);
    requireReplayGrid(x, y);
    const sx = snap(x);
    const sy = snap(y);
    const onEdge = Object.hasOwn(op, 'onEdge') ? op.onEdge : undefined;
    if (onEdge !== undefined) {
      const [a, b] = onEdge;
      mustLive(a, 'vertex');
      mustLive(b, 'vertex');
      if (!isEdge(a, b)) throw new OpRefused('REMESH_DELTA_OP', '', `splits a missing edge ${a}-${b}: the producer's triangulation has no such edge at this op`);
      splitEdge(a, b, x, y);
    } else {
      let placedIn = false;
      for (let t = 0; t < tris.length && !placedIn; t++) {
        const r = tris[t];
        if (r === null) continue;
        const [a, b, c] = r;
        const ob = (p: number, q: number): number => (X[q] - X[p]) * (sy - Y[p]) - (Y[q] - Y[p]) * (sx - X[p]);
        const o1 = ob(a, b);
        const o2 = ob(b, c);
        const o3 = ob(c, a);
        if (o1 < 0 || o2 < 0 || o3 < 0) continue;
        const zeros = [o1, o2, o3].filter((z) => z === 0).length;
        if (zeros >= 2) {
          const at = [a, b, c].find((id) => X[id] === sx && Y[id] === sy);
          throw new OpRefused('REMESH_DELTA_OP', '', `adds a vertex at crop (${op.at[0]}, ${op.at[1]}), on vertex ${at ?? a}; distinct positions are required`);
        }
        placedIn = true;
        if (zeros === 1) {
          const [p, q] = o1 === 0 ? [a, b] : o2 === 0 ? [b, c] : [c, a];
          splitEdge(p, q, x, y);
          break;
        }
        const area = orient(a, b, c);
        const id = addVertex(x, y, blend([[a, o2 / area], [b, o3 / area], [c, o1 / area]]));
        setTri(t, a, b, id);
        const t2 = newTri(b, c, id);
        const t3 = newTri(c, a, id);
        legalize(edgesOf([t, t2, t3]));
      }
      if (!placedIn) throw new OpRefused('REMESH_DELTA_OP', '', `adds a free vertex at crop (${op.at[0]}, ${op.at[1]}), outside every triangle of the mesh; a vertex outside the mesh is added on a hull edge (onEdge)`);
    }
  };
  return { move, add };
}
