import { paintingEdges, type PaintingEdgeOptions } from '../../src/paintingedges.ts';
import { compareRigPixels, diffDraftsCommand, measureDiffDrafts, type DiffDraftSideInput } from '../../src/diffdrafts.ts';
import { PartsError } from '../../src/errors.ts';
import { encodePngBytes } from '../../src/raster/png.ts';
import { paintingGuardFixture } from '../../fixtures/painting_guard.ts';
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runPartsCheckChecks } from '../../fixtures/parts_check_checks.ts';
import { neckDraftFixture } from '../../fixtures/neck_draft.ts';
import { runSourceCoverChecks } from '../../fixtures/source_cover_checks.ts';
import { runHiddenExtentChecks } from '../../fixtures/hidden_extent.ts';
import { runOccluderConfigChecks, runOccluderCopyChecks } from '../../tools/check_occluders.ts';
import { runCropEdgeChecks } from '../../fixtures/crop_edge_checks.ts';
import { runDiffComponentChecks } from '../../tools/check_diffcomponents.ts';
import { runDiffDraftChecks } from '../../tools/check_diffdrafts.ts';
import { runPaintingEdgeChecks } from '../../tools/check_painting_edges.ts';
import { runGroundUnitChecks } from '../../tools/check_ground.ts';
import { runPinholeChecks } from '../../tools/check_pinholes.ts';
import { runRegionToleranceBindingChecks } from '../../tools/check_take_region.ts';
import { runRequirementsNamedChecks } from '../../tools/check_requirements_named.ts';
import { runPartVisibilityChecks, runSourceOverlapChecks } from '../../tools/check_part_visibility.ts';
import { counter, section } from '../support.ts';
import { runPaintingExtensionChecks } from '../../tools/check_painting_extension.ts';
import { EXPECTED_PARTS, writeAssembleFixture } from '../../fixtures/assemble_fixture.ts';
import { assemble, headGarmentOverlaps, paintedFigure, pixelOwners, type AssembleInput, type AssembleResult } from '../../src/assemble.ts';
import { cropClippedLines } from '../../src/assemble-bodies.ts';
import { checkPartsStage } from '../../src/partscheck.ts';
import { PartVisibility } from '../../src/partvisibility.ts';
import { serializeParts, writeParts } from '../../src/parts.ts';
import { sourceCoverReport, type SourceCoverLayer, type SourceCoverSet } from '../../src/sourcecover.ts';
import { newMask, newRaster, writePng, type Raster, RasterError } from '../../src/raster/index.ts';
import { VISIBILITY_STATE } from '../../src/visibility.ts';
import type { AssembleSuiteDependencies, FixtureCaseReporter } from '../../selftest.ts';
import { runLimbCases } from './assemble-limbs.ts';
import { artistControls, authorLayerControls } from './assemble-artist.ts';
import {
  runAssemblyAuthoringControls, runAssemblyConfigControls as runAssemblyConfigCases,
  runAssemblyProjectionControls, runDensityBoxControls,
} from './assemble-config.ts';
import { runHemPatchControls, runPolygonCutControls } from './assemble-cuts-and-patches.ts';
import { runAssemblyDriftDiagnostics, runAssemblyDriftLineControls } from './assemble-drift.ts';
import { runFringeControls } from './assemble-fringe.ts';
import { runAssemblyInputControls, runAssemblyPixelControls } from './assemble-pixels.ts';
import { runAssemblyCliPlanControls, runAssemblyPlanGeometryControls, runAssemblyPlanNoteControls } from './assemble-plan.ts';
import { runProjectionYieldControls } from './assemble-projection-yield.ts';
import { runAssemblyProvenanceControls } from './assemble-provenance.ts';
import { runAssemblyCliStampControls, runWrapperPngStampChecks as runWrapperPngStampCases } from './assemble-run-stamp.ts';
import { runAssemblySceneControls } from './assemble-scene.ts';

export function runAssemblyConfigControls(
  dir: string,
  say: FixtureCaseReporter,
  dependencies: Pick<AssembleSuiteDependencies, 'codes' | 'readOr' | 'refusals' | 'runCli' | 'withoutAssemblyConfig'>,
): void {
  runAssemblyConfigCases(dir, say, dependencies);
}

