import { rmSync } from 'node:fs';
import { runWaistChecks } from '../../tools/check_waist.ts';
import { runWaistDeclarationChecks } from '../../tools/check_waist_declaration.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

function runWaistSuite(): number {
  section('waist: generated paired geometry and native package gates');
  const { say, bad } = counter();
  const dir = temp('waist');
  try {
    runWaistChecks(dir, (name, ok, detail) => say(name, ok, detail, 'generated flat controls; actual consumer storage and walk remain separate acceptance checks'));
    runWaistDeclarationChecks(dir, (name, ok, detail) => say(name, ok, detail, 'explicit opt-in; generated controls do not establish visual acceptance'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runWaistSuite };
