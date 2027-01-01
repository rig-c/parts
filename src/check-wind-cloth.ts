import { PartsError } from './errors.ts';
import type { RigSpec } from '@rig-c/core/rig';
import { expandStops } from '@rig-c/core/stop';
import { isRecord, round3 } from './check-motion-frames.ts';
import { geometryProblem } from './check-motion-geometry.ts';
import { checkRow } from './checkrow.ts';
import { edgeLength } from './length.ts';
import type { LoopPhysics } from './check-inputs.ts';
import type { BoneTrack } from './instruments.ts';

/**
 * `CLOTH_SETTLES` (issue #501): every physics chain read by its tip on the
 * idle as `check` renders it (physics on, rigc's default environment) — a
 * **warning, never a bar**. The owner's ruling: cloth at rest while the
 * character stands can be intended, so the line names the chain, the time its
 * tip comes to rest and the floor, and moves neither the exit status nor
 * `check: PASS`; the summary counts it apart from the bars.
 *
 * Why it exists: `CHAIN_LAG` reads the idle's keyed chains off `motion.json`
 * and `TIP_OVER_ROOT` the idle's posed parts, and neither reads what a
 * physics constraint does with a chain nothing above it moves. A skirt hung
 * from `hip` under an idle that keys only the breath is pushed by rigc's
 * reset at frame 0 and then comes to rest, and every bar passes.
 *
 * A chain is a physics leaf — a bone carrying a physics constraint (rig.json's
 * `constraints` or motion.json's `physics`) with no such bone under it — and
 * the physics bones above it, as far as the run of them goes. Its tip is the
 * leaf's end (origin plus `length` along its world x axis), or its origin when
 * the leaf has no length. Its speed between two frames is the tip's distance
 * over their time; it **settles** at the first frame from which every speed
 * to the idle's last frame is under {@link CLOTH_SETTLE_FLOOR}, and the line
 * warns when one does — that is, before the loop's length is out.
 */
export const CLOTH_LINE = 'CLOTH_SETTLES';

/**
 * The floor, rig px per second — half the slowest tip a keyed bone drives on
 * the public examples, the repository's floor rule (half the weaker figure).
 * Measured for issue #501 with this port's build of each example (rig-c
 * 2.60.0, `check`'s idle at 12 fps, physics on): over the 31 physics chains an
 * idle key drives — a keyed bone at or above the leaf (`demo` 12,
 * `reference-sample` 1, `scarf` 11, `wind` 7) — the slowest frame-to-frame tip
 * speed is `scarf`'s `skirt_l2`, 0.03388; the ten no key drives (`wind`'s
 * skirt, its eight trees and its swing, and `reference-sample`'s `hip_jiggle`)
 * fall under half of it, from 0 s (`hip_jiggle`, which never moves) to 2.75 s
 * on a 3.333 s idle, and end at 0.0025 rig px/s or less. `reference-demo`
 * declares no physics constraint.
 */
export const CLOTH_SETTLE_FLOOR = 0.01694;

/** The floor as the console and `check.json` state it. */
export const CLOTH_FLOOR_TEXT = `a chain settles at the first frame from which its tip moves slower than ${CLOTH_SETTLE_FLOOR} rig px/s to the idle's last frame — half the slowest tip an idle key drives on the public examples (scarf's skirt_l2, 0.03388 rig px/s)`;

/** The consumer's two levers, as the console and `check.json` state them. */
export const CLOTH_LEVERS_TEXT = "a chain at rest moves again when the world or the body does: an environment at render (rigc render --environment, wind and gravity in time; AUTHORING §3, What moves them, has a worked schedule) or a consumer's animation that moves the bone it hangs from; the drafted idle keys no hip (rig-c/parts#502)";

/** One physics chain as the line reads it. */
export interface ClothRow {
  /** The leaf: the physics bone with no physics bone under it. */
  tip: string;
  /** The topmost physics bone of the run the leaf ends. */
  root: string;
  /** Physics bones from root to tip. */
  links: number;
  /** What was tracked: the leaf's end, or its origin when it has no `length`. */
  point: 'end' | 'origin';
  /** The time of the frame from which the tip stays under the floor; null when it never does. */
  settles_at: number | null;
  /** The fastest and slowest frame-to-frame speeds of the point, rig px/s, four significant figures. */
  max_rig_px_per_s: number;
  min_rig_px_per_s: number;
}

