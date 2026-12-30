import { type BoneEntry, type Segment } from './config.ts';
import { PartsError } from './errors.ts';
import { type PartRecord } from './parts.ts';
import { dilate } from './raster/morph.ts';
import { type Mask } from './raster/types.ts';
import { pyFixed, pyInt, pyRound } from './pyfmt.ts';
import { type RigJoint, type RigJoints } from './keypoints.ts';
import { type Segment as WeightSegment } from './weights.ts';
import { KEYPOINT_NAMES, type KeypointName } from './skeleton.ts';
import { edgeLength } from './length.ts';
import { jointLine, type JointLine, limbRun, nearestLimb, nearestOnLine, offLineFigure, type Pt } from './limbs.ts';
import { linePixels } from './paintcheck.ts';
import { splitFrom, rowsAny, bandX, or, rnd, isOn, union } from './propose-measure.ts';
import { type LimbJointOffArtFinding } from './propose-lint.ts';
import type { PartSet } from './propose.ts';

// ---------------------------------------------------------------------------
// external keypoints (issue #75)
// ---------------------------------------------------------------------------

/**
 * The trunk's line (issue #243), from the neck bone's origin to the hip's, when a joint placed either end: `u` is
 * its unit direction, down the trunk, and `v` the unit across it, `u` turned a quarter (`[u_y, -u_x]`). An upright
 * trunk's `u` is `[0, 1]` and its `v` `[1, 0]`, the screen's y and x, which is what the vertical drafts read: each
 * trunk segment is that draft with "down the screen" read as "along `u`" and "across the screen" as "along `v`".
 * `null` when the two ends are one point: a line through one point has no direction.
 */
interface TrunkLine {
  u: [number, number];
  v: [number, number];
}

export function trunkLineOf(neck: readonly [number, number], hip: readonly [number, number]): TrunkLine | null {
  const dx = hip[0] - neck[0];
  const dy = hip[1] - neck[1];
  const len = edgeLength(dx, dy);
  if (len === 0) return null;
  const u: [number, number] = [dx / len, dy / len];
  return { u, v: [u[1], -u[0]] };
}

/** The point `k` px from `p` along the unit direction `d`. */
export function along(p: readonly [number, number], d: readonly [number, number], k: number): [number, number] {
  return [p[0] + k * d[0], p[1] + k * d[1]];
}

/**
 * The extent of a part's art along the unit direction `d`, measured from `o`: the least and the greatest
 * projection onto `d` of its opaque pixels, each taken as the unit square it covers. An axis-aligned box tight on
 * its art therefore projects onto `[1, 0]` as its own left and right edges and onto `[0, 1]` as its top and bottom,
 * the values the vertical drafts read off the box. A part with no opaque pixel is read as its box.
 */
export function artExtent(mask: Mask, p: PartRecord, o: readonly [number, number], d: readonly [number, number]): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let y = Math.max(0, p.y); y < Math.min(mask.height, p.y + p.h); y++) {
    for (let x = Math.max(0, p.x); x < Math.min(mask.width, p.x + p.w); x++) {
      if (mask.data[y * mask.width + x] !== 1) continue;
      const t = (x - o[0]) * d[0] + (y - o[1]) * d[1];
      if (t < lo) lo = t;
      if (t > hi) hi = t;
    }
  }
  const w = lo === Infinity ? p.w : 1;
  const h = lo === Infinity ? p.h : 1;
  if (lo === Infinity) lo = hi = (p.x - o[0]) * d[0] + (p.y - o[1]) * d[1];
  return [lo + Math.min(0, d[0]) * w + Math.min(0, d[1]) * h, hi + Math.max(0, d[0]) * w + Math.max(0, d[1]) * h];
}

/**
 * How far a wrist joint may lie from a handwear part's art and still be on
 * it: the LINT's own tolerance, the part's mask dilated this many px each way
 * (a `2 * 15 + 1` square). `propose --wrist-snap <px>` (issue #199) extends
 * it for a wrist on no part; it never narrows it.
 */
export const WRIST_ON_PART_PX = 15;

/**
 * One arm placed from joints: its side (the subject's), its three joints in
 * rig px, the handwear part whose art holds its wrist, and `snap` — `null`
 * when the wrist is within {@link WRIST_ON_PART_PX} of that part's art, else
 * the distance `--wrist-snap` bound it across.
 */
/**
 * The `inherit` a drafted foot bone takes (issue #349): the shin's position and not its rotation or reflection, so
 * the shoe keeps its setup angle while the leg is posed — the mode `FEET_STAY_LEVEL` names (issue #348). The
 * proposer drafts it; which mode a foot takes stays the author's.
 */
export const FOOT_INHERIT = 'noRotationOrReflection';

