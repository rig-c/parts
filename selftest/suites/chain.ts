import { checkRowFaults } from '../../tools/check_row_scope.ts';
import { validationRebuildProbe } from '../../fixtures/validation_rebuild.ts';
import { validationHoleProbe } from '../../fixtures/validation_hole.ts';
import { validationInput, validationScope, VALIDATION_VARIANTS } from '../../fixtures/validation_cache.ts';
import { COINCIDE_LINE, type SupportReport } from '../../src/coincide.ts';
import { counter, section } from '../support.ts';
import { firstKeyOutOfOrder, keyOrderDigest, machineClass } from '../../tools/expected_form.ts';
import { argvPathFromOut } from '../../src/runstamp.ts';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import {
  DEFAULT_PACK_MODE,
  JUDGEMENT_LINES,
  measuredRules,
  packedBuildArgs,
  parsePackLines,
} from '../../src/check.ts';
import { IDLE_FPS } from '../../src/motion.ts';
import { readParts } from '../../src/parts.ts';
import { flattenRig } from '../../src/rig.ts';
import {
  ACTIVE_VALIDATION_FEATURES,
  FLAT_FORM_RENDER_CEILING,
  ROOT,
  checkBuildMatchesModel,
  checkLegacyProjection,
  checkOutcomeFaults,
  enterSampleProducerContext,
  firstLineDiff,
  flatFormLine,
  flatFormRender,
  lastLines,
  leaveSampleProducerContext,
  lineStatus,
  quietSay,
  readJsonAt,
  runCli,
  runValidationFeatureUnit,
  sampleAutoDepthBytes,
  sampleBuild,
  sampleView,
  splitPart,
  suiteRigc,
  temp,
  validationHole,
} from '../../selftest.ts';
import { jsonDiffs, chainTolerance, partsDiffs, summarise, runComparatorControls } from './chain-comparison.ts';
import { runProposalControls } from './chain-proposal.ts';
import { PUBLIC_SCENE_FOLDERS, sampleScenes } from './chain-scenes.ts';
import { runTravelControls, runMotionControls } from './chain-motion.ts';
import { runRigControls } from './chain-rig.ts';

/**
 * Two rig specs that share a motion spec and an images directory, each built
 * as `check` builds it (the packed rig-play build) and rendered by the
 * installed rigc — the setup pose (a throwaway `still` animation keying the
 * root by 0) and every idle frame at `IDLE_FPS`, `IDLE_MAX_PX` — and compared
 * frame for frame. A string is the reason nothing was compared.
 *
 * Both forms are compared with every physics constraint left out
 * (`withoutPhysics`, the loop bar's own door; issue #224). What the two forms
 * must share is the keyed pose, and a spring is not part of it: a `rotate`
 * drive steps off a bone's tip, and the flat form keeps no bone length, so
 * rigc's gate refuses that drive there by name (`A23_PHYSICS_CONSTRAINT_EFFECTIVE`,
 * "whose length is 0"), and where it is accepted it reads each bone's own
 * frame, which the two forms do not share.
 */
/**
 * A motion.json without the blink's `eyes` `scaley` track (issue #239): the face bones are turned to the eye line,
 * so the squash runs across it, and the flat form — every bone unturned — squashes across the page instead. What
 * the two forms must still draw alike is everything else.
 */
export function withoutEyeSquash(motion: unknown): unknown {
  const m = JSON.parse(JSON.stringify(motion)) as { animations: Record<string, { tracks: Array<{ group?: string; property: string }> }> };
  for (const a of Object.values(m.animations)) a.tracks = a.tracks.filter((t) => !(t.group === 'eyes' && t.property === 'scaley'));
  return m;
}

function sampleJudgementsPass(check: Record<string, unknown>, log: string): boolean {
  return JUDGEMENT_LINES.every(name => lineStatus(check, name) === 'PASS') && JUDGEMENT_LINES.every(name => log.includes(`[check]   ${name}: PASS — `));
}
function sampleBlinkHeld(fig: { closed?: string[]; idle_frames_closed?: number[]; hole_px?: number } | undefined): boolean {
  const shown = fig?.idle_frames_closed ?? [];
  const windows = (fig?.closed ?? []).map(line => /from ([\d.]+)s to ([\d.]+)s$/.exec(line)).map(match => match === null ? null : [Number(match[1]), Number(match[2])] as const);
  return shown.length > 0 && windows.length > 0 && windows.every(window => window !== null && shown.every(frame => frame / IDLE_FPS >= window[0] - 1e-9 && frame / IDLE_FPS <= window[1] + 1e-9)) && fig?.hole_px === 0;
}

