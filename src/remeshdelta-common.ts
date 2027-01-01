import { GRID, MAX_SIDE, snap } from './contour-sampling.ts';

export const ekey = (a: number, b: number): string => (a < b ? `${a}:${b}` : `${b}:${a}`);

export function onReplayGrid(x: number, y: number): boolean {
  return Math.abs(snap(x)) <= MAX_SIDE * GRID && Math.abs(snap(y)) <= MAX_SIDE * GRID;
}

export function meshObject(part: string): string {
  return `rig.json skins.default.${part}.${part}`;
}

/** Thrown inside the replay; caught by the replay entry and turned into its problem. */
export class OpRefused extends Error {
  constructor(
    readonly code: string,
    readonly at: string,
    readonly why: string,
  ) {
    super(why);
  }
}
