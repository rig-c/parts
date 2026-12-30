import { poseRawAnimation } from '@rig-c/core/core';
import { COMPOSE_RUN_FILE, COMPOSE_RUN_SPEC, type ComposeRun } from '../../src/runstamp.ts';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { RIGC_MODEL_DOCUMENT } from '../../src/build.ts';
import {
  loadCandidate as loadRootCandidate, throughPoser as throughRootPoser,
  sampleAnimation as sampleRootAnimation,
} from '@rig-c/core/render-shared';
import { type MotionSpec } from '../../src/motion.ts';
import { PartsError, problemLine } from '../../src/errors.ts';
import { encodePngBytes, newRaster } from '../../src/raster/index.ts';
import { type MeshAttachment, type RegionAttachment, rigJsonText, type RigSpec } from '../../src/rig.ts';
import { type ComposedScene, composeFromFiles, SCENE_REPORT_FILE } from '../../src/scene.ts';
import { scenePoseState, sceneKeyedModel } from '../../src/sceneclips.ts';
import {
  sceneOutputFiles, sceneText, writePlacementPivotProducerInput, writePlacementPivotRootBuild,
  writeSceneBuild,
} from '../../fixtures/scene.ts';
import type { FixtureCaseReporter, SceneSuiteDependencies } from '../../selftest.ts';
import { REFUSAL_FILE, composeFail, sceneAddressCoverage, sceneAddressCoverageGreen } from './scene-support.ts';

