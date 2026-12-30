import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Piece } from '@rig-c/core/render-shared';
import { seamsOf, setupCellReader } from '@rig-c/core/seam';
import {
  BEHIND_SEAM_CODE,
  BEHIND_SEAM_UNMEASURED_CODE,
  NO_PARTS_SETUP_STANDING_REASON,
  IDLE_STANDING_MOTION_READ_REASON,
  IDLE_STANDING_NO_ORACLE_REASON,
  CONTACT_MOTION_SUPPORT,
  CONTACT_LIMITATIONS,
  TURN_STANDING_MOTION_READ_REASON,
  TURN_STANDING_NO_ORACLE_REASON,
  measureBehindSeamFrames,
  measureBehindSeams,
  type BehindSeams,
  type BehindSeamsFramesInput,
  type BehindSeamsStockPair,
} from '../src/behindseams.ts';
import { officialRenderer, type RigcRunner } from '../src/check.ts';
import { type Problem } from '../src/errors.ts';
import { checkStage } from '../src/build.ts';
import { newRaster } from '../src/raster/types.ts';
import {
  type Say,
  FRONT,
  REAR,
  type BehindSeamFixture,
  rectangle,
  plate,
  shifted,
  frame,
  fixture,
  behindMotionFixture,
  behindStandingFixture,
  API,
  asFrame,
  stockOf,
  inputOf,
  measured,
  equal,
  summary,
  brief,
  writeBehindSeamCheckRig,
  turnBrief,
  behindNeitherFixture,
  behindBothFixture,
  behind7aFixture,
  behind7bFixture,
  behind7cFixture,
  behind8ApartFixture,
  shiftAllPieces,
  contactMovedFixture,
} from './check_behind_seams_fixtures.ts';

