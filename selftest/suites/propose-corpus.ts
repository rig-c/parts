import { validationInput } from '../../fixtures/validation_cache.ts';
import { validationInputReadings } from '../../fixtures/validation_readers.ts';
import { counter, section } from '../support.ts';

/**
 * The public examples, where they have been fetched: `examples/<key>/` tracks
 * `config.json` and `proposal.json` (the reference proposer's output), and
 * `bun run fetch-examples` puts `inputs/painting.png` and the See-through
 * layer sets `inputs/layers/{full,head}` beside them. The proposal itself is
 * compared by the chain suite, which proposes from the parts its own build
 * assembled (`CH06`).
 */
export function runProposeCorpusSuite(ROOT: string, validationHole: (subject: string) => null): number | null {
  section('propose: sample head box derived from the full-run face');
  const input = validationInput(ROOT);
  if (input === null) return validationHole('propose-corpus');
  const { say, bad } = counter();
  const row = validationInputReadings(input).headBox;
  say('PC01_SAMPLE_HEAD_BOX_IS_DERIVED_FROM_THE_FULL_RUN_AND_A_SHIFT_IS_REFUSED', row.ok && row.defectRefused, row.detail, 'full-run face geometry, measured independently of the proposer');
  return bad();
}
