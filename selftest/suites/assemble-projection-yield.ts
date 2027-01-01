import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  softTrailBounds, cleanedOccluderFixture, softOccluderFixture, softTrailDiff, yieldLimbCoverFixture,
  SOFT_SKIN,
} from '../../fixtures/soft_occluder.ts';
import { runYieldContourChecks } from '../../tools/check_yield_contour.ts';
import { yieldRimFixture, rimCount, rimPixel } from '../../fixtures/yield_rim.ts';
import { AUTOMATIC_WRITERS as AW817, pixelProvenance } from '../../src/provenance.ts';
import { assembleConfig, paint, FRAMED_HEAD, writeAssembleFixture, writeRun } from '../../fixtures/assemble_fixture.ts';
import { assembleStage } from '../../src/build.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { assemble, type AssembleInput, driftLine, softOcclusionLine } from '../../src/assemble.ts';
import { parseConfig, parseEarlyConfig } from '../../src/config.ts';
import { exportLayers } from '../../src/layers.ts';
import { encodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import type { AssembleSuiteDependencies, FixtureCaseReporter } from '../../selftest.ts';
import { runScopedYieldCases } from './assemble-yield.ts';

export function runProjectionYieldControls(
  dir: string,
  say: FixtureCaseReporter,
  dependencies: AssembleSuiteDependencies,
): void {
  const { codes, fixtureInput, refusals } = dependencies;
  runYieldContourChecks((name, pass, detail) => say(name, pass, detail, 'issue #841: public synthetic source projection and protected ownership controls'));

  // Issue #819: independent flat-colour controls. A 48x48 front square's 5x5-eroded core is 44x44 = 1936.
  // Moving peers keep the existing seam/fringe passes from repainting the planted source defect.
  const yieldFixture819 = (label: string, opt: { frontDelta?: number; backDelta?: number; frontAlpha?: number; backAlpha?: number; back?: boolean; speck?: boolean } = {}): Omit<AssembleInput, 'seamRule'> => {
    const yd = join(dir, 'yield-' + label);
    const rgb819 = (d: number): [number, number, number] => [100 + d, 100, 100];
    const rectangle819 = (lo: number, hi: number, d: number) => ({ x0: lo, y0: lo, x1: hi, y1: hi, colour: rgb819(d) });
    const yp: Array<[string, 'full', string]> = [...(opt.back === false ? [] : [['under', 'full', 'neck'] as [string, 'full', string]]), ['front', 'full', 'topwear']];
    writeAssembleFixture(yd, assembleConfig({ plan: yp, extend: [], headBox: [0, 0, 64, 64], rigScale: 1 }), paint(64, 64, rgb819(0), []), {
      full: [...(opt.back === false ? [] : [{ name: 'neck', depth: 0.6, rects: [rectangle819(0, 64, opt.backDelta ?? 0)] }]), { name: 'topwear', depth: 0.4, rects: [rectangle819(8, 56, opt.frontDelta ?? 100), ...(opt.speck ? [{ x0: 32, y0: 32, x1: 33, y1: 33, colour: rgb819(100) }] : [])] }], head: FRAMED_HEAD,
    });
    for (const [tag, alpha] of [['neck', opt.backAlpha], ['topwear', opt.frontAlpha]] as const) {
      if (alpha === undefined || (tag === 'neck' && opt.back === false)) continue;
      const path = join(yd, 'full', 'parts', tag + '.png'), image = readPng(path);
      for (let i = 3; i < image.data.length; i += 4) if (image.data[i] > 0) image.data[i] = alpha;
      writeFileSync(path, encodePngBytes(image));
    }
    return { ...fixtureInput(yd), turnMovingPair: () => true };
  };
  const yieldRun819 = (label: string, enabled: boolean, opt: Parameters<typeof yieldFixture819>[1] = {}) => {
    const input = { ...yieldFixture819(label, opt), seamRule: 'near-white' as const, yieldRefused: enabled };
    return assemble(input);
  };
  // #825: an independent max-min ROI outside the stationary hem catches
  // source ink travelling on the rotating amodal layer, without rewarding holes.
  const softOff825 = assemble(softOccluderFixture());
  const softOn825 = assemble({ ...softOccluderFixture(), keepUnderOccluders: ['under'] });
  const under825 = (r: ReturnType<typeof assemble>) => r.images.find(p => p.record.name === 'under')!;
  const offDiff825 = softTrailDiff(under825(softOff825));
  // HQ #1073 ruling: #828's alpha 8..128 range overlaps ghost cleanup at 8.
  // Preserve the zero oracle on the first drawn value, alpha 9, separately.
  const drawnFixture833 = softOccluderFixture('soft', 9);
  const drawnOn833 = assemble({ ...drawnFixture833, keepUnderOccluders: ['under'] });
  const drawnOff833 = assemble(softOccluderFixture('soft', 9));
  const drawnDiff833 = softTrailDiff(under825(drawnOn833));
  const bounded833 = softTrailBounds(under825(softOn825), softOccluderFixture().full.layers[1].pixels);
  say('AS825_SOFT_HEM_RED_FIRST_AND_OWN_AMODAL_PIXELS_REMOVE_THE_MAX_MIN_TRAIL_WITHOUT_HOLES',
    offDiff825.count > 0 && bounded833.valid && bounded833.ghosts.length > 0 && bounded833.drawn > 0 &&
      drawnDiff833.count === 0 && drawnDiff833.population > 0 && drawnDiff833.alphaHoles === 0 && under825(drawnOn833).image.data.every((v, i) => v === SOFT_SKIN[i % 4]),
    `off=${JSON.stringify(offDiff825)}; ghost=${JSON.stringify(bounded833)}; alpha9=${JSON.stringify(drawnDiff833)}`,
    'HQ #1073 ruling on #828 alpha 8..128: each ghost residual is bounded by its own raw cover alpha with zero holes; first-drawn alpha 9 retains the original zero-ink oracle');
  say('AS833_LOST_DRAWN_SOFT_RESTORATION_FAILS_THE_ZERO_CONJUNCT',
    softTrailDiff(under825(drawnOff833)).count > 0 && !softTrailBounds(under825(drawnOff833), drawnFixture833.full.layers[1].pixels).valid && drawnDiff833.count === 0,
    `restoration disabled=${JSON.stringify(softTrailDiff(under825(drawnOff833)))}; enabled=${JSON.stringify(drawnDiff833)}`,
    'HQ #1073 ruling on #828 alpha 8..128: a planted loss of restoration under drawn alpha 9 must fail the unchanged zero-ink conjunct');
  const ghostProbe833 = bounded833.ghosts[0];
  const boundMutant833 = { ...under825(softOn825), image: newRaster(under825(softOn825).image.width, under825(softOn825).image.height) };
  boundMutant833.image.data.set(under825(softOn825).image.data);
  const ghostIndex833 = ((ghostProbe833.sourceY - boundMutant833.record.y) * boundMutant833.image.width + ghostProbe833.sourceX - boundMutant833.record.x) * 4;
  boundMutant833.image.data[ghostIndex833] = SOFT_SKIN[0] - ghostProbe833.bound - 1;
  const overBound833 = softTrailBounds(boundMutant833, softOccluderFixture().full.layers[1].pixels);
  boundMutant833.image.data[ghostIndex833 + 3] = 0;
  const holeBound833 = softTrailBounds(boundMutant833, softOccluderFixture().full.layers[1].pixels);
  say('AS833_GHOST_BOUND_AND_ALPHA_HOLE_NEGATIVES_ARE_REFUSED',
    bounded833.valid && !overBound833.valid && overBound833.ghosts.some(p => p.observed > p.bound) && !holeBound833.valid && holeBound833.alphaHoles > 0,
    `positive=${bounded833.valid}; excess=${overBound833.ghosts.filter(p => p.observed > p.bound).length}; holes=${holeBound833.alphaHoles}`,
    'HQ #1073 ruling on #828 alpha 8..128: a residual exceeding its mapped raw alpha and a transparent sample both fail the ghost conjunct');
  const ghostOff833 = assemble(cleanedOccluderFixture());
  const ghostOn833 = assemble({ ...cleanedOccluderFixture(), keepUnderOccluders: ['surface'] });
  const ghostSurface833 = ghostOn833.images.find(p => p.record.name === 'surface')!;
  let layerKept833 = 0, paintingMismatch833 = 0;
  for (let y = 9; y < 55; y++) for (let x = 9; x < 55; x++) {
    const p = ((y - ghostSurface833.record.y) * ghostSurface833.image.width + x - ghostSurface833.record.x) * 4;
    const d = 1 + Math.floor(39 * ((x - 8) + 2 * (y - 8)) / 141);
    if ([210 + d, 160 + d, 140 + d].every((v, c) => ghostSurface833.image.data[p + c] === v)) layerKept833++;
    if ([210, 160, 140, 255].some((v, c) => ghostSurface833.image.data[p + c] !== v)) paintingMismatch833++;
  }
  say('AS833_REMOVED_GHOST_IS_NOT_A_FINAL_FRONT_COVER',
    layerKept833 === 0 && paintingMismatch833 === 0 && JSON.stringify(ghostOff833.parts) === JSON.stringify(ghostOn833.parts) &&
      ghostOff833.images.every((p, i) => Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(ghostOn833.images[i].image))) === 0) && (ghostOn833.softOcclusion?.length ?? 0) === 0,
    `layer-kept=${layerKept833}; painting mismatch=${paintingMismatch833}; readings=${ghostOn833.softOcclusion?.length ?? 0}`,
    'the generated alpha-8 diagonal is absent in the final stack; the opt-in must match the omitted option and cannot report kept pixels under removed cover');
  const softKept833 = drawnOn833.softOcclusion?.find(q => q.part === 'under');
  say('AS833_REAL_SOFT_COVER_COUNTS_ONLY_RESTORED_FINAL_SUPPORT',
    softKept833 !== undefined && softKept833.kept > 0 && softKept833.kept === softKept833.front.reduce((n, q) => n + q.px, 0) &&
      softOcclusionLine(softKept833).includes(`kept ${softKept833.kept} original own-layer px`) && drawnDiff833.count === 0,
    JSON.stringify(softKept833), 'HQ #1073 ruling on #828 alpha 8..128: the alpha-9 drawn-cover oracle stays zero and its informational count equals restored final support');
  const edge825 = (['opaque', 'none'] as const).map(edge => {
    const off = assemble(softOccluderFixture(edge)), on = assemble({ ...softOccluderFixture(edge), keepUnderOccluders: ['under'] });
    return { edge, equal: JSON.stringify(off.parts) === JSON.stringify(on.parts) && off.images.every((p, i) => Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(on.images[i].image))) === 0) };
  });
  say('AS825_OPAQUE_EDGE_AND_NO_FRONT_OCCLUDER_ARE_BYTE_IDENTICAL', edge825.every(p => p.equal), JSON.stringify(edge825), 'a fully opaque edge and absent front cover both take the old path');
  const reordered825 = (enabled: boolean) => assemble({ ...softOccluderFixture(), keepUnderOccluders: enabled ? ['under'] : [], cuts: [{ from: 'cover', into: 'rear_hem', polygon: [[16, 34], [72, 34], [72, 42], [16, 42]], overlap: 0, draw: 'back' }] });
  const rearOff825 = reordered825(false), rearOn825 = reordered825(true);
  say('AS825_CUT_MOVED_BEHIND_THE_UNDER_PART_IS_NOT_A_FRONT_OCCLUDER',
    JSON.stringify(rearOff825.parts) === JSON.stringify(rearOn825.parts) && rearOff825.images.every((p, i) => Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(rearOn825.images[i].image))) === 0) && (rearOn825.softOcclusion?.length ?? 0) === 0,
    `final stack=${rearOn825.images.map(p => p.record.name)}; soft readings=${rearOn825.softOcclusion?.length ?? 0}`, 'the final cut draw order, not its source layer order, determines which part covers the under-part');
  const cutRemedy825 = assemble({ ...softOccluderFixture(), cuts: [{ from: 'under', into: 'piece', polygon: [[32, 34], [44, 34], [44, 42], [32, 42]], overlap: 0, draw: { before: 'cover' } }] });
  const pieceReading825 = cutRemedy825.softOcclusion?.find(q => q.part === 'piece');
  say('AS825_DERIVED_CUT_REMEDY_NAMES_THE_CONFIGURABLE_ORIGINAL_PLAN_PART', pieceReading825?.sourcePart === 'under' && softOcclusionLine(pieceReading825).includes('assemble.keep_under_occluders: ["under"]') && !softOcclusionLine(pieceReading825).includes('assemble.keep_under_occluders: ["piece"]'),
    JSON.stringify(pieceReading825), 'a cut name identifies the output, while the remedy names the original source part accepted by the loader; no guessed or unresolvable config name is suggested');
  const cross825 = softOccluderFixture('soft', 9);
  cross825.head = { ...cross825.head, layers: [cross825.full.layers[1]] };
  cross825.full = { ...cross825.full, layers: [cross825.full.layers[0]] };
  cross825.plan = [['under', 'full', 'neck'], ['cover', 'head', 'topwear']];
  const crossOn825 = assemble({ ...cross825, keepUnderOccluders: ['under'] });
  say('AS825_SOFT_FRONT_IN_THE_OTHER_RUN_RETAINS_THE_SAME_OWN_PIXELS', softTrailDiff(under825(crossOn825)).count === 0 && Array.from({ length: 8 * 24 }, (_, i) => [32 + i % 24, 34 + Math.floor(i / 24)]).every(([x, y]) => { const p = under825(crossOn825); const q = ((y - p.record.y) * p.record.w + x - p.record.x) * 4; return SOFT_SKIN.every((v, c) => p.image.data[q + c] === v); }), JSON.stringify(crossOn825.softOcclusion), 'HQ #1073 ruling on #828 alpha 8..128: first-drawn alpha 9 stays zero across runs; the final stack, not run-local ownership, determines cover');
  say('AS825_DERIVED_RETAKE_READING_NAMES_THE_REMEDY_WITHOUT_CLAIMING_A_DRIFT_REFUSAL',
    softOff825.softOcclusion?.find(q => q.part === 'under')?.changed === 100 && softOff825.softOcclusion.some(q => softOcclusionLine(q).includes('assemble.keep_under_occluders: ["under"]')) && softOn825.softOcclusion?.some(q => q.kept > 0 && softOcclusionLine(q).includes('kept')) === true,
    JSON.stringify({ off: softOff825.softOcclusion, on: softOn825.softOcclusion }), 'source-projection writer plus changed original RGBA plus actual soft front support derives the informational report; no observation of motion or defect is invented');
  try {
    const alt825 = (enabled: boolean) => {
      const d = join(dir, 'soft-alternate825-' + enabled), f = softOccluderFixture('soft', 9);
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, 'painting.png'), encodePngBytes(f.source));
      exportLayers(f.full, join(d, 'full')); writeRun(join(d, 'head'), FRAMED_HEAD, 96);
      const cfg = assembleConfig({ plan: f.plan, extend: [], resolution: 96, rigScale: 1, headBox: f.headBox });
      const ac = cfg.assemble as Record<string, unknown>; ac.keep_under_occluders = enabled ? ['under'] : [];
      ac.alternates = [{ name: 'mirror', source: 'painting.png', full: 'full', head: 'head' }];
      writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
      const o = join(d, 'out'), logs: string[] = [];
      const r = assembleStage({ source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: 'core' }, { partsJson: join(o, 'parts.json'), partsDir: join(o, 'parts'), recomposite: join(o, 'recomposite.png'), errorMap: join(o, 'error.png') }, l => logs.push(l));
      const base = under825(r), alternate = readPng(join(o, 'parts', 'mirror_under.png'));
      return { base: softTrailDiff(base), alternate: softTrailDiff({ ...base, image: alternate }), same: Buffer.compare(Buffer.from(encodePngBytes(base.image)), Buffer.from(encodePngBytes(alternate))) === 0, remedy: logs.some(l => l.includes('assemble.keep_under_occluders')) };
    };
    const off = alt825(false), on = alt825(true);
    say('AS825_REAL_STAGE_AND_FULL_ALTERNATE_FORWARD_THE_HANDLE', off.base.count > 0 && off.alternate.count > 0 && on.base.count === 0 && on.alternate.count === 0 && off.same && on.same && off.remedy && on.remedy,
      JSON.stringify({ off, on }), 'HQ #1073 ruling on #828 alpha 8..128: first-drawn alpha 9 stays zero through both actual build.ts branches; the logged remedy and emitted PNGs are read back');
  } catch (error) { say('AS825_REAL_STAGE_AND_FULL_ALTERNATE_FORWARD_THE_HANDLE', false, String(error), 'fixture/reader refusal is not a completed pixel test'); }
  const pixel825 = (r: ReturnType<typeof assemble>, name: string, x: number, y: number): number[] => {
    const p = r.images.find(q => q.record.name === name)!;
    const at = ((y - p.record.y) * p.record.w + x - p.record.x) * 4;
    return Array.from(p.image.data.subarray(at, at + 4));
  };
  const marker825 = [10, 220, 20, 255];
  const filled825 = (enabled: boolean) => assemble({ ...softOccluderFixture(), keepUnderOccluders: enabled ? ['under'] : [], cuts: [{ from: 'under', into: 'piece', polygon: [[32, 34], [44, 34], [44, 42], [32, 42]], overlap: 0, draw: 'front', under: 'amodal-under.png' }], under: [paint(12, 8, [10, 220, 20], [])] });
  const fillOff825 = filled825(false), fillOn825 = filled825(true);
  say('AS825_AUTHORED_UNDER_FILL_AND_FRONT_CUT_KEEP_THEIR_OWN_PROVENANCE',
    JSON.stringify(pixel825(fillOff825, 'under', 36, 38)) === JSON.stringify(marker825) && JSON.stringify(pixel825(fillOn825, 'under', 36, 38)) === JSON.stringify(marker825) && under825(fillOff825).record.provenance?.hand_px === under825(fillOn825).record.provenance?.hand_px && Buffer.compare(Buffer.from(encodePngBytes(fillOff825.images.find(p => p.record.name === 'piece')!.image)), Buffer.from(encodePngBytes(fillOn825.images.find(p => p.record.name === 'piece')!.image))) === 0,
    `under-fill off=${pixel825(fillOff825, 'under', 36, 38)}, on=${pixel825(fillOn825, 'under', 36, 38)}; hand=${under825(fillOff825).record.provenance?.hand_px}/${under825(fillOn825).record.provenance?.hand_px}`, 'a filled base pixel is outside the original region; a cut drawn in front of the cover has no front occluder; neither may be replaced by the original source layer');
  const merged825 = (enabled: boolean) => {
    const f = softOccluderFixture(), marker = newRaster(96, 96);
    for (let p = 0; p < 96 * 96; p++) if (f.full.layers[0].pixels.data[p * 4 + 3] > 0) marker.data.set(marker825, p * 4);
    return assemble({ ...f, full: { ...f.full, layers: [{ ...f.full.layers[0], pixels: marker }, f.full.layers[1]] }, head: { ...f.head, layers: [f.full.layers[0]] }, headBox: [0, 0, 96, 40], plan: [['under', 'head', 'neck'], ['cover', 'full', 'topwear']], extend: [{ part: 'under', run: 'full', tag: 'neck' }], keepUnderOccluders: enabled ? ['under'] : [] });
  };
  const mergeOff825 = merged825(false), mergeOn825 = merged825(true);
  say('AS825_MERGED_SOURCE_SAMPLES_ARE_NOT_REPLACED_BY_THE_HEAD_LAYER_BASELINE',
    JSON.stringify(pixel825(mergeOff825, 'under', 40, 38)) === JSON.stringify(marker825) && JSON.stringify(pixel825(mergeOn825, 'under', 40, 38)) === JSON.stringify(marker825) && under825(mergeOff825).record.merged_px > 0 && under825(mergeOff825).record.merged_px === under825(mergeOn825).record.merged_px,
    `merged off=${pixel825(mergeOff825, 'under', 40, 38)}, on=${pixel825(mergeOn825, 'under', 40, 38)}; merged px=${under825(mergeOff825).record.merged_px}/${under825(mergeOn825).record.merged_px}`, 'trace.from and ring retain extension provenance; a matching coordinate in the original head layer does not authorize replacing a full-run sample');
  const combinedAbsent825 = assemble(yieldLimbCoverFixture()), combinedEmpty825 = assemble({ ...yieldLimbCoverFixture(), keepUnderOccluders: [] });
  const combinedYields825 = combinedAbsent825.yieldReadings ?? [];
  say('AS825_DEFAULT_OFF_COMBINED_YIELD_AND_LIMB_COVER_KEEP_THE_HISTORICAL_PATH',
    combinedYields825.some(q => q.yielded > 0) && combinedYields825.every(q => q.preserved === undefined) && JSON.stringify(combinedAbsent825.parts) === JSON.stringify(combinedEmpty825.parts) && combinedAbsent825.images.every((p, i) => Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(combinedEmpty825.images[i].image))) === 0),
    JSON.stringify(combinedYields825), 'with the new handle absent/empty no new keptRetake pixel may skip a historical yield; the lower cap exercises the existing limb-cover protection independently');
  const rawProv825 = under825(drawnOn833).record.provenance;
  const forcedProjectionWriters825 = new Int32Array(96 * 96).fill(AW817.sourceProjection);
  const independentlyClassified825 = pixelProvenance(under825(drawnOn833).image, under825(drawnOn833).record.x, under825(drawnOn833).record.y, 96, forcedProjectionWriters825, [], 0, drawnFixture833.full.layers[0].pixels);
  say('AS825_RESTORED_VALUES_ARE_CLASSIFIED_AS_OWN_LAYER_DESPITE_RETAINED_PROJECTION_WRITERS',
    rawProv825?.unchanged_layer_px === 24 * 72 && rawProv825.automatic_px === 0 && rawProv825.hand_px === 0 && independentlyClassified825.unchanged_layer_px === 24 * 72 && independentlyClassified825.automatic_px === 0,
    JSON.stringify({ actual: rawProv825, forcedProjectionWriters: independentlyClassified825 }), 'HQ #1073 ruling on #828 alpha 8..128: first-drawn alpha 9 retains all own RGBA; immutable raw equality takes precedence over retained or independently forced projection writer IDs');
  const softConfig825 = (value: unknown) => {
    const cfg = assembleConfig({ plan: [['under', 'full', 'neck'], ['cover', 'full', 'topwear']], extend: [] });
    (cfg.assemble as Record<string, unknown>).keep_under_occluders = value;
    return cfg;
  };
  const values825: unknown[] = [[], ['under'], false, 'under', [1], ['under', 'under'], ['absent']];
  const doors825 = values825.map(value => ({ value, errors: [refusals(() => parseConfig(softConfig825(value))), refusals(() => parseEarlyConfig(softConfig825(value), 'assemble')), refusals(() => parseEarlyConfig(softConfig825(value), 'layers'))] }));
  say('AS825_CONFIG_TYPE_NAMES_AND_DUPLICATES_ARE_CHECKED_AT_THE_REAL_DOORS',
    doors825.every((q, i) => q.errors.every((e, d) => (i < 2 || (i === 6 && d === 2)) ? e === null : e !== null)),
    doors825.map(q => `${JSON.stringify(q.value)}:${q.errors.map(codes).join('/')}`).join('; '),
    'the early layers door checks shape and duplicates without assuming it has a plan; assemble/full resolve each named source part');
  // #832: the four alpha bands contain 40^2 - 32^2 = 576 pixels.
  // The eroded opaque core contains 28^2 = 784 refused seeds; the opaque
  // 2-pixel border is traversed for body connectivity but is never yielded.
  const rimResult832 = (opt: Parameters<typeof yieldRimFixture>[0] = {}, enabled = true) => assemble({ ...yieldRimFixture(opt), yieldRefused: enabled });
  const rimFront832 = (r: ReturnType<typeof assemble>) => r.images.find(p => p.record.name === 'front')!;
  const rimOff832 = rimResult832({}, false), rimOn832 = rimResult832();
  const rimReading832 = rimOn832.yieldReadings?.find(p => p.part === 'front');
  let rimRgbChanges832 = 0, rimAlphaChanges832 = 0, holes832 = 0, croppedRim832 = 0;
  const raw832 = yieldRimFixture().full.layers[1].pixels;
  const back832 = rimOn832.images.find(p => p.record.name === 'under')!;
  for (let y = 12; y < 52; y++) for (let x = 12; x < 52; x++) {
    if (Math.min(x - 12, 51 - x, y - 12, 51 - y) >= 4) continue;
    const got = rimPixel(rimFront832(rimOn832), x, y), q = (y * 64 + x) * 4;
    const box = rimFront832(rimOn832).record;
    if (x < box.x || y < box.y || x >= box.x + box.w || y >= box.y + box.h) croppedRim832++;
    else if (got.slice(0, 3).some((v, c) => v !== raw832.data[q + c])) rimRgbChanges832++;
    if (got[3] !== raw832.data[q + 3]) rimAlphaChanges832++;
    if (rimPixel(back832, x, y)[3] !== 255) holes832++;
  }
  say('AS832_REFUSED_BODY_RIM_RED_CONTROL_AND_ALPHA_ONLY_YIELD_WITHOUT_HOLES',
    rimCount(rimFront832(rimOff832)) === 576 && rimCount(rimFront832(rimOn832)) === 0 && rimReading832?.yieldedRim === 576 && rimReading832.yielded === 784 + 576 && rimRgbChanges832 === 0 && rimAlphaChanges832 === 576 && holes832 === 0,
    `rim off=${rimCount(rimFront832(rimOff832))}, on=${rimCount(rimFront832(rimOn832))}; ${JSON.stringify(rimReading832)}; RGB changes in emitted box=${rimRgbChanges832}, cropped-away rim=${croppedRim832}, alpha changes=${rimAlphaChanges832}, holes=${holes832}`,
    'hand-derived square bands; the off branch plants the defect, every cleared rim pixel retains an opaque back sample; alpha-zero rim outside the new crop has no emitted RGB sample');
  const controlCases832 = [
    { name: 'mismatch', opt: { mismatch: true }, expected: 576 },
    { name: 'nonopaque249', opt: { holderAlpha: 249 }, expected: 576 },
    { name: 'opaque250', opt: { holderAlpha: 250 }, expected: 0 },
    { name: 'topmostMismatch', opt: { blocker: true }, expected: 576 },
  ].map(q => ({ ...q, result: rimResult832(q.opt) }));
  say('AS832_MATCH_AND_OPACITY_ARE_CHECKED_ON_THE_EXPOSED_TOPMOST_HOLDER',
    controlCases832.every(q => rimCount(rimFront832(q.result)) === q.expected),
    controlCases832.map(q => `${q.name}=${rimCount(rimFront832(q.result))}/${q.expected}`).join('; '),
    'the mismatching opaque middle blocks the matching bottom; the existing 249/250 holder boundary and the 100-channel mismatch are independent negatives');
  const diagonal832 = rimResult832({ diagonal: true });
  let isolatedDiff832 = 0;
  for (let y = 54; y < 60; y++) for (let x = 24; x < 40; x++) if (JSON.stringify(rimPixel(rimFront832(rimOff832), x, y)) !== JSON.stringify(rimPixel(rimFront832(rimOn832), x, y))) isolatedDiff832++;
  say('AS832_EIGHT_CONNECTED_RIM_REACHES_A_DIAGONAL_BUT_LEAVES_THE_ISOLATED_ISLAND_AND_OPAQUE_BORDER',
    rimPixel(rimFront832(diagonal832), 11, 11)[3] === 0 && diagonal832.yieldReadings?.find(q => q.part === 'front')?.yieldedRim === 577 && isolatedDiff832 === 0 && rimPixel(rimFront832(rimOn832), 24, 56)[3] === 100 && rimPixel(rimFront832(rimOn832), 16, 24)[3] === 255 && rimPixel(rimFront832(rimOn832), 17, 24)[3] === 255,
    `diagonal alpha=${rimPixel(rimFront832(diagonal832), 11, 11)[3]}, isolated RGBA changes=${isolatedDiff832}, opaque band=${rimPixel(rimFront832(rimOn832), 16, 24)[3]}/${rimPixel(rimFront832(rimOn832), 17, 24)[3]}`,
    'a four-neighbour flood would miss (11,11); an all-fringe clear would destroy the separate 16x6 island; the two-pixel erosion band is connectivity support, not a new refusal');
  const partial832 = yieldRimFixture();
  partial832.keepUnderOccluders = ['under'];
  // Left rim has a mismatching holder, while the interior still seeds yield.
  for (let y = 20; y < 44; y++) for (let x = 12; x < 16; x++) partial832.full.layers[0].pixels.data[(y * 64 + x) * 4] = 0;
  const partialOn832 = assemble(partial832);
  say('AS832_RIM_MATCH_IS_PER_PIXEL_AFTER_THE_CORE_HAS_ALREADY_YIELDED',
    rimReading832?.yielded === 1360 && partialOn832.yieldReadings?.find(q => q.part === 'front')?.yieldedRim === 576 - 96 && rimPixel(rimFront832(partialOn832), 12, 24)[3] === 40 && rimPixel(rimFront832(partialOn832), 51, 24)[3] === 0,
    JSON.stringify(partialOn832.yieldReadings), 'a valid seed cannot authorize a mismatching rim pixel; the opposite rim remains eligible');
  const off819 = yieldRun819('off', false), on819 = yieldRun819('on', true);
  const image819 = (r: ReturnType<typeof assemble>, name: string) => r.images.find(p => p.record.name === name)!;
  const remaining819 = (r: ReturnType<typeof assemble>) => {
    const p = image819(r, 'front'); let n = 0;
    for (let y = 10; y < 54; y++) for (let x = 10; x < 54; x++) if (p.image.data[((y - p.record.y) * p.record.w + x - p.record.x) * 4 + 3] > 0) n++;
    return n;
  };
  const yielded819 = (r: ReturnType<typeof assemble>) => r.drift.reduce((n, d) => n + (d.yieldedPx ?? 0), 0);
  say('AS819_OFF_IS_THE_PLANTED_VISIBLE_DEFECT_AND_ON_YIELDS_ONLY_ITS_REFUSED_CORE', remaining819(off819) === 44 * 44 && remaining819(on819) === 0 && yielded819(on819) === 44 * 44 && Buffer.compare(Buffer.from(encodePngBytes(image819(off819, 'under').image)), Buffer.from(encodePngBytes(image819(on819, 'under').image))) === 0,
    `off core drawn=${remaining819(off819)}, on=${remaining819(on819)}, yielded=${yielded819(on819)}; expected 1936 -> 0, back byte-identical`, 'the off run is the planted negative; the expected square core is computed independently of the yield implementation');
  const yieldEdges819 = [
    { label: 'mismatch', opt: { backDelta: 91 }, want: 0 }, { label: 'no-holder', opt: { back: false }, want: 0 },
    { label: 'back249', opt: { backAlpha: 249 }, want: 0 }, { label: 'back250', opt: { backAlpha: 250 }, want: 1936 },
    { label: 'back90', opt: { backDelta: 90 }, want: 1936 }, { label: 'front90', opt: { frontDelta: 90 }, want: 0 },
    { label: 'front91', opt: { frontDelta: 91 }, want: 1936 }, { label: 'front249', opt: { frontAlpha: 249 }, want: 0 },
  ].map(q => ({ ...q, got: yielded819(yieldRun819(q.label, true, q.opt)) }));
  say('AS819_MISMATCH_NO_HOLDER_AND_REAL_ALPHA_DRIFT_EDGES', yieldEdges819.every(q => q.got === q.want), yieldEdges819.map(q => `${q.label}=${q.got}/${q.want}`).join('; '), 'the real projection core, behind-holder reading and existing constants determine the threshold edges; no-holder and mismatch are independent negative controls');
  say('AS819_DRIFT_LINE_COUNTS_YIELDS_AND_NAMES_THE_OFF_REMEDY', on819.drift.some(d => driftLine(d).includes('yielded 1936 px')) && off819.drift.some(d => driftLine(d).includes('assemble.yield_refused')),
    `on: ${on819.drift.map(driftLine).join(' | ')}; off: ${off819.drift.map(driftLine).join(' | ')}`, 'the opt-in is discoverable from the observed refused body and says how many original front pixels it cleared');

  const td819 = join(dir, 'three-layer-yield819');
  writeAssembleFixture(td819, assembleConfig({ plan: [['under', 'full', 'neck'], ['middle', 'full', 'topwear'], ['front', 'head', 'face']], extend: [], headBox: [0, 0, 64, 64], rigScale: 1 }), paint(64, 64, [100, 100, 100], []), {
    full: [{ name: 'neck', depth: .6, rects: [{ x0: 0, y0: 0, x1: 64, y1: 64, colour: [100, 100, 100] }] }, { name: 'topwear', depth: .4, rects: [{ x0: 8, y0: 8, x1: 56, y1: 56, colour: [200, 100, 100] }] }],
    head: [{ name: 'face', depth: .3, rects: [{ x0: 16, y0: 16, x1: 48, y1: 48, colour: [200, 100, 100] }] }],
  });
  const threeInput819 = { ...fixtureInput(td819), seamRule: 'near-white' as const, turnMovingPair: () => true };
  const threeOff819 = assemble({ ...threeInput819, yieldRefused: false }), threeOn819 = assemble({ ...threeInput819, yieldRefused: true });
  const my819 = threeOn819.drift.find(d => d.part === 'middle')?.yieldedPx ?? 0, fy819 = threeOn819.drift.find(d => d.part === 'front')?.yieldedPx ?? 0;
  say('AS819_THREE_LAYERS_YIELD_ORIGINAL_REFUSALS_IN_BOTH_RUNS_WITHOUT_A_FIXED_GLOBAL_HOLDER_GUARD', my819 === 44 * 44 && fy819 === 28 * 28 && threeOn819.recomposite.data[(20 * 64 + 20) * 4] === 100 && threeOff819.recomposite.data[(20 * 64 + 20) * 4] === 200,
    `middle yielded=${my819}/1936, front=${fy819}/784; inner red off=${threeOff819.recomposite.data[(20 * 64 + 20) * 4]}, on=${threeOn819.recomposite.data[(20 * 64 + 20) * 4]}`, 'front is relative to its matching behind holder, not a fixed global holder: the full-run middle and head-run front each have original refused cores; back-to-front reads the unchanged matching base after the middle yields');
  try {
    const closed819 = yieldRun819('closed-refusal', true, { frontDelta: 0, speck: true }), cp819 = image819(closed819, 'front');
    say('AS819_ORIGINAL_REFUSAL_FILLED_BY_PROJECTION_CLOSING_STILL_YIELDS_AND_COUNTS_ONLY_WRITTEN_PROJECTED_PIXELS', yielded819(closed819) === 1 && cp819.record.source_px_taken === 44 * 44 - 1 && cp819.image.data[((32 - cp819.record.y) * cp819.record.w + 32 - cp819.record.x) * 4 + 3] === 0,
      `yielded=${yielded819(closed819)}/1, written projected=${cp819.record.source_px_taken}/1935`, 'one refused speck is filled by the projection closing; eligibility follows the original refusal mask, while the output projected count omits the pixel whose alpha was cleared');
  } catch (error) {
    say('AS819_ORIGINAL_REFUSAL_FILLED_BY_PROJECTION_CLOSING_STILL_YIELDS_AND_COUNTS_ONLY_WRITTEN_PROJECTED_PIXELS', false, String(error), 'the opt-in must account for a yielded pixel also taken by projection closing');
  }

  runScopedYieldCases(dir, say, dependencies);

  const configYield819 = (value: unknown, door: 'full' | 'assemble' | 'layers') => {
    const c = minimalConfig();
    c.seethrough = { resolution: 64, steps: 1, seed: 0, offload: false, head_box: [0, 0, 32, 32] };
    (c.assemble as Record<string, unknown>).yield_refused = value;
    return refusals(() => door === 'full' ? parseConfig(c) : door === 'assemble' ? parseEarlyConfig(c, 'assemble') : parseEarlyConfig(c, 'layers'));
  };
  const configEdges819 = (['full', 'assemble', 'layers'] as const).flatMap(door => [true, false, 'true', 1, null].map(value => ({ door, value, error: configYield819(value, door) })));
  say('AS819_CONFIG_BOOLEAN_IS_READ_AT_EVERY_CONFIG_DOOR', configEdges819.every(q => typeof q.value === 'boolean' ? q.error === null : q.error?.problems.some(p => p.code === 'CONFIG_FIELD_TYPE' && p.object === 'config.assemble.yield_refused')),
    configEdges819.map(q => `${q.door}:${JSON.stringify(q.value)}=${q.error === null ? 'loads' : codes(q.error)}`).join('; '), 'both declared boolean values load; each malformed declaration is a planted named refusal at full and early doors');

  // PR #821: the front and middle share a run. Its owner mask gives the inner refusal only to front.
  // A 32x32 front square eroded by5x5 has28x28=784 original refused pixels, independent of the lookup.
  const exposed819 = (label: string, alpha: number | null) => {
    const d = join(dir, 'exposed-holder819-' + label);
    const plan: Array<[string, 'full', string]> = [['under', 'full', 'neck'], ...(alpha === null ? [] : [['middle', 'full', 'bottomwear'] as [string, 'full', string]]), ['front', 'full', 'topwear']];
    writeAssembleFixture(d, assembleConfig({ plan, extend: [], headBox: [0, 0, 64, 64], rigScale: 1 }), paint(64, 64, [100, 100, 100], []), {
      full: [{ name: 'neck', depth: .8, rects: [{ x0: 0, y0: 0, x1: 64, y1: 64, colour: [100, 100, 100] }] },
        ...(alpha === null ? [] : [{ name: 'bottomwear', depth: .5, rects: [{ x0: 8, y0: 8, x1: 56, y1: 56, colour: [200, 100, 100] as [number, number, number] }] }]),
        { name: 'topwear', depth: .2, rects: [{ x0: 16, y0: 16, x1: 48, y1: 48, colour: [210, 100, 100] }] }], head: FRAMED_HEAD,
    });
    if (alpha !== null && alpha !== 255) {
      const path = join(d, 'full', 'parts', 'bottomwear.png'), im = readPng(path);
      // The loader requires nonempty parts: keep8x8 outside the front in the zero-alpha control.
      for (let k = 3; k < im.data.length; k += 4) im.data[k] = alpha === 0 && ((k - 3) / 4) % im.width < 8 && Math.floor((k - 3) / 4 / im.width) < 8 ? 255 : alpha;
      writeFileSync(path, encodePngBytes(im));
    }
    const r = assemble({ ...fixtureInput(d), seamRule: 'near-white', turnMovingPair: () => true, yieldRefused: true });
    const front = image819(r, 'front'); let retained = 0;
    for (let y = 18; y < 46; y++) for (let x = 18; x < 46; x++) if (front.image.data[((y - front.record.y) * front.record.w + x - front.record.x) * 4 + 3] > 0) retained++;
    return { alpha, retained, yielded: r.yieldReadings?.find(q => q.part === 'front')?.yielded ?? 0, centreRed: r.recomposite.data[(24 * 64 + 24) * 4] };
  };
  const exposedRows819 = [255, 250, 249, 0, null].map((alpha, i) => exposed819(String(i), alpha));
  say('AS819_EXPOSED_OPAQUE_SAME_RUN_MIDDLE_MUST_MATCH_BEFORE_FRONT_YIELDS',
    exposedRows819.every(q => q.alpha !== null && q.alpha >= 250 ? q.retained === 784 && q.yielded === 0 && q.centreRed === 210 : q.retained === 0 && q.yielded === 784),
    exposedRows819.map(q => `middleAlpha=${q.alpha}, front retained=${q.retained}, yielded=${q.yielded}, compositeRed=${q.centreRed}`).join('; '),
    'opaque mismatch must block the matching bottom; absent/zero-alpha middle and the real249/250 core edge are controls; the previous cross-run yielding-middle control remains unchanged');

  // Exercise build.ts's actual alternate assembly door; two identical input sets must agree at every emitted pixel.
  try {
    const altYield819 = (enabled: boolean) => {
      const d = join(dir, 'alternate-yield819-' + enabled), input = yieldFixture819('alternate-input-' + enabled);
      const cfg = assembleConfig({ plan: [['under', 'full', 'neck'], ['front', 'full', 'topwear']], extend: [], headBox: [0, 0, 64, 64], rigScale: 1 });
      cfg.turn = { pivot: .5, depths: { under: .6, front: .2 } };
      const ac = cfg.assemble as Record<string, unknown>; ac.yield_refused = enabled;
      ac.alternates = [{ name: 'mirror', source: join(dir, 'yield-alternate-input-' + enabled, 'painting.png'), full: join(dir, 'yield-alternate-input-' + enabled, 'full'), head: join(dir, 'yield-alternate-input-' + enabled, 'head') }];
      mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
      const o = join(d, 'out'), logs: string[] = [];
      const r = assembleStage({ source: join(dir, 'yield-alternate-input-' + enabled, 'painting.png'), full: join(dir, 'yield-alternate-input-' + enabled, 'full'), head: join(dir, 'yield-alternate-input-' + enabled, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: 'core' },
        { partsJson: join(o, 'parts.json'), partsDir: join(o, 'parts'), recomposite: join(o, 'recomposite.png'), errorMap: join(o, 'error.png') }, l => logs.push(l));
      const base = image819(r, 'front'), alternate = readPng(join(o, 'parts', 'mirror_front.png'));
      const cleared = (im: Raster): number => { let n = 0; for (let y = 10; y < 54; y++) for (let x = 10; x < 54; x++) if (im.data[((y - base.record.y) * im.width + x - base.record.x) * 4 + 3] === 0) n++; return n; };
      return { base: cleared(base.image), alternate: cleared(alternate), baseYielded: yielded819(r), frontSame: Buffer.compare(Buffer.from(encodePngBytes(base.image)), Buffer.from(encodePngBytes(alternate))) === 0,
        back: readFileSync(join(o, 'parts', 'under.png')), altBack: readFileSync(join(o, 'parts', 'mirror_under.png')), inputs: input.plan.length };
    };
    const offAlt819 = altYield819(false), onAlt819 = altYield819(true);
    say('AS819_REAL_FULL_ALTERNATE_FORWARDS_YIELD_REFUSED_WITH_IDENTICAL_ART_AND_BACK_PIXELS',
      offAlt819.base === 0 && offAlt819.alternate === 0 && offAlt819.frontSame && onAlt819.base === 1936 && onAlt819.alternate === 1936 && onAlt819.baseYielded === 1936 && onAlt819.frontSame &&
      Buffer.compare(offAlt819.back, onAlt819.back) === 0 && Buffer.compare(onAlt819.back, onAlt819.altBack) === 0,
      `actual assembleStage/full alternate: OFF cleared base=${offAlt819.base}, alternate=${offAlt819.alternate}; ON cleared base=${onAlt819.base}, alternate=${onAlt819.alternate}, base yielded=${onAlt819.baseYielded}; identical front=${onAlt819.frontSame}, back=${Buffer.compare(onAlt819.back, onAlt819.altBack) === 0}`,
      'the OFF run is the planted visible defect; ON must clear the independently expected44x44 core through both actual build.ts branches without repainting the back');
  } catch (error) {
    say('AS819_REAL_FULL_ALTERNATE_FORWARDS_YIELD_REFUSED_WITH_IDENTICAL_ART_AND_BACK_PIXELS', false, String(error), 'fixture/reader failure is reported separately from an executed pixel mismatch');
  }
}
