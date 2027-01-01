import type { Frame } from '@rig-c/core/render-shared';
import type { MotionSeamPair } from './check-motion-cells.ts';
import { checkRow } from './checkrow.ts';
import type { Problem } from './errors.ts';
import type { BehindSeamsApi } from './behindseams-contact.ts';
import { behindSeamsProblems, keyOf } from './behindseams-declaration.ts';
import { readBehindFrame, type RasterCache } from './behindseams-frame.ts';
import {
  BEHIND_SEAM_LINE,
  BEHIND_SEAM_CODE,
  BEHIND_SEAM_UNMEASURED_CODE,
  NO_PARTS_SETUP_STANDING_REASON,
  IDLE_STANDING_MOTION_READ_REASON,
  IDLE_STANDING_NO_ORACLE_REASON,
  TURN_STANDING_MOTION_READ_REASON,
  TURN_STANDING_NO_ORACLE_REASON,
  CONTACT_MOTION_SUPPORT,
  CONTACT_LIMITATIONS,
  type BehindSeams,
  type BehindSeamsFramesInput,
  type BehindSeamsTurnPair,
  type BehindSeamsTurnMeasured,
  type BehindSeamsCount,
  type BehindSeamsFrame,
  type BehindSeamsHit,
  type BehindSeamsReading,
  type BehindSeamsMeasured,
} from './behindseams-types.ts';

const LIMITATIONS = 'setup and every idle frame; motion uses transported setup-overlap support; standing certifies horizontal and vertical bracketed runs, not all curved or diagonal openings; rear-set attribution is not individual-slot blame; other animations and alternate skins are not measured';

function reading(frames: readonly BehindSeamsFrame[], kind: 'motion_opened' | 'standing', fps: number, allowance: number, parts: [string, string]): BehindSeamsReading {
  const hits: BehindSeamsHit[] = [];
  let worst: BehindSeamsHit | null = null, spatial = 0, world = 0;
  for (const frame of frames) {
    const r = frame[kind];
    if (frame.grid === null) continue;
    spatial = Math.max(spatial, r.max_spatial_run_cells); world = Math.max(world, r.max_spatial_run_cells * frame.grid.cell);
    if (r.px === 0 || r.box === null) continue;
    const hit: BehindSeamsHit = { ...checkRow('BEHIND_PART_SEAMS.hits', 'pair', r.px > allowance, parts), index: frame.index, time: frame.time, px: r.px, cell: frame.grid.cell, area: r.px * frame.grid.cell ** 2, box: r.box };
    hits.push(hit);
    if (worst === null || hit.px > worst.px) worst = hit;
  }
  const spans: BehindSeamsReading['spans'] = [];
  for (const hit of hits) {
    const prev = spans[spans.length - 1];
    if (prev !== undefined && hit.index === prev.last + 1) { prev.last = hit.index; prev.frames++; prev.seconds = prev.frames / fps; }
    else spans.push({ ...checkRow('BEHIND_PART_SEAMS.spans', 'pair', false, parts), first: hit.index, last: hit.index, frames: 1, seconds: 1 / fps });
  }
  const maxRun = Math.max(0, ...spans.map(s => s.frames));
  return { status: frames.some(f => f[kind].status === 'FAIL') ? 'FAIL' : frames.length === 0 || frames.some(f => f[kind].status === 'SKIP') ? 'SKIP' : 'PASS', frames: hits, hit_frames: hits.length, max_px: worst?.px ?? 0, worst, spans, max_run: { frames: maxRun, seconds: maxRun === 0 ? 0 : maxRun / fps }, max_spatial_run_cells: spatial, max_spatial_run_world: world };
}

/** Pure frame-level entry for generated controls. Production supplies the same
 * official frames and the existing full render's stock cells; no second seamsOf. */
