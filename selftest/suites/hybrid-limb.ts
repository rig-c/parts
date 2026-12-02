import { rmSync } from 'node:fs';
import { writeHybridFixture } from '../../fixtures/hybrid_limb.ts';
import { assemble, type AssembleInput } from '../../src/assemble.ts';
import { provenanceAddsUp } from '../../src/provenance.ts';
import { runHybridLimbChecks } from '../../tools/check_hybrid_limb.ts';
import { counter, section } from '../support.ts';
import { newTemp as temp } from '../temp.ts';

type FixtureInput = (dir: string, painting?: string) => Omit<AssembleInput, 'seamRule'>;

function runHybridProvenanceCases(fixtureInput: FixtureInput, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('hybrid-value-provenance');
  try {
    writeHybridFixture(dir);
    const r = assemble({ ...fixtureInput(dir), seamRule: 'near-white' });
    const band = r.parts.parts.find(p => p.limb?.band !== undefined);
    say('HY817_REAL_HYBRID_COPIES_INHERIT_VALUE_LINEAGE',
      band !== undefined && band.provenance?.unchanged_layer_px === band.opaque_px &&
      r.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px) && !p.provenance.automatic.some(e => e.stage === 'limbHybrid' || e.stage === 'limbSplit' || e.stage === 'unattributed')),
      JSON.stringify(r.parts.parts.map(p => ({ name: p.name, ...p.provenance }))),
      'the existing source-bound hybrid fixture transfers the same RGBA at the same coordinates into the band and rigid neighbours; the value axis must not relabel copies as automatic colour changes');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

function runHybridLimbSuite(fixtureInput: FixtureInput): number {
  section('hybrid-limb: source-bound joint bands and unchanged absent mode');
  const { say, bad } = counter();
  const dir = temp('hybrid-limb');
  let index = 0;
  try {
    runHybridProvenanceCases(fixtureInput, say);
    runHybridLimbChecks(dir, (name, pass, detail) => say(`HY${String(++index).padStart(2, '0')}_${name}`, pass, detail,
      'issue #399: a continuous source band on exactly two carriers, with rigid outer pieces and named refusals; renderer acceptance is measured separately'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runHybridLimbSuite };
