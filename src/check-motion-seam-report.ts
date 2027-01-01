import { checkRow } from './checkrow.ts';
import type { Problem } from './errors.ts';
import { round3 } from './check-motion-frames.ts';
import { MOTION_SEAM_FLOOR, type MotionSeamPair, type MotionSeamRow, type MotionSeamLine, type MotionUnmeasuredRoot } from './check-motion-cells-model.ts';
import { frameRuns } from './check-motion-seam-input.ts';

/** Share the existing non-root warning and active root failure predicates. */
export function motionSeamFinding(root: boolean, status: string, banded: number, opens: number): boolean {
  return opens > 0 && (!root || (status === 'read' && banded > 0));
}

/** Only active proven roots gate gapOpen plus UNDER-owned ghost; existing warnings/floor are unchanged. */
export function motionSeamLine(pairs: MotionSeamPair[], animations: string[], fps: number, rows: MotionSeamRow[], reason?: string, problems: Problem[] = [], unmeasuredRoots: readonly MotionUnmeasuredRoot[] = []): MotionSeamLine {
  const roots = pairs.filter(p => p.root !== undefined);
  const rootNames = new Set(roots.map(p => p.pair));
  const warnings = rows.filter((r) => !rootNames.has(r.pair) && r.opens.length > 0).length;
  const failed = rows.filter(r => rootNames.has(r.pair) && r.status === 'read' && r.banded > 0 && r.opens.length > 0);
  for (const row of failed) {
    const h = row.worst;
    problems.push({ code: 'CHECK_SEAM_OVER_MOTION', object: 'body-root seam "' + row.pair + '" in "' + row.animation + '"',
      detail: h === undefined
        ? 'opens on frames ' + frameRuns(row.opens) + ', max ' + row.max_px + ' cells; no above-floor root hit metadata was returned'
        : h.kind + ' at frame ' + h.index + ' (t = ' + h.index / fps + 's): ' + h.px + ' cells, cell ' + h.cell + ', world box [' + h.box.join(', ') + ']; at most ' + Math.round(Math.max(h.box[2] - h.box[0], h.box[3] - h.box[1]) / h.cell) + ' cells, the unchanged one-cell floor, is required' });
  }
  const missing = roots.flatMap(p => animations.length === 0 ? ['"' + p.pair + '": no animation'] : animations.flatMap(a => {
    const row = rows.find(r => r.pair === p.pair && r.animation === a);
    return row?.status === 'read' && row.banded > 0 ? [] : ['"' + p.pair + '" in "' + a + '": ' + (p.unread ?? (row === undefined ? 'no returned reading' : 'no band on any frame'))];
  }));
  const unmeasured = unmeasuredRoots.map(root => ({ ...root, ...checkRow('SEAM_OVER_MOTION.roots.unmeasured', 'part', false, [root.part]), candidates: [...root.candidates] }));
  const rootReasons = [...missing, ...unmeasured.map(root => 'root pair for ' + root.limb + ': ' + root.reason)];
  const rootGate: MotionSeamLine['roots'] = roots.length === 0 && unmeasured.length === 0 ? undefined : {
    status: failed.length > 0 ? 'FAIL' : rootReasons.length > 0 || reason !== undefined ? 'SKIP' : 'PASS',
    mode: 'gap-open+under-ghost', ghost_owner: 'resolved-draw-order',
    pairs: roots.map(p => p.pair), failed: failed.length,
    ...(rootReasons.length === 0 && reason === undefined ? {} : { reason: unmeasured.length === 0 ? (reason ?? missing.join('; ')) : [reason, ...rootReasons].filter(r => r !== undefined).join('; ') }),
    ...(unmeasured.length === 0 ? {} : { unmeasured }),
  };
  const read = rows.some((r) => r.status === 'read' && r.banded > 0);
  const legacySkipWhy =
    reason ??
    (pairs.length === 0 && unmeasured.length > 0 ? rootGate?.reason : undefined) ??
    (read
      ? undefined
      : pairs.every((p) => p.unread !== undefined)
        ? `no declared pair is read: ${pairs.map((p) => `"${p.pair}" ${String(p.unread)}`).join('; ')}`
        : `rigc read no band on any frame of any declared pair in any animation — nothing measured, which is not a seam that held`);
  // The renderer reader requires one row per animation for every pair with both slots available.
  const partial = pairs.some(p => p.unread !== undefined) || rows.some(r => r.status === 'skip' || r.banded <= 0);
  const status = rootGate?.status === 'FAIL' ? 'FAIL'
    : legacySkipWhy !== undefined ? 'SKIP' : warnings > 0 ? 'WARN' : partial ? 'SKIP' : 'CLEAR';
  return {
    status,
    ...(status === 'SKIP' ? { reason: legacySkipWhy ?? 'one or more declared pair/animation readings are unmeasured' } : {}),
    fps,
    floor: MOTION_SEAM_FLOOR,
    pairs: pairs.map(p => ({ ...p, ...checkRow('SEAM_OVER_MOTION.pairs', 'pair', false, [p.a, p.b]) })),
    animations,
    warnings,
    rows: rows.map(r => {
      const pair = pairs.find(p => p.pair === r.pair);
      const unique = pair !== undefined && pairs.filter(p => p.pair === r.pair).every(p => p.a === pair.a && p.b === pair.b);
      return { ...r, ...checkRow('SEAM_OVER_MOTION.rows', unique ? 'pair' : 'rig', motionSeamFinding(rootNames.has(r.pair), r.status, r.banded, r.opens.length), unique ? [pair.a, pair.b] : []) };
    }),
    ...(rootGate === undefined ? {} : { roots: rootGate }),
  };
}

