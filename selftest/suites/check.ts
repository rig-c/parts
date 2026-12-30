import { PHYSICS_CONTRIBUTES_LINE, PHYSICS_LEVERS_TEXT, PHYSICS_OFF_TEXT, physicsDecls, physicsReach,
  type PhysicsContributionLine, type PhysicsContributionRow,
} from '../../src/physicscontrib.ts';
import { checkRowSchemaFaults } from '../../tools/check_row_scope.ts';
import { withoutCheckRows } from '../../src/checkrow.ts';
import { runSupportDomainChecks } from '../../tools/check_support_domains.ts';
import { runCoincideChecks, runCoincideSetupChecks } from '../../tools/check_coincide.ts';
import { COINCIDE_LINE } from '../../src/coincide.ts';
import { counter, section } from '../support.ts';
import { runExtremesChecks } from '../../tools/check_extremes.ts';
import fs, { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import fsPromises from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { writeHybridFixture } from '../../fixtures/hybrid_limb.ts';
import { assembleStage, checkStage, readRigInputs, REFERENCE_BUILD_ARGS, rigStage } from '../../src/build.ts';
import { CHECK_PARTS, CHECK_RIG, checkPartRaster, IDLE_PEAK, shiftRight, writeSeatedCheckRig } from '../../fixtures/checkrig.ts';
import { f32 as coreF32 } from '@rig-c/core/compile';
import { attachmentPoses, barsNotMet, BLINK_ANIMATION, checkStatuses, type CheckFigures,
  BREATH_TORSO_MEAN_FLOOR, BUILD_REPORT_FILE, buildGateLines, causeLines, chainDirection,
  chainRootsBelowArtClause, chainLagWindows, chainLine, CLOTH_LINE, CORE_A09_FRAME, DEFAULT_PACK_MODE,
  DEFAULT_PAGE_EDGES, edgeBonesText, findRigc, flatComposite, float32Step, FOLD_LINE, frameToRigMap,
  GATE_PROFILE, gateGreen, GEOMETRY_FILE, headBoneOf, IDLE_MAX_PX, JUDGEMENT_LINES, type JudgementLine,
  maxRgbDiff, packageRigc, packedBuildArgs, packEdgeProblems, PACK_PAGE_SIZE, type PackMode,
  type PageEdges, parsePackLines, parsePageSize, readBoneTrack, readCheckInputs, readFrameSet,
  readGeometry, readRigcEntry, requireRigcVersion, RIGC_ENTRY_VERSION, RIGC_GEOMETRY_VERSION,
  rigcFailed, type RigcRunner, rigcRunnerAt, rigToFrameMap, runCheck, inputFileRecord, weightStepText,
  SEAM_BOX, SEAM_DIR, SEAM_MARK, SEAM_MEAN_BAR, SEAM_NO_ART, SEAM_PX_BAR, SEAM_PX_LEVEL,
  type SeamFigures, seamFigures, createSeamPopulation, seamEffectSelection, seamDrawingSignature,
  seamSourceAttachment, seamCanonicalViewport, seamUnionViewport, seamStateBounds, type SeamSupport,
  seamPairRows, seamPairText, seamRigPx, seamRigPxText, SPINEBOY_YARDSTICK, STILL_DIR, STILL_INSTRUMENT,
  stillLine, STRESS_RIGID, STRESS_TURNS, contourBandText, stretchLine, TEXTURE_STRETCH_CEILING,
  TIP_RATIO_FLOOR, TIP_TRAVEL_FLOOR, hangBone, carrierExcitation, type IdleGeometry, TIP_INSTRUMENT,
  TIP_REST_RATIO_CEILING, type TipUnmeasuredReason, withoutPhysics,
} from '../../src/check.ts';
import { blinkTracks, type BoneWorld, chainToward, edgeLength, type GeometryPose, halfTravels, type MeshRest,
  stretchFigures, lagStep, readSine, stillReading, stillTolerance, STILL_ROUNDINGS, ulpOf,
} from '../../src/instruments.ts';
import { placedArt } from '../../src/requirements.ts';
import { IDLE_FPS, type MotionKey, type MotionSpec, sineTrack, TIME_SLACK } from '../../src/motion.ts';
import { deriveBustRegions, type SkeletonSections } from '../../src/config.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { ART_ALPHA } from '../../src/mesh.ts';
import { failLine as printedFailLine, PartsError, type Problem } from '../../src/errors.ts';
import { OPAQUE_ALPHA_ABOVE } from '../../src/layers.ts';
import { type PartsFile, type RecompositeRecord, readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import { lint, PartSet } from '../../src/propose.ts';
import { squeezeConfig, squeezeImages, squeezeParts } from '../../fixtures/squeeze.ts';
import { block, rigParts } from '../../fixtures/rig.ts';
import { rigJsonText, type RigSpec } from '../../src/rig.ts';
import { clipStretchReading } from '../../src/clipstretch.ts';
import { regionBandSite } from '../../src/localweights.ts';
import { ENTRY_FIXTURE_SPINE_CORE, PRINTED_LINE_LIMIT, ROOT, SPINE_CORE, buildReportForwardProblem, buildRig,
  canonicalCheckPath, caseGroupsOf, checkBarIs, checkBarOutcomes, checkBuildMatchesModel,
  checkOutcomeFaults, clothBuild, codes, failLine, failedCheckBars, fixtureChildDiagnostics,
  isDriveRecord, lineStatus, onlyFailedCheckBar, readJsonAt, readJsonFile, refusals, runCli,
  seamDocBullet, seamDocFaults, seamExampleFaults, shippedLoopSeamFaults, spawnRigc,
  startCheckReadScope, suiteRigc, temp, writeCheckRig, writeRigFixture, type CheckReadScope,
} from '../../selftest.ts';
import { CHECK_KEYS, listing } from './check-shared.ts';
import { runSourceCases } from './check-source.ts';
import { runRequirementCases, runVisibleSwayCases } from './check-requirements.ts';
import { runContourStepCases, runPlantedFeetCases, runSweepCheckCases, runSweepUnitCases } from './check-sweep.ts';
import { runMotionSeamCases, runMotionSeamWorldCases } from './check-motion-seam.ts';
import { runBallCheckCases, runDiscCheckCases, runLimbCheckCases, runWeightStepChecks991 } from './check-limbs.ts';
import { runRowReviewFixture1089, runRowScopeCases1089, runRowScopeFixture1089, writeSeamScope705Fixtures } from './check-rows.ts';
import { runDressRiderCheckCases, runRiderCheckCases } from './check-rider.ts';
import { runBreathAloneCases, runClothCheckCases, runClothSettlesCases, runEnvironmentCheckCases } from './check-environment.ts';
import { runAnimationFoldCases, runFeetLevelCases, runRigcIdentityCases, runStressCases } from './check-animation.ts';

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

/** Generated fixture groups share code, never a built rig or rendered output. */
function checkFixtureLine(o: string, name: string): string {
  return o.split('\n').find((line) => line.startsWith(`  ${name}: `))?.trim() ?? `no ${name} line`;
}

function runCheckSeatedCases(dir: string, say: ReturnType<typeof counter>['say']): void {
  const seatedRun = (label: string, req: Record<string, unknown> | null, opts: { armHangs?: boolean; armFolds?: 'up' | 'down' } = {}): { status: number; out: string; fig: Record<string, unknown> | null } => {
    const rigDir = join(dir, `seated-${label}-rig`);
    writeSeatedCheckRig(rigDir, opts);
    const args = ['check', '--rig', rigDir, '--out', join(dir, `seated-${label}`)];
    if (req !== null) {
      const reqPath = join(dir, `seated-${label}.json`);
      writeFileSync(reqPath, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], ...req }));
      args.push('--requirements', reqPath);
    }
    const r = runCli(args);
    return { ...r, fig: readJsonFile(join(dir, `seated-${label}`, 'check.json')) };
  };
  type TipRow = { row_scope: string; row_kind: string; row_subjects: string[]; part: string; tip_half?: string; hang_from?: string | null; root_rig_px?: number; tip_rig_px?: number; ratio?: number | null; world_ratio?: number | null; unmeasured?: string };
  const tipOf = (fig: Record<string, unknown> | null): Record<string, unknown> => (fig?.TIP_OVER_ROOT ?? {}) as Record<string, unknown>;
  const tipRowOf = (fig: Record<string, unknown> | null, part: string): TipRow | undefined => ((tipOf(fig).parts ?? []) as TipRow[]).find((r) => r.part === part);
  const consoleOf = (o: string, name: string): string => o.split('\n').find((l) => l.startsWith(`  ${name}: `)) ?? '';
  const bare = seatedRun('bare', null);
  const bArm = tipRowOf(bare.fig, 'arm');
  const bUnder = tipRowOf(bare.fig, 'under');
  const tipFails = bare.out.split('\n').filter((l) => l.startsWith('  FAIL  CHECK_TIP_OVER_ROOT'));
  say(
    'CK109_A_SEATED_FIGURE_WITHOUT_A_DECLARATION_FAILS_THE_FOUR_STANDING_BARS_AS_BEFORE',
    bare.status === 1 &&
      JSON.stringify(barsNotMet(bare.fig ?? {})) === JSON.stringify(['BREATH_VISIBLE', 'TIP_OVER_ROOT', 'STILL_REGIONS_DARK']) &&
      (failLine(bare.out, 'CHECK_BREATH_VISIBLE') ?? '').includes('feet "shoes"') &&
      (failLine(bare.out, 'CHECK_STILL_REGIONS_DARK') ?? '').includes('slot "shoes" of the feet') &&
      tipFails.length === 2 &&
      tipFails[0].includes('part "under"') &&
      tipFails[0].includes('(ratio undefined: nothing moves against `root`; in the world ') &&
      tipFails[1].includes('part "arm"') &&
      typeof bArm?.ratio === 'number' &&
      bArm.ratio < 1 &&
      JSON.stringify(Object.keys(tipOf(bare.fig))) === JSON.stringify(['status', 'instrument', 'parts', 'ratio_floor']) &&
      JSON.stringify(Object.keys(bArm)) === JSON.stringify(['row_scope', 'row_kind', 'row_subjects', 'part', 'hang_from', 'root_rig_px', 'tip_rig_px', 'ratio', 'world_root_rig_px', 'world_tip_rig_px', 'world_ratio']) &&
      bArm.row_scope === 'part' && bArm.row_kind === 'finding' && JSON.stringify(bArm.row_subjects) === '["arm"]' &&
      bUnder?.ratio === null &&
      bUnder?.world_ratio === 1 &&
      !bare.out.includes('declared_'),
    `exit ${bare.status}; bars not met ${JSON.stringify(barsNotMet(bare.fig ?? {}))}; ${tipFails.map((l) => l.trim().slice(0, 170)).join(' | ')}`,
    'issue #231: the four bars hold a standing figure, and the issue puts lowering them out of scope — so a figure that sits fails exactly the four the issue reports until the scene says otherwise: feet that move (twice), a forearm whose upper half out-travels its lower (read down the screen, ratio under 1), and a cut piece slid whole with the root (both halves travel alike, ratio 1 by construction)',
  );
  const seatedDecl = { not_planted: ['shoes'], not_swinging: ['under'], rises: ['arm'] };
  const declared = seatedRun('declared', seatedDecl);
  const dBreath = (declared.fig?.BREATH_VISIBLE ?? {}) as Record<string, unknown>;
  const dFeet = ((declared.fig?.STILL_REGIONS_DARK as { feet?: Record<string, unknown> } | undefined)?.feet ?? {}) as Record<string, unknown>;
  const bBreath = (bare.fig?.BREATH_VISIBLE ?? {}) as Record<string, unknown>;
  const dTip = tipOf(declared.fig);
  const dArm = tipRowOf(declared.fig, 'arm');
  const dUnder = tipRowOf(declared.fig, 'under');
  say(
    'CK110_THE_SAME_FIGURE_WITH_ITS_THREE_EXCEPTIONS_DECLARED_PASSES_AND_EVERY_LINE_NAMES_THEM_FIRST',
    declared.status === 0 &&
      declared.fig?.PASS === true &&
      barsNotMet(declared.fig ?? {}).length === 0 &&
      Object.keys(dBreath)[1] === 'declared_not_planted' &&
      JSON.stringify(dBreath.declared_not_planted) === '["shoes"]' &&
      JSON.stringify(dBreath.feet_parts) === '[]' &&
      dBreath.feet_heat_max === null &&
      dBreath.torso_heat_mean === bBreath.torso_heat_mean &&
      Object.keys(dFeet)[0] === 'declared_not_planted' &&
      String(dFeet.unmeasured).includes('declared not planted') &&
      JSON.stringify(Object.keys(dTip).slice(0, 3)) === JSON.stringify(['status', 'declared_not_swinging', 'declared_rises']) &&
      JSON.stringify(dTip.declared_not_swinging) === '["under"]' &&
      JSON.stringify(dTip.declared_rises) === '["arm"]' &&
      (dUnder?.unmeasured ?? '').startsWith('declared not swinging') &&
      dArm?.tip_half === 'upper' &&
      dArm.root_rig_px === bArm?.tip_rig_px &&
      dArm.tip_rig_px === bArm?.root_rig_px &&
      typeof dArm.ratio === 'number' &&
      dArm.ratio >= TIP_RATIO_FLOOR &&
      consoleOf(declared.out, 'BREATH_VISIBLE').startsWith('  BREATH_VISIBLE: PASS — declared_not_planted shoes;') &&
      consoleOf(declared.out, 'TIP_OVER_ROOT').startsWith('  TIP_OVER_ROOT: PASS — declared_not_swinging under; declared_rises arm;') &&
      consoleOf(declared.out, 'STILL_REGIONS_DARK').includes('feet declared_not_planted shoes'),
    `exit ${declared.status}, PASS ${String(declared.fig?.PASS)}; ${consoleOf(declared.out, 'BREATH_VISIBLE').trim().slice(0, 110)}; ${consoleOf(declared.out, 'TIP_OVER_ROOT').trim().slice(0, 260)}; STILL feet ${JSON.stringify(dFeet).slice(0, 120)}`,
    "issue #231: each exception is the author's, by name and per part, and a relaxed bar must never read as a passed one — so the declaration is the first figure of each line it relaxes, in check.json and on the console; the torso is still measured, and the raised forearm's two halves are the same two travels as undeclared, swapped",
  );
  const refusedNp = seatedRun('refused', { not_planted: ['boots', 'body'], not_swinging: ['skirt_x'] });
  say(
    'CK111_AN_EXCEPTION_NAMING_AN_UNKNOWN_PART_OR_A_PART_ITS_BAR_DOES_NOT_READ_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_BUILT',
    refusedNp.status === 1 &&
      refusedNp.fig === null &&
      refusedNp.out.includes('names part "boots", which parts.json does not list') &&
      refusedNp.out.includes('REQUIREMENTS_NOT_PLANTED') &&
      refusedNp.out.includes('names part "body" (from "full:topwear"), which is not read as a planted foot') &&
      refusedNp.out.includes('field "not_swinging"[0]') &&
      refusedNp.out.includes('names part "skirt_x", which parts.json does not list') &&
      !existsSync(join(dir, 'seated-refused', 'build')),
    `exit ${refusedNp.status}; check.json ${refusedNp.fig === null ? 'not written' : 'WRITTEN'}; ${refusedNp.out.split('\n').filter((l) => l.includes('REQUIREMENTS_')).map((l) => l.trim().slice(0, 140)).join(' | ')}`,
    'issue #231: everything resolves by name and a miss is refused by name — an exception naming a part parts.json does not list, or one its bar never reads, excepts nothing, and one refusal names every one',
  );

  const risesUnknown = seatedRun('rises-unknown', { rises: ['sleeve', 'shoes'] });
  say(
    'CK113_A_RISES_NAMING_AN_UNKNOWN_PART_OR_ONE_TIP_OVER_ROOT_DOES_NOT_READ_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_BUILT',
    risesUnknown.status === 1 &&
      risesUnknown.fig === null &&
      risesUnknown.out.includes('field "rises"[0]') &&
      risesUnknown.out.includes('REQUIREMENTS_RESOLVES') &&
      risesUnknown.out.includes('names part "sleeve", which parts.json does not list') &&
      risesUnknown.out.includes('REQUIREMENTS_TIP_EXCEPTION') &&
      risesUnknown.out.includes('names part "shoes" (from "full:footwear"), which TIP_OVER_ROOT does not read') &&
      !existsSync(join(dir, 'seated-rises-unknown', 'build')),
    `exit ${risesUnknown.status}; check.json ${risesUnknown.fig === null ? 'not written' : 'WRITTEN'}; ${risesUnknown.out.split('\n').filter((l) => l.includes('REQUIREMENTS_')).map((l) => l.trim().slice(0, 140)).join(' | ')}`,
    'issue #231: rises is resolved by name like every other declaration — a part parts.json does not list, or a part TIP_OVER_ROOT never reads, is a miss, refused before the build',
  );
  const risesHung = seatedRun('rises-hung', seatedDecl, { armHangs: true });
  const hungLine = risesHung.out.split('\n').find((l) => l.includes('REQUIREMENTS_TIP_EXCEPTION')) ?? '';
  say(
    'CK114_A_RISES_ON_A_PART_WHOSE_CHAIN_HANGS_IS_REFUSED_WITH_THE_MEASURED_DIRECTION',
    risesHung.status === 1 &&
      risesHung.fig === null &&
      hungLine.includes('field "rises"[0]') &&
      hungLine.includes("names part \"arm\", whose tip is not up: its chain runs down — arm0_ctl > arm1_ctl: its last link arm1_ctl, which has no length, from arm0_ctl's origin to its own, runs down (0, -15 world px)"),
    `exit ${risesHung.status}; check.json ${risesHung.fig === null ? 'not written' : 'WRITTEN'}; ${hungLine.trim().slice(0, 260) || 'no REQUIREMENTS_TIP_EXCEPTION line'}`,
    'issue #231: rises swaps which half is the tip\'s, so it is held to the chain it describes — the arm chain moved below the elbow (crop y 36 to 51, 15 px down, by hand) runs down at the setup pose, and the declaration is refused naming that direction rather than read up on the author\'s word',
  );

  // Issue #322: a folded arm — the first link hangs from the shoulder (crop y 21) to the elbow (crop y 36), the second
  // is turned up from the elbow with length 30 to crop y 6, longer than half the art, and carries it. Undeclared, the
  // bar reads it down the screen and fails; declared rises, the chain is read at its last link, which runs up.
  const foldBare = seatedRun('fold-bare', { not_planted: ['shoes'], not_swinging: ['under'] }, { armFolds: 'up' });
  const foldUp = seatedRun('fold-up', seatedDecl, { armFolds: 'up' });
  const fbArm = tipRowOf(foldBare.fig, 'arm');
  const fuArm = tipRowOf(foldUp.fig, 'arm') as (TipRow & { tip_read?: string }) | undefined;
  const foldRead = 'arm0_ctl > arm1_ctl: its last link arm1_ctl, from its origin along its length 30, runs up (0, 30 world px)';
  say(
    'CK282_A_FOLDED_ARM_DECLARED_RISES_IS_READ_AT_ITS_LAST_LINK_WHICH_RUNS_UP_AND_ITS_HALVES_ARE_SWAPPED',
    foldBare.status === 1 &&
      (failLine(foldBare.out, 'CHECK_TIP_OVER_ROOT') ?? '').includes('part "arm"') &&
      typeof fbArm?.ratio === 'number' &&
      fbArm.ratio < 1 &&
      foldUp.status === 0 &&
      foldUp.fig?.PASS === true &&
      !foldUp.out.includes('REQUIREMENTS_TIP_EXCEPTION') &&
      JSON.stringify(tipOf(foldUp.fig).declared_rises) === '["arm"]' &&
      fuArm !== undefined &&
      JSON.stringify(Object.keys(fuArm)) === JSON.stringify(['row_scope', 'row_kind', 'row_subjects', 'part', 'tip_half', 'tip_read', 'hang_from', 'root_rig_px', 'tip_rig_px', 'ratio', 'world_root_rig_px', 'world_tip_rig_px', 'world_ratio']) &&
      fuArm.row_scope === 'part' && fuArm.row_kind === 'evidence' && JSON.stringify(fuArm.row_subjects) === '["arm"]' &&
      fuArm.tip_half === 'upper' &&
      fuArm.tip_read === foldRead &&
      fuArm.root_rig_px === fbArm.tip_rig_px &&
      fuArm.tip_rig_px === fbArm.root_rig_px &&
      typeof fuArm.ratio === 'number' &&
      fuArm.ratio >= TIP_RATIO_FLOOR &&
      consoleOf(foldUp.out, 'TIP_OVER_ROOT').includes(`tip_half upper, tip_read ${foldRead}`),
    `undeclared: exit ${foldBare.status}, arm ratio ${String(fbArm?.ratio)}; declared rises: exit ${foldUp.status}, PASS ${String(foldUp.fig?.PASS)}; arm row ${JSON.stringify(fuArm)}`,
    "issue #322: the tip half TIP_OVER_ROOT reads is the art of the chain's last link, so that is the link rises is held to. Before #322 this declaration was refused — `names part \"arm\", whose tip is not up: its chain runs down — arm0_ctl > arm1_ctl down (0, -15 world px); a part declared rises must be carried by a chain whose last link's origin is above its first's at the setup pose` [observed on this fixture at the parent commit, a scratch run] — because the first link's origin to the last's is the shoulder to the elbow. Read at the last link (length 30 along its world x axis, turned 90 degrees: (0, 30) by hand), it rises; the row says which reading let it, and its two travels are the undeclared row's, swapped",
  );
  const foldDown = seatedRun('fold-down', seatedDecl, { armFolds: 'down' });
  const downLine = foldDown.out.split('\n').find((l) => l.includes('REQUIREMENTS_TIP_EXCEPTION')) ?? '';
  say(
    'CK283_A_RISES_ON_A_FOLDED_CHAIN_WHOSE_LAST_LINK_RUNS_DOWN_IS_STILL_REFUSED_NAMING_THE_LINK_AND_THE_DIRECTION',
    foldDown.status === 1 &&
      foldDown.fig === null &&
      downLine.includes('field "rises"[0]') &&
      downLine.includes('names part "arm", whose tip is not up: its chain runs down — arm0_ctl > arm1_ctl: its last link arm1_ctl, from its origin along its length 30, runs down (0, -30 world px)') &&
      downLine.includes('a part declared rises must be carried by a chain whose last link runs up at the setup pose'),
    `exit ${foldDown.status}; check.json ${foldDown.fig === null ? 'not written' : 'WRITTEN'}; ${downLine.trim().slice(0, 320) || 'no REQUIREMENTS_TIP_EXCEPTION line'}`,
    "issue #322's planted negative: the same art and the same first link, the last link turned -90 degrees instead (length 30, (0, -30) by hand) — a declared tip that does not rise is refused by name, so reading the last link relaxes the declaration only where the tip half's link does point up",
  );
  // The rule itself, on hand-made setup poses over the folded rig (its last link has length 30): the last link's axis
  // decides, the first link's direction does not enter; with the length gone it is the link before's origin to its own.
  const foldRigDir = join(dir, 'seated-fold-up-rig');
  const foldRig = readJsonFile(join(foldRigDir, 'rig.json')) ?? {};
  const foldMotion = readJsonFile(join(foldRigDir, 'motion.json')) ?? {};
  const rootBox752 = { name: 'arm', y: 20, h: 40 };
  const rootStage752 = { x: -5, y: 10, width: 100, height: 100 };
  const below752 = chainRootsBelowArtClause(foldRig, foldMotion, rootBox752, rootStage752, [{ name: 'arm0_ctl', worldX: 7, worldY: 10 }]);
  say('CK752_BELOW_ART_CHAIN_ROOTS_NAME_THE_INPUT_AND_THE_ART_HALVES_IN_CROP_COORDINATES',
    below752 !== null && below752.includes('arm0_ctl > arm1_ctl at crop [12, 100]') &&
    below752.includes('crop y range is 20..60') && below752.includes('`bones` `points` / `tip`') &&
    below752.includes('upper half (y 20..40)') && below752.includes('lower half (y 40..60)') &&
    below752.includes('increasing amplitudes leaves the root positions unchanged'),
    below752 ?? 'no placement clause',
    'a translated stage is inverted through the shared coordinate door: the carrying root is below the part; the message names the chain placement input and the two halves already used by TIP_OVER_ROOT, without changing its arithmetic');
  const unchanged752 = [
    chainRootsBelowArtClause(foldRig, foldMotion, rootBox752, rootStage752, [{ name: 'arm0_ctl', worldX: 7, worldY: 90 }]),
    chainRootsBelowArtClause(foldRig, foldMotion, rootBox752, rootStage752, [{ name: 'arm0_ctl', worldX: 7, worldY: 50 }]),
    chainRootsBelowArtClause(foldRig, foldMotion, rootBox752, rootStage752, []),
    chainRootsBelowArtClause(foldRig, foldMotion, rootBox752, rootStage752, [{ name: 'arm0_ctl', worldX: 7, worldY: NaN }]),
    chainRootsBelowArtClause(foldRig, foldMotion, { ...rootBox752, name: 'missing' }, rootStage752, [{ name: 'arm0_ctl', worldX: 7, worldY: 10 }]),
  ];
  say('CK753_IN_BOX_BOUNDARY_UNREAD_AND_UNBOUND_ROOTS_KEEP_THE_EXISTING_DIAGNOSTIC',
    unchanged752.every((r) => r === null), JSON.stringify(unchanged752),
    'placement advice is not guessed for a root inside or exactly on the box, missing/nonfinite setup origins, or a part that rides no chain; PASS and declared-rises rows do not call this failing-row clause');
  const unlengthed = {
    ...foldRig,
    bones: (Array.isArray(foldRig.bones) ? (foldRig.bones as Array<Record<string, unknown>>) : []).map((b) => (b.name === 'arm1_ctl' ? Object.fromEntries(Object.entries(b).filter(([k]) => k !== 'length')) : b)),
  };
  const poseOf = (a: number, c: number): Map<string, { x: number; y: number; a: number; c: number }> =>
    new Map([
      ['arm0_ctl', { x: 0, y: 0, a: 1, c: 0 }],
      ['arm1_ctl', { x: 0, y: -15, a, c }],
    ]);
  const dirText = (r: ReturnType<typeof chainDirection>): string => ('none' in r ? `none: ${r.none}` : `${r.toward}: ${r.chains.join('; ')}`);
  const ruleUp = dirText(chainDirection(foldRig, foldMotion, 'arm', poseOf(0, 1)));
  const ruleLeft = dirText(chainDirection(foldRig, foldMotion, 'arm', poseOf(-1, 0.5)));
  const ruleEven = dirText(chainDirection(foldRig, foldMotion, 'arm', poseOf(0.6, 0.6)));
  const ruleNoLen = dirText(chainDirection(unlengthed, foldMotion, 'arm', poseOf(0, 1)));
  const ruleNoAxis = dirText(chainDirection(foldRig, foldMotion, 'arm', new Map([['arm0_ctl', { x: 0, y: 0 }], ['arm1_ctl', { x: 0, y: -15 }]])));
  say(
    'CK284_A_CHAIN_IS_READ_AT_ITS_LAST_LINK_ALONG_ITS_LENGTH_OR_WITHOUT_ONE_FROM_THE_LINK_BEFORE_AND_A_MISSING_AXIS_IS_NAMED',
    ruleUp === 'up: arm0_ctl > arm1_ctl: its last link arm1_ctl, from its origin along its length 30, runs up (0, 30 world px)' &&
      ruleLeft === 'left: arm0_ctl > arm1_ctl: its last link arm1_ctl, from its origin along its length 30, runs left (-30, 15 world px)' &&
      ruleEven.startsWith('none: its chains do not run one way at the tip: arm0_ctl > arm1_ctl: its last link arm1_ctl, from its origin along its length 30, runs as far across as along (18, 18 world px)') &&
      ruleNoLen === "down: arm0_ctl > arm1_ctl: its last link arm1_ctl, which has no length, from arm0_ctl's origin to its own, runs down (0, -15 world px)" &&
      ruleNoAxis === "none: its chains do not run one way at the tip: arm0_ctl > arm1_ctl: no setup-pose axis (a, c) for its last link arm1_ctl in the idle's geometry",
    [ruleUp, ruleLeft, ruleEven, ruleNoLen, ruleNoAxis].join(' | '),
    'issue #322: every figure by hand — length 30 times the axis (0, 1), (-1, 0.5) and (0.6, 0.6); the same chain with the length removed reads the only extent the skeleton states for its end, the shoulder to the elbow, 15 px down; and a geometry that gives an origin but no axis is a named miss, never a direction guessed from the origins',
  );

  const restsUnknown = seatedRun('rests-unknown', { rests: ['sleeve', 'shoes'] });
  const restsStill = seatedRun('rests-still', { not_swinging: ['under'], rests: ['under'] });
  say(
    'CK239_A_RESTS_NAMING_AN_UNKNOWN_PART_A_PART_TIP_OVER_ROOT_DOES_NOT_READ_OR_A_PART_DECLARED_NOT_SWINGING_IS_REFUSED_BEFORE_ANYTHING_IS_BUILT',
    restsUnknown.status === 1 &&
      restsUnknown.fig === null &&
      restsUnknown.out.includes('field "rests"[0]') &&
      restsUnknown.out.includes('names part "sleeve", which parts.json does not list') &&
      restsUnknown.out.includes('REQUIREMENTS_TIP_EXCEPTION') &&
      restsUnknown.out.includes('names part "shoes" (from "full:footwear"), which TIP_OVER_ROOT does not read') &&
      !existsSync(join(dir, 'seated-rests-unknown', 'build')) &&
      restsStill.status === 1 &&
      restsStill.fig === null &&
      restsStill.out.includes('field "rests"[0]') &&
      restsStill.out.includes('names "under", which "not_swinging" names too'),
    `unknown: exit ${restsUnknown.status}; ${restsUnknown.out.split('\n').filter((l) => l.includes('REQUIREMENTS_')).map((l) => l.trim().slice(0, 140)).join(' | ')} | both: exit ${restsStill.status}; ${restsStill.out.split('\n').filter((l) => l.includes('REQUIREMENTS_')).map((l) => l.trim().slice(0, 160)).join(' | ')}`,
    'issue #245: rests resolves by name like its siblings — a part parts.json does not list, or one TIP_OVER_ROOT never reads, excepts nothing and is refused before the build; and not_swinging stays the declaration for a piece with no reading, so a part in both is refused rather than read one way',
  );
}

