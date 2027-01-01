import { paintingEdges } from '../../src/paintingedges.ts';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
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
import { assemble, headGarmentOverlaps } from '../../src/assemble.ts';
import { checkPartsStage } from '../../src/partscheck.ts';
import { serializeParts, writeParts } from '../../src/parts.ts';
import { sourceCoverReport, type SourceCoverLayer, type SourceCoverSet } from '../../src/sourcecover.ts';
import { newMask, newRaster, writePng, type Raster, RasterError } from '../../src/raster/index.ts';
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
    runWrapperPngStampChecks(join(dir, 'wrapper-png-stamp'), say);
    runAssemblyConfigControls(join(dir, 'assembly-config'), say, dependencies);
    runRegionToleranceBindingChecks(join(dir, 'region-tolerance'), (name, ok, detail) => say(name, ok, detail, 'issue #1393: generated region take; a changed tolerance and a stamp without the new field'));
    runRequirementsNamedChecks(join(dir, 'requirements-named'), (name, ok, detail) => say(name, ok, detail, 'issue #1418: generated region take and busy-visible figure mask; the flag must name the file config.requirements declares'));
    runHiddenExtentChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1047: production assembly refuses declared enclosed source holes'));
    runOccluderConfigChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1230: config.assemble.occluders at every config door, each plant refused by its code'));
    runOccluderCopyChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1230: copied occluder colour is named with its count, silent without it, and moves no byte'));
    runDiffComponentChecks((name, ok, detail) => say(name, ok, detail, 'issue #1005: hand-counted whole-error components and planted report mutations'));
    runDiffDraftChecks(dir, (name, ok, detail) => say(name, ok, detail, 'issue #1369: hand-counted draft-to-draft assemble diff controls and planted refusals'));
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
    runPartVisibilityChecks(join(dir, 'part-visibility'), say);
    runSourceOverlapChecks(join(dir, 'source-overlaps'), say);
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
