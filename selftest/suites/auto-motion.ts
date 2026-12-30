import { IRR_OFFSET } from '@rig-c/core/core';
import { validationInput } from '../../fixtures/validation_cache.ts';
import { counter, section } from '../support.ts';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { type MotionGateRun, motionGates, replaySearch } from '../../src/build.ts';
import { IDLE_FPS, type MotionSpec } from '../../src/motion.ts';
import { type AutoSpec, type ConfigConstraint, loadConfig, parseConfig } from '../../src/config.ts';
import { CONCAVE, CONVEX } from '../../fixtures/contour.ts';
import {
  type AcceptedOperation, type AlphaMask, measureMeshQuality, type MeshQualityReport, type MeshReductionInput,
  type ReducedMesh, type ReductionSkinning, type TrackAmplitude,
} from '@rig-c/core/mesh';
import {
  allocationClause, autoReductionInput, autoSource, type Reducer, reductionKey, type ReductionResult,
  runReduction, stageBClause, terminationText, worstResidual,
} from '../../src/automesh.ts';
import { AUTO_CASES, syntheticPolicy } from '../../fixtures/automesh.ts';
import {
  type AutoMotionCase, idleSchedule, localRow, motionInput, motionStimulus, motionVerdict, prepareComparison,
  runComparison, runPreparedComparison, stimulusMotion, type StimulusPose,
} from '../../src/automotion.ts';
import {
  bisectAccepted, type CountedProbe, fewestVertices, finalVerdict, gridFrameIds, maxReplays,
  type MultiIntervalRow, multiIntervalSearch, nextIntervalProbe, refinementSteps, type ReplayProbe,
  type ReplayRow, replayVerdict, roleReadings, rolesProblem, sameOperation, selectionSchedule, splitSchedule,
} from '../../src/autoreplay.ts';
import { type AmplitudeDerivation, deriveMotionAmplitude, trackTheta } from '../../src/autoamplitude.ts';
import {
  deriveEnvelope, type EnvelopeBasis, type EnvelopeDerivation, RESIDUAL_RULE, RESIDUAL_RULE_COMMON_ANCESTOR,
  residualClause, residualRow, type ResidualRow, slotEnvelope, withSkinning,
} from '../../src/autoenvelope.ts';
import { vetoTally, type VetoTally } from '../../tools/veto_tally.ts';
import { writeSwitchedConfig } from '../../tools/auto_motion_survey.ts';
import { PartsError, type Problem, problemLine } from '../../src/errors.ts';
import { RIG_CANVAS, rigConfig, rigImages, rigParts } from '../../fixtures/rig.ts';
import { type AutoMeshReport, type MeshReport, PAD } from '../../src/rig.ts';
import { pyRound } from '../../src/round.ts';
import type { AutoMotionSuiteDependencies, MotionStageRun } from '../../selftest.ts';

// ---------------------------------------------------------------------------
// the automatic mesh mode's motion gate (issue #126, item 3)
// ---------------------------------------------------------------------------

/** The cloth attachment of a parsed model document, as rigc writes it. */
function clothOf(doc: Record<string, unknown>): { uvs: number[]; vertices: { bindings: Array<Array<{ bone: string; x: number; y: number; weight: number }>> } } {
  const skins = doc.skins as Array<{ attachments: Record<string, Record<string, unknown>> }>;
  return skins[0].attachments.cloth.cloth as ReturnType<typeof clothOf>;
}

