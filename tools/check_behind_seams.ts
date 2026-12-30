/** #1314: analytic block fixtures; all sampling belongs to core's rasterizer. */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { Plate } from '@rig-c/core/plate';
import {
  BEHIND_SEAM_LINE,
  BEHIND_SEAM_CODE,
  BEHIND_SEAM_UNMEASURED_CODE,
  IDLE_STANDING_MOTION_READ_REASON,
  TURN_STANDING_MOTION_READ_REASON,
  behindSeamsProblems,
  BEHIND_SAMPLE_CAP,
  evenlySpaced,
  standingWorse,
  behindTurnPlan,
  behindTurnAnimations,
  behindTurnAnimationName,
  type BehindSeams,
  type BehindSeamsFramesInput,
  type BehindSeamsCount,
  type BehindSeamsMeasured,
} from '../src/behindseams.ts';
import { type RigcRunner } from '../src/check.ts';
import { PartsError, type Problem } from '../src/errors.ts';
import { readRequirements } from '../src/requirements.ts';
import { checkStage } from '../src/build.ts';
import { cropToSpineY } from '../src/coords.ts';
import { CHECK_ROW_FAMILY, serializeCheckRows } from '../src/checkrow.ts';
import { serializeParts } from '../src/parts.ts';
import { writePng } from '../src/raster/png.ts';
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
  runBehindSeamFixtureChecks,
  asFrame,
  stockOf,
  inputOf,
  measured,
  equal,
  summary,
  writeBehindSeamCheckRig,
  turnBrief,
  behindNeitherFixture,
  behindBothFixture,
} from './check_behind_seams_fixtures.ts';
import { runBehindSeamPrimitiveChecks } from './check_behind_seams_primitives.ts';
import { runBehindRecompositeChecks, runBehindLaterOpaqueArtChecks } from './check_behind_seams_recomposite.ts';
import { runBehindContactChecks } from './check_behind_seams_contact.ts';
export {
  type BehindSeamFixture,
  behindMotionFixture,
  type StandingFixtureOptions,
  behindStandingFixture,
  behindCrossFixture,
  behindOrderFixture,
  behindNoSupportFixture,
  behindFixtureSamples,
  behindFixtureGrid,
  runBehindSeamFixtureChecks,
  writeBehindSeamCheckRig,
} from './check_behind_seams_fixtures.ts';
export { behindPartialLaterOccluderFixture, runBehindLaterOpaqueArtChecks } from './check_behind_seams_recomposite.ts';
export { runBehindContactChecks } from './check_behind_seams_contact.ts';

function runBehindSeamRequirementChecks(dir: string, say: Say): void {
  const write = (name: string, value?: unknown): string => {
    const path = join(dir, name + '.json');
    writeFileSync(path, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [],
      ...(value === undefined ? {} : { behind_seams: value }) }) + '\n');
    return path;
  };
  const declaration: BehindSeams = { threshold: 10, allowance: 12, turn: true, pairs: [{ part: 'a', neighbour: 'b', threshold: 11, allowance: 4 }] };
  const read = readRequirements(write('declared', declaration));
  const again = readRequirements(write('roundtrip', read.behind_seams));
  say('BHS27_REAL_REQUIREMENTS_READER_PRESERVES_OPTIONAL_BLOCK_AND_OVERRIDES',
    readRequirements(write('absent')).behind_seams === undefined && equal(read.behind_seams, declaration) &&
      equal(again.behind_seams, declaration) && equal(readRequirements(write('missing-t', {})).behind_seams, {}),
    JSON.stringify({ present: read.behind_seams, roundtrip: again.behind_seams }));
  const invalid: Array<{ label: string; value: unknown }> = [
    { label: 'null', value: null }, { label: 'number', value: 1 }, { label: 'array', value: [] },
    ...[false, 0, {}, { yaw: [-15, 15] }].map(turn => ({ label: 'turn-' + JSON.stringify(turn), value: { turn } })),
    ...[-1, 256, 0.5, '10'].map(threshold => ({ label: 'threshold-' + String(threshold), value: { threshold } })),
    ...[-1, 0.5, Number.MAX_SAFE_INTEGER + 1, '4'].map(allowance => ({ label: 'allowance-' + String(allowance), value: { allowance } })),
    { label: 'unknown', value: { threshold: 0, surprise: 1 } }, { label: 'pairs-object', value: { pairs: {} } },
    { label: 'pairs-null', value: { pairs: null } }, { label: 'pair-null', value: { pairs: [null] } },
    { label: 'missing-names', value: { pairs: [{}] } }, { label: 'empty-name', value: { pairs: [{ part: '', neighbour: 'b' }] } },
    { label: 'same-name', value: { pairs: [{ part: 'a', neighbour: 'a' }] } },
    { label: 'pair-t', value: { pairs: [{ part: 'a', neighbour: 'b', threshold: 256 }] } },
    { label: 'pair-allowance', value: { pairs: [{ part: 'a', neighbour: 'b', allowance: -1 }] } },
    { label: 'pair-unknown', value: { pairs: [{ part: 'a', neighbour: 'b', surprise: 1 }] } },
    { label: 'duplicate-reversed', value: { pairs: [{ part: 'a', neighbour: 'b' }, { part: 'b', neighbour: 'a' }] } },
  ];
  for (const row of invalid) {
    const direct = behindSeamsProblems(row.value, 'behind_seams');
    let problems: readonly Problem[] = [];
    try { readRequirements(write('invalid-' + row.label, row.value)); }
    catch (error) { if (!(error instanceof PartsError)) throw error; problems = error.problems; }
    say(`BHS28_INVALID_BLOCK_REFUSED_THROUGH_ACTUAL_REQUIREMENTS_READER[${row.label}]`,
      direct.length > 0 && direct.every(problem => problem.code === 'REQUIREMENTS_FIELD') &&
        problems.some(problem => problem.code === 'REQUIREMENTS_FIELD' && problem.object.includes('behind_seams')),
      JSON.stringify({ direct, problems }));
  }
  for (const threshold of [0, 255]) {
    const value = { threshold, allowance: 0, pairs: [{ part: 'a', neighbour: 'b', threshold, allowance: 0 }] };
    say(`BHS29_AUTHORED_BOUNDARY_VALUES_AND_ZERO_ALLOWANCE_LOAD[${threshold}]`,
      behindSeamsProblems(value, 'behind_seams').length === 0 && equal(readRequirements(write('valid-' + threshold, value)).behind_seams, value), JSON.stringify(value));
  }
}

