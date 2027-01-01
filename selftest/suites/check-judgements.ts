import { counter } from '../support.ts';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { writeHybridFixture } from '../../fixtures/hybrid_limb.ts';
import { assembleStage, checkStage, readRigInputs } from '../../src/build.ts';
import { CHECK_PARTS, CHECK_RIG, checkPartRaster, IDLE_PEAK } from '../../fixtures/checkrig.ts';
import {
  attachmentPoses, barsNotMet, BLINK_ANIMATION, BREATH_TORSO_MEAN_FLOOR, DEFAULT_PACK_MODE, GEOMETRY_FILE,
  headBoneOf, readBoneTrack, readCheckInputs, readFrameSet, readGeometry, type RigcRunner, rigcRunnerAt, runCheck,
  STILL_INSTRUMENT, stillLine, STRESS_RIGID, STRESS_TURNS, TIP_RATIO_FLOOR, TIP_TRAVEL_FLOOR, hangBone,
  carrierExcitation, type IdleGeometry, TIP_INSTRUMENT, TIP_REST_RATIO_CEILING, type TipUnmeasuredReason,
} from '../../src/check.ts';
import {
  blinkTracks, type BoneWorld, chainFigures, chainToward, crossingOf, halfTravels, stillReading, stillTolerance, STILL_ROUNDINGS, ulpOf,
} from '../../src/instruments.ts';
import { bindChains } from '../../src/check-judgements-chains.ts';
import { placedArt } from '../../src/requirements.ts';
import { IDLE_FPS, type MotionKey, type MotionSpec } from '../../src/motion.ts';
import { cropToSpineY } from '../../src/coords.ts';
import { ART_ALPHA } from '../../src/mesh.ts';
import { OPAQUE_ALPHA_ABOVE } from '../../src/layers.ts';
import { type PartsFile, readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes, newRaster, readPng } from '../../src/raster/index.ts';
import { rigJsonText } from '../../src/rig.ts';
import {
  PRINTED_LINE_LIMIT, buildRig, checkBarIs, checkBarOutcomes, checkOutcomeFaults, clothBuild, failLine,
  lineStatus, onlyFailedCheckBar, readJsonFile, refusals, runCli, spawnRigc, suiteRigc, writeCheckRig,
} from '../../selftest.ts';
import { checkFixtureLine } from './check-fixture-line.ts';

function runOffChainIndexControl(say: ReturnType<typeof counter>['say']): void {
  const { offChainClause } = bindChains({
    chainFigures, chainToward, halfTravels,
    chainsCarrying: () => ({ found: [['chain', 'link']], bound: new Set<string>() }),
  });
  const bones = [
    { name: 'chain' }, { name: 'link', parent: 'chain' }, { name: 'leaf', parent: 'link' },
    { name: 'outside' }, { name: 'cycle-a', parent: 'cycle-b' }, { name: 'cycle-b', parent: 'cycle-a' },
  ];
  const weights = [
    [{ bone: 'leaf', weight: 0.25 }, { bone: 'outside', weight: 0.125 }, { bone: 'outside', weight: 0.5 }],
    [{ bone: 'leaf', weight: 0.75 }, { bone: 'cycle-a', weight: 0.125 }, { bone: 'outside', weight: 0 }],
    null,
    [{ bone: 'outside', weight: 0.375 }, { bone: 'cycle-a', weight: -1 }, { bone: 'bad', weight: 'invalid' }],
  ];
  const skins = { default: { cloth: { cloth: { weights } } } };
  const inherited = offChainClause({ bones, skins }, {}, 'cloth');
  const moved = bones.map((b) => b.name === 'leaf' ? { ...b, parent: 'outside' } : b);
  const detached = offChainClause({ bones: moved, skins }, {}, 'cloth');
  const outside = '"outside" (3 of 4 vertices, largest weight 0.5), "cycle-a" (1 of 4 vertices, largest weight 0.125)';
  const clause = (list: string): string =>
    `it is weighted off the chain to ${list} — drop the segment on each of those bones in \`meshes.cloth.segments\`, or grow the chain's amplitudes toward the tip`;
  say('CK1874_OFF_CHAIN_MEMBERSHIP_FOLLOWS_ANCESTRY_FOR_EACH_PART_READ',
    inherited === clause(outside) && detached === clause(`"leaf" (2 of 4 vertices, largest weight 0.75), ${outside}`),
    JSON.stringify({ inherited, detached }),
    'reused influences preserve count and order, and moving a leaf off its carrying chain changes the next read (issue #1874)');
}

