import { type BoneEntry, type CharacterConfig, type Point } from './config.ts';
import { ROOT_BONE } from './config-model.ts';
import { type BoneTransform, computeExactFrameTransforms, cropToSpineY, normaliseDegrees, toBoneLocal } from './coords.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { type RigBoneInherit } from '@rig-c/core/rig';
import { f32 } from '@rig-c/core/compile';
import { CONTROL_SUFFIX } from './motion.ts';
import { type PartsFile } from './parts.ts';
import { pyRound } from './round.ts';
import { type RigBone } from './rig-model.ts';

/**
 * The places a bone's rotation and every local offset (a bone's `x, y`, a
 * weight's bind `x, y`, a region's `x, y` and `rotation`) are written to.
 * The reference wrote offsets to 3, and could: its frames were never turned,
 * so an offset was a difference of two landmarks. Under a turned frame an
 * offset is that difference carried through a rotation, and 3 places would
 * move a world position by up to 0.0007 px — enough that turning it back
 * ({@link flattenRig}, to the reference's 3) would land a value on the other
 * side of a rounding step. Each offset is placed through its parent's frame
 * as written, so the errors do not add down a chain: every world position is
 * within 7.1e-7 of its landmark, and the round trip is exact unless a
 * landmark difference lies within that of a 3-place rounding step, which a
 * difference of whole and half pixels never does. An unturned frame writes
 * the same numbers it always wrote.
 */
export const OFFSET_PLACES = 6;

/** The places the reference wrote an offset to, which {@link flattenRig} gives back. */
export const FLAT_PLACES = 3;

/** {@link pyRound} to `n` places, with a negative zero written as 0. */
export function placed(v: number, n: number): number {
  const r = pyRound(v, n);
  return r === 0 ? 0 : r;
}

export function places(v: number): number {
  return placed(v, OFFSET_PLACES);
}

/**
 * The face bones that take the face's axis (issue #239): the bones `propose`
 * writes for the eyes, the brows and the mouth, which the blink and an
 * expression scale or translate. Read by name, as the blink's groups name
 * them; a config without one of them has nothing of that name to turn.
 */
export const FACE_BONES: readonly string[] = ['eye_r', 'eye_l', 'brow_r', 'brow_l', 'mouth'];

/** The eye line the face bones are turned to, or why there is none (issue #239). */
export interface FaceAxis {
  /** The eye line's angle in Spine degrees (counter-clockwise, y up), as written; null with no line. */
  degrees: number | null;
  /** The eyewhite parts that make the line exist, `eyewhite-r`'s first; fewer than two when they are what is missing. */
  parts: string[];
  /** The face bones turned to the line, in {@link FACE_BONES} order; empty with no line. */
  turned: string[];
  /** The face bones a `tip` of their own turns instead, in {@link FACE_BONES} order. */
  ownTip: string[];
  /** Why there is no line, or null. */
  none: string | null;
  /** The `invariants.axes` entry written for the line (issue #239, rig-c's `A51`), or null with the reason in {@link FaceAxis.noAxis}. */
  axis: RigAxis | null;
  /** Why no axes entry was written, or null when one was (or there is no line, which {@link FaceAxis.none} says). */
  noAxis: string | null;
  /** The `invariants.axes` entry holding the face bones whose own tip lies along the line within whole-pixel rounding (issue #258), or null when none does. */
  tipAxis: RigAxis | null;
  /** For each face bone whose own tip points further off the line than whole-pixel rounding allows, why it is not held (issue #258); in {@link FACE_BONES} order. */
  tipOff: string[];
  /** {@link HEAD_UP_BONE} as written (issue #250): its world rotation (the eye line + 90) and its length; null with the reason in {@link FaceAxis.headUpNone}, or with no line. */
  headUp: { rotation: number; length: number } | null;
  /** Why {@link HEAD_UP_BONE} was not written, when there is a line; null otherwise. */
  headUpNone: string | null;
}

