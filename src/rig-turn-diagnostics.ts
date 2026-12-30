import { pyRound } from './round.ts';

/**
 * Issue #903: midpoint of absolute setup eye-line rolls measured on the public
 * controls (maximum 4.864514437760526 degrees across the five parts examples,
 * dancer and the head-turn demo) and three-quarter (32.106255955117845 degrees).
 * This separates those inputs; it is not an anatomical or visual-quality bar.
 */
export const HEAD_TURN_ROLL_LIMIT = (4.864514437760526 + 32.106255955117845) / 2;

/** A fraction as the turn refusals print it: signed, 4 places. */
export function signed4(v: number): string {
  const r = pyRound(v, 4);
  return `${r >= 0 ? '+' : '-'}${Math.abs(r).toFixed(4)}`;
}
