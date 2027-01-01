import { OPAQUE_ALPHA_ABOVE } from './layers-model.ts';
import type { PartVisibility } from './partvisibility.ts';
import { connectedComponents } from './raster/components.ts';
import { type Mask, newMask, type Raster } from './raster/types.ts';
import type { EdgeRGBA, EdgeWrite } from './paintingedges-allocation.ts';
import type { PaintingEdgeSkips } from './paintingedges-contract.ts';

/** Hold the original art's connected pieces before any planned write lands. */
export function guardEdgePieces(
  parts: Raster[], srcr: Raster, planned: Array<Map<number, EdgeRGBA>>,
  fills: Array<Map<number, number>>, write: EdgeWrite, skipped: PaintingEdgeSkips,
  busy: boolean, supports: (part: number, pixel: number) => boolean,
  ownerAware: boolean, visibility: PartVisibility | undefined,
): void {
  const { width: W, height: H } = srcr;
  // A part's art (alpha above the floor) keeps its pieces: rigc takes one closed outline per mesh, read 4-connected
  // (`CONTOUR_ONE_ISLAND`). A new piece holding none of the part's art is not written.
  planned.forEach((writes, i) => {
    if (writes.size === 0) return;
    const before = newMask(W, H);
    for (let p = 0; p < W * H; p++) before.data[p] = parts[i].data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE ? 1 : 0;
    const after = (): Mask => {
      const m = newMask(W, H);
      m.data.set(before.data);
      for (const [p, v] of writes) m.data[p] = v[3] > OPAQUE_ALPHA_ABOVE ? 1 : 0;
      return m;
    };
    const was = connectedComponents(before, 4);
    let now = connectedComponents(after(), 4);
    const pieces = new Map<number, Set<number>>();
    for (let p = 0; p < W * H; p++) {
      const o = was.labels[p];
      const l = now.labels[p];
      if (o === 0 || l === 0) continue;
      const set = pieces.get(o) ?? new Set<number>();
      set.add(l);
      pieces.set(o, set);
    }
    // A piece of art the step would split: each cut-off part of it is joined back to its largest part along the path that
    // restores the fewest lowered pixels (a 0-1 search inside the piece as it was) and retains their support.
    for (const [o, set] of pieces) {
      if (set.size < 2) continue;
      const labels = [...set].sort((u, v) => now.stats[v].area - now.stats[u].area || u - v);
      const main = labels[0];
      const cost = new Int32Array(W * H).fill(-1);
      const from = new Int32Array(W * H).fill(-1);
      const deque = new Int32Array(2 * W * H + 2);
      let head = W * H + 1;
      let tail = head;
      const nowOver = after();
      for (let p = 0; p < W * H; p++) {
        if (now.labels[p] === main && was.labels[p] === o) {
          cost[p] = 0;
          deque[tail++] = p;
        }
      }
      while (head < tail) {
        const p = deque[head++];
        const x = p % W;
        for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
          if (q < 0 || q >= W * H || was.labels[q] !== o) continue;
          const step = nowOver.data[q] === 1 ? 0 : 1;
          if (cost[q] !== -1 && cost[q] <= cost[p] + step) continue;
          cost[q] = cost[p] + step;
          from[q] = p;
          if (step === 0) deque[--head] = q;
          else deque[tail++] = q;
        }
      }
      for (const l of labels.slice(1)) {
        let best = -1;
        for (let p = 0; p < W * H; p++) if (now.labels[p] === l && cost[p] >= 0 && (best < 0 || cost[p] < cost[best])) best = p;
        for (let p = best; p >= 0 && cost[p] > 0; p = from[p]) {
          if (nowOver.data[p] === 0 && writes.has(p)) {
            if (!ownerAware) writes.delete(p);
            else {
              // Keep the original colour at the least alpha that retains this
              // art bridge. Its guarded support is identical to restoring the
              // original pixel, including clean fallbacks and silhouettes.
              const offset = p * 4;
              const original = parts[i].data;
              write(i, p, [original[offset], original[offset + 1], original[offset + 2], OPAQUE_ALPHA_ABOVE + 1], [visibility?.sample(parts[i], p)[0] ?? 0, 0]);
            }
            skipped.pieces++;
          }
        }
      }
    }
    now = connectedComponents(after(), 4);
    const holdsArt = new Uint8Array(now.count);
    for (let p = 0; p < W * H; p++) if (before.data[p] === 1) holdsArt[now.labels[p]] = 1;
    for (const [p] of [...writes]) {
      const l = now.labels[p];
      if (l !== 0 && holdsArt[l] === 0) {
        writes.delete(p);
        skipped.pieces++;
        // A fill BEHIND cannot take: FRONT takes the painting's pixel whole, so the composite there is still the painting
        // (FRONT is later in draw order, so its own pieces are held after this).
        const front = fills[i].get(p);
        if (front !== undefined) {
          if (busy && !supports(front, p)) skipped.support++;
          else write(front, p, [srcr.data[p * 4], srcr.data[p * 4 + 1], srcr.data[p * 4 + 2], 255]);
        }
      }
    }
  });
}
