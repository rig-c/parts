import type { Limb } from './config.ts';
import type { RigJoints } from './keypoints.ts';
import { offLineFigure } from './limbs.ts';
import type { PartRecord } from './parts.ts';
import { dilate } from './raster/morph.ts';
import type { Mask } from './raster/types.ts';
import type { KeypointName } from './skeleton.ts';
import { type BasisJoint, type DraftContext, type Placement, placement } from './propose-basis.ts';
import { anklesOffArt, artDistance, fmtAt, FOOT_INHERIT, legsFromJoints, usedAs, WRIST_ON_PART_PX } from './propose-joints.ts';
import type { LimbJointOffArtFinding } from './propose-lint.ts';
import { isOn } from './propose-measure.ts';

interface LegDraft extends Pick<DraftContext, 'P' | 'C' | 'B' | 'bones' | 'regions' | 'notes'> {
  joints: RigJoints | undefined;
  lwTagged: readonly PartRecord[];
  figPart: PartRecord | null;
  figure: { legs: boolean } | null;
  jointRef: (name: KeypointName) => BasisJoint;
  consumed: Set<string>;
  limbs: Record<string, Limb>;
  jointsOffArt: LimbJointOffArtFinding[];
}

/** Draft leg chains and their rigid cuts, measuring the separate footwear route when present. */
export function draftLegs({
  P, joints, lwTagged, figPart, figure, jointRef, C, B, bones, regions, consumed, limbs, notes, jointsOffArt,
}: LegDraft) {
  // ---- legs (issue #241)
  // Only with joints: a legwear part whose art holds the ankle of a leg whose hip, knee and ankle are all given is
  // meshed on a leg chain hip -> knee, tip at the ankle; without them no line below runs, and the part stays the
  // region the trunk rule gives it, its note unchanged. No idle track is written for a leg chain: the chain is
  // drafted whatever the pose, and a standing figure's legs are planted — whether they move is the scene's.
  const lw = lwTagged;
  // Issue #577: the figure layer's legs are the leg rule's, on that one part; its note is the figure note above.
  const legPlan =
    joints !== undefined && lw.length > 0
      ? legsFromJoints(P, lw, joints)
      : figPart !== null && figure !== null && figure.legs
        ? { chains: legsFromJoints(P, [figPart], joints as RigJoints).chains, notes: [], why: null }
        : null;
  if (legPlan !== null && legPlan.chains !== null) {
    for (const c of legPlan.chains) {
      const J = (joints as RigJoints).joints;
      const used = (n: KeypointName): Placement => placement('joint', `the ${n} joint, ${usedAs(J[n])}`, { joints: [jointRef(n)] });
      C(c.chain, 'hip', [c.hip, c.knee], c.ankle, [used(`${c.side}_hip`), used(`${c.side}_knee`)], used(`${c.side}_ankle`));
    }
    // Issue #349: each leg is a limb — the thigh on link 0 and the shin on link 1, cut at the knee, and the foot below
    // the ankle on a bone of its own that does not take the shin's rotation, so the shoe stays level (issue #348). The
    // thigh rides its link alone: no hip stub pins it.
    const fw = P.byTag('footwear', undefined, true).filter((q) => q.opaque_px > 500);
    const nearFoot = new Map(fw.map((q) => [q, dilate(P.alpha(q), 2 * WRIST_ON_PART_PX + 1)]));
    // The feet are drafted only when every leg's ankle lies on exactly one footwear part: a shoe layer holding both
    // shoes split between one leg's foot and no other would hand that leg the other shoe.
    const legChains = legPlan.chains;
    const feetOn = legChains.map((c) => fw.filter((q) => isOn(nearFoot.get(q) as Mask, c.ankle[0], c.ankle[1])));
    // Issue #517: and only when every ankle lies on its leg's art along its joint line, as assemble reads it — or the
    // config drafted here is one assemble refuses by ASSEMBLE_LIMB_JOINT_ON_ART. An ankle off it is LINTed, not moved.
    const offArt = fw.length > 0 && feetOn.every((on) => on.length === 1) ? anklesOffArt(P, legChains, feetOn.map((on) => on[0])) : [];
    jointsOffArt.push(...offArt);
    const feetBound = fw.length > 0 && feetOn.every((on) => on.length === 1) && offArt.length === 0;
    legChains.forEach((c, ci) => {
      const s = c.side as 'r' | 'l';
      const J = (joints as RigJoints).joints;
      const segs: Limb['segments'] = [
        { part: `thigh_${s}`, from: c.part.name, bone: `leg_${s}0` },
        { part: `shin_${s}`, from: c.part.name, bone: `leg_${s}1`, joint: 'knee' },
      ];
      regions[`thigh_${s}`] = `leg_${s}0`;
      regions[`shin_${s}`] = `leg_${s}1`;
      consumed.add(c.part.name);
      const on = feetOn[ci];
      let foot = '';
      if (feetBound) {
        B(`foot_${s}`, `leg_${s}1`, c.ankle, placement('joint', `the ${s}_ankle joint, ${usedAs(J[`${s}_ankle`])}`, { joints: [jointRef(`${s}_ankle`)] }));
        (bones[bones.length - 1] as { inherit?: string }).inherit = FOOT_INHERIT;
        segs.push({ part: `foot_${s}`, from: on[0].name, bone: `foot_${s}`, joint: 'ankle' });
        regions[`foot_${s}`] = `foot_${s}`;
        consumed.add(on[0].name);
        foot = `, and foot_${s}, ${on[0].name}'s share below the ankle, on bone foot_${s} at the ${s}_ankle joint under leg_${s}1 with inherit "${FOOT_INHERIT}" — the shoe keeps its setup angle while the leg turns (FEET_STAY_LEVEL)`;
      } else if (offArt.length > 0) {
        foot = `; no foot segment: ${offArt.map((f) => `${f.keypoint} at ${fmtAt(f.at)} lies on none of leg_${f.side}'s art within 1 px along its joint line (${offLineFigure(f.nearest)})`).join('; ')}, so assemble could not size the ankle's cap — every leg's ankle must lie on its leg's art for the feet to be drafted, and ${offArt.length === 1 ? 'its' : 'their'} LINT line${offArt.length === 1 ? ' says' : 's say'} how far off; move the ankle keypoint onto the art and re-run propose`;
      } else if (fw.length > 0) {
        const where = (k: number): string => {
          const o = feetOn[k];
          const g = legChains[k];
          if (o.length > 1) return `${g.side}_ankle lies on the art of ${o.length} footwear parts (${o.map((q) => q.name).join(', ')})`;
          if (o.length === 1) return `${g.side}_ankle lies on ${o[0].name}`;
          const d = fw.map((q) => ({ q, d: artDistance(P.alpha(q), g.ankle) })).sort((a, b) => a.d - b.d)[0];
          return `${g.side}_ankle at ${fmtAt(g.ankle)} lies on the art of no footwear part over 500 px within ${WRIST_ON_PART_PX} px — the nearest is ${d.q.name}, ${d.d} px from its art by the larger of the x and y gaps`;
        };
        foot = `; no foot segment: every leg's ankle must lie on exactly one footwear part for the feet to be drafted, and ${legChains.map((_, k) => where(k)).join('; ')} — move the ankle joint onto the shoe, or write the foot segment and its bone in config by hand`;
      } else foot = '; no foot segment: no footwear part is over 500 px';
      limbs[`leg_${s}`] = { segments: segs };
      notes.push(`limb leg_${s}: ${c.part.name} (${c.part.from}) is cut at the ${s}_knee joint into thigh_${s} on leg_${s}0 and shin_${s} on leg_${s}1, each rigid on its link with weight 1${foot}; the shin carries a cap past the knee`);
    });
    notes.push(...legPlan.notes);
  } else if (legPlan !== null && legPlan.why !== null) {
    notes.push(`${lw.map((p) => p.name).join(', ')}: no leg chain — ${legPlan.why}; the trunk rule places ${lw.length === 1 ? 'it' : 'them'}`);
  }
  return legPlan;
}