export function runBehindRecompositeChecks(dir: string, say: Say, rigc: RigcRunner): void {
  const T: BehindSeams = { threshold: 12 };
  // 7a: members do not touch; c painted between them -> setup standing 0; code-path plant (plantSkipRecomposite) fails 40 (c behind) / 16 (c between).
  const fx7aBehind = behind7aFixture('behind');
  const fx7aBetween = behind7aFixture('between');
  const read7aBehind = measured(fx7aBehind, T);
  const read7aBetween = measured(fx7aBetween, T);
  const plant7aBehind = measured(fx7aBehind, T, { plantSkipRecomposite: true });
  const plant7aBetween = measured(fx7aBetween, T, { plantSkipRecomposite: true });
  say('BHP01_7A_PAINTED_INTERVENING_PART_READS_SETUP_STANDING_ZERO_AND_PLANT_FAILS_40',
    read7aBehind.pair.setup?.standing.status === 'PASS' && read7aBehind.pair.setup.standing.px === 0 &&
      read7aBehind.pair.setup.standing.raw_px === 0 && read7aBehind.pair.setup.standing.geometric_px === 40 &&
      read7aBetween.pair.setup?.standing.status === 'PASS' && read7aBetween.pair.setup.standing.px === 0 &&
      read7aBetween.pair.setup.standing.raw_px === 0 && read7aBetween.pair.setup.standing.geometric_px === 16 &&
      plant7aBehind.pair.setup?.standing.status === 'FAIL' && plant7aBehind.pair.setup.standing.px === 40 &&
      plant7aBetween.pair.setup?.standing.status === 'FAIL' && plant7aBetween.pair.setup.standing.px === 16,
    brief(read7aBehind, read7aBetween, plant7aBehind, plant7aBetween));

  // 7b: members touch on 3 rows; one member's foot sits 6 cells away on 7 rows -> setup standing 0; code-path plant fails 42.
  const fx7b = behind7bFixture();
  const read7b = measured(fx7b, T);
  const plant7b = measured(fx7b, T, { plantSkipRecomposite: true });
  say('BHP02_7B_PARTIAL_CONTACT_WITH_DISTANT_FOOT_NOTCH_READS_SETUP_STANDING_ZERO',
    read7b.pair.setup?.standing.status === 'PASS' && read7b.pair.setup.standing.px === 0 &&
      read7b.pair.setup.standing.raw_px === 0 && read7b.pair.setup.standing.geometric_px === 42 &&
      plant7b.pair.setup?.standing.status === 'FAIL' && plant7b.pair.setup.standing.px === 42,
    brief(read7b, plant7b));

  // 7c: contact only -> PASS 0 at setup.
  const read7c = measured(behind7cFixture(false), T);
  say('BHP03_7C_CONTACT_ONLY_READS_PASS_ZERO_AT_SETUP',
    read7c.pair.setup?.standing.status === 'PASS' && read7c.pair.setup.standing.px === 0 &&
      read7c.pair.setup.standing.boundary_cells === 8 && read7c.pair.setup.standing.geometric_px === 0,
    brief(read7c));

  // 8-apart: painted touching, assembled one cell apart -> FAIL 4 at setup.
  const read8Apart = measured(behind8ApartFixture(), T);
  say('BHP04_8_APART_PAINTED_TOUCHING_ASSEMBLED_ONE_CELL_APART_FAILS_4_AT_SETUP',
    read8Apart.pair.setup?.standing.status === 'FAIL' && read8Apart.pair.setup.standing.px === 4 &&
      read8Apart.pair.setup.standing.raw_px === 4 && read8Apart.pair.setup.standing.geometric_px === 4 &&
      equal(read8Apart.pair.setup.standing.box, [4, 0, 5, 4]) &&
      read8Apart.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object === 'pair "a|b" setup standing' && p.detail.includes('setup (4 cells)')),
    brief(read8Apart));

  // common-shift: every part moves one cell on idle frame 1 -> no false idle cells. The code-path plant
  // (plantMeasureIdleStanding) measures standing on idle frames without an oracle, so every idle frame (0, 1 and 2,
  // unshifted and shifted alike) counts 40 cells on 7a and 35 cells on 7b-overlapped.
  const fx7bShift = shiftAllPieces(behind7bFixture(true), 1);
  const fx7aShift = shiftAllPieces(behind7aFixture('behind'), 1);
  const fx7cShift = shiftAllPieces(behind7cFixture(false), 1);
  const shift7bOverlapped = measured(fx7bShift, T);
  const shift7a = measured(fx7aShift, T);
  const shift7c = measured(fx7cShift, T);
  const shift7cNoContact = measured(fx7cShift, T, { plantNoContact: true });
  const plantIdle7a = measured(fx7aShift, T, { plantMeasureIdleStanding: true });
  const plantIdle7b = measured(fx7bShift, T, { plantMeasureIdleStanding: true });
  say('BHP05_COMMON_SHIFT_EVERY_PART_MOVES_ONE_CELL_ON_IDLE_READS_NO_FALSE_IDLE_CELLS_AND_PLANT_FAILS',
    shift7bOverlapped.reading.status === 'PASS' && shift7bOverlapped.problems.length === 0 &&
      shift7bOverlapped.pair.setup?.standing.status === 'PASS' && shift7bOverlapped.pair.setup.standing.px === 0 &&
      shift7bOverlapped.pair.motion_opened.status === 'PASS' && shift7bOverlapped.pair.motion_opened.max_px === 0 &&
      shift7bOverlapped.pair.standing.status === 'SKIP' && shift7bOverlapped.pair.standing.reason === IDLE_STANDING_MOTION_READ_REASON &&
      shift7bOverlapped.pair.standing.max_px === 0 &&
      shift7bOverlapped.pair.frames.every(f => f.standing.px === 0 && f.motion_opened.px === 0 && f.standing.reason === IDLE_STANDING_MOTION_READ_REASON) &&
      shift7a.pair.frames.every(f => f.standing.px === 0 && f.motion_opened.px === 0 && f.standing.reason === IDLE_STANDING_NO_ORACLE_REASON) &&
      // Issue #1409: 7c is contact-only, so motion_opened reads its transported contact edges: 0 cells under the common shift.
      shift7c.pair.frames.every(f => f.standing.px === 0 && f.motion_opened.status === 'PASS' && f.motion_opened.px === 0 && f.standing.reason === IDLE_STANDING_MOTION_READ_REASON) &&
      shift7c.reading.status === 'PASS' && shift7c.problems.length === 0 &&
      shift7cNoContact.pair.frames.every(f => f.motion_opened.status === 'SKIP' && f.standing.reason === IDLE_STANDING_NO_ORACLE_REASON) &&
      plantIdle7a.pair.standing.status === 'FAIL' && plantIdle7a.pair.standing.max_px === 40 &&
      equal(plantIdle7a.pair.frames.map(f => f.standing.px), [40, 40, 40]) &&
      plantIdle7a.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object === 'pair "a|b" standing') &&
      plantIdle7b.pair.standing.status === 'FAIL' && plantIdle7b.pair.standing.max_px === 35 &&
      equal(plantIdle7b.pair.frames.map(f => f.standing.px), [35, 35, 35]),
    brief(shift7bOverlapped, shift7a, shift7c, shift7cNoContact, plantIdle7a, plantIdle7b));

  // 7c-widen (issue #1409): one member moves one cell away on idle frame 1. The 4 setup contact edges (x = 4, rows 0..3) are
  // carried to x = 4 by a and x = 5 by b; each sweep holds the cell centre (4.5, y + 0.5), drawn by neither member, and a's map
  // carries it back onto b's setup material: 4 rear cells, box [4, 0, 5, 4] (by hand). plantNoContact returns the former HOLE.
  const read7cWiden = measured(behind7cFixture(true), T);
  const hole7cWiden = measured(behind7cFixture(true), T, { plantNoContact: true });
  say('BHP06_7C_WIDEN_CONTACT_ONLY_IDLE_OPENING_FAILS_4_CELLS_FROM_TRANSPORTED_CONTACT_EDGES',
    read7cWiden.pair.setup?.standing.status === 'PASS' && read7cWiden.pair.setup.standing.px === 0 &&
      read7cWiden.reading.status === 'FAIL' && read7cWiden.reading.unmeasured.length === 0 &&
      read7cWiden.pair.motion_opened.status === 'FAIL' && read7cWiden.pair.motion_opened.max_px === 4 &&
      equal(read7cWiden.pair.frames.map(f => f.motion_opened.px), [0, 4, 0]) &&
      read7cWiden.pair.standing.status === 'SKIP' && read7cWiden.pair.standing.reason === IDLE_STANDING_MOTION_READ_REASON &&
      read7cWiden.problems.length === 1 && read7cWiden.problems[0].code === BEHIND_SEAM_CODE &&
      read7cWiden.problems[0].object === 'pair "a|b" motion_opened' &&
      hole7cWiden.reading.status === 'FAIL' && hole7cWiden.pair.motion_opened.status === 'SKIP' &&
      hole7cWiden.pair.standing.reason === IDLE_STANDING_NO_ORACLE_REASON &&
      hole7cWiden.reading.unmeasured.length === 3 &&
      hole7cWiden.reading.unmeasured.every(u => u.reason === 'HOLE: stock transported setup-overlap support is unavailable on every idle frame; motion-opened is not measured') &&
      hole7cWiden.problems.every(p => p.code === BEHIND_SEAM_UNMEASURED_CODE),
    brief(read7cWiden, hole7cWiden));

  // No --parts: setup standing is the named SKIP, and the combined line is not PASS (tested at frame reader, measureBehindSeams, and checkStage).
  // Also verifies that measureBehindSeams refuses a recomposite whose rig_size differs from stage without silent resampling.
  const noPartsFrames = measured({ ...behindMotionFixture(true), recomposite: null }, T);
  const noPartsDir = join(dir, 'no-parts-check');
  const noPartsInput = join(noPartsDir, 'input');
  writeBehindSeamCheckRig(noPartsInput, false);
  rmSync(join(noPartsInput, 'parts.json'), { force: true });
  rmSync(join(noPartsInput, 'parts'), { recursive: true, force: true });
  const noPartsReq = join(noPartsDir, 'req.json');
  writeFileSync(noPartsReq, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], behind_seams: T }) + '\n');
  const noPartsLines: string[] = [];
  const noPartsOut = join(noPartsDir, 'out');
  const noPartsReport = checkStage({ rig: noPartsInput, out: noPartsOut, requirements: noPartsReq, noExtremes: true },
    rigc, 'fixture-rigc', line => noPartsLines.push(line));
  const noPartsBlock = noPartsReport.behindSeams;
  const mismatchProblems: Problem[] = [];
  const mismatchReading = measureBehindSeams(officialRenderer(), {
    build: join(noPartsOut, 'build'),
    rig: JSON.parse(readFileSync(join(noPartsInput, 'rig.json'), 'utf8')) as Record<string, unknown>,
    pairs: [{ pair: 'back|front', a: 'back', b: 'front', declared: ['motion_seams'] }],
    stockDir: null,
    fps: 12,
    recomposite: { stage: { x: -24, y: 0, width: 48, height: 80 }, raster: newRaster(24, 40) },
  }, T, mismatchProblems);
  say('BHP07_NO_PARTS_SETUP_STANDING_IS_NAMED_SKIP_AND_COMBINED_LINE_IS_NOT_PASS',
    noPartsFrames.pair.setup?.standing.status === 'SKIP' &&
      noPartsFrames.pair.setup.standing.reason === NO_PARTS_SETUP_STANDING_REASON &&
      noPartsFrames.pair.setup.standing.px === 0 &&
      noPartsFrames.reading.status === 'FAIL' &&
      noPartsFrames.reading.unmeasured.some(u => u.pair === 'a|b' && u.frame === 'setup' && u.reason === `HOLE: ${NO_PARTS_SETUP_STANDING_REASON}`) &&
      noPartsFrames.problems.some(p => p.code === BEHIND_SEAM_UNMEASURED_CODE && p.object === 'a|b (setup)' && p.detail.includes('--parts')) &&
      noPartsBlock !== null && noPartsBlock.status === 'FAIL' &&
      noPartsBlock.unmeasured.some(u => u.frame === 'setup' && u.reason === `HOLE: ${NO_PARTS_SETUP_STANDING_REASON}`) &&
      noPartsReport.problems.some(p => p.code === BEHIND_SEAM_UNMEASURED_CODE && p.detail.includes('--parts')) &&
      noPartsLines.some(l => l.includes(NO_PARTS_SETUP_STANDING_REASON)) &&
      mismatchReading.status === 'FAIL' &&
      mismatchReading.unmeasured.some(u => u.reason.includes("parts.json rig_size (24x40) differs from rig stage (48x80); setup standing does not resample the parts' recomposite")) &&
      mismatchProblems.some(p => p.code === BEHIND_SEAM_UNMEASURED_CODE && p.detail.includes('does not resample')),
    JSON.stringify({ frames: summary(noPartsFrames.reading), stage: noPartsBlock === null ? null : summary(noPartsBlock),
      mismatch: mismatchReading.unmeasured }));

  // Matching rig with a half-alpha rear in the gap reads setup 0 (both full render and recomposite flatten on white to the same RGB;
  // straight rear colour [224,232,240] differs from white-flattened [239,243,247] by 15 > threshold 12).
  const halfRearBase = behindStandingFixture({ gap: 1 });
  halfRearBase.pages.set('rear', plate(12, 6, REAR, 128));
  const halfRearMatching: BehindSeamFixture = { ...halfRearBase, recomposite: halfRearBase.setup };
  const halfRearRead = measured(halfRearMatching, T);
  const halfRearClosedGap = measured(halfRearBase, T);
  say('BHP08_MATCHING_RIG_WITH_HALF_ALPHA_REAR_IN_GAP_READS_SETUP_ZERO',
    halfRearRead.pair.setup?.standing.status === 'PASS' && halfRearRead.pair.setup.standing.px === 0 &&
      halfRearRead.pair.setup.standing.raw_px === 0 && halfRearRead.pair.setup.standing.geometric_px === 4 &&
      halfRearClosedGap.pair.setup?.standing.status === 'FAIL' && halfRearClosedGap.pair.setup.standing.px === 4,
    brief(halfRearRead, halfRearClosedGap));

  // Ambiguous endpoint corridor whose cells all match the recomposite is not unread:
  // - when the pair has real boundary support (e.g. overlap in bothBase, or a clean contact row in neitherWithContact), setup standing is PASS 0;
  // - when the fixture's ONLY corridor is ambiguous (owner 0) and fully matched (neitherBase), dropping it does not fabricate support, so setup standing reads the no-support HOLE (item B9);
  // - with a closed-gap recomposite, both fixtures are unread with the #1411 message.
  const holed = (x: number): boolean => (x >= 4 && x < 6) || x >= 8;
  const neitherBase = behindNeitherFixture(100, 90);
  const neitherWithContact = behindNeitherFixture(100, 90);
  // Give row 3 unambiguous contact at columns 4 (a=255) and 5 (b=255), while rows 0..2 stay owner-0 ambiguous corridors.
  neitherWithContact.pages.get('a')!.set(4, 3, [...FRONT, 255]);
  neitherWithContact.pages.get('b')!.set(4, 3, [0, 0, 0, 0]);
  neitherWithContact.pages.get('b')!.set(5, 3, [...FRONT, 255]);
  const bothBase = behindBothFixture(6, holed);
  const neitherOnlyMatching = measured({ ...neitherBase, recomposite: neitherBase.setup }, T);
  const neitherContactMatching = measured({ ...neitherWithContact, recomposite: neitherWithContact.setup }, T);
  const bothMatching = measured({ ...bothBase, recomposite: bothBase.setup }, T);
  const neitherClosed = measured(neitherBase, T);
  const bothClosed = measured(bothBase, T);
  say('BHP09_AMBIGUOUS_ENDPOINT_CORRIDOR_MATCHING_RECOMPOSITE_IS_NOT_UNREAD_AND_DOES_NOT_FABRICATE_SUPPORT',
    neitherOnlyMatching.pair.setup?.standing.status === 'SKIP' &&
      neitherOnlyMatching.pair.setup.standing.px === 0 &&
      neitherOnlyMatching.pair.setup.standing.boundary_cells === 0 &&
      neitherOnlyMatching.pair.setup.standing.unread_corridors === undefined &&
      neitherOnlyMatching.pair.setup.standing.unread_cells === undefined &&
      !neitherOnlyMatching.reading.unmeasured.some(u => u.reason.includes('ambiguous half-alpha owners')) &&
      neitherOnlyMatching.reading.unmeasured.some(u => u.frame === 'setup' && u.reason.includes('no A/B boundary support was measured')) &&
      neitherContactMatching.pair.setup?.standing.status === 'PASS' &&
      neitherContactMatching.pair.setup.standing.px === 0 &&
      neitherContactMatching.pair.setup.standing.boundary_cells === 2 &&
      neitherContactMatching.pair.setup.standing.unread_corridors === undefined &&
      neitherContactMatching.pair.setup.standing.unread_cells === undefined &&
      bothMatching.reading.status === 'PASS' && bothMatching.problems.length === 0 &&
      bothMatching.pair.setup?.standing.status === 'PASS' && bothMatching.pair.setup.standing.px === 0 &&
      bothMatching.pair.setup.standing.unread_corridors === undefined && bothMatching.pair.setup.standing.unread_cells === undefined &&
      neitherClosed.pair.setup?.standing.status === 'SKIP' && neitherClosed.pair.setup.standing.unread_corridors?.length === 4 &&
      neitherClosed.reading.unmeasured.some(u => u.frame === 'setup' && u.reason.includes('neither "a" nor "b" reaches 128/255 at 4 endpoint cell(s)')) &&
      bothClosed.pair.setup?.standing.status === 'SKIP' && bothClosed.pair.setup.standing.unread_corridors?.length === 4 &&
      bothClosed.reading.unmeasured.some(u => u.frame === 'setup' && u.reason.includes('both "a" and "b" reach 128/255 at 4 endpoint cell(s)')),
    brief(neitherOnlyMatching, neitherContactMatching, bothMatching, neitherClosed, bothClosed));

  // A cell outside the recomposite's canvas is not excused.
  const outOfCanvasBase = behindStandingFixture({ gap: 1 });
  const shortRecomposite = frame([{ ...rectangle('recomposite', 0, 0, 4, 4), page: 'a' }], 0);
  const outOfCanvasRead = measured({ ...outOfCanvasBase, recomposite: shortRecomposite }, T);
  say('BHP10_CELL_OUTSIDE_RECOMPOSITE_CANVAS_IS_NOT_EXCUSED',
    outOfCanvasRead.pair.setup?.standing.status === 'FAIL' && outOfCanvasRead.pair.setup.standing.px === 4,
    brief(outOfCanvasRead));

  // Production registration (item C12): real checkStage with an asymmetric setup gap vs parts' flat recomposite.
  // In the rig's setup render (images/back.png), 10 columns x 2 rows = 20 geometric cells expose rear at crop sx 20..29, sy 38..39;
  // in parts/back.png, only the left 6 of those columns (crop sx 20..25, world x -4..2, y 40..42 -> 12 cells) are closed, while
  // the right 4 columns (crop sx 26..29 -> 8 cells) are already open in the recomposite. Flipping UVs vertically gives 20 cells
  // (box [-4, 40, 6, 42]); flipping horizontally gives 16 cells (box [-2, 40, 6, 42]).
  const regDir = join(dir, 'asymmetric-registration');
  const regInput = join(regDir, 'input');
  writeBehindSeamCheckRig(regInput, true);
  const regReq = join(regDir, 'req.json');
  writeFileSync(regReq, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], behind_seams: T }) + '\n');
  const regReport = checkStage({ rig: regInput, out: join(regDir, 'out'), requirements: regReq, noExtremes: true },
    rigc, 'fixture-rigc', () => {});
  const regSetup = regReport.behindSeams?.pairs[0]?.setup?.standing;
  say('BHP11_PRODUCTION_REGISTRATION_ASYMMETRIC_RECOMPOSITE_ORACLE',
    regSetup?.status === 'FAIL' && regSetup.geometric_px === 20 && regSetup.raw_px === 12 &&
      regSetup.px === 12 && regSetup.max_spatial_run_cells === 6 &&
      equal(regSetup.box?.map(v => Math.round(v)), [-4, 40, 2, 42]) &&
      regReport.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object === 'pair "back|front" setup standing' && p.detail.includes('setup (12 cells)')),
    JSON.stringify({ setup: regSetup, problems: regReport.problems }));

  // Idle motion_opened consecutive-frame spans, max_run, max_spatial_run_world and worst.index (item C13),
  // plus per-frame idle standing reason independence when one frame's motion_opened is SKIP (item C16).
  const baseMotion = behindMotionFixture();
  const [mRear, mA, mB] = baseMotion.setup.pieces;
  const twoFrameOpen: BehindSeamFixture = {
    ...baseMotion,
    recomposite: baseMotion.setup,
    frames: [
      frame([mRear, mA, mB], 0),
      frame([mRear, shifted(mA, 0, 2), mB], 1),
      frame([mRear, shifted(mA, 0, 3), mB], 2),
      frame([mRear, mA, mB], 3),
    ],
  };
  const twoFrameRead = measured(twoFrameOpen, T);
  const mo = twoFrameRead.pair.motion_opened;
  // Item C16: frame 2 drops slot 'b' so frame 2's motion_opened is SKIP while frames 0 and 1 have motion_opened read (and frame 1 fails).
  const baseStock = stockOf(baseMotion);
  const partialIdleSkip = measureBehindSeamFrames(API, {
    ...inputOf({ ...baseMotion, recomposite: baseMotion.setup }),
    idle: [asFrame(baseMotion.frames[0]), asFrame(baseMotion.frames[1]), asFrame(frame([mRear, mA], 2))],
    stock: baseStock,
  }, T, []);
  const pf = partialIdleSkip.pairs[0].frames;
  say('BHP12_MOTION_OPENED_CONSECUTIVE_IDLE_SPANS_MAX_RUN_AND_PER_FRAME_IDLE_REASON',
    mo.status === 'FAIL' && mo.hit_frames === 2 && mo.max_px === 12 &&
      mo.worst?.index === 2 && mo.worst.px === 12 &&
      mo.spans.length === 1 && mo.spans[0].first === 1 && mo.spans[0].last === 2 &&
      mo.spans[0].frames === 2 && mo.spans[0].seconds === 2 / 12 &&
      mo.max_run.frames === 2 && mo.max_run.seconds === 2 / 12 &&
      mo.max_spatial_run_cells === 6 && mo.max_spatial_run_world === 6 &&
      pf[0]?.motion_opened.status === 'PASS' && pf[0].standing.reason === IDLE_STANDING_MOTION_READ_REASON &&
      pf[1]?.motion_opened.status === 'FAIL' && pf[1].standing.reason === IDLE_STANDING_MOTION_READ_REASON &&
      pf[2]?.motion_opened.status === 'SKIP' && pf[2].standing.reason === IDLE_STANDING_NO_ORACLE_REASON,
    JSON.stringify({ motion_opened: mo, frame_reasons: pf.map(f => [f.index, f.motion_opened.status, f.standing.reason]) }));

  // Issue #1412 (BHT01–BHT03): turn standing is never measured; motion_opened is the turn reading.
  const TTurn: BehindSeams = { threshold: 12, turn: true };
  const turnInputOf = (fx: BehindSeamFixture, poseNames: readonly string[] = ['yaw_dial=-15', 'yaw_dial=15']): NonNullable<BehindSeamsFramesInput['turn']> => {
    const poses = poseNames.map((name, i) => ({ name, values: { yaw_dial: i === 0 ? -15 : 15 * i } }));
    const seamFrames = poseNames.map((_, index) => ({ ...(fx.frames[index] ?? fx.setup), index, time: 0 }));
    const turnFrames = seamFrames.map(asFrame);
    const read = seamsOf([fx.pair], fx.rest, seamFrames, fx.pages, {},
      { cells: setupCellReader(() => fx.setup.pieces, fx.pages) })[0];
    const stock: BehindSeamsStockPair[] = [{
      pair: 'a|b',
      frames: seamFrames.length,
      drawn: read.drawn,
      banded: read.banded,
      gapCovered: read.gapCovered.frames.map(hit => ({ index: hit.index, time: 0, cell: hit.cell, cells: hit.cells ?? [] })),
    }];
    return { poses, frames: turnFrames, setup: asFrame(fx.setup), rest: fx.rest, stock };
  };

  // BHT01: a turn fixture matching its own art, whose pair members do not touch and have a third part c painted between them
  // (7a: 4 rows x 10 gap columns = 40 cells with c behind, 4 rows x 4 uncovered columns = 16 cells with c between; and
  // 7b-overlapped: 3 top overlap rows so motion_opened reads PASS, plus 7 bottom rows x 5 gap columns = 35 cells), reads no
  // turn standing cells. The tool-only plant (plantMeasureTurnStanding) restores turn standing measurement and fails with the
  // hand-computed 40, 16 and 35 cells on every turn pose.
  const turn7aBehind = measured(fx7aShift, TTurn, { turn: turnInputOf(fx7aShift) });
  const turn7aBetween = measured(shiftAllPieces(behind7aFixture('between'), 1), TTurn, { turn: turnInputOf(shiftAllPieces(behind7aFixture('between'), 1)) });
  const turn7bOverlapped = measured(fx7bShift, TTurn, { turn: turnInputOf(fx7bShift) });
  const plantTurn7aBehind = measured(fx7aShift, TTurn, { turn: turnInputOf(fx7aShift), plantMeasureTurnStanding: true });
  const plantTurn7aBetween = measured(shiftAllPieces(behind7aFixture('between'), 1), TTurn, { turn: turnInputOf(shiftAllPieces(behind7aFixture('between'), 1)), plantMeasureTurnStanding: true });
  const plantTurn7bOverlapped = measured(fx7bShift, TTurn, { turn: turnInputOf(fx7bShift), plantMeasureTurnStanding: true });
  say('BHT01_TURN_PAINTED_INTERVENING_PART_READS_NO_TURN_STANDING_CELLS_AND_PLANT_FAILS_40',
    turn7aBehind.reading.turn?.pairs[0].standing.status === 'SKIP' &&
      turn7aBehind.reading.turn.pairs[0].standing.reason === TURN_STANDING_NO_ORACLE_REASON &&
      turn7aBehind.reading.turn.pairs[0].standing.max_px === 0 &&
      turn7aBehind.reading.turn.pairs[0].frames.every(f => f.standing.status === 'SKIP' && f.standing.reason === TURN_STANDING_NO_ORACLE_REASON &&
        f.standing.px === 0 && f.standing.raw_px === 0 && f.standing.geometric_px === 0 && f.standing.boundary_cells === 0 &&
        f.standing.box === null && f.standing.samples.length === 0) &&
      !turn7aBehind.problems.some(p => p.code === BEHIND_SEAM_CODE) &&
      turn7aBetween.reading.turn?.pairs[0].standing.status === 'SKIP' &&
      turn7aBetween.reading.turn.pairs[0].standing.max_px === 0 &&
      turn7aBetween.reading.turn.pairs[0].frames.every(f => f.standing.px === 0 && f.standing.reason === TURN_STANDING_NO_ORACLE_REASON) &&
      turn7bOverlapped.reading.status === 'PASS' && turn7bOverlapped.reading.turn?.status === 'PASS' &&
      turn7bOverlapped.problems.length === 0 &&
      turn7bOverlapped.reading.turn.pairs[0].motion_opened.status === 'PASS' &&
      turn7bOverlapped.reading.turn.pairs[0].motion_opened.max_px === 0 &&
      turn7bOverlapped.reading.turn.pairs[0].standing.status === 'SKIP' &&
      turn7bOverlapped.reading.turn.pairs[0].standing.reason === TURN_STANDING_MOTION_READ_REASON &&
      turn7bOverlapped.reading.turn.pairs[0].standing.max_px === 0 &&
      turn7bOverlapped.reading.turn.pairs[0].frames.every(f => f.standing.status === 'SKIP' && f.standing.reason === TURN_STANDING_MOTION_READ_REASON && f.standing.px === 0) &&
      plantTurn7aBehind.reading.turn?.pairs[0].standing.status === 'FAIL' &&
      plantTurn7aBehind.reading.turn.pairs[0].standing.max_px === 40 &&
      equal(plantTurn7aBehind.reading.turn.pairs[0].frames.map(f => f.standing.px), [40, 40]) &&
      plantTurn7aBehind.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object === 'pair "a|b" turn yaw_dial=-15 standing') &&
      plantTurn7aBetween.reading.turn?.pairs[0].standing.status === 'FAIL' &&
      plantTurn7aBetween.reading.turn.pairs[0].standing.max_px === 16 &&
      equal(plantTurn7aBetween.reading.turn.pairs[0].frames.map(f => f.standing.px), [16, 16]) &&
      plantTurn7bOverlapped.reading.turn?.pairs[0].standing.status === 'FAIL' &&
      plantTurn7bOverlapped.reading.turn.pairs[0].standing.max_px === 35 &&
      equal(plantTurn7bOverlapped.reading.turn.pairs[0].frames.map(f => f.standing.px), [35, 35]),
    JSON.stringify({ turn7a: turnBrief(turn7aBehind.reading.turn), turn7b: turnBrief(turn7bOverlapped.reading.turn),
      plant7a: turnBrief(plantTurn7aBehind.reading.turn), plant7aBetween: turnBrief(plantTurn7aBetween.reading.turn),
      plant7b: turnBrief(plantTurn7bOverlapped.reading.turn) }));

  // BHT02 (issue #1409): 7c-widen on turn poses. The pair is contact-only (banded 0), so motion_opened reads its transported
  // setup contact edges: pose yaw_dial=-15 is setup (0 cells), pose yaw_dial=15 moves b one cell right (4 cells, by hand as in
  // BHP06). plantNoContact returns the former named HOLE; plantMeasureTurnStanding still measures pose 1's 4 standing cells.
  const fx7cTurnWiden = behind7cFixture(true);
  const turn7cWiden = measured(fx7cTurnWiden, TTurn, { turn: turnInputOf(fx7cTurnWiden) });
  const holeTurn7cWiden = measured(fx7cTurnWiden, TTurn, { turn: turnInputOf(fx7cTurnWiden), plantNoContact: true });
  const plantTurn7cWiden = measured(fx7cTurnWiden, TTurn, { turn: turnInputOf(fx7cTurnWiden), plantMeasureTurnStanding: true });
  const tp = turn7cWiden.reading.turn?.pairs[0];
  say('BHT02_TURN_CONTACT_ONLY_OPENING_FAILS_FROM_TRANSPORTED_CONTACT_EDGES_AND_THE_PLANT_KEEPS_THE_HOLE',
    turn7cWiden.reading.status === 'FAIL' && turn7cWiden.reading.turn?.status === 'FAIL' && tp !== undefined &&
      tp.motion_opened.status === 'FAIL' && tp.motion_opened.max_px === 4 && tp.motion_support === CONTACT_MOTION_SUPPORT &&
      equal(tp.frames.map(f => f.motion_opened.px), [0, 4]) &&
      tp.standing.status === 'SKIP' && tp.standing.reason === TURN_STANDING_MOTION_READ_REASON && tp.standing.max_px === 0 &&
      tp.sampled_poses === 2 && tp.read_poses === 2 && tp.unmeasured_poses === 0 &&
      turn7cWiden.reading.turn.unmeasured.length === 0 &&
      turn7cWiden.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object === 'pair "a|b" turn yaw_dial=15 motion_opened') &&
      !turn7cWiden.problems.some(p => p.code === BEHIND_SEAM_UNMEASURED_CODE) &&
      turn7cWiden.lines.some(l => l.includes('turn yaw_dial=15') && l.includes(`motion_opened FAIL, 4 cells (support ${CONTACT_MOTION_SUPPORT})`)) &&
      holeTurn7cWiden.reading.turn?.pairs[0].motion_opened.status === 'SKIP' &&
      holeTurn7cWiden.reading.turn.pairs[0].standing.reason === TURN_STANDING_NO_ORACLE_REASON &&
      holeTurn7cWiden.reading.turn.pairs[0].read_poses === 0 && holeTurn7cWiden.reading.turn.unmeasured.length === 2 &&
      holeTurn7cWiden.reading.turn.unmeasured.every(u => u.reason === 'HOLE: stock transported setup-overlap support is unavailable on every named turn pose; motion-opened is not measured') &&
      holeTurn7cWiden.problems.every(p => p.code === BEHIND_SEAM_UNMEASURED_CODE) &&
      plantTurn7cWiden.reading.turn?.pairs[0].standing.status === 'FAIL' &&
      plantTurn7cWiden.reading.turn.pairs[0].standing.max_px === 4 &&
      equal(plantTurn7cWiden.reading.turn.pairs[0].frames.map(f => f.standing.px), [0, 4]) &&
      plantTurn7cWiden.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object === 'pair "a|b" turn yaw_dial=15 standing'),
    JSON.stringify({ turn: turnBrief(turn7cWiden.reading.turn), problems: turn7cWiden.problems.map(p => p.object), hole: turnBrief(holeTurn7cWiden.reading.turn), plant: turnBrief(plantTurn7cWiden.reading.turn) }));

  // BHC10 (issue #1409): a new turn control. Every part moves one cell together on pose yaw_dial=15 of the contact-only 7c:
  // both maps carry each contact edge to x = 5, a degenerate sweep that holds no cell centre: 0 cells, turn PASS (by hand).
  // A10 on turn: b ten cells away on yaw_dial=15 reads 32 cells with lower_bound_cells 8 and lower_bound_poses 1.
  const fx7cTurnShift = shiftAllPieces(behind7cFixture(false), 1);
  const turn7cShift = measured(fx7cTurnShift, TTurn, { turn: turnInputOf(fx7cTurnShift) });
  const fxTurnFar = contactMovedFixture(10);
  const turnFar = measured(fxTurnFar, TTurn, { turn: turnInputOf(fxTurnFar) });
  const ts = turn7cShift.reading.turn?.pairs[0], tf = turnFar.reading.turn?.pairs[0];
  say('BHC10_TURN_CONTACT_ONLY_COMMON_SHIFT_PASSES_AND_A_FAR_POSE_CARRIES_ITS_LOWER_BOUND',
    turn7cShift.reading.turn?.status === 'PASS' && ts !== undefined && ts.motion_opened.status === 'PASS' && ts.motion_opened.max_px === 0 &&
      ts.motion_support === CONTACT_MOTION_SUPPORT && ts.read_poses === 2 && ts.motion_opened.lower_bound_poses === undefined &&
      turn7cShift.reading.turn.limitations.endsWith(CONTACT_LIMITATIONS) &&
      tf !== undefined && tf.motion_opened.status === 'FAIL' && tf.motion_opened.max_px === 32 && tf.motion_opened.lower_bound_poses === 1 &&
      equal(tf.frames.map(f => f.motion_opened.lower_bound_cells), [undefined, 8]) &&
      turnFar.lines.some(l => l.includes('turn yaw_dial=15') && l.includes(`motion_opened FAIL, 32 cells (support ${CONTACT_MOTION_SUPPORT}, lower bound: 8 uncounted)`)),
    JSON.stringify({ shift: turnBrief(turn7cShift.reading.turn), far: turnBrief(turnFar.reading.turn) }));

  // BHT03: each turn pose keeps its own standing reason (one pose with motion_opened read and one with it SKIP in the same
  // reading, under both pair-level FAIL and pair-level SKIP), and ambiguous endpoint owners on turn poses produce no unread
  // corridors or unmeasured[] rows unless plantMeasureTurnStanding is set.
  const turnStock3: BehindSeamsStockPair[] = [{
    pair: 'a|b',
    frames: 3,
    drawn: 3,
    banded: 3,
    gapCovered: baseStock[0].gapCovered.map(hit => ({ ...hit, time: 0 })),
  }];
  const baseMotionMatching: BehindSeamFixture = { ...baseMotion, recomposite: baseMotion.setup };
  const mixedTurnFail = measured(baseMotionMatching, TTurn, {
    turn: {
      poses: [
        { name: 'yaw_dial=-15', values: { yaw_dial: -15 } },
        { name: 'yaw_dial=15', values: { yaw_dial: 15 } },
        { name: 'pitch_dial=-12', values: { pitch_dial: -12 } },
      ],
      frames: [
        { ...asFrame(baseMotion.frames[0]), index: 0, time: 0 },
        { ...asFrame(baseMotion.frames[1]), index: 1, time: 0 },
        { ...asFrame(frame([mRear, mA], 2)), index: 2, time: 0 },
      ],
      setup: asFrame(baseMotion.setup),
      rest: baseMotion.rest,
      stock: turnStock3,
    },
  });
  const mixedTurnSkip = measured(baseMotionMatching, TTurn, {
    turn: {
      poses: [
        { name: 'yaw_dial=-15', values: { yaw_dial: -15 } },
        { name: 'yaw_dial=15', values: { yaw_dial: 15 } },
      ],
      frames: [
        { ...asFrame(baseMotion.frames[0]), index: 0, time: 0 },
        { ...asFrame(frame([mRear, mA], 1)), index: 1, time: 0 },
      ],
      setup: asFrame(baseMotion.setup),
      rest: baseMotion.rest,
      stock: [{ pair: 'a|b', frames: 2, drawn: 2, banded: 2, gapCovered: [] }],
    },
  });
  const bothTurnFx: BehindSeamFixture = { ...bothBase, recomposite: bothBase.setup };
  const turnAmbiguousClean = measured(bothTurnFx, TTurn, { turn: turnInputOf(bothTurnFx) });
  const turnAmbiguousPlanted = measured(bothTurnFx, TTurn, { turn: turnInputOf(bothTurnFx), plantMeasureTurnStanding: true });
  const tfFail = mixedTurnFail.reading.turn?.pairs[0].frames ?? [];
  const tfSkip = mixedTurnSkip.reading.turn?.pairs[0].frames ?? [];
  say('BHT03_TURN_EACH_POSE_KEEPS_ITS_OWN_REASON_AND_AMBIGUOUS_CORRIDORS_DISAPPEAR',
    mixedTurnFail.reading.turn?.pairs[0].motion_opened.status === 'FAIL' &&
      mixedTurnFail.reading.turn.pairs[0].standing.reason === TURN_STANDING_MOTION_READ_REASON &&
      mixedTurnFail.reading.turn.pairs[0].sampled_poses === 3 &&
      mixedTurnFail.reading.turn.pairs[0].read_poses === 2 &&
      mixedTurnFail.reading.turn.pairs[0].unmeasured_poses === 1 &&
      tfFail[0]?.motion_opened.status === 'PASS' && tfFail[0].standing.reason === TURN_STANDING_MOTION_READ_REASON &&
      tfFail[1]?.motion_opened.status === 'FAIL' && tfFail[1].standing.reason === TURN_STANDING_MOTION_READ_REASON &&
      tfFail[2]?.motion_opened.status === 'SKIP' && tfFail[2].standing.reason === TURN_STANDING_NO_ORACLE_REASON &&
      mixedTurnSkip.reading.turn?.pairs[0].motion_opened.status === 'SKIP' &&
      mixedTurnSkip.reading.turn.pairs[0].standing.reason === TURN_STANDING_NO_ORACLE_REASON &&
      mixedTurnSkip.reading.turn.pairs[0].read_poses === 1 &&
      mixedTurnSkip.reading.turn.pairs[0].unmeasured_poses === 1 &&
      tfSkip[0]?.motion_opened.status === 'PASS' && tfSkip[0].standing.reason === TURN_STANDING_MOTION_READ_REASON &&
      tfSkip[1]?.motion_opened.status === 'SKIP' && tfSkip[1].standing.reason === TURN_STANDING_NO_ORACLE_REASON &&
      turnAmbiguousClean.reading.status === 'PASS' && turnAmbiguousClean.reading.turn?.status === 'PASS' &&
      turnAmbiguousClean.reading.turn.unmeasured.length === 0 &&
      turnAmbiguousClean.reading.turn.pairs[0].read_poses === 2 &&
      turnAmbiguousClean.reading.turn.pairs[0].frames.every(f => f.standing.unread_corridors === undefined && f.standing.unread_cells === undefined) &&
      turnAmbiguousPlanted.reading.turn?.status === 'FAIL' &&
      turnAmbiguousPlanted.reading.turn.unmeasured.some(u => u.reason.includes('ambiguous half-alpha owners')) &&
      turnAmbiguousPlanted.reading.turn.pairs[0].frames.every(f => f.standing.unread_corridors?.length === 4 && f.standing.unread_cells === 8),
    JSON.stringify({
      fail_poses: tfFail.map(f => [f.pose, f.motion_opened.status, f.standing.reason]),
      skip_poses: tfSkip.map(f => [f.pose, f.motion_opened.status, f.standing.reason]),
      ambiguous_clean: turnBrief(turnAmbiguousClean.reading.turn),
      ambiguous_planted: turnBrief(turnAmbiguousPlanted.reading.turn),
    }));
}

