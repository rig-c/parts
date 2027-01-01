import { isAbsolute } from 'node:path';
import type { Problem } from './errors.ts';
import { isRecord } from './check-motion-frames.ts';
import type { MotionSeamHit, MotionSeamPair } from './check-motion-cells-model.ts';

/** A frame's opening over the motion seam floor: more cells than its box, in cells, is long. */
export function openingOverFloor(hit: { px: number; cell: number; box: readonly [number, number, number, number] }): boolean {
  const long = Math.round(Math.max(hit.box[2] - hit.box[0], hit.box[3] - hit.box[1]) / hit.cell);
  return hit.px > long;
}

/** Frame indices as runs, `[0-6, 8, 13]`: the form rigc prints a frame list in. */
export function frameRuns(frames: readonly number[]): string {
  const runs: string[] = [];
  for (let i = 0; i < frames.length; ) {
    let j = i;
    while (j + 1 < frames.length && frames[j + 1] === frames[j] + 1) j++;
    runs.push(i === j ? String(frames[i]) : `${frames[i]}-${frames[j]}`);
    i = j + 1;
  }
  return `[${runs.join(', ')}]`;
}

export function localSeamSetDir(value: unknown): value is string {
  return typeof value === 'string' && !isAbsolute(value) && !value.split(/[\\/]/).includes('..');
}

export function seamPairProblems(pairs: readonly MotionSeamPair[]): Problem[] {
  const problems: Problem[] = [];
  for (const index of pairs.keys()) {
    const pair = Object.hasOwn(pairs, index) ? pairs[index] : undefined;
    if (!isRecord(pair) || typeof pair.pair !== 'string' || typeof pair.a !== 'string' || typeof pair.b !== 'string') {
      problems.push({ code: 'FRAMES_SIDECAR', object: `requested seam pairs[${index}]`, detail: 'requires a named pair with both slot names in the requested order' });
    }
  }
  return problems;
}

export function stockSeamCounts(row: Record<string, unknown>): row is Record<string, unknown> & { status: 'read' | 'skip'; drawn: number; banded: number } {
  const { drawn, banded, status } = row;
  return typeof drawn === 'number' && Number.isSafeInteger(drawn) && drawn >= 0 &&
    typeof banded === 'number' && Number.isSafeInteger(banded) && banded >= 0 && banded <= drawn &&
    (status === 'skip' || status === 'read');
}

/** Read the common stock hit geometry before flooring or counting evidence. */
export function stockSeamHit(value: unknown): MotionSeamHit | null {
  if (!isRecord(value)) return null;
  const { index, px, cell, box } = value;
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 ||
      typeof px !== 'number' || !Number.isSafeInteger(px) || px <= 0 ||
      typeof cell !== 'number' || !Number.isFinite(cell) || cell <= 0 ||
      !Array.isArray(box) || box.length !== 4) return null;
  const [left, bottom, right, top]: unknown[] = box;
  if (typeof left !== 'number' || typeof bottom !== 'number' || typeof right !== 'number' || typeof top !== 'number' ||
      ![left, bottom, right, top].every(Number.isFinite) || right <= left || top <= bottom ||
      !Number.isFinite(Math.max(right - left, top - bottom) / cell)) return null;
  return { index, px, cell, box: [left, bottom, right, top] };
}
