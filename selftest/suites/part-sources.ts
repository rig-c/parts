import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { runPartSourceChecks } from '../../tools/check_part_sources.ts';
import { counter, section } from '../support.ts';

export function runPartSourcesSuite(
  ROOT: string,
  temp: (label: string) => string,
  validationHole: (subject: string) => null,
): number | null {
  section('part-sources: every part traces to a layer of the split or an editor receipt');
  const input = validationInput(ROOT);
  if (input === null) return validationHole('part-sources');
  const { say, bad } = counter();
  const dir = temp('part-sources');
  let index = 0;
  try { runPartSourceChecks(dir, (name, pass, detail) => say(`SR${String(++index).padStart(2, '0')}_${name}`, pass, detail, 'generated rectangles and original validation config; a shape drawn through a part is refused only under trace_parts'), join(input, 'config.json')); }
  finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}
