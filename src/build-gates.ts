import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type AutoMotionCase, failingRows, idleSchedule, localRow, motionDeformation, motionDocument, motionInput, motionRowText, motionStimulus, motionVerdict, noStimulusProblem, prepareComparison, type ReplayCandidate, runComparison, runPreparedComparison, sourceSelfFailure, stimulusMotion, withStimulus } from './automotion.ts';
import { bisectAccepted, budgetProblem, type CountedProbe, gridFrameIds, maxReplays, MULTI_INTERVAL_RULE, type MultiIntervalRow, multiIntervalSearch, noMultiReductionProblem, noReductionProblem, passingIntervals, REPLAY_RULE, type ReplayProbe, type ReplayRow, selectionSchedule, untestedIntervals } from './autoreplay.ts';
import { causeLines, GATE_PROFILE, packedBuildArgs, packedBuildLabel, type PackMode, rigcRanClause, type RigcRunner } from './check.ts';
import { type CharacterConfig } from './config.ts';
import { coreCompileGuideLine, type Problem } from './errors.ts';
import { type MeshQualityReport, type MotionSchedule } from '@rig-c/core/mesh';
import { CONTROL_SUFFIX } from './motion.ts';
import { type AutoMeshReport, type MeshReport, type RigCommand, rigJsonText, type RigOutput, type RigSpec } from './rig.ts';
import { BODY_TURN_ANIM } from './turn.ts';

export interface GateRun {
  label: string;
  status: number;
  /**
   * rigc's FAIL lines, its assertion summary, the core entry's `here:` line and
   * the one SKIP this stage's own declaration causes, as it printed them — or,
   * for a run that exited non-zero with none of those, the lines
   * {@link causeLines} says name why.
   */
  lines: string[];
  /** Which rigc ran it, when the runner said ({@link RigcCall.ran}; issue #337). */
  ran?: string;
}

/**
 * `A15_IDLE_NO_MESH_BONE_KEYS`'s SKIP under `invariants.idleDrivesMeshes` —
 * the line in which rigc states what `--idle-keys direct` declared and what it
 * costs. It is the one SKIP the rig stage prints: every other SKIP is a check
 * with nothing to measure, while this one is switched off by a field this
 * stage wrote, so it is shown rather than folded into the skipped count.
 */
const DECLARED_SKIP = /^ {2}SKIP {2}A15_IDLE_NO_MESH_BONE_KEYS: declared by the rig/;

/** The core entry's line after its summary (rig-c 2.0.0 and later): which rules ran, and that the round trip did not. */
const HERE_LINE = /^ {2}\.\. {4}here: /;

function gateRun(label: string, rigc: RigcRunner, args: string[]): GateRun {
  const r = rigc(args);
  const lines = r.out.split('\n').filter((l) => /^ {2}FAIL {2}/.test(l) || /assertions: \d+ measured/.test(l) || /^rigc compile error/.test(l) || DECLARED_SKIP.test(l) || HERE_LINE.test(l));
  const failed = lines.some((l) => /^ {2}FAIL {2}/.test(l) || /^rigc compile error/.test(l));
  const quoted = r.status !== 0 && !failed ? [...lines, ...causeLines(r.out)] : lines;
  return { label, status: r.status, lines: quoted.map(coreCompileGuideLine), ...(r.ran === undefined ? {} : { ran: r.ran }) };
}

/**
 * The motion gate's reference build (issue #135): rigc's `build` under the
 * `rig-play` profile (named `spine-html` before rig-c 2.50.0) and nothing
 * else — the same gate over the compile that the candidate's build runs,
 * without `--pack`. Its model document is all the comparison reads, and it
 * differs from a packed build's only in where the atlas puts each region (its
 * `pages`), which rig-c's comparison allowlists as atlas layout; the pages a
 * reference would pack are never written anywhere, so packing them was work
 * nobody read. No render is asked of rigc by either build.
 */
export const REFERENCE_BUILD_ARGS: readonly string[] = ['--profile', GATE_PROFILE];

/** The reference build's label, as the rig stage prints it. */
export const REFERENCE_BUILD_LABEL = `build ${REFERENCE_BUILD_ARGS.join(' ')}`;

