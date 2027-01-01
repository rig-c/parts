import { ENVIRONMENT_SPEC } from '@rig-c/core/environment';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type RigcRunner, rigcFailed } from './check-gate.ts';
import type { MotionSeamPair, MotionSeamWorldRow } from './check-motion-cells.ts';
import { checkRow } from './checkrow.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { WIND_BAND_LINE, WIND_BAND_RULE, WIND_BAND_SPEC, checkWindSweep, type WindBandSpec } from './check-wind-spec.ts';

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
export function measureWindBandWith(
  readMotionSeamWorldRows: (dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[]) => MotionSeamWorldRow[],
  renderMax: number,
  wb: WindBandSpec,
  buildDir: string,
  scratchDir: string,
  animationNames: readonly string[],
  rigc: RigcRunner,
  plant: WindBandPlant = {},
): WindBandLine {
  checkWindSweep(wb, animationNames);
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
    const rendered = rigc(['render', '--candidate', buildDir, '--seam', list, '--fps', String(wb.fps), '--max', String(renderMax), '--environment', schedulePath, '--out', renderDir]);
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
