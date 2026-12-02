import { rmSync } from 'node:fs';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { runLimbLayoutChecks } from '../../tools/check_limb_layout.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runLimbLayoutSuite(suiteRigc: () => string, spawnRigc: RigcSpawn): number {
  section('limb-layout: explicit source-bound producer adjacency and final companion');
  const { say, bad } = counter();
  const dir = temp('limb-layout');
  let index = 0;
  try {
    runLimbLayoutChecks(dir, (name, pass, detail) => say(`LY${String(++index).padStart(2, '0')}_${name}`, pass, detail,
      'issue #647: explicit segment scope, inherited exclusive riders, disjoint adjacency, accepted-byte companion and green-only lifecycle; no pose-consumer acceptance'), rigcRunnerAt(suiteRigc(), spawnRigc));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runLimbLayoutSuite };