/** Fixed endpoints and full corners, stated before any detector call. */
export function runBehindTurnPrimitiveChecks(say: Say): void {
  const rig = {
    bones: ['yaw_dial', 'pitch_dial', 'torso_control'].map(name => ({ name, rotation: 0 })),
    constraints: [['yaw', 'turn', 'yaw_dial', 15], ['pitch', 'tilt', 'pitch_dial', 12], ['torso', 'body_turn', 'torso_control', 10]].map(([name, animation, bone, band]) =>
      ({ type: 'slider', name, animation, bone, property: 'rotate', local: true, from: -Number(band), max: Number(band) })),
  };
  const plan = behindTurnPlan(rig);
  const expected = [
    [-15, 0, 0], [15, 0, 0], [0, -12, 0], [0, 12, 0], [0, 0, -10], [0, 0, 10],
    [-15, -12, -10], [-15, -12, 10], [-15, 12, -10], [-15, 12, 10],
    [15, -12, -10], [15, -12, 10], [15, 12, -10], [15, 12, 10],
  ];
  say('BHS51_TURN_PLAN_IS_DECLARED_ENDPOINTS_AND_FULL_CORNERS',
    plan.reason === undefined && equal(plan.poses.map(p => Object.values(p.values)), expected) && new Set(plan.poses.map(p => p.name)).size === 14 &&
      behindTurnPlan({ ...rig, constraints: rig.constraints.slice(0, 1) }).poses.length === 2,
    JSON.stringify({ poses: plan.poses, oneDial: behindTurnPlan({ ...rig, constraints: rig.constraints.slice(0, 1) }).poses }));
  const legacy = behindTurnPlan({ bones: [{ name: 'turn', x: 0 }] });
  const invalid = behindTurnPlan({ ...rig, constraints: [{ ...rig.constraints[0], max: undefined }] });
  say('BHS52_TURN_NEVER_INVENTS_MISSING_DIAL_RANGES',
    legacy.poses.length === 0 && legacy.reason?.includes('legacy dial "turn"') === true && invalid.poses.length === 0 && invalid.reason?.includes('finite increasing') === true && behindTurnPlan({}).poses.length === 0,
    JSON.stringify({ legacy, invalid, absent: behindTurnPlan({}) }));
  const moving = behindMotionFixture(), idle = { ...moving, frames: moving.frames.map(() => moving.setup) };
  idle.frames = idle.frames.map((f, index) => ({ ...f, index, time: index / 12 }));
  const native = stockOf(moving);
  // Exactly two declared endpoints. Idle stays closed; the positive endpoint alone opens 12 cells.
  const poses = [{ name: 'yaw_dial=-15', values: { yaw_dial: -15 } }, { name: 'yaw_dial=15', values: { yaw_dial: 15 } }];
  const frames = [moving.frames[0], moving.frames[1]].map((f, index) => ({ ...asFrame(f), index, time: 0 }));
  const turn: NonNullable<BehindSeamsFramesInput['turn']> = { poses, frames, setup: asFrame(moving.setup), rest: moving.rest,
    stock: native.map(s => ({ ...s, frames: 2, drawn: 2, banded: 2, gapCovered: s.gapCovered.map(hit => ({ ...hit, time: 0 })) })) };
  const base = measured(idle), red = measured(idle, { threshold: 0, turn: true }, { turn });
  say('BHS53_TURN_ONLY_SEAM_FAIL_LEAVES_IDLE_AND_SETUP_UNCHANGED',
    base.reading.status === 'PASS' && red.reading.status === 'FAIL' && equal(red.reading.pairs, base.reading.pairs) &&
      red.reading.turn?.pairs[0].motion_opened.status === 'FAIL' && red.reading.turn.pairs[0].motion_opened.max_px === 12 &&
      red.reading.turn.pairs[0].standing.status === 'SKIP' && red.reading.turn.pairs[0].standing.reason === TURN_STANDING_MOTION_READ_REASON &&
      red.reading.turn.pairs[0].standing.max_px === 0 &&
      red.reading.turn.pairs[0].frames.every(f => f.standing.status === 'SKIP' && f.standing.reason === TURN_STANDING_MOTION_READ_REASON &&
        f.standing.px === 0 && f.standing.box === null && f.standing.samples.length === 0 &&
        !Object.hasOwn(f.standing, 'unread_cells') && !Object.hasOwn(f.standing, 'unread_corridors')) &&
      red.reading.turn.pairs[0].sampled_poses === 2 && red.reading.turn.pairs[0].read_poses === 2 &&
      red.reading.turn.pairs[0].frames[1].pose === 'yaw_dial=15' && red.reading.turn.pairs[0].frames[1].motion_opened.px === 12 &&
      red.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object === 'pair "a|b" turn yaw_dial=15 motion_opened') &&
      !red.problems.some(p => p.object.includes('turn') && p.object.endsWith('standing')) &&
      red.reading.turn.limitations === 'independent setup-reset turn endpoints and full range corners only; no sweep, idle motion, temporal spans or alternate skins; standing is not measured on turn poses, and motion_opened is the turn reading' &&
      red.lines.some(l => l.includes('turn yaw_dial=15') && l.includes(`standing SKIP (${TURN_STANDING_MOTION_READ_REASON}), 0 cells`)),
    JSON.stringify({ idle: base.reading.status, turn: turnBrief(red.reading.turn), codes: red.problems.map(p => p.code) }));
  const fixed = { ...turn, frames: frames.map((_, index) => ({ ...asFrame(moving.setup), index, time: 0 })),
    stock: turn.stock!.map(s => ({ ...s, gapCovered: [] })) };
  const green = measured(idle, { threshold: 0, turn: true }, { turn: fixed });
  const allowed = measured(idle, { threshold: 0, allowance: 12, turn: true }, { turn });
  say('BHS54_REPAIRED_TURN_AND_AUTHORED_ALLOWANCE_PASS', green.reading.status === 'PASS' && green.reading.turn?.status === 'PASS' &&
    allowed.reading.status === 'PASS' && allowed.reading.turn?.pairs[0].motion_opened.max_px === 12,
    JSON.stringify({ green: turnBrief(green.reading.turn), allowed: allowed.reading.turn?.status }));
  const dropped = measured(idle, { threshold: 0, turn: true }, { turn: { ...turn, frames: frames.slice(0, 1) } });
  const unread = measured(idle, { threshold: 0, turn: true }, { turn: { ...turn, stock: null } });
  const completeControl = (r: BehindSeamsMeasured): boolean => r.turn?.poses.length === 2 && r.turn.pairs[0]?.frames.length === 2 && r.turn.pairs[0].read_poses === 2;
  say('BHS55_SAMPLE_DROPPING_MUTANT_CANNOT_PASS_THE_CONTROL', completeControl(red.reading) && !completeControl(dropped.reading) &&
    dropped.reading.status === 'FAIL' && (dropped.reading.turn?.pairs[0].unmeasured_poses ?? 0) > 0 && dropped.problems.some(p => p.code === BEHIND_SEAM_UNMEASURED_CODE) &&
    unread.reading.status === 'FAIL' && unread.reading.turn?.pairs[0].motion_opened.status === 'SKIP',
    JSON.stringify({ dropped: turnBrief(dropped.reading.turn), unread: unread.reading.turn?.status, mutantRejected: !completeControl(dropped.reading) }));
  const missing = measured(idle, { threshold: 0, turn: true });
  const optional = measured(idle, { turn: true });
  say('BHS56_OPT_IN_WITH_NO_DIAL_PERSISTS_SKIP_AND_HOLE', missing.reading.turn?.status === 'SKIP' &&
    missing.reading.turn.unmeasured.some(u => u.frame === 'turn' && u.reason.startsWith('HOLE:')) &&
    missing.reading.status === 'FAIL' && missing.problems.some(p => p.code === BEHIND_SEAM_UNMEASURED_CODE) &&
    optional.reading.turn?.status === 'SKIP' && !optional.problems.some(p => p.code === BEHIND_SEAM_UNMEASURED_CODE),
    JSON.stringify({ required: missing.reading.turn, optional: optional.reading.turn }));
  say('BHS57_NO_OPT_IN_IGNORES_TURN_INPUT_BYTE_FOR_BYTE', JSON.stringify(base.reading) === JSON.stringify(measured(idle, { threshold: 0 }, { turn }).reading) &&
    !Object.hasOwn(base.reading, 'turn') && !base.lines.some(l => l.includes(': turn ')), 'No opt-in: identical serialized reading, no turn key or turn console rows.');
  const overrides: BehindSeams = { turn: true, pairs: [{ part: 'a', neighbour: 'b', threshold: 0 }] };
  const pairs = [...inputOf(idle).pairs, { pair: 'a|other', a: 'a', b: 'other', declared: ['explicit'] }];
  const overrideOnly = measured(idle, overrides, { turn: fixed, pairs });
  const overrideRed = measured(idle, overrides, { turn, pairs });
  say('BHS61_OVERRIDE_ONLY_T_DOES_NOT_MAKE_OPTIONAL_PAIR_HOLE_FAIL',
    overrideOnly.reading.turn?.pairs[0].motion_opened.status === 'PASS' &&
    overrideOnly.reading.turn.pairs[1].motion_opened.status === 'SKIP' &&
    overrideOnly.reading.turn.unmeasured.some(u => u.pair === 'a|other' && u.reason.startsWith('HOLE:')) &&
    overrideOnly.reading.turn.status === 'SKIP' && !overrideOnly.problems.some(p => p.code.startsWith('CHECK_BEHIND_PART_SEAMS')) &&
    overrideRed.reading.turn?.status === 'FAIL' && overrideRed.problems.some(p => p.code === BEHIND_SEAM_CODE),
    JSON.stringify({ positive: turnBrief(overrideOnly.reading.turn), problems: overrideOnly.problems, defect: overrideRed.reading.turn?.status }));
  const offsetRig = { bones: [{ name: 'yaw_dial', rotation: 2 }, { name: 'pitch_dial', x: 3 }, { name: 'body_yaw_dial', y: 4 }],
    constraints: ['rotate', 'x', 'y'].map((property, i) => ({ type: 'slider', name: String(i), bone: ['yaw_dial', 'pitch_dial', 'body_yaw_dial'][i], property, local: true, from: -5, max: 5 })) };
  const offsetPlan = behindTurnPlan(offsetRig), animations = behindTurnAnimations(offsetRig);
  say('BHS62_ONE_ANIMATION_PER_POSE_USES_PUBLIC_OFFSET_TIMELINE_SCHEMA',
    Object.keys(animations).length === offsetPlan.poses.length && equal(animations, behindTurnAnimations(offsetRig)) &&
    equal(Object.keys(animations), offsetPlan.poses.map(p => behindTurnAnimationName(p.name))) &&
    behindTurnAnimationName('a,b=1') !== behindTurnAnimationName('a/b=1') &&
    behindTurnAnimationName('\ud800') !== behindTurnAnimationName('\ufffd') &&
    /^[a-zA-Z0-9_]+$/.test(behindTurnAnimationName('a/b=1')) &&
    Object.values(animations).every((a, i) => a.duration === 0 && a.tracks.length === 3 &&
      equal(a.tracks.map(t => t.property), ['rotate', 'translatex', 'translatey']) &&
      a.tracks.every((t, d) => t.keys.length === 1 && t.keys[0].t === 0 && t.keys[0].v[0] + offsetPlan.dials[d].setup === offsetPlan.poses[i].values[t.bone])) &&
    Object.keys(behindTurnAnimations({})).length === 0,
    JSON.stringify({ names: Object.keys(animations), first: Object.values(animations)[0], setup: offsetPlan.dials.map(d => d.setup) }));
}

