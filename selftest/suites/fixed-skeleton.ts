import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { runArtJointChecks } from '../../tools/check_art_joints.ts';
import { counter, section } from '../support.ts';

type ArtJointSuiteDependencies = {
  suiteRigc: () => string;
  spawnRigc: RigcSpawn;
  temp: (label: string) => string;
  reportCheckBarPlant: (
    say: ReturnType<typeof counter>['say'],
    name: string,
    id: 'ART_JOINT_DISTANCE',
    failed: string,
    control: string,
    expected: 'PASS' | 'no-limit',
  ) => void;
};

function runArtJointSuite({ suiteRigc, spawnRigc, temp, reportCheckBarPlant }: ArtJointSuiteDependencies): number {
  section('fixed-skeleton: declared art joints versus setup bone origins');
  const { say, bad } = counter();
  const dir = temp('fixed-skeleton');
  try {
    runArtJointChecks(dir, (name, pass, detail) => say(name, pass, detail,
      'issue #880: independent stage-pixel measurements, declared limits and unchanged nonfixed rigs'), rigcRunnerAt(suiteRigc(), spawnRigc));
    reportCheckBarPlant(say, 'FJ1372_ART_JOINT_DISTANCE_FAILS_ITS_OWN_BAR', 'ART_JOINT_DISTANCE',
      join(dir, 'cli-off', 'check.json'), join(dir, 'no-limit', 'check.json'), 'no-limit');
  }
  finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runArtJointSuite };