function runCheckJudgementCases(dir: string, say: ReturnType<typeof counter>['say']): void {
  // Issue #1304: a closed-key run ends when the target opens, even if a
  // later run reaches the same minimum. These keys are independent of rig's writer.
  const twoKeys1304: MotionKey[] = [
    { t: 0, v: [1] }, { t: 1.3, v: [1] }, { t: 1.37, v: [0.12] }, { t: 1.454, v: [0.12] }, { t: 1.614, v: [1] },
    { t: 5.6, v: [1] }, { t: 5.67, v: [0.12] }, { t: 5.754, v: [0.12] }, { t: 5.914, v: [1] }, { t: 8, v: [1] },
  ];
  const probe1304 = (target: { bone: string } | { group: string }, keys = twoKeys1304, property = 'scaley') => ({
    groups: { eyes: ['eye'], other: ['other'] },
    animations: { idle: { duration: 8, tracks: [{ ...target, property, keys }] } },
  });
  const groupRuns1304 = blinkTracks(probe1304({ group: 'eyes' }), new Set(['eye']));
  const boneRuns1304 = blinkTracks(probe1304({ bone: 'eye' }), new Set(['eye']));
  const expectedRuns1304 = (target: { bone: string } | { group: string }) => [
    { target, closed: 0.12, window: [1.37, 1.454] }, { target, closed: 0.12, window: [5.67, 5.754] },
  ];
  const spansOpenGap1304 = groupRuns1304.some((r) => r.window[0] <= 3 && r.window[1] >= 3);
  say('CK1304_BLINK_TRACKS_SPLITS_CLOSED_RUNS_FOR_GROUP_AND_BONE_TARGETS',
    isDeepStrictEqual(groupRuns1304, expectedRuns1304({ group: 'eyes' })) &&
      isDeepStrictEqual(boneRuns1304, expectedRuns1304({ bone: 'eye' })) && !spansOpenGap1304,
    `group ${JSON.stringify(groupRuns1304)}; bone ${JSON.stringify(boneRuns1304)}; spans open gap ${spansOpenGap1304}`,
    'issue #1304: same BlinkTrack shape for each contiguous run; the old first-to-last minimum would incorrectly cover the open interval');
  const single1304 = blinkTracks(probe1304({ bone: 'eye' }, [...twoKeys1304.slice(0, 5), { t: 8, v: [1] }]), new Set(['eye']));
  const open1304 = blinkTracks(probe1304({ bone: 'eye' }, twoKeys1304.map((k) => ({ ...k, v: [1] }))), new Set(['eye']));
  const foreign1304 = blinkTracks(probe1304({ group: 'other' }), new Set(['eye']));
  const wrongProperty1304 = blinkTracks(probe1304({ bone: 'eye' }, twoKeys1304, 'translatey'), new Set(['eye']));
  say('CK1304_BLINK_TRACKS_KEEPS_SCALAR_SHAPE_AND_REJECTS_NONBLINK_TRACKS',
    isDeepStrictEqual(single1304, expectedRuns1304({ bone: 'eye' }).slice(0, 1)) &&
      open1304.length === 0 && foreign1304.length === 0 && wrongProperty1304.length === 0,
    `single ${JSON.stringify(single1304)}; flat ${JSON.stringify(open1304)}; foreign ${JSON.stringify(foreign1304)}; other property ${JSON.stringify(wrongProperty1304)}`,
    'issue #1304: dropping the second blink drops only its record; flat tracks, non-eye groups and non-scale properties cannot create a closed window');

  // The judgement lines (issue #11): each one's bar made to fire on the fixture, by name.
  const judged = (label: string, opts: Parameters<typeof writeCheckRig>[1]): { status: number; out: string; fig: Record<string, unknown> | null } => {
    const r = join(dir, label);
    writeCheckRig(r, opts);
    const res = runCli(['check', '--rig', r, '--out', join(dir, `${label}-out`)]);
    return { ...res, fig: readJsonFile(join(dir, `${label}-out`, 'check.json')) };
  };
  const still = judged('breath-still', { from: ['full:topwear', 'full:footwear'], peak: 0 });
  const stillFail = failLine(still.out, 'CHECK_BREATH_VISIBLE');
  say(
    'CK09_A_TORSO_THE_IDLE_DOES_NOT_MOVE_FAILS_BREATH_VISIBLE_BY_NAME',
    still.status === 1 && onlyFailedCheckBar(still.fig, 'BREATH_VISIBLE') && lineStatus(still.fig, 'BREATH_VISIBLE') === 'FAIL' && stillFail !== null && stillFail.includes('torso') && stillFail.includes('heat mean 0/255') && failLine(still.out, 'CHECK_LOOP_CLOSES') === null,
    `exit ${still.status}; ${checkFixtureLine(still.out, 'BREATH_VISIBLE')}; ${stillFail?.trim() ?? 'no CHECK_BREATH_VISIBLE line'}`,
    'a zero-amplitude breath is a closed loop and an exact seam — the gate and both old bars pass it — so the torso rendered alone is the only thing that sees it does not breathe',
  );
  const walk = judged('breath-feet', { from: ['full:topwear', 'full:footwear'] });
  const feetFail = walk.out.split('\n').filter((l) => l.startsWith('  FAIL  CHECK_BREATH_VISIBLE') && l.includes('feet'));
  const darkFail = failLine(walk.out, 'CHECK_STILL_REGIONS_DARK');
  say(
    'CK10_FEET_ON_A_KEYED_BONE_FAIL_BREATH_VISIBLE_AND_STILL_REGIONS_DARK',
    walk.status === 1 && feetFail.length === 1 && lineStatus(walk.fig, 'BREATH_VISIBLE') === 'FAIL' && lineStatus(walk.fig, 'STILL_REGIONS_DARK') === 'FAIL' && darkFail !== null && darkFail.includes('of the feet') && darkFail.includes(`moves ${IDLE_PEAK} rig px`),
    `exit ${walk.status}; ${feetFail[0]?.trim() ?? 'no feet CHECK_BREATH_VISIBLE line'}; ${darkFail?.trim().slice(0, 160) ?? 'no CHECK_STILL_REGIONS_DARK line'}…`,
    'the fixture\'s footwear part rides the root the idle slides: rendered alone it moves (the feet half of the breath line, bar 0) and in screen space its art moves the slide, by hand (the still-region line), and neither gate can tell',
  );
  // Issue #323: one half present, the other still read — the torso with no footwear, the feet with no topwear; each with a mutant.
  const NO_FEET = 'no part comes from a See-through "footwear" layer, so there are no feet to hold still';
  const NO_TORSO = 'no part comes from a See-through "topwear" layer, so there is no torso to see breathe';
  const breathOf = (fig: Record<string, unknown> | null): Record<string, unknown> => (fig?.BREATH_VISIBLE ?? {}) as Record<string, unknown>;
  const torsoOnly = judged('breath-torso-only', { from: ['full:topwear', 'full:topwear'] });
  const tOnly = breathOf(torsoOnly.fig);
  say(
    'CK302_WITH_NO_FOOTWEAR_THE_TORSO_HALF_IS_STILL_MEASURED_AND_DECIDES_THE_LINE_AND_THE_FEET_HALF_SAYS_SKIP_BY_NAME',
    tOnly.status === 'PASS' &&
      JSON.stringify(Object.keys(tOnly)) === JSON.stringify(['status', 'halves_measured', 'torso_status', 'torso_parts', 'torso_heat_mean', 'torso_floor', 'feet_status', 'feet_reason']) &&
      tOnly.halves_measured === '1 of 2' &&
      tOnly.torso_status === 'PASS' &&
      typeof tOnly.torso_heat_mean === 'number' &&
      tOnly.torso_heat_mean >= BREATH_TORSO_MEAN_FLOOR &&
      tOnly.feet_status === 'SKIP' &&
      tOnly.feet_reason === NO_FEET &&
      failLine(torsoOnly.out, 'CHECK_BREATH_VISIBLE') === null &&
      checkFixtureLine(torsoOnly.out, 'BREATH_VISIBLE').startsWith('BREATH_VISIBLE: PASS — halves_measured 1 of 2; torso_status PASS; torso_parts ') &&
      checkFixtureLine(torsoOnly.out, 'BREATH_VISIBLE').endsWith(`; feet_status SKIP; feet_reason ${NO_FEET}`),
    `${checkFixtureLine(torsoOnly.out, 'BREATH_VISIBLE')}`,
    'issue #323: a figure with no footwear part — feet merged into the legs, out of frame, cut at the knee — still has a torso to read; until #323 the line skipped both halves on the feet\'s absence and said nothing of the torso. Both fixture parts are topwear and ride the root the idle slides, so the torso moves',
  );
  const torsoStill = judged('breath-torso-only-still', { from: ['full:topwear', 'full:topwear'], peak: 0 });
  const tStill = breathOf(torsoStill.fig);
  const tStillFail = failLine(torsoStill.out, 'CHECK_BREATH_VISIBLE');
  say(
    'CK303_WITH_NO_FOOTWEAR_A_TORSO_THE_IDLE_DOES_NOT_MOVE_FAILS_THE_LINE_NAMING_THE_HALF_NOT_MEASURED',
    torsoStill.status === 1 &&
      tStill.status === 'FAIL' &&
      tStill.torso_status === 'FAIL' &&
      tStill.torso_heat_mean === 0 &&
      tStill.feet_status === 'SKIP' &&
      tStillFail !== null &&
      tStillFail.includes('torso "') &&
      tStillFail.includes(`the feet half not measured: ${NO_FEET}`) &&
      tStillFail.includes('heat mean 0/255') &&
      barsNotMet(torsoStill.fig ?? {}).includes('BREATH_VISIBLE'),
    `exit ${torsoStill.status}; ${checkFixtureLine(torsoStill.out, 'BREATH_VISIBLE').slice(0, 120)}; ${tStillFail?.trim() ?? 'no CHECK_BREATH_VISIBLE line'}`,
    'issue #323, the torso half\'s mutant: the same figure with a zero-amplitude idle — the half that is measured decides the line, so its failure is a FAIL by name, not hidden behind the half that is absent',
  );
  const feetOnly = judged('breath-feet-only', { from: ['full:footwear', 'full:footwear'], peak: 0 });
  const fOnly = breathOf(feetOnly.fig);
  say(
    'CK304_WITH_NO_TOPWEAR_THE_FEET_HALF_IS_STILL_MEASURED_AND_DECIDES_THE_LINE_AND_THE_TORSO_HALF_SAYS_SKIP_BY_NAME',
    fOnly.status === 'PASS' &&
      JSON.stringify(Object.keys(fOnly)) === JSON.stringify(['status', 'halves_measured', 'torso_status', 'torso_reason', 'feet_status', 'feet_parts', 'feet_heat_max', 'feet_ceiling']) &&
      fOnly.halves_measured === '1 of 2' &&
      fOnly.torso_status === 'SKIP' &&
      fOnly.torso_reason === NO_TORSO &&
      fOnly.feet_status === 'PASS' &&
      fOnly.feet_heat_max === 0 &&
      failLine(feetOnly.out, 'CHECK_BREATH_VISIBLE') === null &&
      checkFixtureLine(feetOnly.out, 'BREATH_VISIBLE').startsWith(`BREATH_VISIBLE: PASS — halves_measured 1 of 2; torso_status SKIP; torso_reason ${NO_TORSO}; feet_status PASS; feet_parts `),
    `${checkFixtureLine(feetOnly.out, 'BREATH_VISIBLE')}`,
    'issue #323, the reverse: with no topwear part the feet are still read against their bar (max heat 0); the fixture\'s idle moves nothing, so the feet hold still',
  );
  const feetWalk = judged('breath-feet-only-walk', { from: ['full:footwear', 'full:footwear'] });
  const fWalk = breathOf(feetWalk.fig);
  const fWalkFail = failLine(feetWalk.out, 'CHECK_BREATH_VISIBLE');
  say(
    'CK305_WITH_NO_TOPWEAR_FEET_ON_A_KEYED_BONE_FAIL_THE_LINE_NAMING_THE_HALF_NOT_MEASURED',
    feetWalk.status === 1 &&
      fWalk.status === 'FAIL' &&
      fWalk.feet_status === 'FAIL' &&
      typeof fWalk.feet_heat_max === 'number' &&
      fWalk.feet_heat_max > 0 &&
      fWalk.torso_status === 'SKIP' &&
      fWalkFail !== null &&
      fWalkFail.includes('feet "') &&
      fWalkFail.includes(`the torso half not measured: ${NO_TORSO}`) &&
      barsNotMet(feetWalk.fig ?? {}).includes('BREATH_VISIBLE'),
    `exit ${feetWalk.status}; ${checkFixtureLine(feetWalk.out, 'BREATH_VISIBLE').slice(0, 160)}; ${fWalkFail?.trim() ?? 'no CHECK_BREATH_VISIBLE line'}`,
    'issue #323, the feet half\'s mutant: the same figure on the idle that slides the root its parts ride — the feet move, and the half that is measured fails the line by name',
  );
  const neither = judged('breath-neither', { from: ['full:neck', 'full:neck'] });
  const nLine = breathOf(neither.fig);
  say(
    'CK306_WITH_NEITHER_TOPWEAR_NOR_FOOTWEAR_THE_LINE_IS_THE_SKIP_IT_WAS',
    JSON.stringify(nLine) === JSON.stringify({ status: 'SKIP', reason: NO_TORSO }) && checkFixtureLine(neither.out, 'BREATH_VISIBLE') === `BREATH_VISIBLE: SKIP — ${NO_TORSO}` && failLine(neither.out, 'CHECK_BREATH_VISIBLE') === null,
    `${checkFixtureLine(neither.out, 'BREATH_VISIBLE')}`,
    'issue #323: with no half to read the line says SKIP with its reason, as before — never a pass, and never a "1 of 2"',
  );

  const slide = judged('tip-slide', { from: ['head:face', 'full:handwear-r'], peak: 8 });
  const tipFail = failLine(slide.out, 'CHECK_TIP_OVER_ROOT');
  say(
    'CK11_A_SLEEVE_THAT_SLIDES_WHOLE_FAILS_TIP_OVER_ROOT',
    slide.status === 1 && onlyFailedCheckBar(slide.fig, 'TIP_OVER_ROOT') && tipFail !== null && tipFail.includes('(ratio undefined: nothing moves against `root`; in the world ') && /in the world [0-9.]+ and [0-9.]+, ratio 1\)/.test(tipFail),
    `exit ${slide.status}; ${tipFail?.trim() ?? 'no CHECK_TIP_OVER_ROOT line'}`,
    'a sleeve translated whole has its tip travel exactly as far as its root — the swing a chain is for is absent; since issue #987 the halves are read against the bone the part hangs from (`root`, which the slide moves), where nothing moves, and the world ratio 1 is beside it',
  );

  // Issue #262: the failing line names a root the breath carries. The planted skirt: its waistband on `chest`, which
  // the idle lifts 4 rig px, its hem on `hem`, which sways 1 px across; the root half rises with the breath and the
  // tip half does not. Its negatives: the same skirt with no sway (the breath held still, the tip moves nothing,
  // so the chain is what fails), and CK11's sleeve, a region the root's slide carries whole — both keep the
  // chain's line.
  const carriedRun = judged('tip-carried', { from: ['full:bottomwear', 'full:topwear'], peak: 0, carried: { breath: 4, sway: 1 } });
  const carriedFail = failLine(carriedRun.out, 'CHECK_TIP_OVER_ROOT');
  const carriedRow = ((carriedRun.fig?.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? []).find((r) => r.part === 'back');
  const stillHem = judged('tip-carried-still', { from: ['full:bottomwear', 'full:topwear'], peak: 0, carried: { breath: 4, sway: 0 } });
  const stillHemFail = failLine(stillHem.out, 'CHECK_TIP_OVER_ROOT');
  const chainWords = "the chain's amplitudes do not grow toward the tip, or the mesh is not weighted to the chain";
  say(
    'CK116_A_ROOT_THE_BREATH_CARRIES_IS_NAMED_WITH_ITS_CARRIER_AND_A_ROOT_THAT_SLIDES_WITH_ITS_TIP_IS_NOT',
    carriedRun.status === 1 &&
      carriedFail !== null &&
      /the root travels with the breath \([0-9.]+ px of 4 px\): it is carried by `chest`, which moves it more than the tip/.test(carriedFail) &&
      !carriedFail.includes(chainWords) &&
      carriedRow?.carried_by === 'chest' &&
      carriedRow?.breath_rig_px === 4 &&
      typeof carriedRow?.root_without_breath_rig_px === 'number' &&
      typeof carriedRow?.tip_without_breath_rig_px === 'number' &&
      (carriedRow.tip_without_breath_rig_px as number) >= TIP_RATIO_FLOOR * (carriedRow.root_without_breath_rig_px as number) &&
      stillHem.status === 1 &&
      stillHemFail !== null &&
      stillHemFail.includes(chainWords) &&
      !stillHemFail.includes('travels with the breath') &&
      tipFail !== null &&
      tipFail.includes(chainWords) &&
      !tipFail.includes('travels with the breath'),
    `carried: exit ${carriedRun.status}; ${carriedFail?.trim() ?? 'no CHECK_TIP_OVER_ROOT line'}; row ${JSON.stringify(carriedRow ?? null)} | no sway: ${stillHemFail?.trim() ?? 'no CHECK_TIP_OVER_ROOT line'} | CK11's slide: ${tipFail?.trim().slice(-120) ?? 'no line'}`,
    "issue #262: scarf's skirt failed at 0.300 because its waistband rode chest, and the line blamed the chain's amplitudes; the line now names the carrier when the part posed with the breath held still passes the bar — the bar's own margin — and keeps the chain's words when it does not",
  );

  // Issue #351 item 1: when the breath carries the root AND the part with the breath's translate held still is still
  // below the bar (because the top vertices also share weight with `hem` so the chain's tip/root ratio is < 1.4725),
  // the refusal names both the breath carrier (`chest`) and the still-below-the-bar ratio instead of hiding the
  // carrier behind the generic chain words.
  const bothDir = join(dir, 'tip-carried-both');
  writeCheckRig(bothDir, { from: ['full:bottomwear', 'full:topwear'], peak: 0, carried: { breath: 4, sway: 1 } });
  const bothRig = JSON.parse(readFileSync(join(bothDir, 'rig.json'), 'utf8')) as {
    skins: { default: { back: { back: { weights: Array<Array<{ bone: string; x: number; y: number; weight: number }>> } } } };
  };
  const w0 = bothRig.skins.default.back.back.weights;
  w0[0] = [
    { ...w0[0][0], weight: 0.5 },
    { ...w0[3][0], y: w0[0][0].y, weight: 0.5 },
  ];
  w0[1] = [
    { ...w0[1][0], weight: 0.5 },
    { ...w0[2][0], y: w0[1][0].y, weight: 0.5 },
  ];
  writeFileSync(join(bothDir, 'rig.json'), `${JSON.stringify(bothRig, null, 2)}\n`);
  const bothRes = runCli(['check', '--rig', bothDir, '--out', join(dir, 'tip-carried-both-out')]);
  const bothFail = failLine(bothRes.out, 'CHECK_TIP_OVER_ROOT');
  say(
    'CK118_A_BREATH_CARRIED_ROOT_WHOSE_HELD_CHAIN_IS_STILL_BELOW_THE_BAR_NAMES_BOTH_CAUSES',
    bothRes.status === 1 &&
      bothFail !== null &&
      bothFail.includes('it is carried by `chest`, which moves it more than the tip') &&
      bothFail.includes('which is still below the bar (ratio ') &&
      bothFail.includes('drop the segment on `chest` from `meshes.back.segments`'),
    `exit ${bothRes.status}; ${bothFail?.trim() ?? 'no CHECK_TIP_OVER_ROOT line'}`,
    'issue #351: when the breath carries the root and the held-still mesh is also below the bar, breathCarrier previously returned null and blamed only the chain\'s amplitudes; it now names the carrier and the held-still ratio together',
  );

  // CK1309..CK1312 allocated after the live CK00..CK1308 tree scan (#1358).
  // A breathing child of s0 is a sibling of s1_ctl. Its lower-segment root stays on-chain at stress setup,
  // but its local translate carries the upper art more than the tip on idle. No corpus or sampled magnitude is expected.
  const breathingChain1358 = (label: string, lowerRoot: 'chest' | 'root' | 's1') => {
    const home = join(dir, `tip-breath-chain-${label}`);
    writeCheckRig(home, { from: ['full:handwear-r', 'head:face'], peak: 0, hung: { carry: 0, swing: 1, pivot: 'top' } });
    const rig = JSON.parse(readFileSync(join(home, 'rig.json'), 'utf8')) as {
      bones: unknown[];
      slots: Array<{ name: string; bone: string }>;
      skins: { default: { back: { back: { uvs: number[]; triangles: number[]; hull: number;
        weights: Array<Array<{ bone: string; x: number; y: number; weight: number }>> } } } };
    };
    rig.bones = [
      { name: 'root', x: 0, y: 0 },
      { name: 's0_ctl', parent: 'root', x: -5, y: 80, rotation: -90 },
      { name: 's0', parent: 's0_ctl', x: 0, y: 0, length: 40 },
      { name: 'chest_ctl', parent: 's0', x: 20, y: 0 },
      { name: 'chest', parent: 'chest_ctl', x: 0, y: 0 },
      { name: 's1_ctl', parent: 's0', x: 40, y: 0 },
      { name: 's1', parent: 's1_ctl', x: 0, y: 0, length: 40 },
    ];
    // The weighted mesh's slot rides an unkeyed bone; no A15 exemption or irrelevant zero root key.
    for (const slot of rig.slots) slot.bone = slot.name === 'back' ? 's0' : 'root';
    const corners = [[-20, 80], [10, 80], [10, 60], [10, 0], [-20, 0], [-20, 60]];
    const mesh = rig.skins.default.back.back;
    mesh.uvs = [0, 0, 1, 0, 1, 0.25, 1, 1, 0, 1, 0, 0.25];
    mesh.triangles = [0, 1, 2, 2, 5, 0, 5, 2, 3, 3, 4, 5];
    mesh.hull = 6;
    mesh.weights = corners.map(([x, y], i) => {
      const bone = i < 2 ? 's0' : i === 2 || i === 5 ? lowerRoot : 's1';
      // Setup links point down: their local (x,y) is (originY-worldY, worldX+5), by hand.
      const local = bone === 'root' ? { x, y } : { x: (bone === 's0' ? 80 : bone === 's1' ? 40 : 60) - y, y: x + 5 };
      return [{ bone, ...local, weight: 1 }];
    });
    const motion = JSON.parse(readFileSync(join(home, 'motion.json'), 'utf8')) as { animations: { idle: { tracks: unknown[] } } };
    const sine = (amp: number, phase: number) => Array.from({ length: 9 }, (_, k) => ({ t: k / 8, v: [Math.round(amp * Math.sin(2 * Math.PI * (k / 8 - phase)) * 1e6) / 1e6] }));
    motion.animations.idle.tracks = [
      { bone: 's0_ctl', property: 'rotate', keys: sine(1, 0) },
      { bone: 's1_ctl', property: 'rotate', keys: sine(1.2, 0.125) },
      { bone: 'chest_ctl', property: 'translatey', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [4] }, { t: 1, v: [0] }] },
    ];
    writeFileSync(join(home, 'rig.json'), JSON.stringify(rig));
    writeFileSync(join(home, 'motion.json'), JSON.stringify(motion));
    const out = join(home, 'checked');
    const result = runCli(['check', '--rig', home, '--out', out]);
    const figures = readJsonFile(join(out, 'check.json'));
    const tip = figures?.TIP_OVER_ROOT as { status?: string; ratio_floor?: number; parts?: Array<{ ratio?: number; carried_by?: string }> } | undefined;
    const stress = figures?.STRESS_OFF_CHAIN as { status?: string; bar?: number; per_part?: Array<{ off_chain?: Array<{ bone: string }>; poses?: Array<{ reading?: number }> }> } | undefined;
    return { ...result, tip, stress, ratio: tip?.parts?.[0]?.ratio, fail: failLine(result.out, 'CHECK_TIP_OVER_ROOT'),
      poses: stress?.per_part?.[0]?.poses?.map(p => p.reading) ?? [], off: stress?.per_part?.[0]?.off_chain?.map(p => p.bone) ?? [],
      detail: `${label}: exit ${result.status}, TIP ${JSON.stringify(tip)}, STRESS ${JSON.stringify(stress)}` };
  };
  const baseline1358 = breathingChain1358('baseline', 'chest');
  const rebound1358 = breathingChain1358('root-to-hang', 'root');
  const next1358 = breathingChain1358('next-link', 's1');
  const rigidStress1358 = (r: typeof baseline1358): boolean => r.stress?.status === 'PASS' && r.stress.bar === STRESS_RIGID &&
    r.poses.length === STRESS_TURNS.length && r.poses.every(value => value === STRESS_RIGID);
  const passingTip1358 = (r: typeof baseline1358): boolean => r.tip?.status === 'PASS' && r.tip.ratio_floor === TIP_RATIO_FLOOR &&
    typeof r.ratio === 'number' && r.ratio >= TIP_RATIO_FLOOR;
  const why1358 = 'issue #1358: the same synthetic lower-segment root stays within the keyed chain or is pinned to its hang bone; expectations use the defined bars, never sampled ratios';
  say('CK1309_A_BREATHING_CHILD_INSIDE_A_KEYED_CHAIN_FAILS_TIP_AND_PASSES_STRESS',
    baseline1358.status === 1 && baseline1358.tip?.status === 'FAIL' && baseline1358.tip.ratio_floor === TIP_RATIO_FLOOR &&
      typeof baseline1358.ratio === 'number' && baseline1358.ratio < TIP_RATIO_FLOOR &&
      baseline1358.tip.parts?.[0]?.carried_by === 'chest' && rigidStress1358(baseline1358), baseline1358.detail, why1358);
  say('CK1310_REBINDING_THE_LOWER_ROOT_TO_THE_HANG_BONE_TRADES_TIP_FOR_STRESS',
    rebound1358.status === 1 && passingTip1358(rebound1358) && rebound1358.stress?.status === 'FAIL' &&
      rebound1358.poses.length === STRESS_TURNS.length && rebound1358.poses.every(value => typeof value === 'number' && value > STRESS_RIGID) &&
      rebound1358.off.join(',') === 'root', rebound1358.detail, why1358);
  say('CK1311_THE_NEXT_CHAIN_LINK_MEETS_BOTH_BARS',
    next1358.status === 0 && passingTip1358(next1358) && rigidStress1358(next1358), next1358.detail, why1358);
  say('CK1312_TIP_REMEDIES_RETAIN_EXISTING_BRANCHES_NAME_MEASURED_OPTIONS_AND_REQUIRE_STRESS_RECHECK',
    baseline1358.fail !== null && baseline1358.fail.includes('bind the root to `root`, the bone the part hangs from') &&
      baseline1358.fail.includes('can fail STRESS_OFF_CHAIN while passing TIP_OVER_ROOT') &&
      baseline1358.fail.includes('lower segment on `chest` to its existing carrier `s1` under the next keyed link `s1_ctl`') &&
      baseline1358.fail.includes("moving `chest_ctl`'s translate to `root`, the bone the part hangs from or an ancestor") &&
      baseline1358.fail.includes('re-check STRESS_OFF_CHAIN after every remedy') &&
      [tipFail, carriedFail, bothFail, stillHemFail].every(line => line?.includes('re-check STRESS_OFF_CHAIN after every remedy')) &&
      Buffer.byteLength(baseline1358.fail, 'utf8') < PRINTED_LINE_LIMIT,
    baseline1358.fail ?? 'no TIP refusal', why1358);

  // Issue #987: the halves are read in the frame of the bone the part hangs from. The planted sleeves hang on a
  // two-link chain under `chest`, which the idle carries 4 rig px across (fixtures/checkrig.ts `hung`): one rides
  // it rigid, one turns about its middle (a pendulum), one trails the carry on keyed links with physics children
  // (the rig stage's control layer), and one trails it on a physics-only chain with no rotate keys.
  const HUNG_FROM: [string, string] = ['full:handwear-r', 'full:topwear'];
  const hungRun = (label: string, hung: NonNullable<Parameters<typeof writeCheckRig>[1]>['hung']) => {
    const res = judged(label, { from: HUNG_FROM, peak: 0, hung });
    const line = res.fig?.TIP_OVER_ROOT as { status?: string; instrument?: string; parts?: Array<Record<string, unknown>> } | undefined;
    return { ...res, line, row: line?.parts?.find((r) => r.part === 'back'), fail: failLine(res.out, 'CHECK_TIP_OVER_ROOT') };
  };
  const physics = { strength: 200, inertia: 0.3 };
  const rigidS = hungRun('tip-hung-rigid', { carry: 4, swing: 0, pivot: 'top' });
  const pendS = hungRun('tip-hung-pendulum', { carry: 4, swing: 11.5, pivot: 'mid', physics });
  const trailS = hungRun('tip-hung-trailing', { carry: 4, swing: -2.865, pivot: 'top', physics });
  const heavyS = hungRun('tip-hung-heavy', { carry: 4, swing: 0, pivot: 'top', physics: { strength: 20, inertia: 1 } });
  const tipNum = (r: Record<string, unknown> | undefined, k: string): number => (typeof r?.[k] === 'number' ? (r[k] as number) : NaN);
  say(
    'CK987_A_SLEEVE_IS_READ_AGAINST_THE_BONE_IT_HANGS_FROM_RIGID_AND_PENDULUM_FAIL_A_TRAILING_ONE_PASSES',
    rigidS.line?.instrument === TIP_INSTRUMENT &&
      rigidS.fail !== null &&
      rigidS.row?.ratio === null &&
      rigidS.row?.root_rig_px === 0 &&
      rigidS.row?.tip_rig_px === 0 &&
      rigidS.row?.world_ratio === 1 &&
      rigidS.fail.includes('nothing in it moves against `s0`: it rides that bone whole') &&
      rigidS.fail.includes('`"not_swinging": ["back"]`') &&
      pendS.fail !== null && !pendS.fail.includes('"not_swinging"') &&
      pendS.row?.hang_from === 'chest' &&
      tipNum(pendS.row, 'ratio') < TIP_RATIO_FLOOR &&
      tipNum(pendS.row, 'world_ratio') >= TIP_RATIO_FLOOR &&
      trailS.fail === null &&
      trailS.row?.hang_from === 'chest' &&
      tipNum(trailS.row, 'ratio') >= TIP_RATIO_FLOOR &&
      tipNum(trailS.row, 'world_ratio') < 1 &&
      heavyS.fail === null &&
      heavyS.row?.hang_from === 'chest' &&
      tipNum(heavyS.row, 'ratio') >= TIP_RATIO_FLOOR &&
      tipNum(heavyS.row, 'world_ratio') < 1,
    [rigidS, pendS, trailS, heavyS].map((r, i) => `${['rigid', 'pendulum', 'trailing (keyed, physics children)', 'heavy (physics only)'][i]}: ${JSON.stringify(r.row ?? null)}`).join(' | '),
    "issue #987: in the world a sleeve that trails its body's carry reads below the floor — its tip's lag cancels the carry — and a heavier sleeve reads lower, while a pendulum that turns about its middle reads above it. Against the bone the part hangs from, the carry is taken out: the rigid sleeve moves nothing (0 / 0, a still root and tip read as 0 at the line's precision), the pendulum's halves move alike (about 1), and both trailing sleeves pass by their tip. The world reading stays in the row",
  );
  // The hang bone's walk, on rig.json alone (issue #987): the rig stage's control layer (`<link>_ctl` keyed, its
  // child driven by physics, the mesh bound to the child), and a physics-only chain with no rotate keys, each land on
  // the body bone; a part on a body bone stays there, and a part on a bone nothing drives stays on that bone.
  const sinKeys = (a: number): Array<{ t: number; v: number[] }> => [0, 1, 2, 3, 4].map((k) => ({ t: k / 4, v: [a * Math.sin((Math.PI * k) / 2)] }));
  const hangRig = (bones: Array<[string, string | null]>, bound: string[], physicsOn: string[]): Record<string, unknown> => ({
    bones: bones.map(([name, parent]) => ({ name, ...(parent === null ? {} : { parent }) })),
    slots: [{ name: 'sleeve', bone: bound[0] }],
    skins: { default: { sleeve: { sleeve: { type: 'mesh', weights: [bound.map((bone) => ({ bone, x: 0, y: 0, weight: 1 / bound.length }))] } } } },
    constraints: physicsOn.map((bone) => ({ type: 'physics', name: `${bone}_phys`, bone })),
  });
  const keyedMotion = (bones: string[]): Record<string, unknown> => ({ animations: { idle: { duration: 1, tracks: bones.map((bone) => ({ bone, property: 'rotate', keys: sinKeys(2) })) } } });
  const ctlLayer = hangRig([['root', null], ['chest_ctl', 'root'], ['chest', 'chest_ctl'], ['s0_ctl', 'chest'], ['s0', 's0_ctl'], ['s1_ctl', 's0'], ['s1', 's1_ctl']], ['s0', 's1'], ['s0', 's1']);
  const ctlNoPhys = { ...ctlLayer, constraints: [] };
  const physOnly = hangRig([['root', null], ['chest', 'root'], ['arm', 'chest'], ['s0', 'arm'], ['s1', 's0']], ['s0', 's1'], ['s0', 's1']);
  const onBody = hangRig([['root', null], ['chest', 'root'], ['s0_ctl', 'chest'], ['s0', 's0_ctl']], ['chest', 's0'], []);
  const walks = {
    ctl: hangBone(ctlLayer, keyedMotion(['chest_ctl', 's0_ctl', 's1_ctl']), 'sleeve'),
    ctlNoPhys: hangBone(ctlNoPhys, keyedMotion(['s0_ctl', 's1_ctl']), 'sleeve'),
    physOnly: hangBone(physOnly, { animations: { idle: { duration: 1, tracks: [] } } }, 'sleeve'),
    onBody: hangBone(onBody, keyedMotion(['s0_ctl']), 'sleeve'),
    still: hangBone(physOnly, { animations: { idle: { duration: 1, tracks: [] } } }, 'nothing'),
  };
  say(
    'CK988_THE_HANG_BONE_WALKS_UP_THROUGH_KEYED_LINKS_AND_PHYSICS_LINKS_TO_THE_BODY_BONE',
    walks.ctl === 'chest' && walks.ctlNoPhys === 'chest' && walks.physOnly === 'arm' && walks.onBody === 'chest' && walks.still === null,
    `control layer with physics children -> ${walks.ctl}; the same without physics -> ${walks.ctlNoPhys}; physics-only chain -> ${walks.physOnly}; bound to chest and a link -> ${walks.onBody}; a part bound to nothing -> ${walks.still}`,
    "issue #987's ruling: from the deepest common ancestor-or-self of the bound bones, walk up while the bone is a link — of a chain CHAIN_LAG reads (`chest_ctl` alone is not one: a chain is two keyed links), or a bone a physics constraint drives — to the first that is not; no bone is read by its name. The walk starts from the link when the common bone is the link's control twin (at its origin, unturned, unscaled, keyed by no track — Option A, ruled on #987), so the control layer without physics children lands on `chest` too; the twin step is taken only at the start, so `chest`, `chest_ctl`'s twin, is where the walk stops",
  );

  // Issue #1308 Stage B: a pinned carrier is a different failure from a
  // moving carrier whose cloth rides it whole. Both remain failed readings.
  const pinned1308 = hungRun('tip-hung-pinned', { carry: 0, swing: 0, pivot: 'top' });
  const pinnedFail1308 = failLine(pinned1308.out, 'CHECK_CARRIER_NOT_EXCITED');
  const pinnedDetail1308 = 'the art in its lower half travels 0 rig px and in its upper half 0 rig px against `s0`, the bone it hangs from; root-to-carrier chain [`root` > `chest_ctl` > `chest` > `s0`] has no measured world translation or affine motion on the sampled idle frames; a moving carrier or ancestor is required to measure trailing motion — excite that chain and measure again; if this part is meant to stay still, list it in the requirements JSON passed to `--requirements` as `"not_swinging": ["back"]` (remove this part from `rises` and `rests` if listed there)';
  say('CK1308_PINNED_CARRIER_FAILS_NAMING_THE_STATIC_ROOT_TO_CARRIER_CHAIN',
    pinned1308.status === 1 && pinned1308.line?.status === 'FAIL' && pinned1308.fig?.PASS === false &&
      pinned1308.row?.root_rig_px === 0 && pinned1308.row.tip_rig_px === 0 &&
      pinned1308.row.measured_driver === 'none' && pinned1308.row.row_kind === 'finding' &&
      isDeepStrictEqual(pinned1308.row.carrier_chain, ['root', 'chest_ctl', 'chest', 's0']) &&
      pinned1308.fail === null && pinnedFail1308?.trim() === `FAIL  CHECK_CARRIER_NOT_EXCITED: part "back", box 4,0 30x80 rig px, posed by the idle's geometry — ${pinnedDetail1308} (see rig-parts guide CHECK_CARRIER_NOT_EXCITED)` &&
      Buffer.byteLength(pinnedFail1308 ?? '', 'utf8') < PRINTED_LINE_LIMIT,
    `exit ${pinned1308.status}; ${pinnedFail1308?.trim() ?? 'no CHECK_CARRIER_NOT_EXCITED line'}; row ${JSON.stringify(pinned1308.row)}`,
    'the existing hung fixture with zero carry and zero swing has a measured static chain; 0 / 0 stays a failure before the unchanged art-grid floor');
  const skirtRoot1308 = join(dir, 'tip-pinned-skirt');
  mkdirSync(skirtRoot1308);
  const pinnedSkirt1308 = clothBuild(skirtRoot1308, 'pinned', constraints =>
    constraints.map(constraint => constraint.type === 'physics' ? { ...constraint, wind: 0, gravity: 0 } : constraint));
  const skirtFigures1308 = readJsonFile(join(pinnedSkirt1308.checkOut, 'check.json'));
  const skirtLine1308 = skirtFigures1308?.TIP_OVER_ROOT as { status?: string; parts?: Array<Record<string, unknown>> } | undefined;
  const skirtRow1308 = skirtLine1308?.parts?.find(row => row.part === 'skirt');
  const skirtFail1308 = (pinnedSkirt1308.check?.out ?? '').split('\n').find(line =>
    line.startsWith('  FAIL  CHECK_CARRIER_NOT_EXCITED: part "skirt",'));
  say('CK1308_PINNED_WAIST_SKIRT_FAILS_NAMING_THE_STATIC_ROOT_TO_HIP_CHAIN',
    pinnedSkirt1308.rig.status === 0 && pinnedSkirt1308.check?.status === 1 && skirtFigures1308?.PASS === false &&
      skirtLine1308?.status === 'FAIL' && skirtRow1308?.row_kind === 'finding' &&
      skirtRow1308.hang_from === 'hip' && skirtRow1308.root_rig_px === 0 && skirtRow1308.tip_rig_px === 0 &&
      skirtRow1308.ratio === null && skirtRow1308.measured_driver === 'none' &&
      isDeepStrictEqual(skirtRow1308.carrier_chain, ['root', 'hip']) && !('unmeasured' in skirtRow1308) &&
      skirtFail1308 !== undefined && skirtFail1308.includes('root-to-carrier chain [`root` > `hip`] has no measured world translation or affine motion on the sampled idle frames') &&
      !(pinnedSkirt1308.check.out.split('\n').some(line => line.startsWith('  FAIL  CHECK_TIP_OVER_ROOT: part "skirt",'))),
    `rig exit ${pinnedSkirt1308.rig.status}; check exit ${pinnedSkirt1308.check?.status ?? 'not run'}; ${skirtFail1308?.trim() ?? 'no CHECK_CARRIER_NOT_EXCITED for skirt'}; row ${JSON.stringify(skirtRow1308)}`,
    'the existing cloth fixture keeps its pinned waist and generated rig; zero physics wind and gravity leave the hip ancestors and skirt still, so the skirt 0 / 0 remains FAIL under the named static-carrier diagnosis');
  say('CK1308_MOVING_CARRIERS_KEEP_THE_OLD_RIGID_FAILURE_AND_TRAILING_PASS',
    rigidS.fail !== null && rigidS.line?.status === 'FAIL' && trailS.line?.status === 'PASS' && heavyS.line?.status === 'PASS' &&
      [rigidS, pendS, trailS, heavyS].every(result => failLine(result.out, 'CHECK_CARRIER_NOT_EXCITED') === null &&
        !('carrier_chain' in (result.row ?? {})) && !('measured_driver' in (result.row ?? {}))),
    [rigidS, pendS, trailS, heavyS].map(result => JSON.stringify(result.row)).join(' | '),
    'CK987 controls retain their code, figures and row shape, including inherited carry and physics-only chain motion');

  // Hand-computable world poses on CK988's chain, independent of animation
  // tracks: a keyed-but-pinned rig is static; unkeyed measured motion is not.
  const chain1308 = ['root', 'chest_ctl', 'chest'];
  const pose1308 = (changes: Record<string, Partial<BoneWorld>> = {}) =>
    chain1308.map(name => ({ name, a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0, ...changes[name] }));
  const geometry1308 = (changes: Record<string, Partial<BoneWorld>> = {}): IdleGeometry => ({
    meshes: [], frames: [0, 1, 2].map(index => ({ index, attachments: [] })), viewport: null,
    setupBones: pose1308(), frameBones: [pose1308(), pose1308(changes), pose1308()], times: [0, 0.5, 1],
  });
  const static1308 = carrierExcitation(ctlLayer, geometry1308(), 'chest');
  const ancestor1308 = carrierExcitation(ctlLayer, geometry1308({ chest_ctl: { worldY: 2 } }), 'chest');
  const inherited1308 = carrierExcitation(ctlLayer, geometry1308({ root: { worldX: 2 }, chest_ctl: { worldX: 2 }, chest: { worldX: 2 } }), 'chest');
  const physicsRig1308 = { ...ctlLayer, constraints: [{ type: 'physics', name: 'chest_phys', bone: 'chest' }] };
  const physics1308 = carrierExcitation(physicsRig1308, geometry1308({ chest: { a: 0, b: -1, c: 1, d: 0 } }), 'chest');
  say('CK1308_MEASURED_INHERITED_AND_PHYSICS_MOTION_COUNTS_WITHOUT_KEYS',
    isDeepStrictEqual(static1308, { chain: chain1308, driver: null }) && ancestor1308?.driver === 'chest_ctl' &&
      inherited1308?.driver === 'chest' && physics1308?.driver === 'chest',
    JSON.stringify({ static: static1308, ancestor: ancestor1308, inherited: inherited1308, physics: physics1308 }),
    'the measurement takes no motion/key input: a 2-unit inherited translation and a 90-degree physics pose count; the nearest measured moving bone is named');
  const affine1308 = [
    { a: 0, b: -1, c: 1, d: 0 }, { a: 2 }, { d: 2 }, { b: 0.25 }, { c: 0.25 },
  ].map(change => carrierExcitation(ctlLayer, geometry1308({ chest: change }), 'chest'));
  const low1308 = carrierExcitation(ctlLayer, geometry1308({ chest: { worldX: 0.0004, a: 1.0004 } }), 'chest');
  const high1308 = [
    { worldX: 0.0006 }, { a: 1.0006 }, { worldX: 0.0004, worldY: 0.0004 }, { b: 0.0004, d: 1.0004 },
  ].map(change => carrierExcitation(ctlLayer, geometry1308({ chest: change }), 'chest'));
  say('CK1308_AFFINE_ONLY_MOTION_COUNTS_AT_STATIONARY_ORIGINS_WITH_TRAVEL_ZEROING',
    affine1308.every(result => result?.driver === 'chest') && low1308?.driver === null &&
      high1308.every(result => result?.driver === 'chest'),
    JSON.stringify({ affine: affine1308, belowPrecision: low1308, abovePrecision: high1308 }),
    'rotation, either scale column and either shear column move while origins remain fixed; 0.0004 rounds to zero and 0.0006 or hypot(0.0004, 0.0004) does not');
  const incomplete1308: IdleGeometry[] = [];
  for (const index of [0, 1, 2]) {
    const geo = geometry1308();
    (geo.frameBones as Array<Array<{ name: string }>>)[index] = pose1308().filter(b => b.name !== 'chest_ctl');
    incomplete1308.push(geo);
  }
  const missingCarrier1308 = geometry1308();
  (missingCarrier1308.frameBones as Array<Array<{ name: string }>>)[1] = pose1308().filter(b => b.name !== 'chest');
  const badAffine1308 = geometry1308({ chest: { d: NaN } });
  const missingAffine1308 = geometry1308();
  (missingAffine1308.frameBones as Array<Array<Record<string, unknown>>>)[1] = pose1308().map(b => {
    const row: Record<string, unknown> = { ...b };
    if (b.name === 'chest') delete row.d;
    return row;
  });
  const duplicate1308 = geometry1308();
  (duplicate1308.frameBones as unknown[][])[1] = [...pose1308(), pose1308()[2]];
  const unavailable1308 = [
    ...incomplete1308, missingCarrier1308, badAffine1308, missingAffine1308, duplicate1308,
    geometry1308({ chest: { d: 0 } }), { ...geometry1308(), setupBones: [] },
    { ...geometry1308(), frameBones: [] }, { ...geometry1308(), frames: [], frameBones: [] },
    { ...geometry1308(), frames: [{ index: 0, attachments: [] }], frameBones: [pose1308()] },
  ].map(geo => carrierExcitation(ctlLayer, geo, 'chest'));
  const unknownParent1308 = { bones: [{ name: 'chest', parent: 'missing' }] };
  const cycle1308 = { bones: [{ name: 'root', parent: 'chest' }, { name: 'chest', parent: 'root' }] };
  say('CK1308_INCOMPLETE_TRANSFORMS_OR_ANCESTRY_ARE_UNAVAILABLE_NEVER_STATIC',
    unavailable1308.every(result => result === null) && carrierExcitation(ctlLayer, null, 'chest') === null &&
      carrierExcitation(ctlLayer, geometry1308(), null) === null &&
      carrierExcitation(unknownParent1308, geometry1308(), 'chest') === null && carrierExcitation(cycle1308, geometry1308(), 'chest') === null,
    JSON.stringify(unavailable1308),
    'missing ancestor on any sampled frame, carrier, affine field or setup, invalid or duplicate transforms, short exports and broken ancestry cannot produce driver none');

  // Keep the ordinary geometry and attachments, remove only one ancestor's
  // transform before check reads the idle export. The old failure must survive.
  const live1308 = rigcRunnerAt(suiteRigc(), spawnRigc);
  let planted1308 = false;
  const incompleteRunner1308: RigcRunner = args => {
    const result = live1308(args);
    if (result.status === 0 && args[0] === 'render' && args.includes('--geometry') && args[args.indexOf('--animation') + 1] === 'idle') {
      const path = join(args[args.indexOf('--out') + 1], 'idle', GEOMETRY_FILE);
      const geo = JSON.parse(readFileSync(path, 'utf8')) as { frames: Array<{ bones: Array<{ name: string }> }> };
      geo.frames[0].bones = geo.frames[0].bones.filter(b => b.name !== 'chest_ctl');
      writeFileSync(path, JSON.stringify(geo));
      planted1308 = true;
    }
    return result;
  };
  const incompleteReport1308 = runCheck(join(dir, 'tip-hung-pinned'), join(dir, 'tip-hung-incomplete-out'), incompleteRunner1308,
    undefined, DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
  const incompleteLine1308 = incompleteReport1308.figures.TIP_OVER_ROOT as { status: string; parts?: Array<Record<string, unknown>> };
  const incompleteRow1308 = incompleteLine1308.parts?.find(row => row.part === 'back');
  say('CK1308_UNAVAILABLE_ANCESTOR_KEEPS_THE_PRIOR_RIGID_FAILURE',
    planted1308 && incompleteLine1308.status === 'FAIL' && !incompleteReport1308.figures.PASS &&
      incompleteReport1308.problems.some(p => p.code === 'CHECK_TIP_OVER_ROOT' && p.object.startsWith('part "back"')) &&
      !incompleteReport1308.problems.some(p => p.code === 'CHECK_CARRIER_NOT_EXCITED') &&
      incompleteRow1308?.root_rig_px === 0 && incompleteRow1308.tip_rig_px === 0 &&
      !('carrier_chain' in incompleteRow1308) && !('measured_driver' in incompleteRow1308),
    JSON.stringify({ line: incompleteLine1308, problems: incompleteReport1308.problems }),
    'unavailable excitation cannot replace the old CHECK_TIP_OVER_ROOT failure with a static-chain diagnosis or a pass');

  // Issue #995 (ruled on #987): a lone swing is a link too: a rotate-keyed bone with no child bone, or whose only
  // child is its control twin (a one-link chain's control). A rotate-keyed body segment other bones hang under (a
  // pelvis carrying legs) is not one. Codex P2: a track that keys a group keys its members, as chainFigures reads it.
  const lone = hangRig([['root', null], ['skirt', 'root']], ['skirt'], []);
  const oneLink = hangRig([['root', null], ['skirt0_ctl', 'root'], ['skirt0', 'skirt0_ctl']], ['skirt0'], []);
  const pelvis = hangRig([['root', null], ['hip', 'root'], ['leg0', 'hip'], ['leg1', 'leg0']], ['hip'], []);
  const moved = (bone: string, group: boolean): Record<string, unknown> => ({
    ...(group ? { groups: { g: [bone] } } : {}),
    animations: { idle: { duration: 1, tracks: [...(keyedMotion(['s0_ctl', 's1_ctl']).animations as { idle: { tracks: unknown[] } }).idle.tracks, { ...(group ? { group: 'g' } : { bone }), property: 'translatex', keys: sinKeys(1) }] } },
  });
  const walks995 = {
    lone: hangBone(lone, keyedMotion(['skirt']), 'sleeve'),
    oneLink: hangBone(oneLink, keyedMotion(['skirt0_ctl']), 'sleeve'),
    pelvis: hangBone(pelvis, keyedMotion(['hip']), 'sleeve'),
    unkeyed: hangBone(lone, { animations: { idle: { duration: 1, tracks: [] } } }, 'sleeve'),
    direct: hangBone(ctlNoPhys, moved('s0', false), 'sleeve'),
    group: hangBone(ctlNoPhys, moved('s0', true), 'sleeve'),
  };
  say(
    'CK995_A_LONE_SWING_AND_A_ONE_LINK_CHAIN_ARE_LINKS_A_KEYED_PELVIS_IS_NOT_AND_A_GROUP_TRACK_KEYS_ITS_MEMBERS',
    walks995.lone === 'root' && walks995.oneLink === 'root' && walks995.pelvis === 'hip' && walks995.unkeyed === 'skirt' && walks995.direct === 's0' && walks995.group === walks995.direct,
    `lone rotate-keyed bone -> ${walks995.lone}; one-link chain (keyed control, twin under it) -> ${walks995.oneLink}; rotate-keyed pelvis with legs under it -> ${walks995.pelvis}; the lone bone unkeyed -> ${walks995.unkeyed}; s0 keyed by its own track -> ${walks995.direct}; by a group track holding s0 -> ${walks995.group}`,
    "issue #995's ruling on #987: a rotate-keyed bone with no child bone (or only its control twin) is the swing itself, so a part on it is read against the bone above; a rotate-keyed body segment other bones hang under is not, so a part bound whole to it reads 0 / 0. Codex P2: keyedBones read only `bone` tracks, so a group track on s0 left s0 looking like an unkeyed control twin and the walk went on to chest",
  );
  // The guard (issue #995): TIP_OVER_ROOT reads every handwear and bottomwear part (SWING_TAGS), declared or not, so a
  // fitted garment is declared by the scene file's `not_swinging` and then reads SKIP with the reason; undeclared, it
  // is read as hanging cloth and the same part bound whole to a turning body segment fails.
  const pelvisHung = { carry: 4, swing: 0, pivot: 'top' as const, pelvis: 2 };
  const pelvisCloth = hungRun('tip-pelvis-cloth', pelvisHung);
  const tightReq = join(dir, 'tip-pelvis-tight.json');
  writeFileSync(tightReq, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], not_swinging: ['back'] }));
  writeCheckRig(join(dir, 'tip-pelvis-tight'), { from: HUNG_FROM, peak: 0, hung: pelvisHung });
  const tightRes = runCli(['check', '--rig', join(dir, 'tip-pelvis-tight'), '--out', join(dir, 'tip-pelvis-tight-out'), '--requirements', tightReq]);
  const tightTip = (readJsonFile(join(dir, 'tip-pelvis-tight-out', 'check.json'))?.TIP_OVER_ROOT ?? {}) as Record<string, unknown>;
  say(
    'CK996_A_PART_BOUND_WHOLE_TO_A_TURNING_BODY_SEGMENT_FAILS_AS_CLOTH_AND_SKIPS_DECLARED_NOT_SWINGING',
    pelvisCloth.fail !== null &&
      pelvisCloth.row?.hang_from === 's0' &&
      pelvisCloth.row?.ratio === null &&
      pelvisCloth.fail.includes('nothing in it moves against `s0`: it rides that bone whole') &&
      failLine(tightRes.out, 'CHECK_TIP_OVER_ROOT') === null &&
      tightTip.status === 'SKIP' &&
      String(tightTip.reason).includes("back: declared not swinging by the scene file's not_swinging"),
    `as cloth: ${JSON.stringify(pelvisCloth.row ?? null)}; declared not_swinging: exit ${tightRes.status}, ${JSON.stringify(tightTip)}`,
    "issue #995's guard: a garment the rig holds rigid on purpose must not fail TIP_OVER_ROOT by design. The line reads every handwear and bottomwear part, so the existing declaration (`not_swinging`) is what takes it out, with the reason in the line",
  );

  // Issue #994 fixes the art-grid policy, exercised through the ordinary check command.
  const gridRun = (label: string, peak: number, linked: boolean) => {
    const home = join(dir, label);
    writeCheckRig(home, { from: ['full:topwear', 'full:handwear-r'], peak: 0 });
    // Transparent margins keep the translating art inside both fixed bands.
    const image = readPng(join(home, 'parts', 'front.png'));
    const edgeColumns = [0, 1, image.width - 2, image.width - 1];
    for (let y = 0; y < image.height; y++) {
      for (const x of edgeColumns) image.data[(y * image.width + x) * 4 + 3] = 0;
    }
    const bytes = encodePngBytes(image);
    writeFileSync(join(home, 'parts', 'front.png'), bytes);
    writeFileSync(join(home, 'images', 'front.png'), bytes);
    const parts = readParts(join(home, 'parts.json'));
    parts.parts.find((part) => part.name === 'front')!.opaque_px = image.data.filter((value, index) => index % 4 === 3 && value > OPAQUE_ALPHA_ABOVE).length;
    writeFileSync(join(home, 'parts.json'), serializeParts(parts));
    const rig = JSON.parse(readFileSync(join(home, 'rig.json'), 'utf8')) as { bones: Array<Record<string, unknown>>; slots: Array<{ name: string; bone: string }> };
    const motion = JSON.parse(readFileSync(join(home, 'motion.json'), 'utf8')) as { animations: { idle: { tracks: Array<Record<string, unknown>> } } };
    rig.bones.push({ name: 'swing', parent: 'root', x: 0, y: 0 });
    rig.slots.find((slot) => slot.name === 'front')!.bone = 'swing';
    motion.animations.idle.tracks.push({ bone: 'swing', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [peak] }, { t: 1, v: [0] }] });
    // A lone rotate-keyed swing is in #987's link set even with a held rotation.
    if (linked) motion.animations.idle.tracks.push({ bone: 'swing', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] });
    writeFileSync(join(home, 'rig.json'), JSON.stringify(rig));
    writeFileSync(join(home, 'motion.json'), JSON.stringify(motion));
    const result = runCli(['check', '--rig', home, '--out', join(dir, `${label}-out`)]);
    const figure = readJsonFile(join(dir, `${label}-out`, 'check.json'));
    const line = figure?.TIP_OVER_ROOT as { status?: string; reason?: string; parts?: Array<Record<string, unknown>> } | undefined;
    return { ...result, fig: figure, line, row: line?.parts?.find((row) => row.part === 'front') };
  };
  const underGrid = gridRun('tip-grid-under', 0.49, true);
  const overGrid = gridRun('tip-grid-over', 0.51, true);
  const stiffGrid = hungRun('tip-grid-stiff', { carry: 4, swing: 0, pivot: 'top', physics: { strength: 400, inertia: 0.1 } });
  say(
    'CK1050_LINK_TRAVEL_BELOW_HALF_A_RIG_PIXEL_SKIPS_AND_ABOVE_IT_KEEPS_THE_RATIO_VERDICT',
    underGrid.line?.status === 'SKIP' && tipNum(underGrid.row, 'tip_rig_px') > 0.48 && tipNum(underGrid.row, 'tip_rig_px') < 0.5 &&
      underGrid.out.includes('root 0.49 rig px') && underGrid.out.includes('tip 0.49 rig px') && underGrid.out.includes('floor 0.5 rig px') &&
      underGrid.row?.travel_floor_rig_px === 0.5 && underGrid.row?.unmeasured === "below half a rig pixel: the motion does not show on the art's own grid" &&
      overGrid.line?.status === 'FAIL' && tipNum(overGrid.row, 'tip_rig_px') > 0.5 && tipNum(overGrid.row, 'tip_rig_px') < 0.52 &&
      tipNum(overGrid.row, 'ratio') < TIP_RATIO_FLOOR && !('unmeasured' in (overGrid.row ?? {})) &&
      lineStatus(stiffGrid.fig, 'TIP_OVER_ROOT') === 'SKIP' && stiffGrid.row?.travel_floor_rig_px === 0.5 && stiffGrid.fail === null,
    `under ${JSON.stringify(underGrid.line)}; over ${JSON.stringify(overGrid.line)}; stiff ${JSON.stringify(stiffGrid.line)}`,
    'issue #994 fixes the art-grid threshold at 0.5 rig px before measurement; a low-travel link is unmeasured and retains both travels and the floor, including when every row is unmeasured',
  );
  say('CK1308_BELOW_FLOOR_SKIP_REPORTS_ACTUAL_TRAVEL_AND_MEASURED_DRIVER',
    underGrid.line?.status === 'SKIP' && underGrid.row?.root_rig_px === 0.49 && underGrid.row.tip_rig_px === 0.49 &&
      underGrid.row.travel_floor_rig_px === TIP_TRAVEL_FLOOR && underGrid.row.measured_driver === 'none' &&
      failLine(underGrid.out, 'CHECK_CARRIER_NOT_EXCITED') === null &&
      underGrid.out.includes('root 0.49 rig px, tip 0.49 rig px, floor 0.5 rig px; measured driver none') &&
      stiffGrid.row?.measured_driver === 'chest' && !('carrier_chain' in stiffGrid.row) &&
      !('measured_driver' in (overGrid.row ?? {})) && !('carrier_chain' in (overGrid.row ?? {})),
    `unexcited ${JSON.stringify(underGrid.row)}; moving ${JSON.stringify(stiffGrid.row)}; above floor ${JSON.stringify(overGrid.row)}`,
    'only below-floor rows gain driver metadata; their existing UNMEASURED text, root/tip values, floor and SKIP semantics stay unchanged');
  // The same below-floor fixture with only its carrier's frame-0 transform
  // missing: retain every attachment and rest vertex, not an empty-art case.
  let gridPlanted1308 = false;
  let gridArtPreserved1308 = false;
  const incompleteGridRunner1308: RigcRunner = args => {
    const result = live1308(args);
    if (result.status === 0 && args[0] === 'render' && args.includes('--geometry') && args[args.indexOf('--animation') + 1] === 'idle') {
      const path = join(args[args.indexOf('--out') + 1], 'idle', GEOMETRY_FILE);
      const geo = JSON.parse(readFileSync(path, 'utf8')) as { rest: unknown; frames: Array<{ bones: Array<{ name: string }>; attachments: unknown }> };
      const artBefore = JSON.stringify([geo.rest, geo.frames.map(frame => frame.attachments)]);
      const bonesBefore = geo.frames[0].bones.length;
      geo.frames[0].bones = geo.frames[0].bones.filter(bone => bone.name !== 'root');
      writeFileSync(path, JSON.stringify(geo));
      gridPlanted1308 = geo.frames[0].bones.length === bonesBefore - 1;
      const written = JSON.parse(readFileSync(path, 'utf8')) as typeof geo;
      gridArtPreserved1308 = JSON.stringify([written.rest, written.frames.map(frame => frame.attachments)]) === artBefore;
    }
    return result;
  };
  const incompleteGridReport1308 = runCheck(join(dir, 'tip-grid-under'), join(dir, 'tip-grid-incomplete-out'), incompleteGridRunner1308,
    undefined, DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
  const incompleteGridLine1308 = incompleteGridReport1308.figures.TIP_OVER_ROOT as { status: string; reason?: string; parts?: Array<Record<string, unknown>> };
  const incompleteGridRow1308 = incompleteGridLine1308.parts?.find(row => row.part === 'front');
  say('CK1308_BELOW_FLOOR_MISSING_CARRIER_REPORTS_UNAVAILABLE_WITH_UNCHANGED_TRAVEL_AND_SKIP',
    gridPlanted1308 && gridArtPreserved1308 && underGrid.line?.status === 'SKIP' && incompleteGridLine1308.status === 'SKIP' &&
      underGrid.row?.measured_driver === 'none' && incompleteGridRow1308?.measured_driver === 'unavailable' &&
      incompleteGridRow1308.root_rig_px === 0.49 && incompleteGridRow1308.root_rig_px === underGrid.row.root_rig_px &&
      incompleteGridRow1308.tip_rig_px === 0.49 && incompleteGridRow1308.tip_rig_px === underGrid.row.tip_rig_px &&
      incompleteGridRow1308.travel_floor_rig_px === TIP_TRAVEL_FLOOR && incompleteGridRow1308.travel_floor_rig_px === underGrid.row.travel_floor_rig_px &&
      incompleteGridRow1308.unmeasured === "below half a rig pixel: the motion does not show on the art's own grid" &&
      incompleteGridRow1308.unmeasured === underGrid.row.unmeasured && incompleteGridRow1308.row_kind === 'evidence' &&
      !('carrier_chain' in incompleteGridRow1308) &&
      incompleteGridLine1308.reason?.includes('root 0.49 rig px, tip 0.49 rig px, floor 0.5 rig px; measured driver unavailable') === true &&
      !incompleteGridReport1308.problems.some(problem => problem.code === 'CHECK_CARRIER_NOT_EXCITED'),
    JSON.stringify({ planted: gridPlanted1308, artPreserved: gridArtPreserved1308, baseline: underGrid.row, incomplete: incompleteGridLine1308 }),
    'removing the static root carrier transform from the actual idle export makes excitation unavailable, never none; the same nonzero 0.49-pixel art travel remains below the unchanged floor and SKIP');
  const tinyRigid = gridRun('tip-grid-rigid', 0.01, false);
  const translatedGrid = judged('tip-grid-translate-only', { from: HUNG_FROM, peak: 0, carried: { breath: 0.01, sway: 0.1 } });
  const tinyLine = tinyRigid.line;
  const translatedLine = translatedGrid.fig?.TIP_OVER_ROOT as { status?: string; parts?: Array<Record<string, unknown>> } | undefined;
  const translatedRow = translatedLine?.parts?.find((row) => row.part === 'back');
  say(
    'CK1051_RIGID_CARRIAGE_FAILS_BEFORE_THE_FLOOR_AND_TRANSLATE_ONLY_DEFORMATION_KEEPS_ITS_VERDICT',
    tinyLine?.status === 'FAIL' && tinyLine?.parts?.[0]?.world_tip_rig_px === 0.01 &&
      tinyLine.parts[0].root_rig_px === 0 && tinyLine.parts[0].tip_rig_px === 0 &&
      rigidS.fail !== null && rigidS.row?.root_rig_px === 0 && rigidS.row.tip_rig_px === 0 &&
      translatedLine?.status === 'PASS' && tipNum(translatedRow, 'tip_rig_px') < 0.5 && tipNum(translatedRow, 'ratio') >= TIP_RATIO_FLOOR &&
      !('unmeasured' in (translatedRow ?? {})),
    `rigid world 0.01 ${JSON.stringify(tinyLine)}; exact rigid ${JSON.stringify(rigidS.row)}; translate-only ${JSON.stringify(translatedLine)}`,
    'issue #994 holds rigid carriage first, so world magnitude never hides a carrier-frame 0 / 0 failure, while translate-only deformation is outside the link-only SKIP; CK237 separately holds the existing rests relation',
  );

  // Issue #1696: typed unmeasured_reason per tipLine site, below-travel-floor skip code when every unmeasured row is
  // below_travel_floor, no-reading on any other reason or mix, and parity through composed characters.
  {
    const dir1696 = join(dir, 'issue-1696');
    const hybridHome = join(dir1696, 'hybrid-src');
    const hybridPartsOut = join(dir1696, 'hybrid-parts');
    const hybridRigDir = join(dir1696, 'hybrid-rig');
    mkdirSync(hybridPartsOut, { recursive: true });
    mkdirSync(join(hybridRigDir, 'images'), { recursive: true });
    writeHybridFixture(hybridHome, true);
    assembleStage(
      { source: join(hybridHome, 'painting.png'), full: join(hybridHome, 'full'), head: join(hybridHome, 'head'), config: join(hybridHome, 'config.json'), seam: 'near-white', project: 'core' },
      { partsJson: join(hybridPartsOut, 'parts.json'), partsDir: join(hybridPartsOut, 'parts'), recomposite: join(hybridPartsOut, 'recomposite.png'), errorMap: join(hybridPartsOut, 'error.png') },
      () => {},
    );
    const hybridLoaded = readRigInputs(join(hybridHome, 'config.json'), hybridPartsOut);
    const hybridBuilt = buildRig(hybridLoaded.cfg, hybridLoaded.parts, hybridLoaded.images, undefined, 'direct');
    for (const [file, img] of hybridBuilt.images) writeFileSync(join(hybridRigDir, 'images', file), encodePngBytes(img));
    writeFileSync(join(hybridRigDir, 'rig.json'), rigJsonText(hybridBuilt.rig));
    writeFileSync(join(hybridRigDir, 'motion.json'), rigJsonText(hybridBuilt.motion));
    const hybridReport = runCheck(hybridRigDir, join(dir1696, 'hybrid-check-out'), live1308, hybridPartsOut,
      DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const hybridFig = hybridReport.figures as unknown as Record<string, unknown>;
    const hybridTipRows = ((hybridFig.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? []);
    const proximalRow = hybridTipRows.find((r) => r.part === 'proximal');
    const distalRow = hybridTipRows.find((r) => r.part === 'distal');
    const bandRow = hybridTipRows.find((r) => r.part === 'joint_band');

    // Isolated single-part controls for declared_not_swinging, no_attachment and empty_half off tip-grid-under.
    const notSwingingReq = join(dir1696, 'not-swinging-req.json');
    writeFileSync(notSwingingReq, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], not_swinging: ['front'] }));
    const notSwingingReport = runCheck(join(dir, 'tip-grid-under'), join(dir1696, 'not-swinging-out'), live1308,
      undefined, DEFAULT_PACK_MODE, undefined, notSwingingReq, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const notSwingingFig = notSwingingReport.figures as unknown as Record<string, unknown>;
    const notSwingingRow = ((notSwingingFig.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? []).find((r) => r.part === 'front');

    const noAttHome = join(dir1696, 'no-attachment-rig');
    cpSync(join(dir, 'tip-grid-under'), noAttHome, { recursive: true });
    const noAttMotion = JSON.parse(readFileSync(join(noAttHome, 'motion.json'), 'utf8')) as { animations: { idle: { tracks: Array<Record<string, unknown>> } } };
    noAttMotion.animations.idle.tracks.push({ slot: 'front', property: 'attachment', keys: [{ t: 0, v: null }, { t: 1, v: null }] });
    writeFileSync(join(noAttHome, 'motion.json'), JSON.stringify(noAttMotion));
    const noAttReport = runCheck(noAttHome, join(dir1696, 'no-attachment-out'), live1308,
      undefined, DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const noAttFig = noAttReport.figures as unknown as Record<string, unknown>;
    const noAttRow = ((noAttFig.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? []).find((r) => r.part === 'front');

    const emptyHalfHome = join(dir1696, 'empty-half-rig');
    cpSync(join(dir, 'tip-grid-under'), emptyHalfHome, { recursive: true });
    const emptyHalfImg = readPng(join(emptyHalfHome, 'parts', 'front.png'));
    for (let y = Math.floor(emptyHalfImg.height / 2); y < emptyHalfImg.height; y++) {
      for (let x = 0; x < emptyHalfImg.width; x++) emptyHalfImg.data[(y * emptyHalfImg.width + x) * 4 + 3] = 0;
    }
    const emptyHalfBytes = encodePngBytes(emptyHalfImg);
    writeFileSync(join(emptyHalfHome, 'parts', 'front.png'), emptyHalfBytes);
    writeFileSync(join(emptyHalfHome, 'images', 'front.png'), emptyHalfBytes);
    const emptyHalfParts = readParts(join(emptyHalfHome, 'parts.json'));
    emptyHalfParts.parts.find((p) => p.name === 'front')!.opaque_px = emptyHalfImg.data.filter((v, idx) => idx % 4 === 3 && v > OPAQUE_ALPHA_ABOVE).length;
    writeFileSync(join(emptyHalfHome, 'parts.json'), serializeParts(emptyHalfParts));
    const emptyHalfReport = runCheck(emptyHalfHome, join(dir1696, 'empty-half-out'), live1308,
      undefined, DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const emptyHalfFig = emptyHalfReport.figures as unknown as Record<string, unknown>;
    const emptyHalfRow = ((emptyHalfFig.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? []).find((r) => r.part === 'front');

    const allSixReasons: readonly TipUnmeasuredReason[] = [
      'declared_not_swinging',
      'limb_segment',
      'hybrid_band',
      'no_attachment',
      'empty_half',
      'below_travel_floor',
    ];
    const observedRows: Array<readonly [TipUnmeasuredReason, Record<string, unknown> | undefined, string]> = [
      ['declared_not_swinging', notSwingingRow, "declared not swinging by the scene file's not_swinging, so it is not held to the bar"],
      ['limb_segment', proximalRow, 'a limb segment (config.limbs.arm), rigid on its one bone "upper": it turns at its joint and does not hang, so it is not held to the bar'],
      ['hybrid_band', bandRow, 'a hybrid joint band (config.limbs.arm): it bends between adjacent carriers, does not hang, and is not held to the tip-over-root bar'],
      ['no_attachment', noAttRow, 'its slot shows no attachment on idle frame 0'],
      ['empty_half', emptyHalfRow, 'on idle frame 0 the lower half of its box holds no art its attachment draws'],
      ['below_travel_floor', underGrid.row, "below half a rig pixel: the motion does not show on the art's own grid"],
    ];

    say(
      'CK1696_EACH_TIP_UNMEASURED_SITE_EMITS_ITS_TYPED_REASON',
      observedRows.length === allSixReasons.length &&
        observedRows.every(([want, row, prose], i) =>
          want === allSixReasons[i] &&
          row !== undefined &&
          row.unmeasured === prose &&
          row.unmeasured_reason === want &&
          Object.keys(row).at(-1) === 'unmeasured_reason') &&
        distalRow?.unmeasured_reason === 'limb_segment' &&
        stiffGrid.row?.unmeasured_reason === 'below_travel_floor' &&
        incompleteGridRow1308?.unmeasured_reason === 'below_travel_floor' &&
        !('unmeasured_reason' in (overGrid.row ?? {})) &&
        !('unmeasured_reason' in (translatedRow ?? {})),
      JSON.stringify(Object.fromEntries(observedRows.map(([k, r]) => [k, r ?? null]))),
      'issue #1696: every unmeasured TIP_OVER_ROOT row carries its site-specific typed unmeasured_reason after unmeasured without altering the prose, while measured rows omit it',
    );

    // Mixed control: below_travel_floor + limb_segment on one rig -> SKIP reason stays no-reading.
    const mixedHome = join(dir1696, 'mixed-subfloor-limb');
    cpSync(join(dir, 'tip-grid-under'), mixedHome, { recursive: true });
    const mixedParts = readParts(join(mixedHome, 'parts.json'));
    const cuffRaster = newRaster(4, 4);
    for (let y = 1; y < 3; y++) {
      for (let x = 1; x < 3; x++) cuffRaster.data.set([80, 120, 200, 255], (y * 4 + x) * 4);
    }
    const cuffBytes = encodePngBytes(cuffRaster);
    writeFileSync(join(mixedHome, 'parts', 'cuff_seg.png'), cuffBytes);
    writeFileSync(join(mixedHome, 'images', 'cuff_seg.png'), cuffBytes);
    mixedParts.parts.push({
      ...mixedParts.parts[1],
      name: 'cuff_seg',
      from: 'full:handwear-l',
      x: 0,
      y: 0,
      w: 4,
      h: 4,
      opaque_px: 4,
      limb: { name: 'arm_l', segment: 0, of: 'cuff_seg', bone: 'arm_l0' },
    });
    writeFileSync(join(mixedHome, 'parts.json'), serializeParts(mixedParts));
    const mixedRig = JSON.parse(readFileSync(join(mixedHome, 'rig.json'), 'utf8')) as {
      bones: Array<Record<string, unknown>>;
      slots: Array<Record<string, unknown>>;
      skins: { default: Record<string, unknown> };
    };
    mixedRig.bones.push({ name: 'arm_l0', parent: 'root', x: 0, y: 0 });
    mixedRig.slots.push({ name: 'cuff_seg', bone: 'arm_l0', attachment: 'cuff_seg' });
    mixedRig.skins.default.cuff_seg = {
      cuff_seg: {
        image: 'cuff_seg.png',
        x: -CHECK_RIG.w / 2 + 2,
        y: cropToSpineY(2, CHECK_RIG.h),
        width: 4,
        height: 4,
      },
    };
    writeFileSync(join(mixedHome, 'rig.json'), JSON.stringify(mixedRig));
    const mixedReport = runCheck(mixedHome, join(dir1696, 'mixed-subfloor-limb-out'), live1308,
      undefined, DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, undefined, undefined, undefined, undefined, true);
    const mixedFig = mixedReport.figures as unknown as Record<string, unknown>;
    const mixedTipRows = ((mixedFig.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? []);
    const mixedSubRow = mixedTipRows.find((r) => r.part === 'front');
    const mixedLimbRow = mixedTipRows.find((r) => r.part === 'cuff_seg');
    const plantedBadSkip = checkOutcomeFaults({
      ...mixedFig,
      bar_outcomes: { ...checkBarOutcomes(mixedFig), TIP_OVER_ROOT: { status: 'SKIP', reason: 'unknown-skip' } },
    });

    say(
      'CK1696_SUB_FLOOR_ONLY_SKIPS_AS_BELOW_TRAVEL_FLOOR_AND_MIX_WITH_LIMB_SEGMENT_KEEPS_NO_READING',
      checkBarIs(underGrid.fig, 'TIP_OVER_ROOT', 'below-travel-floor') &&
        checkOutcomeFaults(underGrid.fig).length === 0 &&
        checkBarIs(stiffGrid.fig, 'TIP_OVER_ROOT', 'below-travel-floor') &&
        stiffGrid.row?.measured_driver === 'chest' &&
        checkOutcomeFaults(stiffGrid.fig).length === 0 &&
        checkBarIs(incompleteGridReport1308.figures as unknown as Record<string, unknown>, 'TIP_OVER_ROOT', 'below-travel-floor') &&
        checkBarIs(notSwingingFig, 'TIP_OVER_ROOT', 'no-reading') &&
        checkBarIs(hybridFig, 'TIP_OVER_ROOT', 'no-reading') &&
        checkBarIs(noAttFig, 'TIP_OVER_ROOT', 'no-reading') &&
        checkBarIs(emptyHalfFig, 'TIP_OVER_ROOT', 'no-reading') &&
        mixedSubRow?.unmeasured_reason === 'below_travel_floor' &&
        mixedLimbRow?.unmeasured_reason === 'limb_segment' &&
        checkBarIs(mixedFig, 'TIP_OVER_ROOT', 'no-reading') &&
        !checkBarIs(mixedFig, 'TIP_OVER_ROOT', 'below-travel-floor') &&
        checkOutcomeFaults(mixedFig).length === 0 &&
        plantedBadSkip.some((f) => f.startsWith('TIP_OVER_ROOT:')),
      JSON.stringify({
        underOutcome: checkBarOutcomes(underGrid.fig).TIP_OVER_ROOT,
        stiffOutcome: checkBarOutcomes(stiffGrid.fig).TIP_OVER_ROOT,
        stiffDriver: stiffGrid.row?.measured_driver,
        mixedOutcome: checkBarOutcomes(mixedFig).TIP_OVER_ROOT,
        mixedReasons: mixedTipRows.map((r) => [r.part, r.unmeasured_reason]),
        plantedBadSkip,
      }),
      'issue #1696: TIP_OVER_ROOT records SKIP reason below-travel-floor iff every unmeasured row is below_travel_floor (with driver chest, none, or unavailable), and keeps no-reading on any other reason or a sub-floor + limb_segment mix',
    );

    // Composed path: single-character sub-floor-only, forwarded not_swinging, and two-character sub-floor + limb_segment mix.
    const writeComposeTipBuild = (
      buildHome: string,
      kind: 'subfloor' | 'limb',
      checkFields: Record<string, unknown> = {},
    ): string => {
      const rawDir = join(buildHome, '_raw');
      writeCheckRig(rawDir, { from: ['full:topwear', 'full:handwear-r'], peak: 2 });
      const img = readPng(join(rawDir, 'parts', 'front.png'));
      for (let y = 0; y < img.height; y++) {
        for (const x of [0, 1, img.width - 2, img.width - 1]) img.data[(y * img.width + x) * 4 + 3] = 0;
      }
      const pngBytes = encodePngBytes(img);
      writeFileSync(join(rawDir, 'parts', 'front.png'), pngBytes);
      writeFileSync(join(rawDir, 'images', 'front.png'), pngBytes);
      const parts = readParts(join(rawDir, 'parts.json'));
      const frontRec = parts.parts.find((p) => p.name === 'front')!;
      frontRec.opaque_px = img.data.filter((v, idx) => idx % 4 === 3 && v > OPAQUE_ALPHA_ABOVE).length;
      const rig = JSON.parse(readFileSync(join(rawDir, 'rig.json'), 'utf8')) as {
        bones: Array<Record<string, unknown>>;
        slots: Array<{ name: string; bone: string }>;
      };
      const motion = JSON.parse(readFileSync(join(rawDir, 'motion.json'), 'utf8')) as {
        animations: { idle: { tracks: Array<Record<string, unknown>> } };
      };
      // Move the root breath key onto a dedicated `chest` carrier so `compose` accepts the character animation
      // (`SCENE_ROOT_SHARED` refuses character keys on `root`).
      rig.bones.push({ name: 'chest', parent: 'root', x: 0, y: 0 });
      rig.slots.find((s) => s.name === 'back')!.bone = 'chest';
      motion.animations.idle.tracks = [
        { bone: 'chest', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [2] }, { t: 1, v: [0] }] },
      ];
      if (kind === 'subfloor') {
        rig.bones.push({ name: 'swing', parent: 'chest', x: 0, y: 0 });
        rig.slots.find((s) => s.name === 'front')!.bone = 'swing';
        motion.animations.idle.tracks.push(
          { bone: 'swing', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [0.49] }, { t: 1, v: [0] }] },
          { bone: 'swing', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] },
        );
      } else {
        rig.bones.push({ name: 'arm_r0', parent: 'chest', x: 0, y: 0 });
        rig.slots.find((s) => s.name === 'front')!.bone = 'arm_r0';
        frontRec.limb = { name: 'arm_r', segment: 0, of: 'front', bone: 'arm_r0' };
      }
      mkdirSync(join(buildHome, 'rig', 'images'), { recursive: true });
      mkdirSync(join(buildHome, 'parts'), { recursive: true });
      mkdirSync(join(buildHome, 'check'), { recursive: true });
      cpSync(join(rawDir, 'images'), join(buildHome, 'rig', 'images'), { recursive: true });
      cpSync(join(rawDir, 'parts'), join(buildHome, 'parts'), { recursive: true });
      writeFileSync(join(buildHome, 'rig', 'rig.json'), rigJsonText(rig));
      writeFileSync(join(buildHome, 'rig', 'motion.json'), rigJsonText(motion));
      writeFileSync(join(buildHome, 'parts.json'), serializeParts(parts));
      writeFileSync(join(buildHome, 'check', 'check.json'), `${JSON.stringify({ gate_spine_html_green: true, ...checkFields, PASS: true }, null, 1)}\n`);
      rmSync(rawDir, { recursive: true, force: true });
      return buildHome;
    };

    writeComposeTipBuild(join(dir1696, 'char-subfloor'), 'subfloor');
    writeComposeTipBuild(join(dir1696, 'char-forwarded'), 'subfloor', {
      TIP_OVER_ROOT: {
        status: 'SKIP',
        reason: 'none of "front" could be measured: front: declared not swinging by the scene file\'s not_swinging, so it is not held to the bar',
        declared_not_swinging: ['front'],
      },
    });
    writeComposeTipBuild(join(dir1696, 'char-limb'), 'limb');

    const oneSubScene = join(dir1696, 'scene-subfloor.json');
    writeFileSync(oneSubScene, `${JSON.stringify({
      spec: 'spine-parts-scene/1',
      canvas: { width: CHECK_RIG.w, height: CHECK_RIG.h },
      characters: [{ id: 'hero', build: 'char-subfloor', offset: [0, 0] }],
      order: ['hero'],
    }, null, 2)}\n`);
    const oneSubOut = join(dir1696, 'scene-subfloor-out');
    const oneSubRun = runCli(['compose', '--scene', oneSubScene, '--out', oneSubOut, '--no-extremes']);
    const oneSubFig = readJsonFile(join(oneSubOut, 'check', 'check.json'));
    const oneSubHero = (oneSubFig?.characters as Record<string, Record<string, unknown>> | undefined)?.hero;
    const oneSubHeroRow = ((oneSubHero?.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? [])[0];
    const oneSubHeroOutcome = (oneSubHero?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.TIP_OVER_ROOT;

    const fwdScene = join(dir1696, 'scene-forwarded.json');
    writeFileSync(fwdScene, `${JSON.stringify({
      spec: 'spine-parts-scene/1',
      canvas: { width: CHECK_RIG.w, height: CHECK_RIG.h },
      characters: [{ id: 'hero', build: 'char-forwarded', offset: [0, 0] }],
      order: ['hero'],
    }, null, 2)}\n`);
    const fwdOut = join(dir1696, 'scene-forwarded-out');
    const fwdRun = runCli(['compose', '--scene', fwdScene, '--out', fwdOut, '--no-extremes']);
    const fwdFig = readJsonFile(join(fwdOut, 'check', 'check.json'));
    const fwdHero = (fwdFig?.characters as Record<string, Record<string, unknown>> | undefined)?.hero;
    const fwdHeroRow = ((fwdHero?.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? [])[0];
    const fwdHeroOutcome = (fwdHero?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.TIP_OVER_ROOT;

    const twoMixScene = join(dir1696, 'scene-two-mix.json');
    writeFileSync(twoMixScene, `${JSON.stringify({
      spec: 'spine-parts-scene/1',
      canvas: { width: CHECK_RIG.w * 2 + 16, height: CHECK_RIG.h },
      characters: [
        { id: 'alpha', build: 'char-subfloor', offset: [0, 0] },
        { id: 'beta', build: 'char-limb', offset: [CHECK_RIG.w + 16, 0] },
      ],
      order: ['alpha', 'beta'],
    }, null, 2)}\n`);
    const twoMixOut = join(dir1696, 'scene-two-mix-out');
    const twoMixRun = runCli(['compose', '--scene', twoMixScene, '--out', twoMixOut, '--no-extremes']);
    const twoMixFig = readJsonFile(join(twoMixOut, 'check', 'check.json'));
    const twoMixChars = (twoMixFig?.characters ?? null) as Record<string, Record<string, unknown>> | null;
    const alphaOut = (twoMixChars?.alpha?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.TIP_OVER_ROOT;
    const betaOut = (twoMixChars?.beta?.bar_outcomes as Record<string, { status?: string; reason?: string }> | undefined)?.TIP_OVER_ROOT;
    const betaRow = ((twoMixChars?.beta?.TIP_OVER_ROOT as { parts?: Array<Record<string, unknown>> } | undefined)?.parts ?? [])[0];

    say(
      'CK1696_COMPOSED_CHARACTER_TIP_OVER_ROOT_CARRIES_UNMEASURED_REASON_AND_BELOW_TRAVEL_FLOOR_SKIP',
      oneSubRun.status === 0 &&
        oneSubFig?.PASS === true &&
        checkBarIs(oneSubFig, 'TIP_OVER_ROOT', 'below-travel-floor') &&
        oneSubHeroOutcome?.status === 'SKIP' &&
        oneSubHeroOutcome.reason === 'below-travel-floor' &&
        oneSubHeroRow?.part === 'hero:front' &&
        oneSubHeroRow.measured_driver === 'hero:chest' &&
        oneSubHeroRow.unmeasured_reason === 'below_travel_floor' &&
        fwdRun.status === 0 &&
        fwdFig?.PASS === true &&
        checkBarIs(fwdFig, 'TIP_OVER_ROOT', 'no-reading') &&
        fwdHeroOutcome?.status === 'SKIP' &&
        fwdHeroOutcome.reason === 'no-reading' &&
        fwdHeroRow?.unmeasured_reason === 'declared_not_swinging' &&
        fwdHeroRow.forwarded_from_build === 'char-forwarded' &&
        twoMixRun.status === 0 &&
        twoMixFig?.PASS === true &&
        alphaOut?.status === 'SKIP' &&
        alphaOut.reason === 'below-travel-floor' &&
        betaOut?.status === 'SKIP' &&
        betaOut.reason === 'no-reading' &&
        betaRow?.unmeasured_reason === 'limb_segment' &&
        checkBarIs(twoMixFig, 'TIP_OVER_ROOT', 'no-reading'),
      JSON.stringify({
        oneSub: { exit: oneSubRun.status, top: checkBarOutcomes(oneSubFig).TIP_OVER_ROOT, char: oneSubHeroOutcome, row: oneSubHeroRow },
        forwarded: { exit: fwdRun.status, top: checkBarOutcomes(fwdFig).TIP_OVER_ROOT, char: fwdHeroOutcome, row: fwdHeroRow },
        twoMix: { exit: twoMixRun.status, top: checkBarOutcomes(twoMixFig).TIP_OVER_ROOT, alpha: alphaOut, beta: betaOut, betaReason: betaRow?.unmeasured_reason },
      }),
      'issue #1696: compose check records unmeasured_reason on character and top-level TIP_OVER_ROOT rows, emits below-travel-floor when a composed scene has only below_travel_floor rows, and keeps no-reading for forwarded not_swinging or a multi-character mix',
    );
  }

  // Issue #245: a tip at rest. CK116's skirt with no sway is the case — its waistband rides `chest`, which the idle
  // lifts 4 rig px, its hem on `hem`, which the idle does not move — so the root moves and the tip rests. Read as
  // hanging it fails (CK116); declared rests it is held to the opposite relation, tip / root <= 1, and passes. The
  // same skirt with its hem swung 8 rig px across is the planted negative: under rests it fails, by name.
  const restsRun = (label: string, sway: number, req: Record<string, unknown> | null): { status: number; out: string; fig: Record<string, unknown> | null } => {
    const r = join(dir, label);
    writeCheckRig(r, { from: ['full:bottomwear', 'full:topwear'], peak: 0, carried: { breath: 4, sway } });
    const args = ['check', '--rig', r, '--out', join(dir, `${label}-out`)];
    if (req !== null) {
      const reqPath = join(dir, `${label}.json`);
      writeFileSync(reqPath, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], ...req }));
      args.push('--requirements', reqPath);
    }
    const res = runCli(args);
    return { ...res, fig: readJsonFile(join(dir, `${label}-out`, 'check.json')) };
  };
  const restLine = (fig: Record<string, unknown> | null): Record<string, unknown> => (fig?.TIP_OVER_ROOT ?? {}) as Record<string, unknown>;
  const restRow = (fig: Record<string, unknown> | null): Record<string, unknown> | undefined => ((restLine(fig).parts ?? []) as Array<Record<string, unknown>>).find((r) => r.part === 'back');
  const tipConsole = (o: string): string => o.split('\n').find((l) => l.startsWith('  TIP_OVER_ROOT: ')) ?? '';
  const restAt = restsRun('rest-still', 0, { rests: ['back'] });
  const restBare = restsRun('rest-still-bare', 0, null);
  const restAtRow = restRow(restAt.fig);
  const restBareRow = restRow(restBare.fig);
  const rigidRestReq = join(dir, 'tip-grid-rigid-rests.json');
  writeFileSync(rigidRestReq, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], rests: ['front'] }));
  const rigidRest = runCli(['check', '--rig', join(dir, 'tip-grid-rigid'), '--out', join(dir, 'tip-grid-rigid-rests-out'), '--requirements', rigidRestReq]);
  const rigidRestFig = readJsonFile(join(dir, 'tip-grid-rigid-rests-out', 'check.json'));
  say(
    'CK1052_STRUCTURAL_ZERO_TRAVEL_FAILS_BEFORE_THE_DECLARED_RESTS_RELATION',
    lineStatus(restAt.fig, 'TIP_OVER_ROOT') === 'PASS' && lineStatus(rigidRestFig, 'TIP_OVER_ROOT') === 'FAIL' &&
      (failLine(rigidRest.out, 'CHECK_TIP_OVER_ROOT') ?? '').includes('it rides that bone whole') &&
      (failLine(rigidRest.out, 'CHECK_TIP_OVER_ROOT') ?? '').includes('`"not_swinging": ["front"]` (remove this part from `rises` and `rests` if listed there)'),
    `moving root with resting tip ${JSON.stringify(restLine(restAt.fig))}; rigid carriage ${JSON.stringify(restLine(rigidRestFig))}`,
    'issue #994 puts the structural zero guard first, including a declared rests part, while CK237 keeps the nonzero-root rests relation',
  );
  say(
    'CK237_A_ROOT_THAT_MOVES_UNDER_A_TIP_AT_REST_PASSES_TIP_OVER_ROOT_DECLARED_RESTS_AND_FAILS_IT_UNDECLARED',
    lineStatus(restAt.fig, 'TIP_OVER_ROOT') === 'PASS' &&
      failLine(restAt.out, 'CHECK_TIP_OVER_ROOT') === null &&
      JSON.stringify(Object.keys(restLine(restAt.fig))) === JSON.stringify(['status', 'declared_rests', 'instrument', 'parts', 'ratio_floor', 'rest_ratio_ceiling']) &&
      JSON.stringify(restLine(restAt.fig).declared_rests) === '["back"]' &&
      restLine(restAt.fig).rest_ratio_ceiling === TIP_REST_RATIO_CEILING &&
      JSON.stringify(Object.keys(restAtRow ?? {})) === JSON.stringify(['row_scope', 'row_kind', 'row_subjects', 'part', 'declared', 'hang_from', 'root_rig_px', 'tip_rig_px', 'ratio', 'world_root_rig_px', 'world_tip_rig_px', 'world_ratio']) &&
      restAtRow?.row_scope === 'part' && restAtRow.row_kind === 'evidence' && JSON.stringify(restAtRow.row_subjects) === '["back"]' &&
      restAtRow?.declared === 'rests' &&
      typeof restAtRow.ratio === 'number' &&
      restAtRow.ratio <= TIP_REST_RATIO_CEILING &&
      (restAtRow.root_rig_px as number) > 0 &&
      tipConsole(restAt.out).startsWith('  TIP_OVER_ROOT: PASS — declared_rests back;') &&
      lineStatus(restBare.fig, 'TIP_OVER_ROOT') === 'FAIL' &&
      (failLine(restBare.out, 'CHECK_TIP_OVER_ROOT') ?? '').includes('part "back"') &&
      restBareRow?.root_rig_px === restAtRow.root_rig_px &&
      restBareRow?.tip_rig_px === restAtRow.tip_rig_px &&
      !('declared' in (restBareRow ?? {})) &&
      !('rest_ratio_ceiling' in restLine(restBare.fig)),
    `declared rests: ${tipConsole(restAt.out).trim().slice(0, 200)}; row ${JSON.stringify(restAtRow ?? null)} | undeclared: ${lineStatus(restBare.fig, 'TIP_OVER_ROOT')}, ${failLine(restBare.out, 'CHECK_TIP_OVER_ROOT')?.trim().slice(0, 200) ?? 'no CHECK_TIP_OVER_ROOT line'}`,
    "issue #245: a hand resting on the bed while the shoulder breathes stood TIP_OVER_ROOT the wrong way up, and not_swinging left it with no bar. The scene's positive knowledge — the tip rests — is measured with the same halves and the opposite relation, tip / root <= 1, the declaration's own words; the two halves read the same travels declared or not, the row says `declared: \"rests\"` first and the line lists the declared parts first",
  );
  const restSwung = restsRun('rest-swung', 8, { rests: ['back'] });
  const swungFail = failLine(restSwung.out, 'CHECK_TIP_OVER_ROOT') ?? '';
  const restSwungRow = restRow(restSwung.fig);
  say(
    'CK238_THE_SAME_TIP_MADE_TO_SWING_FAILS_TIP_OVER_ROOT_DECLARED_RESTS_BY_NAME',
    restSwung.status === 1 &&
      lineStatus(restSwung.fig, 'TIP_OVER_ROOT') === 'FAIL' &&
      barsNotMet(restSwung.fig ?? {}).includes('TIP_OVER_ROOT') &&
      swungFail.includes('part "back"') &&
      swungFail.includes('declared rests') &&
      swungFail.includes(`the scene file's rests declares its tip at rest, so a ratio <= ${TIP_REST_RATIO_CEILING} is required`) &&
      !swungFail.includes('travels with the breath') &&
      typeof restSwungRow?.ratio === 'number' &&
      restSwungRow.ratio > TIP_REST_RATIO_CEILING &&
      restSwungRow.declared === 'rests',
    `exit ${restSwung.status}; ${swungFail.trim().slice(0, 300) || 'no CHECK_TIP_OVER_ROOT line'}; row ${JSON.stringify(restSwungRow ?? null)}`,
    'issue #245: a declaration that only relaxes is not a bar — the hem swung 8 rig px across (by hand, the fixture\'s hem_ctl translatex) carries the tip half further than the breath carries the root, and the declared part is refused by name with both travels, the ratio and the ceiling',
  );
  // Issue #118: the half travels read off posed geometry, exact, with no render grid. A 12x20 block of art in a
  // 20x20 box (stage px 10,10; the stage 40x40 at world x -20), sheared by hand: a horizontal shear of the hem by
  // d moves world row y by d (30 - y) / 20, so the art's area in the lower half (y 10..20) moves 0.75 d and in the
  // upper half (y 20..30) 0.25 d — ratio 3 at any d, a hundredth of a pixel included.
  const tStage = { x: -20, y: 0, width: 40, height: 40 };
  const tBox = { x: 10, y: 10, w: 20, h: 20 };
  const tArt = { x: 10, y: 10, width: 20, height: 20, data: new Uint8Array(400).map((_, i) => (i % 20 >= 4 && i % 20 < 16 ? 1 : 0)) };
  // Mesh A: one quad over the art, two triangles that cross the halves' boundary (the clipping path). Mesh B: the
  // same quad cut at the boundary into two rows, each triangle wholly inside one half (the whole-triangle path).
  const meshA = { rest: [-6, 30, 6, 30, 6, 10, -6, 10], triangles: [0, 1, 2, 2, 3, 0] };
  const meshB = { rest: [-6, 30, 6, 30, -6, 20, 6, 20, -6, 10, 6, 10], triangles: [0, 1, 3, 3, 2, 0, 2, 3, 5, 5, 4, 2] };
  const posedBy = (m: { rest: number[]; triangles: number[] }, f: (x: number, y: number) => [number, number]): { rest: number[]; posed: number[]; triangles: number[] } => ({
    ...m,
    posed: m.rest.flatMap((v, i) => (i % 2 === 0 ? f(v, m.rest[i + 1]) : [])),
  });
  const travelsOf = (m: { rest: number[]; triangles: number[] }, f: (x: number, y: number) => [number, number]) => halfTravels(tArt, tBox, tStage, [posedBy(m, (x, y) => [x, y]), posedBy(m, f)]);
  const near = (got: number | null, want: number): boolean => got !== null && Math.abs(got - want) <= 1e-12 * Math.max(1, want);
  const hemShear = (d: number) => (x: number, y: number): [number, number] => [x + (d * (30 - y)) / 20, y];
  const rootShear = (d: number) => (x: number, y: number): [number, number] => [x + (d * (y - 10)) / 20, y];
  const shears = [0.01, 2].flatMap((d) => [meshA, meshB].map((m, k) => ({ d, mesh: k === 0 ? 'A' : 'B', t: travelsOf(m, hemShear(d)) })));
  say(
    'CK86_A_HEM_SHEARED_BY_A_HUNDREDTH_OF_A_PIXEL_OR_BY_TWO_READS_ITS_HALF_TRAVELS_EXACTLY_RATIO_3',
    shears.every((s) => near(s.t.tip, 0.75 * s.d) && near(s.t.root, 0.25 * s.d) && Math.round(((s.t.tip as number) / (s.t.root as number)) * 1000) / 1000 === 3) && 3 >= TIP_RATIO_FLOOR,
    shears.map((s) => `d ${s.d} mesh ${s.mesh}: tip ${s.t.tip?.toPrecision(15)} (by hand ${0.75 * s.d}), root ${s.t.root?.toPrecision(15)} (by hand ${0.25 * s.d})`).join('; '),
    "issue #118: a binary-coverage centroid of rendered pixels read 0.512 to 13.53 for one rig as --max moved, because the motion was under a frame pixel; the geometric reading has no grid, so the same shape of motion reads the same ratio at d = 0.01 and d = 2, through the clipping path (A) and the whole-triangle path (B) alike, and 3 clears the floor by definition",
  );
  const planted = [
    { what: 'the root sheared instead of the hem', t: travelsOf(meshA, rootShear(2)), tip: 0.5, root: 1.5 },
    { what: 'the whole block slid 2 right', t: travelsOf(meshB, (x, y) => [x + 2, y]), tip: 2, root: 2 },
    { what: 'the root sheared by a hundredth', t: travelsOf(meshB, rootShear(0.01)), tip: 0.0025, root: 0.0075 },
  ];
  say(
    'CK87_A_ROOT_THAT_TRAVELS_AS_FAR_AS_OR_FURTHER_THAN_ITS_TIP_READS_BELOW_THE_FLOOR',
    planted.every((p) => near(p.t.tip, p.tip) && near(p.t.root, p.root) && (p.t.tip as number) / (p.t.root as number) < TIP_RATIO_FLOOR),
    planted.map((p) => `${p.what}: tip ${p.t.tip?.toPrecision(15)} root ${p.t.root?.toPrecision(15)} (by hand ${p.tip}, ${p.root}), ratio ${((p.t.tip as number) / (p.t.root as number)).toFixed(3)} against ${TIP_RATIO_FLOOR}`).join('; '),
    'the planted negatives of CK86: a shear at the root reads 1/3 and a whole slide 1, each by hand, under the floor at any size of motion — the line can fail on geometry for the reason it exists, not only pass',
  );
  // One vertex pulled: mesh B's bottom-right corner (6, 10) moved 2 right, every other vertex still. Its two lower
  // triangles stay wholly inside the lower half (the whole-triangle path); the one (-6,20) (6,20) (8,10) keeps area
  // 60 with its centroid at x 8/3, the one (8,10) (-6,10) (-6,20) grows to 70 with its centroid at (-4/3, 40/3), so
  // the lower half's art centroid moves from (0, 15) to (200/3, 1950 - 50/3) / 130 — a travel of (5/39) sqrt(17) —
  // and the upper half's not at all.
  const pulled = travelsOf(meshB, (x, y) => (x === 6 && y === 10 ? [8, 10] : [x, y]));
  const pulledTip = (5 / 39) * Math.sqrt(17);
  say(
    'CK89_ONE_VERTEX_PULLED_WEIGHS_EACH_TRIANGLE_BY_ITS_POSED_AREA_AND_LEAVES_THE_ROOT_AT_EXACTLY_0',
    near(pulled.tip, pulledTip) && pulled.root === 0,
    `tip ${pulled.tip?.toPrecision(15)} (by hand (5/39) sqrt(17) = ${pulledTip.toPrecision(15)}), root ${pulled.root}`,
    'the shears of CK86 keep every triangle\'s area, so a whole-triangle path that ignored the posed area or the art centroid would pass them; a single pulled corner grows one triangle and not its neighbour, and only the area-weighted centroid gives the hand figure',
  );
  const emptyArt = { ...tArt, data: new Uint8Array(400).map((_, i) => (i < 200 && i % 20 >= 4 && i % 20 < 16 ? 1 : 0)) };
  // Issue #231: a part declared rises has its halves swapped, to the bit; and a chain's direction is the axis it
  // runs further on, none when it runs as far.
  const sheared = [posedBy(meshA, (x, y) => [x, y]), posedBy(meshA, hemShear(2))];
  const tDown = halfTravels(tArt, tBox, tStage, sheared);
  const tUp = halfTravels(tArt, tBox, tStage, sheared, 'up');
  const towards = [[0, -5], [0, 5], [5, 1], [-5, -1], [3, 3], [-3, 3], [0, 0]].map(([dx, dy]) => chainToward(dx, dy));
  say(
    'CK112_A_RISING_PART_READS_THE_SAME_TWO_HALVES_SWAPPED_AND_A_CHAIN_RUNS_THE_WAY_ITS_LONGER_AXIS_SAYS',
    tDown.root !== null && tUp.root === tDown.tip && tUp.tip === tDown.root && tDown.tip !== null && JSON.stringify(towards) === JSON.stringify(['down', 'up', 'right', 'left', null, null, null]),
    `hem sheared 2: down root ${tDown.root} tip ${tDown.tip}; up root ${tUp.root} tip ${tUp.tip}; (0,-5) (0,5) (5,1) (-5,-1) (3,3) (-3,3) (0,0) -> ${towards.map(String).join(', ')}`,
    'issue #231: a raised forearm has its tip up, so a part declared rises is read with the two bands swapped and nothing else changed; whether its chain does rise is the extent of its last link (issue #322; until then the vector from its first link to its last), read along its longer axis — a vector that runs as far across as along is not up, and a rises declaration on it is refused (CK114, CK283, CK284)',
  );
  const noLower = halfTravels(emptyArt, tBox, tStage, [posedBy(meshA, (x, y) => [x, y]), posedBy(meshA, hemShear(2))]);
  const noShown = halfTravels(tArt, tBox, tStage, [null, posedBy(meshA, hemShear(2))]);
  const offMesh = halfTravels({ ...tArt, data: new Uint8Array(400).map((_, i) => (i % 20 < 4 ? 1 : 0)) }, tBox, tStage, [posedBy(meshA, (x, y) => [x, y]), posedBy(meshA, hemShear(2))]);
  say(
    'CK88_A_HALF_WITH_NO_ART_THE_MESH_DRAWS_OR_A_SLOT_SHOWING_NOTHING_ON_FRAME_0_IS_UNMEASURED_NOT_ZERO',
    noLower.tip === null && near(noLower.root, 0.5) && noShown.root === null && noShown.tip === null && offMesh.root === null && offMesh.tip === null,
    `art in the upper half only: root ${noLower.root} (by hand 0.5), tip ${noLower.tip}; frame 0 shows no attachment: ${JSON.stringify(noShown)}; art only left of the mesh: ${JSON.stringify(offMesh)}`,
    'a band with nothing to read is not a band that did not move: null, which the line reports as unmeasured; art outside every rest triangle is not drawn by the runtime, so it is not counted',
  );

  // STILL_REGIONS_DARK from the idle's posed geometry (issue #123; the head's own frame since issue #33).
  type StillRow = { slot: string; max_rig_px?: number; rms_rig_px?: number };
  type StillHalf = { instrument?: string; head_bone?: string; still_slots?: StillRow[]; max_rig_px?: number | null; rms_rig_px?: number; at?: { slot: string; frame: number | null } | null; tolerance_rig_px?: number; crossing?: Array<{ slot: string; depth_rig_px: number; area_rig_px2: number; frame: number }>; driven_slots?: string[]; unmeasured?: string };
  const halfOf = (fig: Record<string, unknown> | null, h: 'face' | 'feet'): StillHalf => ((fig?.STILL_REGIONS_DARK as Record<string, StillHalf> | undefined)?.[h] ?? {});
  const n = (v: number | null | undefined): number => v ?? NaN;
  const sig4 = (x: number): number => (x === 0 ? 0 : Number(x.toPrecision(4)));
  const slotsOf = (h: StillHalf): string => (h.still_slots ?? []).map((r) => r.slot).join(',');
  const stillOf = (o: string): string => checkFixtureLine(o, 'STILL_REGIONS_DARK').slice(0, 420);
  // The line recomputed from the same build's geometry rendered at another --max: no render grid may enter it.
  const atGrid = (label: string, m: number): string | null => {
    const g = join(dir, `${label}-geometry-${m}`);
    const r = spawnSync(suiteRigc(), ['render', '--candidate', join(dir, `${label}-out`, 'build'), '--animation', 'idle', '--fps', String(IDLE_FPS), '--max', String(m), '--geometry', '--out', g], { encoding: 'utf8', maxBuffer: 1 << 28 });
    if (r.status !== 0) return null;
    const ci = readCheckInputs(join(dir, label));
    const set = readFrameSet(g);
    const path = join(set.dir, GEOMETRY_FILE);
    return JSON.stringify(stillLine({ ...ci, parts: ci.parts as PartsFile, idleDuration: ci.idleDuration as number }, set, readGeometry(path, set.written), path, []));
  };
  const tracked = (fig: Record<string, unknown> | null): string => JSON.stringify(fig?.STILL_REGIONS_DARK ?? null);

  const roll = judged('face-roll', { from: ['head:face', 'head:mouth'], head: { roll: 2 } });
  const rf = halfOf(roll.fig, 'face');
  say(
    'CK40_A_FACE_AND_A_PART_ON_A_HEAD_THAT_ROLLS_AND_TRANSLATES_KEEP_THEIR_PLACE_IN_ITS_FRAME_TO_THE_ARITHMETIC_S_TOLERANCE',
    roll.status === 0 &&
      lineStatus(roll.fig, 'STILL_REGIONS_DARK') === 'PASS' &&
      rf.instrument === STILL_INSTRUMENT &&
      rf.head_bone === 'head' &&
      slotsOf(rf) === 'back,front' &&
      n(rf.max_rig_px) <= n(rf.tolerance_rig_px) &&
      n(rf.tolerance_rig_px) > 0,
    `exit ${roll.status}; ${stillOf(roll.out)}`,
    "both parts ride `head`, which the idle rolls 2 degrees each way while the root it hangs from translates 2 rig px: every point the head carries is still in the head's frame, by hand 0, and the reading is the arithmetic's rounding only — under the tolerance derived from it; the mouth rides `head` too and is drawn over the face, so it is in the still set",
  );
  const slid = judged('face-slide', { from: ['head:face', 'head:mouth'], peak: 0, head: { roll: 0, slide: 2 } });
  const sf2 = halfOf(slid.fig, 'face');
  const slidFail = failLine(slid.out, 'CHECK_STILL_REGIONS_DARK');
  say(
    'CK41_A_FACE_MESH_WEIGHTED_TO_A_BONE_OTHER_THAN_THE_HEAD_FAILS_BY_THE_SLIDE_IT_MAKES',
    slid.status === 1 &&
      onlyFailedCheckBar(slid.fig, 'STILL_REGIONS_DARK') &&
      lineStatus(slid.fig, 'STILL_REGIONS_DARK') === 'FAIL' &&
      sf2.max_rig_px === 2 &&
      sf2.at?.slot === 'back' &&
      sf2.at?.frame === 6 &&
      slidFail !== null &&
      slidFail.includes('slot "back" of the face\'s still set') &&
      slidFail.includes('in the frame of its head bone "head"') &&
      slidFail.includes('moves 2 rig px relative to that bone at idle frame 6'),
    `exit ${slid.status}; ${slidFail?.trim().slice(0, 360) ?? 'no CHECK_STILL_REGIONS_DARK line'}`,
    'the face is a mesh weighted wholly to a bone under `head` that the idle slides 2 rig px at t = 0.5 s (idle frame 6 at 12 fps) while its slot rides `head` itself: every point of it moves 2 relative to the head, by hand, and the line names the slot, the bone and the frame',
  );
  const small = judged('face-small', { from: ['head:face', 'head:mouth'], peak: 0, head: { roll: 2, slide: 0.05 } });
  const sm = halfOf(small.fig, 'face');
  // rigc reads key values through Math.fround; the slide is linear 0 -> d at frame 6 -> 0 at frame 12, so frame k moves d k/6 or d (12 - k)/6.
  const d05 = Math.fround(0.05);
  const rms05 = d05 * Math.sqrt(146 / (36 * 13));
  const smallGrids = [620, 660].map((m) => atGrid('face-small', m));
  say(
    'CK42_A_FACE_SLIDING_A_TWENTIETH_OF_A_RIG_PIXEL_ON_A_ROLLING_HEAD_FAILS_BY_THAT_TWENTIETH_AT_EVERY_RENDER_SIZE',
    small.status === 1 &&
      lineStatus(small.fig, 'STILL_REGIONS_DARK') === 'FAIL' &&
      sm.max_rig_px === sig4(d05) &&
      sm.at?.frame === 6 &&
      (sm.still_slots ?? []).find((r) => r.slot === 'back')?.rms_rig_px === sig4(rms05) &&
      n(sm.max_rig_px) > 1e6 * n(sm.tolerance_rig_px) &&
      smallGrids.every((g) => g !== null && g === tracked(small.fig)),
    `exit ${small.status}; max ${sm.max_rig_px} (by hand fround(0.05) = ${d05}), back's RMS ${(sm.still_slots ?? []).find((r) => r.slot === 'back')?.rms_rig_px} (by hand ${sig4(rms05)}), tolerance ${sm.tolerance_rig_px}; the line from the geometry at --max 620 and 660: ${smallGrids.map((g) => (g === null ? 'not rendered' : g === tracked(small.fig) ? "check.json's, byte for byte" : 'DIFFERENT')).join(', ')}`,
    "the slide CK41 plants, a hundredth of a frame pixel at the idle's scale, on a head that also rolls: the pixel reading this line held until issue #123 could not resolve it; from the geometry it is the slide itself, by hand — max fround(0.05), RMS fround(0.05) sqrt(146 / 468) over the 13 frames — far above the arithmetic's tolerance, and the same line at every render size",
  );
  const sfo = halfOf(slide.fig, 'face');
  say(
    'CK43_A_FACE_THAT_MOVES_WITH_THE_BONE_ITS_SLOT_RIDES_IS_STILL_IN_THAT_FRAME',
    lineStatus(slide.fig, 'STILL_REGIONS_DARK') === 'PASS' && sfo.head_bone === 'root' && n(sfo.max_rig_px) <= n(sfo.tolerance_rig_px) && failLine(slide.out, 'CHECK_STILL_REGIONS_DARK') === null,
    stillOf(slide.out),
    "CK11's rig: the face rides the root the idle slides 8 px. Its head bone is the bone its slot rides, so the whole face moving with it is the head moving, which the line does not judge; the root's motion is the feet half's to see",
  );
  const bangs = judged('face-bangs', { from: ['head:face', 'full:front hair'], peak: 0, head: { roll: 2, bang: 3 } });
  const bf = halfOf(bangs.fig, 'face');
  const bangRow = (bf.crossing ?? []).find((c) => c.slot === 'front');
  say(
    'CK93_A_FRINGE_SWINGING_OVER_THE_FACE_IS_REPORTED_BY_ITS_DEPTH_AND_DOES_NOT_FAIL_THE_STILL_SET',
    bangs.status === 0 &&
      lineStatus(bangs.fig, 'STILL_REGIONS_DARK') === 'PASS' &&
      slotsOf(bf) === 'back' &&
      n(bf.max_rig_px) <= n(bf.tolerance_rig_px) &&
      bangRow !== undefined &&
      bangRow.depth_rig_px > 0 &&
      bangRow.depth_rig_px <= 3 &&
      bangRow.area_rig_px2 > 0 &&
      bangRow.frame === 6,
    `exit ${bangs.status}; ${stillOf(bangs.out)}`,
    "the front part is a mesh weighted wholly to a bone the idle swings 3 rig px left of the head, over the face: not carried by the head alone, so not in the still set, and its swing is reported — how deep it reaches into the face region (a point that starts outside the region and travels 3 is never deeper than 3, by hand) and how much it covers at the peak, idle frame 6 — with no bar",
  );
  const backArt = checkPartRaster(CHECK_PARTS[0]);
  let lowest = -1;
  for (let y = 0; y < backArt.height; y++) for (let x = 0; x < backArt.width; x++) if (backArt.data[(y * backArt.width + x) * 4 + 3] > ART_ALPHA) lowest = y;
  const deformWant = 0.5 * ((lowest + 1) / CHECK_PARTS[0].h);
  const deformed = judged('face-deformed', { from: ['head:face', 'full:topwear'], peak: 0, stretchMesh: 0.5 });
  const df = halfOf(deformed.fig, 'face');
  say(
    'CK94_A_FACE_MESH_DEFORMED_BY_A_BONE_OTHER_THAN_THE_HEAD_FAILS_BY_THE_DEFORMATION_AT_ITS_LOWEST_ART',
    deformed.status === 1 && lineStatus(deformed.fig, 'STILL_REGIONS_DARK') === 'FAIL' && df.head_bone === 'yoke' && df.max_rig_px === sig4(deformWant) && df.at?.frame === 6,
    `exit ${deformed.status}; max ${df.max_rig_px} rig px at frame ${df.at?.frame} (by hand 0.5 x ${lowest + 1}/${CHECK_PARTS[0].h} = ${sig4(deformWant)})`,
    "the face mesh's top corners ride its slot's bone `yoke` and its bottom corners `hem`, which the idle lowers 0.5 at t = 0.5 s: inside each triangle the displacement grows linearly from 0 at the top edge to 0.5 at the bottom, so it is largest at the lower edge of the lowest art row (alpha above 8), 0.5 (y + 1)/80 by hand",
  );

  const foot = judged('foot-small', { from: ['full:topwear', 'full:footwear'], peak: 0.05 });
  const ff = halfOf(foot.fig, 'feet');
  const footFail = failLine(foot.out, 'CHECK_STILL_REGIONS_DARK');
  const footGrids = [620, 660].map((m) => atGrid('foot-small', m));
  say(
    'CK95_A_FOOT_MOVING_A_TWENTIETH_OF_A_RIG_PIXEL_FAILS_THE_FEET_HALF_BY_THAT_TWENTIETH_AT_EVERY_RENDER_SIZE',
    lineStatus(foot.fig, 'STILL_REGIONS_DARK') === 'FAIL' &&
      ff.instrument === STILL_INSTRUMENT &&
      ff.max_rig_px === sig4(d05) &&
      ff.at?.frame === 6 &&
      footFail !== null &&
      footFail.includes('slot "front" of the feet') &&
      footGrids.every((g) => g !== null && g === tracked(foot.fig)),
    `exit ${foot.status}; ${footFail?.trim().slice(0, 300) ?? 'no CHECK_STILL_REGIONS_DARK line'}; the line from the geometry at --max 620 and 660: ${footGrids.map((g) => (g === null ? 'not rendered' : g === tracked(foot.fig) ? "check.json's, byte for byte" : 'DIFFERENT')).join(', ')}`,
    "the footwear part rides the root, which the idle moves fround(0.05) rig px at idle frame 6 — about a fortieth of a frame pixel at the idle's scale, under what a heat reading resolves on some grids (issue #123); in screen space, from the geometry, it is that motion exactly, and the same line at every render size",
  );
  const C = 1216;
  say(
    'CK96_THE_TOLERANCE_IS_THE_ARITHMETIC_S_ROUNDING_COUNT_TIMES_THE_SPACING_OF_DOUBLES_AT_THE_LARGEST_COORDINATE',
    STILL_ROUNDINGS === 4 + 4 + 11 + 15 + 1 &&
      ulpOf(1) === 2 ** -52 &&
      ulpOf(1024) === 2 ** -42 &&
      ulpOf(1023.75) === 2 ** -43 &&
      ulpOf(C) === 2 ** -42 &&
      stillTolerance(C, 1) === Math.SQRT2 * 2 * 35 * 2 ** -42 &&
      stillTolerance(C, 0.5) === stillTolerance(C, 1) &&
      stillTolerance(C, 2) === 4 * stillTolerance(C, 1) &&
      stillTolerance(0.25, 1) === stillTolerance(1, 1),
    `roundings ${STILL_ROUNDINGS}; ulp(1) ${ulpOf(1)}, ulp(1024) ${ulpOf(1024)}, ulp(1023.75) ${ulpOf(1023.75)}; tolerance at C = ${C}, M = 1: ${stillTolerance(C, 1)} rig px`,
    "the bar is a numerical tolerance and nothing else: 35 roundings on the longest path (rigc's rest and posed vertex 4 each, the head map 11, the way back 15, the difference 1), each at most 2 M^2 ulp(C), and sqrt(2) for the length — by hand; M and C below 1 are taken as 1",
  );
  const twoBones = judged('face-two-bones', { from: ['head:face', 'head:face'], peak: 0, blinkSquash: 0.5 });
  const tb = checkFixtureLine(twoBones.out, 'STILL_REGIONS_DARK');
  say(
    'CK44_A_FACE_WITH_NO_ONE_HEAD_BONE_LEAVES_THE_FACE_UNMEASURED_AND_THE_LINE_SAYS_SKIP',
    lineStatus(twoBones.fig, 'STILL_REGIONS_DARK') === 'SKIP' && tb.includes('face: no head bone to measure it in: the face parts ride "back" on "root", "front" on "eye"'),
    tb.slice(0, 300),
    "the head frame is one bone's; face parts on two bones have none, and no bone is picked for them — the face half says so, and with no feet either the line is a SKIP, never a pass",
  );
  const shut = judged('blink-hole', { from: ['head:face', 'head:eyewhite-r'], peak: 0, blinkSquash: 0.1 });
  const holeFail = failLine(shut.out, 'CHECK_BLINK_NO_HOLE');
  const holeFig = shut.fig?.BLINK_NO_HOLE as { hole_px?: number; idle_frames_closed?: number[] } | undefined;
  say(
    'CK12_A_SHUT_EYE_OVER_NOTHING_FAILS_BLINK_NO_HOLE_WITH_THE_COUNT_AND_THE_FRAMES',
    shut.status === 1 && onlyFailedCheckBar(shut.fig, 'BLINK_NO_HOLE') && holeFail !== null && holeFig !== undefined && (holeFig.hole_px ?? 0) > 0 && holeFail.includes(`${holeFig.hole_px} px show the background`) && JSON.stringify(holeFig.idle_frames_closed) === '[6,7]',
    `exit ${shut.status}; ${holeFail?.trim() ?? 'no CHECK_BLINK_NO_HOLE line'}; idle frames closed ${JSON.stringify(holeFig?.idle_frames_closed)}`,
    'the eye part reaches past the face on one side, so squashing it shows the page there; the blink holds 0.5 s to 0.6 s, which at 12 fps is frames 6 and 7 (0.5 and 0.583 s)',
  );
  {
    const home = join(dir, 'blink-two-1304');
    writeCheckRig(home, { from: ['head:face', 'head:eyewhite-r'], peak: 0, blinkSquash: 0.1 });
    const motion = JSON.parse(readFileSync(join(home, 'motion.json'), 'utf8')) as MotionSpec;
    const eyeTrack = motion.animations.idle.tracks.find((t) => t.group === 'eyes' && t.property === 'scaley');
    if (eyeTrack === undefined) throw new Error('CK1304_FIXTURE_HAS_NO_EYE_TRACK');
    // Closed [.25,.35] and [.75,.85]: frames [3,4] and [9,10] by hand.
    eyeTrack.keys = [
      { t: 0, v: [1] }, { t: 0.2, v: [1] }, { t: 0.25, v: [0.1] }, { t: 0.35, v: [0.1] }, { t: 0.4, v: [1] },
      { t: 0.7, v: [1] }, { t: 0.75, v: [0.1] }, { t: 0.85, v: [0.1] }, { t: 0.9, v: [1] }, { t: 1, v: [1] },
    ];
    writeFileSync(join(home, 'motion.json'), rigJsonText(motion));
    const out = join(dir, 'blink-two-1304-out');
    const heldTracks: unknown[][] = [];
    const bin = suiteRigc();
    const runner: RigcRunner = (args) => {
      if (args[0] === 'build' && args.includes('--motion')) {
        const path = args[args.indexOf('--motion') + 1];
        const held = readJsonFile(path) as { animations?: Record<string, { tracks?: unknown[] }> } | null;
        const tracks = held?.animations?.[BLINK_ANIMATION]?.tracks;
        if (tracks !== undefined) heldTracks.push(tracks);
      }
      return spawnRigc(bin, args);
    };
    const report = checkStage({ rig: home, out, noExtremes: true }, runner, bin, () => {});
    const checked = { status: report.figures.PASS ? 0 : 1 };
    const row = readJsonFile(join(out, 'check.json'))?.BLINK_NO_HOLE as {
      status?: string; closed?: string[]; idle_frames_closed?: number[]; idle_frames_closed_per_blink?: number[][];
    } | undefined;
    const holeLines = report.problems.filter((p) => p.code === 'CHECK_BLINK_NO_HOLE').map((p) => p.object);
    say('CK1304_CHECK_UNIONS_CLOSED_FRAMES_PER_BLINK_WITHOUT_THE_OPEN_GAP',
      checked.status === 1 && row?.status === 'FAIL' && row.closed?.length === 2 &&
        JSON.stringify(row.idle_frames_closed) === '[3,4,9,10]' && JSON.stringify(row.idle_frames_closed_per_blink) === '[[3,4],[9,10]]' &&
        holeLines.length === 2 && holeLines.some((l) => l.includes('blink.t')) && holeLines.some((l) => l.includes('blink.more[0]')) &&
        !Object.hasOwn(holeFig ?? {}, 'idle_frames_closed_per_blink'),
      `verdict ${checked.status}; row ${JSON.stringify(row)}; hole objects ${holeLines.join(' | ')}`,
      'issue #1304: the actual check keeps both windows and reports their sorted union, omits the multi-only field for CK12, and fires the planted hole once for each blink');
    say('CK1304_HELD_RENDER_DEDUPLICATES_REPEATED_EYE_TARGETS',
      heldTracks.length === 1 && heldTracks[0].length === 1,
      JSON.stringify(heldTracks),
      'issue #1304: two closed runs on the eyes group need one held render track; duplicate property tracks would make the mandatory still build fail');

    // A second eye target has an unmatched early blink; ordinal pairing would
    // miss both true intersections [.30,.35] and [.80,.85], frames 4 and 10.
    const parts = readParts(join(home, 'parts.json'));
    parts.parts[0].from = 'head:eyewhite-l';
    writeFileSync(join(home, 'parts.json'), serializeParts(parts));
    motion.animations.idle.tracks.push({ bone: 'root', property: 'scaley', keys: [
      { t: 0, v: [1] }, { t: 0.05, v: [0.1] }, { t: 0.1, v: [0.1] }, { t: 0.12, v: [1] },
      { t: 0.25, v: [1] }, { t: 0.3, v: [0.1] }, { t: 0.4, v: [0.1] }, { t: 0.45, v: [1] },
      { t: 0.75, v: [1] }, { t: 0.8, v: [0.1] }, { t: 0.9, v: [0.1] }, { t: 0.95, v: [1] }, { t: 1, v: [1] },
    ] });
    writeFileSync(join(home, 'motion.json'), rigJsonText(motion));
    const intersectOut = join(dir, 'blink-target-intersections-1304-out');
    const intersect = runCli(['check', '--rig', home, '--out', intersectOut, '--no-extremes']);
    const intersectRow = readJsonFile(join(intersectOut, 'check.json'))?.BLINK_NO_HOLE as typeof row;
    say('CK1304_CHECK_INTERSECTS_EYE_TARGETS_BY_TIME_INSTEAD_OF_ORDINAL',
      intersect.status === 1 && intersectRow?.status === 'FAIL' &&
        JSON.stringify(intersectRow.idle_frames_closed) === '[4,10]' &&
        JSON.stringify(intersectRow.idle_frames_closed_per_blink) === '[[4],[10]]',
      `exit ${intersect.status}; ${JSON.stringify(intersectRow)}`,
      'issue #1304: a different eye target has an extra early run; corresponding windows are their actual time intersections, never equally numbered records');
    const rootTrack1304 = motion.animations.idle.tracks.find(t => t.bone === 'root' && t.property === 'scaley');
    if (rootTrack1304 === undefined) throw new Error('CK1304_FIXTURE_HAS_NO_ROOT_SCALE_TRACK');
    rootTrack1304.keys = [
      { t: 0, v: [1] }, { t: 0.05, v: [0.1] }, { t: 0.1, v: [0.1] }, { t: 0.12, v: [1] }, { t: 1, v: [1] },
    ];
    writeFileSync(join(home, 'motion.json'), rigJsonText(motion));
    const noCommonOut1304 = join(dir, 'blink-no-common-1304-out');
    const noCommon1304 = runCli(['check', '--rig', home, '--out', noCommonOut1304, '--no-extremes']);
    const noCommonRow1304 = readJsonFile(join(noCommonOut1304, 'check.json'))?.BLINK_NO_HOLE as typeof row;
    say('CK1304_EMPTY_CLOSED_INTERSECTION_CANNOT_SUPPRESS_A_MEASURED_HOLE',
      noCommon1304.status === 1 && noCommonRow1304?.status === 'FAIL' &&
        JSON.stringify(noCommonRow1304.idle_frames_closed) === '[]' && failLine(noCommon1304.out, 'CHECK_BLINK_NO_HOLE') !== null,
      `exit ${noCommon1304.status}; ${JSON.stringify(noCommonRow1304)}; ${failLine(noCommon1304.out, 'CHECK_BLINK_NO_HOLE')}`,
      'issue #1304: no simultaneous closed frame removes the reported frames, never the measured background-hole refusal');
  }
  // The same blink, read by STILL_REGIONS_DARK: the eye the blink squashes moves, the face does not.
  const eyePart = CHECK_PARTS[1];
  const eyeArt = checkPartRaster(eyePart);
  let eyeReach = 0;
  for (let y = 0; y < eyeArt.height; y++) {
    for (let x = 0; x < eyeArt.width; x++) if (eyeArt.data[(y * eyeArt.width + x) * 4 + 3] > ART_ALPHA) eyeReach = Math.max(eyeReach, Math.abs(y - eyePart.h / 2), Math.abs(y + 1 - eyePart.h / 2));
  }
  const eyeWant = (1 - Math.fround(0.1)) * eyeReach;
  const shutGeo = join(dir, 'blink-hole-out', 'idle_frames', 'idle', GEOMETRY_FILE);
  const shutStage = (JSON.parse(readFileSync(join(dir, 'blink-hole', 'rig.json'), 'utf8')) as { skeleton: { x: number; y: number; width: number; height: number } }).skeleton;
  const shutPoses = existsSync(shutGeo) ? attachmentPoses(shutGeo, readFrameSet(join(dir, 'blink-hole-out', 'idle_frames')).written) : [];
  const eyeMoved = shutPoses.length === 0 ? null : stillReading(placedArt(eyePart.x, eyePart.y, eyeArt), shutStage, shutPoses.map((f) => f.get('front') ?? null), shutPoses.map(() => null));
  const blinkFace = halfOf(shut.fig, 'face');
  say(
    'CK92_A_BLINK_MOVES_THE_EYE_IT_SQUASHES_AND_LEAVES_THE_FACE_S_STILL_SET_STILL',
    lineStatus(shut.fig, 'STILL_REGIONS_DARK') === 'PASS' &&
      slotsOf(blinkFace) === 'back' &&
      n(blinkFace.max_rig_px) <= n(blinkFace.tolerance_rig_px) &&
      eyeMoved !== null &&
      (blinkFace.crossing ?? []).length === 0 &&
      Math.abs(n(eyeMoved.max) - eyeWant) <= 1e-9 &&
      (eyeMoved.frame === 6 || eyeMoved.frame === 7),
    `${stillOf(shut.out)}; the eye's own art moves ${eyeMoved?.max} rig px at frame ${eyeMoved?.frame}, the blink held over frames 6 and 7 (by hand (1 - fround(0.1)) x ${eyeReach} = ${eyeWant})`,
    "CK12's rig: the eye rides a bone of its own that the blink squashes to 0.1 about the eye's centre, so its farthest art edge moves 0.9 of its distance from that centre, by hand; it is not carried by the face's bone, so it is not in the still set, and the face is still to the arithmetic's tolerance — the blink's motion is intended and the line does not judge it",
  );

  // The geometry the face half reads: absent is a reason, disagreeing with its frames is a refusal, and the head bone is read off the slots.
  const geoSet = join(dir, 'geo-planted');
  cpSync(join(dir, 'face-roll-out', 'idle_frames'), geoSet, { recursive: true });
  const geoPath = join(geoSet, 'idle', 'geometry.json');
  const geoText = existsSync(geoPath) ? readFileSync(geoPath, 'utf8') : '{}';
  const clean = readBoneTrack(readFrameSet(geoSet), 'head');
  const geo = JSON.parse(geoText) as { viewport: { scale: number }; frames: Array<{ bones: Array<{ name: string }> }> };
  geo.viewport.scale *= 2;
  writeFileSync(geoPath, JSON.stringify(geo));
  const wrongGrid = refusals(() => readBoneTrack(readFrameSet(geoSet), 'head'));
  geo.viewport.scale /= 2;
  geo.frames[3].bones = geo.frames[3].bones.filter((b) => b.name !== 'head');
  writeFileSync(geoPath, JSON.stringify(geo));
  const noBone = refusals(() => readBoneTrack(readFrameSet(geoSet), 'head'));
  rmSync(geoPath);
  const noGeometry = readBoneTrack(readFrameSet(geoSet), 'head');
  const oneBone = headBoneOf({ rig: { slots: [{ name: 'a', bone: 'skull' }, { name: 'b', bone: 'skull' }] }, parts: { rig_size: [4, 4], scale_rig_per_source: 1, parts: [{ name: 'a', from: 'head:face' }, { name: 'b', from: 'full:topwear' }], ghost_px: {} } as unknown as PartsFile });
  say(
    'CK45_THE_HEAD_TRACK_IS_READ_OFF_GEOMETRY_JSON_AND_A_FILE_THAT_DISAGREES_WITH_ITS_FRAMES_IS_REFUSED_BY_NAME',
    typeof clean === 'object' &&
      clean.frames.length === readFrameSet(geoSet).frames.length &&
      (wrongGrid?.problems.length === 1 && wrongGrid.problems[0].code === 'CHECK_GEOMETRY_FILE') &&
      (wrongGrid?.problems[0].detail.includes('viewport scale') ?? false) &&
      (noBone?.problems.length === 1 && noBone.problems[0].code === 'CHECK_GEOMETRY_FILE') &&
      (noBone?.problems[0].detail.includes('frame 3 has no bone "head"') ?? false) &&
      typeof noGeometry === 'string' &&
      noGeometry.includes('geometry.json does not exist') &&
      'bone' in oneBone &&
      oneBone.bone === 'skull',
    `clean: ${typeof clean === 'string' ? clean : `${clean.frames.length} frame(s) of "${clean.bone}"`}; viewport doubled: ${wrongGrid?.problems[0].detail.slice(0, 110) ?? 'read'}; bone dropped from frame 3: ${noBone?.problems[0].detail ?? 'read'}; file removed: ${typeof noGeometry === 'string' ? noGeometry.slice(-90) : 'read'}; head bone from the face's slot: ${JSON.stringify(oneBone)}`,
    "the head's transform comes from rigc's geometry.json beside the frames; one on another grid would carry the face onto the wrong pixels, and a frame without the bone would leave a hole in the track — each is a refusal naming the field, while no file at all leaves the face half unmeasured with the reason; the head bone is the bone the face part's slot rides (a slot named nothing like a head), never a name",
  );

  // RECOMPOSITE_HOLES (issue #25): a parts.json that records a large hole must be reported, and must not fail a rig that is otherwise green.
}

