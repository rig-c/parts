import type { CheckBarId, CheckBarOutcome, CheckBarSkipReason, CheckBarSkipReasons } from './check.ts';
import { readBarStatus } from './check-bars.ts';
import { isRecord } from './check-motion-frames.ts';
import { FOLD_LINE, LEVEL_LINE, STRESS_LINE, LIMB_LINE, SWEEP_LINE, MOTION_SEAM_LINE } from './check-motion-bars.ts';

/** Read only own properties so prototype fields cannot fabricate check outcomes. */
function own(record: Readonly<Record<string, unknown>>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** A malformed reading cannot stand in for an omitted optional measurement. */
export function checkBarStatus(spec: string, fig: Readonly<Record<string, unknown>>, id: CheckBarId): CheckBarOutcome['status'] {
  if (id === 'seam' && Object.hasOwn(fig, 'sets') && !isRecord(fig.sets)) return 'FAIL';
  if (id === 'loop' && Object.hasOwn(fig, 'loop_max_diff') && fig.loop_max_diff !== null && typeof fig.loop_max_diff !== 'number') return 'FAIL';
  return readBarStatus(spec, fig, id);
}

// The entry supplies the line names because some of their producers import the entry.
interface ReportLines {
  ART_JOINT_LINE: typeof import('./artjoints.ts').ART_JOINT_LINE;
  CUT_MATERIAL_LINE: typeof import('./cutmaterial.ts').CUT_MATERIAL_LINE;
  SETUP_PAINTING_LINE: typeof import('./setuppainting.ts').SETUP_PAINTING_LINE;
  BOUNDARY_COLOUR_LINE: typeof import('./boundarycolour.ts').BOUNDARY_COLOUR_LINE;
  BEHIND_SEAM_LINE: typeof import('./behindseams.ts').BEHIND_SEAM_LINE;
}

export function checkBarSkipReason(lines: ReportLines, fig: Readonly<Record<string, unknown>>, id: Exclude<CheckBarId, 'gate'>, readings: CheckBarSkipReasons): CheckBarSkipReason {
  const { ART_JOINT_LINE, CUT_MATERIAL_LINE, SETUP_PAINTING_LINE, BOUNDARY_COLOUR_LINE, BEHIND_SEAM_LINE } = lines;
  const hasIdle = typeof own(fig, 'loop_max_diff') === 'number';
  const hasParts = typeof own(fig, 'seam_mean') === 'number';
  const hasAnimation = own(fig, FOLD_LINE) !== undefined;
  switch (id) {
    case 'loop': return hasIdle ? 'physics-omitted' : 'no-idle';
    case 'seam': return 'no-parts';
    case 'BREATH_VISIBLE':
    case 'BLINK_NO_HOLE':
    case 'TIP_OVER_ROOT':
    case 'STILL_REGIONS_DARK':
      if (!hasIdle) return 'no-idle';
      if (!hasParts) return 'no-parts';
      break;
    case 'TEXTURE_STRETCH':
      if (!hasIdle) return 'no-idle';
      break;
    case 'CHAIN_LAG': return hasIdle ? 'no-comparable-tracks' : 'no-idle';
    case FOLD_LINE: return 'no-animation';
    case LEVEL_LINE: return !hasAnimation ? 'no-animation' : !hasParts ? 'no-parts' : own(fig, id) === undefined ? 'no-hanging-footwear' : 'no-posed-footwear';
    case STRESS_LINE: return !hasIdle ? 'no-idle' : !hasParts ? 'no-parts' : own(fig, id) === undefined ? 'no-handwear' : 'no-readable-binding';
    case LIMB_LINE: return hasParts ? 'no-limb-segments' : 'no-parts';
    case SWEEP_LINE: return hasParts ? 'no-joint-range' : 'no-parts';
    case ART_JOINT_LINE: return own(fig, id) === undefined ? 'undeclared' : 'no-limit';
    case CUT_MATERIAL_LINE:
    case BOUNDARY_COLOUR_LINE:
      return 'undeclared';
    case SETUP_PAINTING_LINE: {
      const painting = own(fig, id);
      return isRecord(painting) && Object.hasOwn(painting, 'regions') ? 'no-limit' : 'undeclared';
    }
    case BEHIND_SEAM_LINE: return own(fig, id) === undefined ? 'undeclared' : 'no-complete-threshold-reading';
    case MOTION_SEAM_LINE: {
      if (!hasParts) return 'no-parts';
      const motion = own(fig, id);
      if (!isRecord(motion) || !isRecord(own(motion, 'roots'))) return 'no-root-gate';
      const anims = own(motion, 'animations');
      return Array.isArray(anims) && anims.length === 0 ? 'no-animation' : 'no-complete-root-reading';
    }
  }
  const reason = readings[id];
  if (reason === undefined) throw new Error(`check bar ${id} skipped without a reading-level reason`);
  return reason;
}
