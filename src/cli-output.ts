import { LOOP_SEAM_BAR_UNMET } from './check.ts';
import { failLine, guidePointer, PartsError } from './errors.ts';

export const EXIT_OK = 0;
export const EXIT_REFUSED = 1;
export const EXIT_USAGE = 2;

export function printRefusal(err: unknown): number {
  if (err instanceof PartsError) {
    for (const p of err.problems) {
      if (p.code === LOOP_SEAM_BAR_UNMET) console.error(p.detail);
      else console.log(failLine(p));
    }
    console.log(`refused: ${err.problems.length} problem(s)`);
    return EXIT_REFUSED;
  }
  throw err;
}

export function usage(message: string): number {
  console.log(`  FAIL  USAGE: ${message}${guidePointer('USAGE')}`);
  console.log('rig-parts --help lists the commands');
  return EXIT_USAGE;
}