export function runAutoMotionSuite(dependencies: AutoMotionSuiteDependencies): number {
  const {
    autoRigConfig, buildRig, motionCaseOf, motionStage, refusals, ROOT, temp,
  } = dependencies;
  section('auto-motion: the automatic mesh against its unreduced source on the idle (rig-c compareMeshesInMotion)');
  const { say, bad } = counter();
  const has = (e: PartsError | null, code: string, ...words: string[]): boolean => e !== null && e.problems.some((p) => p.code === code && words.every((w) => `${p.object} ${p.detail}`.includes(w)));
  const lines = (e: PartsError | null): string => (e === null ? 'nothing refused' : e.problems.map(problemLine).join('; ').slice(0, 1500));
  const AT = 'config.meshes.cloth.auto';
  const withBounds = (motion: Record<string, unknown>): Record<string, unknown> => autoRigConfig((_c, a) => (a.motion = motion));
  const auto = (r: MeshReport | undefined): AutoMeshReport | undefined => (r !== undefined && 'mode' in r && r.mode === 'auto' ? r : undefined);
  const root = temp('auto-motion');
  try {
    // MO01 — the positive control: the fixture's cloth (two hem links the idle keys) under the policy bound, 1 rig px.
    const pos = motionStage(join(root, 'pos'), autoRigConfig());
    const row = auto(pos.rows[0]);
    const def = row !== undefined && typeof row.deformation !== 'string' ? row.deformation : null;
    const local = def?.rows.find((r) => r.code === 'MQ_LOCAL_DEFORMATION' && r.region === null);
    say(
      'MO01_AN_AUTO_PART_WHOSE_REDUCED_MESH_MOVES_WITHIN_THE_BOUND_IS_ACCEPTED_AND_WRITTEN_WITH_ITS_MOTION_ROWS',
      pos.e === null && existsSync(join(pos.out, 'rig.json')) && def !== null && def.verdict === 'pass' && local?.state === 'pass' && (local.value ?? Infinity) <= 1 && pos.builds.length === 2 && pos.builds.every((b) => b.model !== null),
      `${lines(pos.e)}; ${pos.log.find((l) => l.includes('mesh cloth'))?.trim() ?? 'no mesh line'}; builds ${pos.builds.length}`,
      'issue #126 item 3: the reduced mesh is accepted only when its motion is measured and passes — two gated builds (the candidate the stage writes and the reference with the unreduced source) and rig-c\'s comparison of their model documents',
    );

    // MO02 — a candidate hull vertex moved 5 world units (every binding's bone-local x + 5) is caught at that vertex. The
    // plant is on every candidate build — the full result's and each replay's — so the acceptance loop finds none to keep.
    const moved = motionStage(join(root, 'moved'), autoRigConfig(), (_call, doc, reference) => {
      if (reference) return;
      for (const b of clothOf(doc).vertices.bindings[0]) b.x += 5;
    });
    const movedUv = moved.builds[0]?.model === null || moved.builds[0] === undefined ? null : clothOf(JSON.parse(moved.builds[0].model) as Record<string, unknown>).uvs.slice(0, 2);
    // By hand: each binding's (5, 0) turns with its bone, at most 1 + 2 = 3 degrees from the setup (the hem track's amps),
    // so the moved vertex's sample moves at least 5 cos 3° = 4.993 from where the unplanted candidate carries it.
    say(
      'MO02_A_CANDIDATE_HULL_VERTEX_MOVED_PAST_THE_BOUND_IS_REFUSED_AS_MQ_LOCAL_DEFORMATION_AND_NOTHING_IS_WRITTEN',
      has(moved.e, 'AUTO_MESH_MOTION', AT, 'MQ_LOCAL_DEFORMATION fail', 'against <= 1 at idle@') && !existsSync(moved.out) && movedUv !== null && moved.log.some((l) => l.includes('mesh cloth') && / motion \S+ > 1 at idle@/.test(l)),
      `${lines(moved.e)}; moved vertex uv ${JSON.stringify(movedUv)}`,
      'the moved-vertex plant rig-c\'s own install smoke uses (an edit inside the allowlist), here through the rig stage: refused by name and nothing written',
    );
    const movedValue = Number(/MQ_LOCAL_DEFORMATION fail (\S+) against/.exec(lines(moved.e))?.[1] ?? NaN);
    say(
      'MO03_THE_MOVED_VERTEX_READS_AT_LEAST_5_COS_3_DEGREES_LESS_THE_UNPLANTED_READING',
      Number.isFinite(movedValue) && local?.value !== null && local !== undefined && movedValue >= 5 * Math.cos((3 * Math.PI) / 180) - (local.value ?? 0),
      `planted ${movedValue}; unplanted ${local?.value}; floor by hand ${5 * Math.cos((3 * Math.PI) / 180)} - unplanted`,
      'the value is the plant\'s, derived: a planted 5-unit move cannot hide under the bound or read as noise',
    );

    // MO04 — a bound of 0 on a part that moves fails, naming the frame.
    const zero = motionStage(join(root, 'zero'), withBounds({ maxLocalDeformation: 0 }));
    say(
      'MO04_A_BOUND_OF_0_ON_A_PART_THE_IDLE_DEFORMS_FAILS_NAMING_THE_WORST_FRAME_AND_NOTHING_IS_WRITTEN',
      has(zero.e, 'AUTO_MESH_MOTION', 'MQ_LOCAL_DEFORMATION fail', 'against <= 0 at idle@') && !existsSync(zero.out),
      lines(zero.e),
      'a reduced mesh does not carry the art exactly where its source does once the bones move (the weights are interpolated over larger triangles), so 0 cannot pass — and the refusal names where it was worst',
    );

    // MO05 — no stimulus: the idle keys only `body`, the ancestor of both hem links — one map for every bound bone.
    const still = motionStage(
      join(root, 'still'),
      autoRigConfig((c) => {
        (c.motion as Record<string, unknown>).tracks = [{ bone: 'body', prop: 'rotate', amp: 2, period: 4, phase: 0 }];
      }),
    );
    say(
      'MO05_A_PART_ONLY_A_SHARED_ANCESTORS_KEY_MOVES_IS_REFUSED_AUTO_MESH_NO_STIMULUS_BEFORE_ANY_REFERENCE_IS_COMPILED',
      has(still.e, 'AUTO_MESH_NO_STIMULUS', AT, 'binds [hem0, hem1]', 'missing stimulus is not a PASS', 'contour or grid mode') && still.builds.length === 1 && !existsSync(still.out) && still.log.some((l) => l.endsWith('; motion not compared (no stimulus)')),
      `${lines(still.e)}; builds ${still.builds.length}`,
      'a rigid or affine move of every bound bone carries both meshes\' samples to the same point, so the comparison would read 0 over nothing; missing stimulus is not PASS (issue #126 item 3)',
    );

    // MO06 — the stimulus rule by hand on bone lists: a link key is a stimulus, a shared ancestor's and a lone bone's are not.
    const bones6 = [{ name: 'root', x: 0, y: 0 }, { name: 'body', parent: 'root', x: 0, y: 0 }, { name: 'a', parent: 'body', x: 0, y: 0 }, { name: 'b', parent: 'a', x: 0, y: 0 }];
    const motion6 = (bone: string, values: number[]): MotionSpec => ({ spec: 'rigc-motion/1', archetype: 'x', cut: 'x', easings: {}, groups: {}, animations: { idle: { duration: 1, loop: true, note: '', tracks: [{ bone, property: 'rotate', keys: values.map((v, i) => ({ t: i, v: [v] })) }] } } });
    const s6 = {
      link: motionStimulus(bones6, motion6('b', [0, 1]), ['a', 'b']).by,
      parentOfAll: motionStimulus(bones6, motion6('a', [0, 1]), ['a', 'b']).by,
      ancestor: motionStimulus(bones6, motion6('body', [0, 1]), ['a', 'b']).by,
      lone: motionStimulus(bones6, motion6('b', [0, 1]), ['b']).by,
      flat: motionStimulus(bones6, motion6('b', [1, 1]), ['a', 'b']).by,
    };
    say(
      'MO06_THE_STIMULUS_RULE_A_KEY_MOVING_SOME_BOUND_BONES_AND_NOT_ALL_WITH_CHANGING_VALUES',
      s6.link.join() === 'b' && s6.parentOfAll.length === 0 && s6.ancestor.length === 0 && s6.lone.length === 0 && s6.flat.length === 0,
      JSON.stringify(s6),
      'by the affine argument (module header of src/automotion.ts): b keyed under a moves b against a; a keyed carries b with it; a key that never changes moves nothing',
    );

    // MO07 — a config without motion, and each motion field, refused by name at the loader.
    const load = (c: Record<string, unknown>): PartsError | null => refusals(() => parseConfig(c));
    const noMotion = load(autoRigConfig((_c, a) => delete a.motion));
    const bad7: Array<[string, Record<string, unknown>, string, string]> = [
      ['no maxLocalDeformation', {}, 'CONFIG_FIELD_PRESENT', `${AT}.motion.maxLocalDeformation`],
      ['maxLocalDeformation -1', { maxLocalDeformation: -1 }, 'CONFIG_FIELD_TYPE', `${AT}.motion.maxLocalDeformation`],
      ['maxStretch -1', { maxLocalDeformation: 1, maxStretch: -1 }, 'CONFIG_FIELD_TYPE', `${AT}.motion.maxStretch`],
      ['deformMayFold "yes"', { maxLocalDeformation: 1, deformMayFold: 'yes' }, 'CONFIG_FIELD_TYPE', `${AT}.motion.deformMayFold`],
      ['an unknown key', { maxLocalDeformation: 1, warmupSteps: 3 }, 'CONFIG_KEY_KNOWN', `${AT}.motion.warmupSteps`],
    ];
    const got7 = bad7.map(([what, m, code, obj]) => {
      const e = load(withBounds(m));
      return { what, ok: e !== null && e.problems.length === 1 && e.problems[0].code === code && e.problems[0].object === obj, line: lines(e) };
    });
    const opt7 = load(withBounds({ maxLocalDeformation: 1, maxStretch: 2, minStretch: 0.5, deformMayFold: true }));
    say(
      'MO07_A_CONFIG_WITHOUT_MOTION_AND_EACH_BAD_MOTION_FIELD_ARE_REFUSED_BY_NAME_AT_THE_LOADER',
      noMotion !== null && noMotion.problems.length === 1 && noMotion.problems[0].code === 'CONFIG_FIELD_PRESENT' && noMotion.problems[0].object === `${AT}.motion` && got7.every((g) => g.ok) && opt7 === null,
      `no motion: ${lines(noMotion)} || ${got7.map((g) => `${g.what}: ${g.line}`).join(' || ').slice(0, 1500)}; every optional field: ${lines(opt7)}`,
      '"geometry only" is not a production acceptance: motion is required on an auto mesh, maxLocalDeformation inside it, and a warm-up is not a field an author can set (P10)',
    );

    // MO08 — a spec past the loader without motion reaches the stage's gate and is refused by the same code, with no build.
    const cfg8 = parseConfig(autoRigConfig());
    const spec8 = (cfg8.meshes.cloth as { auto: AutoSpec }).auto;
    delete spec8.motion;
    const rig8 = buildRig(cfg8, rigParts(), rigImages());
    let calls8 = 0;
    const runs8 = motionGates(rig8, [], [], null, () => ((calls8 += 1), { status: 0, out: '' }), join(root, 'mo08'));
    say(
      'MO08_A_SPEC_WITHOUT_MOTION_BUILT_IN_CODE_IS_REFUSED_CONFIG_FIELD_PRESENT_AT_THE_RIG_STAGE_WITH_NO_BUILD',
      runs8.length === 1 && runs8[0].problems.length === 1 && runs8[0].problems[0].code === 'CONFIG_FIELD_PRESENT' && runs8[0].problems[0].object === `${AT}.motion` && calls8 === 0,
      runs8.map((r) => r.problems.map(problemLine).join('; ')).join(' | '),
      'the type keeps motion optional only so buildRig (geometry) can run on a policy without it; nothing written ever skips the motion gate',
    );

    // MO09 — warmupSteps: the schedule sent is 0 and nothing else; a 1, planted in the call, is rig-c's refusal carried by code.
    const cand = pos.builds[0]?.model ?? '';
    const ref = pos.builds[1]?.model ?? '';
    const case9 = pos.e === null ? motionCaseOf(autoRigConfig()) : null;
    const bend: StimulusPose = { chain: 'hem', degrees: 5, links: ['hem0', 'hem1'] };
    const written = { animations: { idle: { duration: 1, tracks: [] } } };
    const addBends = (stimulus: StimulusPose[], motion: Record<string, unknown> = written) =>
      case9 === null ? null : stimulusMotion({ ...case9, stimulus }, motion);
    const added = addBends([bend]);
    const invalidBends = [
      addBends([]), addBends([bend, bend]), addBends([{ ...bend, degrees: Infinity }]),
      addBends([{ ...bend, links: ['hem0', 'hem0'] }]), addBends([{ ...bend, links: [''] }]),
      addBends([Object.create(bend) as StimulusPose]), addBends([bend], Object.create(written) as Record<string, unknown>),
      addBends([bend], { animations: { idle: { duration: Infinity } } }),
    ];
    say('MO1791_STIMULUS_MUST_SURVIVE_THE_COMPARISON_BUILD',
      added !== null && 'motion' in added && Object.keys(added.motion.animations as object).join() === 'idle,stimulus hem +5,stimulus hem -5' &&
      invalidBends.every(r => r !== null && 'problem' in r && r.problem.code === 'AUTO_MESH_MOTION_INPUT'),
      JSON.stringify(invalidBends), 'a malformed bend must never disappear or overwrite another bend when the animation map is written');

    const sent = pos.rows.length > 0 ? ((auto(pos.rows[0])?.motion_report as { effective?: { schedule?: { physics?: { warmupSteps?: unknown } } } } | undefined)?.effective?.schedule?.physics?.warmupSteps ?? 'absent') : 'absent';
    const planted9 =
      case9 === null
        ? null
        : runComparison(AT, motionInput(case9, { maxLocalDeformation: 1 }, ref, cand, { ...idleSchedule(), physics: { mode: 'step', dt: 1 / IDLE_FPS, warmupSteps: 1 as unknown as 0 } }));
    say(
      'MO09_WARMUP_STEPS_OTHER_THAN_0_IS_NEVER_SENT_AND_A_PLANTED_ONE_IS_REFUSED_COMPARE_WARMUP_UNSUPPORTED',
      sent === 0 && idleSchedule().physics.mode === 'step' && (idleSchedule().physics as { warmupSteps: number }).warmupSteps === 0 && planted9 !== null && 'code' in planted9 && planted9.code === 'AUTO_MESH_MOTION_INPUT' && planted9.detail.includes('COMPARE_WARMUP_UNSUPPORTED'),
      `sent warmupSteps ${String(sent)}; planted 1 -> ${planted9 === null ? 'not run' : 'code' in planted9 ? problemLine(planted9).slice(0, 400) : 'a report'}`,
      'P10: no warm-up exists; the one schedule this package builds says 0, and rigc refuses any other value by name, which the stage carries',
    );

    // MO10 — the schedule is check's: the idle at IDLE_FPS, grid ids i/12 for i = 0..round(4 x 12), irr ids (i + IRR_OFFSET)/12, by definition.
    const walked = ((auto(pos.rows[0])?.motion_report as { candidates?: Array<{ motion?: { schedule?: { walked?: Array<{ id: string; role: string }> } } }> } | undefined)?.candidates?.[0]?.motion?.schedule?.walked ?? []);
    const count = Math.round(4 * IDLE_FPS);
    const want10 = [
      ...Array.from({ length: count + 1 }, (_v, i) => ({ phase: 'grid', t: i / IDLE_FPS })),
      ...Array.from({ length: count }, (_v, i) => ({ phase: 'irr', t: (i + IRR_OFFSET) / IDLE_FPS })),
    ];
    const ok10 =
      walked.length === want10.length &&
      walked.every((f, i) => {
        const [anim, phase, t] = f.id.split('@');
        return anim === 'idle' && phase === want10[i].phase && Math.abs(Number(t) - want10[i].t) <= 5e-7 && f.role === 'held-out';
      });
    say(
      'MO10_THE_SCHEDULE_IS_THE_IDLE_AS_CHECK_RENDERS_IT_49_GRID_FRAMES_AT_I_OVER_12_AND_48_OFF_GRID_ALL_HELD_OUT',
      ok10 && def?.schedule.frames.grid === count + 1 && def.schedule.frames.irr === count && def.schedule.fps === IDLE_FPS && def.schedule.held_out && def.schedule.selection.length === 0,
      `walked ${walked.length} (by hand ${count + 1} grid + ${count} irr); first ${walked[0]?.id}, last grid ${walked[count]?.id}, first irr ${walked[count + 1]?.id}`,
      'check renders `rigc render --animation idle --fps IDLE_FPS`, which poses i / fps for i = 0..round(duration x fps); the off-grid phase is frames the render never selected, and nothing chose a candidate by motion, so every frame is held out',
    );

    // MO11 — determinism: a second run writes the same bytes.
    const again = motionStage(join(root, 'again'), autoRigConfig());
    const same = (f: string): boolean => existsSync(join(pos.out, f)) && existsSync(join(again.out, f)) && readFileSync(join(pos.out, f), 'utf8') === readFileSync(join(again.out, f), 'utf8');
    say(
      'MO11_TWO_RUNS_WRITE_THE_SAME_RIG_JSON_AND_MESH_REPORT_JSON_TO_THE_BYTE',
      same('rig.json') && same('mesh_report.json') && pos.builds[1]?.model === again.builds[1]?.model,
      `rig.json ${same('rig.json')}, mesh_report.json ${same('mesh_report.json')}, reference model ${pos.builds[1]?.model === again.builds[1]?.model}`,
      'determinism is a contract: the comparison\'s document inside the row included',
    );

    // MO12 — the reference and the candidate differ only in the cloth attachment; a second difference is rigc's refusal, carried.
    const rigOf = (k: number): Record<string, unknown> => JSON.parse(pos.builds[k]?.rig ?? '{}') as Record<string, unknown>;
    const strip = (r: Record<string, unknown>): string => {
      const c = JSON.parse(JSON.stringify(r)) as { skins?: { default?: Record<string, unknown> } };
      if (c.skins?.default !== undefined) delete c.skins.default.cloth;
      return JSON.stringify(c);
    };
    const differs = JSON.stringify((rigOf(0).skins as { default: Record<string, unknown> } | undefined)?.default.cloth) !== JSON.stringify((rigOf(1).skins as { default: Record<string, unknown> } | undefined)?.default.cloth);
    const doc12 = JSON.parse(cand === '' ? '{}' : cand) as { bones?: Array<{ x: number }> };
    if (doc12.bones !== undefined) doc12.bones[1].x += 1;
    const second = case9 === null ? null : runComparison(AT, motionInput(case9, { maxLocalDeformation: 1 }, ref, `${JSON.stringify(doc12, null, 2)}\n`));
    say(
      'MO12_REFERENCE_AND_CANDIDATE_RIGS_DIFFER_ONLY_IN_THE_COMPARED_ATTACHMENT_AND_A_PLANTED_SECOND_DIFFERENCE_IS_COMPARE_INPUTS_DIFFER',
      pos.builds.length === 2 && strip(rigOf(0)) === strip(rigOf(1)) && differs && second !== null && 'code' in second && second.code === 'AUTO_MESH_MOTION_INPUT' && second.detail.includes('COMPARE_INPUTS_DIFFER') && second.detail.includes('bones["body"].x'),
      `rig.json outside skins.default.cloth identical: ${strip(rigOf(0)) === strip(rigOf(1))}; cloth differs: ${differs}; a moved body bone -> ${second === null ? 'not run' : 'code' in second ? problemLine(second).slice(0, 400) : 'a report'}`,
      'correction 5: one RigSpec with one attachment swapped; anything else confounds the comparison and rigc refuses it by name',
    );

    const input776 = case9 === null ? null : motionInput(case9, { maxLocalDeformation: 1 }, ref, cand);
    const bound776 = input776 === null ? null : (({ candidates: _unused, ...bound }) => bound)(input776);
    const prepared776 = bound776 === null ? null : prepareComparison(AT, bound776);
    const preparedReport776 = input776 === null || prepared776 === null || 'code' in prepared776 ? null : runPreparedComparison(AT, prepared776, input776);
    const oneShot776 = input776 === null ? null : runComparison(AT, input776);
    say(
      'MO776_PREPARED_REFERENCE_PRESERVES_THE_ONE_SHOT_REPORT_EXACTLY',
      preparedReport776 !== null && !('code' in preparedReport776) && oneShot776 !== null && !('code' in oneShot776) && isDeepStrictEqual(preparedReport776, oneShot776) && JSON.stringify(preparedReport776) === JSON.stringify(oneShot776),
      `prepared ${preparedReport776 === null ? 'not run' : 'code' in preparedReport776 ? problemLine(preparedReport776) : 'report'}; one-shot ${oneShot776 === null ? 'not run' : 'code' in oneShot776 ? problemLine(oneShot776) : 'report'}`,
      'issue #776: the installed prepared-reference API produces the same complete report as one-shot comparison, with exact numbers and serialized bytes',
    );
    const mismatch776 = input776 === null || prepared776 === null || 'code' in prepared776 ? null : runPreparedComparison(AT, prepared776, { ...input776, bounds: { ...input776.bounds, maxLocalDeformation: 2 } });
    const malformed776 = bound776 === null ? null : prepareComparison(AT, { ...bound776, reference: { ...bound776.reference, model: '{}' } });
    const refused776 = (value: typeof mismatch776, code: string): boolean => value !== null && 'code' in value && value.code === 'AUTO_MESH_MOTION_INPUT' && value.object === AT && value.detail.includes(code);
    say(
      'MO776_PREPARE_AND_REUSE_REFUSALS_KEEP_THE_PARTS_INPUT_ERROR_BOUNDARY',
      refused776(mismatch776, 'COMPARE_PREPARED_MISMATCH') && malformed776 !== null && 'code' in malformed776 && malformed776.code === 'AUTO_MESH_MOTION_INPUT' && malformed776.object === AT,
      `changed bound: ${mismatch776 === null ? 'not run' : 'code' in mismatch776 ? problemLine(mismatch776) : 'report'}; malformed reference: ${malformed776 === null ? 'not run' : 'code' in malformed776 ? problemLine(malformed776) : 'handle'}`,
      'issue #776: the same installed MeshReductionError identity reaches both wrappers; a changed bound and malformed reference are named input refusals',
    );

    // MO13 — a reference that fails its own art bounds is rigc's COMPARE_REFERENCE_FAILS, carried.
    const doc13 = JSON.parse(ref === '' ? '{}' : ref) as Record<string, unknown>;
    if (ref !== '') {
      const uv = clothOf(doc13).uvs;
      for (let k = 0; k < uv.length; k++) uv[k] = 0.5 + (uv[k] - 0.5) / 2;
    }
    const refFails = case9 === null || ref === '' ? null : runComparison(AT, motionInput(case9, { maxLocalDeformation: 1 }, `${JSON.stringify(doc13, null, 2)}\n`, cand));
    say(
      'MO13_A_REFERENCE_THAT_FAILS_ITS_OWN_ART_FIT_IS_COMPARE_REFERENCE_FAILS_CARRIED_AS_AUTO_MESH_MOTION_INPUT',
      refFails !== null && 'code' in refFails && refFails.code === 'AUTO_MESH_MOTION_INPUT' && refFails.detail.includes('COMPARE_REFERENCE_FAILS') && refFails.detail.includes('MQ_COVERAGE'),
      refFails === null ? 'not run' : 'code' in refFails ? problemLine(refFails).slice(0, 500) : 'a report',
      'P8: a deviation from a reference that does not carry its own art is not evidence (its UVs halved about the centre: half the art uncovered)',
    );

    // MO14 — a reference rigc's gate refuses is the part's refusal; nothing written.
    const refRed = motionStage(join(root, 'refred'), autoRigConfig(), undefined, (call) => (call === 1 ? { status: 1, out: '  FAIL  A13_PLANTED: the reference refused by a planted gate\n' } : null));
    say(
      'MO14_A_REFERENCE_THE_GATE_REFUSES_IS_AUTO_MESH_MOTION_INPUT_NAMING_ITS_FAIL_LINE_AND_NOTHING_IS_WRITTEN',
      has(refRed.e, 'AUTO_MESH_MOTION_INPUT', AT, 'unreduced source mesh', 'A13_PLANTED') && !existsSync(refRed.out) && refRed.log.some((l) => l.includes('reference "cloth"') && l.endsWith('exit 1')),
      lines(refRed.e),
      'the reference is independently gated (P8): rigc\'s build runs on it as on the candidate, and a red one is not compared against',
    );

    // MO15 — deformMayFold: a planted fold (vertex 0 hung from both links with offsets +-4000 along x that cancel at setup).
    const fold = (_call: number, doc: Record<string, unknown>, reference: boolean): void => {
      if (reference) return;
      const v = clothOf(doc).vertices.bindings[0];
      const a = v.find((b) => b.bone === 'hem0');
      const b = v.find((b2) => b2.bone === 'hem1');
      if (a === undefined || b === undefined) return;
      v.splice(0, v.length, { bone: 'hem0', x: a.x + 4000, y: a.y, weight: 0.5 }, { bone: 'hem1', x: b.x - 4000, y: b.y, weight: 0.5 });
    };
    const loose = { maxLocalDeformation: 1e6 };
    const foldNo = motionStage(join(root, 'fold-no'), withBounds(loose), fold);
    const foldYes = motionStage(join(root, 'fold-yes'), withBounds({ ...loose, deformMayFold: true }), fold);
    const yesRow = auto(foldYes.rows[0]);
    const inv = yesRow !== undefined && typeof yesRow.deformation !== 'string' ? yesRow.deformation.rows.find((r) => r.code === 'MQ_INVERSION') : undefined;
    const folds = ((yesRow?.motion_report as { candidates?: Array<{ motion?: { rows?: Array<{ code: string; motion?: { folds?: unknown[] } }> } }> } | undefined)?.candidates?.[0]?.motion?.rows ?? []).find((r) => r.code === 'MQ_INVERSION')?.motion?.folds ?? [];
    const mayFoldRig = existsSync(join(foldYes.out, 'rig.json')) ? (JSON.parse(readFileSync(join(foldYes.out, 'rig.json'), 'utf8')) as { invariants?: { deformMayFold?: Array<{ slot: string }> } }) : null;
    say(
      'MO15_DEFORM_MAY_FOLD_TRUE_LETS_A_PLANTED_FOLD_THROUGH_MQ_INVERSION_LISTED_AND_FALSE_REFUSES_IT',
      has(foldNo.e, 'AUTO_MESH_MOTION', 'MQ_INVERSION fail') &&
        !existsSync(foldNo.out) &&
        foldYes.e === null &&
        inv?.state === 'undeclared' &&
        (inv.value ?? 0) >= 1 &&
        folds.length >= 1 &&
        mayFoldRig?.invariants?.deformMayFold?.[0]?.slot === 'cloth',
      `false: ${lines(foldNo.e)}; true: ${lines(foldYes.e)}, MQ_INVERSION ${inv?.state} ${inv?.value}, ${folds.length} fold(s) listed`,
      'a permitted fold stays visible (contract §3): the slot is declared in invariants.deformMayFold, the row holds no bound and keeps its count; without the declaration the same fold refuses the part',
    );
    const plainRig = existsSync(join(pos.out, 'rig.json')) ? readFileSync(join(pos.out, 'rig.json'), 'utf8') : '';
    say(
      'MO16_INVARIANTS_DEFORM_MAY_FOLD_IS_WRITTEN_ONLY_WHEN_THE_AUTHOR_SET_IT',
      plainRig !== '' && !plainRig.includes('deformMayFold') && mayFoldRig !== null,
      `default rig.json mentions deformMayFold: ${plainRig.includes('deformMayFold')}; with the flag: ${JSON.stringify(mayFoldRig?.invariants?.deformMayFold)}`,
      'no rig moves a byte for a field it did not set',
    );

    // MO17 — the row: the motion rows, the schedule, and the whole compare document after quality_report, keys in order.
    const keys17 = row === undefined ? [] : Object.keys(row);
    const doc17 = row?.motion_report as { operation?: string; motionRequired?: boolean; poser?: { kind?: string; rigcVersion?: string } } | undefined;
    const rigcVersion = (JSON.parse(readFileSync(join(ROOT, 'node_modules', '@rig-c', 'core', 'package.json'), 'utf8')) as { version: string }).version;
    say(
      'MO17_THE_ROW_CARRIES_THE_MOTION_ROWS_THE_SCHEDULE_AND_THE_COMPARE_DOCUMENT_AFTER_QUALITY_REPORT',
      keys17.slice(-3).join() === 'deformation,quality_report,motion_report' &&
        def !== null &&
        def.rows.map((r) => r.code).join() === 'MQ_INVERSION,MQ_LOCAL_DEFORMATION,MQ_SQUASH,MQ_STRETCH' &&
        local !== undefined &&
        local.worst_frame !== null &&
        (local.samples ?? 0) > (local.art_samples ?? 0) &&
        doc17?.operation === 'compare' &&
        doc17.motionRequired === true &&
        doc17.poser?.kind === 'core' &&
        doc17.poser.rigcVersion === rigcVersion,
      `keys ...${keys17.slice(-3).join(',')}; rows ${def?.rows.map((r) => `${r.code} ${r.state} ${r.value}`).join(', ')}; local samples ${local?.samples} (art ${local?.art_samples}); document ${doc17?.operation}, poser ${doc17?.poser?.kind} ${doc17?.poser?.rigcVersion}`,
      'issue #126 "Evidence and reports": worst value, worst frame, sample counts, the schedule walked and the whole document; the reference hull UVs are samples beside the art pixels',
    );

    // MO18 — the build line.
    const line18 = pos.log.find((l) => l.includes('mesh cloth')) ?? '';
    const m18 = / motion (\S+) <= 1 at (idle@\S+)$/.exec(line18);
    say(
      'MO18_THE_MESH_LINE_ENDS_MOTION_VALUE_LE_BOUND_AT_FRAME_AS_THE_ROW_HOLDS_THEM',
      m18 !== null && Number(m18[1]) === local?.value && m18[2] === local.worst_frame && pos.log.some((l) => l.includes('reference "cloth"') && l.endsWith('exit 0')),
      line18.trim(),
      'the build line adds `motion <value> <= <bound> at <frame>`, and the reference build\'s gate is printed beside the candidate\'s',
    );

    // MO19 — stretch bounds: absent, reported and not gated; declared at 1 both ways, a skinned bend that is not rigid fails one by name.
    const stretched = case9 === null ? null : runComparison(AT, motionInput(case9, { maxLocalDeformation: 1, maxStretch: 1, minStretch: 1 }, ref, cand));
    const v19 = stretched === null || 'code' in stretched ? null : motionVerdict(AT, stretched);
    const undeclared = def?.rows.filter((r) => r.code === 'MQ_STRETCH' || r.code === 'MQ_SQUASH').every((r) => r.state === 'undeclared' && r.bound === null) ?? false;
    say(
      'MO19_STRETCH_BOUNDS_ABSENT_ARE_REPORTED_NOT_GATED_AND_DECLARED_THEY_GATE_BY_NAME',
      undeclared && v19 !== null && v19.code === 'AUTO_MESH_MOTION' && (v19.detail.includes('MQ_STRETCH fail') || v19.detail.includes('MQ_SQUASH fail')),
      `absent: ${def?.rows.filter((r) => r.code === 'MQ_STRETCH' || r.code === 'MQ_SQUASH').map((r) => `${r.code} ${r.state} ${r.value}`).join(', ')}; declared 1/1: ${v19 === null ? 'accepted or not run' : problemLine(v19).slice(0, 400)}`,
      'the contract\'s own rule: a row with no declared bound is undeclared and never counts as a pass; a triangle blended between two turning bones is not a rotation, so a 1/1 bound cannot hold',
    );

    // MO20 — legacy: a lattice part costs one build and writes the row it always wrote.
    const lat = motionStage(join(root, 'lattice'), rigConfig());
    const latRow = lat.rows[0] as unknown as Record<string, unknown> | undefined;
    say(
      'MO20_A_LATTICE_RIG_RUNS_ONE_BUILD_PRINTS_NO_REFERENCE_AND_ITS_ROW_HAS_NO_MOTION_FIELD',
      lat.e === null && lat.builds.length === 1 && !lat.log.some((l) => l.includes('reference')) && latRow !== undefined && !('deformation' in latRow) && !('motion_report' in latRow),
      `${lines(lat.e)}; builds ${lat.builds.length}; row keys ${latRow === undefined ? 'none' : Object.keys(latRow).join(',')}`,
      'existing inputs behave as before: no motion gate where no part is auto (the example builds\' byte identity is the pull request\'s table)',
    );

    runAutoReplayCases(say, root, pos, dependencies);
    runAutoStageBCases(say, root, pos, dependencies);
    runAutoSelectionCases(say, root, pos, dependencies);
    runAutoResidualCases(say, root, pos, dependencies);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return bad();
}

/**
 * The acceptance loop with a replay (issue #126, rigc#1266 mechanism 2, rig-c 2.24.0; `src/autoreplay.ts`): MO21–MO34
 * of the auto-motion suite. `pos` is MO01's run, the fixture's cloth accepted outright with no search.
 */
function runAutoReplayCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  root: string,
  pos: MotionStageRun,
  { autoRigConfig, buildRig, motionCaseOf, motionStage, ROOT }: Pick<AutoMotionSuiteDependencies, 'autoRigConfig' | 'buildRig' | 'motionCaseOf' | 'motionStage' | 'ROOT'>,
): void {
  const AT = 'config.meshes.cloth.auto';
  const has = (e: PartsError | null, code: string, ...words: string[]): boolean => e !== null && e.problems.some((p) => p.code === code && words.every((w) => `${p.object} ${p.detail}`.includes(w)));
  const lines = (e: PartsError | null): string => (e === null ? 'nothing refused' : e.problems.map(problemLine).join('; ').slice(0, 1500));
  const auto = (r: MeshReport | undefined): AutoMeshReport | undefined => (r !== undefined && 'mode' in r && r.mode === 'auto' ? r : undefined);
  const region = { name: 'pinch', shape: 'circle', cx: 18, cy: 14, r: 2, band: 2, bone: 'soft', maxEdgeLength: 2, transition: 1, grade: 1, minArtSamples: 1 };
  // The full result's candidate build (call 0) moved 5 world units at one vertex, as MO02 plants it; nothing else.
  const plantFull = (call: number, doc: Record<string, unknown>, reference: boolean): void => {
    if (call !== 0 || reference) return;
    for (const b of clothOf(doc).vertices.bindings[0]) b.x += 5;
  };
  // Every candidate build — the full result's and every replay's — moved the same way: no replay can pass.
  const plantAll = (_call: number, doc: Record<string, unknown>, reference: boolean): void => {
    if (reference) return;
    for (const b of clothOf(doc).vertices.bindings[0]) b.x += 5;
  };
  const c0 = motionCaseOf(autoRigConfig());
  const N = c0?.search.acceptedAt.length ?? 0;
  const I = c0?.search.inserted ?? 0;
  const srcVertices = c0 === null ? 0 : c0.reference.uvs.length / 2;

  // MO21 — the positive control: the full result planted to fail, the replays unplanted; a step is chosen, gated, written.
  const rep = motionStage(join(root, 'replay'), autoRigConfig(), plantFull);
  const rrow = auto(rep.rows[0]);
  const rp = ((x) => (x !== undefined && 'max_replays' in x ? x : undefined))(rrow?.replay);
  const passed = (rp?.probes ?? []).filter((p) => p.verdict === 'pass').map((p) => p.step);
  say(
    'MO21_A_FULL_RESULT_THE_GATE_REFUSES_IS_REPLACED_BY_A_REPLAYED_STEP_THAT_PASSES_AND_THE_PART_IS_WRITTEN',
    rep.e === null &&
      existsSync(join(rep.out, 'rig.json')) &&
      rp !== undefined &&
      rp.chosen_step > I &&
      rp.chosen_step < N &&
      rp.chosen_step === Math.max(...passed) &&
      rp.replays === rp.probes.length &&
      rep.builds.length === 2 + rp.replays + 2 &&
      rrow?.termination.reason === 'replayed-to-accepted-step' &&
      typeof rrow.deformation !== 'string' &&
      rrow.deformation.verdict === 'pass',
    `${lines(rep.e)}; N ${N}, I ${I}; chosen ${rp?.chosen_step}, probes ${JSON.stringify(rp?.probes.map((p) => [p.step, p.verdict, p.value]))}; builds ${rep.builds.length}`,
    'rigc#1266 mechanism 2: a less-reduced step of the same run, replayed by stopAfterAccepted, chosen on the grid frames and accepted on the whole idle, is written instead of a refusal; the builds are the first gate and reference, one unpacked build per replay, and the gate and reference of the rig as written',
  );

  // MO22 — selection passes and held out fails: refused naming both. The bound sits between the two role values of
  // MO01's documents (by the definition of the midpoint); the frames read lower are declared the selection.
  const cand = pos.builds[0]?.model ?? '';
  const ref = pos.builds[1]?.model ?? '';
  const full22 = c0 === null || cand === '' ? null : runComparison(AT, motionInput(c0, { maxLocalDeformation: 1 }, ref, cand));
  const grid22 = full22 === null || 'code' in full22 ? [] : gridFrameIds(full22);
  const irr22 = full22 === null || 'code' in full22 ? [] : (full22.candidates[0]?.motion?.schedule.walked ?? []).filter((f) => f.phase === 'irr').map((f) => f.id);
  const split22 = c0 === null || grid22.length === 0 ? null : runComparison(AT, motionInput(c0, { maxLocalDeformation: 1 }, ref, cand, splitSchedule(grid22)));
  const roles22 = split22 === null || 'code' in split22 ? null : roleReadings(split22);
  const s22 = roles22?.selection?.value ?? null;
  const h22 = roles22?.held_out?.value ?? null;
  const mid22 = s22 === null || h22 === null ? null : (s22 + h22) / 2;
  const lowIsGrid = s22 !== null && h22 !== null && s22 < h22;
  const planted22 =
    c0 === null || mid22 === null ? null : runComparison(AT, motionInput(c0, { maxLocalDeformation: mid22 }, ref, cand, { ...idleSchedule(), selection: lowIsGrid ? grid22 : irr22 }));
  const v22 = planted22 === null || 'code' in planted22 ? null : finalVerdict(AT, 7, 9, planted22);
  const ok22 = split22 === null || 'code' in split22 ? null : finalVerdict(AT, 7, 9, split22);
  say(
    'MO22_A_REPLAY_THAT_PASSES_ON_SELECTION_AND_FAILS_HELD_OUT_IS_REFUSED_NAMING_BOTH_VALUES_AND_FRAMES',
    s22 !== null &&
      h22 !== null &&
      s22 !== h22 &&
      ok22 === null &&
      v22 !== null &&
      v22.code === 'AUTO_MESH_MOTION' &&
      v22.detail.includes('the replay to accepted step 7 of 9') &&
      /selection \S+ <= \S+ at idle@/.test(v22.detail) &&
      /held out \S+ > \S+ at idle@/.test(v22.detail),
    `selection ${s22}, held out ${h22}, bound ${mid22} (${lowIsGrid ? 'grid' : 'irr'} declared the selection); at 1: ${ok22 === null ? 'accepted' : problemLine(ok22)}; between: ${v22 === null ? 'accepted' : problemLine(v22).slice(0, 600)}`,
    'Q9: a candidate chosen on some frames is accepted only when the frames it was not chosen by pass too; the refusal names each role\'s value and worst frame, so a reader sees which side failed',
  );

  // MO23 — no removal step passes: the source is not written as a result; the words say so, and nothing is written.
  const none = motionStage(join(root, 'replay-none'), autoRigConfig(), plantAll);
  const probes23 = /kept none \(([^)]*)\)/.exec(lines(none.e))?.[1] ?? '';
  say(
    'MO23_WHEN_NO_REMOVAL_STEP_PASSES_THE_PART_IS_REFUSED_NO_REDUCTION_PASSES_THE_MOTION_BOUND_AND_THE_SOURCE_IS_NOT_WRITTEN',
    has(none.e, 'AUTO_MESH_MOTION', AT, 'no reduction passes the motion bound', `the full result (accepted step ${N} of ${N})`, 'MQ_LOCAL_DEFORMATION fail', 'the source (step 0) is not an automatic result') &&
      !existsSync(none.out) &&
      probes23 !== '' &&
      !probes23.includes(' pass') &&
      none.builds.length === 2 + probes23.split(', ').length,
    `${lines(none.e)}; builds ${none.builds.length}`,
    'n = 0 is the source: writing it as an automatic result would silently defeat the mode (the brief\'s choice, made here: refuse by name); a search that keeps no removal step refuses the part with every probe named',
  );

  // MO24 — a region: the first I accepted steps are the refinement's insertions, and no step at or below I is probed.
  const regionConfig = autoRigConfig((_c, a) => (a.regions = [region]));
  const c24 = motionCaseOf(regionConfig);
  const I24 = c24?.search.inserted ?? 0;
  const inRef = c24 === null || I24 === 0 ? null : c24.search.replay(1);
  const refined = motionStage(join(root, 'replay-region'), regionConfig, plantFull);
  const steps24 = refined.e === null ? (auto(refined.rows[0])?.replay?.probes.map((p) => p.step) ?? []) : (/kept none \(([^)]*)\)/.exec(lines(refined.e))?.[1] ?? '').split(', ').map((s) => Number(/^step (\d+)/.exec(s)?.[1] ?? NaN));
  say(
    'MO24_A_REPLAY_INSIDE_THE_REFINEMENT_IS_NEVER_PROBED_EVERY_PROBE_IS_A_REMOVAL_STEP',
    I24 > 0 && steps24.length > 0 && steps24.every((s) => Number.isInteger(s) && s > I24 && s < (c24?.search.acceptedAt.length ?? 0)) && inRef !== null,
    `I ${I24} of N ${c24?.search.acceptedAt.length}; probed ${JSON.stringify(steps24)}; ${lines(refined.e)}; replay to step 1 (inside the refinement), asked directly: ${inRef === null ? 'not asked' : 'code' in inRef ? problemLine(inRef).slice(0, 300) : 'a mesh'}`,
    'a refinement step is not required to meet the targets (rigc#1268, "Inside a refinement"), and a step at or below I is the source refined, not a reduction; the bisection runs over (I, N) only',
  );

  // MO25 — replayVerdict: the termination rig-c promised AND every declared geometry row passing; each plant refused by name.
  let input25: MeshReductionInput | null = null;
  buildRig(parseConfig(autoRigConfig()), rigParts(), rigImages(), undefined, undefined, (o, i) => {
    input25 ??= i;
    return runReduction(o, i);
  });
  const in25 = input25 as MeshReductionInput | null;
  const k = Math.floor((I + N) / 2);
  const r25 = in25 === null ? null : runReduction(AT, { ...in25, stopAfterAccepted: k });
  const acc = c0?.search.acceptedAt ?? [];
  const forge = (edit: (rep: MeshQualityReport) => void): { mesh: ReducedMesh | null; report: MeshQualityReport } | null => {
    if (r25 === null || 'code' in r25) return null;
    const report = structuredClone(r25.report);
    edit(report);
    return { mesh: r25.mesh, report };
  };
  const v = (x: { mesh: ReducedMesh | null; report: MeshQualityReport } | null): string => (x === null ? 'not run' : ((r) => (r.accepted ? 'accepted' : `${r.problem.code}: ${r.problem.detail}`))(replayVerdict(AT, k, acc, x)));
  const clean25 = v(forge(() => {}));
  const geo25 = v(
    forge((rp2) => {
      const row = rp2.candidates[0]?.geometry?.rows.find((r) => r.bound !== null);
      if (row !== undefined) row.state = 'fail';
    }),
  );
  const steps25 = v(forge((rp2) => rp2.termination?.reason === 'replayed-to-accepted-step' && (rp2.termination.acceptedSteps = k + 1)));
  const tried25 = v(forge((rp2) => rp2.termination?.reason === 'replayed-to-accepted-step' && (rp2.termination.candidatesTried += 1)));
  const own25 = v(forge((rp2) => rp2.candidates[0]?.changes?.acceptedAt.pop()));
  const asFull25 = in25 === null ? 'not run' : v(((r) => ('code' in r ? null : r))(runReduction(AT, in25)));
  say(
    'MO25_A_REPLAY_IS_ACCEPTED_ONLY_ON_THE_PROMISED_TERMINATION_WITH_EVERY_DECLARED_GEOMETRY_ROW_PASSING',
    clean25 === 'accepted' &&
      geo25.startsWith('AUTO_MESH_ACCEPTED') &&
      steps25.startsWith('AUTO_MESH_TERMINATION') &&
      steps25.includes(`reports acceptedSteps ${k + 1}`) &&
      tried25.startsWith('AUTO_MESH_TERMINATION') &&
      tried25.includes(`where the full run's acceptedAt[${k - 1}].step is ${acc[k - 1]?.step}`) &&
      own25.startsWith('AUTO_MESH_TERMINATION') &&
      own25.includes(`not the full run's first ${k}`) &&
      asFull25.startsWith('AUTO_MESH_TERMINATION') &&
      asFull25.includes('ended no-further-valid-reduction'),
    `step ${k}: clean ${clean25}; a declared row failing -> ${geo25.slice(0, 160)}; acceptedSteps k+1 -> ${steps25.slice(0, 160)}; candidatesTried +1 -> ${tried25.slice(0, 200)}; own acceptedAt short -> ${own25.slice(0, 160)}; the full run handed as a replay -> ${asFull25.slice(0, 160)}`,
    'Q2: replayed-to-accepted-step is accepted on the same footing as no-further-valid-reduction, provided every declared row passes; a replay that breaks the contract (one step early or late, another attempt count) is not a candidate',
  );

  // MO26 — the irr frames are never in selection: by definition from the schedule rig-c walked.
  const walked26 = ((rrow?.motion_report as { candidates?: Array<{ motion?: { schedule?: { walked?: Array<{ id: string; phase: string; role: string }>; heldOutClaim?: boolean; selection?: string[] } } }> } | undefined)?.candidates?.[0]?.motion?.schedule) ?? null;
  const count = Math.round(4 * IDLE_FPS);
  const forged26 = { candidates: [{ motion: { schedule: { walked: [{ id: 'idle@grid@0', phase: 'grid' }, { id: 'idle@irr@0.031831', phase: 'irr' }] } } }] } as unknown as MeshQualityReport;
  const sel26 = selectionSchedule(grid22);
  say(
    'MO26_THE_IRR_FRAMES_ARE_NEVER_IN_SELECTION_THE_SEARCH_WALKS_GRID_ALONE_AND_THE_FINAL_SCHEDULE_HOLDS_IRR_OUT',
    walked26 !== null &&
      (walked26.walked ?? []).length === 2 * count + 1 &&
      (walked26.walked ?? []).every((f) => (f.phase === 'grid') === (f.role === 'selection') && (f.phase === 'irr') === (f.role === 'held-out')) &&
      walked26.heldOutClaim === true &&
      (walked26.selection ?? []).length === count + 1 &&
      sel26.phases.join() === 'grid' &&
      sel26.selection.length === count + 1 &&
      sel26.selection.every((id) => id.startsWith('idle@grid@')) &&
      gridFrameIds(forged26).join() === 'idle@grid@0',
    `final schedule: ${walked26?.walked?.length} frame(s), selection ${walked26?.selection?.length}, held out claim ${walked26?.heldOutClaim}; search schedule phases [${sel26.phases.join()}], ${sel26.selection.length} id(s); a forged walk of one grid and one irr frame -> [${gridFrameIds(forged26).join()}]`,
    'Q9: the choosing reads only the grid frames (the search walks no irr frame), the irr frames of the same idle are held out, and the held-out claim is rig-c\'s, from its own walk',
  );

  // MO27 — determinism on the replay path.
  const again = motionStage(join(root, 'replay-again'), autoRigConfig(), plantFull);
  const same = (f: string): boolean => existsSync(join(rep.out, f)) && existsSync(join(again.out, f)) && readFileSync(join(rep.out, f), 'utf8') === readFileSync(join(again.out, f), 'utf8');
  say(
    'MO27_TWO_RUNS_OF_THE_REPLAY_PATH_WRITE_THE_SAME_BYTES',
    same('rig.json') && same('mesh_report.json') && rep.log.join('\n').split(rep.out).join('') === again.log.join('\n').split(again.out).join(''),
    `rig.json ${same('rig.json')}, mesh_report.json ${same('mesh_report.json')}, log (out path removed) ${rep.log.join('\n').split(rep.out).join('') === again.log.join('\n').split(again.out).join('')}`,
    'determinism is a contract: the bisection depends only on its answers, and no clock is written (the survey tool reports wall time, the row does not)',
  );

  // MO28 — the no-search path: the row as before, rig-c's new key the only addition, no replay build.
  const prow = auto(pos.rows[0]);
  const changes28 = ((prow?.quality_report as { candidates?: Array<{ changes?: Record<string, unknown> }> } | undefined)?.candidates?.[0]?.changes) ?? {};
  const keys28 = Object.keys(changes28);
  const acc28 = changes28.acceptedAt as AcceptedOperation[] | undefined;
  const want28 = 'part,vertices,triangles,hull,bones,max_influences,mean_influences,art_coverage,mode,settings,source,result,residuals,worst_residual,worst_region,motion_amplitude,termination,weights,regions,deformation,quality_report,motion_report';
  say(
    'MO28_A_PART_THE_GATE_ACCEPTS_OUTRIGHT_WRITES_ITS_ROW_WITH_NO_REPLAY_AND_ONLY_THE_AMPLITUDE_KEY_ADDED_BY_THIS_PACKAGE',
    prow !== undefined &&
      Object.keys(prow).join() === want28 &&
      keys28[keys28.length - 1] === 'acceptedAt' &&
      acc28 !== undefined &&
      acc28.length === prow.result.insertedVertices + prow.result.removedVertices &&
      pos.builds.length === 2 &&
      !pos.log.some((l) => l.includes('replay')),
    `row keys ${prow === undefined ? 'none' : Object.keys(prow).join(',')}; changes keys ${keys28.join(',')}; acceptedAt ${acc28?.length} = inserted ${prow?.result.insertedVertices} + removed ${prow?.result.removedVertices}; builds ${pos.builds.length}`,
    'existing behaviour holds where the gate passes: no search runs; the one key this package added is motion_amplitude (issue #126 Q2, after worst_region), and rig-c\'s acceptedAt is written last in changes (rigc#1268), one entry per operation since 2.25.0',
  );

  // MO29 — the loaded rig-c is 2.24.0 or later and reads stopAfterAccepted; a planted bad value is its refusal, carried.
  const ver = (JSON.parse(readFileSync(join(ROOT, 'node_modules', '@rig-c', 'core', 'package.json'), 'utf8')) as { version: string }).version;
  const [maj, min] = ver.split('.').map(Number);
  const bad29 = in25 === null ? null : runReduction(AT, { ...in25, stopAfterAccepted: 1.5 });
  const neg29 = in25 === null ? null : runReduction(AT, { ...in25, stopAfterAccepted: -1 });
  const zero29 = in25 === null ? null : runReduction(AT, { ...in25, stopAfterAccepted: 0 });
  say(
    'MO29_THE_LOADED_RIG_C_IS_2_24_OR_LATER_AND_A_STOP_THAT_IS_NOT_A_WHOLE_NUMBER_IS_REFUSED_BY_NAME',
    (maj > 2 || (maj === 2 && min >= 24)) &&
      bad29 !== null &&
      'code' in bad29 &&
      bad29.code === 'AUTO_MESH_INPUT' &&
      bad29.detail.includes('stopAfterAccepted') &&
      neg29 !== null &&
      'code' in neg29 &&
      zero29 !== null &&
      !('code' in zero29) &&
      zero29.report.termination?.reason === 'replayed-to-accepted-step' &&
      zero29.report.termination.acceptedSteps === 0,
    `rig-c ${ver}; 1.5 -> ${bad29 === null ? 'not run' : 'code' in bad29 ? problemLine(bad29).slice(0, 300) : 'a report'}; -1 -> ${neg29 === null ? 'not run' : 'code' in neg29 ? neg29.code : 'a report'}; 0 -> ${zero29 === null || 'code' in zero29 ? 'refused' : terminationText(zero29.report.termination)}`,
    'the replay is rig-c 2.24.0\'s (rigc#1268): package.json asks for ^2.24.0, and an older rig-c would ignore the field and return the full result — which MO25\'s termination check would refuse',
  );

  // MO30 — the replay returns what the contract promises on this input: step N is the full result, byte for byte, and
  // each removal step k at or past I has, by definition, sourceVertices + I − (k − I) vertices.
  const fullRig = c0 === null ? null : buildRig(parseConfig(autoRigConfig()), rigParts(), rigImages());
  const fullAtt = fullRig === null ? null : JSON.stringify(fullRig.rig.skins.default.cloth);
  const atN = c0 === null ? null : c0.search.replay(N);
  const atK = c0 === null ? null : c0.search.replay(k);
  const atPrev = c0 === null ? null : c0.search.replay(N - 1);
  const verts = (x: ReturnType<AutoMotionCase['search']['replay']> | null): number => (x === null || 'code' in x ? -1 : x.row.vertices);
  say(
    'MO30_A_REPLAY_TO_STEP_N_IS_THE_FULL_RESULT_BYTE_FOR_BYTE_AND_EVERY_REMOVAL_STEP_HAS_THE_VERTEX_COUNT_ITS_NUMBER_SAYS',
    atN !== null &&
      !('code' in atN) &&
      JSON.stringify({ cloth: atN.attachment }) === fullAtt &&
      verts(atN) === srcVertices + I - (N - I) &&
      verts(atPrev) === srcVertices + I - (N - 1 - I) &&
      verts(atK) === srcVertices + I - (k - I),
    `N ${N}, I ${I}, source ${srcVertices} vertices; step N attachment identical to the full result's: ${atN !== null && !('code' in atN) && JSON.stringify({ cloth: atN.attachment }) === fullAtt}; vertices at N ${verts(atN)}, N-1 ${verts(atPrev)}, ${k} ${verts(atK)}`,
    'STOP condition of the brief: a replay that does not return the promised bytes on a parts input; each accepted removal takes one vertex, each insertion adds one, so the count at step k is derived from k',
  );

  // MO31 — the row: the search's fields, before deformation; the step's own termination and counts.
  const keys31 = rrow === undefined ? [] : Object.keys(rrow);
  const tried31 = (rp?.probes ?? []).filter((p) => p.verdict !== 'refused').reduce((n, p) => n + acc[p.step - 1].step, 0);
  say(
    'MO31_THE_ROW_CARRIES_THE_SEARCH_BEFORE_DEFORMATION_AND_THE_CHOSEN_STEPS_TERMINATION_AND_COUNTS',
    rp !== undefined &&
      rrow !== undefined &&
      keys31.slice(-4).join() === 'replay,deformation,quality_report,motion_report' &&
      Object.keys(rp).join() === 'rule,accepted_steps,refinement_steps,chosen_step,replays,max_replays,candidates_tried,full,probes,selection,held_out' &&
      rp.accepted_steps === N &&
      rp.refinement_steps === I &&
      rp.max_replays === Math.ceil(Math.log2(N - I)) &&
      rp.replays <= rp.max_replays &&
      rp.candidates_tried === tried31 &&
      rp.full !== null &&
      rp.full.state === 'fail' &&
      rp.rule.includes('not necessarily the last') &&
      (rp.selection?.frame ?? '').startsWith('idle@grid@') &&
      (rp.held_out?.frame ?? '').startsWith('idle@irr@') &&
      rrow.termination.reason === 'replayed-to-accepted-step' &&
      rrow.termination.acceptedSteps === rp.chosen_step &&
      rrow.termination.candidatesTried === acc[rp.chosen_step - 1].step &&
      rrow.vertices === srcVertices + I - (rp.chosen_step - I),
    `keys ...${keys31.slice(-4).join(',')}; replay ${JSON.stringify(rp === undefined ? null : { ...rp, rule: undefined, probes: rp.probes.length })}; candidates tried by hand ${tried31}; termination ${rrow === undefined ? 'none' : terminationText(rrow.termination)}`,
    'the row records N, the chosen n, the replays and the candidates they tried (each replay\'s own candidatesTried is acceptedAt[n - 1] by the contract), the selection and held-out readings with their worst frames, and no clock',
  );

  // MO32 — the build line.
  const line32 = rep.log.find((l) => l.includes('mesh cloth')) ?? '';
  const m32 = /replayed-to-accepted-step after (\d+) candidate\(s\); worst .*; motion (\S+) <= 1 at (idle@\S+); replayed to accepted step (\d+) of (\d+) after (\d+) replay\(s\); selection (\S+) <= 1 at (idle@grid@\S+); held out (\S+) <= 1 at (idle@irr@\S+)$/.exec(line32);
  say(
    'MO32_THE_MESH_LINE_SAYS_REPLAYED_TO_STEP_N_OF_N_AFTER_K_REPLAYS_WITH_THE_SELECTION_AND_HELD_OUT_VALUES_AS_THE_ROW_HOLDS_THEM',
    m32 !== null &&
      rp !== undefined &&
      Number(m32[4]) === rp.chosen_step &&
      Number(m32[5]) === rp.accepted_steps &&
      Number(m32[6]) === rp.replays &&
      Number(m32[7]) === rp.selection?.value &&
      m32[8] === rp.selection.frame &&
      Number(m32[9]) === rp.held_out?.value &&
      m32[10] === rp.held_out.frame &&
      rep.log.some((l) => l.includes('the rig with its replayed step(s): exit 0')) &&
      rep.log.some((l) => /^ {2}replay "cloth": bisection over the removal steps /.test(l)),
    `${line32.trim()} || ${rep.log.filter((l) => l.includes('replay')).map((l) => l.trim()).join(' || ').slice(0, 800)}`,
    'the brief\'s line: "replayed to accepted step n of N after k replays; selection v <= b at f; held out v <= b at f", the probes and the gate of the rig as written printed beside it',
  );

  // MO33 — the bisection by hand: its length, its order, and that it finds a passing prefix, not necessarily the last.
  const answers = (pass: (s: number) => boolean) => (s: number): ReplayProbe => ({ step: s, verdict: pass(s) ? 'pass' : 'fail', value: null, frame: null, reason: null });
  const holes = bisectAccepted(0, 8, answers((s) => [1, 2, 3, 7].includes(s)));
  const allPass = bisectAccepted(0, 5, answers(() => true));
  const allFail = bisectAccepted(0, 5, answers(() => false));
  const span = bisectAccepted(3, 4, answers(() => true));
  say(
    'MO33_THE_BISECTION_BY_HAND_ITS_ORDER_ITS_LENGTH_AT_MOST_CEIL_LOG2_OF_THE_SPAN_AND_A_PREFIX_NOT_NECESSARILY_THE_LAST',
    holes.chosen === 3 &&
      holes.probes.map((p) => p.step).join() === '4,2,3' &&
      allPass.chosen === 4 &&
      allPass.probes.map((p) => p.step).join() === '2,3,4' &&
      allFail.chosen === 0 &&
      allFail.probes.map((p) => p.step).join() === '2,1' &&
      span.probes.length === 0 &&
      maxReplays(41, 0) === 6 &&
      maxReplays(2, 0) === 1 &&
      maxReplays(1, 0) === 0 &&
      maxReplays(4097, 1) === 12 &&
      maxReplays(4098, 1) === 13,
    `passes at {1,2,3,7} of (0,8): chose ${holes.chosen} after ${holes.probes.map((p) => p.step).join(',')}; all pass (0,5): ${allPass.chosen} after ${allPass.probes.map((p) => p.step).join(',')}; all fail: ${allFail.chosen} after ${allFail.probes.map((p) => p.step).join(',')}; maxReplays 41/0 ${maxReplays(41, 0)}, 2/0 ${maxReplays(2, 0)}, 4097/1 ${maxReplays(4097, 1)}, 4098/1 ${maxReplays(4098, 1)}`,
    'M3: validity along the order is not monotone, so a bisection finds a passing prefix (3 here) where a later one (7) also passes; ceil(log2(N - I)) is derived from the domain, not an author number — the brief\'s ceil(log2 N) + 1 counted the endpoints, which are never replayed',
  );

  // MO34 — a source the gate would refuse against itself: no search runs, the part refused as before, nothing built.
  const self34 = c0 === null || full22 === null || 'code' in full22 ? null : runComparison(AT, motionInput(c0, { maxLocalDeformation: 1 }, ref, ref, selectionSchedule(grid22)));
  const over34 = self34 === null || 'code' in self34 ? null : (self34.candidates[0]?.geometry?.rows.find((r) => r.code === 'MQ_OVERSHOOT' && r.object.region === null)?.value ?? null);
  let builds34 = 0;
  let replays34 = 0;
  const strict34: AutoMotionCase | null =
    c0 === null || over34 === null
      ? null
      : {
          ...c0,
          artFit: { ...c0.artFit, maxOvershoot: over34 / 2 },
          search: {
            ...c0.search,
            replay: (s) => {
              replays34++;
              return c0.search.replay(s);
            },
          },
        };
  const fullProblem: Problem = { code: 'AUTO_MESH_MOTION', object: AT, detail: 'the full result as the gate refused it (planted)' };
  const run34: MotionGateRun | null =
    full22 === null || 'code' in full22 ? null : { part: 'cloth', reference: null, report: full22, problems: [fullProblem], notCompared: null, referenceModel: ref };
  const fullRig34 = fullRig;
  const s34 =
    strict34 === null || run34 === null || fullRig34 === null
      ? null
      : replaySearch(fullRig34, strict34, run34, [], [], () => ((builds34 += 1), { status: 0, out: '' }), join(root, 'mo34'));
  say(
    'MO34_A_SOURCE_THE_GATE_WOULD_REFUSE_AGAINST_ITSELF_STARTS_NO_SEARCH_AND_THE_PART_IS_REFUSED_AS_BEFORE',
    self34 !== null &&
      !('code' in self34) &&
      motionVerdict(AT, self34) === null &&
      over34 !== null &&
      over34 > 0 &&
      s34 !== null &&
      s34.chosen === null &&
      s34.problems.length === 1 &&
      // Issue #280: the refusal is the full result's, now led by the sentence that says the source fails itself.
      s34.problems[0].code === 'AUTO_MESH_MOTION' &&
      s34.problems[0].detail.startsWith('the unreduced source itself fails in its geometry (MQ_OVERSHOOT ') &&
      s34.problems[0].detail.endsWith(`. The reduction's own reading, for the record: ${fullProblem.detail}`) &&
      builds34 === 0 &&
      replays34 === 0 &&
      s34.lines.some((l) => l.endsWith('no search runs')),
    `the source against itself at the policy: ${self34 === null || 'code' in self34 ? 'not run' : motionVerdict(AT, self34) === null ? 'accepted' : 'refused'} (overshoot ${over34}); held to an overshoot of half that: ${s34 === null ? 'not run' : `${s34.problems.map(problemLine).join('; ')}; ${s34.lines.join('; ')}`}; builds ${builds34}, replays ${replays34}`,
    'the brief: if step 0 itself fails the gate, the part is refused as today and no search runs — a bisection that assumes its lower end passes would otherwise search under a false premise',
  );
}