function runCheckStretchCases(dir: string, say: ReturnType<typeof counter>['say']): void {
  const makeRest = (slot: string, vertices = [0, 0, 1, 0, 0, 1]) => ({ slot, attachment: slot, kind: 'mesh' as const, vertices, triangles: [0, 1, 2] });
  const posed = (slot: string, scale: number) => ({ slot, attachment: slot, vertices: [0, 0, scale, 0, 0, scale], color: [1, 1, 1, 1] as [number, number, number, number] });
  const take = 'side clip "probe"';
  const meshes = [makeRest('first'), makeRest('greater')];
  const frame = (scale: number) => ({ index: 0, time: 0, pieces: [], attachments: [posed('first', 1.92645), posed('greater', scale)] });
  const tieFrame = frame(1.92649);
  const stock = stretchLine({ meshes, frames: [tieFrame], viewport: null, setupBones: null, frameBones: [], times: [0] }, 'geometry.json', []);
  const stockWorst = 'worst' in stock ? stock.worst as { slot?: string } | undefined : undefined;
  const tie: string[] = [], roundedRed: string[] = [], degenerate: string[] = [], empty: string[] = [];
  const tiePass = clipStretchReading(take, meshes, [tieFrame], {}, {}, line => tie.push(line));
  const roundedPass = clipStretchReading(take, meshes, [frame(1.92652)], {}, {}, line => roundedRed.push(line));
  const flatMesh = makeRest('flat', [0, 0, 0, 0, 0, 0]);
  const emptyFrame = { ...tieFrame, attachments: [] };
  const flatPass = clipStretchReading(take, [flatMesh], [emptyFrame], {}, {}, line => degenerate.push(line));
  const emptyPass = clipStretchReading(take, [], [emptyFrame], {}, {}, line => empty.push(line));
  say('CK1623_CLIP_STRETCH_SELECTS_RAW_PEAK_AND_USES_STOCK_ROUNDING_WITH_UNMEASURED_AND_DEGENERATE_CONTROLS',
    stock.status === 'PASS' && stockWorst?.slot === 'first' &&
      tiePass && tie[0]?.includes('peak 1.926490x (gate 1.926x, limit 1.926544x), 1 frame at 12 fps, mesh "greater"') &&
      !roundedPass && roundedRed[0]?.startsWith('  FAIL  CHECK_CLIP_STRETCH: side clip "probe" — peak 1.926520x (gate 1.927x, limit 1.926544x)') &&
      !flatPass && degenerate.join('\n') === '  FAIL  CHECK_CLIP_STRETCH: side clip "probe" — mesh "flat" attachment "flat" has 3 rest edge(s) of length 0. First is triangle 0, edge 0-1, with no stretch ratio (see rig-parts guide CHECK_CLIP_STRETCH)' &&
      !emptyPass && empty.join('\n') === '  SKIP  CHECK_CLIP_STRETCH: side clip "probe" — no sampled frame shows a measurable mesh triangle edge',
    `rounded tie stock ${JSON.stringify(stockWorst)}; diagnostic ${tie.join(' | ')}; rounded refusal ${roundedRed.join(' | ')}; degenerate ${degenerate.join(' | ')}; empty ${empty.join(' | ')}`,
    'issue #1623: the new text names the largest unrounded peak, keeps the stock rounded threshold and never returns green for a zero-length rest edge');

  const stretchRun = (label: string, by: number): { status: number; out: string; fig: Record<string, unknown> | null; geo: string; checkFile: string } => {
    const r = join(dir, label);
    writeCheckRig(r, { stretchMesh: by });
    const res = runCli(['check', '--rig', r, '--out', join(dir, `${label}-out`)]);
    return { ...res, fig: readJsonFile(join(dir, `${label}-out`, 'check.json')), geo: join(dir, `${label}-out`, 'idle_frames', 'idle', GEOMETRY_FILE), checkFile: join(dir, `${label}-out`, 'check.json') };
  };
  type StretchFig = { status?: string; severity?: number; max_ratio?: number; min_ratio?: number; frames?: number; worst?: { slot: string; triangle: number; vertices: number[]; edge: number[]; frame: number; ratio: number } };
  const rest = CHECK_PARTS[0].h;
  const stretchBy = 8;
  const mild = stretchRun('stretch-mild', stretchBy);
  const mf = mild.fig?.TEXTURE_STRETCH as StretchFig | undefined;
  const want = Number(((rest + stretchBy) / rest).toFixed(3));
  say(
    'CK30_A_MESH_THE_IDLE_STRETCHES_READS_THE_HAND_COMPUTED_RATIO_ON_THE_NAMED_TRIANGLE_AND_FRAME',
    mild.status === 0 &&
      mild.fig?.PASS === true &&
      mf?.status === 'PASS' &&
      mf.severity === want &&
      mf.max_ratio === want &&
      mf.min_ratio === 1 &&
      mf.frames === IDLE_FPS + 1 &&
      JSON.stringify(mf.worst) === JSON.stringify({ slot: CHECK_PARTS[0].name, triangle: 0, vertices: [0, 1, 2], edge: [1, 2], frame: IDLE_FPS / 2, ratio: want }) &&
      existsSync(mild.geo) &&
      mild.out.includes(`  TEXTURE_STRETCH: PASS — `),
    `exit ${mild.status}; ${checkFixtureLine(mild.out, 'TEXTURE_STRETCH').slice(0, 260)}…; geometry.json ${existsSync(mild.geo) ? 'written' : 'ABSENT'}`,
    `the positive control through the real render: the fixture's back part is a four-vertex mesh whose bottom edge the idle lowers ${stretchBy} units at t = 0.5 s, so its ${rest}-unit sides read (${rest} + ${stretchBy}) / ${rest} = ${want} at frame ${IDLE_FPS / 2} of ${IDLE_FPS + 1}, on triangle 0 (vertices 0 1 2, edge 1-2) — the first of the two that tie — and no edge ever shortens`,
  );

  // The same file forged: frame 3 put back at rest, then vertex 1 moved along edge 0-1 by its own length — that edge doubles, 1-2 grows to sqrt(w^2 + h^2)/h, and triangle 1 (2 3 0) does not hold vertex 1.
  const forgedGeo = join(dir, 'forged-geometry.json');
  let forgeNote = 'CK30 wrote no geometry.json to forge';
  let forgedLine: Record<string, unknown> | null = null;
  const forgedProblems: Problem[] = [];
  if (existsSync(mild.geo)) {
    const g = JSON.parse(readFileSync(mild.geo, 'utf8')) as { rest: Array<{ slot: string; kind: string; vertices: number[] }>; frames: Array<{ index: number; attachments: Array<{ slot: string; vertices: number[] }> }> };
    const r0 = g.rest.find((r) => r.slot === CHECK_PARTS[0].name && r.kind === 'mesh');
    const f3 = g.frames.find((f) => f.index === 3)?.attachments.find((a) => a.slot === CHECK_PARTS[0].name);
    if (r0 !== undefined && f3 !== undefined) {
      const v = [...r0.vertices];
      v[2] = v[2] + (v[2] - v[0]);
      v[3] = v[3] + (v[3] - v[1]);
      f3.vertices = v;
      writeFileSync(forgedGeo, JSON.stringify(g));
      forgedLine = stretchLine(readGeometry(forgedGeo, g.frames.length), forgedGeo, forgedProblems) as Record<string, unknown>;
      forgeNote = `${JSON.stringify(forgedLine.worst)}; ${forgedProblems.map((p) => `FAIL  ${p.code}: ${p.object} — ${p.detail.slice(0, 80)}`).join(' | ') || 'no problem'}`;
    }
  }
  say(
    'CK31_A_FORGED_GEOMETRY_WITH_ONE_EDGE_DOUBLED_FAILS_NAMING_THE_SLOT_TRIANGLE_EDGE_AND_FRAME',
    forgedLine !== null &&
      forgedLine.status === 'FAIL' &&
      forgedLine.severity === 2 &&
      forgedProblems.length === 1 &&
      forgedProblems[0].code === 'CHECK_TEXTURE_STRETCH' &&
      forgedProblems[0].object === `mesh "${CHECK_PARTS[0].name}" triangle 0 (vertices 0 1 2), edge 0-1, idle frame 3` &&
      forgedProblems[0].detail.startsWith(`the edge is 2 times its rest length (max(ratio, 1/ratio) 2); <= ${TEXTURE_STRETCH_CEILING} is required`),
    forgeNote,
    "the brief's mutant: the frame the stretch is forged into is not the one the idle itself stretches most (6), so a line that named the idle's own worst, or the frame of the file's last change, would name the wrong one",
  );

  const hard = stretchRun('stretch-hard', rest);
  const hardFail = failLine(hard.out, 'CHECK_TEXTURE_STRETCH');
  const others = hard.out.split('\n').filter((l) => l.startsWith('  FAIL  ') && !l.startsWith('  FAIL  CHECK_TEXTURE_STRETCH'));
  say(
    'CK32_A_MESH_THE_IDLE_STRETCHES_TO_TWICE_ITS_LENGTH_FAILS_THE_CHECK_END_TO_END_AND_NOTHING_ELSE_DOES',
    hard.status === 1 &&
      onlyFailedCheckBar(hard.fig, 'TEXTURE_STRETCH') &&
      hard.fig?.PASS === false &&
      lineStatus(hard.fig, 'TEXTURE_STRETCH') === 'FAIL' &&
      hardFail === `  FAIL  CHECK_TEXTURE_STRETCH: mesh "${CHECK_PARTS[0].name}" triangle 0 (vertices 0 1 2), edge 1-2, idle frame ${IDLE_FPS / 2} — the edge is 2 times its rest length (max(ratio, 1/ratio) 2); <= ${TEXTURE_STRETCH_CEILING} is required; vertex 1 is weighted to "yoke" 1 and vertex 2 to "hem" 1; none of these bones hangs on a chain of the idle; weight step edge 1-2 bone "yoke": vertex 1 share 1, vertex 2 share 0; pre-cut shares unavailable; if the influence cut made this step: meshes.back.influences {"maxInfluences": null, "floor": "continuous"} — the texture on it is stretched: the bones this mesh is weighted to move apart (amplitudes too large down a chain), or a vertex blends bones that move against each other (see rig-parts guide CHECK_TEXTURE_STRETCH)` &&
      others.length === 0,
    `exit ${hard.status}; ${hardFail?.trim().slice(0, 200) ?? 'no CHECK_TEXTURE_STRETCH line'}…; other FAIL lines: ${others.length}`,
    `the side lowered by its own length (${rest} units) doubles; the gate passes it, the loop closes and the seam is the setup pose, so this line is the only one that sees it — and, since issue #314, it names the edge's bones off rig.json: vertex 1 (top-right) is weighted wholly to yoke and vertex 2 (bottom-right) to hem, and the idle keys hem_ctl's translatey and the root's translatex, no rotate, so there is no chain to name`,
  );

  const stretchAgain = stretchRun('stretch-mild-2', stretchBy);
  // Issue #1378: the model file carries image paths relative to the check's output folder, so build is set aside while both reports' build.model_sha256 are held to their model files.
  const withoutBuildRecord = (bytes: Buffer | null): Buffer | null => {
    if (bytes === null) return null;
    const { build: _build, ...rest } = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
    return Buffer.from(`${JSON.stringify(rest, null, 1)}\n`);
  };
  const { build: _mildBuild, ...mildWithoutBuild } = mild.fig ?? {};
  const { build: _againBuild, ...againWithoutBuild } = stretchAgain.fig ?? {};
  const sameGeo = existsSync(mild.geo) && existsSync(stretchAgain.geo) && Buffer.compare(readFileSync(mild.geo), readFileSync(stretchAgain.geo)) === 0;
  const sameCheck = mild.fig !== null && stretchAgain.fig !== null && JSON.stringify(mildWithoutBuild) === JSON.stringify(againWithoutBuild);
  const firstCheckBytes = existsSync(mild.checkFile) ? readFileSync(mild.checkFile) : null;
  const secondCheckBytes = existsSync(stretchAgain.checkFile) ? readFileSync(stretchAgain.checkFile) : null;
  const firstWithoutBuild = withoutBuildRecord(firstCheckBytes);
  const secondWithoutBuild = withoutBuildRecord(secondCheckBytes);
  const sameCheckBytes = firstWithoutBuild !== null && secondWithoutBuild !== null && Buffer.compare(firstWithoutBuild, secondWithoutBuild) === 0;
  const bothBuildMatch =
    checkBuildMatchesModel(mild.checkFile, join(dir, 'stretch-mild-out', 'build', 'skeleton.model.json')) &&
    checkBuildMatchesModel(stretchAgain.checkFile, join(dir, 'stretch-mild-2-out', 'build', 'skeleton.model.json'));
  say(
    'CK33_TWO_RUNS_ON_A_STRETCHED_MESH_WRITE_THE_SAME_GEOMETRY_AND_BYTE_IDENTICAL_CHECK_JSON',
    stretchAgain.status === 0 && sameGeo && sameCheck && sameCheckBytes && bothBuildMatch,
    `second run exit ${stretchAgain.status}; geometry.json ${sameGeo ? 'byte-identical' : 'DIFFERS'}; check.json ${sameCheck ? 'identical' : 'DIFFERS'}; actual bytes ${sameCheckBytes ? 'byte-identical' : 'DIFFERS'}; build.model_sha256 ${bothBuildMatch ? 'matches both model files' : 'MISMATCH'} (TEXTURE_STRETCH ${JSON.stringify((stretchAgain.fig?.TEXTURE_STRETCH as StretchFig | undefined)?.worst ?? null)})` +
      (stretchAgain.status === 0 && sameGeo && sameCheck && sameCheckBytes && bothBuildMatch ? '' : `; exact comparison ${JSON.stringify({ firstLabel: 'stretch-mild', firstRawSHA256: firstCheckBytes === null ? null : createHash('sha256').update(firstCheckBytes).digest('hex'), first: mild.fig, secondLabel: 'stretch-mild-2', secondRawSHA256: secondCheckBytes === null ? null : createHash('sha256').update(secondCheckBytes).digest('hex'), second: stretchAgain.fig })}`),
    "CK02 compares two runs of the fixture with no mesh, where this line is a SKIP; determinism of a figure has to be shown where there is a figure",
  );

  // Issue #270's CH04 on Linux: the edge length is sqrt(dx * dx + dy * dy), which rounds the same everywhere, not
  // Math.hypot, which Bun rounds one way on macOS and another on Linux. Planted (a): the demo earring's edge 11-10 at
  // idle frame 10, (dx, dy) = (34.26716181006313, 0.5713103861783111) over a rest edge of 34: its length must be
  // 34.27192399143071 to the bit (Linux's Math.hypot gives 34.27192399143072, measured). Planted (b): an exact tie —
  // two triangles on the same three points (vertices 0-2 and 3-5) stretched alike on two frames, listed either way round — names the earliest frame and
  // the lowest triangle index.
  const tieRest = (order: 'ab' | 'ba'): MeshRest => ({ slot: 's', attachment: 's', vertices: [0, 0, 34, 0, 0, 10, 0, 0, 34, 0, 0, 10], triangles: order === 'ab' ? [0, 1, 2, 3, 4, 5] : [3, 4, 5, 0, 1, 2] });
  const tiePose = (index: number): GeometryPose => ({ index, attachments: [{ slot: 's', attachment: 's', vertices: [0, 0, 34.26716181006313, 0.5713103861783111, 0, 10, 0, 0, 34.26716181006313, 0.5713103861783111, 0, 10] }] });
  const [ab] = stretchFigures([tieRest('ab')], [tiePose(0), tiePose(1)]);
  const [ba] = stretchFigures([tieRest('ba')], [tiePose(0), tiePose(1)]);
  const want117 = 34.27192399143071 / 34;
  say(
    'CK117_AN_EDGE_LENGTH_ROUNDS_THE_SAME_ON_EVERY_PLATFORM_AND_A_TIE_NAMES_THE_EARLIEST_FRAME_AND_LOWEST_TRIANGLE',
    edgeLength(34.26716181006313, 0.5713103861783111) === 34.27192399143071 &&
      ab.max?.ratio === want117 &&
      ab.max.triangle === 0 &&
      ab.max.frame === 0 &&
      JSON.stringify(ab.max.edge) === '[0,1]' &&
      ba.max?.ratio === want117 &&
      ba.max.triangle === 0 &&
      ba.max.frame === 0 &&
      JSON.stringify(ba.max.edge) === '[3,4]',
    `edgeLength ${edgeLength(34.26716181006313, 0.5713103861783111)} (Math.hypot here ${Math.hypot(34.26716181006313, 0.5713103861783111)}); listed a, b: max ${ab.max?.ratio} triangle ${ab.max?.triangle} edge ${JSON.stringify(ab.max?.edge)} frame ${ab.max?.frame}; listed b, a: max ${ba.max?.ratio} triangle ${ba.max?.triangle} edge ${JSON.stringify(ba.max?.edge)} frame ${ba.max?.frame}`,
    "issue #270: demo's check.json named triangle 85 for the earring's largest stretch on macOS and 22 on Linux from bit-identical vertices, because Math.hypot's last bit differs between the two; a figure the tree holds to bytes is computed with operations that round one way, and an exact tie is broken by position, never by the platform",
  );

  // Issue #314: the FAIL line names the bones the edge's two vertices hang on and the idle chains they hang on.
  // fixtures/squeeze.ts through the rig stage (its default control bones) and check: the proposer's mirror fails, and
  // the line names hairback_r2 and hairback_l2 on two chains, by their first links; the edge is the one propose's
  // squeeze lint predicted off the same lattice (PR120); one sign passes.
  const { say: squeezeSay, runCli: squeezeCli } = fixtureChildDiagnostics(say);
  const squeezeRun = (label: string, sign: 1 | -1): { rig: { status: number; out: string }; check: { status: number; out: string }; fig: Record<string, unknown> | null } => {
    const d = join(dir, label);
    const fx = writeRigFixture(d, squeezeConfig(sign), squeezeImages(), squeezeParts());
    const rig = squeezeCli(['rig', '--config', fx.config, '--parts', fx.parts, '--out', join(d, 'rig')]);
    const check = squeezeCli(['check', '--rig', join(d, 'rig'), '--parts', fx.parts, '--out', join(d, 'out')]);
    return { rig, check, fig: readJsonFile(join(d, 'out', 'check.json')) };
  };
  const mirrored = squeezeRun('squeeze-mirrored', -1);
  const oneSign = squeezeRun('squeeze-one-sign', 1);
  const predicted = lint(new PartSet(squeezeParts(), squeezeImages()), squeezeConfig(-1) as unknown as SkeletonSections).findings.find((x) => x.kind === 'squeeze');
  const sqFail = failLine(mirrored.check.out, 'CHECK_TEXTURE_STRETCH');
  const sqOthers = mirrored.check.out.split('\n').filter((l) => l.startsWith('  FAIL  ') && !l.startsWith('  FAIL  CHECK_TEXTURE_STRETCH'));
  const sqWorst = (mirrored.fig?.TEXTURE_STRETCH as StretchFig | undefined)?.worst;
  const sqWhere = predicted === undefined || predicted.kind !== 'squeeze' ? null : predicted.both.at;
  const vertexText = (v: { vertex: number; weights: Array<{ bone: string; weight: number }>; of: number }, first: boolean): string =>
    `${first ? `vertex ${v.vertex} is weighted to` : `vertex ${v.vertex} to`} ${v.weights.map((w) => `"${w.bone}" ${w.weight}`).join(', ')}${v.of > 2 ? ` (the largest 2 of ${v.of})` : ''}`;
  const sqBones =
    predicted === undefined || predicted.kind !== 'squeeze'
      ? null
      : `; ${predicted.vertices.map((v, i) => vertexText(v, i === 0)).join(' and ')}; on the idle's chains, the chain from "hairback_r0_ctl" carries "hairback_r2" and the chain from "hairback_l0_ctl" carries "hairback_l2"; weight step edge ${sqWhere!.edge.join('-')} bone "`;
  squeezeSay(
    'CK241_A_STRETCH_FAIL_NAMES_THE_BONES_ITS_EDGE_HANGS_ON_AND_THEIR_TWO_CHAINS_AND_ONE_SIGN_PASSES',
    mirrored.rig.status === 0 &&
      mirrored.check.status === 1 &&
      lineStatus(mirrored.fig, 'TEXTURE_STRETCH') === 'FAIL' &&
      sqOthers.length === 0 &&
      sqFail !== null &&
      sqWhere !== null &&
      sqWorst !== undefined &&
      sqWorst.triangle === sqWhere.triangle &&
      JSON.stringify(sqWorst.edge) === JSON.stringify(sqWhere.edge) &&
      sqWorst.frame === sqWhere.frame &&
      sqFail.startsWith(`  FAIL  CHECK_TEXTURE_STRETCH: mesh "hair" triangle ${sqWhere.triangle} (vertices ${sqWhere.vertices.join(' ')}), edge ${sqWhere.edge.join('-')}, idle frame ${sqWhere.frame} — `) &&
      sqBones !== null &&
      sqFail.includes(sqBones) &&
      sqFail.includes('pre-cut shares unavailable; if the influence cut made this step: meshes.hair.influences {"maxInfluences": null, "floor": "continuous"} — the texture on it is squeezed') &&
      oneSign.rig.status === 0 &&
      oneSign.check.status === 0 &&
      lineStatus(oneSign.fig, 'TEXTURE_STRETCH') === 'PASS',
    `mirrored: rig exit ${mirrored.rig.status}, check exit ${mirrored.check.status}; ${sqFail?.trim().slice(0, 520) ?? 'no CHECK_TEXTURE_STRETCH line'}…; check's worst ${JSON.stringify(sqWorst ?? null)}, lint's ${JSON.stringify(sqWhere)}; other FAIL lines ${sqOthers.length}; one sign: check exit ${oneSign.check.status}, TEXTURE_STRETCH ${lineStatus(oneSign.fig, 'TEXTURE_STRETCH')} ${(oneSign.fig?.TEXTURE_STRETCH as StretchFig | undefined)?.severity ?? ''}`,
    "issue #314: the examinee found which bones squeezed the edge by decoding rig.json's weight runs by hand; the line now carries that lookup — each vertex's two largest weights and the idle chains (CHAIN_LAG's) the bones hang on, each named once — and the weights it prints are the rig stage's, the same the squeeze lint rebuilt (the vertex text is composed from the lint's own weights)",
  );

  // edgeBonesText by hand: a chain a0_ctl > a1_ctl (two rotate-keyed links at one period), `tail` under a1, `body` on
  // root. One chain named once however many of its bones are named; a bone on no chain said; no chain at all; a mesh
  // with no weights rides its slot's bone; an attachment or a vertex the skin does not hold is said, not guessed.
  const hb = {
    bones: [
      { name: 'root' },
      { name: 'a0_ctl', parent: 'root' },
      { name: 'a0', parent: 'a0_ctl' },
      { name: 'a1_ctl', parent: 'a0' },
      { name: 'a1', parent: 'a1_ctl' },
      { name: 'tail', parent: 'a1' },
      { name: 'body', parent: 'root' },
    ],
    slots: [
      { name: 'm', bone: 'root', attachment: 'm' },
      { name: 'plain', bone: 'body', attachment: 'plain' },
    ],
    skins: {
      default: {
        m: {
          m: {
            type: 'mesh',
            weights: [
              [{ bone: 'a1', weight: 0.2 }, { bone: 'a0', weight: 0.7 }, { bone: 'body', weight: 0.1 }],
              [{ bone: 'tail', weight: 1 }],
              [{ bone: 'body', weight: 1 }],
            ],
          },
        },
        plain: { plain: { type: 'mesh' } },
      },
    },
  };
  const hm = { animations: { idle: { duration: 4, tracks: [sineTrack('a0_ctl', 'rotate', 1, 4, 0, 0, 4), sineTrack('a1_ctl', 'rotate', 2, 4, 0.1, 0, 4)] } } };
  const unkeyed = { animations: { idle: { duration: 4, tracks: [] } } };
  const ebt = [
    edgeBonesText(hb, hm, 'm', 'm', [0, 1]),
    edgeBonesText(hb, hm, 'm', 'm', [1, 2]),
    edgeBonesText(hb, unkeyed, 'm', 'm', [0, 1]),
    edgeBonesText(hb, hm, 'plain', 'plain', [0, 1]),
    edgeBonesText(hb, hm, 'm', 'other', [0, 1]),
    edgeBonesText(hb, hm, 'm', 'm', [2, 3]),
  ];
  const ebtWant = [
    'vertex 0 is weighted to "a0" 0.7, "a1" 0.2 (the largest 2 of 3) and vertex 1 to "tail" 1; on the idle\'s chains, the chain from "a0_ctl" carries "a0", "a1", "tail"',
    'vertex 1 is weighted to "tail" 1 and vertex 2 to "body" 1; on the idle\'s chains, the chain from "a0_ctl" carries "tail", and "body" hangs on none',
    'vertex 0 is weighted to "a0" 0.7, "a1" 0.2 (the largest 2 of 3) and vertex 1 to "tail" 1; none of these bones hangs on a chain of the idle',
    'the mesh carries no weights, so vertex 0 and vertex 1 ride slot "plain"\'s bone "body"',
    'its weights are not read: rig.json\'s default skin holds no attachment "other" on slot "m"',
    'its weights are not read: rig.json\'s mesh "m" weights 3 vertices, and vertex 3 is not among them',
  ];
  say(
    'CK242_THE_EDGE_BONES_TEXT_NAMES_ONE_CHAIN_ONCE_A_BONE_ON_NONE_AND_WHAT_IT_COULD_NOT_READ',
    ebt.every((t, i) => t === ebtWant[i]),
    ebt.map((t, i) => (t === ebtWant[i] ? `ok ${i}` : `${i}: ${JSON.stringify(t)}`)).join('; '),
    "the card's second line: where the edge's vertices hang on one chain's bones, that chain is named once (by its first link, CHAIN_LAG's chain); a bone under a link (tail) hangs on its chain; with no rotate track there is no chain to name, and saying so is not a pass; a vertex's weights are taken largest first, not in rig.json's order",
  );

  // The reader refuses a half-written export, and a rest edge of length 0 fails the line by name rather than dividing by it.
  const bad1 = join(dir, 'bad-count.json');
  const bad2 = join(dir, 'bad-frames.json');
  const flat = join(dir, 'flat-rest.json');
  let malformed = 'CK30 wrote no geometry.json';
  let flatLine: JudgementLine | null = null;
  const flatProblems: Problem[] = [];
  let short: PartsError | null = null;
  let fewer: PartsError | null = null;
  if (existsSync(mild.geo)) {
    const text = readFileSync(mild.geo, 'utf8');
    const g1 = JSON.parse(text) as { rest: Array<{ slot: string; vertices: number[] }>; frames: Array<{ index: number; attachments: Array<{ slot: string; vertices: number[] }> }> };
    const target = g1.frames[5].attachments.find((a) => a.slot === CHECK_PARTS[0].name);
    if (target !== undefined) target.vertices = target.vertices.slice(0, -2);
    writeFileSync(bad1, JSON.stringify(g1));
    short = refusals(() => readGeometry(bad1, g1.frames.length));
    const g2 = JSON.parse(text) as { frames: unknown[] };
    writeFileSync(bad2, JSON.stringify(g2));
    fewer = refusals(() => readGeometry(bad2, g2.frames.length + 1));
    const g3 = JSON.parse(text) as { rest: Array<{ slot: string; kind: string; vertices: number[] }> };
    const r3 = g3.rest.find((r) => r.slot === CHECK_PARTS[0].name && r.kind === 'mesh');
    if (r3 !== undefined) {
      r3.vertices[2] = r3.vertices[0];
      r3.vertices[3] = r3.vertices[1];
    }
    writeFileSync(flat, JSON.stringify(g3));
    flatLine = stretchLine(readGeometry(flat, (g3 as unknown as { frames: unknown[] }).frames.length), flat, flatProblems);
    malformed = `vertex dropped in frame 5: ${codes(short)} — ${short?.problems[0].detail.slice(0, 110) ?? ''}; one frame fewer than written: ${fewer?.problems[0].detail.slice(0, 80) ?? 'accepted'}; vertex 1 on vertex 0 at rest: ${flatLine.status} — ${flatProblems[0]?.detail.slice(0, 90) ?? 'no problem'}`;
  }
  say(
    'CK36_A_HALF_WRITTEN_GEOMETRY_FILE_IS_REFUSED_BY_NAME_AND_A_ZERO_REST_EDGE_FAILS_THE_LINE',
    short !== null &&
      short.problems[0].code === 'CHECK_GEOMETRY_FILE' &&
      short.problems[0].detail === `frame 5 mesh "${CHECK_PARTS[0].name}" attachment "${CHECK_PARTS[0].name}" has 6 vertex number(s); its rest entry has 8` &&
      fewer !== null &&
      fewer.problems[0].detail === `holds ${IDLE_FPS + 1} frame(s); the frame set beside it wrote ${IDLE_FPS + 2}` &&
      flatLine !== null &&
      flatLine.status === 'FAIL' &&
      flatProblems.some((p) => p.code === 'CHECK_TEXTURE_STRETCH' && p.detail.startsWith('1 rest edge(s) of length 0, the first triangle 0 edge 0-1')),
    malformed,
    'a figure read off a truncated export would be a wrong number printed as a measurement, and a rest edge of length 0 has no ratio — each is named, neither is divided through',
  );

  // Issue #1598: when a vertex of a failing TEXTURE_STRETCH edge lies inside a declared contour band or at its cutoff,
  // the detail names the governing contour band (its region, its target bone, its declared width `band` and each
  // vertex's band position and share), and every failure off every band keeps its existing text byte for byte.
  const bandStretchParts = (): PartsFile => {
    const p = rigParts();
    p.rig_size = [64, 64];
    p.scale_rig_per_source = 1;
    p.parts = [{ ...p.parts[0], name: 'scarf', from: 'full:neckwear', x: 20, y: 16, w: 28, h: 16, opaque_px: 28 * 16 }];
    return p;
  };
  const bandStretchImages = (): Map<string, Raster> => new Map([['scarf', block(28, 16)]]);
  const bandRegions = [
    { name: 'collar', shape: 'polygon' as const, points: [[0, 12], [8, 12], [8, 36], [0, 36]] as [number, number][], bone: 'neck_band', spacing: 8, band: 16 },
    { name: 'pin', shape: 'circle' as const, cx: 32, cy: 16, r: 1, bone: 'torso', spacing: 8, band: 0 },
  ];
  const shareBandRegions = [
    { name: 'collar', shape: 'polygon' as const, points: [[0, 12], [12, 12], [12, 36], [0, 36]] as [number, number][], bone: 'neck_band', spacing: 8, band: 16 },
    bandRegions[1],
  ];
  const bustBandSpec = {
    apex_r: [4, 16] as [number, number],
    apex_l: [4, 58] as [number, number],
    cleavage: [4, 37] as [number, number],
    alpha: 0.2,
    clearance: 1,
    spacing: 8,
    bone_r: 'neck_band',
    bone_l: 'hem',
  };
  const bandStretchConfig = (mode: 'cutoff' | 'off-band' | 'share' | 'bust'): Record<string, unknown> => ({
    key: `band_stretch_${mode}`,
    assemble: { rig_scale: 1, plan: [['scarf', 'full', 'neckwear']] },
    bones: [
      { name: 'chest', parent: 'root', at: [32, 48] },
      { name: 'torso', parent: 'chest', at: [32, 24] },
      { name: 'head', parent: 'chest', at: [32, 12] },
      { name: 'neck_band', parent: 'head', at: [20, 24] },
      { name: 'hem', parent: 'chest', at: [48, 24] },
    ],
    regions: {},
    meshes: {
      scarf: {
        r: mode === 'off-band' ? 1 : 4,
        segments: mode !== 'off-band'
          ? [['torso', [20, 24], [48, 24]]]
          : [
              ['torso', [20, 16], [44, 16]],
              ['torso', [20, 24], [44, 24]],
              ['torso', [20, 32], [44, 32]],
              ['torso', [44, 16], [44, 32]],
              ['hem', [48, 16], [48, 32]],
            ],
        contour: {
          tolerance: 0,
          margin: 0,
          spacing: 8,
          maxEdge: 4,
          ...(mode === 'bust'
            ? { regions: [bandRegions[1]], bust: bustBandSpec }
            : { regions: mode === 'share' ? shareBandRegions : bandRegions }),
        },
      },
    },
    motion: {
      duration: 1,
      tracks: mode === 'off-band'
        ? [{ bone: 'hem', prop: 'translatex', amp: -2.4, period: 1, phase: 0 }]
        : [{ bone: 'neck_band', prop: 'translatex', amp: mode === 'share' ? -7 : -11, period: 1, phase: 0 }],
    },
  });
  const bin1598 = suiteRigc();
  const runner1598 = rigcRunnerAt(bin1598, spawnRigc);
  const cutoffHome = join(dir, 'band-cutoff-1598');
  const cutoffFx = writeRigFixture(cutoffHome, bandStretchConfig('cutoff'), bandStretchImages(), bandStretchParts());
  const cutoffRigCli = squeezeCli(['rig', '--config', cutoffFx.config, '--parts', cutoffFx.parts, '--out', join(cutoffHome, 'rig')]);
  const cutoffCliCheck = squeezeCli(['check', '--rig', join(cutoffHome, 'rig'), '--parts', cutoffFx.parts, '--no-extremes', '--out', join(cutoffHome, 'check-cli')]);
  const cutoffCfgBytes = readFileSync(cutoffFx.config);
  const cutoffStageReport = checkStage(
    { rig: join(cutoffHome, 'rig'), parts: cutoffFx.parts, out: join(cutoffHome, 'check-stage'), config: inputFileRecord(cutoffCfgBytes, cutoffFx.config), noExtremes: true },
    runner1598,
    bin1598,
    () => {},
  );
  const cutoffProblem = cutoffStageReport.problems.find((p) => p.code === 'CHECK_TEXTURE_STRETCH');
  const cutoffCliFail = failLine(cutoffCliCheck.out, 'CHECK_TEXTURE_STRETCH');
  const cutoffStageFail = cutoffProblem === undefined ? null : `  FAIL  CHECK_TEXTURE_STRETCH: ${cutoffProblem.object} — ${cutoffProblem.detail} (see rig-parts guide CHECK_TEXTURE_STRETCH)`;
  const cutoffWorst = (cutoffStageReport.figures.TEXTURE_STRETCH as StretchFig | undefined)?.worst;
  const cutoffRigJson = readJsonAt(join(cutoffHome, 'rig', 'rig.json')) as RigSpec;
  const cutoffMotionJson = readJsonAt(join(cutoffHome, 'rig', 'motion.json')) as Record<string, unknown>;
  const cutoffExpectedStep = cutoffWorst === undefined ? '' : weightStepText({ ...cutoffRigJson }, 'scarf', 'scarf', cutoffWorst.edge, { stage: cutoffRigJson.skeleton, config: inputFileRecord(cutoffCfgBytes, cutoffFx.config) });
  const cutoffBeforeDetail = cutoffWorst === undefined ? '' : `the edge is ${cutoffWorst.ratio} times its rest length (max(ratio, 1/ratio) ${(cutoffStageReport.figures.TEXTURE_STRETCH as StretchFig).severity}); <= ${TEXTURE_STRETCH_CEILING} is required; ${edgeBonesText({ ...cutoffRigJson }, cutoffMotionJson, 'scarf', 'scarf', cutoffWorst.edge)}${cutoffExpectedStep === '' ? '' : `; ${cutoffExpectedStep}`} — the texture on it is ${cutoffWorst.ratio >= 1 ? 'stretched' : 'squeezed'}: the bones this mesh is weighted to move apart (amplitudes too large down a chain), or a vertex blends bones that move against each other`;
  const cutoffStaleText = cutoffWorst === undefined ? 'skipped' : contourBandText({ ...cutoffRigJson }, 'scarf', 'scarf', cutoffWorst.edge, { stage: cutoffRigJson.skeleton, config: { path: cutoffFx.config, sha256: '0'.repeat(64) } });
  const siteInside = regionBandSite([20, 16], bandRegions[0]);
  const siteCutoff = regionBandSite([24, 16], bandRegions[0]);
  const siteOutside = regionBandSite([28, 16], bandRegions[0]);
  const siteZeroBand = regionBandSite([34, 16], bandRegions[1]);
  squeezeSay(
    'CK1598_BAND_CUTOFF_STRETCH_NAMES_GOVERNING_CONTOUR_BAND_TARGET_AND_WIDTH',
    cutoffRigCli.status === 0 &&
      cutoffCliCheck.status === 1 &&
      onlyFailedCheckBar(cutoffStageReport.figures as unknown as Record<string, unknown>, 'TEXTURE_STRETCH') &&
      cutoffProblem !== undefined &&
      cutoffWorst !== undefined &&
      cutoffWorst.ratio === 0.484 &&
      (cutoffStageReport.figures.TEXTURE_STRETCH as StretchFig).severity === 2.065 &&
      cutoffCliFail === cutoffStageFail &&
      Buffer.byteLength(cutoffStageFail ?? '', 'utf8') < PRINTED_LINE_LIMIT &&
      cutoffProblem.detail.includes('contour band region "collar" (target bone "neck_band", width 16 px at meshes.scarf.contour.regions[0].band): ') &&
      cutoffProblem.detail.includes('is inside the band (share 0.1875)') &&
      cutoffProblem.detail.includes('is at its cutoff (share 0), so the band\'s falloff governs this edge') &&
      !cutoffProblem.detail.includes('"pin"') &&
      cutoffProblem.detail !== cutoffBeforeDetail &&
      cutoffStaleText === '' &&
      siteInside === 'band' &&
      siteCutoff === 'cutoff' &&
      siteOutside === 'outside' &&
      siteZeroBand === 'outside',
    `rig exit ${cutoffRigCli.status}, cli check exit ${cutoffCliCheck.status}; worst ${JSON.stringify(cutoffWorst ?? null)}; detail: ${cutoffProblem?.detail ?? 'none'}; cli===stage: ${cutoffCliFail === cutoffStageFail}; stale: ${JSON.stringify(cutoffStaleText)}`,
    'issue #1598 planted control: on a contour mesh whose failing edge spans x=20 (4 px inside collar band width 16 px, eased share 0.1875) to x=24 (exact band cutoff, share 0), both standalone check (via run.json) and build-bound checkStage name region "collar", target bone "neck_band", width 16 px at meshes.scarf.contour.regions[0].band, both vertex shares and the governing falloff while ignoring zero-width region "pin" and stale config hashes',
  );

  const offBandHome = join(dir, 'band-off-1598');
  const offBandFx = writeRigFixture(offBandHome, bandStretchConfig('off-band'), bandStretchImages(), bandStretchParts());
  const offBandRigCli = squeezeCli(['rig', '--config', offBandFx.config, '--parts', offBandFx.parts, '--out', join(offBandHome, 'rig')]);
  const offBandCfgBytes = readFileSync(offBandFx.config);
  const offBandReport = checkStage(
    { rig: join(offBandHome, 'rig'), parts: offBandFx.parts, out: join(offBandHome, 'check'), config: inputFileRecord(offBandCfgBytes, offBandFx.config), noExtremes: true },
    runner1598,
    bin1598,
    () => {},
  );
  const offBandProblem = offBandReport.problems.find((p) => p.code === 'CHECK_TEXTURE_STRETCH');
  const offBandWorst = (offBandReport.figures.TEXTURE_STRETCH as StretchFig | undefined)?.worst;
  const offBandRigJson = readJsonAt(join(offBandHome, 'rig', 'rig.json')) as RigSpec;
  const offBandMotionJson = readJsonAt(join(offBandHome, 'rig', 'motion.json')) as Record<string, unknown>;
  const offBandStep = offBandWorst === undefined ? '' : weightStepText({ ...offBandRigJson }, 'scarf', 'scarf', offBandWorst.edge, { stage: offBandRigJson.skeleton, config: inputFileRecord(offBandCfgBytes, offBandFx.config) });
  const offBandUnchangedWant = offBandWorst === undefined ? '' : `the edge is ${offBandWorst.ratio} times its rest length (max(ratio, 1/ratio) ${(offBandReport.figures.TEXTURE_STRETCH as StretchFig).severity}); <= ${TEXTURE_STRETCH_CEILING} is required; ${edgeBonesText({ ...offBandRigJson }, offBandMotionJson, 'scarf', 'scarf', offBandWorst.edge)}${offBandStep === '' ? '' : `; ${offBandStep}`} — the texture on it is ${offBandWorst.ratio >= 1 ? 'stretched' : 'squeezed'}: the bones this mesh is weighted to move apart (amplitudes too large down a chain), or a vertex blends bones that move against each other`;
  squeezeSay(
    'CK1598_OFF_BAND_STRETCH_KEEPS_EXISTING_REFUSAL_TEXT_BYTE_FOR_BYTE',
    offBandRigCli.status === 0 &&
      onlyFailedCheckBar(offBandReport.figures as unknown as Record<string, unknown>, 'TEXTURE_STRETCH') &&
      offBandProblem !== undefined &&
      offBandWorst !== undefined &&
      !offBandProblem.detail.includes('contour band') &&
      offBandProblem.detail === offBandUnchangedWant,
    `rig exit ${offBandRigCli.status}; worst ${JSON.stringify(offBandWorst ?? null)}; detail matches pre-#1598 byte-for-byte: ${offBandProblem?.detail === offBandUnchangedWant}; detail: ${offBandProblem?.detail ?? 'none'}`,
    'issue #1598 negative control: on the same contour mesh with collar band width 16 px still declared, a failing edge outside every band (driven by hem at x=48, past the x=24 cutoff) emits no contour-band clause and keeps its pre-#1598 detail byte for byte',
  );

  // Issue #1602: planted controls for every silent branch of the standalone `run.json` verification route and the
  // target-bone share check, each paired with its matched positive control (the planted copy with only that one fault
  // removed), plus a positive control for a derived `contour.bust` band and its linear falloff share.
  const sha256File1602 = (p: string): string => createHash('sha256').update(readFileSync(p)).digest('hex');
  const offBandFormWant1602 = (rigDoc: RigSpec, motionDoc: Record<string, unknown>, fig: StretchFig | undefined): string => {
    if (fig?.worst === undefined) return '';
    const step = weightStepText({ ...rigDoc }, 'scarf', 'scarf', fig.worst.edge, { stage: rigDoc.skeleton });
    return `the edge is ${fig.worst.ratio} times its rest length (max(ratio, 1/ratio) ${fig.severity}); <= ${TEXTURE_STRETCH_CEILING} is required; ${edgeBonesText({ ...rigDoc }, motionDoc, 'scarf', 'scarf', fig.worst.edge)}${step === '' ? '' : `; ${step}`} — the texture on it is ${fig.worst.ratio >= 1 ? 'stretched' : 'squeezed'}: the bones this mesh is weighted to move apart (amplitudes too large down a chain), or a vertex blends bones that move against each other`;
  };
  const runStandaloneStretch1602 = (rigDir: string, partsPath: string, outDir: string) => {
    const report = checkStage({ rig: rigDir, parts: partsPath, out: outDir, noExtremes: true }, runner1598, bin1598, () => {});
    const problem = report.problems.find((p) => p.code === 'CHECK_TEXTURE_STRETCH');
    const fig = report.figures.TEXTURE_STRETCH as StretchFig | undefined;
    const onlyStretch = onlyFailedCheckBar(report.figures as unknown as Record<string, unknown>, 'TEXTURE_STRETCH');
    const fail = problem === undefined ? null : `  FAIL  CHECK_TEXTURE_STRETCH: ${problem.object} — ${problem.detail} (see rig-parts guide CHECK_TEXTURE_STRETCH)`;
    return { report, problem, fig, onlyStretch, withinLimit: Buffer.byteLength(fail ?? '', 'utf8') < PRINTED_LINE_LIMIT };
  };
  const cutoffOrigStampText = readFileSync(join(cutoffHome, 'rig', 'run.json'), 'utf8');
  const cutoffBandClausePrefix = 'contour band region "collar" (target bone "neck_band", width 16 px at meshes.scarf.contour.regions[0].band): ';
  const stampSilentPairs1602: ReadonlyArray<{
    slug: string;
    silentName: string;
    positiveName: string;
    plant: (rigDir: string) => void;
    removeFault: (rigDir: string) => void;
    why: string;
  }> = [
    {
      slug: 'bad-rig-sha',
      silentName: 'CK1602_STAMP_RIG_SHA256_MISMATCH_SILENCES_BAND_CLAUSE_KEEPING_LINE_BYTE_FOR_BYTE',
      positiveName: 'CK1602_STAMP_RIG_SHA256_RESTORED_NAMES_GOVERNING_CONTOUR_BAND',
      plant: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { outputs: Array<{ path: string; sha256: string }> };
        const entry = stamp.outputs.find((e) => e.path === 'rig.json');
        if (entry !== undefined) entry.sha256 = '0'.repeat(64);
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      removeFault: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { outputs: Array<{ path: string; sha256: string }> };
        const entry = stamp.outputs.find((e) => e.path === 'rig.json');
        if (entry !== undefined) entry.sha256 = sha256File1602(join(rigDir, 'rig.json'));
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      why: 'issue #1602 silent branch 1: when run.json records a mismatched rig.json sha256, standalone check omits the contour-band clause and keeps the off-band line byte for byte; restoring only that sha256 names the band again',
    },
    {
      slug: 'bad-cfg-sha',
      silentName: 'CK1602_STAMP_CONFIG_SHA256_MISMATCH_SILENCES_BAND_CLAUSE_KEEPING_LINE_BYTE_FOR_BYTE',
      positiveName: 'CK1602_STAMP_CONFIG_SHA256_RESTORED_NAMES_GOVERNING_CONTOUR_BAND',
      plant: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { config: { path: string; sha256: string } };
        stamp.config.sha256 = '0'.repeat(64);
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      removeFault: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { config: { path: string; sha256: string } };
        stamp.config.sha256 = sha256File1602(cutoffFx.config);
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      why: 'issue #1602 silent branch 2: when run.json records a mismatched config sha256, standalone check omits the contour-band clause and keeps the off-band line byte for byte; restoring only that sha256 names the band again',
    },
    {
      slug: 'missing-run-json',
      silentName: 'CK1602_MISSING_RUN_STAMP_SILENCES_BAND_CLAUSE_KEEPING_LINE_BYTE_FOR_BYTE',
      positiveName: 'CK1602_RESTORED_RUN_STAMP_NAMES_GOVERNING_CONTOUR_BAND',
      plant: (rigDir) => {
        rmSync(join(rigDir, 'run.json'));
      },
      removeFault: (rigDir) => {
        writeFileSync(join(rigDir, 'run.json'), cutoffOrigStampText);
      },
      why: 'issue #1602 silent branch 3: when run.json is absent from the rig directory, standalone check omits the contour-band clause and keeps the off-band line byte for byte; restoring run.json names the band again',
    },
    {
      slug: 'assemble-command',
      silentName: 'CK1602_ASSEMBLE_RUN_STAMP_SILENCES_BAND_CLAUSE_KEEPING_LINE_BYTE_FOR_BYTE',
      positiveName: 'CK1602_RIG_COMMAND_RUN_STAMP_NAMES_GOVERNING_CONTOUR_BAND',
      plant: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { command: string };
        stamp.command = 'assemble';
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      removeFault: (rigDir) => {
        const stamp = JSON.parse(readFileSync(join(rigDir, 'run.json'), 'utf8')) as { command: string };
        stamp.command = 'rig';
        writeFileSync(join(rigDir, 'run.json'), `${JSON.stringify(stamp, null, 2)}\n`);
      },
      why: 'issue #1602 silent branch 4: when run.json carries command "assemble" instead of "rig", standalone check omits the contour-band clause and keeps the off-band line byte for byte; restoring command "rig" names the band again',
    },
  ];
  for (const c of stampSilentPairs1602) {
    const plantedRigDir = join(cutoffHome, `rig-${c.slug}`);
    cpSync(join(cutoffHome, 'rig'), plantedRigDir, { recursive: true });
    c.plant(plantedRigDir);
    const positiveRigDir = join(cutoffHome, `rig-${c.slug}-pos`);
    cpSync(plantedRigDir, positiveRigDir, { recursive: true });
    c.removeFault(positiveRigDir);
    const plantedRun = runStandaloneStretch1602(plantedRigDir, cutoffFx.parts, join(cutoffHome, `check-${c.slug}`));
    const positiveRun = runStandaloneStretch1602(positiveRigDir, cutoffFx.parts, join(cutoffHome, `check-${c.slug}-pos`));
    const plantedWant = offBandFormWant1602(cutoffRigJson, cutoffMotionJson, plantedRun.fig);
    squeezeSay(
      c.silentName,
      plantedRun.onlyStretch &&
        plantedRun.withinLimit &&
        plantedRun.problem !== undefined &&
        !plantedRun.problem.detail.includes('contour band') &&
        plantedRun.problem.detail === cutoffBeforeDetail &&
        plantedRun.problem.detail === plantedWant,
      `slug ${c.slug}; silent matches off-band form byte-for-byte: ${plantedRun.problem?.detail === cutoffBeforeDetail}; detail: ${plantedRun.problem?.detail ?? 'none'}`,
      c.why,
    );
    squeezeSay(
      c.positiveName,
      positiveRun.onlyStretch &&
        positiveRun.withinLimit &&
        positiveRun.problem !== undefined &&
        cutoffProblem !== undefined &&
        positiveRun.problem.detail.includes(cutoffBandClausePrefix) &&
        positiveRun.problem.detail === cutoffProblem.detail,
      `slug ${c.slug}-pos; restored matches band-clause detail byte-for-byte: ${positiveRun.problem?.detail === cutoffProblem?.detail}; detail: ${positiveRun.problem?.detail ?? 'none'}`,
      `${c.why} (matched positive control)`,
    );
  }

  const shareHome = join(dir, 'band-share-1602');
  const shareFx = writeRigFixture(shareHome, bandStretchConfig('share'), bandStretchImages(), bandStretchParts());
  const shareRigCli = squeezeCli(['rig', '--config', shareFx.config, '--parts', shareFx.parts, '--out', join(shareHome, 'rig')]);
  const shareBaseRigText = readFileSync(join(shareHome, 'rig', 'rig.json'), 'utf8');
  const shareBaseRigDoc = JSON.parse(shareBaseRigText) as RigSpec;
  const shareMotionDoc = readJsonAt(join(shareHome, 'rig', 'motion.json')) as Record<string, unknown>;
  const sharePreCheck = runStandaloneStretch1602(join(shareHome, 'rig'), shareFx.parts, join(shareHome, 'check-pre'));
  const shareEdge = sharePreCheck.fig?.worst?.edge ?? [];
  const sharePlantedRigDir = join(shareHome, 'rig-zero-share');
  cpSync(join(shareHome, 'rig'), sharePlantedRigDir, { recursive: true });
  const sharePlantedDoc = JSON.parse(shareBaseRigText) as {
    skins: { default: { scarf: { scarf: { weights: Array<Array<{ bone: string; x: number; y: number; weight: number }>> } } } };
  };
  const shareWeights = sharePlantedDoc.skins.default.scarf.scarf.weights;
  const zeroedVertex = shareEdge.find((v) => shareWeights[v]?.some((b) => b.bone === 'neck_band' && b.weight === 0.1875));
  if (zeroedVertex !== undefined) {
    shareWeights[zeroedVertex] = shareWeights[zeroedVertex]
      .filter((b) => b.bone !== 'neck_band')
      .map((b) => (b.bone === 'torso' ? { ...b, weight: 1 } : b));
  }
  writeFileSync(join(sharePlantedRigDir, 'rig.json'), `${JSON.stringify(sharePlantedDoc, null, 2)}\n`);
  const sharePlantedStamp = JSON.parse(readFileSync(join(sharePlantedRigDir, 'run.json'), 'utf8')) as { outputs: Array<{ path: string; sha256: string }> };
  const shareRigStampEntry = sharePlantedStamp.outputs.find((e) => e.path === 'rig.json');
  if (shareRigStampEntry !== undefined) shareRigStampEntry.sha256 = sha256File1602(join(sharePlantedRigDir, 'rig.json'));
  writeFileSync(join(sharePlantedRigDir, 'run.json'), `${JSON.stringify(sharePlantedStamp, null, 2)}\n`);

  const sharePositiveRigDir = join(shareHome, 'rig-restored-share');
  cpSync(sharePlantedRigDir, sharePositiveRigDir, { recursive: true });
  writeFileSync(join(sharePositiveRigDir, 'rig.json'), shareBaseRigText);
  const shareRestoredStamp = JSON.parse(readFileSync(join(sharePositiveRigDir, 'run.json'), 'utf8')) as { outputs: Array<{ path: string; sha256: string }> };
  const shareRestoredEntry = shareRestoredStamp.outputs.find((e) => e.path === 'rig.json');
  if (shareRestoredEntry !== undefined) shareRestoredEntry.sha256 = sha256File1602(join(sharePositiveRigDir, 'rig.json'));
  writeFileSync(join(sharePositiveRigDir, 'run.json'), `${JSON.stringify(shareRestoredStamp, null, 2)}\n`);

  const sharePlantedRun = runStandaloneStretch1602(sharePlantedRigDir, shareFx.parts, join(shareHome, 'check-zero-share'));
  const sharePositiveRun = runStandaloneStretch1602(sharePositiveRigDir, shareFx.parts, join(shareHome, 'check-restored-share'));
  const sharePlantedRigDoc = readJsonAt(join(sharePlantedRigDir, 'rig.json')) as RigSpec;
  const sharePlantedWant = offBandFormWant1602(sharePlantedRigDoc, shareMotionDoc, sharePlantedRun.fig);
  squeezeSay(
    'CK1602_ZERO_TARGET_SHARE_IN_BAND_SILENCES_BAND_CLAUSE_KEEPING_LINE_BYTE_FOR_BYTE',
    shareRigCli.status === 0 &&
      zeroedVertex !== undefined &&
      sharePlantedRun.onlyStretch &&
      sharePlantedRun.withinLimit &&
      sharePlantedRun.problem !== undefined &&
      !sharePlantedRun.problem.detail.includes('contour band') &&
      sharePlantedRun.problem.detail === sharePlantedWant,
    `rig exit ${shareRigCli.status}; zeroed vertex ${zeroedVertex ?? 'none'} on edge ${JSON.stringify(sharePlantedRun.fig?.worst?.edge ?? null)}; matches off-band form byte-for-byte: ${sharePlantedRun.problem?.detail === sharePlantedWant}; detail: ${sharePlantedRun.problem?.detail ?? 'none'}`,
    'issue #1602 silent branch 5: when an edge vertex sits inside the collar band (x=24, d=12 < 16, effective share 0.1875 >= 1e-4) with a verified run.json stamp yet carries 0 share on target bone "neck_band", check omits the contour-band clause and keeps the off-band line byte for byte',
  );
  squeezeSay(
    'CK1602_MATCHED_TARGET_SHARE_IN_BAND_NAMES_GOVERNING_CONTOUR_BAND',
    shareRigCli.status === 0 &&
      sharePositiveRun.onlyStretch &&
      sharePositiveRun.withinLimit &&
      sharePositiveRun.problem !== undefined &&
      sharePreCheck.problem !== undefined &&
      sharePositiveRun.problem.detail.includes(cutoffBandClausePrefix) &&
      sharePositiveRun.problem.detail.includes('is inside the band (share 0.5)') &&
      sharePositiveRun.problem.detail.includes('is inside the band (share 0.1875), so the band\'s falloff governs this edge') &&
      sharePositiveRun.problem.detail === sharePreCheck.problem.detail &&
      sharePositiveRun.problem.detail !== offBandFormWant1602(shareBaseRigDoc, shareMotionDoc, sharePositiveRun.fig),
    `restored vertex ${zeroedVertex ?? 'none'}; detail: ${sharePositiveRun.problem?.detail ?? 'none'}`,
    'issue #1602 silent branch 5 matched positive control: restoring only that vertex\'s target-bone share (0.1875 on "neck_band") names region "collar" and both vertices\' shares on the same failing edge',
  );

  const bustHome = join(dir, 'band-bust-1602');
  const bustFx = writeRigFixture(bustHome, bandStretchConfig('bust'), bandStretchImages(), bandStretchParts());
  const bustRigCli = squeezeCli(['rig', '--config', bustFx.config, '--parts', bustFx.parts, '--out', join(bustHome, 'rig')]);
  const bustCliCheck = squeezeCli(['check', '--rig', join(bustHome, 'rig'), '--parts', bustFx.parts, '--no-extremes', '--out', join(bustHome, 'check-cli')]);
  const bustCfgBytes = readFileSync(bustFx.config);
  const bustStageReport = checkStage(
    { rig: join(bustHome, 'rig'), parts: bustFx.parts, out: join(bustHome, 'check-stage'), config: inputFileRecord(bustCfgBytes, bustFx.config), noExtremes: true },
    runner1598,
    bin1598,
    () => {},
  );
  const bustProblem = bustStageReport.problems.find((p) => p.code === 'CHECK_TEXTURE_STRETCH');
  const bustCliFail = failLine(bustCliCheck.out, 'CHECK_TEXTURE_STRETCH');
  const bustStageFail = bustProblem === undefined ? null : `  FAIL  CHECK_TEXTURE_STRETCH: ${bustProblem.object} — ${bustProblem.detail} (see rig-parts guide CHECK_TEXTURE_STRETCH)`;
  const bustDerived = deriveBustRegions(bustBandSpec);
  squeezeSay(
    'CK1602_DERIVED_BUST_BAND_STRETCH_NAMES_CONTOUR_BUST_AND_LINEAR_FALLOFF_SHARE',
    bustRigCli.status === 0 &&
      bustCliCheck.status === 1 &&
      onlyFailedCheckBar(bustStageReport.figures as unknown as Record<string, unknown>, 'TEXTURE_STRETCH') &&
      bustProblem !== undefined &&
      bustCliFail === bustStageFail &&
      Buffer.byteLength(bustStageFail ?? '', 'utf8') < PRINTED_LINE_LIMIT &&
      bustDerived[0].name === 'bust_r' &&
      bustDerived[0].shape === 'circle' &&
      bustDerived[0].r === 4 &&
      bustDerived[0].band === 16 &&
      bustProblem.detail.includes('contour band region "bust_r" (target bone "neck_band", width 16 px at meshes.scarf.contour.bust): ') &&
      bustProblem.detail.includes('is inside the band (share 0.25)') &&
      bustProblem.detail.includes('is at its cutoff (share 0)') &&
      bustProblem.detail.includes(', so the band\'s falloff governs this edge — ') &&
      !bustProblem.detail.includes('"bust_l"') &&
      !bustProblem.detail.includes('"pin"'),
    `rig exit ${bustRigCli.status}, cli check exit ${bustCliCheck.status}; cli===stage: ${bustCliFail === bustStageFail}; detail: ${bustProblem?.detail ?? 'none'}`,
    'issue #1602 derived bust-band positive control: a failing edge spanning x=20 (d=12 px in bust_r width 16 px, un-eased linear ramp share 0.25 vs 0.1875 cubic) to x=24 (cutoff, share 0) names region "bust_r", target bone "neck_band", width 16 px at meshes.scarf.contour.bust, the linear share 0.25 and the governing falloff on both standalone check and build-bound checkStage',
  );
}

