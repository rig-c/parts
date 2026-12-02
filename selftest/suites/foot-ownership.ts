import { rmSync } from 'node:fs';
import { runFootOwnershipChecks } from '../../tools/check_foot_ownership.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runFootOwnershipSuite(): number {
  section('foot-ownership: every segment shares its own source in the set pose');
  const { say, bad } = counter();
  const dir = temp('foot-ownership');
  try {
    runFootOwnershipChecks(dir, (name, pass, detail) => say(name, pass, detail,
      'issue #638: post-measurement alternative 3 requires zero foreign-leg components; historical own-cap controls and issue #637 connected source-bound default, never a claim that the original 1% bar passed'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runFootOwnershipSuite };
