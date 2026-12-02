import { rmSync } from 'node:fs';
import { runSubsetCoverChecks } from '../../tools/check_subset_cover.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runSubsetCoverSuite(): number {
  section('subset-cover: target-assigned source and cap art under covers');
  const { say, bad } = counter();
  const dir = temp('subset-cover');
  try {
    runSubsetCoverChecks(dir, (name, pass, detail) => say(name, pass, detail,
      'issue #637: target ownership in both cap assignment doors, source/cap preservation mutants, coherent provenance counts and unchanged base/no-cover pixels'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runSubsetCoverSuite };
