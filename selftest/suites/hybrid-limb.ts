import { rmSync } from 'node:fs';
import { writeHybridFixture } from '../../fixtures/hybrid_limb.ts';
import { cutLimbs } from '../../src/assemble-limbs.ts';
import { assemble, type AssembleInput } from '../../src/assemble.ts';
import { newMask, newRaster } from '../../src/raster/types.ts';
import { provenanceAddsUp } from '../../src/provenance.ts';
import { runHybridLimbChecks } from '../../tools/check_hybrid_limb.ts';
import { counter, section, threw } from '../support.ts';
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

function checkCutInputs(say: ReturnType<typeof counter>['say']): void {
  type Spec = Parameters<typeof cutLimbs>[0][string];
  const segments: Spec['segments'] = [
    { part: 'upper', from: 'art', bone: 'arm0' },
    { part: 'lower', from: 'art', bone: 'arm1', joint: 'elbow' },
  ];
  const bones: Parameters<typeof cutLimbs>[1] = [{ chain: 'arm', parent: 'root', points: [[4, 2], [4, 8]], tip: [4, 14] }];
  const W = 8, H = 16;
  const r = newRaster(W, H);
  for (let y = 2; y < 14; y++) for (let x = 2; x < 6; x++) r.data.set([12, 31, 83, 255], (y * W + x) * 4);
  const built: NonNullable<ReturnType<Parameters<typeof cutLimbs>[5]>> = {
    key: 'full:art', r,
    st: { core: 0, taken: 0, refused: 0, clear: newMask(W, H), takenMask: newMask(W, H), coreMask: null, refusedMask: null },
    extendKeys: [], trace: { from: new Int32Array(W * H), ring: newMask(W, H) }, merged: 0, region: null,
  };
  const cut = (spec: Spec, withArt = true) => cutLimbs({ arm: spec }, bones, new Map(), W, H,
    name => withArt && name === 'art' ? built : null,
    raster => raster.data.filter((a, i) => i % 4 === 3 && a > 8).length, () => 0,
    mask => mask?.data.reduce((a, b) => a + b, 0) ?? 0);
  const green = cut({ segments });
  const missing = threw(() => cut({ segments }, false));
  const duplicate = threw(() => cut({ segments: [segments[0], { ...segments[1], hybrid: { part: 'upper', width: 4 } }] }));
  const badRange = threw(() => cut({ segments: [segments[0], { ...segments[1], range: [-Infinity, 0] }] }));
  say('HY1859_SOURCE_OUTPUT_AND_RANGE_BOUNDARIES',
    green.counts[0].shares.map(q => q.px).join(',') === '24,24' &&
    missing?.startsWith('ASSEMBLE_LIMB_TAKES: part "art"') === true &&
    duplicate?.startsWith('CONFIG_PART_UNIQUE: config.limbs.arm.segments[1].hybrid') === true &&
    badRange?.startsWith('CONFIG_FIELD_TYPE: config.limbs.arm.segments[1].range') === true,
    `green shares: ${green.counts[0].shares.map(q => q.px)}; missing: ${missing}; duplicate: ${duplicate}; range: ${badRange}`,
    'issue #1859: a direct limb cut requires its built source, unique outputs and a finite range before it emits raster pieces');

  const offArt = (band: number) => threw(() => cut({ segments: [segments[0], { ...segments[1], cut_band: band }] }));
  const normal = offArt(7);
  const extreme = offArt(Number.MAX_VALUE);
  say('HY1859_EXTREME_CUT_BAND_RETAINS_NEAREST_OFF_ART_LINE',
    normal?.includes('the line 7 px before the joint line') === true &&
    extreme === normal.replace('is 7,', `is ${Number.MAX_VALUE},`),
    `ordinary: ${normal}; extreme: ${extreme}`,
    'issue #1859: once the search reaches a line beyond the projected canvas, farther offsets cannot change the nearest missing line');
}

function runHybridLimbSuite(fixtureInput: FixtureInput): number {
  section('hybrid-limb: source-bound joint bands and unchanged absent mode');
  const { say, bad } = counter();
  const dir = temp('hybrid-limb');
  let index = 0;
  try {
    checkCutInputs(say);
    runHybridProvenanceCases(fixtureInput, say);
    runHybridLimbChecks(dir, (name, pass, detail) => say(`HY${String(++index).padStart(2, '0')}_${name}`, pass, detail,
      'issue #399: a continuous source band on exactly two carriers, with rigid outer pieces and named refusals; renderer acceptance is measured separately'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return bad();
}

export { runHybridLimbSuite };
