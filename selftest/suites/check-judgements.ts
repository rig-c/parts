import { counter } from '../support.ts';
import {   mkdirSync, readFileSync,  writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
   barsNotMet,   DEFAULT_PACK_MODE, GEOMETRY_FILE,
       type RigcRunner, rigcRunnerAt, runCheck,
    STRESS_RIGID, STRESS_TURNS, TIP_RATIO_FLOOR, TIP_TRAVEL_FLOOR, hangBone,
  carrierExcitation, type IdleGeometry, TIP_INSTRUMENT, TIP_REST_RATIO_CEILING, } from '../../src/check.ts';
import {
  blinkTracks, type BoneWorld, chainFigures, chainToward,  halfTravels,   } from '../../src/instruments.ts';
import { bindChains } from '../../src/check-judgements-chains.ts';
import {  type MotionKey,  } from '../../src/motion.ts';
import { OPAQUE_ALPHA_ABOVE } from '../../src/layers.ts';
import {  readParts, serializeParts } from '../../src/parts.ts';
import { encodePngBytes,  readPng } from '../../src/raster/index.ts';
import {
  PRINTED_LINE_LIMIT,     clothBuild, failLine,
  lineStatus, onlyFailedCheckBar, readJsonFile,  runCli, spawnRigc, suiteRigc, writeCheckRig,
} from '../../selftest.ts';

import { runBreathJudgementControls } from './check-judgements-breath.ts';
import { runTipUnmeasuredJudgementControls } from './check-judgements-tip-unmeasured.ts';
import { runTipGeometryJudgementControls } from './check-judgements-tip-geometry.ts';
import { runStillAndBlinkJudgementControls } from './check-judgements-still-blink.ts';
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

  runBreathJudgementControls(judged, say);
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


  runTipUnmeasuredJudgementControls(dir, live1308, underGrid, overGrid, stiffGrid, incompleteGridRow1308, incompleteGridReport1308, translatedRow, say);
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

  runTipGeometryJudgementControls(say);
  runStillAndBlinkJudgementControls(dir, judged, slide, say);
  // RECOMPOSITE_HOLES (issue #25): a parts.json that records a large hole must be reported, and must not fail a rig that is otherwise green.
}

export { runCheckJudgementCases };
