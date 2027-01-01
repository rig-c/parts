import { FOLD_RENDER_MAX, readMotionSeamWorldRows } from './check-motion.ts';
import { measureWindBandWith, type WindBandLine, type WindBandPlant } from './check-wind-band.ts';
import type { WindBandSpec } from './check-wind-spec.ts';
import type { RigcRunner } from './check-gate.ts';

export {
  CLOTH_LINE, CLOTH_SETTLE_FLOOR, CLOTH_FLOOR_TEXT, CLOTH_LEVERS_TEXT,
  type ClothRow, type ClothLine, clothChains, clothRow, clothLine, clothWarnText, sig4,
} from './check-wind-cloth.ts';
export {
  ENVIRONMENT_RULE, type CheckEnvironment, environmentRefused, readCheckEnvironment, environmentLine,
} from './check-wind-environment.ts';
export {
  WIND_BAND_SPEC, WIND_BAND_RULE, WIND_BAND_LINE, WIND_BAND_MAX_STEPS, WIND_BAND_SCRATCH,
  type WindBandSpec, readWindBand, resolveWindBand,
} from './check-wind-spec.ts';
export {
  type WindBandBreak, type WindBandStepReading, type WindBandPairRow, type WindBandLine, type WindBandPlant, windBandLines,
} from './check-wind-band.ts';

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
  return measureWindBandWith(readMotionSeamWorldRows, FOLD_RENDER_MAX, wb, buildDir, scratchDir, animationNames, rigc, plant);
}