function runCheckJudgementCases(dir: string, say: ReturnType<typeof counter>['say']): void {
  runOffChainIndexControl(say);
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
  const sample1870 = geometry1308();
  const noise1870 = { name: 'other', a: 0, b: 0, c: 0, d: 0, worldX: 0, worldY: 0 };
  const frames1870 = (name: string): IdleGeometry => ({
    ...sample1870, frameBones: [
      sample1870.frameBones[0],
      [...pose1308({ chest: { worldY: 2 } }), noise1870, { ...noise1870, name }],
      sample1870.frameBones[2],
    ],
  });
  const clutter1870 = carrierExcitation(ctlLayer, frames1870('other'), 'chest');
  const duplicateCarrier1870 = carrierExcitation(ctlLayer, frames1870('chest'), 'chest');
  say('CK1870_EXCITATION_REQUIRES_EXACTLY_ONE_MATCH_PER_FRAME_1870CHECKS',
    clutter1870?.driver === 'chest' && duplicateCarrier1870 === null,
    `unrelated duplicate: ${JSON.stringify(clutter1870)}; duplicate carrier: ${JSON.stringify(duplicateCarrier1870)}`,
    'a repeated unrelated row leaves the carrier measurement readable; a second row with the carrier name makes the sampled frame ambiguous');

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

  const stage1858 = { x: 0, y: 0, width: 2, height: 2 };
  const art1858 = { ...stage1858, data: new Uint8Array(4).fill(1) };
  const rest1858 = [0, 0, 2, 0, 2, 2, 0, 2];
  const quad1858 = { rest: rest1858, posed: rest1858, triangles: [0, 1, 2, 2, 3, 0] };
  const triangle1858 = { ...quad1858, triangles: [0, 1, 2] };
  const still1858 = stillReading(art1858, stage1858, [quad1858, triangle1858], [null, null]);
  const wide1858 = { ...quad1858, posed: [0, 0, 2 ** 54, 0, 2 ** 54, 2, 0, 2] };
  const cross1858 = crossingOf(art1858, stage1858, [wide1858], [null], art1858);
  say(
    'CK1858_TRAVEL_CUTS_EACH_TOPOLOGY_AND_ONLY_VISITS_PIXELS_IN_THE_CROSSING_REGION',
    still1858.max === 0 && still1858.sumSq === 0 && still1858.weight === 6 && cross1858?.area === 4 && cross1858.frame === 0,
    JSON.stringify({ still: still1858, crossing: cross1858 }),
    'the unmoved quad contributes four square pixels and its half contributes two even when they share rest vertices; the widened quad covers the whole four-pixel region',
  );
  const invalid1858: Array<[string, () => unknown]> = [
    ['frames[0].posed[0]', () => stillReading(art1858, stage1858, [{ ...quad1858, posed: [NaN, ...rest1858.slice(1)] }], [null])],
    ['frames[0]', () => stillReading(art1858, stage1858, [{ ...quad1858, posed: rest1858.map((v, i) => i % 2 === 0 ? v + 1e155 : v) }], [null])],
    ['frames[0]', () => stillReading(art1858, stage1858, new Array<typeof quad1858>(1), [null])],
    ['frames[0].triangles[2]', () => halfTravels(art1858, { x: 0, y: 0, w: 2, h: 2 }, stage1858, [{ ...quad1858, triangles: [0, 1, 4] }])],
    ['maps[0]', () => stillReading(art1858, stage1858, [quad1858], [])],
    ['maps[0]', () => crossingOf(art1858, stage1858, [quad1858], [{ a: 1, b: 0, c: 0, d: 0, worldX: 0, worldY: 0 }], art1858)],
  ];
  const refused1858 = invalid1858.map(([at, run]) => ({ at, problems: refusals(run)?.problems }));
  say(
    'CK1858_TRAVEL_REFUSES_INVALID_FRAME_GEOMETRY_WITH_THE_BAD_INPUT_ADDRESS',
    refused1858.every(({ at, problems }) => problems?.length === 1 && problems[0].code === 'CHECK_GEOMETRY_FILE' && problems[0].object === at),
    JSON.stringify(refused1858),
    'non-finite readings, missing mesh coordinates or indices, and unavailable inverse maps cannot serve as travel evidence',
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

export { runCheckJudgementCases };
