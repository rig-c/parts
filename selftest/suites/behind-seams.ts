import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { BEHIND_SEAM_LINE, behindSeamsProblems } from '../../src/behindseams.ts';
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
    const pair = { part: 'a', neighbour: 'b' };
    const valid = behindSeamsProblems({ threshold: 0, pairs: [pair] }, 'spec');
    const plants: Array<[unknown, string]> = [
      [Object.create({ threshold: 0 }), 'spec.threshold'],
      [{ pairs: [Object.create(pair)] }, 'spec.pairs[0].part'],
      [{ pairs: new Array<unknown>(1) }, 'spec.pairs[0]'],
    ];
    const refusals = plants.map(([value]) => behindSeamsProblems(value, 'spec'));
    say('BHS1809_OWN_FIELDS_AND_DENSE_PAIRS', valid.length === 0 && plants.every(([, path], i) =>
      refusals[i].some(p => p.code === 'REQUIREMENTS_FIELD' && p.object === path)),
    JSON.stringify({ valid, refusals }), 'An authored threshold and an explicit pair are valid. Inherited values and missing indices supply no declaration.');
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
