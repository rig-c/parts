import { type BoneEntry, type ConfigConstraint, type ConfigStop, type Limb, type MeshSpec, type Point, type RegionSpec, type SkeletonSections } from './config.ts';
import { computeExactFrameTransforms, cropToSpineY, normaliseDegrees, toWorld } from './coords.ts';
import { PartsError } from './errors.ts';
import { headAxes } from './headframe.ts';
import { type PartRecord } from './parts.ts';
import { connectedComponents } from './raster/components.ts';
import { dilate } from './raster/morph.ts';
import { newMask } from './raster/types.ts';
import { npMean, pyInt, pyRepr, pyRound } from './pyfmt.ts';
import { type RigJoints } from './keypoints.ts';
import { type KeypointName } from './skeleton.ts';
import { type RoleOf } from './structure.ts';
import { edgeLength } from './length.ts';
import { bonePlaces, limbCrossing, limbPolyline, limbWidth, type Pt } from './limbs.ts';
import { type BranchSqueezeFinding, type SqueezeFinding } from './squeeze.ts';
import { backHairMasses, backHairMassTrees, type ClothTarget } from './cloth.ts';
import { partGrid, splitFrom, center, isOn, HIP_MIN_FRACTION, figureExtent, faceBoxOf } from './propose-measure.ts';
import { WRIST_ON_PART_PX, fmtAt, said } from './propose-joints.ts';
import { headRollOf, FRINGE_STEP_PX } from './propose-head.ts';
import { type ExpandedBone, expand } from './propose-landmarks.ts';
import type { PartSet } from './propose.ts';

/** A chain link off the art of a mesh it is a candidate for. */
export interface OffArtFinding {
  kind: 'off-art';
  bone: string;
  mesh: string;
  at: [number, number];
}

/**
 * A link of a lock the head carries whose line leaves the lock's run (issue
 * #249): it drifts across the head's down axis by more than the fringe
 * template's widest step, {@link FRINGE_STEP_PX}, plus a pixel's rounding at
 * each end. `degrees` is the link's angle off that axis and `limit` the angle
 * that drift allows over the link's reach down the axis; a link that does not
 * reach down the axis at all has no limit (`null`) and is named whatever its
 * angle.
 */
export interface OffLockFinding {
  kind: 'off-lock';
  bone: string;
  mesh: string;
  from: [number, number];
  to: [number, number];
  degrees: number;
  limit: number | null;
  roll: number;
}

/** The hip at or above the chest: breathing and every skirt chain hang from the wrong end of the torso. */
export interface HipAboveChestFinding {
  kind: 'hip-not-below-chest';
  hip: [number, number];
  chest: [number, number];
}

/** The hip above `HIP_MIN_FRACTION` of the figure's height: a hip at the shoulders. */
export interface HipTooHighFinding {
  kind: 'hip-too-high';
  hip: [number, number];
  /** The lowest y the hip may take, `figure.top + HIP_MIN_FRACTION * (figure.bot - figure.top)`. */
  limit: number;
  figure: { top: number; bot: number };
}

/** With joints: the chest bone does not fall strictly between the neck joint and the hip joints' midpoint along the line from one to the other. */
export interface ChestNotBetweenFinding {
  kind: 'chest-not-between';
  chest: [number, number];
  /** Where the chest falls along neck -> hips, 0 at the neck joint and 1 at the hips' midpoint. */
  t: number;
  neck: [number, number];
  hips: [number, number];
}

/** With joints: the hip bone does not fall further along neck -> hips than the chest bone — the joint-frame form of `hip-not-below-chest`. */
export interface HipNotPastChestFinding {
  kind: 'hip-not-past-chest';
  hip: [number, number];
  chest: [number, number];
  tHip: number;
  tChest: number;
}

/** With joints: the hip bone is nearer the neck joint than the hips' midpoint — the joint-frame form of `hip-too-high`. */
export interface HipNearerNeckFinding {
  kind: 'hip-nearer-neck';
  hip: [number, number];
  neck: [number, number];
  hips: [number, number];
  dNeck: number;
  dHips: number;
}

/** With joints: a sleeve chain's link or tip does not fall further along its shoulder -> wrist line than the one before it. */
export interface ChainNotAdvancingFinding {
  kind: 'chain-not-advancing';
  /** `<chain><i>`, or `<chain> tip`. */
  point: string;
  at: [number, number];
  /** Px along the joints' line from the root joint. */
  t: number;
  previous: string;
  tPrevious: number;
  fromJoint: KeypointName;
  toJoint: KeypointName;
}

/** Issue #314: two chains on one lattice whose own swing closes or opens an edge between them past check's TEXTURE_STRETCH bar (`src/squeeze.ts`). */
export type SqueezeLintFinding = { kind: 'squeeze' } & SqueezeFinding;

/**
 * Issue #400: a hand layer (`handwear-r` or `handwear-l`, un-cut) whose side's wrist keypoint is placed is held to at
 * least this share of the other hand layer's opaque pixel count (`ceil(HAND_MIN_OF_OTHER * other.opaque_px)`), or, when
 * the other side has no hand layer and the side's elbow and wrist keypoints are placed, to a square of the forearm's
 * width (`ceil(width²)`). On issue #400's overlapping-hands decomposition, See-through put 1,923 px into `handwear_l`
 * and 123 px of finger slivers into `handwear_r` (6.4 % of the other hand, below `ceil(0.25 * 1923) = 481` px); on two
 * separate hands (`standing` 1,200 / 1,200, `seated` 816 / 816, `lying` 1,120 / 1,120) the two layers are equal.
 */
