import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { writeCheckRig as originalWriteCheckRig } from '../../fixtures/checkrig.ts';
import { LOWER_LEN, REACH_FROM, REACH_TO, REQ_FPS, REQ_STAGE, SHOULDER, stageOf, writeComposedRig, writeReqRig, writeRequirements } from '../../fixtures/reqrig.ts';
import { rigcRunnerAt, type RigcSpawn } from '../../src/check.ts';
import { cropToSpineY } from '../../src/coords.ts';
import type { PartsError } from '../../src/errors.ts';
import type { BoneWorld } from '../../src/instruments.ts';
import { ART_ALPHA } from '../../src/mesh.ts';
import { newRaster } from '../../src/raster/index.ts';
import {
  aimLine,
  contactLine,
  declareConsumerDriven,
  displacementOf,
  followLine,
  forceMix,
  mutedOnly,
  placedArt,
  type PlacedArt,
  placeTargets,
  type PosedAttachment,
  type Poses,
  rangeLine,
  readRequirements,
  requirementAnimations,
  REQUIREMENT_KINDS,
  type RequirementLine,
  requirementProblem,
  type RequirementsFile,
  requirementsSummary,
  resolveRequirements,
  resolveSeams,
  type SeamFrame,
  seamLine,
  type SeamPair,
  seamPairs as sceneSeamPairs,
  type SeamRequirement,
  stretchRequirementLine,
  summaryText,
} from '../../src/requirements.ts';
import { runCutMaterialChecks } from '../../tools/check_cut_material.ts';
import { counter, section } from '../support.ts';

type RequirementsSuiteDependencies = {
  codes: (err: PartsError | null) => string;
  refusals: (run: () => unknown) => PartsError | null;
  reportCheckBarPlant: (
    say: ReturnType<typeof counter>['say'], name: string, id: 'CUT_JOINT_MATERIAL',
    failed: string, control: string, expected: 'PASS' | 'undeclared',
  ) => void;
  runCli: (args: string[]) => { status: number; out: string };
  spawnRigc: RigcSpawn;
  suiteRigc: () => string;
  temp: (label: string) => string;
  writeCheckRig: typeof originalWriteCheckRig;
};

// ---------------------------------------------------------------------------
// requirements: the scene's declared requirements — read, resolved, copied and measured (issue #93)
// ---------------------------------------------------------------------------

/** A bone's world transform at (x, y), turned `deg` degrees, unscaled: spine-core's a, b, c, d for that rotation. */
function worldAt(x: number, y: number, deg: number): BoneWorld {
  const r = (deg * Math.PI) / 180;
  return { a: Math.cos(r), b: -Math.sin(r), c: Math.sin(r), d: Math.cos(r), worldX: x, worldY: y };
}

/** Hand-built poses: each bone's setup and per-frame transforms; frame i at i/4 s. A bone not given is a crash, not a figure. */
function handPoses(label: string, bones: Record<string, { setup: BoneWorld; frames: BoneWorld[] }>): Poses {
  const n = Object.values(bones)[0]?.frames.length ?? 0;
  const idx = [...Array(n).keys()];
  return {
    label,
    indices: idx,
    times: idx.map((i) => i / 4),
    bone: (name) => {
      const b = bones[name];
      if (b === undefined) throw new Error(`handPoses: no bone "${name}"`);
      return b;
    },
  };
}

/** One bone at the same transform on every frame. */
function still(w: BoneWorld, frames: number): { setup: BoneWorld; frames: BoneWorld[] } {
  return { setup: w, frames: Array.from({ length: frames }, () => w) };
}

function runResolutionControls(say: ReturnType<typeof counter>['say'], refusals: RequirementsSuiteDependencies['refusals']): void {
  const animation = 'turn\u{1f310}';
  const rig = { bones: [{ name: 'root' }, { name: 'mark', parent: 'root' }] };
  const point = { x: 1, y: 2, t: 0 };
  const target = { animation, bone: 'mark', points: [point] };
  const file: RequirementsFile = {
    path: 'direct', fps: 30, targets: [target], may_fold: [], not_planted: [], not_swinging: [], rises: [], rests: [],
    requirements: [{ kind: 'range', name: 'TURN', bone: 'root', animation, lo_degrees: -10, hi_degrees: 10 }],
  };
  const resolveFile = (input: RequirementsFile, property = 'rotate', members = ['mark']) => refusals(() =>
    resolveRequirements(input, rig, { groups: { set: members }, animations: {
      [animation]: { duration: 1, tracks: [{ group: 'set', property, keys: [{ t: 0, v: 1 }] }] },
    } }, 'root'));
  const keyed = resolveFile(file, 'rotate', ['root']);
  say('RQ1886A_ROOT_GROUP_TRACKS_MOVE_THE_TARGET_FRAME',
    resolveFile(file) === null && resolveFile(file, 'alpha', ['root']) === null &&
      keyed?.problems.length === 1 && keyed.problems[0].code === 'REQUIREMENTS_TARGET_PARENT' &&
      keyed.problems[0].detail.includes('keys the root "root"'),
    keyed?.message ?? 'root rotation accepted',
    'A group rotating the root changes the frame of a stage point. A slot group of the same name does not.');

  const invalid = ['bad\0name', 'bad\ud800', 'bad\udc00', '..', 'a/b', 'a\\b'];
  const errors = invalid.map(name => refusals(() => resolveRequirements({
    ...file, targets: [], requirements: [{ ...file.requirements[0], animation: name }],
  }, rig, { animations: { [name]: { duration: 1 } } }, 'root')));
  say('RQ1886B_FRAME_DIRECTORIES_REQUIRE_WELL_FORMED_NAMES',
    resolveFile(file) === null && errors.every((err, i) => err?.problems.length === 1 &&
      err.problems[0].code === 'REQUIREMENTS_RESOLVES' && err.problems[0].detail.includes(JSON.stringify(invalid[i]))),
    errors.map(e => e?.message ?? 'accepted').join(' | '),
    'A valid surrogate pair survives. Unpaired surrogates alias the replacement character on a UTF-8 file system.');

  const sparse = resolveFile({ ...file, requirements: Array(1), targets: Array(1), may_fold: Array(1) });
  const points = (values: RequirementsFile['targets'][number]['points']) => resolveFile({ ...file, targets: [{ ...target, points: values }] });
  const holes = points(Array(1));
  const bad = [points([]), points([{ ...point, x: Infinity }]), points([{ ...point, t: NaN }]),
    points([point, point]), points([{ ...point, t: null }, point])];
  say('RQ1886C_DIRECT_ROWS_AND_PLACEMENT_POINTS_MUST_BE_EXPLICIT',
    points([{ ...point, t: null }]) === null && points([point, { ...point, t: 1 }]) === null &&
      sparse?.problems.map(p => p.object).join() === 'requirements[0],may_fold[0],targets[0]' &&
      sparse.problems.every(p => p.code === 'REQUIREMENTS_FIELD') &&
      holes?.problems[0].code === 'REQUIREMENTS_FIELD' && holes.problems[0].object === 'targets[0].points[0]' &&
      bad.every(e => e?.problems.length === 1 && e.problems[0].code === 'REQUIREMENTS_TARGET'),
    [sparse, holes, ...bad].map(e => e?.problems.map(p => p.object).join() ?? 'accepted').join(' | '),
    'Direct arrays can have holes. A placement needs one fixed point or a nonempty sequence of finite points in time order.');

  const seam = { part: 'cloth', neighbour: 'belt' };
  const names = [seam.part, seam.neighbour];
  const checkNames = (motion_seams: NonNullable<RequirementsFile['motion_seams']>) => {
    const input = { ...file, motion_seams };
    return [
      refusals(() => resolveRequirements(input, { ...rig, slots: names.map(name => ({ name })) }, { animations: { [animation]: { duration: 1 } } }, 'root')),
      refusals(() => resolveSeams(input, names, null, () => { throw new Error('unexpected distance art'); })),
    ];
  };
  const missing = [...checkNames(Array(1)), ...checkNames([Object.create(seam)])];
  say('RQ1886D_MOTION_SEAM_ROWS_MUST_DECLARE_THEIR_OWN_NAMES',
    checkNames([seam]).every(e => e === null) && missing.every(e => e?.problems.some(p =>
      p.code === 'REQUIREMENTS_RESOLVES' && p.object.startsWith('requirements.motion_seams[0]'))),
    missing.map(e => e?.problems.map(p => p.object).join() ?? 'accepted').join(' | '),
    'Both rig slots and parts resolve explicit pairs without reading distance art. Neither accepts a hole or inherited names.');
}

