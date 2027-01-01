import { PartsError } from './errors.ts';
import type { Raster } from './raster/types.ts';
import type { DiffDraftBox, DiffDraftPixels } from './diffdrafts-contract.ts';
import { hasOwnFields, rasterMatches } from './diffdrafts-input.ts';

/** True when the two decoded part crops have identical dimensions and RGBA bytes. */
export function cropPixelsEqual(a: Raster, b: Raster): boolean {
  if (a.width !== b.width || a.height !== b.height || a.data.length !== b.data.length) return false;
  for (let i = 0; i < a.data.length; i++) {
    if (a.data[i] !== b.data[i]) return false;
  }
  return true;
}

function validateCrop(box: DiffDraftBox, image: Raster, side: string): void {
  if (!hasOwnFields(box, ['x', 'y', 'w', 'h'])) {
    throw new PartsError([{ code: 'DIFF_DRAFTS_INPUT', object: side, detail: 'a crop box with own x, y, w and h is required' }]);
  }
  const { x, y, w, h } = box;
  const lastX = x + Math.max(0, w - 1);
  const lastY = y + Math.max(0, h - 1);
  if (![x, y, w, h, lastX, lastY].every(Number.isSafeInteger) || w < 0 || h < 0 || !rasterMatches(image, w, h)) {
    throw new PartsError([{
      code: 'DIFF_DRAFTS_INPUT', object: side,
      detail: `box ${x},${y} ${w}x${h}; safe integer coordinates, non-negative dimensions and matching RGBA bytes are required`,
    }]);
  }
}

/** Compare in rig-pixel space. A crop is transparent black outside its box. */
export function compareRigPixels(leftBox: DiffDraftBox, leftImage: Raster, rightBox: DiffDraftBox, rightImage: Raster): DiffDraftPixels {
  validateCrop(leftBox, leftImage, 'left crop');
  validateCrop(rightBox, rightImage, 'right crop');
  const leftEndX = leftBox.x + leftBox.w;
  const leftEndY = leftBox.y + leftBox.h;
  const rightEndX = rightBox.x + rightBox.w;
  const rightEndY = rightBox.y + rightBox.h;
  const l = leftImage.data;
  const r = rightImage.data;
  let changedPx = 0;
  let colourPx = 0;
  let alphaPx = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const tally = (x: number, y: number, colour: boolean, alpha: boolean): void => {
    if (!colour && !alpha) return;
    changedPx++;
    if (colour) colourPx++;
    if (alpha) alphaPx++;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };

  // Visit only represented pixels. The first pass owns the overlap.
  for (let y = leftBox.y; y < leftEndY && leftBox.w > 0; y++) {
    const rightRow = y >= rightBox.y && y < rightEndY;
    const leftOffset = (y - leftBox.y) * leftBox.w * 4;
    const rightOffset = (y - rightBox.y) * rightBox.w * 4;
    for (let x = leftBox.x; x < leftEndX; x++) {
      const li = leftOffset + (x - leftBox.x) * 4;
      if (rightRow && x >= rightBox.x && x < rightEndX) {
        const ri = rightOffset + (x - rightBox.x) * 4;
        tally(x, y, l[li] !== r[ri] || l[li + 1] !== r[ri + 1] || l[li + 2] !== r[ri + 2], l[li + 3] !== r[ri + 3]);
      } else {
        tally(x, y, l[li] !== 0 || l[li + 1] !== 0 || l[li + 2] !== 0, l[li + 3] !== 0);
      }
    }
  }
  const tallyRight = (y: number, start: number, end: number): void => {
    const offset = (y - rightBox.y) * rightBox.w * 4;
    for (let x = start; x < end; x++) {
      const i = offset + (x - rightBox.x) * 4;
      tally(x, y, r[i] !== 0 || r[i + 1] !== 0 || r[i + 2] !== 0, r[i + 3] !== 0);
    }
  };
  for (let y = rightBox.y; y < rightEndY && rightBox.w > 0; y++) {
    if (y >= leftBox.y && y < leftEndY) {
      tallyRight(y, rightBox.x, Math.min(rightEndX, leftBox.x));
      tallyRight(y, Math.max(rightBox.x, leftEndX), rightEndX);
    } else {
      tallyRight(y, rightBox.x, rightEndX);
    }
  }
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  if (changedPx > 0 && (!Number.isSafeInteger(w) || !Number.isSafeInteger(h))) {
    throw new PartsError([{
      code: 'DIFF_DRAFTS_INPUT', object: 'changed pixel bounds',
      detail: `span ${minX},${minY} to ${maxX},${maxY}; safe integer bounds are required`,
    }]);
  }
  return {
    changed_px: changedPx,
    colour_px: colourPx,
    alpha_px: alphaPx,
    bounds: changedPx === 0 ? null : { x: minX, y: minY, w, h },
  };
}