export const HAND_MIN_OF_OTHER = 0.25;

/**
 * Issue #400: a hand layer holding fewer opaque pixels than the bar derived from the other hand layer or from the
 * forearm's width, while its side's wrist keypoint says a hand is there.
 */
export interface NearEmptyHandFinding {
  kind: 'near-empty-hand';
  part: string;
  from: string;
  side: 'r' | 'l';
  wrist: KeypointName;
  wristAt: [number, number];
  opaquePx: number;
  bar: number;
  basis:
    | { kind: 'other-hand'; otherPart: string; otherFrom: string; otherPx: number; share: number }
    | { kind: 'forearm-width'; width: number };
}

/**
 * Issue #445: back-hair cloth trees on one side of the eye axis whose count does not match the side's visible hair
 * masses or whose link or tip leaves its mass's column range.
 */
export interface BackHairMassesFinding {
  kind: 'back-hair-masses';
  mesh: string;
  side: 'r' | 'l';
  trunks: string[];
  masses: Array<{ minX: number; maxX: number; minY: number; maxY: number }>;
  outside: Array<{ point: string; at: [number, number]; minX: number; maxX: number }>;
}

/**
 * Issue #439: both arms overlap in one 8-connected component of a single handwear layer (`handwear-r` or `handwear-l`),
 * resolved by declaring `config.seethrough.arm_split` (`x` or `line`, and `order`).
 */
export interface OverlappingArmsFinding {
  kind: 'overlapping-arms';
  part: string;
  from: string;
  rAt: [number, number];
  lAt: [number, number];
  opaquePx: number;
}

/**
 * Issue #446: two limbs sharing one part (`from`) cross in an X at `at` with no `config.limbs.<limb>.split`
 * declared on the covering limb, so `nearestLimb` cuts a straight line through the crossing.
 */
export interface CrossedLimbsFinding {
  kind: 'crossed-limbs';
  part: string;
  from: string;
  a: string;
  b: string;
  at: [number, number];
}

/**
 * Issue #447: a stop's contact point `<chain>_touch` (`at` in `against`'s local frame) lies above the first stopped
 * link's root (`links[0]` at `[x0, y0]`) in rig pixels (`ty < y0`, i.e. higher Spine y), so `<chain>_rest` aims
 * upward into the upper half-plane (`|rest| > 90°`) and `|rest| + outward > 180°` wraps past ±180° (`RIG_STOP_BOUNDS`).
 */
export interface StopTouchAboveRootFinding {
  kind: 'stop-touch-above-root';
  chain: string;
  firstLink: string;
  rootAt: [number, number];
  against: string;
  at: [number, number];
  touchAt: [number, number];
  rest: number;
  outward: number;
}

/**
 * Issue #517: a leg's ankle keypoint lies on none of the leg's art within 1 px along its joint line, as assemble reads
 * the joint, so `propose` drafted the leg without its ankle cut ({@link anklesOffArt}): `at` the ankle (rig px), `link`
 * the chain link whose tip it is, and the nearest pixel of the leg's art on that line, or null when the line crosses
 * none. Handed to {@link lint} by `propose`; the keypoint is not moved onto the art (no value the author did not state).
 */
export interface LimbJointOffArtFinding {
  kind: 'limb-joint-off-art';
  side: 'r' | 'l';
  limb: string;
  keypoint: KeypointName;
  part: string;
  from: string;
  link: string;
  at: Point;
  nearest: { distance: number; at: Pt } | null;
}

/**
 * Issue #518: an influence radius `propose --cloth` drafted (no radius stated in the recipe): the part, the recipe's
 * target, and the rule's figures — `radius = farthest + cells × cell`, `farthest` the part's farthest lattice vertex
 * from its nearest link as `RIG_INFLUENCE_REACH` measures it. A LINT so the author sees what was drawn and from what.
 */
export interface InfluenceRadiusFinding {
  kind: 'influence-radius';
  part: string;
  tag: ClothTarget;
  radius: number;
  farthest: number;
  cells: number;
  cell: number;
}

/**
 * Issue #572: a link of a keyed chain `CHAIN_LAG` would read only after `propose --cloth` took the idle keys off the
 * trees it drafted — `above`'s other keyed children (`siblings`) are gone, so `above > bone` is one unbranched run —
 * whose amplitude falls below the link above's (`amp` under `aboveAmp`, three places as check reads them). `chain` is
 * the run from its first link; `field` the config field that keys `bone`. A LINT, not an edit: the amplitude is the
 * author's, and `aboveAmp` is the least that passes the amplitude rule.
 */
export interface ChainLeftBehindFinding {
  kind: 'chain-left-behind';
  bone: string;
  above: string;
  chain: string[];
  amp: number;
  aboveAmp: number;
  siblings: string[];
  field: string;
}

