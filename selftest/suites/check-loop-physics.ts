/** Check loop, declared-seam, and physics controls (CK03–CK513, CK1395–CK1714, PHC01–PHC06). */
import {
  PHYSICS_CONTRIBUTES_LINE,
  PHYSICS_LEVERS_TEXT,
  PHYSICS_OFF_TEXT,
  physicsDecls,
  physicsReach,
  type PhysicsContributionLine,
  type PhysicsContributionRow,
} from '../../src/physicscontrib.ts';
import fs, { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { COINCIDE_LINE } from '../../src/coincide.ts';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checkStage } from '../../src/build.ts';
import { CHECK_PARTS, IDLE_PEAK } from '../../fixtures/checkrig.ts';
import { f32 as coreF32 } from '@rig-c/core/compile';
import {
  checkStatuses,
  type CheckFigures,
  CLOTH_LINE,
  CORE_A09_FRAME,
  DEFAULT_PACK_MODE,
  float32Step,
  FOLD_LINE,
  GATE_PROFILE,
  IDLE_MAX_PX,
  maxRgbDiff,
  readFrameSet,
  type RigcRunner,
  rigcRunnerAt,
  runCheck,
  withoutPhysics,
} from '../../src/check.ts';
import { IDLE_FPS, TIME_SLACK } from '../../src/motion.ts';
import {
  checkBarIs,
  checkBarOutcomes,
  checkOutcomeFaults,
  failLine,
  isDriveRecord,
  onlyFailedCheckBar,
  readJsonFile,
  refusals,
  runCli,
  shippedLoopSeamFaults,
  spawnRigc,
  suiteRigc,
  writeCheckRig,
} from '../../selftest.ts';
import { CHECK_KEYS } from './check-shared.ts';

type CheckSay = (name: string, pass: boolean, detail: string, why: string) => void;
type CheckCliResult = ReturnType<typeof runCli>;
type CheckJson = ReturnType<typeof readJsonFile>;

