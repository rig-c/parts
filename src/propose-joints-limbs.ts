import { PartsError } from './errors.ts';
import type { RigJoints } from './keypoints.ts';
import { jointLine, limbRun, nearestLimb, nearestOnLine, type Pt } from './limbs.ts';
import type { PartRecord } from './parts.ts';
import type { PartSet } from './propose.ts';
import type { LimbJointOffArtFinding } from './propose-lint.ts';
import { artDistance, fmtAt } from './propose-joints-geometry.ts';
import { bandX, isOn, or, rnd, rowsAny, splitFrom, union } from './propose-measure.ts';
import { pyRound } from './pyfmt.ts';
import { dilate } from './raster/morph.ts';
import type { Mask } from './raster/types.ts';

/**
 * One arm placed from joints: its side (the subject's), its three joints in
 * rig px, the handwear part whose art holds its wrist, and `snap` — `null`
 * when the wrist is within the built-in wrist tolerance of that part's art, else
 * the distance `--wrist-snap` bound it across.
 */
export interface JointArm {
  side: 'r' | 'l';
  shoulder: [number, number];
  elbow: [number, number];
  wrist: [number, number];
  tip: [number, number];
  tipFallback: string | undefined;
  part: PartRecord;
  snap: number | null;
  offLayer: {
    distance: number;
    landedOn: readonly PartRecord[];
  } | null;
}

export function armsFromJoints(
  P: PartSet,
  hw: readonly PartRecord[],
  joints: RigJoints,
  wristSnap: number | null,
  chainRule: boolean,
  wristOnPartPx: number,
): { arms: JointArm[] | null; why: string | null } {
  if (wristSnap !== null && (!Number.isInteger(wristSnap) || wristSnap <= wristOnPartPx)) {
    throw new PartsError([{
      code: 'PROPOSE_WRIST_SNAP',
      object: '--wrist-snap',
      detail: `is ${wristSnap}; a finite whole-pixel tolerance above ${wristOnPartPx} is required`,
    }]);
  }
  const complete: Array<Omit<JointArm, 'tip' | 'tipFallback' | 'part' | 'snap' | 'offLayer'>> = [];
  const gaps: string[] = [];
  for (const s of ['r', 'l'] as const) {
    const sh = joints.joints[`${s}_shoulder`].at;
    const el = joints.joints[`${s}_elbow`].at;
    const wr = joints.joints[`${s}_wrist`].at;
    if (sh === null || el === null || wr === null) {
      const absent = [sh === null ? `${s}_shoulder` : null, el === null ? `${s}_elbow` : null, wr === null ? `${s}_wrist` : null].filter((n): n is string => n !== null);
      gaps.push(`${absent.join(', ')} ${absent.length === 1 ? 'has' : 'have'} no position`);
    } else if (sh[0] === el[0] && sh[1] === el[1]) gaps.push(`${s}_shoulder and ${s}_elbow are one point, so the upper arm has no direction`);
    else complete.push({ side: s, shoulder: sh, elbow: el, wrist: wr });
  }
  if (complete.length === 0) return { arms: null, why: `no arm has its shoulder, elbow and wrist all given (${gaps.join('; ')})` };
  const armAlpha = new Map(
    hw.map((p) => {
      const tag = splitFrom(p.from)[1];
      const side = tag === 'handwear-r' ? 'r' : tag === 'handwear-l' ? 'l' : null;
      let m = P.alpha(p);
      if (side !== null) {
        for (const h of P.byTag(`hand-${side}`)) m = union(m, P.alpha(h));
      }
      return [p, m] as const;
    }),
  );
  const near = new Map(hw.map((p) => [p, dilate(armAlpha.get(p) as Mask, 2 * wristOnPartPx + 1)]));
  const arms: JointArm[] = [];
  for (const a of complete) {
    const raw = hw.filter((p) => isOn(near.get(p) as Mask, a.wrist[0], a.wrist[1]));
    const ownTag = `handwear-${a.side}`;
    const oppTag = `handwear-${a.side === 'r' ? 'l' : 'r'}`;
    const own =
      raw.length > 1 &&
      raw.every((p) => {
        const t = splitFrom(p.from)[1];
        return t === ownTag || t === oppTag;
      })
        ? raw.filter((p) => splitFrom(p.from)[1] === ownTag && isOn(armAlpha.get(p) as Mask, a.wrist[0], a.wrist[1]))
        : [];
    const on = own.length === 1 ? own : raw;
    if (on.length > 1) return { arms: null, why: `${a.side}_wrist at ${fmtAt(a.wrist)} lies on the art of ${on.length} handwear parts (${on.map((p) => p.name).join(', ')}), so it does not say which sleeve it ends` };
    if (on.length === 1) {
      arms.push({ ...a, tip: a.wrist, tipFallback: undefined, part: on[0], snap: null, offLayer: null });
      continue;
    }
    const far = hw.map((p) => ({ p, d: artDistance(armAlpha.get(p) as Mask, a.wrist) }));
    const d = Math.min(...far.map((q) => q.d));
    const nearest = far.filter((q) => q.d === d).map((q) => q.p);
    if (wristSnap !== null && d <= wristSnap && nearest.length === 1) {
      arms.push({ ...a, tip: a.wrist, tipFallback: undefined, part: nearest[0], snap: d, offLayer: null });
      continue;
    }
    if (chainRule) {
      const byTag = hw.filter((p) => splitFrom(p.from)[1] === ownTag);
      const byElbow = hw.filter((p) => isOn(near.get(p) as Mask, a.elbow[0], a.elbow[1]));
      const sidePart =
        byTag.length === 1 && isOn(near.get(byTag[0]) as Mask, a.elbow[0], a.elbow[1])
          ? byTag[0]
          : byElbow.length === 1
            ? byElbow[0]
            : null;
      if (sidePart !== null) {
        const m = armAlpha.get(sidePart) as Mask;
        const ys = rowsAny(m);
        const bot = ys[ys.length - 1];
        if (bot !== undefined && a.elbow[1] > a.shoulder[1] && a.wrist[1] > a.elbow[1] && bot - 3 - a.elbow[1] >= wristOnPartPx) {
          const bx = bandX(m, bot - 6);
          const tipX = or(bx, a.elbow[0]);
          const tipFallback = bx === null || bx === 0 ? `no art in the band: the ${a.side}_elbow joint's x` : undefined;
          const tip: [number, number] = [pyRound(tipX), bot - 3];
          const landedOn = P.layered().filter((p) => p !== sidePart && isOn(P.alpha(p), a.wrist[0], a.wrist[1]));
          const partDist = artDistance(m, a.wrist);
          arms.push({ ...a, tip, tipFallback, part: sidePart, snap: null, offLayer: { distance: partDist, landedOn } });
          continue;
        }
      }
    }
    const gap = 'by the larger of the x and y gaps';
    const reach = wristSnap === null ? `--wrist-snap ${Math.max(d, wristOnPartPx + 1)} would bind it` : `beyond --wrist-snap ${wristSnap}`;
    const nearestIs =
      nearest.length === 1
        ? `the nearest is ${nearest[0].name}, ${d} px from its art ${gap} (${reach})`
        : `the nearest are ${nearest.map((p) => p.name).join(' and ')}, each ${d} px from its art ${gap}, so no tolerance says which`;
    return { arms: null, why: `${a.side}_wrist at ${fmtAt(a.wrist)} lies on the art of no handwear part within ${wristOnPartPx} px, so it does not say which sleeve it ends; ${nearestIs}` };
  }
  const idle = hw.filter((p) => !arms.some((a) => a.part === p));
  if (idle.length > 0) {
    const why = gaps.length > 0 ? ` (${gaps.join('; ')})` : '';
    return { arms: null, why: `${idle.map((p) => p.name).join(', ')} ${idle.length === 1 ? 'carries' : 'carry'} the wrist of no arm whose three joints are given${why}` };
  }
  return { arms, why: null };
}

