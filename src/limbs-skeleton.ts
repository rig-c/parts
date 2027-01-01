import type { BoneEntry } from './config.ts';
import { edgeLength } from './length.ts';
import { pyRound } from './round.ts';
import { KEYPOINT_NAMES, type KeypointName, type PosePoints } from './skeleton.ts';
import { bonePlaces, isLimbPoint, type BonePlace } from './limbs-bones.ts';
import type { Pt } from './limbs-geometry.ts';

/**
 * The limb bones a body-18 skeleton places (issues #465, #539): each bone's
 * origin keypoint and end keypoint. The one table `assemble` cuts an
 * alternate set at and the `rig` stage derives and weights from; a bone not
 * named here (a hand link `arm_r2`, a single `foot_r`) is placed from its
 * parent ({@link placeBoneEntriesForSkeleton}).
 */
export const SKELETON_LIMB_BONES: ReadonlyArray<readonly [string, KeypointName, KeypointName]> = [
  ['sleeve_r0', 'r_shoulder', 'r_elbow'],
  ['sleeve_r1', 'r_elbow', 'r_wrist'],
  ['arm_r0', 'r_shoulder', 'r_elbow'],
  ['arm_r1', 'r_elbow', 'r_wrist'],
  ['sleeve_l0', 'l_shoulder', 'l_elbow'],
  ['sleeve_l1', 'l_elbow', 'l_wrist'],
  ['arm_l0', 'l_shoulder', 'l_elbow'],
  ['arm_l1', 'l_elbow', 'l_wrist'],
  ['leg_r0', 'r_hip', 'r_knee'],
  ['leg_r1', 'r_knee', 'r_ankle'],
  ['leg_l0', 'l_hip', 'l_knee'],
  ['leg_l1', 'l_knee', 'l_ankle'],
];

/** {@link SKELETON_LIMB_BONES} read off `pts`: each bone's origin and end, in `pts`' space, in the table's order. */
export function skeletonLimbJoints(pts: PosePoints): Array<readonly [string, Pt, Pt]> {
  return SKELETON_LIMB_BONES.map(([bone, a, b]): readonly [string, Pt, Pt] => [bone, [pts[a][0], pts[a][1]], [pts[b][0], pts[b][1]]]);
}

/**
 * Issue #539: the torso a set's skeleton is registered by — the keypoints at
 * the root of the limbs, each paired with the base bones that root there in
 * {@link SKELETON_LIMB_BONES} (the first the base declares is read). The
 * shoulders are the torso's top, the hips its bottom.
 */
export const SKELETON_TORSO: ReadonlyArray<{ keypoint: KeypointName; end: 'top' | 'bottom'; bones: readonly string[] }> = [
  { keypoint: 'r_shoulder', end: 'top', bones: ['sleeve_r0', 'arm_r0'] },
  { keypoint: 'l_shoulder', end: 'top', bones: ['sleeve_l0', 'arm_l0'] },
  { keypoint: 'r_hip', end: 'bottom', bones: ['leg_r0'] },
  { keypoint: 'l_hip', end: 'bottom', bones: ['leg_l0'] },
];

/** Issue #539: the most a registered skeleton's torso may sit off the base's, in rig px (the offset's length). */
export const REGISTER_OFFSET_BAR = 1;
/** Issue #539: the most a registered skeleton's torso may differ from the base's in scale, as a share (`|s - 1|`). */
export const REGISTER_SCALE_BAR = 0.01;

/** Issue #539: how a set's skeleton sits on the base's torso, or which torso ends the base declares no bone for. */
export type SkeletonRegistration =
  | { ok: true; offset: Pt; scale: number; anchors: Array<{ keypoint: KeypointName; bone: string }> }
  | { ok: false; missing: Array<'top' | 'bottom'>; anchors: Array<{ keypoint: KeypointName; bone: string }> };

/**
 * Issue #539: the similarity without rotation that maps a set's skeleton
 * torso onto the base's, both in rig px — `p -> scale * p + offset`, about the
 * canvas origin, the transform the set's painting would need to sit where the
 * base figure sits. Each end of the torso is the mean of its
 * {@link SKELETON_TORSO} keypoints whose base bone `bones` declares, the
 * base's the mean of those bones' origins; `scale` is the base torso's length
 * over the skeleton's, and `offset` takes the skeleton torso's midpoint, so
 * scaled, onto the base's. Both to 6 places. Not ok when the base declares no
 * bone at one end, or the skeleton's torso has no length. An explicit anchor
 * (issue #543) replaces torso discovery: one pair holds scale at 1; two pairs
 * read scale from their distance and offset from their midpoint.
 */
