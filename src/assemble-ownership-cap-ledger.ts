import { PartsError } from './errors.ts';
import type { CapRecord } from './parts.ts';

/**
 * Issue #603: which count of a cap record each pixel of its box was counted in — {@link CAP_FROM_LAYER} and the
 * constants after it, 0 where the pixel is off the disc or was counted missing (the cap wrote no pixel there) — the
 * box's pixel (i, j) at `codes[j * box[2] + i]`, rig pixel `(box[0] + i, box[1] + j)`.
 */
export interface CapFrom {
  box: [number, number, number, number];
  codes: Uint8Array;
}
/** Issue #603: a {@link CapFrom} code per count of {@link CapRecord} a pixel the cap wrote or kept was counted in. */
export const CAP_FROM_LAYER = 1;
export const CAP_FROM_IMAGE = 2;
export const CAP_FROM_UPPER = 3;
export const CAP_FROM_LOWER = 4;
export const CAP_FROM_LOWER_KEPT = 5;

const counterForCode = [
  null, 'layer_px', 'image_px', 'upper_px', 'lower_px', 'lower_kept_px',
] as const;

function refuseLedger(object: string, detail: string): never {
  throw new PartsError([{ code: 'ASSEMBLE_CAP_LEDGER', object, detail }]);
}

export function assertCapLedger(from: CapFrom, object: string): void {
  if (from == null || !Object.hasOwn(from, 'box') || !Object.hasOwn(from, 'codes') ||
    !Array.isArray(from.box) || from.box.length !== 4) {
    refuseLedger(object, 'missing, inherited or non-integral cap data; require an own [x, y, w, h] box of four safe integers and an own codes buffer');
  }
  for (let i = 0; i < from.box.length; i++) {
    if (!Object.hasOwn(from.box, i) || !Number.isSafeInteger(from.box[i])) {
      refuseLedger(object, `cap box index ${i} holds ${from.box[i]}; require an own safe integer coordinate or extent`);
    }
  }
  const [x, y, w, h] = from.box;
  if (w < 0 || h < 0 || !Number.isSafeInteger(x + w) || !Number.isSafeInteger(y + h) ||
    !Number.isSafeInteger(w * h) || !(from.codes instanceof Uint8Array) || from.codes.length !== w * h) {
    refuseLedger(object, `cap box ${x},${y} ${w}x${h} has ${from.codes?.length} codes; require safe bounds, a non-negative area and one byte per pixel`);
  }
}

export function capCodeAt(from: CapFrom, index: number, object: string): number {
  const code = from.codes[index];
  if (!(code >= 0 && code <= CAP_FROM_LOWER_KEPT)) {
    refuseLedger(object, `cap pixel index ${index} has code ${code}; require 0 (no pixel) or a cap ownership code from ${CAP_FROM_LAYER} to ${CAP_FROM_LOWER_KEPT}`);
  }
  return code;
}

/**
 * Issues #603/#637: ownership or set exclusion cleared rig pixel `(x, y)` of a lower segment's part; when the cap wrote or kept it,
 * move it from the count it was in to `excluded_px`, so the record's counts are the PNG's. A pixel off the cap's disc,
 * or one the cap counted missing (it wrote none), changes nothing.
 */
export function excludeCapPixel(cap: CapRecord, from: CapFrom, x: number, y: number): void {
  const object = 'cap pixel exclusion';
  assertCapLedger(from, object);
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) {
    refuseLedger(object, `found ${x},${y}; require safe integer rig coordinates`);
  }
  const [bx, by, bw, bh] = from.box;
  if (x < bx || y < by || x >= bx + bw || y >= by + bh) return;
  const i = (y - by) * bw + (x - bx);
  const key = counterForCode[capCodeAt(from, i, object)];
  if (key === null) return;
  const count = cap[key];
  if (!Object.hasOwn(cap, key) || count === undefined || !Number.isSafeInteger(count) || count <= 0) {
    refuseLedger(object, `pixel ${x},${y} names ${key}, which is ${count}; require an own positive integer count for the recorded source`);
  }
  const excluded = cap.excluded_px ?? 0;
  if ((cap.excluded_px !== undefined && !Object.hasOwn(cap, 'excluded_px')) ||
    !Number.isSafeInteger(excluded) || excluded < 0 || !Number.isSafeInteger(excluded + 1)) {
    refuseLedger(object, `excluded_px is ${cap.excluded_px}; require a non-negative own integer count with room for one more pixel`);
  }
  from.codes[i] = 0;
  cap[key] = count - 1;
  // Without a shape, upper_px is written only above 0 (issue #557).
  if (key === 'upper_px' && cap.upper_px === 0 && cap.shape === undefined) delete cap.upper_px;
  cap.excluded_px = excluded + 1;
}
