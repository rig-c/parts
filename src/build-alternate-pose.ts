import type { AssemblyLimb } from './assembly-reading.ts';
import type { AssembleStageInput } from './build-inputs.ts';
import type { AlternateSetConfig, BoneEntry } from './config-model.ts';
import type { Problem } from './errors.ts';
import { placeBoneEntriesForSkeleton, poseBoneEntriesForDrawn, REGISTER_OFFSET_BAR, REGISTER_SCALE_BAR, registeredWithinBar, registerSkeleton, SKELETON_LIMB_BONES, skeletonDrawnLength, skeletonLimbJoints } from './limbs.ts';
import { pyRound } from './round.ts';
import { KEYPOINT_NAMES, type KeypointName, type PosePoints } from './skeleton.ts';

/** Scale the body-18 points from their declared canvas to rig pixels. */
export function scaleAlternateSkeleton(rawSkel: unknown, rigSize: readonly [number, number]): PosePoints | null {
  const skObj = typeof rawSkel === 'object' && rawSkel !== null && !Array.isArray(rawSkel) ? (rawSkel as Record<string, unknown>) : null;
  if (!skObj || !Object.hasOwn(skObj, 'width') || !Object.hasOwn(skObj, 'height') || !Object.hasOwn(skObj, 'points')) return null;
  const { width, height, points } = skObj;
  if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0 ||
      typeof height !== 'number' || !Number.isFinite(height) || height <= 0 ||
      typeof points !== 'object' || points === null || Array.isArray(points)) return null;
  const sx = rigSize[0] / width;
  const sy = rigSize[1] / height;
  const scaled = {} as Record<KeypointName, readonly [number, number]>;
  for (const k of KEYPOINT_NAMES) {
    const pair = Object.hasOwn(points, k) ? (points as Record<string, unknown>)[k] : undefined;
    if (!Array.isArray(pair) || pair.length !== 2 || !Object.hasOwn(pair, 0) || !Object.hasOwn(pair, 1)) return null;
    const [px, py] = pair;
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(px * sx) || !Number.isFinite(py * sy)) return null;
    scaled[k] = [pyRound(px * sx, 6), pyRound(py * sy, 6)];
  }
  return scaled;
}

interface AlternatePose {
  altBones: BoneEntry[] | undefined;
  altDrawnLength: Record<string, number> | undefined;
  altRegistration: { offset: [number, number]; scale: number } | undefined;
  setPlaced: Set<string>;
}