/** One `invariants.axes` entry: rig-c's `RigAxis`, held by its gate rule `A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS` (2.40.0). */
export interface RigAxis {
  name: string;
  through: [string, string];
  bones: string[];
  tolerance: number;
}

/** The name of the face's `invariants.axes` entry. */
export const FACE_AXIS_NAME = 'face';

/**
 * The slotless bone the rig stage adds under `head` (issue #250): at head's origin, pointing along the face's up axis
 * (the eye line + 90 degrees), as long as the eye midpoint lies from head's origin along it. `head` keeps its own frame,
 * so no key on it or under it changes meaning; a rule that needs the head's frame (issue #249) reads this bone.
 */
export const HEAD_UP_BONE = 'head_up';

/** The name of the `invariants.axes` entry for the face bones whose own tip lies along the eye line (issue #258). */
export const FACE_TIPS_AXIS_NAME = 'face_tips';

/**
 * The most a bone's direction can sit off a line through whole-pixel
 * rounding of its tip alone (issue #258): a tip written in whole pixels is
 * within half a pixel in each coordinate, sqrt(2)/2 px, of the point on the
 * line it stands for, so at `length` px from the origin its direction is
 * within asin((sqrt(2)/2) / length) degrees. Null when the tip is closer than
 * sqrt(2)/2 px, where rounding alone can point it anywhere.
 */
export function tipRoundingBound(length: number): number | null {
  const s = Math.SQRT1_2 / length;
  return s >= 1 ? null : (Math.asin(s) * 180) / Math.PI;
}

/** One unit in the last place a rotation is written to ({@link OFFSET_PLACES}): the axes entry's tolerance stands this far above the gap it measures. */
const WRITTEN_UNIT = 10 ** -6;

/** Two directions' gap as lines, 0 to 90 degrees — rig-c's `lineGap` (A51), restated here because it is not on an entry this package imports. */
function lineGap(a: number, b: number): number {
  const d = (((a - b) % 180) + 180) % 180;
  return Math.min(d, 180 - d);
}

/** The bones the face's line runs through: rigc's A51 draws its line through their origins, and the face bones are turned to that same line. */
export const EYE_BONES: readonly [string, string] = ['eye_r', 'eye_l'];
export interface Bone {
  name: string;
  parent: string | null;
  x: number;
  y: number;
  /** config.bones' `inherit`, on the bone that hangs from the declared parent (issue #348); absent when none is declared. */
  inherit?: RigBoneInherit;
}
function same(a: Point, b: Point): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

export function pt(p: Point): string {
  return `[${p[0]}, ${p[1]}]`;
}

type Fail = (code: string, object: string, detail: string) => void;

