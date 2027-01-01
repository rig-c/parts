import { foreignPaintingReceiver } from './paintingowner.ts';
import type { Raster } from './raster/types.ts';
import type { PaintingEdgeOptions, PaintingEdgeResult } from './paintingedges-contract.ts';
import { checkEdgeInputs } from './paintingedges-input.ts';
import { applyPaintingEdges } from './paintingedges-plan.ts';

export {
  EDGE_RADIUS, EDGE_OWNER_ALPHA, EDGE_CONTRAST, PAINTING_ALLOCATION_FILE, PAINTING_EDGE_COVERAGE_TRANSFER,
  type PaintingEdgeSkips, type PaintingEdgeResult, type PaintingAllocationReading, type PaintingAllocationEvent, type PaintingEdgeOptions,
} from './paintingedges-contract.ts';

/** Apply the owner-aware plan after evaluating clean fallback on scratch art. */
export function paintingEdges(parts: Raster[], srcr: Raster, options: PaintingEdgeOptions): PaintingEdgeResult {
  checkEdgeInputs(parts, srcr, options);
  const { owner: allocation, visibility } = options;
  if (allocation === undefined) return applyPaintingEdges(parts, srcr, options);
  const scratch = parts.map(r => {
    const copy = { ...r, data: new Uint8ClampedArray(r.data) };
    visibility?.clone(r, copy);
    return copy;
  });
  const decisions: Array<{ p: number; front: number; behind: number; alpha: number }> = [];
  const old = applyPaintingEdges(scratch, srcr, { ...options, owner: undefined, written: undefined }, undefined,
    (q, alpha) => decisions.push({ p: q.p, front: q.front, behind: q.behind, alpha }));
  const defects = new Uint8Array(srcr.width * srcr.height);
  // Survival is read at this edge pass's post-restoration output. Later
  // assembly stages may replace a writer; they are outside this predicate.
  for (const { p, front, behind, alpha } of decisions) {
    const owner = allocation.pixels[p];
    if (owner < 0) continue;
    const offset = p * 4;
    if (old.changed[front].data[p] === 1 && scratch[front].data[offset + 3] > 0 &&
      allocation.roots[front] !== owner) defects[p] = 1;
    if (behind < 0 || alpha !== 0 || !foreignPaintingReceiver(allocation, p, behind)) continue;
    const pre = parts[behind].data;
    const post = scratch[behind].data;
    if ([0, 1, 2].some(c => pre[offset + c] !== post[offset + c]) &&
      [0, 1, 2].every(c => post[offset + c] === srcr.data[offset + c]) && post[offset + 3] === 255) defects[p] = 1;
  }
  return applyPaintingEdges(parts, srcr, options, { parts: scratch, defects });
}
