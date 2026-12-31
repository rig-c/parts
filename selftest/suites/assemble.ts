import { paintingEdges } from '../../src/paintingedges.ts';
import {
  copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  assemblyConfigChanges, assemblyConfigReading, assemblyProjectionProblems, projectAssemblyConfig,
} from '../../src/assembly-reading.ts';
import { PartsError } from '../../src/errors.ts';
import { breathHeat, heatField, readSine } from '../../src/instruments.ts';
import { bonePlaces, limbPolyline } from '../../src/limbs.ts';
import { writePng } from '../../src/raster/png.ts';
import { runPartsCheckChecks } from '../../fixtures/parts_check_checks.ts';
import { runSourceCoverChecks } from '../../fixtures/source_cover_checks.ts';
import { runHiddenExtentChecks } from '../../fixtures/hidden_extent.ts';
import { partBoxes, figureHeight } from '../../tools/density_survey.ts';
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
import {
  softTrailBounds, cleanedOccluderFixture, softOccluderFixture, softTrailDiff, yieldLimbCoverFixture,
  SOFT_SKIN,
} from '../../fixtures/soft_occluder.ts';
import { runYieldContourChecks } from '../../tools/check_yield_contour.ts';
import { yieldRimFixture, rimCount, rimPixel } from '../../fixtures/yield_rim.ts';
import {
  AUTOMATIC_WRITERS as AW817, EXCLUDED_PIXEL, NOT_OVERRIDDEN_PIXEL, STAGE_MAP_FILE, type PartStageMap,
  type StageMap, compactValueBaseline, pixelProvenance, provenanceAddsUp, provenanceLines,
} from '../../src/provenance.ts';
import { RUN_STAMP_FILE, RUN_STAMP_SPEC, type RunStamp } from '../../src/runstamp.ts';
import {
  assembleConfig, paint, C, EXPECTED_PARTS, EXPECTED_HEADWEAR_NOTE, EXPECTED_PROPOSAL,
  EXPECTED_UNPLANNED_NOTES, FULL_LAYERS, FRAMED_FULL, FRAMED_HEAD, FRAMED_PLAN, flatPainting,
  framedPainting, HEAD_BOX, HEM_BAND, HEM_BOX, HEM_BOX_PX, HEM_FULL, HEM_PLAN, hemPainting, HEAD_LAYERS,
  LANDSCAPE_EXPECTED_PARTS, LANDSCAPE_FULL_LAYERS, LANDSCAPE_H, LANDSCAPE_PAD_TOP, landscapePainting, PLAN,
  RESOLUTION, RIG_SCALE, SOURCE_SIDE, STRIP_EXPECTED, STRIP_FULL, STRIP_PLAN, BAND_FULL_LAYERS, BAND_PX,
  DRIFT_BODY, DRIFT_FULL, DRIFT_HEAD, DRIFT_PLAN, DRIFT_SCATTER_FULL, DRIFT_SCATTER_PX, HEADWEAR_BODY,
  NAVY, OVERLAP_EXPECTED, OVERLAP_FULL, OVERLAP_PLAN, OVERLAP_SHARED, TAIL_BODY, TAIL_FULL_LAYERS,
  TAIL_HEAD_LAYERS, TAIL_UNCOVERED_ERROR_PX, writeAssembleFixture, writeRun, Z, type RunLayerSpec,
} from '../../fixtures/assemble_fixture.ts';
import { assembleStage, driftShare, fringeLines, readRigInputs } from '../../src/build.ts';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { writeArtistFixture } from '../../fixtures/artist.ts';
import {
  assemble, cutPatch, type AssembleInput, belowCrop, checkGeometry, cleanGhosts, DEFAULT_PROJECT_RULE, drawOrder,
  driftLine, ERROR_LIMIT as ASSEMBLE_ERROR_LIMIT, FIGURE_MASK_FILE, figureMaskLines, figureSilhouette,
  figuresLine, growRim, holeLines, HOLES_LISTED, layerToRig, placeLayer, MAP_MISMATCHED, MAP_UNCOVERED,
  measureRecomposite, type PlacedPart, PROJECT_RULES, planRanks, projectSource, proposeFields, proposePlan,
  pushBackFringe, runLayers, recomposite, recompositeErrorMap, SEAM_LIMIT, SEAM_RULES, scenePhrase,
  seamCandidates, seamOverride, type SeamRule, sourceInRig, cutBand, pixelsInPolygon, stageFields,
  uncoveredLine, visibilityCounts, softOcclusionLine,
} from '../../src/assemble.ts';
import { holesLine } from '../../src/check.ts';
import {
  ANIMATIONS_FROM_SPEC, CONFIG_REQUIRES, type ConfigDoor, type Cut, type Extend, loadEarlyConfig,
  type Patch, type PlanEntry, parseConfig, parseEarlyConfig, turnMovingPartPair,
} from '../../src/config.ts';
import { exportLayers, type Layer, type LayerSet, readPsdLayers, readWrapperLayers } from '../../src/layers.ts';
import { type PartRecord, readParts, serializeParts, writeParts } from '../../src/parts.ts';
import {
  connectedComponents, crop, encodePngBytes, newMask, newRaster, type Raster, RasterError, readPng,
} from '../../src/raster/index.ts';
import { checkProposal, type Proposal } from '../../src/propose.ts';
import { rigJsonText } from '../../src/rig.ts';
import { readLayerTag } from '../../src/tags.ts';
import type { AssembleSuiteDependencies, FixtureCaseReporter } from '../../selftest.ts';
import { runLimbCases } from './assemble-limbs.ts';
import { runScopedYieldCases } from './assemble-yield.ts';
import { artistControls, authorLayerControls } from './assemble-artist.ts';

/**
 * Where docs/AUTHORING.md §4's table of loaders disagrees with
 * `CONFIG_REQUIRES`: a loader with no row, a row for no loader, or a row whose
 * "requires" cell is not that loader's fields in order. Empty is agreement.
 */
