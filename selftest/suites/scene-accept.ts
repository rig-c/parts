/** Scene accept, versioned-report, gate, and root-seam controls (SC39–SC42, SC46, SC1372, SC1373, SC1610, SC1690, SC1779). */
import { COMPOSE_RUN_FILE,  } from '../../src/runstamp.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { COMPOSE_SEAMS_REQUEST } from '../../src/compose-seams.ts';
import {
  barsNotMet,   MOTION_SEAM_LINE, motionSeamLine,
   } from '../../src/check.ts';
import { failLine as printedFailLine, PartsError, type Problem, problemLine } from '../../src/errors.ts';
import {   rigJsonText,  } from '../../src/rig.ts';
import {
  type ComposedScene, checkBarsFailed, composeFromFiles,   readCharacterBuild,    SCENE_REPORT_FILE,    } from '../../src/scene.ts';
import {
         writeSceneBuild,  } from '../../fixtures/scene.ts';
import type { SceneSuiteDependencies } from '../../selftest.ts';
import { REFUSAL_FILE, readComposeRefusal, composeFail } from './scene-support.ts';

type SceneSay = (name: string, ok: boolean, detail: string, why: string) => void;
type SceneCtx = {
  dir: string;
  scene: (body: Record<string, unknown>, name?: string) => string;
  two: (over?: Record<string, unknown>) => Record<string, unknown>;
  compose: (body: Record<string, unknown>) => { ok: ComposedScene | null; err: PartsError | null };
  has: (err: PartsError | null, code: string, piece?: string) => boolean;
  say: SceneSay;
};

export function runSceneAcceptControls(
  { dir, scene, two, has, say }: Pick<SceneCtx, 'dir' | 'scene' | 'two' | 'has' | 'say'>,
  goodOk: ComposedScene | null,
  { checkBarIs, checkBarOutcomes, codes, lastLines, readJsonFile, refusals, runCli }: Pick<SceneSuiteDependencies, 'checkBarIs' | 'checkBarOutcomes' | 'codes' | 'lastLines' | 'readJsonFile' | 'refusals' | 'runCli'>,
): void {
  const good = { ok: goodOk };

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

    // Call the reader directly so SCENE_ACCEPT_KNOWN cannot mask a gate bypass.
    const gateProbe = (gate: unknown, row: 'PASS' | 'FAIL' | 'absent' | 'legacy', accept: string[], own: string[] = []) => {
      const build = 'gate-probe';
      const buildDir = join(dir, build);
      const bar_outcomes = { loop: { status: 'FAIL' }, ...(row === 'absent' ? {} : { gate: { status: row } }) };
      writeSceneBuild(buildDir, 'plain', redOn({
        loop_max_diff: 7, gate_spine_html_green: gate,
        ...(row === 'legacy' ? {} : { spec: 'rig-parts-check/1', bar_outcomes }),
      }));
      const problems: Problem[] = [];
      const result = readCharacterBuild({ id: 'plain', build, buildDir, offset: [0, 20], scale: 1, accept: own }, problems, accept);
      return result === null ? problems.map(p => p.code).join(',') : result.accepted.join(',');
    };
    const bothBars = ['gate', 'loop'];
    for (const row of ['PASS', 'absent', 'FAIL', 'legacy'] as const) {
      const control = gateProbe(true, row, ['loop']);
      const probes = [false, undefined, 'true', 1].map(value => gateProbe(value, row, ['loop']));
      probes.push(gateProbe(false, row, bothBars), gateProbe(false, row, [], bothBars));
      say(`SC1779_GATE_${row.toUpperCase()}_REQUIRES_TRUE`,
        control === (row === 'FAIL' ? 'SCENE_BUILD_GREEN' : 'loop') && probes.every(code => code === 'SCENE_BUILD_GREEN'),
        JSON.stringify({ control, probes }),
        'Only a green gate permits accepting loop. Neither accept list can waive the gate.');
    }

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
}
