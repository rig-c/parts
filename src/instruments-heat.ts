import { PartsError } from './errors.ts';
import type { Raster } from './raster/types.ts';

// ---------------------------------------------------------------------------
// heat
// ---------------------------------------------------------------------------

function checkGrid(frames: readonly Raster[], first = frames[0], label = 'frames'): void {
  if (!first || frames.length === 0) {
    throw new PartsError([{ code: 'CHECK_HEAT_GRID', object: label, detail: 'no reference frame; supply at least one RGBA frame' }]);
  }
  const { width, height } = first;
  const bytes = width * height * 4;
  for (const [i, f] of frames.entries()) {
    if (!f || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0 ||
        f.width !== width || f.height !== height || f.data?.length !== bytes) {
      throw new PartsError([{ code: 'CHECK_HEAT_GRID', object: `${label}[${i}]`, detail: `got ${f?.width}x${f?.height} with ${f?.data?.length} bytes; require positive integer dimensions matching frame 0 (${width}x${height}) and four bytes per pixel` }]);
    }
  }
}

/** Each pixel's largest per-channel RGB change from frame 0 across the frames — the red channel `motion_heat.png` blends in. */
export function heatField(frames: readonly Raster[]): Uint8Array {
  checkGrid(frames);
  const f0 = frames[0];
  const n = f0.width * f0.height;
  const d = new Uint8Array(n);
  for (const f of frames) {
    for (let p = 0; p < n; p++) {
      for (let c = 0; c < 3; c++) {
        const v = Math.abs(f.data[p * 4 + c] - f0.data[p * 4 + c]);
        if (v > d[p]) d[p] = v;
      }
    }
  }
  return d;
}

/**
 * The breath alone (issue #411): each pixel's largest per-channel RGB change
 * that the breath makes, read off the idle rendered twice on one grid — with
 * its breath tracks (`withBreath`) and without them (`withoutBreath`). At
 * frame t the breath's own change at a pixel is (with_t - with_0) -
 * (without_t - without_0): motion that is the same in both renders (a keyed
 * cloth swing, a physics response to the world, a head turn) cancels, and so
 * does a constant offset the breath holds from frame 0 on, while physics that
 * the breath sets moving stays. The field is that change's largest magnitude
 * over the frames and the three channels, capped at 255 — {@link heatField}'s
 * reading when the render without the breath does not move. Both lists hold
 * the same number of frames of one size; the caller holds the grid.
 */
export function breathHeat(withBreath: readonly Raster[], withoutBreath: readonly Raster[]): Uint8Array {
  if (withBreath.length !== withoutBreath.length) {
    throw new PartsError([{ code: 'CHECK_HEAT_GRID', object: 'withoutBreath', detail: `got ${withoutBreath.length} frames; require ${withBreath.length} to match withBreath` }]);
  }
  checkGrid(withBreath, withBreath[0], 'withBreath');
  checkGrid(withoutBreath, withBreath[0], 'withoutBreath');
  const w0 = withBreath[0].data;
  const o0 = withoutBreath[0].data;
  const n = withBreath[0].width * withBreath[0].height;
  const d = new Uint8Array(n);
  withBreath.forEach((f, i) => {
    const w = f.data;
    const o = withoutBreath[i].data;
    for (let p = 0; p < n; p++) {
      for (let c = 0; c < 3; c++) {
        const k = p * 4 + c;
        const v = Math.min(255, Math.abs(w[k] - w0[k] - (o[k] - o0[k])));
        if (v > d[p]) d[p] = v;
      }
    }
  });
  return d;
}