/** Real emitted slider constraints, consumed by rigc's own existing poser. */
export function writeBehindSeamTurnCheckRig(dir: string, repaired = false): void {
  writeBehindSeamCheckRig(dir, false);
  const rigPath = join(dir, 'rig.json'), motionPath = join(dir, 'motion.json');
  const rig = JSON.parse(readFileSync(rigPath, 'utf8')) as { bones: Array<Record<string, unknown>>; constraints?: Array<Record<string, unknown>> };
  const motion = JSON.parse(readFileSync(motionPath, 'utf8')) as { animations: Record<string, { duration: number; loop: boolean; tracks: Array<Record<string, unknown>> }> };
  motion.animations.idle.tracks = motion.animations.idle.tracks.filter(t => t.bone !== 'carrier_ctl');
  for (const [bone, animation, band] of [['yaw_dial', 'turn', 15], ['pitch_dial', 'tilt', 12], ['body_yaw_dial', 'body_turn', 10]] as const) {
    rig.bones.push({ name: bone, parent: 'root', x: 0, y: 0 });
    (rig.constraints ??= []).push({ type: 'slider', name: bone, bone, property: 'rotate', local: true,
      animation, from: -band, to: 0, scale: 1 / (2 * band), max: band, additive: true, mix: 1 });
    motion.animations[animation] = { duration: 1, loop: false, tracks: [{ bone: 'carrier_ctl', property: 'translatey',
      keys: [{ t: 0, v: [0] }, { t: 0.5, v: [0] }, { t: 1, v: [animation === 'turn' && !repaired ? 4 : 0] }] }] };
  }
  writeFileSync(rigPath, JSON.stringify(rig) + '\n');
  writeFileSync(motionPath, JSON.stringify(motion) + '\n');
}

