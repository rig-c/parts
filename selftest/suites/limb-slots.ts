import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { runGatherOptOutChecks } from '../../tools/check_gather_optout.ts';
import { runLimbSlotChecks } from '../../tools/check_limb_slots.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runLimbSlotSuite(suiteRigc: () => string, spawnRigc: RigcSpawn): number {
  section('limb-slots: exclusively bound riders close each declared limb block');
  const { say, bad } = counter();
  const dir = temp('limb-slots');
  let index = 0;
  try {
    runLimbSlotChecks(dir, (name, pass, detail) => say(`LS${String(++index).padStart(2, '0')}_${name.toUpperCase()}`, pass, detail,
      'issue #646: explicit all-attachment ownership, stable local slot closure, in-memory identity fault with native restoration, mixed-binding limits and unchanged no-limbs output'));
    runGatherOptOutChecks(join(dir, 'gather-optout'), (name, pass, detail) => say(`RGO${String(++index).padStart(2, '0')}_${name.toUpperCase()}`, pass, detail,
      'issue #680: declared per-rider gathering opt-out, unchanged binding and authored setup composite, named non-rider refusal and single-target placement limits'), rigcRunnerAt(suiteRigc(), spawnRigc));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runLimbSlotSuite };
