import { OPAQUE_ALPHA_ABOVE } from './layers-model.ts';
import type { Mask, Raster } from './raster/types.ts';
import type { PaintingEdgeOptions } from './paintingedges-contract.ts';
import type { estimateCoverage } from './paintingedges-coverage.ts';

/** Read all witnesses before restoring any pixel, then apply the frozen candidates. */
export function restorePaintingEdges(
  parts: Raster[], srcr: Raster, options: PaintingEdgeOptions, changed: Mask[],
  coverage: ReturnType<typeof estimateCoverage>,
): Array<[number, number]> {
  const { width: W, height: H } = srcr;
  const n = parts.length;
  const { visibility } = options;
  const { fill, locked, busy, supports, near, cap, declaredFigure, preSupport } = coverage;
  // Complete the existing allocation only where the final stack draws nothing.
  // Read every candidate before writes, retaining a four-connected witness in
  // the receiver's existing art and all authored soft/locked boundaries.
  const restore = fill.filter(([p, front]) => {
    if (options.figure?.data[p] !== 1 || !options.editable[front] || locked[p] === 1 ||
      options.keep?.some(m => m?.data[p] === 1) || options.feathered?.some(m => m?.data[p] === 1) ||
      (busy && !supports(front, p)) || parts.some(r => r.data[p * 4 + 3] > 0)) return false;
    const d = parts[front].data, x = p % W;
    return (x > 0 && d[(p - 1) * 4 + 3] > OPAQUE_ALPHA_ABOVE) ||
      (x + 1 < W && d[(p + 1) * 4 + 3] > OPAQUE_ALPHA_ABOVE) ||
      (p >= W && d[(p - W) * 4 + 3] > OPAQUE_ALPHA_ABOVE) ||
      (p + W < W * H && d[(p + W) * 4 + 3] > OPAQUE_ALPHA_ABOVE);
  });
  // Freeze the final rest witnesses before filling: a new write cannot supply
  // another pixel's owner. Keep the existing allocation and all soft boundaries.
  // Busy-ground figure/support policy is a separate contract.
  const figure = options.figure;
  if (!busy && figure !== undefined) {
    for (let y = 1; y + 1 < H; y++) {
      for (let x = 1; x + 1 < W; x++) {
        const p = y * W + x;
        if (locked[p] === 1 ||
          options.keep?.some(m => m?.data[p] === 1) || options.feathered?.some(m => m?.data[p] === 1)) continue;
        const neighbours = [p - 1, p + 1, p - W, p + W];
        if (![p, ...neighbours].every(q => figure.data[q] === 1 && srcr.data[q * 4 + 3] > 0)) continue;
        // PIL's integer source-over alpha, including divide-by-255 rounding.
        let alpha = 0;
        for (const part of parts) {
          const a = part.data[p * 4 + 3];
          const t = a * 255 + alpha * (255 - a) + 128;
          alpha = ((t >>> 8) + t) >>> 8;
        }
        if (alpha === 0 || alpha >= 128) continue;
        // The gap rule's distances and front-first ties, restricted to owners
        // with a four-connected witness in the assembled rest output.
        let front = -1;
        let distance = cap;
        for (let k = n - 1; k >= 0; k--) {
          if (near[k][p] < distance && neighbours.some(q => parts[k].data[q * 4 + 3] > 0)) {
            front = k;
            distance = near[k][p];
          }
        }
        // Complete an existing surface in front before adding opaque paint
        // beneath it. Without a witnessed holder, retain the gap allocation.
        for (let k = n - 1; k >= 0; k--) {
          if (parts[k].data[p * 4 + 3] > 0 && neighbours.some(q => parts[k].data[q * 4 + 3] > 0)) {
            front = k;
            break;
          }
        }
        if (front < 0 || !options.editable[front]) continue;
        // A covered edge decision can return before setting locked[p].
        if (parts.some((part, k) => k !== front && part.data[p * 4 + 3] > 0 && options.movingPair?.(front, k) === true)) continue;
        restore.push([p, front]);
      }
    }
  }
  // Busy restoration reads frozen pre-step support and pre-restoration art.
  // Neither owner allocation nor a newly restored pixel supplies a witness.
  if (declaredFigure !== undefined && preSupport !== undefined) {
    for (let p = 0; p < W * H; p++) {
      if (declaredFigure.data[p] !== 1 || srcr.data[p * 4 + 3] === 0 || locked[p] === 1 ||
        options.keep?.some(m => m?.data[p] === 1) || options.feathered?.some(m => m?.data[p] === 1)) continue;
      const x = p % W;
      const neighbours = [
        ...(x > 0 ? [p - 1] : []), ...(x + 1 < W ? [p + 1] : []),
        ...(p >= W ? [p - W] : []), ...(p + W < W * H ? [p + W] : []),
      ];
      let alpha = 0;
      for (const part of parts) {
        const a = part.data[p * 4 + 3];
        const t = a * 255 + alpha * (255 - a) + 128;
        alpha = ((t >>> 8) + t) >>> 8;
      }
      if (alpha >= 128 || (alpha > 0 && (neighbours.length !== 4 ||
        !neighbours.every(q => declaredFigure.data[q] === 1 && srcr.data[q * 4 + 3] > 0)))) continue;
      const qualifies = (k: number): boolean => options.editable[k] &&
        neighbours.some(q => preSupport[k][q] === 1) && neighbours.some(q => parts[k].data[q * 4 + 3] > 0);
      let front = -1;
      let distance = cap;
      for (let k = n - 1; k >= 0; k--) {
        if (!qualifies(k)) continue;
        if (preSupport[k][p] === 1) { front = k; break; }
        if (near[k][p] < distance) { front = k; distance = near[k][p]; }
      }
      if (front < 0 || parts.some((part, k) => k !== front &&
        (preSupport[k][p] === 1 || part.data[p * 4 + 3] > 0) && options.movingPair?.(front, k) === true)) continue;
      restore.push([p, front]);
    }
  }
  for (const [p, front] of restore) {
    const s = p * 4;
    parts[front].data.set([srcr.data[s], srcr.data[s + 1], srcr.data[s + 2], 255], s);
    visibility?.painting(parts[front], p, 'both');
    changed[front].data[p] = 1;
  }
  return restore;
}