/**
 * rig-c's gate over the rig in a scratch directory: `build` under the
 * rig-play profile with `--pack --page-edges <edges> --pack-shape <shape>`, which runs the gate
 * once over the compile and once over the packed pages on disk. There is no
 * second `validate --profile spine` run: rig-play holds every rule spine
 * measures (selftest `CH09`). The files are staged exactly as `--out` will
 * receive them, so what passed is what is written. The scratch directory is
 * the caller's, and is emptied here before and after. `images` are the PNG
 * files' bytes as `--out` will receive them: the rig stage's are its rasters
 * encoded as `writePng` encodes them, `compose`'s the builds' own files.
 * `mode` null is the motion gate's reference ({@link REFERENCE_BUILD_ARGS}):
 * the same gate over the compile, nothing packed; its build directory sits
 * where a packed one would, so every relative path in its model document is
 * the candidate's.
 */
export function gateThroughRigc(
  images: ReadonlyArray<readonly [string, Uint8Array]>,
  texts: ReadonlyArray<readonly [string, string]>,
  rigc: RigcRunner,
  scratch: string,
  mode: PackMode | null,
  onGreen?: (buildDir: string) => void,
): GateRun[] {
  rmSync(scratch, { recursive: true, force: true });
  try {
    mkdirSync(join(scratch, 'images'), { recursive: true });
    for (const [file, bytes] of images) writeFileSync(join(scratch, 'images', file), bytes);
    for (const [file, text] of texts) writeFileSync(join(scratch, file), text);
    const build = join(scratch, 'build');
    const label = mode === null ? REFERENCE_BUILD_LABEL : packedBuildLabel(mode);
    const args = mode === null ? [...REFERENCE_BUILD_ARGS] : packedBuildArgs(mode);
    const runs = [gateRun(label, rigc, ['build', '--rig', join(scratch, 'rig.json'), '--motion', join(scratch, 'motion.json'), '--out', build, ...args])];
    // What the caller reads off a green build before the scratch is emptied (the motion gate's model document); nothing for a red one.
    if (onGreen !== undefined && runs.every((g) => g.status === 0)) onGreen(build);
    return runs;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * What only this package can add to rigc's refusal of a two-bone ik a control
 * splits (issue #103). Under `--idle-keys ctl` a chain link the idle keys is
 * keyed through a same-origin `<link>_ctl` parent, so a config's ik over that
 * link and the link above it names a pair whose second bone is not the
 * first's child; rig-c 2.15.0's rig-spec parser refuses it by name
 * (firejune/rigc#1205), with `("<link>_ctl" stands between)` in its sentence
 * and a remedy a config cannot follow — a config cannot name the control.
 *
 * This reads rigc's verdict and checks no rule of its own: for each control
 * the stage added, a rigc line saying that control, and only it, stands
 * between gets one sentence naming the flag on the command that ran. The ik
 * shape is rigc's to judge; a pair split by a control and by a bone the config
 * declares (`"…_ctl", "…" stand between`) gets nothing, because
 * `--idle-keys direct` would not make it a parent and its child. Should rigc
 * reword its sentence, rigc's refusal still reaches the author and only this
 * sentence is lost; the selftest holds it on the installed rigc (`RG56`).
 */
export function ctlRemedies(lines: readonly string[], controls: readonly string[], command: RigCommand): string[] {
  const out: string[] = [];
  for (const bone of controls) {
    const ctl = `${bone}${CONTROL_SUFFIX}`;
    if (!lines.some((l) => l.includes(`("${ctl}" stands between)`))) continue;
    out.push(`"${ctl}" is the control this stage keys "${bone}" through under --idle-keys ctl, and a config cannot name it: run \`${command} --idle-keys direct\`, which keys "${bone}" in place, so no control stands between "${bone}" and its parent`);
  }
  return out;
}

export const RIG_CONTOUR_BODY_TURN_WINDING = 'RIG_CONTOUR_BODY_TURN_WINDING';

/**
 * Add config context to A39's measured failure, never another winding check.
 * Match the installed core's key/span sentence and the generated body-turn's
 * actual deform address. Blended bindings can acquire a body surface role in
 * the producer, so a role absent from the authored body block is not a miss.
 * Each failure frame gets one sentence even when core repeats its gate line.
 * If core changes its wording, its original refusal still reaches the author.
 */
export function contourBodyTurnRemedies(lines: readonly string[], cfg: CharacterConfig, rig: RigOutput): string[] {
  const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const animation = rig.motion.animations[BODY_TURN_ANIM];
  if (cfg.turn?.body === undefined || !record(animation) || !Array.isArray(animation.deform)) return [];
  const number = '-?\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?';
  const triangle = `\\d+ \\[\\d+,\\d+,\\d+\\] ${number} -> ${number}px²`;
  const measured = new RegExp(`^([1-9]\\d* of [1-9]\\d* triangle\\(s\\) reverse winding — triangle ${triangle}(?:; triangle ${triangle}){0,3}(?:, and [1-9]\\d* more)?)\\. (?:The mesh has turned inside out there and draws its texture backwards|NO KEY LANDS THERE: )`);
  const keyAt = new RegExp(`^key (\\d+) \\(t=(${number})s\\): `);
  const spanAt = new RegExp(`^BETWEEN key (\\d+) \\(t=(${number})s\\) and key (\\d+) \\(t=(${number})s\\), at t=(${number})s(?: \\(a stepped segment\\)| — \\d+\\.\\d% of the way from one to the other): `);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of lines) {
    const head = /^FAIL {2}A39_DEFORM_KEEPS_TRIANGLE_WINDING: animation "body_turn"(?<frame> \(applied by slider "(?<slider>[^"\r\n]+)", not played on a track\))? deform (?<slot>[^/\s]+)\/(?<attachment>[^/\s]+) (?<detail>.+)$/.exec(line.trim())?.groups;
    if (head === undefined) continue;
    const { slot, attachment, detail } = head;
    const owners = Object.keys(cfg.meshes).filter(p => slot === p || slot.startsWith(`${p}__island`));
    const part = owners.includes(slot) ? slot : owners.length === 1 ? owners[0] : undefined;
    if (part === undefined || !('contour' in cfg.meshes[part]) || !rig.meshReport.some(row => row.part === part && 'mode' in row && row.mode === 'contour')) continue;
    const att = rig.rig.skins.default[slot]?.[attachment];
    if (!rig.rig.slots.some(s => s.name === slot) || att === undefined || !('type' in att) || att.type !== 'mesh' || att.generator !== undefined) continue;
    const timeline = animation.deform.find((d: unknown) => record(d) && (d.skin === undefined || d.skin === 'default') && d.slot === slot && d.attachment === attachment);
    if (!record(timeline) || !Array.isArray(timeline.keys)) continue;
    const keys: unknown[] = timeline.keys;
    if (head.slider !== undefined && !rig.rig.constraints?.some(c => c.type === 'slider' && c.name === head.slider && c.animation === BODY_TURN_ANIM)) continue;
    const key = keyAt.exec(detail);
    const span = key === null ? spanAt.exec(detail) : null;
    const at = key ?? span;
    if (at === null) continue;
    const hasKey = (index: string, time: string): boolean => {
      const k = keys[Number(index)];
      return record(k) && k.t === Number(time);
    };
    if (!hasKey(at[1], at[2]) || (span !== null && !hasKey(span[3], span[4]))) continue;
    const witness = measured.exec(detail.slice(at[0].length));
    if (witness === null) continue;
    const frame = `animation "${BODY_TURN_ANIM}"${head.frame ?? ''} deform ${slot}/${attachment} ${at[0].slice(0, -2)}`;
    if (seen.has(frame)) continue;
    seen.add(frame);
    const depth = rig.depthReferences?.find(d => d.part === part)?.depth.image;
    out.push(`${RIG_CONTOUR_BODY_TURN_WINDING}: part "${part}", ${frame}: ${witness[1]}; inspect meshes.${part}.contour.maxEdge, meshes.${part}.contour.margin, meshes.${part}.contour.tolerance and part "${part}" depth sheet${depth === undefined ? '' : ` "${depth}"`}; the outcome is not monotone in any field; only rerunning rigc's gate decides whether the candidate passes (see rig-parts guide ${RIG_CONTOUR_BODY_TURN_WINDING})`);
  }
  return out;
}

/** One automatic part's motion gate, as the rig stage ran it (`src/automotion.ts`). */
export interface MotionGateRun {
  part: string;
  /** The reference build through rigc's gate — null when the part was refused before anything was compiled. */
  reference: GateRun | null;
  /** rig-c's `compare` report — null when the comparison did not run or refused its input. */
  report: MeshQualityReport | null;
  /** What refuses the part; empty when it is accepted. */
  problems: Problem[];
  /** Why no comparison ran, for the mesh line; null when one ran. */
  notCompared: string | null;
  /** The reference build's model document, read off its green build; null when it was not built or is red. Nothing writes it. */
  referenceModel: string | null;
  /**
   * Only on a part with a declared stimulus (issue #196): the build of the written rig with the stimulus animations
   * added (`stimulusTexts`), the candidate the comparison reads in place of the stage's own gate build. Absent otherwise.
   */
  candidate?: GateRun;
}

/**
 * The texts a comparison build of one part stages: `texts` with `motion.json`
 * carrying the part's declared stimulus animations (`stimulusMotion`,
 * src/automotion.ts), or `texts` as given when the part declares none.
 */
export function stimulusTexts(c: AutoMotionCase, texts: ReadonlyArray<readonly [string, string]>): ReadonlyArray<readonly [string, string]> | Problem {
  if (c.stimulus === null) return texts;
  const at = texts.find(([file]) => file === 'motion.json');
  if (at === undefined) return { code: 'AUTO_MESH_MOTION_INPUT', object: `${c.object}.stimulus`, detail: 'the stage staged no motion.json to add the declared stimulus to; the comparison builds read the motion the stage writes' };
  const m = stimulusMotion(c, JSON.parse(at[1]) as Record<string, unknown>);
  if ('problem' in m) return m.problem;
  const text = rigJsonText(m.motion);
  return texts.map(([file, t]) => [file, file === 'motion.json' ? text : t] as const);
}

/** The model document a green gate build wrote, or null. */
export function modelAt(buildDir: string): string | null {
  const path = join(buildDir, RIGC_MODEL_DOCUMENT);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

/**
 * The motion gate of every automatic part (issue #126, item 3): for each, the
 * reference rig — `rig` with that part's attachment swapped for its unreduced
 * source and nothing else — through rigc's gate ({@link REFERENCE_BUILD_ARGS}:
 * the stage's `build` under rig-play, without packing, issue #135), then
 * rig-c's comparison of its `skeleton.model.json` with the candidate's
 * (`candidateModel`, the stage's own gate build). A part refused before
 * compiling (no `motion`, no stimulus) costs no build.
 */
export function motionGates(
  rig: RigOutput,
  images: ReadonlyArray<readonly [string, Uint8Array]>,
  texts: ReadonlyArray<readonly [string, string]>,
  candidateModel: string | null,
  rigc: RigcRunner,
  scratch: string,
  schedules: ReadonlyMap<string, MotionSchedule> = new Map(),
): MotionGateRun[] {
  return rig.autoMotion.map((c: AutoMotionCase): MotionGateRun => {
    const out = (over: Partial<MotionGateRun>): MotionGateRun => ({ part: c.part, reference: null, report: null, problems: [], notCompared: null, referenceModel: null, ...over });
    if (c.motion === undefined) {
      return out({
        problems: [{ code: 'CONFIG_FIELD_PRESENT', object: `${c.object}.motion`, detail: 'is absent and required; an automatic mesh is accepted only when its motion is measured and passes (issue #126 item 3)' }],
        notCompared: 'no motion bounds',
      });
    }
    const stim = motionStimulus(rig.rig.bones, rig.motion, c.boundBones, c.stimulus?.flatMap((x) => x.links) ?? []);
    if (stim.by.length === 0) return out({ problems: [noStimulusProblem(c, stim.keyed)], notCompared: 'no stimulus' });
    const staged = stimulusTexts(c, texts);
    if ('code' in staged) return out({ problems: [staged], notCompared: 'the stimulus could not be staged' });
    // issue #196: a declared stimulus is walked in both builds, so the candidate is the written rig built again with it.
    let candidate: GateRun | undefined;
    let compared = candidateModel;
    if (c.stimulus !== null && compared !== null) {
      let model: string | null = null;
      [candidate] = gateThroughRigc(images, staged, rigc, scratch, null, (dir) => {
        model = modelAt(dir);
      });
      if (candidate.status !== 0 || model === null) {
        return out({
          candidate,
          problems: [
            {
              code: 'AUTO_MESH_MOTION_INPUT',
              object: c.object,
              detail: `the candidate with the declared stimulus (the rig as written, its motion carrying the stimulus animations) ${candidate.status !== 0 ? `is refused by rigc's gate, exit ${candidate.status}${candidate.lines.length > 0 ? `: ${candidate.lines.map((l) => l.trim()).join(' | ')}` : ''}${rigcRanClause(candidate)}` : `built green and wrote no ${RIGC_MODEL_DOCUMENT}`}; a candidate that is not gated is not evidence, and nothing is built in the part's place`,
            },
          ],
          notCompared: 'the stimulus candidate build is red',
        });
      }
      compared = model;
    }
    if (compared === null) {
      return out({
        problems: [{ code: 'AUTO_MESH_MOTION_INPUT', object: c.object, detail: `the rig stage's gate build wrote no ${RIGC_MODEL_DOCUMENT}, so there is no candidate document to compare; rigc's build writes one beside every green build` }],
        notCompared: `no candidate ${RIGC_MODEL_DOCUMENT}`,
      });
    }
    const refRig = JSON.parse(rigJsonText(rig.rig)) as RigSpec;
    refRig.skins.default[c.part] = { [c.part]: c.reference };
    const refTexts = staged.map(([file, text]) => [file, file === 'rig.json' ? rigJsonText(refRig) : text] as const);
    let refModel: string | null = null;
    const [gate] = gateThroughRigc(images, refTexts, rigc, scratch, null, (dir) => {
      refModel = modelAt(dir);
    });
    const withCandidate = candidate === undefined ? {} : { candidate };
    if (gate.status !== 0 || refModel === null) {
      return out({
        ...withCandidate,
        reference: gate,
        problems: [
          {
            code: 'AUTO_MESH_MOTION_INPUT',
            object: c.object,
            detail: `the reference (the rig with "${c.part}" as its unreduced source mesh) ${gate.status !== 0 ? `is refused by rigc's gate, exit ${gate.status}${gate.lines.length > 0 ? `: ${gate.lines.map((l) => l.trim()).join(' | ')}` : ''}${rigcRanClause(gate)}` : `built green and wrote no ${RIGC_MODEL_DOCUMENT}`}; a reference that is not gated is not evidence, and nothing is built in the part's place`,
          },
        ],
        notCompared: 'the reference build is red',
      });
    }
    const ran = runComparison(c.object, motionInput(c, c.motion, refModel, compared, withStimulus(schedules.get(c.part) ?? idleSchedule(), c.stimulus)));
    if ('code' in ran) return out({ ...withCandidate, reference: gate, problems: [ran], notCompared: 'rig-c refused the input', referenceModel: refModel });
    const verdict = motionVerdict(c.object, ran);
    return out({ ...withCandidate, reference: gate, report: ran, problems: verdict === null ? [] : [verdict], referenceModel: refModel });
  });
}

function firstByPart<T extends { part: string }>(rows: readonly T[]): Map<string, T> {
  const byPart = new Map<string, T>();
  // Keep the first row, as the stage's report lookup has always done.
  for (const row of rows) if (!byPart.has(row.part)) byPart.set(row.part, row);
  return byPart;
}

/** The mesh report as written: each automatic row with the motion gate's rows in place of "unmeasured", and its `compare` document after `quality_report`. */
export function withMotion(rows: readonly MeshReport[], runs: readonly MotionGateRun[], cases: readonly AutoMotionCase[], replays: ReadonlyMap<string, ReplayRow | MultiIntervalRow> = new Map()): MeshReport[] {
  let runsByPart: Map<string, MotionGateRun> | undefined;
  let casesByPart: Map<string, AutoMotionCase> | undefined;
  return rows.map((m) => {
    if (!('mode' in m) || m.mode !== 'auto') return m;
    const run = (runsByPart ??= firstByPart(runs)).get(m.part);
    const c = (casesByPart ??= firstByPart(cases)).get(m.part);
    if (run === undefined || run.report === null || c === undefined || c.motion === undefined) return m;
    const replay = replays.get(m.part);
    if (replay === undefined) {
      const row: AutoMeshReport = { ...m, deformation: motionDeformation(c.motion, run.report), motion_report: motionDocument(run.report) };
      return row;
    }
    // A replayed part's row carries `replay` just before `deformation`; every other key keeps its place.
    const { deformation: _unmeasured, quality_report: quality, ...head } = m;
    const row: AutoMeshReport = { ...head, replay, deformation: motionDeformation(c.motion, run.report), quality_report: quality, motion_report: motionDocument(run.report) };
    return row;
  });
}

/** One automatic part's acceptance loop after the gate refused its full result (`src/autoreplay.ts`): the step chosen, or the problem. */
export interface ReplaySearchRun {
  part: string;
  /** The replay to write, the grid frame ids it was chosen on and the search's figures; null when the part is refused. */
  chosen: {
    candidate: ReplayCandidate;
    grid: string[];
    row: Omit<ReplayRow, 'selection' | 'held_out'> | Omit<MultiIntervalRow, 'selection' | 'held_out'>;
    /** The multi-interval search only (issue #148): every frame id any probe's comparison walked, for the final roles check. */
    probeFrames?: string[];
  } | null;
  problems: Problem[];
  /** What the stage prints about the search. */
  lines: string[];
}

/**
 * The search of one automatic part (`src/autoreplay.ts`, module header): the
 * source compared with itself on the grid frames first — a source the gate
 * would refuse leaves the part refused as the full result was, and no search
 * runs — then a bisection over the removal steps of the full run's
 * `acceptedAt`. Each probe replays a step (`AutoSearch.replay`, pure), puts it
 * into `rig` alone, builds that rig through rigc's gate without packing (the
 * reference's build, {@link REFERENCE_BUILD_ARGS}) and compares it with the
 * reference on the grid frames alone ({@link selectionSchedule}). A replay
 * that breaks rig-c's promise, a red build or a refused comparison refuses the
 * part; a replay that keeps the promise and misses a geometry target is a probe
 * that did not pass.
 */
export function replaySearch(
  rig: RigOutput,
  c: AutoMotionCase,
  run: MotionGateRun,
  images: ReadonlyArray<readonly [string, Uint8Array]>,
  texts: ReadonlyArray<readonly [string, string]>,
  rigc: RigcRunner,
  scratch: string,
): ReplaySearchRun {
  const lines: string[] = [];
  const refuse = (p: Problem): ReplaySearchRun => ({ part: c.part, chosen: null, problems: [p], lines });
  if (c.motion === undefined || run.report === null || run.referenceModel === null) return { part: c.part, chosen: null, problems: run.problems, lines };
  const motion = c.motion;
  const refModel = run.referenceModel;
  const grid = gridFrameIds(run.report);
  const N = c.search.acceptedAt.length;
  const I = c.search.inserted;
  const fullLocal = localRow(run.report);
  const fullReading = fullLocal === null ? null : { value: fullLocal.value, state: fullLocal.state, frame: fullLocal.worst?.frame?.id ?? null };
  const fullText = `reads ${failingRows(run.report).map(motionRowText).join('; ') || 'no failing row'}`;
  // Step 0: the source against itself on the selection frames. It reads no motion; a geometry row it fails leaves the part refused as today.
  // issue #196: a declared stimulus is walked in every probe too, and read to choose (`withStimulus`), as the grid is.
  const probeSchedule = withStimulus(selectionSchedule(grid), c.stimulus);
  const staged = stimulusTexts(c, texts);
  if ('code' in staged) return refuse(staged);
  const self = runComparison(c.object, motionInput(c, motion, refModel, refModel, probeSchedule));
  if ('code' in self) return refuse(self);
  if (motionVerdict(c.object, self) !== null) {
    // Issue #280: the refusal says, in its own sentence, that the source fails itself — where, the row, the remedy;
    // the reduction's reading follows it for the record. The line names the stimulus where it is read at one.
    const why = sourceSelfFailure(self, c.stimulus);
    lines.push(`replay "${c.part}": the unreduced source is not accepted against itself ${why === null ? 'on its selection frames' : why.where}; no search runs`);
    const problems = why === null ? run.problems : run.problems.map((p) => (p.code === 'AUTO_MESH_MOTION' ? { ...p, detail: `${why.sentence}. The reduction's own reading, for the record: ${p.detail}` } : p));
    return { part: c.part, chosen: null, problems, lines };
  }
  const selection = motion.selection;
  if (selection !== undefined && selection.maxProbes < maxReplays(N, I)) return refuse(budgetProblem(c.object, selection.maxProbes, N, I));
  const { candidates: _unused, ...referenceInput } = motionInput(c, motion, refModel, refModel, probeSchedule);
  const prepared = prepareComparison(c.object, referenceInput);
  if ('code' in prepared) return refuse(prepared);
  const kept = new Map<number, ReplayCandidate>();
  const probeFrames: string[] = [];
  let fatal: Problem | null = null;
  let candidatesTried = 0;
  const counted = (step: number): CountedProbe => {
    const refused = (reason: string): CountedProbe => ({ step, verdict: 'refused', value: null, frame: null, reason, vertices: null });
    if (fatal !== null) return refused('the search was refused at an earlier step');
    const rep = c.search.replay(step);
    if ('code' in rep) {
      if (rep.code !== 'AUTO_MESH_ACCEPTED') fatal = rep;
      return refused(rep.code);
    }
    candidatesTried += rep.candidatesTried;
    const candRig = JSON.parse(rigJsonText(rig.rig)) as RigSpec;
    candRig.skins.default[c.part] = { [c.part]: rep.attachment };
    const candTexts = staged.map(([file, text]) => [file, file === 'rig.json' ? rigJsonText(candRig) : text] as const);
    let model: string | null = null;
    const [gate] = gateThroughRigc(images, candTexts, rigc, scratch, null, (dir) => {
      model = modelAt(dir);
    });
    if (gate.status !== 0 || model === null) {
      fatal = {
        code: 'AUTO_MESH_MOTION_INPUT',
        object: c.object,
        detail: `the replay to accepted step ${step} (the rig with "${c.part}" as that step's mesh) ${gate.status !== 0 ? `is refused by rigc's gate, exit ${gate.status}${gate.lines.length > 0 ? `: ${gate.lines.map((l) => l.trim()).join(' | ')}` : ''}${rigcRanClause(gate)}` : `built green and wrote no ${RIGC_MODEL_DOCUMENT}`}; a candidate that is not gated is not evidence, and nothing is built in the part's place`,
      };
      return refused(`rigc exit ${gate.status}`);
    }
    const cmp = runPreparedComparison(c.object, prepared, motionInput(c, motion, refModel, model, probeSchedule));
    if ('code' in cmp) {
      fatal = cmp;
      return refused(cmp.code);
    }
    const r = localRow(cmp);
    const pass = motionVerdict(c.object, cmp) === null;
    if (pass) kept.set(step, rep);
    for (const f of cmp.candidates[0]?.motion?.schedule.walked ?? []) probeFrames.push(f.id);
    return { step, verdict: pass ? 'pass' : 'fail', value: r?.value ?? null, frame: r?.worst?.frame?.id ?? null, reason: null, vertices: rep.row.vertices };
  };
  if (selection !== undefined) return multiIntervalRun(c, selection.maxProbes, N, I, counted, () => fatal, kept, grid, probeFrames, fullReading, fullText, () => candidatesTried, lines);
  // The bisection, the stage as it was before issue #148: a probe carries no vertex count.
  const probe = (step: number): ReplayProbe => {
    const { vertices: _counted, ...p } = counted(step);
    return p;
  };
  const { chosen, probes } = bisectAccepted(I, N, probe);
  lines.push(
    `replay "${c.part}": bisection over the removal steps ${I + 1}..${N - 1} of ${N} accepted step(s), ${probes.length} replay(s) of at most ${maxReplays(N, I)}: ${probes.map((p) => `${p.step} ${p.verdict}${p.value === null ? '' : ` ${p.value}`}`).join(', ') || 'none'}`,
  );
  if (fatal !== null) return refuse(fatal);
  const candidate = kept.get(chosen);
  if (chosen <= I || candidate === undefined) return refuse(noReductionProblem(c.object, fullText, N, I, probes));
  return {
    part: c.part,
    chosen: {
      candidate,
      grid,
      row: { rule: REPLAY_RULE, accepted_steps: N, refinement_steps: I, chosen_step: chosen, replays: probes.length, max_replays: maxReplays(N, I), candidates_tried: candidatesTried, full: fullReading, probes },
    },
    problems: [],
    lines,
  };
}

/**
 * The multi-interval search of one automatic part (issue #148; `src/autoreplay.ts`, `multiIntervalSearch`), run by
 * {@link replaySearch} when the author wrote `motion.selection`: the same probe — a replay, an unpacked gated build, a
 * comparison on the grid frames alone — called once per distinct step, up to `maxProbes` replays; the fewest-vertex
 * candidate among the tested steps that passed is chosen, the lower step on a tie. The source (step I) and the full
 * result (step N) bound the domain and are never written; the bisection's own result is among the tested.
 */
function multiIntervalRun(
  c: AutoMotionCase,
  maxProbes: number,
  N: number,
  I: number,
  probe: (step: number) => CountedProbe,
  fatalOf: () => Problem | null,
  kept: ReadonlyMap<number, ReplayCandidate>,
  grid: string[],
  probeFrames: string[],
  full: MultiIntervalRow['full'],
  fullText: string,
  triedOf: () => number,
  lines: string[],
): ReplaySearchRun {
  const run = multiIntervalSearch(I, N, maxProbes, probe, () => fatalOf() !== null);
  const tested = [...new Set(run.probes.map((p) => p.step))].sort((a, b) => a - b);
  const pick = run.chosen;
  lines.push(
    `replay "${c.part}": multi-interval selection over the removal steps ${I + 1}..${N - 1} of ${N} accepted step(s), ${run.probes.length} replay(s) of at most ${maxProbes} (maxProbes), ended ${run.termination}: ` +
      `${run.probes.map((p) => `${p.step} ${p.verdict}${p.value === null ? '' : ` ${p.value}`}${p.vertices === null ? '' : ` v=${p.vertices}`}`).join(', ') || 'none'}; ` +
      `the bisection kept ${run.bisection <= I ? 'none' : `step ${run.bisection}`}; ${pick === null ? 'no tested step passed' : `the fewest vertices among the tested passing steps: step ${pick.step}, ${pick.vertices} vertices`} (best among tested candidates)`,
  );
  const fatal = fatalOf();
  if (fatal !== null) return { part: c.part, chosen: null, problems: [fatal], lines };
  const candidate = pick === null ? undefined : kept.get(pick.step);
  if (pick === null || candidate === undefined) return { part: c.part, chosen: null, problems: [noMultiReductionProblem(c.object, fullText, N, I, maxProbes, run.termination, run.probes)], lines };
  const counts = candidate.row.result.counts;
  return {
    part: c.part,
    chosen: {
      candidate,
      grid,
      probeFrames,
      row: {
        rule: MULTI_INTERVAL_RULE,
        policy: 'multi-interval',
        max_probes: maxProbes,
        accepted_steps: N,
        refinement_steps: I,
        chosen_step: pick.step,
        bisection_step: run.bisection,
        replays: run.probes.length,
        candidates_tried: triedOf(),
        termination: run.termination,
        tested,
        passing_intervals: passingIntervals(run.probes),
        untested_intervals: untestedIntervals(I, N, new Set(tested)),
        chosen: { vertices: candidate.row.vertices, boundary: counts.boundaryVertices, interior: counts.interiorVertices, triangles: candidate.row.triangles, bindings: counts.bindings },
        full,
        probes: run.probes,
        roles: { selection: 'grid', held_out: 'irr', probe_frames: new Set(probeFrames).size },
      },
    },
    problems: [],
    lines,
  };
}

/**
 * rigc's own record of the compiled rig, which `build` writes beside the
 * skeleton JSON and atlas (rig-c's AUTHORING, the `--out` row; written
 * since 1.6): what rigc's posing core reads, not a Spine file, so it is not the
 * artifact and is not counted as a second skeleton JSON.
 */
export const RIGC_MODEL_DOCUMENT = 'skeleton.model.json';