/** The issue #1498 controls also run independently of the larger scene suite. */
export function runPlacementPivotSceneControls(
  dir: string, say: FixtureCaseReporter,
  { codes, lastLines, readJsonFile, refusals, runCli }: Pick<
    SceneSuiteDependencies,
    'codes' | 'lastLines' | 'readJsonFile' | 'refusals' | 'runCli'
  >,
): void {
  const why = 'issue #1498: a scene can translate an explicitly declared character pivot through the ordinary Core gate';
  const { config, parts } = writePlacementPivotProducerInput(dir);
  const build = join(dir, 'build');
  // Produce real admission evidence for the one-level RED/GREEN pair.
  const rigDir = join(build, 'rig');
  const rigRun = runCli(['rig', '--config', config, '--parts', parts, '--out', rigDir]);
  mkdirSync(build, { recursive: true });
  cpSync(join(parts, 'parts.json'), join(build, 'parts.json'));
  const checkRun = runCli(['check', '--rig', rigDir, '--parts', parts, '--out', join(build, 'check')]);
  const figure = { id: 'figure', build: 'build', offset: [8, 6] };
  const opted = { ...figure, placement_pivot: true };
  const pivot = 'figure:placement', carrier = 'figure:root';
  const base = { canvas: { width: 64, height: 64 }, characters: [figure], order: ['figure'] };
  const posed = { ...base, characters: [opted] };
  const track = (bone: string, property = 'translate', values: number[][] = [[0, 0], [-4, 0], [0, 0], [4, 0], [0, 0]]) =>
    ({ bone, property, keys: values.map((v, i) => ({ t: i / (values.length - 1), v })) });
  const idle = (...tracks: ReturnType<typeof track>[]) => ({ idle: { duration: 1, loop: true, tracks } });
  const source = join(dir, 'scene.json');
  const write = (body: Record<string, unknown>) => writeFileSync(source, sceneText(body));
  const cli = (tag: string, body: Record<string, unknown>) => {
    write(body);
    const out = join(dir, tag);
    const sha256 = createHash('sha256').update(readFileSync(source)).digest('hex');
    return { ...runCli(['compose', '--scene', source, '--out', out]), dir: out, sha256 };
  };
  const refused = (body: Record<string, unknown>) => {
    write(body);
    return refusals(() => composeFromFiles(source));
  };
  const named = (err: PartsError | null, code: string, ...fragments: string[]) => err?.problems.some(problem =>
    problem.code === code && fragments.every(fragment => problemLine(problem).includes(fragment))) === true;
  const onlyRefusal = (run: ReturnType<typeof cli>) => isDeepStrictEqual(sceneOutputFiles(run.dir), [REFUSAL_FILE]);
  const reportRow = (run: ReturnType<typeof cli>) =>
    (readJsonFile(join(run.dir, SCENE_REPORT_FILE))?.characters as Array<Record<string, unknown>> | undefined)?.[0];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const errorLines = (run: ReturnType<typeof cli>) => run.out.split('\n').filter(line => line.includes('FAIL  ')).slice(0, 2).join(' | ').slice(0, 390);

  const sourceRig = readJsonFile(join(build, 'rig', 'rig.json')) as unknown as RigSpec | null;
  const cloth = sourceRig?.skins.default.cloth.cloth as MeshAttachment | undefined;
  const direct = cli('direct', { ...base, animations: idle(track('figure:hip')) });
  const a15 = '[compose]     FAIL  A15_IDLE_NO_MESH_BONE_KEYS: idle keys bone "figure:hip"';
  say('SPV01_ONE_LEVEL_MESH_DRIVER_REFUSES_REAL_IDLE_TRANSLATION',
    rigRun.status === 0 && checkRun.status === 0 && readJsonFile(join(build, 'check', 'check.json'))?.PASS === true &&
      sourceRig?.bones.find(b => b.name === 'hip')?.parent === 'root' && sourceRig.slots.find(s => s.name === 'cloth')?.bone === 'hip' &&
      cloth?.weights.flat().some(bind => bind.bone === 'hip') === true && direct.status === 1 && direct.out.includes(a15) &&
      composeFail(direct.out, 'COMPOSE_RIGC_GREEN') !== null && onlyRefusal(direct),
    `source rig/check ${rigRun.status}/${checkRun.status}; direct compose ${direct.status}; files ${sceneOutputFiles(direct.dir).length}; ` +
      (rigRun.status === 0 && checkRun.status === 0 ? errorLines(direct) : lastLines(rigRun.out + checkRun.out, 4).join(' | ').slice(0, 500)), why);
  if (sourceRig === null || checkRun.status !== 0) return;

  const legacy = cli('legacy', base);
  const motion = idle(track(pivot));
  const green = cli('pivot', { ...posed, animations: motion });
  const row = reportRow(green), defaultRow = reportRow(legacy);
  const emittedRig = (run: ReturnType<typeof cli>) => readJsonFile(join(run.dir, 'rig', 'rig.json')) as unknown as RigSpec | null;
  const legacyRig = emittedRig(legacy), greenRig = emittedRig(green);
  const bone = (rig: RigSpec | null, name: string) => rig?.bones.find(b => b.name === name);
  const identity = (rig: RigSpec | null, name: string, parent: string) => {
    const b = bone(rig, name);
    return b?.parent === parent && b.x === 0 && b.y === 0 && (b.rotation ?? 0) === 0 && b.length === undefined;
  };
  const emittedMotion = readJsonFile(join(green.dir, 'rig', 'motion.json')) as { animations: ReturnType<typeof idle> } | null;
  const check = readJsonFile(join(green.dir, 'check', 'check.json'));
  const setupMatches = ['figure:hip', 'figure:eye'].every(name => {
    const original = bone(legacyRig, name);
    return original?.parent === 'root' && same(bone(greenRig, name), { ...original, parent: pivot });
  });
  const boundsKeys = Object.keys(row ?? {}).slice(Object.keys(row ?? {}).indexOf('bounds'), Object.keys(row ?? {}).indexOf('shift'));
  say('SPV02_PLACEMENT_PIVOT_GATES_AND_REPARENTS_AT_THE_SAME_SETUP',
    legacy.status === 0 && green.status === 0 && check?.PASS === true && check.gate_spine_html_green === true &&
      greenRig?.invariants?.idleDrivesMeshes === undefined && identity(greenRig, pivot, 'root') && bone(greenRig, carrier) === undefined &&
      setupMatches && same(emittedMotion?.animations.idle.tracks.find(t => t.bone === pivot), motion.idle.tracks[0]) &&
      defaultRow?.bones === 2 && row?.bones === 3 && row?.placement_pivot === pivot && !Object.hasOwn(defaultRow, 'placement_pivot') &&
      same(boundsKeys, ['bounds', 'placement_pivot']) && same(row.bounds, [18, 16, 34, 34]) && same(defaultRow.bounds, row.bounds) && same(row.shift, [-4, 18]),
    `legacy/pivot compose ${legacy.status}/${green.status}; ${defaultRow?.bones}/${row?.bones} bones; placement keys ${boundsKeys.join(',')}; setup matches ${setupMatches}; ${errorLines(green)}`, why);

  const modelPath = (run: ReturnType<typeof cli>) => join(run.dir, 'check', 'build', RIGC_MODEL_DOCUMENT);
  const driven = (readJsonFile(join(green.dir, SCENE_REPORT_FILE)) as unknown as ComposedScene['report'] | null)?.scene_driven;
  const pivotCoverage = driven === undefined || !existsSync(modelPath(green)) ? null
    : sceneAddressCoverage(readFileSync(modelPath(green), 'utf8'), driven, (take, address) => take === 'idle' && address[1] === pivot);
  say('SC1621_REPORT_LISTS_THE_AUTHORED_PLACEMENT_PIVOT',
    green.status === 0 && same(driven, { idle: { view: false, timelines: ['bone figure:placement.translate'] } }) &&
      sceneAddressCoverageGreen(pivotCoverage),
    `pivot compose exit ${green.status}; scene_driven ${JSON.stringify(driven)}; coverage ${JSON.stringify(pivotCoverage)}`, 'issue #1621');

  const poses = (run: ReturnType<typeof cli>) => existsSync(modelPath(run))
    ? poseRawAnimation(sceneKeyedModel(readFileSync(modelPath(run), 'utf8')).doc, 'idle', [0.25, 0.25, 0.25, 0.25]) : [];
  const closed = (frames: ReturnType<typeof poses>) => frames.length === 5 && scenePoseState(frames[0]) === scenePoseState(frames[4]);
  const observed = (frames: ReturnType<typeof poses>, slot: string, travel: number[][], reference = frames[0]) => {
    const vertices = reference?.drawn.find(s => s.slot === slot)?.vertices;
    if (vertices === undefined || vertices.length === 0 || frames.length !== travel.length) return Infinity;
    return Math.max(...frames.map((frame, i) => {
      const moved = frame.drawn.find(s => s.slot === slot)?.vertices;
      return moved?.length !== vertices.length ? Infinity : Math.max(...moved.map((point, j) => Math.abs(point - vertices[j] - travel[i][j % 2])));
    }));
  };
  // Four float32 units at 8 px allow for the packed setup coordinates and world evaluation.
  const tolerance = 2 ** -18;
  const greenFrames = poses(green), defaultSetup = poses(legacy)[0];
  const deltas = motion.idle.tracks[0].keys.map(key => key.v);
  const errors = ['figure:cloth', 'figure:eye'].map(slot => observed(greenFrames, slot, deltas, defaultSetup));
  say('SPV03_PACKED_MESH_AND_REGION_FOLLOW_TRANSLATION_WITH_EXACT_CLOSURE',
    defaultSetup !== undefined && errors.every(error => error <= tolerance) && closed(greenFrames),
    `five keyed samples; cloth/eye maximum residuals ${errors.join('/')}; tolerance ${tolerance}; endpoint equality ${closed(greenFrames)}`, why);

  const receipt = (run: ReturnType<typeof cli>) => readJsonFile(join(run.dir, COMPOSE_RUN_FILE)) as unknown as ComposeRun | null;
  const bindsScene = (record: ComposeRun | null, run: ReturnType<typeof cli>) => record?.spec === COMPOSE_RUN_SPEC &&
    typeof record.parts_version === 'string' && record.parts_version.length > 0 &&
    Object.keys(record).join(',') === 'spec,parts_version,scene,characters,plate,plates' && same(record.scene, { path: source, sha256: run.sha256 });
  const originalReceipt = receipt(legacy), optReceipt = receipt(green);
  const receiptKeys = (record: ComposeRun | null) => Object.keys(record?.characters[0] ?? {}).join(',');
  say('SPV04_PIVOT_CHANGES_ONLY_THE_SCENE_HASH_IN_THE_WIRE_RECEIPT',
    bindsScene(originalReceipt, legacy) && bindsScene(optReceipt, green) && legacy.sha256 !== green.sha256 &&
      receiptKeys(originalReceipt) === 'id,build,files' && receiptKeys(optReceipt) === 'id,build,files' &&
      originalReceipt !== null && optReceipt !== null && same(optReceipt, { ...originalReceipt, scene: { ...originalReceipt.scene, sha256: green.sha256 } }),
    `same input path; distinct raw hashes ${legacy.sha256 !== green.sha256}; character keys ${receiptKeys(originalReceipt)} / ${receiptKeys(optReceipt)}`, why);

  const badValues = [false, null, 0, 'true', [], {}];
  const fieldProblems = badValues.map(placement_pivot => refused({ ...base, characters: [{ ...figure, placement_pivot }] }));
  say('SPV05_EXPLICIT_PIVOT_VALUES_REQUIRE_LITERAL_TRUE',
    fieldProblems.every(err => named(err, 'SCENE_FIELD_TYPE', 'scene.characters[0].placement_pivot')),
    `${fieldProblems.filter(err => named(err, 'SCENE_FIELD_TYPE', 'scene.characters[0].placement_pivot')).length}/${badValues.length} malformed values name the field; omitted ${legacy.status}`, why);
  const unused = [posed, { ...posed, animations: idle(track('figure:eye', 'translatex', [[0], [0]])) }].map(refused);
  say('SPV06_A_DECLARED_PIVOT_MUST_HAVE_ITS_OWN_SCENE_TRANSLATION',
    unused.every(err => named(err, 'SCENE_PIVOT_UNUSED', pivot)), unused.map(codes).join(' / '), why);

  const rootBuild = join(dir, 'rooted');
  writePlacementPivotRootBuild(rootBuild, join(dir, 'still.png'));
  const rooted = { ...opted, build: 'rooted', offset: [-6, 6], scale: 0.5, canvas_clip: true };
  const plate = { name: 'still', image: 'still.png', provenance: 'generated', at: [40, 40] };
  const rootScene = { ...base, characters: [rooted], plates: [plate], order: ['figure', 'still'] };
  const forbidden = [track(pivot, 'rotate', [[0], [0]]), track(pivot, 'scale', [[1, 1], [1, 1]]), track(carrier)];
  const trackProblems = forbidden.map(t => refused({ ...rootScene, animations: idle(track(pivot), t) }));
  say('SPV07_ONLY_PIVOT_TRANSLATION_AND_NO_CARRIER_KEYS_ARE_ADMITTED',
    trackProblems.every((err, i) => named(err, 'SCENE_PIVOT_TRACK', forbidden[i].bone, forbidden[i].property)), trackProblems.map(codes).join(' / '), why);

  const collisionBuild = join(dir, 'collision');
  cpSync(build, collisionBuild, { recursive: true });
  const collisionRig = structuredClone(sourceRig);
  collisionRig.bones.push({ name: 'placement', parent: 'root', x: 1, y: 2 });
  writeFileSync(join(collisionBuild, 'rig', 'rig.json'), rigJsonText(collisionRig));
  const collisionScene = { ...base, characters: [{ ...figure, build: 'collision' }], animations: motion };
  const collision = refused({ ...collisionScene, characters: [{ ...collisionScene.characters[0], placement_pivot: true }] });
  write(collisionScene);
  const existing = composeFromFiles(source);
  say('SPV08_OPT_IN_REFUSES_A_SOURCE_BONE_NAMED_PLACEMENT',
    named(collision, 'SCENE_PIVOT_NAME_FREE', pivot) && bone(existing.rig, pivot)?.parent === 'root' &&
      bone(existing.rig, pivot)?.x === -3 && existing.report.characters[0].bones === 3,
    `${codes(collision)}; existing target still resolves with parent ${bone(existing.rig, pivot)?.parent}`, why);

  const plateProblems = [pivot, carrier].map(name => refused({ ...rootScene, animations: motion, plates: [{ ...plate, name }], order: ['figure', name] }));
  say('SPV10_NAMED_PLATES_KEEP_THE_EXISTING_GENERATED_NAME_COLLISION_REFUSAL',
    plateProblems.every((err, i) => named(err, 'SCENE_PLATE_NAME_FREE', [pivot, carrier][i]) && !named(err, 'SCENE_ORDER_COMPLETE')),
    plateProblems.map(codes).join(' / '), why);

  const x = [0, 2, 0, -2, 0], y = [0, -3, 0, 3, 0];
  const rootGreen = cli('root-carrier', { ...rootScene, animations: idle(track(pivot, 'translatex', x.map(n => [n])), track(pivot, 'translatey', y.map(n => [n]))) });
  const rootRig = emittedRig(rootGreen), rootRow = reportRow(rootGreen), rootFrames = poses(rootGreen);
  const rootMotion = readJsonFile(join(rootGreen.dir, 'rig', 'motion.json')) as { animations: ReturnType<typeof idle> } | null;
  const eye = rootRig?.skins.default['figure:eye']['figure:eye'] as RegionAttachment | undefined;
  const weighted = rootRig?.skins.default['figure:cloth']['figure:cloth'] as MeshAttachment | undefined;
  const [rootBind] = weighted?.weights[0] ?? [];
  const travel = x.map((n, i) => [n, y[i]]);
  const rootErrors = [observed(rootFrames, 'figure:cloth', travel), observed(rootFrames, 'figure:eye', travel), observed(rootFrames, 'still', x.map(() => [0, 0]))];
  // For scale 0.5 the stage-corner shift is (-28, 38). The source root bind is (-14, 34).
  say('SPV11_UNKEYED_ROOT_CARRIER_PRESERVES_BIND_PLACEMENT_AND_PLATE_ISOLATION',
    rootGreen.status === 0 && identity(rootRig, pivot, 'root') && identity(rootRig, carrier, pivot) && bone(rootRig, 'still')?.parent === 'root' &&
      rootMotion?.animations.idle.tracks.filter(t => t.bone === pivot).map(t => t.property).join(',') === 'translatex,translatey' &&
      rootMotion.animations.idle.tracks.every(t => t.bone !== carrier) && rootRig?.slots.find(slot => slot.name === 'figure:eye')?.bone === carrier &&
      eye?.x === -29 && eye.y === 44.5 && rootBind?.bone === carrier && rootBind.x === -35 && rootBind.y === 55 && rootBind.weight === 1 &&
      weighted?.weights.slice(1).flat().every(bind => bind.bone === 'figure:hip') === true &&
      bone(rootRig, 'figure:hip')?.x === -28 && bone(rootRig, 'figure:hip')?.y === 43 && rootRow?.bones === 4 &&
      rootErrors.every(error => error <= tolerance) && closed(rootFrames),
    `compose ${rootGreen.status}; ${rootRow?.bones} bones; eye ${eye?.x},${eye?.y}; first bind ${JSON.stringify(rootBind)}; mesh/eye/plate residuals ${rootErrors.join('/')}; ${errorLines(rootGreen)}`, why);

  const clippedReceipt = receipt(rootGreen), placement = clippedReceipt?.characters[0]?.placement;
  const layout = Object.keys(rootRow ?? {}).filter(key => ['bounds', 'canvas_clip', 'clipped_bounds', 'placement_pivot'].includes(key));
  const preview = readJsonFile(join(rootGreen.dir, 'check', 'idle_frames', 'frames.json'));
  const viewport = preview?.viewport as { x: number; y: number; width: number; height: number; pixelWidth: number; pixelHeight: number } | undefined;
  const sample = (preview?.sets as Array<{ fps: number; sampled: number; written: number }> | undefined)?.[0];
  say('SPV12_CLIPPED_PIVOT_KEEPS_PLACEMENT_SHAPE_AND_PREVIEW_LIMITS',
    bindsScene(clippedReceipt, rootGreen) && receiptKeys(clippedReceipt) === 'id,build,files,placement' &&
      same(layout, ['bounds', 'canvas_clip', 'clipped_bounds', 'placement_pivot']) && rootRow?.placement_pivot === pivot &&
      same(placement, { canvas_clip: true, bounds: [-1, 11, 7, 20], clipped_bounds: [0, 11, 7, 20] }) &&
      same(rootRow.bounds, placement?.bounds) && same(rootRow.clipped_bounds, placement?.clipped_bounds) &&
      viewport?.x === -32 && viewport.y === 0 && viewport.width === 64 && viewport.height === 64 &&
      viewport.pixelWidth === 640 && viewport.pixelHeight === 640 && sample?.fps === 12 && sample.written === 13 && sample.sampled === 13,
    `report keys ${layout.join(',')}; receipt keys ${receiptKeys(clippedReceipt)}; placement ${JSON.stringify(placement)}; preview ${viewport?.pixelWidth}x${viewport?.pixelHeight}, ${sample?.written}/${sample?.sampled} at ${sample?.fps} fps`, why);

  const open = cli('unclosed', { ...posed, animations: idle(track(pivot, 'translatex', [[0], [1]])) });
  const duration = refused({ ...posed, animations: { idle: { ...motion.idle, duration: 2 } } });
  say('SPV13_PIVOT_TRACKS_KEEP_IDLE_DURATION_AND_POSED_ENDPOINT_CHECKS',
    open.status === 1 && composeFail(open.out, 'SCENE_ANIMATION_LOOP_CLOSES')?.includes(pivot) === true && onlyRefusal(open) &&
      named(duration, 'SCENE_DURATION_AGREES', 'scene.animations.idle.duration'),
    `open endpoint ${open.status}; files ${sceneOutputFiles(open.dir).length}; wrong duration ${codes(duration)}; ${errorLines(open)}`, why);

  const collisionMotionFile = join(collisionBuild, 'rig', 'motion.json');
  writeFileSync(join(collisionBuild, 'rig', 'rig.json'), rigJsonText(sourceRig));
  const imported = readJsonFile(collisionMotionFile)!;
  const importedAnims = imported.animations as Record<string, unknown>;
  const rootTrack = track('root', 'translatex', [[0], [0]]);
  const { bone: _root, ...groupTrack } = rootTrack;
  const rootKeys = [rootTrack, { ...groupTrack, group: 'shared' }].map(t => {
    writeFileSync(collisionMotionFile, rigJsonText({ ...imported, groups: { shared: ['root'] }, animations: {
      ...importedAnims, hop: { duration: 1, loop: true, tracks: [t] },
    } }));
    return refused({ ...base, characters: [{ ...opted, build: 'collision' }], animations: motion });
  });
  write({ ...posed, animations: idle(track(pivot), rootTrack) });
  const authored = composeFromFiles(source);
  say('SPV14_IMPORTED_SHARED_ROOT_REMAINS_REFUSED_AND_AUTHORED_ROOT_REMAINS_VALID',
    rootKeys.every(err => named(err, 'SCENE_ROOT_SHARED', 'animations.hop.tracks[0]', '"root"')) &&
      authored.motion.animations.idle.tracks.some(t => t.bone === 'root' && t.property === 'translatex'),
    `imported direct/group ${rootKeys.map(codes).join(' / ')}; authored shared root retained`, why);

  // Issue #1504: a missing generated pivot has its own fix; other unknown bones still reach Core.
  const declarationWhy = 'issue #1504: an unresolved scene pivot names the character opt-in before the Core compile';
  const missingDeclaration = (run: ReturnType<typeof cli>, index: number, group?: string): boolean => {
    const via = group === undefined ? '' : ` through group "${group}"`;
    const detail = `SCENE_PIVOT_DECLARED: scene.animations.idle.tracks[${index}] — keys bone "${pivot}"${via}; declare "placement_pivot": true on character "figure"`;
    return run.status === 1 && run.out.includes(detail) && !run.out.includes('COMPOSE_RIGC_GREEN') && onlyRefusal(run);
  };
  const undeclared = cli('undeclared', { ...base, animations: motion });
  say('SPVD01_UNDECLARED_PIVOT_NAMES_THE_REQUIRED_OPT_IN', missingDeclaration(undeclared, 0),
    `exit ${undeclared.status}; files ${sceneOutputFiles(undeclared.dir).length}; ${errorLines(undeclared)}`, declarationWhy);
  const unknown = cli('unknown-bone', { ...base, animations: idle(track('figure:missing')) });
  say('SPVD02_OTHER_UNKNOWN_BONES_KEEP_THE_CORE_REFUSAL',
    unknown.status === 1 && unknown.out.includes('COMPOSE_RIGC_GREEN') && unknown.out.includes('CE_COMPILE_ANIMATION_BONE_UNKNOWN') &&
      unknown.out.includes('keys unknown bone "figure:missing"') && !unknown.out.includes('SCENE_PIVOT_DECLARED') && onlyRefusal(unknown),
    `exit ${unknown.status}; files ${sceneOutputFiles(unknown.dir).length}; ${errorLines(unknown)}`, declarationWhy);

  const groupBuild = join(dir, 'pivot-group-build');
  cpSync(build, groupBuild, { recursive: true });
  const groupMotionPath = join(groupBuild, 'rig', 'motion.json');
  const groupMotion = JSON.parse(readFileSync(groupMotionPath, 'utf8')) as MotionSpec;
  groupMotion.groups.move = ['eye', 'placement'];
  writeFileSync(groupMotionPath, rigJsonText(groupMotion));
  const { property, keys } = track(pivot);
  const groupedIdle = idle(track('figure:eye', 'translate'));
  const grouped = cli('undeclared-group', {
    ...base, characters: [{ ...figure, build: 'pivot-group-build' }],
    animations: { idle: { ...groupedIdle.idle, tracks: [...groupedIdle.idle.tracks, { group: 'figure:move', property, keys }] } },
  });
  say('SPVD03_BONE_GROUP_MEMBER_NAMES_THE_REQUIRED_OPT_IN', missingDeclaration(grouped, 1, 'figure:move'),
    `exit ${grouped.status}; files ${sceneOutputFiles(grouped.dir).length}; ${errorLines(grouped)}`, declarationWhy);
}