function sampleSupportCoverage(support: SupportReport | undefined): boolean {
  const names = new Set(support?.pairs.flatMap(pair => [pair.back, pair.front]) ?? []);
  return support !== undefined && support.coverage.total === names.size * (names.size - 1) / 2 &&
    support.pairs.length === support.coverage.total && support.coverage.measured === 0 &&
    new Set(support.pairs.map(pair => JSON.stringify([pair.back, pair.front]))).size === support.coverage.total &&
    support.pairs.every(pair => pair.status === 'unavailable' && pair.boundary_length_px === null && typeof pair.reason === 'string');
}

/**
 * CH04's whole-file comparison of a validation variant's check.json (issue #1439): every key, in the
 * writer's order, under the chain tolerances. `build.model_sha256` is excluded by name: the model file's
 * path is part of what it hashes, and CH1372's model match holds it to the model file beside the report.
 * `pose_sha256` and the last place of `bounds` are exact on Linux, where the expected files are written;
 * on another platform a difference there is reported as machine class and not failed.
 */
export function chainCheckWholeFile(expectedText: string, currentText: string, platform: string): { over: string[]; within: string[]; machine: string[] } {
  const expected = JSON.parse(expectedText) as Record<string, unknown>;
  const current = JSON.parse(currentText) as Record<string, unknown>;
  const withoutModel = (v: Record<string, unknown>): Record<string, unknown> => {
    const out = { ...v };
    const build = out.build;
    if (build !== null && typeof build === 'object' && !Array.isArray(build)) {
      const { model_sha256: _model, ...rest } = build as Record<string, unknown>;
      out.build = rest;
    }
    const req = out.requirements;
    if (req !== null && typeof req === 'object' && !Array.isArray(req)) {
      const file = (req as Record<string, unknown>).file;
      if (file !== null && typeof file === 'object' && !Array.isArray(file)) {
        out.requirements = { ...(req as Record<string, unknown>), file: { ...(file as Record<string, unknown>), path: '<from check out>' } };
      }
    }
    return out;
  };
  const diffs = jsonDiffs(withoutModel(expected), withoutModel(current), chainTolerance('check.json', expected));
  const machine: string[] = [];
  const over = diffs.over.filter((line) => {
    const m = /^(\S+): expected (.*), built (.*)$/.exec(line);
    if (platform === 'linux' || m === null) return true;
    const value = (text: string): unknown => { try { return JSON.parse(text) as unknown; } catch { return text; } };
    if (!machineClass(m[1], value(m[2]), value(m[3]))) return true;
    machine.push(`${m[1]} differs by machine class: held to Linux`);
    return false;
  });
  const orderE = keyOrderDigest(JSON.stringify(withoutModel(expected))), orderC = keyOrderDigest(JSON.stringify(withoutModel(current)));
  if (orderE !== orderC) over.push(`key order: ${firstKeyOutOfOrder(JSON.stringify(expected), JSON.stringify(current)) ?? 'differs'} is out of the writer's order`);
  return { over, within: diffs.within, machine };
}