export function measureBehindSeamFrames(api: BehindSeamsApi, input: BehindSeamsFramesInput, declared: BehindSeams, problems: Problem[]): BehindSeamsMeasured {
  const line: BehindSeamsMeasured = { status: 'SKIP', fps: input.fps, pairs: [], unmeasured: [], limitations: LIMITATIONS };
  const cache = new Map<Frame, Map<string, RasterCache>>();
  const unread = (pair: MotionSeamPair | null, frame: string, reason: string, required: boolean): void => {
    const entry = { ...checkRow('BEHIND_PART_SEAMS.unmeasured', pair === null ? 'rig' : 'pair', required, pair === null ? [] : [pair.a, pair.b]), pair: pair?.pair ?? null, frame, reason: `HOLE: ${reason}` };
    if (line.unmeasured.some(u => u.pair === entry.pair && u.frame === frame && u.reason === entry.reason)) return;
    line.unmeasured.push(entry);
    if (required) problems.push({ code: BEHIND_SEAM_UNMEASURED_CODE, object: `${pair?.pair ?? BEHIND_SEAM_LINE} (${frame})`, detail: `${entry.reason}; a declared required reading cannot pass unmeasured` });
  };
  const start = problems.length;
  const shape = behindSeamsProblems(declared, 'requirements.behind_seams');
  problems.push(...shape);
  if (shape.length > 0) { line.status = 'FAIL'; return line; }
  const active = declared.threshold !== undefined || declared.pairs?.some(p => p.threshold !== undefined) === true;
  const selected = new Map<string, number>();
  for (const [index, pair] of input.pairs.entries()) {
    if (!Object.hasOwn(input.pairs, index) || pair == null) {
      unread(null, 'selection', `pairs[${index}] has no own selected motion seam pair`, active);
      continue;
    }
    const key = keyOf(pair.a, pair.b);
    const prior = selected.get(key);
    if (prior === undefined) selected.set(key, index);
    else unread(pair, 'selection', `pairs[${index}] duplicates selected motion seam pair at pairs[${prior}]; each unordered pair is required once`, active);
  }
  if (selected.size !== input.pairs.length) {
    if (active) line.status = 'FAIL';
    return line;
  }
  for (const p of declared.pairs ?? []) if (!selected.has(keyOf(p.part, p.neighbour))) unread(null, 'declaration', `override pair "${p.part}|${p.neighbour}" is not in motionSeamSelection; an override does not create an adjacent pair`, true);
  if (input.pairs.length === 0 && (input.recomposite === undefined || input.recomposite === null)) unread(null, 'setup', NO_PARTS_SETUP_STANDING_REASON, active);
  if (input.pairs.length === 0) unread(null, 'selection', 'no selected motion seam pair; no boundary population was measured', declared.threshold !== undefined);
  const rows = input.pairs.map(pair => {
    const override = declared.pairs?.find(p => keyOf(p.part, p.neighbour) === keyOf(pair.a, pair.b));
    const threshold = override?.threshold ?? declared.threshold ?? null, allowance = override?.allowance ?? declared.allowance ?? 0;
    const stockRows = input.stock?.filter(s => s.pair === pair.pair) ?? [];
    return { pair, threshold, allowance, stock: stockRows.length === 1 ? stockRows[0] : undefined,
      setup: null as BehindSeamsFrame | null, frames: [] as BehindSeamsFrame[] };
  });
  const rate = Number.isFinite(input.fps) && input.fps > 0;
  const missingIdle = input.idle.findIndex((f, i) => !Object.hasOwn(input.idle, i) || f == null);
  const cadence = rate && missingIdle === -1 && input.idle.every((f, i) => f.index === i && (f.time === i / input.fps || f.time === i * (1 / input.fps)));
  for (const r of rows) {
    if (r.threshold === null) { unread(r.pair, 'declaration', 'no authored threshold T; this pair is SKIP, never a pass', false); continue; }
    if (!rate) unread(r.pair, 'idle', 'frame cadence is unavailable', true);
    if (input.setup === null) unread(r.pair, 'setup', 'actual setup pose is unavailable; idle frame zero is not setup', true);
    if (input.idle.length === 0) unread(r.pair, 'idle', 'no idle frames were read', true);
    else if (missingIdle !== -1) unread(r.pair, 'idle', `idle[${missingIdle}] has no own frame; every frame at the declared fps is required`, true);
    else if (!cadence) unread(r.pair, 'idle', 'missing, duplicate or off-cadence idle frame; every frame at the declared fps is required', true);
  }
  // All pairs share a frame's hidden-set cache. Release its native rasters before
  // the next pose: memory grows with one frame, not animation length.
  const observe = (frame: Frame, setup: boolean): void => {
    for (const r of rows) if (r.threshold !== null) {
      const note = (where: string, reason: string): void => unread(r.pair, where, reason, true);
      const value = readBehindFrame(api, input, r.pair, frame, setup, r.stock, r.threshold, r.allowance, note, cache);
      if (setup) r.setup = value;
      else r.frames.push(value);
    }
    cache.clear();
  };
  if (rate && input.setup !== null) observe(input.setup, true);
  if (cadence) for (const frame of input.idle) observe(frame, false);
  for (const r of rows) {
    const { pair, threshold, allowance, setup, frames } = r;
    const parts: [string, string] = [pair.a, pair.b];
    const motion = reading(frames, 'motion_opened', input.fps, allowance, parts);
    if ((setup === null || setup.motion_opened.status === 'SKIP') && motion.status !== 'FAIL') motion.status = 'SKIP';
    const contactRead = frames.some(f => f.motion_support !== undefined);
    const lowerBoundFrames = frames.filter(f => f.motion_opened.lower_bound_cells !== undefined).length;
    if (lowerBoundFrames > 0) motion.lower_bound_frames = lowerBoundFrames;
    const idleStandingReason = motion.status !== 'SKIP' ? IDLE_STANDING_MOTION_READ_REASON : IDLE_STANDING_NO_ORACLE_REASON;
    const rawStanding = reading(frames, 'standing', input.fps, allowance, parts);
    const standing: BehindSeamsReading = input.plantMeasureIdleStanding === true
      ? rawStanding
      : { ...rawStanding, status: 'SKIP', reason: idleStandingReason };
    if (motion.max_px > allowance) {
      problems.push({ code: BEHIND_SEAM_CODE, object: `pair "${pair.pair}" motion_opened`, detail: `idle frame ${motion.worst?.index} (${motion.max_px} cells) exceeds allowance ${allowance}; authored threshold ${threshold}, native seam cells, no one-cell floor or rest mask` });
    }
    if ((setup?.standing.px ?? 0) > allowance) {
      problems.push({ code: BEHIND_SEAM_CODE, object: `pair "${pair.pair}" setup standing`, detail: `setup (${setup!.standing.px} cells) exceeds allowance ${allowance}; authored threshold ${threshold}, native seam cells, no one-cell floor or rest mask` });
    }
    if (input.plantMeasureIdleStanding === true && standing.max_px > allowance) {
      problems.push({ code: BEHIND_SEAM_CODE, object: `pair "${pair.pair}" standing`, detail: `idle frame ${standing.worst?.index} (${standing.max_px} cells) exceeds allowance ${allowance}; authored threshold ${threshold}, native seam cells, no one-cell floor or rest mask` });
    }
    const failed = motion.status === 'FAIL' || setup?.standing.status === 'FAIL' || standing.status === 'FAIL' || line.unmeasured.some(u => u.pair === pair.pair && threshold !== null);
    const readFrames = frames.filter(f => f.motion_opened.status !== 'SKIP' &&
      !line.unmeasured.some(u => u.pair === pair.pair && u.frame === `idle frame ${f.index}`)).length;
    line.pairs.push({ ...checkRow('BEHIND_PART_SEAMS.pairs', 'pair', failed, parts), animation: 'idle', pair: pair.pair, parts, declared: [...pair.declared], threshold, allowance, setup, frames, motion_opened: motion, standing,
      sampled_frames: input.idle.length, read_frames: readFrames, unmeasured_frames: input.idle.length - readFrames,
      ...(contactRead ? { motion_support: CONTACT_MOTION_SUPPORT } : {}) });
  }
  if (line.pairs.some(p => p.motion_support !== undefined)) line.limitations += CONTACT_LIMITATIONS;
  line.status = problems.length > start ? 'FAIL' : line.pairs.length === 0 || line.pairs.some(p => p.threshold === null || p.setup === null || p.setup.standing.status === 'SKIP' || p.motion_opened.status === 'SKIP') ? 'SKIP' : 'PASS';
  if (declared.turn === true) {
    line.turn = measureBehindTurnFrames(api, input, declared, problems);
    if (line.turn.status === 'FAIL' || problems.length > start) line.status = 'FAIL';
    else if (line.turn.status === 'SKIP' && line.status !== 'FAIL') line.status = 'SKIP';
  }
  return line;
}

