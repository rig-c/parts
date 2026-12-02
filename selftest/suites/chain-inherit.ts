import { rmSync } from 'node:fs';
import { runChainInheritChecks } from '../../tools/check_chain_inherit.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

/** #369's same controls run standalone and in this suite, through the canonical tally. */
function runChainInheritSuite(): number {
  section('chain-inherit: named link modes and actual rigid plate geometry under thigh scale');
  const { say, bad } = counter();
  const dir = temp('chain-inherit');
  try {
    runChainInheritChecks(dir, (name, pass, detail) => say(name, pass, detail,
      'issue #369: explicit per-link inheritance, core-gated region corners, separate foot-level constraint, and unchanged no-option output'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export { runChainInheritSuite };
