/** Check seam-scope population and outside-authored controls (CK705–CK716, CK1842). */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { withoutCheckRows } from '../../src/checkrow.ts';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { CHECK_RIG } from '../../fixtures/checkrig.ts';
import {
  barsNotMet,
  DEFAULT_PACK_MODE,
  readFrameSet,
  type RigcRunner,
  rigcRunnerAt,
  runCheck,
  SEAM_PX_LEVEL,
  seamFigures,
  createSeamPopulation,
  seamEffectSelection,
  seamDrawingSignature,
  seamSourceAttachment,
  seamCanonicalViewport,
  seamUnionViewport,
  seamStateBounds,
  type SeamSupport,
  seamPairRows,
  STILL_DIR,
} from '../../src/check.ts';
import { newRaster, readPng } from '../../src/raster/index.ts';
import {
  readJsonFile,
  runCli,
  spawnRigc,
  suiteRigc,
  writeCheckRig,
} from '../../selftest.ts';
import { writeSeamScope705Fixtures } from './check-rows.ts';

type CheckSay = (name: string, pass: boolean, detail: string, why: string) => void;

export function runCheckSeamScopeControls(dir: string, say: CheckSay): void {
    // #716: support membership is fixed before RGB error is observed. The two
    // full-canvas source drawings contribute to every one of these 12 samples.
    const populationViewport716 = { x: 0, y: 0, width: 4, height: 3, scale: 1, pixelWidth: 4, pixelHeight: 3 };
    const populationStage716 = { x: 0, y: 0, width: 4, height: 3 };
    const populationArt716 = newRaster(4, 3);
    for (let q = 0; q < 12; q++) populationArt716.data.set([80, 60, 40, 255], q * 4);
    const populationParts716 = ['back', 'front'].map(name => ({ name, from: `full:${name}`, x: 0, y: 0, image: populationArt716 }));
    const zeroPopulation716 = createSeamPopulation(populationParts716, [4, 3], populationViewport716);
    const zeroFigures716 = seamFigures(populationArt716, populationArt716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, zeroPopulation716.observe);
    const measuredZero716 = zeroPopulation716.finish();
    say('CK716_ZERO_ERROR_RETAINS_THE_ACTUALLY_MEASURED_REFERENCE_PAIR',
      zeroFigures716.over40 === 0 && zeroPopulation716.rows(zeroFigures716).length === 0 &&
      measuredZero716.measured_sample_px === 12 && measuredZero716.pair_count === 1 &&
      JSON.stringify(withoutCheckRows(measuredZero716.pairs)) === JSON.stringify([{ parts: ['back', 'front'], whole_sample_px: 12, scope_sample_px: 12, inherited_sample_px: 0 }]) &&
      measuredZero716.single_art.length === 0 && measuredZero716.no_reference_art.whole_sample_px === 0,
      JSON.stringify({ residual: zeroFigures716.over40, population: measuredZero716 }),
      'two opaque full-canvas 4x3 source drawings give one reference contributor pair on all 12 included samples even when no RGB error exceeds40; residual rows stay empty, with no zero-hit picture or box');
    const singlePopulation716 = createSeamPopulation(populationParts716.slice(0, 1), [4, 3], populationViewport716);
    const emptyPopulation716 = createSeamPopulation([], [4, 3], populationViewport716);
    seamFigures(populationArt716, populationArt716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, singlePopulation716.observe);
    seamFigures(populationArt716, populationArt716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, emptyPopulation716.observe);
    const singleReading716 = singlePopulation716.finish(), emptyReading716 = emptyPopulation716.finish();
    say('CK716_NO_PAIR_SINGLE_ART_AND_NO_REFERENCE_ART_ARE_DISTINCT_POPULATIONS',
      singleReading716.pair_count === 0 && singleReading716.single_art.length === 1 &&
      singleReading716.single_art[0].part === 'back' && singleReading716.single_art[0].whole_sample_px === 12 &&
      emptyReading716.pair_count === 0 && emptyReading716.single_art.length === 0 && emptyReading716.no_reference_art.whole_sample_px === 12 &&
      JSON.stringify(singleReading716) !== JSON.stringify(measuredZero716) && JSON.stringify(emptyReading716) !== JSON.stringify(singleReading716),
      JSON.stringify({ single: singleReading716, noReferenceArt: emptyReading716 }),
      'these are attribution-census helper inputs, not a fake empty built rig; actual missing parts retain CK56 named SKIP and no seam_scope. Neither a single part nor background invents a genuine two-part pair');
    const errorFrame716 = newRaster(4, 3); errorFrame716.data.set(populationArt716.data);
    for (let q = 0; q < 12; q++) errorFrame716.data[q * 4] += 100;
    const scopeMask716 = new Uint8Array(12); scopeMask716.fill(1, 0, 4);
    const errorPopulation716 = createSeamPopulation(populationParts716, [4, 3], populationViewport716);
    const splitPopulation716 = createSeamPopulation(populationParts716, [4, 3], populationViewport716, scopeMask716);
    const errorFigures716 = seamFigures(populationArt716, errorFrame716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, errorPopulation716.observe);
    seamFigures(populationArt716, errorFrame716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, splitPopulation716.observe);
    const errorReading716 = errorPopulation716.finish(), splitReading716 = splitPopulation716.finish();
    say('CK716_POPULATION_PRECEDES_RGB_THRESHOLD_AND_PARTITIONS_EXISTING_SCOPE',
      errorFigures716.over40 === 12 && JSON.stringify(errorReading716) === JSON.stringify(measuredZero716) &&
      splitReading716.pair_count === 1 && splitReading716.pairs[0].whole_sample_px === 12 &&
      splitReading716.pairs[0].scope_sample_px === 4 && splitReading716.pairs[0].inherited_sample_px === 8 &&
      JSON.stringify(errorPopulation716.rows(errorFigures716).map(x => x.row)) === JSON.stringify(seamPairRows(errorFigures716, populationParts716, [4, 3], populationViewport716).map(x => x.row)),
      JSON.stringify({ error: errorFigures716.over40, whole: errorReading716, split: splitReading716 }),
      'the RGB-only defect changes every sample by100 but cannot change observed reference membership; the independent four-cell mask partitions whole12 into scope4 and inherited8, never another denominator or allowance');
    const dot716 = newRaster(1, 1); dot716.data.set([80, 60, 40, 255]);
    const separatedParts716 = ['back', 'front', 'marker'].map((name, i) => ({ name, from: `full:${name}`, x: i === 2 ? 3 : 0, y: 0, image: dot716 }));
    const separatedPopulation716 = createSeamPopulation(separatedParts716, [4, 3], populationViewport716);
    seamFigures(populationArt716, populationArt716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, separatedPopulation716.observe);
    const separatedReading716 = separatedPopulation716.finish();
    const populationTotal716 = (p: ReturnType<typeof zeroPopulation716.finish>) =>
      p.pairs.reduce((n, row) => n + row.whole_sample_px, 0) + p.single_art.reduce((n, row) => n + row.whole_sample_px, 0) + p.no_reference_art.whole_sample_px;
    say('CK716_ONLY_OBSERVED_REFERENCE_PAIRS_EXIST_AND_BUCKETS_PARTITION_THE_SAMPLES',
      separatedReading716.pair_count === 1 && separatedReading716.pairs[0].parts.join('|') === 'back|front' && separatedReading716.pairs[0].whole_sample_px === 1 &&
      separatedReading716.single_art.length === 1 && separatedReading716.single_art[0].part === 'marker' && separatedReading716.single_art[0].whole_sample_px === 2 &&
      separatedReading716.no_reference_art.whole_sample_px === 9 &&
      [measuredZero716, singleReading716, emptyReading716, splitReading716, separatedReading716].every(p => populationTotal716(p) === p.measured_sample_px),
      JSON.stringify(separatedReading716),
      'the shared source texel0 contributes only to sample0; marker texel3 contributes to samples2 and3. No 2x2 footprint can see both, so no guessed front/marker or back/marker pair exists; all12 samples still belong to exactly one typed bucket');
    const faint716 = newRaster(1, 1); faint716.data.set([80, 60, 40, 1]);
    const faintPopulation716 = createSeamPopulation(['back', 'front'].map(name => ({ name, from: `full:${name}`, x: 0, y: 0, image: faint716 })), [4, 3], populationViewport716);
    seamFigures(populationArt716, populationArt716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, faintPopulation716.observe);
    say('CK716_REFERENCE_MEMBERSHIP_KEEPS_ALPHA_ABOVE_ZERO_NOT_THE_DRAWN_ALPHA_THRESHOLD',
      faintPopulation716.finish().pair_count === 1 && faintPopulation716.finish().pairs[0].whole_sample_px === 1 &&
      faintPopulation716.finish().no_reference_art.whole_sample_px === 11,
      JSON.stringify(faintPopulation716.finish()),
      'the two source texels have alpha1, so the existing reference attribution sees both at sample0; this census does not substitute the renderer DRAWN alpha threshold');

    // #705: fix support and expectations before reading a candidate render. IDs below
    // denote exact ordered contributor stacks, not residual colours or set names.
    const support705 = (reference: number[], posed = reference, depth = 2): SeamSupport => ({
      reference: Int32Array.from(reference), posed: Int32Array.from(posed),
      referenceDepth: Uint8Array.from(reference, () => depth), posedDepth: Uint8Array.from(posed, () => depth),
    });
    const base705 = support705([1, 1, 1, 1]);
    const unchanged705 = seamEffectSelection(base705, support705([1, 1, 1, 1]));
    const changed705 = seamEffectSelection(base705, support705([1, 2, 1, 1]));
    const posed705 = seamEffectSelection(base705, support705([1, 1, 1, 1], [1, 1, 3, 1]));
    const singleton705 = seamEffectSelection(base705, support705([1, 1, 1, 1], undefined, 1));
    const unavailable705 = seamEffectSelection(base705, { ...base705, unavailable: { code: 'SOURCE_ATTACHMENT_MISSING', slot: 'drawing', attachment: 'missing' } });
    say('CK705_AFFECTS_ARE_REFERENCE_AND_POSED_STACK_DEPENDENCIES_NOT_SET_NAMES_OR_RESIDUALS',
      [...unchanged705.mask].every(x => x === 0) && JSON.stringify([...changed705.mask]) === '[0,1,0,0]' &&
      JSON.stringify([...posed705.mask]) === '[0,0,1,0]' && [...singleton705.mask, ...unavailable705.mask].every(x => x === 1) &&
      unchanged705.reasons.inherited === 4 && unavailable705.reasons.unavailable === 4,
      JSON.stringify([unchanged705.reasons, changed705.reasons, posed705.reasons, singleton705.reasons, unavailable705.reasons]),
      'replacement/hide/front/gather changes the reference stack; posed descendants/order/third occluders change the actual draw stack; singleton/no-art and unreadable support remain conservative, never silently zero');
    // A 5 by 3 grid with isolated changes on each edge and overlapping causes at the last pixel.
    const before1842 = support705(Array(15).fill(1));
    const after1842 = support705(Array(15).fill(1));
    before1842.referenceDepth[2] = 1;
    after1842.referenceDepth[5] = 0;
    after1842.posed[9] = 2;
    after1842.reference[12] = 2;
    after1842.reference[14] = after1842.posed[14] = 2;
    after1842.referenceDepth[9] = after1842.referenceDepth[14] = 1;
    const mixed1842 = seamEffectSelection(before1842, after1842);
    const blocked1842 = seamEffectSelection(before1842, { ...after1842, unavailable: { code: 'SOURCE_ATTACHMENT_MISSING', slot: 'drawing', attachment: 'missing' } });
    say('CK1842_SEAM_EFFECT_GRID_PRESERVES_EDGE_CELLS_AND_REASON_PRIORITY',
      isDeepStrictEqual([...mixed1842.mask], [0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1]) &&
      isDeepStrictEqual([...mixed1842.cellReasons], [4, 4, 2, 4, 4, 2, 4, 4, 4, 1, 4, 4, 0, 4, 0]) &&
      isDeepStrictEqual(mixed1842.reasons, { reference_changed: 2, posed_changed: 1, no_art_or_singleton: 2, unavailable: 0, inherited: 10 }) &&
      blocked1842.mask.every(x => x === 1) && blocked1842.cellReasons.every(x => x === 3) &&
      isDeepStrictEqual(blocked1842.reasons, { reference_changed: 0, posed_changed: 0, no_art_or_singleton: 0, unavailable: 15, inherited: 0 }),
      JSON.stringify([mixed1842, blocked1842]),
      'Missing support overrides all cells. Otherwise reference wins over pose, pose over shallow support, and only inherited cells leave the mask clear.');
    const composite705 = newRaster(20, 10);
    const render705 = newRaster(20, 10);
    for (let q = 0; q < 200; q++) { composite705.data[q * 4 + 3] = 255; render705.data[q * 4 + 3] = 255; }
    // One affected cell differs by 40, at the threshold, plus 100 inherited
    // cells differing by 255. Affected mean = 40/200, NOT 40/1 or 25500/200.
    render705.data[0] = 40;
    for (let q = 100; q < 200; q++) render705.data[q * 4] = 255;
    const mask705 = new Uint8Array(200); mask705[0] = 1;
    const vp705 = { x: 0, y: 0, width: 20, height: 10, scale: 1, pixelWidth: 20, pixelHeight: 10 };
    const stage705 = { x: 0, y: 0, width: 20, height: 10 };
    const affected705 = seamFigures(composite705, render705, stage705, vp705, [0, 0, 0, 0], undefined, false, mask705);
    const whole705 = seamFigures(composite705, render705, stage705, vp705, [0, 0, 0, 0]);
    const meanOnly705 = newRaster(20, 10); for (let q = 0; q < 200; q++) meanOnly705.data.set([2, 0, 0, 255], q * 4);
    const mean705 = seamFigures(composite705, meanOnly705, stage705, vp705, [0, 0, 0, 0], undefined, false, new Uint8Array(200).fill(1));
    const bar705 = (mean: number, count: number) => barsNotMet({ gate_spine_html_green: true, seam_mean: mean, seam_px_over_40: count, seam_frame_scale: 1 }).includes('seam');
    // A=20000: 25 cells on a/b plus 26 on c/d, each at |d|100. The
    // mean .255 is below1, so only the aggregate51 (not either pair) fails.
    const aggregateReference705 = newRaster(200, 100), aggregateFrame705 = newRaster(200, 100);
    for (let q = 0; q < 20000; q++) { aggregateReference705.data[q * 4 + 3] = 255; aggregateFrame705.data[q * 4 + 3] = 255; }
    for (const offset of [0, 100]) for (let y = 5; y < 10; y++) for (let x = 5; x < 10; x++) aggregateFrame705.data[(y * 200 + x + offset) * 4] = 100;
    aggregateFrame705.data[(10 * 200 + 105) * 4] = 100;
    const aggregateViewport705 = { x: 0, y: 0, width: 200, height: 100, scale: 1, pixelWidth: 200, pixelHeight: 100 };
    const aggregate705 = seamFigures(aggregateReference705, aggregateFrame705, { x: 0, y: 0, width: 200, height: 100 }, aggregateViewport705, [0, 0, 0, 255]);
    const pairArt705 = newRaster(100, 100); for (let q = 0; q < 10000; q++) pairArt705.data[q * 4 + 3] = 255;
    const aggregatePairs705 = seamPairRows(aggregate705, ['a', 'b', 'c', 'd'].map((name, i) => ({ name, from: `full:${name}`, x: i < 2 ? 0 : 100, y: 0, image: pairArt705 })), [200, 100], aggregateViewport705);

    say('CK706_FIXED_DENOMINATOR_MEAN_ONLY_AND_ONE_AGGREGATE_ALLOWANCE_PRESERVE_BASE_FAILURE',
      affected705.mean === 0.2 && affected705.over40 === 0 && whole705.over40 === 100 && mean705.mean === 2 && mean705.over40 === 0 &&
      bar705(mean705.mean, mean705.over40) && !bar705(1, 50) && bar705(1.001, 50) &&
      aggregate705.mean === 0.255 && aggregate705.over40 === 51 && aggregatePairs705.length === 2 &&
      JSON.stringify(aggregatePairs705.map(p => p.row.px_over_40)) === '[26,25]' && bar705(aggregate705.mean, aggregate705.over40) &&
      barsNotMet({ gate_spine_html_green: true, seam_mean: 0, seam_px_over_40: 51, seam_frame_scale: 1, sets: { unchanged: { seam_mean: 0, seam_px_over_40: 0, seam_frame_scale: 1 } } }).includes('seam'),
      `affected ${affected705.mean}/${affected705.over40}; whole ${whole705.mean}/${whole705.over40}; mean-only ${mean705.mean}/${mean705.over40}; aggregate ${aggregate705.mean}/${aggregate705.over40}, pairs ${aggregatePairs705.map(p => p.row.px_over_40).join("+")}`,
      'A=200 for both readings; a 40-level residual is in the mean even though not over40; 25+26 exceeds the one allowance50 although neither pair does; an alternate never clears a base failure');
    const pin705 = { spec: 'rigc-frames/1', pinned: { by: '--viewport', outside: [] } };
    const pinFaults705: string[] = [];
    for (const [label, pin, vp] of [
      ['outside', { pinned: { by: '--viewport', outside: [{ slot: 'edge', frames: [0] }] } }, vp705],
      ['missing', {}, vp705], ['phase', pin705, { ...vp705, x: 0.5 }],
    ] as const) {
      try { seamCanonicalViewport(stage705, vp, pin); } catch (e) { pinFaults705.push(`${label}:${String(e)}`); }
    }
    const oddStage705 = { x: -2.5, y: 0, width: 5, height: 5 };
    const oddUnion705 = seamUnionViewport(oddStage705, [{ state: 'base', bounds: { minX: -3, minY: -0.25, maxX: 4, maxY: 5.25 } }]);
    const unionFaults705 = [
      () => seamStateBounds(join(dir, 'missing-union-candidate'), 'unavailable'),
      () => seamUnionViewport(stage705, []),
      () => seamUnionViewport(stage705, [{ state: 'invalid', bounds: { minX: NaN, minY: 0, maxX: 1, maxY: 1 } }]),
      () => seamUnionViewport(stage705, [{ state: 'huge', bounds: { minX: 0, minY: 0, maxX: 100000, maxY: 100000 } }]),
    ].map(read => { try { read(); return ''; } catch (error) { return String(error); } });
    say('CK707_COMMON_UNION_KEEPS_SOURCE_PHASE_AND_REFUSES_UNAVAILABLE_OR_OVERSIZED_BOUNDS',
      seamCanonicalViewport(stage705, vp705, pin705).scale === 1 &&
      seamCanonicalViewport({ ...stage705, x: 0.25 }, { ...vp705, x: 0.25 }, pin705).x === 0.25 &&
      pinFaults705.length === 3 && pinFaults705.every(x => x.includes('CHECK_SEAM_DOMAIN')) &&
      JSON.stringify(oddUnion705) === JSON.stringify({ x: -3.5, y: -1, width: 8, height: 7, scale: 1, pixelWidth: 8, pixelHeight: 7 }) &&
      unionFaults705.every(x => x.includes('CHECK_SEAM_DOMAIN')),
      JSON.stringify({ pinFaults: pinFaults705, oddUnion: oddUnion705, unionFaults: unionFaults705 }),
      'snap relative to authored origin, including odd-width half phase; only a complete fixed union passes outside metadata. Missing/nonfinite/oversized reads refuse before a union raster is allocated.');

    // Independent full-U numerator: two outside cells at level255 contribute
    // 510/A20=25.5 and count2; scene excludes them, while its original A2
    // counts the unchanged interior sample. No enlarged-canvas denominator.
    const unionReference705 = newRaster(5, 4), unionFrame705 = newRaster(7, 4);
    for (let q = 0; q < 20; q++) unionReference705.data[q * 4 + 3] = 255;
    for (let q = 0; q < 28; q++) unionFrame705.data[q * 4 + 3] = 255;
    for (const x of [5, 6]) unionFrame705.data[x * 4] = 255;
    const unionViewport705 = { x: 0, y: 0, width: 7, height: 4, scale: 1, pixelWidth: 7, pixelHeight: 4 };
    const unionStage705 = { x: 0, y: 0, width: 5, height: 4 };
    const unionParts716 = ['back', 'front'].map(name => ({ name, from: `full:${name}`, x: 0, y: 0, image: unionReference705 }));
    const unionPopulation716 = createSeamPopulation(unionParts716, [5, 4], unionViewport705);
    const scenePopulation716 = createSeamPopulation(unionParts716, [5, 4], unionViewport705);
    const fullUnion705 = seamFigures(unionReference705, unionFrame705, unionStage705, unionViewport705, [0, 0, 0, 255], undefined, false, undefined, true, unionPopulation716.observe);
    const sceneUnion705 = seamFigures(unionReference705, unionFrame705, unionStage705, unionViewport705, [0, 0, 0, 255], undefined, true, undefined, true, scenePopulation716.observe);
    say('CK714_UNION_OUTSIDE_RESIDUAL_COUNTS_WITH_FIXED_A_AND_SCENE_EXCLUDES_OUTSIDE',
      fullUnion705.denominator === 20 && fullUnion705.mean === 25.5 && fullUnion705.over40 === 2 && bar705(fullUnion705.mean, fullUnion705.over40) &&
      sceneUnion705.denominator === 2 && sceneUnion705.mean === 0 && sceneUnion705.over40 === 0,
      JSON.stringify({ full: fullUnion705, scene: sceneUnion705 }),
      'RGB construction before renderer observations: non-scene sum510 divided by authored20, never union28; a 5x4 scene retains exactly the original2 interior cells and excludes original border and outside cells.');
    const unionReading716 = unionPopulation716.finish(), sceneReading716 = scenePopulation716.finish();
    say('CK716_POPULATION_COUNTS_INCLUDED_UNION_OR_SCENE_SAMPLES_NOT_THE_FIXED_MEAN_DENOMINATOR',
      unionReading716.measured_sample_px === 28 && unionReading716.pairs[0].whole_sample_px === 20 && unionReading716.no_reference_art.whole_sample_px === 8 &&
      sceneReading716.measured_sample_px === 2 && sceneReading716.pairs[0].whole_sample_px === 2 && sceneReading716.no_reference_art.whole_sample_px === 0 &&
      populationTotal716(unionReading716) === 28 && populationTotal716(sceneReading716) === 2 &&
      fullUnion705.denominator === 20 && sceneUnion705.denominator === 2,
      JSON.stringify({ full: unionReading716, scene: sceneReading716 }),
      'the unchanged #705 calls include28 non-scene union cells but only2 original scene-interior cells; the non-scene mean still divides by authored20, so this support count is not a replacement denominator');

    // #705 semantic identity: two differently packed representations carry
    // exactly the same source attachment, own art, posed vertices and colour.
    const sourceMapping705 = { type: 'mesh', image: 'own.png', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], weights: [[{ bone: 'b', x: 0, y: 0, weight: 1 }]] };
    const semantic705 = { slot: 'slot', attachment: 'drawing', source: sourceMapping705,
      image: { width: 2, height: 2, rgba_sha256: 'own RGBA content' }, vertices: [0, 0, 2, 0, 2, 2], color: [1, 1, 1, 1] };
    const layoutA705 = { ...semantic705, atlas: { page: 'page-a', uv: [0, 0, 0.5, 0.5], globalPageHash: 'unrelated-page-bytes-A', globalIndex: 0 } };
    const layoutB705 = { ...semantic705, source: { weights: sourceMapping705.weights, triangles: sourceMapping705.triangles, uvs: sourceMapping705.uvs, image: 'same-bytes/own.png', type: 'mesh' }, atlas: { page: 'page-b', uv: [0.5, 0.5, 1, 1], globalPageHash: 'unrelated-page-bytes-B', globalIndex: 99 } };
    const semanticToken705 = seamDrawingSignature(layoutA705);
    const binding705 = { skins: { default: { slot: { placeholder: { ...sourceMapping705, name: 'drawing' } } } } };
    const bound705 = seamSourceAttachment(binding705, 'slot', 'drawing');
    const bindingErrors705: string[] = [];
    for (const input of [
      { rig: binding705, slot: 'slot', attachment: 'missing' },
      { rig: { skins: { default: { slot: { a: { ...sourceMapping705, name: 'drawing' }, b: { ...sourceMapping705, name: 'drawing' } } } } }, slot: 'slot', attachment: 'drawing' },
      { rig: { skins: { default: { slot: { drawing: { ...sourceMapping705, sequence: {} } } } } }, slot: 'slot', attachment: 'drawing' },
    ]) { try { seamSourceAttachment(input.rig, input.slot, input.attachment); } catch (error) { bindingErrors705.push(String(error)); } }

    const semanticNegatives705 = [
      { ...semantic705, image: { ...semantic705.image, rgba_sha256: 'changed OWN art' } },
      { ...semantic705, vertices: [0, 0, 3, 0, 2, 2] },
      { ...semantic705, color: [1, 1, 1, 0.5] },
      { ...semantic705, source: { ...sourceMapping705, uvs: [0, 0, 0, 1, 1, 1] } },
      { ...semantic705, source: { ...sourceMapping705, triangles: [0, 2, 1] } },
      { ...semantic705, source: { ...sourceMapping705, weights: [[{ bone: 'other', x: 0, y: 0, weight: 1 }]] } },
    ];
    say('CK710_PACKING_REPRESENTATION_IS_NOT_A_DRAWING_CHANGE_BUT_SOURCE_MAPPING_IS',
      bound705.image === 'own.png' && bindingErrors705.length === 3 &&
      ['SOURCE_ATTACHMENT_MISSING', 'SOURCE_ATTACHMENT_AMBIGUOUS', 'SOURCE_MAPPING_UNSUPPORTED'].every((code, i) => bindingErrors705[i].includes(code)) &&
      semanticToken705 === seamDrawingSignature(layoutB705) && semanticNegatives705.every(input => seamDrawingSignature(input) !== semanticToken705),
      JSON.stringify({ repackedInherited: semanticToken705 === seamDrawingSignature(layoutB705), ownArtWorldColorUvTriangleWeightNegatives: semanticNegatives705.map(input => seamDrawingSignature(input) !== semanticToken705) }),
      'the exact helper used by the actual rig/skin binding ignores only image-path/atlas representation and object-key order; own resolved pixels, actual vertices/colour and every source UV/topology/weight definition remain semantic. No per-pixel RGBA string is interned.');

    const { scopeHome705, failHome705, knownPatch705, edgeRgba705, outsideRgba705, sourceCrops705 } = writeSeamScope705Fixtures(dir);
    const scopeCalls705: string[][] = [];
    const live705 = rigcRunnerAt(suiteRigc(), spawnRigc);
    const tap705: RigcRunner = args => {
      const request = [...args];
      // runCheck has no public still-size flag. Its injected runner can request
      // a different fitted diagnostic size without changing canonical argv.
      if (request[0] === 'render' && request.includes('--animation') && request[request.indexOf('--animation') + 1] === 'still' && !request.includes('--viewport')) request[request.indexOf('--max') + 1] = '192';
      scopeCalls705.push(request); return live705(request);
    };
    const scopeResult705 = runCheck(scopeHome705, join(scopeHome705, 'out'), tap705, undefined, DEFAULT_PACK_MODE, undefined, undefined, true, true, undefined, true, undefined, undefined, undefined, undefined, true);
    const scopeFigures705 = scopeResult705.figures;
    const canonicalCalls705 = scopeCalls705.filter(args => args[0] === 'render' && args.includes('--viewport'));
    const canonicalBuiltOnce705 = canonicalCalls705.every(args => scopeCalls705.filter(call => call[0] === 'build' && call[call.indexOf('--out') + 1] === args[args.indexOf('--candidate') + 1]).length === 1);
    say('CK708_STOCK_SOURCE_GRID_SEAM_HAS_ONE_EXTRA_RENDER_PER_STATE_AND_NO_EXTRA_GATE',
      scopeFigures705.PASS && scopeFigures705.seam_frame_scale === 1 &&
      scopeFigures705.seam_scope?.auto_frame_raw.frame_scale !== scopeFigures705.seam_scope?.whole.frame_scale && canonicalCalls705.length === 3 && canonicalBuiltOnce705 &&
      Object.values(scopeFigures705.sets ?? {}).length === 2 && Object.values(scopeFigures705.sets ?? {}).every(row => row.PASS && row.seam_frame_scale === 1 && row.seam_scope?.unavailable === undefined && row.seam_scope?.mode === 'source-grid/affected-set' && (row.seam_scope.whole_pairs ?? []).every(pair => !('picture' in pair) && pair.frame_box.length === 4 && pair.rig_box.length === 4)) &&
      canonicalCalls705.every(args => args[args.indexOf('--viewport') + 1] === '-48,0,112,96' && args[args.indexOf('--max') + 1] === '112') &&
      existsSync(join(scopeHome705, 'out', STILL_DIR, 'frames.json')) && existsSync(join(scopeHome705, 'out', 'setup_still_auto', 'frames.json')),
      JSON.stringify({ PASS: scopeFigures705.PASS, canonicalRenders: canonicalCalls705.length, alreadyBuiltOnce: canonicalBuiltOnce705, sets: scopeFigures705.sets }),
      'the source scale/origin is independent of the disjoint third drawing extent; all regular gates still run, each pinned render reuses its already built candidate, and source/blink still keep their original auto-fitted path');
    const stockPopulations716 = [scopeFigures705.seam_scope?.population, ...Object.values(scopeFigures705.sets ?? {}).map(row => row.seam_scope?.population)];
    say('CK716_STOCK_ZERO_ERROR_STATES_RETAIN_THE_MEASURED_REFERENCE_POPULATION',
      scopeFigures705.seam_px_over_40 === 0 && stockPopulations716.length === 3 &&
      stockPopulations716.every(p => p !== undefined && p.pair_count === p.pairs.length && p.pair_count > 0 &&
        p.pairs.some(row => row.parts.join('|') === 'back|front' && row.whole_sample_px > 0) && populationTotal716(p) === p.measured_sample_px),
      JSON.stringify(stockPopulations716),
      'the unchanged CK708 actual stock engine run supplies base and two selected states; no new build/render. Source back/front support exists even when all threshold-error lists are empty');
    const edgeFrame705 = readFrameSet(join(scopeHome705, 'out', STILL_DIR)).frames[0].image;
    const edgeSidecar705 = JSON.parse(readFileSync(join(scopeHome705, 'out', STILL_DIR, 'frames.json'), 'utf8')) as { pinned: { by: string; outside: unknown[] } };
    const edgeRead705 = Array.from(edgeFrame705.data.subarray((46 * edgeFrame705.width + 95) * 4, (46 * edgeFrame705.width + 95) * 4 + 4));
    // The fixture constructor declares source right edges 98/100/112. Snap
    // official float32 world endpoints onto the same source-relative ceil grid
    // as seamUnionViewport; raw world floats need not be those integer edges.
    const sourceRightCells705 = (domain: NonNullable<typeof scopeFigures705.seam_scope>['domain'], state: string): number | undefined => {
      if (domain === undefined) return undefined;
      const maxX = domain.states.find(row => row.state === state)?.bounds?.maxX;
      return maxX === undefined ? undefined : Math.ceil(maxX - domain.authored.x);
    };
    const scopeRightCells705 = ['base', 'extent40', 'extent52'].map(state => sourceRightCells705(scopeFigures705.seam_scope?.domain, state));
    const [scopeBaseCells705, scope40Cells705, scope52Cells705] = scopeRightCells705;
    say('CK713_OPAQUE_EDGE_ART_IS_VISIBLE_ON_THE_PINNED_SOURCE_DOMAIN',
      scopeFigures705.PASS && scopeFigures705.seam_frame_scale === 1 && edgeFrame705.width === 112 &&
      scopeFigures705.seam_scope?.denominator_px === 96 * 96 &&
      scopeBaseCells705 === 98 && scope40Cells705 === 100 && scope52Cells705 === 112 &&
      scopeBaseCells705 < scope40Cells705 && scope40Cells705 < scope52Cells705 &&
      scopeFigures705.seam_scope.domain?.viewport.width === 112 &&
      edgeSidecar705.pinned.by === '--viewport' && edgeSidecar705.pinned.outside.length === 0 &&
      JSON.stringify(edgeRead705) === JSON.stringify(edgeRgba705) && readPng(join(scopeHome705, 'images', 'edge.png')).data[(1 * 5 + 2) * 4 + 3] === 255,
      JSON.stringify({ actualEdgeFrameWidth: edgeFrame705.width, actualBaseA: scopeFigures705.seam_scope?.denominator_px, sourceRightCells: scopeRightCells705, sourceTexel: [95, 46], sourceRgba: edgeRgba705, stockFrameRgba: edgeRead705, actualBoundsAndCommonU: scopeFigures705.seam_scope?.domain, pinned: edgeSidecar705.pinned }),
      'the existing CK708 stock run: transparent last two columns extend the actual quad outside authored96, base bounds reach98, while selected extent40/52 reach100/112 and grow common U to112 without denominator dilution; opaque95,46 remains exact. CK709 separately counts actual opaque outside art as error, not a clipped PASS.');

    const failedScope705 = runCheck(failHome705, join(failHome705, 'out'), live705, undefined, DEFAULT_PACK_MODE, undefined, undefined, true, true, undefined, true, undefined, undefined, undefined, undefined, true);
    const inheritedSets705 = ['extent40', 'extent52'].map(name => failedScope705.figures.sets?.[name]);
    const measuredBounds705 = failedScope705.figures.seam_scope?.domain;
    const failedRightCells705 = ['base', 'extent40', 'extent52'].map(state => sourceRightCells705(measuredBounds705, state));
    const [failedBaseCells705, failed40Cells705, failed52Cells705] = failedRightCells705;
    const basePair705 = failedScope705.figures.seam_scope?.whole_pairs?.find(pair => pair.parts.join('|') === 'back|front');
    const outsideSet705 = failedScope705.figures.sets?.outside;
    const outsideWhole705 = outsideSet705?.seam_scope?.whole_pairs ?? [];
    const outsideStill705 = readFrameSet(join(failHome705, 'out', STILL_DIR, 'outside'));
    const outsideFrame705 = outsideStill705.frames[0].image;
    const outsidePixel705 = Array.from(outsideFrame705.data.subarray((3 * outsideFrame705.width + 100) * 4, (3 * outsideFrame705.width + 100) * 4 + 4));
    const outsideContrast705 = Math.max(...outsideRgba705.slice(0, 3).map((value, channel) => Math.abs(value - outsideStill705.background[channel])));
    const baseSeamProblems705 = failedScope705.problems.filter(problem => problem.code === 'CHECK_SEAM_WITHIN_BAR' && problem.object.includes('(base, judged once)'));
    const samePair705 = (parts: readonly string[]): boolean => parts.join('|') === 'back|front';
    say('CK711_ACTUAL_BASE_FAILURE_IS_INHERITED_ONCE_BY_UNCHANGED_PAIRS',
      knownPatch705 === 8 * 8 && basePair705?.px_over_40 === knownPatch705 &&
      failedBaseCells705 === 98 && failed40Cells705 === 100 && failed52Cells705 === 112 &&
      failedBaseCells705 < failed40Cells705 && failed40Cells705 < failed52Cells705 &&
      measuredBounds705?.viewport.width === 112 && failedScope705.figures.PASS === false && failedScope705.figures.seam_px_over_40 !== null && failedScope705.figures.seam_px_over_40 >= knownPatch705 &&
      baseSeamProblems705.length === 1 && baseSeamProblems705[0].detail.includes('back') && baseSeamProblems705[0].detail.includes('front') &&
      inheritedSets705.every(row => row !== undefined && row.PASS && row.seam_px_over_40 === 0 && row.seam_scope !== undefined && row.seam_scope.unavailable === undefined && row.seam_scope.whole.px_over_40 >= knownPatch705 &&
        row.seam_scope.pairs?.some(pair => samePair705(pair.parts) && pair.whole_px_over_40 === knownPatch705 && pair.affected_px_over_40 === 0 && pair.inherited_px_over_40 === pair.whole_px_over_40 && pair.reasons.inherited === pair.whole_px_over_40)) &&
      !failedScope705.problems.some(problem => problem.object.includes('set "extent40"') || problem.object.includes('set "extent52"')) &&
      outsideSet705?.PASS === true && outsideSet705.seam_scope?.unavailable === undefined &&
      outsideSet705.seam_px_over_40 === 1 && outsideWhole705.reduce((sum, pair) => sum + (pair.outside_authored_px ?? 0), 0) === 1 &&
      JSON.stringify(outsidePixel705) === JSON.stringify(outsideRgba705) && outsideContrast705 > SEAM_PX_LEVEL,
      JSON.stringify({ actualBaseCount: failedScope705.figures.seam_px_over_40, actualBaseA: failedScope705.figures.seam_scope?.denominator_px, sourceRightCells: failedRightCells705, sourceCrops: sourceCrops705, independentlyPlantedCells: knownPatch705, overallPASS: failedScope705.figures.PASS, baseProblems: baseSeamProblems705, basePair: basePair705, actualStateBoundsAndCommonU: measuredBounds705, inheritedSets: inheritedSets705, outside: { set: outsideSet705, rawPairs: outsideWhole705, sourceSample: [100, 3], actualRgba: outsidePixel705, actualBackground: outsideStill705.background, contrast: outsideContrast705 } }),
      'one additional runCheck serves CK711/712: selected sets extend source-relative ceil cells from base98 to100/112, all states use U112x96 with fixed A9216, and the original back/front raw64 stays exactly64/affected0/inherited64. A separate set adds one opaque sample at crop100,3: actual stock RGBA, outside count1 and affected count1 must retain it. This is engine integration; no extra runCheck or public producer.');
    const coveredSet705 = failedScope705.figures.sets?.cover;
    const coveredScope705 = coveredSet705?.seam_scope;
    const coveredPair705 = coveredScope705?.pairs?.find(pair => samePair705(pair.parts));
    const coverProblems705 = failedScope705.problems.filter(problem => problem.code === 'CHECK_SEAM_WITHIN_BAR' && problem.object.includes('set "cover"'));
    say('CK712_ACTUAL_THIRD_OCCLUSION_FAILS_THE_AFFECTED_ORIGINAL_PAIR',
      coveredSet705?.PASS === false && coveredScope705 !== undefined && coveredScope705.unavailable === undefined && coveredPair705 !== undefined && coveredPair705.affected_px_over_40 >= knownPatch705 && coveredPair705.affected_px_over_40 > 50 &&
      (coveredPair705.reasons.posed_changed ?? 0) >= knownPatch705 && coverProblems705.length === 1 && coverProblems705[0].detail.includes('back') && coverProblems705[0].detail.includes('front') &&
      coveredScope705.changes?.some(change => change.scope === 'posed' && change.drawing === 'marker' && change.reasons.includes('geometry')) === true &&
      failedScope705.problems.length === baseSeamProblems705.length + coverProblems705.length,
      JSON.stringify({ sameReferencePair: coveredPair705, set: coveredSet705, namedFailure: coverProblems705, allProblems: failedScope705.problems }),
      'the reference pair stays back/front; only the real third drawing moves over its known 8x8 patch. The actual semantic-support construction must select that residual, retain its full contribution and name the pair; a policy-only integer-stack plant cannot establish this proof.');
    const inheritedPopulationPairs716 = inheritedSets705.map(row => row?.seam_scope?.population?.pairs.find(pair => samePair705(pair.parts)));
    const affectedPopulationPair716 = coveredScope705?.population?.pairs.find(pair => samePair705(pair.parts));
    say('CK716_STOCK_POPULATION_SCOPE_DOES_NOT_REJUDGE_INHERITED_ERRORS_OR_HIDE_AFFECTED_ERRORS',
      inheritedPopulationPairs716.every(pair => pair !== undefined && pair.whole_sample_px >= knownPatch705 && pair.inherited_sample_px >= knownPatch705 &&
        pair.whole_sample_px === pair.scope_sample_px + pair.inherited_sample_px) &&
      affectedPopulationPair716 !== undefined && affectedPopulationPair716.scope_sample_px >= knownPatch705 &&
      affectedPopulationPair716.whole_sample_px === affectedPopulationPair716.scope_sample_px + affectedPopulationPair716.inherited_sample_px &&
      basePair705?.px_over_40 === knownPatch705 && coveredPair705 !== undefined && coveredPair705.affected_px_over_40 >= knownPatch705 &&
      inheritedSets705.every(row => row?.PASS === true) && coveredSet705?.PASS === false && failedScope705.figures.PASS === false,
      JSON.stringify({ inherited: inheritedPopulationPairs716, affected: affectedPopulationPair716, originalBaseError: basePair705, originalAffectedError: coveredPair705 }),
      'the existing real64-cell defect stays baseFAIL; its exact inherited and occlusion-selected cells bound the corresponding population support. Other zero-error boundary cells may remain conservatively selected, so scope support is not mislabeled as threshold error');
    const clippedHome705 = join(dir, 'source-grid-clipped');
    writeCheckRig(clippedHome705);
    const clippedRig705 = JSON.parse(readFileSync(join(clippedHome705, 'rig.json'), 'utf8')) as { bones: Array<{ name: string; x: number }> };
    clippedRig705.bones[0].x += CHECK_RIG.w;
    writeFileSync(join(clippedHome705, 'rig.json'), JSON.stringify(clippedRig705));
    const clippedRun705 = runCli(['check', '--rig', clippedHome705, '--out', join(clippedHome705, 'out')]);
    const outsideFig705 = readJsonFile(join(clippedHome705, 'out', 'check.json'));
    const outsideScope705 = outsideFig705?.seam_scope as { denominator_px?: number; domain?: { viewport: { width: number } }; whole_pairs?: Array<{ outside_authored_px?: number }> } | undefined;
    say('CK709_ACTUAL_OUTSIDE_ART_IS_COUNTED_ON_COMPLETE_UNION_NOT_CLIPPED_PASS',
      clippedRun705.status === 1 && clippedRun705.out.includes('CHECK_SEAM_WITHIN_BAR') && !clippedRun705.out.includes('CHECK_SEAM_DOMAIN') && outsideFig705?.PASS === false &&
      outsideScope705?.denominator_px === CHECK_RIG.w * CHECK_RIG.h && (outsideScope705.domain?.viewport.width ?? 0) > CHECK_RIG.w &&
      (outsideScope705.whole_pairs ?? []).some(pair => (pair.outside_authored_px ?? 0) > 0),
      JSON.stringify({ exit: clippedRun705.status, output: clippedRun705.out, scope: outsideScope705 }),
      'the original root translation moves real opaque drawings past authored D; all are rendered on complete U, and full non-scene numerator keeps their outside residual with fixed authored denominator. No art, pose, threshold or gate bypass is changed.');

}
