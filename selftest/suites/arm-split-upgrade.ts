import { rmSync } from 'node:fs';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { runArmSplitUpgradeChecks } from '../../tools/check_arm_split_upgrade.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runArmSplitUpgradeSuite(suiteRigc: () => string, spawnRigc: RigcSpawn): number {
  section('arm-split-upgrade: a config proposed before the arm split gains only its missing entries');
  const { say, bad } = counter();
  const dir = temp('arm-split-upgrade');
  try {
    runArmSplitUpgradeChecks(dir, (name, pass, detail) => say(name, pass, detail,
      'issue #671: a config proposed before 1.37.0 meets the parts the #490 arm split makes; rig names them and the MIGRATION entry, and propose --only-missing adds an entry for each part the config attaches by neither section, every other byte as read'), rigcRunnerAt(suiteRigc(), spawnRigc));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runArmSplitUpgradeSuite };