export function collectBones(cfg: CharacterConfig, CX: number, H: number, fail: Fail) {
  const B = new Map<string, Bone>();
  B.set(ROOT_BONE, { name: ROOT_BONE, parent: null, x: CX, y: H });
  const tips = new Map<string, Point>();
  const child = new Map<string, Point>();
  const chains = new Map<string, string[]>();
  /** Each chain's points and tip, rig px, as declared (issue #188: the ribs are placed along them). */
  const chainLines = new Map<string, Point[]>();
  /** The single bones that state a `tip` (issue #239: each is turned towards it). */
  const singleTips = new Set<string>();
  // Direct callers can bypass checkBones. Check before Map.set loses a
  // duplicate or a parent cycle reaches the recursive setup walk.
  const checkPoint = (at: string, point: Point): void => {
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      fail('RIG_BONE_FINITE', at, `is ${pt(point)}; both coordinates must be finite`);
    }
  };
  const checkName = (at: string, name: string): void => {
    if (B.has(name)) fail('RIG_BONE_UNIQUE', at, `repeats bone "${name}"; each bone must be declared once`);
  };
  cfg.bones.forEach((e: BoneEntry, i) => {
    const at = `config.bones[${i}]`;
    if (!B.has(e.parent)) fail('RIG_BONE_PARENT', `${at}.parent`, `names "${e.parent}"; expected "${ROOT_BONE}" or a previously declared bone`);
    if (e.tip !== undefined) checkPoint(`${at}.tip`, e.tip);
    if ('chain' in e) {
      const names: string[] = [];
      const polyline = [...e.points, e.tip];
      if (e.points.length < 1) {
        fail('RIG_CHAIN_POINTS', `config.bones[${i}] chain "${e.chain}"`, `has ${e.points.length} point(s) and a tip; at least one point and a tip — 2 points — are required to make a link`);
      }
      for (let k = 0; k + 1 < polyline.length; k++) {
        if (same(polyline[k], polyline[k + 1])) {
          fail(
            'RIG_CHAIN_POINTS',
            `config.bones[${i}] chain "${e.chain}" link ${k}`,
            `runs from ${pt(polyline[k])} to ${k + 1 < e.points.length ? `points[${k + 1}]` : 'the tip'} ${pt(polyline[k + 1])}, the same point — the chain has fewer than 2 distinct points along that link, so the link has no direction to weight along; each link must end at a point other than its origin`,
          );
        }
      }
      e.points.forEach(([x, y], k) => {
        const n = `${e.chain}${k}`;
        checkName(`${at} link ${k}`, n);
        checkPoint(`${at}.points[${k}]`, [x, y]);
        const inherit = e.link_inherit?.[n];
        B.set(n, { name: n, parent: k === 0 ? e.parent : names[names.length - 1], x, y, ...(inherit === undefined ? {} : { inherit }) });
        if (names.length > 0) child.set(names[names.length - 1], [x, y]);
        names.push(n);
      });
      if (names.length > 0) tips.set(names[names.length - 1], [e.tip[0], e.tip[1]]);
      chains.set(e.chain, names);
      chainLines.set(e.chain, polyline);
    } else {
      checkName(`${at}.name`, e.name);
      checkPoint(`${at}.at`, e.at);
      B.set(e.name, { name: e.name, parent: e.parent, x: e.at[0], y: e.at[1], ...(e.inherit === undefined ? {} : { inherit: e.inherit }) });
      if (e.tip !== undefined) {
        if (same(e.at, e.tip)) {
          fail(
            'RIG_TIP_DISTINCT',
            `config.bones[${i}] "${e.name}".tip`,
            `is ${pt(e.tip)}, the bone's own origin; a bone is turned from its origin towards its tip (issue #239), and a tip on the origin has no direction — give a tip other than ${pt(e.at)}, or leave the tip out`,
          );
        }
        tips.set(e.name, [e.tip[0], e.tip[1]]);
        singleTips.add(e.name);
      }
    }
  });
  return { B, tips, child, chains, chainLines, singleTips };
}

// Parents first: a depth-first walk over the table in insertion order, each
// bone after its parent — which puts every control directly above its bone.
export const orderParentsFirst = <T extends { name: string; parent?: string | null }>(table: ReadonlyMap<string, T>): T[] => {
  const out: T[] = [];
  const done = new Set<string>();
  const visit = (n: string): void => {
    if (done.has(n)) return;
    const b = table.get(n);
    if (b === undefined) return;
    if (b.parent !== null && b.parent !== undefined) visit(b.parent);
    done.add(n);
    out.push(b);
  };
  for (const n of table.keys()) visit(n);
  return out;
};

