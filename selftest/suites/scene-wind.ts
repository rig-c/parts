import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { RIGC_MODEL_DOCUMENT } from '../../src/build.ts';
import { IDLE_FPS, type MotionSpec } from '../../src/motion.ts';
import { type ComposedScene, SCENE_REPORT_FILE, SCENE_SPEC } from '../../src/scene.ts';
import {
  SCENE_WIND, sceneOutputFiles, sceneText, sceneWindBody, writeSceneWindBuild, writeSceneWindFixture,
} from '../../fixtures/scene.ts';
import { physicsOnlyClips } from '../../src/physics-clips.ts';
import type { FixtureCaseReporter, SceneSuiteDependencies } from '../../selftest.ts';
import { REFUSAL_FILE, readComposeRefusal, sceneAddressCoverage, sceneAddressCoverageGreen } from './scene-support.ts';

export function runSceneWindControls(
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
