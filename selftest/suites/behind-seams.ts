import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { BEHIND_SEAM_LINE } from '../../src/behindseams.ts';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { runBehindSeamChecks } from '../../tools/check_behind_seams.ts';
import { counter, section } from '../support.ts';

type BehindSeamSuiteDependencies = {
  suiteRigc: () => string;
  spawnRigc: RigcSpawn;
  temp: (label: string) => string;
  reportCheckBarPlant: (
    say: ReturnType<typeof counter>['say'],
    name: string,
    id: typeof BEHIND_SEAM_LINE,
    failed: string,
    control: string,
    expected: 'PASS' | 'undeclared',
  ) => void;
};

function runBehindSeamSuite({ suiteRigc, spawnRigc, temp, reportCheckBarPlant }: BehindSeamSuiteDependencies): number {
  section('behind-seams: synthetic rear visibility on the official seam grid');
  const { say, bad } = counter();
  const dir = temp('behind-seams');
  try {
    runBehindSeamChecks(dir, (name, ok, detail) => say(name, ok, detail,
      'Hand-computable blocks; official grid, raster callbacks, attachment transport and declared checkStage wiring.'),
    rigcRunnerAt(suiteRigc(), spawnRigc));
    reportCheckBarPlant(say, 'BHS1372_BEHIND_PART_SEAM_FAILURE_HAS_ITS_OWN_BAR_ID', BEHIND_SEAM_LINE,
      join(dir, 'pipeline', 'declared-mutant', 'check.json'), join(dir, 'pipeline', 'undeclared', 'check.json'), 'undeclared');
  }
  finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runBehindSeamSuite };