/** What `propose` hands `lint` beside the proposal: findings of the draft itself, not of a check over the spec. */
export type DraftLintFinding = LimbJointOffArtFinding | InfluenceRadiusFinding | ChainLeftBehindFinding;

export type LintFinding =
  | OffArtFinding
  | OffLockFinding
  | HipAboveChestFinding
  | HipTooHighFinding
  | ChestNotBetweenFinding
  | HipNotPastChestFinding
  | HipNearerNeckFinding
  | ChainNotAdvancingFinding
  | SqueezeLintFinding
  | NearEmptyHandFinding
  | BackHairMassesFinding
  | OverlappingArmsFinding
  | CrossedLimbsFinding
  | StopTouchAboveRootFinding
  | LimbJointOffArtFinding
  | InfluenceRadiusFinding
  | ChainLeftBehindFinding;

/** Which rule set read the torso and the sleeve chains, under `--keypoints`. */
export interface LintBasis {
  person: string;
  torso: { read: true; neck: [number, number]; hips: [number, number] } | { read: false; why: string };
  chains: Array<{ chain: string; joints: [KeypointName, KeypointName]; line: { from: [number, number]; to: [number, number] } | null; why: string | null }>;
}

/** What a check could not look at, said rather than skipped. */
export interface LintResult {
  findings: LintFinding[];
  /** Meshes naming no part in parts.json: nothing to lint them against. */
  unknownMeshes: string[];
  /** Why the off-lock check (issue #249) read nothing though a head-run front hair mesh names a chain hung from head: no head frame, or no face box to find the chin by. Empty when it ran or had nothing to read. */
  lockUnread: string[];
  /** Single bones the torso checks read (`hip`, `chest`) that the bones do not hold: those checks did not run. */
  missingTorsoBones: string[];
  /** Issue #314: the pairs of keyed chains on one mesh the squeeze check could not build a lattice for, and why. Empty when it read every pair or had none. */
  squeezeUnread: string[];
  /** Issue #403: sibling branch pairs on a fork whose cell-boundary weights and spring strengths are unheld. */
  branchSqueezes: BranchSqueezeFinding[];
  /** Present only under `--keypoints`: the rule set that read the torso and the chains. */
  basis?: LintBasis;
  /** One record per bone of the spec, in its bone order (chain links as `<chain><i>`): which checks read it, or why none did (issue #86). */
  coverage: BoneCoverage[];
}

/** What lint's coverage says of a bone: read and named by no LINT line, read and named by one, or read by no check. */
export type CoverageOutcome = 'checked, clean' | 'checked, LINT' | 'not checked';

export const COVERAGE_OUTCOMES: readonly CoverageOutcome[] = ['checked, clean', 'checked, LINT', 'not checked'];

/**
 * One bone's coverage (issue #86). `read` names each check that read it — a
 * finding kind, and for the off-art check the mesh — and `lint` counts the
 * LINT lines that name it. With `read` empty, `why` says why no check did:
 * its role, the kind of segment that names it, a mesh that names no part, a
 * torso bone absent, a chain the joints declare no line for. A role is
 * {@link configRoles}' — read off the spec, never off a name — and `null`
 * only when the spec handed to `lint` carries no `regions` and `motion`.
 */
export interface BoneCoverage {
  bone: string;
  role: RoleOf | null;
  read: string[];
  lint: number;
  why: string[];
}

/** A coverage record's outcome. */
export function coverageOutcome(c: BoneCoverage): CoverageOutcome {
  return c.read.length === 0 ? 'not checked' : c.lint > 0 ? 'checked, LINT' : 'checked, clean';
}

