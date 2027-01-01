import { computeExactFrameTransforms, cropToSpineY, toBoneLocal } from './coords.ts';
import type { LatticeMesh } from './mesh.ts';
import type { MeshAttachment, RigBone } from './rig.ts';
import { pyRound } from './round.ts';
import { bottomLayouts, preserveWaistRest, storedWorld, type WaistMapping } from './waistmesh-binding.ts';
import { fail, refineWaistMesh } from './waistmesh-geometry.ts';
import { type PivotArt, type WaistPivotProfile, type WaistPivotRequest, waistPivotProfile } from './waistmesh-profile.ts';

export interface WaistPivotResult {
  mesh: MeshAttachment; bone: RigBone; constraint: Record<string, unknown>;
  profile: WaistPivotProfile; mapping: WaistMapping; layout: LatticeMesh;
  anchorWorld: [number, number];
}
const pivots = new WeakMap<MeshAttachment, WaistPivotResult>();
export const waistPivotOf = (mesh: MeshAttachment): WaistPivotResult | undefined => pivots.get(mesh);
/** The explicit 4.3 rotate-to-rotate contract; missing properties are not rotation. */
export function waistPivotConstraint(name: string, source: string, bone: string): Record<string, unknown> {
  return { type: 'transform', name, source, bones: [bone], localSource: false, localTarget: false, additive: false,
    properties: { rotate: { to: { rotate: {} } } }, mixRotate: 1, mixX: 0, mixY: 0, mixScaleX: 0, mixScaleY: 0, mixShearY: 0 };
}
/** Rebind only the supplied bottom. Original top, bones, motion and art are not mutated. */
export function pivotWaistMesh(old: MeshAttachment, oldLm: LatticeMesh, topArt: PivotArt, bottomArt: PivotArt, bones: readonly RigBone[], request: WaistPivotRequest): WaistPivotResult {
  if (bones.some((b) => b.name === request.bone) || request.bone.length === 0 || request.constraint.length === 0) fail('RIG_WAIST_PIVOT_NAME', 'waist pivot', `bone "${request.bone}" must be new and constraint "${request.constraint}" nonempty`);
  const world = storedWorld(bones), upper = world.get(request.upper), lower = world.get(request.lower);
  // Eligibility measures the authored frame; inverse binding below keeps runtime arithmetic.
  const authored = computeExactFrameTransforms(bones), frames = [authored.get(request.upper), authored.get(request.lower)];
  if (upper === undefined || lower === undefined || frames.some((w) => w === undefined || w.a !== 1 || w.b !== 0 || w.c !== 0 || w.d !== 1)) fail('RIG_WAIST_PIVOT_FRAME', 'waist pivot', `requires declared unturned unit rest frames "${request.upper}"/"${request.lower}"; found authored ${JSON.stringify(frames)}; no constraint-blind inverse or baked animation adapter`);
  const profile = waistPivotProfile(topArt, bottomArt, request.topOrigin, request.bottomOrigin);
  const anchorWorld: [number, number] = [profile.centre[0] - request.canvas[0] / 2, cropToSpineY(profile.centre[1], request.canvas[1])];
  const local = toBoneLocal(upper, ...anchorWorld), bone: RigBone = { name: request.bone, parent: request.upper, x: pyRound(local[0], 6), y: pyRound(local[1], 6) };
  const layout = refineWaistMesh(oldLm, [profile.lower - request.bottomOrigin[1], profile.hem - request.bottomOrigin[1]]);
  const mesh: MeshAttachment = { ...old, uvs: [], triangles: layout.triangles, hull: layout.hull, weights: layout.vertices.map(([, y]) => {
    const t = pyRound(Math.max(0, Math.min(1, (y + request.bottomOrigin[1] - profile.lower) / (profile.hem - profile.lower))), 6);
    return [{ bone: request.bone, x: 0, y: 0, weight: 1 - t }, { bone: request.lower, x: 0, y: 0, weight: t }].filter((w) => w.weight > 0);
  }) };
  const mapping = preserveWaistRest(old, oldLm, mesh, layout, storedWorld([...bones, bone]), -Infinity);
  bottomLayouts.set(mesh, layout);
  const result = { mesh, bone, constraint: waistPivotConstraint(request.constraint, request.lower, request.bone), profile, mapping, layout, anchorWorld };
  pivots.set(mesh, result);
  return result;
}
