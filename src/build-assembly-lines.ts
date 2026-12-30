import type { PartRecord, SingleRunPad } from './parts.ts';

/**
 * One line per part whose fringe `pushBackFringe` cleared (issue #119), in
 * draw order: `  fringe pushed back: "topwear" 723 px, where the painting
 * shows "handwear_l" 460 px, "bottomwear" 257 px`. No line when no part had
 * one, so a stack the rule did not touch prints what it printed before.
 */
export function fringeLines(parts: readonly PartRecord[]): string[] {
  return parts
    .filter((p) => p.fringe_pushed_back !== undefined && p.fringe_pushed_back.length > 0)
    .map((p) => {
      const list = p.fringe_pushed_back ?? [];
      const n = list.reduce((a, q) => a + q.px, 0);
      return `  fringe pushed back: "${p.name}" ${n} px, where the painting shows ${list.map((q) => `"${q.part}" ${q.px} px`).join(', ')}`;
    });
}

/**
 * The line `assemble` prints under `one run:` when the file was padded (issue
 * #366): its size, the square and the four margins, and that `parts.json`'s
 * `single_run_pad` records them.
 */
export function singleRunPadLine(file: string, pad: SingleRunPad): string {
  const [w, h] = pad.file_size;
  return `  padded: ${file} is ${w}x${h}, centred on the ${pad.side}x${pad.side} run square (left ${pad.left}, right ${pad.side - w - pad.left}, top ${pad.top}, bottom ${pad.side - h - pad.top}); parts.json single_run_pad records it, and every part's box is in the file's pixels times scale_rig_per_source`;
}

/**
 * The scale the per-part line prints `drift=` with (issue #314): `refused_drift_px` counts the part's projection
 * candidates (`projected_core_px`, the `src=` column's second figure) refused because See-through's colour sits more
 * than the drift limit off the painting's, so it is read against them — `(<p>% of core)`, one decimal; a part with no
 * candidate has nothing to refuse and says so. No bar reads either figure (AUTHORING §5, `assemble`).
 */
export function driftShare(refused: number, core: number): string {
  return core === 0 ? '(no core)' : `(${((100 * refused) / core).toFixed(1)}% of core)`;
}