/**
 * One leg chain drafted from joints (issue #241): its name, the side whose
 * joints it runs through, its two links and tip in rig px, and the legwear
 * part its limb takes (issue #349).
 */
export interface LegChain {
  chain: string;
  side: 'r' | 'l';
  hip: [number, number];
  knee: [number, number];
  ankle: [number, number];
  part: PartRecord;
}

export function legsFromJoints(P: PartSet, lw: readonly PartRecord[], joints: RigJoints, wristOnPartPx: number): { chains: LegChain[] | null; notes: string[]; why: string | null } {
  const complete: Array<{ side: 'r' | 'l'; hip: [number, number]; knee: [number, number]; ankle: [number, number] }> = [];
  const gaps: string[] = [];
  for (const s of ['r', 'l'] as const) {
    const hp = joints.joints[`${s}_hip`].at;
    const kn = joints.joints[`${s}_knee`].at;
    const an = joints.joints[`${s}_ankle`].at;
    if (hp === null || kn === null || an === null) {
      const absent = [hp === null ? `${s}_hip` : null, kn === null ? `${s}_knee` : null, an === null ? `${s}_ankle` : null].filter((n): n is string => n !== null);
      gaps.push(`${absent.join(', ')} ${absent.length === 1 ? 'has' : 'have'} no position`);
    } else if (hp[0] === kn[0] && hp[1] === kn[1]) gaps.push(`${s}_hip and ${s}_knee are one point, so the thigh has no direction`);
    else complete.push({ side: s, hip: hp, knee: kn, ankle: an });
  }
  // No complete leg is the file before this rule existed: nothing is said, and the part stays the trunk rule's.
  if (complete.length === 0) return { chains: null, notes: [], why: null };
  const near = new Map(lw.map((p) => [p, dilate(P.alpha(p), 2 * wristOnPartPx + 1)]));
  const bound: Array<(typeof complete)[number] & { part: PartRecord }> = [];
  for (const g of complete) {
    const on = lw.filter((p) => isOn(near.get(p) as Mask, g.ankle[0], g.ankle[1]));
    if (on.length !== 1) {
      const where = on.length === 0 ? `the art of no legwear part within ${wristOnPartPx} px` : `the art of ${on.length} legwear parts (${on.map((p) => p.name).join(', ')})`;
      return { chains: null, notes: [], why: `${g.side}_ankle at ${fmtAt(g.ankle)} lies on ${where}, so it does not say which part its leg is` };
    }
    bound.push({ ...g, part: on[0] });
  }
  const idle = lw.filter((p) => !bound.some((g) => g.part === p));
  if (idle.length > 0) {
    const why = gaps.length > 0 ? ` (${gaps.join('; ')})` : '';
    return { chains: null, notes: [], why: `${idle.map((p) => p.name).join(', ')} ${idle.length === 1 ? 'carries' : 'carry'} the ankle of no leg whose three joints are given${why}` };
  }
  const chains: LegChain[] = [];
  const notes: string[] = [];
  const still = 'no idle track is written for it: the chain is drafted whatever the pose, and whether the legs move is the scene\'s to key or drive';
  for (const p of lw) {
    const on = bound.filter((g) => g.part === p);
    if (on.length === 1) {
      const g = on[0];
      chains.push({ chain: `leg_${g.side}`, side: g.side, hip: g.hip, knee: g.knee, ankle: g.ankle, part: p });
      const other = g.side === 'r' ? 'l' : 'r';
      const lack = complete.some((q) => q.side === other) ? `${other}_ankle lies on another part` : gaps.join('; ');
      notes.push(`${p.name} (${p.from}): one leg chain, leg_${g.side}, hip -> knee -> ankle from the ${g.side} joints — ${g.side}_ankle lies on its art and no ${other} leg is bound to it (${lack}); ${still}`);
      continue;
    }
    // Issue #349: two legs on one part are two limbs; the cut gives each pixel to the leg whose bones pass nearest it,
    // so the legs need not be painted apart, and no midpoint chain stands for both.
    for (const g of on) chains.push({ chain: `leg_${g.side}`, side: g.side, hip: g.hip, knee: g.knee, ankle: g.ankle, part: p });
    notes.push(
      `${p.name} (${p.from}): one chain per leg, leg_r and leg_l — both ankles lie on its art; each runs hip -> knee -> ankle from its side's joints, the two limbs split the part between them (each pixel to the leg whose bones pass nearest it), and ${still}`,
    );
  }
  return { chains, notes, why: null };
}

