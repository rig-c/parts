import { checkRow } from './checkrow.ts';
import type { Problem } from './errors.ts';
import { MOTION_SEAM_LINE } from './check-motion-bars.ts';
import { MOTION_SEAM_REQUIRED_CODE, MOTION_CELLS_FILE, type MotionSeamPair, type MotionSeamClass, type MotionSeamLine, type MotionBackgroundRow, type MotionCellSidecar, type MotionSeamRequired, type MotionOpenFrame, type MotionOpenCell } from './check-motion-cells-model.ts';
import { frameRuns } from './check-motion-seam-input.ts';
import { hashMotionSeamCellSidecar } from './check-motion-cells-sidecar.ts';

/** A declared pair's class: a proven root first, then a limb joint, otherwise its explicit declaration. */
export function motionSeamClass(p: MotionSeamPair): MotionSeamClass {
  if (p.root !== undefined) return 'body-root';
  return p.declared.some((d) => d.startsWith('config.limbs.')) ? 'internal-joint' : 'explicit';
}

/**
 * Issue #941: the bar `seam_over_motion.required: true` declares — 0 background cells (rigc's `gapOpen`: gap cells
 * inside the carried setup-overlap band where the whole skeleton composite has alpha 0) on every frame of every
 * animation, for every declared pair: body-root, internal-joint and explicit. No floor, no sample. A line or a pair
 * that measured nothing is refused too, since a SKIP is never a pass. Problems are pushed, one per pair and
 * animation (with its worst frame) and one per pair or line not measured; the block is returned.
 */
export function motionSeamRequired(line: MotionSeamLine, rows: readonly MotionBackgroundRow[], requirements: string, problems: Problem[], cellEvidence: MotionCellSidecar = { spec: 'rig-parts-seam-cells/1', frames: [] }): MotionSeamRequired {
  const before = problems.length;
  const why = `${requirements} declares seam_over_motion.required: true, so 0 background px is required on every frame of every declared seam pair`;
  const refuse = (object: string, detail: string): void => { problems.push({ code: MOTION_SEAM_REQUIRED_CODE, object, detail }); };
  if (line.status === 'SKIP' && line.rows.length === 0 && line.pairs.every((p) => p.unread === undefined)) {
    refuse(MOTION_SEAM_LINE, `is SKIP — ${String(line.reason)}; nothing was measured, which is not a pass: ${why}. Declare the pairs (config.limbs, config.motion_seams, a --requirements seam) and an animation, or drop the declaration`);
  }
  const out: MotionSeamRequired['pairs'] = [];
  for (const p of line.pairs) {
    const cls = motionSeamClass(p);
    const label = `${cls} seam "${p.pair}"`;
    let frames = 0;
    let open = 0;
    let max = 0;
    const openFrames: MotionOpenFrame[] = [];
    if (p.unread !== undefined) refuse(label, `is not read — ${p.unread}; ${why}`);
    else for (const animation of line.animations) {
      const matches = rows.filter(x => x.pair === p.pair && x.animation === animation);
      const r = matches[0];
      if (matches.length > 1) {
        refuse(`${label} in "${animation}"`, `has ${matches.length} returned readings; one pair-animation reading is required: ${why}`);
        continue;
      }
      if (r === undefined || r.status !== 'read' || r.banded === 0) {
        refuse(`${label} in "${animation}"`, `${r === undefined ? 'has no returned reading' : `rigc read no band on any of the ${r.drawn} frame(s) both slots draw (status ${r.status})`}; not measured is not a pass: ${why}`);
        continue;
      }
      frames += r.frames;
      open += r.hits.length;
      if (r.hits.length === 0) continue;
      for (const hit of r.hits) if (hit.cells !== undefined) {
        const cellsIndex = cellEvidence.frames.length;
        cellEvidence.frames.push({ ...checkRow('seam_cells.frames', 'pair', false, [p.a, p.b]), pair: p.pair,
          animation, index: hit.index, time: hit.time, px: hit.px, cell: hit.cell, box: hit.box, cells: hit.cells });
        const classes = motionCellClasses(hit.cells);
        openFrames.push({ ...checkRow('SEAM_OVER_MOTION.required.pairs[].open_frames', 'pair', false, [p.a, p.b]),
          animation, index: hit.index, time: hit.time, px: hit.px, cell: hit.cell, box: hit.box, classes, cells_index: cellsIndex });
      }
      const worst = r.hits.reduce((b, h) => (h.px > b.px || (h.px === b.px && h.index < b.index) ? h : b));
      max = Math.max(max, worst.px);
      refuse(`${label} in "${animation}" at frame ${worst.index} (t = ${worst.time}s)`,
        `background on ${r.hits.length} of ${r.frames} frame(s) read ${frameRuns(r.hits.map((h) => h.index))}: found ${worst.px} px (rigc gapOpen cells of ${worst.cell} world units, world box [${worst.box.join(', ')}]) on the worst frame, 0 required; ${why}`);
    }
    out.push({ ...checkRow('SEAM_OVER_MOTION.required.pairs', 'pair', open > 0, [p.a, p.b]), pair: p.pair, class: cls, frames, background_frames: open, max_px: max,
      ...(openFrames.length === 0 ? {} : { open_frames: openFrames }) });
  }
  const failed = problems.length - before;
  return { status: failed === 0 ? 'PASS' : 'FAIL', mode: 'gap-open', bar_px: 0, pairs: out, failed,
    ...(cellEvidence.frames.length === 0 ? {} : { cells: { path: MOTION_CELLS_FILE, sha256: hashMotionSeamCellSidecar(cellEvidence) } }) };
}

/** The inline partition counts the same cells as the sidecar, including unresolved setup slots. */
function motionCellClasses(cells: readonly MotionOpenCell[]): MotionOpenFrame['classes'] {
  const counts = { figure: 0, background: 0, other: 0 };
  for (const cell of cells) counts[cell.class]++;
  return counts;
}

/** Issue #941: the console line for the required block. */
export function motionSeamRequiredLine(r: MotionSeamRequired): string {
  const frames = r.pairs.reduce((n, p) => n + p.frames, 0);
  const classes = (['body-root', 'internal-joint', 'explicit'] as const).map((c) => `${r.pairs.filter((p) => p.class === c).length} ${c}`).join(', ');
  return `${MOTION_SEAM_LINE} required: ${r.status} — ${r.pairs.length} declared pair(s) (${classes}), ${frames} pair-frame(s) read, every frame of every animation: ${r.failed === 0 ? '0 background px on every frame' : `${r.failed} refusal(s)`}, bar 0 px (rigc gapOpen, no floor; seam_over_motion.required: true)`;
}