export function runRequirementsSuite(
  { codes, refusals, reportCheckBarPlant, runCli, spawnRigc, suiteRigc, temp, writeCheckRig }: RequirementsSuiteDependencies,
): number {
  section('requirements: the scene file read, resolved against the rig, its copies written and its six kinds measured by hand');
  const { say, bad } = counter();
  runResolutionControls(say, refusals);
  const dir = temp('requirements');
  try {
    const cutMaterial = join(dir, 'cut-material');
    runCutMaterialChecks(cutMaterial, (name, pass, detail) => say(name, pass, detail, 'issue #888: fixed public source-support controls, no calibrated threshold'), rigcRunnerAt(suiteRigc(), spawnRigc));
    reportCheckBarPlant(say, 'JC1372_CUT_MATERIAL_FAILURE_HAS_ITS_OWN_BAR_ID', 'CUT_JOINT_MATERIAL',
      join(cutMaterial, 'static-material-red', 'check.json'), join(cutMaterial, 'static-material-control', 'check.json'), 'undeclared');
    const file = (name: string, body: Record<string, unknown>): string => {
      const p = join(dir, `${name}.json`);
      writeFileSync(p, `${JSON.stringify(body, null, 2)}\n`);
      return p;
    };
    const spec = 'spine-parts-requirements/1';
    const grip = { bone: 'grip', point: 'origin' };
    const every = {
      spec,
      fps: REQ_FPS,
      note: 'every kind once',
      'x-provenance': { by: 'selftest' },
      targets: [{ bone: 'grip', animation: 'reach', keys: [{ t: 0, at: stageOf(REACH_FROM, SHOULDER.y) }, { t: 1, at: stageOf(REACH_TO, SHOULDER.y) }] }],
      requirements: [
        { name: 'HAND', kind: 'contact', animation: 'reach', bone: 'lower', point: 'tip', target: grip, within_px: 0.01, why_note: 'the hand holds the grip' },
        { name: 'VANE', kind: 'follow', animation: 'reach', constraint: 'vane_ik', constraint_type: 'ik', bone: 'vane', property: 'rotate', fraction: 0.5, tolerance: 0.001, least_drive: 1 },
        { name: 'POINT', kind: 'aim', animation: 'reach', bone: 'pointer', target: { stage: [12, 20] }, within_degrees: 1 },
        { name: 'SWING', kind: 'range', animation: 'reach', bone: 'swing', lo_degrees: -30, hi_degrees: 30 },
        { name: 'BACK', kind: 'stretch', animation: 'idle', slot: 'back', attachment: 'back', within_ratio: 1.5 },
      ],
    };
    const read = readRequirements(file('every', every));
    const tgt = read.targets[0];
    say(
      'RQ01_A_FILE_DECLARING_EVERY_KIND_AND_A_TIMED_TARGET_READS_AS_WRITTEN',
      read.fps === REQ_FPS &&
        read.requirements.map((r) => `${r.name}:${r.kind}`).join(',') === 'HAND:contact,VANE:follow,POINT:aim,SWING:range,BACK:stretch' &&
        tgt?.bone === 'grip' &&
        tgt.points.length === 2 &&
        tgt.points[1].t === 1 &&
        tgt.points[1].x === stageOf(REACH_TO, SHOULDER.y)[0] &&
        JSON.stringify(read.requirements[2]) === JSON.stringify({ name: 'POINT', animation: 'reach', kind: 'aim', bone: 'pointer', target: { stage: [12, 20] }, within_degrees: 1 }),
      `fps ${read.fps}; ${read.requirements.map((r) => `${r.name} ${r.kind}`).join(', ')}; target ${tgt?.bone} with ${tgt?.points.length} point(s); the aim read back as ${JSON.stringify(read.requirements[2])}`,
      'the positive control every refusal below is measured against: five kinds, one timed scene target, a note, a *_note and an x- record (read by nothing, as in the config) — each field comes back as written',
    );

    const noFps = refusals(() => readRequirements(file('no-fps', { ...every, fps: undefined })));
    const zeroFps = refusals(() => readRequirements(file('zero-fps', { ...every, fps: 0 })));
    say(
      'RQ02_NO_FPS_IS_REFUSED_BY_NAME_AND_NOTHING_IS_DEFAULTED',
      codes(noFps) === `REQUIREMENTS_FIELD ${join(dir, 'no-fps.json')} field "fps"` && codes(zeroFps) === `REQUIREMENTS_FIELD ${join(dir, 'zero-fps.json')} field "fps"` && (noFps?.problems[0].detail.includes('there is no default') ?? false),
      `absent: ${codes(noFps)} — ${noFps?.problems[0].detail ?? ''}; 0: ${codes(zeroFps)}`,
      'every named animation is sampled at the file\'s fps; a run that picked one would measure frames nobody asked for',
    );

    const pinholesOnly = readRequirements(file('pinholes-no-fps', { spec, requirements: [], pinholes: { required: true } }));
    const invalidIdleRate = refusals(() => readRequirements(file('pinholes-bad-fps', { spec, fps: 0, requirements: [], pinholes: { required: true } })));
    say(
      'RQ199_PINHOLES_WITHOUT_FPS_READS_WITHOUT_INVENTING_A_RATE',
      pinholesOnly.fps === undefined && pinholesOnly.pinholes?.required === true && codes(invalidIdleRate).includes('field "fps"'),
      `absent rate: ${String(pinholesOnly.fps)}; invalid supplied rate: ${codes(invalidIdleRate)}`,
      'a setup-only declaration needs no sampling rate, while a supplied rate still has to be positive',
    );
    const newSampler = { kind: 'future-sampler', animation: 'new-animation' };
    const seamNoFps = refusals(() => readRequirements(file('seam-no-fps', { spec, requirements: [{ name: 'JOIN', kind: 'seam', animation: 'idle', part: 'upper', neighbour: 'lower', within_px: 1 }] })));
    say(
      'RQ200_AN_ADDED_SAMPLER_ENTERS_THE_SHARED_ANIMATION_SELECTION_WITHOUT_A_KIND_LIST',
      requirementAnimations([newSampler]).join(',') === 'new-animation' && requirementAnimations([]).length === 0 && codes(seamNoFps).includes('field "fps"'),
      `new kind: ${requirementAnimations([newSampler]).join(',')}; seam without fps: ${codes(seamNoFps)}`,
      'reader and renderer share the animation selection, so adding a measurement kind cannot require another sampling-kind list',
    );

    const strip = (r: Record<string, unknown>, ...keys: string[]): Record<string, unknown> => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k)));
    const bare = refusals(() =>
      readRequirements(
        file('no-bars', {
          ...every,
          requirements: [
            strip(every.requirements[0], 'within_px'),
            strip(every.requirements[1], 'fraction', 'tolerance', 'least_drive'),
            strip(every.requirements[2], 'within_degrees'),
            strip(every.requirements[3], 'lo_degrees', 'hi_degrees'),
            strip(every.requirements[4], 'within_ratio'),
          ],
        }),
      ),
    );
    const wantBars = ['"HAND" field "within_px"', '"VANE" field "fraction"', '"VANE" field "tolerance"', '"VANE" field "least_drive"', '"POINT" field "within_degrees"', '"SWING" field "lo_degrees"', '"SWING" field "hi_degrees"', '"BACK" field "within_ratio"'];
    say(
      'RQ03_EVERY_MISSING_BAR_IS_REFUSED_BY_NAME_IN_ONE_THROW',
      bare !== null && bare.problems.length === wantBars.length && wantBars.every((w, i) => bare.problems[i].code === 'REQUIREMENTS_FIELD' && bare.problems[i].object.endsWith(w) && bare.problems[i].detail.includes('there is no default')),
      `${bare?.problems.length ?? 0} problem(s): ${bare?.problems.map((q) => q.object).join('; ') ?? 'nothing refused'}`,
      'no bar is supplied by this package (#87): each of the eight bars the five kinds declare, taken out, is named on its own line, and one run names them all',
    );

    const typo = refusals(() => readRequirements(file('typo', { ...every, requirements: [{ ...strip(every.requirements[0], 'within_px'), within: 0.01 }] })));
    say(
      'RQ04_A_KEY_THE_FORMAT_DOES_NOT_READ_IS_REFUSED_AND_AN_ANNOTATION_IS_NOT',
      codes(typo) === 'REQUIREMENTS_FIELD requirements[0] "HAND" field "within"; REQUIREMENTS_FIELD requirements[0] "HAND" field "within_px"',
      `"within" for "within_px": ${codes(typo)}; RQ01's note, why_note and x-provenance read clean`,
      'a misspelt bar read as absent would be refused as missing and the author would not see why; the typo itself is named, beside the bar it failed to be',
    );

    const twice = refusals(() =>
      readRequirements(file('twice', { ...every, requirements: [every.requirements[0], { ...every.requirements[3], name: 'HAND' }, { ...every.requirements[3], name: 'KIND', kind: 'reach' }, { ...every.requirements[0], name: 'POINTED', point: 'middle' }] })),
    );
    say(
      'RQ05_A_NAME_USED_TWICE_AN_UNKNOWN_KIND_AND_A_POINT_THAT_IS_NEITHER_END_ARE_EACH_REFUSED',
      codes(twice) === 'REQUIREMENTS_FIELD requirements[1] field "name"; REQUIREMENTS_FIELD requirements[2] "KIND" field "kind"; REQUIREMENTS_FIELD requirements[3] "POINTED" field "point"',
      codes(twice),
      'a line is addressed by its name in check.json and on the console, so two of one name would be one line; a kind or a bone point not in the format would be measured as something else',
    );

    const cannot = refusals(() =>
      readRequirements(
        file('cannot', {
          ...every,
          requirements: [{ ...every.requirements[1], least_drive: 0 }, { ...every.requirements[4], within_ratio: 0.9 }, { ...every.requirements[3], lo_degrees: 10, hi_degrees: -10 }, { ...every.requirements[2], within_degrees: 181 }],
        }),
      ),
    );
    say(
      'RQ06_A_BAR_THAT_CANNOT_HOLD_IS_REFUSED_LEAST_DRIVE_0_RATIO_BELOW_1_LO_ABOVE_HI_AN_ANGLE_PAST_180',
      codes(cannot) === 'REQUIREMENTS_FIELD requirements[0] "VANE" field "least_drive"; REQUIREMENTS_FIELD requirements[1] "BACK" field "within_ratio"; REQUIREMENTS_FIELD requirements[2] "SWING" fields "lo_degrees", "hi_degrees"; REQUIREMENTS_FIELD requirements[3] "POINT" field "within_degrees"',
      codes(cannot),
      'at a least drive of 0 a frame where the constraint asks nothing counts and the share is 0/0 there; max(ratio, 1/ratio) is never below 1; an empty interval or an angle past 180 is a bar no frame can meet or every frame meets',
    );

    const missing = refusals(() => readRequirements(join(dir, 'absent.json')));
    const notJson = file('not-json', {});
    writeFileSync(notJson, '{ spec: ');
    const garbled = refusals(() => readRequirements(notJson));
    const wrongSpec = refusals(() => readRequirements(file('wrong-spec', { ...every, spec: 'spine-parts-requirements/0' })));
    say(
      'RQ07_A_MISSING_FILE_A_FILE_THAT_IS_NOT_JSON_AND_A_WRONG_SPEC_ARE_REFUSED',
      codes(missing) === `REQUIREMENTS_FILE ${join(dir, 'absent.json')}` && codes(garbled) === `REQUIREMENTS_FILE ${notJson}` && codes(wrongSpec) === `REQUIREMENTS_FIELD ${join(dir, 'wrong-spec.json')} field "spec"`,
      `${codes(missing)}; ${codes(garbled)}; ${codes(wrongSpec)}`,
      'the file is read before anything is built, so each way it cannot be read is a refusal naming the file',
    );

    const both = refusals(() => readRequirements(file('both', { ...every, targets: [{ bone: 'grip', animation: 'reach', at: [1, 2], keys: [{ t: 0, at: [1, 2] }] }] })));
    const backwards = refusals(() => readRequirements(file('backwards', { ...every, targets: [{ bone: 'grip', animation: 'reach', keys: [{ t: 0.5, at: [1, 2] }, { t: 0.5, at: [3, 4] }] }] })));
    say(
      'RQ08_A_TARGET_WITH_BOTH_AT_AND_KEYS_OR_WITH_KEYS_NOT_IN_TIME_ORDER_IS_REFUSED',
      codes(both) === 'REQUIREMENTS_FIELD targets[0]' && codes(backwards) === 'REQUIREMENTS_FIELD targets[0] field "keys[1].t"',
      `${codes(both)} — ${both?.problems[0].detail ?? ''}; ${codes(backwards)}`,
      'a fixed point and timed points are two statements of one placement; keys that do not advance would make "linear between them" undefined',
    );

    // Resolving against the probe rig.
    const probe = join(dir, 'probe');
    writeReqRig(probe);
    const rig = JSON.parse(readFileSync(join(probe, 'rig.json'), 'utf8')) as Record<string, unknown>;
    const motion = JSON.parse(readFileSync(join(probe, 'motion.json'), 'utf8')) as Record<string, unknown>;
    const noStretch = { ...every, requirements: every.requirements.slice(0, 4) };
    const okRead = readRequirements(file('no-stretch', noStretch));
    const resolved = refusals(() => resolveRequirements(okRead, rig, motion, 'root'));
    const meshRig = join(dir, 'mesh-rig');
    writeCheckRig(meshRig, { stretchMesh: 8 });
    const meshRead = readRequirements(file('mesh', { spec, fps: 12, requirements: [every.requirements[4]] }));
    const meshResolved = refusals(() => resolveRequirements(meshRead, JSON.parse(readFileSync(join(meshRig, 'rig.json'), 'utf8')) as Record<string, unknown>, JSON.parse(readFileSync(join(meshRig, 'motion.json'), 'utf8')) as Record<string, unknown>, 'root'));
    say(
      'RQ09_EVERY_NAME_RESOLVES_AGAINST_THE_RIG_IT_NAMES',
      resolved === null && meshResolved === null,
      `the probe rig: ${codes(resolved)}; the stretch on the check fixture's mesh "back": ${codes(meshResolved)}`,
      'the positive control for RQ10-RQ12: four kinds and a scene target against the probe rig (fixtures/reqrig.ts), the stretch against the mesh fixtures/checkrig.ts writes',
    );

    const unresolvedFile = readRequirements(
      file('unresolved', {
        spec,
        fps: REQ_FPS,
        requirements: [
          { ...every.requirements[0], bone: 'hand' },
          { ...every.requirements[1], constraint: 'vane_ik', constraint_type: 'transform' },
          { ...every.requirements[3], animation: 'wave' },
          { ...every.requirements[4], animation: 'reach', slot: 'cape' },
          { ...every.requirements[4], name: 'PLATE', animation: 'reach', slot: 'plate', attachment: 'plate' },
        ],
      }),
    );
    const unresolved = refusals(() => resolveRequirements(unresolvedFile, rig, motion, 'root'));
    say(
      'RQ10_AN_UNRESOLVED_BONE_CONSTRAINT_ANIMATION_SLOT_AND_MESH_ARE_REFUSED_TOGETHER_BY_NAME',
      unresolved !== null &&
        unresolved.problems.length === 5 &&
        unresolved.problems.every((q) => q.code === 'REQUIREMENTS_RESOLVES') &&
        unresolved.problems[0].detail.startsWith('names bone "hand", which rig.json does not declare') &&
        unresolved.problems[1].detail.startsWith('names transform constraint "vane_ik", which rig.json does not declare; it declares ik "arm_ik", ik "aim_ik", ik "vane_ik", transform "ride_tf"') &&
        unresolved.problems[2].detail.startsWith('names animation "wave", which motion.json does not declare; it declares "reach", "overreach", "sweep", "still"') &&
        unresolved.problems[3].detail === 'names slot "cape", which rig.json does not declare' &&
        unresolved.problems[4].detail === 'names mesh attachment "plate" on slot "plate", which no skin in rig.json declares; its mesh attachments are none',
      unresolved?.problems.map((q) => `${q.object}: ${q.detail.slice(0, 90)}`).join(' | ') ?? 'nothing refused',
      'everything resolves by name, and a miss is refused by name before anything is built; a constraint resolves by name AND type, as in rig-c, so an ik named as a transform is a miss; a region slot has no mesh to stretch',
    );

    const undriven = refusals(() =>
      resolveRequirements(
        readRequirements(
          file('undriven', {
            spec,
            fps: REQ_FPS,
            requirements: [
              { ...every.requirements[1], name: 'IK_MOVE', property: 'translate' },
              { ...every.requirements[1], name: 'NOT_ITS', bone: 'pointer' },
              { ...every.requirements[1], name: 'TF_TURN', constraint: 'ride_tf', constraint_type: 'transform', bone: 'rider', property: 'rotate' },
            ],
          }),
        ),
        rig,
        motion,
        'root',
      ),
    );
    say(
      'RQ11_A_FOLLOW_ON_A_PROPERTY_OR_A_BONE_ITS_CONSTRAINT_DOES_NOT_DRIVE_IS_REFUSED',
      undriven !== null &&
        undriven.problems.length === 3 &&
        undriven.problems.every((q) => q.code === 'REQUIREMENTS_CONSTRAINT_DRIVES') &&
        undriven.problems[0].detail.endsWith('an ik drives rotate only') &&
        undriven.problems[1].detail.includes('which ik constraint "vane_ik" does not constrain (its bones: "vane")') &&
        undriven.problems[2].detail.includes('whose properties drive "x"; a "to" naming rotate is required'),
      undriven?.problems.map((q) => `${q.object}: ${q.detail}`).join(' | ') ?? 'nothing refused',
      "#87: a follow naming a property the constraint does not drive is refused — an ik drives rotate; a transform drives a property only when a `to` names it (rig-c's A48 reads a mix only for a property the constraint drives); and a bone the constraint does not hold is asked nothing by it",
    );

    const offRoot = (targets: Array<Record<string, unknown>>, m: Record<string, unknown> = motion): PartsError | null =>
      refusals(() => resolveRequirements(readRequirements(file(`targets-${targets.length}-${String(targets[0].bone)}`, { ...noStretch, targets })), rig, m, 'root'));
    const underArm = offRoot([{ bone: 'lower', animation: 'reach', at: [1, 2] }]);
    const onRoot = offRoot([{ bone: 'root', animation: 'reach', at: [1, 2] }]);
    const unread = offRoot([{ bone: 'grip', animation: 'still', at: [1, 2] }]);
    const late = offRoot([{ bone: 'grip', animation: 'reach', keys: [{ t: 0, at: [1, 2] }, { t: 2, at: [3, 4] }] }]);
    const rootKeyed = JSON.parse(JSON.stringify(motion)) as { animations: Record<string, { tracks: unknown[] }> };
    rootKeyed.animations.reach.tracks.push({ bone: 'root', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 1, v: [1] }] });
    const movedRoot = offRoot([{ bone: 'grip', animation: 'reach', at: [1, 2] }], rootKeyed as unknown as Record<string, unknown>);
    say(
      'RQ12_A_SCENE_TARGET_OFF_THE_ROOT_ON_THE_ROOT_READ_BY_NOTHING_OUT_OF_TIME_OR_UNDER_A_MOVING_ROOT_IS_REFUSED_SAYING_WHY',
      codes(underArm) === 'REQUIREMENTS_TARGET_PARENT targets[0] (bone "lower", animation "reach")' &&
        (underArm?.problems[0].detail.includes('a stage point is not a local offset under a moving parent') ?? false) &&
        codes(onRoot) === 'REQUIREMENTS_TARGET_PARENT targets[0] (bone "root", animation "reach")' &&
        codes(unread) === 'REQUIREMENTS_TARGET targets[0] (bone "grip", animation "still")' &&
        codes(late) === 'REQUIREMENTS_TARGET targets[0] (bone "grip", animation "reach")' &&
        (late?.problems[0].detail.includes('t = 2s') ?? false) &&
        codes(movedRoot) === 'REQUIREMENTS_TARGET_PARENT targets[0] (bone "grip", animation "reach")' &&
        (movedRoot?.problems[0].detail.includes('keys the root "root"') ?? false),
      [underArm, onRoot, unread, late, movedRoot].map((e) => e?.problems.map((q) => q.detail).join(' / ') ?? 'nothing refused').join(' | '),
      "#87 rule 4: a scene target is a bone parented to the root, given a stage point; under any other parent, or under a root that is not at rest or that the animation moves, the point is not the bone's position, and a placement no requirement reads moves nothing that is measured",
    );

    // The copies, as values.
    const H = REQ_STAGE.height;
    const plantedMotion = JSON.parse(JSON.stringify(motion)) as { animations: Record<string, { tracks: Array<Record<string, unknown>> }> };
    plantedMotion.animations.reach.tracks.push({ bone: 'grip', property: 'translatey', keys: [{ t: 0, v: [0] }, { t: 1, v: [5] }] });
    const rigBefore = JSON.stringify(rig);
    const motionBefore = JSON.stringify(plantedMotion);
    const from = stageOf(REACH_FROM, SHOULDER.y);
    const to = stageOf(REACH_TO, SHOULDER.y);
    const placed = placeTargets(rig, plantedMotion as unknown as Record<string, unknown>, [{ bone: 'grip', animation: 'reach', points: [{ t: 0, x: from[0], y: from[1] }, { t: 1, x: to[0], y: to[1] }] }, { bone: 'lure', animation: 'still', points: [{ t: null, x: 1, y: 2 }] }], 'reach', REQ_STAGE);
    const pGrip = (placed.rig.bones as Array<Record<string, unknown>>).find((b) => b.name === 'grip');
    const pTracks = (placed.motion.animations as Record<string, { tracks: Array<Record<string, unknown>> }>).reach.tracks.filter((t) => t.bone === 'grip');
    const pLure = (placed.rig.bones as Array<Record<string, unknown>>).find((b) => b.name === 'lure');
    const fixedOnly = placeTargets(rig, motion, [{ bone: 'lure', animation: 'still', points: [{ t: null, x: 1, y: 2 }] }], 'still', REQ_STAGE);
    const fLure = (fixedOnly.rig.bones as Array<Record<string, unknown>>).find((b) => b.name === 'lure');
    say(
      'RQ13_A_PLACED_TARGET_IS_ITS_FIRST_POINT_AT_SETUP_AND_TRANSLATE_KEYS_FROM_IT_THROUGH_THE_Y_DOOR_ON_A_COPY',
      pGrip?.x === REACH_FROM &&
        pGrip.y === SHOULDER.y &&
        pTracks.length === 1 &&
        JSON.stringify(pTracks[0]) === JSON.stringify({ bone: 'grip', property: 'translate', keys: [{ t: 0, v: [0, 0] }, { t: 1, v: [REACH_TO - REACH_FROM, 0] }] }) &&
        pLure?.x === (rig.bones as Array<Record<string, unknown>>).find((b) => b.name === 'lure')?.x &&
        fLure?.x === 1 + REQ_STAGE.x &&
        fLure.y === REQ_STAGE.y + cropToSpineY(2, H) &&
        (fixedOnly.motion.animations as Record<string, { tracks: Array<Record<string, unknown>> }>).still.tracks.every((t) => t.bone !== 'lure') &&
        JSON.stringify(rig) === rigBefore &&
        JSON.stringify(plantedMotion) === motionBefore,
      `grip at setup ${pGrip?.x},${pGrip?.y} (world ${REACH_FROM},${SHOULDER.y} by hand); its tracks on reach ${JSON.stringify(pTracks)}; lure untouched for reach; a fixed point puts lure at ${fLure?.x},${fLure?.y} with no track; inputs ${JSON.stringify(rig) === rigBefore && JSON.stringify(plantedMotion) === motionBefore ? 'unchanged' : 'CHANGED'}`,
      "stage (x, y) is world (stage.x + x, stage.y + cropToSpineY(y, H)) under a root at rest; the first point is the setup so 'the first held before' is the setup pose, the rest are translate keys relative to it, and the planted translatey track the scene overrides is dropped — the rig under test is a value never written to",
    );

    const keyed = JSON.parse(JSON.stringify(motion)) as { animations: Record<string, { ik?: Array<{ constraint: string; keys: Array<Record<string, unknown>> }> }> };
    for (const k of keyed.animations.sweep.ik?.[0].keys ?? []) {
      k.softness = 2;
      k.curve = [0.1, 0.2, 0.3, 0.8, 0.1, 5, 0.3, 7];
    }
    keyed.animations.reach.ik = [{ constraint: 'vane_ik', keys: [{ t: 0, mix: 0.25 }, { t: 1, mix: 0.25 }] }];
    const keyedBefore = JSON.stringify(keyed);
    const vaneFollow = okRead.requirements[1] as Extract<(typeof okRead.requirements)[number], { kind: 'follow' }>;
    const sweepFollow = { ...vaneFollow, animation: 'sweep' };
    const rel = forceMix(rig, keyed as unknown as Record<string, unknown>, sweepFollow, 0);
    const relVane = (rel.rig.constraints as Array<Record<string, unknown>>).find((c) => c.name === 'vane_ik');
    const relKeys = (rel.motion.animations as typeof keyed.animations).sweep.ik?.[0].keys ?? [];
    const relReach = (rel.motion.animations as typeof keyed.animations).reach.ik?.[0].keys ?? [];
    const rideFollow = { ...vaneFollow, name: 'RIDE', constraint: 'ride_tf', constraint_type: 'transform' as const, bone: 'rider', property: 'translate' as const };
    const declaredRig = { ...rig, invariants: { consumerDrivenMix: [{ constraint: 'ride_tf', type: 'transform', why: 'a dial' }, { constraint: 'vane_ik', type: 'ik', why: 'a dial' }] } };
    const fullRide = forceMix(declaredRig, motion, rideFollow, 1);
    const ride = (fullRide.rig.constraints as Array<Record<string, unknown>>).find((c) => c.name === 'ride_tf');
    say(
      'RQ14_FORCING_A_MIX_SETS_IT_IN_THE_RIG_AND_IN_EVERY_KEY_OF_THAT_ANIMATION_AND_FLATTENS_ITS_CURVE_CHANNEL_ONLY',
      relVane?.mix === 0 &&
        relKeys.length === 3 &&
        relKeys.every((k) => k.mix === 0 && k.softness === 2 && JSON.stringify(k.curve) === JSON.stringify([0.1, 0, 0.3, 0, 0.1, 5, 0.3, 7])) &&
        JSON.stringify(relReach) === JSON.stringify([{ t: 0, mix: 0.25 }, { t: 1, mix: 0.25 }]) &&
        JSON.stringify(keyed) === keyedBefore &&
        ride?.mixX === 1 &&
        ride.mixY === 1 &&
        JSON.stringify((fullRide.rig.invariants as Record<string, unknown>).consumerDrivenMix) === JSON.stringify([{ constraint: 'vane_ik', type: 'ik', why: 'a dial' }]),
      `released vane_ik: rig mix ${String(relVane?.mix)}, sweep keys ${JSON.stringify(relKeys)}; reach keys ${JSON.stringify(relReach)}; full ride_tf mixX ${String(ride?.mixX)} mixY ${String(ride?.mixY)}, consumerDrivenMix left ${JSON.stringify((fullRide.rig.invariants as Record<string, unknown>).consumerDrivenMix)}`,
      "#87's released and full poses differ from the rig in one mix: an ik's mix (curve channel 0), a transform's mixX and mixY for translate (channels 1, 2) — every key of that animation holds the forced value, its curve's two value numbers with it, while softness, the softness channel (5, 7) and the other animation's keys stay; at 1 the constraint rests live, so its consumer-driven declaration (and only its own) is dropped, as rig-c refuses one that exempts nothing",
    );

    const a47 = (name: string): string => `FAIL  A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT: ik constraint "${name}" has mix 0 at setup and none of the 4 animation keys its mix above 0`;
    const a48 = 'FAIL  A48_TRANSFORM_CONSTRAINT_NOT_MUTED_THROUGHOUT: transform constraint "ride_tf" drives x and has mixX 0 at setup';
    const doorRig = declareConsumerDriven(rig, sweepFollow);
    say(
      'RQ15_THE_RELEASED_COPY_TAKES_RIGC_S_DOOR_ONLY_ON_RIGC_S_OWN_MUTED_REFUSAL_OF_THAT_CONSTRAINT',
      mutedOnly([a47('vane_ik')], sweepFollow) &&
        mutedOnly([a48], rideFollow) &&
        !mutedOnly([a47('vane_ik'), 'FAIL  A19_OVERLAY_PNGS_HAVE_ALPHA: slot "plate"'], sweepFollow) &&
        !mutedOnly([a47('arm_ik')], sweepFollow) &&
        !mutedOnly([a47('vane_ik')], rideFollow) &&
        !mutedOnly([], sweepFollow) &&
        JSON.stringify((doorRig.invariants as Record<string, unknown>).consumerDrivenMix) === JSON.stringify([{ constraint: 'vane_ik', type: 'ik', why: `rig-parts check --requirements: the released pose of follow requirement "VANE" forces this mix to 0 on a throwaway copy; the rig under test is not altered` }]) &&
        JSON.stringify(rig) === rigBefore,
      `A47 alone on vane_ik: ${mutedOnly([a47('vane_ik')], sweepFollow)}; A48 alone on ride_tf: ${mutedOnly([a48], rideFollow)}; with an A19 beside it: ${mutedOnly([a47('vane_ik'), 'FAIL  A19_OVERLAY_PNGS_HAVE_ALPHA: slot "plate"'], sweepFollow)}; on another constraint: ${mutedOnly([a47('arm_ik')], sweepFollow)}; the copy declares ${JSON.stringify((doorRig.invariants as Record<string, unknown>).consumerDrivenMix)}`,
      "the released pose fails rig-c's A47/A48 by construction; its door is invariants.consumerDrivenMix, taken on the throwaway copy only and only when rigc's gate refused that copy for that constraint and for nothing else — any other red line is rigc's verdict on the copy and is reported as such",
    );

    // Measures, on hand-built poses.
    const facts = { lengths: new Map([['b', 3], ['t', 0], ['z', 0]]), parents: new Map<string, string | null>([['b', null], ['t', null], ['z', null]]), stage: REQ_STAGE };
    const contactPoses = handPoses('hand', { b: { setup: worldAt(3, 4, 0), frames: [worldAt(3, 4, 0), worldAt(0, 0, 0), worldAt(3, 0, 0)] }, t: still(worldAt(0, 0, 0), 3), z: still(worldAt(0, 0, 0), 3) });
    const at34 = stageOf(3, 4);
    const contact = (within: number, extra: Record<string, unknown> = {}): RequirementLine =>
      contactLine({ name: 'C', kind: 'contact', animation: 'a', bone: 'b', point: 'origin', target: { stage: at34 }, within_px: within, ...extra } as Parameters<typeof contactLine>[0], contactPoses, facts);
    const cPass = contact(5);
    const cFail = contact(4.999);
    const cTip = contact(1, { bone: 'z', point: 'tip' });
    const cTargetTip = contact(1, { target: { bone: 't', point: 'tip' } });
    say(
      'RQ16_CONTACT_IS_THE_LARGEST_DISTANCE_AND_ITS_FRAME_A_3_4_5_TRIANGLE_BY_HAND_AND_A_TIP_ON_A_ZERO_LENGTH_BONE_IS_NOT_MEASURABLE',
      cPass.status === 'PASS' && cPass.largest_px === 5 && cPass.at === 'frame 1 (t = 0.25s)' && cFail.status === 'FAIL' && cTip.status === 'NOT MEASURABLE' && cTargetTip.status === 'NOT MEASURABLE' && String(cTargetTip.reason).includes('bone "t", whose length is 0'),
      `within 5: ${cPass.status} ${String(cPass.largest_px)} at ${String(cPass.at)}; within 4.999: ${cFail.status}; a tip on "z" (length 0): ${cTip.status} — ${String(cTip.reason)}; against the tip of "t": ${cTargetTip.status}`,
      'the origin at (3,4), (0,0), (3,0) against the stage point that is world (3,4): distances 0, 5, 4, so 5 at frame 1; a bone of length 0 has no tip on either side of the contact (#87: not measurable, never a pass)',
    );

    const aimPoses = handPoses('hand', { b: still(worldAt(0, 0, 0), 3), t: { setup: worldAt(1, 1, 0), frames: [worldAt(1, 1, 0), worldAt(0, 0, 0), worldAt(2, 0, 0)] }, z: still(worldAt(0, 0, 0), 3) });
    const aim = (within: number, extra: Record<string, unknown> = {}, p: Poses = aimPoses): RequirementLine =>
      aimLine({ name: 'A', kind: 'aim', animation: 'a', bone: 'b', target: { bone: 't', point: 'origin' }, within_degrees: within, ...extra } as Parameters<typeof aimLine>[0], p, facts);
    const aPass = aim(45.000001);
    const aFail = aim(44.9);
    const onOrigin = aim(1, {}, handPoses('hand', { b: still(worldAt(0, 0, 0), 2), t: still(worldAt(0, 0, 0), 2) }));
    const zeroAxis = aim(1, { bone: 'z' });
    say(
      'RQ17_AIM_IS_THE_ANGLE_TO_THE_LINE_A_FRAME_WITH_NO_LINE_IS_NOT_MEASURED_AND_NO_LINE_AT_ALL_IS_NOT_MEASURABLE',
      aPass.status === 'PASS' &&
        Math.abs(Number(aPass.largest_degrees) - 45) < 1e-6 &&
        aPass.at === 'frame 0 (t = 0s)' &&
        aPass.frames === 2 &&
        JSON.stringify(aPass.frames_not_measurable) === '[1]' &&
        aFail.status === 'FAIL' &&
        !('largest_px' in aPass) &&
        onOrigin.status === 'NOT MEASURABLE' &&
        zeroAxis.status === 'NOT MEASURABLE',
      `${aPass.status} ${String(aPass.largest_degrees)} at ${String(aPass.at)} over ${String(aPass.frames)} frame(s), not measurable ${JSON.stringify(aPass.frames_not_measurable)}; at 44.9: ${aFail.status}; target on the origin throughout: ${onOrigin.status} — ${String(onOrigin.reason)}; on a bone of length 0: ${zeroAxis.status}`,
      'the axis (1,0) against targets (1,1), (0,0), (2,0): 45, no line, 0 degrees; no distance is a figure of an aim (#87: the tip distance is not judged)',
    );

    const rangePoses = handPoses('hand', {
      p: { setup: worldAt(0, 0, 30), frames: [worldAt(0, 0, 30), worldAt(0, 0, 30), worldAt(0, 0, 170)] },
      c: { setup: worldAt(0, 0, 40), frames: [worldAt(0, 0, 50), worldAt(0, 0, 30), worldAt(0, 0, -170)] },
    });
    const rFacts = { lengths: new Map<string, number>(), parents: new Map<string, string | null>([['p', null], ['c', 'p']]), stage: REQ_STAGE };
    const range = (bone: string, lo: number, hi: number): RequirementLine => rangeLine({ name: 'R', kind: 'range', animation: 'a', bone, lo_degrees: lo, hi_degrees: hi }, rangePoses, rFacts);
    // The bars sit 1e-6 outside the hand values: the transforms are cos/sin of the angles, so a figure is its hand value to the last bits only.
    const rIn = range('c', -10.000001, 10.000001);
    const rOut = range('c', -9, 10.000001);
    const rRoot = range('p', -0.000001, 140.000001);
    const near = (v: unknown, w: number): boolean => Math.abs(Number(v) - w) < 1e-9;
    say(
      'RQ18_RANGE_IS_THE_ROTATION_FROM_THE_PARENT_LESS_SETUP_SIGNED_SHORTEST_THE_ROOT_S_PARENT_THE_WORLD',
      rIn.status === 'PASS' && near(rIn.least_degrees, -10) && rIn.least_at === 'frame 1 (t = 0.25s)' && near(rIn.greatest_degrees, 10) && rIn.greatest_at === 'frame 0 (t = 0s)' && rOut.status === 'FAIL' && rRoot.status === 'PASS' && near(rRoot.greatest_degrees, 140),
      `child: ${rIn.status}, least ${String(rIn.least_degrees)} at ${String(rIn.least_at)}, greatest ${String(rIn.greatest_degrees)} at ${String(rIn.greatest_at)}; at [-9, 10] ${rOut.status}; the parent against the world: greatest ${String(rRoot.greatest_degrees)}`,
      'setup 40 - 30 = 10; frames 50 - 30 = 20, 30 - 30 = 0, and -170 - 170 = 20 by the shortest angle (not -340): less 10, that is 10, -10, 10; the root reads its world rotation, 30, 30, 170 less 30',
    );

    const tr = (x: number): BoneWorld => worldAt(x, 0, 0);
    const declaredT = handPoses('as declared', { k: { setup: tr(0), frames: [tr(1), tr(2), tr(0.5)] } });
    const releasedT = handPoses('released', { k: still(tr(0), 3) });
    const fullT = handPoses('full', { k: { setup: tr(0), frames: [tr(2), tr(4), tr(0.5)] } });
    const follow = (property: 'rotate' | 'translate', m: number, f = 0.5): Parameters<typeof followLine>[0] => ({ name: 'F', kind: 'follow', animation: 'a', constraint: 'c', constraint_type: 'transform', bone: 'k', property, fraction: f, tolerance: 0.001, least_drive: m });
    const fT = followLine(follow('translate', 1), declaredT, releasedT, fullT);
    const fNone = followLine(follow('translate', 5), declaredT, releasedT, fullT);
    say(
      'RQ19_FOLLOW_IS_THE_LEAST_SQUARES_SHARE_OVER_THE_FRAMES_THAT_REACH_THE_LEAST_DRIVE_AND_NONE_IS_NOT_MEASURABLE',
      fT.status === 'PASS' &&
        fT.fraction_measured === 0.5 &&
        fT.frames_counted === 2 &&
        fT.largest_drive_px === 4 &&
        fT.largest_drive_at === 'frame 1 (t = 0.25s)' &&
        fT.largest_residual_px === 0 &&
        fNone.status === 'NOT MEASURABLE' &&
        fNone.largest_drive_px === 4 &&
        String(fNone.reason).includes('least drive 5 px'),
      `m 1: ${fT.status} F ${String(fT.fraction_measured)} over ${String(fT.frames_counted)} frame(s), largest drive ${String(fT.largest_drive_px)} at ${String(fT.largest_drive_at)}, residual ${String(fT.largest_residual_px)}; m 5: ${fNone.status} — ${String(fNone.reason)}`,
      '#87 to the letter: drives 2, 4, 0.5 (released at 0, full at 2, 4, 0.5); taken 1, 2, 0.5; with m = 1 the third frame does not count, F = (1x2 + 2x4) / (4 + 16) = 0.5 — had it counted, its full follow would pull F to 10.25/20.25; with m = 5 no frame counts and the line prints the largest drive asked, 4',
    );

    const rot = (deg: number): BoneWorld => worldAt(0, 0, deg);
    const wrapF = followLine(follow('rotate', 1), handPoses('d', { k: { setup: rot(0), frames: [rot(180)] } }), handPoses('r', { k: { setup: rot(0), frames: [rot(170)] } }), handPoses('f', { k: { setup: rot(0), frames: [rot(-170)] } }));
    const wideF = followLine(follow('rotate', 1), handPoses('d', { k: { setup: rot(0), frames: [rot(50)] } }), handPoses('r', { k: { setup: rot(0), frames: [rot(0)] } }), handPoses('f', { k: { setup: rot(0), frames: [rot(100)] } }));
    say(
      'RQ20_A_ROTATE_FOLLOW_TAKES_SIGNED_SHORTEST_DIFFERENCES_AND_NOTES_A_DRIVE_OVER_90',
      wrapF.status === 'PASS' && near(wrapF.fraction_measured, 0.5) && near(wrapF.largest_drive_degrees, 20) && !('note' in wrapF) && wideF.status === 'PASS' && near(wideF.fraction_measured, 0.5) && String(wideF.note).includes('exceeds 90 degrees'),
      `170 -> -170 with the bone at 180: F ${String(wrapF.fraction_measured)}, drive ${String(wrapF.largest_drive_degrees)}, note ${String(wrapF.note ?? 'none')}; 0 -> 100 at 50: F ${String(wideF.fraction_measured)}, note ${String(wideF.note ?? 'none')}`,
      'a drive across the ±180 seam is 20 degrees, not -340, and the bone halfway along it at 180 takes 10 of them; over 90 the line says a drive beyond 180 would not be told from its complement (#87)',
    );

    const square = { slot: 's', attachment: 'm', vertices: [0, 0, 2, 0, 2, 2, 0, 2], triangles: [0, 1, 2, 2, 3, 0] };
    const geomFrames = [
      { index: 0, attachments: [{ slot: 's', attachment: 'm', vertices: [0, 0, 2, 0, 2, 2, 0, 2] }] },
      { index: 1, attachments: [{ slot: 's', attachment: 'm', vertices: [0, 0, 3, 0, 3, 2, 0, 2] }] },
    ];
    const sPoses = handPoses('hand', { b: still(worldAt(0, 0, 0), 2) });
    const stretch = (within: number, rest = [square], frames = geomFrames): RequirementLine => stretchRequirementLine({ name: 'S', kind: 'stretch', animation: 'a', slot: 's', attachment: 'm', within_ratio: within }, rest, frames, sPoses);
    const sPass = stretch(1.5);
    const sFail = stretch(1.49);
    const sDegenerate = stretch(2, [{ ...square, vertices: [0, 0, 0, 0, 2, 2, 0, 2] }]);
    const sHidden = stretch(2, [square], [{ index: 0, attachments: [] }]);
    const sAbsent = stretch(2, []);
    const sSqueeze = stretch(1.9, [square], [geomFrames[0], { index: 1, attachments: [{ slot: 's', attachment: 'm', vertices: [0, 0, 1, 0, 1, 2, 0, 2] }] }]);
    say(
      'RQ21_STRETCH_IS_TEXTURE_STRETCH_S_OWN_PER_MESH_FIGURE_AND_AN_EDGE_OR_A_MESH_NOT_THERE_IS_NOT_MEASURABLE',
      sPass.status === 'PASS' &&
        sPass.severity === 1.5 &&
        sPass.at === 'frame 1 (t = 0.25s)' &&
        sFail.status === 'FAIL' &&
        sSqueeze.status === 'FAIL' &&
        sSqueeze.severity === 2 &&
        sSqueeze.min_ratio === 0.5 &&
        [sDegenerate, sHidden, sAbsent].every((l) => l.status === 'NOT MEASURABLE'),
      `${sPass.status} severity ${String(sPass.severity)} at ${String(sPass.at)}, ${String(sPass.worst)}; at 1.49 ${sFail.status}; squeezed to 1x2: severity ${String(sSqueeze.severity)} (min ratio ${String(sSqueeze.min_ratio)}) against 1.9, ${sSqueeze.status}; a rest edge of length 0: ${sDegenerate.status}; no frame shows it: ${sHidden.status}; no such mesh in the rest pose: ${sAbsent.status}`,
      "a 2x2 square stretched to 3x2: edge 0-1 is 1.5 times its rest length; squeezed to 1x2 it is 0.5, which is a severity of 2 (compression distorts as stretch does) — the figure TEXTURE_STRETCH's stretchFigures and stretchSeverity give (imported, not rewritten — #87); a ratio with no rest length, or a mesh no frame shows, is undefined",
    );

    // Issue #321: `heldBy` is called once, with the worst edge, and its text lands in `held_by` and in the FAIL's
    // problem; absent, the line is the one it was (no key). Planted: a squeeze makes another edge the worst, and the
    // text follows it.
    const heldAsked: string[] = [];
    const heldText = (e: readonly number[]): string => {
      heldAsked.push(e.join('-'));
      return `held ${e.join('-')}`;
    };
    const stretchReq = { name: 'S', kind: 'stretch', animation: 'a', slot: 's', attachment: 'm', within_ratio: 1.49 } as const;
    const hFail = stretchRequirementLine(stretchReq, [square], geomFrames, sPoses, heldText);
    const hSqueeze = stretchRequirementLine({ ...stretchReq, within_ratio: 1.9 }, [square], [geomFrames[0], { index: 1, attachments: [{ slot: 's', attachment: 'm', vertices: [0, 0, 2, 0, 2, 1, 0, 1] }] }], sPoses, heldText);
    const hProblem = requirementProblem(stretchReq, hFail);
    const plainProblem = requirementProblem(stretchReq, sFail);
    say(
      'RQ56_A_STRETCH_LINE_CARRIES_THE_WORST_EDGE_S_HELD_BY_TEXT_AND_WITHOUT_ONE_IS_THE_LINE_IT_WAS',
      heldAsked.join(',') === '0-1,1-2' &&
        hFail.held_by === 'held 0-1' &&
        String(hFail.worst).includes('edge 0-1,') &&
        hSqueeze.held_by === 'held 1-2' &&
        String(hSqueeze.worst).includes('edge 1-2,') &&
        Object.keys(hFail).join() === [...Object.keys(sFail).slice(0, Object.keys(sFail).indexOf('worst') + 1), 'held_by', ...Object.keys(sFail).slice(Object.keys(sFail).indexOf('worst') + 1)].join() &&
        !('held_by' in sFail) &&
        hProblem?.detail === plainProblem?.detail.replace(`${String(sFail.worst)};`, `${String(sFail.worst)}; held 0-1;`),
      `asked ${heldAsked.join(', ')}; stretched: ${String(hFail.worst)} -> ${String(hFail.held_by)}; squeezed in y: ${String(hSqueeze.worst)} -> ${String(hSqueeze.held_by)}; keys ${Object.keys(hFail).join(',')}; problem: ${hProblem?.detail ?? 'none'}`,
      'the 2x2 square stretched to 3x2 is worst at edge 0-1 (1.5); squeezed to 2x1 instead, the vertical edge 1-2 is worst (0.5, severity 2): the text is asked of the edge the figure names, once per line, and sits right after `worst`; with no heldBy the line and its problem are the ones written before #321',
    );

    const asFile = (rs: RequirementsFile['requirements']): RequirementsFile => ({ path: 'x', fps: REQ_FPS, targets: [], requirements: rs, not_planted: [], not_swinging: [], rises: [], rests: [], may_fold: [] });
    const two = asFile([okRead.requirements[0], okRead.requirements[3]]);
    const lines = new Map<string, RequirementLine>([['HAND', cFail], ['SWING', cTip]]);
    const pFail = requirementProblem(okRead.requirements[0], cFail);
    const pNm = requirementProblem(okRead.requirements[3], cTip);
    const pPass = requirementProblem(okRead.requirements[0], cPass);
    const sum = requirementsSummary(two, lines);
    say(
      'RQ22_A_FAIL_AND_A_NOT_MEASURABLE_ARE_PROBLEMS_BY_NAME_A_PASS_IS_NONE_AND_THE_SUMMARY_KEEPS_THE_FOUR_OUTCOMES_APART',
      pFail?.code === 'CHECK_REQUIREMENT_MET' &&
        pFail.object === 'requirement "HAND" (contact, animation "reach")' &&
        pFail.detail.endsWith('<= 0.01 px is required') &&
        pNm?.code === 'CHECK_REQUIREMENT_MEASURABLE' &&
        pNm.detail.endsWith('a declared requirement that was not measured is not green') &&
        pPass === null &&
        summaryText(sum) === `requirements: 2 declared — 1 measured (0 PASS, 1 FAIL), 1 NOT MEASURABLE; not declared: ${REQUIREMENT_KINDS.filter((k) => k !== 'contact' && k !== 'range').join(', ')}`,
      `${pFail?.code}: ${pFail?.detail}; ${pNm?.code}; PASS -> ${String(pPass)}; "${summaryText(sum)}"`,
      'not declared is a fact the summary states, not a pass and not a skip; refused never reaches a line; not measurable and measured are counted apart, and only a PASS is not a problem',
    );

    // A composed rig (issue #93, #87): one character's bone as another's target needs nothing new — it resolves by the name the composed rig gives it.
    const composed = join(dir, 'composed');
    writeComposedRig(composed, 3);
    const cRig = JSON.parse(readFileSync(join(composed, 'rig.json'), 'utf8')) as Record<string, unknown>;
    const cMotion = JSON.parse(readFileSync(join(composed, 'motion.json'), 'utf8')) as Record<string, unknown>;
    const across = (bone: string): PartsError | null =>
      refusals(() => resolveRequirements(readRequirements(file(`across-${bone}`, { spec, fps: REQ_FPS, requirements: [{ name: 'A_HOLDS_B', kind: 'contact', animation: 'greet', bone: 'a_lower', point: 'tip', target: { bone, point: 'origin' }, within_px: 0.01 }] })), cRig, cMotion, 'root'));
    const acrossOk = across('b_hand');
    const acrossBare = across('hand');
    say(
      'RQ23_A_REQUIREMENT_ON_ANOTHER_CHARACTER_S_BONE_RESOLVES_BY_ITS_COMPOSED_NAME_AND_ITS_BARE_NAME_IS_REFUSED',
      acrossOk === null && codes(acrossBare) === 'REQUIREMENTS_RESOLVES requirement "A_HOLDS_B" (contact) target' && (acrossBare?.problems[0].detail.includes('"b_hand"') ?? false),
      `"b_hand": ${codes(acrossOk)}; "hand": ${codes(acrossBare)} — ${acrossBare?.problems[0].detail.slice(0, 160) ?? ''}`,
      "#87: in a rig composed of several characters a target can simply be another character's bone, named as the composed rig names it — so it resolves as any bone does, and the unprefixed name a single character would use is a miss named with the composed names",
    );

    // Issue #540: a contact or an aim held against its own bone reads 0 by construction (or, an aim at its own origin, no
    // line at all), so it is refused by the reader, beside the file's other refusals, before anything is built. The probe
    // rig has no `hip`: `lower` (under `upper`, under the root) stands in for the issue's non-root bone, and `pointer`
    // (length POINTER_LEN) for its aimed bone.
    type SelfRun = { status: number; out: string; outDir: string };
    const selfRun = (label: string, requirements: Array<Record<string, unknown>>): SelfRun => {
      const root = join(dir, `self-${label}`);
      writeReqRig(join(root, 'rig'));
      writeRequirements(join(root, 'req.json'), { requirements });
      const r = runCli(['check', '--rig', join(root, 'rig'), '--out', join(root, 'out'), '--requirements', join(root, 'req.json')]);
      return { status: r.status, out: r.out, outDir: join(root, 'out') };
    };
    const nothingWritten = (r: SelfRun): boolean => !existsSync(r.outDir) || readdirSync(r.outDir).length === 0;
    const failLines = (r: SelfRun): string[] => r.out.split('\n').filter((l) => l.startsWith('  FAIL  ')).map((l) => l.trim());
    const selfRoot = { name: 'ROOT_SELF', kind: 'contact', animation: 'reach', bone: 'root', point: 'origin', target: { bone: 'root', point: 'origin' }, within_px: 0.01 };
    const selfLower = { name: 'LOWER_SELF', kind: 'contact', animation: 'reach', bone: 'lower', point: 'origin', target: { bone: 'lower', point: 'origin' }, within_px: 0.01 };
    const selfAim = { name: 'POINTER_SELF', kind: 'aim', animation: 'reach', bone: 'pointer', target: { bone: 'pointer', point: 'tip' }, within_degrees: 0.01 };
    const singles = [selfRoot, selfLower, selfAim].map((r) => ({ name: r.name, run: selfRun(r.name.toLowerCase(), [r]) }));
    const wantSelf = (n: string): string => `FAIL  REQUIREMENTS_SELF_TARGET: requirements[0] "${n}" field "target"`;
    say(
      'RQ57_A_CONTACT_ON_ITS_OWN_BONE_AND_POINT_AND_AN_AIM_AT_ITS_OWN_TIP_ARE_EACH_REFUSED_BY_NAME_AND_CHECK_WRITES_NOTHING',
      singles.every(({ name, run }) => run.status === 1 && failLines(run).length === 1 && failLines(run)[0].startsWith(wantSelf(name)) && failLines(run)[0].includes('measures 0 by construction') && nothingWritten(run) && !run.out.includes('gate rig-play')),
      singles.map(({ name, run }) => `${name}: exit ${run.status}; ${failLines(run).join(' | ') || 'no FAIL line'}; out ${nothingWritten(run) ? 'empty' : 'WRITTEN'}`).join(' || '),
      "issue #540's three rows, each alone on the probe rig (contact root origin / root origin; lower origin / lower origin for the issue's hip; aim pointer / pointer tip): each read PASS at 0 before, a figure no rig could miss — now each is refused by name with exit 1 before rigc builds anything, and check's out directory has no entry",
    );

    const together = selfRun('together', [selfRoot, selfLower, selfAim]);
    const tLines = failLines(together);
    say(
      'RQ58_THE_THREE_SELF_TARGETS_PLANTED_TOGETHER_ARE_NAMED_IN_ONE_THROW',
      together.status === 1 &&
        tLines.length === 3 &&
        tLines[0].startsWith('FAIL  REQUIREMENTS_SELF_TARGET: requirements[0] "ROOT_SELF" field "target"') &&
        tLines[1].startsWith('FAIL  REQUIREMENTS_SELF_TARGET: requirements[1] "LOWER_SELF" field "target"') &&
        tLines[2].startsWith('FAIL  REQUIREMENTS_SELF_TARGET: requirements[2] "POINTER_SELF" field "target"') &&
        together.out.includes('refused: 3 problem(s)') &&
        nothingWritten(together),
      `exit ${together.status}; ${tLines.length} FAIL line(s): ${tLines.map((l) => l.slice(0, 90)).join(' | ')}; out ${nothingWritten(together) ? 'empty' : 'WRITTEN'}`,
      'readers collect every problem and throw once: the three rows in one file are three lines of one refusal, not the first of them',
    );

    // The positive controls' lines are the text check printed for the same two requirements before issue #540 (captured
    // on the unpatched reader): 39.357337 px is the measured distance from the lower arm's tip to `far`'s origin at frame
    // 0, and 10 px is LOWER_LEN, the lower arm's own length.
    const kept = selfRun('kept', [
      { name: 'HAND_ON_FAR', kind: 'contact', animation: 'reach', bone: 'lower', point: 'tip', target: { bone: 'far', point: 'origin' }, within_px: 100 },
      { name: 'LOWER_SPAN', kind: 'contact', animation: 'reach', bone: 'lower', point: 'tip', target: { bone: 'lower', point: 'origin' }, within_px: LOWER_LEN + 0.01 },
    ]);
    const keptLine = (n: string): string => kept.out.split('\n').find((l) => l.startsWith(`  ${n}: `))?.trim() ?? `no ${n} line`;
    const wantFar = 'HAND_ON_FAR: PASS — kind contact; animation reach; of bone "lower" tip; against bone "far" origin; frames 5; largest_px 39.357337; at frame 0 (t = 0s); within_px 100';
    const wantSpan = `LOWER_SPAN: PASS — kind contact; animation reach; of bone "lower" tip; against bone "lower" origin; frames 5; largest_px ${LOWER_LEN}; at frame 0 (t = 0s); within_px ${LOWER_LEN + 0.01}`;
    say(
      'RQ59_A_CONTACT_BETWEEN_TWO_BONES_AND_A_TIP_AGAINST_ITS_OWN_ORIGIN_READ_AS_BEFORE',
      keptLine('HAND_ON_FAR') === wantFar && keptLine('LOWER_SPAN') === wantSpan && !kept.out.includes('REQUIREMENTS_SELF_TARGET'),
      `exit ${kept.status}; ${keptLine('HAND_ON_FAR')} | ${keptLine('LOWER_SPAN')}`,
      "the positive control for RQ57-RQ60: the rule is the same bone AND the same point for a contact — two bones, or one bone's tip against its own origin (a reading of its length), are measured exactly as before",
    );

    const aimOrigin = selfRun('aim-origin', [{ ...selfAim, name: 'POINTER_ORIGIN', target: { bone: 'pointer', point: 'origin' } }]);
    const aoLines = failLines(aimOrigin);
    say(
      'RQ60_AN_AIM_AT_ITS_OWN_ORIGIN_IS_REFUSED_AT_READ_TIME_WHERE_IT_WAS_NOT_MEASURABLE',
      aimOrigin.status === 1 &&
        aoLines.length === 1 &&
        aoLines[0].startsWith('FAIL  REQUIREMENTS_SELF_TARGET: requirements[0] "POINTER_ORIGIN" field "target"') &&
        aoLines[0].includes('no line to aim along') &&
        !aimOrigin.out.includes('NOT MEASURABLE') &&
        !aimOrigin.out.includes('CHECK_REQUIREMENT_MEASURABLE') &&
        nothingWritten(aimOrigin),
      `exit ${aimOrigin.status}; ${aoLines.join(' | ') || 'no FAIL line'}; NOT MEASURABLE printed: ${aimOrigin.out.includes('NOT MEASURABLE')}; out ${nothingWritten(aimOrigin) ? 'empty' : 'WRITTEN'}`,
      "issue #540's fourth row: the same file read NOT MEASURABLE (CHECK_REQUIREMENT_MEASURABLE) after a build; an aim at a point of its own bone is one input, so it is refused once, by the reader, before anything is built",
    );

    // Issue #111: the seam between two parts' art, held by the scene.
    const seamReq = { name: 'BANGS_ON_FACE', kind: 'seam', animation: 'idle', part: 'p', neighbour: 'n', within_px: 2 };
    const seamRead = readRequirements(file('seam', { spec, fps: REQ_FPS, requirements: [seamReq] }));
    const seamBad = refusals(() =>
      readRequirements(file('seam-bad', { spec, fps: REQ_FPS, requirements: [{ ...seamReq, name: 'SAME', neighbour: 'p' }, strip({ ...seamReq, name: 'NOBAR' }, 'within_px'), strip({ ...seamReq, name: 'ALONE' }, 'neighbour')] })),
    );
    const miniRig = { bones: [{ name: 'root' }], slots: [{ name: 'p', bone: 'root' }, { name: 'n', bone: 'root' }] };
    const miniMotion = { animations: { idle: { duration: 1, tracks: [] } } };
    const seamUnresolved = refusals(() => resolveRequirements(readRequirements(file('seam-slot', { spec, fps: REQ_FPS, requirements: [{ ...seamReq, neighbour: 'face' }] })), miniRig, miniMotion, 'root'));
    say(
      'RQ30_A_SEAM_READS_AS_WRITTEN_AND_ONE_PART_TWICE_A_MISSING_BAR_A_MISSING_NEIGHBOUR_AND_AN_UNKNOWN_SLOT_ARE_REFUSED_BY_NAME',
      JSON.stringify(seamRead.requirements[0]) === JSON.stringify({ name: 'BANGS_ON_FACE', animation: 'idle', kind: 'seam', part: 'p', neighbour: 'n', within_px: 2 }) &&
        codes(seamBad) === 'REQUIREMENTS_FIELD requirements[0] "SAME" fields "part", "neighbour"; REQUIREMENTS_FIELD requirements[1] "NOBAR" field "within_px"; REQUIREMENTS_FIELD requirements[2] "ALONE" field "neighbour"' &&
        (seamBad?.problems[1].detail.includes('there is no default') ?? false) &&
        codes(seamUnresolved) === 'REQUIREMENTS_RESOLVES requirement "BANGS_ON_FACE" (seam)' &&
        (seamUnresolved?.problems[0].detail.includes('neighbour "face"') ?? false) &&
        refusals(() => resolveRequirements(seamRead, miniRig, miniMotion, 'root')) === null,
      `read back ${JSON.stringify(seamRead.requirements[0])}; ${codes(seamBad)}; a neighbour the rig has no slot for: ${codes(seamUnresolved)} — ${seamUnresolved?.problems[0].detail ?? ''}`,
      'the sixth kind is read like the five: every field and the bar by name, no default, one throw; a seam is between two parts, so naming one part twice is refused rather than measured as 0, and a part is drawn by the slot of its name, so a name with no slot is a miss',
    );

    const motionPairs = [{ part: 'p', neighbour: 'n' }];
    const motionOnly = readRequirements(file('motion-only', { spec, requirements: [], motion_seams: motionPairs }));
    const motionEmpty = readRequirements(file('motion-empty', { spec, requirements: [], motion_seams: [] }));
    const motionAbsent = readRequirements(file('motion-absent', { spec, requirements: [] }));
    say(
      'RQ201_MOTION_SEAMS_READS_WITHOUT_A_DISTANCE_CARRIER_AND_PRESERVES_ABSENT_VERSUS_EMPTY',
      JSON.stringify(motionOnly.motion_seams) === JSON.stringify(motionPairs) && motionOnly.requirements.length === 0 && motionOnly.fps === undefined &&
        JSON.stringify(motionEmpty.motion_seams) === '[]' && !Object.hasOwn(motionAbsent, 'motion_seams'),
      `pairs ${JSON.stringify(motionOnly.motion_seams)}; requirements ${motionOnly.requirements.length}; fps ${String(motionOnly.fps)}; empty ${JSON.stringify(motionEmpty.motion_seams)}; absent owns field ${Object.hasOwn(motionAbsent, 'motion_seams')}`,
      'issue #1269: motion coverage declares only the two part names; it adds no distance requirement or sampling-rate default and does not turn absence into an explicit empty inventory',
    );
    const malformedMotion: unknown[] = [null, {}, [null], [{ part: '', neighbour: 'n' }], [{ part: 'p' }],
      [{ part: 'p', neighbour: 'p' }], [...motionPairs, { part: 'n', neighbour: 'p' }], [{ ...motionPairs[0], within_px: 2 }]];
    const motionBad = malformedMotion.map((motion_seams, i) => refusals(() => readRequirements(file(`motion-shape-${i}`, { spec, requirements: [], motion_seams }))));
    say(
      'RQ202_MOTION_SEAMS_USES_THE_SHARED_SHAPE_SELF_PAIR_AND_UNORDERED_DUPLICATE_REFUSALS',
      motionBad.every(error => error !== null && error.problems.length > 0 && error.problems.every(problem => problem.code === 'REQUIREMENTS_FIELD' && problem.object.includes('motion_seams'))) &&
        motionBad[0]?.problems[0].detail === 'requires an array of {part, neighbour} declarations' &&
        motionBad[5]?.problems[0].detail.includes('two different parts') === true &&
        motionBad[6]?.problems[0].detail.includes('including reversed order') === true &&
        motionBad[7]?.problems[0].object.endsWith('.within_px') === true,
      motionBad.map(error => codes(error)).join('; '),
      'issue #1269: the existing motion declaration reader refuses every malformed shape, an unknown field, one part on both sides and either order of a duplicate; a distance bar belongs to a seam requirement',
    );
    const missingMotion = readRequirements(file('motion-missing', { spec, requirements: [], motion_seams: [{ part: 'p', neighbour: 'ghost' }] }));
    const motionSlotMiss = refusals(() => resolveRequirements(missingMotion, miniRig, miniMotion, 'root'));
    const motionPartMiss = refusals(() => resolveSeams(missingMotion, ['p', 'n'], null, () => { throw new Error('bar-free declaration must not read art'); }));
    const motionNoParts = refusals(() => resolveSeams(motionOnly, null, 'no parts.json beside the rig', () => { throw new Error('no parts art'); }));
    let motionArtReads = 0;
    const motionResolved = resolveSeams(motionOnly, ['p', 'n'], null, () => { motionArtReads++; throw new Error('bar-free declaration must not read art'); });
    say(
      'RQ203_MOTION_SEAM_NAMES_RESOLVE_AGAINST_BOTH_RIG_SLOTS_AND_PARTS_WITHOUT_DISTANCE_ART_READS',
      refusals(() => resolveRequirements(motionOnly, miniRig, miniMotion, 'root')) === null && motionResolved.size === 0 && motionArtReads === 0 &&
        motionSlotMiss?.problems.some(problem => problem.code === 'REQUIREMENTS_RESOLVES' && problem.object.endsWith('[0].neighbour') && problem.detail.includes('ghost')) === true &&
        motionPartMiss?.problems.some(problem => problem.code === 'REQUIREMENTS_RESOLVES' && problem.object.endsWith('[0].neighbour') && problem.detail.includes('ghost')) === true &&
        motionNoParts?.problems.some(problem => problem.code === 'REQUIREMENTS_SEAM' && problem.detail.endsWith('no parts.json beside the rig')) === true &&
        resolveSeams(motionEmpty, null, null, () => { throw new Error('empty inventory must not read art'); }).size === 0,
      `slot miss ${codes(motionSlotMiss)}; parts miss ${codes(motionPartMiss)}; no parts ${codes(motionNoParts)}; art reads ${motionArtReads}`,
      'issue #1269: declarations resolve by the existing requirements path and the shared motionSeamProblems; frozen-part names must exist, but no setup-distance seam or adjacency is required',
    );

    const block = (x: number, y: number, w: number, h: number, alpha = 255): PlacedArt => {
      const r = newRaster(w, h);
      for (let i = 0; i < w * h; i++) r.data[i * 4 + 3] = alpha;
      return placedArt(x, y, r);
    };
    const side = sceneSeamPairs(block(0, 0, 2, 2), block(2, 0, 2, 2));
    const over = sceneSeamPairs(block(0, 0, 2, 2), block(1, 0, 3, 2));
    const gap = sceneSeamPairs(block(0, 0, 2, 2), block(3, 0, 2, 2));
    const corner = sceneSeamPairs(block(0, 0, 2, 2), block(2, 2, 2, 2));
    const faint = sceneSeamPairs(block(0, 0, 2, 2), block(2, 0, 2, 2, ART_ALPHA));
    const firm = sceneSeamPairs(block(0, 0, 2, 2), block(2, 0, 2, 2, ART_ALPHA + 1));
    say(
      'RQ31_SEAM_PAIRS_ARE_4_ADJACENT_ART_PIXELS_THE_NEIGHBOUR_S_NOT_THE_PART_S_AND_A_GAP_A_CORNER_OR_FAINT_ALPHA_MAKE_NONE',
      JSON.stringify(side) === '[[1,0,2,0],[1,1,2,1]]' && JSON.stringify(over) === '[[1,0,2,0],[1,1,2,1]]' && gap.length === 0 && corner.length === 0 && faint.length === 0 && firm.length === 2,
      `side by side ${JSON.stringify(side)}; overlapping a column ${JSON.stringify(over)}; a column apart ${gap.length}; corner to corner ${corner.length}; neighbour at alpha ${ART_ALPHA} ${faint.length}, at ${ART_ALPHA + 1} ${firm.length}`,
      `by hand: two 2x2 blocks side by side meet along x = 1 | 2, two pairs; a neighbour overlapping the part's right column meets it at the same two pairs (the pixels both hold are covered, not a seam); a column apart or touching only at a corner there is no 4-adjacent pair; art is alpha above ${ART_ALPHA}, the threshold every mesh is built from (tools/real_compare.ts's seamPairs, the measure #109 used)`,
    );

    const arts: Record<string, PlacedArt> = { p: block(0, 0, 2, 2), n: block(2, 0, 2, 2), far: block(10, 10, 2, 2) };
    const seamFileOf = (rs: Array<Record<string, unknown>>): RequirementsFile => readRequirements(file(`seams-${rs.length}`, { spec, fps: REQ_FPS, requirements: rs }));
    const seamFile = seamFileOf([seamReq, { ...seamReq, name: 'GHOST', neighbour: 'ghost' }, { ...seamReq, name: 'APART', neighbour: 'far' }]);
    const asked: string[] = [];
    const sAll = refusals(() => resolveSeams(seamFile, ['p', 'n', 'far'], null, (n) => (asked.push(n), arts[n])));
    const sNoParts = refusals(() => resolveSeams(seamFileOf([seamReq]), null, 'no parts.json beside the rig', (n) => arts[n]));
    const sOk = resolveSeams(seamFileOf([seamReq]), ['p', 'n'], null, (n) => arts[n]);
    say(
      'RQ32_A_SEAM_IS_RESOLVED_OFF_PARTS_JSON_S_ART_AND_NO_PARTS_JSON_AN_UNLISTED_PART_AND_PARTS_THAT_DO_NOT_MEET_ARE_REFUSED_TOGETHER',
      codes(sAll) === 'REQUIREMENTS_RESOLVES requirement "GHOST" (seam); REQUIREMENTS_SEAM requirement "APART" (seam)' &&
        (sAll?.problems[0].detail.includes('part "ghost"') ?? false) &&
        (sAll?.problems[1].detail.includes('share no seam') ?? false) &&
        !asked.includes('ghost') &&
        codes(sNoParts) === 'REQUIREMENTS_SEAM requirement "BANGS_ON_FACE" (seam)' &&
        (sNoParts?.problems[0].detail.endsWith('no parts.json beside the rig') ?? false) &&
        JSON.stringify(sOk.get('BANGS_ON_FACE')) === '[[1,0,2,0],[1,1,2,1]]',
      `${codes(sAll)}; parts asked for: ${asked.join(', ')}; without parts.json: ${codes(sNoParts)} — ${sNoParts?.problems[0].detail ?? ''}; resolved: ${JSON.stringify(sOk.get('BANGS_ON_FACE'))}`,
      "the pairs are known before anything is built, so a seam that cannot be read is refused then, every problem in one throw: a part parts.json does not list is unresolved (and its art is never read), two parts 8 px apart share no seam, and a rig without parts.json has no art to read one off (#77's merged rig)",
    );

    const sq = (x0: number, y0: number): number[] => [x0, y0, x0 + 2, y0, x0 + 2, y0 + 2, x0, y0 + 2];
    const quad = (rest: number[], posed: number[]): PosedAttachment => ({ rest, posed, triangles: [0, 1, 2, 2, 3, 0] });
    const moved = (v: number[], dx: number, dy: number): number[] => v.map((c, i) => c + (i % 2 === 0 ? dx : dy));
    const dT = displacementOf(quad(sq(0, 0), moved(sq(0, 0), 3, 4)))([1, 0.5]);
    const dS = displacementOf(quad(sq(0, 0), sq(0, 0).map((c) => 2 * c)))([1.5, 0.5]);
    const dOff = displacementOf(quad(sq(0, 0), sq(0, 0)))([5, 5]);
    const dNeg = displacementOf(quad(sq(-20, -20), moved(sq(-20, -20), -1, 0)))([-19, -19]);
    say(
      'RQ33_A_DISPLACEMENT_IS_THE_BARYCENTRIC_MIX_OF_THE_POSED_TRIANGLE_LESS_THE_POINT_AND_NONE_OFF_THE_REST_GEOMETRY',
      JSON.stringify(dT) === '[3,4]' && JSON.stringify(dS) === '[1.5,0.5]' && dOff === null && JSON.stringify(dNeg) === '[-1,0]',
      `translated (3, 4): ${JSON.stringify(dT)}; scaled 2 about the origin at (1.5, 0.5): ${JSON.stringify(dS)}; (5, 5) off a 2x2 square: ${JSON.stringify(dOff)}; a square left of and below the origin moved (-1, 0): ${JSON.stringify(dNeg)}`,
      'by hand: a translation moves every point by itself; a scale by 2 about the origin moves (1.5, 0.5) to (3, 1), by (1.5, 0.5); a point no rest triangle holds has no displacement (counted unread, never 0); world x and y below 0 (left of the root, below the ground) are found too',
    );

    // Stage height 10: stage pixel (1, 0)'s centre is world (1.5, 9.5), (2, 0)'s (2.5, 9.5); the part's square covers world [0, 2] x [8, 10], the neighbour's [2, 4] x [8, 10].
    const stage10 = { x: 0, y: 0, height: 10 };
    const pRest = sq(0, 8);
    const nRest = sq(2, 8);
    const seamPoses = handPoses('hand', { root: still(worldAt(0, 0, 0), 3) });
    const pairs10: SeamPair[] = [[1, 0, 2, 0], [1, 1, 2, 1]];
    const sFrames: SeamFrame[] = [
      { part: quad(pRest, pRest), neighbour: quad(nRest, nRest) },
      { part: quad(pRest, moved(pRest, 3, 4)), neighbour: quad(nRest, nRest) },
      { part: quad(pRest, moved(pRest, 3, 4)), neighbour: quad(nRest, moved(nRest, 3, 4)) },
    ];
    const seamAt = (within: number, frames = sFrames, pairs = pairs10): RequirementLine => seamLine({ ...seamReq, part: 'p', neighbour: 'n', within_px: within } as SeamRequirement, pairs, frames, seamPoses, stage10);
    const sHeld = seamAt(5);
    const sOpen = seamAt(4.99);
    const sOpenProblem = requirementProblem({ ...seamReq, within_px: 4.99 } as SeamRequirement, sOpen);
    say(
      'RQ34_A_SEAM_OPENS_BY_THE_DISTANCE_BETWEEN_ITS_TWO_SIDES_DISPLACEMENTS_NAMING_THE_PAIR_AND_THE_FRAME',
      sHeld.status === 'PASS' &&
        sHeld.largest_px === 5 &&
        sHeld.at === 'frame 1 (t = 0.25s)' &&
        sHeld.pair === '"p" pixel 1,0 against "n" pixel 2,0' &&
        sHeld.pairs === 2 &&
        sHeld.frames === 3 &&
        sHeld.pair_frames_unread === 0 &&
        sOpen.status === 'FAIL' &&
        sOpenProblem?.code === 'CHECK_REQUIREMENT_MET' &&
        sOpenProblem.detail === 'largest opening 5 px at frame 1 (t = 0.25s), "p" pixel 1,0 against "n" pixel 2,0; <= 4.99 px is required',
      `within 5: ${sHeld.status}, ${String(sHeld.largest_px)} px at ${String(sHeld.at)}, ${String(sHeld.pair)}; within 4.99: ${sOpen.status} — ${sOpenProblem?.detail ?? ''}`,
      'by hand: frame 0 nothing moves (0); frame 1 the part moves (3, 4) and the neighbour does not, so every pair opens by 5; frame 2 both move (3, 4) and the seam is closed again (0) — the figure is the distance between the two sides\' displacements, not either one\'s, and the first pair of the worst frame is named',
    );

    const hidden = seamAt(5, sFrames.map((f) => ({ ...f, neighbour: null })));
    const someHidden = seamAt(5, [sFrames[0], { ...sFrames[1], neighbour: null }, sFrames[2]]);
    const offRest = seamAt(5, sFrames, [[1, 0, 2, 0], [8, 0, 9, 0]]);
    say(
      'RQ35_A_SEAM_NO_PAIR_OF_WHICH_READS_IS_NOT_MEASURABLE_AND_AN_UNREAD_PAIR_OR_FRAME_IS_COUNTED_NOT_READ_AS_0',
      hidden.status === 'NOT MEASURABLE' &&
        String(hidden.reason).includes('no seam pair reads') &&
        requirementProblem(seamReq as SeamRequirement, hidden)?.code === 'CHECK_REQUIREMENT_MEASURABLE' &&
        someHidden.status === 'PASS' &&
        someHidden.largest_px === 0 &&
        JSON.stringify(someHidden.frames_not_measurable) === '[1]' &&
        someHidden.frames === 2 &&
        offRest.largest_px === 5 &&
        offRest.pair_frames_unread === 3,
      `neighbour shown on no frame: ${hidden.status} — ${String(hidden.reason)}; hidden on frame 1 only: ${someHidden.status}, ${String(someHidden.largest_px)} px, frames not measurable ${JSON.stringify(someHidden.frames_not_measurable)}; a pair off both rest squares: ${String(offRest.largest_px)} px, ${String(offRest.pair_frames_unread)} pair-frame(s) unread`,
      'a slot showing nothing has no displacement, so its frame is named as not measurable — hiding the frame where the seam opened leaves 0 measured, and the line says which frame it could not read; a pair whose pixel no rest triangle holds is unread on each of the 3 frames, never a 0 that would pass',
    );

    // Issue #231: the three exception lists, read as written, absent as none, and each malformed form refused by name.
    const npBase = { spec, fps: REQ_FPS, requirements: [] };
    const npRead = readRequirements(file('np-ok', { ...npBase, not_planted: ['shoe_l', 'shoe_r'], not_swinging: ['cut'], rises: ['arm'] }));
    const npAbsent = readRequirements(file('np-absent', npBase));
    const npBad = [
      refusals(() => readRequirements(file('np-empty', { ...npBase, not_planted: [] }))),
      refusals(() => readRequirements(file('np-string', { ...npBase, not_swinging: 'cut' }))),
      refusals(() => readRequirements(file('np-twice', { ...npBase, rises: ['arm', 'arm'] }))),
      refusals(() => readRequirements(file('np-blank', { ...npBase, not_planted: ['shoes', ''] }))),
      refusals(() => readRequirements(file('np-both', { ...npBase, not_swinging: ['arm'], rises: ['arm'] }))),
    ];
    const npDetail = npBad.map((e) => e?.problems.map((q) => `${q.object.slice(q.object.indexOf(' field '))}: ${q.detail.slice(0, 60)}`).join(' / ') ?? 'not refused');
    say(
      'RQ36_THE_EXCEPTION_LISTS_READ_AS_WRITTEN_ABSENT_IS_NONE_AND_AN_EMPTY_A_NON_LIST_A_REPEAT_A_BLANK_OR_A_PART_BOTH_STILL_AND_RISING_IS_REFUSED',
      JSON.stringify([npRead.not_planted, npRead.not_swinging, npRead.rises]) === '[["shoe_l","shoe_r"],["cut"],["arm"]]' &&
        JSON.stringify([npAbsent.not_planted, npAbsent.not_swinging, npAbsent.rises]) === '[[],[],[]]' &&
        npBad.every((e) => e !== null && e.problems.length === 1 && e.problems[0].code === 'REQUIREMENTS_FIELD') &&
        npDetail[0].startsWith(' field "not_planted": is []; a non-empty list of part names is required') &&
        npDetail[1].startsWith(' field "not_swinging": is "cut"; a non-empty list of part names is required') &&
        npDetail[2].startsWith(' field "rises"[1]: names "arm" a second time') &&
        npDetail[3].startsWith(' field "not_planted"[1]: is ""; a part name is required') &&
        npDetail[4].startsWith(' field "rises"[0]: names "arm", which "not_swinging" names too'),
      `read ${JSON.stringify([npRead.not_planted, npRead.not_swinging, npRead.rises])}; absent ${JSON.stringify([npAbsent.not_planted, npAbsent.not_swinging, npAbsent.rises])}; refused: ${npDetail.join(' | ')}`,
      'issue #231: an exception is declared by name per part, so each field is a list of names, each once — an empty list declares nothing and is refused rather than read as no exception, a part cannot be both still and rising, and which parts the names are is resolved against parts.json and the rig by check (CK111, CK113, CK114)',
    );
    // Issue #245: rests, the fourth list — read as written beside rises, absent as none, and each misuse refused by name.
    const rsRead = readRequirements(file('rs-ok', { ...npBase, rises: ['arm'], rests: ['arm', 'hem'] }));
    const rsBad = [
      refusals(() => readRequirements(file('rs-empty', { ...npBase, rests: [] }))),
      refusals(() => readRequirements(file('rs-twice', { ...npBase, rests: ['hem', 'hem'] }))),
      refusals(() => readRequirements(file('rs-both', { ...npBase, not_swinging: ['hem'], rests: ['hem'] }))),
      refusals(() => readRequirements(file('rs-typo', { ...npBase, rest: ['hem'] }))),
    ];
    const rsDetail = rsBad.map((e) => e?.problems.map((q) => `${q.object.slice(q.object.indexOf(' field '))}: ${q.detail.slice(0, 80)}`).join(' / ') ?? 'not refused');
    say(
      'RQ116_RESTS_READS_AS_WRITTEN_BESIDE_RISES_ABSENT_IS_NONE_AND_AN_EMPTY_A_REPEAT_A_PART_ALSO_NOT_SWINGING_OR_A_MISSPELLING_IS_REFUSED',
      JSON.stringify([rsRead.rises, rsRead.rests]) === '[["arm"],["arm","hem"]]' &&
        JSON.stringify(npAbsent.rests) === '[]' &&
        rsBad.every((e) => e !== null && e.problems.length === 1 && e.problems[0].code === 'REQUIREMENTS_FIELD') &&
        rsDetail[0].startsWith(' field "rests": is []; a non-empty list of part names is required') &&
        (rsBad[0]?.problems[0].detail ?? '').endsWith('leave it out to declare every swinging part one whose tip swings further than its root') &&
        rsDetail[1].startsWith(' field "rests"[1]: names "hem" a second time') &&
        rsDetail[2].startsWith(' field "rests"[0]: names "hem", which "not_swinging" names too') &&
        rsDetail[3].startsWith(' field "rest": is not a field this format reads') &&
        (rsBad[3]?.problems[0].detail ?? '').includes('rises, rests, may_fold, fixed_skeleton, cut_material, setup_painting, pinholes, seam_over_motion, motion_seams, boundary_colour, behind_seams;'),
      `read ${JSON.stringify([rsRead.rises, rsRead.rests])}; absent ${JSON.stringify(npAbsent.rests)}; refused: ${rsDetail.join(' | ')}`,
      'issue #245: rests is declared per part like its siblings — a list of names, each once, empty refused rather than read as none, a misspelt key refused by the format; a resting tip may also rise (a raised hand resting on something), but a part declared not swinging has no reading to hold at rest',
    );
    // Issue #320: may_fold, read as written (an annotation beside it allowed), absent as none, and each malformed form refused by name.
    const mfEntry = { slot: 'back', animation: 'sway', why: 'the cape turns over behind the body', note: 'seen at frame 8' };
    const mfRead = readRequirements(file('mf-ok', { ...npBase, may_fold: [mfEntry, { slot: 'back', animation: 'bow', why: 'the same cape' }] }));
    const mfBad = [
      refusals(() => readRequirements(file('mf-empty', { ...npBase, may_fold: [] }))),
      refusals(() => readRequirements(file('mf-names', { ...npBase, may_fold: ['back'] }))),
      refusals(() => readRequirements(file('mf-reason', { ...npBase, may_fold: [{ slot: 'back', animation: 'sway', reason: 'x' }] }))),
      refusals(() => readRequirements(file('mf-blank', { ...npBase, may_fold: [{ slot: 'back', animation: 'sway', why: ' ' }] }))),
      refusals(() => readRequirements(file('mf-twice', { ...npBase, may_fold: [mfEntry, { ...mfEntry, why: 'again' }] }))),
    ];
    const mfDetail = mfBad.map((e) => e?.problems.map((q) => `${q.object.slice(q.object.indexOf(' field '))}: ${q.detail.slice(0, 90)}`).join(' / ') ?? 'not refused');
    say(
      'RQ117_MAY_FOLD_READS_AS_WRITTEN_ABSENT_IS_NONE_AND_AN_EMPTY_LIST_A_BARE_NAME_A_MISSPELT_FIELD_A_BLANK_WHY_OR_A_REPEATED_PAIR_IS_REFUSED',
      JSON.stringify(mfRead.may_fold) === JSON.stringify([{ slot: 'back', animation: 'sway', why: mfEntry.why }, { slot: 'back', animation: 'bow', why: 'the same cape' }]) &&
        JSON.stringify(npAbsent.may_fold) === '[]' &&
        mfBad.every((e) => e !== null && e.problems.every((q) => q.code === 'REQUIREMENTS_FIELD')) &&
        mfDetail[0].startsWith(' field "may_fold": is []; a non-empty list of { "slot", "animation", "why" } is required') &&
        mfDetail[1].startsWith(' field "may_fold"[0]: is "back"; { "slot": <name>, "animation": <name>, "why": <text> } is required') &&
        mfBad[2]?.problems.length === 2 &&
        mfDetail[2].startsWith(' field "may_fold"[0] field "reason": is not a field a may_fold entry reads (slot, animation, why) /  field "may_fold"[0] field "why": is undefined;') &&
        mfDetail[3].startsWith(' field "may_fold"[0] field "why": is " "; the reason the fold is the art\'s') &&
        mfDetail[4].startsWith(' field "may_fold"[1]: declares slot "back" in animation "sway" a second time'),
      `read ${JSON.stringify(mfRead.may_fold)}; absent ${JSON.stringify(npAbsent.may_fold)}; refused: ${mfDetail.join(' | ')}`,
      "issue #320: a declared fold is a slot, an animation and the author's why — three names, no default: an empty list declares nothing and is refused rather than read as none, a why left blank is a silenced bar, and the pair is declared once; which slot and animation they are is resolved against the rig (RQ118)",
    );
    // Issue #320: may_fold resolved against the check fixture's rig: a mesh slot and an animation beside the idle resolve; the idle, a name the rig lacks and a region are refused by name.
    const mfRig = JSON.parse(readFileSync(join(meshRig, 'rig.json'), 'utf8')) as Record<string, unknown>;
    const mfMotionRaw = JSON.parse(readFileSync(join(meshRig, 'motion.json'), 'utf8')) as Record<string, unknown>;
    const mfMotion = { ...mfMotionRaw, animations: { ...(mfMotionRaw.animations as Record<string, unknown>), sway: { duration: 1, tracks: [] } } };
    const inherited = readRequirements(file('inherited', {
      ...npBase, fps: 30,
      requirements: [{ name: 'turn', kind: 'range', bone: 'root', animation: '__proto__', lo_degrees: -90, hi_degrees: 90 }],
      may_fold: [{ slot: 'back', animation: 'constructor', why: 'intentional' }],
    }));
    const resolveNames = (animations: Record<string, unknown>) =>
      refusals(() => resolveRequirements(inherited, mfRig, { animations }, 'root'));
    const declared = { ['__proto__']: { duration: 1 }, constructor: { duration: 1 } };
    const missingNames = resolveNames({});
    const declaredNames = resolveNames(declared);
    const corruptFold = resolveNames({ ...declared, constructor: null });
    say(
      'RQ1803_ANIMATION_REFERENCES_REQUIRE_OWN_MOTION_RECORDS',
      declaredNames === null && missingNames?.problems.length === 2 &&
        missingNames.problems.every(p => p.code === 'REQUIREMENTS_RESOLVES') &&
        missingNames.problems[0].detail.includes('"__proto__"') && missingNames.problems[1].detail.includes('"constructor"') &&
        corruptFold?.problems.length === 1 && corruptFold.problems[0].code === 'REQUIREMENTS_RESOLVES' &&
        corruptFold.problems[0].object.includes('may_fold'),
      `declared ${codes(declaredNames)}, inherited ${codes(missingNames)}, null fold ${codes(corruptFold)}`,
      'A motion lookup must find an animation object declared in the file, including when the name also belongs to Object.prototype.',
    );
    const mfOk = refusals(() => resolveRequirements(readRequirements(file('mf-resolves', { ...npBase, may_fold: [{ slot: 'back', animation: 'sway', why: 'w' }] })), mfRig, mfMotion, 'root'));
    const mfOff = refusals(() =>
      resolveRequirements(
        readRequirements(file('mf-off', { ...npBase, may_fold: [{ slot: 'back', animation: 'wave', why: 'w' }, { slot: 'cape', animation: 'sway', why: 'w' }, { slot: 'front', animation: 'sway', why: 'w' }] })),
        mfRig,
        mfMotion,
        'root',
      ),
    );
    const mfOffText = mfOff?.problems.map((q) => `${q.code} ${q.object}: ${q.detail.slice(0, 70)}`) ?? [];
    say(
      'RQ118_MAY_FOLD_RESOLVES_A_MESH_SLOT_AND_A_DECLARED_ANIMATION_AND_REFUSES_AN_UNKNOWN_NAME_AND_A_REGION_BY_NAME',
      mfOk === null &&
        mfOff !== null &&
        mfOff.problems.length === 3 &&
        mfOffText[0].startsWith('REQUIREMENTS_RESOLVES may_fold[0] (slot "back", animation "wave"): names animation "wave", which motion.json does not declare') &&
        mfOffText[1].startsWith('REQUIREMENTS_RESOLVES may_fold[1] (slot "cape", animation "sway"): names slot "cape", which rig.json does not declare') &&
        mfOffText[2].startsWith('REQUIREMENTS_MAY_FOLD may_fold[2] (slot "front", animation "sway"): names slot "front", which no skin in rig.json gives a mesh attachment'),
      `a mesh slot in an animation beside the idle: ${codes(mfOk)}; planted: ${mfOffText.join(' | ')}`,
      'issue #320: the bar reads the meshes of every animation motion.json declares, so a declaration naming a region (one quad, which cannot fold) or a name the rig does not hold would except nothing — each is refused with the others, by name, before anything is built (the idle is one of those animations since issue #333, RQ198)',
    );
    // Issue #333: the idle resolves like any animation; the same idle on a region, and on a slot the rig lacks, is still refused.
    const mfIdle = refusals(() => resolveRequirements(readRequirements(file('mf-idle', { ...npBase, may_fold: [{ slot: 'back', animation: 'idle', why: 'w' }] })), mfRig, mfMotionRaw, 'root'));
    const mfIdleOff = refusals(() =>
      resolveRequirements(readRequirements(file('mf-idle-off', { ...npBase, may_fold: [{ slot: 'front', animation: 'idle', why: 'w' }, { slot: 'cape', animation: 'idle', why: 'w' }] })), mfRig, mfMotionRaw, 'root'),
    );
    const mfIdleText = mfIdleOff?.problems.map((q) => `${q.code} ${q.object}: ${q.detail.slice(0, 70)}`) ?? [];
    say(
      'RQ198_MAY_FOLD_RESOLVES_THE_IDLE_ON_A_MESH_SLOT_AND_REFUSES_IT_ON_A_REGION_OR_AN_UNKNOWN_SLOT_BY_NAME',
      mfIdle === null &&
        mfIdleOff !== null &&
        mfIdleOff.problems.length === 2 &&
        mfIdleText[0].startsWith('REQUIREMENTS_MAY_FOLD may_fold[0] (slot "front", animation "idle"): names slot "front", which no skin in rig.json gives a mesh attachment') &&
        mfIdleText[1].startsWith('REQUIREMENTS_RESOLVES may_fold[1] (slot "cape", animation "idle"): names slot "cape", which rig.json does not declare'),
      `the idle on mesh slot "back", the fixture's own motion.json: ${codes(mfIdle)}; planted: ${mfIdleText.join(' | ')}`,
      'issue #333: ANIMATIONS_DO_NOT_FOLD reads the idle, so a declared fold in it is an exception that can except something and resolves — where until now it was refused as naming an animation the bar did not read; the slot is still held to the same rule as in any animation',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return bad();
}