/** Exercise scene-authored root motion independently of the placement-pivot controls. */
export function runSceneSharedRootControl(
  dir: string, say: FixtureCaseReporter,
  { lastLines, runCli }: Pick<SceneSuiteDependencies, 'lastLines' | 'runCli'>,
): void {
  const figures = ['left', 'right'];
  const plate = 'marker';
  const duration = 1;
  for (const id of figures) writeSceneBuild(join(dir, id), 'plain', { motion: raw => {
    const motion = raw as unknown as MotionSpec;
    motion.animations.idle = { duration, loop: true, note: 'Static figure', tracks: [
      { bone: 'eye', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: duration, v: [0] }] },
    ] };
  } });
  const marker = newRaster(8, 8);
  for (let i = 4; i < marker.data.length; i += 4) marker.data.set([72, 112, 164, 255], i);
  writeFileSync(join(dir, 'marker.png'), encodePngBytes(marker));
  const body = {
    canvas: { width: 80, height: 64 },
    characters: figures.map((id, i) => ({ id, build: id, offset: [i * 36, 8] })),
    plates: [{ name: plate, image: 'marker.png', provenance: 'generated', at: [34, 40] }],
    order: [...figures, plate],
  };
  const shift = [4, 3]; // Spine world pixels, y up.
  const zero = [0, 0];
  const keys = [{ t: 0, v: zero }, { t: 0.5, v: shift }, { t: duration, v: zero }];
  const compose = (bone: string) => {
    const source = join(dir, `${bone}.json`);
    const out = join(dir, `compose-${bone}`);
    writeFileSync(source, sceneText({ ...body, animations: { idle: { duration, loop: true, tracks: [{ bone, property: 'translate', keys }] } } }));
    const run = runCli(['compose', '--scene', source, '--out', out]);
    if (run.status !== 0) return { status: run.status, frames: [], poser: null, error: lastLines(run.out, 4).join(' | ') };
    const build = join(out, 'check', 'build');
    const skeleton = join(build, 'skeleton.json'), atlas = join(build, 'skeleton.atlas');
    const candidate = loadRootCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'), atlasDir: build,
      label: 'scene shared-root control' }, { skeleton, atlas }, 'core');
    const posed = throughRootPoser(candidate.choice, poser => sampleRootAnimation(poser, 'idle', 2, { geometry: true }));
    return { status: run.status, frames: posed.value, poser: posed.poser };
  };

  const slots = [...figures.flatMap(id => [`${id}:cloth`, `${id}:eye`]), plate];
  // Four float32 steps at 32 px cover packed coordinate rounding during world evaluation.
  const tolerance = 2 ** -16;
  const measure = ({ frames }: ReturnType<typeof compose>) => slots.map(slot => {
    const [start, middle, end] = frames.map(frame => frame.attachments?.find(a => a.slot === slot));
    if (frames.length !== 3 || frames[0].time !== 0 || frames[1].time !== 0.5 || frames[2].time !== 1 ||
      start === undefined || middle === undefined || end === undefined || start.vertices.length < 8 ||
      middle.vertices.length !== start.vertices.length || end.vertices.length !== start.vertices.length ||
      middle.attachment !== start.attachment || end.attachment !== start.attachment) return null;
    const delta = middle.vertices.map((v, i) => v - start.vertices[i]);
    const closed = end.vertices.every((v, i) => v === start.vertices[i]);
    const follows = (offset: number[]) => closed && delta.every((v, i) => Math.abs(v - offset[i % 2]) <= tolerance);
    return { follows, evidence: { slot, vertices: delta.length / 2, midpoint: delta.slice(0, 2), closed, moved: follows(shift), stayed: follows(zero) } };
  });
  const root = compose('root'), planted = compose(plate);
  const rootShapes = measure(root), plantedShapes = measure(planted);
  const allFollowRoot = (shapes: ReturnType<typeof measure>) => shapes.every(shape => shape?.follows(shift) === true);
  const plantedIsolated = plantedShapes.slice(0, -1).every(shape => shape?.follows(zero) === true && !shape.follows(shift)) &&
    plantedShapes.at(-1)?.follows(shift) === true;
  const evidence = (run: ReturnType<typeof compose>, shapes: ReturnType<typeof measure>) => ({
    exit: run.status, poser: run.poser, times: run.frames.map(frame => frame.time),
    shapes: shapes.map((shape, i) => shape?.evidence ?? { slot: slots[i], geometry: 'unavailable' }), error: run.error,
  });
  say('SPV30_SCENE_IDLE_ROOT_TRANSLATES_BOTH_FIGURES_AND_NAMED_PLATE',
    root.status === 0 && planted.status === 0 && root.poser === 'core' && planted.poser === 'core' &&
      allFollowRoot(rootShapes) && !allFollowRoot(plantedShapes) && plantedIsolated,
    JSON.stringify({ root: evidence(root, rootShapes), plateTarget: evidence(planted, plantedShapes) }),
    'issue #1503: all packed vertices follow the shared root by [+4,+3] at 0.5 s and close at 1 s; retargeting the same keys to the plate leaves both figures stationary');
}