function runBehindSeamIntegrationChecks(dir: string, say: Say, rigc: RigcRunner): void {
  const input = join(dir, 'input');
  writeBehindSeamCheckRig(input);
  const before = ['rig.json', 'motion.json', 'parts.json'].map(name => readFileSync(join(input, name), 'utf8'));
  const requirement = (name: string, behind?: BehindSeams): string => {
    const path = join(dir, name + '.json');
    writeFileSync(path, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [],
      ...(behind === undefined ? {} : { behind_seams: behind }) }) + '\n');
    return path;
  };
  const run = (name: string, requirements?: string, refuseTurn = false) => {
    const lines: string[] = [], calls: string[] = [];
    const turnBuilds: Array<{ args: string[]; rig: Record<string, unknown>; motion: Record<string, unknown> }> = [];
    const out = join(dir, name);
    const report = checkStage({ rig: input, out, noExtremes: true,
      ...(requirements === undefined ? {} : { requirements }) }, args => {
      calls.push(args[0]);
      if (args[0] === 'build' && args.some(a => a.includes('_behind_seams_turn'))) {
        turnBuilds.push({ args: [...args], rig: JSON.parse(readFileSync(args[args.indexOf('--rig') + 1], 'utf8')) as Record<string, unknown>,
          motion: JSON.parse(readFileSync(args[args.indexOf('--motion') + 1], 'utf8')) as Record<string, unknown> });
        if (refuseTurn) return { status: 1, out: 'FAIL PLANTED_TURN_COPY_GATE: synthetic build refusal' };
      }
      return rigc(args);
    }, 'fixture-rigc', line => lines.push(line));
    const figures = JSON.parse(readFileSync(join(out, 'check.json'), 'utf8')) as Record<string, unknown>;
    return { report, figures, lines, calls, turnBuilds, turnScratchRemoved: !existsSync(join(out, '_behind_seams_turn')) };
  };
  const undeclared = run('undeclared');
  const empty = run('empty-requirements', requirement('empty'));
  const red = run('declared-mutant', requirement('declared', { threshold: 0 }));
  const block = red.figures[BEHIND_SEAM_LINE] as BehindSeamsMeasured | undefined;
  say('BHS40_ACTUAL_CHECK_STAGE_CONNECTS_READER_STOCK_DETECTOR_AND_REQUIRED_FAILURE',
    block?.status === 'FAIL' && block.pairs.some(pair => pair.motion_opened.max_px > 0 &&
      pair.setup?.standing.status === 'FAIL' && pair.setup.standing.px === 12 &&
      pair.setup.standing.geometric_px === 20 && pair.setup.standing.raw_px === 12 &&
      equal(pair.setup.standing.box?.map(v => Math.round(v)), [-4, 40, 2, 42]) &&
      pair.standing.status === 'SKIP' && pair.standing.reason === IDLE_STANDING_MOTION_READ_REASON && pair.standing.max_px === 0) &&
      red.report.behindSeams !== null && equal(red.report.behindSeams, block) && red.figures.PASS === false &&
      red.report.problems.some(problem => problem.code === BEHIND_SEAM_CODE && problem.object === 'pair "back|front" setup standing') &&
      red.report.problems.some(problem => problem.code === BEHIND_SEAM_CODE && problem.object === 'pair "back|front" motion_opened') &&
      red.lines.some(line => line.includes(BEHIND_SEAM_LINE) && line.includes('FAIL')) &&
      red.calls.includes('build') && red.calls.includes('render'),
    JSON.stringify({ reading: block === undefined ? null : summary(block),
      problems: red.report.problems.map(problem => problem.code), calls: red.calls }));
  const legacy = (figures: Record<string, unknown>) => {
    const { requirements: _requirements, [BEHIND_SEAM_LINE]: _behind, ...rest } = figures;
    return rest;
  };
  say('BHS41_NO_DECLARATION_OMITS_BLOCK_AND_PRESERVES_EXISTING_FIGURES',
    !Object.hasOwn(undeclared.figures, BEHIND_SEAM_LINE) && !Object.hasOwn(empty.figures, BEHIND_SEAM_LINE) &&
      equal(legacy(undeclared.figures), legacy(empty.figures)) &&
      !undeclared.report.problems.some(problem => problem.code === BEHIND_SEAM_CODE || problem.code === BEHIND_SEAM_UNMEASURED_CODE) &&
      !empty.report.problems.some(problem => problem.code === BEHIND_SEAM_CODE || problem.code === BEHIND_SEAM_UNMEASURED_CODE),
    JSON.stringify({ absent: !Object.hasOwn(undeclared.figures, BEHIND_SEAM_LINE),
      empty: !Object.hasOwn(empty.figures, BEHIND_SEAM_LINE), legacy_equal: equal(legacy(undeclared.figures), legacy(empty.figures)),
      before: undeclared.report.problems.map(problem => problem.code), after: empty.report.problems.map(problem => problem.code) }));
  say('BHS42_ACTUAL_CHECK_FIXTURE_INPUTS_ARE_NOT_REWRITTEN',
    before.every((bytes, i) => bytes === readFileSync(join(input, ['rig.json', 'motion.json', 'parts.json'][i]), 'utf8')),
    'Generated synthetic rig, motion and part records retained byte for byte through three actual checkStage calls.');
  const missingTurn = run('turn-no-dial', requirement('turn-no-dial', { threshold: 0, turn: true }));
  const missingBlock = missingTurn.figures[BEHIND_SEAM_LINE] as BehindSeamsMeasured;
  say('BHS58_CHECK_JSON_PERSISTS_NO_DIAL_SKIP_AND_REQUIRED_HOLE', missingBlock.turn?.status === 'SKIP' &&
    missingBlock.turn.unmeasured.some(u => u.reason.includes('no declared turn dial')) && missingTurn.figures.PASS === false &&
    missingTurn.report.problems.some(p => p.code === BEHIND_SEAM_UNMEASURED_CODE), JSON.stringify(missingBlock.turn));
  writeBehindSeamTurnCheckRig(input);
  const noOpt = run('turn-no-opt', requirement('turn-no-opt', { threshold: 0 }));
  const turned = run('turn-declared', requirement('turn-opt', { threshold: 0, turn: true }));
  const noOptBlock = noOpt.figures[BEHIND_SEAM_LINE] as BehindSeamsMeasured, turnedBlock = turned.figures[BEHIND_SEAM_LINE] as BehindSeamsMeasured;
  say('BHS59_ACTUAL_TURN_POSER_READS_ALL_ENDPOINTS_AND_CORNERS_WITH_IDLE_UNCHANGED',
    noOptBlock.status === 'PASS' && turnedBlock.status === 'FAIL' && equal(noOptBlock.pairs, turnedBlock.pairs) &&
      turnedBlock.turn?.poses.length === 14 && turnedBlock.turn.pairs[0].frames.length === 14 &&
      turnedBlock.turn.pairs[0].read_poses === 14 &&
      turnedBlock.turn.pairs[0].motion_opened.status === 'FAIL' && turnedBlock.turn.pairs[0].motion_opened.max_px === 22 &&
      turnedBlock.turn.pairs[0].standing.status === 'SKIP' && turnedBlock.turn.pairs[0].standing.reason === TURN_STANDING_MOTION_READ_REASON &&
      turnedBlock.turn.pairs[0].standing.max_px === 0 &&
      turnedBlock.turn.pairs[0].frames.every(f => f.standing.status === 'SKIP' && f.standing.reason === TURN_STANDING_MOTION_READ_REASON &&
        f.standing.px === 0 && f.standing.box === null && f.standing.samples.length === 0) &&
      turned.report.problems.some(p => p.code === BEHIND_SEAM_CODE && p.object.includes('yaw_dial=15') && p.object.endsWith('motion_opened')) &&
      !turned.report.problems.some(p => p.object.includes('turn') && p.object.endsWith('standing')),
    JSON.stringify({ idle: noOptBlock.status, turn: turnBrief(turnedBlock.turn), problems: turned.report.problems }));
  writeBehindSeamTurnCheckRig(input, true);
  const repaired = run('turn-repaired', requirement('turn-fixed', { threshold: 0, turn: true }));
  const repairedBlock = repaired.figures[BEHIND_SEAM_LINE] as BehindSeamsMeasured;
  say('BHS60_ACTUAL_TURN_POSER_REPAIRED_POSITIVE_CONTROL', repairedBlock.status === 'PASS' && repairedBlock.turn?.status === 'PASS' &&
    repairedBlock.turn.pairs[0].read_poses === 14 && repairedBlock.turn.pairs[0].motion_opened.max_px === 0 &&
    repairedBlock.turn.pairs[0].standing.status === 'SKIP' && repairedBlock.turn.pairs[0].standing.reason === TURN_STANDING_MOTION_READ_REASON &&
    repairedBlock.turn.pairs[0].standing.max_px === 0 && !repaired.report.problems.some(p => p.code === BEHIND_SEAM_CODE || p.code === BEHIND_SEAM_UNMEASURED_CODE),
    JSON.stringify({ turn: turnBrief(repairedBlock.turn), problems: repaired.report.problems }));
  const originalRig = JSON.parse(readFileSync(join(input, 'rig.json'), 'utf8')) as Record<string, unknown>;
  const originalMotion = JSON.parse(readFileSync(join(input, 'motion.json'), 'utf8')) as { animations: Record<string, unknown> };
  const copy = repaired.turnBuilds[0];
  const originalConstraints = originalRig.constraints;
  const copiedAnimations = copy?.motion.animations as Record<string, unknown> | undefined;
  say('BHS63_SINGLE_GATED_COPY_PRESERVES_SETUP_SLIDERS_PACK_AND_INPUTS',
    noOpt.turnBuilds.length === 0 && noOpt.turnScratchRemoved && repaired.turnBuilds.length === 1 && repaired.turnScratchRemoved &&
    copy !== undefined && copy.args[copy.args.indexOf('--profile') + 1] === 'rig-play' && copy.args.includes('--pack') &&
    copy.args.includes('--page-edges') && copy.args.includes('--pack-shape') && typeof copy.rig.images === 'string' && isAbsolute(copy.rig.images) &&
    equal({ ...copy.rig, images: originalRig.images }, originalRig) && equal(copy.rig.constraints, originalConstraints) &&
    copiedAnimations !== undefined && Object.entries(originalMotion.animations).every(([name, a]) => equal(copiedAnimations[name], a)) &&
    Object.keys(copiedAnimations).length === Object.keys(originalMotion.animations).length + 14 &&
    repairedBlock.turn!.pairs[0].frames.every(f => f.observed_values !== undefined && equal(Object.keys(f.observed_values), Object.keys(f.values!)) &&
      Object.keys(f.observed_values).every(b => Math.fround(f.observed_values![b]) === Math.fround(f.values![b])) && Object.keys(f.slider_times ?? {}).length === 3),
    JSON.stringify({ noOptBuilds: noOpt.turnBuilds.length, copies: repaired.turnBuilds.length, cleaned: repaired.turnScratchRemoved, args: copy?.args }));
  const refused = run('turn-copy-refused', requirement('turn-refused', { threshold: 0, turn: true }), true);
  const refusedBlock = refused.figures[BEHIND_SEAM_LINE] as BehindSeamsMeasured;
  say('BHS64_TURN_COPY_GATE_REFUSAL_IS_REQUIRED_HOLE_WITH_IDLE_RETAINED',
    refused.turnBuilds.length === 1 && refused.turnScratchRemoved && equal(refusedBlock.pairs, repairedBlock.pairs) &&
    refusedBlock.turn?.status === 'FAIL' && refusedBlock.turn.pairs[0].read_poses === 0 &&
    refusedBlock.turn.unmeasured.some(u => u.reason.includes('gated turn copy build refused') && u.reason.includes('PLANTED_TURN_COPY_GATE')) &&
    refused.report.problems.some(p => p.code === BEHIND_SEAM_UNMEASURED_CODE) && refused.figures.PASS === false &&
    refused.figures.gate_spine_html_green === repaired.figures.gate_spine_html_green,
    JSON.stringify({ turn: turnBrief(refusedBlock.turn), problems: refused.report.problems.map(p => p.code), cleaned: refused.turnScratchRemoved }));
}

/** #1403: two blocks `gap` cells apart over a rear whose red rises 7 per texel column; four rows. */
export function behindWideStandingFixture(gap: number): BehindSeamFixture {
  const a = rectangle('a', 0, 0, 4, 4), b = rectangle('b', 4 + gap, 0, 4, 4);
  const width = 10 + gap, rear = rectangle('rear', -1, -1, width, 6);
  const page = new Plate(width, 6);
  for (let x = 0; x < width; x++) page.rect(x, 0, 1, 6, [7 * x, 48, 72, 255]);
  const setup = [rear, a, b];
  return fixture(new Map([['rear', page], ['a', plate(4, 4, FRONT)], ['b', plate(4, 4, FRONT)]]), setup, [setup]);
}

/** #1403: behindMotionFixture `width` cells wide; the peak lifts a by three, opening two rows of `width` cells. */
export function behindWideMotionFixture(width: number): BehindSeamFixture {
  const rear = rectangle('rear', -8, -8, width + 16, 24);
  const a = rectangle('a', 0, 3, width, 4), b = rectangle('b', 0, 0, width, 4);
  const pages = new Map([['rear', plate(width + 16, 24, REAR)], ['a', plate(width, 4, FRONT)], ['b', plate(width, 4, FRONT)]]);
  return fixture(pages, [rear, a, b], [[rear, a, b], [rear, shifted(a, 0, 3), b], [rear, a, b]]);
}

