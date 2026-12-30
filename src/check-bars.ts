import type { CheckBarId, CheckBarOutcome } from './check.ts';
import { FOLD_LINE, LEVEL_LINE, STRESS_LINE, LIMB_LINE, SWEEP_LINE, MOTION_SEAM_LINE } from './check-motion-bars.ts';
import { isRecord, seamFails } from './check-motion-frames.ts';

/** Loop: frame 0 vs the frame at t = duration, largest |d|, exactly this. */
export const LOOP_MAX_BAR = 0;

/** The judgement lines, in the order check.json and the console carry them. */
export const JUDGEMENT_LINES = ['BREATH_VISIBLE', 'BLINK_NO_HOLE', 'CHAIN_LAG', 'TIP_OVER_ROOT', 'STILL_REGIONS_DARK', 'TEXTURE_STRETCH'] as const;
export type JudgementName = (typeof JUDGEMENT_LINES)[number];

/** The base bars: the gate, the reference's two, then the judgement lines. */
export const BARS = ['gate', 'loop', 'seam', ...JUDGEMENT_LINES] as const;

/**
 * The bars a character's own check may have failed and `compose --accept`
 * still take (issue #203): every bar of {@link BARS} but the gate, which is
 * rig-c's and never accepted, {@link FOLD_LINE} (issue #320) and
 * {@link STRESS_LINE} (issue #347), and the failing body-root bar of
 * {@link MOTION_SEAM_LINE} (issue #686).
 */
export const ACCEPTABLE_BARS: readonly string[] = [...BARS.filter((b) => b !== 'gate'), FOLD_LINE, LEVEL_LINE, STRESS_LINE, LIMB_LINE, SWEEP_LINE, MOTION_SEAM_LINE];

/** Only fields that belong to the report can supply evidence for a pass. */
function own(record: Readonly<Record<string, unknown>>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function lineStatus(line: unknown): unknown {
  return isRecord(line) ? own(line, 'status') : undefined;
}

export function seamStatus(fig: Readonly<Record<string, unknown>>): CheckBarOutcome['status'] {
  const mean = own(fig, 'seam_mean'), pixels = own(fig, 'seam_px_over_40');
  const scale = own(fig, 'seam_frame_scale');
  // A rig without parts has no reading. A partial measurement is not that case.
  if (mean == null && pixels == null && scale == null) return 'SKIP';
  if (typeof mean !== 'number' || !Number.isFinite(mean) || mean < 0 ||
      typeof pixels !== 'number' || !Number.isInteger(pixels) || pixels < 0 ||
      (scale !== undefined && (typeof scale !== 'number' || !Number.isFinite(scale) || scale <= 0))) return 'FAIL';
  // A check.json written before issue #216 used frame pixels, so absent scale means 1.
  return seamFails(mean, pixels, scale ?? 1) ? 'FAIL' : 'PASS';
}

/** Classify the legacy figures once for both the legacy and versioned views. */
export function readBarStatus(loopSeamSpec: string, fig: Readonly<Record<string, unknown>>, id: CheckBarId): CheckBarOutcome['status'] {
  switch (id) {
    case 'gate':
      return own(fig, 'gate_spine_html_green') === true ? 'PASS' : 'FAIL';
    case 'loop': {
      const seam = own(fig, 'loop_seam'), diff = own(fig, 'loop_max_diff');
      if (seam !== undefined) {
        return diff === LOOP_MAX_BAR && isRecord(seam) && own(seam, 'spec') === loopSeamSpec && lineStatus(seam) === 'met' ? 'PASS' : 'FAIL';
      }
      if (typeof diff !== 'number') return 'SKIP';
      if (diff !== LOOP_MAX_BAR) return 'FAIL';
      return Array.isArray(fig.loop_physics) && fig.loop_physics.length > 0 ? 'SKIP' : 'PASS';
    }
    case 'seam': {
      const sets = own(fig, 'sets');
      if (isRecord(sets) && Object.values(sets).some(s => !isRecord(s) || seamStatus(s) !== 'PASS')) return 'FAIL';
      return seamStatus(fig);
    }
    case MOTION_SEAM_LINE: {
      const motion = own(fig, id);
      if (!isRecord(motion)) return 'SKIP';
      const root = lineStatus(own(motion, 'roots'));
      const required = lineStatus(own(motion, 'required'));
      if (root === 'FAIL' || required === 'FAIL') return 'FAIL';
      return required === 'PASS' || (motion.required === undefined && root === 'PASS') ? 'PASS' : 'SKIP';
    }
    default: {
      const line = own(fig, id);
      if (line === undefined) return 'SKIP';
      const status = lineStatus(line);
      return status === 'PASS' || status === 'SKIP' ? status : 'FAIL';
    }
  }
}

/** The declared requirements a `check.json` says were not PASS (FAIL or NOT MEASURABLE), by name, in the file's order; none without a `requirements` block. */
export function requirementsNotPass(fig: Readonly<Record<string, unknown>>): string[] {
  const block = fig.requirements;
  if (typeof block !== 'object' || block === null) return [];
  const lines = (block as { lines?: unknown }).lines;
  if (typeof lines !== 'object' || lines === null) return [];
  return Object.entries(lines as Record<string, unknown>)
    .filter(([, l]) => lineStatus(l) !== 'PASS')
    .map(([n]) => n);
}