/** Issue #1415: a 4-column x 4-row gap (world x 4..8, y 0..4 = 16 gap cells) between a (x 0..4) and b (x 8..12)
 * over rear (-1..-1, 16x6, REAR [224,232,240]), with an optional later part drawn in front of both pair members
 * over the right half of the gap (world x 6..8, y 0..4 = 2 columns x 4 rows = 8 covered cells; left half x 4..6,
 * y 0..4 = 8 uncovered cells). The occluder uses REAR [224,232,240] so over covered cells the full render's
 * white-flattened RGB remains [224,232,240], differing from the closed-gap recomposite FRONT [24,48,72] by
 * max(|224-24|,|232-48|,|240-72|) = 200 > T = 0, and straight rear RGB differs from both endpoints A/B FRONT by
 * 200 > T = 0. Thus only `surviving.delete(k)` at alpha === 255 excludes the 8 covered cells from `geometric_px`,
 * `raw_px` and `px`. */
export function behindPartialLaterOccluderFixture(occluderAlpha?: number): BehindSeamFixture {
  const rear = rectangle('rear', -1, -1, 16, 6);
  const a = rectangle('a', 0, 0, 4, 4), b = rectangle('b', 8, 0, 4, 4);
  const pages = new Map([['rear', plate(16, 6, REAR)], ['a', plate(4, 4, FRONT)], ['b', plate(4, 4, FRONT)]]);
  const later: Piece[] = [];
  if (occluderAlpha !== undefined) {
    later.push(rectangle('occluder', 6, 0, 2, 4));
    pages.set('occluder', plate(2, 4, REAR, occluderAlpha));
  }
  const setup = [rear, a, b, ...later];
  return fixture(pages, setup, [setup, setup, setup]);
}