/**
 * Stage B of rigc#1271 on the automatic mode (issue #126, rig-c 2.25.0–2.28.0): MO35–MO44 of the auto-motion suite.
 * `pos` is MO01's run, the fixture's cloth with no opt-in. Every expected value is derived by hand from the fixture
 * or from rig-c's contract (docs/MESH_REDUCTION.md §2, §8); figures a run prints are compared with each other, never
 * typed in.
 */
function runAutoStageBCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  root: string,
  pos: MotionStageRun,
  dependencies: AutoMotionSuiteDependencies,
): void {
  const {
    autoRigConfig, buildRig, motionCaseOf, motionStage, refusals, ROOT,
  } = dependencies;
  const AT = 'config.meshes.cloth.auto';
  const FIVE = ['MQ_GRADE', 'MQ_MIN_ANGLE_P10', 'MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD', 'MQ_BOUNDARY_NECESSARY'];
  const has = (e: PartsError | null, code: string, ...words: string[]): boolean => e !== null && e.problems.some((p) => p.code === code && words.every((w) => `${p.object} ${p.detail}`.includes(w)));
  const lines = (e: PartsError | null): string => (e === null ? 'nothing refused' : e.problems.map(problemLine).join('; ').slice(0, 1200));
  const load = (c: Record<string, unknown>): PartsError | null => refusals(() => parseConfig(c));
  const auto = (r: MeshReport | undefined): AutoMeshReport | undefined => (r !== undefined && 'mode' in r && r.mode === 'auto' ? r : undefined);
  const withAuto = (fields: Record<string, unknown>): Record<string, unknown> => autoRigConfig((_c, a) => Object.assign(a, fields));
  /** The reduction input `buildRig` hands rig-c for the cloth under `config` (its first call). */
  const inputOf = (config: Record<string, unknown>): MeshReductionInput | null => {
    let got: MeshReductionInput | null = null;
    buildRig(parseConfig(config), rigParts(), rigImages(), undefined, undefined, (o, i) => {
      got ??= i;
      return runReduction(o, i);
    });
    return got;
  };
  /** One unweighted call on a mask under a spec, as the auto-mesh suite makes it, with `extra` spread over the input. */
  const geo = (name: string, mask: AlphaMask, spec: AutoSpec): { input: MeshReductionInput; ran: { mesh: ReducedMesh | null; report: MeshQualityReport } } | null => {
    const source = autoSource(name, mask, spec);
    if (Array.isArray(source)) return null;
    const input = autoReductionInput({ part: name, mask, ox: 0, oy: 0, spec, source, weights: null, boneOrder: [] });
    const ran = runReduction(name, input);
    return 'code' in ran ? null : { input, ran };
  };
  const ops = (r: { report: MeshQualityReport } | null): AcceptedOperation[] => r?.report.candidates[0]?.changes?.acceptedAt ?? [];
  const eff = (r: { report: MeshQualityReport } | null): Record<string, unknown> => (r?.report.effective ?? {}) as unknown as Record<string, unknown>;
  const meshText = (r: { mesh: ReducedMesh | null } | ReductionResult | null): string => (r === null || 'code' in r ? 'none' : JSON.stringify(r.mesh));

  // The stage with all three opt-ins, the motion gate and (if it refuses the full result) the acceptance loop.
  const ALL = { boundaryRuns: { maxVertices: 8 }, retriangulate: 'delaunay', removalOrder: 'deformation-load' };
  const sb = motionStage(join(root, 'stage-b'), withAuto(ALL));
  const sbRow = auto(sb.rows[0]);
  const sbLine = sb.log.find((l) => l.includes('mesh cloth')) ?? '';
  const posRow = auto(pos.rows[0]);
  const posLine = pos.log.find((l) => l.includes('mesh cloth')) ?? '';
  const sbOps = ((sbRow?.quality_report as { candidates?: Array<{ changes?: { acceptedAt?: AcceptedOperation[]; retriangulation?: Record<string, unknown> } }> } | undefined)?.candidates?.[0]?.changes) ?? {};

  // MO35 — the migration reader: entries read by .step, I found by kind, a replay's own list compared operation by operation.
  const ins = (step: number): AcceptedOperation => ({ step, kind: 'insertion', count: 1, sourceVertices: [] });
  const rem = (step: number, v: number): AcceptedOperation => ({ step, kind: 'removal', count: 1, sourceVertices: [v] });
  const run = (step: number, vs: number[]): AcceptedOperation => ({ step, kind: 'boundary-run', count: vs.length, sourceVertices: vs });
  const hand = [ins(1), ins(2), ins(4), run(9, [3, 4, 5]), rem(12, 7)];
  const regionConfig = autoRigConfig((_c, a) => (a.regions = [{ name: 'pinch', shape: 'circle', cx: 18, cy: 14, r: 2, band: 2, bone: 'soft', maxEdgeLength: 2, transition: 1, grade: 1, minArtSamples: 1 }]));
  const c35 = motionCaseOf(regionConfig);
  const in35 = inputOf(regionConfig);
  const full35 = in35 === null ? null : runReduction(AT, in35);
  const ch35 = full35 === null || 'code' in full35 ? null : full35.report.candidates[0]?.changes;
  const acc35 = ch35?.acceptedAt ?? [];
  const I35 = c35?.search.inserted ?? -1;
  const k35 = I35 + 1;
  const rep35 = in35 === null ? null : runReduction(AT, { ...in35, stopAfterAccepted: k35 });
  const forged35 = rep35 === null || 'code' in rep35 ? null : { mesh: rep35.mesh, report: structuredClone(rep35.report) };
  const last35 = forged35?.report.candidates[0]?.changes?.acceptedAt[k35 - 1];
  if (last35 !== undefined) last35.kind = 'boundary-run';
  const v35 = forged35 === null ? null : replayVerdict(AT, k35, acc35, forged35);
  const clean35 = rep35 === null || 'code' in rep35 ? null : replayVerdict(AT, k35, acc35, rep35);
  const ver35 = (JSON.parse(readFileSync(join(ROOT, 'node_modules', '@rig-c', 'core', 'package.json'), 'utf8')) as { version: string }).version;
  const [maj35, min35] = ver35.split('.').map(Number);
  say(
    'MO35_ACCEPTEDAT_IS_READ_PER_OPERATION_BY_STEP_AND_KIND_AND_A_REPLAY_WHOSE_OPERATION_DIFFERS_IS_REFUSED_BY_NAME',
    (maj35 > 2 || (maj35 === 2 && min35 >= 28)) &&
      refinementSteps(hand) === 3 &&
      refinementSteps([rem(3, 1), run(5, [1, 2])]) === 0 &&
      refinementSteps([]) === 0 &&
      sameOperation(run(9, [3, 4, 5]), run(9, [3, 4, 5])) &&
      !sameOperation(run(9, [3, 4, 5]), run(9, [3, 5, 4])) &&
      !sameOperation(rem(12, 7), { ...rem(12, 7), kind: 'boundary-run' }) &&
      ch35 !== null &&
      ch35 !== undefined &&
      ch35.insertedVertices > 0 &&
      I35 === ch35.insertedVertices &&
      acc35.every((o, i) => o.count === 1 && (i < I35 ? o.kind === 'insertion' && o.sourceVertices.length === 0 : o.kind === 'removal' && o.sourceVertices.length === 1)) &&
      acc35.length === ch35.insertedVertices + ch35.removedVertices &&
      acc35.every((o, i) => i === 0 || o.step > acc35[i - 1].step) &&
      clean35 !== null &&
      (clean35.accepted || clean35.problem.code === 'AUTO_MESH_ACCEPTED') &&
      v35 !== null &&
      !v35.accepted &&
      v35.problem.code === 'AUTO_MESH_TERMINATION' &&
      v35.problem.detail.includes(`first differing: ${acc35[k35 - 1]?.step} boundary-run`),
    `rig-c ${ver35}; hand list I ${refinementSteps(hand)}; region fixture: I by kind ${I35}, insertedVertices ${ch35?.insertedVertices}, N ${acc35.length} = ${ch35?.insertedVertices} + ${ch35?.removedVertices}; replay to ${k35}: ${clean35 === null ? 'not run' : clean35.accepted ? 'accepted' : clean35.problem.code}; its last operation's kind forged -> ${v35 === null ? 'not run' : v35.accepted ? 'accepted' : problemLine(v35.problem).slice(0, 400)}`,
    'rig-c 2.25.0 Migration: acceptedAt is AcceptedOperation[], read by .step; I is the operations up to the last insertion, found by kind (a boundary run removes several vertices in one step); without boundaryRuns every count is 1 and N = inserted + removed (rigc#1279)',
  );

  // MO36 — boundaryRuns: loads, malformed values refused by name, sent only when written, echoed, and counted off acceptedAt.
  const br = (v: unknown): PartsError | null => load(withAuto({ boundaryRuns: v }));
  const convexRuns = geo('convex', CONVEX.mask, { ...syntheticPolicy(8), boundaryRuns: { maxVertices: 8 } });
  const convexPlain = geo('convex', CONVEX.mask, syntheticPolicy(8));
  const runOps = ops(convexRuns?.ran ?? null).filter((o) => o.kind === 'boundary-run');
  const ch36 = convexRuns?.ran.report.candidates[0]?.changes;
  const removedByOps = ops(convexRuns?.ran ?? null).filter((o) => o.kind !== 'insertion').reduce((n, o) => n + o.count, 0);
  const rowRuns = sbRow?.result.boundary_runs;
  const sbRuns = (sbOps.acceptedAt ?? []).filter((o) => o.kind === 'boundary-run');
  say(
    'MO36_BOUNDARY_RUNS_LOADS_IS_REFUSED_BY_NAME_WHEN_MALFORMED_REACHES_RIG_C_ONLY_WHEN_WRITTEN_AND_IS_ECHOED_AND_COUNTED',
    br({ maxVertices: 8 }) === null &&
      has(br({ maxVertices: 1 }), 'CONFIG_FIELD_TYPE', `${AT}.boundaryRuns.maxVertices`, 'an integer at or above 2') &&
      has(br({ maxVertices: 2.5 }), 'CONFIG_FIELD_TYPE', `${AT}.boundaryRuns.maxVertices`) &&
      has(br(null), 'CONFIG_FIELD_TYPE', `${AT}.boundaryRuns`, 'an object is required') &&
      has(br({}), 'CONFIG_FIELD_PRESENT', `${AT}.boundaryRuns.maxVertices`) &&
      has(br({ maxVertices: 3, steps: 1 }), 'CONFIG_KEY_KNOWN', `${AT}.boundaryRuns.steps`) &&
      convexRuns !== null &&
      convexPlain !== null &&
      JSON.stringify(convexRuns.input.boundaryRuns) === '{"maxVertices":8}' &&
      !('boundaryRuns' in convexPlain.input) &&
      JSON.stringify(eff(convexRuns.ran).boundaryRuns) === '{"maxVertices":8}' &&
      !('boundaryRuns' in eff(convexPlain.ran)) &&
      runOps.length > 0 &&
      runOps.every((o) => o.count >= 2 && o.count <= 8 && o.sourceVertices.length === o.count) &&
      ch36 !== undefined &&
      removedByOps === ch36.removedVertices &&
      ops(convexPlain.ran).every((o) => o.count === 1) &&
      sbRow !== undefined &&
      JSON.stringify(sbRow.settings.boundaryRuns) === '{"maxVertices":8}' &&
      rowRuns !== undefined &&
      rowRuns.runs === sbRuns.length &&
      rowRuns.vertices === sbRuns.reduce((n, o) => n + o.count, 0) &&
      sbLine.includes(`; boundary runs <= 8: ${rowRuns.runs} run(s), ${rowRuns.vertices} vertex(es)`) &&
      posRow !== undefined &&
      !('boundaryRuns' in posRow.settings) &&
      !('boundary_runs' in posRow.result) &&
      !posLine.includes('boundary runs'),
    `refusals: 1 -> ${lines(br({ maxVertices: 1 })).slice(0, 160)}; null -> ${lines(br(null)).slice(0, 120)}; convex: runs ${runOps.map((o) => o.count).join(',')} of ${ops(convexRuns?.ran ?? null).length} operation(s), removed ${ch36?.removedVertices} = ${removedByOps}; stage: ${lines(sb.e).slice(0, 300)}; ${sbLine.trim()}`,
    'rigc#1279: an opt-in with no default; a whole number 2 or more; left out, the input and the report are the ones before it existed; a run is one operation removing 2..maxVertices source-hull vertices',
  );

  // MO37 — retriangulate: loads, refused by name, reaches rig-c, keeps the vertex set, and the row carries the pass.
  const rt = (v: unknown): PartsError | null => load(withAuto({ retriangulate: v }));
  const concaveRt = geo('concave', CONCAVE.mask, { ...syntheticPolicy(6), retriangulate: 'delaunay' });
  const concavePlain = geo('concave', CONCAVE.mask, syntheticPolicy(6));
  const kept = (r: { mesh: ReducedMesh | null } | null): string => (r === null || r.mesh === null ? 'none' : JSON.stringify([r.mesh.points, r.mesh.uvs, r.mesh.hull, r.mesh.weights, r.mesh.triangles.length]));
  const rt37 = concaveRt?.ran.report.candidates[0]?.changes?.retriangulation;
  const rowRt = sbRow?.result.retriangulation;
  const refusedCase = AUTO_CASES.find((c) => c.name === 'tiny region, coarse source');
  const refused37 = refusedCase === undefined ? null : geo('refused', refusedCase.mask, { ...refusedCase.spec, retriangulate: 'delaunay' });
  const refRt = refused37?.ran.report.candidates[0]?.changes?.retriangulation;
  const refClause = refRt === undefined ? '' : stageBClause({ retriangulate: 'delaunay' }, { retriangulation: { method: refRt.method, taken: refRt.taken, flips: refRt.flips, sweeps: refRt.sweeps, refusedBy: refRt.refusedBy } });
  say(
    'MO37_RETRIANGULATE_LOADS_IS_REFUSED_BY_NAME_REACHES_RIG_C_KEEPS_THE_VERTEX_SET_AND_THE_ROW_CARRIES_THE_PASS_TAKEN_OR_REFUSED',
    rt('delaunay') === null &&
      has(rt('Delaunay'), 'CONFIG_FIELD_TYPE', `${AT}.retriangulate`, '"delaunay" is required') &&
      has(rt(null), 'CONFIG_FIELD_TYPE', `${AT}.retriangulate`) &&
      has(rt(true), 'CONFIG_FIELD_TYPE', `${AT}.retriangulate`) &&
      concaveRt !== null &&
      concavePlain !== null &&
      concaveRt.input.retriangulate === 'delaunay' &&
      !('retriangulate' in concavePlain.input) &&
      kept(concaveRt.ran) === kept(concavePlain.ran) &&
      rt37 !== undefined &&
      rt37.method === 'delaunay' &&
      rt37.taken &&
      rt37.refusedBy === null &&
      rt37.monotonicity.length > 0 &&
      concavePlain.ran.report.candidates[0]?.changes?.retriangulation === undefined &&
      JSON.stringify(ops(concaveRt.ran)) === JSON.stringify(ops(concavePlain.ran)) &&
      refRt !== undefined &&
      !refRt.taken &&
      refRt.refusedBy !== null &&
      refClause === `; retriangulate delaunay refused by ${refRt.refusedBy}` &&
      sbRow !== undefined &&
      sbRow.settings.retriangulate === 'delaunay' &&
      rowRt !== undefined &&
      rowRt !== null &&
      JSON.stringify(rowRt) === JSON.stringify({ method: sbOps.retriangulation?.method, taken: sbOps.retriangulation?.taken, flips: sbOps.retriangulation?.flips, sweeps: sbOps.retriangulation?.sweeps, refusedBy: sbOps.retriangulation?.refusedBy }) &&
      sbLine.includes(rowRt.taken ? `; retriangulate delaunay taken, ${rowRt.flips} flip(s)` : `; retriangulate delaunay refused by ${rowRt.refusedBy}`) &&
      posRow !== undefined &&
      !('retriangulate' in posRow.settings) &&
      !('retriangulation' in posRow.result),
    `concave: pass ${JSON.stringify(rt37 === undefined ? null : { ...rt37, monotonicity: undefined })}, vertex set kept ${kept(concaveRt?.ran ?? null) === kept(concavePlain?.ran ?? null)}; refused case -> ${refClause}; stage row ${JSON.stringify(rowRt)}`,
    'rigc#1283 (§8 Q3/Q9): the post-pass keeps every vertex, its UVs and weights, takes its triangles whole only when every declared row passes, and is reported in changes.retriangulation — taken, or refused naming the row; the removals and acceptedAt are the call\'s without it',
  );

  // MO38 — removalOrder: loads, refused by name, echoed by rig-c and the row; on an unweighted source the default's order.
  const ro = (v: unknown): PartsError | null => load(withAuto({ removalOrder: v }));
  const convexLoad = geo('convex', CONVEX.mask, { ...syntheticPolicy(8), removalOrder: 'deformation-load' });
  say(
    'MO38_REMOVAL_ORDER_LOADS_IS_REFUSED_BY_NAME_IS_ECHOED_BY_RIG_C_AND_THE_ROW_AND_ON_AN_UNWEIGHTED_SOURCE_IS_THE_DEFAULT_ORDER',
    ro('deformation-load') === null &&
      has(ro('load'), 'CONFIG_FIELD_TYPE', `${AT}.removalOrder`, '"deformation-load" is required') &&
      has(ro(null), 'CONFIG_FIELD_TYPE', `${AT}.removalOrder`) &&
      convexLoad !== null &&
      convexPlain !== null &&
      convexLoad.input.removalOrder === 'deformation-load' &&
      eff(convexLoad.ran).removalOrder === 'deformation-load' &&
      !('removalOrder' in eff(convexPlain.ran)) &&
      meshText(convexLoad.ran) === meshText(convexPlain.ran) &&
      JSON.stringify(ops(convexLoad.ran)) === JSON.stringify(ops(convexPlain.ran)) &&
      sbRow !== undefined &&
      sbRow.settings.removalOrder === 'deformation-load' &&
      sbLine.includes('; removal order deformation-load') &&
      posRow !== undefined &&
      !('removalOrder' in posRow.settings) &&
      !posLine.includes('removal order'),
    `load -> ${lines(ro('load')).slice(0, 160)}; convex unweighted: same mesh ${meshText(convexLoad?.ran ?? null) === meshText(convexPlain?.ran ?? null)}, effective ${String(eff(convexLoad?.ran ?? null).removalOrder)}`,
    'rigc#1283 (§8 Q11): the order reads weights only, so on an unweighted source every load is 0 and the order is the default\'s; left out, rig-c echoes nothing and the order is ascending source index',
  );

  // MO39 — the amplitude derived from the fixture's own idle, by hand; every term it cannot derive stopped by name.
  // By hand (fixtures/rig.ts): cloth binds hem0 and hem1; the idle keys hem0_ctl (above hem0 and hem1: both turn, θ 0) and
  // hem1_ctl (above hem1 only: θ = 2 sin(A / 2)), A the largest |value| over the hem1 track's keys and Bézier handles —
  // the sine 2 sin(2π(t/4 − 0.1)) at t = 0, 0.5, …, 4, handles v ± v'·(0.5/3), 4 places. The blink's eye is above neither.
  const rigOut = buildRig(parseConfig(autoRigConfig()), rigParts(), rigImages());
  let A = 0;
  for (let k = 0; k <= 8; k++) {
    const t = 0.5 * k;
    const arg = (2 * Math.PI * t) / 4 - 2 * Math.PI * 0.1;
    const v = 2 * Math.sin(arg);
    const m = 2 * ((2 * Math.PI) / 4) * Math.cos(arg);
    A = Math.max(A, Math.abs(pyRound(v, 4)));
    if (k < 8) A = Math.max(A, Math.abs(pyRound(v + (m * 0.5) / 3, 4)));
    if (k > 0) A = Math.max(A, Math.abs(pyRound(v - (m * 0.5) / 3, 4)));
  }
  const theta1 = 2 * Math.sin((A * Math.PI) / 360);
  const fixtureArgs = { bones: rigOut.rig.bones, motion: rigOut.motion, constraints: 0, bound: ['hem1', 'hem0', 'hem0'], epsilon: 1 };
  const d39 = deriveMotionAmplitude({ ...fixtureArgs, gradation: null });
  const g39 = deriveMotionAmplitude({ ...fixtureArgs, gradation: 1 });
  const want39 = [
    { track: 'hem0_ctl.rotate#0', pairs: [{ bones: ['hem0', 'hem1'], theta: 0 }], epsilon: 1 },
    { track: 'hem1_ctl.rotate#1', pairs: [{ bones: ['hem0', 'hem1'], theta: theta1 }], epsilon: 1 },
  ];
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-12;
  const tracksMatch = (got: TrackAmplitude[]): boolean =>
    got.length === want39.length && got.every((t, i) => t.track === want39[i].track && t.epsilon === 1 && t.pairs.length === 1 && t.pairs[0].bones.join() === 'hem0,hem1' && near(t.pairs[0].theta, want39[i].pairs[0].theta));
  // A hand rig for the rules: r -> a -> b, r -> c; a group `g` of a and c.
  const handBones = [{ name: 'r' }, { name: 'a', parent: 'r' }, { name: 'b', parent: 'a' }, { name: 'c', parent: 'r' }];
  const key = (v: number, curve?: [number, number, number, number]): { t: number; v: number[]; curve?: [number, number, number, number] } => (curve === undefined ? { t: 0, v: [v] } : { t: 0, v: [v], curve });
  const handMotion = (tracks: MotionSpec['animations']['idle']['tracks'], groups: Record<string, string[]> = {}): MotionSpec => ({ spec: 'rigc-motion/1', archetype: 'h', cut: 'h', easings: {}, groups, animations: { idle: { duration: 1, loop: true, note: '', tracks } } });
  const derive = (tracks: MotionSpec['animations']['idle']['tracks'], over: Partial<{ constraints: number; epsilon: number; groups: Record<string, string[]>; bound: string[] }> = {}) =>
    deriveMotionAmplitude({ bones: handBones, motion: handMotion(tracks, over.groups), constraints: over.constraints ?? 0, bound: over.bound ?? ['a', 'b', 'c'], epsilon: over.epsilon ?? 2, gradation: 0.5 });
  const rules = derive([
    { bone: 'b', property: 'rotate', keys: [key(0), key(60), key(-30)] },
    { bone: 'a', property: 'scalex', keys: [key(1), key(1.5), key(0.75)] },
    { bone: 'c', property: 'translatey', keys: [key(0), key(3)] },
  ]);
  const thetas = (d: AmplitudeDerivation): string => ('amplitude' in d ? d.amplitude.tracks.map((t) => `${t.track}:${t.pairs.map((p) => `${p.bones.join('-')}=${pyRound(p.theta, 12)}`).join(',')}`).join(' | ') : `stops ${d.stops.map((s) => s.term).join(', ')}`);
  const wantRules = 'b.rotate#0:a-b=1,a-c=0,b-c=1 | a.scalex#1:a-b=0,a-c=0.5,b-c=0.5 | c.translatey#2:a-b=0,a-c=0,b-c=0';
  const bez = trackTheta('rotate', [key(0, [0, 40, 0, 10]), key(10)]);
  const shear = derive([{ bone: 'a', property: 'shearx', keys: [key(0), key(5)] }]);
  const group = derive([{ group: 'g', property: 'scaley', keys: [key(1), key(0.5)] }], { groups: { g: ['a', 'c'] }, bound: ['a', 'c'] });
  const withConstraint = derive([{ bone: 'b', property: 'rotate', keys: [key(10)] }], { constraints: 1 });
  const flat = derive([{ bone: 'b', property: 'rotate', keys: [key(10)] }], { epsilon: 0 });
  const stopTerms = (d: AmplitudeDerivation): string => ('stops' in d ? d.stops.map((s) => s.term).join(', ') : 'none');
  say(
    'MO39_THE_AMPLITUDE_IS_DERIVED_FROM_THE_DECLARED_IDLE_BY_HAND_AND_EVERY_TERM_IT_CANNOT_DERIVE_IS_STOPPED_BY_NAME',
    'amplitude' in d39 &&
      d39.amplitude.gradation === null &&
      tracksMatch(d39.amplitude.tracks) &&
      'amplitude' in g39 &&
      g39.amplitude.gradation === 1 &&
      tracksMatch(g39.amplitude.tracks) &&
      posRow !== undefined &&
      posRow.motion_amplitude.sent === true &&
      posRow.motion_amplitude.stops.length === 0 &&
      thetas(rules) === wantRules &&
      'theta' in bez &&
      near(bez.theta, 2 * Math.sin((40 * Math.PI) / 360)) &&
      stopTerms(shear) === 'tracks[a.shearx#0].pairs[].theta' &&
      stopTerms(group) === 'tracks[g.scaley#0].pairs[a, c].theta' &&
      stopTerms(withConstraint) === 'tracks' &&
      stopTerms(flat) === 'tracks[].epsilon',
    `fixture: A ${A} deg, θ ${theta1}; derived ${'stops' in d39 ? `stops [${stopTerms(d39)}]` : `${thetas(d39)}, gradation ${d39.amplitude.gradation}`}; with G 1 -> ${thetas(g39)}; row ${JSON.stringify(posRow?.motion_amplitude).slice(0, 300)}; hand rig -> ${thetas(rules)}; Bézier ${JSON.stringify(bez)}; shear -> ${stopTerms(shear)}; group -> ${stopTerms(group)}; constraint -> ${stopTerms(withConstraint)}; ε 0 -> ${stopTerms(flat)}`,
    'issue #126 Q2: parts declares θ and ε from the motion it already declares; θ = ‖M − I‖ of the pair\'s relative linear part (rig-c §8: 2 sin(α/2), |s − 1|; a translation leaves it unchanged), ε the part\'s motion bound; the gradation G is the author\'s or null (rigc#1291), never a reason to stop — every other underivable term still stops the field by name',
  );

  // MO117 — issue #348: a key that reaches a bound bone through a bone declaring an inherit mode other than normal is
  // a stopped term naming the bone and its mode; the same bones with "normal" written derive exactly as with none.
  const inheritBones = (m: string): Array<{ name: string; parent?: string; inherit?: string }> => handBones.map((b) => (b.name === 'b' ? { ...b, inherit: m } : b));
  const rotA = [{ bone: 'a', property: 'rotate', keys: [key(10)] }];
  const deriveWith = (m: string): AmplitudeDerivation => deriveMotionAmplitude({ bones: inheritBones(m), motion: handMotion(rotA), constraints: 0, bound: ['a', 'b', 'c'], epsilon: 2, gradation: 0.5 });
  const dropped117 = deriveWith('noRotationOrReflection');
  const normal117 = deriveWith('normal');
  const none117 = deriveMotionAmplitude({ bones: handBones, motion: handMotion(rotA), constraints: 0, bound: ['a', 'b', 'c'], epsilon: 2, gradation: 0.5 });
  say(
    'MO117_A_KEY_REACHING_A_BOUND_BONE_THROUGH_A_DECLARED_INHERIT_MODE_STOPS_ITS_TERM_BY_NAME',
    'stops' in dropped117 &&
      dropped117.stops.length === 1 &&
      dropped117.stops[0].term === 'tracks[a.rotate#0].pairs[].theta' &&
      dropped117.stops[0].detail.includes('"b" declares inherit "noRotationOrReflection"') &&
      JSON.stringify(normal117) === JSON.stringify(none117) &&
      'amplitude' in none117,
    `b noRotationOrReflection -> ${'stops' in dropped117 ? dropped117.stops.map((x) => `${x.term}: ${x.detail}`).join(' | ') : 'derived'}; b "normal" written ${JSON.stringify(normal117) === JSON.stringify(none117) ? 'equals' : 'DIFFERS FROM'} none`,
    "issue #348: θ is composed on the rule that a bone takes its parent's rotation and scale; a declared mode breaks that rule for every bone under it, so the term is stopped rather than sent understated (rig-c's default, normal, written out, changes nothing)",
  );

  // MO40 — the five rows: in the row's residuals as rig-c reports them, none bounded, none the worst residual.
  const res40 = posRow?.residuals ?? [];
  const five = FIVE.map((code) => res40.filter((r) => r.code === code && r.region === null));
  const qrows = ((posRow?.quality_report as { candidates?: Array<{ geometry?: { rows?: Array<{ code: string; reason: string | null }> } }> } | undefined)?.candidates?.[0]?.geometry?.rows) ?? [];
  const reasonOf = (code: string): string => qrows.find((r) => r.code === code)?.reason ?? '';
  const forgedBound = res40.map((r) => (r.code === 'MQ_GRADE' ? { ...r, state: 'fail' as const, bound: { op: '<=' as const, value: (r.value ?? 1) / 1000 } } : r));
  say(
    'MO40_THE_FIVE_ALLOCATION_ROWS_ARE_IN_THE_RESIDUALS_UNDECLARED_OR_NOT_MEASURABLE_AND_NEVER_THE_WORST_RESIDUAL',
    five.every((x) => x.length === 1) &&
      ['MQ_GRADE', 'MQ_MIN_ANGLE_P10', 'MQ_BOUNDARY_NECESSARY'].every((code) => {
        const r = res40.find((x) => x.code === code);
        return r !== undefined && r.state === 'undeclared' && r.bound === null && typeof r.value === 'number';
      }) &&
      ['MQ_DEFORM_LOAD'].every((code) => {
        const r = res40.find((x) => x.code === code);
        return r !== undefined && r.state === 'undeclared' && r.bound === null && typeof r.value === 'number';
      }) &&
      ['MQ_ALLOCATION_CONTRAST'].every((code) => {
        const r = res40.find((x) => x.code === code);
        return r !== undefined && r.state === 'not-measurable' && r.bound === null && r.value === null && reasonOf(code).includes('motionAmplitude.gradation');
      }) &&
      posRow !== undefined &&
      posRow.worst_residual !== null &&
      !FIVE.includes(posRow.worst_residual.code) &&
      posRow.worst_residual.bound !== null &&
      worstResidual(res40.filter((r) => FIVE.includes(r.code))) === null &&
      worstResidual(res40)?.code === posRow.worst_residual.code &&
      worstResidual(forgedBound)?.code === 'MQ_GRADE',
    `rows ${FIVE.map((c) => { const r = res40.find((x) => x.code === c); return `${c} ${r?.state} ${r?.value}`; }).join('; ')}; worst ${posRow?.worst_residual?.code}; of the five alone -> ${worstResidual(res40.filter((r) => FIVE.includes(r.code)))?.code ?? 'none'}; with MQ_GRADE given a bound of a thousandth of its value -> ${worstResidual(forgedBound)?.code}`,
    'Q7 (rigc#1280): all five reported, undeclared, no bound on any — so worst_residual, which reads declared bounds only, can never pick one; the amplitude is sent with gradation null (MO39, rigc#1291), so D is measured and Δ reads not-measurable naming the gradation',
  );

  // MO41 — an amplitude, when derived, reaches rig-c: D measured as its definition says, nothing else moved.
  // The stage now sends the amplitude itself (gradation null), so the call without it is that input with the key taken out.
  const sent41 = inputOf(autoRigConfig());
  const in41 = sent41 === null ? null : (({ motionAmplitude: _sent, ...bare }) => bare)(sent41);
  const without41 = in41 === null ? null : runReduction(AT, in41);
  const with41 = in41 === null || !('amplitude' in g39) ? null : runReduction(AT, { ...in41, motionAmplitude: g39.amplitude });
  const rowOf41 = (r: ReductionResult | null, code: string): { state: string; value: number | null } | undefined => (r === null || 'code' in r ? undefined : r.report.candidates[0]?.geometry?.rows.find((x) => x.code === code));
  // By the definition (rig-c §8): max over the result's unique edges of L · Δshare · θ / 4, Δshare = ½ Σ|w_u − w_v|, θ the
  // largest the amplitude declares for the pair hem0–hem1 (the only pair a share moves between here): θ1.
  let D = 0;
  let D0 = 0;
  if (with41 !== null && !('code' in with41) && with41.mesh !== null) {
    const m = with41.mesh;
    const seen = new Set<string>();
    for (let t = 0; t < m.triangles.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const u = Math.min(m.triangles[t + e], m.triangles[t + ((e + 1) % 3)]);
        const v = Math.max(m.triangles[t + e], m.triangles[t + ((e + 1) % 3)]);
        if (seen.has(`${u},${v}`)) continue;
        seen.add(`${u},${v}`);
        const L = Math.hypot(m.points[u][0] - m.points[v][0], m.points[u][1] - m.points[v][1]);
        const wOf = (i: number, b: string): number => ((m.weights ?? [])[i] ?? []).find((x) => x.bone === b)?.weight ?? 0;
        const dShare = (Math.abs(wOf(u, 'hem0') - wOf(v, 'hem0')) + Math.abs(wOf(u, 'hem1') - wOf(v, 'hem1'))) / 2;
        D = Math.max(D, (L * dShare * theta1) / 4);
        D0 = Math.max(D0, (L * dShare) / 4);
      }
    }
  }
  const load41 = rowOf41(with41, 'MQ_DEFORM_LOAD');
  const delta41 = rowOf41(with41, 'MQ_ALLOCATION_CONTRAST');
  const same41 = (f: (r: { mesh: ReducedMesh | null; report: MeshQualityReport }) => unknown): boolean =>
    without41 !== null && with41 !== null && !('code' in without41) && !('code' in with41) && JSON.stringify(f(without41)) === JSON.stringify(f(with41));
  say(
    'MO41_A_DERIVED_AMPLITUDE_REACHES_RIG_C_WHICH_MEASURES_THE_LOAD_AS_DEFINED_AND_MOVES_NO_MESH_STEP_OR_TERMINATION',
    load41 !== undefined &&
      load41.state === 'undeclared' &&
      load41.value !== null &&
      D > 0 &&
      Math.abs(load41.value - D) <= 1e-6 &&
      Math.abs(load41.value - D0) > 1e-6 &&
      delta41 !== undefined &&
      (delta41.state === 'undeclared' || delta41.state === 'not-measurable') &&
      rowOf41(without41, 'MQ_DEFORM_LOAD')?.state === 'not-measurable' &&
      same41((r) => r.mesh) &&
      same41((r) => r.report.candidates[0]?.changes?.acceptedAt) &&
      same41((r) => r.report.termination) &&
      same41((r) => r.report.candidates[0]?.accepted),
    `G 1 (the control's own number): MQ_DEFORM_LOAD ${load41?.state} ${load41?.value} against ${D} by hand (θ dropped: ${D0}); MQ_ALLOCATION_CONTRAST ${delta41?.state} ${delta41?.value}; mesh, acceptedAt, termination, accepted unchanged: ${same41((r) => r.mesh)}, ${same41((r) => r.report.candidates[0]?.changes?.acceptedAt)}, ${same41((r) => r.report.termination)}, ${same41((r) => r.report.candidates[0]?.accepted)}`,
    'rigc#1287: motionAmplitude on reduceMesh is read by the result\'s measurement only — D = max L·Δshare·θ/4 — and no step, so the mesh and every step are the call\'s without it; the stage takes this path on every derived amplitude since rig-c 2.29.0 (MO45)',
  );

  // MO42 — a bound on one of the five rows is not a field: the loader refuses it by name, as it refuses an author amplitude.
  const bound42 = load(autoRigConfig((_c, a) => ((a.targets as Record<string, unknown>).maxGrade = 2)));
  const p10 = load(autoRigConfig((_c, a) => ((a.targets as Record<string, unknown>).minAngleP10 = 5)));
  const amp42 = load(withAuto({ motionAmplitude: { tracks: [], gradation: 1 } }));
  say(
    'MO42_A_BOUND_PLANTED_ON_AN_ALLOCATION_ROW_OR_AN_AUTHORED_AMPLITUDE_IS_REFUSED_BY_THE_LOADER_BY_NAME',
    load(autoRigConfig()) === null &&
      has(bound42, 'CONFIG_KEY_KNOWN', `${AT}.targets.maxGrade`, 'is not a field here') &&
      has(p10, 'CONFIG_KEY_KNOWN', `${AT}.targets.minAngleP10`) &&
      has(amp42, 'CONFIG_KEY_KNOWN', `${AT}.motionAmplitude`),
    `maxGrade -> ${lines(bound42).slice(0, 240)}; minAngleP10 -> ${lines(p10).slice(0, 120)}; motionAmplitude -> ${lines(amp42).slice(0, 120)}`,
    'Q7: no bound on any of the five rows today, so there is no field to declare one in; and motionAmplitude is derived from the idle, never written by the author (the brief)',
  );

  // MO43 — the replay stays byte-exact under retriangulate on a parts input: stopAfterAccepted k and the budget cut at
  // acceptedAt[k − 1].step end on the same mesh, the post-pass after both (rig-c's promise, §8 *Not a step*).
  const cases43: Array<[string, MeshReductionInput | null]> = [
    ['cloth, retriangulate', inputOf(withAuto({ retriangulate: 'delaunay' }))],
    ['cloth, all three', inputOf(withAuto(ALL))],
    ['convex, runs and retriangulate', geo('convex', CONVEX.mask, { ...syntheticPolicy(8), boundaryRuns: { maxVertices: 8 }, retriangulate: 'delaunay' })?.input ?? null],
  ];
  const report43: string[] = [];
  let ok43 = cases43.every(([, i]) => i !== null);
  let planted43 = 0;
  let probes43 = 0;
  for (const [name, input] of cases43) {
    if (input === null) continue;
    const full = runReduction(AT, input);
    const acc = 'code' in full ? [] : ops(full);
    const I = refinementSteps(acc);
    const N = acc.length;
    const ks = [...new Set([I + 1, Math.floor((I + N) / 2), N - 1, N])].filter((k) => k > I && k <= N);
    for (const k of ks) {
      probes43++;
      const rep = runReduction(AT, { ...input, stopAfterAccepted: k });
      const cut = runReduction(AT, { ...input, budget: { maxCandidates: acc[k - 1].step } });
      const again = runReduction(AT, { ...input, stopAfterAccepted: k });
      const short = runReduction(AT, { ...input, budget: { maxCandidates: acc[k - 1].step - 1 } });
      const rtOf = (r: ReductionResult): string => ('code' in r ? 'none' : JSON.stringify(r.report.candidates[0]?.changes?.retriangulation ?? null));
      const verdict = 'code' in rep ? null : replayVerdict(AT, k, acc, rep);
      const same = meshText(rep) !== 'none' && meshText(rep) === meshText(cut) && rtOf(rep) === rtOf(cut) && meshText(rep) === meshText(again);
      const notTerm = verdict !== null && (verdict.accepted || verdict.problem.code !== 'AUTO_MESH_TERMINATION');
      if (meshText(short) !== meshText(rep)) planted43++;
      ok43 &&= same && notTerm;
      report43.push(`${name} k ${k} of ${N}: ${same ? 'same' : 'DIFFERS'}${notTerm ? '' : ' (termination broken)'}`);
    }
  }
  say(
    'MO43_UNDER_RETRIANGULATE_A_REPLAY_TO_K_IS_THE_BUDGET_CUT_AT_ITS_STEP_BYTE_FOR_BYTE_ON_A_PARTS_INPUT',
    ok43 && probes43 >= 2 * cases43.length && planted43 === probes43,
    `${report43.join('; ')}; the cut one attempt earlier differs on ${planted43} of ${probes43}`,
    'the brief\'s STOP: "2.28.0\'s replay is not byte-exact under an opt-in on a parts input"; the post-pass is not a step, so stopAfterAccepted k and the budget cut at acceptedAt[k − 1].step end on one state and the same deterministic pass follows both; one attempt fewer is a different state (the plant)',
  );

  // MO44 — determinism with every opt-in, and the opt-out input carries none of the four new fields.
  const sb2 = motionStage(join(root, 'stage-b-again'), withAuto(ALL));
  const same44 = (f: string): boolean => existsSync(join(sb.out, f)) && existsSync(join(sb2.out, f)) && readFileSync(join(sb.out, f), 'utf8') === readFileSync(join(sb2.out, f), 'utf8');
  const plain44 = inputOf(autoRigConfig());
  say(
    'MO44_TWO_RUNS_WITH_EVERY_STAGE_B_OPT_IN_WRITE_THE_SAME_BYTES_AND_A_CONFIG_WITH_NONE_SENDS_NONE',
    sb.e === null &&
      same44('rig.json') &&
      same44('mesh_report.json') &&
      sb.log.join('\n').split(sb.out).join('') === sb2.log.join('\n').split(sb2.out).join('') &&
      plain44 !== null &&
      ['boundaryRuns', 'retriangulate', 'removalOrder', 'stopAfterAccepted'].every((k) => !(k in plain44)),
    `${lines(sb.e).slice(0, 300)}; rig.json ${same44('rig.json')}, mesh_report.json ${same44('mesh_report.json')}; opt-out input keys ${plain44 === null ? 'none' : Object.keys(plain44).join(',')}`,
    'determinism is a contract: the same config writes the same bytes with the opt-ins on; and a config that names none hands rig-c no opt-in and no replay stop (the amplitude, sent whenever derived since rig-c 2.29.0, is MO45\'s)',
  );

  runAutoAmplitudeCases(say, root, pos, { AT, inputOf, tracksMatch, theta1, sent41, with41, lines }, dependencies);
}

