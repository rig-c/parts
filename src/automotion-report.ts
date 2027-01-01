import { type MeasureRow, type MeshQualityReport, type MotionSchedule, writeMeshQualityReport } from '@rig-c/core/mesh';
import type { AutoMotionSpec } from './config.ts';
import type { Problem } from './errors.ts';
import { IDLE_FPS } from './motion.ts';
import type { StimulusPose } from './automotion-case.ts';
import { stimulusAnimationNames } from './automotion-stimulus.ts';
import { explicitFrameId, idleSchedule, MOTION_ANIMATION } from './automotion-schedule.ts';

/** A gated row in one phrase: code, region, state, value against its bound, the worst frame. */
export function motionRowText(r: MeasureRow): string {
  const region = r.object.region === null ? '' : ` [region "${r.object.region}"]`;
  const at = r.worst?.frame?.id;
  if (r.state === 'pass' || r.state === 'fail' || r.state === 'undeclared') {
    return `${r.code}${region} ${r.state} ${r.value}${r.bound === null ? ' (no bound)' : ` against ${r.bound.op} ${r.bound.value}`}${at === undefined ? '' : ` at ${at}`}`;
  }
  return `${r.code}${region} ${r.state}: ${r.reason ?? ''}`;
}

/**
 * Where a row of a comparison was read at its worst, in the words a reader can act on (issue #280), with its
 * preposition: a declared stimulus by its animation's name (`at stimulus tail_l -10`, the frame rig-c ids
 * `stimulus tail_l -10@explicit@0`), an idle frame as `at idle frame <id>`, a geometry row — read on the mesh, at
 * no frame — as `in its geometry`, and a motion row that names no frame as `on the idle`.
 */
export function readingPlace(r: MeasureRow, stimulus: readonly StimulusPose[] | null, geometry: boolean): { text: string; stimulus: boolean } {
  const id = r.worst?.frame?.id;
  if (id === undefined) return { text: geometry ? 'in its geometry' : 'on the idle', stimulus: false };
  const name = (stimulus ?? []).flatMap((st) => stimulusAnimationNames(st)).find((n) => explicitFrameId(n) === id);
  return name === undefined ? { text: `at idle frame ${id}`, stimulus: false } : { text: `at ${name}`, stimulus: true };
}

/**
 * Issue #280: the source compared with itself failed, so no replayed step can pass — the one sentence that says
 * so (`the unreduced source itself fails <where> (<row> <value> against <bound>), so …`): where (a declared stimulus by name, or the idle frame), each failing row and its value against its bound,
 * and the remedy, which is the source's (its spacing or outline), or the stimulus's when the failure is read at
 * one. A row the source fails against itself is an absolute reading (`MQ_INVERSION` counts the source's own
 * flipped triangles), which is why no reduction of it can pass. Null when the comparison has no failing row.
 */
export function sourceSelfFailure(self: MeshQualityReport, stimulus: readonly StimulusPose[] | null): { where: string; sentence: string } | null {
  const rows = failingRows(self);
  if (rows.length === 0) return null;
  const geometryRows = new Set(self.candidates[0]?.geometry?.rows ?? []);
  const places = rows.map((r) => readingPlace(r, stimulus, geometryRows.has(r)));
  const distinct = [...new Set(places.map((p) => p.text))];
  const where = distinct.join(', ');
  // One place: the rows say only their values; several: each row says its own.
  const read = rows
    .map((r, i) => {
      const at = distinct.length > 1 ? ` ${places[i].text}` : '';
      return r.state === 'fail' || r.state === 'pass' || r.state === 'undeclared' ? `${r.code} ${r.value}${r.bound === null ? '' : ` against ${r.bound.op} ${r.bound.value}`}${at}` : `${r.code} ${r.state}${at}: ${r.reason ?? ''}`;
    })
    .join('; ');
  const atStimulus = places.some((p) => p.stimulus);
  return {
    where,
    sentence: `the unreduced source itself fails ${where} (${read}), so no replayed step can pass — change the source (its spacing or its outline)${atStimulus ? ' or lower the stimulus' : ''}`,
  };
}

/** The candidate's rows with a declared bound that did not pass, geometry then motion. */
export function failingRows(report: MeshQualityReport): MeasureRow[] {
  const c = report.candidates[0];
  const rows = [...(c?.geometry?.rows ?? []), ...(c?.motion?.rows ?? [])];
  return rows.filter((r) => r.bound !== null && r.state !== 'pass');
}

