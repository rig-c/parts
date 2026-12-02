import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { runAlternateCutLayerChecks } from '../../tools/check_alternate_cut_layers.ts';
import { runAlternateLayerChecks } from '../../tools/check_alternate_layers.ts';
import { runBaseAnchorChecks } from '../../tools/check_base_anchor.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runAlternateLayersSuite(suiteRigc: () => string, spawnRigc: RigcSpawn): number {
  section('alternate-layers: covered parts select named run layers');
  const { say, bad } = counter();
  const dir = temp('alternate-layers');
  let index = 0;
  try {
    runBaseAnchorChecks(join(dir, 'base-anchor'), (name, pass, detail) => say(`BA${String(++index).padStart(2, '0')}_${name}`, pass, detail, 'issue #780: explicit base region axes, paired patches, unchanged source bytes and named base-offset mutants'), rigcRunnerAt(suiteRigc(), spawnRigc));
    runAlternateCutLayerChecks(dir, (name, pass, detail) => say(`AZ${String(++index).padStart(2, '0')}_${name}`, pass, detail,
      'issues #714, #726: independent cut-piece pixels never re-source or retain the parent polygon, and check --set raised measures all 10 of 10 bars with planted failure mutants'), rigcRunnerAt(suiteRigc(), spawnRigc));
    runAlternateLayerChecks(dir, (name, pass, detail) => say(`AZ${String(++index).padStart(2, '0')}_${name}`, pass, detail,
      'issue #666: source provenance, logical limb cuts, caps, islands and base exclusions on reader-validated public controls'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runAlternateLayersSuite };
