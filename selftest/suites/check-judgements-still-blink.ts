/** STILL_REGIONS_DARK and BLINK_NO_HOLE judgement controls (CK40–CK45, CK92–CK96, CK12, CK1304). */
import { counter } from '../support.ts';
import { cpSync, existsSync,  readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {  checkStage,  } from '../../src/build.ts';
import { CHECK_PARTS,  checkPartRaster,  } from '../../fixtures/checkrig.ts';
import {
  attachmentPoses,  BLINK_ANIMATION,   GEOMETRY_FILE,
  headBoneOf, readBoneTrack, readCheckInputs, readFrameSet, readGeometry, type RigcRunner,    STILL_INSTRUMENT, stillLine,       } from '../../src/check.ts';
import {
       stillReading, stillTolerance, STILL_ROUNDINGS, ulpOf,
} from '../../src/instruments.ts';
import { placedArt } from '../../src/requirements.ts';
import { IDLE_FPS,  type MotionSpec } from '../../src/motion.ts';
import { ART_ALPHA } from '../../src/mesh.ts';
import { type PartsFile, readParts, serializeParts } from '../../src/parts.ts';
import { rigJsonText } from '../../src/rig.ts';
import {
        failLine,
  lineStatus, onlyFailedCheckBar, readJsonFile, refusals, runCli, spawnRigc, suiteRigc, writeCheckRig,
} from '../../selftest.ts';
import { checkFixtureLine } from './check-fixture-line.ts';


type CheckSay = ReturnType<typeof counter>['say'];
type Judged = (label: string, opts: Parameters<typeof writeCheckRig>[1]) => { status: number; out: string; fig: Record<string, unknown> | null };

export function runStillAndBlinkJudgementControls(
  dir: string,
  judged: Judged,
  slide: { status: number; out: string; fig: Record<string, unknown> | null },
  say: CheckSay,
): void {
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

}
