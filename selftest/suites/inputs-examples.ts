import { validationInput } from '../../fixtures/validation_cache.ts';
import { validationInputReadings } from '../../fixtures/validation_readers.ts';
import { counter, section } from '../support.ts';

type InputsExamplesSuiteDependencies = {
  ROOT: string;
  validationHole: (subject: string) => null;
};

export function runInputsExamplesSuite({ ROOT, validationHole }: InputsExamplesSuiteDependencies): number | null {
  section('inputs: the original validation painting, independent crop/pad/transpose controls');
  const input = validationInput(ROOT);
  if (input === null) return validationHole('inputs-examples');
  const { say, bad } = counter();
  const readings = validationInputReadings(input);
  for (const [name, row] of Object.entries(readings)) say(`${name === 'transpose' ? 'IE02' : 'IE01'}_SAMPLE_${name.toUpperCase()}`, row.ok && row.defectRefused, row.detail, 'independent pixel oracle and its named defect, without reference-art parity');
  return bad();
}
