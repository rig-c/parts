import { bindCharacterScope } from '../../src/check-composed-scope.ts';
import { BOUNDARY_COLOUR_LINE, UNDECLARED_BOUNDARY_COLOUR_REASON } from '../../src/boundarycolour.ts';
import { BEHIND_SEAM_LINE, UNDECLARED_BEHIND_SEAM_REASON } from '../../src/behindseams.ts';
import { counter } from '../support.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import { projector, renderFrame, type Mesh as SwayMesh } from '@rig-c/core/render-shared';
import { Plate } from '@rig-c/core/plate';
import { finishVisibleSway, requireVisibleSwayModel, requireVisibleSwayThreshold, resolveVisibleSwaySubject,
  visibleSwayCentroidDelta, type ResolvedComposedCharacter, requirementsNotPass, edgeBonesText,
  GEOMETRY_FILE, readFrameSet,
} from '../../src/check.ts';
import { tipRootBands } from '../../src/instruments.ts';
import { readRequirements, REQUIREMENT_KINDS, REQUIREMENTS_SPEC } from '../../src/requirements.ts';
import { COMPOSED_HAND_X, COMPOSED_SHOULDER, writeComposedRig, DRIVER_AT, DRIVER_SLIDE, FAR_ABOVE, LOWER_LEN,
  LURE_ANGLE, OVERREACH_FROM, OVERREACH_TO, POINTER_LEN, REACH_FROM, REACH_TO, REQ_FPS, RIDE_MIX,
  RIDER_AT, SHOULDER, stageOf, SWING_BROKEN, SWING_PEAK, UPPER_LEN, VANE_AT, VANE_MIX, writeReqRig,
  writeRequirements,
} from '../../fixtures/reqrig.ts';
import { PartsError } from '../../src/errors.ts';
import { constraintConfig, rigParts, SCENE_TARGET } from '../../fixtures/rig.ts';
import { checkOutcomeFaults, checkRequirementStatuses, failLine, failedCheckBars, readJsonFile, runCli,
  writeCheckRig, writeRigFixture,
} from '../../selftest.ts';
import { listing } from './check-shared.ts';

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
  const { prefixCharacterParts } = bindCharacterScope('root', () => []);
  const manifest = rigParts();
  const [cloth] = manifest.parts;
  const malformed: [string, unknown[], string][] = [
    ['inherited name', [Object.create(cloth)], 'PARTS_FIELD_TYPE'],
    ['missing record', [null], 'PARTS_FIELD_TYPE'],
    ['sparse records', Array(1).concat(cloth), 'PARTS_FIELD_TYPE'],
    ['NaN origin', [{ ...cloth, x: NaN }], 'PARTS_FIELD_TYPE'],
    ['negative infinity', [{ ...cloth, y: -Infinity }], 'PARTS_FIELD_TYPE'],
    ['infinite width', [{ ...cloth, w: Infinity }], 'PARTS_FIELD_TYPE'],
    ['overflow', [{ ...cloth, h: JSON.parse('1e999') }], 'PARTS_FIELD_TYPE'],
    ['string height', [{ ...cloth, h: '4' }], 'PARTS_FIELD_TYPE'],
    ['missing width', [{ ...cloth, w: undefined }], 'PARTS_FIELD_TYPE'],
    ['empty box', [{ ...cloth, w: 0 }], 'PARTS_BOX_INSIDE_RIG'],
    ['outside rig', [{ ...cloth, x: Number.MAX_VALUE }], 'PARTS_BOX_INSIDE_RIG'],
    ['duplicate', [cloth, cloth], 'PARTS_NAME_UNIQUE'],
  ];
  const missed: string[] = [];
  for (const [label, records, code] of malformed) {
    const bad = { ...manifest, parts: records as typeof manifest.parts };
    const subject = { ...inp, composedCharacters: [{ ...chars[0], parts: bad }] };
    if (!refused(() => resolveVisibleSwaySubject(subject, { ...request, character: 'left' }, []), 'CHECK_VISIBLE_SWAY_SUBJECT')) missed.push('sway ' + label);
    if (!refused(() => prefixCharacterParts(bad, 'left', rig), code)) missed.push('prefix ' + label);
  }
  const inherited = { ...rig, skins: { default: Object.create(rig.skins.default) } };
  const good = prefixCharacterParts(manifest, 'left', rig);
  say('VS1827_MANIFEST_BOXES_BEFORE_PROJECTION', left.slot === 'left:sleeve' && missed.length === 0
    && good.parts[0].name === 'left:cloth' && good.parts[0].w === cloth.w
    && refused(() => resolveVisibleSwaySubject({ ...inp, rig: inherited }, { ...request, character: 'left' }, []), 'CHECK_VISIBLE_SWAY_SUBJECT'),
    JSON.stringify({ prefixed: good.parts[0].name, missed }), 'both readers require dense, distinct named records with non-empty boxes inside the rig');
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

export { runRequirementCases, runVisibleSwayCases };