/**
 * rig-c 2.29.0 (rigc#1291) on the automatic mode: the amplitude sent with the author's gradation or null, MO45–MO50 of
 * the auto-motion suite. `pos` is MO01's run (no gradation). The tracks are MO39's, derived by hand from the fixture's
 * idle (`tracksMatch`, θ1); the load is computed by hand from its definition; nothing is a number copied from a run.
 */
function runAutoAmplitudeCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  root: string,
  pos: MotionStageRun,
  k: {
    AT: string;
    inputOf: (config: Record<string, unknown>) => MeshReductionInput | null;
    tracksMatch: (got: TrackAmplitude[]) => boolean;
    theta1: number;
    sent41: MeshReductionInput | null;
    with41: ReductionResult | null;
    lines: (e: PartsError | null) => string;
  },
  { autoRigConfig, motionCaseOf, motionStage, refusals, ROOT }: Pick<AutoMotionSuiteDependencies, 'autoRigConfig' | 'motionCaseOf' | 'motionStage' | 'refusals' | 'ROOT'>,
): void {
  const { AT, inputOf, tracksMatch, theta1, sent41, with41, lines } = k;
  const auto = (r: MeshReport | undefined): AutoMeshReport | undefined => (r !== undefined && 'mode' in r && r.mode === 'auto' ? r : undefined);
  const load = (c: Record<string, unknown>): PartsError | null => refusals(() => parseConfig(c));
  const has = (e: PartsError | null, code: string, ...words: string[]): boolean => e !== null && e.problems.some((p) => p.code === code && words.every((w) => `${p.object} ${p.detail}`.includes(w)));
  const withGradation = (g: unknown): Record<string, unknown> => autoRigConfig((_c, a) => ((a.motion as Record<string, unknown>).gradation = g));
  type Amp = { tracks: TrackAmplitude[]; gradation?: number | null } | null | undefined;
  const ampIs = (a: Amp, g: number | null): boolean => a !== undefined && a !== null && tracksMatch(a.tracks) && a.gradation === g;
  type Row = { code: string; state: string; value: number | null; reason: string | null; object: { region: string | null }; allocation?: { contrast?: { economy: number } } };
  const geoRow = (rows: readonly Row[] | undefined, code: string): Row | undefined => rows?.find((x) => x.code === code && x.object.region === null);
  const reduced = (r: ReductionResult | null, code: string): Row | undefined => (r === null || 'code' in r ? undefined : geoRow(r.report.candidates[0]?.geometry?.rows as Row[] | undefined, code));
  const posRow = auto(pos.rows[0]);
  const posLine = pos.log.find((l) => l.includes('mesh cloth')) ?? '';
  /** max over the mesh's unique edges of L · Δshare · θ / 4, Δshare = ½ Σ_b |w_u − w_v| over the bones it binds (rig-c §8). */
  const loadByHand = (m: ReducedMesh, theta: number): number => {
    let D = 0;
    const seen = new Set<string>();
    const wOf = (i: number, b: string): number => ((m.weights ?? [])[i] ?? []).find((x) => x.bone === b)?.weight ?? 0;
    const bones = [...new Set((m.weights ?? []).flatMap((v) => v.map((x) => x.bone)))];
    for (let t = 0; t < m.triangles.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const u = Math.min(m.triangles[t + e], m.triangles[t + ((e + 1) % 3)]);
        const v = Math.max(m.triangles[t + e], m.triangles[t + ((e + 1) % 3)]);
        if (seen.has(`${u},${v}`)) continue;
        seen.add(`${u},${v}`);
        const L = Math.hypot(m.points[u][0] - m.points[v][0], m.points[u][1] - m.points[v][1]);
        const dShare = bones.reduce((s, b) => s + Math.abs(wOf(u, b) - wOf(v, b)), 0) / 2;
        D = Math.max(D, (L * dShare * theta) / 4);
      }
    }
    return D;
  };

  // MO45 — rig-c 2.29 loaded; the stage sends the amplitude with gradation null when the author leaves it out, and the author's
  // number when written; rig-c echoes it, and the row's settings carry that echo.
  const ver45 = (JSON.parse(readFileSync(join(ROOT, 'node_modules', '@rig-c', 'core', 'package.json'), 'utf8')) as { version: string }).version;
  const [maj45, min45] = ver45.split('.').map(Number);
  const sentNull = sent41?.motionAmplitude;
  const sentHalf = inputOf(withGradation(0.5))?.motionAmplitude;
  const echo45 = posRow?.settings.motionAmplitude;
  const effective45 = (posRow?.quality_report as { effective?: { motionAmplitude?: unknown } } | undefined)?.effective?.motionAmplitude;
  // The plant: a stage that defaults a left-out gradation (0.75, the value rig-c declines as a default) fails the same check.
  const planted45: Amp = sentNull === undefined || sentNull === null ? null : { ...sentNull, gradation: 0.75 };
  say(
    'MO45_RIG_C_2_29_IS_LOADED_AND_THE_AMPLITUDE_IS_SENT_WITH_THE_AUTHORS_GRADATION_OR_NULL_AND_ECHOED_IN_THE_ROW',
    (maj45 > 2 || (maj45 === 2 && min45 >= 29)) &&
      ampIs(sentNull, null) &&
      ampIs(sentHalf, 0.5) &&
      posRow !== undefined &&
      posRow.motion_amplitude.sent &&
      JSON.stringify(echo45) === JSON.stringify(sentNull) &&
      JSON.stringify(effective45) === JSON.stringify(sentNull) &&
      !ampIs(planted45, null),
    `rig-c loaded: ${ver45}; sent without a gradation ${JSON.stringify(sentNull)}; with 0.5 gradation ${JSON.stringify(sentHalf?.gradation)}; row settings echo ${JSON.stringify(echo45)?.slice(0, 200)}; a left-out gradation defaulted to 0.75 -> ${ampIs(planted45, null) ? 'accepted (the check is blind)' : 'refused'}`,
    'rigc#1291: gradation?: number | null is the author\'s; null is sent when the config leaves it out, so θ and ε, which parts does declare, reach rig-c; no gradation is derived or defaulted here',
  );

  // MO46 — D measured on the reduction without a gradation: undeclared, equal to its definition by hand, the same with G 1,
  // never the worst residual, and printed on the build line.
  const run46 = sent41 === null ? null : runReduction(AT, sent41);
  const mesh46 = run46 === null || 'code' in run46 ? null : run46.mesh;
  const D46 = mesh46 === null ? -1 : loadByHand(mesh46, theta1);
  const D46flat = mesh46 === null ? -1 : loadByHand(mesh46, 1);
  const load46 = reduced(run46, 'MQ_DEFORM_LOAD');
  const loadG1 = reduced(with41, 'MQ_DEFORM_LOAD');
  const posLoad = posRow?.residuals.find((r) => r.code === 'MQ_DEFORM_LOAD' && r.region === null);
  // The plant: the same residuals with D not measured print no load on the line.
  const silent46 = allocationClause((posRow?.residuals ?? []).map((r) => (r.code === 'MQ_DEFORM_LOAD' ? { ...r, state: 'not-measurable' as const, value: null } : r)));
  say(
    'MO46_THE_LOAD_IS_MEASURED_UNDECLARED_WITHOUT_A_GRADATION_AS_DEFINED_THE_SAME_WITH_ONE_AND_PRINTED_ON_THE_LINE',
    load46 !== undefined &&
      load46.state === 'undeclared' &&
      load46.value !== null &&
      D46 > 0 &&
      Math.abs(load46.value - D46) <= 1e-6 &&
      Math.abs(load46.value - D46flat) > 1e-6 &&
      loadG1?.value === load46.value &&
      posLoad !== undefined &&
      posLoad.state === 'undeclared' &&
      posLoad.bound === null &&
      typeof posLoad.value === 'number' &&
      posRow?.worst_residual?.code !== 'MQ_DEFORM_LOAD' &&
      posLine.includes(`; deform load ${posLoad.value} px (undeclared)`) &&
      !silent46.includes('deform load'),
    `MQ_DEFORM_LOAD ${load46?.state} ${load46?.value} against ${D46} by hand (θ 1: ${D46flat}); with G 1 ${loadG1?.value}; the row ${posLoad?.state} ${posLoad?.value}; worst ${posRow?.worst_residual?.code}; line …${posLine.slice(posLine.indexOf('worst'), posLine.indexOf('worst') + 200)}; with D not measured the clause reads "${silent46}"`,
    'rig-c §8: D = max L · Δshare · θ / 4 px, a location reading and not predicted motion; it never reads G (rigc#1291: "measured from θ alone"), and it is undeclared — no bound, never required, never the worst residual',
  );

  // MO47 — Δ: not-measurable naming the gradation when it is null or left out, measured (undeclared, with E) when the
  // author writes one; the mesh is the same either way.
  const in47 = inputOf(withGradation(0.75));
  const run47 = in47 === null ? null : runReduction(AT, in47);
  const amp47 = in47?.motionAmplitude;
  const leftOut47 = in47 === null || amp47 === undefined || amp47 === null ? null : runReduction(AT, { ...in47, motionAmplitude: { tracks: amp47.tracks } });
  const dNull = reduced(run46, 'MQ_ALLOCATION_CONTRAST');
  const dLeft = reduced(leftOut47, 'MQ_ALLOCATION_CONTRAST');
  const dSet = reduced(run47, 'MQ_ALLOCATION_CONTRAST');
  const mesh47 = run47 === null || 'code' in run47 ? null : JSON.stringify(run47.mesh);
  say(
    'MO47_THE_CONTRAST_IS_NOT_MEASURABLE_NAMING_THE_GRADATION_UNLESS_THE_AUTHOR_WRITES_ONE_AND_MEASURED_WHEN_WRITTEN',
    dNull?.state === 'not-measurable' &&
      (dNull.reason ?? '').includes('motionAmplitude.gradation is declared absent (null)') &&
      dLeft?.state === 'not-measurable' &&
      (dLeft.reason ?? '').includes('motionAmplitude.gradation is not declared') &&
      dSet?.state === 'undeclared' &&
      typeof dSet.value === 'number' &&
      typeof dSet.allocation?.contrast?.economy === 'number' &&
      mesh47 !== null &&
      mesh46 !== null &&
      mesh47 === JSON.stringify(mesh46),
    `null -> ${dNull?.state}: ${(dNull?.reason ?? '').slice(0, 140)}; left out -> ${dLeft?.state}: ${(dLeft?.reason ?? '').slice(0, 100)}; 0.75 -> ${dSet?.state} Δ ${dSet?.value}, E ${dSet?.allocation?.contrast?.economy}; mesh the same: ${mesh47 !== null && mesh47 === JSON.stringify(mesh46)}`,
    'rigc#1291: Δ\'s need field relaxes at the gradation G and nothing a rig declares fixes it, so without the author\'s number Δ is withheld by name, never read at a default; with it Δ and E are measured, undeclared, and no step reads either',
  );

  // MO48 — the comparison's input carries the same amplitude; its setup sections measure the load on both builds, Δ there
  // not-measurable naming the deviation bound a comparison does not declare. The plant: the amplitude dropped from the input.
  const c48 = motionCaseOf(autoRigConfig());
  const ref48 = pos.builds[1]?.model ?? null;
  const cand48 = pos.builds[0]?.model ?? null;
  const mi48 = c48 === null || c48.motion === undefined || ref48 === null || cand48 === null ? null : motionInput(c48, c48.motion, ref48, cand48);
  const bare48 = c48 === null || c48.motion === undefined || ref48 === null || cand48 === null ? null : motionInput({ ...c48, amplitude: null }, c48.motion, ref48, cand48);
  const cmp48 = mi48 === null ? null : runComparison(AT, mi48);
  const cmpBare = bare48 === null ? null : runComparison(AT, bare48);
  const setup = (r: MeshQualityReport | Problem | null, which: 'reference' | 'candidate', code: string): Row | undefined =>
    r === null || 'code' in r ? undefined : geoRow((which === 'reference' ? r.reference?.geometry?.rows : r.candidates[0]?.geometry?.rows) as Row[] | undefined, code);
  const doc48 = posRow?.motion_report as { effective?: { motionAmplitude?: unknown } } | undefined;
  const loads48 = (['reference', 'candidate'] as const).map((w) => setup(cmp48, w, 'MQ_DEFORM_LOAD'));
  const bareLoads = (['reference', 'candidate'] as const).map((w) => setup(cmpBare, w, 'MQ_DEFORM_LOAD'));
  const delta48 = setup(cmp48, 'candidate', 'MQ_ALLOCATION_CONTRAST');
  // With the author's gradation the comparison still withholds Δ, now naming the deviation bound it does not declare.
  const c48g = motionCaseOf(withGradation(0.75));
  const cmp48g = c48g === null || c48g.motion === undefined || ref48 === null || cand48 === null ? null : runComparison(AT, motionInput(c48g, c48g.motion, ref48, cand48));
  const delta48g = setup(cmp48g, 'candidate', 'MQ_ALLOCATION_CONTRAST');
  say(
    'MO48_THE_COMPARISON_INPUT_CARRIES_THE_AMPLITUDE_AND_ITS_SETUP_SECTIONS_MEASURE_THE_LOAD_ON_BOTH_BUILDS',
    mi48 !== null &&
      JSON.stringify(mi48.motionAmplitude) === JSON.stringify(sentNull) &&
      JSON.stringify(doc48?.effective?.motionAmplitude) === JSON.stringify(sentNull) &&
      loads48.every((r) => r?.state === 'undeclared' && typeof r.value === 'number') &&
      delta48?.state === 'not-measurable' &&
      (delta48.reason ?? '').includes('motionAmplitude.gradation is declared absent (null)') &&
      delta48g?.state === 'not-measurable' &&
      (delta48g.reason ?? '').includes('targets.maxBoundaryDeviation') &&
      setup(cmp48g, 'candidate', 'MQ_DEFORM_LOAD')?.value === loads48[1]?.value &&
      bare48 !== null &&
      !('motionAmplitude' in bare48) &&
      bareLoads.every((r) => r?.state === 'not-measurable') &&
      cmp48 !== null &&
      cmpBare !== null &&
      !('code' in cmp48) &&
      !('code' in cmpBare) &&
      motionVerdict(AT, cmp48) === motionVerdict(AT, cmpBare),
    `input amplitude ${JSON.stringify(mi48?.motionAmplitude)?.slice(0, 120)}; the written comparison echoes it: ${JSON.stringify(doc48?.effective?.motionAmplitude) === JSON.stringify(sentNull)}; setup load source / result ${loads48.map((r) => `${r?.state} ${r?.value}`).join(' / ')}; Δ there ${delta48?.state}: ${(delta48?.reason ?? '').slice(0, 120)}; with gradation 0.75 Δ ${delta48g?.state}: ${(delta48g?.reason ?? '').slice(0, 120)}, load ${setup(cmp48g, 'candidate', 'MQ_DEFORM_LOAD')?.value}; amplitude dropped -> key ${bare48 !== null && 'motionAmplitude' in bare48}, load ${bareLoads.map((r) => r?.state).join(' / ')}; verdict the same: ${cmp48 !== null && cmpBare !== null && !('code' in cmp48) && !('code' in cmpBare) && motionVerdict(AT, cmp48) === motionVerdict(AT, cmpBare)}`,
    'rig-c 2.29.0: compareMeshesInMotion takes motionAmplitude and hands it to each build\'s setup measurement only — the load is measured there; Δ names the gradation when it is null and, when it is set, the deviation bound a comparison does not declare (rig-c §8, *Stage B — the amplitude on a comparison*); no verdict moves',
  );

  // MO49 — the loader: a gradation that is not a number at or above 0, or null, is refused by name; 0, a number and null load.
  const bad49: Array<[string, unknown]> = [['-0.5', -0.5], ['"0.75"', '0.75'], ['true', true], ['Infinity', Number.POSITIVE_INFINITY]];
  const refused49 = bad49.map(([name, g]) => [name, load(withGradation(g))] as const);
  const good49 = [0, 0.75, null].map((g) => load(withGradation(g)));
  say(
    'MO49_A_GRADATION_THAT_IS_NOT_A_NUMBER_AT_OR_ABOVE_0_OR_NULL_IS_REFUSED_BY_THE_LOADER_BY_NAME',
    refused49.every(([, e]) => has(e, 'CONFIG_FIELD_TYPE', `${AT}.motion.gradation`, 'a number at or above 0')) && good49.every((e) => e === null) && load(autoRigConfig()) === null,
    `${refused49.map(([n, e]) => `${n} -> ${lines(e).slice(0, 140)}`).join('; ')}; 0, 0.75, null, left out -> ${[...good49, load(autoRigConfig())].map((e) => (e === null ? 'loads' : lines(e).slice(0, 80))).join(', ')}`,
    'rigc#1291: G is px per px, 0 or more, or declared absent; the loader refuses anything else by the field\'s path before rig-c is reached, and never reads it as a default',
  );

  // MO50 — determinism with a gradation, and the gradation reaches the bytes (the plant: the run without one differs).
  const g50a = motionStage(join(root, 'gradation-a'), withGradation(0.75));
  const g50b = motionStage(join(root, 'gradation-b'), withGradation(0.75));
  const text = (run: MotionStageRun, f: string): string | null => (existsSync(join(run.out, f)) ? readFileSync(join(run.out, f), 'utf8') : null);
  const same50 = (f: string): boolean => text(g50a, f) !== null && text(g50a, f) === text(g50b, f);
  const row50 = auto(g50a.rows[0]);
  const line50 = g50a.log.find((l) => l.includes('mesh cloth')) ?? '';
  say(
    'MO50_TWO_RUNS_WITH_A_GRADATION_WRITE_THE_SAME_BYTES_AND_THE_GRADATION_REACHES_THEM',
    g50a.e === null &&
      same50('rig.json') &&
      same50('mesh_report.json') &&
      g50a.log.join('\n').split(g50a.out).join('') === g50b.log.join('\n').split(g50b.out).join('') &&
      row50?.settings.motionAmplitude?.gradation === 0.75 &&
      row50.residuals.some((r) => r.code === 'MQ_ALLOCATION_CONTRAST' && r.state === 'undeclared') &&
      line50.includes('; allocation contrast ') &&
      text(g50a, 'mesh_report.json') !== text(pos, 'mesh_report.json') &&
      text(g50a, 'rig.json') === text(pos, 'rig.json'),
    `${lines(g50a.e).slice(0, 200)}; rig.json ${same50('rig.json')}, mesh_report.json ${same50('mesh_report.json')}; echo ${JSON.stringify(row50?.settings.motionAmplitude?.gradation)}; Δ in the row ${row50?.residuals.find((r) => r.code === 'MQ_ALLOCATION_CONTRAST')?.state}; the report against the run without a gradation differs: ${text(g50a, 'mesh_report.json') !== text(pos, 'mesh_report.json')}, the rig the same: ${text(g50a, 'rig.json') === text(pos, 'rig.json')}`,
    'determinism is a contract; and the gradation changes the report (the echo, Δ) and nothing the rig writes — no step reads it',
  );
}