/** The line: `WARN` with a chain that settles, `CLEAR` with none, `SKIP` with no chain or no idle. */
export interface ClothLine {
  status: 'WARN' | 'CLEAR' | 'SKIP';
  reason?: string;
  fps: number;
  frames: number;
  duration: number;
  floor_rig_px_per_s: number;
  floor: string;
  levers: string;
  /** Rows that settle: the WARN lines. */
  warnings: number;
  rows: ClothRow[];
}

/**
 * The physics chains of a rig, leaf by leaf in rig.json's bone order: each
 * bone a physics constraint names with no such bone under it, and how far up
 * the run of physics bones above it goes.
 */
export function clothChains(rig: Record<string, unknown>, physics: readonly LoopPhysics[]): Array<{ tip: string; root: string; links: number; length: number }> {
  if (physics.length === 0) return [];
  const bad = (object: string, detail: string): never => {
    throw new PartsError([{ code: 'CHECK_CLOTH_CHAIN', object, detail }]);
  };
  const bones: unknown[] = Array.isArray(rig.bones) && Object.hasOwn(rig, 'bones') ? rig.bones : [];
  const parent = new Map<string, string | null>();
  const length = new Map<string, number>();
  let expanded: Map<string, number> | undefined;
  const expandedIndex = (name: string): number | undefined => {
    // The line walks authored chains. A core stop may also declare a valid generated target or parent.
    if (expanded === undefined && Object.hasOwn(rig, 'stops') && Array.isArray(rig.stops)) {
      expanded = new Map(expandStops(rig as unknown as RigSpec, 'rig.json').bones.map((bone, i) => [bone.name, i]));
    }
    return expanded?.get(name);
  };
  for (let i = 0; i < bones.length; i++) {
    const bone = bones[i];
    if (!Object.hasOwn(bones, i) || !isRecord(bone) || !Object.hasOwn(bone, 'name') ||
      typeof bone.name !== 'string' || bone.name.length === 0) {
      return bad(`rig.json bones[${i}]`, 'requires an own, non-empty bone name to identify the chain');
    }
    const name = bone.name;
    if (parent.has(name)) {
      return bad(`rig.json bones[${i}]`, `repeats "${name}"; the chain needs one bone per name`);
    }
    const above = Object.hasOwn(bone, 'parent') ? bone.parent : undefined;
    if (above !== undefined) {
      const follows = typeof above === 'string' &&
        (parent.has(above) || (expandedIndex(above) ?? Infinity) < (expandedIndex(name) ?? -1));
      if (!follows) {
        const found = typeof above === 'string' ? JSON.stringify(above) : typeof above;
        return bad(`rig.json bone "${name}"`, `parent ${found} must resolve before the child in the chain`);
      }
    }
    parent.set(name, typeof above === 'string' ? above : null);
    if (typeof bone.length === 'number' && Number.isFinite(bone.length) && Object.hasOwn(bone, 'length')) length.set(name, bone.length);
  }
  const held = new Set<string>();
  for (let i = 0; i < physics.length; i++) {
    const p = physics[i];
    if (!Object.hasOwn(physics, i) || !isRecord(p) || !Object.hasOwn(p, 'bone') || typeof p.bone !== 'string') {
      return bad(`cloth physics[${i}]`, 'the constraint must name its own target bone');
    }
    if (!parent.has(p.bone) && expandedIndex(p.bone) === undefined) {
      return bad(`${p.in} physics constraint "${p.name}"`, `target "${p.bone}" must resolve to a bone in the rig`);
    }
    held.add(p.bone);
  }
  const above = (b: string, a: string): boolean => {
    for (let p = parent.get(b) ?? null; p !== null; p = parent.get(p) ?? null) {
      if (p === a) return true;
    }
    return false;
  };
  const out: Array<{ tip: string; root: string; links: number; length: number }> = [];
  for (const b of parent.keys()) {
    if (!held.has(b) || [...held].some((o) => o !== b && above(o, b))) continue;
    let root = b;
    let links = 1;
    for (let p = parent.get(b) ?? null; p !== null && held.has(p); p = parent.get(p) ?? null) {
      root = p;
      links++;
    }
    out.push({ tip: b, root, links, length: length.get(b) ?? 0 });
  }
  return out;
}

