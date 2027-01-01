import type { ClothTarget } from './cloth.ts';
import type { BoneEntry, ConfigConstraint, ConfigStop, Limb, MeshSpec, Point, RegionSpec, SkeletonSections } from './config.ts';
import { PartsError } from './errors.ts';
import { headAxes } from './headframe.ts';
import type { RigJoints } from './keypoints.ts';
import type { Pt } from './limbs.ts';
import type { PartSet } from './propose.ts';
import { headRollOf, FRINGE_STEP_PX } from './propose-head.ts';
import { WRIST_ON_PART_PX } from './propose-joints.ts';
import { expand, type ExpandedBone } from './propose-landmarks.ts';
import { lintBackHair } from './propose-lint-back-hair.ts';
import { lintFrame } from './propose-lint-frame.ts';
import { lintHands } from './propose-lint-hands.ts';
import { checkLintInput } from './propose-lint-input.ts';
import { lintCrossings, lintStops } from './propose-lint-rig-geometry.ts';
import { faceBoxOf, isOn, splitFrom } from './propose-measure.ts';
import { pyInt, pyRepr } from './pyfmt.ts';
import { dilate } from './raster/morph.ts';
import type { KeypointName } from './skeleton.ts';
import type { BranchSqueezeFinding, SqueezeFinding } from './squeeze.ts';
import type { RoleOf } from './structure.ts';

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
  const parts = new Map(P.recs.map((p) => [p.name, p]));
  checkLintInput(spec.bones, spec.meshes, parts);
  const { byName } = expand(spec.bones);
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
  const { missingTorsoBones, basis } = lintFrame(P, spec.bones, joints, findings, readBy);
  if (joints !== undefined) lintHands(P, joints, findings, HAND_MIN_OF_OTHER, WRIST_ON_PART_PX);
  lintBackHair(P, spec.bones, spec.meshes, joints, findings);
  lintCrossings(P, spec.bones, spec.limbs, findings, WRIST_ON_PART_PX);
  if (spec.stops !== undefined) lintStops(P, spec.bones, spec.stops, byName, findings);
  return { byName, findings, unknownMeshes, read, readBy, lockUnread, missingTorsoBones, basis };
}