function doorTableFaults(guide: string): string[] {
  const lines = guide.split('\n');
  const head = lines.findIndex((l) => /^\| loader \| steps \| requires \|/.test(l));
  if (head < 0) return ['docs/AUTHORING.md has no "| loader | steps | requires |" table'];
  const rows = new Map<string, string[]>();
  for (const l of lines.slice(head + 2)) {
    if (!l.startsWith('|')) break;
    const cells = l.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
    rows.set(cells[0].replace(/`/g, ''), [...(cells[2] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]));
  }
  const faults: string[] = [];
  for (const [door, fields] of Object.entries(CONFIG_REQUIRES) as Array<[ConfigDoor, readonly string[]]>) {
    const row = rows.get(door);
    if (row === undefined) faults.push(`no row for the ${door} loader`);
    else if (row.join(',') !== fields.join(',')) faults.push(`the ${door} row requires [${row.join(', ')}]; the loader requires [${fields.join(', ')}]`);
  }
  for (const door of rows.keys()) if (!(door in CONFIG_REQUIRES)) faults.push(`a row for "${door}", which is no loader`);
  return faults;
}

export function runAssemblyConfigControls(
  dir: string,
  say: FixtureCaseReporter,
  { codes, readOr, refusals, runCli, withoutAssemblyConfig }: Pick<AssembleSuiteDependencies, 'codes' | 'readOr' | 'refusals' | 'runCli' | 'withoutAssemblyConfig'>,
): void {
  // The flat fixture's short bottomwear produces coincident drafted skirt joints at this scale.
  const initial = assembleConfig({ plan: PLAN.filter(([name]) => name !== 'bottomwear') });
  Object.assign(initial.assemble as object, { edited_parts: { dir: '.', receipts: [] } });
  writeAssembleFixture(dir, initial);
  const config = join(dir, 'config.json');
  const out = join(dir, 'out');
  const partsDir = join(out, 'rig');
  const manifest = join(partsDir, 'parts.json');
  const source = join(dir, 'painting.png');
  const runs = ['--full', join(dir, 'full'), '--head', join(dir, 'head')];
  const assembleArgs = ['assemble', '--source', source, ...runs, '--config', config, '--out', out];
  const rig = (label: string) => runCli(['rig', '--parts', partsDir, '--config', config, '--out', join(dir, label)]);
  const refusalLine = (result: { out: string }) => result.out.split('\n').find(line => /^\s*FAIL  /.test(line))?.trim() ?? 'no CLI refusal';
  const assembled = runCli(assembleArgs);
  const before = assembled.status === 0 ? readParts(manifest) : null;
  const reading = before?.assembly_config;
  const beforeText = readOr(manifest);
  const fields = reading?.fields.map(row => row.name) ?? [];
  say('AS1385_ASSEMBLE_WRITES_A_ROUND_TRIPPING_CONFIG_READING',
    assembled.status === 0 && before !== null && reading !== undefined && serializeParts(before) === beforeText &&
      ['assemble.plan', 'assemble.rig_scale', 'seethrough.head_box'].every(name => fields.includes(name)) &&
      !fields.includes('assemble') && !fields.includes('assemble.edited_parts') && !fields.includes('turn'),
    `assemble exit ${assembled.status}; ${fields.join(', ') || refusalLine(assembled)}`,
    'the normal assemble command writes a readable digest and field digests and omits the empty edit ledger');
  if (reading === undefined || before === null) return;

  const proposed = runCli(['propose', '--parts', partsDir, '--source', source, ...runs, '--no-bust', 'synthetic blocks',
    '--write-config', config, '--out', join(dir, 'proposal')]);
  const staleDetail = 'assembly config changed at config.turn; re-run assemble from the current config';
  const notes = proposed.out.split('\n').filter(line => line.startsWith('note: assembly config changed'));
  say('AS1385_PROPOSE_NAMES_THE_STALE_TURN_WITHOUT_REWRITING_PARTS',
    proposed.status === 0 && notes.join('\n') === `note: ${staleDetail}` && readOr(manifest) === beforeText,
    `propose exit ${proposed.status}; ${notes.join(' | ') || refusalLine(proposed)}`,
    'the draft adds turn relationships to a config after the parts have already been written');

  const proposedText = readOr(config);
  const staleRig = rig('stale-rig');
  const from = join(partsDir, 'parts', 'face.png');
  const editedPath = join(dir, 'edited-face.png');
  const editedPart = (): ReturnType<typeof runCli> => {
    const edited = readPng(from);
    edited.data[0] ^= 1;
    writePng(editedPath, edited);
    return runCli(['edited-part', '--config', config, '--part', 'face', '--file', editedPath, '--from', from,
      '--editor', 'synthetic control', '--parts', manifest]);
  };
  const staleEdit = editedPart();
  const namesStaleTurn = (result: ReturnType<typeof runCli>): boolean =>
    result.status === 1 && refusalLine(result).startsWith(`FAIL  ASSEMBLY_CONFIG_STALE: ${config} — ${staleDetail}`);
  say('AS1385_RIG_AND_EDITED_PART_REFUSE_THE_STALE_MANIFEST',
    namesStaleTurn(staleRig) && namesStaleTurn(staleEdit) && !existsSync(join(dir, 'stale-rig', 'rig.json')) &&
      readOr(config) === proposedText && readOr(manifest) === beforeText,
    `rig exit ${staleRig.status}, ${refusalLine(staleRig)}; edited-part exit ${staleEdit.status}, ${refusalLine(staleEdit)}`,
    'either door refuses the existing manifest before emitting a rig or appending a receipt');

  const legacy = join(dir, 'legacy');
  mkdirSync(legacy);
  cpSync(join(partsDir, 'parts'), join(legacy, 'parts'), { recursive: true });
  copyFileSync(join(partsDir, 'painting_in_rig.png'), join(legacy, 'painting_in_rig.png'));
  writeFileSync(join(legacy, 'parts.json'), withoutAssemblyConfig(beforeText));
  const legacyError = refusals(() => readRigInputs(config, legacy));
  const malformed = [
    { ...reading, sha256: 'malformed' },
    { ...reading, sha256: (reading.sha256.startsWith('0') ? '1' : '0') + reading.sha256.slice(1) },
    { ...reading, fields: reading.fields.map((row, i) => i === 0 ? { ...row, sha256: 'malformed' } : row) },
  ].map((assembly_config, i) => {
    const planted = join(dir, `malformed-${i}.json`);
    writeFileSync(planted, JSON.stringify({ ...before, assembly_config }));
    return refusals(() => readParts(planted));
  });
  say('AS1385_LEGACY_MANIFEST_LOADS_AND_INVALID_DIGESTS_ARE_NAMED',
    legacyError === null && readParts(join(legacy, 'parts.json')).assembly_config === undefined &&
      malformed.every(error => error?.problems.length === 1 && error.problems[0].code === 'PARTS_FIELD_TYPE' &&
        error.problems[0].object.endsWith(' field "assembly_config"')),
    `legacy rig inputs: ${codes(legacyError)}; malformed aggregate, mismatched aggregate and malformed field: ${malformed.map(codes).join(' | ')}`,
    'the field may be absent on older manifests; a present digest must be well formed and agree with its field digests');

  const refreshed = runCli(assembleArgs);
  const after = refreshed.status === 0 ? readParts(manifest) : null;
  const greenRig = rig('fresh-rig');
  const refreshNote = 'note: reassembled parts after changes to config.turn';
  say('AS1385_REASSEMBLE_NAMES_CHANGED_KEYS_AND_RIG_ACCEPTS_THE_REFRESHED_PARTS',
    refreshed.status === 0 && refreshed.out.split('\n').includes(refreshNote) && after?.assembly_config !== undefined &&
      after.assembly_config.sha256 !== reading.sha256 && greenRig.status === 0 && existsSync(join(dir, 'fresh-rig', 'rig.json')),
    `assemble exit ${refreshed.status}, ${refreshed.out.includes(refreshNote) ? refreshNote : refusalLine(refreshed)}; rig exit ${greenRig.status}${greenRig.status === 0 ? '' : `, ${refusalLine(greenRig)}`}`,
    'reusing the assembly output replaces its old digest and makes the actual rig command accept the new parts');
  if (after?.assembly_config === undefined) return;

  const cfg = JSON.parse(proposedText) as { motion: Record<string, unknown> };
  writeFileSync(join(dir, 'extra-motion.json'), JSON.stringify({ spec: ANIMATIONS_FROM_SPEC, animations: { settle: { duration: 1, tracks: [] } } }));
  const physics = (bone: string, strength: number) => ({
    type: 'physics', name: `${bone}_physics`, bone, rotate: 1, inertia: 0.5, strength, damping: 0.85, mass: 1, mix: 1,
  });
  const variant = (label: string, fields: Record<string, unknown>): string => {
    const at = join(dir, `${label}.json`);
    writeFileSync(at, JSON.stringify({ ...cfg, ...fields }));
    return at;
  };
  const animation = variant('animation', { motion: { ...cfg.motion, animations_from: 'extra-motion.json' } });
  const hair = variant('hair', { constraints: [physics('hairback_r0', 60)] });
  const tunedHair = variant('tuned-hair', { constraints: [physics('hairback_r0', 40)] });
  const robe = variant('robe', { constraints: [physics('hairback_r0', 40), physics('robe_r0', 60)] });
  const unchanged = [animation, hair, tunedHair].map(at => ({
    name: basename(at), same: assemblyConfigReading(at, after).sha256 === after.assembly_config?.sha256,
    error: refusals(() => readRigInputs(at, partsDir)),
  }));
  const physicsError = refusals(() => readRigInputs(robe, partsDir));
  const physicsChanges = assemblyConfigChanges(robe, after);
  const topwearMoves = (at: string) => turnMovingPartPair(loadEarlyConfig(at, 'assemble'))?.('topwear', 'face');
  say('AS1385_TURNED_RIG_INPUTS_STAY_FRESH_UNLESS_PHYSICS_ADDS_A_MOVING_PAIR',
    unchanged.every(q => q.same && q.error === null) && topwearMoves(tunedHair) === false && topwearMoves(robe) === true &&
      physicsChanges.join(',') === 'constraints.physics' && physicsError?.problems.length === 1 &&
      physicsError.problems[0].code === 'ASSEMBLY_CONFIG_STALE' && physicsError.problems[0].detail.includes('config.constraints.physics'),
    `${unchanged.map(q => `${q.name}: digest ${q.same ? 'same' : 'changed'}, rig inputs ${codes(q.error)}`).join('; ')}; added robe physics: ${physicsChanges.join(', ')}, ${codes(physicsError)}`,
    'hair already moves relative to the other parts; robe physics makes equal-depth topwear and face move relative to each other');

  const freshEdit = editedPart();
  const receipts = loadEarlyConfig(config, 'assemble').assemble.edited_parts?.receipts ?? [];
  const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
  say('AS1385_EDITED_PART_WITH_FRESH_PARTS_PATH_RECORDS_THE_RECEIPT',
    freshEdit.status === 0 && freshEdit.out.includes('edited-part: part "face"') && receipts.length === 1 &&
      receipts[0].part === 'face' && receipts[0].sha256 === sha(editedPath) && receipts[0].from_sha256 === sha(from) &&
      receipts[0].sha256 !== receipts[0].from_sha256 && readOr(manifest) === serializeParts(after) &&
      assemblyConfigChanges(config, after).join(',') === 'assemble.edited_parts',
    `edited-part exit ${freshEdit.status}; ${receipts.length} receipt(s)${freshEdit.status === 0 ? '' : `, ${refusalLine(freshEdit)}`}`,
    'an explicit current parts.json allows the edit receipt to be written against the refreshed part PNG');
}

function runAssemblyProjectionControls(say: FixtureCaseReporter): void {
  const config = {
    assemble: { rig_scale: 1, plan: PLAN, stage_map: true },
    seethrough: { resolution: RESOLUTION, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX },
    constraints: [
      { type: 'physics' as const, name: 'sleeve_sway', bone: 'upper', strength: 50 },
      { type: 'ik' as const, name: 'sleeve_ik', bones: ['upper'], target: 'lower' },
    ],
    motion: {
      duration: 1,
      tracks: [],
      blink: { t: 0.5, eyes: ['eye'], squash: 0.1, still: { lash: { row: 3, bone: 'lash' } } },
    },
    limbs: {
      sleeve: {
        segments: [
          { part: 'upper', from: 'topwear', bone: 'upper' },
          { part: 'lower', from: 'topwear', bone: 'lower', joint: 'elbow', cut_band: 2 },
        ],
        layout: { after: { part: 'topwear' } },
      },
    },
  };
  const projection = projectAssemblyConfig(config);
  const good = assemblyProjectionProblems(projection.rows);
  const { constraints, motion } = projection.config;
  const limbs = Object.values(stageFields(config).limbs ?? {});
  // @ts-expect-error The assembly limb view excludes the rig-only layout field.
  const layouts = limbs.map(({ layout }) => layout);
  say('AS1390_ASSEMBLY_PROJECTION_BINDS_ITS_SELECTED_FIELDS',
    good.length === 0 && limbs.length === 1 && limbs[0].segments[1].cut_band === 2 &&
      !Object.hasOwn(limbs[0], 'layout') && layouts[0] === undefined &&
      JSON.stringify(constraints) === '[{"type":"physics","bone":"upper"}]' &&
      JSON.stringify(motion) === '{"blink":{"still":{"lash":{"bone":"lash"}}}}',
    `${Object.keys(projection.rows).length} entries; ${good.join(' | ') || 'no binding faults'}`,
    'the projection retains joint cut geometry, physics binding and the blink carrier while dropping the other rig fields');

  const unbound = assemblyProjectionProblems({
    ...projection.rows,
    'assemble.unbound_plant': { value: true },
  });
  say('AS1390_UNBOUND_ASSEMBLY_FIELD_IS_NAMED',
    unbound.length === 1 && unbound[0] === 'config.assemble.unbound_plant is projected without a digest binding or exemption',
    unbound.join(' | '), 'adding a projected input requires a binding or an explicit exemption');

  const stageMap = projection.rows['assemble.stage_map'];
  const hashed = assemblyProjectionProblems({
    ...projection.rows,
    'digest_plant': { value: true, bindings: { 'assemble.stage_map': () => undefined } },
  });
  say('AS1390_EXEMPTION_IS_STALE_WHEN_A_DIGEST_BINDS_THE_FIELD',
    hashed.length === 1 && hashed[0] === 'config.assemble.stage_map has an exemption and a digest binding',
    hashed.join(' | '), 'a declared hash binding makes the exemption stale even when the digest value is absent');

  const unprojected = assemblyProjectionProblems({
    ...projection.rows,
    'assemble.stage_map': { exemption: stageMap.exemption },
  });
  say('AS1390_EXEMPTION_IS_STALE_WHEN_THE_FIELD_IS_UNPROJECTED',
    unprojected.length === 1 && unprojected[0] === 'config.assemble.stage_map has an exemption but is not projected',
    unprojected.join(' | '), 'an exemption requires a corresponding selected value');
}

export function runAssembleSuite(dependencies: AssembleSuiteDependencies): number {
  const {
    ROOT, buildArgs, codes, entries, failLine, failLines, filesUnder, fixtureInput, paintedLayer,
    readPartSet, refusals, runCli, temp, withLayer, withoutAssemblyConfig,
  } = dependencies;
  function readWrapperPngStamp(out: string): RunStamp | null {
    const file = join(out, RUN_STAMP_FILE);
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as RunStamp : null;
  }

  function runWrapperPngStampChecks(dir: string, say: FixtureCaseReporter): void {
    type WrapperPngRow = NonNullable<RunStamp['wrapper_pngs']>[number];
    const { renameSync } = require('node:fs') as typeof import('node:fs');
    const { writeVisibilityRecord } = require('../../src/visibility.ts') as typeof import('../../src/visibility.ts');
    const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
    const full = join(dir, 'full');
    const head = join(dir, 'head');
    const manifest = join(full, 'layers.json');
    const config = join(dir, 'config.json');
    const inactiveConfig = join(dir, 'inactive.json');
    const source = join(dir, 'painting.png');
    const baseConfig = assembleConfig();
    writeAssembleFixture(dir, { ...baseConfig, depth: {
      zScale: 24, full: { layers: { 'front hair': { image: 'full/author-depth.png', near: 'black', zScale: 24 } } },
    } });
    writeFileSync(inactiveConfig, JSON.stringify(baseConfig));
    type LayerRow = { name: string; filename: string; depth_filename?: string; depth_median: number | null; left: number; top: number; right: number; bottom: number };
    const readManifest = (file: string): { width: number; height: number; layers: LayerRow[] } => JSON.parse(readFileSync(file, 'utf8'));
    const fullManifest = readManifest(manifest);
    const topwear = fullManifest.layers.find(l => l.name === 'topwear')!;
    const headwear = fullManifest.layers.find(l => l.name === 'headwear')!;
    const neck = fullManifest.layers.find(l => l.name === 'neck')!;
    topwear.filename = 'Z-topwear.png';
    headwear.filename = 'a-headwear.png';
    headwear.depth_filename = 'raw-headwear-depth.png';
    neck.filename = neck.depth_filename = 'neck-scalar.png';
    fullManifest.layers.push(
      { ...headwear, name: 'headwear:hidden', filename: 'hidden-headwear.png', depth_filename: undefined, depth_median: null },
      { ...neck, name: 'front hair', filename: 'front-hair.png', depth_filename: undefined },
    );
    const editedPng = join(full, topwear.filename);
    const duplicatePng = join(full, neck.filename);
    renameSync(join(full, 'parts', 'topwear.png'), editedPng);
    renameSync(join(full, 'parts', 'headwear.png'), join(full, headwear.filename));
    rmSync(join(full, 'parts', 'neck.png'));
    const scalar = (w: number, h: number, level: number): Uint8Array => encodePngBytes(paint(w, h, [level, level, level], []));
    writeFileSync(duplicatePng, scalar(3, 3, 70));
    copyFileSync(duplicatePng, join(full, 'front-hair.png'));
    copyFileSync(duplicatePng, join(full, 'author-depth.png'));
    copyFileSync(join(full, headwear.filename), join(full, 'hidden-headwear.png'));
    copyFileSync(editedPng, join(full, 'unlisted.png'));
    const depthFallback = 'parts/headwear_depth.png';
    writeFileSync(join(full, depthFallback), scalar(16, 12, 100));
    const manifestText = JSON.stringify(fullManifest, null, 2) + '\n';
    writeFileSync(manifest, manifestText);

    const rows = (role: WrapperPngRow['role'], directory: string, paths: readonly string[]): WrapperPngRow[] =>
      paths.map(path => ({ role, path, sha256: sha(readFileSync(join(directory, path))) }));
    const fullArtPaths = ['Z-topwear.png', 'a-headwear.png', 'front-hair.png', 'hidden-headwear.png', 'neck-scalar.png',
      'parts/back hair.png', 'parts/bottomwear.png', 'parts/footwear.png'];
    const expectedHead = rows('head', head, ['parts/back hair.png', 'parts/face.png']);
    const expectedWithoutDepth = [...rows('full', full, fullArtPaths), ...expectedHead];
    const expected = [...rows('full', full, [...fullArtPaths, depthFallback]), ...expectedHead];
    const run = (out: string, configPath = config, preload?: string, inputs = { source, full: manifest, head }) => {
      const args = ['assemble', '--source', inputs.source, '--full', inputs.full, '--head', inputs.head, '--config', configPath, '--out', out];
      if (preload === undefined) return runCli(args);
      const result = spawnSync('bun', ['--preload', preload, join(ROOT, 'cli.ts'), ...args], { cwd: ROOT, encoding: 'utf8' });
      return { status: result.status ?? 1, out: `${result.stdout ?? ''}${result.stderr ?? ''}` };
    };
    const outputHashes = (out: string) => filesUnder(out).filter(p => p !== RUN_STAMP_FILE).map(p => p.split(sep).join('/')).sort()
      .map(path => ({ path, sha256: sha(readFileSync(join(out, path))) }));
    const runDetail = (result: ReturnType<typeof run>): string =>
      result.status === 0 ? 'exit 0' : `exit ${result.status}: ${result.out.trim().split(/\r?\n/).map(line => line.trim()).join(' | ').slice(0, 600)}`;
    const configBytes = readFileSync(config);
    const headManifest = join(head, 'layers.json');
    const headManifestBytes = readFileSync(headManifest);
    const beforeOut = join(dir, 'before');
    const before = run(beforeOut);
    const beforeStamp = readWrapperPngStamp(beforeOut);
    const beforeOutputs = outputHashes(beforeOut);
    const changedPng = join(dir, 'changed.png');
    const originalPng = readFileSync(editedPng);
    const changedLayer = readPng(editedPng);
    for (let i = 0; i < changedLayer.data.length; i += 4) changedLayer.data.set([8, 36, 212], i);
    writePng(changedPng, changedLayer);
    const newPngSha = sha(readFileSync(changedPng));
    const oldManifestSha = sha(Buffer.from(manifestText));
    copyFileSync(changedPng, editedPng);
    const editedOut = join(dir, 'edited');
    const edited = run(editedOut);
    const editedStamp = readWrapperPngStamp(editedOut);
    const expectedEdited = [{ ...expected[0], sha256: newPngSha }, ...expected.slice(1)];
    const faults: string[] = [];
    if (before.status !== 0 || edited.status !== 0) faults.push(`CLI exits: baseline ${runDetail(before)}, edited ${runDetail(edited)}`);
    if (newPngSha === expected[0].sha256) faults.push(`source PNG digest must change: ${expected[0].sha256} -> ${newPngSha}`);
    for (const [file, oldBytes] of [[config, configBytes], [manifest, Buffer.from(manifestText)], [headManifest, headManifestBytes]] as const) {
      const newBytes = readFileSync(file);
      if (!oldBytes.equals(newBytes)) faults.push(`unchanged input bytes ${relative(dir, file)}: ${sha(oldBytes)} -> ${sha(newBytes)}`);
    }
    for (const [label, wanted, baseline, revised] of [
      ['config', sha(configBytes), beforeStamp?.config, editedStamp?.config],
      ['full manifest', oldManifestSha, beforeStamp?.inputs?.find(row => row.role === 'full'), editedStamp?.inputs?.find(row => row.role === 'full')],
      ['head manifest', sha(headManifestBytes), beforeStamp?.inputs?.find(row => row.role === 'head'), editedStamp?.inputs?.find(row => row.role === 'head')],
    ] as const) {
      if (baseline?.sha256 !== wanted || !isDeepStrictEqual(baseline, revised)) {
        faults.push(`unchanged stamp ${label}, expected digest ${wanted}: ${JSON.stringify(baseline ?? null)} -> ${JSON.stringify(revised ?? null)}`);
      }
    }
    if (!isDeepStrictEqual(beforeStamp?.inputs, editedStamp?.inputs)) {
      faults.push(`unchanged inputs array: ${JSON.stringify(beforeStamp?.inputs ?? null)} -> ${JSON.stringify(editedStamp?.inputs ?? null)}`);
    }
    for (const [label, wanted, actual] of [
      ['baseline', expected, beforeStamp?.wrapper_pngs], ['edited', expectedEdited, editedStamp?.wrapper_pngs],
    ] as const) {
      if (JSON.stringify(actual) === JSON.stringify(wanted)) continue;
      const mismatch = wanted.findIndex((row, i) => JSON.stringify(row) !== JSON.stringify(actual?.[i]));
      const i = mismatch === -1 ? wanted.length : mismatch;
      faults.push(`${label} wrapper_pngs: expected ${wanted.length} rows, got ${actual?.length ?? 'absent'}; row ${i} expected ${JSON.stringify(wanted[i] ?? null)}, got ${JSON.stringify(actual?.[i] ?? null)}`);
    }
    say('AS1645_ASSEMBLE_STAMP_CHANGES_EXACTLY_ONE_WRAPPER_PNG_DIGEST_AFTER_PNG_EDIT', faults.length === 0,
      faults.length === 0 ? `both exits 0; identical manifest and config bytes; one of ${expected.length} rows changed, full/${topwear.filename}: ${expected[0].sha256} -> ${newPngSha}` : faults.join(' | '),
      'Exact row JSON holds role, path, SHA-256, code-unit order, selected fallback, hidden and drawn art, and the same relative path in both roles.');

    writeFileSync(editedPng, originalPng);
    const editedManifest = join(dir, 'changed-manifest.json');
    // Valid JSON with different bytes even though its wrapper declarations are unchanged.
    writeFileSync(editedManifest, manifestText + '\n');

    const latePreload = join(dir, 'before-stamp.ts');
    writeFileSync(latePreload, `import { mock } from 'bun:test';
  import { copyFileSync } from 'node:fs';
  import * as stamp from ${JSON.stringify(join(ROOT, 'src', 'runstamp.ts'))};
  const original = { ...stamp };
  mock.module(${JSON.stringify(join(ROOT, 'src', 'runstamp.ts'))}, () => ({
    ...original,
    writeRunStamp(input: Parameters<typeof original.writeRunStamp>[0]) {
      if (input.command !== 'assemble') throw new Error('expected the assemble stamp');
      copyFileSync(${JSON.stringify(changedPng)}, ${JSON.stringify(editedPng)});
      copyFileSync(${JSON.stringify(editedManifest)}, ${JSON.stringify(manifest)});
      return original.writeRunStamp(input);
    },
  }));
  `);
    const lateOut = join(dir, 'late');
    const late = run(lateOut, config, latePreload);
    const lateStamp = readWrapperPngStamp(lateOut);
    const newManifestSha = sha(readFileSync(editedManifest));
    const editsReachedDisk = sha(readFileSync(editedPng)) === newPngSha && sha(readFileSync(manifest)) === newManifestSha;
    const lateFullDigest = lateStamp?.inputs?.find(row => row.role === 'full')?.sha256;
    const lateOutputsMatch = beforeOutputs.length > 0 && isDeepStrictEqual(outputHashes(lateOut), beforeOutputs)
      && isDeepStrictEqual(lateStamp?.outputs, beforeOutputs);
    say('AS1646_ASSEMBLE_STAMP_KEEPS_DECODED_PNG_AND_MANIFEST_BYTES_AFTER_LATE_EDITS',
      before.status === 0 && late.status === 0 && editsReachedDisk && oldManifestSha !== newManifestSha
        && newPngSha !== expected[0].sha256 && lateFullDigest === oldManifestSha
        && isDeepStrictEqual(lateStamp?.inputs, beforeStamp?.inputs)
        && isDeepStrictEqual(lateStamp?.wrapper_pngs, expected) && lateOutputsMatch,
      `baseline ${runDetail(before)}, late ${runDetail(late)}; edits on disk ${editsReachedDisk}; old manifest ${lateFullDigest === oldManifestSha}; ${beforeOutputs.length} old outputs equal ${lateOutputsMatch}`,
      'The Bun preload edits both real input files after the real stage returned and immediately before delegating to the real stamp writer.');

    // Restore the manifest before the inactive and refusal controls reuse this wrapper.
    writeFileSync(manifest, manifestText);
    copyFileSync(changedPng, editedPng);

    const inactiveOut = join(dir, 'inactive');
    const inactive = run(inactiveOut, inactiveConfig);
    const inactiveStamp = readWrapperPngStamp(inactiveOut);
    const expectedInactive = [{ ...expectedWithoutDepth[0], sha256: newPngSha }, ...expectedWithoutDepth.slice(1)];
    say('AS1647_ASSEMBLE_STAMP_INCLUDES_ONLY_ACTIVE_WRAPPER_DEPTH_AND_DEDUPES_MATCHING_READS',
      before.status === 0 && inactive.status === 0 && isDeepStrictEqual(beforeStamp?.wrapper_pngs, expected)
        && isDeepStrictEqual(inactiveStamp?.wrapper_pngs, expectedInactive),
      `active ${runDetail(before)}, inactive ${runDetail(inactive)}; wrapper rows ${beforeStamp?.wrapper_pngs?.length ?? 0}/${inactiveStamp?.wrapper_pngs?.length ?? 0}`,
      'One file serves as both drawn art and active scalar depth and keeps one row. The wrapper depth fallback appears when active; the authored config sheet and unlisted PNG stay out.');

    const conflictBytes = scalar(3, 3, 120);
    const conflictReplacement = join(dir, 'conflict-replacement.png');
    writeFileSync(conflictReplacement, conflictBytes);
    const conflictPreload = join(dir, 'between-decodes.ts');
    writeFileSync(conflictPreload, `import { mock } from 'bun:test';
  import { copyFileSync } from 'node:fs';
  import * as png from ${JSON.stringify(join(ROOT, 'src', 'raster', 'png.ts'))};
  const original = { ...png };
  let changed = false;
  mock.module(${JSON.stringify(join(ROOT, 'src', 'raster', 'png.ts'))}, () => ({
    ...original,
    decodePngBytes(bytes: Uint8Array, label: string) {
      const pixels = original.decodePngBytes(bytes, label);
      if (!changed && label === ${JSON.stringify(duplicatePng)}) {
        copyFileSync(${JSON.stringify(conflictReplacement)}, label);
        changed = true;
      }
      return pixels;
    },
  }));
  `);
    const conflictOut = join(dir, 'conflict');
    const firstConflictSha = sha(readFileSync(duplicatePng));
    const secondConflictSha = sha(conflictBytes);
    const conflict = run(conflictOut, config, conflictPreload);
    const conflictLine = failLine(conflict.out, 'ASSEMBLE_WRAPPER_PNG_CONFLICT:');
    say('AS1648_ASSEMBLE_REFUSES_CONFLICTING_WRAPPER_PNG_DIGESTS_AT_ONE_ROLE_AND_PATH',
      conflict.status === 1 && conflictLine !== null && failLines(conflict.out).length === 1
        && conflictLine.includes('full wrapper PNG "neck-scalar.png"') && conflictLine.includes(firstConflictSha)
        && conflictLine.includes(secondConflictSha) && firstConflictSha !== secondConflictSha
        && sha(readFileSync(duplicatePng)) === secondConflictSha && !existsSync(conflictOut),
      conflictLine?.trim() ?? runDetail(conflict),
      'The real decoder reads the old grayscale PNG as art; the preload replaces it with a valid same-size grayscale PNG for the subsequent depth decode.');

    const outsideOut = join(dir, 'outside');
    renameSync(editedPng, join(dir, 'outside.png'));
    topwear.filename = '../outside.png';
    writeFileSync(manifest, JSON.stringify(fullManifest));
    const outside = run(outsideOut);
    const outsideLine = failLine(outside.out, 'ASSEMBLE_WRAPPER_PNG_PATH:');
    say('AS1649_ASSEMBLE_REFUSES_A_SELECTED_PNG_OUTSIDE_THE_WRAPPER_DIRECTORY',
      outside.status === 1 && outsideLine !== null && outsideLine.includes('"../outside.png"')
        && failLines(outside.out).length === 1 && !existsSync(outsideOut),
      outsideLine?.trim() ?? runDetail(outside),
      'The existing PNG at the leading parent path is the only candidate for the manifest row; no parts/tag.png fallback can hide it.');

    const sealed = join(dir, 'sealed');
    const sealedFull = join(sealed, 'full');
    const sealedSource = join(sealed, 'painting.png');
    const sealedConfig = join(sealed, 'config.json');
    const sealedManifest = join(sealedFull, 'layers.json');
    const sealedBase = assembleConfig({ plan: [['topwear', 'full', 'topwear']], extend: [], headBox: [0, 0, 64, 64], rigScale: 1 });
    const sealedLayers = FULL_LAYERS.filter(l => l.name === 'topwear');
    writeAssembleFixture(sealed, { ...sealedBase, depth: { zScale: 24 } }, flatPainting(64), { full: sealedLayers, head: HEAD_LAYERS });
    const sealedDeclaration = readManifest(sealedManifest);
    sealedDeclaration.layers[0].depth_filename = 'raw-topwear-depth.png';
    writeFileSync(sealedManifest, JSON.stringify(sealedDeclaration));
    const sealedDepth = 'parts/topwear_depth.png';
    writeFileSync(join(sealedFull, sealedDepth), scalar(20, 30, 90));
    const identity = { prompt_id: 'wrapper-png-seal', input_sha256: sha(readFileSync(sealedSource)), graph_sha256: sha(Buffer.from('fixture graph')) };
    writeVisibilityRecord(sealedFull, identity);
    writeFileSync(join(sealedFull, 'meta.json'), JSON.stringify({
      prompt_id: identity.prompt_id, uploaded_image_sha256: identity.input_sha256, graph_sha256: identity.graph_sha256,
    }));
    const sealedInputs = { source: sealedSource, full: sealedFull, head: join(sealed, 'head') };
    const sealedOut = join(sealed, 'active');
    const sealedActive = run(sealedOut, sealedConfig, undefined, sealedInputs);
    const sealedStamp = readWrapperPngStamp(sealedOut);
    const sealedRows = [...rows('full', sealedFull, ['parts/topwear.png', sealedDepth]),
      ...rows('head', sealedInputs.head, ['parts/back hair.png', 'parts/face.png'])];
    say('AS1650_ASSEMBLE_STAMP_RECORDS_ACTIVE_WRAPPER_DEPTH_WITH_SEALED_VISIBILITY',
      sealedActive.status === 0 && sealedStamp !== null && isDeepStrictEqual(sealedStamp.wrapper_pngs, sealedRows)
        && isDeepStrictEqual(sealedStamp.inputs?.find(r => r.role === 'full'), {
          role: 'full', path: '../full/layers.json', sha256: sha(readFileSync(sealedManifest)),
        }) && sealedStamp.outputs.some(o => o.path === 'rig/parts/topwear_depth.png')
        && sealedStamp.outputs.some(o => o.path === 'rig/parts/topwear_source_states.png'),
      `visibility-sealed active ${runDetail(sealedActive)}; wrapper rows ${sealedStamp?.wrapper_pngs?.length ?? 0}; depth and state PNGs in outputs ${sealedStamp?.outputs.filter(o => /topwear_(depth|source_states)\.png$/.test(o.path)).length ?? 0}`,
      'The real visibility receipt drives sealed reads. The active scalar PNG is stamped once and state masks never enter wrapper_pngs.');
  }

  section('assemble: the stage, on generated runs');
  const { say, bad } = counter();
  {
    const patch: Patch = { name: 'ink', box: [0, 0, 1, 1], alpha: 'box', draw: 'front' };
    const image = newRaster(1, 1);
    image.data.set([11, 22, 33, 0]);
    const good = cutPatch(patch, image, null);
    const malformed: unknown[] = [Object.create(patch), { ...patch, alpha: true }, ...[
      undefined, [, 0, 1, 1], [0, 0, 1, 1, 2], [0, 0, 0, 1], [0, 0, 2, 1],
      [NaN, 0, 1, 1], [Infinity, 0, 1, 1], [0, 0, -Infinity, 1],
    ].map(box => ({ ...patch, box }))];
    const errors = malformed.map(q => refusals(() => cutPatch(q as Patch, image, null)));
    const short = refusals(() => cutPatch(patch, { ...image, data: image.data.slice(0, 2) }, null));
    const mask = refusals(() => cutPatch({ ...patch, alpha: 'silhouette' }, image, newMask(2, 1)));
    say('AS1833_PATCH_PIXEL_INPUTS',
      good?.image.data.join(',') === '11,22,33,255' && cutPatch({ ...patch, alpha: 'silhouette' }, image, newMask(1, 1)) === null &&
      errors.every((e, i) => e?.problems[0].code === (i < 2 ? 'CONFIG_FIELD_TYPE' : 'ASSEMBLE_PATCH_BOX_INSIDE')) &&
      [short, mask].every(e => e?.problems[0].code === 'ASSEMBLE_RIG_SIZE'),
      [short, mask, ...errors].map(codes).join('; '), 'A one-pixel patch copies RGB. A valid empty silhouette yields no patch.');
  }
  {
    const refused = (code: string, run: () => unknown): boolean => {
      try { run(); } catch (error) {
        return error instanceof PartsError && error.problems.some(p => p.code === code);
      }
      return false;
    };
    const bones = [{ name: 'arm', parent: 'root', at: [0, 0] as [number, number] }];
    const places = bonePlaces(bones, { arm: [2, 3] });
    const limb = { segments: [{ bone: 'arm', part: 'arm', from: 'arms' }] };
    const sparse: [number, number] = [2, 3];
    Reflect.deleteProperty(sparse, '0');
    const line = limbPolyline(limb, places);
    say('AS1807_LIMB_POINTS', isDeepStrictEqual(line, [[0, 0], [2, 3]]) &&
      refused('ASSEMBLE_ALT_TIP_POINT', () => bonePlaces(bones, { arm: sparse })) &&
      refused('ASSEMBLE_LIMB_SPEC', () => limbPolyline(Object.create(limb), places)) &&
      refused('ASSEMBLE_LIMB_SPEC', () => limbPolyline({ segments: [] }, places)) &&
      refused('ASSEMBLE_LIMB_SPEC', () => limbPolyline({ segments: [Object.create(limb.segments[0])] }, places)),
      JSON.stringify(line), 'A placed bone supplies both endpoints. Inherited segments and holes cannot supply coordinates.');
    const frame = { width: 1, height: 1, data: new Uint8ClampedArray(4) };
    const red = { ...frame, data: new Uint8ClampedArray([9, 0, 0, 0]) };
    const heat = heatField([frame, red])[0];
    say('AS1807_HEAT_GRID', heat === 9 && breathHeat([frame, red], [frame, frame])[0] === 9 &&
      refused('CHECK_HEAT_GRID', () => heatField([{ ...frame, width: NaN }])) &&
      refused('CHECK_HEAT_GRID', () => heatField([frame, { ...red, data: new Uint8ClampedArray() }])) &&
      refused('CHECK_HEAT_GRID', () => breathHeat([frame], [frame, red])),
      `red delta ${heat}`, 'One changed channel contributes nine. Missing samples cannot establish zero movement.');
    const keys = [0, 1, 0, -1, 0].map((v, t) => ({ t, v: [v] }));
    const sine = readSine(keys, 4);
    say('AS1807_SINE_SAMPLES', sine?.period === 4 && sine.amp === 1 &&
      readSine(keys.map(k => Object.create(k)), 4) === null &&
      readSine(keys.map(k => k.t === 1 ? { ...k, t: NaN } : k), 4) === null,
      JSON.stringify(sine), 'Four quarter-cycle steps measure one cycle. Inherited or non-finite samples are unreadable.');
  }
  const dir = temp('assemble');
  try {
    const boxFile = join(dir, 'density-box.json');
    const boxText = (height: string): string => `{"parts":[{"name":"x","x":0,"y":0,"w":1,"h":${height}}]}`;
    writeFileSync(boxFile, boxText('2'));
    const height = figureHeight(partBoxes(boxFile)).height;
    writeFileSync(boxFile, boxText('1e999'));
    let refusal = '';
    try { partBoxes(boxFile); } catch (error) { refusal = error instanceof Error ? error.message : String(error); }
    rmSync(boxFile);
    say('AS1795_DENSITY_BOX_REQUIRES_FINITE_HEIGHT',
      height === 2 && refusal === 'DENSITY_FINITE_NUMBER: h is Infinity; a finite number is required',
      JSON.stringify({ height, refusal }), 'A two-pixel box and a JSON exponent overflowing the height field.');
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

    // #817 lifetime controls: keep exact raw equality without retaining a full
    // source grid or a narrow view backed by that grid.
    const sparse817 = newRaster(6, 5);
    sparse817.data.set([10, 20, 30, 255], (1 * 6 + 2) * 4);
    sparse817.data.set([40, 50, 60, 9], (3 * 6 + 4) * 4);
    sparse817.data.set([200, 100, 50, 8], (4 * 6) * 4);
    const dense817 = { ...sparse817, data: new Uint8ClampedArray(sparse817.data) };
    const compact817 = compactValueBaseline(sparse817);
    const opaqueEdge817 = { ...dense817, data: new Uint8ClampedArray(dense817.data) };
    opaqueEdge817.data[(4 * 6) * 4 + 3] = 9;
    const denseValue817 = pixelProvenance(opaqueEdge817, 0, 0, 6, null, [], 0, dense817);
    const compactValue817 = pixelProvenance(opaqueEdge817, 0, 0, 6, null, [], 0, compact817);
    sparse817.data.fill(0);
    const cutEdge817 = { ...compact817, image: crop(compact817.image, 0, 0, compact817.image.width - 1, compact817.image.height) };
    const emptyBaseline817 = compactValueBaseline(newRaster(6, 5));
    say('AS817_COMPACT_BASELINE_OWNS_ONLY_ITS_OPAQUE_BBOX_AND_PRESERVES_RGBA_EQUALITY',
      compact817.x === 2 && compact817.y === 1 && compact817.image.width === 3 && compact817.image.height === 3 &&
      compact817.image.data.byteLength === 36 && compact817.image.data.buffer.byteLength === 36 &&
      denseValue817.unchanged_layer_px === 2 && denseValue817.automatic_px === 1 &&
      JSON.stringify(denseValue817) === JSON.stringify(compactValue817) &&
      JSON.stringify(pixelProvenance(opaqueEdge817, 0, 0, 6, null, [], 0, compact817)) === JSON.stringify(denseValue817) &&
      pixelProvenance(opaqueEdge817, 0, 0, 6, null, [], 0, cutEdge817).unchanged_layer_px === 1 &&
      emptyBaseline817.image.data.byteLength === 0,
      `raw grid 120 B -> independent bbox ${compact817.image.data.byteLength} B; two unchanged pixels incl alpha 9 edge, alpha 8 -> 9 outside cannot match; clearing original changes nothing; planted dropped edge changes unchanged count to 1`,
      'a compact baseline stores exact copied RGBA only where it can equal final alpha above 8; buffer.byteLength catches a subarray retaining the whole grid, a source mutation catches aliasing, and a truncated-edge mutant catches lost equality');
    const dirty817 = newRaster(64, 64);
    for (let p = 0; p < 64 * 64; p++) dirty817.data.set([237, 91, 53, 0], p * 4);
    dirty817.data.set([10, 20, 30, 255], (20 * 64 + 20) * 4);
    dirty817.data.set([40, 50, 60, 9], (21 * 64 + 21) * 4);
    const zero817 = { ...dirty817, data: new Uint8ClampedArray(dirty817.data) };
    for (let p = 0; p < 64 * 64; p++) if (zero817.data[p * 4 + 3] === 0) zero817.data.fill(0, p * 4, p * 4 + 3);
    const mapping817 = checkGeometry({ sourceW: 128, sourceH: 128, resolution: 64, headBox: HEAD_BOX, rigScale: 0.75 });
    say('AS817_SOLE_SOURCE_NORMALIZATION_REUSE_PRESERVES_PREMULTIPLIED_FLOAT32_INPUT',
      (['full', 'head'] as const).every(run => Buffer.compare(Buffer.from(layerToRig(dirty817, mapping817, run).data), Buffer.from(layerToRig(zero817, mapping817, run).data)) === 0),
      'dirty RGB at alpha 0 vs zeroed RGB: exact mapped RGBA under 1.5x bicubic full and 0.75x bilinear head maps',
      'the old single-source composite discarded only zero-alpha RGB, which premultiplication makes exactly zero; reuse requires the same pixels object and offsets, never layer-wrapper identity or a prepared projection baseline');

    // #817 controls use the final images and the actual source-projection write mask.
    const counts817 = result.parts.parts.map(p => p.provenance);
    const final817 = result.parts.parts.find(p => p.name === 'bottomwear');
    const top817 = result.parts.parts.find(p => p.name === 'topwear');
    say('AS817_FINAL_VALUE_PARTITION_AND_NO_HAND_POSITIVE',
      result.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px)) &&
      counts817.every(v => v?.hand_px === 0) && final817?.provenance?.automatic.find(e => e.stage === 'seamOverride')?.px === 336 &&
      top817?.provenance?.automatic_px === 0 && top817.provenance.unchanged_layer_px === 600 &&
      provenanceLines(result.parts.parts).length === result.parts.parts.length + 1,
      JSON.stringify(result.parts.parts.map(p => ({ name: p.name, ...p.provenance }))),
      'bottomwear has 14*24=336 Z pixels changed to C; topwear has 600 C pixels equal to its raw mapped layer even where projection assigned identical C. Historical assignment-only accounting called 416 of these automatic; value equality wins now');
    const cut817 = { from: 'topwear', into: 'piece817', polygon: [[10, 20], [20, 20], [20, 50], [10, 50]] as Array<[number, number]>, overlap: 1, draw: 'front' as const };
    const cutResult817 = assemble({ ...base, cuts: [cut817], seamRule: 'near-white' });
    const piece817 = cutResult817.parts.parts.find(p => p.name === 'piece817');
    const kept817 = cutResult817.parts.parts.find(p => p.name === 'topwear');
    const v817 = piece817?.provenance;
    const mutant817 = v817 === undefined ? null : { ...v817, edits: [{ edit: 'cuts[0]', px: 1 }] };
    say('AS817_CUT_INDEX_RETAINED_BAND_AND_PLANTED_MISCOUNT',
      v817?.unchanged_layer_px === 300 && v817.hand_px === 0 && cutResult817.parts.cut_ownership?.[0].edit === 'cuts[0]' && cutResult817.parts.cut_ownership[0].moved_in_opaque_px === 300 && cutResult817.parts.cut_ownership[0].cleared_opaque_px === 224 &&
      kept817?.opaque_px === 376 && kept817.provenance?.hand_px === 0 &&
      cutResult817.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px)) && mutant817 !== null && !provenanceAddsUp(mutant817, 300),
      `piece ${JSON.stringify(v817)}, ownership ${JSON.stringify(cutResult817.parts.cut_ownership)}, base ${JSON.stringify(kept817?.provenance)}; +1 edit mutant adds up: ${mutant817 === null ? 'unavailable' : provenanceAddsUp(mutant817, 300)}`,
      'ownership counts 300 pixels moved by cuts[0], 76 retained-band pixels and 224 gross cleared before refill; all copied RGBA equals the raw layer, so the separate VALUE partition reports 300 unchanged; +1 hand-changed pixel still breaks the value subtotal');
    const under817 = newRaster(10, 30);
    for (let p = 0; p < 300; p++) under817.data.set([...C, 255], p * 4);
    const filled817 = assemble({ ...base, cuts: [{ ...cut817, under: 'under.png' }], under: [under817], seamRule: 'near-white' });
    const filledBase817 = filled817.parts.parts.find(p => p.name === 'topwear');
    const patched817 = assemble({ ...base, patches: [{ name: 'patch817', box: [0, 40, 8, 48], alpha: 'box', draw: 'front' }], seamRule: 'near-white' });
    const patch817 = patched817.parts.parts.find(p => p.name === 'patch817');
    const layer817 = base.full.layers.find(l => l.name === 'topwear') as Layer;
    const author817 = assemble({ ...base, full: withLayer({ ...base.full, layers: base.full.layers.filter(l => l.name !== 'topwear') }, { ...layer817, name: 'author:structure', tag: readLayerTag('author:structure') as NonNullable<ReturnType<typeof readLayerTag>> }),
      plan: base.plan.map(([name, run, tag]) => [name, run, name === 'topwear' ? 'author:structure' : tag]), seamRule: 'near-white' });
    const authored817 = author817.parts.parts.find(p => p.name === 'topwear');
    say('AS817_UNDER_PATCH_AUTHOR_AND_LATER_AUTOMATION',
      filledBase817?.provenance?.unchanged_layer_px === 600 && filledBase817.provenance.hand_px === 0 && filled817.parts.cut_ownership?.[0].under_filled_px === 224 && filled817.parts.cut_ownership[0].net_cleared_opaque_px === 0 && patch817?.provenance?.hand_px === 64 && patch817.provenance.edits[0].edit === 'patches[0]' &&
      authored817?.provenance?.hand_px === 600 && authored817.provenance.edits[0].edit === 'full:author:structure' && authored817.provenance.automatic_px === 0 &&
      [filled817, patched817, author817].every(r => r.parts.parts.every(p => p.provenance !== undefined && provenanceAddsUp(p.provenance, p.opaque_px))),
      `filled base ${JSON.stringify(filledBase817?.provenance)}; patch ${JSON.stringify(patch817?.provenance)}; author ${JSON.stringify(authored817?.provenance)}`,
      'the under fills 224 pixels, restoring raw-layer C: VALUE unchanged, OWNERSHIP refill 224, net clear 0. Patch 8*8 and author 20*30 have no See-through baseline; same-value projection cannot steal their IDs');
    const seamCut817 = assemble({ ...base, cuts: [{ ...cut817, from: 'bottomwear', polygon: [[48, 30], [55, 30], [55, 54], [48, 54]] }], seamRule: 'near-white' });
    const seamPiece817 = seamCut817.parts.parts.find(p => p.name === 'piece817');
    say('AS817_LATER_SEAM_WRITE_SUPERSEDES_REAL_CUT',
      seamPiece817?.provenance?.hand_px === 0 && seamPiece817.provenance.automatic.find(e => e.stage === 'seamOverride')?.px === 168,
      JSON.stringify(seamPiece817?.provenance),
      'the bottomwear half is 7*24=168 Z pixels copied by cuts[0], then all recoloured C by seamOverride: the last automatic stage owns them, not the earlier edit');
    const projectedFull817 = { ...base.full, layers: base.full.layers.map(l => {
      if (l.name !== 'topwear') return l;
      const pixels = { ...l.pixels, data: new Uint8ClampedArray(l.pixels.data) };
      for (let p = 0; p < pixels.width * pixels.height; p++) if (pixels.data[p * 4 + 3] > 0) pixels.data[p * 4] += 10;
      return { ...l, pixels };
    }) };
    const projectedCut817 = assemble({ ...base, full: projectedFull817, cuts: [cut817], seamRule: 'near-white' });
    const projectedPiece817 = projectedCut817.parts.parts.find(p => p.name === 'piece817');
    say('AS817_PROJECTED_SOURCE_TO_CUT_INHERITS_VALUE_LINEAGE_AND_REPORTS_MOVE',
      projectedPiece817?.provenance?.automatic.find(e => e.stage === 'sourceProjection')?.px === 208 && projectedPiece817.provenance.unchanged_layer_px === 92 && projectedPiece817.provenance.hand_px === 0 &&
      projectedCut817.parts.cut_ownership?.[0].moved_in_opaque_px === 300,
      `piece value ${JSON.stringify(projectedPiece817?.provenance)}; ownership ${JSON.stringify(projectedCut817.parts.cut_ownership)}`,
      'the original generated rectangle is shifted +10 red, within projection drift. Its half contains 8*26=208 genuinely recoloured core pixels and 92 unchanged edge pixels. Cutting copies their existing lineage; it moves 300 pixels on the independent ownership axis');

    // #1131: derive coordinate attribution through production assembly, then
    // reconcile an independent RLE histogram with every aggregate population.
    const mapped1131 = assemble({ ...base, seamRule: 'near-white', stageMap: true });
    const mapAgrees1131 = (map: PartStageMap, record: PartRecord, edits: readonly string[]): boolean => {
      const counts = new Map<number, number>();
      for (const [id, length] of map.runs) {
        if (!Number.isInteger(length) || length <= 0) return false;
        counts.set(id, (counts.get(id) ?? 0) + length);
      }
      const value = record.provenance;
      const automatic = Object.values(AW817);
      return value !== undefined && map.x === record.x && map.y === record.y && map.w === record.w && map.h === record.h &&
        map.runs.reduce((n, r) => n + r[1], 0) === record.w * record.h &&
        (counts.get(EXCLUDED_PIXEL) ?? 0) === map.excluded_px && record.w * record.h - map.excluded_px === record.opaque_px &&
        (counts.get(0) ?? 0) === value.unchanged_layer_px &&
        [...counts].filter(([id]) => id > 0).reduce((n, [, px]) => n + px, 0) === value.hand_px &&
        [...counts].filter(([id]) => id < 0 && id !== EXCLUDED_PIXEL).reduce((n, [, px]) => n + px, 0) === value.automatic_px &&
        edits.every((edit, i) => (counts.get(i + 1) ?? 0) === (value.edits.find(e => e.edit === edit)?.px ?? 0)) &&
        Object.entries(AW817).every(([stage, id]) => (counts.get(id) ?? 0) === (value.automatic.find(e => e.stage === stage)?.px ?? 0)) &&
        [...counts.keys()].every(id => id === 0 || id === EXCLUDED_PIXEL || (id > 0 ? id <= edits.length : automatic.includes(id as typeof automatic[number])));
    };
    const hairMap1131 = mapped1131.stageMap!.parts.find(p => p.name === 'hair_back')!;
    const decode1131 = (map: PartStageMap): number[] => map.runs.flatMap(([id, length]) => Array<number>(length).fill(id));
    const at1131 = (map: PartStageMap, x: number, y: number): number => decode1131(map)[(y - map.y) * map.w + x - map.x];
    const wrongWriter1131 = structuredClone(hairMap1131);
    wrongWriter1131.runs = wrongWriter1131.runs.map(([id, n]) => [id === AW817.extend ? AW817.growRim : id, n]);
    const wrongDomain1131 = { ...hairMap1131, excluded_px: hairMap1131.excluded_px + 1 };
    say('AS1131_PRODUCTION_COORDINATES_RECONCILE_EVERY_POPULATION',
      mapped1131.stageMap!.parts.every(map => mapAgrees1131(map, mapped1131.parts.parts.find(p => p.name === map.name)!, mapped1131.stageMap!.edits)) &&
      at1131(hairMap1131, 38, 33) === AW817.extend && at1131(hairMap1131, 37, 33) === AW817.growRim &&
      at1131(hairMap1131, 38, 10) === 0 && at1131(hairMap1131, 37, 10) === EXCLUDED_PIXEL &&
      !mapAgrees1131(wrongWriter1131, mapped1131.parts.parts[0], mapped1131.stageMap!.edits) &&
      !mapAgrees1131(wrongDomain1131, mapped1131.parts.parts[0], mapped1131.stageMap!.edits) &&
      result.stageMap === undefined && assemble({ ...base, seamRule: 'near-white', stageMap: false }).stageMap === undefined &&
      serializeParts(mapped1131.parts) === got && mapped1131.images.every((p, i) => Buffer.compare(Buffer.from(p.image.data), Buffer.from(result.images[i].image.data)) === 0),
      'hair (38,33)=extend, (37,33)=growRim, (38,10)=unchanged, (37,10)=excluded. Wrong stage and excluded-count plants rejected',
      'production runs write the IDs; independent decoding and all histogram bins catch label swaps hidden by automatic totals, while the observer leaves records and artwork identical');
    const mappedPatch1131 = assemble({ ...base, seamRule: 'near-white', stageMap: true,
      patches: [{ name: 'map_patch', box: [0, 40, 8, 48], alpha: 'box', draw: 'front' }] });
    const sequential1131 = assemble({ ...base, seamRule: 'near-white', stageMap: true,
      full: withLayer({ ...base.full, layers: base.full.layers.filter(l => l.name !== 'bottomwear') }, {
        ...base.full.layers.find(l => l.name === 'bottomwear')!, name: 'author:surface',
        tag: readLayerTag('author:surface') as NonNullable<ReturnType<typeof readLayerTag>>,
      }), plan: base.plan.map(([name, run, tag]) => [name, run, name === 'bottomwear' ? 'author:surface' : tag]) });
    const sequentialMap1131 = sequential1131.stageMap!.parts.find(p => p.name === 'bottomwear')!;
    say('AS1131_HAND_EDITS_AND_LAST_VALUE_CHANGING_WRITER',
      mappedPatch1131.stageMap!.parts.every(map => mapAgrees1131(map, mappedPatch1131.parts.parts.find(p => p.name === map.name)!, mappedPatch1131.stageMap!.edits)) &&
      mappedPatch1131.stageMap!.parts.find(p => p.name === 'map_patch')!.runs.some(([id]) => id > 0) &&
      at1131(sequentialMap1131, 50, 32) === AW817.seamOverride && sequential1131.stageMap!.edits.includes('full:author:surface') &&
      mapAgrees1131(sequentialMap1131, sequential1131.parts.parts.find(p => p.name === 'bottomwear')!, sequential1131.stageMap!.edits),
      'patch pixels resolve through the positive edit dictionary. author:surface writes Z then seamOverride writes C at (50,32)',
      'the last RGBA-changing production stage supersedes authored input at the same coordinate; unchanged raw equality still wins over assignment-only writes');
    const regionOriginal1131: AssembleInput = { ...base, seamRule: 'near-white', stageMap: true,
      full: { ...base.full, layers: base.full.layers.map(layer => {
        const label = layer.name === 'topwear' ? 'author:upper' : layer.name === 'bottomwear' ? 'author:lower' : layer.name;
        return { ...layer, name: label, tag: readLayerTag(label) as NonNullable<ReturnType<typeof readLayerTag>> };
      }) }, plan: base.plan.map(([name, run, tag]) => [name, run, name === 'topwear' ? 'author:upper' : name === 'bottomwear' ? 'author:lower' : tag]) };
    const regionBefore1131 = assemble(regionOriginal1131);
    const regionAfter1131 = assemble({ ...regionOriginal1131,
      full: { ...regionOriginal1131.full, layers: [...regionOriginal1131.full.layers].reverse() },
      regionTake: { full: regionOriginal1131.full, head: regionOriginal1131.head, targets: ['bottomwear'] } });
    const restoredMap1131 = regionAfter1131.stageMap!.parts.find(p => p.name === 'topwear')!;
    const restoredRecord1131 = regionAfter1131.parts.parts.find(p => p.name === 'topwear')!;
    say('AS1131_REGION_TAKE_RESTORES_NEIGHBOUR_MAP_AND_EDIT_DICTIONARY',
      regionBefore1131.stageMap!.edits.join() !== regionAfter1131.stageMap!.edits.join() &&
      regionAfter1131.stageMap!.parts.every(map => mapAgrees1131(map, regionAfter1131.parts.parts.find(p => p.name === map.name)!, regionAfter1131.stageMap!.edits)) &&
      regionAfter1131.stageMap!.edits[at1131(restoredMap1131, 10, 20) - 1] === 'full:author:upper' &&
      !mapAgrees1131(regionBefore1131.stageMap!.parts.find(p => p.name === 'topwear')!, restoredRecord1131, regionAfter1131.stageMap!.edits),
      'reversed source enumeration changes positive IDs. Restored non-target map resolves author:upper by name. Unremapped plant fails',
      'region-take restores neighbour artwork and records from its counterfactual, so the observer restores that same map and translates the counterfactual edit namespace');
    const priorSeam1131 = (map: PartStageMap): number[] => decode1131({ ...map, runs: map.pre_seam_writer_runs });
    const seamMap1131 = mapped1131.stageMap!.parts.find(p => p.name === 'bottomwear')!;
    const sequentialPrior1131 = priorSeam1131(sequentialMap1131);
    const priorAgrees1131 = (map: PartStageMap): boolean => {
      const last = decode1131(map), prior = priorSeam1131(map);
      return last.length === prior.length && prior.every((id, i) => last[i] === EXCLUDED_PIXEL ? id === EXCLUDED_PIXEL
        : id === NOT_OVERRIDDEN_PIXEL || last[i] === AW817.seamOverride);
    };
    const badPrior1131 = structuredClone(hairMap1131);
    badPrior1131.pre_seam_writer_runs = [[AW817.paintingEdge, badPrior1131.w * badPrior1131.h]];
    say('AS1131_PRE_SEAM_WRITER_IS_SPARSE_AND_DISTINCT_FROM_ALPHA_HISTORY',
      mapped1131.stageMap!.parts.every(priorAgrees1131) && sequential1131.stageMap!.parts.every(priorAgrees1131) &&
      priorSeam1131(seamMap1131).every(id => id === 0) &&
      sequentialPrior1131.every(id => sequential1131.stageMap!.edits[id - 1] === 'full:author:surface') &&
      !priorAgrees1131(badPrior1131) && priorSeam1131(hairMap1131).includes(NOT_OVERRIDDEN_PIXEL),
      'final seam pixels retain the previous buffer ID, including an authored ID, and other pixels carry a dedicated code',
      'the production seam callback records its prior ID in sparse overrides, while a planted prior writer outside a final seam classification is rejected');
    // The eight-neighbour ring rule reaches a diagonal purple sample,
    // while four-connected piece preservation refuses its new FRONT island.
    // BEHIND's soft blue is made opaque, then the final seam writes purple.
    const edgePainting1131 = newRaster(64, 64), edgeBehind1131 = newRaster(64, 64), edgeFront1131 = newRaster(64, 64);
    for (let q = 0; q < 64 * 64; q++) edgePainting1131.data.set([255, 255, 255, 255], q * 4);
    for (let y = 4; y < 60; y++) for (let x = 4; x < 60; x++) {
      const q = (y * 64 + x) * 4;
      edgeBehind1131.data.set([0, 0, 200, 200], q);
      edgePainting1131.data.set(x < 32 ? [0, 0, 200, 255] : [200, 0, 0, 255], q);
      if (x >= 32) edgeFront1131.data.set([200, 0, 0, 255], q);
    }
    edgePainting1131.data.set([100, 0, 100, 255], (31 * 64 + 31) * 4);
    edgePainting1131.data.set([100, 0, 100, 255], (32 * 64 + 30) * 4);
    // Neither witness has a raw owner at the >=128 floor. This plants the
    // clean legacy fallback whose surviving edge write the seam replaces.
    // An owned BEHIND now receives its own P directly (#1038).
    edgeBehind1131.data[(31 * 64 + 31) * 4 + 3] = 127;
    edgeBehind1131.data[(32 * 64 + 30) * 4 + 3] = 127;
    const edgeLayers1131: Layer[] = [
      { ...base.full.layers.find(p => p.name === 'topwear')!, pixels: edgeBehind1131, left: 0, top: 0, right: 64, bottom: 64, opaquePx: 56 * 56 },
      { ...base.full.layers.find(p => p.name === 'bottomwear')!, pixels: edgeFront1131, left: 0, top: 0, right: 64, bottom: 64, opaquePx: 28 * 56 },
    ];
    const edgeOverlap1131 = assemble({ ...base, source: edgePainting1131, full: { ...base.full, layers: edgeLayers1131 },
      head: { ...base.head, layers: [] }, resolution: 64, headBox: [0, 0, 64, 64], rigScale: 1,
      plan: [['behind', 'full', 'topwear'], ['front', 'full', 'bottomwear']], extend: [],
      seamRule: 'near-white', projectRule: 'visible', stageMap: true });
    const edgeMap1131 = edgeOverlap1131.stageMap!.parts.find(p => p.name === 'behind')!;
    const edgeAt1131 = (32 - edgeMap1131.y) * edgeMap1131.w + 30 - edgeMap1131.x;
    say('AS1131_GENERATED_PAINTING_EDGE_THEN_SEAM_NAMES_BOTH_PRODUCTION_WRITERS',
      decode1131(edgeMap1131)[edgeAt1131] === AW817.seamOverride && priorSeam1131(edgeMap1131)[edgeAt1131] === AW817.paintingEdge &&
      mapAgrees1131(edgeMap1131, edgeOverlap1131.parts.parts.find(p => p.name === 'behind')!, edgeOverlap1131.stageMap!.edits),
      `generated purple at (30,32): last ${decode1131(edgeMap1131)[edgeAt1131]}, prior ${priorSeam1131(edgeMap1131)[edgeAt1131]}`,
      'the production edge pass raises a soft BEHIND sample while piece preservation refuses a disconnected FRONT island, then the RGB-only seam corrects the surviving blue to the purple painting');
    const cfg1131 = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')) as Record<string, unknown>;
    const assembly1131 = cfg1131.assemble as Record<string, unknown>;
    assembly1131.stage_map = true;
    const valid1131 = [refusals(() => parseConfig(cfg1131)), refusals(() => parseEarlyConfig(cfg1131, 'assemble')), refusals(() => parseEarlyConfig(cfg1131, 'layers'))];
    assembly1131.stage_map = 'true';
    const invalid1131 = [refusals(() => parseConfig(cfg1131)), refusals(() => parseEarlyConfig(cfg1131, 'assemble')), refusals(() => parseEarlyConfig(cfg1131, 'layers'))];
    say('AS1131_CONFIG_BOOLEAN_AT_EVERY_LOADER_DOOR', valid1131.every(e => e === null) &&
      invalid1131.every(e => e?.problems.some(p => p.code === 'CONFIG_FIELD_TYPE' && p.object === 'config.assemble.stage_map')),
      'true accepted by full/assemble/layers. String true refused at config.assemble.stage_map',
      'the production full and early config readers must accept the declared observer and refuse a mistyped switch by name');
    const stageDir1131 = join(dir, 'map-stage');
    const stageOut1131 = { partsJson: join(stageDir1131, 'parts.json'), partsDir: join(stageDir1131, 'parts'), recomposite: join(stageDir1131, 'recomposite.png'), errorMap: join(stageDir1131, 'error.png') };
    const stageInput1131 = { source: join(dir, 'painting.png'), full: join(dir, 'full'), head: join(dir, 'head'), config: join(dir, 'config.json') };
    const snapshot1131 = (): string => JSON.stringify(filesUnder(stageDir1131).filter(p => p !== STAGE_MAP_FILE).map(p => [p, readFileSync(join(stageDir1131, p)).toString('base64')]));
    const beforeFiles1131 = assembleStage(stageInput1131, stageOut1131, () => {});
    const offFiles1131 = snapshot1131();
    assembly1131.stage_map = true;
    writeFileSync(stageInput1131.config, JSON.stringify(cfg1131));
    const onStage1131 = assembleStage(stageInput1131, stageOut1131, () => {});
    const sidecar1131 = readFileSync(join(stageDir1131, STAGE_MAP_FILE), 'utf8');
    const emitted1131 = JSON.parse(sidecar1131) as StageMap;
    const onFiles1131 = snapshot1131();
    assembleStage(stageInput1131, stageOut1131, () => {});
    const deterministic1131 = sidecar1131 === readFileSync(join(stageDir1131, STAGE_MAP_FILE), 'utf8');
    assembly1131.stage_map = false;
    writeFileSync(stageInput1131.config, JSON.stringify(cfg1131));
    assembleStage(stageInput1131, stageOut1131, () => {});
    say('AS1131_SIDECAR_EMISSION_NEUTRALITY_DETERMINISM_AND_STALE_REMOVAL',
      beforeFiles1131.stageMap === undefined && emitted1131.schema === 'rig-parts-stage-map/1' &&
      JSON.stringify(emitted1131) === JSON.stringify(onStage1131.stageMap) &&
      offFiles1131 === onFiles1131 && offFiles1131 === snapshot1131() && deterministic1131 && !existsSync(join(stageDir1131, STAGE_MAP_FILE)),
      'complete generated output tree unchanged off/on/off. Deterministic sidecar only when enabled. Reuse removes stale sidecar',
      'the production stage loads config, emits the compressed map beside parts.json only after green, and clears the observer artifact when the next build disables it');
    assembly1131.stage_map = true;
    assembly1131.alternates = [{ name: 'map_alt', source: 'painting.png', full: 'full', head: 'head', parts: ['topwear'] }];
    writeFileSync(stageInput1131.config, JSON.stringify(cfg1131));
    const alternate1131 = assembleStage(stageInput1131, stageOut1131, () => {});
    const alternateMap1131 = alternate1131.stageMap?.alternates?.[0];
    const alternateRecords1131 = alternate1131.parts.alternates?.[0];
    say('AS1131_ALTERNATE_MAPS_COVER_ONLY_EMITTED_RECORDS',
      alternateMap1131?.name === 'map_alt' && alternateRecords1131 !== undefined && alternateMap1131.map.parts.length === alternateRecords1131.records.length &&
      alternateMap1131.map.parts.every(map => mapAgrees1131(map, alternateRecords1131.records.find(p => p.name === map.name)!, alternateMap1131.map.edits)) &&
      alternateMap1131.map.parts.length === 1 && alternateMap1131.map.parts[0].name === 'topwear',
      'one alternate topwear record with one reconciled map. Non-emitted parts omitted',
      'alternate assembly uses its own writer dictionary and crops, while the sidecar retains only records the production stage emits');
    delete assembly1131.alternates;
    delete assembly1131.stage_map;
    writeFileSync(stageInput1131.config, JSON.stringify(cfg1131));

    runGhostProvenanceCases(say, dependencies);
    const covered = EXPECTED_PARTS.parts.reduce((s, p) => s + p.opaque_px, 0);
    const [W, H] = EXPECTED_PARTS.rig_size;
    const f = result.figures;
    const boxes = result.images.every(({ record, image }) => image.width === record.w && image.height === record.h);
    say(
      'AS02_RECOMPOSITE_FIGURES_COUNT_ONLY_THE_UNCOVERED_PAGE',
      boxes && f.errorPx === W * H - covered && f.uncoveredErrorPx === W * H - covered,
      `error px > 40: ${f.errorPx}, uncovered: ${f.uncoveredErrorPx}; the ${W}x${H} rig less the ${covered} opaque px of five disjoint parts is ${W * H - covered}; every PNG is its record's box: ${boxes}`,
      'on a flat painting every covered pixel ends within 1 level of it (the one refused part is recoloured by the seam override), so every error pixel is uncovered white page over the painting colour',
    );

    const ghostIn = newRaster(12, 12);
    const put = (x: number, y: number, a: number): void => ghostIn.data.set([9, 9, 9, a], (y * 12 + x) * 4);
    for (let i = 0; i < 40; i++) put(i % 8, Math.floor(i / 8), 255); // 40 px: kept (the floor is inclusive)
    for (let i = 0; i < 39; i++) put(i % 12, 6 + Math.floor(i / 12), 200); // 39 px, rows 6..9: dropped
    put(11, 0, 8); // alpha 8 is not "above 8": zeroed and not counted
    const cleaned = cleanGhosts(ghostIn);
    const kept = Array.from({ length: 144 }, (_, i) => cleaned.canvas.data[i * 4 + 3]).filter((a) => a > 0).length;
    say(
      'AS03_GHOST_CLEANUP_KEEPS_COMPONENTS_AT_THE_FLOOR_AND_ZEROES_THE_REST',
      cleaned.ghostPx === 39 && kept === 40 && cleaned.canvas.data[(0 * 12 + 11) * 4 + 3] === 0 && cleaned.canvas.data[0] === 9,
      `a 40-px and a 39-px component and one alpha-8 pixel -> ${kept} px kept, ghost ${cleaned.ghostPx}, the alpha-8 pixel's alpha ${cleaned.canvas.data[11 * 4 + 3]}`,
      'the 40-px floor is inclusive, a pixel of alpha 8 or less is cleared without being counted as a ghost, colour is untouched — each is a line of assemble_parts.py clean() that a plausible rewrite gets wrong',
    );

    const framed = temp('assemble-framed');
    try {
      writeRun(join(framed, 'full'), FRAMED_FULL);
      writeRun(join(framed, 'head'), FRAMED_HEAD);
      writeFileSync(join(framed, 'painting.png'), encodePngBytes(framedPainting()));
      writeFileSync(join(framed, 'config.json'), JSON.stringify(assembleConfig({ plan: FRAMED_PLAN, extend: [] })));
      const input = fixtureInput(framed);
      const faithful = assemble({ ...input, seamRule: 'near-white' });
      const sil = assemble({ ...input, seamRule: 'silhouette' });
      const seam = (r: typeof faithful, name: string): number => r.parts.parts.find((p) => p.name === name)?.seam_override_px ?? -1;
      const [hole0, hole1, line0, line1] = [seam(faithful, 'topwear'), seam(sil, 'topwear'), seam(faithful, 'bottomwear'), seam(sil, 'bottomwear')];
      say(
        'AS04_THE_SILHOUETTE_RULE_REPAIRS_A_NEAR_WHITE_PIXEL_INSIDE_THE_FIGURE_AND_KEEPS_THE_REFERENCE_RULE',
        hole0 === 0 && hole1 === 64 && line0 > 0 && line1 >= line0 && faithful.figures.errorPx - sil.figures.errorPx === 64 + (line1 - line0) && faithful.figures.uncoveredErrorPx === sil.figures.uncoveredErrorPx,
        `navy 8x8 over the white hole of a painted frame: recoloured ${hole0} (near-white rule) / ${hole1} (silhouette); Z over a painted line the silhouette's opening removes: ${line0} / ${line1}; error px ${faithful.figures.errorPx} -> ${sil.figures.errorPx}`,
        'the reference skips every near-white painting pixel, so See-through colour over a white garment is never repaired; the silhouette admits the enclosed hole, still admits every painted pixel the reference did (a replacement rule would drop the thin line), and leaves the page round the figure protected',
      );
    } finally {
      rmSync(framed, { recursive: true, force: true });
    }

    // A full run at k = 2 samples run x / 2, so rig column 29 reads run 14.5.
    // Run columns 0..15 hold red 100 and 16.. hold 200, all opaque. cv2's
    // bicubic weights at a 0.5 fraction are (-0.09375, 0.59375, 0.59375,
    // -0.09375): taps 13..16 = 100, 100, 100, 200 give 90.625 -> 90, and column 33
    // (run 16.5, taps 100, 200, 200, 200) gives 209.375 -> 209. Bilinear would
    // give 100 and 200.
    const stepFrame = checkGeometry({ sourceW: 64, sourceH: 64, resolution: 32, headBox: [0, 0, 32, 32], rigScale: 1 });
    const step = newRaster(32, 32);
    for (let i = 0; i < 32 * 32; i++) step.data.set([i % 32 < 16 ? 100 : 200, 0, 0, 255], i * 4);
    const warped = layerToRig(step, stepFrame, 'full');
    const red = (x: number): number => warped.data[(10 * warped.width + x) * 4];
    say(
      'AS10_AN_ENLARGING_RUN_IS_RESAMPLED_BICUBIC',
      red(29) === 90 && red(33) === 209 && red(20) === 100 && red(40) === 200,
      `rig columns 20, 29, 33, 40 read red ${red(20)}, ${red(29)}, ${red(33)}, ${red(40)}`,
      'the fixture above samples only at whole run pixels, where every filter agrees; this is the one place the filter choice (cubic for k >= 1, the reference\'s INTER_AREA, answered bilinear, below) is visible',
    );

    // belowCrop + growRim by hand on a 40x16 rig, crop line row 6 (probe row 4).
    // The head part is opaque on columns 2..3, rows 0..5, so the seed band is
    // columns 0..15. The extra layer has three components below the line:
    // A (columns 4..5, rows 6..9) touches the seed rows inside the band; B
    // (columns 30..31, rows 6..9) touches them outside it; C (columns 8..9,
    // rows 12..15) is inside the band but never reaches rows 6..11. So sel = A,
    // 8 px. Its 3x3 dilation is columns 3..6, rows 5..10 = 24 px, less A (8) and
    // less (3, 5), where the head part is already opaque = 15; a front part over
    // column 6 takes 6 more, so the rim is 9.
    const bw = 40;
    const bh = 16;
    const opaqueAt = (r: Raster, cells: Array<[number, number, number, number]>): void => {
      for (const [x0, y0, x1, y1] of cells) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) r.data.set([...C, 255], (y * bw + x) * 4);
    };
    const headPart = newRaster(bw, bh);
    opaqueAt(headPart, [[2, 0, 4, 6]]);
    const extra = newRaster(bw, bh);
    opaqueAt(extra, [[4, 6, 6, 10], [30, 6, 32, 10], [8, 12, 10, 16]]);
    const sel = belowCrop(headPart, extra, 6);
    const selPx = Array.from(sel.data).reduce((a, b) => a + b, 0);
    const front = newMask(bw, bh);
    for (let y = 0; y < bh; y++) front.data[y * bw + 6] = 1;
    const painting = newRaster(bw, bh);
    opaqueAt(painting, [[0, 0, bw, bh]]);
    const withSel: Raster = { width: bw, height: bh, data: new Uint8ClampedArray(headPart.data) };
    for (let p = 0; p < bw * bh; p++) if (sel.data[p] === 1) withSel.data.set(extra.data.subarray(p * 4, p * 4 + 4), p * 4);
    const rim = growRim(withSel, sel, painting, front);
    say(
      'AS11_BELOW_CROP_TAKES_WHOLE_SEEDED_COMPONENTS_AND_THE_RIM_STAYS_OFF_FRONT_PARTS',
      selPx === 8 && sel.data[6 * bw + 4] === 1 && sel.data[6 * bw + 30] === 0 && sel.data[12 * bw + 8] === 0 && rim === 9,
      `sel ${selPx} px (component A only: B at column 30 ${sel.data[6 * bw + 30] === 1 ? 'taken' : 'left'}, C below the seed rows ${sel.data[12 * bw + 8] === 1 ? 'taken' : 'left'}); rim ${rim} px`,
      'the flat fixture keeps every later part away from its rim and has one component, so the two rules it cannot see — the seed column band and the front exclusion — are held here',
    );

    // The visibility counts, in both projection rules, on the thin-strip fixture (derived in fixtures/assemble_fixture.ts).
    const strip = temp('assemble-strip');
    try {
      writeRun(join(strip, 'full'), STRIP_FULL);
      writeRun(join(strip, 'head'), FRAMED_HEAD);
      writeFileSync(join(strip, 'painting.png'), encodePngBytes(flatPainting()));
      writeFileSync(join(strip, 'config.json'), JSON.stringify(assembleConfig({ plan: STRIP_PLAN, extend: [] })));
      const input = fixtureInput(strip);
      const seen: string[] = [];
      let exact = true;
      for (const rule of PROJECT_RULES) {
        const res = assemble({ ...input, seamRule: 'near-white', projectRule: rule });
        for (const p of res.parts.parts) {
          const got: [number, number, number, number] = [p.visible_px ?? -1, p.occluded_px ?? -1, p.source_px_taken, p.visible_not_projected_px ?? -1];
          const want = STRIP_EXPECTED[rule][p.name];
          if (want === undefined || got.join(',') !== want.join(',') || (p.visible_px ?? -1) + (p.occluded_px ?? -1) !== p.opaque_px) exact = false;
          seen.push(`${rule} ${p.name} vis/occ/taken/unproj ${got.join('/')}`);
        }
      }
      const fixtureAddsUp = result.parts.parts.every((p) => (p.visible_px ?? -1) + (p.occluded_px ?? -1) === p.opaque_px && (p.visible_not_projected_px ?? Infinity) <= (p.visible_px ?? -1));
      say(
        'AS12_A_THIN_VISIBLE_STRIP_IS_UNPROJECTED_UNDER_CORE_AND_PROJECTED_UNDER_VISIBLE',
        exact && seen.length === 4 && fixtureAddsUp,
        `${seen.join('; ')}; visible + occluded = opaque on every part of both fixtures: ${fixtureAddsUp && exact}`,
        "issue #9: a part a few pixels wide has no eroded core, so under the reference's rule every visible pixel of it counts as synthesis; --project visible keeps the erosion only along a rim with a layer in front (topwear's 120 px beside the strip) and takes the rest",
      );
    } finally {
      rmSync(strip, { recursive: true, force: true });
    }

    // The identity refusals, fired by forged masks: visibilityCounts is the one place the counts are made.
    const forgePart = newRaster(4, 4);
    for (let p = 0; p < 8; p++) forgePart.data[p * 4 + 3] = 255; // rows 0..1 opaque
    const visOk = newMask(4, 4);
    for (let p = 0; p < 8; p++) visOk.data[p] = 1;
    const projOk = newMask(4, 4);
    projOk.data[0] = 1;
    const green = refusals(() => visibilityCounts('forge', forgePart, visOk, projOk));
    const visLeak = newMask(4, 4);
    visLeak.data.set(visOk.data);
    visLeak.data[12] = 1; // a transparent pixel marked visible
    const projHidden = newMask(4, 4);
    projHidden.data[0] = 1;
    projHidden.data[9] = 1; // projected, but not in the visible mask
    const leak = refusals(() => visibilityCounts('forge "leak"', forgePart, visLeak, projOk));
    const hidden = refusals(() => visibilityCounts('forge "hidden"', forgePart, visOk, projHidden));
    const leakLine = leak?.problems.find((p) => p.code === 'ASSEMBLE_COUNTS_ADD_UP');
    const hiddenLine = hidden?.problems.find((p) => p.code === 'ASSEMBLE_COUNTS_ADD_UP');
    say(
      'AS13_A_FORGED_MASK_BREAKS_A_COUNT_IDENTITY_AND_IS_REFUSED_BY_NAME',
      green === null && leakLine !== undefined && leakLine.detail.includes('visible 9 + occluded 0 = 9, opaque (alpha above 8) 8') && hiddenLine !== undefined && hiddenLine.detail.includes('1 of 2 projected pixel(s) are not visible'),
      `true masks -> ${green === null ? 'counted' : codes(green)}; a transparent pixel in the visible mask -> ${leakLine === undefined ? codes(leak) : `${leakLine.code}: ${leakLine.object} — ${leakLine.detail}`}; a projected pixel outside it -> ${hiddenLine === undefined ? codes(hidden) : `${hiddenLine.code}: ${hiddenLine.detail}`}`,
      'visible + occluded = opaque and projected within visible hold by construction; a mask that escaped its definition is a bug, so it stops the stage rather than printing a count nobody can reason about',
    );

    // Issue #25: a planted gap between two parts is listed as a hole with its box and both parts; flush parts list none.
    {
      const G = 32;
      const paint = newRaster(G, G);
      paint.data.fill(255);
      for (let y = 4; y < 28; y++) for (let x = 4; x < 28; x++) paint.data.set([...C, 255], (y * G + x) * 4);
      const part = (name: string, x0: number, y0: number, x1: number, y1: number, rgb: readonly number[], pin: ReadonlyArray<[number, number]> = []): PlacedPart => {
        const image = newRaster(x1 - x0, y1 - y0);
        for (let p = 0; p < image.width * image.height; p++) image.data.set([...rgb, 255], p * 4);
        for (const [x, y] of pin) image.data[((y - y0) * image.width + (x - x0)) * 4 + 3] = 0;
        const record = { name, from: 'full:legwear', x: x0, y: y0, w: x1 - x0, h: y1 - y0, opaque_px: 0, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
        return { record, image };
      };
      const measure = (ps: PlacedPart[]): ReturnType<typeof measureRecomposite> => measureRecomposite(recomposite(ps, G, G), paint, ps);
      // The legs [4, 15) and [17, 28) x [4, 28): the gap is columns 15..16, rows 4..27 = 2 x 24 = 48 px, and each leg's
      // column beside it (14, and 17) touches it on all 24 rows, so each borders it by 24 px; equal counts keep plan order.
      const gap = measure([part('leg_l', 4, 4, 15, 28, C), part('leg_r', 17, 4, 28, 28, C)]);
      const flush = measure([part('leg_l', 4, 4, 16, 28, C), part('leg_r', 16, 4, 28, 28, C)]);
      // Six single pixels punched out of the left leg at column 6, rows 6, 9, …, 21: seven holes; the largest five are the gap,
      // then the four topmost pinholes, each bordered by the 8 leg pixels round it.
      const pins: Array<[number, number]> = [6, 9, 12, 15, 18, 21].map((y) => [6, y]);
      const pinned = measure([part('leg_l', 4, 4, 15, 28, C, pins), part('leg_r', 17, 4, 28, 28, C)]);
      // A 4x4 patch in a wrong colour over the right leg: covered, and more than 40 off — blue in the map, not a hole.
      const patched = [part('leg_l', 4, 4, 15, 28, C), part('leg_r', 17, 4, 28, 28, C), part('patch', 20, 8, 24, 12, [250, 250, 250])];
      const withPatch = measure(patched);
      const map = recompositeErrorMap(recomposite(patched, G, G), paint, patched);
      const count = (rgb: readonly number[]): number => {
        let n = 0;
        for (let p = 0; p < G * G; p++) if (map.data[p * 4] === rgb[0] && map.data[p * 4 + 1] === rgb[1] && map.data[p * 4 + 2] === rgb[2]) n++;
        return n;
      };
      // luma of C = trunc((299*100 + 587*60 + 114*40 + 500) / 1000) = 70 -> 192 + 17 = 209; of white 255 -> 192 + 63 = 255.
      const hole = gap.holes[0];
      const listedPins = pinned.holes.slice(1).map((h) => `${h.x},${h.y} ${h.px}:${h.borders.map((b) => `${b.part}${b.px}`).join('')}`);
      const lines = holeLines(gap);
      say(
        'AS14_A_PLANTED_GAP_IS_LISTED_WITH_ITS_BOX_AND_BOTH_PARTS_AND_FLUSH_PARTS_LIST_NONE',
        gap.uncoveredErrorPx === 48 &&
          gap.holeCount === 1 &&
          JSON.stringify(hole) === JSON.stringify({ px: 48, x: 15, y: 4, w: 2, h: 24, borders: [{ part: 'leg_l', px: 24 }, { part: 'leg_r', px: 24 }] }) &&
          lines.join('|') === 'uncovered holes (8-connected): 1|  uncovered hole 1: 48 px at 15,4 2x24 (between "leg_l" 24 px, "leg_r" 24 px)' &&
          flush.uncoveredErrorPx === 0 &&
          flush.holeCount === 0 &&
          flush.holes.length === 0 &&
          pinned.holeCount === 7 &&
          pinned.holes.length === HOLES_LISTED &&
          pinned.uncoveredErrorPx === 54 &&
          pinned.holes[0].px === 48 &&
          listedPins.join(' ') === '6,6 1:leg_l8 6,9 1:leg_l8 6,12 1:leg_l8 6,15 1:leg_l8' &&
          withPatch.errorPx === 48 + 16 &&
          withPatch.uncoveredErrorPx === 48 &&
          withPatch.holeCount === 1 &&
          count(MAP_UNCOVERED) === 48 &&
          count(MAP_MISMATCHED) === 16 &&
          count([209, 209, 209]) === 24 * 24 - 48 - 16 &&
          count([255, 255, 255]) === G * G - 24 * 24 &&
          map.data.every((v, i) => i % 4 !== 3 || v === 255),
        `gap: ${lines.join(' / ')}; flush: ${flush.holeCount} hole(s), ${flush.uncoveredErrorPx} uncovered px; six pinholes: ${pinned.holeCount} holes, ${pinned.holes.length} listed, then ${listedPins.join(', ')}; a wrong-colour patch: error ${withPatch.errorPx}, uncovered ${withPatch.uncoveredErrorPx}; map red ${count(MAP_UNCOVERED)}, blue ${count(MAP_MISMATCHED)}, figure grey 209 ${count([209, 209, 209])}, page 255 ${count([255, 255, 255])}`,
        "issue #25: See-through split a skirt into two legs, and the space between them was in no layer; the count said 7671 and nothing said where. The box, the two parts and the red in the map are the where — and a fixture with no gap must list nothing, or the list is noise",
      );
    }

    // Issue #119: a part's fringe below CORE_ALPHA, in a colour the painting does not hold, over a part beneath that holds
    // the pixel in the painting's colour. The issue's reproduction: two 8x4 parts on an 8x4 rig, the painting beige
    // everywhere; "sleeve" drawn first, beige at alpha 255; "body" drawn second, beige at 255 in columns 0..4 and a red
    // fringe (109, 12, 24) at alpha 235 in column 5. By hand (float composite on white, a = 235/255 = 0.92157): column 5
    // composites to 224 x 0.07843 + 109 x 0.92157 = 118.0, 197 x 0.07843 + 12 x 0.92157 = 26.5, 183 x 0.07843 + 24 x 0.92157
    // = 36.5, so it differs from the painting by 170.5 in green, over SEAM_LIMIT (60); the top cover's alpha 235 is under
    // CORE_ALPHA (250), so the seam override cannot act; the sleeve holds the pixel at 255 in exactly the painting's colour.
    // The rule clears the four column-5 pixels of "body" (one per row), held by "sleeve", and column 5 then composites to
    // the sleeve's beige exactly.
    {
      type RGBA = readonly [number, number, number, number];
      const FW = 8;
      const FH = 4;
      const BEIGE = [224, 197, 183] as const;
      const RED = [109, 12, 24] as const;
      const fill = (f: (x: number) => RGBA): Raster => {
        const r = newRaster(FW, FH);
        for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) r.data.set(f(x), (y * FW + x) * 4);
        return r;
      };
      const rec = (name: string): PartRecord => ({ name, from: 'full:topwear', x: 0, y: 0, w: FW, h: FH, opaque_px: 0, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 });
      const beigePainting = fill(() => [...BEIGE, 255]);
      const everywhere = newMask(FW, FH);
      everywhere.data.fill(1);
      /** The issue's stack: an optional part beneath (`sleeve`), then `body` with `fringe` in column 5. */
      const stack = (sleeve: RGBA | null, fringe: RGBA): PlacedPart[] => {
        const body: PlacedPart = { record: rec('body'), image: fill((x) => (x < 5 ? [...BEIGE, 255] : x === 5 ? fringe : [0, 0, 0, 0])) };
        return sleeve === null ? [body] : [{ record: rec('sleeve'), image: fill(() => sleeve) }, body];
      };
      const col = (r: Raster, x: number): string => Array.from({ length: FH }, (_, y) => Array.from(r.data.subarray((y * r.width + x) * 4, (y * r.width + x) * 4 + 4)).join(',')).join(' ');
      const maxOff = (r: Raster, x: number, want: readonly number[]): number => Math.max(...Array.from({ length: FH }, (_, y) => Math.max(...[0, 1, 2].map((c) => Math.abs(r.data[(y * r.width + x) * 4 + c] - want[c])))));
      const body = (ps: PlacedPart[]): PlacedPart => ps[ps.length - 1];
      const shown = (ps: ReturnType<typeof pushBackFringe>): string => ps.map((l) => JSON.stringify(l)).join(' ');
      const runRule = (rule: SeamRule, ps: PlacedPart[], painting: Raster = beigePainting): { pushed: ReturnType<typeof pushBackFringe>; can: Raster } => {
        const sil = rule === 'silhouette' ? everywhere : null;
        const pushed = pushBackFringe(ps, painting, rule, sil);
        seamOverride(ps, painting, rule, sil);
        return { pushed, can: recomposite(ps, FW, FH) };
      };

      const as40: string[] = [];
      let ok40 = true;
      for (const rule of SEAM_RULES) {
        // The planted defect first: the seam override alone leaves the red line, as the issue measured.
        const before = stack([...BEIGE, 255], [...RED, 235]);
        seamOverride(before, beigePainting, rule, rule === 'silhouette' ? everywhere : null);
        const lineBefore = maxOff(recomposite(before, FW, FH), 5, BEIGE);
        const ps = stack([...BEIGE, 255], [...RED, 235]);
        const { pushed, can } = runRule(rule, ps);
        const off = maxOff(can, 5, BEIGE);
        ok40 &&= lineBefore > SEAM_LIMIT && JSON.stringify(pushed) === '[[],[{"part":"sleeve","px":4}]]' && col(body(ps).image, 5) === '0,0,0,0 0,0,0,0 0,0,0,0 0,0,0,0' && off === 0 && body(ps).record.seam_override_px === 0;
        as40.push(`${rule}: seam override alone leaves column 5 ${lineBefore} off; with the rule pushed ${shown(pushed)}, body column 5 ${col(body(ps).image, 5)}, recomposite column 5 ${off} off the painting`);
      }
      say(
        'AS40_A_FRINGE_IN_ANOTHER_COLOUR_OVER_A_PART_THAT_HOLDS_THE_PAINTING_IS_PUSHED_BACK',
        ok40,
        as40.join('; '),
        'issue #119: a top part\'s fringe below alpha 250 in another garment\'s colour (a scarf\'s red on the edge of a sweater layer, over the sleeve) survives the seam override, which recolours only at alpha >= 250, and draws as a red line down the sleeve; the painting shows the sleeve there, so the pixel is the sleeve\'s',
      );

      const as41: string[] = [];
      let ok41 = true;
      for (const rule of SEAM_RULES) {
        for (const [what, sleeve] of [
          ['no part beneath', null],
          ['a part beneath at alpha 249', [...BEIGE, 249]],
        ] as const) {
          const ps = stack(sleeve, [...RED, 235]);
          const sil = rule === 'silhouette' ? everywhere : null;
          const isCandidate = seamCandidates(ps, beigePainting, rule, sil).cand[5] === 1;
          const { pushed } = runRule(rule, ps);
          ok41 &&= isCandidate && pushed.every((l) => l.length === 0) && col(body(ps).image, 5) === '109,12,24,235 109,12,24,235 109,12,24,235 109,12,24,235';
          as41.push(`${rule}, ${what}: a seam candidate ${isCandidate}, pushed ${shown(pushed)}, body column 5 ${col(body(ps).image, 5).split(' ')[0]} x4`);
        }
      }
      say(
        'AS41_THE_SAME_FRINGE_WITH_NO_PART_HOLDING_THE_PIXEL_BENEATH_IS_KEPT',
        ok41,
        as41.join('; '),
        'with nothing at alpha >= 250 beneath (the figure\'s outline over the page, or a part beneath that is itself fringe) clearing the pixel would leave nothing to draw it; the fringe stays, and the pixel is still a seam candidate, so it is the holder test that keeps it',
      );

      const as42: string[] = [];
      let ok42 = true;
      for (const rule of SEAM_RULES) {
        const ps = stack([...BEIGE, 255], [...RED, 250]);
        const { pushed, can } = runRule(rule, ps);
        ok42 &&= pushed.every((l) => l.length === 0) && body(ps).record.seam_override_px === 4 && col(body(ps).image, 5) === '224,197,183,250 224,197,183,250 224,197,183,250 224,197,183,250' && maxOff(can, 5, BEIGE) <= 1;
        as42.push(`${rule}: pushed ${shown(pushed)}, body seam_override_px ${body(ps).record.seam_override_px}, body column 5 ${col(body(ps).image, 5).split(' ')[0]} x4`);
      }
      say(
        'AS42_A_RED_PIXEL_AT_ALPHA_250_IS_THE_SEAM_OVERRIDE_S_AS_BEFORE',
        ok42,
        as42.join('; '),
        'the rule acts only where the seam override cannot (alpha below CORE_ALPHA); at alpha 250 the pixel is recoloured to the painting in the top part with its alpha kept, which is the reference\'s rule, unchanged',
      );

      const as43: string[] = [];
      let ok43 = true;
      for (const rule of SEAM_RULES) {
        // A navy part beneath, 194 off the beige painting: the painting does not show it there, so nothing is pushed back.
        const ps = stack([30, 40, 90, 255], [...RED, 235]);
        const sil = rule === 'silhouette' ? everywhere : null;
        const isCandidate = seamCandidates(ps, beigePainting, rule, sil).cand[5] === 1;
        const { pushed } = runRule(rule, ps);
        ok43 &&= isCandidate && pushed.every((l) => l.length === 0) && col(body(ps).image, 5).startsWith('109,12,24,235 ');
        as43.push(`${rule}: a navy holder 194 off the painting, a seam candidate ${isCandidate}, pushed ${shown(pushed)}`);
      }
      say(
        'AS43_A_FRINGE_OVER_A_HOLDER_THE_PAINTING_DOES_NOT_SHOW_IS_KEPT',
        ok43,
        as43.join('; '),
        'a fringe that is too faint rather than the wrong colour (an earring\'s edge over hair, where the painting shows the earring) would, if cleared, hand the pixel to a holder in the wrong colour, which the seam override then paints with the front part\'s colour; the holder\'s own colour must be within SEAM_LIMIT of the painting',
      );

      const as44: string[] = [];
      let ok44 = true;
      for (const rule of SEAM_RULES) {
        // Column 5 of the painting is (190, 160, 150); a fringe (180, 150, 140) at 235 over the beige sleeve composites to
        // 183.5, 153.7, 143.4 by hand — within SEAM_LIMIT, so no candidate; the holder is 37 off, within it too.
        const edge = fill((x) => (x === 5 ? [190, 160, 150, 255] : [...BEIGE, 255]));
        const ps = stack([...BEIGE, 255], [180, 150, 140, 235]);
        const { pushed } = runRule(rule, ps, edge);
        ok44 &&= pushed.every((l) => l.length === 0) && col(body(ps).image, 5).startsWith('180,150,140,235 ');
        as44.push(`${rule}: an anti-aliased edge that composites to the painting, pushed ${shown(pushed)}, body column 5 ${col(body(ps).image, 5).split(' ')[0]} x4`);
      }
      say(
        'AS44_A_FRINGE_THAT_COMPOSITES_TO_THE_PAINTING_IS_KEPT',
        ok44,
        as44.join('; '),
        'an anti-aliased edge whose stack is within SEAM_LIMIT of the painting is the painting\'s own edge: clearing it would harden every outline between two parts',
      );

      // The stage, on generated runs (k = 1, every resample the identity; derivation in the comment): a full-run sleeve
      // "handwear-l" [10, 20) x [10, 40) and a "topwear" [20, 40) x [10, 40), both C on the flat C painting, and topwear
      // carries a fringe column at x = 19 over the sleeve, teal (20, 200, 200) at alpha 235. Column 19 composites to
      // 100 x 0.07843 + 20 x 0.92157 = 26.3 in red, 73.7 off C (40 is the painting's least channel, so near-white admits
      // it); the sleeve holds it at 255 in C. So topwear's 30 fringe pixels are pushed back, held by handwear_l; topwear is
      // left [20, 40) x [10, 40) = 600 px, box 20,10 20x30; the recomposite's error pixels are the uncovered page alone,
      // 64 x 64 - 300 - 600 = 3,196. The twin without the sleeve keeps the fringe: 630 px, box 19,10 21x30, no field.
      const stage = temp('assemble-fringe');
      try {
        const TEAL = [20, 200, 200] as const;
        const full: Parameters<typeof writeRun>[1] = [
          { name: 'handwear-l', depth: 0.6, rects: [{ x0: 10, y0: 10, x1: 20, y1: 40, colour: C }] },
          { name: 'topwear', depth: 0.5, rects: [{ x0: 20, y0: 10, x1: 40, y1: 40, colour: C }, { x0: 19, y0: 10, x1: 20, y1: 40, colour: [...TEAL] }] },
        ];
        const runOf = (plan: Array<[string, 'full' | 'head', string]>, label: string): { r: ReturnType<typeof assemble>; lines: string[] } => {
          const dir = join(stage, label);
          writeRun(join(dir, 'full'), full);
          // writeRun paints opaque rectangles; the fringe column is column 0 of topwear's PNG (its box starts at x 19).
          const png = join(dir, 'full', 'parts', 'topwear.png');
          const t = readPng(png);
          for (let y = 0; y < t.height; y++) t.data[(y * t.width) * 4 + 3] = 235;
          writeFileSync(png, encodePngBytes(t));
          writeRun(join(dir, 'head'), FRAMED_HEAD);
          writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
          writeFileSync(join(dir, 'config.json'), JSON.stringify(assembleConfig({ plan, extend: [] })));
          // The stage as the CLI runs it, so the printed lines are the ones an author reads.
          const lines: string[] = [];
          const out = join(dir, 'out');
          const r = assembleStage(
            { source: join(dir, 'painting.png'), full: join(dir, 'full'), head: join(dir, 'head'), config: join(dir, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
            { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
            (l) => lines.push(l),
          );
          return { r, lines };
        };
        // A refusal or a throw inside the stage is reported on both lines rather than crashing the suite.
        try {
          const sleeveRun = runOf([['handwear_l', 'full', 'handwear-l'], ['topwear', 'full', 'topwear']], 'sleeve');
          const aloneRun = runOf([['topwear', 'full', 'topwear']], 'alone');
          const withSleeve = sleeveRun.r;
          const alone = aloneRun.r;
          // The fringe line sits between the part lines and the pixel totals.
          const legacyLines817 = sleeveRun.lines.filter(l => !l.startsWith('  provenance') && !l.startsWith('  ownership:'));
          const printed = legacyLines817.findIndex((l) => l.startsWith('  fringe pushed back: '));
          const printedAt = printed > 0 && legacyLines817[printed - 1].startsWith('  topwear ') && legacyLines817[printed + 1].startsWith('  pixels: ');
          const tw = (r: ReturnType<typeof assemble>): PartRecord => r.parts.parts.find((p) => p.name === 'topwear') as PartRecord;
          const a = tw(withSleeve);
          const b = tw(alone);
          const lines = fringeLines(withSleeve.parts.parts);
          const text = serializeParts(withSleeve.parts);
          say(
            'AS45_THE_STAGE_PUSHES_A_PLANTED_FRINGE_BACK_RECORDS_IT_AND_PRINTS_IT',
            JSON.stringify(a.fringe_pushed_back) === '[{"part":"handwear_l","px":30}]' &&
              a.opaque_px === 600 &&
              a.visible_px === 600 &&
              [a.x, a.y, a.w, a.h].join(',') === '20,10,20,30' &&
              withSleeve.figures.errorPx === 3196 &&
              withSleeve.figures.uncoveredErrorPx === 3196 &&
              lines.join('|') === '  fringe pushed back: "topwear" 30 px, where the painting shows "handwear_l" 30 px' &&
              text.includes('"fringe_pushed_back": [\n        {\n          "part": "handwear_l",\n          "px": 30\n        }\n      ]') &&
              b.fringe_pushed_back === undefined &&
              b.opaque_px === 630 &&
              [b.x, b.y, b.w, b.h].join(',') === '19,10,21,30' &&
              fringeLines(alone.parts.parts).length === 0 &&
              printedAt &&
              legacyLines817[printed] === lines[0] &&
              !aloneRun.lines.some((l) => l.includes('fringe pushed back')) &&
              !serializeParts(alone.parts).includes('fringe_pushed_back'),
            `with the sleeve: topwear ${JSON.stringify(a.fringe_pushed_back)}, opaque ${a.opaque_px}, visible ${a.visible_px}, box ${a.x},${a.y} ${a.w}x${a.h}, error px ${withSleeve.figures.errorPx}, uncovered ${withSleeve.figures.uncoveredErrorPx}; line ${lines.join(' | ') || 'none'}, printed by the stage ${printed < 0 ? 'NOWHERE' : printedAt ? 'between the part lines and the totals' : `at line ${printed}`}; alone: field ${b.fringe_pushed_back === undefined ? 'absent' : 'WRITTEN'}, opaque ${b.opaque_px}, box ${b.x},${b.y} ${b.w}x${b.h}, ${fringeLines(alone.parts.parts).length} line(s)`,
            'the counts in parts.json are taken after the rule, so opaque_px is the written PNG\'s; the author reads what was cleared, from which part and by which holder, on the assemble line and in the record, and a stack the rule did not touch prints and writes what it did before',
          );

          // The record reads back, and a malformed field is refused by name.
          const pj = join(stage, 'sleeve', 'out', 'roundtrip.json');
          writeParts(pj, withSleeve.parts);
          const back = serializeParts(readParts(pj)) === text;
          const plant = (edit: (p: Record<string, unknown>) => void): string => {
            const raw = JSON.parse(text) as { parts: Array<Record<string, unknown>> };
            edit(raw.parts.find((p) => p.name === 'topwear') as Record<string, unknown>);
            const f = join(stage, 'sleeve', 'out', 'planted.json');
            writeFileSync(f, JSON.stringify(raw));
            const err = refusals(() => readParts(f));
            return err === null ? 'read' : err.problems.map((q) => q.code).join(',');
          };
          const zero = plant((p) => (p.fringe_pushed_back = [{ part: 'handwear_l', px: 0 }]));
          const empty = plant((p) => (p.fringe_pushed_back = []));
          const self = plant((p) => (p.fringe_pushed_back = [{ part: 'topwear', px: 3 }]));
          const ghost = plant((p) => (p.fringe_pushed_back = [{ part: 'wings', px: 3 }]));
          say(
            'AS46_THE_FRINGE_RECORD_READS_BACK_AND_A_MALFORMED_ONE_IS_REFUSED_BY_NAME',
            back && zero === 'PARTS_FIELD_TYPE' && empty === 'PARTS_FIELD_TYPE' && self === 'PARTS_FIELD_TYPE' && ghost === 'PARTS_FROM_KNOWN',
            `round trip identical: ${back}; px 0 -> ${zero}; an empty list -> ${empty}; the part itself as holder -> ${self}; a holder no part is -> ${ghost}`,
            'a field absent when empty must still be refused when present and wrong, or a hand-edited record could claim a holder that is not in the file',
          );
        } catch (err) {
          const why = `the stage threw: ${(err as Error).message.split('\n')[0]}`;
          say('AS45_THE_STAGE_PUSHES_A_PLANTED_FRINGE_BACK_RECORDS_IT_AND_PRINTS_IT', false, why, 'the stage must assemble the planted fringe green');
          say('AS46_THE_FRINGE_RECORD_READS_BACK_AND_A_MALFORMED_ONE_IS_REFUSED_BY_NAME', false, `not measured: ${why}`, 'the record AS45 writes is the one read back here');
        }
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }

      // keepArtWhole, by hand, on a 10x4 rig, the painting beige, "sleeve" beige at 255 everywhere (the holder). "body":
      // columns 0..3 beige at 255; column 4 the red fringe at 235 (pushed, as in AS40); (5, 0) beige at 100, joined to the
      // body only through (4, 0); (5, 2) and (6, 2) beige at 255, joined only through (4, 2). The clearing of column 4
      // leaves three islands: the body, a crumb (5, 0) — below 250 and held — and an opaque piece (5..6, 2). The crumb is
      // cleared and counted against the sleeve; (4, 2), the cleared pixel beside the opaque piece, is put back red. So
      // body pushes (4, 0), (4, 1), (4, 3) and (5, 0) = 4 px held by "sleeve", keeps (4, 2) at 235, and is one island.
      const KW = 10;
      const kfill = (f: (x: number, y: number) => RGBA): Raster => {
        const r = newRaster(KW, FH);
        for (let y = 0; y < FH; y++) for (let x = 0; x < KW; x++) r.data.set(f(x, y), (y * KW + x) * 4);
        return r;
      };
      const krec = (name: string): PartRecord => ({ ...rec(name), w: KW });
      const islands = (r: Raster): number => {
        const m = newMask(r.width, r.height);
        for (let q = 0; q < r.width * r.height; q++) if (r.data[q * 4 + 3] > 8) m.data[q] = 1;
        return connectedComponents(m, 4).count - 1;
      };
      const kbody = (): Raster =>
        kfill((x, y) => (x < 4 ? [...BEIGE, 255] : x === 4 ? [...RED, 235] : x === 5 && y === 0 ? [...BEIGE, 100] : (x === 5 || x === 6) && y === 2 ? [...BEIGE, 255] : [0, 0, 0, 0]));
      const kstack: PlacedPart[] = [
        { record: krec('sleeve'), image: kfill(() => [...BEIGE, 255]) },
        { record: krec('body'), image: kbody() },
      ];
      const kpaint = kfill(() => [...BEIGE, 255]);
      const islandsBefore = islands(kbody());
      const restored817: number[] = [];
      const kpushed = pushBackFringe(kstack, kpaint, 'near-white', null, null, null, null, (i, p) => { if (i === 1) restored817.push(p); });
      const ki = kstack[1].image;
      const restoreWriters817 = new Int32Array(KW * FH);
      for (const p of restored817) restoreWriters817[p] = AW817.fringeRestore;
      const restoredValue817 = pixelProvenance(ki, 0, 0, KW, restoreWriters817, [], 0, kbody());
      say('AS817_REAL_FRINGE_RESTORE_HOOK_AND_FINAL_VALUE_PRIORITY',
        restored817.join(',') === '24' && restoredValue817.unchanged_layer_px === 19 && restoredValue817.automatic_px === 0,
        `actual restored rig pixels ${restored817.join(',')}; final value ${JSON.stringify(restoredValue817)}`,
        'AS47 restores the bridge (4,2), index 24; it equals the original own layer, so the value partition remains unchanged while the real restore hook is observed');
      const ka = (x: number, y: number): number => ki.data[(y * KW + x) * 4 + 3];
      say(
        'AS47_A_PUSH_BACK_CLEARS_THE_CRUMB_IT_CUTS_OFF_AND_PUTS_BACK_THE_BRIDGE_TO_OPAQUE_ART',
        JSON.stringify(kpushed) === '[[],[{"part":"sleeve","px":4}]]' && islandsBefore === 1 && islands(ki) === 1 && [ka(4, 0), ka(4, 1), ka(4, 2), ka(4, 3), ka(5, 0), ka(5, 2), ka(6, 2)].join(',') === '0,0,235,0,0,255,255',
        `pushed ${shown(kpushed)}; body islands ${islandsBefore} -> ${islands(ki)}; alpha at (4,0) (4,1) (4,2) (4,3) (5,0) (5,2) (6,2): ${[ka(4, 0), ka(4, 1), ka(4, 2), ka(4, 3), ka(5, 0), ka(5, 2), ka(6, 2)].join(', ')}`,
        'a fringe cleared along a long edge strands a crumb wherever the edge was two pixels wide, and the contour mesher refuses a part with a second island (CONTOUR_ONE_ISLAND); on demo the clearing cut a 7 px piece of opaque art off sleeves. A crumb is the same fringe and goes; opaque art is never cut off its part',
      );

      // Issue #791: pairs a turn moves relative to each other — different turn roles or carriers, or a physics chain
      // over another part — keep the upper part's fringe and do not bake the upper part's composite colour onto the
      // lower part, while still pairs (neither in turn, or both "unit" bound to the same bone) keep the current rule.
      const turnStage = temp('assemble-turn-seams');
      try {
        const TEAL = [20, 200, 200] as const;
        const Z791 = [100, 60, 250] as const;
        const painting791 = flatPainting();
        const full791: Parameters<typeof writeRun>[1] = [
          { name: 'handwear-l', depth: 0.6, rects: [{ x0: 10, y0: 35, x1: 20, y1: 55, colour: C }] },
          { name: 'topwear', depth: 0.5, rects: [{ x0: 20, y0: 35, x1: 40, y1: 55, colour: C }, { x0: 19, y0: 35, x1: 20, y1: 55, colour: [...TEAL] }] },
        ];
        const head791: Parameters<typeof writeRun>[1] = [
          ...FRAMED_HEAD.filter((l) => l.name !== 'face' && l.name !== 'front hair' && l.name !== 'eyewhite-r' && l.name !== 'eyelash-r'),
          { name: 'face', depth: 0.4, rects: [{ x0: 10, y0: 10, x1: 30, y1: 30, colour: C }, { x0: 18, y0: 10, x1: 19, y1: 20, colour: [...Z791] }] },
          { name: 'eyewhite-r', depth: 0.35, rects: [{ x0: 32, y0: 10, x1: 42, y1: 20, colour: C }] },
          { name: 'eyelash-r', depth: 0.32, rects: [{ x0: 36, y0: 10, x1: 45, y1: 20, colour: C }, { x0: 35, y0: 10, x1: 36, y1: 20, colour: [...TEAL] }] },
          { name: 'front hair', depth: 0.25, rects: [{ x0: 20, y0: 10, x1: 30, y1: 30, colour: C }, { x0: 19, y0: 10, x1: 20, y1: 20, colour: C }, { x0: 19, y0: 20, x1: 20, y1: 30, colour: [...TEAL] }] },
        ];
        const plan791: Array<[string, 'full' | 'head', string]> = [
          ['handwear_l', 'full', 'handwear-l'],
          ['topwear', 'full', 'topwear'],
          ['face', 'head', 'face'],
          ['eyewhite_r', 'head', 'eyewhite-r'],
          ['lash_r', 'head', 'eyelash-r'],
          ['hair_front', 'head', 'front hair'],
        ];
        const runTurnCase = (label: string, extraCfg: Record<string, unknown>): ReturnType<typeof assemble> => {
          const d = join(turnStage, label);
          writeRun(join(d, 'full'), full791);
          const twPng = join(d, 'full', 'parts', 'topwear.png');
          const twImg = readPng(twPng);
          for (let y = 0; y < twImg.height; y++) twImg.data[y * twImg.width * 4 + 3] = 235;
          writeFileSync(twPng, encodePngBytes(twImg));
          writeRun(join(d, 'head'), head791);
          const lashPng = join(d, 'head', 'parts', 'eyelash-r.png');
          const lashImg = readPng(lashPng);
          for (let y = 0; y < lashImg.height; y++) lashImg.data[y * lashImg.width * 4 + 3] = 235;
          writeFileSync(lashPng, encodePngBytes(lashImg));
          const hfPng = join(d, 'head', 'parts', 'front hair.png');
          const hfImg = readPng(hfPng);
          for (let y = 10; y < hfImg.height; y++) hfImg.data[y * hfImg.width * 4 + 3] = 235;
          writeFileSync(hfPng, encodePngBytes(hfImg));
          writeFileSync(join(d, 'painting.png'), encodePngBytes(painting791));
          const cfg = {
            ...assembleConfig({ plan: plan791, extend: [] }),
            seethrough: { resolution: RESOLUTION, steps: 1, seed: 0, offload: false, head_box: [0, 0, SOURCE_SIDE, SOURCE_SIDE] },
            ...extraCfg,
          };
          writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
          const out = join(d, 'out');
          return assembleStage(
            { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
            { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
            () => {},
          );
        };
        const noTurn791 = runTurnCase('no-turn', {});
        const withTurn791 = runTurnCase('with-turn', {
          bones: [
            { name: 'head', parent: 'root', at: [20, 20] },
            { name: 'eye_r', parent: 'head', at: [38, 15] },
            { chain: 'bang', parent: 'head', points: [[20, 12], [20, 20]], tip: [20, 28] },
          ],
          regions: {
            handwear_l: 'root',
            topwear: 'root',
            face: 'head',
            eyewhite_r: 'eye_r',
            lash_r: 'eye_r',
          },
          meshes: {
            hair_front: { grid: 8, r: 4, segments: ['bang'] },
          },
          constraints: [{ type: 'physics', name: 'bang0_phys', bone: 'bang0', rotate: 1, strength: 50 }],
          turn: {
            pivot: 55,
            roles: {
              face: 'surface',
              eyewhite_r: 'unit',
              lash_r: 'unit',
              hair_front: 'unit',
            },
          },
        });
        const incompleteTurn791 = runTurnCase('incomplete-turn', {
          bones: [
            { name: 'head', parent: 'root', at: [20, 20] },
            { name: 'eye_r', parent: 'head', at: [38, 15] },
          ],
          regions: {
            handwear_l: 'root',
            topwear: 'root',
            face: 'head',
            eyewhite_r: 'eye_r',
            lash_r: 'eye_r',
          },
          meshes: {
            hair_front: {},
          },
          turn: {
            pivot: 55,
            roles: {
              face: 'surface',
              eyewhite_r: 'unit',
              lash_r: 'unit',
              hair_front: 'unit',
            },
          },
        });
        const partRec = (r: ReturnType<typeof assemble>, name: string): PartRecord =>
          r.parts.parts.find((p) => p.name === name) as PartRecord;
        const faceBefore = partRec(noTurn791, 'face');
        const hfBefore = partRec(noTurn791, 'hair_front');
        const lashBefore = partRec(noTurn791, 'lash_r');
        const twBefore = partRec(noTurn791, 'topwear');
        const faceAfter = partRec(withTurn791, 'face');
        const hfAfter = partRec(withTurn791, 'hair_front');
        const lashAfter = partRec(withTurn791, 'lash_r');
        const twAfter = partRec(withTurn791, 'topwear');
        const hfIncomplete = partRec(incompleteTurn791, 'hair_front');
        const faceIncomplete = partRec(incompleteTurn791, 'face');
        const faceImgBefore = noTurn791.images.find((p) => p.record.name === 'face') as PlacedPart;
        const faceImgAfter = withTurn791.images.find((p) => p.record.name === 'face') as PlacedPart;
        const pxAt = (p: PlacedPart, rx: number, ry: number): string => {
          const i = ((ry - p.record.y) * p.record.w + (rx - p.record.x)) * 4;
          return `${p.image.data[i]},${p.image.data[i + 1]},${p.image.data[i + 2]},${p.image.data[i + 3]}`;
        };
        say(
          'AS258_TURN_MOVING_PAIRS_KEEP_FRINGE_AND_UNBAKED_SEAM_WHILE_STILL_PAIRS_ARE_UNCHANGED',
          JSON.stringify(hfBefore.fringe_pushed_back) === '[{"part":"face","px":10}]' &&
            faceBefore.seam_override_px === 10 &&
            pxAt(faceImgBefore, 18, 15) === '100,60,40,255' &&
            hfAfter.fringe_pushed_back === undefined &&
            hfAfter.opaque_px === hfBefore.opaque_px + 10 &&
            faceAfter.seam_override_px === 0 &&
            pxAt(faceImgAfter, 18, 15) === '100,60,250,255' &&
            hfIncomplete.fringe_pushed_back === undefined &&
            faceIncomplete.seam_override_px === 0 &&
            JSON.stringify(lashBefore.fringe_pushed_back) === '[{"part":"eyewhite_r","px":10}]' &&
            JSON.stringify(lashAfter.fringe_pushed_back) === '[{"part":"eyewhite_r","px":10}]' &&
            JSON.stringify(twBefore.fringe_pushed_back) === '[{"part":"handwear_l","px":20}]' &&
            JSON.stringify(twAfter.fringe_pushed_back) === '[{"part":"handwear_l","px":20}]',
          `before turn: hair_front fringe_pushed_back=${JSON.stringify(hfBefore.fringe_pushed_back)}, face seam_override_px=${faceBefore.seam_override_px} (pixel 18,15 ${pxAt(faceImgBefore, 18, 15)}); with turn: hair_front fringe_pushed_back=${JSON.stringify(hfAfter.fringe_pushed_back ?? null)} (opaque_px ${hfBefore.opaque_px} -> ${hfAfter.opaque_px}), face seam_override_px=${faceAfter.seam_override_px} (pixel 18,15 ${pxAt(faceImgAfter, 18, 15)}); incomplete mesh={}: hair_front fringe_pushed_back=${JSON.stringify(hfIncomplete.fringe_pushed_back ?? null)}, face seam_override_px=${faceIncomplete.seam_override_px}; still pairs lash_r=${JSON.stringify(lashAfter.fringe_pushed_back)}, topwear=${JSON.stringify(twAfter.fringe_pushed_back)}`,
          'issue #791: when a turn moves two parts relative to each other (surface vs unit/physics), clearing the upper fringe carves a gap and baking the upper composite colour into the lower part leaves dark streaks when the parts slide apart; still pairs keep the still-stack cleanup',
        );
      } finally {
        rmSync(turnStage, { recursive: true, force: true });
      }
    }

    // Issue #170: assemble.cuts. AS48 holds the polygon rule to hand-counted pixels; AS49–AS52 run the stage on one
    // full-run fixture: "handwear-l" opaque over [2, 12) x [10, 40) and "topwear" over [20, 40) x [10, 40), both colour C
    // at 255 on the flat painting, the head run FRAMED_HEAD; the rig is the 64x64 painting at scale 1, so a rig pixel is
    // a run pixel and topwear is 20 x 30 = 600 opaque px.
    //
    // AS48, by hand. The L [[0,0],[4,0],[4,2],[2,2],[2,4],[0,4]] on a 6x6 grid: rows 0 and 1 cross at 0 and 4, so
    // centres x + 0.5 in (0, 4) = x 0..3; rows 2 and 3 cross at 0 and 2 = x 0..1: 8 + 4 = 12 px. The triangle
    // [[0,0],[4,0],[0,4]] holds a centre where (x + 0.5) + (y + 0.5) < 4, x + y < 3: (0,0) (1,0) (2,0) (0,1) (1,1) (0,2),
    // 6 px; the centres (0.5, 3.5), (1.5, 2.5), (2.5, 1.5), (3.5, 0.5) lie ON the hypotenuse and are outside. A polygon
    // reaching past the grid, [[2,0],[9,0],[9,9],[2,9]] on the 6x6 grid, is clipped to it: x 2..5, every row, 24 px.
    const maskSet = (m: { width: number; data: Uint8Array }): string => {
      const out: string[] = [];
      for (let q = 0; q < m.data.length; q++) if (m.data[q] === 1) out.push(`${q % m.width},${Math.floor(q / m.width)}`);
      return out.join(' ');
    };
    const ell = pixelsInPolygon([[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]], 6, 6);
    const tri = pixelsInPolygon([[0, 0], [4, 0], [0, 4]], 6, 6);
    const past = pixelsInPolygon([[2, 0], [9, 0], [9, 9], [2, 9]], 6, 6);
    const ellWant = '0,0 1,0 2,0 3,0 0,1 1,1 2,1 3,1 0,2 1,2 0,3 1,3';
    const triWant = '0,0 1,0 2,0 0,1 1,1 0,2';
    const pastN = past.data.reduce((a, v) => a + v, 0);
    say(
      'AS48_A_CUT_POLYGON_HOLDS_THE_PIXELS_WHOSE_CENTRES_IT_HOLDS_EVEN_ODD_AND_AN_EDGE_THROUGH_A_CENTRE_LEAVES_IT_OUT',
      maskSet(ell) === ellWant && maskSet(tri) === triWant && pastN === 24 && maskSet(past).split(' ').every((p) => Number(p.split(',')[0]) >= 2),
      `L -> ${maskSet(ell)} (by hand ${ellWant}); triangle -> ${maskSet(tri)} (by hand ${triWant}); a polygon past the 6x6 grid -> ${pastN} px (by hand 24)`,
      'the cut is geometry the author states in rig pixels, so which pixel it takes must follow from the numbers alone: the centre rule, the even-odd rule on a concave outline, a centre exactly on an edge (outside) and a polygon past the rig (clipped) are each one line a plausible rasteriser gets wrong',
    );

    const cutStage = temp('assemble-cut');
    try {
      const cutFull: Parameters<typeof writeRun>[1] = [
        { name: 'handwear-l', depth: 0.6, rects: [{ x0: 2, y0: 10, x1: 12, y1: 40, colour: C }] },
        { name: 'topwear', depth: 0.5, rects: [{ x0: 20, y0: 10, x1: 40, y1: 40, colour: C }] },
      ];
      const cutPlan: Array<[string, 'full' | 'head', string]> = [['handwear_l', 'full', 'handwear-l'], ['topwear', 'full', 'topwear']];
      const runCut = (label: string, cuts: Array<Record<string, unknown>>, files: Record<string, Uint8Array> = {}): { r: ReturnType<typeof assemble>; lines: string[]; out: string } => {
        const d = join(cutStage, label);
        writeRun(join(d, 'full'), cutFull);
        for (const [name, bytes] of Object.entries(files)) writeFileSync(join(d, name), bytes);
        writeRun(join(d, 'head'), FRAMED_HEAD);
        writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
        const cfg = assembleConfig({ plan: cutPlan, extend: [] });
        if (cuts.length > 0) (cfg.assemble as Record<string, unknown>).cuts = cuts;
        writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
        const lines: string[] = [];
        const out = join(d, 'out');
        const r = assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        );
        return { r, lines, out };
      };
      // The triangle [[20,10],[40,10],[20,30]] takes the centres with (x + 0.5) + (y + 0.5) < 50 inside topwear's box:
      // u = x - 20, v = y - 10, u + v < 19, so for u = 0..18 the rows v = 0..18 - u — 19 + 18 + … + 1 = 190 px, box
      // 20,10 19x19. The square [[36,36],[40,36],[40,40],[36,40]] takes x 36..39, y 36..39 = 16 px (u + v >= 32 there,
      // so it shares no pixel with the triangle). topwear keeps 600 - 190 - 16 = 394, its box still 20,10 20x30 ((39, 10)
      // and (20, 39) are kept). "tie" is drawn {before: "handwear_l"}, "knot" "front": tie, handwear_l, topwear, knot.
      const TIE = { from: 'topwear', into: 'tie', polygon: [[20, 10], [40, 10], [20, 30]], draw: { before: 'handwear_l' }, overlap: 0 };
      const KNOT = { from: 'topwear', into: 'knot', polygon: [[36, 36], [40, 36], [40, 40], [36, 40]], draw: 'front', overlap: 0 };
      try {
        const whole = runCut('whole', []);
        const split = runCut('split', [TIE, KNOT]);
        const rec = (r: ReturnType<typeof assemble>, n: string): PartRecord => r.parts.parts.find((p) => p.name === n) as PartRecord;
        const order = split.r.parts.parts.map((p) => p.name).join(', ');
        const [tw, tie, knot, w] = [rec(split.r, 'topwear'), rec(split.r, 'tie'), rec(split.r, 'knot'), rec(whole.r, 'topwear')];
        // Every count is split by where the pixel lies, so the three pieces add up to the uncut part, field by field.
        const fields = ['opaque_px', 'visible_px', 'occluded_px', 'projected_core_px', 'source_px_taken', 'visible_not_projected_px', 'refused_drift_px', 'merged_px', 'seam_override_px'] as const;
        const unsplit = fields.filter((k) => (tw[k] ?? 0) + (tie[k] ?? 0) + (knot[k] ?? 0) !== (w[k] ?? 0));
        const line = split.lines.find((l) => l.startsWith('  cut: '));
        const lineWant = '  cut: "topwear" opaque 600 = "topwear" 394 + "tie" 190 + "knot" 16; band 0 px held by both';
        const at = split.lines.indexOf(line ?? '');
        const sameHand = JSON.stringify(rec(split.r, 'handwear_l')) === JSON.stringify(rec(whole.r, 'handwear_l'));
        const sameStack = figuresLine(split.r.figures) === figuresLine(whole.r.figures) && split.lines.find((l) => l.startsWith('  pixels: ')) === whole.lines.find((l) => l.startsWith('  pixels: '));
        say(
          'AS49_A_CUT_TAKES_ITS_POLYGON_S_PIXELS_INTO_A_PART_OF_ITS_OWN_WITH_THE_HAND_COUNTED_SPLIT_AND_NOTHING_ELSE_MOVES',
          order === 'tie, handwear_l, topwear, knot' &&
            [tw.opaque_px, tie.opaque_px, knot.opaque_px, w.opaque_px].join(',') === '394,190,16,600' &&
            [tie.x, tie.y, tie.w, tie.h].join(',') === '20,10,19,19' && [knot.x, knot.y, knot.w, knot.h].join(',') === '36,36,4,4' && [tw.x, tw.y, tw.w, tw.h].join(',') === '20,10,20,30' &&
            tie.from === 'full:topwear' && knot.from === 'full:topwear' &&
            unsplit.length === 0 && line === lineWant && at > 0 && split.lines[at + 1].startsWith('  pixels: ') && sameHand && sameStack &&
            JSON.stringify(split.r.cuts) === '[{"from":"topwear","into":"tie","before":600,"kept":394,"taken":190,"band":0},{"from":"topwear","into":"knot","before":600,"kept":394,"taken":16,"band":0}]' &&
            whole.r.cuts.length === 0 && !whole.lines.some((l) => l.includes('cut:')),
          `parts ${order}; opaque topwear ${tw.opaque_px} + tie ${tie.opaque_px} + knot ${knot.opaque_px} vs uncut ${w.opaque_px}; boxes tie ${tie.x},${tie.y} ${tie.w}x${tie.h}, knot ${knot.x},${knot.y} ${knot.w}x${knot.h}, topwear ${tw.x},${tw.y} ${tw.w}x${tw.h}; from ${tie.from}, ${knot.from}; fields not adding up ${unsplit.join(', ') || 'none'}; line ${line ?? 'NONE'} (by hand ${lineWant}), ${at > 0 && split.lines[at + 1].startsWith('  pixels: ') ? 'just above the pixels: line' : 'misplaced'}; handwear_l record unchanged ${sameHand}; recomposite and pixel totals unchanged ${sameStack}; uncut run: ${whole.r.cuts.length} cut(s), ${whole.lines.some((l) => l.includes('cut:')) ? 'a cut line' : 'no cut line'}`,
          'a cut partitions one layer: every pixel goes to exactly one piece, so the counts add up, the stack composites to the same picture, the other parts do not move, and the piece is drawn where its draw says; without the field nothing is printed or recorded that was not before',
        );

        // The piece reads back and is a part like any other downstream: propose's config check takes it as a cut of the
        // part whose layer it shares, holds it to the attachment rule by its own name, and the rig-side readers read it.
        const set = readPartSet(split.out);
        const anchorBones = [{ name: 'anchor', parent: 'root', at: [0, 0] as [number, number] }];
        const proposal = (regions: Record<string, string>): Proposal => ({ bones: anchorBones, meshes: {}, regions, motion: { duration: 1, tracks: [] }, proposed_rig_scale: set.rigScale, notes: [] });
        const takes = refusals(() => checkProposal(set, proposal({ handwear_l: 'anchor', topwear: 'anchor', tie: 'anchor', knot: 'anchor' })));
        const loose = refusals(() => checkProposal(set, proposal({ handwear_l: 'anchor', topwear: 'anchor', tie: 'anchor' })));
        const looseLine = loose === null ? 'loads' : loose.problems.map((q) => `${q.code} ${q.object}`).join('; ');
        say(
          'AS50_THE_PIECE_READS_BACK_AND_PROPOSE_HOLDS_IT_AS_A_CUT_BY_ITS_OWN_NAME',
          set.recs.map((p) => p.name).join(',') === 'tie,handwear_l,topwear,knot' && takes === null && looseLine === 'CONFIG_PART_ATTACHED part "knot"',
          `parts.json read back: ${set.recs.map((p) => `${p.name} <- ${p.from}`).join(', ')}; every piece attached -> ${takes === null ? 'loads' : codes(takes)}; "knot" left out -> ${looseLine}`,
          'propose rebuilds a plan from parts.json to check its proposal against the loader; two parts sharing one layer would read as one layer taken twice (CONFIG_PART_UNIQUE) unless the second goes back as a cut, and then the coverage rule names the piece itself',
        );
        // Issue #230: each piece names the plan part it was cut from; no other record carries the field, and the uncut run's bytes have none.
        const marks = split.r.parts.parts.map((p) => `${p.name}:${p.cut_from ?? '-'}`).join(', ');
        const wantMarks = 'tie:topwear, handwear_l:-, topwear:-, knot:topwear';
        const uncutBytes = readFileSync(join(whole.out, 'parts.json'), 'utf8');
        const splitBytes = readFileSync(join(split.out, 'parts.json'), 'utf8');
        say(
          'AS57_A_CUT_S_PIECE_RECORDS_THE_PART_IT_WAS_CUT_FROM_AND_NO_OTHER_PART_DOES',
          marks === wantMarks && !uncutBytes.includes('cut_from') && (splitBytes.match(/"cut_from": "topwear"/g) ?? []).length === 2,
          `cut_from per part, in parts.json order: ${marks} (by hand ${wantMarks}); the uncut run's parts.json ${uncutBytes.includes('cut_from') ? 'HAS' : 'has no'} cut_from; the split run's has ${(splitBytes.match(/"cut_from": "topwear"/g) ?? []).length} (by hand 2)`,
          'parts.json is in draw order, so "tie" (drawn before handwear_l) comes before its base and nothing but this field says which of tie and topwear the cut made; propose gives a base its tag\'s rule and a piece a trunk region by it',
        );
      } catch (err) {
        const why = `the stage threw: ${(err as Error).message.split('\n')[0]}`;
        say('AS49_A_CUT_TAKES_ITS_POLYGON_S_PIXELS_INTO_A_PART_OF_ITS_OWN_WITH_THE_HAND_COUNTED_SPLIT_AND_NOTHING_ELSE_MOVES', false, why, 'the stage must assemble the planted cut green');
        say('AS50_THE_PIECE_READS_BACK_AND_PROPOSE_HOLDS_IT_AS_A_CUT_BY_ITS_OWN_NAME', false, `not measured: ${why}`, 'the parts AS49 writes are the ones read back here');
        say('AS57_A_CUT_S_PIECE_RECORDS_THE_PART_IT_WAS_CUT_FROM_AND_NO_OTHER_PART_DOES', false, `not measured: ${why}`, 'the parts AS49 writes are the ones read here');
      }

      // Each refusal planted alone, then two of the first phase in one config: both named in one throw.
      const cutIn = fixtureInput(join(cutStage, 'whole'));
      const cutOf = (cuts: Cut[]): string => {
        const e = refusals(() => assemble({ ...cutIn, cuts, seamRule: 'near-white' }));
        return e === null ? 'assembles' : e.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ');
      };
      const tieCut = TIE as Cut;
      const empty = cutOf([{ ...tieCut, polygon: [[44, 44], [60, 44], [60, 60]] }]);
      const all = cutOf([{ ...tieCut, polygon: [[20, 10], [40, 10], [40, 40], [20, 40]] }]);
      const overlap = cutOf([tieCut, { ...tieCut, into: 'knot', polygon: [[20, 10], [25, 10], [25, 15], [20, 15]] }]);
      const outside = cutOf([{ ...tieCut, polygon: [[20, 10], [65, 10], [20, 30]] }]);
      const both = cutOf([{ ...tieCut, polygon: [[20, 10], [65, 10], [20, 30]] }, { ...tieCut, into: 'knot', polygon: [[20, 10], [25, 10], [25, 15], [20, 15]] }]);
      const head = (s: string): string => s.split(' | ').map((q) => q.split(': ')[0]).join(' | ');
      say(
        'AS51_A_CUT_THAT_TAKES_NOTHING_OR_EVERYTHING_OVERLAPS_ANOTHER_OR_LIES_PAST_THE_RIG_IS_REFUSED_BY_NAME',
        empty.startsWith('ASSEMBLE_CUT_PIXELS config.assemble.cuts[0] (part "tie"): takes 0 of "topwear"\'s 600 opaque pixel(s)') &&
          all.startsWith('ASSEMBLE_CUT_PIXELS part "topwear" (full:topwear, config.assemble.plan[1]): keeps 0 of its 600 opaque pixel(s): cuts[0] ("tie") takes 600') &&
          // The square's 25 px all have u + v <= 8 < 19, so all 25 are the triangle's; the first in scan order is (20, 10).
          overlap.startsWith('ASSEMBLE_CUT_OVERLAP config.assemble.cuts[1] (part "knot"): shares 25 rig pixel(s) with cuts[0] (part "tie"), the first at 20,10') &&
          outside.startsWith('ASSEMBLE_CUT_INSIDE config.assemble.cuts[0] (part "tie"): polygon point(s) [65, 10] lie past the 64x64 rig') &&
          head(both) === 'ASSEMBLE_CUT_INSIDE config.assemble.cuts[0] (part "tie") | ASSEMBLE_CUT_OVERLAP config.assemble.cuts[1] (part "knot")',
        `over empty pixels -> ${empty}; over the whole part -> ${all}; two cuts sharing a 5x5 corner -> ${overlap}; a point at x 65 -> ${outside}; that point and that overlap together -> ${head(both)}`,
        'a cut that takes no art makes an empty part, one that takes all of it leaves an empty one (the plan part should be renamed instead), two that share a pixel would give it to both pieces, and a polygon past the rig was written in some other space — each is named with the numbers, and the ones found before any pixel work are named together',
      );

      // The band (HQ's ruling on the seam): the rectangle [[30,10],[40,10],[40,40],[30,40]] takes x 30..39, y 10..39 =
      // 300 px. At overlap 2 the band is the rectangle less its erosion by a 5x5 square: the inner pixels are x 32..37,
      // y 12..37 = 6 x 26 = 156, so the band is 300 - 156 = 144 px, all opaque. The base keeps its strict 300 and the
      // band as well: 444 opaque px in its image; the piece is the same 300 px at either overlap. At overlap 0 the
      // band is empty and the base is the strict 300, as a cut wrote before the field existed.
      try {
        const RECT = { from: 'topwear', into: 'tie', polygon: [[30, 10], [40, 10], [40, 40], [30, 40]], draw: 'front' };
        const b0 = runCut('band0', [{ ...RECT, overlap: 0 }]);
        const b2 = runCut('band2', [{ ...RECT, overlap: 2 }]);
        const rec = (r: ReturnType<typeof assemble>, n: string): PartRecord => r.parts.parts.find((p) => p.name === n) as PartRecord;
        const line0 = b0.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        const line2 = b2.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        const [t0, t2, p0, p2] = [rec(b0.r, 'topwear'), rec(b2.r, 'topwear'), rec(b0.r, 'tie'), rec(b2.r, 'tie')];
        const bandMask = cutBand(pixelsInPolygon([[30, 10], [40, 10], [40, 40], [30, 40]], 64, 64), 2);
        const bandN = bandMask.data.reduce((a, v) => a + v, 0);
        say(
          'AS53_A_CUT_S_OVERLAP_LEAVES_THE_HAND_COUNTED_BAND_IN_THE_BASE_AS_WELL_AND_0_LEAVES_NONE',
          bandN === 144 &&
            line0 === '  cut: "topwear" opaque 600 = "topwear" 300 + "tie" 300; band 0 px held by both' &&
            line2 === '  cut: "topwear" opaque 600 = "topwear" 300 + "tie" 300; band 144 px held by both' &&
            t0.opaque_px === 300 && [t0.x, t0.w].join(',') === '20,10' &&
            t2.opaque_px === 444 && [t2.x, t2.w].join(',') === '20,20' &&
            JSON.stringify(p0) === JSON.stringify(p2) && p0.opaque_px === 300 &&
            figuresLine(b0.r.figures) === figuresLine(b2.r.figures),
          `band mask ${bandN} px (by hand 144); overlap 0: ${line0}, base ${t0.opaque_px} px at x ${t0.x} w ${t0.w}; overlap 2: ${line2}, base ${t2.opaque_px} px at x ${t2.x} w ${t2.w}; piece records equal ${JSON.stringify(p0) === JSON.stringify(p2)}; recomposite unchanged ${figuresLine(b0.r.figures) === figuresLine(b2.r.figures)}`,
          'the partition stays strict for the counts the line states, and the band is the base\'s extra copy under the piece\'s edge: its width is the author\'s, it adds exactly its own pixels to the base, it changes nothing of the piece or of the flat stack, and 0 adds nothing — the two abut, which the seam bar judges',
        );
      } catch (err) {
        say('AS53_A_CUT_S_OVERLAP_LEAVES_THE_HAND_COUNTED_BAND_IN_THE_BASE_AS_WELL_AND_0_LEAVES_NONE', false, `the stage threw: ${(err as Error).message.split('\n')[0]}`, 'the stage must assemble the planted band green');
      }

      // Issue #193: what lies under a piece. The under image is UB, opaque blue, over the polygon's bounding box; the
      // fixture's art is C at 255, so a base pixel is C (kept), UB (filled) or transparent. By hand:
      // - the triangle [[20,10],[40,10],[20,30]] at overlap 0: its box is x 20..39, y 10..29 = 20x20 at 20,10. The cut
      //   removes its 190 px (AS49), all at alpha 255 and UB's 255 covers each, so 190 px are filled: alone (no knot), the
      //   base keeps 600 - 190 = 410 C and holds 410 C + 190 UB = 600 opaque px. The box's other 210 px are UB in the image too and are base art the cut did
      //   not remove, so they stay C: rig (39, 10) (u + v = 19, outside) is C; (20, 10) is UB.
      // - the rectangle [[30,10],[40,10],[40,40],[30,40]] at overlap 2: box 10x30 at 30,10; the piece takes 300, the band
      //   is 144 (AS53) and stays C in the base, so the cut removed 300 - 144 = 156 px and 156 are filled: 300 + 144 C
      //   + 156 UB = 600 opaque px; rig (30, 10) is band (C), (32, 12) is removed (UB).
      // The piece is drawn "front" and is opaque wherever it took a pixel, so the stack composites to what the cut
      // without under composited: the figures are equal, and the filled pixels are occluded, not visible.
      const UB: [number, number, number, number] = [0, 0, 255, 255];
      const underPng = (w: number, h: number, px: (i: number, j: number) => [number, number, number, number] = () => UB): Raster => {
        const r = newRaster(w, h);
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) r.data.set(px(i, j), (j * w + i) * 4);
        return r;
      };
      const TRI_FRONT = { ...TIE, draw: 'front' };
      const RECT2 = { from: 'topwear', into: 'tie', polygon: [[30, 10], [40, 10], [40, 40], [30, 40]], draw: 'front', overlap: 2 };
      try {
        const bare = runCut('under-bare', [TRI_FRONT]);
        const tri = runCut('under-tri', [{ ...TRI_FRONT, under: 'tie-under.png' }], { 'tie-under.png': encodePngBytes(underPng(20, 20)) });
        const rect = runCut('under-rect', [{ ...RECT2, under: 'tie-under.png' }], { 'tie-under.png': encodePngBytes(underPng(10, 30)) });
        const rec = (r: ReturnType<typeof assemble>, n: string): PartRecord => r.parts.parts.find((p) => p.name === n) as PartRecord;
        const base = (r: ReturnType<typeof assemble>): Raster => (r.images.find((q) => q.record.name === 'topwear') as PlacedPart).image;
        const tally = (r: ReturnType<typeof assemble>): string => {
          const im = base(r);
          let c = 0;
          let u = 0;
          for (let q = 0; q < im.width * im.height; q++) {
            const px = Array.from(im.data.subarray(q * 4, q * 4 + 4)).join(',');
            if (px === [...C, 255].join(',')) c++;
            else if (px === UB.join(',')) u++;
          }
          return `${c} C + ${u} UB`;
        };
        const at = (r: ReturnType<typeof assemble>, x: number, y: number): string => {
          const t = rec(r, 'topwear');
          const im = base(r);
          const q = ((y - t.y) * im.width + (x - t.x)) * 4;
          const px = Array.from(im.data.subarray(q, q + 4)).join(',');
          return px === [...C, 255].join(',') ? 'C' : px === UB.join(',') ? 'UB' : px;
        };
        const lineOf = (x: { lines: string[] }): string => x.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        const [tb, tt, tr] = [rec(bare.r, 'topwear'), rec(tri.r, 'topwear'), rec(rect.r, 'topwear')];
        const triLine = '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both; under 190 px filled, 0 px left empty';
        const rectLine = '  cut: "topwear" opaque 600 = "topwear" 300 + "tie" 300; band 144 px held by both; under 156 px filled, 0 px left empty';
        const bareLine = '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both';
        say(
          'AS54_A_CUT_S_UNDER_IMAGE_FILLS_THE_BASE_EXACTLY_WHERE_THE_CUT_REMOVED_ITS_PIXELS_AND_NOWHERE_ELSE',
          lineOf(bare) === bareLine && JSON.stringify(bare.r.cuts) === '[{"from":"topwear","into":"tie","before":600,"kept":410,"taken":190,"band":0}]' &&
            lineOf(tri) === triLine && tri.r.cuts[0].under === 190 && tri.r.cuts[0].underEmpty === 0 &&
            tally(tri.r) === '410 C + 190 UB' && tt.opaque_px === 600 && at(tri.r, 39, 10) === 'C' && at(tri.r, 20, 10) === 'UB' &&
            tt.visible_px === tb.visible_px && tt.occluded_px === (tb.occluded_px ?? 0) + 190 && tt.source_px_taken === tb.source_px_taken &&
            JSON.stringify(rec(tri.r, 'tie')) === JSON.stringify(rec(bare.r, 'tie')) && figuresLine(tri.r.figures) === figuresLine(bare.r.figures) &&
            lineOf(rect) === rectLine && tally(rect.r) === '444 C + 156 UB' && tr.opaque_px === 600 && at(rect.r, 30, 10) === 'C' && at(rect.r, 32, 12) === 'UB',
          `no under: ${lineOf(bare)}, base ${tally(bare.r)}; triangle: ${lineOf(tri)}, base ${tally(tri.r)} (by hand 410 C + 190 UB), opaque ${tt.opaque_px}, rig (39,10) ${at(tri.r, 39, 10)}, (20,10) ${at(tri.r, 20, 10)}, visible ${tb.visible_px} -> ${tt.visible_px}, occluded ${tb.occluded_px} -> ${tt.occluded_px}, piece record and recomposite unchanged ${JSON.stringify(rec(tri.r, 'tie')) === JSON.stringify(rec(bare.r, 'tie')) && figuresLine(tri.r.figures) === figuresLine(bare.r.figures)}; rectangle at overlap 2: ${lineOf(rect)}, base ${tally(rect.r)} (by hand 444 C + 156 UB), band pixel (30,10) ${at(rect.r, 30, 10)}, removed pixel (32,12) ${at(rect.r, 32, 12)}`,
          'issue #193: the base is filled from the author\'s image exactly where the cut left it nothing — not over the band it kept, not over its own art in the box outside the polygon — and the fill sits under the piece, so the stack at rest is unchanged; without under the line and the record are #170\'s',
        );
      } catch (err) {
        say('AS54_A_CUT_S_UNDER_IMAGE_FILLS_THE_BASE_EXACTLY_WHERE_THE_CUT_REMOVED_ITS_PIXELS_AND_NOWHERE_ELSE', false, `the stage threw: ${(err as Error).message.split('\n')[0]}`, 'the stage must assemble the planted fill green');
      }

      // The two counts and the stage's refusals, on the same fixture through assemble() itself. By hand:
      // - a 19x20 image for the 20x20 box is ASSEMBLE_UNDER_SIZE with both sizes;
      // - an image transparent in its column i = 0 and at alpha 254 at (1, 0): the triangle removed the column u = 0 at
      //   v = 0..18 (u + v < 19), 19 px, and (1, 0), whose 255 the 254 does not reach: those 20 are left empty (a
      //   transparent pixel says nothing lies under there) and the other 190 - 20 = 170 are filled; the base's image
      //   holds 410 C + 170 UB and nothing at the 20 (no half-filled alpha-254 pixel);
      // - an all-transparent image fills 0 of the 190: ASSEMBLE_UNDER_EMPTY;
      // - drawn {before: "topwear"}, the piece is behind the base the fill would make opaque over it: ASSEMBLE_UNDER_DRAW;
      // - a cut naming under with no image handed in is ASSEMBLE_UNDER_PRESENT;
      // - the size and the draw together are named in one throw.
      const underCut = (cut: Partial<Cut>, img: Raster | null): string => {
        const e = refusals(() => assemble({ ...cutIn, cuts: [{ ...(TIE as Cut), draw: 'front', under: 'u.png', ...cut }], under: [img], seamRule: 'near-white' }));
        return e === null ? 'assembles' : e.problems.map((q) => `${q.code} ${q.object}: ${q.detail}`).join(' | ');
      };
      const holed = underPng(20, 20, (i, j) => (i === 0 ? [0, 0, 255, 0] : i === 1 && j === 0 ? [0, 0, 255, 254] : UB));
      const uSize = underCut({}, underPng(19, 20));
      const holedRun = assemble({ ...cutIn, cuts: [{ ...(TIE as Cut), draw: 'front', under: 'u.png' }], under: [holed], seamRule: 'near-white' });
      const holedBase = (holedRun.images.find((q) => q.record.name === 'topwear') as PlacedPart).image;
      let hc = 0;
      let hu = 0;
      let hx = 0;
      for (let q = 0; q < holedBase.width * holedBase.height; q++) {
        const px = Array.from(holedBase.data.subarray(q * 4, q * 4 + 4)).join(',');
        if (px === [...C, 255].join(',')) hc++;
        else if (px === UB.join(',')) hu++;
        else if (holedBase.data[q * 4 + 3] !== 0) hx++;
      }
      const holedCounts = `${holedRun.cuts[0].under} filled, ${holedRun.cuts[0].underEmpty} left empty; base ${hc} C + ${hu} UB + ${hx} other`;
      const uEmpty = underCut({}, underPng(20, 20, () => [0, 0, 255, 0]));
      const uDraw = underCut({ draw: { before: 'topwear' } }, underPng(20, 20));
      const uNone = underCut({}, null);
      const uBoth = underCut({ draw: { before: 'topwear' } }, underPng(19, 20));
      const uGood = underCut({}, underPng(20, 20));
      say(
        'AS55_A_TRANSPARENT_UNDER_PIXEL_LEAVES_ITS_PIXEL_EMPTY_AND_COUNTED_AND_AN_IMAGE_OF_THE_WRONG_SIZE_THAT_FILLS_NOTHING_OR_UNDER_A_PIECE_DRAWN_BEHIND_IS_REFUSED_BY_NAME',
        uGood === 'assembles' && holedCounts === '170 filled, 20 left empty; base 410 C + 170 UB + 0 other' &&
          uSize.startsWith('ASSEMBLE_UNDER_SIZE config.assemble.cuts[0].under (part "tie"): u.png is 19x20; the polygon\'s bounding box is 20x20 at 20,10') &&
          uEmpty.startsWith('ASSEMBLE_UNDER_EMPTY config.assemble.cuts[0].under (part "tie"): u.png fills 0 of the 190 pixel(s) the cut removed from "topwear"') &&
          uDraw.startsWith('ASSEMBLE_UNDER_DRAW config.assemble.cuts[0].draw (part "tie")') &&
          uNone.startsWith('ASSEMBLE_UNDER_PRESENT config.assemble.cuts[0].under (part "tie")') &&
          head(uBoth) === 'ASSEMBLE_UNDER_SIZE config.assemble.cuts[0].under (part "tie") | ASSEMBLE_UNDER_DRAW config.assemble.cuts[0].draw (part "tie")',
        `a good image -> ${uGood}; 19x20 -> ${uSize}; a transparent column and one alpha-254 pixel -> ${holedCounts} (by hand 170 filled, 20 left empty; 410 C + 170 UB + 0 other); all transparent -> ${uEmpty}; drawn before "topwear" -> ${head(uDraw)}; no image handed in -> ${head(uNone)}; the size and the draw together -> ${head(uBoth)}`,
        'a transparent pixel is the author saying nothing lies under there, so it is left empty and counted on the line, where an unintended hole shows; an image that fills nothing is the wrong file, an image of another size is in some other place, and a piece drawn behind its filled base vanishes in the setup pose — each is named with its numbers, never assembled',
      );

      // The file, through the stage: a path to nothing and a file that is not a PNG, both named in one throw before any
      // pixel work, and nothing written.
      const fileRun = refusals(() => runCut('under-files', [{ ...TRI_FRONT, under: 'missing.png' }, { ...KNOT, under: 'not-a.png' }], { 'not-a.png': new TextEncoder().encode('not a png') }));
      const fileOut = join(cutStage, 'under-files', 'out');
      const fileLine = fileRun === null ? 'assembles' : fileRun.problems.map((q) => `${q.code} ${q.object}`).join(' | ');
      say(
        'AS56_AN_UNDER_FILE_THAT_IS_MISSING_OR_IS_NOT_A_PNG_IS_REFUSED_BY_NAME_AND_NOTHING_IS_WRITTEN',
        fileLine === 'ASSEMBLE_UNDER_PRESENT config.assemble.cuts[0].under (part "tie") | ASSEMBLE_UNDER_DECODES config.assemble.cuts[1].under (part "knot")' && !existsSync(fileOut),
        `a missing file and a text file -> ${fileLine}; out ${existsSync(fileOut) ? 'WRITTEN' : 'not written'}`,
        'the under image is read relative to the config, as the author named it; a name that reads nothing is said once, for every cut, before the stage writes',
      );

      // AS238 — issue #359: a hidden-art layer is the under of a cut that names none. `topwear:hidden` is UB over
      // x 20..39, y 10..29 — the triangle's 20x20 box exactly, in a run that maps 1:1 to the rig — so the cut reads what
      // AS54's 20x20 UB file gave it: 190 px filled, 0 left empty, the base 410 C + 190 UB, and one `hidden art:` line
      // naming the cut. The knot, a second cut of the same part at y 36..39, lies outside the hidden art: it fills 0 of
      // its 16 and is not refused (the layer is the whole part's, not a file made for that cut). A `handwear-l:hidden`
      // nothing reads is said to be read by nothing. A cut that names an under file as well is refused by name.
      const hiddenCut = (label: string, cuts: Array<Record<string, unknown>>, files: Record<string, Uint8Array> = {}): { r: ReturnType<typeof assemble>; lines: string[] } => {
        const d = join(cutStage, label);
        writeRun(join(d, 'full'), [
          ...cutFull,
          { name: 'topwear:hidden', depth: null, rects: [{ x0: 20, y0: 10, x1: 40, y1: 30, colour: [0, 0, 255] }] },
          { name: 'handwear-l:hidden', depth: null, rects: [{ x0: 2, y0: 10, x1: 4, y1: 12, colour: [0, 0, 255] }] },
        ]);
        for (const [name, bytes] of Object.entries(files)) writeFileSync(join(d, name), bytes);
        writeRun(join(d, 'head'), FRAMED_HEAD);
        writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
        const cfg = assembleConfig({ plan: cutPlan, extend: [] });
        (cfg.assemble as Record<string, unknown>).cuts = cuts;
        writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
        const lines: string[] = [];
        const out = join(d, 'out');
        const r = assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        );
        return { r, lines };
      };
      try {
        const viaHidden = hiddenCut('hidden-under', [TRI_FRONT]);
        const knotted = hiddenCut('hidden-knot', [TRI_FRONT, { ...KNOT }]);
        const both = refusals(() => hiddenCut('hidden-both', [{ ...TRI_FRONT, under: 'tie-under.png' }], { 'tie-under.png': encodePngBytes(underPng(20, 20)) }));
        const hb = (viaHidden.r.images.find((q) => q.record.name === 'topwear') as PlacedPart).image;
        let hc = 0;
        let hu = 0;
        for (let q = 0; q < hb.width * hb.height; q++) {
          const px = Array.from(hb.data.subarray(q * 4, q * 4 + 4)).join(',');
          if (px === [...C, 255].join(',')) hc++;
          else if (px === UB.join(',')) hu++;
        }
        const hiddenLinesOf = (x: { lines: string[] }): string[] => x.lines.filter((l) => l.startsWith('  hidden art: '));
        const knotCut = knotted.r.cuts.find((c) => c.into === 'knot');
        say(
          'AS238_A_HIDDEN_ART_LAYER_IS_THE_UNDER_OF_A_CUT_THAT_NAMES_NONE_AND_ONE_NAMED_AS_WELL_IS_REFUSED',
          (viaHidden.lines.find((l) => l.startsWith('  cut: ')) ?? '') === '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both; under 190 px filled, 0 px left empty' &&
            `${hc} C + ${hu} UB` === '410 C + 190 UB' &&
            hiddenLinesOf(viaHidden).join(' / ') ===
              '  hidden art: full:topwear:hidden -> cuts[0].under (part "tie") /   hidden art: full:handwear-l:hidden -> read by nothing: no cut takes a piece of its layer\'s part and no limb segment below a joint takes that part, so it fills no under and no cap' &&
            knotCut?.under === 0 &&
            knotCut.underEmpty === 16 &&
            both?.problems.length === 1 &&
            both.problems[0].code === 'ASSEMBLE_HIDDEN_ONE_SOURCE' &&
            both.problems[0].object === 'config.assemble.cuts[0].under (part "tie")',
          `${viaHidden.lines.find((l) => l.startsWith('  cut: ')) ?? 'no cut line'}; base ${hc} C + ${hu} UB (by hand 410 C + 190 UB); ${hiddenLinesOf(viaHidden).map((l) => l.trim().slice(0, 80)).join(' | ')}; the knot outside it: ${knotCut?.under} filled, ${knotCut?.underEmpty} left empty, not refused; a file named as well -> ${codes(both)}`,
          'issue #359: an artist who paints what a piece covers gives the tool the art a cut\'s under is, read where the cut removed pixels exactly as a file is; with a file too, which to read would be a guess, and a layer nothing reads is said, not dropped in silence',
        );
      } catch (err) {
        say('AS238_A_HIDDEN_ART_LAYER_IS_THE_UNDER_OF_A_CUT_THAT_NAMES_NONE_AND_ONE_NAMED_AS_WELL_IS_REFUSED', false, `the stage threw: ${(err as Error).message.split('\n')[0]}`, 'the stage must assemble the hidden art green');
      }

      // AS450–AS452 — issue #360 (unit C, item 11): `under_fill: "colour"`, the under's colour at the alpha the cut
      // removed. The fixture is AS54's triangle (drawn "front", overlap 0) with one change to topwear's layer: its first
      // row, rig y 10 (x 20..39), is alpha 128 instead of 255. The run maps one run pixel to one rig pixel, so by hand
      // the triangle removes 190 px (AS49), of which row 10's x 20..38 — 19 px (u = 0..18 at v = 0) — are at alpha 128
      // and the other 171 at 255. The under image is UB (0, 0, 255, 255) over the 20x20 box, at least as opaque as the
      // alpha removed at every one of the 190: all are filled and none left empty, under either fill.
      // - "colour" (AS450): each of the 190 holds (0, 0, 255) at the alpha removed — 19 at 128, 171 at 255 — and the
      //   base's alpha channel, read over the whole rig, is byte for byte the uncut run's: 0 alpha bytes differ.
      // - absent (AS451; issue #193's rule, the planted mix-up — alpha filled too): each of the 190 holds UB at 255, so
      //   the 19 soft pixels read 255 where the uncut base reads 128: 19 alpha bytes differ and AS450's bar is red on
      //   it. Its RGB is the colour run's everywhere and its alpha differs only at those 19, so the field changes no
      //   byte but the alpha it was asked to keep; without the field the stage is #193's, which AS54, AS55 and AS238
      //   hold by hand.
      const softRun = (label: string, cuts: Array<Record<string, unknown>>, files: Record<string, Uint8Array> = {}): { r: ReturnType<typeof assemble>; lines: string[] } => {
        const d = join(cutStage, label);
        writeRun(join(d, 'full'), cutFull);
        const layer = join(d, 'full', 'parts', 'topwear.png');
        const im = readPng(layer);
        for (let i = 0; i < im.width; i++) im.data[i * 4 + 3] = 128;
        writeFileSync(layer, encodePngBytes(im));
        for (const [name, bytes] of Object.entries(files)) writeFileSync(join(d, name), bytes);
        writeRun(join(d, 'head'), FRAMED_HEAD);
        writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
        const cfg = assembleConfig({ plan: cutPlan, extend: [] });
        if (cuts.length > 0) (cfg.assemble as Record<string, unknown>).cuts = cuts;
        writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
        const lines: string[] = [];
        const out = join(d, 'out');
        const r = assembleStage(
          { source: join(d, 'painting.png'), full: join(d, 'full'), head: join(d, 'head'), config: join(d, 'config.json'), seam: 'near-white', project: DEFAULT_PROJECT_RULE },
          { partsJson: join(out, 'parts.json'), partsDir: join(out, 'parts'), recomposite: join(out, 'recomposite_rig.png'), errorMap: join(out, 'recomposite_error_rig.png') },
          (l) => lines.push(l),
        );
        return { r, lines };
      };
      /** topwear's image laid on the 64x64 rig: its RGBA at each rig pixel, transparent off the part's box. */
      const onRig = (r: ReturnType<typeof assemble>): Uint8Array => {
        const placed = r.images.find((q) => q.record.name === 'topwear') as PlacedPart;
        const out = new Uint8Array(64 * 64 * 4);
        for (let y = 0; y < placed.record.h; y++) for (let x = 0; x < placed.record.w; x++) out.set(placed.image.data.subarray((y * placed.record.w + x) * 4, (y * placed.record.w + x) * 4 + 4), ((placed.record.y + y) * 64 + placed.record.x + x) * 4);
        return out;
      };
      /** The rig pixels whose byte at channel offset `ch` (3 = alpha; [0, 1, 2] = RGB) differs between two images. */
      const differ = (a: Uint8Array, b: Uint8Array, chs: readonly number[]): number[] => {
        const out: number[] = [];
        for (let q = 0; q < 64 * 64; q++) if (chs.some((ch) => a[q * 4 + ch] !== b[q * 4 + ch])) out.push(q);
        return out;
      };
      // The 190 removed pixels by hand: u + v < 19 over the box at 20,10.
      const removed: number[] = [];
      for (let v = 0; v < 19; v++) for (let u = 0; u + v < 19; u++) removed.push((10 + v) * 64 + 20 + u);
      /** The removed pixels' RGBA in a run, tallied: `<count>x<r,g,b,a>` per distinct value, in first-seen order. */
      const removedTally = (img: Uint8Array): string => {
        const n = new Map<string, number>();
        for (const q of removed) {
          const k = Array.from(img.subarray(q * 4, q * 4 + 4)).join(',');
          n.set(k, (n.get(k) ?? 0) + 1);
        }
        return [...n.entries()].map(([k, c]) => `${c}x(${k})`).join(' ');
      };
      try {
        const uncut = softRun('fill-uncut', []);
        const colour = softRun('fill-colour', [{ ...TRI_FRONT, under: 'tie-under.png', under_fill: 'colour' }], { 'tie-under.png': encodePngBytes(underPng(20, 20)) });
        const both = softRun('fill-absent', [{ ...TRI_FRONT, under: 'tie-under.png' }], { 'tie-under.png': encodePngBytes(underPng(20, 20)) });
        const [u0, c0, b0] = [onRig(uncut.r), onRig(colour.r), onRig(both.r)];
        const softRow = removed.filter((q) => Math.floor(q / 64) === 10);
        // The fixture holds what the comment says: the uncut base is 128 on the 19 removed pixels of row 10 and 255 on the other 171.
        const fixtureOk = softRow.length === 19 && removed.length === 190 && removed.every((q) => u0[q * 4 + 3] === (Math.floor(q / 64) === 10 ? 128 : 255));
        const colourAlphaDiff = differ(c0, u0, [3]);
        const colourLine = '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both; under 190 px filled (190 colour only, at the alpha the cut removed), 0 px left empty';
        const cl = colour.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        say(
          'AS450_UNDER_FILL_COLOUR_FILLS_THE_REMOVED_PIXELS_WITH_THE_UNDER_S_COLOUR_AND_THE_PART_S_ALPHA_IS_THE_UNCUT_LAYER_S_BYTE_FOR_BYTE',
          fixtureOk && removedTally(c0) === '19x(0,0,255,128) 171x(0,0,255,255)' && colourAlphaDiff.length === 0 && cl === colourLine &&
            JSON.stringify(colour.r.cuts) === '[{"from":"topwear","into":"tie","before":600,"kept":410,"taken":190,"band":0,"under":190,"underOpaque":190,"underEmpty":0,"underFill":"colour"}]',
          `fixture: ${removed.length} removed px, ${softRow.length} at alpha 128 in the uncut base (by hand 190 and 19) ${fixtureOk ? 'as built' : 'NOT as built'}; colour only: the removed pixels hold ${removedTally(c0)} (by hand 19x(0,0,255,128) 171x(0,0,255,255)); alpha bytes differing from the uncut base over the 64x64 rig: ${colourAlphaDiff.length} (by hand 0); ${cl}`,
          'issue #360 item 11: an opaque cap made a soft edge opaque and stepped the contour even at rest; the colour-only fill takes what lies under the piece and keeps the silhouette the layer had, so the part\'s alpha is the uncut layer\'s exactly where the under fills',
        );
        const bothAlphaDiff = differ(b0, u0, [3]);
        const rgbDiff = differ(b0, c0, [0, 1, 2]);
        const alphaVsColour = differ(b0, c0, [3]);
        const bothLine = '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both; under 190 px filled, 0 px left empty';
        const bl = both.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        say(
          'AS451_A_PLANTED_MODE_MIX_UP_THE_ALPHA_FILLED_TOO_TURNS_AS450_S_BAR_RED_AND_WITHOUT_UNDER_FILL_ONLY_THAT_ALPHA_MOVES',
          removedTally(b0) === '190x(0,0,255,255)' && bothAlphaDiff.length === 19 && bothAlphaDiff.every((q) => softRow.includes(q)) &&
            rgbDiff.length === 0 && alphaVsColour.join() === softRow.join() && bl === bothLine &&
            JSON.stringify(both.r.cuts) === '[{"from":"topwear","into":"tie","before":600,"kept":410,"taken":190,"band":0,"under":190,"underOpaque":190,"underEmpty":0}]',
          `under_fill absent (colour and alpha, issue #193): the removed pixels hold ${removedTally(b0)} (by hand 190x(0,0,255,255)); alpha bytes differing from the uncut base: ${bothAlphaDiff.length} (by hand 19, row 10's soft pixels: ${bothAlphaDiff.every((q) => softRow.includes(q)) ? 'all of them' : 'NOT those'}) — AS450's bar reads RED on it; against the colour-only run: ${rgbDiff.length} RGB bytes differ, alpha differs at ${alphaVsColour.length} px (by hand 0 and 19, the soft row); ${bl}`,
          'the bar has to see the one mistake it exists for: an under that also fills the alpha grows the silhouette over a soft edge, and here it is 19 bytes the comparison names; the absent field writes #193\'s pixels (AS54–AS55) and its cut record carries no new key',
        );
      } catch (err) {
        const why = `the stage threw: ${(err as Error).message.split('\n')[0]}`;
        say('AS450_UNDER_FILL_COLOUR_FILLS_THE_REMOVED_PIXELS_WITH_THE_UNDER_S_COLOUR_AND_THE_PART_S_ALPHA_IS_THE_UNCUT_LAYER_S_BYTE_FOR_BYTE', false, why, 'the stage must assemble the colour-only fill green');
        say('AS451_A_PLANTED_MODE_MIX_UP_THE_ALPHA_FILLED_TOO_TURNS_AS450_S_BAR_RED_AND_WITHOUT_UNDER_FILL_ONLY_THAT_ALPHA_MOVES', false, `not measured: ${why}`, 'the runs AS450 reads are the ones compared here');
      }

      // AS452 — under_fill with nothing to fill from: no under file and no hidden-art layer is refused by name, before
      // any pixel work; with the part's hidden-art layer (AS238's, UB over the triangle's box, opaque like the layer) the
      // field applies to it as to a file: 190 filled, all colour only, none left empty.
      try {
        const none = underCut({ under: undefined, under_fill: 'colour' }, null);
        const viaHidden = hiddenCut('hidden-colour', [{ ...TRI_FRONT, under_fill: 'colour' }]);
        const hl = viaHidden.lines.find((l) => l.startsWith('  cut: ')) ?? 'NONE';
        const want = '  cut: "topwear" opaque 600 = "topwear" 410 + "tie" 190; band 0 px held by both; under 190 px filled (190 colour only, at the alpha the cut removed), 0 px left empty';
        say(
          'AS452_UNDER_FILL_ON_A_CUT_WITH_NO_UNDER_IS_REFUSED_BY_NAME_AND_A_HIDDEN_ART_LAYER_IS_FILLED_COLOUR_ONLY_AS_A_FILE_IS',
          none.startsWith('ASSEMBLE_UNDER_FILL_SOURCE config.assemble.cuts[0].under_fill (part "tie"): is "colour", and the cut has no under: it names no under file and "topwear" has no hidden-art layer') &&
            !none.includes(' | ') && hl === want,
          `under_fill "colour" with no under -> ${none}; with topwear:hidden as the under -> ${hl}`,
          'a field nothing reads is a silent no-op the author believes in; the hidden-art layer is an under like a file, so the colour-only fill reads it the same way',
        );
      } catch (err) {
        say('AS452_UNDER_FILL_ON_A_CUT_WITH_NO_UNDER_IS_REFUSED_BY_NAME_AND_A_HIDDEN_ART_LAYER_IS_FILLED_COLOUR_ONLY_AS_A_FILE_IS', false, `the stage threw: ${(err as Error).message.split('\n')[0]}`, 'the stage must assemble the hidden art colour-only green');
      }
    } finally {
      rmSync(cutStage, { recursive: true, force: true });
    }

    // The draw order of plan parts, patches and cuts, by hand: "back" patches then "back" cuts; each plan part after the
    // patches and then the cuts drawn {before} it; "front" patches then "front" cuts. Without cuts it is what it was.
    const pq = (name: string, draw: Patch['draw']): Patch => ({ name, box: [0, 0, 1, 1], alpha: 'box', draw });
    const cq = (into: string, draw: Cut['draw']): Cut => ({ from: 'a', into, polygon: [[0, 0], [1, 0], [0, 1]], draw, overlap: 0 });
    const ps = [pq('p1', 'back'), pq('p2', { before: 'b' }), pq('p3', 'front')];
    const cs = [cq('c1', 'front'), cq('c2', 'back'), cq('c3', { before: 'b' }), cq('c4', { before: 'a' })];
    const named = (o: ReturnType<typeof drawOrder>): string => o.map((d) => ('plan' in d ? ['a', 'b'][d.plan] : 'patch' in d ? ps[d.patch].name : cs[d.cut].into)).join(',');
    const mixed = named(drawOrder(['a', 'b'], ps, cs));
    const bare = JSON.stringify(drawOrder(['a', 'b'], ps)) === JSON.stringify(drawOrder(['a', 'b'], ps, []));
    say(
      'AS52_A_CUT_PIECE_IS_DRAWN_WHERE_ITS_DRAW_SAYS_BESIDE_THE_PATCHES',
      mixed === 'p1,c2,c4,a,p2,c3,b,p3,c1' && bare,
      `plan a, b; patches back p1, before b p2, front p3; cuts front c1, back c2, before b c3, before a c4 -> ${mixed} (by hand p1,c2,c4,a,p2,c3,b,p3,c1); no cuts = the two-list order: ${bare}`,
      'parts.json order is draw order and the rig\'s slots follow it; a piece needs a place of its own, stated by the author with the vocabulary a patch already has, and a config without cuts must draw what it drew before',
    );

    // Derivation (fixtures/assemble_fixture.ts): full-run tags with >= 150 run px
    // are headwear (192), bottomwear (336) and topwear (600) — back hair (132) and
    // footwear (120 after its speck) fall short; head-run tags: back hair (704) and
    // face (576). back hair first; headwear is a head tag the head run lacks while
    // the full run has 192 rig px (k = 1), so it goes after back hair with a note;
    // then bottomwear and topwear in the full run's draw order; then face. The full
    // run's back hair ends on run row 43, and 44 * 1 = 44 > the crop line 28 + 8.
    const prop = proposePlan(base.full, base.head, { sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE });
    say(
      'AS05_PROPOSE_PLAN_IS_THE_HAND_DERIVED_ONE',
      JSON.stringify(prop) === JSON.stringify(EXPECTED_PROPOSAL),
      `plan ${prop.plan.map((p) => p[0]).join(', ')}; extend ${prop.extend_below_crop.map((e) => e.part).join(', ')}; notes: ${prop.notes.join(' | ')}`,
      'the order rules, the 150-px floor, the head-run shortfall note and the extend rule of assemble_parts.py propose_plan, each exercised once',
    );

    const mutants: Array<[string, string, () => unknown]> = [
      ['a plan entry naming a tag its run does not hold', 'ASSEMBLE_PLAN_TAG_IN_RUN', () => assemble({ ...base, plan: [...base.plan, ['wings', 'full', 'wings']], seamRule: 'near-white' })],
      ['an extend entry naming a tag its run does not hold', 'ASSEMBLE_EXTEND_TAG_IN_RUN', () => assemble({ ...base, extend: [{ part: 'hair_back', run: 'full', tag: 'front hair' }], seamRule: 'near-white' })],
      ['a part whose layer is all ghost', 'ASSEMBLE_PART_OPAQUE', () => assemble({ ...base, plan: [...base.plan, ['neck', 'full', 'neck']], seamRule: 'near-white' })],
      ['a head box past the painting', 'ASSEMBLE_HEAD_BOX_INSIDE', () => assemble({ ...base, headBox: [96, 0, 160, 64], seamRule: 'near-white' })],
      ['a resolution the runs were not made at', 'ASSEMBLE_RUN_CANVAS', () => assemble({ ...base, resolution: 32, seamRule: 'near-white' })],
      ['a rig scale that makes no rig', 'ASSEMBLE_RIG_SIZE', () => assemble({ ...base, rigScale: 0.001, seamRule: 'near-white' })],
      ['a patch box past the rig', 'ASSEMBLE_PATCH_BOX_INSIDE', () => assemble({ ...base, patches: [{ name: 'hem', box: [0, 60, 65, 64], alpha: 'box', draw: 'back' }], seamRule: 'near-white' })],
      ['a silhouette patch where the painting has no figure', 'ASSEMBLE_PATCH_OPAQUE', () => assemble({ ...base, patches: [{ name: 'hem', box: [0, 60, 4, 64], alpha: 'silhouette', draw: 'back' }], seamRule: 'near-white' })],
      ['a config with no seethrough block', 'ASSEMBLE_FIELD_PRESENT', () => stageFields(parseConfig(assembleConfig({ seethrough: false })))],
      ['a proposal config with no rig_scale', 'CONFIG_FIELD_PRESENT', () => proposeFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX }, assemble: {} }, 'layers'))],
      ['a proposal config with no head box yet', 'ASSEMBLE_FIELD_PRESENT', () => proposeFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false }, assemble: { rig_scale: 0.5 } }, 'layers'))],
      ['an assemble config with no plan yet', 'CONFIG_FIELD_PRESENT', () => stageFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX }, assemble: { rig_scale: 0.5 } }, 'assemble'))],
      ['an assemble config with no head box yet', 'ASSEMBLE_FIELD_PRESENT', () => stageFields(parseEarlyConfig({ key: 'k', seethrough: { resolution: 64, steps: 1, seed: 0, offload: false }, assemble: { rig_scale: 0.5, plan: PLAN } }, 'assemble'))],
    ];
    const outcomes = mutants.map(([what, code, run]) => {
      const err = refusals(run);
      return { what, code, ok: err !== null && err.problems.some((p) => p.code === code), got: codes(err), line: err?.problems.find((p) => p.code === code) };
    });
    const missed = outcomes.filter((o) => !o.ok);
    say(
      'AS06_EVERY_REFUSAL_PATH_FIRES_BY_NAME',
      missed.length === 0,
      missed.length === 0
        ? `${outcomes.length} planted inputs, each refused under its code; e.g. ${outcomes[0].line?.code}: ${outcomes[0].line?.object} — ${outcomes[0].line?.detail}`
        : missed.map((o) => `${o.what}: wanted ${o.code}, got ${o.got}`).join('; '),
      'the reference raised a KeyError, printed EMPTY and went on, read row -1, or assumed 1024 on each of these; here each is a refusal naming the object, the value found and the value required',
    );

    // Issue #78: the landscape twin (fixtures/assemble_fixture.ts, "The landscape twin"). The painting is
    // 128x124, so the full run's map is k = (128 / 64) x 0.5 = 1, tx = 0, ty = -2 x 0.5 = -1: a run
    // rectangle on rows 21..50 lands on rig rows 20..49 of a 64x62 rig. The planted frame has its top pad
    // dropped, which is the map before #78 on a square painting: the same rectangle on rows 21..50.
    const wideFrame = checkGeometry({ sourceW: SOURCE_SIDE, sourceH: LANDSCAPE_H, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE });
    const block64 = newRaster(RESOLUTION, RESOLUTION);
    for (let y = 21; y < 51; y++) for (let x = 10; x < 30; x++) block64.data.set([...C, 255], (y * RESOLUTION + x) * 4);
    const rows = (r: Raster): string => {
      let lo = -1;
      let hi = -1;
      for (let y = 0; y < r.height; y++) {
        for (let x = 0; x < r.width; x++) {
          if (r.data[(y * r.width + x) * 4 + 3] > 0) {
            if (lo < 0) lo = y;
            hi = y;
            break;
          }
        }
      }
      return `${lo}..${hi}`;
    };
    const mapped = layerToRig(block64, wideFrame, 'full');
    const dropped = layerToRig(block64, { ...wideFrame, fullPadTop: 0 }, 'full');
    say(
      'AS20_A_LANDSCAPE_FULL_RUN_MAPS_BACK_THROUGH_THE_TOP_PAD',
      wideFrame.fullPad === 0 && wideFrame.fullPadTop === LANDSCAPE_PAD_TOP && mapped.width === 64 && mapped.height === 62 && rows(mapped) === '20..49' && rows(dropped) === '21..50',
      `128x124 -> pads left ${wideFrame.fullPad}, top ${wideFrame.fullPadTop} (0 and 2 by hand); run rows 21..50 -> rig rows ${rows(mapped)} of ${mapped.width}x${mapped.height} (20..49 by hand); with the top pad dropped: ${rows(dropped)}`,
      'the full run is See-through on the padded square; mapping it back without the vertical pad moves every full-run part down by the pad in rig pixels',
    );

    const wideDir = join(dir, 'landscape');
    writeAssembleFixture(wideDir, assembleConfig(), landscapePainting(), { full: LANDSCAPE_FULL_LAYERS, head: HEAD_LAYERS });
    const wideBase = fixtureInput(wideDir);
    const wide = assemble({ ...wideBase, seamRule: 'near-white' });
    const wideGot = serializeParts(wide.parts);
    const sameImages = wide.images.length === result.images.length && wide.images.every((p, i) => p.record.name === result.images[i].record.name && Buffer.compare(Buffer.from(encodePngBytes(p.image)), Buffer.from(encodePngBytes(result.images[i].image))) === 0);
    // The planted input: the portrait's full run read against the landscape painting — See-through layers
    // cut from a square the painting was NOT centred on — lands every full-run part one rig row high.
    const highDir = join(dir, 'landscape-unshifted');
    writeAssembleFixture(highDir, assembleConfig(), landscapePainting());
    const high = assemble({ ...fixtureInput(highDir), seamRule: 'near-white' });
    const highTop = high.parts.parts.find((p) => p.name === 'topwear');
    say(
      'AS21_THE_LANDSCAPE_TWIN_ASSEMBLES_TO_THE_PORTRAIT_S_PARTS_IN_PAINTING_PIXELS',
      wideGot === serializeParts(LANDSCAPE_EXPECTED_PARTS) && sameImages && highTop?.y === 19 && serializeParts(high.parts) !== wideGot,
      `parts.json equals the hand-derived landscape one (the portrait's parts on a 64x62 rig): ${wideGot === serializeParts(LANDSCAPE_EXPECTED_PARTS)}; every part PNG byte-identical to the portrait run's: ${sameImages}; ` +
        `the unmoved full run on the landscape painting puts topwear at y ${highTop?.y} (20 is the figure's)`,
      'the rig stays in painting pixels: the pad is See-through\'s input only, so the same figure is the same parts whichever square it was fed on',
    );

    // --propose-plan's extend rule reads a full-run row as a rig row, so it carries the pad as the warp
    // does: rig row = (row + 1) x 1 - 1. A back hair ending on landscape run row 36 ends on rig row 36,
    // which is not more than 8 below the crop line 28: no extend. Read without the pad (the same run on a
    // square painting), it ends on 37 and is extended.
    const wideG = { sourceW: SOURCE_SIDE, sourceH: LANDSCAPE_H, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE };
    const wideProp = proposePlan(wideBase.full, wideBase.head, wideG);
    const edgeHair = LANDSCAPE_FULL_LAYERS.map((l) => (l.name === 'back hair' ? { ...l, rects: [{ ...l.rects[0], y0: 15, y1: 37 }] } : l));
    writeRun(join(dir, 'edge-full'), edgeHair);
    const edgeFull = readWrapperLayers(join(dir, 'edge-full'));
    const atEdge = proposePlan(edgeFull, wideBase.head, wideG);
    const atEdgeUnpadded = proposePlan(edgeFull, wideBase.head, { ...wideG, sourceH: SOURCE_SIDE });
    say(
      'AS22_PROPOSE_PLAN_ON_THE_LANDSCAPE_TWIN_READS_FULL_RUN_ROWS_THROUGH_THE_TOP_PAD',
      JSON.stringify(wideProp) === JSON.stringify(EXPECTED_PROPOSAL) && atEdge.extend_below_crop.length === 0 && atEdgeUnpadded.extend_below_crop.length === 1,
      `the twin's proposal equals the portrait's hand-derived one: ${JSON.stringify(wideProp) === JSON.stringify(EXPECTED_PROPOSAL)}; back hair ending on run row 36: extend ${JSON.stringify(atEdge.extend_below_crop)}; the same run read with no pad: extend ${atEdgeUnpadded.extend_below_crop.map((e) => e.part).join(', ') || 'none'}`,
      'the extend rule compares a full-run row with the crop line in rig pixels, so it must map the row exactly as the warp does, or a lock that ends at the crop is pulled below it',
    );

    const out1 = join(dir, 'out1');
    const out2 = join(dir, 'out2');
    const args = (out: string): string[] => ['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'config.json'), '--out', out];
    const r1 = runCli(args(out1));
    const r2 = runCli(args(out2));
    const files = filesUnder(out1).filter((f) => f !== RUN_STAMP_FILE);
    const same = files.length > 0 && files.join(',') === filesUnder(out2).filter((f) => f !== RUN_STAMP_FILE).join(',') && files.every((f) => Buffer.compare(readFileSync(join(out1, f)), readFileSync(join(out2, f))) === 0);
    const readBack = r1.status === 0 ? withoutAssemblyConfig(serializeParts(readParts(join(out1, 'rig', 'parts.json')))) : '';
    const paintingBytes = encodePngBytes(result.paintingInRig);
    const cliWant = serializeParts({ ...EXPECTED_PARTS, painting_in_rig: {
      path: 'painting_in_rig.png', sha256: createHash('sha256').update(paintingBytes).digest('hex'), resample: 'lanczos3-rgb-opaque',
    } });
    const paintingSame = r1.status === 0 && Buffer.compare(readFileSync(join(out1, 'rig', 'painting_in_rig.png')), paintingBytes) === 0;
    say(
      'AS07_THE_CLI_WRITES_THE_SAME_BYTES_TWICE_AND_THE_RECORD_READS_BACK',
      r1.status === 0 && r2.status === 0 && same && paintingSame && readBack === cliWant && files.length === EXPECTED_PARTS.parts.length + 6 && files.includes('rig/source_cover.json') && files.includes('rig/part_support_domains.json') && files.includes('render/recomposite_error_rig.png') && r1.out.includes('recomposite vs source: mean |d|=') && r1.out.includes('  uncovered hole 1: 2611 px at 0,0 64x64 (between "topwear" 86 px, "hair_back" 84 px, "bottomwear" 72 px, "shoes" 48 px, "face" 34 px)'),
      `exit ${r1.status}/${r2.status}; ${files.length} file(s) (${files.join(', ')}), byte-identical across two runs: ${same}; parts.json including painting_in_rig reads back equal: ${readBack === cliWant}; painting PNG equals in-memory raster: ${paintingSame}`,
      'determinism is a contract — the error map included — and the parts.json the CLI writes is the one the in-memory control checked; its one hole is printed with the box and the borders the fixture derives',
    );

    const refusedOut = join(dir, 'refused');
    writeFileSync(join(dir, 'bad.json'), JSON.stringify(assembleConfig({ plan: [...PLAN, ['neck', 'full', 'neck']] })));
    const rr = runCli(['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'bad.json'), '--out', refusedOut]);
    say(
      'AS08_A_REFUSED_ASSEMBLY_WRITES_NOTHING',
      rr.status === 1 && /^ {2}FAIL {2}ASSEMBLE_PART_OPAQUE: part "neck"/m.test(rr.out) && !existsSync(refusedOut),
      `exit ${rr.status}, "${rr.out.split('\n')[0].trim()}"; ${existsSync(refusedOut) ? `wrote ${filesUnder(refusedOut).join(', ')}` : 'the out directory was never created'}`,
      'emit only after green: a wrong file on disk outlives the console that warned about it',
    );

    const asPkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { name: string; version: string };
    const asSha256 = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');
    const asIsoUtcMs = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    const asStampFileSetFaults = (label: string, outDir: string, stamp: RunStamp | null): string[] => {
      if (stamp === null) return [`${label}: missing ${RUN_STAMP_FILE}`];
      const disk = filesUnder(outDir).filter((f) => f !== RUN_STAMP_FILE);
      const listed = stamp.outputs.map((o) => o.path);
      const missing = disk.filter((f) => !listed.includes(f));
      const extra = listed.filter((f) => !disk.includes(f));
      const faults: string[] = [];
      if (missing.length > 0) faults.push(`${label}: on disk but missing from outputs[].path: ${missing.join(', ')}`);
      if (extra.length > 0) faults.push(`${label}: in outputs[].path but not on disk: ${extra.join(', ')}`);
      return faults;
    };
    const asParentA = join(dir, 'parent-a', 'out');
    const asParentB = join(dir, 'parent-b', 'out');
    mkdirSync(join(asParentA, 'rig', 'parts'), { recursive: true });
    writeFileSync(join(asParentA, 'stray.txt'), 'stray');
    writeFileSync(join(asParentA, 'rig', 'parts', 'old.png'), 'old');
    const rParentA = runCli(args(asParentA));
    const rParentB = runCli(args(asParentB));
    const asSceneCfgPath = join(dir, 'scene-stamp.json');
    writeFileSync(asSceneCfgPath, JSON.stringify({ ...assembleConfig(), scene: {} }));
    const asSceneOut = join(dir, 'scene-stamp', 'out');
    const rSceneStamp = runCli(['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', asSceneCfgPath, '--out', asSceneOut]);
    const asSceneStampRaw = existsSync(join(asSceneOut, RUN_STAMP_FILE)) ? readFileSync(join(asSceneOut, RUN_STAMP_FILE), 'utf8') : '';
    const asSceneStamp = asSceneStampRaw !== '' ? (JSON.parse(asSceneStampRaw) as RunStamp) : null;
    const asAltOut = join(dir, 'alt-stamp', 'out');
    const rAltStamp = runCli([
      'assemble',
      '--source',
      join(dir, 'painting.png'),
      '--full',
      join(dir, 'full'),
      '--head',
      join(dir, 'head'),
      '--config',
      asSceneCfgPath,
      '--out',
      asAltOut,
      '--alt',
      `alt1=${join(dir, 'painting.png')}:${join(dir, 'full')}:${join(dir, 'head')}`,
    ]);
    const asAltStampRaw = existsSync(join(asAltOut, RUN_STAMP_FILE)) ? readFileSync(join(asAltOut, RUN_STAMP_FILE), 'utf8') : '';
    const asAltStamp = asAltStampRaw !== '' ? (JSON.parse(asAltStampRaw) as RunStamp) : null;
    const asReusedOut = join(dir, 'reused-assemble', 'out');
    const rReusedGreen = runCli(args(asReusedOut));
    const asReusedHadStamp = rReusedGreen.status === 0 && existsSync(join(asReusedOut, RUN_STAMP_FILE));
    const rReusedRed = runCli(['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'bad.json'), '--out', asReusedOut]);
    const asStamp1Raw = existsSync(join(out1, RUN_STAMP_FILE)) ? readFileSync(join(out1, RUN_STAMP_FILE), 'utf8') : '';
    const asStamp2Raw = existsSync(join(out2, RUN_STAMP_FILE)) ? readFileSync(join(out2, RUN_STAMP_FILE), 'utf8') : '';
    const asStampARaw = existsSync(join(asParentA, RUN_STAMP_FILE)) ? readFileSync(join(asParentA, RUN_STAMP_FILE), 'utf8') : '';
    const asStampBRaw = existsSync(join(asParentB, RUN_STAMP_FILE)) ? readFileSync(join(asParentB, RUN_STAMP_FILE), 'utf8') : '';
    const asStamp1 = asStamp1Raw !== '' ? (JSON.parse(asStamp1Raw) as RunStamp) : null;
    const asStamp2 = asStamp2Raw !== '' ? (JSON.parse(asStamp2Raw) as RunStamp) : null;
    const asStampA = asStampARaw !== '' ? (JSON.parse(asStampARaw) as RunStamp) : null;
    const asStampB = asStampBRaw !== '' ? (JSON.parse(asStampBRaw) as RunStamp) : null;
    const stripAsTimes = (s: RunStamp): RunStamp => ({ ...s, started_at: 'T0', finished_at: 'T1' });
    const expectedAsOutputs = [...files].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((p) => ({ path: p, sha256: asSha256(join(out1, p)) }));
    const asEqFaults = [
      ...asStampFileSetFaults('plain', out1, asStamp1),
      ...asStampFileSetFaults('scene', asSceneOut, asSceneStamp),
      ...asStampFileSetFaults('scene+alt', asAltOut, asAltStamp),
    ];
    const asPlantedMissing =
      asSceneStamp === null
        ? []
        : asStampFileSetFaults('planted-missing', asSceneOut, {
            ...asSceneStamp,
            outputs: asSceneStamp.outputs.filter((o) => o.path !== `render/${FIGURE_MASK_FILE}`),
          });
    const asPlantedExtra =
      asSceneStamp === null
        ? []
        : asStampFileSetFaults('planted-extra', asSceneOut, {
            ...asSceneStamp,
            outputs: [...asSceneStamp.outputs, { path: 'rig/ghost.json', sha256: '0'.repeat(64) }],
          });
    const asEqualityOk =
      rSceneStamp.status === 0 &&
      rAltStamp.status === 0 &&
      asSceneStamp !== null &&
      asAltStamp !== null &&
      asSceneStamp.outputs.some((o) => o.path === `render/${FIGURE_MASK_FILE}`) &&
      asAltStamp.outputs.some((o) => o.path === 'rig/parts/alt1_face.png') &&
      asEqFaults.length === 0 &&
      asPlantedMissing.join(';') === `planted-missing: on disk but missing from outputs[].path: render/${FIGURE_MASK_FILE}` &&
      asPlantedExtra.join(';') === 'planted-extra: in outputs[].path but not on disk: rig/ghost.json';
    const asStamp1Valid =
      asStamp1 !== null &&
      Object.keys(asStamp1).join(',') === 'spec,package,command,route,started_at,finished_at,config,inputs,wrapper_pngs,outputs' &&
      asStamp1.route === 'see-through' &&
      Object.keys(asStamp1.package).join(',') === 'name,version' &&
      Object.keys(asStamp1.config).join(',') === 'path,sha256' &&
      asStamp1.spec === RUN_STAMP_SPEC &&
      asStamp1.package.name === asPkg.name &&
      asStamp1.package.version === asPkg.version &&
      asStamp1.command === 'assemble' &&
      asIsoUtcMs.test(asStamp1.started_at) &&
      asIsoUtcMs.test(asStamp1.finished_at) &&
      Date.parse(asStamp1.started_at) <= Date.parse(asStamp1.finished_at) &&
      asStamp1.config.path === '../config.json' &&
      asStamp1.config.sha256 === asSha256(join(dir, 'config.json')) &&
      JSON.stringify(asStamp1.outputs) === JSON.stringify(expectedAsOutputs) &&
      asStamp1.outputs.every((o) => Object.keys(o).join(',') === 'path,sha256' && !o.path.startsWith('/') && !o.path.startsWith('~') && o.path !== RUN_STAMP_FILE);
    const asStrayExcluded =
      asStampA !== null &&
      existsSync(join(asParentA, 'stray.txt')) &&
      existsSync(join(asParentA, 'rig', 'parts', 'old.png')) &&
      JSON.stringify(asStampA.outputs) === JSON.stringify(expectedAsOutputs);
    const asParentsMatch =
      rParentA.status === 0 &&
      rParentB.status === 0 &&
      asStampA !== null &&
      asStampB !== null &&
      asStampA.config.path === '../../config.json' &&
      asStampB.config.path === '../../config.json' &&
      asStampARaw !== asStampBRaw &&
      rigJsonText(stripAsTimes(asStampA)) === rigJsonText(stripAsTimes(asStampB)) &&
      asStamp1 !== null &&
      asStamp2 !== null &&
      asStamp1Raw !== asStamp2Raw &&
      rigJsonText(stripAsTimes(asStamp1)) === rigJsonText(stripAsTimes(asStamp2));
    const asRefusedNoStamp =
      !existsSync(join(refusedOut, RUN_STAMP_FILE)) &&
      asReusedHadStamp &&
      rReusedRed.status === 1 &&
      !existsSync(join(asReusedOut, RUN_STAMP_FILE));
    const asPlantedBadSha = asStamp1 !== null && JSON.stringify({ ...asStamp1, config: { ...asStamp1.config, sha256: 'f'.repeat(64) } }) !== JSON.stringify(asStamp1);
    say(
      'AS1165_ASSEMBLE_WRITES_RUN_STAMP_WITH_RELATIVE_PATHS_AND_DISK_HASHES_AND_NONE_WHEN_REFUSED',
      asStamp1Valid && same && asStrayExcluded && asParentsMatch && asRefusedNoStamp && asPlantedBadSha && asEqualityOk,
      `spec ${asStamp1?.spec ?? 'none'}, package ${asStamp1?.package.name ?? 'none'}@${asStamp1?.package.version ?? 'none'}, command ${asStamp1?.command ?? 'none'}, config.path ${asStamp1?.config.path ?? 'none'} (under parent-a/parent-b: ${asStampA?.config.path ?? 'none'}/${asStampB?.config.path ?? 'none'}), ${asStamp1?.outputs.length ?? 0} output hash(es) match disk (stray.txt & rig/parts/old.png excluded: ${asStrayExcluded}): ${asStamp1Valid}; fresh-dir file-set equality (plain ${asStamp1?.outputs.length ?? 0}, scene ${asSceneStamp?.outputs.length ?? 0}, scene+alt ${asAltStamp?.outputs.length ?? 0} files): ${asEqFaults.length === 0 ? 'exact' : asEqFaults.join(' | ')} (planted drop -> "${asPlantedMissing.join(';')}"); two runs differ only in started_at/finished_at: ${asParentsMatch}; green->refused clears ${RUN_STAMP_FILE}: ${asRefusedNoStamp}`,
      'issue #1165: assemble writes run.json (spec rig-run/1) beside its outputs only after green, clears any prior run.json before starting, lists the exact stage outputs on disk, and reads timestamps in cli.ts',
    );

    const runCliInCwd = (cwdDir: string, cliArgs: string[]): { status: number; out: string } => {
      const r = spawnSync('bun', [join(ROOT, 'cli.ts'), ...cliArgs], {
        cwd: cwdDir,
        encoding: 'utf8',
        env: { ...process.env, SOURCE_DATE_EPOCH: '1762560000' },
      });
      return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
    };
    const asStampInputFaults = (outDir: string, stamp: RunStamp | null, expectedRoles: readonly string[]): string[] => {
      if (stamp === null) return ['missing run.json'];
      if (!Array.isArray(stamp.inputs)) return ['missing inputs array'];
      const faults: string[] = [];
      const roles = stamp.inputs.map((e) => (e !== null && typeof e === 'object' && 'role' in e ? String(e.role) : 'null')).join(',');
      if (roles !== expectedRoles.join(',')) faults.push(`inputs roles are ${roles}; expected ${expectedRoles.join(',')}`);
      stamp.inputs.forEach((entry, idx) => {
        if (entry === null || typeof entry !== 'object') {
          faults.push(`inputs[${idx}] is not an object`);
          return;
        }
        const keys = Object.keys(entry).join(',');
        if (keys !== 'role,path,sha256') faults.push(`inputs[${idx}] keys are ${keys}; expected role,path,sha256`);
        if (entry.path.startsWith('/') || entry.path.startsWith('~') || entry.path.includes('\\')) {
          faults.push(`inputs[${idx}] (${entry.role}): path "${entry.path}" is not a clean --out-relative path`);
          return;
        }
        const resolved = join(outDir, ...entry.path.split('/'));
        if (!existsSync(resolved)) {
          faults.push(`inputs[${idx}] (${entry.role}): "${entry.path}" does not exist from --out`);
          return;
        }
        if (statSync(resolved).isDirectory()) {
          faults.push(`inputs[${idx}] (${entry.role}): "${entry.path}" names a directory rather than the hashed file`);
          return;
        }
        const actualSha = asSha256(resolved);
        if (entry.sha256 !== actualSha) {
          faults.push(`inputs[${idx}] (${entry.role}): sha256 is ${entry.sha256}; disk has ${actualSha}`);
        }
      });
      return faults;
    };
    const asInputsOut = join(dir, 'stamp-inputs', 'out');
    const rInputsThree = runCliInCwd(dir, ['assemble', '--source', 'painting.png', '--full', 'full', '--head', 'head', '--config', 'config.json', '--out', 'stamp-inputs/out']);
    const asInputsStamp = existsSync(join(asInputsOut, RUN_STAMP_FILE))
      ? (JSON.parse(readFileSync(join(asInputsOut, RUN_STAMP_FILE), 'utf8')) as RunStamp)
      : null;
    const expectedThreeInputs = [
      { role: 'source', path: '../../painting.png', sha256: asSha256(join(dir, 'painting.png')) },
      { role: 'full', path: '../../full/layers.json', sha256: asSha256(join(dir, 'full', 'layers.json')) },
      { role: 'head', path: '../../head/layers.json', sha256: asSha256(join(dir, 'head', 'layers.json')) },
    ];
    const asInputsRebuildOut = join(dir, 'stamp-inputs', 'rebuilt');
    mkdirSync(asInputsRebuildOut, { recursive: true });
    const rebuildArgs =
      asInputsStamp?.inputs === undefined
        ? []
        : [
            'assemble',
            ...asInputsStamp.inputs.flatMap((entry) => [`--${entry.role}`, entry.path]),
            '--config',
            asInputsStamp.config.path,
            '--out',
            '.',
          ];
    const rInputsRebuild = rebuildArgs.length === 0 ? { status: 1, out: 'no inputs' } : runCliInCwd(asInputsRebuildOut, rebuildArgs);
    const asInputsFiles = existsSync(asInputsOut) ? filesUnder(asInputsOut) : [];
    const asRebuildFiles = existsSync(asInputsRebuildOut) ? filesUnder(asInputsRebuildOut) : [];
    const asRebuildIdentical =
      rInputsThree.status === 0 &&
      rInputsRebuild.status === 0 &&
      asInputsFiles.length > 0 &&
      asInputsFiles.join(',') === asRebuildFiles.join(',') &&
      asInputsFiles.every((f) => Buffer.compare(readFileSync(join(asInputsOut, f)), readFileSync(join(asInputsRebuildOut, f))) === 0);
    const asSingleDir = join(dir, 'stamp-single');
    writeArtistFixture(asSingleDir);
    const rInputsSingle = runCliInCwd(asSingleDir, ['assemble', '--source', 'painting.png', '--full', 'art.psd', '--config', 'config.json', '--out', 'out']);
    const asSingleStamp = existsSync(join(asSingleDir, 'out', RUN_STAMP_FILE))
      ? (JSON.parse(readFileSync(join(asSingleDir, 'out', RUN_STAMP_FILE), 'utf8')) as RunStamp)
      : null;
    const expectedSingleInputs = [
      { role: 'source', path: '../painting.png', sha256: asSha256(join(asSingleDir, 'painting.png')) },
      { role: 'full', path: '../art.psd', sha256: asSha256(join(asSingleDir, 'art.psd')) },
    ];
    const asSingleWrapper = exportLayers(readPsdLayers(join(asSingleDir, 'art.psd')), join(asSingleDir, 'wrapper'));
    const asSingleWrapperOut = join(asSingleDir, 'wrapper-out');
    const rSingleWrapper = runCliInCwd(asSingleDir, ['assemble', '--source', 'painting.png', '--full', 'wrapper', '--config', 'config.json', '--out', 'wrapper-out']);
    const asSingleWrapperStamp = readWrapperPngStamp(asSingleWrapperOut);
    const exportFromPsd = runCliInCwd(asSingleDir, ['layers', '--export', 'psd-export', 'art.psd']);
    const assemblePsdExport = runCliInCwd(asSingleDir, ['assemble', '--source', 'painting.png', '--full', 'psd-export', '--config', 'config.json', '--out', 'psd-export-out']);
    const psdExportStamp = readWrapperPngStamp(join(asSingleDir, 'psd-export-out'));
    const authoredRoute = (stamp: RunStamp | null | undefined): boolean =>
      stamp?.route === 'layered-file' && Object.keys(stamp)[3] === 'route';
    say('AS1688_ASSEMBLE_ROUTE_IS_BOUND_TO_THE_INPUT_FORM',
      rInputsSingle.status === 0 && authoredRoute(asSingleStamp) &&
        exportFromPsd.status === 0 && assemblePsdExport.status === 0 && authoredRoute(psdExportStamp) &&
        rSingleWrapper.status === 0 && asSingleWrapperStamp != null && !Object.hasOwn(asSingleWrapperStamp, 'route') &&
        asStamp1?.route === 'see-through' && !authoredRoute(asStamp1) &&
        !existsSync(join(asSingleDir, 'out', 'rig', RUN_STAMP_FILE)),
      `PSD ${asSingleStamp?.route}; immediate PSD export ${psdExportStamp?.route}; undeclared wrapper ${asSingleWrapperStamp?.route}; two-run wrapper ${asStamp1?.route}`,
      'The same single-run layers without an export declaration do not prove an authored route. The two-run wrapper cannot enter the layered-file branch.');
    const expectedSingleWrapperPngs = asSingleWrapper.files.map(file => ({
      role: 'full', path: basename(file), sha256: asSha256(file),
    })).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    say('AS1651_ASSEMBLE_STAMP_RECORDS_ONLY_FULL_FOR_A_SINGLE_WRAPPER_AND_OMITS_PNGS_FOR_PSD',
      rSingleWrapper.status === 0 && rInputsSingle.status === 0 && expectedSingleWrapperPngs.length > 0
        && JSON.stringify(asSingleWrapperStamp?.wrapper_pngs) === JSON.stringify(expectedSingleWrapperPngs)
        && asSingleWrapperStamp?.inputs?.map(row => row.role).join(',') === 'source,full'
        && asSingleStamp !== null && !Object.hasOwn(asSingleStamp, 'wrapper_pngs'),
      `wrapper/PSD exits ${rSingleWrapper.status}/${rInputsSingle.status}; wrapper rows ${asSingleWrapperStamp?.wrapper_pngs?.length ?? 0}; PSD field present ${asSingleStamp !== null && Object.hasOwn(asSingleStamp, 'wrapper_pngs')}`,
      'The same artist layers enter as one wrapper or one PSD. Omitted head adds no role; an all-PSD run has no wrapper_pngs property.');
    const threeInputFaults = asStampInputFaults(asInputsOut, asInputsStamp, ['source', 'full', 'head']);
    const singleInputFaults = asStampInputFaults(join(asSingleDir, 'out'), asSingleStamp, ['source', 'full']);
    const plantedWrongInputHash =
      asInputsStamp?.inputs === undefined
        ? []
        : asStampInputFaults(
            asInputsOut,
            {
              ...asInputsStamp,
              inputs: asInputsStamp.inputs.map((e, i) => (i === 1 ? { ...e, sha256: '0'.repeat(64) } : e)),
            },
            ['source', 'full', 'head'],
          );
    const plantedMissingInput =
      asInputsStamp?.inputs === undefined
        ? []
        : asStampInputFaults(asInputsOut, { ...asInputsStamp, inputs: asInputsStamp.inputs.slice(0, 2) }, ['source', 'full', 'head']);
    const plantedSwappedInputOrder =
      asInputsStamp?.inputs === undefined
        ? []
        : asStampInputFaults(
            asInputsOut,
            { ...asInputsStamp, inputs: [asInputsStamp.inputs[1], asInputsStamp.inputs[0], asInputsStamp.inputs[2]] },
            ['source', 'full', 'head'],
          );
    const plantedGuessedHead =
      asSingleStamp?.inputs === undefined
        ? []
        : asStampInputFaults(
            join(asSingleDir, 'out'),
            { ...asSingleStamp, inputs: [...asSingleStamp.inputs, { role: 'head', path: '../art.psd', sha256: expectedSingleInputs[1].sha256 }] },
            ['source', 'full'],
          );
    const asSharedManifestDir = join(dir, 'shared');
    const asSymlinkFullDir = join(dir, 'symlink-full');
    mkdirSync(asSharedManifestDir, { recursive: true });
    mkdirSync(asSymlinkFullDir, { recursive: true });
    copyFileSync(join(dir, 'full', 'layers.json'), join(asSharedManifestDir, 'manifest.json'));
    for (const entry of readdirSync(join(dir, 'full'))) {
      if (entry !== 'layers.json') cpSync(join(dir, 'full', entry), join(asSymlinkFullDir, entry), { recursive: true });
    }
    symlinkSync('../shared/manifest.json', join(asSymlinkFullDir, 'layers.json'));
    const asSymlinkOut = join(dir, 'stamp-symlink', 'out');
    const rInputsSymlink = runCliInCwd(dir, ['assemble', '--source', 'painting.png', '--full', 'symlink-full/layers.json', '--head', 'head', '--config', 'config.json', '--out', 'stamp-symlink/out']);
    const asSymlinkStamp = existsSync(join(asSymlinkOut, RUN_STAMP_FILE))
      ? (JSON.parse(readFileSync(join(asSymlinkOut, RUN_STAMP_FILE), 'utf8')) as RunStamp)
      : null;
    const expectedSymlinkInputs = [
      { role: 'source', path: '../../painting.png', sha256: asSha256(join(dir, 'painting.png')) },
      { role: 'full', path: '../../symlink-full/layers.json', sha256: asSha256(join(asSharedManifestDir, 'manifest.json')) },
      { role: 'head', path: '../../head/layers.json', sha256: asSha256(join(dir, 'head', 'layers.json')) },
    ];
    const asSymlinkRebuildOut = join(dir, 'stamp-symlink', 'rebuilt');
    mkdirSync(asSymlinkRebuildOut, { recursive: true });
    const symlinkRebuildArgs =
      asSymlinkStamp?.inputs === undefined
        ? []
        : [
            'assemble',
            ...asSymlinkStamp.inputs.flatMap((entry) => [`--${entry.role}`, entry.path]),
            '--config',
            asSymlinkStamp.config.path,
            '--out',
            '.',
          ];
    const rSymlinkRebuild = symlinkRebuildArgs.length === 0 ? { status: 1, out: 'no inputs' } : runCliInCwd(asSymlinkRebuildOut, symlinkRebuildArgs);
    const asSymlinkFiles = existsSync(asSymlinkOut) ? filesUnder(asSymlinkOut) : [];
    const asSymlinkRebuildFiles = existsSync(asSymlinkRebuildOut) ? filesUnder(asSymlinkRebuildOut) : [];
    const asSymlinkRebuildIdentical =
      rInputsSymlink.status === 0 &&
      rSymlinkRebuild.status === 0 &&
      asSymlinkFiles.length > 0 &&
      asSymlinkFiles.join(',') === asSymlinkRebuildFiles.join(',') &&
      asSymlinkFiles.every((f) => Buffer.compare(readFileSync(join(asSymlinkOut, f)), readFileSync(join(asSymlinkRebuildOut, f))) === 0);
    const symlinkInputFaults = asStampInputFaults(asSymlinkOut, asSymlinkStamp, ['source', 'full', 'head']);
    const realpathMutantFullPath = relative(realpathSync(resolve(asSymlinkOut)), realpathSync(resolve(dir, 'symlink-full/layers.json'))).split(sep).join('/');
    const rRealpathMutantRebuild = runCliInCwd(asSymlinkOut, ['assemble', '--source', '../../painting.png', '--full', realpathMutantFullPath, '--head', '../../head/layers.json', '--config', '../../config.json', '--out', '../mutant-out']);
    const realpathMutantFails =
      realpathMutantFullPath === '../../shared/manifest.json' &&
      realpathMutantFullPath !== asSymlinkStamp?.inputs?.[1]?.path &&
      rRealpathMutantRebuild.status === 1 &&
      rRealpathMutantRebuild.out.includes('LAYERS_INPUT_KIND:') &&
      !existsSync(join(dir, 'stamp-symlink', 'mutant-out'));
    say(
      'AS1316_ASSEMBLE_RUN_STAMP_RECORDS_CWD_RELATIVE_INPUTS_OMITS_ABSENT_HEAD_AND_REPRODUCES_OUTPUTS_ON_RERUN',
      threeInputFaults.length === 0 &&
        singleInputFaults.length === 0 &&
        symlinkInputFaults.length === 0 &&
        JSON.stringify(asInputsStamp?.inputs) === JSON.stringify(expectedThreeInputs) &&
        JSON.stringify(asSingleStamp?.inputs) === JSON.stringify(expectedSingleInputs) &&
        JSON.stringify(asSymlinkStamp?.inputs) === JSON.stringify(expectedSymlinkInputs) &&
        asRebuildIdentical &&
        asSymlinkRebuildIdentical &&
        realpathMutantFails &&
        plantedWrongInputHash.length === 1 &&
        plantedWrongInputHash[0].startsWith('inputs[1] (full): sha256 is 0000000000000000000000000000000000000000000000000000000000000000; disk has ') &&
        plantedMissingInput.join(';') === 'inputs roles are source,full; expected source,full,head' &&
        plantedSwappedInputOrder.join(';') === 'inputs roles are full,source,head; expected source,full,head' &&
        plantedGuessedHead.join(';') === 'inputs roles are source,full,head; expected source,full',
      `3-input stamp inputs=${JSON.stringify(asInputsStamp?.inputs ?? null)} (faults: ${threeInputFaults.join('; ') || 'none'}); 2-input (no --head) inputs=${JSON.stringify(asSingleStamp?.inputs ?? null)} (faults: ${singleInputFaults.join('; ') || 'none'}); symlinked layers.json inputs[1]=${JSON.stringify(asSymlinkStamp?.inputs?.[1] ?? null)} (rebuild byte-identical across ${asSymlinkFiles.length} file(s): ${asSymlinkRebuildIdentical}; realpath mutant "${realpathMutantFullPath}" fails LAYERS_INPUT_KIND exit ${rRealpathMutantRebuild.status}: ${realpathMutantFails}); rebuild from recorded inputs byte-identical across ${asInputsFiles.length} file(s) (incl. ${RUN_STAMP_FILE}): ${asRebuildIdentical}; planted wrong full hash -> "${plantedWrongInputHash.join(';')}", planted missing head -> "${plantedMissingInput.join(';')}", planted swapped order -> "${plantedSwappedInputOrder.join(';')}", planted guessed head -> "${plantedGuessedHead.join(';')}"`,
      'issues #1316, #1554: assemble run.json records inputs (source, full, and head when given) in fixed order with --out-relative paths by the per-platform link rule (naming layers.json for directories and preserving symlinked file spellings) and matching file sha256 hashes, omits an ungiven input, and rerunning assemble from --out reproduces every output byte for byte',
    );

    // Issue #233: a full-run body no planned part covers is named, by the proposer and by the assemble summary
    // (fixtures/assemble_fixture.ts, "The uncovered-body twins", derives every figure below).
    const tailDir = join(dir, 'tail');
    writeAssembleFixture(tailDir, assembleConfig({ plan: EXPECTED_PROPOSAL.plan, extend: EXPECTED_PROPOSAL.extend_below_crop }), flatPainting(), { full: TAIL_FULL_LAYERS, head: TAIL_HEAD_LAYERS });
    const tailBase = fixtureInput(tailDir);
    const g0 = { sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE };
    const tailProp = proposePlan(tailBase.full, tailBase.head, g0);
    const tb = TAIL_BODY;
    const tailNote =
      `back hair: the full run's layer holds a body of ${tb.px} rig px at ${tb.x},${tb.y} ${tb.w}x${tb.h} that no planned part covers (a body: at least 150 rig px past a 5x5 opening); ` +
      'hair_back takes the head run\'s "back hair"; extend_below_crop continues a head-run part only from the columns where it reaches the head crop\'s bottom line (alpha above 128 on rig row 26), and hair_back reaches it nowhere ' +
      '-> take hair_back from the full run (["hair_back", "full", "back hair"]), or add the full-run layer as a second part drawn just behind hair_back';
    const tailWant = { ...EXPECTED_PROPOSAL, notes: [EXPECTED_HEADWEAR_NOTE, tailNote, ...EXPECTED_UNPLANNED_NOTES] };
    say(
      'AS58_PROPOSE_PLAN_NAMES_A_FULL_RUN_BODY_THE_HEAD_RUN_PART_DOES_NOT_REACH',
      JSON.stringify(tailProp) === JSON.stringify(tailWant),
      `a head-run bob that stops above the crop line and a full-run tail beside it -> notes: ${tailProp.notes.join(' | ')}`,
      'the plan is printed before anything is assembled; a tail extend_below_crop cannot reach is lost whole, and notes: [] told the author nothing — the note names the layer, the body, the rule that skipped it and the continuation',
    );

    const bandDir = join(dir, 'band');
    writeAssembleFixture(bandDir, assembleConfig(), flatPainting(), { full: BAND_FULL_LAYERS, head: HEAD_LAYERS });
    const bandBase = fixtureInput(bandDir);
    const bandProp = proposePlan(bandBase.full, bandBase.head, g0);
    const baseProp = proposePlan(base.full, base.head, g0);
    const quietNotes = (p: { notes: string[] }): boolean => p.notes.every((n) => !n.includes('no planned part covers'));
    say(
      'AS59_HAIR_CONTINUED_BELOW_THE_CROP_AND_A_SEAM_BAND_ARE_NOT_UNCOVERED_BODIES',
      JSON.stringify(baseProp) === JSON.stringify(EXPECTED_PROPOSAL) && JSON.stringify(bandProp) === JSON.stringify(EXPECTED_PROPOSAL) && quietNotes(baseProp) && quietNotes(bandProp),
      `hair reaching the crop line, continued: notes ${JSON.stringify(baseProp.notes)}; the same hair grown by a ${BAND_PX}-px band (over the 150 bar, no 5x5 square inside): notes ${JSON.stringify(bandProp.notes)}`,
      'extend_below_crop covers a lock that reaches the crop line, as today, so nothing is said; and the two runs\' silhouettes of one layer differ by a few pixels all round, a long band that is no hair — the opening is what keeps the note off every outline',
    );

    // Issue #308: every tag a layer of either run holds that no row takes is named once, with why. Derived by hand
    // (fixtures/assemble_fixture.ts, EXPECTED_UNPLANNED_NOTES): the flat fixture leaves out footwear (120 run px, under
    // the 150 floor) and the full run's neck (a head tag, all ghost); the planted twins below move one fact each.
    const px = '(px: run pixels of alpha above 8 after ghost clean-up)';
    const inNoRow = (p: { notes: string[] }): string[] => p.notes.filter((n) => n.includes(': in no plan row — '));
    const namedOnce = (p: { plan: unknown[]; notes: string[] }, full: LayerSet, head: LayerSet): string[] => {
      const rows = new Set((p.plan as PlanEntry[]).map((e) => e[2]));
      const tags = [...new Set([...full.layers, ...head.layers].map((l) => l.name))];
      return tags.filter((t) => (rows.has(t) ? 1 : 0) + p.notes.filter((n) => n.startsWith(`${t}: in no plan row — `)).length !== 1);
    };
    // The footwear grown to 20 x 8 = 160 px, over the floor: proposed as shoes, in the full run's draw order after topwear, and named no more.
    const grownFull = withLayer(base.full, paintedLayer('footwear', [10, 54, 20, 8], () => [100, 60, 40, 255]));
    const grown = proposePlan(grownFull, base.head, g0);
    // A head-run eyewear of 20 x 10 = 200 px: over the floor, but eyewear is no head tag, and the full run holds none.
    const eyeHead = withLayer(base.head, paintedLayer('eyewear', [0, 0, 20, 10], () => [100, 60, 40, 255]));
    const eyed = proposePlan(base.full, eyeHead, g0);
    const eyewearNote = `eyewear: in no plan row — full run: no layer; head run: 200 px, but the proposer takes eyewear from the full run only (it is not one of PROPOSE_HEAD_TAGS, src/assemble.ts) ${px}`;
    say(
      'AS231_PROPOSE_PLAN_NAMES_EVERY_LAYER_IN_NO_ROW_ONCE_WITH_WHY',
      JSON.stringify(inNoRow(baseProp)) === JSON.stringify(EXPECTED_UNPLANNED_NOTES) &&
        namedOnce(baseProp, base.full, base.head).length === 0 &&
        JSON.stringify(grown.plan.map((e) => e[0])) === JSON.stringify(['hair_back', 'bottomwear', 'topwear', 'shoes', 'hairpin', 'face']) &&
        JSON.stringify(inNoRow(grown)) === JSON.stringify([EXPECTED_UNPLANNED_NOTES[1]]) &&
        namedOnce(grown, grownFull, base.head).length === 0 &&
        JSON.stringify(eyed.plan) === JSON.stringify(EXPECTED_PROPOSAL.plan) &&
        JSON.stringify(inNoRow(eyed)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, eyewearNote]) &&
        namedOnce(eyed, base.full, eyeHead).length === 0,
      `flat fixture: ${JSON.stringify(inNoRow(baseProp))}; tags named other than once: ${JSON.stringify(namedOnce(baseProp, base.full, base.head))}; footwear grown to 160 px -> plan ${grown.plan.map((e) => e[0]).join(', ')}, in-no-row notes ${JSON.stringify(inNoRow(grown).map((n) => n.split(':')[0]))}; a 200-px head-run eyewear -> ${JSON.stringify(inNoRow(eyed).at(-1) ?? null)}`,
      'issue #308: a run of 29 layers drafted a plan of 22 rows with notes: [] — the reader could not tell an empty layer from one no rule takes from one left out by mistake; each is named once with its count and the line or the rule, and a layer the plan takes is named by none',
    );

    // nose: never planned (the reference's rule) at any size, and the note says what a nose part would buy.
    const noseHead = (n: number): LayerSet => withLayer(base.head, paintedLayer('nose', [30, 30, 8, 8], (i) => (i < n ? [100, 60, 40, 255] : null)));
    const noseNote = (counts: string, how: string): string =>
      `nose: in no plan row — the proposer never plans nose (the reference implementation's rule, which this port keeps); ${counts} ${px}; ${how}`;
    const addRow =
      'propose reads the head\'s pitch (where the nose sits between the eye midpoint and the mouth) only off a part tagged nose, and without one prints "not read: no part tagged nose"; to have it read, add ["nose", "head", "nose"] to assemble.plan after the row that takes "face" (the head run\'s layer holds the more of it) and run assemble and propose again';
    // 48 px (six rows of the 8 x 8 box): under the floor, kept by the ghost rule (one component of at least 40 px); 64 px: the whole box, still under the floor.
    const small = proposePlan(base.full, noseHead(48), g0);
    const whole = proposePlan(base.full, noseHead(64), g0);
    const blank = proposePlan(base.full, noseHead(0), g0);
    const wantSmall = noseNote('full run no layer, head run 48 px', addRow);
    const wantWhole = noseNote('full run no layer, head run 64 px', addRow);
    const wantBlank = noseNote('full run no layer, head run 0 px', "neither run's layer holds a pixel, so there is no nose part to add");
    say(
      'AS232_NOSE_IS_NAMED_AS_NEVER_PLANNED_WITH_THE_ROW_THAT_LETS_PROPOSE_READ_THE_PITCH',
      JSON.stringify(small.plan) === JSON.stringify(EXPECTED_PROPOSAL.plan) &&
        JSON.stringify(inNoRow(small)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, wantSmall]) &&
        JSON.stringify(inNoRow(whole)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, wantWhole]) &&
        JSON.stringify(inNoRow(blank)) === JSON.stringify([...EXPECTED_UNPLANNED_NOTES, wantBlank]),
      `48 px -> ${JSON.stringify(inNoRow(small).at(-1) ?? null)}; 0 px -> ${JSON.stringify(inNoRow(blank).at(-1) ?? null)}`,
      "issue #308: propose said 'the nose sits — (not read: no part tagged nose)' and was the first to mention the layer at all; the plan step is where the author can still add the row, so it says the layer existed, that leaving it out is the rule, and what adding it buys",
    );

    const tailRun = assemble({ ...tailBase, seamRule: 'near-white' });
    const tailLines = tailRun.uncovered.map((d) => uncoveredLine(d));
    const tailLine =
      `uncovered: ${tb.px} of the ${TAIL_UNCOVERED_ERROR_PX} uncovered error px lie on the full run's "back hair", in a body of ${tb.px} px at ${tb.x},${tb.y} ${tb.w}x${tb.h}; ` +
      'hair_back takes the head run\'s "back hair"; extend_below_crop continues a head-run part only from the columns where it reaches the head crop\'s bottom line (alpha above 128 on rig row 26), and hair_back reaches it nowhere';
    const hb = HEADWEAR_BODY;
    const headwearLine = `uncovered: ${hb.px} of the 2611 uncovered error px lie on the full run's "headwear", in a body of ${hb.px} px at ${hb.x},${hb.y} ${hb.w}x${hb.h}; the plan takes no part from "headwear"`;
    const proposedRun = assemble({ ...base, plan: EXPECTED_PROPOSAL.plan as PlanEntry[], extend: EXPECTED_PROPOSAL.extend_below_crop as Extend[], seamRule: 'near-white' });
    say(
      'AS60_THE_ASSEMBLE_SUMMARY_NAMES_THE_FULL_RUN_LAYER_ITS_UNCOVERED_ERROR_LIES_ON',
      tailRun.figures.uncoveredErrorPx === TAIL_UNCOVERED_ERROR_PX && tailLines.length === 1 && tailLines[0] === tailLine && r1.out.includes(`\n${headwearLine}\n`) && result.uncovered.length === 1 && proposedRun.uncovered.length === 0,
      `the tail twin on its proposed plan: ${tailLines.join(' | ') || 'no line'}; the flat fixture on its own plan, from the CLI: ${r1.out.includes(headwearLine) ? headwearLine : 'MISSING'}; the flat fixture on its proposed plan (hairpin taken, hair continued): ${proposedRun.uncovered.length} line(s)`,
      'the error map showed the lost tail and the summary said only a count; the line puts the layer, the body and the rule into the text an agent reads, and says nothing when every body is covered',
    );

    // Issue #255: the owner of a painting pixel follows the plan's draw order.
    const overDir = join(dir, 'overlap');
    writeAssembleFixture(overDir, assembleConfig({ plan: OVERLAP_PLAN, extend: [] }), flatPainting(), { full: OVERLAP_FULL, head: FRAMED_HEAD });
    const overBase = fixtureInput(overDir);
    const overRun = assemble({ ...overBase, seamRule: 'near-white' });
    const overFrame = checkGeometry({ sourceW: SOURCE_SIDE, sourceH: SOURCE_SIDE, resolution: RESOLUTION, headBox: HEAD_BOX, rigScale: RIG_SCALE });
    const overSrc = sourceInRig(overBase.source, overFrame.W, overFrame.H);
    const [sx0, sy0, sx1, sy1] = OVERLAP_SHARED;
    const rgbOff = (d: Uint8ClampedArray, i: number, rgb: readonly number[]): number => Math.max(Math.abs(d[i] - rgb[0]), Math.abs(d[i + 1] - rgb[1]), Math.abs(d[i + 2] - rgb[2]));
    const navy = (r: Raster, at: (x: number, y: number) => number): number => {
      let n = 0;
      for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) if (r.data[at(x, y) * 4 + 3] >= 250 && rgbOff(r.data, at(x, y) * 4, NAVY) !== 0) n++;
      return n;
    };
    /** The stage's figures per part, and the shared pixels of bottomwear that are not NAVY, under one owner rule (null rank = See-through's depth). */
    const overRule = (rank: number[] | null): { counts: Record<string, number[]>; stolen: number } => {
      const layers = runLayers(overBase.full, RESOLUTION);
      const rigLayers = layers.map((l) => layerToRig(l.canvas, overFrame, 'full'));
      const st = projectSource(rigLayers, overSrc, overFrame, 'full', 'core', rank);
      const counts: Record<string, number[]> = {};
      layers.forEach((l, i) => {
        let vis = 0;
        let occ = 0;
        for (let p = 0; p < overFrame.W * overFrame.H; p++) if (rigLayers[i].data[p * 4 + 3] > 8) st[i].clear.data[p] === 1 ? vis++ : occ++;
        counts[l.tag] = [st[i].taken, vis, occ];
      });
      const bi = layers.findIndex((l) => l.tag === 'bottomwear');
      return { counts, stolen: navy(rigLayers[bi], (x, y) => y * overFrame.W + x) };
    };
    const ranks = planRanks(runLayers(overBase.full, RESOLUTION).map((l) => l.tag), 'full', OVERLAP_PLAN as PlanEntry[]);
    const byPlan = overRule(ranks);
    const byDepth = overRule(null);
    const wantRule = (e: { legwear: readonly number[]; bottomwear: readonly number[]; stolen: number }): string => JSON.stringify({ counts: { legwear: e.legwear, bottomwear: e.bottomwear }, stolen: e.stolen });
    const gotRule = (g: { counts: Record<string, number[]>; stolen: number }): string => JSON.stringify({ counts: { legwear: g.counts.legwear, bottomwear: g.counts.bottomwear }, stolen: g.stolen });
    const overPart = (n: string): PlacedPart | undefined => overRun.images.find((q) => q.record.name === n);
    const skirt = overPart('bottomwear');
    const thigh = overPart('legwear');
    const stageStolen = skirt === undefined ? -1 : navy(skirt.image, (x, y) => (y - skirt.record.y) * skirt.record.w + (x - skirt.record.x));
    const stageCounts = [thigh, skirt].map((q) => (q === undefined ? null : [q.record.source_px_taken, q.record.visible_px, q.record.occluded_px]));
    let sharedErr = 0;
    for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) if (rgbOff(overRun.recomposite.data, (y * overFrame.W + x) * 4, C) > ASSEMBLE_ERROR_LIMIT) sharedErr++;
    say(
      'AS61_WHERE_DEPTH_AND_THE_PLAN_DISAGREE_THE_PART_THE_PLAN_DRAWS_IN_FRONT_TAKES_THE_SHARED_PIXELS',
      gotRule(byPlan) === wantRule(OVERLAP_EXPECTED.plan) &&
        gotRule(byDepth) === wantRule(OVERLAP_EXPECTED.depth) &&
        JSON.stringify(stageCounts) === JSON.stringify([OVERLAP_EXPECTED.plan.legwear, OVERLAP_EXPECTED.plan.bottomwear]) &&
        stageStolen === OVERLAP_EXPECTED.plan.stolen &&
        sharedErr === 0,
      `plan order (the stage): ${gotRule(byPlan)}, the stage's records [taken, visible, occluded] ${JSON.stringify(stageCounts)}, shared bottomwear px off NAVY in parts/bottomwear.png ${stageStolen}; See-through's depth: ${gotRule(byDepth)}; recomposite error px over the ${(sx1 - sx0) * (sy1 - sy0)}-px shared region ${sharedErr}`,
      'a skirt See-through puts in front of the thigh the plan draws over it: by depth the skirt takes 208 thigh pixels from the painting (its colour is inside the drift limit), a patchwork that cracks once the two parts move apart; the recomposite cannot see it (the thigh is drawn over it), so the owner rule is the only place it is decided',
    );

    // Issue #255: refusals that form a body are named, with who holds the body in the draw order.
    const driftDir = join(dir, 'drift');
    writeAssembleFixture(driftDir, assembleConfig({ plan: DRIFT_PLAN, extend: [] }), flatPainting(), { full: DRIFT_FULL, head: DRIFT_HEAD });
    const driftRun = assemble({ ...fixtureInput(driftDir), seamRule: 'near-white' });
    const db = DRIFT_BODY;
    const driftVerdictFacts = (s: string): boolean =>
      /informational/i.test(s) &&
      /no gate reads/i.test(s) &&
      /can clear/i.test(s) &&
      /or move/i.test(s) &&
      /swap, rebuild and read (?:this line )?again/i.test(s) &&
      /removing.*input layers/i.test(s) &&
      /seam.*repaints.*rule.*painting/i.test(s) &&
      !/only moves it between parts/i.test(s);
    const driftWant =
      `drift: "topwear" refuses ${db.px} px of full:topwear (its colour more than 90 off the painting, max channel), in a body of ${db.px} px at ${db.x},${db.y} ${db.w}x${db.h} (at least 150 px past a 5x5 opening); ` +
      `by the plan's draw order "face" holds ${db.px} px of it (the top-most part at alpha >= 250), "face" drawn in front of "topwear"`;
    const driftLines = driftRun.drift.map(driftLine);
    const driftCli = runCli(['assemble', '--source', join(driftDir, 'painting.png'), '--full', join(driftDir, 'full'), '--head', join(driftDir, 'head'), '--config', join(driftDir, 'config.json'), '--out', join(driftDir, 'out')]);
    say(
      'AS62_A_REFUSED_BODY_ANOTHER_PART_HOLDS_IS_NAMED_WITH_ITS_BOX_AND_THAT_PART',
      driftLines.length === 1 &&
        driftLines[0].startsWith(`${driftWant}; `) &&
        driftVerdictFacts(driftLines[0]) &&
        driftCli.status === 0 &&
        driftCli.out.includes(`\n${driftLines[0]}\n`),
      `a Z block on topwear under the head run's face: ${driftLines.join(' | ') || 'no line'}; from the CLI (exit ${driftCli.status}): ${driftLines.length === 1 && driftCli.out.includes(driftLines[0]) ? 'printed' : 'MISSING'}`,
      'refused pixels in one large body that the plan draws another part over are the signature of "this layer is not the owner here", and the log gave a count; the line names the part, the body and the part the plan puts there',
    );

    const scatterDir = join(dir, 'scatter');
    writeAssembleFixture(scatterDir, assembleConfig({ plan: [['topwear', 'full', 'topwear']], extend: [] }), flatPainting(), { full: DRIFT_SCATTER_FULL, head: FRAMED_HEAD });
    const scatterRun = assemble({ ...fixtureInput(scatterDir), seamRule: 'near-white' });
    const scatterRefused = scatterRun.parts.parts.find((q) => q.name === 'topwear')?.refused_drift_px ?? -1;
    say(
      'AS63_SCATTERED_REFUSALS_AND_A_BODY_NO_OTHER_PART_HOLDS_PRINT_NO_LINE',
      scatterRefused === DRIFT_SCATTER_PX && scatterRun.drift.length === 0 && result.parts.parts.find((q) => q.name === 'bottomwear')?.refused_drift_px === 200 && result.drift.length === 0 && overRun.drift.length === 0,
      `a Z checkerboard over topwear's core: ${scatterRefused} px refused (more than the 150 px bar), ${scatterRun.drift.length} drift line(s); the flat fixture's all-Z bottomwear, a 200-px body nothing is drawn over: ${result.drift.length}; the overlap fixture (NAVY inside the limit): ${overRun.drift.length}`,
      'a See-through layer disagrees with the painting a pixel here and there all over a real figure, and size alone would print on every part — the 5x5 opening keeps the line to a body; a body the part holds itself names no owner, and on four of five public paintings such bodies exist on parts nothing is drawn over',
    );

    // Issue #351 items 3 and 5: when a part holds its own refused body and a part drawn behind it matches the painting
    // within DRIFT_LIMIT, driftBodies names the behind part; and holeKinds partitions uncoveredErrorPx into no-layer
    // and on-a-layer components.
    const behindDir = join(dir, 'drift-behind');
    writeAssembleFixture(behindDir, assembleConfig({ plan: [['face', 'head', 'face'], ['topwear', 'full', 'topwear']], extend: [] }), flatPainting(), { full: DRIFT_FULL, head: DRIFT_HEAD });
    const behindRun = assemble({ ...fixtureInput(behindDir), seamRule: 'near-white' });
    const behindLines = behindRun.drift.map(driftLine);
    const behindWant =
      `drift: "topwear" refuses ${db.px} px of full:topwear (its colour more than 90 off the painting, max channel), in a body of ${db.px} px at ${db.x},${db.y} ${db.w}x${db.h} (at least 150 px past a 5x5 opening); ` +
      `by the plan's draw order "topwear" holds ${db.px} px of it (the top-most part at alpha >= 250); the painting is within 90 of "face" (${db.px} px at alpha >= 250, drawn behind "topwear")`;
    say(
      'AS64_A_REFUSED_BODY_MATCHED_BY_A_PART_DRAWN_BEHIND_IT_IS_NAMED_AND_HOLE_KINDS_PARTITIONS_UNCOVERED_ERROR',
      behindLines.length === 1 &&
        behindLines[0].startsWith(`${behindWant}; `) &&
        driftVerdictFacts(behindLines[0]) &&
        result.holeKinds.noLayer.px + result.holeKinds.betweenLayers.px === result.figures.uncoveredErrorPx &&
        result.holeKinds.noLayer.px === 2443 &&
        result.holeKinds.betweenLayers.px === 168 &&
        r1.out.includes('uncovered error by cause: no layer (alpha <= 8 on every layer; only assemble.patches from the painting can cover): 2443 px in 1 component(s) (largest 2443 px at 0,0 64x64); on a layer (alpha > 8 on a layer, below covered alpha 128 in the parts): 168 px in 1 component(s) (largest 168 px at 4,2 16x12)'),
      `behind drift: ${behindLines[0] ?? 'none'}; holeKinds on flat fixture: noLayer=${result.holeKinds.noLayer.px} + betweenLayers=${result.holeKinds.betweenLayers.px} = ${result.figures.uncoveredErrorPx}`,
      'issue #351: when a part drawn in front refuses a body whose painting colour matches a part drawn behind it, driftLine names that behind part; and holeKindsLine splits uncoveredErrorPx into pixels where no See-through layer has alpha > 8 (only assemble.patches can cover) vs pixels on a layer',
    );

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

    // Issue #314: the per-part line's drift= carries its scale — refused_drift_px against the part's projection
    // candidates (projected_core_px), which it is a subset of. By hand: 13 of 77 is 16.883 %, one decimal 16.9; a part
    // with no candidate has nothing to refuse. From the CLI, AS62's topwear row prints its record's two counts so.
    const driftRec = driftRun.parts.parts.find((q) => q.name === 'topwear');
    const driftRow = driftCli.out.split('\n').find((l) => l.startsWith('  topwear ')) ?? '';
    const driftCol = driftRec === undefined ? '' : `drift=${String(driftRec.refused_drift_px).padStart(5)} (${((100 * driftRec.refused_drift_px) / driftRec.projected_core_px).toFixed(1)}% of core) merged=`;
    say(
      'AS233_THE_PART_LINE_PRINTS_DRIFT_WITH_ITS_SHARE_OF_THE_PART_S_PROJECTION_CANDIDATES',
      driftShare(13, 77) === '(16.9% of core)' &&
        driftShare(0, 0) === '(no core)' &&
        driftShare(0, 5) === '(0.0% of core)' &&
        driftRec !== undefined &&
        driftRec.projected_core_px > 0 &&
        driftRow.includes(driftCol),
      `13 of 77: ${driftShare(13, 77)}; 0 of 0: ${driftShare(0, 0)}; 0 of 5: ${driftShare(0, 5)}; AS62's topwear row: ${driftRow.trim()}`,
      "issue #314: an examinee read drift=21999 on one part, far above the others, and could not tell whether it mattered — the column gave a count with nothing to read it against; it is now read against the candidates it was taken from (no bar reads it: AUTHORING §5)",
    );

    // Issue #758: when two same-run layers both have opaque inpainted synthesis off the painting by > 90 over pixels
    // where the painting matches the other layer, swapping their order in assemble.plan moves which part driftLine
    // names without removing the drift line; only replacing the input layers removes it, and driftLine and AUTHORING
    // state the verdict and facts (no gate reads it, plan draw order moves it between parts, input layers remove it,
    // seam pass repaints the holder's pixels that pass its rule at rest).
    const [mutualBaseRect, zUpper] = DRIFT_FULL[0].rects;
    const zLower = { ...zUpper, y0: 28, y1: 42 };
    const mutualFull: RunLayerSpec[] = [
      { name: 'legwear', depth: 0.6, rects: [mutualBaseRect, zUpper] },
      { name: 'bottomwear', depth: 0.4, rects: [mutualBaseRect, zLower] },
    ];
    const cleanMutualFull: RunLayerSpec[] = [
      { name: 'legwear', depth: 0.6, rects: [mutualBaseRect] },
      { name: 'bottomwear', depth: 0.4, rects: [mutualBaseRect] },
    ];
    const swapDirA = join(dir, 'drift-swap-a');
    const swapDirB = join(dir, 'drift-swap-b');
    const swapDirClean = join(dir, 'drift-swap-clean');
    const planBottomFront: Array<[string, 'full' | 'head', string]> = [
      ['legwear', 'full', 'legwear'],
      ['bottomwear', 'full', 'bottomwear'],
    ];
    const planLegFront: Array<[string, 'full' | 'head', string]> = [
      ['bottomwear', 'full', 'bottomwear'],
      ['legwear', 'full', 'legwear'],
    ];
    writeAssembleFixture(swapDirA, assembleConfig({ plan: planBottomFront, extend: [] }), flatPainting(), { full: mutualFull, head: FRAMED_HEAD });
    writeAssembleFixture(swapDirB, assembleConfig({ plan: planLegFront, extend: [] }), flatPainting(), { full: mutualFull, head: FRAMED_HEAD });
    writeAssembleFixture(swapDirClean, assembleConfig({ plan: planBottomFront, extend: [] }), flatPainting(), { full: cleanMutualFull, head: FRAMED_HEAD });
    const swapRunA = assemble({ ...fixtureInput(swapDirA), seamRule: 'near-white' });
    const swapRunB = assemble({ ...fixtureInput(swapDirB), seamRule: 'near-white' });
    const swapRunClean = assemble({ ...fixtureInput(swapDirClean), seamRule: 'near-white' });
    const swapLineA = swapRunA.drift.length === 1 ? driftLine(swapRunA.drift[0]) : '';
    const swapLineB = swapRunB.drift.length === 1 ? driftLine(swapRunB.drift[0]) : '';
    const swapBottomSeam = swapRunA.parts.parts.find((q) => q.name === 'bottomwear')?.seam_override_px ?? -1;
    const swapLegSeam = swapRunB.parts.parts.find((q) => q.name === 'legwear')?.seam_override_px ?? -1;
    const authoringAssembleRow =
      readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8')
        .split('\n')
        .find((l) => l.startsWith('| `assemble` | one line per part')) ?? '';
    const oldUniversalLine = `${behindWant}; informational: no gate reads this. The plan's draw order only moves it between parts; removing it needs different input layers. At rest, the seam pass repaints the holder's pixels that pass its rule from the painting`;
    say(
      'AS258_SWAPPING_PLAN_ORDER_MOVES_DRIFT_BETWEEN_OVERLAPPING_PARTS_WITHOUT_REMOVING_IT_AND_DRIFT_LINE_STATES_ITS_VERDICT',
      swapRunA.drift.length === 1 &&
        swapRunA.drift[0].part === 'bottomwear' &&
        swapRunA.drift[0].refusedPx === db.px &&
        swapRunA.drift[0].bodies[0]?.y === 28 &&
        swapRunA.drift[0].behind?.[0]?.part === 'legwear' &&
        swapBottomSeam === db.px &&
        swapRunB.drift.length === 1 &&
        swapRunB.drift[0].part === 'legwear' &&
        swapRunB.drift[0].refusedPx === db.px &&
        swapRunB.drift[0].bodies[0]?.y === 12 &&
        swapRunB.drift[0].behind?.[0]?.part === 'bottomwear' &&
        swapLegSeam === db.px &&
        swapRunClean.drift.length === 0 &&
        driftVerdictFacts(swapLineA) &&
        driftVerdictFacts(swapLineB) &&
        driftVerdictFacts(authoringAssembleRow) &&
        !driftVerdictFacts(behindWant) &&
        !driftVerdictFacts(oldUniversalLine) &&
        !driftVerdictFacts('informational: inputs only, no gate reads this'),
      `bottomwear in front -> drift part=${swapRunA.drift[0]?.part ?? 'none'} (${swapRunA.drift[0]?.refusedPx ?? 0} px at y=${swapRunA.drift[0]?.bodies[0]?.y ?? -1}, behind=${swapRunA.drift[0]?.behind?.[0]?.part ?? 'none'}, seam=${swapBottomSeam}); legwear in front -> drift part=${swapRunB.drift[0]?.part ?? 'none'} (${swapRunB.drift[0]?.refusedPx ?? 0} px at y=${swapRunB.drift[0]?.bodies[0]?.y ?? -1}, behind=${swapRunB.drift[0]?.behind?.[0]?.part ?? 'none'}, seam=${swapLegSeam}); clean input layers -> ${swapRunClean.drift.length} drift line(s); AUTHORING row facts=${driftVerdictFacts(authoringAssembleRow)}; planted pre-#758=${driftVerdictFacts(behindWant)}, planted old-universal=${driftVerdictFacts(oldUniversalLine)}, planted inputs-only=${driftVerdictFacts('informational: inputs only, no gate reads this')}`,
      'issue #758: reordering assemble.plan over mutually overlapping layers moves which part owns and refuses the shared core without removing the drift line, while clean input layers remove it and the seam pass repaints the holder at rest; driftLine and AUTHORING §5 state those facts and refuse the universal "only moves" claim',
    );

    // Issue #758 (PR #761 review): when two opaque layers in one run overlap and only the front one differs from the
    // painting, swapping their plan order gives ownership to the matching layer and clears the drift count to 0.
    const frontOnlyFull: RunLayerSpec[] = [
      { name: 'legwear', depth: 0.6, rects: [mutualBaseRect] },
      { name: 'bottomwear', depth: 0.4, rects: [mutualBaseRect, zLower] },
    ];
    const clearDirBefore = join(dir, 'drift-clear-before');
    const clearDirAfter = join(dir, 'drift-clear-after');
    writeAssembleFixture(clearDirBefore, assembleConfig({ plan: planBottomFront, extend: [] }), flatPainting(), { full: frontOnlyFull, head: FRAMED_HEAD });
    writeAssembleFixture(clearDirAfter, assembleConfig({ plan: planLegFront, extend: [] }), flatPainting(), { full: frontOnlyFull, head: FRAMED_HEAD });
    const clearRunBefore = assemble({ ...fixtureInput(clearDirBefore), seamRule: 'near-white' });
    const clearRunAfter = assemble({ ...fixtureInput(clearDirAfter), seamRule: 'near-white' });
    const clearLineBefore = clearRunBefore.drift.length === 1 ? driftLine(clearRunBefore.drift[0]) : '';
    say(
      'AS259_SWAPPING_PLAN_ORDER_CLEARS_DRIFT_WHEN_ONLY_THE_FRONT_PART_DIFFERS_FROM_THE_PAINTING',
      clearRunBefore.drift.length === 1 &&
        clearRunBefore.drift[0].part === 'bottomwear' &&
        clearRunBefore.drift[0].refusedPx === db.px &&
        clearRunBefore.drift[0].behind?.[0]?.part === 'legwear' &&
        driftVerdictFacts(clearLineBefore) &&
        clearRunAfter.drift.length === 0 &&
        (clearRunAfter.parts.parts.find((q) => q.name === 'legwear')?.refused_drift_px ?? -1) === 0,
      `bottomwear (mismatching) in front -> ${clearRunBefore.drift.length} drift entry on "${clearRunBefore.drift[0]?.part ?? 'none'}" (${clearRunBefore.drift[0]?.refusedPx ?? 0} px, behind="${clearRunBefore.drift[0]?.behind?.[0]?.part ?? 'none'}"); swapped so legwear (matching) is in front -> ${clearRunAfter.drift.length} drift entries (legwear refused_drift_px=${clearRunAfter.parts.parts.find((q) => q.name === 'legwear')?.refused_drift_px ?? -1})`,
      'issue #758 (PR #761): when only the front layer in the same run differs from the painting, swapping the plan ranks gives pixelOwners to the matching layer and clears the drift to 0',
    );

    runLimbCases(say, dependencies);

    // Issue #242: a scene painting. The flat fixture is one already — the painting is C everywhere and the full run
    // holds only the figure — so it is the scene fixture as it stands. Its figure, by hand: the union of the full
    // run's layers after ghost clean-up (the neck speck and the footwear speck are ghosts, removed in the run), all
    // disjoint — headwear [4, 20) x [2, 14) 192, back hair [38, 44) x [22, 44) 132, bottomwear [48, 62) x [30, 54)
    // 336, topwear [10, 30) x [20, 50) 600, footwear [10, 30) x [54, 60) 120 — 1,380 of 4,096 rig px. Inside it
    // every planned layer is covered by its part (exact C, |d| 0), and the headwear, which no plan entry takes,
    // is covered only where the head run's face [16, 28) x [8, 20) lies over it, [16, 20) x [8, 14) = 24 px: 168
    // uncovered error px, each white page over C (mean channel 565 / 3). So mean |d| = 168 x 565 / 3 / 1,380 =
    // 22.928 -> 22.93; within = 1,212 / 1,380 = 87.8 %; error = uncovered = 168; one hole, its box 4,2 16x12,
    // bordered by the face pixels with a hole pixel 8-adjacent: column 16 at rows 8..14 (the hole holds column 15,
    // rows 2..13) — 7 — and row 8 at columns 17..20 (the hole holds row 7, columns 4..19) — 4: 11 px.
    const sceneIn = fixtureInput(dir);
    const plain = assemble({ ...sceneIn, seamRule: 'near-white' });
    const sceneRun = assemble({ ...sceneIn, seamRule: 'near-white', scene: true });
    const phrase = "inside the figure (config.scene: the union of the full run's layers at alpha above 8, 1380 of 4096 rig px)";
    const sp = sceneRun.parts.scene === undefined ? null : scenePhrase(sceneRun.parts.scene, 64 * 64);
    const sceneHoles = holesLine(sceneRun.parts);
    const plainHoles = holesLine(plain.parts);
    let figureWhite = 0;
    for (let q = 0; q < 64 * 64; q++) if (sceneRun.figure !== null && sceneRun.figure.data[q * 4] === 255) figureWhite++;
    say(
      'AS103_A_SCENE_READS_THE_RECOMPOSITE_HOLES_AND_THE_REPORTED_LINE_INSIDE_THE_FIGURE_AND_SAYS_SO_FIRST',
      serializeParts(plain.parts) === serializeParts(EXPECTED_PARTS) &&
        plain.figure === null &&
        plain.figureMask === undefined &&
        !('declared_scene' in plainHoles) &&
        figuresLine(plain.figures) === 'recomposite vs source: mean |d|=120.05, within 8: 36.3%, error px > 40: 2611, uncovered error px: 2611' &&
        sp === phrase &&
        JSON.stringify(sceneRun.parts.scene) === '{"figure_alpha_above":8,"figure_px":1380,"figure_mask":"figure_rig.png"}' &&
        figureWhite === 1380 &&
        sceneRun.figureMask !== undefined &&
        figureMaskLines(sceneRun.figureMask, sp).join(' | ') ===
          `${phrase}: figure mask (figure_rig.png): core (alpha >= 250) 1380 px; soft rim (alpha 9..127 in the 4-connected exterior of the union alpha >= 250 core): union 0 px, far (max channel > 40 from the painting in the rig) 0 px; outside all parts (no part at alpha > 8): 168 px in 1 component(s) (8-connected, largest 168 px at 4,2 16x12) (0 px also in rim, rim or outside 168 px); measurement, no declared limit` &&
        figuresLine(sceneRun.figures, sp) === `${phrase}: recomposite vs source: mean |d|=22.93, within 8: 87.8%, error px > 40: 168, uncovered error px: 168` &&
        holeLines(sceneRun.figures, sp).join(' | ') === `${phrase}: uncovered holes (8-connected): 1 |   uncovered hole 1: 168 px at 4,2 16x12 (between "face" 11 px)` &&
        JSON.stringify(sceneHoles) === JSON.stringify({ status: 'REPORTED', declared_scene: phrase, error_px: 168, uncovered_error_px: 168, hole_count: 1, largest: { px: 168, box: '4,2 16x12', borders: ['face 11 px'] } }),
      `without the declaration: ${figuresLine(plain.figures)}; ${holeLines(plain.figures).join(' | ')}; RECOMPOSITE_HOLES ${JSON.stringify(plainHoles)}; with it: ${figuresLine(sceneRun.figures, sp)}; ${holeLines(sceneRun.figures, sp).join(' | ')}; RECOMPOSITE_HOLES ${JSON.stringify(sceneHoles)}; parts.json scene ${JSON.stringify(sceneRun.parts.scene ?? null)}; figure image ${figureWhite} white px`,
      "issue #242: on a scene painting every background pixel is error the parts fail to cover — 449,673 uncovered px on the consumer's — and the one figure that says a piece is missing is buried; read inside the figure, the fixture's 2,611 become the 168 of the one full-run layer the plan never took, and every line says first where it was read",
    );

    // ... and a real piece dropped on that fixture: the plan without shoes. Inside the figure the footwear layer's
    // 120 px [10, 30) x [54, 60) are uncovered, rows 50..53 and every column round it free, so a second hole, 120 px
    // at 10,54 20x6 bordered by no part, after the headwear's 168: 288 in all.
    const droppedRun = assemble({ ...sceneIn, plan: sceneIn.plan.filter((e) => e[0] !== 'shoes'), seamRule: 'near-white', scene: true });
    const droppedLines = holeLines(droppedRun.figures, droppedRun.parts.scene === undefined ? null : scenePhrase(droppedRun.parts.scene, 64 * 64));
    say(
      'AS104_ON_A_SCENE_A_DROPPED_PIECE_OF_THE_FIGURE_IS_STILL_NAMED_IN_THE_HOLE_LIST',
      droppedRun.figures.uncoveredErrorPx === 288 &&
        droppedLines.join(' | ') === `${phrase}: uncovered holes (8-connected): 2 |   uncovered hole 1: 168 px at 4,2 16x12 (between "face" 11 px) |   uncovered hole 2: 120 px at 10,54 20x6 (borders no part)`,
      `${droppedRun.figures.uncoveredErrorPx} uncovered error px; ${droppedLines.join(' | ')}`,
      'issue #242: reading inside the figure must not hide what the figure is missing — the shoes the plan dropped are inside the full run, so they stay a hole, with their box',
    );

    // ... and the stage: plain `assemble` with config.scene writes the figure beside the recomposite (white = figure,
    // 1,380 px), the parts.json scene block, and prints the declaration first; without it, no figure file.
    const sceneDir = join(dir, 'scene');
    writeAssembleFixture(sceneDir, { ...assembleConfig(), scene: {} });
    const sceneCli = runCli(['assemble', '--source', join(sceneDir, 'painting.png'), '--full', join(sceneDir, 'full'), '--head', join(sceneDir, 'head'), '--config', join(sceneDir, 'config.json'), '--out', join(sceneDir, 'out')]);
    const figureFile = join(sceneDir, 'out', 'render', FIGURE_MASK_FILE);
    const figurePng = existsSync(figureFile) ? readPng(figureFile) : null;
    let filePx = 0;
    if (figurePng !== null) for (let q = 0; q < figurePng.width * figurePng.height; q++) if (figurePng.data[q * 4] === 255 && figurePng.data[q * 4 + 3] === 255) filePx++;
    const sceneParts = existsSync(join(sceneDir, 'out', 'rig', 'parts.json')) ? readParts(join(sceneDir, 'out', 'rig', 'parts.json')) : null;
    const plainOut = join(dir, 'scene-plain');
    const plainCli = runCli(['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'config.json'), '--out', plainOut]);
    say(
      'AS105_THE_SCENE_STAGE_WRITES_THE_FIGURE_BESIDE_THE_RECOMPOSITE_AND_NOTHING_WITHOUT_THE_DECLARATION',
      sceneCli.status === 0 &&
        figurePng !== null &&
        figurePng.width === 64 &&
        filePx === 1380 &&
        sceneParts?.scene?.figure_px === 1380 &&
        sceneCli.out.includes(`${phrase}: recomposite vs source:`) &&
        sceneCli.out.includes(`${phrase}: figure mask (figure_rig.png): core (alpha >= 250) 1380 px;`) &&
        plainCli.status === 0 &&
        !existsSync(join(plainOut, 'render', FIGURE_MASK_FILE)) &&
        !plainCli.out.includes('inside the figure') &&
        !plainCli.out.includes('figure mask (') &&
        !plainCli.out.includes('figure rim ') &&
        readParts(join(plainOut, 'rig', 'parts.json')).scene === undefined,
      `with scene: exit ${sceneCli.status}, ${figurePng === null ? 'no figure file' : `${FIGURE_MASK_FILE} ${figurePng.width}x${figurePng.height}, ${filePx} white px`}, parts.json scene ${JSON.stringify(sceneParts?.scene ?? null)}; without: exit ${plainCli.status}, figure file ${existsSync(join(plainOut, 'render', FIGURE_MASK_FILE)) ? 'WRITTEN' : 'absent'}`,
      "issue #242: the figure the declaration reads against is inspectable, and the consumer repaints the scene with it as its mask; a painting that is not a scene writes what it wrote",
    );

    // Issue #1297: synthetic figure-mask soft-rim and outside-all-parts fixture, every figure computed by hand:
    // - Painting: 128x128 flat C = [100, 60, 40]; full run 64x64 at rig_scale 0.5 maps 1:1 to the 64x64 rig.
    // - full:bottomwear (taken directly by plan part "bottomwear"): box [47, 63) x [29, 55) = 16 x 26 = 416 px.
    //   Inner core [48, 62) x [30, 54) = 14 x 24 = 336 px at alpha 255, colour Z = [250, 250, 250], less an enclosed
    //   2x2 pocket [50, 52) x [32, 34) = 4 px at alpha 64, colour Z -> 332 core px (alpha >= 250), and fillHoles(core)
    //   fills the 4 enclosed pocket pixels so they are not in the 4-connected exterior.
    //   Outer 1-px soft rim [47, 63) x [29, 55) \ [48, 62) x [30, 54) = 416 - 336 = 80 px at alpha 64 (in 9..127):
    //   top and bottom rows (y = 29 and y = 54, x in [47, 63)) = 2 x 16 = 32 px in colour C (max channel diff 0 <= 40);
    //   left and right columns (x = 47 and x = 62, y in [30, 54)) = 2 x 24 = 48 px in colour Z (max channel diff
    //   |250 - 40| = 210 > 40 from C). So bottomwear (part "bottomwear") has rim 80 px, far 48 px, of 416 layer mask px,
    //   and the emitted "bottomwear" part carries all 416 px at alpha >= 64 > 8 (0 px outside all parts).
    // - full:headwear (in no plan row, so no full-run plan part): box [4, 14) x [2, 12) = 10 x 10 = 100 px, disjoint
    //   from head:face [16, 28) x [8, 20) and every other part. Inner core [5, 13) x [3, 11) = 8 x 8 = 64 px at alpha
    //   255, colour Z; outer 1-px soft rim [4, 14) x [2, 12) \ [5, 13) x [3, 11) = 100 - 64 = 36 px at alpha 64, colour
    //   Z (max channel diff 210 > 40). So headwear (no full-run plan part) has rim 36 px, far 36 px, of 100 layer mask
    //   px, and all 100 px lie outside every emitted part (1 component, 100 px at 4,2 10x10), 36 of them also in the rim.
    // - Other full-run layers (back hair 132 px, topwear 600 px, footwear 120 px after its 4-px ghost): all alpha 255
    //   (rim 0, far 0), all covered by their emitted parts.
    // - Totals by hand: figurePx = 100 + 132 + 416 + 600 + 120 = 1,368; corePx = 64 + 132 + 332 + 600 + 120 = 1,248;
    //   union rimPx = 80 + 36 = 116; union farPx = 48 + 36 = 84; outsideParts = 100 px in 1 component at 4,2 10x10;
    //   alsoInRimPx = 36; rimOrOutsidePx = 116 + 100 - 36 = 180 (overlap counted once).
    const rimBottomwear = (baseLayer: Layer): Layer => {
      const bw = newRaster(16, 26);
      for (let y = 0; y < 26; y++) {
        for (let x = 0; x < 16; x++) {
          const gx = 47 + x;
          const gy = 29 + y;
          const inCoreBox = gx >= 48 && gx < 62 && gy >= 30 && gy < 54;
          const inPocket = gx >= 50 && gx < 52 && gy >= 32 && gy < 34;
          const rgb = !inCoreBox && (gy === 29 || gy === 54) ? C : Z;
          const alpha = inCoreBox && !inPocket ? 255 : 64;
          bw.data.set([...rgb, alpha], (y * 16 + x) * 4);
        }
      }
      return { ...baseLayer, left: 47, top: 29, right: 63, bottom: 55, opaquePx: 416, pixels: bw };
    };
    const rimHeadwear = (baseLayer: Layer): Layer => {
      const hw = newRaster(10, 10);
      for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 10; x++) {
          const inCore = x >= 1 && x < 9 && y >= 1 && y < 9;
          hw.data.set([...Z, inCore ? 255 : 64], (y * 10 + x) * 4);
        }
      }
      return { ...baseLayer, left: 4, top: 2, right: 14, bottom: 12, opaquePx: 100, pixels: hw };
    };
    const rimFull: LayerSet = {
      ...sceneIn.full,
      layers: sceneIn.full.layers.map((l) => (l.name === 'bottomwear' ? rimBottomwear(l) : l.name === 'headwear' ? rimHeadwear(l) : l)),
    };
    const rimRun = assemble({ ...sceneIn, full: rimFull, seamRule: 'near-white', scene: true });
    const rimPhrase = "inside the figure (config.scene: the union of the full run's layers at alpha above 8, 1368 of 4096 rig px)";
    const rimSp = rimRun.parts.scene === undefined ? null : scenePhrase(rimRun.parts.scene, 64 * 64);
    const rimLines = rimRun.figureMask === undefined ? [] : figureMaskLines(rimRun.figureMask, rimSp);
    const expectedRimLines = [
      `${rimPhrase}: figure mask (figure_rig.png): core (alpha >= 250) 1248 px; soft rim (alpha 9..127 in the 4-connected exterior of the union alpha >= 250 core): union 116 px, far (max channel > 40 from the painting in the rig) 84 px; outside all parts (no part at alpha > 8): 100 px in 1 component(s) (8-connected, largest 100 px at 4,2 10x10) (36 px also in rim, rim or outside 180 px); measurement, no declared limit`,
      '  figure rim full:bottomwear (part "bottomwear"): rim 80 px, far 48 px (of 416 layer mask px)',
      '  figure rim full:headwear (no full-run plan part): rim 36 px, far 36 px (of 100 layer mask px)',
    ];
    say(
      'AS106_FIGURE_MASK_REPORT_NAMES_EXTERIOR_SOFT_RIM_FAR_RIM_AND_OUTSIDE_ALL_PARTS_COMPONENTS',
      rimLines.join('\n') === expectedRimLines.join('\n'),
      rimLines.join(' | '),
      'issue #1297: when assemble writes figure_rig.png it reports the union core, the 4-connected exterior alpha 9..127 soft rim and its > ERROR_LIMIT subset per layer (with its direct full-run plan part) and in the union, and the mask pixels outside every emitted part at alpha > 8 with overlap counted once',
    );
    const plantedPocketIncluded = rimRun.figureMask === undefined ? [] : figureMaskLines({ ...rimRun.figureMask, rimPx: 120, farPx: 88 }, rimSp);
    const plantedDoubleOverlap = rimRun.figureMask === undefined ? [] : figureMaskLines({ ...rimRun.figureMask, rimOrOutsidePx: 116 + 100 }, rimSp);
    const guideSceneRow = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8').split('\n').find((l) => l.startsWith('| `scene` |')) ?? '';
    say(
      'AS107_PLANTED_ENCLOSED_POCKET_OR_DOUBLE_COUNTED_OVERLAP_FAILS_THE_FIGURE_MASK_BAR_AND_AUTHORING_NAMES_THE_REMEDIES',
      plantedPocketIncluded.join('\n') !== expectedRimLines.join('\n') &&
        plantedDoubleOverlap.join('\n') !== expectedRimLines.join('\n') &&
        guideSceneRow.includes('figure mask (figure_rig.png):') &&
        guideSceneRow.includes('setup_painting.figure_mask') &&
        guideSceneRow.includes('only inside the `alpha >= 250` core'),
      `planted enclosed-pocket rim 120 != 116; planted double-counted overlap 216 != 180; AUTHORING scene row names figure mask line, setup_painting.figure_mask and alpha >= 250 core`,
      'issue #1297: enclosed non-core pockets inside the 4-connected core are not exterior rim, rim/outside overlap is counted once, and AUTHORING states what the line means and the two remedies',
    );

    const pp = runCli(['assemble', '--propose-plan', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'config.json')]);
    let printed: unknown = null;
    try {
      printed = JSON.parse(pp.out);
    } catch {
      printed = null;
    }
    const noOut = runCli(['assemble', '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--config', join(dir, 'config.json')]);
    const badProjectOut = join(dir, 'bad-project');
    const badProject = runCli([...args(badProjectOut), '--project', 'thin']);
    const badProjectLine = badProject.out.split('\n').find((l) => l.includes('--project')) ?? '';
    say(
      'AS09_PROPOSE_PLAN_PRINTS_THE_PROPOSAL_AND_A_MISSING_FLAG_IS_A_USAGE_ERROR',
      pp.status === 0 &&
        JSON.stringify(printed) === JSON.stringify(EXPECTED_PROPOSAL) &&
        noOut.status === 2 &&
        noOut.out.includes('--out') &&
        badProject.status === 2 &&
        badProjectLine.includes('--project thin; one of core, visible is required') &&
        !existsSync(badProjectOut),
      `--propose-plan -> exit ${pp.status}, ${printed === null ? 'not JSON' : 'JSON equal to the derived proposal'}; no --out -> exit ${noOut.status}; --project thin -> exit ${badProject.status}, "${badProjectLine.trim()}", ${existsSync(badProjectOut) ? 'wrote an out directory' : 'nothing written'}`,
      'the proposal is read by an agent and pasted into the config, so it is printed as the JSON it is and nothing else',
    );

    // AUTHORING §4's table against the loaders' one statement of what they require.
    const guide = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8');
    const tableFaults = doorTableFaults(guide);
    const assembleRow = guide.split('\n').find((l) => l.startsWith('| `assemble` |')) ?? '';
    const plantedFaults = doorTableFaults(guide.replace(assembleRow, assembleRow.replace(', `assemble.plan`', '')));
    say(
      'AS15_AUTHORING_S_TABLE_OF_WHAT_EACH_STEP_REQUIRES_IS_THE_LOADERS',
      tableFaults.length === 0 && plantedFaults.length === 1 && plantedFaults[0].includes('assemble'),
      `${Object.keys(CONFIG_REQUIRES).length} loader row(s) equal CONFIG_REQUIRES: ${tableFaults.length === 0 ? 'yes' : tableFaults.join('; ')}; the assemble row without assemble.plan -> ${plantedFaults.join('; ') || 'not caught'}`,
      'issue #20: the step list said what the config held at each step in prose, twice, and plain assemble required four sections no step before it writes; the loaders now take their required keys from one constant and the guide is held to it',
    );

    // The README's order on the flat fixture, as far as the fixture can go:
    // a fresh config, --propose-plan pasted, then plain assemble. Past this the
    // fixture's 14x24 skirt makes a proposal rig refuses (RIG_CHAIN_POINTS),
    // so the whole loop is run on the fetched examples (RL01).
    const fresh = join(dir, 'fresh');
    const early: Record<string, unknown> = { key: 'fresh', seethrough: { resolution: RESOLUTION, steps: 1, seed: 0, offload: false, head_box: HEAD_BOX }, assemble: { rig_scale: RIG_SCALE } };
    writeAssembleFixture(fresh, early);
    const freshArgs = (config: string, out: string | null): string[] => [
      'assemble', ...(out === null ? ['--propose-plan'] : []), '--source', join(fresh, 'painting.png'), '--full', join(fresh, 'full'), '--head', join(fresh, 'head'), '--config', join(fresh, config), ...(out === null ? [] : ['--out', join(fresh, out)]),
    ];
    const noPlan = runCli(freshArgs('config.json', 'noplan'));
    const noPlanLine = noPlan.out.split('\n').find((l) => l.includes('FAIL  CONFIG_FIELD_PRESENT: config.assemble.plan')) ?? '';
    const proposed = runCli(freshArgs('config.json', null));
    const proposal = proposed.status === 0 ? (JSON.parse(proposed.out) as { plan: unknown; extend_below_crop: unknown }) : null;
    const planned = { ...early, assemble: { rig_scale: RIG_SCALE, plan: proposal?.plan, extend_below_crop: proposal?.extend_below_crop } };
    writeFileSync(join(fresh, 'planned.json'), JSON.stringify(planned));
    const assembled = runCli(freshArgs('planned.json', 'work'));
    const wrote = filesUnder(join(fresh, 'work'));
    const buildEarly = runCli(buildArgs(fresh, join(fresh, 'built'), 'planned.json'));
    const buildLine = buildEarly.out.split('\n').find((l) => l.startsWith('[assemble]   FAIL  CONFIG_FIELD_PRESENT: config.bones')) ?? '';
    say(
      'AS16_A_FRESH_CONFIG_WITH_ITS_PLAN_PASTED_ASSEMBLES_AND_BUILD_STILL_ASKS_THE_FULL_LOADER',
      noPlan.status === 1 &&
        noPlanLine.includes('assemble --propose-plan') &&
        !existsSync(join(fresh, 'noplan')) &&
        proposal !== null &&
        assembled.status === 0 &&
        wrote.includes(join('rig', 'parts.json')) &&
        wrote.filter((f) => f.startsWith(join('rig', 'parts'))).length === (proposal.plan as unknown[]).length + 1 &&
        buildEarly.status === 1 &&
        buildLine !== '' &&
        buildEarly.out.includes('build: stopped at assemble; no later stage ran') &&
        entries(join(fresh, 'built')).length === 0,
      `key + seethrough + rig_scale, no plan -> exit ${noPlan.status}, "${noPlanLine.trim()}"; --propose-plan pasted -> assemble exit ${assembled.status}, wrote ${wrote.length} file(s); ` +
        `the same config to build -> exit ${buildEarly.status}, "${buildLine.trim()}", --out holds [${entries(join(fresh, 'built')).join(', ')}]`,
      'issue #20: assemble reads the plan and the See-through block and nothing of the rig, so it reads through the early door; build runs rig next, so it still asks the full loader before its assemble writes anything',
    );

    // assemble.patches over the planted hem hole (issue #28; fixtures/assemble_fixture.ts, *The hem fixture*).
    const hemDir = temp('assemble-hem');
    try {
      writeAssembleFixture(hemDir, assembleConfig({ plan: HEM_PLAN, extend: [] }), hemPainting(), { full: HEM_FULL, head: FRAMED_HEAD });
      const hemIn = fixtureInput(hemDir);
      const before = assemble({ ...hemIn, seamRule: 'near-white' });
      const boxed = assemble({ ...hemIn, patches: [{ name: 'hem', box: HEM_BOX, alpha: 'box', draw: 'back' }], seamRule: 'near-white' });
      const rec = boxed.parts.parts[0];
      const [bx0, by0, bx1, by1] = HEM_BOX;
      const want = { name: 'hem', from: 'painting:hem', x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0, opaque_px: HEM_BOX_PX, visible_px: HEM_BOX_PX, occluded_px: 0, projected_core_px: HEM_BOX_PX, source_px_taken: HEM_BOX_PX, visible_not_projected_px: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0, provenance: { unchanged_layer_px: 0, hand_px: HEM_BOX_PX, automatic_px: 0, edits: [{ edit: 'patches[0]', px: HEM_BOX_PX }], automatic: [] } };
      // The part records only: the recomposite block (issue #25) measures the stack, which the patch changes by design.
      const others = JSON.stringify(boxed.parts.parts.slice(1)) === JSON.stringify(before.parts.parts) && JSON.stringify(boxed.parts.ghost_px) === JSON.stringify(before.parts.ghost_px);
      const dropU = before.figures.uncoveredErrorPx - boxed.figures.uncoveredErrorPx;
      const dropE = before.figures.errorPx - boxed.figures.errorPx;
      say(
        'AS17_A_BOX_PATCH_OVER_THE_HEM_HOLE_IS_A_PAINTING_PART_AND_THE_UNCOVERED_ERROR_PX_DROP_BY_ITS_COUNT',
        JSON.stringify(rec) === JSON.stringify(want) && others && dropU === HEM_BOX_PX && dropE === HEM_BOX_PX && before.figures.uncoveredErrorPx >= HEM_BOX_PX,
        `record ${JSON.stringify(rec)}; every other record unchanged: ${others}; holes ${before.parts.recomposite?.hole_count} (largest ${before.parts.recomposite?.holes[0]?.px} px) -> ${boxed.parts.recomposite?.hole_count} (largest ${boxed.parts.recomposite?.holes[0]?.px} px); uncovered error px ${before.figures.uncoveredErrorPx} -> ${boxed.figures.uncoveredErrorPx} (drop ${dropU}), error px ${before.figures.errorPx} -> ${boxed.figures.errorPx} (drop ${dropE}); the hand-derived count is ${HEM_BOX_PX}`,
        'the hole is where no layer holds the figure; a patch cut from the painting over its exactly-C pixels covers each of them with the painting itself, so each stops being an error pixel, and nothing else about the assembly moves',
      );

      const band = assemble({ ...hemIn, patches: [{ name: 'hem', box: HEM_BAND, alpha: 'silhouette', draw: 'back' }], seamRule: 'near-white' });
      const srcr = sourceInRig(hemIn.source, 64, 64);
      const sil = figureSilhouette(srcr);
      const b = band.images[0];
      let mismatch = 0;
      let expectDrop = 0;
      const [ax0, ay0, ax1, ay1] = HEM_BAND;
      for (let y = ay0; y < ay1; y++) {
        for (let x = ax0; x < ax1; x++) {
          const p = y * 64 + x;
          const inside = x >= b.record.x && x < b.record.x + b.record.w && y >= b.record.y && y < b.record.y + b.record.h;
          const a = inside ? b.image.data[((y - b.record.y) * b.record.w + (x - b.record.x)) * 4 + 3] : 0;
          if ((a === 255) !== (sil.data[p] === 1) || (a !== 0 && a !== 255)) mismatch++;
          const off = Math.max(255 - srcr.data[p * 4], 255 - srcr.data[p * 4 + 1], 255 - srcr.data[p * 4 + 2]);
          if (sil.data[p] === 1 && off > 40) expectDrop++;
        }
      }
      const bandPx = (ax1 - ax0) * (ay1 - ay0);
      const dropBand = before.figures.uncoveredErrorPx - band.figures.uncoveredErrorPx;
      say(
        'AS18_A_SILHOUETTE_PATCH_IS_THE_PAINTING_S_FIGURE_INSIDE_ITS_BOX_PIXEL_FOR_PIXEL',
        mismatch === 0 && b.record.from === 'painting:hem' && b.record.opaque_px > HEM_BOX_PX && b.record.opaque_px < bandPx && dropBand === expectDrop,
        `over the ${ax1 - ax0}x${ay1 - ay0} band (${bandPx} px): ${b.record.opaque_px} px taken, ${mismatch} disagreeing with figureSilhouette; uncovered error px drop ${dropBand}, the silhouette's gap pixels more than 40 off white ${expectDrop}`,
        'the silhouette is the painting\'s, not the layers\' union: the pixels a patch exists for are the ones no layer holds, so that union is empty over them by definition; the band runs through the figure\'s edge onto the page, and the page is not taken',
      );

      const order = assemble({
        ...hemIn,
        patches: [
          { name: 'p_front', box: [11, 36, 20, 40], alpha: 'box', draw: 'front' },
          { name: 'p_before', box: [20, 36, 30, 40], alpha: 'box', draw: { before: 'bottomwear' } },
          { name: 'p_back', box: [30, 36, 40, 40], alpha: 'box', draw: 'back' },
          { name: 'p_back2', box: [40, 36, 50, 40], alpha: 'box', draw: 'back' },
        ],
        seamRule: 'near-white',
      });
      const names = order.parts.parts.map((q) => q.name).join(', ');
      const wantOrder = 'p_back, p_back2, topwear, p_before, bottomwear, p_front';
      say(
        'AS19_A_PATCH_IS_DRAWN_WHERE_ITS_DRAW_SAYS',
        names === wantOrder,
        `back, back, before bottomwear and front patches over the plan topwear, bottomwear -> ${names}`,
        '"back" patches in their own order, each "before" patch immediately behind its plan part, "front" patches last: parts.json order is draw order, and the rig\'s slots follow it',
      );
    } finally {
      rmSync(hemDir, { recursive: true, force: true });
    }
    authorLayerControls(say, dependencies);
    artistControls(say, dependencies);
    runPinholeChecks(join(dir, 'pinholes'), (name, ok, detail) => say(name, ok, detail, 'issue #944: the pinhole bar on hand-computable stacks — an enclosed opening whose every pixel is painted, refused by name only when a requirements file declares it, SKIP otherwise'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

function runGhostProvenanceCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  { fixtureInput, temp }: Pick<AssembleSuiteDependencies, 'fixtureInput' | 'temp'>,
): void {
  const dir = temp('ghost-value-provenance');
  try {
    const runs = FULL_LAYERS.map(l => l.name === 'footwear' ? { ...l, rects: [...l.rects, { x0: 31, y0: 55, x1: 32, y1: 56, colour: C }] } : l);
    const cfg = assembleConfig(); (cfg.assemble as Record<string, unknown>).rig_scale = 1;
    writeAssembleFixture(dir, cfg, flatPainting(), { full: runs, head: HEAD_LAYERS });
    const input = fixtureInput(dir), r = assemble({ ...input, seamRule: 'near-white' });
    const frame = checkGeometry({ sourceW: input.source.width, sourceH: input.source.height, ...input });
    const original = layerToRig(placeLayer(input.full.layers.find(l => l.name === 'footwear') as Layer, input.resolution), frame, 'full');
    const shoes = r.images.find(p => p.record.name === 'shoes') as PlacedPart;
    let changed = 0;
    for (let y = 0; y < shoes.image.height; y++) for (let x = 0; x < shoes.image.width; x++) {
      const p = (y * shoes.image.width + x) * 4, q = ((y + shoes.record.y) * original.width + x + shoes.record.x) * 4;
      if (shoes.image.data[p + 3] > 8 && [0, 1, 2, 3].some(c => shoes.image.data[p + c] !== original.data[q + c])) changed++;
    }
    say('AS817_REAL_GHOST_CLEANUP_RETAINED_RESAMPLE_VALUES',
      changed > 0 && shoes.record.provenance?.automatic.find(e => e.stage === 'ghostCleanup')?.px === changed && provenanceAddsUp(shoes.record.provenance, shoes.record.opaque_px),
      `independent raw-to-final changed sample census ${changed}; ${JSON.stringify(shoes.record.provenance)}`,
      'a one-pixel ghost beside the existing footwear rectangle is removed before a 2x cubic map; its filter footprint changes retained alpha values at the real edge. Count raw-normalized versus final RGBA independently, without fabricated writer IDs');
    const plain = fixtureInput(dir);
    const wrapper = { ...plain, full: { ...plain.full, layers: plain.full.layers.map(l => ({ ...l })) }, head: { ...plain.head, layers: plain.head.layers.map(l => ({ ...l })) } };
    const copied = assemble({ ...wrapper, seamRule: 'near-white' });
    say('AS817_LAYER_WRAPPER_IDENTITY_DOES_NOT_RELABEL_VALUES',
      JSON.stringify(copied.parts.parts.map(p => p.provenance)) === JSON.stringify(r.parts.parts.map(p => p.provenance)),
      `${r.parts.parts.length} provenance records identical after recreating layer/set wrappers`,
      'wrapper identities do not establish an RGB operation; normalization compares actual raw/prepared sample values');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