function runSourceCoverRankControls(dir: string, say: FixtureCaseReporter): void {
  const home = join(dir, 'input');
  mkdirSync(join(home, 'parts'), { recursive: true });
  const raster = newRaster(2, 1);
  raster.data.set([80, 90, 100, 255, 80, 90, 100, 255]);
  writePng(join(home, 'parts', 'part.png'), raster);
  writeParts(join(home, 'parts.json'), {
    rig_size: [2, 1], scale_rig_per_source: 1, ghost_px: {},
    parts: [{ name: 'part', from: 'head:face', x: 0, y: 0, w: 2, h: 1, opaque_px: 2, projected_core_px: 2,
      source_px_taken: 2, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 }],
  });
  const layer = (run: 'full' | 'head', name: string, rank: number): SourceCoverLayer => ({
    source: `${run}:${name}`, run, layer: name, depth_median: null, draw_order: 0, plan_rank: rank,
    planned_parts: [], extend_parts: [], input_layer: name, prepared: false, taken_layers: [],
  });
  const set: SourceCoverSet = {
    set: null, painting_sha256: '0'.repeat(64), grid: [2, 1], inputs: [], hidden_parts: [], inherited_parts: [],
    output_assets: [{ part: 'part', image: 'part.png' }],
    sources: [layer('head', 'face', 1), layer('head', 'neck', -1), layer('full', 'neck', 0)],
    parts: [{ part: 'part', source: 'head:face', support_px: 2, held_under_cover_px: 0, covered_by: [
      { source: 'full:neck', planned: true, pixels: { count: 1, spans: [[0, 0, 1]] } },
      { source: 'head:neck', planned: false, pixels: { count: 1, spans: [[0, 1, 2]] } },
    ] }],
  };
  const run = () => {
    writeFileSync(join(home, 'source_cover.json'), JSON.stringify(sourceCoverReport([set])));
    return checkPartsStage(home, join(dir, 'out'), () => {});
  };
  const good = run();
  set.parts[0].covered_by[0].planned = false;
  const bad = run();
  set.parts[0].covered_by[0].planned = true;
  set.sources.push(layer('full', 'neck', -1));
  const duplicate = run();
  const goodRows = [{ code: 'PARTS_UNPLANNED_SOURCE_COVER', set: null, part: 'part', source: 'head:neck', count: 1, spans: [[0, 1, 2]] }];
  say('AS1871_SOURCE_COVER_OWNER_USES_RUN_AND_ZERO_RANK',
    good.exit_code === 0 && JSON.stringify(good.reported) === JSON.stringify(goodRows) &&
    bad.exit_code === 1 && bad.refusals.length === 1 && bad.refusals[0].code === 'PARTS_CHECK_REPORT' &&
    bad.refusals[0].detail === 'source-cover owner is malformed' && JSON.stringify(bad.reported) === JSON.stringify(goodRows) &&
    duplicate.exit_code === 1 && duplicate.refusals.length === 1 && duplicate.refusals[0].code === 'PARTS_CHECK_REPORT' &&
    duplicate.refusals[0].detail === 'source-cover bindings are malformed' && duplicate.reported.length === 0,
    `reported ${JSON.stringify(good.reported)}; wrong rank ${bad.refusals.map(r => r.detail)}; duplicate ${duplicate.refusals.map(r => r.detail)}`,
    'A full-run owner at rank zero and an unplanned same-name head-run owner; a wrong planned flag and duplicate identity each refuse.');
}

function runGarmentProjectionReuseControls(say: FixtureCaseReporter): void {
  const f = neckDraftFixture();
  f.full.layers.push({ ...f.full.layers[0], name: 'collar', pixels: f.block(24, 8, 4, 3, f.ink) });
  f.plan.push(['trim', 'full', 'collar'], ['shirt-again', 'full', 'topwear'], ['throat-again', 'head', 'neck']);
  const rows = headGarmentOverlaps(f.full, f.head, f.geometry, f.plan);
  const strip = { part: 'throat', layer: 'topwear', px: 16, box: [24, 38, 32, 40] };
  const again = { ...strip, part: 'throat-again' };
  const portrait = { part: 'portrait', layer: 'collar', px: 12, box: [24, 8, 28, 11] };
  say('AS1871_GARMENT_PROJECTION_PRESERVES_PAIR_ORDER_AND_MULTIPLICITY',
    JSON.stringify(rows) === JSON.stringify([strip, strip, portrait, again, again]),
    JSON.stringify(rows), 'Distinct garment rasters cover two head parts; repeated plan rows retain all pairs in head-plan then garment-plan order.');
}

