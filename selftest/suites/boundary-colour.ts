import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { BOUNDARY_COLOUR_LINE } from '../../src/boundarycolour.ts';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { runBoundaryColourChecks } from '../../tools/check_boundary_colour.ts';
import { runSourceExposureChecks } from '../../tools/check_source_exposure.ts';
import { counter, section } from '../support.ts';

type BoundaryColourSuiteDependencies = {
  suiteRigc: () => string;
  spawnRigc: RigcSpawn;
  temp: (label: string) => string;
  reportCheckBarPlant: (
    say: ReturnType<typeof counter>['say'],
    name: string,
    id: typeof BOUNDARY_COLOUR_LINE,
    failed: string,
    control: string,
    expected: 'PASS' | 'undeclared',
  ) => void;
};

function runBoundaryColourSuite({ suiteRigc, spawnRigc, temp, reportCheckBarPlant }: BoundaryColourSuiteDependencies): number {
  section('boundary-colour: part-boundary colour step against the rig\'s own pieces, and the source texels a pose exposes');
  const { say, bad } = counter();
  const dir = temp('boundary-colour');
  try {
    runBoundaryColourChecks(dir, (name, pass, detail) => say(name, pass, detail,
      'issue #942: the step at every part boundary of the setup and every idle frame against the rig\'s own flat pieces and their rest colours, under a declared allowance only; the stretch and notch plants refused by name'), rigcRunnerAt(suiteRigc(), spawnRigc));
    reportCheckBarPlant(say, 'BK1372_BOUNDARY_COLOUR_NOTCH_FAILS_ITS_OWN_BAR', BOUNDARY_COLOUR_LINE,
      join(dir, 'cli-notch', 'cli', 'check.json'), join(dir, 'declared-clean', 'out', 'check.json'), 'PASS');
    runSourceExposureChecks(join(dir, 'source-exposure'), (name, pass, detail) => say(name, pass, detail,
      'issue #1473: recorded-hidden and undecided source texels a pose shows, read through the renderer on a hand-counted rig; tampered and miscounted maps refused; no map writes nothing'), rigcRunnerAt(suiteRigc(), spawnRigc));
  }
  finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runBoundaryColourSuite };
