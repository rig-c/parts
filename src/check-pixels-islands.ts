import { ART_ALPHA } from './mesh.ts';
import { connectedComponents } from './raster/components.ts';
import { alphaAbove, newFloatImage, newRaster, type Raster } from './raster/types.ts';
import { warpAffine } from './raster/warp.ts';
import type { PlacedAlpha } from './check-pixels-population.ts';

/**
 * Partition a multi-island part's raster into one raster per declared island
 * slot (`<part>`, `<part>__island2..<part>__island<N>`), ordered by descending
 * `alpha > ART_ALPHA` 4-connected component area (tie-broken by ascending
 * row-major label). Anti-aliased fringe pixels (`1 <= alpha <= ART_ALPHA`)
 * propagate from their connected island seed via 4-connected BFS over
 * `alpha > 0`, with any disconnected sub-threshold pixel assigned to the
 * nearest seed centroid so every non-transparent pixel of `image` lands in
 * exactly one island raster.
 */
export function splitPartIslands(image: Raster, count: number): Raster[] {
  if (count <= 1) return [image];
  const { width, height, data } = image;
  const cc = connectedComponents(alphaAbove(image, ART_ALPHA), 4);
  const seeds = cc.stats
    .slice(1)
    .sort((a, b) => b.area - a.area || a.label - b.label)
    .slice(0, count);
  if (seeds.length <= 1) return [image];
  const owner = new Int16Array(width * height).fill(-1);
  const labelToSeed = new Int16Array(cc.count + 1).fill(-1);
  seeds.forEach((s, idx) => {
    labelToSeed[s.label] = idx;
  });
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < width * height; i++) {
    const seedIdx = labelToSeed[cc.labels[i]];
    if (seedIdx >= 0) {
      owner[i] = seedIdx;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const cur = queue[head++];
    const seedIdx = owner[cur];
    const x = cur % width;
    const y = (cur - x) / width;
    if (x > 0) {
      const n = cur - 1;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
    if (x + 1 < width) {
      const n = cur + 1;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
    if (y > 0) {
      const n = cur - width;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
    if (y + 1 < height) {
      const n = cur + width;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
  }
  const out = Array.from({ length: count }, () => newRaster(width, height));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const p = i * 4;
      if (data[p + 3] === 0) continue;
      let idx = owner[i];
      if (idx < 0) {
        let best = 0;
        let bestD2 = Infinity;
        seeds.forEach((s, si) => {
          const dx = x - s.cx;
          const dy = y - s.cy;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = si;
          }
        });
        idx = best;
      }
      out[idx].data.set(data.subarray(p, p + 4), p);
    }
  }
  return out;
}

export function alignPlacedAlpha(placed: PlacedAlpha): PlacedAlpha {
  if (Number.isInteger(placed.x) && Number.isInteger(placed.y)) return placed;
  // Explicit anchored placement can be subpixel. Preserve premultiplied edge
  // colour while moving it onto the integer reference grid, never the PNG.
  const { image } = placed, premult = newFloatImage(image.width, image.height, 4);
  for (let i = 0; i < image.width * image.height; i++) {
    const alpha = image.data[i * 4 + 3];
    for (let c = 0; c < 3; c++) premult.data[i * 4 + c] = image.data[i * 4 + c] * alpha / 255;
    premult.data[i * 4 + 3] = alpha;
  }
  const x = Math.floor(placed.x) - 1, y = Math.floor(placed.y) - 1;
  const warped = warpAffine(premult, { sx: 1, sy: 1, tx: placed.x - x, ty: placed.y - y }, image.width + 2, image.height + 2, 'bilinear');
  const shifted = newRaster(warped.width, warped.height);
  for (let i = 0; i < shifted.width * shifted.height; i++) {
    const alpha = warped.data[i * 4 + 3];
    for (let c = 0; c < 3; c++) shifted.data[i * 4 + c] = alpha > 0 ? warped.data[i * 4 + c] * 255 / alpha : 0;
    shifted.data[i * 4 + 3] = alpha;
  }
  return { ...placed, x, y, image: shifted };
}

export function partIslandSlots(part: string, slotOrder?: readonly string[]): string[] {
  if (slotOrder === undefined || !slotOrder.includes(`${part}__island2`)) return [part];
  const out = [part];
  for (let k = 2; slotOrder.includes(`${part}__island${k}`); k++) {
    out.push(`${part}__island${k}`);
  }
  return out;
}