function chainCheckGoldenCase(ex: string, out: string, key: string, say: ReturnType<typeof counter>['say']) {
  const exp = join(ex, 'expected');
  const expectedText = readFileSync(join(exp, 'check.json'), 'utf8');
  const currentText = readFileSync(join(out, 'check', 'check.json'), 'utf8');
  const current = JSON.parse(currentText) as Record<string, unknown>;
  const report = current[COINCIDE_LINE];
  const rowFaults1089 = checkRowFaults(current);
  const check = chainCheckWholeFile(expectedText, currentText, process.platform);
  const outcomeFaults = checkOutcomeFaults(current);
  const modelMatch = checkBuildMatchesModel(join(out, 'check', 'check.json'), join(out, 'check', 'build', 'skeleton.model.json'));
  const reqFileRec = ((current.requirements as Record<string, unknown> | undefined)?.file ?? null) as { path?: unknown; sha256?: unknown } | null;
  const valInputDir = validationInput(ROOT);
  const wantReqPath = valInputDir === null ? null : argvPathFromOut(join(valInputDir, 'requirements.json'), join(out, 'check'), ROOT);
  const resolvedReq = reqFileRec !== null && typeof reqFileRec.path === 'string' ? resolve(join(out, 'check'), reqFileRec.path) : '';
  const reqMatch = reqFileRec === null || (
    reqFileRec.path === wantReqPath &&
    existsSync(resolvedReq) &&
    createHash('sha256').update(readFileSync(resolvedReq)).digest('hex') === reqFileRec.sha256
  );
  const support = report as SupportReport | undefined;
  const droppedPair = support === undefined ? undefined : { ...support, pairs: support.pairs.slice(1) };
  say(`CH943_SUPPORT_COVERAGE_IS_EXPLICIT[${key}]`, sampleSupportCoverage(support) && !sampleSupportCoverage(droppedPair),
    JSON.stringify({ coverage: support?.coverage, droppedPairRefused: !sampleSupportCoverage(droppedPair) }), 'every unavailable pair explicit; deleting one actual pair fails the same coverage predicate');
  say(
    `CH04_CHECK_JSON_IS_THE_EXPECTED_WHOLE_FILE[${key}]`,
    check.over.length === 0 && rowFaults1089.length === 0,
    `${summarise(check)}${check.machine.length > 0 ? `; ${check.machine.length} machine-class field(s) held to Linux: ${check.machine.join('; ')}` : ''}; build.model_sha256 excluded (CH1372 holds it to the model file); row metadata: ${rowFaults1089.join('; ') || 'complete'}`,
    'issue #1439: the whole report, spec, bar_outcomes and build included, in the writer\'s key order, under the existing tolerances; no legacy projection.',
  );
  if (key === 'standard') {
    // Planted: the expected file's spec and one bar outcome changed; the legacy projection used to drop both.
    const planted = JSON.parse(expectedText) as Record<string, unknown>;
    const outcomes = planted.bar_outcomes as Record<string, unknown> | undefined;
    const bar = outcomes === undefined ? undefined : Object.keys(outcomes)[0];
    const specPlant = chainCheckWholeFile(JSON.stringify({ ...planted, spec: 'rig-parts-check/0' }, null, 2), currentText, process.platform);
    const barPlant = bar === undefined || outcomes === undefined ? null
      : chainCheckWholeFile(JSON.stringify({ ...planted, bar_outcomes: { ...outcomes, [bar]: 'PLANTED' } }, null, 2), currentText, process.platform);
    const legacyHid = jsonDiffs(checkLegacyProjection({ ...planted, spec: 'rig-parts-check/0' }), checkLegacyProjection(current), chainTolerance('check.json', planted)).over.length === 0;
    say('CH1439_A_CHANGED_SPEC_OR_BAR_OUTCOME_IN_THE_EXPECTED_FILE_FAILS_CH04',
      check.over.length === 0 && specPlant.over.some((l) => l.startsWith('spec: ')) && barPlant !== null && barPlant.over.some((l) => l.startsWith(`bar_outcomes.${bar ?? ''}: `)),
      JSON.stringify({ spec: specPlant.over, bar: barPlant?.over ?? 'no bar_outcomes in the expected file', legacyProjectionHidSpec: legacyHid }),
      'issue #1439: CH04 compares the whole file, so the versioned outcome fields the legacy projection stripped are held to the snapshot.');
  }
  say(`CH1372_COMPLETED_CHAIN_REPORT_HAS_THE_DECLARED_OUTCOMES[${key}]`,
    outcomeFaults.length === 0 && current.PASS === true && modelMatch && reqMatch,
    JSON.stringify({ faults: outcomeFaults, modelMatch, reqMatch, build: current.build }),
    'The outcome map is well formed, the build model digest matches the model file beside the report, and requirements.file.path resolves from check/ to the requirements file with its sha256.');
}

function chainGateGoldenCase(ex: string, out: string, key: string, partCount: number, say: ReturnType<typeof counter>['say']) {
  const exp = join(ex, 'expected');
  const gates = ['gate_spine-html.txt'].map((f) => [f, firstLineDiff(readFileSync(join(exp, f), 'utf8'), readFileSync(join(out, 'check', f), 'utf8'))] as const);
  const pack = parsePackLines(readFileSync(join(out, 'check', 'gate_spine-html.txt'), 'utf8').split('\n'));
  say(
    `CH05_THE_GATE_FILE_IS_THE_EXPECTED_LINE_BY_LINE_AND_THE_PACK_HOLDS_EVERY_PART[${key}]`,
    gates.every(([, d]) => d === null) && pack.length === 1 && pack[0].regions === partCount,
    `${gates.map(([f, d]) => `${f}: ${d ?? 'identical'}`).join('; ')}; ${pack.map((p) => p.line).join(', ') || 'no pack line'} for ${partCount} part(s)`,
    "Exact gate text and packed region accounting over this original sample.",
  );
}