function runDiffDraftBoundaryControls(dir: string, say: FixtureCaseReporter): void {
  const image = newRaster(1, 1);
  image.data.set([1, 2, 3, 255]);
  const record = {
    name: 'constructor', from: 'full:back hair', x: 0, y: 0, w: 1, h: 1, opaque_px: 1, visible_px: 1,
    occluded_px: 0, projected_core_px: 1, source_px_taken: 1, visible_not_projected_px: 0,
    refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
  };
  const hash = 'a'.repeat(64);
  const entry = { record, sha256: hash, image };
  const side: DiffDraftSideInput = { partsSha256: hash, compositeSha256: hash, rigSize: [1, 1], parts: [entry], recomposite: image };
  const refusal = (run: () => unknown, code: string, object: string, detail = ''): boolean => {
    try { run(); }
    catch (err) {
      return err instanceof PartsError && err.problems.some(p => p.code === code && p.object === object && p.detail.includes(detail));
    }
    return false;
  };
  const missingImage = { record, sha256: hash } as typeof entry;
  const valid = measureDiffDrafts(side, side);
  const invalid = [
    new Array<typeof entry>(1), [Object.create(entry)], [missingImage],
  ].filter(parts => !refusal(() => measureDiffDrafts({ ...side, parts }, side), 'DIFF_DRAFTS_INPUT', 'left.parts[0]'));
  say('AS1855_01_DIFF_DRAFTS_REQUIRES_OWN_COMPLETE_ENTRIES',
    valid.summary.same === 1 && valid.parts[0].name === 'constructor' && invalid.length === 0 &&
      refusal(() => measureDiffDrafts({ ...side, parts: [entry, entry] }, side), 'DIFF_DRAFTS_INPUT', 'left part "constructor"', 'duplicate name true'),
    `same=${valid.summary.same}; ${invalid.length} malformed entry shapes missed`,
    'A prototype-spelled name is a valid key. A missing slot, inherited entry, omitted image or duplicate name cannot supply its crop.');

  const box = { x: 0, y: 0, w: 1, h: 1 };
  const gap = 1_000_000_000_000;
  const shifted = compareRigPixels({ ...box, x: -gap }, image, { ...box, x: gap }, image);
  const comparisonRefused = [NaN, Number.MAX_SAFE_INTEGER + 1].every(x =>
    refusal(() => compareRigPixels({ ...box, x }, image, box, image), 'DIFF_DRAFTS_INPUT', 'left crop'));
  say('AS1855_02_DIFF_PIXEL_SPANS_SKIP_GAPS_AND_REFUSE_UNSAFE_COORDINATES',
    shifted.changed_px === 2 && shifted.colour_px === 2 && shifted.alpha_px === 2 &&
      shifted.bounds?.x === -gap && shifted.bounds.w === 2 * gap + 1 && comparisonRefused,
    `changed=${shifted.changed_px}; width=${shifted.bounds?.w}; unsafe coordinates refused=${comparisonRefused}`,
    'Two one-pixel crops at safe integer coordinates have a wide bounding box and only two represented pixels.');

  const root = join(dir, 'draft-boundaries');
  const left = join(root, 'left'), right = join(root, 'right');
  const png = encodePngBytes(image);
  const writeDraft = (path: string, names: string[]): void => {
    mkdirSync(join(path, 'parts'), { recursive: true });
    writeFileSync(join(path, 'parts.json'), JSON.stringify({
      rig_size: [1, 1], scale_rig_per_source: 1, parts: names.map(name => ({ ...record, name })), ghost_px: {},
    }));
    writeFileSync(join(path, 'recomposite_rig.png'), png);
  };
  writeDraft(left, ['constructor']);
  writeDraft(right, ['constructor']);
  writeFileSync(join(right, 'parts', 'constructor.png'), png);
  writeFileSync(join(left, 'art.png'), png);
  const linkedPart = join(left, 'parts', 'constructor.png');
  const command = (out: string) => diffDraftsCommand(['--left', left, '--right', right, '--out', out]);
  symlinkSync('../art.png', linkedPart);
  const linked = command(join(root, 'good.json'));
  rmSync(linkedPart);
  symlinkSync(join(right, 'parts', 'constructor.png'), linkedPart);
  const outsideRead = join(root, 'outside-read.json');
  const escapingPart = refusal(() => command(outsideRead), 'DIFF_DRAFTS_INPUT', '--left part "constructor"', 'inside the draft directory');
  rmSync(linkedPart);
  symlinkSync('../art.png', linkedPart);
  writeDraft(left, ['left:constructor', 'right:constructor']);
  const duplicateOut = join(root, 'duplicate.json');
  const duplicate = refusal(() => command(duplicateOut), 'DIFF_DRAFTS_INPUT', '--left part "right:constructor"', 'unique PNG reference');
  writeDraft(left, ['constructor']);
  const composite = join(left, 'recomposite_rig.png');
  rmSync(composite);
  symlinkSync(join(right, 'recomposite_rig.png'), composite);
  const escapingComposite = refusal(() => command(outsideRead), 'DIFF_DRAFTS_INPUT', '--left recomposite_rig.png', 'inside the draft directory');
  rmSync(composite);
  writeFileSync(composite, png);
  mkdirSync(join(left, 'nested'));
  symlinkSync(join(left, 'nested'), join(root, 'alias'));
  const escapingOut = refusal(() => command(`${root}/alias/../inside.json`), 'DIFF_DRAFTS_OUT', '--out', 'inside --left');
  say('AS1855_03_DIFF_DRAFTS_BINDS_UNIQUE_INPUT_PATHS_AND_OUTPUT_LOCATION',
    linked.summary.same === 1 && escapingPart && escapingComposite && duplicate && escapingOut &&
      ![outsideRead, duplicateOut, join(left, 'inside.json'), join(root, 'inside.json')].some(path => existsSync(path)),
    `same=${linked.summary.same}; part=${escapingPart}; composite=${escapingComposite}; duplicate=${duplicate}; output=${escapingOut}`,
    'An in-draft link supplies its bytes. Escaping reads, aliasing part references and a physical output inside either draft are refused.');
}

