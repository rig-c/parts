import { isRecord, round3, round6, FOLD_RENDER_MAX, type MotionSeamPair, type MotionSeamWorldRow, readMotionSeamWorldRows } from './check-motion.ts';
import { checkRow } from './checkrow.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import type { BoneTrack } from './instruments.ts';
import { ENVIRONMENT_SPEC, EnvironmentError, readEnvironmentSchedule } from '@rig-c/core/environment';
import { edgeLength } from './length.ts';
import { type CheckInputs, type LoopPhysics, withoutPhysics } from './check-inputs.ts';
import { type RigcRunner, rigcFailed } from './check-gate.ts';

// ---------------------------------------------------------------------------
// cloth that comes to rest on the idle (issue #501; the line is {@link CLOTH_LINE}'s)
// ---------------------------------------------------------------------------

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
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const length = new Map(bones.map((b) => [String(b.name), typeof b.length === 'number' && Number.isFinite(b.length) ? b.length : 0]));
  const held = new Set(physics.map((p) => p.bone));
  const above = (b: string, a: string): boolean => {
    const seen = new Set<string>();
    for (let p = parent.get(b) ?? null; p !== null && !seen.has(p); p = parent.get(p) ?? null) {
      if (p === a) return true;
      seen.add(p);
    }
    return false;
  };
  const out: Array<{ tip: string; root: string; links: number; length: number }> = [];
  for (const b of bones.map((x) => String(x.name))) {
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
  const pts = track.frames.map((w) => [w.worldX + L * w.a, w.worldY + L * w.c]);
  const speeds: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const dt = track.times[i] - track.times[i - 1];
    speeds.push(dt > 0 ? edgeLength(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) / dt : Infinity);
  }
  let s = speeds.length;
  while (s > 0 && speeds[s - 1] < floor) s--;
  return {
    ...checkRow('CLOTH_SETTLES.rows', 'rig', speeds.length > 0 && s < speeds.length, []),
    tip: chain.tip,
    root: chain.root,
    links: chain.links,
    point: L > 0 ? 'end' : 'origin',
    settles_at: speeds.length > 0 && s < speeds.length ? round3(track.times[s]) : null,
    max_rig_px_per_s: speeds.length === 0 ? 0 : sig4(Math.max(...speeds)),
    min_rig_px_per_s: speeds.length === 0 ? 0 : sig4(Math.min(...speeds)),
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

// ---------------------------------------------------------------------------
// the world the readings are taken in (issue #538)
// ---------------------------------------------------------------------------

/** The refusal of a schedule `check --environment` names: rigc's reader's sentence, or rigc render's, verbatim. */
export const ENVIRONMENT_RULE = 'CHECK_ENVIRONMENT';

/** What `check.json` records of the schedule under `--environment`: provenance, not a bar. */
export interface CheckEnvironment {
  /** The path as the command line gave it — never resolved, so the record holds no directory the caller did not type. */
  path: string;
  /** The sha256 of the file's bytes as read, the bytes rigc's reader read. */
  sha256: string;
  /** How many steps rigc's reader read off it. */
  steps: number;
}

export function environmentRefused(given: string, sentence: string): PartsError {
  return new PartsError([{ code: ENVIRONMENT_RULE, object: given, detail: sentence }]);
}

/**
 * `--environment <file>` read once, before anything is built (issue #538): the file's bytes hashed and handed to
 * rig-c's own reader, `readEnvironmentSchedule` (`@rig-c/core/environment`), which refuses every malformed schedule
 * — a `spec` other than {@link ENVIRONMENT_SPEC}, a key it does not read, no step, a `t` that is not finite, at or
 * above 0 and after the step before, a `wind` or `gravity` that is not a pair of finite numbers, a step that changes
 * nothing — by entry, field, the value found and the value required. Nothing here reads the schedule's meaning: its
 * sentence is carried as {@link ENVIRONMENT_RULE}'s detail, verbatim, and a path with no file at it is worded as
 * `rigc render --environment` words it. What a well-formed schedule cannot do to this rig — move a rig with no
 * physics constraint, change a half no constraint answers, fall after the last frame drawn — is rigc render's to
 * refuse, and {@link runCheck} carries that sentence the same way.
 */
export function readCheckEnvironment(given: string): CheckEnvironment {
  const path = resolve(given);
  if (!existsSync(path) || !statSync(path).isFile()) throw environmentRefused(given, `--environment ${given}: nothing at ${path} — it takes a schedule file { "spec": "${ENVIRONMENT_SPEC}", "steps": [...] }`);
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (err) {
    throw environmentRefused(given, `--environment ${given}: not readable — ${(err as Error).message}`);
  }
  try {
    const steps = readEnvironmentSchedule(bytes.toString('utf8'), given);
    return { path: given, sha256: createHash('sha256').update(bytes).digest('hex'), steps: steps.length };
  } catch (err) {
    if (err instanceof EnvironmentError) throw environmentRefused(given, err.message);
    throw err;
  }
}

/** The line `check` prints under `--environment`, beside rigc's identity: which schedule, by path and digest, and which renders it poses. */
export function environmentLine(env: CheckEnvironment): string {
  return `environment: ${env.path}, ${ENVIRONMENT_SPEC}, ${env.steps} step(s), sha256 ${env.sha256.slice(0, 16)} — every render a bar or a warning reads with the physics on is posed under it; the physics-off, setup-pose and loop renders are not`;
}

// ---------------------------------------------------------------------------
// the steady-wind seam band (issue #590)
// ---------------------------------------------------------------------------

/** The spec id of a `--wind-band` file (issue #590). */
export const WIND_BAND_SPEC = 'rig-parts-wind-band/1';
/** The refusal rule of `--wind-band` (issue #590). */
export const WIND_BAND_RULE = 'CHECK_WIND_BAND';
/** The reported line `--wind-band` writes to `check.json` and the console (issue #590). */
export const WIND_BAND_LINE = 'WIND_BAND';
/** Maximum number of steps `(max - min) / step` a `--wind-band` sweep may take. */
export const WIND_BAND_MAX_STEPS = 64;

const WIND_BAND_KEYS = ['spec', 'min', 'max', 'step', 'fps', 'max_gap', 'max_ghost', 'pairs'] as const;
export const WIND_BAND_SCRATCH = '_wind_band';

/** Parsed `--wind-band <spec.json>` specification (issue #590). Every field is required; nothing falls back. */
export interface WindBandSpec {
  path: string;
  sha256: string;
  min: number;
  max: number;
  step: number;
  steps: number[];
  fps: number;
  max_gap: number;
  max_ghost: number;
  pairs: Array<{ pair: string; a: string; b: string }>;
}

/** First step where a seam pair exceeds `max_gap` or `max_ghost` below or above its holding band. */
export interface WindBandBreak {
  x: number;
  kind: 'gap' | 'ghost';
  px: number;
  bar: number;
  animation: string;
  frame: number;
}

/** Per-step steady-wind seam reading for one pair across all animations. */
export interface WindBandStepReading {
  x: number;
  holds: boolean;
  gap_max_px: number;
  ghost_max_px: number;
}

/** One declared seam pair's steady-wind band and worst readings across the swept range. */
export interface WindBandPairRow {
  pair: string;
  a: string;
  b: string;
  holds_all: boolean;
  holds_from: number | null;
  holds_to: number | null;
  first_break_below: WindBandBreak | null;
  first_break_above: WindBandBreak | null;
  worst_gap: { x: number; px: number; animation: string; frame: number | null };
  worst_ghost: { x: number; px: number; animation: string; frame: number | null };
  steps: WindBandStepReading[];
}

/** `check.json`'s `WIND_BAND` block (issue #590): REPORTED, never a bar. */
export interface WindBandLine {
  status: 'REPORTED';
  spec: typeof WIND_BAND_SPEC;
  path: string;
  sha256: string;
  steady_wind_only: true;
  gravity: [0, 1];
  min: number;
  max: number;
  step: number;
  steps: number[];
  fps: number;
  animations: string[];
  max_gap: number;
  max_ghost: number;
  holds_from: number | null;
  holds_to: number | null;
  pairs_holding_all: number;
  pairs: WindBandPairRow[];
}

/** Planted mutants for negative controls on `WIND_BAND`. */
export interface WindBandPlant {
  /** Mutant: ignore gap/ghost bar violations so every step is reported as holding. */
  ignoreBreaks?: boolean;
  /** Mutant: suppress per-pair breaking console lines. */
  silentPairs?: boolean;
}

/**
 * Read and validate `--wind-band <spec.json>` before anything is built (issue #590).
 * Every field (`spec`, `min`, `max`, `step`, `fps`, `max_gap`, `max_ghost`, `pairs`) is
 * required; nothing falls back to `SEAM_OVER_MOTION`'s pairs, floor or fps.
 */
export function readWindBand(given: string): WindBandSpec {
  const path = resolve(given);
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new PartsError([
      {
        code: WIND_BAND_RULE,
        object: given,
        detail: `--wind-band ${given}: nothing at ${path} — it takes a wind-band spec { "spec": "${WIND_BAND_SPEC}", ${WIND_BAND_KEYS.slice(1).map((k) => `"${k}"`).join(', ')} }`,
      },
    ]);
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (err) {
    throw new PartsError([{ code: WIND_BAND_RULE, object: given, detail: `--wind-band ${given}: not readable — ${(err as Error).message}` }]);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString('utf8'));
  } catch (err) {
    throw new PartsError([{ code: WIND_BAND_RULE, object: given, detail: `does not parse as JSON — ${(err as Error).message}; a ${WIND_BAND_SPEC} object is required` }]);
  }
  if (!isRecord(raw)) {
    throw new PartsError([{ code: WIND_BAND_RULE, object: given, detail: `is ${Array.isArray(raw) ? 'an array' : typeof raw}; a ${WIND_BAND_SPEC} JSON object is required` }]);
  }
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => {
    problems.push({ code: WIND_BAND_RULE, object, detail });
  };
  for (const k of Object.keys(raw)) {
    if (!(WIND_BAND_KEYS as readonly string[]).includes(k)) {
      bad(`${given} "${k}"`, `unknown key; ${WIND_BAND_SPEC} takes ${WIND_BAND_KEYS.join(', ')}`);
    }
  }
  for (const k of WIND_BAND_KEYS) {
    if (!Object.hasOwn(raw, k)) {
      bad(`${given} "${k}"`, `is missing; ${WIND_BAND_SPEC} requires every field (${WIND_BAND_KEYS.join(', ')}) and guesses none`);
    }
  }
  if (Object.hasOwn(raw, 'spec') && raw.spec !== WIND_BAND_SPEC) {
    bad(`${given} "spec"`, `is ${JSON.stringify(raw.spec)}; "${WIND_BAND_SPEC}" is required`);
  }
  const finite = (k: 'min' | 'max' | 'step'): number | null => {
    if (!Object.hasOwn(raw, k)) return null;
    const v = raw[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      bad(`${given} "${k}"`, `is ${JSON.stringify(v)}; a finite number is required`);
      return null;
    }
    return v;
  };
  const min = finite('min');
  const max = finite('max');
  const step = finite('step');
  const steps: number[] = [];
  if (min !== null && max !== null && min >= max) {
    bad(`${given} "min".."max"`, `min is ${min} and max is ${max}; min < max is required`);
  }
  if (step !== null && step <= 0) {
    bad(`${given} "step"`, `is ${step}; a positive number (> 0) is required`);
  }
  if (min !== null && max !== null && step !== null && min < max && step > 0) {
    const rawCount = (max - min) / step;
    const count = Math.round(rawCount);
    if (!Number.isFinite(rawCount) || Math.abs(rawCount - count) > 1e-6) {
      bad(`${given} "step"`, `(max - min) / step is ${rawCount}; an integer number of steps (within 1e-6) is required so the sweep lands on max ${max}`);
    } else if (count < 1 || count > WIND_BAND_MAX_STEPS) {
      bad(`${given} "step"`, `sweeps ${count} step(s) (${count + 1} wind points); between 1 and ${WIND_BAND_MAX_STEPS} steps is required`);
    } else {
      for (let k = 0; k <= count; k++) steps.push(k === count ? round6(max) : round6(min + k * step));
    }
  }
  if (Object.hasOwn(raw, 'fps')) {
    if (typeof raw.fps !== 'number' || !Number.isInteger(raw.fps) || raw.fps < 1) {
      bad(`${given} "fps"`, `is ${JSON.stringify(raw.fps)}; a positive integer (>= 1) is required`);
    }
  }
  for (const k of ['max_gap', 'max_ghost'] as const) {
    if (!Object.hasOwn(raw, k)) continue;
    const v = raw[k];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
      bad(`${given} "${k}"`, `is ${JSON.stringify(v)}; a non-negative integer (>= 0) is required`);
    }
  }
  const pairs: Array<{ pair: string; a: string; b: string }> = [];
  if (Object.hasOwn(raw, 'pairs')) {
    if (!Array.isArray(raw.pairs) || raw.pairs.length === 0) {
      bad(`${given} "pairs"`, `is ${JSON.stringify(raw.pairs)}; a non-empty array of "<a>|<b>" or "<a>:<b>" slot pairs is required`);
    } else {
      const seen = new Set<string>();
      raw.pairs.forEach((entry, i) => {
        const at = `${given} pairs[${i}]`;
        if (typeof entry !== 'string') {
          bad(at, `is ${JSON.stringify(entry)}; a string "<a>|<b>" or "<a>:<b>" naming two distinct slots is required`);
          return;
        }
        const m = /^([^|:]+)[|:]([^|:]+)$/.exec(entry);
        const a = m?.[1]?.trim() ?? '';
        const b = m?.[2]?.trim() ?? '';
        if (m === null || a === '' || b === '' || a !== m[1] || b !== m[2] || a === b) {
          bad(at, `is ${JSON.stringify(entry)}; "<a>|<b>" or "<a>:<b>" naming two distinct non-empty slots is required`);
          return;
        }
        const canon = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (seen.has(canon)) {
          bad(at, `names "${a}|${b}", which duplicates an earlier pair in pairs`);
          return;
        }
        seen.add(canon);
        pairs.push({ pair: `${a}|${b}`, a, b });
      });
    }
  }
  refuseIfAny(problems);
  return {
    path: given,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    min: min as number,
    max: max as number,
    step: step as number,
    steps,
    fps: raw.fps as number,
    max_gap: raw.max_gap as number,
    max_ghost: raw.max_ghost as number,
    pairs,
  };
}

