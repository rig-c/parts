import { type Depth25DTurnRig, surfaceSetupGraph } from './turn-setup.ts';
import { computeWorldTransforms, toBoneLocalVector, toWorld, type BoneTransform } from './coords.ts';
import { pyRound } from './round.ts';
import type { FaceDeformFractions } from './turn-model.ts';
import type { SliderAnimation, SliderKey, SliderTrack } from './turn-face-slider.ts';

interface DeformWeight {
  bone: string;
  x: number;
  y: number;
  weight: number;
}

export interface DeformMeshAttachment {
  type: 'mesh';
  image: string;
  width: number;
  height: number;
  uvs: number[];
  triangles: number[];
  hull: number;
  weights: DeformWeight[][];
}

export interface DeformRegionAttachment {
  image: string;
  x: number;
  y: number;
  rotation?: number;
}

export function hasDeformWeights(att: DeformMeshAttachment | DeformRegionAttachment | undefined): att is DeformMeshAttachment {
  return att !== undefined && 'type' in att && Object.hasOwn(att, 'weights') && att.weights !== undefined;
}

export interface VertexSetup {
  hx: number;
  hy: number;
  boneWeights: Record<string, number>;
  infls: DeformWeight[];
}


export interface FaceTimelineSetup {
  boneMap: ReadonlyMap<string, Depth25DTurnRig['bones'][number]>;
  faceVerts: VertexSetup[];
  hairFrontVerts: VertexSetup[] | null;
  hairBackVerts: VertexSetup[] | null;
  hairpinVerts: VertexSetup[] | null;
  hairpinAtt: DeformMeshAttachment | DeformRegionAttachment | undefined;
  expandToDeform(verts: readonly VertexSetup[], evalVertex: (v: VertexSetup) => [number, number]): number[];
  getVertexBoneDelta(v: VertexSetup, tracks: readonly SliderTrack[], t: number): [number, number];
  evalDeriveKey(boneName: string, k: SliderKey): number;
}

export interface FacePlate {
  W: number;
  H: number;
  X0: number;
  Y0: number;
  f: Readonly<FaceDeformFractions>;
}

/** An undeclared key contributes no data, even for names on Object.prototype. */
export function ownValue<T>(table: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return table !== undefined && Object.hasOwn(table, key) ? table[key] : undefined;
}