/** Every samples[] list a reading writes: setup, idle frames and turn poses, both halves. */
function sampleLists(reading: BehindSeamsMeasured): BehindSeamsCount[] {
  const frames = [...reading.pairs.flatMap(p => [...(p.setup === null ? [] : [p.setup]), ...p.frames]), ...(reading.turn?.pairs.flatMap(p => p.frames) ?? [])];
  return frames.flatMap(f => [f.standing, f.motion_opened]);
}
/** The #1403 row ceiling: no samples[] list over the cap. A ceiling on rows, not a memory test. */
const underCeiling = (reading: BehindSeamsMeasured): boolean => sampleLists(reading).every(c => c.samples.length <= BEHIND_SAMPLE_CAP);
/** Everything but the samples list and its omitted count, which the cap may change. */
const withoutSamples = (reading: BehindSeamsMeasured): string => JSON.stringify(reading, (key, value) => key === 'samples' || key === 'samples_omitted' ? undefined : value);

function runBehindSampleCapChecks(say: Say): void {
  // Standing: 30 gap columns x 4 rows = 120 cells. Rear red 7c at texel column c = world column + 1, so the
  // distance to FRONT (24, 48, 72) is 7c - 24 on both sides; c = 5 .. 34. Threshold 100 counts c >= 18
  // (17 columns, 68 cells); the 64 worst are c = 19 .. 34, whose centres are world x 18.5 .. 33.5.
  const wide = behindWideStandingFixture(30);
  const capped = measured(wide, { threshold: 100 }), open = measured(wide, { threshold: 100 }, { sampleCap: Infinity });
  const cs = capped.pair.setup!.standing, os = open.pair.setup!.standing;
  const rank = os.samples.map((sample, ord) => ({ sample, ord, q: sample.counted, m: Math.min(...(sample.distances as [number, number])) }));
  const worst = [...rank].sort((x, y) => standingWorse(x, y) ? -1 : standingWorse(y, x) ? 1 : 0).slice(0, BEHIND_SAMPLE_CAP).sort((x, y) => x.ord - y.ord).map(r => r.sample);
  const xs = [...new Set(cs.samples.map(sample => sample.x))].sort((x, y) => x - y);
  say('BHS1403_STANDING_LIST_OVER_THE_CAP_KEEPS_THE_64_WORST_AND_NAMES_THE_REST',
    os.samples.length === 120 && os.samples.filter(sample => sample.counted).length === 68 && os.samples_omitted === undefined &&
      cs.samples.length === BEHIND_SAMPLE_CAP && cs.samples_omitted === 120 - BEHIND_SAMPLE_CAP && equal(cs.samples, worst) &&
      equal(xs, Array.from({ length: 16 }, (_, i) => 18.5 + i)) && cs.px === 68 && withoutSamples(capped.reading) === withoutSamples(open.reading),
    JSON.stringify({ uncapped: os.samples.length, counted: os.samples.filter(sample => sample.counted).length, kept: cs.samples.length,
      omitted: cs.samples_omitted, kept_x: [xs[0], xs[xs.length - 1], xs.length], px: cs.px, counts_equal: withoutSamples(capped.reading) === withoutSamples(open.reading) }));
  // Motion-opened: 40 wide, two open rows at the peak = 80 hits; positions floor(j * 80 / 64), j = 0 .. 63.
  const motion = behindWideMotionFixture(40);
  const mc = measured(motion), mo = measured(motion, { threshold: 0 }, { sampleCap: Infinity });
  const peak = mc.pair.frames[1].motion_opened, peakOpen = mo.pair.frames[1].motion_opened;
  const spaced = Array.from({ length: 64 }, (_, j) => Math.floor((j * 80) / 64));
  say('BHS1403_MOTION_LIST_OVER_THE_CAP_KEEPS_64_EVENLY_SPACED_IN_MEASURED_ORDER',
    peakOpen.samples.length === 80 && peakOpen.px === 80 && peak.samples.length === BEHIND_SAMPLE_CAP && peak.samples_omitted === 16 &&
      equal(evenlySpaced(80), spaced) && equal(peak.samples, spaced.map(i => peakOpen.samples[i])) && peak.px === 80 &&
      withoutSamples(mc.reading) === withoutSamples(mo.reading),
    JSON.stringify({ uncapped: peakOpen.samples.length, kept: peak.samples.length, omitted: peak.samples_omitted, px: peak.px,
      standing_kept: mc.pair.frames[1].standing.samples.length, counts_equal: withoutSamples(mc.reading) === withoutSamples(mo.reading) }));
  // At or under the cap the written bytes are today's: the uncapped path is the definition.
  const small = [measured(behindStandingFixture()), measured(behindMotionFixture())];
  const smallOpen = [measured(behindStandingFixture(), { threshold: 0 }, { sampleCap: Infinity }), measured(behindMotionFixture(), { threshold: 0 }, { sampleCap: Infinity })];
  const bytes = small.map(r => serializeCheckRows({ [BEHIND_SEAM_LINE]: r.reading })), openBytes = smallOpen.map(r => serializeCheckRows({ [BEHIND_SEAM_LINE]: r.reading }));
  say('BHS1403_LISTS_AT_OR_UNDER_THE_CAP_SERIALIZE_BYTE_IDENTICALLY',
    bytes.every((b, i) => b === openBytes[i] && !b.includes('samples_omitted')) &&
      small[0].pair.setup!.standing.samples.length === 4 && small[1].pair.frames[1].motion_opened.samples.length === 12,
    JSON.stringify({ bytes: bytes.map(b => b.length), identical: bytes.map((b, i) => b === openBytes[i]),
      standing: small[0].pair.setup!.standing.samples.length, motion: small[1].pair.frames[1].motion_opened.samples.length }));
  // Plant: the cap removed, the row ceiling fires; the capped readings stay under it.
  say('BHS1403_ROW_CEILING_FIRES_WITH_THE_CAP_REMOVED',
    underCeiling(capped.reading) && underCeiling(mc.reading) && !underCeiling(open.reading) && !underCeiling(mo.reading),
    JSON.stringify({ ceiling: BEHIND_SAMPLE_CAP, capped_max: Math.max(...sampleLists(capped.reading).map(c => c.samples.length), ...sampleLists(mc.reading).map(c => c.samples.length)),
      planted_max: Math.max(...sampleLists(open.reading).map(c => c.samples.length), ...sampleLists(mo.reading).map(c => c.samples.length)) }));
}

