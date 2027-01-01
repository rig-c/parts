import { newRaster, type Raster, RasterError } from './types.ts';

/** `((a >> 8) + a) >> 8` — PIL's divide-by-255 for the alpha compositor. */
function shiftForDiv255(a: number): number {
  return ((a >>> 8) + a) >>> 8;
}

const PRECISION_BITS = 7;

/**
 * `PIL.Image.alpha_composite` / `Image.alpha_composite(im, dest=(x, y))`:
 * straight-alpha "over" of `src` onto a copy of `dst` with `src`'s top-left
 * at (x, y), in PIL's own integer arithmetic (7-bit precision colour weights,
 * divide-by-255 by shift). Pixels of `src` that fall outside `dst` are clipped;
 * `dst` itself is not modified. Measured bit-exact against Pillow 12.2.0 over
 * 24,296 samples.
 */
export function alphaComposite(dst: Raster, src: Raster, x = 0, y = 0): Raster {
  if (!Number.isInteger(x) || !Number.isInteger(y)) {
    throw new RasterError(`alphaComposite: offset ${x},${y} is not integral`);
  }
  const out: Raster = { width: dst.width, height: dst.height, data: new Uint8ClampedArray(dst.data) };
  const sxStart = Math.max(0, -x);
  const syStart = Math.max(0, -y);
  const sxEnd = Math.min(src.width, dst.width - x);
  const overlapH = Math.min(dst.height, y + src.height) - Math.max(0, y);
  const syEnd = syStart + overlapH;
  if (sxStart >= sxEnd || overlapH <= 0) return out;

  const srcData = src.data;
  const outData = out.data;
  const rowBytes = (sxEnd - sxStart) * 4;
  for (let sy = syStart; sy < syEnd; sy++) {
    const srcRow = (sy * src.width + sxStart) * 4;
    const dstRow = ((sy + y) * dst.width + (sxStart + x)) * 4;
    const srcRowEnd = srcRow + rowBytes;
    for (let s = srcRow, d = dstRow; s < srcRowEnd; s += 4, d += 4) {
      const sa = srcData[s + 3];
      if (sa === 0) continue;
      const da = outData[d + 3];
      const blend = da * (255 - sa);
      if (blend === 0) {
        // An opaque source or transparent destination gives full weight to src.
        outData[d] = srcData[s];
        outData[d + 1] = srcData[s + 1];
        outData[d + 2] = srcData[s + 2];
        outData[d + 3] = sa;
        continue;
      }
      const outa255 = sa * 255 + blend;
      const coef1 = Math.floor((sa * 255 * 255 * (1 << PRECISION_BITS)) / outa255);
      const coef2 = 255 * (1 << PRECISION_BITS) - coef1;
      for (let c = 0; c < 3; c++) {
        const t = srcData[s + c] * coef1 + outData[d + c] * coef2;
        outData[d + c] = shiftForDiv255(t + (0x80 << PRECISION_BITS)) >>> PRECISION_BITS;
      }
      outData[d + 3] = shiftForDiv255(outa255 + 0x80);
    }
  }
  return out;
}

/** The `w`x`h` window of `src` at (x, y). A window reaching outside `src` is refused, not padded. */
export function crop(src: Raster, x: number, y: number, w: number, h: number): Raster {
  if (![x, y, w, h].every(Number.isInteger) || w < 0 || h < 0) {
    throw new RasterError(`crop: window ${x},${y} ${w}x${h} is not four integers with a non-negative size`);
  }
  if (x < 0 || y < 0 || x + w > src.width || y + h > src.height) {
    throw new RasterError(`crop: window ${x},${y} ${w}x${h} reaches outside the ${src.width}x${src.height} raster`);
  }
  const out = newRaster(w, h);
  for (let r = 0; r < h; r++) {
    out.data.set(src.data.subarray(((y + r) * src.width + x) * 4, ((y + r) * src.width + x + w) * 4), r * w * 4);
  }
  return out;
}

/** `src` with `left`/`top`/`right`/`bottom` pixels of `fill` added round it (`np.pad` with a constant). */
export function pad(
  src: Raster,
  left: number,
  top: number,
  right: number,
  bottom: number,
  fill: readonly [number, number, number, number],
): Raster {
  if (![left, top, right, bottom].every((v) => Number.isInteger(v) && v >= 0)) {
    throw new RasterError(`pad: margins ${left},${top},${right},${bottom} are not four non-negative integers`);
  }
  const out = newRaster(src.width + left + right, src.height + top + bottom);
  const pixels = new Uint32Array(out.data.buffer);
  if (pixels.length > 0) {
    // Let the clamped view convert one pixel, then repeat its native byte order.
    out.data.set(fill);
    if (pixels[0] !== 0) pixels.fill(pixels[0], 1);
  }
  for (let r = 0; r < src.height; r++) {
    out.data.set(src.data.subarray(r * src.width * 4, (r + 1) * src.width * 4), ((r + top) * out.width + left) * 4);
  }
  return out;
}