/** Read the geometry first. The caller adds the rig-dependent squeeze and coverage readings. */
export function lintGeometry(
  P: PartSet,
  spec: { bones: readonly BoneEntry[]; meshes: Readonly<Record<string, MeshSpec>>; regions?: Readonly<Record<string, RegionSpec>>; motion?: SkeletonSections['motion']; constraints?: readonly ConfigConstraint[]; limbs?: Readonly<Record<string, Limb>>; stops?: readonly ConfigStop[] },
  joints?: RigJoints,
  drafted: readonly DraftLintFinding[] = [],
) {
  const { byName } = expand(spec.bones);
  const parts = new Map(P.recs.map((p) => [p.name, p]));
  // Issue #517: what the proposer left uncut and why, first: the finding is the draft's, not a check's over the spec.
  const findings: LintFinding[] = [...drafted];
  const unknownMeshes: string[] = [];
  // Issue #86: which check read which bone, recorded where each check reads it.
  const read = new Map<string, string[]>([...byName.keys()].map((n) => [n, []]));
  const readBy = (n: string, check: string): void => {
    const list = read.get(n);
    if (list !== undefined && !list.includes(check)) list.push(check);
  };
  for (const f of drafted) if (f.kind === 'limb-joint-off-art') readBy(f.link, `limb-joint-off-art on ${f.limb}`);
  for (const [mname, m] of Object.entries(spec.meshes)) {
    const part = parts.get(mname);
    if (part === undefined) {
      unknownMeshes.push(mname);
      continue;
    }
    if ('explicit' in m) continue;
    const mask = dilate(P.alpha(part), 31);
    const names: string[] = [];
    for (const sp of m.segments) {
      if (typeof sp !== 'string') continue;
      for (const n of byName.keys()) if (n.startsWith(sp) && /^[0-9]+$/.test(n.slice(sp.length))) names.push(n);
    }
    for (const n of names) {
      const b = byName.get(n) as ExpandedBone;
      const x = pyInt(b.x);
      const y = pyInt(b.y);
      readBy(n, `off-art on mesh ${pyRepr(mname)}`);
      if (!isOn(mask, x, y)) findings.push({ kind: 'off-art', bone: n, mesh: mname, at: [x, y] });
    }
  }
  // Issue #249: a lock the head carries runs along the head's down axis. The links read are those of every chain
  // hung from head that a head-run front hair part's mesh names, when the chain's tip lies no lower along that axis
  // than the chin (the face box's bottom centre): a strand that hangs past the chin hangs with its weight, not with
  // the head, and is not held to the head's axis. The roll is headRollOf's, the one derivation.
  const lockUnread: string[] = [];
  const lockMeshes = Object.entries(spec.meshes).filter(([mname]) => {
    const part = parts.get(mname);
    return part !== undefined && splitFrom(part.from)[0] === 'head' && splitFrom(part.from)[1] === 'front hair';
  });
  const lockChains = lockMeshes.flatMap(([mname, m]) =>
    ('explicit' in m ? [] : m.segments).flatMap((sp) => {
      if (typeof sp !== 'string') return [];
      const e = spec.bones.find((b) => 'chain' in b && b.chain === sp);
      return e !== undefined && 'chain' in e && e.parent === 'head' ? [{ mesh: mname, entry: e }] : [];
    }),
  );
  if (lockChains.length > 0) {
    const roll = headRollOf(spec.bones, P.H);
    let chin: [number, number] | null = null;
    try {
      const [fx0, fy0, fw, fh] = faceBoxOf(P).box;
      chin = [fx0 + fw / 2, fy0 + fh];
    } catch (err) {
      if (!(err instanceof PartsError)) throw err;
      lockUnread.push(`no face box to find the chin by (${err.message.split('\n')[0]}), so no chain was read as a lock the head carries`);
    }
    if ('none' in roll) lockUnread.push(`${roll.none}, so no chain was read against the head's down axis`);
    else if (chin !== null) {
      const ax = headAxes(roll.degrees, P.H);
      const mid: [number, number] = [(roll.eyes[0][0] + roll.eyes[1][0]) / 2, (roll.eyes[0][1] + roll.eyes[1][1]) / 2];
      const chinD = ax.of(mid, chin)[1];
      for (const { mesh, entry } of lockChains) {
        if (ax.of(mid, entry.tip)[1] > chinD) continue;
        const pts = [...entry.points, entry.tip];
        entry.points.forEach((q, i) => {
          const bone = `${entry.chain}${i}`;
          readBy(bone, `off-lock on mesh ${pyRepr(mesh)}`);
          const [across, down] = ax.of(q, pts[i + 1]);
          const degrees = (Math.atan2(Math.abs(across), down) * 180) / Math.PI;
          // A drift of FRINGE_STEP_PX across, and each end within sqrt(2)/2 px of the point it was rounded from.
          const limit = down > 0 ? (Math.atan2(FRINGE_STEP_PX + Math.SQRT2, down) * 180) / Math.PI : null;
          if (limit === null || degrees > limit) findings.push({ kind: 'off-lock', bone, mesh, from: [q[0], q[1]], to: [pts[i + 1][0], pts[i + 1][1]], degrees, limit, roll: roll.degrees });
        });
      }
    }
  }
  const single = (n: string): [number, number] | null => {
    const e = spec.bones.find((b) => 'name' in b && b.name === n);
    return e !== undefined && 'name' in e ? [e.at[0], e.at[1]] : null;
  };
  const hip = single('hip');
  const chest = single('chest');
  const missingTorsoBones = [hip === null ? 'hip' : null, chest === null ? 'chest' : null].filter((n): n is string => n !== null);
  // Issue #75: with joints, where the torso joints are given, the torso is
  // read along the line they declare and the two screen-y rules do not run.
  const basis = joints === undefined ? undefined : lintBasis(spec.bones, joints);
  const T = basis !== undefined && basis.torso.read ? basis.torso : null;
  if (T !== null) {
    const v: [number, number] = [T.hips[0] - T.neck[0], T.hips[1] - T.neck[1]];
    const L2 = v[0] * v[0] + v[1] * v[1];
    const along = (p: readonly [number, number]): number => ((p[0] - T.neck[0]) * v[0] + (p[1] - T.neck[1]) * v[1]) / L2;
    if (chest !== null) readBy('chest', 'chest-not-between');
    if (hip !== null && chest !== null) for (const n of ['hip', 'chest']) readBy(n, 'hip-not-past-chest');
    if (hip !== null) readBy('hip', 'hip-nearer-neck');
    if (chest !== null && !(along(chest) > 0 && along(chest) < 1)) findings.push({ kind: 'chest-not-between', chest, t: along(chest), neck: T.neck, hips: T.hips });
    if (hip !== null && chest !== null && along(hip) <= along(chest)) findings.push({ kind: 'hip-not-past-chest', hip, chest, tHip: along(hip), tChest: along(chest) });
    if (hip !== null) {
      const dNeck = edgeLength(hip[0] - T.neck[0], hip[1] - T.neck[1]);
      const dHips = edgeLength(hip[0] - T.hips[0], hip[1] - T.hips[1]);
      if (dNeck < dHips) findings.push({ kind: 'hip-nearer-neck', hip, neck: T.neck, hips: T.hips, dNeck, dHips });
    }
  } else {
    if (hip !== null && chest !== null) for (const n of ['hip', 'chest']) readBy(n, 'hip-not-below-chest');
    if (hip !== null) readBy('hip', 'hip-too-high');
    if (hip !== null && chest !== null && hip[1] <= chest[1]) findings.push({ kind: 'hip-not-below-chest', hip, chest });
    if (hip !== null) {
      const figure = figureExtent(P);
      const limit = figure.top + HIP_MIN_FRACTION * (figure.bot - figure.top);
      if (hip[1] < limit) findings.push({ kind: 'hip-too-high', hip, limit, figure });
    }
  }
  if (basis !== undefined) {
    for (const c of basis.chains) {
      if (c.line === null) continue;
      const { from, to } = c.line;
      const len = edgeLength(to[0] - from[0], to[1] - from[1]);
      const e = spec.bones.find((b) => 'chain' in b && b.chain === c.chain);
      if (e === undefined || !('chain' in e)) continue;
      const pts: Array<[string, Point]> = [...e.points.map((q, i): [string, Point] => [`${c.chain}${i}`, q]), [`${c.chain} tip`, e.tip]];
      e.points.forEach((_, i) => readBy(`${c.chain}${i}`, `chain-not-advancing along ${c.joints[0]} -> ${c.joints[1]}`));
      const proj = pts.map(([, q]) => ((q[0] - from[0]) * (to[0] - from[0]) + (q[1] - from[1]) * (to[1] - from[1])) / len);
      for (let i = 1; i < pts.length; i++) {
        if (proj[i] <= proj[i - 1]) findings.push({ kind: 'chain-not-advancing', point: pts[i][0], at: pts[i][1], t: proj[i], previous: pts[i - 1][0], tPrevious: proj[i - 1], fromJoint: c.joints[0], toJoint: c.joints[1] });
      }
    }
  }
  // Issue #400: when a hand layer holds fewer opaque pixels than the bar derived from the other hand layer, or from the
  // forearm's width when the other side has no hand layer, while the wrist keypoint says a hand is there.
  if (joints !== undefined) {
    const handOf = (s: 'r' | 'l'): PartRecord | null => {
      const ps = P.byTag(`handwear-${s}`).filter((p) => p.limb === undefined);
      return ps.length === 1 ? ps[0] : null;
    };
    for (const s of ['r', 'l'] as const) {
      const wrist: KeypointName = `${s}_wrist`;
      const wristAt = joints.joints[wrist].at;
      const part = handOf(s);
      if (wristAt === null || part === null) continue;
      const other = handOf(s === 'r' ? 'l' : 'r');
      if (other !== null) {
        const bar = Math.ceil(HAND_MIN_OF_OTHER * other.opaque_px);
        if (part.opaque_px < bar) {
          findings.push({
            kind: 'near-empty-hand',
            part: part.name,
            from: part.from,
            side: s,
            wrist,
            wristAt: [wristAt[0], wristAt[1]],
            opaquePx: part.opaque_px,
            bar,
            basis: { kind: 'other-hand', otherPart: other.name, otherFrom: other.from, otherPx: other.opaque_px, share: HAND_MIN_OF_OTHER },
          });
        }
        continue;
      }
      const elAt = joints.joints[`${s}_elbow`].at;
      if (elAt === null) continue;
      const dx = wristAt[0] - elAt[0];
      const dy = wristAt[1] - elAt[1];
      const len = edgeLength(dx, dy);
      if (len === 0) continue;
      const armMasks = [...P.byTag('topwear'), part].map((p) => P.alpha(p));
      const art = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < P.W && y < P.H && armMasks.some((m) => m.data[y * P.W + x] === 1);
      const mid: [number, number] = [(elAt[0] + wristAt[0]) / 2, (elAt[1] + wristAt[1]) / 2];
      const axis: [number, number] = [dx / len, dy / len];
      const w = limbWidth({ at: mid, axis }, art, [0, 0, P.W - 1, P.H - 1]) ?? limbWidth({ at: elAt, axis }, art, [0, 0, P.W - 1, P.H - 1]);
      if (w === null) continue;
      const bar = Math.ceil(w * w);
      if (part.opaque_px < bar) {
        findings.push({
          kind: 'near-empty-hand',
          part: part.name,
          from: part.from,
          side: s,
          wrist,
          wristAt: [wristAt[0], wristAt[1]],
          opaquePx: part.opaque_px,
          bar,
          basis: { kind: 'forearm-width', width: w },
        });
      }
    }
  }
  // Issue #439: when both arms overlap in one 8-connected component of a single handwear layer, name the overlap and
  // the config.seethrough.arm_split declaration that separates them into two layers.
  if (joints !== undefined && joints.joints.r_wrist.at !== null && joints.joints.l_wrist.at !== null) {
    const hwParts = [...P.byTag('handwear-r', undefined, true), ...P.byTag('handwear-l', undefined, true)].filter((p) => p.limb === undefined);
    if (hwParts.length === 1) {
      const part = hwParts[0];
      const rAt: [number, number] = [joints.joints.r_wrist.at[0], joints.joints.r_wrist.at[1]];
      const lAt: [number, number] = [joints.joints.l_wrist.at[0], joints.joints.l_wrist.at[1]];
      {
        const cc = connectedComponents(P.alpha(part), 8);
        const compsNear = (pt: readonly [number, number]): Set<number> => {
          const hit = new Set<number>();
          const px = pyInt(pt[0]);
          const py = pyInt(pt[1]);
          const x0 = Math.max(0, px - WRIST_ON_PART_PX);
          const x1 = Math.min(P.W - 1, px + WRIST_ON_PART_PX);
          const y0 = Math.max(0, py - WRIST_ON_PART_PX);
          const y1 = Math.min(P.H - 1, py + WRIST_ON_PART_PX);
          for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
              const l = cc.labels[y * P.W + x];
              if (l > 0) hit.add(l);
            }
          }
          return hit;
        };
        const rComps = compsNear(rAt);
        const lComps = compsNear(lAt);
        const shared = [...rComps].find((l) => lComps.has(l));
        if (shared !== undefined) {
          findings.push({
            kind: 'overlapping-arms',
            part: part.name,
            from: part.from,
            rAt,
            lAt,
            opaquePx: cc.stats[shared].area,
          });
        }
      }
    }
  }
  // Issue #445: back-hair cloth trees (trunks `hairback_..._<r|l><k>_` hung from head) are held to the visible hair
  // masses on each side of the eye axis — one tree per mass, every link and tip inside that mass's column range.
  const bhParts = P.headFirst('back hair').filter((p) => spec.meshes[p.name] !== undefined);
  if (bhParts.length > 0) {
    try {
      const [fx0, fy0, fw, fh] = faceBoxOf(P).box;
      const ewR = P.byTag('eyewhite-r')[0] ?? null;
      const ewL = P.byTag('eyewhite-l')[0] ?? null;
      const axis = ewR !== null && ewL !== null ? (center(ewR)[0] + center(ewL)[0]) / 2 : fx0 + fw / 2;
      const eyeYs = [ewR, ewL].filter((x): x is PartRecord => x !== null).map((x) => center(x)[1]);
      const eyeY = eyeYs.length > 0 ? npMean(eyeYs) : fy0 + 0.5 * fh;
      const chin = fy0 + fh;
      const neckp = P.headFirst('neck');
      const neckY = joints?.joints.neck.at?.[1] ?? (neckp.length > 0 ? (chin + neckp[0].y + neckp[0].h) / 2 : chin + 0.12 * fh);
      const shoulderLine = neckY + 0.5 * fh;
      const y0 = pyRound(eyeY);
      const seenGroups = new Set<string>();
      for (const part of bhParts) {
        const m = spec.meshes[part.name];
        const segStrings = m.segments.filter((sp): sp is string => typeof sp === 'string');
        const trunkMatch = segStrings.map((sp) => /^(hairback_(?:.+_)?)(r|l)(\d+)_$/.exec(sp)).find((x) => x !== null) ?? null;
        if (trunkMatch === null) continue;
        const basePrefix = trunkMatch[1];
        if (seenGroups.has(basePrefix)) continue;
        seenGroups.add(basePrefix);
        const groupParts = bhParts.filter((q) =>
          spec.meshes[q.name].segments.some((sp) => typeof sp === 'string' && sp.startsWith(basePrefix) && /^(r|l)\d+_$/.test(sp.slice(basePrefix.length))),
        );
        const mask = groupParts.length === 1 ? P.alpha(part) : newMask(P.W, P.H);
        if (groupParts.length > 1) {
          for (const q of groupParts) {
            const mq = P.alpha(q);
            for (let i = 0; i < mask.data.length; i++) if (mq.data[i]) mask.data[i] = 1;
          }
        }
        const m0 = spec.meshes[groupParts[0].name];
        const g = 'grid' in m0 ? m0.grid : partGrid(groupParts[0])[0];
        for (const side of ['r', 'l'] as const) {
          const trunkRe = new RegExp(`^${basePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}${side}(\\d+)_$`);
          const sideTrunks = spec.bones
            .filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.parent === 'head' && trunkRe.test(b.chain) && groupParts.some((q) => spec.meshes[q.name].segments.includes(b.chain)))
            .sort((a, b) => Number(trunkRe.exec(a.chain)![1]) - Number(trunkRe.exec(b.chain)![1]));
          if (sideTrunks.length === 0) continue;
          const masses = backHairMasses(mask, side, axis, y0, shoulderLine, g);
          const massSlots = masses.flatMap((x) => Array.from({ length: backHairMassTrees(x, g) }, () => x));
          const outside: Array<{ point: string; at: [number, number]; minX: number; maxX: number }> = [];
          const sideMinX = masses.length > 0 ? Math.min(...masses.map((x) => x.minX)) : 0;
          const sideMaxX = masses.length > 0 ? Math.max(...masses.map((x) => x.maxX)) : P.W - 1;
          sideTrunks.forEach((tr, k) => {
            const target = k < massSlots.length ? massSlots[k] : null;
            const minX = target !== null ? target.minX : sideMinX;
            const maxX = target !== null ? target.maxX : sideMaxX;
            const treeBase = tr.chain.slice(0, -1);
            const treeRe = new RegExp(`^${treeBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z]*_$`);
            const treeChains = spec.bones.filter((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && treeRe.test(b.chain));
            for (const c of treeChains) {
              c.points.forEach((pt, idx) => {
                const px = pyInt(pt[0]);
                const py = pyInt(pt[1]);
                if (px < minX || px > maxX) outside.push({ point: `${c.chain}${idx}`, at: [px, py], minX, maxX });
              });
              const tx = pyInt(c.tip[0]);
              const ty = pyInt(c.tip[1]);
              if (tx < minX || tx > maxX) outside.push({ point: `${c.chain} tip`, at: [tx, ty], minX, maxX });
            }
          });
          if (sideTrunks.length !== massSlots.length || outside.length > 0) {
            findings.push({
              kind: 'back-hair-masses',
              mesh: groupParts.map((q) => q.name).join(' -> '),
              side,
              trunks: sideTrunks.map((t) => t.chain),
              masses: masses.map((x) => ({ minX: x.minX, maxX: x.maxX, minY: x.minY, maxY: x.maxY })),
              outside,
            });
          }
        }
      }
    } catch (err) {
      if (!(err instanceof PartsError)) throw err;
    }
  }
  // Issue #446: when two limbs sharing one part cross in an X without a per-limb split declared on the covering limb,
  // nearest-bone splitting cuts a straight line through the crossing.
  {
    const baseP = P.beforeLimbs();
    const places = bonePlaces(spec.bones);
    if (spec.limbs !== undefined) {
      const limbNames = Object.keys(spec.limbs);
      const fromParts = [...new Set(limbNames.flatMap((l) => spec.limbs![l].segments.map((sg) => sg.from)))];
      for (const src of fromParts) {
        const on = limbNames.filter((l) => spec.limbs![l].segments.some((sg) => sg.from === src));
        if (on.length < 2 || on.some((l) => spec.limbs![l].split !== undefined)) continue;
        const valid = on.filter((l) => spec.limbs![l].segments.every((sg) => places.has(sg.bone)));
        if (valid.length < 2) continue;
        const rec = baseP.recs.find((r) => r.name === src);
        for (let i = 0; i < valid.length; i++) {
          const polyA = limbPolyline(spec.limbs[valid[i]], places);
          for (let j = i + 1; j < valid.length; j++) {
            const polyB = limbPolyline(spec.limbs[valid[j]], places);
            const cross = limbCrossing(polyA, polyB);
            if (cross !== null) {
              findings.push({
                kind: 'crossed-limbs',
                part: src,
                from: rec?.from ?? '',
                a: valid[i],
                b: valid[j],
                at: cross,
              });
            }
          }
        }
      }
    } else {
      const legR = spec.bones.find((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain === 'leg_r' && b.points.length >= 2);
      const legL = spec.bones.find((b): b is Extract<BoneEntry, { chain: string }> => 'chain' in b && b.chain === 'leg_l' && b.points.length >= 2);
      if (legR !== undefined && legL !== undefined) {
        const polyR: Array<[number, number]> = [...legR.points.map((p): [number, number] => [p[0], p[1]]), [legR.tip[0], legR.tip[1]]];
        const polyL: Array<[number, number]> = [...legL.points.map((p): [number, number] => [p[0], p[1]]), [legL.tip[0], legL.tip[1]]];
        const cross = limbCrossing(polyR, polyL);
        if (cross !== null) {
          const lwParts = baseP.byTag('legwear');
          const shared = lwParts.find((p: PartRecord) => {
            const near = dilate(baseP.alpha(p), 2 * WRIST_ON_PART_PX + 1);
            return isOn(near, legR.tip[0], legR.tip[1]) && isOn(near, legL.tip[0], legL.tip[1]);
          });
          if (shared !== undefined) {
            findings.push({
              kind: 'crossed-limbs',
              part: shared.name,
              from: shared.from,
              a: 'leg_r',
              b: 'leg_l',
              at: cross,
            });
          }
        }
      }
    }
  }
  // Issue #447: when a stop's contact point `<chain>_touch` (`at` in `against`'s local frame) lies above the first
  // stopped link's root (`links[0]`) in rig pixels (`ty < y0`, i.e. higher Spine y), `<chain>_rest` aims into the
  // upper half-plane (`|rest| > 90°`) and `|rest| + outward > 180°` wraps past ±180° (`RIG_STOP_BOUNDS`).
  if (spec.stops !== undefined && spec.stops.length > 0) {
    const boneEnds = new Map<string, Point>();
    const chainLinks = new Map<string, string[]>();
    for (const e of spec.bones) {
      if ('chain' in e) {
        const names = e.points.map((_, k) => `${e.chain}${k}`);
        chainLinks.set(e.chain, names);
        e.points.forEach((_, k) => {
          boneEnds.set(names[k], k + 1 < e.points.length ? e.points[k + 1] : e.tip);
        });
      } else if (e.tip !== undefined) {
        boneEnds.set(e.name, e.tip);
      }
    }
    for (const s of spec.stops) {
      const links = s.links ?? chainLinks.get(s.chain) ?? [];
      if (links.length === 0) continue;
      const firstLink = links[0];
      const rootBone = byName.get(firstLink);
      const againstBone = byName.get(s.against);
      if (rootBone === undefined || againstBone === undefined) continue;
      const againstEnd = boneEnds.get(s.against);
      let againstRot = 0;
      if (againstEnd !== undefined) {
        const dx = againstEnd[0] - againstBone.x;
        const dy = cropToSpineY(againstEnd[1], P.H) - cropToSpineY(againstBone.y, P.H);
        if (dx !== 0 || dy !== 0) againstRot = (Math.atan2(dy, dx) * 180) / Math.PI;
      }
      const frame = computeExactFrameTransforms([
        { name: s.against, x: againstBone.x, y: cropToSpineY(againstBone.y, P.H), rotation: againstRot },
      ]).get(s.against)!;
      const [wx, wy] = toWorld(frame, s.at[0], s.at[1]);
      const touchAt: [number, number] = [pyRound(wx * 10) / 10, pyRound(cropToSpineY(wy, P.H) * 10) / 10];
      const aimDx = wx - rootBone.x;
      const aimDy = wy - cropToSpineY(rootBone.y, P.H);
      if (aimDx === 0 && aimDy === 0) continue;
      const rest = pyRound(normaliseDegrees((Math.atan2(aimDy, aimDx) * 180) / Math.PI) * 100) / 100;
      if (touchAt[1] < rootBone.y || Math.abs(rest) + s.outward > 180) {
        findings.push({
          kind: 'stop-touch-above-root',
          chain: s.chain,
          firstLink,
          rootAt: [rootBone.x, rootBone.y],
          against: s.against,
          at: [s.at[0], s.at[1]],
          touchAt,
          rest,
          outward: s.outward,
        });
      }
    }
  }
  return { byName, findings, unknownMeshes, read, readBy, lockUnread, missingTorsoBones, basis };
}