function runPaintingEdgeBoundaryControls(say: FixtureCaseReporter): void {
  const source = newRaster(1, 1);
  const part = newRaster(1, 1);
  const owner = {
    supplier: 'fixture', names: ['part'], receiverNames: ['part'], pixels: new Int32Array([0]),
    roots: new Int32Array([0]), receivers: new Int32Array([0]), reasons: ['unique'], faults: [],
  };
  let writes = 0;
  const options: PaintingEdgeOptions = { painted: new Uint8Array([1]), editable: [true], written: () => { writes++; } };
  const refusal = (bad: PaintingEdgeOptions, field: string): boolean => {
    try { paintingEdges([part], source, bad); }
    catch (err) { return err instanceof RasterError && err.message.startsWith(`paintingEdges: ${field}`); }
    return false;
  };
  const valid = paintingEdges([part], source, { ...options, owner });
  const badOwners: Array<[string, PaintingEdgeOptions['owner']]> = [
    ['owner.reasons[0]', { ...owner, reasons: new Array<string>(1) }],
    ['owner.pixels', { ...owner, pixels: undefined } as unknown as typeof owner],
    ['owner.names[1]', { ...owner, names: ['part', 'part'] }],
    ['owner.receivers[0]', { ...owner, receivers: new Int32Array([2147483647]) }],
  ];
  const missed = badOwners.filter(([field, bad]) => !refusal({ ...options, owner: bad }, field));
  say('ED1855_01_EDGE_ALLOCATIONS_REQUIRE_DENSE_BOUNDED_OWNER_TABLES',
    valid.allocation?.supplier === 'fixture' && missed.length === 0 && writes === 0,
    `supplier=${valid.allocation?.supplier}; missed=${missed.map(([field]) => field).join(',')}`,
    'Sparse reasons, a missing table, duplicate names and an out-of-range receiver are refused before writing.');

  const mask = newMask(1, 1);
  const known = paintingEdges([part], source, { ...options, keep: [mask], figure: mask });
  const inherited = Object.assign(Object.create({ figure: mask }), options);
  const inheritedSlot = Object.setPrototypeOf(new Array(1), [mask]);
  say('ED1855_02_EDGE_MASKS_BELONG_TO_THE_INPUT_STACK',
    known.changed.length === 1 && refusal(inherited, 'figure') &&
      refusal({ ...options, keep: inheritedSlot }, 'keep[0]') && refusal({ ...options, keep: [null, mask] }, 'keep'),
    `valid changed-mask count=${known.changed.length}`,
    'An own placed mask is accepted. Inherited fields, inherited slots and masks beyond the stack are refused.');

  const countRefusal = (reason: string): boolean => {
    const sample = paintingGuardFixture('bridge');
    sample.owner.receivers.fill(-1);
    sample.owner.reasons.fill(reason);
    let refused = 0;
    const result = paintingEdges(sample.parts, sample.source, {
      owner: sample.owner, painted: new Uint8Array(sample.owner.pixels.length).fill(1), editable: [true, true],
      allocationEvent: event => { if (event.status === 'refused' && event.reason === reason) refused++; },
    });
    return refused > 0 && Object.hasOwn(result.allocation!.refused, reason) && result.allocation!.refused[reason] === refused;
  };
  const reasons = ['no-supported-receiver', 'constructor', '__proto__'];
  const counts = reasons.filter(countRefusal);
  say('ED1855_03_EDGE_REFUSAL_REASONS_COUNT_AS_OWN_NUMBERS', counts.length === reasons.length,
    `counted ${counts.join(', ')}`, 'Refused allocation events keep exact counts even when a reason spells a prototype property.');

  const painting = newRaster(2, 1), front = newRaster(2, 1), empty = newRaster(2, 1);
  painting.data.set([200, 0, 0, 255, 0, 0, 200, 255]);
  front.data.set([200, 0, 0, 255]);
  const painted = new Uint8Array(2);
  const small = paintingEdges([{ ...front, data: front.data.slice() }], painting, { painted, editable: [true] });
  const stack = [...new Array<Raster>(32768).fill(empty), front];
  const wide = paintingEdges(stack, painting, { painted, editable: stack.map(() => true) });
  say('ED1855_04_EDGE_ESTIMATOR_PRESERVES_FRONT_INDEX_PAST_INT16',
    small.resolved > 0 && small.resolved === wide.resolved && JSON.stringify(small.skipped) === JSON.stringify(wide.skipped),
    `resolved small/wide=${small.resolved}/${wide.resolved}`,
    'Transparent back layers leave readings unchanged when the front index passes the signed 16-bit range.');
}