export function runValidationTravelProbe(key: string, out: string, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  runTravelControls(key, out, dir, say);
}

// ---------------------------------------------------------------------------
// chain: build on every fetched public example, against its expected/
// ---------------------------------------------------------------------------

export function runChainSuite(_corpus: string | null = null, pre = false): number | null {
  const part = splitPart('chain');
  if (part.head) section('chain: one original validation sample and its declared variants');
  const input = validationInput(ROOT);
  if (input === null) return part.head ? validationHole('chain') : null;
  const found = pre ? ['standard'] as const : VALIDATION_VARIANTS;
  const { say, bad } = counter();
  const dir = temp('chain');
  enterSampleProducerContext();
  let planted: { key: string; out: string; exp: string } | null = null;
  // The green builds by example key: the public scenes of issue #74 compose these, rather than building twice.
  const greenBuilds = new Map<string, string>();
  try {
    for (const group of (pre ? [] : ACTIVE_VALIDATION_FEATURES)) if (part.has('feature-' + group)) runValidationFeatureUnit(group, join(dir, 'feature-' + group), say);
    for (const key of found) {
      // Issue #1113 narrows #395 isolation: units in this shard may reuse a frozen,
      // digest-verified build. The closing unit requests its scene/comparator inputs
      // through that same cache. Other shards and invocations remain independent.
      const mine = part.has(key);
      if (!mine && !(part.tail && (planted === null || Object.values(PUBLIC_SCENE_FOLDERS).includes(key)))) continue;
      const build = sampleBuild(key);
      if (build === null) throw new Error('validation input disappeared during the run');
      const ex = sampleView(join(dir, 'views'), key, input);
      const exp = join(ex, 'expected');
      const out = build.out;
      const inputs = key === 'travel' ? join(input, 'inputs', 'travel') : join(input, 'inputs');
      // Issue #607: the config is typed relative to the run's directory, the repository root, so check.json's config
      // record — the path as typed and the sha256 of its bytes — is the same on every machine and expected/ holds it.
      const r = { status: 0, out: build.log };
      const tail = lastLines(r.out, 4);
      const stopped = r.out.split('\n').find((l) => l.startsWith('build: stopped at')) ?? null;
      const refusal = r.out.split('\n').filter((l) => /^\[[a-z]+\] {3}FAIL {2}/.test(l)).slice(0, 3);
      (mine ? say : quietSay)(
        `CH01_BUILD_IS_GREEN_AND_ENDS_WITH_THE_ARTIFACT[${key}]`,
        r.status === 0 && tail.length === 4 && tail[0].trim().startsWith('pack: ') && tail.slice(1).every((l) => existsSync(l.trim())),
        r.status === 0 ? `exit 0; ${tail.map((l) => l.trim().replace(`${out}/`, '')).join(' | ')}` : `exit ${r.status}; ${stopped ?? 'no stop line'}; ${refusal.join(' | ') || lastLines(r.out, 3).join(' | ')}`,
        "The actual original-sample pipeline must end green with its three existing gated artifacts.",
      );
      if (r.status !== 0) continue;
      greenBuilds.set(key, out);
      if (planted === null) planted = { key, out, exp };
      if (!mine) continue;

      if (pre) {
        chainCheckGoldenCase(ex, out, key, say);
        chainGateGoldenCase(ex, out, key, readParts(join(exp, 'parts.json')).parts.length, say);
        continue;
      }

      // Issue #670: the wind example's gesture set — a drawn-only subset set on its right arm, its forearm on a
      // front slot (#664) — lives in a second config beside config.json, so config.json and expected/ keep their bytes.
      // It is held to expected-wave/ as built (its set regions are drawn turned, which the flat form refuses), and
      // check --set passes on it.
      // Drawn alternate regions intentionally retain their pose; their original raw golden/set controls run before flat-form-only base controls.
      if (key === 'gesture') {
        say(`CH30_THE_GESTURE_CONFIG_BUILDS_GREEN[${key}]`, (readJsonAt(join(out, 'check', 'check.json')) as { PASS?: boolean }).PASS === true, `gated cached producer ${build.seconds.toFixed(3)} s`, 'the drawn gesture variant is produced by the real CLI');
        const waveFiles = ['parts.json', 'rig.json', 'motion.json', 'mesh_report.json', 'sets.json'].map(f =>
          [f, f === 'parts.json' ? partsDiffs(exp, out) : jsonDiffs(readJsonAt(join(exp, f)), readJsonAt(join(out, 'rig', f)), chainTolerance(f))] as const);
        say(`CH31_THE_GESTURE_BUILD_IS_ITS_EXPECTED_AS_PARSED_VALUES[${key}]`,
          readParts(join(out, 'parts.json')).painting_in_rig !== undefined && waveFiles.every(([, d]) => d.over.length === 0),
          waveFiles.map(([f, d]) => `${f}: ${summarise(d)}`).join(' | '), 'original synthetic set, held to explicit tracked expectations');
        const wc = runCli(['check', '--rig', join(out, 'rig'), '--parts', out, '--source', join(inputs, 'painting.png'),
          '--set', 'wave_r', '--requirements', join(input, 'requirements.json'), '--out', join(dir, 'gesture-check-set')]);
        const missingSet = runCli(['check', '--rig', join(out, 'rig'), '--parts', out, '--set', 'missing-validation-set', '--out', join(dir, 'gesture-missing-set')]);
        say(`CH32_CHECK_SET_PASSES_ON_THE_GESTURE_SET[${key}]`, wc.status === 0 && missingSet.status === 1 && missingSet.out.includes('CHECK_INPUT_PRESENT: --set missing-validation-set'),
          `exit ${wc.status}; ${wc.out.split('\n').find(l => l.trim().startsWith('seam (wave_r):')) ?? 'no seam line'}`,
          'the real check poses the declared drawn set and measures its seams');
        continue;
      }

      const autoTurnBytes = sampleAutoDepthBytes(build, join(dir, `${key}-refusal`));
      say(`CH844_AUTO_DEPTH_REFUSAL_KEEPS_PUBLIC_EXAMPLE_BYTES[${key}]`, autoTurnBytes.ok, autoTurnBytes.detail,
        'a real auto-surface refusal leaves every output byte unchanged; a whitespace defect is detected and restored on a private copy');

      const { expParts, builtRig } = runRigControls(key, ex, exp, out, say);
      const flatRender = flatFormRender(join(dir, `${key}-flat-form`), builtRig, flattenRig(builtRig), withoutEyeSquash(readJsonAt(join(out, 'rig', 'motion.json'))), join(out, 'rig', 'images'));
      if (key === 'standard') {
        const displaced = flattenRig(builtRig);
        const eye = displaced.bones.find(bone => bone.name === 'eye_r');
        if (eye === undefined) throw new Error('flat-form defect has no eye bone');
        eye.x = (eye.x ?? 0) + 2;
        const wrong = flatFormRender(join(dir, 'wrong-flat-form'), builtRig, displaced, withoutEyeSquash(readJsonAt(join(out, 'rig', 'motion.json'))), join(out, 'rig', 'images'));
        say('CH946_SAMPLE_FLAT_RENDER_DEFECT[CH12]', typeof flatRender !== 'string' && flatRender.max <= FLAT_FORM_RENDER_CEILING && typeof wrong !== 'string' && wrong.max > FLAT_FORM_RENDER_CEILING,
          `positive ${flatFormLine(flatRender)}; +1 root pixel defect ${flatFormLine(wrong)}`, 'same real renderer and unchanged pixel ceiling, independent model copy');
      }
      say(
        `CH12_THE_BUILD_RENDERS_AS_ITS_FLAT_FORM_WITHIN_THE_MEASURED_CEILING[${key}]`,
        typeof flatRender !== 'string' && flatRender.max <= FLAT_FORM_RENDER_CEILING,
        flatFormLine(flatRender),
        "Both forms use the real renderer, with physics and eye-axis squash omitted identically. The existing pixel ceiling is unchanged; CH946 plants a displaced eye.",
      );

      chainCheckGoldenCase(ex, out, key, say);

      runMotionControls(key, out, dir, input, r, say);
      runValidationTravelProbe(key, out, dir, say);

      const builtCheck = readJsonAt(join(out, 'check', 'check.json')) as Record<string, unknown>;
      const statuses = JUDGEMENT_LINES.map((n) => `${n} ${lineStatus(builtCheck, n) ?? 'absent'}`);
      say(
        `CH08_EVERY_JUDGEMENT_LINE_MEASURES_THE_EXAMPLE_AND_PASSES[${key}]`,
        sampleJudgementsPass(builtCheck, r.out) && JUDGEMENT_LINES.every(name => !sampleJudgementsPass({ ...builtCheck, [name]: { ...(builtCheck[name] as Record<string, unknown>), status: 'SKIP' } }, r.out)),
        statuses.join(', '),
        "Every core judgement must be measured PASS, in the JSON and console. Each planted SKIP fails this same predicate.",
      );

      const blinkFig = builtCheck.BLINK_NO_HOLE as { closed?: string[]; idle_frames_closed?: number[]; hole_px?: number } | undefined;
      const shownClosed = blinkFig?.idle_frames_closed ?? [];
      say(
        `CH904_THE_IDLE_FRAMES_SHOW_THE_CLOSED_EYE_AND_EACH_ONE_LIES_IN_THE_HOLD[${key}]`,
        sampleBlinkHeld(blinkFig) && !sampleBlinkHeld({ ...blinkFig, idle_frames_closed: [1000000] }),
        `idle_frames_closed ${JSON.stringify(shownClosed)} at ${IDLE_FPS} fps (${shownClosed.map((k) => (k / IDLE_FPS).toFixed(6)).join(', ') || 'none'} s) against ${(blinkFig?.closed ?? []).join('; ') || 'no closed window'}; hole ${blinkFig?.hole_px} px`,
        "Actual closed-eye frames must lie within every declared hold window and have zero holes. A frame outside the windows is the negative.",
      );

      chainGateGoldenCase(ex, out, key, expParts.parts.length, say);

      // The one gate: rigc's build under rig-play measures every rule validate under spine would. Run here,
      // where spine-core is present (the full entry), on this example's own rig; validate is not a stage any more.
      const subsetDir = join(dir, `${key}-subset`);
      const subBuild = spawnSync(suiteRigc(), ['build', '--rig', join(out, 'rig', 'rig.json'), '--motion', join(out, 'rig', 'motion.json'), '--out', subsetDir, ...packedBuildArgs(DEFAULT_PACK_MODE)], { encoding: 'utf8', maxBuffer: 1 << 28 });
      const subValidate = spawnSync(suiteRigc(), ['validate', subsetDir, '--profile', 'spine'], { encoding: 'utf8', maxBuffer: 1 << 28 });
      const builtRules = measuredRules(`${subBuild.stdout ?? ''}${subBuild.stderr ?? ''}`);
      const validRules = measuredRules(`${subValidate.stdout ?? ''}${subValidate.stderr ?? ''}`);
      const outside = validRules.filter((r) => !builtRules.includes(r));
      say(
        `CH09_VALIDATE_UNDER_SPINE_MEASURES_NO_RULE_THE_RIG_PLAY_BUILD_DOES_NOT[${key}]`,
        subBuild.status === 0 && subValidate.status === 0 && builtRules.length > 0 && validRules.length > 0 && outside.length === 0,
        `build exit ${subBuild.status}, ${builtRules.length} rule(s) measured; validate --profile spine exit ${subValidate.status}, ${validRules.length} rule(s) measured; ${outside.length === 0 ? 'every one of them is in the build\'s set' : `outside the build's set: ${outside.join(', ')}`}`,
        "The actual rig-play gate must include every measured spine-profile rule; the named extra-rule plant is in CH10.",
      );

      runProposalControls(key, ex, out, dir, say);
    }
    if (pre || !part.tail) return bad();

    // Issue #74's public scenes, composed from the builds above (each built once, here; in a sharded run, by the
    // closing unit).
    runPublicScenes(greenBuilds, dir, say);

    const standard = sampleBuild('standard');
    if (standard === null) throw new Error('sample disappeared before memo control');
    const scope = validationScope(ROOT);
    const rebuild = validationRebuildProbe(ROOT, scope.cache, scope.head, standard, join(dir, 'changed-input'));
    say('CH947_ONE_INPUT_BYTE_FORCES_ONE_REBUILD_THEN_REUSE', rebuild.ok, rebuild.detail, 'actual gated producer and immutable memo; metadata changes no art');
    const hole = validationHoleProbe(ROOT, join(dir, 'absent-sample'));
    say('CH948_ABSENT_SAMPLE_IS_A_REAL_ZERO_CONTROL_HOLE', hole.ok, hole.detail, 'actual private-copy selftest, no sample case can pass without its inputs');

    runComparatorControls(planted, say);
  } finally {
    leaveSampleProducerContext();
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}

export function runPublicScenes(green: ReadonlyMap<string, string>, dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  enterSampleProducerContext();
  try { sampleScenes(green, dir, say); } finally { leaveSampleProducerContext(); }
}
