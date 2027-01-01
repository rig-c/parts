import { GRID } from './contour-sampling.ts';
import { contourTopologyProblems } from './contour-triangulation.ts';
import type { Problem } from './errors.ts';
import type { MeshAttachment } from './rig.ts';
import type { Vec } from './remeshdelta-document-fields.ts';
import type { ReplayMesh } from './remeshdelta-mesh.ts';
import type { ReplayVertices } from './remeshdelta-vertices.ts';

export function finishReplay(
  part: string, att: MeshAttachment, mesh: ReplayMesh, vertices: ReplayVertices, before: number, opCount: number,
  plant: { skipHullOrder?: boolean; skipTopology?: boolean },
) {
  const { w, h, X, Y, live, uv, wt, V0, moved, added, removed } = vertices;
  const { hull, tris, sign, violations, constrained } = mesh;
  // The output: the hull loop first, in order, then every other live vertex in id order.
  const ids = X.map((_, i) => i).filter((i) => live[i]);
  const order = plant.skipHullOrder === true ? ids : [...hull, ...ids.filter((i) => !hull.includes(i))];
  const at = new Map(order.map((id, k) => [id, k]));
  const triangles: number[] = [];
  for (const r of tris) {
    if (r === null) continue;
    const [a, b, c] = r.map((id) => at.get(id) as number);
    if (sign > 0) triangles.push(a, b, c);
    else triangles.push(a, c, b);
  }
  const attachment: MeshAttachment = {
    type: 'mesh',
    image: att.image,
    width: w,
    height: h,
    uvs: order.flatMap((id) => uv[id]),
    triangles,
    hull: hull.length,
    weights: order.map((id) => wt[id]),
  };
  const after = violations();
  if (plant.skipTopology !== true) {
    const verts = order.map((id) => [X[id] / GRID, Y[id] / GRID] as Vec);
    const topo = contourTopologyProblems(part, verts, triangles, hull.length);
    const out: Problem[] = topo.map((p) => ({ code: 'REMESH_DELTA_TOPOLOGY', object: `the replayed ${part}`, detail: `${p.code}: ${p.detail}; the result is measured, not trusted, and nothing is written` }));
    if (after > before) out.push({ code: 'REMESH_DELTA_TOPOLOGY', object: `the replayed ${part}`, detail: `has ${after} interior edge(s) not locally Delaunay (constraint edges not asked) where the input has ${before}; the replay may not add one, and nothing is written` });
    if (out.length > 0) return out;
  }
  const untouched = X.map((_, i) => i).filter((i) => i < V0 && live[i] && !moved.has(i));
  for (const id of untouched) {
    if (JSON.stringify(uv[id]) !== JSON.stringify([att.uvs[2 * id], att.uvs[2 * id + 1]]) || JSON.stringify(wt[id]) !== JSON.stringify(att.weights[id])) throw new Error(`remeshdelta: untouched vertex ${id} changed`);
  }
  return {
    attachment,
    counts: { vertices: order.length, triangles: triangles.length / 3, hull: hull.length },
    applied: { ops: opCount, moved: moved.size, added: added.size, removed: removed.size, constrained: constrained.size },
    untouched,
    delaunay: { before, after },
    index: ids.map((id): [number, number] => [id, at.get(id) as number]),
  };
}