/** Turn observations are independent t=0 reset samples, never temporal spans. */
function measureBehindTurnFrames(api: BehindSeamsApi, input: BehindSeamsFramesInput, declared: BehindSeams, problems: Problem[]): BehindSeamsTurnMeasured {
  const turn = input.turn;
  const missingPose = turn?.poses.findIndex((pose, i) => !Object.hasOwn(turn.poses, i) || pose == null) ?? -1;
  const result: BehindSeamsTurnMeasured = { status: 'SKIP', poses: missingPose === -1 ? turn?.poses.map(p => p.name) ?? [] : [], pairs: [], unmeasured: [],
    limitations: 'independent setup-reset turn endpoints and full range corners only; no sweep, idle motion, temporal spans or alternate skins; standing is not measured on turn poses, and motion_opened is the turn reading' };
  if (turn?.poser !== undefined) result.limitations += `; poser ${turn.poser}`;
  if (turn?.sourceSkeletonSha256 !== undefined) result.limitations += `; original skeleton sha256 ${turn.sourceSkeletonSha256}`;
  const required = declared.threshold !== undefined || declared.pairs?.some(p => p.threshold !== undefined) === true;
  let mandatoryUnread = false;
  const unread = (pair: MotionSeamPair | null, frame: string, reason: string, mandatory: boolean): void => {
    result.unmeasured.push({ ...checkRow('BEHIND_PART_SEAMS.turn.unmeasured', pair === null ? 'rig' : 'pair', mandatory, pair === null ? [] : [pair.a, pair.b]), pair: pair?.pair ?? null, frame, reason: `HOLE: ${reason}` });
    if (mandatory) mandatoryUnread = true;
    if (mandatory) problems.push({ code: BEHIND_SEAM_UNMEASURED_CODE, object: `${pair?.pair ?? BEHIND_SEAM_LINE} (${frame})`, detail: `HOLE: ${reason}; required turn reading cannot pass unmeasured` });
  };
  if (turn === undefined || turn.poses.length === 0 || missingPose !== -1) {
    if (missingPose !== -1) {
      unread(null, 'turn', `turn.poses[${missingPose}] has no own pose; every preselected endpoint and corner is required`, required);
      if (required) result.status = 'FAIL';
    } else unread(null, 'turn', turn?.reason ?? 'no declared finite turn dial range; turn is SKIP, never a pass', required);
    result.pairs = input.pairs.map(pair => {
      const override = declared.pairs?.find(p => keyOf(p.part, p.neighbour) === keyOf(pair.a, pair.b));
      return { ...checkRow('BEHIND_PART_SEAMS.turn.pairs', 'pair', required, [pair.a, pair.b]), pair: pair.pair, parts: [pair.a, pair.b],
        threshold: override?.threshold ?? declared.threshold ?? null, allowance: override?.allowance ?? declared.allowance ?? 0,
        frames: [], sampled_poses: 0, read_poses: 0, unmeasured_poses: 0,
        motion_opened: { status: 'SKIP', max_px: 0 }, standing: { status: 'SKIP', reason: TURN_STANDING_NO_ORACLE_REASON, max_px: 0 } };
    });
    return result;
  }
  if (turn.reason !== undefined) unread(null, 'turn', turn.reason, required);
  const complete = turn.frames.length === turn.poses.length && new Set(turn.poses.map(p => p.name)).size === turn.poses.length;
  if (!complete) unread(null, 'turn', 'missing or duplicate named turn sample; every preselected endpoint and corner is required', required);
  const frames = turn.frames.filter((f, i): f is Frame => Object.hasOwn(turn.frames, i) && f != null);
  const posedInput: BehindSeamsFramesInput = { ...input, setup: turn.setup, idle: frames, rest: turn.rest, stock: turn.stock };
  const cache = new Map<Frame, Map<string, RasterCache>>();
  for (const pair of input.pairs) {
    const override = declared.pairs?.find(p => keyOf(p.part, p.neighbour) === keyOf(pair.a, pair.b));
    const threshold = override?.threshold ?? declared.threshold ?? null, allowance = override?.allowance ?? declared.allowance ?? 0;
    const parts: [string, string] = [pair.a, pair.b];
    const stockRows = turn.stock?.filter(s => s.pair === pair.pair) ?? [];
    const rows: BehindSeamsFrame[] = [];
    if (threshold === null) unread(pair, 'turn declaration', 'no authored threshold T; turn pair is SKIP, never a pass', false);
    else {
      if (turn.setup === null) unread(pair, 'turn setup', 'actual turn setup pose is unavailable', true);
      for (const [index, pose] of turn.poses.entries()) {
        const frame = turn.frames[index];
        if (!Object.hasOwn(turn.frames, index) || frame === undefined || frame === null || frame.index !== index || frame.time !== 0) {
          unread(pair, `turn ${pose.name}`, 'preselected turn pose is missing or has the wrong identity; it cannot become zero cells', true);
          continue;
        }
        const row = readBehindFrame(api, posedInput, pair, frame, false, stockRows.length === 1 ? stockRows[0] : undefined,
          threshold, allowance, (where, why) => unread(pair, where, why, true), cache, pose);
        rows.push(row); cache.clear();
        if (row.motion_opened.status === 'FAIL') problems.push({ code: BEHIND_SEAM_CODE,
          object: `pair "${pair.pair}" turn ${pose.name} motion_opened`, detail: `${row.motion_opened.px} native seam cells exceeds allowance ${allowance}; authored threshold ${threshold}; independent declared turn pose` });
        if (input.plantMeasureTurnStanding === true && row.standing.status === 'FAIL') problems.push({ code: BEHIND_SEAM_CODE,
          object: `pair "${pair.pair}" turn ${pose.name} standing`, detail: `${row.standing.px} native seam cells exceeds allowance ${allowance}; authored threshold ${threshold}; independent declared turn pose` });
      }
    }
    // Both clauses overlap on purpose, as in idle readFrames: every path leaving motion_opened SKIP also records turn.unmeasured[].
    const read = rows.filter(row => row.motion_opened.status !== 'SKIP' &&
      !result.unmeasured.some(u => u.pair === pair.pair && u.frame === `turn ${row.pose}`)).length;
    const aggregate = (kind: 'motion_opened' | 'standing'): { status: BehindSeamsCount['status']; max_px: number; lower_bound_poses?: number } => ({
      status: rows.some(r => r[kind].status === 'FAIL') ? 'FAIL' : complete && rows.length === turn.poses.length && rows.every(r => r[kind].status === 'PASS') ? 'PASS' : 'SKIP',
      max_px: Math.max(0, ...rows.map(r => r[kind].px)),
    });
    const motion = aggregate('motion_opened');
    const lowerBoundPoses = rows.filter(r => r.motion_opened.lower_bound_cells !== undefined).length;
    if (lowerBoundPoses > 0) motion.lower_bound_poses = lowerBoundPoses;
    const turnContactRead = rows.some(r => r.motion_support !== undefined);
    const turnStandingReason = motion.status !== 'SKIP' ? TURN_STANDING_MOTION_READ_REASON : TURN_STANDING_NO_ORACLE_REASON;
    const rawStanding = aggregate('standing');
    const standing: BehindSeamsTurnPair['standing'] = input.plantMeasureTurnStanding === true
      ? rawStanding
      : { status: 'SKIP', reason: turnStandingReason, max_px: 0 };
    result.pairs.push({ ...checkRow('BEHIND_PART_SEAMS.turn.pairs', 'pair', motion.status === 'FAIL' || standing.status === 'FAIL' || threshold !== null && read !== turn.poses.length, parts),
      pair: pair.pair, parts, threshold, allowance, frames: rows, sampled_poses: turn.poses.length, read_poses: read, unmeasured_poses: turn.poses.length - read,
      motion_opened: motion, standing, ...(turnContactRead ? { motion_support: CONTACT_MOTION_SUPPORT } : {}) });
  }
  if (result.pairs.some(p => p.motion_support !== undefined)) result.limitations += CONTACT_LIMITATIONS;
  if (input.pairs.length === 0) unread(null, 'turn selection', 'no selected seam pair; turn boundary population is unavailable', required);
  result.status = result.pairs.some(p => p.motion_opened.status === 'FAIL' || p.standing.status === 'FAIL') || mandatoryUnread ? 'FAIL'
    : result.pairs.length === 0 || result.pairs.some(p => p.motion_opened.status === 'SKIP') ? 'SKIP' : 'PASS';
  return result;
}