/** The verdict: null when the candidate is accepted, else the problem that refuses the part. */
export function motionVerdict(object: string, report: MeshQualityReport): Problem | null {
  const c = report.candidates[0];
  if (c !== undefined && c.accepted) return null;
  const failing = failingRows(report);
  const verdicts = `geometry ${c?.geometry?.verdict ?? 'absent'}, motion ${c?.motion?.verdict ?? 'absent'}`;
  return {
    code: 'AUTO_MESH_MOTION',
    object,
    detail:
      `the reduced mesh against its unreduced source on the idle (${verdicts}) is not accepted: ${failing.length > 0 ? failing.map(motionRowText).join('; ') : 'a required motion row was not measured'}; ` +
      'every declared bound passing in motion is required (motionRequired), and nothing is built in its place',
  };
}

/** One motion row as `mesh_report.json` carries it. */
export interface MotionResidual {
  code: string;
  region: string | null;
  state: MeasureRow['state'];
  value: number | null;
  bound: { op: '<=' | '>='; value: number } | null;
  unit: MeasureRow['unit'];
  worst_frame: string | null;
  samples: number | null;
  art_samples: number | null;
}

/** What replaces `deformation: "unmeasured…"` once the comparison has run and accepted the part. */
export interface MotionDeformation {
  verdict: 'pass' | 'fail' | 'not-measured';
  bounds: { maxLocalDeformation: number; maxStretch: number | null; minStretch: number | null; deformMayFold: boolean };
  rows: MotionResidual[];
  schedule: {
    animation: string;
    fps: number;
    phases: Array<'grid' | 'irr'>;
    physics: MotionSchedule['physics'];
    frames: { grid: number; irr: number };
    held_out: boolean;
    selection: string[];
  };
}

export function motionDeformation(motion: AutoMotionSpec, report: MeshQualityReport): MotionDeformation {
  const c = report.candidates[0];
  const section = c?.motion ?? null;
  const rows: MotionResidual[] = (section?.rows ?? []).map((r) => ({
    code: r.code,
    region: r.object.region,
    state: r.state,
    value: r.value,
    bound: r.bound,
    unit: r.unit,
    worst_frame: r.worst?.frame?.id ?? null,
    samples: r.sampling?.count ?? null,
    art_samples: r.art?.samples ?? null,
  }));
  const walked = section?.schedule.walked ?? [];
  const s = idleSchedule();
  return {
    verdict: section?.verdict ?? 'not-measured',
    bounds: { maxLocalDeformation: motion.maxLocalDeformation, maxStretch: motion.maxStretch ?? null, minStretch: motion.minStretch ?? null, deformMayFold: motion.deformMayFold ?? false },
    rows,
    schedule: {
      animation: MOTION_ANIMATION,
      fps: IDLE_FPS,
      phases: [...s.phases],
      physics: s.physics,
      frames: { grid: walked.filter((f) => f.phase === 'grid').length, irr: walked.filter((f) => f.phase === 'irr').length },
      held_out: section?.schedule.heldOutClaim ?? false,
      selection: [...(section?.schedule.selection ?? [])],
    },
  };
}

/** The attachment-level local-deformation row, the one the build line prints. */
export function localRow(report: MeshQualityReport): MeasureRow | null {
  return report.candidates[0]?.motion?.rows.find((r) => r.code === 'MQ_LOCAL_DEFORMATION' && r.object.region === null) ?? null;
}

/** The build line's motion clause: `motion <value> <= <bound> at <frame>`. */
export function motionClause(report: MeshQualityReport): string {
  const r = localRow(report);
  if (r === null) return 'motion: no local-deformation row';
  if (r.value === null || r.bound === null) return `motion ${r.state}: ${r.reason ?? ''}`;
  const at = r.worst?.frame?.id ?? 'every frame (0 points at nothing)';
  return `motion ${r.value} ${r.state === 'pass' ? r.bound.op : r.bound.op === '<=' ? '>' : '<'} ${r.bound.value} at ${at}`;
}

/** The comparison's whole document, as rig-c writes it, parsed so it can sit inside `mesh_report.json`. */
export function motionDocument(report: MeshQualityReport): unknown {
  return JSON.parse(writeMeshQualityReport(report));
}