export function registerSkeleton(bones: readonly BoneEntry[], pts: PosePoints, anchor?: Partial<Record<KeypointName, string>>): SkeletonRegistration {
  const places = bonePlaces(bones);
  if (anchor !== undefined) {
    const named = KEYPOINT_NAMES.flatMap((keypoint) => Object.hasOwn(anchor, keypoint) && typeof anchor[keypoint] === 'string' ? [{ keypoint, bone: anchor[keypoint] as string }] : []);
    if (named.length < 1 || named.length > 2 || named.some((a) => !places.has(a.bone))) return { ok: false, missing: [], anchors: named };
    const source = named.map((a) => pts[a.keypoint]);
    const target = named.map((a) => (places.get(a.bone) as BonePlace).at);
    if (named.some(a => !Object.hasOwn(pts, a.keypoint)) || source.some(p => !isLimbPoint(p))) return { ok: false, missing: [], anchors: named };
    const length = source.length === 1 ? 1 : edgeLength(source[1][0] - source[0][0], source[1][1] - source[0][1]);
    if (!Number.isFinite(length) || length === 0) return { ok: false, missing: [], anchors: named };
    const scale = source.length === 1 ? 1 : edgeLength(target[1][0] - target[0][0], target[1][1] - target[0][1]) / length;
    const offset: Pt = [0, 0];
    for (let i = 0; i < source.length; i++) for (const axis of [0, 1] as const) offset[axis] += (target[i][axis] - scale * source[i][axis]) / source.length;
    if (!Number.isFinite(scale) || !isLimbPoint(offset)) return { ok: false, missing: [], anchors: named };
    const rounded = (v: number): number => { const n = pyRound(v, 6); return n === 0 ? 0 : n; };
    return { ok: true, offset: [rounded(offset[0]), rounded(offset[1])], scale: rounded(scale), anchors: named };
  }
  const anchors: Array<{ keypoint: KeypointName; bone: string; end: 'top' | 'bottom' }> = [];
  for (const t of SKELETON_TORSO) {
    const bone = t.bones.find((b) => places.has(b));
    if (bone !== undefined) anchors.push({ keypoint: t.keypoint, bone, end: t.end });
  }
  const named = anchors.map((a) => ({ keypoint: a.keypoint, bone: a.bone }));
  const missing = (['top', 'bottom'] as const).filter((e) => !anchors.some((a) => a.end === e));
  const mean = (end: 'top' | 'bottom', of: (a: { keypoint: KeypointName; bone: string }) => Pt): Pt => {
    const at = anchors.filter((a) => a.end === end).map(of);
    return [at.reduce((s, p) => s + p[0], 0) / at.length, at.reduce((s, p) => s + p[1], 0) / at.length];
  };
  if (missing.length > 0) return { ok: false, missing, anchors: named };
  if (named.some(a => !Object.hasOwn(pts, a.keypoint) || !isLimbPoint(pts[a.keypoint]))) return { ok: false, missing: [], anchors: named };
  const base = (a: { bone: string }): Pt => (places.get(a.bone) as BonePlace).at;
  const skel = (a: { keypoint: KeypointName }): Pt => [pts[a.keypoint][0], pts[a.keypoint][1]];
  const bTop = mean('top', base);
  const bBot = mean('bottom', base);
  const kTop = mean('top', skel);
  const kBot = mean('bottom', skel);
  const kLen = edgeLength(kTop[0] - kBot[0], kTop[1] - kBot[1]);
  if (!Number.isFinite(kLen) || kLen === 0) return { ok: false, missing: [], anchors: named };
  const scale = edgeLength(bTop[0] - bBot[0], bTop[1] - bBot[1]) / kLen;
  const offset: Pt = [(bTop[0] + bBot[0]) / 2 - (scale * (kTop[0] + kBot[0])) / 2, (bTop[1] + bBot[1]) / 2 - (scale * (kTop[1] + kBot[1])) / 2];
  if (!Number.isFinite(scale) || !isLimbPoint(offset)) return { ok: false, missing: [], anchors: named };
  const zero = (v: number): number => (v === 0 ? 0 : v);
  return { ok: true, offset: [zero(pyRound(offset[0], 6)), zero(pyRound(offset[1], 6))], scale: pyRound(scale, 6), anchors: named };
}

/** Whether a registration is the identity within {@link REGISTER_OFFSET_BAR} and {@link REGISTER_SCALE_BAR}. */
export function registeredWithinBar(r: { offset: Pt; scale: number }): boolean {
  return edgeLength(r.offset[0], r.offset[1]) <= REGISTER_OFFSET_BAR && Math.abs(r.scale - 1) <= REGISTER_SCALE_BAR;
}

/**
 * Issue #539: each covered bone's skeleton segment length over its base
 * length (`sets.json` `drawnLength`), to 6 places, in {@link
 * SKELETON_LIMB_BONES}' order; a bone the base gives no length is left out.
 */
export function skeletonDrawnLength(bones: readonly BoneEntry[], covered: ReadonlySet<string>, joints: ReadonlyArray<readonly [string, Pt, Pt]>): Record<string, number> {
  const places = bonePlaces(bones);
  const out: Record<string, number> = {};
  for (const [bone, a, b] of joints) {
    if (!covered.has(bone) || Object.hasOwn(out, bone)) continue;
    const p = places.get(bone);
    if (p === undefined || p.end === null) continue;
    const base = edgeLength(p.end[0] - p.at[0], p.end[1] - p.at[1]);
    if (base === 0) continue;
    Object.defineProperty(out, bone, { value: pyRound(edgeLength(b[0] - a[0], b[1] - a[1]) / base, 6), enumerable: true, writable: true, configurable: true });
  }
  return out;
}
