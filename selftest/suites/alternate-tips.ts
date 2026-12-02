import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { runAlternateTipsChecks } from '../../tools/check_alternate_tips.ts';
import { runSetFocusChecks } from '../../tools/check_set_focus.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runAlternateTipsSuite(suiteRigc: () => string, spawnRigc: RigcSpawn): number {
  section('alternate-tips: explicit source-crop endpoints with recorded rig provenance');
  const { say, bad } = counter();
  const dir = temp('alternate-tips');
  let index = 0;
  try {
    runSetFocusChecks(join(dir, 'focus'), (name, pass, detail) => say(`SF${String(++index).padStart(2, '0')}_${name}`, pass, detail,
      'issue #719: authored painting points through the coordinate door, absent omission and named pre-output refusals'));
    runAlternateTipsChecks(dir, (name, pass, detail) => say(`AT${String(++index).padStart(2, '0')}_${name}`, pass, detail,
      'issue #652: explicit per-set endpoints, unchanged origin/rotation, recorded provenance and public source-bound ownership'), rigcRunnerAt(suiteRigc(), spawnRigc));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runAlternateTipsSuite };