function runCropUnionControl(say: FixtureCaseReporter): void {
  const full = newRaster(4, 4), head = newRaster(4, 4);
  for (let p = 0; p < 16; p++) full.data[p * 4 + 3] = 128;
  full.data[7] = 127;
  head.data[15 * 4 + 3] = 129;
  const lines = cropClippedLines([['hair', 'head', 'back hair']], [], run => run === 'head' ? head : full, {
    W: 4, H: 4, S: 1, fullPad: 0, fullPadTop: 0, fullK: 1, headK: 1, headBottom: 2, headBox: [1.5, 1.5, 2.5, 2.5],
  });
  const expected = '  ASSEMBLE_CROP_CLIPPED: part "hair" (full:back hair) has 13 uncovered px at alpha >= 128 outside the head crop; edges left 4, right 7, top 3, bottom 7; legacy extend_below_crop selects 0/13 (bottom seeded components only; side/top require explicit edges)';
  say('AS1876A_CROP_CORNERS_COUNT_ON_BOTH_EDGES_AND_ONCE_IN_THE_UNION',
    lines.length === 1 && lines[0] === expected, lines.join('\n'),
    'A half-open crop on pixel centres excludes one interior pixel, one covered corner, and one below-threshold top pixel.');
}

function runDirectAssemblyBoundaryControls(
  input: AssembleInput,
  positive: AssembleResult,
  say: FixtureCaseReporter,
  refusals: AssembleSuiteDependencies['refusals'],
): void {
  const [first, ...rest] = input.plan;
  const incompleteRow = Object.assign(new Array<unknown>(3), { 0: first[0], 2: first[2] });
  const inheritedRun = Object.setPrototypeOf(incompleteRow.slice(), Object.assign(Object.create(Array.prototype), { 1: first[1] }));
  const sparsePlan = Object.assign(new Array<AssembleInput['plan'][number]>(input.plan.length),
    Object.fromEntries(rest.map((row, i) => [i + 1, row])));
  const shortSource = { ...input.source, data: input.source.data.slice(0, 4) };
  const shortSourceError = refusals(() => assemble({ ...input, source: shortSource }));
  const missingSourceError = refusals(() => assemble({ ...input, source: undefined as unknown as Raster }));
  const priorCanvasError = refusals(() => assemble({ ...input, source: shortSource, resolution: 1 }));
  say('AS1884A_SOURCE_REQUIRES_A_COMPLETE_RGBA_GRID',
    positive.parts.rig_size.join(',') === '64,64' &&
      [shortSourceError, missingSourceError].every(e => e?.problems[0]?.code === 'ASSEMBLE_RIG_SIZE' && e.problems[0].object === 'assemble.source') &&
      priorCanvasError?.problems[0]?.code === 'ASSEMBLE_RUN_CANVAS',
    JSON.stringify([shortSourceError?.problems, missingSourceError?.problems, priorCanvasError?.problems.map(p => p.code)]),
    'A complete decoded painting yields the hand-counted rig. Short and missing buffers refuse while a run-canvas mismatch keeps precedence.');

  const planPlants: [unknown, string, string][] = [
    [sparsePlan, 'CONFIG_FIELD_TYPE', 'assemble.plan[0]'],
    [[incompleteRow, ...rest], 'CONFIG_FIELD_TYPE', 'assemble.plan[0]'],
    [[inheritedRun, ...rest], 'CONFIG_FIELD_TYPE', 'assemble.plan[0]'],
    [[[first[0], 'constructor', first[2]], ...rest], 'CONFIG_FIELD_TYPE', 'assemble.plan[0] run'],
    [[['../outside', first[1], first[2]], ...rest], 'CONFIG_PART_NAME', 'assemble.plan[0]'],
    [[['bad\0part', first[1], first[2]], ...rest], 'CONFIG_PART_NAME', 'assemble.plan[0]'],
    [[['bad\ud800part', first[1], first[2]], ...rest], 'CONFIG_PART_NAME', 'assemble.plan[0]'],
  ];
  const planResults = planPlants.map(([plan, code, object]) => {
    const problem = refusals(() => assemble({ ...input, plan: plan as AssembleInput['plan'] }))?.problems[0];
    return { problem, match: problem?.code === code && problem.object === object };
  });
  say('AS1884B_PLAN_REQUIRES_OWN_ROWS_AND_SAFE_NAMES',
    positive.parts.parts.map(p => p.name).join(',') === input.plan.map(([name]) => name).join(',') &&
      planResults.every(r => r.match),
    JSON.stringify(planResults.map(r => r.problem)),
    'An own plan row emits its named part. Sparse and inherited entries, an invalid run key and a path-shaped part name are refused.');

  const scoped = assemble({ ...input, yieldRefused: ['face'] });
  const yieldPlants: [unknown, string, string][] = [
    ['face', 'CONFIG_FIELD_TYPE', 'assemble.yieldRefused'],
    [null, 'CONFIG_FIELD_TYPE', 'assemble.yieldRefused'],
    [NaN, 'CONFIG_FIELD_TYPE', 'assemble.yieldRefused'],
    [{}, 'CONFIG_FIELD_TYPE', 'assemble.yieldRefused'],
    [[], 'CONFIG_FIELD_TYPE', 'assemble.yieldRefused'],
    [new Array<string>(1), 'CONFIG_FIELD_TYPE', 'assemble.yieldRefused[0]'],
    [Object.setPrototypeOf(new Array<string>(1), Object.assign(Object.create(Array.prototype), { 0: 'face' })),
      'CONFIG_FIELD_TYPE', 'assemble.yieldRefused[0]'],
    [['face', 'face'], 'CONFIG_PART_UNIQUE', 'assemble.yieldRefused[1]'],
  ];
  const yieldResults = yieldPlants.map(([value, code, object]) => {
    const problem = refusals(() => assemble({ ...input, yieldRefused: value as AssembleInput['yieldRefused'] }))?.problems[0];
    return { problem, match: problem?.code === code && problem.object === object };
  });
  say('AS1884C_SCOPED_YIELD_REQUIRES_DECLARED_UNIQUE_NAMES',
    scoped.yieldReadings?.length === 1 && scoped.yieldReadings[0].part === 'face' &&
      positive.yieldReadings === undefined && yieldResults.every(r => r.match),
    JSON.stringify(yieldResults.map(r => r.problem)),
    'A declared part receives one yield reading. Malformed or repeated selections cannot masquerade as a disabled or narrower scope.');

  const image = newRaster(input.source.width, input.source.height);
  for (let y = 50; y < 54; y++) for (let x = 50; x < 54; x++) image.data[(y * image.width + x) * 4 + 3] = 255;
  const declaration = { image: 'synthetic.png', sha256: '0'.repeat(64), under: ['topwear'], rgb_within: 0, part: 'painted-detail', grow: 1, guard: 2 };
  const occluder = { declaration, image };
  const validOccluder = assemble({ ...input, occluders: [occluder] });
  const at = 'assemble.occluders[0]';
  const occluderPlants: [AssembleInput['occluders'], string, string][] = [
    [[{ ...occluder, image: { ...image, data: image.data.slice(0, 8) } }], 'ASSEMBLE_OCCLUDER_GRID', `${at}.image`],
    [[{ ...occluder, image: newRaster(64, 64) }], 'ASSEMBLE_OCCLUDER_GRID', `${at}.image`],
    [new Array<NonNullable<AssembleInput['occluders']>[number]>(1), 'CONFIG_FIELD_TYPE', at],
    [[{ ...occluder, declaration: { ...declaration, grow: Infinity } }], 'CONFIG_FIELD_TYPE', `${at}.declaration.grow`],
    [[{ ...occluder, declaration: { ...declaration, guard: NaN } }], 'CONFIG_FIELD_TYPE', `${at}.declaration.guard`],
  ];
  const occluderResults = occluderPlants.map(([occluders, code, object]) => {
    const problem = refusals(() => assemble({ ...input, occluders }))?.problems[0];
    return { problem, match: problem?.code === code && problem.object === object };
  });
  say('AS1884D_OCCLUDER_REQUIRES_A_COMPLETE_SOURCE_GRID_AND_FINITE_RADII',
    validOccluder.parts.parts.find(p => p.name === 'painted-detail')?.opaque_px === 16 &&
      validOccluder.parts.occluder_grow?.[0]?.covered_px_before === 4 && validOccluder.parts.occluder_grow[0].covered_px_after === 16 &&
      validOccluder.parts.occluder_guard?.[0]?.guarded_px_after === 36 && occluderResults.every(r => r.match),
    JSON.stringify(occluderResults.map(r => r.problem)),
    'A 2x2 rig-pixel occluder grows to 4x4 with a 6x6 guard. Missing cells and non-finite radii cannot stand in for the authored mask.');
}

