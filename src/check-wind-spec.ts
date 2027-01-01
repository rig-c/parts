import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { isRecord, round6 } from './check-motion-frames.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import type { CheckInputs } from './check-inputs.ts';

/** The spec id of a `--wind-band` file (issue #590). */
export const WIND_BAND_SPEC = 'rig-parts-wind-band/1';
/** The refusal rule of `--wind-band` (issue #590). */
export const WIND_BAND_RULE = 'CHECK_WIND_BAND';
/** The reported line `--wind-band` writes to `check.json` and the console (issue #590). */
export const WIND_BAND_LINE = 'WIND_BAND';
/** Maximum number of steps `(max - min) / step` a `--wind-band` sweep may take. */
export const WIND_BAND_MAX_STEPS = 64;

const WIND_BAND_KEYS = ['spec', 'min', 'max', 'step', 'fps', 'max_gap', 'max_ghost', 'pairs'] as const;
const PAIR_FORM = /^([^|:]+)[|:]([^|:]+)$/;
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

/**
 * Read and validate `--wind-band <spec.json>` before anything is built (issue #590).
 * Every field (`spec`, `min`, `max`, `step`, `fps`, `max_gap`, `max_ghost`, `pairs`) is
 * required; nothing falls back to `SEAM_OVER_MOTION`'s pairs, floor or fps.
 */
