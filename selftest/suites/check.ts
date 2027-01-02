import { runSupportDomainChecks } from '../../tools/check_support_domains.ts';
import { runCoincideChecks, runCoincideSetupChecks } from '../../tools/check_coincide.ts';
import { supportReport } from '../../src/coincide.ts';
import { counter, section } from '../support.ts';
import { runExtremesChecks } from '../../tools/check_extremes.ts';
import fs, { copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import fsPromises from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { REFERENCE_BUILD_ARGS } from '../../src/build.ts';
import { CHECK_PARTS } from '../../fixtures/checkrig.ts';
import {
  DEFAULT_PACK_MODE,
  FOLD_LINE,
  GATE_PROFILE,
  JUDGEMENT_LINES,
  packedBuildArgs,
  parsePackLines,
  rigcRunnerAt,
  runCheck,
  SEAM_PX_BAR,
  SEAM_PX_LEVEL,
  SPINEBOY_YARDSTICK,
} from '../../src/check.ts';
import { type MotionSpec, sineTrack } from '../../src/motion.ts';
import { rigJsonText, type RigSpec } from '../../src/rig.ts';
import {
  ROOT,
  canonicalCheckPath,
  caseGroupsOf,
  checkBarIs,
  checkBarOutcomes,
  checkBuildMatchesModel,
  checkOutcomeFaults,
  failedCheckBars,
  lineStatus,
  onlyFailedCheckBar,
  readJsonFile,
  runCli,
  spawnRigc,
  startCheckReadScope,
  suiteRigc,
  temp,
  writeCheckRig,
  type CheckReadScope,
} from '../../selftest.ts';
import { CHECK_KEYS, listing } from './check-shared.ts';
import { runSourceCases } from './check-source.ts';
import { runRequirementCases, runVisibleSwayCases } from './check-requirements.ts';
import { runContourStepCases, runPlantedFeetCases, runSweepCheckCases, runSweepUnitCases } from './check-sweep.ts';
import { runMotionSeamCases, runMotionSeamWorldCases } from './check-motion-seam.ts';
import { runBallCheckCases, runDiscCheckCases, runLimbCheckCases, runWeightStepChecks991 } from './check-limbs.ts';
import { runRowReviewFixture1089, runRowScopeCases1089, runRowScopeFixture1089 } from './check-rows.ts';
import { runDressRiderCheckCases, runRiderCheckCases } from './check-rider.ts';
import { runBreathAloneCases, runClothCheckCases, runClothSettlesCases, runEnvironmentCheckCases } from './check-environment.ts';
import { runAnimationFoldCases, runFeetLevelCases, runRigcIdentityCases, runStressCases } from './check-animation.ts';
import { runCheckSeatedCases } from './check-seated.ts';
import { runCheckJudgementCases } from './check-judgements.ts';
import { runCheckStretchCases } from './check-stretch.ts';
import { runCheckGateChainCases } from './check-gate-chain.ts';
import { runCheckLoopPhysicsControls } from './check-loop-physics.ts';
import { runCheckSeamPairControls } from './check-seam-pairs.ts';
import { runCheckSeamScopeControls } from './check-seam-scope.ts';
import { runCheckPackingFlagControls } from './check-packing-flags.ts';


/** Exercise the real cached-reader/copy doors and an explicit symlinked temp root (#733) without removing any unverified denial. */
function checkInputBoundary(scope: CheckReadScope): { copied: boolean; symlinkedRoot: boolean; plants: Array<{ name: string; refused: boolean; detail: string }>; unexpected: string[] } {
  const dir = temp('check-input-boundary');
  const linkHolder = mkdtempSync(join(tmpdir(), 'rig-parts-selftest-check-symlink-'));
  try {
    const source = join(dir, 'generated.txt'), value = 'generated check input\n';
    writeFileSync(source, value);
    copyFileSync(source, join(dir, 'copied.txt'));
    cpSync(source, join(dir, 'cp.txt'));
    const copied = ['copied.txt', 'cp.txt'].every((file) => readFileSync(join(dir, file), 'utf8') === value);
    const viaLink = join(linkHolder, 'via-link');
    symlinkSync(dir, viaLink, 'dir');
    const missingViaLink = join(viaLink, 'missing-union-candidate', 'skeleton.json');
    const readsBefore = scope.reads, deniedBefore = scope.denied.length;
    const existingViaLinkOk = readFileSync(join(viaLink, 'generated.txt'), 'utf8') === value;
    let missingViaLinkErr = '';
    try { readFileSync(missingViaLink, 'utf8'); } catch (e) { missingViaLinkErr = String(e); }
    const oldMissingSpelling = existsSync(missingViaLink) ? realpathSync(missingViaLink) : resolve(missingViaLink);
    const newMissingSpelling = canonicalCheckPath(missingViaLink);
    const realRoot = realpathSync(dir);
    const symlinkedRoot =
      existingViaLinkOk &&
      scope.reads === readsBefore + 2 &&
      scope.denied.length === deniedBefore &&
      !missingViaLinkErr.includes('CHECK_TEMP_INPUTS') &&
      missingViaLinkErr.includes('ENOENT') &&
      newMissingSpelling === join(realRoot, 'missing-union-candidate', 'skeleton.json') &&
      !oldMissingSpelling.startsWith(realRoot + sep);
    const tracked = join(ROOT, 'package.json');
    const trackedLink = join(linkHolder, 'tracked-link');
    symlinkSync(ROOT, trackedLink, 'dir');
    const missingTrackedRel = relative(ROOT, join(realpathSync(ROOT), 'missing-union-candidate', 'package.json'));
    const attempts: Array<[string, string, string, (out: string) => unknown]> = [
      ['cached read', 'package.json', 'fs.readFileSync', () => readJsonFile(tracked)],
      ['symlinked tracked missing read', missingTrackedRel, 'fs.readFileSync', () => readFileSync(join(trackedLink, 'missing-union-candidate', 'package.json'), 'utf8')],
      ['copyFileSync', 'package.json', 'fs.copyFileSync source', (out) => copyFileSync(tracked, out)],
      ['cpSync', 'package.json', 'fs.cpSync source', (out) => cpSync(tracked, out)],
      ['module copyFile', 'package.json', 'node:fs/promises.copyFile source', (out) => fsPromises.copyFile(tracked, out)],
      ['module cp', 'package.json', 'node:fs/promises.cp source', (out) => fsPromises.cp(tracked, out)],
      ['fs.promises copyFile', 'package.json', 'fs.promises.copyFile source', (out) => fs.promises.copyFile(tracked, out)],
      ['fs.promises cp', 'package.json', 'fs.promises.cp source', (out) => fs.promises.cp(tracked, out)],
    ];
    const plants = attempts.map(([name, targetRel, operation, attempt], i) => {
      const before = scope.denied.length, out = join(dir, `refused-${i}.json`);
      let detail = '';
      try {
        const pending = attempt(out);
        // A missing guard may return a native promise: consume only its rejection, never count it as a refusal.
        if (pending instanceof Promise) void pending.catch(() => {});
      } catch (e) { detail = String(e); }
      const message = scope.denied[before];
      const refused = scope.denied.length === before + 1 && message !== undefined &&
        message.startsWith(`CHECK_TEMP_INPUTS: ${targetRel} —`) && message.endsWith(`; ${operation}`) &&
        detail === `Error: ${message}` && /selftest\.ts:\d+/.test(message) && !existsSync(out);
      // Remove exactly the message this operation proved expected; pre-existing/additional denials remain.
      if (refused) scope.denied.splice(before, 1);
      return { name, refused, detail };
    });
    return { copied, symlinkedRoot, plants, unexpected: [...scope.denied] };
  } finally {
    rmSync(linkHolder, { recursive: true, force: true });
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Every fixture group runs under runCheckSuite's generated-input guard in its own root. */
function runCheckFixtureGroup(say: ReturnType<typeof counter>['say'], run: (dir: string, say: ReturnType<typeof counter>['say']) => void): void {
  const dir = temp('check');
  try { run(dir, say); }
  finally { rmSync(dir, { recursive: true, force: true }); }
}

type CheckCaseGroup = readonly [string, (scope: CheckReadScope, say: ReturnType<typeof counter>['say']) => number | void];

/** The check case groups in replay order. New cases stay with their declaring helper, without a case-ID allowlist. */
function checkCaseGroups(): readonly CheckCaseGroup[] {
  return [
    ['fixtures', (scope) => runCheckFixtureCases(scope)],
    ['row-scope', (_scope, say) => runCheckFixtureGroup(say, runRowScopeCases1089)],
    ['weight-step', (_scope, say) => runCheckFixtureGroup(say, runWeightStepChecks991)],
    ['extremes', (_scope, say) => runCheckFixtureGroup(say, (dir, report) =>
      runExtremesChecks(dir, (name, pass, detail) => report(name, pass, detail, 'issue #829: observations and opt-out preserve the gated check'), rigcRunnerAt(suiteRigc(), spawnRigc)))],
    ['seated', (_scope, say) => runCheckFixtureGroup(say, runCheckSeatedCases)],
    ['judgements', (_scope, say) => runCheckFixtureGroup(say, runCheckJudgementCases)],
    ['stretch', (_scope, say) => runCheckFixtureGroup(say, runCheckStretchCases)],
    ['requirements', (_scope, say) => runCheckFixtureGroup(say, (dir, report) => {
      runRequirementCases(dir, report);
      runVisibleSwayCases(dir, report);
    })],
    ['gate-chain', (_scope, say) => runCheckGateChainCases(say)],
    [runAnimationFoldCases.name, (_scope, say) => runAnimationFoldCases(say)],
    [runFeetLevelCases.name, (_scope, say) => runFeetLevelCases(say)],
    [runStressCases.name, (_scope, say) => runStressCases(say)],
    [runLimbCheckCases.name, (_scope, say) => runLimbCheckCases(say)],
    [runSweepCheckCases.name, (_scope, say) => runSweepCheckCases(say)],
    [runContourStepCases.name, (_scope, say) => runContourStepCases(say)],
    [runPlantedFeetCases.name, (_scope, say) => runPlantedFeetCases(say)],
    [runMotionSeamWorldCases.name, (_scope, say) => runMotionSeamWorldCases(say)],
    [runMotionSeamCases.name, (_scope, say) => runMotionSeamCases(say)],
    [runSweepUnitCases.name, (_scope, say) => runSweepUnitCases(say)],
    [runDiscCheckCases.name, (_scope, say) => runDiscCheckCases(say)],
    [runBallCheckCases.name, (_scope, say) => runBallCheckCases(say)],
    [runRigcIdentityCases.name, (_scope, say) => runRigcIdentityCases(say)],
    [runClothCheckCases.name, (_scope, say) => runClothCheckCases(say)],
    [runClothSettlesCases.name, (_scope, say) => runClothSettlesCases(say)],
    [runRiderCheckCases.name, (_scope, say) => runRiderCheckCases(say)],
    [runBreathAloneCases.name, (_scope, say) => runBreathAloneCases(say)],
    [runDressRiderCheckCases.name, (_scope, say) => runDressRiderCheckCases(say)],
    [runEnvironmentCheckCases.name, (_scope, say) => runEnvironmentCheckCases(say)],
    ['coincide', (_scope, say) => {
      const dir = temp('coincide');
      try {
        const report = (name: string, ok: boolean, detail: string) => say(name, ok, detail, 'issue #998: independent support domains, report-only coverage and open-edge unowned pixels; each bar kills an isolated instrument mutant');
        runCoincideChecks(dir, report);
        // The front starts at (3, 2); its two shared edges start in the top and left halo.
        const haloMask = (on: (x: number, y: number) => boolean) => ({
          width: 6, height: 5, data: Uint8Array.from({ length: 30 }, (_, p) => Number(on(p % 6, Math.floor(p / 6)))),
        });
        const haloPair = supportReport(6, 5, [
          { name: 'back', mask: haloMask((x, y) => (x === 2 && y === 2) || (x === 3 && y === 1)) },
          { name: 'front', mask: haloMask((x, y) => x >= 3 && y >= 2) },
        ], [{ part: 'back', mask: haloMask(() => true), provenance: { kind: 'cut-polygon', entry: 'cuts[0]' } }], null).pairs[0];
        say(
          'CK1868_SUPPORT_FRONT_BOX_COUNTS_TOP_AND_LEFT_EDGES_AND_FULL_AREA',
          haloPair.boundary_length_px === 2 && JSON.stringify(haloPair.box) === '[3,2,1,1]' && haloPair.continuation_candidate_area_px === 9,
          JSON.stringify(haloPair),
          'issue #1868: one shared edge per axis and nine missing front cells in the independent domain',
        );
        runSupportDomainChecks(join(dir, 'domains'), report);
        runCoincideSetupChecks(join(dir, 'setup'), report, rigcRunnerAt(suiteRigc(), spawnRigc));
      }
      finally { rmSync(dir, { recursive: true, force: true }); }
    }],
  ];
}

function runCheckSuite(): number {
  const scope = startCheckReadScope();
  try {
    const { say, bad } = counter();
    let failures = 0;
    for (const [, run] of caseGroupsOf('check', checkCaseGroups())) failures += run(scope, say) ?? 0;
    const active = scope.active();
    if (!active || scope.denied.length > 0) {
      throw new Error(`CHECK_TEMP_INPUTS: check group scope is ${active ? 'active' : 'inactive'}; unverified denied reads: ${scope.denied.join(' | ') || 'none'}`);
    }
    return failures + bad();
  } finally { scope.restore(); }
}

function runCheckFixtureCases(inputScope: CheckReadScope): number {
  section('check: build, gates, seam and loop through the installed rig-c');
  const { say, bad } = counter();
  let finishInputContract = (): void => { throw new Error('CHECK_TEMP_INPUTS: the generated input contract was not reached'); };
  const dir = temp('check');
  try {
    const rig = join(dir, 'rig');
    writeCheckRig(rig);
    const before = listing(rig);
    const out = join(dir, 'out');
    const ok = runCli(['check', '--rig', rig, '--out', out], undefined, true);
    const fig = readJsonFile(join(out, 'check.json'));
    const pack = parsePackLines(existsSync(join(out, 'gate_spine-html.txt')) ? readFileSync(join(out, 'gate_spine-html.txt'), 'utf8').split('\n') : []);
    const outputs = ['gate_spine-html.txt', 'contact.png', 'motion_heat.png', 'check.json', 'build/skeleton.json', 'build/skeleton.atlas', 'build/skeleton.png', 'idle_frames/frames.json', 'idle_frames/idle/f0000.png'];
    const missing = outputs.filter((o) => !existsSync(join(out, o)));
    const outcomeFaults = checkOutcomeFaults(fig);
    say(
      'CK01_THE_AUTHORED_RIG_PASSES_AND_EVERY_OUTPUT_IS_WRITTEN_OUTSIDE_THE_RIG',
      ok.status === 0 &&
        ok.out.includes('check: PASS') &&
        fig !== null &&
        Object.keys(fig).join(',') === CHECK_KEYS.join(',') &&
        outcomeFaults.length === 0 &&
        (['gate', 'loop', 'seam', 'BREATH_VISIBLE', FOLD_LINE] as const).every(id => checkBarIs(fig, id, 'PASS')) &&
        checkBarIs(fig, 'BLINK_NO_HOLE', 'no-eye-parts') &&
        checkBarIs(fig, 'CHAIN_LAG', 'no-comparable-tracks') &&
        checkBarIs(fig, 'TIP_OVER_ROOT', 'no-swing-parts') &&
        checkBarIs(fig, 'STILL_REGIONS_DARK', 'no-eligible-region') &&
        checkBarIs(fig, 'TEXTURE_STRETCH', 'no-meshes') &&
        checkBarIs(fig, 'STRESS_OFF_CHAIN', 'no-handwear') &&
        fig.PASS === true &&
        missing.length === 0 &&
        existsSync(join(out, 'extremes', 'idle', 'extremes.png')) && ok.out.includes('EXTREMES \"idle\" geometry pair') &&
        pack.length === 1 &&
        pack[0].regions === CHECK_PARTS.length &&
        ok.out.includes(SPINEBOY_YARDSTICK) &&
        listing(rig).join('|') === before.join('|') &&
        !existsSync(join(out, '_still')) &&
        !existsSync(join(out, '_isolated')) &&
        JUDGEMENT_LINES.every((n) => (n === 'BREATH_VISIBLE' ? lineStatus(fig, n) === 'PASS' && ok.out.includes(`  ${n}: PASS — halves_measured 1 of 2; `) : lineStatus(fig, n) === 'SKIP' && ok.out.includes(`  ${n}: SKIP — `))) &&
        lineStatus(fig, 'RECOMPOSITE_HOLES') === 'SKIP' &&
        ok.out.includes('  RECOMPOSITE_HOLES: SKIP — parts.json has no "recomposite" block'),
      `exit ${ok.status}; keys ${Object.keys(fig ?? {}).join(',')}; outcomes ${JSON.stringify(checkBarOutcomes(fig))}; contract faults ${outcomeFaults.join(', ') || 'none'}; missing outputs ${missing.join(', ') || 'none'}; pack ${pack.map(p => p.line).join(' | ') || 'none'}; --rig ${listing(rig).join('|') === before.join('|') ? 'unchanged' : 'CHANGED'}`,
      'The two topwear parts close their idle and match their setup composite. Only the torso half of breath has eligible art. The version and closed map lead the report, legacy keys retain their order, and the input stays read-only.',
    );

    const modelFile = join(out, 'build', 'skeleton.model.json');
    const modelSha = existsSync(modelFile) ? createHash('sha256').update(readFileSync(modelFile)).digest('hex') : '';
    const plantedReport = join(dir, 'planted-wrong-model-check.json');
    if (fig !== null) {
      writeFileSync(plantedReport, `${JSON.stringify({ ...fig, build: { model_sha256: `${modelSha.slice(0, -1)}${modelSha.endsWith('0') ? '1' : '0'}` } }, null, 1)}\n`);
    }
    say(
      'CK1378_CHECK_JSON_RECORDS_THE_PRIMARY_MODEL_SHA256_AND_A_MISMATCHED_REPORT_IS_DETECTABLE_FROM_THE_TWO_FILES',
      fig !== null &&
        checkBuildMatchesModel(join(out, 'check.json'), modelFile) &&
        !checkBuildMatchesModel(plantedReport, modelFile) &&
        checkOutcomeFaults({ ...fig, build: { model_sha256: 'not-a-sha256' } }).includes('build.model_sha256'),
      `recorded ${(fig?.build as { model_sha256?: string } | undefined)?.model_sha256 ?? 'absent'} vs disk ${modelSha}; planted report match=${checkBuildMatchesModel(plantedReport, modelFile)}`,
      'check.json records build.model_sha256 of the primary check/build/skeleton.model.json it read, and a planted report whose hash differs from the model file beside it is detectable by reading those two files alone.',
    );

    const again = runCli(['check', '--rig', rig, '--out', join(dir, 'out2'), '--json']);
    const same = ['check.json', 'motion_heat.png', 'gate_spine-html.txt', 'build/skeleton.json', 'build/skeleton.png'].filter(
      (f) => existsSync(join(out, f)) && existsSync(join(dir, 'out2', f)) && Buffer.compare(readFileSync(join(out, f)), readFileSync(join(dir, 'out2', f))) === 0,
    );
    say(
      'CK02_TWO_RUNS_WRITE_THE_SAME_BYTES',
      again.status === 0 && same.length === 5 && !existsSync(join(dir, 'out2', 'extremes')) && again.out === readFileSync(join(out, 'check.json'), 'utf8'),
      `second run exit ${again.status}; ${same.length} of 5 outputs byte-identical (${same.join(', ')})`,
      'The same rig writes the same report, heat map and gate file. In JSON mode stdout is exactly the completed report.',
    );

    // Keep the actual packed output and plant a bad assertion summary. CK05
    // separately holds the nonzero rigc exit, which refuses before a report.
    const stock = rigcRunnerAt(suiteRigc(), spawnRigc);
    const gateOut = join(dir, 'bad-gate-summary');
    const badGate = runCheck(rig, gateOut, args => {
      const result = stock(args);
      if (args[0] !== 'build' || !args.includes('--pack') || result.status !== 0) return result;
      return { ...result, out: result.out.replace(/(?<= passed, )0 failed/g, '1 failed') + '\n  FAIL  PLANTED_GATE_SUMMARY: packed assertion\n' };
    }, undefined, DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const badGateFig = readJsonFile(join(gateOut, 'check.json'));
    say('CK1372_PACKED_GATE_SUMMARY_FAILS_ITS_OWN_OUTCOME',
      onlyFailedCheckBar(badGateFig, 'gate') && badGateFig?.gate_spine_html_green === false &&
        badGate.problems.length === 1 && badGate.problems[0].code === 'CHECK_RIGC_GREEN' && badGate.problems[0].detail.includes('PLANTED_GATE_SUMMARY'),
      JSON.stringify({ failed: failedCheckBars(badGateFig), problems: badGate.problems }),
      'A completed stage with a red packed assertion summary records a gate failure. The stock pack and all other bar inputs are the positive control.');

    const lagRig = join(dir, 'lag');
    writeCheckRig(lagRig);
    const lagSpec = readJsonFile(join(lagRig, 'rig.json')) as unknown as RigSpec;
    const lagMotion = readJsonFile(join(lagRig, 'motion.json')) as unknown as MotionSpec;
    lagSpec.bones.push({ name: 'lag_parent', parent: 'root', x: 0, y: 0 }, { name: 'lag_child', parent: 'lag_parent', x: 0, y: 0 });
    const lagIdle = lagMotion.animations.idle;
    lagIdle.tracks.push(
      sineTrack('lag_parent', 'rotate', 1, lagIdle.duration, 0.3, 0, lagIdle.duration),
      sineTrack('lag_child', 'rotate', 2, lagIdle.duration, 0.2, 0, lagIdle.duration),
    );
    writeFileSync(join(lagRig, 'rig.json'), rigJsonText(lagSpec));
    writeFileSync(join(lagRig, 'motion.json'), rigJsonText(lagMotion));
    const lagOut = join(dir, 'lag-out');
    const lag = runCli(['check', '--rig', lagRig, '--out', lagOut]);
    const lagFig = readJsonFile(join(lagOut, 'check.json'));
    const lagProblems = lag.out.split('\n').filter(line => line.startsWith('  FAIL  '));
    say('CK1372_REVERSED_PHASE_FAILS_ONLY_CHAIN_LAG_IN_THE_COMPLETED_REPORT',
      lag.status === 1 && onlyFailedCheckBar(lagFig, 'CHAIN_LAG') && lagProblems.length === 1 &&
        lagProblems[0].startsWith('  FAIL  CHECK_CHAIN_LAG:') && lagProblems[0].includes('"lag_child"'),
      JSON.stringify({ exit: lag.status, failed: failedCheckBars(lagFig), problems: lagProblems }),
      'The two new bones draw no art. The child leads its keyed parent, using CK13’s reversed phase pair, while the original loop and drawings are preserved.');

    // rig-c 2.50.0 renamed the gate's profile from spine-html to rig-play, and rig-c 3.0.0 removed the former name
    // (exit 2, USAGE). Every rigc build a stage runs takes its profile from packedBuildArgs or REFERENCE_BUILD_ARGS;
    // each is run here as the stages run it and must exit 0 without any deprecation line on stderr. The planted build
    // passes the removed name and must be refused at the CLI door (exit 2, naming --profile "spine-html").
    const profileBuild = (name: string, args: readonly string[]): { status: number | null; stderr: string; deprecated: string[] } => {
      const r = spawnSync(suiteRigc(), ['build', '--rig', join(rig, 'rig.json'), '--motion', join(rig, 'motion.json'), '--out', join(dir, 'profile', name, 'build'), ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
      const stderr = (r.stderr ?? '').trim();
      return { status: r.status, stderr, deprecated: stderr.split('\n').filter((l) => /deprecated/i.test(l)) };
    };
    const packedProfile = profileBuild('packed', packedBuildArgs(DEFAULT_PACK_MODE));
    const referenceProfile = profileBuild('reference', REFERENCE_BUILD_ARGS);
    const formerProfile = profileBuild('former', ['--profile', 'spine-html', ...packedBuildArgs(DEFAULT_PACK_MODE).slice(2)]);
    const profileText = (r: { status: number | null; deprecated: string[] }): string => `exit ${r.status}, ${r.deprecated.length === 0 ? 'no deprecated line' : `"${r.deprecated[0]}"`}`;
    say(
      'CK20_EVERY_PROFILE_THIS_PACKAGE_PASSES_TO_RIGC_IS_CURRENT_AND_THE_FORMER_NAME_IS_REFUSED',
      packedBuildArgs(DEFAULT_PACK_MODE)[1] === GATE_PROFILE &&
        REFERENCE_BUILD_ARGS[1] === GATE_PROFILE &&
        packedProfile.status === 0 &&
        packedProfile.deprecated.length === 0 &&
        referenceProfile.status === 0 &&
        referenceProfile.deprecated.length === 0 &&
        formerProfile.status === 2 &&
        formerProfile.stderr.includes('--profile "spine-html"'),
      `profile ${GATE_PROFILE}; the packed build (${packedBuildArgs(DEFAULT_PACK_MODE).join(' ')}): ${profileText(packedProfile)}; the reference build (${REFERENCE_BUILD_ARGS.join(' ')}): ${profileText(referenceProfile)}; planted, --profile spine-html: exit ${formerProfile.status}, "${formerProfile.stderr.split('\n')[0] ?? ''}"`,
      'rig-c 2.50.0 renamed spine-html to rig-play and rig-c 3.0.0 removed the former profile name (exit 2); every build this package runs uses GATE_PROFILE and passes, while the removed name is refused at the CLI door',
    );


    runCheckLoopPhysicsControls(dir, rig, out, ok, fig, say);
    const { guideFaults, staleGuideFaults } = runCheckSeamPairControls(dir, rig, out, ok, fig, say);
    runCheckSeamScopeControls(dir, say);

    // Repository text belongs to TY21. Check holds the reader to generated guide/help, and its input boundary.
    const help = runCli(['--help']).out;
    const helpCheck = help.slice(help.indexOf('rig-parts check --rig'), help.indexOf('rig-parts check --rig') + 6000);
    finishInputContract = (): void => {
      const boundary = checkInputBoundary(inputScope);
      say(
        'CK108_GENERATED_SEAM_GUIDE_AND_HELP_AGREE_AND_THE_ENTIRE_CHECK_WORKER_REFUSES_TRACKED_INPUTS',
        helpCheck.includes('magenta = a counted pixel') && helpCheck.includes(`${SEAM_PX_BAR} rig px over ${SEAM_PX_LEVEL}`) && helpCheck.includes('divided by s²') &&
          guideFaults.length === 0 && staleGuideFaults.length === 1 && inputScope.active() && inputScope.roots.size > 1 && inputScope.reads > 0 && boundary.copied && boundary.symlinkedRoot && boundary.unexpected.length === 0 && inputScope.denied.length === 0 &&
          boundary.plants.every((plant) => plant.refused),
        `generated guide faults ${guideFaults.length}; help legend/bar ${helpCheck.includes('magenta = a counted pixel')}/${helpCheck.includes('divided by s²')}; ${inputScope.reads} permitted data reads in ${inputScope.roots.size} generated temp roots; generated copies ${boundary.copied}; symlinked root ${boundary.symlinkedRoot}; unexpected tracked reads ${boundary.unexpected.join('; ') || 'none'}; planted actual reads/copies ${JSON.stringify(boundary.plants)}`,
        'issue #640: CK100/CK107 repository assertions live in tree; generated reader controls stay in CK99/CK106. This scope starts before check fixtures and remains active through every check helper; missing paths canonicalise through their nearest existing ancestor so symlinked temp roots agree on existing and missing children; tracked cached reads and native sync/promise copy sources are refused before their bytes are opened; only each exactly verified expected denial is removed, never unrelated denials',
      );
    };

    runCheckPackingFlagControls(dir, rig, out, ok, fig, pack, stock, say);
    runSourceCases(dir, say, ok, fig);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  finishInputContract();
  return bad();
}

export { checkCaseGroups, runCheckSuite };

export { runRowReviewFixture1089, runRowScopeFixture1089 };
