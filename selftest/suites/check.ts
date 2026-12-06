import { PHYSICS_CONTRIBUTES_LINE, PHYSICS_LEVERS_TEXT, PHYSICS_OFF_TEXT, physicsDecls, physicsReach, type PhysicsContributionLine, type PhysicsContributionRow } from '../../src/physicscontrib.ts';
import { runSeamCellChecks } from '../../tools/check_seam_cells.ts';
import { checkRowFaults, checkRowSchemaFaults, checkRowCombinations } from '../../tools/check_row_scope.ts';
import { withoutCheckRows } from '../../src/checkrow.ts';
import { runSupportDomainChecks } from '../../tools/check_support_domains.ts';
import { runCoincideChecks, runCoincideSetupChecks } from '../../tools/check_coincide.ts';
import { COINCIDE_LINE } from '../../src/coincide.ts';
import { BOUNDARY_COLOUR_LINE, UNDECLARED_BOUNDARY_COLOUR_REASON } from '../../src/boundarycolour.ts';
import { BEHIND_SEAM_LINE, UNDECLARED_BEHIND_SEAM_REASON } from '../../src/behindseams.ts';
import { counter, failText, section, threw } from '../support.ts';
import { rgba } from '../raster-fixtures.ts';
import { runExtremesChecks } from '../../tools/check_extremes.ts';
import { runMotionSeamContractCases, runStoppedMotionSeamCase } from '../../tools/fixtures/motion_seam_controls.ts';
import fs, { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import fsPromises from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { assembleConfig, C, FRAMED_HEAD, flatPainting, writeRun, LIMB_FULL, limbConfig, type RunLayerSpec } from '../../fixtures/assemble_fixture.ts';
import { writeHybridFixture } from '../../fixtures/hybrid_limb.ts';
import { assembleStage, checkStage, clothLines, foldsLines, motionSeamLines, readRigInputs, REFERENCE_BUILD_ARGS, readRuns, rigStage } from '../../src/build.ts';
import { CHECK_PARTS, CHECK_RIG, checkPartRaster, IDLE_PEAK, MERGED_STAGE, mergedCores, type MergedRigOptions, mergedStack, shiftRight, writeMergedCheckRig, writeSeatedCheckRig } from '../../fixtures/checkrig.ts';
import { CLOTH_PARTS, CLOTH_RIG, clothRecipe, DRESS, DRESS_RIG, dressHipJoints, dressParts, HEM, HEM_BELOW } from '../../fixtures/cloth.ts';
import { RIDER_RIG, riderParts, riderRecipe } from '../../fixtures/rider.ts';
import type { ClothRecipes } from '../../src/cloth.ts';
import type { ProposeFixturePart } from '../../fixtures/propose.ts';
import { loadCandidate as loadRootCandidate, throughPoser as throughRootPoser, sampleAnimation as sampleRootAnimation, projector, renderFrame, type Mesh as SwayMesh } from '@rig-c/core/render-shared';
import { Plate } from '@rig-c/core/plate';
import { f32 as coreF32 } from '@rig-c/core/compile';
import { minimalConfig } from '../../fixtures/synthetic.ts';
import { ERROR_LIMIT as ASSEMBLE_ERROR_LIMIT } from '../../src/assemble.ts';
import { finishVisibleSway, requireVisibleSwayModel, requireVisibleSwayThreshold, resolveVisibleSwaySubject, visibleSwayCentroidDelta, type ResolvedComposedCharacter,
  ACCEPTABLE_BARS, attachmentPoses, BARS, barsNotMet, BLINK_ANIMATION, checkStatuses, requirementsNotPass,
  type CheckFigures, blackRig, BREATH_ANIMATION, BREATH_TORSO_MEAN_FLOOR, type BreathPair, breathPairProblem,
  breathTracks, BUILD_REPORT_FILE, buildGateLines, causeLines, chainDirection, chainRootsBelowArtClause,
  chainLagWindows, chainLine, CLOTH_FLOOR_TEXT, CLOTH_LEVERS_TEXT, CLOTH_LINE, CLOTH_SETTLE_FLOOR,
  clothChains, type ClothLine, clothLine, clothRow, clothWarnText, CORE_A09_FRAME, DEFAULT_PACK_MODE, DEFAULT_PAGE_EDGES,
  drawingTurn, edgeBonesText, ENVIRONMENT_RULE, environmentLine, findRigc, figureOpeningLines,
  figureOpeningWarnText, flatComposite, float32Step, FOLD_GROUPS_SHOWN, FOLD_LINE, FOLD_TRIANGLES_SHOWN, foldBonesText,
  type FoldsLine, foldsLine, frameRuns, type FrameSet, frameToRigMap, GATE_PROFILE, gateGreen, GEOMETRY_FILE,
  headBoneOf, readFigurePairOpenings, IDLE_MAX_PX, JUDGEMENT_LINES, type JudgementLine, LEVEL_BAR_DEGREES,
  LEVEL_LINE, LIMB_LINE, limbLine, maxRgbDiff, MOTION_SEAM_FLOOR, MOTION_SEAM_LINE, type MotionSeamLine,
  type MotionSeamPair, motionSeamPairs, motionSeamSelection, motionSeamLine, motionSeamWorlds,
  type MotionSeamWorldRow, readMotionSeamWorldRows, readMotionRootSetup, publishMotionSeamWorlds,
  motionSeamWarnText, openingOverFloor, packageRigc, packedBuildArgs, packEdgeProblems, PACK_PAGE_SIZE,
  type PackMode, type PageEdges, parsePackLines, parsePageSize, readBoneTrack, readCheckEnvironment,
  readCheckInputs, readFoldSets, readFrameSet, readGeometry, readMotionSeams, readMotionSeamBackground,
  readMotionSeamCellSidecar, motionSeamRequired, MOTION_SEAM_REQUIRED_CODE, type MotionSeamRequired,
  readWindBand, resolveWindBand, measureWindBand, WIND_BAND_LINE, WIND_BAND_MAX_STEPS, WIND_BAND_RULE,
  WIND_BAND_SPEC, type WindBandLine, windBandLines, motionRootDrawOrderReader, type RootDrawOrderReader,
  readRigcEntry, REPORTED_LINES, requireRigcVersion, RIGC_ENTRY_VERSION, RIGC_GEOMETRY_VERSION, rigcFailed,
  type RigcRunner, rigcRunnerAt, rigToFrameMap, runCheck, inputFileRecord, weightStepText, SEAM_BOX, SEAM_DIR,
  SEAM_MARK, SEAM_MEAN_BAR, SEAM_NO_ART, SEAM_PX_BAR, SEAM_PX_LEVEL, type SeamFigures, seamFigures,
  createSeamPopulation, seamEffectSelection, seamDrawingSignature, seamSourceAttachment,
  seamCanonicalViewport, seamUnionViewport, seamStateBounds, type SeamSupport, seamPairRows, seamPairText,
  seamRigPx, seamRigPxText, SOURCE_LINE, sourceFigures, sourceSizeProblem, SPINEBOY_YARDSTICK, STILL_DIR,
  STILL_INSTRUMENT, stillLine, STRESS_LINE, STRESS_RIGID, STRESS_TURNS, stressPlan, contourBandText,
  stretchLine, SWEEP_LINE, sweepAngles, type SweepJoint, sweepJoints, type SweepLine, sweepLine,
  type SweepPose, TEXTURE_STRETCH_CEILING, TIP_RATIO_FLOOR, TIP_TRAVEL_FLOOR, hangBone, carrierExcitation,
  type IdleGeometry, TIP_INSTRUMENT, TIP_REST_RATIO_CEILING, type TipUnmeasuredReason, type Viewport, withoutPhysics,
} from '../../src/check.ts';
import { EnvironmentError, readEnvironmentSchedule } from '@rig-c/core/environment';
import {
  blinkTracks, breathHeat, heatField, type BoneTrack, type BoneWorld, chainToward, edgeLength,
  type GeometryPose, halfTravels, tipRootBands, type MeshRest, stretchFigures, lagStep, readSine, stillReading,
  stillTolerance, STILL_ROUNDINGS, ulpOf,
} from '../../src/instruments.ts';
import { readRequirements, REQUIREMENT_KINDS, REQUIREMENTS_SPEC, type RequirementLine, type RequirementsSummary, placedArt } from '../../src/requirements.ts';
import {
  COMPOSED_HAND_X, COMPOSED_SHOULDER, writeComposedRig, DRIVER_AT, DRIVER_SLIDE, FAR_ABOVE, LOWER_LEN,
  LURE_ANGLE, OVERREACH_FROM, OVERREACH_TO, POINTER_LEN, REACH_FROM, REACH_TO, REQ_FPS, RIDE_MIX, RIDER_AT,
  SHOULDER, stageOf, SWING_BROKEN, SWING_PEAK, UPPER_LEN, VANE_AT, VANE_MIX, writeReqRig, writeRequirements,
} from '../../fixtures/reqrig.ts';
import { IDLE_FPS, type MotionKey, type MotionSpec, sineTrack, TIME_SLACK } from '../../src/motion.ts';
import { type ConfigConstraint, deriveBustRegions, loadConfigAndAnimations, type Point, type SkeletonSections } from '../../src/config.ts';
import { TURN_BONE, turnTwin, turnConstraintName } from '../../src/turn.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { ART_ALPHA } from '../../src/mesh.ts';
import { jsonDifferences } from '../../tools/auto_spacing_survey.ts';
import { influences, meshLimits } from '../../src/weights.ts';
import { failLine as printedFailLine, PartsError, type Problem } from '../../src/errors.ts';
import { OPAQUE_ALPHA_ABOVE, type Layer, readLayers } from '../../src/layers.ts';
import { type PartRecord, type PartsFile, type RecompositeRecord, partImageReference, readParts, serializeParts, writeParts } from '../../src/parts.ts';
import { crop, encodePngBytes, newRaster, type Raster, readPng } from '../../src/raster/index.ts';
import { lint, PartSet, propose, draftTurn, DEFAULT_GRID_RULE } from '../../src/propose.ts';
import { squeezeConfig, squeezeImages, squeezeParts } from '../../fixtures/squeeze.ts';
import { block, constraintConfig, rigConfig, rigImages, rigParts, SCENE_TARGET, shoeConfig, shoeImages, shoeKick, shoeParts } from '../../fixtures/rig.ts';
import { type MeshAttachment, PAD, rigJsonText, type RigSpec, writtenShares } from '../../src/rig.ts';
import { clipStretchReading } from '../../src/clipstretch.ts';
import { regionBandSite } from '../../src/localweights.ts';
import { pyRound } from '../../src/round.ts';
import {
  ENTRY_FIXTURE_SPINE_CORE,
  PRINTED_LINE_LIMIT,
  ROOT,
  SPINE_CORE,
  buildReportForwardProblem,
  buildRig,
  canonicalCheckPath,
  caseGroupsOf,
  checkBarIs,
  checkBarOutcomes,
  checkBuildMatchesModel,
  checkLegacyProjection,
  checkOutcomeFaults,
  checkRequirementStatuses,
  clothBuild,
  codes,
  failLine,
  failedCheckBars,
  fixtureChildDiagnostics,
  foldDocLineFaults,
  isDriveRecord,
  lastLines,
  lineStatus,
  onlyFailedCheckBar,
  plantedFeetRecipeFixture,
  proposalConfig,
  readJsonAt,
  readJsonFile,
  readPartSet,
  refusals,
  runCli,
  seamDocBullet,
  seamDocFaults,
  seamExampleFaults,
  shippedLoopSeamFaults,
  spawnRigc,
  startCheckReadScope,
  suiteRigc,
  temp,
  withoutAssemblyConfig,
  wrapDegrees,
  writeCheckRig,
  writeProposeFixture,
  writeRigFixture,
  type CheckReadScope,
  type FixtureCaseReporter,
  type RiderPose,
} from '../../selftest.ts';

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

// ---------------------------------------------------------------------------
// check: the whole stage, through the installed rig-c, on a rig authored here
// ---------------------------------------------------------------------------

/** Every file under a directory, relative, sorted — to prove a read-only input stayed read-only. */
function listing(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir).sort()) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...listing(p, base));
    else out.push(`${relative(base, p)}:${statSync(p).size}`);
  }
  return out;
}

// Issue #333: the fold bar reads the idle too, so every rig whose motion holds an animation writes it after the judgement lines.
const CHECK_KEYS = ['spec', 'bar_outcomes', 'build', 'gate_spine_html_green', 'rigc_entry', 'pack_mode', 'loop_max_diff', 'seam_mean', 'seam_px_over_40', 'seam_px_over_80', 'seam_frame_scale', 'seam_scope', ...JUDGEMENT_LINES, FOLD_LINE, ...REPORTED_LINES, 'figure_openings', COINCIDE_LINE, 'PASS'];

/**
 * The reach of the two resamplings between the painting and the setup pose the
 * source line reads, in stage pixels: rigc's rasteriser samples the atlas with
 * two bilinear taps per axis at the render's scale, and the warp back onto the
 * stage samples the frame with two more. At the scales the merged fixture
 * renders at (0.926 with its plate, 1.111 without) each reaches under 1.1 stage
 * pixels past the pixel's centre, and the polygon edge's own antialiasing half
 * a pixel more: 3 bounds the sum. A pixel whose 7x7 neighbourhood in the flat
 * stack is one colour is drawn exactly; any other may not be.
 */
const SOURCE_REACH = 3;

/** Whether every pixel of `img` within `r` of (x, y) is (x, y)'s colour; a window that leaves the image is not uniform. */
function uniformAround(img: Raster, x: number, y: number, r: number): boolean {
  const at = (y * img.width + x) * 4;
  for (let v = y - r; v <= y + r; v++) {
    for (let u = x - r; u <= x + r; u++) {
      if (u < 0 || v < 0 || u >= img.width || v >= img.height) return false;
      const q = (v * img.width + u) * 4;
      if (img.data[q] !== img.data[at] || img.data[q + 1] !== img.data[at + 1] || img.data[q + 2] !== img.data[at + 2]) return false;
    }
  }
  return true;
}

/** Max-channel |a - b| at pixel p. */
function maxChannel(a: Raster, b: Raster, p: number): number {
  return Math.max(...[0, 1, 2].map((c) => Math.abs(a.data[p * 4 + c] - b.data[p * 4 + c])));
}

/**
 * The source line's two hand bounds on the merged fixture, from rectangles
 * alone: `upper`, the pixels of the drawn stack not drawn exactly (within
 * {@link SOURCE_REACH} of a colour edge) — the most error pixels an aligned
 * pose can show; `lower`, the pixels drawn exactly whose drawn colour is more
 * than 40 off the painting's — the fewest a moved pose must show; and
 * `lowerUncovered`, those of `lower` where the drawn stack has nothing (white).
 */
function sourceBounds(drawn: Raster, painting: Raster): { upper: number; lower: number; lowerUncovered: number } {
  let upper = 0;
  let lower = 0;
  let lowerUncovered = 0;
  for (let y = 0; y < drawn.height; y++) {
    for (let x = 0; x < drawn.width; x++) {
      const p = y * drawn.width + x;
      if (!uniformAround(drawn, x, y, SOURCE_REACH)) {
        upper++;
        continue;
      }
      if (maxChannel(drawn, painting, p) > ASSEMBLE_ERROR_LIMIT) {
        lower++;
        if (drawn.data[p * 4] === 255 && drawn.data[p * 4 + 1] === 255 && drawn.data[p * 4 + 2] === 255) lowerUncovered++;
      }
    }
  }
  return { upper, lower, lowerUncovered };
}

function summaryMatchesBarOutcomes(line: string, fig: Record<string, unknown> | null): boolean {
  if (!isDriveRecord(fig?.bar_outcomes)) return false;
  const entries = Object.entries(fig.bar_outcomes);
  const measured = entries.filter(([, o]) => isDriveRecord(o) && (o.status === 'PASS' || o.status === 'FAIL')).length;
  const skipped = entries.filter(([, o]) => isDriveRecord(o) && o.status === 'SKIP').map(([id]) => id);
  const tally = /\b(\d+) of (\d+) bar\(s\) measured, (\d+) skipped(?: \(([^)]+)\))?(?=;|$)/.exec(line);
  return tally !== null && measured + skipped.length === entries.length && Number(tally[1]) === measured &&
    Number(tally[2]) === entries.length && Number(tally[3]) === skipped.length && (tally[4] ?? '') === skipped.join(', ');
}

/** Issue #77: check on a merged rig with no parts.json, with and without an idle, against a painting by --source. */
function runSourceCases(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void, defaultRun: { status: number; out: string }, defaultFig: Record<string, unknown> | null): void {
  const lineOf = (o: string, name: string): string => o.split('\n').find((l) => l.startsWith(`  ${name}: `))?.trim() ?? `no ${name} line`;
  const summaryOf = (o: string): string => o.split('\n').find((l) => l.startsWith('check: '))?.trim() ?? 'no check: line';
  const merged = (label: string, opts: MergedRigOptions, painting: Raster = mergedStack({ plate: opts.plate })) => {
    const root = join(dir, label);
    writeMergedCheckRig(join(root, 'rig'), opts);
    writeFileSync(join(root, 'painting.png'), encodePngBytes(painting));
    const before = listing(join(root, 'rig'));
    const r = runCli(['check', '--rig', join(root, 'rig'), '--source', join(root, 'painting.png'), '--out', join(root, 'out')]);
    const fig = readJsonFile(join(root, 'out', 'check.json'));
    const src = (fig?.[SOURCE_LINE] ?? null) as Record<string, unknown> | null;
    return { ...r, root, fig, src, unchanged: listing(join(root, 'rig')).join('|') === before.join('|') };
  };
  const NO_PARTS = 'no parts.json: ';
  const NO_IDLE = 'no idle: ';
  const PARTS_LINES = ['BREATH_VISIBLE', 'BLINK_NO_HOLE', 'TIP_OVER_ROOT', 'STILL_REGIONS_DARK'] as const;
  const reasonOf = (fig: Record<string, unknown> | null, name: string): string => {
    const l = fig?.[name] as { status?: string; reason?: string } | undefined;
    return l?.status === 'SKIP' ? String(l.reason) : `not SKIP (${l?.status ?? 'absent'})`;
  };
  const sourceKeys = [...CHECK_KEYS.slice(0, -1).filter(k => k !== 'seam_scope' && k !== 'figure_openings' && k !== COINCIDE_LINE), SOURCE_LINE, 'skipped', COINCIDE_LINE, 'SETUP_MATCHES_PAINTING', 'PASS'].join(',');

  // The card's shape: two prefixed copies under one root, a plate region at slot 0, no parts.json, an idle.
  const withIdle = merged('merged-idle', { idle: true, plate: true });
  const skippedIdle = withIdle.fig?.skipped as { loop?: string; seam?: string } | undefined;
  const NO_PARTS_IDLE_BARS = ['FEET_STAY_LEVEL', 'STRESS_OFF_CHAIN', 'LIMB_ONE_BONE', 'SEAM_OVER_RANGE', 'SEAM_OVER_MOTION'] as const;
  const NO_PARTS_NO_IDLE_BARS = ['LIMB_ONE_BONE', 'SEAM_OVER_RANGE', 'SEAM_OVER_MOTION'] as const;
  say(
    'CK56_A_MERGED_RIG_WITH_NO_PARTS_JSON_GATES_LOOPS_AND_SAYS_SKIP_BY_NAME_FOR_EVERY_LINE_THAT_READS_PARTS',
    withIdle.status === 0 &&
      withIdle.fig !== null &&
      Object.keys(withIdle.fig).join(',') === sourceKeys &&
      checkBarIs(withIdle.fig, 'gate', 'PASS') && checkBarIs(withIdle.fig, 'loop', 'PASS') &&
      checkBarIs(withIdle.fig, 'seam', 'no-parts') &&
      PARTS_LINES.every(id => checkBarIs(withIdle.fig, id, 'no-parts')) &&
      NO_PARTS_IDLE_BARS.every(id => checkBarIs(withIdle.fig, id, 'no-parts')) &&
      withIdle.fig.PASS === true &&
      withIdle.fig.gate_spine_html_green === true &&
      withIdle.fig.loop_max_diff === 0 &&
      withIdle.fig.seam_mean === null &&
      withIdle.fig.seam_px_over_40 === null &&
      withIdle.fig.seam_px_over_80 === null &&
      !('seam_scope' in withIdle.fig) &&
      skippedIdle?.loop === undefined &&
      (skippedIdle?.seam ?? '').startsWith(NO_PARTS) &&
      withIdle.out.includes(`  seam: SKIP — ${NO_PARTS}`) &&
      PARTS_LINES.every((n) => reasonOf(withIdle.fig, n).startsWith(NO_PARTS) && lineOf(withIdle.out, n).startsWith(`${n}: SKIP — ${NO_PARTS}`)) &&
      NO_PARTS_IDLE_BARS.every((n) => lineOf(withIdle.out, n).startsWith(`${n}: SKIP — ${NO_PARTS}`)) &&
      reasonOf(withIdle.fig, 'RECOMPOSITE_HOLES').startsWith(NO_PARTS) &&
      (withIdle.src?.status ?? null) === 'REPORTED' &&
      summaryOf(withIdle.out).startsWith('check: PASS; 3 of ') && summaryMatchesBarOutcomes(summaryOf(withIdle.out), withIdle.fig) &&
      withIdle.unchanged &&
      !existsSync(join(withIdle.root, 'rig', 'parts.json')),
    `exit ${withIdle.status}; keys ${withIdle.fig === null ? 'no check.json' : Object.keys(withIdle.fig).join(',')}; loop ${String(withIdle.fig?.loop_max_diff)}, seam ${String(withIdle.fig?.seam_mean)}; ${PARTS_LINES.map((n) => `${n} ${reasonOf(withIdle.fig, n).slice(0, 16)}…`).join(', ')}; RECOMPOSITE_HOLES ${reasonOf(withIdle.fig, 'RECOMPOSITE_HOLES').slice(0, 16)}…; ${SOURCE_LINE} ${String(withIdle.src?.status ?? 'absent')}; "${summaryOf(withIdle.out)}"; --rig ${withIdle.unchanged ? 'unchanged' : 'CHANGED'}`,
    "issue #77's own shape is the positive control: a merged rig built outside the package carries no parts.json, and check used to refuse it outright; the gate and the loop read only the spec, so they measure, and every line that composites parts or chooses regions by See-through tag says SKIP with the reason, never a pass — the seam's figures null rather than a number nothing measured",
  );

  const noIdle = merged('merged-no-idle', { idle: false, plate: true });
  const skippedNo = noIdle.fig?.skipped as { loop?: string; seam?: string } | undefined;
  const noIdleFiles = ['idle_frames', 'contact.png', 'motion_heat.png'].filter((f) => existsSync(join(noIdle.root, 'out', f)));
  say(
    'CK57_WITHOUT_AN_IDLE_ONLY_THE_GATE_MEASURES_AND_THE_PASS_LINE_CARRIES_THE_SKIP_COUNT',
    noIdle.status === 0 &&
      noIdle.fig?.PASS === true &&
      checkBarIs(noIdle.fig, 'loop', 'no-idle') && checkBarIs(noIdle.fig, 'seam', 'no-parts') &&
      PARTS_LINES.every(id => checkBarIs(noIdle.fig, id, 'no-idle')) &&
      NO_PARTS_NO_IDLE_BARS.every(id => checkBarIs(noIdle.fig, id, 'no-parts')) &&
      checkBarIs(noIdle.fig, 'CHAIN_LAG', 'no-idle') && checkBarIs(noIdle.fig, 'TEXTURE_STRETCH', 'no-idle') &&
      checkBarIs(noIdle.fig, 'ANIMATIONS_DO_NOT_FOLD', 'no-animation') &&
      checkBarIs(noIdle.fig, 'FEET_STAY_LEVEL', 'no-animation') &&
      noIdle.fig.loop_max_diff === null &&
      (skippedNo?.loop ?? '').startsWith(NO_IDLE) &&
      (skippedNo?.seam ?? '').startsWith(NO_PARTS) &&
      noIdle.out.includes(`  loop: SKIP — ${NO_IDLE}`) &&
      NO_PARTS_NO_IDLE_BARS.every((n) => lineOf(noIdle.out, n).startsWith(`${n}: SKIP — ${NO_PARTS}`)) &&
      ['CHAIN_LAG', 'TEXTURE_STRETCH'].every((n) => reasonOf(noIdle.fig, n).startsWith(NO_IDLE)) &&
      PARTS_LINES.every((n) => reasonOf(noIdle.fig, n).startsWith(NO_PARTS) && reasonOf(noIdle.fig, n).includes(`; ${NO_IDLE}`)) &&
      summaryOf(noIdle.out).startsWith('check: PASS; 1 of ') && summaryMatchesBarOutcomes(summaryOf(noIdle.out), noIdle.fig) &&
      noIdleFiles.length === 0 &&
      JSON.stringify(noIdle.src) === JSON.stringify(withIdle.src),
    `exit ${noIdle.status}; "${summaryOf(noIdle.out)}"; skipped ${JSON.stringify(Object.keys(skippedNo ?? {}))}; CHAIN_LAG ${reasonOf(noIdle.fig, 'CHAIN_LAG').slice(0, 9)}…, TEXTURE_STRETCH ${reasonOf(noIdle.fig, 'TEXTURE_STRETCH').slice(0, 9)}…; idle outputs written: ${noIdleFiles.join(', ') || 'none'}; ${SOURCE_LINE} ${JSON.stringify(noIdle.src) === JSON.stringify(withIdle.src) ? 'identical to the run with an idle' : 'DIFFERENT from the run with an idle'}`,
    "rigc builds a motion spec with no animations green, so the gate needs no idle; a run where only the gate measured is a PASS that says on the same line how much it did not look at — and the setup pose does not depend on the idle, so the source line must not move with it",
  );

  // Issue #1679 Bar 3: mechanical console-to-bar_outcomes agreement check with planted mismatches.
  const consoleBarAgreementFaults = (consoleOut: string, fig: Record<string, unknown> | null): string[] => {
    if (fig === null || !isDriveRecord(fig.bar_outcomes)) return ['missing bar_outcomes'];
    const outcomes = fig.bar_outcomes;
    if ('JOINT_CONTACT' in outcomes) return ['JOINT_CONTACT must remain report-only outside bar_outcomes'];
    const errs: string[] = [];
    const topLines = consoleOut.split('\n').filter(l => l.startsWith('  ') && !l.startsWith('    ')).map(l => l.slice(2));
    for (const [id, entry] of Object.entries(outcomes)) {
      if (!isDriveRecord(entry)) { errs.push(`${id}: non-object outcome`); continue; }
      if (entry.status === 'SKIP' && entry.reason === 'no-parts') {
        const line = topLines.find(l => l.startsWith(`${id}: `));
        if (line === undefined || !line.startsWith(`${id}: SKIP — no parts.json`)) errs.push(`${id}: bar_outcomes no-parts not printed on console`);
      }
      const line = topLines.find(l => l.startsWith(`${id}: `));
      if (line === undefined) continue;
      if (id === 'SEAM_OVER_MOTION') {
        const consoleNoParts = line.startsWith('SEAM_OVER_MOTION: SKIP — no parts.json');
        if (entry.status === 'SKIP' && entry.reason === 'no-parts' && !consoleNoParts) {
          errs.push(`SEAM_OVER_MOTION: console "${line}" disagrees with SKIP (no-parts)`);
        } else if (consoleNoParts && !(entry.status === 'SKIP' && entry.reason === 'no-parts')) {
          errs.push(`SEAM_OVER_MOTION: console "${line}" says no-parts while bar_outcomes has ${JSON.stringify(entry)}`);
        } else if (entry.status === 'SKIP' && entry.reason === 'no-root-gate' && !line.startsWith('SEAM_OVER_MOTION: SKIP — ') && !line.includes('bar SKIP (no-root-gate)')) {
          errs.push(`SEAM_OVER_MOTION: console "${line}" lacks bar SKIP (no-root-gate)`);
        }
        continue;
      }
      if (id === 'seam') {
        const consoleSkip = line.startsWith('seam: SKIP — ');
        if ((entry.status === 'SKIP') !== consoleSkip) errs.push(`seam: console skip=${consoleSkip} vs outcome ${String(entry.status)}`);
        continue;
      }
      if (id === 'loop') {
        const consoleSkip = line.startsWith('loop: SKIP — ');
        if ((entry.status === 'SKIP') !== consoleSkip) errs.push(`loop: console skip=${consoleSkip} vs outcome ${String(entry.status)}`);
        continue;
      }
      if (id === 'gate') continue;
      const m = new RegExp(`^${id}: (PASS|FAIL|SKIP)\\b`).exec(line);
      if (m !== null && m[1] !== entry.status) errs.push(`${id}: console ${m[1]} vs outcome ${String(entry.status)}`);
    }
    return errs;
  };
  const nonRootWarnSample = motionSeamLines(motionSeamLine(
    [{ pair: 'upper|lower', a: 'upper', b: 'lower', declared: ['joint'] }],
    ['idle'],
    12,
    [{ pair: 'upper|lower', animation: 'idle', status: 'read', drawn: 5, banded: 5, opens: [2], px: [12], max_px: 12, under_floor: [] }],
  )).map(l => `  ${l}`).join('\n');
  const nonRootSampleFig: Record<string, unknown> = {
    bar_outcomes: { SEAM_OVER_MOTION: { status: 'SKIP', reason: 'no-root-gate' } },
  };
  const agreeIdle = consoleBarAgreementFaults(withIdle.out, withIdle.fig);
  const agreeNoIdle = consoleBarAgreementFaults(noIdle.out, noIdle.fig);
  const agreeNonRoot = consoleBarAgreementFaults(nonRootWarnSample, nonRootSampleFig);
  const plantDroppedNoParts = consoleBarAgreementFaults(
    withIdle.out.split('\n').filter(l => !l.startsWith('  LIMB_ONE_BONE: SKIP —')).join('\n'),
    withIdle.fig,
  );
  const plantWrongSeamMotionReason = withIdle.fig === null ? [] : consoleBarAgreementFaults(
    withIdle.out,
    { ...withIdle.fig, bar_outcomes: { ...(withIdle.fig.bar_outcomes as Record<string, unknown>), SEAM_OVER_MOTION: { status: 'SKIP', reason: 'no-root-gate' } } },
  );
  const plantMissingNoRootClause = consoleBarAgreementFaults(
    nonRootWarnSample.replace(', bar SKIP (no-root-gate)', ''),
    nonRootSampleFig,
  );
  say(
    'CK1679_CONSOLE_BARS_AND_BAR_OUTCOMES_AGREE_WITH_NO_PARTS_DENOMINATOR',
    agreeIdle.length === 0 && agreeNoIdle.length === 0 && agreeNonRoot.length === 0 &&
      plantDroppedNoParts.some(e => e.includes('LIMB_ONE_BONE: bar_outcomes no-parts not printed on console')) &&
      plantWrongSeamMotionReason.some(e => e.includes('SEAM_OVER_MOTION')) &&
      plantMissingNoRootClause.some(e => e.includes('lacks bar SKIP (no-root-gate)')),
    `idle faults ${agreeIdle.length}, no-idle faults ${agreeNoIdle.length}, non-root WARN faults ${agreeNonRoot.length}; plants caught: dropped LIMB_ONE_BONE=${plantDroppedNoParts.length > 0}, wrong SEAM_OVER_MOTION reason=${plantWrongSeamMotionReason.length > 0}, missing no-root-gate clause=${plantMissingNoRootClause.length > 0}`,
    'issue #1679 Bar 3: every no-parts SKIP in bar_outcomes prints on the console and counts in the summary denominator, JOINT_CONTACT stays report-only outside bar_outcomes, and non-root SEAM_OVER_MOTION diagnostics state bar SKIP (no-root-gate)',
  );

  const declaredNoIdleOut = join(noIdle.root, 'declared-loop-seam');
  const declaredNoIdle = runCli(['check', '--rig', join(noIdle.root, 'rig'), '--out', declaredNoIdleOut,
    '--loop-seam-bar', '255,0', '--loop-seam-cap', '2']);
  const noIdleRefusal = failLine(declaredNoIdle.out, 'CHECK_IDLE_PRESENT');
  say('CK1590_DECLARED_LOOP_SEAM_REQUIRES_AN_IDLE_WITH_POSITIVE_DURATION',
    declaredNoIdle.status === 1 && noIdleRefusal?.includes('--loop-seam-bar requires an idle with positive duration') === true &&
      !existsSync(join(declaredNoIdleOut, 'check.json')) && !existsSync(join(declaredNoIdleOut, 'idle_frames')),
    `exit ${declaredNoIdle.status}; ${noIdleRefusal?.trim() ?? 'no idle refusal'}`,
    'issue #1590: the same rig that completes an undeclared check with a loop skip refuses a declared seam bar before an idle take or a report.');

  const relocated = ['a', 'b'].map(home => {
    const cwd = join(dir, 'report-location', home);
    writeMergedCheckRig(join(cwd, 'rig'), { idle: false, plate: true });
    const run = spawnSync('bun', [join(ROOT, 'cli.ts'), 'check', '--rig', 'rig', '--out', 'check', '--no-extremes'], { cwd, encoding: 'utf8' });
    const path = join(cwd, 'check', 'check.json');
    return { status: run.status, report: existsSync(path) ? readFileSync(path) : null };
  });
  const [firstReport, secondReport] = relocated.map(run => run.report);
  const sameBytes = firstReport !== null && secondReport !== null && firstReport.equals(secondReport);
  say(
    'CK1492_CHECK_REPORT_BYTES_MATCH_ACROSS_WORKING_DIRECTORIES',
    relocated.every(run => run.status === 0) && sameBytes &&
      firstReport.includes('no parts.json: parts.json does not exist') && firstReport.includes('no idle: motion.json field'),
    `exits ${relocated.map(run => String(run.status)).join(', ')}; reports byte-identical: ${sameBytes}`,
    'the same merged rig checked with relative arguments from two separate homes must write identical reports, including both named SKIP reasons',
  );

  // The source line on the aligned pose: error pixels only where a colour edge is within the resamplers' reach.
  const painting = mergedStack({ plate: true });
  const aligned = sourceBounds(painting, painting);
  say(
    'CK58_THE_ALIGNED_POSE_AGAINST_ITS_OWN_PAINTING_ERRS_ONLY_WITHIN_THE_RESAMPLERS_REACH_OF_AN_EDGE',
    typeof withIdle.src?.error_px === 'number' && withIdle.src.error_px <= aligned.upper && withIdle.src.uncovered_error_px === 0 && withIdle.src.hole_count === 0 && withIdle.src.largest === null && withIdle.src.painting_px === `${MERGED_STAGE.w}x${MERGED_STAGE.h}`,
    `${lineOf(withIdle.out, SOURCE_LINE)}; ${aligned.upper} stage px lie within ${SOURCE_REACH} px of a colour edge (the most that can err), and the plate covers every pixel`,
    "the painting is the merged stack drawn by rectangles, so the only error the line may report is the render's own resampling, which reaches a few pixels from an edge; the plate at slot 0 covers the stage, so nothing is uncovered",
  );

  // One attachment moved in rig.json only, the painting not: the figure moves by at least the hand-counted strips.
  const MOVE = { slot: 'b_front', dx: -10 };
  const moved = merged('merged-moved', { idle: true, plate: true, move: MOVE }, painting);
  const movedBounds = sourceBounds(mergedStack({ plate: true, move: MOVE }), painting);
  const front = mergedCores({ plate: true }).find((c) => c.slot === MOVE.slot);
  const strips = 2 * Math.abs(MOVE.dx) * (front?.h ?? 0);
  say(
    'CK59_ONE_ATTACHMENT_MOVED_MOVES_THE_SOURCE_LINE_BY_AT_LEAST_THE_HAND_COUNTED_PIXELS_AND_DOES_NOT_FAIL',
    moved.status === 0 &&
      moved.fig?.PASS === true &&
      typeof moved.src?.error_px === 'number' &&
      typeof withIdle.src?.error_px === 'number' &&
      movedBounds.lower > 0 &&
      moved.src.error_px >= movedBounds.lower &&
      moved.src.error_px > withIdle.src.error_px &&
      Number(moved.src.mean_abs) > Number(withIdle.src.mean_abs) &&
      moved.src.uncovered_error_px === 0,
    `"${MOVE.slot}" ${MOVE.dx} px: error_px ${String(moved.src?.error_px)} (>= ${movedBounds.lower} drawn exactly and over ${ASSEMBLE_ERROR_LIMIT} off the painting, of the ${strips} px the two ${Math.abs(MOVE.dx)}-px strips change; aligned ${String(withIdle.src?.error_px)}), mean_abs ${String(moved.src?.mean_abs)} (aligned ${String(withIdle.src?.mean_abs)}); exit ${moved.status}, PASS ${String(moved.fig?.PASS)}`,
    "the line exists to see a pose that is not the painting; a part drawn 10 px off its place changes two strips of its core by more than 40, and every pixel of them out of the resamplers' reach must count — while a REPORTED line, which has no bar, must not turn the check red",
  );

  // Over no plate the strip the part left shows nothing: uncovered error pixels, one hole where the strip is.
  const bare = merged('merged-bare-moved', { idle: true, plate: false, move: MOVE });
  const barePainting = mergedStack({ plate: false });
  const bareBounds = sourceBounds(mergedStack({ plate: false, move: MOVE }), barePainting);
  const vacated = front === undefined ? null : { x: front.x + front.w + MOVE.dx, y: front.y, w: Math.abs(MOVE.dx), h: front.h };
  const box = /^(\d+),(\d+) (\d+)x(\d+)$/.exec(String((bare.src?.largest as { box?: string } | null)?.box ?? ''));
  const [bx, by, bw, bh] = box === null ? [0, 0, 0, 0] : box.slice(1).map(Number);
  const r = SOURCE_REACH;
  const holeAtStrip = vacated !== null && box !== null && bx >= vacated.x - r && by >= vacated.y - r && bx + bw <= vacated.x + vacated.w + r && by + bh <= vacated.y + vacated.h + r && bx <= vacated.x + r && by <= vacated.y + r && bx + bw >= vacated.x + vacated.w - r && by + bh >= vacated.y + vacated.h - r;
  say(
    'CK60_OVER_NO_PLATE_THE_STRIP_A_MOVED_PART_LEFT_IS_UNCOVERED_AND_ITS_HOLE_IS_THE_STRIP',
    bare.status === 0 && typeof bare.src?.uncovered_error_px === 'number' && bareBounds.lowerUncovered > 0 && bare.src.uncovered_error_px >= bareBounds.lowerUncovered && holeAtStrip,
    `uncovered_error_px ${String(bare.src?.uncovered_error_px)} (>= ${bareBounds.lowerUncovered} drawn exactly over nothing); largest hole ${JSON.stringify(bare.src?.largest ?? null)}, the vacated strip ${vacated === null ? 'none' : `${vacated.x},${vacated.y} ${vacated.w}x${vacated.h}`} (within ${r} px each edge: ${holeAtStrip})`,
    "the render carries no alpha, so coverage is read off a second still with every slot tinted black; where the moved part left nothing behind, that still shows the background and the pixel is uncovered — the class of defect RECOMPOSITE_HOLES names from parts.json, here found with no parts.json at all",
  );

  // A painting no rig_scale takes to the stage is refused, by name, before anything is built.
  const wrong = newRaster(MERGED_STAGE.w + 1, MERGED_STAGE.h);
  const sized = merged('merged-wrong-size', { idle: true, plate: true }, wrong);
  const sizeLine = failLine(sized.out, 'CHECK_SOURCE_SIZE');
  const stage = { x: 0, y: 0, width: 832, height: 1216 };
  const sizeCases: Array<[string, string | null]> = [
    ['the stage size', sourceSizeProblem(832, 1216, stage, null)],
    ['twice it, no scale known', sourceSizeProblem(1664, 2432, stage, null)],
    ['twice it at scale 0.5', sourceSizeProblem(1664, 2432, stage, 0.5)],
    ['twice it at scale 0.25', sourceSizeProblem(1664, 2432, stage, 0.25)],
    ['one column wider', sourceSizeProblem(833, 1216, stage, null)],
    ['a stage of 832.5 columns', sourceSizeProblem(832, 1216, { ...stage, width: 832.5 }, null)],
  ];
  const sizeWant = [null, null, null, 'x', 'x', 'x'];
  say(
    'CK61_A_PAINTING_NO_RIG_SCALE_TAKES_TO_THE_STAGE_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_BUILT',
    sized.status === 1 && sizeLine !== null && sizeLine.includes(`is ${MERGED_STAGE.w + 1}x${MERGED_STAGE.h}`) && !existsSync(join(sized.root, 'out', 'build')) && !existsSync(join(sized.root, 'out', 'check.json')) && sizeCases.every(([, got], i) => (got === null) === (sizeWant[i] === null)),
    `refused: ${sizeLine?.trim().replace(/^FAIL\s+/, '').slice(0, 160) ?? 'no CHECK_SOURCE_SIZE line'}…; build/ ${existsSync(join(sized.root, 'out', 'build')) ? 'WRITTEN' : 'not written'}; ${sizeCases.map(([l, got]) => `${l}: ${got === null ? 'accepted' : 'refused'}`).join(', ')}`,
    "assemble makes the rig canvas trunc(w * rig_scale) x trunc(h * rig_scale) and resamples the painting onto it, so a painting is this rig's exactly when one scale takes it there (the scale parts.json records, when it is read); the examples' paintings are twice their stage, so the same size alone would refuse every rig built at rig_scale 0.5",
  );

  // --source that is not a PNG, or not there.
  const junk = join(dir, 'merged-idle', 'junk.png');
  writeFileSync(junk, 'not a png');
  const notPng = refusals(() => readCheckInputs(join(dir, 'merged-idle', 'rig'), undefined, junk));
  const absent = refusals(() => readCheckInputs(join(dir, 'merged-idle', 'rig'), undefined, join(dir, 'merged-idle', 'absent.png')));
  say(
    'CK62_A_SOURCE_THAT_IS_NOT_A_PNG_OR_IS_NOT_THERE_IS_REFUSED_BY_NAME',
    codes(notPng) === `CHECK_SOURCE_PNG ${junk}` && codes(absent) === `CHECK_INPUT_PRESENT ${join(dir, 'merged-idle', 'absent.png')}`,
    `not a PNG: ${codes(notPng)}; absent: ${codes(absent)}`,
    'the painting is read before anything is built, and a file that is not one is named rather than crashing the run',
  );

  // parts.json is optional only where nothing says where it is.
  const mergedRig = join(dir, 'merged-idle', 'rig');
  const quiet = readCheckInputs(mergedRig);
  const namedMiss = refusals(() => readCheckInputs(mergedRig, mergedRig));
  const layout = join(dir, 'build-layout');
  writeCheckRig(layout);
  writeMergedCheckRig(join(layout, 'rig'), { idle: true, plate: true });
  const buildMiss = refusals(() => readCheckInputs(join(layout, 'rig')));
  say(
    'CK63_PARTS_JSON_IS_OPTIONAL_ONLY_WHERE_NO_FLAG_AND_NO_PARENT_SAYS_WHERE_IT_IS',
    quiet.parts === null &&
      (quiet.noParts ?? '').startsWith(NO_PARTS) &&
      codes(namedMiss) === `CHECK_INPUT_PRESENT ${join(mergedRig, 'parts.json')}` &&
      codes(buildMiss) === `CHECK_INPUT_PRESENT ${join(layout, 'rig', 'parts.json')}` &&
      (buildMiss?.problems[0].detail.includes(`so --parts ${layout} is the directory meant`) ?? false),
    `no --parts, none beside rig.json: parts ${quiet.parts === null ? 'null' : 'read'} ("${(quiet.noParts ?? '').slice(0, 40)}…"); --parts naming the same directory: ${codes(namedMiss)}; build's layout without --parts: ${codes(buildMiss)} — ${buildMiss?.problems[0].detail.slice(-90) ?? ''}`,
    "measuring without parts is for a rig that has none; a --parts that names a directory without parts.json, and build's layout (parts.json one directory above the rig) without --parts, are the two ways to leave real parts behind, and both are refused as they were, so the seam is never skipped over a parts.json sitting next door",
  );

  // An idle that is there must still be an idle.
  const badIdle = join(dir, 'bad-idle');
  writeMergedCheckRig(badIdle, { idle: true, plate: true });
  const mo = JSON.parse(readFileSync(join(badIdle, 'motion.json'), 'utf8')) as { animations: { idle: { duration: number } } };
  mo.animations.idle.duration = 0;
  writeFileSync(join(badIdle, 'motion.json'), JSON.stringify(mo));
  const zero = refusals(() => readCheckInputs(badIdle));
  say(
    'CK64_AN_IDLE_WITH_NO_POSITIVE_DURATION_IS_STILL_REFUSED_WHILE_AN_ABSENT_ONE_IS_SKIPPED',
    codes(zero) === `CHECK_IDLE_PRESENT ${join(badIdle, 'motion.json')} animation "idle" field "duration"` && quiet.idleDuration !== null && readCheckInputs(join(dir, 'merged-no-idle', 'rig')).idleDuration === null,
    `duration 0: ${codes(zero)}; with an idle: ${String(quiet.idleDuration)} s; with none: ${String(readCheckInputs(join(dir, 'merged-no-idle', 'rig')).idleDuration)}`,
    'an absent idle is a rig with nothing to loop, which the card asks check to measure around; an idle of no length is a malformed one, refused as before (this refusal had no planted input until now)',
  );

  // The measure itself on a hand-built frame pair: scale 1, the stage one pixel inside the frame, so the warp is a copy.
  const vp = { x: -1, y: -1, width: 6, height: 4, scale: 1, pixelWidth: 6, pixelHeight: 4 };
  const bg: [number, number, number, number] = [232, 232, 232, 255];
  const open = newRaster(6, 4);
  const black = newRaster(6, 4);
  for (let p = 0; p < 24; p++) {
    open.data.set(bg, p * 4);
    black.data.set(bg, p * 4);
  }
  // Stage (u, v) is frame (u + 1, v + 1): (0,0) (1,0) (1,1) opaque (10,20,30); (2,1) opaque (250,250,250); (2,0) (100,100,100) at alpha 1/2; the rest nothing.
  const put = (u: number, v: number, o: readonly number[], k: number): void => {
    const p = ((v + 1) * 6 + u + 1) * 4;
    open.data.set([o[0], o[1], o[2], 255], p);
    black.data.set([k, k, k, 255], p);
  };
  for (const [u, v] of [[0, 0], [1, 0], [1, 1]]) put(u, v, [10, 20, 30], 0);
  put(2, 1, [250, 250, 250], 0);
  put(2, 0, [166, 166, 166], 116);
  const src = rgba(4, 2, [[10, 20, 30, 255], [60, 20, 30, 255], [100, 100, 100, 255], [255, 255, 255, 255], [200, 200, 200, 255], [10, 20, 30, 255], [250, 250, 250, 255], [250, 250, 250, 255]]);
  const hand = sourceFigures(open, black, vp, bg, { x: 0, y: 0, width: 4, height: 2 }, src);
  // By hand: (1,0) |d| (50,0,0), mean 50/3, error, covered; (2,0) drawn 166 + 23 * 116/232 = 177.5 -> 178, |d| 78, error,
  // alpha 255 * (1 - 116/232) = 127.5 -> 128, not above 128: uncovered; (0,1) nothing -> 255 against 200, |d| 55, error,
  // uncovered; (3,1) 255 against 250, |d| 5, within; the rest 0. Holes: (2,0) and (0,1), not 8-adjacent.
  const wantMean = (50 / 3 + 78 + 55 + 5) / 8;
  const offGrid = refusals(() => sourceFigures(newRaster(5, 4), black, vp, bg, { x: 0, y: 0, width: 4, height: 2 }, src));
  const noGround = refusals(() => sourceFigures(open, black, vp, [232, 0, 232, 255], { x: 0, y: 0, width: 4, height: 2 }, src));
  say(
    'CK65_THE_SOURCE_FIGURES_ARE_ASSEMBLES_ON_A_HAND_BUILT_FRAME_PAIR_ALPHA_128_UNCOVERED',
    Math.abs(hand.meanAbs - wantMean) < 1e-12 && hand.within === 5 / 8 && hand.errorPx === 3 && hand.uncoveredErrorPx === 2 && hand.holeCount === 2 && hand.holes[0].x === 2 && hand.holes[0].y === 0 && codes(offGrid).startsWith('CHECK_SOURCE_GRID the setup-pose frame') && codes(noGround) === 'CHECK_SOURCE_GRID the render background',
    `mean ${hand.meanAbs} (hand ${wantMean}), within ${hand.within}, error ${hand.errorPx}, uncovered ${hand.uncoveredErrorPx}, holes ${hand.holeCount} (first at ${hand.holes[0]?.x},${hand.holes[0]?.y}); a 5x4 frame on a 6x4 grid: ${codes(offGrid)}; a background with a zero channel: ${codes(noGround)}`,
    "assemble's figures come from its own measureRecomposite here, so what is held is what stands in for its inputs: the pose over white is open + (255 - bg) black / bg, and the alpha 255 (1 - black / bg) — at exactly 128 a pixel is uncovered, as assemble's \"alpha above 128\" reads it",
  );

  const tinted = blackRig({ name: 'r', slots: [{ name: 'a', bone: 'root', attachment: 'a' }, { name: 'b', bone: 'root', attachment: 'b', color: 'ff804080', dark: '102030' }], skins: { default: {} } });
  say(
    'CK66_THE_BLACK_STILL_TINTS_EVERY_SLOT_BLACK_AND_KEEPS_ITS_ALPHA_AND_NOTHING_ELSE',
    JSON.stringify(tinted) === JSON.stringify({ name: 'r', slots: [{ name: 'a', bone: 'root', attachment: 'a', color: '000000ff' }, { name: 'b', bone: 'root', attachment: 'b', color: '00000080', dark: '000000' }], skins: { default: {} } }),
    JSON.stringify(tinted.slots),
    'a slot left untinted would draw its colour into the coverage still and read as more transparent than it is; a slot made opaque would read as more covered',
  );

  const defaultSummary = summaryOf(defaultRun.out);
  say(
    'CK67_THE_DEFAULT_RUN_COUNTS_ITS_BARS_AND_WRITES_NO_KEY_IT_DID_NOT_WRITE_BEFORE',
    defaultRun.status === 0 && defaultSummary.startsWith('check: PASS; 5 of ') &&
      summaryMatchesBarOutcomes(defaultSummary, defaultFig) && !defaultRun.out.includes(`${SOURCE_LINE}:`),
    `"${defaultSummary}"; ${SOURCE_LINE} printed: ${defaultRun.out.includes(`${SOURCE_LINE}:`)}`,
    'The gate, loop, seam, torso breath and idle folds measure on this two-part fixture. CK01 checks the report keys and the closed outcome map.',
  );
  const droppedSkip = defaultSummary.replace(', SEAM_OVER_RANGE', '');
  say(
    'CK1687_RIG_SUMMARY_MATCHES_WRITTEN_BAR_OUTCOMES',
    defaultRun.status === 0 && checkBarIs(defaultFig, 'SEAM_OVER_RANGE', 'no-joint-range') &&
      summaryMatchesBarOutcomes(defaultSummary, defaultFig) && droppedSkip !== defaultSummary &&
      !summaryMatchesBarOutcomes(droppedSkip, defaultFig),
    `"${defaultSummary}"; deleting SEAM_OVER_RANGE with the same totals rejected: ${!summaryMatchesBarOutcomes(droppedSkip, defaultFig)}`,
    'The rig check names every skipped bar in the written report, including the absent joint range. Deleting that name while keeping the counts fails the comparison.',
  );
}

/**
 * `check --requirements` end to end (issue #93), through the installed rig-c, on the probe rig
 * fixtures/reqrig.ts writes and on the check fixture's mesh. Every expectation is the hand value its
 * fixture's header derives; the run is the instrument, not the source.
 */
function runRequirementCases(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  type Run = { status: number; text: string; rig: string; outDir: string; fig: Record<string, unknown> | null };
  const run = (label: string, body: Record<string, unknown> | null, rigWriter: (d: string) => void = writeReqRig): Run => {
    const root = join(dir, `req-${label}`);
    const rig = join(root, 'rig');
    rigWriter(rig);
    const args = ['check', '--rig', rig, '--out', join(root, 'out')];
    if (body !== null) {
      writeRequirements(join(root, 'req.json'), body);
      args.push('--requirements', join(root, 'req.json'));
    }
    const r = runCli(args);
    return { status: r.status, text: r.out, rig, outDir: join(root, 'out'), fig: readJsonFile(join(root, 'out', 'check.json')) };
  };
  const block = (r: Run): { fps?: number; summary?: Record<string, unknown>; lines?: Record<string, Record<string, unknown>> } => (r.fig?.requirements ?? {}) as { fps?: number; summary?: Record<string, unknown>; lines?: Record<string, Record<string, unknown>> };
  const line = (r: Run, name: string): Record<string, unknown> => block(r).lines?.[name] ?? {};
  const printed = (r: Run, name: string): string => r.text.split('\n').find((l) => l.startsWith(`  ${name}: `))?.trim() ?? `no ${name} line`;
  const close = (v: unknown, want: number, tol: number): boolean => typeof v === 'number' && Math.abs(v - want) <= tol;
  const finalLine = (r: Run): string => r.text.split('\n').find((l) => l.startsWith('check: '))?.trim() ?? 'no check: line';
  const grip = { bone: 'grip', point: 'origin' };
  const vane = { kind: 'follow', constraint: 'vane_ik', constraint_type: 'ik', bone: 'vane', property: 'rotate', fraction: VANE_MIX, tolerance: 0.001, least_drive: 1 };

  const pos = {
    targets: [{ bone: 'grip', animation: 'reach', keys: [{ t: 0, at: stageOf(REACH_FROM, SHOULDER.y) }, { t: 1, at: stageOf(REACH_TO, SHOULDER.y) }] }],
    requirements: [
      { name: 'HAND_ON_GRIP', kind: 'contact', animation: 'reach', bone: 'lower', point: 'tip', target: grip, within_px: 0.01 },
      { name: 'POINTER_AIMS', kind: 'aim', animation: 'reach', bone: 'pointer', target: { bone: 'far', point: 'origin' }, within_degrees: 0.01 },
      { name: 'VANE_HALF', animation: 'reach', ...vane },
      { name: 'SWING_RANGE', kind: 'range', animation: 'reach', bone: 'swing', lo_degrees: -30, hi_degrees: 30 },
      { name: 'RIDER_HALF', kind: 'follow', animation: 'reach', constraint: 'ride_tf', constraint_type: 'transform', bone: 'rider', property: 'translate', fraction: RIDE_MIX, tolerance: 0.001, least_drive: 1 },
    ],
  };
  const green = run('pos', pos);
  const keys = green.fig === null ? [] : Object.keys(green.fig);
  const outputs = ['as-declared/reach/frames.json', 'released/VANE_HALF/frames.json', 'full/VANE_HALF/frames.json', 'released/RIDER_HALF/frames.json', 'full/RIDER_HALF/frames.json'];
  const missing = outputs.filter((o) => !existsSync(join(green.outDir, 'requirements', o)));
  const geoAt = join(green.outDir, 'requirements', 'as-declared', 'reach');
  const geoSet = existsSync(join(geoAt, 'frames.json')) ? readFrameSet(geoAt) : null;
  const summary = block(green).summary ?? {};
  say(
    'CK68_DECLARED_REQUIREMENTS_ON_A_COMPOSED_RIG_PASS_AND_EVERY_OUTPUT_SITS_WHERE_IT_IS_SAID_TO',
    green.status === 0 &&
      finalLine(green).startsWith('check: PASS') &&
      keys.slice(-2).join(',') === 'requirements,PASS' &&
      block(green).fps === REQ_FPS &&
      Object.keys(block(green).lines ?? {}).join(',') === pos.requirements.map((r) => r.name).join(',') &&
      Object.values(block(green).lines ?? {}).every((l) => l.status === 'PASS') &&
      missing.length === 0 &&
      geoSet !== null &&
      geoSet.fps === REQ_FPS &&
      geoSet.written === 5 &&
      existsSync(join(geoSet.dir, GEOMETRY_FILE)) &&
      !existsSync(join(green.outDir, '_requirements')) &&
      summary.declared === 5 &&
      JSON.stringify(summary.not_declared) === '["stretch","seam"]' &&
      green.text.includes('  requirements: 5 declared — 5 measured (5 PASS, 0 FAIL), 0 NOT MEASURABLE; not declared: stretch, seam'),
    `exit ${green.status}; "${finalLine(green)}"; check.json ends ${keys.slice(-2).join(', ')}; lines ${Object.entries(block(green).lines ?? {}).map(([n, l]) => `${n} ${String(l.status)}`).join(', ')}; missing outputs: ${missing.join(', ') || 'none'}; as-declared reach: ${geoSet === null ? 'absent' : `${geoSet.written} frame(s) at ${geoSet.fps} fps`}; scratch ${existsSync(join(green.outDir, '_requirements')) ? 'LEFT' : 'removed'}`,
    'the positive control: a rig a consumer composed (no parts.json, no idle) with three ik constraints and a transform, five requirements of four kinds; one render of the named animation at the file\'s fps (1 s at 4 fps is 5 frames), two more per follow, and the summary names the kind not declared — never as a pass',
  );

  const hand = line(green, 'HAND_ON_GRIP');
  const aim = line(green, 'POINTER_AIMS');
  say(
    'CK69_A_TWO_BONE_IK_THAT_REACHES_ITS_SCENE_TARGET_HOLDS_ITS_CONTACT_AND_AN_AIM_ONLY_BONE_IS_NOT_JUDGED_ON_DISTANCE',
    hand.status === 'PASS' && close(hand.largest_px, 0, 1e-4) && hand.frames === 5 && aim.status === 'PASS' && close(aim.largest_degrees, 0, 1e-4) && !('largest_px' in aim) && !printed(green, 'POINTER_AIMS').includes(' px'),
    `${printed(green, 'HAND_ON_GRIP')} | ${printed(green, 'POINTER_AIMS')}`,
    `the grip placed from world x ${REACH_FROM} to ${REACH_TO} on the shoulder's row is always within the ${UPPER_LEN} + ${LOWER_LEN} chain, so the solved tip is on it (0 by hand); the pointer turns to its target ${FAR_ABOVE} above and is ${FAR_ABOVE - POINTER_LEN} short of it by construction — an aim is an angle, and no distance is a figure of its line`,
  );

  const vh = line(green, 'VANE_HALF');
  const rh = line(green, 'RIDER_HALF');
  say(
    'CK70_A_FOLLOW_AT_MIX_HALF_MEASURES_HALF_ON_AN_IK_AND_ON_A_TRANSFORM',
    vh.status === 'PASS' &&
      close(vh.fraction_measured, VANE_MIX, 1e-6) &&
      vh.frames_counted === 5 &&
      close(vh.largest_drive_degrees, LURE_ANGLE, 1e-4) &&
      rh.status === 'PASS' &&
      close(rh.fraction_measured, RIDE_MIX, 1e-6) &&
      close(rh.largest_drive_px, DRIVER_AT.x + DRIVER_SLIDE - RIDER_AT.x, 1e-4) &&
      rh.largest_drive_at === 'frame 2 (t = 0.5s)',
    `${printed(green, 'VANE_HALF')} | ${printed(green, 'RIDER_HALF')}`,
    `the vane's lure is ${LURE_ANGLE} degrees off its rest axis, so released it rests at 0, full it turns ${LURE_ANGLE}, and at mix ${VANE_MIX} it turns half: F = ${VANE_MIX}; the rider is pulled toward the driver's x, ${DRIVER_AT.x - RIDER_AT.x} away at rest and ${DRIVER_AT.x + DRIVER_SLIDE - RIDER_AT.x} at t = 0.5 s where the driver has slid ${DRIVER_SLIDE}, and a transform mix blends linearly, so F = ${RIDE_MIX}`,
  );

  const neg = {
    targets: [{ bone: 'grip', animation: 'overreach', keys: [{ t: 0, at: stageOf(OVERREACH_FROM, SHOULDER.y) }, { t: 1, at: stageOf(OVERREACH_TO, SHOULDER.y) }] }],
    requirements: [
      { name: 'HAND_ON_GRIP', kind: 'contact', animation: 'overreach', bone: 'lower', point: 'tip', target: grip, within_px: 0.01 },
      { name: 'VANE_KEYED', animation: 'sweep', ...vane, tolerance: 0.05 },
      { name: 'SWING_RANGE', kind: 'range', animation: 'sweep', bone: 'swing', lo_degrees: -30, hi_degrees: 30 },
    ],
  };
  const red = run('neg', neg);
  const short = line(red, 'HAND_ON_GRIP');
  const shortFail = failLine(red.text, 'CHECK_REQUIREMENT_MET: requirement "HAND_ON_GRIP"');
  const redStatuses = checkRequirementStatuses(red.fig);
  const gap = OVERREACH_TO - (UPPER_LEN + LOWER_LEN);
  say(
    'CK71_A_CHAIN_TOO_SHORT_FAILS_ITS_CONTACT_NAMING_THE_DISTANCE_AND_THE_FRAME',
    red.status === 1 && red.fig?.PASS === false && checkOutcomeFaults(red.fig).length === 0 && failedCheckBars(red.fig).length === 0 &&
      redStatuses.HAND_ON_GRIP === 'FAIL' && redStatuses.VANE_KEYED === 'FAIL' &&
      requirementsNotPass(red.fig).includes('HAND_ON_GRIP') &&
      short.status === 'FAIL' && close(short.largest_px, gap, 1e-4) && short.at === 'frame 4 (t = 1s)' && shortFail !== null && shortFail.includes(`largest distance ${String(short.largest_px)} px at frame 4 (t = 1s)`) && shortFail.includes('<= 0.01 px is required'),
    `${printed(red, 'HAND_ON_GRIP')} | ${shortFail?.trim() ?? 'no FAIL line'}`,
    `the grip slides from world x ${OVERREACH_FROM} to ${OVERREACH_TO}; the straightened chain reaches ${UPPER_LEN + LOWER_LEN}, so the last frame is ${gap} px short by hand, and the line names that frame — an IK at mix 1 that cannot reach is the defect #87's contact exists for, which the gate does not score`,
  );

  const vk = line(red, 'VANE_KEYED');
  const keyedF = (0 + 0.5 + 1 + 1 + 1) / 5;
  say(
    'CK72_THE_SAME_FOLLOW_WITH_ITS_MIX_KEYED_0_TO_1_MEASURES_WHAT_THE_KEYS_MAKE_IT_AND_FAILS_A_DECLARED_HALF',
    vk.status === 'FAIL' &&
      close(vk.fraction_measured, keyedF, 1e-6) &&
      close(vk.largest_residual_degrees, keyedF * LURE_ANGLE, 1e-4) &&
      vk.largest_residual_at === 'frame 0 (t = 0s)' &&
      (failLine(red.text, 'CHECK_REQUIREMENT_MET: requirement "VANE_KEYED"')?.includes(`measured fraction ${String(vk.fraction_measured)} over 5 frame(s)`) ?? false),
    printed(red, 'VANE_KEYED'),
    `sweep keys vane_ik's mix 0, 1, 1 at t = 0, 0.5, 1: at ${REQ_FPS} fps the frames take 0, 0.5, 1, 1, 1 of the same ${LURE_ANGLE}-degree drive, so F = 3.5 / 5 = ${keyedF} by hand and the frame furthest from that share is frame 0, ${keyedF * LURE_ANGLE} degrees off it — the realised follow, not the number written in mix (#87)`,
  );

  const rigAfter = listing(red.rig);
  const fresh = join(dir, 'req-fresh');
  writeReqRig(fresh);
  const door = String(vk.released_copy ?? '');
  const rideDoor = String(rh.released_copy ?? '');
  say(
    'CK73_THE_RELEASED_COPY_TAKES_RIGC_S_CONSUMER_DRIVEN_DOOR_ON_THE_COPY_ONLY_AND_THE_RIG_UNDER_TEST_IS_NOT_ALTERED',
    door.startsWith('A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT refused the released copy') &&
      door.includes('invariants.consumerDrivenMix') &&
      rideDoor.startsWith('A48_TRANSFORM_CONSTRAINT_NOT_MUTED_THROUGHOUT refused the released copy') &&
      String(vh.released_copy).startsWith('built as forced') &&
      rigAfter.join('|') === listing(fresh).join('|') &&
      !readFileSync(join(red.rig, 'rig.json'), 'utf8').includes('consumerDrivenMix'),
    `VANE_KEYED: ${door}; RIDER_HALF: ${rideDoor}; VANE_HALF (sweep keys the mix above 0 elsewhere): ${String(vh.released_copy)}; --rig after the run ${rigAfter.join('|') === listing(fresh).join('|') ? 'is byte for byte a fresh fixture' : 'DIFFERS from a fresh fixture'}`,
    "the released pose is muted throughout when no other animation keys that mix, and rig-c's A47 (ik) or A48 (transform) refuses it; its own door, invariants.consumerDrivenMix, is written into the throwaway copy and nowhere else, and where another animation keeps the constraint live rigc refuses nothing and no declaration is written",
  );

  const sr = line(red, 'SWING_RANGE');
  const gr = line(green, 'SWING_RANGE');
  say(
    'CK74_A_RANGE_HOLDS_AND_ONE_KEY_BREAKS_IT',
    gr.status === 'PASS' && close(gr.greatest_degrees, SWING_PEAK, 1e-4) && gr.greatest_at === 'frame 2 (t = 0.5s)' && close(gr.least_degrees, 0, 1e-4) && sr.status === 'FAIL' && close(sr.greatest_degrees, SWING_BROKEN, 1e-4) && sr.greatest_at === 'frame 2 (t = 0.5s)',
    `${printed(green, 'SWING_RANGE')} | ${printed(red, 'SWING_RANGE')}`,
    `swing is keyed 0, ${SWING_PEAK}, 0 on reach and 0, ${SWING_BROKEN}, 0 on sweep — one key apart — against [-30, 30]: the peak frame is t = 0.5 s, frame 2 at ${REQ_FPS} fps`,
  );

  const nm = run('nm', {
    targets: [{ bone: 'lure', animation: 'still', at: stageOf(VANE_AT.x + 10, VANE_AT.y) }],
    requirements: [
      { name: 'VANE_STILL', animation: 'still', ...vane },
      { name: 'STUB_TIP', kind: 'contact', animation: 'still', bone: 'stub', point: 'tip', target: { stage: [32, 9] }, within_px: 1 },
    ],
  });
  const vs = line(nm, 'VANE_STILL');
  say(
    'CK75_A_FOLLOW_WHOSE_TARGET_ASKS_NOTHING_AND_A_TIP_ON_A_ZERO_LENGTH_BONE_ARE_NOT_MEASURABLE_AND_THE_RUN_IS_NOT_PASS',
    nm.status === 1 &&
      vs.status === 'NOT MEASURABLE' &&
      checkOutcomeFaults(nm.fig).length === 0 && failedCheckBars(nm.fig).length === 0 &&
      JSON.stringify(checkRequirementStatuses(nm.fig)) === '{"VANE_STILL":"NOT MEASURABLE","STUB_TIP":"NOT MEASURABLE"}' &&
      requirementsNotPass(nm.fig ?? {}).join(',') === 'VANE_STILL,STUB_TIP' &&
      close(vs.largest_drive_degrees, 0, 1e-6) &&
      line(nm, 'STUB_TIP').status === 'NOT MEASURABLE' &&
      finalLine(nm).startsWith('check: FAIL — 0 bar(s) not met, 2 declared requirement(s) not PASS') &&
      nm.text.includes('  requirements: 2 declared — 0 measured (0 PASS, 0 FAIL), 2 NOT MEASURABLE; not declared: aim, range, stretch, seam') &&
      failLine(nm.text, 'CHECK_REQUIREMENT_MEASURABLE: requirement "VANE_STILL"') !== null &&
      nm.fig?.PASS === false,
    `exit ${nm.status}; ${printed(nm, 'VANE_STILL').slice(0, 200)}… | ${printed(nm, 'STUB_TIP')} | "${finalLine(nm)}"`,
    "the lure is placed on the vane's own axis, so the ik asks a rotation of 0 on every frame (by hand) and no frame reaches the declared least drive; the stub has length 0, so it has no tip — neither is a pass, and with every bar this rig has green the two alone keep the run from PASS (#87: a declared requirement that was not measured is not green)",
  );

  const unknown = run('unknown', { requirements: [{ name: 'HAND', kind: 'contact', animation: 'reach', bone: 'hand', point: 'tip', target: grip, within_px: 1 }] });
  say(
    'CK76_AN_UNRESOLVED_NAME_IS_REFUSED_BEFORE_ANYTHING_IS_BUILT',
    unknown.status === 1 && failLine(unknown.text, 'REQUIREMENTS_RESOLVES: requirement "HAND" (contact)') !== null && !existsSync(join(unknown.outDir, 'build')) && unknown.fig === null && !unknown.text.includes('gate rig-play'),
    `exit ${unknown.status}; ${failLine(unknown.text, 'REQUIREMENTS_RESOLVES')?.trim() ?? 'no REQUIREMENTS_RESOLVES line'}; build/ ${existsSync(join(unknown.outDir, 'build')) ? 'WRITTEN' : 'not written'}`,
    'a bone the rig does not declare is refused by name with the ones it does, before rigc builds anything — a requirement on a name that misses would otherwise be measured on nothing',
  );

  const mesh = (d: string): void => writeCheckRig(d, { stretchMesh: 8 });
  const stretchRun = run('stretch', { fps: 12, requirements: [{ name: 'BACK_TIGHT', kind: 'stretch', animation: 'idle', slot: 'back', attachment: 'back', within_ratio: 1.05 }, { name: 'BACK_LOOSE', kind: 'stretch', animation: 'idle', slot: 'back', attachment: 'back', within_ratio: 1.2 }] }, mesh);
  const tight = line(stretchRun, 'BACK_TIGHT');
  const loose = line(stretchRun, 'BACK_LOOSE');
  const idleStretch = (stretchRun.fig?.TEXTURE_STRETCH ?? {}) as Record<string, unknown>;
  say(
    'CK77_A_STRETCH_BAR_TIGHTER_THAN_THE_IDLE_S_FIGURE_FAILS_AND_A_LOOSER_ONE_PASSES',
    stretchRun.status === 1 &&
      tight.status === 'FAIL' &&
      loose.status === 'PASS' &&
      close(tight.severity, (80 + 8) / 80, 1e-4) &&
      tight.at === 'frame 6 (t = 0.5s)' &&
      close(idleStretch.severity, Number(tight.severity), 0.0005) &&
      finalLine(stretchRun).startsWith('check: FAIL — 0 bar(s) not met, 1 declared requirement(s) not PASS'),
    `${printed(stretchRun, 'BACK_TIGHT')} | ${printed(stretchRun, 'BACK_LOOSE')} | TEXTURE_STRETCH severity ${String(idleStretch.severity)}; "${finalLine(stretchRun)}"`,
    "the check fixture's mesh hem moves down 8 at t = 0.5 s, so its vertical edges are (80 + 8) / 80 = 1.1 their rest length (fixtures/checkrig.ts); the requirement reads TEXTURE_STRETCH's own measure for that one mesh, so its figure is the idle's line's — held to 1.05 it fails, to 1.2 it passes, and the fixed ceiling the idle line holds is untouched",
  );

  // Issue #321: the stretch requirement's line names the worst edge's bones as CHECK_TEXTURE_STRETCH does (#314), with
  // the one function, edgeBonesText, read here off the very rig.json and motion.json the run was given.
  const rigOf = (r: Run, f: string): Record<string, unknown> => JSON.parse(readFileSync(join(r.rig, f), 'utf8')) as Record<string, unknown>;
  const worstEdge = (l: Record<string, unknown>): number[] => (/edge (\d+)-(\d+)/.exec(String(l.worst)) ?? []).slice(1).map(Number);
  const tightEdge = worstEdge(tight);
  const tightHeld = tightEdge.length === 2 ? edgeBonesText(rigOf(stretchRun, 'rig.json'), rigOf(stretchRun, 'motion.json'), 'back', 'back', tightEdge) : 'no edge read off the worst text';
  // By hand from fixtures/checkrig.ts: the top two corners (0, 1) weighted wholly to "yoke", the bottom two (2, 3) to
  // "hem"; the idle keys hem_ctl's translatey only, so no rotate-keyed chain is there for a bone to hang on.
  const handHeld = (e: readonly number[]): string => `vertex ${e[0]} is weighted to "${e[0] < 2 ? 'yoke' : 'hem'}" 1 and vertex ${e[1]} to "${e[1] < 2 ? 'yoke' : 'hem'}" 1; none of these bones hangs on a chain of the idle`;
  say(
    'CK262_A_STRETCH_REQUIREMENT_NAMES_THE_WORST_EDGE_S_BONES_WITH_TEXTURE_STRETCH_S_OWN_FUNCTION_ON_THE_FAIL_AND_THE_PASS',
    tightEdge.length === 2 &&
      tight.held_by === tightHeld &&
      tight.held_by === handHeld(tightEdge) &&
      worstEdge(loose).join('-') === tightEdge.join('-') &&
      loose.held_by === tight.held_by &&
      Object.keys(tight).indexOf('held_by') === Object.keys(tight).indexOf('worst') + 1 &&
      printed(stretchRun, 'BACK_TIGHT').includes(`worst ${String(tight.worst)}; held_by ${tightHeld}; at `) &&
      failLine(stretchRun.text, 'CHECK_REQUIREMENT_MET: requirement "BACK_TIGHT"')?.includes(`; ${tightHeld}; `) === true,
    `edge ${tightEdge.join('-')}: held_by ${JSON.stringify(tight.held_by)}; edgeBonesText on the run's rig ${JSON.stringify(tightHeld)}; the PASS line's ${JSON.stringify(loose.held_by)}; printed: ${printed(stretchRun, 'BACK_TIGHT').slice(0, 320)}`,
    "the consumer met a stretch requirement's line with a triangle number only and wrote a script to find which bones held it; the line now carries what CHECK_TEXTURE_STRETCH carries since #314, built by edgeBonesText itself (handed to stretchRequirementLine, so the two cannot drift), on a PASS as on a FAIL, and the FAIL's problem quotes it",
  );

  const plain = run('plain', null);
  const empty = run('empty', { requirements: [] });
  // Each run has its own directory, which the SKIP reasons name; both sides are read with it written <rig> and <out>,
  // and the run's own root, where its req.json is — check.json's requirements.file records the path as typed (issue #556) — <run>.
  const paths = (r: Run, t: string): string => t.split(r.outDir).join('<out>').split(r.rig).join('<rig>').split(dirname(r.rig)).join('<run>');
  const stripBlock = (r: Run): string => paths(r, `${JSON.stringify(Object.fromEntries(Object.entries(r.fig ?? {}).filter(([k]) => k !== 'requirements')), null, 1)}\n`);
  const plainCheck = existsSync(join(plain.outDir, 'check.json')) ? paths(plain, readFileSync(join(plain.outDir, 'check.json'), 'utf8')) : '';
  const norm = (r: Run): string[] => paths(r, r.text).split('\n');
  const extra = norm(empty).filter((l) => !norm(plain).includes(l));
  say(
    'CK78_WITHOUT_THE_FLAG_NOTHING_MOVES_AND_AN_EMPTY_FILE_MOVES_ONLY_ITS_BLOCK_ITS_SUMMARY_AND_ITS_DIRECTORY',
    plain.status === 0 &&
      !('requirements' in (plain.fig ?? {})) &&
      !existsSync(join(plain.outDir, 'requirements')) &&
      // Issue #942: boundary_colour's SKIP tells the reader where the check would be declared.
      // Issue #1314: behind seams adds its undeclared SKIP. Each prints once; no other line mentions requirements.
      plain.text.split('\n').filter((l) => l.includes(`${BOUNDARY_COLOUR_LINE}: SKIP — ${UNDECLARED_BOUNDARY_COLOUR_REASON}`)).length === 1 &&
      plain.text.split('\n').filter((l) => l.includes(`${BEHIND_SEAM_LINE}: SKIP — ${UNDECLARED_BEHIND_SEAM_REASON}`)).length === 1 &&
      !plain.text.split('\n').filter((l) => !l.includes(`${BOUNDARY_COLOUR_LINE}: SKIP`) && !l.includes(`${BEHIND_SEAM_LINE}: SKIP — ${UNDECLARED_BEHIND_SEAM_REASON}`)).join('\n').includes('requirements') &&
      empty.status === 0 &&
      'requirements' in (empty.fig ?? {}) &&
      stripBlock(empty) === plainCheck &&
      extra.length === 2 &&
      extra[0] === `  requirements: 0 declared — 0 measured (0 PASS, 0 FAIL), 0 NOT MEASURABLE; not declared: ${REQUIREMENT_KINDS.join(', ')}` &&
      extra[1].includes(', <out>/requirements/'),
    `no flag: exit ${plain.status}, check.json keys end ${Object.keys(plain.fig ?? {}).slice(-2).join(', ')}, requirements/ ${existsSync(join(plain.outDir, 'requirements')) ? 'WRITTEN' : 'absent'}; an empty file: check.json less its block ${stripBlock(empty) === plainCheck ? 'is' : 'is NOT'} the plain one byte for byte (each run's own directory read as <rig>, <out>), ${extra.length} line(s) not printed by the plain run: ${extra.map((l) => l.trim().slice(0, 90)).join(' | ')}`,
    'without --requirements nothing is read, written or printed for it (the chain suite holds both examples\' expected/check.json, CH04); the planted negative is the smallest run that moves anything — an empty file, which declares nothing, adds its block, its summary (every kind not declared, never a pass) and its directory, and nothing else moves',
  );

  const again = run('pos-again', pos);
  const sameFiles = ['check.json', 'requirements/as-declared/reach/frames.json'].filter((f) => existsSync(join(green.outDir, f)) && existsSync(join(again.outDir, f)) && paths(green, readFileSync(join(green.outDir, f), 'utf8')) === paths(again, readFileSync(join(again.outDir, f), 'utf8')));
  const geoA = geoSet === null ? null : join(geoSet.dir, GEOMETRY_FILE);
  const geoB = geoSet === null ? null : join(again.outDir, 'requirements', 'as-declared', 'reach', relative(geoAt, geoSet.dir), GEOMETRY_FILE);
  const geoSame = geoA !== null && geoB !== null && existsSync(geoB) && Buffer.compare(readFileSync(geoA), readFileSync(geoB)) === 0;
  say(
    'CK79_TWO_RUNS_WITH_REQUIREMENTS_WRITE_THE_SAME_BYTES',
    again.status === 0 && sameFiles.length === 2 && geoSame,
    `${sameFiles.length} of 2 files (each run's own directory read as <rig>, <out>, <run>) and the as-declared geometry.json ${geoSame ? 'byte-identical' : 'DIFFER'}`,
    'determinism is a contract: the copies, their renders and the lines are a function of the rig and the file',
  );

  // A composed rig: character a_'s two-bone ik reaches for character b_'s bone (fixtures/reqrig.ts, writeComposedRig).
  const across = { requirements: [{ name: 'A_HOLDS_B', kind: 'contact', animation: 'greet', bone: 'a_lower', point: 'tip', target: { bone: 'b_hand', point: 'origin' }, within_px: 0.01 }] };
  const reachable = run('composed-3', across, (d) => writeComposedRig(d, 3));
  const beyond = run('composed-10', across, (d) => writeComposedRig(d, 10));
  const holds = line(reachable, 'A_HOLDS_B');
  const misses = line(beyond, 'A_HOLDS_B');
  const reach = UPPER_LEN + LOWER_LEN;
  const missBy = COMPOSED_HAND_X - COMPOSED_SHOULDER.x + 10 - reach;
  say(
    'CK80_ONE_CHARACTER_S_IK_ON_ANOTHER_CHARACTER_S_BONE_HOLDS_ITS_CONTACT_IN_A_COMPOSED_RIG',
    reachable.status === 0 && holds.status === 'PASS' && close(holds.largest_px, 0, 1e-4) && holds.frames === 5 && reachable.fig?.PASS === true,
    printed(reachable, 'A_HOLDS_B'),
    `b_hand starts ${COMPOSED_HAND_X - COMPOSED_SHOULDER.x} from a_'s shoulder and B slides 3 right: at most 18, inside the ${reach} the chain reaches, so the tip is on it on every frame (0 by hand) — nothing new was needed: the target is B's bone by the composed name, and no scene target is placed`,
  );
  say(
    'CK81_THE_SAME_CONTACT_FAILS_WHEN_THE_OTHER_CHARACTER_MOVES_OUT_OF_REACH_NAMING_THE_DISTANCE_AND_THE_FRAME',
    beyond.status === 1 && misses.status === 'FAIL' && close(misses.largest_px, missBy, 1e-4) && misses.at === 'frame 4 (t = 1s)' && (failLine(beyond.text, 'CHECK_REQUIREMENT_MET: requirement "A_HOLDS_B"')?.includes('at frame 4 (t = 1s)') ?? false),
    printed(beyond, 'A_HOLDS_B'),
    `the planted negative: B slides 10 instead of 3, so at t = 1 s b_hand is ${COMPOSED_HAND_X - COMPOSED_SHOULDER.x} + 10 = 25 from the shoulder and the straightened ${reach} chain is ${missBy} short by hand, on the last frame`,
  );

  // Issue #92 is on main: a config's own constraints, through rig, measured by a scene file.
  const e2e = join(dir, 'req-e2e');
  const fix = writeRigFixture(e2e, constraintConfig([{ name: 'reach', type: 'ik', bones: ['hem0', 'hem1'], target: SCENE_TARGET.name }]));
  const rigged = runCli(['rig', '--config', fix.config, '--parts', fix.parts, '--out', join(e2e, 'rig'), '--idle-keys', 'direct']);
  const e2eFile = join(e2e, 'req.json');
  // Short by hand: hem0 is Spine (-6, 26) and the pair reaches 8 + 8 = 16; the stage point (34, 14) is Spine (14, 26), 20 away on hem0's row.
  writeRequirements(e2eFile, {
    targets: [{ bone: SCENE_TARGET.name, animation: 'idle', at: [34, 14] }],
    requirements: [{ name: 'TIP_ON_TARGET', kind: 'contact', animation: 'idle', bone: 'hem1', point: 'tip', target: { bone: SCENE_TARGET.name, point: 'origin' }, within_px: 0.01 }],
  });
  const asWritten = join(e2e, 'req-as-written.json');
  writeRequirements(asWritten, { requirements: [{ name: 'TIP_ON_TARGET', kind: 'contact', animation: 'idle', bone: 'hem1', point: 'tip', target: { bone: SCENE_TARGET.name, point: 'origin' }, within_px: 0.01 }] });
  const e2eRun = (label: string, f: string): Run => {
    const r = runCli(['check', '--rig', join(e2e, 'rig'), '--parts', fix.parts, '--out', join(e2e, label), '--requirements', f]);
    return { status: r.status, text: r.out, rig: join(e2e, 'rig'), outDir: join(e2e, label), fig: readJsonFile(join(e2e, label, 'check.json')) };
  };
  const onTarget = e2eRun('on', asWritten);
  const offTarget = e2eRun('off', e2eFile);
  const on = line(onTarget, 'TIP_ON_TARGET');
  const off = line(offTarget, 'TIP_ON_TARGET');
  say(
    'CK82_A_CONFIG_S_OWN_IK_THROUGH_RIG_HOLDS_ITS_TARGET_AND_A_SCENE_TARGET_OUT_OF_REACH_FAILS_IT_BY_THE_HAND_DISTANCE',
    rigged.status === 0 && on.status === 'PASS' && close(on.largest_px, 0, 1e-4) && off.status === 'FAIL' && close(off.largest_px, 4, 1e-4) && off.at === 'frame 0 (t = 0s)',
    `rig --idle-keys direct exit ${rigged.status}; as written: ${printed(onTarget, 'TIP_ON_TARGET').slice(0, 160)}; tgt placed at stage (34, 14): ${printed(offTarget, 'TIP_ON_TARGET').slice(0, 160)}`,
    "fixtures/rig.ts's constraint fixture: tgt is 13.416 from hem0, inside the 16 the pair reaches, so the solved tip is on it (0 by hand, the fixture's own derivation); placed by the scene 20 along hem0's row it is 4 beyond the straightened pair on every frame, the first named — the config's constraint, rig's gate and check's measure in one chain",
  );

  // Issue #111: the seam between two parts, through rigc's posed geometry. fixtures/checkrig.ts's head option: both
  // parts ride `head`, which the idle rolls 0, ROLL, 0, -ROLL, 0 at quarter steps; with `slide` the back part is a
  // mesh weighted wholly to `slide`, keyed translatex 0, SLIDE, 0 in the head's frame.
  const ROLL = 6;
  const SLIDE = 3;
  const seamFile = (within: number): Record<string, unknown> => ({ requirements: [{ name: 'BACK_ON_FRONT', kind: 'seam', animation: 'idle', part: 'back', neighbour: 'front', within_px: within }] });
  // A rigid turn R of both sides moves a pair one pixel apart by (R - I)(a - b), of length 2 sin(θ/2) for |a - b| = 1.
  const rollOpening = 2 * Math.sin((ROLL * Math.PI) / 360);
  const rigid = run('seam-rigid', seamFile(0.2), (d) => writeCheckRig(d, { head: { roll: ROLL } }));
  const held = line(rigid, 'BACK_ON_FRONT');
  say(
    'CK83_A_SEAM_BETWEEN_TWO_PARTS_ON_ONE_ROLLING_BONE_HOLDS_AND_READS_ONLY_THE_ROLL_ACROSS_ONE_PIXEL',
    held.status === 'PASS' && close(held.largest_px, rollOpening, 1e-4) && (held.at === 'frame 1 (t = 0.25s)' || held.at === 'frame 3 (t = 0.75s)') && held.frames === 5 && Number(held.pairs) > 0 && held.pair_frames_unread === 0 && block(rigid).summary?.not_measurable === 0,
    printed(rigid, 'BACK_ON_FRONT'),
    `the positive control: back and front both ride head, which rolls ±${ROLL} degrees at the quarter frames, so both sides of every pair turn together and the seam does not open; what the definition reads is the turn applied across the pair's own 1 px step, 2 sin(${ROLL}/2 degrees) = ${rollOpening.toFixed(6)} px by hand, at the frames where the roll peaks — far under a bar of 0.2, and the term a reader of a real figure is to discount`,
  );

  const sliding = run('seam-slide', seamFile(1), (d) => writeCheckRig(d, { head: { roll: ROLL, slide: SLIDE } }));
  const opened = line(sliding, 'BACK_ON_FRONT');
  const openFail = failLine(sliding.text, 'CHECK_REQUIREMENT_MET: requirement "BACK_ON_FRONT"');
  say(
    'CK84_A_PART_THAT_SLIDES_UNDER_ITS_BONE_OPENS_THE_SEAM_BY_THE_SLIDE_AT_THE_FRAME_IT_PEAKS_AND_THE_LINE_NAMES_THE_PAIR',
    sliding.status === 1 &&
      opened.status === 'FAIL' &&
      close(opened.largest_px, SLIDE, 1e-3) &&
      opened.at === 'frame 2 (t = 0.5s)' &&
      String(opened.pair).startsWith('"back" pixel ') &&
      String(opened.pair).includes(' against "front" pixel ') &&
      openFail !== null &&
      openFail.includes(`at frame 2 (t = 0.5s), ${String(opened.pair)}; <= 1 px is required`),
    `${printed(sliding, 'BACK_ON_FRONT')} | ${openFail?.trim() ?? 'no FAIL line'}`,
    `the planted negative: the back mesh slides ${SLIDE} rig px along the head's x at t = 0.5 s, where the roll is 0, so every pair opens by ${SLIDE} there (by hand) and by ${SLIDE}/2 at the quarter frames whatever the roll — a part moving under its own bone's frame opens its seam with a neighbour on the head, which the setup-pose seam bar cannot see (issue #111)`,
  );

  const merged = run('seam-merged', { requirements: [{ name: 'A_ON_B', kind: 'seam', animation: 'greet', part: 'a_back', neighbour: 'b_front', within_px: 1 }] }, (d) => writeComposedRig(d, 3));
  say(
    'CK85_A_SEAM_ON_A_RIG_WITH_NO_PARTS_JSON_IS_REFUSED_BEFORE_ANYTHING_IS_BUILT',
    merged.status === 1 && failLine(merged.text, 'REQUIREMENTS_SEAM: requirement "A_ON_B" (seam)') !== null && !existsSync(join(merged.outDir, 'build')) && merged.fig === null,
    `exit ${merged.status}; ${failLine(merged.text, 'REQUIREMENTS_')?.trim() ?? 'no REQUIREMENTS_ line'}; build/ ${existsSync(join(merged.outDir, 'build')) ? 'WRITTEN' : 'not written'}`,
    "a seam's pixels are read off parts.json's art; a rig a consumer composed has none (#77), so the declaration cannot be read against it and is refused by name before rigc builds anything — not measured on nothing",
  );
}

/**
 * Issue #360 (unit A): SEAM_OVER_RANGE, the seam bar with each limb joint bent to its declared range's ends and
 * middle. One straight arm on the 64x64 flat painting at scale 1 (a run pixel is a rig pixel), colour C (100, 60, 40)
 * over rigc's background (232, 232, 232), so a pixel of the arm against the background differs by 192 in its largest
 * channel — over both levels, 40 and 80. By hand:
 *
 * - `handwear-r` x 12..41, y 4..60, 30 px wide everywhere. Chain `sleeve_r` (27, 4) -> (27, 32), tip (27, 60): the
 *   elbow at (27, 32), its line y = 32, so the upper arm is rows 4..31 and the forearm rows 32..60.
 * - The width across the line: rows 31 and 32 (centres 0.5 from it), x 12..41, centres -14.5..14.5 about 27, plus
 *   one: 30, so the cap's radius is 15. The cap's box is [12, 17, 30, 30], and every pixel of it inside the disc on
 *   the upper side is the layer's (the arm spans x 12..41): the forearm part carries the whole upper half-disc.
 * - The underlay: the pixels whose 3x3 neighbourhood lies inside that disc and on the arm — counted below from the
 *   definition, by a loop of its own, not by the code under test.
 * - Bent by a degrees (a <= 180) about (27, 32), the forearm leaves the sector of angle a between the elbow line and
 *   its own top edge, on the outer side: no part covers it unless the cap does. The underlay is a disc about the
 *   elbow, so that sector holds a / 360 of it, give or take the pixels its two radii and its arc cross: at most
 *   2 * 15 + 15 * a * pi / 180. With the cap, the turned upper half-disc covers the sector.
 */
const SWEEP_AT: [number, number] = [27, 32];
const SWEEP_R = 15;
const SWEEP_FULL: RunLayerSpec[] = [{ name: 'handwear-r', depth: 0.5, rects: [{ x0: 12, y0: 4, x1: 42, y1: 61, colour: C }] }];
const SWEEP_LIMBS = (range: [number, number] | null): Record<string, unknown> => ({
  arm_r: {
    segments: [
      { part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' },
      { part: 'forearm_r', from: 'arm', bone: 'sleeve_r1', joint: 'elbow', ...(range === null ? {} : { range }) },
    ],
  },
});

function sweepConfig(range: [number, number] | null): Record<string, unknown> {
  const cfg = assembleConfig({ plan: [['arm', 'full', 'handwear-r']], extend: [] });
  return {
    ...cfg,
    limbs: SWEEP_LIMBS(range),
    bones: [
      { name: 'hip', parent: 'root', at: [27, 2] },
      { chain: 'sleeve_r', parent: 'hip', points: [[27, 4], [27, 32]], tip: [27, 60] },
    ],
    regions: { upperarm_r: 'sleeve_r0', forearm_r: 'sleeve_r1' },
    motion: { duration: 1, tracks: [{ chain: 'sleeve_r', amps: [2, 6], period: 1, phase: 0, lag: 0.08 }] },
  };
}

/** The underlay's pixel count from its definition: each pixel whose 3x3 neighbourhood has every centre within SWEEP_R of the elbow and on the arm. */
function sweepUnderPx(): number {
  let n = 0;
  const on = (x: number, y: number): boolean => x >= 12 && x <= 41 && y >= 4 && y <= 60 && (x + 0.5 - SWEEP_AT[0]) ** 2 + (y + 0.5 - SWEEP_AT[1]) ** 2 <= SWEEP_R * SWEEP_R;
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      let all = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) all = all && on(x + dx, y + dy);
      if (all) n++;
    }
  }
  return n;
}

function runSweepCheckCases(report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  const dir = temp('sweep-check');
  try {
    writeRun(join(dir, 'full'), SWEEP_FULL);
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    const built = (label: string, range: [number, number] | null): { status: number; out: string; fig: Record<string, unknown> | null } => {
      const cfg = join(dir, `${label}.json`);
      writeFileSync(cfg, JSON.stringify(sweepConfig(range)));
      const r = runCli(['build', '--config', cfg, '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(dir, label)]);
      return { ...r, fig: readJsonFile(join(dir, label, 'check', 'check.json')) };
    };
    const covered = built('covered', [0, 120]);
    const plain = built('plain', null);

    // The planted cut: the covered build with the forearm's cap cleared — every row of it above the elbow line, in
    // parts/ and in rig/images/ (padded by rig.ts's PAD) alike — so its two pieces meet at rest and nothing covers the
    // sector a bend opens. check reads the copy.
    const planted = join(dir, 'planted');
    cpSync(join(dir, 'covered'), planted, { recursive: true });
    rmSync(join(planted, 'check'), { recursive: true, force: true });
    const fore = readParts(join(planted, 'parts.json')).parts.find((p) => p.name === 'forearm_r') as PartRecord;
    const clearAbove = (file: string, top: number): number => {
      const img = readPng(file);
      let n = 0;
      for (let y = 0; y < img.height; y++) {
        if (top + y >= SWEEP_AT[1]) continue;
        for (let x = 0; x < img.width; x++) {
          if (img.data[(y * img.width + x) * 4 + 3] > 0) n++;
          img.data.fill(0, (y * img.width + x) * 4, (y * img.width + x) * 4 + 4);
        }
      }
      writeFileSync(file, encodePngBytes(img));
      return n;
    };
    const clearedParts = clearAbove(join(planted, 'parts', 'forearm_r.png'), fore.y);
    const clearedRig = clearAbove(join(planted, 'rig', 'images', 'forearm_r.png'), fore.y - PAD);
    const plantedRun = runCli(['check', '--rig', join(planted, 'rig'), '--parts', planted, '--out', join(planted, 'check')]);
    const plantedFig = readJsonFile(join(planted, 'check', 'check.json'));

    const line = (fig: Record<string, unknown> | null): SweepLine | null => (fig?.[SWEEP_LINE] as SweepLine | undefined) ?? null;
    const poses = (fig: Record<string, unknown> | null): string => {
      const l = line(fig);
      return l === null ? 'absent' : `${l.status} ${l.joints.map((j) => `${j.joint}[${j.poses.map((p) => `${p.degrees}:${p.status}:${p.rig_px_over_40}`).join(' ')}] under ${j.under_px}`).join('; ')}`;
    };
    const underPx = sweepUnderPx();
    const band = (a: number): [number, number] => {
      const share = (underPx * a) / 360;
      const edge = 2 * SWEEP_R + (SWEEP_R * a * Math.PI) / 180;
      return [share - edge, share + edge];
    };
    const pl = line(plantedFig);
    const at = (l: SweepLine | null, a: number): SweepPose | undefined => l?.joints[0]?.poses.find((p) => p.degrees === a);
    const inBand = (a: number): boolean => {
      const p = at(pl, a);
      const [lo, hi] = band(a);
      return p !== undefined && p.status === 'FAIL' && p.rig_px_over_40 >= lo && p.rig_px_over_40 <= hi && p.rig_px_over_40 > SEAM_PX_BAR;
    };
    const object = (a: number): string => `  FAIL  CHECK_SEAM_OVER_RANGE: joint "elbow" (config.limbs.arm_r segment 1, part "forearm_r", bone "sleeve_r1") bent ${a}° — mean |d| `;
    const tail = `; mean <= 1.0 and <= 50 rig px over 40 are required, the rest-pose seam's bar — the bend uncovers the joint, and a cap that covers the turn (the limb's art within that radius on the upper side of the joint line, carried by "forearm_r") keeps it covered (see rig-parts guide CHECK_SEAM_OVER_RANGE)`;
    const red = (a: number): string | undefined => plantedRun.out.split('\n').find((l) => l.startsWith(object(a)));
    const row = (out: string, a: number): string | undefined => out.split('\n').find((l) => l.includes(`joint "elbow" (arm_r, "forearm_r" on "sleeve_r1", range [0, 120]) at ${a}°: `));
    say(
      'CK430_A_CUT_WHOSE_PIECES_MEET_AT_REST_AND_PART_WHEN_BENT_PASSES_AT_REST_AND_FAILS_AT_THE_BENT_ANGLE_NAMING_THE_JOINT_AND_THE_ANGLE',
      clearedParts > 0 &&
        clearedRig === clearedParts &&
        plantedRun.status === 1 &&
        onlyFailedCheckBar(plantedFig, SWEEP_LINE) &&
        pl !== null &&
        pl.status === 'FAIL' &&
        pl.joints.length === 1 &&
        pl.joints[0].under_px === underPx &&
        JSON.stringify(pl.joints[0].poses.map((p) => p.degrees)) === '[0,60,120]' &&
        at(pl, 0)?.status === 'PASS' &&
        inBand(60) &&
        inBand(120) &&
        red(0) === undefined &&
        red(60)?.endsWith(tail) === true &&
        red(120)?.endsWith(tail) === true &&
        row(plantedRun.out, 0)?.includes(': PASS — ') === true &&
        row(plantedRun.out, 60)?.includes(': FAIL — ') === true &&
        barsNotMet(plantedFig ?? {}).join(',') === SWEEP_LINE &&
        ACCEPTABLE_BARS.includes(SWEEP_LINE),
      `cleared ${clearedParts} cap px in parts/ and ${clearedRig} in rig/images/; check exit ${plantedRun.status}, ${poses(plantedFig)}; the underlay by its definition ${underPx} px; bands by hand: 60° [${band(60).map((x) => x.toFixed(1)).join(', ')}], 120° [${band(120).map((x) => x.toFixed(1)).join(', ')}]; ${red(60)?.trim().slice(0, 240) ?? 'no FAIL line at 60°'}; barsNotMet ${barsNotMet(plantedFig ?? {}).join(',')}`,
      'issue #360 item 13: the seam is read at the declared range, not only at rest. A cut with no cap meets at rest and opens the sector the forearm leaves when it turns; the rest pose shows nothing, the bend shows the background where the elbow was. The line names the joint and the angle, and its numbers are the rest-pose seam bar\'s',
    );

    const cv = line(covered.fig);
    say(
      'CK431_A_CAP_THAT_COVERS_THE_TURN_PASSES_AT_EVERY_ANGLE_OF_THE_RANGE',
      covered.status === 0 &&
        cv !== null &&
        cv.status === 'PASS' &&
        cv.joints[0]?.under_px === underPx &&
        JSON.stringify(cv.joints[0]?.poses.map((p) => `${p.degrees}:${p.status}`)) === '["0:PASS","60:PASS","120:PASS"]' &&
        row(covered.out, 120)?.includes(': PASS — ') === true &&
        covered.out.includes(`  SEAM_OVER_RANGE: PASS — 1 joint(s) bent to their declared range's ends and middle`),
      `exit ${covered.status}; ${poses(covered.fig)}`,
      "the positive control and the planted cut's mutant: the same arm with the cap assemble takes from the layer, the whole upper half-disc on the forearm, which turns with it over the sector the bend opens; and the planted cut is this control's mutant, the cap gone, red at 60° and 120°",
    );

    const keys = (fig: Record<string, unknown> | null): string => Object.keys(fig ?? {}).join(',');
    // Each build names its own config. The declared range also adds a legacy
    // block and changes one outcome. Hold that outcome separately.
    const withoutSweep = (fig: Record<string, unknown> | null): string => {
      if (fig === null) return '';
      const { [SWEEP_LINE]: _sweep, config: _config, ...rest } = fig;
      const { [SWEEP_LINE]: _sweepOutcome, ...otherOutcomes } = checkBarOutcomes(fig);
      return `${JSON.stringify({ ...rest, bar_outcomes: otherOutcomes }, null, 1)}\n`;
    };
    const sameOtherBytes = withoutSweep(covered.fig) === withoutSweep(plain.fig);
    const plainConfig = (plain.fig?.config ?? null) as Record<string, unknown> | null;
    const plainConfigNamed = plainConfig !== null && plainConfig.path === join(dir, 'plain.json') && plainConfig.sha256 === createHash('sha256').update(readFileSync(join(dir, 'plain.json'))).digest('hex');
    const coveredParts = withoutAssemblyConfig(readFileSync(join(dir, 'covered', 'parts.json'), 'utf8'));
    const plainParts = withoutAssemblyConfig(readFileSync(join(dir, 'plain', 'parts.json'), 'utf8'));
    say(
      'CK432_WITHOUT_A_RANGE_NOTHING_IS_POSED_AND_CHECK_WRITES_WHAT_IT_WROTE',
      plain.status === 0 &&
        plain.fig !== null &&
        !(SWEEP_LINE in plain.fig) &&
        !plain.out.split('\n').some(l => l.replace(/^\[check\] /, '').startsWith(`  ${SWEEP_LINE}:`)) &&
        !plainParts.includes('"range"') &&
        coveredParts.split('\n').filter((l) => l.includes('"range"')).length === 1 &&
        coveredParts.replace(/,\n\s*"range": \[\n?\s*0,\n?\s*120\n?\s*\]/, '') === plainParts &&
        checkBarIs(plain.fig, SWEEP_LINE, 'no-joint-range') &&
        checkBarIs(covered.fig, SWEEP_LINE, 'PASS') &&
        sameOtherBytes &&
        plainConfigNamed &&
        !existsSync(join(dir, 'covered', 'check', '_sweep')),
      `without a range: exit ${plain.status}, keys ${keys(plain.fig)}; range outcome: ${JSON.stringify(checkBarOutcomes(plain.fig)[SWEEP_LINE])} -> ${JSON.stringify(checkBarOutcomes(covered.fig)[SWEEP_LINE])}; other check bytes: ${sameOtherBytes ? 'the same bytes' : 'DIFFERENT'}; parts.json with the range less it: ${coveredParts.replace(/,\n\s*"range": \[\n?\s*0,\n?\s*120\n?\s*\]/, '') === plainParts ? 'the same bytes' : 'DIFFERENT'}`,
      'opt-in by construction: a limb with no declared range is not posed, so it writes no sweep block and prints no sweep diagnostic; its SKIP still belongs in the bar summary; the planted negative is the covered build, which differs from this one by the range in parts.json, the sweep block and its outcome in check.json, and each build\'s own config and assembly config records (issues #607 and #1385)',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const FEET_FULL: RunLayerSpec[] = [
  { name: 'legwear', depth: 0.6, rects: [{ x0: 30, y0: 6, x1: 52, y1: 12, colour: C }, { x0: 30, y0: 12, x1: 38, y1: 50, colour: C }, { x0: 44, y0: 12, x1: 52, y1: 50, colour: C }] },
  { name: 'footwear', depth: 0.6, rects: [{ x0: 29, y0: 50, x1: 39, y1: 55, colour: C }, { x0: 43, y0: 50, x1: 53, y1: 55, colour: C }] },
];

function runPlantedFeetCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('planted-feet');
  try {
    const fixture = plantedFeetRecipeFixture();
    const blocks = fixture.map((value, i) => {
      const file = join(dir, `recipe-${i}.json`);
      writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
      return readFileSync(file, 'utf8');
    });
    const fragment = JSON.parse(blocks[0]) as Record<string, unknown>;
    const readerDrift = jsonDifferences(fixture, blocks.map((block) => JSON.parse(block) as unknown));
    const invalidFragment = threw(() => JSON.parse(blocks[0].trimEnd().slice(0, -1)));
    writeRun(join(dir, 'full'), FEET_FULL);
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    type Bones = Array<Record<string, unknown>>;
    const built = (label: string, edit: (c: Record<string, unknown>) => void = () => {}): { status: number; out: string; wrote: boolean } => {
      const d = join(dir, label);
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, 'dance.json'), `${blocks[1] ?? ''}\n`);
      writeFileSync(join(d, 'feet.json'), `${blocks[2] ?? ''}\n`);
      const c: Record<string, unknown> = { ...assembleConfig({ plan: [['legwear', 'full', 'legwear'], ['shoes', 'full', 'footwear']], extend: [] }), ...(JSON.parse(JSON.stringify(fragment ?? {})) as Record<string, unknown>) };
      edit(c);
      writeFileSync(join(d, 'config.json'), JSON.stringify(c));
      const r = runCli(['build', '--config', join(d, 'config.json'), '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(d, 'out')]);
      return { ...r, wrote: existsSync(join(d, 'out', 'rig')) };
    };
    const clean = (out: string): string[] => out.split('\n').map((l) => l.replace(/^\[[a-z]+\] +/, ''));
    const summary = (out: string): string => clean(out).find((l) => l.startsWith('check: ')) ?? 'no summary';
    const contact = (out: string, name: string): { status: string; px: number } | null => {
      const m = new RegExp(`^${name}: (PASS|FAIL) — kind contact; .*; largest_px ([0-9.]+);`).exec(clean(out).find((l) => l.startsWith(`${name}: `)) ?? '');
      return m === null ? null : { status: m[1], px: Number(m[2]) };
    };
    const ankles = (out: string): string => ['RIGHT_ANKLE_STAYS', 'LEFT_ANKLE_STAYS'].map((n) => `${n} ${JSON.stringify(contact(out, n))}`).join(', ');
    const failLines = (out: string, code: string): string[] => clean(out).filter((l) => l.startsWith(`FAIL  ${code}: `));
    const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;
    const reach = round6(Math.sqrt(44 * 44 + 3 * 3) - 44);
    const travel = round6(Math.sqrt(1.5 * 1.5 + 3 * 3));
    const bothRead = (out: string, status: string, px: number): boolean =>
      ['RIGHT_ANKLE_STAYS', 'LEFT_ANKLE_STAYS'].every((n) => contact(out, n)?.status === status && contact(out, n)?.px === px);
    const bones = (c: Record<string, unknown>): Bones => c.bones as Bones;

    const recipe = built('recipe');
    say(
      'CK540_AUTHORING_S_PLANTED_FEET_FRAGMENT_BUILDS_GREEN_AS_WRITTEN_AND_EACH_ANKLE_STAYS_WITHIN_THE_REACH_IT_IS_SHORT_BY',
      readerDrift.length === 0 && invalidFragment !== null &&
        recipe.status === 0 &&
        summary(recipe.out).startsWith('check: PASS;') &&
        bothRead(recipe.out, 'PASS', reach) &&
        clean(recipe.out).includes('requirements: 2 declared — 2 measured (2 PASS, 0 FAIL), 0 NOT MEASURABLE; not declared: follow, aim, range, stretch, seam'),
      `${blocks.length} generated recipe JSON file(s), round-trip differences ${readerDrift.length}, malformed fragment refused ${invalidFragment !== null}; build exit ${recipe.status}, "${summary(recipe.out)}"; ${ankles(recipe.out)}; by hand sqrt(44^2 + 3^2) - 44 = ${reach}`,
      'issue #570: the fragment, dance and requirements are built by rigc\'s gate and the ankles read the reach by hand; issue #640: these generated payloads stay in check, while TY21 holds the live guide to their exact parsed values',
    );

    const underShin = built('target-under-shin', (c) => {
      for (const b of bones(c)) if (b.name === 'foot_r' || b.name === 'foot_l') b.parent = b.name === 'foot_r' ? 'leg_r1' : 'leg_l1';
    });
    const detached = failLines(underShin.out, 'CONFIG_CONSTRAINT_TARGET_DETACHED');
    say(
      'CK541_THE_FOOT_TARGETS_PARENTED_TO_THE_SHINS_ARE_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_BUILT',
      underShin.status === 1 &&
        !underShin.wrote &&
        detached.length === 2 &&
        detached[0].startsWith('FAIL  CONFIG_CONSTRAINT_TARGET_DETACHED: config.constraints[0].target — is "foot_r", which sits under "leg_r0" (foot_r < leg_r1 < leg_r0)') &&
        detached[1].startsWith('FAIL  CONFIG_CONSTRAINT_TARGET_DETACHED: config.constraints[1].target — is "foot_l", which sits under "leg_l0" (foot_l < leg_l1 < leg_l0)'),
      `exit ${underShin.status}, rig written ${underShin.wrote}; ${detached.map((l) => l.slice(0, 140)).join(' | ') || 'no refusal'}`,
      'issue #570, the recipe\'s first rule: a foot that hangs from the leg moves with it, so an ik aimed at it chases itself — the loader names both legs, the parentage and the remedy, and writes nothing',
    );

    const noIk = built('no-ik', (c) => (c.constraints = []));
    say(
      'CK542_WITHOUT_THE_IK_THE_SHINS_RIDE_THE_HIP_AND_EACH_ANKLE_TRAVELS_THE_HIP_S_LARGEST_OFFSET',
      noIk.status === 1 && bothRead(noIk.out, 'FAIL', travel) && failLines(noIk.out, 'CHECK_REQUIREMENT_MET').length === 2,
      `exit ${noIk.status}, "${summary(noIk.out)}"; ${ankles(noIk.out)}; by hand sqrt(1.5^2 + 3^2) = ${travel}`,
      'issue #570, the negative control: the same figure and dance with the legs on the hip alone is the rig the recipe replaces, and the contact bars name the ankles leaving their points by the hip\'s own travel',
    );

    const knee = (x: number) => (c: Record<string, unknown>): void => {
      const leg = bones(c).find((b) => b.chain === 'leg_r') as Record<string, unknown>;
      leg.points = [[34, 6], [x, 28]];
    };
    const inward = built('knee-inward', knee(35));
    const outward = built('knee-outward', knee(33));
    say(
      'CK543_A_KNEE_OFF_ITS_LINE_ON_THE_SIDE_BENDPOSITIVE_DOES_NOT_BEND_TO_FAILS_THE_SEAM_AND_ON_THE_SIDE_IT_DOES_BUILDS',
      inward.status === 1 && failLines(inward.out, 'CHECK_SEAM_WITHIN_BAR').length === 1 && outward.status === 0 && summary(outward.out).startsWith('check: PASS;'),
      `leg_r's knee at x 35 (inward): exit ${inward.status}, ${failLines(inward.out, 'CHECK_SEAM_WITHIN_BAR')[0]?.slice(0, 160) ?? 'no seam failure'}; at x 33 (outward): exit ${outward.status}, "${summary(outward.out)}"`,
      'issue #570, the recipe\'s knee rule: the solver bends the knee to the side bendPositive names (outward on leg_r, true), so a knee drawn to the other side is turned over at the setup pose and the leg leaves its art; on its line or on the bend\'s side the setup pose stands as drawn',
    );

    const uncut = built('outline-uncut', (c) => {
      const contour = ((c.meshes as Record<string, Record<string, unknown>>).legwear.contour ?? {}) as Record<string, unknown>;
      delete contour.maxEdge;
    });
    const folds = failLines(uncut.out, 'CHECK_ANIMATIONS_DO_NOT_FOLD');
    say(
      'CK544_THE_LEGWEAR_OUTLINE_LEFT_UNCUT_FOLDS_IN_THE_DANCE_AND_MAXEDGE_IS_WHAT_KEEPS_IT_FLAT',
      uncut.status === 1 && folds.length === 1 && folds[0].includes('animation "dance", mesh "legwear" (slot "legwear")') && recipe.status === 0,
      `without maxEdge: exit ${uncut.status}, ${folds[0]?.slice(0, 200) ?? 'no fold'}; with it (CK540): exit ${recipe.status}`,
      'issue #570, the recipe\'s mesh rule: on a narrow leg the traced outline is one long edge a side, and the slivers it leaves fold as the knee bends; where the vertices lie decides what the dance does to the art',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #557: the contour step, read by SEAM_OVER_RANGE on each bent frame (`contourStep`, src/check.ts) — on each line
 * across the upper segment, one frame pixel apart from one cap radius before the joint line to one past it, the
 * silhouette's extent from the axis on each side; the step is the largest change between adjacent lines. Joints bent
 * to their range [-15, 15]. By hand:
 *
 * - The floor N: a straight limb whose outline the bend keeps has no step of its own; a line's extent moves by whole
 *   samples, one frame pixel, 1 / s rig px at the sweep's frame scale s. That is N, and the full caps read it: SWEEP_FULL
 *   (one layer, the cap the whole upper half-disc) and a knee between two layers (`bottomwear` x 12..41 rows 4..31 over
 *   `legwear` x 12..41 rows 32..60, chain `leg_r` (27, 4) -> (27, 32), tip (27, 60)), whose cap assemble now fills
 *   from the thigh (issue #557; before it, the half-disc took the shin's layer alone, which has no pixel above the knee).
 * - The planted cap: the knee build with every pixel of shin_r above its line cleared, in parts/ and rig/images/ —
 *   the cap the rule before this issue wrote. Bent by 15 degrees, the shin's top edge leaves the joint at 15 degrees
 *   on the opening side, so one sample past the line its extent there is at most d / tan 15 + d (d = 1 / s, below 6
 *   px at s >= 0.8) where the thigh's, one sample before, is 15: a step above the radius's half, 7.5.
 * - The short cap: the thigh narrowed to x 12..35, so the disc's right side past x 35 is in no layer — the record
 *   carries short_px, and check.json then carries the step on each pose; a full cap's check.json carries none.
 */
function runContourStepCases(report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  const dir = temp('contour-step');
  try {
    const range: [number, number] = [-15, 15];
    const legRun = (thighRight: number): RunLayerSpec[] => [
      { name: 'bottomwear', depth: 0.6, rects: [{ x0: 12, y0: 4, x1: thighRight, y1: 32, colour: C }] },
      { name: 'legwear', depth: 0.6, rects: [{ x0: 12, y0: 32, x1: 42, y1: 61, colour: C }] },
    ];
    const legConfig = (): Record<string, unknown> => ({
      ...assembleConfig({ plan: [['legs', 'full', 'bottomwear'], ['boots', 'full', 'legwear']], extend: [] }),
      limbs: { leg_r: { segments: [{ part: 'thigh_r', from: 'legs', bone: 'leg_r0' }, { part: 'shin_r', from: 'boots', bone: 'leg_r1', joint: 'knee', range }] } },
      bones: [{ name: 'hip', parent: 'root', at: [27, 2] }, { chain: 'leg_r', parent: 'hip', points: [[27, 4], [27, 32]], tip: [27, 60] }],
      regions: { thigh_r: 'leg_r0', shin_r: 'leg_r1' },
      motion: { duration: 1, tracks: [{ chain: 'leg_r', amps: [2, 6], period: 1, phase: 0, lag: 0.08 }] },
    });
    const built = (label: string, full: RunLayerSpec[], cfg: Record<string, unknown>): { status: number; out: string; fig: Record<string, unknown> | null; text: string } => {
      const d = join(dir, label);
      writeRun(join(d, 'full'), full);
      writeRun(join(d, 'head'), FRAMED_HEAD);
      writeFileSync(join(d, 'painting.png'), encodePngBytes(flatPainting()));
      writeFileSync(join(d, 'config.json'), JSON.stringify(cfg));
      const r = runCli(['build', '--config', join(d, 'config.json'), '--source', join(d, 'painting.png'), '--full', join(d, 'full'), '--head', join(d, 'head'), '--out', join(d, 'out')]);
      const p = join(d, 'out', 'check', 'check.json');
      return { ...r, fig: readJsonFile(p), text: existsSync(p) ? readFileSync(p, 'utf8') : '' };
    };
    const line = (fig: Record<string, unknown> | null): SweepLine | null => (fig?.[SWEEP_LINE] as SweepLine | undefined) ?? null;
    /** The step the row prints at each angle: `[left, right]` parsed off "contour step <l> px left, <r> px right". */
    const printed = (out: string, joint: string, a: number): [number, number] | null => {
      const row = out.split('\n').find((l) => l.includes(`joint "${joint}" (`) && l.includes(`) at ${a}°: `));
      const m = row === undefined ? null : /contour step ([0-9.]+) px left, ([0-9.]+) px right \(a reading\)$/.exec(row);
      return m === null ? null : [Number(m[1]), Number(m[2])];
    };
    const N = (fig: Record<string, unknown> | null): number => {
      const s = line(fig)?.frame_scale;
      return typeof s === 'number' && s > 0 ? Math.round(1000 / s) / 1000 : Number.NaN;
    };
    const atBends = (out: string, joint: string): Array<[number, number] | null> => [printed(out, joint, -15), printed(out, joint, 15)];
    const within = (steps: Array<[number, number] | null>, n: number): boolean => steps.every((q) => q !== null && q[0] <= n && q[1] <= n);

    const arm = built('arm', SWEEP_FULL, sweepConfig(range));
    const fill = built('knee', legRun(42), legConfig());
    const armN = N(arm.fig);
    const fillN = N(fill.fig);
    const noKey = (text: string): boolean => text !== '' && !text.includes('step_px');
    say(
      'CK518_A_FULL_CAP_READS_THE_FLOOR_ONE_FRAME_PIXEL_AT_PLUS_AND_MINUS_15_DEGREES_AND_CHECK_JSON_KEEPS_ITS_KEYS',
      arm.status === 0 &&
        fill.status === 0 &&
        Number.isFinite(armN) &&
        within(atBends(arm.out, 'elbow'), armN) &&
        within(atBends(fill.out, 'knee'), fillN) &&
        JSON.stringify(printed(arm.out, 'elbow', 0)) === '[0,0]' &&
        noKey(arm.text) &&
        noKey(fill.text) &&
        line(fill.fig)?.status === 'PASS',
      `N = 1 / frame scale = ${armN} rig px (frame scale ${line(arm.fig)?.frame_scale}); the arm (one layer) at -15/15: ${JSON.stringify(atBends(arm.out, 'elbow'))}, at 0: ${JSON.stringify(printed(arm.out, 'elbow', 0))}; the knee between two layers, its cap filled from the thigh: ${JSON.stringify(atBends(fill.out, 'knee'))} (N ${fillN}), ${SWEEP_LINE} ${line(fill.fig)?.status}; step_px in check.json: arm ${noKey(arm.text) ? 'none' : 'WRITTEN'}, knee ${noKey(fill.text) ? 'none' : 'WRITTEN'}`,
      'issue #557 bar 2: the outline at the cut is read where the eye read it, at the bend — a limb whose cap covers the turn keeps its outline, so its step is the sampling\'s own, one frame pixel; that floor is N, derived from the frame scale and not typed. The step is a reading, not a bar: a full cap\'s check.json writes what it wrote',
    );

    // The planted cap: the knee build with shin_r's cap cleared — the rule before this issue's fill.
    const planted = join(dir, 'planted');
    cpSync(join(dir, 'knee', 'out'), planted, { recursive: true });
    rmSync(join(planted, 'check'), { recursive: true, force: true });
    const shin = readParts(join(planted, 'parts.json')).parts.find((p) => p.name === 'shin_r') as PartRecord;
    const clearAbove = (file: string, top: number): number => {
      const img = readPng(file);
      let n = 0;
      for (let y = 0; y < img.height && top + y < 32; y++) {
        for (let x = 0; x < img.width; x++) {
          if (img.data[(y * img.width + x) * 4 + 3] > 0) n++;
          img.data.fill(0, (y * img.width + x) * 4, (y * img.width + x) * 4 + 4);
        }
      }
      writeFileSync(file, encodePngBytes(img));
      return n;
    };
    const clearedParts = clearAbove(join(planted, 'parts', 'shin_r.png'), shin.y);
    const clearedRig = clearAbove(join(planted, 'rig', 'images', 'shin_r.png'), shin.y - PAD);
    const plantedRun = runCli(['check', '--rig', join(planted, 'rig'), '--parts', planted, '--out', join(planted, 'check')]);
    const before = atBends(plantedRun.out, 'knee');
    const after = atBends(fill.out, 'knee');
    const opens = (q: [number, number] | null): number => (q === null ? Number.NaN : Math.max(q[0], q[1]));
    say(
      'CK519_THE_CAP_FILLED_FROM_THE_THIGH_CLOSES_THE_STEP_THE_UNFILLED_CAP_OPENS_AT_PLUS_AND_MINUS_15_DEGREES',
      clearedParts > 0 &&
        clearedRig === clearedParts &&
        before.every((q) => opens(q) > SWEEP_R / 2) &&
        after.every((q) => opens(q) <= fillN) &&
        JSON.stringify(printed(plantedRun.out, 'knee', 0)) === '[0,0]',
      `cleared ${clearedParts} cap px in parts/ and ${clearedRig} in rig/images/; the step at -15/15, [left, right] rig px: before the fill ${JSON.stringify(before)} (by hand above ${SWEEP_R / 2} on the opening side), after it ${JSON.stringify(after)} (<= N ${fillN}); at rest before ${JSON.stringify(printed(plantedRun.out, 'knee', 0))}`,
      'issue #557 bar 2, the proof: the knee\'s boot does not reach over the knee, so the cap the half-disc took from the shin\'s layer alone was empty, and at 15 degrees the outline shows the notch the shin\'s top edge leaves — the step the eye saw at the knees. Filled from the thigh, the cap turns with the shin over that notch and the step is the floor',
    );

    const short = built('short', legRun(36), legConfig());
    const sl = line(short.fig);
    const recorded = sl?.joints[0]?.poses.map((p) => p.step_px) ?? [];
    const rows = [-15, 0, 15].map((a) => printed(short.out, 'knee', a));
    say(
      'CK520_A_SHORT_CAP_S_STEP_IS_WRITTEN_INTO_CHECK_JSON_AT_EVERY_POSE_AS_THE_ROW_PRINTS_IT',
      short.status === 0 &&
        short.out.includes('LINT "shin_r" cap at [27, 32]') &&
        recorded.length === 3 &&
        recorded.every((q, i) => q !== undefined && rows[i] !== null && q.left === (rows[i] as [number, number])[0] && q.right === (rows[i] as [number, number])[1]) &&
        sl?.status === 'PASS',
      `the narrow thigh's knee: check.json step_px ${JSON.stringify(recorded)}; the rows ${JSON.stringify(rows)}; ${SWEEP_LINE} ${sl?.status} (a reading moves no verdict)`,
      'issue #557: where the cap is short the step is the figure a reader of check.json needs beside short_px — recorded at every pose the sweep read, and still never a bar',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #493: SEAM_OVER_MOTION, every declared neighbour pair read in every animation by rig-c's seam reading — a
 * warning, never a bar. One arm on the 64x64 flat painting at scale 1 (a run pixel is a rig pixel, rigc's cell one
 * texel, one rig px), one layer `handwear-r` of colour C: the upper arm x 17..36, y 4..31 (20 px wide) over a forearm
 * x 12..41, y 32..60 (30 px wide). Chain `sleeve_r` (27, 4) -> (27, 32), tip (27, 60): the elbow at (27, 32), the
 * width across its line 30, so the cap is the disc of radius 15 about the elbow on the upper side — the layer's art
 * there, x 17..36, y 17..31, the forearm's piece; the rest of that half-disc (past the upper arm's outline) is
 * missing. The idle turns `hip`, which carries both pieces: a rigid turn, read closed by rigc's construction.
 * `bend` turns the elbow (`sleeve_r1`) from 0 to 90 degrees over 1 s, linearly; at 12 fps frame k is 7.5 k degrees.
 *
 * By hand at frame 12 (90 degrees, counter-clockwise on screen, which maps a cell centre to a cell centre): a ghost
 * cell is drawn by one piece and not the other, carried back into the band (the cap, the only art the two share at
 * rest), and the other piece's carry-back finds no drawing there at rest ({@link soGhostAt90}). Both pieces'
 * contributions are counted by that loop, from the definition, not by the code under test.
 */
const SO_FULL: RunLayerSpec[] = [{ name: 'handwear-r', depth: 0.5, rects: [{ x0: 17, y0: 4, x1: 37, y1: 32, colour: C }, { x0: 12, y0: 32, x1: 42, y1: 61, colour: C }] }];
const SO_ELBOW: [number, number] = [27, 32];
const SO_R = 15;
const SO_BEND = { spec: 'rigc-motion/1', animations: { bend: { duration: 1, loop: false, tracks: [{ bone: 'sleeve_r1', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [90] }] }] } } };

/**
 * The cut arm (`limbs`), or the same art uncut for SO03: one part on a `neckwear` layer, which no judgement line reads
 * (an uncut `handwear` part is held to swing by TIP_OVER_ROOT), with an idle that turns a bone nothing rides.
 */
function soConfig(limbs: boolean): Record<string, unknown> {
  const cfg = assembleConfig({ plan: [['arm', 'full', limbs ? 'handwear-r' : 'neckwear']], extend: [] });
  return {
    ...cfg,
    ...(limbs
      ? {
          limbs: { arm_r: { segments: [{ part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' }, { part: 'forearm_r', from: 'arm', bone: 'sleeve_r1', joint: 'elbow' }] } },
          regions: { upperarm_r: 'sleeve_r0', forearm_r: 'sleeve_r1' },
        }
      : { regions: { arm: 'sleeve_r1' } }),
    bones: [
      ...(limbs ? [] : [{ name: 'anchor', parent: 'root', at: [0, 0] }]),
      { name: 'hip', parent: 'root', at: [27, 2] },
      { chain: 'sleeve_r', parent: 'hip', points: [[27, 4], [27, 32]], tip: [27, 60] },
    ],
    motion: { duration: 1, tracks: [{ bone: limbs ? 'hip' : 'anchor', prop: 'rotate', amp: 2, period: 1, phase: 0 }], animations_from: 'animations.json' },
  };
}

/** The ghost cells at frame 12 of `bend`, from the definition: both pieces' views, every cell centre of the 64x64 grid. */
function soGhostAt90(): number {
  const [ex, ey] = SO_ELBOW;
  const upper = (x: number, y: number): boolean => x >= 17 && x < 37 && y >= 4 && y < 32;
  const fore = (x: number, y: number): boolean => x >= 12 && x < 42 && y >= 32 && y < 61;
  const cap = (x: number, y: number): boolean => upper(x, y) && y + 0.5 < ey && (x + 0.5 - ex) ** 2 + (y + 0.5 - ey) ** 2 <= SO_R * SO_R;
  const atRest = (x: number, y: number): boolean => upper(x, y) || fore(x, y) || cap(x, y);
  // Turned 90 degrees counter-clockwise on screen (y down) about the elbow: (dx, dy) -> (dy, -dx); back: (dx, dy) -> (-dy, dx).
  const back = (x: number, y: number): [number, number] => {
    const dx = x + 0.5 - ex;
    const dy = y + 0.5 - ey;
    return [ex - dy - 0.5, ey + dx - 0.5];
  };
  let n = 0;
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const [bx, by] = back(x, y);
      const foreDraws = fore(bx, by) || cap(bx, by);
      const upperDraws = upper(x, y);
      // the forearm draws it from the band, and the upper arm's view (it does not move) finds nothing there at rest
      if (foreDraws && !upperDraws && cap(bx, by) && !atRest(x, y)) n++;
      // the upper arm draws it from the band, and the forearm's view finds nothing there at rest
      else if (upperDraws && !foreDraws && cap(x, y) && !atRest(bx, by)) n++;
    }
  }
  return n;
}



/** Issue #686: named body-root declarations and the existing cell floor, fixed before the gate implementation. */
function soRootFixture(): { parts: PartsFile; rig: {
  bones: Array<{ name: string; parent?: string }>;
  slots: Array<{ name: string; bone: string; attachment: string }>;
  skins: { default: Record<string, Record<string, Record<string, unknown>>> };
} } {
  const record = (name: string, from: string, limb?: PartRecord['limb']): PartRecord => ({
    name, from, x: 0, y: 0, w: 4, h: 4, opaque_px: 16, projected_core_px: 16,
    source_px_taken: 16, refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
    ...(limb === undefined ? {} : { limb }),
  });
  // Names deliberately do not say torso, shoulder or hip: provenance and bindings, not spelling, identify the body.
  const parts: PartsFile = { rig_size: [64, 64], scale_rig_per_source: 1, ghost_px: {}, parts: [
    record('coat', 'full:topwear'), record('skirt', 'full:bottomwear'),
    record('upperarm_r', 'full:handwear-r', { name: 'arm_r', segment: 0, of: 'sleeve_r', bone: 'arm_r0' }),
    record('upperarm_l', 'full:handwear-l', { name: 'arm_l', segment: 0, of: 'sleeve_l', bone: 'arm_l0' }),
    record('thigh_r', 'full:legwear', { name: 'leg_r', segment: 0, of: 'leg_r', bone: 'leg_r0' }),
    record('thigh_l', 'full:legwear', { name: 'leg_l', segment: 0, of: 'leg_l', bone: 'leg_l0' }),
  ] };
  const slots = parts.parts.map(p => ({ name: p.name, bone: p.name === 'coat' ? 'chest' : p.name === 'skirt' ? 'hip' : String(p.limb?.bone), attachment: p.name }));
  const skin: Record<string, Record<string, Record<string, unknown>>> = {};
  for (const p of parts.parts) skin[p.name] = { [p.name]: { type: 'region', path: p.name } };
  return { parts, rig: {
    bones: [{ name: 'root' }, { name: 'hip', parent: 'root' }, { name: 'chest', parent: 'hip' },
      ...parts.parts.filter(p => p.limb !== undefined).map(p => ({ name: String(p.limb?.bone), parent: p.limb?.name.startsWith('arm') ? 'chest' : 'hip' }))],
    slots, skins: { default: skin },
  } };
}

function runMotionRootSeamCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('motion-root-seam');
  try {
    const fixture = soRootFixture();
    const partsPath = join(dir, 'parts.json');
    writeFileSync(partsPath, JSON.stringify(fixture.parts));
    const parts = readParts(partsPath);
    // Typed stock-sidecar controls, not inferred alpha contact. SO18 and RL03
    // exercise the real stock setup compile/render that supplies these rows.
    const setup = (candidates: readonly MotionSeamPair[]) => candidates.map(p => ({
      pair: p.pair, drawn: 1, banded: 1, status: 'read' as const,
    }));
    const pairs = motionSeamPairs(parts, [], fixture.rig, setup);
    const expected = ['coat|upperarm_r', 'coat|upperarm_l', 'skirt|thigh_r', 'skirt|thigh_l'];
    const covers = (ps: typeof pairs): boolean => JSON.stringify(ps.map(p => p.pair)) === JSON.stringify(expected) &&
      ps.every(p => p.root !== undefined && p.root.bone === parts.parts.find(q => q.name === p.b)?.limb?.bone &&
        p.root.parent === (p.a === 'coat' ? 'chest' : 'hip'));
    const dedup = motionSeamPairs(parts, [{ name: 'shoulder', part: 'upperarm_r', neighbour: 'coat' }], fixture.rig, setup);
    say('SO12_BODY_ROOTS_RESOLVE_BOTH_SHOULDERS_AND_HIPS_BY_PROVENANCE_AND_NAMED_CARRIERS',
      covers(pairs) && !covers(pairs.slice(1)) && dedup.length === 4 && dedup[0].pair === 'upperarm_r|coat' &&
        dedup[0].root !== undefined && dedup[0].declared.length === 2,
      JSON.stringify(pairs) + '; reversed declaration ' + JSON.stringify(dedup[0]),
      'two body carriers and four segment-zero bindings, by hand; a dropped mirror and an internal-only selector cannot cover the four new pairs.');

    type RootHit = { index: number; px: number; cell: number; box: [number, number, number, number] };
    const read = (hits: RootHit[], skip = false, ghosts: RootHit[] = [], order: RootDrawOrderReader = () => 'a', open = hits): ReturnType<typeof readMotionSeams> => {
      mkdirSync(join(dir, 'idle'), { recursive: true });
      writeFileSync(join(dir, 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: 'idle' }] }));
      const stock = (xs: RootHit[]) => xs.map(h => ({ ...h, time: h.index / 12 }));
      writeFileSync(join(dir, 'idle', 'seam.json'), JSON.stringify({ spec: 'rigc-seam/1', animation: 'idle', fps: 12,
        pairs: pairs.map((p, i) => ({ a: p.a, b: p.b, status: skip ? 'skip' : 'read', drawn: skip ? 0 : 13, banded: skip ? 0 : 13,
          opens: i === 0 ? [...new Set([...hits, ...ghosts].map(h => h.index))] : [], gap: { frames: i === 0 ? stock(hits) : [] }, ghost: { frames: i === 0 ? stock(ghosts) : [] },
          gapOpen: { frames: i === 0 ? stock(open) : [] }, gapCovered: { frames: i === 0 ? stock(hits.flatMap(h => { const px = h.px - (open.find(o => o.index === h.index)?.px ?? 0); return px > 0 ? [{ ...h, px }] : []; })) : [] },
          ghostA: { frames: [] }, ghostB: { frames: i === 0 ? stock(ghosts) : [] } })) }));
      return readMotionSeams(dir, ['idle'], 12, pairs, {}, undefined, order);
    };
    const cleanProblems: Problem[] = [];
    const clean = motionSeamLine(pairs, ['idle'], 12, read([]), undefined, cleanProblems);
    const problems: Problem[] = [];
    // A typed reader fixture, NOT a measured painting or a claim that the current guide reproduces this count.
    const tear = motionSeamLine(pairs, ['idle'], 12, read([{ index: 5, px: 4922, cell: 1, box: [0, 0, 128, 123] }]), undefined, problems);
    const ghostProblems: Problem[] = [];
    const ghostOnly = [331, 4922].map(px => motionSeamLine(pairs, ['idle'], 12,
      read([], false, [{ index: 5, px, cell: 1, box: [0, 0, 128, 123] }]), undefined, ghostProblems));
    const ghostPrinted = ghostOnly.map(line => motionSeamLines(line).join('\n'));
    const names = problems.map(p => p.code + ' ' + p.object + ' ' + p.detail).join(' | ');
    const failed = (line: MotionSeamLine, ps: Problem[]): boolean => line.status === 'FAIL' && line.roots?.status === 'FAIL' &&
      ps.some(p => p.code === 'CHECK_SEAM_OVER_MOTION') &&
      JSON.stringify(barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: line })) === JSON.stringify([MOTION_SEAM_LINE]);
    say('SO13_A_ROOT_TEAR_IS_A_NAMED_BAR_FAILURE_WITH_ITS_ACTUAL_READER_FIGURES',
      clean.status === 'CLEAR' && clean.roots?.status === 'PASS' && cleanProblems.length === 0 && failed(tear, problems) &&
        clean.roots.mode === 'gap-open+under-ghost' && ghostProblems.length === 0 &&
        ghostOnly.every((line, i) => line.roots?.status === 'PASS' && line.roots.mode === 'gap-open+under-ghost' && line.rows[0].opens.length === 0 &&
          line.rows[0].cells?.[0].overGhost === [331, 4922][i] && line.rows[0].cells?.[0].under === 'a' &&
          barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: line }).length === 0 &&
          ghostPrinted[i].includes('INFO seam') && ghostPrinted[i].includes('counted 0') && !ghostPrinted[i].includes('FAIL seam')) &&
        !failed(tear, []) && !failed({ ...tear, status: 'CLEAR' }, problems) &&
        ['coat|upperarm_r', 'idle', '5', '4922', '128', '123', 'cell'].every(s => names.includes(s)),
      names + '; clean ' + JSON.stringify(clean.roots) + '; ghost-only ' + JSON.stringify(ghostOnly.map(line => line.rows[0])) + '; bars ' + barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: tear }),
      'frame5 has4922 GAP cells in a128x123 box at cell1, so the unchanged floor is128. The OVER-owned ghost counts331/4922 remain excluded after explicit per-frame order resolution; UNDER exposure is measured separately.');

    const edgeResults = [1, 0.5].map(cell => {
      const low = motionSeamLine(pairs, ['idle'], 12, read([{ index: 0, px: 8, cell, box: [17, -9, 17 + 8 * cell, -9 + 2 * cell] }]));
      const high = motionSeamLine(pairs, ['idle'], 12, read([{ index: 0, px: 9, cell, box: [17, -9, 17 + 8 * cell, -9 + 2 * cell] }]));
      return low.roots?.status === 'PASS' && low.rows[0].under_floor.join(',') === '0' && high.roots?.status === 'FAIL';
    });
    const unavailable = motionSeamLine(pairs, ['idle'], 12, read([], true));
    const absent = motionSeamLine(pairs, ['idle'], 12, []);
    const noAnimation = motionSeamLine(pairs, [], 12, []);
    say('SO14_ROOTS_KEEP_THE_CELL_FLOOR_AND_UNAVAILABLE_IS_NOT_A_MEASURED_ZERO',
      edgeResults.every(Boolean) && unavailable.roots?.status === 'SKIP' && Boolean(unavailable.roots.reason) &&
        absent.roots?.status === 'SKIP' && Boolean(absent.roots.reason) && noAnimation.roots?.status === 'SKIP' && Boolean(noAnimation.roots.reason),
      'cell1/cell0.5 equality and +1 ' + edgeResults + '; no band ' + JSON.stringify(unavailable.roots) + '; no row ' + JSON.stringify(absent.roots),
      'translated boxes are 8 cells long at either cell size; equality is below the existing strict floor. No band, no returned row and no animation each name the unavailable reading.');

    // Public synthetic stock cells, counted by hand: coverage is not a bbox exemption.
    const boxHit: RootHit = { index: 12, px: 60, cell: 1, box: [0, 0, 44, 10] };
    const nearlyCovered = read([boxHit], false, [], () => 'a', [{ ...boxHit, px: 10, box: [0, 0, 2, 5] }]);
    const rawWorld: MotionSeamWorldRow[] = [];
    readMotionSeams(dir, ['idle'], 12, pairs, {}, rawWorld, () => 'a');
    const tiny = [1, 2, 3].map(px => motionSeamLine(pairs, ['idle'], 12,
      read([{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }], false, [], () => 'a', [{ index: 0, px, cell: 1, box: px === 1 ? [0, 0, 1, 1] : [0, 0, 2, 2] }])));
    const underPositive = motionSeamLine(pairs, ['idle'], 12,
      read([], false, [{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }], () => 'b'));
    const overNegative = motionSeamLine(pairs, ['idle'], 12,
      read([], false, [{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }], () => 'a'));
    say('SO20_OPEN_CELLS_REPLACE_WHOLE_BOX_EXEMPTION_AND_TINY_BOX_KEEPS_ITS_FLOOR',
      nearlyCovered[0].max_px === 0 && nearlyCovered[0].cells?.[0].gapOpen === 10 && nearlyCovered[0].cells?.[0].gapCovered === 50 && nearlyCovered[0].cells?.[0].floor === 44 &&
      rawWorld[0].gap.max_px === 60 && tiny.map(line => line.roots?.status).join(',') === 'PASS,PASS,FAIL' &&
      tiny.every(line => line.rows[0].cells?.[0].floor === 2) && tiny[2].rows[0].px[0] === 3 && underPositive.roots?.status === 'FAIL' && overNegative.roots?.status === 'PASS',
      soRootDiagnostic({ nearlyCovered, tiny: tiny.map(line => line.rows[0]), under: underPositive.rows[0], over: overNegative.rows[0] }),
      'public synthetic 44x10 box: 430/440 cells covered (~98%), raw60 contains50covered+10open; only10 count against the original floor44 even though their partition box2x5 has floor5. A2x2 box with1/2open passes floor2,3fails. UNDER ghost3fails while OVER ghost3does not. Raw reference counts remain60.');

    const orderHome = join(dir, 'orders');
    mkdirSync(join(orderHome, 'idle'), { recursive: true });
    writeFileSync(join(orderHome, 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: 'idle' }] }));
    writeFileSync(join(orderHome, 'idle', GEOMETRY_FILE), JSON.stringify({ animation: 'idle', frames: [
      { index: 0, time: 0, attachments: [{ slot: pairs[0].a }, { slot: pairs[0].b }] },
      { index: 1, time: 1 / 12, attachments: [{ slot: pairs[0].b }, { slot: pairs[0].a }] },
    ] }));
    const resolvedOrder = motionRootDrawOrderReader(orderHome);
    const reversed = { ...pairs[0], a: pairs[0].b, b: pairs[0].a };
    const orderReads = [resolvedOrder(pairs[0], 'idle', 0, 0), resolvedOrder(pairs[0], 'idle', 1, 1 / 12), resolvedOrder(reversed, 'idle', 0, 0)];
    const wrongTime = refusals(() => resolvedOrder(pairs[0], 'idle', 0, 1));
    read([boxHit]);
    const seamPath = join(dir, 'idle', 'seam.json');
    const valid = readFileSync(seamPath, 'utf8');
    const missingPartition = JSON.parse(valid) as { pairs: Array<Record<string, unknown>> };
    delete missingPartition.pairs[0].gapOpen;
    writeFileSync(seamPath, JSON.stringify(missingPartition));
    const missing = refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    const inconsistent = JSON.parse(valid) as { pairs: Array<{ gapOpen: { frames: RootHit[] } }> };
    inconsistent.pairs[0].gapOpen.frames[0].px--;
    writeFileSync(seamPath, JSON.stringify(inconsistent));
    const mismatch = refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    const invalidMetadata = ['time', 'cell'].map(field => {
      const doc = JSON.parse(valid) as { pairs: Array<{ gapOpen: { frames: Array<Record<string, unknown>> } }> };
      doc.pairs[0].gapOpen.frames[0][field] = field === 'time' ? 2 : 2;
      writeFileSync(seamPath, JSON.stringify(doc));
      return refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    });
    writeFileSync(seamPath, valid);
    read([], false, [{ index: 0, px: 3, cell: 1, box: [0, 0, 2, 2] }]);
    const absentOwner = refusals(() => readMotionSeams(dir, ['idle'], 12, pairs));
    writeFileSync(seamPath, valid);
    say('SO24_FRAME_DRAW_ORDER_AND_PARTITION_REFUSALS_ARE_READ_BY_NAME',
      orderReads.join(',') === 'a,b,b' && [wrongTime, missing, mismatch, absentOwner, ...invalidMetadata].every(e => e?.problems.some(p => p.code === 'FRAMES_SIDECAR')),
      soRootDiagnostic({ orderReads, wrongTime: codes(wrongTime), missing: codes(missing), mismatch: codes(mismatch), invalidMetadata: invalidMetadata.map(codes), absentOwner: codes(absentOwner) }),
      'stock geometry frame order switches owner; reversing pair orientation switches A/B. Wrong frame time, absent partition and inconsistent sum refuse by name, never count zero.');

    const shared = soRootFixture();
    shared.parts.parts.push({ ...shared.parts.parts[0], name: 'second_coat' });
    shared.rig.slots.push({ name: 'second_coat', bone: 'chest', attachment: 'second_coat' });
    shared.rig.skins.default.second_coat = { second_coat: { type: 'region', path: 'second_coat' } };
    const both = motionSeamPairs(shared.parts, [], shared.rig, setup);
    const one = motionSeamPairs(shared.parts, [], shared.rig, candidates => setup(candidates).map(row => row.pair.startsWith('second_coat|')
      ? { ...row, banded: 0, status: 'skip' as const } : row));
    const none = motionSeamSelection(shared.parts, [], shared.rig, candidates => setup(candidates).map(row =>
      row.pair.endsWith('|upperarm_r') ? { ...row, banded: 0, status: 'skip' as const } : row));
    const noReader = refusals(() => motionSeamPairs(shared.parts, [], shared.rig));
    const unread = refusals(() => motionSeamPairs(shared.parts, [], shared.rig, () => []));
    const undrawn = refusals(() => motionSeamPairs(shared.parts, [], shared.rig, candidates => setup(candidates).map(row => ({ ...row, drawn: 0 }))));
    const duplicate = soRootFixture();
    duplicate.rig.slots.push({ ...duplicate.rig.slots[0] });
    const missingBone = soRootFixture(); missingBone.rig.bones = missingBone.rig.bones.filter(b => b.name !== 'arm_r0');
    const wrongSlot = soRootFixture(); wrongSlot.rig.slots.find(s => s.name === 'upperarm_r')!.bone = 'hip';
    const missingDrawing = soRootFixture(); delete missingDrawing.rig.skins.default.upperarm_r;
    const missingParent = soRootFixture(); missingParent.rig.bones.find(b => b.name === 'arm_r0')!.parent = 'absent';
    const missingZero = soRootFixture();
    const orphan = missingZero.parts.parts.find(p => p.name === 'upperarm_r')!;
    orphan.limb = { name: 'arm_r', segment: 1, of: 'sleeve_r', bone: 'arm_r0', joint: 'elbow',
      cap: { at: [2, 2], width: 2, radius: 1, box: [1, 1, 2, 2], layer_px: 1, missing_px: 0 } };
    const errors = [duplicate, missingBone, wrongSlot, missingDrawing, missingParent, missingZero].map(f => refusals(() => motionSeamPairs(f.parts, [], f.rig, setup)));
    const setupDir = join(dir, 'setup-reader');
    mkdirSync(join(setupDir, 'setup'), { recursive: true });
    const setupFile = { spec: 'rigc-frames/1', sets: [{ dir: 'setup', animation: null, fps: 12, sampled: 1, written: 1, stride: 1, duration: 0 }] };
    writeFileSync(join(setupDir, 'frames.json'), JSON.stringify(setupFile));
    const setupRaw = { spec: 'rigc-seam/1', animation: null, fps: 12, pairs: both.map(p => ({ a: p.a, b: p.b,
      drawn: 1, banded: 1, status: 'read', opens: [], maxPx: 0, gap: { frames: [] }, ghost: { frames: [] } })) };
    writeFileSync(join(setupDir, 'setup', 'seam.json'), JSON.stringify(setupRaw));
    const setupRead = readMotionRootSetup(setupDir, 12, both);
    writeFileSync(join(setupDir, 'setup', 'seam.json'), JSON.stringify({ ...setupRaw, animation: 'idle' }));
    const wrongSetup = refusals(() => readMotionRootSetup(setupDir, 12, both));
    const shoulderPairs = both.filter(p => p.b === 'upperarm_r').map(p => p.a);
    const bothLine = motionSeamLine(both, ['idle'], 12, both.map(p => ({ pair: p.pair, animation: 'idle',
      status: 'read' as const, drawn: 13, banded: 13, opens: [], px: [], max_px: 0, under_floor: [] })));
    say('SO15_SETUP_ALPHA_OVERLAP_SELECTS_EVERY_BODY_AND_UNBOUND_IDENTITY_IS_REFUSED',
      errors.every(e => e?.problems.some(p => p.code === 'CHECK_MOTION_SEAM_ROOT') === true) &&
        shoulderPairs.join(',') === 'coat,second_coat' && bothLine.rows.filter(row => row.pair.endsWith('|upperarm_r')).length === 2 &&
        covers(one) && !covers(both) && setupRead.length === both.length && setupRead.every(row => row.banded === 1) && wrongSetup !== null &&
        none.unmeasuredRoots.length === 1 && none.unmeasuredRoots[0].limb === 'arm_r' &&
        none.unmeasuredRoots[0].bone === 'arm_r0' && none.unmeasuredRoots[0].parent === 'chest' &&
        none.unmeasuredRoots[0].part === 'upperarm_r' && none.unmeasuredRoots[0].candidates.join(',') === 'coat,second_coat' &&
        none.unmeasuredRoots[0].reason.includes('not measured') && !none.pairs.some(p => p.b === 'upperarm_r') &&
        noReader !== null && unread !== null && undrawn !== null && codes(errors[0]).includes('coat'),
      JSON.stringify({ both: both.map(p => p.pair), one: one.map(p => p.pair), none, unread: codes(unread),
        noReader: codes(noReader), undrawn: codes(undrawn), setupRows: setupRead.length, wrongSetup: codes(wrongSetup), bindings: errors.map(codes) }),
      'shared chest is legitimate: one positive setup band selects one pair; two select both rows; valid zero bands retain named unmeasured roots, not a refusal or measured PASS. Missing or undrawn setup data still refuses. Duplicate slots, unknown bones, wrong carrier, missing drawing/parent/segment0 still refuse; the stock setup reader rejects an animated sidecar.');

    const allZero = motionSeamSelection(shared.parts, [], shared.rig, candidates => setup(candidates).map(row => ({ ...row, banded: 0, status: 'skip' as const })));
    const zeroLine = motionSeamLine(allZero.pairs, ['idle'], 12, [], undefined, [], allZero.unmeasuredRoots);
    const zeroNoAnimation = motionSeamLine(allZero.pairs, [], 12, [], undefined, [], allZero.unmeasuredRoots);
    const selectedRows = none.pairs.map(pair => ({ pair: pair.pair, animation: 'idle', status: 'read' as const, drawn: 13, banded: 13, opens: [], px: [], max_px: 0, under_floor: [] }));
    const partialPass = motionSeamLine(none.pairs, ['idle'], 12, selectedRows, undefined, [], none.unmeasuredRoots);
    const failedProblems: Problem[] = [];
    const partialFail = motionSeamLine(none.pairs, ['idle'], 12, selectedRows.map((row, i) => i !== 0 ? row : {
      ...row, opens: [12], px: [60], max_px: 60, worst: { kind: 'gap' as const, index: 12, px: 60, cell: 1, box: [37, 4, 47, 10] as RootHit['box'] },
    }), undefined, failedProblems, none.unmeasuredRoots);
    const zeroPrinted = motionSeamLines(zeroLine);
    const partialPrinted = motionSeamLines(partialPass);
    say('SO21_ZERO_SETUP_BANDS_REMAIN_NAMED_SKIPS_AND_MEASURED_FAILURE_WINS',
      allZero.pairs.length === 0 && allZero.unmeasuredRoots.length === 4 && zeroLine.roots?.status === 'SKIP' &&
        zeroLine.status === 'SKIP' && zeroLine.roots.pairs.length === 0 && zeroLine.rows.length === 0 &&
        zeroNoAnimation.roots?.status === 'SKIP' && zeroNoAnimation.roots.unmeasured?.length === 4 &&
        allZero.unmeasuredRoots.every(root => zeroPrinted.some(line => line.includes('root pair for ' + root.limb) &&
          line.includes('SKIP') && line.includes(root.bone) && line.includes(root.parent) && root.candidates.every(name => line.includes(name)))) &&
        partialPass.roots?.status === 'SKIP' && partialPass.roots.unmeasured?.length === 1 && partialPass.roots.pairs.length === none.pairs.length &&
        partialPrinted.some(line => line.includes('gap-open+under-ghost gate SKIP')) && partialPrinted.some(line => line.includes('root pair for arm_r') && line.includes('SKIP')) &&
        partialFail.status === 'FAIL' && partialFail.roots?.status === 'FAIL' && partialFail.roots.unmeasured?.length === 1 &&
        failedProblems.some(problem => problem.code === 'CHECK_SEAM_OVER_MOTION') &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: partialPass }).length === 0 &&
        JSON.stringify(barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: partialFail })) === JSON.stringify([MOTION_SEAM_LINE]) &&
        clean.roots !== undefined && !Object.hasOwn(clean.roots, 'unmeasured') &&
        noReader !== null && unread !== null && undrawn !== null,
      soRootDiagnostic({ allZero, zero: zeroLine.roots, zeroPrinted, partialPass: partialPass.roots, partialFail: partialFail.roots, failedProblems }),
      'valid zero-band limbs keep bone, parent and candidates without fabricated pairs. All-zero and PASS-plus-SKIP are incomplete; a measured GAP60 over floor10 still fails beside a SKIP. No-animation stays SKIP; unavailable or undrawn setup data still refuses.');

    const weighted = soRootFixture();
    // Both body meshes mention hip. Influence membership must not replace their declared slot carriers.
    for (const name of ['coat', 'skirt']) weighted.rig.skins.default[name][name] = {
      type: 'mesh', path: name, weights: [[{ bone: 'hip', weight: 0.5 }, { bone: 'chest', weight: 0.5 }]],
    };
    const misleading = soRootFixture();
    misleading.parts.parts[0].from = 'full:neckwear';
    const noBody = soRootFixture();
    noBody.parts.parts = noBody.parts.parts.filter(p => p.limb !== undefined);
    const oldPairs = motionSeamPairs(noBody.parts, []);
    const rootFree = soRootFixture();
    rootFree.parts.parts = rootFree.parts.parts.map(p => { const record = { ...p }; delete record.limb; return record; });
    const legacySeams = [{ name: 'legacy body seam', part: 'coat', neighbour: 'skirt' }];
    const rootFreeLegacy = motionSeamPairs(rootFree.parts, legacySeams);
    let rootFreeSetupCalls = 0;
    const rootFreeUnread = motionSeamPairs(rootFree.parts, legacySeams, { bones: [], slots: [], skins: { default: {} } }, candidates => {
      rootFreeSetupCalls++; return setup(candidates);
    });
    say('SO16_ROOT_SELECTION_DOES_NOT_INFER_IDENTITY_FROM_NAMES_OR_MESH_INFLUENCES',
      covers(motionSeamPairs(weighted.parts, [], weighted.rig, setup)) &&
        refusals(() => motionSeamPairs(misleading.parts, [], misleading.rig, setup))?.problems.some(p => p.code === 'CHECK_MOTION_SEAM_ROOT') === true &&
        JSON.stringify(motionSeamPairs(noBody.parts, [], noBody.rig)) === JSON.stringify(oldPairs) &&
        JSON.stringify(rootFreeUnread) === JSON.stringify(rootFreeLegacy) && rootFreeSetupCalls === 0 &&
        motionSeamSelection(rootFree.parts, legacySeams).unmeasuredRoots.length === 0,
      'weighted carriers ' + JSON.stringify(motionSeamPairs(weighted.parts, [], weighted.rig, setup).map(p => p.pair)) + '; old no-body ' + JSON.stringify(oldPairs) + '; root-free unread body keeps ' + JSON.stringify(rootFreeUnread),
      'a shoulder with no eligible body provenance cannot borrow a neckwear drawing. Legacy limb-only inputs have no new body-root declaration; root-free inputs do not inspect unrelated body identity, even when an explicit seam remains.');

    const internal = [{ pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['legacy joint'] }];
    const internalRows = [{ pair: internal[0].pair, animation: 'idle', status: 'read' as const, drawn: 13, banded: 13, opens: [5], px: [4922], max_px: 4922, under_floor: [] }];
    const old = motionSeamLine(internal, ['idle'], 12, internalRows);
    const referenceRows: MotionSeamWorldRow[] = [{ pair: pairs[0].pair, animation: 'idle', status: 'read', drawn: 13, banded: 13,
      gap: { max_px: 4922, worst: { index: 5, px: 4922, cell: 1, box: [0, 0, 128, 123] } }, ghost: { max_px: 0, worst: null } }];
    const referenceOnly = { ...clean, worlds: motionSeamWorlds(true, true, () => referenceRows) };
    const printed = motionSeamLines(tear);
    say('SO17_ONLY_ACTIVE_NEW_ROOTS_GATE_AND_OLD_INTERNAL_WARNINGS_KEEP_THEIR_POLICY',
      old.status === 'WARN' && old.warnings === 1 && old.roots === undefined &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: old }).length === 0 &&
        JSON.stringify(clean.roots) === JSON.stringify(referenceOnly.roots) &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: referenceOnly }).length === 0 &&
        printed.some(l => l.startsWith(MOTION_SEAM_LINE + ': FAIL')) &&
        !printed.some(l => l.includes('WARN seam "coat|upperarm_r"')),
      'legacy ' + old.status + '/' + old.warnings + '; reference-only ' + JSON.stringify(referenceOnly.roots) + '; root output ' + printed.join(' | '),
      'a 4922-cell old internal joint stays WARN and non-gating; a still/default reference-only tear cannot replace the active clean reading. A new-root FAIL cannot be printed as an old WARN.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}



/** The visible 10x6 strip is outside the arm; their 20x6 rest overlap is unchanged. */
const SO_ROOT_BODY: RunLayerSpec = { name: 'topwear', depth: 0.6, rects: [{ x0: 7, y0: 4, x1: 37, y1: 10, colour: C }] };

/** Both drawings ride hip, including its breath: relative root motion remains closed on the idle. */
function soRootConfig(): Record<string, unknown> {
  const cfg = soConfig(true);
  (cfg.assemble as Record<string, unknown>).plan = [['coat', 'full', 'topwear'], ['arm', 'full', 'handwear-r']];
  cfg.regions = { ...(cfg.regions as Record<string, string>), coat: 'hip' };
  const motion = cfg.motion as Record<string, unknown>;
  motion.tracks = [...motion.tracks as Array<Record<string, unknown>>, { bone: 'hip', prop: 'translatey', amp: 2, period: 1, phase: 0 }];
  return cfg;
}

/** Read a named failure, not a guessed single-space rendering of failLine. */
function soRootFailureLine(out: string): boolean {
  return out.split('\n').some(line => /^\s*(?:\[check\]\s*)?FAIL\s+CHECK_SEAM_OVER_MOTION:/.test(line) &&
    line.includes('"coat|upperarm_r"') && line.includes('"shoulder"'));
}

/** Child stdout is data in a case detail, never another physical tally line. */
function soRootDiagnostic(value: Record<string, unknown>): string {
  return JSON.stringify(value);
}

/**
 * Independent covered-band oracle. At t, hip moves -15t and its arm child +15t:
 * the body is x[7-15t,37-15t], the arm stays x[17,37], and their band hull
 * x[17-15t,37] is covered (the overlap width is20-15t >=5). At t=1 only
 * x[2,7), y[4,10) draws from the body's rest band outside both arm-view rest
 * drawings:5x6=30 body-owned GHOST cells. The arm-only x[22,37), y[4,10)
 * has a body-view carry-back outside both rest drawings:15x6=90 more,120 total,
 * with no GAP. No renderer output sets this count.
 */
function soRootCoveredGhostAt(t: number): { gap: number; ghost: number; ghostA: number; ghostB: number } {
  const body = (x: number, y: number): boolean => x >= 7 && x < 37 && y >= 4 && y < 10;
  const arm = (x: number, y: number): boolean =>
    (x >= 17 && x < 37 && y >= 4 && y < 32) || (x >= 12 && x < 42 && y >= 32 && y < 61) ||
    (x >= 12 && x < 42 && y < 32 && (x - 27) ** 2 + (y - 32) ** 2 <= SO_R ** 2);
  const rest = (x: number, y: number): boolean => body(x, y) || arm(x, y);
  const band = (x: number, y: number): boolean => body(x, y) && arm(x, y);
  const d = 15 * t;
  let gap = 0, ghostA = 0, ghostB = 0;
  for (let y = -64; y < 128; y++) for (let x = -64; x < 128; x++) {
    const cx = x + 0.5, cy = y + 0.5;
    const a = body(cx + d, cy), b = arm(cx, cy);
    if (!a && !b && cx >= 17 - d && cx < 37 && cy >= 4 && cy < 10 && (rest(cx + d, cy) || rest(cx, cy))) gap++;
    else if (a && !b && band(cx + d, cy) && !rest(cx, cy)) ghostA++;
    else if (b && !a && band(cx, cy) && !rest(cx + d, cy)) ghostB++;
  }
  return { gap, ghost: ghostA + ghostB, ghostA, ghostB };
}

/** Explicit parent-space translations; the shoulder animation does not key rotation. */
function soRootShoulderTracks(kind: 'ghost' | 'gap'): Array<Record<string, unknown>> {
  const track = (bone: string, end: number): Record<string, unknown> =>
    ({ bone, property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 1, v: [end] }] });
  return kind === 'gap' ? [track('sleeve_r0', 30)] : [track('hip', -15), track('sleeve_r0', 15)];
}

/** Independent GAP oracle: the translated 20x6 band spans x17..67; body ends37, arm starts47. */
function soRootGapAt30(): number {
  const body = (x: number, y: number): boolean => x >= 7 && x < 37 && y >= 4 && y < 10;
  const arm = (x: number, y: number): boolean => x >= 17 && x < 37 && y >= 4 && y < 32;
  const rest = (x: number, y: number): boolean => body(x, y) || arm(x, y);
  let n = 0;
  for (let y = 4; y < 10; y++) for (let x = 17; x < 67; x++) {
    if (!body(x, y) && !arm(x - 30, y) && (rest(x, y) || rest(x - 30, y))) n++;
  }
  return n;
}

/** RGB-only negative: white cloth over skin, with the original fixture's exact alpha and rectangles. */
function soRootWhiteFixture(dir: string): { full: string; source: string; proof: Record<string, unknown> } {
  const white: [number, number, number] = [255, 255, 255];
  const skin: [number, number, number] = [190, 135, 100];
  const full = join(dir, 'full-white');
  writeRun(full, [...SO_FULL.map(layer => ({ ...layer, rects: layer.rects.map(rect => ({ ...rect, colour: skin })) })),
    { ...SO_ROOT_BODY, rects: SO_ROOT_BODY.rects.map(rect => ({ ...rect, colour: white })) }]);
  const original = readLayers(join(dir, 'full'));
  const layers = readLayers(full);
  const painting = flatPainting();
  const sx = painting.width / layers.canvas.w, sy = painting.height / layers.canvas.h;
  // The ghost variant's explicit plan draws arm then coat. Use decoded PNGs and
  // manifest coordinates at the actual run->source scale; preserve source alpha.
  const sourceOrder = ['handwear-r', 'topwear'].map(name => layers.layers.find(layer => layer.name === name)!);
  for (const layer of sourceOrder) for (let y = 0; y < painting.height; y++) for (let x = 0; x < painting.width; x++) {
    const lx = Math.floor(x / sx) - layer.left, ly = Math.floor(y / sy) - layer.top;
    if (lx < 0 || ly < 0 || lx >= layer.pixels.width || ly >= layer.pixels.height) continue;
    const from = (ly * layer.pixels.width + lx) * 4, at = (y * painting.width + x) * 4;
    const alpha = layer.pixels.data[from + 3] / 255;
    for (let channel = 0; channel < 3; channel++) painting.data[at + channel] =
      Math.round(layer.pixels.data[from + channel] * alpha + painting.data[at + channel] * (1 - alpha));
  }
  const source = join(dir, 'painting-white.png');
  writeFileSync(source, encodePngBytes(painting));
  const decodedPainting = readPng(source);
  const sample = (layer: Layer, colour: readonly number[]): { at: [number, number]; rgba: number[]; matches: boolean } | null => {
    for (let y = 0; y < layer.pixels.height; y++) for (let x = 0; x < layer.pixels.width; x++) {
      if (layer.pixels.data[(y * layer.pixels.width + x) * 4 + 3] !== 255) continue;
      const px = Math.floor((layer.left + x + 0.5) * sx), py = Math.floor((layer.top + y + 0.5) * sy);
      const at = (py * decodedPainting.width + px) * 4;
      const rgba = Array.from(decodedPainting.data.slice(at, at + 4));
      if (colour.every((v, c) => rgba[c] === v)) return { at: [px, py], rgba, matches: rgba[3] === 255 };
    }
    return null;
  };
  const whiteSource = sample(sourceOrder[1], white), skinSource = sample(sourceOrder[0], skin);
  const sameAlpha = (a: Raster, b: Raster): boolean => a.width === b.width && a.height === b.height &&
    a.data.every((v, i) => i % 4 !== 3 || v === b.data[i]);
  const literal = (name: string, colour: readonly number[]): boolean => {
    const layer = layers.layers.find(l => l.name === name);
    return layer !== undefined && layer.opaquePx > 0 && layer.pixels.data.every((v, i, data) =>
      i % 4 === 3 || data[i - i % 4 + 3] === 0 || v === colour[i % 4]);
  };
  const alphaEqual = layers.layers.every(layer => {
    const old = original.layers.find(l => l.name === layer.name);
    return old !== undefined && layer.left === old.left && layer.top === old.top &&
      layer.right === old.right && layer.bottom === old.bottom && sameAlpha(layer.pixels, old.pixels);
  });
  return { full, source, proof: { white, skin, whiteInput: literal('topwear', white), skinInput: literal('handwear-r', skin),
    alphaAndBoxesEqual: alphaEqual, paintingAlphaEqual: sameAlpha(decodedPainting, flatPainting()),
    paintingRGBSourceConsistent: whiteSource?.matches === true && skinSource?.matches === true,
    sourceSamples: { whiteSource, skinSource }, sourceOrder: sourceOrder.map(layer => layer.name),
    inputTags: layers.layers.map(layer => layer.name), runToSource: [sx, sy] } };
}

function soRootHasGhostInfo(out: string, cells: number): boolean {
  return out.split('\n').some(line => line.includes('INFO seam "coat|upperarm_r" in "shoulder" frame ') && line.includes('ghost ' + cells + ';') &&
    line.includes('UNDER b ghost '));
}

/** Issue #708: use the real producer on SO18's already assembled flat parts; no extra CLI render/build. */
function runMotionRootTurnCases(home: string, configPath: string, full: string, head: string,
  say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const P = readPartSet(home);
  const cfg = loadConfigAndAnimations(configPath).config;
  const parts = readParts(join(home, 'parts.json'));
  const images = new Map(parts.parts.map(part => [part.name, readPng(join(home, 'parts', part.name + '.png'))]));
  const proposed = draftTurn(P, readRuns(full, head), cfg);
  if (proposed.turn === null) {
    say('SO22_GENERATED_BODY_TURN_CHILD_KEEPS_ITS_NAMED_ROOT_CARRIER', false, JSON.stringify(proposed),
      'the actual layer depths must produce a turn before testing its generated identity child; no substitute pivot');
    return;
  }
  const turn = proposed.turn;
  const plain = buildRig(cfg, parts, images);
  const turned = buildRig({ ...cfg, turn }, parts, images);
  const doc = (rig: RigSpec): Record<string, unknown> => JSON.parse(rigJsonText(rig)) as Record<string, unknown>;
  // These are typed setup-policy rows only. SO18 and the public #708 comparison measure stock bands.
  const setup = (candidates: readonly MotionSeamPair[]) => candidates.map(pair => ({ pair: pair.pair, drawn: 1, banded: 1, status: 'read' as const }));
  const selected = (rig: Record<string, unknown>) => motionSeamSelection(parts, [], rig, setup);
  const a = selected(doc(plain.rig));
  let b: ReturnType<typeof selected> | null = null;
  const error = refusals(() => { b = selected(doc(turned.rig)); });
  const body = parts.parts.find(part => part.name === 'coat');
  const parent = plain.rig.slots.find(slot => slot.name === 'coat')?.bone;
  const namedTwin = parent === undefined ? '' : turnTwin('coat', parent);
  const generated = turned.turn?.find(row => row.part === 'coat');
  const expectedChild = turned.rig.bones.find(bone => bone.name === namedTwin);
  const atPivot = buildRig({ ...cfg, turn: { ...turn, pivot: turn.depths.coat } }, parts, images);
  const pivotSelection = selected(doc(atPivot.rig));
  const zero = motionSeamSelection(parts, [], doc(turned.rig), candidates => setup(candidates).map(row => ({ ...row, banded: 0, status: 'skip' as const })));
  const zeroLine = motionSeamLine(zero.pairs, ['idle'], 12, [], undefined, [], zero.unmeasuredRoots);
  const expected = a.pairs.map(pair => ({ pair: pair.pair, root: pair.root }));
  // A second legitimate body on the same carrier, made by the same producer, must not be guessed away.
  const second = { ...parts, parts: [...parts.parts, { ...body!, name: 'second_coat' }] };
  const moreImages = new Map(images); moreImages.set('second_coat', images.get('coat')!);
  const moreCfg = { ...cfg, regions: { ...cfg.regions, second_coat: cfg.regions.coat } };
  const both = buildRig({ ...moreCfg, turn: { ...turn, depths: { ...turn.depths, second_coat: turn.depths.coat } } }, second, moreImages);
  const mixed = buildRig({ ...moreCfg, turn }, second, moreImages);
  const selectMore = (rig: RigSpec) => motionSeamSelection(second, [], doc(rig), setup).pairs.filter(pair => pair.root !== undefined).map(pair => pair.pair);
  const bothPairs = selectMore(both.rig), mixedPairs = selectMore(mixed.rig);
  const actual = b as ReturnType<typeof selected> | null;
  say('SO22_GENERATED_BODY_TURN_CHILD_KEEPS_ITS_NAMED_ROOT_CARRIER',
    error === null && body?.from === 'full:topwear' && parent === 'hip' && generated !== undefined && generated.fraction !== 0 &&
      generated.twins.some(twin => twin.bone === parent && twin.twin === namedTwin) &&
      expectedChild?.parent === parent && expectedChild.x === 0 && expectedChild.y === 0 &&
      turned.rig.slots.find(slot => slot.name === 'coat')?.bone === namedTwin &&
      JSON.stringify(actual?.pairs.map(pair => ({ pair: pair.pair, root: pair.root }))) === JSON.stringify(expected) &&
      JSON.stringify(pivotSelection.pairs) === JSON.stringify(a.pairs) && atPivot.rig.slots.find(slot => slot.name === 'coat')?.bone === parent &&
      bothPairs.join(',') === 'coat|upperarm_r,second_coat|upperarm_r' && JSON.stringify(bothPairs) === JSON.stringify(mixedPairs) &&
      zero.pairs.every(pair => pair.root === undefined) && zero.unmeasuredRoots.length === 1 && zeroLine.roots?.status === 'SKIP',
    JSON.stringify({ proposed, parent, namedTwin, generated, expected, actual, error: codes(error), bothPairs, mixedPairs, zero: zeroLine.roots }),
    'actual buildRig/applyTurn output, using the same real assembled SO18 parts and exported proposal depth reader: the generated body twin preserves original named carrier/pair identity. Pivot0 emits no body twin; both/mixed eligible bodies remain selected; valid zero setup bands remain named SKIP, not identity refusal.');

  const faults: Array<[string, (rig: Record<string, unknown>) => void]> = [
    ['wrong-parent', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === namedTwin)!.parent = 'root'; }],
    ['duplicate-twin', rig => { const bones = rig.bones as Array<Record<string, unknown>>; bones.push({ ...bones.find(bone => bone.name === namedTwin)! }); }],
    ['translated-child', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === namedTwin)!.x = 1; }],
    ['rotated-child', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === namedTwin)!.rotation = 1; }],
    ['unknown-binding', rig => { (rig.slots as Array<Record<string, unknown>>).find(slot => slot.name === 'coat')!.bone = 'not_the_carrier'; }],
    ['missing-transform', rig => { rig.constraints = (rig.constraints as Array<Record<string, unknown>>).filter(c => c.name !== turnConstraintName('coat')); }],
    ['duplicate-transform', rig => { const cs = rig.constraints as Array<Record<string, unknown>>; cs.push({ ...cs.find(c => c.name === turnConstraintName('coat'))! }); }],
    ['wrong-transform-source', rig => { (rig.constraints as Array<Record<string, unknown>>).find(c => c.name === turnConstraintName('coat'))!.source = 'hip'; }],
    ['wrong-local-source', rig => { (rig.constraints as Array<Record<string, unknown>>).find(c => c.name === turnConstraintName('coat'))!.localSource = false; }],
    ['wrong-transform-property', rig => { (rig.constraints as Array<Record<string, unknown>>).find(c => c.name === turnConstraintName('coat'))!.properties = { y: { to: { x: { scale: 1 } } } }; }],
    ['missing-control', rig => { rig.bones = (rig.bones as Array<Record<string, unknown>>).filter(bone => bone.name !== TURN_BONE); }],
    ['wrong-control-parent', rig => { (rig.bones as Array<Record<string, unknown>>).find(bone => bone.name === TURN_BONE)!.parent = 'hip'; }],
    ['duplicate-body-slot', rig => { const slots = rig.slots as Array<Record<string, unknown>>; slots.push({ ...slots.find(slot => slot.name === 'coat')! }); }],
  ];
  const refused = faults.map(([name, plant]) => {
    const rig = doc(turned.rig); plant(rig);
    const err = refusals(() => selected(rig));
    return { name, refused: err?.problems.some(problem => problem.code === 'CHECK_MOTION_SEAM_ROOT') === true, problems: codes(err) };
  });
  const rootFree = { ...parts, parts: parts.parts.map(part => { const copy = { ...part }; delete copy.limb; return copy; }) };
  let rootFreeCalls = 0;
  const rootFreePairs = motionSeamPairs(rootFree, [], doc(turned.rig), () => { rootFreeCalls++; return []; });
  say('SO23_BODY_TURN_PROOF_REFUSES_SPOOFED_BINDINGS_AND_ROOT_FREE_READS_NOTHING',
    error === null && refused.every(row => row.refused) && rootFreeCalls === 0 && rootFreePairs.length === 0,
    JSON.stringify({ refused, rootFreeCalls, rootFreePairs }),
    'all faults mutate private in-memory copies of actual generated output, never tracked files or dependencies. Exact naming alone cannot prove a producer identity child; root-free parts still make no setup call.');
}

/** Stock assemble/rig/render/check and both real CLI consumers; no substituted renderer or gate. */
function runMotionRootRendererCases(home: string, legacy: { out: string; fig: Record<string, unknown> | null }, report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  const dir = join(home, 'shoulder-root');
  mkdirSync(dir, { recursive: true });
  writeRun(join(dir, 'full'), [...SO_FULL, SO_ROOT_BODY]);
  writeRun(join(dir, 'head'), FRAMED_HEAD);
  writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
  const whiteFixture = soRootWhiteFixture(dir);
  const buildOne = (name: string, kind: 'normal' | 'ghost' | 'gap') => {
    const cfg = soRootConfig();
    // Only the negative changes draw order: the white body is explicitly OVER the skin arm.
    if (kind === 'ghost') (cfg.assemble as Record<string, unknown>).plan = [['arm', 'full', 'handwear-r'], ['coat', 'full', 'topwear']];
    const animations = { ...SO_BEND.animations, ...(kind === 'normal' ? { draw_order_probe: { duration: 1, loop: false, tracks: [], drawOrder: [{ t: 0 }, { t: 0.5, offsets: [{ slot: 'coat', offset: 2 }] }, { t: 1 }] } } : { shoulder: { duration: 1, loop: false,
      tracks: soRootShoulderTracks(kind) } }) };
    (cfg.motion as Record<string, unknown>).animations_from = name + '.motion.json';
    const config = join(dir, name + '.json');
    writeFileSync(config, JSON.stringify(cfg));
    writeFileSync(join(dir, name + '.motion.json'), JSON.stringify({ spec: 'rigc-motion/1', animations }));
    const out = join(dir, name);
    const result = runCli(['build', '--config', config, '--source', kind === 'ghost' ? whiteFixture.source : join(dir, 'painting.png'),
      '--full', kind === 'ghost' ? whiteFixture.full : join(dir, 'full'), '--head', join(dir, 'head'), '--out', out]);
    return { ...result, home: out, fig: readJsonFile(join(out, 'check', 'check.json')) };
  };
  const normal = buildOne('normal', 'normal');
  const ghost = buildOne('ghost-only', 'ghost');
  const torn = buildOne('gap', 'gap');
  const line = torn.fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined;
  const normalLine = normal.fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined;
  const ghostLine = ghost.fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined;
  const normalBreath = (normal.fig?.BREATH_VISIBLE ?? {}) as Record<string, unknown>;
  const normalParts = existsSync(join(normal.home, 'parts.json')) ? readParts(join(normal.home, 'parts.json')) : null;
  const visibleCoat = normalParts?.parts.find(p => p.name === 'coat')?.visible_px ?? 0;
  const reread = join(dir, 'raw');
  const render = spawnRigc(suiteRigc(), ['render', '--candidate', join(torn.home, 'check', 'build'), '--seam', 'coat:upperarm_r', '--fps', '12', '--max', '16', '--geometry', '--out', reread]);
  const frames = readJsonFile(join(reread, 'frames.json'));
  const sets = Array.isArray(frames?.sets) ? frames.sets as Array<{ animation: string; dir: string }> : [];
  const shoulder = sets.find(s => s.animation === 'shoulder');
  const raw = shoulder === undefined ? null : readJsonFile(join(reread, shoulder.dir, 'seam.json'));
  const pair = (raw?.pairs as Array<{ gap: { frames: Array<{ index: number; px: number }> } }> | undefined)?.[0];
  const at30 = pair?.gap.frames.find(h => h.index === 12)?.px;
  const expectedGap = soRootGapAt30();
  const expectedUnderGapGhost = (37 - 17) * (10 - 4); // Public flat rest overlap, 20x6; body is UNDER.
  const expectedRootTotal = expectedGap + expectedUnderGapGhost;
  const ghostReread = join(dir, 'raw-ghost');
  const ghostRender = spawnRigc(suiteRigc(), ['render', '--candidate', join(ghost.home, 'check', 'build'), '--seam', 'coat:upperarm_r', '--fps', '12', '--max', '16', '--out', ghostReread]);
  const ghostFrames = readJsonFile(join(ghostReread, 'frames.json'));
  const ghostSets = Array.isArray(ghostFrames?.sets) ? ghostFrames.sets as Array<{ animation: string; dir: string }> : [];
  const ghostShoulder = ghostSets.find(s => s.animation === 'shoulder');
  const ghostRaw = ghostShoulder === undefined ? null : readJsonFile(join(ghostReread, ghostShoulder.dir, 'seam.json'));
  const ghostPair = (ghostRaw?.pairs as Array<{ gap: { frames: Array<{ index: number; px: number }> }; ghost: { frames: Array<{ index: number; px: number }> } }> | undefined)?.[0];
  const ghostAtEnd = ghostPair?.ghost.frames.find(h => h.index === 12)?.px;
  const independentCovered = Array.from({ length: 13 }, (_, index) => soRootCoveredGhostAt(index / 12));
  const expectedGhost = independentCovered[12].ghost;
  const rootRow = line?.rows.find(r => r.pair === 'coat|upperarm_r' && r.animation === 'shoulder');
  const ghostParts = existsSync(join(ghost.home, 'parts.json')) ? readParts(join(ghost.home, 'parts.json')) : null;
  const opaqueColours = (name: string, colour: readonly number[]): { opaque: number; literal: number; alphaEqual: boolean } => {
    if (!existsSync(join(ghost.home, 'parts', name + '.png')) || !existsSync(join(normal.home, 'parts', name + '.png'))) return { opaque: 0, literal: 0, alphaEqual: false };
    const image = readPng(join(ghost.home, 'parts', name + '.png')), old = readPng(join(normal.home, 'parts', name + '.png'));
    let opaque = 0, literal = 0;
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3] === 255) {
      opaque++; if (colour.every((v, c) => image.data[i + c] === v)) literal++;
    }
    return { opaque, literal, alphaEqual: image.width === old.width && image.height === old.height && image.data.every((v, i) => i % 4 !== 3 || v === old.data[i]) };
  };
  const whitePart = opaqueColours('coat', [255, 255, 255]), skinPart = opaqueColours('upperarm_r', [190, 135, 100]);
  const ghostRig = existsSync(join(ghost.home, 'rig', 'rig.json')) ? readJsonFile(join(ghost.home, 'rig', 'rig.json')) : null;
  const ghostSlots = Array.isArray(ghostRig?.slots) ? ghostRig.slots as Array<{ name: string }> : [];
  const overSkin = ghostSlots.findIndex(s => s.name === 'coat') > ghostSlots.findIndex(s => s.name === 'upperarm_r') && ghostSlots.some(s => s.name === 'upperarm_r');
  const keptInfo = soRootHasGhostInfo(ghost.out, expectedGhost);
  const droppedInfoRed = !soRootHasGhostInfo(ghost.out.split('\n').filter(line => !line.includes('INFO seam')).join('\n'), expectedGhost);
  const removed = line === undefined ? null : motionSeamLine(line.pairs.filter(p => p.root === undefined), line.animations, line.fps,
    line.rows.filter(r => line.pairs.some(p => p.pair === r.pair && p.root === undefined)));
  const directOut = join(dir, 'check-again');
  const direct = runCli(['check', '--rig', join(torn.home, 'rig'), '--parts', torn.home, '--out', directOut]);
  const directFig = readJsonFile(join(directOut, 'check.json'));
  say('SO18_STOCK_RENDERER_SHOULDER_GAP_AND_GHOST_MATCH_INDEPENDENT_FLAT_CELL_ORACLES',
    normal.status === 0 && normal.fig?.PASS === true && normalBreath.status === 'PASS' && visibleCoat > 0 && normalLine?.roots?.status === 'PASS' &&
      normalLine.roots.mode === 'gap-open+under-ghost' && render.status === 0 && expectedGap === 60 && at30 === expectedGap && rootRow?.opens.includes(12) === true &&
      rootRow.px[rootRow.opens.indexOf(12)] === expectedRootTotal && rootRow.worst?.kind === 'gapOpen+underGhost' && line?.roots?.status === 'FAIL' &&
      rootRow.cells?.some(c => c.index === 12 && c.gapOpen === expectedGap && c.underGhost === expectedUnderGapGhost && c.counted === expectedRootTotal) === true &&
      ghostRender.status === 0 && independentCovered.every(frame => frame.gap === 0) && expectedGhost === 120 && independentCovered[12].ghostA === 30 && independentCovered[12].ghostB === 90 && ghostAtEnd === expectedGhost &&
      ghostPair?.gap.frames.length === 0 && ghost.status === 1 && ghost.fig?.PASS === false &&
      ghostLine?.roots?.status === 'FAIL' && ghostLine.roots.mode === 'gap-open+under-ghost' &&
      ghostLine.rows.some(r => r.pair === 'coat|upperarm_r' && r.animation === 'shoulder' && r.opens.includes(12) && r.cells?.some(c => c.index === 12 && c.under === 'b' && c.underGhost === 90 && c.overGhost === 30) === true) &&
      whiteFixture.proof.whiteInput === true && whiteFixture.proof.skinInput === true &&
      whiteFixture.proof.alphaAndBoxesEqual === true && whiteFixture.proof.paintingAlphaEqual === true && whiteFixture.proof.paintingRGBSourceConsistent === true &&
      whitePart.literal > 0 && skinPart.literal > 0 && whitePart.alphaEqual && skinPart.alphaEqual && overSkin &&
      ghostParts?.parts.find(p => p.name === 'coat')?.from === 'full:topwear' &&
      ghostParts.parts.find(p => p.name === 'upperarm_r')?.from === 'full:handwear-r' && keptInfo && droppedInfoRed &&
      removed !== null && removed.roots === undefined && removed.status !== 'FAIL',
    soRootDiagnostic({ normalExit: normal.status, normalBreath, visibleCoat, normalRoot: normalLine?.roots,
      stockFrame12Gap: at30, independentGap: expectedGap, expectedUnderGapGhost, expectedRootTotal, stockFrame12Ghost: ghostAtEnd, independentGhost: expectedGhost, independentCovered, stockGhostGapFrames: ghostPair?.gap.frames,
      ghostExit: ghost.status, ghostPass: ghost.fig?.PASS, ghostRoot: ghostLine?.roots, activeRoot: rootRow, omissionMutant: removed?.status,
      whiteFixture: whiteFixture.proof, whitePart, skinPart, overSkin, keptInfo, droppedInfoRed,
      normalChild: normal.status === 0 ? undefined : normal.out, ghostChild: ghost.status === 0 ? undefined : ghost.out }),
    'translatex30 leaves an uncovered10x6 band-hull rectangle:60 GAP cells by independent integer-centre enumeration. The covered negative moves hip-15 and compensates its child+15: its hull is covered at every time, while5x6body-owned plus15x6arm-owned cells give120mixed ghost cells:90skin UNDER cells gate,30white cloth OVER cells do not; input and generated PNG readers must prove RGB/provenance and unchanged alpha. Normal remains green; the under-exposed real build must fail with the90UNDER-owned cells. Dropping the root or ghost INFO is planted red.');
  const orderOut = join(dir, 'actual-draw-order');
  const normalBuild = join(normal.home, 'check', 'build');
  const orderRender = spawnRigc(suiteRigc(), ['render', '--candidate', normalBuild, '--animation', 'draw_order_probe', '--fps', '12', '--max', '16', '--geometry', '--out', orderOut]);
  const orderManifest = readJsonFile(join(orderOut, 'frames.json'));
  const orderSet = (orderManifest?.sets as Array<{ animation: string; dir: string }> | undefined)?.find(s => s.animation === 'draw_order_probe');
  const geometry = orderSet === undefined ? null : readJsonFile(join(orderOut, orderSet.dir, GEOMETRY_FILE));
  const orderPair = normalLine?.pairs.find(p => p.pair === 'coat|upperarm_r');
  let actualOrders: string[] = [];
  let poserName = '', geometryEqualsPoser = false;
  if (orderRender.status === 0 && orderPair !== undefined && Array.isArray(geometry?.frames)) {
    const skeleton = join(normalBuild, 'skeleton.json'), atlas = join(normalBuild, 'skeleton.atlas');
    const candidate = loadRootCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'), atlasDir: normalBuild, label: 'public draw-order key control' }, { skeleton, atlas }, undefined);
    const posed = throughRootPoser(candidate.choice, p => sampleRootAnimation(p, 'draw_order_probe', 12, { geometry: true }));
    poserName = posed.poser;
    geometryEqualsPoser = JSON.stringify(geometry.frames.map(f => (f as Record<string, unknown>).attachments)) === JSON.stringify(posed.value.map(f => f.attachments));
    const reader = motionRootDrawOrderReader(orderOut);
    actualOrders = [0, 9, 12].map(index => reader(orderPair, 'draw_order_probe', index, index / 12));
  }
  say('SO25_STOCK_GEOMETRY_RESOLVES_ACTUAL_CORE_POSER_DRAW_ORDER_KEYS',
    orderRender.status === 0 && poserName === 'core' && geometryEqualsPoser && actualOrders.join(',') === 'a,b,a',
    soRootDiagnostic({ renderExit: orderRender.status, poserName, geometryEqualsPoser, actualOrders }),
    'the normal gated public fixture has a draw-order offset key moving coat from before to after upperarm_r at0.5s, then restoring at1s. Stock geometry equals actual core-poser attachments on every frame; samples0/0.75/1s give reader owners a,b,a, contradicting a static slot roster. The middle sample is inside the keyed span, not on the accumulated1/12s boundary.');
  const summary = (out: string): string =>
    out.split('\n').map(l => l.replace(/^\[check\] /, '')).find(l => l.startsWith('check: ')) ?? '';
  const reports = [legacy, normal, torn, { out: direct.out, fig: directFig }];
  const namedPlant = printedFailLine({ code: 'CHECK_SEAM_OVER_MOTION', object: 'body-root seam "coat|upperarm_r" in "shoulder"', detail: 'planted formatter witness' });
  const matcherControls = soRootFailureLine(namedPlant) && soRootFailureLine('[check] ' + namedPlant) &&
    !soRootFailureLine(namedPlant.replace('CHECK_SEAM_OVER_MOTION', 'CHECK_OTHER')) &&
    !soRootFailureLine(namedPlant.replace('coat|upperarm_r', 'coat|upperarm_l')) && !soRootFailureLine(namedPlant.replace('"shoulder"', '"idle"'));
  const rawPlant = namedPlant + '\n' + namedPlant;
  const escapedPlant = soRootDiagnostic({ child: rawPlant });
  const escapedControls = !escapedPlant.includes('\n') && rawPlant.includes('\n');
  const forwarded = matcherControls && escapedControls && torn.status === 1 && direct.status === 1 &&
    onlyFailedCheckBar(torn.fig, MOTION_SEAM_LINE) && onlyFailedCheckBar(directFig, MOTION_SEAM_LINE) &&
    JSON.stringify(barsNotMet(torn.fig ?? {})) === JSON.stringify([MOTION_SEAM_LINE]) &&
    JSON.stringify(barsNotMet(directFig ?? {})) === JSON.stringify([MOTION_SEAM_LINE]) &&
    checkBarIs(legacy.fig, MOTION_SEAM_LINE, 'no-root-gate') && checkBarIs(normal.fig, MOTION_SEAM_LINE, 'PASS') &&
    reports.every(r => summaryMatchesBarOutcomes(summary(r.out), r.fig)) &&
    [torn.out, direct.out].every(out => soRootFailureLine(out) && out.includes('check: FAIL — ') && out.includes(MOTION_SEAM_LINE + ': FAIL'));
  say('SO19_ROOT_FAILURE_REACHES_REAL_CHECK_AND_BUILD_PASS_TALLY_AND_EXIT', forwarded,
    soRootDiagnostic({ buildExit: torn.status, checkExit: direct.status, buildBars: barsNotMet(torn.fig ?? {}), checkBars: barsNotMet(directFig ?? {}),
      summaries: reports.map(r => summary(r.out)), matcherControls, escapedControls,
      children: forwarded ? undefined : { build: torn.out, check: direct.out } }),
    'real build and check both write PASS=false, retain only the new failed root bar, print its named failure and counted failed summary, and return1; escaped diagnostics cannot inject child FAIL lines into the tally.');
  runMotionRootTurnCases(normal.home, join(dir, 'normal.json'), join(dir, 'full'), join(dir, 'head'), say);
}

/** Issue #591: hand-computable sidecars fix the environment contract. */
function runMotionSeamWorldCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('seam-world-controls');
  try {
    const pairs = [{ pair: 'a|b', a: 'a', b: 'b', declared: ['fixture declaration'] }];
    const hit = (index: number, px: number, w: number, h: number) => ({ index, px, cell: 1, box: [0, 0, w, h] });
    const raw = (world: 'default' | 'still'): MotionSeamWorldRow[] => {
      const home = join(dir, world);
      mkdirSync(join(home, 'idle'), { recursive: true });
      writeFileSync(join(home, 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: 'idle' }] }));
      const gap = world === 'default' ? [hit(0, 1, 1, 1)] : [hit(1, 6, 3, 2)];
      const ghost = world === 'default' ? [hit(1, 2, 2, 1)] : [hit(2, 9, 3, 3)];
      writeFileSync(join(home, 'idle', 'seam.json'), JSON.stringify({ spec: 'rigc-seam/1', animation: 'idle', fps: 12,
        pairs: [{ a: 'a', b: 'b', status: 'read', drawn: 3, banded: 3, opens: world === 'default' ? [0, 1] : [1, 2],
          gap: { frames: gap }, ghost: { frames: ghost } }] }));
      return readMotionSeamWorldRows(home, ['idle'], 12, pairs);
    };
    const calls: string[] = [];
    const worlds = motionSeamWorlds(true, true, (world) => { calls.push(world); return raw(world); });
    const holds = (w: typeof worlds): boolean => w !== undefined &&
      JSON.stringify(w.default.wind) === '[1,0]' && JSON.stringify(w.still.wind) === '[0,0]' &&
      JSON.stringify(w.default.gravity) === '[0,1]' && JSON.stringify(w.still.gravity) === '[0,1]' &&
      w.default.rows[0]?.gap.max_px === 1 && w.default.rows[0]?.ghost.max_px === 2 &&
      w.still.rows[0]?.gap.max_px === 6 && w.still.rows[0]?.gap.worst?.index === 1 && w.still.rows[0]?.ghost.max_px === 9;
    say('SO05_PHYSICS_WORLDS_KEEP_RAW_GAP_AND_GHOST_COUNTS_EVEN_UNDER_THE_WARNING_FLOOR',
      holds(worlds) && calls.join(',') === 'default,still' && Object.keys(worlds?.default.rows[0].gap ?? {}).join(',') === 'max_px,worst',
      JSON.stringify(worlds),
      'issue #591: default has a one-cell gap and a two-cell line ghost; still has a 3x2 gap and a 3x3 ghost, by hand. Raw cell counts, not distances or new bars.');
    const missing = motionSeamWorlds(true, true, () => raw('default'));
    const swapped = worlds === undefined ? undefined : { default: worlds.still, still: worlds.default };
    const base = motionSeamLine(pairs, ['idle'], 12, []);
    const beforeBytes = JSON.stringify(base);
    const withWorlds = { ...base, worlds };
    const printed = motionSeamLines(withWorlds);
    say('SO06_MISSING_OR_SWAPPED_STILL_AND_SUPPRESSED_OUTPUT_FAIL_THE_SAME_READING',
      !holds(missing) && !holds(swapped) && printed.some(l => l.includes('world "default"') && l.includes('gap 1')) &&
        printed.some(l => l.includes('world "still"') && l.includes('gap 6')) &&
        !motionSeamLines(base).some(l => l.includes('world "still"')) &&
        barsNotMet({ gate_spine_html_green: true, [MOTION_SEAM_LINE]: withWorlds }).length === 0 && base.warnings === withWorlds.warnings && JSON.stringify(base) === beforeBytes,
      'missing still ' + holds(missing) + ', swapped ' + holds(swapped) + '; ' + printed.join(' | '),
      'planted: both callbacks reading default, labels swapped, world lines suppressed; adding a reading cannot add a bar or alter existing warning counts.');
    let untouched = 0;
    const absent = motionSeamWorlds(false, true, () => { untouched++; return raw('default'); });
    const noWind = motionSeamWorlds(true, false, raw);
    const noBand = motionSeamWorlds(true, true, () => raw('default').map(r => ({ ...r, status: 'skip' as const, banded: 0 })));
    say('SO07_NONPHYSICS_CALLS_NOTHING_AND_UNAVAILABLE_WORLDS_ARE_NAMED_SKIPS',
      absent === undefined && untouched === 0 && noWind?.still.status === 'SKIP' && noWind.still.reason?.includes('no physics constraint answers wind') === true &&
        noWind.still.rows.length === 0 && noBand?.default.status === 'SKIP' && noBand.default.reason?.includes('no band') === true,
      'nonphysics ' + String(absent) + ', calls ' + untouched + '; no wind ' + JSON.stringify(noWind?.still),
      'no physics adds no key or call; a physics rig with no wind response cannot pass a schedule rigc refuses, and no band is not a measured zero.');
    if (worlds !== undefined) {
      const kept = join(dir, 'published');
      const saved = { default: { ...worlds.default, dir: 'seam_motion/default' }, still: { ...worlds.still, dir: 'seam_motion/still' } };
      const refsHold = (w: typeof saved): boolean => (['default', 'still'] as const).every(name =>
        w[name].dir === 'seam_motion/' + name && existsSync(join(kept, w[name].dir, 'frames.json')) &&
        existsSync(join(kept, w[name].dir, 'idle', 'seam.json')));
      publishMotionSeamWorlds(kept, dir, saved, () => writeFileSync(join(kept, 'check.json'), JSON.stringify(saved)));
      const keptRaw = JSON.parse(readFileSync(join(kept, saved.still.dir, 'idle', 'seam.json'), 'utf8')) as { pairs: Array<{ gap: { frames: unknown[] } }> };
      const broken = { ...saved, still: { ...saved.still, dir: 'seam_motion/missing' } };
      say('SO10_COMPACT_WORLDS_KEEP_MAX_AND_WORST_AND_REFERENCE_REAL_RAW_SIDECARS',
        refsHold(saved) && !refsHold(broken) && keptRaw.pairs[0].gap.frames.length === 1 &&
          Object.keys(saved.still.rows[0].gap).join(',') === 'max_px,worst' && saved.still.rows[0].gap.worst?.index === 1,
        'raw references ' + refsHold(saved) + '; planted missing reference ' + refsHold(broken) + '; still raw hits ' + keptRaw.pairs[0].gap.frames.length,
        'full per-frame hits remain in the referenced rigc seam.json; adding frames to the compact kind or pointing at an absent directory fails this reading.');
      const oldCheck = readFileSync(join(kept, 'check.json'), 'utf8');
      raw('default'); raw('still');
      rmSync(join(dir, 'still', 'idle', 'seam.json'));
      const missingRaw = refusals(() => publishMotionSeamWorlds(kept, dir, saved, () => { throw new Error('must not publish missing raw'); }));
      raw('still');
      writeFileSync(join(dir, 'still', 'frames.json'), JSON.stringify({ sets: [{ animation: 'idle', dir: join(dir, 'still', 'idle') }] }));
      const absoluteRaw = refusals(() => publishMotionSeamWorlds(kept, dir, saved, () => { throw new Error('must not publish absolute frame dir'); }));
      raw('still');
      let rolledBack = false;
      try { publishMotionSeamWorlds(kept, dir, saved, () => { writeFileSync(join(kept, 'check.json'), 'partial'); throw new Error('planted publication refusal'); }); }
      catch (err) { rolledBack = (err as Error).message === 'planted publication refusal'; }
      say('SO11_MISSING_RAW_AND_FAILED_CHECK_PUBLICATION_CANNOT_LEAVE_BROKEN_REFERENCES',
        missingRaw?.problems.some(p => p.code === 'FRAMES_SIDECAR') === true && absoluteRaw?.problems.some(p => p.code === 'FRAMES_SIDECAR') === true && rolledBack && refsHold(saved) &&
          readFileSync(join(kept, 'check.json'), 'utf8') === oldCheck,
        'missing raw ' + codes(missingRaw) + '; absolute raw ' + codes(absoluteRaw) + '; rolled back ' + rolledBack + '; original check and raw references restored',
        'planted missing seam.json and an absolute frame-set directory refuse before publication; a failed check writer restores the prior directory and check bytes.');
      raw('still');
    }
    writeFileSync(join(dir, 'still', 'idle', 'seam.json'), '{}');
    const refused = refusals(() => readMotionSeamWorldRows(join(dir, 'still'), ['idle'], 12, pairs));
    say('SO08_MALFORMED_WORLD_SIDECARS_ARE_REFUSED_BY_NAME',
      refused !== null && refused.problems.some(p => p.code === 'FRAMES_SIDECAR'), codes(refused),
      'informational readings must not turn a malformed sidecar into a successful zero.');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}


/** Issue #1269: independent inventories, with no source mutation or inferred pair. */
function runRequirementsMotionSeamCases(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const parts: PartsFile = { rig_size: [8, 8], scale_rig_per_source: 1, ghost_px: {}, parts: ['cloth', 'arm', 'trim'].map(name => ({
    name, from: 'full:neckwear', x: 0, y: 0, w: 2, h: 2, opaque_px: 4, projected_core_px: 4,
    source_px_taken: 4, refused_drift_px: 0, merged_px: 0, seam_override_px: 0,
  })) };
  parts.parts.forEach(Object.freeze);
  Object.freeze(parts.parts);
  Object.freeze(parts);
  const before = serializeParts(parts);
  const path = join(dir, 'motion-only-contract.json');
  const declarations = [{ part: 'cloth', neighbour: 'arm' }];
  writeFileSync(path, JSON.stringify({ spec: REQUIREMENTS_SPEC, requirements: [], motion_seams: declarations }));
  const file = readRequirements(path);
  const selected = motionSeamSelection(parts, [], undefined, undefined, file.motion_seams).pairs;
  const pairsWrapper = motionSeamPairs(parts, [], undefined, undefined, file.motion_seams);
  const dropped = motionSeamSelection(parts, []).pairs;
  const readsDeclared = (pairs: readonly MotionSeamPair[]): boolean => pairs.length === 1 &&
    pairs[0].a === 'cloth' && pairs[0].b === 'arm' && pairs[0].declared.some(source => source.includes('requirements') && source.includes('motion_seams'));
  say('SO32_REQUIREMENTS_ONLY_MOTION_SEAMS_SELECT_FROZEN_PARTS_AND_DROPPING_THE_SOURCE_FAILS',
    readsDeclared(selected) && readsDeclared(pairsWrapper) && !readsDeclared(dropped) && dropped.length === 0 && serializeParts(parts) === before,
    `selected ${JSON.stringify(selected)}; dropped-source mutant ${JSON.stringify(dropped)}; parts bytes unchanged ${serializeParts(parts) === before}`,
    'issue #1269 premise: frozen parts select zero pairs until an external declaration is passed; config is carried only through assembly (SO31). Both selection APIs read the requirements source, and dropping it fails this predicate');

  const manifest = { ...parts, motion_seams: declarations };
  const distance = [{ name: 'old_seam', part: 'arm', neighbour: 'trim' }];
  const external = [{ part: 'arm', neighbour: 'cloth' }, { part: 'cloth', neighbour: 'trim' }];
  const union = motionSeamSelection(manifest, distance, undefined, undefined, external).pairs;
  const canonical = (pair: MotionSeamPair): string => JSON.stringify([pair.a, pair.b].sort());
  const expected = [JSON.stringify(['arm', 'cloth']), JSON.stringify(['arm', 'trim']), JSON.stringify(['cloth', 'trim'])].sort();
  const unionHolds = (pairs: readonly MotionSeamPair[]): boolean => JSON.stringify(pairs.map(canonical).sort()) === JSON.stringify(expected) &&
    pairs.find(pair => canonical(pair) === expected[0])?.declared.length === 2 &&
    pairs.some(pair => pair.declared.includes('requirement "old_seam" (seam)'));
  const duplicateMutant = [...union, { pair: 'arm|cloth', a: 'arm', b: 'cloth', declared: ['requirements.motion_seams[0]'] }];
  const lostProvenanceMutant = union.map(pair => canonical(pair) === expected[0] ? { ...pair, declared: pair.declared.slice(0, 1) } : pair);
  say('SO33_MOTION_SEAM_SOURCES_UNION_AND_REVERSED_DUPLICATES_KEEP_ALL_PROVENANCE_ONCE',
    unionHolds(union) && !unionHolds(duplicateMutant) && !unionHolds(lostProvenanceMutant) &&
      JSON.stringify(motionSeamPairs(parts, [], undefined, undefined, [])) === JSON.stringify(dropped) &&
      JSON.stringify(motionSeamPairs(manifest, [], undefined, undefined, [])) === JSON.stringify(motionSeamPairs(manifest, [])) && serializeParts(parts) === before,
    `union ${JSON.stringify(union)}; duplicate mutant accepted ${unionHolds(duplicateMutant)}; provenance mutant accepted ${unionHolds(lostProvenanceMutant)}`,
    'issue #1269 tower ruling: explicit declarations and distance requirements form a union; reversed cross-source pairs count once with both sources, [] adds nothing and inventories need not match');

  const missing = [{ part: 'cloth', neighbour: 'absent' }];
  const rejected = refusals(() => motionSeamSelection(parts, [], undefined, undefined, missing));
  const refusesMissing = (error: PartsError | null): boolean => error?.problems.some(problem => problem.code === 'REQUIREMENTS_RESOLVES' && problem.detail.includes('absent')) === true;
  say('SO34_REQUIREMENTS_MOTION_SEAMS_CANNOT_ACCEPT_A_PART_MISSING_FROM_THE_FROZEN_MANIFEST',
    refusesMissing(rejected) && !refusesMissing(null) && serializeParts(parts) === before,
    `missing-part declaration ${codes(rejected)}; accepting mutant refused ${refusesMissing(null)}`,
    'issue #1269: accepting a disagreeing name is a missing-part error under the shared declaration rules, not a new inventory-conflict rule; an accepting mutant fails the refusal predicate');
}

/** Issue #591: the injected runner observes the actual orchestration, including custom schedules. */
/**
 * Issue #941: an animation that tears the elbow on frame 7 of 13 alone — the forearm's bone translated 20 rig px
 * along the arm on that key and on no other, so frames 6 and 8 are the setup pose. A sampler that reads every
 * second, third or fourth frame from 0 never reads frame 7. `hold` keys the same bone at 0 throughout: the clean twin.
 */
const SO_TEAR_FRAME = 7;
function soTearMotion(along: number): Record<string, unknown> {
  return { spec: 'rigc-motion/1', animations: { tear: { duration: 1, loop: false, tracks: [{ bone: 'sleeve_r1', property: 'translate', keys: [
    { t: 0, v: [0, 0] }, { t: (SO_TEAR_FRAME - 1) / 12, v: [0, 0] }, { t: SO_TEAR_FRAME / 12, v: [along, 0] }, { t: (SO_TEAR_FRAME + 1) / 12, v: [0, 0] }, { t: 1, v: [0, 0] }] }] } } };
}

type SoBuilt = (label: string, limbs: boolean, patch?: Record<string, unknown>, fullRun?: string) => { status: number; out: string; fig: Record<string, unknown> | null; stage: string };

/** Issue #941: `seam_over_motion.required` — every declared pair, every frame, 0 background cells; planted, clean, undeclared and malformed. */
function runSeamRequiredCases(dir: string, built: SoBuilt, say: (name: string, ok: boolean, detail: string, why: string) => void, runCli: (args: string[]) => { status: number; out: string }): void {
  runSeamCellChecks(join(dir, 'cell-evidence'), say);
  writeFileSync(join(dir, 'anim-tear.json'), JSON.stringify(soTearMotion(20)));
  writeFileSync(join(dir, 'anim-hold.json'), JSON.stringify(soTearMotion(0)));
  const reqAt = (name: string, block: unknown): string => {
    writeFileSync(join(dir, `${name}.json`), `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], ...(block === undefined ? {} : { seam_over_motion: block }) })}\n`);
    return `${name}.json`;
  };
  const required = reqAt('seam-required', { required: true });
  const motion = (file: string): Record<string, unknown> => ({ motion: { ...(soConfig(true).motion as Record<string, unknown>), animations_from: file } });
  const explicit = {
    limbs: undefined,
    motion_seams: [{ part: 'upperarm_r', neighbour: 'forearm_r' }],
    assemble: { ...(soConfig(true).assemble as Record<string, unknown>), plan: [['upperarm_r', 'full', 'author:upperarm'], ['forearm_r', 'full', 'author:forearm']] },
  };
  const fails = (out: string): string[] => out.split('\n').map((l) => l.replace(/^\[check\] /, '').trim()).filter((l) => l.startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: `));
  const lineOf = (fig: Record<string, unknown> | null): MotionSeamLine | null => (fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined) ?? null;
  // The figure the refusal must quote, read off a fresh stock render of the undeclared build, not off the code under test.
  const gapOpenOf = (stage: string, label: string): Array<{ index: number; px: number }> => {
    const again = join(dir, `${label}-again`);
    const r = spawnRigc(suiteRigc(), ['render', '--candidate', join(stage, 'check', 'build'), '--seam', 'upperarm_r:forearm_r', '--fps', '12', '--max', '16', '--out', again]);
    if (r.status !== 0) return [];
    const fr = readJsonFile(join(again, 'frames.json'));
    const set = (Array.isArray(fr?.sets) ? fr.sets : []).find((s: Record<string, unknown>) => s.animation === 'tear') as Record<string, unknown> | undefined;
    const seam = set === undefined ? null : readJsonFile(join(again, String(set.dir), 'seam.json'));
    const pair = (seam?.pairs as Array<{ gapOpen: { frames: Array<{ index: number; px: number }> } }> | undefined)?.[0];
    return pair === undefined ? [] : pair.gapOpen.frames.map((h) => ({ index: h.index, px: h.px }));
  };
  const sampled = (frames: readonly number[]): boolean => [2, 3, 4].some((k) => frames.some((f) => f % k === 0));
  for (const [cls, label, patch, run] of [['internal-joint', 'tear-joint', {}, undefined], ['explicit', 'tear-explicit', explicit, 'full-stopped']] as const) {
    const plain = built(`${label}-plain`, true, { ...patch, ...motion('anim-tear.json') }, run);
    const planted = built(label, true, { ...patch, ...motion('anim-tear.json'), requirements: required }, run);
    const hits = gapOpenOf(plain.stage, label);
    const worst = hits.find((h) => h.index === SO_TEAR_FRAME);
    const f = fails(planted.out);
    const want = `FAIL  ${MOTION_SEAM_REQUIRED_CODE}: ${cls} seam "upperarm_r|forearm_r" in "tear" at frame ${SO_TEAR_FRAME} (t = ${SO_TEAR_FRAME * (1 / 12)}s) — background on 1 of 13 frame(s) read [${SO_TEAR_FRAME}]: found ${worst?.px ?? 'NONE'} px (rigc gapOpen cells of `;
    const req = lineOf(planted.fig)?.required;
    say(
      `SO27_REQUIRED_REFUSES_BACKGROUND_ON_ONE_UNSAMPLED_FRAME_OF_AN_${cls === 'explicit' ? 'EXPLICIT' : 'INTERNAL_JOINT'}_PAIR_BY_NAME`,
      plain.status === 0 && plain.fig?.PASS === true && lineOf(plain.fig)?.required === undefined &&
        hits.length === 1 && worst !== undefined && worst.px > 0 && !sampled(hits.map((h) => h.index)) &&
        planted.status === 1 && onlyFailedCheckBar(planted.fig, MOTION_SEAM_LINE) && f.length === 1 && f[0].startsWith(want) && f[0].includes('declares seam_over_motion.required: true') &&
        req?.status === 'FAIL' && req.failed === 1 && readMotionSeamCellSidecar(join(planted.stage, 'check'), req)?.frames.length === 1 && JSON.stringify(withoutCheckRows(req.pairs.map(({ open_frames: _evidence, ...pair }) => pair))) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: cls, frames: 26, background_frames: 1, max_px: worst.px }]) &&
        barsNotMet(planted.fig ?? {}).includes(MOTION_SEAM_LINE) && planted.out.includes('build: stopped at check'),
      `undeclared: exit ${plain.status}, PASS ${String(plain.fig?.PASS)}, required ${lineOf(plain.fig)?.required === undefined ? 'absent' : 'PRESENT'}; stock gapOpen frames ${JSON.stringify(hits)}; declared: exit ${planted.status}, ${f[0] ?? 'no refusal'}; block ${JSON.stringify(req)}`,
      `issue #941: the defect the card names, background inside the band in motion, on frame ${SO_TEAR_FRAME} of 13 alone — a frame no every-2nd, 3rd or 4th sampler reads. Undeclared it is accepted (today's warning, exit 0); under seam_over_motion.required the ${cls} pair is refused by name with the frame and the cells a fresh stock render finds there, and build emits no artifact`,
    );
    if (cls === 'explicit') {
      const clean = built('required-explicit-hold', true, { ...explicit, ...motion('anim-hold.json'), requirements: required }, run);
      const cleanLine = lineOf(clean.fig);
      const cleanRequired = cleanLine?.required;
      const cleanRequirements = clean.fig?.requirements as { summary: RequirementsSummary; lines: Record<string, RequirementLine> } | undefined;
      const summary = cleanRequirements?.summary;
      const rows = cleanLine?.rows ?? [];
      const source = readRequirements(join(dir, required));
      const parts = readParts(join(clean.stage, 'parts.json'));
      say(
        'SO31_MOTION_SEAMS_REQUIRED_READS_EVERY_FRAME_WITH_ZERO_REQUIREMENT_PASSES',
        clean.status === 0 && clean.fig?.PASS === true && source.requirements.length === 0 && source.seam_over_motion?.required === true &&
          JSON.stringify(parts.motion_seams) === JSON.stringify(explicit.motion_seams) &&
          summary?.declared === 0 && summary.measured === 0 && summary.pass === 0 && summary.fail === 0 && summary.not_measurable === 0 &&
          Object.keys(cleanRequirements?.lines ?? {}).length === 0 && cleanLine?.animations.length === 2 &&
          rows.length === 2 && rows.every(row => row.pair === 'upperarm_r|forearm_r' && row.status === 'read' && row.drawn === 13 && row.banded === 13) &&
          cleanRequired?.status === 'PASS' && cleanRequired.failed === 0 &&
          JSON.stringify(withoutCheckRows(cleanRequired.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: 'explicit', frames: 26, background_frames: 0, max_px: 0 }]) &&
          planted.status === 1 && req?.status === 'FAIL' && req.failed === 1 && req.pairs[0]?.frames === 26 && req.pairs[0]?.background_frames === 1,
        `clean exit ${clean.status}, requirements ${JSON.stringify(summary)}, required ${JSON.stringify(cleanRequired)}, rows ${JSON.stringify(rows.map(row => ({ animation: row.animation, drawn: row.drawn, banded: row.banded })))}; planted tear exit ${planted.status}, required ${JSON.stringify(req)}`,
        'issue #982: config.motion_seams carries an explicit pair with requirements: [] through assemble and build into the required background reading. Both animations are read on every frame with 0 declared requirements and 0 PASS. The existing frame-7 tear is refused through the same carrier.',
      );
      // Prepare the synthetic copy before freezing its bytes. No assembly or rig stage runs after this point.
      const frozen = join(dir, 'frozen-motion-parts');
      cpSync(clean.stage, frozen, { recursive: true, filter: source => source !== join(clean.stage, 'check') });
      const frozenPath = join(frozen, 'parts.json');
      const frozenParts = readParts(frozenPath);
      delete frozenParts.motion_seams;
      for (const part of frozenParts.parts) delete part.limb;
      writeFileSync(frozenPath, serializeParts(frozenParts));
      const frozenBytes = readFileSync(frozenPath);
      const frozenHash = createHash('sha256').update(frozenBytes).digest('hex');
      const frozenImages = frozenParts.parts.map(part => ({ path: join(frozen, partImageReference(part).path),
        bytes: readFileSync(join(frozen, partImageReference(part).path)) }));
      const frozenUnchanged = (): boolean => readFileSync(frozenPath).equals(frozenBytes) &&
        createHash('sha256').update(readFileSync(frozenPath)).digest('hex') === frozenHash &&
        frozenImages.every(image => readFileSync(image.path).equals(image.bytes));
      const declaredFile = join(dir, 'frozen-motion-requirements.json');
      const declaredBody = { spec: REQUIREMENTS_SPEC, fps: 12, requirements: [], seam_over_motion: { required: true } };
      const checkFrozen = (label: string, motionSeams?: Array<{ part: string; neighbour: string }>) => {
        writeFileSync(declaredFile, JSON.stringify({ ...declaredBody, ...(motionSeams === undefined ? {} : { motion_seams: motionSeams }) }));
        const out = join(dir, `frozen-motion-${label}`);
        const answer = runCli(['check', '--rig', join(frozen, 'rig'), '--parts', frozen, '--requirements', declaredFile, '--out', out]);
        return { ...answer, fig: readJsonFile(join(out, 'check.json')), unchanged: frozenUnchanged() };
      };
      const absent = checkFrozen('absent');
      const empty = checkFrozen('empty', []);
      const covered = checkFrozen('covered', explicit.motion_seams);
      const coveredLine = lineOf(covered.fig);
      const coveredRequired = coveredLine?.required;
      const coveredRequirements = covered.fig?.requirements as { summary: RequirementsSummary; lines: Record<string, RequirementLine> } | undefined;
      const coverageHolds = (answer: typeof covered): boolean => {
        const line = lineOf(answer.fig);
        return answer.status === 0 && answer.fig?.PASS === true && line?.pairs.length === 1 && line.pairs[0].pair === 'upperarm_r|forearm_r' &&
          line.pairs[0].declared.join(',') === 'requirements.motion_seams[0]' &&
          JSON.stringify(line.animations) === '["idle","tear"]' && line.rows.length === 2 &&
          line.rows.every(row => row.status === 'read' && row.drawn === 13 && row.banded === 13) &&
          line.required?.status === 'PASS' && line.required.failed === 0 &&
          JSON.stringify(withoutCheckRows(line.required.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: 'explicit', frames: 26, background_frames: 0, max_px: 0 }]);
      };
      say('SO35_STANDALONE_CHECK_READS_REQUIREMENTS_ONLY_COVERAGE_WITH_FROZEN_PARTS_BYTES',
        coverageHolds(covered) && !coverageHolds(absent) && !coverageHolds(empty) &&
          frozenParts.motion_seams === undefined && frozenParts.parts.every(part => part.limb === undefined) &&
          coveredRequirements?.summary.declared === 0 && coveredRequirements.summary.measured === 0 && coveredRequirements.summary.pass === 0 &&
          Object.keys(coveredRequirements.lines).length === 0 && absent.unchanged && empty.unchanged && covered.unchanged && frozenUnchanged(),
        `absent exit ${absent.status}; empty exit ${empty.status}; declared exit ${covered.status}, required ${JSON.stringify(coveredRequired)}; parts sha256 ${frozenHash}; unchanged ${frozenUnchanged()}`,
        'issue #1269: standalone check reads the requirements-only source through runCheck, with no assembly, manifest declarations, limb metadata or distance carrier; dropping the orchestration source fails the same full pair-frame coverage predicate and leaves manifest and PNG bytes intact');
      const absentFailure = fails(absent.out);
      const emptyFailure = fails(empty.out);
      say('SO36_ZERO_AND_EMPTY_REQUIREMENTS_MOTION_SEAMS_KEEP_THE_EXACT_EXISTING_REQUIRED_REFUSAL',
        absent.status === 1 && empty.status === 1 && absentFailure.length === 1 && JSON.stringify(absentFailure) === JSON.stringify(emptyFailure) &&
          absentFailure[0].startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: ${MOTION_SEAM_LINE} — is SKIP — no neighbour pair is declared`) &&
          JSON.stringify(lineOf(absent.fig)?.required) === JSON.stringify(lineOf(empty.fig)?.required) &&
          lineOf(absent.fig)?.required?.status === 'FAIL' && lineOf(absent.fig)?.pairs.length === 0 && lineOf(empty.fig)?.pairs.length === 0 &&
          absent.unchanged && empty.unchanged,
        `absent ${JSON.stringify(absentFailure)}; [] ${JSON.stringify(emptyFailure)}; required blocks identical ${JSON.stringify(lineOf(absent.fig)?.required) === JSON.stringify(lineOf(empty.fig)?.required)}`,
        'issue #1269: [] adds no pair, so the zero-source refusal and required block remain exactly the absent-source result, never a successful zero reading');

    }
  }

  // The clean twin changes the motion-seam outcome and adds the declared evidence.
  const holdPlain = built('hold-plain', true, motion('anim-hold.json'));
  const hold = built('hold', true, { ...motion('anim-hold.json'), requirements: required });
  const strip = (fig: Record<string, unknown> | null): string => {
    if (fig === null) return 'null';
    const copy = checkLegacyProjection(structuredClone(fig));
    delete copy.requirements;
    delete copy.config;
    const ln = copy[MOTION_SEAM_LINE] as Record<string, unknown> | undefined;
    if (ln !== undefined) delete ln.required;
    return JSON.stringify(copy);
  };
  const otherBars = (fig: Record<string, unknown> | null): string =>
    JSON.stringify(Object.entries(checkBarOutcomes(fig)).filter(([id]) => id !== MOTION_SEAM_LINE));
  const holdReq = lineOf(hold.fig)?.required;
  say(
    'SO28_REQUIRED_PASSES_A_SEAM_THAT_HOLDS_ON_EVERY_FRAME_AND_MOVES_NOTHING_ELSE',
    hold.status === 0 && hold.fig?.PASS === true && fails(hold.out).length === 0 &&
      holdReq?.status === 'PASS' && holdReq.failed === 0 && JSON.stringify(withoutCheckRows(holdReq.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', class: 'internal-joint', frames: 26, background_frames: 0, max_px: 0 }]) &&
      hold.out.includes(`${MOTION_SEAM_LINE} required: PASS — 1 declared pair(s) (0 body-root, 1 internal-joint, 0 explicit), 26 pair-frame(s) read`) &&
      holdPlain.status === 0 && strip(hold.fig) === strip(holdPlain.fig) && !holdPlain.out.includes(`${MOTION_SEAM_LINE} required`) &&
      checkBarIs(holdPlain.fig, MOTION_SEAM_LINE, 'no-root-gate') && checkBarIs(hold.fig, MOTION_SEAM_LINE, 'PASS') &&
      otherBars(hold.fig) === otherBars(holdPlain.fig),
    `declared: exit ${hold.status}, ${JSON.stringify(holdReq)}; undeclared twin: exit ${holdPlain.status}; legacy projection ${strip(hold.fig) === strip(holdPlain.fig) ? 'identical' : 'DIFFERENT'}; ${MOTION_SEAM_LINE} ${JSON.stringify(checkBarOutcomes(holdPlain.fig)[MOTION_SEAM_LINE])} -> ${JSON.stringify(checkBarOutcomes(hold.fig)[MOTION_SEAM_LINE])}`,
    'The required seam holds on all 26 pair-frames and changes the motion-seam outcome from SKIP to PASS. All other bar outcomes and the existing projection retain their values.',
  );

  // Nothing declared to read, and the declaration's own shape.
  const nothing = built('required-uncut', false, { requirements: required });
  const f0 = fails(nothing.out);
  const yes = built('required-yes', true, { ...motion('anim-hold.json'), requirements: reqAt('seam-yes', { required: 'yes' }) });
  const off = built('required-false', true, { ...motion('anim-tear.json'), requirements: reqAt('seam-false', { required: false }) });
  say(
    'SO29_REQUIRED_REFUSES_A_LINE_THAT_MEASURED_NOTHING_AND_ITS_SHAPE_IS_REFUSED_BY_NAME',
    nothing.status === 1 && f0.length === 1 && f0[0].startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: ${MOTION_SEAM_LINE} — is SKIP — no neighbour pair is declared`) && lineOf(nothing.fig)?.required?.status === 'FAIL' &&
      yes.status !== 0 && yes.out.includes('REQUIREMENTS_FIELD') && yes.out.includes('seam_over_motion.required') && !existsSync(join(yes.stage, 'parts.json')) &&
      off.status === 0 && off.fig?.PASS === true && lineOf(off.fig)?.required === undefined,
    `nothing declared: exit ${nothing.status}, ${f0[0] ?? 'no refusal'}; required "yes": exit ${yes.status}, ${yes.out.split('\n').find((l) => l.includes('REQUIREMENTS_FIELD'))?.trim() ?? 'no refusal'}; required false over the tear: exit ${off.status}, required ${lineOf(off.fig)?.required === undefined ? 'absent' : 'PRESENT'}`,
    'issue #941: a SKIP is never a pass, so a declared bar over a rig with no pair to read is refused naming the SKIP; "yes" is not a boolean and is refused before anything is built; false is the same as no declaration, so the tear passes as it does today',
  );

  // The reader itself: a strided set and an absent gapOpen are refused by name, never read as zero background.
  const again = join(dir, 'tear-joint-again');
  const pairs: MotionSeamPair[] = [{ pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['config.limbs.arm_r segment 1, joint "elbow"'] }];
  const refusalOf = (read: () => unknown): string => { try { read(); return 'accepted'; } catch (e) { return e instanceof PartsError ? e.problems.map((p) => `${p.code} ${p.object} ${p.detail}`).join(' | ') : String(e); } };
  const whole = refusalOf(() => readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs));
  const framesPath = join(again, 'frames.json');
  const framesText = existsSync(framesPath) ? readFileSync(framesPath, 'utf8') : '{}';
  const frames = JSON.parse(framesText) as { sets?: Array<Record<string, unknown>> };
  writeFileSync(framesPath, JSON.stringify({ ...frames, sets: (frames.sets ?? []).map((s) => s.animation === 'tear' ? { ...s, written: 7, stride: 2 } : s) }));
  const strided = refusalOf(() => readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs));
  writeFileSync(framesPath, framesText);
  const tearSet = (frames.sets ?? []).find((s) => s.animation === 'tear');
  const seamPath = join(again, String(tearSet?.dir), 'seam.json');
  const seamText = existsSync(seamPath) ? readFileSync(seamPath, 'utf8') : '{}';
  const seam = JSON.parse(seamText) as { pairs?: Array<Record<string, unknown>> };
  writeFileSync(seamPath, JSON.stringify({ ...seam, pairs: (seam.pairs ?? []).map(({ gapOpen: _g, ...p }) => p) }));
  const noGapOpen = refusalOf(() => readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs));
  writeFileSync(seamPath, seamText);
  const rows = whole === 'accepted' ? readMotionSeamBackground(again, ['idle', 'tear'], 12, pairs) : [];
  const line: MotionSeamLine = { status: 'CLEAR', fps: 12, floor: '', pairs, animations: ['idle', 'tear'], warnings: 0, rows: [] };
  const problems: Problem[] = [];
  const block: MotionSeamRequired = motionSeamRequired(line, rows, 'req.json', problems);
  say(
    'SO30_THE_BACKGROUND_READER_REFUSES_A_STRIDED_SET_AND_AN_ABSENT_GAPOPEN_AND_READS_EVERY_FRAME',
    whole === 'accepted' && rows.length === 2 && rows.every((r) => r.frames === 13) && JSON.stringify(rows.find((r) => r.animation === 'tear')?.hits.map((h) => h.index)) === `[${SO_TEAR_FRAME}]` &&
      block.status === 'FAIL' && problems.length === 1 && problems[0].object === `internal-joint seam "upperarm_r|forearm_r" in "tear" at frame ${SO_TEAR_FRAME} (t = ${SO_TEAR_FRAME * (1 / 12)}s)` &&
      strided.startsWith('FRAMES_SIDECAR ') && strided.includes('a sample is not every frame') &&
      noGapOpen.startsWith('FRAMES_SIDECAR ') && noGapOpen.includes('unavailable is not zero background'),
    `as rendered: ${whole}, ${rows.length} row(s), frames ${JSON.stringify(rows.map((r) => r.frames))}, tear hits ${JSON.stringify(rows.find((r) => r.animation === 'tear')?.hits.map((h) => h.index))}, block ${block.status}; stride 2: ${strided.slice(0, 160)}; no gapOpen: ${noGapOpen.slice(0, 160)}`,
    'issue #941: the bar reads every frame or refuses — a set rendered at a stride (a sample) and a pair with no gapOpen are FRAMES_SIDECAR refusals, never a zero; the stock render of the planted rig reads 13 frames per animation and names frame 7 alone',
  );
}

function runMotionSeamWorldIntegration(dir: string, say: (name: string, ok: boolean, detail: string, why: string) => void, original: MotionSeamLine | null): void {
  if (original === null) { say('SO09_SEAM_WORLDS_REACH_RIGC_WITHOUT_REPLACING_THE_CUSTOM_READING', false, 'no cut fixture', 'the positive fixture must build'); return; }
  const spec = join(dir, 'physics-spec');
  cpSync(join(dir, 'cut', 'rig'), spec, { recursive: true });
  const rigPath = join(spec, 'rig.json');
  const rig = JSON.parse(readFileSync(rigPath, 'utf8')) as Record<string, unknown>;
  rig.constraints = [{ type: 'physics', name: 'seam_spring', bone: 'sleeve_r1', rotate: 1, wind: 1, strength: 100, damping: 0.85, inertia: 0.5, mass: 1, mix: 1 }];
  writeFileSync(rigPath, JSON.stringify(rig));
  const env = join(dir, 'custom-world.json');
  writeFileSync(env, JSON.stringify({ spec: 'rigc-environment/1', steps: [{ t: 0, wind: [2, 0] }] }));
  const actual = rigcRunnerAt(suiteRigc(), spawnRigc);
  const calls: Array<{ world: string; rows: MotionSeamWorldRow[]; files: string[] }> = [];
  const tap: RigcRunner = args => {
    const r = actual(args);
    if (args[0] === 'render' && args.includes('--seam') && r.status === 0) {
      const given = args[args.indexOf('--environment') + 1];
      const world = !args.includes('--environment') ? 'default' : given === env ? 'custom' :
        JSON.stringify((readJsonFile(given)?.steps as Array<Record<string, unknown>> | undefined)?.[0]?.wind) === '[0,0]' ? 'still' : 'wrong';
      const dest = args[args.indexOf('--out') + 1];
      calls.push({ world, rows: readMotionSeamWorldRows(dest, ['idle', 'bend'], 12, original.pairs), files: listing(dest) });
    }
    return r;
  };
  const defaults = runCheck(spec, join(dir, 'world-default'), tap, join(dir, 'cut'), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true);
  const defaultCalls = calls.splice(0);
  const custom = runCheck(spec, join(dir, 'world-custom'), tap, join(dir, 'cut'), DEFAULT_PACK_MODE, undefined, undefined, false, false, undefined, false, env, undefined, undefined, undefined, true);
  const customCalls = calls.splice(0);
  const plain = runCheck(join(dir, 'cut', 'rig'), join(dir, 'world-plain'), tap, join(dir, 'cut'), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true);
  const plainCalls = calls.splice(0);
  const worlds = custom.motionSeam.worlds;
  const sourceMatches = worlds !== undefined && JSON.stringify(worlds.default.rows) === JSON.stringify(customCalls[1]?.rows) && JSON.stringify(worlds.still.rows) === JSON.stringify(customCalls[2]?.rows);
  const rawReferencesHold = (home: string, value: typeof worlds, reads: typeof calls): boolean => value !== undefined && (['default', 'still'] as const).every((name, i) => {
    const w = value[name];
    return w.dir === 'seam_motion/' + name && existsSync(join(home, w.dir, 'frames.json')) &&
      JSON.stringify(listing(join(home, w.dir))) === JSON.stringify(reads[i]?.files) &&
      JSON.stringify(readMotionSeamWorldRows(join(home, w.dir), ['idle', 'bend'], 12, original.pairs)) === JSON.stringify(w.rows);
  });
  say('SO09_SEAM_WORLDS_REACH_RIGC_WITHOUT_REPLACING_THE_CUSTOM_READING',
    defaultCalls.map(c => c.world).join(',') === 'default,still' && customCalls.map(c => c.world).join(',') === 'custom,default,still' && sourceMatches &&
      JSON.stringify(defaults.motionSeam.worlds) === JSON.stringify(worlds) &&
      plainCalls.map(c => c.world).join(',') === 'default' && JSON.stringify(plain.motionSeam) === JSON.stringify(original) &&
      rawReferencesHold(join(dir, 'world-default'), defaults.motionSeam.worlds, defaultCalls) &&
      rawReferencesHold(join(dir, 'world-custom'), worlds, customCalls.slice(1)) &&
      !existsSync(join(dir, 'world-plain', 'seam_motion')) && !existsSync(join(dir, 'world-custom', '_seam_motion')) &&
      JSON.stringify(custom.figures.environment) === JSON.stringify({ ...readCheckEnvironment(env), path: '../custom-world.json' }),
    'default calls ' + defaultCalls.map(c => c.world) + '; custom calls ' + customCalls.map(c => c.world) + '; plain calls ' + plainCalls.map(c => c.world) + '; raw worlds match ' + sourceMatches,
    'the current custom reading remains first, default is reused without a schedule, complete raw render files survive at deterministic relative references after scratch cleanup, and nonphysics has no extra file, call or serialized byte in the seam block.');
}

function runMotionSeamCoverageCases(
  dir: string,
  say: FixtureCaseReporter,
  runCli: (args: string[]) => { status: number; out: string },
): void {
  const size = 64;
  const width = 12;
  const rectangles = [
    { name: 'overlap_left', x: 8, y: 8 },
    { name: 'overlap_right', x: 16, y: 8 },
    { name: 'abut_left', x: 8, y: 32 },
    { name: 'abut_right', x: 20, y: 32 },
  ];
  // The first pair shares four columns at setup. The second shares an edge throughout glide.
  const rig = join(dir, 'coverage-rig');
  const images = join(rig, 'images');
  mkdirSync(images, { recursive: true });
  const art = newRaster(width, width);
  // Keep one transparent corner in each packed image.
  for (let i = 4; i < art.data.length; i += 4) art.data.set([140, 90, 70, 255], i);
  const png = encodePngBytes(art);
  const pixels = width * width - 1;
  const records: PartRecord[] = rectangles.map(({ name, x, y }) => {
    writeFileSync(join(images, `${name}.png`), png);
    return { name, x, y, w: width, h: width, from: 'full:neckwear', opaque_px: pixels,
      projected_core_px: pixels, source_px_taken: pixels, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
  });
  writeFileSync(join(rig, 'rig.json'), JSON.stringify({
    spec: 'rigc-rig/1', name: 'seam_coverage', images: 'images', skeleton: { x: 0, y: 0, width: size, height: size },
    bones: [{ name: 'root' }, { name: 'carrier', parent: 'root' }, { name: 'slider', parent: 'carrier' }],
    slots: rectangles.map(({ name }) => ({ name, bone: name === 'overlap_right' ? 'slider' : 'carrier', attachment: name })),
    skins: { default: Object.fromEntries(rectangles.map(({ name, x, y }) => [name, { [name]: {
      type: 'region', image: `${name}.png`, x: x + width / 2, y: cropToSpineY(y + width / 2, size), width, height: width,
    } }])) },
  }));
  const writeMotion = (home: string, bone: string, distance: number): void => {
    writeFileSync(join(home, 'motion.json'), JSON.stringify({
      spec: 'rigc-motion/1', archetype: 'seam_coverage', cut: 'seam_coverage', easings: {}, groups: {},
      animations: { glide: { duration: 1, loop: false, tracks: [
        { bone, property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: 1, v: [distance, 0] }] },
      ] } },
    }));
  };
  const warningRig = join(dir, 'coverage-warning-rig');
  cpSync(rig, warningRig, { recursive: true });
  writeMotion(rig, 'carrier', 1);
  writeMotion(warningRig, 'slider', width);

  const overlap = { part: 'overlap_left', neighbour: 'overlap_right' };
  const abutting = { part: 'abut_left', neighbour: 'abut_right' };
  const overlapName = 'overlap_left|overlap_right';
  const abuttingName = 'abut_left|abut_right';
  const check = (label: string, motionSeams: Array<typeof overlap>, home = rig, extra: string[] = []) => {
    const parts = join(dir, `coverage-${label}`);
    const out = join(parts, 'check');
    mkdirSync(parts);
    cpSync(images, join(parts, 'parts'), { recursive: true });
    writeParts(join(parts, 'parts.json'), { rig_size: [size, size], scale_rig_per_source: 1, ghost_px: {}, parts: records, motion_seams: motionSeams });
    const result = runCli(['check', '--rig', home, '--parts', parts, '--out', out, '--no-extremes', ...extra]);
    const fig = readJsonFile(join(out, 'check.json'));
    const line = fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined;
    const lines = result.out.split('\n').map(text => text.trim());
    return { status: result.status, fig, line, lines, passed: result.status === 0 && fig?.PASS === true,
      detail: `exit ${result.status}; ${JSON.stringify(line)}` };
  };
  const mixed = check('mixed', [overlap, abutting]);
  const abuttingOnly = check('abutting', [abutting]);
  const overlapOnly = check('overlap', [overlap]);
  const partialReason = 'one or more declared pair/animation readings are unmeasured';
  const noReadReason = 'rigc read no band on any frame of any declared pair in any animation — nothing measured, which is not a seam that held';
  const frames = 13; // One second at 12 fps, including both endpoints.
  const skipLine = `seam "${abuttingName}" in "glide": SKIP — rigc read no band on any of the ${frames} frame(s) both slots draw, so there is no seam to read`;
  const read = overlapOnly.line?.rows[0];
  const skipped = abuttingOnly.line?.rows[0];
  say('SO39_ABUTTING_ONLY_KEEPS_THE_NO_READ_SKIP',
    abuttingOnly.passed && abuttingOnly.line?.status === 'SKIP' && abuttingOnly.line.reason === noReadReason && abuttingOnly.line.warnings === 0 &&
      abuttingOnly.line.rows.length === 1 && skipped?.pair === abuttingName && skipped.animation === 'glide' &&
      skipped.status === 'skip' && skipped.drawn === frames && skipped.banded === 0 && skipped.opens.length === 0 &&
      abuttingOnly.lines.some(text => text.startsWith(`${MOTION_SEAM_LINE}: SKIP — ${noReadReason};`)) && abuttingOnly.lines.includes(skipLine),
    abuttingOnly.detail, 'Strict abutment draws both slots in every frame and keeps the existing no-band reason.');
  say('SO40_OVERLAPPING_ONLY_READS_CLEAR',
    overlapOnly.passed && overlapOnly.line?.status === 'CLEAR' && !('reason' in overlapOnly.line) && overlapOnly.line.warnings === 0 &&
      overlapOnly.line.rows.length === 1 && read?.pair === overlapName && read.animation === 'glide' &&
      read.status === 'read' && read.drawn === frames && read.banded === frames && read.opens.length === 0 &&
      overlapOnly.lines.some(text => text.startsWith(`${MOTION_SEAM_LINE}: CLEAR —`)),
    overlapOnly.detail, 'The overlapping rectangles travel together and supply a clean band on every frame.');
  say('SO41_CLEAR_AND_ABUTTING_PAIRS_REPORT_PARTIAL_SKIP',
    mixed.passed && mixed.line?.status === 'SKIP' && mixed.line.reason === partialReason && mixed.line.warnings === 0 &&
      read !== undefined && skipped !== undefined && JSON.stringify(mixed.line.rows) === JSON.stringify([read, skipped]) &&
      mixed.lines.some(text => text.startsWith(`${MOTION_SEAM_LINE}: SKIP — ${partialReason};`)) && mixed.lines.includes(skipLine),
    mixed.detail, 'The same two pair rows survive together and partial coverage prints the unmeasured pair and animation.');

  const warning = check('warning', [overlap, abutting], warningRig);
  const open = warning.line?.rows[0];
  say('SO42_A_WARNING_WINS_OVER_PARTIAL_SKIP_AND_STILL_NAMES_THE_UNREAD_PAIR',
    warning.passed && warning.line?.status === 'WARN' && !('reason' in warning.line) && warning.line.warnings === 1 &&
      warning.line.rows.length === 2 && open?.pair === overlapName && open.animation === 'glide' &&
      open.status === 'read' && open.banded > 0 && open.opens.length > 0 &&
      skipped !== undefined && JSON.stringify(warning.line.rows[1]) === JSON.stringify(skipped) &&
      warning.lines.some(text => text.startsWith(`${MOTION_SEAM_LINE}: WARN —`)) && warning.lines.includes(skipLine) &&
      warning.lines.some(text => text.startsWith(`WARN seam "${overlapName}" opens `) && text.includes(' in "glide" —')),
    warning.detail, 'Sliding one overlapping part opens its band while the abutting pair stays unmeasured.');

  const requiredPath = join(dir, 'coverage-required.json');
  writeFileSync(requiredPath, JSON.stringify({ spec: REQUIREMENTS_SPEC, fps: 12, requirements: [], seam_over_motion: { required: true } }));
  const required = check('required', [overlap, abutting], rig, ['--requirements', requiredPath]);
  const refusals = required.lines.filter(text => text.startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: `));
  say('SO43_REQUIRED_PARTIAL_COVERAGE_REFUSES_THE_UNMEASURED_PAIR_BY_NAME',
    required.status === 1 && onlyFailedCheckBar(required.fig, MOTION_SEAM_LINE) && required.line?.required?.status === 'FAIL' &&
      required.line.required.failed === 1 && refusals.length === 1 &&
      refusals[0].startsWith(`FAIL  ${MOTION_SEAM_REQUIRED_CODE}: explicit seam "${abuttingName}" in "glide" — rigc read no band on any of the ${frames} frame(s) both slots draw (status skip)`),
    `${required.detail}; ${JSON.stringify(refusals)}`, 'The required bar still refuses the unmeasured pair even though the overlapping pair reads clean.');
}

function runMotionSeamCases(report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  runMotionSeamContractCases(say, temp);
  runMotionRootSeamCases(say);
  const dir = temp('motion-seam');
  try {
    runRequirementsMotionSeamCases(dir, say);
    writeRun(join(dir, 'full'), SO_FULL);
    writeRun(join(dir, 'full-uncut'), SO_FULL.map((l) => ({ ...l, name: 'neckwear' })));
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    writeFileSync(join(dir, 'animations.json'), JSON.stringify(SO_BEND));
    const built = (label: string, limbs: boolean, patch: Record<string, unknown> = {}, fullRun?: string): { status: number; out: string; fig: Record<string, unknown> | null; stage: string } => {
      const cfg = join(dir, `${label}.json`);
      writeFileSync(cfg, JSON.stringify({ ...soConfig(limbs), ...patch }));
      const r = runCli(['build', '--config', cfg, '--source', join(dir, 'painting.png'), '--full', join(dir, fullRun ?? (limbs ? 'full' : 'full-uncut')), '--head', join(dir, 'head'), '--out', join(dir, label)]);
      return { ...r, stage: join(dir, label), fig: readJsonFile(join(dir, label, 'check', 'check.json')) };
    };
    const cut = built('cut', true);
    const whole = built('whole', false);
    // Independent authored pieces declare a seam without config.limbs' distinct one-source-bone contract.
    writeRun(join(dir, 'full-stopped'), [
      { name: 'author:upperarm', depth: 0.5, rects: [SO_FULL[0].rects[0]] },
      { name: 'author:forearm', depth: 0.6, rects: [SO_FULL[0].rects[1], { x0: 17, y0: 17, x1: 37, y1: 32, colour: C }] },
    ]);
    runStoppedMotionSeamCase(say, patch => built('stopped', true, {
      ...patch,
      limbs: undefined,
      motion_seams: [{ part: 'upperarm_r', neighbour: 'forearm_r' }],
      assemble: { ...(soConfig(true).assemble as Record<string, unknown>), plan: [['upperarm_r', 'full', 'author:upperarm'], ['forearm_r', 'full', 'author:forearm']] },
    }, 'full-stopped'));
    const lines = (out: string): string[] => out.split('\n').map((l) => l.replace(/^\[check\] /, ''));
    const line = (fig: Record<string, unknown> | null): MotionSeamLine | null => (fig?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined) ?? null;
    const ln = line(cut.fig);
    const bendRow = ln?.rows.find((r) => r.animation === 'bend');
    const idleRow = ln?.rows.find((r) => r.animation === 'idle');
    const warns = (ls: readonly string[]): string[] => ls.filter((l) => l.trimStart().startsWith('WARN seam '));

    // rigc's own reading of the same build, read again here with the floor's definition written out a second time.
    const again = join(dir, 'again');
    const r = spawnRigc(suiteRigc(), ['render', '--candidate', join(dir, 'cut', 'check', 'build'), '--seam', 'upperarm_r:forearm_r', '--fps', '12', '--max', '16', '--out', again]);
    const seamOf = (anim: string): Record<string, unknown> | null => {
      const fr = readJsonFile(join(again, 'frames.json'));
      const set = (Array.isArray(fr?.sets) ? fr.sets : []).find((s: Record<string, unknown>) => s.animation === anim) as Record<string, unknown> | undefined;
      return set === undefined ? null : readJsonFile(join(again, String(set.dir), 'seam.json'));
    };
    type Hit = { index: number; px: number; cell: number; box: number[] };
    const hitsOf = (anim: string): Hit[] => {
      const p = (seamOf(anim)?.pairs as Array<Record<string, { frames: Hit[] }>> | undefined)?.[0];
      return p === undefined ? [] : [...p.gap.frames, ...p.ghost.frames];
    };
    const bendHits = hitsOf('bend');
    const thick = (h: Hit): boolean => h.px > Math.round(Math.max(h.box[2] - h.box[0], h.box[3] - h.box[1]) / h.cell);
    const byHand = [...new Set(bendHits.filter(thick).map((h) => h.index))].sort((a, b) => a - b);
    const named = [...new Set(bendHits.map((h) => h.index))].sort((a, b) => a - b);
    const at12 = Math.max(0, ...bendHits.filter((h) => h.index === 12).map((h) => h.px));
    const ghost90 = soGhostAt90();
    const wantWarn = bendRow === undefined ? '' : motionSeamWarnText(bendRow);
    const cutWarns = warns(lines(cut.out));
    say(
      'SO01_A_LIMB_BENT_PAST_ITS_PAINTED_CAP_WARNS_WITH_ITS_FRAMES_AND_CELLS_AND_CHECK_STILL_PASSES',
      r.status === 0 &&
        cut.status === 0 &&
        cut.fig?.PASS === true &&
        checkBarIs(cut.fig, MOTION_SEAM_LINE, 'no-root-gate') && failedCheckBars(cut.fig).length === 0 &&
        ln !== null &&
        ln.status === 'WARN' &&
        ln.warnings === 1 &&
        JSON.stringify(withoutCheckRows(ln.pairs)) === JSON.stringify([{ pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['config.limbs.arm_r segment 1, joint "elbow"'], joints: ['elbow'] }]) &&
        JSON.stringify(ln.animations) === '["idle","bend"]' &&
        idleRow !== undefined &&
        idleRow.status === 'read' &&
        idleRow.opens.length === 0 &&
        idleRow.under_floor.length === 0 &&
        bendRow !== undefined &&
        byHand.length > 0 &&
        !named.includes(0) &&
        byHand.includes(12) &&
        at12 === ghost90 &&
        JSON.stringify(bendRow.opens) === JSON.stringify(byHand) &&
        JSON.stringify(bendRow.under_floor) === JSON.stringify(named.filter((f) => !byHand.includes(f))) &&
        bendRow.px[bendRow.opens.indexOf(12)] === ghost90 &&
        bendRow.max_px === Math.max(...bendRow.px) &&
        cutWarns.length === 1 &&
        cutWarns[0].trim() === wantWarn &&
        wantWarn.startsWith(`WARN seam "upperarm_r|forearm_r" opens on ${byHand.length} frame(s) [`) &&
        wantWarn.includes(` max ${bendRow.max_px} px in "bend" — over the one-cell floor`) &&
        lines(cut.out).some((l) => l.startsWith(`  ${MOTION_SEAM_LINE}: WARN — 1 declared pair(s) in 2 animation(s) (idle, bend)`) && l.includes('1 warning(s), never a bar') && l.includes(MOTION_SEAM_FLOOR)) &&
        lines(cut.out).some((l) => l.startsWith('check: PASS; ') && l.endsWith('; 1 warning(s) (SEAM_OVER_MOTION, not a bar)')) &&
        barsNotMet(cut.fig ?? {}).length === 0,
      `check exit ${cut.status}, PASS ${String(cut.fig?.PASS)}; ${ln === null ? 'no line' : `${ln.status}, ${ln.warnings} warning(s)`}; idle ${idleRow === undefined ? 'absent' : `opens ${JSON.stringify(idleRow.opens)}, under ${JSON.stringify(idleRow.under_floor)}`}; bend rigc names ${JSON.stringify(named)}, over the floor by the definition ${JSON.stringify(byHand)}, the line ${JSON.stringify(bendRow?.opens)} px ${JSON.stringify(bendRow?.px)}; frame 12 rigc ${at12} cells, by hand ${ghost90}; ${cutWarns[0]?.trim() ?? 'no WARN line'}`,
      "issue #493 bar 1: the cap the layer paints is the upper arm's 20 px of a 30 px half-disc, so a bend swings it clear of the upper arm's outline and the upper arm's band clear of the forearm — a ghost both ways, the warning names the frames and the cells, and check passes, since a seam opening in motion may be intended (the owner's ruling, 2026-10-18). The idle turns both pieces together, which reads closed",
    );

    // The two mutants: the line silenced (the warning suppressed), and the floor removed.
    const silent = ln === null ? [] : motionSeamLines(ln, { silent: true });
    const loud = ln === null ? [] : motionSeamLines(ln);
    const floorless = r.status === 0 && ln !== null ? readMotionSeams(again, ['idle', 'bend'], 12, ln.pairs, { noFloor: true }) : [];
    const floorlessBend = floorless.find((x) => x.animation === 'bend');
    say(
      'SO02_THE_WARNING_SUPPRESSED_PRINTS_NOTHING_AND_THE_FLOOR_REMOVED_REPORTS_EVERY_FRAME_RIGC_NAMES',
      warns(loud).length === 1 &&
        warns(loud)[0] === wantWarn &&
        warns(silent).length === 0 &&
        silent.length === loud.length - 1 &&
        floorlessBend !== undefined &&
        JSON.stringify(floorlessBend.opens) === JSON.stringify(named) &&
        floorlessBend.under_floor.length === 0 &&
        (bendRow?.under_floor.length ?? 0) === named.length - byHand.length,
      `the line as printed: ${warns(loud).length} WARN line(s); silenced: ${warns(silent).length}; the floor removed: bend opens ${JSON.stringify(floorlessBend?.opens)} against rigc's ${JSON.stringify(named)} (the floor holds back ${bendRow?.under_floor.length ?? 'none'})`,
      "issue #493 bar 2, the planted negatives of SO01: a line that prints its head and no WARN is what a dropped warning looks like, and SO01's predicate finds no WARN in it; with the floor removed every frame rigc names open is reported, which is what the floor exists to keep from the one-cell cracks — so the floor is seen to move something",
    );

    const wl = lines(whole.out).filter((l) => l.startsWith(`  ${MOTION_SEAM_LINE}:`));
    say(
      'SO03_WITH_NO_NEIGHBOUR_PAIR_DECLARED_THE_LINE_IS_A_SKIP_NAMING_WHY_AND_CHECK_JSON_HAS_NO_KEY',
      whole.status === 0 &&
        whole.fig?.PASS === true &&
        whole.fig !== null &&
        !(MOTION_SEAM_LINE in whole.fig) &&
        wl.length === 1 &&
        wl[0] === `  ${MOTION_SEAM_LINE}: SKIP — no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts` &&
        !lines(whole.out).some((l) => l.startsWith('check: ') && l.includes('warning(s)')),
      `exit ${whole.status}; check.json ${whole.fig !== null && MOTION_SEAM_LINE in whole.fig ? 'HAS' : 'has no'} ${MOTION_SEAM_LINE}; printed ${JSON.stringify(wl)}`,
      'issue #493 bar 3: the same art uncut, with no limbs and no requirements, declares no pair, so there is nothing to read — a SKIP by name, never a pass, with no key in check.json and no warning count in the summary',
    );

    // The pairs and the floor on their own, by hand.
    const parts = readParts(join(dir, 'cut', 'parts.json'));
    const both = motionSeamPairs(parts, [{ name: 'elbow seam', part: 'forearm_r', neighbour: 'upperarm_r' }, { name: 'other', part: 'upperarm_r', neighbour: 'hand' }]);
    const box = (w: number, h: number): [number, number, number, number] => [0, 0, w, h];
    say(
      'SO04_THE_PAIRS_ARE_THE_DECLARED_ONES_ONCE_EACH_AND_THE_FLOOR_IS_ONE_CELL_OF_THICKNESS',
      JSON.stringify(both) ===
        JSON.stringify([
          { pair: 'upperarm_r|forearm_r', a: 'upperarm_r', b: 'forearm_r', declared: ['config.limbs.arm_r segment 1, joint "elbow"', 'requirement "elbow seam" (seam)'], joints: ['elbow'] },
          { pair: 'upperarm_r|hand', a: 'upperarm_r', b: 'hand', declared: ['requirement "other" (seam)'] },
        ]) &&
        !openingOverFloor({ px: 1, cell: 1, box: box(1, 1) }) &&
        !openingOverFloor({ px: 5, cell: 1, box: box(5, 1) }) &&
        !openingOverFloor({ px: 5, cell: 1, box: box(15, 15) }) &&
        openingOverFloor({ px: 4, cell: 1, box: box(2, 2) }) &&
        openingOverFloor({ px: 3, cell: 0.5, box: box(1, 0.5) }) &&
        !openingOverFloor({ px: 2, cell: 0.5, box: box(1, 0.5) }) &&
        frameRuns([0, 1, 2, 4, 6, 7]) === '[0-2, 4, 6-7]' &&
        frameRuns([]) === '[]',
      `pairs ${JSON.stringify(both.map((p) => `${p.pair} <- ${p.declared.join(' + ')}`))}; floor: 1 in 1 ${openingOverFloor({ px: 1, cell: 1, box: box(1, 1) })}, 5 in a line of 5 ${openingOverFloor({ px: 5, cell: 1, box: box(5, 1) })}, a 2x2 block ${openingOverFloor({ px: 4, cell: 1, box: box(2, 2) })}; runs ${frameRuns([0, 1, 2, 4, 6, 7])}`,
      "a pair is a limb's two segments at a joint, or a seam requirement's two parts, and one pair however many declare it, in either order; the floor counts in rig-c's cells — a line one cell deep holds at most as many cells as its box is long, a 2x2 hole already more — so it reads the same at any cell size",
    );
    runMotionRootRendererCases(dir, cut, say);
    runMotionSeamWorldIntegration(dir, say, ln);
    runSeamRequiredCases(dir, built, say, runCli);
    runMotionSeamCoverageCases(dir, say, runCli);

    // Issue #933: openings inside the figure over motion on undeclared setup-overlapping layer pairs.
    // Positive control ("idle"): a deliberate setup gap between arm and body (x 10..15, y 20..39 inside frame_body) is
    // already transparent at frame 0 (setupUnion === 0), while collar_under (x 18..46, y 18..46 with 2px top/bottom bridges)
    // and strand_above (x 28..46, y 18..46) share the 8x28 overlap box [28, 18, 36, 46] at setup and move together (+1 px)
    // to keep the collar window (x 20..43, y 20..43) closed -> 0 openings.
    // Planted negative ("slide"): collar_under shifts -8 px and strand_above shifts +8 px at t = 0.5 s (frame 6 of 12 at 12 fps),
    // enclosing the 8x24 tear inside fillHoles(collar_under_t ∪ strand_above_t) (16x48 = 768 cells at 0.5 units/cell)
    // above the pair's 56-cell thickness floor (28 units / 0.5), naming the part above ("strand_above"),
    // the frame (frame 6), the size found (768 cells) and the size allowed (56 cells).
    // Third-part pocket control (foPocketDir): identical "slide" motion, but collar_under and strand_above are plain 18x28
    // rectangles without top/bottom bridges so the 768-cell pocket is closed at top and bottom only by the third part
    // (frame_body) and not inside fillHoles(collar_under_t ∪ strand_above_t) -> reads CLEAR (0 warnings).
    {
      const foBuildDir = join(dir, 'figure-opening');
      mkdirSync(foBuildDir, { recursive: true });
      const page = newRaster(128, 64);
      const paint = (
        target: ReturnType<typeof newRaster>,
        x0: number,
        y0: number,
        w: number,
        h: number,
        pred: (lx: number, ly: number) => boolean,
        rgb: [number, number, number],
      ): void => {
        for (let ly = 0; ly < h; ly++) {
          for (let lx = 0; lx < w; lx++) {
            if (!pred(lx, ly)) continue;
            const i = ((y0 + ly) * 128 + (x0 + lx)) * 4;
            target.data[i] = rgb[0];
            target.data[i + 1] = rgb[1];
            target.data[i + 2] = rgb[2];
            target.data[i + 3] = 255;
          }
        }
      };
      const frameBodyPred = (cx: number, cy: number): boolean => {
        if (cx < 4 || cx >= 60 || cy < 4 || cy >= 60) return false;
        const inArmBodyGap = cx >= 10 && cx <= 15 && cy >= 20 && cy <= 39;
        const inCollarWindow = cx >= 20 && cx <= 43 && cy >= 20 && cy <= 43;
        return !inArmBodyGap && !inCollarWindow;
      };
      paint(page, 0, 0, 64, 64, frameBodyPred, [70, 90, 140]);
      paint(
        page,
        64,
        0,
        28,
        28,
        (cx, cy) => cx < 18 || (cx < 27 && (cy < 2 || cy >= 26)),
        [200, 180, 170],
      );
      paint(
        page,
        96,
        0,
        18,
        28,
        (cx, cy) => cx < 8 || cx >= 17 || (cy >= 2 && cy < 26),
        [120, 80, 160],
      );
      writeFileSync(join(foBuildDir, 'skeleton.png'), encodePngBytes(page));
      writeFileSync(
        join(foBuildDir, 'skeleton.atlas'),
        [
          'skeleton.png',
          'size: 128, 64',
          'format: RGBA8888',
          'filter: Linear, Linear',
          'repeat: none',
          'frame_body',
          '  bounds: 0, 0, 64, 64',
          'collar_under',
          '  bounds: 64, 0, 28, 28',
          'strand_above',
          '  bounds: 96, 0, 18, 28',
          '',
        ].join('\n'),
      );
      const foSkel = {
        skeleton: { hash: 'so26', spine: '4.2.0', x: 0, y: 0, width: 64, height: 64 },
        bones: [
          { name: 'root' },
          { name: 'collar_ctl', parent: 'root', x: 32, y: 32 },
          { name: 'strand_ctl', parent: 'root', x: 37, y: 32 },
        ],
        slots: [
          { name: 'frame_body', bone: 'root', attachment: 'frame_body' },
          { name: 'collar_under', bone: 'collar_ctl', attachment: 'collar_under' },
          { name: 'strand_above', bone: 'strand_ctl', attachment: 'strand_above' },
        ],
        skins: [
          {
            name: 'default',
            attachments: {
              frame_body: { frame_body: { type: 'region', x: 32, y: 32, width: 64, height: 64 } },
              collar_under: { collar_under: { type: 'region', x: 0, y: 0, width: 28, height: 28 } },
              strand_above: { strand_above: { type: 'region', x: 0, y: 0, width: 18, height: 28 } },
            },
          },
        ],
        animations: {
          idle: {
            bones: {
              collar_ctl: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.5, x: 1, y: 0 }, { time: 1, x: 0, y: 0 }] },
              strand_ctl: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.5, x: 1, y: 0 }, { time: 1, x: 0, y: 0 }] },
            },
          },
          slide: {
            bones: {
              collar_ctl: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.5, x: -8, y: 0 }, { time: 1, x: 0, y: 0 }] },
              strand_ctl: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.5, x: 8, y: 0 }, { time: 1, x: 0, y: 0 }] },
            },
          },
        },
      };
      writeFileSync(join(foBuildDir, 'skeleton.json'), `${JSON.stringify(foSkel, null, 2)}\n`);

      const foPocketDir = join(dir, 'figure-opening-third-part-pocket');
      mkdirSync(foPocketDir, { recursive: true });
      const pocketPage = newRaster(128, 64);
      paint(pocketPage, 0, 0, 64, 64, frameBodyPred, [70, 90, 140]);
      paint(pocketPage, 64, 0, 18, 28, () => true, [200, 180, 170]);
      paint(pocketPage, 84, 0, 18, 28, () => true, [120, 80, 160]);
      writeFileSync(join(foPocketDir, 'skeleton.png'), encodePngBytes(pocketPage));
      writeFileSync(
        join(foPocketDir, 'skeleton.atlas'),
        [
          'skeleton.png',
          'size: 128, 64',
          'format: RGBA8888',
          'filter: Linear, Linear',
          'repeat: none',
          'frame_body',
          '  bounds: 0, 0, 64, 64',
          'collar_under',
          '  bounds: 64, 0, 18, 28',
          'strand_above',
          '  bounds: 84, 0, 18, 28',
          '',
        ].join('\n'),
      );
      const foPocketSkel = {
        ...foSkel,
        bones: [
          { name: 'root' },
          { name: 'collar_ctl', parent: 'root', x: 27, y: 32 },
          { name: 'strand_ctl', parent: 'root', x: 37, y: 32 },
        ],
        skins: [
          {
            name: 'default',
            attachments: {
              frame_body: { frame_body: { type: 'region', x: 32, y: 32, width: 64, height: 64 } },
              collar_under: { collar_under: { type: 'region', x: 0, y: 0, width: 18, height: 28 } },
              strand_above: { strand_above: { type: 'region', x: 0, y: 0, width: 18, height: 28 } },
            },
          },
        ],
      };
      writeFileSync(join(foPocketDir, 'skeleton.json'), `${JSON.stringify(foPocketSkel, null, 2)}\n`);

      const foReading = readFigurePairOpenings(foBuildDir, ['idle', 'slide'], new Set(), 12);
      const foClear = readFigurePairOpenings(foBuildDir, ['idle'], new Set(), 12);
      const foThirdPartPocket = readFigurePairOpenings(foPocketDir, ['slide'], new Set(), 12);
      const foDeclaredFiltered = readFigurePairOpenings(foBuildDir, ['idle', 'slide'], new Set(['collar_under|strand_above']), 12);
      const foDeclaredSkip = readFigurePairOpenings(
        foBuildDir,
        ['idle', 'slide'],
        new Set(['collar_under|frame_body', 'collar_under|strand_above', 'frame_body|strand_above']),
        12,
      );
      const foNoAnimSkip = readFigurePairOpenings(foBuildDir, [], new Set(), 12);
      const idleHits = foReading.openings.filter((o) => o.animation === 'idle');
      const slideHits = foReading.openings.filter((o) => o.animation === 'slide');
      const hit = slideHits[0];
      const warnLine = hit === undefined ? '' : figureOpeningWarnText(hit);
      const warnLines = figureOpeningLines(foReading);
      const clearLines = figureOpeningLines(foClear);
      const thirdPartPocketLines = figureOpeningLines(foThirdPartPocket);
      const filteredLines = figureOpeningLines(foDeclaredFiltered);
      const skipLines = figureOpeningLines(foDeclaredSkip);
      const noAnimLines = figureOpeningLines(foNoAnimSkip);
      say(
        'SO26_UNDECLARED_LAYER_PAIR_OPENINGS_INSIDE_THE_FIGURE_ARE_READ_OVER_MOTION_WHILE_SETUP_GAPS_ARE_ART',
        foReading.status === 'WARN' &&
          foReading.cell === 0.5 &&
          foReading.pairs === 3 &&
          idleHits.length === 0 &&
          slideHits.length === 1 &&
          hit !== undefined &&
          hit.pair === 'collar_under|strand_above' &&
          hit.under === 'collar_under' &&
          hit.above === 'strand_above' &&
          hit.animation === 'slide' &&
          hit.frame === 6 &&
          hit.time === 0.5 &&
          hit.cell === 0.5 &&
          hit.found_cells === 768 &&
          hit.allowed_cells === 56 &&
          warnLines.length === 2 &&
          warnLines[0] ===
            'figure_openings: WARN — 3 undeclared setup-overlapping pair(s) in 2 animation(s) (idle, slide) at 12 fps (cell 0.5 world units): 1 warning(s), never a bar' &&
          warnLines[1] === warnLine &&
          warnLine ===
            'WARN opening "collar_under|strand_above" above "strand_above" (under "collar_under") on 5 frame(s) [4-8], worst frame 6 (t = 0.5s) in "slide": found 768 cell(s), <= 56 cell(s) allowed in 8x28 world units at 0.5 world units/cell — transparent opening inside the figure over motion on an undeclared layer pair (not a bar)' &&
          foClear.status === 'CLEAR' &&
          foClear.pairs === 3 &&
          foClear.warnings === 0 &&
          clearLines.length === 1 &&
          clearLines[0] ===
            'figure_openings: CLEAR — 3 undeclared setup-overlapping pair(s) in 1 animation(s) (idle) at 12 fps (cell 0.5 world units): 0 warning(s), never a bar' &&
          foThirdPartPocket.status === 'CLEAR' &&
          foThirdPartPocket.pairs === 3 &&
          foThirdPartPocket.warnings === 0 &&
          thirdPartPocketLines.length === 1 &&
          thirdPartPocketLines[0] ===
            'figure_openings: CLEAR — 3 undeclared setup-overlapping pair(s) in 1 animation(s) (slide) at 12 fps (cell 0.5 world units): 0 warning(s), never a bar' &&
          foDeclaredFiltered.status === 'CLEAR' &&
          foDeclaredFiltered.pairs === 2 &&
          foDeclaredFiltered.warnings === 0 &&
          filteredLines.length === 1 &&
          filteredLines[0] ===
            'figure_openings: CLEAR — 2 undeclared setup-overlapping pair(s) in 2 animation(s) (idle, slide) at 12 fps (cell 0.5 world units): 0 warning(s), never a bar' &&
          foDeclaredSkip.status === 'SKIP' &&
          foDeclaredSkip.warnings === 0 &&
          skipLines.length === 1 &&
          skipLines[0] ===
            'figure_openings: SKIP — no undeclared layer pair shares a cell at the setup pose, so there is no pair to read' &&
          foNoAnimSkip.status === 'SKIP' &&
          noAnimLines.length === 1 &&
          noAnimLines[0] ===
            'figure_openings: SKIP — motion.json holds no animation, so there is no motion to read',
        `idle CLEAR (${clearLines[0] ?? 'none'}); slide WARN (${warnLine || 'none'}); third-part pocket CLEAR (${thirdPartPocketLines[0] ?? 'none'}); declared filtered CLEAR (${filteredLines[0] ?? 'none'}); declared SKIP (${skipLines[0] ?? 'none'}); no-animation SKIP (${noAnimLines[0] ?? 'none'})`,
        'issue #933: a deliberate gap already transparent at the setup pose (setupUnion === 0) is art and reads CLEAR in "idle", a moving pocket closed only by a third part (frame_body) is outside fillHoles(a ∪ b) and reads CLEAR, whereas an undeclared setup-overlapping layer pair ("collar_under|strand_above") that separates in "slide" and exposes a transparent hole inside fillHoles(a ∪ b) warns naming the part above ("strand_above"), the frame (6), the size found (768 cells) and the size allowed (56 cells) at 0.5 world units/cell, and a reading with no undeclared pair or no animation prints a named SKIP',
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #360: the pieces of SEAM_OVER_RANGE that read no render. parts.json's limb `range` is read back as written and
 * refused by name where a config could not have written it; the angles are the range's ends and middle, each once; a
 * joint the line cannot read is a FAIL naming why, never a pass; and two renders not on one grid are refused, naming
 * the render. Every frame set here is two-by-one, made by hand.
 */
function runSweepUnitCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('sweep-unit');
  try {
    const limb = (segment: number, extra: Record<string, unknown>): Record<string, unknown> => ({ name: 'arm_r', segment, of: 'arm', bone: `sleeve_r${segment}`, ...extra });
    const cap = { at: [27, 32], width: 30, radius: 15, box: [12, 17, 30, 30], layer_px: 1, missing_px: 0 };
    const record = (name: string, l: Record<string, unknown>): Record<string, unknown> => ({ name, from: 'full:handwear-r', x: 0, y: 0, w: 1, h: 1, opaque_px: 1, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0, limb: l });
    const file = (upper: Record<string, unknown>, lower: Record<string, unknown>): string => {
      const p = join(dir, `parts-${Math.random().toString(36).slice(2)}.json`);
      writeFileSync(p, JSON.stringify({ rig_size: [64, 64], scale_rig_per_source: 0.5, parts: [record('forearm_r', lower), record('upperarm_r', upper)], ghost_px: {} }));
      return p;
    };
    const good = file(limb(0, {}), limb(1, { joint: 'elbow', range: [-30, 120], cap }));
    const read = readParts(good);
    const back = serializeParts(read);
    const onUpper = refusals(() => readParts(file(limb(0, { range: [0, 90] }), limb(1, { joint: 'elbow', cap }))));
    const noRest = refusals(() => readParts(file(limb(0, {}), limb(1, { joint: 'elbow', range: [5, 30], cap }))));
    const notPair = refusals(() => readParts(file(limb(0, {}), limb(1, { joint: 'elbow', range: [-10], cap }))));
    say(
      'CK433_PARTS_JSON_READS_A_LIMB_RANGE_BACK_AS_WRITTEN_AND_REFUSES_ONE_NO_CONFIG_COULD_WRITE',
      JSON.stringify(read.parts[0].limb?.range) === '[-30,120]' &&
        back.includes('"joint": "elbow",\n        "range": [\n          -30,\n          120\n        ],\n        "cap": {') &&
        read.parts[1].limb?.range === undefined &&
        JSON.stringify(sweepJoints(read)) === JSON.stringify([{ part: 'forearm_r', limb: 'arm_r', segment: 1, joint: 'elbow', bone: 'sleeve_r1', range: [-30, 120], at: [27, 32], radius: 15, upperBone: 'sleeve_r0' }]) &&
        codes(onUpper).startsWith('PARTS_FIELD_PRESENT part "upperarm_r" field "limb" "range"') &&
        codes(noRest).startsWith('PARTS_FIELD_TYPE part "forearm_r" field "limb" "range"') &&
        codes(notPair).startsWith('PARTS_FIELD_TYPE part "forearm_r" field "limb" "range"'),
      `read ${JSON.stringify(read.parts[0].limb?.range)}, joints ${JSON.stringify(sweepJoints(read))}; on the upper segment: ${codes(onUpper)}; [5, 30]: ${codes(noRest)}; [-10]: ${codes(notPair)}`,
      "the range rides from config.limbs into parts.json, where check reads it; the loader's rules hold there too — a range sits below a joint, and rest (0) lies in it — so a parts.json no config could have written is refused by name rather than posed",
    );

    // The angles, the unread joint, and the grid.
    const vp = (scale: number): Viewport => ({ x: 0, y: 0, width: 2, height: 1, scale, pixelWidth: 2, pixelHeight: 1 });
    const set = (scale: number, px: Array<[number, number, number]>): FrameSet => {
      const image = newRaster(2, 1);
      px.forEach((c, i) => image.data.set([...c, 255], i * 4));
      return { dir, animation: null, fps: 10, sampled: 2, written: 1, stride: 1, duration: 0.1, background: [232, 232, 232, 255], viewport: vp(scale), frames: [{ name: 'f0000.png', index: 0, image }] };
    };
    const bg: [number, number, number] = [232, 232, 232];
    const art: [number, number, number] = [100, 60, 40];
    const joint: SweepJoint = { part: 'forearm_r', limb: 'arm_r', segment: 1, joint: 'elbow', bone: 'sleeve_r1', range: [0, 90], at: [1, 0], radius: 1 };
    const pOk: Problem[] = [];
    const same = sweepLine([joint], [2], [null], () => ({ under: set(1, [art, art]), bare: set(1, [art, art]) }), 0, pOk);
    const pGap: Problem[] = [];
    // One pixel of two uncovered at scale 1/8: 1 frame px over 40 is 64 rig px, over the bar of 50; the mean is 192 / 2.
    const gap = sweepLine([joint], [2], [null], (a) => ({ under: set(0.125, [art, art]), bare: set(0.125, a.endsWith(' 0') ? [art, art] : [bg, art]) }), 0, pGap);
    const pUnread: Problem[] = [];
    const unread = sweepLine([joint], [0], ['why'], () => {
      throw new Error('an unread joint is not rendered');
    }, 2, pUnread);
    const offGrid = refusals(() => sweepLine([joint], [2], [null], () => ({ under: set(1, [art, art]), bare: set(0.5, [art, art]) }), 0, []));
    say(
      'CK434_THE_ANGLES_ARE_THE_RANGES_ENDS_AND_MIDDLE_AN_UNREAD_JOINT_FAILS_AND_RENDERS_OFF_ONE_GRID_ARE_REFUSED',
      JSON.stringify(sweepAngles([0, 120])) === '[0,60,120]' &&
        JSON.stringify(sweepAngles([-30, 30])) === '[-30,0,30]' &&
        JSON.stringify(sweepAngles([0, 0])) === '[0]' &&
        same.status === 'PASS' &&
        pOk.length === 0 &&
        same.frame_scale === 1 &&
        JSON.stringify(same.joints[0].poses.map((p) => [p.degrees, p.mean, p.px_over_40])) === '[[0,0,0],[45,0,0],[90,0,0]]' &&
        gap.status === 'FAIL' &&
        JSON.stringify(gap.joints[0].poses.map((p) => `${p.degrees}:${p.status}:${p.mean}:${p.px_over_40}:${p.px_over_80}:${p.rig_px_over_40}`)) === '["0:PASS:0:0:0:0","45:FAIL:96:1:1:64","90:FAIL:96:1:1:64"]' &&
        pGap.map((q) => q.object).join(' | ') === 'joint "elbow" (config.limbs.arm_r segment 1, part "forearm_r", bone "sleeve_r1") bent 45° | joint "elbow" (config.limbs.arm_r segment 1, part "forearm_r", bone "sleeve_r1") bent 90°' &&
        unread.status === 'FAIL' &&
        unread.frame_scale === null &&
        unread.physics_left_out === 2 &&
        unread.joints[0].unread === 'why' &&
        unread.joints[0].poses.length === 0 &&
        pUnread.length === 1 &&
        pUnread[0].detail === 'is not read: why; a joint not read is not a pass' &&
        codes(offGrid).startsWith('CHECK_SEAM_OVER_RANGE the render of "seam over range forearm_r 0" with the underlays hidden'),
      `angles ${JSON.stringify([sweepAngles([0, 120]), sweepAngles([-30, 30]), sweepAngles([0, 0])])}; identical pair: ${same.status}; one pixel uncovered at 1/8: ${JSON.stringify(gap.joints[0].poses)}; unread: ${unread.status}, ${pUnread[0]?.detail}; off one grid: ${codes(offGrid)}`,
      'the pure half of the line, by hand: the range [0, 120] is posed at 0, 60 and 120, a range with no width once; a pair of identical renders reads nothing; one background pixel where the joint\'s art was, at scale 1/8, is 64 rig px, over the rest-pose bar of 50, with mean 192 / 2 = 96 — the same bar the setup pose reads; a joint the line cannot read fails, never passes; and two renders on different grids are refused before a pixel is compared',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #360 (unit B): the cut's geometry at a joint, read by SEAM_OVER_RANGE. SEAM_OVER_RANGE's arm (x 12..41,
 * y 4..60, colour C) with its joint off the arm's middle: chain `sleeve_r` (24, 4) -> (24, 32), tip (24, 60), range
 * [-60, 120]. By hand:
 *
 * - Across the elbow line y = 32 the arm's run is x 12..41, centres -11.5..17.5 about 24: width 30, so the plain cap
 *   has radius 15 and box [9, 17, 30, 30], and its pixels at x 9..11 are past the arm — missing.
 * - `cap_shape: "disc"`: the run's ends lie 11.5 + 0.5 = 12 px from the joint on the near side (x 12) and 17.5 + 0.5
 *   = 18 on the far side (x 41), so the half-width about the joint is the nearer, 12; the cap's box is
 *   [12, 20, 24, 24], every pixel of its upper half-disc on the arm. The upper arm's corner at the cut stays on
 *   the upper arm: it keeps its 28 x 30 = 840 px, and the forearm is its 29 x 30 = 870 plus the cap.
 * - `edge: "feather"`: the band is the disc the forearm holds opaque at every turn, the distance to the nearest
 *   pixel centre it does not hold at alpha 255, less sqrt(2); found below by a loop of its own over the forearm as
 *   the definition says it is, not read off the code under test.
 */
const DISC_AT: [number, number] = [24, 32];
const DISC_LIMBS = (extra: Record<string, unknown>): Record<string, unknown> => ({
  arm_r: {
    segments: [
      { part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' },
      { part: 'forearm_r', from: 'arm', bone: 'sleeve_r1', joint: 'elbow', range: [-60, 120], ...extra },
    ],
  },
});

function discConfig(extra: Record<string, unknown>): Record<string, unknown> {
  const cfg = assembleConfig({ plan: [['arm', 'full', 'handwear-r']], extend: [] });
  return {
    ...cfg,
    limbs: DISC_LIMBS(extra),
    bones: [
      { name: 'hip', parent: 'root', at: [24, 2] },
      { chain: 'sleeve_r', parent: 'hip', points: [[24, 4], DISC_AT], tip: [24, 60] },
    ],
    regions: { upperarm_r: 'sleeve_r0', forearm_r: 'sleeve_r1' },
    motion: { duration: 1, tracks: [{ chain: 'sleeve_r', amps: [2, 6], period: 1, phase: 0, lag: 0.08 }] },
  };
}

function runDiscCheckCases(report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  const dir = temp('disc-check');
  try {
    writeRun(join(dir, 'full'), SWEEP_FULL);
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    const built = (label: string, extra: Record<string, unknown>): { status: number; out: string; fig: Record<string, unknown> | null; parts: PartsFile | null } => {
      const cfg = join(dir, `${label}.json`);
      writeFileSync(cfg, JSON.stringify(discConfig(extra)));
      const r = runCli(['build', '--config', cfg, '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(dir, label)]);
      const pj = join(dir, label, 'parts.json');
      return { ...r, fig: readJsonFile(join(dir, label, 'check', 'check.json')), parts: existsSync(pj) ? readParts(pj) : null };
    };
    const hard = built('hard', {});
    const disc = built('disc', { cap_shape: 'disc' });
    const feather = built('feather', { edge: 'feather' });
    const both = built('both', { edge: 'feather', cap_shape: 'disc' });
    const line = (fig: Record<string, unknown> | null): SweepLine | null => (fig?.[SWEEP_LINE] as SweepLine | undefined) ?? null;
    const pose = (fig: Record<string, unknown> | null, a: number): SweepPose | undefined => line(fig)?.joints[0]?.poses.find((p) => p.degrees === a);
    const poses = (fig: Record<string, unknown> | null): string => {
      const l = line(fig);
      return l === null ? 'absent' : `${l.status} ${l.joints.map((j) => `${j.shape ?? 'plain'} [${j.poses.map((p) => `${p.degrees}:${p.status}:${p.mean}:${p.px_over_40}`).join(' ')}]`).join('; ')}`;
    };
    const rec = (b: { parts: PartsFile | null }, n: string): PartRecord | undefined => b.parts?.parts.find((q) => q.name === n);
    // By hand, from the definitions: the upper half-disc's pixels (centres within r of the joint, rows above the line).
    const halfDisc = (r: number, keep: (x: number) => boolean): number => {
      let n = 0;
      for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) if (keep(x) && (x + 0.5 - 24) ** 2 + (y + 0.5 - 32) ** 2 <= r * r) n++;
      return n;
    };
    const onArm = (x: number): boolean => x >= 12 && x <= 41;
    const discLayer = halfDisc(12, onArm);
    const hardLayer = halfDisc(15, onArm);
    const hardMissing = halfDisc(15, (x) => !onArm(x));
    const dc = rec(disc, 'forearm_r')?.limb?.cap;
    const discLine = disc.out.split('\n').map((l) => l.replace(/^\[assemble\] /, '')).find((l) => l.startsWith('  limb cap: "arm_r"')) ?? '';
    const wantDiscLine = `  limb cap: "arm_r" joint "elbow" at [24, 32], on "forearm_r": a disc of radius 12 px (cap_shape "disc": the joint's distance to the nearer side of the limb, 30 px across the joint line), box [12, 20, 24, 24] — on the upper side of the line ${discLayer} px from the layer, 0 px from "upperarm_r", none missing`;
    const zero = (fig: Record<string, unknown> | null): boolean => [-60, 30, 120].every((a) => pose(fig, a)?.status === 'PASS' && pose(fig, a)?.px_over_40 === 0);
    say(
      'CK440_CAP_SHAPE_DISC_SIZES_THE_CAP_BY_THE_HALF_WIDTH_ABOUT_THE_JOINT_KEEPS_THE_UPPER_S_CORNER_AND_LEAVES_NO_PIXEL_OF_THE_DISC_UNCOVERED_AT_ANY_ANGLE',
      hard.status === 0 &&
        disc.status === 0 &&
        JSON.stringify(rec(hard, 'forearm_r')?.limb?.cap) === `{"at":[24,32],"width":30,"radius":15,"box":[9,17,30,30],"layer_px":${hardLayer},"missing_px":${hardMissing},"short_px":{"left":${halfDisc(15, (x) => x < 12)},"right":${halfDisc(15, (x) => x > 41)}}}` &&
        JSON.stringify(dc) === `{"at":[24,32],"width":30,"radius":12,"box":[12,20,24,24],"layer_px":${discLayer},"missing_px":0,"shape":"disc","upper_px":0}` &&
        rec(disc, 'upperarm_r')?.opaque_px === 840 &&
        rec(disc, 'forearm_r')?.opaque_px === 29 * 30 + discLayer &&
        discLine === wantDiscLine &&
        line(disc.fig)?.joints[0]?.shape === 'disc' &&
        line(hard.fig)?.joints[0]?.shape === undefined &&
        zero(disc.fig) &&
        (pose(hard.fig, 120)?.px_over_40 ?? 0) > 0 &&
        disc.out.includes(`joint "elbow" (arm_r, "forearm_r" on "sleeve_r1", range [-60, 120], cap_shape "disc": no pixel over 40 in the disc) at 120°: PASS — `),
      `plain cap ${JSON.stringify(rec(hard, 'forearm_r')?.limb?.cap)} (by hand ${hardLayer} from the layer, ${hardMissing} missing); disc cap ${JSON.stringify(dc)} (by hand ${discLayer} from the layer); upper arm ${rec(disc, 'upperarm_r')?.opaque_px} px (by hand 840, its corner kept), forearm ${rec(disc, 'forearm_r')?.opaque_px} (by hand ${29 * 30 + discLayer}); line ${discLine === wantDiscLine ? 'as derived' : `GOT ${discLine}`}; SEAM_OVER_RANGE plain ${poses(hard.fig)}, disc ${poses(disc.fig)}`,
      'issue #360 items 10 and 12: with the bone off the arm\'s middle the plain cap\'s disc, half the width, runs past the arm on the near side — 19 cap pixels the layer has not got — and the turned forearm uncovers the joint; the disc sized by the half-width about the joint lies on the arm, every pixel of it comes from the art, and the turned forearm covers it at both ends of the range and its middle',
    );

    // The planted cap: the disc build with 8 cap pixels cleared — rig x 22..25, y 24..25, about 7 px above the joint,
    // in parts/ and rig/images/ (padded by rig.ts's PAD) — which the upper arm covers at rest, at -60 and at 30 (turned
    // by 60 degrees or less they stay above the line) and which turn to below the line at 120. 8 rig px is under the
    // rest-pose seam's 50, so only the disc's bar can see them; the same plant on the plain build is the mutant.
    const plant = (from: string, to: string): { status: number; out: string; fig: Record<string, unknown> | null; cleared: number } => {
      const d = join(dir, to);
      cpSync(join(dir, from), d, { recursive: true });
      rmSync(join(d, 'check'), { recursive: true, force: true });
      const fore = readParts(join(d, 'parts.json')).parts.find((p) => p.name === 'forearm_r') as PartRecord;
      let cleared = 0;
      for (const [file, x0, y0] of [[join(d, 'parts', 'forearm_r.png'), fore.x, fore.y], [join(d, 'rig', 'images', 'forearm_r.png'), fore.x - PAD, fore.y - PAD]] as const) {
        const img = readPng(file);
        for (let y = 24; y <= 25; y++) {
          for (let x = 22; x <= 25; x++) {
            const o = ((y - y0) * img.width + (x - x0)) * 4;
            if (img.data[o + 3] === 255 && file.endsWith(join('parts', 'forearm_r.png'))) cleared++;
            img.data.fill(0, o, o + 4);
          }
        }
        writeFileSync(file, encodePngBytes(img));
      }
      const r = runCli(['check', '--rig', join(d, 'rig'), '--parts', d, '--out', join(d, 'check')]);
      return { ...r, fig: readJsonFile(join(d, 'check', 'check.json')), cleared };
    };
    const holed = plant('disc', 'disc-holed');
    const plainHoled = plant('hard', 'hard-holed');
    const red = holed.out.split('\n').map((l) => l.replace(/^\[check\] /, '')).filter((l) => l.startsWith('  FAIL  CHECK_SEAM_OVER_RANGE: '));
    const hp = pose(holed.fig, 120);
    say(
      'CK441_A_DISC_CAP_WITH_A_HOLE_TOO_SMALL_FOR_THE_SEAM_BAR_FAILS_AT_THE_ANGLE_THAT_UNCOVERS_IT_AND_THE_SAME_HOLE_IN_A_PLAIN_CAP_PASSES',
      holed.cleared === 8 &&
        plainHoled.cleared === 8 &&
        holed.status === 1 &&
        pose(holed.fig, -60)?.status === 'PASS' &&
        pose(holed.fig, 30)?.status === 'PASS' &&
        hp?.status === 'FAIL' &&
        hp.px_over_40 > 0 &&
        hp.rig_px_over_40 <= SEAM_PX_BAR &&
        hp.mean <= SEAM_MEAN_BAR &&
        red.length === 1 &&
        red[0].startsWith('  FAIL  CHECK_SEAM_OVER_RANGE: joint "elbow" (config.limbs.arm_r segment 1, part "forearm_r", bone "sleeve_r1") bent 120° — ') &&
        red[0].includes(`the cap is cap_shape "disc", which promises the disc covered at every pose — no pixel of it over 40, under the rest-pose seam's bar as well — and the bend shows what lies behind the limb there`) &&
        barsNotMet(holed.fig ?? {}).join(',') === SWEEP_LINE &&
        plainHoled.status === 0 &&
        pose(plainHoled.fig, 120)?.status === 'PASS',
      `cleared ${holed.cleared} px of the disc cap; check exit ${holed.status}, ${poses(holed.fig)}; ${red[0]?.trim().slice(0, 260) ?? 'no FAIL line'}; the same hole in the plain cap: exit ${plainHoled.status}, ${poses(plainHoled.fig)}`,
      'the card\'s bar for the disc: no pixel of it uncovered at the range\'s ends. A hole of 8 rig px is under the rest-pose seam\'s 50, so the seam alone would pass it — the plain cap\'s twin, the mutant, does — and the disc\'s own bar names the joint and the angle the hole turns into view at',
    );

    // The feathered edge: its band by hand, the opaque forearm as the definitions above make it.
    const band = (opaque: (x: number, y: number) => boolean, r: number): number => {
      let near = r + 2;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (!opaque(x, y)) near = Math.min(near, Math.sqrt((x + 0.5 - 24) ** 2 + (y + 0.5 - 32) ** 2));
      return pyRound(Math.min(r, near - Math.SQRT2), 3);
    };
    const inR = (x: number, y: number, r: number): boolean => (x + 0.5 - 24) ** 2 + (y + 0.5 - 32) ** 2 <= r * r;
    const plainFore = (x: number, y: number): boolean => onArm(x) && y <= 60 && (y >= 32 || (y >= 4 && inR(x, y, 15)));
    const discFore = (x: number, y: number): boolean => onArm(x) && y <= 60 && (y >= 32 || (y >= 4 && inR(x, y, 12)));
    const fc = rec(feather, 'forearm_r')?.limb?.cap;
    const bc = rec(both, 'forearm_r')?.limb?.cap;
    const means = (b: { fig: Record<string, unknown> | null }): number[] => [-60, 120].map((a) => pose(b.fig, a)?.mean ?? Number.NaN);
    const notAbove = (a: number[], b: number[]): boolean => a.every((m, i) => m <= b[i]);
    const recomposite = (label: string): string => readFileSync(join(dir, label, 'recomposite_rig.png')).toString('base64');
    say(
      'CK442_A_FEATHERED_EDGE_FADES_OVER_THE_DISC_THE_FOREARM_COVERS_AT_EVERY_TURN_AND_ITS_SEAM_AT_THE_RANGE_S_ENDS_IS_NOT_ABOVE_THE_HARD_CUT_S',
      feather.status === 0 &&
        both.status === 0 &&
        fc?.edge === 'feather' &&
        fc.feather_radius === band(plainFore, 15) &&
        (fc.feathered_px ?? 0) > 0 &&
        bc?.edge === 'feather' &&
        bc.shape === 'disc' &&
        bc.feather_radius === band(discFore, 12) &&
        notAbove(means(feather), means(hard)) &&
        notAbove(means(both), means(disc)) &&
        zero(both.fig) &&
        recomposite('feather') === recomposite('hard') &&
        recomposite('both') === recomposite('hard'),
      `feathered over ${fc?.feather_radius} px (by hand ${band(plainFore, 15)}), ${fc?.feathered_px} px faded; with the disc over ${bc?.feather_radius} (by hand ${band(discFore, 12)}); seam mean at -60 and 120: hard ${means(hard).join(', ')}, feather ${means(feather).join(', ')}, disc ${means(disc).join(', ')}, both ${means(both).join(', ')}; the recomposite, feather and both against hard: ${recomposite('feather') === recomposite('hard') && recomposite('both') === recomposite('hard') ? 'the same bytes' : 'DIFFERENT'}`,
      'issue #360 item 9: the upper arm fades out across the overlap band instead of stopping at the line, but only over the disc the forearm holds opaque at every turn, less a bilinear sample\'s reach — so at rest the two composite to what they did, byte for byte, and no bend shows through the fade what lies behind the limb: the seam at the range\'s ends is the hard cut\'s or below',
    );

    // parts.json carries the two fields' records back as written, and refuses one no assemble could write.
    const pj = (label: string): string => join(dir, label, 'parts.json');
    const back = (label: string): boolean => serializeParts(readParts(pj(label))) === readFileSync(pj(label), 'utf8');
    const edit = (label: string, f: (cap: Record<string, unknown>) => void): PartsError | null => {
      const raw = JSON.parse(readFileSync(pj('both'), 'utf8')) as { parts: Array<{ name: string; limb?: { cap?: Record<string, unknown> } }> };
      f(raw.parts.find((p) => p.name === 'forearm_r')?.limb?.cap as Record<string, unknown>);
      const p = join(dir, `${label}.parts.json`);
      writeFileSync(p, JSON.stringify(raw));
      return refusals(() => readParts(p));
    };
    const planted = [
      ['a shape that is not "disc"', edit('round', (c) => (c.shape = 'round'))],
      ['a disc without its upper count', edit('noupper', (c) => delete c.upper_px)],
      ['an upper count without the shape', edit('noshape', (c) => delete c.shape)],
      ['an edge without its band', edit('noband', (c) => delete c.feather_radius)],
      ['a feathered count without the edge', edit('noedge', (c) => delete c.edge)],
    ] as const;
    const object = 'PARTS_FIELD_TYPE part "forearm_r" field "limb" "cap"';
    say(
      'CK443_PARTS_JSON_READS_A_DISC_AND_FEATHER_CAP_BACK_AS_WRITTEN_AND_REFUSES_ONE_NO_ASSEMBLE_COULD_WRITE',
      ['hard', 'disc', 'feather', 'both'].every(back) && planted.every(([, e]) => codes(e).startsWith(object)),
      `read back byte for byte: ${['hard', 'disc', 'feather', 'both'].map((l) => `${l} ${back(l) ? 'yes' : 'NO'}`).join(', ')}; planted: ${planted.map(([w, e]) => `${w} -> ${codes(e).slice(0, 70)}`).join('; ')}`,
      'the two fields ride from config.limbs into parts.json, where check reads the disc\'s; a record whose counts and shape disagree is refused by name rather than read as either',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #349: LIMB_ONE_BONE. The limb fixture (fixtures/assemble_fixture.ts, limbConfig) built through the CLI, its
 * idle a swing of the arm's chain: every limb part is a region on its segment's bone, and the line passes over all
 * eight. The mutant gives the forearm a mesh weighted to its link and to `hip` (a pin, the puff-pin family), and the
 * line fails naming the part and `hip`; the same mesh on the link alone passes — a mesh on one bone is as rigid as a
 * region. Without a limb part the line is not written (every example's check.json, held by the chain suite).
 */
function runLimbCheckCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('limb-check');
  try {
    writeRun(join(dir, 'full'), LIMB_FULL);
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    const built = (label: string, edit: (c: Record<string, unknown>) => void = () => {}): { status: number; out: string; fig: Record<string, unknown> | null } => {
      const c = limbConfig();
      c.motion = { duration: 1, tracks: [{ chain: 'sleeve_r', amps: [2, 6], period: 1, phase: 0, lag: 0.08 }] };
      edit(c);
      const cfg = join(dir, `${label}.json`);
      writeFileSync(cfg, JSON.stringify(c));
      const r = runCli(['build', '--config', cfg, '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(dir, label)]);
      return { ...r, fig: readJsonFile(join(dir, label, 'check', 'check.json')) };
    };
    const forearmMesh = (segments: unknown[]) => (c: Record<string, unknown>): void => {
      delete (c.regions as Record<string, string>).forearm_r;
      c.meshes = { forearm_r: { grid: 5, r: 3, segments } };
    };
    const rows = (fig: Record<string, unknown> | null): string => {
      const l = fig?.[LIMB_LINE] as { status?: string; parts?: Array<{ part: string; status: string; others: string[] }> } | undefined;
      return l === undefined ? 'absent' : `${String(l.status)} ${(l.parts ?? []).map((q) => `${q.part}:${q.status}${q.others.length === 0 ? '' : `+${q.others.join('+')}`}`).join(' ')}`;
    };
    const summary = (out: string): string => out.split('\n').map((l) => l.replace(/^\[check\] /, '')).find((l) => l.startsWith('check: ')) ?? 'no summary';
    const regions = built('regions');
    const pinned = built('pinned', forearmMesh([['sleeve_r1', [15, 30], [15, 50]], ['hip', [32, 8], [32, 20]]]));
    const alone = built('alone', forearmMesh([['sleeve_r1', [15, 30], [15, 50]]]));
    const wantFail =
      'FAIL  CHECK_LIMB_ONE_BONE: limb part "forearm_r" (config.limbs.arm_r segment 1, bone "sleeve_r1") — is weighted to "hip" besides "sleeve_r1"; a limb part rides its one bone with weight 1 — a bend is a rotation at the joint, never a deformed mesh — so a region on "sleeve_r1" (config.regions.forearm_r), or a mesh whose segments name "sleeve_r1" alone, is required (see rig-parts guide CHECK_LIMB_ONE_BONE)';
    const failed = (pinned.out.split('\n').find((l) => l.includes('FAIL  CHECK_LIMB_ONE_BONE')) ?? '').replace(/^\[check\] /, '');
    const all = 'foot_r:PASS shin_r:PASS thigh_r:PASS foot_l:PASS shin_l:PASS thigh_l:PASS forearm_r:PASS upperarm_r:PASS';
    say(
      'CK410_A_LIMB_PART_WEIGHTED_TO_A_SECOND_BONE_FAILS_NAMING_THE_PART_AND_THE_BONE_AND_ON_ITS_ONE_BONE_IT_PASSES',
      regions.status === 0 &&
        rows(regions.fig) === `PASS ${all}` &&
        summary(regions.out).startsWith('check: PASS') &&
        pinned.status === 1 &&
        onlyFailedCheckBar(pinned.fig, LIMB_LINE) &&
        rows(pinned.fig) === `FAIL ${all.replace('forearm_r:PASS', 'forearm_r:FAIL+hip')}` &&
        failed.trim() === wantFail &&
        summary(pinned.out).startsWith('check: FAIL — 1 bar(s) not met; 9 of ') &&
        summaryMatchesBarOutcomes(summary(pinned.out), pinned.fig) &&
        summary(pinned.out).endsWith('; 0 warning(s) (SEAM_OVER_MOTION, not a bar)') &&
        alone.status === 0 &&
        rows(alone.fig) === `PASS ${all}` &&
        barsNotMet(pinned.fig ?? {}).join(',') === LIMB_LINE &&
        ACCEPTABLE_BARS.includes(LIMB_LINE),
      `regions: exit ${regions.status}, ${rows(regions.fig)}, "${summary(regions.out)}"; the forearm pinned to hip: exit ${pinned.status}, ${rows(pinned.fig)}, ${failed.trim() || 'no FAIL line'}; "${summary(pinned.out)}"; a mesh on the link alone: exit ${alone.status}, ${rows(alone.fig)}; barsNotMet of the pinned: ${barsNotMet(pinned.fig ?? {}).join(',')}`,
      'issue #349: a limb part is rigid on its one bone, so a bend is a rotation and a pin or a noodle cannot happen; the check reads what rig.json binds each limb part to, and a second bone is named with the part — the mutant is the chest stub that pinned a sleeve puff, on a cut limb',
    );

    // STRESS_OFF_CHAIN (issue #347) does not read a limb part: LIMB_ONE_BONE holds it to its one bone. The pinned build's
    // forearm is a handwear mesh on sleeve_r1 and hip, the one chain the idle keys — the stress line would read it and
    // fail; it is listed not read, with the reason, and the line says SKIP. The same rig and parts with the limb records
    // stripped: the forearm is read (the negative control, the reading the skip leaves out).
    const pinnedParts = readParts(join(dir, 'pinned', 'parts.json'));
    const pinnedRig = readJsonFile(join(dir, 'pinned', 'rig', 'rig.json')) ?? {};
    const pinnedMotion = readJsonFile(join(dir, 'pinned', 'rig', 'motion.json')) ?? {};
    const hand = pinnedParts.parts.filter((q) => q.from === 'full:handwear-r');
    const skipped = stressPlan(pinnedRig, pinnedMotion, hand);
    const stripped = stressPlan(pinnedRig, pinnedMotion, hand.map((q) => ({ ...q, limb: undefined })));
    const stressFig = pinned.fig?.[STRESS_LINE] as { status?: string; reason?: string } | undefined;
    const forearmWhy = skipped.notRead.find((q) => q.part === 'forearm_r')?.reason ?? '';
    say(
      'CK412_STRESS_OFF_CHAIN_DOES_NOT_READ_A_LIMB_PART_AND_THE_SAME_PART_WITHOUT_ITS_LIMB_RECORD_IS_READ',
      skipped.read.length === 0 &&
        forearmWhy === 'a limb segment (config.limbs.arm_r), held to its one bone "sleeve_r1" by LIMB_ONE_BONE, so it turns rigidly by construction' &&
        stressFig?.status === 'SKIP' &&
        String(stressFig.reason).includes('"forearm_r": a limb segment (config.limbs.arm_r)') &&
        stripped.read.map((q) => q.part).join(',') === 'forearm_r' &&
        JSON.stringify(stripped.read[0]?.off_chain.map((o) => o.bone)) === '["hip"]',
      `with the limb records: read ${skipped.read.map((q) => q.part).join(',') || 'none'}, forearm_r not read because ${forearmWhy}; check.json ${stressFig?.status}; stripped of them: read ${stripped.read.map((q) => `${q.part} off ${q.off_chain.map((o) => o.bone).join('+')}`).join(', ')}`,
      'issue #349: a limb part is held to its one bone by LIMB_ONE_BONE, read statically off rig.json, so the interim stress turn would only read a second bar for one fact; the stripped run is the reading the skip leaves out, a forearm pinned to hip that the limb bar already fails',
    );

    // The line by itself: under config.turn a part rides its bone's leaf twin, which counts as the bone; a part with no
    // slot is bound to nothing; a parts.json with no limb part writes no line.
    const parts = { rig_size: [64, 64], scale_rig_per_source: 0.5, ghost_px: {}, parts: [{ name: 'forearm_r', from: 'full:handwear-r', x: 0, y: 0, w: 1, h: 1, opaque_px: 1, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0, limb: { name: 'arm_r', segment: 1, of: 'arm', bone: 'sleeve_r1', joint: 'elbow' } }] } as unknown as PartsFile;
    const rigWith = (slotBone: string | null): Record<string, unknown> => ({ slots: slotBone === null ? [] : [{ name: 'forearm_r', bone: slotBone, attachment: 'forearm_r' }], skins: { default: slotBone === null ? {} : { forearm_r: { forearm_r: { image: 'forearm_r.png' } } } } });
    const p1: Problem[] = [];
    const twin = limbLine(parts, rigWith('turn_forearm_r_sleeve_r1'), p1);
    const p2: Problem[] = [];
    const noSlot = limbLine(parts, rigWith(null), p2);
    const p3: Problem[] = [];
    const other = limbLine(parts, rigWith('sleeve_r0'), p3);
    const none = limbLine({ ...parts, parts: [{ ...parts.parts[0], limb: undefined }] } as PartsFile, rigWith('sleeve_r1'), []);
    const contourReport = [{ part: 'forearm_r', mode: 'contour', regions: [{ name: 'bust_r', bone: 'declared_r' }, { name: 'bust_l', bone: 'declared_l' }] }];
    const declared = limbLine(parts, rigWith('declared_r'), [], contourReport);
    const declaredTwin = limbLine(parts, rigWith('turn_forearm_r_declared_r'), [], contourReport);
    const undeclaredProblems: Problem[] = [];
    const undeclared = limbLine(parts, rigWith('hip'), undeclaredProblems, contourReport);
    const wrongPart = limbLine(parts, rigWith('declared_r'), [], [{ ...contourReport[0], part: 'upperarm_r' }]);
    const latticeReport = limbLine(parts, rigWith('declared_r'), [], [{ ...contourReport[0], mode: 'lattice' }]);
    const noReport = limbLine(parts, rigWith('declared_r'), []);
    say('CK414_ONLY_CONTOUR_REGION_BONES_DECLARED_FOR_THIS_LIMB_PART_ARE_ACCEPTED_AND_NAMED',
      declared?.status === 'PASS' && declaredTwin?.status === 'PASS' && JSON.stringify(declared.parts[0].region_bones) === '["declared_r","declared_l"]' &&
      undeclared?.status === 'FAIL' && undeclaredProblems[0]?.code === 'CHECK_LIMB_ONE_BONE' && undeclared?.parts[0].others.join() === 'hip' &&
      wrongPart?.status === 'FAIL' && latticeReport?.status === 'FAIL' && noReport?.status === 'FAIL',
      `declared ${JSON.stringify(declared)}; undeclared ${undeclared?.status}; other part ${wrongPart?.status}; lattice ${latticeReport?.status}; absent ${noReport?.status}`,
      'a contour region carrier is declared for one exact part, and every other bone still fires the existing limb gate');

    say(
      'CK411_A_LIMB_PART_ON_ITS_BONE_S_TURN_TWIN_PASSES_ON_NO_BONE_OR_ANOTHER_FAILS_AND_WITHOUT_LIMBS_NO_LINE_IS_WRITTEN',
      twin?.status === 'PASS' &&
        p1.length === 0 &&
        noSlot?.status === 'FAIL' &&
        p2.length === 1 &&
        p2[0].detail.startsWith('is bound to no bone in rig.json') &&
        other?.status === 'FAIL' &&
        JSON.stringify(other.parts[0].others) === '["sleeve_r0"]' &&
        p3[0]?.detail.startsWith('is weighted to "sleeve_r0" besides "sleeve_r1"') === true &&
        none === null,
      `on turn_forearm_r_sleeve_r1: ${twin?.status}; no slot: ${noSlot?.status}, ${p2[0]?.detail.slice(0, 60)}; on sleeve_r0: ${other?.status} ${JSON.stringify(other?.parts[0].others)}; no limb part: ${JSON.stringify(none)}`,
      'the turn control carries a part on an identity twin of its bone, which is the bone; a part bound to nothing or to the wrong bone is not riding its limb bone, and a check with no limb writes what it wrote before',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #579: `cap_shape: "ball"` on a notched hinge. The arm of SEAM_OVER_RANGE's controls (x 12..41, y 4..60,
 * colour C) with its elbow at (27, 32), the middle of the arm, and a V-notch below the elbow line: on row 32 + d
 * (d 0..7), 8 - d px cut from each edge, 72 px in all, transparent in the layer. By hand:
 *
 * - The run across the line is x 12..41, centres -14.5..14.5 about 27, so the half-width about the joint is 15 on
 *   either side: the disc's radius, box [12, 17, 30, 30]. Its upper half (centre above the line, rows <= 31) lies on
 *   the arm; its lower half (rows >= 32) is the arm's but for the notch's pixels inside the disc — counted below by
 *   loops of their own over the definitions, not read off the code under test.
 * - The cap image is the 30 x 30 box, the disc in colour BALL_RGB (80, 50, 30) and transparent outside it — the
 *   author's ball, both halves. Under "disc" the image gives the upper half and the notch stays; under "ball" it
 *   gives the upper half and the notch's pixels in the disc, and every pixel the layer paints below the line stays.
 * - Bent about the joint, the forearm under "ball" carries a whole disc about the pivot, which a turn maps onto
 *   itself, so no pixel of the joint's art is uncovered; under "disc" the turned notch uncovers it, and the disc's
 *   own bar (no pixel over 40) names the angle.
 * - Without the image, the ball's notch pixels are missing — left of the axis (x <= 26) and right of it alike.
 */
const BALL_AT: [number, number] = [27, 32];
const BALL_RGB: [number, number, number] = [80, 50, 30];
const notchCut = (x: number, y: number): boolean => y >= 32 && y <= 39 && (x < 12 + 8 - (y - 32) || x >= 42 - (8 - (y - 32)));
const NOTCH_FULL: RunLayerSpec[] = [
  {
    name: 'handwear-r',
    depth: 0.5,
    rects: [
      { x0: 12, y0: 4, x1: 42, y1: 32, colour: C },
      ...Array.from({ length: 8 }, (_, d) => ({ x0: 12 + 8 - d, y0: 32 + d, x1: 42 - (8 - d), y1: 33 + d, colour: C })),
      { x0: 12, y0: 40, x1: 42, y1: 61, colour: C },
    ],
  },
];

function ballConfig(extra: Record<string, unknown>): Record<string, unknown> {
  const cfg = assembleConfig({ plan: [['arm', 'full', 'handwear-r']], extend: [] });
  return {
    ...cfg,
    limbs: {
      arm_r: {
        segments: [
          { part: 'upperarm_r', from: 'arm', bone: 'sleeve_r0' },
          { part: 'forearm_r', from: 'arm', bone: 'sleeve_r1', joint: 'elbow', range: [-45, 45], ...extra },
        ],
      },
    },
    bones: [
      { name: 'hip', parent: 'root', at: [27, 2] },
      { chain: 'sleeve_r', parent: 'hip', points: [[27, 4], BALL_AT], tip: [27, 60] },
    ],
    regions: { upperarm_r: 'sleeve_r0', forearm_r: 'sleeve_r1' },
    motion: { duration: 1, tracks: [{ chain: 'sleeve_r', amps: [2, 6], period: 1, phase: 0, lag: 0.08 }] },
  };
}

function runBallCheckCases(report: FixtureCaseReporter): void {
  const { say, runCli } = fixtureChildDiagnostics(report);
  const dir = temp('ball-check');
  try {
    writeRun(join(dir, 'full'), NOTCH_FULL);
    writeRun(join(dir, 'head'), FRAMED_HEAD);
    writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
    const R = 15;
    const inBall = (x: number, y: number): boolean => (x + 0.5 - BALL_AT[0]) ** 2 + (y + 0.5 - BALL_AT[1]) ** 2 <= R * R;
    const img = newRaster(30, 30);
    for (let j = 0; j < 30; j++) for (let i = 0; i < 30; i++) if (inBall(12 + i, 17 + j)) img.data.set([...BALL_RGB, 255], (j * 30 + i) * 4);
    writeFileSync(join(dir, 'ball.png'), encodePngBytes(img));
    // Issue #598's mutant: the same ball with its lower half (rows >= 32, the joint line's lower side) left unpainted.
    const upperOnly = newRaster(30, 30);
    for (let j = 0; j < 30; j++) for (let i = 0; i < 30; i++) if (inBall(12 + i, 17 + j) && 17 + j <= 31) upperOnly.data.set([...BALL_RGB, 255], (j * 30 + i) * 4);
    writeFileSync(join(dir, 'ball_upper.png'), encodePngBytes(upperOnly));
    const built = (label: string, extra: Record<string, unknown>, cmd: 'build' | 'assemble' = 'build'): { status: number; out: string; fig: Record<string, unknown> | null; parts: PartsFile | null } => {
      const cfg = join(dir, `${label}.json`);
      writeFileSync(cfg, JSON.stringify(ballConfig(extra)));
      const r = runCli([cmd, '--config', cfg, '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', join(dir, label)]);
      // assemble alone writes under <out>/rig; build writes parts.json at <out>.
      const pj = cmd === 'build' ? join(dir, label, 'parts.json') : join(dir, label, 'rig', 'parts.json');
      return { ...r, fig: readJsonFile(join(dir, label, 'check', 'check.json')), parts: existsSync(pj) ? readParts(pj) : null };
    };
    const disc = built('disc', { cap_shape: 'disc', cap: 'ball.png' });
    const ball = built('ball', { cap_shape: 'ball', cap: 'ball.png' });
    const bare = built('bare', { cap_shape: 'ball' }, 'assemble');
    const halfBall = built('halfball', { cap_shape: 'ball', cap: 'ball_upper.png' });
    // By hand, from the definitions above.
    let upperHalf = 0;
    let lowerNotch = 0;
    let lowerArt = 0;
    let notchLeft = 0;
    for (let y = 0; y < 64; y++) {
      for (let x = 12; x <= 41; x++) {
        if (!inBall(x, y)) continue;
        if (y <= 31) upperHalf++;
        else if (notchCut(x, y)) {
          lowerNotch++;
          if (x <= 26) notchLeft++;
        } else lowerArt++;
      }
    }
    const notchAll = Array.from({ length: 8 }, (_, d) => 2 * (8 - d)).reduce((a, b) => a + b, 0);
    const cap = (b: { parts: PartsFile | null }): NonNullable<PartRecord["limb"]>["cap"] => b.parts?.parts.find((q) => q.name === 'forearm_r')?.limb?.cap;
    const capLine = (b: { out: string }): string => b.out.split('\n').map((l) => l.replace(/^\[assemble\] /, '')).find((l) => l.startsWith('  limb cap: "arm_r"')) ?? '';
    const head = `  limb cap: "arm_r" joint "elbow" at [27, 32], on "forearm_r": a disc of radius 15 px (cap_shape "ball": the joint's distance to the nearer side of the limb, 30 px across the joint line), box [12, 17, 30, 30] — on the upper side of the line`;
    const wantBall = `${head} ${upperHalf} px from the cap image, 0 px from the layer, 0 px from "upperarm_r", none missing; cap_shape "ball": on the lower side of the line ${lowerNotch} px written into "forearm_r" from the cap image where its layer is transparent (alpha 0), ${lowerArt} px left as painted, none missing`;
    const wantBare = `${head} ${upperHalf} px from the layer, 0 px from "upperarm_r", none missing; cap_shape "ball": on the lower side of the line 0 px written into "forearm_r" from a cap image (none is named) where its layer is transparent (alpha 0), ${lowerArt} px left as painted, ${lowerNotch} px missing — the layer is transparent there and no cap image gives a pixel, and the tool invents none: paint them into a 30x30 image whose pixel (i, j) is rig pixel (12 + i, 17 + j), and name it in the segment's "cap"`;
    const bareLint = bare.out.split('\n').map((l) => l.replace(/^\[assemble\] /, '')).find((l) => l.startsWith('  LINT "forearm_r" cap')) ?? '';
    // Bar 1: the lower part's PNG under "ball" against "disc", inside the art "disc" wrote (alpha above 0).
    const png = (label: string): Raster => readPng(join(dir, label, 'parts', 'forearm_r.png'));
    const pd = png('disc');
    const pb = png('ball');
    const rd = disc.parts?.parts.find((q) => q.name === 'forearm_r');
    const rb = ball.parts?.parts.find((q) => q.name === 'forearm_r');
    let artPx = 0;
    let artChanged = 0;
    let written = 0;
    let writtenAsImage = 0;
    let otherChanged = 0;
    if (pd.width === pb.width && pd.height === pb.height && rd !== undefined) {
      for (let y = 0; y < pd.height; y++) {
        for (let x = 0; x < pd.width; x++) {
          const o = (y * pd.width + x) * 4;
          const same = [0, 1, 2, 3].every((c) => pd.data[o + c] === pb.data[o + c]);
          if (pd.data[o + 3] > 0) {
            artPx++;
            if (!same) artChanged++;
          } else if (pb.data[o + 3] > 0) {
            written++;
            const gx = rd.x + x;
            const gy = rd.y + y;
            if (notchCut(gx, gy) && inBall(gx, gy) && [0, 1, 2].every((c) => pb.data[o + c] === BALL_RGB[c]) && pb.data[o + 3] === 255) writtenAsImage++;
          } else if (!same) otherChanged++;
        }
      }
    }
    const line = (fig: Record<string, unknown> | null): SweepLine | null => (fig?.[SWEEP_LINE] as SweepLine | undefined) ?? null;
    const pose = (fig: Record<string, unknown> | null, a: number): SweepPose | undefined => line(fig)?.joints[0]?.poses.find((p) => p.degrees === a);
    const poses = (fig: Record<string, unknown> | null): string => {
      const l = line(fig);
      return l === null ? 'absent' : `${l.status} ${l.joints.map((j) => `${j.shape ?? 'plain'} [${j.poses.map((p) => `${p.degrees}:${p.status}:${p.mean}:${p.px_over_40}`).join(' ')}]`).join('; ')}`;
    };
    const rows = (b: { out: string }): string[] => b.out.split('\n').map((l) => l.replace(/^\[check\] /, '')).filter((l) => l.startsWith('    joint "elbow" (arm_r, "forearm_r"'));
    say(
      'CK570_CAP_SHAPE_BALL_WRITES_THE_LOWER_HALF_ONLY_WHERE_THE_LOWER_LAYER_IS_TRANSPARENT_COUNTS_IT_APART_AND_CHANGES_NO_PAINTED_PIXEL',
      ball.status === 0 &&
        notchAll === 72 &&
        JSON.stringify(cap(ball)) ===
          `{"at":[27,32],"width":30,"radius":15,"box":[12,17,30,30],"layer_px":0,"image_px":${upperHalf},"missing_px":0,"shape":"ball","upper_px":0,"lower_px":${lowerNotch},"lower_kept_px":${lowerArt},"lower_missing_px":0}` &&
        JSON.stringify(cap(disc)) === `{"at":[27,32],"width":30,"radius":15,"box":[12,17,30,30],"layer_px":0,"image_px":${upperHalf},"missing_px":0,"shape":"disc","upper_px":0}` &&
        capLine(ball) === wantBall &&
        rd !== undefined &&
        rb !== undefined &&
        [rd.x, rd.y, rd.w, rd.h].join() === [rb.x, rb.y, rb.w, rb.h].join() &&
        rb.opaque_px === rd.opaque_px + lowerNotch &&
        artPx === rd.opaque_px &&
        artChanged === 0 &&
        written === lowerNotch &&
        writtenAsImage === lowerNotch &&
        otherChanged === 0,
      `ball cap ${JSON.stringify(cap(ball))} (by hand upper ${upperHalf}, lower written ${lowerNotch} of the notch's ${notchAll}, ${lowerArt} left as painted); line ${capLine(ball) === wantBall ? 'as derived' : `GOT ${capLine(ball)}`}; forearm PNG ${pb.width}x${pb.height} against disc's ${pd.width}x${pd.height}: ${artPx} px of disc's art (alpha > 0), ${artChanged} changed; ${written} px written where disc's is transparent, ${writtenAsImage} of them notch pixels in the disc in the image's colour; ${otherChanged} other differences`,
      'issue #579 bars 1 and the line: the ball\'s lower half is the author\'s image, written only where the lower piece is transparent (alpha 0, the reading the upper half gives a layer\'s pixel), so the lower layer\'s painted pixels are the disc build\'s byte for byte and the only pixels that move are the notch\'s inside the disc; the line counts the lower half apart from the upper',
    );
    say(
      'CK571_A_BALL_ON_A_NOTCHED_HINGE_PASSES_SEAM_OVER_RANGE_AT_ITS_RANGE_AND_THE_DISC_ON_THE_SAME_HINGE_FAILS_ITS_OWN_BAR',
      ball.status === 0 &&
        line(ball.fig)?.status === 'PASS' &&
        [-45, 0, 45].every((a) => pose(ball.fig, a)?.status === 'PASS' && pose(ball.fig, a)?.px_over_40 === 0) &&
        disc.status === 1 &&
        line(disc.fig)?.status === 'FAIL' &&
        pose(disc.fig, 0)?.status === 'PASS' &&
        [-45, 45].every((a) => pose(disc.fig, a)?.status === 'FAIL' && (pose(disc.fig, a)?.px_over_40 ?? 0) > 0),
      `SEAM_OVER_RANGE ball ${poses(ball.fig)}, disc ${poses(disc.fig)}; ball rows: ${rows(ball).map((r) => r.trim().slice(0, 160)).join(' | ')}; disc rows: ${rows(disc).map((r) => r.trim().slice(0, 160)).join(' | ')}`,
      'issue #579 bar 2: the notch beside a hinge leaves the disc cap\'s turned forearm short where the notch turns into the joint, and the disc\'s own bar — no pixel over 40 — names both ends of the range; the ball fills the notch inside the disc, a whole disc about the pivot that a turn maps onto itself, so the same range reads no pixel over 40 with no hand edit of the layer',
    );
    say(
      'CK572_A_BALL_WITHOUT_AN_IMAGE_COUNTS_ITS_TRANSPARENT_LOWER_HALF_MISSING_AS_THE_UPPER_HALF_S_ARE_AND_NAMES_THEM_IN_THE_LINT',
      bare.status === 0 &&
        lowerNotch === 2 * notchLeft &&
        JSON.stringify(cap(bare)) ===
          `{"at":[27,32],"width":30,"radius":15,"box":[12,17,30,30],"layer_px":${upperHalf},"missing_px":${lowerNotch},"short_px":{"left":${notchLeft},"right":${lowerNotch - notchLeft}},"shape":"ball","upper_px":0,"lower_px":0,"lower_kept_px":${lowerArt},"lower_missing_px":${lowerNotch}}` &&
        capLine(bare) === wantBare &&
        bareLint ===
          `  LINT "forearm_r" cap at [27, 32] (limb "arm_r", joint "elbow", radius 15 px): short_px left ${notchLeft}, right ${lowerNotch - notchLeft}: no layer gives them — ${lowerNotch} px of the disc on the lower side of the cut (cap_shape "ball"), where "forearm_r"'s layer is transparent and no cap image gives a pixel; the rest of the disc is filled, ${upperHalf} px from "forearm_r"'s layer, 0 px from "upperarm_r", on the lower side 0 px written, ${lowerArt} px left as painted`,
      `bare ball cap ${JSON.stringify(cap(bare))}; line ${capLine(bare) === wantBare ? 'as derived' : `GOT ${capLine(bare)}`}; LINT ${bareLint === '' ? 'absent' : bareLint}`,
      'issue #579: the tool invents no pixel of the ball — where the lower piece is transparent and no image gives one, the pixel is missing, in missing_px and short_px by side and in the LINT, exactly as the upper half\'s missing pixels are counted; the planted mutant is the build without the image, so the notch is named rather than filled',
    );
    // Issue #598: the ball is held to the disc's rule, over the whole disc.
    const discRule = (b: { out: string }): string[] => b.out.split('\n').filter((l) => l.includes('FAIL  CHECK_SEAM_OVER_RANGE: joint "elbow"'));
    const ballWords = 'the cap is cap_shape "ball", which promises the disc covered at every pose, on both sides of the joint line — no pixel of it over 40, under the rest-pose seam\'s bar as well';
    const discWords = 'the cap is cap_shape "disc", which promises the disc covered at every pose — no pixel of it over 40, under the rest-pose seam\'s bar as well';
    say(
      'CK590_A_BALL_JOINT_S_ROW_SAYS_SHAPE_BALL_IS_HELD_TO_THE_DISC_RULE_AND_ITS_WHOLE_DISC_READS_NO_PIXEL_OVER_40',
      ball.status === 0 &&
        line(ball.fig)?.status === 'PASS' &&
        line(ball.fig)?.joints[0]?.shape === 'ball' &&
        line(disc.fig)?.joints[0]?.shape === 'disc' &&
        [-45, 0, 45].every((a) => pose(ball.fig, a)?.status === 'PASS' && pose(ball.fig, a)?.px_over_40 === 0) &&
        discRule(ball).length === 0 &&
        discRule(disc).length === 2 &&
        discRule(disc).every((l) => l.includes(discWords)) &&
        // Issue #609 (from #598): the console row names the shape that held it, a ball as a disc, at every pose.
        rows(ball).length === 3 &&
        rows(ball).every((r) => r.includes(', cap_shape "ball": no pixel over 40 in the disc) at ')) &&
        rows(disc).length === 3 &&
        rows(disc).every((r) => r.includes(', cap_shape "disc": no pixel over 40 in the disc) at ')),
      `SEAM_OVER_RANGE ball ${poses(ball.fig)}, disc ${poses(disc.fig)}; disc-rule lines ball ${discRule(ball).length}, disc ${discRule(disc).length}; console rows ball: ${rows(ball).map((r) => r.trim().slice(0, 140)).join(' | ') || 'none'}`,
      'issue #598: a ball is held to the disc rule as a disc is, and the row says which shape held it — check.json\'s shape and the console row\'s cap_shape label alike (issue #609); a whole disc about the pivot maps onto itself at every turn, so by construction no pixel of the joint\'s art is uncovered and the rule reads 0 frame px over 40 at every pose; the disc\'s message keeps its words',
    );
    const hb = line(halfBall.fig);
    say(
      'CK591_A_BALL_WITH_NO_LOWER_HALF_FAILS_THE_DISC_RULE_BY_NAME_UNDER_THE_SEAM_S_BAR',
      halfBall.status === 1 &&
        cap(halfBall)?.lower_missing_px === lowerNotch &&
        hb?.status === 'FAIL' &&
        hb.joints[0]?.shape === 'ball' &&
        pose(halfBall.fig, 0)?.status === 'PASS' &&
        [-45, 45].every((a) => {
          const p = pose(halfBall.fig, a);
          return p !== undefined && p.status === 'FAIL' && p.px_over_40 > 0 && p.mean <= SEAM_MEAN_BAR && p.rig_px_over_40 <= SEAM_PX_BAR;
        }) &&
        discRule(halfBall).length === 2 &&
        discRule(halfBall).every((l) => l.includes(ballWords)),
      `SEAM_OVER_RANGE half ball ${poses(halfBall.fig)}; lower_missing_px ${cap(halfBall)?.lower_missing_px} (by hand ${lowerNotch}); disc-rule lines: ${discRule(halfBall).map((l) => l.trim().slice(0, 400)).join(' | ')}`,
      'issue #598\'s planted mutant: the cap image paints only the upper half, so the notch inside the disc is missing on the lower side; bent, the turned notch uncovers the joint\'s art — under the rest-pose seam\'s bar, which alone passed the joint before this rule held a ball — and the disc rule names the joint, both ends of the range and cap_shape "ball"',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Issue #991 uses the production weight rule on a synthetic strip with a short hull edge. */
function runWeightStepChecks991(dir: string, say: ReturnType<typeof counter>['say']): void {
  const cases = new Map<string, { report: ReturnType<typeof checkStage>; rig: RigSpec; config: { path: string; sha256: string } }>();
  const bin = suiteRigc();
  const runner = rigcRunnerAt(bin, spawnRigc);
  for (const kind of ['cap', 'floor']) {
    for (const [form, width] of [['cut', 3], ['continuous', 3], ['cut', 30]] as const) {
      const label = `${kind}-${form}-${width}`;
      const home = join(dir, label);
      writeCheckRig(home);
      const rig = readJsonAt(join(home, 'rig.json')) as RigSpec;
      const motion = readJsonAt(join(home, 'motion.json')) as { animations: { idle: { tracks: Array<Record<string, unknown>> } } };
      const points: Array<[string, number, number]> = kind === 'cap'
        ? [['a', 1.5, 10], ['b', 1.5, 11], ['c', 1.5, 12], ['d', -10, 0], ['e', 13, 0]]
        : [['a', 1.5, 3], ['b', 1.5, 4], ['c', 1.5, 5], ['d', -15, 0]];
      const part = { ...CHECK_PARTS[0], w: width };
      const stage = rig.skeleton;
      const origins = new Map(points.map(([bone, x, y]) => [bone, { x: stage.x + part.x + x, y: stage.y + cropToSpineY(part.y + y, stage.height) }]));
      for (const [name] of points) {
        if (name === 'd') rig.bones.push({ name: 'd_ctl', parent: 'root', ...origins.get(name)! }, { name: 'd', parent: 'd_ctl', x: 0, y: 0 });
        else rig.bones.push({ name, parent: 'root', ...origins.get(name)! });
      }
      const segments = points.map(([bone, x, y]) => ({ bone, a: [x, y] as Point, b: [x, y] as Point }));
      const corners = [[0, 0], [width, 0], [width, part.h], [0, part.h]];
      const declared = form === 'continuous' ? { maxInfluences: null, floor: 'continuous' as const } : undefined;
      const weights = corners.map(([x, y]) => {
        const shares = writtenShares({ region: -1, g: 0, influences: influences([x, y], segments, 1, meshLimits(declared)) }, declared?.floor);
        const world = { x: stage.x + part.x + x, y: stage.y + cropToSpineY(part.y + y, stage.height) };
        return shares.map(({ bone, weight }) => ({ bone, x: world.x - origins.get(bone)!.x, y: world.y - origins.get(bone)!.y, weight }));
      });
      rig.slots.find((slot) => slot.name === 'back')!.bone = 'a';
      rig.skins.default.back.back = { type: 'mesh', image: 'back.png', width, height: part.h, uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 2, 3, 0], hull: 4, weights };
      motion.animations.idle.tracks.push({ bone: 'd_ctl', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [kind === 'cap' ? 11 : 100] }, { t: 1, v: [0] }] });
      const image = checkPartRaster(part);
      const bytes = encodePngBytes(image);
      writeFileSync(join(home, 'images', 'back.png'), bytes);
      writeFileSync(join(home, 'parts', 'back.png'), bytes);
      const parts = readParts(join(home, 'parts.json'));
      Object.assign(parts.parts[0], { w: width, opaque_px: image.data.filter((value, index) => index % 4 === 3 && value > OPAQUE_ALPHA_ABOVE).length });
      writeFileSync(join(home, 'parts.json'), serializeParts(parts));
      writeFileSync(join(home, 'rig.json'), JSON.stringify(rig));
      writeFileSync(join(home, 'motion.json'), JSON.stringify(motion));
      const configPath = join(home, 'config.json');
      const configBytes = Buffer.from(JSON.stringify({
        ...minimalConfig(),
        assemble: { rig_scale: 1, plan: [['back', 'full', 'topwear'], ['front', 'head', 'face']] },
        bones: points.map(([name, x, y]) => ({ name, parent: 'root', at: [part.x + x, part.y + y] })),
        meshes: { back: { grid: width, r: 1, segments: points.map(([bone, x, y]) => [bone, [part.x + x, part.y + y], [part.x + x, part.y + y]]), ...(declared === undefined ? {} : { influences: declared }) } },
        regions: { front: 'root' },
        motion: { duration: 1, tracks: [{ bone: 'd', prop: 'translatex', amp: kind === 'cap' ? 11 : 100, period: 1, phase: 0 }] },
      }));
      writeFileSync(configPath, configBytes);
      const config = inputFileRecord(configBytes, configPath);
      const report = checkStage({ rig: home, out: join(home, 'check'), config, noExtremes: true }, runner, bin, () => {});
      cases.set(label, { report, rig, config });
    }
  }
  const cap = cases.get('cap-cut-3')!;
  const floor = cases.get('floor-cut-3')!;
  const targets = (item: typeof cap): Problem[] => item.report.problems.filter((problem) => ['CHECK_TEXTURE_STRETCH', 'CHECK_ANIMATIONS_DO_NOT_FOLD'].includes(problem.code));
  const fix = 'meshes.back.influences {"maxInfluences": null, "floor": "continuous"}';
  // Independent fixture oracle from the point distances at (0, 0), including the written five-place remainder.
  const capOthers = [10, 11, 12].map((y) => 1 / (Math.sqrt(1.5 * 1.5 + y * y) + 1) ** 2);
  const capShare = Math.round((1 / 121) / (1 / 121 + capOthers.reduce((sum, weight) => sum + weight, 0)) * 1e5) / 1e5;
  const floorOthers = [3, 4, 5].map((y) => 1 / (Math.sqrt(1.5 * 1.5 + y * y) + 1) ** 2);
  const floorTotal = 1 / 256 + floorOthers.reduce((sum, weight) => sum + weight, 0);
  const floorShare = Math.round((1 - floorOthers.reduce((sum, weight) => sum + Math.round(weight / floorTotal * 1e5) / 1e5, 0)) * 1e5) / 1e5;
  for (const [id, item, share, cause] of [
    ['CK1053_CAP_SWAP_ON_A_SHORT_HULL_EDGE_NAMES_BOTH_SHARES_AND_THE_PROVEN_CUT', cap, capShare, 'maxInfluences 4'],
    ['CK1054_FLOOR_DROP_ON_A_SHORT_HULL_EDGE_NAMES_BOTH_SHARES_AND_THE_PROVEN_CUT', floor, floorShare, 'floor 0.03'],
  ] as const) {
    const found = targets(item);
    say(id, found.length === 2 && found.every((problem) => problem.detail.includes(`edge 0-1 bone "d": vertex 0 share ${share}, vertex 1 share 0`) &&
      problem.detail.includes(`made by the influence cut (${cause};`) && problem.detail.includes(fix)),
    JSON.stringify(found), 'issue #991 uses a 3 px hull edge whose cut removes d on the neighbour, and requires both failure lines to name the step and its proved remedy');
  }
  const continuous = ['cap-continuous-3', 'floor-continuous-3'].map((key) => cases.get(key)!);
  say('CK1055_THE_IDENTICAL_STRIPS_WITH_THE_CONTINUOUS_UNCAPPED_RULE_PASS', continuous.every((item) => item.report.figures.PASS && targets(item).length === 0),
    JSON.stringify(continuous.map((item) => ({ stretch: item.report.figures.TEXTURE_STRETCH, folds: item.report.figures.ANIMATIONS_DO_NOT_FOLD }))),
    'issue #991 keeps the same four vertices, triangles, segments and driver amplitude and changes only the influence declaration');
  const long = ['cap-cut-30', 'floor-cut-30'].map((key) => cases.get(key)!);
  const longMesh = long[0].rig.skins.default.back.back as MeshAttachment;
  say('CK1056_A_LONG_HULL_EDGE_WITH_THE_CUT_KEEPS_ITS_EXISTING_PASS', long.every((item) => item.report.figures.PASS && targets(item).length === 0) &&
    longMesh.weights[0].some((binding) => binding.bone === 'd' && binding.weight === capShare) &&
    !longMesh.weights[1].some((binding) => binding.bone === 'd' && binding.weight > 0),
    JSON.stringify(long.map((item) => item.report.figures.TEXTURE_STRETCH)), 'issue #991 adds diagnostic evidence without adding a weight-step bar');
  const missing = weightStepText({ ...cap.rig }, 'back', 'back', [0, 1]);
  const stale = weightStepText({ ...cap.rig }, 'back', 'back', [0, 1], { stage: cap.rig.skeleton, config: { ...cap.config, sha256: '0'.repeat(64) } });
  say('CK1057_MISSING_OR_STALE_CONFIG_PROVENANCE_MAKES_THE_REMEDY_CONDITIONAL', [missing, stale].every((text) => text.includes(`vertex 0 share ${capShare}, vertex 1 share 0`) &&
    text.includes('pre-cut shares unavailable; if the influence cut made this step: ' + fix) && !text.includes('made by the influence cut (')),
    `missing ${missing}; stale ${stale}`, 'issue #991 refuses to infer a cut cause from emitted weights alone');
  const changed = JSON.parse(JSON.stringify(cap.rig)) as RigSpec;
  const changedMesh = changed.skins.default.back.back as MeshAttachment;
  changedMesh.weights[0].find((binding) => binding.bone === 'd')!.weight = 0.25;
  changedMesh.weights[0].find((binding) => binding.bone === 'a')!.weight += capShare - 0.25;
  const mismatch = weightStepText({ ...changed }, 'back', 'back', [0, 1], { stage: cap.rig.skeleton, config: cap.config });
  const smooth = cases.get('floor-continuous-3')!;
  const faded = weightStepText({ ...smooth.rig }, 'back', 'back', [0, 1], { stage: smooth.rig.skeleton, config: smooth.config });
  say('CK1058_REPLAY_REJECTS_CHANGED_WEIGHTS_AND_DISTINGUISHES_A_CONTINUOUS_ZERO', mismatch.includes('pre-cut shares unavailable') &&
    !mismatch.includes('made by the influence cut (') && faded.includes('replayed floor "continuous"') && !faded.includes('made by the influence cut ('),
    `changed ${mismatch}; continuous ${faded}`, 'issue #991 needs exact written-share agreement and distinguishes a continuous fade from a discontinuous cut');
  const manyBones = [{ name: 'root', x: 0, y: 0 }];
  const manyWeights = Array.from({ length: 9 }, (_, vertex) => Array.from({ length: 31 }, (_, binding) => {
    const bone = `v${vertex}b${binding}`;
    manyBones.push({ name: bone, x: vertex % 3 === 0 ? 0 : 3, y: vertex % 3 === 2 ? 80 : 0 });
    return { bone, x: 0, y: 0, weight: 1 / 31 };
  }));
  const manyRig = { bones: manyBones, skins: { default: { cloth: { cloth: { type: 'mesh', weights: manyWeights, triangles: [0, 1, 2, 3, 4, 5, 6, 7, 8] } } } } };
  const bounded = foldBonesText(manyRig, {}, 'cloth', 'cloth', 0, [0, 1, 2]);
  const boundedBytes = Buffer.byteLength(bounded);
  say('CK1059_WEIGHT_STEP_DETAIL_STAYS_WITHIN_THE_EXISTING_PRINTED_LINE_LIMIT', boundedBytes < PRINTED_LINE_LIMIT &&
    (bounded.match(/weight step /g) ?? []).length === 3 && (bounded.match(/edge \d-\d bone /g) ?? []).length === 9,
    `${boundedBytes} bytes for three fold groups with 31 disjoint bindings per vertex; limit ${PRINTED_LINE_LIMIT}`,
    'issue #991 shows one differing bone per edge in written-share order so uncapped weights cannot multiply every fold detail by the binding count');
}

function runVisibleSwayCases(dir: string, say: ReturnType<typeof counter>['say']): void {
  const page = new Plate(2, 2);
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) page.set(x, y, [255, 255, 255, 255]);
  const pages = new Map([['solid', page]]);
  const viewport = { minX: 0, minY: 0, maxX: 12, maxY: 6, scale: 1, width: 12, height: 6 };
  const project = projector(viewport);
  const bands = tipRootBands({ x: 0, y: 0, w: 12, h: 6 }, { x: 0, y: 0, width: 12, height: 6 }, 'down');
  const sample = (root: number, tip: number) => {
    const mesh: SwayMesh = {
      kind: 'mesh', page: 'solid', slot: 'selected', tint: [1, 1, 1, 1],
      world: [2.2 + root, 4, 4.8 + root, 4, 4.8 + root, 5, 2.2 + root, 5,
        3.2 + tip, 1, 5.2 + tip, 1, 5.2 + tip, 2, 3.2 + tip, 2],
      uvs: Array(16).fill(0.5), triangles: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7],
    };
    const frame = { index: 0, time: 0, pieces: [mesh] };
    return renderFrame(frame, pages, viewport, [0, 0, 0, 0]);
  };
  const clear = new Plate(12, 6);
  const deltas = (pairs: readonly (readonly [number, number])[]) => pairs.map(([root, tip]) =>
    visibleSwayCentroidDelta(sample(root, tip), clear, bands, viewport, project));
  const driven = deltas([[0, 0], [0, 1], [0, 2]]);
  const bars = [1, 2, 3].map(px => finishVisibleSway(driven, px, 'no_visible_regions'));
  say('VS01_VISIBLE_SWAY_INCLUSIVE_THRESHOLD', bars[0].status === 'PASS' && bars[1].status === 'PASS' && bars[2].status === 'FAIL'
    && bars.every(row => row.status !== 'SKIP' && row.excursion_px === 2),
    JSON.stringify(bars), 'the tip moves two whole pixels while the root stays put; the measured bar meets equality and fails above it');
  const rigid = finishVisibleSway(deltas([[0, 0], [1, 1]]), 0, 'no_visible_regions');
  const subpixel = finishVisibleSway(deltas([[0, 0], [0.5, 0.5], [1, 1]]), 0, 'no_visible_regions');
  say('VS02_RIGID_INTEGER_ZERO_AND_SUBPIXEL_RESIDUAL', rigid.status === 'PASS' && rigid.excursion_px === 0
    && subpixel.status === 'PASS' && subpixel.excursion_px === 0.5,
    JSON.stringify({ rigid, subpixel }), 'every vertex receives one common translation; a fixed raster grid produces a measured half-pixel residual in the subpixel control');
  const selected = sample(0, 0);
  const hidden = visibleSwayCentroidDelta(selected, selected, bands, viewport, project);
  const missing = visibleSwayCentroidDelta(clear, clear, bands, viewport, project);
  const mixed = finishVisibleSway([hidden, ...deltas([[0, 0]])], 0, 'no_visible_regions');
  const skip = finishVisibleSway([hidden, missing], 0, 'no_visible_regions');
  const partial = new Plate(12, 6);
  partial.set(4, 4, [0, 0, 0, 128]);
  const weighted = visibleSwayCentroidDelta(selected, partial, bands, viewport, project);
  say('VS03_VISIBLE_ALPHA_EXCLUDES_EMPTY_HALVES', hidden === null && missing === null && skip.status === 'SKIP'
    && skip.frames_excluded === 2 && mixed.status === 'PASS' && mixed.frames_excluded === 1
    && weighted === (3 * 255 + 4 * 127) / (255 + 127) - 3,
    JSON.stringify({ mixed, skip, weighted }), 'an opaque front erases the target; a half-alpha front weights the two surviving tip columns differently');
  const request = { part: 'cloth', slot: 'sleeve', attachment: 'cloth', threshold_px: 0 };
  const stage = { x: 0, y: 0, width: 3000, height: 1400 };
  const makeChar = (id: string, dx: number): ResolvedComposedCharacter =>
    ({ id, parts: rigParts(), offset: [dx, 0], scale: 1, partsHome: '', partsPath: '', partsDir: '', source: null });
  const chars = [makeChar('left', 0), makeChar('right', 400)];
  const rig = {
    slots: [{ name: 'left:sleeve' }, { name: 'right:sleeve' }],
    skins: { default: { 'left:sleeve': { 'left:cloth': { image: 'left.cloth.png' } },
      'right:sleeve': { 'right:cloth': { image: 'right.cloth.png' } } } },
  };
  const inp = { rig, parts: null, stage, composedCharacters: chars };
  const left = resolveVisibleSwaySubject(inp, { ...request, character: 'left' }, []);
  const right = resolveVisibleSwaySubject(inp, { ...request, character: 'right' }, ['right:cloth']);
  const refused = (test: () => unknown, code: string): boolean => {
    try { test(); return false; }
    catch (error) { return error instanceof PartsError && error.problems.some(problem => problem.code === code); }
  };
  say('VS04_VISIBLE_SWAY_CHARACTER_RESOLUTION', left.slot === 'left:sleeve' && right.slot === 'right:sleeve'
    && right.attachment === 'right:cloth' && right.bands.root[0] - left.bands.root[0] === 400
    && right.bands.root[1] < left.bands.root[1]
    && refused(() => resolveVisibleSwaySubject(inp, request, []), 'CHECK_VISIBLE_SWAY_SUBJECT')
    && refused(() => resolveVisibleSwaySubject(inp, { ...request, character: 'right', attachment: 'missing' }, []), 'CHECK_VISIBLE_SWAY_SUBJECT'),
    JSON.stringify({ left, right }), 'two manifests share a local part name; an explicit instance maps it to one posed slot and supports the rises swap');
  const digest = (take: string) => createHash('sha256').update(take).digest('hex');
  const original = digest('idle first take');
  requireVisibleSwayModel(original, original);
  say('VS05_VISIBLE_SWAY_REFUSES_DIFFERENT_TAKE_HASH', refused(() => requireVisibleSwayModel(original, digest('idle second take')), 'CHECK_VISIBLE_SWAY_TAKE'),
    'bound digest accepted; other take refused', 'a SHA-256 from another take must not authorize the retained reading');
  const file = join(dir, 'visible.json');
  writeFileSync(file, JSON.stringify({ spec: REQUIREMENTS_SPEC, requirements: [], visible_sway: request }));
  const read = readRequirements(file).visible_sway;
  writeFileSync(file, JSON.stringify({ spec: REQUIREMENTS_SPEC, requirements: [], visible_sway: { ...request, threshold_px: undefined } }));
  say('VS06_VISIBLE_SWAY_REQUIRES_EXPLICIT_THRESHOLD', read?.threshold_px === 0 && refused(() => readRequirements(file), 'REQUIREMENTS_FIELD'),
    'zero retained; omitted threshold refused', 'the declared threshold has no default');
  if (subpixel.status === 'SKIP') throw new Error('VS07 requires the measured VS02 residual');
  const residual = subpixel.excursion_px;
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, residual);
  bits.setBigUint64(0, bits.getBigUint64(0) + 1n);
  const above = bits.getFloat64(0);
  requireVisibleSwayThreshold(above);
  let diagnostic = '';
  try { requireVisibleSwayThreshold(residual); }
  catch (error) {
    if (error instanceof PartsError) {
      diagnostic = error.problems.find(problem => problem.code === 'CHECK_VISIBLE_SWAY_THRESHOLD')?.detail ?? '';
    } else throw error;
  }
  say('VS07_VISIBLE_SWAY_THRESHOLD_REFUSES_RASTER_RESIDUAL',
    diagnostic.includes(`found ${residual} output px; required > ${residual} output px (VS02`) && above > residual,
    `at residual: ${diagnostic || 'not refused'}; next float ${above}: accepted`,
    'the exact VS02 residual is refused and the next representable number is accepted without an epsilon');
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

// CK705_TINY_FIXTURE_CONSTRUCTOR_BEGIN
/** Constructor only: the exact same body is extracted and executed by the
 * private reader preflight; it cannot run a CLI, build, renderer or suite. */
function writeSeamScope705Fixtures(dir: string) {
  // Actual stock producer/reader integration, with no new public art. All
  // marker alpha lives in the same disjoint 2x2 square; only its transparent
  // extent changes (4,40,52), on one 96x96 source canvas.
  // At source x=60 the checked sets reach x=100 and112, beyond the base
  // edge attachment at x=98. They MUST drive common U growth themselves.
  const scopeHome705 = join(dir, 'source-grid-sets');
  writeCheckRig(scopeHome705, { canvas: { w: 96, h: 96 } });
  const scopeRig705 = JSON.parse(readFileSync(join(scopeHome705, 'rig.json'), 'utf8')) as {
    skeleton: { x: number; y: number; width: number; height: number };
    slots: Array<{ name: string; bone: string; attachment: string }>;
    skins: { default: Record<string, Record<string, Record<string, unknown>>> };
  };
  const scopeParts705 = readParts(join(scopeHome705, 'parts.json'));
  const marker705 = (width: number): Raster => {
    const image = newRaster(width, 4);
    for (let y = 1; y < 3; y++) for (let x = 1; x < 3; x++) image.data.set([80, 160, 40, 255], (y * width + x) * 4);
    return image;
  };
  // The rig keeps original full-size images; reference parts are exact source
  // crops inside D. This is the same original/cropped distinction as FS09,
  // not a change to rig geometry or removal of outside opaque error.
  const sourceCrops705: Array<{ fixture: string; original: string; reference: string; original_size: [number, number]; crop: [number, number, number, number]; authored_box: [number, number, number, number]; original_sha256: string; reference_sha256: string }> = [];
  const writeDrawing705 = (name: string, original: Raster, x: number, y: number, home = scopeHome705): Raster => {
    const w = Math.min(original.width, 96 - x), h = Math.min(original.height, 96 - y);
    if (w < 1 || h < 1) throw new Error('CK705_REFERENCE_CROP_EMPTY');
    const reference = crop(original, 0, 0, w, h);
    const originalBytes = encodePngBytes(original), referenceBytes = encodePngBytes(reference);
    writeFileSync(join(home, 'images', `${name}.png`), originalBytes);
    writeFileSync(join(home, 'parts', `${name}.png`), referenceBytes);
    sourceCrops705.push({ fixture: home === scopeHome705 ? 'normal' : 'defect', original: `images/${name}.png`, reference: `parts/${name}.png`, original_size: [original.width, original.height], crop: [0, 0, w, h], authored_box: [x, y, w, h], original_sha256: createHash('sha256').update(originalBytes).digest('hex'), reference_sha256: createHash('sha256').update(referenceBytes).digest('hex') });
    return reference;
  };
  const record705 = (image: Raster): PartRecord => ({ ...scopeParts705.parts[0], name: 'marker', from: 'full:mouth', x: 60, y: 2, w: image.width, h: image.height, opaque_px: image.data.filter((value, index) => index % 4 === 3 && value > OPAQUE_ALPHA_ABOVE).length });
  scopeParts705.parts.push(record705(writeDrawing705('marker', marker705(4), 60, 2)));
  scopeRig705.slots.unshift({ name: 'marker', bone: 'root', attachment: 'marker' });
  const attachment705 = (w: number, image: string): Record<string, unknown> => ({ image, x: scopeRig705.skeleton.x + 60 + w / 2, y: scopeRig705.skeleton.y + cropToSpineY(4, 96) });
  scopeRig705.skins.default.marker = { marker: attachment705(4, 'marker.png') };
  for (const width of [40, 52]) {
    const name = `extent${width}_marker`;
    const reference = writeDrawing705(name, marker705(width), 60, 2);
    scopeRig705.skins.default.marker[name] = attachment705(width, `${name}.png`);
    const recomposite705: RecompositeRecord = { mean_abs: 0, within_limit: 8, within_share: 1, error_limit: 40, error_px: 0, covered_alpha: 128, uncovered_error_px: 0, hole_count: 0, holes_listed: 5, holes: [] };
    (scopeParts705.alternates ??= []).push({ name: `extent${width}`, slots: { marker: name }, records: [record705(reference)], ghost_px: {}, recomposite: recomposite705 });
  }
  // One opaque texel at source x=95, the last column: a5x3 original
  // attachment, a3x3 reference crop, and two transparent original columns
  // extending outside the authored canvas.
  // A19 still reads transparent texels; the edge witness itself
  // is alpha 255, not a transparent marker's nominal extent.
  const edge705 = newRaster(5, 3);
  const edgeRgba705 = [250, 0, 180, 255];
  edge705.data.set(edgeRgba705, (1 * 5 + 2) * 4);
  const edgeReference705 = writeDrawing705('edge', edge705, 93, 45);
  scopeParts705.parts.push({ ...record705(edgeReference705), name: 'edge', x: 93, y: 45 });
  scopeRig705.slots.push({ name: 'edge', bone: 'root', attachment: 'edge' });
  scopeRig705.skins.default.edge = { edge: { image: 'edge.png', x: -48 + 93 + 2.5, y: cropToSpineY(45 + 1.5, 96) } };
  writeFileSync(join(scopeHome705, 'rig.json'), JSON.stringify(scopeRig705));
  writeFileSync(join(scopeHome705, 'parts.json'), serializeParts(scopeParts705));
  // Independent defect before the stock reading: front is fully opaque at
  // crop [24,32)x[32,40), while back has nonzero alpha there. Whitening only
  // parts/front.png therefore plants 8*8=64 cells with max-channel error 215
  // against the unchanged blue rig image. Both reference contributors remain
  // known on this patch; disjoint marker repacking cannot own that base error.
  const failHome705 = join(dir, 'source-grid-failure-scope');
  mkdirSync(failHome705);
  for (const name of ['rig.json', 'motion.json', 'parts.json', 'images', 'parts']) cpSync(join(scopeHome705, name), join(failHome705, name), { recursive: true });
  const failParts705 = readParts(join(failHome705, 'parts.json'));
  const failRig705 = JSON.parse(readFileSync(join(failHome705, 'rig.json'), 'utf8')) as typeof scopeRig705;
  const frontReference705 = readPng(join(failHome705, 'parts', 'front.png'));
  const frontImage705 = readPng(join(failHome705, 'images', 'front.png'));
  const backReference705 = readPng(join(failHome705, 'parts', 'back.png'));
  let knownPatch705 = 0;
  for (let y = 32; y < 40; y++) for (let x = 24; x < 32; x++) {
    const f = ((y - 20) * 26 + x - 18) * 4, b = (y * 30 + x - 4) * 4;
    if (frontImage705.data[f + 3] === 255 && backReference705.data[b + 3] > 0 && frontImage705.data[f] === 40) knownPatch705++;
    frontReference705.data.set([255, 255, 255, 255], f);
  }
  writeFileSync(join(failHome705, 'parts', 'front.png'), encodePngBytes(frontReference705));
  // The third drawing is last in the actual stack, but disjoint for base and
  // both extent alternatives. The new alternative alone moves its actual
  // 8x8 opaque square onto that same patch; its reference remains at (60,2).
  // This planted posed/third-occlusion defect keeps the counted pair names
  // back/front: no reference marker is present at the original pair's patch.
  failRig705.slots = [...failRig705.slots.filter(slot => slot.name !== 'marker'), failRig705.slots.find(slot => slot.name === 'marker')!];
  const cover705 = newRaster(10, 10);
  for (let y = 1; y < 9; y++) for (let x = 1; x < 9; x++) cover705.data.set([80, 160, 40, 255], (y * 10 + x) * 4);
  const coverReference705 = writeDrawing705('cover_marker', cover705, 60, 2, failHome705);
  failRig705.skins.default.marker.cover_marker = { image: 'cover_marker.png', x: -48 + 23 + 5, y: cropToSpineY(31 + 5, 96) };
  failParts705.alternates!.push({ name: 'cover', slots: { marker: 'cover_marker' },
    records: [record705(coverReference705)], ghost_px: {}, recomposite: { ...failParts705.alternates![0].recomposite! } });
  // Exactly one additional opaque source sample, outside authored D but
  // inside the already declared extent52 quad: crop (60+40,2+1)=(100,3).
  // The other four marker samples, original back/front geometry and art,
  // and both disjoint transparent-extent alternatives remain byte-identical.
  // Background is read from the actual stock frame below, not guessed RGB.
  const outsideMarker705 = marker705(52);
  const outsideRgba705 = [80, 160, 40, 255];
  outsideMarker705.data.set(outsideRgba705, (1 * 52 + 40) * 4);
  const outsideReference705 = writeDrawing705('outside_marker', outsideMarker705, 60, 2, failHome705);
  failRig705.skins.default.marker.outside_marker = attachment705(52, 'outside_marker.png');
  failParts705.alternates!.push({ name: 'outside', slots: { marker: 'outside_marker' },
    records: [record705(outsideReference705)], ghost_px: {}, recomposite: { ...failParts705.alternates![0].recomposite! } });
  writeFileSync(join(failHome705, 'rig.json'), JSON.stringify(failRig705));
  writeFileSync(join(failHome705, 'parts.json'), serializeParts(failParts705));
  const normalCrops705 = sourceCrops705.filter(row => row.fixture === 'normal');
  const defectCrops705 = [...normalCrops705.map(row => ({ ...row, fixture: 'defect' })), ...sourceCrops705.filter(row => row.fixture === 'defect')];
  writeFileSync(join(scopeHome705, 'SOURCE-CROPS.json'), JSON.stringify(normalCrops705));
  writeFileSync(join(failHome705, 'SOURCE-CROPS.json'), JSON.stringify(defectCrops705));
  return { scopeHome705, failHome705, knownPatch705, edgeRgba705, outsideRgba705, sourceCrops705: [...normalCrops705, ...defectCrops705] };
}
// CK705_TINY_FIXTURE_CONSTRUCTOR_END

/** One generated CLI check exposes every scope/kind, without changing art. */
export function runRowScopeFixture1089(dir: string): { status: number; figures: Record<string, unknown> | null; combinations: string[]; faults: string[]; omissionCaught: boolean } {
  mkdirSync(dir, { recursive: true });
  writeRun(join(dir, 'full'), SO_FULL);
  writeRun(join(dir, 'head'), FRAMED_HEAD);
  writeFileSync(join(dir, 'painting.png'), encodePngBytes(flatPainting()));
  writeFileSync(join(dir, 'animations.json'), JSON.stringify(SO_BEND));
  const config = join(dir, 'config.json');
  writeFileSync(config, JSON.stringify(soConfig(true)));
  const stage = join(dir, 'built');
  const built = runCli(['build', '--config', config, '--source', join(dir, 'painting.png'), '--full', join(dir, 'full'), '--head', join(dir, 'head'), '--out', stage]);
  if (built.status !== 0) throw new Error(`row fixture baseline refused: ${built.out}`);
  // A false binding declaration is the part finding; pixels and rig stay fixed.
  const partsPath = join(stage, 'parts.json');
  const parts = JSON.parse(readFileSync(partsPath, 'utf8')) as PartsFile;
  const lower = parts.parts.find(p => p.name === 'forearm_r');
  if (lower?.limb === undefined) throw new Error('row fixture has no lower limb');
  lower.limb.bone = 'root';
  writeFileSync(partsPath, JSON.stringify(parts));
  // The old support digest belongs to the unplanted manifest, not this fixture.
  rmSync(join(stage, 'part_support_domains.json'), { force: true });
  const rig = JSON.parse(readFileSync(join(stage, 'rig', 'rig.json'), 'utf8')) as { skeleton: { x: number; y: number; height: number }; bones: Array<{ name: string; x?: number; y?: number }> };
  const root = rig.bones[0], at = [(root.x ?? 0) - rig.skeleton.x, rig.skeleton.height - ((root.y ?? 0) - rig.skeleton.y)];
  const req = join(dir, 'requirements.json');
  writeRequirements(req, { requirements: [], fixed_skeleton: { source: 'generated root origin and a planted displaced observation', within_px: 0,
    joints: [{ name: 'aligned', bone: root.name, at }, { name: 'displaced', bone: root.name, at: [at[0] + 10, at[1]] }] } });
  const checked = runCli(['check', '--rig', join(stage, 'rig'), '--parts', stage, '--requirements', req, '--out', join(dir, 'check'), '--no-extremes', '--json']);
  const figures = readJsonFile(join(dir, 'check', 'check.json'));
  const faults = checkRowFaults(figures);
  const omitted = structuredClone(figures);
  let planted = false;
  const omit = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach(omit);
    else if (isDriveRecord(v)) {
      if (!planted && v.row_scope !== undefined) { delete v.row_kind; planted = true; }
      Object.values(v).forEach(omit);
    }
  };
  omit(omitted);
  return { status: checked.status, figures, combinations: checkRowCombinations(figures), faults,
    omissionCaught: planted && checkRowFaults(omitted).some(f => f.includes('row_kind')) };
}

/** Review controls: declared wind bars and a changed alternate's console. */
export function runRowReviewFixture1089(dir: string) {
  mkdirSync(dir, { recursive: true });
  const clothRoot = join(dir, 'cloth');
  mkdirSync(clothRoot);
  const cloth = clothBuild(clothRoot, 'rows');
  if (cloth.rig.status !== 0 || cloth.check?.status !== 0) throw new Error('wind-row fixture baseline did not pass');
  const spec = join(dir, 'wind-band.json');
  writeFileSync(spec, JSON.stringify({ spec: WIND_BAND_SPEC, min: 0, max: 8, step: 4, fps: 12, max_gap: 50, max_ghost: 20,
    pairs: ['hair_back:face', 'hair_back:skirt'] }));
  const windOut = join(dir, 'wind-check');
  const wind = runCli(['check', '--rig', cloth.out, '--parts', cloth.parts, '--out', windOut, '--wind-band', spec, '--no-extremes']);
  const windFigures = readJsonFile(join(windOut, 'check.json'));
  const band = windFigures?.[WIND_BAND_LINE] as WindBandLine | undefined;
  const kind = (row: unknown): unknown => (row as Record<string, unknown>).row_kind;
  const pairKinds = band?.pairs.map(row => ({ pair: row.pair, holds: row.holds_all, kind: kind(row), steps: row.steps.map(step => ({ holds: step.holds, kind: kind(step) })) })) ?? [];
  const windPass = wind.status === 0 && pairKinds.some(row => row.holds) && pairKinds.some(row => !row.holds) &&
    pairKinds.every(row => row.kind === (row.holds ? 'evidence' : 'finding') && row.steps.every(step => step.kind === (step.holds ? 'evidence' : 'finding'))) &&
    pairKinds.flatMap(row => row.steps).some(step => !step.holds);
  const scopeRoot = join(dir, 'scope');
  mkdirSync(scopeRoot);
  const { scopeHome705 } = writeSeamScope705Fixtures(scopeRoot);
  const scopeOut = join(dir, 'scope-check');
  const scope = runCli(['check', '--rig', scopeHome705, '--out', scopeOut, '--all-sets', '--no-extremes']);
  const figures = readJsonFile(join(scopeOut, 'check.json'));
  const sets = figures?.sets as Record<string, { seam_scope?: { changes?: unknown[] } }> | undefined;
  const changes = Object.values(sets ?? {}).flatMap(set => set.seam_scope?.changes ?? []);
  const consoleRows = scope.out.split('\n').filter(line => line.startsWith('  seam scope ('));
  const consolePass = scope.status === 0 && changes.length > 0 && consoleRows.length > 0 &&
    changes.some(row => kind(row) === 'evidence') && consoleRows.every(line => !/row_scope|row_kind|row_subjects/.test(line));
  return { windPass, consolePass, pairKinds, consoleRows, changes: changes.length, windStatus: wind.status, scopeStatus: scope.status,
    windOut, scopeOut, scopeHome: scopeHome705, clothRig: cloth.out, clothParts: cloth.parts, spec };
}

function runRowScopeCases1089(dir: string, say: ReturnType<typeof counter>['say']): void {
  const result = runRowScopeFixture1089(dir);
  const wanted = ['pair/evidence', 'pair/finding', 'part/evidence', 'part/finding', 'rig/evidence', 'rig/finding'];
  say('CK1060_CHECK_JSON_ROWS_CARRY_EVERY_SCOPE_AND_KIND', result.status === 1 && result.figures?.PASS === false && JSON.stringify(result.combinations) === JSON.stringify(wanted) && result.faults.length === 0,
    JSON.stringify({ exit: result.status, combinations: result.combinations, faults: result.faults }), 'generated limb seam warning, false binding and displaced art observation cover all six combinations through check --json');
  say('CK1061_A_PLANTED_ROW_METADATA_OMISSION_IS_REFUSED', result.omissionCaught,
    `missing row_kind ${result.omissionCaught ? 'caught' : 'MISSED'}`, 'every emitted object-array row and named requirement row is checked, including nested raw evidence');
  const review = runRowReviewFixture1089(join(dir, 'review'));
  say('CK1062_WIND_BAND_BREAKS_ARE_FINDINGS_AND_HOLDING_ROWS_ARE_EVIDENCE', review.windPass,
    JSON.stringify(review.pairKinds), 'pair and step kinds follow their declared gap/ghost holding predicates, including positive and negative controls');
  say('CK1063_ALTERNATE_SEAM_SCOPE_CONSOLE_KEEPS_LEGACY_CHANGES', review.consolePass,
    JSON.stringify({ status: review.scopeStatus, changes: review.changes, lines: review.consoleRows }), 'actual changed alternate rows keep JSON metadata while the per-set human-readable line excludes it');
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

/**
 * Issue #416, built by rigc and read by `check`. CK510: the dress fixture with its ruffle hem (fixtures/cloth.ts,
 * HEM), proposed with `cloth.bottomwear.part: "dress"` and the hip from joints, builds through the gate with one set
 * of trees in rig.json and the hem weighted to the dress's links skirt0_1 and skirt1_1 alone, and `check` reads
 * TEXTURE_STRETCH PASS on it with the physics on; the planted negative, the hem under the dress's box (HEM_BELOW, on
 * no link), builds with its own trees beside the dress's and the hem weighted to them. The other bars `check` prints
 * on this figure are not this card's and are not read here: BREATH_VISIBLE reads the dress's idle heat (AUTHORING,
 * *A skirt inside topwear*), and TIP_OVER_ROOT reads the hem's two halves.
 */
function runDressRiderCheckCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const root = temp('dress-rider-check');
  try {
    const hair: ClothRecipes = { 'back hair': clothRecipe()['back hair'], 'front hair': clothRecipe()['front hair'] };
    const recipe: ClothRecipes = { ...hair, bottomwear: { chains: 2, links: 2, wind: [1, 4], gravity: [2, 8], part: 'dress' } };
    const build = (label: string, hem: ProposeFixturePart, checked: boolean): { rig: number; check: { status: number; out: string } | null; bones: string[]; hemBones: string[] } => {
      const fixture = [...dressParts(DRESS), hem];
      const parts = join(root, `parts-${label}`);
      writeProposeFixture(parts, fixture, DRESS_RIG);
      const prop = propose(readPartSet(parts), dressHipJoints(), null, DEFAULT_GRID_RULE, recipe, true, { noBust: 'historical fixture: no bust landmarks recorded' });
      const cfg = join(root, `${label}.json`);
      writeFileSync(cfg, JSON.stringify({ ...proposalConfig(fixture, prop), constraints: prop.constraints ?? [] }));
      const out = join(root, `rig-${label}`);
      const rig = runCli(['rig', '--config', cfg, '--parts', parts, '--out', out]);
      if (rig.status !== 0 || !existsSync(join(out, 'rig.json'))) return { rig: rig.status, check: null, bones: [], hemBones: [] };
      const r = JSON.parse(readFileSync(join(out, 'rig.json'), 'utf8')) as { bones: Array<{ name: string }>; skins: Record<string, Record<string, Record<string, { weights?: Array<Array<{ bone: string; weight: number }>> }>>> };
      const ws = r.skins.default?.hem?.hem?.weights ?? [];
      const hemBones = [...new Set(ws.flatMap((v) => v.filter((w) => w.weight > 0).map((w) => w.bone)))].sort();
      const check = checked ? runCli(['check', '--rig', out, '--parts', parts, '--out', join(root, `check-${label}`)]) : null;
      return { rig: rig.status, check, bones: r.bones.map((b) => b.name), hemBones };
    };
    const on = build('on', HEM, true);
    const below = build('below', HEM_BELOW, false);
    const trees = (bones: readonly string[]): string => [...new Set(bones.filter((b) => /^skirt.*_\d+$/.test(b)).map((b) => b.replace(/\d+$/, '')))].join(',');
    const stretch = on.check === null ? 'check not run' : barLine(on.check.out, 'TEXTURE_STRETCH', 120);
    say(
      'CK510_THE_HEM_ON_THE_DECLARED_DRESS_BUILDS_ON_ONE_SET_OF_TREES_WEIGHTED_TO_THE_DRESS_S_LINKS_AND_TEXTURE_STRETCH_PASSES',
      on.rig === 0 && trees(on.bones) === 'skirt0_,skirt1_' && on.hemBones.join(',') === 'skirt0_1,skirt1_1' && stretch.startsWith('TEXTURE_STRETCH: PASS') &&
        below.rig === 0 && trees(below.bones) === 'skirt_hem0_,skirt_hem1_,skirt_dress0_,skirt_dress1_' && below.hemBones.some((b) => b.startsWith('skirt_hem')),
      `rig exit ${on.rig}; rig.json's trees ${trees(on.bones)}; the hem's vertices weighted to ${on.hemBones.join(', ') || 'nothing'}; ${stretch}. Planted, the hem under the dress's box: rig exit ${below.rig}; trees ${trees(below.bones)}; the hem weighted to ${below.hemBones.join(', ') || 'nothing'}`,
      "issue #416's bars on its fixture: exactly one set of trees, and TEXTURE_STRETCH passes with the hem riding (the consumer read 2.143 with two sets; this fixture read 1.275 both ways when measured, its worst mesh the back hair, so the bar here is the pass, not a difference); the plant is the form #416 replaces, a bottomwear part on its own trees",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #391's fixture (fixtures/rider.ts) proposed with its recipe, written as a config whose idle keys one thing:
 * the right tail's chain, `hairback_r0_`, amplitudes 0 and 30 degrees over the idle's own period, so link 1 bends 30
 * degrees at the quarter period and link 0 and head do not move; no physics constraint is written, so the pose is the
 * keys'. `edit` changes the config before it is written. Rigged by `rig`, compiled and rendered with `--geometry` by
 * rigc at 12 fps; returns the setup pose and the frames, or why there are none.
 */
function riderGeometry(root: string, label: string, edit: (c: Record<string, unknown>) => void = () => {}): { setup: RiderPose; frames: RiderPose[] } | string {
  const parts = join(root, 'parts');
  if (!existsSync(join(parts, 'parts.json'))) writeProposeFixture(parts, riderParts(), RIDER_RIG);
  const prop = propose(readPartSet(parts), undefined, null, DEFAULT_GRID_RULE, riderRecipe(), true, { noBust: 'historical fixture: no bust landmarks recorded' });
  const config = JSON.parse(JSON.stringify(proposalConfig(riderParts(), prop))) as Record<string, unknown>;
  config.motion = { ...prop.motion, tracks: [{ chain: 'hairback_r0_', amps: [0, 30], period: prop.motion.duration, phase: 0, lag: 0 }] };
  edit(config);
  const cfgPath = join(root, `${label}.json`);
  writeFileSync(cfgPath, JSON.stringify(config));
  const out = join(root, `rig-${label}`);
  const rig = runCli(['rig', '--config', cfgPath, '--parts', parts, '--out', out]);
  if (rig.status !== 0) return `rig exit ${rig.status}: ${lastLines(rig.out, 2).join(' | ')}`;
  const b = spawnSync(suiteRigc(), ['build', '--rig', join(out, 'rig.json'), '--motion', join(out, 'motion.json'), '--out', join(out, 'build')], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (b.status !== 0) return `rigc build exit ${b.status}: ${`${b.stdout}${b.stderr}`.trim().split('\n').slice(-2).join(' | ')}`;
  const r = spawnSync(suiteRigc(), ['render', '--candidate', join(out, 'build'), '--fps', String(IDLE_FPS), '--geometry', '--out', join(out, 'render')], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) return `rigc render exit ${r.status}: ${`${r.stdout}${r.stderr}`.trim().split('\n').slice(-2).join(' | ')}`;
  const g = readJsonAt(join(out, 'render', 'idle', 'geometry.json')) as { setup: RiderPose; frames: RiderPose[] };
  return { setup: g.setup, frames: g.frames };
}

/**
 * How a slot's posed vertices sit against one bone's carriage, over every frame: `dev` the largest distance from where
 * the bone would carry each setup vertex rigidly (its frame transform times the inverse of its setup transform), `move`
 * the largest distance from the setup vertex, `turn` the bone's largest turn from its setup rotation, degrees. Null
 * when the bone or the slot is not in the pose.
 */
function riderCarriage(g: { setup: RiderPose; frames: RiderPose[] }, bone: string, slot: string): { dev: number; move: number; turn: number } | null {
  const sb = g.setup.bones.find((x) => x.name === bone);
  const sv = g.setup.attachments.find((x) => x.slot === slot)?.vertices;
  if (sb === undefined || sv === undefined) return null;
  const det = sb.a * sb.d - sb.b * sb.c;
  let dev = 0;
  let move = 0;
  let turn = 0;
  for (const f of g.frames) {
    const fb = f.bones.find((x) => x.name === bone);
    const v = f.attachments.find((x) => x.slot === slot)?.vertices;
    if (fb === undefined || v === undefined || v.length !== sv.length) return null;
    turn = Math.max(turn, Math.abs(wrapDegrees(((Math.atan2(fb.c, fb.a) - Math.atan2(sb.c, sb.a)) * 180) / Math.PI)));
    for (let i = 0; i < v.length; i += 2) {
      const lx = (sb.d * (sv[i] - sb.worldX) - sb.b * (sv[i + 1] - sb.worldY)) / det;
      const ly = (-sb.c * (sv[i] - sb.worldX) + sb.a * (sv[i + 1] - sb.worldY)) / det;
      const ex = fb.a * lx + fb.b * ly + fb.worldX;
      const ey = fb.c * lx + fb.d * ly + fb.worldY;
      dev = Math.max(dev, Math.sqrt((v[i] - ex) * (v[i] - ex) + (v[i + 1] - ey) * (v[i + 1] - ey)));
      move = Math.max(move, Math.sqrt((v[i] - sv[i]) * (v[i] - sv[i]) + (v[i + 1] - sv[i + 1]) * (v[i + 1] - sv[i + 1])));
    }
  }
  return { dev, move, turn };
}

/** The largest distance between one slot's vertices in two poses of the same mesh; null when either lacks it or the counts differ. */
function riderSlotGap(a: RiderPose, b: RiderPose, slot: string): number | null {
  const va = a.attachments.find((x) => x.slot === slot)?.vertices;
  const vb = b.attachments.find((x) => x.slot === slot)?.vertices;
  if (va === undefined || vb === undefined || va.length !== vb.length) return null;
  let m = 0;
  for (let i = 0; i < va.length; i += 2) m = Math.max(m, Math.sqrt((va[i] - vb[i]) * (va[i] - vb[i]) + (va[i + 1] - vb[i + 1]) * (va[i + 1] - vb[i + 1])));
  return m;
}

/**
 * A hundredth of a rig pixel: the distance under which two posed vertices draw the same pixel at any frame scale
 * the renders use (at most about 1, `seam_frame_scale` in the examples' check.json). Not measured: a definition of
 * "the same place" for a vertex.
 */
const RIDER_SAME_PX = 0.01;

/**
 * Issue #391, posed by rigc. CK490 (bar 1 on the fixture, and its negative): with link 1 of the right tail bent 30
 * degrees, the strip that rides it is carried by it rigidly — every vertex where the link carries it, at every frame —
 * so it stays over the tail, while the knot, on no link, does not move. CK491 (the old own-chain ribbon planted, and
 * the restated bar 2): the strip given back the accessory rule's form — its own bone on head and a pendant chain under
 * it, the mesh on those — is left behind by the bend, by as far as the strip moves when it rides; and against that
 * plant, every other slot is where it was at every frame and the strip itself is where it was at the setup pose: the
 * change moves the ribbon and nothing else.
 */
function runRiderCheckCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const root = temp('rider-check');
  try {
    const good = riderGeometry(root, 'rides');
    const rides = typeof good === 'string' ? null : riderCarriage(good, 'hairback_r0_1', 'strip');
    const knot = typeof good === 'string' ? null : riderCarriage(good, 'head', 'knot');
    const f = (x: number): string => pyRound(x, 6).toString();
    say(
      'CK490_A_STRIP_ON_A_BENT_LINK_IS_CARRIED_BY_IT_AND_A_PART_ON_NO_LINK_STAYS_PUT',
      rides !== null && knot !== null && Math.abs(rides.turn - 30) < 1e-3 && rides.dev <= RIDER_SAME_PX && rides.move > RIDER_SAME_PX && knot.move <= RIDER_SAME_PX,
      typeof good === 'string'
        ? good
        : `hairback_r0_1 turns at most ${rides === null ? 'n/a' : f(rides.turn)} degrees (want 30, the key's amplitude at the quarter period, frame 10 of 40 at ${IDLE_FPS} fps); the strip: at most ${rides === null ? 'n/a' : f(rides.dev)} rig px from the link's carriage (want <= ${RIDER_SAME_PX}), moving up to ${rides === null ? 'n/a' : f(rides.move)} rig px; the knot moves at most ${knot === null ? 'n/a' : f(knot.move)} rig px (want <= ${RIDER_SAME_PX})`,
      "issue #391's bar on a synthetic fixture: a strip overlapping a two-link tail follows the tail at a bend, and one that overlaps no link stays where it is; nothing keys head, so the knot's figure is the negative's own",
    );

    const old = riderGeometry(root, 'own-chain', (c) => {
      // The accessory rule's form on this strip, as main drafted it before #391: a bone on head across the strip's
      // middle row, a two-link pendant chain under it down the tail's column, and the mesh on the two.
      (c.bones as unknown[]).push({ name: 'hairpin', parent: 'head', at: [44, 255], tip: [81, 255] }, { chain: 'hairpin_tassel', parent: 'hairpin', points: [[62, 256], [62, 258]], tip: [62, 261] });
      const meshes = c.meshes as Record<string, Record<string, unknown>>;
      meshes.strip = { ...meshes.strip, segments: [['hairpin', [44, 255], [81, 255]], 'hairpin_tassel'] };
    });
    const left = typeof old === 'string' ? null : riderCarriage(old, 'hairback_r0_1', 'strip');
    const others = ['hair_back', 'knot', 'face'];
    let otherGap: number | null = 0;
    if (typeof good !== 'string' && typeof old !== 'string') {
      if (good.frames.length !== old.frames.length) otherGap = null;
      else {
        for (let i = 0; i < good.frames.length && otherGap !== null; i++) {
          for (const s of others) {
            const gap = riderSlotGap(good.frames[i], old.frames[i], s);
            otherGap = gap === null || otherGap === null ? null : Math.max(otherGap, gap);
          }
        }
      }
    }
    const setupGap = typeof good === 'string' || typeof old === 'string' ? null : riderSlotGap(good.setup, old.setup, 'strip');
    say(
      'CK491_THE_OLD_OWN_CHAIN_RIBBON_IS_LEFT_OFF_THE_BENT_TAIL_AND_AGAINST_IT_ONLY_THE_RIBBON_MOVES_AND_NOT_AT_THE_SETUP_POSE',
      left !== null && rides !== null && left.dev > RIDER_SAME_PX && left.move <= RIDER_SAME_PX && otherGap !== null && otherGap <= RIDER_SAME_PX && setupGap !== null && setupGap <= RIDER_SAME_PX,
      typeof old === 'string'
        ? old
        : `the planted own-chain strip: up to ${left === null ? 'n/a' : f(left.dev)} rig px from the bent link's carriage (the rider: ${rides === null ? 'n/a' : f(rides.dev)}), moving ${left === null ? 'n/a' : f(left.move)} rig px — left where the tail was; ${others.join(', ')} against the rider's build at every one of ${old.frames.length} frames: at most ${otherGap === null ? 'not comparable' : f(otherGap)} rig px apart; the strip at the setup pose: ${setupGap === null ? 'not comparable' : f(setupGap)} rig px apart (each want <= ${RIDER_SAME_PX})`,
      "the plant is the form #391 replaces, which must be seen to fail CK490's reading — it survives its own mutant by naming the distance, not by crashing; and the restated bar 2 (the card's still calm does not exist: the tails move under gravity and the old ribbon swung on its own keyed pendant): every slot but the ribbon is identical in every frame, and the ribbon is identical at the setup pose",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #538: `check --environment <file>` on the cloth fixture (fixtures/cloth.ts, the CLOTH_SETTLES fixture).
 * CK514 bar 1: a schedule stating rigc's initial world, wind [1, 0] and gravity [0, 1], reads the idle frames and
 * `check.json` of a run without the flag, byte for byte, but for the `environment` key — and the run without the flag
 * writes no such key; wind [0, 0] is a calm, not that world, and moves the readings; two runs under one schedule are
 * byte-identical. CK515 bar 2: a gust changes the fold and stretch bars and the settle warnings, and the line and
 * `check.json` name the schedule's digest. CK516 bar 3: every malformed schedule, and a path with nothing at it, is
 * `CHECK_ENVIRONMENT` with rig-c's own sentence, exit 1, `--out` not written. CK517: what rigc render refuses of a
 * well-formed schedule on this rig — no physics constraint, a step after the idle — is `CHECK_ENVIRONMENT` with rigc's
 * line; `build --environment` refuses a malformed one under [assemble], before it assembles.
 */
function runEnvironmentCheckCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const root = temp('check-environment');
  try {
    const bare = clothBuild(root, 'bare');
    const schedule = (name: string, text: string): string => {
      const path = join(root, `${name}.json`);
      writeFileSync(path, text);
      return path;
    };
    const steps = (list: unknown[]): string => JSON.stringify({ spec: 'rigc-environment/1', steps: list });
    const run = (label: string, env: string | null): { status: number; out: string; dir: string; text: string | null } => {
      const dir = join(root, `check-${label}`);
      const r = runCli(['check', '--rig', bare.out, '--parts', bare.parts, '--out', dir, ...(env === null ? [] : ['--environment', env])]);
      return { ...r, dir, text: existsSync(join(dir, 'check.json')) ? readFileSync(join(dir, 'check.json'), 'utf8') : null };
    };
    const idleHashes = (dir: string): string[] => {
      const d = join(dir, 'idle_frames', 'idle');
      return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.png')).sort().map((f) => createHash('sha256').update(readFileSync(join(d, f))).digest('hex')) : [];
    };
    const withoutEnv = (text: string | null): string | null => {
      if (text === null) return null;
      const parsed = JSON.parse(text) as Record<string, unknown>;
      delete parsed.environment;
      return `${JSON.stringify(parsed, null, 1)}\n`;
    };
    const fig = (text: string | null): Record<string, unknown> => (text === null ? {} : (JSON.parse(text) as Record<string, unknown>));
    const none = { status: bare.check?.status ?? -1, out: bare.check?.out ?? '', dir: bare.checkOut, text: existsSync(join(bare.checkOut, 'check.json')) ? readFileSync(join(bare.checkOut, 'check.json'), 'utf8') : null };
    const initialPath = schedule('initial', steps([{ t: 0, wind: [1, 0], gravity: [0, 1] }]));
    const calmPath = schedule('calm', steps([{ t: 0, wind: [0, 0], gravity: [0, 1] }]));
    const gustPath = schedule('gust', steps([{ t: 0, wind: [1, 0] }, { t: 0.5, wind: [40, 0] }]));
    const initial = run('initial', initialPath);
    const calm = run('calm', calmPath);
    const gust = run('gust', gustPath);
    const gust2 = run('gust-again', gustPath);
    const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
    const stretchOf = (text: string | null): number => Number((fig(text).TEXTURE_STRETCH as Record<string, unknown> | undefined)?.severity);
    const tipOf = (text: string | null): number => Number(((fig(text).TIP_OVER_ROOT as Record<string, unknown> | undefined)?.parts as Array<Record<string, unknown>> | undefined)?.[0]?.ratio);
    const foldingOf = (text: string | null): number => (((fig(text)[FOLD_LINE] as Record<string, unknown> | undefined)?.folding as unknown[] | undefined) ?? []).length;
    const warnOf = (text: string | null): number => Number((fig(text)[CLOTH_LINE] as Record<string, unknown> | undefined)?.warnings);
    const envLine = (out: string): string => out.split('\n').map((l) => l.trim()).find((l) => l.startsWith('environment: ')) ?? '';
    const initialRecord = fig(initial.text).environment as Record<string, unknown> | undefined;
    const noneHashes = idleHashes(none.dir);
    say(
      'CK514_A_SCHEDULE_STATING_RIGCS_INITIAL_WORLD_READS_WHAT_NO_FLAG_READS_AND_A_CALM_DOES_NOT',
      none.status === 0 &&
        none.text !== null &&
        !('environment' in fig(none.text)) &&
        initial.status === 0 &&
        withoutEnv(initial.text) === none.text &&
        noneHashes.length > 0 &&
        JSON.stringify(idleHashes(initial.dir)) === JSON.stringify(noneHashes) &&
        Object.keys(fig(initial.text)).slice(0, 8).join(',') === 'spec,bar_outcomes,build,gate_spine_html_green,rigc_entry,pack_mode,environment,loop_max_diff' &&
        JSON.stringify(initialRecord) === JSON.stringify({ path: '../initial.json', sha256: sha(initialPath), steps: 1 }) &&
        resolve(initial.dir, String(initialRecord?.path ?? '')) === resolve(initialPath) &&
        calm.status === 0 &&
        withoutEnv(calm.text) !== none.text &&
        stretchOf(calm.text) !== stretchOf(none.text) &&
        gust.text !== null &&
        gust.text === gust2.text,
      `no flag: exit ${none.status}, environment key ${'environment' in fig(none.text)}; initial world [1, 0] / [0, 1]: exit ${initial.status}, check.json minus environment ${withoutEnv(initial.text) === none.text ? 'byte-identical' : 'DIFFERS'}, ${idleHashes(initial.dir).length} idle PNG(s) ${JSON.stringify(idleHashes(initial.dir)) === JSON.stringify(noneHashes) ? 'identical' : 'DIFFER'}, record ${JSON.stringify(initialRecord === undefined ? null : { ...initialRecord, path: '<schedule>' })}; calm wind [0, 0]: TEXTURE_STRETCH ${stretchOf(none.text)} -> ${stretchOf(calm.text)}, TIP_OVER_ROOT ratio ${tipOf(none.text)} -> ${tipOf(calm.text)}; the gust twice: check.json ${gust.text !== null && gust.text === gust2.text ? 'byte-identical' : 'DIFFERS'}`,
      "issue #538 bar 1, as the card's own world says it: rigc's initial world is wind [1, 0] and gravity [0, 1] (@rig-c/core/environment), so the still schedule is the one stating it — wind [0, 0] is a calm the chains answer; the schedule reaches the renders and moves no byte the readings did not read, and without the flag no key is written",
    );
    say(
      'CK515_A_GUST_CHANGES_THE_FOLD_AND_STRETCH_READINGS_AND_THE_LINE_AND_CHECK_JSON_NAME_ITS_DIGEST',
      gust.status === 1 &&
        stretchOf(gust.text) !== stretchOf(none.text) &&
        foldingOf(gust.text) !== foldingOf(none.text) &&
        JSON.stringify(fig(gust.text).environment) === JSON.stringify({ path: '../gust.json', sha256: sha(gustPath), steps: 2 }) &&
        envLine(gust.out) === environmentLine({ path: '../gust.json', sha256: sha(gustPath), steps: 2 }) &&
        envLine(gust.out).includes(`sha256 ${sha(gustPath).slice(0, 16)}`),
      `wind [1, 0] then [40, 0] from 0.5 s: exit ${none.status} -> ${gust.status}; TEXTURE_STRETCH severity ${stretchOf(none.text)} -> ${stretchOf(gust.text)} (${String((fig(none.text).TEXTURE_STRETCH as Record<string, unknown> | undefined)?.status)} -> ${String((fig(gust.text).TEXTURE_STRETCH as Record<string, unknown> | undefined)?.status)}); ${FOLD_LINE} folding meshes ${foldingOf(none.text)} -> ${foldingOf(gust.text)}; TIP_OVER_ROOT ratio ${tipOf(none.text)} -> ${tipOf(gust.text)}; ${CLOTH_LINE} warnings ${warnOf(none.text)} -> ${warnOf(gust.text)}; line: ${envLine(gust.out).replace(gustPath, '<schedule>').slice(0, 90)}…; check.json sha256 ${String((fig(gust.text).environment as Record<string, unknown> | undefined)?.sha256)}`,
      "issue #538 bar 2 and the card's \"PR carries\": a schedule that moves a physics chain moves the readings taken under it, and the report names which schedule by its digest",
    );

    // CK516: the mutants, each read by rig-c's reader here too, so the detail is held to rigc's own sentence.
    const mutants: Array<[string, string]> = [
      ['spec', JSON.stringify({ spec: 'rigc-environment/2', steps: [{ t: 0, wind: [1, 0] }] })],
      ['unordered', steps([{ t: 0.5, wind: [1, 0] }, { t: 0.25, wind: [2, 0] }])],
      ['negative-t', steps([{ t: -1, wind: [1, 0] }])],
      ['null-in-pair', steps([{ t: 0, wind: [1, null] }])],
      ['not-finite', '{"spec":"rigc-environment/1","steps":[{"t":0,"wind":[1e999,0]}]}'],
      ['changes-nothing', steps([{ t: 0 }])],
      ['unknown-key', steps([{ t: 0, wind: [1, 0], gust: [2, 0] }])],
    ];
    const mutantRows = mutants.map(([label, text]) => {
      const path = schedule(`m-${label}`, text);
      let want = '';
      try {
        readEnvironmentSchedule(text, path);
      } catch (err) {
        if (err instanceof EnvironmentError) want = err.message;
      }
      return { label, path, want, r: run(`m-${label}`, path) };
    });
    const missingPath = join(root, 'no-such-schedule.json');
    const missing = { label: 'missing', path: missingPath, want: `--environment ${missingPath}: nothing at ${missingPath} — it takes a schedule file { "spec": "rigc-environment/1", "steps": [...] }`, r: run('m-missing', missingPath) };
    const failOf = (out: string): string => out.split('\n').map((l) => l.trim()).find((l) => l.startsWith('FAIL')) ?? '';
    const refusedRight = (row: { path: string; want: string; r: { status: number; out: string; dir: string } }): boolean =>
      row.want !== '' && row.r.status === 1 && !existsSync(row.r.dir) && failOf(row.r.out) === `FAIL  ${ENVIRONMENT_RULE}: ${row.path} — ${row.want} (see rig-parts guide ${ENVIRONMENT_RULE})`;
    const all = [...mutantRows, missing];
    let direct = '';
    try {
      readCheckEnvironment(missingPath);
    } catch (err) {
      direct = err instanceof PartsError ? err.problems.map((q) => q.code).join(',') : String(err);
    }
    say(
      'CK516_EVERY_MALFORMED_SCHEDULE_AND_A_MISSING_FILE_IS_CHECK_ENVIRONMENT_WITH_RIGCS_SENTENCE_AND_NOTHING_WRITTEN',
      all.every(refusedRight) && direct === ENVIRONMENT_RULE,
      all.map((row) => `${row.label}: exit ${row.r.status}, --out ${existsSync(row.r.dir) ? 'WRITTEN' : 'absent'}, ${refusedRight(row) ? 'rigc\'s sentence' : `WRONG: ${failOf(row.r.out).slice(0, 160)}`}`).join('; ') + `; readCheckEnvironment on the missing path -> ${direct}`,
      "issue #538 bar 3: the schedule is read once, by rig-c's own reader, before rigc --version or a build — a wrong spec, an unordered or negative t, a pair holding null or Infinity (JSON's 1e999), a step changing nothing, a key rigc does not read, and a path with nothing at it each refuse by name with rigc's words, and --out is never created",
    );

    // CK517: rigc render's own refusals of a well-formed schedule, and build's pre-read.
    const nophysics = clothBuild(root, 'nophysics', (cs) => cs.filter((c) => c.type !== 'physics'));
    const npDir = join(root, 'check-nophysics-env');
    const np = nophysics.rig.status === 0 ? runCli(['check', '--rig', nophysics.out, '--parts', nophysics.parts, '--out', npDir, '--environment', gustPath]) : { status: -1, out: nophysics.rig.out };
    const latePath = schedule('late', steps([{ t: 0, wind: [1, 0] }, { t: 9, wind: [2, 0] }]));
    const late = run('late', latePath);
    const rigcSaid = (out: string, path: string, sentence: string): boolean => failOf(out).startsWith(`FAIL  ${ENVIRONMENT_RULE}: ${path} — --environment ${path}: ${sentence}`);
    const buildOut = join(root, 'build-env');
    const built = runCli(['build', '--config', join(root, 'bare.json'), '--source', join(root, 'none.png'), '--full', join(root, 'none'), '--out', buildOut, '--environment', mutantRows[0].path]);
    const builtFail = built.out.split('\n').find((l) => l.includes(`FAIL  ${ENVIRONMENT_RULE}`)) ?? '';
    say(
      'CK517_RIGC_RENDERS_REFUSAL_OF_A_SCHEDULE_ON_THIS_RIG_IS_CHECK_ENVIRONMENT_AND_BUILD_REFUSES_BEFORE_IT_ASSEMBLES',
      np.status === 1 &&
        rigcSaid(np.out, gustPath, 'the skeleton declares no physics constraint, so no environment moves anything in it') &&
        late.status === 1 &&
        rigcSaid(late.out, latePath, "entry 1's t 9 falls after the last frame of every set drawn") &&
        built.status === 1 &&
        builtFail.startsWith(`[assemble]   FAIL  ${ENVIRONMENT_RULE}: ${mutantRows[0].path} — ${mutantRows[0].want}`) &&
        !existsSync(join(buildOut, 'parts.json')),
      `no physics constraint: exit ${np.status}, ${failOf(np.out).replace(new RegExp(gustPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '<schedule>').slice(0, 170)}; a step at 9 s of a 3.333 s idle: exit ${late.status}, ${failOf(late.out).replace(new RegExp(latePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '<schedule>').slice(0, 170)}; build with a wrong spec: exit ${built.status}, ${builtFail.replace(mutantRows[0].path, '<schedule>').slice(0, 90)}…, parts.json ${existsSync(join(buildOut, 'parts.json')) ? 'WRITTEN' : 'absent'}`,
      "issue #538: what a well-formed schedule cannot do to this rig is rigc render's to refuse, not this package's to re-derive — its --environment line is carried by name; build reads the schedule by the same reader before assemble, as it reads --requirements",
    );
    runWindBandCases(root, bare, nophysics, say);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #590: `check --wind-band <spec.json>` and `build --wind-band <spec.json>` (`rig-parts-wind-band/1`).
 * WB01: a steady-wind sweep across `min..max` by `step` on the cloth fixture reports `WIND_BAND` (`mode: "steady"`,
 * `band`, `pairs_holding_all_steps`, and per-pair `band`, `breaks`, `readings`), prints one `WIND_BAND:` line per
 * pair that breaks inside the swept range plus the summary line, leaves `PASS: true`, and removes its `_wind_band`
 * scratch directory. WB02: the planted mutants (`ignoreBreaks` and `silentPairs`) fail WB01's predicate. WB03: the
 * `--max 16` seam optimization is byte-exact against `--max 640` (`idle/seam.json` identical byte for byte). WB04:
 * every missing/malformed field, unknown key, >64 step range, unknown slot, unbanded pair (`face:skirt`), non-physics
 * rig, or zero-wind physics rig is refused as `CHECK_WIND_BAND` with `--out` absent, and `build --wind-band` refuses
 * before `parts.json` is written. WB05: `check` without `--wind-band` writes no `WIND_BAND` key or console line and
 * is byte-identical to the `--wind-band` run minus `WIND_BAND`, and `rig-parts guide` resolves `CHECK_WIND_BAND` and
 * `WIND_BAND`.
 */
function runWindBandCases(
  root: string,
  bare: ReturnType<typeof clothBuild>,
  nophysics: ReturnType<typeof clothBuild>,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
): void {
  const wbDir = join(root, 'wind-band');
  mkdirSync(wbDir, { recursive: true });
  const writeSpec = (name: string, doc: unknown): string => {
    const p = join(wbDir, `${name}.json`);
    writeFileSync(p, typeof doc === 'string' ? doc : `${JSON.stringify(doc, null, 2)}\n`);
    return p;
  };
  // In CLOTH_PARTS, hair_back's crown (y 20..72) and face (y 44..94) sit on `head` with 0 relative motion under wind,
  // while hair_back's physics tails (x 50..76, 164..190, y 72..300) and skirt's physics tiers (x 68..172, y 160..280)
  // overlap at the hem and open under strong steady wind.
  const specPath = writeSpec('good', {
    spec: WIND_BAND_SPEC,
    min: 0,
    max: 8,
    step: 4,
    fps: 12,
    max_gap: 50,
    max_ghost: 20,
    pairs: ['hair_back:face', 'hair_back:skirt'],
  });
  const checkOut = join(wbDir, 'check-good');
  const goodRun = runCli(['check', '--rig', bare.out, '--parts', bare.parts, '--out', checkOut, '--wind-band', specPath]);
  const goodText = existsSync(join(checkOut, 'check.json')) ? readFileSync(join(checkOut, 'check.json'), 'utf8') : null;
  const goodJson = goodText === null ? null : (JSON.parse(goodText) as Record<string, unknown>);
  const wb = (goodJson?.[WIND_BAND_LINE] as WindBandLine | undefined) ?? null;
  const pairHold = wb?.pairs.find((p) => p.pair === 'hair_back|face') ?? null;
  const pairBreak = wb?.pairs.find((p) => p.pair === 'hair_back|skirt') ?? null;
  const printedWbLines = goodRun.out
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith(`${WIND_BAND_LINE}:`));
  const expectedWbLines = wb === null ? [] : windBandLines(wb).map((l) => l.trim());
  const scratchGone = !existsSync(join(checkOut, '_wind_band'));
  say(
    'WB01_STEADY_WIND_SWEEP_REPORTS_THE_BAND_EACH_PAIR_HOLDS_AND_THE_BREAKING_PAIR_LINE',
    goodRun.status === 0 &&
      goodJson?.PASS === true &&
      wb !== null &&
      wb.status === 'REPORTED' &&
      wb.spec === WIND_BAND_SPEC &&
      wb.path === '../good.json' &&
      resolve(checkOut, wb.path) === resolve(specPath) &&
      wb.sha256 === createHash('sha256').update(readFileSync(specPath)).digest('hex') &&
      wb.steady_wind_only === true &&
      JSON.stringify(wb.steps) === '[0,4,8]' &&
      JSON.stringify(wb.gravity) === '[0,1]' &&
      wb.fps === 12 &&
      wb.max_gap === 50 &&
      wb.max_ghost === 20 &&
      wb.holds_from === 0 &&
      wb.holds_to === 0 &&
      wb.pairs_holding_all === 1 &&
      pairHold !== null &&
      pairHold.holds_all === true &&
      pairHold.holds_from === 0 &&
      pairHold.holds_to === 8 &&
      pairHold.first_break_below === null &&
      pairHold.first_break_above === null &&
      pairHold.steps.length === 3 &&
      pairBreak !== null &&
      pairBreak.holds_all === false &&
      pairBreak.holds_from === 0 &&
      pairBreak.holds_to === 0 &&
      pairBreak.first_break_below === null &&
      pairBreak.first_break_above?.x === 4 &&
      pairBreak.steps.length === 3 &&
      printedWbLines.length === 2 &&
      JSON.stringify(printedWbLines) === JSON.stringify(expectedWbLines) &&
      printedWbLines[0].includes('band [0, 0] of [0, 8]; 1/2 pair(s) hold throughout') &&
      printedWbLines[1].startsWith('WIND_BAND: pair "hair_back|skirt" — holds [0, 0]; first break above at x = 4') &&
      scratchGone,
    `exit ${goodRun.status}, PASS=${String(goodJson?.PASS)}, band=[${String(wb?.holds_from)}, ${String(wb?.holds_to)}], holdingAll=${String(wb?.pairs_holding_all)}; hair_back|face holds=[${String(pairHold?.holds_from)}, ${String(pairHold?.holds_to)}]; hair_back|skirt holds=[${String(pairBreak?.holds_from)}, ${String(pairBreak?.holds_to)}] steps=${JSON.stringify(pairBreak?.steps ?? [])}; console=${JSON.stringify(printedWbLines)}; scratchGone=${scratchGone}`,
    'issue #590: check --wind-band sweeps steady wind [x, 0] with gravity [0, 1] across min..max by step, records each pair\'s steps, breaks and steady-wind band in check.json\'s WIND_BAND without flipping PASS, and prints the summary line plus one WIND_BAND line per breaking pair',
  );

  // WB02: planted mutants — ignoring breaks or silencing per-pair console lines fails WB01's check.
  const rigDoc = JSON.parse(readFileSync(join(bare.out, 'rig.json'), 'utf8')) as Record<string, unknown>;
  const motionDoc = JSON.parse(readFileSync(join(bare.out, 'motion.json'), 'utf8')) as Record<string, unknown>;
  const parsedWb = readWindBand(specPath);
  resolveWindBand(parsedWb, {
    rig: rigDoc,
    rigPath: join(bare.out, 'rig.json'),
    motion: motionDoc,
    motionPath: join(bare.out, 'motion.json'),
  });
  const runRigc: RigcRunner = (args) => {
    const r = spawnSync(suiteRigc(), [...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
    return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  const mutWb = measureWindBand(
    parsedWb,
    join(checkOut, 'build'),
    join(wbDir, 'scratch-mut'),
    ['idle'],
    runRigc,
    { ignoreBreaks: true },
  );
  const mutSilentLines = wb === null ? [] : windBandLines(wb, { silentPairs: true });
  say(
    'WB02_PLANTED_MUTANTS_IGNORING_BREAKS_OR_SILENCING_PAIR_LINES_FAIL_THE_READING',
    mutWb.pairs_holding_all === 2 &&
      mutWb.holds_from === 0 &&
      mutWb.holds_to === 8 &&
      mutWb.pairs.every((p) => p.holds_all && p.holds_from === 0 && p.holds_to === 8 && p.first_break_below === null && p.first_break_above === null) &&
      mutSilentLines.length === 1 &&
      !mutSilentLines.some((l) => l.includes('pair "hair_back|skirt"')),
    `ignoreBreaks: holdingAll=${String(mutWb.pairs_holding_all)}, band=[${String(mutWb.holds_from)}, ${String(mutWb.holds_to)}]; silentPairs lines=${JSON.stringify(mutSilentLines)}`,
    'issue #590: a mutant that ignores max_gap/max_ghost breaks reports every pair as holding [0, 8], and a mutant that omits per-pair console lines prints only the summary line; both fail WB01',
  );

  // WB03: ruling 5 — seam.json is byte-identical at --max 16 and --max 640 under steady wind.
  const envStepPath = writeSpec('env-step-4', {
    spec: 'rigc-environment/1',
    steps: [{ t: 0, wind: [4, 0], gravity: [0, 1] }],
  });
  const seam16Dir = join(wbDir, 'seam-16');
  const seam640Dir = join(wbDir, 'seam-640');
  const r16 = runRigc([
    'render',
    '--candidate',
    join(checkOut, 'build'),
    '--seam',
    'hair_back:skirt',
    '--fps',
    '12',
    '--max',
    '16',
    '--environment',
    envStepPath,
    '--out',
    seam16Dir,
  ]);
  const r640 = runRigc([
    'render',
    '--candidate',
    join(checkOut, 'build'),
    '--seam',
    'hair_back:skirt',
    '--fps',
    '12',
    '--max',
    '640',
    '--environment',
    envStepPath,
    '--out',
    seam640Dir,
  ]);
  const seam16Bytes = existsSync(join(seam16Dir, 'idle', 'seam.json')) ? readFileSync(join(seam16Dir, 'idle', 'seam.json'), 'utf8') : '';
  const seam640Bytes = existsSync(join(seam640Dir, 'idle', 'seam.json')) ? readFileSync(join(seam640Dir, 'idle', 'seam.json'), 'utf8') : '';
  const f16 = existsSync(join(seam16Dir, 'frames.json')) ? readFrameSet(seam16Dir) : null;
  const f640 = existsSync(join(seam640Dir, 'frames.json')) ? readFrameSet(seam640Dir) : null;
  say(
    'WB03_SEAM_JSON_IS_BYTE_IDENTICAL_AT_MAX_16_AND_MAX_640',
    r16.status === 0 &&
      r640.status === 0 &&
      seam16Bytes.length > 0 &&
      seam16Bytes === seam640Bytes &&
      f16 !== null &&
      f640 !== null &&
      Math.max(f16.viewport.pixelWidth, f16.viewport.pixelHeight) <= 16 &&
      Math.max(f640.viewport.pixelWidth, f640.viewport.pixelHeight) > 16,
    `r16=${r16.status} (${f16?.viewport.pixelWidth ?? 0}x${f16?.viewport.pixelHeight ?? 0}), r640=${r640.status} (${f640?.viewport.pixelWidth ?? 0}x${f640?.viewport.pixelHeight ?? 0}), seam.json bytes=${seam16Bytes.length}, identical=${seam16Bytes === seam640Bytes}`,
    'issue #590 ruling 5: rigc render --seam computes seam cells on the canonical drawing grid independent of the frame raster size (--max), so --max 16 and --max 640 produce byte-identical seam.json',
  );

  // WB04: every malformed or inapplicable wind-band spec is refused as CHECK_WIND_BAND with nothing written.
  const baseSpec = {
    spec: WIND_BAND_SPEC,
    min: 0,
    max: 4,
    step: 2,
    fps: 12,
    max_gap: 0,
    max_ghost: 5,
    pairs: ['hair_back:face'],
  };
  const badSpecs: Array<[string, unknown, string]> = [
    ['not-json', '{not json', 'does not parse as JSON'],
    ['not-obj', '[]', `is an array; a ${WIND_BAND_SPEC} JSON object is required`],
    ['unknown-key', { ...baseSpec, extra: 1 }, 'unknown key;'],
    ['no-spec', { ...baseSpec, spec: undefined }, 'is missing;'],
    ['bad-spec', { ...baseSpec, spec: 'rig-parts-wind-band/2' }, `is "rig-parts-wind-band/2"; "${WIND_BAND_SPEC}" is required`],
    ['no-min', { ...baseSpec, min: undefined }, 'is missing;'],
    ['no-max', { ...baseSpec, max: undefined }, 'is missing;'],
    ['no-step', { ...baseSpec, step: undefined }, 'is missing;'],
    ['no-fps', { ...baseSpec, fps: undefined }, 'is missing;'],
    ['no-gap', { ...baseSpec, max_gap: undefined }, 'is missing;'],
    ['no-ghost', { ...baseSpec, max_ghost: undefined }, 'is missing;'],
    ['no-pairs', { ...baseSpec, pairs: undefined }, 'is missing;'],
    ['min-ge-max', { ...baseSpec, min: 4, max: 4 }, 'min is 4 and max is 4; min < max is required'],
    ['step-le-0', { ...baseSpec, step: 0 }, 'is 0; a positive number (> 0) is required'],
    ['non-int-steps', { ...baseSpec, min: 0, max: 1, step: 0.3 }, 'an integer number of steps (within 1e-6) is required'],
    ['too-many-steps', { ...baseSpec, min: 0, max: WIND_BAND_MAX_STEPS + 1, step: 1 }, `between 1 and ${WIND_BAND_MAX_STEPS} steps is required`],
    ['bad-fps', { ...baseSpec, fps: 0 }, 'is 0; a positive integer (>= 1) is required'],
    ['neg-gap', { ...baseSpec, max_gap: -1 }, 'is -1; a non-negative integer (>= 0) is required'],
    ['frac-ghost', { ...baseSpec, max_ghost: 1.5 }, 'is 1.5; a non-negative integer (>= 0) is required'],
    ['empty-pairs', { ...baseSpec, pairs: [] }, 'a non-empty array of "<a>|<b>" or "<a>:<b>" slot pairs is required'],
    ['same-slot', { ...baseSpec, pairs: ['face:face'] }, 'naming two distinct non-empty slots is required'],
    ['dup-pair', { ...baseSpec, pairs: ['hair_back:face', 'face|hair_back'] }, 'duplicates an earlier pair in pairs'],
  ];
  const badReaderOk = badSpecs.every(([label, doc, needle]) => {
    const p = writeSpec(`bad-${label}`, doc);
    try {
      readWindBand(p);
      return false;
    } catch (err) {
      return err instanceof PartsError && err.problems.every((q) => q.code === WIND_BAND_RULE) && err.problems.some((q) => q.detail.includes(needle));
    }
  });
  const missingWbPath = join(wbDir, 'no-such-wind-band.json');
  const missingWbRun = runCli(['check', '--rig', bare.out, '--parts', bare.parts, '--out', join(wbDir, 'out-missing'), '--wind-band', missingWbPath]);
  const unknownSlotPath = writeSpec('unknown-slot', { ...baseSpec, pairs: ['face:no_such_slot'] });
  const unknownSlotRun = runCli(['check', '--rig', bare.out, '--parts', bare.parts, '--out', join(wbDir, 'out-unknown-slot'), '--wind-band', unknownSlotPath]);
  const unbandedPath = writeSpec('unbanded', { ...baseSpec, pairs: ['face:skirt'] });
  const unbandedOut = join(wbDir, 'out-unbanded');
  const unbandedRun = runCli(['check', '--rig', bare.out, '--parts', bare.parts, '--out', unbandedOut, '--wind-band', unbandedPath]);
  const npWbOut = join(wbDir, 'out-nophysics');
  const npWbRun = runCli(['check', '--rig', nophysics.out, '--parts', nophysics.parts, '--out', npWbOut, '--wind-band', specPath]);
  const zeroWindRigDoc: Record<string, unknown> = {
    ...rigDoc,
    constraints: ((rigDoc.constraints as Array<Record<string, unknown>> | undefined) ?? []).map((c) => (c.type === 'physics' ? { ...c, wind: 0 } : c)),
  };
  let zeroWindDetail = '';
  try {
    resolveWindBand(readWindBand(specPath), {
      rig: zeroWindRigDoc,
      rigPath: join(bare.out, 'rig.json'),
      motion: motionDoc,
      motionPath: join(bare.out, 'motion.json'),
    });
  } catch (err) {
    zeroWindDetail = err instanceof PartsError ? err.problems.map((q) => `${q.code}:${q.detail}`).join(' | ') : String(err);
  }
  const buildWbOut = join(wbDir, 'build-bad-wb');
  const badSpecFile = writeSpec('bad-for-build', { ...baseSpec, spec: 'rig-parts-wind-band/2' });
  const buildWbRun = runCli([
    'build',
    '--config',
    join(root, 'bare.json'),
    '--source',
    join(root, 'none.png'),
    '--full',
    join(root, 'none'),
    '--out',
    buildWbOut,
    '--wind-band',
    badSpecFile,
  ]);
  say(
    'WB04_EVERY_MALFORMED_OR_UNAPPLICABLE_WIND_BAND_IS_REFUSED_AS_CHECK_WIND_BAND_WITH_NOTHING_WRITTEN',
    badReaderOk &&
      missingWbRun.status === 1 &&
      missingWbRun.out.includes(`FAIL  ${WIND_BAND_RULE}:`) &&
      !existsSync(join(wbDir, 'out-missing')) &&
      unknownSlotRun.status === 1 &&
      unknownSlotRun.out.includes(`FAIL  ${WIND_BAND_RULE}:`) &&
      unknownSlotRun.out.includes('names slot "no_such_slot"') &&
      !existsSync(join(wbDir, 'out-unknown-slot')) &&
      unbandedRun.status === 1 &&
      unbandedRun.out.includes(`FAIL  ${WIND_BAND_RULE}:`) &&
      unbandedRun.out.includes('rigc read no seam band on any frame of idle') &&
      !existsSync(unbandedOut) &&
      npWbRun.status === 1 &&
      npWbRun.out.includes(`FAIL  ${WIND_BAND_RULE}:`) &&
      npWbRun.out.includes('declares no physics constraint') &&
      !existsSync(npWbOut) &&
      zeroWindDetail.startsWith(`${WIND_BAND_RULE}:`) &&
      zeroWindDetail.includes('answers wind (every constraint has wind 0)') &&
      buildWbRun.status === 1 &&
      buildWbRun.out.includes(`[assemble]   FAIL  ${WIND_BAND_RULE}:`) &&
      !existsSync(join(buildWbOut, 'parts.json')),
    `badReaderOk=${badReaderOk}; missing=${missingWbRun.status}; unknownSlot=${unknownSlotRun.status}; unbanded=${unbandedRun.status} (outExists=${existsSync(unbandedOut)}); nophysics=${npWbRun.status}; zeroWind=${zeroWindDetail.slice(0, 80)}; build=${buildWbRun.status}`,
    'issue #590 ruling 2: every field of rig-parts-wind-band/1 is required with no fallback to SEAM_OVER_MOTION, and malformed specs, >64 steps, unknown slots, unbanded pairs, and rigs without wind-answering physics constraints refuse as CHECK_WIND_BAND with --out absent',
  );

  // WB05: check without --wind-band is byte-identical to check with --wind-band minus WIND_BAND, and guide resolves both names.
  // Issue #1378: the model file carries image paths relative to the check's output folder, so build is set aside while both reports' build.model_sha256 are held to their model files.
  const bareText = existsSync(join(bare.checkOut, 'check.json')) ? readFileSync(join(bare.checkOut, 'check.json'), 'utf8') : null;
  const bareJson = bareText === null ? null : (JSON.parse(bareText) as Record<string, unknown>);
  const strippedBareText = (() => {
    if (bareJson === null) return null;
    const copy = { ...bareJson };
    delete copy.build;
    return `${JSON.stringify(copy, null, 1)}\n`;
  })();
  const strippedGoodText = (() => {
    if (goodJson === null) return null;
    const copy = { ...goodJson };
    delete copy[WIND_BAND_LINE];
    delete copy.build;
    return `${JSON.stringify(copy, null, 1)}\n`;
  })();
  const wbBuildMatches =
    checkBuildMatchesModel(join(bare.checkOut, 'check.json'), join(bare.checkOut, 'build', 'skeleton.model.json')) &&
    checkBuildMatchesModel(join(checkOut, 'check.json'), join(checkOut, 'build', 'skeleton.model.json'));
  const guideRuleRun = runCli(['guide', WIND_BAND_RULE]);
  const guideLineRun = runCli(['guide', WIND_BAND_LINE]);
  say(
    'WB05_CHECK_WITHOUT_WIND_BAND_IS_BYTE_IDENTICAL_AND_GUIDE_RESOLVES_THE_NEW_NAMES',
    bareText !== null &&
      bareJson !== null &&
      !(WIND_BAND_LINE in bareJson) &&
      !(bare.check?.out ?? '').includes(`${WIND_BAND_LINE}:`) &&
      strippedGoodText === strippedBareText &&
      wbBuildMatches &&
      guideRuleRun.status === 0 &&
      guideRuleRun.out.includes(WIND_BAND_RULE) &&
      guideLineRun.status === 0 &&
      guideLineRun.out.includes(WIND_BAND_LINE),
    `bare has WIND_BAND=${bareJson !== null && WIND_BAND_LINE in bareJson}; strippedGood===bare=${strippedGoodText === strippedBareText}; buildMatch=${wbBuildMatches}; guide ${WIND_BAND_RULE}=${guideRuleRun.status}, guide ${WIND_BAND_LINE}=${guideLineRun.status}`,
    'issue #590: check without --wind-band writes no WIND_BAND key or console line and is byte-for-byte identical to the --wind-band check.json minus WIND_BAND; rig-parts guide resolves both CHECK_WIND_BAND and WIND_BAND',
  );
}

/** The status word and the figures `check` printed for one bar, `<BAR>: PASS — …`, cut to `n` characters. */
function barLine(out: string, bar: string, n = 160): string {
  const l = out.split('\n').find((x) => x.trim().startsWith(`${bar}:`));
  return l === undefined ? `${bar}: absent` : l.trim().slice(0, n);
}

/**
 * Issue #501: CLOTH_SETTLES, every physics chain read by its tip on the idle as `check` renders it — a warning, never
 * a bar. CS01 the reading by hand (a point that moves then stops, a speed at the floor, the chains of a small tree);
 * CS02 the cloth fixture as drafted, whose idle keys no bone above the skirt, warns on the skirt with the times the
 * definition gives off check's own geometry, and check still passes with exit 0; CS03 the same fixture with a hip
 * turn in the idle keeps every chain alive (the positive control); CS04 the mutants: the reading's lines removed
 * print nothing, which CS02's predicate refuses, and the floor at 0 never settles; CS05 the fixture with its physics
 * constraints left out is a SKIP by name with no key in check.json.
 */
function runClothSettlesCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // CS01 — by hand. A point at x 0, 1, 2, 3, 3, 3 at t 0 .. 2.5 every 0.5 s: speeds 2, 2, 2, 0, 0 rig px/s, so it
  // settles at the frame at t 1.5. A point at 0, F, 2F (F the floor) at t 0, 1, 2 moves at exactly the floor and never
  // settles (under is strict; 2F - F is F exactly).
  const world = (x: number): BoneWorld => ({ a: 1, b: 0, c: 0, d: 1, worldX: x, worldY: 0 });
  const steps: BoneTrack = { bone: 'p', setup: world(0), frames: [0, 1, 2, 3, 3, 3].map(world), times: [0, 0.5, 1, 1.5, 2, 2.5] };
  const atFloor: BoneTrack = { bone: 'p', setup: world(0), frames: [0, CLOTH_SETTLE_FLOOR, 2 * CLOTH_SETTLE_FLOOR].map(world), times: [0, 1, 2] };
  const one = { tip: 'p', root: 'p', links: 1, length: 0 };
  const stops = clothRow(one, steps);
  const ends = clothRow({ ...one, length: 10 }, steps);
  const never = clothRow(one, atFloor);
  const tree = {
    bones: [
      { name: 'root' },
      { name: 'hip', parent: 'root' },
      { name: 'a0', parent: 'hip', length: 10 },
      { name: 'a1', parent: 'a0', length: 10 },
      { name: 'b0', parent: 'a1', length: 5 },
      { name: 'b1', parent: 'a1', length: 6 },
      { name: 'c', parent: 'hip' },
      { name: 'd', parent: 'c' },
    ],
  };
  const held = ['a0', 'a1', 'b0', 'b1', 'b1', 'd'].map((bone, i) => ({ name: `k${i}`, bone, in: 'rig.json' as const }));
  const chains = clothChains(tree, held);
  say(
    'CS01_A_TIP_SETTLES_AT_THE_FIRST_FRAME_FROM_WHICH_IT_STAYS_UNDER_THE_FLOOR_AND_A_CHAIN_IS_A_PHYSICS_LEAF_AND_THE_RUN_ABOVE_IT',
    stops.settles_at === 1.5 &&
      stops.point === 'origin' &&
      stops.max_rig_px_per_s === 2 &&
      stops.min_rig_px_per_s === 0 &&
      ends.settles_at === 1.5 &&
      ends.point === 'end' &&
      never.settles_at === null &&
      JSON.stringify(chains) === JSON.stringify([
        { tip: 'b0', root: 'a0', links: 3, length: 5 },
        { tip: 'b1', root: 'a0', links: 3, length: 6 },
        { tip: 'd', root: 'd', links: 1, length: 0 },
      ]) &&
      clothLine([stops, never], 2, 6, 2.5).status === 'WARN' &&
      clothLine([never], 2, 6, 2.5).status === 'CLEAR' &&
      clothLine([], 2, 6, 2.5, 'why').status === 'SKIP',
    `moves then stops: settles_at ${String(stops.settles_at)} (${stops.point}), speeds ${stops.max_rig_px_per_s}..${stops.min_rig_px_per_s}; its end at length 10: ${String(ends.settles_at)} (${ends.point}); one step at the floor ${CLOTH_SETTLE_FLOOR}: ${String(never.settles_at)}; chains ${JSON.stringify(chains)}`,
    'issue #501: the definition, every figure by hand — speeds are distance over time between frames, a chain settles at the first frame from which every speed to the last is under the floor (strictly), a leaf is a physics bone with no physics bone under it, and its root is the top of the run of physics bones above it (c carries none, so d is a chain of one); a translate leaf of no length is tracked at its origin',
  );

  const root = temp('cloth-settles');
  try {
    const bare = clothBuild(root, 'bare');
    const motion = bare.config.motion as { duration: number; tracks: unknown[] };
    const hipped = clothBuild(root, 'hipped', (cs) => cs, { motion: { ...motion, tracks: [...motion.tracks, { bone: 'hip', prop: 'rotate', amp: 0.2, period: motion.duration, phase: 0 }] } });
    const lines = (out: string): string[] => out.split('\n').map((l) => l.replace(/^\[check\] /, '').trim());
    const clothOf = (checkOut: string): ClothLine | null => (readJsonFile(join(checkOut, 'check.json'))?.[CLOTH_LINE] as ClothLine | undefined) ?? null;
    const bareLine = clothOf(bare.checkOut);
    const hipLine = clothOf(hipped.checkOut);
    const bareOut = bare.check?.out ?? bare.rig.out;
    // The definition again, off check's own idle geometry and the built rig.json: each chain's leaf, its end, its speeds.
    const byHand = (line: ClothLine | null, checkOut: string, rigDir: string): string[] => {
      if (line === null) return ['no CLOTH_SETTLES in check.json'];
      const geo = readJsonFile(join(checkOut, 'idle_frames', 'idle', GEOMETRY_FILE)) as { frames: Array<{ time: number; bones: Array<{ name: string; a: number; c: number; worldX: number; worldY: number }> }> } | null;
      const rigBones = ((readJsonFile(join(rigDir, 'rig.json'))?.bones ?? []) as Array<{ name: string; length?: number }>);
      if (geo === null) return ['no idle geometry.json'];
      return line.rows.flatMap((row) => {
        const L = rigBones.find((b) => b.name === row.tip)?.length ?? 0;
        const p = geo.frames.map((f) => {
          const b = f.bones.find((x) => x.name === row.tip);
          return b === undefined ? [NaN, NaN] : [b.worldX + L * b.a, b.worldY + L * b.c];
        });
        let s = p.length - 1;
        while (s > 0 && Math.hypot(p[s][0] - p[s - 1][0], p[s][1] - p[s - 1][1]) / (geo.frames[s].time - geo.frames[s - 1].time) < CLOTH_SETTLE_FLOOR) s--;
        const want = s < p.length - 1 ? Math.round(geo.frames[s].time * 1000) / 1000 : null;
        return want === row.settles_at ? [] : [`${row.tip}: check ${String(row.settles_at)}, by hand ${String(want)}`];
      });
    };
    const bareMiss = byHand(bareLine, bare.checkOut, bare.out);
    const warnLines = lines(bareOut).filter((l) => l.startsWith('WARN chain '));
    const settled = bareLine?.rows.filter((r) => r.settles_at !== null) ?? [];
    const summaryLine = lines(bareOut).find((l) => l.startsWith('check: ')) ?? '';
    const sees = (out: string, line: ClothLine | null): boolean =>
      line !== null && line.status === 'WARN' && lines(out).some((l) => l.startsWith(`${CLOTH_LINE}: WARN — `) && l.includes(CLOTH_FLOOR_TEXT) && l.includes(CLOTH_LEVERS_TEXT)) && lines(out).filter((l) => l.startsWith('WARN chain ')).length === line.warnings;
    say(
      'CS02_A_SKIRT_NO_IDLE_KEY_DRIVES_SETTLES_AND_WARNS_WITH_ITS_CHAIN_SECONDS_AND_FLOOR_AND_CHECK_STILL_PASSES',
      bare.check !== null &&
        bare.check.status === 0 &&
        summaryLine.startsWith('check: PASS; ') &&
        summaryLine.endsWith(`; ${(bareLine?.warnings ?? -1) + (((readJsonFile(join(bare.checkOut, 'check.json'))?.[MOTION_SEAM_LINE] as MotionSeamLine | undefined)?.warnings) ?? 0)} warning(s) (${MOTION_SEAM_LINE in (readJsonFile(join(bare.checkOut, 'check.json')) ?? {}) ? `${MOTION_SEAM_LINE}, ` : ''}${CLOTH_LINE}, not a bar)`) &&
        readJsonFile(join(bare.checkOut, 'check.json'))?.PASS === true &&
        sees(bareOut, bareLine) &&
        settled.length > 0 &&
        settled.some((r) => r.tip.startsWith('skirt')) &&
        settled.every((r) => (r.settles_at as number) < (bareLine as ClothLine).duration) &&
        warnLines.every((l, i) => l === clothWarnText(settled[i], (bareLine as ClothLine).duration)) &&
        bareMiss.length === 0,
      `exit ${bare.check?.status ?? 'not run'}; ${summaryLine}; ${lines(bareOut).find((l) => l.startsWith(`${CLOTH_LINE}:`))?.slice(0, 170) ?? 'no line'}…; ${warnLines.slice(0, 3).join(' | ')}; by hand: ${bareMiss.length === 0 ? `every one of ${bareLine?.rows.length ?? 0} chain(s) the same` : bareMiss.slice(0, 3).join('; ')}`,
      "issue #501 bar 1 and 2, from the consumer's measurement: the drafted idle keys the breath and the head, never hip, so the skirt's trees move only by rigc's physics reset and come to rest inside the loop — every bar passes, and only this line says so. The times are the definition's, recomputed here from check's idle geometry.json; the exit status and check: PASS do not move, and the summary counts the warnings apart from the bars",
    );
    const hipMiss = byHand(hipLine, hipped.checkOut, hipped.out);
    say(
      'CS03_THE_SAME_SKIRT_UNDER_A_HIP_KEY_IN_THE_IDLE_STAYS_ALIVE_AND_THE_LINE_IS_CLEAR',
      hipped.check !== null &&
        hipped.check.status === 0 &&
        hipLine !== null &&
        hipLine.status === 'CLEAR' &&
        hipLine.warnings === 0 &&
        hipLine.rows.length === (bareLine?.rows.length ?? -1) &&
        hipLine.rows.every((r) => r.settles_at === null) &&
        !lines(hipped.check.out).some((l) => l.startsWith('WARN chain ')) &&
        hipMiss.length === 0,
      `exit ${hipped.check?.status ?? 'not run'}; ${hipLine === null ? 'no line' : `${hipLine.status}, ${hipLine.rows.length} chain(s), slowest tip ${Math.min(...hipLine.rows.map((r) => r.min_rig_px_per_s))} rig px/s`}; ${lines(hipped.check?.out ?? '').find((l) => l.startsWith('check: ')) ?? ''}`,
      "issue #501's positive control: a hip turn of 0.2 degrees over the idle's period drives every tree, so no tip stays under the floor to the idle's end and nothing warns — a tip may pass under it on a frame where the sine turns (measured here at 0.001088 rig px/s on one frame), which is why settling is read to the last frame and not off the slowest one; the turn is that small because the bars hold it — a hip translate of 2 px fails TIP_OVER_ROOT (the root carried as far as the hem) and a turn of 1 degree CHAIN_LAG (neck's 0.35 under hip's 1); on the public examples no hip turn at the idle's period passes every bar, which is why the drafted idle keeps no hip key (issue #502, CH20)",
    );
    const silent = bareLine === null ? [] : clothLines(bareLine, { silent: true });
    const noFloor = bareLine === null ? null : clothLine(bareLine.rows.map((r) => ({ ...r, settles_at: null })), bareLine.fps, bareLine.frames, bareLine.duration);
    const geo = readJsonFile(join(bare.checkOut, 'idle_frames', 'idle', GEOMETRY_FILE));
    const skirtTip = settled[0]?.tip ?? '';
    const zeroFloor = (() => {
      if (geo === null || skirtTip === '') return null;
      const set = readFrameSet(join(bare.checkOut, 'idle_frames', 'idle'));
      const track = readBoneTrack(set, skirtTip);
      const c = clothChains(readJsonFile(join(bare.out, 'rig.json')) ?? {}, withoutPhysics(readJsonFile(join(bare.out, 'rig.json')) ?? {}, readJsonFile(join(bare.out, 'motion.json')) ?? {})?.physics ?? []).find((x) => x.tip === skirtTip);
      return typeof track === 'string' || c === undefined ? null : clothRow(c, track, 0);
    })();
    say(
      'CS04_THE_READING_REMOVED_PRINTS_NOTHING_AND_A_FLOOR_OF_ZERO_NEVER_SETTLES',
      silent.length === 0 &&
        !sees(silent.join('\n'), bareLine) &&
        noFloor !== null &&
        noFloor.status === 'CLEAR' &&
        clothLines(noFloor).every((l) => !l.startsWith('WARN chain ')) &&
        zeroFloor !== null &&
        zeroFloor.settles_at === null &&
        settled[0]?.settles_at !== null,
      `the lines removed: ${silent.length} line(s), CS02's predicate ${sees(silent.join('\n'), bareLine) ? 'STILL SEES IT' : 'refuses it'}; no chain settling: ${noFloor?.status ?? 'none'}; "${skirtTip}" at floor 0: settles_at ${String(zeroFloor?.settles_at)} (at ${CLOTH_SETTLE_FLOOR}: ${String(settled[0]?.settles_at)})`,
      "issue #501 bar 1's mutant: a reading that prints nothing is what a dropped warning looks like, and CS02 must refuse it; and the floor is seen to move something — the same tip that settles under it never settles under 0",
    );
    const bare0 = clothBuild(root, 'nophysics', (cs) => cs.filter((c) => c.type !== 'physics'));
    const noPhysFig = readJsonFile(join(bare0.checkOut, 'check.json'));
    const skipLine = lines(bare0.check?.out ?? '').filter((l) => l.startsWith(`${CLOTH_LINE}:`));
    say(
      'CS05_WITH_NO_PHYSICS_CONSTRAINT_THE_LINE_IS_A_SKIP_NAMING_WHY_AND_CHECK_JSON_HAS_NO_KEY',
      bare0.check !== null &&
        noPhysFig !== null &&
        !(CLOTH_LINE in noPhysFig) &&
        skipLine.length === 1 &&
        skipLine[0] === `${CLOTH_LINE}: SKIP — the rig declares no physics constraint (rig.json's constraints, motion.json's physics), so there is no chain to read` &&
        !lines(bare0.check.out).some((l) => l.startsWith('check: ') && l.includes(CLOTH_LINE)),
      `exit ${bare0.check?.status ?? 'not run'}; check.json ${noPhysFig !== null && CLOTH_LINE in noPhysFig ? 'HAS' : 'has no'} ${CLOTH_LINE}; printed ${JSON.stringify(skipLine)}`,
      'issue #501: a rig with nothing to read is unmeasured, not clear — SKIP by name, never a pass, and the summary does not count it (this copy fails TIP_OVER_ROOT, the skirt left with nothing to move it, which is that bar\'s and not this line\'s)',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #364: the cloth recipe's trees, built and checked with their physics on. CK420 the fixture's build passes
 * every bar check measures (TEXTURE_STRETCH, TIP_OVER_ROOT, CHAIN_LAG, ANIMATIONS_DO_NOT_FOLD, the seam) and rigc's
 * own fold reading WITH the physics reads no fold at 12 fps; CK421 the flutter given the links' response stretches
 * the texture past the bar, which is why the draft gives it none; CK422 a swing whose setup rotation is not
 * subtracted turns every tree off its art at the setup pose, and the seam says so.
 */
function runClothCheckCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const root = temp('cloth-check');
  try {
    const good = clothBuild(root, 'good');
    const out = good.check?.out ?? good.rig.out;
    const folds = good.check === null ? null : spawnSync(suiteRigc(), ['render', '--candidate', join(good.checkOut, 'build'), '--folds', '--fps', '12', '--max', '360', '--out', join(root, 'folds')], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const foldLine = folds === null ? 'not run' : (`${folds.stdout}${folds.stderr}`.split('\n').find((l) => l.includes('folds.json')) ?? 'no folds line').trim();
    const physics = ((good.config.constraints as ConfigConstraint[]) ?? []).filter((c) => c.type === 'physics').length;
    say(
      'CK420_THE_CLOTH_TREES_BUILD_AND_CHECK_GREEN_AND_FOLD_NOWHERE_WITH_THEIR_PHYSICS_ON',
      good.rig.status === 0 &&
        good.check !== null &&
        good.check.status === 0 &&
        out.includes('check: PASS') &&
        ['TEXTURE_STRETCH', 'TIP_OVER_ROOT', 'CHAIN_LAG', 'ANIMATIONS_DO_NOT_FOLD'].every((b) => barLine(out, b).includes(': PASS')) &&
        folds !== null && folds.status === 0 && foldLine.includes('(0 of 3 mesh(es) fold)'),
      `rig exit ${good.rig.status}, check exit ${good.check?.status ?? 'not run'}; ${['TEXTURE_STRETCH', 'TIP_OVER_ROOT', 'CHAIN_LAG', 'ANIMATIONS_DO_NOT_FOLD'].map((b) => barLine(out, b, 150)).join(' | ')}; rigc render --folds at 12 fps on check's build with its ${physics} physics constraint(s): ${foldLine.replace(/->.*/, '')}`,
      'issue #364: physics must run fold-free. ANIMATIONS_DO_NOT_FOLD leaves physics out (issue #320), so the build with physics is read by rigc directly beside it; TEXTURE_STRETCH and TIP_OVER_ROOT read the idle frames as rendered, physics on',
    );

    // The flutter at mix 0.5, once as drafted (no response) and once given its link's own wind and gravity.
    const mixed = (withResponse: boolean) => (cs: ConfigConstraint[]): ConfigConstraint[] =>
      cs.map((c) => {
        if (!c.name.endsWith('_translate')) return c;
        const rot = cs.find((r) => r.name === `${String(c.bone)}_physics`);
        return { ...c, x: 0.5, y: 0.5, ...(withResponse && rot !== undefined ? { wind: rot.wind, gravity: rot.gravity } : {}) };
      });
    const split = clothBuild(root, 'split', mixed(false));
    const flutter = clothBuild(root, 'flutter', mixed(true));
    const sOut = split.check?.out ?? split.rig.out;
    const fOut = flutter.check?.out ?? flutter.rig.out;
    say(
      'CK421_A_FLUTTER_GIVEN_THE_LINKS_RESPONSE_STRETCHES_THE_TEXTURE_PAST_THE_BAR',
      split.check !== null && barLine(sOut, 'TEXTURE_STRETCH').includes(': PASS') && flutter.rig.status === 0 && flutter.check !== null && barLine(fOut, 'TEXTURE_STRETCH').includes(': FAIL') && fOut.includes('FAIL  CHECK_TEXTURE_STRETCH'),
      `translate mix 0.5 as drafted, no response: ${barLine(sOut, 'TEXTURE_STRETCH', 110)}; the same with each link's wind and gravity on its translate: ${barLine(fOut, 'TEXTURE_STRETCH', 200)}`,
      'the planted negative for the draft\'s split: spine-core scales a translate spring\'s response by the reference scale (100) and a rotation\'s by length/100, so the same response on the translate throws the ends far further than it turns them; the bar has to be seen to catch it',
    );

    const unrested = clothBuild(root, 'unrested', (cs) => cs.map((c) => (c.type === 'transform' ? { ...c, properties: { rotate: { offset: 0, to: { rotate: { scale: 1 } } } } } : c)));
    const uOut = unrested.check?.out ?? unrested.rig.out;
    const seamGood = (good.check?.out ?? '').split('\n').find((l) => l.trim().startsWith('seam:'))?.trim().slice(0, 140) ?? 'no seam line';
    say(
      'CK422_A_SWING_WHOSE_SETUP_ROTATION_IS_NOT_SUBTRACTED_TURNS_THE_TREES_OFF_THEIR_ART_AND_THE_SEAM_SAYS_SO',
      unrested.rig.status === 0 && unrested.check !== null && uOut.includes('FAIL  CHECK_SEAM_WITHIN_BAR') && !(good.check?.out ?? '').includes('CHECK_SEAM_WITHIN_BAR'),
      `the swing transforms with offset 0: ${(uOut.split('\n').find((l) => l.includes('FAIL  CHECK_SEAM_WITHIN_BAR')) ?? 'no seam FAIL').trim().slice(0, 220)}; the drafted -90: ${seamGood}`,
      'the transform adds the swing\'s local rotation, which at rest is its own direction (-90 under an unturned hip); unsubtracted, each first link turns by it times its scale before any physics, and the setup render leaves the art',
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #411: BREATH_VISIBLE reads the breath alone. CK500 the instrument by hand; CK501 which idle tracks are the
 * breath; CK502 the robe-chained dress, which the whole idle passes, is refused for its breath, naming both figures;
 * CK503 the declared dress is refused for its breath, not its skirt; CK504 an idle with no breath track fails by
 * name and renders nothing.
 */
function runBreathAloneCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // CK500 — three pixels, two frames, every value by hand. Pixel 0: the breath adds 10 over motion of 10 the other
  // tracks make (with 10 -> 30, without 10 -> 20): |20 - 10| = 10. Pixel 1: the breath holds a constant 40 from frame 0
  // on (with 50 -> 50, without 10 -> 10): 0. Pixel 2: motion that is not the breath's (10 -> 40 in both): 0, where the
  // whole idle's heat reads 30.
  const ras = (vals: number[]): Raster => {
    const r = newRaster(vals.length, 1);
    vals.forEach((v, i) => r.data.set([v, v, v, 255], i * 4));
    return r;
  };
  const withB = [ras([10, 50, 10]), ras([30, 50, 40])];
  const withoutB = [ras([10, 10, 10]), ras([20, 10, 40])];
  const alone = [...breathHeat(withB, withoutB)];
  const whole = [...heatField(withB)];
  const none = [...breathHeat(withB, withB)];
  const vp = { x: 0, y: 0, width: 3, height: 1, scale: 1, pixelWidth: 3, pixelHeight: 1 };
  const set = (frames: Raster[], v: typeof vp = vp): FrameSet => ({ dir: 'x', animation: 'idle', fps: 12, sampled: frames.length, written: frames.length, stride: 1, duration: 1, background: [0, 0, 0, 0], viewport: v, frames: frames.map((image, index) => ({ name: `f${index}.png`, index, image })) });
  const pairOf = (a: FrameSet, b: FrameSet): BreathPair => ({ with: a, without: b, tracks: ['chest_ctl translatey'] });
  const sameGrid = breathPairProblem(pairOf(set(withB), set(withoutB)));
  const offGrid = breathPairProblem(pairOf(set(withB), set(withoutB, { ...vp, scale: 2 })));
  const shortSet = breathPairProblem(pairOf(set(withB), set(withoutB.slice(0, 1))));
  say(
    'CK500_THE_BREATH_IS_READ_AS_THE_CHANGE_WITH_IT_LESS_THE_CHANGE_WITHOUT_IT_ON_ONE_GRID',
    JSON.stringify(alone) === '[10,0,0]' && JSON.stringify(whole) === '[20,0,30]' && JSON.stringify(none) === '[0,0,0]' && sameGrid === null && offGrid !== null && offGrid.code === 'CHECK_BREATH_VISIBLE' && offGrid.detail.includes('one grid') && shortSet !== null && shortSet.detail.startsWith('are 2 frame(s)'),
    `breath alone [${alone.join(', ')}], the whole idle [${whole.join(', ')}], the same idle twice [${none.join(', ')}]; one grid: ${sameGrid === null ? 'compared' : 'REFUSED'}; another scale: ${offGrid?.code ?? 'NOT refused'}; one frame against two: ${shortSet === null ? 'NOT refused' : shortSet.detail.slice(0, 40)}`,
    'issue #411: the breath\'s change is what the idle changes with its breath tracks less what it changes without them, frame by frame from each one\'s frame 0 — so motion in both cancels, a constant offset cancels, and two renders off one grid are refused rather than subtracted',
  );

  // CK501 — the breath bones are every bone an idle track translates; the breath tracks those bones' translate and
  // scale tracks, in the idle's order. A turn of a breath bone, a group's track and a turn elsewhere are not.
  const motionOf = (tracks: Array<Record<string, unknown>>): Record<string, unknown> => ({ animations: { idle: { tracks }, wave: { tracks: [{ bone: 'arm', property: 'translatex' }] } } });
  const drafted = breathTracks(motionOf([
    { bone: 'chest_ctl', property: 'translatey' },
    { bone: 'chest_ctl', property: 'scalex' },
    { bone: 'chest_ctl', property: 'rotate' },
    { bone: 'head_ctl', property: 'rotate' },
    { group: 'brows', property: 'translatey' },
    { bone: 'hem_ctl', property: 'translatex' },
    { bone: 'head_ctl', property: 'scaley' },
  ])).map((t) => `${t.bone} ${t.property}`);
  const turnsOnly = breathTracks(motionOf([{ bone: 'robe0_ctl', property: 'rotate' }, { bone: 'chest_ctl', property: 'scalex' }]));
  say(
    'CK501_THE_BREATH_TRACKS_ARE_THE_TRANSLATE_AND_SCALE_TRACKS_OF_EVERY_BONE_AN_IDLE_TRACK_TRANSLATES',
    JSON.stringify(drafted) === JSON.stringify(['chest_ctl translatey', 'chest_ctl scalex', 'hem_ctl translatex']) && turnsOnly.length === 0,
    `drafted idle: [${drafted.join(', ')}]; an idle that turns a chain and scales the chest but translates nothing: ${turnsOnly.length} track(s)`,
    "issue #262's breath bone (every bone an idle track translates) with the drafted breath's two tracks (translatey and scalex on chest); another animation's tracks are not the idle's, and a scale with no translate beside it on its bone is no breath bone",
  );

  // CK502, CK503 — the dress fixture (fixtures/cloth.ts) proposed without the field (robe chains, keyed rotate swing)
  // and with cloth.bottomwear.part: "dress" (the skirt's trees), each built by rig and read by check.
  const root = temp('breath-alone');
  try {
    const parts = join(root, 'parts');
    const fixture = dressParts(DRESS);
    writeProposeFixture(parts, fixture, DRESS_RIG);
    const P = readPartSet(parts);
    const hair: ClothRecipes = { 'back hair': clothRecipe()['back hair'], 'front hair': clothRecipe()['front hair'] };
    const checked = (label: string, cloth: ClothRecipes): { rig: number; status: number; out: string; fig: Record<string, unknown> | null } => {
      const prop = propose(P, undefined, null, DEFAULT_GRID_RULE, cloth, true, { noBust: 'historical fixture: no bust landmarks recorded' });
      const cfg = join(root, `${label}.json`);
      writeFileSync(cfg, JSON.stringify({ ...proposalConfig(fixture, prop), constraints: prop.constraints ?? [] }));
      const dir = join(root, `rig-${label}`);
      const r = runCli(['rig', '--config', cfg, '--parts', parts, '--out', dir]);
      if (r.status !== 0) return { rig: r.status, status: -1, out: r.out, fig: null };
      const c = runCli(['check', '--rig', dir, '--parts', parts, '--out', join(root, `check-${label}`)]);
      return { rig: 0, ...c, fig: readJsonFile(join(root, `check-${label}`, 'check.json')) };
    };
    const figures = (out: string): { breath: number; whole: number; tracks: string } | null => {
      const m = /breath heat mean ([0-9.]+)\/255 over the idle — the idle with and without its breath tracks \(([^)]*)\), on one grid; the whole idle reads ([0-9.]+) over the box/.exec(failLine(out, 'CHECK_BREATH_VISIBLE') ?? '');
      return m === null ? null : { breath: Number(m[1]), whole: Number(m[3]), tracks: m[2] };
    };
    const breathOf = (fig: Record<string, unknown> | null): Record<string, unknown> => (fig?.BREATH_VISIBLE ?? {}) as Record<string, unknown>;
    const robe = checked('robe', hair);
    const rf = figures(robe.out);
    const rb = breathOf(robe.fig);
    say(
      'CK502_A_TORSO_THE_WHOLE_IDLE_PASSES_ON_ITS_KEYED_ROBE_SWING_IS_REFUSED_FOR_ITS_BREATH_NAMING_BOTH_FIGURES',
      robe.rig === 0 && robe.status === 1 && rf !== null && rf.whole >= BREATH_TORSO_MEAN_FLOOR && rf.breath < BREATH_TORSO_MEAN_FLOOR && rf.tracks === 'chest_ctl translatey, chest_ctl scalex' && rb.torso_status === 'FAIL' && rb.torso_heat_mean === rf.breath,
      `rig exit ${robe.rig}, check exit ${robe.status}; ${rf === null ? `no breath figures in "${(failLine(robe.out, 'CHECK_BREATH_VISIBLE') ?? 'no CHECK_BREATH_VISIBLE line').trim().slice(0, 160)}"` : `the breath alone ${rf.breath}, the whole idle ${rf.whole}, against the floor ${BREATH_TORSO_MEAN_FLOOR}; tracks ${rf.tracks}`}; check.json torso_heat_mean ${String(rb.torso_heat_mean)}, torso_status ${String(rb.torso_status)}`,
      "issue #411: the robe's chains are keyed rotate tracks, the swing below the hip; the whole idle's heat over the box cleared the floor on them while the bodice above the hip barely moved, so the bar counted keyed cloth motion as breath. Read alone, the breath is under the floor and the refusal says what the whole idle read, so the author sees why it changed",
    );
    const named = checked('dress', { ...hair, bottomwear: { chains: 2, links: 2, wind: [1, 4], gravity: [2, 8], part: 'dress' } });
    const nf = figures(named.out);
    const nb = breathOf(named.fig);
    say(
      'CK503_THE_DECLARED_DRESS_IS_REFUSED_FOR_ITS_BREATH_NOT_FOR_ITS_SKIRT',
      named.rig === 0 && named.status === 1 && nf !== null && rf !== null && nf.breath < BREATH_TORSO_MEAN_FLOOR && nf.breath < nf.whole && nb.torso_heat_mean === nf.breath && nb.torso_status === 'FAIL' && nf.breath < rf.breath,
      `rig exit ${named.rig}, check exit ${named.status}; ${nf === null ? `no breath figures in "${(failLine(named.out, 'CHECK_BREATH_VISIBLE') ?? 'no CHECK_BREATH_VISIBLE line').trim().slice(0, 160)}"` : `the breath alone ${nf.breath}, the whole idle ${nf.whole} (the skirt's trees answering the world, in both renders); the robe-chained dress's breath ${rf?.breath ?? 'not read'}`}; check.json torso_heat_mean ${String(nb.torso_heat_mean)}`,
      "issue #411: the declared dress's whole-idle figure was mostly its skirt's physics, which moves with the breath and without it alike; the figure that fails it is the breath's own, under the robe dress's, because its bodice hangs part of its weight on the trees and the hip",
    );

    // CK504 — the check fixture's idle with its one translate track (root translatex) turned into a rotate: no breath
    // track. The bar fails naming why with figure 0, nothing is rendered for it; the untouched fixture reads its slide.
    const bare = join(root, 'no-breath');
    writeCheckRig(bare, { from: ['full:topwear', 'full:topwear'] });
    const m = JSON.parse(readFileSync(join(bare, 'motion.json'), 'utf8')) as { animations: { idle: { tracks: Array<Record<string, unknown>> } } };
    m.animations.idle.tracks = m.animations.idle.tracks.map((t) => (t.property === 'translatex' ? { ...t, property: 'rotate' } : t));
    writeFileSync(join(bare, 'motion.json'), JSON.stringify(m));
    const nb2 = runCli(['check', '--rig', bare, '--out', join(root, 'no-breath-out')]);
    const nfig = breathOf(readJsonFile(join(root, 'no-breath-out', 'check.json')));
    const nline = failLine(nb2.out, 'CHECK_BREATH_VISIBLE') ?? '';
    const slid = join(root, 'slide');
    writeCheckRig(slid, { from: ['full:topwear', 'full:topwear'] });
    const sl = runCli(['check', '--rig', slid, '--out', join(root, 'slide-out')]);
    const sfig = breathOf(readJsonFile(join(root, 'slide-out', 'check.json')));
    say(
      'CK504_AN_IDLE_WITH_NO_BREATH_TRACK_FAILS_BREATH_VISIBLE_BY_NAME_AND_RENDERS_NOTHING_FOR_IT',
      nb2.status === 1 && nfig.torso_status === 'FAIL' && nfig.torso_heat_mean === 0 && nline.includes('no idle track translates a bone') && !existsSync(join(root, 'no-breath-out', '_isolated')) && sl.status === 0 && sfig.torso_status === 'PASS' && typeof sfig.torso_heat_mean === 'number' && sfig.torso_heat_mean >= BREATH_TORSO_MEAN_FLOOR && !existsSync(join(root, 'slide-out', '_isolated')),
      `no breath track: exit ${nb2.status}, torso ${String(nfig.torso_status)} ${String(nfig.torso_heat_mean)}; "${nline.trim().slice(0, 150)}"; the fixture as written (root translatex, the breath bone): exit ${sl.status}, torso ${String(sfig.torso_status)} ${String(sfig.torso_heat_mean)}; scratch left: ${existsSync(join(root, 'no-breath-out', '_isolated')) || existsSync(join(root, 'slide-out', '_isolated'))}`,
      `issue #411: with no idle track that translates a bone there is no breath, and a torso that does not breathe is what the bar finds — a FAIL naming why, at 0 by the definition (the idle with and without its breath is one idle), never a SKIP that would let it through; the throwaway animation (${BREATH_ANIMATION}) and its build are made only when there is a breath, and removed with the stage's scratch`,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Issue #337: which rigc ran. Six face-axis controls once failed on `"invariants" has a key this compiler does not
 * read: "axes"`, the refusal a rigc older than rig-c 2.40.0 (A51) gives, and no line said which rigc had run. A fake
 * rigc — a shell script in this case's own temp directory that says it is 2.33.0 and refuses every build with that
 * line — is put where {@link findRigc} reaches it from a tree with no install of its own beneath it, and every
 * refusal it causes is held to naming its path and version; the suites' own rigc is held to this package's.
 */
function runRigcIdentityCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('rigc-identity');
  try {
    const AXES = 'rigc compile error: "invariants" has a key this compiler does not read: "axes"';
    const fake = (at: string, version: string): string => {
      mkdirSync(dirname(at), { recursive: true });
      writeFileSync(
        at,
        `#!/bin/sh\nif [ "$1" = "--version" ]; then echo ${version}; echo "entry: cli.ts — @esotericsoftware/spine-core 4.3.13 present" >&2; exit 0; fi\necho '${AXES}' >&2\nexit 1\n`,
        { mode: 0o755 },
      );
      return at;
    };
    // The old rigc sits in <dir>/node_modules/.bin, above <dir>/nested, which has no install of its own: the shape of a
    // harness worktree under the main checkout's .claude/worktrees/ whose own `bun install` is missing or unfinished.
    const old = fake(join(dir, 'node_modules', '.bin', 'rigc'), '2.33.0');
    const older = fake(join(dir, 'older', 'rigc'), '1.3.0');
    const nested = join(dir, 'nested');
    const rig = join(nested, 'rig');
    writeCheckRig(rig);
    const walked = findRigc(nested, '');
    const pinned = refusals(() => packageRigc(nested));
    const oldCheck = refusals(() => runCheck(rig, join(dir, 'out-old'), rigcRunnerAt(old, spawnRigc), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true));
    const olderCheck = refusals(() => runCheck(rig, join(dir, 'out-older'), rigcRunnerAt(older, spawnRigc), undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, true));
    const own = packageRigc(ROOT);
    // TY10 holds this actual CLI version to the installed manifest; check reads generated data only.
    const ownVersionCall = spawnRigc(own, ['--version']);
    const ownVersion = ownVersionCall.out.trim().split('\n')[0];
    const live = rigcRunnerAt(suiteRigc(), spawnRigc);
    const liveVersion = live(['--version']);
    const liveFailed = live(['build', '--rig', join(dir, 'missing', 'rig.json'), '--motion', join(dir, 'missing', 'motion.json'), '--out', join(dir, 'missing', 'build')]);
    const liveHelp = live(['--help']);
    const oldClause = `; rigc 2.33.0 at ${old} ran it`;
    const ownAt = `rigc ${ownVersion} at ${own}`;
    say(
      'CK307_A_REFUSAL_FROM_AN_OLD_RIGC_NAMES_ITS_PATH_AND_VERSION_AND_THE_SUITES_RUN_THE_PACKAGES_OWN',
      walked === old &&
        pinned?.problems.length === 1 &&
        pinned.problems[0].code === 'CHECK_RIGC_PACKAGE' &&
        pinned.problems[0].object === join(nested, 'node_modules', '.bin', 'rigc') &&
        (oldCheck?.problems.length ?? 0) > 0 &&
        (oldCheck?.problems ?? []).every((q) => q.code === 'CHECK_RIGC_GREEN' && q.detail.endsWith(oldClause)) &&
        (oldCheck?.problems.some((q) => q.detail.includes(AXES)) ?? false) &&
        olderCheck?.problems.length === 1 &&
        olderCheck.problems[0].code === 'CHECK_RIGC_VERSION' &&
        olderCheck.problems[0].detail.startsWith(`is 1.3.0; rigc 1.3.0 at ${older} ran it; rig-c ${RIGC_GEOMETRY_VERSION} or later is required`) &&
        ownVersionCall.status === 0 && ownVersion.length > 0 &&
        suiteRigc() === own &&
        packageRigc(ROOT) === own &&
        liveVersion.ran === ownAt &&
        liveFailed.status !== 0 &&
        liveFailed.ran === ownAt &&
        liveHelp.status === 0 &&
        liveHelp.ran === undefined &&
        failText('X', 'd', ownAt) === `  FAIL  X: d [this suite ran ${ownAt}]` &&
        failText('X', 'd', null) === '  FAIL  X: d',
      `planted, a rigc in a directory above a tree with no install: findRigc from the tree finds ${relative(dir, walked)}, packageRigc refuses ${codes(pinned)}; check through the 2.33.0 fake: ${(oldCheck?.problems ?? []).map((q) => `${q.code}: ${q.object} — ${q.detail}`).join(' | ') || 'accepted'}; through a 1.3.0 fake: ${(olderCheck?.problems ?? []).map((q) => `${q.code}: ${q.detail.slice(0, 120)}`).join(' | ') || 'accepted'} | the positive: the suites' rigc ${relative(ROOT, suiteRigc())}; --version ran "${liveVersion.ran ?? 'unsaid'}"; a build of a missing rig, exit ${liveFailed.status}, ran "${liveFailed.ran ?? 'unsaid'}"; a green --help, exit ${liveHelp.status}, carries ${liveHelp.ran === undefined ? 'no identity' : `"${liveHelp.ran}"`}`,
      "issue #337: the face-axis controls failed once on the refusal a rigc older than rig-c 2.40.0 gives, and nothing said which rigc it was. Every refusal quoting a rigc call now ends with the rigc that ran it, path and version (the `rigc <version> at <path>` line check prints), read once per runner and only when a call fails; the suites run this package's own node_modules/.bin/rigc, resolved from the package root and nowhere above it, where findRigc — which a user's install needs — walks up to whatever sits above a tree that has none. The fake's refusal line is the issue's wording; no rig-c 2.33.0 output was captured",
    );

    const fx = writeRigFixture(join(dir, 'stage'), rigConfig());
    const stage = refusals(() => rigStage({ config: fx.config, parts: fx.parts, out: join(dir, 'stage', 'out') }, rigcRunnerAt(old, spawnRigc), join(dir, 'stage', 'scratch'), () => {}));
    say(
      'CK308_THE_RIG_STAGES_GATE_REFUSAL_FROM_AN_OLD_RIGC_NAMES_ITS_PATH_AND_VERSION',
      (stage?.problems.length ?? 0) > 0 &&
        (stage?.problems ?? []).every((q) => q.code === 'RIG_RIGC_GREEN' && q.detail.includes(AXES) && q.detail.includes(oldClause)) &&
        !existsSync(join(dir, 'stage', 'out', 'rig.json')),
      `rig stage through the 2.33.0 fake: ${(stage?.problems ?? []).map((q) => `${q.code}: ${q.object} — ${q.detail}`).join(' | ') || 'accepted'}; rig.json written: ${existsSync(join(dir, 'stage', 'out', 'rig.json'))}`,
      "issue #337: the rig stage's gate is rigc's build, and its refusal is where the face-axis rig's `axes` would be refused by an older rigc; it names that rigc beside rigc's own line, and nothing is written",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #348: FEET_STAY_LEVEL, through the CLI on the shoe-on-a-shin fixture (fixtures/rig.ts, every figure derived
 * there): `kick` turns `shin` and back over 1 s, so at 12 fps 13 frames are read, of which the 11 between t = 0 and
 * t = 1 have `shin` turned. Inheriting normally the shoe turns with the shin; with `inherit: "noRotationOrReflection"`
 * on `foot` it does not. The skeleton stores its numbers as float32, so a turn of 30 reads 30.000001 [observed]; the
 * controls hold the figure within 0.001 of the hand value for that reason alone.
 */
function runFeetLevelCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('feet-level');
  try {
    const checked = (label: string, inherit: string | undefined, degrees: number | null, edit: (c: Record<string, unknown>) => void = () => {}): { status: number; out: string; fig: Record<string, unknown> | null } => {
      const c = shoeConfig(inherit, degrees !== null);
      edit(c);
      const f = writeRigFixture(join(dir, label), c, shoeImages(), shoeParts());
      if (degrees !== null) {
        mkdirSync(join(dir, label, 'anims'), { recursive: true });
        writeFileSync(join(dir, label, 'anims', 'extra.json'), `${JSON.stringify(shoeKick(degrees), null, 2)}\n`);
      }
      const rr = runCli(['rig', '--config', f.config, '--parts', f.parts, '--out', join(dir, label, 'rig')]);
      if (rr.status !== 0) return { status: rr.status, out: rr.out, fig: null };
      const r = runCli(['check', '--rig', join(dir, label, 'rig'), '--parts', f.parts, '--out', join(dir, label, 'out')]);
      return { ...r, fig: readJsonFile(join(dir, label, 'out', 'check.json')) };
    };
    const lineOf = (fig: Record<string, unknown> | null): Record<string, unknown> | null => {
      const l = fig?.[LEVEL_LINE];
      return typeof l === 'object' && l !== null ? (l as Record<string, unknown>) : null;
    };
    const footOf = (fig: Record<string, unknown> | null): Record<string, unknown> => ((lineOf(fig)?.feet as Array<Record<string, unknown>> | undefined)?.[0] ?? {});
    const worstOf = (fig: Record<string, unknown> | null): Record<string, unknown> => (footOf(fig).worst as Record<string, unknown> | null) ?? {};
    const near = (v: unknown, want: number): boolean => typeof v === 'number' && Math.abs(v - want) < 0.001;
    const summary = (out: string): string => out.split('\n').find((l) => l.startsWith('check: ')) ?? 'no summary';
    const show = (r: { status: number; out: string; fig: Record<string, unknown> | null }): string =>
      `exit ${r.status}, ${String(lineOf(r.fig)?.status ?? 'absent')}, foot ${JSON.stringify(footOf(r.fig))}, "${summary(r.out)}"`;

    // CK405 — the planted tilt (the shoe rides the shin) and the positive (inherit declared).
    const tilted = checked('tilted', undefined, 30);
    const level = checked('level', 'noRotationOrReflection', 30);
    const tiltFail = failLine(tilted.out, `CHECK_${LEVEL_LINE}`);
    const keys = level.fig === null ? [] : Object.keys(level.fig);
    say(
      'CK405_A_SHOE_THAT_TURNS_WITH_ITS_SHIN_FAILS_NAMING_THE_BONE_AND_WITH_INHERIT_DECLARED_IT_PASSES',
      tilted.status === 1 &&
        onlyFailedCheckBar(tilted.fig, LEVEL_LINE) &&
        lineOf(tilted.fig)?.status === 'FAIL' &&
        footOf(tilted.fig).bone === 'foot' &&
        footOf(tilted.fig).hangs_from === 'shin' &&
        footOf(tilted.fig).frames_posed === 11 &&
        near(worstOf(tilted.fig).degrees, 30) &&
        worstOf(tilted.fig).frame === 6 &&
        worstOf(tilted.fig).turned === 'shin' &&
        tiltFail !== null &&
        tiltFail.includes('footwear part "shoe" on bone "foot" (hangs from "shin")') &&
        tiltFail.includes('"shin" is turned 30 degrees from its setup pose') &&
        tiltFail.includes(`within ±${LEVEL_BAR_DEGREES} degrees of level (its setup pose) is required`) &&
        tiltFail.includes("HQ's line (rig-c/parts#347 ruling 4)") &&
        tiltFail.includes('through "foot" (inherit normal)') &&
        tiltFail.endsWith(`(see rig-parts guide CHECK_${LEVEL_LINE})`) &&
        level.status === 0 &&
        lineOf(level.fig)?.status === 'PASS' &&
        footOf(level.fig).frames_posed === 11 &&
        near(worstOf(level.fig).degrees, 0) &&
        JSON.stringify(withoutCheckRows(worstOf(level.fig).through)) === '[{"bone":"foot","inherit":"noRotationOrReflection"}]' &&
        keys.indexOf(LEVEL_LINE) === keys.indexOf(FOLD_LINE) + 1 &&
        summary(level.out).startsWith('check: PASS; 7 of ') &&
        summaryMatchesBarOutcomes(summary(level.out), level.fig),
      `tilted: ${show(tilted)}; ${tiltFail?.trim().slice(0, 400) ?? 'no FAIL line'}… | level: ${show(level)}; key after ${keys[keys.indexOf(LEVEL_LINE) - 1] ?? 'nothing'}`,
      "issue #348: a foot bone inheriting its shin's rotation tilts the shoe exactly as far as the shin turns (#347's measurement), which no bar saw; read off rig-c's posed geometry, the planted 30-degree kick fails naming the part, the foot bone, the shin and the inherit the turn came through, and the same kick with the foot declared noRotationOrReflection holds the shoe at its setup angle. The bar is HQ's ±10 degrees and is printed as HQ's",
    );

    // CK406 — the bar reads the angle, not the declaration: an 8-degree kick inheriting normally passes.
    const small = checked('small', undefined, 8);
    say(
      'CK406_A_SHOE_THAT_TURNS_WITH_ITS_SHIN_BY_LESS_THAN_THE_BAR_PASSES_WITH_THE_TURN_WRITTEN',
      small.status === 0 && lineOf(small.fig)?.status === 'PASS' && near(worstOf(small.fig).degrees, 8) && worstOf(small.fig).turned === 'shin',
      `8-degree kick, inherit absent: ${show(small)}`,
      "issue #348: the check holds the drawing's angle, not a mode — a shoe that rides its shin by 8 degrees is within HQ's ±10, and the turn is written so the margin can be read",
    );

    // CK407 — no frame turns the shin (the idle alone): SKIP with the reason, not counted as measured.
    const still = checked('still', undefined, null);
    say(
      'CK407_WITH_NO_FRAME_TURNING_A_BONE_ABOVE_THE_FOOT_THE_LINE_SAYS_SKIP_AND_IS_NOT_COUNTED',
      still.status === 0 &&
        lineOf(still.fig)?.status === 'SKIP' &&
        String(lineOf(still.fig)?.reason).startsWith('no frame of "idle" turns a bone above "foot" (which "shoe" rides)') &&
        footOf(still.fig).frames_posed === 0 &&
        summary(still.out).includes(`skipped (`) &&
        summary(still.out).includes(LEVEL_LINE),
      `the idle alone: ${show(still)}; reason ${String(lineOf(still.fig)?.reason)}`,
      'a foot no frame poses was never seen while its leg moved; that is an absence, said by name, never a pass',
    );

    // CK408 — a shoe on root hangs from nothing: no line, and the beside-the-idle sentence is the one before #348.
    const rooted = checked('rooted', undefined, 30, (c) => {
      c.regions = { leg: 'shin', shoe: 'root' };
    });
    const beside = rooted.out.split('\n').find((l) => l.includes('beside the idle:')) ?? '';
    say(
      'CK408_A_SHOE_ON_ROOT_HANGS_FROM_NOTHING_SO_NO_LINE_IS_WRITTEN_AND_NOTHING_ELSE_MOVES',
      rooted.status === 0 && rooted.fig !== null && !(LEVEL_LINE in rooted.fig) && !rooted.out.includes(`${LEVEL_LINE}:`) && beside.endsWith(`${FOLD_LINE} reads each for folds, every other bar here reads the idle`) && summary(rooted.out).startsWith('check: PASS; 6 of ') &&
        summaryMatchesBarOutcomes(summary(rooted.out), rooted.fig),
      `shoe on root: ${show(rooted)}; ${beside.trim()}`,
      'every public example carries its shoes on root; a rig with no foot under another bone writes the check.json keys and the lines it wrote before (the chain suite holds the examples\' check.json)',
    );

    // CK409 — the instrument by hand, and the bar's place among the bars.
    const sq = [-1, -1, 1, -1, 1, 1, -1, 1];
    const turnBy = (deg: number): number[] => {
      const a = (deg * Math.PI) / 180;
      const out: number[] = [];
      for (let i = 0; i < sq.length; i += 2) out.push(sq[i] * Math.cos(a) - sq[i + 1] * Math.sin(a) + 5, sq[i] * Math.sin(a) + sq[i + 1] * Math.cos(a) - 3);
      return out;
    };
    const t30 = drawingTurn(sq, turnBy(30));
    const tm12 = drawingTurn(sq, turnBy(-12));
    const point = drawingTurn([2, 2], [3, 3]);
    const notMet = barsNotMet({ gate_spine_html_green: true, loop_max_diff: 0, [LEVEL_LINE]: { status: 'FAIL' } });
    say(
      'CK409_THE_DRAWINGS_TURN_IS_THE_LEAST_SQUARES_ROTATION_AND_A_FAILED_LEVEL_LINE_IS_A_BAR_NOT_MET',
      t30 !== null && Math.abs(t30 - 30) < 1e-9 && tm12 !== null && Math.abs(tm12 + 12) < 1e-9 && point === null && JSON.stringify(notMet) === JSON.stringify([LEVEL_LINE]) && ACCEPTABLE_BARS.includes(LEVEL_LINE),
      `a unit square turned 30 and moved: ${String(t30)}; turned -12: ${String(tm12)}; one point: ${String(point)}; barsNotMet of a FAIL line: ${JSON.stringify(notMet)}; compose may accept it: ${ACCEPTABLE_BARS.includes(LEVEL_LINE)}`,
      'by definition: a rigid turn of a centred set by a reads back a (atan2 of sin a and cos a times the same sum), whatever it was moved by; one point has no direction. A FAIL is a bar not met, which compose --accept may take as it takes the fold bar',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #320: ANIMATIONS_DO_NOT_FOLD, through the CLI on the rig stage's own
 * fixture (fixtures/rig.ts). `cloth` is a 12-triangle mesh weighted to the
 * chain `hem`; `nod` turns `body` 6 degrees and back, which carries the whole
 * cloth rigidly, so no triangle turns over. The planted `bend` translates
 * `hem1` 40 px to the left at its peak: the cloth's vertices move by their
 * `hem1` weight times that, so a column weighted more to `hem1` passes one
 * weighted less (fixtures/rig.ts: 0.2 at `hem0`'s origin, more toward the tip)
 * and the triangles between them turn over. Which triangles and frames is
 * rigc's reading and is not asserted; that `bend` folds `cloth` and `nod`
 * folds nothing is.
 */
function runAnimationFoldCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('animation-folds');
  try {
    const nod = { duration: 1, tracks: [{ bone: 'body', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [6] }, { t: 1, v: [0] }] }] };
    const bend = { duration: 1, tracks: [{ bone: 'hem1', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: 0.5, v: [-40, 0] }, { t: 1, v: [0, 0] }] }] };
    const rigged = (name: string, animations: Record<string, unknown>, shape?: (c: Record<string, unknown>) => void): { rig: string; parts: string; status: number } => {
      const c = rigConfig();
      if (shape !== undefined) shape(c);
      // An empty table is the idle alone (CK364): the config names no animations_from at all.
      if (Object.keys(animations).length > 0) (c.motion as Record<string, unknown>).animations_from = 'anims/extra.json';
      // Issue #323: the fixture's one torso part, `cloth` (full:topwear), is read by BREATH_VISIBLE now that a figure with no
      // footwear has its torso half measured; rigConfig's idle sways only the hem (heat mean 3.678 < 3.809), so these cases
      // give the torso the breath a figure has — `body` translatey, amplitude 1 over the idle's 4 s (35.068) — and the fold
      // bar is the only one a case here fails (but CK364's planted idle, whose collapsed edges fail TEXTURE_STRETCH too).
      ((c.motion as Record<string, unknown>).tracks as unknown[]).push({ bone: 'body', prop: 'translatey', amp: 1, period: 4, phase: 0 });
      const f = writeRigFixture(join(dir, name), c);
      if (Object.keys(animations).length > 0) {
        mkdirSync(join(dir, name, 'anims'), { recursive: true });
        writeFileSync(join(dir, name, 'anims', 'extra.json'), `${JSON.stringify({ spec: 'rigc-motion/1', animations }, null, 2)}\n`);
      }
      const r = runCli(['rig', '--config', f.config, '--parts', f.parts, '--out', join(dir, name, 'rig')]);
      return { rig: join(dir, name, 'rig'), parts: f.parts, status: r.status };
    };
    const checked = (label: string, rig: { rig: string; parts: string }, extra: string[] = []): { status: number; out: string; fig: Record<string, unknown> | null; outDir: string } => {
      const outDir = join(dir, `${label}-out`);
      const r = runCli(['check', '--rig', rig.rig, '--parts', rig.parts, '--out', outDir, ...extra]);
      return { ...r, fig: readJsonFile(join(outDir, 'check.json')), outDir };
    };
    const foldOf = (fig: Record<string, unknown> | null): Record<string, unknown> | null => {
      const l = fig?.[FOLD_LINE];
      return typeof l === 'object' && l !== null ? (l as Record<string, unknown>) : null;
    };
    const rows = (fig: Record<string, unknown> | null): Array<Record<string, unknown>> => (Array.isArray(foldOf(fig)?.folding) ? (foldOf(fig)?.folding as Array<Record<string, unknown>>) : []);
    const summary = (out: string): string => out.split('\n').find((l) => l.startsWith('check: ')) ?? 'no summary';
    const foldPrinted = (out: string): string[] => out.split('\n').filter((l) => l.startsWith(`  ${FOLD_LINE}: `) || l.startsWith('    folds  '));

    // CK243 — the positive control (nod alone) and the planted fold (nod and bend).
    const calm = rigged('calm', { nod });
    const folded = rigged('folded', { nod, bend });
    const ok = checked('calm', calm);
    const red = checked('folded', folded);
    const okKeys = ok.fig === null ? [] : Object.keys(ok.fig);
    const redRows = rows(red.fig);
    const redFail = failLine(red.out, `CHECK_${FOLD_LINE}`);
    const rigcLine = String(redRows[0]?.line ?? '');
    say(
      'CK243_AN_ANIMATION_BESIDE_THE_IDLE_THAT_FOLDS_A_MESH_FAILS_CHECK_IN_RIGCS_WORDS_AND_ONE_THAT_DOES_NOT_PASSES',
      calm.status === 0 &&
        folded.status === 0 &&
        ok.status === 0 &&
        foldOf(ok.fig)?.status === 'PASS' &&
        rows(ok.fig).length === 0 &&
        JSON.stringify(foldOf(ok.fig)?.animations) === '["idle","nod"]' &&
        foldOf(ok.fig)?.fps === 12 &&
        okKeys.indexOf(FOLD_LINE) === okKeys.indexOf('TEXTURE_STRETCH') + 1 &&
        summary(ok.out).startsWith('check: PASS; ') &&
        summaryMatchesBarOutcomes(summary(ok.out), ok.fig) &&
        !existsSync(join(ok.outDir, '_folds')) &&
        red.status === 1 &&
        red.fig?.PASS === false &&
        foldOf(red.fig)?.status === 'FAIL' &&
        onlyFailedCheckBar(red.fig, FOLD_LINE) &&
        JSON.stringify(foldOf(red.fig)?.animations) === '["idle","nod","bend"]' &&
        redRows.length === 1 &&
        redRows[0].animation === 'bend' &&
        redRows[0].slot === 'cloth' &&
        redRows[0].declared === null &&
        rigcLine.startsWith('"bend": mesh "cloth" (slot "cloth") folds on ') &&
        rigcLine.includes(' at 12 fps; worst frame ') &&
        foldOf(red.fig)?.folding_undeclared === 1 &&
        redFail !== null &&
        redFail.includes('animation "bend", mesh "cloth" (slot "cloth")') &&
        redFail.includes(rigcLine) &&
        redFail.includes('may_fold') &&
        foldPrinted(red.out).some((l) => l === `    folds  ${rigcLine}`) &&
        summary(red.out).startsWith('check: FAIL — 1 bar(s) not met; ') &&
        !existsSync(join(red.outDir, '_folds')),
      `nod alone: exit ${ok.status}, ${String(foldOf(ok.fig)?.status)}, key after ${okKeys[okKeys.indexOf(FOLD_LINE) - 1] ?? 'nothing'}, "${summary(ok.out)}"; planted bend: exit ${red.status}, ${String(foldOf(red.fig)?.status)}, ${redRows.length} row(s) ${redRows.map((r) => `${String(r.animation)}/${String(r.slot)}`).join(', ')}; ${redFail?.trim().slice(0, 200) ?? 'no FAIL line'}…; "${summary(red.out)}"; scratch ${existsSync(join(red.outDir, '_folds')) ? 'LEFT' : 'removed'}`,
      "issue #320: check read the animations beside the idle for nothing, so a gesture that turned a garment's triangles over passed with PASS printed; rigc render --folds over every animation is the reading, its line is quoted verbatim in the FAIL, check.json and the console, and the bar counts once in the summary where it is written (since issue #333 on every rig whose motion holds an animation, the idle read first — CK01's keys, CK364, and the examples' check.json in the chain suite)",
    );

    // CK244 — a fold the art means, declared in the requirements file, is named with its why and not held; a declaration that excepts nothing fails.
    const reqFile = (name: string, mayFold: unknown[]): string => {
      const p = join(dir, `${name}.json`);
      writeFileSync(p, `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], may_fold: mayFold }, null, 2)}\n`);
      return p;
    };
    const why = 'the hem is meant to tuck under itself on the bend';
    const declared = checked('declared', folded, ['--requirements', reqFile('declared', [{ slot: 'cloth', animation: 'bend', why }])]);
    const stale = checked('stale', folded, ['--requirements', reqFile('stale', [{ slot: 'cloth', animation: 'bend', why }, { slot: 'cloth', animation: 'nod', why: 'no reason' }])]);
    const declaredRows = rows(declared.fig);
    const staleFail = failLine(stale.out, `CHECK_${FOLD_LINE}`);
    say(
      'CK244_A_FOLD_DECLARED_IN_MAY_FOLD_IS_NAMED_WITH_ITS_WHY_AND_NOT_HELD_AND_A_DECLARATION_THAT_EXCEPTS_NOTHING_FAILS',
      declared.status === 0 &&
        foldOf(declared.fig)?.status === 'PASS' &&
        declaredRows.length === 1 &&
        declaredRows[0].declared === why &&
        foldOf(declared.fig)?.folding_undeclared === 0 &&
        foldPrinted(declared.out).some((l) => l.startsWith('    folds  "bend": mesh "cloth"') && l.endsWith(` — declared in may_fold: ${why}`)) &&
        stale.status === 1 &&
        foldOf(stale.fig)?.status === 'FAIL' &&
        JSON.stringify(withoutCheckRows(foldOf(stale.fig)?.declared_not_folding)) === '[{"slot":"cloth","animation":"nod"}]' &&
        staleFail !== null &&
        staleFail.includes('may_fold (slot "cloth", animation "nod")') &&
        staleFail.includes('reads no folded triangle on slot "cloth" in animation "nod"'),
      `declared: exit ${declared.status}, ${String(foldOf(declared.fig)?.status)}, row declared ${JSON.stringify(declaredRows[0]?.declared ?? null)}; planted, nod declared too: exit ${stale.status}, ${staleFail?.trim().slice(0, 220) ?? 'no FAIL line'}`,
      "issue #320, HQ's reading: a fold the art means (a sleeve hidden behind the body) is the author's to accept, by slot and animation with a reason, as rig-c's invariants.deformMayFold is — and, as rig-c refuses an exemption that exempts nothing, an entry that matches no fold fails rather than sitting in the file after the fold it excused is gone",
    );

    // CK521 — issues #556, #1554: check --requirements, no config in play, records the file it read first in the requirements block —
    // the path relative to --out, the sha256 of its bytes and its top-level keys; check without the flag writes no requirements block.
    const declaredPath = join(dir, 'declared.json');
    const reqBlock = (declared.fig?.requirements ?? null) as Record<string, unknown> | null;
    const fileRecord = (reqBlock?.file ?? null) as Record<string, unknown> | null;
    const declaredSha = createHash('sha256').update(readFileSync(declaredPath)).digest('hex');
    say(
      'CK521_CHECK_REQUIREMENTS_RECORDS_THE_FILE_AS_TYPED_WITH_ITS_SHA256_AND_KEYS_AND_NO_FLAG_WRITES_NO_REQUIREMENTS_BLOCK',
      declared.status === 0 &&
        reqBlock !== null &&
        Object.keys(reqBlock)[0] === 'file' &&
        JSON.stringify(fileRecord) === JSON.stringify({ path: '../declared.json', sha256: declaredSha, keys: ['spec', 'fps', 'requirements', 'may_fold'] }) &&
        resolve(declared.outDir, String(fileRecord?.path ?? '')) === resolve(declaredPath) &&
        ok.status === 0 &&
        ok.fig !== null &&
        !('requirements' in ok.fig) &&
        red.fig !== null &&
        !('requirements' in red.fig),
      `with --requirements: requirements block keys [${reqBlock === null ? '' : Object.keys(reqBlock).join(', ')}], file ${JSON.stringify(fileRecord === null ? null : { ...fileRecord, sha256: String(fileRecord.sha256).slice(0, 16) })} (file sha256 ${declaredSha.slice(0, 16)}); without the flag: requirements ${ok.fig !== null && 'requirements' in ok.fig ? 'WRITTEN' : 'absent'} (calm), ${red.fig !== null && 'requirements' in red.fig ? 'WRITTEN' : 'absent'} (folded)`,
      'issues #556, #1554: a check that measured against a requirements file says which, by its path relative to --out and the digest of the bytes read, so a reader can resolve the file from --out alone; a check given none writes what it wrote before',
    );

    // CK245 — with a physics constraint the folds are read with physics on and off side by side, and the keys' fold still fails.
    const physical = join(dir, 'folded', 'rig');
    const rigText = readFileSync(join(physical, 'rig.json'), 'utf8');
    const withPhys = JSON.parse(rigText) as { constraints?: unknown[] };
    withPhys.constraints = [...(withPhys.constraints ?? []), { type: 'physics', name: 'hem1_phys', bone: 'hem1', rotate: 1, inertia: 0.5, strength: 100, damping: 0.85, mass: 1, mix: 1 }];
    writeFileSync(join(physical, 'rig.json'), `${JSON.stringify(withPhys, null, 2)}\n`);
    const phys = checked('physics', folded);
    writeFileSync(join(physical, 'rig.json'), rigText);
    const physFail = failLine(phys.out, `CHECK_${FOLD_LINE}`);
    const physRow = rows(phys.fig)[0];
    say(
      'CK245_WITH_A_PHYSICS_CONSTRAINT_THE_FOLDS_ARE_READ_WITH_PHYSICS_ON_AND_OFF_SIDE_BY_SIDE_AND_THE_KEYS_FOLD_STILL_FAILS',
      phys.status === 1 &&
        foldOf(phys.fig)?.physics_left_out === 1 &&
        rows(phys.fig).length === 1 &&
        physRow?.animation === 'bend' &&
        physRow?.physics_on !== null &&
        physRow?.physics_off !== null &&
        Array.isArray(physRow?.physics_constraints) &&
        physRow.physics_constraints.length === 0 &&
        physFail !== null &&
        physFail.includes('rigc render --folds at 12 fps, with its 1 physics constraint(s) on and off (physics on: ') &&
        physFail.includes('; physics off: ') &&
        physFail.includes('): "bend": mesh "cloth"') &&
        Array.isArray(phys.fig?.loop_physics) &&
        !existsSync(join(phys.outDir, '_loop')) &&
        !existsSync(join(phys.outDir, '_folds')),
      `exit ${phys.status}; physics_left_out ${String(foldOf(phys.fig)?.physics_left_out)}; ${physFail?.trim().slice(0, 220) ?? 'no FAIL line'}…; loop_physics ${JSON.stringify(phys.fig?.loop_physics ?? null)}; scratch _loop ${existsSync(join(phys.outDir, '_loop')) ? 'LEFT' : 'removed'}`,
      'issue #320, #363: when the rig declares a physics constraint, check poses the animations with physics on and off side by side, reporting both in check.json and the console, and a fold present with physics on and off alike still fails',
    );

    // CK505 — issue #363: a physics constraint tuned to flip a skirt (inertia 0.75, strength 100, damping 0.975 on all
    // nine links) fails ANIMATIONS_DO_NOT_FOLD naming the mesh, the physics constraints on its bones, and the worst
    // frame, with physics_on and physics_off reported side by side; the demo's skirt physics (inertia 0.2, strength
    // 180 / 148.5 / 117, damping 0.85 on all nine links) passes on the same hop.
    const skirtDir = join(dir, 'skirt-phys');
    mkdirSync(skirtDir, { recursive: true });
    const skirtParts = join(skirtDir, 'parts');
    writeProposeFixture(skirtParts, CLOTH_PARTS, CLOTH_RIG);
    const skirtProp = propose(readPartSet(skirtParts), undefined, null, DEFAULT_GRID_RULE, undefined, true, { noBust: 'historical fixture: no bust landmarks recorded' });
    const skirtHop = {
      duration: 1.0,
      tracks: [{ bone: 'root', property: 'translatey', keys: [{ t: 0, v: [0] }, { t: 0.25, v: [48] }, { t: 0.5, v: [0] }, { t: 1.0, v: [0] }] }],
    };
    writeFileSync(join(skirtDir, 'animations.json'), `${JSON.stringify({ spec: 'rigc-motion/1', animations: { hop: skirtHop } }, null, 2)}\n`);
    const skirtLinks = ['skirt_r0', 'skirt_r1', 'skirt_r2', 'skirt_c0', 'skirt_c1', 'skirt_c2', 'skirt_l0', 'skirt_l1', 'skirt_l2'];
    const skirtRig = (label: string, inertia: number, strength: number | readonly number[], damping: number): { rig: string; parts: string; status: number } => {
      const constraints = skirtLinks.map((b, i) => ({
        type: 'physics',
        name: `${b}_phys`,
        bone: b,
        rotate: 1,
        inertia,
        strength: typeof strength === 'number' ? strength : strength[i % 3],
        damping,
        mass: 1,
        mix: 1,
      }));
      const cfg = {
        key: label,
        assemble: { rig_scale: 0.5, plan: CLOTH_PARTS.map((p) => { const [r, t] = p.from.split(':'); return [p.name, r, t]; }) },
        bones: skirtProp.bones,
        meshes: skirtProp.meshes,
        regions: skirtProp.regions,
        constraints,
        motion: { ...skirtProp.motion, animations_from: 'animations.json' },
      };
      const cfgPath = join(skirtDir, `${label}.json`);
      writeFileSync(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`);
      const outRig = join(skirtDir, `rig-${label}`);
      const r = runCli(['rig', '--config', cfgPath, '--parts', skirtParts, '--out', outRig]);
      return { rig: outRig, parts: skirtParts, status: r.status };
    };
    const demoSkirt = skirtRig('demo-skirt', 0.2, [180, 148.5, 117], 0.85);
    const flipSkirt = skirtRig('flip-skirt', 0.75, 100, 0.975);
    const demoChk = checked('demo-skirt', demoSkirt);
    const flipChk = checked('flip-skirt', flipSkirt);
    const flipRow = rows(flipChk.fig)[0] as {
      animation?: string;
      slot?: string;
      attachment?: string;
      frames?: number;
      worst_frame?: number;
      worst_triangles?: number;
      triangles?: number;
      physics_on?: { frames?: number; worst_frame?: number; worst_triangles?: number; line?: string } | null;
      physics_off?: unknown;
      physics_constraints?: string[];
    } | undefined;
    const flipFail = failLine(flipChk.out, `CHECK_${FOLD_LINE}`);
    const expectedPhysNames = skirtLinks.map((b) => `${b}_phys on ${b}`);
    say(
      'CK505_A_PHYSICS_CONSTRAINT_THAT_FLIPS_A_SKIRT_FAILS_ANIMATIONS_DO_NOT_FOLD_WITH_ON_AND_OFF_SIDE_BY_SIDE_AND_THE_DEMOS_PHYSICS_PASSES',
      demoSkirt.status === 0 &&
        flipSkirt.status === 0 &&
        demoChk.status === 0 &&
        foldOf(demoChk.fig)?.status === 'PASS' &&
        foldOf(demoChk.fig)?.physics_left_out === 9 &&
        rows(demoChk.fig).length === 0 &&
        flipChk.status === 1 &&
        foldOf(flipChk.fig)?.status === 'FAIL' &&
        foldOf(flipChk.fig)?.physics_left_out === 9 &&
        rows(flipChk.fig).length === 1 &&
        flipRow?.animation === 'hop' &&
        flipRow?.slot === 'skirt' &&
        flipRow?.attachment === 'skirt' &&
        flipRow?.physics_on !== null &&
        flipRow?.physics_on !== undefined &&
        (flipRow.physics_on.frames ?? 0) > 0 &&
        flipRow?.physics_off === null &&
        JSON.stringify(flipRow?.physics_constraints) === JSON.stringify(expectedPhysNames) &&
        flipFail !== null &&
        flipFail.includes('animation "hop", mesh "skirt" (slot "skirt")') &&
        flipFail.includes(`physics on: ${String(flipRow?.frames)} frame(s), worst frame ${String(flipRow?.worst_frame)} (${String(flipRow?.worst_triangles)}/${String(flipRow?.triangles)} triangle(s)); physics off: 0 frame(s); physics constraint(s) on mesh "skirt": ${expectedPhysNames.join(', ')}`) &&
        foldPrinted(flipChk.out).some((l) => l.includes('physics on:') && l.includes('physics off: 0 frame(s)') && l.includes(`physics constraint(s): ${expectedPhysNames.join(', ')}`)),
      `demo skirt physics (inertia 0.2, strength 180/148.5/117, damping 0.85): exit ${demoChk.status}, ${String(foldOf(demoChk.fig)?.status)}, ${rows(demoChk.fig).length} folding row(s); planted skirt-flipping physics (inertia 0.75, strength 100, damping 0.975 on all 9 links): exit ${flipChk.status}, ${String(foldOf(flipChk.fig)?.status)}, physics_on ${JSON.stringify(flipRow?.physics_on ?? null)}, physics_off ${JSON.stringify(flipRow?.physics_off ?? null)}, constraints ${JSON.stringify(flipRow?.physics_constraints ?? null)}; ${flipFail?.trim().slice(0, 260) ?? 'no FAIL line'}…`,
      'issue #363: ANIMATIONS_DO_NOT_FOLD poses the animations with physics stepping on the render clock, reports physics_on and physics_off side by side, and fails a fold that appears only with physics on naming the mesh, the physics constraints on its bones and the worst frame',
    );

    // CK560 — issue #568: the fold line a document quotes is the line the console prints. The console's head line is
    // foldsLines over check.json's record (the demo skirt and the flip skirt above, 9 physics constraints each), and the
    // document reader takes that printed line apart and rebuilds it; planted: the demo skirt's printed line reworded to
    // the wording before #363 ("its 9 physics constraint(s) left out"). Issue #627: this suite reads no file outside its
    // temp directory, so the lines tracked Markdown quotes are read by the tree suite (TY20), not here.
    const headOf = (out: string): string => foldPrinted(out)[0]?.trim() ?? '';
    const demoHead = headOf(demoChk.out);
    const flipHead = headOf(flipChk.out);
    const asFolds = (fig: Record<string, unknown> | null): FoldsLine | null => {
      const l = foldOf(fig);
      return l === null ? null : (l as unknown as FoldsLine);
    };
    const demoRecord = asFolds(demoChk.fig);
    const flipRecord = asFolds(flipChk.fig);
    const demoAsDoc = foldDocLineFaults([['docs/plant.md', `[check]   ${demoHead}\n`]]);
    const leftOut = demoHead.replace(', with its 9 physics constraint(s) on and off', ', its 9 physics constraint(s) left out');
    const plantLeftOut560 = foldDocLineFaults([['docs/plant.md', `[check]   ${leftOut}\n`]]);
    say(
      'CK560_A_FOLD_LINE_A_DOCUMENT_QUOTES_IS_THE_LINE_THE_CONSOLE_PRINTS_WITH_ITS_PHYSICS_ON_AND_OFF',
      demoRecord !== null &&
        flipRecord !== null &&
        demoHead !== '' &&
        foldsLines(demoRecord)[0] === demoHead &&
        foldsLines(flipRecord)[0] === flipHead &&
        demoHead.includes(', with its 9 physics constraint(s) on and off (') &&
        demoAsDoc.read === 1 &&
        demoAsDoc.faults.length === 0 &&
        leftOut !== demoHead &&
        plantLeftOut560.faults.length === 1 &&
        plantLeftOut560.faults[0].startsWith('docs/plant.md:1 ') &&
        plantLeftOut560.faults[0].includes('"its 9 physics constraint(s) left out"'),
      `console head = foldsLines(check.json): demo ${demoRecord !== null && foldsLines(demoRecord)[0] === demoHead}, flip ${flipRecord !== null && foldsLines(flipRecord)[0] === flipHead}; the demo skirt's printed line quoted -> ${demoAsDoc.faults.length === 0 ? 'held' : demoAsDoc.faults.join('; ')}; reworded "left out" -> ${plantLeftOut560.faults.join('; ') || 'not caught'}`,
      'issue #568: an examinee read "physics constraint(s) left out" as the fold bar\'s and concluded it was silent where cloth folds; since #363 the bar reads physics on and off and the console says so, and a document that quotes the line in other words is the one that misleads, so the reader that rebuilds every quoted line is held here to the line the console prints; issue #627: the quotes themselves are read by TY20 in the tree suite',
    );

    // CK246 — the reader: a set rigc did not write, or a folding mesh rigc printed no line for, is refused by name.
    const setDir = join(dir, 'reading');
    mkdirSync(join(setDir, 'wave'), { recursive: true });
    writeFileSync(join(setDir, 'frames.json'), `${JSON.stringify({ spec: 'rigc-frames/1', sets: [{ dir: 'wave', animation: 'wave', fps: 12 }] })}\n`);
    const mesh = (slot: string, worst: unknown): Record<string, unknown> => ({ slot, attachment: slot, triangleCount: 4, frames: worst === null ? [] : [{ index: 2 }], worst });
    writeFileSync(join(setDir, 'wave', 'folds.json'), `${JSON.stringify({ spec: 'rigc-folds/1', animation: 'wave', fps: 12, meshes: [mesh('sleeve', { index: 2, triangles: [0, 1] }), mesh('skirt', null)] })}\n`);
    const printedLine = '"wave": mesh "sleeve" (slot "sleeve") folds on 1 frame(s) [2] at 12 fps; worst frame 2';
    const read = refusals(() => readFoldSets(setDir, ['wave'], 12, `  ..    folds    ${printedLine}\n`));
    const good = readFoldSets(setDir, ['wave'], 12, `  ..    folds    ${printedLine}\n`);
    const unprinted = refusals(() => readFoldSets(setDir, ['wave'], 12, ''));
    const unset = refusals(() => readFoldSets(setDir, ['wave', 'hop'], 12, `  ..    folds    ${printedLine}\n`));
    const offRate = refusals(() => readFoldSets(setDir, ['wave'], 24, `  ..    folds    ${printedLine}\n`));
    const probs: Problem[] = [];
    const line = foldsLine(['wave'], 12, 0, good, [], null, probs);
    say(
      'CK246_THE_FOLD_READER_TAKES_RIGCS_FILE_AND_LINE_AND_REFUSES_A_MISSING_SET_AN_UNPRINTED_FOLD_OR_ANOTHER_RATE_BY_NAME',
      read === null &&
        JSON.stringify(good.get('wave')?.map((m) => [m.slot, m.frames, m.worstFrame, m.worstTriangles, m.triangleCount, m.line])) === JSON.stringify([['sleeve', 1, 2, 2, 4, printedLine]]) &&
        line.status === 'FAIL' &&
        probs.length === 1 &&
        unprinted !== null &&
        unprinted.problems.length === 1 &&
        unprinted.problems[0].code === 'CHECK_FOLDS_READ' &&
        unprinted.problems[0].detail.includes('rigc printed no line beginning "wave": mesh "sleeve" (slot "sleeve") folds on') &&
        unset !== null &&
        unset.problems.length === 1 &&
        unset.problems[0].detail.startsWith('names no frame set for animation "hop"') &&
        offRate !== null &&
        offRate.problems.length === 1 &&
        offRate.problems[0].detail === 'fps is 12; 24, the rate asked for, is required',
      `read: ${read === null ? 'taken' : codes(read)}, ${JSON.stringify(good.get('wave')?.map((m) => m.slot))} (skirt never folds, so no row), line ${line.status} with ${probs.length} problem(s); planted: unprinted ${codes(unprinted)} — ${unprinted?.problems[0]?.detail.slice(0, 120) ?? ''}; a set not written ${codes(unset)} — ${unset?.problems[0]?.detail.slice(0, 80) ?? ''}; another rate ${codes(offRate)} — ${offRate?.problems[0]?.detail ?? ''}`,
      "the fold line quotes rigc rather than re-wording it, so a folding mesh with no printed line is a reading that does not add up and is refused, never a row with an empty line; a set or rate the run did not write is the same — the bar is read off the files rigc wrote for the animations asked, or not at all",
    );

    // CK550 — issue #567: two knees that converge fold the legwear between them, and the FAIL names both knee bones and
    // the worst frame. The rig stage's fixture with `cloth` weighted to two single bones instead of the hem chain: `knee_r`
    // at (10, 10) with its tip at (10, 22) and `knee_l` at (26, 10) to (26, 22), r = 1, grid 8. A lattice vertex at x = 14
    // is 4 px from knee_r's segment and 12 px from knee_l's, so w = 1/(4+1)^2 against 1/(12+1)^2: shares 169/194 = 0.87113
    // and 25/194 = 0.12887 (5 places, as rig.json writes them); one at x = 22 is the mirror. `kneel` turns knee_r +60 and
    // knee_l -60 degrees at its middle — each tip toward the other — so the middle column's lower vertices pass each
    // other. Which triangle and frame fold is rigc's reading and is read off the row; that the line names the two knees
    // with those shares, at the row's worst frame, is asserted. The mutant is the pre-#567 detail, rigc's line alone,
    // which names no bone: the same assertions fail on it. The negative beside it is CK243's bend, whose cloth hangs on
    // the hem chain — its line names the hem links and no knee.
    const kneel = {
      duration: 1,
      tracks: [
        { bone: 'knee_r', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [60] }, { t: 1, v: [0] }] },
        { bone: 'knee_l', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [-60] }, { t: 1, v: [0] }] },
      ],
    };
    const knees = rigged('knees', { kneel }, (c) => {
      (c.bones as unknown[]).push({ name: 'knee_r', parent: 'body', at: [10, 10], tip: [10, 22] }, { name: 'knee_l', parent: 'body', at: [26, 10], tip: [26, 22] });
      c.meshes = { cloth: { grid: 8, r: 1, segments: ['knee_r', 'knee_l'] } };
    });
    const kneesChk = checked('knees', knees);
    const kneesRow = rows(kneesChk.fig)[0];
    const kneesFail = failLine(kneesChk.out, `CHECK_${FOLD_LINE}`);
    const namesKnees = (text: string | null, row: Record<string, unknown> | undefined): boolean =>
      text !== null &&
      row !== undefined &&
      text.includes(`; at worst frame ${String(row.worst_frame)} the ${String(row.worst_triangles)} folded triangle(s) hang on, by the bone each vertex weighs most: `) &&
      text.includes(' dominated by "knee_r", "knee_l" (') &&
      text.includes('"knee_r" 0.87113, "knee_l" 0.12887') &&
      text.includes('"knee_l" 0.87113, "knee_r" 0.12887');
    const preLine = kneesFail === null || kneesRow === undefined ? null : kneesFail.replace(/; at worst frame [^]*?; no triangle turned over/, '; no triangle turned over');
    say(
      'CK550_TWO_KNEES_THAT_CONVERGE_AND_FOLD_THE_LEGWEAR_ARE_BOTH_NAMED_IN_THE_FOLD_FAIL_WITH_THEIR_SHARES_AND_THE_WORST_FRAME',
      knees.status === 0 &&
        kneesChk.status === 1 &&
        rows(kneesChk.fig).length === 1 &&
        kneesRow?.animation === 'kneel' &&
        kneesRow?.slot === 'cloth' &&
        kneesFail !== null &&
        kneesFail.includes(`: ${String(kneesRow.line)}; at worst frame `) &&
        String(kneesRow.line).includes(`; worst frame ${String(kneesRow.worst_frame)} `) &&
        namesKnees(kneesFail, kneesRow) &&
        preLine !== null &&
        preLine !== kneesFail &&
        !namesKnees(preLine, kneesRow) &&
        redFail !== null &&
        redFail.includes(`: ${rigcLine}; at worst frame ${String(redRows[0]?.worst_frame)} the `) &&
        redFail.includes('"hem') &&
        !redFail.includes('knee'),
      `kneel: rig exit ${knees.status}, check exit ${kneesChk.status}, ${rows(kneesChk.fig).length} row(s), worst frame ${String(kneesRow?.worst_frame)}; ${kneesFail?.trim().slice(0, 900) ?? 'no FAIL line'}; the pre-#567 detail names the knees: ${namesKnees(preLine, kneesRow)}; bend: ${redFail?.slice(redFail.indexOf('; at worst frame'), redFail.indexOf('; at worst frame') + 260) ?? 'no FAIL line'}`,
      "issue #567: the fold FAIL named the triangles only, so a reader had to dump rig.json's weights to find that two knees converging inverted the lattice between them; it now names, for the worst frame's folded triangles, the bones their vertices weigh most — in the stretch line's shape (issue #314) — beside rigc's line, which still carries the frames",
    );

    // CK551 — issue #567, by hand: foldBonesText over a hand-written rig. `legs` has six vertices and three triangles
    // [0 1 2], [1 3 2], [3 4 5]; the weights put each vertex's largest share on knee_r (0, 2), knee_l (1, 3, 4) or hip (5).
    // Triangles 0 and 1 are dominated by {knee_r, knee_l} and are one group, triangle 2 by {hip, knee_l}; each set in
    // rig.json's bone order (hip, knee_r, knee_l). The second rig caps: 8 copies of [0 1 2] on b0 and one triangle each on
    // b1..b4, so the first group lists 6 triangles and counts 2, and 3 groups are written and 2 counted. Through
    // foldsLine the text sits between rigc's line and the requirement, and a declared fold takes no problem.
    const w = (bone: string, weight: number): Record<string, unknown> => ({ bone, x: 0, y: 0, weight });
    const handRig = {
      bones: [{ name: 'root' }, { name: 'hip', parent: 'root' }, { name: 'knee_r', parent: 'hip' }, { name: 'knee_l', parent: 'hip' }],
      skins: {
        default: {
          legs: {
            legs: {
              type: 'mesh',
              triangles: [0, 1, 2, 1, 3, 2, 3, 4, 5],
              weights: [[w('knee_r', 0.9), w('knee_l', 0.1)], [w('knee_l', 0.7), w('knee_r', 0.3)], [w('knee_r', 0.6), w('hip', 0.4)], [w('knee_l', 1)], [w('knee_l', 1)], [w('hip', 1)]],
            },
          },
        },
      },
    };
    const none = 'none of these bones hangs on a chain of the idle';
    const handText = foldBonesText(handRig, {}, 'legs', 'legs', 6, [0, 1, 2]);
    const handWant =
      'at worst frame 6 the 3 folded triangle(s) hang on, by the bone each vertex weighs most: ' +
      `triangles 0, 1 dominated by "knee_r", "knee_l" (triangle 0, vertices 0 1 2: vertex 0 is weighted to "knee_r" 0.9, "knee_l" 0.1 and vertex 1 to "knee_l" 0.7, "knee_r" 0.3 and vertex 2 to "knee_r" 0.6, "hip" 0.4; ${none}; weight step edge 0-2 bone "knee_l": vertex 0 share 0.1, vertex 2 share 0; edge 1-2 bone "knee_l": vertex 1 share 0.7, vertex 2 share 0; pre-cut shares unavailable; if the influence cut made this step: meshes.legs.influences {"maxInfluences": null, "floor": "continuous"}); ` +
      `triangle 2 dominated by "hip", "knee_l" (vertices 3 4 5: vertex 3 is weighted to "knee_l" 1 and vertex 4 to "knee_l" 1 and vertex 5 to "hip" 1; ${none}; weight step edge 3-5 bone "knee_l": vertex 3 share 1, vertex 5 share 0; edge 4-5 bone "knee_l": vertex 4 share 1, vertex 5 share 0; pre-cut shares unavailable; if the influence cut made this step: meshes.legs.influences {"maxInfluences": null, "floor": "continuous"})`;
    const capVerts = Array.from({ length: 15 }, (_, v) => [w(`b${Math.floor(v / 3)}`, 1)]);
    const capRig = {
      bones: [{ name: 'root' }, ...[0, 1, 2, 3, 4].map((i) => ({ name: `b${i}`, parent: 'root' }))],
      skins: { default: { m: { m: { type: 'mesh', triangles: [...Array.from({ length: 8 }, () => [0, 1, 2]).flat(), 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], weights: capVerts } } } },
    };
    const capText = foldBonesText(capRig, {}, 'm', 'm', 3, Array.from({ length: 12 }, (_, t) => t));
    const one = (b: string, vs: number[]): string => `vertex ${vs[0]} is weighted to "${b}" 1 and vertex ${vs[1]} to "${b}" 1 and vertex ${vs[2]} to "${b}" 1; ${none}`;
    const capWant =
      'at worst frame 3 the 12 folded triangle(s) hang on, by the bone each vertex weighs most: ' +
      `triangles 0, 1, 2, 3, 4, 5 and 2 more dominated by "b0" (triangle 0, vertices 0 1 2: ${one('b0', [0, 1, 2])}); ` +
      `triangle 8 dominated by "b1" (vertices 3 4 5: ${one('b1', [3, 4, 5])}); ` +
      `triangle 9 dominated by "b2" (vertices 6 7 8: ${one('b2', [6, 7, 8])}); … and 2 more group(s), 2 triangle(s)`;
    const handMesh = { slot: 'legs', attachment: 'legs', triangleCount: 3, frames: 2, worstFrame: 6, worstTriangles: 3, worstTriangleList: [0, 1, 2], line: '"walk": mesh "legs" (slot "legs") folds on 2 frame(s) [5-6] at 12 fps; worst frame 6' };
    const handProbs: Problem[] = [];
    foldsLine(['walk'], 12, 0, new Map([['walk', [handMesh]]]), [], null, handProbs, undefined, handRig, [], {});
    const declaredProbs: Problem[] = [];
    foldsLine(['walk'], 12, 0, new Map([['walk', [handMesh]]]), [{ slot: 'legs', animation: 'walk', why: 'w' }], null, declaredProbs, undefined, handRig, [], {});
    say(
      'CK551_THE_FOLD_BONES_TEXT_GROUPS_TRIANGLES_BY_THEIR_DOMINANT_BONES_IN_RIG_ORDER_AND_CAPS_GROUPS_AND_TRIANGLES_BY_HAND',
      FOLD_GROUPS_SHOWN === 3 &&
        FOLD_TRIANGLES_SHOWN === 6 &&
        handText === handWant &&
        capText === capWant &&
        handProbs.length === 1 &&
        handProbs[0].detail === `rigc render --folds at 12 fps: ${handMesh.line}; ${handWant}; no triangle turned over against the setup pose is required — a fold the art means is declared in the --requirements file's may_fold, { "slot": "legs", "animation": "walk", "why": … }` &&
        declaredProbs.length === 0,
      `hand: ${handText === handWant ? 'as computed' : handText}; cap: ${capText === capWant ? 'as computed' : capText}; through foldsLine: ${handProbs.length} problem(s), ${handProbs[0]?.detail.slice(0, 160) ?? ''}…; declared: ${declaredProbs.length} problem(s)`,
      "issue #567: a mesh folding on many triangles keeps a readable line — triangles that hang on the same bones are one group, spelled out once by its first triangle in the stretch line's words, and past the caps the rest are counted, never dropped silently",
    );

    // CK552 — issue #567: what is not read is said, never guessed, and the reader holds rigc's triangle list to indices.
    const noAtt = foldBonesText(handRig, {}, 'legs', 'socks', 6, [0]);
    const beyond = foldBonesText(handRig, {}, 'legs', 'legs', 6, [1, 3]);
    const unweighted = foldBonesText({ bones: [{ name: 'root' }], slots: [{ name: 'legs', bone: 'root' }], skins: { default: { legs: { legs: { type: 'mesh', triangles: [0, 1, 2] } } } } }, {}, 'legs', 'legs', 2, [0]);
    const badSet = join(dir, 'reading-bad');
    mkdirSync(join(badSet, 'wave'), { recursive: true });
    writeFileSync(join(badSet, 'frames.json'), `${JSON.stringify({ spec: 'rigc-frames/1', sets: [{ dir: 'wave', animation: 'wave', fps: 12 }] })}\n`);
    writeFileSync(join(badSet, 'wave', 'folds.json'), `${JSON.stringify({ spec: 'rigc-folds/1', animation: 'wave', fps: 12, meshes: [{ slot: 'sleeve', attachment: 'sleeve', triangleCount: 4, frames: [{ index: 2 }], worst: { index: 2, triangles: [0, 1.5] } }] })}\n`);
    const badRead = refusals(() => readFoldSets(badSet, ['wave'], 12, '  ..    folds    "wave": mesh "sleeve" (slot "sleeve") folds on 1 frame(s) [2] at 12 fps; worst frame 2\n'));
    say(
      'CK552_A_FOLD_WHOSE_ATTACHMENT_TRIANGLES_OR_WEIGHTS_ARE_NOT_READ_IS_SAID_AND_A_NON_INDEX_TRIANGLE_FROM_RIGC_IS_REFUSED',
      noAtt === 'at worst frame 6 the folded triangles\' bones are not read: rig.json\'s default skin holds no attachment "socks" on slot "legs"' &&
        beyond === 'at worst frame 6 the folded triangles\' bones are not read: rig.json\'s mesh "legs" lists 3 triangle(s), and rigc names triangle 3' &&
        unweighted === 'at worst frame 2, triangle 0 (vertices 0 1 2): the mesh carries no weights, so vertex 0 and vertex 1 and vertex 2 ride slot "legs"\'s bone "root"' &&
        badRead !== null &&
        badRead.problems.length === 1 &&
        badRead.problems[0].code === 'CHECK_FOLDS_READ' &&
        badRead.problems[0].detail === 'worst.triangles[1] is 1.5; a triangle index, a whole number from 0, is required',
      `no attachment: ${noAtt}; beyond the table: ${beyond}; unweighted: ${unweighted}; planted 1.5 in worst.triangles: ${codes(badRead)} — ${badRead?.problems[0]?.detail ?? ''}`,
      'issue #567, the doctrine: never invent a value — a triangle the table does not reach, or an attachment the skin does not hold, is named as unread rather than mapped to a nearby one',
    );

    // CK247 — a check.json whose fold line failed names that bar to compose, and compose may accept it like any bar but the gate.
    const notMet = barsNotMet({ gate_spine_html_green: true, loop_max_diff: 0, [FOLD_LINE]: { status: 'FAIL' } });
    const absent = barsNotMet({ gate_spine_html_green: true, loop_max_diff: 0 });
    say(
      'CK247_A_FAILED_FOLD_LINE_IS_A_BAR_NOT_MET_COMPOSE_MAY_ACCEPT_AND_AN_ABSENT_ONE_IS_NONE',
      JSON.stringify(notMet) === JSON.stringify([FOLD_LINE]) && absent.length === 0 && ACCEPTABLE_BARS.includes(FOLD_LINE) && !ACCEPTABLE_BARS.includes('gate') && !BARS.includes(FOLD_LINE as (typeof BARS)[number]),
      `FAIL: ${JSON.stringify(notMet)}; absent: ${JSON.stringify(absent)}; acceptable ${ACCEPTABLE_BARS.join(', ')}`,
      "issue #203's accept list takes every bar check holds a character to but rig-c's gate; the fold bar is one where it is written, and BARS — the bars every check counts — does not list it, so a rig whose motion holds no animation counts what it counted",
    );

    // CK364 — issue #333: the idle is read for folds like any other animation. The positive control is the rig stage's
    // own idle alone (no animations_from); the mutant is the same idle with CK243's bend laid into it — on hem1's
    // control, hem1_ctl, which the idle already keys (rigc's A15 refuses an idle keying hem1 itself, a mesh bone),
    // translated 40 px to the left at its middle and back, so the loop still closes.
    const idleOnly = rigged('idle-only', {});
    const idleCalm = checked('idle-calm', idleOnly);
    const idleBent = join(dir, 'idle-bent');
    cpSync(idleOnly.rig, join(idleBent, 'rig'), { recursive: true });
    const bentMotion = JSON.parse(readFileSync(join(idleBent, 'rig', 'motion.json'), 'utf8')) as { animations: Record<string, { duration: number; tracks: unknown[] }> };
    const idleClip = bentMotion.animations.idle;
    idleClip.tracks.push({ bone: 'hem1_ctl', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: idleClip.duration / 2, v: [-40, 0] }, { t: idleClip.duration, v: [0, 0] }] });
    writeFileSync(join(idleBent, 'rig', 'motion.json'), `${JSON.stringify(bentMotion, null, 2)}\n`);
    const idleRed = checked('idle-bent', { rig: join(idleBent, 'rig'), parts: idleOnly.parts });
    const idleRedRows = rows(idleRed.fig);
    const idleRedFail = failLine(idleRed.out, `CHECK_${FOLD_LINE}`);
    const idleRigcLine = String(idleRedRows[0]?.line ?? '');
    const calmKeys = idleCalm.fig === null ? [] : Object.keys(idleCalm.fig);
    say(
      'CK364_AN_IDLE_THAT_FOLDS_A_MESH_FAILS_THE_FOLD_BAR_IN_RIGCS_WORDS_AND_AN_IDLE_ALONE_THAT_DOES_NOT_IS_READ_AND_PASSES',
      idleOnly.status === 0 &&
        idleCalm.status === 0 &&
        foldOf(idleCalm.fig)?.status === 'PASS' &&
        JSON.stringify(foldOf(idleCalm.fig)?.animations) === '["idle"]' &&
        rows(idleCalm.fig).length === 0 &&
        calmKeys.indexOf(FOLD_LINE) === calmKeys.indexOf('TEXTURE_STRETCH') + 1 &&
        foldPrinted(idleCalm.out).some((l) => l.startsWith(`  ${FOLD_LINE}: PASS — 1 animation(s) read by rigc render --folds at 12 fps (idle): 0 folding mesh(es)`)) &&
        summaryMatchesBarOutcomes(summary(idleCalm.out), idleCalm.fig) &&
        !idleCalm.out.includes('beside the idle: ') &&
        idleRed.status === 1 &&
        foldOf(idleRed.fig)?.status === 'FAIL' &&
        JSON.stringify(foldOf(idleRed.fig)?.animations) === '["idle"]' &&
        idleRedRows.length === 1 &&
        idleRedRows[0].animation === 'idle' &&
        idleRedRows[0].slot === 'cloth' &&
        idleRedRows[0].declared === null &&
        idleRigcLine.startsWith('"idle": mesh "cloth" (slot "cloth") folds on ') &&
        idleRedFail !== null &&
        idleRedFail.includes('animation "idle", mesh "cloth" (slot "cloth")') &&
        idleRedFail.includes(idleRigcLine) &&
        idleRedFail.includes('{ "slot": "cloth", "animation": "idle", "why": … }') &&
        !existsSync(join(idleRed.outDir, '_folds')),
      `idle alone: exit ${idleCalm.status}, ${String(foldOf(idleCalm.fig)?.status)}, animations ${JSON.stringify(foldOf(idleCalm.fig)?.animations ?? null)}, key after ${calmKeys[calmKeys.indexOf(FOLD_LINE) - 1] ?? 'nothing'}, "${summary(idleCalm.out)}"; planted bend in the idle: exit ${idleRed.status}, ${String(foldOf(idleRed.fig)?.status)}, ${idleRedRows.length} row(s) ${idleRedRows.map((r) => `${String(r.animation)}/${String(r.slot)}`).join(', ')}; ${idleRedFail?.trim().slice(0, 220) ?? 'no FAIL line'}…`,
      "issue #333: TEXTURE_STRETCH reads how far the idle's triangles stretch, and a triangle that turns inside out is a different defect — the one ANIMATIONS_DO_NOT_FOLD names, which until now read every animation but the one every rig has. The idle is read in the same rigc run, at the same rate, from the same keyed build, so a rig of the idle alone writes the key too; the planted fold is CK243's bend moved into the idle, and the FAIL names the idle as it names any animation",
    );

    // CK365 — issue #333: may_fold takes the idle by name, as any animation; a declaration of an idle that does not fold fails.
    const idleWhy = 'the hem is meant to tuck under itself at the bottom of the breath';
    const idleDeclared = checked('idle-declared', { rig: join(idleBent, 'rig'), parts: idleOnly.parts }, ['--requirements', reqFile('idle-declared', [{ slot: 'cloth', animation: 'idle', why: idleWhy }])]);
    const idleStale = checked('idle-stale', idleOnly, ['--requirements', reqFile('idle-stale', [{ slot: 'cloth', animation: 'idle', why: idleWhy }])]);
    const idleDeclaredRows = rows(idleDeclared.fig);
    const idleStaleFail = failLine(idleStale.out, `CHECK_${FOLD_LINE}`);
    say(
      'CK365_MAY_FOLD_TAKES_THE_IDLE_BY_NAME_WITH_ITS_WHY_AND_A_DECLARED_IDLE_THAT_DOES_NOT_FOLD_FAILS',
      foldOf(idleDeclared.fig)?.status === 'PASS' &&
        idleDeclaredRows.length === 1 &&
        idleDeclaredRows[0].animation === 'idle' &&
        idleDeclaredRows[0].declared === idleWhy &&
        foldOf(idleDeclared.fig)?.folding_undeclared === 0 &&
        failLine(idleDeclared.out, `CHECK_${FOLD_LINE}`) === null &&
        foldPrinted(idleDeclared.out).some((l) => l.startsWith('    folds  "idle": mesh "cloth"') && l.endsWith(` — declared in may_fold: ${idleWhy}`)) &&
        idleStale.status === 1 &&
        foldOf(idleStale.fig)?.status === 'FAIL' &&
        JSON.stringify(withoutCheckRows(foldOf(idleStale.fig)?.declared_not_folding)) === '[{"slot":"cloth","animation":"idle"}]' &&
        idleStaleFail !== null &&
        idleStaleFail.includes('may_fold (slot "cloth", animation "idle")') &&
        idleStaleFail.includes('reads no folded triangle on slot "cloth" in animation "idle"'),
      `declared on the bent idle: exit ${idleDeclared.status}, ${String(foldOf(idleDeclared.fig)?.status)}, row ${JSON.stringify(idleDeclaredRows.map((r) => [r.animation, r.declared]))}; declared on the calm idle: exit ${idleStale.status}, ${idleStaleFail?.trim().slice(0, 220) ?? 'no FAIL line'}`,
      "issue #333: idle is an animation name in may_fold like any other — before it, the requirements file refused it (REQUIREMENTS_MAY_FOLD, the bar did not read it); a fold the art means in the idle is named with its why and not held, and an idle declaration that excepts nothing fails as CK244's does",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Issue #347: STRESS_OFF_CHAIN, through the CLI on the rig stage's own fixture
 * (fixtures/rig.ts) with `cloth` declared a sleeve — from a `handwear-r` layer.
 * The positive control is the fixture as written: `cloth` weighted to the chain
 * `hem` alone, so turning `hem0` (its control, `hem0_ctl`, the bone the idle
 * keys) carries every vertex rigidly and the worst edge reads 1.0000 at every
 * turn. The planted puff adds an explicit segment on `body`, a bone off the
 * chain, along the part's left edge ([10, 10] to [10, 18], rig px): the
 * vertices near it keep part of their weight on `body`, which the turn does not
 * move, so the part is pulled between the two and the line names `body`. How
 * far it stretches is rigc's posing and is not asserted; that it reads above
 * 1.0000 at every turn, names the bone and passes without it, is.
 */
function runStressCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const dir = temp('stress-off-chain');
  try {
    const sleeveParts = (): PartsFile => {
      const p = rigParts();
      return { ...p, parts: p.parts.map((x) => (x.name === 'cloth' ? { ...x, from: 'full:handwear-r' } : x)) };
    };
    const rigged = (name: string, segments: unknown[] | null): { rig: string; parts: string; status: number; out: string } => {
      const c = rigConfig();
      (c.assemble as { plan: string[][] }).plan[0] = ['cloth', 'full', 'handwear-r'];
      if (segments === null) {
        // Not a mesh: cloth rides `body` whole, a region.
        delete (c.meshes as Record<string, unknown>).cloth;
        (c.regions as Record<string, unknown>).cloth = 'body';
      } else (c.meshes as Record<string, { segments: unknown[] }>).cloth.segments = segments;
      const f = writeRigFixture(join(dir, name), c, rigImages(), sleeveParts());
      const r = runCli(['rig', '--config', f.config, '--parts', f.parts, '--out', join(dir, name, 'rig')]);
      return { rig: join(dir, name, 'rig'), parts: f.parts, status: r.status, out: r.out };
    };
    const checked = (label: string, rig: { rig: string; parts: string }): { status: number; out: string; fig: Record<string, unknown> | null; outDir: string } => {
      const outDir = join(dir, `${label}-out`);
      const r = runCli(['check', '--rig', rig.rig, '--parts', rig.parts, '--out', outDir]);
      return { ...r, fig: readJsonFile(join(outDir, 'check.json')), outDir };
    };
    const lineOf = (fig: Record<string, unknown> | null): Record<string, unknown> | null => {
      const l = fig?.[STRESS_LINE];
      return typeof l === 'object' && l !== null ? (l as Record<string, unknown>) : null;
    };
    const readings = (fig: Record<string, unknown> | null): number[] => {
      const rows = lineOf(fig)?.per_part;
      if (!Array.isArray(rows) || rows.length !== 1) return [];
      const poses = (rows[0] as { poses?: unknown }).poses;
      return Array.isArray(poses) ? poses.map((p) => Number((p as { reading?: unknown }).reading)) : [];
    };
    const offChain = (fig: Record<string, unknown> | null): string => {
      const rows = lineOf(fig)?.per_part;
      return Array.isArray(rows) && rows.length === 1 ? JSON.stringify(((rows[0] as { off_chain?: unknown[] }).off_chain ?? []).map((o) => (o as { bone?: unknown }).bone)) : 'no row';
    };
    const fails = (out: string): string[] => out.split('\n').filter((l) => l.startsWith(`  FAIL  CHECK_${STRESS_LINE}: `));
    const summary = (out: string): string => out.split('\n').find((l) => l.startsWith('check: ')) ?? 'no summary';

    // CK366 — the positive control: the sleeve on its chain alone.
    const calm = rigged('calm', ['hem']);
    const ok = checked('calm', calm);
    const okKeys = ok.fig === null ? [] : Object.keys(ok.fig);
    const okPrinted = ok.out.split('\n').find((l) => l.startsWith(`  ${STRESS_LINE}: `)) ?? '';
    say(
      'CK366_A_SLEEVE_ON_ITS_CHAIN_ALONE_TURNS_RIGIDLY_AND_READS_ONE_AT_EVERY_STRESS_TURN',
      calm.status === 0 &&
        lineOf(ok.fig)?.status === 'PASS' &&
        lineOf(ok.fig)?.parts_read === 1 &&
        JSON.stringify(lineOf(ok.fig)?.turns) === JSON.stringify(STRESS_TURNS) &&
        readings(ok.fig).length === STRESS_TURNS.length &&
        readings(ok.fig).every((r) => r === STRESS_RIGID) &&
        offChain(ok.fig) === '[]' &&
        fails(ok.out).length === 0 &&
        okKeys.indexOf(STRESS_LINE) === okKeys.indexOf(FOLD_LINE) + 1 &&
        okKeys.indexOf('RECOMPOSITE_HOLES') === okKeys.indexOf(STRESS_LINE) + 1 &&
        okPrinted.startsWith(`  ${STRESS_LINE}: PASS — `) &&
        !existsSync(join(ok.outDir, '_stress')),
      `rig exit ${calm.status}; check exit ${ok.status}; ${STRESS_LINE} ${String(lineOf(ok.fig)?.status)}, parts read ${String(lineOf(ok.fig)?.parts_read)}, readings ${JSON.stringify(readings(ok.fig))} at turns ${JSON.stringify(lineOf(ok.fig)?.turns)}, off the chain ${offChain(ok.fig)}; key after ${okKeys[okKeys.indexOf(STRESS_LINE) - 1] ?? 'nothing'}, before ${okKeys[okKeys.indexOf(STRESS_LINE) + 1] ?? 'nothing'}; "${summary(ok.out)}"; scratch ${existsSync(join(ok.outDir, '_stress')) ? 'LEFT' : 'removed'}`,
      "issue #347's positive control: a part weighted to its chain alone turns with the chain's first link as one piece, so every edge keeps its rest length and the reading is the rigid one, 1.0000 — the bar is that reading, not a margin, and a part that meets it must not fail",
    );

    // CK367 — the planted puff: a segment on `body`, off the chain, pins the part's left edge.
    const pinned = rigged('pinned', ['hem', ['body', [10, 10], [10, 18]]]);
    const red = checked('pinned', pinned);
    const redFails = fails(red.out);
    const want = STRESS_TURNS.map((t) => `mesh "cloth" with chain link "hem0_ctl" turned ${t}°`);
    say(
      'CK367_A_SLEEVE_PINNED_BY_A_SEGMENT_ON_A_BONE_OFF_ITS_CHAIN_FAILS_AT_EVERY_TURN_NAMING_THAT_BONE',
      pinned.status === 0 &&
        red.status === 1 &&
        onlyFailedCheckBar(red.fig, STRESS_LINE) &&
        lineOf(red.fig)?.status === 'FAIL' &&
        readings(red.fig).length === STRESS_TURNS.length &&
        readings(red.fig).every((r) => r > STRESS_RIGID) &&
        offChain(red.fig) === '["body"]' &&
        redFails.length === STRESS_TURNS.length &&
        want.every((w, i) => redFails[i].startsWith(`  FAIL  CHECK_${STRESS_LINE}: ${w} — its worst edge, triangle `)) &&
        redFails.every((l) => l.includes('1.0000, the part turning rigidly with its chain, is required') && l.includes('it is weighted off the chain to "body" (') && l.includes('a segment on "body" in meshes.cloth.segments pins the part') && l.endsWith(`(see rig-parts guide CHECK_${STRESS_LINE})`)) &&
        barsNotMet(red.fig ?? {}).includes(STRESS_LINE) &&
        ACCEPTABLE_BARS.includes(STRESS_LINE),
      `rig exit ${pinned.status}; check exit ${red.status}; ${STRESS_LINE} ${String(lineOf(red.fig)?.status)}, readings ${JSON.stringify(readings(red.fig))}, off the chain ${offChain(red.fig)}; ${redFails.length} FAIL line(s), the first: ${redFails[0]?.trim().slice(0, 400) ?? 'none'}; bars not met ${JSON.stringify(barsNotMet(red.fig ?? {}))}`,
      "issue #347: the exam-01 test rig's sleeve puff was pinned to the chest by a 16 px chest segment in its handwear mesh, as the public demo's and scarf's were, and nothing posed the rig far enough to show it; the planted segment on another bone is that shape, and the line must name the bone so the author knows which segment to drop",
    );

    // CK368 — what the line does not read: a sleeve that is a region (SKIP, the reason), and the fixture as the rig stage
    // writes it, cloth from a topwear layer (no handwear part: the key is not written).
    const region = rigged('region', null);
    const reg = checked('region', region);
    const plain = writeRigFixture(join(dir, 'plain'), rigConfig());
    const plainRig = runCli(['rig', '--config', plain.config, '--parts', plain.parts, '--out', join(dir, 'plain', 'rig')]);
    const pl = checked('plain', { rig: join(dir, 'plain', 'rig'), parts: plain.parts });
    const regLine = lineOf(reg.fig);
    say(
      'CK368_A_SLEEVE_THAT_IS_NOT_A_MESH_IS_NOT_READ_AND_SAYS_WHY_AND_A_RIG_WITHOUT_A_SLEEVE_WRITES_NO_STRESS_KEY',
      region.status === 0 &&
        regLine?.status === 'SKIP' &&
        String(regLine?.reason) === '"cloth": it is not a weighted mesh, so it rides one bone whole and cannot stretch' &&
        fails(reg.out).length === 0 &&
        checkBarIs(reg.fig, STRESS_LINE, 'no-readable-binding') &&
        summaryMatchesBarOutcomes(summary(reg.out), reg.fig) &&
        plainRig.status === 0 &&
        pl.fig !== null &&
        !(STRESS_LINE in pl.fig) &&
        !pl.out.includes(`${STRESS_LINE}:`),
      `a region sleeve: ${String(regLine?.status)} — ${String(regLine?.reason ?? '')}; "${summary(reg.out)}"; no handwear part: key ${pl.fig !== null && STRESS_LINE in pl.fig ? 'WRITTEN' : 'absent'}, "${summary(pl.out)}"`,
      'a part that is not read is not a pass: the line says SKIP with each part\'s reason and the summary counts it skipped; a rig with no sleeve has nothing for the line to read, and a check.json that never had the key keeps the keys it always wrote',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export { checkCaseGroups, runCheckSuite };
