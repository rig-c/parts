import type { BoneWorld } from './instruments.ts';
import { edgeLength } from './length.ts';
import {
  type RequirementKind, type RequirementStatus, type BonePoint, type TargetRef, type ContactRequirement,
  type FollowRequirement, type AimRequirement, type RangeRequirement, finite,
} from './requirements-schema.ts';
import { bonesOf, stageToWorld } from './requirements-poses.ts';

// ---------------------------------------------------------------------------
// measuring
// ---------------------------------------------------------------------------

/** One posed render of an animation: each frame's index and time, and a bone's world transform by name (setup and per frame). */
export interface Poses {
  /** What it is, for the lines: "as declared", "released", "full". */
  label: string;
  indices: number[];
  times: number[];
  bone: (name: string) => { setup: BoneWorld; frames: BoneWorld[] };
}

/** What a measure reads beside the poses: each bone's `length` and parent from the rig spec, and the stage box. */
export interface RigFacts {
  lengths: Map<string, number>;
  parents: Map<string, string | null>;
  stage: { x: number; y: number; height: number };
}

/** The bone facts a measure reads, off a rig spec: `length` (absent is 0, as Spine reads it) and `parent`. */
export function rigFacts(rig: Record<string, unknown>, stage: { x: number; y: number; height: number }): RigFacts {
  const lengths = new Map<string, number>();
  const parents = new Map<string, string | null>();
  for (const b of bonesOf(rig)) {
    if (typeof b.name !== 'string') continue;
    lengths.set(b.name, finite(b.length) ? b.length : 0);
    parents.set(b.name, typeof b.parent === 'string' ? b.parent : null);
  }
  return { lengths, parents, stage };
}

/** One requirement's line: its kind, animation and status, then its figures (and, NOT MEASURABLE, the reason first). */
export type RequirementLine = { kind: RequirementKind; animation: string; status: RequirementStatus; [figure: string]: unknown };

const DEG = 180 / Math.PI;

/** Six decimals: what a line prints and check.json holds. The comparison with the bar reads the unrounded figure. */
export function round6(x: number): number {
  const r = Math.round(x * 1e6) / 1e6;
  return r === 0 ? 0 : r;
}