/** One chain's row off its leaf's bone track: the point, the speeds, and when it settles under the floor. */
export function clothRow(chain: { tip: string; root: string; links: number; length: number }, track: BoneTrack, floor: number = CLOTH_SETTLE_FLOOR): ClothRow {
  const L = chain.length;
  const object = `cloth tip "${chain.tip}"`;
  if (track.bone !== chain.tip) return geometryProblem(object, `track names "${track.bone}"; the chain's tip track is required`);
  if (track.frames.length !== track.times.length) {
    return geometryProblem(object, `has ${track.frames.length} transforms and ${track.times.length} times; one time per frame is required`);
  }
  const speeds: number[] = [];
  let maxSpeed = 0;
  let minSpeed = Infinity;
  let previous: { x: number; y: number; time: number } | undefined;
  for (let i = 0; i < track.frames.length; i++) {
    const w = track.frames[i];
    const time = track.times[i];
    if (!Object.hasOwn(track.frames, i) || !Object.hasOwn(track.times, i) ||
      !isRecord(w) || !Number.isFinite(time) ||
      !(['worldX', 'worldY', 'a', 'c'] as const).every(k => Object.hasOwn(w, k) && Number.isFinite(w[k]))) {
      return geometryProblem(object, `frame ${i} requires an own finite time and finite worldX, worldY, a and c`);
    }
    const x = w.worldX + L * w.a;
    const y = w.worldY + L * w.c;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return geometryProblem(object, `frame ${i} produces tip [${x}, ${y}]; finite coordinates are required`);
    if (previous !== undefined) {
      const dt = time - previous.time;
      if (!(dt > 0) || !Number.isFinite(dt)) return geometryProblem(object, `frame ${i} time ${time} follows ${previous.time}; a finite positive interval is required`);
      const speed = edgeLength(x - previous.x, y - previous.y) / dt;
      if (!Number.isFinite(speed)) return geometryProblem(object, `frame ${i} tip speed is ${speed}; a finite speed is required`);
      speeds.push(speed);
      maxSpeed = Math.max(maxSpeed, speed);
      minSpeed = Math.min(minSpeed, speed);
    }
    previous = { x, y, time };
  }
  let s = speeds.length;
  while (s > 0 && speeds[s - 1] < floor) s--;
  const fastest = sig4(maxSpeed);
  if (!Number.isFinite(fastest)) return geometryProblem(object, `tip speed ${maxSpeed} overflows at four significant figures; a finite speed is required`);
  return {
    ...checkRow('CLOTH_SETTLES.rows', 'rig', speeds.length > 0 && s < speeds.length, []),
    tip: chain.tip,
    root: chain.root,
    links: chain.links,
    point: L > 0 ? 'end' : 'origin',
    settles_at: speeds.length > 0 && s < speeds.length ? round3(track.times[s]) : null,
    max_rig_px_per_s: fastest,
    min_rig_px_per_s: speeds.length === 0 ? 0 : sig4(minSpeed),
  };
}

/** The line from its rows: WARN when a chain settles, CLEAR when none does, SKIP with the reason when nothing was read. */
export function clothLine(rows: ClothRow[], fps: number, frames: number, duration: number, reason?: string): ClothLine {
  const warnings = rows.filter((r) => r.settles_at !== null).length;
  return {
    status: reason !== undefined ? 'SKIP' : warnings > 0 ? 'WARN' : 'CLEAR',
    ...(reason === undefined ? {} : { reason }),
    fps,
    frames,
    duration: round3(duration),
    floor_rig_px_per_s: CLOTH_SETTLE_FLOOR,
    floor: CLOTH_FLOOR_TEXT,
    levers: CLOTH_LEVERS_TEXT,
    warnings,
    rows,
  };
}

/** One warning as the console prints it. */
export function clothWarnText(r: ClothRow, duration: number): string {
  const chain = r.links === 1 ? `"${r.tip}"` : `"${r.root}" .. "${r.tip}"`;
  return `WARN chain ${chain} (${r.links} physics link(s)) settles at ${r.settles_at ?? ''} s of the ${round3(duration)} s idle — its tip's ${r.point} under ${CLOTH_SETTLE_FLOOR} rig px/s from there to the last frame (fastest on the idle ${r.max_rig_px_per_s} rig px/s)`;
}

/** Four significant figures: a figure that may be a rounding residue near 1e-12 keeps its size rather than reading 0. */
export function sig4(x: number): number {
  return x === 0 ? 0 : Number(x.toPrecision(4));
}
