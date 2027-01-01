import type { BoneEntry } from './config.ts';
import { ROOT_BONE } from './config-model.ts';
import { PartsError, refuseIfAny, type Problem } from './errors.ts';
import { edgeLength } from './length.ts';
import { declaredBonePlaces, isLimbPoint } from './limbs-bones.ts';
import type { Pt } from './limbs-geometry.ts';

/**
 * Issue #476: pose `bones` (in rig pixels, y down) so every bone named in
 * `drawn` takes that world angle (in Spine degrees, CCW, y up) while keeping
 * its base length and parent-to-child joint offsets. Used by `assemble` when
 * an alternate set covers a limb chain at its own `drawn` angles, so `cutLimbs`
 * cuts the set's painting at the base's joints posed to `drawn`.
 */
export function poseBoneEntriesForDrawn(bones: readonly BoneEntry[], drawn: Readonly<Record<string, number>>): BoneEntry[] {
  if (Object.keys(drawn).length === 0) return [...bones];
  return poseBoneEntries(bones, drawn, null);
}

/**
 * Issue #539: place `bones` (rig px, y down) where a set's skeleton draws
 * them, so `cutLimbs` cuts the set's painting at the painting's own joints.
 * Every bone in `covered` that `joints` names sits at its skeleton origin and
 * takes the skeleton segment's own length and direction ({@link
 * poseBoneEntriesForDrawn} keeps the base's length, which puts the next joint
 * past a foreshortened segment's painted end); `drawn` overrides the
 * direction of any bone it names, the length staying the skeleton's. Every
 * other bone keeps its base entry unless an ancestor moved: then it is placed
 * from its parent's new place — its base offset from the parent's origin,
 * the part along the parent stretched by the parent's length change and the
 * whole turned by the parent's turn (a chain's next link, or a `foot_r` at
 * the ankle, lands on the parent's new end) — with its base length, and the
 * parent's turn added to its direction unless it inherits no rotation, or
 * `drawn`'s direction when named. With no length change this is
 * {@link poseBoneEntriesForDrawn}'s rule for those bones.
 */
export function placeBoneEntriesForSkeleton(
  bones: readonly BoneEntry[],
  covered: ReadonlySet<string>,
  joints: ReadonlyArray<readonly [string, Pt, Pt]>,
  drawn: Readonly<Record<string, number>>,
): BoneEntry[] {
  const fromSkeleton = new Map<string, readonly [Pt, Pt]>();
  const problems: Problem[] = [];
  for (let i = 0; i < joints.length; i++) {
    const joint = Object.hasOwn(joints, i) ? joints[i] : undefined;
    if (!Array.isArray(joint) || !Object.hasOwn(joint, 0) || typeof joint[0] !== 'string') {
      problems.push({ code: 'CONFIG_POSE_KEYPOINTS', object: `skeleton joints[${i}]`, detail: 'requires an own bone name and two rig-pixel endpoints' });
      continue;
    }
    const [bone, a, b] = joint;
    if (!covered.has(bone) || fromSkeleton.has(bone)) continue;
    if (!Object.hasOwn(joint, 1) || !Object.hasOwn(joint, 2) || !isLimbPoint(a) || !isLimbPoint(b)) {
      problems.push({ code: 'CONFIG_POSE_KEYPOINTS', object: `skeleton joints[${i}] ("${bone}")`, detail: 'requires two own finite [x, y] endpoints in rig pixels' });
      continue;
    }
    fromSkeleton.set(bone, [a, b]);
  }
  refuseIfAny(problems);
  if (fromSkeleton.size === 0) return poseBoneEntriesForDrawn(bones, drawn);
  return poseBoneEntries(bones, drawn, fromSkeleton);
}

interface Pose {
  at: Pt;
  end: Pt | null;
  theta: number;
  length: number;
}

const degrees = (dx: number, dy: number): number => (Math.atan2(-dy, dx) * 180) / Math.PI;
const radians = (angle: number): number => (angle * Math.PI) / 180;