function runCheckGateChainCases(say: ReturnType<typeof counter>['say']): void {
  const tenFailed = '  ..    49 assertions: 23 measured (13 passed, 10 failed), 26 skipped';
  const pack = parsePackLines(['  ..    pack: skeleton.png 1024x2048, 21 region(s), 49.2% covered, padding 2']);
  say(
    'CK08_A_GATE_IS_READ_BY_ITS_COUNT_NOT_BY_A_SUBSTRING_AND_NO_SUMMARY_IS_NOT_GREEN',
    tenFailed.includes('0 failed') && !gateGreen(0, [tenFailed]) && !gateGreen(0, []) && gateGreen(0, ['  ..    49 assertions: 14 measured (14 passed, 0 failed)']) && !gateGreen(1, ['  ..    49 assertions: 14 measured (14 passed, 0 failed)']) &&
      pack.length === 1 && pack[0].width === 1024 && pack[0].height === 2048 && pack[0].regions === 21 && pack[0].coveredPct === 49.2 && pack[0].padding === 2,
    `"10 failed" contains "0 failed" (${tenFailed.includes('0 failed')}) and reads ${gateGreen(0, [tenFailed]) ? 'GREEN' : 'red'}; no summary line reads ${gateGreen(0, []) ? 'GREEN' : 'red'}; a pack line parses to ${JSON.stringify(pack[0] ?? null)}`,
    "the reference judged a gate by the substring \"0 failed\", which \"10 failed\" contains, and by Python's all() over the summary lines, which is True of none; both would print green over a red build",
  );

  // The pack line, read whole: rigc 1.5.1-2.0.3's two forms (no shape clause, so rect) are read, anything else is
  // refused, and a line that disagrees with the --page-edges passed is refused. Every expectation is the line's own text.
  const freeLine = '  ..    pack: skeleton.png 300x500, 4 region(s), 80.0% covered, padding 2, page edges free';
  const potLine = '  ..    pack: skeleton.png 512x1024, 4 region(s), 22.9% covered, padding 2';
  const readFree = parsePackLines([freeLine]);
  const readPot = parsePackLines([potLine]);
  const diagonal = refusals(() => parsePackLines(['  ..    pack: skeleton.png 300x500, 4 region(s), 80.0% covered, padding 2, page edges diagonal']));
  const noPadding = refusals(() => parsePackLines(['  ..    pack: skeleton.png 300x500, 4 region(s), 80.0% covered']));
  const rectUnder = (pageEdges: PageEdges): PackMode => ({ pageEdges, packShape: 'rect' });
  const freeUnderFree = packEdgeProblems(readFree, rectUnder('free'));
  const potUnderPot = packEdgeProblems(readPot, rectUnder('pot'));
  const potUnderFree = packEdgeProblems(readPot, rectUnder('free'));
  const freeUnderPot = packEdgeProblems(readFree, rectUnder('pot'));
  const odd = packEdgeProblems(parsePackLines(['  ..    pack: skeleton.png 300x500, 4 region(s), 80.0% covered, padding 2']), rectUnder('pot'));
  const one = (ps: Problem[]): string => ps.map((q) => `${q.code}: ${q.object} — ${q.detail}`).join(' / ') || 'none';
  say(
    'CK49_A_PACK_LINE_IS_READ_WHOLE_AND_ONE_THAT_DISAGREES_WITH_THE_PAGE_EDGES_PASSED_IS_REFUSED',
    readFree.length === 1 &&
      readFree[0].pageEdges === 'free' &&
      readFree[0].width === 300 &&
      readFree[0].height === 500 &&
      readFree[0].line === freeLine.trim().replace(/^\.\.\s+/, '') &&
      readPot.length === 1 &&
      readPot[0].pageEdges === 'pot' &&
      freeUnderFree.length === 0 &&
      potUnderPot.length === 0 &&
      codes(diagonal) === 'CHECK_PACK_LINE_READS rigc\'s pack line "pack: skeleton.png 300x500, 4 region(s), 80.0% covered, padding 2, page edges diagonal"' &&
      codes(noPadding).startsWith('CHECK_PACK_LINE_READS ') &&
      potUnderFree.length === 1 &&
      potUnderFree[0].code === 'CHECK_PACK_PAGE_EDGES' &&
      potUnderFree[0].detail.startsWith("rigc's pack line says page edges pot") &&
      freeUnderPot.length === 1 &&
      freeUnderPot[0].code === 'CHECK_PACK_PAGE_EDGES' &&
      freeUnderPot[0].detail.startsWith("rigc's pack line says page edges free") &&
      odd.length === 1 &&
      odd[0].code === 'CHECK_PACK_PAGE_EDGES' &&
      odd[0].detail.startsWith('is 300x500;'),
    `both forms read (free ${readFree[0]?.pageEdges}, pot ${readPot[0]?.pageEdges}); "page edges diagonal" -> ${diagonal?.problems[0] === undefined ? 'read' : `${diagonal.problems[0].code}: ${diagonal.problems[0].object}`}; no padding -> ${noPadding?.problems[0]?.code ?? 'read'}; a pot line under --page-edges free -> ${one(potUnderFree)}; a free line under pot -> ${one(freeUnderPot)}; 300x500 with no suffix under pot -> ${one(odd)}`,
    'a pack line half-read would drop the one field that changed, and a page whose edges are not the ones asked for is a build nobody ran; both are refused by name, and the two agreeing lines are the positive control',
  );

  // rig-c 2.1's pack line ends in the shape it packed under, after the page-edges clause or after the padding
  // (the four lines below are the forms rigc 2.1.3 and 2.10.1 printed on the public demo, both edges by both shapes). The
  // 1.5-2.0 form above, with no shape clause, reads as rect; an unknown shape, or the clauses out of order, is refused
  // by name; and a shape that disagrees with the --pack-shape passed is refused as edges are. Every expectation is the
  // line's own text.
  const newForms = [
    { line: '  ..    pack: skeleton.png 967x1338, 22 region(s), 91.2% covered, padding 2, page edges free, shape rect', edges: 'free', shape: 'rect' },
    { line: '  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape polygon', edges: 'free', shape: 'polygon' },
    { line: '  ..    pack: skeleton.png 1024x2048, 22 region(s), 56.3% covered, padding 2, shape rect', edges: 'pot', shape: 'rect' },
    { line: '  ..    pack: skeleton.png 1024x2048, 22 region(s), 56.3% covered, padding 2, shape polygon', edges: 'pot', shape: 'polygon' },
  ].map((f) => ({ ...f, read: parsePackLines([f.line]) }));
  const formsRead = newForms.every((f) => f.read.length === 1 && f.read[0].pageEdges === f.edges && f.read[0].packShape === f.shape && f.read[0].line === f.line.trim().replace(/^\.\.\s+/, ''));
  const formsAgree = newForms.every((f) => packEdgeProblems(f.read, { pageEdges: f.read[0].pageEdges, packShape: f.read[0].packShape }).length === 0);
  const oldIsRect = readFree[0]?.packShape === 'rect' && readPot[0]?.packShape === 'rect';
  const hullShape = refusals(() => parsePackLines(['  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape hull']));
  const swapped = refusals(() => parsePackLines(['  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, shape polygon, page edges free']));
  const polygonUnderRect = packEdgeProblems(newForms[1].read, { pageEdges: 'free', packShape: 'rect' });
  const rectUnderPolygon = packEdgeProblems(newForms[0].read, { pageEdges: 'free', packShape: 'polygon' });
  const oldUnderPolygon = packEdgeProblems(readFree, { pageEdges: 'free', packShape: 'polygon' });
  const bothWrong = packEdgeProblems(newForms[3].read, { pageEdges: 'free', packShape: 'rect' });
  say(
    'CK55_THE_PACK_LINES_SHAPE_IS_READ_BY_NAME_IN_EVERY_FORM_AND_ONE_THAT_DISAGREES_WITH_THE_PACK_SHAPE_PASSED_IS_REFUSED',
    formsRead &&
      formsAgree &&
      oldIsRect &&
      codes(hullShape) === 'CHECK_PACK_LINE_READS rigc\'s pack line "pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape hull"' &&
      codes(swapped).startsWith('CHECK_PACK_LINE_READS ') &&
      polygonUnderRect.length === 1 &&
      polygonUnderRect[0].code === 'CHECK_PACK_SHAPE' &&
      polygonUnderRect[0].detail.startsWith('rigc\'s pack line says shape polygon (it ends ", shape polygon"); the build was run with --pack-shape rect') &&
      rectUnderPolygon.length === 1 &&
      rectUnderPolygon[0].code === 'CHECK_PACK_SHAPE' &&
      rectUnderPolygon[0].detail.startsWith('rigc\'s pack line says shape rect (it ends ", shape rect"); the build was run with --pack-shape polygon') &&
      oldUnderPolygon.length === 1 &&
      oldUnderPolygon[0].code === 'CHECK_PACK_SHAPE' &&
      oldUnderPolygon[0].detail.startsWith('rigc\'s pack line says shape rect (no ", shape" clause') &&
      bothWrong.map((q) => q.code).join(',') === 'CHECK_PACK_PAGE_EDGES,CHECK_PACK_SHAPE',
    `2.1 forms read (${newForms.map((f) => `${f.read[0]?.pageEdges}/${f.read[0]?.packShape}`).join(', ')}) and agree with their own flags: ${formsAgree}; the 1.5-2.0 forms read as ${readFree[0]?.packShape} and ${readPot[0]?.packShape}; "shape hull" -> ${hullShape?.problems[0]?.code ?? 'read'}; shape before page edges -> ${swapped?.problems[0]?.code ?? 'read'}; a polygon line under --pack-shape rect -> ${one(polygonUnderRect)}; a rect line under polygon -> ${one(rectUnderPolygon)}; a 2.0 line under polygon -> ${one(oldUnderPolygon)}; a pot polygon line under free rect -> ${bothWrong.map((q) => q.code).join(', ')}`,
    'rig-c 2.1 appended the shape to the pack line, which the 2.0 reader refused whole; the reader takes both forms by name and nothing looser, and a page packed under a shape nobody asked for is a build nobody ran, refused as a page with the wrong edges is',
  );

  // check's own refusal of a red rigc run with no FAIL line: the core entry's refusal of validate (rig-c 2.0.3,
  // the line as it printed it, cut after its first clause), a FAIL line, and a run that printed nothing.
  const coreValidate = 'rigc validate: `validate` runs through spine-core (the gate it re-runs is the round trip through it), and the runtime could not be used';
  const refusedValidate = rigcFailed('validate --profile spine', { status: 1, out: `${coreValidate}\n` }, []);
  const failLineKept = rigcFailed('validate --profile spine', { status: 1, out: '  FAIL  A06_ATLAS_PAGE_SIZE_MATCHES_PNG: x\nrigc: red\n' }, ['  FAIL  A06_ATLAS_PAGE_SIZE_MATCHES_PNG: x']);
  const printedNothing = rigcFailed('validate --profile spine', { status: 1, out: '\n' }, []);
  say(
    'CK50_A_RED_RIGC_RUN_WITH_NO_FAIL_LINE_IS_REFUSED_BY_THE_LINE_THAT_NAMES_WHY',
    refusedValidate.length === 1 &&
      refusedValidate[0].code === 'CHECK_RIGC_GREEN' &&
      refusedValidate[0].detail === `exit 1: ${coreValidate}` &&
      failLineKept.length === 1 &&
      failLineKept[0].detail === 'exit 1: FAIL  A06_ATLAS_PAGE_SIZE_MATCHES_PNG: x' &&
      printedNothing.length === 1 &&
      printedNothing[0].detail === 'exit 1, and it printed nothing' &&
      causeLines('rigc build a\n  ..    b\nrigc: could not launch bun: x\n').join('|') === 'rigc: could not launch bun: x',
    `the core entry's validate refusal -> ${refusedValidate.map((q) => q.detail).join(' / ').slice(0, 120)}…; a FAIL line -> ${failLineKept.map((q) => q.detail).join(' / ')}; nothing printed -> ${printedNothing.map((q) => q.detail).join(' / ')}`,
    'a red run whose reason was not a FAIL line was quoted by its last lines whatever they said, and one that printed nothing produced no problem at all, which refuseIfAny does not refuse; the core entry refuses validate in one line no gate filter reads',
  );

  // The entry, read by name off `rigc --version`: the launcher's two lines as rig-c 2.0.3 writes them,
  // a third form, no line at all, and the live rigc beside this package, which must be the round trip
  // with the generated fixture pin; TY10 holds that fixture to the repository's live pin.
  const fullEntry = readRigcEntry(`2.0.3\nentry: cli.ts — @esotericsoftware/spine-core ${ENTRY_FIXTURE_SPINE_CORE} present\n`);
  const coreEntry = readRigcEntry('2.0.3\nentry: cli_core.ts — @esotericsoftware/spine-core absent — the round trip and the commands that need it are not available here; see --help\n');
  const thirdEntry = refusals(() => readRigcEntry('2.1.0\nentry: cli_wasm.ts — something else\n'));
  const noEntry = refusals(() => readRigcEntry('1.5.1\n'));
  const live = spawnSync(suiteRigc(), ['--version'], { encoding: 'utf8' });
  const liveEntry = readRigcEntry(`${live.stdout ?? ''}${live.stderr ?? ''}`);
  const entryDir = temp('check-entry');
  const pinned = (() => {
    try {
      const fixtureManifest = join(entryDir, 'package.json');
      writeFileSync(fixtureManifest, `${JSON.stringify({ devDependencies: { [SPINE_CORE]: ENTRY_FIXTURE_SPINE_CORE } }, null, 2)}\n`);
      return (JSON.parse(readFileSync(fixtureManifest, 'utf8')) as { devDependencies: Record<string, string> }).devDependencies[SPINE_CORE];
    } finally { rmSync(entryDir, { recursive: true, force: true }); }
  })();
  say(
    'CK51_THE_RIGC_ENTRY_IS_READ_BY_NAME_IN_BOTH_FORMS_AND_ANY_OTHER_IS_REFUSED',
    JSON.stringify(fullEntry) === JSON.stringify({ entry: 'cli.ts', spine_core: ENTRY_FIXTURE_SPINE_CORE }) &&
      pinned === ENTRY_FIXTURE_SPINE_CORE &&
      JSON.stringify(coreEntry) === '{"entry":"cli_core.ts","spine_core":null}' &&
      codes(thirdEntry) === 'CHECK_RIGC_ENTRY_READS rigc\'s entry line "entry: cli_wasm.ts — something else"' &&
      codes(noEntry) === 'CHECK_RIGC_ENTRY `rigc --version`' &&
      (noEntry?.problems[0].detail.includes(`rig-c ${RIGC_ENTRY_VERSION} or later is required`) ?? false) &&
      liveEntry.entry === 'cli.ts' &&
      liveEntry.spine_core === pinned,
    `full ${JSON.stringify(fullEntry)}; core ${JSON.stringify(coreEntry)}; a third form -> ${codes(thirdEntry)}; no entry line -> ${codes(noEntry)}; the live rigc -> ${JSON.stringify(liveEntry)} against the generated fixture's spine-core pin ${pinned}`,
    "rig-c 2.0's launcher chooses which validator gates a build by whether spine-core resolves beside it, and check.json records which one did; a reader that took any entry: line would record a third entry as one of the two",
  );

  // Both entries' build reports through the gate filter and the green test. The lines are rig-c 2.10.1's
  // on one build of the demo, the compile pass (clauses and paths cut): the core entry prints 52 assertions, an A00
  // SKIP, the figures line the full entry prints (since 2.2.0, firejune/rigc#1114) and a here: line; the full entry
  // prints 50. The core entry's 2.1.3 form, whose figures line carried physicsConstraints alone, is still read.
  const coreOut = [
    "  SKIP  A00_ROUNDTRIP_PARSE: spine-core's parser is the subject of this rule and this entry links none of it",
    '  ..    52 assertions: 24 measured (24 passed, 0 failed), 28 skipped, 0 not in profile "spine-html"',
    '  ..    pages=22 regions=22 bones=72 slots=22 animations=1 version=4.3.13 regionAttachments=14 meshAttachments=8 physicsConstraints=0 rig=demo_painting profile=spine-html',
    "  ..    here: 43 rule(s) on the model side over the document, 8 of the round trip's own restated over the emitted text; not run: A00_ROUNDTRIP_PARSE",
    '  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape polygon',
    'rigc: wrote /x/skeleton.json',
  ].join('\n');
  const core213Out = [
    "  SKIP  A00_ROUNDTRIP_PARSE: spine-core's parser is the subject of this rule and this entry links none of it",
    '  ..    52 assertions: 24 measured (24 passed, 0 failed), 28 skipped, 0 not in profile "spine-html"',
    '  ..    physicsConstraints=0',
    "  ..    here: 43 rule(s) on the model side over the document, 8 of the round trip's own restated over the emitted text; not run: A00_ROUNDTRIP_PARSE",
    '  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape polygon',
    'rigc: wrote /x/skeleton.json',
  ].join('\n');
  const fullOut = [
    '  PASS  A00_ROUNDTRIP_PARSE',
    '  ..    50 assertions: 23 measured (23 passed, 0 failed), 27 skipped, 0 not in profile "spine-html"',
    '  ..    pages=22 regions=22 bones=72 slots=22 animations=1 version=4.3.13 regionAttachments=14 meshAttachments=8 physicsConstraints=0 rig=demo_painting profile=spine-html',
    '  ..    pack: skeleton.png 922x1348, 22 region(s), 95.0% covered, padding 2, page edges free, shape polygon',
    'rigc: wrote /x/skeleton.json',
  ].join('\n');
  const coreLines = buildGateLines(coreOut);
  const core213Lines = buildGateLines(core213Out);
  const fullLines = buildGateLines(fullOut);
  const coreRed = buildGateLines(coreOut.replace('(24 passed, 0 failed)', '(23 passed, 1 failed)'));
  say(
    'CK52_BOTH_RIGC_ENTRIES_BUILD_REPORTS_ARE_READ_AND_THE_CORE_ENTRYS_SAYS_WHICH_RULES_RAN',
    coreLines.length === 4 &&
      coreLines[1].trim().startsWith('..    pages=22 ') &&
      coreLines[2].trim().startsWith('..    here: ') &&
      gateGreen(0, coreLines) &&
      !gateGreen(0, coreRed) &&
      parsePackLines(coreLines).length === 1 &&
      core213Lines.length === 3 &&
      core213Lines[1].trim().startsWith('..    here: ') &&
      gateGreen(0, core213Lines) &&
      parsePackLines(core213Lines)[0].line === parsePackLines(coreLines)[0].line &&
      fullLines.length === 3 &&
      !fullLines.some((l) => l.includes('here: ')) &&
      gateGreen(0, fullLines) &&
      parsePackLines(fullLines)[0].line === parsePackLines(coreLines)[0].line,
    `core entry: ${coreLines.map((l) => l.trim().slice(0, 40)).join(' | ')}, green ${gateGreen(0, coreLines)}, one failed red ${!gateGreen(0, coreRed)}; its 2.1.3 form: ${core213Lines.map((l) => l.trim().slice(0, 40)).join(' | ')}, green ${gateGreen(0, core213Lines)}; full entry: ${fullLines.map((l) => l.trim().slice(0, 40)).join(' | ')}, green ${gateGreen(0, fullLines)}`,
    "the gate file is the verdict's record, so under the core entry it must carry the here: line that says the round trip did not run; the summary is read by its counts in both forms (52 and 50 assertions), the figures line the core entry gained in 2.2.0 is kept as the full entry's is, and the pack line is the same line under either entry and either release",
  );

  // CHAIN_LAG reads motion.json and the bone tree only, so its controls need no render.
  const chainRig = { bones: [{ name: 'root' }, { name: 'a', parent: 'root' }, { name: 'b', parent: 'a' }, { name: 'c', parent: 'b' }] };
  const chainMotion = (phases: number[], amps: number[]): Record<string, unknown> => ({
    groups: {},
    animations: { idle: { duration: 4, tracks: ['a', 'b', 'c'].map((b, i) => sineTrack(b, 'rotate', amps[i], 4, phases[i], 0, 4)) } },
  });
  const judge = (m: Record<string, unknown>): { line: Record<string, unknown>; codes: string[] } => {
    const ps: Problem[] = [];
    const line = chainLine({ rig: chainRig, motion: m }, ps) as Record<string, unknown>;
    return { line, codes: ps.map((p) => p.code) };
  };
  const good = judge(chainMotion([0.1, 0.2, 0.3], [1, 2, 3]));
  const back = judge(chainMotion([0.3, 0.2, 0.1], [1, 2, 3]));
  const shrink = judge(chainMotion([0.1, 0.2, 0.3], [3, 2, 1]));
  const mirrored = judge(chainMotion([0.1, 0.2, 0.3], [-1, -2, -3]));
  const read = readSine(sineTrack('a', 'rotate', 0.25, 2, 0.37, 0, 4).keys, 4);
  say(
    'CK13_CHAIN_LAG_READS_EACH_LINKS_PHASE_AND_NAMES_A_REVERSED_OR_SHRINKING_CHAIN',
    good.line.status === 'PASS' &&
      good.line.min_step === 0.1 &&
      back.line.status === 'FAIL' &&
      String(back.line.first_violation).includes('"b" follows its keyed ancestor "a" by -0.100') &&
      back.codes.every((c) => c === 'CHECK_CHAIN_LAG') &&
      shrink.line.status === 'FAIL' &&
      String(shrink.line.first_violation).includes('"b" swings 2.000 under "a"\'s 3.000') &&
      mirrored.line.status === 'PASS' &&
      read !== null &&
      Math.abs(read.phase - 0.37) < 1e-3 &&
      Math.abs(read.amp - 0.25) < 1e-3 &&
      read.period === 2 &&
      Math.abs(lagStep(0.9, 0.05) - 0.15) < 1e-12,
    `in order: ${String((good.line.chains as string[] | undefined)?.[0])}; reversed: ${String(back.line.first_violation)}; shrinking: ${String(shrink.line.first_violation)}; mirrored (negative amps) ${String(mirrored.line.status)}; a 2 s sine at phase 0.37, amp 0.25 reads ${JSON.stringify(read)}; a lag across the cycle's end (0.9 -> 0.05) reads ${lagStep(0.9, 0.05).toFixed(3)}`,
    'the model writes phase + lag*i and one amplitude per link (src/motion.ts); the reading recovers them from the keys alone, a mirrored chain (negative amps, half a cycle) is the same lag, and a chain that leads or shrinks toward its tip is named at its first link that does',
  );

  // Issue #245: a chain carrying a part the scene declares rests is held to the opposite amplitude relation — the tip
  // moves no more than the root — and keeps its lag. The part `hand` is a region on `c`, the chain's last link; `loose`
  // is a region on `root`, which no chain carries.
  const restRig = { ...chainRig, slots: [{ name: 'hand', bone: 'c', attachment: 'hand' }, { name: 'loose', bone: 'root', attachment: 'loose' }], skins: { default: { hand: { hand: { type: 'region' } }, loose: { loose: { type: 'region' } } } } };
  const judgeRest = (m: Record<string, unknown>, rests: string[]): { line: Record<string, unknown>; problems: Problem[] } => {
    const ps: Problem[] = [];
    const line = chainLine({ rig: restRig, motion: m }, ps, { path: 'scene.json', rests }) as Record<string, unknown>;
    return { line, problems: ps };
  };
  const restShrink = judgeRest(chainMotion([0.1, 0.2, 0.3], [3, 2, 1]), ['hand']);
  const restGrow = judgeRest(chainMotion([0.1, 0.2, 0.3], [1, 2, 3]), ['hand']);
  const restBack = judgeRest(chainMotion([0.3, 0.2, 0.1], [3, 2, 1]), ['hand']);
  const restLoose = judgeRest(chainMotion([0.1, 0.2, 0.3], [3, 2, 1]), ['loose']);
  const growDetail = restGrow.problems[0];
  say(
    'CK240_A_CHAIN_CARRYING_A_PART_DECLARED_RESTS_IS_HELD_TO_AMPLITUDES_THAT_DO_NOT_GROW_AND_KEEPS_ITS_LAG',
    restShrink.line.status === 'PASS' &&
      restShrink.problems.length === 0 &&
      JSON.stringify(Object.keys(restShrink.line).slice(0, 4)) === JSON.stringify(['status', 'declared_rests', 'resting_chains', 'chains']) &&
      JSON.stringify(restShrink.line.declared_rests) === '["hand"]' &&
      JSON.stringify(restShrink.line.resting_chains) === '["a > b > c"]' &&
      shrink.line.status === 'FAIL' &&
      restGrow.line.status === 'FAIL' &&
      restGrow.problems.length === 2 &&
      restGrow.problems.every((q) => q.code === 'CHECK_CHAIN_LAG') &&
      growDetail?.object === 'bone "b" in the chain from "a", which carries "hand", declared rests by scene.json' &&
      growDetail.detail.startsWith('amplitude 2.000 above the link above\'s 1.000; non-increasing down the chain is required') &&
      String(restGrow.line.first_violation) === '"b" swings 2.000 over "a"\'s 1.000 in a chain declared resting' &&
      restBack.line.status === 'FAIL' &&
      String(restBack.line.first_violation).includes('"b" follows its keyed ancestor "a" by -0.100') &&
      restLoose.line.status === 'FAIL' &&
      JSON.stringify(restLoose.line.resting_chains) === '[]' &&
      String(restLoose.line.first_violation) === String(shrink.line.first_violation),
    `declared, shrinking: ${String(restShrink.line.status)}, resting ${JSON.stringify(restShrink.line.resting_chains)} (undeclared ${String(shrink.line.status)}); declared, growing: ${String(restGrow.line.first_violation)} — ${growDetail?.object ?? 'no problem'}: ${growDetail?.detail.slice(0, 120) ?? ''}; declared, leading: ${String(restBack.line.first_violation)}; declared on a part no chain carries: ${String(restLoose.line.first_violation)}`,
    "issue #245, from the consumer's lying figure: CHAIN_LAG asked a leg chain for amplitudes growing toward the foot, the end that rests. A chain carrying a part declared rests (its bound bone walked up to the chain, as rises finds its chain) is read the opposite way — non-increasing, the planted growing chain refused at its first link that grows — while the lag is kept, since the declaration says how far the tip moves and not when; a declared part no chain carries relaxes nothing",
  );

  // Issue #580: the step refusal says the raw phases it read, the fold, and the passing range. The step is read modulo
  // half a cycle, so a child at 0.27 under a parent at 0 (0.27 past a quarter) reads -0.230, and negating the child's
  // amplitude (read as amplitude 1 at 0.77) reads the same step. Every expected figure below is computed by hand from
  // the definition: 0.27 - 0 = 0.270; 0.77 - 0 = 0.770; both fold (mod 0.5 = 0.27, past 1/4) to 0.27 - 0.5 = -0.230; the
  // passing child phases are 0 + 0.001 .. 0 + 0.25 and the same half a cycle on: [0.001, 0.250], [0.501, 0.750].
  const stepRig = { bones: [{ name: 'root' }, { name: 'chest', parent: 'root' }, { name: 'sleeve_l0', parent: 'chest' }] };
  const stepMotion = (parentPhase: number, childPhase: number, childAmp: number): Record<string, unknown> => ({
    groups: {},
    animations: { idle: { duration: 4, tracks: [sineTrack('chest', 'rotate', 1, 4, parentPhase, 0, 4), sineTrack('sleeve_l0', 'rotate', childAmp, 4, childPhase, 0, 4)] } },
  });
  const stepJudge = (parentPhase: number, childPhase: number, childAmp: number): { status: string; problems: Problem[] } => {
    const ps: Problem[] = [];
    const line = chainLine({ rig: stepRig, motion: stepMotion(parentPhase, childPhase, childAmp) }, ps) as Record<string, unknown>;
    return { status: String(line.status), problems: ps };
  };
  const expectedStep = (child: string, diff: string): string =>
    'phase step -0.230 cycle(s); >= 0.001 is required — a link must lag the one above it. ' +
    `Phases read: "chest" 0.000, "sleeve_l0" ${child} (a negative amplitude is read as amplitude > 0 at phase + 0.5); ` +
    `the step is their difference, ${diff}, folded into (-1/4, 1/4] cycle, since a sine's sign is half a cycle — so flipping an amplitude's sign does not change it. ` +
    'To pass, the child\'s phase is the parent\'s + 0.001 to + 0.25, modulo 0.5: here a "sleeve_l0" phase in [0.001, 0.250] or [0.501, 0.750] (its "phase", or the "lag" on the chain track)';
  // The bar reads the line for each of its four statements, so a detail missing any one fails it.
  const saysStep = (detail: string, child: string, diff: string): boolean =>
    detail.startsWith('phase step -0.230 cycle(s); >= 0.001 is required') &&
    detail.includes(`Phases read: "chest" 0.000, "sleeve_l0" ${child}`) &&
    detail.includes('a negative amplitude is read as amplitude > 0 at phase + 0.5') &&
    detail.includes(`difference, ${diff}, folded into (-1/4, 1/4]`) &&
    detail.includes("flipping an amplitude's sign does not change it") &&
    detail.includes('[0.001, 0.250] or [0.501, 0.750]');
  const plus = stepJudge(0, 0.27, 1);
  const minus = stepJudge(0, 0.27, -1);
  const plusLine = plus.problems.length === 1 ? printedFailLine(plus.problems[0]) : `${plus.problems.length} problems`;
  const minusLine = minus.problems.length === 1 ? printedFailLine(minus.problems[0]) : `${minus.problems.length} problems`;
  // Planted: the detail this line carried before issue #580, for the same edge.
  const before580 = 'phase step -0.230 cycle(s); >= 0.001 is required — a link must lag the one above it (a larger "phase", or a positive "lag" on the chain track)';
  say(
    'CK530_A_CHAIN_STEP_REFUSAL_SAYS_THE_RAW_PHASES_THE_HALF_CYCLE_FOLD_AND_THE_PASSING_RANGE_AND_A_SIGN_FLIP_KEEPS_THE_STEP',
    plus.status === 'FAIL' &&
      minus.status === 'FAIL' &&
      plus.problems.length === 1 &&
      minus.problems.length === 1 &&
      plus.problems[0].code === 'CHECK_CHAIN_LAG' &&
      plus.problems[0].object === 'bone "sleeve_l0" under "chest"' &&
      minus.problems[0].object === 'bone "sleeve_l0" under "chest"' &&
      plus.problems[0].detail === expectedStep('0.270', '0.270') &&
      minus.problems[0].detail === expectedStep('0.770', '0.770') &&
      saysStep(plus.problems[0].detail, '0.270', '0.270') &&
      saysStep(minus.problems[0].detail, '0.770', '0.770') &&
      plusLine.endsWith('(see rig-parts guide CHECK_CHAIN_LAG)') &&
      !saysStep(before580, '0.270', '0.270'),
    `amp +1: ${plusLine} || amp -1: ${minusLine} || planted, the pre-#580 detail: ${saysStep(before580, '0.270', '0.270') ? 'ACCEPTED' : 'refused by the same reading'}`,
    "issue #580: a negated amplitude was read as a refusal of its sign, and \"a larger phase\" does not help until the phase has gone half a cycle; the line now names the phases read (a negative amplitude already at + 0.5), the fold into (-1/4, 1/4] that makes the sign irrelevant, and the child phases that pass for this parent — the same step, -0.230, both times",
  );

  // Issue #580: the range the line prints is the range the bar passes. A parent at 0 and at 0.9 (whose windows cross
  // the cycle's end), each child at the windows' edges and one step of 0.001 outside them, with the amplitude positive
  // and negated: the verdict is PASS exactly where the printed windows hold the child phase as read. Expected windows by
  // hand: parent 0 -> [0.001, 0.250], [0.501, 0.750]; parent 0.9 -> [0.000, 0.150], [0.401, 0.650], [0.901, 1).
  const inWindows = (ws: ReadonlyArray<readonly [number, number]>, x: number): boolean => ws.some(([lo, hi]) => x >= lo - 1e-9 && (hi === 1 ? x < 1 : x <= hi + 1e-9));
  const probes: Array<[number, number[]]> = [
    [0, [0, 0.001, 0.25, 0.251, 0.5, 0.501, 0.75, 0.751]],
    [0.9, [0.9, 0.901, 0.999, 0, 0.15, 0.151, 0.4, 0.401, 0.65, 0.651]],
  ];
  const windowRows: string[] = [];
  let windowsAgree = true;
  let plantedAgrees = true;
  for (const [parentPhase, children] of probes) {
    const ws = chainLagWindows(parentPhase);
    // Planted: the one window the pre-#580 advice ("a larger phase") implies, without the half cycle.
    const one: Array<[number, number]> = [[parentPhase + 0.001, parentPhase + 0.25]];
    for (const child of children) {
      for (const amp of [1, -1]) {
        const read = (((child + (amp < 0 ? 0.5 : 0)) % 1) + 1) % 1;
        const v = stepJudge(parentPhase, child, amp);
        const passes = v.status === 'PASS';
        if (passes !== inWindows(ws, Math.round(read * 1000) / 1000)) windowsAgree = false;
        if (passes !== inWindows(one, read)) plantedAgrees = false;
        windowRows.push(`${parentPhase}/${child}${amp < 0 ? '-' : '+'} ${v.status}`);
      }
    }
  }
  const wrapDetail = stepJudge(0.9, 0.2, 1).problems[0]?.detail ?? '';
  say(
    'CK531_THE_PASSING_RANGE_A_CHAIN_STEP_REFUSAL_PRINTS_IS_THE_RANGE_THE_BAR_PASSES_ACROSS_THE_CYCLE_END_AND_A_SIGN_FLIP',
    windowsAgree &&
      !plantedAgrees &&
      JSON.stringify(chainLagWindows(0)) === '[[0.001,0.25],[0.501,0.75]]' &&
      JSON.stringify(chainLagWindows(0.9)) === '[[0,0.15],[0.401,0.65],[0.901,1]]' &&
      wrapDetail.includes('phase step -0.200 cycle(s)') &&
      wrapDetail.includes('difference, 0.300, folded') &&
      wrapDetail.includes('a "sleeve_l0" phase in [0.000, 0.150] or [0.401, 0.650] or [0.901, 1)'),
    `${windowRows.join(', ')}; printed windows ${windowsAgree ? 'agree with every verdict' : 'DISAGREE with a verdict'}; planted single window ${plantedAgrees ? 'AGREES (no control)' : 'disagrees, as it must'}; parent 0.9, child 0.2: ${wrapDetail.slice(wrapDetail.indexOf('Phases read'))}`,
    'issue #580: the passing range is in the author\'s terms — child phases, modulo 0.5 — and it is held to the bar by probing its edges, not restated: two windows half a cycle apart, a window crossing the cycle\'s end split at 1, and a negated amplitude (read at + 0.5) passing exactly where the positive one does',
  );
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
