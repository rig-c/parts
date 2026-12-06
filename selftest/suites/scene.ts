import { compile as compileBoundaryRig, compileModel } from '@rig-c/core/compile';
import { CompileError } from '@rig-c/core/errors';
import { modelDocument as boundaryModelDocument } from '@rig-c/core/model';
import { poseRawAnimation, readModel as readBoundaryModel } from '@rig-c/core/core';
import { BOUNDARY_COLOUR_LINE, UNDECLARED_BOUNDARY_COLOUR_REASON } from '../../src/boundarycolour.ts';
import { BEHIND_SEAM_LINE, UNDECLARED_BEHIND_SEAM_REASON } from '../../src/behindseams.ts';
import { counter, section, threw } from '../support.ts';
import { UNDECLARED_SETUP_PAINTING_REASON } from '../../src/setuppainting.ts';
import { composePublicExample } from '../../tools/regenerate_examples.ts';
import { buildRunRecord, COMPOSE_RUN_FILE, COMPOSE_RUN_SPEC, type ComposeRun, isRunRecordFile, readPackageIdentity, RUN_STAMP_FILE } from '../../src/runstamp.ts';
import fs, { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename, dirname, join, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checkStage, RIGC_MODEL_DOCUMENT } from '../../src/build.ts';
import { COMPOSE_SEAMS_DIR, COMPOSE_SEAMS_REQUEST, writeComposeSeams } from '../../src/compose-seams.ts';
import {
  loadCandidate as loadRootCandidate, throughPoser as throughRootPoser,
  sampleAnimation as sampleRootAnimation,
} from '@rig-c/core/render-shared';
import {
  barsNotMet, COMPOSED_CHARACTER_BAR_IDS, DEFAULT_PACK_MODE, findRigc, GATE_PROFILE, MOTION_SEAM_LINE, motionSeamLine,
  packedBuildArgs, PACK_PAGE_SIZE, readFrameSet, readSliderStretch, type RigcRunner, rigcRunnerAt,
  sliderStretchBindings, sliderStretchLine, type SliderStretchProvider, officialRenderer,
} from '../../src/check.ts';
import { writeRequirements } from '../../fixtures/reqrig.ts';
import { IDLE_FPS, type MotionSpec } from '../../src/motion.ts';
import { parseConfig } from '../../src/config.ts';
import { failLine as printedFailLine, PartsError, type Problem, problemLine } from '../../src/errors.ts';
import { serializeParts } from '../../src/parts.ts';
import { decodePngBytes, encodePngBytes, newRaster } from '../../src/raster/index.ts';
import { block, constraintConfig, rigConfig, rigImages, rigParts } from '../../fixtures/rig.ts';
import { type MeshAttachment, type RegionAttachment, rigJsonText, type RigSpec } from '../../src/rig.ts';
import { readEditorReceipts } from '../../src/editreceipt.ts';
import {
  type ComposedScene, checkBarsFailed, composeFromFiles, composeStage, PLATE, PLATE_IMAGE,
  SCENE_REPORT_FILE, SCENE_SPEC, scaledConstraint, scaledStop, unprefixedNames, plateImageName,
} from '../../src/scene.ts';
import { queryScenePlacement } from '../../src/scene-placement.ts';
import {
  mergeSceneAnimations, readSceneAnimations, SCENE_BONE_AXES, sceneClipLoopProblems, sceneDrivenTakes,
  scenePoseState, sceneKeyedModel, type SceneDrivenTake,
} from '../../src/sceneclips.ts';
import {
  AnimationState, AnimationStateData, AtlasAttachmentLoader, MixFrom, Physics,
  Skeleton as SpineSkeleton, type SkeletonData, SkeletonJson, TextureAtlas,
} from '@esotericsoftware/spine-core';
import { compareSceneBytes } from '../../scripts/scene_parity.ts';
import {
  SCENE_WIND, sceneCharacterRig, sceneClip, sceneFoldProducerFixture, sceneOutputFiles, sceneText,
  sceneTurnFixture, sceneWindBody, writeCanvasClipSceneFixture, writeFlatPlate,
  writePlacementPivotProducerInput, writePlacementPivotRootBuild, writeSceneBuild,
  writeSceneClipBuild, writeSceneProducerInput, writeSceneWindBuild, writeSceneWindFixture,
  writeTurnSceneBuild,
} from '../../fixtures/scene.ts';
import { writeClipStretchScene } from '../../fixtures/clipstretch.ts';
import { checkClipStretch } from '../../src/clipstretch.ts';
import { physicsOnlyClips } from '../../src/physics-clips.ts';
import type { FixtureCaseReporter, FixtureChildDiagnostic, SceneSuiteDependencies } from '../../selftest.ts';

const REFUSAL_FILE = 'compose-refusal.json';

function readComposeRefusal(out: string) {
  const file = join(out, REFUSAL_FILE);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8')) as {
    spec: string; parts_version: string; scene: { path: string; sha256: string | null };
    stage: string; count: number; findings: Array<Problem & { data: unknown }>;
  };
}

/** A compose FAIL line for `code`, as compose prints it under its `[compose]` prefix, or null. */
function composeFail(out: string, code: string): string | null {
  return out.split('\n').find((l) => l.startsWith(`[compose]   FAIL  ${code}`)) ?? null;
}

/** Independently resolve the published grammar against the serialized Core model. */
function sceneAddressCoverage(modelText: string, driven: Record<string, SceneDrivenTake>,
  fromScene: (take: string, address: readonly string[]) => boolean) {
  const { animations } = readBoundaryModel(modelText, 'scene address coverage');
  const modelTakes = new Set(animations.map(a => a.name));
  const unresolved: string[] = [], omitted: string[] = [];
  const decode = (label: string): string[] | null => {
    if (label === 'drawOrder') return [label];
    const [family, target, ...extra] = label.split(' ');
    if (target === undefined || extra.length !== 0) return null;
    const parts = family === 'deform' || family === 'sequence' ? target.split('/')
      : family === 'ik' || family === 'transform' ? [target] : target.split('.');
    return [family, ...parts.map(part => part.replace(/%(25|20|2E|2F)/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))))];
  };
  for (const { name, timelines, constraints } of animations) {
    const rows: string[][] = [];
    for (const [family, targets] of [['bone', timelines.bones], ['slot', timelines.slots]] as const) {
      for (const target of targets) for (const timeline of target.timelines) rows.push([family, target.name, timeline.kind]);
    }
    for (const family of ['ik', 'transform'] as const) {
      for (const target of constraints[family]) rows.push([family, target.name]);
    }
    for (const [family, targets] of [['path', constraints.path], ['slider', constraints.slider]] as const) {
      for (const { name, ...fields } of targets) {
        for (const [property, keys] of Object.entries(fields)) if (Array.isArray(keys)) rows.push([family, name, property]);
      }
    }
    for (const timeline of constraints.physicsKeyed ?? []) rows.push(['physics', timeline.name, timeline.kind]);
    for (const row of timelines.attachments) for (const family of ['deform', 'sequence'] as const) {
      if (row[family] !== null) rows.push([family, row.skin, row.slot, row.attachment]);
    }
    if (timelines.drawOrder.length > 0) rows.push(['drawOrder']);
    const model = new Set(rows.map(row => JSON.stringify(row)));
    const reported = new Set<string>();
    for (const label of driven[name]?.timelines ?? []) {
      const address = decode(label);
      const id = JSON.stringify(address);
      if (!model.has(id) || address === null || !fromScene(name, address) || reported.has(id)) unresolved.push(`${name}: ${label}`);
      reported.add(id);
    }
    if (!Object.hasOwn(driven, name)) omitted.push(`take ${name}`);
    for (const address of rows) if (fromScene(name, address) && !reported.has(JSON.stringify(address))) {
      omitted.push(`${name}: ${JSON.stringify(address)}`);
    }
  }
  for (const name of Object.keys(driven)) if (!modelTakes.has(name)) unresolved.push(`take ${name}`);
  return { unresolved, omitted };
}

function sceneAddressCoverageGreen(coverage: ReturnType<typeof sceneAddressCoverage> | null): boolean {
  return coverage !== null && coverage.unresolved.length === 0 && coverage.omitted.length === 0;
}

function sceneAxisCensus(dir: string, say: FixtureCaseReporter): void {
  mkdirSync(dir, { recursive: true });
  const rigPath = join(dir, 'rig.json'), motionPath = join(dir, 'motion.json');
  writeFileSync(rigPath, rigJsonText({
    spec: 'rigc-rig/1', name: 'axes', skeleton: { x: 0, y: 0, width: 8, height: 8 },
    bones: [{ name: 'root', x: 0, y: 0 }], slots: [], skins: { default: {} },
  }));
  const wrapper = (animations: unknown) => ({ spec: 'rigc-motion/1', archetype: 'axes', cut: 'axes', easings: {}, groups: {}, animations });
  const track = (property: string, v: unknown) => ({ duration: 0, tracks: [{ bone: 'root', property, keys: [{ t: 0, v }] }] });
  const invented = { probe: track('axis_census_probe', [0]) };
  const shaped = readSceneAnimations(invented, 'shape census');
  writeFileSync(motionPath, rigJsonText(wrapper(invented)));
  const options = { rigPath, motionPath, outDir: dir };
  let refusal: CompileError | null = null;
  try { compileModel(options); } catch (err) {
    if (!(err instanceof CompileError)) throw err;
    refusal = err;
  }
  const named = refusal?.code === 'CE_COMPILE_BONE_TRACK_PROPERTY_UNKNOWN' &&
    refusal.message.includes('animation "probe" bone "root" has no timeline "axis_census_probe"');
  const coreKeys = named && refusal !== null ? /\(it has: ([^)]+)\)/.exec(refusal.message)?.[1].split(', ') ?? [] : [];
  const partsKeys = Object.keys(SCENE_BONE_AXES);
  const difference = (keys: string[]) => ({
    extra: keys.filter(key => !coreKeys.includes(key)), missing: coreKeys.filter(key => !keys.includes(key)),
  });
  const expected = { extra: [], missing: [] };
  say('SC1621_BONE_AXES_KEYS_MATCH_PUBLIC_CORE_COMPILER_CENSUS',
    isDeepStrictEqual(shaped.probe.tracks, invented.probe.tracks) && named && coreKeys.length === 11 &&
      isDeepStrictEqual(difference(partsKeys), expected),
    `parser accepted shape; compiler ${refusal?.code}; census ${coreKeys.join(', ')}; difference ${JSON.stringify(difference(partsKeys))}`, 'issue #1621');
  say('SC1621_BONE_AXES_CENSUS_DETECTS_EXTRA_AND_MISSING_KEYS_INDEPENDENTLY',
    isDeepStrictEqual(difference([...partsKeys, 'axis_census_probe']), { extra: ['axis_census_probe'], missing: [] }) &&
      isDeepStrictEqual(difference(partsKeys.filter(key => key !== 'inherit')), { extra: [], missing: ['inherit'] }),
    `extra ${JSON.stringify(difference([...partsKeys, 'axis_census_probe']))}; missing ${JSON.stringify(difference(partsKeys.filter(key => key !== 'inherit')))}`, 'issue #1621');
  if (!named || coreKeys.length === 0 || !isDeepStrictEqual(difference(partsKeys), expected)) return;
  writeFileSync(motionPath, rigJsonText(wrapper(Object.fromEntries(coreKeys.map(key =>
    [key, track(key, key === 'inherit' ? 'normal' : SCENE_BONE_AXES[key].map(() => 1))])))));
  const error = threw(() => {
    const { model } = compileModel(options);
    if (!coreKeys.every(key => model.animations.get(key)?.bones.get('root')?.has(key))) throw new Error('a compiled timeline is absent');
  });
  say('SC1621_ALL_CENSUSED_BONE_PROPERTIES_COMPILE_IN_ISOLATED_TAKES',
    error === null, `${coreKeys.length} isolated public compile probes; ${error ?? 'all resolved'}`, 'issue #1621');
}

/** Stated directly in Core so the address census can also exercise a sequence and an event. */
export function runSceneAddressControls(dir: string, say: FixtureCaseReporter): void {
  sceneAxisCensus(join(dir, 'axes'), say);
  const images = join(dir, 'images');
  mkdirSync(images, { recursive: true });
  writeFlatPlate(join(images, 'frame1.png'), 4, 4, [32, 64, 96]);
  writeFlatPlate(join(images, 'frame2.png'), 4, 4, [64, 96, 128]);
  const rig = {
    spec: 'rigc-rig/1', name: 'banks', images: 'images', skeleton: { x: 0, y: 0, width: 8, height: 8 },
    bones: [
      { name: 'root', x: 0, y: 0 }, ...['a:has space', 'a:has.dot', 'a:has/slash', 'a:has%20', 'a:target', 'a:driven'].map(name => ({ name, parent: 'root', x: 0, y: 0 })),
    ],
    slots: [{ name: 'a:art/slot', bone: 'root', attachment: 'a:frame%' }, { name: 'a:path.slot', bone: 'root', attachment: 'curve' }],
    skins: { default: {
      'a:art/slot': { 'a:frame%': { sequence: { count: 2 }, path: 'frame' } },
      'a:path.slot': { curve: { type: 'path', vertexCount: 6, vertices: [0, 0, 1, 0, 2, 0, 3, 0, 4, 0, 5, 0] } },
    } },
    constraints: [
      { type: 'physics', name: 'a:wind one', bone: 'a:driven', x: 1, mixGlobal: true },
      { type: 'physics', name: 'a:wind.two', bone: 'a:target', rotate: 1 },
      { type: 'slider', name: 'a:dial/one', animation: 'idle' },
      { type: 'path', name: 'a:path%', bones: ['a:driven'], slot: 'a:path.slot' },
      { type: 'ik', name: 'a:aim one', bones: ['a:driven'], target: 'a:target' },
      { type: 'transform', name: 'a:copy.one', bones: ['a:driven'], source: 'a:target' },
    ],
    events: { pulse: {} },
  };
  const keys = (v: number[]) => [0, 1].map(t => ({ t, v }));
  const idle = { duration: 1, loop: true as const, note: '', tracks: [{ bone: 'a:driven', property: 'rotate', keys: keys([0]) }] };
  const motion: ComposedScene['motion'] = {
    spec: 'rigc-motion/1', archetype: 'banks', cut: 'banks', easings: {}, animations: { idle },
    groups: {
      positions: ['a:has/slash', 'a:has.dot', 'a:has space', 'a:has%20'], colour: ['a:path.slot', 'a:art/slot'],
      winds: ['a:wind.two', 'a:wind one'],
    },
  };
  const authored = {
    take: {
      duration: 1, tracks: [
        { slider: 'a:dial/one', property: 'time', keys: keys([0]) },
        { group: 'winds', property: 'mix', keys: keys([1]) },
        { physics: '*', property: 'mix', keys: keys([1]) },
        { physics: 'a:wind.two', property: 'wind', keys: keys([0]) },
        { group: 'colour', property: 'alpha', keys: keys([1]) },
        { path: 'a:path%', property: 'position', keys: keys([0]) },
        { group: 'positions', property: 'translatex', keys: keys([0]) },
      ],
      ik: [{ constraint: 'a:aim one', keys: [{ t: 0 }, { t: 1 }] }],
      transform: [{ constraint: 'a:copy.one', keys: [{ t: 0 }, { t: 1 }] }],
      deform: [{ slot: 'a:path.slot', attachment: 'curve', keys: [{ t: 0 }, { t: 1 }] }],
      sequence: [{ slot: 'a:art/slot', attachment: 'a:frame%', keys: [{ t: 0, index: 1 }, { t: 1, index: 1 }] }],
      drawOrder: [{ t: 0 }, { t: 1 }],
      events: [{ t: 0.5, name: 'pulse' }],
    },
  };
  const expected = [
    'bone a:has%20space.translatex', 'bone a:has%2520.translatex', 'bone a:has%2Edot.translatex', 'bone a:has%2Fslash.translatex',
    'deform default/a:path%2Eslot/curve', 'drawOrder', 'ik a:aim%20one', 'path a:path%25.position', 'physics *.mix',
    'physics a:wind%20one.mix', 'physics a:wind%2Etwo.mix', 'physics a:wind%2Etwo.wind',
    'sequence default/a:art%2Fslot/a:frame%25', 'slider a:dial%2Fone.time',
    'slot a:art%2Fslot.alpha', 'slot a:path%2Eslot.alpha', 'transform a:copy%2Eone',
  ];
  const rigPath = join(dir, 'rig.json'), motionPath = join(dir, 'motion.json');
  writeFileSync(rigPath, rigJsonText(rig));
  const modelBytes = (animations: unknown): string => {
    writeFileSync(motionPath, rigJsonText({ ...motion, animations }));
    const built = compileBoundaryRig({ rigPath, motionPath, outDir: join(dir, 'build') });
    return boundaryModelDocument(built.model, built.skeletonText, built.atlasText);
  };
  const before = modelBytes({ ...motion.animations, ...authored });
  const clips = readSceneAnimations(authored, 'address banks');
  const audit = mergeSceneAnimations(rig as unknown as RigSpec, motion, clips);
  const driven = sceneDrivenTakes(motion, clips);
  const after = modelBytes(motion.animations);
  const fromScene = (take: string) => take === 'take';
  const coverage = sceneAddressCoverage(after, driven, fromScene);
  const emittedEvents = readBoundaryModel(after).animations.find(a => a.name === 'take')?.timelines.events.length;
  say('SC1621_REPORT_RESOLVES_ALL_CORE_BANKS_AND_ROUND_TRIPS_DELIMITERS',
    audit.problems.length === 0 && emittedEvents === 1 && sceneAddressCoverageGreen(coverage) &&
      isDeepStrictEqual(driven, { idle: { view: false, timelines: [] }, take: { view: false, timelines: expected } }),
    `${expected.length} addresses; events ${emittedEvents}; coverage ${JSON.stringify(coverage)}; report ${JSON.stringify(driven)}`, 'issue #1621');
  say('SC1621_AUTHORED_MERGE_MATCHES_INDEPENDENT_CORE_MODEL_BYTES',
    before === after, `manual composition and report path SHA-256 ${createHash('sha256').update(before).digest('hex')}/${createHash('sha256').update(after).digest('hex')}`, 'issue #1621');
  const fake = 'sequence default/a:art%2Fslot/fake';
  const planted = { ...driven, take: { ...driven.take, timelines: [...driven.take.timelines, fake] } };
  const missing = { ...driven, take: { ...driven.take, timelines: driven.take.timelines.filter(s => s !== 'drawOrder') } };
  const withFake = sceneAddressCoverage(after, planted, fromScene), withMissing = sceneAddressCoverage(after, missing, fromScene);
  say('SC1621_ADDRESS_COVERAGE_REFUSES_FAKE_AND_OMITTED_TIMELINES_INDEPENDENTLY',
    sceneAddressCoverageGreen(coverage) && isDeepStrictEqual(withFake, { unresolved: [`take: ${fake}`], omitted: [] }) &&
      isDeepStrictEqual(withMissing, { unresolved: [], omitted: ['take: ["drawOrder"]'] }),
    `fake ${JSON.stringify(withFake)}; missing ${JSON.stringify(withMissing)}`, 'issue #1621');
}

export function runSceneOwnershipControls(
  dir: string, say: FixtureCaseReporter,
  { lastLines, readJsonFile, refusals, runCli }: Pick<
    SceneSuiteDependencies,
    'lastLines' | 'readJsonFile' | 'refusals' | 'runCli'
  >,
): void {
  const why = 'issue #1621';
  const keys = (v: number[]) => [0, 4].map(t => ({ t, v }));
  const keyed = (bone: string, property: string, v: number[]) => ({ bone, property, keys: keys(v) });
  writeSceneBuild(join(dir, 'character'), 'plain', {
    rig: raw => {
      const bones = raw.bones as RigSpec['bones'];
      bones.push({ name: 'dial', parent: 'eye', x: 2, y: 0 },
        ...['ik_out', 'slider_out', 'physics_out'].map(name => ({ name, parent: 'body', x: 0, y: 0, length: 1 })));
      raw.constraints = [
        { type: 'ik', name: 'aim', target: 'dial', bones: ['ik_out'] },
        { type: 'slider', name: 'slider', bone: 'dial', property: 'rotate', from: -1, max: 1, animation: 'drive', local: true },
        { type: 'physics', name: 'spring', bone: 'physics_out', x: 1 },
      ];
    },
    motion: raw => {
      const motion = raw as unknown as ComposedScene['motion'];
      motion.animations.idle.tracks.push(keyed('eye', 'translatex', [0]));
      motion.animations.drive = { duration: 4, tracks: [keyed('slider_out', 'rotate', [0])] };
    },
  });
  writeSceneBuild(join(dir, 'draw'), 'plain', { motion: raw => {
    const motion = raw as unknown as MotionSpec;
    Object.assign(motion.animations.idle, { drawOrder: [{ t: 0, offsets: [{ slot: 'eye', offset: 0 }] }, { t: 4 }] });
  } });
  const run = (label: string, tracks: ReturnType<typeof keyed>[], drawOrder?: unknown, build = 'character') => {
    const source = join(dir, `${label}.json`), out = join(dir, label);
    writeFileSync(source, sceneText({
      canvas: { width: 40, height: 40 },
      characters: [{ id: 'a', build, offset: [0, 0] }], order: ['a'],
      animations: { idle: { duration: 4, tracks, ...(drawOrder === undefined ? {} : { drawOrder }) } },
    }));
    return { ...runCli(['compose', '--scene', source, '--out', out, '--output-profile', 'preview']), outDir: out, source };
  };
  const closed = (result: ReturnType<typeof run>) =>
    result.status === 1 && isDeepStrictEqual(sceneOutputFiles(result.outDir), [REFUSAL_FILE]);
  const shared = (result: ReturnType<typeof run>) => result.out.split('\n').filter(line => line.startsWith('[compose]   FAIL  SCENE_CHANNEL_SHARED:'));
  const axis = keyed('a:eye', 'translate', [0, 0]);
  const overlap = run('overlap', [axis, ...['ik_out', 'slider_out', 'physics_out'].map(name => keyed(`a:${name}`, 'rotate', [0]))]);
  const axisLines: Array<[string, string]> = ['y', 'x'].map(axis => ['scene.animations.idle bone "a:eye"',
    `the scene producer's "translate" and the character producer's "translate${axis}" both key ${axis}`]);
  const writerLines: Array<[string, string]> = [['ik', 'aim', 'ik_out'], ['slider', 'slider', 'slider_out'], ['physics', 'spring', 'physics_out']]
    .map(([family, name, bone]) => [`scene.animations.idle bone "a:${bone}"`, `the scene producer keys "rotate"; the character producer's ${family} constraint "a:${name}" writes this bone`]);
  const expected = [...axisLines, ...writerLines].map(([object, detail]) => ({ code: 'SCENE_CHANNEL_SHARED', object, detail }));
  const overlapRefusal = readComposeRefusal(overlap.outDir);
  say('SC1621_SCENE_CHANNEL_SHARED_NAMES_AXIS_AND_RIG_CONSTRAINT_WRITERS',
    closed(overlap) && isDeepStrictEqual(shared(overlap), expected.map(problem => `[compose] ${printedFailLine(problem)}`)) &&
      overlapRefusal?.count === expected.length &&
      isDeepStrictEqual(overlapRefusal.findings, expected.map(problem => ({ ...problem, data: null }))),
    `exit ${overlap.status}; ${shared(overlap).join(' | ') || lastLines(overlap.out, 5).join(' | ')}`, why);

  const readOnly = composeFromFiles(overlap.source).sceneChannels?.problems;
  say('SC1621_READ_ONLY_COMPOSE_EXPOSES_THE_RED_CHANNEL_AUDIT',
    isDeepStrictEqual(readOnly, expected), `read-only verdict ${readOnly?.length ? 'RED' : 'GREEN'}; ${readOnly?.map(problemLine).join(' | ')}`, why);

  const drawOrder = [{ t: 0 }, { t: 4 }];
  const good = run('child-input', [keyed('a:dial', 'rotate', [0])], drawOrder);
  const report = readJsonFile(join(good.outDir, SCENE_REPORT_FILE)) as unknown as ComposedScene['report'] | null;
  const model = join(good.outDir, 'check', 'build', RIGC_MODEL_DOCUMENT);
  const coverage = report === null || !existsSync(model) ? null :
    sceneAddressCoverage(readFileSync(model, 'utf8'), report.scene_driven, (take, address) =>
      take === 'idle' && (address[1] === 'a:dial' || address[0] === 'drawOrder'));
  say('SC1621_CHARACTER_PARENT_AND_CONSTRAINT_INPUT_CAN_BE_SCENE_KEYED_ON_CHILD',
    good.status === 0 && sceneAddressCoverageGreen(coverage) &&
      isDeepStrictEqual(report?.scene_driven, {
        'a:drive': { view: false, timelines: [] }, idle: { view: false, timelines: ['bone a:dial.rotate', 'drawOrder'] },
      }),
    `exit ${good.status}; coverage ${JSON.stringify(coverage)}; ${good.status === 0 ? 'Core-gated child dial' : lastLines(good.out, 5).join(' | ')}`, why);

  const duplicate = run('same-property', [axis, keyed('a:eye', 'translatex', [0])]);
  const invalid = run('unknown-property', [axis, keyed('a:eye', 'unmapped_axis', [0])]);
  const invalidAudit = composeFromFiles(invalid.source).sceneChannels?.problems.filter(p => p.code === 'SCENE_BONE_PROPERTY_UNKNOWN');
  say('SC1621_SHARED_AXES_DO_NOT_MASK_CORE_DUPLICATE_OR_INVALID_PROPERTY',
    [duplicate, invalid].every(result => closed(result) && shared(result).length === 0) &&
      duplicate.out.includes('CE_COMPILE_ANIMATION_TRACK_DUPLICATE') && duplicate.out.includes('has two tracks on a:eye.translatex; merge them into one track') &&
      invalid.out.includes('CE_COMPILE_BONE_TRACK_PROPERTY_UNKNOWN') && invalid.out.includes('bone "a:eye" has no timeline "unmapped_axis"') &&
      composeFail(invalid.out, 'SCENE_BONE_PROPERTY_UNKNOWN') === null && invalidAudit?.length === 1 &&
      invalidAudit[0].object === 'scene.animations.idle bone "a:eye"' && invalidAudit[0].detail.includes('the scene producer keys "unmapped_axis"'),
    `duplicate ${duplicate.status}, invalid ${invalid.status}; ${[duplicate, invalid].map(r => composeFail(r.out, 'COMPOSE_RIGC_GREEN')).join(' | ')}` +
      `; read-only audit ${invalidAudit?.map(problemLine).join(' | ') || 'no matching problem'}`, why);

  const draw = run('draw-character', [], drawOrder, 'draw');
  const drawReaderProblem: Problem = {
    code: 'SCENE_BUILD_FIELD_KNOWN',
    object: 'character "a" (draw) motion.json animations.idle.drawOrder',
    detail: 'is a key compose does not know how to prefix or place (it knows duration, loop, note, tracks, deform); what build writes is composed, and a key nobody prefixes could name a bone of the wrong character',
  };
  const drawReadOnly = refusals(() => composeFromFiles(draw.source));
  say('SC1621_CHARACTER_DRAW_ORDER_STAYS_REFUSED_BY_THE_EXISTING_READER',
    closed(draw) && composeFail(draw.out, drawReaderProblem.code) === `[compose] ${printedFailLine(drawReaderProblem)}` &&
      isDeepStrictEqual(drawReadOnly?.problems.filter(p => p.code === drawReaderProblem.code), [drawReaderProblem]) &&
      composeFail(draw.out, 'COMPOSE_RIGC_GREEN') === null,
    `exit ${draw.status}; ${composeFail(draw.out, drawReaderProblem.code)}`, why);

  const drawInvalid = run('draw-invalid', [], [{ t: 0, offsets: [{ slot: 'unknown', offset: 0 }] }, { t: 4 }]);
  const drawEmpty = run('draw-empty', [], []);
  say('SC1621_SCENE_DRAW_ORDER_PRESERVES_CORE_KEY_VALIDATION',
    closed(drawInvalid) && shared(drawInvalid).length === 0 && drawInvalid.out.includes('CE_COMPILE_DRAW_ORDER_SLOT_UNKNOWN') &&
      drawInvalid.out.includes('drawOrder at t=0: slot "unknown" is not one this rig emits') &&
      closed(drawEmpty) && shared(drawEmpty).length === 0 && drawEmpty.out.includes('CE_COMPILE_TIMELINE_KEYS_EMPTY') &&
      drawEmpty.out.includes('drawOrder: no keys'),
    `invalid scene drawOrder ${[drawInvalid, drawEmpty].map(r => `${r.status} ${composeFail(r.out, 'COMPOSE_RIGC_GREEN')}`).join(' | ')}`, why);
}

/** Compare the public placement query with compose on the small canvas_clip build. */
function runScenePlacementQueryControls(
  dir: string, say: FixtureCaseReporter, refusals: SceneSuiteDependencies['refusals'],
): void {
  const canvas = { width: 24, height: 24 };
  const build = 'figure';
  const scale = 0.50000001;
  // The small fixture's cloth [10, 10, 26, 18] and eye [16, 26, 20, 28] span [10, 10, 26, 28].
  const cases = [
    { name: 'SC1725A_STRICTLY_INSIDE_IS_UNUSED', id: 'inside', offset: [-6, -6], bounds: [4, 4, 20, 22], clipped: undefined },
    { name: 'SC1725B_EXACT_EDGE_CONTACT_IS_UNUSED', id: 'edge', offset: [-2, -4], bounds: [8, 6, 24, 24], clipped: undefined },
    { name: 'SC1725O_EXACT_ORIGIN_CONTACT_IS_UNUSED', id: 'origin', offset: [-10, -10], bounds: [0, 0, 16, 18], clipped: undefined },
    { name: 'SC1725D_LEFT_OVERFLOW_CLIPS', id: 'left', offset: [-11, -6], bounds: [-1, 4, 15, 22], clipped: [0, 4, 15, 22] },
    { name: 'SC1725E_TOP_OVERFLOW_CLIPS', id: 'top', offset: [-6, -11], bounds: [4, -1, 20, 17], clipped: [4, 0, 20, 17] },
    { name: 'SC1725F_RIGHT_OVERFLOW_CLIPS', id: 'right', offset: [-1, -6], bounds: [9, 4, 25, 22], clipped: [9, 4, 24, 22] },
    { name: 'SC1725G_BOTTOM_OVERFLOW_CLIPS', id: 'bottom', offset: [-6, -3], bounds: [4, 7, 20, 25], clipped: [4, 7, 20, 24] },
    // 26 × 0.50000001 = 13.00000026, rounded to 13 before the 11 px translation.
    { name: 'SC1725H_NON_UNIT_SCALE_ROUNDS_TO_THE_CANVAS_EDGE', id: 'rounded', offset: [11, -3], scale, bounds: [16, 2, 24, 11], clipped: undefined },
  ];
  const characters = cases.map(row => ({
    id: row.id, build, offset: row.offset,
    ...(row.scale === undefined ? {} : { scale: row.scale }),
    ...(row.clipped === undefined ? {} : { canvas_clip: true }),
  }));
  const expected = cases.map(({ id, bounds, clipped }) => ({
    id, bounds, overflow: clipped !== undefined, clip: clipped === undefined ? 'unused' : 'ok',
  }));
  const order = characters.map(({ id }) => id).reverse();
  const scene = (tag: string, cast: typeof characters, drawOrder = order, home = dir): string => {
    const source = join(home, `placement-${tag}.json`);
    writeFileSync(source, sceneText({ canvas, characters: cast, order: drawOrder }));
    return source;
  };
  const source = scene('query', characters);
  let rows: ReturnType<typeof queryScenePlacement> = [];
  const queryRefusal = refusals(() => { rows = queryScenePlacement(source); });
  let composed: ComposedScene['report']['characters'] = [];
  const composeRefusal = refusals(() => { composed = composeFromFiles(source).report.characters; });
  const why = 'issue #1725: the query reads the placed part union and predicts the compose placement verdict';
  const refusalNames = (problems: readonly Problem[]) => problems.map(({ code, object }) => `${code} ${object}`).join(' | ');
  for (const [i, control] of cases.entries()) {
    const row = rows[i];
    const report = composed[i];
    say(control.name,
      isDeepStrictEqual(row, expected[i]) && report?.id === control.id && isDeepStrictEqual(report.bounds, control.bounds) &&
        isDeepStrictEqual(report.clipped_bounds, control.clipped) && report.canvas_clip === (control.clipped === undefined ? undefined : true),
      `query ${queryRefusal === null ? JSON.stringify(row) : refusalNames(queryRefusal.problems)}; ` +
        `compose ${composeRefusal === null ? JSON.stringify([report?.bounds, report?.clipped_bounds]) : refusalNames(composeRefusal.problems)}`, why);
  }

  const edge = expected[1];
  // Plant the inclusive comparisons that would turn exact contact into overflow.
  const contactIsOverflow = ([x0, y0, x1, y1]: number[]) => x0 <= 0 || y0 <= 0 || x1 >= canvas.width || y1 >= canvas.height;
  const plantedEdge = { ...edge, overflow: contactIsOverflow(edge.bounds) };
  say('SC1725C_INCLUSIVE_OVERFLOW_COMPARATOR_FAILS_AT_EDGE_CONTACT',
    plantedEdge.overflow && !isDeepStrictEqual(plantedEdge, edge),
    `on ${JSON.stringify(edge.bounds)} exclusive overflow is false; planted inclusive overflow is ${plantedEdge.overflow}`, why);

  const onlyHome = join(dir, 'placement-manifest-only');
  const onlyBuild = join(onlyHome, build);
  mkdirSync(onlyBuild, { recursive: true });
  cpSync(join(dir, build, 'parts.json'), join(onlyBuild, 'parts.json'));
  const onlySource = scene('query', characters, order, onlyHome);
  const onlyRows = queryScenePlacement(onlySource);
  say('SC1725I_PARTS_JSON_ALONE_RETURNS_ROWS_IN_DECLARATION_ORDER',
    isDeepStrictEqual(onlyRows, expected) && isDeepStrictEqual(rows, expected),
    `declared ${expected.map(row => row.id).join(', ')}; draw order ${order.join(', ')}; manifest-only query ${onlyRows.map(row => row.id).join(', ')}`, why);

  const forcedClip = characters.filter(row => row.canvas_clip === undefined).map(row => ({ ...row, canvas_clip: true }));
  const forcedSource = scene('unused', forcedClip, forcedClip.map(row => row.id));
  const unused = refusals(() => composeFromFiles(forcedSource))?.problems ?? [];
  say('SC1725J_COMPOSE_REFUSES_UNUSED_CLIP_FOR_INSIDE_CONTACT_AND_ROUNDED_BOXES',
    isDeepStrictEqual(queryScenePlacement(forcedSource), expected.filter(row => !row.overflow)) &&
      unused.length === forcedClip.length && forcedClip.every(({ id }, i) =>
        unused[i]?.code === 'SCENE_CHARACTER_CLIP_UNUSED' && unused[i]?.object === `scene.characters[${i}] "${id}"`),
    `explicit clip on ${forcedClip.map(row => row.id).join(', ')}: ${refusalNames(unused)}`, why);

  const bare = scene('undeclared', characters.map(({ canvas_clip: _clip, ...row }) => row));
  const required = refusals(() => composeFromFiles(bare))?.problems ?? [];
  const overflowing = expected.flatMap((row, index) => row.overflow ? [{ row, index }] : []);
  say('SC1725K_COMPOSE_REFUSES_UNDECLARED_OVERFLOW_ON_ALL_FOUR_EDGES',
    isDeepStrictEqual(queryScenePlacement(bare), expected) && required.length === overflowing.length &&
      overflowing.every(({ row, index }, i) => required[i]?.code === 'SCENE_CHARACTER_INSIDE_CANVAS' &&
        required[i]?.object === `scene.characters[${index}] "${row.id}"` && required[i]?.detail.includes(`canvas px [${row.bounds.join(', ')}]`)),
    `no clip declaration: ${refusalNames(required)}`, why);

  const emptySource = scene('empty', [{ id: 'empty', build, offset: [-26, -6], canvas_clip: true }], ['empty']);
  const empty = queryScenePlacement(emptySource);
  const emptyProblems = refusals(() => composeFromFiles(emptySource))?.problems ?? [];
  say('SC1725L_ZERO_WIDTH_INTERSECTION_IS_EMPTY_AND_COMPOSE_REFUSES',
    isDeepStrictEqual(empty, [{ id: 'empty', bounds: [-16, 4, 0, 22], overflow: true, clip: 'empty' }]) &&
      emptyProblems.length === 1 && emptyProblems[0]?.code === 'SCENE_CHARACTER_CLIP_EMPTY' &&
      emptyProblems[0]?.object === 'scene.characters[0] "empty"' && emptyProblems[0]?.detail.includes('canvas px [-16, 4, 0, 22]'),
    `query ${JSON.stringify(empty)}; compose ${emptyProblems.map(problemLine).join(' | ')}`, why);

  const absentBuild = 'placement-missing-manifest';
  cpSync(join(dir, build), join(dir, absentBuild), { recursive: true, filter: path => basename(path) !== 'parts.json' });
  const missingManifestSource = scene('missing-manifest', [{ ...characters[0], build: absentBuild }], ['inside']);
  const missingScene = join(dir, 'placement-missing-scene.json');
  for (const { name, path, code, object } of [
    { name: 'SC1725M_MISSING_MANIFEST_REFUSAL_MATCHES_COMPOSE', path: missingManifestSource,
      code: 'SCENE_BUILD_PRESENT', object: join(dir, absentBuild, 'parts.json') },
    { name: 'SC1725N_MISSING_SCENE_REFUSAL_MATCHES_COMPOSE', path: missingScene, code: 'SCENE_FILE', object: missingScene },
  ]) {
    const queryProblems = refusals(() => queryScenePlacement(path))?.problems ?? [];
    const composeProblems = refusals(() => composeFromFiles(path))?.problems ?? [];
    say(name, queryProblems.length === 1 && queryProblems[0]?.code === code && queryProblems[0]?.object === object &&
      isDeepStrictEqual(queryProblems, composeProblems),
    `query ${queryProblems.map(problemLine).join(' | ')}; compose ${composeProblems.map(problemLine).join(' | ')}`, why);
  }
}

/** Setup placement is reported and receipted, with native art kept for animation. */
function runCanvasClipSceneControls(
  dir: string, legacyReceiptOut: string, say: FixtureCaseReporter,
  { entries, lastLines, readJsonFile, refusals, runCli }: Pick<
    SceneSuiteDependencies,
    'entries' | 'lastLines' | 'readJsonFile' | 'refusals' | 'runCli'
  >,
): void {
  const smallDir = join(dir, 'clip-small');
  const exactDir = join(dir, 'clip-exact');
  const small = writeCanvasClipSceneFixture(smallDir, 'small');
  const exact = writeCanvasClipSceneFixture(exactDir, 'exact');
  runScenePlacementQueryControls(smallDir, say, refusals);
  const compose = (source: string, out: string) => runCli(['compose', '--scene', source, '--out', out]);
  const green = (home: string, source: string, name: string, bounds: number[], clipped: number[], backdrop = false, outputName = 'green'): string => {
    const out = join(home, outputName);
    const sourceImages = join(home, 'figure', 'rig', 'images');
    const imagePairs = sceneOutputFiles(sourceImages).filter(file => file.endsWith('.png'))
      .map(file => ({ source: join(sourceImages, file), emitted: `figure.${file}` }));
    if (backdrop) imagePairs.push({ source: join(home, 'backdrop.png'), emitted: 'scene-plate.0.png' });
    const originals = imagePairs.map(pair => readFileSync(pair.source));
    const sceneSha = createHash('sha256').update(readFileSync(source)).digest('hex');
    const run = compose(source, out);
    const check = readJsonFile(join(out, 'check', 'check.json'));
    const report = readJsonFile(join(out, SCENE_REPORT_FILE));
    const receipt = readJsonFile(join(out, COMPOSE_RUN_FILE));
    const row = (report?.characters as Array<Record<string, unknown>> | undefined)?.[0];
    const receiptRow = (receipt?.characters as Array<{ id: string; placement?: Record<string, unknown> }> | undefined)?.[0];
    const binding = receipt?.scene as { path?: string; sha256?: string } | undefined;
    const placement = receiptRow?.placement;
    const correctPlacement = (value: Record<string, unknown> | undefined) =>
      value?.canvas_clip === true && JSON.stringify(value.bounds) === JSON.stringify(bounds) &&
      JSON.stringify(value.clipped_bounds) === JSON.stringify(clipped);
    const reportMatches = row?.id === 'figure' && correctPlacement(row);
    const receiptMatches = receipt?.spec === COMPOSE_RUN_SPEC && receiptRow?.id === 'figure' && placement !== undefined &&
      correctPlacement(placement) && Object.keys(placement).length === 3 &&
      binding?.path === source && binding.sha256 === sceneSha;
    const consoleRow = run.out.split('\n').find(line => line.startsWith('[compose]   figure:'));
    const clippedAt = consoleRow?.search(/\bclipped\b/) ?? -1;
    const consoleMatches = clippedAt >= 0 && consoleRow?.slice(0, clippedAt).includes(`bounds [${bounds.join(', ')}]`) === true &&
      consoleRow?.endsWith(`[${clipped.join(', ')}]`) === true;
    const outputImages = join(out, 'rig', 'images');
    const imagesMatch = originals.length > 0 && sceneOutputFiles(outputImages).length === originals.length &&
      imagePairs.every((pair, i) => {
        const emitted = join(outputImages, pair.emitted);
        return existsSync(emitted) && readFileSync(emitted).equals(originals[i]) && readFileSync(pair.source).equals(originals[i]);
      });
    const gate = run.out.split('\n').some(line => line.startsWith('[compose]   rigc build --profile rig-play --pack') && line.endsWith('exit 0')) &&
      check?.gate_spine_html_green === true && check.PASS === true &&
      existsSync(join(out, 'check', 'build', 'skeleton.json'));
    const diagnostic = run.status === 0 ? '' : `; ${lastLines(run.out, 4).join(' | ').slice(0, 400)}`;
    say(name, run.status === 0 && gate && reportMatches && receiptMatches && consoleMatches && imagesMatch,
      `exit ${run.status}; gate and check ${gate}; scene row ${reportMatches}; receipt ${receiptMatches}; console ${consoleMatches}; ${originals.length} PNGs equal ${imagesMatch}${diagnostic}`,
      'issue #1491: explicit clipping records the placed box and canvas intersection through the real gate and check, and preserves every consumed PNG byte');
    return out;
  };
  const smallOut = green(smallDir, small.source, 'SC141_SMALL_CANVAS_CLIP_COMPOSES_WITH_PLACEMENT_AND_NATIVE_ART', [-2, -2, 14, 16], [0, 0, 12, 14]);
  const exactOut = green(exactDir, exact.source, 'SC142_EXACT_CANVAS_CLIP_COMPOSES_WITH_PLACEMENT_AND_NATIVE_ART',
    [-88, -99, 1832, 981], [0, 0, 1744, 981], true);

  type ReceiptRow = Record<string, unknown> & { placement?: Record<string, unknown> };
  const receiptRows = (out: string): ReceiptRow[] =>
    (readJsonFile(join(out, COMPOSE_RUN_FILE))?.characters as ReceiptRow[] | undefined) ?? [];
  const [clippedRow] = receiptRows(exactOut);
  const placement = clippedRow?.placement;
  const characterKeys = (row: ReceiptRow | undefined): string => JSON.stringify(Object.keys(row ?? {}));
  const placementKeys = (row: ReceiptRow | undefined): string => JSON.stringify(Object.keys(row?.placement ?? {}));
  const hasPlacementOrder = (row: ReceiptRow | undefined): boolean =>
    characterKeys(row) === '["id","build","files","placement"]' && placementKeys(row) === '["canvas_clip","bounds","clipped_bounds"]';
  const reverseKeys = (row: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(row).reverse());
  const rejectsCharacterReorder = clippedRow !== undefined && !hasPlacementOrder(reverseKeys(clippedRow));
  const rejectsPlacementReorder = placement !== undefined && !hasPlacementOrder({ ...clippedRow, placement: reverseKeys(placement) });
  const legacyRows = receiptRows(legacyReceiptOut);
  const legacyOmitsPlacement = legacyRows.length > 0 && legacyRows.every(row => !Object.hasOwn(row, 'placement'));
  say('SC150_COMPOSE_RUN_PLACEMENT_KEYS_KEEP_WIRE_ORDER',
    hasPlacementOrder(clippedRow) && rejectsCharacterReorder && rejectsPlacementReorder && legacyOmitsPlacement,
    `character ${characterKeys(clippedRow)}; placement ${placementKeys(clippedRow)}; ` +
      `default ${legacyRows.length} row(s) omit placement ${legacyOmitsPlacement}; reordered character/placement refused ${rejectsCharacterReorder}/${rejectsPlacementReorder}`,
    'issue #1491: read the written compose receipts and reject either key order changing independently');

  const frameDir = join(exactOut, 'check', 'idle_frames');
  const idle = existsSync(join(frameDir, 'frames.json')) ? readFrameSet(frameDir) : null;
  const vp = idle?.viewport;
  // A 16:9 canvas at the existing 640 px preview limit measures 640 by 360.
  const stageBox = vp?.x === -872 && vp.y === 0 && vp.width === 1744 && vp.height === 981;
  const raster = vp?.pixelWidth === 640 && vp.pixelHeight === 360 && idle?.frames.every(f => f.image.width === 640 && f.image.height === 360) === true;
  say('SC148_CANVAS_CLIP_IDLE_PREVIEWS_USE_THE_STAGE_VIEWPORT',
    stageBox && raster && idle?.fps === 12 && idle.sampled === 13 && idle.written === 13,
    `viewport ${JSON.stringify(vp)}; frames ${idle?.written ?? 0} at ${idle?.fps ?? 'unknown'} fps; PNG sizes match ${raster}`,
    'issue #1491: the stage clips the retained preview raster at the existing size and frame rate while the compiled rig retains the full art');

  const refuse = (source: string, out: string, code: string, name: string, matches: (line: string) => boolean): void => {
    const run = compose(source, out);
    const line = composeFail(run.out, code);
    const failures = run.out.split('\n').filter(l => l.startsWith('[compose]   FAIL  '));
    const emitted = entries(out);
    say(name, run.status === 1 && failures.length === 1 && line !== null && matches(line) && isDeepStrictEqual(emitted, [REFUSAL_FILE]),
      `exit ${run.status}; ${failures.length} refusal(s); ${emitted.length} output entries; ${(line ?? lastLines(run.out, 3).join(' | ')).slice(0, 420)}`,
      'issue #1491: a refused placement names the offending declaration before gate or output');
  };
  const legacyLine = '[compose]   FAIL  SCENE_CHARACTER_INSIDE_CANVAS: scene.characters[0] "figure" — ' +
    "its parts' boxes (rig px [0, 0, 1920, 1080]) at offset [-88, -99] cover canvas px [-88, -99, 1832, 981], " +
    'which leaves the 1744x981 canvas; 0 <= x0, 0 <= y0, x1 <= 1744 and y1 <= 981 are required (see rig-parts guide SCENE_CHARACTER_INSIDE_CANVAS)';
  refuse(exact.legacy, join(exactDir, 'legacy-red'), 'SCENE_CHARACTER_INSIDE_CANVAS', 'SC143_EXACT_OVERFLOW_WITHOUT_OPT_IN_KEEPS_ITS_LEGACY_REFUSAL',
    line => line === legacyLine);

  const body = readJsonFile(small.source)!;
  const character = (body.characters as Array<Record<string, unknown>>)[0];
  const plant = (tag: string, code: string, name: string, edit: Record<string, unknown>, sceneEdit: Record<string, unknown> = {}, field = 'scene.characters[0]'): void => {
    const source = join(smallDir, `${tag}.json`);
    writeFileSync(source, sceneText({ ...body, ...sceneEdit, characters: [{ ...character, ...edit }] }));
    refuse(source, join(smallDir, tag), code, name, line => line.includes(field));
  };
  const brokenBuild = join(smallDir, 'nonfinite-build');
  cpSync(join(smallDir, 'figure'), brokenBuild, { recursive: true });
  const parts = rigParts();
  // Both numbers are finite in JSON. Their sum in the manifest union overflows.
  Object.assign(parts.parts[0], { x: 1e308, w: 1e308 });
  writeFileSync(join(brokenBuild, 'parts.json'), serializeParts(parts));
  plant('nonfinite', 'SCENE_CHARACTER_CLIP_BOUNDS', 'SC144_CANVAS_CLIP_REFUSES_NONFINITE_BOUNDS', { build: 'nonfinite-build' });
  plant('contained', 'SCENE_CHARACTER_CLIP_UNUSED', 'SC145_CANVAS_CLIP_REFUSES_FULL_CONTAINMENT_AT_THE_EDGE',
    { offset: [-10, -10] }, { canvas: { width: 16, height: 18 } });
  const contained = join(smallDir, 'contained.json');
  const readOutput = (file: string) => existsSync(file) ? readFileSync(file) : null;
  const greenPath = join(smallOut, COMPOSE_RUN_FILE);
  const redPath = join(smallOut, REFUSAL_FILE);
  const initialGreen = readOutput(greenPath);
  const initiallyExclusive = !existsSync(redPath);
  const red = compose(contained, smallOut);
  const refusal = readComposeRefusal(smallOut);
  const [finding] = refusal?.findings ?? [];
  const redBytes = readOutput(redPath);
  const refusedOnly = isDeepStrictEqual(entries(smallOut), [REFUSAL_FILE]);
  const matchingConsole = finding !== undefined && red.out.includes(`[compose] ${printedFailLine(finding)}\n`) &&
    red.out.includes('[compose] refused: 1 problem(s)');
  const sceneHash = createHash('sha256').update(readFileSync(contained)).digest('hex');
  const keyOrder = (row: object | undefined) => Object.keys(row ?? {}).join(',');
  say('SC1690_CONTAINED_CLIP_REFUSAL_BINDS_ONE_FINDING_AND_THE_SCENE_BYTES',
    red.status === 1 && refusal?.spec === 'rig-compose-refusal/1' && refusal.stage === 'compose' &&
      refusal.scene.path === contained && refusal.scene.sha256 === sceneHash && refusal.count === 1 &&
      refusal.findings.length === 1 && finding?.code === 'SCENE_CHARACTER_CLIP_UNUSED' &&
      finding.object.startsWith('scene.characters[0]') && finding.data === null && matchingConsole &&
      keyOrder(refusal) === 'spec,parts_version,scene,stage,count,findings' &&
      keyOrder(refusal.scene) === 'path,sha256' && keyOrder(finding) === 'code,object,detail,data',
    `exit ${red.status}; stage ${refusal?.stage}; count ${refusal?.count}; finding ${finding?.code}; console agrees ${matchingConsole}; SHA-256 ${sceneHash}`,
    'issue #1690: the report records the single canvas-clip decision in fixed order from the attempted scene');
  const replay = compose(contained, smallOut);
  const replayBytes = readOutput(redPath);
  const replayMatches = redBytes !== null && replayBytes !== null && redBytes.equals(replayBytes);
  say('SC1690_EXACT_REFUSAL_REPLAY_PRESERVES_BYTES',
    red.status === 1 && replay.status === 1 && replayMatches,
    `exit ${red.status}/${replay.status}; ${redBytes?.length ?? 0} bytes; equal ${replayMatches}`,
    'issue #1690: exact replay leaves identical refusal bytes');
  const restored = compose(small.source, smallOut);
  const restoredGreen = readOutput(greenPath);
  const greenMatches = initialGreen !== null && restoredGreen !== null && initialGreen.equals(restoredGreen);
  say('SC1690_REFUSAL_AND_GREEN_RECORDS_REPLACE_EACH_OTHER',
    initiallyExclusive && red.status === 1 && refusedOnly && restored.status === 0 && !existsSync(redPath) && greenMatches,
    `green to red to green exits 0/${red.status}/${restored.status}; refused output exclusive ${refusedOnly}; green bytes match ${greenMatches}`,
    'issue #1690: reusing one output directory clears the prior verdict in both directions');
  plant('edge-only', 'SCENE_CHARACTER_CLIP_EMPTY', 'SC146_CANVAS_CLIP_REFUSES_EDGE_ONLY_INTERSECTION', { offset: [-26, -12] });
  plant('false', 'SCENE_FIELD_TYPE', 'SC147_CANVAS_CLIP_REQUIRES_LITERAL_TRUE', { canvas_clip: false }, {}, 'scene.characters[0].canvas_clip');

  const bottomSource = join(exactDir, 'canvas-clip-bottom.json');
  const exactBody = readJsonFile(exact.source)!;
  const [exactCharacter, ...otherCharacters] = exactBody.characters as Array<Record<string, unknown>>;
  writeFileSync(bottomSource, sceneText({ ...exactBody, characters: [{ ...exactCharacter, offset: [-88, 0] }, ...otherCharacters] }));
  green(exactDir, bottomSource, 'SC149_EXACT_CANVAS_CLIP_COMPOSES_WITH_BOTTOM_OVERFLOW',
    [-88, 0, 1832, 1080], [0, 0, 1744, 981], true, 'green-bottom');
}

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

type RepeatPoint = readonly [number, number];

type RepeatSample = { phase: number; clock: number; carrier: RepeatPoint; tip: RepeatPoint };

function repeatTip(skeleton: SpineSkeleton, prefix: string): Pick<RepeatSample, 'carrier' | 'tip'> {
  const carrier = skeleton.findBone(prefix + 'body')?.appliedPose;
  const end = skeleton.findBone(prefix + 'hem1');
  if (carrier === undefined || end == null) throw new Error('repeat fixture needs a carrier and a chain end');
  const { worldX, worldY, a, c } = end.appliedPose;
  return { carrier: [carrier.worldX, carrier.worldY], tip: [worldX + a * end.data.length, worldY + c * end.data.length] };
}

function repeatWalk(data: SkeletonData, prefix: string, steps: number, dt: number, mode: Physics): RepeatSample[] {
  const skeleton = new SpineSkeleton(data);
  const state = new AnimationState(new AnimationStateData(data));
  const entry = state.setAnimation(0, 'idle', true);
  skeleton.setupPose();
  return Array.from({ length: steps + 1 }, (_, step) => {
    state.update(step === 0 ? 0 : dt);
    state.apply(skeleton);
    skeleton.update(step === 0 ? 0 : dt);
    skeleton.updateWorldTransform(step === 0 && mode === Physics.update ? Physics.reset : mode);
    return { phase: entry.getAnimationTime(), clock: skeleton.time, ...repeatTip(skeleton, prefix) };
  });
}

function repeatKeyedTip(data: SkeletonData, prefix: string, time: number): RepeatPoint {
  const idle = data.findAnimation('idle');
  if (idle == null) throw new Error('repeat fixture has no idle');
  const skeleton = new SpineSkeleton(data);
  skeleton.setupPose();
  idle.apply(skeleton, -1, time, false, null, 1, MixFrom.setup, false, false, false);
  skeleton.updateWorldTransform(Physics.none);
  return repeatTip(skeleton, prefix).tip;
}

/** Synthetic pose and raw Spine playback controls for compose's opt-in repeated idle (#1511). */
export function runSceneRepeatControls(
  dir: string, say: FixtureCaseReporter,
  { lastLines, readJsonAt, readJsonFile, refusals, runCli, suiteRigc }: Pick<
    SceneSuiteDependencies,
    'lastLines' | 'readJsonAt' | 'readJsonFile' | 'refusals' | 'runCli' | 'suiteRigc'
  >,
  capture?: (child: FixtureChildDiagnostic) => void,
): void {
  const why = 'issue #1511: each character opts in at its native period; a closed output needs correct internal seams as well';
  const period = 1, count = 3, duration = period * count;
  const constraint = 'hem_physics';
  const driver = 'hem0_ctl';
  const build = (id: string, defect?: 'open' | 'step', seconds = period) => writeSceneBuild(join(dir, id), 'plain', {
    rig: r => {
      r.constraints = [{ type: 'physics', name: constraint, bone: 'hem1', x: 1, rotate: 1, inertia: 0.75, strength: 30, damping: 0.8, mass: 1, mix: 1 }];
    },
    motion: raw => {
      const motion = raw as unknown as MotionSpec;
      motion.animations = {
        idle: { duration: seconds, loop: true, note: 'Repeat a moving chain under a stationary carrier', tracks: [
          { bone: driver, property: 'rotate', keys: [
            { t: 0, v: [0], curve: [0.0625, 5, 0.1875, 7] },
            { t: 0.25, v: [8] }, { t: 0.75, v: [-8], ...(defect === 'step' ? { ease: 'stepped' } : {}) },
            { t: seconds, v: [defect === 'open' ? 2 : 0] },
          ] },
          { physics: constraint, property: 'mix', keys: [
            { t: 0, v: [1] }, { t: 0.5, v: [0.875] }, { t: seconds, v: [1] },
          ] },
        ] },
        rest: { duration: 0.5, loop: false, tracks: [{ bone: 'eye', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [2] }] }] },
      };
    },
  });
  build('closed');
  build('open', 'open');
  build('step', 'step');
  build('long-idle', undefined, duration);
  const figure = (name: string, repeats?: unknown) => ({ id: 'figure', build: name, offset: [0, 0], idle_repeats: repeats });
  const sceneIdle = (seconds: number, end = 0) => ({ duration: seconds, loop: true, tracks: [
    { bone: 'figure:eye', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: seconds, v: [end] }] },
  ] });
  const body = (name: string, repeats?: unknown, seconds?: number, end = 0) => ({
    canvas: { width: 40, height: 40 }, characters: [figure(name, repeats)], order: ['figure'],
    animations: seconds === undefined ? undefined : { idle: sceneIdle(seconds, end) },
  });
  const compose = (label: string, spec: ReturnType<typeof body>) => {
    const file = join(dir, `${label}.json`), out = join(dir, label);
    writeFileSync(file, sceneText(spec));
    return { ...runCli(['compose', '--scene', file, '--out', out], capture), dir: out };
  };
  const snapshot = (out: string) => new Map(sceneOutputFiles(out).map(file => [file, readFileSync(join(out, file))]));
  const refusal = (run: ReturnType<typeof compose>, code: string, ...fields: string[]) => {
    const line = composeFail(run.out, code + ':');
    return { ok: run.status === 1 && line !== null && fields.every(field => line.includes(field)) && isDeepStrictEqual(sceneOutputFiles(run.dir), [REFUSAL_FILE]),
      line: line ?? lastLines(run.out, 3).join(' | ') };
  };
  const legacy = compose('legacy', body('closed'));
  const before = snapshot(legacy.dir);
  const repeated = compose('repeated', body('closed', count, duration));
  const check = readJsonFile(join(repeated.dir, 'check', 'check.json'));
  const report = readJsonFile(join(repeated.dir, SCENE_REPORT_FILE));
  const row = (report?.characters as Array<Record<string, unknown>> | undefined)?.[0];
  const motion = readJsonFile(join(repeated.dir, 'rig', 'motion.json')) as unknown as MotionSpec | null;
  const rest = motion?.animations['figure:rest'] as { duration?: number; loop?: boolean } | undefined;
  const driverKeys = motion?.animations.idle.tracks.find(track => track.bone === 'figure:' + driver)?.keys ?? [];
  const physicsKeys = motion?.animations.idle.tracks.find(track => track.physics === 'figure:' + constraint)?.keys ?? [];
  const green = repeated.status === 0 && check?.gate_spine_html_green === true && check.PASS === true;
  say('SC151_REPEAT_COMPOSES_ON_THE_SCENE_CLOCK_AND_KEEPS_SOURCE_PERIOD_AND_SIDE_CLIP',
    green && report?.idle_duration === duration && row?.idle_duration === period && row.idle_repeats === count &&
      rest?.duration === 0.5 && rest.loop === false &&
      driverKeys.map(key => key.t).join(',') === '0,0.25,0.75,1,1.25,1.75,2,2.25,2.75,3' &&
      physicsKeys.map(key => key.t).join(',') === '0,0.5,1,1.5,2,2.5,3',
    green
      ? `exit ${repeated.status}; scene ${report?.idle_duration}; row ${row?.idle_duration} x ${row?.idle_repeats}; side ${rest?.duration}; bone keys ${driverKeys.map(key => key.t)}; physics keys ${physicsKeys.map(key => key.t)}`
      : `exit ${repeated.status}; ${lastLines(repeated.out, 5).join(' | ')}`, why);

  const plants = [
    { name: 'SC152_REPEAT_COUNT_REFUSES_ONE_AND_A_NON_INTEGER', code: 'SCENE_REPEAT_COUNT',
      spec: body('closed', 2.5, duration), fields: ['scene.characters[0].idle_repeats — is 2.5.'],
      second: body('closed', 1, duration), secondFields: ['scene.characters[0].idle_repeats — is 1.'] },
    { name: 'SC153_REPEAT_REQUIRES_AN_AUTHORED_SCENE_IDLE', code: 'SCENE_REPEAT_IDLE_REQUIRED', spec: body('closed', count), fields: ['scene.animations.idle', 'figure'] },
    { name: 'SC154_REPEAT_DURATION_REFUSES_BOTH_FRACTIONAL_AND_WRONG_INTEGER_RATIOS', code: 'SCENE_REPEAT_DURATION', spec: body('closed', count, 2.5), second: body('closed', count, 2), fields: ['scene.animations.idle.duration', 'figure'] },
    { name: 'SC155_REPEAT_REFUSES_AN_OPEN_SOURCE_BEFORE_EMITTING', code: 'SCENE_REPEAT_SOURCE_LOOP_CLOSES', spec: body('open', count, duration), fields: ['motion.json', 'idle', driver], otherCode: 'SCENE_REPEAT_KEY_SEAM' },
    { name: 'SC156_REPEAT_REFUSES_A_TERMINALLY_CLOSED_SOURCE_WITH_STEPPED_LEFT_LIMIT', code: 'SCENE_REPEAT_KEY_SEAM', spec: body('step', count, duration), fields: ['motion.json', 'idle', driver], otherCode: 'SCENE_REPEAT_SOURCE_LOOP_CLOSES' },
  ];
  for (const [i, plant] of plants.entries()) {
    const run = compose(`red-${i}`, plant.spec);
    const bad = refusal(run, plant.code, ...plant.fields);
    const other = plant.second === undefined ? [] : [refusal(compose(`red-${i}-integer`, plant.second), plant.code, ...(plant.secondFields ?? plant.fields))];
    const wrongCode = plant.otherCode === undefined ? null : composeFail(run.out, plant.otherCode + ':');
    const probes = [bad, ...other];
    const lines = probes.map(probe => probe.line);
    if (wrongCode !== null) lines.push(wrongCode);
    say(plant.name, green && wrongCode === null && probes.every(probe => probe.ok), lines.join(' | '), why);
  }
  const final = refusal(compose('open-final', body('closed', count, duration, 2)), 'SCENE_ANIMATION_LOOP_CLOSES', 'scene.animations.idle', 'figure:eye');
  say('SC157_REPEAT_STILL_REFUSES_A_FINAL_SCENE_CLOSURE_DEFECT', green && final.ok, final.line, why);

  // Run again at the same paths, with exactly the same declaration bytes and a fresh output tree.
  rmSync(legacy.dir, { recursive: true, force: true });
  const again = compose('legacy', body('closed'));
  const parity = compareSceneBytes(before, snapshot(again.dir));
  const absentReport = readJsonFile(join(again.dir, SCENE_REPORT_FILE));
  const absentRow = (absentReport?.characters as Array<Record<string, unknown>> | undefined)?.[0];
  const legacyDuration = refusal(compose('legacy-duration', body('closed', undefined, duration)),
    'SCENE_DURATION_AGREES', 'scene.animations.idle.duration', 'is 3; composed idle declares 1');
  const legacyCharactersFile = join(dir, 'legacy-characters.json');
  writeFileSync(legacyCharactersFile, sceneText({
    canvas: { width: 80, height: 40 },
    characters: [figure('closed'), { id: 'longer', build: 'long-idle', offset: [40, 0] }], order: ['figure', 'longer'],
  }));
  const legacyCharacters = refusals(() => composeFromFiles(legacyCharactersFile))?.problems.find(p => p.code === 'SCENE_DURATION_AGREES');
  say('SC158_NO_REPEAT_PRESERVES_DETERMINISTIC_OUTPUT_BYTES_AND_LEGACY_DURATION_REFUSAL',
    legacy.status === 0 && again.status === 0 && before.size > 0 && parity.stableEqual &&
      absentReport?.idle_duration === period && !Object.hasOwn(absentReport, 'repeats') &&
      absentRow !== undefined && !('idle_repeats' in absentRow) && legacyDuration.ok &&
      legacyCharacters?.object === 'scene.characters' && legacyCharacters.detail.includes('"figure" 1 s, "longer" 3 s'),
    `legacy exits ${legacy.status}/${again.status}; ${before.size} files; differences ${JSON.stringify(parity.differences)}; ${legacyDuration.line} | ${legacyCharacters?.detail}`, why);

  // Gate the unmodified native rig and motion independently through Core. Nothing from the repeated
  // motion, its timeline expansion, or its wrap schedule feeds the reference animation.
  const native = join(dir, 'native');
  const bin = suiteRigc();
  const argv = ['build', '--rig', join(dir, 'closed', 'rig', 'rig.json'), '--motion', join(dir, 'closed', 'rig', 'motion.json'),
    '--out', native, '--profile', GATE_PROFILE, '--pack', '--page-edges', 'free', '--pack-shape', 'polygon'];
  const gate = spawnSync(bin, argv, { encoding: 'utf8' });
  capture?.({ argv: [bin, ...argv], status: gate.status ?? 1, stdout: gate.stdout ?? '', stderr: gate.stderr ?? '' });
  if (!green || gate.status !== 0) {
    const detail = `repeat exit ${repeated.status}; native gate exit ${gate.status}: ${lastLines((gate.stdout ?? '') + (gate.stderr ?? ''), 4).join(' | ')}`;
    say('SC159_NATIVE_AND_EXPANDED_PHYSICS_TIP_VECTORS_MATCH_AND_DETECT_A_REAL_RESET', false, detail, why);
    say('SC160_KEYED_SEAM_PROBE_DETECTS_AN_INTERNAL_DEFECT_WITH_CLOSED_ENDPOINTS', false, detail, why);
    return;
  }

  type RawIdle = { bones?: Record<string, { rotate?: Array<{ time?: number; value?: number }> }>;
    physics?: Record<string, { reset?: Array<{ time: number }> }> };
  const read = (path: string) => ({
    atlas: readFileSync(join(path, 'skeleton.atlas'), 'utf8'),
    json: readJsonAt(join(path, 'skeleton.json')) as { animations: { idle: RawIdle } },
  });
  const load = ({ atlas, json }: ReturnType<typeof read>) => new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlas))).readSkeletonData(json);
  const source = load(read(native));
  const expandedRaw = read(join(repeated.dir, 'check', 'build'));
  const expanded = load(expandedRaw);
  const plantedReset = structuredClone(expandedRaw);
  const prefix = 'figure:';
  const plantedPhysics = plantedReset.json.animations.idle.physics ??= {};
  (plantedPhysics[prefix + constraint] ??= {}).reset = [{ time: period }];
  const plantedKey = structuredClone(expandedRaw);
  const boundaryKey = plantedKey.json.animations.idle.bones?.[prefix + driver]?.rotate?.find(key => key.time === period);
  if (boundaryKey !== undefined) boundaryKey.value = 4;

  // Dyadic steps land on the exact wrap. Both timelines run from t=0 on the same advancing physics clock.
  const perPeriod = 32, dt = period / perPeriod;
  const beforeAtAfter = [-1, 0, 1];
  const seams = [1, 2, 3].map(k => k * perPeriod);
  const walk = (data: SkeletonData, namePrefix: string, mode: Physics) => repeatWalk(data, namePrefix, seams[2] + 1, dt, mode);
  const nativeOn = walk(source, '', Physics.update), composedOn = walk(expanded, prefix, Physics.update);
  const nativeOff = walk(source, '', Physics.none), composedOff = walk(expanded, prefix, Physics.none);
  const resetOn = walk(load(plantedReset), prefix, Physics.update), keyOff = walk(load(plantedKey), prefix, Physics.none);
  const delta = (a: RepeatPoint, b: RepeatPoint): RepeatPoint => [b[0] - a[0], b[1] - a[1]];
  const distance = (a: RepeatPoint, b: RepeatPoint) => Math.hypot(...delta(a, b));
  const vectors = (samples: RepeatSample[], i: number) => [delta(samples[i - 1].tip, samples[i].tip), delta(samples[i].tip, samples[i + 1].tip)];
  const error = (a: RepeatPoint[], b: RepeatPoint[]) => Math.max(...a.map((v, j) => distance(v, b[j])));
  // Allow 64 binary32 steps at 32 px for carrying absolute Bezier handles through world evaluation.
  const tolerance = 2 ** -12;
  const clocksMatch = nativeOn.every((sample, i) =>
    sample.clock === i * dt && composedOn[i].clock === sample.clock &&
    sample.phase === (i % perPeriod) * dt && composedOn[i].phase === (i % seams[2]) * dt &&
    distance(sample.carrier, nativeOn[0].carrier) === 0 && distance(composedOn[i].carrier, sample.carrier) === 0);
  const readings = seams.map(i => {
    const expected = vectors(nativeOn, i), actual = vectors(composedOn, i), reset = vectors(resetOn, i);
    return { time: i * dt, native: expected, composed: actual, error: error(expected, actual),
      live: error(expected, vectors(nativeOff, i)), reset, resetError: error(expected, reset) };
  });
  const historyError = Math.max(...nativeOn.map((sample, i) => distance(sample.tip, composedOn[i].tip)));
  say('SC159_NATIVE_AND_EXPANDED_PHYSICS_TIP_VECTORS_MATCH_AND_DETECT_A_REAL_RESET',
    clocksMatch && source.findAnimation('idle')?.duration === period && expanded.findAnimation('idle')?.duration === duration &&
      historyError <= tolerance && readings.every(r => r.error <= tolerance && r.live > tolerance) &&
      readings[0].resetError > tolerance && resetOn.slice(0, seams[0]).every((sample, i) => distance(sample.tip, composedOn[i].tip) === 0),
    `clock/carrier matched ${clocksMatch}; history error ${historyError} px; tolerance ${tolerance} px; ${JSON.stringify(readings)}`, why);

  const phaseErrors = (samples: RepeatSample[]) => seams.map(i => Math.max(...beforeAtAfter.map(offset => {
    const want = nativeOff[i + offset], got = samples[i + offset];
    return distance(want.tip, got.tip);
  })));
  const closed = (data: SkeletonData, p: string, end: number) => distance(repeatKeyedTip(data, p, 0), repeatKeyedTip(data, p, end));
  const keyed = phaseErrors(composedOff), wrongKey = phaseErrors(keyOff);
  const endpoints = [closed(source, '', period), closed(expanded, prefix, duration), closed(load(plantedKey), prefix, duration)];
  say('SC160_KEYED_SEAM_PROBE_DETECTS_AN_INTERNAL_DEFECT_WITH_CLOSED_ENDPOINTS',
    endpoints.every(value => value === 0) && keyed.every(value => value <= tolerance) &&
      wrongKey[0] > tolerance && wrongKey.slice(1).every(value => value <= tolerance),
    `nonwrapping closure errors ${endpoints} px; seam errors ${keyed} px; planted ${wrongKey} px`, why);
}

function runSceneWindControls(
  dir: string, say: FixtureCaseReporter,
  { lastLines, readJsonAt, readJsonFile, refusals, runCli }: Pick<
    SceneSuiteDependencies,
    'lastLines' | 'readJsonAt' | 'readJsonFile' | 'refusals' | 'runCli'
  >,
): void {
  const why = 'issue #1615: fold declared whole periods on a single idle clock';
  const { idlePeriod, windPeriod, duration, idleRepeats, windRepeats, constraint } = SCENE_WIND;
  const { source, reference } = writeSceneWindFixture(dir);
  const tiledOptions = { duration, sceneRepeats: idleRepeats, idleRepeats, withIdle: { wind: windRepeats } };
  const tiledBody = () => sceneWindBody(tiledOptions);
  const compose = (file: string, label: string) => {
    const out = join(dir, label);
    return { ...runCli(['compose', '--scene', file, '--out', out]), dir: out };
  };
  const plant = (label: string, body: Record<string, unknown>) => {
    const file = join(dir, `${label}.json`);
    writeFileSync(file, sceneText(body));
    return compose(file, label);
  };
  const green = (run: ReturnType<typeof compose>): boolean => {
    const check = readJsonFile(join(run.dir, 'check', 'check.json'));
    return run.status === 0 && check?.PASS === true && check.gate_spine_html_green === true;
  };
  const describe = (run: ReturnType<typeof compose>) => `exit ${run.status}; ${lastLines(run.out, 5).join(' | ')}`;
  const refusal = (run: ReturnType<typeof compose>, ...parts: Array<string | RegExp>) => {
    const lines = run.out.split('\n').filter(line => line.startsWith('[compose]   FAIL  '));
    const line = lines.find(line => parts.every(part => typeof part === 'string' ? line.includes(part) : part.test(line)));
    const files = sceneOutputFiles(run.dir);
    return { ok: run.status === 1 && line !== undefined && isDeepStrictEqual(files, [REFUSAL_FILE]),
      report: readComposeRefusal(run.dir),
      detail: `exit ${run.status}, ${files.length} files; ${line ?? (lines.join(' | ') || lastLines(run.out, 5).join(' | '))}` };
  };
  const readMotion = (run: ReturnType<typeof compose>) => readJsonFile(join(run.dir, 'rig', 'motion.json')) as unknown as MotionSpec | null;
  const readCamera = (run: ReturnType<typeof compose>) => {
    const report = readJsonFile(join(run.dir, SCENE_REPORT_FILE)) as unknown as ComposedScene['report'] | null;
    return report?.spec === 'spine-parts-scene-report/2' ? report.camera : undefined;
  };

  const folded = compose(source, 'folded'), period = compose(reference, 'period');
  const foldedGreen = green(folded), periodGreen = green(period);
  const tiled = tiledBody();
  const declaredRepeats = { extra: 2, idle: idleRepeats };
  const noCamera = plant('tiled-report', {
    ...tiled, camera: undefined, repeats: declaredRepeats,
    animations: { ...tiled.animations, extra: { ...tiled.animations.idle, duration: 2 * idlePeriod } },
  });
  const report = readJsonFile(join(noCamera.dir, SCENE_REPORT_FILE)) as unknown as ComposedScene['report'] | null;
  const cameraReport = readJsonFile(join(folded.dir, SCENE_REPORT_FILE)) as unknown as ComposedScene['report'] | null;
  say('SC1618_REPORT_ECHOES_DECLARED_REPEATS_IN_ORDER_AS_LAST_KEY',
    green(noCamera) && foldedGreen &&
      report?.spec === 'spine-parts-scene-report/1' && Object.keys(report).at(-1) === 'repeats' &&
      isDeepStrictEqual(report.repeats, declaredRepeats) && Object.keys(report.repeats as object).join(',') === 'extra,idle' &&
      cameraReport?.spec === 'spine-parts-scene-report/2' && Object.keys(cameraReport).at(-1) === 'repeats' &&
      isDeepStrictEqual(cameraReport.repeats, { idle: idleRepeats }),
    `base exit ${noCamera.status}, last key ${Object.keys(report ?? {}).at(-1)}, repeats ${JSON.stringify(report?.repeats)}; ` +
      `camera exit ${folded.status}, last key ${Object.keys(cameraReport ?? {}).at(-1)}, repeats ${JSON.stringify(cameraReport?.repeats)}`,
    'issue #1618: report the authored repeat map with its order on both report versions');
  const repeatedCoverage = ([[noCamera.dir, report], [folded.dir, cameraReport]] as const).map(([root, candidate]) => {
    const model = join(root, 'check', 'build', RIGC_MODEL_DOCUMENT);
    const driven = candidate?.scene_driven;
    return driven === undefined || !existsSync(model) ? null
      : sceneAddressCoverage(readFileSync(model, 'utf8'), driven, (take, address) =>
        (take === 'extra' || take === 'idle') && (address[1] === 'backdrop' || address[0] === 'deform'));
  });
  const plainTake = { view: false, timelines: [] };
  const moved = { view: false, timelines: ['bone backdrop.translatex', 'deform default/figure:cloth/figure:cloth'] };
  const imported = { 'figure:nod': plainTake, 'figure:wind': plainTake };
  say('SC1621_REPORT_KEEPS_SCENE_TRACKS_ON_REPEATED_TAKES',
    green(noCamera) && foldedGreen && repeatedCoverage.every(sceneAddressCoverageGreen) &&
      isDeepStrictEqual(report?.scene_driven, { extra: moved, ...imported, idle: moved }) &&
      isDeepStrictEqual(cameraReport?.scene_driven, { ...imported, idle: { ...moved, view: true } }) &&
      Object.keys(report ?? {}).slice(-3).join(',') === 'idle_duration,scene_driven,repeats' &&
      Object.keys(cameraReport ?? {}).slice(-4).join(',') === 'idle_duration,scene_driven,camera,repeats' &&
      isDeepStrictEqual(cameraReport?.repeats, { idle: idleRepeats }),
    `fixed exit ${noCamera.status}; camera exit ${folded.status}; ` +
      `scene_driven ${JSON.stringify([report?.scene_driven, cameraReport?.scene_driven])}; coverage ${JSON.stringify(repeatedCoverage)}`, 'issue #1621');
  const foldedMotion = readMotion(folded), periodMotion = readMotion(period);
  const idle = foldedMotion?.animations.idle;
  const side = foldedMotion?.animations['figure:wind'];
  const physics = idle?.tracks.filter(track => track.physics !== undefined);
  const target = `figure:${constraint}`;
  const wind = { physics: target, property: 'wind', keys: [
    { t: 0, v: [0], curve: [0.125, 0, 0.625, 2] }, { t: 0.75, v: [2] }, { t: 1.5, v: [0] },
  ] };
  const mix = { physics: target, property: 'mix', keys: [{ t: 0, v: [1] }, { t: 0.75, v: [0.875] }, { t: 1.5, v: [1] }] };
  const sideMatches = isDeepStrictEqual(side, { duration: windPeriod, loop: true, tracks: [wind, mix] });
  const windKeys = [...wind.keys.slice(0, 2), { t: 1.5, v: [0], curve: [1.625, 0, 2.125, 2] }, { t: 2.25, v: [2] }, { t: 3, v: [0] }];
  const mixKeys = [...mix.keys, { t: 2.25, v: [0.875] }, { t: 3, v: [1] }];
  say('SC1615_FOLDED_IDLE_HAS_EXACT_PREFIXED_KEYS_AND_THE_SIDE_CLIP_SURVIVES',
    foldedGreen && idle?.duration === duration && isDeepStrictEqual(physics, [{ ...wind, keys: windKeys }, { ...mix, keys: mixKeys }]) && sideMatches,
    `${describe(folded)}; idle ${idle?.duration}; folded ${JSON.stringify(physics)}; unchanged side clip ${sideMatches}`, why);
  say('SC1615_FALSE_LEAVES_IDLE_WITHOUT_PHYSICS_AND_STILL_SHIPS_WIND',
    periodGreen && sideMatches && isDeepStrictEqual(periodMotion?.animations['figure:wind'], side) &&
      periodMotion?.animations.idle.duration === idlePeriod && periodMotion.animations.idle.tracks.every(track => track.physics === undefined),
    `${describe(period)}; idle ${periodMotion?.animations.idle.duration}; side clip ${JSON.stringify(periodMotion?.animations['figure:wind'])}`, why);

  const backdrop = idle?.tracks.find(track => track.bone === 'backdrop');
  const deform = (idle as (typeof idle & { deform?: unknown }) | undefined)?.deform;
  const backdropKeys = [0, 1, 2].flatMap(t => [
    { t, v: [0], ease: 'stepped' }, { t: t + 0.25, v: [4], ease: 'stepped' }, { t: t + 0.5, v: [0] },
  ]).concat({ t: 3, v: [0] });
  const deformKeys = [{ t: 0 }, { t: 0.5, vertices: [0.5, 0] }, { t: 1 }, { t: 1.5, vertices: [0.5, 0] },
    { t: 2 }, { t: 2.5, vertices: [0.5, 0] }, { t: 3 }];
  say('SC1615_SCENE_REPEAT_TILES_TRACKS_AND_DEFORMS_ON_THE_SAME_CLOCK',
    foldedGreen && isDeepStrictEqual(backdrop?.keys, backdropKeys) &&
      isDeepStrictEqual(deform, [{ slot: 'figure:cloth', attachment: 'figure:cloth', keys: deformKeys }]),
    `backdrop ${JSON.stringify(backdrop?.keys)}; deform ${JSON.stringify(deform)}`, why);

  const one = readCamera(period), many = readCamera(folded);
  const oneTrack = one?.tracks.idle, manyTrack = many?.tracks.idle;
  const oneRows = oneTrack?.frames ?? [], manyRows = manyTrack?.frames ?? [];
  const ticks = idlePeriod * IDLE_FPS;
  const cameraColumns = ({ pan, zoom, view, backdrop_quad }: (typeof manyRows)[number]) => ({ pan, zoom, view, backdrop_quad });
  const phaseRows = manyRows.map((row, i) => ({ row, phase: oneRows[i === ticks * idleRepeats ? ticks : i % ticks] }));
  const sameCamera = oneRows.length === ticks + 1 && manyRows.length === ticks * idleRepeats + 1 &&
    phaseRows.every(({ row, phase }) => phase !== undefined && isDeepStrictEqual(cameraColumns(row), cameraColumns(phase)));
  const clockMatches = (rows: typeof manyRows, end: number) => rows.every((row, i) => row.frame === i && row.authored_time === i / IDLE_FPS &&
    (i === 0 ? row.compiled_time === 0 : row.compiled_time > rows[i - 1].compiled_time)) && rows.at(-1)?.compiled_time === end;
  const { width, height } = tiledBody().canvas;
  const figureRows = phaseRows.flatMap(({ row, phase }) => row.figures.map(figure => ({ figure, phase: phase?.figures.find(f => f.id === figure.id) })));
  const differentFigures = figureRows.filter(({ figure, phase }) => phase !== undefined && !isDeepStrictEqual(figure, phase)).length;
  const outsideView = figureRows.filter(({ figure: { bounds } }) =>
    bounds !== null && (bounds[0] < 0 || bounds[1] < 0 || bounds[2] > width || bounds[3] > height)).length;
  const clippedFigures = figureRows.filter(({ figure }) => figure.canvas_clipped).length;
  const hasFigures = figureRows.length === manyRows.length && figureRows.every(({ figure, phase }) => figure.bounds !== null && phase?.bounds != null);
  const movingCamera = oneRows[0] !== undefined && oneRows.some(row => !isDeepStrictEqual(cameraColumns(row), cameraColumns(oneRows[0])));
  const sameGuard = one?.coverage.status === 'PASS' && isDeepStrictEqual(one.coverage, many?.coverage);
  say('SC1615_CAMERA_COVERAGE_REPEATS_BY_PHASE_WITH_LIVE_FIGURE_ROWS',
    foldedGreen && periodGreen && one?.fps === IDLE_FPS && many?.fps === IDLE_FPS && sameCamera && movingCamera && sameGuard &&
      clockMatches(oneRows, idlePeriod) && clockMatches(manyRows, duration) && oneTrack?.duration === idlePeriod && manyTrack?.duration === duration &&
      hasFigures && differentFigures > 0 && outsideView === 0 && clippedFigures === outsideView,
    `period rows ${oneRows.length}; tiled rows ${manyRows.length}; exact camera columns ${sameCamera}; guard equal ${sameGuard}; ` +
      `figure rows differing from period phase ${differentFigures}/${figureRows.length}; outside view ${outsideView}; report clipped ${clippedFigures}; ` +
      `closing frame/time ${manyRows.at(-1)?.frame}/${manyRows.at(-1)?.authored_time}`, why);

  const missing = plant('missing', sceneWindBody({ duration, sceneRepeats: idleRepeats, idleRepeats }));
  const undeclared = refusal(missing, 'SCENE_PHYSICS_CLIP_DECLARED:', 'figure', 'wind', /\b1 (?:physics )?constraint\b/, 'with_idle', 'false', /repeat|count|integer/i);
  say('SC1615_MISSING_DECLARATION_NAMES_THE_CLIP_DISTINCT_CONSTRAINT_COUNT_AND_BOTH_ANSWERS',
    foldedGreen && periodGreen && undeclared.ok, undeclared.detail, why);

  const exportWhy = 'issue #1618: compose and the installed export classify the same retained motion';
  const classified = physicsOnlyClips(readJsonAt(join(dir, 'figure', 'rig', 'motion.json')));
  say('SC1618_EXPORT_READS_THE_SAME_RETAINED_MOTION_AS_THE_REFUSAL',
    undeclared.ok && isDeepStrictEqual(classified, [{ name: 'wind', duration: windPeriod, constraints: [constraint] }]),
    `${JSON.stringify(classified)}; ${undeclared.detail}`, exportWhy);

  const toggledBuild = 'source-mixed';
  writeSceneWindBuild(join(dir, toggledBuild));
  const toggledPath = join(dir, toggledBuild, 'rig', 'motion.json');
  const toggled = readJsonAt(toggledPath) as unknown as { animations: Record<string, MotionSpec['animations']['idle']> };
  toggled.animations.wind.tracks.push(...toggled.animations.nod.tracks);
  writeFileSync(toggledPath, JSON.stringify(toggled));
  const empty = physicsOnlyClips(readJsonAt(toggledPath));
  const noDeclaration = plant('mixed-without-declaration', sceneWindBody({ build: toggledBuild }));
  const rejectsDeclaration = refusal(plant('mixed-with-declaration', sceneWindBody({ build: toggledBuild, withIdle: { wind: false } })),
    'SCENE_PHYSICS_CLIP_ONLY:', 'wind', 'other timelines');
  say('SC1618_MIXED_TRACK_MOVES_EXPORT_AND_BOTH_COMPOSE_CHECKS',
    undeclared.ok && empty.length === 0 && green(noDeclaration) && rejectsDeclaration.ok,
    `${JSON.stringify(empty)}; ${describe(noDeclaration)}; ${rejectsDeclaration.detail}`, exportWhy);

  const wrongMotion = refusals(() => physicsOnlyClips({ spec: SCENE_SPEC, animations: {} }));
  say('SC1618_EXPORT_REFUSES_A_NON_MOTION_BY_NAME',
    wrongMotion?.problems[0]?.code === 'PHYSICS_CLIPS_MOTION' &&
      wrongMotion.message.includes(SCENE_SPEC) && wrongMotion.message.includes('rigc-motion/1'),
    wrongMotion?.message ?? 'accepted', exportWhy);

  const scaled = plant('scaled', sceneWindBody({ ...tiledOptions, scale: 0.5 }));
  const scaledDeclaration = refusal(scaled, 'SCENE_SCALE_EXACT:', 'scene.characters[0].with_idle',
    'character "figure" has scale 0.5. with_idle applies at scale 1 only');
  const scaledWind = refusal(scaled, 'SCENE_SCALE_EXACT:', 'character "figure" at scale 0.5', 'animations.wind.tracks[0]',
    `physics "${constraint}" wind`, 'keys wind with a nonzero value');
  say('SC1615_SCALED_WIND_REFUSES_AND_NAMES_THE_SCALE_ONE_REQUIREMENT',
    foldedGreen && scaledDeclaration.ok && scaledWind.ok, `${scaledDeclaration.detail} | ${scaledWind.detail}`, why);
  const scaleFinding = scaledDeclaration.report?.findings.find(f => f.code === 'SCENE_SCALE_EXACT' && f.object === 'scene.characters[0].with_idle');
  say('SC1690_SCALED_WITH_IDLE_REFUSAL_NAMES_THE_DECLARATION',
    scaledDeclaration.report?.stage === 'compose' && scaleFinding?.data === null,
    `${scaleFinding?.code} at ${scaleFinding?.object}; data ${JSON.stringify(scaleFinding?.data)}`,
    'issue #1690: a reader identifies scale eligibility using the finding code and object');

  const badClips = [
    refusal(plant('bone-clip', sceneWindBody({ ...tiledOptions, withIdle: { wind: windRepeats, nod: windRepeats } })),
      'SCENE_PHYSICS_CLIP_ONLY:', 'figure', 'with_idle', 'nod', 'other timelines'),
    refusal(plant('bone-clip-false', sceneWindBody({ ...tiledOptions, withIdle: { wind: windRepeats, nod: false } })),
      'SCENE_PHYSICS_CLIP_ONLY:', 'figure', 'with_idle', 'nod', 'other timelines'),
    refusal(plant('no-clip', sceneWindBody({ ...tiledOptions, withIdle: { wind: windRepeats, absent: false } })),
      'SCENE_PHYSICS_CLIP_ONLY:', 'figure', 'with_idle', 'absent', 'has no clip'),
  ];
  say('SC1615_DECLARATIONS_REFUSE_NONPHYSICS_AND_UNKNOWN_CLIPS_BY_NAME',
    foldedGreen && badClips.every(result => result.ok), badClips.map(result => result.detail).join(' | '), why);

  const windSeams = (['open', 'stepped'] as const).map(seam => {
    const build = `source-${seam}`;
    writeSceneWindBuild(join(dir, build), { seam });
    return refusal(plant(seam, sceneWindBody({ ...tiledOptions, build })), 'SCENE_REPEAT_KEY_SEAM:', 'wind', constraint,
      seam === 'open' ? 'differs from the start' : 'left limit');
  });
  const openCamera = tiledBody();
  openCamera.camera.tracks.idle.at(-1)!.pan[0] = 2 ** -20;
  const cameraSeam = refusal(plant('open-camera', openCamera), 'SCENE_CAMERA_LOOP_CLOSES:', 'scene.camera.tracks', 'idle', /\b1 s\b/);
  const openDeform = tiledBody();
  openDeform.animations.idle.deform[0].keys.at(-1)!.vertices = [2 ** -20, 0];
  const deformSeam = refusal(plant('open-deform', openDeform), 'SCENE_REPEAT_KEY_SEAM:', 'scene.animations', 'deform', 'figure:cloth');
  say('SC1615_EXACT_WIND_CAMERA_AND_DEFORM_SEAMS_HAVE_NAMED_REFUSALS',
    foldedGreen && [...windSeams, cameraSeam, deformSeam].every(result => result.ok),
    [...windSeams, cameraSeam, deformSeam].map(result => result.detail).join(' | '), why);

  writeSceneWindBuild(join(dir, 'source-bezier'), { seam: 'bezier' });
  writeSceneWindBuild(join(dir, 'source-bezier-overshoot'), { seam: 'bezier-overshoot' });
  const terminalBezier = plant('terminal-bezier', sceneWindBody({ ...tiledOptions, build: 'source-bezier' }));
  const terminalKeys = readMotion(terminalBezier)?.animations.idle.tracks.find(track => track.physics === target && track.property === 'wind')?.keys;
  const overshoot = refusal(plant('overshooting-bezier', sceneWindBody({ ...tiledOptions, build: 'source-bezier-overshoot' })),
    'SCENE_REPEAT_KEY_SEAM:', 'with_idle', target, 'wind', 'Bezier channel 0');
  const sample = /stored time sample ([\d.]+) s at or past the closing key 1\.5 s/.exec(overshoot.detail)?.[1];
  say('SC1615_COMPILED_WIND_BEZIER_MUST_APPROACH_THE_CLOSING_KEY_FROM_BELOW',
    green(terminalBezier) && isDeepStrictEqual(terminalKeys?.[1]?.curve, [1, 2, 1.25, 0]) &&
      isDeepStrictEqual(terminalKeys?.[3]?.curve, [2.5, 2, 2.75, 0]) && overshoot.ok && Number(sample) > windPeriod,
    `${describe(terminalBezier)}; closing curves ${JSON.stringify([terminalKeys?.[1]?.curve, terminalKeys?.[3]?.curve])}; ${overshoot.detail}`, why);

  const atSeconds = (seconds: number) => new RegExp(`(?:^|[^\\d.])${String(seconds).replace('.', '\\.')}\\s*s(?:econds?)?\\b`);
  const offByOneUlp = idlePeriod + 2 ** -52;
  const offClock = tiledBody(), offCameraClock = tiledBody();
  offClock.animations.idle.tracks[0].keys.at(-1)!.t = offByOneUlp;
  offCameraClock.camera.tracks.idle.at(-1)!.t = offByOneUlp;
  const exactPeriod = [
    refusal(plant('off-period', offClock), 'SCENE_REPEAT_DURATION:', 'scene.repeats', 'scene.animations.idle', atSeconds(idlePeriod), atSeconds(offByOneUlp)),
    refusal(plant('off-camera-period', offCameraClock), 'SCENE_CAMERA_TRACK:', 'scene.repeats', 'scene.camera.tracks', atSeconds(idlePeriod), atSeconds(offByOneUlp)),
  ];
  say('SC1615_AUTHORED_TIMELINES_AND_CAMERA_REQUIRE_EXACT_TERMINAL_TIME',
    foldedGreen && exactPeriod.every(result => result.ok), exactPeriod.map(result => result.detail).join(' | '), why);

  // Each plant leaves the third repeat declaration out of the length decision.
  const sceneIdleMismatch = refusal(plant('scene-v-idle', sceneWindBody({ ...tiledOptions, idleRepeats: 4, withIdle: { wind: false } })),
    'SCENE_REPEAT_DURATION:', 'scene.repeats', 'idle_repeats', atSeconds(3), atSeconds(4));
  writeSceneWindBuild(join(dir, 'source-long'), { idleDuration: duration });
  const sceneWindMismatch = refusal(plant('scene-v-wind', sceneWindBody({ ...tiledOptions, build: 'source-long', idleRepeats: undefined, withIdle: { wind: 3 } })),
    'SCENE_WITH_IDLE_DURATION:', 'scene.repeats', 'with_idle', 'wind', atSeconds(3), atSeconds(4.5),
    'Omit idle_repeats and write with_idle.wind: 2 (3 s). Cannot name a scene.repeats count');
  const idleWindMismatch = refusal(plant('idle-v-wind', sceneWindBody({ ...tiledOptions, sceneRepeats: undefined, authoredPeriod: duration, withIdle: { wind: 3 } })),
    'SCENE_WITH_IDLE_DURATION:', 'idle_repeats', 'with_idle', 'wind', atSeconds(3), atSeconds(4.5),
    'Write idle_repeats: 3 and with_idle.wind: 2 (3 s). Cannot name a scene.repeats count because the scene\'s own period is not declared.');
  say('SC1615_EACH_REPEAT_PAIR_NAMES_THE_FIELDS_AND_CONFLICTING_LENGTHS',
    foldedGreen && [sceneIdleMismatch, sceneWindMismatch, idleWindMismatch].every(result => result.ok),
    [sceneIdleMismatch, sceneWindMismatch, idleWindMismatch].map(result => result.detail).join(' | '), why);

  // Use the same fixture wind period with two source idle clocks. Nine copies
  // of 5/6 s and five copies of 1.5 s meet at 7.5 s on the acceptance clock.
  const advice = (build: string, seconds: number, ...details: Array<string | RegExp>) => {
    writeSceneWindBuild(join(dir, build), { idleDuration: seconds });
    const body = sceneWindBody({ build, withIdle: { wind: 1 } });
    return refusal(plant(`${build}-refusal`, { ...body, animations: undefined, camera: undefined }),
      'SCENE_WITH_IDLE_DURATION:', 'with_idle', atSeconds(seconds), atSeconds(windPeriod), ...details);
  };
  const smallPair = advice('smallest-pair', 5 / 6, 'Write idle_repeats: 9 and with_idle.wind: 5 (7.5 s).', atSeconds(7.5));
  const beyondBound = advice('no-bounded-pair', 1 + 2 ** -20, /no (?:exact )?pair within 10,?000 copies of each/i,
    'motion.animations_from', 'motion.duration');
  say('SC1615_LENGTH_REFUSAL_SUGGESTS_THE_SMALLEST_EXACT_PAIR_OR_SOURCE_RETIMING',
    foldedGreen && smallPair.ok && beyondBound.ok, `${smallPair.detail} | ${beyondBound.detail}`, why);
  const timing = (report: ReturnType<typeof readComposeRefusal>) =>
    report?.findings.find(f => f.code === 'SCENE_WITH_IDLE_DURATION' && f.object === 'scene.characters[0].with_idle["wind"]');
  const found = timing(smallPair.report), limited = timing(beyondBound.report);
  say('SC1690_REFUSAL_RECORDS_THE_FOUND_PERIOD_PAIR',
    smallPair.report?.stage === 'compose' && isDeepStrictEqual(found?.data,
      { idle_period: 5 / 6, clip_period: windPeriod, search: { limit: 10000, result: { found: { idle_repeats: 9, with_idle: 5 } } } }),
    JSON.stringify(found?.data) ?? 'missing structured advice', 'issue #1690: the repeat pair is machine-readable');
  say('SC1690_REFUSAL_RECORDS_THE_SEARCH_LIMIT',
    beyondBound.report?.stage === 'compose' && isDeepStrictEqual(limited?.data,
      { idle_period: 1 + 2 ** -20, clip_period: windPeriod, search: { limit: 10000, result: { none: 'limit' } } }),
    JSON.stringify(limited?.data) ?? 'missing structured advice', 'issue #1690: a bounded miss is distinct from a found pair');

  const untiledAdvice = refusal(plant('untiled-idle-advice', sceneWindBody({ withIdle: { wind: 1 } })),
    'SCENE_WITH_IDLE_DURATION:', 'Write idle_repeats: 3, with_idle.wind: 2, scene.repeats.idle: 3, and scene.animations.idle.duration: 3 ' +
    '(composed camera terminal key 3 s, authored terminal key stays at 1 s).');
  say('SC1618_UNTILED_MATCHING_SCENE_NAMES_EVERY_REPEAT_FIELD_AND_CAMERA_KEY',
    periodGreen && untiledAdvice.ok, untiledAdvice.detail, exportWhy);

  const singlePeriod = plant('single-period-advice', sceneWindBody({
    build: 'source-long', duration, authoredPeriod: duration, withIdle: { wind: 1 },
  }));
  const singlePeriodAdvice = refusal(singlePeriod, 'SCENE_WITH_IDLE_DURATION:',
    'Omit idle_repeats and write with_idle.wind: 2 (3 s). Omit scene.repeats.idle and keep scene.animations.idle.duration: 3 (camera terminal key 3 s).');
  say('SC1618_ONE_IDLE_PERIOD_OMITS_FIELDS_THAT_REQUIRE_TWO_OR_MORE',
    periodGreen && singlePeriodAdvice.ok, singlePeriodAdvice.detail, exportWhy);
}

function runClipStretchSceneControls(
  dir: string, say: FixtureCaseReporter,
  deps: Pick<SceneSuiteDependencies, 'codes' | 'readJsonFile' | 'refusals' | 'runCli' | 'spawnRigc' | 'suiteRigc'>,
): void {
  const { codes, readJsonFile, refusals, runCli } = deps;
  const red = writeClipStretchScene(join(dir, 'red'), -7);
  const near = writeClipStretchScene(join(dir, 'near'), -6.2);
  const amended = writeClipStretchScene(join(dir, 'amended'), -5);
  const multi = writeClipStretchScene(join(dir, 'multi'), -7, false, true);
  const diagnose = (scene: string) => runCli(['check', '--clip-stretch', scene]);
  const lines = (out: string) => out.split('\n').filter(line => line.includes('  CHECK_CLIP_STRETCH:'));
  const [r, n, a, m] = [red, near, amended, multi].map(({ scene }) => diagnose(scene));
  const peakLine = (status: 'PASS' | 'FAIL', take: string, raw: string, gate: string, frame: number): string => {
    const side = take !== 'idle';
    const bones = 'vertex 11 is weighted to "figure:hem0" 0.5, "figure:hem1" 0.5 and vertex 4 to "figure:hem1" 0.8, "figure:hem0" 0.2; none of these bones hangs on a chain of the idle';
    return `  ${status}  CHECK_CLIP_STRETCH: ${side ? 'side clip' : 'declared idle'} "${take}" — peak ${raw}x (gate ${gate}x, limit 1.926544x), ` +
      `${side ? 73 : 361} frames at 12 fps, mesh "figure:cloth" attachment "figure:cloth", triangle 5 (vertices 2 11 4), ` +
      `edge 11-4, frame ${frame} at ${(frame / 12).toFixed(6)} s; ${bones}${status === 'FAIL' ? ' (see rig-parts guide CHECK_CLIP_STRETCH)' : ''}`;
  };
  say('SC1623_CLIP_STRETCH_MEASURES_THE_NATIVE_SIDE_AND_EXACT_DECLARED_IDLE_BEFORE_CHARACTER_CHECK',
    r.status === 1 && n.status === 1 && a.status === 0 && [r, n, a].every(result => lines(result.out).length === 2) &&
      lines(r.out)[0] === peakLine('FAIL', 'figure:wind', '2.055442', '2.055', 39) &&
      lines(n.out)[0] === peakLine('PASS', 'figure:wind', '1.834198', '1.834', 39) &&
      lines(n.out)[1] === peakLine('FAIL', 'idle', '1.978336', '1.978', 38) &&
      lines(a.out)[1] === peakLine('PASS', 'idle', '1.685661', '1.686', 38) &&
      [red, near, amended].every(({ source }) => !existsSync(join(source, 'check'))),
    `exits ${r.status}/${n.status}/${a.status}; ${[r, n, a].flatMap(result => lines(result.out)).map(line => line.split('; vertex')[0].trim()).join(' | ')}`,
    'issue #1623: the #1622 cloth fixture keeps the body and scene eye tracks. A passing side clip can be red folded into the declared idle, and changing the wind peak alone can bring both below the limit');

  const multiLines = lines(m.out);
  say('SC1623A_CLIP_STRETCH_READS_EACH_ACTORS_RETAINED_TAKE_WITH_FALSE_OUTSIDE_IDLE',
    m.status === 1 && multiLines.length === 3 && multiLines[0]?.startsWith('  FAIL  CHECK_CLIP_STRETCH: side clip "figure:wind"') &&
      multiLines[1]?.startsWith('  FAIL  CHECK_CLIP_STRETCH: side clip "other:wind"') &&
      multiLines[1]?.includes('mesh "other:cloth"') && multiLines[2]?.startsWith('  PASS  CHECK_CLIP_STRETCH: declared idle "idle"'),
    `exit ${m.status}; ${multiLines.map(line => line.split('; vertex')[0].trim()).join(' | ')}`,
    'issue #1623: each actor has its own retained clip, and false keeps both clips out of the composed idle');

  const scratch = join(dir, 'gate-plant');
  const calls: string[][] = [];
  const emitted: string[] = [];
  const refused = refusals(() => checkClipStretch(red.scene, scratch, args => {
    calls.push([...args]);
    return { status: 1, out: '  FAIL  CORE_PLANT: test gate refusal' };
  }, line => emitted.push(line)));
  const stockNeedsCheck = refusals(() => composeFromFiles(red.scene));
  say('SC1623B_CLIP_STRETCH_USES_ONE_CORE_BUILD_AND_STOCK_COMPOSE_STILL_NEEDS_THE_CHARACTER_CHECK',
    calls.length === 1 && calls[0][0] === 'build' && calls[0].includes('--pack') && calls[0].includes('rig-play') &&
      refused?.problems[0]?.code === 'CHECK_CLIP_STRETCH' && refused.problems[0].detail.endsWith('FAIL  CORE_PLANT: test gate refusal') &&
      emitted.length === 0 && !existsSync(scratch) && stockNeedsCheck?.problems.some(problem => problem.code === 'SCENE_BUILD_PRESENT' && problem.object.includes('check.json')) === true,
    `Core calls ${calls.length}; diagnostic ${codes(refused)}; ${emitted.length} reading(s); stock compose ${codes(stockNeedsCheck)}`,
    'issue #1623: the diagnostic stops on a refused packed gate, and only its input reader can proceed before the ordinary character check');

  const checked = runCli(['check', '--rig', join(amended.source, 'rig'), '--parts', amended.source, '--out', join(amended.source, 'check')]);
  const product = join(dir, 'ordinary-compose');
  const composed = runCli(['compose', '--scene', amended.scene, '--out', product, '--no-extremes']);
  const bytes = () => new Map(sceneOutputFiles(dir).map(path => [path, createHash('sha256').update(readFileSync(join(dir, path))).digest('hex')]));
  const before = bytes();
  const replay = diagnose(amended.scene);
  const after = bytes();
  const untouched = before.size === after.size && [...before].every(([path, digest]) => after.get(path) === digest);
  const stockStretch = readJsonFile(join(product, 'check', 'check.json'))?.TEXTURE_STRETCH as { severity?: number } | undefined;
  say('SC1623C_LEGACY_CHECK_AND_COMPOSE_WITHOUT_DIAGNOSTIC_KEEP_THEIR_OUTPUT_BYTES',
    checked.status === 0 && composed.status === 0 && lines(checked.out + composed.out).length === 0 && stockStretch?.severity === 1.686 &&
      replay.status === a.status && replay.out === a.out && untouched,
    `check/compose/diagnostic exits ${checked.status}/${composed.status}/${replay.status}; stock stretch ${stockStretch?.severity}; stable ${untouched} across ${before.size} files`,
    'issue #1623: stock check and compose emit their ordinary verdict and artifacts. A later diagnostic reads the same declaration without changing any input, report, receipt or product byte');

  const plainReportTexts = [join(amended.source, 'check', 'check.json'), join(product, 'check', 'check.json'), join(product, 'scene.json')].map(p => readFileSync(p, 'utf8'));
  const plainReports = [join(amended.source, 'check', 'check.json'), join(product, 'check', 'check.json')].map(readJsonFile);
  say('SC1627_NO_SLIDER_CHECK_AND_COMPOSE_KEEP_THEIR_PRODUCT_BYTES',
    checked.status === 0 && composed.status === 0 && replay.status === 0 && replay.out === a.out && untouched &&
      plainReports.every(report => report?.PASS === true && !Object.hasOwn(report, 'slider_stretch')) &&
      readSliderStretch(join(dir, 'no-gated-slider-build'), sliderStretchBindings({})) === undefined &&
      ![checked.out, composed.out, replay.out].some(out => out.includes('CHECK_SLIDER_STRETCH') || out.includes('Slider dial ranges')),
    `check/compose/diagnostic exits ${checked.status}/${composed.status}/${replay.status}; stable ${untouched} across ${before.size} files`,
    'issue #1627: no slider lines or report keys are added to the existing no-slider stdout and byte comparison');
  say('SC1632_NO_SLIDER_CHECK_AND_COMPOSE_OMIT_PEAK_FACTS_AND_KEEP_PRODUCT_BYTES',
    checked.status === 0 && composed.status === 0 && untouched &&
      !['slider_stretch', 'last_passing_dial', 'area_share', 'on_hull', 'last passing dial'].some(token =>
        plainReportTexts.some(text => text.includes(token)) || [checked.out, composed.out, replay.out].some(out => out.includes(token))),
    `no-slider check/compose exits ${checked.status}/${composed.status}; stable ${untouched} across ${before.size} files`,
    'issue #1632: stock check and compose outputs with no slider binding stay byte-identical and carry none of the slider peak facts');

  runSliderStretchControls(dir, lines(a.out), say, deps);
}

function runSliderStretchControls(
  dir: string, playedBaseline: readonly string[], say: FixtureCaseReporter,
  { readJsonFile, runCli, spawnRigc, suiteRigc }: Pick<
    SceneSuiteDependencies,
    'readJsonFile' | 'runCli' | 'spawnRigc' | 'suiteRigc'
  >,
): void {
  const slider = writeClipStretchScene(join(dir, 'slider'), -5, 5, false, { max: 12 });
  const runner = rigcRunnerAt(suiteRigc(), spawnRigc);
  const sliderLines = (out: string) => out.split('\n').filter(line => line.includes('  CHECK_SLIDER_STRETCH:'));
  const playedLines = (out: string) => out.split('\n').filter(line => line.includes('  CHECK_CLIP_STRETCH:'));
  const grid = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

  // The planted ratio and time are independent of the clip's real dial mapping.
  // Doubling both axes makes the first triangle's first edge win the exact tie.
  const instrument = (peak?: number, missing?: number) => {
    const calls: Array<{ slider: string; clip: string; dial: number }> = [];
    let firstMesh: { slot: string; attachment: string; triangles: number[] } | undefined;
    const setup = (candidate: Parameters<SliderStretchProvider>[0]) => {
      const api = officialRenderer();
      return api.throughPoser(candidate.choice, poser => {
        const attachments = poser.setup(undefined).attachments();
        const mesh = poser.rest(undefined, [attachments]).find(att => att.kind === 'mesh');
        if (mesh === undefined) throw new Error('the slider stretch fixture has no rest mesh');
        firstMesh = mesh;
        return attachments.map(att => att.slot === mesh.slot && att.attachment === mesh.attachment
          ? { ...att, vertices: mesh.vertices } : att);
      }).value;
    };
    let rest: ReturnType<typeof setup> | undefined;
    const provide: SliderStretchProvider = (candidate, binding, dial) => {
      calls.push({ slider: binding.slider, clip: binding.clip, dial });
      if (dial === missing) {
        const { CoreInputError } = officialRenderer();
        throw new CoreInputError('requested property value not reached');
      }
      rest ??= setup(candidate);
      return {
        time: dial === peak ? 0.625 : 0.5,
        attachments: rest.map(att => dial === peak && att.slot === firstMesh?.slot && att.attachment === firstMesh?.attachment
          ? { ...att, vertices: att.vertices.map(value => 2 * value) } : att),
      };
    };
    return { provide, calls, mesh: () => firstMesh };
  };
  const sceneCheck = (scene: string, label: string, provide: SliderStretchProvider) => {
    const log: string[] = [];
    const passed = checkClipStretch(scene, join(dir, label), runner, line => log.push(line), provide);
    const output = log.join('\n');
    return { passed, sliders: sliderLines(output), played: playedLines(output) };
  };
  const green = instrument();
  const red = instrument(12);
  const g = sceneCheck(slider.scene, 'slider-green-gate', green.provide);
  const r = sceneCheck(slider.scene, 'slider-red-gate', red.provide);
  const subject = 'slider-applied clip "figure:squeeze" via dial "figure:squeeze_dial"';
  const exact = (fake: ReturnType<typeof instrument>, failed: boolean): string => {
    const mesh = fake.mesh();
    if (mesh === undefined) return '<no test mesh>';
    const [a, b, c] = mesh.triangles;
    const peak = failed ? '2.000000x (gate 2.000x' : '1.000000x (gate 1.000x';
    const reach = failed ? 'lower 0 (range end), upper 11' : 'lower 0 (range end), upper 12 (range end)';
    return `  ${failed ? 'FAIL' : 'PASS'}  CHECK_SLIDER_STRETCH: ${subject} — peak ${peak}, limit 1.926544x), 13 dial samples in [0, 12], ` +
      `${failed ? 'dial 12, sample 12, clip frame off-grid at 0.625000 s' : 'dial 0, sample 0, clip frame 6 at 0.500000 s'}, ` +
      `mesh "${mesh.slot}" attachment "${mesh.attachment}", triangle 0 (vertices ${a} ${b} ${c}), edge ${a}-${b}, ` +
      `area share 0.083333, hull, last passing dial ${reach}` +
      (failed ? ' (see rig-parts guide CHECK_SLIDER_STRETCH)' : '');
  };
  say('SC1627_SLIDER_ONLY_CLIP_VOTES_ON_THIRTEEN_DIAL_POSES_AND_REPORTS_THE_PROVIDER_TIME',
    g.passed && r.passed && isDeepStrictEqual(g.sliders, [exact(green, false)]) && isDeepStrictEqual(r.sliders, [exact(red, true)]) &&
      [green, red].every(fake => isDeepStrictEqual(fake.calls, grid.map(dial => ({ slider: 'figure:squeeze_dial', clip: 'figure:squeeze', dial })))) &&
      [g, r].every(result => isDeepStrictEqual(result.played, playedBaseline)),
    `green/red passed ${g.passed}/${r.passed}; dial calls ${JSON.stringify(red.calls)}; ${[...g.sliders, ...r.sliders].join(' | ')}`,
    'issues #1627, #1648: the dial-only table uses the closed authored grid, prints PASS or FAIL per dial, and leaves checkClipStretch green when the wind and idle rows pass');

  const passingSlider = writeClipStretchScene(join(dir, 'slider-real-green'), -5, 5, false, { max: 4 });
  const clipFailingSlider = writeClipStretchScene(join(dir, 'slider-clip-red'), -7, false, false, { max: 4 });
  const realRed = runCli(['check', '--clip-stretch', slider.scene]);
  const realGreen = runCli(['check', '--clip-stretch', passingSlider.scene]);
  const plantedClipRed = runCli(['check', '--clip-stretch', clipFailingSlider.scene]);
  const redReading = 'peak 2.666667x (gate 2.667x, limit 1.926544x), 13 dial samples in [0, 12], ' +
    'dial 12, sample 12, clip frame 18 at 1.500000 s';
  const sceneMesh = 'mesh "figure:cloth" attachment "figure:cloth", triangle 7 (vertices 10 8 7), edge 8-7';
  const redFacts = 'area share 0.083333, hull, last passing dial lower 0 (range end), upper 7';
  const greenFacts = 'area share 0.083333, hull, last passing dial lower 0 (range end), upper 4 (range end)';
  const realRedLine = `  FAIL  CHECK_SLIDER_STRETCH: ${subject} — ${redReading}, ${sceneMesh}, ${redFacts} (see rig-parts guide CHECK_SLIDER_STRETCH)`;
  const realGreenLine = `  PASS  CHECK_SLIDER_STRETCH: ${subject} — peak 1.333333x (gate 1.333x, limit 1.926544x), ` +
    `13 dial samples in [0, 4], dial 4, sample 12, clip frame 6 at 0.500000 s, ${sceneMesh}, ${greenFacts}`;
  say('SC1627_REAL_DIAL_POSES_VOTE_RED_AND_GREEN_WITH_UNCHANGED_PLAYED_ROWS',
    realRed.status === 0 && realGreen.status === 0 &&
      isDeepStrictEqual(sliderLines(realRed.out), [realRedLine]) && isDeepStrictEqual(sliderLines(realGreen.out), [realGreenLine]) &&
      [realRed, realGreen].every(result => isDeepStrictEqual(playedLines(result.out), playedBaseline)),
    `real red/green exits ${realRed.status}/${realGreen.status}; ${[realRed, realGreen].flatMap(result =>
      [...sliderLines(result.out), ...playedLines(result.out)]).join(' | ')}`,
    'issues #1627, #1648: the Core 3.12.0 fixture readings at max 12 and max 4 print FAIL and PASS on the dial row while keeping exit 0 on unchanged passing wind and idle rows');
  say('SC1648_ADVISORY_SLIDER_FAIL_EXITS_ZERO_AND_PRINTS_FAIL',
    realRed.status === 0 && playedBaseline.length === 2 &&
      playedBaseline.every(line => line.startsWith('  PASS  CHECK_CLIP_STRETCH:')) &&
      isDeepStrictEqual(playedLines(realRed.out), playedBaseline) &&
      isDeepStrictEqual(sliderLines(realRed.out), [realRedLine]) &&
      realRedLine.startsWith('  FAIL  CHECK_SLIDER_STRETCH:'),
    `exit ${realRed.status}; ${[...playedLines(realRed.out), ...sliderLines(realRed.out)].map(line => line.split('; vertex')[0].trim()).join(' | ')}`,
    'issue #1648: when every CHECK_CLIP_STRETCH row passes and only advisory CHECK_SLIDER_STRETCH rows fail, check --clip-stretch exits 0 and still prints the FAIL slider row');
  say('SC1648_FAILING_CLIP_STRETCH_ROW_EXITS_ONE',
    plantedClipRed.status === 1 && playedLines(plantedClipRed.out).length === 2 &&
      playedLines(plantedClipRed.out)[0]?.startsWith('  FAIL  CHECK_CLIP_STRETCH: side clip "figure:wind"') === true &&
      playedLines(plantedClipRed.out)[1]?.startsWith('  PASS  CHECK_CLIP_STRETCH: declared idle "idle"') === true &&
      isDeepStrictEqual(sliderLines(plantedClipRed.out), [realGreenLine]),
    `exit ${plantedClipRed.status}; ${[...playedLines(plantedClipRed.out), ...sliderLines(plantedClipRed.out)].map(line => line.split('; vertex')[0].trim()).join(' | ')}`,
    'issue #1648: planted failing CHECK_CLIP_STRETCH row still makes check --clip-stretch exit 1 even when every advisory slider row passes');

  const stockOut = join(dir, 'slider-stock');
  const sourceRig = join(slider.source, 'rig');
  const stock = runCli(['check', '--rig', sourceRig, '--parts', slider.source, '--out', stockOut]);
  const report = readJsonFile(join(stockOut, 'check.json'));
  const localSubject = 'slider-applied clip "squeeze" via dial "squeeze_dial"';
  const stockWarning = `  WARN  CHECK_SLIDER_STRETCH: ${localSubject} — ${redReading}, ` +
    `mesh "cloth" attachment "cloth", triangle 0 (vertices 0 10 1), edge 1-0, ${redFacts}`;
  const finding = {
    fps: 12, limit: 1.926544,
    rows: [{ slider: 'squeeze_dial', clip: 'squeeze', status: 'FAIL', range: [0, 12], sample_count: 13,
      last_passing_dial: { lower: 0, upper: 7 },
      peak: { severity: 2.666667, gate: 2.667, dial_value: 12, sample: 12, clip_frame: 18, clip_time_s: 1.5,
        slot: 'cloth', attachment: 'cloth', triangle: 0, vertices: [0, 10, 1], edge: [1, 0],
        area_share: 0.083333, on_hull: true },
      row_scope: 'rig', row_kind: 'finding', row_subjects: [] }],
  };
  say('SC1627_STOCK_CHECK_REPORTS_A_MEASURED_DIAL_FAILURE_AS_ADVISORY',
    stock.status === 0 && report?.PASS === true && isDeepStrictEqual(report.slider_stretch, finding) &&
      isDeepStrictEqual(sliderLines(stock.out), [stockWarning]) &&
      typeof report.bar_outcomes === 'object' && report.bar_outcomes !== null && !Object.hasOwn(report.bar_outcomes, 'slider_stretch'),
    `stock exit ${stock.status}; ${sliderLines(stock.out).join(' | ')}; JSON ${JSON.stringify(report?.slider_stretch)}`,
    'issue #1627: the Core 3.12.0 stock fixture records a measured WARN and JSON finding using local rig names');

  const raw = readJsonFile(join(sourceRig, 'rig.json'));
  const authored = (raw?.constraints as Array<Record<string, unknown>>).find(constraint => constraint.type === 'slider')!;
  const bindings = (constraint: Record<string, unknown>) => sliderStretchBindings({ constraints: [constraint] });
  const build = join(stockOut, 'build');
  const { from, max, bone: _bone, property: _property, local: _local, to: _to, scale: _scale, ...timeDriven } = authored;
  const { max: _omittedMax, ...withoutMax } = authored;
  const { from: _omittedFrom, ...withoutFrom } = authored;
  const defaultFrom = instrument();
  const defaulted = readSliderStretch(build, bindings(withoutFrom), defaultFrom.provide)?.rows[0];
  say('SC1627_OMITTED_FROM_DEFAULTS_TO_ZERO_AND_SAMPLES_THE_FULL_GRID',
    defaulted?.status === 'PASS' && isDeepStrictEqual(defaulted.range, [0, 12]) && defaulted.sample_count === 13 &&
      isDeepStrictEqual(defaultFrom.calls.map(call => call.dial), grid),
    `defaulted range ${JSON.stringify(defaulted)}; dial calls ${JSON.stringify(defaultFrom.calls)}`,
    'issue #1627: an explicit max and an omitted from produce a complete sweep starting at zero');

  const unmeasured = instrument();
  const skips = [
    { constraint: withoutMax, range: null, reason: 'no declared dial range; declare max to measure texture stretch' },
    { constraint: { ...timeDriven, time: 0.5 }, range: null, reason: 'no declared dial range; the slider is time-driven' },
    { constraint: { ...authored, from: 0, max: 0 }, range: [0, 0], reason: 'declared dial range [0, 0] has equal endpoints' },
    { constraint: { ...authored, from: 4, max: 4 }, range: [4, 4], reason: 'declared dial range [4, 4] has equal endpoints' },
  ];
  const skipped = skips.map(({ constraint }) => readSliderStretch(build, bindings(constraint), unmeasured.provide)?.rows[0]);
  const invalid = [{ ...authored, from: max, max: from }, { ...authored, from: Infinity }, { ...authored, max: '12' }].map(constraint =>
    readSliderStretch(build, bindings(constraint), unmeasured.provide)?.rows[0]);
  const invalidReasons = [
    'declared dial range [12, 0] is reversed; requires from <= max',
    'declared dial bound from is Infinity; requires a finite number',
    'declared dial bound max is 12; requires a finite number',
  ];
  say('SC1627_MISSING_MAX_TIME_DRIVEN_AND_EQUAL_RANGES_SKIP_AND_INVALID_BOUNDS_FAIL',
    skipped.every((row, i) => row?.status === 'SKIP' && isDeepStrictEqual(row.range, skips[i].range) &&
      row.sample_count === 0 && row.peak === undefined && row.last_passing_dial === undefined && row.reason === skips[i].reason &&
      sliderStretchLine(row) === `  SKIP  CHECK_SLIDER_STRETCH: ${localSubject} — ${skips[i].reason}`) &&
      invalid.every((row, i) => row?.status === 'FAIL' && row.range === null && row.sample_count === 0 &&
        row.peak === undefined && row.last_passing_dial === undefined && row.reason === invalidReasons[i]) &&
      unmeasured.calls.length === 0,
    `range classifications ${JSON.stringify([...skipped, ...invalid])}; ${unmeasured.calls.length} provider calls`,
    'issue #1627: missing max, time-driven sliders and equal bounds skip without posing, while reversed and nonfinite or nonnumeric bounds are invalid');

  const gap = instrument(undefined, 0);
  const incomplete = readSliderStretch(build, bindings({ ...authored, from: -3, max: 3 }), gap.provide)?.rows[0];
  say('SC1627_A_REFUSED_DIAL_POSE_CANNOT_PASS',
    incomplete?.status === 'FAIL' && incomplete.reason === 'sample 6, dial 0: requested property value not reached' &&
      incomplete.sample_count === 12 && isDeepStrictEqual(gap.calls.map(call => call.dial), [-3, -2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3]),
    `incomplete ${JSON.stringify(incomplete)}`,
    'issue #1627: a declared range with a named pose refusal fails closed');

  const dual = writeClipStretchScene(join(dir, 'slider-dual'), -7, false, false, { max: 12 });
  const dualRigPath = join(dual.source, 'rig', 'rig.json');
  const dualRig = readJsonFile(dualRigPath)!;
  const [physics, dial] = dualRig.constraints as Array<Record<string, unknown>>;
  // with_idle: false declares playback beside the idle. The dial runs before
  // the driven physics, and its setup value adds zero to the played track.
  dualRig.constraints = [{ ...dial, animation: 'wind' }, physics];
  writeFileSync(dualRigPath, rigJsonText(dualRig));
  const dualMotionPath = join(dual.source, 'rig', 'motion.json');
  const dualMotion = readJsonFile(dualMotionPath)!;
  delete (dualMotion.animations as Record<string, unknown>).squeeze;
  writeFileSync(dualMotionPath, rigJsonText(dualMotion));
  const dualFake = instrument();
  const dualResult = sceneCheck(dual.scene, 'slider-dual-gate', dualFake.provide);
  say('SC1627_AN_EXPLICITLY_PLAYED_SLIDER_CLIP_KEEPS_BOTH_ROWS_AND_BOTH_VOTES',
    !dualResult.passed && dualResult.sliders.length === 1 && dualResult.played.length === 2 &&
      dualResult.sliders[0]?.startsWith('  PASS  CHECK_SLIDER_STRETCH: slider-applied clip "figure:wind" via dial "figure:squeeze_dial"') &&
      dualResult.played[0]?.startsWith('  FAIL  CHECK_CLIP_STRETCH: side clip "figure:wind"') &&
      dualResult.played[1]?.startsWith('  PASS  CHECK_CLIP_STRETCH: declared idle "idle"') &&
      isDeepStrictEqual(dualFake.calls.map(call => call.clip), grid.map(() => 'figure:wind')),
    `scene vote ${dualResult.passed}; ${[...dualResult.played, ...dualResult.sliders].map(line => line.split('; vertex')[0]).join(' | ')}`,
    'issue #1627: the explicitly played wind keeps its failing played vote alongside its passing dial row');

  // #1632 controls: positive and negative per fact (area_share, on_hull, last_passing_dial).
  const poseWithOffsets = (
    when: (dial: number) => boolean,
    deltas: ReadonlyArray<readonly [number, number, number]>,
    missing?: number,
  ): SliderStretchProvider => {
    const setup = (candidate: Parameters<SliderStretchProvider>[0]) => {
      const api = officialRenderer();
      return api.throughPoser(candidate.choice, poser => {
        const attachments = poser.setup(undefined).attachments();
        const mesh = poser.rest(undefined, [attachments]).find(att => att.kind === 'mesh');
        if (mesh === undefined) throw new Error('the slider stretch fixture has no rest mesh');
        return attachments.map(att => att.slot === mesh.slot && att.attachment === mesh.attachment
          ? { ...att, vertices: [...mesh.vertices] } : att);
      }).value;
    };
    let baseRest: ReturnType<typeof setup> | undefined;
    return (candidate, _binding, dial) => {
      if (dial === missing) {
        const { CoreInputError } = officialRenderer();
        throw new CoreInputError('requested property value not reached');
      }
      baseRest ??= setup(candidate);
      return {
        time: 0.5,
        attachments: baseRest.map(att => {
          if (!att.slot.endsWith('cloth')) return att;
          const vertices = [...att.vertices];
          if (when(dial)) {
            for (const [vertex, dx, dy] of deltas) {
              vertices[2 * vertex] += dx;
              vertices[2 * vertex + 1] += dy;
            }
          }
          return { ...att, vertices };
        }),
      };
    };
  };

  // 1. Area share: uniform 12-triangle cloth (32 / 384 = 1/12 -> 0.083333) stays invariant under posed inflation,
  // while shifting setup vertex 1 from padded (8, 0) to (2, 0) yields hand-computed 8 / 384 = 1/48 -> 0.020833 on
  // triangle 0 and 56 / 384 = 7/48 -> 0.145833 on triangle 2.
  const realGreenRow = readSliderStretch(build, bindings({ ...authored, from: 0, max: 4 }))?.rows[0];
  const posedInflated = readSliderStretch(build, bindings(authored), poseWithOffsets(d => d === 12, [[0, -24, 24]]))?.rows[0];
  const skew = writeClipStretchScene(join(dir, 'slider-skew'), -5, 5, false, { max: 12 });
  const skewRigPath = join(skew.source, 'rig', 'rig.json');
  const skewRig = readJsonFile(skewRigPath)!;
  const skewCloth = ((skewRig.skins as Record<string, Record<string, Record<string, { uvs: number[]; weights: Array<Array<{ x: number }>> }>>>).default.cloth.cloth);
  skewCloth.uvs[2] = 2 / 24;
  for (const w of skewCloth.weights[1]) w.x -= 6;
  writeFileSync(skewRigPath, rigJsonText(skewRig));
  const skewSliver = sceneCheck(skew.scene, 'slider-skew-sliver', poseWithOffsets(d => d === 12, [[0, -4, 0]]));
  const skewWide = sceneCheck(skew.scene, 'slider-skew-wide', poseWithOffsets(d => d === 12, [[2, -9, 0]]));
  say('SC1632_PEAK_TRIANGLE_AREA_SHARE_READS_SETUP_REST_AREA',
    finding.rows[0].peak.area_share === 0.083333 && realGreenRow?.peak?.area_share === 0.083333 &&
      posedInflated?.peak?.area_share === 0.083333 &&
      skewSliver.passed && skewSliver.sliders[0]?.startsWith('  FAIL  CHECK_SLIDER_STRETCH:') === true &&
      skewSliver.sliders[0].includes('triangle 0 (vertices 0 10 1), edge 1-0, area share 0.020833, hull') &&
      skewWide.passed && skewWide.sliders[0]?.startsWith('  FAIL  CHECK_SLIDER_STRETCH:') === true &&
      skewWide.sliders[0].includes('triangle 2 (vertices 1 10 2), edge 2-1, area share 0.145833, hull'),
    `uniform red/green/posed-inflated shares ${finding.rows[0].peak.area_share}/${realGreenRow?.peak?.area_share}/${posedInflated?.peak?.area_share}; ` +
      `skew sliver: ${skewSliver.sliders[0]}; skew wide: ${skewWide.sliders[0]}`,
    'issue #1632: area_share divides the peak triangle setup area by its mesh total setup area (1/12 on uniform cloth, 1/48 vs 7/48 when vertex 1 moves to x=2), ignoring posed area changes');

  // 2. Hull flag: boundary edge (triangle 0 edge 1-0) and interior edge of a hull triangle (vertex 10 moved -4 in y
  // compresses interior edge 10-7 on hull triangle 7) both report on_hull: true ("hull"), whereas spreading interior
  // vertices 10 and 11 by +-3.8 in x peaks on interior triangle 3 ([2, 10, 11], touching hull vertex 2 with no
  // boundary edge) and reports on_hull: false ("interior").
  const hullViaInteriorEdge = readSliderStretch(build, bindings(authored), poseWithOffsets(d => d === 12, [[10, 0, -4]]))?.rows[0];
  const interiorPeak = readSliderStretch(build, bindings(authored), poseWithOffsets(d => d === 12, [[10, -3.8, 0], [11, 3.8, 0]]))?.rows[0];
  say('SC1632_PEAK_TRIANGLE_HULL_FLAG_DISTINGUISHES_BOUNDARY_FROM_INTERIOR',
    finding.rows[0].peak.on_hull === true && realGreenRow?.peak?.on_hull === true &&
      hullViaInteriorEdge?.peak?.triangle === 7 && hullViaInteriorEdge.peak.on_hull === true &&
      sliderStretchLine(hullViaInteriorEdge, true).includes(', area share 0.083333, hull,') &&
      interiorPeak?.peak?.triangle === 3 && isDeepStrictEqual(interiorPeak.peak.edge, [10, 11]) &&
      interiorPeak.peak.on_hull === false && interiorPeak.peak.area_share === 0.083333 &&
      sliderStretchLine(interiorPeak, true).includes('triangle 3 (vertices 2 10 11), edge 10-11, area share 0.083333, interior,'),
    `hull via interior edge: tri ${hullViaInteriorEdge?.peak?.triangle} on_hull ${hullViaInteriorEdge?.peak?.on_hull}; ` +
      `interior peak: ${interiorPeak === undefined ? 'none' : sliderStretchLine(interiorPeak, true)}`,
    'issue #1632: on_hull is true iff at least one of the peak triangle edges is used by a single triangle of its mesh; an interior triangle touching a hull vertex without a boundary edge reports false ("interior")');

  // 3. Last passing dial: range ends, asymmetric interior crossings, midpoint-only pass, midpoint stretch failure,
  // midpoint pose refusal, outer pose refusal, and exact serialized key order.
  const symBounds = { ...authored, from: -6, max: 6 };
  const asymBoth = readSliderStretch(build, bindings(symBounds), poseWithOffsets(d => d <= -4 || d >= 3, [[0, -10, 0]]))?.rows[0];
  const midpointOnly = readSliderStretch(build, bindings(symBounds), poseWithOffsets(d => d !== 0, [[0, -10, 0]]))?.rows[0];
  const midpointStretchFail = readSliderStretch(build, bindings(symBounds), poseWithOffsets(d => d === 0, [[0, -10, 0]]))?.rows[0];
  const outerRefusal = readSliderStretch(build, bindings({ ...authored, from: -3, max: 3 }), poseWithOffsets(() => false, [], 1.5))?.rows[0];
  const rowKeys = Object.keys((report?.slider_stretch as { rows: Array<Record<string, unknown>> }).rows[0]);
  const peakKeys = Object.keys(((report?.slider_stretch as { rows: Array<{ peak: Record<string, unknown> }> }).rows[0]).peak);
  say('SC1632_LAST_PASSING_DIAL_READS_BOTH_SIDES_RANGE_ENDS_AND_MIDPOINT_FAILURES',
    isDeepStrictEqual(finding.rows[0].last_passing_dial, { lower: 0, upper: 7 }) &&
      realGreenRow?.status === 'PASS' && isDeepStrictEqual(realGreenRow.last_passing_dial, { lower: 0, upper: 4 }) &&
      sliderStretchLine(realGreenRow, true).endsWith('area share 0.083333, hull, last passing dial lower 0 (range end), upper 4 (range end)') &&
      asymBoth?.status === 'FAIL' && isDeepStrictEqual(asymBoth.last_passing_dial, { lower: -3, upper: 2 }) &&
      sliderStretchLine(asymBoth, true).endsWith('last passing dial lower -3, upper 2') &&
      midpointOnly?.status === 'FAIL' && isDeepStrictEqual(midpointOnly.last_passing_dial, { lower: 0, upper: 0 }) &&
      sliderStretchLine(midpointOnly, true).endsWith('last passing dial lower 0, upper 0') &&
      midpointStretchFail?.status === 'FAIL' && isDeepStrictEqual(midpointStretchFail.last_passing_dial, { lower: null, upper: null }) &&
      sliderStretchLine(midpointStretchFail, true).endsWith('last passing dial lower none (midpoint fails), upper none (midpoint fails)') &&
      isDeepStrictEqual(incomplete?.last_passing_dial, { lower: null, upper: null }) &&
      incomplete !== undefined && sliderStretchLine(incomplete, true).includes('last passing dial lower none (midpoint fails), upper none (midpoint fails); sample 6, dial 0:') &&
      outerRefusal?.status === 'FAIL' && isDeepStrictEqual(outerRefusal.last_passing_dial, { lower: -3, upper: 1 }) &&
      sliderStretchLine(outerRefusal, true).includes('last passing dial lower -3 (range end), upper 1; sample 9, dial 1.5:') &&
      isDeepStrictEqual(rowKeys, ['slider', 'clip', 'status', 'range', 'sample_count', 'last_passing_dial', 'peak', 'row_scope', 'row_kind', 'row_subjects']) &&
      isDeepStrictEqual(peakKeys, ['severity', 'gate', 'dial_value', 'sample', 'clip_frame', 'clip_time_s', 'slot', 'attachment', 'triangle', 'vertices', 'edge', 'area_share', 'on_hull']),
    `green ${JSON.stringify(realGreenRow?.last_passing_dial)}; asym ${JSON.stringify(asymBoth?.last_passing_dial)}; mid-only ${JSON.stringify(midpointOnly?.last_passing_dial)}; ` +
      `mid-fail ${JSON.stringify(midpointStretchFail?.last_passing_dial)}; mid-refusal ${JSON.stringify(incomplete?.last_passing_dial)}; outer-refusal ${JSON.stringify(outerRefusal?.last_passing_dial)}; keys ${JSON.stringify(rowKeys)}`,
    'issue #1632: last_passing_dial walks outward from midpoint sample 6, writes the range bound on a side that never fails, writes null when midpoint sample 6 fails (by stretch or pose refusal), and preserves exact key order');
}

export function runSceneSuite(deps: SceneSuiteDependencies): number {
  const {
    ROOT, buildRig, checkBarIs, checkBarOutcomes, codes, compiledSlots, entries, failLine, firstLineDiff,
    isDriveRecord, lastLines, readJsonAt, readJsonFile, refusals, runCli, sceneBarLines, sceneUnrenamed,
    shippedLoopSeamFaults, spawnRigc, suiteRigc, temp,
  } = deps;
  section('scene: finished builds composed into one rig, a plate and a declared order (issue #74)');
  const { say, bad } = counter();
  const dir = temp('scene');
  try {
    const plain = writeSceneBuild(join(dir, 'plain'), 'plain');
    writeSceneBuild(join(dir, 'reach'), 'reach');
    writeFlatPlate(join(dir, 'plate.png'), 100, 60, [96, 112, 128]);
    writeFlatPlate(join(dir, 'plate-short.png'), 100, 59, [96, 112, 128]);
    let n = 0;
    const scene = (body: Record<string, unknown>): string => {
      const p = join(dir, `scene-${n++}.json`);
      writeFileSync(p, sceneText(body));
      return p;
    };
    const two = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
      canvas: { width: 100, height: 60 },
      plate: { image: 'plate.png', provenance: 'generated' },
      characters: [
        { id: 'plain', build: 'plain', offset: [0, 20] },
        { id: 'reach', build: 'reach', offset: [50, 10] },
      ],
      order: ['plain', 'reach'],
      ...over,
    });
    const compose = (body: Record<string, unknown>, req?: string): { ok: ReturnType<typeof composeFromFiles> | null; err: PartsError | null } => {
      let ok: ReturnType<typeof composeFromFiles> | null = null;
      const err = refusals(() => {
        ok = composeFromFiles(scene(body), req);
      });
      return { ok, err };
    };
    const has = (err: PartsError | null, code: string, text = ''): boolean => err !== null && err.problems.some((p) => p.code === code && problemLine(p).includes(text));

    {
      const why = 'issue #1596';
      const frameTime = 1 / 12;
      const duration = 2 * frameTime;
      const backdrop = 'backdrop';
      const figure = 'plain';
      const easing = `${figure}:shut`;
      const namedDuration = 0.2;
      writeSceneBuild(join(dir, 'camera-figure'), 'plain', { motion: raw => {
        const motion = raw as unknown as MotionSpec;
        motion.animations.idle = { duration: 1, loop: true, note: 'camera fixture idle', tracks: [
          { bone: 'eye', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] },
        ] };
        motion.animations.probe = { duration: namedDuration, loop: false, tracks: [
          { bone: 'body', property: 'translatex', keys: [{ t: 0, v: [0], ease: 'shut' }, { t: namedDuration, v: [8] }] },
        ] };
      } });
      const namedTake = `${figure}:probe`;
      const translate = (bone: string, x: number) => ({ bone, property: 'translatex', keys:
        [{ t: 0, v: [0] }, { t: frameTime, v: [x] }, { t: duration, v: [0] }] });
      const pose = (x: number, counter = 0, loop = true) => ({ duration, loop, tracks: [
        translate(backdrop, x), translate(`${figure}:body`, counter),
      ] });
      const sweepPose = pose(-40, 40);
      const eyeAlpha = { slot: `${figure}:eye`, property: 'alpha', keys: [{ t: 0, v: [1] }, { t: duration, v: [1] }] };
      const plate = 'camera-opaque.png';
      writeFlatPlate(join(dir, plate), 200, 60, [96, 112, 128]);
      const base = two({
        plate: undefined,
        plates: [{ name: backdrop, image: plate, provenance: 'generated', at: [-50, 0], opaque_backdrop: true }],
        characters: [{ id: figure, build: 'camera-figure', offset: [32, 10] }],
        order: [backdrop, figure],
        animations: {
          sweep: { ...sweepPose, tracks: [eyeAlpha, ...sweepPose.tracks] },
          reverse: pose(40, -40), room: pose(40), rest: pose(0), push_in: pose(0, 0, false),
          empty: { duration: 0, loop: false, tracks: [] },
        },
      });
      type CameraKey = { t: number; pan: [number, number]; zoom: number; ease?: string; curve?: number[] };
      const key = (t: number, x: number, y = 0, zoom = 1): CameraKey => ({ t, pan: [x, y], zoom });
      const sweep = (x: number) => [key(0, 0), key(frameTime, x), key(duration, 0)];
      const stationary = [key(0, 0), key(duration, 0)];
      // At u=1/2 these pan handles give (3/8) * 80 + (3/8) * 80 = 60 px.
      const handleTimes = [duration / 3, 2 * duration / 3];
      const eased = [
        { ...key(0, 0), curve: [handleTimes[0], 80, handleTimes[1], 80,
          handleTimes[0], 0, handleTimes[1], 0, handleTimes[0], 1, handleTimes[1], 1] },
        key(duration, 0),
      ];
      const tracks = {
        // Core's nominally upright region leans about 0.000002785 px to the
        // left at the top edge on this 60 px plate. Keep 0.00001 px inside
        // the right edge. The reverse take has exact contact on the left.
        idle: [key(0, 0), key(1, 0)], sweep: sweep(10 - 0.00001), reverse: sweep(-10), room: eased, rest: stationary,
        push_in: [key(0, 0), key(duration, 20, -10, 2)],
        [namedTake]: [{ ...key(0, 0), ease: easing }, key(namedDuration, 8)],
      };
      const withCamera = (selectedTracks: Record<string, unknown> = tracks, selectedBackdrop = backdrop) =>
        ({ ...base, camera: { backdrop: selectedBackdrop, tracks: selectedTracks } });
      const source = scene(withCamera());
      const out = join(dir, 'camera-compose');
      const cli = (input: string, output: string, ...flags: string[]) => runCli(['compose', '--scene', input, '--out', output, ...flags]);
      const run = (label: string, body: Record<string, unknown>) => {
        const target = join(dir, `camera-${label}`);
        return { ...cli(scene(body), target), target };
      };
      const noSuccess = (dir: string) => [SCENE_REPORT_FILE, COMPOSE_RUN_FILE].every(file => !existsSync(join(dir, file)));
      const explain = (result: { status: number; out: string }, code: string) =>
        `exit ${result.status}, ${composeFail(result.out, code) ?? lastLines(result.out, 3).join(' | ')}`;
      const refused = (result: { status: number; out: string }, code: string) =>
        result.status === 1 ? composeFail(result.out, code) : null;
      const atFrameOne = (line: string | null) => line !== null && /\bframe(?:\s+|\s*=\s*|\[)1\b/i.test(line);
      const reportPath = join(out, SCENE_REPORT_FILE);
      const receiptPath = join(out, COMPOSE_RUN_FILE);
      const green = cli(source, out);
      const report = readJsonFile(reportPath) as unknown as ComposedScene['report'] | null;
      const receipt = readJsonFile(receiptPath) as unknown as ComposeRun | null;
      const greenSpec = green.status === 0 && report?.spec === 'spine-parts-scene-report/2';
      const audit = report?.spec === 'spine-parts-scene-report/2' ? report.camera : undefined;
      const receiptBinds = receipt?.spec === COMPOSE_RUN_SPEC && receipt.scene.path === source &&
        receipt.scene.sha256 === createHash('sha256').update(readFileSync(source)).digest('hex');
      const snapshot = () => new Map(sceneOutputFiles(out).filter(file => file !== SCENE_REPORT_FILE && file !== COMPOSE_RUN_FILE)
        .map(file => [file, readFileSync(join(out, file))]));
      const cameraBytes = snapshot();

      const modelPath = join(out, 'check', 'build', 'skeleton.model.json');
      const modelText = existsSync(modelPath) ? readFileSync(modelPath, 'utf8') : null;
      const modelHash = modelText === null ? null : createHash('sha256').update(readFileSync(modelPath)).digest('hex');
      const modelBinds = modelHash !== null && audit?.model_sha256 === modelHash;
      const fullCoverage = audit?.coverage?.status === 'PASS' && audit.coverage.max_edge_overrun_px === 0 &&
        audit.coverage.nonopaque_source_texels === 0 && audit.coverage.nonopaque_output_pixels === 0;
      const model = modelText === null ? null : sceneKeyedModel(modelText).doc;
      const driven = report?.scene_driven;
      const ordinary = { view: true, timelines: ['bone backdrop.translatex', 'bone plain:body.translatex'] };
      const expectedDriven = {
        empty: { view: false, timelines: [] },
        idle: { view: true, timelines: [] },
        'plain:probe': { view: true, timelines: [] },
        push_in: ordinary,
        rest: ordinary,
        reverse: ordinary,
        room: ordinary,
        sweep: { view: true, timelines: [...ordinary.timelines, 'slot plain:eye.alpha'] },
      };
      const modelTakes = model?.animations.map(animation => animation.name).sort();
      const coverage = modelText === null || driven === undefined ? null : sceneAddressCoverage(modelText, driven,
        take => take !== 'idle' && take !== namedTake);
      const reportKeys = Object.keys(report ?? {});
      say('SC1621_NAMED_CAMERA_TAKES_REPORT_SORTED_ORDINARY_TRACKS',
        greenSpec && isDeepStrictEqual(modelTakes, Object.keys(expectedDriven)) &&
          reportKeys.slice(-3).join(',') === 'idle_duration,scene_driven,camera' &&
          JSON.stringify(driven) === JSON.stringify(expectedDriven) && sceneAddressCoverageGreen(coverage),
        `compose exit ${green.status}; model takes ${modelTakes?.join(',')}; scene_driven ${JSON.stringify(driven)}; coverage ${JSON.stringify(coverage)}`, 'issue #1621');
      const positions = (name: string, at?: number) => {
        const end = model?.animations.find(animation => animation.name === name)?.timelines.duration;
        if (model === null || end === undefined) return [];
        const middle = at ?? end / 2;
        return poseRawAnimation(model, name, [middle, end - middle]).map(frame =>
          [backdrop, `${figure}:body`].map(bone => frame.bones.find(b => b.name === bone)?.worldX ?? NaN));
      };
      const shifts = (name: string) => {
        const samples = positions(name);
        return samples.map(sample => sample.map((x, i) => x - samples[0][i]));
      };
      const forward = shifts('sweep'), reverse = shifts('reverse');
      const exactMotion = JSON.stringify([forward, reverse]) === '[[[0,0],[-40,40],[0,0]],[[0,0],[40,-40],[0,0]]]';
      const fwdTrack = audit?.tracks?.sweep, revTrack = audit?.tracks?.reverse;
      const close = (a: number, b: number) => Math.abs(a - b) < 0.00001;
      const exactView = fwdTrack?.frames?.[1]?.view.every((v, i) => close(v, [9.99999, 0, 109.99999, 60][i])) === true &&
        revTrack?.frames?.[1]?.view.join(',') === '-10,0,90,60';
      const fwdEdges = fwdTrack?.frames?.map(frame => Math.max(...frame.backdrop_quad.map(([x]) => x)));
      const revEdges = revTrack?.frames?.map(frame => Math.min(...frame.backdrop_quad.map(([x]) => x)));
      say('SC1596_MOVING_BACKDROP_AND_CAMERA_SHARE_EXACT_COVERAGE_FRAMES',
        greenSpec && receiptBinds && modelBinds && fullCoverage && audit?.backdrop === backdrop && audit.fps === 12 &&
          fwdTrack?.loop === true && fwdTrack.duration === duration && JSON.stringify(fwdTrack.keys) === JSON.stringify(tracks.sweep) &&
          exactMotion && exactView && fwdEdges?.[0] === 150 && fwdEdges[1] === 110 && fwdEdges.at(-1) === 150 &&
          revEdges?.length === 3 && close(revEdges[0], -50) && close(revEdges[1], -10) && close(revEdges[2], -50),
        `camera ${green.status}; report ${report?.spec}; receipt and model bind ${receiptBinds}/${modelBinds}; coverage ${JSON.stringify(audit?.coverage)}; ` +
          (greenSpec ? '' : `${lastLines(green.out, 12).join(' | ')}; `) +
          `plate edges ${JSON.stringify([fwdEdges, revEdges])}; posed plate and figure X deltas ${JSON.stringify([forward, reverse])}`,
        `${why}: frame 1 fits just inside the posed right edge in sweep and meets the left edge in reverse while the figure moves the other way`);

      const named = audit?.tracks?.[namedTake];
      const namedMiddle = named?.frames?.[1];
      const easedPan = namedMiddle?.pan[0];
      const easePoses = positions(namedTake, namedMiddle?.compiled_time);
      const keyedPan = easePoses[1]?.[1] - easePoses[0]?.[1];
      const linearPan = 8 * frameTime / namedDuration;
      const normalizedCurve = named?.keys?.[0]?.curve;
      say('SC1596_NAMED_EASE_MATCHES_A_CORE_CHANNEL_AND_REPORT_INCLUDES_THE_OFF_GRID_END',
        greenSpec && easedPan !== undefined && Math.abs(easedPan - keyedPan) < 0.00001 && Math.abs(keyedPan - linearPan) > 0.1 &&
          Array.isArray(normalizedCurve) && normalizedCurve.length === 12 && named?.loop === false && named.duration === namedDuration &&
          named.frames?.length === 4 && close(named.frames[2].authored_time, 2 / 12) && named.frames[3].authored_time === namedDuration &&
          named.frames[3].compiled_time === named.compiled_duration && named.frames[3].pan.join(',') === '8,0',
        `camera pan ${easedPan}; gated Core bone shift ${keyedPan}; linear companion ${linearPan}; ` +
          `normalized handles ${JSON.stringify(normalizedCurve)}; phases ${named?.frames?.map(f => f.authored_time).join(',')}`,
        `${why}: the outgoing named easing matches the ordinary Core channel at frame 1, and the nonlooping 0.2 s endpoint is included after frame 2`);

      const push = audit?.tracks?.push_in;
      const halfway = push?.frames?.[1], ending = push?.frames?.at(-1);
      const flatFigure = push?.frames?.[0]?.figures?.find(f => f.id === figure)?.bounds;
      const movedFigure = ending?.figures?.find(f => f.id === figure);
      const wantFigure = flatFigure?.map((v, i) => 2 * v - (i % 2 === 0 ? 90 : 10));
      say('SC1596_CAMERA_USES_RECIPROCAL_ZOOM_AND_PANNED_FOCAL_POINT',
        greenSpec && halfway?.view.every((v, i) => close(v, [22.5, 2.5, 97.5, 47.5][i])) === true &&
          ending?.view.join(',') === '45,5,95,35' && ending.pan.join(',') === '20,-10' && ending.zoom === 2 &&
          wantFigure !== undefined && movedFigure?.bounds?.every((v, i) => close(v, wantFigure[i])) === true &&
          movedFigure.canvas_clipped && movedFigure.clipped_bounds?.[0] === 0,
        `mid view ${JSON.stringify(halfway?.view)}; end view ${JSON.stringify(ending?.view)}; ` +
          `figure ${JSON.stringify(movedFigure)}; expected uncut bounds ${JSON.stringify(wantFigure)}`,
        `${why}: the midpoint window measures 75 by 45; the panned center [70,20] stays at output [50,30] and the figure crosses the left edge`);

      {
        const why = 'issue #1610';
        const outputBytes = () => new Map(sceneOutputFiles(out).map(file => [file, readFileSync(join(out, file))]));
        const checkFile = (file: string) => join('check', file);
        const idleOutputs = ['idle_frames', 'contact.png', 'motion_heat.png'].map(checkFile);
        const extremes = checkFile('extremes');
        const below = (path: string, entry: string) => path === entry || path.startsWith(entry + sep);
        const fullBytes = outputBytes();
        const required = [SCENE_REPORT_FILE, COMPOSE_RUN_FILE, checkFile('check.json'),
          checkFile(join('build', 'skeleton.json')), checkFile(join('build', 'skeleton.atlas')),
          checkFile(join('build', 'skeleton.model.json')), checkFile(join('build', 'skeleton.png')),
          checkFile(join('idle_frames', 'frames.json')), checkFile('contact.png'), checkFile('motion_heat.png')];
        const missing = required.filter(file => !fullBytes.has(file));
        const terminal = (result: { out: string }) => lastLines(result.out, 1)[0] ?? '';
        const differences = (parity: ReturnType<typeof compareSceneBytes>) =>
          `${parity.differences.length} differing paths ${JSON.stringify(parity.differences.slice(0, 6))}`;
        const noProfile = (row: Record<string, unknown> | ComposeRun | null) => row?.spec === 'rig-compose-run/1' && !('output_profile' in row);
        rmSync(out, { recursive: true, force: true });
        const again = cli(source, out);
        const againBytes = outputBytes();
        const repeatParity = compareSceneBytes(fullBytes, againBytes);
        const fullReceipt = readJsonFile(receiptPath);
        const checkPath = join(out, checkFile('check.json'));
        const fullCheck = readJsonFile(checkPath);
        say('SC1610_DEFAULT_COMPOSE_REPEATS_FULL_OUTPUT_WITH_LEGACY_RECEIPT',
          greenSpec && receiptBinds && noProfile(receipt) && noProfile(fullReceipt) &&
            again.status === 0 && terminal(green).startsWith('compose: PASS') && terminal(again) === terminal(green) &&
            missing.length === 0 && [...fullBytes.keys()].some(path => below(path, extremes)) && repeatParity.stableEqual,
          `exits ${green.status}/${again.status}; ${terminal(green)} | ${terminal(again)}; missing ${missing.join(', ') || 'none'}; ${differences(repeatParity)}`,
          `${why}: a second default run on the same scene and paths preserves full products and the legacy receipt; only canonical Core receipt clocks may differ`);

        const staleDirs = [checkFile('idle_frames'), extremes];
        const stalePaths = staleDirs.map(folder => join(out, folder, 'unrelated-old-diagnostic.txt'));
        for (const path of stalePaths) {
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, 'stale diagnostic from a previous run\n');
        }
        writeFileSync(checkPath, '{"PASS":false,"stale":true}\n');
        const planted = stalePaths.every(path => existsSync(path));
        const preview = cli(source, out, '--no-extremes', '--output-profile', 'preview');
        const previewBytes = outputBytes();
        const previewReceipt = readJsonFile(receiptPath);
        const previewCheck = readJsonFile(checkPath);
        const expectedOutput = (omitted: string[]) => new Map([...againBytes].filter(([path]) =>
          path !== COMPOSE_RUN_FILE && !omitted.some(entry => below(path, entry))));
        const profileReceiptMatches = (row: Record<string, unknown> | null, profile: string) => {
          if (row?.spec !== 'rig-compose-run/1' || row.output_profile !== profile || !noProfile(fullReceipt)) return false;
          const { output_profile: _profile, ...inputs } = row;
          return JSON.stringify(inputs) === JSON.stringify(fullReceipt);
        };
        const previewOmissions = [...idleOutputs, extremes];
        const previewLeftovers = previewOmissions.filter(file => existsSync(join(out, file)));
        previewBytes.delete(COMPOSE_RUN_FILE);
        const previewParity = compareSceneBytes(expectedOutput(previewOmissions), previewBytes);
        say('SC1610_PREVIEW_CLEARS_STALE_DIAGNOSTICS_AND_PRESERVES_CAMERA_CLOCK_PACK_AND_CHECK',
          preview.status === 0 && terminal(preview).startsWith('compose: PREVIEW') && missing.length === 0 &&
            planted && previewLeftovers.length === 0 && stalePaths.every(path => !existsSync(path)) && previewParity.stableEqual &&
            greenSpec && fullCoverage && named?.frames?.at(-1)?.authored_time === namedDuration &&
            fullCheck?.PASS === true && previewCheck?.PASS === true && checkBarIs(previewCheck, 'gate', 'PASS') && checkBarIs(previewCheck, 'loop', 'PASS') &&
            profileReceiptMatches(previewReceipt, 'preview'),
          `exit ${preview.status}; ${terminal(preview)}; receipt ${previewReceipt?.output_profile}; planted ${planted}; ` +
            `leftovers ${previewLeftovers.join(', ') || 'none'}; loop ${JSON.stringify(checkBarOutcomes(previewCheck).loop)}; ${differences(previewParity)}`,
          `${why}: preview replaces the planted stale check with matching evidence, keeps the exact scene report, take clock and packed bytes, and clears the omitted diagnostic trees`);

        const lean = cli(source, out, '--no-extremes');
        const leanBytes = outputBytes();
        const leanReceipt = readJsonFile(receiptPath);
        const leanCheck = readJsonFile(checkPath);
        leanBytes.delete(COMPOSE_RUN_FILE);
        const leanParity = compareSceneBytes(expectedOutput([extremes]), leanBytes);
        const missingIdle = idleOutputs.filter(file => !existsSync(join(out, file)));
        say('SC1610_NO_EXTREMES_RETAINS_IDLE_OUTPUT_AND_MEASURED_LOOP',
          lean.status === 0 && missing.length === 0 && missingIdle.length === 0 && !existsSync(join(out, extremes)) &&
            leanCheck?.PASS === true && checkBarIs(leanCheck, 'loop', 'PASS') && leanParity.stableEqual && profileReceiptMatches(leanReceipt, 'no-extremes'),
          `exit ${lean.status}; receipt ${leanReceipt?.output_profile}; missing idle output ${missingIdle.join(', ') || 'none'}; ${differences(leanParity)}`,
          `${why}: --no-extremes keeps the ordinary idle take and check evidence when composed after preview`);
      }

      writeFileSync(source, sceneText(withCamera({ ...tracks, sweep: sweep(11) })));
      const red = cli(source, out);
      const edgeCode = 'SCENE_CAMERA_PLATE_EDGE';
      const edge = refused(red, edgeCode);
      const rightOverrun = (line: string | null) => Number(/\bright edge overrun ([\d.e+-]+) scene px\b/.exec(line ?? '')?.[1]);
      const rightByOne = atFrameOne(edge) && close(rightOverrun(edge), 1);
      say('SC1596_ONE_PIXEL_OF_RIGHT_OVERRUN_REMOVES_STALE_CAMERA_SUCCESS',
        greenSpec && receiptBinds && rightByOne && noSuccess(out),
        `${explain(red, edgeCode)}; report and receipt cleared ${noSuccess(out)}`,
        `${why}: moving plate ends at scene X=110 in frame 1, while this camera sees through X=111`);

      writeFileSync(source, sceneText(base));
      const fixed = cli(source, out);
      const fixedReport = readJsonFile(reportPath);
      const fixedReceipt = readJsonFile(receiptPath) as unknown as ComposeRun | null;
      const sameReceipt = receipt !== null && fixedReceipt !== null && fixedReceipt.scene.path === source &&
        fixedReceipt.scene.sha256 !== receipt.scene.sha256 && fixedReceipt.scene.sha256 === createHash('sha256').update(readFileSync(source)).digest('hex') &&
        JSON.stringify({ ...receipt, scene: fixedReceipt.scene }) === JSON.stringify(fixedReceipt);
      const parity = compareSceneBytes(cameraBytes, snapshot());
      const checkReport = readJsonFile(join(out, 'check', 'check.json'));
      say('SC1596_CAMERA_OPT_IN_PRESERVES_STOCK_RIG_CHECK_AND_PACKED_BYTES',
        greenSpec && fixed.status === 0 && fixedReport?.spec === 'spine-parts-scene-report/1' && !('camera' in fixedReport) &&
          sameReceipt && checkReport?.PASS === true && modelText !== null && cameraBytes.size > 0 && parity.stableEqual,
        `fixed-view exit ${fixed.status}; report ${fixedReport?.spec}; receipt changes only its scene hash ${sameReceipt}; ` +
          `${cameraBytes.size} paths; raw equal ${parity.rawEqual}; differences ${JSON.stringify(parity.differences)}`,
        `${why}: changing the camera declaration changes scene.json and the source hash only, apart from the two recorded wall-clock fields`);

      const overshoot = run('overshoot', withCamera({ rest: eased }));
      const beyond = refused(overshoot, edgeCode);
      const linearMiddle = audit?.tracks?.rest?.frames?.[1]?.pan[0];
      const easedMiddle = audit?.tracks?.room?.frames?.[1]?.pan[0];
      say('SC1596_CORE_BEZIER_OVERSHOOT_FAILS_BETWEEN_FITTING_KEYS',
        greenSpec && linearMiddle === 0 && easedMiddle !== undefined && close(easedMiddle, 60) &&
          atFrameOne(beyond) && close(rightOverrun(beyond), 10) && noSuccess(overshoot.target),
        `linear pan ${linearMiddle}; moving-plate eased pan ${easedMiddle}; static plate ${explain(overshoot, edgeCode)}`,
        `${why}: equal endpoints with linear interpolation fit; pan 60 between Bezier keys exceeds the static plate margin of 50; room has the same curve and moving overscan`);

      const alphaScene = (column: number, border = false) => {
        const texels = newRaster(200, 60);
        for (let i = 0; i < texels.data.length; i += 4) texels.data.set([96, 112, 128, 255], i);
        if (border) {
          for (let y = 0; y < texels.height; y++) texels.data[4 * (y * texels.width + column) + 3] = 0;
        } else texels.data[4 * (20 * texels.width + column) + 3] = 254;
        const image = `camera-${border ? 'border' : 'alpha'}-${column}.png`;
        writeFileSync(join(dir, image), encodePngBytes(texels));
        return { ...withCamera({ sweep: tracks.sweep }),
          plates: [{ name: backdrop, image, provenance: 'generated', at: [-50, 0], opaque_backdrop: true }] };
      };
      const clear = run('clear-texel', alphaScene(20));
      const alpha = run('visible-texel', alphaScene(175));
      const alphaCode = 'SCENE_CAMERA_PLATE_ALPHA';
      const alphaFailure = refused(alpha, alphaCode);
      say('SC1596_NONOPAQUE_SOURCE_TEXEL_IS_CAUGHT_ONLY_WHEN_IT_MOVES_INTO_VIEW',
        clear.status === 0 && readJsonFile(join(clear.target, SCENE_REPORT_FILE))?.spec === 'spine-parts-scene-report/2' &&
          atFrameOne(alphaFailure) && alphaFailure?.includes('source texel [175, 20] with alpha 254') === true && noSuccess(alpha.target),
        `out of view exit ${clear.status}; in view ${explain(alpha, alphaCode)}`,
        `${why}: visible source columns are [50,150) at rest and [100,200) when the plate moves, so column 175 enters the view while column 20 stays outside`);

      const clearBorder = run('clear-border', alphaScene(0, true));
      const visibleBorder = run('visible-border', alphaScene(199, true));
      const visibleBorderFailure = refused(visibleBorder, alphaCode);
      say('SC1596_TRANSPARENT_BORDER_IS_REFUSED_ONLY_WHEN_THE_VIEW_REACHES_IT',
        clearBorder.status === 0 && atFrameOne(visibleBorderFailure) &&
          visibleBorderFailure?.includes('source texel [199, 0] with alpha 0') === true && noSuccess(visibleBorder.target),
        `out of view exit ${clearBorder.status}; in view ${explain(visibleBorder, alphaCode)}`,
        `${why}: the out-of-view transparent column may be trimmed by packing; a visible transparent column still belongs to the source image and fails alpha coverage`);

      // Plant a fault after the real packed gate so the source opacity audit still sees an opaque plate.
      const bin = suiteRigc();
      const runner = rigcRunnerAt(bin, spawnRigc);
      let packedDefects = 0;
      const damaged: RigcRunner = args => {
        const result = runner(args);
        if (args[0] !== 'build' || result.status !== 0) return result;
        const pages = args[args.indexOf('--out') + 1];
        for (const file of readdirSync(pages).filter(file => file.endsWith('.png'))) {
          const path = join(pages, file);
          const page = decodePngBytes(readFileSync(path), file);
          let changed = 0;
          for (let i = 0; i < page.data.length; i += 4) {
            if (page.data[i] !== 96 || page.data[i + 1] !== 112 || page.data[i + 2] !== 128 || page.data[i + 3] !== 255) continue;
            page.data[i + 3] = 254;
            changed++;
          }
          if (changed > 0) writeFileSync(path, encodePngBytes(page));
          packedDefects += changed;
        }
        return result;
      };
      const packedOut = join(dir, 'camera-damaged-packed');
      const packedLogs: string[] = [];
      const packed = composeStage({ scene: scene(withCamera({ rest: stationary })), out: packedOut },
        { rig: damaged, check: runner, checkBin: bin, scratch: join(dir, 'camera-packed-gate') }, line => packedLogs.push(line));
      const packedFailure = composeFail(packedLogs.join('\n'), alphaCode);
      say('SC1596_NONOPAQUE_PACKED_OUTPUT_REFUSES_WITH_OPAQUE_SOURCE',
        greenSpec && packedDefects > 0 && packed.stoppedAt !== null && packedFailure?.includes('minimum alpha 254') === true && noSuccess(packedOut),
        `planted atlas texels ${packedDefects}; stage ${packed.stoppedAt}; ${packedFailure ?? lastLines(packedLogs.join('\n'), 3).join(' | ')}`,
        `${why}: only the atlas bytes returned from the green gate have lowered alpha`);

      const cameraSource = scene(withCamera({ rest: stationary }));
      const cameraReports = [false, true].map(damageBinding => {
        const label = damageBinding ? 'binding-fail' : 'check-build-fail';
        const target = join(dir, label);
        const check: RigcRunner = args => {
          if (args[0] !== 'build') return runner(args);
          if (!damageBinding) return { status: 1, out: '  FAIL  CORE_PLANT: check build refusal' };
          const result = runner(args);
          if (result.status === 0) {
            const model = join(args[args.indexOf('--out') + 1], 'skeleton.model.json');
            writeFileSync(model, readFileSync(model, 'utf8') + '\n');
          }
          return result;
        };
        const result = composeStage({ scene: cameraSource, out: target },
          { rig: runner, check, checkBin: bin, scratch: join(dir, `gate-${label}`) }, () => {});
        return { target, result, refusal: readComposeRefusal(target) };
      });
      const [early, bindingFailure] = cameraReports;
      const checkFinding = early.refusal?.findings[0];
      say('SC1690_CAMERA_CHECK_REFUSAL_BEFORE_BINDING_KEEPS_RIG_WITHOUT_SCENE_REPORT',
        early.result.stoppedAt === 'check' && early.refusal?.stage === 'check' && early.refusal.count === 1 &&
          checkFinding?.code === 'CHECK_RIGC_GREEN' && checkFinding.data === null &&
          existsSync(join(early.target, 'rig', 'rig.json')) && noSuccess(early.target),
        `stage ${early.refusal?.stage}; finding ${checkFinding?.code}; scene.json ${existsSync(join(early.target, SCENE_REPORT_FILE))}`,
        'issue #1690: camera evidence is emitted only after the checked build binds');
      const bindingFiles = readdirSync(bindingFailure.target);
      say('SC1690_CAMERA_BINDING_REFUSAL_SURVIVES_COMPOSE_OUTPUT_CLEAR',
        bindingFailure.result.stoppedAt === 'compose' && bindingFailure.refusal?.stage === 'compose' &&
          bindingFailure.refusal.findings[0]?.code === 'SCENE_CAMERA_BACKDROP' && isDeepStrictEqual(bindingFiles, [REFUSAL_FILE]),
        `stage ${bindingFailure.refusal?.stage}; finding ${bindingFailure.refusal?.findings[0]?.code}; output ${bindingFiles.join(', ')}`,
        'issue #1690: the camera binding mismatch clears the rig and check artifacts before writing the refusal');

      const trackCode = 'SCENE_CAMERA_TRACK';
      const malformed = [
        { label: 'unknown-take', name: 'ghost_take', body: withCamera({ ghost_take: stationary }) },
        { label: 'empty-tracks', name: 'tracks', body: withCamera({}) },
        { label: 'duplicate-time', name: 'sweep', body: withCamera({ sweep: [key(0, 0), key(0, 10), key(duration, 0)] }) },
        { label: 'wrong-end', name: 'sweep', body: withCamera({ sweep: [key(0, 0), key(frameTime, 0)] }) },
        { label: 'nonpositive-zoom', name: 'sweep', body: withCamera({ sweep: [key(0, 0, 0, 0), key(duration, 0)] }) },
        { label: 'nonfinite-window', name: 'sweep', body: withCamera({ sweep: [key(0, 0, 0, Number.MIN_VALUE), key(duration, 0)] }) },
        { label: 'collapsed-window', name: 'sweep', body: withCamera({ sweep: [key(0, 0, 0, Number.MAX_VALUE), key(duration, 0, 0, Number.MAX_VALUE)] }) },
        { label: 'malformed-curve', name: 'rest', body: withCamera({ rest: [{ ...eased[0], curve: eased[0].curve?.slice(0, 8) }, key(duration, 0)] }) },
        { label: 'unknown-ease', name: 'rest', body: withCamera({ rest: [{ ...key(0, 0), ease: 'ghost_ease' }, key(duration, 0)] }) },
      ].map(({ label, name, body }) => ({ name, result: run(label, body) }));
      say('SC1596_MALFORMED_TRACKS_NAME_THE_TAKE_BEFORE_SUCCESS',
        greenSpec && malformed.every(({ name, result }) => refused(result, trackCode)?.includes(name) && noSuccess(result.target)),
        malformed.map(({ result }) => explain(result, trackCode)).join(' | '),
        `${why}: unknown name, duplicate or short keys, zero zoom, infinite and collapsed windows, two-channel curve and missing named easing`);

      const blankEasing = [0, 1].map(index => {
        const keys = stationary.map((entry, i) => i === index ? { ...entry, ease: '' } : entry);
        const result = run(`blank-ease-${index}`, withCamera({ rest: keys }));
        return { index, result };
      });
      say('SC1596_EMPTY_EASE_REFUSES_ON_OUTGOING_AND_TERMINAL_KEYS',
        greenSpec && blankEasing.every(({ index, result }) => {
          const line = refused(result, trackCode);
          return line?.includes(`scene.camera.tracks["rest"][${index}].ease`) === true &&
            line.includes('is "". Use a nonempty easing name') && noSuccess(result.target);
        }),
        blankEasing.map(({ result }) => explain(result, trackCode)).join(' | '),
        `${why}: an omitted easing is linear, while an explicitly empty easing names the key it failed to supply`);

      const loopCode = 'SCENE_CAMERA_LOOP_CLOSES';
      const openPan = run('loop-pan', withCamera({ sweep: [key(0, 0), key(duration, 2 ** -20)] }));
      const openZoom = run('loop-zoom', withCamera({ sweep: [key(0, 0), key(duration, 0, 0, 1 + 2 ** -20)] }));
      say('SC1596_LOOP_CAMERA_ENDPOINTS_MUST_MATCH_EXACTLY',
        greenSpec && [openPan, openZoom].every(r => refused(r, loopCode)?.includes('sweep') && noSuccess(r.target)),
        [openPan, openZoom].map(r => explain(r, loopCode)).join(' | '),
        `${why}: a binary delta of 2^-20 in either end channel refuses a looping take; the green scene includes closed loops and nonlooping cameras with unequal endpoints`);

      const backdropCode = 'SCENE_CAMERA_BACKDROP';
      const missing = run('missing-backdrop', withCamera({ rest: stationary }, 'ghost_backdrop'));
      const front = run('front-backdrop', { ...withCamera({ rest: stationary }), order: [figure, backdrop] });
      say('SC1596_SELECTED_BACKDROP_MUST_RESOLVE_AND_DRAW_BEHIND_THE_FIGURE',
        greenSpec && refused(missing, backdropCode)?.includes('ghost_backdrop') === true &&
          refused(front, backdropCode)?.includes('behind the figure') === true && [missing, front].every(r => noSuccess(r.target)),
        [missing, front].map(r => explain(r, backdropCode)).join(' | '),
        `${why}: missing and frontmost layers refuse; the same selected layer with back-to-front order covers the green scene`);
    }

    // #1348: SC104 upward were unused in the tree before this block was added.
    {
      const why = 'issue #1348: exact consumed bytes, deterministic independent input hashes, no stale or refused receipt';
      const source = scene(two({ plates: [
        { name: 'z-layer', image: 'plate.png', provenance: 'generated', at: [0, 0], opaque_backdrop: true },
        { name: 'a-layer', image: 'plate.png', provenance: 'generated', at: [0, 0], opaque_backdrop: true },
      ], characters: [{ id: 'reach', build: 'reach', offset: [50, 10] }, { id: 'plain', build: 'plain', offset: [0, 20] }],
      order: ['z-layer', 'plain', 'a-layer', 'reach'] }));
      const receipt = (): ComposeRun => composeFromFiles(source).runRecord;
      const digest = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
      const partsPkg = readPackageIdentity(join(ROOT, 'package.json'));
      const before = receipt();
      const hashRows = (r: ComposeRun): Array<[string, string]> => [
        ['scene', r.scene.sha256],
        ...r.characters.flatMap(c => c.files.map(f => [`character:${c.id}:${f.path}`, f.sha256] as [string, string])),
        ...(r.plate === null ? [] : [['plate', r.plate.sha256] as [string, string]]),
        ...r.plates.map(p => [`plate:${p.name}`, p.sha256] as [string, string]),
      ];
      const buildFiles = before.characters.flatMap(c => c.files.map(f => ({ key: `character:${c.id}:${f.path}`, path: join(dir, c.build, f.path) })));
      const inventory = before.characters.every(c => {
        const rig = JSON.parse(readFileSync(join(dir, c.build, 'rig/rig.json'), 'utf8')) as RigSpec;
        const skinImages = [...new Set(Object.values(rig.skins.default).flatMap(atts => Object.values(atts).flatMap(a => {
          const att = a as unknown as { image?: string; generator?: { depth?: { image?: string } } };
          return [att.image, att.generator?.depth?.image].filter((v): v is string => typeof v === 'string');
        })))];
        const expected = ['check/check.json', 'parts.json', 'rig/rig.json', 'rig/motion.json', ...skinImages.map(f => `rig/images/${f}`)].sort();
        return JSON.stringify(c.files.map(f => f.path)) === JSON.stringify(expected) &&
          c.files.every(f => f.sha256 === digest(readFileSync(join(dir, c.build, f.path))));
      });
      say('SC104_COMPOSE_RUN_BINDS_EXACT_BUILD_SCENE_LEGACY_AND_NAMED_PLATE_BYTES',
        before.spec === COMPOSE_RUN_SPEC && before.parts_version === partsPkg.version && inventory && before.scene.path === source && before.scene.sha256 === digest(readFileSync(source)) &&
          before.plate?.sha256 === digest(readFileSync(join(dir, 'plate.png'))) && before.plates.length === 2 &&
          before.plates.every(p => p.sha256 === digest(readFileSync(join(dir, p.path)))) &&
          before.characters.map(c => c.id).join(',') === 'plain,reach' && before.plates.map(p => p.name).join(',') === 'a-layer,z-layer' &&
          Object.keys(before).join(',') === 'spec,parts_version,scene,characters,plate,plates' &&
          Object.keys(before.scene).join(',') === 'path,sha256' && before.characters.every(c => Object.keys(c).join(',') === 'id,build,files' && c.files.every(f => Object.keys(f).join(',') === 'path,sha256')) &&
          before.plates.every(p => Object.keys(p).join(',') === 'name,path,sha256'),
        `characters ${before.characters.length}; build files ${buildFiles.length}; plates ${before.plates.length + Number(before.plate !== null)}; inventory ${inventory}`, why);
      // For each kind, change one byte without changing its decoded meaning.
      // PNG bytes after IEND are ignored by the codec, but remain part of the consumed file.
      const oneChange = (path: string, keys: string[]): boolean => {
        const saved = readFileSync(path);
        const isJson = path.endsWith('.json');
        const base = isJson ? saved : Buffer.concat([saved, Buffer.from([0])]);
        try {
          writeFileSync(path, base);
          const a = receipt();
          const changed = Buffer.from(base); changed[changed.length - 1] = isJson ? 32 : 1;
          writeFileSync(path, changed);
          const b = receipt();
          const rowsA = new Map(hashRows(a)), rowsB = new Map(hashRows(b));
          const moved = [...rowsA].filter(([key, hash]) => rowsB.get(key) !== hash).map(([key]) => key).sort();
          // Comparing the whole record with its hash strings erased also protects identity/order/shape.
          const shape = (r: ComposeRun) => JSON.stringify(r).replace(/[a-f0-9]{64}/g, '<hash>');
          return saved.length > 0 && base.filter((v, i) => v !== changed[i]).length === 1 &&
            shape(a) === shape(b) && JSON.stringify(moved) === JSON.stringify([...keys].sort()) &&
            keys.every(key => rowsB.get(key) === digest(changed));
        } finally { writeFileSync(path, saved); }
      };
      const changedBuilds = buildFiles.map(f => ({ ...f, isolated: oneChange(f.path, [f.key]) }));
      say('SC105_ONE_BYTE_IN_EACH_CONSUMED_BUILD_FILE_CHANGES_ONLY_ITS_HASH',
        inventory && changedBuilds.length > 0 && changedBuilds.every(f => f.isolated),
        `${changedBuilds.length} file mutations; isolated ${changedBuilds.filter(f => f.isolated).length}`, why);
      say('SC106_ONE_SCENE_BYTE_CHANGES_ONLY_THE_SCENE_HASH', oneChange(source, ['scene']), 'one trailing newline becomes a space', why);
      // A shared physical plate legitimately changes all three references; use distinct files to test isolation.
      const body = JSON.parse(readFileSync(source, 'utf8')) as { plate: { image: string }; plates: Array<{ name: string; image: string }> };
      const distinct = [body.plate, ...body.plates];
      distinct.forEach((p, i) => { p.image = `record-plate-${i}.png`; writeFileSync(join(dir, p.image), readFileSync(join(dir, 'plate.png'))); });
      writeFileSync(source, sceneText(body));
      const plateChanges = distinct.map((p, i) => oneChange(join(dir, p.image), [i === 0 ? 'plate' : `plate:${body.plates[i - 1].name}`]));
      say('SC107_ONE_BYTE_IN_LEGACY_AND_EACH_NAMED_PLATE_CHANGES_ONLY_ITS_HASH', plateChanges.every(Boolean), `${plateChanges.length} isolated plate mutations`, why);
      const stable = rigJsonText(receipt());
      const extra = join(dir, 'plain', 'rig', 'images', 'unreferenced.png');
      writeFileSync(extra, 'not a PNG and not a skin input');
      say('SC108_RECORD_BYTES_REPEAT_WITH_NO_DIRECTORY_EXTRAS_OR_CLOCK', stable === rigJsonText(receipt()) && !stable.includes('started_at') && !stable.includes('finished_at'), 'extra unreferenced image ignored; repeated consumed inputs equal', why);
      rmSync(extra);
      const bin = suiteRigc();
      const runner = rigcRunnerAt(bin, spawnRigc);
      const out = join(dir, 'record-out');
      const run = (rig: RigcRunner = runner, check: RigcRunner = runner) => composeStage(
        { scene: source, out }, { rig, check, checkBin: bin, scratch: join(dir, 'record-gate') }, () => {});
      const first = run();
      const firstBytes = existsSync(join(out, COMPOSE_RUN_FILE)) ? readFileSync(join(out, COMPOSE_RUN_FILE), 'utf8') : null;
      const again = run();
      const secondBytes = existsSync(join(out, COMPOSE_RUN_FILE)) ? readFileSync(join(out, COMPOSE_RUN_FILE), 'utf8') : null;
      say('SC109_GREEN_COMPOSE_WRITES_ONLY_ROOT_RECORD_WITH_DETERMINISTIC_BYTES',
        first.stoppedAt === null && again.stoppedAt === null && firstBytes === stable && firstBytes === secondBytes &&
          !existsSync(join(out, RUN_STAMP_FILE)) && sceneOutputFiles(out).filter(p => p.endsWith(COMPOSE_RUN_FILE)).join(',') === COMPOSE_RUN_FILE,
        `stops ${first.stoppedAt}/${again.stoppedAt}; receipt ${firstBytes !== null}; repeated bytes ${firstBytes === secondBytes}`, why);
      const absent = [...buildFiles, { key: 'scene', path: source }, ...distinct.map((p, i) => ({ key: `plate:${i}`, path: join(dir, p.image) }))];
      const missing = absent.map(f => {
        const saved = readFileSync(f.path);
        try {
          rmSync(f.path); writeFileSync(join(out, COMPOSE_RUN_FILE), 'stale');
          const logs: string[] = [];
          const result = composeStage({ scene: source, out }, { rig: runner, check: runner, checkBin: bin, scratch: join(dir, 'record-missing-gate') }, l => logs.push(l));
          const code = f.key === 'scene' ? 'SCENE_FILE' : f.key.startsWith('plate:') ? 'SCENE_PLATE_PRESENT' : 'SCENE_BUILD_PRESENT';
          return result.stoppedAt === 'compose' && !existsSync(join(out, COMPOSE_RUN_FILE)) && logs.some(l => l.includes(code) && l.includes(basename(f.path)));
        } finally { writeFileSync(f.path, saved); }
      });
      say('SC110_EACH_MISSING_BUILD_SCENE_OR_PLATE_IS_NAMED_AND_REMOVES_STALE_RECORD',
        first.stoppedAt === null && missing.every(Boolean), `${missing.length} missing inputs; named and cleared ${missing.filter(Boolean).length}`, why);
      const reject: RigcRunner = () => ({ status: 1, out: 'planted gate refusal' });
      writeFileSync(join(out, COMPOSE_RUN_FILE), 'stale');
      const redGate = run(reject);
      const gateCleared = !existsSync(join(out, COMPOSE_RUN_FILE));
      writeFileSync(join(out, COMPOSE_RUN_FILE), 'stale');
      const redCheck = run(runner, reject);
      say('SC111_GATE_AND_CHECK_REFUSALS_NEVER_EMIT_A_RECORD',
        first.stoppedAt === null && redGate.stoppedAt === 'compose' && gateCleared && redCheck.stoppedAt === 'check' && !existsSync(join(out, COMPOSE_RUN_FILE)),
        `gate ${redGate.stoppedAt}, cleared ${gateCleared}; check ${redCheck.stoppedAt}`, why);
      // Mutate every input only after compose has captured it, at the gate boundary.
      const snapshot = receipt(), saved = new Map(absent.map(f => [f.path, readFileSync(f.path)]));
      let mutated = false;
      const mutableGate: RigcRunner = argv => {
        if (!mutated) { mutated = true; for (const [path, bytes] of saved) writeFileSync(path, Buffer.concat([bytes, Buffer.from([32])])); }
        return runner(argv);
      };
      let frozen: ReturnType<typeof composeStage> | null = null;
      try { frozen = run(mutableGate); }
      finally { for (const [path, bytes] of saved) writeFileSync(path, bytes); }
      say('SC112_RECORD_BINDS_CAPTURED_BYTES_WHEN_INPUTS_CHANGE_DURING_GATE',
        mutated && frozen?.stoppedAt === null && readFileSync(join(out, COMPOSE_RUN_FILE), 'utf8') === rigJsonText(snapshot) &&
          [...saved].every(([path, bytes]) => readFileSync(path).equals(bytes)),
        `mutated ${mutated}; stage ${frozen?.stoppedAt}; restored ${saved.size} input files`, why);
      const noPlate = composeFromFiles(scene(two({ plate: undefined, plates: undefined })));
      say('SC114_ABSENT_PLATES_HAVE_NULL_AND_EMPTY_ARRAY_IN_THE_FIXED_RECORD_SHAPE',
        noPlate.runRecord.plate === null && noPlate.runRecord.plates.length === 0,
        'legacy plate null; named plates empty', why);
      writeFileSync(join(out, COMPOSE_RUN_FILE), 'stale');
      const badPage = refusals(() => composeStage({ scene: source, out, pageSize: 0 }, { rig: runner, check: runner, checkBin: bin, scratch: join(dir, 'record-option-gate') }, () => {}));
      say('SC113_STAGE_OPTION_REFUSAL_CLEARS_RECORD_BEFORE_VALIDATION', has(badPage, 'PACK_PAGE_SIZE') && !existsSync(join(out, COMPOSE_RUN_FILE)), `option refusal ${codes(badPage)}`, why);
      // Same single-character fixture as the pre-fix standalone CLI RED.
      const cliFixture = join(dir, 'record-cli-preflight');
      writeSceneBuild(join(cliFixture, 'character'), 'plain');
      const cliSource = join(cliFixture, 'scene.json'), cliOut = join(cliFixture, 'out');
      writeFileSync(cliSource, sceneText({ canvas: { width: 40, height: 40 }, characters: [{ id: 'a', build: 'character', offset: [0, 0] }], order: ['a'] }));
      const cliArgs = ['compose', '--scene', cliSource, '--out', cliOut];
      const cliGreen = runCli(cliArgs);
      const cliRecord = join(cliOut, COMPOSE_RUN_FILE);
      const greenRecord = existsSync(cliRecord) ? readFileSync(cliRecord) : null;
      const legacyRig = join(cliOut, 'rig', 'rig.json');
      const greenRig = existsSync(legacyRig) ? readFileSync(legacyRig) : null;
      const preflight = ['0', '-1', '1.5', 'abc', ''].map((value, index) => {
        // Reuse only the record bytes this real green CLI run wrote, avoiding another build per refusal.
        if (index > 0 && greenRecord !== null) writeFileSync(cliRecord, greenRecord);
        const result = runCli([...cliArgs, '--page-size', value]);
        return { value, exit: result.status, named: result.out.includes(PACK_PAGE_SIZE),
          cleared: !existsSync(cliRecord), legacyKept: greenRig !== null && existsSync(legacyRig) && readFileSync(legacyRig).equals(greenRig) };
      });
      say('SC116_CLI_PRE_STAGE_PAGE_SIZE_REFUSALS_CLEAR_THE_PREVIOUS_GREEN_RECORD',
        cliGreen.status === 0 && greenRecord !== null &&
          preflight.every(r => r.exit === 1 && r.named && r.cleared && r.legacyKept),
        `green CLI exit ${cliGreen.status}, wrote record ${greenRecord !== null}; ${JSON.stringify(preflight)}`,
        'issue #1348: a real green compose followed at the same --out by --page-size 0 must clear its record before cmdCompose refuses; other invalid values take the same pre-stage path and keep legacy outputs');

      const cliVersion = runCli(['--version']).out.trim();
      const cliParsed = greenRecord === null ? null : JSON.parse(greenRecord.toString('utf8')) as Record<string, unknown>;
      const holdsComposeRunVersion = (row: Record<string, unknown> | null, expectedVersion: string, withProfile = false): boolean => {
        const expectedKeys = withProfile
          ? 'spec,parts_version,scene,characters,plate,plates,output_profile'
          : 'spec,parts_version,scene,characters,plate,plates';
        return row !== null && row.spec === COMPOSE_RUN_SPEC &&
          typeof row.parts_version === 'string' && row.parts_version === expectedVersion &&
          Object.keys(row).join(',') === expectedKeys;
      };
      const omittedVersionPlant = cliParsed === null ? null
        : Object.fromEntries(Object.entries(cliParsed).filter(([k]) => k !== 'parts_version'));
      const wrongVersionPlant = cliParsed === null ? null : { ...cliParsed, parts_version: '0.0.0' };
      const emptyVersionPlant = cliParsed === null ? null : { ...cliParsed, parts_version: '' };
      const misplacedVersionPlant = cliParsed === null ? null : {
        spec: cliParsed.spec,
        scene: cliParsed.scene,
        parts_version: partsPkg.version,
        characters: cliParsed.characters,
        plate: cliParsed.plate,
        plates: cliParsed.plates,
      };
      const bumpedSpecPlant = cliParsed === null ? null : { ...cliParsed, spec: 'rig-compose-run/2' };
      const plantsCaught1705A =
        !holdsComposeRunVersion(omittedVersionPlant, partsPkg.version) &&
        !holdsComposeRunVersion(wrongVersionPlant, partsPkg.version) &&
        !holdsComposeRunVersion(emptyVersionPlant, partsPkg.version) &&
        !holdsComposeRunVersion(misplacedVersionPlant, partsPkg.version) &&
        !holdsComposeRunVersion(bumpedSpecPlant, partsPkg.version);
      say('SC1705A_COMPOSE_RUN_NAMES_PACKAGE_VERSION_RIGHT_AFTER_SPEC',
        partsPkg.version === cliVersion &&
          holdsComposeRunVersion(before as unknown as Record<string, unknown>, partsPkg.version) &&
          holdsComposeRunVersion(cliParsed, partsPkg.version) &&
          holdsComposeRunVersion(cliParsed === null ? null : { ...cliParsed, output_profile: 'no-extremes' }, partsPkg.version, true) &&
          plantsCaught1705A,
        `package.json ${partsPkg.version}, --version ${cliVersion}, CLI keys ${Object.keys(cliParsed ?? {}).join(',')}; plants caught=${plantsCaught1705A}`,
        'issue #1705: compose-run.json keeps spec rig-compose-run/1 and writes parts_version equal to package.json version immediately after spec; planted omitted, mismatched, empty, misplaced and spec-bumped records fail');
    }

    // SC137..SC139: measured dial-sign controls (#1358).
    {
      const why = 'issue #1358: measure actual synthetic posed-world coordinates, including reversed authored keys, not dial angles';
      writeTurnSceneBuild(join(dir, 'dial-sign-character'));
      const dialNames = ['yaw_dial', 'body_yaw_dial', 'pitch_dial'] as const;
      const clips = Object.fromEntries(dialNames.flatMap(dial => [1, -1].map(sign => [
        `${dial}_${sign > 0 ? 'positive' : 'negative'}`,
        { duration: 2, loop: true, tracks: [{ bone: `a:${dial}`, property: 'rotate',
          keys: [{ t: 0, v: [0] }, { t: 1, v: [sign * 4] }, { t: 2, v: [0] }] }] },
      ])));
      const source = scene({ canvas: { width: 64, height: 64 },
        characters: [{ id: 'a', build: 'dial-sign-character', offset: [0, 0] }], order: ['a'], animations: clips });
      const out = join(dir, 'dial-sign-out');
      const gate = runCli(['compose', '--scene', source, '--out', out]);
      const model = join(out, 'check', 'build', 'skeleton.model.json');
      const doc = existsSync(model) ? sceneKeyedModel(readFileSync(model, 'utf8')).doc : null;
      const readings = dialNames.flatMap(dial => [1, -1].map(sign => {
        const name = `${dial}_${sign > 0 ? 'positive' : 'negative'}`;
        const poses = doc === null ? [] : poseRawAnimation(doc, name, [1, 1]);
        const carrier = dial === 'body_yaw_dial' ? 'a:bodyshift' : 'a:faceshift';
        const other = dial === 'body_yaw_dial' ? 'a:faceshift' : 'a:bodyshift';
        const bones = poses.map(p => p.bones.find(b => b.name === carrier));
        const otherBones = poses.map(p => p.bones.find(b => b.name === other));
        const coordinate = (i: number): number => dial === 'pitch_dial'
          ? bones[i]?.worldY ?? NaN : bones[i]?.worldX ?? NaN;
        const slot = dial === 'body_yaw_dial' ? 'a:topwear' : 'a:face';
        const channel = dial === 'pitch_dial' ? 1 : 0;
        const vertices = poses.map(p => p.drawn.find(piece => piece.slot === slot)?.vertices);
        const meshDelta = vertices[0] === undefined || vertices[1] === undefined ? NaN : vertices[1][channel] - vertices[0][channel];
        return { dial, sign, poses, delta: coordinate(1) - coordinate(0), meshDelta,
          unchangedOther: otherBones.length === 3 && otherBones.every(b => b !== undefined && JSON.stringify(b) === JSON.stringify(otherBones[0])),
          closed: poses.length === 3 && scenePoseState(poses[0]) === scenePoseState(poses[2]) };
      }));
      // Hand-computable oracle: sign of a forward carrier's screen displacement is opposite
      // the dial sign; y-up makes negative y screen-down. No measured magnitude is an expectation.
      const positiveConvention = (delta: number): boolean => Number.isFinite(delta) && delta < 0;
      say('SC137_POSITIVE_HEAD_BODY_YAW_AND_PITCH_MOVE_FORWARD_CARRIERS_LEFT_OR_DOWN',
        gate.status === 0 && readings.length === 6 && readings.every(r =>
          positiveConvention(r.delta * r.sign) && positiveConvention(r.meshDelta * r.sign)),
        `gate ${gate.status}; ${readings.map(r => `${r.dial}/${r.sign}: carrier ${r.delta}, mesh ${r.meshDelta}`).join('; ')}`, why);
      say('SC138_SIGN_READING_REFUSES_REVERSED_AND_ZERO_DISPLACEMENT_WITH_INDEPENDENT_CLOSED_DIALS',
        readings.length === 6 && readings.every(r => positiveConvention(r.delta * r.sign) &&
          !positiveConvention(-r.delta * r.sign) && !positiveConvention(0) && r.unchangedOther && r.closed),
        readings.map(r => `${r.dial}/${r.sign}: other fixed ${r.unchangedOther}, closed ${r.closed}`).join('; '), why);
      const documentation = readFileSync(join(ROOT, 'docs/AUTHORING.md'), 'utf8');
      const documentsSigns = (text: string): boolean =>
        /positive `rotate` keys on `<id>:yaw_dial` turn toward \*\*screen left\*\*/.test(text) &&
        /negative keys turn toward screen right/.test(text) &&
        /body_yaw_dial`\) has the\nsame sign/.test(text) &&
        /Positive `<id>:pitch_dial` turns downward/.test(text) &&
        text.includes('writeTurnSceneBuild') && text.includes('world x at +4°');
      const reversedDocumentation = documentation.replace('**screen left**', '**screen right**');
      say('SC139_AUTHORING_STATES_MEASURED_TURN_DIAL_SIGNS_WITH_REVERSED_TEXT_NEGATIVE_CONTROL',
        documentsSigns(documentation) && !documentsSigns(reversedDocumentation),
        'measured head/body/pitch convention documented; reversed sign sentence refused', why);
    }


    // Scene animation controls (#1346): names allocated after the live SC01..SC75 scan.
    const legacyOut = join(dir, 'clips-legacy-parity');
    {
      const why = 'issue #1346: declared final names, additive idle, Core refusals and posed endpoint closure before emission';
      writeSceneClipBuild(join(dir, 'clip-character'));
      writeSceneClipBuild(join(dir, 'custom-clip-character'), 'torso_control');
      const body = (animations?: Record<string, unknown>, build = 'clip-character') => two({
        canvas: { width: 100, height: 60 },
        characters: [{ id: 'a', build, offset: [0, 0] }], order: ['a'],
        ...(animations === undefined ? {} : { animations }),
      });
      const authored = sceneClip(2);
      const baselineResult = compose(body());
      const extendedResult = compose(body({ idle: authored }));
      const separateResult = compose(body({ take: sceneClip(4) }));
      const baseline = baselineResult.ok, extended = extendedResult.ok, separate = separateResult.ok;
      const diagnosis = (result: ReturnType<typeof compose>): string => result.err === null ? `composed=${result.ok !== null}` : result.err.problems.map(problemLine).join(' | ');
      const cliDiagnosis = (result: { status: number; out: string }): string => `exit ${result.status}; ${result.out.split('\n').filter(line => /FAIL|refused|stopped/.test(line)).join(' | ') || 'no refusal line'}`;
      const out = join(dir, 'scene-clips-out');
      // Real Core gate and packed model; keep both the idle extension and separate-duration clip.
      const green = runCli(['compose', '--scene', scene(body({ idle: authored, take: sceneClip(4) })), '--out', out]);
      const modelFile = join(out, 'check', 'build', 'skeleton.model.json');
      const modelText = existsSync(modelFile) ? readFileSync(modelFile, 'utf8') : null;
      const posed = modelText === null ? [] : poseRawAnimation(sceneKeyedModel(modelText).doc, 'take', [2, 2]);
      const bone = (i: number, name: string) => posed[i]?.bones.find(b => b.name === name);
      const angle = (i: number, name: string) => {
        const b = bone(i, name); return b === undefined ? NaN : Math.atan2(b.c, b.a) * 180 / Math.PI;
      };
      const close = (a: number, b: number) => Math.abs(a - b) < 0.00001;
      say('SC76_SCENE_KEYS_POSE_PLATE_AND_GENERATED_DIALS_AT_START_TURNAROUND_RETURN',
        green.status === 0 && posed.length === 3 && [0, 1, 2].every(i =>
          close(bone(i, 'plate')?.worldX ?? NaN, [-3, 3, -3][i]) &&
          close(angle(i, 'a:yaw_dial'), [-4, 4, -4][i]) && close(angle(i, 'a:body_yaw_dial'), [-2, 2, -2][i])) &&
          posed.map(p => p.animationTime).join(',') === '0,2,4',
        `compose ${cliDiagnosis(green)}; baseline ${diagnosis(baselineResult)}; extended ${diagnosis(extendedResult)}; separate ${diagnosis(separateResult)}; samples ${posed.map(p => p.animationTime)}; plate ${posed.map((_, i) => bone(i, 'plate')?.worldX)}; yaw ${posed.map((_, i) => angle(i, 'a:yaw_dial'))}; body ${posed.map((_, i) => angle(i, 'a:body_yaw_dial'))}`, why);
      const baseIdle = baseline?.motion.animations.idle as unknown as { tracks: unknown[]; deform?: unknown } | undefined;
      const addedIdle = extended?.motion.animations.idle as unknown as { tracks: unknown[]; deform?: unknown } | undefined;
      say('SC77_IDLE_APPENDS_WITHOUT_CHANGING_CHARACTER_TRACKS_DEFORMS_OR_PHYSICS',
        baseline !== null && extended !== null && baseIdle !== undefined && addedIdle !== undefined &&
          JSON.stringify(addedIdle.tracks.slice(0, baseIdle.tracks.length)) === JSON.stringify(baseIdle.tracks) &&
          addedIdle.tracks.length === baseIdle.tracks.length + authored.tracks.length &&
          JSON.stringify(addedIdle.deform) === JSON.stringify(baseIdle.deform) && baseIdle.deform !== undefined &&
          rigJsonText(baseline.rig) === rigJsonText(extended.rig) && (extended.rig.constraints ?? []).some(c => c.type === 'physics'),
        `original tracks ${baseIdle?.tracks.length}; extended ${addedIdle?.tracks.length}; deforms ${baseIdle?.deform !== undefined}; physics ${(extended?.rig.constraints ?? []).filter(c => c.type === 'physics').length}; baseline ${diagnosis(baselineResult)}; extended ${diagnosis(extendedResult)}`, why);
      say('SC78_NEW_SCENE_CLIP_KEEPS_ITS_OWN_DURATION_AND_CHARACTER_IDLE',
        baseline !== null && separate !== null && rigJsonText(separate.motion.animations.idle) === rigJsonText(baseline.motion.animations.idle) &&
          (separate.motion.animations.take as { duration: number }).duration === 4 && separate.motion.animations.idle.duration === 2 &&
          modelText !== null && sceneClipLoopProblems(modelText, { take: sceneClip(4) }).length === 0 &&
          posed.length === 3 && scenePoseState(posed[0]) === scenePoseState(posed[2]),
        `idle ${separate?.motion.animations.idle.duration}; take ${(separate?.motion.animations.take as { duration?: number } | undefined)?.duration}; posed endpoints ${posed.length === 3 && scenePoseState(posed[0]) === scenePoseState(posed[2])}`, why);
      const runRed = (key: string, animations: Record<string, unknown>, build?: string, flags: string[] = []) => {
        const target = join(dir, `clip-red-${key}`);
        const run = runCli(['compose', '--scene', scene(body(animations, build)), '--out', target, ...flags]);
        return { ...run, empty: !existsSync(join(target, 'rig')) && !existsSync(join(target, SCENE_REPORT_FILE)) };
      };
      const nonclosing = sceneClip(2); nonclosing.tracks[0].keys[2].v = [1, 0];
      const badIdle = runRed('idle-loop', { idle: nonclosing }, undefined, ['--loop-seam-bar', '255,0', '--loop-seam-cap', '2']);
      const badTake = runRed('take-loop', { take: nonclosing });
      say('SC79_BOTH_SCENE_CLIP_FORMS_REFUSE_NONCLOSING_POSED_ENDPOINTS_BEFORE_EMIT',
        [badIdle, badTake].every(r => r.status === 1 && r.empty && r.out.includes('SCENE_ANIMATION_LOOP_CLOSES')) && green.status === 0,
        `idle ${cliDiagnosis(badIdle)}/${badIdle.empty}; take ${cliDiagnosis(badTake)}/${badTake.empty}; positive ${green.status}`, why);
      const absentDials = ['a:yaw_dial', 'a:pitch_dial', 'a:body_yaw_dial'].map((bone, i) => ({ bone,
        run: runRed(`absent-dial-${i}`, { take: { duration: 2, tracks: [{ bone, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 2, v: [0] }] }] } }, 'plain'),
      }));
      const custom = compose(body({ take: sceneClip(2, 'a:torso_control') }, 'custom-clip-character'));
      const customOut = join(dir, 'custom-clip-out');
      const customRun = runCli(['compose', '--scene', scene(body({ take: sceneClip(2, 'a:torso_control') }, 'custom-clip-character')), '--out', customOut]);
      say('SC80_ABSENT_DIAL_USES_CORE_UNKNOWN_BONE_AND_NAMES_CHARACTER_CUSTOM_DIAL_RESOLVES',
        absentDials.every(({ bone, run }) => run.status === 1 && run.empty && run.out.includes('CE_COMPILE_ANIMATION_BONE_UNKNOWN') && run.out.includes(bone) && run.out.includes('character "a"')) && custom.err === null && customRun.status === 0,
        `absent ${absentDials.map(({ bone, run }) => `${bone}:${cliDiagnosis(run)}/${run.empty}`).join(', ')}; custom ${cliDiagnosis(customRun)}/${diagnosis(custom)}`, why);
      const limits = baseline?.rig.constraints?.filter(c => c.type === 'slider' && ['a:yaw_dial', 'a:pitch_dial', 'a:body_yaw_dial'].includes(String(c.bone))) ?? [];
      const rangePlants = limits.map(c => {
        const track = (v: number) => ({ duration: 2, tracks: [{ bone: c.bone, property: c.property, keys: [{ t: 0, v: [v] }, { t: 2, v: [v] }] }] });
        const low = compose(body({ take: track(c.from as number) })), high = compose(body({ take: track(c.max as number) }));
        const red = compose(body({ take: track((c.max as number) + 1) }));
        return low.err === null && high.err === null && has(red.err, 'SCENE_DIAL_KEY_RANGE', `value ${(c.max as number) + 1} is outside declared range [${String(c.from)}, ${String(c.max)}]`) && has(red.err, 'SCENE_DIAL_KEY_RANGE', String(c.bone));
      });
      say('SC81_EACH_GENERATED_DIAL_ACCEPTS_OWN_DECLARED_BOUNDS_AND_REFUSES_OUTSIDE_VALUES',
        limits.length === 3 && rangePlants.every(Boolean), `sliders ${limits.map(c => `${String(c.bone)}=[${String(c.from)},${String(c.max)}]`).join('; ')}; paired controls ${rangePlants}`, why);
      const missingRangeBuild = writeSceneBuild(join(dir, 'missing-range'), 'plain', { rig: r => {
        (r.bones as Array<Record<string, unknown>>).push({ name: 'dial', parent: 'root' });
        r.constraints = [{ type: 'slider', name: 'unbounded', bone: 'dial', property: 'rotate', animation: 'idle', from: -1 }];
      } });
      const missingRange = compose(body({ take: { duration: 2, tracks: [{ bone: 'a:dial', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 2, v: [0] }] }] } }, missingRangeBuild));
      say('SC82_UNREADABLE_SLIDER_RANGE_REFUSES_WITHOUT_INVENTING_LIMITS', has(missingRange.err, 'SCENE_DIAL_RANGE_DECLARED', 'max undefined') && rangePlants.every(Boolean), codes(missingRange.err), why);
      const defaultedRangeBuild = writeSceneBuild(join(dir, 'defaulted-dial-range'), 'plain', { rig: r => {
        (r.bones as Array<Record<string, unknown>>).push({ name: 'dial', parent: 'root' });
        r.constraints = [{ type: 'slider', name: 'bounded', bone: 'dial', property: 'rotate', animation: 'idle', max: 1 }];
      } });
      const keyedRange = (middle: number) => compose(body({ take: { duration: 2, tracks: [{ bone: 'a:dial', property: 'rotate',
        keys: [{ t: 0, v: [0] }, { t: 1, v: [middle] }, { t: 2, v: [0] }] }] } }, defaultedRangeBuild));
      const atBounds = keyedRange(1), belowDefault = keyedRange(-1);
      say('SC1627_SCENE_DIAL_KEYS_ACCEPT_DEFAULTED_FROM_AND_EXPLICIT_MAX',
        atBounds.ok !== null && has(belowDefault.err, 'SCENE_DIAL_KEY_RANGE', 'value -1 is outside declared range [0, 1]'),
        `endpoint keys ${diagnosis(atBounds)}; below zero ${diagnosis(belowDefault)}`, 'issue #1627');
      const duplicate = sceneClip(2); duplicate.tracks.push(structuredClone(duplicate.tracks[0]));
      const duplicateRun = runRed('duplicate', { take: duplicate });
      // The producer may key a control parent rather than the mesh bone itself.
      // Duplicate its actual imported property claim, including the final target name.
      const collision = { duration: authored.duration, tracks: baseIdle === undefined ? [] : structuredClone(baseIdle.tracks.slice(0, 1)) };
      const idleCollision = runRed('idle-collision', { idle: collision });
      say('SC83_DUPLICATE_AND_IMPORTED_IDLE_PROPERTY_COLLISIONS_KEEP_CORE_CODE',
        collision.tracks.length === 1 && [duplicateRun, idleCollision].every(r => r.status === 1 && r.empty && r.out.includes('CE_COMPILE_ANIMATION_TRACK_DUPLICATE')) && green.status === 0,
        `duplicate ${cliDiagnosis(duplicateRun)}; imported track ${JSON.stringify(collision.tracks[0])}; idle collision ${cliDiagnosis(idleCollision)}; green ${green.status}`, why);
      const badTime = sceneClip(2); badTime.tracks[0].keys[1].t = 3;
      const timeRun = runRed('bad-time', { take: badTime });
      const duration = compose(body({ idle: sceneClip(4) }));
      say('SC84_BAD_TIMES_USE_CORE_REFUSAL_IDLE_DURATION_MISMATCH_NEVER_RETIMES',
        timeRun.status === 1 && timeRun.empty && timeRun.out.includes('CE_COMPILE_KEY_AFTER_DURATION') && has(duration.err, 'SCENE_DURATION_AGREES', 'is 4; composed idle declares 2') && extended !== null,
        `bad time ${cliDiagnosis(timeRun)}; mismatch ${diagnosis(duration)}; positive idle ${extended !== null}`, why);
      writeSceneBuild(join(dir, 'unknown-animation'), 'plain', { rig: r => {
        r.constraints = [{ type: 'slider', name: 'test_slider', animation: 'ghost_animation', bone: 'body', property: 'rotate', from: -1, max: 1 }];
      } });
      // The existing character admission also resolves this reference; Core's code is tested on the final rig below.
      const referenceRig = baseline === null ? null : structuredClone(baseline.rig);
      if (referenceRig !== null) (referenceRig.constraints ?? []).find(c => c.type === 'slider')!.animation = 'ghost_animation';
      const referenceLines: string[] = [];
      if (baseline !== null && referenceRig !== null) {
        const ref = join(dir, 'reference-gate');
        mkdirSync(join(ref, 'images'), { recursive: true });
        for (const [name, bytes] of baseline.images) writeFileSync(join(ref, 'images', name), bytes);
        writeFileSync(join(ref, 'rig.json'), rigJsonText(referenceRig)); writeFileSync(join(ref, 'motion.json'), rigJsonText(baseline.motion));
        referenceLines.push(rigcRunnerAt(suiteRigc(), spawnRigc)(['build', '--rig', join(ref, 'rig.json'), '--motion', join(ref, 'motion.json'), '--out', join(ref, 'build'), '--profile', 'rig-play']).out);
      }
      const unknownReference = compose(body({ take: sceneClip(2) }, 'unknown-animation'));
      say('SC85_UNKNOWN_ANIMATION_REFERENCES_ARE_NAMED_WITH_POSITIVE_COMPANION',
        has(unknownReference.err, 'SCENE_NAME_RESOLVES', 'ghost_animation') && referenceLines.some(l => l.includes('CE_COMPILE_SLIDER_ANIMATION_UNKNOWN') && l.includes('ghost_animation')) && green.status === 0,
        `reader ${codes(unknownReference.err)}; Core ${referenceLines.some(l => l.includes('CE_COMPILE_SLIDER_ANIMATION_UNKNOWN'))}; green ${green.status}`, why);
      const invalid = [
        { take: { tracks: [] } }, { take: { duration: 2 } },
        { take: { duration: 2, tracks: [{ bone: 'plate', property: 'translate' }] } },
        { take: { duration: 2, tracks: [{ bone: 'plate', property: 'translate', keys: [{ v: [0, 0] }] }] } },
      ].map(animations => compose(body(animations)));
      const invalidFields = ['animations."take".duration', 'animations."take".tracks', 'animations."take".tracks[0].keys', 'animations."take".tracks[0].keys[0].t'];
      const missingValue = runRed('missing-value', { take: { duration: 2, tracks: [{ bone: 'plate', property: 'translate', keys: [{ t: 0 }, { t: 2, v: [0, 0] }] }] } });
      say('SC86_MISSING_DURATION_KEYS_VALUES_AND_TIMES_ARE_CORE_NAMED_REFUSALS',
        invalid.every((r, i) => r.err !== null && r.err.problems.some(p => p.code === 'CE_MOTION_FIELD_SHAPE' && p.detail.includes(invalidFields[i]))) && missingValue.status === 1 && missingValue.empty && missingValue.out.includes('CE_COMPILE_TIMELINE_VALUE_CHANNEL_COUNT') && separate !== null,
        invalid.map(diagnosis).join('; ') + `; missing value ${cliDiagnosis(missingValue)}; positive separate ${separate !== null}`, why);
      const legacyPath = scene(body());
      const first = runCli(['compose', '--scene', legacyPath, '--out', legacyOut]);

      const files = sceneOutputFiles(legacyOut).filter(p => p !== COMPOSE_RUN_FILE);
      const firstBytes = new Map(files.map(p => [p, readFileSync(join(legacyOut, p))]));
      writeFileSync(legacyPath, sceneText(body({})));
      const again = runCli(['compose', '--scene', legacyPath, '--out', legacyOut]);
      const parity = compareSceneBytes(firstBytes, new Map(sceneOutputFiles(legacyOut).filter(p => p !== COMPOSE_RUN_FILE).map(p => [p, readFileSync(join(legacyOut, p))])));
      say('SC87_ABSENT_DECLARATION_RETAINS_SAME_PATH_OUTPUT_BYTES_AND_PREFIX_AUDIT',
        first.status === 0 && again.status === 0 && files.length > 0 && parity.stableEqual && extended !== null &&
          unprefixedNames(extended.rig, extended.motion, ['a'], true, [], ['idle']).length === 0 &&
          separate !== null && unprefixedNames(separate.rig, separate.motion, ['a'], true, [], ['take']).length === 0,
        `legacy ${cliDiagnosis(first)} / ${cliDiagnosis(again)}; baseline ${diagnosis(baselineResult)}; files ${files.length}; raw equal ${parity.rawEqual}; stable equal ${parity.stableEqual}; differences ${JSON.stringify(parity.differences)}`, why);
      const importedCollision = compose(body({ 'a:turn': sceneClip(2) }));
      say('SC88_SCENE_CLIP_CANNOT_REPLACE_IMPORTED_ANIMATION',
        has(importedCollision.err, 'SCENE_ANIMATION_NAME_FREE', 'a:turn') && separate !== null,
        `imported collision ${diagnosis(importedCollision)}; separate companion ${diagnosis(separateResult)}`, why);
      const delayed = { duration: 2, loop: false, tracks: [{ bone: 'plate', property: 'translatex', keys: [{ t: 0.5, v: [3] }, { t: 2, v: [3] }] }] };
      const delayedRun = runRed('delayed-start', { take: delayed });
      say('SC89_CLOSURE_READS_POSES_BEFORE_FIRST_KEY_AND_LOOP_FALSE_DOES_NOT_BYPASS',
        delayedRun.status === 1 && delayedRun.empty && delayedRun.out.includes('SCENE_ANIMATION_LOOP_CLOSES') && green.status === 0,
        `equal raw key values; delayed-start ${cliDiagnosis(delayedRun)}; no emission ${delayedRun.empty}; positive ${green.status}`, why);
      const authoringClips = readFileSync(join(ROOT, 'docs/AUTHORING.md'), 'utf8');
      const stabilityClips = readFileSync(join(ROOT, 'docs/STABILITY.md'), 'utf8');
      say('SC90_AUTHORING_AND_STABILITY_PROMISE_GENERATED_NAMES_WITH_MAJOR_RENAME',
        [authoringClips, stabilityClips].every(text => ['<id>:yaw_dial', '<id>:pitch_dial', '<id>:<turn.body.slider>', '<id>:body_yaw_dial', 'SCENE_DIAL_KEY_RANGE', 'SCENE_ANIMATION_LOOP_CLOSES'].every(token => text.includes(token)) && /renaming[\s\S]{0,60}major/.test(text)),
        'both feature rows describe final names, declared bounds and posed closure', why);
      const unreadable = modelText === null ? [] : sceneClipLoopProblems(modelText, { absent_animation: sceneClip(2) });
      say('SC91_UNREADABLE_CORE_POSE_REFUSES_BY_NAME_WITH_READABLE_COMPANION',
        unreadable.some(p => p.code === 'SCENE_ANIMATION_POSE_READABLE' && p.detail.includes('absent_animation')) &&
          modelText !== null && sceneClipLoopProblems(modelText, { take: sceneClip(4) }).length === 0,
        `unreadable ${unreadable.map(p => p.code).join(',')}; readable model ${modelText !== null}`, why);
      const idlePoses = modelText === null ? [] : poseRawAnimation(sceneKeyedModel(modelText).doc, 'idle', [1, 1]);
      const idleBone = (i: number, name: string) => idlePoses[i]?.bones.find(b => b.name === name);
      const idleAngle = (i: number, name: string) => {
        const b = idleBone(i, name); return b === undefined ? NaN : Math.atan2(b.c, b.a) * 180 / Math.PI;
      };
      say('SC92_EXTENDED_IDLE_POSES_MATCH_AUTHORED_PLATE_AND_DIAL_KEYS',
        idlePoses.length === 3 && [0, 1, 2].every(i =>
          close(idleBone(i, 'plate')?.worldX ?? NaN, [-3, 3, -3][i]) &&
          close(idleAngle(i, 'a:yaw_dial'), [-4, 4, -4][i]) && close(idleAngle(i, 'a:body_yaw_dial'), [-2, 2, -2][i])) &&
          idlePoses.map(p => p.animationTime).join(',') === '0,1,2',
        `idle samples ${idlePoses.map(p => p.animationTime)}; authored duration ${authored.duration}`, why);
      const deriveDial = (withValue: boolean) => ({ duration: 2, tracks: [{ bone: 'a:yaw_dial', property: 'rotate', keys: [0, 2].map(t => ({
        t, ...(withValue ? { v: [0] } : {}), derive: { kind: 'yaw', degrees: 90, depth: 100 },
      })) }] });
      const derivedDials = [false, true].map(withValue => compose(body({ take: deriveDial(withValue) })));
      say('SC93_DIAL_DERIVE_IS_NAMED_UNSUPPORTED_EVEN_WITH_IN_RANGE_RAW_VALUE',
        derivedDials.every(r => has(r.err, 'SCENE_DIAL_KEY_DECLARED', 'a:yaw_dial') && has(r.err, 'SCENE_DIAL_KEY_DECLARED', 'explicit numeric v')) && separate !== null,
        `derive alone / derive plus v: ${derivedDials.map(r => codes(r.err)).join('; ')}; numeric companion ${separate !== null}`, why);
      const groupedDial = (value: number, derive = false) => {
        if (baseline === null) return null;
        const candidate = structuredClone(baseline);
        candidate.motion.groups['a:scene_dials'] = ['a:yaw_dial'];
        return refusals(() => mergeSceneAnimations(candidate.rig, candidate.motion, readSceneAnimations({ take: { duration: 2, tracks: [{
          group: 'a:scene_dials', property: 'rotate', keys: [0, 2].map(t => ({ t, v: { 'a:yaw_dial': [value] },
            ...(derive ? { derive: { kind: 'yaw', degrees: 90, depth: { 'a:yaw_dial': 100 } } } : {}),
          })),
        }] } }, 'synthetic scene')));
      };
      const yawBounds = limits.find(c => c.bone === 'a:yaw_dial');
      const groupRed = yawBounds === undefined ? null : groupedDial((yawBounds.max as number) + 1);
      const groupGreen = yawBounds === undefined ? null : groupedDial(yawBounds.max as number);
      say('SC94_KNOWN_DIAL_GROUP_CHECKS_MEMBER_RANGE_AND_REFUSES_DERIVE_WITH_POSITIVE',
        baseline !== null && yawBounds !== undefined && groupGreen === null && has(groupRed, 'SCENE_DIAL_KEY_RANGE', 'a:yaw_dial') &&
          has(groupedDial(0, true), 'SCENE_DIAL_KEY_DECLARED', 'a:yaw_dial'),
        `group range ${codes(groupRed)}; numeric ${codes(groupGreen)}; derived ${codes(groupedDial(0, true))}`, why);

      const groupMisses = ['constructor', 'toString', '__proto__', 'absent_group'].map(group => ({ group, result: compose(body({ take: { duration: 2, tracks: [{
        group, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 2, v: [0] }],
      }] } })) }));
      say('SC95_INHERITED_AND_UNKNOWN_GROUP_NAMES_REFUSE_WITH_CORE_CODE',
        groupMisses.every(({ group, result }) => has(result.err, 'CE_COMPILE_ANIMATION_GROUP_UNKNOWN', `unknown group "${group}"`)) &&
          baseline !== null && groupGreen === null,
        `misses ${groupMisses.map(({ group, result }) => `${group}:${codes(result.err)}`).join('; ')}; own group numeric ${codes(groupGreen)}`, why);
      const channels = [
        ['rotate', 'rotate', 0, 1], ['x', 'translatex', 0, 1], ['x', 'translate', 0, 2],
        ['y', 'translatey', 0, 1], ['y', 'translate', 1, 2],
        ['scaleX', 'scalex', 0, 1], ['scaleX', 'scale', 0, 2],
        ['scaleY', 'scaley', 0, 1], ['scaleY', 'scale', 1, 2],
        ['shearY', 'sheary', 0, 1], ['shearY', 'shear', 1, 2],
      ] as const;
      const channelReadings = channels.map(([source, property, channel, width]) => {
        const probe = (value: number, derive = false) => {
          if (baseline === null) return null;
          const candidate = structuredClone(baseline);
          candidate.rig.constraints ??= [];
          candidate.rig.constraints.push({ type: 'slider', name: 'a:range_probe', bone: 'a:yaw_dial', property: source, from: -2, max: 2, animation: 'a:turn', local: true });
          const values = Array.from({ length: width }, (_, i) => i === channel ? value : 99);
          return refusals(() => mergeSceneAnimations(candidate.rig, candidate.motion, readSceneAnimations({ take: { duration: 2, tracks: [{
            bone: 'a:yaw_dial', property, keys: [0, 2].map(t => ({ t, v: values, ...(derive ? { derive: { kind: 'yaw', degrees: 90, depth: 100 } } : {}) })),
          }] } }, 'synthetic scene')));
        };
        const low = probe(-2), high = probe(2), below = probe(-3), above = probe(3), derived = probe(0, true);
        return { source, property, channel, ok: baseline !== null && low === null && high === null &&
          has(below, 'SCENE_DIAL_KEY_RANGE', 'value -3 is outside declared range [-2, 2]') &&
          has(above, 'SCENE_DIAL_KEY_RANGE', 'value 3 is outside declared range [-2, 2]') &&
          has(derived, 'SCENE_DIAL_KEY_DECLARED', 'a:range_probe') };
      });
      say('SC96_ALL_SLIDER_INPUT_CHANNELS_CHECK_OWN_BOUNDS_AND_REFUSE_DERIVE',
        channelReadings.every(r => r.ok), channelReadings.map(r => `${r.source}/${r.property}[${r.channel}]:${r.ok}`).join('; '), why);
      let emptyClips: ReturnType<typeof readSceneAnimations> | undefined;
      let numericClips: ReturnType<typeof readSceneAnimations> | undefined;
      const emptyWrapper = refusals(() => { emptyClips = readSceneAnimations({}, 'empty scene'); });
      const numericWrapper = refusals(() => { numericClips = readSceneAnimations({ take: sceneClip(2) }, 'numeric scene'); });
      const missingDurationWrapper = refusals(() => readSceneAnimations({ take: { tracks: [] } }, 'missing-duration scene'));
      say('SC101_SCENE_WRAPPER_SUPPLIES_CORE_TABLES_AND_MISSING_DURATION_NAMES_ITS_OWN_FIELD',
        emptyWrapper === null && emptyClips !== undefined && Object.keys(emptyClips).length === 0 && numericWrapper === null && numericClips?.take.duration === 2 &&
          missingDurationWrapper !== null && missingDurationWrapper.problems.some(p => p.code === 'CE_MOTION_FIELD_SHAPE' && p.detail.includes('animations."take".duration') && !p.detail.includes('`easings`')),
        `empty ${codes(emptyWrapper)}; numeric ${codes(numericWrapper)}; missing duration ${missingDurationWrapper?.problems.map(problemLine).join(' | ')}`, why);
      const badNarrowDir = writeSceneClipBuild(join(dir, 'bad-narrowing'));
      const badNarrowMotionPath = join(badNarrowDir, 'rig', 'motion.json');
      const badNarrowMotion = JSON.parse(readFileSync(badNarrowMotionPath, 'utf8')) as { animations: Record<string, { deform: Array<{ keys: Array<{ t: number; vertices?: number[]; transform?: { kind: string; degrees: number; depth: boolean; narrowing: unknown } }> }> }> };
      const idleDeform = badNarrowMotion.animations.idle.deform[0];
      const originalDeform = badNarrowMotion.animations.turn.deform[0];
      const retainedOffsets = idleDeform.keys[1].vertices;
      const authoredDeform = retainedOffsets !== undefined && retainedOffsets.some(value => value !== 0) &&
        originalDeform.keys.some(key => JSON.stringify(key.vertices) === JSON.stringify(retainedOffsets)) &&
        [idleDeform.keys[0], idleDeform.keys[2]].every(key => Object.keys(key).length === 1 && key.transform === undefined);
      idleDeform.keys[0].transform = { kind: 'yaw', degrees: 0, depth: true, narrowing: 0 };
      writeFileSync(badNarrowMotionPath, rigJsonText(badNarrowMotion));
      const badNarrow = compose(body(undefined, badNarrowDir));
      say('SC102_CLIP_FIXTURE_RETAINS_AUTHORED_OFFSETS_AND_PLANTED_NARROWING_NUMBER_IS_FULLY_NAMED',
        authoredDeform && baselineResult.err === null && baseline !== null && green.status === 0 && has(badNarrow.err, 'SCENE_BUILD_FIELD_KNOWN', 'motion.json animations.idle.deform[0].keys[0].transform.narrowing') &&
          has(badNarrow.err, 'SCENE_BUILD_FIELD_KNOWN', 'is 0; a boolean is required'),
        `authored offsets ${authoredDeform}; positive baseline ${diagnosis(baselineResult)}; positive gate ${cliDiagnosis(green)}; numeric plant ${diagnosis(badNarrow)}`, why);
      const parityBytes = (start: string, finish: string, digest = 'synthetic') => new Map([
        ['rig/rig.json', new TextEncoder().encode('{"stable":true}')],
        ['check/build/run.json', new TextEncoder().encode(JSON.stringify({ started_at: start, finished_at: finish, inputs: [{ sha256: digest }] }))],
      ]);
      const firstClock = parityBytes('2000-01-01T00:00:00.000Z', '2000-01-01T00:00:01.000Z');
      const nextClock = parityBytes('2000-01-01T00:00:02.000Z', '2000-01-01T00:00:03.000Z');
      const clockComparison = compareSceneBytes(firstClock, nextClock);
      const changedDigest = compareSceneBytes(firstClock, parityBytes('2000-01-01T00:00:02.000Z', '2000-01-01T00:00:03.000Z', 'changed'));
      const changedRig = new Map(nextClock); changedRig.set('rig/rig.json', new TextEncoder().encode('{"stable":false}'));
      const missingRig = new Map(nextClock); missingRig.delete('rig/rig.json');
      // The same field names in another run.json remain ordinary output bytes.
      const otherClockBefore = new Map(firstClock), otherClockAfter = new Map(firstClock);
      otherClockBefore.set('check/run.json', new TextEncoder().encode(JSON.stringify({ started_at: '2000-01-01T00:00:00.000Z', finished_at: '2000-01-01T00:00:01.000Z' })));
      otherClockAfter.set('check/run.json', new TextEncoder().encode(JSON.stringify({ started_at: '2000-01-01T00:00:02.000Z', finished_at: '2000-01-01T00:00:03.000Z' })));
      const otherFileClock = compareSceneBytes(otherClockBefore, otherClockAfter);
      const windowsPaths = (files: ReadonlyMap<string, Uint8Array>) => new Map([...files].map(([path, bytes]) => [path.replaceAll('/', '\\'), bytes]));
      const windowsClock = compareSceneBytes(windowsPaths(firstClock), windowsPaths(nextClock));
      const windowsDigest = compareSceneBytes(windowsPaths(firstClock), windowsPaths(parityBytes('2000-01-01T00:00:02.000Z', '2000-01-01T00:00:03.000Z', 'changed')));
      const windowsRig = compareSceneBytes(windowsPaths(firstClock), windowsPaths(changedRig));
      const windowsMissing = compareSceneBytes(windowsPaths(firstClock), windowsPaths(missingRig));
      const idleRenderPath = 'check/idle_frames/render-run.json';
      const renderBytes = (path: string, started_at: string, sha256 = 'synthetic', spec = 'rigc-run/2') => new Map([
        [path, Buffer.from(JSON.stringify({ spec, started_at, finished_at: started_at, outputs: [{ path: 'frames.json', sha256 }] }))],
      ]);
      const firstRender = renderBytes(idleRenderPath, '2000-01-01T00:00:00.000Z');
      const nextRender = renderBytes(idleRenderPath, '2000-01-01T00:00:01.000Z');
      const renderClock = compareSceneBytes(windowsPaths(firstRender), windowsPaths(nextRender));
      const renderPlants = [
        compareSceneBytes(firstRender, new Map()),
        compareSceneBytes(firstRender, renderBytes(idleRenderPath, '2000-01-01T00:00:01.000Z', 'changed')),
        compareSceneBytes(firstRender, renderBytes(idleRenderPath, '2000-01-01T00:00:01.000Z', 'synthetic', 'foreign/1')),
        compareSceneBytes(renderBytes('rig/render-run.json', '2000-01-01T00:00:00.000Z'), renderBytes('rig/render-run.json', '2000-01-01T00:00:01.000Z')),
      ];
      const outsideReceipt = ['check\\run.json', 'other\\check\\build\\run.json', '/check/build/run.json', 'check/build/../build/run.json'].map(path => {
        const before = new Map([[path, firstClock.get('check/build/run.json')!]]);
        const after = new Map([[path, nextClock.get('check/build/run.json')!]]);
        const comparison = compareSceneBytes(before, after);
        return !comparison.rawEqual && !comparison.stableEqual && comparison.differences.length === 1 && comparison.differences[0].path === path && !comparison.differences[0].clockOnly;
      });
      say('SC103_STABLE_PARITY_REPORTS_RAW_CLOCK_DIFFERENCES_AND_REFUSES_OTHER_CHANGES',
        !clockComparison.rawEqual && clockComparison.stableEqual && clockComparison.differences.length === 1 && clockComparison.differences[0].fields.join(',') === 'finished_at,started_at' &&
          !changedDigest.stableEqual && !compareSceneBytes(firstClock, changedRig).stableEqual && !compareSceneBytes(firstClock, missingRig).stableEqual &&
          !otherFileClock.rawEqual && !otherFileClock.stableEqual && otherFileClock.differences.length === 1 &&
          otherFileClock.differences[0].path === 'check/run.json' && !otherFileClock.differences[0].clockOnly &&
          !windowsClock.rawEqual && windowsClock.stableEqual && windowsClock.differences.length === 1 && windowsClock.differences[0].clockOnly &&
          windowsClock.differences[0].path === 'check\\build\\run.json' && windowsClock.differences[0].fields.join(',') === 'finished_at,started_at' &&
          !windowsDigest.rawEqual && !windowsDigest.stableEqual && !windowsRig.rawEqual && !windowsRig.stableEqual &&
          !windowsMissing.rawEqual && !windowsMissing.stableEqual && outsideReceipt.every(Boolean) &&
          !renderClock.rawEqual && renderClock.stableEqual && renderClock.differences[0]?.fields.join(',') === 'finished_at,started_at' &&
          renderPlants.every(result => !result.rawEqual && !result.stableEqual),
        `clock-only ${JSON.stringify(clockComparison)}; changed inputs accepted ${changedDigest.stableEqual}; other-file timestamps ${JSON.stringify(otherFileClock)}; Windows clocks ${JSON.stringify(windowsClock)}; Windows digest/rig/missing accepted ${[windowsDigest, windowsRig, windowsMissing].map(result => result.stableEqual)}; outside receipt refused ${outsideReceipt}; ` +
        `idle render clocks ${JSON.stringify(renderClock)}; missing, digest, spec and out-of-scope render plants accepted ${renderPlants.map(result => result.stableEqual)}`, why);


      // SC130..SC136: #1358 loop diagnostics; SC137..SC139 belong to the dial controls.
      {
        const why = 'issue #1358: exact endpoint equality, first differing object/channel, hand-computed values and geometry fallback';
        // Reuse the already gated synthetic scene. Only its throwaway take timeline changes;
        // With keyed y fixed at zero, plate world x equals its keyed x; no trigonometric cross-term enters.
        const probe = (patch: Record<string, unknown>) => {
          if (modelText === null) return { problems: [] as Problem[], poses: [] as ReturnType<typeof poseRawAnimation>, text: '' };
          const raw = JSON.parse(modelText) as { animations: Array<Record<string, unknown>> };
          const take = raw.animations.find(a => a.name === 'take');
          if (take === undefined) throw new Error('loop control requires the gated take animation');
          Object.assign(take, { duration: 2, bones: [], slots: [], attachments: [], drawOrder: [], events: [],
            constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, ...patch });
          const text = JSON.stringify(raw);
          return { problems: sceneClipLoopProblems(text, { take: sceneClip(2) }),
            poses: poseRawAnimation(sceneKeyedModel(text).doc, 'take', [2]), text };
        };
        const boneTrack = (name: string, x0: number, x1: number, y0 = 0, y1 = 0) => ({ name, timelines: [{ name: 'translate',
          keys: [{ time: 0, x: x0, y: y0 }, { time: 2, x: x1, y: y1 }] }] });
        const expected = (object: string, channel: string, start: string, end: string) =>
          `${object} channel ${channel}: start ${start} at t=0; end ${end} at t=2; tolerance 0 (exact equality)`;
        const names = (result: ReturnType<typeof probe>, detail: string): boolean => result.problems.length === 1 &&
          result.problems[0].code === 'SCENE_ANIMATION_LOOP_CLOSES' && result.problems[0].object === 'scene.animations.take' &&
          result.problems[0].detail.startsWith(`${detail}; identical posed endpoint values with physics omitted are required (physics omitted: `) &&
          result.problems[0].detail.endsWith('; physics-on frames not measured)');
        const summary = (result: ReturnType<typeof probe>) => result.problems.map(problemLine).join(' | ') || 'no refusal';
        const sameBonesAndSlots = (result: ReturnType<typeof probe>): boolean => result.poses.length === 2 &&
          JSON.stringify(result.poses[0].bones) === JSON.stringify(result.poses[1].bones) &&
          JSON.stringify(result.poses[0].slots) === JSON.stringify(result.poses[1].slots);
        const closed = probe({ bones: [boneTrack('plate', 2, 2)] });
        const x = probe({ bones: [boneTrack('plate', 2, 5)] });
        say('SC130_LOOP_NAMES_BONE_WORLD_X_START_END_AND_EXACT_TOLERANCE',
          names(x, expected('bone "plate"', 'worldX', '2', '5')) && closed.poses.length === 2 && closed.problems.length === 0,
          `${summary(x)}; equal endpoint companion ${summary(closed)}`, why);
        const negativeX = probe({ bones: [boneTrack('plate', -2, 7)] });
        say('SC131_LOOP_NAMES_WORLD_X_WITH_HAND_COMPUTED_NEGATIVE_START',
          names(negativeX, expected('bone "plate"', 'worldX', '-2', '7')) && closed.problems.length === 0,
          summary(negativeX), why);
        const alpha = probe({ slots: [{ name: 'plate', timelines: [{ name: 'alpha',
          keys: [{ time: 0, value: 1 }, { time: 2, value: 0.25 }] }] }] });
        say('SC132_LOOP_NAMES_SLOT_ALPHA_WITH_HAND_COMPUTED_FRACTION',
          names(alpha, expected('slot "plate"', 'a', '1', '0.25')) && closed.poses.length === 2 && closed.problems.length === 0,
          summary(alpha), why);
        const attachment = probe({ slots: [{ name: 'plate', timelines: [{ name: 'attachment',
          keys: [{ time: 0, name: 'plate' }, { time: 2, name: null }] }] }] });
        say('SC133_LOOP_NAMES_SLOT_ATTACHMENT_AND_NULL_WITH_EXACT_EQUALITY',
          names(attachment, expected('slot "plate"', 'attachment', '"plate"', 'null')) && closed.poses.length === 2 && closed.problems.length === 0,
          summary(attachment), why);
        // Move the first slot one place: [plate, a:hair_back, ...] -> [a:hair_back, plate, ...].
        // No bone or slot channel changes; drawOrder must still refuse with its actual first cell.
        const order = probe({ drawOrder: [{ time: 0 }, { time: 2, offsets: [{ slot: 'plate', offset: 1 }] }] });
        say('SC134_LOOP_FALLBACK_NAMES_DRAW_ORDER_WHEN_BONES_AND_SLOTS_MATCH',
          sameBonesAndSlots(order) && names(order, expected('slot "plate"', 'drawOrder[0]', '"plate"', '"a:hair_back"')) &&
            closed.poses.length === 2 && closed.problems.length === 0,
          `${summary(order)}; bones and slots equal ${sameBonesAndSlots(order)}`, why);
        const both = [
          probe({ bones: [boneTrack('plate', 2, 5)], slots: [{ name: 'plate', timelines: [{ name: 'alpha', keys: [{ time: 0, value: 1 }, { time: 2, value: 0.25 }] }] }] }),
          probe({ slots: [{ name: 'plate', timelines: [{ name: 'alpha', keys: [{ time: 0, value: 1 }, { time: 2, value: 0.25 }] }] }], bones: [boneTrack('plate', 2, 5)] }),
        ];
        say('SC135_LOOP_FIRST_DIFFERENCE_IS_DETERMINISTIC_ACROSS_TIMELINE_FIELD_ORDER',
          both.every(r => names(r, expected('bone "plate"', 'worldX', '2', '5'))) &&
            JSON.stringify(both[0].problems) === JSON.stringify(both[1].problems) &&
            JSON.stringify(sceneClipLoopProblems(x.text, { take: sceneClip(2) })) === JSON.stringify(x.problems),
          both.map(summary).join(' | '), why);
        // 2^-20 is exactly representable in float32 and float64; it must never become an epsilon pass.
        const tiny = probe({ bones: [boneTrack('plate', 0, 2 ** -20)] });
        const note = 'numeric tolerance 0 (exact equality)';
        const stableLoopMessage = (text: string) => text.includes('Issue #1358') && text.includes('first differing bone or slot') && text.includes(note) && text.includes('physics-on frames');
        say('SC136_LOOP_REJECTS_EXACT_BINARY_TINY_DELTA_AND_DOCUMENTS_UNCHANGED_GATE',
          names(tiny, expected('bone "plate"', 'worldX', '0', JSON.stringify(2 ** -20))) &&
            closed.poses.length === 2 && closed.problems.length === 0 &&
            stableLoopMessage(stabilityClips) && !stableLoopMessage(stabilityClips.replace(note, 'numeric tolerance 1')) &&
            green.status === 0 && modelText !== null && readFileSync(modelFile, 'utf8') === modelText,
          `${summary(tiny)}; equal endpoint companion ${summary(closed)}; gated model file unchanged; tolerance note and planted relaxation checked`, why);
        const greenCheck = readJsonFile(join(out, 'check', 'check.json'));
        const greenPhys = Array.isArray(greenCheck?.loop_physics) ? greenCheck.loop_physics : [];
        const greenSkipped = isDriveRecord(greenCheck?.skipped) ? greenCheck.skipped : null;
        say('SC1590_COMPOSED_PHYSICS_SCENE_SKIPS_LOOP_BAR_AND_NAMES_UNMEASURED_FRAMES',
          green.status === 0 &&
            greenCheck?.PASS === true &&
            !('loop_seam' in greenCheck) &&
            !checkBarIs(greenCheck, 'loop', 'PASS') &&
            checkBarIs(greenCheck, 'loop', 'physics-omitted') &&
            greenCheck?.loop_max_diff === 0 &&
            greenPhys.length > 0 &&
            typeof greenSkipped?.loop === 'string' &&
            greenSkipped.loop.includes('physics-on idle frames not measured') &&
            green.out.includes('[check]   loop: SKIP — physics-on frames not measured'),
          JSON.stringify({ outcome: checkBarOutcomes(greenCheck).loop ?? null, skipped: greenSkipped?.loop ?? null, physics: greenPhys.length }),
          'issue #1590: compose on a physics character whose posed loop closes keeps PASS true while check reports loop SKIP (physics-omitted) and states that physics-on frames were not measured');
      }

    }

    // BEGIN named plate controls (#1345); also extracted unchanged for the narrow pool sample.
    {
      const why = 'issue #1345: explicit top-left canvas placement, per-layer alpha, exactly-once slots and emit only after the unchanged rigc gate';
      const alpha = (file: string, w: number, h: number): void => {
        const r = newRaster(w, h);
        r.data.fill(255); r.data[3] = 0;
        writeFileSync(join(dir, file), encodePngBytes(r));
      };
      writeFlatPlate(join(dir, 'oversize.png'), 120, 80, [48, 64, 80]);
      alpha('middle.png', 20, 14); alpha('front.png', 140, 90);
      const plates = [
        { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
        { name: 'middle', image: 'middle.png', provenance: 'observed', at: [40, 18] },
        { name: 'foreground', image: 'front.png', provenance: 'unknown', at: [-30, 4] },
      ];
      const named = (over: Record<string, unknown> = {}): Record<string, unknown> => {
        const body = two(); delete body.plate;
        return { ...body, plates, order: ['backdrop', 'plain', 'middle', 'reach', 'foreground'], ...over };
      };
      const result = compose(named());
      const C = result.ok;
      const expectedOrder = ['backdrop', 'plain:cloth', 'plain:eye', 'middle', 'reach:cloth', 'reach:eye', 'foreground'];
      const geometry = [[0, 30], [0, 35], [-10, 11]];
      const rightGeometry = (rig: RigSpec): boolean => plates.every((p, i) => {
        const bone = rig.bones.find(b => b.name === p.name);
        const att = rig.skins.default[p.name]?.[p.name] as RegionAttachment | undefined;
        return bone?.parent === 'root' && bone.x === 0 && bone.y === 0 && att?.x === geometry[i][0] && att.y === geometry[i][1];
      });
      const hashes = plates.map(p => createHash('sha256').update(readFileSync(join(dir, p.image))).digest('hex'));
      const out = join(dir, 'named-plates-out');
      const run = runCli(['compose', '--scene', scene(named()), '--out', out]);
      const sk = readJsonFile(join(out, 'check/build/skeleton.json'));
      const compiled = (sk?.slots as Array<{name: string}> | undefined)?.map(s => s.name) ?? [];
      const skin = (sk?.skins as Array<{attachments: Record<string, Record<string, {x?: number; y?: number; width: number; height: number}>>}> | undefined)?.[0]?.attachments;
      const sizes = [[120, 80], [20, 14], [140, 90]];
      const compiledGeometry = plates.every((p, i) => {
        const a = skin?.[p.name]?.[p.name];
        return a !== undefined && (a.x === undefined ? 0 : a.x) === geometry[i][0] && (a.y === undefined ? 0 : a.y) === geometry[i][1] && a.width === sizes[i][0] && a.height === sizes[i][1];
      });
      say('SC64_NAMED_PLATES_BEHIND_BETWEEN_FRONT_KEEP_HASHES_GEOMETRY_AND_GATE',
        C !== null && rightGeometry(C.rig) && C.rig.slots.map(s => s.name).join(',') === expectedOrder.join(',') &&
          run.status === 0 && compiled.join(',') === expectedOrder.join(',') && compiledGeometry &&
          C.report.plates?.every((p, i) => p.sha256 === hashes[i]) === true &&
          plates.every((_, i) => existsSync(join(out, 'rig/images', plateImageName(i))) && createHash('sha256').update(readFileSync(join(out, 'rig/images', plateImageName(i)))).digest('hex') === hashes[i]),
        `compose ${run.status}; compiled slots ${compiled.join(',')}; geometry ${compiledGeometry}; hashes ${hashes.join(',')}; ${sceneBarLines(run.out, join(out, 'check'))}`, why);
      const badAt = [undefined, null, [0], [0, 1, 2], [0.5, 0], [0, Infinity], ['0', 0]].map(at => compose(named({ plates: [{ ...plates[0], at }], order: ['backdrop', 'plain', 'reach'] })));
      const outside = compose(named({ plates: [{ ...plates[1], at: [-200, 300] }], order: ['plain', 'middle', 'reach'] }));
      const infinite = scene(named());
      writeFileSync(infinite, readFileSync(infinite, 'utf8').replace(/"at": \[\s*-10,\s*-10\s*\]/, '"at":[1e999,-10]'));
      const nonfinite = refusals(() => composeFromFiles(infinite));
      say('SC65_PLATE_AT_REQUIRES_FINITE_INTEGERS_WITH_NEGATIVE_OUTSIDE_ALLOWED',
        badAt.every(r => has(r.err, 'SCENE_PLATE_AT', 'scene.plates[0].at')) && has(nonfinite, 'SCENE_PLATE_AT') && outside.err === null,
        `${badAt.filter(r => has(r.err, 'SCENE_PLATE_AT')).length}/${badAt.length} invalid placements; overflow ${codes(nonfinite)}; outside ${codes(outside.err)}`, why);
      const duplicate = compose(named({ plates: [plates[0], plates[0]] }));
      const collisions = ['root', 'plate', 'idle', 'plain', 'plain:body', 'plain:cloth', 'plain:idle'].map(name => compose(named({ plates: [{ ...plates[0], name }], order: [name, 'plain', 'reach'] })));
      say('SC66_PLATE_NAMES_REFUSE_DUPLICATES_AND_CHARACTER_BONE_SLOT_ANIMATION_COLLISIONS',
        has(duplicate.err, 'SCENE_PLATE_NAME_UNIQUE') && collisions.every(r => has(r.err, 'SCENE_PLATE_NAME_FREE')),
        `duplicate ${codes(duplicate.err)}; ${collisions.filter(r => has(r.err, 'SCENE_PLATE_NAME_FREE')).length}/${collisions.length} reserved names refused`, why);
      const orders = [
        { order: ['backdrop', 'plain', 'middle', 'reach', 'foreground', 'middle'], code: 'SCENE_ORDER_ONCE' },
        { order: ['backdrop', 'plain', 'reach', 'foreground'], code: 'SCENE_ORDER_COMPLETE' },
        { order: ['backdrop', 'plain', 'middle', 'reach', 'foreground', 'ghost'], code: 'SCENE_ORDER_RESOLVES' },
        { order: ['backdrop', 'plain:cloth', 'plain:cloth', 'plain', 'middle', 'reach', 'foreground'], code: 'SCENE_ORDER_ONCE' },
        { order: ['backdrop', 'plain:cloth', 'middle', 'reach', 'foreground'], code: 'SCENE_ORDER_COMPLETE' },
        { order: ['backdrop', 'plain:ghost', 'plain', 'middle', 'reach', 'foreground'], code: 'SCENE_ORDER_RESOLVES' },
      ].map(p => ({ ...p, result: compose(named({ order: p.order })) }));
      const inter = compose(named({ order: ['backdrop', 'plain:cloth', 'middle', 'reach', 'plain', 'foreground'] }));
      say('SC67_PLATE_AND_CHARACTER_SLOTS_SHARE_EXACTLY_ONCE_ORDER_EXPANSION',
        orders.every(p => has(p.result.err, p.code)) && inter.ok?.rig.slots.map(s => s.name).join(',') === 'backdrop,plain:cloth,middle,reach:cloth,reach:eye,plain:eye,foreground',
        `${orders.filter(p => has(p.result.err, p.code)).length}/${orders.length} invalid orders; interleaved ${codes(inter.err)}`, why);
      const alphaMissing = compose(named({ plates: [{ ...plates[0], opaque_backdrop: undefined }], order: ['backdrop', 'plain', 'reach'] }));
      const alphaFalse = compose(named({ plates: [{ ...plates[0], opaque_backdrop: false }], order: ['backdrop', 'plain', 'reach'] }));
      const undeclared = { ...plates[0] }; delete (undeclared as Partial<typeof undeclared>).opaque_backdrop;
      const opaqueOut = join(dir, 'named-opaque-red');
      const opaque = runCli(['compose', '--scene', scene(named({ plates: [undeclared], order: ['backdrop', 'plain', 'reach'] })), '--out', opaqueOut]);
      say('SC68_ONLY_PER_LAYER_TRUE_DECLARATION_EXEMPTS_OPAQUE_PIXELS',
        C !== null && alphaMissing.err !== null && has(alphaFalse.err, 'SCENE_PLATE_ALPHA') && opaque.status === 1 && opaque.out.includes('SCENE_PLATE_ALPHA') && !existsSync(join(opaqueOut, 'rig')) && !existsSync(join(opaqueOut, 'scene.json')),
        `declared backdrop ${codes(result.err)}; false ${codes(alphaFalse.err)}; undeclared oversized exit ${opaque.status}, before emit ${!existsSync(join(opaqueOut, 'rig'))}`, why);
      const receipt = { file: 'oversize.png', sha256: hashes[0], from_sha256: '0'.repeat(64), editor: 'image editor' };
      const ledger = (editor_receipts: unknown): Record<string, unknown> => named({ plates: [{ ...plates[0], editor_receipts }], order: ['backdrop', 'plain', 'reach'] });
      const good = compose(ledger({ required: true, receipts: [receipt] }));
      const receiptFaults = [
        [ledger({ required: true, receipts: [] }), 'SCENE_EDITOR_RECEIPT_MISSING'],
        [ledger({ receipts: [{ ...receipt, sha256: '1'.repeat(64) }] }), 'SCENE_EDITOR_RECEIPT_SHA256'],
        [ledger({ receipts: [{ ...receipt, file: 'missing.png' }] }), 'SCENE_EDITOR_RECEIPT_FILE'],
        [ledger({ receipts: [{ ...receipt, editor: '' }] }), 'SCENE_EDITOR_RECEIPT'],
      ] as const;
      say('SC69_EVERY_NAMED_PLATE_VERIFIES_ITS_OWN_RECEIPT_LEDGER',
        good.err === null && receiptFaults.every(([body, code]) => has(compose(body).err, code, 'scene.plates[0]')),
        `matching ${codes(good.err)}; ${receiptFaults.length} ledger refusal variants`, why);
      const legacy = compose(two()).ok;
      const origin = compose(named({ plates: [{ ...plates[0], name: 'origin', image: 'plate.png', at: [0, 0] }], order: ['origin', 'plain', 'reach'] })).ok;
      const oldBone = legacy?.rig.bones.find(b => b.name === 'plate');
      const newBone = origin?.rig.bones.find(b => b.name === 'origin');
      const oldAtt = legacy?.rig.skins.default.plate.plate as RegionAttachment | undefined;
      const newAtt = origin?.rig.skins.default.origin.origin as RegionAttachment | undefined;
      say('SC70_NAMED_AT_ZERO_CANVAS_SIZE_EQUALS_LEGACY_BONE_AND_ATTACHMENT_NUMBERS',
        oldBone !== undefined && newBone !== undefined && oldBone.x === newBone.x && oldBone.y === newBone.y && oldBone.parent === newBone.parent && oldAtt !== undefined && newAtt !== undefined && oldAtt.x === newAtt.x && oldAtt.y === newAtt.y,
        `legacy bone ${JSON.stringify(oldBone)}, named ${JSON.stringify(newBone)}; attachment xy ${oldAtt?.x},${oldAtt?.y} vs ${newAtt?.x},${newAtt?.y}`, why);
      writeSceneBuild(join(dir, 'named-ungated'), 'reach', { rig: r => ((r.slots as Array<Record<string, unknown>>)[0].attachment = 'ghost') });
      const redOut = join(dir, 'named-gate-red');
      const red = runCli(['compose', '--scene', scene(named({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'named-ungated', offset: [50, 10] }] })), '--out', redOut]);
      say('SC71_NAMED_PLATES_NEVER_EMIT_AFTER_CORE_GATE_REFUSAL',
        red.status === 1 && red.out.includes('COMPOSE_RIGC_GREEN') && !existsSync(join(redOut, 'rig')) && !existsSync(join(redOut, 'scene.json')) && !existsSync(join(redOut, 'check')),
        `core refusal ${red.status}, emitted rig ${existsSync(join(redOut, 'rig'))}`, why);
      const shapes = [
        named({ plates: null }),
        named({ plates: [null] }),
        named({ plates: [{ ...plates[0], name: '' }] }),
        named({ plates: [{ ...plates[0], image: '' }] }),
        named({ plates: [{ ...plates[0], provenance: 'invented' }] }),
        named({ plates: [{ ...plates[0], opaque_backdrop: 'true' }] }),
        named({ plates: [{ ...plates[0], unknown: 1 }] }),
      ].map(body => compose(body));
      say('SC73_NAMED_PLATE_SHAPE_FIELDS_AND_UNKNOWN_KEYS_ARE_REFUSED', shapes.every(r => r.err !== null),
        `${shapes.filter(r => r.err !== null).length}/${shapes.length} malformed declarations refused`, why);
      writeSceneBuild(join(dir, 'image-collision'), 'plain');
      fs.copyFileSync(join(dir, 'image-collision/rig/images/cloth.png'), join(dir, 'image-collision/rig/images/0.png'));
      const collisionRig = readJsonAt(join(dir, 'image-collision/rig/rig.json')) as RigSpec;
      (collisionRig.skins.default.cloth.cloth as RegionAttachment).image = '0.png';
      writeFileSync(join(dir, 'image-collision/rig/rig.json'), rigJsonText(collisionRig));
      const imageCollision = compose(named({ characters: [{ id: 'scene-plate', build: 'image-collision', offset: [0, 20] }], order: ['backdrop', 'scene-plate', 'middle', 'foreground'] }));
      say('SC74_NAMED_PLATE_IMAGE_NAMESPACE_REFUSES_CHARACTER_FILE_COLLISION', has(imageCollision.err, 'SCENE_IMAGE_NAME_FREE', 'scene-plate.0.png'),
        `character image versus plate image ${codes(imageCollision.err)}`, why);
      const undersized = [[99, 60], [100, 59], [99, 59]].map(([w, h], i) => {
        const image = `small-backdrop-${i}.png`; writeFlatPlate(join(dir, image), w, h, [48, 64, 80]);
        return { w, h, result: compose(named({ plates: [{ ...plates[0], image }], order: ['backdrop', 'plain', 'reach'] })) };
      });
      const smallOut = join(dir, 'named-small-backdrop-red');
      const small = runCli(['compose', '--scene', scene(named({ plates: [{ ...plates[0], image: 'small-backdrop-0.png' }], order: ['backdrop', 'plain', 'reach'] })), '--out', smallOut]);
      const smallClear = compose(named({ plates: [{ ...plates[1], opaque_backdrop: true }], order: ['plain', 'middle', 'reach'] }));
      say('SC75_OPAQUE_BACKDROP_REQUIRES_BOTH_CORE_STAGE_DIMENSIONS_BEFORE_EMIT',
        undersized.every(p => has(p.result.err, 'SCENE_PLATE_BACKDROP_SIZE', `${p.w}x${p.h}`) && has(p.result.err, 'SCENE_PLATE_BACKDROP_SIZE', 'width >= 100 and height >= 60')) &&
          small.status === 1 && small.out.includes('SCENE_PLATE_BACKDROP_SIZE') && small.out.includes('backdrop') && !existsSync(join(smallOut, 'rig')) && !existsSync(join(smallOut, 'scene.json')) && smallClear.err === null,
        `${undersized.length} width/height floor plants; small opaque exit ${small.status}, before emit ${!existsSync(join(smallOut, 'rig'))}; transparent small backdrop ${codes(smallClear.err)}`, why);
      const totality = C === null ? ['no scene'] : unprefixedNames(C.rig, C.motion, ['plain', 'reach'], false, plates.map(p => p.name));
      const dropped = C === null ? [] : unprefixedNames(C.rig, C.motion, ['plain', 'reach'], false);
      say('SC72_PREFIX_TOTALITY_ADMITS_ONLY_DECLARED_PLATE_NAMES_AND_IMAGES', totality.length === 0 && dropped.some(s => s.includes('backdrop')),
        `declared ${totality.join(';') || 'none'}; omitted declaration ${dropped.length} misses`, why);
    }
    // END named plate controls (#1345).

    // Receipt checks use the public generated scene fixture, never artwork.
    const plateSha = createHash('sha256').update(readFileSync(join(dir, 'plate.png'))).digest('hex');
    const receipt = { file: 'plate.png', sha256: plateSha, from_sha256: '0'.repeat(64), editor: 'image editor' };
    const receipted = (ledger: unknown): Record<string, unknown> => two({ plate: { image: 'plate.png', provenance: 'generated', editor_receipts: ledger } });
    const missingOut = join(dir, 'receipt-missing');
    const missingReceipt = runCli(['compose', '--scene', scene(receipted({ required: true, receipts: [] })), '--out', missingOut]);
    say('SC47_A_REQUIRED_PLATE_RECEIPT_IS_REFUSED_BEFORE_WRITING',
      missingReceipt.status === 1 && missingReceipt.out.includes('SCENE_EDITOR_RECEIPT_MISSING') && missingReceipt.out.includes('scene.plate.image') && missingReceipt.out.includes('scene.plate.editor_receipts.required') && isDeepStrictEqual(entries(missingOut), [REFUSAL_FILE]),
      `exit ${missingReceipt.status}; missing named ${missingReceipt.out.includes('SCENE_EDITOR_RECEIPT_MISSING')}; output exists ${existsSync(missingOut)}`,
      'issue #966: required is opt-in, and a missing plate receipt must refuse before any output');
    const wrongOut = join(dir, 'receipt-wrong');
    const wrong = runCli(['compose', '--scene', scene(receipted({ receipts: [{ ...receipt, sha256: '1'.repeat(64) }] })), '--out', wrongOut]);
    say('SC48_A_PLATE_RECEIPT_HASH_MISMATCH_IS_REFUSED_WITHOUT_REQUIRED',
      wrong.status === 1 && wrong.out.includes('SCENE_EDITOR_RECEIPT_SHA256') && wrong.out.includes(plateSha) && wrong.out.includes('1'.repeat(64)) && isDeepStrictEqual(entries(wrongOut), [REFUSAL_FILE]),
      `exit ${wrong.status}; mismatch named ${wrong.out.includes('SCENE_EDITOR_RECEIPT_SHA256')}; output exists ${existsSync(wrongOut)}`,
      'issue #966: a declared receipt is verified even without required');
    const matching = compose(receipted({ required: true, receipts: [receipt] }));
    const undeclared = compose(two());
    // Compare the legacy composition payload; each input has its own path and raw-byte binding.
    const compositionPayload = (value: ReturnType<typeof composeFromFiles> | null): ComposedScene | null => {
      if (value === null) return null;
      const { runRecord: _runRecord, ...payload } = value;
      return { ...payload, report: { ...payload.report, scene: undeclared.ok?.report.scene ?? payload.report.scene } };
    };
    const receiptBytesEqual = rigJsonText(compositionPayload(matching.ok)) === rigJsonText(compositionPayload(undeclared.ok));
    const bindsSceneBytes = (binding: ComposeRun['scene']): boolean =>
      binding.sha256 === createHash('sha256').update(readFileSync(binding.path)).digest('hex');
    const matchingRecord = matching.ok?.runRecord, undeclaredRecord = undeclared.ok?.runRecord;
    const distinctSceneBinding = matchingRecord !== undefined && undeclaredRecord !== undefined &&
      matchingRecord.scene.path === matching.ok?.report.scene && undeclaredRecord.scene.path === undeclared.ok?.report.scene &&
      matchingRecord.scene.path !== undeclaredRecord.scene.path && matchingRecord.scene.sha256 !== undeclaredRecord.scene.sha256 &&
      bindsSceneBytes(matchingRecord.scene) && bindsSceneBytes(undeclaredRecord.scene) &&
      !bindsSceneBytes({ ...matchingRecord.scene, sha256: undeclaredRecord.scene.sha256 }) &&
      rigJsonText({ ...matchingRecord, scene: undeclaredRecord.scene }) === rigJsonText(undeclaredRecord);
    say('SC49_A_MATCHING_RECEIPT_PRESERVES_THE_UNDECLARED_COMPOSITION',
      matching.err === null && matching.ok !== null && undeclared.err === null && undeclared.ok !== null && receiptBytesEqual && distinctSceneBinding,
      `matching ${codes(matching.err)}; omitted ${codes(undeclared.err)}; legacy composed bytes equal ${receiptBytesEqual}; distinct exact scene binding ${distinctSceneBinding}`,
      'issue #966/#1348: receipt metadata preserves the legacy composition, while each distinct scene input binds its own exact path and bytes; swapping its hash is a planted miss');
    const malformedReceipts = [null, { receipts: [{ ...receipt, from_sha256: plateSha }] }, { required: 'true', receipts: [] }, { receipts: [{ ...receipt, editor: '' }] }, { receipts: [receipt, receipt] }, { receipts: [{ ...receipt, sha256: 'bad' }] }].map((ledger) => compose(receipted(ledger)));
    say('SC50_MALFORMED_PLATE_RECEIPTS_USE_THE_SHARED_SHAPE_CHECKER',
      malformedReceipts.every((r) => has(r.err, 'SCENE_EDITOR_RECEIPT', 'scene.plate.editor_receipts')),
      `${malformedReceipts.filter((r) => has(r.err, 'SCENE_EDITOR_RECEIPT')).length}/${malformedReceipts.length} malformed ledgers refused`,
      'issue #966: shape, hashes, changed source, nonempty editor and unique files follow the assemble reader');
    const absentReceipt = compose(receipted({ receipts: [{ ...receipt, file: 'absent.png' }] }));
    const wrongRequired = compose(receipted({ required: true, receipts: [{ ...receipt, sha256: '1'.repeat(64) }] }));
    say('SC51_ABSENT_RECEIPT_FILES_AND_REQUIRED_HASH_MISSES_ARE_NAMED',
      has(absentReceipt.err, 'SCENE_EDITOR_RECEIPT_FILE', 'absent.png') && has(wrongRequired.err, 'SCENE_EDITOR_RECEIPT_SHA256', plateSha) && has(wrongRequired.err, 'SCENE_EDITOR_RECEIPT_MISSING', plateSha),
      `absent ${codes(absentReceipt.err)}; required mismatch ${codes(wrongRequired.err)}`,
      'issue #966: verified receipts match by content, with all problems collected');

    const absentPath = join(dir, 'absent.png');
    const sceneFileProblem = absentReceipt.err?.problems.find((p) => p.code === 'SCENE_EDITOR_RECEIPT_FILE');
    const assembleFileProblem = readEditorReceipts({ receipts: [{ ...receipt, file: 'absent.png' }] }, join(dir, 'config.json')).problems;
    const expectedFileProblem = (code: string, location: string, owner: string): Problem => ({
      code,
      object: `${location}.receipts[0] (file "absent.png")`,
      detail: `names ${absentPath}, which is no such file; the edited image, its path relative to the ${owner}'s directory, is required`,
    });
    say('SC52_MISSING_RECEIPT_FILE_MESSAGES_NAME_THE_SCENE_OR_CONFIG_DIRECTORY_EXACTLY',
      JSON.stringify(sceneFileProblem) === JSON.stringify(expectedFileProblem('SCENE_EDITOR_RECEIPT_FILE', 'scene.plate.editor_receipts', 'scene file')) &&
        JSON.stringify(assembleFileProblem) === JSON.stringify([expectedFileProblem('ASSEMBLE_EDITOR_RECEIPT_FILE', 'config.assemble.editor_receipts', 'config')]),
      `scene directory named ${sceneFileProblem?.detail.includes("scene file's directory")}; assemble default text unchanged ${JSON.stringify(assembleFileProblem) === JSON.stringify([expectedFileProblem('ASSEMBLE_EDITOR_RECEIPT_FILE', 'config.assemble.editor_receipts', 'config')])}`,
      'issue #966: missing files name their declaring input directory, and the assemble diagnostic remains byte-identical');

    // ---- the file ---------------------------------------------------------
    const good = compose(two());
    const shape = compose({ ...two(), spec: 'spine-parts-scene/0', canvas: { width: 0, height: 60 }, plate: { image: 'plate.png', provenance: 'painted' }, characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'reach' }], order: 'plain', z: 1 });
    const shapeCodes = ['SCENE_SPEC', 'SCENE_FIELD_TYPE', 'SCENE_PLATE_PROVENANCE', 'SCENE_FIELD_PRESENT', 'SCENE_KEY_KNOWN'];
    say(
      'SC01_A_WELL_FORMED_SCENE_COMPOSES_AND_EVERY_SHAPE_FAULT_IS_NAMED_IN_ONE_REFUSAL',
      good.err === null && good.ok !== null && shape.err !== null && shapeCodes.every((c) => has(shape.err, c)) && has(shape.err, 'SCENE_FIELD_TYPE', 'scene.canvas.width') && has(shape.err, 'SCENE_FIELD_TYPE', 'scene.order') && has(shape.err, 'SCENE_FIELD_PRESENT', 'scene.characters[1].offset'),
      `the two-character scene: ${good.err === null ? 'composes' : codes(good.err)}; planted spec, canvas.width 0, provenance "painted", an offset left out, order a string and a key "z" -> ${shape.err?.problems.length ?? 0} problem(s) in one refusal: ${codes(shape.err)}`,
      "readers collect every problem and throw once: an agent that wrote six faults reads six lines from one run; an offset is never assumed (0, 0) when it is left out",
    );
    const ids = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'plain', build: 'reach', offset: [50, 10] }, { id: '', build: 'reach', offset: [0, 0] }, { id: 'a:b', build: 'reach', offset: [0, 0] }, { id: 'a/b', build: 'reach', offset: [0, 0] }] }));
    say(
      'SC02_AN_ID_REPEATED_EMPTY_OR_HOLDING_A_COLON_IS_REFUSED_BY_NAME',
      has(ids.err, 'SCENE_ID_UNIQUE', 'characters[1].id') && has(ids.err, 'SCENE_ID_FORM', 'characters[2].id') && has(ids.err, 'SCENE_ID_FORM', '"a:b" holds ":"') && has(ids.err, 'SCENE_ID_FORM', '"a/b" begins every image file'),
      codes(ids.err),
      "issue #74 §2: the id is the prefix that keeps a name to one character; repeated it names two, empty it names none, and with a colon \"a:b:x\" splits two ways; a \"/\" would put its images in a folder, where rigc keeps only the basename",
    );

    // ---- the builds ---------------------------------------------------------
    writeSceneBuild(join(dir, 'red'), 'reach', { pass: false });
    writeSceneBuild(join(dir, 'unchecked'), 'reach', { noCheck: true });
    const notGreen = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'red', build: 'red', offset: [50, 10] }, { id: 'unchecked', build: 'unchecked', offset: [50, 10] }, { id: 'gone', build: 'no-such-build', offset: [50, 10] }], order: ['plain', 'red', 'unchecked', 'gone'] }));
    say(
      'SC03_A_BUILD_WITHOUT_ITS_OWN_GREEN_CHECK_OR_ITS_FILES_IS_REFUSED',
      has(notGreen.err, 'SCENE_BUILD_GREEN', 'character "red"') && has(notGreen.err, 'SCENE_BUILD_PRESENT', 'unchecked/check/check.json') && has(notGreen.err, 'SCENE_BUILD_PRESENT', 'character "gone"') && !has(notGreen.err, 'SCENE_BUILD_GREEN', 'character "plain"'),
      codes(notGreen.err),
      "issue #74 §1: compose binds characters that already ran the single-character path to green; a list of PNGs, or a build whose own check failed, is not evidence that one did",
    );
    writeSceneBuild(join(dir, 'quarter'), 'reach', { rigScale: 0.25 });
    const scales = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'quarter', offset: [50, 10] }] }));
    say(
      'SC04_CHARACTERS_BUILT_AT_DIFFERENT_RIG_SCALES_ARE_REFUSED_NAMING_EACH',
      has(scales.err, 'SCENE_RIG_SCALE_AGREES', '"plain" 0.5, "reach" 0.25') && scales.err?.problems.length === 1,
      codes(scales.err) + ` — ${scales.err?.problems[0]?.detail.slice(0, 120) ?? ''}`,
      "an offset is canvas px and a character's rig px are canvas px at scale 1, so a second scale would be a scaling nobody declared; scaling a character in composition is not offered",
    );
    // The fixture's parts span rig [10, 10] to [26, 28] (fixtures/rig.ts). At offset [74, 32] that is [84, 42, 100, 60] on the 100x60 canvas: on its edge.
    const edge = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [74, 32] }, { id: 'reach', build: 'reach', offset: [-10, 10] }] }));
    const off = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [75, 32] }, { id: 'reach', build: 'reach', offset: [-11, 10] }] }));
    say(
      'SC05_A_CHARACTER_WHOSE_PLACED_PARTS_LEAVE_THE_CANVAS_IS_REFUSED_AND_ONE_ON_ITS_EDGE_IS_NOT',
      edge.err === null && has(off.err, 'SCENE_CHARACTER_INSIDE_CANVAS', '[85, 42, 101, 60]') && has(off.err, 'SCENE_CHARACTER_INSIDE_CANVAS', '[-1, 20, 15, 38]'),
      `parts at [84, 42, 100, 60] and [0, 20, 16, 38]: ${edge.err === null ? 'composes' : codes(edge.err)}; one px further each way -> ${codes(off.err)}`,
      "issue #74 §2: the bounds are the union of the character's part boxes, placed — computed by hand from fixtures/rig.ts — and x1, y1 exclusive, so a box ending on the canvas edge is inside",
    );
    runCanvasClipSceneControls(dir, legacyOut, say, deps);
    runPlacementPivotSceneControls(join(dir, 'placement-pivot'), say, deps);
    runSceneAddressControls(join(dir, 'scene-addresses'), say);
    runSceneOwnershipControls(join(dir, 'scene-ownership'), say, deps);
    runSceneSharedRootControl(join(dir, 'shared-root'), say, deps);
    runSceneRepeatControls(join(dir, 'idle-repeat'), say, deps);
    runClipStretchSceneControls(join(dir, 'clip-stretch'), say, deps);
    runSceneWindControls(join(dir, 'scene-wind'), say, deps);

    // ---- the order -----------------------------------------------------------
    const unresolved = compose(two({ order: ['plain', 'reach', 'ghost', 'plain:nose', 'ghost:cloth'] }));
    say(
      'SC06_AN_ORDER_ENTRY_NAMING_NO_CHARACTER_OR_NO_SLOT_IS_REFUSED',
      has(unresolved.err, 'SCENE_ORDER_RESOLVES', 'scene.order[2]') && has(unresolved.err, 'SCENE_ORDER_RESOLVES', 'has no slot "nose"') && has(unresolved.err, 'SCENE_ORDER_RESOLVES', 'id "ghost" names no character') && unresolved.err?.problems.length === 3,
      codes(unresolved.err),
      'everything resolves by name, and a miss is refused by name: an order entry is a character id or "<id>:<slot>", and either must exist',
    );
    const twiceId = compose(two({ order: ['plain', 'plain', 'reach'] }));
    const twiceSlot = compose(two({ order: ['plain:eye', 'plain:eye', 'plain', 'reach'] }));
    const missing = compose(two({ order: ['plain'] }));
    const allNamed = compose(two({ order: ['plain:cloth', 'plain:eye', 'reach'] }));
    const front = compose(two({ order: ['plain:eye', 'reach', 'plain'] }));
    const frontSlots = front.ok === null ? [] : (front.ok as ComposedScene).rig.slots.map((s) => s.name);
    say(
      'SC07_A_SLOT_NAMED_TWICE_OR_NEVER_IS_REFUSED_AND_AN_ID_DRAWS_ONLY_ITS_SLOTS_NOT_NAMED_ELSEWHERE',
      has(twiceId.err, 'SCENE_ORDER_ONCE', 'character "plain" again') &&
        has(twiceSlot.err, 'SCENE_ORDER_ONCE', 'slot "plain:eye" again') &&
        has(missing.err, 'SCENE_ORDER_COMPLETE', '"reach:cloth", "reach:eye"') &&
        allNamed.err === null &&
        frontSlots.join(',') === 'plate,plain:eye,reach:cloth,reach:eye,plain:cloth',
      `id twice -> ${codes(twiceId.err)}; slot twice -> ${codes(twiceSlot.err)}; reach never -> ${codes(missing.err)}; plain's two slots named and no "plain" -> ${allNamed.err === null ? 'composes' : codes(allNamed.err)}; ["plain:eye", "reach", "plain"] -> ${frontSlots.join(', ')}`,
      'issue #74 §1: every slot of every character is drawn exactly once, named explicitly or through its id; an id draws its remaining slots in its own order, which is what makes ["a", "b:arm_l", "b"] mean what it says',
    );

    // ---- names across characters -----------------------------------------------
    writeSceneBuild(join(dir, 'grabber'), 'plain', { rig: (r) => (r.constraints = [{ type: 'ik', name: 'grab', bones: ['hem0', 'hem1'], target: 'tgt' }, { type: 'transform', name: 'lost', bones: ['body'], source: 'nobody' }]) });
    const cross = compose(two({ characters: [{ id: 'plain', build: 'grabber', offset: [0, 20] }, { id: 'reach', build: 'reach', offset: [50, 10] }] }));
    say(
      'SC08_A_CONSTRAINT_NAMING_ANOTHER_CHARACTERS_BONE_WITHOUT_ITS_PREFIX_IS_REFUSED',
      has(cross.err, 'SCENE_NAME_PREFIXED', '"reach:tgt"') && has(cross.err, 'SCENE_NAME_RESOLVES', 'names the bone "nobody"') && good.err === null,
      `a build of "plain" whose ik follows "tgt" (only "reach" declares one) and whose transform reads "nobody" -> ${codes(cross.err)}; ${cross.err?.problems.find((p) => p.code === 'SCENE_NAME_PREFIXED')?.detail.slice(0, 140) ?? ''}`,
      "issue #74 §2: nothing resolves across characters without its prefix — prefixing a bare cross reference with its own character's id would turn it into a reference to a bone that character does not have, or worse, one it has under the same name",
    );
    const reqBare = join(dir, 'req-bare.json');
    const reqPrefixed = join(dir, 'req-prefixed.json');
    writeRequirements(reqBare, { requirements: [{ name: 'SWAY', kind: 'range', animation: 'idle', bone: 'body', lo_degrees: -1, hi_degrees: 1 }] });
    writeRequirements(reqPrefixed, { requirements: [{ name: 'SWAY', kind: 'range', animation: 'idle', bone: 'plain:body', lo_degrees: -1, hi_degrees: 1 }, { name: 'REACH', kind: 'follow', animation: 'idle', constraint: 'reach:reach', constraint_type: 'ik', bone: 'reach:hem0', property: 'rotate', fraction: 1, tolerance: 1, least_drive: 1 }] });
    const reqB = compose(two(), reqBare);
    const reqP = compose(two(), reqPrefixed);
    say(
      'SC09_A_REQUIREMENT_NAMING_A_BONE_WITHOUT_ITS_PREFIX_IS_REFUSED_AND_THE_PREFIXED_ONE_IS_NOT',
      has(reqB.err, 'SCENE_NAME_PREFIXED', '"plain:body" or "reach:body"') && reqP.err === null,
      `range on "body" -> ${codes(reqB.err)}; on "plain:body", and a follow of "reach:reach" on "reach:hem0" -> ${reqP.err === null ? 'composes' : codes(reqP.err)}`,
      'issue #74 §3: --requirements can name a:bone and b:bone (#93); a bare name both characters hold could mean either, so it is refused naming both rather than resolved to one',
    );
    const shortPlate = compose(two({ plate: { image: 'plate-short.png', provenance: 'generated' } }));
    const noPlate = compose(two({ plate: { image: 'nowhere.png', provenance: 'unknown' } }));
    say(
      'SC10_A_PLATE_NOT_THE_CANVAS_SIZE_OR_NOT_ON_DISK_IS_REFUSED',
      has(shortPlate.err, 'SCENE_PLATE_SIZE', 'is 100x59; the canvas\'s size, 100x60') && has(noPlate.err, 'SCENE_PLATE_PRESENT', 'nowhere.png'),
      `${codes(shortPlate.err)}; ${codes(noPlate.err)}`,
      'issue #74 §2: the plate is drawn at canvas (0, 0) and never scaled, so its size is the canvas or it is not the plate',
    );
    writeSceneBuild(join(dir, 'short'), 'reach', { motion: (m) => ((m.animations as { idle: { duration: number } }).idle.duration = 2) });
    const durations = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'short', offset: [50, 10] }] }));
    say(
      'SC11_IDLES_OF_DIFFERENT_DURATIONS_ARE_REFUSED_NAMING_EACH',
      has(durations.err, 'SCENE_DURATION_AGREES', '"plain" 4 s, "reach" 2 s'),
      codes(durations.err),
      'issue #74 §3: one idle holds every character\'s tracks; a shorter idle would hold or wrap at a time its author did not write',
    );
    writeSceneBuild(join(dir, 'odd'), 'reach', { rig: (r) => ((r.bones as Array<Record<string, unknown>>)[1].scaleX = 2), motion: (m) => (m.physics = {}) });
    const odd = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'odd', offset: [50, 10] }] }));
    say(
      'SC12_A_KEY_IN_A_BUILDS_RIG_OR_MOTION_COMPOSE_DOES_NOT_KNOW_IS_REFUSED',
      has(odd.err, 'SCENE_BUILD_FIELD_KNOWN', 'bones[1].scaleX') && has(odd.err, 'SCENE_BUILD_FIELD_KNOWN', 'motion.json.physics'),
      codes(odd.err),
      'a key nobody prefixes could name a bone of the wrong character after composition; compose reads what build writes, and a rig written by something else is check\'s to measure (#77), not compose\'s to merge',
    );
    // "x" with an image "y.cloth.png" and "x.y" with "cloth.png" both compose to "x.y.cloth.png".
    writeSceneBuild(join(dir, 'dotted'), 'plain', { rig: (r) => (((r.skins as { default: Record<string, Record<string, { image: string }>> }).default.cloth.cloth.image = 'y.cloth.png')) });
    cpSync(join(dir, 'dotted', 'rig', 'images', 'cloth.png'), join(dir, 'dotted', 'rig', 'images', 'y.cloth.png'));
    const clash = compose(two({ characters: [{ id: 'x', build: 'dotted', offset: [0, 20] }, { id: 'x.y', build: 'plain', offset: [50, 10] }], order: ['x', 'x.y'] }));
    say(
      'SC13_TWO_IMAGES_THAT_COMPOSE_TO_ONE_FILE_NAME_ARE_REFUSED',
      has(clash.err, 'SCENE_IMAGE_NAME_FREE', '"x.y.cloth.png"'),
      codes(clash.err),
      "rig-c names an atlas region by its PNG's basename and refuses a repeat; an image is <id>.<file> because a region name cannot hold \":\", and the one collision that rule allows is named rather than aliased",
    );
    const many = compose(two({ plate: { image: 'plate-short.png', provenance: 'generated' }, characters: [{ id: 'plain', build: 'plain', offset: [75, 20] }, { id: 'reach', build: 'quarter', offset: [50, 10] }, { id: 'reach2', build: 'short', offset: [50, 10] }], order: ['plain', 'reach', 'nobody'] }));
    const manyCodes = ['SCENE_PLATE_SIZE', 'SCENE_RIG_SCALE_AGREES', 'SCENE_DURATION_AGREES', 'SCENE_CHARACTER_INSIDE_CANVAS', 'SCENE_ORDER_RESOLVES', 'SCENE_ORDER_COMPLETE'];
    say(
      'SC14_EVERY_PROBLEM_OF_ONE_SCENE_IS_NAMED_IN_ONE_REFUSAL',
      manyCodes.every((c) => has(many.err, c)),
      `${many.err?.problems.length ?? 0} problem(s): ${many.err?.problems.map((p) => p.code).join(', ') ?? 'none'}`,
      'issue #74 §2, last sentence: every problem is collected and refused at once',
    );

    // ---- what is composed ------------------------------------------------------
    const order = ['plain:cloth', 'reach:cloth', 'plain', 'reach'];
    const inter = compose(two({ order }));
    const C = inter.ok as ComposedScene | null;
    const left = C === null ? ['not composed'] : unprefixedNames(C.rig, C.motion, ['plain', 'reach'], true);
    const planted = C === null ? [] : unprefixedNames({ ...C.rig, skins: { default: { ...C.rig.skins.default, 'reach:cloth': { 'reach:cloth': { ...(C.rig.skins.default['reach:cloth']['reach:cloth'] as MeshAttachment), weights: [[{ bone: 'hem0', x: 0, y: 0, weight: 1 }]] } } } } }, { ...C.motion, groups: { ...C.motion.groups, 'reach:eyes': ['eye'] } }, ['plain', 'reach'], true);
    const kinds = C === null ? '' : `${C.rig.bones.length} bones, ${C.rig.slots.length} slots, ${(C.rig.constraints ?? []).length} constraint(s), ${(C.rig.invariants?.detached ?? []).length} detached rule(s), ${Object.keys(C.motion.groups).length} group(s), ${Object.keys(C.motion.easings).length} easing(s), ${C.motion.animations.idle.tracks.length} track(s)`;
    say(
      'SC15_EVERY_NAME_THE_COMPOSED_RIG_HOLDS_IS_PREFIXED_BUT_ROOT_AND_THE_PLATE',
      C !== null && left.length === 0 && planted.some((l) => l.includes('weight bone "hem0"')) && planted.some((l) => l.includes('group reach:eyes member "eye"')) && C.rig.invariants?.idleDrivesMeshes !== undefined,
      `${kinds}: unprefixed ${left.length === 0 ? 'none' : left.join('; ')}; planted, a weight on bare "hem0" and a group member bare "eye" -> ${planted.join('; ') || 'not named'}`,
      'prefixing is total: bones, slots, attachments, weights, constraints and their bones, invariants.detached, groups, easings and every track — the grep is unprefixedNames over the composed values, the same one the public scenes run over the written rig.json',
    );
    const slotsInter = C === null ? [] : C.rig.slots.map((s) => s.name);
    say(
      'SC16_THE_DECLARED_SLOT_IS_DRAWN_BETWEEN_THE_OTHER_CHARACTERS_SLOTS_BY_INDEX',
      slotsInter.indexOf('plain:cloth') === 1 && slotsInter.indexOf('reach:cloth') === 2 && slotsInter.indexOf('plain:eye') === 3 && slotsInter.indexOf('reach:eye') === 4 && slotsInter[0] === PLATE,
      `order ${JSON.stringify(order)} -> ${slotsInter.map((s, i) => `${i} ${s}`).join(', ')}`,
      'issue #74: interleaving is expressed by naming slots — reach\'s first mesh slot, cloth, sits between plain\'s first and second slots; a single z per character could not say this',
    );
    // By hand (fixtures/rig.ts: a 40x40 rig, root at its bottom centre, body at rig (20, 30) = Spine (0, 10); the scene target tgt at rig (26, 20) = (6, 20)).
    // Canvas 100x60, Spine origin at canvas (50, 60). plain at [0, 20]: its root, rig (20, 40), lands on canvas (20, 60) = Spine (-30, 0).
    // reach at [50, 10]: its root lands on canvas (70, 50) = Spine (20, 10). So plain:body (-30, 10), reach:body (20, 20), reach:tgt (26, 30).
    const want: Record<string, [number, number]> = { 'plain:body': [-30, 10], 'reach:body': [20, 20], 'reach:tgt': [26, 30] };
    const original = new Map<string, { x: number; y: number }>();
    for (const [id, kind] of [['plain', 'plain'], ['reach', 'reach']] as const) for (const b of sceneCharacterRig(kind).rig.bones) original.set(`${id}:${b.name}`, b);
    const offWant = (rig: RigSpec): string[] =>
      rig.bones.flatMap((b) => {
        if (b.name === 'root' || b.name === PLATE) return [];
        const w = want[b.name];
        if (w !== undefined) return b.x === w[0] && b.y === w[1] ? [] : [`${b.name} (${b.x}, ${b.y}) not (${w[0]}, ${w[1]})`];
        const o = original.get(b.name);
        return o !== undefined && o.x === b.x && o.y === b.y ? [] : [`${b.name} (${b.x}, ${b.y}) moved from (${o?.x}, ${o?.y})`];
      });
    const offsetMiss = C === null ? ['not composed'] : offWant(C.rig);
    const twice = C === null ? [] : offWant({ ...C.rig, bones: C.rig.bones.map((b) => (b.name === 'reach:hem0_ctl' ? b : b.parent === 'reach:body' ? { ...b, x: b.x + 20, y: b.y + 10 } : b)) });
    const firstLevel = C === null ? [] : C.rig.bones.filter((b) => b.parent === 'root').map((b) => b.name);
    say(
      'SC17_THE_OFFSET_MOVES_ONLY_THE_FIRST_LEVEL_BONES_BY_THE_HAND_COMPUTED_SHIFT',
      C !== null && offsetMiss.length === 0 && twice.length > 0 && C.report.characters.map((c) => c.shift.join(',')).join(' ') === '-30,0 20,10',
      `first-level ${firstLevel.join(', ')}: ${offsetMiss.length === 0 ? 'plain:body (-30, 10), reach:body (20, 20), reach:tgt (26, 30) as computed, every other bone as its build wrote it' : offsetMiss.join('; ')}; scene.json shifts ${C?.report.characters.map((c) => `${c.id} [${c.shift.join(', ')}]`).join(', ')}; planted, the shift applied again under reach:body -> ${twice.join('; ') || 'not named'}`,
      'issue #74 §1 and §3: the offset is a translation applied at each character\'s first-level bones (and, SC23, at whatever else sits in root\'s own frame) and nowhere else — every other offset, weight bind and region is local to a bone it already moved, so adding it there too would move the character twice',
    );
    const plateSkin = C === null ? undefined : (C.rig.skins.default[PLATE]?.[PLATE] as RegionAttachment | undefined);
    const plateBone = C?.rig.bones.find((b) => b.name === PLATE);
    const plateBytes = C?.images.find(([f]) => f === PLATE_IMAGE)?.[1];
    say(
      'SC18_THE_PLATE_IS_THE_FIRST_SLOT_ON_ITS_BONE_UNDER_ROOT_ITS_IMAGE_AT_THE_CANVAS_ORIGIN',
      C !== null &&
        C.rig.slots[0]?.name === PLATE &&
        C.rig.slots[0]?.bone === PLATE &&
        plateBone?.parent === 'root' &&
        plateBone.x === 0 &&
        plateBone.y === 0 &&
        plateSkin?.image === PLATE_IMAGE &&
        plateSkin.x === 0 &&
        plateSkin.y === 30 &&
        plateBytes !== undefined &&
        Buffer.from(plateBytes).equals(readFileSync(join(dir, 'plate.png'))) &&
        C.report.plate?.provenance === 'generated' &&
        C.report.plate.judged_by === 'nothing',
      `slot 0 ${C?.rig.slots[0]?.name} on bone ${plateBone?.name} (parent ${plateBone?.parent}, ${plateBone?.x}, ${plateBone?.y}); region ${JSON.stringify(plateSkin)}; image bytes the file's: ${plateBytes !== undefined && Buffer.from(plateBytes).equals(readFileSync(join(dir, 'plate.png')))}; scene.json plate ${JSON.stringify(C?.report.plate)}`,
      'issue #74 §1: a 100x60 image centred at canvas (50, 30) is at canvas (0, 0); in Spine axes that centre is (0, 30), by hand — and the provenance is copied, never judged',
    );
    const reportSha = createHash('sha256').update(readFileSync(join(dir, 'plate.png'))).digest('hex');
    const plantedSha = createHash('sha256').update(Buffer.concat([readFileSync(join(dir, 'plate.png')), Buffer.from([0])])).digest('hex');
    say(
      'SC18B_THE_SCENE_REPORT_CARRIES_THE_PLATE_SHA256_OF_THE_BYTES_COMPOSE_READ',
      C !== null && reportSha !== '' && C.report.plate?.sha256 === reportSha && C.report.plate.sha256 !== plantedSha && Object.keys(C.report.plate).join(',') === 'image,provenance,note,bone,slot,size,sha256,judged_by',
      `scene.json plate.sha256 ${C?.report.plate?.sha256}; the file's ${reportSha}; one byte appended gives ${plantedSha}, which it is not; keys ${C === null || C.report.plate === null ? 'none' : Object.keys(C.report.plate).join(',')}`,
      'issue #1183 item 6: a verdict binds to the plate\'s bytes, so the report names them by hash; the plate stays judged by nothing',
    );
    // Root's own frame (issue #74 as built: both public examples' shoes ride root). The plain build with its eye region
    // moved onto root at its own place — the eye's centre, rig (18, 27), is Spine (-2, 13) on the 40x40 stage — and the
    // cloth's first vertex bound to root alone at (1, 2). plain's shift on the 100x60 canvas is (-30, 0) (SC17), so by
    // hand the eye region composes to (-32, 13) and that bind to (-29, 2); the fixture's other weights are all on the
    // hem links, which the shift moves as bones.
    writeSceneBuild(join(dir, 'rooted'), 'plain', {
      rig: (r) => {
        const slots = r.slots as Array<{ name: string; bone: string }>;
        (slots.find((x) => x.name === 'eye') as { bone: string }).bone = 'root';
        const skins = (r.skins as { default: Record<string, Record<string, Record<string, unknown>>> }).default;
        skins.eye.eye = { image: 'eye.png', x: -2, y: 13 };
        (skins.cloth.cloth.weights as unknown[])[0] = [{ bone: 'root', x: 1, y: 2, weight: 1 }];
      },
    });
    const rooted = compose(two({ characters: [{ id: 'plain', build: 'rooted', offset: [0, 20] }, { id: 'reach', build: 'reach', offset: [50, 10] }] }));
    const R = rooted.ok as ComposedScene | null;
    const eyeAt = R === null ? null : (R.rig.skins.default['plain:eye']?.['plain:eye'] as RegionAttachment | undefined);
    const bind = R === null ? null : (R.rig.skins.default['plain:cloth']?.['plain:cloth'] as MeshAttachment | undefined)?.weights[0];
    const otherBinds = R === null ? [] : ((R.rig.skins.default['plain:cloth']?.['plain:cloth'] as MeshAttachment | undefined)?.weights.slice(1).flat() ?? []);
    const plainRow = R?.report.characters.find((c) => c.id === 'plain');
    say(
      'SC23_A_REGION_ON_ROOT_AND_A_WEIGHT_BOUND_TO_ROOT_MOVE_WITH_THEIR_CHARACTER',
      eyeAt?.x === -32 && eyeAt.y === 13 && bind?.length === 1 && bind[0].bone === 'root' && bind[0].x === -29 && bind[0].y === 2 && otherBinds.every((w) => w.bone !== 'root') && JSON.stringify(plainRow?.shifted) === JSON.stringify({ bones: ['plain:body'], root_regions: ['plain:eye'], root_weights: 1 }),
      `the eye region on root at (-2, 13) -> ${JSON.stringify(eyeAt)}; the bind on root at (1, 2) -> ${JSON.stringify(bind)}; scene.json shifted ${JSON.stringify(plainRow?.shifted)}`,
      "the root is shared, so whatever a character places in root's own frame — not only its first-level bones — sits at the character's place only if the shift is added to it too; found on the public examples, whose shoes ride root and were left at the canvas centre by a shift applied to bones alone, with rigc's gate green",
    );
    writeSceneBuild(join(dir, 'rootkeyed'), 'plain', { motion: (m) => (m.animations as { idle: { tracks: Array<Record<string, unknown>> } }).idle.tracks.push({ bone: 'root', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 4, v: [0] }] }) });
    writeSceneBuild(join(dir, 'rootik'), 'reach', { rig: (r) => (((r.constraints as Array<Record<string, unknown>>)[0].target = 'root')) });
    const shared = compose(two({ characters: [{ id: 'plain', build: 'rootkeyed', offset: [0, 20] }, { id: 'reach', build: 'rootik', offset: [50, 10] }] }));
    say(
      'SC24_A_CHARACTER_THAT_KEYS_OR_CONSTRAINS_THE_SHARED_ROOT_IS_REFUSED',
      has(shared.err, 'SCENE_ROOT_SHARED', 'character "plain" motion.json') && has(shared.err, 'SCENE_ROOT_SHARED', 'character "reach" rig.json constraints[0]') && good.err === null,
      codes(shared.err),
      "one root holds every character, so a key on it, or an ik following it, would move or reach them all; the scene refuses rather than give one character the root",
    );

    // Issue #183: a build whose motion.json holds an animation beside the idle (motion.animations_from) composes; the
    // animation rides along under its character's prefix, its tracks prefixed as the idle's are, and nothing else.
    // The expected composed animation is written out by hand from the planted one: the bone and the easing gain
    // "plain:", every other value is as planted.
    const hop = { duration: 0.5, loop: false, tracks: [{ bone: 'body', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: 0.25, v: [0, 3], ease: 'shut' }, { t: 0.5, v: [0, 0] }] }] };
    const hopWant = { duration: 0.5, loop: false, tracks: [{ bone: 'plain:body', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: 0.25, v: [0, 3], ease: 'plain:shut' }, { t: 0.5, v: [0, 0] }] }] };
    writeSceneBuild(join(dir, 'hopper'), 'plain', { motion: (m) => ((m.animations as Record<string, unknown>).hop = JSON.parse(JSON.stringify(hop))) });
    writeSceneBuild(join(dir, 'hopslot'), 'plain', { motion: (m) => ((m.animations as Record<string, unknown>).hop = { ...hop, tracks: [{ ...hop.tracks[0], slot: 'eye' }] }) });
    const withHop = compose(two({ characters: [{ id: 'plain', build: 'hopper', offset: [0, 20] }, { id: 'reach', build: 'reach', offset: [50, 10] }] }));
    const slotted = compose(two({ characters: [{ id: 'plain', build: 'hopslot', offset: [0, 20] }, { id: 'reach', build: 'reach', offset: [50, 10] }] }));
    const hopMotion = (withHop.ok as ComposedScene | null)?.motion;
    const plainMotion = (good.ok as ComposedScene | null)?.motion;
    const hopAnims = (hopMotion?.animations ?? {}) as Record<string, unknown>;
    const { ['plain:hop']: carried, ...rest } = hopAnims;
    const sameElse = hopMotion !== undefined && plainMotion !== undefined && rigJsonText({ ...hopMotion, animations: rest }) === rigJsonText(plainMotion) && rigJsonText((withHop.ok as ComposedScene | null)?.rig ?? {}) === rigJsonText((good.ok as ComposedScene | null)?.rig ?? {});
    say(
      'SC25_AN_ANIMATION_BESIDE_THE_IDLE_RIDES_ALONG_UNDER_ITS_CHARACTER_S_PREFIX_AND_A_BUILD_WITHOUT_ONE_IS_UNCHANGED',
      withHop.err === null &&
        Object.keys(hopAnims).join(',') === 'idle,plain:hop' &&
        JSON.stringify(carried) === JSON.stringify(hopWant) &&
        sameElse &&
        Object.keys(plainMotion?.animations ?? {}).join(',') === 'idle' &&
        has(slotted.err, 'SCENE_BUILD_FIELD_KNOWN', 'motion.json animations.hop.tracks[0].slot') &&
        slotted.err?.problems.length === 1,
      `plain with a "hop" beside its idle: ${withHop.err === null ? 'composes' : codes(withHop.err)}, animations ${Object.keys(hopAnims).join(', ')}, "plain:hop" ${JSON.stringify(carried) === JSON.stringify(hopWant) ? 'is the planted animation with its bone and easing prefixed' : `is ${JSON.stringify(carried)?.slice(0, 160)}`}; the rest of the motion and the rig ${sameElse ? 'byte-identical to' : 'differ from'} the scene whose plain has no hop, which holds ${Object.keys(plainMotion?.animations ?? {}).join(', ')}; a hop track carrying "slot" -> ${codes(slotted.err)}`,
      "issue #183: build writes the animations motion.animations_from names after the idle, and compose refused any of them; the scene schedules none — each rides along for the consumer, named under its character as the idle's tracks are, and read with the idle's own key lists so no name in it goes unprefixed",
    );

    const rootHopper = writeSceneBuild(join(dir, 'root-hopper'), 'plain', { motion: (m) => {
      (m.animations as Record<string, unknown>).hop = { ...hop, tracks: [{ ...hop.tracks[0], bone: 'root' }] };
    } });
    composePublicExample('local-hop', join(dir, 'hopper'), dir);
    let rootRefusal = '';
    try { composePublicExample('root-hop', rootHopper, dir); }
    catch (e) { rootRefusal = (e as Error).message; }
    say('SC122_PUBLIC_EXAMPLE_GATE_REQUIRES_GREEN_COMPOSE',
      existsSync(join(dir, 'local-hop-compose', COMPOSE_RUN_FILE)) &&
        !existsSync(join(dir, 'root-hop-compose', COMPOSE_RUN_FILE)) &&
        rootRefusal.startsWith('Example root-hop compose exit 1:') &&
        rootRefusal.includes('SCENE_ROOT_SHARED: character "root-hop" motion.json animations.hop.tracks[0]'),
      `character-local hop receipt; shared-root hop: ${rootRefusal.includes('SCENE_ROOT_SHARED') ? 'SCENE_ROOT_SHARED' : rootRefusal || 'accepted'}`,
      'issue #1500: CI composes each public example through the CLI; a failing example must fail the gate by name');

    // A one-character scene at its own stage: canvas 40x40, offset (0, 0), no plate.
    const solo: string[] = [];
    for (const kind of ['plain', 'reach'] as const) {
      const S = compose({ canvas: { width: 40, height: 40 }, characters: [{ id: kind, build: kind, offset: [0, 0] }], order: [kind] }).ok as ComposedScene | null;
      const name = sceneCharacterRig(kind).rig.name;
      for (const f of ['rig.json', 'motion.json'] as const) {
        const want = readFileSync(join(dir, kind, 'rig', f), 'utf8');
        const got = S === null ? '' : rigJsonText(sceneUnrenamed(f === 'rig.json' ? S.rig : S.motion, kind, name, false));
        if (want !== got) solo.push(`${kind} ${f}: ${firstLineDiff(want, got) ?? 'differs'}`);
      }
    }
    const nudged = compose({ canvas: { width: 40, height: 40 }, characters: [{ id: 'plain', build: 'plain', offset: [1, 0] }], order: ['plain'] }).ok as ComposedScene | null;
    const nudgedDiff = nudged === null ? 'not composed' : firstLineDiff(readFileSync(join(plain, 'rig', 'rig.json'), 'utf8'), rigJsonText(sceneUnrenamed(nudged.rig, 'plain', 'fixture_painting', false)));
    say(
      'SC19_ONE_CHARACTER_AT_ITS_OWN_STAGE_COMPOSES_TO_ITS_OWN_RIG_AND_MOTION_RENAMED_ONLY',
      solo.length === 0 && nudgedDiff !== null && nudgedDiff.includes('built "   \\"x\\": 1,"'),
      `plain and reach (constraints, invariants, direct idle keys) alone: rig.json and motion.json ${solo.length === 0 ? 'byte-identical to the build\'s once <id>: and <id>. are taken off' : solo.join('; ')}; planted, offset (1, 0): ${nudgedDiff ?? 'IDENTICAL, so the comparison sees nothing'}`,
      'issue #74 §4: a scene of one character at (0, 0) and no plate composes to that character\'s own build outputs renamed only; the public examples hold the same through the gate and the render (the chain suite)',
    );

    // ---- a character's scale (issue #197) -------------------------------------------
    // By hand, plain at offset [0, 20] and scale 0.5 on the 100x60 canvas: its stage corner (Spine (-20, 40) on its 40x40
    // stage) goes to canvas (0, 20) = Spine (-50, 40), so the shift is (-50 - 0.5 * -20, 40 - 0.5 * 40) = (-40, 20).
    // body (0, 10) under root -> (0.5 * 0 - 40, 0.5 * 10 + 20) = (-40, 25); hem0_ctl (-6, 16), length 8 -> (-3, 8), 4;
    // eye (-3, 2) -> (-1.5, 1); the eye region (1, 1) -> (0.5, 0.5) drawn at scaleX = scaleY = 0.5; cloth's first vertex
    // binds hem0 (-8, 8) and hem1 (-16, 8) -> (-4, 4) and (-8, 4), weights as written; the brow key -1 -> -0.5. The eye's
    // centre, rig px (18, 27), must land at canvas (0 + 0.5 * 18, 20 + 0.5 * 27) = (9, 33.5) = Spine (-41, 26.5), and the
    // chain body + eye + region gives (-40 - 1.5 + 0.5, 25 + 1 + 0.5) = (-41, 26.5). Bounds: the part boxes' union, rig
    // px [10, 10, 26, 28], -> [5, 25, 13, 34].
    const halfBody = two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20], scale: 0.5 }, { id: 'reach', build: 'reach', offset: [50, 10] }] });
    const half = compose(halfBody);
    const H = half.ok as ComposedScene | null;
    const hb = (n: string): RigSpec['bones'][number] | undefined => H?.rig.bones.find((b) => b.name === n);
    const hEye = H === null ? undefined : (H.rig.skins.default['plain:eye']?.['plain:eye'] as (RegionAttachment & { scaleX?: number; scaleY?: number }) | undefined);
    const hBind = H === null ? undefined : (H.rig.skins.default['plain:cloth']?.['plain:cloth'] as MeshAttachment | undefined)?.weights[0];
    const hBrow = H?.motion.animations.idle.tracks.find((t) => t.group === 'plain:brows')?.keys.map((k) => k.v[0]);
    const hRotate = H?.motion.animations.idle.tracks.find((t) => t.bone === 'plain:hem0_ctl');
    const gRotate = (good.ok as ComposedScene | null)?.motion.animations.idle.tracks.find((t) => t.bone === 'plain:hem0_ctl');
    const reachSame = H !== null && good.ok !== null && rigJsonText(H.rig.bones.filter((b) => b.name.startsWith('reach:'))) === rigJsonText((good.ok as ComposedScene).rig.bones.filter((b) => b.name.startsWith('reach:')));
    const eyeWorld = [(hb('plain:body')?.x ?? NaN) + (hb('plain:eye')?.x ?? NaN) + (hEye?.x ?? NaN), (hb('plain:body')?.y ?? NaN) + (hb('plain:eye')?.y ?? NaN) + (hEye?.y ?? NaN)];
    const hRow = H?.report.characters.find((c) => c.id === 'plain');
    const halfOut = join(dir, 'composed-half');
    const halfRun = runCli(['compose', '--scene', scene(halfBody), '--out', halfOut]);
    const halfLine = halfRun.out.split('\n').find((l) => l.startsWith('[compose]   plain: '));
    say(
      'SC35_A_CHARACTER_AT_SCALE_0_5_HAS_EVERY_LENGTH_HALVED_ABOUT_ITS_STAGE_CORNER_AND_GATES_GREEN',
      half.err === null &&
        hb('plain:body')?.x === -40 && hb('plain:body')?.y === 25 &&
        hb('plain:hem0_ctl')?.x === -3 && hb('plain:hem0_ctl')?.y === 8 && hb('plain:hem0_ctl')?.length === 4 &&
        hb('plain:eye')?.x === -1.5 && hb('plain:eye')?.y === 1 &&
        hEye?.x === 0.5 && hEye.y === 0.5 && hEye.scaleX === 0.5 && hEye.scaleY === 0.5 &&
        JSON.stringify(hBind) === JSON.stringify([{ bone: 'plain:hem0', x: -4, y: 4, weight: 0.64244 }, { bone: 'plain:hem1', x: -8, y: 4, weight: 0.35756 }]) &&
        hBrow?.join(',') === '0,0,-0.5,-0.5,0,0' &&
        hRotate !== undefined && gRotate !== undefined && JSON.stringify(hRotate) === JSON.stringify(gRotate) &&
        reachSame &&
        eyeWorld[0] === -41 && eyeWorld[1] === 26.5 &&
        hRow?.scale === 0.5 && hRow.shift.join(',') === '-40,20' && hRow.bounds.join(',') === '5,25,13,34' &&
        halfRun.status === 0 && halfLine !== undefined && halfLine.includes('at offset [0, 20], scale 0.5, bounds [5, 25, 13, 34], shift [-40, 20]'),
      `body (${hb('plain:body')?.x}, ${hb('plain:body')?.y}); hem0_ctl (${hb('plain:hem0_ctl')?.x}, ${hb('plain:hem0_ctl')?.y}) length ${hb('plain:hem0_ctl')?.length}; eye (${hb('plain:eye')?.x}, ${hb('plain:eye')?.y}); region ${JSON.stringify(hEye)}; first bind ${JSON.stringify(hBind)}; brow keys ${hBrow?.join(', ')}; rotate track ${JSON.stringify(hRotate) === JSON.stringify(gRotate) ? 'as at scale 1' : 'changed'}; reach's bones ${reachSame ? 'as in the unscaled scene' : 'moved'}; eye centre at Spine (${eyeWorld.join(', ')}); scene.json scale ${hRow?.scale}, shift [${hRow?.shift.join(', ')}], bounds [${hRow?.bounds.join(', ')}]; through the CLI: exit ${halfRun.status}, ${halfLine?.slice(12, 110) ?? 'no line'}; ${sceneBarLines(halfRun.out, join(halfOut, 'check'))}`,
      "issue #197: size on the shared stage is placement, like the offset — the composed character is the built one at that size, every length scaled about its stage corner and nothing else (degrees, weights, the other character), rigc's gate green on a region drawn through scaleX/scaleY",
    );
    const one = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20], scale: 1 }, { id: 'reach', build: 'reach', offset: [50, 10], scale: 1 }] }));
    const G = good.ok as ComposedScene | null;
    const O = one.ok as ComposedScene | null;
    const bytes = (c: ComposedScene | null): string => (c === null ? '' : rigJsonText(c.rig) + rigJsonText(c.motion) + rigJsonText({ ...c.report, scene: '' }));
    say(
      'SC36_SCALE_1_DECLARED_COMPOSES_TO_THE_BYTES_OF_A_SCENE_THAT_DECLARES_NONE_AND_0_5_DOES_NOT',
      G !== null && O !== null && bytes(G) === bytes(O) && !bytes(G).includes('"scale"') && H !== null && bytes(H) !== bytes(G),
      `both characters at "scale": 1 -> rig.json, motion.json and scene.json (its path aside) ${G !== null && O !== null && bytes(G) === bytes(O) ? 'byte-identical to' : 'differ from'} the scene without the key, which writes no "scale" anywhere: ${G !== null && !bytes(G).includes('"scale"')}; planted, plain at 0.5 -> ${H !== null && bytes(H) !== bytes(G) ? 'differs' : 'the same'} (${H === null ? 'not composed' : firstLineDiff(bytes(G), bytes(H))?.slice(0, 120)})`,
      'issue #197: scale 1 or absent is byte-identical to today, so every scene written before the field composes as it did; the planted 0.5 shows the comparison would see a change',
    );
    const badScales = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20], scale: 0 }, { id: 'reach', build: 'reach', offset: [50, 10], scale: -1 }, { id: 'a', build: 'plain', offset: [0, 0], scale: '0.5' }, { id: 'b', build: 'plain', offset: [0, 0], scale: null }], order: ['plain', 'reach', 'a', 'b'] }));
    const scaleAt = [0, 1, 2, 3].filter((i) => has(badScales.err, 'SCENE_FIELD_TYPE', `scene.characters[${i}].scale`));
    say(
      'SC37_A_SCALE_OF_0_A_NEGATIVE_ONE_OR_ONE_NOT_A_NUMBER_IS_REFUSED_BY_NAME',
      scaleAt.length === 4 && badScales.err?.problems.length === 4 && has(badScales.err, 'SCENE_FIELD_TYPE', 'a positive finite number is required') && half.err === null,
      `scale 0, -1, "0.5" and null on four characters -> ${badScales.err?.problems.length ?? 0} problem(s) in one refusal, at characters[${scaleAt.join('], [')}]: ${badScales.err === null ? 'none' : problemLine(badScales.err.problems[0]).slice(0, 160)}; scale 0.5 (SC35): ${half.err === null ? 'composes' : codes(half.err)}`,
      'a size of 0 draws nothing and a negative one flips the character, which #197 leaves out of scope; a string is not a number — each is named at its field, never read as 1',
    );
    // By hand at s = 0.5, each as SkeletonJson.js (spine-core 4.3) multiplies by its scale: ik softness 3 -> 1.5;
    // transform x 4, y -2 -> 2, -1; its properties x -> {rotate, y}: from-offset 2 -> 1, to rotate's scale 3 times
    // (1 / 0.5) -> 6, to y's offset 4 -> 2, its max (absent, Spine's 1) -> 0.5, its scale x->y unchanged (absent);
    // path Fixed position 10 -> 5 and spacing (Length, the default) 6 -> 3, Percent position 0.25 stays; physics limit
    // (absent, Spine's 5000) -> 2500, x and y mixes stay; a slider on bone x: from 8 -> 4, scale (absent, 1) -> 2; one
    // on rotate: stays. A declared x maximum uses the same units as from.
    const sc = (con: Record<string, unknown>): string => JSON.stringify(scaledConstraint(con, 0.5));
    const conWant: Array<[Record<string, unknown>, Record<string, unknown>]> = [
      [{ type: 'ik', name: 'k', bones: ['a'], target: 't', softness: 3, mix: 0.5 }, { type: 'ik', name: 'k', bones: ['a'], target: 't', softness: 1.5, mix: 0.5 }],
      [
        { type: 'transform', name: 't', bones: ['a'], source: 's', x: 4, y: -2, rotation: 30, properties: { x: { offset: 2, to: { rotate: { scale: 3 }, y: { offset: 4 } } } } },
        { type: 'transform', name: 't', bones: ['a'], source: 's', x: 2, y: -1, rotation: 30, properties: { x: { offset: 1, to: { rotate: { scale: 6 }, y: { offset: 2, max: 0.5 } } } } },
      ],
      [{ type: 'path', name: 'p', bones: ['a'], slot: 'q', positionMode: 'fixed', position: 10, spacing: 6 }, { type: 'path', name: 'p', bones: ['a'], slot: 'q', positionMode: 'fixed', position: 5, spacing: 3 }],
      [{ type: 'path', name: 'p', bones: ['a'], slot: 'q', position: 0.25, spacingMode: 'percent', spacing: 0.1 }, { type: 'path', name: 'p', bones: ['a'], slot: 'q', position: 0.25, spacingMode: 'percent', spacing: 0.1 }],
      [{ type: 'physics', name: 'f', bone: 'a', x: 0.5, y: 1, strength: 120 }, { type: 'physics', name: 'f', bone: 'a', x: 0.5, y: 1, strength: 120, limit: 2500 }],
      [{ type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'x', from: 8, to: 1 }, { type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'x', from: 4, to: 1, scale: 2 }],
      [{ type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'x', from: -8, max: 12 }, { type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'x', from: -4, max: 6, scale: 2 }],
      [{ type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'rotate', from: 8 }, { type: 'slider', name: 's', animation: 'n', bone: 'a', property: 'rotate', from: 8 }],
    ];
    const conMiss = conWant.filter(([c, w]) => sc(c) !== JSON.stringify(w)).map(([c]) => `${String(c.type)} ${sc(c)}`);
    const atOne = conWant.every(([c]) => scaledConstraint(c, 1) === c);
    writeSceneBuild(join(dir, 'windy'), 'reach', { rig: (r) => (r.constraints as Array<Record<string, unknown>>).push({ type: 'physics', name: 'sway', bone: 'hem1', rotate: 1, wind: 2 }) });
    writeSceneBuild(join(dir, 'oddtrack'), 'plain', { motion: (m) => (m.animations as { idle: { tracks: Array<Record<string, unknown>> } }).idle.tracks.push({ bone: 'body', property: 'translatez', keys: [{ t: 0, v: [0] }, { t: 4, v: [0] }] }) });
    const windy = compose(two({ characters: [{ id: 'plain', build: 'oddtrack', offset: [0, 20], scale: 0.5 }, { id: 'reach', build: 'windy', offset: [50, 10], scale: 0.5 }] }));
    const windyAtOne = compose(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'windy', offset: [50, 10], scale: 1 }] }));
    say(
      'SC38_CONSTRAINT_LENGTHS_ARE_SCALED_WHERE_SPINE_S_LOADER_SCALES_THEM_AND_WHAT_CANNOT_BE_SCALED_IS_REFUSED',
      conMiss.length === 0 && atOne && has(windy.err, 'SCENE_SCALE_EXACT', 'physics "sway"') && has(windy.err, 'SCENE_SCALE_EXACT', 'tracks[4].property') && windy.err?.problems.length === 2 && windyAtOne.err === null,
      `${conWant.length} constraints at 0.5: ${conMiss.length === 0 ? 'each as computed by hand' : conMiss.join('; ')}; at 1 each returned as given: ${atOne}; planted, a physics with wind 2 and a translatez track at 0.5 -> ${codes(windy.err)} (${windy.err?.problems.length ?? 0}); the windy build at scale 1 -> ${windyAtOne.err === null ? 'composes' : codes(windyAtOne.err)}`,
      "issue #197's list — physics and constraint distances, path spacing — is read off Spine's own loader, the one place that says which fields are lengths; Spine scales wind and gravity through the skeleton-wide referenceScale, so a per-character value cannot reproduce them and the refusal says so rather than guessing",
    );

    // ---- through the gate --------------------------------------------------------
    const out = join(dir, 'composed');
    const sceneFile = scene(two({ order }));
    const run = runCli(['compose', '--scene', sceneFile, '--out', out]);
    const written = ['rig/rig.json', 'rig/motion.json', `rig/images/${PLATE_IMAGE}`, 'rig/images/plain.cloth.png', SCENE_REPORT_FILE, 'check/check.json', 'check/build/skeleton.json'].filter((f) => !existsSync(join(out, f)));
    const compiled = compiledSlots(join(out, 'check', 'build'));
    const report = readJsonFile(join(out, SCENE_REPORT_FILE));
    const legacyRows = report?.characters as Array<Record<string, unknown>> | undefined;
    const legacyCharacterLogs = run.out.split('\n').filter(line => /^\[compose\]   (plain|reach):/.test(line));
    const legacyClipAbsent = legacyRows?.length === 2 && legacyRows.every(row => !('canvas_clip' in row || 'clipped_bounds' in row)) &&
      legacyCharacterLogs.length === 2 && legacyCharacterLogs.every(line => !line.includes('clipped'));
    const writtenRig = existsSync(join(out, 'rig', 'rig.json')) ? (readJsonAt(join(out, 'rig', 'rig.json')) as RigSpec) : null;
    const writtenLeft = writtenRig === null ? ['no rig.json'] : unprefixedNames(writtenRig, readJsonAt(join(out, 'rig', 'motion.json')) as MotionSpec, ['plain', 'reach'], true);
    say(
      'SC20_THE_COMPOSED_SCENE_GATES_GREEN_THROUGH_RIGC_AND_ITS_CHECK_REPORTS_EVERY_BAR',
      run.status === 0 && written.length === 0 && compiled.join(',') === 'plate,plain:cloth,reach:cloth,plain:eye,reach:eye' && (report?.order as { slots?: string[] } | undefined)?.slots?.join(',') === compiled.join(',') && (report?.plate as { provenance?: string } | undefined)?.provenance === 'generated' && writtenLeft.length === 0 && run.out.includes('[compose]   rigc build --profile rig-play --pack') && legacyClipAbsent,
      `exit ${run.status}; missing ${written.length === 0 ? 'none' : written.join(', ')}; the compiled skeleton draws ${compiled.join(', ')}; written rig.json unprefixed: ${writtenLeft.length === 0 ? 'none' : writtenLeft.join('; ')}; legacy clip metadata absent ${legacyClipAbsent}; ${sceneBarLines(run.out, join(out, 'check'))}`,
      'issue #74 §3: the same path build uses — rigc\'s gate on the compile and on the packed pages, emit only after green — then check over a rig it did not build (#77); the order is read off the compiled skeleton, where rigc put it, not off what compose meant',
    );
    writeSceneBuild(join(dir, 'ungated'), 'reach', { rig: (r) => ((r.slots as Array<Record<string, unknown>>)[0].attachment = 'ghost') });
    const redOut = join(dir, 'composed-red');
    const red = runCli(['compose', '--scene', scene(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20] }, { id: 'reach', build: 'ungated', offset: [50, 10] }] })), '--out', redOut]);
    say(
      'SC21_A_SCENE_RIGC_REFUSES_EXITS_1_AND_WRITES_NOTHING',
      red.status === 1 && composeFail(red.out, 'COMPOSE_RIGC_GREEN') !== null && !existsSync(join(redOut, 'rig')) && !existsSync(join(redOut, SCENE_REPORT_FILE)) && !existsSync(join(redOut, 'check')),
      `the reach build's first slot set up with an attachment "ghost" its skin does not hold (compose prefixes it and does not judge it) -> exit ${red.status}; ${(composeFail(red.out, 'COMPOSE_RIGC_GREEN') ?? lastLines(red.out, 2).join(' | ')).slice(0, 220)}; rig/ ${existsSync(join(redOut, 'rig'))}, scene.json ${existsSync(join(redOut, SCENE_REPORT_FILE))}, check/ ${existsSync(join(redOut, 'check'))}`,
      'emit only after green: a field compose does not judge is rigc\'s, refused in rigc\'s words, and nothing is written beside the refusal',
    );
    const noScene = runCli(['compose', '--out', join(dir, 'x')]);
    const twiceFlag = runCli(['compose', '--scene', sceneFile, '--scene', sceneFile, '--out', join(dir, 'x')]);
    const refusedOut = join(dir, 'composed-refused');
    const refused = runCli(['compose', '--scene', scene(two({ order: ['plain'] })), '--out', refusedOut]);
    const help = runCli(['--help']).out;
    const helpWords = ['rig-parts compose --scene <scene.json> --out <dir> [--requirements <file.json>]', SCENE_SPEC, 'judged by nothing', 'not a person', '"<id>:<name>"', "root's own frame", 'whose idle keys it'];
    say(
      'SC22_COMPOSE_EXITS_2_ON_USAGE_1_ON_A_REFUSAL_AND_THE_HELP_NAMES_IT',
      noScene.status === 2 && twiceFlag.status === 2 && refused.status === 1 && composeFail(refused.out, 'SCENE_ORDER_COMPLETE') !== null && !existsSync(join(refusedOut, 'rig')) && helpWords.every((w) => help.includes(w)),
      `no --scene: exit ${noScene.status} ${failLine(noScene.out, 'USAGE') ?? ''}; --scene twice: exit ${twiceFlag.status}; a scene missing reach's slots: exit ${refused.status}, ${composeFail(refused.out, 'SCENE_ORDER_COMPLETE')?.slice(0, 100) ?? 'no line'}, rig/ written ${existsSync(join(refusedOut, 'rig'))}; help: ${helpWords.map((w) => `${JSON.stringify(w.slice(0, 30))} ${help.includes(w)}`).join(', ')}`,
      'the messages are the UI and exit codes are part of it: 2 usage, 1 refused (every FAIL line printed), as every other command',
    );

    // ---- a failing bar, accepted by name (issue #203) ------------------------------
    // check.json is the fixture's hand-written file (fixtures/scene.ts); each planted one names the bars as check writes
    // them: the loop by loop_max_diff (7, not the 0 LOOP_MAX_BAR requires), CHAIN_LAG by its status FAIL, the seam by a
    // mean of 2 (over SEAM_MEAN_BAR 1.0). By hand, a build red on the loop alone is taken under "loop" and its row
    // records ["loop"]; red on the loop and CHAIN_LAG under "loop" alone leaves CHAIN_LAG not accepted.
    const redOn = (fields: Record<string, unknown>, gate = true): { pass: boolean; checkFields: Record<string, unknown> } => ({ pass: false, checkFields: { gate_spine_html_green: gate, ...fields } });
    // The loop is opened for real in this build (its first idle track's last key moved off its first), so the composed
    // rig's own check measures it red too (SC41).
    const openLoop = (m: Record<string, unknown>): void => {
      const keys = ((m.animations as { idle: { tracks: Array<{ keys: Array<{ v: number[] }> }> } }).idle.tracks[0]).keys;
      keys[keys.length - 1].v = [0.5];
    };
    writeSceneBuild(join(dir, 'loopy'), 'plain', { ...redOn({ loop_max_diff: 7 }), motion: openLoop });
    writeSceneBuild(join(dir, 'twobars'), 'plain', redOn({ loop_max_diff: 7, CHAIN_LAG: { status: 'FAIL' } }));
    writeSceneBuild(join(dir, 'gatered'), 'plain', redOn({ loop_max_diff: 7 }, false));
    writeSceneBuild(join(dir, 'reqred'), 'plain', redOn({ loop_max_diff: 7, requirements: { lines: { reach_tip: { status: 'FAIL' } } } }));
    writeSceneBuild(join(dir, 'seamy'), 'plain', redOn({ seam_mean: 2, seam_px_over_40: 0 }));
    const composeA = (body: Record<string, unknown>, accept: string[] = []): { ok: ComposedScene | null; err: PartsError | null } => {
      let ok: ComposedScene | null = null;
      const err = refusals(() => {
        ok = composeFromFiles(scene(body), undefined, undefined, accept);
      });
      return { ok, err };
    };
    const withPlain = (build: string, accept?: unknown): Record<string, unknown> => two({ characters: [{ id: 'plain', build, offset: [0, 20], ...(accept === undefined ? {} : { accept }) }, { id: 'reach', build: 'reach', offset: [50, 10] }] });
    const rowOf = (c: ComposedScene | null, id: string): Record<string, unknown> | undefined => c?.report.characters.find((x) => x.id === id) as Record<string, unknown> | undefined;
    const sceneBytes = (c: ComposedScene | null): string => (c === null ? '' : rigJsonText(c.rig) + rigJsonText(c.motion) + rigJsonText({ ...c.report, scene: '' }));

    const loopBare = composeA(withPlain('loopy'));
    const loopCli = composeA(withPlain('loopy'), ['loop']);
    const loopFile = composeA(withPlain('loopy', ['loop']));
    const greenAccepting = composeA(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20], accept: ['loop'] }, { id: 'reach', build: 'reach', offset: [50, 10], accept: ['seam', 'CHAIN_LAG'] }] }), ['TEXTURE_STRETCH']);
    const cliRow = rowOf(loopCli.ok, 'plain');
    const G0 = good.ok as ComposedScene | null;
    say(
      'SC39_A_BUILD_RED_ON_ONE_NAMED_BAR_COMPOSES_UNDER_ACCEPT_IS_REFUSED_WITHOUT_AND_GREEN_BUILDS_WRITE_THE_SAME_BYTES',
      has(loopBare.err, 'SCENE_BUILD_GREEN', 'character "plain"') &&
        loopCli.err === null && JSON.stringify(cliRow?.accepted) === '["loop"]' && rowOf(loopCli.ok, 'reach')?.accepted === undefined &&
        loopFile.err === null && sceneBytes(loopFile.ok) === sceneBytes(loopCli.ok) &&
        greenAccepting.err === null && G0 !== null && sceneBytes(greenAccepting.ok) === sceneBytes(G0) && !sceneBytes(G0).includes('"accepted"'),
      `red on the loop alone: no accept -> ${codes(loopBare.err)}; --accept loop -> ${loopCli.err === null ? 'composes' : codes(loopCli.err)}, plain's row accepted ${JSON.stringify(cliRow?.accepted)}, reach's ${JSON.stringify(rowOf(loopCli.ok, 'reach')?.accepted)}; the character's own "accept": ["loop"] -> ${loopFile.err === null ? 'composes' : codes(loopFile.err)}, ${sceneBytes(loopFile.ok) === sceneBytes(loopCli.ok) ? 'the same bytes as' : 'different bytes from'} --accept; green builds under accept lists on both characters and --accept TEXTURE_STRETCH -> ${greenAccepting.err === null ? 'composes' : codes(greenAccepting.err)}, rig, motion and scene.json (its path aside) ${G0 !== null && sceneBytes(greenAccepting.ok) === sceneBytes(G0) ? 'byte-identical to' : 'differ from'} the scene without one`,
      'issue #203: an author mid-trial has builds that pose and play but fail a bar they are still working on, and could not look at the scene at all; the build is taken when every failing bar is named, the row says which, and a list that accepts nothing changes no byte',
    );

    const twoOne = composeA(withPlain('twobars'), ['loop']);
    const twoBoth = composeA(withPlain('twobars', ['CHAIN_LAG']), ['loop']);
    const gateRed = composeA(withPlain('gatered'), ['loop']);
    const reqRed = composeA(withPlain('reqred'), ['loop']);
    say(
      'SC40_RED_ON_TWO_BARS_WITH_ONE_NAMED_IS_REFUSED_AND_THE_GATE_AND_A_REQUIREMENT_ARE_NEVER_ACCEPTED',
      has(twoOne.err, 'SCENE_BUILD_GREEN', 'CHAIN_LAG is not accepted') &&
        twoBoth.err === null && JSON.stringify(rowOf(twoBoth.ok, 'plain')?.accepted) === '["loop","CHAIN_LAG"]' &&
        has(gateRed.err, 'SCENE_BUILD_GREEN', 'gate is not accepted (the gate never is)') &&
        has(reqRed.err, 'SCENE_BUILD_GREEN', 'declared requirement(s) "reach_tip" not PASS'),
      `red on the loop and CHAIN_LAG, --accept loop -> ${twoOne.err === null ? 'composes' : problemLine(twoOne.err.problems[0]).slice(0, 220)}; --accept loop joined with the character's "accept": ["CHAIN_LAG"] -> ${twoBoth.err === null ? `composes, accepted ${JSON.stringify(rowOf(twoBoth.ok, 'plain')?.accepted)}` : codes(twoBoth.err)}; the gate red beside the loop -> ${codes(gateRed.err)}; a requirement FAIL beside the loop -> ${codes(reqRed.err)}`,
      'issue #203: a build failing only the named bars is taken, anything else is refused as before and by name; the two lists are joined, so the command line applies to every character and a character adds its own',
    );

    const acceptOut = join(dir, 'composed-accepted');
    const openLoopScene = scene(withPlain('loopy'));
    const accepted = runCli(['compose', '--scene', openLoopScene, '--out', acceptOut, '--accept', 'loop']);
    const refusedLoopOut = join(dir, 'composed-loop-refused');
    const refusedLoop = runCli(['compose', '--scene', scene(withPlain('loopy')), '--out', refusedLoopOut]);
    const seamOut = join(dir, 'composed-seam');
    const seamTaken = runCli(['compose', '--scene', scene(withPlain('seamy')), '--out', seamOut, '--accept', 'seam']);
    const aFig = readJsonFile(join(acceptOut, 'check', 'check.json'));
    const aRep = readJsonFile(join(acceptOut, SCENE_REPORT_FILE));
    const sFig = readJsonFile(join(seamOut, 'check', 'check.json'));
    const sRep = readJsonFile(join(seamOut, SCENE_REPORT_FILE));
    const plainLine = accepted.out.split('\n').find((l) => l.startsWith('[compose]   plain: ')) ?? '';
    const loopFail = accepted.out.split('\n').find((l) => l.startsWith('[check]   FAIL  CHECK_LOOP_CLOSES'));
    const aRow = (aRep?.characters as Array<Record<string, unknown>> | undefined)?.find((c) => c.id === 'plain');
    const sRow = (sRep?.characters as Array<Record<string, unknown>> | undefined)?.find((c) => c.id === 'plain');
    const noComposeReceipt = (out: string) => [REFUSAL_FILE, COMPOSE_RUN_FILE].every(file => !existsSync(join(out, file)));
    say(
      'SC41_THE_COMPOSED_CHECK_STAYS_RED_ON_THE_ACCEPTED_BAR_AND_AN_ACCEPTED_RUN_NEVER_EXITS_0',
      accepted.status === 1 && plainLine.includes('FAILED loop, accepted') && JSON.stringify(aRow?.accepted) === '["loop"]' &&
        typeof aFig?.loop_max_diff === 'number' && aFig.loop_max_diff !== 0 && aFig.PASS === false && loopFail !== undefined &&
        refusedLoop.status === 1 && composeFail(refusedLoop.out, 'SCENE_BUILD_GREEN') !== null && !existsSync(join(refusedLoopOut, 'rig')) &&
        seamTaken.status === 1 && sFig?.PASS === true && seamTaken.out.includes('not green, whatever the composed check reads'),
      `--accept loop on the build whose loop is open -> exit ${accepted.status}; "${plainLine.slice(plainLine.indexOf('; its own check'))}"; scene.json accepted ${JSON.stringify(aRow?.accepted)}; the composed check: loop max |d| ${String(aFig?.loop_max_diff)}, PASS ${String(aFig?.PASS)}, ${(loopFail ?? 'no CHECK_LOOP_CLOSES line').slice(0, 120)}; without --accept -> exit ${refusedLoop.status}, ${composeFail(refusedLoop.out, 'SCENE_BUILD_GREEN') === null ? 'no SCENE_BUILD_GREEN line' : 'SCENE_BUILD_GREEN'}, rig/ written ${existsSync(join(refusedLoopOut, 'rig'))}; --accept seam on a build red on the seam, which the composed rig (no parts.json) cannot measure -> composed check PASS ${String(sFig?.PASS)}, exit ${seamTaken.status}: ${lastLines(seamTaken.out, 1).join('').slice(0, 160)}`,
      'issue #203: nothing is hidden — the composed rig is measured again and reports the bar as it finds it, and a scene taken with a failing bar is a picture to look at, never a green, even where the composed check cannot see the bar',
    );
    say('SC1690_FAILED_CHECK_KEEPS_ITS_VERDICT_WITHOUT_A_COMPOSE_RECEIPT',
      accepted.status === 1 && aFig?.PASS === false && noComposeReceipt(acceptOut),
      `exit ${accepted.status}; check PASS ${aFig?.PASS}; compose receipts absent ${noComposeReceipt(acceptOut)}`,
      'issue #1690: a completed failing check has its own on-disk verdict');
    say('SC1690_ACCEPTED_CHARACTER_KEEPS_ITS_RECORD_WITHOUT_A_COMPOSE_RECEIPT',
      seamTaken.status === 1 && sFig?.PASS === true && isDeepStrictEqual(sRow?.accepted, ['seam']) && noComposeReceipt(seamOut),
      `exit ${seamTaken.status}; check PASS ${sFig?.PASS}; accepted ${JSON.stringify(sRow?.accepted)}; compose receipts absent ${noComposeReceipt(seamOut)}`,
      'issue #203: an accepted failing bar prevents a green receipt even if the composed check passes');

    const seamSource = scene(two());
    const missingTake = 'never-authored';
    const missingTakeRequest = join(dir, 'missing-take-request.json');
    writeFileSync(missingTakeRequest, rigJsonText({ spec: COMPOSE_SEAMS_REQUEST, animation: missingTake, fps: 12 }));
    const missingTakeOut = join(dir, 'missing-take-out');
    const missingTakeRun = runCli(['compose', '--scene', seamSource, '--out', missingTakeOut, '--motion-seams', missingTakeRequest]);
    const missingTakeReport = readComposeRefusal(missingTakeOut);
    const missingTakeCheck = readJsonFile(join(missingTakeOut, 'check', 'check.json'));
    const missingTakeFinding = missingTakeReport?.findings[0];
    say('SC1690_MOTION_SEAMS_REFUSAL_KEEPS_COMPLETED_CHECK_WITHOUT_GREEN_RECEIPT',
      missingTakeRun.status === 1 && missingTakeReport?.stage === 'motion-seams' && missingTakeReport.count === 1 &&
        missingTakeFinding?.code === 'COMPOSE_MOTION_SEAMS_ANIMATION' && missingTakeFinding.object === missingTake &&
        missingTakeFinding.data === null && missingTakeCheck?.PASS === true &&
        existsSync(join(missingTakeOut, 'rig', 'rig.json')) && existsSync(join(missingTakeOut, SCENE_REPORT_FILE)) &&
        !existsSync(join(missingTakeOut, COMPOSE_RUN_FILE)) &&
        missingTakeRun.out.includes(`[compose] ${printedFailLine(missingTakeFinding)}\n`) &&
        missingTakeRun.out.includes('compose: stopped at motion-seams; the composed rig and its check were written'),
      `exit ${missingTakeRun.status}; stage ${missingTakeReport?.stage}; finding ${missingTakeFinding?.code}; take ${missingTakeFinding?.object}; check PASS ${missingTakeCheck?.PASS}`,
      'issue #1690: a missing requested take refuses after check and records a distinct stage');

    const malformedRequest = join(dir, 'malformed-motion-seams-request.json');
    writeFileSync(malformedRequest, rigJsonText({ spec: COMPOSE_SEAMS_REQUEST, animation: 'idle', fps: 0 }));
    const malformedOut = join(dir, 'malformed-motion-seams-out');
    const malformedRun = runCli(['compose', '--scene', seamSource, '--out', malformedOut, '--motion-seams', malformedRequest]);
    say('SC1690_MALFORMED_MOTION_SEAMS_REQUEST_LEAVES_NO_OUTPUT_DIRECTORY',
      malformedRun.status === 1 && malformedRun.out.includes('FAIL  COMPOSE_MOTION_SEAMS_FPS:') && !existsSync(malformedOut),
      `exit ${malformedRun.status}; output directory exists ${existsSync(malformedOut)}`,
      'issue #1690: request validation precedes composition and receipt creation');

    const openPreview = runCli(['compose', '--scene', openLoopScene, '--out', acceptOut, '--accept', 'loop', '--output-profile', 'preview']);
    const previewLoopReport = readJsonFile(join(acceptOut, 'check', 'check.json'));
    const previewLoopFail = openPreview.out.split('\n').find(line => line.startsWith('[check]   FAIL  CHECK_LOOP_CLOSES'));
    say('SC1610_PREVIEW_STILL_FAILS_THE_MEASURED_OPEN_LOOP',
      accepted.status === 1 && aFig?.PASS === false && checkBarIs(aFig, 'loop', 'FAIL') &&
        typeof aFig.loop_max_diff === 'number' && aFig.loop_max_diff > 0 && loopFail !== undefined &&
        openPreview.status === 1 && previewLoopReport?.PASS === false && checkBarIs(previewLoopReport, 'loop', 'FAIL') &&
        previewLoopReport.loop_max_diff === aFig.loop_max_diff && previewLoopFail === loopFail &&
        !existsSync(join(acceptOut, 'check', 'idle_frames')),
      `full/preview exit ${accepted.status}/${openPreview.status}; loop max ${aFig?.loop_max_diff}/${previewLoopReport?.loop_max_diff}; ` +
        (previewLoopFail ?? lastLines(openPreview.out, 3).join(' | ')),
      'issue #1610: the accepted source build has a genuinely open idle; the composed check measures the same failure in preview');

    const baseOutcomes = { ...checkBarOutcomes(aFig), loop: { status: 'PASS' } };
    const versionedWith = (over: Record<string, unknown>, extra: Record<string, unknown> = {}, gate = true) =>
      redOn({ spec: 'rig-parts-check/1', bar_outcomes: { ...baseOutcomes, ...(gate ? {} : { gate: { status: 'FAIL' } }), ...over }, ...extra }, gate);
    writeSceneBuild(join(dir, 'loopy-versioned'), 'plain', versionedWith({ loop: { status: 'FAIL' } }, { loop_max_diff: 7 }));
    writeSceneBuild(join(dir, 'reqred-versioned'), 'plain', versionedWith({ loop: { status: 'FAIL' } }, { loop_max_diff: 7, requirements: { lines: { reach_tip: { status: 'FAIL' } } } }));
    writeSceneBuild(join(dir, 'gatered-versioned'), 'plain', versionedWith({ loop: { status: 'FAIL' } }, { loop_max_diff: 7 }, false));
    const versionedLoop = composeA(withPlain('loopy-versioned'), ['loop']);
    const versionedRequirement = composeA(withPlain('reqred-versioned'), ['loop']);
    const versionedGate = composeA(withPlain('gatered-versioned'), ['loop']);
    say('SC1372_COMPOSE_KEEPS_LEGACY_ACCEPTANCE_ON_VERSIONED_REPORTS',
      checkBarIs(aFig, 'loop', 'FAIL') && aFig?.spec === 'rig-parts-check/1' &&
        versionedLoop.err === null && JSON.stringify(rowOf(versionedLoop.ok, 'plain')?.accepted) === '["loop"]' &&
        has(versionedRequirement.err, 'SCENE_BUILD_GREEN', 'declared requirement(s) "reach_tip" not PASS') &&
        has(versionedGate.err, 'SCENE_BUILD_GREEN', 'gate is not accepted (the gate never is)'),
      JSON.stringify({ accepted: rowOf(versionedLoop.ok, 'plain')?.accepted, gate: codes(versionedGate.err), requirement: codes(versionedRequirement.err) }),
      'On a rig-parts-check/1 report declaring loop FAIL, compose accepts the named loop failure and refuses a failed gate or a named requirement.');

    // Issue #1373: compose reads bar_outcomes on rig-parts-check/1 reports and keeps barsNotMet on unversioned reports.
    const setupFailBlock = { status: 'FAIL', rgb_tolerance: 0, regions: [{ name: 'face', box: [0, 0, 10, 10], pixels: 100, diff_pixels: 5, max_pixels: 0, status: 'FAIL' }] };
    const stretchSkipBlock = { status: 'SKIP', reason: 'no idle frame shows any of the rig\'s 1 mesh(es): "cloth"' };
    writeSceneBuild(join(dir, 'setup-fail-alone'), 'plain', versionedWith({ SETUP_MATCHES_PAINTING: { status: 'FAIL' } }, { SETUP_MATCHES_PAINTING: setupFailBlock }));
    writeSceneBuild(join(dir, 'setup-fail-beside'), 'plain', versionedWith({ loop: { status: 'FAIL' }, SETUP_MATCHES_PAINTING: { status: 'FAIL' } }, { loop_max_diff: 7, SETUP_MATCHES_PAINTING: setupFailBlock }));
    writeSceneBuild(join(dir, 'stretch-skip-fail-alone'), 'plain', versionedWith({ TEXTURE_STRETCH: { status: 'FAIL' } }, { TEXTURE_STRETCH: stretchSkipBlock }));
    writeSceneBuild(join(dir, 'stretch-skip-fail-beside'), 'plain', versionedWith({ loop: { status: 'FAIL' }, TEXTURE_STRETCH: { status: 'FAIL' } }, { loop_max_diff: 7, TEXTURE_STRETCH: stretchSkipBlock }));
    const setupAlone = composeA(withPlain('setup-fail-alone'), ['loop']);
    const setupBeside = composeA(withPlain('setup-fail-beside'), ['loop']);
    const stretchAlone = composeA(withPlain('stretch-skip-fail-alone'), ['loop']);
    const stretchBeside = composeA(withPlain('stretch-skip-fail-beside'), ['loop']);
    const stretchAcceptedAlone = composeA(withPlain('stretch-skip-fail-alone'), ['TEXTURE_STRETCH']);
    const wantRefusal = (failedList: string, notAccepted: string): string =>
      `SCENE_BUILD_GREEN: character "plain" (${failedList.includes('loop') ? (failedList.includes('SETUP') ? 'setup-fail-beside' : 'stretch-skip-fail-beside') : (failedList.includes('SETUP') ? 'setup-fail-alone' : 'stretch-skip-fail-alone')}) — check/check.json says PASS false, gate_spine_html_green true, the bar(s) not met ${failedList}; accepted loop, and ${notAccepted} is not accepted — a build whose own check fails only accepted bars is required`;
    // Plant that restores the legacy reading (removing spec so compose falls back to barsNotMet): before #1373,
    // setup-fail-beside and stretch-skip-fail-beside were both accepted under --accept loop without naming the second red bar.
    writeSceneBuild(join(dir, 'setup-fail-beside-legacy-plant'), 'plain', redOn({ loop_max_diff: 7, SETUP_MATCHES_PAINTING: setupFailBlock }));
    writeSceneBuild(join(dir, 'stretch-skip-fail-beside-legacy-plant'), 'plain', redOn({ loop_max_diff: 7, TEXTURE_STRETCH: stretchSkipBlock }));
    const plantSetupLegacy = composeA(withPlain('setup-fail-beside-legacy-plant'), ['loop']);
    const plantStretchLegacy = composeA(withPlain('stretch-skip-fail-beside-legacy-plant'), ['loop']);
    const setupBesideCheck = readJsonFile(join(dir, 'setup-fail-beside', 'check', 'check.json')) ?? {};
    const stretchBesideCheck = readJsonFile(join(dir, 'stretch-skip-fail-beside', 'check', 'check.json')) ?? {};
    const wantLegacyTwoOne = 'SCENE_BUILD_GREEN: character "plain" (twobars) — check/check.json says PASS false, gate_spine_html_green true, the bar(s) not met loop, CHAIN_LAG; accepted loop, and CHAIN_LAG is not accepted — a build whose own check fails only accepted bars is required';
    say('SC1373_VERSIONED_BAR_OUTCOMES_REFUSE_UNACCEPTED_DECLARED_FAIL_BARS_AND_KEEP_LEGACY_WITHOUT_SPEC',
      setupAlone.err?.problems.length === 1 && problemLine(setupAlone.err.problems[0]) === wantRefusal('SETUP_MATCHES_PAINTING', 'SETUP_MATCHES_PAINTING') &&
        setupBeside.err?.problems.length === 1 && problemLine(setupBeside.err.problems[0]) === wantRefusal('loop, SETUP_MATCHES_PAINTING', 'SETUP_MATCHES_PAINTING') &&
        stretchAlone.err?.problems.length === 1 && problemLine(stretchAlone.err.problems[0]) === wantRefusal('TEXTURE_STRETCH', 'TEXTURE_STRETCH') &&
        stretchBeside.err?.problems.length === 1 && problemLine(stretchBeside.err.problems[0]) === wantRefusal('loop, TEXTURE_STRETCH', 'TEXTURE_STRETCH') &&
        stretchAcceptedAlone.err === null && JSON.stringify(rowOf(stretchAcceptedAlone.ok, 'plain')?.accepted) === '["TEXTURE_STRETCH"]' &&
        JSON.stringify(checkBarsFailed(setupBesideCheck)) === '["loop","SETUP_MATCHES_PAINTING"]' && JSON.stringify(barsNotMet(setupBesideCheck)) === '["loop"]' &&
        JSON.stringify(checkBarsFailed(stretchBesideCheck)) === '["loop","TEXTURE_STRETCH"]' && JSON.stringify(barsNotMet(stretchBesideCheck)) === '["loop"]' &&
        plantSetupLegacy.err === null && JSON.stringify(rowOf(plantSetupLegacy.ok, 'plain')?.accepted) === '["loop"]' &&
        plantStretchLegacy.err === null && JSON.stringify(rowOf(plantStretchLegacy.ok, 'plain')?.accepted) === '["loop"]' &&
        twoOne.err?.problems.length === 1 && problemLine(twoOne.err.problems[0]) === wantLegacyTwoOne,
      `setup alone: ${setupAlone.err?.problems[0] ? problemLine(setupAlone.err.problems[0]) : 'accepted'}; setup beside loop: ${setupBeside.err?.problems[0] ? problemLine(setupBeside.err.problems[0]) : 'accepted'}; stretch (legacy SKIP) alone: ${stretchAlone.err?.problems[0] ? problemLine(stretchAlone.err.problems[0]) : 'accepted'}; stretch beside loop: ${stretchBeside.err?.problems[0] ? problemLine(stretchBeside.err.problems[0]) : 'accepted'}; stretch accepted alone: ${JSON.stringify(rowOf(stretchAcceptedAlone.ok, 'plain')?.accepted)}; legacy plant accepted=${plantSetupLegacy.err === null && plantStretchLegacy.err === null}; unversioned twobars exact=${twoOne.err?.problems[0] ? problemLine(twoOne.err.problems[0]) === wantLegacyTwoOne : false}`,
      'issue #1373: on rig-parts-check/1 reports compose reads bar_outcomes (catching SETUP_MATCHES_PAINTING and degenerate-edge TEXTURE_STRETCH with legacy status SKIP), while reports without the spec keep barsNotMet byte-for-byte');

    const badCli = composeA(two(), ['LOOP', 'gate', '']);
    const badFile = composeA(two({ characters: [{ id: 'plain', build: 'plain', offset: [0, 20], accept: ['CHECK_LOOP_CLOSES'] }, { id: 'reach', build: 'reach', offset: [50, 10], accept: 'loop' }] }));
    const badRun = runCli(['compose', '--scene', scene(two()), '--out', join(dir, 'composed-bad-accept'), '--accept', 'loop,nope']);
    say(
      'SC42_AN_ACCEPT_NAME_THAT_IS_NO_BAR_CHECK_HOLDS_A_BUILD_TO_IS_REFUSED_BY_NAME',
      has(badCli.err, 'SCENE_ACCEPT_KNOWN', '--accept[0] — is "LOOP"') && has(badCli.err, 'SCENE_ACCEPT_KNOWN', "--accept[1] — is \"gate\", rig-c's gate") && has(badCli.err, 'SCENE_ACCEPT_KNOWN', '--accept[2] — is ""') &&
        has(badFile.err, 'SCENE_ACCEPT_KNOWN', 'scene.characters[0].accept[0] — is "CHECK_LOOP_CLOSES"') && has(badFile.err, 'SCENE_FIELD_TYPE', 'scene.characters[1].accept') &&
        badRun.status === 1 && (composeFail(badRun.out, 'SCENE_ACCEPT_KNOWN') ?? '').includes('--accept[1] — is "nope"'),
      `--accept LOOP,gate,"" -> ${badCli.err?.problems.length ?? 0} problem(s): ${badCli.err === null ? 'none' : problemLine(badCli.err.problems[0]).slice(0, 200)}; a character's accept ["CHECK_LOOP_CLOSES"] and another's "loop" -> ${codes(badFile.err)}; on the command line, --accept loop,nope -> exit ${badRun.status}, ${(composeFail(badRun.out, 'SCENE_ACCEPT_KNOWN') ?? 'no line').slice(0, 120)}`,
      "issue #203: never invent a value — a misspelt bar, a problem code in place of the bar's name, or the gate would otherwise accept nothing, or everything, silently; the names are check's own BARS list less the gate",
    );

    // The source check is planted, as in SC39-42; compose still gates and checks the actual composed rig.
    // A 10x6 root GAP is 60 cells, above its longer-side floor10. No new seam rendering is claimed here.
    const rootLine = motionSeamLine([{
      pair: 'coat|upperarm_r', a: 'coat', b: 'upperarm_r', declared: ['body root arm_r'],
      root: { limb: 'arm_r', bone: 'arm_r0', parent: 'chest' },
    }], ['idle'], 12, [{ pair: 'coat|upperarm_r', animation: 'idle', status: 'read', drawn: 13, banded: 13,
      opens: [12], px: [60], max_px: 60, under_floor: [],
      worst: { kind: 'gap', index: 12, px: 60, cell: 1, box: [37, 4, 47, 10] },
    }]);
    const rootFields = { [MOTION_SEAM_LINE]: rootLine };
    writeSceneBuild(join(dir, 'root-red'), 'plain', redOn(rootFields));
    writeSceneBuild(join(dir, 'root-gate-red'), 'plain', redOn(rootFields, false));
    writeSceneBuild(join(dir, 'root-ungated'), 'plain', {
      ...redOn(rootFields), rig: r => ((r.slots as Array<Record<string, unknown>>)[0].attachment = 'ghost'),
    });
    const rootSource = join(dir, 'root-red', 'check', 'check.json');
    const rootBefore = readFileSync(rootSource, 'utf8');
    const rootOut = join(dir, 'composed-root-accepted');
    const rootAccepted = runCli(['compose', '--scene', scene(withPlain('root-red')), '--out', rootOut, '--accept', MOTION_SEAM_LINE]);
    const rootBareOut = join(dir, 'composed-root-refused');
    const rootBare = runCli(['compose', '--scene', scene(withPlain('root-red')), '--out', rootBareOut]);
    const rootGateOut = join(dir, 'composed-root-gate-red');
    const rootGate = runCli(['compose', '--scene', scene(withPlain('root-gate-red')), '--out', rootGateOut, '--accept', MOTION_SEAM_LINE]);
    const rootGateNameOut = join(dir, 'composed-root-gate-name');
    const rootGateName = runCli(['compose', '--scene', scene(withPlain('root-red')), '--out', rootGateNameOut, '--accept', MOTION_SEAM_LINE + ',gate']);
    const rootUngatedOut = join(dir, 'composed-root-ungated');
    const rootUngated = runCli(['compose', '--scene', scene(withPlain('root-ungated')), '--out', rootUngatedOut, '--accept', MOTION_SEAM_LINE]);
    const rootReport = readJsonFile(join(rootOut, SCENE_REPORT_FILE));
    const rootAcceptedRow = (rootReport?.characters as Array<Record<string, unknown>> | undefined)?.find(c => c.id === 'plain');
    const rootComposedCheck = readJsonFile(join(rootOut, 'check', 'check.json'));
    say(
      'SC46_ROOT_SEAM_FAIL_CAN_BE_PREVIEWED_BY_NAME_BUT_NEVER_GREEN_OR_WITHOUT_RIGC_GATE',
      rootLine.roots?.status === 'FAIL' &&
        rootAccepted.status === 1 && rootAccepted.out.includes('FAILED SEAM_OVER_MOTION, accepted') &&
        rootAccepted.out.includes('not green, whatever the composed check reads') &&
        /^\[compose\]   rigc build --profile rig-play --pack\b[^\n]*: exit 0$/m.test(rootAccepted.out) &&
        JSON.stringify(rootAcceptedRow?.accepted) === JSON.stringify([MOTION_SEAM_LINE]) && rootComposedCheck?.PASS === true &&
        readFileSync(rootSource, 'utf8') === rootBefore && readJsonFile(rootSource)?.PASS === false &&
        barsNotMet(readJsonFile(rootSource) ?? {}).join(',') === MOTION_SEAM_LINE &&
        rootBare.status === 1 && composeFail(rootBare.out, 'SCENE_BUILD_GREEN') !== null && !existsSync(join(rootBareOut, 'rig')) &&
        rootGate.status === 1 && (composeFail(rootGate.out, 'SCENE_BUILD_GREEN') ?? '').includes('gate is not accepted (the gate never is)') && !existsSync(join(rootGateOut, 'rig')) &&
        rootGateName.status === 1 && (composeFail(rootGateName.out, 'SCENE_ACCEPT_KNOWN') ?? '').includes('rig-c\'s gate, which is never accepted') && !existsSync(join(rootGateNameOut, 'rig')) &&
        rootUngated.status === 1 && composeFail(rootUngated.out, 'COMPOSE_RIGC_GREEN') !== null && !existsSync(join(rootUngatedOut, 'rig')) && !existsSync(join(rootUngatedOut, SCENE_REPORT_FILE)),
      JSON.stringify({ accepted: { exit: rootAccepted.status, row: rootAcceptedRow?.accepted, composedPASS: rootComposedCheck?.PASS, output: rootAccepted.out },
        sourceUnchanged: readFileSync(rootSource, 'utf8') === rootBefore, withoutAccept: { exit: rootBare.status, refusal: composeFail(rootBare.out, 'SCENE_BUILD_GREEN') },
        sourceGate: { exit: rootGate.status, refusal: composeFail(rootGate.out, 'SCENE_BUILD_GREEN') },
        gateName: { exit: rootGateName.status, refusal: composeFail(rootGateName.out, 'SCENE_ACCEPT_KNOWN') },
        actualGate: { exit: rootUngated.status, refusal: composeFail(rootUngated.out, 'COMPOSE_RIGC_GREEN') } }),
      'issue #686: the documented compose --accept SEAM_OVER_MOTION path previews a root FAIL, preserves its source check and records acceptance; even a green composed check exits1. Neither a failed source gate, accepting gate by name, nor an actual composed rig-c gate refusal can emit a preview rig.',
    );

    // ---- stops on composed characters (issue #431) -------------------------
    {
      const stopPhys = [
        {
          type: 'physics',
          name: 'hem0_phys',
          bone: 'hem0',
          rotate: 1,
          inertia: 0.5,
          strength: 50,
          damping: 0.85,
          wind: 0,
          gravity: 0,
          mass: 1,
          mix: 1,
        },
        {
          type: 'physics',
          name: 'hem1_phys',
          bone: 'hem1',
          rotate: 1,
          inertia: 0.5,
          strength: 50,
          damping: 0.85,
          wind: 0,
          gravity: 0,
          mass: 1,
          mix: 1,
        },
      ];
      const stop1Entry = {
        chain: 'hem',
        links: ['hem0'] as [string],
        against: 'tgt',
        at: [4, 12] as [number, number],
        inward: 0,
        outward: 45,
      };
      const stop2Entry = {
        chain: 'hem',
        links: ['hem0', 'hem1'] as [string, string],
        against: 'tgt',
        at: [4, 12] as [number, number],
        inward: 0,
        outward: 45,
        lower: { inward: 0, outward: 30 },
      };
      const applyStopMotion = (m: Record<string, unknown>): void => {
        const tracks = (
          m.animations as {
            idle: {
              tracks: Array<{
                bone?: string;
                property: string;
                keys: Array<{ t: number; v: number[] }>;
              }>;
            };
          }
        ).idle.tracks;
        for (const t of tracks) {
          if ((t.bone === 'hem0' || t.bone === 'hem0_ctl') && t.property === 'rotate') {
            for (const k of t.keys) k.v = [(k.v[0] ?? 0) * 35];
          } else if ((t.bone === 'hem1' || t.bone === 'hem1_ctl') && t.property === 'rotate') {
            for (const k of t.keys) k.v = [(k.v[0] ?? 0) * 15];
          }
        }
        tracks.push({
          bone: 'tgt',
          property: 'translatex',
          keys: [
            { t: 0, v: [0] },
            { t: 1, v: [8] },
            { t: 2, v: [0] },
            { t: 3, v: [-8] },
            { t: 4, v: [0] },
          ],
        });
      };
      const writeStopBuild = (
        outDir: string,
        stops: unknown[] | undefined,
        constraints: unknown[],
      ): void => {
        const raw = {
          ...constraintConfig(constraints),
          ...(stops === undefined ? {} : { stops }),
        };
        const out = buildRig(
          parseConfig(raw as Parameters<typeof parseConfig>[0]),
          rigParts(),
          rigImages(),
        );
        const rig = JSON.parse(rigJsonText(out.rig)) as Record<string, unknown>;
        const motion = JSON.parse(rigJsonText(out.motion)) as Record<string, unknown>;
        applyStopMotion(motion);
        mkdirSync(join(outDir, 'rig', 'images'), { recursive: true });
        for (const [file, img] of out.images) {
          writeFileSync(join(outDir, 'rig', 'images', file), encodePngBytes(img));
        }
        writeFileSync(join(outDir, 'rig', 'rig.json'), rigJsonText(rig));
        writeFileSync(join(outDir, 'rig', 'motion.json'), rigJsonText(motion));
        writeFileSync(
          join(outDir, 'parts.json'),
          serializeParts({ ...rigParts(), scale_rig_per_source: 0.5 }),
        );
        mkdirSync(join(outDir, 'check'), { recursive: true });
        writeFileSync(
          join(outDir, 'check', 'check.json'),
          `${JSON.stringify({ gate_spine_html_green: true, PASS: true }, null, 1)}\n`,
        );
      };
      writeStopBuild(join(dir, 'stop1'), [stop1Entry], stopPhys.slice(0, 1));
      writeStopBuild(join(dir, 'stop2'), [stop2Entry], stopPhys);
      writeStopBuild(join(dir, 'nostop'), undefined, stopPhys.slice(0, 1));

      const stopSceneBody = two({
        characters: [
          { id: 'a', build: 'stop1', offset: [0, 20], scale: 0.5 },
          { id: 'b', build: 'stop2', offset: [50, 10], scale: 1 },
        ],
        order: ['a', 'b'],
      });
      const stopComp = compose(stopSceneBody);
      const stopOut = join(dir, 'composed-stops');
      const stopCli = runCli(['compose', '--scene', scene(stopSceneBody), '--out', stopOut]);
      const stopUnpref =
        stopComp.ok === null
          ? ['not-composed']
          : unprefixedNames(stopComp.ok.rig, stopComp.ok.motion, ['a', 'b'], true);
      const soloStop = compose({
        canvas: { width: 40, height: 40 },
        characters: [{ id: 'solo', build: 'stop2', offset: [0, 0], scale: 1 }],
        order: ['solo'],
      }).ok;
      const soloStopWant = readFileSync(join(dir, 'stop2', 'rig', 'rig.json'), 'utf8');
      const soloStopGot =
        soloStop === null
          ? ''
          : rigJsonText(
              sceneUnrenamed(soloStop.rig, 'solo', sceneCharacterRig('reach').rig.name, false),
            );
      const expectedStops = [
        {
          chain: 'a:hem',
          links: ['a:hem0'],
          against: 'a:tgt',
          at: [2, 6],
          inward: 0,
          outward: 45,
        },
        {
          chain: 'b:hem',
          links: ['b:hem0', 'b:hem1'],
          against: 'b:tgt',
          at: [4, 12],
          inward: 0,
          outward: 45,
          lower: { inward: 0, outward: 30 },
        },
      ];
      say(
        'SC43_COMPOSE_CARRIES_1_LINK_AND_2_LINK_STOPS_WITH_PREFIXED_NAMES_AND_SCALED_AGAINST_LOCAL_OFFSET',
        stopComp.err === null &&
          stopCli.status === 0 &&
          stopUnpref.length === 0 &&
          scaledStop(stop1Entry, 1) === stop1Entry &&
          JSON.stringify(stopComp.ok?.rig.stops) === JSON.stringify(expectedStops) &&
          soloStopWant === soloStopGot,
        `compose exit ${stopCli.status}; unprefixed: ${stopUnpref.length === 0 ? 'none' : stopUnpref.join(', ')}; stops: ${JSON.stringify(stopComp.ok?.rig.stops)}; solo identity: ${soloStopWant === soloStopGot ? 'byte-identical' : firstLineDiff(soloStopWant, soloStopGot) ?? 'differs'}`,
        'issue #431: stops are part of rig-c RigInput and must compose with prefixed chain/links/against names and against-local contact offsets scaled by the character scale',
      );

      // SC44: pose verification across the idle cycle — each composed member's
      // stop-driven bone world rotation matches its standalone build at every
      // frame, differs from the unclamped build, and diverges when stop.at is
      // left unscaled at scale 0.5.
      interface PoseGeom {
        frames: Array<{
          bones: Array<{
            name: string;
            a: number;
            c: number;
          }>;
        }>;
      }
      const rigcBin = findRigc(ROOT, process.env.PATH ?? '');
      const renderGeom = (rigDir: string, label: string): PoseGeom => {
        const bDir = join(dir, `build-${label}`);
        const rDir = join(dir, `render-${label}`);
        const bRes = spawnSync(
          rigcBin,
          [
            'build',
            '--rig',
            join(rigDir, 'rig.json'),
            '--motion',
            join(rigDir, 'motion.json'),
            '--out',
            bDir,
            ...packedBuildArgs(DEFAULT_PACK_MODE),
          ],
          { encoding: 'utf8', maxBuffer: 1 << 26 },
        );
        if (bRes.status !== 0) {
          throw new Error(`rigc build (${label}) failed: ${bRes.stdout}\n${bRes.stderr}`);
        }
        const rRes = spawnSync(
          rigcBin,
          [
            'render',
            '--candidate',
            bDir,
            '--animation',
            'idle',
            '--fps',
            '12',
            '--geometry',
            '--out',
            rDir,
          ],
          { encoding: 'utf8', maxBuffer: 1 << 26 },
        );
        if (rRes.status !== 0) {
          throw new Error(`rigc render (${label}) failed: ${rRes.stdout}\n${rRes.stderr}`);
        }
        return JSON.parse(readFileSync(join(rDir, 'idle', 'geometry.json'), 'utf8')) as PoseGeom;
      };
      const g1 = renderGeom(join(dir, 'stop1', 'rig'), 'g1');
      const g2 = renderGeom(join(dir, 'stop2', 'rig'), 'g2');
      const gNo = renderGeom(join(dir, 'nostop', 'rig'), 'gno');
      const gComp = JSON.parse(
        readFileSync(join(stopOut, 'check', 'idle_frames', 'idle', 'geometry.json'), 'utf8'),
      ) as PoseGeom;
      const rotSeries = (g: PoseGeom, boneName: string): number[] =>
        g.frames.map((f) => {
          const b = f.bones.find((x) => x.name === boneName);
          if (!b) throw new Error(`missing bone ${boneName}`);
          return (Math.atan2(b.c, b.a) * 180) / Math.PI;
        });
      const maxDiff = (xs: number[], ys: number[]): number =>
        xs.reduce((m, x, i) => Math.max(m, Math.abs(x - (ys[i] ?? 0))), 0);
      const s1Rot = rotSeries(g1, 'hem0_d');
      const s2Rot0 = rotSeries(g2, 'hem0_d');
      const s2Rot1 = rotSeries(g2, 'hem1_d');
      const noRot = rotSeries(gNo, 'hem0');
      const compARot = rotSeries(gComp, 'a:hem0_d');
      const compBRot0 = rotSeries(gComp, 'b:hem0_d');
      const compBRot1 = rotSeries(gComp, 'b:hem1_d');
      const diffA = maxDiff(s1Rot, compARot);
      const diffB0 = maxDiff(s2Rot0, compBRot0);
      const diffB1 = maxDiff(s2Rot1, compBRot1);
      const clampDelta = maxDiff(s1Rot, noRot);

      const unscaledRigDir = join(dir, 'composed-stops-unscaled');
      cpSync(join(stopOut, 'rig'), unscaledRigDir, { recursive: true });
      const unscaledRig = JSON.parse(
        readFileSync(join(unscaledRigDir, 'rig.json'), 'utf8'),
      ) as RigSpec;
      if (unscaledRig.stops?.[0]) {
        unscaledRig.stops[0].at = [4, 12];
      }
      writeFileSync(join(unscaledRigDir, 'rig.json'), rigJsonText(unscaledRig));
      const gUnscaled = renderGeom(unscaledRigDir, 'gunscaled');
      const unscaledDelta = maxDiff(s1Rot, rotSeries(gUnscaled, 'a:hem0_d'));

      say(
        'SC44_COMPOSED_STOP_CLAMPING_MATCHES_STANDALONE_WORLD_ROTATIONS_UNDER_OFFSET_AND_SCALE_AND_DIVERGES_IF_AT_IS_UNSCALED',
        diffA < 1e-3 &&
          diffB0 < 1e-3 &&
          diffB1 < 1e-3 &&
          clampDelta > 5 &&
          unscaledDelta > 2,
        `max |d rot|: a:hem0_d vs standalone ${diffA.toFixed(6)} deg, b:hem0_d ${diffB0.toFixed(6)} deg, b:hem1_d ${diffB1.toFixed(6)} deg; clamped vs unclamped ${clampDelta.toFixed(2)} deg; unscaled at [4, 12] on scale 0.5 character -> ${unscaledDelta.toFixed(2)} deg error`,
        'issue #431: stop.at is in the against bone local frame, so scaling by character scale (and not shifting by scene offset) preserves the stop aim geometry across every posed frame',
      );

      // SC45: planted malformed stops and unresolvable/other-character/root
      // references in stops are all collected and refused by name.
      writeSceneBuild(join(dir, 'stop-bad-shape'), 'reach', {
        rig: (r) => {
          r.stops = [
            {
              chain: 'hem',
              links: ['hem0'],
              against: 'tgt',
              at: [4, 12],
              inward: 30,
              outward: 10,
              extra: 1,
              lower: { inward: 0, outward: 10 },
            },
            {
              chain: 'hem2',
              links: ['hem0', 'hem1'],
              against: 'tgt',
              at: [4, 12],
              inward: 0,
              outward: 20,
            },
          ];
        },
      });
      writeSceneBuild(join(dir, 'stop-bad-ref'), 'plain', {
        rig: (r) => {
          r.stops = [
            {
              chain: 'hem',
              links: ['root'],
              against: 'tgt',
              at: [4, 12],
              inward: 0,
              outward: 45,
            },
            {
              chain: 'hem2',
              links: ['ghost_link'],
              against: 'ghost_against',
              at: [4, 12],
              inward: 0,
              outward: 45,
            },
          ];
        },
      });
      const badStopShape = compose(
        two({
          characters: [
            { id: 'a', build: 'stop-bad-shape', offset: [0, 20] },
            { id: 'b', build: 'reach', offset: [50, 10] },
          ],
          order: ['a', 'b'],
        }),
      );
      const badStopRef = compose(
        two({
          characters: [
            { id: 'a', build: 'stop-bad-ref', offset: [0, 20] },
            { id: 'b', build: 'reach', offset: [50, 10] },
          ],
          order: ['a', 'b'],
        }),
      );
      say(
        'SC45_MALFORMED_STOP_FIELDS_OTHER_CHARACTER_STOP_BONES_UNKNOWN_STOP_BONES_AND_ROOT_IN_STOPS_ARE_REFUSED_BY_NAME',
        has(badStopShape.err, 'SCENE_BUILD_FIELD_KNOWN', 'stops[0].extra') &&
          has(badStopShape.err, 'SCENE_BUILD_FIELD_KNOWN', 'is 30, above outward 10; inward <= outward is required') &&
          has(badStopShape.err, 'SCENE_BUILD_FIELD_KNOWN', 'on a 1-link stop; lower holds the links below the first') &&
          has(badStopShape.err, 'SCENE_BUILD_FIELD_KNOWN', 'is absent and required when the stop holds 2 links') &&
          has(badStopRef.err, 'SCENE_NAME_PREFIXED', 'character "a" rig.json stops[0] (stop "hem").against') &&
          has(badStopRef.err, 'SCENE_ROOT_SHARED', 'character "a" rig.json stops[0] (stop "hem")') &&
          has(badStopRef.err, 'SCENE_NAME_RESOLVES', 'character "a" rig.json stops[1] (stop "hem2").links[0]') &&
          has(badStopRef.err, 'SCENE_NAME_RESOLVES', 'character "a" rig.json stops[1] (stop "hem2").against'),
        `bad shape -> ${codes(badStopShape.err)} (${badStopShape.err?.problems.length ?? 0}); bad refs -> ${codes(badStopRef.err)} (${badStopRef.err?.problems.length ?? 0})`,
        'issue #431: every stop shape fault, bone belonging to another character, unresolvable bone reference, and shared-root reference in stops is collected and refused with its rule and field name',
      );
    }
    // #1344: only turn-emitted models are admitted; all plants alter generated JSON, never source.
    {
      const turn = writeTurnSceneBuild(join(dir, 'turn'), { motion: (m) => {
        const a = (m.animations as Record<string, { tracks: Array<{ group?: string; keys: Array<Record<string, unknown>> }>; deform?: Array<{ skin?: string }> }>).turn;
        const group = a.tracks.find(t => t.group === 'turn_units');
        if (group !== undefined) group.keys.find(k => k.t !== undefined && Array.isArray(k.v))!.v = { ear_r: [0], ear_l: [0] };
        if (a.deform !== undefined) a.deform[0].skin = 'default';
      } });
      const body = { canvas: { width: 160, height: 80 }, characters: [{ id: 'a', build: 'turn', offset: [0, 0] }, { id: 'b', build: 'turn', offset: [80, 0], scale: 0.5 }], order: ['a', 'b'] };
      const files = ['rig/rig.json', 'rig/motion.json', 'parts.json'];
      const before = files.map(p => createHash('sha256').update(readFileSync(join(turn, p))).digest('hex'));
      const composed = compose(body), C = composed.ok;
      const out = join(dir, 'turn-composed');
      const run = runCli(['compose', '--scene', scene(body), '--out', out]);
      const motion = C?.motion as unknown as { animations: Record<string, { tracks: Array<{ group?: string; keys: Array<{ v?: unknown; derive?: { depth: number | Record<string, number>; carried?: number; degrees: number } }> }>; deform?: Array<{ skin?: string; slot: string; attachment: string; keys: Array<{ vertices?: number[] }> }> }> } | undefined;
      const a = motion?.animations['a:turn'], b = motion?.animations['b:turn'];
      const leftovers = C === null ? ['not composed'] : unprefixedNames(C.rig, C.motion, ['a', 'b'], false);
      const gate = readJsonFile(join(out, 'check', 'check.json'));
      const turnRig = JSON.parse(readFileSync(join(turn, 'rig', 'rig.json'), 'utf8')) as RigSpec;
      const sourceCombinations = turnRig.invariants?.deformSliderCombinations ?? [];
      const expectedCombinations = ['a', 'b'].flatMap(id => sourceCombinations.map(({ inputs }) => ({
        inputs: inputs.map(({ slider, value }) => ({ slider: `${id}:${slider}`, value })),
      })));
      const sceneCombinations = C?.rig.invariants?.deformSliderCombinations;
      say('SC53_TWO_TURN_CHARACTERS_GATE_WITH_PREFIXED_NESTED_REFERENCES',
        run.status === 0 && gate?.PASS === true && C !== null && leftovers.length === 0 &&
          (C.rig.constraints ?? []).filter(c => c.type === 'slider').every(c => String(c.animation).startsWith(String(c.name).startsWith('a:') ? 'a:' : 'b:')) && a?.deform?.[0].skin === 'default' &&
          sourceCombinations.length > 0 && JSON.stringify(sceneCombinations) === JSON.stringify(expectedCombinations),
        `exit ${run.status}; gate ${String(gate?.gate_spine_html_green)}; entry ${JSON.stringify(gate?.rigc_entry)}; unprefixed ${leftovers.join('; ') || 'none'}; shared skin ${a?.deform?.[0].skin}; ${sourceCombinations.length} source tuples, ${sceneCombinations?.length ?? 0} scene tuples`,
        'Turn references stay inside each character, including the slider combinations and their original input angles.');
      const da = a?.tracks.find(t => t.group === 'a:turn_units')?.keys.find(k => k.derive)?.derive;
      const db = b?.tracks.find(t => t.group === 'b:turn_units')?.keys.find(k => k.derive)?.derive;
      const va = a?.deform?.find(d => d.slot === 'a:hair_back')?.keys.find(k => k.vertices)?.vertices;
      const vb = b?.deform?.find(d => d.slot === 'b:hair_back')?.keys.find(k => k.vertices)?.vertices;
      const values = a?.tracks.find(t => t.group === 'a:turn_units')?.keys.find(k => k.v !== undefined && !Array.isArray(k.v))?.v;
      say('SC54_TURN_DEPTHS_CARRIED_LENGTHS_AND_DEFORM_OFFSETS_SCALE_BUT_DEGREES_DO_NOT',
        da !== undefined && db !== undefined && typeof da.depth === 'object' && typeof db.depth === 'object' &&
          db.depth['b:ear_r'] === da.depth['a:ear_r'] / 2 && db.carried === (da.carried ?? 0) / 2 && db.degrees === da.degrees &&
          va !== undefined && vb !== undefined && va.length === vb.length && va.some(v => v !== 0) && va.every((v, i) => Math.abs(v / 2 - vb[i]) <= 0.000001) &&
          JSON.stringify(values) === JSON.stringify({ 'a:ear_r': [0], 'a:ear_l': [0] }),
        `depth ${JSON.stringify(da?.depth)} -> ${JSON.stringify(db?.depth)}; carried ${da?.carried} -> ${db?.carried}; offsets ${va?.length ?? 0}; member values ${JSON.stringify(values)}`,
        'issue #1344: scalar depths and carried are lengths; map keys are names; angles and times stay');
      const planted = (name: string, opts: Parameters<typeof writeTurnSceneBuild>[1]) => {
        writeTurnSceneBuild(join(dir, name), opts);
        return { ...body, characters: [{ id: 'a', build: name, offset: [0, 0] }] , order: ['a'] };
      };
      const unknownBody = planted('turn-unknown', { motion: (m) => {
        const a = (m.animations as Record<string, { tracks: Array<{ keys: Array<{ derive?: { depth: unknown } }> }> }>).turn;
        const d = a.tracks.flatMap(t => t.keys).find(k => k.derive !== undefined && typeof k.derive.depth === 'object')!.derive!;
        (d.depth as Record<string, number>).ghost = 1;
      } });
      const unknownOut = join(dir, 'turn-unknown-out');
      const unknown = runCli(['compose', '--scene', scene(unknownBody), '--out', unknownOut]);
      say('SC55_UNKNOWN_TURN_MEMBER_IS_REFUSED_BEFORE_EMIT', unknown.status === 1 && unknown.out.includes('SCENE_NAME_RESOLVES') && unknown.out.includes('ghost') && !existsSync(join(unknownOut, 'rig')) && !existsSync(join(unknownOut, SCENE_REPORT_FILE)),
        `exit ${unknown.status}; named ghost ${unknown.out.includes('ghost')}; rig written ${existsSync(join(unknownOut, 'rig'))}`,
        'issue #1344: an unknown nested reference cannot reach emitted output');
      const unsupported = compose(planted('turn-unsupported', { motion: (m) => {
        const a = (m.animations as Record<string, { tracks: Array<{ keys: Array<Record<string, unknown>> }>; deform: Array<{ keys: Array<Record<string, unknown>> }> }>).turn;
        const d = a.tracks.flatMap(t => t.keys).find(k => k.derive !== undefined)!.derive as Record<string, unknown>; d.extra = 1;
        a.deform[0].keys[0] = { t: 0, transform: { kind: 'affine', degrees: 0, depth: true, scale: [1, 1] } };
      } }));
      say('SC56_UNSUPPORTED_DERIVE_AND_DEFORM_TRANSFORM_FIELDS_STILL_REFUSE',
        has(unsupported.err, 'SCENE_BUILD_FIELD_KNOWN', '.derive.extra') && has(unsupported.err, 'SCENE_BUILD_FIELD_KNOWN', '.transform.scale') && has(unsupported.err, 'SCENE_BUILD_FIELD_KNOWN', '.transform.kind'),
        codes(unsupported.err), 'issue #1344: accepting turn does not admit Core models or unknown nested fields');
      const missing = compose(planted('turn-missing', { rig: r => {
        const c = (r.constraints as Array<Record<string, unknown>>).find(c => c.type === 'slider')!; c.animation = 'ghost_animation';
      }, motion: m => {
        const d = (m.animations as Record<string, { deform: Array<Record<string, unknown>> }>).turn.deform[0]; d.slot = 'ghost_slot'; d.attachment = 'ghost_attachment'; d.skin = 'ghost_skin';
      } }));
      say('SC57_SLIDER_ANIMATION_AND_DEFORM_TARGET_MISSES_ARE_NAMED', ['ghost_animation', 'ghost_slot', 'ghost_attachment', 'ghost_skin'].every(n => has(missing.err, 'SCENE_NAME_RESOLVES', n)),
        codes(missing.err), 'issue #1344: animations, slots, attachments and the shared default skin resolve before emit');
      const mutant = C === null ? null : structuredClone(C);
      if (mutant !== null) {
        const comboInput = mutant.rig.invariants?.deformSliderCombinations?.[0]?.inputs[0];
        if (comboInput !== undefined) comboInput.slider = comboInput.slider.slice('a:'.length);
        (mutant.rig.constraints ?? []).find(c => c.type === 'slider')!.animation = 'turn';
        const ma = (mutant.motion.animations as unknown as Record<string, { deform: Array<{ slot: string; attachment: string }>; tracks: Array<{ keys: Array<{ derive?: { depth: unknown } }> }> }> )['a:turn'];
        ma.deform[0].attachment = 'hair_back';
        const d = ma.tracks.flatMap(t => t.keys).find(k => k.derive !== undefined && typeof k.derive.depth === 'object')!.derive!; (d.depth as Record<string, number>).ear_r = 1;
      }
      const caught = mutant === null ? [] : unprefixedNames(mutant.rig, mutant.motion, ['a', 'b'], false);
      say('SC58_PREFIX_TOTALITY_DETECTS_BARE_SLIDER_DEFORM_AND_MEMBER_REFERENCES',
        caught.some(x => x.includes('animation')) && caught.some(x => x.includes('deform attachment')) && caught.some(x => x.includes('key member')) &&
          caught.some(x => x.startsWith('invariants.deformSliderCombinations slider ')),
        caught.join('; '), 'The prefix check reads references inside tracks and slider combinations.');
      const mismatch = compose(planted('turn-wrong-member', { motion: m => {
        const a = (m.animations as Record<string, { tracks: Array<{ keys: Array<{ derive?: { depth: unknown } }> }> }>).turn;
        const d = a.tracks.flatMap(t => t.keys).find(k => k.derive !== undefined && typeof k.derive.depth === 'object')!.derive!; (d.depth as Record<string, number>).head = 1;
      } }));
      const after = files.map(p => createHash('sha256').update(readFileSync(join(turn, p))).digest('hex'));
      say('SC59_A_KNOWN_BONE_OUTSIDE_THE_TRACK_MEMBERS_REFUSES_AND_INPUT_BYTES_STAY', has(mismatch.err, 'SCENE_NAME_RESOLVES', 'not a member') && JSON.stringify(before) === JSON.stringify(after),
        `wrong member ${codes(mismatch.err)}; input hashes unchanged ${JSON.stringify(before) === JSON.stringify(after)}`,
        'issue #1344: a bone existing elsewhere is not a member of this track, and composition never mutates its checked input');
    }
    // #1344 review regression: idle is shared, including when a slider targets it.
    {
      writeSceneBuild(join(dir, 'idle-slider'), 'plain', { rig: r => {
        r.constraints = [{ type: 'slider', name: 'idle_dial', animation: 'idle', bone: 'body', property: 'rotate', from: 0, to: 1, local: true }];
      } });
      const body = two({ characters: [{ id: 'plain', build: 'idle-slider', offset: [0, 20] }], order: ['plain'] });
      const out = join(dir, 'idle-slider-out');
      const run = runCli(['compose', '--scene', scene(body), '--out', out]);
      const C = compose(body).ok;
      const mutant = C === null ? null : structuredClone(C);
      if (mutant !== null) (mutant.rig.constraints ?? []).find(c => c.type === 'slider')!.animation = 'bare_animation';
      const caught = mutant === null ? [] : unprefixedNames(mutant.rig, mutant.motion, ['plain'], true);
      say('SC63_SLIDER_IDLE_STAYS_SHARED_AND_COMPOSES_THROUGH_THE_GATE',
        run.status === 0 && C !== null && (C.rig.constraints ?? []).find(c => c.type === 'slider')?.animation === 'idle' &&
          Object.keys(C.motion.animations).join(',') === 'idle' && unprefixedNames(C.rig, C.motion, ['plain'], true).length === 0 && caught.some(x => x.includes('animation')),
        `compose ${run.status}; slider ${String(C?.rig.constraints?.find(c => c.type === 'slider')?.animation)}; planted bare reference ${caught.join('; ')}; ${sceneBarLines(run.out, join(out, 'check'))}`,
        'issue #1344: idle is the shared scene animation; only other animation names are prefixed, and a bare non-idle reference still fails totality');
    }
    // #1344 widened: invoke the real rig command on the synthetic depth producer inputs.
    {
      const f = sceneTurnFixture(true);
      const input = writeSceneProducerInput(join(dir, 'producer-input'), f);
      const build = join(dir, 'producer-build');
      mkdirSync(build, { recursive: true });
      const rig = runCli(['rig', '--config', input.config, '--parts', input.parts, '--out', join(build, 'rig')]);
      const body = { canvas: { width: 160, height: 80 }, characters: [{ id: 'a', build, offset: [0, 0] }, { id: 'b', build, offset: [80, 0] }], order: ['a', 'b'] };
      const uncheckedBuild = join(dir, 'producer-unchecked');
      if (rig.status === 0) fs.cpSync(join(build, 'rig'), join(uncheckedBuild, 'rig'), { recursive: true });
      mkdirSync(uncheckedBuild, { recursive: true });
      writeFileSync(join(uncheckedBuild, 'parts.json'), serializeParts(f.parts));
      const unchecked = compose({ ...body, characters: [{ id: 'a', build: uncheckedBuild, offset: [0, 0] }], order: ['a'] });
      const checked = rig.status === 0 ? runCli(['check', '--rig', join(build, 'rig'), '--out', join(build, 'check')]) : { status: null, out: 'rig failed' };
      writeFileSync(join(build, 'parts.json'), serializeParts(f.parts));
      const out = join(dir, 'producer-composed');
      const run = checked.status === 0 ? runCli(['compose', '--scene', scene(body), '--out', out]) : { status: null, out: 'check failed' };
      const C = checked.status === 0 ? compose(body).ok : null;
      const source = readJsonFile(join(build, 'rig', 'rig.json')) as unknown as RigSpec | null;
      const generator = C?.rig.skins.default['a:face']?.['a:face'];
      const depth = generator !== undefined && 'generator' in generator ? generator.generator?.depth : undefined;
      say('SC60_REAL_RIG_DEPTH_TURN_PRODUCER_REQUIRES_CHECK_THEN_COMPOSES',
        rig.status === 0 && checked.status === 0 && run.status === 0 && C !== null && source !== null &&
          has(unchecked.err, 'SCENE_BUILD_PRESENT', 'check.json') && unprefixedNames(C.rig, C.motion, ['a', 'b'], false).length === 0 &&
          C.rig.invariants?.meshSlots === (source.invariants?.meshSlots ?? 0) * 2 && C.rig.invariants?.meshTriangles === source.invariants?.meshTriangles && depth?.image === 'a.face_depth.png' &&
          readFileSync(join(out, 'rig', 'images', 'a.face_depth.png')).equals(readFileSync(join(build, 'rig', 'images', 'face_depth.png'))),
        `rig ${rig.status}; unchecked ${codes(unchecked.err)}; check ${checked.status}; compose ${run.status}; budget ${JSON.stringify(C?.rig.invariants)}; depth ${JSON.stringify(depth)}; ${sceneBarLines(run.out, join(out, 'check'))}`,
        'issue #1344: real CLI producer and Core gate, then real check; no hand-written PASS receipt admits this input');
      // Reuse SC60's producer; a generator's named depth image is an input too.
      const recordScene = scene({ ...body, characters: [{ id: 'a', build, offset: [0, 0] }], order: ['a'] });
      const depthPath = join(build, 'rig', 'images', 'face_depth.png');
      let depthBound = false, depthMoved = false, depthMissing = false;
      if (checked.status === 0 && existsSync(depthPath)) {
        const saved = readFileSync(depthPath);
        try {
          const original = composeFromFiles(recordScene).runRecord;
          const entry = original.characters[0].files.find(f => f.path === 'rig/images/face_depth.png');
          depthBound = entry?.sha256 === createHash('sha256').update(saved).digest('hex');
          const changed = Buffer.concat([saved, Buffer.from([1])]);
          writeFileSync(depthPath, changed);
          const next = composeFromFiles(recordScene).runRecord;
          const expected = structuredClone(original);
          const expectedDepth = expected.characters[0].files.find(f => f.path === 'rig/images/face_depth.png');
          if (expectedDepth !== undefined) expectedDepth.sha256 = createHash('sha256').update(changed).digest('hex');
          depthMoved = rigJsonText(expected) === rigJsonText(next) && rigJsonText(original) !== rigJsonText(next);
          rmSync(depthPath);
          const error = refusals(() => composeFromFiles(recordScene));
          depthMissing = has(error, 'SCENE_BUILD_PRESENT', 'face_depth.png');
        } finally { writeFileSync(depthPath, saved); }
      }
      say('SC115_GENERATOR_DEPTH_IMAGE_IS_BOUND_AND_ITS_MUTATION_AND_MISSING_INPUT_ARE_ISOLATED',
        run.status === 0 && depthBound && depthMoved && depthMissing,
        `depth bound ${depthBound}; isolated added byte ${depthMoved}; missing named ${depthMissing}`,
        'issue #1348: reuse the real SC60 producer; the depth filename comes from its skin generator, not a directory inventory');
      const scaled = checked.status === 0 ? compose({ ...body, characters: [{ id: 'a', build, offset: [0, 0], scale: 0.5 }], order: ['a'] }) : { err: null };
      say('SC61_DEPTH_GRID_SCALE_WITHOUT_A_GEOMETRY_SCALE_CONTRACT_IS_REFUSED',
        has(scaled.err, 'SCENE_SCALE_EXACT', 'image-sized depth grid'), codes(scaled.err),
        'issue #1344: a grid is generated in image-sized bind units; scaling its offsets alone is not exact; rebuild at assemble.rig_scale');
      const fold = sceneFoldProducerFixture();
      const foldInput = writeSceneProducerInput(join(dir, 'fold-input'), fold);
      const foldBuild = join(dir, 'fold-build'); mkdirSync(foldBuild, { recursive: true });
      const folded = runCli(['rig', '--config', foldInput.config, '--parts', foldInput.parts, '--out', join(foldBuild, 'rig')]);
      const foldCheck = folded.status === 0 ? runCli(['check', '--rig', join(foldBuild, 'rig'), '--out', join(foldBuild, 'check')]) : { status: null, out: 'rig failed' };
      writeFileSync(join(foldBuild, 'parts.json'), serializeParts(fold.parts));
      const permitted = foldCheck.status === 0 ? compose({ ...body, characters: [{ id: 'a', build: foldBuild, offset: [0, 0] }], order: ['a'] }) : { ok: null, err: null };
      say('SC62_REAL_PRODUCER_INHERIT_AND_FOLD_EXEMPTION_NAMES_ARE_PRESERVED',
        folded.status === 0 && foldCheck.status === 0 && permitted.err === null && permitted.ok?.rig.bones.some(b => b.name === 'a:body' && b.inherit === 'normal') === true && permitted.ok?.rig.invariants?.deformMayFold?.[0]?.slot === 'a:cloth',
        `rig ${folded.status}; check ${foldCheck.status}; refusal ${codes(permitted.err)}; exemption ${JSON.stringify(permitted.ok?.rig.invariants?.deformMayFold)}`,
        'issue #1344: the actual automatic mesh producer emits inherit and the declared fold exemption; no input rig is hand patched');

    }
    // #1352: compose accepts --page-size <px>, forwards it to both packed rigc builds, records pack_mode.page_size
    // only when given, and leaves argv and output bytes unchanged when absent.
    {
      const why = 'issue #1352: compose accepts --page-size <px>, forwards it to rigc build --pack in both the compose gate and check, records pack_mode.page_size in scene.json and check/check.json only when given, and preserves every argv and output byte when absent';
      const widePng = 'wide-plate-2100.png';
      writeFlatPlate(join(dir, widePng), 2100, 60, [48, 64, 80]);
      const wideBody = two();
      delete wideBody.plate;
      const wideScene = scene({
        ...wideBody,
        plates: [{ name: 'backdrop', image: widePng, provenance: 'generated', at: [0, 0], opaque_backdrop: true }],
        order: ['backdrop', 'plain', 'reach'],
      });
      const wideRedOut = join(dir, 'wide-red');
      const wideRed = runCli(['compose', '--scene', wideScene, '--out', wideRedOut]);
      const wideGreenOut = join(dir, 'wide-green-4096');
      const wideGreen = runCli(['compose', '--scene', wideScene, '--out', wideGreenOut, '--page-size', '4096']);
      const wideSceneReport = readJsonFile(join(wideGreenOut, SCENE_REPORT_FILE));
      const wideCheckReport = readJsonFile(join(wideGreenOut, 'check', 'check.json'));
      say(
        'SC97_OVERSIZED_NAMED_PLATE_REFUSES_AT_DEFAULT_PAGE_AND_COMPOSES_WITH_PAGE_SIZE',
        wideRed.status === 1 &&
          composeFail(wideRed.out, 'COMPOSE_RIGC_GREEN') !== null &&
          wideRed.out.includes('CE_ATLAS_REGION_EXCEEDS_PAGE') &&
          !existsSync(join(wideRedOut, 'rig')) &&
          !existsSync(join(wideRedOut, SCENE_REPORT_FILE)) &&
          !existsSync(join(wideRedOut, 'check')) &&
          wideGreen.status === 0 &&
          wideCheckReport?.gate_spine_html_green === true &&
          wideCheckReport?.PASS === true &&
          JSON.stringify(wideSceneReport?.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":4096}' &&
          JSON.stringify(wideCheckReport?.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":4096}',
        `2100x60 plate without --page-size -> exit ${wideRed.status}, ${(composeFail(wideRed.out, 'COMPOSE_RIGC_GREEN') ?? '').slice(0, 180)}; with --page-size 4096 -> exit ${wideGreen.status}, scene.json pack_mode=${JSON.stringify(wideSceneReport?.pack_mode)}, check.json pack_mode=${JSON.stringify(wideCheckReport?.pack_mode)}, PASS=${String(wideCheckReport?.PASS)}`,
        why,
      );

      const bin = suiteRigc();
      const runRecordedCompose = (pageSize?: number): { rigArgv: string[][]; checkArgv: string[][]; outDir: string; result: ReturnType<typeof composeStage> } => {
        const rigArgv: string[][] = [];
        const checkArgv: string[][] = [];
        const rec = (sink: string[][]): RigcRunner =>
          rigcRunnerAt(bin, (b, a) => {
            if (a[0] === 'build' && a.includes('--pack')) sink.push([...a]);
            return spawnRigc(b, a);
          });
        const outDir = join(dir, `compose-ps-${pageSize ?? 'default'}`);
        const scratchDir = join(dir, `compose-ps-scratch-${pageSize ?? 'default'}`);
        const result = composeStage(
          { scene: sceneFile, out: outDir, ...(pageSize === undefined ? {} : { pageSize }) },
          { rig: rec(rigArgv), check: rec(checkArgv), checkBin: bin, scratch: scratchDir },
          () => {},
        );
        return { rigArgv, checkArgv, outDir, result };
      };
      const withoutPs = runRecordedCompose(undefined);
      const withPs4096 = runRecordedCompose(4096);
      const tailWithout = ['--profile', GATE_PROFILE, '--pack', '--page-edges', 'free', '--pack-shape', 'polygon'];
      const tailWith = [...tailWithout, '--page-size', '4096'];
      const stripPaths = (a: readonly string[]): string[] => a.map((x, i) => (a[i - 1] === '--out' || a[i - 1] === '--rig' || a[i - 1] === '--motion' || a[i - 1] === '--report' ? '<path>' : x));
      say(
        'SC98_COMPOSE_STAGE_THREADS_PAGE_SIZE_TO_RIGC_ARGV_AND_OMITS_IT_WHEN_ABSENT',
        withoutPs.result.stoppedAt === null &&
          withPs4096.result.stoppedAt === null &&
          withoutPs.rigArgv.length === 1 &&
          withoutPs.checkArgv.length === 1 &&
          withoutPs.checkArgv[0].includes('--report') &&
          [...withoutPs.rigArgv, ...withoutPs.checkArgv].every((a) => !a.includes('--page-size') && JSON.stringify(a.slice(-tailWithout.length)) === JSON.stringify(tailWithout)) &&
          withPs4096.rigArgv.length === 1 &&
          withPs4096.checkArgv.length === 1 &&
          withPs4096.checkArgv[0].includes('--report') &&
          [...withPs4096.rigArgv, ...withPs4096.checkArgv].every((a) => JSON.stringify(a.slice(-tailWith.length)) === JSON.stringify(tailWith)) &&
          withoutPs.rigArgv.every((a, i) => JSON.stringify([...stripPaths(a), '--page-size', '4096']) === JSON.stringify(stripPaths(withPs4096.rigArgv[i]))) &&
          withoutPs.checkArgv.every((a, i) => JSON.stringify([...stripPaths(a), '--page-size', '4096']) === JSON.stringify(stripPaths(withPs4096.checkArgv[i]))) &&
          JSON.stringify(withoutPs.result.composed?.report.pack_mode) === '{"page_edges":"free","pack_shape":"polygon"}' &&
          !('page_size' in (withoutPs.result.composed?.report.pack_mode ?? {})) &&
          JSON.stringify(withPs4096.result.composed?.report.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":4096}' &&
          JSON.stringify(withoutPs.result.check?.figures.pack_mode) === '{"page_edges":"free","pack_shape":"polygon"}' &&
          JSON.stringify(withPs4096.result.check?.figures.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":4096}',
        `without flag (rig ${withoutPs.rigArgv.length}, check ${withoutPs.checkArgv.length}): tail ${JSON.stringify(withoutPs.rigArgv[0]?.slice(-tailWithout.length))}; with --page-size 4096 (rig ${withPs4096.rigArgv.length}, check ${withPs4096.checkArgv.length}): tail ${JSON.stringify(withPs4096.rigArgv[0]?.slice(-tailWith.length))}; scene.json pack_mode without=${JSON.stringify(withoutPs.result.composed?.report.pack_mode)}, with=${JSON.stringify(withPs4096.result.composed?.report.pack_mode)}`,
        why,
      );

      const relFiles = [
        'rig/rig.json',
        'rig/motion.json',
        ...readdirSync(join(out, 'rig', 'images')).sort().map((f) => `rig/images/${f}`),
        SCENE_REPORT_FILE,
        'check/check.json',
        'check/build/skeleton.json',
        'check/build/skeleton.atlas',
        'check/build/skeleton.png',
      ];
      const sc20Snapshot = new Map(relFiles.map((rel) => [rel, readFileSync(join(out, rel))]));
      const sameAtOtherOut = relFiles.every((rel) => {
        if (!existsSync(join(withoutPs.outDir, rel))) return false;
        return readFileSync(join(withoutPs.outDir, rel)).equals(sc20Snapshot.get(rel)!);
      });
      composeStage(
        { scene: sceneFile, out },
        { rig: rigcRunnerAt(bin, spawnRigc), check: rigcRunnerAt(bin, spawnRigc), checkBin: bin, scratch: join(dir, 'compose-ps-same-out-scratch') },
        () => {},
      );
      const byteMatches = sameAtOtherOut && relFiles.every((rel) => existsSync(join(out, rel)) && readFileSync(join(out, rel)).equals(sc20Snapshot.get(rel)!));
      say(
        'SC99_COMPOSE_WITHOUT_PAGE_SIZE_WRITES_BYTE_IDENTICAL_OUTPUTS',
        byteMatches && !readFileSync(join(withoutPs.outDir, SCENE_REPORT_FILE), 'utf8').includes('"page_size"') && !readFileSync(join(withoutPs.outDir, 'check', 'check.json'), 'utf8').includes('"page_size"'),
        `checked ${relFiles.length} output files (${relFiles.join(', ')}) against SC20 baseline: byte-identical=${byteMatches}`,
        why,
      );

      const badVals = ['0', 'abc', '-1', '1.5', ''] as const;
      const badRuns = badVals.map((val, i) => {
        const badOut = join(dir, `compose-bad-ps-${i}`);
        const r = runCli(['compose', '--scene', sceneFile, '--out', badOut, '--page-size', val]);
        const wantLine = `  FAIL  ${PACK_PAGE_SIZE}: --page-size — ${JSON.stringify(val)} found; a positive integer is required (see rig-parts guide ${PACK_PAGE_SIZE})`;
        return { val, r, badOut, wantLine, ok: r.status === 1 && r.out.split('\n').includes(wantLine) && !existsSync(badOut) };
      });
      const stageBadOut = join(dir, 'compose-bad-stage-0');
      const stageBadErr = refusals(() =>
        composeStage(
          { scene: sceneFile, out: stageBadOut, pageSize: 0 },
          { rig: rigcRunnerAt(bin, spawnRigc), check: rigcRunnerAt(bin, spawnRigc), checkBin: bin, scratch: join(dir, 'compose-bad-stage-scratch') },
          () => {},
        ),
      );
      const barePs = runCli(['compose', '--scene', sceneFile, '--out', join(dir, 'compose-bare-ps'), '--page-size']);
      const twicePs = runCli(['compose', '--scene', sceneFile, '--out', join(dir, 'compose-twice-ps'), '--page-size', '1024', '--page-size', '2048']);
      say(
        'SC100_BAD_PAGE_SIZE_IS_REFUSED_AS_PACK_PAGE_SIZE_THROUGH_COMPOSE',
        badRuns.every((b) => b.ok) &&
          has(stageBadErr, PACK_PAGE_SIZE, '0 found; a positive integer is required') &&
          !existsSync(stageBadOut) &&
          barePs.status === 2 &&
          barePs.out.includes('USAGE: --page-size needs a value') &&
          twicePs.status === 2 &&
          twicePs.out.includes('USAGE: --page-size is given twice'),
        `${badRuns.map((b) => `${JSON.stringify(b.val)}:exit=${b.r.status}`).join(', ')}; composeStage(pageSize:0): ${codes(stageBadErr)}; bare: exit ${barePs.status}; twice: exit ${twicePs.status}`,
        why,
      );

      // Issue #1350: consumer path controls (SC117–SC121).
      const req1350 = join(dir, 'req-1350.json');
      writeRequirements(req1350, {
        requirements: [
          { name: 'SWAY', kind: 'range', animation: 'idle', bone: 'body', lo_degrees: -5, hi_degrees: 5 },
        ],
        motion_seams: [{ part: 'cloth', neighbour: 'eye' }],
        boundary_colour: { max_step_excess: 255 },
        behind_seams: { threshold: 255, allowance: 100, pairs: [{ part: 'cloth', neighbour: 'eye' }] },
      });
      const checkBuild1350 = writeSceneBuild(join(dir, 'check-1350-build'), 'plain');
      const incompletePartsErr = refusals(() =>
        checkStage(
          { rig: join(checkBuild1350, 'rig'), parts: checkBuild1350, out: join(dir, 'check-1350-incomplete'), noExtremes: true },
          rigcRunnerAt(bin, spawnRigc),
          bin,
          () => {},
        ),
      );
      mkdirSync(join(checkBuild1350, 'parts'), { recursive: true });
      for (const [name, img] of rigImages()) {
        writeFileSync(join(checkBuild1350, 'parts', `${name}.png`), encodePngBytes(img));
      }
      const noReqLines: string[] = [];
      const noReqOut = join(dir, 'check-1350-no-req');
      const noReqReport = checkStage(
        { rig: join(checkBuild1350, 'rig'), parts: checkBuild1350, out: noReqOut, noExtremes: true },
        rigcRunnerAt(bin, spawnRigc),
        bin,
        (l) => noReqLines.push(l),
      );
      const withReqLines: string[] = [];
      const withReqOut = join(dir, 'check-1350-with-req');
      const withReqReport = checkStage(
        { rig: join(checkBuild1350, 'rig'), parts: checkBuild1350, requirements: req1350, out: withReqOut, noExtremes: true },
        rigcRunnerAt(bin, spawnRigc),
        bin,
        (l) => withReqLines.push(l),
      );
      const authoring1350 = readFileSync(join(ROOT, 'docs/AUTHORING.md'), 'utf8');
      const stability1350 = readFileSync(join(ROOT, 'docs/STABILITY.md'), 'utf8');
      const canonicalCheckCmd = 'rig-parts check --rig <build>/rig --parts <build> --source <painting.png> --requirements <requirements.json> --out <build>/check';
      const seamMotionSkipLine = 'SEAM_OVER_MOTION: SKIP — no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts';
      const docsMatch1350 =
        authoring1350.includes(canonicalCheckCmd) &&
        !authoring1350.includes('--parts <assembled-inputs>') &&
        authoring1350.includes(UNDECLARED_BOUNDARY_COLOUR_REASON) &&
        authoring1350.includes(UNDECLARED_BEHIND_SEAM_REASON) &&
        authoring1350.includes(UNDECLARED_SETUP_PAINTING_REASON) &&
        authoring1350.includes('no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts') &&
        authoring1350.includes('complete assemble folder') &&
        authoring1350.includes('<out>/check/build/') &&
        authoring1350.includes('the same filename as a typical input `--scene scene.json` file') &&
        authoring1350.includes('Size is the only check on `opaque_backdrop`') &&
        authoring1350.includes('reordering `plates[]` renames the `scene-plate.<index>` atlas regions') &&
        stability1350.includes('<N> named plate(s): <name>, ...');
      say(
        'SC117_PRE_COMPOSE_CHECK_WITHOUT_REQUIREMENTS_SKIPS_DECLARED_REQUIREMENTS_WITH_DOCUMENTED_REASONS',
        has(incompletePartsErr, 'CHECK_PART_PNG_PRESENT', 'cloth.png') &&
          noReqReport.requirements === null &&
          noReqReport.figures.requirements === undefined &&
          noReqReport.boundaryColour === null &&
          noReqReport.behindSeams === null &&
          noReqReport.motionSeam.status === 'SKIP' &&
          noReqLines.includes(`  ${BOUNDARY_COLOUR_LINE}: SKIP — ${UNDECLARED_BOUNDARY_COLOUR_REASON}`) &&
          noReqLines.includes(`  ${BEHIND_SEAM_LINE}: SKIP — ${UNDECLARED_BEHIND_SEAM_REASON}`) &&
          noReqLines.includes(`  ${seamMotionSkipLine}`) &&
          withReqReport.requirements !== null &&
          withReqReport.requirements.lines.SWAY?.status === 'PASS' &&
          withReqReport.boundaryColour !== null &&
          withReqReport.behindSeams !== null &&
          withReqReport.motionSeam.pairs.length === 1 &&
          withReqLines.some((l) => l.startsWith(`  ${BOUNDARY_COLOUR_LINE}: PASS`)) &&
          withReqLines.some((l) => l.startsWith(`  ${BEHIND_SEAM_LINE}: FAIL`)) &&
          docsMatch1350,
        `incomplete folder: ${codes(incompletePartsErr)}; without --requirements: requirements=${String(noReqReport.requirements)}, boundaryColour=${String(noReqReport.boundaryColour)}, behindSeams=${String(noReqReport.behindSeams)}, motionSeam=${noReqReport.motionSeam.status}; with --requirements: requirements=${Object.keys(withReqReport.requirements?.lines ?? {}).join(',')}, boundaryColour=${withReqReport.boundaryColour?.status}, behindSeams=${withReqReport.behindSeams?.status}, motionSeamPairs=${withReqReport.motionSeam.pairs.length}; docsMatch=${docsMatch1350}`,
        'issue #1350 items 1–2: check needs the assemble folder beside parts.json, and without --requirements skips declared requirements and prints the documented SKIP reasons; AUTHORING gives one canonical pre-compose check command',
      );

      const composeHelp = runCli(['compose', '--help']);
      const composeShortHelp = runCli(['compose', '-h']);
      const composeBogus = runCli(['compose', '--bogus']);
      const composeHelpBogus = runCli(['compose', '--help', '--bogus']);
      const bogusFlags = /^  FAIL  USAGE: compose does not take "--bogus"; it takes (.+) \(see rig-parts guide USAGE\)$/.exec(failLine(composeBogus.out, 'USAGE:') ?? '')?.[1];
      const composeFlags = ['--scene', '--out', '--requirements', '--accept', '--page-size', '--loop-seam-bar', '--loop-seam-cap', '--no-extremes', '--output-profile', '--motion-seams', '--verify-motion-seams', '--help'];
      const unpairedOut = join(dir, 'compose-unpaired-loop-seam');
      const unpaired = runCli(['compose', '--scene', sceneFile, '--out', unpairedOut, '--loop-seam-cap', '2']);
      const unpairedLine = failLine(unpaired.out, 'USAGE');
      say(
        'SC118_COMPOSE_HELP_EXITS_ZERO_WITH_USAGE_AND_BOGUS_FLAG_STILL_EXITS_TWO',
        composeHelp.status === 0 &&
          composeShortHelp.status === 0 &&
          composeHelp.out === composeShortHelp.out &&
          composeHelp.out.startsWith('  rig-parts compose --scene <scene.json> --out <dir> [--requirements <file.json>] [--accept <bar>[,<bar>...]] [--page-size <px>]') &&
          ['--loop-seam-bar <channel-delta,pixels>', '--loop-seam-cap <loops>', '--no-extremes', '--output-profile', 'preview', '--motion-seams <request.json>', '--verify-motion-seams <compose-out>'].every(flag => composeHelp.out.includes(flag)) &&
          composeHelp.out.replace(/\s+/g, ' ').includes('scene.json (spec "spine-parts-scene-report/1" without a camera, "spine-parts-scene-report/2" with a camera)') &&
          composeHelp.out.trimEnd().endsWith('Exit 0 when the check is PASS and nothing was accepted, 1 otherwise.') &&
          composeBogus.status === 2 &&
          bogusFlags?.split(', ').sort().join(', ') === composeFlags.sort().join(', ') &&
          composeHelpBogus.status === 2 &&
          composeHelpBogus.out.includes('FAIL  USAGE: compose does not take "--bogus"') &&
          unpaired.status === 2 && unpairedLine?.includes('--loop-seam-bar and --loop-seam-cap must be given together') === true && !existsSync(unpairedOut),
        `--help exit ${composeHelp.status} (${composeHelp.out.split('\n').length} lines); -h exit ${composeShortHelp.status} (equal=${composeHelp.out === composeShortHelp.out}); ` +
          `--bogus exit ${composeBogus.status} (${bogusFlags ?? 'no flag list'}); unpaired exit ${unpaired.status} ${unpairedLine?.trim() ?? 'no usage line'}`,
        'Compose help advertises output profiles and both loop seam flags, keeps the #1350 help contract and names the report version selected by the camera.',
      );

      const headerOf = (sceneBody: Record<string, unknown>, tag: string): string => {
        const lines: string[] = [];
        const rejectGate: RigcRunner = () => ({ status: 1, out: 'planted header stop' });
        composeStage(
          { scene: scene(sceneBody), out: join(dir, `header-1350-${tag}`) },
          { rig: rejectGate, check: rejectGate, checkBin: bin, scratch: join(dir, `header-1350-scratch-${tag}`) },
          (l) => lines.push(l),
        );
        return lines.find((l) => l.startsWith('[compose] ') && l.includes('character(s) on a')) ?? '';
      };
      const noPlateBody = two();
      delete noPlateBody.plate;
      const namedOnlyBody = {
        ...noPlateBody,
        plates: [
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
          { name: 'middle', image: 'middle.png', provenance: 'observed', at: [40, 18] },
          { name: 'foreground', image: 'front.png', provenance: 'unknown', at: [-30, 4] },
        ],
        order: ['backdrop', 'plain', 'middle', 'reach', 'foreground'],
      };
      const bothPlatesBody = two({
        plates: [
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
          { name: 'middle', image: 'middle.png', provenance: 'observed', at: [40, 18] },
        ],
        order: ['backdrop', 'plain', 'middle', 'reach'],
      });
      const headerNamed = headerOf(namedOnlyBody, 'named');
      const headerNone = headerOf(noPlateBody, 'none');
      const headerLegacy = headerOf(two(), 'legacy');
      const headerBoth = headerOf(bothPlatesBody, 'both');
      const wantHeaderNamed = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", 3 named plate(s): backdrop, middle, foreground';
      const wantHeaderNone = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", no plate';
      const wantHeaderLegacy = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", plate plate.png (provenance generated, judged by nothing)';
      const wantHeaderBoth = '[compose] 2 character(s) on a 100x60 canvas, rig "plain+reach", plate plate.png (provenance generated, judged by nothing), 2 named plate(s): backdrop, middle';
      say(
        'SC119_COMPOSE_HEADER_NAMES_DECLARED_PLATES_IN_ORDER_AND_PRINTS_NO_PLATE_WHEN_ABSENT',
        headerNamed === wantHeaderNamed &&
          headerNone === wantHeaderNone &&
          headerLegacy === wantHeaderLegacy &&
          headerBoth === wantHeaderBoth,
        `named="${headerNamed}"; none="${headerNone}"; legacy="${headerLegacy}"; both="${headerBoth}"`,
        'issue #1350 item 8: the [compose] header names composed plates[] in declaration order and prints "no plate" only when neither plate nor plates[] is present',
      );

      const collideIdOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'plain', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain', 'reach'],
      });
      const collideIdExplicitSlots = compose({
        ...noPlateBody,
        plates: [{ name: 'plain', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain:cloth', 'plain:eye', 'reach'],
      });
      const collideSlotOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'plain:cloth', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain:cloth', 'plain:eye', 'reach'],
      });
      const duplicatePlateOmittedOrder = compose({
        ...noPlateBody,
        plates: [
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
          { name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true },
        ],
        order: ['plain', 'reach'],
      });
      const validPlateOmittedOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['plain', 'reach'],
      });
      const validPlatePresentOrder = compose({
        ...noPlateBody,
        plates: [{ name: 'backdrop', image: 'oversize.png', provenance: 'generated', at: [-10, -10], opaque_backdrop: true }],
        order: ['backdrop', 'plain', 'reach'],
      });
      say(
        'SC120_PLATE_NAMED_LIKE_CHARACTER_ID_YIELDS_EXACTLY_ONE_SCENE_PLATE_NAME_FREE_REFUSAL',
        collideIdOrder.err !== null &&
          collideIdOrder.err.problems.length === 1 &&
          collideIdOrder.err.problems[0].code === 'SCENE_PLATE_NAME_FREE' &&
          !has(collideIdOrder.err, 'SCENE_ORDER_COMPLETE') &&
          collideIdExplicitSlots.err !== null &&
          collideIdExplicitSlots.err.problems.length === 1 &&
          collideIdExplicitSlots.err.problems[0].code === 'SCENE_PLATE_NAME_FREE' &&
          !has(collideIdExplicitSlots.err, 'SCENE_ORDER_COMPLETE') &&
          collideSlotOrder.err !== null &&
          collideSlotOrder.err.problems.length === 1 &&
          collideSlotOrder.err.problems[0].code === 'SCENE_PLATE_NAME_FREE' &&
          !has(collideSlotOrder.err, 'SCENE_ORDER_COMPLETE') &&
          has(duplicatePlateOmittedOrder.err, 'SCENE_PLATE_NAME_UNIQUE') &&
          !has(duplicatePlateOmittedOrder.err, 'SCENE_ORDER_COMPLETE') &&
          validPlateOmittedOrder.err !== null &&
          validPlateOmittedOrder.err.problems.length === 1 &&
          validPlateOmittedOrder.err.problems[0].code === 'SCENE_ORDER_COMPLETE' &&
          validPlatePresentOrder.err === null,
        `id collision (order ['plain','reach']): ${codes(collideIdOrder.err)} (${collideIdOrder.err?.problems.length ?? 0}); id collision (explicit slots): ${codes(collideIdExplicitSlots.err)} (${collideIdExplicitSlots.err?.problems.length ?? 0}); slot collision: ${codes(collideSlotOrder.err)} (${collideSlotOrder.err?.problems.length ?? 0}); duplicate plate omitted: ${codes(duplicatePlateOmittedOrder.err)}; valid plate omitted: ${codes(validPlateOmittedOrder.err)}; valid plate present: ${codes(validPlatePresentOrder.err)}`,
        'issue #1350 item 9: a plate name refused by SCENE_PLATE_NAME_FREE or SCENE_PLATE_NAME_UNIQUE suppresses the cascaded SCENE_ORDER_COMPLETE',
      );

      const namedOutDir = join(dir, 'named-plates-out');
      const namedSnapshot = new Map(sceneOutputFiles(namedOutDir).map((p) => [p, readFileSync(join(namedOutDir, p))]));
      composeStage(
        { scene: scene(namedOnlyBody), out: namedOutDir },
        { rig: rigcRunnerAt(bin, spawnRigc), check: rigcRunnerAt(bin, spawnRigc), checkBin: bin, scratch: join(dir, 'named-plates-rerun-scratch') },
        () => {},
      );
      const namedAfter = new Map(sceneOutputFiles(namedOutDir).map((p) => [p, readFileSync(join(namedOutDir, p))]));
      // scene.json and compose-run.json record the scene file's path; normalise the fresh scene filename before comparing bytes.
      const prevNamedScene = (JSON.parse(namedSnapshot.get(SCENE_REPORT_FILE)!.toString('utf8')) as { scene: string }).scene;
      const nextNamedScene = (JSON.parse(namedAfter.get(SCENE_REPORT_FILE)!.toString('utf8')) as { scene: string }).scene;
      for (const f of [SCENE_REPORT_FILE, COMPOSE_RUN_FILE]) {
        const buf = namedAfter.get(f);
        if (buf !== undefined) namedAfter.set(f, Buffer.from(buf.toString('utf8').replaceAll(nextNamedScene, prevNamedScene)));
      }
      const namedParity = compareSceneBytes(namedSnapshot, namedAfter);
      say(
        'SC121_EXISTING_COMPOSE_CONTROLS_WRITE_BYTE_IDENTICAL_OUTPUTS',
        byteMatches && namedParity.stableEqual && namedSnapshot.size > 0,
        `SC20 byteMatches=${byteMatches} (${relFiles.length} files); SC64 named-plates files=${namedSnapshot.size}, stableEqual=${namedParity.stableEqual}, differences=${JSON.stringify(namedParity.differences)}`,
        'issue #1350 bar 4: built bytes of existing scenes do not move',
      );

      // Issue #1485: physics-keyed tracks in an animation beside the idle (the #1461 route) or in the idle
      // are prefixed and placed under their character, scale-checked (nonzero wind/gravity refused at scale !== 1;
      // dimensionless physics properties allowed), and play with the same physics response as the standalone build.
      {
        const physCon = (name: string) => ({
          type: 'physics',
          name,
          bone: 'hem1',
          x: 1,
          rotate: 1,
          inertia: 0.5,
          strength: 50,
          damping: 0.85,
          wind: 0,
          gravity: 0,
          mass: 1,
          mix: 1,
        });
        const windClip = (constraint: string, windPeak = 2, mixLow = 0.8) => ({
          duration: 1,
          loop: false,
          tracks: [
            { physics: constraint, property: 'wind', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [windPeak], ease: 'shut' }, { t: 1, v: [0] }] },
            { physics: constraint, property: 'mix', keys: [{ t: 0, v: [1] }, { t: 0.5, v: [mixLow] }, { t: 1, v: [1] }] },
          ],
        });
        writeSceneBuild(join(dir, 'phys-a'), 'plain', {
          rig: (r) => { r.constraints = [physCon('hem1_phys')]; },
          motion: (m) => { (m.animations as Record<string, unknown>).wind = windClip('hem1_phys', 2, 0.8); },
        });
        writeSceneBuild(join(dir, 'phys-b'), 'reach', {
          rig: (r) => { (r.constraints as Array<Record<string, unknown>>).push(physCon('sway_phys')); },
          motion: (m) => { (m.animations as Record<string, unknown>).gust = windClip('sway_phys', -1.5, 0.9); },
        });
        const calmTracks = [
          { physics: 'hem1_phys', property: 'mix', keys: [{ t: 0, v: [1] }, { t: 0.5, v: [0.5] }, { t: 1, v: [1] }] },
          { physics: 'hem1_phys', property: 'wind', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] },
        ];
        const eyeTrack = { bone: 'eye', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [2] }] };
        for (const [build, tracks] of [['phys-mix-only', calmTracks], ['phys-mixed-calm', [...calmTracks, eyeTrack]]] as const) {
          writeSceneBuild(join(dir, build), 'plain', {
            rig: (r) => { r.constraints = [physCon('hem1_phys')]; },
            motion: (m) => {
              (m.animations as Record<string, unknown>).calm = { duration: 1, loop: false, tracks };
            },
          });
        }
        writeSceneBuild(join(dir, 'phys-cross'), 'plain', {
          rig: (r) => { r.constraints = [physCon('hem1_phys')]; },
          motion: (m) => { (m.animations as Record<string, unknown>).wind = windClip('sway_phys'); },
        });
        writeSceneBuild(join(dir, 'phys-unknown'), 'plain', {
          rig: (r) => { r.constraints = [physCon('hem1_phys')]; },
          motion: (m) => { (m.animations as Record<string, unknown>).wind = windClip('ghost_phys'); },
        });
        writeSceneBuild(join(dir, 'phys-bad-prop'), 'plain', {
          rig: (r) => { r.constraints = [physCon('hem1_phys')]; },
          motion: (m) => {
            (m.animations as Record<string, unknown>).wind = {
              duration: 1,
              loop: false,
              tracks: [{ physics: 'hem1_phys', property: 'bogus', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] }],
            };
          },
        });

        const a = (build: string, with_idle: Record<string, false> | undefined, scale?: number) => ({ id: 'a', build, offset: [0, 20], with_idle, scale });
        const b = { id: 'b', build: 'phys-b', offset: [50, 10], with_idle: { gust: false } };
        const physicsPair = (first: ReturnType<typeof a>) => two({
          characters: [
            first,
            b,
          ],
          order: ['a', 'b'],
        });
        const physBody = physicsPair(a('phys-a', { wind: false }));
        const physComp = compose(physBody);
        const physOut = join(dir, 'phys-composed');
        const physScene = scene(physBody);
        const loopSeamFlags = ['--loop-seam-bar', '255,0', '--loop-seam-cap', '2'];
        const physCli = runCli(['compose', '--scene', physScene, '--out', physOut, ...loopSeamFlags]);
        const physCheckDir = join(physOut, 'check');
        const physCheck = readJsonFile(join(physCheckDir, 'check.json'));
        const physSeamFaults = shippedLoopSeamFaults(physCheckDir, physCheck, 2);
        const physSkipped = isDriveRecord(physCheck?.skipped) ? physCheck.skipped : {};
        say('SC1590_DECLARED_COMPOSE_LOOP_SEAM_IS_BOUND_TO_THE_SHIPPED_IDLE',
          physCli.status === 0 && physCheck?.PASS === true && checkBarIs(physCheck, 'loop', 'PASS') && !('loop' in physSkipped) &&
            physCheck.loop_max_diff === 0 && Array.isArray(physCheck.loop_physics) && physCheck.loop_physics.length > 0 && physSeamFaults.length === 0,
          `compose exit ${physCli.status}; loop ${JSON.stringify(checkBarOutcomes(physCheck).loop ?? null)}; shipped seam faults ${physSeamFaults.join(', ') || 'none'}`,
          'issue #1590: compose forwards both flags to the shipped idle render and retains the keyed loop measurements alongside the Core report.');
        const previewSeamOut = join(dir, 'preview-required-loop-seam');
        const previewSeam = runCli(['compose', '--scene', physScene, '--out', previewSeamOut, ...loopSeamFlags, '--output-profile', 'preview']);
        const previewCode = 'COMPOSE_PREVIEW_REQUIRED_CHECK:';
        const previewSeamRefusal = composeFail(previewSeam.out, previewCode) ?? failLine(previewSeam.out, previewCode);
        const previewSeamOutputs = entries(previewSeamOut);
        say('SC1610_PREVIEW_REFUSES_VALID_REQUIRED_LOOP_SEAM_BEFORE_PRODUCT_OUTPUT',
          physCli.status === 0 && physCheck?.PASS === true && physSeamFaults.length === 0 &&
            previewSeam.status === 1 && previewSeamRefusal !== null && isDeepStrictEqual(previewSeamOutputs, [REFUSAL_FILE]) &&
            readComposeRefusal(previewSeamOut)?.findings[0]?.code === 'COMPOSE_PREVIEW_REQUIRED_CHECK',
          `full exit ${physCli.status}; preview exit ${previewSeam.status}; output entries ${previewSeamOutputs.join(', ') || 'none'}; ` +
            (previewSeamRefusal ?? lastLines(previewSeam.out, 3).join(' | ')),
          'issue #1610: the same paired thresholds measure the shipped idle in full compose and are refused by name before preview emits products');
        const physUnpref = physComp.ok === null ? ['not-composed'] : unprefixedNames(physComp.ok.rig, physComp.ok.motion, ['a', 'b'], true);
        const aWind = (physComp.ok?.motion.animations as Record<string, unknown> | undefined)?.['a:wind'];
        const bGust = (physComp.ok?.motion.animations as Record<string, unknown> | undefined)?.['b:gust'];
        const wantAWind = {
          duration: 1,
          loop: false,
          tracks: [
            { physics: 'a:hem1_phys', property: 'wind', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [2], ease: 'a:shut' }, { t: 1, v: [0] }] },
            { physics: 'a:hem1_phys', property: 'mix', keys: [{ t: 0, v: [1] }, { t: 0.5, v: [0.8] }, { t: 1, v: [1] }] },
          ],
        };
        const wantBGust = {
          duration: 1,
          loop: false,
          tracks: [
            { physics: 'b:sway_phys', property: 'wind', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [-1.5], ease: 'b:shut' }, { t: 1, v: [0] }] },
            { physics: 'b:sway_phys', property: 'mix', keys: [{ t: 0, v: [1] }, { t: 0.5, v: [0.9] }, { t: 1, v: [1] }] },
          ],
        };

        // Plant 1: drop the prefix on the composed physics track target -> caught by unprefixedNames and refused by rigc gate.
        const droppedMutant = physComp.ok === null ? null : structuredClone(physComp.ok);
        const droppedGateDir = join(dir, 'phys-dropped-gate');
        let droppedGateOut = '';
        let droppedGateStatus: number | null = null;
        if (droppedMutant !== null) {
          ((droppedMutant.motion.animations as Record<string, { tracks: Array<{ physics?: string }> }>)['a:wind'].tracks[0]).physics = 'hem1_phys';
          mkdirSync(join(droppedGateDir, 'images'), { recursive: true });
          for (const [name, bytes] of droppedMutant.images) writeFileSync(join(droppedGateDir, 'images', name), bytes);
          writeFileSync(join(droppedGateDir, 'rig.json'), rigJsonText(droppedMutant.rig));
          writeFileSync(join(droppedGateDir, 'motion.json'), rigJsonText(droppedMutant.motion));
          const gateRes = rigcRunnerAt(bin, spawnRigc)(['build', '--rig', join(droppedGateDir, 'rig.json'), '--motion', join(droppedGateDir, 'motion.json'), '--out', join(droppedGateDir, 'build'), '--profile', 'rig-play']);
          droppedGateStatus = gateRes.status;
          droppedGateOut = gateRes.out;
        }
        const droppedUnpref = droppedMutant === null ? [] : unprefixedNames(droppedMutant.rig, droppedMutant.motion, ['a', 'b'], true);

        // Plant 2: character "a" names character "b"'s physics constraint ("sway_phys") or an unknown one ("ghost_phys").
        const crossComp = compose(physicsPair(a('phys-cross', { wind: false })));
        const unkComp = compose(physicsPair(a('phys-unknown', { wind: false })));

        // Mix and zero wind remain scalable with or without a bone timeline. Only the physics-only clip needs a declaration.
        const scaledForce = compose(physicsPair(a('phys-a', { wind: false }, 0.5)));
        const scaledMixedCalm = compose(physicsPair(a('phys-mixed-calm', undefined, 0.5)));
        const scaledFalse = compose(physicsPair(a('phys-mix-only', { calm: false }, 0.5)));
        const scaledSilence = compose(physicsPair(a('phys-mix-only', undefined, 0.5)));
        const scaledBadProp = compose(physicsPair(a('phys-bad-prop', { wind: false }, 0.5)));
        const wantCalm = { duration: 1, loop: false, tracks: calmTracks.map(track => ({ ...track, physics: 'a:hem1_phys' })) };
        const calmSideMatches = isDeepStrictEqual(scaledFalse.ok?.motion.animations['a:calm'], wantCalm);
        const calmOutsideIdle = scaledFalse.ok?.motion.animations.idle.tracks.every(track => track.physics !== 'a:hem1_phys');
        const wantScaledSilence = {
          code: 'SCENE_PHYSICS_CLIP_DECLARED',
          object: 'scene.characters[0].with_idle["calm"]',
          detail: 'character "a" carries physics-only clip "calm" keying 1 physics constraint. ' +
            'At scale 0.5, declare false to play idle without it. A repeat count applies at scale 1 only',
        };

        // Measure the physics response: play "wind" on standalone phys-a and "a:wind" on the composed build,
        // and compare bone world transforms across all 13 frames (12 fps over 1 s), plus verify "b:hem1" stays at setup when "a:wind" plays.
        interface PhysPoseGeom {
          frames: Array<{ bones: Array<{ name: string; a: number; b: number; c: number; d: number; worldX: number; worldY: number }> }>;
        }
        const renderAnimGeom = (rigDir: string, animName: string, label: string): PhysPoseGeom => {
          const bDir = join(dir, `phys-build-${label}`);
          const rDir = join(dir, `phys-render-${label}`);
          const bRes = spawnSync(bin, ['build', '--rig', join(rigDir, 'rig.json'), '--motion', join(rigDir, 'motion.json'), '--out', bDir, ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 26 });
          if (bRes.status !== 0) throw new Error(`rigc build (${label}) failed: ${bRes.stdout}\n${bRes.stderr}`);
          const rRes = spawnSync(bin, ['render', '--candidate', bDir, '--animation', animName, '--fps', '12', '--geometry', '--out', rDir], { encoding: 'utf8', maxBuffer: 1 << 26 });
          if (rRes.status !== 0) throw new Error(`rigc render (${label}) failed: ${rRes.stdout}\n${rRes.stderr}`);
          const framesMeta = JSON.parse(readFileSync(join(rDir, 'frames.json'), 'utf8')) as { sets: Array<{ animation: string; dir: string }> };
          const setDir = framesMeta.sets.find((s) => s.animation === animName)?.dir ?? animName;
          return JSON.parse(readFileSync(join(rDir, setDir, 'geometry.json'), 'utf8')) as PhysPoseGeom;
        };
        const standaloneWind = renderAnimGeom(join(dir, 'phys-a', 'rig'), 'wind', 'standalone-a');
        const composedWind = renderAnimGeom(join(physOut, 'rig'), 'a:wind', 'composed-a');
        // Placed on 100x60 canvas at offset [0, 20], character "a"'s rootShift is [-30, 0] (SC17).
        const [aShiftX, aShiftY] = physComp.ok?.report.characters.find((c) => c.id === 'a')?.shift ?? [0, 0];
        let maxMatrixDiff = 0;
        let maxDisp = 0;
        let maxBDrift = 0;
        const f0StandaloneHem1 = standaloneWind.frames[0]?.bones.find((x) => x.name === 'hem1');
        const f0ComposedBHem1 = composedWind.frames[0]?.bones.find((x) => x.name === 'b:hem1');
        standaloneWind.frames.forEach((fu, fi) => {
          const fc = composedWind.frames[fi];
          if (fc === undefined) { maxMatrixDiff = Infinity; return; }
          for (const bu of fu.bones) {
            if (bu.name === 'root') continue;
            const bc = fc.bones.find((x) => x.name === `a:${bu.name}`);
            if (bc === undefined) { maxMatrixDiff = Infinity; return; }
            for (const k of ['a', 'b', 'c', 'd'] as const) maxMatrixDiff = Math.max(maxMatrixDiff, Math.abs(bu[k] - bc[k]));
            maxMatrixDiff = Math.max(maxMatrixDiff, Math.abs(bu.worldX + aShiftX - bc.worldX), Math.abs(bu.worldY + aShiftY - bc.worldY));
            if (bu.name === 'hem1' && f0StandaloneHem1 !== undefined) {
              maxDisp = Math.max(maxDisp, Math.hypot(bu.worldX - f0StandaloneHem1.worldX, bu.worldY - f0StandaloneHem1.worldY));
            }
          }
          const bHem1 = fc.bones.find((x) => x.name === 'b:hem1');
          if (bHem1 !== undefined && f0ComposedBHem1 !== undefined) {
            for (const k of ['a', 'b', 'c', 'd', 'worldX', 'worldY'] as const) maxBDrift = Math.max(maxBDrift, Math.abs(bHem1[k] - f0ComposedBHem1[k]));
          }
        });
        // Plant 3: place character "a"'s wind track onto character "b"'s physics constraint ("b:sway_phys") -> "a:hem1" stops moving and "b:hem1" moves instead.
        const wrongCharDir = join(dir, 'phys-wrong-char-rig');
        cpSync(join(physOut, 'rig'), wrongCharDir, { recursive: true });
        const wrongCharMotion = JSON.parse(readFileSync(join(wrongCharDir, 'motion.json'), 'utf8')) as { animations: Record<string, { tracks: Array<{ physics?: string }> }> };
        wrongCharMotion.animations['a:wind'].tracks[0].physics = 'b:sway_phys';
        wrongCharMotion.animations['a:wind'].tracks[1].physics = 'b:sway_phys';
        writeFileSync(join(wrongCharDir, 'motion.json'), rigJsonText(wrongCharMotion));
        const wrongCharWind = renderAnimGeom(wrongCharDir, 'a:wind', 'wrong-char');
        let wrongCharADisp = 0;
        let wrongCharBDisp = 0;
        const f0WrongAHem1 = wrongCharWind.frames[0]?.bones.find((x) => x.name === 'a:hem1');
        wrongCharWind.frames.forEach((fc) => {
          const aHem1 = fc.bones.find((x) => x.name === 'a:hem1');
          const bHem1 = fc.bones.find((x) => x.name === 'b:hem1');
          if (aHem1 !== undefined && f0WrongAHem1 !== undefined) {
            wrongCharADisp = Math.max(wrongCharADisp, Math.hypot(aHem1.worldX - f0WrongAHem1.worldX, aHem1.worldY - f0WrongAHem1.worldY));
          }
          if (bHem1 !== undefined && f0ComposedBHem1 !== undefined) {
            wrongCharBDisp = Math.max(wrongCharBDisp, Math.hypot(bHem1.worldX - f0ComposedBHem1.worldX, bHem1.worldY - f0ComposedBHem1.worldY));
          }
        });

        say(
          'SC140_PHYSICS_KEYED_CLIPS_PREFIX_CONSTRAINTS_REFUSE_SCALED_FORCES_AND_MATCH_STANDALONE_PHYSICS_RESPONSE',
          physComp.err === null &&
            physCli.status === 0 &&
            physUnpref.length === 0 &&
            JSON.stringify(aWind) === JSON.stringify(wantAWind) &&
            JSON.stringify(bGust) === JSON.stringify(wantBGust) &&
            droppedUnpref.includes('track physics "hem1_phys"') &&
            droppedGateStatus !== 0 &&
            droppedGateOut.includes('CE_COMPILE_CONSTRAINT_TRACK_TARGET_UNKNOWN') &&
            has(crossComp.err, 'SCENE_NAME_PREFIXED', 'names the physics constraint "sway_phys", which character "a" does not declare and "b" does') &&
            has(unkComp.err, 'SCENE_NAME_RESOLVES', 'names the physics constraint "ghost_phys", which no character of the scene declares') &&
            has(scaledForce.err, 'SCENE_SCALE_EXACT', 'physics "hem1_phys" wind') &&
            !has(scaledForce.err, 'SCENE_SCALE_EXACT', 'scene.characters[0].with_idle') &&
            scaledMixedCalm.err === null &&
            calmSideMatches && calmOutsideIdle === true &&
            isDeepStrictEqual(scaledSilence.err?.problems, [wantScaledSilence]) &&
            has(scaledBadProp.err, 'SCENE_SCALE_EXACT', 'tracks[0].property') &&
            maxMatrixDiff < 1e-12 &&
            maxDisp > 0.1 &&
            maxBDrift === 0 &&
            wrongCharADisp === 0 &&
            wrongCharBDisp > 0.1,
          `compose exit ${physCli.status}; unprefixed=${physUnpref.length}; maxMatrixDiff=${maxMatrixDiff.toExponential(2)} (< 1e-12), a:hem1 disp=${maxDisp.toFixed(4)} px, b:hem1 drift=${maxBDrift}; ` +
            `plant dropped prefix -> unprefixed=${JSON.stringify(droppedUnpref)}, gateExit=${String(droppedGateStatus)}; plant wrong character -> a:hem1 disp=${wrongCharADisp}, b:hem1 disp=${wrongCharBDisp.toFixed(4)} px; ` +
            `cross=${codes(crossComp.err)}; unknown=${codes(unkComp.err)}; scaledForce=${codes(scaledForce.err)}; scaledMixedCalm=${codes(scaledMixedCalm.err)}; ` +
            `scaledFalse=${scaledFalse.err?.problems.map(problemLine).join(' | ') ?? 'composes'}, calmSideMatches=${calmSideMatches}, calmOutsideIdle=${calmOutsideIdle}; ` +
            `scaledSilence=${scaledSilence.err?.problems.map(problemLine).join(' | ') ?? 'composes'}`,
          'issue #1485: compose prefixes tracks[].physics and places the clip under its character, refuses cross-character or unknown physics constraint targets and nonzero keyed forces at scale !== 1, and reproduces the standalone physics response within float64 translation rounding (< 1e-12 world units)',
        );

        // Issue #1679 controls: (A) two-character manifest check + per-character planted defect,
        // (B) offset + scale mapped seam + standalone check --parts --source, (C) mesh_report.json forwarding for LIMB_ONE_BONE.
        const writeManifestBuild = (buildHome: string, opts: { limbContour?: boolean; corruptCloth?: boolean } = {}): string => {
          const built = writeSceneBuild(buildHome, 'plain', {
            motion: m => {
              const idle = (m.animations as Record<string, { duration: number; tracks: unknown[] }>).idle;
              const d = idle.duration;
              idle.tracks.push({
                bone: 'body',
                property: 'translatex',
                keys: [{ t: 0, v: [0] }, { t: d / 4, v: [5] }, { t: d / 2, v: [0] }, { t: (3 * d) / 4, v: [-5] }, { t: d, v: [0] }],
              });
            },
          });
          mkdirSync(join(built, 'parts'), { recursive: true });
          for (const [name, image] of rigImages()) {
            if (opts.corruptCloth && name === 'cloth') {
              const badImg = newRaster(image.width, image.height);
              badImg.data.set(image.data);
              for (let i = 0; i < badImg.data.length; i += 4) {
                if (badImg.data[i + 3] > 0) {
                  badImg.data[i] = 255 - badImg.data[i];
                  badImg.data[i + 1] = 255 - badImg.data[i + 1];
                  badImg.data[i + 2] = 255 - badImg.data[i + 2];
                }
              }
              writeFileSync(join(built, 'parts', `${name}.png`), encodePngBytes(badImg));
            } else {
              writeFileSync(join(built, 'parts', `${name}.png`), encodePngBytes(image));
            }
          }
          if (opts.limbContour) {
            const p = rigParts();
            const cloth = p.parts.find(r => r.name === 'cloth')!;
            cloth.limb = { name: 'arm_r', segment: 0, of: 'cloth', bone: 'hem0' };
            writeFileSync(join(built, 'parts.json'), serializeParts(p));
            writeFileSync(join(built, 'rig', 'mesh_report.json'), rigJsonText([
              {
                part: 'cloth',
                vertices: 12,
                triangles: 12,
                hull: 10,
                bones: ['hem0', 'hem1'],
                max_influences: 2,
                mean_influences: 1.5,
                art_coverage: 1,
                mode: 'contour',
                params: { tolerance: 1, margin: 0, spacing: 4, budget: null, stray: null },
                contour: { loops: 1, vertices: 10, interior: 2 },
                regions: [{ name: 'lower_tip', bone: 'hem1', reached: 4, whole: 4 }],
              },
            ]));
          }
          return built;
        };

        const dir1679 = join(dir, 'issue-1679');
        const alphaBuild = writeManifestBuild(join(dir1679, 'alpha'));
        writeManifestBuild(join(dir1679, 'beta'));
        const twoScene = join(dir1679, 'two.json');
        writeFileSync(twoScene, sceneText({
          canvas: { width: 120, height: 56 },
          characters: [
            { id: 'alpha', build: 'alpha', offset: [4, 4] },
            { id: 'beta', build: 'beta', offset: [64, 8] },
          ],
          order: ['alpha', 'beta'],
        }));
        const twoOut = join(dir1679, 'two-out');
        const twoBin = suiteRigc();
        const twoRunner = rigcRunnerAt(twoBin, spawnRigc);
        const twoCheckCalls: string[][] = [];
        const twoResult = composeStage(
          { scene: twoScene, out: twoOut, outputProfile: 'no-extremes' },
          {
            rig: twoRunner, checkBin: twoBin, scratch: join(dir1679, 'two-gate'),
            check: args => {
              twoCheckCalls.push([...args]);
              return twoRunner(args);
            },
          },
          () => {},
        );
        const twoExit = twoResult.stoppedAt === null && twoResult.check?.figures.PASS === true ? 0 : 1;
        const twoFig = readJsonFile(join(twoOut, 'check', 'check.json'));
        const twoChars = (twoFig?.characters ?? null) as Record<string, Record<string, unknown>> | null;
        const alphaOutcomes = (twoChars?.alpha?.bar_outcomes ?? null) as Record<string, { status?: string; reason?: string }> | null;
        const betaOutcomes = (twoChars?.beta?.bar_outcomes ?? null) as Record<string, { status?: string; reason?: string }> | null;

        // Plant on two-character scene: corrupt only beta's cloth part PNG after pre-compose check; alpha stays clean, beta fails seam.
        const betaCorruptBuild = writeManifestBuild(join(dir1679, 'beta-corrupt'), { corruptCloth: true });
        const twoCorruptScene = join(dir1679, 'two-corrupt.json');
        writeFileSync(twoCorruptScene, sceneText({
          canvas: { width: 120, height: 56 },
          characters: [
            { id: 'alpha', build: 'alpha', offset: [4, 4] },
            { id: 'beta', build: 'beta-corrupt', offset: [64, 8] },
          ],
          order: ['alpha', 'beta'],
        }));
        const twoCorruptOut = join(dir1679, 'two-corrupt-out');
        const twoCorruptRun = runCli(['compose', '--scene', twoCorruptScene, '--out', twoCorruptOut, '--no-extremes']);
        const twoCorruptFig = readJsonFile(join(twoCorruptOut, 'check', 'check.json'));
        const corruptChars = (twoCorruptFig?.characters ?? null) as Record<string, Record<string, unknown>> | null;
        const corruptAlphaSeam = (corruptChars?.alpha?.bar_outcomes as Record<string, { status?: string }> | undefined)?.seam?.status;
        const corruptBetaSeam = (corruptChars?.beta?.bar_outcomes as Record<string, { status?: string }> | undefined)?.seam?.status;

        say(
          'SC1679A_TWO_CHARACTER_COMPOSED_CHECK_MEASURES_PER_CHARACTER_AND_ISOLATES_PLANTED_DEFECT',
          twoExit === 0 &&
            twoFig?.PASS === true &&
            twoChars !== null &&
            Object.keys(twoChars).join(',') === 'alpha,beta' &&
            alphaOutcomes !== null && betaOutcomes !== null &&
            Object.keys(alphaOutcomes).join(',') === COMPOSED_CHARACTER_BAR_IDS.join(',') &&
            Object.values(alphaOutcomes).every(o => o.reason !== 'no-parts') &&
            alphaOutcomes.seam?.status === 'PASS' && betaOutcomes.seam?.status === 'PASS' &&
            alphaOutcomes.BREATH_VISIBLE?.status === 'PASS' && betaOutcomes.BREATH_VISIBLE?.status === 'PASS' &&
            alphaOutcomes.STILL_REGIONS_DARK?.status === 'PASS' && betaOutcomes.STILL_REGIONS_DARK?.status === 'PASS' &&
            alphaOutcomes.TIP_OVER_ROOT?.reason === 'no-swing-parts' &&
            alphaOutcomes.BLINK_NO_HOLE?.reason === 'no-eye-parts' &&
            twoCorruptRun.status === 1 &&
            twoCorruptFig?.PASS === false &&
            corruptAlphaSeam === 'PASS' &&
            corruptBetaSeam === 'FAIL' &&
            twoCorruptRun.out.includes('CHECK_SEAM_WITHIN_BAR') &&
            twoCorruptRun.out.includes('character "beta"'),
          `green exit ${twoExit}, characters=${twoChars === null ? 'none' : Object.keys(twoChars).join(',')}, alpha blink=${alphaOutcomes?.BLINK_NO_HOLE?.reason}; planted beta defect -> exit ${twoCorruptRun.status}, alpha seam=${String(corruptAlphaSeam)}, beta seam=${String(corruptBetaSeam)}`,
          'issue #1679: compose measures parts-backed bars per character in declaration order with no no-parts skips, keeps character-specific skip reasons, and a defect planted in one character fails only that character',
        );
        const idleGeometryCalls = twoCheckCalls.filter(args => args[0] === 'render' && args.includes('--geometry') &&
          args[args.indexOf('--animation') + 1] === 'idle');
        const scopedBuildCalls = twoCheckCalls.filter(args => {
          const out = args[args.indexOf('--out') + 1];
          return args[0] === 'build' && out !== undefined && basename(out) === 'build' &&
            ['_char_alpha', '_char_beta'].includes(basename(dirname(out)));
        });
        say(
          'SC1684_COMPOSE_REUSES_IDLE_GEOMETRY_WITHOUT_CHARACTER_BUILDS',
          twoExit === 0 && idleGeometryCalls.length === 1 && scopedBuildCalls.length === 0 &&
            alphaOutcomes?.STILL_REGIONS_DARK?.status === 'PASS' && betaOutcomes?.STILL_REGIONS_DARK?.status === 'PASS',
          `compose exit ${twoExit}; idle geometry renders=${idleGeometryCalls.length}; scoped builds=${scopedBuildCalls.length}`,
          'issue #1684: both characters read their still regions from the one composed idle geometry export',
        );

        // (B) Scene with offset + scale: seam reads mapped boxes, standalone check --parts binds, planted defect fails seam.
        const scaledScene = join(dir1679, 'scaled.json');
        writeFileSync(scaledScene, sceneText({
          canvas: { width: 96, height: 64 },
          characters: [{ id: 'hero', build: 'alpha', offset: [18, 12], scale: 0.75 }],
          order: ['hero'],
        }));
        const scaledOut = join(dir1679, 'scaled-out');
        const scaledRun = runCli(['compose', '--scene', scaledScene, '--out', scaledOut, '--no-extremes']);
        const scaledFig = readJsonFile(join(scaledOut, 'check', 'check.json'));
        const outcomes = scaledFig?.bar_outcomes as Record<string, { status: string }> | undefined;
        const barIds = Object.keys(outcomes ?? {});
        const skippedIds = barIds.filter(id => outcomes?.[id].status === 'SKIP');
        const measuredBars = barIds.filter(id => ['PASS', 'FAIL'].includes(outcomes?.[id].status ?? '')).length;
        const composeSummary = scaledRun.out.split('\n').find(line => line.startsWith('compose: NO EXTREMES — checks met;')) ?? '';
        const summaryMatches = (line: string): boolean => {
          const tally = /; (\d+) of (\d+) bar\(s\) measured, (\d+) skipped \(([^)]+)\);/.exec(line);
          return tally !== null &&
            Number(tally[1]) === measuredBars && Number(tally[2]) === barIds.length &&
            Number(tally[3]) === skippedIds.length && tally[4] === skippedIds.join(', ');
        };
        const wrongCount = composeSummary.replace(`, ${skippedIds.length} skipped`, `, ${skippedIds.length - 1} skipped`);
        say(
          'SC1687_COMPOSE_SUMMARY_MATCHES_WRITTEN_BAR_OUTCOMES',
          scaledRun.status === 0 && skippedIds.includes('SEAM_OVER_RANGE') &&
            measuredBars + skippedIds.length === barIds.length && summaryMatches(composeSummary) &&
            wrongCount !== composeSummary && !summaryMatches(wrongCount),
          `${measuredBars} measured, ${skippedIds.length} skipped in check.json; "${composeSummary}"; off-by-one skip count rejected: ${!summaryMatches(wrongCount)}`,
          'The composed-check summary uses the top-level composed outcomes. Lowering its skip count while keeping the names fails the comparison.',
        );
        const heroFig = (scaledFig?.characters as Record<string, Record<string, unknown>> | undefined)?.hero;
        const standaloneScaledOut = join(dir1679, 'scaled-standalone-check');
        const standaloneScaledRun = runCli(['check', '--rig', join(scaledOut, 'rig'), '--parts', alphaBuild, '--out', standaloneScaledOut, '--no-extremes']);
        const standaloneScaledFig = readJsonFile(join(standaloneScaledOut, 'check.json'));
        const scaledPlantOut = join(dir1679, 'scaled-plant-check');
        const scaledPlantRun = runCli(['check', '--rig', join(scaledOut, 'rig'), '--parts', betaCorruptBuild, '--out', scaledPlantOut, '--no-extremes']);

        say(
          'SC1679B_OFFSET_AND_SCALE_COMPOSED_SEAM_READS_MAPPED_BOXES_AND_STANDALONE_CHECK_BINDS',
          scaledRun.status === 0 &&
            scaledFig?.PASS === true &&
            JSON.stringify(heroFig?.offset) === '[18,12]' &&
            heroFig?.scale === 0.75 &&
            heroFig?.seam_frame_scale === 0.75 &&
            (heroFig?.bar_outcomes as Record<string, { status?: string }> | undefined)?.seam?.status === 'PASS' &&
            standaloneScaledRun.status === 0 &&
            standaloneScaledFig?.PASS === true &&
            scaledPlantRun.status === 1 &&
            scaledPlantRun.out.includes('CHECK_SEAM_WITHIN_BAR'),
          `scaled compose exit ${scaledRun.status}, hero scale=${String(heroFig?.scale)}, seam_frame_scale=${String(heroFig?.seam_frame_scale)}, seam_mean=${String(heroFig?.seam_mean)}; standalone exit ${standaloneScaledRun.status}; planted mismatched manifest exit ${scaledPlantRun.status}`,
          'issue #1679: offset and scale map part boxes onto the scene canvas for both compose check and standalone check --parts, and a planted colour mismatch in the mapped box fails CHECK_SEAM_WITHIN_BAR',
        );

        // (C) mesh_report.json forwarding for LIMB_ONE_BONE contour region_bones + planted omission.
        const limbBuild = writeManifestBuild(join(dir1679, 'limb-build'), { limbContour: true });
        const limbScene = join(dir1679, 'limb-scene.json');
        writeFileSync(limbScene, sceneText({
          canvas: { width: 64, height: 48 },
          characters: [{ id: 'limbchar', build: 'limb-build', offset: [8, 4] }],
          order: ['limbchar'],
        }));
        const limbOut = join(dir1679, 'limb-out');
        const limbRun = runCli(['compose', '--scene', limbScene, '--out', limbOut, '--no-extremes']);
        const limbFig = readJsonFile(join(limbOut, 'check', 'check.json'));
        const forwardedMeshReport = existsSync(join(limbOut, 'rig', 'mesh_report.json'));
        const limbCharBlock = (limbFig?.characters as Record<string, Record<string, unknown>> | undefined)?.limbchar;
        const limbLineBlock = limbCharBlock?.LIMB_ONE_BONE as { status?: string; parts?: Array<{ part?: string; region_bones?: string[] }> } | undefined;

        const omittedRigDir = join(dir1679, 'limb-omitted-rig', 'rig');
        mkdirSync(join(dir1679, 'limb-omitted-rig'), { recursive: true });
        cpSync(join(limbOut, 'rig'), omittedRigDir, { recursive: true });
        rmSync(join(omittedRigDir, 'mesh_report.json'), { force: true });
        writeFileSync(join(dir1679, 'limb-omitted-rig', 'scene.json'), readFileSync(join(limbOut, 'scene.json')));
        const omittedCheckOut = join(dir1679, 'limb-omitted-check');
        const omittedCheckRun = runCli(['check', '--rig', omittedRigDir, '--parts', limbBuild, '--out', omittedCheckOut, '--no-extremes']);

        say(
          'SC1679C_COMPOSE_FORWARDS_MESH_REPORT_FOR_LIMB_ONE_BONE_AND_OMISSION_PLANT_FAILS',
          limbRun.status === 0 &&
            limbFig?.PASS === true &&
            forwardedMeshReport &&
            limbLineBlock?.status === 'PASS' &&
            JSON.stringify(limbLineBlock.parts?.[0]?.region_bones) === '["limbchar:hem1"]' &&
            omittedCheckRun.status === 1 &&
            omittedCheckRun.out.includes('CHECK_LIMB_ONE_BONE') &&
            omittedCheckRun.out.includes('"limbchar:hem1"'),
          `with mesh_report.json -> exit ${limbRun.status}, forwarded=${forwardedMeshReport}, LIMB_ONE_BONE=${String(limbLineBlock?.status)}, region_bones=${JSON.stringify(limbLineBlock?.parts?.[0]?.region_bones)}; planted omission -> exit ${omittedCheckRun.status}, names "limbchar:hem1"=${omittedCheckRun.out.includes('"limbchar:hem1"')}`,
          'issue #1679: compose forwards prefixed rig/mesh_report.json so LIMB_ONE_BONE admits declared contour region_bones, and omitting mesh_report.json fails CHECK_LIMB_ONE_BONE naming the extra region bone',
        );

        // (D & E) Public reproduction fixture: 2.5D turn build with yaw_dial slider deform on face + rigid sleeve
        // declared not_swinging in hash-bound check/check.json, plus SKIP-not-PASS and source-build attribution plants.
        const writeTurnExceptionBuild = (
          buildHome: string,
          opts: {
            includeSkirt?: boolean;
            includeShoes?: boolean;
            checkFields?: Record<string, unknown>;
            faceHipSlip?: boolean;
          } = {},
        ): string => {
          const f = sceneTurnFixture();
          const motionCfg = f.config.motion as { duration: number; tracks: Array<Record<string, unknown>> };
          motionCfg.tracks.push({ bone: 'chest', prop: 'translatey', amp: 2, period: 2, phase: 0 });
          const makeExtra = (name: string, from: string, x: number, y: number, w: number, h: number) => ({
            ...f.parts.parts[0],
            name,
            from,
            x,
            y,
            w,
            h,
            opaque_px: w * h,
            depth: undefined,
          });
          const sleeve = makeExtra('sleeve', 'full:handwear-l', 8, 38, 6, 12);
          f.parts.parts.push(sleeve);
          f.images.set('sleeve', block(6, 12));
          (f.config.regions as Record<string, unknown>).sleeve = 'chest';
          if (opts.includeSkirt !== false) {
            const skirt = makeExtra('skirt', 'full:bottomwear', 24, 40, 16, 18);
            f.parts.parts.push(skirt);
            f.images.set('skirt', block(16, 18));
            (f.config.meshes as Record<string, unknown>).skirt = { grid: 4, r: 8, segments: ['cloth'] };
            motionCfg.tracks.push({ chain: 'cloth', amps: [0.5, 14], period: 2, phase: 0, lag: 0.1 });
          }
          if (opts.includeShoes !== false) {
            const shoes = makeExtra('shoes', 'full:footwear', 24, 58, 16, 5);
            f.parts.parts.push(shoes);
            f.images.set('shoes', block(16, 5));
            (f.config.regions as Record<string, unknown>).shoes = 'root';
          }
          (f.config.assemble as Record<string, unknown>).plan = f.parts.parts.map(p => [p.name, p.from.split(':')[0], p.from.split(':')[1]]);
          const builtOut = buildRig(parseConfig(f.config), f.parts, f.images);
          const rigObj = JSON.parse(rigJsonText(builtOut.rig)) as Record<string, unknown>;
          const motionObj = JSON.parse(rigJsonText(builtOut.motion)) as Record<string, unknown>;
          if (opts.faceHipSlip === true) {
            const skin = ((rigObj.skins as Record<string, unknown>).default as Record<string, Record<string, MeshAttachment>>);
            const faceAtt = skin.face.face;
            faceAtt.weights[0] = [{ bone: 'hip', x: 0, y: 20, weight: 1 }];
          }
          mkdirSync(join(buildHome, 'rig', 'images'), { recursive: true });
          mkdirSync(join(buildHome, 'parts'), { recursive: true });
          mkdirSync(join(buildHome, 'check'), { recursive: true });
          for (const [file, img] of builtOut.images) writeFileSync(join(buildHome, 'rig', 'images', file), encodePngBytes(img));
          for (const p of f.parts.parts) {
            const img = f.images.get(p.name)!;
            writeFileSync(join(buildHome, 'parts', `${p.name}.png`), encodePngBytes(img));
          }
          writeFileSync(join(buildHome, 'rig', 'rig.json'), rigJsonText(rigObj));
          writeFileSync(join(buildHome, 'rig', 'motion.json'), rigJsonText(motionObj));
          writeFileSync(join(buildHome, 'parts.json'), serializeParts(f.parts));
          writeFileSync(
            join(buildHome, 'check', 'check.json'),
            `${JSON.stringify({ gate_spine_html_green: true, ...opts.checkFields, PASS: true }, null, 1)}\n`,
          );
          return buildHome;
        };

        writeTurnExceptionBuild(join(dir1679, 'turn-char'), {
          checkFields: { TIP_OVER_ROOT: { status: 'PASS', declared_not_swinging: ['sleeve'] } },
        });
        const turnScene = join(dir1679, 'turn-scene.json');
        writeFileSync(turnScene, sceneText({
          canvas: { width: 64, height: 64 },
          characters: [{ id: 'hero', build: 'turn-char', offset: [0, 0] }],
          order: ['hero'],
          animations: {
            idle: {
              duration: 2,
              loop: true,
              tracks: [
                {
                  bone: 'hero:yaw_dial',
                  property: 'rotate',
                  keys: [{ t: 0, v: [0] }, { t: 0.5, v: [12] }, { t: 1, v: [0] }, { t: 1.5, v: [-12] }, { t: 2, v: [0] }],
                },
              ],
            },
          },
        }));
        const turnOut = join(dir1679, 'turn-out');
        const turnRun = runCli(['compose', '--scene', turnScene, '--out', turnOut, '--no-extremes']);
        const turnFig = readJsonFile(join(turnOut, 'check', 'check.json'));

        // Plant A1: drop declared_not_swinging from check/check.json while leaving a sibling requirements.json on disk.
        const unforwardedDir = writeTurnExceptionBuild(join(dir1679, 'turn-char-unforwarded'), {});
        writeFileSync(
          join(unforwardedDir, 'requirements.json'),
          JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], not_swinging: ['sleeve'] }),
        );
        const unforwardedScene = join(dir1679, 'turn-unforwarded.json');
        writeFileSync(unforwardedScene, sceneText({
          canvas: { width: 64, height: 64 },
          characters: [{ id: 'hero', build: 'turn-char-unforwarded', offset: [0, 0] }],
          order: ['hero'],
          animations: {
            idle: {
              duration: 2,
              loop: true,
              tracks: [
                {
                  bone: 'hero:yaw_dial',
                  property: 'rotate',
                  keys: [{ t: 0, v: [0] }, { t: 0.5, v: [12] }, { t: 1, v: [0] }, { t: 1.5, v: [-12] }, { t: 2, v: [0] }],
                },
              ],
            },
          },
        }));
        const unforwardedRun = runCli(['compose', '--scene', unforwardedScene, '--out', join(dir1679, 'turn-unforwarded-out'), '--no-extremes']);

        // Plant A2: source-build attribution helper + stripped-build-name mutant.
        const forwardedTipAttributionOk = (consoleText: string, fig: Record<string, unknown> | null, part: string, srcBuild: string): boolean => {
          const tipConsole = consoleText.split('\n').find(l => l.includes('TIP_OVER_ROOT:')) ?? '';
          const tipJson = (fig?.TIP_OVER_ROOT ?? null) as Record<string, unknown> | null;
          const fwd = (tipJson?.forwarded_from_build as { not_swinging?: Record<string, string> } | undefined)?.not_swinging;
          return tipConsole.includes(part) && tipConsole.includes(srcBuild) && fwd?.[part] === srcBuild;
        };

        // Plant A3: forwarding leaves zero measurable swinging parts -> TIP_OVER_ROOT must be SKIP (never PASS), still naming part and build.
        writeTurnExceptionBuild(join(dir1679, 'turn-char-only-sleeve'), {
          includeSkirt: false,
          checkFields: { TIP_OVER_ROOT: { status: 'SKIP', reason: "none of \"sleeve\" could be measured: sleeve: declared not swinging by the scene file's not_swinging, so it is not held to the bar", declared_not_swinging: ['sleeve'] } },
        });
        const onlySleeveScene = join(dir1679, 'turn-only-sleeve.json');
        writeFileSync(onlySleeveScene, sceneText({
          canvas: { width: 64, height: 64 },
          characters: [{ id: 'hero', build: 'turn-char-only-sleeve', offset: [0, 0] }],
          order: ['hero'],
        }));
        const onlySleeveOut = join(dir1679, 'turn-only-sleeve-out');
        const onlySleeveRun = runCli(['compose', '--scene', onlySleeveScene, '--out', onlySleeveOut, '--no-extremes']);
        const onlySleeveFig = readJsonFile(join(onlySleeveOut, 'check', 'check.json'));
        const onlySleeveTipOutcome = (onlySleeveFig?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.TIP_OVER_ROOT;

        say(
          'SC1679D_COMPOSE_FORWARDS_CHECK_JSON_EXCEPTIONS_NAMING_BUILD_AND_SKIP_NOT_PASS',
          turnRun.status === 0 &&
            turnFig?.PASS === true &&
            turnFig?.requirements === undefined &&
            forwardedTipAttributionOk(turnRun.out, turnFig, 'hero:sleeve', 'turn-char') &&
            !forwardedTipAttributionOk(turnRun.out.replaceAll('turn-char', 'other-build'), turnFig, 'hero:sleeve', 'turn-char') &&
            unforwardedRun.status === 1 &&
            unforwardedRun.out.includes('CHECK_TIP_OVER_ROOT') &&
            unforwardedRun.out.includes('"hero:sleeve"') &&
            onlySleeveRun.status === 0 &&
            onlySleeveTipOutcome?.status === 'SKIP' &&
            onlySleeveTipOutcome?.reason === 'no-reading' &&
            forwardedTipAttributionOk(onlySleeveRun.out, onlySleeveFig, 'hero:sleeve', 'turn-char-only-sleeve'),
          `turnRun exit ${turnRun.status}, tipAttr=${forwardedTipAttributionOk(turnRun.out, turnFig, 'hero:sleeve', 'turn-char')}, reqInvented=${String(turnFig?.requirements !== undefined)}; ` +
            `plant unforwarded -> exit ${unforwardedRun.status}, CHECK_TIP_OVER_ROOT=${unforwardedRun.out.includes('CHECK_TIP_OVER_ROOT')}; ` +
            `all-excepted -> exit ${onlySleeveRun.status}, outcome=${JSON.stringify(onlySleeveTipOutcome)}, attr=${forwardedTipAttributionOk(onlySleeveRun.out, onlySleeveFig, 'hero:sleeve', 'turn-char-only-sleeve')}`,
          'issue #1679: compose forwards declared part exceptions exclusively from hash-bound check/check.json without inventing scene requirements, names each forwarded part and source build on the console line and in check.json, and records SKIP (never PASS) when forwarding leaves no measurable swinging part',
        );

        // (E) Slider-driven face exclusion + dial attribution + SKIP-not-PASS when all still slots are excluded.
        const turnStillConsole = turnRun.out.split('\n').find(l => l.includes('STILL_REGIONS_DARK:')) ?? '';
        const turnStillFace = ((turnFig?.STILL_REGIONS_DARK as Record<string, unknown> | undefined)?.face ?? null) as Record<string, unknown> | null;
        const turnSliderMap = turnStillFace?.slider_driven_slots as Record<string, string[]> | undefined;

        // Plant B1: without yaw_dial keyed on idle, a face vertex slipping on hip still fails CHECK_STILL_REGIONS_DARK.
        writeTurnExceptionBuild(join(dir1679, 'turn-char-face-slip'), {
          checkFields: { TIP_OVER_ROOT: { status: 'PASS', declared_not_swinging: ['sleeve'] } },
          faceHipSlip: true,
        });
        const faceSlipScene = join(dir1679, 'turn-face-slip.json');
        writeFileSync(faceSlipScene, sceneText({
          canvas: { width: 64, height: 64 },
          characters: [{ id: 'hero', build: 'turn-char-face-slip', offset: [0, 0] }],
          order: ['hero'],
        }));
        const faceSlipRun = runCli(['compose', '--scene', faceSlipScene, '--out', join(dir1679, 'turn-face-slip-out'), '--no-extremes']);

        // Plant B2: face excluded via yaw_dial AND shoes excluded via forwarded not_planted -> STILL_REGIONS_DARK must be SKIP (never PASS), naming slot, dial, and build.
        writeTurnExceptionBuild(join(dir1679, 'turn-char-no-still'), {
          checkFields: {
            BREATH_VISIBLE: { status: 'PASS', declared_not_planted: ['shoes'] },
            TIP_OVER_ROOT: { status: 'PASS', declared_not_swinging: ['sleeve'] },
          },
        });
        const noStillScene = join(dir1679, 'turn-no-still.json');
        writeFileSync(noStillScene, sceneText({
          canvas: { width: 64, height: 64 },
          characters: [{ id: 'hero', build: 'turn-char-no-still', offset: [0, 0] }],
          order: ['hero'],
          animations: {
            idle: {
              duration: 2,
              loop: true,
              tracks: [
                {
                  bone: 'hero:yaw_dial',
                  property: 'rotate',
                  keys: [{ t: 0, v: [0] }, { t: 0.5, v: [12] }, { t: 1, v: [0] }, { t: 1.5, v: [-12] }, { t: 2, v: [0] }],
                },
              ],
            },
          },
        }));
        const noStillOut = join(dir1679, 'turn-no-still-out');
        const noStillRun = runCli(['compose', '--scene', noStillScene, '--out', noStillOut, '--no-extremes']);
        const noStillFig = readJsonFile(join(noStillOut, 'check', 'check.json'));
        const noStillOutcome = (noStillFig?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.STILL_REGIONS_DARK;
        const noStillConsole = noStillRun.out.split('\n').find(l => l.includes('STILL_REGIONS_DARK:')) ?? '';
        const noStillBlock = (noStillFig?.STILL_REGIONS_DARK ?? null) as Record<string, unknown> | null;
        const noStillFaceSlider = ((noStillBlock?.face as Record<string, unknown> | undefined)?.slider_driven_slots ?? null) as Record<string, string[]> | null;

        say(
          'SC1679E_SLIDER_DRIVEN_FACE_EXCLUDED_WITH_DIAL_AND_ALL_EXCLUDED_SKIPS_NOT_PASS',
          turnRun.status === 0 &&
            turnStillConsole.includes('hero:face') &&
            turnStillConsole.includes('hero:yaw_dial') &&
            JSON.stringify(turnStillFace?.driven_slots) === '["hero:face"]' &&
            JSON.stringify(turnSliderMap) === '{"hero:face":["hero:yaw_dial"]}' &&
            faceSlipRun.status === 1 &&
            faceSlipRun.out.includes('CHECK_STILL_REGIONS_DARK') &&
            noStillRun.status === 0 &&
            noStillOutcome?.status === 'SKIP' &&
            noStillOutcome?.reason === 'no-eligible-region' &&
            noStillConsole.includes('"hero:face"') &&
            noStillConsole.includes('"hero:yaw_dial"') &&
            noStillConsole.includes('"hero:shoes"') &&
            noStillConsole.includes('turn-char-no-still') &&
            JSON.stringify(noStillFaceSlider) === '{"hero:face":["hero:yaw_dial"]}',
          `turnStillConsole=${turnStillConsole.trim()}; faceSlip exit=${faceSlipRun.status}; noStill exit=${noStillRun.status}, outcome=${JSON.stringify(noStillOutcome)}, console=${noStillConsole.trim()}`,
          'issue #1679: STILL_REGIONS_DARK excludes slots driven by an idle-keyed slider dial and names both slot and dial on the line and in check.json, keeps catching unkeyed face drift, and records SKIP (never PASS) when every still slot is excluded',
        );

        // (F) Fix C control: scoped character motion keeps empty easings/groups `{}` while planted deletion is refused by rigc with CE_MOTION_FIELD_SHAPE.
        const emptyMetaDir = writeManifestBuild(join(dir1679, 'empty-meta'));
        const emptyMetaMotionPath = join(emptyMetaDir, 'rig', 'motion.json');
        const emptyMetaMotionRaw = JSON.parse(readFileSync(emptyMetaMotionPath, 'utf8')) as Record<string, unknown>;
        emptyMetaMotionRaw.easings = {};
        emptyMetaMotionRaw.groups = {};
        const emptyMetaIdle = (emptyMetaMotionRaw.animations as Record<string, { tracks: Array<Record<string, unknown>> }>).idle;
        emptyMetaIdle.tracks = emptyMetaIdle.tracks.filter(tr => typeof tr.bone === 'string').map(tr => ({
          ...tr,
          keys: (tr.keys as Array<Record<string, unknown>>).map(({ ease: _e, ...k }) => k),
        }));
        writeFileSync(emptyMetaMotionPath, rigJsonText(emptyMetaMotionRaw));
        const emptyMetaScene = join(dir1679, 'empty-meta-scene.json');
        writeFileSync(emptyMetaScene, sceneText({
          canvas: { width: 120, height: 56 },
          characters: [
            { id: 'alpha', build: 'alpha', offset: [4, 4] },
            { id: 'bare', build: 'empty-meta', offset: [64, 8] },
          ],
          order: ['alpha', 'bare'],
        }));
        const emptyMetaRun = runCli(['compose', '--scene', emptyMetaScene, '--out', join(dir1679, 'empty-meta-out'), '--no-extremes']);

        const plantedMissingEasingsDir = join(dir1679, 'plant-missing-easings');
        mkdirSync(plantedMissingEasingsDir, { recursive: true });
        const plantedMotionNoEasings = { ...emptyMetaMotionRaw };
        delete plantedMotionNoEasings.easings;
        writeFileSync(join(plantedMissingEasingsDir, 'motion.json'), JSON.stringify(plantedMotionNoEasings));
        const localRigc = rigcRunnerAt(bin, spawnRigc);
        const missingEasingsBuild = localRigc([
          'build',
          '--rig', join(emptyMetaDir, 'rig', 'rig.json'),
          '--motion', join(plantedMissingEasingsDir, 'motion.json'),
          '--out', join(plantedMissingEasingsDir, 'build'),
          ...packedBuildArgs(DEFAULT_PACK_MODE),
        ]);

        say(
          'SC1679F_SCOPED_CHARACTER_MOTION_KEEPS_EMPTY_EASINGS_AND_GROUPS_FOR_RIGC',
          isDeepStrictEqual(emptyMetaMotionRaw.easings, {}) &&
            isDeepStrictEqual(emptyMetaMotionRaw.groups, {}) &&
            emptyMetaRun.status === 0 &&
            missingEasingsBuild.status !== 0 &&
            missingEasingsBuild.out.includes('CE_MOTION_FIELD_SHAPE') &&
            missingEasingsBuild.out.includes('easings'),
          `bare easings=${JSON.stringify(emptyMetaMotionRaw.easings)}, groups=${JSON.stringify(emptyMetaMotionRaw.groups)}, emptyMetaRun exit=${emptyMetaRun.status}; planted missing easings rigc exit=${missingEasingsBuild.status} (${missingEasingsBuild.out.trim().split('\n')[0] ?? ''})`,
          'issue #1679: multi-character scoped motion retains empty easings and groups objects so rigc accepts the character build, whereas deleting easings is refused with CE_MOTION_FIELD_SHAPE',
        );

        // (G) Fix D2 control: top-level seam_frame_scale comes from worstSeamReport, not characterReports[0].
        const writeTintedClothBuild = (buildHome: string, srcSide: number, delta: number): string => {
          const b = writeManifestBuild(buildHome);
          const clothPngPath = join(b, 'parts', 'cloth.png');
          const img = decodePngBytes(new Uint8Array(readFileSync(clothPngPath)), clothPngPath);
          let changed = 0;
          for (let y = 0; y < img.height && changed < srcSide * srcSide; y++) {
            for (let x = 0; x < img.width && changed < srcSide * srcSide; x++) {
              const idx = (y * img.width + x) * 4;
              if (img.data[idx + 3] === 255) {
                img.data[idx] = Math.min(255, img.data[idx] + delta);
                changed++;
              }
            }
          }
          writeFileSync(clothPngPath, encodePngBytes(img));
          return b;
        };
        // At scale 0.5, 4x4 = 16 source px maps to ~4 frame px over 40 (16 rig px <= 50, PASS), making beta the worst seam character while alpha at scale 1 has 0 diff.
        writeTintedClothBuild(join(dir1679, 'beta-mild'), 4, 48);
        const d2GreenScene = join(dir1679, 'd2-green.json');
        writeFileSync(d2GreenScene, sceneText({
          canvas: { width: 120, height: 56 },
          characters: [
            { id: 'alpha', build: 'alpha', offset: [4, 4], scale: 1 },
            { id: 'beta', build: 'beta-mild', offset: [64, 8], scale: 0.5 },
          ],
          order: ['alpha', 'beta'],
        }));
        const d2GreenOut = join(dir1679, 'd2-green-out');
        const d2GreenRun = runCli(['compose', '--scene', d2GreenScene, '--out', d2GreenOut, '--no-extremes']);
        const d2GreenFig = readJsonFile(join(d2GreenOut, 'check', 'check.json'));
        const d2GreenSeamLine = d2GreenRun.out.split('\n').find(l => l.includes('seam: setup pose at ')) ?? '';

        // Plant D2: ~20 frame px over 40 on beta at scale 0.5 is 80 rig px (> 50 -> FAIL), which would falsely read as 20 rig px (<= 50) if scale 1 from alpha were used.
        writeTintedClothBuild(join(dir1679, 'beta-over-scaled'), 10, 48);
        const d2FailScene = join(dir1679, 'd2-fail.json');
        writeFileSync(d2FailScene, sceneText({
          canvas: { width: 120, height: 56 },
          characters: [
            { id: 'alpha', build: 'alpha', offset: [4, 4], scale: 1 },
            { id: 'beta', build: 'beta-over-scaled', offset: [64, 8], scale: 0.5 },
          ],
          order: ['alpha', 'beta'],
        }));
        const d2FailOut = join(dir1679, 'd2-fail-out');
        const d2FailRun = runCli(['compose', '--scene', d2FailScene, '--out', d2FailOut, '--no-extremes']);
        const d2FailFig = readJsonFile(join(d2FailOut, 'check', 'check.json'));

        say(
          'SC1679G_WORST_CHARACTER_SEAM_FRAME_SCALE_GOVERNS_TOP_LEVEL_SEAM',
          d2GreenRun.status === 0 &&
            d2GreenFig?.seam_frame_scale === 0.5 &&
            d2GreenSeamLine.includes('scale 0.5000') &&
            d2FailRun.status === 1 &&
            d2FailFig?.seam_frame_scale === 0.5 &&
            Number(d2FailFig?.seam_px_over_40 ?? 0) > 12 &&
            Number(d2FailFig?.seam_px_over_40 ?? 0) <= 50 &&
            (d2FailFig?.bar_outcomes as Record<string, { status?: string }> | undefined)?.seam?.status === 'FAIL',
          `d2Green exit=${d2GreenRun.status}, seam_frame_scale=${String(d2GreenFig?.seam_frame_scale)}, line=${d2GreenSeamLine.trim()}; d2Fail exit=${d2FailRun.status}, px_over_40=${String(d2FailFig?.seam_px_over_40)}, seam_frame_scale=${String(d2FailFig?.seam_frame_scale)}`,
          'issue #1679: top-level seam_frame_scale and console seam scale match the selected worstSeamReport character rather than characterReports[0]',
        );

        // (H) Fix D3 control: composed scene with seam_over_motion.required: true passes when closed and fails with seam-cells.json when open.
        const writeMotionSeamPairBuild = (buildHome: string, openGap: boolean, duration = 1, separateAtSetup = false): string => {
          const cfg: Record<string, unknown> = {
            ...rigConfig(),
            assemble: { rig_scale: 0.5, plan: [['upper', 'full', 'topwear'], ['lower', 'full', 'handwear-r']] },
            bones: [
              { name: 'arm0', parent: 'root', at: [20, 14] },
              { name: 'arm1', parent: 'arm0', at: [20, 21] },
            ],
            meshes: {},
            regions: { upper: 'arm0', lower: 'arm1' },
            motion: {
              duration,
              tracks: [
                openGap
                  ? { bone: 'arm1', prop: 'translatey', amp: 14, period: 1, phase: 0 }
                  : { bone: 'arm1', prop: 'rotate', amp: 4, period: 1, phase: 0 },
              ],
            },
          };
          const p = rigParts();
          p.parts = [
            { ...p.parts[0], name: 'upper', from: 'full:topwear', x: 14, y: 10, w: 12, h: 14, opaque_px: 12 * 14 },
            { ...p.parts[0], name: 'lower', from: 'full:handwear-r', x: separateAtSetup ? 28 : 14, y: 18, w: 12, h: 14, opaque_px: 12 * 14 },
          ];
          const imgs = new Map([['upper', block(12, 14)], ['lower', block(12, 14)]]);
          const builtRig = buildRig(parseConfig(cfg), p, imgs);
          mkdirSync(join(buildHome, 'rig', 'images'), { recursive: true });
          mkdirSync(join(buildHome, 'parts'), { recursive: true });
          mkdirSync(join(buildHome, 'check'), { recursive: true });
          for (const [file, img] of builtRig.images) writeFileSync(join(buildHome, 'rig', 'images', file), encodePngBytes(img));
          for (const [name, img] of imgs) writeFileSync(join(buildHome, 'parts', `${name}.png`), encodePngBytes(img));
          writeFileSync(join(buildHome, 'rig', 'rig.json'), rigJsonText(builtRig.rig));
          writeFileSync(join(buildHome, 'rig', 'motion.json'), rigJsonText(builtRig.motion));
          writeFileSync(join(buildHome, 'parts.json'), serializeParts(p));
          writeFileSync(
            join(buildHome, 'check', 'check.json'),
            `${JSON.stringify({ gate_spine_html_green: true, BREATH_VISIBLE: { status: 'PASS' }, PASS: true }, null, 1)}\n`,
          );
          return buildHome;
        };

        writeMotionSeamPairBuild(join(dir1679, 'limb-seam-closed'), false);
        writeMotionSeamPairBuild(join(dir1679, 'limb-seam-open'), true);
        const seamReqPath = join(dir1679, 'seam-required.json');
        writeFileSync(seamReqPath, JSON.stringify({
          spec: 'spine-parts-requirements/1',
          fps: 12,
          requirements: [],
          motion_seams: [{ part: 'limbhero:upper', neighbour: 'limbhero:lower' }],
          seam_over_motion: { required: true },
        }));
        const d3Breath = {
          bone: 'limbhero:arm0', property: 'translatey',
          keys: [{ t: 0, v: [0] }, { t: 0.25, v: [2] }, { t: 0.5, v: [0] }, { t: 0.75, v: [-2] }, { t: 1, v: [0] }],
        };
        const d3ClosedScene = join(dir1679, 'd3-closed.json');
        writeFileSync(d3ClosedScene, sceneText({
          canvas: { width: 48, height: 48 },
          characters: [{ id: 'limbhero', build: 'limb-seam-closed', offset: [4, 4] }],
          order: ['limbhero'],
          animations: {
            idle: {
              duration: 1,
              loop: true,
              tracks: [d3Breath],
            },
          },
        }));
        const d3ClosedOut = join(dir1679, 'd3-closed-out');
        const d3ClosedRun = runCli(['compose', '--scene', d3ClosedScene, '--out', d3ClosedOut, '--requirements', seamReqPath, '--no-extremes']);
        const d3ClosedFig = readJsonFile(join(d3ClosedOut, 'check', 'check.json'));
        const d3ClosedReq = ((d3ClosedFig?.[MOTION_SEAM_LINE] as Record<string, unknown> | undefined)?.required ?? null) as Record<string, unknown> | null;

        const d3OpenScene = join(dir1679, 'd3-open.json');
        writeFileSync(d3OpenScene, sceneText({
          canvas: { width: 48, height: 48 },
          characters: [{ id: 'limbhero', build: 'limb-seam-open', offset: [4, 4] }],
          order: ['limbhero'],
          animations: {
            idle: {
              duration: 1,
              loop: true,
              tracks: [d3Breath],
            },
          },
        }));
        const d3OpenOut = join(dir1679, 'd3-open-out');
        const request24 = join(dir1679, 'motion-seams-24.json');
        const request12 = join(dir1679, 'motion-seams-12.json');
        for (const [fps, path] of [[24, request24], [12, request12]] as const) {
          writeFileSync(path, rigJsonText({ spec: COMPOSE_SEAMS_REQUEST, animation: 'idle', fps }));
        }
        const d3OpenRun = runCli(['compose', '--scene', d3OpenScene, '--out', d3OpenOut, '--requirements', seamReqPath, '--no-extremes', '--motion-seams', request24]);
        const d3OpenFig = readJsonFile(join(d3OpenOut, 'check', 'check.json'));
        const d3CellsPath = join(d3OpenOut, 'check', 'seam-cells.json');
        const d3Cells = existsSync(d3CellsPath) ? readJsonFile(d3CellsPath) : null;
        const d3FirstFrame = Array.isArray(d3Cells?.frames) ? (d3Cells.frames[0] as Record<string, unknown> | undefined) : undefined;

        type SeamDiagnostic = { label: string; run: ReturnType<typeof runCli>; check?: ReturnType<typeof readJsonFile> };
        const saySeamCase = (name: string, ok: boolean, detail: string, why: string, ...diagnostics: SeamDiagnostic[]): void => {
          const failures = ok ? [] : diagnostics.map(({ label, run, check }) => {
            const lines = run.out.split('\n').map(line => line.trim()).filter(Boolean);
            const pertinent = [...new Set([...lines.filter(line => /\bFAIL\b/.test(line)), ...lines.slice(-4)])];
            const legacy = check === undefined ? '' : check === null ? '; legacy check.json absent'
              : `; legacy PASS=${String(check.PASS)}, failing bars=[${barsNotMet(check).join(', ')}]`;
            return `${label} exit=${run.status}${legacy}; CLI: ${pertinent.join(' | ') || '<no output>'}`;
          });
          say(name, ok, [detail, ...failures].join('; '), why);
        };
        const legacySeamGreen = (check: ReturnType<typeof readJsonFile>): boolean => {
          if (check?.PASS !== true || !checkBarIs(check, 'BREATH_VISIBLE', 'PASS') || !checkBarIs(check, MOTION_SEAM_LINE, 'PASS')) return false;
          const seam = check[MOTION_SEAM_LINE] as { required?: { status?: string } } | undefined;
          return seam?.required?.status === 'PASS';
        };

        saySeamCase(
          'SC1679H_COMPOSED_SEAM_OVER_MOTION_REQUIRED_PASSES_CLOSED_AND_FAILS_OPEN',
          d3ClosedRun.status === 0 &&
            d3ClosedFig?.PASS === true &&
            d3ClosedReq?.status === 'PASS' &&
            (d3ClosedFig?.bar_outcomes as Record<string, { status?: string }> | undefined)?.[MOTION_SEAM_LINE]?.status === 'PASS' &&
            d3OpenRun.status === 1 &&
            d3OpenFig?.PASS === false &&
            d3OpenRun.out.includes('CHECK_SEAM_OVER_MOTION_REQUIRED') &&
            d3FirstFrame?.pair === 'limbhero:upper|limbhero:lower',
          `closed exit=${d3ClosedRun.status}, required=${String(d3ClosedReq?.status)}; open exit=${d3OpenRun.status}, cellsWritten=${existsSync(d3CellsPath)}, firstPair=${String(d3FirstFrame?.pair)}`,
          'issue #1679: composed check evaluates seam_over_motion.required on per-character seam renders rather than failing on the stock no-parts placeholder, and writes prefixed seam-cells.json evidence when a seam opens to background',
          { label: 'closed compose', run: d3ClosedRun, check: d3ClosedFig },
          { label: 'open compose', run: d3OpenRun, check: d3OpenFig },
        );

        type BoundReport = {
          fps: number; frame_count: number; inventory_sha256: string; binding_sha256: string; unmeasured_roots: unknown[];
          verdict: { status: string; measured: number; skipped: number; failing_frames: number };
          pairs: Array<{ a: string; b: string; class: string; frames: Array<{
            index: number; time: number; status: string; finding?: string; reason?: string;
            gap_open?: { px: number; cell: number; box: number[] };
          }> }>;
        };
        const boundReport = (out: string): BoundReport | null =>
          readJsonFile(join(out, COMPOSE_SEAMS_DIR, 'report.json')) as BoundReport | null;
        const verifyBound = (out: string, request: string) => runCli(['compose', '--verify-motion-seams', out, '--motion-seams', request]);
        const openBound = boundReport(d3OpenOut);
        const background = openBound?.pairs[0]?.frames.find(row => row.finding === 'REQUIRED_BACKGROUND');
        const provedFail = verifyBound(d3OpenOut, request24);
        saySeamCase('SC1682A_BOUND_RENDER_REPORTS_REQUIRED_BACKGROUND_WITH_FRAME_AND_CELLS',
          openBound?.verdict.status === 'FAIL' && openBound.frame_count === 25 && (background?.gap_open?.px ?? 0) > 0 &&
            provedFail.status === 1 && provedFail.out.includes('bound motion seams: FAIL — OPENING'),
          `verified exit=${provedFail.status}; first background=${JSON.stringify(background ?? null)}; failing pair/frames=${openBound?.verdict.failing_frames}`,
          'The bound verdict reads Core gapOpen on the full scene and retains the failed frame, cell count, world cell size and box.',
          { label: 'open compose', run: d3OpenRun, check: d3OpenFig }, { label: 'open verifier', run: provedFail });

        const boundDuration = 4;
        writeMotionSeamPairBuild(join(dir1679, 'bound-closed'), false, boundDuration);
        const boundScene = join(dir1679, 'bound-scene.json');
        // Repeat the closed D3 torso translation on its original one-second grid.
        // Both drawings descend from arm0, so this is common motion to the pair.
        const boundBreath = {
          ...d3Breath,
          keys: [
            ...Array.from({ length: boundDuration }, (_, second) =>
              d3Breath.keys.slice(0, -1).map(key => ({ ...key, t: second + key.t }))).flat(),
            { t: boundDuration, v: [0] },
          ],
        };
        const boundIdle = { duration: boundDuration, loop: true, tracks: [boundBreath] };
        const boundSceneBody = {
          canvas: { width: 48, height: 48 },
          characters: [{ id: 'limbhero', build: 'bound-closed', offset: [4, 4] }],
          order: ['limbhero'],
        };
        writeFileSync(boundScene, sceneText({ ...boundSceneBody, animations: { idle: boundIdle } }));
        const boundOut = join(dir1679, 'bound-out');
        const boundDir = join(boundOut, COMPOSE_SEAMS_DIR);
        const boundArgs = ['compose', '--scene', boundScene, '--out', boundOut, '--requirements', seamReqPath, '--no-extremes'];
        mkdirSync(boundDir, { recursive: true });
        writeFileSync(join(boundDir, 'report.json'), 'stale');
        const unbound = runCli(boundArgs);
        const staleCleared = !existsSync(boundDir);
        const checkPath = join(boundOut, 'check', 'check.json');
        const unboundCheck = readJsonFile(checkPath);
        const legacyPaths = [checkPath, join(boundOut, 'scene.json'), join(boundOut, COMPOSE_RUN_FILE)];
        const before = legacyPaths.map(path => existsSync(path) ? readFileSync(path) : null);
        const bound24 = runCli([...boundArgs, '--motion-seams', request24]);
        const bound24Check = readJsonFile(checkPath);
        const read24 = boundReport(boundOut);
        const ok24 = verifyBound(boundOut, request24);
        const inventoryPath = join(boundDir, 'inventory.json');
        const inventory24 = existsSync(inventoryPath) ? readFileSync(inventoryPath) : Buffer.from('');
        const inventoryRows = inventory24.length === 0 ? [] : (JSON.parse(inventory24.toString()) as {
          frames: Array<{ path: string; sha256: string }>;
        }).frames;
        const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
        saySeamCase('SC1682B_FOUR_SECONDS_AT_24_FPS_MEASURES_ALL_97_PNG_FRAMES',
          bound24.status === 0 && legacySeamGreen(bound24Check) && ok24.status === 0 && read24?.fps === 24 && read24.frame_count === 97 &&
            read24.verdict.status === 'PASS' && read24.verdict.measured === 97 && read24.verdict.skipped === 0 &&
            read24.pairs.length === 1 && read24.pairs[0].a === 'limbhero:upper' && read24.pairs[0].b === 'limbhero:lower' &&
            read24.pairs[0].frames.every((row, index) => row.status === 'MEASURED' && row.index === index && row.time === index * (1 / 24)) &&
            read24.inventory_sha256 === sha(inventory24) && inventoryRows.length === 97 &&
            inventoryRows.every(row => existsSync(join(boundDir, row.path)) && sha(readFileSync(join(boundDir, row.path))) === row.sha256),
          `compose exit=${bound24.status}; verify exit=${ok24.status}; frame count=${read24?.frame_count}; verdict=${JSON.stringify(read24?.verdict)}; inventory_sha256=${read24?.inventory_sha256}`,
          'Literal prefixed slot names resolve on the actual gated compose build; every endpoint-inclusive sample supplies both geometry and the published PNG.',
          { label: '24 fps compose', run: bound24, check: bound24Check }, { label: '24 fps verifier', run: ok24 });
        saySeamCase('SC1682C_FLAG_OFF_NAMES_UNJUDGED_FRAMES_AND_LEGACY_OUTPUTS_MATCH',
          unbound.status === 0 && legacySeamGreen(unboundCheck) && bound24.status === 0 && legacySeamGreen(bound24Check) && staleCleared &&
            unbound.out.includes('COMPOSE_MOTION_SEAMS_NOT_JUDGED — bound render frames were not judged') &&
            !bound24.out.includes('COMPOSE_MOTION_SEAMS_NOT_JUDGED') &&
            before.every((bytes, i) => bytes !== null && existsSync(legacyPaths[i]) && bytes.equals(readFileSync(legacyPaths[i]))),
          `flag off exit=${unbound.status}; flag on exit=${bound24.status}; stale bundle cleared=${staleCleared}`,
          'Only the compose console carries the flag-off reason. The composed check report, scene report and compose receipt are byte identical.',
          { label: 'flag-off compose', run: unbound, check: unboundCheck }, { label: 'flag-on compose', run: bound24, check: bound24Check });

        const firstPng = join(boundDir, 'frames', 'f0000.png');
        let changedPng = { status: -1, out: '' };
        if (existsSync(firstPng)) {
          const original = readFileSync(firstPng);
          const changed = Buffer.from(original);
          changed[changed.length - 1] ^= 1;
          try {
            writeFileSync(firstPng, changed);
            changedPng = verifyBound(boundOut, request24);
          } finally {
            writeFileSync(firstPng, original);
          }
        }
        const okRestored = verifyBound(boundOut, request24);
        const bound12 = runCli([...boundArgs, '--motion-seams', request12]);
        const bound12Check = readJsonFile(checkPath);
        const read12 = boundReport(boundOut);
        const ok12 = verifyBound(boundOut, request12);
        const wrongFps = verifyBound(boundOut, request24);
        saySeamCase('SC1682D_CONSUMER_REFUSES_12_FOR_24_AND_CHANGED_PNG_WITH_SAME_FPS',
          changedPng.status === 1 && changedPng.out.includes('COMPOSE_MOTION_SEAMS_INVENTORY') && changedPng.out.includes('f0000.png') &&
            okRestored.status === 0 && bound12.status === 0 && legacySeamGreen(bound12Check) && ok12.status === 0 && read12?.frame_count === 49 &&
            wrongFps.status === 1 && wrongFps.out.includes('COMPOSE_MOTION_SEAMS_FPS') && wrongFps.out.includes('12 fps; consumer requires 24 fps'),
          `changed PNG exit=${changedPng.status}; restored exit=${okRestored.status}; 12 fps compose exit=${bound12.status}, count=${read12?.frame_count}; 12-for-24 exit=${wrongFps.status}` +
            `; 12 fps verdict=${JSON.stringify(read12?.verdict)}; inventory_sha256=${read12?.inventory_sha256}; binding_sha256=${read12?.binding_sha256}`,
          'The same-fps byte plant holds its report and inventory fixed, while the fps plant substitutes a real, individually verifiable 49-frame bundle.',
          { label: '12 fps compose', run: bound12, check: bound12Check }, { label: '12 fps verifier', run: ok12 },
          { label: 'changed PNG verifier', run: changedPng }, { label: 'restored PNG verifier', run: okRestored },
          { label: '12-for-24 verifier', run: wrongFps });

        const reportPath = join(boundDir, 'report.json');
        const semanticPlants: Array<readonly [string, (report: Omit<BoundReport, 'binding_sha256'>) => void]> = [
          ['aggregate verdict', report => { report.verdict.measured--; }],
          ['disagrees with the composed check class', report => { report.pairs[0].class = 'body-root'; }],
          ['unmeasured roots', report => { report.unmeasured_roots.push({ part: 'limbhero:lower' }); }],
          ['disagrees with the measured cells', report => { report.pairs[0].frames[0].finding = 'REQUIRED_BACKGROUND'; }],
          ['skipped frames require a named reason', report => {
            const { index, time } = report.pairs[0].frames[0];
            report.pairs[0].frames[0] = { index, time, status: 'SKIP', reason: 'UNKNOWN_REASON' };
          }],
        ];
        const semanticRefusals: boolean[] = [];
        const semanticDiagnostics: SeamDiagnostic[] = [];
        if (read12 !== null && read12.pairs[0]?.frames[0] !== undefined) {
          const original = readFileSync(reportPath);
          try {
            for (const [reason, plant] of semanticPlants) {
              const body = { ...structuredClone(read12) } as Omit<BoundReport, 'binding_sha256'> & { binding_sha256?: string };
              delete body.binding_sha256;
              plant(body);
              writeFileSync(reportPath, rigJsonText({ ...body, binding_sha256: sha(Buffer.from(rigJsonText(body))) }));
              const result = verifyBound(boundOut, request12);
              semanticDiagnostics.push({ label: reason, run: result });
              semanticRefusals.push(result.status === 1 && result.out.includes('COMPOSE_MOTION_SEAMS_BINDING') && result.out.includes(reason));
            }
          } finally {
            writeFileSync(reportPath, original);
          }
        }
        const semanticsRestored = verifyBound(boundOut, request12);
        saySeamCase('SC1682H_CONSUMER_REJECTS_SELF_DIGESTED_SEMANTIC_MISMATCHES',
          ok12.status === 0 && semanticRefusals.length === semanticPlants.length && semanticRefusals.every(Boolean) && semanticsRestored.status === 0,
          `before exit=${ok12.status}; rejected=${semanticRefusals.join(', ')}; restored exit=${semanticsRestored.status}`,
          'Each plant recomputes the binding digest while leaving the packed build and frame bytes fixed.',
          { label: '12 fps compose', run: bound12, check: bound12Check }, { label: 'before verifier', run: ok12 },
          ...semanticDiagnostics, { label: 'restored verifier', run: semanticsRestored });

        writeFileSync(boundScene, sceneText({
          ...boundSceneBody,
          animations: { idle: { ...boundIdle, tracks: [boundBreath, {
            bone: 'limbhero:arm1', property: 'translatey',
            keys: [{ t: 0, v: [0] }, { t: 1 / 24, v: [-14] }, { t: 1 / 12, v: [0] }, { t: boundDuration, v: [0] }],
          }] } },
        }));
        const betweenSamples = runCli([...boundArgs, '--motion-seams', request24]);
        const betweenSamplesCheck = readJsonFile(checkPath);
        const spike = boundReport(boundOut);
        const failedRows = spike?.pairs[0]?.frames.filter(row => row.finding === 'REQUIRED_BACKGROUND');
        saySeamCase('SC1682E_ONLY_THE_CONSUMER_GRID_SEES_A_BETWEEN_SAMPLE_OPENING',
          betweenSamples.status === 0 && legacySeamGreen(betweenSamplesCheck) && spike?.verdict.status === 'FAIL' &&
            failedRows?.length === 1 && failedRows[0].index === 1 && failedRows[0].time === 1 / 24 && (failedRows[0].gap_open?.px ?? 0) > 0,
          `compose exit=${betweenSamples.status}; bound verdict=${spike?.verdict.status}; failures=${JSON.stringify(failedRows ?? [])}`,
          'A scene-authored downstroke at frame 1 of 24 fps is between the existing 12 fps samples. Its bound verdict has its own failure while compose check stays green.',
          { label: 'between-sample compose', run: betweenSamples, check: betweenSamplesCheck });

        writeFileSync(boundScene, sceneText({
          ...boundSceneBody,
          animations: { idle: { ...boundIdle, tracks: [{ ...d3Breath, keys: [{ t: 0, v: [0] }, { t: boundDuration, v: [4] }] }] } },
        }));
        const openLoop = runCli([...boundArgs, '--motion-seams', request24]);
        saySeamCase('SC1682F_BOUND_RENDER_PRESERVES_COMPOSE_LOOP_CLOSURE',
          openLoop.status === 1 && openLoop.out.includes('SCENE_ANIMATION_LOOP_CLOSES') && !existsSync(boundDir) && !existsSync(checkPath),
          `open loop exit=${openLoop.status}; bundle present=${existsSync(boundDir)}; check present=${existsSync(checkPath)}`,
          'An authored open endpoint fails the compose loop gate before a bound render can be published.',
          { label: 'open-loop compose', run: openLoop, check: readJsonFile(checkPath) });

        writeMotionSeamPairBuild(join(dir1679, 'bound-no-band'), false, 1, true);
        writeFileSync(boundScene, sceneText({
          ...boundSceneBody,
          characters: [{ id: 'limbhero', build: 'bound-no-band', offset: [4, 4] }],
        }));
        const noBand = runCli([...boundArgs, '--motion-seams', request12]);
        const skipped = boundReport(boundOut);
        const skipVerified = verifyBound(boundOut, request12);
        saySeamCase('SC1682G_DRAWN_WITHOUT_A_SETUP_BAND_IS_NAMED_AND_CANNOT_PASS_REQUIRED',
          noBand.status === 1 && skipped?.verdict.status === 'FAIL' && skipped.verdict.skipped === 13 && skipped.verdict.measured === 0 &&
            skipped.pairs.length === 1 && skipped.pairs[0].frames.every(row => row.status === 'SKIP' && row.reason === 'NO_SETUP_BAND') &&
            skipVerified.status === 1 && skipVerified.out.includes('bound motion seams: FAIL — INCOMPLETE'),
          `compose exit=${noBand.status}; verified exit=${skipVerified.status}; verdict=${JSON.stringify(skipped?.verdict)}; first row=${JSON.stringify(skipped?.pairs[0]?.frames[0])}`,
          'Both slots draw through the take and Core returns zero banded samples. Every frame is a named skip and required coverage fails.',
          { label: 'no-band compose', run: noBand, check: readJsonFile(checkPath) }, { label: 'no-band verifier', run: skipVerified });

        // Issue #1713: motion-seams inventory carries declared_duration from skeleton.model.json beside packed duration.
        const requestAct12 = join(dir1679, 'motion-seams-act-12.json');
        writeFileSync(requestAct12, rigJsonText({ spec: COMPOSE_SEAMS_REQUEST, animation: 'act', fps: 12 }));
        const writeDigestedInventory = (outDir: string, nextInventory: Record<string, unknown>): void => {
          const seamDir = join(outDir, COMPOSE_SEAMS_DIR);
          const invText = rigJsonText(nextInventory);
          writeFileSync(join(seamDir, 'inventory.json'), invText);
          const repPath = join(seamDir, 'report.json');
          const repRaw = JSON.parse(readFileSync(repPath, 'utf8')) as Record<string, unknown>;
          delete repRaw.binding_sha256;
          repRaw.inventory_sha256 = sha(Buffer.from(invText));
          writeFileSync(repPath, rigJsonText({ ...repRaw, binding_sha256: sha(Buffer.from(rigJsonText(repRaw))) }));
        };

        const declaredThirds = 10 / 3;
        const packedThirds = Math.fround(declaredThirds);
        const thirdsScene = join(dir1679, 'thirds-scene.json');
        writeFileSync(thirdsScene, sceneText({
          canvas: { width: 48, height: 48 },
          characters: [{ id: 'limbhero', build: 'limb-seam-closed', offset: [4, 4] }],
          order: ['limbhero'],
          animations: {
            idle: { duration: 1, loop: true, tracks: [d3Breath] },
            act: {
              duration: declaredThirds,
              loop: false,
              tracks: [{
                bone: 'limbhero:arm0',
                property: 'translatey',
                keys: [{ t: 0, v: [0] }, { t: 1, v: [2] }, { t: declaredThirds, v: [0] }],
              }],
            },
          },
        }));
        const thirdsOut = join(dir1679, 'thirds-out');
        const thirdsRun = runCli(['compose', '--scene', thirdsScene, '--out', thirdsOut, '--requirements', seamReqPath, '--no-extremes', '--motion-seams', requestAct12]);
        const thirdsVerify = verifyBound(thirdsOut, requestAct12);
        const thirdsInvPath = join(thirdsOut, COMPOSE_SEAMS_DIR, 'inventory.json');
        const thirdsRepPath = join(thirdsOut, COMPOSE_SEAMS_DIR, 'report.json');
        const thirdsInv = (existsSync(thirdsInvPath) ? JSON.parse(readFileSync(thirdsInvPath, 'utf8')) : null) as Record<string, unknown> | null;
        const expectedInvKeys = ['spec', 'animation', 'fps', 'duration', 'declared_duration', 'frame_count', 'frames'];
        let thirdsDurationPlant = { status: -1, out: '' };
        if (thirdsInv !== null && existsSync(thirdsRepPath)) {
          const origInvBytes = readFileSync(thirdsInvPath);
          const origRepBytes = readFileSync(thirdsRepPath);
          try {
            writeDigestedInventory(thirdsOut, { ...thirdsInv, duration: declaredThirds });
            thirdsDurationPlant = verifyBound(thirdsOut, requestAct12);
          } finally {
            writeFileSync(thirdsInvPath, origInvBytes);
            writeFileSync(thirdsRepPath, origRepBytes);
          }
        }
        const thirdsDurationRestored = verifyBound(thirdsOut, requestAct12);
        saySeamCase(
          'SC1713A_DECLARED_DURATION_RECONCILES_FLOAT32_THIRD_SECOND_TAKE',
          thirdsRun.status === 0 && thirdsVerify.status === 0 && thirdsInv !== null &&
            isDeepStrictEqual(Object.keys(thirdsInv), expectedInvKeys) &&
            thirdsInv.duration === packedThirds && thirdsInv.declared_duration === declaredThirds &&
            thirdsInv.duration !== thirdsInv.declared_duration && thirdsInv.frame_count === 41 &&
            thirdsDurationPlant.status === 1 && thirdsDurationPlant.out.includes('COMPOSE_MOTION_SEAMS_INVENTORY') &&
            thirdsDurationPlant.out.includes(`packed duration ${packedThirds}s`) && thirdsDurationRestored.status === 0,
          `compose exit=${thirdsRun.status}; verify exit=${thirdsVerify.status}; keys=${JSON.stringify(thirdsInv === null ? null : Object.keys(thirdsInv))}; duration=${String(thirdsInv?.duration)}; declared_duration=${String(thirdsInv?.declared_duration)}; plant exit=${thirdsDurationPlant.status}; restored exit=${thirdsDurationRestored.status}`,
          'issue #1713: a 10/3 s take records both packed float32 duration and declared binary64 duration in fixed key order, while substituting the binary64 value into duration fails inventory validation',
          { label: '10/3 compose', run: thirdsRun }, { label: '10/3 verifier', run: thirdsVerify },
          { label: 'binary64-in-duration plant', run: thirdsDurationPlant }, { label: 'restored verifier', run: thirdsDurationRestored },
        );

        const holdDeclared = 1.045;
        const holdLastKey = 1.035;
        const holdScene = join(dir1679, 'hold-scene.json');
        writeFileSync(holdScene, sceneText({
          canvas: { width: 48, height: 48 },
          characters: [{ id: 'limbhero', build: 'limb-seam-closed', offset: [4, 4] }],
          order: ['limbhero'],
          animations: {
            idle: { duration: 1, loop: true, tracks: [d3Breath] },
            act: {
              duration: holdDeclared,
              loop: false,
              tracks: [{
                bone: 'limbhero:arm0',
                property: 'translatey',
                keys: [{ t: 0, v: [0] }, { t: 0.5, v: [2] }, { t: holdLastKey, v: [0] }],
              }],
            },
          },
        }));
        const holdOut = join(dir1679, 'hold-out');
        const holdRun = runCli(['compose', '--scene', holdScene, '--out', holdOut, '--requirements', seamReqPath, '--no-extremes', '--motion-seams', requestAct12]);
        const holdVerify = verifyBound(holdOut, requestAct12);
        const holdInvPath = join(holdOut, COMPOSE_SEAMS_DIR, 'inventory.json');
        const holdRepPath = join(holdOut, COMPOSE_SEAMS_DIR, 'report.json');
        const holdInv = (existsSync(holdInvPath) ? JSON.parse(readFileSync(holdInvPath, 'utf8')) : null) as Record<string, unknown> | null;
        let holdFroundPlant = { status: -1, out: '' };
        if (holdInv !== null && existsSync(holdRepPath)) {
          const origInvBytes = readFileSync(holdInvPath);
          const origRepBytes = readFileSync(holdRepPath);
          try {
            writeDigestedInventory(holdOut, { ...holdInv, duration: Math.fround(holdDeclared) });
            holdFroundPlant = verifyBound(holdOut, requestAct12);
          } finally {
            writeFileSync(holdInvPath, origInvBytes);
            writeFileSync(holdRepPath, origRepBytes);
          }
        }
        const holdRestored = verifyBound(holdOut, requestAct12);
        saySeamCase(
          'SC1713B_HOLD_TAKE_PACKED_DURATION_DIFFERS_FROM_FROUND_DECLARED',
          holdRun.status === 0 && holdVerify.status === 0 && holdInv !== null &&
            holdInv.declared_duration === holdDeclared && holdInv.duration === Math.fround(holdLastKey) &&
            holdInv.duration !== Math.fround(holdDeclared) &&
            holdInv.frame_count === 13 && Math.round(Math.fround(holdDeclared) * 12) + 1 === 14 &&
            holdFroundPlant.status === 1 && holdFroundPlant.out.includes('COMPOSE_MOTION_SEAMS_INVENTORY') &&
            holdFroundPlant.out.includes(`packed duration ${Math.fround(holdLastKey)}s`) && holdRestored.status === 0,
          `compose exit=${holdRun.status}; verify exit=${holdVerify.status}; duration=${String(holdInv?.duration)}; fround(declared)=${Math.fround(holdDeclared)}; declared_duration=${String(holdInv?.declared_duration)}; frame_count=${String(holdInv?.frame_count)}; plant exit=${holdFroundPlant.status}`,
          'issue #1713: when the last key sits before declared_duration within A09 hold slack, Core packs the timeline span rather than Math.fround(declared_duration)',
          { label: 'hold compose', run: holdRun }, { label: 'hold verifier', run: holdVerify },
          { label: 'fround(declared) plant', run: holdFroundPlant }, { label: 'restored hold verifier', run: holdRestored },
        );

        let legacyOmittedVerify = { status: -1, out: '' };
        let alteredDeclaredVerify = { status: -1, out: '' };
        let nonNumericDeclaredVerify = { status: -1, out: '' };
        if (thirdsInv !== null && existsSync(thirdsRepPath)) {
          const origInvBytes = readFileSync(thirdsInvPath);
          const origRepBytes = readFileSync(thirdsRepPath);
          try {
            const legacyInv = { ...thirdsInv };
            delete legacyInv.declared_duration;
            writeDigestedInventory(thirdsOut, legacyInv);
            legacyOmittedVerify = verifyBound(thirdsOut, requestAct12);

            writeDigestedInventory(thirdsOut, { ...thirdsInv, declared_duration: packedThirds });
            alteredDeclaredVerify = verifyBound(thirdsOut, requestAct12);

            writeDigestedInventory(thirdsOut, { ...thirdsInv, declared_duration: null });
            nonNumericDeclaredVerify = verifyBound(thirdsOut, requestAct12);
          } finally {
            writeFileSync(thirdsInvPath, origInvBytes);
            writeFileSync(thirdsRepPath, origRepBytes);
          }
        }
        const verifierRestored = verifyBound(thirdsOut, requestAct12);
        saySeamCase(
          'SC1713C_VERIFIER_REFUSES_ALTERED_DECLARED_DURATION_AND_ACCEPTS_LEGACY_OMISSION',
          legacyOmittedVerify.status === 0 &&
            alteredDeclaredVerify.status === 1 && alteredDeclaredVerify.out.includes('COMPOSE_MOTION_SEAMS_INVENTORY') &&
            alteredDeclaredVerify.out.includes(`declared_duration is ${packedThirds}; model "act" declares ${declaredThirds}s`) &&
            nonNumericDeclaredVerify.status === 1 && nonNumericDeclaredVerify.out.includes('COMPOSE_MOTION_SEAMS_INVENTORY') &&
            nonNumericDeclaredVerify.out.includes(`declared_duration is null; model "act" declares ${declaredThirds}s`) &&
            verifierRestored.status === 0,
          `legacy omitted exit=${legacyOmittedVerify.status}; altered float32 exit=${alteredDeclaredVerify.status}; null exit=${nonNumericDeclaredVerify.status}; restored exit=${verifierRestored.status}`,
          'issue #1713: --verify-motion-seams accepts older inventories without declared_duration and refuses any present declared_duration that differs from skeleton.model.json',
          { label: 'legacy omitted verifier', run: legacyOmittedVerify },
          { label: 'altered declared_duration verifier', run: alteredDeclaredVerify },
          { label: 'null declared_duration verifier', run: nonNumericDeclaredVerify },
          { label: 'restored verifier', run: verifierRestored },
        );

        const thirdsModelPath = join(thirdsOut, 'check', 'build', 'skeleton.model.json');
        const thirdsCheckPath = join(thirdsOut, 'check', 'check.json');
        let missingModelVerify = { status: -1, out: '' };
        let nonNumberModelVerify = { status: -1, out: '' };
        let negativeModelVerify = { status: -1, out: '' };
        let modelDurationRestored = { status: -1, out: '' };
        let missingModelWriteCode = '';
        let missingModelWriteDetail = '';
        if (existsSync(thirdsModelPath) && existsSync(thirdsCheckPath) && existsSync(thirdsRepPath)) {
          const origModelBytes = readFileSync(thirdsModelPath);
          const origCheckBytes = readFileSync(thirdsCheckPath);
          const origInvBytes = readFileSync(thirdsInvPath);
          const origRepBytes = readFileSync(thirdsRepPath);
          const plantModelDuration = (mutate: (entry: Record<string, unknown>) => void): string => {
            const modelObj = JSON.parse(origModelBytes.toString('utf8')) as { animations: Array<Record<string, unknown>> };
            const actEntry = modelObj.animations.find(entry => entry.name === 'act');
            if (actEntry !== undefined) mutate(actEntry);
            const nextModelText = rigJsonText(modelObj);
            writeFileSync(thirdsModelPath, nextModelText);
            const nextModelSha = sha(Buffer.from(nextModelText));
            const checkObj = JSON.parse(origCheckBytes.toString('utf8')) as Record<string, unknown>;
            checkObj.build = { ...(checkObj.build as Record<string, unknown>), model_sha256: nextModelSha };
            const nextCheckText = rigJsonText(checkObj);
            writeFileSync(thirdsCheckPath, nextCheckText);
            const nextCheckSha = sha(Buffer.from(nextCheckText));
            const repObj = JSON.parse(origRepBytes.toString('utf8')) as Record<string, unknown>;
            delete repObj.binding_sha256;
            repObj.sources = {
              ...(repObj.sources as Record<string, unknown>),
              model_sha256: nextModelSha,
              check_sha256: nextCheckSha,
            };
            writeFileSync(thirdsRepPath, rigJsonText({ ...repObj, binding_sha256: sha(Buffer.from(rigJsonText(repObj))) }));
            return nextModelSha;
          };
          try {
            plantModelDuration(entry => { delete entry.duration; });
            missingModelVerify = verifyBound(thirdsOut, requestAct12);
            plantModelDuration(entry => { entry.duration = null; });
            nonNumberModelVerify = verifyBound(thirdsOut, requestAct12);
            plantModelDuration(entry => { entry.duration = -1; });
            negativeModelVerify = verifyBound(thirdsOut, requestAct12);
          } finally {
            writeFileSync(thirdsModelPath, origModelBytes);
            writeFileSync(thirdsCheckPath, origCheckBytes);
            writeFileSync(thirdsInvPath, origInvBytes);
            writeFileSync(thirdsRepPath, origRepBytes);
          }
          modelDurationRestored = verifyBound(thirdsOut, requestAct12);
          try {
            const missingSha = plantModelDuration(entry => { delete entry.duration; });
            try {
              writeComposeSeams(
                thirdsOut,
                { spec: COMPOSE_SEAMS_REQUEST, animation: 'act', fps: 12 },
                { figures: { build: { model_sha256: missingSha } }, motionSeam: { pairs: [] } },
                () => ({ minX: 0, minY: 0, maxX: 48, maxY: 48, scale: 1, width: 48, height: 48 }),
              );
            } catch (err) {
              if (err instanceof PartsError && err.problems[0] !== undefined) {
                missingModelWriteCode = err.problems[0].code;
                missingModelWriteDetail = err.problems[0].detail;
              }
            }
          } finally {
            writeFileSync(thirdsModelPath, origModelBytes);
            writeFileSync(thirdsCheckPath, origCheckBytes);
          }
        }
        saySeamCase(
          'SC1713D_MISSING_OR_INVALID_MODEL_DURATION_IS_REFUSED_BY_NAME',
          missingModelVerify.status === 1 && missingModelVerify.out.includes('COMPOSE_MOTION_SEAMS_BUILD') &&
            missingModelVerify.out.includes('animation "act" duration is missing; a finite nonnegative number is required') &&
            missingModelWriteCode === 'COMPOSE_MOTION_SEAMS_BUILD' &&
            missingModelWriteDetail === 'animation "act" duration is missing; a finite nonnegative number is required' &&
            nonNumberModelVerify.status === 1 && nonNumberModelVerify.out.includes('COMPOSE_MOTION_SEAMS_BUILD') &&
            nonNumberModelVerify.out.includes('animation "act" duration is null; a finite nonnegative number is required') &&
            negativeModelVerify.status === 1 && negativeModelVerify.out.includes('COMPOSE_MOTION_SEAMS_BUILD') &&
            negativeModelVerify.out.includes('animation "act" duration is -1; a finite nonnegative number is required') &&
            modelDurationRestored.status === 0,
          `missing verify exit=${missingModelVerify.status}; write code=${missingModelWriteCode}; null verify exit=${nonNumberModelVerify.status}; negative verify exit=${negativeModelVerify.status}; restored exit=${modelDurationRestored.status}`,
          'issue #1713: both producer and verifier read animations[<name>].duration from skeleton.model.json directly and refuse missing or invalid durations with COMPOSE_MOTION_SEAMS_BUILD instead of falling back to 0',
          { label: 'missing model duration verifier', run: missingModelVerify },
          { label: 'null model duration verifier', run: nonNumberModelVerify },
          { label: 'negative model duration verifier', run: negativeModelVerify },
          { label: 'restored model duration verifier', run: modelDurationRestored },
        );

        const partsPkg1705 = readPackageIdentity(join(ROOT, 'package.json'));
        const holdComposeRunPath = join(holdOut, COMPOSE_RUN_FILE);
        const holdSceneReportPath = join(holdOut, SCENE_REPORT_FILE);
        let origBoundRunHasVersion = false;
        let legacyOmittedHadNoField = false;
        let legacyVerifyRun = { status: -1, out: '' };
        let legacyRunRecordExcludesComposeRun = false;
        let plantedTamperedSceneVerify = { status: -1, out: '' };
        let plantedNonRecordIncluded = false;
        let restoredBoundVerify = { status: -1, out: '' };
        let boundRunBytesRestored = false;
        if (existsSync(holdComposeRunPath) && existsSync(holdSceneReportPath)) {
          const origRunBytes = readFileSync(holdComposeRunPath);
          const origSceneBytes = readFileSync(holdSceneReportPath);
          const origRunObj = JSON.parse(origRunBytes.toString('utf8')) as Record<string, unknown>;
          origBoundRunHasVersion = origRunObj.spec === COMPOSE_RUN_SPEC &&
            origRunObj.parts_version === partsPkg1705.version &&
            Object.keys(origRunObj).join(',') === 'spec,parts_version,scene,characters,plate,plates,output_profile';
          const legacyRunObj = Object.fromEntries(Object.entries(origRunObj).filter(([k]) => k !== 'parts_version'));
          legacyOmittedHadNoField = !Object.hasOwn(legacyRunObj, 'parts_version') &&
            Object.keys(legacyRunObj).join(',') === 'spec,scene,characters,plate,plates,output_profile';
          const plantedNonRecordPath = join(holdOut, 'compose_run.json');
          try {
            const legacyText = rigJsonText(legacyRunObj);
            writeFileSync(holdComposeRunPath, legacyText);
            legacyVerifyRun = verifyBound(holdOut, requestAct12);
            const builtRecord = buildRunRecord({
              command: 'check',
              pkg: partsPkg1705,
              startedAt: '2026-01-01T00:00:00.000Z',
              finishedAt: '2026-01-01T00:00:01.000Z',
              outDir: holdOut,
              outputs: readdirSync(holdOut),
              argv: ['check', '--rig', 'rig', '--out', '.'],
            });
            const recordedPaths = builtRecord.outputs.map(o => o.path);
            legacyRunRecordExcludesComposeRun =
              isRunRecordFile(COMPOSE_RUN_FILE) &&
              isRunRecordFile(`nested/${COMPOSE_RUN_FILE}`) &&
              recordedPaths.includes(SCENE_REPORT_FILE) &&
              recordedPaths.includes('check/check.json') &&
              !recordedPaths.includes(COMPOSE_RUN_FILE) &&
              !recordedPaths.some(isRunRecordFile);

            // Planted red 1: on the same legacy compose-run.json directory, tampering with bound scene.json refuses.
            writeFileSync(holdSceneReportPath, Buffer.concat([origSceneBytes, Buffer.from(' ')]));
            plantedTamperedSceneVerify = verifyBound(holdOut, requestAct12);
            writeFileSync(holdSceneReportPath, origSceneBytes);

            // Planted red 2: non-record filenames (and an underscore-spelled copy of the legacy record) are not filtered out.
            writeFileSync(plantedNonRecordPath, legacyText);
            const plantedBuiltRecord = buildRunRecord({
              command: 'check',
              pkg: partsPkg1705,
              startedAt: '2026-01-01T00:00:00.000Z',
              finishedAt: '2026-01-01T00:00:01.000Z',
              outDir: holdOut,
              outputs: readdirSync(holdOut),
              argv: ['check', '--rig', 'rig', '--out', '.'],
            });
            plantedNonRecordIncluded =
              [SCENE_REPORT_FILE, REFUSAL_FILE, 'motion-seams/report.json', 'compose-run.json.bak', 'compose_run.json'].every(p => !isRunRecordFile(p)) &&
              plantedBuiltRecord.outputs.some(o => o.path === 'compose_run.json');
          } finally {
            rmSync(plantedNonRecordPath, { force: true });
            writeFileSync(holdSceneReportPath, origSceneBytes);
            writeFileSync(holdComposeRunPath, origRunBytes);
          }
          restoredBoundVerify = verifyBound(holdOut, requestAct12);
          boundRunBytesRestored = readFileSync(holdComposeRunPath).equals(origRunBytes);
        }
        saySeamCase(
          'SC1705B_VERIFY_MOTION_SEAMS_AND_RUN_RECORD_FILTER_ACCEPT_LEGACY_COMPOSE_RUN_WITHOUT_PARTS_VERSION',
          origBoundRunHasVersion && legacyOmittedHadNoField &&
            legacyVerifyRun.status === 0 && legacyVerifyRun.out === holdRestored.out &&
            legacyVerifyRun.out.includes('bound motion seams: PASS — COMPLETE, 13 verified frame(s);') &&
            legacyRunRecordExcludesComposeRun &&
            plantedTamperedSceneVerify.status === 1 && plantedTamperedSceneVerify.out.includes('COMPOSE_MOTION_SEAMS_BUILD') &&
            plantedTamperedSceneVerify.out.includes('the packed build, scene and check bytes must match the report') &&
            plantedNonRecordIncluded && restoredBoundVerify.status === 0 && boundRunBytesRestored,
          `orig versioned=${origBoundRunHasVersion}; legacy omitted exit=${legacyVerifyRun.status}; run-record filter=${legacyRunRecordExcludesComposeRun}; planted scene tamper exit=${plantedTamperedSceneVerify.status}; planted non-record caught=${plantedNonRecordIncluded}; restored exit=${restoredBoundVerify.status}`,
          'issue #1705: compose --verify-motion-seams and isRunRecordFile accept a compose output directory whose compose-run.json lacks parts_version, while still refusing a tampered scene.json and keeping non-record filenames in outputs',
          { label: 'legacy compose-run verifier', run: legacyVerifyRun },
          { label: 'planted tampered scene verifier', run: plantedTamperedSceneVerify },
          { label: 'restored compose-run verifier', run: restoredBoundVerify },
        );

        // (I) Fix D4 control: PHYSICS_CONTRIBUTES residuals at scale !== 1 normalize to the character's source rig units.
        const physCharDir = writeManifestBuild(join(dir1679, 'phys-char'));
        const physRigPath = join(physCharDir, 'rig', 'rig.json');
        const physRigRaw = JSON.parse(readFileSync(physRigPath, 'utf8')) as Record<string, unknown>;
        physRigRaw.constraints = [
          { type: 'physics', name: 'hem1_phys', bone: 'hem1', rotate: 1, inertia: 1, strength: 40, damping: 0.85, wind: 0, gravity: 0, mass: 1, mix: 1 },
        ];
        writeFileSync(physRigPath, rigJsonText(physRigRaw));

        const physScale1Scene = join(dir1679, 'phys-s1.json');
        writeFileSync(physScale1Scene, sceneText({
          canvas: { width: 80, height: 60 },
          characters: [{ id: 'phys', build: 'phys-char', offset: [10, 6], scale: 1 }],
          order: ['phys'],
        }));
        const physScale1Out = join(dir1679, 'phys-s1-out');
        const physScale1Run = runCli(['compose', '--scene', physScale1Scene, '--out', physScale1Out, '--no-extremes']);
        const physScale1Fig = readJsonFile(join(physScale1Out, 'check', 'check.json'));

        const physScaleHalfScene = join(dir1679, 'phys-s05.json');
        writeFileSync(physScaleHalfScene, sceneText({
          canvas: { width: 80, height: 60 },
          characters: [{ id: 'phys', build: 'phys-char', offset: [10, 6], scale: 0.5 }],
          order: ['phys'],
        }));
        const physScaleHalfOut = join(dir1679, 'phys-s05-out');
        const physScaleHalfRun = runCli(['compose', '--scene', physScaleHalfScene, '--out', physScaleHalfOut, '--no-extremes']);
        const physScaleHalfFig = readJsonFile(join(physScaleHalfOut, 'check', 'check.json'));

        type PhysRow = { max_rig_px?: number; p95_rig_px?: number; mean_rig_px?: number; max_of_diagonal?: number; moves?: boolean };
        const physRow1 = (((physScale1Fig?.characters as Record<string, Record<string, unknown>> | undefined)?.phys?.PHYSICS_CONTRIBUTES as { rows?: PhysRow[] } | undefined)?.rows?.[0]);
        const physRowHalf = (((physScaleHalfFig?.characters as Record<string, Record<string, unknown>> | undefined)?.phys?.PHYSICS_CONTRIBUTES as { rows?: PhysRow[] } | undefined)?.rows?.[0]);

        say(
          'SC1679I_SCALED_COMPOSED_PHYSICS_RESIDUAL_USES_UNSCALED_CHARACTER_RIG_UNITS',
          physScale1Run.status === 0 &&
            physScaleHalfRun.status === 0 &&
            physRow1?.moves === true &&
            physRowHalf?.moves === true &&
            typeof physRow1?.max_rig_px === 'number' &&
            physRow1.max_rig_px > 0.1 &&
            typeof physRowHalf?.max_rig_px === 'number' &&
            Math.abs(physRowHalf.max_rig_px - physRow1.max_rig_px) <= 0.005 &&
            typeof physRow1.max_of_diagonal === 'number' &&
            typeof physRowHalf.max_of_diagonal === 'number' &&
            Math.abs(physRowHalf.max_of_diagonal - physRow1.max_of_diagonal) <= 1e-3 &&
            Math.abs(physRowHalf.max_rig_px - 0.5 * physRow1.max_rig_px) > 0.04,
          `scale 1 -> max_rig_px=${String(physRow1?.max_rig_px)}, max_of_diagonal=${String(physRow1?.max_of_diagonal)}; scale 0.5 -> max_rig_px=${String(physRowHalf?.max_rig_px)}, max_of_diagonal=${String(physRowHalf?.max_of_diagonal)}`,
          'issue #1679: PHYSICS_CONTRIBUTES normalizes posed displacements by 1/scale so max_rig_px, p95_rig_px, mean_rig_px, and max_of_diagonal stay in the character source rig units rather than shrinking by scale',
        );
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}
