import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { validationGroundView } from '../../fixtures/validation_ground.ts';
import { runGroundExampleChecks } from '../../tools/check_ground.ts';
import { counter, section } from '../support.ts';

type GroundExamplesSuiteDependencies = {
  ROOT: string;
  temp: (label: string) => string;
  validationHole: (subject: string) => null;
  sampleProduction: <T>(label: string, run: () => T) => T;
};

export function runGroundExamplesSuite({ ROOT, temp, validationHole, sampleProduction }: GroundExamplesSuiteDependencies): number | null {
  section('assemble: declared and undeclared busy ground on the original sample');
  const input = validationInput(ROOT);
  if (input === null) return validationHole('ground-examples');
  const { say, bad } = counter();
  const dir = temp('sample-ground');
  try {
    const view = validationGroundView(input, join(dir, 'margin'));
    sampleProduction('ground:three-assemblies', () => runGroundExampleChecks([view], view, (name, ok, detail) => say(name, ok, detail, 'white-margin positive; busy-ground and undeclared-leak defects')));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}
