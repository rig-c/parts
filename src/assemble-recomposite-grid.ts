import { PartsError } from './errors.ts';
import { alphaComposite, newRaster, type Raster } from './raster/index.ts';
import { COVERED_ALPHA, ERROR_LIMIT } from './assemble-pixels.ts';
import type { PlacedPart } from './assemble-seam.ts';

function refuseGrid(object: string, detail: string): never {
  throw new PartsError([{ code: 'ASSEMBLE_RECOMPOSITE_GRID', object, detail }]);
}

export function gridPixels(W: number, H: number, object: string): number {
  if (!Number.isSafeInteger(W) || !Number.isSafeInteger(H) || W <= 0 || H <= 0 || !Number.isSafeInteger(W * H * 4)) {
    refuseGrid(object, `found ${W}x${H}; require positive integer dimensions with a safe RGBA byte length`);
  }
  return W * H;
}

export function assertRaster(raster: Raster, W: number, H: number, object: string): void {
  if (raster?.width !== W || raster.height !== H || !(raster.data instanceof Uint8ClampedArray) || raster.data.length !== W * H * 4) {
    refuseGrid(object, `found ${raster?.width}x${raster?.height} with ${raster?.data?.length} bytes; require ${W}x${H} with four RGBA bytes per pixel`);
  }
}

export function assertMask(mask: Uint8Array, W: number, H: number, object: string): void {
  if (!(mask instanceof Uint8Array) || mask.length !== W * H) {
    refuseGrid(object, `found ${mask?.length} bytes; require a Uint8Array with one byte for each of ${W}x${H} pixels`);
  }
}

export function comparisonPixels(can: Raster, srcr: Raster, inside: Uint8Array | null): number {
  const { width: W, height: H } = srcr;
  const n = gridPixels(W, H, 'source painting');
  assertRaster(srcr, W, H, 'source painting');
  assertRaster(can, W, H, 'recomposited painting');
  if (inside !== null) assertMask(inside, W, H, 'figure mask');
  return n;
}

function assertPlacedParts(parts: readonly PlacedPart[]): void {
  for (let i = 0; i < parts.length; i++) {
    const part = Object.hasOwn(parts, i) ? parts[i] : undefined;
    if (part?.record == null || part.image == null) {
      refuseGrid(`placed parts[${i}]`, 'missing part, placement record or image; require a dense stack of placed images');
    }
    const { name, x, y, w, h } = part.record;
    const object = `placed part "${name}"`;
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !Number.isSafeInteger(x + w) || !Number.isSafeInteger(y + h)) {
      refuseGrid(object, `box ${x},${y} ${w}x${h}; require safe integer rig coordinates and bounds`);
    }
    gridPixels(w, h, object);
    assertRaster(part.image, w, h, object);
  }
}

/** The parts composited in plan order onto opaque white, as `PIL.Image.alpha_composite` does it. */
export function recomposite(parts: PlacedPart[], W: number, H: number): Raster {
  gridPixels(W, H, 'recomposite canvas');
  assertPlacedParts(parts);
  let can = newRaster(W, H);
  can.data.fill(255);
  for (const { record: p, image } of parts) can = alphaComposite(can, image, p.x, p.y);
  return can;
}

/** Per rig pixel: 1 where some part has alpha above `COVERED_ALPHA`. */
export function coveredMask(parts: PlacedPart[], W: number, H: number): Uint8Array {
  return placedAlphaMask(parts, W, H, COVERED_ALPHA);
}

/** Match alphaComposite's clipping before mapping an image coordinate to a rig index. */
export function placedAlphaMask(parts: readonly PlacedPart[], W: number, H: number, above: number): Uint8Array {
  const covered = new Uint8Array(gridPixels(W, H, 'recomposite canvas'));
  assertPlacedParts(parts);
  for (const { record: p, image } of parts) {
    const x0 = Math.max(0, p.x), x1 = Math.min(W, p.x + p.w);
    const y0 = Math.max(0, p.y), y1 = Math.min(H, p.y + p.h);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (image.data[((y - p.y) * p.w + x - p.x) * 4 + 3] > above) covered[y * W + x] = 1;
      }
    }
  }
  return covered;
}

/** Per rig pixel: 1 where the recomposite's max-channel difference from the painting is above `ERROR_LIMIT` — and, with `inside` (a scene, issue #242), the pixel is the figure's. */
export function errorMask(can: Raster, srcr: Raster, inside: Uint8Array | null = null, threshold = ERROR_LIMIT): Uint8Array {
  if (!Number.isFinite(threshold)) {
    refuseGrid('recomposite error threshold', `found ${threshold}; require a finite channel difference`);
  }
  const n = comparisonPixels(can, srcr, inside);
  const err = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    if (inside !== null && inside[p] === 0) continue;
    let m = 0;
    for (let c = 0; c < 3; c++) m = Math.max(m, Math.abs(can.data[p * 4 + c] - srcr.data[p * 4 + c]));
    if (m > threshold) err[p] = 1;
  }
  return err;
}

/** The error map's colour for an uncovered error pixel: no part is there, so the page shows through. */
export const MAP_UNCOVERED: readonly [number, number, number] = [255, 0, 0];
/** … for a covered error pixel: a part is there, in a colour more than `ERROR_LIMIT` off the painting's. */
export const MAP_MISMATCHED: readonly [number, number, number] = [0, 0, 255];

/**
 * The error map, `recomposite_error_rig.png`: the rig canvas, opaque, with
 * every uncovered error pixel `MAP_UNCOVERED` (red), every covered error pixel
 * `MAP_MISMATCHED` (blue), and every other pixel the painting in grey, dimmed
 * to the top quarter of the range — `192 + floor(luma / 4)`, luma the integer
 * BT.601 `(299 R + 587 G + 114 B + 500) / 1000` truncated.
 *
 * Why the painting dimmed rather than transparent: the map is read at contact-
 * sheet size, and a red blob on nothing says a hole exists but not where on
 * the figure it is; on a faint grey figure it sits between the legs it falls
 * between. Why grey and light: no pixel of the dimmed painting can be either
 * flag colour (a grey has equal channels, and at 192..255 it is lighter than
 * both), so the two colours mean exactly the two masks. Integer arithmetic
 * only, so the bytes are deterministic.
 */
export function recompositeErrorMap(can: Raster, srcr: Raster, parts: PlacedPart[], inside: Uint8Array | null = null): Raster {
  const { width: W, height: H } = srcr;
  const covered = coveredMask(parts, W, H);
  const err = errorMask(can, srcr, inside);
  const map = newRaster(W, H);
  for (let p = 0; p < W * H; p++) {
    const s = p * 4;
    let rgb: readonly [number, number, number];
    if (err[p] === 1) rgb = covered[p] === 0 ? MAP_UNCOVERED : MAP_MISMATCHED;
    else {
      const luma = Math.floor((299 * srcr.data[s] + 587 * srcr.data[s + 1] + 114 * srcr.data[s + 2] + 500) / 1000);
      const g = 192 + Math.floor(luma / 4);
      rgb = [g, g, g];
    }
    map.data[s] = rgb[0];
    map.data[s + 1] = rgb[1];
    map.data[s + 2] = rgb[2];
    map.data[s + 3] = 255;
  }
  return map;
}
