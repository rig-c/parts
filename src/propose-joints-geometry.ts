import { PartsError } from './errors.ts';
import type { RigJoint } from './keypoints.ts';
import { edgeLength } from './length.ts';
import type { PartRecord } from './parts.ts';
import { pyFixed, pyInt } from './pyfmt.ts';
import type { Mask } from './raster/types.ts';
import type { KeypointName } from './skeleton.ts';

/**
 * The trunk's line (issue #243), from the neck bone's origin to the hip's, when a joint placed either end: `u` is
 * its unit direction, down the trunk, and `v` the unit across it, `u` turned a quarter (`[u_y, -u_x]`). An upright
 * trunk's `u` is `[0, 1]` and its `v` `[1, 0]`, the screen's y and x, which is what the vertical drafts read: each
 * trunk segment is that draft with "down the screen" read as "along `u`" and "across the screen" as "along `v`".
 * `null` when the two ends are one point: a line through one point has no direction.
 */
export interface TrunkLine {
  u: [number, number];
  v: [number, number];
}

/** Read point slots by declaration, even when a prototype supplies a value. */
export function pointIssue(point: unknown): string | null {
  if (!Array.isArray(point)) return `is ${String(point)}; a point [x, y] is required`;
  if (point.length !== 2) return `has ${point.length} slots; a point [x, y] requires two`;
  for (const i of [0, 1]) {
    const axis = i === 0 ? 'x' : 'y';
    if (!Object.hasOwn(point, i)) return `has no declared ${axis} coordinate; a finite number is required`;
    if (!Number.isFinite(point[i])) return `has ${axis} = ${String(point[i])}; a finite number is required`;
  }
  return null;
}

function requirePoint(point: readonly [number, number], object: string): void {
  const detail = pointIssue(point);
  if (detail !== null) throw new PartsError([{ code: 'PROPOSE_JOINT_POINT', object, detail }]);
}

export function trunkLineOf(neck: readonly [number, number], hip: readonly [number, number]): TrunkLine | null {
  requirePoint(neck, 'trunk neck');
  requirePoint(hip, 'trunk hip');
  const dx = hip[0] - neck[0];
  const dy = hip[1] - neck[1];
  const len = edgeLength(dx, dy);
  if (!Number.isFinite(len)) {
    throw new PartsError([{
      code: 'PROPOSE_JOINT_TRUNK_LINE',
      object: `trunk from neck [${neck.join(', ')}] to hip [${hip.join(', ')}]`,
      detail: `the line's length is ${len}; a finite length in rig pixels is required`,
    }]);
  }
  if (len === 0) return null;
  const u: [number, number] = [dx / len, dy / len];
  return { u, v: [u[1], -u[0]] };
}

export function along(p: readonly [number, number], d: readonly [number, number], k: number): [number, number] {
  return [p[0] + k * d[0], p[1] + k * d[1]];
}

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

export function artDistance(m: Mask, at: readonly [number, number]): number {
  requirePoint(at, 'art distance point');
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

export function fmtAt(p: readonly [number, number]): string {
  return `[${pyFixed(p[0], 1)}, ${pyFixed(p[1], 1)}]`;
}

export function said(n: KeypointName, j: RigJoint): string {
  const score = j.score === null ? '' : ` (score ${JSON.stringify(j.score)}, the producer's)`;
  if (j.at === null) return j.state === 'occluded' ? `${n} occluded with no position${score}` : `${n} missing${j.listed ? '' : ' (not listed)'}${score}`;
  return `${n} ${j.state} at ${fmtAt(j.at)}${score}`;
}

export function usedAs(j: RigJoint): string {
  return j.state === 'observed' ? 'used as given' : "used as the producer's estimate";
}