function runBehindUnreadRemedyChecks(say: Say): void {
  const holed = (x: number): boolean => (x >= 4 && x < 6) || x >= 8;
  // By hand: four one-cell (neither) or two-cell (both) row corridors at setup; the top row's endpoint is first.
  const neitherReason = 'standing endpoints include ambiguous half-alpha owners: 4 unread corridor(s), 4 cell(s); ' +
    'neither "a" nor "b" reaches 128/255 at 4 endpoint cell(s), first at world (4.5, 3.5) ("a" 100/255, "b" 90/255); ' +
    'each endpoint requires exactly one member at 128/255 or more; unread corridors are not zero';
  const bothReason = 'standing endpoints include ambiguous half-alpha owners: 4 unread corridor(s), 8 cell(s); ' +
    'both "a" and "b" reach 128/255 at 4 endpoint cell(s), first at world (5.5, 3.5) ("a" 255/255, "b" 255/255); ' +
    'each endpoint requires exactly one member at 128/255 or more; unread corridors are not zero';
  const frames = ['setup'];
  const names = (result: ReturnType<typeof measured>, reason: string): boolean =>
    frames.every(frame => result.reading.unmeasured.some(u => u.pair === 'a|b' && u.frame === frame && u.reason === `HOLE: ${reason}`)) &&
    frames.every(frame => result.problems.some(p => p.code === BEHIND_SEAM_UNMEASURED_CODE && p.object === `a|b (${frame})` &&
      p.detail === `HOLE: ${reason}; a declared required reading cannot pass unmeasured`));
  const ambiguous = (result: ReturnType<typeof measured>): number =>
    result.reading.unmeasured.filter(u => u.reason.includes('ambiguous half-alpha owners')).length;
  const evidence = (...results: ReturnType<typeof measured>[]): string => JSON.stringify(results.map(result => ({
    status: result.reading.status, setup: result.pair.setup?.standing.status, setup_px: result.pair.setup?.standing.px,
    idle: result.pair.standing.status, idle_max: result.pair.standing.max_px,
    reasons: [...new Set(result.reading.unmeasured.map(u => u.reason))] })));

  const neither = measured(behindNeitherFixture(100, 90), { threshold: 12 });
  say('BHU01_NEITHER_OWNER_LINE_NAMES_BOTH_MEMBERS_ALPHA_AND_POINT',
    names(neither, neitherReason) && neither.pair.setup?.standing.status === 'SKIP' && neither.pair.setup.standing.px === 0 &&
      neither.pair.setup.standing.unread_corridors?.every(c => c.endpoints[0][4] === 0 && c.endpoints[1][4] === 2) === true &&
      neither.lines.includes(`${BEHIND_SEAM_LINE}: pair "a|b" setup SKIP — HOLE: ${neitherReason}`), evidence(neither));
  const both = measured(behindBothFixture(6, holed), { threshold: 12 });
  say('BHU02_BOTH_OWNERS_LINE_NAMES_BOTH_MEMBERS_ALPHA_AND_POINT',
    names(both, bothReason) && both.pair.setup?.standing.status === 'SKIP' && both.pair.setup.standing.px === 0 &&
      both.pair.setup.standing.unread_corridors?.every(c => c.endpoints[0][4] === 3 && c.endpoints[1][4] === 2) === true &&
      both.pair.motion_opened.status === 'PASS', evidence(both));

  // Remedy: one member at >= 128/255 at the endpoint, the other not painting it; the corridor is then read at setup.
  const aOwns = measured(behindNeitherFixture(128, 90), { threshold: 12 });
  const bLeaves = measured(behindNeitherFixture(100, null), { threshold: 12 });
  const bTrimmed = measured(behindBothFixture(6, x => x === 4 || x >= 8), { threshold: 12 });
  const holeFilled = measured(behindBothFixture(6, x => x >= 4), { threshold: 12 });
  say('BHU03_ONE_OWNER_AT_THE_ENDPOINT_CLEARS_THE_LINE_AND_THE_CORRIDOR_IS_READ',
    [aOwns, bLeaves, bTrimmed, holeFilled].every(result => ambiguous(result) === 0 && result.pair.setup?.standing.unread_corridors === undefined) &&
      // column 5 x 4 rows; columns 4..5 x 4 rows; columns 6..7 x 4 rows; no corridor.
      aOwns.pair.setup?.standing.status === 'FAIL' && aOwns.pair.setup.standing.px === 4 &&
      bLeaves.pair.setup?.standing.status === 'FAIL' && bLeaves.pair.setup.standing.px === 8 &&
      bTrimmed.pair.setup?.standing.status === 'FAIL' && bTrimmed.pair.setup.standing.px === 8 &&
      holeFilled.reading.status === 'PASS' && holeFilled.pair.setup?.standing.status === 'PASS' && holeFilled.pair.setup.standing.px === 0 &&
      holeFilled.pair.standing.status === 'SKIP' && holeFilled.pair.standing.reason === IDLE_STANDING_MOTION_READ_REASON &&
      holeFilled.pair.standing.max_px === 0,
    evidence(aOwns, bLeaves, bTrimmed, holeFilled));

  // BHU04 (issue #1405, #1408): with T below the 200-step recomposite distance (|224 - 24| = 200), the ambiguous-owner
  // line is present and stays unread when allowance is raised (allowance 1000 never clears it); with T at or above the
  // recomposite distance (T = 200, 255), the cells match the recomposite within T so the ambiguous-owner line is absent
  // AND those same thresholds make the corresponding readable-endpoint cells uncountable (px === 0).
  // In behindNeitherFixture(128, 90, [0, 0, 0]), endpoint contrast is max(|224-0|,|232-0|,|240-0|) = 240 while recomposite
  // distance to FRONT [24, 48, 72] is 200: at T = 199 it counts 4 cells, and at T = 200 endpoint contrast (240 > 200)
  // still holds so only the recomposite rule (dr = 200 > 200 is false) makes those 4 cells uncountable (px === 0).
  const belowDeclarations: BehindSeams[] = [{ threshold: 199 }, { threshold: 12, allowance: 1000 },
    { threshold: 199, allowance: 1000 }, { threshold: 12, pairs: [{ part: 'a', neighbour: 'b', threshold: 0, allowance: 1000 }] }];
  const kept = belowDeclarations.flatMap(declaration => [measured(behindNeitherFixture(100, 90), declaration), measured(behindBothFixture(6, holed), declaration)]);
  const atOrAboveDeclarations: BehindSeams[] = [{ threshold: 200 }, { threshold: 255 },
    { threshold: 12, pairs: [{ part: 'a', neighbour: 'b', threshold: 255, allowance: 0 }] }];
  const droppedAmbiguous = atOrAboveDeclarations.flatMap(declaration => [measured(behindNeitherFixture(100, 90), declaration), measured(behindBothFixture(6, holed), declaration)]);
  const blackEndpointAt199 = measured(behindNeitherFixture(128, 90, [0, 0, 0]), { threshold: 199 });
  const uncountableReadable = atOrAboveDeclarations.flatMap(declaration => [measured(behindNeitherFixture(128, 90, [0, 0, 0]), declaration), measured(behindBothFixture(6, x => x === 4 || x >= 8), declaration)]);
  say('BHU04_THRESHOLD_ALLOWANCE_AND_PAIR_OVERRIDE_LEAVE_THE_LINE_IN_PLACE',
    kept.every((result, i) => names(result, i % 2 === 0 ? neitherReason : bothReason) && result.reading.status === 'FAIL') &&
      droppedAmbiguous.every(result => ambiguous(result) === 0 &&
        result.pair.setup?.standing.unread_corridors === undefined &&
        result.pair.setup?.standing.unread_cells === undefined) &&
      // On behindNeitherFixture(100, 90), dropping its only corridor leaves 0 boundary support (no-support HOLE);
      // on behindBothFixture(6, holed), columns 4..5 supply overlap support so setup standing is PASS 0.
      droppedAmbiguous.every((result, i) => i % 2 === 0
        ? result.pair.setup?.standing.status === 'SKIP' && result.pair.setup.standing.boundary_cells === 0 &&
          result.reading.unmeasured.some(u => u.frame === 'setup' && u.reason.includes('no A/B boundary support was measured'))
        : result.pair.setup?.standing.status === 'PASS' && result.pair.setup.standing.px === 0) &&
      blackEndpointAt199.pair.setup?.standing.status === 'FAIL' && blackEndpointAt199.pair.setup.standing.px === 4 &&
      uncountableReadable.every(result => result.pair.setup?.standing.status === 'PASS' && result.pair.setup.standing.px === 0),
    evidence(...kept, ...droppedAmbiguous, blackEndpointAt199, ...uncountableReadable));
}

/** Issue #1406: four horizontal rows, each with an owner-3 left endpoint at x = 3 (world x = 3.5),
 * `gap` low-alpha interior cells at x = 4 .. 3 + gap (world x = 4.5 .. 3.5 + gap), and an owner-2
 * right endpoint at x = 4 + gap (world x = 4.5 + gap), with a closed-gap FRONT recomposite over the
 * full width so every interior cell has dRecomposite = 200 > T. */
export function behindWideAmbiguousFixture(gap: number): BehindSeamFixture {
  const width = 8 + gap;
  const rear = rectangle('rear', -1, -1, width + 4, 6);
  const a = rectangle('a', 0, 0, width, 4), b = rectangle('b', 0, 0, width, 4);
  const pa = new Plate(width, 4), pb = new Plate(width, 4);
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) pa.set(x, y, [...FRONT, 255]);
    for (let x = 4 + gap; x < width; x++) pb.set(x, y, [...FRONT, 255]);
    pb.set(3, y, [...FRONT, 255]);
  }
  const setup = [rear, a, b];
  const recomposite = frame([{ ...rectangle('recomposite', -1, -1, width + 4, 6), page: 'recomposite' }], 0);
  return {
    ...fixture(new Map([['rear', plate(width + 4, 6, REAR)], ['a', pa], ['b', pb], ['recomposite', plate(width + 4, 6, FRONT)]]), setup, [setup]),
    recomposite,
  };
}

/** Issue #1406: four horizontal rows with distinct gap lengths (row 0 = 1, row 1 = 64, row 2 = 65, row 3 = 510),
 * so one setup frame exercises below-cap, exact-cap, cap+1 and 510-cell corridors together. */