export function readWindBand(given: string): WindBandSpec {
  const path = resolve(given);
  let bytes: Buffer;
  try {
    if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
      throw new PartsError([{
        code: WIND_BAND_RULE,
        object: given,
        detail: `--wind-band ${given}: nothing at ${path} — it takes a wind-band spec { "spec": "${WIND_BAND_SPEC}", ${WIND_BAND_KEYS.slice(1).map((k) => `"${k}"`).join(', ')} }`,
      }]);
    }
    bytes = readFileSync(path);
  } catch (err) {
    if (err instanceof PartsError) throw err;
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
  let steps: number[] = [];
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
      const grid = Array.from({ length: count + 1 }, (_, k) => k === count ? max : min + k * step);
      steps = grid.map(round6);
      // Keep the usual six-decimal schedule unless rounding merges two declared samples.
      if (firstInvalidStep(steps) !== -1) steps = grid;
      const invalid = firstInvalidStep(steps);
      if (invalid !== -1) {
        bad(`${given} "step"`, `wind point ${invalid} is ${steps[invalid]} after ${steps[invalid - 1]}; finite, strictly ascending points are required`);
      }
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
        const m = PAIR_FORM.exec(entry);
        const a = m?.[1]?.trim() ?? '';
        const b = m?.[2]?.trim() ?? '';
        if (m === null || a === '' || b === '' || a !== m[1] || b !== m[2] || a === b) {
          bad(at, `is ${JSON.stringify(entry)}; "<a>|<b>" or "<a>:<b>" naming two distinct non-empty slots is required`);
          return;
        }
        if (entry.includes(',')) {
          bad(at, `is ${JSON.stringify(entry)}; slot names cannot contain commas because rigc --seam uses commas to separate pairs`);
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

function own(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function ownRecords(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((entry, i) => Object.hasOwn(value, i) && isRecord(entry)) : [];
}

function hasWindKeys(value: unknown): boolean {
  if (!Array.isArray(value) || value.length === 0) return false;
  for (let i = 0; i < value.length; i++) {
    const key: unknown = value[i];
    if (!Object.hasOwn(value, i) || !isRecord(key) || !Number.isFinite(own(key, 't'))) return false;
  }
  return true;
}

/**
 * Resolve every slot in `wb.pairs` against `rig.json`, check that `motion.json` holds at least one animation,
 * and check that the rig declares a wind-responsive physics constraint before `rigc build` runs (issue #590).
 */
export function resolveWindBand(wb: WindBandSpec, inp: Pick<CheckInputs, 'rig' | 'rigPath' | 'motion' | 'motionPath'>): void {
  const problems = windPairProblems(wb);
  const bad = (object: string, detail: string): void => {
    problems.push({ code: WIND_BAND_RULE, object, detail });
  };
  if (problems.length === 0) {
    const slots = new Map<string, number>();
    for (const s of ownRecords(own(inp.rig, 'slots'))) {
      const name = own(s, 'name');
      if (typeof name === 'string') slots.set(name, (slots.get(name) ?? 0) + 1);
    }
    for (const p of wb.pairs) {
      const at = `${wb.path} pair "${p.pair}"`;
      const missing = [p.a, p.b].filter(n => !slots.has(n));
      if (missing.length > 0) {
        bad(at, `names ${missing.map(n => `slot "${n}"`).join(' and ')}, which ${inp.rigPath} does not have (slots: ${[...slots.keys()].join(', ')})`);
      }
      for (const name of [p.a, p.b]) {
        const count = slots.get(name) ?? 0;
        if (count > 1) bad(at, `names slot "${name}", which ${inp.rigPath} declares ${count} times; exactly one is required`);
      }
    }
  }

  const animationTable = own(inp.motion, 'animations');
  const animations = isRecord(animationTable) ? Object.values(animationTable).filter(isRecord) : [];
  if (animations.length === 0) {
    bad(wb.path, `${inp.motionPath} holds no animation, so check renders no frame a wind-band sweep could pose`);
  }

  const motionTable = own(inp.motion, 'physics');
  const constraints: Array<{ name: unknown; value: Record<string, unknown>; path: string }> = [];
  for (const value of ownRecords(own(inp.rig, 'constraints'))) {
    if (own(value, 'type') === 'physics') constraints.push({ name: own(value, 'name'), value, path: inp.rigPath });
  }
  if (isRecord(motionTable)) {
    for (const [name, value] of Object.entries(motionTable)) {
      if (isRecord(value)) constraints.push({ name, value, path: inp.motionPath });
    }
  }
  if (constraints.length === 0) {
    bad(wb.path, `${inp.rigPath} declares no physics constraint, so no wind moves anything in it`);
  } else {
    let hasNonzeroWind = false;
    let hasMalformedWind = false;
    for (const { name, value, path } of constraints) {
      const wind = own(value, 'wind');
      if (wind === undefined) continue;
      if (typeof wind !== 'number' || !Number.isFinite(wind)) {
        const label = typeof name === 'string' ? JSON.stringify(name) : '(unnamed)';
        const shown = typeof wind === 'number' ? String(wind) : typeof wind === 'string' ? JSON.stringify(wind) : typeof wind;
        bad(`${path} physics constraint ${label}`, `"wind" is ${shown}; a finite number is required`);
        hasMalformedWind = true;
      } else if (wind !== 0) {
        hasNonzeroWind = true;
      }
    }
    const hasWindTrack = (): boolean => animations.some(animation =>
      ownRecords(own(animation, 'tracks')).some(track => {
        const target = own(track, 'physics');
        return own(track, 'property') === 'wind' && typeof target === 'string' && target !== '' &&
          constraints.some(({ name, value }) => target === '*' ? own(value, 'windGlobal') === true : name === target) &&
          hasWindKeys(own(track, 'keys'));
      }),
    );
    if (!hasNonzeroWind && !hasMalformedWind && !hasWindTrack()) {
      bad(wb.path, `no physics constraint in ${inp.rigPath} or ${inp.motionPath} answers wind (every constraint has wind 0), so a wind sweep moves nothing in it`);
    }
  }
  refuseIfAny(problems);
}

function firstInvalidStep(steps: readonly number[]): number {
  for (let i = 0; i < steps.length; i++) {
    if (!Object.hasOwn(steps, i) || !Number.isFinite(steps[i]) || (i > 0 && steps[i] <= steps[i - 1])) return i;
  }
  return -1;
}

function windPairProblems(wb: WindBandSpec): Problem[] {
  if (!Array.isArray(wb.pairs) || wb.pairs.length === 0) {
    return [{ code: WIND_BAND_RULE, object: `${wb.path} "pairs"`, detail: 'a non-empty array of named slot pairs is required' }];
  }
  const problems: Problem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < wb.pairs.length; i++) {
    const at = `${wb.path} pairs[${i}]`;
    const p: unknown = Object.hasOwn(wb.pairs, i) ? wb.pairs[i] : undefined;
    if (!isRecord(p) || !Object.hasOwn(p, 'a') || !Object.hasOwn(p, 'b') || !Object.hasOwn(p, 'pair') ||
      typeof p.a !== 'string' || typeof p.b !== 'string' || p.pair !== `${p.a}|${p.b}` || p.a === p.b ||
      p.a !== p.a.trim() || p.b !== p.b.trim() || p.pair.includes(',') || !PAIR_FORM.test(p.pair)) {
      problems.push({ code: WIND_BAND_RULE, object: at, detail: 'requires own fields a, b and pair naming two distinct slots in "<a>|<b>" form' });
      continue;
    }
    const key = p.a < p.b ? p.pair : `${p.b}|${p.a}`;
    if (seen.has(key)) {
      problems.push({ code: WIND_BAND_RULE, object: at, detail: `names "${p.pair}", which duplicates an earlier pair in pairs` });
    }
    seen.add(key);
  }
  return problems;
}

/** Direct callers of the sweep must supply the same measurable grid as the file reader. */
export function checkWindSweep(wb: WindBandSpec, animationNames: readonly string[]): void {
  const problems = windPairProblems(wb);
  if (!Number.isInteger(wb.fps) || wb.fps < 1) {
    problems.push({ code: WIND_BAND_RULE, object: `${wb.path} "fps"`, detail: `is ${wb.fps}; a positive integer (>= 1) is required` });
  }
  for (const key of ['max_gap', 'max_ghost'] as const) {
    if (!Number.isInteger(wb[key]) || wb[key] < 0) {
      problems.push({ code: WIND_BAND_RULE, object: `${wb.path} "${key}"`, detail: `is ${wb[key]}; a non-negative integer (>= 0) is required` });
    }
  }
  if (!Array.isArray(wb.steps) || wb.steps.length < 2 || wb.steps.length > WIND_BAND_MAX_STEPS + 1) {
    problems.push({ code: WIND_BAND_RULE, object: `${wb.path} "steps"`, detail: `requires 2 to ${WIND_BAND_MAX_STEPS + 1} wind points` });
  } else {
    const invalid = firstInvalidStep(wb.steps);
    if (invalid !== -1) {
      problems.push({
        code: WIND_BAND_RULE, object: `${wb.path} steps[${invalid}]`,
        detail: `found ${wb.steps[invalid]}; an own finite wind point strictly after the previous point is required`,
      });
    }
  }
  const names = new Set<string>();
  if (animationNames.length === 0) {
    problems.push({ code: WIND_BAND_RULE, object: wb.path, detail: 'requires at least one animation for the sweep to pose' });
  }
  for (let i = 0; i < animationNames.length; i++) {
    const name = animationNames[i];
    if (!Object.hasOwn(animationNames, i) || typeof name !== 'string' || name.length === 0 || names.has(name)) {
      problems.push({
        code: WIND_BAND_RULE, object: `${wb.path} animations[${i}]`,
        detail: `found ${typeof name === 'string' ? JSON.stringify(name) : typeof name}; a present, unique animation name is required`,
      });
    }
    names.add(name);
  }
  refuseIfAny(problems);
}
