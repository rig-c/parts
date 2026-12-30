import { PartsError } from './errors.ts';
import type { readClassifiedPlateMask } from './platecomponents.ts';
import { newRaster, type Raster } from './raster/types.ts';

/** The `grid_transform` object's keys, in the order they are written. */
export const CORE_GRID_TRANSFORM_KEYS = ['source', 'padded', 'pad', 'pad_fill', 'mask_pad_fill', 'inverse'] as const;

export interface CoreGridTransform {
  source: [number, number];
  padded: [number, number];
  pad: [0, 0];
  pad_fill: 'edge-replicate';
  mask_pad_fill: 'zero';
  inverse: 'crop';
}

/** One byte per painting pixel, 1 inside the figure. */
export interface FigureMask {
  width: number;
  height: number;
  inside: Uint8Array;
  classification?: ReturnType<typeof readClassifiedPlateMask>['classification'];
}

function validGrid(width: number, height: number): boolean {
  return Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0 &&
    Number.isSafeInteger(Math.ceil(width / 8) * 8 * Math.ceil(height / 8) * 8 * 4);
}

function gridError(object: string, detail: string): never {
  throw new PartsError([{ code: 'PLATE_MASK_GRID', object, detail }]);
}

function checkRaster(r: Raster, object: string): void {
  if (!validGrid(r.width, r.height) || r.data?.length !== r.width * r.height * 4) {
    gridError(object, `is ${r.width}x${r.height} with ${r.data?.length} bytes; a positive integer grid with four bytes per pixel is required`);
  }
}

/** The pad-to-8 transform for an off-grid painting on the `core` background graph; `undefined` when already a multiple of 8. */
export function coreGridTransform(width: number, height: number): CoreGridTransform | undefined {
  if (!validGrid(width, height)) gridError('core grid', `is ${width}x${height}; positive integer dimensions with a safe padded RGBA size are required`);
  if (width % 8 === 0 && height % 8 === 0) return undefined;
  return {
    source: [width, height],
    padded: [Math.ceil(width / 8) * 8, Math.ceil(height / 8) * 8],
    pad: [0, 0],
    pad_fill: 'edge-replicate',
    mask_pad_fill: 'zero',
    inverse: 'crop',
  };
}

/** Validate a recorded `grid_transform` against the bound painting's `width`x`height` and key order. */
export function isCoreGridTransform(value: unknown, width: number, height: number): value is CoreGridTransform {
  if (!validGrid(width, height)) return false;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v);
  if (keys.length !== CORE_GRID_TRANSFORM_KEYS.length || CORE_GRID_TRANSFORM_KEYS.some((key, i) => keys[i] !== key)) return false;
  const pair = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && Object.hasOwn(p, 0) && Object.hasOwn(p, 1) && Number.isSafeInteger(p[0]) && Number.isSafeInteger(p[1]);
  if (!pair(v.source) || !pair(v.padded) || !pair(v.pad)) return false;
  const expected = coreGridTransform(width, height);
  if (expected === undefined) return false;
  return (
    v.source[0] === expected.source[0] &&
    v.source[1] === expected.source[1] &&
    v.padded[0] === expected.padded[0] &&
    v.padded[1] === expected.padded[1] &&
    v.pad[0] === 0 &&
    v.pad[1] === 0 &&
    v.pad_fill === 'edge-replicate' &&
    v.mask_pad_fill === 'zero' &&
    v.inverse === 'crop'
  );
}

/**
 * Pad an off-grid painting and its grown mask to the next multiple of 8 on
 * the right and bottom (`pad: [0, 0]`): the painting replicates its right and
 * bottom edges (`edge-replicate`), and the mask pads with `0` (kept as
 * context, never inside the hole). On-grid paintings return unchanged with no
 * transform.
 */
export function prepareCoreGrid(painting: Raster, mask: FigureMask): { painting: Raster; mask: FigureMask; transform?: CoreGridTransform } {
  checkRaster(painting, 'core painting');
  if (mask.width !== painting.width || mask.height !== painting.height || mask.inside?.length !== painting.width * painting.height) {
    gridError('core mask', `is ${mask.width}x${mask.height} with ${mask.inside?.length} bytes; the painting grid ${painting.width}x${painting.height} with one byte per pixel is required`);
  }
  const transform = coreGridTransform(painting.width, painting.height);
  if (transform === undefined) return { painting, mask };
  const [W, H] = transform.source;
  const [paddedW, paddedH] = transform.padded;
  const paddedPainting = newRaster(paddedW, paddedH);
  for (let y = 0; y < paddedH; y++) {
    const sy = Math.min(y, H - 1);
    for (let x = 0; x < paddedW; x++) {
      const sx = Math.min(x, W - 1);
      const src = (sy * W + sx) * 4;
      const dst = (y * paddedW + x) * 4;
      paddedPainting.data.set(painting.data.subarray(src, src + 4), dst);
    }
  }
  const paddedMask: FigureMask = { width: paddedW, height: paddedH, inside: new Uint8Array(paddedW * paddedH) };
  for (let y = 0; y < H; y++) {
    paddedMask.inside.set(mask.inside.subarray(y * W, (y + 1) * W), y * paddedW);
  }
  return { painting: paddedPainting, mask: paddedMask, transform };
}

/** Crop a padded `core` output back to the painting's exact `source` grid at `transform.pad` (`[0, 0]`). */
export function cropCoreGrid(padded: Raster, transform: CoreGridTransform): Raster {
  checkRaster(padded, 'core output');
  if (!isCoreGridTransform(transform, transform?.source?.[0], transform?.source?.[1]) ||
      padded.width !== transform.padded[0] || padded.height !== transform.padded[1]) {
    gridError('core crop', `got ${JSON.stringify(transform)}; a pad-to-8 transform matching the ${padded.width}x${padded.height} output is required`);
  }
  const [W, H] = transform.source;
  const [padX, padY] = transform.pad;
  const out = newRaster(W, H);
  for (let y = 0; y < H; y++) {
    const src = ((y + padY) * padded.width + padX) * 4;
    out.data.set(padded.data.subarray(src, src + W * 4), y * W * 4);
  }
  return out;
}
