import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  readSliderStretch, rigcRunnerAt, sliderStretchBindings, sliderStretchLine,
  type SliderStretchProvider, officialRenderer,
} from '../../src/check.ts';
import { rigJsonText } from '../../src/rig.ts';
import { composeFromFiles } from '../../src/scene.ts';
import { sceneOutputFiles } from '../../fixtures/scene.ts';
import { writeClipStretchScene } from '../../fixtures/clipstretch.ts';
import { checkClipStretch } from '../../src/clipstretch.ts';
import type { FixtureCaseReporter, SceneSuiteDependencies } from '../../selftest.ts';

export function runClipStretchSceneControls(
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