/** The sleeve chains a keypoint file can be read against, and the joints each runs between. */
const ARM_CHAINS: ReadonlyArray<readonly [string, KeypointName, KeypointName]> = [
  ['sleeve_r', 'r_shoulder', 'r_wrist'],
  ['sleeve_l', 'l_shoulder', 'l_wrist'],
];

/**
 * What the joints let LINT read: the torso along the line from the neck joint
 * to the midpoint of the hip joints, when all three have a position and the
 * two ends are two points; and each sleeve chain (by its name, as `propose`
 * writes it) along its side's shoulder -> wrist, when both have a position.
 */
function lintBasis(bones: readonly BoneEntry[], joints: RigJoints): LintBasis {
  const J = joints.joints;
  const absent = (['neck', 'r_hip', 'l_hip'] as const).filter((n) => J[n].at === null);
  let torso: LintBasis['torso'];
  if (absent.length > 0) torso = { read: false, why: `${absent.map((n) => said(n, J[n])).join(', ')}` };
  else {
    const neck = J.neck.at as [number, number];
    const r = J.r_hip.at as [number, number];
    const l = J.l_hip.at as [number, number];
    const hips: [number, number] = [(r[0] + l[0]) / 2, (r[1] + l[1]) / 2];
    // Two joints at one point declare no line: every share of the way along it would divide by zero.
    torso = neck[0] === hips[0] && neck[1] === hips[1] ? { read: false, why: `neck and the midpoint of r_hip and l_hip are one point, ${fmtAt(neck)}, so they declare no line` } : { read: true, neck, hips };
  }
  const chains = ARM_CHAINS.map(([chain, a, b]): LintBasis['chains'][number] => {
    if (!bones.some((e) => 'chain' in e && e.chain === chain)) return { chain, joints: [a, b], line: null, why: `no chain named ${chain}` };
    const from = J[a].at;
    const to = J[b].at;
    if (from === null || to === null) return { chain, joints: [a, b], line: null, why: [from === null ? said(a, J[a]) : null, to === null ? said(b, J[b]) : null].filter((s) => s !== null).join(', ') };
    if (from[0] === to[0] && from[1] === to[1]) return { chain, joints: [a, b], line: null, why: `${a} and ${b} are one point, ${fmtAt(from)}, so they declare no line` };
    return { chain, joints: [a, b], line: { from, to }, why: null };
  });
  // Leg joints place a bent chain; projecting all links onto hip -> ankle is
  // not a rule for that bend. Say why that check does not read these chains.
  for (const side of ['r', 'l'] as const) {
    const chain = `leg_${side}`;
    if (bones.some((e) => 'chain' in e && e.chain === chain)) {
      chains.push({ chain, joints: [`${side}_hip`, `${side}_ankle`], line: null, why: 'chain-not-advancing reads sleeve chains only; a bent knee need not advance along hip -> ankle' });
    }
  }
  return { person: joints.person, torso, chains };
}