/**
 * The multi-interval selection (issue #148; `src/autoreplay.ts`, `multiIntervalSearch`): MO51–MO64 of the auto-motion
 * suite. `pos` is MO01's run. The reproducer's bound is not typed: it is chosen by a stated rule from every removal
 * step's own reading, measured here by an oracle that replays each step, builds it through rigc and compares it on the
 * grid frames — independently of the stage's search — and the stage is then run twice under that one bound, once with
 * the bisection and once with the policy. Every other expected value is derived by hand from the fixture or from a
 * definition; figures a run prints are compared with each other, never typed in.
 */
function runAutoSelectionCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  root: string,
  pos: MotionStageRun,
  { autoRigConfig, buildRig, motionCaseOf, motionStage, refusals }: Pick<AutoMotionSuiteDependencies, 'autoRigConfig' | 'buildRig' | 'motionCaseOf' | 'motionStage' | 'refusals'>,
): void {
  const AT = 'config.meshes.cloth.auto';
  const has = (e: PartsError | null, code: string, ...words: string[]): boolean => e !== null && e.problems.some((p) => p.code === code && words.every((w) => `${p.object} ${p.detail}`.includes(w)));
  const lines = (e: PartsError | null): string => (e === null ? 'nothing refused' : e.problems.map(problemLine).join('; ').slice(0, 1500));
  const auto = (r: MeshReport | undefined): AutoMeshReport | undefined => (r !== undefined && 'mode' in r && r.mode === 'auto' ? r : undefined);
  const multiOf = (r: MeshReport | undefined): MultiIntervalRow | undefined => ((x) => (x !== undefined && 'policy' in x ? x : undefined))(auto(r)?.replay);
  const bisOf = (r: MeshReport | undefined): ReplayRow | undefined => ((x) => (x !== undefined && 'max_replays' in x ? x : undefined))(auto(r)?.replay);
  const withMotion = (edit: (m: Record<string, unknown>, a: Record<string, unknown>) => void): Record<string, unknown> => autoRigConfig((_c, a) => edit(a.motion as Record<string, unknown>, a));
  const plantAll = (_call: number, doc: Record<string, unknown>, reference: boolean): void => {
    if (reference) return;
    for (const b of clothOf(doc).vertices.bindings[0]) b.x += 5;
  };
  const plantFull = (call: number, doc: Record<string, unknown>, reference: boolean): void => {
    if (call !== 0 || reference) return;
    for (const b of clothOf(doc).vertices.bindings[0]) b.x += 5;
  };
  const answers =
    (pass: (s: number) => boolean, vertices: (s: number) => number = (s) => 100 - s) =>
    (s: number): CountedProbe => ({ step: s, verdict: pass(s) ? 'pass' : 'fail', value: null, frame: null, reason: null, vertices: vertices(s) });
  const c0 = motionCaseOf(autoRigConfig());
  const N = c0?.search.acceptedAt.length ?? 0;
  const I = c0?.search.inserted ?? 0;
  const ref = pos.builds[1]?.model ?? '';
  const clothText = (rigText: string): string => JSON.stringify((JSON.parse(rigText) as { skins: { default: Record<string, Record<string, unknown>> } }).skins.default.cloth.cloth);
  const verticesOfRig = (rigText: string): number => ((JSON.parse(rigText) as { skins: { default: Record<string, Record<string, { uvs: number[] }>> } }).skins.default.cloth.cloth.uvs.length / 2);

  // The oracle (MO52, MO53): every removal step (I, N) replayed, found among an exhaustive search's builds by its
  // attachment, and compared with the reference on the grid frames alone — its value, and its vertex count off the rig.
  const allSteps = Array.from({ length: Math.max(0, N - I - 1) }, (_, i) => I + 1 + i);
  const exhaust = motionStage(join(root, 'sel-oracle'), withMotion((m) => ((m.maxLocalDeformation = 0), (m.selection = { policy: 'multi-interval', maxProbes: allSteps.length }))));
  const fullCmp = c0 === null || pos.builds[0]?.model == null ? null : runComparison(AT, motionInput(c0, { maxLocalDeformation: 0 }, ref, pos.builds[0].model));
  const grid = fullCmp === null || 'code' in fullCmp ? [] : gridFrameIds(fullCmp);
  const fullValue = fullCmp === null || 'code' in fullCmp ? null : (localRow(fullCmp)?.value ?? null);
  const oracle = allSteps.map((k) => {
    const rep = c0 === null ? null : c0.search.replay(k);
    const want = rep === null || 'code' in rep ? null : JSON.stringify(rep.attachment);
    const b = want === null ? undefined : exhaust.builds.find((x) => x.model !== null && clothText(x.rig) === want);
    const cmp = c0 === null || b === undefined || b.model === null ? null : runComparison(AT, motionInput(c0, { maxLocalDeformation: 0 }, ref, b.model, selectionSchedule(grid)));
    return { step: k, vertices: b === undefined ? null : verticesOfRig(b.rig), value: cmp === null || 'code' in cmp ? null : (localRow(cmp)?.value ?? null) };
  });
  const oracleOk = oracle.length > 0 && oracle.every((o) => o.vertices !== null && o.value !== null) && fullValue !== null;
  // The declared budget: the bisection's worst length plus two (a rule, not a figure off a run).
  const budget = maxReplays(N, I) + 2;
  // The bound: the lowest midpoint between two consecutive distinct readings (the steps' and the full result's) at which
  // the full result fails, the bisection keeps a removal step, and the policy within the budget keeps one with fewer
  // vertices — found by running the two searches by hand over the oracle's answers.
  const values = [...new Set([...oracle.map((o) => o.value as number), fullValue ?? 0])].sort((a, b) => a - b);
  const mids = values.slice(1).map((v, i) => (values[i] + v) / 2);
  const vOf = (s: number): number => oracle.find((o) => o.step === s)?.vertices ?? Infinity;
  const passAt = (b: number) => (s: number): boolean => (oracle.find((o) => o.step === s)?.value ?? Infinity) <= b;
  const bound =
    !oracleOk || fullValue === null
      ? null
      : (mids.find((b) => {
          if (fullValue <= b) return false;
          const bis = bisectAccepted(I, N, answers(passAt(b), vOf));
          const multi = multiIntervalSearch(I, N, budget, answers(passAt(b), vOf));
          return bis.chosen > I && multi.chosen !== null && (multi.chosen.vertices ?? Infinity) < vOf(bis.chosen);
        }) ?? null);
  const atBound = (selection: boolean) => withMotion((m) => ((m.maxLocalDeformation = bound ?? 0), selection ? (m.selection = { policy: 'multi-interval', maxProbes: budget }) : undefined));
  const bis = bound === null ? null : motionStage(join(root, 'sel-bisect'), atBound(false));
  const mul = bound === null ? null : motionStage(join(root, 'sel-multi'), atBound(true));
  const bRow = bisOf(bis?.rows[0]);
  const mRow = multiOf(mul?.rows[0]);
  const bWritten = auto(bis?.rows[0]);
  const mWritten = auto(mul?.rows[0]);

  // MO51 — the loader: the policy loads; a wrong policy, a budget that is not a whole number at or above 1, a missing field
  // and an unknown key are refused by name; absent, nothing new reaches the spec.
  const load = (sel: unknown): PartsError | null => refusals(() => parseConfig(withMotion((m) => (m.selection = sel))));
  const okSel = load({ policy: 'multi-interval', maxProbes: 1 });
  const spec51 = parseConfig(autoRigConfig()).meshes.cloth;
  const absent51 = spec51 !== undefined && 'auto' in spec51 ? spec51.auto.motion : undefined;
  const e51 = {
    policy: load({ policy: 'exhaustive', maxProbes: 4 }),
    zero: load({ policy: 'multi-interval', maxProbes: 0 }),
    frac: load({ policy: 'multi-interval', maxProbes: 2.5 }),
    missing: load({ policy: 'multi-interval' }),
    extra: load({ policy: 'multi-interval', maxProbes: 4, order: 'random' }),
    notObject: load('multi-interval'),
  };
  say(
    'MO51_THE_SELECTION_POLICY_LOADS_AND_EACH_BAD_FIELD_IS_REFUSED_BY_NAME_AND_ABSENT_IT_REACHES_NOTHING',
    okSel === null &&
      absent51 !== undefined &&
      !('selection' in absent51) &&
      has(e51.policy, 'CONFIG_FIELD_TYPE', `${AT}.motion.selection.policy`, '"multi-interval" is required') &&
      has(e51.zero, 'CONFIG_FIELD_TYPE', `${AT}.motion.selection.maxProbes`, 'an integer at or above 1') &&
      has(e51.frac, 'CONFIG_FIELD_TYPE', `${AT}.motion.selection.maxProbes`, 'is 2.5') &&
      has(e51.missing, 'CONFIG_FIELD_PRESENT', `${AT}.motion.selection.maxProbes`) &&
      has(e51.extra, 'CONFIG_KEY_KNOWN', `${AT}.motion.selection.order`) &&
      has(e51.notObject, 'CONFIG_FIELD_TYPE', `${AT}.motion.selection`, 'an object is required'),
    `ok: ${lines(okSel)}; absent -> motion keys ${absent51 === undefined ? 'none' : Object.keys(absent51).join(',')}; ${Object.entries(e51).map(([k, e]) => `${k}: ${lines(e).slice(0, 160)}`).join(' | ')}`,
    'issue #148: the policy is opt-in and its budget is the author\'s number — never defaulted, never derived; a value rig-parts does not implement is refused, not mapped to the nearest',
  );

  // MO52 — the reproducer: a nonmonotone pass/fail sequence through the real replay and comparison; under one bound
  // the bisection writes a step and the policy, within its declared budget, writes one with fewer vertices.
  const bVerts = bWritten?.vertices ?? null;
  const mVerts = mWritten?.vertices ?? null;
  const pattern = bound === null ? '' : allSteps.map((s) => (passAt(bound)(s) ? 'P' : 'f')).join('');
  say(
    'MO52_A_NONMONOTONE_SEQUENCE_THE_POLICY_WRITES_A_PASSING_STEP_WITH_FEWER_VERTICES_THAN_THE_BISECTION_UNDER_THE_SAME_LIMITS',
    bound !== null &&
      /P+f+P/.test(pattern) &&
      bis !== null &&
      mul !== null &&
      bis.e === null &&
      mul.e === null &&
      bRow !== undefined &&
      mRow !== undefined &&
      bVerts !== null &&
      mVerts !== null &&
      mVerts < bVerts &&
      mRow.bisection_step === bRow.chosen_step &&
      mRow.tested.includes(bRow.chosen_step) &&
      mRow.passing_intervals.length >= 2 &&
      mRow.replays <= budget &&
      JSON.stringify(atBound(true), (k, v: unknown) => (k === 'selection' ? undefined : v)) === JSON.stringify(atBound(false)) &&
      typeof mWritten?.deformation !== 'string' &&
      mWritten?.deformation.verdict === 'pass',
    `oracle steps ${I + 1}..${N - 1}: ${oracle.map((o) => `${o.step}:${o.value}/v${o.vertices}`).join(' ')}; full ${fullValue}; bound ${bound} (pass pattern ${pattern}); budget ${budget}; bisection ${lines(bis?.e ?? null)} -> step ${bRow?.chosen_step} v=${bVerts}; policy ${lines(mul?.e ?? null)} -> step ${mRow?.chosen_step} v=${mVerts}, tested [${mRow?.tested.join(',')}], passing ${JSON.stringify(mRow?.passing_intervals)}, replays ${mRow?.replays}`,
    'issue #148 acceptance 1: validity along the order is not monotone (rig-c M3), so a bisection keeps a passing prefix while a later one with fewer vertices also passes; the policy finds it end to end, inside the author\'s budget, under identical geometry and motion limits',
  );

  // MO53 — the exhaustive oracle on this small fixture only: a budget that visits every removal step chooses what the
  // oracle chooses, and every probe's verdict and count are the oracle's; a planted disagreement is seen.
  const every = bound === null ? null : motionStage(join(root, 'sel-every'), withMotion((m) => ((m.maxLocalDeformation = bound), (m.selection = { policy: 'multi-interval', maxProbes: allSteps.length }))));
  const eRow = multiOf(every?.rows[0]);
  const oracleProbes = bound === null ? [] : oracle.map((o) => answers(passAt(bound), vOf)(o.step));
  const oracleChoice = fewestVertices(oracleProbes);
  const flipped = oracleProbes.map((p) => (p.step === oracleChoice?.step ? { ...p, verdict: 'fail' as const } : p));
  const flippedChoice = fewestVertices(flipped);
  say(
    'MO53_A_BUDGET_THAT_VISITS_EVERY_REMOVAL_STEP_CHOOSES_WHAT_THE_EXHAUSTIVE_ORACLE_CHOOSES_ON_THIS_FIXTURE',
    every !== null &&
      every.e === null &&
      eRow !== undefined &&
      oracleChoice !== null &&
      eRow.termination === 'every-removal-step-tested' &&
      eRow.untested_intervals.length === 0 &&
      eRow.tested.join() === allSteps.join() &&
      eRow.chosen_step === oracleChoice.step &&
      eRow.chosen.vertices === oracleChoice.vertices &&
      eRow.probes.every((p) => p.verdict === (passAt(bound ?? 0)(p.step) ? 'pass' : 'fail') && p.vertices === vOf(p.step) && p.value === oracle.find((o) => o.step === p.step)?.value) &&
      flippedChoice !== null &&
      flippedChoice.step !== eRow.chosen_step,
    `oracle chooses step ${oracleChoice?.step} v=${oracleChoice?.vertices}; the stage with maxProbes ${allSteps.length}: ${lines(every?.e ?? null)}, chose ${eRow?.chosen_step} v=${eRow?.chosen.vertices}, ${eRow?.termination}, tested [${eRow?.tested.join(',')}]; the oracle's choice planted to fail -> ${flippedChoice?.step}`,
    'issue #148 acceptance 3: where the budget visits every eligible prefix, compare with an exhaustive oracle — on this fixture only (11 operations); a partial budget claims no completeness (MO59)',
  );

  // MO54 — refinement and multi-vertex operations: the count is each replay's own. Under boundaryRuns a step removes
  // two or more vertices, so the count is not the step's number; under a region no probe lies in the refinement; a
  // planted later step with more vertices is not preferred for being later.
  const runsCfg = withMotion((m, a) => ((a.boundaryRuns = { maxVertices: 3 }), (m.selection = { policy: 'multi-interval', maxProbes: 64 })));
  const cRuns = motionCaseOf(runsCfg);
  const runs = motionStage(join(root, 'sel-runs'), runsCfg, plantFull);
  const rRow = multiOf(runs.rows[0]);
  const srcV = cRuns === null ? 0 : cRuns.reference.uvs.length / 2;
  const own = (k: number): number | null => ((r) => (r === null || 'code' in r ? null : r.row.vertices))(cRuns === null ? null : cRuns.search.replay(k));
  const multiOp = (cRuns?.search.acceptedAt ?? []).some((o) => o.kind === 'boundary-run' && o.count >= 2);
  const regionCfg = withMotion((m, a) => ((a.regions = [{ name: 'pinch', shape: 'circle', cx: 18, cy: 14, r: 2, band: 2, bone: 'soft', maxEdgeLength: 2, transition: 1, grade: 1, minArtSamples: 1 }]), (m.selection = { policy: 'multi-interval', maxProbes: 64 })));
  const cReg = motionCaseOf(regionCfg);
  const reg = motionStage(join(root, 'sel-region'), regionCfg, plantFull);
  const gRow = multiOf(reg.rows[0]);
  const inserted = fewestVertices([answers(() => true, (s) => (s === 6 ? 9 : 7))(6), answers(() => true, (s) => (s === 6 ? 9 : 7))(4)]);
  say(
    'MO54_THE_COUNT_IS_EACH_REPLAYS_OWN_UNDER_BOUNDARY_RUNS_NO_PROBE_LIES_IN_THE_REFINEMENT_AND_A_LATER_STEP_IS_NOT_PREFERRED_FOR_BEING_LATER',
    runs.e === null &&
      rRow !== undefined &&
      multiOp &&
      rRow.probes.every((p) => p.vertices === own(p.step)) &&
      rRow.probes.some((p) => p.vertices !== srcV - p.step) &&
      rRow.chosen.vertices === Math.min(...rRow.probes.filter((p) => p.verdict === 'pass').map((p) => p.vertices ?? Infinity)) &&
      reg.e === null &&
      gRow !== undefined &&
      (cReg?.search.inserted ?? 0) > 0 &&
      gRow.refinement_steps === cReg?.search.inserted &&
      gRow.probes.every((p) => p.step > gRow.refinement_steps && p.step < gRow.accepted_steps) &&
      inserted?.step === 4,
    `boundary runs: acceptedAt ${(cRuns?.search.acceptedAt ?? []).map((o) => `${o.kind}x${o.count}`).join(',')}; probes ${rRow?.probes.map((p) => `${p.step}:v${p.vertices}(own ${own(p.step)}, one-per-step ${srcV - p.step})`).join(' ')}; chose ${rRow?.chosen_step}; region: I ${cReg?.search.inserted}, probed [${gRow?.probes.map((p) => p.step).join(',')}]; ${lines(reg.e)}; step 6 with 9 vertices against step 4 with 7 -> ${inserted?.step}`,
    'issue #148 work item 2: actual vertex counts rather than assuming a later prefix means a smaller mesh — a boundary run removes several vertices in one step (rigc#1279), and a step at or below I is the source refined, never probed',
  );

  // MO55 — deduplication: one replay per distinct step, the budget counting distinct steps; the shipped order never
  // proposes a tested step; a planted order that does is not replayed, not counted, and ends the search by name.
  const calls55 = new Map<number, number>();
  const counting = (s: number): CountedProbe => {
    calls55.set(s, (calls55.get(s) ?? 0) + 1);
    return answers((x) => x % 3 === 0)(s);
  };
  const all55 = multiIntervalSearch(0, 12, 100, counting);
  const calls55b = new Map<number, number>();
  const repeat = multiIntervalSearch(0, 12, 100, (s) => (calls55b.set(s, (calls55b.get(s) ?? 0) + 1), answers(() => false)(s)), () => false, (_lo, _hi, tested) => [...tested][0] ?? 1);
  let orderHole = '';
  for (let hi = 2; hi <= 10 && orderHole === ''; hi++) {
    for (let mask = 0; mask < 1 << (hi - 1); mask++) {
      const tested = new Set(Array.from({ length: hi - 1 }, (_, i) => i + 1).filter((s) => (mask >> (s - 1)) & 1));
      const next = nextIntervalProbe(0, hi, tested);
      const full = tested.size === hi - 1;
      if (full ? next !== null : next === null || tested.has(next) || next <= 0 || next >= hi) {
        orderHole = `(0, ${hi}) tested [${[...tested].join(',')}] -> ${next}`;
        break;
      }
    }
  }
  say(
    'MO55_EACH_STEP_IS_REPLAYED_ONCE_THE_ORDER_NEVER_PROPOSES_A_TESTED_STEP_AND_A_PLANTED_REPEAT_IS_NOT_REPLAYED_OR_COUNTED',
    [...calls55.values()].every((n) => n === 1) &&
      calls55.size === 11 &&
      all55.probes.length === 11 &&
      all55.termination === 'every-removal-step-tested' &&
      orderHole === '' &&
      repeat.termination === 'order-proposed-a-tested-step' &&
      [...calls55b.values()].every((n) => n === 1) &&
      repeat.probes.length === calls55b.size,
    `(0,12) every step: ${all55.probes.map((p) => p.step).join(',')} (calls per step ${[...new Set(calls55.values())].join(',')}), ${all55.termination}; every subset of (0, 2..10): ${orderHole || 'never a tested step, null exactly when all are tested'}; an order proposing a tested step: ${repeat.probes.map((p) => p.step).join(',')} then ${repeat.termination}, calls ${[...calls55b.values()].join(',')}`,
    'issue #148 work item 3: repeated prefix probes are deduplicated, so the budget buys distinct candidates; the order is a function of the tested set alone',
  );

  // MO56 — ties: the fewest vertices, then the lower step, whatever order the probes were taken in; the order's own tie
  // (two untested runs of one length) takes the lower run; a failing probe with fewer vertices is never chosen.
  const tie = [answers(() => true, () => 5)(7), answers(() => true, () => 5)(3), answers(() => true, () => 6)(9), answers(() => false, () => 4)(2)];
  const perms = [tie, [...tie].reverse(), [tie[2], tie[0], tie[3], tie[1]]];
  const t1 = multiIntervalSearch(0, 9, 6, answers((s) => s % 2 === 1));
  const t2 = multiIntervalSearch(0, 9, 6, answers((s) => s % 2 === 1));
  say(
    'MO56_A_TIE_IN_VERTICES_TAKES_THE_LOWER_STEP_IN_ANY_PROBE_ORDER_AND_THE_ORDERS_OWN_TIE_TAKES_THE_LOWER_RUN',
    perms.every((p) => fewestVertices(p)?.step === 3) &&
      nextIntervalProbe(0, 8, new Set([4])) === 2 &&
      nextIntervalProbe(0, 9, new Set([4])) === 6 &&
      JSON.stringify(t1) === JSON.stringify(t2),
    `three orders -> ${perms.map((p) => fewestVertices(p)?.step).join(',')}; (0,8) tested {4} -> ${nextIntervalProbe(0, 8, new Set([4]))}; (0,9) tested {4} -> ${nextIntervalProbe(0, 9, new Set([4]))}; two runs of one search: ${t1.probes.map((p) => p.step).join(',')} / ${t2.probes.map((p) => p.step).join(',')}`,
    'issue #148 work item 2: a documented deterministic tie rule on measured counts and prefix index — vertices, then the lower step; the order\'s midpoint rounds down and its longest-run tie takes the lower run',
  );

  // MO57 — no reduced passing candidate: every replay planted to fail; refused among the tested candidates, nothing written.
  const none = motionStage(join(root, 'sel-none'), withMotion((m) => (m.selection = { policy: 'multi-interval', maxProbes: budget })), plantAll);
  const noneLine = none.log.find((l) => l.includes('multi-interval selection over')) ?? '';
  say(
    'MO57_WHEN_NO_TESTED_REMOVAL_STEP_PASSES_THE_PART_IS_REFUSED_AMONG_THE_TESTED_CANDIDATES_AND_NOTHING_IS_WRITTEN',
    has(none.e, 'AUTO_MESH_MOTION', AT, 'no reduction passes the motion bound among the tested candidates', `maxProbes ${budget}`, 'a step never replayed is not claimed to fail', 'the source (step 0) is not an automatic result') &&
      !existsSync(none.out) &&
      noneLine.includes('no tested step passed') &&
      none.builds.length === 2 + budget,
    `${lines(none.e).slice(0, 700)}; builds ${none.builds.length}; ${noneLine.trim().slice(0, 300)}`,
    'the source is never written as an automatic result (as under the bisection, MO23); the words say which candidates were tested and claim nothing about the rest',
  );

  // MO58 — source rejection: a source that fails against itself starts no search under the policy either; and the
  // domain excludes the source and the full result even when every step passes.
  const self58 = c0 === null ? null : runComparison(AT, motionInput(c0, { maxLocalDeformation: 1 }, ref, ref, selectionSchedule(grid)));
  const over58 = self58 === null || 'code' in self58 ? null : (self58.candidates[0]?.geometry?.rows.find((r) => r.code === 'MQ_OVERSHOOT' && r.object.region === null)?.value ?? null);
  let builds58 = 0;
  let replays58 = 0;
  const strict58: AutoMotionCase | null =
    c0 === null || over58 === null || c0.motion === undefined
      ? null
      : {
          ...c0,
          motion: { ...c0.motion, selection: { policy: 'multi-interval', maxProbes: budget } },
          artFit: { ...c0.artFit, maxOvershoot: over58 / 2 },
          search: { ...c0.search, replay: (s) => (replays58++, c0.search.replay(s)) },
        };
  const fullProblem: Problem = { code: 'AUTO_MESH_MOTION', object: AT, detail: 'the full result as the gate refused it (planted)' };
  const full58 = fullCmp === null || 'code' in fullCmp ? null : fullCmp;
  const fullRig = c0 === null ? null : buildRig(parseConfig(autoRigConfig()), rigParts(), rigImages());
  const s58 =
    strict58 === null || full58 === null || fullRig === null
      ? null
      : replaySearch(fullRig, strict58, { part: 'cloth', reference: null, report: full58, problems: [fullProblem], notCompared: null, referenceModel: ref }, [], [], () => ((builds58 += 1), { status: 0, out: '' }), join(root, 'mo58'));
  const everyPass = multiIntervalSearch(3, 9, 100, answers(() => true, (s) => s));
  say(
    'MO58_A_SOURCE_THAT_FAILS_AGAINST_ITSELF_STARTS_NO_SEARCH_UNDER_THE_POLICY_AND_THE_SOURCE_IS_NEVER_A_CANDIDATE',
    over58 !== null &&
      over58 > 0 &&
      s58 !== null &&
      s58.chosen === null &&
      s58.problems.length === 1 &&
      // Issue #280: the refusal is the full result's, now led by the sentence that says the source fails itself.
      s58.problems[0].code === 'AUTO_MESH_MOTION' &&
      s58.problems[0].detail.startsWith('the unreduced source itself fails in its geometry (MQ_OVERSHOOT ') &&
      s58.problems[0].detail.endsWith(`. The reduction's own reading, for the record: ${fullProblem.detail}`) &&
      builds58 === 0 &&
      replays58 === 0 &&
      s58.lines.some((l) => l.endsWith('no search runs')) &&
      everyPass.probes.every((p) => p.step > 3 && p.step < 9) &&
      everyPass.chosen?.step === 4,
    `held to half the source's own overshoot (${over58}): ${s58 === null ? 'not run' : `${s58.problems.map(problemLine).join('; ')}; ${s58.lines.join('; ')}`}; builds ${builds58}, replays ${replays58}; every step passing over (3, 9) with fewer vertices lower: probed [${everyPass.probes.map((p) => p.step).join(',')}], chose ${everyPass.chosen?.step}`,
    'issue #148 work item 3: the source/no-op is a control — taken as passing, never written; a source the gate would refuse leaves the part refused as before, with no replay',
  );

  // MO59 — exhaustion: a partial budget stops at maxProbes, lists what it never replayed, and claims no completeness; a
  // budget below the bisection it must contain is refused by name before any replay.
  const complement = mRow === undefined ? [] : allSteps.filter((s) => !mRow.tested.includes(s));
  const small = motionStage(join(root, 'sel-small'), withMotion((m) => ((m.maxLocalDeformation = bound ?? 0), (m.selection = { policy: 'multi-interval', maxProbes: maxReplays(N, I) - 1 }))));
  say(
    'MO59_A_PARTIAL_BUDGET_ENDS_BUDGET_EXHAUSTED_NAMING_THE_UNTESTED_STEPS_AND_A_BUDGET_BELOW_THE_BISECTION_IS_REFUSED_BY_NAME',
    mRow !== undefined &&
      mRow.termination === 'budget-exhausted' &&
      mRow.replays === mRow.max_probes &&
      mRow.untested_intervals.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)).join() === complement.join() &&
      complement.length > 0 &&
      mRow.rule.includes('the best among tested candidates, not the last, the minimal or a complete walk') &&
      has(small.e, 'AUTO_MESH_SELECTION_BUDGET', `${AT}.motion.selection.maxProbes`, `is ${maxReplays(N, I) - 1}`, `so ${maxReplays(N, I)} or more is required`) &&
      !existsSync(small.out) &&
      small.builds.length === 2,
    `budget ${mRow?.max_probes}: ${mRow?.termination}, ${mRow?.replays} replay(s), untested ${JSON.stringify(mRow?.untested_intervals)} (by hand [${complement.join(',')}]); budget ${maxReplays(N, I) - 1}: ${lines(small.e).slice(0, 400)}; builds ${small.builds.length}`,
    'issue #148 work item 3: stop at the declared budget and report the untested intervals; for a partial budget, report the observed set and make no completeness claim; the bisection inside it always completes',
  );

  // MO60 — held-out refusal: the chosen step's final build planted to fail; refused naming the step and both roles, and
  // no other candidate is taken — no build past the final pair.
  const finalCall = mRow === undefined ? -1 : 2 + mRow.replays;
  const held = bound === null ? null : motionStage(join(root, 'sel-held'), atBound(true), (call, doc, reference) => (call === finalCall && !reference ? plantAll(call, doc, reference) : undefined));
  say(
    'MO60_A_CHOSEN_STEP_THE_WHOLE_IDLE_REFUSES_IS_REFUSED_BY_NAME_AND_NO_SECOND_CANDIDATE_IS_TAKEN',
    held !== null &&
      mRow !== undefined &&
      has(held.e, 'AUTO_MESH_MOTION', AT, `the replay to accepted step ${mRow.chosen_step} of ${N}, chosen on the idle grid frames, is not accepted on the whole idle`, 'held out', 'nothing is built in its place') &&
      !existsSync(held.out) &&
      held.builds.length === 2 + mRow.replays + 2,
    `${lines(held?.e ?? null).slice(0, 600)}; builds ${held?.builds.length} (2 + ${mRow?.replays} replays + the final pair)`,
    'issue #148 work item 4: held-out phases stay disjoint from choice and a failed held-out evaluation refuses the candidate; no retry reads it to choose another, so no held-out claim needs withdrawing',
  );

  // MO61 — schedule roles: every probe read the grid frames alone, and none of the final's held-out frames; a planted
  // probe frame that is held out, or one the final does not declare, is refused by name.
  const doc61 = (mWritten?.motion_report ?? null) as MeshQualityReport | null;
  const walked61 = doc61?.candidates[0]?.motion?.schedule.walked ?? [];
  const gridIds = walked61.filter((f) => f.phase === 'grid').map((f) => f.id);
  const irrId = walked61.find((f) => f.phase === 'irr')?.id ?? 'none';
  const clean61 = doc61 === null ? 'no document' : rolesProblem(AT, 9, gridIds, doc61);
  const leak61 = doc61 === null ? null : rolesProblem(AT, 9, [...gridIds, irrId], doc61);
  const stray61 = doc61 === null ? null : rolesProblem(AT, 9, [...gridIds, 'idle@grid@99'], doc61);
  say(
    'MO61_NO_PROBE_READ_A_HELD_OUT_FRAME_AND_A_PLANTED_HELD_OUT_OR_UNDECLARED_PROBE_FRAME_IS_REFUSED_BY_NAME',
    mRow !== undefined &&
      clean61 === null &&
      mRow.roles.selection === 'grid' &&
      mRow.roles.held_out === 'irr' &&
      mRow.roles.probe_frames === gridIds.length &&
      gridIds.length === Math.round(4 * IDLE_FPS) + 1 &&
      walked61.every((f) => (f.phase === 'grid') === (f.role === 'selection')) &&
      leak61 !== null &&
      leak61.code === 'AUTO_MESH_SELECTION_ROLES' &&
      leak61.detail.includes(`the held-out frame(s) [${irrId}]`) &&
      leak61.detail.includes('the held-out claim is withdrawn') &&
      stray61 !== null &&
      stray61.detail.includes('frame(s) the final comparison does not declare selection [idle@grid@99]'),
    `roles ${JSON.stringify(mRow?.roles)}; grid frames ${gridIds.length}; clean ${clean61 === null ? 'null' : typeof clean61 === 'string' ? clean61 : problemLine(clean61)}; an irr frame read by a probe -> ${leak61 === null ? 'null' : problemLine(leak61).slice(0, 300)}; an undeclared frame -> ${stray61 === null ? 'null' : stray61.detail.slice(0, 200)}`,
    'issue #148 work item 4: every frame read for probes or ranking is selection; were a held-out frame read to choose, the claim is withdrawn by name and the candidate refused',
  );

  // MO62 — the row and the line: the search's fields before deformation, each derived by hand from the probes, the chosen
  // counts the written mesh's own, and the build lines saying "best among tested candidates".
  const acc = c0?.search.acceptedAt ?? [];
  const tested62 = mRow === undefined ? [] : [...new Set(mRow.probes.map((p) => p.step))].sort((a, b) => a - b);
  const tried62 = (mRow?.probes ?? []).filter((p) => p.verdict !== 'refused').reduce((n, p) => n + (acc[p.step - 1]?.step ?? 0), 0);
  const pass62 = (mRow?.probes ?? []).filter((p) => p.verdict === 'pass').map((p) => p.step).sort((a, b) => a - b);
  const runsByHand: Array<[number, number]> = [];
  for (const s of tested62) {
    const passS = pass62.includes(s);
    const last = runsByHand[runsByHand.length - 1];
    const prevTested = tested62[tested62.indexOf(s) - 1];
    if (passS && last !== undefined && last[1] === prevTested) last[1] = s;
    else if (passS) runsByHand.push([s, s]);
  }
  const line62 = mul?.log.find((l) => l.includes('mesh cloth')) ?? '';
  const sline62 = mul?.log.find((l) => l.includes('multi-interval selection over')) ?? '';
  const keys62 = mWritten === undefined ? [] : Object.keys(mWritten);
  say(
    'MO62_THE_ROW_CARRIES_THE_TESTED_SET_INTERVALS_COUNTS_TERMINATION_AND_ROLES_AND_THE_LINES_SAY_BEST_AMONG_TESTED_CANDIDATES',
    mRow !== undefined &&
      mWritten !== undefined &&
      keys62.slice(-4).join() === 'replay,deformation,quality_report,motion_report' &&
      Object.keys(mRow).join() === 'rule,policy,max_probes,accepted_steps,refinement_steps,chosen_step,bisection_step,replays,candidates_tried,termination,tested,passing_intervals,untested_intervals,chosen,full,probes,roles,selection,held_out' &&
      mRow.policy === 'multi-interval' &&
      mRow.max_probes === budget &&
      mRow.accepted_steps === N &&
      mRow.refinement_steps === I &&
      mRow.tested.join() === tested62.join() &&
      mRow.replays === mRow.probes.length &&
      mRow.candidates_tried === tried62 &&
      JSON.stringify(mRow.passing_intervals) === JSON.stringify(runsByHand) &&
      mRow.chosen.vertices === mWritten.vertices &&
      mRow.chosen.triangles === mWritten.triangles &&
      mRow.chosen.boundary === mWritten.result.counts.boundaryVertices &&
      mRow.chosen.interior === mWritten.result.counts.interiorVertices &&
      mRow.chosen.bindings === mWritten.result.counts.bindings &&
      mRow.chosen.vertices === mRow.chosen.boundary + mRow.chosen.interior &&
      mWritten.termination.reason === 'replayed-to-accepted-step' &&
      mWritten.termination.acceptedSteps === mRow.chosen_step &&
      (mRow.selection?.frame ?? '').startsWith('idle@grid@') &&
      (mRow.held_out?.frame ?? '').startsWith('idle@irr@') &&
      line62.includes(`replayed to accepted step ${mRow.chosen_step} of ${N} after ${mRow.replays} replay(s); selection `) &&
      sline62.includes(`${mRow.replays} replay(s) of at most ${budget} (maxProbes), ended ${mRow.termination}`) &&
      sline62.includes(`the bisection kept step ${mRow.bisection_step}`) &&
      sline62.endsWith(`step ${mRow.chosen_step}, ${mRow.chosen.vertices} vertices (best among tested candidates)`),
    `replay ${JSON.stringify(mRow === undefined ? null : { ...mRow, rule: undefined, probes: mRow.probes.length })}; by hand tested [${tested62.join(',')}], passing ${JSON.stringify(runsByHand)}, tried ${tried62}; ${sline62.trim().slice(0, 400)} || ${line62.trim().slice(-260)}`,
    'issue #148 acceptance 4: tested prefixes, passing intervals observed, untested intervals, chosen counts (boundary, interior, triangles, bindings), replay attempts, termination and roles — and never last, minimal or complete',
  );

  // MO63 — determinism on the policy path.
  const again = bound === null ? null : motionStage(join(root, 'sel-again'), atBound(true));
  const same = (f: string): boolean => mul !== null && again !== null && existsSync(join(mul.out, f)) && existsSync(join(again.out, f)) && readFileSync(join(mul.out, f), 'utf8') === readFileSync(join(again.out, f), 'utf8');
  const logOf = (r: MotionStageRun | null): string => (r === null ? '' : r.log.join('\n').split(r.out).join(''));
  say(
    'MO63_TWO_RUNS_OF_THE_POLICY_PATH_WRITE_THE_SAME_BYTES_AND_PRINT_THE_SAME_LINES',
    same('rig.json') && same('mesh_report.json') && logOf(mul) === logOf(again) && logOf(mul) !== '',
    `rig.json ${same('rig.json')}, mesh_report.json ${same('mesh_report.json')}, log ${logOf(mul) === logOf(again)}`,
    'determinism is a contract: the order depends only on the answers and the tie rule on counts and step; no clock is written',
  );

  // MO64 — the opt-out path: without selection the row is the bisection's, its probes carry no count and its line is the
  // bisection's; the same input with the policy writes a different report (the plant that shows the check can see one).
  const bProbeKeys = (bRow?.probes ?? []).map((p) => Object.keys(p).join());
  say(
    'MO64_WITHOUT_SELECTION_THE_ROW_AND_LINES_ARE_THE_BISECTIONS_AND_THE_POLICY_IS_WHAT_CHANGES_THEM',
    bRow !== undefined &&
      Object.keys(bRow).join() === 'rule,accepted_steps,refinement_steps,chosen_step,replays,max_replays,candidates_tried,full,probes,selection,held_out' &&
      bProbeKeys.length > 0 &&
      bProbeKeys.every((k) => k === 'step,verdict,value,frame,reason') &&
      (bis?.log ?? []).some((l) => /^ {2}replay "cloth": bisection over the removal steps /.test(l)) &&
      !(bis?.log ?? []).some((l) => l.includes('multi-interval')) &&
      bis !== null &&
      mul !== null &&
      readFileSync(join(bis.out, 'mesh_report.json'), 'utf8') !== readFileSync(join(mul.out, 'mesh_report.json'), 'utf8'),
    `bisection row keys ${bRow === undefined ? 'none' : Object.keys(bRow).join(',')}; probe keys ${[...new Set(bProbeKeys)].join(' | ')}; the policy's report differs: ${bis !== null && mul !== null && existsSync(join(bis.out, 'mesh_report.json')) && existsSync(join(mul.out, 'mesh_report.json')) && readFileSync(join(bis.out, 'mesh_report.json'), 'utf8') !== readFileSync(join(mul.out, 'mesh_report.json'), 'utf8')}`,
    'issue #148 work item 5: keep existing behaviour and bytes when the policy is not selected — the byte comparison against main is the PR\'s; here the shape of the bisection\'s row is held',
  );
}