/** `a − b` in degrees as the signed shortest angle, in (−180, 180]. */
export function shortestDegrees(a: number, b: number): number {
  let d = (a - b) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** A bone's world rotation, `atan2(c, a)`, in degrees. */
export function worldRotation(w: BoneWorld): number {
  return Math.atan2(w.c, w.a) * DEG;
}

export function frameText(p: Poses, i: number): string {
  return `frame ${p.indices[i]} (t = ${round6(p.times[i])}s)`;
}

function pointOf(w: BoneWorld, point: BonePoint, length: number): [number, number] {
  return point === 'origin' ? [w.worldX, w.worldY] : [w.worldX + w.a * length, w.worldY + w.c * length];
}

function targetText(t: TargetRef): string {
  return 'bone' in t ? `bone "${t.bone}" ${t.point}` : `stage point ${t.stage[0]},${t.stage[1]}`;
}

/** Where a target is on frame `i`, or the reason it has no point (a tip on a bone of length 0). */
function targetAt(t: TargetRef, p: Poses, facts: RigFacts): ((i: number) => [number, number]) | string {
  if ('stage' in t) {
    const w = stageToWorld(t.stage, facts.stage);
    return () => w;
  }
  const len = facts.lengths.get(t.bone) ?? 0;
  if (t.point === 'tip' && len === 0) return `the target is the tip of bone "${t.bone}", whose length is 0, so it has no tip`;
  const track = p.bone(t.bone);
  return (i) => pointOf(track.frames[i], t.point, len);
}

export function notMeasurable(kind: RequirementKind, animation: string, reason: string, figures: Record<string, unknown> = {}): RequirementLine {
  return { kind, animation, status: 'NOT MEASURABLE', reason, ...figures };
}

/** `contact`: the largest distance between the bone's point and the target over the frames, and its frame. */
export function contactLine(r: ContactRequirement, p: Poses, facts: RigFacts): RequirementLine {
  const len = facts.lengths.get(r.bone) ?? 0;
  if (r.point === 'tip' && len === 0) return notMeasurable('contact', r.animation, `bone "${r.bone}" has length 0, so it has no tip`, { length: 0 });
  const at = targetAt(r.target, p, facts);
  if (typeof at === 'string') return notMeasurable('contact', r.animation, at);
  const track = p.bone(r.bone);
  let worst = -1;
  let wi = 0;
  for (let i = 0; i < p.times.length; i++) {
    const a = pointOf(track.frames[i], r.point, len);
    const b = at(i);
    const d = edgeLength(a[0] - b[0], a[1] - b[1]);
    if (d > worst) {
      worst = d;
      wi = i;
    }
  }
  return {
    kind: 'contact',
    animation: r.animation,
    status: worst <= r.within_px ? 'PASS' : 'FAIL',
    of: `bone "${r.bone}" ${r.point}`,
    against: targetText(r.target),
    frames: p.times.length,
    largest_px: round6(worst),
    at: frameText(p, wi),
    within_px: r.within_px,
  };
}

/** `aim`: the angle between the bone's axis and the line from its origin to the target, the largest over the frames that have a line. */
export function aimLine(r: AimRequirement, p: Poses, facts: RigFacts): RequirementLine {
  const len = facts.lengths.get(r.bone) ?? 0;
  if (len === 0) return notMeasurable('aim', r.animation, `bone "${r.bone}" has length 0, so it has no axis to aim`, { length: 0 });
  const at = targetAt(r.target, p, facts);
  if (typeof at === 'string') return notMeasurable('aim', r.animation, at);
  const track = p.bone(r.bone);
  let worst = -1;
  let wi = 0;
  const unmeasured: number[] = [];
  for (let i = 0; i < p.times.length; i++) {
    const w = track.frames[i];
    const b = at(i);
    const lx = b[0] - w.worldX;
    const ly = b[1] - w.worldY;
    if ((lx === 0 && ly === 0) || (w.a === 0 && w.c === 0)) {
      unmeasured.push(p.indices[i]);
      continue;
    }
    const angle = Math.atan2(Math.abs(w.a * ly - w.c * lx), w.a * lx + w.c * ly) * DEG;
    if (angle > worst) {
      worst = angle;
      wi = i;
    }
  }
  if (worst < 0) return notMeasurable('aim', r.animation, `on every one of the ${p.times.length} frame(s) the target sits on the bone's origin (or the bone has no axis), so there is no line to aim along`, { frames: p.times.length });
  return {
    kind: 'aim',
    animation: r.animation,
    status: worst <= r.within_degrees ? 'PASS' : 'FAIL',
    of: `bone "${r.bone}" axis`,
    against: targetText(r.target),
    frames: p.times.length - unmeasured.length,
    frames_not_measurable: unmeasured,
    largest_degrees: round6(worst),
    at: frameText(p, wi),
    within_degrees: r.within_degrees,
  };
}

/** `range`: the bone's rotation relative to its parent (the world, for the root) less the same at the setup pose, signed shortest, the least and the greatest. */
export function rangeLine(r: RangeRequirement, p: Poses, facts: RigFacts): RequirementLine {
  const parent = facts.parents.get(r.bone) ?? null;
  const track = p.bone(r.bone);
  const ptrack = parent === null ? null : p.bone(parent);
  const rel = (w: BoneWorld, pw: BoneWorld | null): number => (pw === null ? worldRotation(w) : shortestDegrees(worldRotation(w), worldRotation(pw)));
  const setup = rel(track.setup, ptrack?.setup ?? null);
  let lo = Infinity;
  let hi = -Infinity;
  let li = 0;
  let hiI = 0;
  for (let i = 0; i < p.times.length; i++) {
    const v = shortestDegrees(rel(track.frames[i], ptrack?.frames[i] ?? null), setup);
    if (v < lo) {
      lo = v;
      li = i;
    }
    if (v > hi) {
      hi = v;
      hiI = i;
    }
  }
  return {
    kind: 'range',
    animation: r.animation,
    status: lo >= r.lo_degrees && hi <= r.hi_degrees ? 'PASS' : 'FAIL',
    of: `bone "${r.bone}" relative to ${parent === null ? 'the world' : `its parent "${parent}"`}, from its setup pose`,
    frames: p.times.length,
    least_degrees: round6(lo),
    least_at: frameText(p, li),
    greatest_degrees: round6(hi),
    greatest_at: frameText(p, hiI),
    range_degrees: [r.lo_degrees, r.hi_degrees],
  };
}

/**
 * `follow`, #87's definition to the letter. `declared`, `released` and `full`
 * are the same frames posed three ways (the rig as written; the constraint's
 * mix for the property forced to 0, its keys removed; forced to 1, keys
 * removed). For `translate` A is the bone's world origin; for `rotate`,
 * `atan2(c, a)` in degrees, every difference a signed shortest angle. Per
 * frame the drive is d = A1 − A0; a frame counts when |d| ≥ `least_drive`;
 * F = Σ⟨A − A0, d⟩ / Σ|d|² over the frames that count; PASS when
 * |F − fraction| ≤ tolerance. The line carries the frames that counted, the
 * largest drive and its frame, the largest residual |A − A0 − F·d| and its
 * frame, and, for rotate, a note when the largest drive exceeds 90°. NOT
 * MEASURABLE when no frame reaches the least drive, printing the largest drive
 * there was.
 */
export function followLine(r: FollowRequirement, declared: Poses, released: Poses, full: Poses): RequirementLine {
  const A = declared.bone(r.bone).frames;
  const A0 = released.bone(r.bone).frames;
  const A1 = full.bone(r.bone).frames;
  const rotate = r.property === 'rotate';
  const diff = (x: BoneWorld, y: BoneWorld): number[] => (rotate ? [shortestDegrees(worldRotation(x), worldRotation(y))] : [x.worldX - y.worldX, x.worldY - y.worldY]);
  const dot = (u: number[], v: number[]): number => u.reduce((s, x, i) => s + x * v[i], 0);
  const n = declared.times.length;
  const drive: number[][] = [];
  const took: number[][] = [];
  let maxDrive = -1;
  let maxDriveAt = 0;
  for (let i = 0; i < n; i++) {
    const d = diff(A1[i], A0[i]);
    drive.push(d);
    took.push(diff(A[i], A0[i]));
    const m = Math.sqrt(dot(d, d));
    if (m > maxDrive) {
      maxDrive = m;
      maxDriveAt = i;
    }
  }
  const counted = drive.map((d, i) => (Math.sqrt(dot(d, d)) >= r.least_drive ? i : -1)).filter((i) => i >= 0);
  const unit = rotate ? 'degrees' : 'px';
  const what = { of: `bone "${r.bone}" ${r.property} under ${r.constraint_type} constraint "${r.constraint}"`, frames: n };
  const driveFig = { [`largest_drive_${unit}`]: round6(maxDrive), largest_drive_at: frameText(declared, maxDriveAt) };
  const note = rotate && maxDrive > 90 ? { note: `the largest drive exceeds 90 degrees: every difference is the signed shortest angle, so a drive beyond 180 degrees is not told from its complement` } : {};
  if (counted.length === 0) {
    return notMeasurable('follow', r.animation, `no frame's drive reaches the least drive ${r.least_drive} ${unit}: the constraint never asks the bone for that much`, { ...what, ...driveFig, [`least_drive_${unit}`]: r.least_drive, ...note });
  }
  let num = 0;
  let den = 0;
  for (const i of counted) {
    num += dot(took[i], drive[i]);
    den += dot(drive[i], drive[i]);
  }
  const F = num / den;
  let maxRes = -1;
  let maxResAt = counted[0];
  for (const i of counted) {
    const e = took[i].map((x, k) => x - F * drive[i][k]);
    const res = Math.sqrt(dot(e, e));
    if (res > maxRes) {
      maxRes = res;
      maxResAt = i;
    }
  }
  return {
    kind: 'follow',
    animation: r.animation,
    status: Math.abs(F - r.fraction) <= r.tolerance ? 'PASS' : 'FAIL',
    ...what,
    frames_counted: counted.length,
    fraction_measured: round6(F),
    fraction: r.fraction,
    tolerance: r.tolerance,
    [`least_drive_${unit}`]: r.least_drive,
    ...driveFig,
    [`largest_residual_${unit}`]: round6(maxRes),
    largest_residual_at: frameText(declared, maxResAt),
    ...note,
  };
}
