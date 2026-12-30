import { type Point } from './config.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { GRID } from './contour.ts';
import { pyRound } from './pyfmt.ts';
import { fmtAt } from './propose-joints.ts';

/** Declared bust landmarks in rig pixels, or an explicit omission reason. */
export interface BustDraft {
  landmarks?: { apex_r: Point; apex_l: Point; cleavage?: Point };
  noBust?: string;
  /** Where a cleavage the caller derived came from (issue #1436), said in the torso's note in place of "declared". */
  cleavageFrom?: string;
}

/**
 * The cleavage a landmarks file without one gets: the crossing of the apex segment and the neck-to-hip midline,
 * on the 1/256-px contour grid. #475's clearance identity requires it on the apex segment, between the two apices;
 * a midline that crosses it nowhere inside is refused by name. The proposer calls it with its drafted neck and hip;
 * the chest-only write (issue #1436) with the config's own.
 */
export function bustCleavage(apex_r: Point, apex_l: Point, neckAt: Point, hip: Point): Point {
  const apexDeltaX = apex_l[0] - apex_r[0];
  const apexDeltaY = apex_l[1] - apex_r[1];
  const midlineDeltaX = hip[0] - neckAt[0];
  const midlineDeltaY = hip[1] - neckAt[1];
  const cross = apexDeltaX * midlineDeltaY - apexDeltaY * midlineDeltaX;
  const share = ((neckAt[0] - apex_r[0]) * midlineDeltaY - (neckAt[1] - apex_r[1]) * midlineDeltaX) / cross;
  if (!Number.isFinite(share) || share <= 0 || share >= 1) {
    throw new PartsError([{
      code: 'PROPOSE_BUST_INPUT', object: 'landmarks.cleavage',
      detail: `the neck-to-hip midline ${fmtAt(neckAt)} -> ${fmtAt(hip)} has no unique crossing inside apex_r ${fmtAt(apex_r)} -> apex_l ${fmtAt(apex_l)}. Declare cleavage explicitly or place the apices on opposite sides of the torso midline`,
    }]);
  }
  // Derived coordinates use the same fixed-point grid the contour config reader requires.
  return [
    pyRound((apex_r[0] + share * apexDeltaX) * GRID) / GRID,
    pyRound((apex_r[1] + share * apexDeltaY) * GRID) / GRID,
  ];
}

/** Read only the declared landmark fields. Geometry is checked by checkProposal's config reader. */
export function readBustLandmarks(raw: unknown): NonNullable<BustDraft['landmarks']> {
  const problems: Problem[] = [];
  const record = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  for (const key of Object.keys(record)) {
    if (!['apex_r', 'apex_l', 'cleavage'].includes(key)) problems.push({ code: 'PROPOSE_BUST_INPUT', object: `landmarks.${key}`, detail: 'is unknown. Give apex_r, apex_l and optional cleavage in rig pixels' });
  }
  for (const key of ['apex_r', 'apex_l', 'cleavage']) {
    if (!Object.hasOwn(record, key) && key in record) {
      problems.push({ code: 'PROPOSE_BUST_INPUT', object: `landmarks.${key}`, detail: 'is inherited. Declare the point directly on the landmarks object' });
      continue;
    }
    if (key === 'cleavage' && record[key] === undefined) continue;
    const value = record[key];
    if (!Array.isArray(value) || value.length !== 2 || !Object.hasOwn(value, 0) || !Object.hasOwn(value, 1) || !Number.isFinite(value[0]) || !Number.isFinite(value[1])) {
      problems.push({ code: 'PROPOSE_BUST_INPUT', object: `landmarks.${key}`, detail: `is ${JSON.stringify(value) ?? 'absent'}. A finite [x, y] point in rig pixels is required` });
    }
  }
  refuseIfAny(problems);
  return record as NonNullable<BustDraft['landmarks']>;
}