/**
 * The skinning residual as an opt-in per-step veto (issue #126, rig-c 2.31.0, rigc#1295; `src/autoenvelope.ts`):
 * MO65–MO76 of the auto-motion suite. `pos` is MO01's run, the fixture's cloth with no residual. Every expected value is
 * derived by hand from the fixture (the hem chain's joints, the part's box, the idle's own track) or from a definition
 * (rig-c's `linear` = 2 sin(θ / 2) on a one-bone chain); the one bound a plant needs is chosen by a stated rule from a
 * reading this run takes — half the residual of the reduction the veto does not touch — never typed.
 */
function runAutoResidualCases(
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  root: string,
  pos: MotionStageRun,
  { autoRigConfig, buildRig, motionStage, refusals, ROOT }: Pick<AutoMotionSuiteDependencies, 'autoRigConfig' | 'buildRig' | 'motionStage' | 'refusals' | 'ROOT'>,
): void {
  const AT = 'config.meshes.cloth.auto';
  const has = (e: PartsError | null, code: string, ...words: string[]): boolean => e !== null && e.problems.some((p) => p.code === code && words.every((w) => `${p.object} ${p.detail}`.includes(w)));
  const lines = (e: PartsError | null): string => (e === null ? 'nothing refused' : e.problems.map(problemLine).join('; ').slice(0, 1500));
  const auto = (r: MeshReport | undefined): AutoMeshReport | undefined => (r !== undefined && 'mode' in r && r.mode === 'auto' ? r : undefined);
  const withResidual = (residual: unknown, edit: (c: Record<string, unknown>, a: Record<string, unknown>) => void = () => {}): Record<string, unknown> =>
    autoRigConfig((c, a) => {
      (a.motion as Record<string, unknown>).residual = residual;
      edit(c, a);
    });
  /** buildRig over `config` with its first reduction input recorded: the stage's own call, geometry only. */
  const reductionOf = (config: Record<string, unknown>): { row: AutoMeshReport | undefined; input: MeshReductionInput | null; c: AutoMotionCase | null } => {
    let input: MeshReductionInput | null = null;
    const rec: Reducer = (o, i) => ((input ??= i), runReduction(o, i));
    const rig = buildRig(parseConfig(config), rigParts(), rigImages(), undefined, undefined, rec);
    return { row: auto(rig.meshReport[0]), input, c: rig.autoMotion[0] ?? null };
  };
  const skinningOf = (i: MeshReductionInput | null): ReductionSkinning | null => (i === null ? null : (i.targets.skinning ?? null));
  const rowCode = (rep: MeshQualityReport | undefined, code: string) => rep?.candidates[0]?.geometry?.rows.find((r) => r.code === code && r.object.region === null);
  const clothLine = (r: MotionStageRun): string => r.log.find((l) => l.includes('mesh cloth')) ?? '';
  const text = (r: MotionStageRun, f: string): string => (existsSync(join(r.out, f)) ? readFileSync(join(r.out, f), 'utf8') : `(no ${f})`);

  // The fixture by hand (fixtures/rig.ts): `cloth` is the 16x8 box at (10, 10), padded by PAD 4, so its drawing frame's
  // origin is crop (6, 6); the chain `hem` puts hem0 at (14, 14) and hem1 at (22, 14), each with a same-origin control
  // (both links are keyed and weighted to); `body` at (20, 30) under `root` at the canvas's (20, 40). The slot's bone is
  // segments[0]'s, hem0; the source binds hem0 and hem1, so the envelope is one entry, hem1, on the chain hem1_ctl > hem1.
  const origin: [number, number] = [10 - PAD, 10 - PAD];
  const joints = new Map<string, readonly [number, number]>([
    ['root', [RIG_CANVAS[0] / 2, RIG_CANVAS[1]]],
    ['body', [20, 30]],
    ['hem0_ctl', [14, 14]],
    ['hem0', [14, 14]],
    ['hem1_ctl', [22, 14]],
    ['hem1', [22, 14]],
    ['eye', [17, 28]],
    ['soft', [18, 14]],
  ]);
  const fixtureRig = buildRig(parseConfig(autoRigConfig()), rigParts(), rigImages());
  const basis = (motion: MotionSpec = fixtureRig.motion, constraints: ConfigConstraint[] = []): EnvelopeBasis => ({ bones: fixtureRig.rig.bones, joints, motion, constraints });
  // θ: the largest |value| over hem1_ctl's rotate keys and their Bézier control values — the hull bound (module header).
  const hullTheta = (m: MotionSpec, bone: string): number => {
    const t = m.animations.idle.tracks.find((x) => x.bone === bone && x.property === 'rotate');
    return t === undefined ? 0 : Math.max(...t.keys.flatMap((k) => [...k.v, ...(k.curve === undefined ? [] : [k.curve[1], k.curve[3]])]).map(Math.abs));
  };
  const theta = hullTheta(fixtureRig.motion, 'hem1_ctl');
  const eHand = 2 * Math.sin((theta * Math.PI) / 360);

  // MO65 — the loader.
  const load = (residual: unknown): PartsError | null => refusals(() => parseConfig(withResidual(residual)));
  const ok65 = [load({ maxResidual: 1 }), load({ maxResidual: 0 })];
  const absent65 = ((s) => (s !== undefined && 'auto' in s ? s.auto.motion : undefined))(parseConfig(autoRigConfig()).meshes.cloth);
  const e65 = {
    negative: load({ maxResidual: -1 }),
    text: load({ maxResidual: 'one' }),
    missing: load({}),
    extra: load({ maxResidual: 1, envelope: {} }),
    notObject: load(1),
  };
  say(
    'MO65_THE_RESIDUAL_FIELD_LOADS_AND_EACH_BAD_FIELD_IS_REFUSED_BY_NAME_AND_ABSENT_IT_REACHES_NOTHING',
    ok65.every((e) => e === null) &&
      absent65 !== undefined &&
      !('residual' in absent65) &&
      has(e65.negative, 'CONFIG_FIELD_TYPE', `${AT}.motion.residual.maxResidual`) &&
      has(e65.text, 'CONFIG_FIELD_TYPE', `${AT}.motion.residual.maxResidual`) &&
      has(e65.missing, 'CONFIG_FIELD_PRESENT', `${AT}.motion.residual.maxResidual`) &&
      has(e65.extra, 'CONFIG_KEY_KNOWN', `${AT}.motion.residual.envelope`) &&
      has(e65.notObject, 'CONFIG_FIELD_TYPE', `${AT}.motion.residual`, 'an object is required'),
    `ok: ${ok65.map(lines).join(' | ')}; absent -> motion keys ${absent65 === undefined ? 'none' : Object.keys(absent65).join(',')}; ${Object.entries(e65).map(([k, e]) => `${k}: ${lines(e).slice(0, 160)}`).join(' | ')}`,
    'the bound is the author\'s number, drawing px, 0 or more — never defaulted; the envelope is derived, so an author cannot write one',
  );

  // MO66 — the envelope by hand: one rotating bone below the reference, e = 2 sin(θ/2), pivot the joint less the
  // part's origin, translation 0 (the control and its link share an origin; the link is not keyed). The stage's row
  // carries exactly that; the same derivation with the origin not subtracted is seen, and a scale key on `body` (above
  // the reference) multiplies `linear` by S = its largest scale, by hand.
  const unit66 = deriveEnvelope(basis(), 'hem0', ['hem0', 'hem1'], origin);
  const env66 = 'envelope' in unit66 ? unit66.envelope : null;
  const geo66 = reductionOf(withResidual({ maxResidual: 1 }));
  const sent66 = geo66.row?.skinning_residual?.envelope ?? null;
  const shifted = deriveEnvelope(basis(), 'hem0', ['hem0', 'hem1'], [0, 0]);
  const scaled = reductionOf(withResidual({ maxResidual: 1 }, (c) => (c.motion as { tracks: unknown[] }).tracks.push({ bone: 'body', prop: 'scalex', amp: 0.1, period: 4, phase: 0, base: 1 })));
  const scaledMotion = buildRig(parseConfig(withResidual({ maxResidual: 1 }, (c) => (c.motion as { tracks: unknown[] }).tracks.push({ bone: 'body', prop: 'scalex', amp: 0.1, period: 4, phase: 0, base: 1 }))), rigParts(), rigImages()).motion;
  const bodyScale = ((t) => (t === undefined ? 1 : Math.max(...t.keys.flatMap((k) => [...k.v, ...(k.curve === undefined ? [] : [k.curve[1], k.curve[3]])]))))(scaledMotion.animations.idle.tracks.find((x) => x.bone === 'body' && x.property === 'scalex'));
  const scaledLinear = scaled.row?.skinning_residual?.envelope?.[0]?.linear ?? NaN;
  const handEntry = { bone: 'hem1', linear: eHand, pivot: [22 - origin[0], 14 - origin[1]], translation: 0 };
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-12;
  say(
    'MO66_THE_ENVELOPE_BY_HAND_ONE_ROTATING_BONE_E_IS_2_SIN_THETA_OVER_2_AT_ITS_JOINT_AND_THE_STAGE_SENDS_EXACTLY_THAT',
    theta >= 2 &&
      env66 !== null &&
      env66.reference === 'hem0' &&
      env66.bones.length === 1 &&
      env66.bones[0].bone === 'hem1' &&
      near(env66.bones[0].linear, eHand) &&
      env66.bones[0].pivot.join() === handEntry.pivot.join() &&
      env66.bones[0].translation === 0 &&
      JSON.stringify(sent66) === JSON.stringify(env66.bones) &&
      JSON.stringify(skinningOf(geo66.input)?.envelope) === JSON.stringify(env66) &&
      'envelope' in shifted &&
      shifted.envelope.bones[0].pivot.join() !== handEntry.pivot.join() &&
      bodyScale > 1 &&
      near(scaledLinear, bodyScale * eHand),
    `θ ${theta}° (hem1_ctl's keys and handles); by hand ${JSON.stringify(handEntry)}; derived ${JSON.stringify(env66)}; the stage sent ${JSON.stringify(skinningOf(geo66.input)?.envelope)}; origin not subtracted -> ${'envelope' in shifted ? JSON.stringify(shifted.envelope.bones[0].pivot) : 'stopped'}; body scalex up to ${bodyScale}: linear ${scaledLinear} against ${bodyScale} x ${eHand}`,
    'Q3/Q4: rig-c\'s one definition of linear, over ranges read off the idle this package writes, with the slot\'s bone as reference; exact on a one-bone chain (rig-c MQ133), so the hand value is the value',
  );

  // MO67 — every stop by name, one derivation each: a physics-driven bone handed to rig-c with its source and refused by
  // rig-c (SKINNING_RANGE_UNSUPPORTED, its words), a shear key, a bone not below the reference, a slider.
  const physics = deriveEnvelope(basis(fixtureRig.motion, [{ name: 'sway', type: 'physics', bone: 'hem1', rotate: 1 }]), 'hem0', ['hem0', 'hem1'], origin);
  const shearMotion: MotionSpec = { ...fixtureRig.motion, animations: { idle: { ...fixtureRig.motion.animations.idle, tracks: [...fixtureRig.motion.animations.idle.tracks, { bone: 'hem1', property: 'shearx', keys: [{ t: 0, v: [0] }, { t: 1, v: [3] }] }] } } };
  const shear = deriveEnvelope(basis(shearMotion), 'hem0', ['hem0', 'hem1'], origin);
  const above = deriveEnvelope(basis(), 'hem1', ['hem0', 'hem1'], origin);
  const slider = deriveEnvelope(basis(fixtureRig.motion, [{ name: 'slide', type: 'slider', animation: 'idle', bone: 'body' }]), 'hem0', ['hem0', 'hem1'], origin);
  const stopOf = (d: EnvelopeDerivation, code: string, ...words: string[]): boolean => 'stops' in d && d.stops.some((s) => s.code === code && words.every((w) => `${s.bone} ${s.detail}`.includes(w)));
  say(
    'MO67_EACH_BONE_WITHOUT_A_DECLARED_RANGE_STOPS_THE_ENVELOPE_BY_NAME_RIG_C_REFUSING_THE_PHYSICS_ONE_IN_ITS_OWN_WORDS',
    'envelope' in unit66 &&
      stopOf(physics, 'SKINNING_RANGE_UNSUPPORTED', 'hem1', '"physics"') &&
      stopOf(shear, 'ENVELOPE_SHEAR_KEYED', 'hem1', 'shearx') &&
      stopOf(above, 'ENVELOPE_BONE_NOT_BELOW_REFERENCE', 'hem0', 'hem1') &&
      stopOf(slider, 'ENVELOPE_SLIDER_UNREAD', 'slide'),
    [physics, shear, above, slider].map((d) => ('stops' in d ? d.stops.map((s) => `${s.bone} ${s.code}: ${s.detail.slice(0, 140)}`).join('; ') : 'an envelope')).join(' || '),
    'Q3: a range not declared by keys is not certified, and rig-c exposes no physics range off a posed walk, so none is invented; the refusal is rig-c\'s where rig-c owns it',
  );

  // MO68 — a refused bone at the stage: the residual is not measurable naming it, the veto is not applied (no
  // targets.skinning reaches rig-c, its echo absent), and the comparison decides alone — the rig the same rig, and the
  // verdict the same verdict, as the config without the field.
  const sway = (c: Record<string, unknown>): void => void (c.constraints = [{ name: 'sway', type: 'physics', bone: 'hem1', rotate: 1 }]);
  const phyOff = motionStage(join(root, 'res-phy-off'), autoRigConfig((c) => sway(c)));
  const phyOn = motionStage(join(root, 'res-phy-on'), withResidual({ maxResidual: 1 }, (c) => sway(c)));
  const phyRow = auto(phyOn.rows[0]);
  const phyEcho = (phyRow?.quality_report as { effective?: { targets?: Record<string, unknown> } } | undefined)?.effective?.targets;
  say(
    'MO68_A_REFUSED_BONE_LEAVES_THE_RESIDUAL_NOT_MEASURABLE_NAMING_IT_THE_VETO_UNAPPLIED_AND_THE_COMPARISON_DECIDING',
    phyOff.e === null &&
      phyOn.e === null &&
      phyRow?.skinning_residual?.sent === false &&
      phyRow.skinning_residual.measured === null &&
      phyRow.skinning_residual.stops.some((s) => s.code === 'SKINNING_RANGE_UNSUPPORTED' && s.detail.includes('hem1')) &&
      phyEcho !== undefined &&
      !('skinning' in phyEcho) &&
      typeof phyRow.deformation !== 'string' &&
      phyRow.deformation.verdict === 'pass' &&
      text(phyOn, 'rig.json') === text(phyOff, 'rig.json') &&
      clothLine(phyOn).includes('; residual not measurable: hem1 SKINNING_RANGE_UNSUPPORTED (veto not applied; the motion comparison decides)'),
    `without the field: ${lines(phyOff.e)}; with it: ${lines(phyOn.e)}; row ${JSON.stringify(phyRow?.skinning_residual?.stops.map((s) => `${s.bone} ${s.code}`))}; echo keys ${phyEcho === undefined ? 'none' : Object.keys(phyEcho).join(',')}; rig.json same: ${text(phyOn, 'rig.json') === text(phyOff, 'rig.json')}; ${clothLine(phyOn).trim().slice(-260)}`,
    'the brief: a bone rig-c refuses makes the residual not measurable for that part — no number invented, the veto not applied, and the part accepted or refused by the comparison alone',
  );

  // MO69 — the row present with the bound: the written mesh's own MQ_SKINNING_RESIDUAL, declared, passing, with its worst
  // sample, rig-c's echo of what was sent, and the line saying it is not the motion verdict; a report without the row is
  // read as absent, never as a pass.
  const r1 = motionStage(join(root, 'res-one'), withResidual({ maxResidual: 1 }));
  const row1 = auto(r1.rows[0]);
  const m1 = row1?.skinning_residual?.measured ?? null;
  const q1 = row1?.quality_report as { effective?: { targets?: { skinning?: { maxResidual?: number } } }; candidates?: Array<{ geometry?: { rows?: Array<{ code: string; bound: { op: string; value: number } | null; state: string }> } }> } | undefined;
  const qRow = q1?.candidates?.[0]?.geometry?.rows?.find((r) => r.code === 'MQ_SKINNING_RESIDUAL');
  const geoRep = geo66.input === null ? null : runReduction(AT, geo66.input);
  const stripped = geoRep === null || 'code' in geoRep ? null : { ...geoRep.report, candidates: geoRep.report.candidates.map((c) => ({ ...c, geometry: c.geometry === null ? null : { ...c.geometry, rows: c.geometry.rows.filter((r) => r.code !== 'MQ_SKINNING_RESIDUAL') } })) };
  const absentRow = stripped === null || !('envelope' in unit66) ? null : residualRow(1, 'hem0', unit66, stripped as MeshQualityReport);
  say(
    'MO69_THE_WRITTEN_MESH_CARRIES_MQ_SKINNING_RESIDUAL_DECLARED_WITH_THE_BOUND_AND_THE_LINE_SAYS_IT_IS_NOT_THE_MOTION_VERDICT',
    r1.e === null &&
      row1?.skinning_residual?.sent === true &&
      row1.skinning_residual.rule === RESIDUAL_RULE &&
      RESIDUAL_RULE.includes('not the motion verdict') &&
      m1 !== null &&
      m1.state === 'pass' &&
      m1.bound?.op === '<=' &&
      m1.bound.value === 1 &&
      m1.value !== null &&
      m1.value <= 1 &&
      m1.worst !== null &&
      (m1.samples ?? 0) > 0 &&
      qRow?.state === 'pass' &&
      qRow.bound?.value === 1 &&
      q1?.effective?.targets?.skinning?.maxResidual === 1 &&
      typeof row1.deformation !== 'string' &&
      row1.deformation.verdict === 'pass' &&
      clothLine(r1).includes(`; residual ${m1.value} <= 1 (a pose-free bound, not the motion verdict)`) &&
      absentRow?.measured?.state === 'absent',
    `${lines(r1.e)}; row ${JSON.stringify(m1)}; the report's row ${qRow?.state} ${JSON.stringify(qRow?.bound)}; echo ${JSON.stringify(q1?.effective?.targets?.skinning?.maxResidual)}; ${clothLine(r1).trim().slice(-200)}; a report without the row -> ${absentRow?.measured?.state}`,
    'the brief (3b): the final mesh\'s measurement carries MQ_SKINNING_RESIDUAL as a declared row with the bound — rig-c\'s own row, read, never computed here',
  );

  // MO70 — a planted bound vetoes: half the residual of the reduction the veto does not touch (measured, declared
  // absent: maxResidual null) is a bound that reduction's own result breaks, so the veto refuses at least one step
  // (tools/veto_tally.ts); the same input without the field, and with the bound declared absent, refuses none.
  const geoInput = geo66.input;
  const sk1 = skinningOf(geoInput);
  const free = geoInput === null || sk1 === null ? null : runReduction(AT, { ...geoInput, targets: { ...geoInput.targets, skinning: { ...sk1, maxResidual: null } } });
  const v0 = free === null || 'code' in free ? null : (rowCode(free.report, 'MQ_SKINNING_RESIDUAL')?.value ?? null);
  const half = v0 === null ? null : v0 / 2;
  const tight = half === null ? null : reductionOf(withResidual({ maxResidual: half }));
  const tally = tight?.input === null || tight === null ? null : vetoTally(tight.input);
  const without = (i: MeshReductionInput | null): MeshReductionInput | null => {
    if (i === null) return null;
    const targets = { ...i.targets };
    delete targets.skinning;
    return { ...i, targets };
  };
  const plain = without(tight?.input ?? null);
  const tallyOff = plain === null ? null : vetoTally(plain);
  const tallyNull = free === null || geoInput === null || sk1 === null ? null : vetoTally({ ...geoInput, targets: { ...geoInput.targets, skinning: { ...sk1, maxResidual: null } } });
  const vetoes = (t: VetoTally | { refused: string } | null): number => (t === null || 'refused' in t ? -1 : t.removals + t.runs);
  say(
    'MO70_A_PLANTED_BOUND_UNDER_THE_UNVETOED_RESULTS_RESIDUAL_VETOES_AT_LEAST_ONE_STEP_AND_NONE_WITHOUT_THE_FIELD',
    v0 !== null && v0 > 0 && vetoes(tally) >= 1 && vetoes(tallyOff) === 0 && vetoes(tallyNull) === 0 && tally !== null && !('refused' in tally) && tally.first !== null && tally.first.refusal.startsWith(`MQ_SKINNING_RESIDUAL: `) && tally.first.refusal.endsWith(`against <= ${half}`),
    `the unvetoed result reads ${v0}; bound ${half}; vetoed ${JSON.stringify(tally)}; without the field ${JSON.stringify(tallyOff)}; declared absent ${JSON.stringify(tallyNull)}`,
    'the brief: a planted residual over the bound vetoes a removal (count >= 1) — rig-c 2.31.0 refuses it by name; its report does not count vetoes, so the observer counts them over the very call',
  );

  // MO71 — the replay under the veto is byte-exact: every replayed step k keeps rig-c's promise (replayVerdict: its
  // acceptedAt the full run's first k, the termination and the step) and its mesh is, byte for byte, the mesh a budget cut
  // at the k-th operation's attempt ends on — an independent path to the same state; replaying N is the full result. A
  // replay with the veto dropped is a different trajectory, and replayVerdict refuses it by name.
  const tin = tight?.input ?? null;
  const full71 = tin === null ? null : runReduction(AT, tin);
  const acc71 = full71 === null || 'code' in full71 ? [] : (full71.report.candidates[0]?.changes?.acceptedAt ?? []);
  const N71 = acc71.length;
  const meshText = (r: ReductionResult | null): string => (r === null || 'code' in r ? 'refused' : JSON.stringify(r.mesh));
  const checks71 = Array.from({ length: N71 }, (_, i) => i + 1).map((k) => {
    const rep = tin === null ? null : runReduction(AT, { ...tin, stopAfterAccepted: k });
    const cut = tin === null ? null : runReduction(AT, { ...tin, budget: { maxCandidates: acc71[k - 1].step } });
    const v = rep === null || 'code' in rep ? null : replayVerdict(AT, k, acc71, rep);
    return { k, promise: v !== null && v.accepted, same: meshText(rep) === meshText(cut) && meshText(rep) !== 'refused', last: k === N71 ? meshText(rep) === meshText(full71) : true };
  });
  const dropped71 = plain === null ? [] : Array.from({ length: N71 }, (_, i) => i + 1).map((k) => {
    const rep = runReduction(AT, { ...plain, stopAfterAccepted: k });
    return 'code' in rep ? null : replayVerdict(AT, k, acc71, rep);
  });
  say(
    'MO71_UNDER_THE_VETO_EVERY_REPLAYED_STEP_KEEPS_THE_PROMISE_AND_IS_BYTE_EXACT_AGAINST_A_BUDGET_CUT_AT_ITS_ATTEMPT',
    N71 > 1 && checks71.every((c) => c.promise && c.same && c.last) && dropped71.some((v) => v !== null && !v.accepted && v.problem.code === 'AUTO_MESH_TERMINATION'),
    `N ${N71}; ${checks71.map((c) => `${c.k}:${c.promise ? 'P' : 'x'}${c.same ? '=' : '!'}${c.last ? '' : 'L'}`).join(' ')}; veto dropped -> ${dropped71.map((v) => (v === null ? 'refused' : v.accepted ? 'kept' : v.problem.code)).join(',')}`,
    'the brief\'s STOP: the replay must stay byte-exact under the veto (rig-c 2.31.0: acceptedAt records accepted operations only); a refused trial leaves the working mesh and the carried state as they were',
  );

  // MO72 — never replaces: a candidate whose residual passes is refused when the comparison refuses it (a candidate hull
  // vertex moved 5 world units in every candidate build, MO02's plant), and nothing is written.
  const moved72 = motionStage(join(root, 'res-moved'), withResidual({ maxResidual: 1 }), (_call, doc, reference) => {
    if (reference) return;
    for (const b of clothOf(doc).vertices.bindings[0]) b.x += 5;
  });
  say(
    'MO72_A_CANDIDATE_WHOSE_RESIDUAL_PASSES_AND_WHOSE_MOTION_FAILS_IS_REFUSED_AND_NOTHING_IS_WRITTEN',
    geo66.row?.skinning_residual?.measured?.state === 'pass' && has(moved72.e, 'AUTO_MESH_MOTION', AT, 'MQ_LOCAL_DEFORMATION fail') && !existsSync(moved72.out) && r1.e === null,
    `the residual of the candidate: ${geo66.row?.skinning_residual?.measured?.state} ${geo66.row?.skinning_residual?.measured?.value}; planted motion -> ${lines(moved72.e).slice(0, 400)}; unplanted -> ${lines(r1.e)}`,
    'the brief (3c): the residual is a pose-free bound, not the motion verdict — a residual pass never writes a part the comparison refuses (rig-c MQ119: a candidate within the residual can still fold)',
  );

  // MO73 — absent = bytes identical: without the field no targets.skinning is built, the input's key is the one
  // withSkinning leaves untouched, and the row and line carry nothing new; the field at a bound no step meets writes the
  // same rig and a different report (the plant that shows the comparison would see a difference).
  const posRow = auto(pos.rows[0]) as unknown as Record<string, unknown> | undefined;
  const offInput = reductionOf(autoRigConfig()).input;
  say(
    'MO73_WITHOUT_THE_FIELD_NOTHING_IS_SENT_AND_THE_ROW_AND_LINE_ARE_AS_BEFORE_WITH_IT_THE_REPORT_DIFFERS',
    offInput !== null &&
      !('skinning' in offInput.targets) &&
      reductionKey(withSkinning(offInput, null, undefined)) === reductionKey(offInput) &&
      reductionKey(withSkinning(offInput, unit66, undefined)) === reductionKey(offInput) &&
      posRow !== undefined &&
      !('skinning_residual' in posRow) &&
      !clothLine(pos).includes('; residual') &&
      text(r1, 'rig.json') === text(pos, 'rig.json') &&
      text(r1, 'mesh_report.json') !== text(pos, 'mesh_report.json'),
    `targets keys without the field: ${offInput === null ? 'none' : Object.keys(offInput.targets).join(',')}; row keys ${posRow === undefined ? 'none' : Object.keys(posRow).join(',')}; with the field at 1 (nothing vetoed): rig.json same ${text(r1, 'rig.json') === text(pos, 'rig.json')}, mesh_report.json differs ${text(r1, 'mesh_report.json') !== text(pos, 'mesh_report.json')}`,
    'existing inputs behave as before; the byte comparison against main over the three example builds is the pull request\'s table',
  );

  // MO74 — two runs with the field write the same bytes and print the same lines.
  const r1b = motionStage(join(root, 'res-one-again'), withResidual({ maxResidual: 1 }));
  const logOf = (r: MotionStageRun): string => r.log.join('\n').split(r.out).join('');
  say(
    'MO74_TWO_RUNS_WITH_THE_RESIDUAL_WRITE_THE_SAME_BYTES_AND_PRINT_THE_SAME_LINES',
    r1.e === null && text(r1, 'rig.json') === text(r1b, 'rig.json') && text(r1, 'mesh_report.json') === text(r1b, 'mesh_report.json') && logOf(r1) === logOf(r1b) && logOf(r1) !== '',
    `rig.json ${text(r1, 'rig.json') === text(r1b, 'rig.json')}, mesh_report.json ${text(r1, 'mesh_report.json') === text(r1b, 'mesh_report.json')}, log ${logOf(r1) === logOf(r1b)}`,
    'determinism is a contract',
  );

  // MO75 — the veto holds what the row says: the written mesh under the planted bound, measured again by rig-c's
  // measurement against the original source (an independent call), reads the row's value, within the bound; the
  // reduction the veto does not touch, measured the same way, reads over it.
  const measureAgainst = (mesh: ReducedMesh | null, i: MeshReductionInput | null, maxResidual: number): number | null => {
    const sk = skinningOf(i);
    if (mesh === null || i === null || sk === null) return null;
    const rep = measureMeshQuality({
      id: 'again',
      attachment: i.attachment,
      art: i.art,
      source: { points: mesh.points.map(([x, y]) => [x, y] as [number, number]), uvs: [...mesh.uvs], triangles: [...mesh.triangles], hull: mesh.hull, weights: mesh.weights === null ? null : mesh.weights.map((l) => l.map((e) => ({ bone: e.bone, weight: e.weight }))) },
      targets: { artFit: null, maxBoundaryDeviation: null, regions: [] },
      referenceHull: null,
      minArtSamples: i.minArtSamples,
      regionArtSamples: [],
      protect: null,
      influences: i.influences,
      boneOrder: i.boneOrder,
      preset: null,
      skinning: { source: { id: 'source', mesh: i.source }, envelope: sk.envelope, maxResidual, deform: [] },
    });
    return rowCode(rep, 'MQ_SKINNING_RESIDUAL')?.value ?? null;
  };
  const written75 = tight?.row?.skinning_residual?.measured?.value ?? null;
  const again75 = half === null || full71 === null || 'code' in full71 ? null : measureAgainst(full71.mesh, tin, half);
  const free75 = half === null || free === null || 'code' in free ? null : measureAgainst(free.mesh, tin, half);
  say(
    'MO75_THE_WRITTEN_MESH_MEASURED_AGAIN_READS_THE_ROWS_VALUE_WITHIN_THE_BOUND_AND_THE_UNVETOED_RESULT_READS_OVER_IT',
    half !== null && written75 !== null && again75 !== null && Math.abs(again75 - written75) <= 1e-6 && written75 <= half && free75 !== null && free75 > half,
    `bound ${half}; the row ${written75}; measured again ${again75}; the unvetoed result ${free75}`,
    'rig-c 2.31.0 holds every step to the residual against the call\'s own source (accumulated error, MQ136); this reads the same quantity by the measurement half, not by the reducer',
  );

  // MO76 — the row and the clause by hand: empty without the field, the not-measurable clause names each stop, a
  // passing reading prints its bound's operator and a failing one prints `>`.
  const passRow: ResidualRow = { rule: RESIDUAL_RULE, max_residual: 1, sent: true, reference: 'hem0', envelope: [], stops: [], measured: { state: 'pass', value: 0.5, bound: { op: '<=', value: 1 }, worst: null, samples: 1, reason: null } };
  const failRow: ResidualRow = { ...passRow, measured: { state: 'fail', value: 1.5, bound: { op: '<=', value: 1 }, worst: null, samples: 1, reason: null } };
  const stopRow: ResidualRow = { ...passRow, sent: false, envelope: null, measured: null, stops: [{ bone: 'a', code: 'X', detail: '' }, { bone: 'b', code: 'Y', detail: '' }] };
  say(
    'MO76_THE_CLAUSE_IS_EMPTY_WITHOUT_THE_FIELD_NAMES_EACH_STOP_AND_TURNS_ITS_OPERATOR_ON_A_FAIL',
    residualClause(undefined) === '' &&
      residualClause(passRow) === '; residual 0.5 <= 1 (a pose-free bound, not the motion verdict)' &&
      residualClause(failRow) === '; residual 1.5 > 1 (a pose-free bound, not the motion verdict)' &&
      residualClause(stopRow) === '; residual not measurable: a X, b Y (veto not applied; the motion comparison decides)',
    [undefined, passRow, failRow, stopRow].map((r) => JSON.stringify(residualClause(r))).join(' | '),
    'the line is the UI: an agent reading it learns the reading, its bound, and that it is not the motion verdict, or which bone left it unmeasured',
  );

  // MO77 (issue #311) — the motion survey's switched config (tools/auto_motion_survey.ts writeSwitchedConfig, which
  // tools/auto_boundary_survey.ts writes through too) loads beside the file its motion.animations_from names, on every
  // tracked example whose config names one; the planted config written alone, as the survey wrote it before, is refused
  // by the loader with CONFIG_FILE_PRESENT on that field. Read off the tracked configs, so no fetched input is needed.
  const input77 = validationInput(ROOT);
  const keys77 = input77 === null ? [] : ['validation'];
  const named77 = keys77.filter((_k) => {
    const m = (JSON.parse(readFileSync(join(input77 as string, 'config.json'), 'utf8')) as { motion?: { animations_from?: unknown } }).motion;
    return typeof m?.animations_from === 'string';
  });
  const runs77 = named77.map((k) => {
    const raw = JSON.parse(readFileSync(join(input77 as string, 'config.json'), 'utf8')) as { motion: { animations_from: string } };
    const from = raw.motion.animations_from;
    const at = writeSwitchedConfig(k, raw, join(root, 'mo77', k, 'carried'), undefined, input77 as string);
    let carried: string;
    try {
      loadConfig(at);
      carried = readFileSync(join(dirname(at), from), 'utf8') === readFileSync(join(input77 as string, from), 'utf8') && readFileSync(at, 'utf8') === JSON.stringify(raw, null, 1) ? 'loads' : 'loads, but a carried byte differs';
    } catch (err) {
      if (!(err instanceof PartsError)) throw err;
      carried = lines(err);
    }
    const alone = join(root, 'mo77', k, 'alone');
    mkdirSync(alone, { recursive: true });
    writeFileSync(join(alone, 'config.json'), JSON.stringify(raw, null, 1));
    let planted: PartsError | null = null;
    try {
      loadConfig(join(alone, 'config.json'));
    } catch (err) {
      if (!(err instanceof PartsError)) throw err;
      planted = err;
    }
    return { k, from, carried, planted };
  });
  say(
    'MO77_THE_SURVEYS_SWITCHED_CONFIG_CARRIES_THE_FILE_ITS_ANIMATIONS_FROM_NAMES_AND_ONE_WRITTEN_ALONE_IS_REFUSED',
    named77.includes('validation') &&
      runs77.every((r) => r.carried === 'loads' && r.planted !== null && r.planted.problems.some((p) => p.code === 'CONFIG_FILE_PRESENT' && p.object === 'config.motion.animations_from')),
    runs77.map((r) => `${r.k} (${r.from}): carried ${r.carried}; alone ${r.planted === null ? 'NOT refused' : r.planted.problems.map((p) => `${p.code} ${p.object}`).join(', ')}`).join(' | ') || `no tracked example names motion.animations_from (examples: ${keys77.join(', ')})`,
    'issue #311: motion.animations_from resolves against the config\'s own directory (issue #183), so a survey that writes a switched config into a temporary directory carries the file beside it; written alone it refused reference-sample, and a broken instrument is found on the day it is needed',
  );

  // MO118 (issue #165 Stage B item 2, at the rig stage) — the slot's bone the weights do not bind, its bound bones in a
  // sibling subtree. The fixture's cloth hung on `eye` (root > body > eye) by a first segment far below the art
  // (y 39, at least 19 px from every source vertex, where hem's segments are within 8) and capped at two influences, so
  // every vertex keeps hem0 and hem1 and none keeps eye. The reference is the LCA of eye, hem0 and hem1: body. By hand
  // through rig-c's definition (EV02's), e = 2 sin(θ/2) with θ the hull of each control's rotate keys, the links unkeyed
  // and each control at its link's joint: hem0 — chain hem0_ctl > hem0, ε e0, pivot (14, 14) less the origin (6, 6),
  // τ 0; hem1 — chain hem0_ctl > hem0 > hem1_ctl > hem1, ε (1 + e0)(1 + e1) − 1, pivot (16, 8), τ e0 · 8 (hem0_ctl
  // turns hem1's joint, 8 px away). rig-c takes it (the reduction runs, MQ_SKINNING_RESIDUAL read), and the row says
  // so: reference body, the common-ancestor rule, no stop. Planted: the slot's bone handed in anyway (the Stage A
  // tool's rule) — rig-c ends the reduction invalid-input, SKINNING_BONE_UNKNOWN naming eye.
  const sibling = (c: Record<string, unknown>, a: Record<string, unknown>): void => {
    (c.meshes as Record<string, Record<string, unknown>>).cloth.segments = [['eye', [17, 39], [18, 39]], 'hem'];
    (a.influences as Record<string, unknown>).maxInfluences = 2;
  };
  const sib05 = reductionOf(withResidual({ maxResidual: 1 }, sibling));
  const sibRig = buildRig(parseConfig(withResidual({ maxResidual: 1 }, sibling)), rigParts(), rigImages());
  const sibRow = sib05.row?.skinning_residual;
  const sibSent = skinningOf(sib05.input);
  const sibBound = [...new Set((sib05.input?.source.weights ?? []).flatMap((v) => v.map((e) => e.bone)))].sort();
  const e0 = 2 * Math.sin((hullTheta(sibRig.motion, 'hem0_ctl') * Math.PI) / 360);
  const e1 = 2 * Math.sin((hullTheta(sibRig.motion, 'hem1_ctl') * Math.PI) / 360);
  const hand05: Array<[string, number, [number, number], number]> = [
    ['hem0', e0, [14 - origin[0], 14 - origin[1]], 0],
    ['hem1', (1 + e0) * (1 + e1) - 1, [22 - origin[0], 14 - origin[1]], e0 * 8],
  ];
  const sentBones = sibSent?.envelope.bones ?? [];
  // The plant: the envelope sent, with the slot's bone appended as one more entry (no motion: linear 0, translation 0,
  // its joint (17, 28) less the origin) — a bone neither mesh binds.
  const handed05: EnvelopeDerivation | null = sibSent === null ? null : { envelope: { reference: 'body', bones: [...sentBones, { bone: 'eye', linear: 0, pivot: [17 - origin[0], 28 - origin[1]], translation: 0 }] } };
  const refused05 = sib05.input === null || handed05 === null ? null : runReduction(AT, withSkinning(sib05.input, handed05, 1));
  // rig-c does not throw on it: the reduction ends `invalid-input` with the code, and returns no mesh.
  const plantEnd05 = refused05 === null || 'code' in refused05 ? null : (refused05.report.termination as { reason: string; code?: string; detail?: string });
  say(
    'MO118_AT_THE_STAGE_AN_UNBOUND_SLOT_BONE_IS_NOT_SENT_THE_SIBLING_BONES_GO_AGAINST_THE_LCA_RIG_C_TAKES_IT_AND_THE_ROW_SAYS_SO',
    sib05.row !== undefined &&
      sibBound.join() === 'hem0,hem1' &&
      e0 > 0 &&
      e1 > 0 &&
      sibSent !== null &&
      sibSent.envelope.reference === 'body' &&
      sentBones.length === 2 &&
      hand05.every(([bone, eps, pivot, tau], i) => sentBones[i].bone === bone && near(sentBones[i].linear, eps) && sentBones[i].pivot[0] === pivot[0] && sentBones[i].pivot[1] === pivot[1] && near(sentBones[i].translation, tau)) &&
      sibRow !== undefined &&
      sibRow.sent &&
      sibRow.reference === 'body' &&
      sibRow.rule === RESIDUAL_RULE_COMMON_ANCESTOR &&
      sibRow.stops.length === 0 &&
      JSON.stringify(sibRow.envelope) === JSON.stringify(sentBones) &&
      sibRow.measured !== null &&
      sibRow.measured.value !== null &&
      plantEnd05 !== null &&
      plantEnd05.reason === 'invalid-input' &&
      plantEnd05.code === 'SKINNING_BONE_UNKNOWN' &&
      (plantEnd05.detail ?? '').includes('"eye"'),
    `bound ${sibBound.join(', ')}; e0 ${e0}, e1 ${e1}; by hand ${JSON.stringify(hand05)}; sent ${JSON.stringify(sibSent?.envelope)}; row reference ${sibRow?.reference}, sent ${sibRow?.sent}, stops ${JSON.stringify(sibRow?.stops)}, measured ${JSON.stringify(sibRow?.measured?.value)} ${sibRow?.measured?.state}; planted the slot's bone handed in -> ${refused05 === null ? 'no input' : 'code' in refused05 ? refused05.detail.slice(0, 220) : `rig-c ended ${JSON.stringify(refused05.report.termination).slice(0, 400)}`}`,
    "HQ's Stage B item 2: no public part has an unbound slot's bone, so the fixture is the evidence that the rule sends the envelope rig-c's contract accepts — every bone either mesh binds and no other",
  );

  // MO119 (issue #165 Stage B item 1, at the rig stage) — where the LCA is the slot's bone (this fixture: hem0 binds with
  // hem1 below it) the stage sends what the pre-#165 call derives and writes the row it always wrote: slotEnvelope ==
  // deriveEnvelope(basis, hem0, …), the input's targets.skinning that envelope, the row's reference hem0 and its rule
  // the slot's-bone rule, byte for byte. Planted: the same row built against another reference than the slot's bone
  // carries the common-ancestor rule — so a row whose reference moved cannot keep the old words.
  const slot06 = slotEnvelope(basis(), 'hem0', ['hem0', 'hem1'], origin);
  const row06 = geo66.row?.skinning_residual;
  const moved06 = stripped === null || !('envelope' in unit66) ? null : residualRow(1, 'body', unit66, stripped as MeshQualityReport, 'hem0');
  const same06 = stripped === null || !('envelope' in unit66) ? null : residualRow(1, 'hem0', unit66, stripped as MeshQualityReport, 'hem0');
  say(
    'MO119_WHERE_THE_LCA_IS_THE_SLOT_BONE_THE_STAGE_SENDS_THE_PRE_165_ENVELOPE_AND_WRITES_THE_SLOT_BONE_RULE',
    slot06.reference === 'hem0' &&
      JSON.stringify(slot06.derivation) === JSON.stringify(unit66) &&
      JSON.stringify(skinningOf(geo66.input)?.envelope) === JSON.stringify('envelope' in unit66 ? unit66.envelope : null) &&
      row06 !== undefined &&
      row06.reference === 'hem0' &&
      row06.rule === RESIDUAL_RULE &&
      same06 !== null &&
      same06.rule === RESIDUAL_RULE &&
      JSON.stringify(same06) === JSON.stringify(absentRow) &&
      moved06 !== null &&
      moved06.rule === RESIDUAL_RULE_COMMON_ANCESTOR &&
      RESIDUAL_RULE_COMMON_ANCESTOR !== RESIDUAL_RULE,
    `slotEnvelope reference ${slot06.reference}, equal to the pre-#165 call ${JSON.stringify(slot06.derivation) === JSON.stringify(unit66)}; the stage's row reference ${row06?.reference}, rule is the slot's-bone rule ${row06?.rule === RESIDUAL_RULE}; the row with the slot named equal to the row without ${JSON.stringify(same06) === JSON.stringify(absentRow)}; planted reference body -> common-ancestor rule ${moved06?.rule === RESIDUAL_RULE_COMMON_ANCESTOR}`,
    "issue #165 Stage B: the five public parts whose LCA is the slot's bone keep their bytes; the derivation and the row's words are the two places that could move them",
  );
}
