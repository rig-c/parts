import { type Check, type Json, show } from './config-check.ts';
import type { Point } from './config-model.ts';
import { GRID, MAX_SIDE } from './contour.ts';
import { edgeLength } from './length.ts';
import { pyRound } from './round.ts';

/**
 * `meshes.<part>.stray` (issue #303): the lattice's largest island, in art pixels, that may be left out — a whole
 * number, 0 or more, as the contour mode's `contour.stray` is. The contour and automatic modes already state it in
 * their own place (`contour.stray`, `auto.source.stray`), so beside either it is refused by name
 * (`CONFIG_STRAY_MODE`) rather than read by nothing.
 */
export function checkLatticeStray(c: Check, at: string, m: Record<string, Json>): void {
  const elsewhere = 'contour' in m ? ['a contour mesh (contour)', 'contour.stray'] : 'auto' in m ? ['an automatic mesh (auto)', 'auto.source.stray'] : null;
  if (elsewhere !== null && !('grid' in m)) {
    c.fail('CONFIG_STRAY_MODE', at, `is ${show(m.stray)} on ${elsewhere[0]}; that mode states the largest island it may leave out in ${elsewhere[1]}, which its trace reads — declare it there, or remove stray`);
    return;
  }
  c.int(at, m.stray, 0);
}

/**
 * The `CONFIG_BUST_CLEARANCE` rule over three landmarks and the shape's `alpha` and `clearance` (issue #475): the
 * refusal's detail, or null when the points pass. The loader reads it for a config's `contour.bust`, and issue #1441's
 * callers read it with the effective shape (`effectiveBustShape`, src/bustlandmarks.ts) before that shape is written.
 */
export function bustClearanceDetail(points: { apex_r: Point; apex_l: Point; cleavage: Point }, alpha: number, clearance: number): string | null {
  const [rx, ry] = points.apex_r;
  const [lx, ly] = points.apex_l;
  const [kx, ky] = points.cleavage;
  const D = edgeLength(lx - rx, ly - ry);
  const dR = edgeLength(kx - rx, ky - ry);
  const dL = edgeLength(kx - lx, ky - ly);
  const RR = Math.round(dR - clearance);
  const RL = Math.round(dL - clearance);
  const rR = Math.round(alpha * RR);
  const rL = Math.round(alpha * RL);
  const bandR = RR - rR;
  const bandL = RL - rL;
  if (clearance <= 0 || RR + RL >= D || rR <= 0 || rL <= 0 || bandR < 0 || bandL < 0) {
    // Invalid coordinates already have named problems, but c.point accepts any finite pair.
    // Restrict only this diagnostic search to onGrid's existing domain, not the refusal rule.
    let remedy = `clearance hint unavailable: correct the CONFIG_FIELD_TYPE landmark coordinates to the 1/${GRID} px grid within ±${MAX_SIDE} px first`;
    if ([rx, ry, lx, ly, kx, ky].every((n) => Number.isInteger(n * GRID) && Math.abs(n) <= MAX_SIDE)) {
      let low = 1;
      let high = Math.ceil(Math.max(dR, dL) * 100) + 100;
      // The coordinate domain bounds high below 2^24; binary search needs at most 24 steps.
      const maxSteps = Math.ceil(Math.log2(high));
      for (let step = 0; low < high && step < maxSteps; step++) {
        const mid = low + Math.floor((high - low) / 2);
        if (Math.round(dR - mid / 100) + Math.round(dL - mid / 100) < D) high = mid;
        else low = mid + 1;
      }
      if (low === high) {
        const candidate = low / 100;
        const nextRR = Math.round(dR - candidate);
        const nextRL = Math.round(dL - candidate);
        const nextR = Math.round(alpha * nextRR);
        const nextL = Math.round(alpha * nextRL);
        remedy = nextRR + nextRL < D && nextR > 0 && nextL > 0 && nextRR - nextR >= 0 && nextRL - nextL >= 0
          ? `the first passing clearance in 0.01 px steps is ${candidate} px for these landmarks and alpha; set clearance to that value`
          : 'no clearance in 0.01 px steps meets all these rounded-radius checks; move cleavage or the apices, or change alpha, and retry';
      }
    }
    return `is ${clearance} (giving R_r = ${RR}, R_l = ${RL}, R_r + R_l = ${RR + RL} px against apex distance D = ${pyRound(D, 2)} px, r_r = ${rR}, band_r = ${bandR}, r_l = ${rL}, band_l = ${bandL}); a clearance > 0 with R_r + R_l < D and positive core radii and non-negative bands is required; ${remedy}`;
  }
  return null;
}