export function runBehindLaterOpaqueArtChecks(say: Say): void {
  // Hand derivation from behindPartialLaterOccluderFixture:
  // - Gap between a (x 0..4, y 0..4) and b (x 8..12, y 0..4): 4 columns (x = 4..8, centres 4.5, 5.5, 6.5, 7.5)
  //   x 4 rows (y = 0..4, centres 3.5, 2.5, 1.5, 0.5) = 16 gap cells; boundary_cells = 8 (x = 3.5 and x = 8.5 x 4 rows).
  // - Later occluder covers the right 2 gap columns (x = 6..8, centres 6.5, 7.5) x 4 rows = 8 covered cells,
  //   leaving the left 2 gap columns (x = 4..6, centres 4.5, 5.5) x 4 rows = 8 uncovered cells.
  // - Without the occluder: all 4 x 4 = 16 gap cells survive with rear_weight = 1 -> geometric_px = 16, raw_px = 16,
  //   px = 16, box = [4, 0, 8, 4], max_spatial_run_cells = 4 (4 columns per row and 4 rows per column), 16 samples.
  // - With the opaque occluder (alpha = 255, keep = 0): `if (alpha === 255) surviving.delete(k)` removes the 8 covered
  //   cells from `surviving` before the standing loop increments `geometric_px`, so the rule changes `geometric_px`
  //   (16 -> 8) and consequently `raw_px` (16 -> 8), `px` (16 -> 8) and `samples.length` (16 -> 8), with box [4, 0, 6, 4],
  //   max_spatial_run_cells = 4 (vertical run of 4 rows on each uncovered column), and no setup `unmeasured[]` underflow row.
  const withoutOccluder = measured(behindPartialLaterOccluderFixture());
  const withOpaqueOccluder = measured(behindPartialLaterOccluderFixture(255));
  const sWithout = withoutOccluder.pair.setup!.standing;
  const sOpaque = withOpaqueOccluder.pair.setup!.standing;
  say('BHO01_LATER_OPAQUE_PART_OVER_PARTIAL_GAP_REMOVES_COVERED_CELLS_FROM_GEOMETRIC_AND_COUNTED_PX',
    sWithout.status === 'FAIL' && sWithout.boundary_cells === 8 &&
      sWithout.geometric_px === 16 && sWithout.raw_px === 16 && sWithout.px === 16 &&
      equal(sWithout.box, [4, 0, 8, 4]) && sWithout.max_spatial_run_cells === 4 &&
      sWithout.samples.length === 16 &&
      sWithout.samples.every(sample => sample.rear_weight === 1 && equal(sample.rear_rgb, REAR) &&
        equal(sample.distances, [200, 200]) && sample.counted) &&
      !withoutOccluder.reading.unmeasured.some(u => u.frame === 'setup') &&
      sOpaque.status === 'FAIL' && sOpaque.boundary_cells === 8 &&
      sOpaque.geometric_px === 8 && sOpaque.raw_px === 8 && sOpaque.px === 8 &&
      equal(sOpaque.box, [4, 0, 6, 4]) && sOpaque.max_spatial_run_cells === 4 &&
      sOpaque.samples.length === 8 &&
      sOpaque.samples.every(sample => (sample.x === 4.5 || sample.x === 5.5) &&
        sample.rear_weight === 1 && equal(sample.rear_rgb, REAR) &&
        equal(sample.distances, [200, 200]) && sample.counted) &&
      !withOpaqueOccluder.reading.unmeasured.some(u => u.frame === 'setup') &&
      withOpaqueOccluder.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object === 'pair "a|b" setup standing' && p.detail.includes('setup (8 cells)')),
    brief(withoutOccluder, withOpaqueOccluder));

  // Half-alpha variant (alpha = 128, a = 128/255, keep = 1 - 128/255 = 127/255):
  // - Alpha 128 !== 255 so none of the 8 covered cells (x = 6.5, 7.5 x 4 rows) is removed from `surviving`.
  // - On the 8 covered cells, `rear.alpha[k]` and `weights.get(k).get('rear')` are scaled by `keep = 127/255`,
  //   leaving `rear_weight = 127/255` and straight `rear_rgb = [224, 232, 240]` (distance 200 to both endpoints and
  //   to the closed-gap recomposite). On the 8 uncovered cells (x = 4.5, 5.5 x 4 rows), `rear_weight = 1`.
  // - All 16 gap cells remain in `surviving` and count: geometric_px = 16, raw_px = 16, px = 16, box = [4, 0, 8, 4].
  const withHalfOccluder = measured(behindPartialLaterOccluderFixture(128));
  const sHalf = withHalfOccluder.pair.setup!.standing;
  const uncoveredSamples = sHalf.samples.filter(sample => sample.x === 4.5 || sample.x === 5.5);
  const coveredSamples = sHalf.samples.filter(sample => sample.x === 6.5 || sample.x === 7.5);
  say('BHO02_LATER_HALF_ALPHA_PART_OVER_PARTIAL_GAP_KEEPS_ALL_CELLS_AND_SCALES_COVERED_REAR_WEIGHT',
    sHalf.status === 'FAIL' && sHalf.boundary_cells === 8 &&
      sHalf.geometric_px === 16 && sHalf.raw_px === 16 && sHalf.px === 16 &&
      equal(sHalf.box, [4, 0, 8, 4]) && sHalf.max_spatial_run_cells === 4 &&
      sHalf.samples.length === 16 && uncoveredSamples.length === 8 && coveredSamples.length === 8 &&
      uncoveredSamples.every(sample => sample.rear_weight === 1 && equal(sample.rear_rgb, REAR) &&
        equal(sample.distances, [200, 200]) && sample.counted &&
        sample.contributors.length === 1 && sample.contributors[0].slot === 'rear' && sample.contributors[0].weight === 1) &&
      coveredSamples.every(sample => Math.abs(sample.rear_weight - 127 / 255) <= Number.EPSILON &&
        equal(sample.rear_rgb, REAR) && equal(sample.distances, [200, 200]) && sample.counted &&
        sample.contributors.length === 1 && sample.contributors[0].slot === 'rear' &&
        Math.abs(sample.contributors[0].weight - 127 / 255) <= Number.EPSILON) &&
      !withHalfOccluder.reading.unmeasured.some(u => u.frame === 'setup') &&
      withHalfOccluder.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object === 'pair "a|b" setup standing' && p.detail.includes('setup (16 cells)')),
    brief(withHalfOccluder));
}