export function behindMixedLengthAmbiguousFixture(gaps: readonly [number, number, number, number] = [1, 64, 65, 510]): BehindSeamFixture {
  const maxGap = Math.max(...gaps), width = 8 + maxGap;
  const rear = rectangle('rear', -1, -1, width + 4, 6);
  const a = rectangle('a', 0, 0, width, 4), b = rectangle('b', 0, 0, width, 4);
  const pa = new Plate(width, 4), pb = new Plate(width, 4);
  for (let y = 0; y < 4; y++) {
    const g = gaps[y];
    for (let x = 0; x < 4; x++) pa.set(x, y, [...FRONT, 255]);
    for (let x = 4 + g; x < width; x++) pb.set(x, y, [...FRONT, 255]);
    pb.set(3, y, [...FRONT, 255]);
  }
  const setup = [rear, a, b];
  const recomposite = frame([{ ...rectangle('recomposite', -1, -1, width + 4, 6), page: 'recomposite' }], 0);
  return {
    ...fixture(new Map([['rear', plate(width + 4, 6, REAR)], ['a', pa], ['b', pb], ['recomposite', plate(width + 4, 6, FRONT)]]), setup, [setup]),
    recomposite,
  };
}

/** Issue #1406: synthetic SxS one-pair rig that maximises unread corridors at setup:
 * p0 and p1 both paint a 1-px opaque perimeter [24,48,72,255] with a transparent (S-2)x(S-2) interior
 * (owner = 3 on all 4*(S-1) perimeter cells, low() = true on all (S-2)^2 interior cells), while
 * images/rear.png is REAR [224,232,240,255] and parts/rear.png is FRONT [24,48,72,255] (pixel (0,0)
 * transparent for A19), giving dRecomposite = 200 > T on all (S-2)^2 interior cells and producing
 * 2*(S-2) unread corridors (S-2 horizontal + S-2 vertical) of cell_count = S-2 each. */
export function writeMaxUnreadBehindSeamCheckRig(dir: string, S = 512): { rigDir: string; reqPath: string } {
  const rigDir = join(dir, 'rig');
  rmSync(rigDir, { recursive: true, force: true });
  mkdirSync(join(rigDir, 'images'), { recursive: true });
  mkdirSync(join(rigDir, 'parts'), { recursive: true });
  const rearImg = newRaster(S, S), rearPart = newRaster(S, S);
  for (let i = 1; i < S * S; i++) {
    rearImg.data.set([...REAR, 255], i * 4);
    rearPart.data.set([...FRONT, 255], i * 4);
  }
  writePng(join(rigDir, 'images', 'rear.png'), rearImg);
  writePng(join(rigDir, 'parts', 'rear.png'), rearPart);
  const frontRaster = newRaster(S, S);
  for (let x = 0; x < S; x++) {
    frontRaster.data.set([...FRONT, 255], x * 4);
    frontRaster.data.set([...FRONT, 255], ((S - 1) * S + x) * 4);
  }
  for (let y = 1; y < S - 1; y++) {
    frontRaster.data.set([...FRONT, 255], (y * S) * 4);
    frontRaster.data.set([...FRONT, 255], (y * S + (S - 1)) * 4);
  }
  for (const name of ['p0', 'p1']) {
    writePng(join(rigDir, 'images', `${name}.png`), frontRaster);
    writePng(join(rigDir, 'parts', `${name}.png`), frontRaster);
  }
  const stage = { x: -S / 2, y: 0, width: S, height: S };
  const center = { x: stage.x + S / 2, y: stage.y + cropToSpineY(S / 2, S) };
  const partOrder = ['rear', 'p0', 'p1'];
  writeFileSync(join(rigDir, 'rig.json'), JSON.stringify({
    spec: 'rigc-rig/1',
    name: 'unread_probe',
    images: 'images',
    skeleton: stage,
    bones: [{ name: 'root', x: 0, y: 0 }],
    slots: partOrder.map(name => ({ name, bone: 'root', attachment: name })),
    skins: { default: Object.fromEntries(partOrder.map(name => [name, { [name]: { image: `${name}.png`, x: center.x, y: center.y } }])) },
  }) + '\n');
  writeFileSync(join(rigDir, 'motion.json'), JSON.stringify({
    spec: 'rigc-motion/1',
    archetype: 'unread_probe',
    cut: 'unread_probe',
    easings: {},
    groups: {},
    animations: { idle: { duration: 1 / 12, loop: true, tracks: [{ bone: 'root', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 1 / 12, v: [0] }] }] } },
  }) + '\n');
  writeFileSync(join(rigDir, 'parts.json'), serializeParts({
    rig_size: [S, S],
    scale_rig_per_source: 1,
    parts: partOrder.map(name => ({
      name,
      from: 'full:topwear',
      x: 0,
      y: 0,
      w: S,
      h: S,
      opaque_px: name === 'rear' ? S * S - 1 : 4 * (S - 1),
      projected_core_px: 0,
      source_px_taken: 0,
      refused_drift_px: 0,
      merged_px: 0,
      seam_override_px: 0,
    })),
    motion_seams: [{ part: 'p0', neighbour: 'p1' }],
    ghost_px: {},
  }));
  const reqPath = join(dir, 'requirements.json');
  writeFileSync(reqPath, JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [], behind_seams: { threshold: 12 } }) + '\n');
  return { rigDir, reqPath };
}

const withoutCorridorCells = (reading: BehindSeamsMeasured): string =>
  JSON.stringify(reading, (key, value) => key === 'cells' || key === 'cells_omitted' ? undefined : value);

