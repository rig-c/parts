import {
  PHYSICS_CONTRIBUTES_LINE, PHYSICS_LEVERS_TEXT, PHYSICS_OFF_TEXT, physicsDecls, physicsReach,
  type PhysicsContributionLine, type PhysicsContributionRow,
} from '../../src/physicscontrib.ts';
import { checkRowSchemaFaults } from '../../tools/check_row_scope.ts';
import { withoutCheckRows } from '../../src/checkrow.ts';
import { runSupportDomainChecks } from '../../tools/check_support_domains.ts';
import { runCoincideChecks, runCoincideSetupChecks } from '../../tools/check_coincide.ts';
import { COINCIDE_LINE, supportReport } from '../../src/coincide.ts';
import { renderPackedIdle } from '../../src/check-idle-render.ts';
import { counter, section } from '../support.ts';
import { runExtremesChecks } from '../../tools/check_extremes.ts';
import fs, {
  copyFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync,
  writeFileSync,
} from 'node:fs';
import fsPromises from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checkStage, REFERENCE_BUILD_ARGS, rigStage } from '../../src/build.ts';
import { CHECK_PARTS, CHECK_RIG, checkPartRaster, IDLE_PEAK, shiftRight } from '../../fixtures/checkrig.ts';
import { f32 as coreF32 } from '@rig-c/core/compile';
import {
  barsNotMet, checkStatuses, type CheckFigures, BUILD_REPORT_FILE, CLOTH_LINE, CORE_A09_FRAME, DEFAULT_PACK_MODE,
  DEFAULT_PAGE_EDGES, findRigc, flatComposite, float32Step, FOLD_LINE, frameToRigMap, GATE_PROFILE, GEOMETRY_FILE,
  IDLE_MAX_PX, JUDGEMENT_LINES, maxRgbDiff, packageRigc, packedBuildArgs, PACK_PAGE_SIZE, parsePackLines,
  parsePageSize, readCheckInputs, readFrameSet, readGeometry, requireRigcVersion, RIGC_GEOMETRY_VERSION,
  type RigcRunner, rigcRunnerAt, rigToFrameMap, runCheck, SEAM_BOX, SEAM_DIR, SEAM_MARK, SEAM_MEAN_BAR,
  SEAM_NO_ART, SEAM_PX_BAR, SEAM_PX_LEVEL, type SeamFigures, seamFigures, createSeamPopulation,
  seamEffectSelection, seamDrawingSignature, seamSourceAttachment, seamCanonicalViewport, seamUnionViewport,
  seamStateBounds, type SeamSupport, seamPairRows, seamPairText, seamRigPx, seamRigPxText, SPINEBOY_YARDSTICK,
  STILL_DIR, stretchLine, withoutPhysics,
} from '../../src/check.ts';
import { IDLE_FPS, type MotionSpec, sineTrack, TIME_SLACK } from '../../src/motion.ts';
import { type RecompositeRecord, readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import { rigJsonText, type RigSpec } from '../../src/rig.ts';
import {
  ROOT, buildReportForwardProblem, canonicalCheckPath, caseGroupsOf, checkBarIs, checkBarOutcomes,
  checkBuildMatchesModel, checkOutcomeFaults, codes, failLine, failedCheckBars, isDriveRecord, lineStatus,
  onlyFailedCheckBar, readJsonFile, refusals, runCli, seamDocBullet, seamDocFaults, seamExampleFaults,
  shippedLoopSeamFaults, spawnRigc, startCheckReadScope, suiteRigc, temp, writeCheckRig, writeRigFixture,
  type CheckReadScope,
} from '../../selftest.ts';
import { CHECK_KEYS, listing } from './check-shared.ts';
import { runSourceCases } from './check-source.ts';
import { runRequirementCases, runVisibleSwayCases } from './check-requirements.ts';
import { runContourStepCases, runPlantedFeetCases, runSweepCheckCases, runSweepUnitCases } from './check-sweep.ts';
import { runMotionSeamCases, runMotionSeamWorldCases } from './check-motion-seam.ts';
import { runBallCheckCases, runDiscCheckCases, runLimbCheckCases, runWeightStepChecks991 } from './check-limbs.ts';
import {
  runRowReviewFixture1089, runRowScopeCases1089, runRowScopeFixture1089, writeSeamScope705Fixtures,
} from './check-rows.ts';
import { runDressRiderCheckCases, runRiderCheckCases } from './check-rider.ts';
import {
  runBreathAloneCases, runClothCheckCases, runClothSettlesCases, runEnvironmentCheckCases,
} from './check-environment.ts';
import { runAnimationFoldCases, runFeetLevelCases, runRigcIdentityCases, runStressCases } from './check-animation.ts';
import { runCheckSeatedCases } from './check-seated.ts';
import { runCheckJudgementCases } from './check-judgements.ts';
import { runCheckStretchCases } from './check-stretch.ts';
import { runCheckGateChainCases } from './check-gate-chain.ts';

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

    const seamRig = join(dir, 'seam');
    writeCheckRig(seamRig);
    writeFileSync(join(seamRig, 'parts', `${CHECK_PARTS[0].name}.png`), encodePngBytes(shiftRight(checkPartRaster(CHECK_PARTS[0]), 3)));
    const seam = runCli(['check', '--rig', seamRig, '--out', join(dir, 'seam-out')]);
    const sf = readJsonFile(join(dir, 'seam-out', 'check.json'));
    const sl = failLine(seam.out, 'CHECK_SEAM_WITHIN_BAR');
    say(
      'CK04_A_PART_SHIFTED_THREE_PIXELS_FAILS_THE_SEAM_WITH_THE_NUMBERS',
      seam.status === 1 && onlyFailedCheckBar(sf, 'seam') && sl !== null && sf !== null && sl.includes(`mean |d| ${String(sf.seam_mean)}/255`) && sl.includes(`${String(sf.seam_px_over_40)} frame px over`) && typeof sf.seam_frame_scale === 'number' && sl.includes(`${seamRigPxText(sf.seam_px_over_40 as number, sf.seam_frame_scale)} rig px`) && sf.loop_max_diff === 0 && sf.gate_spine_html_green === true,
      `exit ${seam.status}; ${sl?.trim() ?? 'no CHECK_SEAM_WITHIN_BAR line'}`,
      'parts/ is what the seam composites and images/ is what rigc draws; a part moved 3 px in one and not the other is the drift an assembler bug produces, and the gate passes it',
    );

    // CK157 — issue #242: on a scene the painting's border rows and columns are not seams. The fixture's back part
    // runs the canvas's full height (rows 0..79). Planted in parts/ only (the copy the seam composites, not the one
    // rigc draws): red over the part's top row, columns 5..24 — on the painting's border — and over row 40, columns
    // 10..19 — inside. Without a scene block both are counted; with one, the frame pixels whose composite sample
    // reaches row 0 or 79 or column 0 or 47 are left out, and the line says how many and how many of them were over
    // 40. By definition the two runs' over-40 counts differ by exactly the left-out ones, and the inside plant stays.
    const borderRec: RecompositeRecord = { mean_abs: 0, within_limit: 8, within_share: 1, error_limit: 40, error_px: 0, covered_alpha: 128, uncovered_error_px: 0, hole_count: 0, holes_listed: 5, holes: [] };
    const borderRun = (scene: boolean): { status: number; out: string; fig: Record<string, unknown> | null } => {
      const d = join(dir, scene ? 'border-scene' : 'border-plain');
      writeCheckRig(d, { recomposite: borderRec });
      const back = checkPartRaster(CHECK_PARTS[0]);
      for (let x = 5; x < 25; x++) back.data.set([255, 0, 0, 255], x * 4);
      for (let x = 10; x < 20; x++) back.data.set([255, 0, 0, 255], (40 * back.width + x) * 4);
      writeFileSync(join(d, 'parts', `${CHECK_PARTS[0].name}.png`), encodePngBytes(back));
      if (scene) writeFileSync(join(d, 'parts.json'), serializeParts({ ...readParts(join(d, 'parts.json')), scene: { figure_alpha_above: 8, figure_px: 1, figure_mask: 'figure_rig.png' } }));
      const r = runCli(['check', '--rig', d, '--out', join(d, 'out')]);
      return { ...r, fig: readJsonFile(join(d, 'out', 'check.json')) };
    };
    const bPlain = borderRun(false);
    const bScene = borderRun(true);
    const bLeft = bScene.fig?.seam_border as { frame_px_left_out?: number; px_over_40_left_out?: number } | undefined;
    const bLine = bScene.out.split('\n').find((l) => l.trim().startsWith('seam (config.scene: ')) ?? '';
    say(
      'CK157_ON_A_SCENE_THE_PAINTINGS_BORDER_IS_NOT_A_SEAM_AND_THE_LINE_SAYS_HOW_MANY_WERE_LEFT_OUT',
      bPlain.fig !== null &&
        !('seam_border' in bPlain.fig) &&
        typeof bPlain.fig.seam_px_over_40 === 'number' &&
        bLeft !== undefined &&
        typeof bLeft.frame_px_left_out === 'number' &&
        typeof bLeft.px_over_40_left_out === 'number' &&
        bLeft.px_over_40_left_out > 0 &&
        typeof bScene.fig?.seam_px_over_40 === 'number' &&
        (bScene.fig.seam_px_over_40 as number) > 0 &&
        (bScene.fig.seam_px_over_40 as number) + bLeft.px_over_40_left_out === bPlain.fig.seam_px_over_40 &&
        bLine.includes(`(config.scene: ${bLeft.frame_px_left_out} frame px on the painting's border rows and columns left out, ${bLeft.px_over_40_left_out} of them over 40)`) &&
        !bPlain.out.includes('config.scene'),
      `without a scene: ${String(bPlain.fig?.seam_px_over_40)} px over 40, mean ${String(bPlain.fig?.seam_mean)}; with one: ${String(bScene.fig?.seam_px_over_40)} px over 40, mean ${String(bScene.fig?.seam_mean)}, left out ${JSON.stringify(bLeft ?? null)}; "${bLine.trim()}"`,
      "issue #242: a scene's figure is cut by the painting's frame, so a part reaching the border meets no part there — the consumer's seam bar tripped on 35 px at the last rows (read as 50.7 rig px) and was cleared by hand; the border is left out, said and counted, and a seam inside the painting is still a seam",
    );

    // Issue #202: the failing seam says where — every pair, its counts, its boxes and its picture, read back off the files.
    const rows = Array.isArray(sf?.seam_pairs) ? (sf?.seam_pairs as Array<Record<string, unknown>>) : [];
    const rowOf = (r: Record<string, unknown>): { parts: [string, string]; px_over_40: number; px_over_80: number; frame_box: [number, number, number, number]; rig_box: [number, number, number, number]; picture: string } =>
      r as unknown as { parts: [string, string]; px_over_40: number; px_over_80: number; frame_box: [number, number, number, number]; rig_box: [number, number, number, number]; picture: string };
    const pictureCheck = rows.map((r) => {
      const row = rowOf(r);
      const file = join(dir, 'seam-out', row.picture);
      if (!existsSync(file)) return `${row.picture} MISSING`;
      const img = readPng(file);
      let marked = 0;
      let outside = 0;
      let boxed = 0;
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const o = (y * img.width + x) * 4;
          const rgb = [img.data[o], img.data[o + 1], img.data[o + 2]];
          if (rgb.every((c, i) => c === SEAM_MARK[i])) {
            marked++;
            if (x < row.frame_box[0] || x > row.frame_box[2] || y < row.frame_box[1] || y > row.frame_box[3]) outside++;
          }
          if (rgb.every((c, i) => c === SEAM_BOX[i])) boxed++;
        }
      }
      return marked === row.px_over_40 && outside === 0 && boxed > 0 ? 'ok' : `${row.picture}: ${marked} marked of ${row.px_over_40}, ${outside} outside its box, ${boxed} box px`;
    });
    const sum = rows.reduce((t, r) => t + rowOf(r).px_over_40, 0);
    const worstFirst = rows.every((r, i) => i === 0 || rowOf(rows[i - 1]).px_over_40 >= rowOf(r).px_over_40);
    const named = new Set([...CHECK_PARTS.map((p) => p.name), SEAM_NO_ART]);
    const pairLines = seam.out.split('\n').filter((l) => l.startsWith('  seam pair '));
    say(
      'CK97_A_FAILING_SEAM_NAMES_EVERY_PAIR_WORST_FIRST_WITH_ITS_FRAME_BOXES_AND_A_PICTURE_OF_THE_PIXELS_IT_COUNTED',
      sf !== null &&
        rows.length > 0 &&
        sum === sf.seam_px_over_40 &&
        worstFirst &&
        rows.every((r) => rowOf(r).parts.every((n) => named.has(n)) && rowOf(r).picture.startsWith(`${SEAM_DIR}/`)) &&
        rows.some((r) => rowOf(r).parts.includes(CHECK_PARTS[0].name)) &&
        pictureCheck.every((c) => c === 'ok') &&
        sl !== null &&
        sl.includes(seamPairText(rowOf(rows[0]) as Parameters<typeof seamPairText>[0])) &&
        pairLines.length === rows.length &&
        pairLines.every((l, i) => l === `  seam pair ${i + 1} of ${rows.length}: ${seamPairText(rowOf(rows[i]) as Parameters<typeof seamPairText>[0])}`),
      `${rows.length} row(s), ${sum} px against seam_px_over_40 ${String(sf?.seam_px_over_40)}; worst first ${worstFirst}; pictures ${pictureCheck.join(', ') || 'none'}; ${pairLines.length} seam pair line(s): ${pairLines[0]?.trim() ?? 'none'}`,
      "CK04's planted seam (the back part moved 3 px in parts/ only): a count with no part, no place and no picture left the author nothing to act on (issue #202). Every counted pixel belongs to exactly one row, so the rows sum to the bar's count; the moved part is named; each picture paints exactly its row's pixels, inside its row's box, over the frame the bar read; the FAIL line quotes the worst row and the console prints every row in check.json's order",
    );

    // A passing rig: no key, no directory, no line — and --seam-pairs adds the key and nothing else to check.json.
    const asked = runCli(['check', '--rig', rig, '--out', join(dir, 'out-pairs'), '--seam-pairs']);
    const askedFig = readJsonFile(join(dir, 'out-pairs', 'check.json'));
    const plainBytes = existsSync(join(out, 'check.json')) ? readFileSync(join(out, 'check.json'), 'utf8') : '';
    const { seam_pairs: askedRows, ...askedRest } = askedFig ?? {};
    const twice = runCli(['check', '--rig', rig, '--out', join(dir, 'out-twice'), '--seam-pairs', '--seam-pairs']);
    say(
      'CK98_A_PASSING_SEAM_WRITES_WHAT_IT_ALWAYS_WROTE_AND_SEAM_PAIRS_ON_REQUEST_ADDS_ONLY_ITS_KEY',
      ok.status === 0 &&
        fig !== null &&
        !('seam_pairs' in fig) &&
        !existsSync(join(out, SEAM_DIR)) &&
        !ok.out.includes('seam pair ') &&
        asked.status === 0 &&
        Array.isArray(askedRows) &&
        (askedRows as Array<{ px_over_40: number }>).reduce((t, r) => t + r.px_over_40, 0) === fig.seam_px_over_40 &&
        `${JSON.stringify(askedRest, null, 1)}\n` === plainBytes &&
        existsSync(join(dir, 'out-pairs', SEAM_DIR)) &&
        twice.status === 2 &&
        twice.out.includes('--seam-pairs is given twice'),
      `plain run: exit ${ok.status}, seam_pairs ${fig !== null && 'seam_pairs' in fig ? 'WRITTEN' : 'absent'}, ${SEAM_DIR}/ ${existsSync(join(out, SEAM_DIR)) ? 'WRITTEN' : 'absent'}; --seam-pairs: exit ${asked.status}, ${Array.isArray(askedRows) ? `${(askedRows as unknown[]).length} row(s)` : 'no seam_pairs'}, the rest ${`${JSON.stringify(askedRest, null, 1)}\n` === plainBytes ? 'byte-identical to the plain run' : 'DIFFERS'}; given twice: exit ${twice.status}`,
      'the positive control of CK97 and the byte contract: a seam that passes writes the keys and files it wrote before issue #202 (CK01 holds the key list, CK02 the bytes), and the request is the only door to the rows on a pass — it adds the key and the directory and moves no other byte; a doubled switch is a usage error, not a silent second meaning',
    );

    // The cut reading by hand: a 6x2 rig, identity map. "b" (full:x) holds columns 0-3, (100, 0, 0); its piece "p" (full:x)
    // columns 2-5, (100, 0, 0) in column 2 and (200, 0, 0) in columns 3-5; "o" (full:y) column 5, drawn last.
    // Counted frame pixels and the 2x2 rig pixels each samples (floor(u)..+1, floor(v)..+1, inside the rig):
    //   (0,0): cols 0-1 rows 0-1 -> b only               -> ["b", "(no art)"]
    //   (2,0): cols 2-3 rows 0-1 -> b, p; col 3 differs -> ["b", "p"], a differing copy, |d| 90 (over 80)
    //   (1,1): cols 1-2 row 1    -> b, p; col 2 agrees  -> ["b", "p"], no differing copy
    //   (5,0): col 5 rows 0-1    -> p, o                 -> ["p", "o"] (two layers: no cut)
    //   (4,1): cols 4-5 row 1    -> p, o                 -> ["p", "o"]
    // So: ["b","p"] 2 px (1 over 80), frame box 1..2 x 0..1, rig box 1..3 x 0..1, cut full:x with 1 differing;
    // ["p","o"] 2 px, frame 4..5 x 0..1, rig 4..5 x 0..1; ["b","(no art)"] 1 px, frame 0,0, rig 0..1 x 0..1.
    // The tie at 2 px goes to the pair whose upper part is drawn first ("p" before "o").
    const block = (w: number, cols: Array<[number, number, number]>): Raster => {
      const r = newRaster(w, 2);
      for (let y = 0; y < 2; y++) for (let x = 0; x < w; x++) r.data.set([...cols[x], 255], (y * w + x) * 4);
      return r;
    };
    const redOf = (v: number): [number, number, number] => [v, 0, 0];
    const cutParts = (pieceCol3: number) => [
      { name: 'b', from: 'full:x', x: 0, y: 0, image: block(4, [redOf(100), redOf(100), redOf(100), redOf(100)]) },
      { name: 'p', from: 'full:x', x: 2, y: 0, image: block(4, [redOf(100), redOf(pieceCol3), redOf(200), redOf(200)]) },
      { name: 'o', from: 'full:y', x: 5, y: 0, image: block(1, [redOf(50)]) },
    ];
    const counted = [[0, 0], [2, 0], [1, 1], [5, 0], [4, 1]].map(([x, y]) => y * 6 + x).sort((a, b) => a - b);
    const diffs = counted.map((p) => (p === 2 ? 90 : 50));
    const fixtureSeam: SeamFigures = { mean: 0, over40: 5, over80: 1, border: null, counted, countedDiff: diffs, map: { sx: 1, sy: 1, tx: 0, ty: 0 } };
    const vp6 = { x: 0, y: 0, width: 6, height: 2, scale: 1, pixelWidth: 6, pixelHeight: 2 };
    const got = seamPairRows(fixtureSeam, cutParts(200), [6, 2], vp6).map((x) => x.row);
    const agreeing = seamPairRows(fixtureSeam, cutParts(100), [6, 2], vp6).map((x) => x.row);
    const wantRows = [
      { row_scope: 'pair', row_kind: 'evidence', row_subjects: ['b', 'p'], parts: ['b', 'p'], px_over_40: 2, px_over_80: 1, frame_box: [1, 0, 2, 1], rig_box: [1, 0, 3, 1], cut: { from: 'full:x', differing_copies_px: 1 }, picture: `${SEAM_DIR}/01_b_p.png` },
      { row_scope: 'pair', row_kind: 'evidence', row_subjects: ['p', 'o'], parts: ['p', 'o'], px_over_40: 2, px_over_80: 0, frame_box: [4, 0, 5, 1], rig_box: [4, 0, 5, 1], picture: `${SEAM_DIR}/02_p_o.png` },
      { row_scope: 'part', row_kind: 'evidence', row_subjects: ['b'], parts: ['b', SEAM_NO_ART], px_over_40: 1, px_over_80: 0, frame_box: [0, 0, 0, 0], rig_box: [0, 0, 1, 1], picture: `${SEAM_DIR}/03_b_no-art.png` },
    ];
    const noArtRows = seamPairRows(fixtureSeam, [], [6, 2], vp6).map(x => x.row);
    const noArtExpected = [{ row_scope: 'rig', row_kind: 'evidence', row_subjects: [], parts: [SEAM_NO_ART, SEAM_NO_ART], px_over_40: 5, px_over_80: 1, frame_box: [0, 0, 5, 1], rig_box: [0, 0, 5, 1], picture: `${SEAM_DIR}/01_no-art_no-art.png` }];
    const noArtDocument = { seam_pairs: noArtRows, seam_scope: { whole_pairs: noArtRows } };
    const noArtMutant = { seam_pairs: noArtRows.map(row => ({ ...row, row_scope: 'part' })) };
    say('CK1064_NO_REFERENCE_ART_SEAM_ROWS_HAVE_RIG_SCOPE_AND_THE_PART_SCOPE_MUTANT_IS_REFUSED',
      JSON.stringify(noArtRows) === JSON.stringify(noArtExpected) && checkRowSchemaFaults(noArtDocument).length === 0 && checkRowSchemaFaults(noArtMutant).some(f => f.includes('invalid row_subjects')),
      'five counted samples, zero reference contributors: rig/evidence/[]; pair and singleton controls remain beside it; part/[] mutant refused',
      'the no-art branch is reachable on drift and posed residuals; a counted seam pixel need not have any reference part to name');
    const text = got.length > 0 ? seamPairText(got[0]) : '';

    const guidePath = join(dir, 'generated-guide.md');
    const generatedGuide = [
      '# Generated seam contract', '',
      '- **seam**: the setup-pose render against the flat composite',
      `  setup-pose still; at most ${SEAM_PX_BAR} **rig** pixels over ${SEAM_PX_LEVEL}; divide by seam_frame_scale.`,
      '  --seam-pairs writes seam_pairs and check/seam/; differing_copies_px is counted, **not** excluded.',
      '- **loop**: generated fixture.', '',
      'Each pair is a console line `seam pair`; the picture is beside it.',
      '**magenta = a counted pixel**', '',
    ].join('\n').replace('divide by seam_frame_scale', 'divide by `seam_frame_scale`');
    writeFileSync(guidePath, generatedGuide);
    const guide = readFileSync(guidePath, 'utf8');
    const before202 = '- **seam**: the setup-pose render against the flat composite of `parts/`: mean\n  max-channel |d| ≤ 1.0 of 255, and at most 50 pixels over 40;\n';
    const staleGuide = guide.replace(seamDocBullet(guide).text, before202);
    const guideFaults = seamDocFaults('docs/generated.md', guide), staleGuideFaults = seamDocFaults('docs/generated.md', staleGuide);
    const staleGuideLine = staleGuide.split('\n').findIndex((line) => line.includes('at most 50 pixels over 40')) + 1;
    say(
      'CK99_A_CUT_PAIR_COUNTS_BY_HAND_THE_PIXELS_THAT_READ_ITS_BAND_IN_TWO_DIFFERENT_COLOURS',
      guideFaults.length === 0 && staleGuideFaults.length === 1 && staleGuideFaults[0].startsWith(`docs/generated.md:${staleGuideLine} `) &&
      JSON.stringify(got) === JSON.stringify(wantRows) &&
        agreeing[0]?.cut?.differing_copies_px === 0 &&
        text.includes('one layer cut in two (both from full:x): 1 of these px read a pixel both parts hold in different colours') &&
        text.includes('a wider cuts[].overlap moves neither'),
      `generated guide faults ${guideFaults.length}; stale guide -> ${staleGuideFaults.join('; ')}; rows ${JSON.stringify(got)}; with the piece's column 3 agreeing with the base: differing ${String(agreeing[0]?.cut?.differing_copies_px)}; text ${text}`,
      "the reading that answers issue #202's question: on the public scarf the count did not move with the band's width (26 px over 40 at overlap 1, 8 and 16), and 16 of the cut line's 24 counted pixels read a band pixel the two parts hold in different colours [observed, outside this suite]. Here the attribution, the boxes, the ranking and that count are computed by hand on six columns, and the planted negative — the same copies made to agree — reads 0, so the count is the colours and not the band's mere presence",
    );

    // Issue #209: a figure that fills less of its canvas renders at a frame scale above 1, where the map's centre term
    // 0.5 (s - 1) is not 0. The fixture's two parts on a 72x130 canvas: rig-c fits the figure (the same 80-row stack as
    // CK01's) and check asks for the canvas's longest side, so the still renders at s = 130 / (the fitted height) ~ 1.5.
    const PAD = { w: 72, h: 130 };
    const padRig = join(dir, 'padded');
    writeCheckRig(padRig, { canvas: PAD });
    const padOut = join(dir, 'padded-out');
    const pad = runCli(['check', '--rig', padRig, '--out', padOut, '--keep-stills']);
    const padFig = readJsonFile(join(padOut, 'check.json'));
    const canonicalKept = existsSync(join(padOut, STILL_DIR, 'frames.json')) ? readFrameSet(join(padOut, STILL_DIR)) : null;
    const kept = existsSync(join(padOut, 'setup_still_auto', 'frames.json')) ? readFrameSet(join(padOut, 'setup_still_auto')) : null;
    const padScope = padFig?.seam_scope as { auto_frame_raw?: { mean: number; px_over_40: number; px_over_80: number } } | undefined;
    const padStage = { x: -PAD.w / 2, y: 0, width: PAD.w, height: PAD.h };
    const padParts = readParts(join(padRig, 'parts.json'));
    const padComposite = kept === null ? null : flatComposite(padParts, join(padRig, 'parts'), kept.background);
    const seamAt = (map?: Parameters<typeof seamFigures>[5]): SeamFigures | null =>
      kept === null || padComposite === null ? null : seamFigures(padComposite, kept.frames[0].image, padStage, kept.viewport, kept.background, map);
    const centred = seamAt();
    const sPad = kept?.viewport.scale ?? 1;
    // The registration read off the figure itself: the corrected map moved a tenth of a frame px either way on either axis.
    const nudged = kept === null ? [] : [[0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]].map(([dx, dy]) => {
      const m = rigToFrameMap(padStage, PAD.h, kept.viewport);
      return seamAt({ ...m, tx: m.tx + dx, ty: m.ty + dy })?.mean ?? -1;
    });
    const ck01Mean = typeof fig?.seam_mean === 'number' ? fig.seam_mean : NaN;
    say(
      'CK101_THE_FITTED_DIAGNOSTIC_RETAINS_ITS_MAP_AND_CANONICAL_COUNTS_STAY_AT_SCALE_ONE',
      pad.status === 0 &&
        padFig !== null &&
        kept !== null &&
        sPad > 1.4 &&
        centred !== null &&
        typeof padFig.seam_mean === 'number' &&
        Math.abs(centred.mean - (padScope?.auto_frame_raw?.mean ?? NaN)) <= 0.0005 &&
        centred.over40 === padScope?.auto_frame_raw?.px_over_40 &&
        centred.over80 === padScope?.auto_frame_raw?.px_over_80 &&
        padFig.seam_frame_scale === 1 && canonicalKept?.viewport.scale === 1 &&
        padFig.seam_px_over_40 === fig?.seam_px_over_40 &&
        typeof padFig.seam_mean === 'number' &&
        padFig.seam_mean <= 2 * ck01Mean &&
        nudged.length === 4 &&
        nudged.every((m) => m > centred.mean),
      `exit ${pad.status}; frame scale ${sPad}; seam mean ${String(padFig?.seam_mean)}, ${String(padFig?.seam_px_over_40)} px over 40 (CK01's rig, near scale 1: mean ${ck01Mean}, ${String(fig?.seam_px_over_40)} px); recomputed off the kept still: mean ${centred?.mean.toFixed(4)}, ${String(centred?.over40)} px; the map nudged 0.1 frame px: means ${nudged.map((m) => m.toFixed(4)).join(', ')}`,
      "issue #209's consumer reading: two rigs at s = 1.59 and 1.35 failed the seam bar with nothing that reads as a seam, because the composite was laid 0.5 (s - 1) frame px off the render on each axis. The fixture's own stack, rendered at s ~ 1.5, must keep the pixel count CK01's run has and a mean no larger than twice CK01's (the order of the s ~ 1 figure, not a measured number), check.json's auto_frame_raw must be the ones the fitted diagnostic still and rigToFrameMap give, while acceptance uses the separately kept canonical scale-one frame, and the map must sit at the mean's minimum: a tenth of a frame px off it on either axis reads worse",
    );

    // The mutant: the same kept still against the reference's map, the term removed. Its offset is 0.5 (s - 1) frame px
    // on each axis by hand; at s ~ 1.5 that is a quarter of a frame px, and the soft edges' |d| over the whole figure
    // lifts the mean over the bar.
    const reference = kept === null ? null : seamAt(rigToFrameMap(padStage, PAD.h, kept.viewport, false));
    const termX = kept === null ? NaN : rigToFrameMap(padStage, PAD.h, kept.viewport).tx - rigToFrameMap(padStage, PAD.h, kept.viewport, false).tx;
    say(
      'CK102_THE_MAP_WITHOUT_THE_CENTRE_TERM_FAILS_THE_SEAM_BAR_ON_THE_SAME_STILL',
      reference !== null &&
        Math.abs(termX - 0.5 * (sPad - 1)) < 1e-5 &&
        reference.mean > SEAM_MEAN_BAR &&
        centred !== null &&
        centred.mean <= SEAM_MEAN_BAR,
      `the term ${termX.toFixed(6)} frame px (0.5 (s - 1) = ${(0.5 * (sPad - 1)).toFixed(6)} by hand); the reference's map: mean ${reference?.mean.toFixed(4)}, ${String(reference?.over40)} px over 40; the corrected map: mean ${centred?.mean.toFixed(4)}; the bar ${SEAM_MEAN_BAR}`,
      "the planted negative of CK101, planted through rigToFrameMap's centres flag rather than by editing src: the map issue #209 replaced must fail CHECK_SEAM_WITHIN_BAR on the still CK101 passes, so the term is what holds the bar, not the fixture's softness",
    );

    // At s = 1 the term is 0 and both maps are the reference's to the bit. By hand, stage x -24, y 0, 48x80; viewport x
    // -30, y -5, 64x90: forward t = ((-24 + 30) s, (-5 + 90 - (0 + 80)) s) = (6, 5) at s = 1 and (9 + 0.25, 7.5 + 0.25)
    // at s = 1.5; the inverse at s = 1.5 is (-6 - 0.25 / 1.5, -5 - 0.25 / 1.5) at scale 1 / 1.5.
    const handStage = { x: -24, y: 0, width: 48, height: 80 };
    const handVp = (scale: number) => ({ x: -30, y: -5, width: 64, height: 90, scale, pixelWidth: 96, pixelHeight: 135 });
    const f32 = Math.fround;
    const at1 = rigToFrameMap(handStage, 80, handVp(1));
    const at1Ref = rigToFrameMap(handStage, 80, handVp(1), false);
    const inv1 = frameToRigMap(handStage, 80, handVp(1));
    const at15 = rigToFrameMap(handStage, 80, handVp(1.5));
    const inv15 = frameToRigMap(handStage, 80, handVp(1.5));
    // forward then inverse at a few frame indices: u = inv(x), x' = fwd(u) must be x within float32.
    const back = [0, 17.5, 95].map((x) => at15.sx * (inv15.sx * x + inv15.tx) + at15.tx - x);
    say(
      'CK103_AT_FRAME_SCALE_ONE_THE_MAPS_ARE_THE_REFERENCE_S_TO_THE_BIT_AND_ABOVE_IT_CARRY_THE_HAND_COMPUTED_TERM',
      JSON.stringify(at1) === JSON.stringify(at1Ref) &&
        JSON.stringify(at1) === JSON.stringify({ sx: 1, sy: 1, tx: 6, ty: 5 }) &&
        JSON.stringify(inv1) === JSON.stringify({ sx: 1, sy: 1, tx: -6, ty: -5 }) &&
        JSON.stringify(at15) === JSON.stringify({ sx: 1.5, sy: 1.5, tx: 9.25, ty: 7.75 }) &&
        JSON.stringify(inv15) === JSON.stringify({ sx: f32(1 / 1.5), sy: f32(1 / 1.5), tx: f32(-6 - 0.25 / 1.5), ty: f32(-5 - 0.25 / 1.5) }) &&
        back.every((d) => Math.abs(d) < 1e-5),
      `s = 1: ${JSON.stringify(at1)} (the reference's ${JSON.stringify(at1Ref)}), inverse ${JSON.stringify(inv1)}; s = 1.5: ${JSON.stringify(at15)}, inverse ${JSON.stringify(inv15)}; forward after inverse at frame x 0, 17.5, 95 off by ${back.map((d) => d.toExponential(2)).join(', ')}`,
      "issue #209 item 3: the reference implementation, and ORACLE_check.md's figures, are matched at s = 1 only, so at s = 1 the new map must be the old one bit for bit — the positive control of the byte contract wherever a still renders at exactly 1 — and above it each map must carry the term computed by hand, the inverse the source line warps by undoing the forward one the seam warps by",
    );

    // --keep-stills: the files with the flag, none without (CK01's plain run), and the kept frames.json is the grid the seam read.
    const keptFiles = existsSync(join(padOut, STILL_DIR)) ? readdirSync(join(padOut, STILL_DIR)) : [];
    const twiceKeep = runCli(['check', '--rig', rig, '--out', join(dir, 'out-keep-twice'), '--keep-stills', '--keep-stills']);
    say(
      'CK104_KEEP_STILLS_LEAVES_THE_SETUP_POSE_STILL_AND_ITS_FRAMES_JSON_AND_A_PLAIN_RUN_LEAVES_NOTHING',
      kept !== null &&
        keptFiles.includes('frames.json') &&
        kept.frames.length > 0 &&
        kept.viewport.pixelWidth === kept.frames[0].image.width &&
        pad.out.includes(join(padOut, STILL_DIR)) &&
        !existsSync(join(out, STILL_DIR)) &&
        !ok.out.includes(STILL_DIR) &&
        !existsSync(join(padOut, '_still')) &&
        twiceKeep.status === 2 &&
        twiceKeep.out.includes('--keep-stills is given twice'),
      `with the flag: ${STILL_DIR}/ holds ${keptFiles.join(', ') || 'nothing'}; ${kept === null ? 'no frame set' : `${kept.frames.length} frame(s) on ${kept.viewport.pixelWidth}x${kept.viewport.pixelHeight}, scale ${kept.viewport.scale}`}; the wrote line ${pad.out.includes(join(padOut, STILL_DIR)) ? 'names it' : 'DOES NOT name it'}; CK01's plain run: ${existsSync(join(out, STILL_DIR)) ? 'WROTE it' : 'none'}; given twice: exit ${twiceKeep.status}`,
      "issue #209 item 4: a reader comparing against the tool's own frame needs that frame and the viewport it was mapped by, not a reconstruction from the seam pictures; the request is the only door to them, so a run not asked leaves its out directory as before, and a doubled switch is a usage error",
    );

    // Issue #216: the seam bar's count is in rig pixels, the frame count over s², so it reads one rig the same at every
    // frame scale. The fixture's stack on a 72-wide canvas 87, 130 and 173 tall: rig-c fits the same figure (CK101's)
    // and check asks for the canvas's longest side, so the still renders at s ~ 1.0, 1.5 and 2.0.
    const SCALED = [87, 130, 173] as const;
    interface ScaledRun { h: number; status: number; out: string; fig: Record<string, unknown> | null }
    const scaledRun = (tag: string, h: number, plant: (rigDir: string) => void): ScaledRun => {
      const d = join(dir, `${tag}-${h}`);
      writeCheckRig(d, { canvas: { w: PAD.w, h } });
      plant(d);
      const r = runCli(['check', '--rig', d, '--out', join(d, 'out')]);
      return { h, status: r.status, out: r.out, fig: readJsonFile(join(d, 'out', 'check.json')) };
    };
    const num = (fig: Record<string, unknown> | null, k: string): number => (typeof fig?.[k] === 'number' ? (fig[k] as number) : NaN);
    const rigPxOf = (r: ScaledRun): number => seamRigPx(num(r.fig, 'seam_px_over_40'), num(r.fig, 'seam_frame_scale'));
    const showRun = (r: ScaledRun): string =>
      `canvas h ${r.h}: exit ${r.status}, s ${String(r.fig?.seam_frame_scale)}, mean ${String(r.fig?.seam_mean)}, ${String(r.fig?.seam_px_over_40)} frame px over 40 = ${rigPxOf(r).toFixed(2)} rig px`;
    // The planted seam: parts/'s copy of the back part moved 2 px right inside its box (CK04 moves it 3), images/ as drawn.
    const seamed = SCALED.map((h) =>
      scaledRun('seam2', h, (d) => writeFileSync(join(d, 'parts', `${CHECK_PARTS[0].name}.png`), encodePngBytes(shiftRight(checkPartRaster(CHECK_PARTS[0]), 2)))),
    );
    const seamedRig = seamed.map(rigPxOf);
    const seamedFrame = seamed.map((r) => num(r.fig, 'seam_px_over_40'));
    say(
      'CK105_A_PLANTED_TWO_PIXEL_SEAM_IS_CANONICALLY_IDENTICAL_WHILE_FITTED_DIAGNOSTIC_SCALES_CHANGE',
      seamed.every((r) => r.status === 1 && failLine(r.out, 'CHECK_SEAM_WITHIN_BAR') !== null && barsNotMet(r.fig ?? {}).includes('seam')) &&
        seamed.every((r) => (failLine(r.out, 'CHECK_SEAM_WITHIN_BAR') ?? '').includes(`${seamRigPxText(num(r.fig, 'seam_px_over_40'), num(r.fig, 'seam_frame_scale'))} rig px (the count / s²)`)) &&
        seamedRig.every((x) => x > SEAM_PX_BAR) &&
        seamed.every(r => num(r.fig, 'seam_frame_scale') === 1) &&
        seamedRig.every(x => x === seamedRig[0]) && seamedFrame.every(x => x === seamedFrame[0]) &&
        seamed.every((r, i) => Math.abs(((r.fig?.seam_scope as { auto_frame_raw?: { frame_scale: number } })?.auto_frame_raw?.frame_scale ?? NaN) - [1, 1.5, 2][i]) < 0.05),
      seamed.map(showRun).join('; '),
      "issue #216 item 2: a real seam has an area on the rig, so the frame counts it s² times over — the bar in rig pixels must read it red at every scale and read it as the same seam (the three rig-pixel figures within a quarter of each other, while the frame count grows by more than three from s ~ 1 to s ~ 2, the s² the form divides out). On the public sample a part moved 2 rig px read 400, 891 and 1,560 frame px over 40 at s = 1.0, 1.5 and 2.0 and 400, 396 and 390 rig px [measured for issue #216, a scratch run]",
    );

    // The aligned stack (CK01's, CK101's at s ~ 1.5) and a 6x6 colour patch planted in parts/'s back part: both green at
    // all three scales. The patch is the consumer's case — at s ~ 2 its frame count passes the reference's bar of 50
    // frame px, while what it covers on the rig is the 6x6 block and the one rig pixel round it a bilinear sample
    // reaches, 7x7 = 49 rig px at most, under 50 whatever the scale.
    const aligned = SCALED.map((h) => scaledRun('aligned', h, () => undefined));
    const patched = SCALED.map((h) =>
      scaledRun('patch6', h, (d) => {
        const r0 = checkPartRaster(CHECK_PARTS[0]);
        // local (6..11, 8..13): opaque, left of the front part (which starts at rig x 18), red lowered by 100
        for (let y = 8; y < 14; y++) for (let x = 6; x < 12; x++) r0.data[(y * r0.width + x) * 4] -= 100;
        writeFileSync(join(d, 'parts', `${CHECK_PARTS[0].name}.png`), encodePngBytes(r0));
      }),
    );
    const generatedCheckPath = join(dir, 'aligned-87', 'out', 'check.json');
    const generatedCheck = readFileSync(generatedCheckPath, 'utf8');
    const generatedVerdict = seamExampleFaults('examples/generated/expected/check.json', generatedCheck);
    const staleVerdict = seamExampleFaults('examples/generated/expected/check.json', generatedCheck.replace('"seam_frame_scale"', '"seam_frame_scale_before"'));
    say(
      'CK106_ALIGNED_AND_PATCH_COUNTS_ARE_CANONICALLY_IDENTICAL_AND_THE_FITTED_FRAME_MUTANT_STILL_FAILS',
      generatedVerdict.length === 0 && staleVerdict.length === 1 && /^examples\/generated\/expected\/check\.json:\d+ /.test(staleVerdict[0]) &&
      [...aligned, ...patched].every((r) => r.status === 0 && r.fig?.PASS === true && barsNotMet(r.fig).length === 0) &&
        aligned.every((r) => num(r.fig, 'seam_px_over_40') === 0) &&
        patched.every((r) => rigPxOf(r) > 0 && rigPxOf(r) <= 49) &&
        patched.every(r => num(r.fig, 'seam_frame_scale') === 1) &&
        patched.every(r => num(r.fig, 'seam_px_over_40') === num(patched[0].fig, 'seam_px_over_40')) &&
        barsNotMet({ ...(patched[2].fig ?? {}), seam_mean: 0, seam_px_over_40: (patched[2].fig?.seam_scope as { auto_frame_raw?: { px_over_40: number } })?.auto_frame_raw?.px_over_40, seam_frame_scale: undefined }).includes('seam'),
      `canonical scale1/count equality; generated check faults ${generatedVerdict.length}; stale scale field -> ${staleVerdict.join('; ')}; aligned: ${aligned.map(showRun).join('; ')} | patch: ${patched.map(showRun).join('; ')}; the patch at s ~ 2 read by the frame count (check.json without seam_frame_scale): bars not met ${JSON.stringify(barsNotMet({ ...(patched[2].fig ?? {}), seam_frame_scale: undefined }))}`,
      "issue #216's consumer reading: a correct rig drawn small on its stage (s = 1.59) passed with a margin of 0 — 50 frame px against the bar of 50 — because the frame holds s² pixels per rig pixel. The patch is the planted negative of the frame count: green under the bar in rig pixels at every scale, red at s ~ 2 when the same check.json is read the way a file written before this field is (barsNotMet without seam_frame_scale, the frame count). On the fixture the patch read 19, 52 and 86 frame px at s ~ 1.0, 1.5 and 2.0, about 19 to 23 rig px [observed, the prototype of this control]",
    );

    // #716: support membership is fixed before RGB error is observed. The two
    // full-canvas source drawings contribute to every one of these 12 samples.
    const populationViewport716 = { x: 0, y: 0, width: 4, height: 3, scale: 1, pixelWidth: 4, pixelHeight: 3 };
    const populationStage716 = { x: 0, y: 0, width: 4, height: 3 };
    const populationArt716 = newRaster(4, 3);
    for (let q = 0; q < 12; q++) populationArt716.data.set([80, 60, 40, 255], q * 4);
    const populationParts716 = ['back', 'front'].map(name => ({ name, from: `full:${name}`, x: 0, y: 0, image: populationArt716 }));
    const zeroPopulation716 = createSeamPopulation(populationParts716, [4, 3], populationViewport716);
    const zeroFigures716 = seamFigures(populationArt716, populationArt716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, zeroPopulation716.observe);
    const measuredZero716 = zeroPopulation716.finish();
    say('CK716_ZERO_ERROR_RETAINS_THE_ACTUALLY_MEASURED_REFERENCE_PAIR',
      zeroFigures716.over40 === 0 && zeroPopulation716.rows(zeroFigures716).length === 0 &&
      measuredZero716.measured_sample_px === 12 && measuredZero716.pair_count === 1 &&
      JSON.stringify(withoutCheckRows(measuredZero716.pairs)) === JSON.stringify([{ parts: ['back', 'front'], whole_sample_px: 12, scope_sample_px: 12, inherited_sample_px: 0 }]) &&
      measuredZero716.single_art.length === 0 && measuredZero716.no_reference_art.whole_sample_px === 0,
      JSON.stringify({ residual: zeroFigures716.over40, population: measuredZero716 }),
      'two opaque full-canvas 4x3 source drawings give one reference contributor pair on all 12 included samples even when no RGB error exceeds40; residual rows stay empty, with no zero-hit picture or box');
    const singlePopulation716 = createSeamPopulation(populationParts716.slice(0, 1), [4, 3], populationViewport716);
    const emptyPopulation716 = createSeamPopulation([], [4, 3], populationViewport716);
    seamFigures(populationArt716, populationArt716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, singlePopulation716.observe);
    seamFigures(populationArt716, populationArt716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, emptyPopulation716.observe);
    const singleReading716 = singlePopulation716.finish(), emptyReading716 = emptyPopulation716.finish();
    say('CK716_NO_PAIR_SINGLE_ART_AND_NO_REFERENCE_ART_ARE_DISTINCT_POPULATIONS',
      singleReading716.pair_count === 0 && singleReading716.single_art.length === 1 &&
      singleReading716.single_art[0].part === 'back' && singleReading716.single_art[0].whole_sample_px === 12 &&
      emptyReading716.pair_count === 0 && emptyReading716.single_art.length === 0 && emptyReading716.no_reference_art.whole_sample_px === 12 &&
      JSON.stringify(singleReading716) !== JSON.stringify(measuredZero716) && JSON.stringify(emptyReading716) !== JSON.stringify(singleReading716),
      JSON.stringify({ single: singleReading716, noReferenceArt: emptyReading716 }),
      'these are attribution-census helper inputs, not a fake empty built rig; actual missing parts retain CK56 named SKIP and no seam_scope. Neither a single part nor background invents a genuine two-part pair');
    const errorFrame716 = newRaster(4, 3); errorFrame716.data.set(populationArt716.data);
    for (let q = 0; q < 12; q++) errorFrame716.data[q * 4] += 100;
    const scopeMask716 = new Uint8Array(12); scopeMask716.fill(1, 0, 4);
    const errorPopulation716 = createSeamPopulation(populationParts716, [4, 3], populationViewport716);
    const splitPopulation716 = createSeamPopulation(populationParts716, [4, 3], populationViewport716, scopeMask716);
    const errorFigures716 = seamFigures(populationArt716, errorFrame716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, errorPopulation716.observe);
    seamFigures(populationArt716, errorFrame716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, splitPopulation716.observe);
    const errorReading716 = errorPopulation716.finish(), splitReading716 = splitPopulation716.finish();
    say('CK716_POPULATION_PRECEDES_RGB_THRESHOLD_AND_PARTITIONS_EXISTING_SCOPE',
      errorFigures716.over40 === 12 && JSON.stringify(errorReading716) === JSON.stringify(measuredZero716) &&
      splitReading716.pair_count === 1 && splitReading716.pairs[0].whole_sample_px === 12 &&
      splitReading716.pairs[0].scope_sample_px === 4 && splitReading716.pairs[0].inherited_sample_px === 8 &&
      JSON.stringify(errorPopulation716.rows(errorFigures716).map(x => x.row)) === JSON.stringify(seamPairRows(errorFigures716, populationParts716, [4, 3], populationViewport716).map(x => x.row)),
      JSON.stringify({ error: errorFigures716.over40, whole: errorReading716, split: splitReading716 }),
      'the RGB-only defect changes every sample by100 but cannot change observed reference membership; the independent four-cell mask partitions whole12 into scope4 and inherited8, never another denominator or allowance');
    const dot716 = newRaster(1, 1); dot716.data.set([80, 60, 40, 255]);
    const separatedParts716 = ['back', 'front', 'marker'].map((name, i) => ({ name, from: `full:${name}`, x: i === 2 ? 3 : 0, y: 0, image: dot716 }));
    const separatedPopulation716 = createSeamPopulation(separatedParts716, [4, 3], populationViewport716);
    seamFigures(populationArt716, populationArt716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, separatedPopulation716.observe);
    const separatedReading716 = separatedPopulation716.finish();
    const populationTotal716 = (p: ReturnType<typeof zeroPopulation716.finish>) =>
      p.pairs.reduce((n, row) => n + row.whole_sample_px, 0) + p.single_art.reduce((n, row) => n + row.whole_sample_px, 0) + p.no_reference_art.whole_sample_px;
    say('CK716_ONLY_OBSERVED_REFERENCE_PAIRS_EXIST_AND_BUCKETS_PARTITION_THE_SAMPLES',
      separatedReading716.pair_count === 1 && separatedReading716.pairs[0].parts.join('|') === 'back|front' && separatedReading716.pairs[0].whole_sample_px === 1 &&
      separatedReading716.single_art.length === 1 && separatedReading716.single_art[0].part === 'marker' && separatedReading716.single_art[0].whole_sample_px === 2 &&
      separatedReading716.no_reference_art.whole_sample_px === 9 &&
      [measuredZero716, singleReading716, emptyReading716, splitReading716, separatedReading716].every(p => populationTotal716(p) === p.measured_sample_px),
      JSON.stringify(separatedReading716),
      'the shared source texel0 contributes only to sample0; marker texel3 contributes to samples2 and3. No 2x2 footprint can see both, so no guessed front/marker or back/marker pair exists; all12 samples still belong to exactly one typed bucket');
    const faint716 = newRaster(1, 1); faint716.data.set([80, 60, 40, 1]);
    const faintPopulation716 = createSeamPopulation(['back', 'front'].map(name => ({ name, from: `full:${name}`, x: 0, y: 0, image: faint716 })), [4, 3], populationViewport716);
    seamFigures(populationArt716, populationArt716, populationStage716, populationViewport716, [0, 0, 0, 255], undefined, false, undefined, true, faintPopulation716.observe);
    say('CK716_REFERENCE_MEMBERSHIP_KEEPS_ALPHA_ABOVE_ZERO_NOT_THE_DRAWN_ALPHA_THRESHOLD',
      faintPopulation716.finish().pair_count === 1 && faintPopulation716.finish().pairs[0].whole_sample_px === 1 &&
      faintPopulation716.finish().no_reference_art.whole_sample_px === 11,
      JSON.stringify(faintPopulation716.finish()),
      'the two source texels have alpha1, so the existing reference attribution sees both at sample0; this census does not substitute the renderer DRAWN alpha threshold');

    // #705: fix support and expectations before reading a candidate render. IDs below
    // denote exact ordered contributor stacks, not residual colours or set names.
    const support705 = (reference: number[], posed = reference, depth = 2): SeamSupport => ({
      reference: Int32Array.from(reference), posed: Int32Array.from(posed),
      referenceDepth: Uint8Array.from(reference, () => depth), posedDepth: Uint8Array.from(posed, () => depth),
    });
    const base705 = support705([1, 1, 1, 1]);
    const unchanged705 = seamEffectSelection(base705, support705([1, 1, 1, 1]));
    const changed705 = seamEffectSelection(base705, support705([1, 2, 1, 1]));
    const posed705 = seamEffectSelection(base705, support705([1, 1, 1, 1], [1, 1, 3, 1]));
    const singleton705 = seamEffectSelection(base705, support705([1, 1, 1, 1], undefined, 1));
    const unavailable705 = seamEffectSelection(base705, { ...base705, unavailable: { code: 'SOURCE_ATTACHMENT_MISSING', slot: 'drawing', attachment: 'missing' } });
    say('CK705_AFFECTS_ARE_REFERENCE_AND_POSED_STACK_DEPENDENCIES_NOT_SET_NAMES_OR_RESIDUALS',
      [...unchanged705.mask].every(x => x === 0) && JSON.stringify([...changed705.mask]) === '[0,1,0,0]' &&
      JSON.stringify([...posed705.mask]) === '[0,0,1,0]' && [...singleton705.mask, ...unavailable705.mask].every(x => x === 1) &&
      unchanged705.reasons.inherited === 4 && unavailable705.reasons.unavailable === 4,
      JSON.stringify([unchanged705.reasons, changed705.reasons, posed705.reasons, singleton705.reasons, unavailable705.reasons]),
      'replacement/hide/front/gather changes the reference stack; posed descendants/order/third occluders change the actual draw stack; singleton/no-art and unreadable support remain conservative, never silently zero');
    // A 5 by 3 grid with isolated changes on each edge and overlapping causes at the last pixel.
    const before1842 = support705(Array(15).fill(1));
    const after1842 = support705(Array(15).fill(1));
    before1842.referenceDepth[2] = 1;
    after1842.referenceDepth[5] = 0;
    after1842.posed[9] = 2;
    after1842.reference[12] = 2;
    after1842.reference[14] = after1842.posed[14] = 2;
    after1842.referenceDepth[9] = after1842.referenceDepth[14] = 1;
    const mixed1842 = seamEffectSelection(before1842, after1842);
    const blocked1842 = seamEffectSelection(before1842, { ...after1842, unavailable: { code: 'SOURCE_ATTACHMENT_MISSING', slot: 'drawing', attachment: 'missing' } });
    say('CK1842_SEAM_EFFECT_GRID_PRESERVES_EDGE_CELLS_AND_REASON_PRIORITY',
      isDeepStrictEqual([...mixed1842.mask], [0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 1]) &&
      isDeepStrictEqual([...mixed1842.cellReasons], [4, 4, 2, 4, 4, 2, 4, 4, 4, 1, 4, 4, 0, 4, 0]) &&
      isDeepStrictEqual(mixed1842.reasons, { reference_changed: 2, posed_changed: 1, no_art_or_singleton: 2, unavailable: 0, inherited: 10 }) &&
      blocked1842.mask.every(x => x === 1) && blocked1842.cellReasons.every(x => x === 3) &&
      isDeepStrictEqual(blocked1842.reasons, { reference_changed: 0, posed_changed: 0, no_art_or_singleton: 0, unavailable: 15, inherited: 0 }),
      JSON.stringify([mixed1842, blocked1842]),
      'Missing support overrides all cells. Otherwise reference wins over pose, pose over shallow support, and only inherited cells leave the mask clear.');
    const composite705 = newRaster(20, 10);
    const render705 = newRaster(20, 10);
    for (let q = 0; q < 200; q++) { composite705.data[q * 4 + 3] = 255; render705.data[q * 4 + 3] = 255; }
    // One affected cell differs by 40, at the threshold, plus 100 inherited
    // cells differing by 255. Affected mean = 40/200, NOT 40/1 or 25500/200.
    render705.data[0] = 40;
    for (let q = 100; q < 200; q++) render705.data[q * 4] = 255;
    const mask705 = new Uint8Array(200); mask705[0] = 1;
    const vp705 = { x: 0, y: 0, width: 20, height: 10, scale: 1, pixelWidth: 20, pixelHeight: 10 };
    const stage705 = { x: 0, y: 0, width: 20, height: 10 };
    const affected705 = seamFigures(composite705, render705, stage705, vp705, [0, 0, 0, 0], undefined, false, mask705);
    const whole705 = seamFigures(composite705, render705, stage705, vp705, [0, 0, 0, 0]);
    const meanOnly705 = newRaster(20, 10); for (let q = 0; q < 200; q++) meanOnly705.data.set([2, 0, 0, 255], q * 4);
    const mean705 = seamFigures(composite705, meanOnly705, stage705, vp705, [0, 0, 0, 0], undefined, false, new Uint8Array(200).fill(1));
    const bar705 = (mean: number, count: number) => barsNotMet({ gate_spine_html_green: true, seam_mean: mean, seam_px_over_40: count, seam_frame_scale: 1 }).includes('seam');
    // A=20000: 25 cells on a/b plus 26 on c/d, each at |d|100. The
    // mean .255 is below1, so only the aggregate51 (not either pair) fails.
    const aggregateReference705 = newRaster(200, 100), aggregateFrame705 = newRaster(200, 100);
    for (let q = 0; q < 20000; q++) { aggregateReference705.data[q * 4 + 3] = 255; aggregateFrame705.data[q * 4 + 3] = 255; }
    for (const offset of [0, 100]) for (let y = 5; y < 10; y++) for (let x = 5; x < 10; x++) aggregateFrame705.data[(y * 200 + x + offset) * 4] = 100;
    aggregateFrame705.data[(10 * 200 + 105) * 4] = 100;
    const aggregateViewport705 = { x: 0, y: 0, width: 200, height: 100, scale: 1, pixelWidth: 200, pixelHeight: 100 };
    const aggregate705 = seamFigures(aggregateReference705, aggregateFrame705, { x: 0, y: 0, width: 200, height: 100 }, aggregateViewport705, [0, 0, 0, 255]);
    const pairArt705 = newRaster(100, 100); for (let q = 0; q < 10000; q++) pairArt705.data[q * 4 + 3] = 255;
    const aggregatePairs705 = seamPairRows(aggregate705, ['a', 'b', 'c', 'd'].map((name, i) => ({ name, from: `full:${name}`, x: i < 2 ? 0 : 100, y: 0, image: pairArt705 })), [200, 100], aggregateViewport705);

    say('CK706_FIXED_DENOMINATOR_MEAN_ONLY_AND_ONE_AGGREGATE_ALLOWANCE_PRESERVE_BASE_FAILURE',
      affected705.mean === 0.2 && affected705.over40 === 0 && whole705.over40 === 100 && mean705.mean === 2 && mean705.over40 === 0 &&
      bar705(mean705.mean, mean705.over40) && !bar705(1, 50) && bar705(1.001, 50) &&
      aggregate705.mean === 0.255 && aggregate705.over40 === 51 && aggregatePairs705.length === 2 &&
      JSON.stringify(aggregatePairs705.map(p => p.row.px_over_40)) === '[26,25]' && bar705(aggregate705.mean, aggregate705.over40) &&
      barsNotMet({ gate_spine_html_green: true, seam_mean: 0, seam_px_over_40: 51, seam_frame_scale: 1, sets: { unchanged: { seam_mean: 0, seam_px_over_40: 0, seam_frame_scale: 1 } } }).includes('seam'),
      `affected ${affected705.mean}/${affected705.over40}; whole ${whole705.mean}/${whole705.over40}; mean-only ${mean705.mean}/${mean705.over40}; aggregate ${aggregate705.mean}/${aggregate705.over40}, pairs ${aggregatePairs705.map(p => p.row.px_over_40).join("+")}`,
      'A=200 for both readings; a 40-level residual is in the mean even though not over40; 25+26 exceeds the one allowance50 although neither pair does; an alternate never clears a base failure');
    const pin705 = { spec: 'rigc-frames/1', pinned: { by: '--viewport', outside: [] } };
    const pinFaults705: string[] = [];
    for (const [label, pin, vp] of [
      ['outside', { pinned: { by: '--viewport', outside: [{ slot: 'edge', frames: [0] }] } }, vp705],
      ['missing', {}, vp705], ['phase', pin705, { ...vp705, x: 0.5 }],
    ] as const) {
      try { seamCanonicalViewport(stage705, vp, pin); } catch (e) { pinFaults705.push(`${label}:${String(e)}`); }
    }
    const oddStage705 = { x: -2.5, y: 0, width: 5, height: 5 };
    const oddUnion705 = seamUnionViewport(oddStage705, [{ state: 'base', bounds: { minX: -3, minY: -0.25, maxX: 4, maxY: 5.25 } }]);
    const unionFaults705 = [
      () => seamStateBounds(join(dir, 'missing-union-candidate'), 'unavailable'),
      () => seamUnionViewport(stage705, []),
      () => seamUnionViewport(stage705, [{ state: 'invalid', bounds: { minX: NaN, minY: 0, maxX: 1, maxY: 1 } }]),
      () => seamUnionViewport(stage705, [{ state: 'huge', bounds: { minX: 0, minY: 0, maxX: 100000, maxY: 100000 } }]),
    ].map(read => { try { read(); return ''; } catch (error) { return String(error); } });
    say('CK707_COMMON_UNION_KEEPS_SOURCE_PHASE_AND_REFUSES_UNAVAILABLE_OR_OVERSIZED_BOUNDS',
      seamCanonicalViewport(stage705, vp705, pin705).scale === 1 &&
      seamCanonicalViewport({ ...stage705, x: 0.25 }, { ...vp705, x: 0.25 }, pin705).x === 0.25 &&
      pinFaults705.length === 3 && pinFaults705.every(x => x.includes('CHECK_SEAM_DOMAIN')) &&
      JSON.stringify(oddUnion705) === JSON.stringify({ x: -3.5, y: -1, width: 8, height: 7, scale: 1, pixelWidth: 8, pixelHeight: 7 }) &&
      unionFaults705.every(x => x.includes('CHECK_SEAM_DOMAIN')),
      JSON.stringify({ pinFaults: pinFaults705, oddUnion: oddUnion705, unionFaults: unionFaults705 }),
      'snap relative to authored origin, including odd-width half phase; only a complete fixed union passes outside metadata. Missing/nonfinite/oversized reads refuse before a union raster is allocated.');

    // Independent full-U numerator: two outside cells at level255 contribute
    // 510/A20=25.5 and count2; scene excludes them, while its original A2
    // counts the unchanged interior sample. No enlarged-canvas denominator.
    const unionReference705 = newRaster(5, 4), unionFrame705 = newRaster(7, 4);
    for (let q = 0; q < 20; q++) unionReference705.data[q * 4 + 3] = 255;
    for (let q = 0; q < 28; q++) unionFrame705.data[q * 4 + 3] = 255;
    for (const x of [5, 6]) unionFrame705.data[x * 4] = 255;
    const unionViewport705 = { x: 0, y: 0, width: 7, height: 4, scale: 1, pixelWidth: 7, pixelHeight: 4 };
    const unionStage705 = { x: 0, y: 0, width: 5, height: 4 };
    const unionParts716 = ['back', 'front'].map(name => ({ name, from: `full:${name}`, x: 0, y: 0, image: unionReference705 }));
    const unionPopulation716 = createSeamPopulation(unionParts716, [5, 4], unionViewport705);
    const scenePopulation716 = createSeamPopulation(unionParts716, [5, 4], unionViewport705);
    const fullUnion705 = seamFigures(unionReference705, unionFrame705, unionStage705, unionViewport705, [0, 0, 0, 255], undefined, false, undefined, true, unionPopulation716.observe);
    const sceneUnion705 = seamFigures(unionReference705, unionFrame705, unionStage705, unionViewport705, [0, 0, 0, 255], undefined, true, undefined, true, scenePopulation716.observe);
    say('CK714_UNION_OUTSIDE_RESIDUAL_COUNTS_WITH_FIXED_A_AND_SCENE_EXCLUDES_OUTSIDE',
      fullUnion705.denominator === 20 && fullUnion705.mean === 25.5 && fullUnion705.over40 === 2 && bar705(fullUnion705.mean, fullUnion705.over40) &&
      sceneUnion705.denominator === 2 && sceneUnion705.mean === 0 && sceneUnion705.over40 === 0,
      JSON.stringify({ full: fullUnion705, scene: sceneUnion705 }),
      'RGB construction before renderer observations: non-scene sum510 divided by authored20, never union28; a 5x4 scene retains exactly the original2 interior cells and excludes original border and outside cells.');
    const unionReading716 = unionPopulation716.finish(), sceneReading716 = scenePopulation716.finish();
    say('CK716_POPULATION_COUNTS_INCLUDED_UNION_OR_SCENE_SAMPLES_NOT_THE_FIXED_MEAN_DENOMINATOR',
      unionReading716.measured_sample_px === 28 && unionReading716.pairs[0].whole_sample_px === 20 && unionReading716.no_reference_art.whole_sample_px === 8 &&
      sceneReading716.measured_sample_px === 2 && sceneReading716.pairs[0].whole_sample_px === 2 && sceneReading716.no_reference_art.whole_sample_px === 0 &&
      populationTotal716(unionReading716) === 28 && populationTotal716(sceneReading716) === 2 &&
      fullUnion705.denominator === 20 && sceneUnion705.denominator === 2,
      JSON.stringify({ full: unionReading716, scene: sceneReading716 }),
      'the unchanged #705 calls include28 non-scene union cells but only2 original scene-interior cells; the non-scene mean still divides by authored20, so this support count is not a replacement denominator');

    // #705 semantic identity: two differently packed representations carry
    // exactly the same source attachment, own art, posed vertices and colour.
    const sourceMapping705 = { type: 'mesh', image: 'own.png', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], weights: [[{ bone: 'b', x: 0, y: 0, weight: 1 }]] };
    const semantic705 = { slot: 'slot', attachment: 'drawing', source: sourceMapping705,
      image: { width: 2, height: 2, rgba_sha256: 'own RGBA content' }, vertices: [0, 0, 2, 0, 2, 2], color: [1, 1, 1, 1] };
    const layoutA705 = { ...semantic705, atlas: { page: 'page-a', uv: [0, 0, 0.5, 0.5], globalPageHash: 'unrelated-page-bytes-A', globalIndex: 0 } };
    const layoutB705 = { ...semantic705, source: { weights: sourceMapping705.weights, triangles: sourceMapping705.triangles, uvs: sourceMapping705.uvs, image: 'same-bytes/own.png', type: 'mesh' }, atlas: { page: 'page-b', uv: [0.5, 0.5, 1, 1], globalPageHash: 'unrelated-page-bytes-B', globalIndex: 99 } };
    const semanticToken705 = seamDrawingSignature(layoutA705);
    const binding705 = { skins: { default: { slot: { placeholder: { ...sourceMapping705, name: 'drawing' } } } } };
    const bound705 = seamSourceAttachment(binding705, 'slot', 'drawing');
    const bindingErrors705: string[] = [];
    for (const input of [
      { rig: binding705, slot: 'slot', attachment: 'missing' },
      { rig: { skins: { default: { slot: { a: { ...sourceMapping705, name: 'drawing' }, b: { ...sourceMapping705, name: 'drawing' } } } } }, slot: 'slot', attachment: 'drawing' },
      { rig: { skins: { default: { slot: { drawing: { ...sourceMapping705, sequence: {} } } } } }, slot: 'slot', attachment: 'drawing' },
    ]) { try { seamSourceAttachment(input.rig, input.slot, input.attachment); } catch (error) { bindingErrors705.push(String(error)); } }

    const semanticNegatives705 = [
      { ...semantic705, image: { ...semantic705.image, rgba_sha256: 'changed OWN art' } },
      { ...semantic705, vertices: [0, 0, 3, 0, 2, 2] },
      { ...semantic705, color: [1, 1, 1, 0.5] },
      { ...semantic705, source: { ...sourceMapping705, uvs: [0, 0, 0, 1, 1, 1] } },
      { ...semantic705, source: { ...sourceMapping705, triangles: [0, 2, 1] } },
      { ...semantic705, source: { ...sourceMapping705, weights: [[{ bone: 'other', x: 0, y: 0, weight: 1 }]] } },
    ];
    say('CK710_PACKING_REPRESENTATION_IS_NOT_A_DRAWING_CHANGE_BUT_SOURCE_MAPPING_IS',
      bound705.image === 'own.png' && bindingErrors705.length === 3 &&
      ['SOURCE_ATTACHMENT_MISSING', 'SOURCE_ATTACHMENT_AMBIGUOUS', 'SOURCE_MAPPING_UNSUPPORTED'].every((code, i) => bindingErrors705[i].includes(code)) &&
      semanticToken705 === seamDrawingSignature(layoutB705) && semanticNegatives705.every(input => seamDrawingSignature(input) !== semanticToken705),
      JSON.stringify({ repackedInherited: semanticToken705 === seamDrawingSignature(layoutB705), ownArtWorldColorUvTriangleWeightNegatives: semanticNegatives705.map(input => seamDrawingSignature(input) !== semanticToken705) }),
      'the exact helper used by the actual rig/skin binding ignores only image-path/atlas representation and object-key order; own resolved pixels, actual vertices/colour and every source UV/topology/weight definition remain semantic. No per-pixel RGBA string is interned.');

    const { scopeHome705, failHome705, knownPatch705, edgeRgba705, outsideRgba705, sourceCrops705 } = writeSeamScope705Fixtures(dir);
    const scopeCalls705: string[][] = [];
    const live705 = rigcRunnerAt(suiteRigc(), spawnRigc);
    const tap705: RigcRunner = args => {
      const request = [...args];
      // runCheck has no public still-size flag. Its injected runner can request
      // a different fitted diagnostic size without changing canonical argv.
      if (request[0] === 'render' && request.includes('--animation') && request[request.indexOf('--animation') + 1] === 'still' && !request.includes('--viewport')) request[request.indexOf('--max') + 1] = '192';
      scopeCalls705.push(request); return live705(request);
    };
    const scopeResult705 = runCheck(scopeHome705, join(scopeHome705, 'out'), tap705, undefined, DEFAULT_PACK_MODE, undefined, undefined, true, true, undefined, true, undefined, undefined, undefined, undefined, true);
    const scopeFigures705 = scopeResult705.figures;
    const canonicalCalls705 = scopeCalls705.filter(args => args[0] === 'render' && args.includes('--viewport'));
    const canonicalBuiltOnce705 = canonicalCalls705.every(args => scopeCalls705.filter(call => call[0] === 'build' && call[call.indexOf('--out') + 1] === args[args.indexOf('--candidate') + 1]).length === 1);
    say('CK708_STOCK_SOURCE_GRID_SEAM_HAS_ONE_EXTRA_RENDER_PER_STATE_AND_NO_EXTRA_GATE',
      scopeFigures705.PASS && scopeFigures705.seam_frame_scale === 1 &&
      scopeFigures705.seam_scope?.auto_frame_raw.frame_scale !== scopeFigures705.seam_scope?.whole.frame_scale && canonicalCalls705.length === 3 && canonicalBuiltOnce705 &&
      Object.values(scopeFigures705.sets ?? {}).length === 2 && Object.values(scopeFigures705.sets ?? {}).every(row => row.PASS && row.seam_frame_scale === 1 && row.seam_scope?.unavailable === undefined && row.seam_scope?.mode === 'source-grid/affected-set' && (row.seam_scope.whole_pairs ?? []).every(pair => !('picture' in pair) && pair.frame_box.length === 4 && pair.rig_box.length === 4)) &&
      canonicalCalls705.every(args => args[args.indexOf('--viewport') + 1] === '-48,0,112,96' && args[args.indexOf('--max') + 1] === '112') &&
      existsSync(join(scopeHome705, 'out', STILL_DIR, 'frames.json')) && existsSync(join(scopeHome705, 'out', 'setup_still_auto', 'frames.json')),
      JSON.stringify({ PASS: scopeFigures705.PASS, canonicalRenders: canonicalCalls705.length, alreadyBuiltOnce: canonicalBuiltOnce705, sets: scopeFigures705.sets }),
      'the source scale/origin is independent of the disjoint third drawing extent; all regular gates still run, each pinned render reuses its already built candidate, and source/blink still keep their original auto-fitted path');
    const stockPopulations716 = [scopeFigures705.seam_scope?.population, ...Object.values(scopeFigures705.sets ?? {}).map(row => row.seam_scope?.population)];
    say('CK716_STOCK_ZERO_ERROR_STATES_RETAIN_THE_MEASURED_REFERENCE_POPULATION',
      scopeFigures705.seam_px_over_40 === 0 && stockPopulations716.length === 3 &&
      stockPopulations716.every(p => p !== undefined && p.pair_count === p.pairs.length && p.pair_count > 0 &&
        p.pairs.some(row => row.parts.join('|') === 'back|front' && row.whole_sample_px > 0) && populationTotal716(p) === p.measured_sample_px),
      JSON.stringify(stockPopulations716),
      'the unchanged CK708 actual stock engine run supplies base and two selected states; no new build/render. Source back/front support exists even when all threshold-error lists are empty');
    const edgeFrame705 = readFrameSet(join(scopeHome705, 'out', STILL_DIR)).frames[0].image;
    const edgeSidecar705 = JSON.parse(readFileSync(join(scopeHome705, 'out', STILL_DIR, 'frames.json'), 'utf8')) as { pinned: { by: string; outside: unknown[] } };
    const edgeRead705 = Array.from(edgeFrame705.data.subarray((46 * edgeFrame705.width + 95) * 4, (46 * edgeFrame705.width + 95) * 4 + 4));
    // The fixture constructor declares source right edges 98/100/112. Snap
    // official float32 world endpoints onto the same source-relative ceil grid
    // as seamUnionViewport; raw world floats need not be those integer edges.
    const sourceRightCells705 = (domain: NonNullable<typeof scopeFigures705.seam_scope>['domain'], state: string): number | undefined => {
      if (domain === undefined) return undefined;
      const maxX = domain.states.find(row => row.state === state)?.bounds?.maxX;
      return maxX === undefined ? undefined : Math.ceil(maxX - domain.authored.x);
    };
    const scopeRightCells705 = ['base', 'extent40', 'extent52'].map(state => sourceRightCells705(scopeFigures705.seam_scope?.domain, state));
    const [scopeBaseCells705, scope40Cells705, scope52Cells705] = scopeRightCells705;
    say('CK713_OPAQUE_EDGE_ART_IS_VISIBLE_ON_THE_PINNED_SOURCE_DOMAIN',
      scopeFigures705.PASS && scopeFigures705.seam_frame_scale === 1 && edgeFrame705.width === 112 &&
      scopeFigures705.seam_scope?.denominator_px === 96 * 96 &&
      scopeBaseCells705 === 98 && scope40Cells705 === 100 && scope52Cells705 === 112 &&
      scopeBaseCells705 < scope40Cells705 && scope40Cells705 < scope52Cells705 &&
      scopeFigures705.seam_scope.domain?.viewport.width === 112 &&
      edgeSidecar705.pinned.by === '--viewport' && edgeSidecar705.pinned.outside.length === 0 &&
      JSON.stringify(edgeRead705) === JSON.stringify(edgeRgba705) && readPng(join(scopeHome705, 'images', 'edge.png')).data[(1 * 5 + 2) * 4 + 3] === 255,
      JSON.stringify({ actualEdgeFrameWidth: edgeFrame705.width, actualBaseA: scopeFigures705.seam_scope?.denominator_px, sourceRightCells: scopeRightCells705, sourceTexel: [95, 46], sourceRgba: edgeRgba705, stockFrameRgba: edgeRead705, actualBoundsAndCommonU: scopeFigures705.seam_scope?.domain, pinned: edgeSidecar705.pinned }),
      'the existing CK708 stock run: transparent last two columns extend the actual quad outside authored96, base bounds reach98, while selected extent40/52 reach100/112 and grow common U to112 without denominator dilution; opaque95,46 remains exact. CK709 separately counts actual opaque outside art as error, not a clipped PASS.');

    const failedScope705 = runCheck(failHome705, join(failHome705, 'out'), live705, undefined, DEFAULT_PACK_MODE, undefined, undefined, true, true, undefined, true, undefined, undefined, undefined, undefined, true);
    const inheritedSets705 = ['extent40', 'extent52'].map(name => failedScope705.figures.sets?.[name]);
    const measuredBounds705 = failedScope705.figures.seam_scope?.domain;
    const failedRightCells705 = ['base', 'extent40', 'extent52'].map(state => sourceRightCells705(measuredBounds705, state));
    const [failedBaseCells705, failed40Cells705, failed52Cells705] = failedRightCells705;
    const basePair705 = failedScope705.figures.seam_scope?.whole_pairs?.find(pair => pair.parts.join('|') === 'back|front');
    const outsideSet705 = failedScope705.figures.sets?.outside;
    const outsideWhole705 = outsideSet705?.seam_scope?.whole_pairs ?? [];
    const outsideStill705 = readFrameSet(join(failHome705, 'out', STILL_DIR, 'outside'));
    const outsideFrame705 = outsideStill705.frames[0].image;
    const outsidePixel705 = Array.from(outsideFrame705.data.subarray((3 * outsideFrame705.width + 100) * 4, (3 * outsideFrame705.width + 100) * 4 + 4));
    const outsideContrast705 = Math.max(...outsideRgba705.slice(0, 3).map((value, channel) => Math.abs(value - outsideStill705.background[channel])));
    const baseSeamProblems705 = failedScope705.problems.filter(problem => problem.code === 'CHECK_SEAM_WITHIN_BAR' && problem.object.includes('(base, judged once)'));
    const samePair705 = (parts: readonly string[]): boolean => parts.join('|') === 'back|front';
    say('CK711_ACTUAL_BASE_FAILURE_IS_INHERITED_ONCE_BY_UNCHANGED_PAIRS',
      knownPatch705 === 8 * 8 && basePair705?.px_over_40 === knownPatch705 &&
      failedBaseCells705 === 98 && failed40Cells705 === 100 && failed52Cells705 === 112 &&
      failedBaseCells705 < failed40Cells705 && failed40Cells705 < failed52Cells705 &&
      measuredBounds705?.viewport.width === 112 && failedScope705.figures.PASS === false && failedScope705.figures.seam_px_over_40 !== null && failedScope705.figures.seam_px_over_40 >= knownPatch705 &&
      baseSeamProblems705.length === 1 && baseSeamProblems705[0].detail.includes('back') && baseSeamProblems705[0].detail.includes('front') &&
      inheritedSets705.every(row => row !== undefined && row.PASS && row.seam_px_over_40 === 0 && row.seam_scope !== undefined && row.seam_scope.unavailable === undefined && row.seam_scope.whole.px_over_40 >= knownPatch705 &&
        row.seam_scope.pairs?.some(pair => samePair705(pair.parts) && pair.whole_px_over_40 === knownPatch705 && pair.affected_px_over_40 === 0 && pair.inherited_px_over_40 === pair.whole_px_over_40 && pair.reasons.inherited === pair.whole_px_over_40)) &&
      !failedScope705.problems.some(problem => problem.object.includes('set "extent40"') || problem.object.includes('set "extent52"')) &&
      outsideSet705?.PASS === true && outsideSet705.seam_scope?.unavailable === undefined &&
      outsideSet705.seam_px_over_40 === 1 && outsideWhole705.reduce((sum, pair) => sum + (pair.outside_authored_px ?? 0), 0) === 1 &&
      JSON.stringify(outsidePixel705) === JSON.stringify(outsideRgba705) && outsideContrast705 > SEAM_PX_LEVEL,
      JSON.stringify({ actualBaseCount: failedScope705.figures.seam_px_over_40, actualBaseA: failedScope705.figures.seam_scope?.denominator_px, sourceRightCells: failedRightCells705, sourceCrops: sourceCrops705, independentlyPlantedCells: knownPatch705, overallPASS: failedScope705.figures.PASS, baseProblems: baseSeamProblems705, basePair: basePair705, actualStateBoundsAndCommonU: measuredBounds705, inheritedSets: inheritedSets705, outside: { set: outsideSet705, rawPairs: outsideWhole705, sourceSample: [100, 3], actualRgba: outsidePixel705, actualBackground: outsideStill705.background, contrast: outsideContrast705 } }),
      'one additional runCheck serves CK711/712: selected sets extend source-relative ceil cells from base98 to100/112, all states use U112x96 with fixed A9216, and the original back/front raw64 stays exactly64/affected0/inherited64. A separate set adds one opaque sample at crop100,3: actual stock RGBA, outside count1 and affected count1 must retain it. This is engine integration; no extra runCheck or public producer.');
    const coveredSet705 = failedScope705.figures.sets?.cover;
    const coveredScope705 = coveredSet705?.seam_scope;
    const coveredPair705 = coveredScope705?.pairs?.find(pair => samePair705(pair.parts));
    const coverProblems705 = failedScope705.problems.filter(problem => problem.code === 'CHECK_SEAM_WITHIN_BAR' && problem.object.includes('set "cover"'));
    say('CK712_ACTUAL_THIRD_OCCLUSION_FAILS_THE_AFFECTED_ORIGINAL_PAIR',
      coveredSet705?.PASS === false && coveredScope705 !== undefined && coveredScope705.unavailable === undefined && coveredPair705 !== undefined && coveredPair705.affected_px_over_40 >= knownPatch705 && coveredPair705.affected_px_over_40 > 50 &&
      (coveredPair705.reasons.posed_changed ?? 0) >= knownPatch705 && coverProblems705.length === 1 && coverProblems705[0].detail.includes('back') && coverProblems705[0].detail.includes('front') &&
      coveredScope705.changes?.some(change => change.scope === 'posed' && change.drawing === 'marker' && change.reasons.includes('geometry')) === true &&
      failedScope705.problems.length === baseSeamProblems705.length + coverProblems705.length,
      JSON.stringify({ sameReferencePair: coveredPair705, set: coveredSet705, namedFailure: coverProblems705, allProblems: failedScope705.problems }),
      'the reference pair stays back/front; only the real third drawing moves over its known 8x8 patch. The actual semantic-support construction must select that residual, retain its full contribution and name the pair; a policy-only integer-stack plant cannot establish this proof.');
    const inheritedPopulationPairs716 = inheritedSets705.map(row => row?.seam_scope?.population?.pairs.find(pair => samePair705(pair.parts)));
    const affectedPopulationPair716 = coveredScope705?.population?.pairs.find(pair => samePair705(pair.parts));
    say('CK716_STOCK_POPULATION_SCOPE_DOES_NOT_REJUDGE_INHERITED_ERRORS_OR_HIDE_AFFECTED_ERRORS',
      inheritedPopulationPairs716.every(pair => pair !== undefined && pair.whole_sample_px >= knownPatch705 && pair.inherited_sample_px >= knownPatch705 &&
        pair.whole_sample_px === pair.scope_sample_px + pair.inherited_sample_px) &&
      affectedPopulationPair716 !== undefined && affectedPopulationPair716.scope_sample_px >= knownPatch705 &&
      affectedPopulationPair716.whole_sample_px === affectedPopulationPair716.scope_sample_px + affectedPopulationPair716.inherited_sample_px &&
      basePair705?.px_over_40 === knownPatch705 && coveredPair705 !== undefined && coveredPair705.affected_px_over_40 >= knownPatch705 &&
      inheritedSets705.every(row => row?.PASS === true) && coveredSet705?.PASS === false && failedScope705.figures.PASS === false,
      JSON.stringify({ inherited: inheritedPopulationPairs716, affected: affectedPopulationPair716, originalBaseError: basePair705, originalAffectedError: coveredPair705 }),
      'the existing real64-cell defect stays baseFAIL; its exact inherited and occlusion-selected cells bound the corresponding population support. Other zero-error boundary cells may remain conservatively selected, so scope support is not mislabeled as threshold error');
    const clippedHome705 = join(dir, 'source-grid-clipped');
    writeCheckRig(clippedHome705);
    const clippedRig705 = JSON.parse(readFileSync(join(clippedHome705, 'rig.json'), 'utf8')) as { bones: Array<{ name: string; x: number }> };
    clippedRig705.bones[0].x += CHECK_RIG.w;
    writeFileSync(join(clippedHome705, 'rig.json'), JSON.stringify(clippedRig705));
    const clippedRun705 = runCli(['check', '--rig', clippedHome705, '--out', join(clippedHome705, 'out')]);
    const outsideFig705 = readJsonFile(join(clippedHome705, 'out', 'check.json'));
    const outsideScope705 = outsideFig705?.seam_scope as { denominator_px?: number; domain?: { viewport: { width: number } }; whole_pairs?: Array<{ outside_authored_px?: number }> } | undefined;
    say('CK709_ACTUAL_OUTSIDE_ART_IS_COUNTED_ON_COMPLETE_UNION_NOT_CLIPPED_PASS',
      clippedRun705.status === 1 && clippedRun705.out.includes('CHECK_SEAM_WITHIN_BAR') && !clippedRun705.out.includes('CHECK_SEAM_DOMAIN') && outsideFig705?.PASS === false &&
      outsideScope705?.denominator_px === CHECK_RIG.w * CHECK_RIG.h && (outsideScope705.domain?.viewport.width ?? 0) > CHECK_RIG.w &&
      (outsideScope705.whole_pairs ?? []).some(pair => (pair.outside_authored_px ?? 0) > 0),
      JSON.stringify({ exit: clippedRun705.status, output: clippedRun705.out, scope: outsideScope705 }),
      'the original root translation moves real opaque drawings past authored D; all are rendered on complete U, and full non-scene numerator keeps their outside residual with fixed authored denominator. No art, pose, threshold or gate bypass is changed.');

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

    // Issue #231: the seated figure — legs that swing, a raised forearm on its own chain, a still cut piece. Without a
    // declaration every bar reads it as main does and four fail; with the scene file's not_planted, not_swinging and
    // rises the run passes, and each line it relaxes names the exception first.
    const redRig = join(dir, 'red');
    writeCheckRig(redRig, { opaqueFront: true });
    const red = runCli(['check', '--rig', redRig, '--out', join(dir, 'red-out')]);
    const rl = failLine(red.out, 'CHECK_RIGC_GREEN');
    const gateFile = existsSync(join(dir, 'red-out', 'gate_spine-html.txt')) ? readFileSync(join(dir, 'red-out', 'gate_spine-html.txt'), 'utf8') : '';
    say(
      'CK05_A_RIG_RIGC_REFUSES_SURFACES_RIGCS_ASSERTION_BY_NAME_AND_WRITES_NO_VERDICT',
      red.status === 1 && rl !== null && rl.includes('A19_OVERLAY_PNGS_HAVE_ALPHA') && gateFile.includes('A19_OVERLAY_PNGS_HAVE_ALPHA') && !existsSync(join(dir, 'red-out', 'check.json')),
      `exit ${red.status}; ${rl === null ? 'no CHECK_RIGC_GREEN line' : rl.trim().slice(0, 140)}…; gate file ${gateFile.includes('A19_') ? 'quotes A19' : 'does not quote A19'}; check.json ${existsSync(join(dir, 'red-out', 'check.json')) ? 'WRITTEN' : 'not written'}`,
      "an opaque part is refused by rigc's own A19 under rig-play; the refusal an agent reads has to be rigc's line, not a paraphrase of it, and a red build leaves no check.json that could be mistaken for a verdict",
    );

    const greenForwardProblem = buildReportForwardProblem(out, rig);
    const sameReportBytes = existsSync(join(out, BUILD_REPORT_FILE)) && existsSync(join(dir, 'out2', BUILD_REPORT_FILE)) && readFileSync(join(out, BUILD_REPORT_FILE)).equals(readFileSync(join(dir, 'out2', BUILD_REPORT_FILE)));
    const droppedForwardOut = join(dir, 'dropped-report-forward-out');
    runCheck(rig, droppedForwardOut, (args) => {
      if (args[0] === 'build' && args.includes('--report')) {
        const idx = args.indexOf('--report');
        return stock([...args.slice(0, idx), ...args.slice(idx + 2)]);
      }
      return stock(args);
    }, undefined, DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const droppedForwardMissingProblem = buildReportForwardProblem(droppedForwardOut, rig);
    if (existsSync(join(out, BUILD_REPORT_FILE))) cpSync(join(out, BUILD_REPORT_FILE), join(droppedForwardOut, BUILD_REPORT_FILE));
    const droppedForwardUnboundProblem = buildReportForwardProblem(droppedForwardOut, rig);
    const tamperedForwardOut = join(dir, 'tampered-report-forward-out');
    cpSync(out, tamperedForwardOut, { recursive: true });
    writeFileSync(join(tamperedForwardOut, BUILD_REPORT_FILE), `${readFileSync(join(tamperedForwardOut, BUILD_REPORT_FILE), 'utf8').trimEnd()}\n\n`);
    const tamperedForwardProblem = buildReportForwardProblem(tamperedForwardOut, rig);
    const redReport = readJsonFile(join(dir, 'red-out', BUILD_REPORT_FILE));
    const redReportGates = Array.isArray(redReport?.gates) ? redReport.gates.filter(isDriveRecord) : [];
    const redReportHasA19 =
      redReport?.spec === 'build-report/1' &&
      redReport.command === 'build' &&
      redReportGates.length > 0 &&
      redReportGates.some((g) => Array.isArray(g.failures) && g.failures.some((f) => isDriveRecord(f) && f.code === 'A19_OVERLAY_PNGS_HAVE_ALPHA'));
    say(
      'CK1394_PRIMARY_COMPILE_FORWARDS_BUILD_REPORT_BOUND_TO_RUN_JSON_AND_DROPPING_THE_FORWARD_OR_FAILING_COMPILE_IS_CAUGHT',
      greenForwardProblem === null &&
        sameReportBytes &&
        (droppedForwardMissingProblem?.startsWith('BUILD_REPORT_FORWARD:') && droppedForwardMissingProblem.includes('file does not exist')) === true &&
        (droppedForwardUnboundProblem?.startsWith('BUILD_REPORT_FORWARD:') && droppedForwardUnboundProblem.includes(`outputs[] — lacks ../${BUILD_REPORT_FILE}`)) === true &&
        (tamperedForwardProblem?.startsWith('BUILD_REPORT_FORWARD:') && tamperedForwardProblem.includes(`outputs[../${BUILD_REPORT_FILE}].sha256`)) === true &&
        red.status === 1 &&
        redReportHasA19,
      `green -> ${greenForwardProblem ?? 'ok'}, deterministic bytes=${sameReportBytes}; planted dropped --report -> ${droppedForwardMissingProblem ?? 'MISSED'}; planted stale report without --report -> ${droppedForwardUnboundProblem ?? 'MISSED'}; planted tampered report -> ${tamperedForwardProblem ?? 'MISSED'}; failing compile (exit ${red.status}) report -> spec=${JSON.stringify(redReport?.spec)} A19=${redReportHasA19}`,
      'issue #1394: runCheck passes --report <out>/build-report.json on the primary packed compile that writes build/run.json, binding the report sha256 in run.json outputs[] alongside rig/motion inputs[], leaving the failing report on a red compile, and failing by name if --report is dropped',
    );

    const holeRig = join(dir, 'hole');
    writeCheckRig(holeRig);
    rmSync(join(holeRig, 'motion.json'));
    rmSync(join(holeRig, 'parts', `${CHECK_PARTS[1].name}.png`));
    const hole = refusals(() => readCheckInputs(holeRig));
    say(
      'CK06_A_RIG_DIRECTORY_MISSING_TWO_INPUTS_IS_REFUSED_NAMING_BOTH',
      codes(hole).includes('CHECK_INPUT_PRESENT') && codes(hole).includes('CHECK_PART_PNG_PRESENT') && (hole?.problems.length ?? 0) === 2,
      `refused: ${codes(hole)}`,
      'readers collect every problem and throw once, so one run names everything that is missing',
    );

    const alternatePngTwin = join(dir, 'check-part-png-twin');
    writeCheckRig(alternatePngTwin);
    const twinPartsPath = join(alternatePngTwin, 'parts.json');
    const twinParts = readParts(twinPartsPath);
    const basePng = 'parts/back.png';
    const alternatePng = 'parts/side_back.png';
    twinParts.alternates = [{
      name: 'side', slots: { back: 'side_back' }, records: [twinParts.parts[0]], ghost_px: {},
      recomposite: { mean_abs: 0, within_limit: 1, within_share: 1, error_limit: 0, error_px: 0, covered_alpha: 1, uncovered_error_px: 0, hole_count: 0, holes_listed: 0, holes: [] },
    }];
    writeFileSync(twinPartsPath, serializeParts(twinParts));
    copyFileSync(join(alternatePngTwin, basePng), join(alternatePngTwin, alternatePng));
    const badPngRig = join(dir, 'check-part-png-plants');
    cpSync(alternatePngTwin, badPngRig, { recursive: true });
    writeFileSync(join(badPngRig, basePng), 'not a png');
    writeFileSync(join(badPngRig, alternatePng), readFileSync(join(alternatePngTwin, alternatePng)).subarray(0, 8));
    const absentMotion = join(badPngRig, 'motion.json');
    rmSync(absentMotion);
    const badPngOut = join(dir, 'check-part-png-out');
    let badPngCalls = 0;
    const badPngs = refusals(() => runCheck(badPngRig, badPngOut, () => {
      badPngCalls++;
      return { status: 1, out: 'unexpected rigc call' };
    }));
    const pngProblems = badPngs?.problems.slice(1) ?? [];
    say(
      'CK1884B_CORRUPT_PART_PNGS_ARE_COLLECTED_WITH_INPUT_REFUSALS',
      readCheckInputs(alternatePngTwin).parts?.alternates?.[0].name === 'side' &&
        codes(badPngs) === `CHECK_INPUT_PRESENT ${absentMotion}; CHECK_PART_PNG_DECODES part "back"; CHECK_PART_PNG_DECODES set "side" part "back"` &&
        [basePng, alternatePng].every((png, i) => pngProblems[i]?.detail.includes(`${join(badPngRig, png)} does not read as a PNG`)) &&
        badPngCalls === 0 && !existsSync(badPngOut),
      `refused: ${codes(badPngs)}; rigc calls: ${badPngCalls}`,
      'the valid base and alternate PNGs read; a non-PNG base and a truncated alternate are both named after the missing motion input, before any runner call or output',
    );

    const idleTick = 1 / IDLE_FPS;
    const idleSidecar = (name: string, frames: readonly string[]): string => {
      const home = join(dir, name);
      fs.mkdirSync(join(home, 'idle'), { recursive: true });
      const pixel = encodePngBytes(newRaster(1, 1));
      for (const frame of frames) writeFileSync(join(home, 'idle', frame), pixel);
      writeFileSync(join(home, 'frames.json'), JSON.stringify({
        spec: 'rigc-frames/1',
        sets: [{ dir: 'idle', animation: 'idle', fps: IDLE_FPS, stride: 1, duration: idleTick, sampled: frames.length, written: frames.length }],
        viewport: { x: 0, y: 0, width: 1, height: 1, scale: 1, pixelWidth: 1, pixelHeight: 1 },
        background: [0, 0, 0, 255],
      }));
      return home;
    };
    const completeIdle = idleSidecar('check-complete-idle', ['f0000.png', 'f0001.png']);
    const emptyIdle = idleSidecar('check-empty-idle', []);
    const zeroExitRender: RigcRunner = () => ({ status: 0, out: '' });
    const complete = renderPackedIdle(zeroExitRender, join(out, 'build'), completeIdle, idleTick, undefined);
    const emptyRenderProblem = refusals(() => renderPackedIdle(zeroExitRender, join(out, 'build'), emptyIdle, idleTick, undefined));
    say(
      'CK1884C_EMPTY_IDLE_RENDER_REFUSES_WITH_NO_LAST_FRAME',
      complete.idle.frames.map(frame => frame.name).join(',') === 'f0000.png,f0001.png' &&
        codes(emptyRenderProblem) === 'CHECK_LOOP_LAST_FRAME_AT_DURATION idle frame (none)' &&
        emptyRenderProblem?.problems[0].detail.includes('sampled 0 frame(s), wrote 0 at stride 1, no last frame') === true,
      `complete: ${complete.idle.frames.length} frames; empty: ${codes(emptyRenderProblem)}`,
      'a successful render exit and a sidecar with zero frames cannot supply loop endpoints',
    );

    const holed = join(dir, 'holed');
    const holeBlock = {
      mean_abs: 3.5,
      within_limit: 8,
      within_share: 0.9,
      error_limit: 40,
      error_px: 900,
      covered_alpha: 128,
      uncovered_error_px: 700,
      hole_count: 2,
      holes_listed: 5,
      holes: [
        { px: 600, x: 30, y: 40, w: 18, h: 40, borders: [{ part: 'back', px: 40 }] },
        { px: 100, x: 0, y: 0, w: 4, h: 25, borders: [] },
      ],
    };
    writeCheckRig(holed, { recomposite: holeBlock });
    const hr = runCli(['check', '--rig', holed, '--out', join(dir, 'holed-out')]);
    const hf = readJsonFile(join(dir, 'holed-out', 'check.json'));
    const hl = hf?.RECOMPOSITE_HOLES as Record<string, unknown> | undefined;
    const printed = hr.out.split('\n').find((l) => l.startsWith('  RECOMPOSITE_HOLES: ')) ?? null;
    say(
      'CK15_A_RECORDED_HOLE_IS_REPORTED_IN_CHECK_JSON_AND_DOES_NOT_FAIL_THE_CHECK',
      hr.status === 0 &&
        hf?.PASS === true &&
        hr.out.includes('check: PASS') &&
        !hr.out.includes('FAIL  CHECK_RECOMPOSITE') &&
        hl !== undefined &&
        JSON.stringify(hl) === JSON.stringify({ status: 'REPORTED', error_px: 900, uncovered_error_px: 700, hole_count: 2, largest: { px: 600, box: '30,40 18x40', borders: ['back 40 px'] } }) &&
        printed === '  RECOMPOSITE_HOLES: REPORTED — error_px 900; uncovered_error_px 700; hole_count 2; largest px 600, box 30,40 18x40, borders back 40 px',
      `exit ${hr.status}, PASS ${String(hf?.PASS)}; check.json RECOMPOSITE_HOLES ${JSON.stringify(hl)}; console ${printed?.trim() ?? 'no RECOMPOSITE_HOLES line'}`,
      "the hole class the seam cannot see — a pixel no part holds is missing from the setup pose and from the flat stack alike — reaches check.json from parts.json's recomposite block, figure for figure, as a line with no bar: 600 px of hole leaves a green rig green",
    );

    // TEXTURE_STRETCH (issue #31): a mesh the idle stretches by a hand-computed ratio, the same geometry forged, the no-mesh and no-file SKIPs, the version gate.
    const noMesh = fig?.TEXTURE_STRETCH as { status?: string; reason?: string } | undefined;
    const absentPath = join(dir, 'no-such-dir', GEOMETRY_FILE);
    const absent = stretchLine(readGeometry(absentPath, 1), absentPath, []);
    say(
      'CK34_TEXTURE_STRETCH_SKIPS_BY_NAME_ON_A_RIG_WITH_NO_MESH_AND_ON_A_MISSING_GEOMETRY_FILE',
      noMesh?.status === 'SKIP' &&
        noMesh.reason === 'the rig draws no mesh attachment (every slot is a region), so there is no triangle to stretch' &&
        ok.out.includes('  TEXTURE_STRETCH: SKIP — the rig draws no mesh attachment') &&
        absent.status === 'SKIP' &&
        absent.reason.startsWith(`${absentPath} does not exist; \`rigc render --geometry\` (rig-c ${RIGC_GEOMETRY_VERSION} or later) writes it`),
      `CK01's two-region fixture: ${noMesh?.status} — ${noMesh?.reason}; no file: ${absent.status} — ${'reason' in absent ? String(absent.reason).slice(0, 120) : ''}`,
      'a rig with nothing to stretch is unmeasured, not certified, and says which of the two reasons it is',
    );

    const calls: string[] = [];
    const oldRigc: RigcRunner = (args) => {
      calls.push(args.join(' '));
      return args[0] === '--version' ? { status: 0, out: '1.3.0\n' } : { status: 1, out: 'this stub builds nothing' };
    };
    const old = refusals(() => runCheck(rig, join(dir, 'old-rigc-out'), oldRigc, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true));
    const accepts = (out: string): boolean => refusals(() => requireRigcVersion(() => ({ status: 0, out }))) === null;
    say(
      'CK35_A_RIGC_BELOW_THE_GEOMETRY_VERSION_IS_REFUSED_BY_VERSION_BEFORE_ANYTHING_IS_BUILT',
      old !== null &&
        old.problems.length === 1 &&
        old.problems[0].code === 'CHECK_RIGC_VERSION' &&
        old.problems[0].detail.startsWith(`is 1.3.0; rig-c ${RIGC_GEOMETRY_VERSION} or later is required`) &&
        calls.join('|') === '--version' &&
        !existsSync(join(dir, 'old-rigc-out', 'build')) &&
        accepts(`${RIGC_GEOMETRY_VERSION}\n`) &&
        accepts('1.10.0\n') &&
        accepts('2.0.0\n') &&
        !accepts('1.3.9\n') &&
        !accepts('not a version\n'),
      `a stub printing 1.3.0: ${codes(old)} — ${old?.problems[0].detail.slice(0, 90) ?? ''}…; rigc calls ${JSON.stringify(calls)}; accepted 1.4.0 ${accepts('1.4.0\n')}, 1.10.0 ${accepts('1.10.0\n')}, 2.0.0 ${accepts('2.0.0\n')}; refused 1.3.9 ${!accepts('1.3.9\n')}, no version ${!accepts('not a version\n')}`,
      'an old rigc would fail on --geometry only after the build and validate had run, naming a flag; the version is asked first and compared as numbers (1.10.0 is after 1.4.0, which a string comparison gets backwards)',
    );

    const slotless = join(dir, 'slotless');
    writeCheckRig(slotless);
    const sr = JSON.parse(readFileSync(join(slotless, 'rig.json'), 'utf8')) as { slots: Array<{ name: string }> };
    sr.slots = sr.slots.filter((sl) => sl.name !== CHECK_PARTS[1].name);
    writeFileSync(join(slotless, 'rig.json'), JSON.stringify(sr));
    const noSlot = refusals(() => readCheckInputs(slotless));
    say(
      'CK14_A_PART_WITH_NO_SLOT_OF_ITS_NAME_IS_REFUSED_BEFORE_ANYTHING_IS_RENDERED',
      noSlot !== null && noSlot.problems.length === 1 && noSlot.problems[0].code === 'CHECK_PART_SLOT_PRESENT' && noSlot.problems[0].object === `part "${CHECK_PARTS[1].name}"`,
      `refused: ${codes(noSlot)}; ${noSlot?.problems[0].detail.slice(0, 120) ?? ''}`,
      'the judgement lines render a part alone by the slot of its own name; a rig that broke that contract would make them measure another part, or nothing, in silence',
    );

    const found = findRigc(ROOT, '');
    const nowhere = refusals(() => findRigc(dir, ''));
    say(
      'CK07_RIGC_IS_FOUND_BESIDE_THE_PACKAGE_AND_A_MISS_IS_REFUSED_NAMING_WHERE_IT_LOOKED',
      found === packageRigc(ROOT) && codes(nowhere).startsWith('CHECK_RIGC_PRESENT') && (nowhere?.problems[0].detail.includes(join(dir, 'node_modules', '.bin', 'rigc')) ?? false),
      `from the package: ${relative(ROOT, found)}; from ${relative(tmpdir(), dir)} with an empty PATH: ${nowhere?.problems[0].detail.slice(0, 120) ?? 'found one'}…`,
      'a missing rigc must say which binary and where it looked, not surface as a spawn error',
    );

    // --page-edges and --pack-shape: the default run above packed under free and polygon, and pot and rect are rigc's
    // own defaults, so each value is held to a direct rigc build of the same rig with the same flags — the page bytes
    // are rigc's, never a typed figure.
    // At the depth check's own build/ sits (<dir>/<name>/build), so skeleton.json's relative images path is the same text.
    const direct = (name: string, extra: readonly string[]): string => {
      const d = join(dir, name, 'build');
      spawnSync(suiteRigc(), ['build', '--rig', join(rig, 'rig.json'), '--motion', join(rig, 'motion.json'), '--out', d, '--profile', GATE_PROFILE, '--pack', ...extra], { encoding: 'utf8', maxBuffer: 1 << 26 });
      return d;
    };
    const ARTIFACT = ['skeleton.atlas', 'skeleton.json', 'skeleton.png'];
    const sameArtifact = (a: string, b: string): boolean => ARTIFACT.every((f) => existsSync(join(a, f)) && existsSync(join(b, f)) && readFileSync(join(a, f)).equals(readFileSync(join(b, f))));
    const freeDirect = direct('direct-free', ['--page-edges', 'free', '--pack-shape', 'polygon']);
    const freeSame = sameArtifact(join(out, 'build'), freeDirect);
    const defaultMode = JSON.stringify(fig?.pack_mode ?? null);
    say(
      'CK46_THE_DEFAULT_CHECK_PACKS_WITH_FREE_PAGE_EDGES_AND_POLYGON_SHAPE_AND_ITS_PAGE_IS_RIGCS_OWN_BYTE_FOR_BYTE',
      DEFAULT_PAGE_EDGES === 'free' &&
        DEFAULT_PACK_MODE.packShape === 'polygon' &&
        pack.length === 1 &&
        pack[0].pageEdges === 'free' &&
        pack[0].packShape === 'polygon' &&
        pack[0].line.endsWith(', page edges free, shape polygon') &&
        ok.out.includes('gate rig-play (rigc build --profile rig-play --pack --page-edges free --pack-shape polygon), verbatim:') &&
        defaultMode === '{"page_edges":"free","pack_shape":"polygon"}' &&
        freeSame,
      `no --page-edges, no --pack-shape: ${pack[0]?.line ?? 'no pack line'}; the console names "--page-edges free --pack-shape polygon": ${ok.out.includes('--page-edges free --pack-shape polygon), verbatim:')}; check.json pack_mode ${defaultMode}; build/ vs a direct \`rigc build --pack --page-edges free --pack-shape polygon\` of the same rig: ${freeSame ? `${ARTIFACT.join(', ')} byte-identical` : 'DIFFERENT'}`,
      "the packed page is the artifact, and free with polygon is the least-area page rigc can write for it; both values reach rigc verbatim, so check's page must be rigc's own page for those flags and nothing this package re-derived, and check.json says which flags made it",
    );

    const potOut = join(dir, 'out-pot');
    const potRun = runCli(['check', '--rig', rig, '--out', potOut, '--page-edges', 'pot', '--pack-shape', 'rect']);
    const potPack = parsePackLines(existsSync(join(potOut, 'gate_spine-html.txt')) ? readFileSync(join(potOut, 'gate_spine-html.txt'), 'utf8').split('\n') : []);
    const rigcDefault = direct('direct-default', []);
    const potSame = sameArtifact(join(potOut, 'build'), rigcDefault);
    const pow2 = (n: number): boolean => n > 0 && (n & (n - 1)) === 0;
    say(
      'CK47_PAGE_EDGES_POT_WITH_PACK_SHAPE_RECT_IS_RIGCS_OWN_DEFAULT_PAGE_BYTE_FOR_BYTE',
      potRun.status === 0 &&
        potRun.out.includes('check: PASS') &&
        potPack.length === 1 &&
        potPack[0].pageEdges === 'pot' &&
        potPack[0].packShape === 'rect' &&
        !potPack[0].line.includes('page edges') &&
        potPack[0].line.endsWith(', padding 2, shape rect') &&
        pow2(potPack[0].width) &&
        pow2(potPack[0].height) &&
        potRun.out.includes('gate rig-play (rigc build --profile rig-play --pack --page-edges pot --pack-shape rect), verbatim:') &&
        potSame,
      `--page-edges pot --pack-shape rect: exit ${potRun.status}, ${potPack[0]?.line ?? 'no pack line'}; build/ vs a direct \`rigc build --pack\` with neither flag (rigc's defaults, the page every build wrote before the flags): ${potSame ? `${ARTIFACT.join(', ')} byte-identical` : 'DIFFERENT'}`,
      'pot and rect are the opt-outs, so together they must give back exactly the page an earlier build wrote: rigc with neither flag is that build, and pot is a power of two on both edges by rigc\'s own definition',
    );

    const rectOut = join(dir, 'out-rect');
    const rectRun = runCli(['check', '--rig', rig, '--out', rectOut, '--pack-shape', 'rect']);
    const rectPack = parsePackLines(existsSync(join(rectOut, 'gate_spine-html.txt')) ? readFileSync(join(rectOut, 'gate_spine-html.txt'), 'utf8').split('\n') : []);
    const rectDirect = direct('direct-rect', ['--page-edges', 'free']);
    const rectSame = sameArtifact(join(rectOut, 'build'), rectDirect);
    const rectMode = JSON.stringify(readJsonFile(join(rectOut, 'check.json'))?.pack_mode ?? null);
    say(
      'CK53_PACK_SHAPE_RECT_IS_RIGCS_RECT_PAGE_BYTE_FOR_BYTE_THE_PAGE_EARLIER_RELEASES_WROTE',
      rectRun.status === 0 &&
        rectPack.length === 1 &&
        rectPack[0].pageEdges === 'free' &&
        rectPack[0].packShape === 'rect' &&
        rectPack[0].line.endsWith(', page edges free, shape rect') &&
        rectRun.out.includes('gate rig-play (rigc build --profile rig-play --pack --page-edges free --pack-shape rect), verbatim:') &&
        rectMode === '{"page_edges":"free","pack_shape":"rect"}' &&
        rectSame,
      `--pack-shape rect: exit ${rectRun.status}, ${rectPack[0]?.line ?? 'no pack line'}; check.json pack_mode ${rectMode}; build/ vs a direct \`rigc build --pack --page-edges free\` with no --pack-shape (rigc's default shape, the only one before 2.1): ${rectSame ? `${ARTIFACT.join(', ')} byte-identical` : 'DIFFERENT'}`,
      'rect is the opt-out from the polygon default, so it must give back the page a build wrote before the flag: rigc with no --pack-shape packs by rectangles, as every rigc before 2.1.0 did (on the two public examples this page and atlas were measured byte-identical to rigc 2.0.3\'s)',
    );

    const bogus = [
      ['check', '--rig', rig, '--out', join(dir, 'bogus-check'), '--page-edges', 'square'],
      ['rig', '--config', join(dir, 'absent.json'), '--parts', dir, '--out', join(dir, 'bogus-rig'), '--page-edges', 'square'],
      ['build', '--config', join(dir, 'absent.json'), '--source', join(dir, 'absent.png'), '--full', dir, '--head', dir, '--out', join(dir, 'bogus-build'), '--page-edges', 'square'],
    ].map((args) => ({ command: args[0], r: runCli(args), out: join(dir, `bogus-${args[0]}`) }));
    const usageLine = '  FAIL  USAGE: --page-edges square; one of pot, free is required (see rig-parts guide USAGE)';
    say(
      'CK48_AN_UNKNOWN_PAGE_EDGES_VALUE_IS_A_USAGE_ERROR_ON_EVERY_COMMAND_THAT_PACKS',
      bogus.every((b) => b.r.status === 2 && b.r.out.split('\n').includes(usageLine) && !existsSync(b.out)),
      bogus.map((b) => `${b.command} --page-edges square -> exit ${b.r.status}, ${(b.r.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}; --out written: ${existsSync(b.out)}`).join(' | '),
      'rig, check and build all pack, so all three take the flag, and a value rigc does not take is refused before any stage runs — naming the flag, the value and the two accepted — rather than handed to rigc to fail in the middle of a build',
    );

    const hull = [
      ['check', '--rig', rig, '--out', join(dir, 'hull-check'), '--pack-shape', 'hull'],
      ['rig', '--config', join(dir, 'absent.json'), '--parts', dir, '--out', join(dir, 'hull-rig'), '--pack-shape', 'hull'],
      ['build', '--config', join(dir, 'absent.json'), '--source', join(dir, 'absent.png'), '--full', dir, '--head', dir, '--out', join(dir, 'hull-build'), '--pack-shape', 'hull'],
    ].map((args) => ({ command: args[0], r: runCli(args), out: join(dir, `hull-${args[0]}`) }));
    const shapeUsage = '  FAIL  USAGE: --pack-shape hull; one of rect, polygon is required (see rig-parts guide USAGE)';
    say(
      'CK54_AN_UNKNOWN_PACK_SHAPE_VALUE_IS_A_USAGE_ERROR_ON_EVERY_COMMAND_THAT_PACKS',
      hull.every((b) => b.r.status === 2 && b.r.out.split('\n').includes(shapeUsage) && !existsSync(b.out)),
      hull.map((b) => `${b.command} --pack-shape hull -> exit ${b.r.status}, ${(b.r.out.split('\n').find((l) => l.includes('FAIL')) ?? 'no FAIL line').trim()}; --out written: ${existsSync(b.out)}`).join(' | '),
      'as for --page-edges: rig, check and build all pack, so all three take --pack-shape, and a value rigc does not take is refused before any stage runs, naming the flag, the value and the two accepted',
    );

    // Issue #1273: --page-size passes through to every packed rigc build argv when given, omits when absent, and records check.json pack_mode.page_size only when given.
    const recordPacked = (pageSize?: number): { rigArgv: string[][]; checkArgv: string[][]; report: ReturnType<typeof checkStage> } => {
      const bin = suiteRigc();
      const rigArgv: string[][] = [];
      const checkArgv: string[][] = [];
      const recRunner = (sink: string[][]): RigcRunner =>
        rigcRunnerAt(bin, (b, a) => {
          if (a[0] === 'build' && a.includes('--pack')) sink.push([...a]);
          return spawnRigc(b, a);
        });
      const rfx = writeRigFixture(join(dir, `ps-rig-fx-${pageSize ?? 'default'}`));
      rigStage(
        { config: rfx.config, parts: rfx.parts, out: join(dir, `ps-rig-out-${pageSize ?? 'default'}`), ...(pageSize === undefined ? {} : { pageSize }) },
        recRunner(rigArgv),
        join(dir, `ps-rig-scratch-${pageSize ?? 'default'}`),
        () => {},
      );
      const report = checkStage(
        { rig, out: join(dir, `ps-check-out-${pageSize ?? 'default'}`), noExtremes: true, ...(pageSize === undefined ? {} : { pageSize }) },
        recRunner(checkArgv),
        bin,
        () => {},
      );
      return { rigArgv, checkArgv, report };
    };
    const withoutSize = recordPacked(undefined);
    const withSize1024 = recordPacked(1024);
    const tailWithout = ['--profile', GATE_PROFILE, '--pack', '--page-edges', 'free', '--pack-shape', 'polygon'];
    const tailWith = [...tailWithout, '--page-size', '1024'];
    const stripOut = (a: readonly string[]): string[] => a.map((x, i) => (a[i - 1] === '--out' || a[i - 1] === '--rig' || a[i - 1] === '--motion' || a[i - 1] === '--report' ? '<path>' : x));
    const sizeCliOut = join(dir, 'out-page-size-1024');
    const sizeCliRun = runCli(['check', '--rig', rig, '--out', sizeCliOut, '--page-size', '1024']);
    const sizeCliFig = readJsonFile(join(sizeCliOut, 'check.json'));
    const sizeDirect = direct('direct-size-1024', ['--page-edges', 'free', '--pack-shape', 'polygon', '--page-size', '1024']);
    const withoutCheckJsonBytes = readFileSync(join(dir, 'ps-check-out-default', 'check.json'));
    const okCheckJsonBytes = readFileSync(join(out, 'check.json'));
    say(
      'CK1273_PAGE_SIZE_PASSES_THROUGH_TO_EVERY_PACKED_RIGC_BUILD_ARGV_AND_OMITS_WHEN_ABSENT_LEAVING_OUTPUTS_BYTE_IDENTICAL',
      withoutSize.rigArgv.length === 1 &&
        withoutSize.checkArgv.length === 2 &&
        withoutSize.checkArgv[0].includes('--report') &&
        [...withoutSize.rigArgv, ...withoutSize.checkArgv].every((a) => !a.includes('--page-size') && JSON.stringify(a.slice(-tailWithout.length)) === JSON.stringify(tailWithout)) &&
        withSize1024.rigArgv.length === 1 &&
        withSize1024.checkArgv.length === 2 &&
        withSize1024.checkArgv[0].includes('--report') &&
        [...withSize1024.rigArgv, ...withSize1024.checkArgv].every((a) => JSON.stringify(a.slice(-tailWith.length)) === JSON.stringify(tailWith)) &&
        withoutSize.checkArgv.every((a, i) => JSON.stringify([...stripOut(a), '--page-size', '1024']) === JSON.stringify(stripOut(withSize1024.checkArgv[i]))) &&
        JSON.stringify(withoutSize.report.figures.pack_mode) === '{"page_edges":"free","pack_shape":"polygon"}' &&
        !('page_size' in withoutSize.report.figures.pack_mode) &&
        JSON.stringify(withSize1024.report.figures.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":1024}' &&
        sizeCliRun.status === 0 &&
        JSON.stringify(sizeCliFig?.pack_mode) === '{"page_edges":"free","pack_shape":"polygon","page_size":1024}' &&
        sameArtifact(join(sizeCliOut, 'build'), sizeDirect) &&
        withoutCheckJsonBytes.equals(okCheckJsonBytes) &&
        sameArtifact(join(dir, 'ps-check-out-default', 'build'), join(out, 'build')),
      `recorded packed argv without flag (rig ${withoutSize.rigArgv.length}, check ${withoutSize.checkArgv.length}): tail ${JSON.stringify(withoutSize.checkArgv[0]?.slice(-tailWithout.length))}; with --page-size 1024 (rig ${withSize1024.rigArgv.length}, check ${withSize1024.checkArgv.length}): tail ${JSON.stringify(withSize1024.checkArgv[0]?.slice(-tailWith.length))}; check.json pack_mode without=${JSON.stringify(withoutSize.report.figures.pack_mode)}, with=${JSON.stringify(withSize1024.report.figures.pack_mode)}; check.json and build/ without flag byte-identical to baseline: ${withoutCheckJsonBytes.equals(okCheckJsonBytes) && sameArtifact(join(dir, 'ps-check-out-default', 'build'), join(out, 'build'))}`,
      'issue #1273: packedBuildArgs appends --page-size <n> only when pageSize is set, so every packed rigc invocation carries it when given and equals the existing argv when omitted, and check.json records pack_mode.page_size only when given',
    );

    const badSizes = ['0', '-1', '1.5', 'abc', ''] as const;
    const badSizeCommands = (val: string, idx: number): Array<{ label: string; r: { status: number; out: string }; out: string }> => [
      { label: `check(${JSON.stringify(val)})`, out: join(dir, `bad-ps-check-${idx}`), r: runCli(['check', '--rig', rig, '--out', join(dir, `bad-ps-check-${idx}`), '--page-size', val]) },
      { label: `rig(${JSON.stringify(val)})`, out: join(dir, `bad-ps-rig-${idx}`), r: runCli(['rig', '--config', join(dir, 'absent.json'), '--parts', dir, '--out', join(dir, `bad-ps-rig-${idx}`), '--page-size', val]) },
      { label: `build(${JSON.stringify(val)})`, out: join(dir, `bad-ps-build-${idx}`), r: runCli(['build', '--config', join(dir, 'absent.json'), '--source', join(dir, 'absent.png'), '--full', dir, '--head', dir, '--out', join(dir, `bad-ps-build-${idx}`), '--page-size', val]) },
      { label: `mesh-draft(${JSON.stringify(val)})`, out: join(dir, `bad-ps-md-${idx}`), r: runCli(['mesh-draft', '--config', join(dir, 'absent.json'), '--parts', dir, '--out', join(dir, `bad-ps-md-${idx}`), '--page-size', val]) },
      { label: `remesh(${JSON.stringify(val)})`, out: join(dir, `bad-ps-rm-${idx}`), r: runCli(['remesh', '--rig', rig, '--config', join(dir, 'absent.json'), '--parts', dir, '--part', 'back', '--mesh', join(dir, 'absent-mesh.json'), '--out', join(dir, `bad-ps-rm-${idx}`), '--page-size', val]) },
      { label: `retune(${JSON.stringify(val)})`, out: join(dir, `bad-ps-rn-${idx}`), r: runCli(['retune', '--rig', rig, '--config', join(dir, 'absent.json'), '--parts', dir, '--out', join(dir, `bad-ps-rn-${idx}`), '--page-size', val]) },
    ];
    const badSizeRuns = badSizes.map((val, idx) => {
      const wantLine = `  FAIL  ${PACK_PAGE_SIZE}: --page-size — ${JSON.stringify(val)} found; a positive integer is required (see rig-parts guide ${PACK_PAGE_SIZE})`;
      const runs = badSizeCommands(val, idx);
      const directErr = refusals(() => parsePageSize(val));
      return {
        val,
        wantLine,
        ok:
          runs.every((c) => c.r.status === 1 && c.r.out.split('\n').includes(wantLine) && !existsSync(c.out)) &&
          directErr !== null &&
          directErr.problems.length === 1 &&
          directErr.problems[0].code === PACK_PAGE_SIZE,
        summary: `${JSON.stringify(val)} -> ${runs.map((c) => `${c.label.split('(')[0]}:${c.r.status}`).join(',')}`,
      };
    });
    say(
      'CK1273_NON_POSITIVE_OR_NON_INTEGER_PAGE_SIZE_IS_REFUSED_AS_PACK_PAGE_SIZE_ON_EVERY_PACKING_COMMAND',
      badSizeRuns.every((b) => b.ok) && parsePageSize('1024') === 1024 && parsePageSize(1024) === 1024 && parsePageSize(undefined) === undefined,
      badSizeRuns.map((b) => `${b.summary} (${b.wantLine.trim()})`).join(' | '),
      'issue #1273: 0, -1, 1.5, "abc" and "" are each refused by name under PACK_PAGE_SIZE with the value found and the value required before any stage runs or writes',
    );

    runSourceCases(dir, say, ok, fig);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  finishInputContract();
  return bad();
}

export { checkCaseGroups, runCheckSuite };

export { runRowReviewFixture1089, runRowScopeFixture1089 };