function rigAnswersWind(rig: Record<string, unknown>, motion: Record<string, unknown>): boolean {
  const constraints = Array.isArray(rig.constraints) ? rig.constraints.filter(isRecord) : [];
  for (const c of constraints) {
    if (c.type === 'physics' && typeof c.wind === 'number' && c.wind !== 0) return true;
  }
  if (isRecord(motion.physics)) {
    for (const e of Object.values(motion.physics)) {
      if (isRecord(e) && typeof e.wind === 'number' && e.wind !== 0) return true;
    }
  }
  if (isRecord(motion.animations)) {
    for (const a of Object.values(motion.animations)) {
      const tracks = isRecord(a) && Array.isArray(a.tracks) ? a.tracks.filter(isRecord) : [];
      for (const t of tracks) {
        if ('physics' in t && t.property === 'wind' && Array.isArray(t.keys) && t.keys.length > 0) return true;
      }
    }
  }
  return false;
}

/**
 * Resolve every slot in `wb.pairs` against `rig.json`, check that `motion.json` holds at least one animation,
 * and check that the rig declares a wind-responsive physics constraint before `rigc build` runs (issue #590).
 */
export function resolveWindBand(wb: WindBandSpec, inp: Pick<CheckInputs, 'rig' | 'rigPath' | 'motion' | 'motionPath'>): void {
  const problems: Problem[] = [];
  const slotList = (Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((s) => String(s.name));
  const slotSet = new Set(slotList);
  for (const p of wb.pairs) {
    const missing = [p.a, p.b].filter((n) => !slotSet.has(n));
    if (missing.length > 0) {
      problems.push({
        code: WIND_BAND_RULE,
        object: `${wb.path} pair "${p.pair}"`,
        detail: `names ${missing.map((n) => `slot "${n}"`).join(' and ')}, which ${inp.rigPath} does not have (slots: ${slotList.join(', ')})`,
      });
    }
  }
  if (!(isRecord(inp.motion.animations) && Object.keys(inp.motion.animations).length > 0)) {
    problems.push({
      code: WIND_BAND_RULE,
      object: wb.path,
      detail: `${inp.motionPath} holds no animation, so check renders no frame a wind-band sweep could pose`,
    });
  }
  if (withoutPhysics(inp.rig, inp.motion) === null) {
    problems.push({
      code: WIND_BAND_RULE,
      object: wb.path,
      detail: `${inp.rigPath} declares no physics constraint, so no wind moves anything in it`,
    });
  } else if (!rigAnswersWind(inp.rig, inp.motion)) {
    problems.push({
      code: WIND_BAND_RULE,
      object: wb.path,
      detail: `no physics constraint in ${inp.rigPath} or ${inp.motionPath} answers wind (every constraint has wind 0), so a wind sweep moves nothing in it`,
    });
  }
  refuseIfAny(problems);
}

function holdingSpan(holdsAt: readonly boolean[], steps: readonly number[]): { start: number; end: number } | null {
  const runs: Array<{ start: number; end: number }> = [];
  let i = 0;
  while (i < holdsAt.length) {
    if (!holdsAt[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < holdsAt.length && holdsAt[j + 1]) j++;
    runs.push({ start: i, end: j });
    i = j + 1;
  }
  if (runs.length === 0) return null;
  const distToDefault = (r: { start: number; end: number }): number => {
    const lo = steps[r.start];
    const hi = steps[r.end];
    return 1 >= lo && 1 <= hi ? 0 : Math.min(Math.abs(1 - lo), Math.abs(1 - hi));
  };
  return [...runs].sort((a, b) => distToDefault(a) - distToDefault(b) || (b.end - b.start) - (a.end - a.start) || a.start - b.start)[0];
}

/**
 * Sweep steady wind `wind: [x, 0], gravity: [0, 1]` at `t = 0` across `wb.steps` through `rigc render --seam`
 * (`--max 16`) and compute the holding band of each pair and of the rig overall (issue #590).
 */
export function measureWindBand(
  wb: WindBandSpec,
  buildDir: string,
  scratchDir: string,
  animationNames: readonly string[],
  rigc: RigcRunner,
  plant: WindBandPlant = {},
): WindBandLine {
  rmSync(scratchDir, { recursive: true, force: true });
  mkdirSync(scratchDir, { recursive: true });
  const list = wb.pairs.map((p) => `${p.a}:${p.b}`).join(',');
  const seamPairs: MotionSeamPair[] = wb.pairs.map((p) => ({ ...p, declared: [wb.path] }));
  const stepRows: MotionSeamWorldRow[][] = [];
  for (let idx = 0; idx < wb.steps.length; idx++) {
    const x = wb.steps[idx];
    const schedulePath = join(scratchDir, `step_${idx}.json`);
    const renderDir = join(scratchDir, `render_${idx}`);
    writeFileSync(schedulePath, JSON.stringify({ spec: ENVIRONMENT_SPEC, steps: [{ t: 0, wind: [x, 0], gravity: [0, 1] }] }));
    const rendered = rigc(['render', '--candidate', buildDir, '--seam', list, '--fps', String(wb.fps), '--max', String(FOLD_RENDER_MAX), '--environment', schedulePath, '--out', renderDir]);
    if (rendered.status !== 0) {
      refuseIfAny(rigcFailed(`render --seam (wind-band x = ${x})`, rendered, rendered.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
    }
    const rows = readMotionSeamWorldRows(renderDir, animationNames, wb.fps, seamPairs);
    rmSync(renderDir, { recursive: true, force: true });
    if (idx === 0) {
      const unbandedProblems: Problem[] = [];
      for (const p of wb.pairs) {
        if (!rows.some((r) => r.pair === p.pair && r.status === 'read' && r.banded > 0)) {
          unbandedProblems.push({
            code: WIND_BAND_RULE,
            object: `${wb.path} pair "${p.pair}"`,
            detail: `rigc read no seam band on any frame of ${animationNames.join(', ')}; the two slots share no setup-pose alpha overlap band to measure`,
          });
        }
      }
      refuseIfAny(unbandedProblems);
    }
    stepRows.push(rows);
  }

  const pairRows: WindBandPairRow[] = wb.pairs.map((p) => {
    const perStep = wb.steps.map((x, idx) => {
      const rows = stepRows[idx].filter((r) => r.pair === p.pair);
      let gapPx = 0;
      let gapAnim = animationNames[0] ?? 'idle';
      let gapFrame: number | null = null;
      let ghostPx = 0;
      let ghostAnim = animationNames[0] ?? 'idle';
      let ghostFrame: number | null = null;
      for (const r of rows) {
        if (r.gap.max_px > gapPx || (r.gap.max_px === gapPx && gapFrame === null && r.gap.worst !== null)) {
          gapPx = r.gap.max_px;
          gapAnim = r.animation;
          gapFrame = r.gap.worst?.index ?? null;
        }
        if (r.ghost.max_px > ghostPx || (r.ghost.max_px === ghostPx && ghostFrame === null && r.ghost.worst !== null)) {
          ghostPx = r.ghost.max_px;
          ghostAnim = r.animation;
          ghostFrame = r.ghost.worst?.index ?? null;
        }
      }
      const holds = plant.ignoreBreaks === true ? true : gapPx <= wb.max_gap && ghostPx <= wb.max_ghost;
      return { x, holds, gapPx, gapAnim, gapFrame, ghostPx, ghostAnim, ghostFrame };
    });

    const breakAt = (idx: number): WindBandBreak => {
      const s = perStep[idx];
      const gapOver = s.gapPx - wb.max_gap;
      const ghostOver = s.ghostPx - wb.max_ghost;
      const kind: 'gap' | 'ghost' = s.gapPx > wb.max_gap && (s.ghostPx <= wb.max_ghost || gapOver >= ghostOver) ? 'gap' : 'ghost';
      return {
        x: s.x,
        kind,
        px: kind === 'gap' ? s.gapPx : s.ghostPx,
        bar: kind === 'gap' ? wb.max_gap : wb.max_ghost,
        animation: kind === 'gap' ? s.gapAnim : s.ghostAnim,
        frame: (kind === 'gap' ? s.gapFrame : s.ghostFrame) ?? 0,
      };
    };

    const span = holdingSpan(perStep.map((s) => s.holds), wb.steps);
    const holdsAll = perStep.every((s) => s.holds);
    const worstGap = perStep.reduce((best, s) => (s.gapPx > best.gapPx ? s : best), perStep[0]);
    const worstGhost = perStep.reduce((best, s) => (s.ghostPx > best.ghostPx ? s : best), perStep[0]);

    return {
      ...checkRow('WIND_BAND.pairs', 'pair', !holdsAll, [p.a, p.b]),
      pair: p.pair,
      a: p.a,
      b: p.b,
      holds_all: holdsAll,
      holds_from: span === null ? null : wb.steps[span.start],
      holds_to: span === null ? null : wb.steps[span.end],
      first_break_below: span !== null && span.start > 0 ? breakAt(span.start - 1) : null,
      first_break_above: span === null ? breakAt(0) : span.end < wb.steps.length - 1 ? breakAt(span.end + 1) : null,
      worst_gap: { x: worstGap.x, px: worstGap.gapPx, animation: worstGap.gapAnim, frame: worstGap.gapFrame },
      worst_ghost: { x: worstGhost.x, px: worstGhost.ghostPx, animation: worstGhost.ghostAnim, frame: worstGhost.ghostFrame },
      steps: perStep.map((s) => ({ ...checkRow('WIND_BAND.pairs[].steps', 'pair', !s.holds, [p.a, p.b]), x: s.x, holds: s.holds, gap_max_px: s.gapPx, ghost_max_px: s.ghostPx })),
    };
  });

  const allHoldAt = wb.steps.map((_, idx) => pairRows.every((p) => p.steps[idx].holds));
  const overallSpan = holdingSpan(allHoldAt, wb.steps);

  return {
    status: 'REPORTED',
    spec: WIND_BAND_SPEC,
    path: wb.path,
    sha256: wb.sha256,
    steady_wind_only: true,
    gravity: [0, 1],
    min: wb.min,
    max: wb.max,
    step: wb.step,
    steps: wb.steps,
    fps: wb.fps,
    animations: [...animationNames],
    max_gap: wb.max_gap,
    max_ghost: wb.max_ghost,
    holds_from: overallSpan === null ? null : wb.steps[overallSpan.start],
    holds_to: overallSpan === null ? null : wb.steps[overallSpan.end],
    pairs_holding_all: pairRows.filter((p) => p.holds_all).length,
    pairs: pairRows,
  };
}

/**
 * Console lines for `WIND_BAND` (issue #590): one summary line with the steady-wind band and the count of pairs that
 * hold throughout, plus one `WIND_BAND:` line per pair that breaks inside the swept range.
 */
export function windBandLines(line: WindBandLine, plant: WindBandPlant = {}): string[] {
  const bandText =
    line.holds_from === null || line.holds_to === null
      ? `none of [${line.min}, ${line.max}]`
      : `[${line.holds_from}, ${line.holds_to}] of [${line.min}, ${line.max}]`;
  const summary =
    `${WIND_BAND_LINE}: ${line.status} — steady wind [x, 0], gravity [0, 1] at t = 0 over [${line.min}, ${line.max}] step ${line.step} (${line.steps.length} step(s) at ${line.fps} fps across ${line.animations.join(', ')}; bars gap <= ${line.max_gap}, ghost <= ${line.max_ghost}; steady wind only, does not measure gusts): ` +
    `band ${bandText}; ${line.pairs_holding_all}/${line.pairs.length} pair(s) hold throughout`;
  if (plant.silentPairs === true) return [summary];
  const breaking = line.pairs
    .filter((p) => !p.holds_all)
    .map((p) => {
      const pairBand = p.holds_from === null || p.holds_to === null ? 'holds nowhere' : `holds [${p.holds_from}, ${p.holds_to}]`;
      const fmtBreak = (dir: 'below' | 'above', b: WindBandBreak | null): string | null =>
        b === null ? null : `first break ${dir} at x = ${b.x} (${b.kind} ${b.px} > ${b.bar} in "${b.animation}" frame ${b.frame})`;
      const breaks = [fmtBreak('below', p.first_break_below), fmtBreak('above', p.first_break_above)].filter((s): s is string => s !== null).join('; ');
      return `${WIND_BAND_LINE}: pair "${p.pair}" — ${pairBand}; ${breaks}; worst gap ${p.worst_gap.px} at x = ${p.worst_gap.x}, worst ghost ${p.worst_ghost.px} at x = ${p.worst_ghost.x}`;
    });
  return [summary, ...breaking];
}

/** Four significant figures: a figure that may be a rounding residue near 1e-12 keeps its size rather than reading 0. */
export function sig4(x: number): number {
  return x === 0 ? 0 : Number(x.toPrecision(4));
}