function runBehindUnreadCorridorCapChecks(dir: string, say: Say, rigc: RigcRunner): void {
  const rowYs = [3.5, 2.5, 1.5, 0.5];
  // 1. Exactly 64 cells per corridor: 64 entries, no cells_omitted, bytes identical to uncapped/fixed expectation.
  const fx64 = behindWideAmbiguousFixture(64);
  const capped64 = measured(fx64, { threshold: 12 }), open64 = measured(fx64, { threshold: 12 }, { sampleCap: Infinity });
  const c64 = capped64.pair.setup!.standing.unread_corridors ?? [];
  const expected64 = rowYs.map((y, r) => ({
    [CHECK_ROW_FAMILY]: 'BEHIND_PART_SEAMS.unread_corridors',
    row_scope: 'pair',
    row_kind: 'evidence',
    row_subjects: ['a', 'b'],
    axis: 'horizontal',
    endpoints: [[4, r + 1, 3.5, y, 3], [69, r + 1, 68.5, y, 2]],
    cells: Array.from({ length: 64 }, (_, i) => [4.5 + i, y]),
    cell_count: 64,
  }));
  const bytes64 = serializeCheckRows({ [BEHIND_SEAM_LINE]: capped64.reading });
  const openBytes64 = serializeCheckRows({ [BEHIND_SEAM_LINE]: open64.reading });
  say('BHK01_CORRIDOR_OF_64_CELLS_HAS_NO_CELLS_OMITTED_AND_SERIALIZES_IDENTICALLY',
    c64.length === 4 &&
      c64.every(c => c.cells.length === 64 && c.cell_count === 64 && c.cells_omitted === undefined && !Object.hasOwn(c, 'cells_omitted')) &&
      capped64.pair.setup!.standing.unread_cells === 256 && open64.pair.setup!.standing.unread_cells === 256 &&
      serializeCheckRows(c64) === serializeCheckRows(expected64) &&
      bytes64 === openBytes64 && !bytes64.includes('cells_omitted'),
    JSON.stringify({ corridors: c64.length, cell_count: c64[0]?.cell_count, kept: c64[0]?.cells.length,
      unread_cells: capped64.pair.setup!.standing.unread_cells, bytes: bytes64.length, identical: bytes64 === openBytes64 }));

  // 2. Corridors of 65 and 510 cells: 64 entries kept, cells_omitted 1 and 446, cell_count 65 and 510,
  // evenlySpaced first (index 0) and last (index floor(63*n/64): 63 for 65, 502 for 510) cells present, order kept, unread_cells unchanged.
  const fx65 = behindWideAmbiguousFixture(65), fx510 = behindWideAmbiguousFixture(510);
  const capped65 = measured(fx65, { threshold: 12 }), open65 = measured(fx65, { threshold: 12 }, { sampleCap: Infinity });
  const capped510 = measured(fx510, { threshold: 12 }), open510 = measured(fx510, { threshold: 12 }, { sampleCap: Infinity });
  const c65 = capped65.pair.setup!.standing.unread_corridors ?? [], o65 = open65.pair.setup!.standing.unread_corridors ?? [];
  const c510 = capped510.pair.setup!.standing.unread_corridors ?? [], o510 = open510.pair.setup!.standing.unread_corridors ?? [];
  const idx65 = evenlySpaced(65, BEHIND_SAMPLE_CAP), idx510 = evenlySpaced(510, BEHIND_SAMPLE_CAP);
  const checkOverCap = (corridors: typeof c65, uncapped: typeof o65, n: number, idx: number[]): boolean =>
    corridors.length === 4 && uncapped.length === 4 &&
    corridors.every((c, r) => {
      const y = rowYs[r];
      const full = Array.from({ length: n }, (_, i) => [4.5 + i, y] as [number, number]);
      return c.cells.length === BEHIND_SAMPLE_CAP && c.cell_count === n && c.cells_omitted === n - BEHIND_SAMPLE_CAP &&
        uncapped[r].cells.length === n && uncapped[r].cell_count === n && uncapped[r].cells_omitted === undefined &&
        equal(uncapped[r].cells, full) && equal(c.cells, idx.map(i => full[i])) &&
        equal(c.cells[0], full[idx[0]]) && equal(c.cells[BEHIND_SAMPLE_CAP - 1], full[idx[BEHIND_SAMPLE_CAP - 1]]) &&
        c.cells.every((pt, i) => pt[1] === y && (i === 0 || pt[0] > c.cells[i - 1][0]));
    });
  say('BHK02_CORRIDORS_OF_65_AND_510_KEEP_64_EVENLY_SPACED_CELLS_IN_ORDER_AND_PRESERVE_COUNTS',
    idx65[0] === 0 && idx65[63] === 63 && idx510[0] === 0 && idx510[63] === 502 &&
      checkOverCap(c65, o65, 65, idx65) && checkOverCap(c510, o510, 510, idx510) &&
      capped65.pair.setup!.standing.unread_cells === 4 * 65 && open65.pair.setup!.standing.unread_cells === 4 * 65 &&
      capped510.pair.setup!.standing.unread_cells === 4 * 510 && open510.pair.setup!.standing.unread_cells === 4 * 510 &&
      withoutCorridorCells(capped65.reading) === withoutCorridorCells(open65.reading) &&
      withoutCorridorCells(capped510.reading) === withoutCorridorCells(open510.reading),
    JSON.stringify({
      c65: { count: c65[0]?.cell_count, kept: c65[0]?.cells.length, omitted: c65[0]?.cells_omitted, first: c65[0]?.cells[0], last: c65[0]?.cells[63], unread_cells: capped65.pair.setup!.standing.unread_cells },
      c510: { count: c510[0]?.cell_count, kept: c510[0]?.cells.length, omitted: c510[0]?.cells_omitted, first: c510[0]?.cells[0], last: c510[0]?.cells[63], unread_cells: capped510.pair.setup!.standing.unread_cells },
    }));

  // 3. Multi-corridor invariant: cells.length + (cells_omitted ?? 0) === cell_count across mixed lengths [1, 64, 65, 510].
  const mixedFx = behindMixedLengthAmbiguousFixture([1, 64, 65, 510]);
  const mixedCapped = measured(mixedFx, { threshold: 12 }), mixedOpen = measured(mixedFx, { threshold: 12 }, { sampleCap: Infinity });
  const mc = mixedCapped.pair.setup!.standing.unread_corridors ?? [], mo = mixedOpen.pair.setup!.standing.unread_corridors ?? [];
  const invariantHolds = (corridors: typeof mc): boolean =>
    corridors.every(c => c.cells.length <= BEHIND_SAMPLE_CAP &&
      c.cells.length + (c.cells_omitted ?? 0) === c.cell_count &&
      (c.cell_count <= BEHIND_SAMPLE_CAP ? !Object.hasOwn(c, 'cells_omitted') : c.cells_omitted === c.cell_count - BEHIND_SAMPLE_CAP));
  say('BHK03_MULTI_CORRIDOR_INVARIANT_AND_CELL_CEILING_HOLD_AND_FAIL_WHEN_UNCAPPED',
    mc.length === 4 && equal(mc.map(c => c.cell_count), [1, 64, 65, 510]) &&
      equal(mc.map(c => c.cells.length), [1, 64, 64, 64]) &&
      equal(mc.map(c => c.cells_omitted ?? null), [null, null, 1, 446]) &&
      mixedCapped.pair.setup!.standing.unread_cells === 1 + 64 + 65 + 510 &&
      mixedOpen.pair.setup!.standing.unread_cells === 1 + 64 + 65 + 510 &&
      invariantHolds(mc) && invariantHolds(c64) && invariantHolds(c65) && invariantHolds(c510) &&
      !invariantHolds(mo) && !invariantHolds(o65) && !invariantHolds(o510),
    JSON.stringify({ counts: mc.map(c => c.cell_count), kept: mc.map(c => c.cells.length), omitted: mc.map(c => c.cells_omitted ?? null),
      unread_cells: mixedCapped.pair.setup!.standing.unread_cells, uncapped_max: Math.max(...mo.map(c => c.cells.length)) }));

  // 4. Size control on the 512x512 one-pair hollow-perimeter rig through checkStage:
  // Hand derivation:
  // - 512x512 stage with a 1-px perimeter of owner 3 and a 510x510 low-alpha interior where dRecomposite = 200 > 12:
  //   510 horizontal + 510 vertical = 1,020 unread corridors, each of cell_count = 510, unread_cells = 510^2 = 260,100.
  // - With BEHIND_SAMPLE_CAP = 64: each corridor keeps 64 cells and omits 510 - 64 = 446 cells (65,280 kept cells total).
  // - Byte upper bound for check.json: 1,020 corridors * 64 cells * 90 B/cell = 5,875,200 B, plus 1,020 * 600 B corridor
  //   headers = 612,000 B, plus 112,800 B for the rest of check.json = 6,600,000 B ceiling (uncapped 520,200 cells is ~42.89 MB).
  const sizeHome = join(dir, 'unread-512');
  const { rigDir, reqPath } = writeMaxUnreadBehindSeamCheckRig(sizeHome, 512);
  const checkOut = join(sizeHome, 'check');
  const report = checkStage({ rig: rigDir, out: checkOut, requirements: reqPath, noExtremes: true }, rigc, 'fixture-rigc', () => {});
  const checkBytes = Buffer.byteLength(readFileSync(join(checkOut, 'check.json')));
  const behind = report.figures[BEHIND_SEAM_LINE] as BehindSeamsMeasured;
  const setupStanding = behind.pairs[0]?.setup?.standing;
  const setupCorridors = setupStanding?.unread_corridors ?? [];
  const BYTE_CEILING = 6_600_000;
  say('BHK04_512_SQUARE_MAX_UNREAD_RIG_KEEPS_EXACT_COUNTS_AND_WRITES_CHECK_JSON_UNDER_BOUND',
    setupStanding !== undefined && setupStanding.unread_cells === 260_100 &&
      setupCorridors.length === 1_020 &&
      setupCorridors.filter(c => c.axis === 'horizontal').length === 510 &&
      setupCorridors.filter(c => c.axis === 'vertical').length === 510 &&
      setupCorridors.every(c => c.cell_count === 510 && c.cells.length === 64 && c.cells_omitted === 446 &&
        c.cells.length + (c.cells_omitted ?? 0) === c.cell_count) &&
      checkBytes < BYTE_CEILING,
    JSON.stringify({ corridors: setupCorridors.length, unread_cells: setupStanding?.unread_cells,
      kept_cells: setupCorridors.reduce((s, c) => s + c.cells.length, 0),
      omitted_cells: setupCorridors.reduce((s, c) => s + (c.cells_omitted ?? 0), 0),
      check_json_bytes: checkBytes, ceiling_bytes: BYTE_CEILING }));
}

export function runBehindSeamChecks(dir: string, say: Say, rigc: RigcRunner): void {
  mkdirSync(dir, { recursive: true });
  runBehindSeamFixtureChecks(say);
  runBehindSampleCapChecks(say);
  runBehindSeamPrimitiveChecks(say);
  runBehindLaterOpaqueArtChecks(say);
  runBehindUnreadCorridorCapChecks(dir, say, rigc);
  runBehindTurnPrimitiveChecks(say);
  runBehindUnreadRemedyChecks(say);
  runBehindRecompositeChecks(join(dir, 'recomposite'), say, rigc);
  runBehindSeamRequirementChecks(dir, say);
  runBehindSeamIntegrationChecks(join(dir, 'pipeline'), say, rigc);
  runBehindContactChecks(join(dir, 'contact'), say, rigc);
}