/** Place the covered limb bones and the other bones the shared layers need. */
export function placeAlternatePose(
  alt: { name: string; skeleton?: string; parts?: readonly string[]; drawn?: AlternateSetConfig['drawn']; anchor?: AlternateSetConfig['anchor'] },
  baseBones: BoneEntry[] | undefined,
  altLimbs: Readonly<Record<string, AssemblyLimb>>,
  otherLimbs: Readonly<Record<string, AssemblyLimb>>,
  altSkeleton: PosePoints | undefined,
  placement: AssembleStageInput['altPlacement'],
): AlternatePose | { problem: Problem } {
  let altBones = baseBones;
  let altDrawnLength: Record<string, number> | undefined;
  let altRegistration: { offset: [number, number]; scale: number } | undefined;
  const otherBones = new Set(Object.values(otherLimbs).flatMap((l) => l.segments.map((sg) => sg.bone)));
  // The bones the set places: by its skeleton, or by the angles it states; every other bone keeps the base's place unless an ancestor moved.
  const setPlaced = new Set<string>();
  if (Object.keys(altLimbs).length > 0 && baseBones !== undefined && (altSkeleton !== undefined || alt.drawn !== undefined)) {
    const coveredLimbBones = new Set(Object.values(altLimbs).flatMap((l) => l.segments.map((sg) => sg.bone)));
    const limbDrawn: Record<string, number> = {};
    const joints = altSkeleton === undefined ? [] : skeletonLimbJoints(altSkeleton);
    if (altSkeleton !== undefined) {
      const deg = (a: readonly [number, number], b: readonly [number, number]): number =>
        (Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180) / Math.PI;
      for (const [bName, a, b] of joints) {
        if (alt.parts === undefined || coveredLimbBones.has(bName)) limbDrawn[bName] = deg(a, b);
      }
    }
    if (alt.drawn !== undefined) {
      for (const [bName, degVal] of Object.entries(alt.drawn)) limbDrawn[bName] = degVal;
    }
    const placedBySkeleton = altSkeleton !== undefined && placement !== 'angles' && SKELETON_LIMB_BONES.some(([b]) => coveredLimbBones.has(b));
    if (placedBySkeleton && altSkeleton !== undefined) {
      // Issue #539: the painting must sit where the base figure sits before its own joints are cut at.
      const reg = registerSkeleton(baseBones, altSkeleton, alt.anchor);
      if (!reg.ok) {
        const read = reg.anchors.map((a) => `${a.keypoint} on "${a.bone}"`).join(', ') || 'none';
        return { problem: {
          code: 'ASSEMBLE_ALT_SKELETON_REGISTERED',
          object: `${alt.skeleton} (alternate set "${alt.name}")`,
          detail:
            reg.missing.length > 0
              ? `cannot be registered on the base's torso: config.bones declares no bone rooted at the torso's ${reg.missing.join(' or ')} (the shoulders r_shoulder / l_shoulder root sleeve_r0, arm_r0, sleeve_l0, arm_l0; the hips r_hip / l_hip root leg_r0, leg_l0; read: ${read}); a base that declares a bone at each end of the torso is required, or drawn in place of skeleton`
              : `cannot be registered on the base's torso: its torso keypoints (${read}) stand on one point, so the torso has no length; a skeleton whose shoulders and hips are apart is required`,
        } };
      }
      if (!registeredWithinBar(reg)) {
        return { problem: {
          code: 'ASSEMBLE_ALT_SKELETON_REGISTERED',
          object: `${alt.skeleton} (alternate set "${alt.name}")`,
          detail: `puts the set's torso off the base's: the painting would need offset [${reg.offset.join(', ')}] rig px and scale ${reg.scale} (p -> scale * p + offset, about the canvas origin; read on ${reg.anchors.map((a) => `${a.keypoint} = "${a.bone}"`).join(', ')}), over the bar of ${REGISTER_OFFSET_BAR} rig px and ${REGISTER_SCALE_BAR * 100} % in scale; a registered painting is required — the set's figure at the base figure's torso place and scale on the same canvas`,
        } };
      }
      altRegistration = { offset: [reg.offset[0], reg.offset[1]], scale: reg.scale };
      altDrawnLength = skeletonDrawnLength(baseBones, coveredLimbBones, joints);
      // Issue #609: the other limb of a shared layer stands at the set's own keypoints too, so its segment line is the
      // set's; the skeleton file holds them. Only its place widens: drawn and drawnLength stay the covered bones'.
      const placed = new Set([...coveredLimbBones, ...[...otherBones].filter((b) => SKELETON_LIMB_BONES.some(([t]) => t === b))]);
      for (const b of placed) if (SKELETON_LIMB_BONES.some(([t]) => t === b)) setPlaced.add(b);
      altBones = placeBoneEntriesForSkeleton(baseBones, placed, joints, limbDrawn);
    } else {
      altBones = poseBoneEntriesForDrawn(baseBones, limbDrawn);
    }
    for (const b of Object.keys(limbDrawn)) setPlaced.add(b);
  }
  return { altBones, altDrawnLength, altRegistration, setPlaced };
}

export function scaleAlternateTips(
  alt: { at: string; tips?: Record<string, [number, number]> },
  rigSize: readonly [number, number],
  sourceSize: readonly [number, number],
): { altTips: Record<string, [number, number]> | undefined } | { problem: Problem } {
  // Source-crop endpoints are final evidence, not angles or origin placement.
  // Resize exactly onto the accepted raster, after skeleton/drawn placement.
  const altTips: Record<string, [number, number]> | undefined = alt.tips === undefined ? undefined
    : Object.fromEntries(Object.keys(alt.tips).sort().map((bone) => [bone, [
        (alt.tips as Record<string, [number, number]>)[bone][0] * (rigSize[0] / sourceSize[0]),
        (alt.tips as Record<string, [number, number]>)[bone][1] * (rigSize[1] / sourceSize[1]),
      ] as [number, number]]));
  const invalidTip = Object.entries(altTips ?? {}).find(([, tip]) => !tip.every(Number.isFinite));
  if (invalidTip !== undefined) {
    return { problem: { code: 'ASSEMBLE_ALT_TIP_POINT', object: `${alt.at}.tips.${invalidTip[0]}`, detail: 'does not normalize to a finite [x, y] endpoint on the accepted rig canvas' } };
  }
  return { altTips };
}
