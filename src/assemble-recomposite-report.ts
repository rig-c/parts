import type { Problem } from './errors.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import type { RecompositeRecord, SceneRecord } from './parts.ts';
import { pyRound } from './round.ts';
import { COVERED_ALPHA, ERROR_LIMIT, SILHOUETTE_LIMIT, WITHIN_LIMIT } from './assemble-pixels.ts';
import { HOLES_LISTED, type HoleKinds, type HoleKindSummary, type RecompositeFigures, type RecompositeHole } from './assemble-recomposite-holes.ts';

/** What a scene declaration says first on each recomposite line (issue #242): where it was read, and the figure's size against the rig's. */
export function scenePhrase(s: SceneRecord, rigPx: number): string {
  return `inside the figure (config.scene: the union of the full run's layers at alpha above ${s.figure_alpha_above}, ${s.figure_px} of ${rigPx} rig px)`;
}

export function figuresLine(f: RecompositeFigures, scene: string | null = null): string {
  return (
    `${scene === null ? '' : `${scene}: `}recomposite vs source: mean |d|=${f.meanAbs.toFixed(2)}, within ${WITHIN_LIMIT}: ${(100 * f.within).toFixed(1)}%, ` +
    `error px > ${ERROR_LIMIT}: ${f.errorPx}, uncovered error px: ${f.uncoveredErrorPx}`
  );
}

/** Issue #944: the name of `assemble`'s pinhole bar — its console line and its refusal. */
export const PINHOLES_RULE = 'ASSEMBLE_PINHOLES';

/** Issue #944: what a pinhole is, said once for the line and the refusal. */
const PINHOLE_IS = `an 8-connected opening of the flat parts stack — alpha 0 on every part, enclosed by the parts' alpha above 0 — whose every pixel the painting shows as figure, more than ${SILHOUETTE_LIMIT} off its border ring's median (max channel)`;

/**
 * Issue #944: one `ASSEMBLE_PINHOLES` refusal per pinhole, largest first — the
 * pinhole's box, its pixel count and the parts bordering it, against the bar
 * of 0 the requirements file `requirements` declares required.
 */
export function pinholeProblems(pinholes: readonly RecompositeHole[], requirements: string): Problem[] {
  return pinholes.map((h, i) => ({
    code: PINHOLES_RULE,
    object: `pinhole ${i + 1} of ${pinholes.length} at ${holeBox(h)}`,
    detail:
      `is ${h.px} px ${h.borders.length === 0 ? 'bordering no part' : `between ${h.borders.map((b) => `"${b.part}" ${b.px} px`).join(', ')}`} — ${PINHOLE_IS}; ` +
      `${requirements} declares pinholes.required: true, so 0 pinholes are required. Cover it from a layer that holds its pixels (AUTHORING, Source before scissors), or drop the declaration and the bar reports SKIP`,
  }));
}

/**
 * Issue #944: the `ASSEMBLE_PINHOLES` line under the hole lines. `null` is the
 * bar not declared — SKIP with the reason and the declaration remedy, never a
 * pass; an empty list is the declared bar met. A non-empty list never reaches
 * here: it was refused (`pinholeProblems`). Alternate sets are not measured, and
 * the PASS line names them.
 */
export function pinholesLine(pinholes: readonly RecompositeHole[] | null, alternates: readonly string[]): string {
  if (pinholes === null) return `${PINHOLES_RULE}: SKIP — not measured, not a pass: no requirements file declares pinholes.required: true; declare {"pinholes": {"required": true}} in the --requirements file (config.requirements under build) to refuse every pinhole, ${PINHOLE_IS}`;
  if (pinholes.length > 0) throw new Error(`pinholesLine: ${pinholes.length} pinhole(s) reached the PASS line; pinholeProblems refuses them`);
  return `${PINHOLES_RULE}: PASS — 0 pinholes in the base set's flat parts stack, bar 0 (pinholes.required: true)${alternates.length === 0 ? '' : `; alternate set(s) ${alternates.map((a) => `"${a}"`).join(', ')} not measured`}; a pinhole is ${PINHOLE_IS}`;
}

/** A hole's box as the part lines and refusals print a box: `x,y wxh`. */
export function holeBox(h: RecompositeHole): string {
  return `${h.x},${h.y} ${h.w}x${h.h}`;
}

/**
 * The hole lines under `figuresLine`: the count, then one line per listed
 * hole — `uncovered hole 1: 2340 px at 412,1088 30x78 (between "legwear_r"
 * 120 px, "legwear_l" 96 px)`, or `(borders no part)`.
 */
export function holeLines(f: RecompositeFigures, scene: string | null = null): string[] {
  const head = `${scene === null ? '' : `${scene}: `}uncovered holes (8-connected): ${f.holeCount}${f.holeCount > f.holes.length ? `, the largest ${f.holes.length} listed` : ''}`;
  return [
    head,
    ...f.holes.map(
      (h, i) =>
        `  uncovered hole ${i + 1}: ${h.px} px at ${holeBox(h)} (${h.borders.length === 0 ? 'borders no part' : `between ${h.borders.map((b) => `"${b.part}" ${b.px} px`).join(', ')}`})`,
    ),
  ];
}

/**
 * The summary line under `holeLines` (issue #351): partitions `uncoveredErrorPx`
 * into pixels where no See-through layer has `alpha > 8` (`noLayer`, repaired
 * only by `assemble.patches`) and pixels where a layer has `alpha > 8` (`betweenLayers`).
 */
export function holeKindsLine(k: HoleKinds, scene: string | null = null): string {
  const fmt = (s: HoleKindSummary): string =>
    s.px === 0 || s.largest === null
      ? '0 px'
      : `${s.px} px in ${s.count} component(s) (largest ${s.largest.px} px at ${s.largest.x},${s.largest.y} ${s.largest.w}x${s.largest.h})`;
  return (
    `${scene === null ? '' : `${scene}: `}uncovered error by cause: no layer (alpha <= ${OPAQUE_ALPHA_ABOVE} on every layer; only assemble.patches from the painting can cover): ${fmt(k.noLayer)}; ` +
    `on a layer (alpha > ${OPAQUE_ALPHA_ABOVE} on a layer, below covered alpha ${COVERED_ALPHA} in the parts): ${fmt(k.betweenLayers)}`
  );
}

/** The `parts.json` `recomposite` block: the four figures, the limits they were measured at, and the listed holes. */
export function recompositeRecord(f: RecompositeFigures): RecompositeRecord {
  return {
    mean_abs: pyRound(f.meanAbs, 3),
    within_limit: WITHIN_LIMIT,
    within_share: pyRound(f.within, 4),
    error_limit: ERROR_LIMIT,
    error_px: f.errorPx,
    covered_alpha: COVERED_ALPHA,
    uncovered_error_px: f.uncoveredErrorPx,
    hole_count: f.holeCount,
    holes_listed: HOLES_LISTED,
    holes: f.holes.map((h) => ({ px: h.px, x: h.x, y: h.y, w: h.w, h: h.h, borders: h.borders.map((b) => ({ part: b.part, px: b.px })) })),
  };
}