function poseBoneEntries(
  bones: readonly BoneEntry[],
  drawn: Readonly<Record<string, number>>,
  skeleton: ReadonlyMap<string, readonly [Pt, Pt]> | null,
): BoneEntry[] {
  const base = new Map([...declaredBonePlaces(bones)].map(([name, node]) => {
    const dx = node.end === null ? 0 : node.end[0] - node.at[0];
    const dy = node.end === null ? 0 : node.end[1] - node.at[1];
    const length = edgeLength(dx, dy);
    return [name, { ...node, theta: node.end === null ? 0 : degrees(dx, dy), length }] as const;
  }));
  const problems: Problem[] = [];
  for (const [name, value] of Object.entries(drawn)) {
    if (!Number.isFinite(value) || !Number.isFinite(radians(value))) problems.push({ code: 'CONFIG_FIELD_TYPE', object: `drawn.${name}`, detail: 'requires a finite world angle representable in radians' });
  }
  for (const [name, node] of base) {
    if (!Number.isFinite(node.length)) problems.push({ code: 'CONFIG_FIELD_TYPE', object: `config.bones ("${name}")`, detail: 'the origin and tip must give a finite rig-pixel span' });
    if (node.parent !== ROOT_BONE && !base.has(node.parent)) {
      problems.push({ code: 'CONFIG_NAME_RESOLVES', object: `config.bones ("${name}").parent`, detail: `names "${node.parent}", which is not a declared bone or "${ROOT_BONE}"` });
    }
  }
  refuseIfAny(problems);

  const posed = new Map<string, Pose>();
  const place = (name: string): void => {
    const node = base.get(name)!;
    const angle = Object.hasOwn(drawn, name) ? drawn[name] : undefined;
    const sk = skeleton?.get(name);
    let at: Pt = [node.at[0], node.at[1]];
    let theta = node.theta;
    let length = node.length;
    if (sk !== undefined) {
      at = [sk[0][0], sk[0][1]];
      length = edgeLength(sk[1][0] - sk[0][0], sk[1][1] - sk[0][1]);
      theta = angle ?? degrees(sk[1][0] - sk[0][0], sk[1][1] - sk[0][1]);
    } else {
      let turn = 0;
      const parent = base.get(node.parent);
      if (parent !== undefined) {
        const newParent = posed.get(node.parent)!;
        turn = newParent.theta - parent.theta;
        const dx = node.at[0] - parent.at[0];
        const dy = node.at[1] - parent.at[1];
        let ox = dx, oy = dy;
        // The skeleton route stretches the offset along the parent's base axis.
        if (skeleton !== null) {
          const stretch = parent.length > 0 ? newParent.length / parent.length : 1;
          const ux = Math.cos(radians(parent.theta));
          const uy = -Math.sin(radians(parent.theta));
          const along = (dx * ux + dy * uy) * (stretch - 1);
          ox += along * ux;
          oy += along * uy;
        }
        const cos = Math.cos(radians(turn));
        const sin = Math.sin(radians(turn));
        at = [newParent.at[0] + ox * cos + oy * sin, newParent.at[1] - ox * sin + oy * cos];
      }
      const inheritsRot = node.inherit !== 'noRotationOrReflection' && node.inherit !== 'onlyTranslation';
      theta = angle ?? node.theta + (inheritsRot ? turn : 0);
    }
    let end: Pt | null = null;
    if (node.end !== null) {
      end = sk !== undefined && angle === undefined
        ? [sk[1][0], sk[1][1]]
        : [at[0] + length * Math.cos(radians(theta)), at[1] - length * Math.sin(radians(theta))];
    }
    if (!isLimbPoint(at) || (end !== null && !isLimbPoint(end)) || !Number.isFinite(length) || !Number.isFinite(theta)) {
      throw new PartsError([{ code: 'CONFIG_FIELD_TYPE', object: `posed bone "${name}"`, detail: 'requires finite rig-pixel geometry from the supplied bones and alternate pose' }]);
    }
    posed.set(name, { at, end, theta, length });
  };

  // Resolve parents before their children, even when an in-process caller supplies a different entry order.
  for (const name of base.keys()) {
    if (posed.has(name)) continue;
    const path = new Set<string>();
    for (let next = name; base.has(next) && !posed.has(next); next = base.get(next)!.parent) {
      if (path.has(next)) {
        throw new PartsError([{ code: 'CONFIG_NAME_RESOLVES', object: `config.bones ("${next}").parent`, detail: `the parent chain through ${[...path].map(n => `"${n}"`).join(', ')} returns to "${next}"; an acyclic parent chain is required` }]);
      }
      path.add(next);
    }
    for (const next of [...path].reverse()) place(next);
  }
  return bones.map((b): BoneEntry => {
    if ('chain' in b) {
      const points = b.points.map((_, k): Pt => {
        const { at } = posed.get(`${b.chain}${k}`)!;
        return [at[0], at[1]];
      });
      const last = posed.get(`${b.chain}${b.points.length - 1}`)!;
      const tip: Pt = last.end === null ? [b.tip[0], b.tip[1]] : [last.end[0], last.end[1]];
      return { ...b, points, tip };
    }
    const { at, end } = posed.get(b.name)!;
    return { ...b, at: [at[0], at[1]], ...(b.tip === undefined || end === null ? {} : { tip: [end[0], end[1]] }) };
  });
}
