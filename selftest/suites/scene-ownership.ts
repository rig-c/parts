import { compile as compileBoundaryRig, compileModel } from '@rig-c/core/compile';
import { CompileError } from '@rig-c/core/errors';
import { modelDocument as boundaryModelDocument } from '@rig-c/core/model';
import { readModel as readBoundaryModel } from '@rig-c/core/core';
import { threw } from '../support.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { RIGC_MODEL_DOCUMENT } from '../../src/build.ts';
import { type MotionSpec } from '../../src/motion.ts';
import { failLine as printedFailLine, type Problem, problemLine } from '../../src/errors.ts';
import { rigJsonText, type RigSpec } from '../../src/rig.ts';
import { type ComposedScene, composeFromFiles, SCENE_REPORT_FILE } from '../../src/scene.ts';
import { mergeSceneAnimations, readSceneAnimations, SCENE_BONE_AXES, sceneDrivenTakes } from '../../src/sceneclips.ts';
import { sceneOutputFiles, sceneText, writeFlatPlate, writeSceneBuild } from '../../fixtures/scene.ts';
import type { FixtureCaseReporter, SceneSuiteDependencies } from '../../selftest.ts';
import { REFUSAL_FILE, readComposeRefusal, composeFail, sceneAddressCoverage, sceneAddressCoverageGreen } from './scene-support.ts';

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