interface JointArm {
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

/**
 * The distance from the pixel holding `at` (truncated, as {@link isOn} reads
 * it) to the nearest pixel of `m`'s art by the larger of the x and y gaps
 * (Chebyshev) — the measure of the dilation that holds a wrist within
 * {@link WRIST_ON_PART_PX}, so a wrist this far off its part is on the part's
 * mask dilated `2 * d + 1`. Infinity on a mask with no art.
 */
export function artDistance(m: Mask, at: readonly [number, number]): number {
  const xi = pyInt(at[0]);
  const yi = pyInt(at[1]);
  let best = Infinity;
  for (let y = 0; y < m.height; y++) {
    const dy = Math.abs(y - yi);
    if (dy >= best) continue;
    for (let x = 0; x < m.width; x++) {
      if (m.data[y * m.width + x] !== 1) continue;
      const d = Math.max(dy, Math.abs(x - xi));
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * The arms the sleeve chains are placed from, or why the sleeve rule places
 * them instead. An arm is complete when its shoulder, elbow and wrist all
 * have a position (and the shoulder and elbow are two points); a handwear
 * part carries an arm when the wrist lies on its art within the LINT's own
 * tolerance (the mask dilated 15 px each way). The joints are used only when
 * every complete arm's wrist is on exactly one part and every handwear part
 * carries one: a part left to the rule beside parts placed from joints would
 * be read by two rules at once. Sides come from the joints, not from the eye
 * axis, so a figure seen from behind or lying across the axis is paired by
 * where its wrists are. Issue #458: when pre-separated `handwear-r` and
 * `handwear-l` parts cross so that `<s>_wrist` lies on the opaque art of its
 * own side's `handwear-<s>` part and also within 15 px of the opposite side's
 * `handwear-<other>` part, it resolves to its own side's part.
 *
 * Issue #199: a wrist on no part within that tolerance is measured to every
 * part by the same Chebyshev distance ({@link artDistance}). With
 * `wristSnap` (an integer above {@link WRIST_ON_PART_PX}, the CLI's to hold)
 * it is bound to the one nearest part when that part is at most `wristSnap`
 * px away; two parts tied nearest bind neither, as a wrist on two parts
 * does not.
 *
 * Issue #491: when a hanging arm's wrist keypoint falls outside its handwear
 * layer's mask (`elbow[1] > shoulder[1]`, `wrist[1] > elbow[1]`, the elbow lies
 * within {@link WRIST_ON_PART_PX} of that side's handwear part, and the part's
 * bottom extent `bot - 3` reaches at least {@link WRIST_ON_PART_PX} below the
 * elbow — e.g. when a skin-coloured wrist read lands on a light skirt or top
 * layer below a hanging sleeve), the arm binds its handwear part with its
 * chain tip placed at the layer's bottom extent `[bandX(mask, bot - 6), bot - 3]`
 * so `limbs.arm_<s>` cuts at the elbow from the limb chain (`PROPOSE_WRIST_OFF_LAYER`).
 * Otherwise the why names the nearest part and its distance, the tolerance
 * that would have bound it.
 */
export function armsFromJoints(
  P: PartSet,
  hw: readonly PartRecord[],
  joints: RigJoints,
  wristSnap: number | null,
  chainRule = true,
): { arms: JointArm[] | null; why: string | null } {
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
  const near = new Map(hw.map((p) => [p, dilate(armAlpha.get(p) as Mask, 2 * WRIST_ON_PART_PX + 1)]));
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
        if (bot !== undefined && a.elbow[1] > a.shoulder[1] && a.wrist[1] > a.elbow[1] && bot - 3 - a.elbow[1] >= WRIST_ON_PART_PX) {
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
    const reach = wristSnap === null ? `--wrist-snap ${Math.max(d, WRIST_ON_PART_PX + 1)} would bind it` : `beyond --wrist-snap ${wristSnap}`;
    const nearestIs =
      nearest.length === 1
        ? `the nearest is ${nearest[0].name}, ${d} px from its art ${gap} (${reach})`
        : `the nearest are ${nearest.map((p) => p.name).join(' and ')}, each ${d} px from its art ${gap}, so no tolerance says which`;
    return { arms: null, why: `${a.side}_wrist at ${fmtAt(a.wrist)} lies on the art of no handwear part within ${WRIST_ON_PART_PX} px, so it does not say which sleeve it ends; ${nearestIs}` };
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
/**
 * Issue #517: the ankles of `legs` (each bound to the footwear part `feet[i]`) that lie on none of their leg's art
 * within 1 px along the joint line, read as assemble's cap reads it (`cutLimbs` in `src/assemble.ts`): the line
 * through the ankle across the shin bone's direction (knee -> ankle; the foot bone has no tip), the art each leg's
 * polyline (hip, knee, ankle, as the bones round them) owns by {@link nearestLimb} among the legs taking the same part,
 * in the legwear part and in its footwear part, alpha above {@link OPAQUE_ALPHA_ABOVE}. Empty when every ankle is on it.
 */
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

/**
 * Issue #518: a mesh's `segments` resolved to lines on the bones `bones` declares, as the rig stage resolves them
 * (`src/rig.ts`): a chain's name to each of its links, from the link's origin to the next link's or the tip; a single
 * bone to its origin and tip; an explicit `[bone, from, to]` as written. A name with no line resolves to nothing — the
 * rig stage names it (`RIG_SEGMENT_DEFINED`, `RIG_NAME_RESOLVES`).
 */
export function meshSegmentsOf(bones: readonly BoneEntry[], segments: readonly Segment[]): WeightSegment[] {
  const out: WeightSegment[] = [];
  for (const sp of segments) {
    if (typeof sp !== 'string') {
      out.push({ bone: sp[0], a: [sp[1][0], sp[1][1]], b: [sp[2][0], sp[2][1]] });
      continue;
    }
    const chain = bones.find((e) => 'chain' in e && e.chain === sp);
    if (chain !== undefined && 'chain' in chain) {
      chain.points.forEach((q, k) => {
        const end = k + 1 < chain.points.length ? chain.points[k + 1] : chain.tip;
        out.push({ bone: `${sp}${k}`, a: [q[0], q[1]], b: [end[0], end[1]] });
      });
      continue;
    }
    const link = bones.flatMap((e) => ('chain' in e ? e.points.map((q, k) => ({ name: `${e.chain}${k}`, a: q, b: k + 1 < e.points.length ? e.points[k + 1] : e.tip })) : []));
    const l = link.find((x) => x.name === sp);
    if (l !== undefined) {
      out.push({ bone: sp, a: [l.a[0], l.a[1]], b: [l.b[0], l.b[1]] });
      continue;
    }
    const single = bones.find((e) => !('chain' in e) && e.name === sp);
    if (single !== undefined && !('chain' in single) && single.tip !== undefined) out.push({ bone: sp, a: [single.at[0], single.at[1]], b: [single.tip[0], single.tip[1]] });
  }
  return out;
}

interface LegChain {
  chain: string;
  side: 'r' | 'l';
  hip: [number, number];
  knee: [number, number];
  ankle: [number, number];
  part: PartRecord;
}

/**
 * The leg chains a keypoint file drafts for the legwear parts, or why none
 * is drafted (issue #241) — the sleeve's {@link armsFromJoints} for the legs.
 * A leg is complete when its hip, knee and ankle all have a position and the
 * hip and knee are two points; a legwear part carries a leg when the ankle
 * lies on its art within the LINT's own tolerance ({@link WRIST_ON_PART_PX}).
 * The joints are used only when every complete leg's ankle is on exactly one
 * part and every legwear part carries one, as for the sleeves; when a leg is
 * complete and they are not, `why` says so. With no complete leg nothing is
 * drafted and `why` is `null`: the proposal is the one written before the
 * rule existed.
 *
 * Every bound leg gets its own chain, `leg_<side>`, and becomes a limb
 * (issue #349): a part carrying both legs is split between the two limbs by
 * the cut itself (each pixel to the leg whose bones pass nearest it), so the
 * single midpoint chain the mesh needed when the legs touched (issue #241) is
 * not drafted. Each part gets one note saying which and why.
 */
export function legsFromJoints(P: PartSet, lw: readonly PartRecord[], joints: RigJoints): { chains: LegChain[] | null; notes: string[]; why: string | null } {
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
  const near = new Map(lw.map((p) => [p, dilate(P.alpha(p), 2 * WRIST_ON_PART_PX + 1)]));
  const bound: Array<(typeof complete)[number] & { part: PartRecord }> = [];
  for (const g of complete) {
    const on = lw.filter((p) => isOn(near.get(p) as Mask, g.ankle[0], g.ankle[1]));
    if (on.length !== 1) {
      const where = on.length === 0 ? `the art of no legwear part within ${WRIST_ON_PART_PX} px` : `the art of ${on.length} legwear parts (${on.map((p) => p.name).join(', ')})`;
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

/**
 * The figure layer (issue #577): a figure of one material — a wooden
 * mannequin, a statue, a robot of one finish — reaches See-through as one
 * garment, so no `handwear-*` or `legwear` part carries its limbs and the
 * sleeve and leg rules above draft none. With joints, a limb whose tagged
 * route has **no part** (no handwear part over 500 px for an arm, no legwear
 * part over 500 px for a leg — the floors those rules read) and whose three
 * joints are all given (the completeness {@link armsFromJoints} and
 * {@link legsFromJoints} read) is drafted from the figure layer when one
 * exists:
 *
 * - **the candidates** are the `topwear` parts over 500 px (no cut piece)
 *   whose art holds, within {@link WRIST_ON_PART_PX} px by the larger of the
 *   x and y gaps (the tolerance the two rules bind a wrist or an ankle by),
 *   the origins of `hip`, `chest` and `neck` — the trunk limb's bones — and
 *   every joint of every limb to draft; and, when both legs are drafted, whose
 *   art breaks on the line from `r_knee` to `l_knee` and on the line from
 *   `r_ankle` to `l_ankle` (the reading `PAINTING_LEGS_APART` makes, sampled
 *   by `linePixels`): a garment hung over both legs is one column there, and
 *   would be split into legs it does not have. Only `topwear`: `bottomwear`
 *   would split a skirt into legs, and the head run's tags carry the head;
 * - **and on the art at every cut** (issue #629): the trunk's at `chest` and
 *   `neck`, each arm's at its elbow, each leg's at its knee, read by
 *   assemble's own test (`ASSEMBLE_LIMB_JOINT_ON_ART`, {@link limbRun} on the
 *   joint line) — the 15 px above does not put a joint line on the art;
 * - **not a part a cloth recipe names** (issue #631, `clothNamed`: part name
 *   to the field naming it): it keeps the recipe's mesh, and a note says so;
 *   when only such parts hold the joints, `PROPOSE_FIGURE_LAYER` refuses them
 *   by name — cut into limbs, the recipe's trees would move no artwork;
 * - **one candidate** is the figure layer;
 * - **several**: the one with the most opaque px in the
 *   `(2 x WRIST_ON_PART_PX + 1)`-square about each of those points, summed (the
 *   square the tolerance reads), and two or more tied at the most are refused
 *   by name, `PROPOSE_FIGURE_LAYER` — nothing says which is the figure;
 * - **none**, with some topwear part over 500 px: `part` is null and the note
 *   names, for each, the first point it misses; with no topwear part over
 *   500 px, `null` — nothing is said, and the proposal is the one before the
 *   rule existed.
 *
 * `null` too when no limb qualifies: then no line here runs.
 */
export function figureLayerOf(
  P: PartSet,
  hw: readonly PartRecord[],
  lw: readonly PartRecord[],
  joints: RigJoints,
  trunk: { hip: [number, number]; chest: [number, number]; neck: [number, number] },
  clothNamed: ReadonlyMap<string, string>,
): { part: PartRecord | null; arms: boolean; legs: boolean; note: string; cloth: string[] } | null {
  const J = joints.joints;
  const given = (a: KeypointName, b: KeypointName, c: KeypointName): boolean => {
    const p = J[a].at;
    const q = J[b].at;
    return p !== null && q !== null && J[c].at !== null && !(p[0] === q[0] && p[1] === q[1]);
  };
  const armSides = hw.length > 0 ? [] : (['r', 'l'] as const).filter((s) => given(`${s}_shoulder`, `${s}_elbow`, `${s}_wrist`));
  const legSides = lw.length > 0 ? [] : (['r', 'l'] as const).filter((s) => given(`${s}_hip`, `${s}_knee`, `${s}_ankle`));
  if (armSides.length === 0 && legSides.length === 0) return null;
  const tw = P.byTag('topwear').filter((p) => p.opaque_px > 500);
  if (tw.length === 0) return null;
  const limbNames = [...armSides.map((s) => `arm_${s}`), ...legSides.map((s) => `leg_${s}`)];
  const points: Array<[string, [number, number]]> = [
    ['the hip bone', trunk.hip],
    ['the chest bone', trunk.chest],
    ['the neck bone', trunk.neck],
    ...armSides.flatMap((s) => ([`${s}_shoulder`, `${s}_elbow`, `${s}_wrist`] as const).map((n): [string, [number, number]] => [n, J[n].at as [number, number]])),
    ...legSides.flatMap((s) => ([`${s}_hip`, `${s}_knee`, `${s}_ankle`] as const).map((n): [string, [number, number]] => [n, J[n].at as [number, number]])),
  ];
  const lack = legSides.length > 0 ? [armSides.length > 0 ? 'no handwear part' : null, 'no legwear part'] : ['no handwear part'];
  const why = `${lack.filter((x): x is string => x !== null).join(' and ')} ${lack.filter((x) => x !== null).length === 1 ? 'is' : 'are'} over 500 px`;
  const pairs: Array<[KeypointName, KeypointName]> = legSides.length === 2 ? [['r_knee', 'l_knee'], ['r_ankle', 'l_ankle']] : [];
  const misses = (p: PartRecord): string | null => {
    const m = P.alpha(p);
    const near = dilate(m, 2 * WRIST_ON_PART_PX + 1);
    const off = points.find(([, q]) => !isOn(near, q[0], q[1]));
    if (off !== undefined) return `${p.name} holds no art within ${WRIST_ON_PART_PX} px of ${off[0]} at ${fmtAt(off[1])}`;
    for (const [a, b] of pairs) {
      if (linePixels(J[a].at as [number, number], J[b].at as [number, number], P.W, P.H).every(([x, y]) => m.data[y * P.W + x] === 1)) {
        return `${p.name}'s art does not break on the line from ${a} to ${b}: the legs are one column there, as a garment over both legs is`;
      }
    }
    return cutOffArt(p);
  };
  // Issue #629: each cut the draft would make on the layer — the trunk's at chest and neck, each arm's at its elbow,
  // each leg's at its knee — read as assemble's cap reads it (`cutLimbs`, src/assemble.ts): the joint line through the
  // lower bone's origin ({@link jointLine}), and the run of the limb's own art along it within 1 px ({@link limbRun}),
  // each pixel the limb's whose polyline passes nearest it ({@link nearestLimb}), the limbs in the order the draft
  // writes them. The points above lying within 15 px of the art does not put the joint line on it.
  const cutOffArt = (p: PartRecord): string | null => {
    const m = P.alpha(p);
    const box = [0, 0, P.W - 1, P.H - 1] as const;
    const arms = armSides.length > 0 ? (armsFromJoints(P, [p], joints, null, false).arms ?? []) : [];
    const legs = legSides.length > 0 ? (legsFromJoints(P, [p], joints).chains ?? []) : [];
    const [h, c, n] = [rnd(trunk.hip), rnd(trunk.chest), rnd(trunk.neck)];
    const limbs: Array<{ limb: string; poly: Pt[]; cuts: Array<{ joint: string; line: JointLine | null }> }> = [
      { limb: 'trunk', poly: [h, c, n], cuts: [{ joint: 'chest', line: jointLine(h, c, n) }, { joint: 'neck', line: jointLine(c, n, null) }] },
      ...arms.map((a) => {
        const [s, e, t] = [rnd(a.shoulder), rnd(a.elbow), rnd(a.tip)];
        return { limb: `arm_${a.side}`, poly: [s, e, t], cuts: [{ joint: `${a.side}_elbow`, line: jointLine(s, e, t) }] };
      }),
      ...legs.map((g) => {
        const [hp, k, an] = [rnd(g.hip), rnd(g.knee), rnd(g.ankle)];
        return { limb: `leg_${g.side}`, poly: [hp, k, an], cuts: [{ joint: `${g.side}_knee`, line: jointLine(hp, k, an) }] };
      }),
    ];
    const polys = limbs.map((l) => l.poly);
    for (const [i, l] of limbs.entries()) {
      const art = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < P.W && y < P.H && m.data[y * P.W + x] === 1 && nearestLimb(polys, x, y) === i;
      for (const { joint, line } of l.cuts) {
        // A cut with no joint line is assemble's ASSEMBLE_LIMB_JOINT, named there; this reads only where the line is.
        if (line === null || limbRun(line, art, box) !== null) continue;
        return `${p.name}'s art is not on the ${joint} cut of ${l.limb}: the joint at [${line.at.join(', ')}] lies on none of ${l.limb}'s art within 1 px along its joint line (${offLineFigure(nearestOnLine(line, art, box))}), where assemble refuses the cut (ASSEMBLE_LIMB_JOINT_ON_ART)`;
      }
    }
    return null;
  };
  const read = tw.map((p) => ({ p, miss: misses(p) }));
  const what = `every joint of ${limbNames.join(', ')} and the origins of hip, chest and neck`;
  // Issue #631: a part a cloth recipe names explicitly is that recipe's mesh; a limb takes every pixel of its part, so as
  // the figure layer its mesh would be dropped and the recipe's trees would control no artwork. It is no candidate.
  const named = read.filter((r) => r.miss === null && clothNamed.has(r.p.name)).map((r) => r.p);
  const holds = read.filter((r) => r.miss === null && !clothNamed.has(r.p.name)).map((r) => r.p);
  const recipeOf = (p: PartRecord): string => clothNamed.get(p.name) as string;
  if (named.length > 0 && holds.length === 0) {
    throw new PartsError([
      {
        code: 'PROPOSE_FIGURE_LAYER',
        object: `${named.length === 1 ? 'part' : 'parts'} ${named.map((p) => `"${p.name}"`).join(', ')} (topwear)`,
        detail: `${why}, and only ${named.length === 1 ? 'it holds' : 'they hold'} within ${WRIST_ON_PART_PX} px ${what}, but ${named.map((p) => `${recipeOf(p)} names "${p.name}"`).join(' and ')}: a cloth recipe's part keeps the recipe's mesh, and a limb takes every pixel of its part, so cut into limbs the recipe's trees would control no artwork (issue #631); a figure layer no cloth recipe names is required — give the arms and legs their own handwear and legwear layers, or take the part out of the recipe`,
      },
    ]);
  }
  const cloth = named.map(
    (p) =>
      `${p.name} (${p.from}): not the figure layer, though its art holds within ${WRIST_ON_PART_PX} px ${what} — ${recipeOf(p)} names it, so it keeps the cloth recipe's mesh: a limb takes every pixel of its part, and cut into limbs the recipe's trees would control no artwork (issue #631)`,
  );
  if (holds.length === 0) {
    return {
      cloth,
      part: null,
      arms: false,
      legs: false,
      note: `figure layer: ${why}, and no topwear part over 500 px holds within ${WRIST_ON_PART_PX} px ${what} (${read.map((r) => r.miss as string).join('; ')}), so ${limbNames.join(', ')} ${limbNames.length === 1 ? 'is' : 'are'} not drafted from one layer (issue #577)`,
    };
  }
  const half = WRIST_ON_PART_PX;
  const held = (p: PartRecord): number => {
    const m = P.alpha(p);
    let n = 0;
    for (const [, q] of points) {
      const cx = pyInt(q[0]);
      const cy = pyInt(q[1]);
      for (let y = Math.max(0, cy - half); y <= Math.min(P.H - 1, cy + half); y++) for (let x = Math.max(0, cx - half); x <= Math.min(P.W - 1, cx + half); x++) n += m.data[y * P.W + x];
    }
    return n;
  };
  const scored = holds.map((p) => ({ p, n: held(p) })).sort((a, b) => b.n - a.n);
  const top = scored.filter((c) => c.n === scored[0].n);
  if (top.length > 1) {
    throw new PartsError([
      {
        code: 'PROPOSE_FIGURE_LAYER',
        object: `parts ${top.map((c) => `"${c.p.name}"`).join(', ')} (topwear)`,
        detail: `${why}, and each of these holds within ${WRIST_ON_PART_PX} px ${what}, with ${top[0].n} opaque px in the ${2 * half + 1}x${2 * half + 1} squares about those points; one figure layer is required — nothing says which of them is the figure, so leave the others out of assemble.plan, or give the arms and legs their own handwear and legwear layers`,
      },
    ]);
  }
  const fig = scored[0].p;
  const over = scored.length > 1 ? `; of the ${scored.length} topwear parts that hold them it has the most opaque px in the ${2 * half + 1}x${2 * half + 1} squares about those points, ${scored.map((c) => `${c.p.name} ${c.n}`).join(', ')}` : '';
  return {
    cloth,
    part: fig,
    arms: armSides.length > 0,
    legs: legSides.length > 0,
    note: `${fig.name} (${fig.from}): the figure layer — ${why}, and its art holds within ${WRIST_ON_PART_PX} px ${what}${over}; limbs trunk (trunk_hip on hip, trunk_chest on chest, trunk_neck on neck, cut at the chest's and the neck's origins) and ${limbNames.join(', ')} split it between them by the cut, each pixel to the limb whose bones pass nearest it — the rule one legwear part holding both legs is split by (issue #577)`,
  };
}

/** A rig-px point as the notes and LINT lines print it: one decimal place. */
export function fmtAt(p: readonly [number, number]): string {
  return `[${pyFixed(p[0], 1)}, ${pyFixed(p[1], 1)}]`;
}

/** How a joint is said: its state, where (rig px) when given, and the producer's score when it carries one. */
export function said(n: KeypointName, j: RigJoint): string {
  const score = j.score === null ? '' : ` (score ${JSON.stringify(j.score)}, the producer's)`;
  if (j.at === null) return j.state === 'occluded' ? `${n} occluded with no position${score}` : `${n} missing${j.listed ? '' : ' (not listed)'}${score}`;
  return `${n} ${j.state} at ${fmtAt(j.at)}${score}`;
}

/** What a used joint was used as: given, or the producer's estimate. */
export function usedAs(j: RigJoint): string {
  return j.state === 'observed' ? 'used as given' : "used as the producer's estimate";
}

interface JointNoteFacts {
  neckRule: string;
  hipRule: string;
  /** The ends the chest was placed half way between, when either is a joint. */
  chest: { neck: [number, number]; hip: [number, number] } | null;
  sleeveRule: string;
  armWhy: string | null;
  clothSleeves: ReadonlySet<'r' | 'l'>;
  arms: JointArm[] | null;
  /** Issue #577: the figure layer the arms and legs were split from, or `null`: then every arm is on a handwear part. */
  figure: PartRecord | null;
  /** The leg chains drafted (issue #241), or `null` when none was: then no line here names a leg joint. */
  legs: LegChain[] | null;
  /** `propose --wrist-snap`, or `null` without it. */
  wristSnap: number | null;
  eyes: ReadonlyArray<{ bone: string; part: string; at: [number, number] } | null>;
}

/**
 * The notes `--keypoints` adds, after every note the rules wrote: a header
 * naming the file's person, source and map; one line per joint the proposer
 * could use — used as given for bone X, used as the producer's estimate for
 * bone X, or a rule placing bone X in its stead, with the rule named; the
 * distance from an eye joint to an eye bone measured off its eyewhite, with
 * no bar; and one line naming every other joint and its state, so no joint
 * is left unsaid and none is shown as anything it is not.
 */
export function jointNotes(joints: RigJoints, f: JointNoteFacts): string[] {
  const J = joints.joints;
  const out: string[] = [];
  const [w, h] = joints.painting;
  const [W, H] = joints.rig;
  out.push(
    `keypoints: person "${joints.person}" from ${JSON.stringify(joints.source)}, painting ${w}x${h} px to the ${W}x${H} rig by the overlay's map (x * ${W}/${w}, y * ${H}/${h}); ` +
      'a joint with a position places its bone in place of the rule, a joint without one leaves the bone to its rule, and no bone is authored from a joint that no rule places',
  );
  const told = new Set<KeypointName>();
  const tell = (n: KeypointName, line: string): void => {
    told.add(n);
    out.push(line);
  };
  tell('neck', J.neck.at !== null ? `${said('neck', J.neck)}: ${usedAs(J.neck)} for bone neck` : `${said('neck', J.neck)}: the rule "${f.neckRule}" placed bone neck instead`);
  const hipsGiven = J.r_hip.at !== null && J.l_hip.at !== null;
  for (const [n, other] of [
    ['r_hip', 'l_hip'],
    ['l_hip', 'r_hip'],
  ] as const) {
    if (hipsGiven) tell(n, `${said(n, J[n])}: ${usedAs(J[n])} for bone hip, the midpoint of r_hip and l_hip — a point between two joints, not a joint`);
    else if (J[n].at !== null) tell(n, `${said(n, J[n])}: not used — bone hip is the midpoint of r_hip and l_hip, and ${other} has no position; the rule "${f.hipRule}" placed bone hip instead`);
    else tell(n, `${said(n, J[n])}: the rule "${f.hipRule}" placed bone hip instead`);
  }
  if (f.chest !== null) out.push(`chest: its rule, half way from neck to hip, taken along the line from neck ${fmtAt(f.chest.neck)} to hip ${fmtAt(f.chest.hip)} rather than down the screen`);
  const standIn = f.sleeveRule === '' ? 'no handwear part is over 500 px, so no sleeve chain is placed' : `${f.sleeveRule} stands in`;
  for (const s of ['r', 'l'] as const) {
    if (f.clothSleeves.has(s)) {
      const elbow = `${s}_elbow` as const;
      tell(elbow, `${said(elbow, J[elbow])}: ${usedAs(J[elbow])} for the sleeve recipe's original root row`);
      for (const joint of [`${s}_shoulder`, `${s}_wrist`] as const) {
        tell(joint, `${said(joint, J[joint])}: the sleeve recipe reads the elbow and the carrier's opaque rows`);
      }
      continue;
    }
    const arm = f.arms?.find((a) => a.side === s) ?? null;
    for (const [joint, role] of [
      [`${s}_shoulder`, 'link 0'],
      [`${s}_elbow`, 'link 1'],
      [`${s}_wrist`, 'the tip'],
    ] as const) {
      const j = J[joint];
      if (arm !== null && arm.offLayer !== null && joint === `${s}_wrist`) {
        const landed =
          arm.offLayer.landedOn.length > 0
            ? `, on ${arm.offLayer.landedOn.map((p) => `${p.name} (${p.from})`).join(', ')}`
            : '';
        tell(
          joint,
          `${said(joint, j)}: not used — ${s}_wrist at ${fmtAt(arm.wrist)} lies outside ${arm.part.name} (${arm.part.from})'s mask (${arm.offLayer.distance} px from its art by the larger of the x and y gaps${landed}); chain sleeve_${s}'s tip is placed at ${arm.part.name}'s bottom extent [${arm.tip[0]}, ${arm.tip[1]}] instead`,
        );
        continue;
      }
      const on =
        arm === null
          ? ''
          : arm.offLayer !== null
            ? `the elbow lies on ${arm.part.name}; ${s}_wrist lies outside ${arm.part.name}'s mask, so sleeve_${s}'s tip is ${arm.part.name}'s bottom extent [${arm.tip[0]}, ${arm.tip[1]}]`
            : arm.snap === null
              ? `the wrist lies on ${arm.part.name}`
              : `the wrist is bound to ${arm.part.name} by --wrist-snap`;
      if (arm !== null) tell(joint, `${said(joint, j)}: ${usedAs(j)} for chain sleeve_${s}, ${role} (${on})`);
      else if (j.at !== null && f.armWhy !== null) tell(joint, `${said(joint, j)}: not used — ${f.armWhy}; ${standIn}`);
      else if (j.at !== null) tell(joint, `${said(joint, j)}: not used — ${standIn}`);
      else tell(joint, `${said(joint, j)}: ${standIn}`);
    }
    // Issue #199: which wrist the declared tolerance bound, to which part, and how far.
    if (arm !== null && arm.snap !== null) {
      out.push(
        `wrist snap: ${s}_wrist at ${fmtAt(arm.wrist)} lies on no handwear part within ${WRIST_ON_PART_PX} px; --wrist-snap ${f.wristSnap} bound it to ${arm.part.name}, the nearest, ${arm.snap} px from its art by the larger of the x and y gaps`,
      );
    }
    // Issue #491: when the wrist keypoint lies outside the arm layer's mask, name the wrist, the arm layer, where it
    // landed, the chain tip at the layer's bottom extent, and the chain-derived elbow cut position.
    if (arm !== null && arm.offLayer !== null) {
      const landed =
        arm.offLayer.landedOn.length > 0
          ? `, on ${arm.offLayer.landedOn.map((p) => `${p.name} (${p.from})`).join(', ')}`
          : '';
      out.push(
        `PROPOSE_WRIST_OFF_LAYER: ${s}_wrist at ${fmtAt(arm.wrist)} lies outside ${arm.part.name} (${arm.part.from})'s mask (${arm.offLayer.distance} px from its art by the larger of the x and y gaps${landed}); chain sleeve_${s} places its tip at ${arm.part.name}'s bottom extent [${arm.tip[0]}, ${arm.tip[1]}] instead of ${s}_wrist, and limb arm_${s} places the elbow cut at [${pyRound(arm.elbow[0])}, ${pyRound(arm.elbow[1])}] (${fmtAt(arm.elbow)}) from the limb chain (${s}_shoulder [${pyRound(arm.shoulder[0])}, ${pyRound(arm.shoulder[1])}] -> ${s}_elbow [${pyRound(arm.elbow[0])}, ${pyRound(arm.elbow[1])}] -> [${arm.tip[0]}, ${arm.tip[1]}])`,
      );
    }
  }
  // Issue #199: two chains on one part are said, not left to share its mesh unremarked.
  const both = f.arms !== null && f.arms.length === 2 && f.arms[0].part === f.arms[1].part && f.arms[0].part !== f.figure ? f.arms[0].part.name : null;
  if (both !== null) {
    out.push(
      `one handwear part holds both wrists: r_wrist and l_wrist both end on ${both}, so limbs arm_r and arm_l both take it, and the cut gives each pixel to the arm whose bones pass nearest it; ` +
        `where the arms touch or cross in its art that split is a line no painting draws — to draw it yourself, cut one sleeve out of ${both} with an assemble.cuts entry (a polygon round it) and name the piece as that arm's from`,
    );
  }
  // Issue #241: the knees and ankles a leg chain was drafted from, and the hips as its first link.
  for (const c of f.legs ?? []) {
    const on = `the ankle lies on ${c.part.name}`;
    out.push(`chain leg_${c.side}: link 0 is the ${c.side}_hip joint, ${fmtAt(c.hip)}`);
    for (const [joint, role] of [
      [`${c.side}_knee`, 'link 1'],
      [`${c.side}_ankle`, 'the tip'],
    ] as const) {
      tell(joint, `${said(joint, J[joint])}: ${usedAs(J[joint])} for chain leg_${c.side}, ${role} (${on})`);
    }
  }
  (['r', 'l'] as const).forEach((s, i) => {
    const n = `${s}_eye` as const;
    const j = J[n];
    if (j.at === null) return;
    const e = f.eyes[i];
    if (e === null) tell(n, `${said(n, j)}: no bone takes it — an eye bone comes only from an eyewhite part`);
    else tell(n, `${said(n, j)}: bone ${e.bone} is measured off ${e.part} (its box centre ${fmtAt(e.at)}) and is not moved; the joint is ${pyFixed(edgeLength(j.at[0] - e.at[0], j.at[1] - e.at[1]), 1)} px from it`);
  });
  const rest = KEYPOINT_NAMES.filter((n) => !told.has(n));
  if (rest.length > 0) out.push(`no rule reads ${rest.map((n) => said(n, J[n])).join(', ')} — no bone is authored from them`);
  return out;
}