export function setupFrames(
  cfg: CharacterConfig, parts: PartsFile, table: ReturnType<typeof collectBones>,
  controls: readonly string[], eyeLine: typeof import('./rig.ts').eyeLine,
) {
  const { B, tips, child, chains, singleTips } = table;
  const [W, H] = parts.rig_size;
  const CX = W / 2;
  const bl = cfg.motion.blink;
  const problems: Problem[] = [];
  const fail: Fail = (code, object, detail) => { problems.push({ code, object, detail }); };
  const ordered = orderParentsFirst(B);

  const spineX = (x: number): number => x - CX;
  const spineY = (y: number): number => cropToSpineY(y, H);

  // ---- direction: every chain link points along its chain (issue #73) ----
  // From the link's origin to the next link's, the last link to the chain's
  // tip, in Spine's axes; a link's control (same origin) points the same way.
  const aim = new Map<string, { rotation: number; length: number }>();
  for (const links of chains.values()) {
    for (const l of links) {
      const b = B.get(l) as Bone;
      const end = (child.get(l) ?? tips.get(l)) as Point;
      const dx = spineX(end[0]) - spineX(b.x);
      const dy = spineY(end[1]) - spineY(b.y);
      const a = { rotation: (Math.atan2(dy, dx) * 180) / Math.PI, length: pyRound(Math.sqrt(dx * dx + dy * dy), 3) };
      aim.set(l, a);
      if (controls.includes(l)) aim.set(`${l}${CONTROL_SUFFIX}`, a);
    }
  }
  // A single bone with a tip points at it the same way, and its control with it (issue #239).
  for (const n of singleTips) {
    const b = B.get(n) as Bone;
    const end = tips.get(n) as Point;
    const dx = spineX(end[0]) - spineX(b.x);
    const dy = spineY(end[1]) - spineY(b.y);
    const a = { rotation: (Math.atan2(dy, dx) * 180) / Math.PI, length: pyRound(Math.sqrt(dx * dx + dy * dy), 3) };
    aim.set(n, a);
    if (controls.includes(n)) aim.set(`${n}${CONTROL_SUFFIX}`, a);
  }
  // ---- the face's axis (issue #239) --------------------------------------
  // Each face bone config.bones declares as a single bone with no tip of its own stands on the eye line, and its
  // control with it; a bone under a face-framed bone that nothing else turns keeps that frame.
  const eyeAt = new Map<string, Point>();
  for (const e of cfg.bones) if (!('chain' in e) && (EYE_BONES as readonly string[]).includes(e.name)) eyeAt.set(e.name, [e.at[0], e.at[1]]);
  const line = eyeLine(parts, eyeAt);
  const declared = FACE_BONES.filter((n) => cfg.bones.some((e) => !('chain' in e) && e.name === n));
  const faceAxis: FaceAxis = {
    degrees: line.degrees,
    parts: line.parts,
    turned: line.degrees === null ? [] : declared.filter((n) => !singleTips.has(n)),
    ownTip: declared.filter((n) => singleTips.has(n)),
    none: line.degrees === null ? line.none : null,
    axis: null,
    noAxis: null,
    tipAxis: null,
    tipOff: [],
    headUp: null,
    headUpNone: null,
  };
  const faceTurn = new Map<string, number>();
  for (const n of faceAxis.turned) {
    faceTurn.set(n, line.degrees as number);
    if (controls.includes(n)) faceTurn.set(`${n}${CONTROL_SUFFIX}`, line.degrees as number);
  }
  const faceRoots = new Set(declared.flatMap((n) => (controls.includes(n) ? [n, `${n}${CONTROL_SUFFIX}`] : [n])));
  // Each bone's local rotation turns it from its parent's world rotation to
  // the one it should have: its chain's direction, or 0 for every other bone,
  // so a named bone under a chain link is turned back upright. `turn` is the
  // world rotation as written, the sum of the written local rotations down the
  // tree. Each local offset is the bone's origin carried into its parent's
  // setup frame as written, through rigc's inverse (`src/coords.ts`).
  const turn = new Map<string, number>();
  /** The bones whose frame is the face's (issue #239): the face bones, their controls, and what hangs under them unturned. */
  const faceFramed = new Set<string>();
  const bones: RigBone[] = [];
  const placedByName = new Map<string, RigBone>();
  const parentFrames = new Map<string, BoneTransform>();
  // Only a name-keyed table guarantees that no later declaration shadows a frame.
  let usesAliases = false;
  for (const [name, bone] of B) {
    if (name !== bone.name) usesAliases = true;
  }
  const pushBone = (bone: RigBone): void => {
    bones.push(bone);
    placedByName.set(bone.name, bone);
  };
  const posePrefix = (name: string): RigBone[] => {
    if (usesAliases) return bones;
    // Core poses a bone from its ancestors alone, using the same written offsets.
    const ancestors: RigBone[] = [];
    let bone = placedByName.get(name);
    while (bone !== undefined) {
      ancestors.push(bone);
      bone = bone.parent ? placedByName.get(bone.parent) : undefined;
    }
    return ancestors.reverse();
  };
  const parentFrame = (name: string): BoneTransform => {
    if (usesAliases) return computeExactFrameTransforms(bones).get(name) as BoneTransform;
    const cached = parentFrames.get(name);
    if (cached !== undefined) return cached;
    const frame = computeExactFrameTransforms(posePrefix(name)).get(name) as BoneTransform;
    parentFrames.set(name, frame);
    return frame;
  };
  for (const b of ordered) {
    if (b.parent === null) {
      pushBone({ name: b.name, x: 0, y: 0 });
      turn.set(b.name, 0);
      continue;
    }
    const up = turn.get(b.parent) as number;
    const a = aim.get(b.name);
    const inherits = a === undefined && !faceRoots.has(b.name) && faceFramed.has(b.parent);
    if (faceRoots.has(b.name) || inherits) faceFramed.add(b.name);
    const target = a?.rotation ?? faceTurn.get(b.name) ?? (inherits ? up : 0);
    const frame = parentFrame(b.parent);
    const [x, y] = toBoneLocal(frame, spineX(b.x), spineY(b.y));
    if (b.inherit === undefined) {
      const rotation = places(normaliseDegrees(target - up));
      turn.set(b.name, places(up + rotation));
      pushBone({ name: b.name, parent: b.parent, ...(a === undefined ? {} : { length: a.length }), ...(a !== undefined || rotation !== 0 ? { rotation } : {}), x: places(x), y: places(y) });
      continue;
    }
    // Issue #348: where rig-c's poser puts the bone with no rotation of its own, under its declared mode — the
    // parent's turn under `normal` and the two scale modes, 0 where the mode drops the parent's rotation — and the
    // turn from there to the target; its world turn is then read back off the same poser, not summed.
    const placedAt = { name: b.name, parent: b.parent, x: places(x), y: places(y), inherit: b.inherit };
    const ancestors = posePrefix(b.parent);
    const posed = (r: number): BoneTransform => computeExactFrameTransforms([...ancestors, { ...placedAt, rotation: r }]).get(b.name) as BoneTransform;
    const rotation = places(normaliseDegrees(target - normaliseDegrees(posed(0).worldRotation)));
    turn.set(b.name, places(normaliseDegrees(posed(rotation).worldRotation)));
    pushBone({ name: b.name, parent: b.parent, ...(a === undefined ? {} : { length: a.length }), ...(a !== undefined || rotation !== 0 ? { rotation } : {}), x: places(x), y: places(y), inherit: b.inherit });
  }
  // ---- the head's up axis (issue #250) ----------------------------------
  // `head` keeps its frame, so every key on it and under it — the idle, the blink's brow drop, an authored
  // animation's scale or translate — means what it meant. The face's frame is carried by one slotless bone under it,
  // {@link HEAD_UP_BONE}, at head's origin, turned to the eye line's angle + 90 (the same line, {@link eyeLine}) and
  // as long as the eye midpoint lies from head's origin along that axis: derived from the three bones the config
  // writes, so it moves with them. A rule that needs the head's frame reads it here; nothing binds to it or keys it.
  const headEntry = cfg.bones.find((e) => !('chain' in e) && e.name === 'head');
  if (line.degrees !== null && headEntry !== undefined && !('chain' in headEntry)) {
    const up = line.degrees + 90;
    const [eR, eL] = EYE_BONES.map((n) => eyeAt.get(n) as Point);
    const mid: Point = [(eR[0] + eL[0]) / 2, (eR[1] + eL[1]) / 2];
    const h = B.get('head') as Bone;
    const ux = Math.cos((up * Math.PI) / 180);
    const uy = Math.sin((up * Math.PI) / 180);
    const reach = (spineX(mid[0]) - spineX(h.x)) * ux + (spineY(mid[1]) - spineY(h.y)) * uy;
    if (reach <= 0) {
      faceAxis.headUpNone = `the eye midpoint ${pt(mid)} lies ${pyRound(-reach, 3)} px below head's origin ${pt([h.x, h.y])} along the face's up axis, so ${HEAD_UP_BONE} would have no length toward the crown; not written`;
    } else {
      const parentTurn = turn.get('head') as number;
      const rotation = places(normaliseDegrees(up - parentTurn));
      const length = pyRound(reach, 3);
      bones.push({ name: HEAD_UP_BONE, parent: 'head', length, rotation, x: 0, y: 0 });
      faceAxis.headUp = { rotation: places(parentTurn + rotation), length };
    }
  } else if (line.degrees !== null) faceAxis.headUpNone = 'config.bones declares no single bone "head" for it to hang from';

  const world = computeExactFrameTransforms(bones);

  // ---- the face's axes entry (issue #239, rig-c 2.40.0's A51) -------------
  // The gate draws its line through the eye bones' setup origins, and the face bones were turned to the line through
  // the same two origins as the config writes them ({@link eyeLine}); what separates the two is only how the numbers
  // are stored. So the tolerance is measured, not chosen: the largest gap, as lines, between the line through
  // eye_r -> eye_l and any listed bone's world x axis, in the setup frames of the bones as rigc emits them (each x, y
  // and rotation through rig-c's own `f32`, the float32 the skeleton stores — 36.869898 is stored 1.6e-6 degrees off,
  // more than a 6-place unit), rounded up to the places a rotation is written to, plus one unit of that last place —
  // the float floor of the emitted rig, to the precision this stage writes. A bone turned further off is A51's.
  // Issue #258: a face bone with its own tip is the author's statement of its axis (#239) and is not turned here, but
  // a tip written to lie along the eye line is held too, in an entry of its own ({@link FACE_TIPS_AXIS_NAME}), so the
  // turned bones' entry keeps its float floor. Which tips are meant to lie along the line is read, not chosen: a tip
  // written in whole pixels sits at most half a pixel off in each coordinate, sqrt(2)/2 px, from the point of the line
  // it stands for, so its direction can sit up to asin((sqrt(2)/2) / length) degrees off the line through rounding
  // alone ({@link tipRoundingBound}); a tip within that bone's own bound is held, its entry's tolerance measured as the
  // turned bones' is, and a tip further off is an axis of its own, said by name in faceAxis.tipOff, never silent.
  if (line.degrees !== null && (faceAxis.turned.length > 0 || faceAxis.ownTip.length > 0)) {
    const through: [string, string] = [EYE_BONES[0], EYE_BONES[1]];
    const emitted = computeExactFrameTransforms(
      bones.map((bn) => ({ ...bn, x: f32(bn.x), y: f32(bn.y), ...(bn.rotation === undefined ? {} : { rotation: f32(bn.rotation) }) })),
    );
    const [a, b] = through.map((n) => emitted.get(n) as BoneTransform);
    const gateLine = (Math.atan2(b.worldY - a.worldY, b.worldX - a.worldX) * 180) / Math.PI;
    const gapOf = (n: string): number => {
      const t = emitted.get(n) as BoneTransform;
      return lineGap((Math.atan2(t.c, t.a) * 180) / Math.PI, gateLine);
    };
    const entry = (name: string, listed: string[]): { axis: RigAxis | null; gap: number } => {
      const gap = Math.max(...listed.map(gapOf));
      const tolerance = pyRound(Math.ceil(gap / WRITTEN_UNIT) * WRITTEN_UNIT + WRITTEN_UNIT, OFFSET_PLACES);
      return { axis: tolerance >= 90 ? null : { name, through, bones: listed, tolerance }, gap };
    };
    if (a.worldX === b.worldX && a.worldY === b.worldY) faceAxis.noAxis = `eye_r and eye_l share the world origin (${a.worldX}, ${a.worldY}), so they draw no line`;
    else {
      if (faceAxis.turned.length > 0) {
        const e = entry(FACE_AXIS_NAME, bones.map((bn) => bn.name).filter((n) => faceTurn.has(n)));
        if (e.axis === null) faceAxis.noAxis = `the face bones lie ${pyRound(e.gap, 6)} degrees off the line through eye_r and eye_l, and rigc takes a tolerance below 90 only`;
        else faceAxis.axis = e.axis;
      }
      const held: string[] = [];
      for (const n of faceAxis.ownTip) {
        const length = (aim.get(n) as { length: number }).length;
        const bound = tipRoundingBound(length);
        const gap = gapOf(n);
        if (bound !== null && gap <= bound) {
          held.push(n);
          if (controls.includes(n)) held.push(`${n}${CONTROL_SUFFIX}`);
        } else {
          faceAxis.tipOff.push(
            bound === null
              ? `${n}'s tip is ${length} px from its origin, under the sqrt(2)/2 px a whole-pixel tip can sit off the line, so no direction it states can be read as the line's; its own axis, not held`
              : `${n}'s tip points ${pyRound(gap, 6)} degrees off the line through eye_r and eye_l, more than the ${pyRound(bound, 6)} degrees a tip ${length} px from its origin can sit off it through whole-pixel rounding; its own axis, not held`,
          );
        }
      }
      if (held.length > 0) {
        // In the rig's bone order, as the turned bones' entry lists them.
        const e = entry(FACE_TIPS_AXIS_NAME, bones.map((bn) => bn.name).filter((n) => held.includes(n)));
        faceAxis.tipAxis = e.axis;
      }
    }
  }

  // ---- keys a turned frame would change ----------------------------------
  // A rotate key turns a bone about its origin whatever its frame, so the
  // idle's chain sways mean what they meant. A translate key moves a bone
  // along its parent's axes and a scale or shear key stretches it along its
  // own: on a turned frame those are other directions than the config wrote.
  const keyFrame: Array<{ bone: string; prop: string; at: string }> = [];
  cfg.motion.tracks.forEach((tr, i) => {
    if (!('chain' in tr)) keyFrame.push({ bone: tr.bone, prop: tr.prop, at: `config.motion.tracks[${i}]` });
  });
  bl?.eyes.forEach((m, i) => keyFrame.push({ bone: m, prop: 'scaley', at: `config.motion.blink.eyes[${i}]` }));
  if (bl?.brow_drop !== undefined) bl.brows?.forEach((m, i) => keyFrame.push({ bone: m, prop: 'translatey', at: `config.motion.blink.brows[${i}]` }));
  for (const k of keyFrame) {
    if (k.prop === 'rotate') continue;
    const own = B.get(k.bone) as Bone;
    const parent = (controls.includes(k.bone) ? (B.get(`${k.bone}${CONTROL_SUFFIX}`) as Bone).parent : own.parent) as string;
    const translate = k.prop.startsWith('translate');
    const frameBone = translate ? parent : k.bone;
    const deg = turn.get(frameBone) as number;
    // A key in a face-framed bone's frame means the face's axes: that is the point of the turn (issue #239).
    if (deg === 0 || faceFramed.has(frameBone)) continue;
    const axis = k.prop.slice(-1);
    fail(
      'RIG_KEY_FRAME_UNTURNED',
      `${k.at} (bone "${k.bone}", ${k.prop})`,
      translate
        ? `moves "${k.bone}" along the axes of its parent "${parent}", which is turned ${deg} degrees to point along its chain (issue #73), so the key would move it along that turned axis and not along the picture's ${axis}; a translate key is allowed only on a bone whose parent is not turned — key the chain's own parent, or key rotate`
        : `stretches "${k.bone}" along its own axes, and "${k.bone}" is turned ${deg} degrees to point along its chain (issue #73), so the key would stretch it along that turned axis and not along the picture's ${axis}; a scale or shear key is allowed only on a bone that is not turned — key the chain's own parent, or key rotate`,
    );
  }
  refuseIfAny(problems);
  return { spineX, spineY, turn, bones, world, faceAxis, line };
}