export function runCheckLoopPhysicsControls(
  dir: string,
  rig: string,
  out: string,
  ok: CheckCliResult,
  fig: CheckJson,
  say: CheckSay,
): void {
    const loopRig = join(dir, 'loop');
    writeCheckRig(loopRig, { lastKey: IDLE_PEAK + 1 });
    const loop = runCli(['check', '--rig', loopRig, '--out', join(dir, 'loop-out')]);
    const lf = readJsonFile(join(dir, 'loop-out', 'check.json'));
    const ll = failLine(loop.out, 'CHECK_LOOP_CLOSES');
    const quoted = ll === null ? null : /max \|d\| (\d+)\/255/.exec(ll);
    say(
      'CK03_AN_IDLE_WHOSE_LAST_KEY_IS_NOT_ITS_FIRST_FAILS_THE_LOOP_WITH_THE_MAX_QUOTED',
      loop.status === 1 && onlyFailedCheckBar(lf, 'loop') && quoted !== null && Number(quoted[1]) > 0 && lf !== null && lf.loop_max_diff === Number(quoted[1]) && lf.PASS === false && failLine(loop.out, 'CHECK_SEAM') === null,
      `exit ${loop.status}; ${ll?.trim() ?? 'no CHECK_LOOP_CLOSES line'}; check.json loop_max_diff ${lf?.loop_max_diff ?? 'absent'}`,
      'the gate cannot see a loop that jumps — it passes it — so the loop check is the only thing between that idle and a README; the setup pose is unchanged, so the seam must stay quiet',
    );

    // Issue #244: a duration of a whole number of 1/12 s frames is accepted whether or not it is exact in binary.
    // 40/12 is 3.3333333333333335 and rigc writes its last frame at 40 * (1/12) = 3.333333333333333 — `!==` refused
    // it; 39/12 = 3.25 and 41/12 = 3.4166666666666665 round-trip exactly and passed before. Half a frame off, 40.5/12
    // = 3.375 s, rigc samples round(40.5) + 1 = 42 frames, the last at 41/12 s, 1/24 s past the duration: refused.
    const durations = ([['40', 40 / 12], ['39', 39 / 12], ['41', 41 / 12], ['40.5', 40.5 / 12]] as const).map(([label, d]) => {
      const r = join(dir, `duration-${label}`);
      writeCheckRig(r, { duration: d });
      const res = runCli(['check', '--rig', r, '--out', join(dir, `duration-${label}-out`)]);
      return { label, d, ...res, fig: readJsonFile(join(dir, `duration-${label}-out`, 'check.json')), refusal: failLine(res.out, 'CHECK_LOOP_LAST_FRAME_AT_DURATION') };
    });
    const whole = durations.filter((r) => r.label !== '40.5');
    const half = durations.find((r) => r.label === '40.5');
    say(
      'CK115_A_DURATION_OF_A_WHOLE_NUMBER_OF_FRAMES_IS_ACCEPTED_AND_HALF_A_FRAME_OFF_IS_REFUSED_BY_NAME',
      whole.every((r) => r.status === 0 && r.refusal === null && r.fig !== null && r.fig.loop_max_diff === 0) &&
        half !== undefined &&
        half.status !== 0 &&
        half.fig === null &&
        half.refusal !== null &&
        half.refusal.includes('the last at t = 3.4166666666666665s') &&
        half.refusal.includes("the idle's duration, 3.375s") &&
        half.refusal.includes(`(within ${TIME_SLACK} s)`),
      `${durations.map((r) => `${r.label}/12 = ${r.d} s: exit ${r.status}, ${r.refusal === null ? `loop_max_diff ${String(r.fig?.loop_max_diff)}` : r.refusal.trim().slice(0, 150)}`).join('; ')}`,
      `issue #244: the last frame's time and the duration are compared within TIME_SLACK (${TIME_SLACK} s, eight orders below a 1/12 s frame), the slack framesInside reads frames against key times with; a duration half a frame off is still refused, naming the last frame's time and the duration`,
    );

    // Issue #183: CHECK_LOOP_CLOSES reads the keyed loop. The front part hung on a bone `bob` at the root's origin
    // (so its art sits where it did) with a physics constraint on bob's x: the idle slides the root and bob lags it,
    // so the render — physics reset at frame 0 and stepped — ends where the keys do not say.
    const BOB_PHYSICS = { type: 'physics', name: 'bob_phys', bone: 'bob', x: 1, inertia: 0.5, strength: 100, damping: 0.85, mass: 1, mix: 1 };
    const withPhysics = (d: string): void => {
      const r = JSON.parse(readFileSync(join(d, 'rig.json'), 'utf8')) as { bones: unknown[]; slots: Array<{ bone: string }>; constraints?: unknown[] };
      r.bones.push({ name: 'bob', parent: 'root', x: 0, y: 0 });
      r.slots[1].bone = 'bob';
      r.constraints = [BOB_PHYSICS];
      writeFileSync(join(d, 'rig.json'), `${JSON.stringify(r, null, 2)}\n`);
    };
    const idleEnds = (d: string): number | null => {
      if (!existsSync(join(d, 'idle_frames', 'frames.json'))) return null;
      const set = readFrameSet(join(d, 'idle_frames'));
      return maxRgbDiff(set.frames[0].image, set.frames[set.frames.length - 1].image).max;
    };
    const physLine = '  loop physics: 1 physics constraint(s) left out of the loop\'s frames, reported, not judged — "bob_phys" on bone "bob" (rig.json)';

    const openPhys = join(dir, 'loop-phys');
    writeCheckRig(openPhys, { lastKey: IDLE_PEAK + 1 });
    withPhysics(openPhys);
    const openPhysOut = join(dir, 'loop-phys-out');
    const op = runCli(['check', '--rig', openPhys, '--out', openPhysOut, '--loop-seam-bar', '255,0', '--loop-seam-cap', '2']);
    const opf = readJsonFile(join(openPhysOut, 'check.json'));
    const opl = failLine(op.out, 'CHECK_LOOP_CLOSES');
    const openLoopLine = op.out.split('\n').find(line => line.startsWith('  loop: '));
    const openSeamFaults = shippedLoopSeamFaults(openPhysOut, opf, 2);
    say(
      'CK511_A_KEYED_LOOP_THAT_DOES_NOT_CLOSE_STILL_FAILS_WITH_A_PHYSICS_CONSTRAINT_PRESENT',
      op.status === 1 &&
        opl !== null &&
        opl.includes(', its physics constraint(s) left out') &&
        openLoopLine?.startsWith('  loop: FAIL') === true &&
        opf !== null &&
        opf.PASS === false && onlyFailedCheckBar(opf, 'loop') && openSeamFaults.length === 0 &&
        typeof opf.loop_max_diff === 'number' &&
        opf.loop_max_diff > 0 &&
        lf !== null &&
        opf.loop_max_diff === lf.loop_max_diff &&
        op.out.includes(physLine) &&
        !existsSync(join(openPhysOut, '_loop')),
      `exit ${op.status}; ${opl?.trim() ?? 'no CHECK_LOOP_CLOSES line'}; keyed max ${String(opf?.loop_max_diff)} vs CK03 ${String(lf?.loop_max_diff)}; ` +
        `${openLoopLine?.trim() ?? 'no loop line'}; shipped seam faults ${openSeamFaults.join(', ') || 'none'}`,
      'The idle whose last key differs from its first fails the keyed loop by the same figure as CK03, with bob and its physics omitted. A met physics-on report leaves that failure in place.',
    );

    const closedPhys = join(dir, 'phys');
    writeCheckRig(closedPhys);
    withPhysics(closedPhys);
    const cp = runCli(['check', '--rig', closedPhys, '--out', join(dir, 'phys-out')]);
    const cpf = readJsonFile(join(dir, 'phys-out', 'check.json'));
    const withSim = idleEnds(join(dir, 'phys-out'));
    const cpLoopLine = cp.out.split('\n').find((l) => l.startsWith('  loop: ')) ?? '';
    const cpSummary = cp.out.split('\n').find((l) => l.startsWith('check: ')) ?? '';
    say(
      'CK512_PHYSICS_ON_A_CLOSED_KEYED_LOOP_SKIPS_THE_LOOP_BAR_AND_STATES_PHYSICS_ON_FRAMES_WERE_NOT_MEASURED',
      cp.status === 0 &&
        cp.out.includes('check: PASS') &&
        failLine(cp.out, 'CHECK_LOOP_CLOSES') === null &&
        cpf !== null &&
        cpf.PASS === true &&
        !('loop_seam' in cpf) &&
        !existsSync(join(dir, 'phys-out', 'idle_frames', 'idle', 'loop-seam.json')) &&
        !checkBarIs(cpf, 'loop', 'PASS') &&
        checkBarIs(cpf, 'loop', 'physics-omitted') &&
        checkStatuses(cpf as unknown as CheckFigures).loop === 'SKIP' &&
        cpf.loop_max_diff === 0 &&
        JSON.stringify(cpf.skipped) === '{"loop":"physics-on idle frames not measured; 1 physics constraint(s) omitted"}' &&
        JSON.stringify(cpf.loop_physics) === '[{"name":"bob_phys","bone":"bob","in":"rig.json","row_scope":"rig","row_kind":"evidence","row_subjects":[]}]' &&
        Object.keys(cpf).join(',') === CHECK_KEYS.flatMap(key => {
          if (key === 'loop_max_diff') return [key, 'loop_physics'];
          if (key === 'RECOMPOSITE_HOLES') return [CLOTH_LINE, PHYSICS_CONTRIBUTES_LINE, key];
          if (key === COINCIDE_LINE) return ['skipped', key];
          return [key];
        }).join(',') &&
        cpLoopLine.startsWith('  loop: SKIP — physics-on frames not measured (1 physics constraint(s) omitted, named on the `loop physics:` line; ') &&
        cpLoopLine.includes('; physics-off idle ') &&
        cpLoopLine.endsWith(': max |d| 0 (0 required)') &&
        /\bskipped \((?:[^)]*, )?loop(?:, [^)]*)?\)/.test(cpSummary) &&
        cp.out.split('\n').filter((l) => l.startsWith('  loop physics: ')).length === 1 &&
        cp.out.includes(physLine) &&
        withSim !== null &&
        withSim > 0,
      `exit ${cp.status}; ${cpLoopLine.trim()}; ${cp.out.split('\n').find((l) => l.startsWith('  loop physics: '))?.trim() ?? 'no loop physics line'}; check.json bar_outcomes.loop ${JSON.stringify(checkBarOutcomes(cpf).loop ?? null)}, skipped ${JSON.stringify(cpf?.skipped ?? null)}, loop_max_diff ${String(cpf?.loop_max_diff)}, loop_physics ${JSON.stringify(cpf?.loop_physics ?? null)}; the idle as rendered with the constraint (idle_frames/) f0000 vs its last frame: max |d| ${withSim ?? 'not read'}/255`,
      'issue #1590: the physics-off posed loop closes while the shipped physics-on idle_frames/ differ at the wrap; check must NOT report loop PASS, must name the omitted constraint, and must say physics-on frames were not measured while keeping top-level PASS true',
    );

    const physIdleSet = readFrameSet(join(dir, 'phys-out', 'idle_frames'));
    const physLastIdx = physIdleSet.frames[physIdleSet.frames.length - 1]?.index ?? -1;
    const expectedSelectedFiles = [`f0000.png`, `f${String(physLastIdx).padStart(4, '0')}.png`];
    const loopRenderCalls: Array<{ args: string[]; files: string[]; setRecord: Record<string, unknown> | null }> = [];
    const live1704 = rigcRunnerAt(suiteRigc(), spawnRigc);
    const tap1704: RigcRunner = (args) => {
      const r = live1704(args);
      const outIdx = args.indexOf('--out');
      const outArg = outIdx >= 0 ? args[outIdx + 1] ?? '' : '';
      if (args[0] === 'render' && outArg.replaceAll('\\', '/').endsWith('/_loop/frames') && r.status === 0) {
        const sidecar = readJsonFile(join(outArg, 'frames.json'));
        const setRecord = sidecar !== null && Array.isArray(sidecar.sets) && isDriveRecord(sidecar.sets[0]) ? sidecar.sets[0] : null;
        const setDir = setRecord !== null && typeof setRecord.dir === 'string' ? join(outArg, setRecord.dir) : '';
        const files = setDir !== '' && existsSync(setDir) ? readdirSync(setDir).sort() : [];
        loopRenderCalls.push({ args: [...args], files, setRecord });
      }
      return r;
    };
    const tap1704Out = join(dir, 'phys-1704-out');
    const tap1704Report = runCheck(
      closedPhys, tap1704Out, tap1704, undefined, DEFAULT_PACK_MODE, undefined, undefined,
      false, false, undefined, false, undefined, undefined, undefined, undefined, true,
    );
    const plantedFull1704Out = join(dir, 'phys-1704-planted-full');
    const plantedFull1704 = refusals(() => runCheck(
      closedPhys, plantedFull1704Out,
      (args) => {
        const outIdx = args.indexOf('--out');
        const outArg = outIdx >= 0 ? args[outIdx + 1] ?? '' : '';
        if (args[0] === 'render' && outArg.replaceAll('\\', '/').endsWith('/_loop/frames')) {
          const atIdx = args.indexOf('--frames-at');
          const strippedArgs = atIdx < 0 ? args : [...args.slice(0, atIdx), ...args.slice(atIdx + 2)];
          return live1704(strippedArgs);
        }
        return live1704(args);
      },
      undefined, DEFAULT_PACK_MODE, undefined, undefined,
      false, false, undefined, false, undefined, undefined, undefined, undefined, true,
    ));
    const call1704 = loopRenderCalls[0];
    const framesAtArg = call1704 === undefined ? undefined : call1704.args[call1704.args.indexOf('--frames-at') + 1];
    const setFrames = call1704?.setRecord?.frames;
    say(
      'CK1704_KEYED_LOOP_RENDER_SELECTS_ONLY_FRAMES_0_AND_LAST',
      physLastIdx > 1 &&
        loopRenderCalls.length === 1 &&
        framesAtArg === `0,${physLastIdx}` &&
        ['--geometry', '--loop-seam', '--loop-seam-bar', '--loop-seam-cap'].every(flag => !call1704.args.includes(flag)) &&
        isDeepStrictEqual(call1704.files, expectedSelectedFiles) &&
        call1704.setRecord?.sampled === physIdleSet.sampled &&
        call1704.setRecord?.written === 2 &&
        Array.isArray(setFrames) &&
        setFrames.length === 2 &&
        !existsSync(join(tap1704Out, '_loop')) &&
        tap1704Report.figures.PASS === true &&
        tap1704Report.figures.loop_max_diff === 0 &&
        plantedFull1704 !== null &&
        plantedFull1704.problems.some(p => p.code === 'CHECK_LOOP_LAST_FRAME_AT_DURATION') &&
        !existsSync(join(plantedFull1704Out, 'check.json')),
      `calls=${loopRenderCalls.length}, --frames-at=${String(framesAtArg)}, files=${JSON.stringify(call1704?.files ?? null)}, sampled=${String(call1704?.setRecord?.sampled)}, written=${String(call1704?.setRecord?.written)}; planted unselected full render -> ${plantedFull1704?.problems.map(p => p.code).join(',') || 'PASSED'}, check.json=${existsSync(join(plantedFull1704Out, 'check.json'))}`,
      'issue #1704: the keyed loop render requests only frames 0 and last.index via --frames-at (writing no middle frames and no contact.png), while a planted unselected full render is refused by CHECK_LOOP_LAST_FRAME_AT_DURATION',
    );

    const declaredOut = join(dir, 'declared-loop-seam');
    const declaredArgs = ['check', '--rig', closedPhys, '--out', declaredOut];
    const met = runCli([...declaredArgs, '--loop-seam-bar', '255,0', '--loop-seam-cap', '2']);
    const metFile = join(declaredOut, 'check.json');
    const metFigures = readJsonFile(metFile);
    const metSeam = metFigures?.loop_seam;
    const metFaults = shippedLoopSeamFaults(declaredOut, metFigures, 2);
    const metSkipped = isDriveRecord(metFigures?.skipped) ? metFigures.skipped : {};
    say('CK1590_DECLARED_LOOP_SEAM_PASSES_WITH_CORE_REPORT_BOUND_TO_SHIPPED_PNGS',
      met.status === 0 && metFigures?.PASS === true && checkBarIs(metFigures, 'loop', 'PASS') &&
        checkStatuses(metFigures as unknown as CheckFigures).loop === 'PASS' && !('loop' in metSkipped) &&
        metFigures.loop_max_diff === 0 && JSON.stringify(metFigures.loop_physics) === JSON.stringify(cpf?.loop_physics) &&
        metFaults.length === 0 && isDriveRecord(metSeam) && typeof metSeam.differingPixels === 'number' && metSeam.differingPixels > 0,
      `exit ${met.status}; outcome ${JSON.stringify(checkBarOutcomes(metFigures).loop ?? null)}; endpoint faults ${metFaults.join(', ') || 'none'}; ` +
        `keyed max ${String(metFigures?.loop_max_diff)}; Core series ${JSON.stringify(isDriveRecord(metSeam) ? metSeam.series : null)}`,
      'issue #1590: a channel delta of 255 admits the first physics-on take despite differing pixels. The Core report binds both shipped PNGs and the keyed readings remain available.');

    const strictFlags = ['--loop-seam-bar', '0,0', '--loop-seam-cap', '0'];
    const directOut = join(dir, 'core-loop-seam-unmet');
    const directSeam = spawnSync(suiteRigc(), ['render', '--candidate', join(dir, 'phys-out', 'build'), '--animation', 'idle',
      '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--geometry', '--out', directOut, ...strictFlags], { encoding: 'utf8' });
    const coreLine = (directSeam.stderr ?? '').split('\n').find(line => line.startsWith('rigc: LOOP_SEAM_BAR_UNMET:'))?.slice('rigc: '.length);
    const coreSeriesText = coreLine?.match(/, cap 0, series (\[.*\])$/)?.[1];
    const coreSeries: unknown = coreSeriesText === undefined ? null : JSON.parse(coreSeriesText);
    const warmupRows: unknown[] = Array.isArray(coreSeries) ? coreSeries : [];
    const [cold] = warmupRows;
    const hadReport = existsSync(metFile);
    let unmetStderr = '';
    const unmet = runCli([...declaredArgs, ...strictFlags], child => { unmetStderr = child.stderr; });
    const unmetLine = unmetStderr.split('\n').map(line => line.trimStart()).find(line => line.startsWith('loop: FAIL — '));
    const takeWritten = existsSync(join(declaredOut, 'idle_frames', 'frames.json')) ||
      existsSync(join(declaredOut, 'idle_frames', 'idle', 'f0000.png'));
    say('CK1590_UNMET_LOOP_SEAM_FORWARDS_COMPLETE_CORE_SERIES_AND_REMOVES_STALE_CHECK_JSON',
      directSeam.status === 2 && !existsSync(directOut) && coreLine !== undefined && warmupRows.length === 1 &&
        isDriveRecord(cold) && cold.warmup === 0 && typeof cold.pixelsAbove === 'number' && cold.pixelsAbove > 0 &&
        unmet.status === 1 && unmetLine === `loop: FAIL — ${coreLine}` && hadReport && !existsSync(metFile) && !takeWritten,
      `Core exit ${directSeam.status}; ${coreLine ?? 'no Core refusal line'}; check exit ${unmet.status}; ${unmetLine?.trim() ?? 'no stderr loop failure'}; ` +
        `stale report before=${hadReport}, after=${existsSync(metFile)}; take written=${takeWritten}`,
      'issue #1590: exact closure at cap zero refuses before a take. Reusing a successful output directory removes its check.json and forwards the full Core refusal line to stderr.');

    const badLoopFlags = [
      { flags: ['--loop-seam-bar', '0,0'], required: ['--loop-seam-bar', '--loop-seam-cap'] },
      { flags: ['--loop-seam-cap', '0'], required: ['--loop-seam-bar', '--loop-seam-cap'] },
      { flags: ['--loop-seam-bar', '256,0', '--loop-seam-cap', '0'], required: ['--loop-seam-bar', '256,0'] },
      { flags: ['--loop-seam-bar', '0,-1', '--loop-seam-cap', '0'], required: ['--loop-seam-bar', '0,-1'] },
      { flags: ['--loop-seam-bar', '0,0', '--loop-seam-cap', '1.5'], required: ['--loop-seam-cap', '1.5'] },
    ].map(({ flags, required }, i) => {
      const out = join(dir, `bad-loop-flags-${i}`);
      const r = runCli(['check', '--rig', closedPhys, '--out', out, ...flags]);
      const line = failLine(r.out, 'USAGE');
      return { flags, status: r.status, line, ok: r.status === 2 && line !== null && required.every(text => line.includes(text)) && !existsSync(out) };
    });
    say('CK1590_MALFORMED_OR_UNPAIRED_LOOP_SEAM_FLAGS_REFUSE_BEFORE_OUTPUT',
      badLoopFlags.every(row => row.ok), JSON.stringify(badLoopFlags),
      'issue #1590: both flags are required. Channel deltas above 255, negative pixel counts and fractional caps cannot reach the gated build.');

    // Issue #1714: pin CORE_A09_FRAME (1/60) and float32Step against Core's live A09 validator at both ends of a 4 s clip,
    // and verify non-float32-exact (10/3 s), hold-inside-A09, 4 s, out-of-window period, and frames.json count/time controls.
    {
      const liveRunner1714 = rigcRunnerAt(suiteRigc(), spawnRigc);
      const pinRig = join(dir, 'a09-pin-rig');
      writeCheckRig(pinRig, { duration: 4 });
      const pinOut = join(dir, 'a09-pin-build');
      const pinBuild = liveRunner1714([
        'build', '--rig', join(pinRig, 'rig.json'), '--motion', join(pinRig, 'motion.json'),
        '--images', join(pinRig, 'images'), '--profile', GATE_PROFILE, '--out', pinOut,
      ]);
      const pinCuts = join(dir, 'a09-pin-cuts.json');
      writeFileSync(pinCuts, `${JSON.stringify({
        probe: { rig: join(pinRig, 'rig.json'), motion: join(pinRig, 'motion.json'), out: pinOut },
      }, null, 2)}\n`);
      const pinBaseSkel = readJsonFile(join(pinOut, 'skeleton.json'));
      const pinBaseModel = readJsonFile(join(pinOut, 'skeleton.model.json'));
      const lowEdgeStep = float32Step(4 - CORE_A09_FRAME);
      const highEdgeStep = float32Step(4);
      const pinCases = [
        { label: 'low-in', keyTime: coreF32(Math.fround(4 - CORE_A09_FRAME + lowEdgeStep)), wantPass: true },
        { label: 'low-out', keyTime: coreF32(Math.fround(4 - CORE_A09_FRAME - lowEdgeStep)), wantPass: false },
        { label: 'high-in', keyTime: coreF32(4 + highEdgeStep), wantPass: true },
        { label: 'high-out', keyTime: coreF32(4 + 2 * highEdgeStep), wantPass: false },
      ].map(({ label, keyTime, wantPass }) => {
        const skel = structuredClone(pinBaseSkel) as { animations: { idle: { bones: { root: { translatex: Array<{ time?: number }> } } } } };
        skel.animations.idle.bones.root.translatex[2].time = keyTime;
        const skelText = `${JSON.stringify(skel)}\n`;
        writeFileSync(join(pinOut, 'skeleton.json'), skelText);
        if (isDriveRecord(pinBaseModel)) {
          const model = structuredClone(pinBaseModel) as {
            animations: Array<{ bones: Array<{ timelines: Array<{ keys: Array<{ time: number }> }> }> }>;
            spine?: { sha256?: string };
          };
          model.animations[0].bones[0].timelines[0].keys[2].time = keyTime;
          if (model.spine !== undefined) model.spine.sha256 = createHash('sha256').update(skelText).digest('hex');
          writeFileSync(join(pinOut, 'skeleton.model.json'), `${JSON.stringify(model)}\n`);
        }
        const v = liveRunner1714(['validate', '--cut', 'probe', '--cuts', pinCuts, '--profile', GATE_PROFILE]);
        const a09Pass = v.status === 0 && v.out.includes('PASS  A09_ANIMATION_DURATION_MATCHES_SPEC');
        const a09Fail = v.status !== 0 && v.out.includes('FAIL  A09_ANIMATION_DURATION_MATCHES_SPEC');
        return { label, keyTime, stored: Math.fround(keyTime), status: v.status, ok: wantPass ? a09Pass : a09Fail };
      });
      const pinAllOk = pinBuild.status === 0 && pinCases.every(c => c.ok);
      say(
        'CK1714_CORE_A09_WINDOW_PIN_HOLDS_FRAME_AND_FLOAT32_STEP',
        pinAllOk,
        pinAllOk
          ? pinCases.map(c => `${c.label}@${c.stored}:exit=${c.status}`).join(', ')
          : `Core's A09 window moved; update CORE_A09_FRAME / float32Step (${JSON.stringify(pinCases)})`,
        "issue #1714: Core's A09 window moved; update CORE_A09_FRAME / float32Step when adjacent float32 keys at 4 - 1/60 and 4 + float32Step(4) no longer bracket A09_ANIMATION_DURATION_MATCHES_SPEC",
      );

      const seamReq1714 = { channelDelta: 255, pixelsAbove: 0, cap: 2 } as const;
      const nonExactDur = 10 / 3;
      const nonExactRig = join(dir, 'loop-seam-10-3');
      writeCheckRig(nonExactRig, { duration: nonExactDur });
      withPhysics(nonExactRig);
      const nonExactOut = join(dir, 'loop-seam-10-3-out');
      const nonExactCli = runCli(['check', '--rig', nonExactRig, '--out', nonExactOut, '--loop-seam-bar', '255,0', '--loop-seam-cap', '2', '--no-extremes']);
      const nonExactFig = readJsonFile(join(nonExactOut, 'check.json'));
      const nonExactSeam = nonExactFig?.loop_seam;
      const nonExactFaults = shippedLoopSeamFaults(nonExactOut, nonExactFig, 2);

      const fourSecRig = join(dir, 'loop-seam-4s');
      writeCheckRig(fourSecRig, { duration: 4 });
      withPhysics(fourSecRig);
      const fourSecOut = join(dir, 'loop-seam-4s-out');
      const fourSecReport = checkStage({ rig: fourSecRig, out: fourSecOut, noExtremes: true, loopSeam: seamReq1714 }, liveRunner1714, suiteRigc(), () => {});
      const fourSecFig = readJsonFile(join(fourSecOut, 'check.json'));
      const fourSecFaults = shippedLoopSeamFaults(fourSecOut, fourSecFig, 2);

      const withMutatedIdleRender = (mutate: (idleDir: string) => void): RigcRunner => (args) => {
        const res = liveRunner1714(args);
        if (res.status === 0 && args[0] === 'render' && args.includes('--loop-seam-bar')) {
          const outIdx = args.indexOf('--out');
          if (outIdx >= 0 && args[outIdx + 1] !== undefined) mutate(args[outIdx + 1]);
        }
        return res;
      };
      const rewriteLoopPeriod = (newPeriod: number) => (idleDir: string): void => {
        const seamPath = join(idleDir, 'idle', 'loop-seam.json');
        const doc = JSON.parse(readFileSync(seamPath, 'utf8')) as { period: number; wrap: { time: number } };
        doc.period = newPeriod;
        doc.wrap.time = newPeriod;
        writeFileSync(seamPath, `${JSON.stringify(doc, null, 2)}\n`);
      };

      const nonExactLowBound = nonExactDur - CORE_A09_FRAME;
      const nonExactHighBound = nonExactDur + float32Step(nonExactDur);
      const expectedWindowClause = `keep period within [${nonExactLowBound}, ${nonExactHighBound}]s of declared ${nonExactDur}s`;
      let periodLowIn = Math.fround(nonExactLowBound);
      if (nonExactDur - periodLowIn > CORE_A09_FRAME) periodLowIn = Math.fround(periodLowIn + float32Step(periodLowIn));
      const periodLowOut = Math.fround(periodLowIn - float32Step(periodLowIn));
      let periodHighIn = Math.fround(nonExactHighBound);
      if (periodHighIn - nonExactDur > float32Step(nonExactDur)) periodHighIn = Math.fround(periodHighIn - float32Step(nonExactDur));
      const periodHighOut = Math.fround(periodHighIn + float32Step(periodHighIn));

      const lowInOut = join(dir, 'loop-seam-10-3-low-in');
      const lowInReport = checkStage({ rig: nonExactRig, out: lowInOut, noExtremes: true, loopSeam: seamReq1714 }, withMutatedIdleRender(rewriteLoopPeriod(periodLowIn)), suiteRigc(), () => {});
      const highInOut = join(dir, 'loop-seam-10-3-high-in');
      const highInReport = checkStage({ rig: nonExactRig, out: highInOut, noExtremes: true, loopSeam: seamReq1714 }, withMutatedIdleRender(rewriteLoopPeriod(periodHighIn)), suiteRigc(), () => {});

      const lowOutDir = join(dir, 'loop-seam-10-3-low-out');
      const lowOutRefusal = refusals(() => checkStage({ rig: nonExactRig, out: lowOutDir, noExtremes: true, loopSeam: seamReq1714 }, withMutatedIdleRender(rewriteLoopPeriod(periodLowOut)), suiteRigc(), () => {}));
      const highOutDir = join(dir, 'loop-seam-10-3-high-out');
      const highOutRefusal = refusals(() => checkStage({ rig: nonExactRig, out: highOutDir, noExtremes: true, loopSeam: seamReq1714 }, withMutatedIdleRender(rewriteLoopPeriod(periodHighOut)), suiteRigc(), () => {}));

      say(
        'CK1714_NON_FLOAT32_EXACT_AND_FOUR_SECOND_IDLES_PASS_AND_PERIOD_ONE_STEP_OUTSIDE_WINDOW_REFUSES',
        nonExactCli.status === 0 && nonExactFig?.PASS === true && checkBarIs(nonExactFig, 'loop', 'PASS') && nonExactFaults.length === 0 &&
          isDriveRecord(nonExactSeam) && nonExactSeam.period === Math.fround(nonExactDur) && nonExactSeam.period !== nonExactDur && nonExactSeam.period !== 40 * (1 / IDLE_FPS) &&
          fourSecReport.figures.PASS === true && fourSecFig?.PASS === true && checkBarIs(fourSecFig, 'loop', 'PASS') && fourSecFaults.length === 0 &&
          lowInReport.figures.PASS === true && highInReport.figures.PASS === true &&
          lowOutRefusal !== null && lowOutRefusal.problems.length === 1 && lowOutRefusal.problems[0].code === 'FRAMES_SIDECAR' &&
          lowOutRefusal.problems[0].detail.includes(expectedWindowClause) && !existsSync(join(lowOutDir, 'check.json')) &&
          highOutRefusal !== null && highOutRefusal.problems.length === 1 && highOutRefusal.problems[0].code === 'FRAMES_SIDECAR' &&
          highOutRefusal.problems[0].detail.includes(expectedWindowClause) && !existsSync(join(highOutDir, 'check.json')),
        `10/3s exit=${nonExactCli.status} period=${String(isDriveRecord(nonExactSeam) ? nonExactSeam.period : null)} faults=${nonExactFaults.length}; ` +
          `4s PASS=${String(fourSecFig?.PASS)} faults=${fourSecFaults.length}; edges in=[${periodLowIn}, ${periodHighIn}] PASS; ` +
          `1-step out=[${periodLowOut} -> ${lowOutRefusal?.problems[0]?.code ?? 'PASSED'}, ${periodHighOut} -> ${highOutRefusal?.problems[0]?.code ?? 'PASSED'}]`,
        'issue #1714: 10/3 s (non-float32-exact) and 4 s idles pass with loop-seam budgets and intact endpoint bindings, while periods 1 float32 step outside [declared - 1/60, declared + spacing] are refused with FRAMES_SIDECAR',
      );

      const holdRig = join(dir, 'loop-seam-hold');
      writeCheckRig(holdRig, { duration: nonExactDur });
      withPhysics(holdRig);
      const holdMotionPath = join(holdRig, 'motion.json');
      const holdMotion = JSON.parse(readFileSync(holdMotionPath, 'utf8')) as { animations: { idle: { tracks: Array<{ keys: Array<{ t: number }> }> } } };
      const holdLastKey = nonExactDur - 0.01;
      holdMotion.animations.idle.tracks[0].keys[2].t = holdLastKey;
      writeFileSync(holdMotionPath, `${JSON.stringify(holdMotion, null, 2)}\n`);
      const holdOut = join(dir, 'loop-seam-hold-out');
      const holdReport = checkStage({ rig: holdRig, out: holdOut, noExtremes: true, loopSeam: seamReq1714 }, liveRunner1714, suiteRigc(), () => {});
      const holdFig = readJsonFile(join(holdOut, 'check.json'));
      const holdSeam = holdFig?.loop_seam;
      const holdFaults = shippedLoopSeamFaults(holdOut, holdFig, 2);
      const holdPlantedDir = join(dir, 'loop-seam-hold-planted-out');
      const holdPlantedRefusal = refusals(() => checkStage(
        { rig: holdRig, out: holdPlantedDir, noExtremes: true, loopSeam: seamReq1714 },
        withMutatedIdleRender(rewriteLoopPeriod(periodLowOut)), suiteRigc(), () => {},
      ));
      say(
        'CK1714_HOLD_IDLE_INSIDE_A09_PASSES_AND_PERIOD_PAST_UNDERSHOOT_REFUSES',
        holdReport.figures.PASS === true && holdFig?.PASS === true && checkBarIs(holdFig, 'loop', 'PASS') && holdFaults.length === 0 &&
          isDriveRecord(holdSeam) && holdSeam.period === Math.fround(holdLastKey) && nonExactDur - holdSeam.period > 0.009 &&
          holdPlantedRefusal !== null && holdPlantedRefusal.problems.length === 1 && holdPlantedRefusal.problems[0].code === 'FRAMES_SIDECAR' &&
          holdPlantedRefusal.problems[0].detail.includes(expectedWindowClause) && !existsSync(join(holdPlantedDir, 'check.json')),
        `hold lastKey=${holdLastKey} packed period=${String(isDriveRecord(holdSeam) ? holdSeam.period : null)} PASS=${String(holdFig?.PASS)} faults=${holdFaults.length}; ` +
          `planted period=${periodLowOut} -> ${holdPlantedRefusal?.problems[0]?.code ?? 'PASSED'}`,
        'issue #1714: a hold idle whose last key sits inside A09 (10 ms before 10/3 s) passes check with its packed float32 period, while a period 1 float32 step past 1/60 undershoot is refused with FRAMES_SIDECAR',
      );

      const expectedFrameClause = `match expected last frame 40 (41 sampled, duration ${40 * (1 / IDLE_FPS)}s)`;
      const frameMutations: ReadonlyArray<{ name: string; mutate: (idleDir: string) => void }> = [
        {
          name: 'sampled-40',
          mutate: (idleDir) => {
            const p = join(idleDir, 'frames.json');
            const f = JSON.parse(readFileSync(p, 'utf8')) as { sets: Array<Record<string, unknown>> };
            f.sets[0].sampled = 40;
            writeFileSync(p, `${JSON.stringify(f, null, 2)}\n`);
          },
        },
        {
          name: 'last-index-41',
          mutate: (idleDir) => {
            fs.renameSync(join(idleDir, 'idle', 'f0040.png'), join(idleDir, 'idle', 'f0041.png'));
          },
        },
        {
          name: 'truncated-40-frames',
          mutate: (idleDir) => {
            rmSync(join(idleDir, 'idle', 'f0040.png'));
            const p = join(idleDir, 'frames.json');
            const f = JSON.parse(readFileSync(p, 'utf8')) as { sets: Array<Record<string, unknown>> };
            f.sets[0].sampled = 40;
            f.sets[0].written = 40;
            f.sets[0].duration = 39 * (1 / IDLE_FPS);
            writeFileSync(p, `${JSON.stringify(f, null, 2)}\n`);
          },
        },
        {
          name: 'duration-declared-double',
          mutate: (idleDir) => {
            const p = join(idleDir, 'frames.json');
            const f = JSON.parse(readFileSync(p, 'utf8')) as { sets: Array<Record<string, unknown>> };
            f.sets[0].duration = nonExactDur;
            writeFileSync(p, `${JSON.stringify(f, null, 2)}\n`);
          },
        },
        {
          name: 'duration-packed-period',
          mutate: (idleDir) => {
            const p = join(idleDir, 'frames.json');
            const f = JSON.parse(readFileSync(p, 'utf8')) as { sets: Array<Record<string, unknown>> };
            f.sets[0].duration = Math.fround(nonExactDur);
            writeFileSync(p, `${JSON.stringify(f, null, 2)}\n`);
          },
        },
      ];
      const frameRefusals = frameMutations.map(({ name, mutate }) => {
        const mutOut = join(dir, `loop-seam-10-3-frames-${name}`);
        const ref = refusals(() => checkStage({ rig: nonExactRig, out: mutOut, noExtremes: true, loopSeam: seamReq1714 }, withMutatedIdleRender(mutate), suiteRigc(), () => {}));
        const okMut = ref !== null && ref.problems.length === 1 && ref.problems[0].code === 'FRAMES_SIDECAR' &&
          ref.problems[0].detail.includes(expectedFrameClause) && !existsSync(join(mutOut, 'check.json'));
        return { name, code: ref?.problems[0]?.code ?? null, ok: okMut };
      });
      say(
        'CK1714_LOOP_SEAM_FRAME_COUNT_OR_LAST_SAMPLE_TIME_DISAGREEMENT_REFUSES',
        nonExactCli.status === 0 && nonExactFaults.length === 0 && frameRefusals.every(r => r.ok),
        frameRefusals.map(r => `${r.name}:${r.code ?? 'PASSED'}(ok=${r.ok})`).join(', '),
        'issue #1714: frames.json links to loop-seam.json through sampled === round(period * 12) + 1, lastIndex === round(period * 12), and exact duration === lastIndex * (1 / 12); mismatches on either count or last sample time refuse with FRAMES_SIDECAR',
      );
    }

    const zeroPhysCheckBytes = existsSync(join(out, 'check.json')) ? readFileSync(join(out, 'check.json'), 'utf8') : '';
    const pre1590ZeroPhysJson = fig === null ? '' : `${JSON.stringify({
      ...fig,
      bar_outcomes: { ...checkBarOutcomes(fig), loop: { status: fig.loop_max_diff === 0 ? 'PASS' : 'FAIL' } },
    }, null, 1)}\n`;
    const zeroPhysLoopLine = ok.out.split('\n').find((l) => l.startsWith('  loop: ')) ?? '';
    const plantedFalseGreen = cpf === null ? [] : checkOutcomeFaults({
      ...cpf,
      bar_outcomes: { ...checkBarOutcomes(cpf), loop: { status: 'PASS' } },
    });
    const legacyVerdictCaught = cpf !== null && checkStatuses(cpf as unknown as CheckFigures).loop === 'SKIP' && !checkBarIs({
      ...cpf,
      bar_outcomes: { ...checkBarOutcomes(cpf), loop: { status: 'PASS' } },
    }, 'loop', 'physics-omitted');
    say(
      'CK1590_ZERO_PHYSICS_CHECK_JSON_IS_BYTE_IDENTICAL_AND_A_PLANTED_LOOP_PASS_WITH_OMITTED_PHYSICS_IS_CAUGHT',
      fig !== null &&
        fig.PASS === true &&
        checkBarIs(fig, 'loop', 'PASS') &&
        checkStatuses(fig as unknown as CheckFigures).loop === 'PASS' &&
        !('loop_physics' in fig) &&
        !('skipped' in fig) &&
        zeroPhysCheckBytes.length > 0 &&
        zeroPhysCheckBytes === pre1590ZeroPhysJson &&
        zeroPhysLoopLine.startsWith('  loop: idle ') &&
        !zeroPhysLoopLine.includes('SKIP') &&
        !zeroPhysLoopLine.includes('not measured') &&
        plantedFalseGreen.length === 0 &&
        legacyVerdictCaught,
      `0-physics loop outcome ${JSON.stringify(checkBarOutcomes(fig).loop ?? null)}, byte-identical=${zeroPhysCheckBytes === pre1590ZeroPhysJson}, line="${zeroPhysLoopLine.trim()}"; planted physics-omitted PASS caught=${legacyVerdictCaught}`,
      'issue #1590 positive and planted controls: a rig with 0 physics constraints keeps loop PASS and byte-identical check.json and console line, while claiming loop PASS on a rig with omitted physics contradicts checkStatuses and checkBarIs',
    );

    const windRig = join(dir, 'named-wind');
    writeCheckRig(windRig);
    withPhysics(windRig);
    const windMotionPath = join(windRig, 'motion.json');
    const windMotion = JSON.parse(readFileSync(windMotionPath, 'utf8')) as { animations: { idle: unknown } };
    const windTrack = { physics: 'bob_phys', property: 'wind', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [1] }, { t: 1, v: [0] }] };
    const wind = { duration: 1, tracks: [windTrack] };
    const mixed = { duration: 1, tracks: [windTrack, { bone: 'root', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 1, v: [1] }] }] };
    writeFileSync(windMotionPath, `${JSON.stringify({ ...windMotion, animations: { ...windMotion.animations, wind, mixed } }, null, 2)}\n`);
    const windOut = join(dir, 'named-wind-out');
    const windCheck = runCli(['check', '--rig', windRig, '--out', windOut, '--no-extremes']);
    const windFigures = readJsonFile(join(windOut, 'check.json'));
    const windFolds = windFigures?.[FOLD_LINE] as Record<string, unknown> | undefined;
    const windSkip = '    folds physics off: SKIP — "wind" has no timeline after removing physics tracks';
    const windRefusal = failLine(windCheck.out, 'CHECK_RIGC_GREEN');
    say(
      'CK1395_PHYSICS_ONLY_WIND_BESIDE_IDLE_PASSES_THE_KEYED_LOOP_AND_NAMES_THE_FOLD_SKIP',
      windCheck.status === 0 && checkBarIs(windFigures, 'loop', 'physics-omitted') && windFigures?.loop_max_diff === 0 &&
        windFolds?.status === 'PASS' && JSON.stringify(windFolds.animations) === '["idle","wind","mixed"]' &&
        JSON.stringify(windFolds.physics_off_skipped) === '["wind"]' &&
        windCheck.out.split('\n').includes(`${physLine}; physics-only animation(s) omitted from the keyed build: "wind"`) &&
        windCheck.out.split('\n').includes(windSkip),
      `exit ${windCheck.status}; loop ${String(windFigures?.loop_max_diff)}, folds ${String(windFolds?.status)}, physics off skips ${JSON.stringify(windFolds?.physics_off_skipped)}${windRefusal === null ? '' : `; ${windRefusal.trim()}`}`,
      'issue #1461: the primary build reads both wind and mixed for folds. The keyed idle still closes, and only wind has no keyed fold reading. The pre-fix keyed build refuses wind because stripping its last track leaves a positive duration with no keys.',
    );

    writeFileSync(windMotionPath, `${JSON.stringify({ ...windMotion, animations: { wind } }, null, 2)}\n`);
    const onlyWindOut = join(dir, 'only-wind-out');
    const onlyWindCheck = runCli(['check', '--rig', windRig, '--out', onlyWindOut, '--no-extremes']);
    const onlyWindFigures = readJsonFile(join(onlyWindOut, 'check.json'));
    const onlyWindFolds = onlyWindFigures?.[FOLD_LINE] as Record<string, unknown> | undefined;
    const onlyWindRefusal = failLine(onlyWindCheck.out, 'CHECK_RIGC_GREEN');
    say(
      'CK1396_PHYSICS_ONLY_WIND_WITH_NO_IDLE_STILL_GETS_A_PHYSICS_ON_FOLD_VERDICT',
      onlyWindCheck.status === 0 && checkBarIs(onlyWindFigures, 'loop', 'no-idle') &&
        onlyWindFolds?.status === 'PASS' && JSON.stringify(onlyWindFolds.animations) === '["wind"]' &&
        JSON.stringify(onlyWindFolds.physics_off_skipped) === '["wind"]' &&
        onlyWindCheck.out.split('\n').includes(windSkip) && !onlyWindCheck.out.includes('  loop physics:'),
      `exit ${onlyWindCheck.status}; folds ${String(onlyWindFolds?.status)}, physics off skips ${JSON.stringify(onlyWindFolds?.physics_off_skipped)}${onlyWindRefusal === null ? '' : `; ${onlyWindRefusal.trim()}`}`,
      'issue #1461: with no keyed animation to render, the physics-on fold reading still has a verdict and the physics-off skip is reported outside the loop note.',
    );

    const plain = withoutPhysics(JSON.parse(readFileSync(join(rig, 'rig.json'), 'utf8')) as Record<string, unknown>, JSON.parse(readFileSync(join(rig, 'motion.json'), 'utf8')) as Record<string, unknown>);
    const ownEnds = idleEnds(out);
    const boneTrack = { bone: 'a', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [8] }] };
    const physicsTrack = { physics: 'p2', property: 'mix', keys: [{ t: 0, v: [1] }, { t: 1, v: [0] }] };
    const empty = { duration: 0, tracks: [] };
    const events = [{ t: 1, name: 'beat' }];
    const drawOrder = [{ t: 1, offsets: [] }];
    const plantedPhys = withoutPhysics(
      {
        constraints: [{ type: 'ik', name: 'aim', bones: ['a'], target: 't' }, { type: 'physics', name: 'p1', bone: 'a' }],
        skins: { default: { attachments: {}, physics: ['p1'] }, plain: { s: {} } },
      },
      { physics: { p2: { bone: 'b' } }, animations: {
        idle: { duration: 1, tracks: [boneTrack, physicsTrack] },
        mixed: { duration: 1, tracks: [physicsTrack, boneTrack] },
        empty,
        event: { duration: 1, tracks: [physicsTrack], events },
        reorder: { duration: 1, tracks: [physicsTrack], drawOrder },
      } },
    );
    say(
      'CK513_A_RIG_WITHOUT_PHYSICS_IS_MEASURED_OFF_ITS_OWN_IDLE_RENDER_AND_EVERY_PHYSICS_DECLARATION_IS_LEFT_OUT_OF_A_RIG_WITH_ONE',
      plain === null &&
        fig !== null &&
        !('loop_physics' in fig) &&
        ownEnds !== null &&
        fig.loop_max_diff === ownEnds &&
        !ok.out.includes('loop physics') &&
        plantedPhys !== null &&
        JSON.stringify(plantedPhys.physics) === '[{"name":"p1","bone":"a","in":"rig.json"},{"name":"p2","bone":"b","in":"motion.json"}]' &&
        JSON.stringify(plantedPhys.rig) === '{"constraints":[{"type":"ik","name":"aim","bones":["a"],"target":"t"}],"skins":{"default":{"attachments":{}},"plain":{"s":{}}}}' &&
        JSON.stringify(plantedPhys.motion) === JSON.stringify({ animations: {
          idle: { duration: 1, tracks: [boneTrack] },
          mixed: { duration: 1, tracks: [boneTrack] },
          empty,
          event: { duration: 1, tracks: [], events },
          reorder: { duration: 1, tracks: [], drawOrder },
        } }),
      `CK01's rig: withoutPhysics ${plain === null ? 'null' : 'NOT NULL'}; check.json loop_physics ${fig !== null && 'loop_physics' in fig ? 'WRITTEN' : 'absent'}; loop_max_diff ${String(fig?.loop_max_diff)} against its own idle_frames/ ends ${ownEnds ?? 'not read'}; planted (a physics constraint in rig.json listed by a skin, one in motion.json keyed by a track, beside an ik): left out ${JSON.stringify(plantedPhys?.physics ?? null)}; rig ${JSON.stringify(plantedPhys?.rig ?? null)}; motion ${JSON.stringify(plantedPhys?.motion ?? null)}`,
      'a rig with no physics constraint is measured from its own idle render. A rig with one has the physics declarations, activation lists and tracks stripped. The IK, mixed bone tracks, untouched empty animation and animations with event or draw order timelines stay.',
    );

    // Issue #1320: PHYSICS_CONTRIBUTES — what physics adds to a part, read against the same compiled build posed with
    // the poser's physics off. CK512's rig: the idle slides the root and `bob` (the front part's bone) lags it under
    // `bob_phys`. The back part rides `root` and no physics reaches it. The same rig with `inertia: 0` (bob takes up
    // none of its carrier's motion) is the exact zero; with `wind: 1` beside it, the world pushes bob.
    const physRun = (label: string, extra: Record<string, unknown>) => {
      const d = join(dir, `phc-${label}`);
      writeCheckRig(d);
      const r = JSON.parse(readFileSync(join(d, 'rig.json'), 'utf8')) as { bones: unknown[]; slots: Array<{ bone: string }>; constraints?: unknown[] };
      r.bones.push({ name: 'bob', parent: 'root', x: 0, y: 0 });
      r.slots[1].bone = 'bob';
      r.constraints = [{ ...BOB_PHYSICS, ...extra }];
      writeFileSync(join(d, 'rig.json'), `${JSON.stringify(r, null, 2)}\n`);
      const res = runCli(['check', '--rig', d, '--out', join(dir, `phc-${label}-out`)]);
      const f = readJsonFile(join(dir, `phc-${label}-out`, 'check.json'));
      const line = f?.[PHYSICS_CONTRIBUTES_LINE] as PhysicsContributionLine | undefined;
      return { ...res, fig: f, line, rows: line?.status === 'SKIP' || line === undefined ? [] : line.rows };
    };
    const head = (out: string): string | null => out.split('\n').map((l) => l.trim()).find((l) => l.startsWith(`${PHYSICS_CONTRIBUTES_LINE}: `)) ?? null;
    const warns = (out: string): string[] => out.split('\n').map((l) => l.trim()).filter((l) => l.startsWith(`WARN ${PHYSICS_CONTRIBUTES_LINE}: `));
    const measuredRow = (r: PhysicsContributionRow | undefined): Extract<PhysicsContributionRow, { moves: boolean }> | null => r !== undefined && 'moves' in r ? r : null;
    const active = physRun('active', {});
    const activeRow = measuredRow(active.rows[0]);
    say(
      'PHC01_A_PART_ON_A_PHYSICS_BONE_READS_ABOVE_0_AND_A_PART_NO_PHYSICS_REACHES_IS_NO_ROW',
      active.status === 0 && active.line?.status === 'CLEAR' && active.rows.length === 1 && activeRow !== null &&
        activeRow.part === CHECK_PARTS[1].name && JSON.stringify(activeRow.constraints) === '["bob_phys"]' && activeRow.moves &&
        activeRow.max_rig_px > 0 && activeRow.max_rig_px >= activeRow.p95_rig_px && activeRow.p95_rig_px >= activeRow.mean_rig_px &&
        active.line.off === PHYSICS_OFF_TEXT && warns(active.out).length === 0 && head(active.out)?.startsWith(`${PHYSICS_CONTRIBUTES_LINE}: CLEAR — 1 part(s) under physics`) === true,
      `exit ${active.status}; ${head(active.out) ?? 'no line'}; rows ${JSON.stringify(active.rows)}`,
      'the part on the lagging bone moves by physics over the same build posed with physics off; the back part rides root, which no constraint reaches, and is no row (the public examples\' figures are held exactly by CH04 against expected/check.json)',
    );
    const still = physRun('inertia0', { inertia: 0 });
    const stillRow = measuredRow(still.rows[0]);
    const stillWarn = stillRow === null ? '' : `WARN ${PHYSICS_CONTRIBUTES_LINE}: part "${CHECK_PARTS[1].name}" is under physics constraint(s) "bob_phys" and reads 0 over ${stillRow.frames_read} frame(s): none of its ${stillRow.vertices} art vertices is moved by physics on the idle; ${PHYSICS_LEVERS_TEXT}`;
    say(
      'PHC02_INERTIA_0_READS_EXACTLY_0_AND_WARNS_BY_NAME',
      still.line?.status === 'WARN' && still.line.warnings === 1 && stillRow !== null && !stillRow.moves &&
        stillRow.max_rig_px === 0 && stillRow.p95_rig_px === 0 && stillRow.mean_rig_px === 0 && stillRow.max_of_diagonal === 0 &&
        JSON.stringify(warns(still.out)) === JSON.stringify([stillWarn]),
      `exit ${still.status}; ${head(still.out) ?? 'no line'}; ${JSON.stringify(warns(still.out))}; row ${JSON.stringify(stillRow)}`,
      'a constraint that takes up none of its carrier\'s motion, with no wind and no gravity, adds nothing: the residual is exactly 0 and the warning names the rule, the part, its constraint, the value and the fields that would move it, with no value prescribed',
    );
    const verdict = (f: Record<string, unknown> | null): string => JSON.stringify({ PASS: f?.PASS, bar_outcomes: f?.bar_outcomes });
    say(
      'PHC03_THE_WARNING_MOVES_NO_VERDICT',
      still.status === active.status && verdict(still.fig) === verdict(active.fig) && still.out.includes('check: PASS') &&
        still.out.split('\n').some((l) => l.startsWith('check: PASS') && l.endsWith(`1 warning(s) (CLOTH_SETTLES, ${PHYSICS_CONTRIBUTES_LINE}, not a bar)`)) &&
        !active.out.split('\n').some((l) => l.startsWith('check: ') && l.includes(PHYSICS_CONTRIBUTES_LINE)),
      `exit ${active.status} / ${still.status}; ${active.out.split('\n').find((l) => l.startsWith('check: ')) ?? 'no summary'} / ${still.out.split('\n').find((l) => l.startsWith('check: ')) ?? 'no summary'}`,
      'with and without the warning the exit status, PASS, and the bar outcomes are the same; the summary names the line only when it printed a warning',
    );
    const noPhysicsHead = head(ok.out);
    say(
      'PHC04_A_RIG_WITH_NO_PHYSICS_IS_A_NAMED_SKIP_AND_NO_KEY',
      fig !== null && !(PHYSICS_CONTRIBUTES_LINE in fig) &&
        noPhysicsHead === `${PHYSICS_CONTRIBUTES_LINE}: SKIP — the rig declares no physics constraint (rig.json's constraints, motion.json's physics), so no part is under physics`,
      `${noPhysicsHead ?? 'no line'}; check.json ${fig !== null && PHYSICS_CONTRIBUTES_LINE in fig ? 'HAS the key' : 'has no key'}`,
      'nothing is measured on a rig no physics constraint is declared in, and that is said by name, never a pass',
    );
    const pushed = physRun('wind', { inertia: 0, wind: 1 });
    const pushedRow = measuredRow(pushed.rows[0]);
    say(
      'PHC05_WIND_OR_GRAVITY_ON_A_CONSTRAINT_IS_STATED_ON_THE_ROW_AND_THE_LINE',
      pushed.line !== undefined && pushed.line.status !== 'SKIP' && pushedRow !== null && JSON.stringify(pushedRow.external_force) === '["bob_phys"]' &&
        JSON.stringify(activeRow?.external_force) === '[]' &&
        head(pushed.out)?.includes(', 1 of them under a constraint that declares wind or gravity') === true &&
        head(active.out)?.includes('declares wind or gravity') === false,
      `${head(pushed.out) ?? 'no line'}; row ${JSON.stringify(pushedRow)}`,
      'a constraint that declares wind or gravity is named on its part\'s row and counted on the line, since what physics adds there is the world\'s push as well as the carrier\'s motion',
    );
    // A part is under physics through a transform constraint too: `examples/wind`'s skirt trees hang from `hip` and are
    // turned from `skirt_swing`, the bone its physics constraint names. The inline rig: `swing` under physics, `tree`
    // under root driven from it, `leaf` under `tree`; `aside` under root, driven by nothing.
    const reachRig = {
      bones: [{ name: 'root' }, { name: 'swing', parent: 'root' }, { name: 'tree', parent: 'root' }, { name: 'leaf', parent: 'tree' }, { name: 'aside', parent: 'root' }],
      constraints: [{ type: 'physics', name: 'swing_phys', bone: 'swing' }, { type: 'transform', name: 'turn', source: 'swing', bones: ['tree'] }],
    };
    const reach = physicsReach(reachRig, physicsDecls(reachRig, {}));
    const reachText = JSON.stringify([...reach].map(([b, s]) => [b, [...s]]).sort());
    say(
      'PHC06_A_BONE_A_TRANSFORM_CONSTRAINT_DRIVES_FROM_A_PHYSICS_BONE_IS_UNDER_PHYSICS_WITH_ITS_CHILDREN',
      reachText === '[["leaf",["swing_phys"]],["swing",["swing_phys"]],["tree",["swing_phys"]]]',
      reachText,
      'the transform target and the bone under it are reached through the transform\'s source; a bone no physics bone parents or drives is not',
    );
}
