import { rmSync } from 'node:fs';
import { runCorePointerChecks } from '../../tools/check_corepointer.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runCorePointerSuite(): number {
  section('core-pointer: compile guide relay');
  const { say, bad } = counter();
  const dir = temp('core-pointer');
  try {
    runCorePointerChecks(dir, (name, ok, detail) => say(name, ok, detail, 'synthetic core replies measure relay behavior, never a real core verdict'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runCorePointerSuite };
