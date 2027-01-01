import { computeWorldTransforms, cropToSpineY, toBoneLocal, toWorld, type BoneTransform } from './coords.ts';
import type { LatticeMesh } from './mesh.ts';
import type { MeshAttachment, RegionAttachment, RigBone, WeightEntry } from './rig.ts';
import { pyRound } from './round.ts';
import { add, arrangement, decimal, exactVertices, fail, geometryPoints, type Line, lineKey, lineOf, locate, type P, point, polygons, split, type Correspondence, waistCorrespondence } from './waistmesh-geometry.ts';

export const storedWorld = (bones: readonly RigBone[]): Map<string, BoneTransform> => computeWorldTransforms(bones.map((b) => ({ ...b, x: Math.fround(b.x), y: Math.fround(b.y), ...(b.rotation === undefined ? {} : { rotation: Math.fround(b.rotation) }) })));
function waistFrame(world: ReadonlyMap<string, BoneTransform>, bone: string, object: string): BoneTransform {
  const frame = world.get(bone);
  if (frame === undefined) fail('RIG_WAIST_BINDING', object, `names bone "${bone}", which has no declared waist rest frame`);
  return frame;
}

export function nativePoint(weights: readonly WeightEntry[], world: ReadonlyMap<string, BoneTransform>): [number, number] {
  let x = 0, y = 0;
  for (let i = 0; i < weights.length; i++) {
    const w = Object.hasOwn(weights, i) ? weights[i] : undefined;
    if (w === undefined) fail('RIG_WAIST_BINDING', `waist rest weights[${i}]`, 'requires an own weight entry');
    const frame = waistFrame(world, w.bone, `waist rest weights[${i}].bone`);
    const p = toWorld(frame, Math.fround(w.x), Math.fround(w.y));
    x += p[0] * Math.fround(w.weight);
    y += p[1] * Math.fround(w.weight);
  }
  return [x, y];
}
export const interpolate = (map: Correspondence, values: readonly number[]): number => map.indices.reduce((s, v, i) => s + map.barycentric[i] * values[v], 0);
export interface WaistMapping { old: MeshAttachment; current: MeshAttachment; source: Correspondence[]; positions: Array<[number, number]>; maxRestResidual: number; maxUvStorageResidual: number }
export const mappings = new WeakMap<MeshAttachment, WaistMapping>();
export const bottomLayouts = new WeakMap<MeshAttachment, LatticeMesh>();
export const waistMappingOf = (mesh: MeshAttachment): WaistMapping | undefined => mappings.get(mesh);
export const waistBottomLayoutOf = (mesh: MeshAttachment): LatticeMesh | undefined => bottomLayouts.get(mesh);
/** Alternative1: inverse-bind the old native point, OFFSET6, then ordinary runtime f32. No image-dependent search. */
export function preserveWaistRest(old: MeshAttachment, oldLm: LatticeMesh, mesh: MeshAttachment, lm: LatticeMesh, world: ReadonlyMap<string, BoneTransform>, anchor: number): WaistMapping {
  const source = waistCorrespondence(lm.vertices, oldLm), before = old.weights.map((w) => nativePoint(w, world));
  let maxRestResidual = 0, maxUvStorageResidual = 0;
  for (let i = 0; i < source.length; i++) {
    const map = source[i], target: [number, number] = [interpolate(map, before.map((p) => p[0])), interpolate(map, before.map((p) => p[1]))];
    const original = oldLm.vertices.findIndex(([x, y]) => x === lm.vertices[i][0] && y === lm.vertices[i][1]);
    if (original >= 0 && lm.vertices[i][1] <= anchor) mesh.weights[i] = old.weights[original].map((w) => ({ ...w }));
    else mesh.weights[i] = mesh.weights[i].map((w, j) => {
      const frame = waistFrame(world, w.bone, `waist rest vertex ${i} weights[${j}].bone`);
      const p = toBoneLocal(frame, ...target);
      return { ...w, x: pyRound(p[0], 6), y: pyRound(p[1], 6) };
    });
    for (const k of [0, 1]) {
      const uv = interpolate(map, old.weights.map((_, v) => old.uvs[2 * v + k]));
      mesh.uvs[2 * i + k] = uv;
      maxUvStorageResidual = Math.max(maxUvStorageResidual, Math.abs(Math.fround(uv) - uv));
    }
    const actual = nativePoint(mesh.weights[i], world);
    maxRestResidual = Math.max(maxRestResidual, Math.abs(actual[0] - target[0]), Math.abs(actual[1] - target[1]));
  }
  const mapping = { old, current: mesh, source, positions: lm.vertices, maxRestResidual, maxUvStorageResidual };
  mappings.set(mesh, mapping);
  return mapping;
}
/** Actual STORED per-bone moments, not independently recomputed distance shares or recapped weights. */
export function waistMoments(mesh: MeshAttachment, source: Correspondence): WeightEntry[] {
  const common = source.barycentric.findIndex((n) => n === 1);
  if (common >= 0 && source.barycentric.every((n, i) => i === common || n === 0)) return mesh.weights[source.indices[common]].map((w) => ({ ...w }));
  const moments = new Map<string, { w: number; x: number; y: number }>();
  source.indices.forEach((vi, k) => {
    const lambda = source.barycentric[k];
    if (lambda === 0) return;
    for (const v of mesh.weights[vi]) {
      const w = lambda * Math.fround(v.weight), m = moments.get(v.bone) ?? { w: 0, x: 0, y: 0 };
      m.w += w; m.x += w * Math.fround(v.x); m.y += w * Math.fround(v.y); moments.set(v.bone, m);
    }
  });
  return [...moments].filter(([, m]) => m.w > 0).map(([bone, m]) => ({ bone, weight: m.w, x: pyRound(m.x / m.w, 6), y: pyRound(m.y / m.w, 6) }));
}
/** Extend the top's actual triangle arrangement over the supplied bottom rectangle. No inferred waistband extent. */
export function waistBottomMesh(top: MeshAttachment, lm: LatticeMesh, topOrigin: readonly [number, number], bottom: RegionAttachment, bottomOrigin: readonly [number, number], size: readonly [number, number], lower: string, bones: readonly RigBone[]): MeshAttachment {
  const vertices = lm.vertices.map(([x, y]) => [x + topOrigin[0], y + topOrigin[1]] as [number, number]);
  exactVertices.set(vertices, (exactVertices.get(lm.vertices) ?? lm.vertices.map(([x,y])=>point(x,y))).map(([x,y])=>[add(x,decimal(topOrigin[0])),add(y,decimal(topOrigin[1]))]));
  const [ox, oy] = bottomOrigin, [w, h] = size;
  let polys: P[][] = [[point(ox, oy), point(ox + w, oy), point(ox + w, oy + h), point(ox, oy + h)]];
  const lines = new Map<string, Line>();
  for (const poly of polygons(vertices, top.triangles)) for (let i = 0; i < 3; i++) { const l = lineOf(poly[i], poly[(i + 1) % 3]); lines.set(lineKey(l), l); }
  for (const line of lines.values()) polys = split(polys, line);
  const a = arrangement(polys), world = storedWorld(bones);
  const lowerFrame = waistFrame(world, lower, 'bottomwear lower bone');
  const points = geometryPoints(vertices);
  // A private frame evaluates the existing region centre/counterrotation through the coordinate door; never emitted.
  let marker = '__waist_region_frame';
  while (bones.some((b) => b.name === marker)) marker += '_';
  const regionWorld = computeWorldTransforms([...bones.map((b) => ({ ...b, x: Math.fround(b.x), y: Math.fround(b.y), ...(b.rotation === undefined ? {} : { rotation: Math.fround(b.rotation) }) })), { name: marker, parent: lower, x: bottom.x, y: bottom.y, rotation: bottom.rotation ?? 0 }]).get(marker) as BoneTransform;
  const weights = a.exact.map((p, i) => {
    const hit = locate(p, points, top.triangles);
    if (hit !== null) return waistMoments(top, hit);
    const [x, y] = a.vertices[i], target = toWorld(regionWorld, x - ox - w / 2, cropToSpineY(y - oy, h) - h / 2);
    const local = toBoneLocal(lowerFrame, ...target);
    return [{ bone: lower, x: pyRound(local[0], 6), y: pyRound(local[1], 6), weight: 1 }];
  });
  const mesh: MeshAttachment = { type: 'mesh', image: bottom.image, width: w, height: h, uvs: a.vertices.flatMap(([x, y]) => [(x - ox) / w, (y - oy) / h]), triangles: a.triangles, hull: a.hull, weights };
  bottomLayouts.set(mesh, { vertices: a.vertices.map(([x,y])=>[x-ox,y-oy]), triangles:a.triangles,hull:a.hull,loops:1,pinchedVertices:0,cells:polys.length,passes:0 });
  return mesh;
}