export function runAssembleSuite(dependencies: AssembleSuiteDependencies): number {
  const { fixtureInput, temp } = dependencies;
  // Keep static case discovery in its original order.
  function runWrapperPngStampChecks(dir: string, say: FixtureCaseReporter): void {
    runWrapperPngStampCases(dir, say, dependencies);
  }

  section('assemble: the stage, on generated runs');
  const { say, bad } = counter();
  runAssemblyInputControls(say, dependencies);
  const dir = temp('assemble');
  try {
    runDensityBoxControls(dir, say);
    runAssemblyProjectionControls(say);
    {
      const painting = newRaster(6, 1);
      painting.data.set([
        141, 60, 90, 0, 60, 141, 60, 255, 90, 90, 141, 255,
        110, 110, 110, 255, 59, 59, 59, 255, 140, 140, 140, 255,
      ]);
      const painted = paintedFigure(painting).join(',');
      say('AS1868_PAINTED_FIGURE_CHANNELS_AND_LIMIT', painted === '1,1,1,0,1,0', painted,
        'The even border medians are 100 in each channel. A difference of 41 in any RGB channel marks art, 40 is ground, and alpha is ignored.');
    }
    {
      const layers = [
        [249, 250, 250, 255, 255, 0],
        [249, 249, 250, 250, 255, 255],
        [249, 250, 249, 250, 255, 250],
        [249, 249, 249, 249, 255, 249],
      ].map(alpha => {
        const layer = newRaster(alpha.length, 1);
        alpha.forEach((value, p) => { layer.data[p * 4 + 3] = value; });
        return layer;
      });
      const depth = pixelOwners(layers, null).join(',');
      const planned = pixelOwners(layers, [5, 5, 2, -1]).join(',');
      say('AS1868_PIXEL_OWNERS_DEPTH_RANK_AND_TIES', depth === '-1,2,1,2,3,2' && planned === '-1,0,0,0,3,1',
        `depth=${depth}; planned=${planned}`,
        'At alpha 250 and above, the top unplanned layer keeps ownership. Covered planned layers compete by rank, with the earlier layer winning ties.');
    }
    runWrapperPngStampChecks(join(dir, 'wrapper-png-stamp'), say);
    runAssemblyConfigControls(join(dir, 'assembly-config'), say, dependencies);
    runRegionToleranceBindingChecks(join(dir, 'region-tolerance'), (name, ok, detail) => say(name, ok, detail, 'issue #1393: generated region take; a changed tolerance and a stamp without the new field'));
    runRequirementsNamedChecks(join(dir, 'requirements-named'), (name, ok, detail) => say(name, ok, detail, 'issue #1418: generated region take and busy-visible figure mask; the flag must name the file config.requirements declares'));
    runHiddenExtentChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1047: production assembly refuses declared enclosed source holes'));
    runOccluderConfigChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1230: config.assemble.occluders at every config door, each plant refused by its code'));
    runOccluderCopyChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1230: copied occluder colour is named with its count, silent without it, and moves no byte'));
    runDiffComponentChecks((name, ok, detail) => say(name, ok, detail, 'issue #1005: hand-counted whole-error components and planted report mutations'));
    runDiffDraftChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1369: hand-counted draft-to-draft assemble diff controls and planted refusals'));
    runDiffDraftBoundaryControls(dir, say);
    runPaintingEdgeBoundaryControls(say);
    runPaintingExtensionChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #848: public generated controls; explicit ownership, bounds and exact painting samples'));
    {
      const r = newRaster(1, 1);
      const options = { painted: new Uint8Array(1), editable: [true] };
      const empty = paintingEdges([], newRaster(0, 1), { painted: new Uint8Array(), editable: [] });
      const cases: Array<[string, () => unknown]> = [
        ['source size', () => paintingEdges([], { ...r, width: NaN }, { painted: new Uint8Array(), editable: [] })],
        ['source.data', () => paintingEdges([r], { ...r, data: new Uint8ClampedArray(3) }, options)],
        ['part 0', () => paintingEdges(new Array<Raster>(1), r, options)],
        ['editable[0]', () => paintingEdges([r], r, { ...options, editable: new Array<boolean>(1) })],
        ['own painted', () => paintingEdges([r], r, Object.create(options))],
        ['own painted', () => paintingEdges([r], r, { editable: [true] } as typeof options)],
        ['keep[0]', () => paintingEdges([r], r, { ...options, keep: [{ ...newMask(1, 1), height: Infinity }] })],
      ];
      const missed = cases.filter(([field, run]) => {
        try { run(); return true; }
        catch (err) { return !(err instanceof RasterError && err.message.startsWith('paintingEdges:') && err.message.includes(field)); }
      });
      say('ED1813_EDGE_INPUTS_ARE_OWN_AND_CANVAS_SIZED',
        paintingEdges([r], r, options).changed.length === 1 && empty.changed.length === 0 && missed.length === 0,
        `missed fields: ${missed.map(([field]) => field).join(', ')}`, 'Reject malformed inputs before the first allocation or write.');
    }
    runPaintingEdgeChecks((name, ok, detail) => say(name, ok, detail, 'issue #953: under visible, a part edge takes the painting\'s line and coverage; every skip reason planted next to a positive strip'));
    runGroundUnitChecks((name, ok, detail) => say(name, ok, detail, 'issue #996: the ring share and its cut-off, and the busy-ground rules on a strip next to the plain mutant that takes the ground'));
    runCropEdgeChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1075: generated two-run crop, exact integer samples, independent outside counts'));
    runCropUnionControl(say);
    runPartVisibilityChecks(join(dir, 'part-visibility'), say);
    runSourceOverlapChecks(join(dir, 'source-overlaps'), say);
    // #1877: collect both channels' layer names only from inverted pixels.
    {
      const tracker = new PartVisibility();
      const back = newRaster(4, 1), front = newRaster(4, 1), color = newRaster(4, 1);
      for (const image of [back, front, color]) image.data.fill(255);
      const { visible, occluded } = VISIBILITY_STATE;
      tracker.layer(back, 'z-rear', Uint8Array.of(visible, visible, occluded, visible));
      tracker.layer(front, 'b-front', Uint8Array.of(occluded, occluded, visible, occluded));
      tracker.layer(color, 'a-color', Uint8Array.of(visible, visible, occluded, visible));
      tracker.copy(back, 1, color, 1, 'rgb');
      front.data[15] = 8;
      const parts = [{ name: 'rear', x: -2, y: 1, image: back }, { name: 'front', x: -2, y: 1, image: front }];
      const inverted = tracker.overlaps(parts)[0]?.[0];
      say('AS1877_01_INVERTED_PIXELS_REPORT_SORTED_UNIQUE_CONTRIBUTOR_LAYERS',
        inverted?.front === 'front' && inverted.overlap_px === 3 && inverted.inverted_px === 2 &&
          inverted.agreeing_px === 1 && inverted.source_layers.join(',') === 'a-color,b-front,z-rear',
        JSON.stringify(inverted), 'Two inverted pixels repeat the front and rear layers. One also contributes colour from another layer.');
      front.data[3] = front.data[7] = 8;
      const agreeing = tracker.overlaps(parts)[0]?.[0];
      say('AS1877_02_AGREEING_AND_ALPHA_CUTOFF_PIXELS_DO_NOT_REPORT_LAYERS',
        agreeing?.overlap_px === 1 && agreeing.inverted_px === 0 && agreeing.agreeing_px === 1 && agreeing.source_layers.length === 0,
        JSON.stringify(agreeing), 'Lowering the inverted pixels to the opacity threshold leaves the agreeing pixel and an empty layer list.');
    }
    runPartsCheckChecks(join(dir, 'parts-check'), (name, ok, detail) => say(name, ok, detail, 'issue #1161: generated input-integrity reports, explicit quality holes and deterministic bindings'));
    runSourceCoverRankControls(join(dir, 'source-cover-ranks'), say);
    runGarmentProjectionReuseControls(say);
    runSourceCoverChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1158: direct projection-input cover, planted memberships, empty output and alternate inheritance'));
    writeAssembleFixture(dir);
    const base = fixtureInput(dir);
    const result = assemble({ ...base, seamRule: 'near-white' });
    const got = serializeParts(result.parts);
    const want = serializeParts(EXPECTED_PARTS);
    say(
      'AS01_FIXTURE_PARTS_JSON_IS_THE_HAND_DERIVED_ONE',
      got === want,
      got === want ? `${result.parts.parts.length} parts, every field of every record and all ${Object.keys(EXPECTED_PARTS.ghost_px).length} ghost counts equal` : `got ${got}`,
      'fixtures/assemble_fixture.ts derives every count in its doc comment: exact resamples, a flat painting, rectangles whose erosions and rims are counted by hand',
    );
    runDirectAssemblyBoundaryControls({ ...base, seamRule: 'near-white' }, result, say, dependencies.refusals);

    runAssemblyProvenanceControls(dir, say, base, result, got, dependencies);
    runAssemblyPixelControls(say, result, dependencies);
    runFringeControls(say, dependencies);
    runPolygonCutControls(say, dependencies);
    runAssemblyPlanGeometryControls(dir, say, base, result, dependencies);
    const { args, r1 } = runAssemblyCliStampControls(dir, say, result, dependencies);
    runAssemblyPlanNoteControls(dir, say, base, result, r1, dependencies);
    const drift = runAssemblyDriftDiagnostics(dir, say, result, r1, dependencies);
    runProjectionYieldControls(dir, say, dependencies);
    runAssemblyDriftLineControls(dir, say, drift, dependencies);

    runLimbCases(say, dependencies);

    runAssemblySceneControls(dir, say, dependencies);
    runAssemblyCliPlanControls(dir, say, args, dependencies);
    runAssemblyAuthoringControls(dir, say, dependencies);
    runHemPatchControls(say, dependencies);
    authorLayerControls(say, dependencies);
    artistControls(say, dependencies);
    runPinholeChecks(join(dir, 'pinholes'), (name, ok, detail) => say(name, ok, detail, 'issue #944: the pinhole bar on hand-computable stacks — an enclosed opening whose every pixel is painted, refused by name only when a requirements file declares it, SKIP otherwise'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}