/** Resolve draw-bone aliases and prepare vertices and driver deltas for both sliders. */
export function prepareFaceTimeline(
  rig: Pick<Depth25DTurnRig, 'bones' | 'stops'> & {
    skins: { default: Record<string, Record<string, DeformMeshAttachment | DeformRegionAttachment>> };
  },
  motion: { groups?: Record<string, string[]> },
  faceMesh: DeformMeshAttachment,
  tiltAnim: SliderAnimation | undefined,
  turnAnim: SliderAnimation | undefined,
): FaceTimelineSetup | null {
  const setup = surfaceSetupGraph(rig);
  // Core splices each drawn link after its source. Keep these emitted names
  // and their order in the weight rows that the deform pairs are indexed by.
  const boneOrder = new Map(rig.bones.map((b, i) => [b.name, 2 * i]));
  const orderOf = (bone: string): number => {
    const source = setup.resolve(bone);
    return (boneOrder.get(source) ?? 0) + (source === bone ? 0 : 1);
  };
  for (const slotName of ['hair_front', 'hair_back', 'hairpin']) {
    const att = ownValue(ownValue(rig.skins.default, slotName), slotName);
    if (hasDeformWeights(att)) {
      for (const infls of att.weights) {
        infls.sort((a, b) => orderOf(a.bone) - orderOf(b.bone));
      }
    }
  }

  const tf = computeWorldTransforms(setup.bones);
  const headTf = tf.get('head') as BoneTransform | undefined;
  if (headTf === undefined) return null;
  const influenceFrame = (bone: string): BoneTransform => tf.get(setup.resolve(bone)) as BoneTransform;

  const getMeshSetup = (att: DeformMeshAttachment): VertexSetup[] =>
    att.weights.map((infls) => {
      let wx = 0;
      let wy = 0;
      const boneWeights: Record<string, number> = Object.create(null);
      for (const inf of infls) {
        const bone = setup.resolve(inf.bone);
        const m = influenceFrame(inf.bone);
        const [x, y] = toWorld(m, inf.x, inf.y);
        wx += x * inf.weight;
        wy += y * inf.weight;
        boneWeights[bone] = (boneWeights[bone] ?? 0) + inf.weight;
      }
      return { hx: wx - headTf.worldX, hy: wy - headTf.worldY, boneWeights, infls };
    });

  const expandToDeform = (verts: readonly VertexSetup[], evalVertex: (v: VertexSetup) => [number, number]): number[] => {
    const out: number[] = [];
    for (const v of verts) {
      const [dx, dy] = evalVertex(v);
      for (const inf of v.infls) {
        const m = influenceFrame(inf.bone);
        const [bx, by] = toBoneLocalVector(m, dx, dy);
        out.push(pyRound(bx, 4), pyRound(by, 4));
      }
    }
    return out;
  };

  const boneMap = new Map(setup.bones.map((b) => [b.name, b]));
  const referencedGroups = new Set<string>();
  for (const anim of [tiltAnim, turnAnim]) {
    for (const tr of anim?.tracks ?? []) {
      if (tr.group !== undefined) referencedGroups.add(tr.group);
    }
  }
  const defaultGroups: Readonly<Record<string, readonly string[]>> = {
    features: ['eye_r', 'eye_l', 'brow_r', 'brow_l', 'pupil_r', 'pupil_l', 'eyelash_r', 'eyelash_l', 'eyebrow_r', 'eyebrow_l', 'nose', 'mouth'],
    ears: ['ear_r', 'ear_l'],
    bangs: ['bang_r0', 'bang_c0', 'bang_l0'].map((b) => (boneMap.has(`${b}_ctl`) ? `${b}_ctl` : b)),
    topknot: ['bun_ctl', 'hairpin', 'headwear'],
  };
  for (const g of referencedGroups) {
    const group = ownValue(defaultGroups, g);
    if (ownValue(motion.groups, g) === undefined && group !== undefined) {
      const members = group.filter((b) => boneMap.has(b));
      if (members.length > 0) {
        motion.groups ??= {};
        motion.groups[g] = members;
      }
    }
  }

  const evalDeriveKey = (boneName: string, k: SliderKey): number => {
    if (Array.isArray(k.v)) return k.v[0] ?? 0;
    if (k.v !== undefined && typeof k.v === 'object') return ownValue(k.v, boneName)?.[0] ?? 0;
    const d = k.derive;
    if (d === undefined) return 0;
    const b = boneMap.get(boneName);
    const coord = d.kind === 'yaw' ? (b?.x ?? 0) : (b?.y ?? 0);
    const rad = (d.degrees * Math.PI) / 180;
    const depth = typeof d.depth === 'number' ? d.depth : (ownValue(d.depth, boneName) ?? 0);
    const carried = typeof d.carried === 'number' ? d.carried : (ownValue(d.carried, boneName) ?? 0);
    const val = (coord - (d.about ?? 0)) * (Math.cos(rad) - 1) - (depth - carried) * Math.sin(rad);
    const r = Math.round(val * 1e6) / 1e6;
    return r === 0 ? 0 : r;
  };

  const mapParent: Readonly<Record<string, string>> = {
    bang_r0: boneMap.has('bang_r0_ctl') ? 'bang_r0_ctl' : 'bang_r0',
    bang_r1: boneMap.has('bang_r0_ctl') ? 'bang_r0_ctl' : 'bang_r0',
    bang_c0: boneMap.has('bang_c0_ctl') ? 'bang_c0_ctl' : 'bang_c0',
    bang_c1: boneMap.has('bang_c0_ctl') ? 'bang_c0_ctl' : 'bang_c0',
    bang_l0: boneMap.has('bang_l0_ctl') ? 'bang_l0_ctl' : 'bang_l0',
    bang_l1: boneMap.has('bang_l0_ctl') ? 'bang_l0_ctl' : 'bang_l0',
    bun: boneMap.has('bun_ctl') ? 'bun_ctl' : 'bun',
  };

  const getBoneDeltaAtTime = (tracks: readonly SliderTrack[], t: number, boneName: string): [number, number] => {
    const drivers = new Set<string>();
    let cur: string | undefined = boneName;
    const visited = new Set<string>();
    while (cur !== undefined && !visited.has(cur) && cur !== 'head' && cur !== 'turn_face_head' && cur !== 'root') {
      visited.add(cur);
      if (!cur.startsWith('turn_')) {
        drivers.add(ownValue(mapParent, cur) ?? cur);
      }
      cur = boneMap.get(cur)?.parent;
    }
    if (drivers.size === 0) {
      const stripped = boneName.replace(/^turn_[^_]+_/, '');
      if (stripped !== 'head' && stripped !== 'root') {
        drivers.add(ownValue(mapParent, stripped) ?? stripped);
      }
    }
    let dx = 0;
    let dy = 0;
    for (const driver of drivers) {
      for (const tr of tracks) {
        const inGroup = tr.group !== undefined && (ownValue(motion.groups, tr.group)?.includes(driver) ?? false);
        if (tr.bone !== driver && !inGroup) continue;
        const key = tr.keys.find((k) => Math.abs(k.t - t) < 1e-6);
        if (key === undefined) continue;
        if (tr.property !== 'translatex' && tr.property !== 'translatey') continue;
        const val = evalDeriveKey(driver, key);
        if (tr.property === 'translatex') dx += val;
        if (tr.property === 'translatey') dy += val;
      }
    }
    return [dx, dy];
  };

  const getVertexBoneDelta = (v: VertexSetup, tracks: readonly SliderTrack[], t: number): [number, number] => {
    let bx = 0;
    let by = 0;
    for (const [bname, w] of Object.entries(v.boneWeights)) {
      const [dx, dy] = getBoneDeltaAtTime(tracks, t, bname);
      bx += dx * w;
      by += dy * w;
    }
    return [bx, by];
  };

  const faceVerts = getMeshSetup(faceMesh);
  const hairFrontAtt = ownValue(ownValue(rig.skins.default, 'hair_front'), 'hair_front');
  const hairBackAtt = ownValue(ownValue(rig.skins.default, 'hair_back'), 'hair_back');
  const hairpinAtt = ownValue(ownValue(rig.skins.default, 'hairpin'), 'hairpin');
  const hairFrontVerts = hasDeformWeights(hairFrontAtt) ? getMeshSetup(hairFrontAtt) : null;
  const hairBackVerts = hasDeformWeights(hairBackAtt) ? getMeshSetup(hairBackAtt) : null;
  const hairpinVerts = hasDeformWeights(hairpinAtt) && !boneMap.has('hairpin') ? getMeshSetup(hairpinAtt) : null;

  return { boneMap, faceVerts, hairFrontVerts, hairBackVerts, hairpinVerts, hairpinAtt, expandToDeform, getVertexBoneDelta, evalDeriveKey };
}

export const minDepthOf = (depth: number | Readonly<Record<string, number>> | undefined, fallback: number): number => {
  if (typeof depth === 'number') return depth > 0 ? depth : fallback;
  if (depth === undefined) return fallback;
  const vals = Object.values(depth).filter((v): v is number => typeof v === 'number' && v > 0);
  return vals.length > 0 ? Math.min(...vals) : fallback;
};

export const memberDepthOf = (depth: number | Readonly<Record<string, number>> | undefined, boneName: string, zRef: number): number => {
  if (typeof depth === 'number') return depth;
  return ownValue(depth, boneName) ?? zRef;
};