/** One informational line per observed pair/animation; missing readings are named SKIP. */
export function motionJointContactLines(line: MotionSeamLine): string[] {
  if (line.rows.length === 0) return ['JOINT_CONTACT: SKIP — ' + (line.reason ?? 'no sampled pair/animation reading')];
  const lines = line.rows.map(row => {
    const c = row.joint_contact;
    const head = 'JOINT_CONTACT: "' + row.pair + '" in "' + row.animation + '"';
    if (c === undefined || c.status === 'SKIP') return head + ': SKIP — ' + (c?.reason ?? 'no contact observation');
    return head + ', joint ' + (c.joints.length === 0 ? 'unavailable' : c.joints.map(n => JSON.stringify(n)).join(', ')) +
      ': joined ' + c.joined + ', separated ' + c.separated + ', unavailable ' + c.unavailable + ' frame(s)' +
      (c.reasons.length === 0 ? '' : '; ' + c.reasons.map(r => r.reason + (r.frames === undefined ? '' : ' on frames ' + frameRuns(r.frames))).join('; ')) + '; report only';
  });
  for (const pair of line.pairs) if (!line.rows.some(row => row.pair === pair.pair)) lines.push('JOINT_CONTACT: "' + pair.pair + '": SKIP — ' + (pair.unread ?? line.reason ?? 'no sampled animation'));
  return lines;
}

/** One warning as the console prints it (issue #493's form, the floor's clause after it). */
export function motionSeamWarnText(r: MotionSeamRow): string {
  const pose = r.pose_at_worst;
  const evidence = pose === undefined ? '' : `; worst frame ${pose.index} (t = ${pose.time}s), ${pose.joints.map(j => `bone "${j.bone}" parent ${JSON.stringify(j.parent)} world ${j.world_x_axis_degrees === null ? 'unavailable' : round3(j.world_x_axis_degrees) + 'deg'}; relative setup axis ${j.parent_relative_setup_axis_delta_degrees_mod360 === null ? 'unavailable' : round3(j.parent_relative_setup_axis_delta_degrees_mod360) + 'deg modulo360'}, static range ${JSON.stringify(j.static_range)} (${j.comparison}${j.reason === undefined ? '' : ': ' + j.reason})`).join(' | ')}`;
  return `WARN seam "${r.pair}" opens on ${r.opens.length} frame(s) ${frameRuns(r.opens)} max ${r.max_px} px in "${r.animation}" — over the one-cell floor${r.under_floor.length === 0 ? '' : `, ${r.under_floor.length} more frame(s) one cell thick not reported`}${evidence}`;
}