export function anklesOffArt(P: PartSet, legs: readonly LegChain[], feet: readonly PartRecord[]): LimbJointOffArtFinding[] {
  const polys = legs.map((c) => [rnd(c.hip), rnd(c.knee), rnd(c.ankle)] as Pt[]);
  const box = [0, 0, P.W - 1, P.H - 1] as const;
  const out: LimbJointOffArtFinding[] = [];
  legs.forEach((c, i) => {
    const line = jointLine(rnd(c.knee), rnd(c.ankle), null);
    if (line === null) return;
    const takers = (part: PartRecord, of: (k: number) => PartRecord): number[] => legs.map((_, k) => k).filter((k) => of(k).name === part.name);
    const owned = (part: PartRecord, of: (k: number) => PartRecord): ((x: number, y: number) => boolean) => {
      const m = P.alpha(part);
      const ks = takers(part, of);
      const lines = ks.map((k) => polys[k]);
      return (x, y) => m.data[y * P.W + x] === 1 && ks[ks.length === 1 ? 0 : nearestLimb(lines, x, y)] === i;
    };
    const onLeg = owned(c.part, (k) => legs[k].part);
    const onFoot = owned(feet[i], (k) => feet[k]);
    const art = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < P.W && y < P.H && (onLeg(x, y) || onFoot(x, y));
    if (limbRun(line, art, box) !== null) return;
    out.push({ kind: 'limb-joint-off-art', side: c.side, limb: `leg_${c.side}`, keypoint: `${c.side}_ankle`, part: `foot_${c.side}`, from: feet[i].name, link: `leg_${c.side}1`, at: rnd(c.ankle), nearest: nearestOnLine(line, art, box) });
  });
  return out;
}
