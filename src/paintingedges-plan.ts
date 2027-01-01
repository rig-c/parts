import { paintingReceiverAt } from './paintingowner.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers-model.ts';
import { newMask, type Raster } from './raster/types.ts';
import { EDGE_CONTRAST, EDGE_OWNER_ALPHA, type PaintingAllocationReading, type PaintingEdgeOptions, type PaintingEdgeResult } from './paintingedges-contract.ts';
import { type Decision, estimateCoverage } from './paintingedges-coverage.ts';
import { type EdgeAllocationEvent, type EdgeRGBA, type EdgeWrite, planCleanFallback, readCoverageTransfers, settleAllocation } from './paintingedges-allocation.ts';
import { guardEdgePieces } from './paintingedges-pieces.ts';
import { restorePaintingEdges } from './paintingedges-restoration.ts';

/** Plan each write, guard the existing art, then apply the plan. Modifies `parts` (full rig canvases, draw order) in place. */
export function applyPaintingEdges(
  parts: Raster[], srcr: Raster, options: PaintingEdgeOptions,
  existing?: { parts: Raster[]; defects: Uint8Array },
  readDecision?: (q: Decision, alpha: number) => void,
): PaintingEdgeResult {
  const { owner: allocation, visibility } = options;
  const events: EdgeAllocationEvent[] = [];
  const reading: PaintingAllocationReading | undefined = allocation === undefined ? undefined
    : { supplier: allocation.supplier, refused: {}, lineage: allocation.faults, fallbackHeld: 0, coverageTransfers: [] };
  const W = srcr.width;
  const H = srcr.height;
  const coverage = estimateCoverage(parts, srcr, options);
  const { busy, supports, skipped, decisions, resolved, unseparated, alphaOf, alphaMaterials } = coverage;
  // Every write is planned first, per part, so a part's pieces can be held before anything lands.
  type Material = readonly [number, number];
  const planned: Array<Map<number, EdgeRGBA>> = parts.map(() => new Map());
  const materials: Array<Map<number, Material>> | undefined = visibility === undefined ? undefined : parts.map(() => new Map());
  const write: EdgeWrite = (i, p, rgba, material = [0, 0]) => {
    planned[i].set(p, rgba);
    materials?.[i].set(p, material);
  };
  const plan = (i: number, p: number, r: number, g: number, bl: number, al: number, material?: Material): void => {
    const d = parts[i].data;
    const s = p * 4;
    if (d[s] === r && d[s + 1] === g && d[s + 2] === bl && d[s + 3] === al) return;
    if (busy && al > d[s + 3] && !supports(i, p)) {
      skipped.support++;
      return;
    }
    write(i, p, [r, g, bl, al], material);
  };
  /** Per part, the pixels it fills as BEHIND, with the FRONT part over them. */
  const fills: Array<Map<number, number>> = parts.map(() => new Map());
  decisions.forEach((q, k) => {
    const s = q.p * 4;
    const P = [srcr.data[s], srcr.data[s + 1], srcr.data[s + 2]];
    // An existing BEHIND surface keeps its own colour. Unmix FRONT against
    // that same surface so the pair still reconstructs the painting.
    const behind = q.behind >= 0 && parts[q.behind].data[s + 3] >= EDGE_OWNER_ALPHA ? parts[q.behind] : undefined;
    const cb = behind === undefined ? q.cb : [behind.data[s], behind.data[s + 1], behind.data[s + 2]];
    const behindRgb = behind === undefined ? 0 : visibility?.sample(behind, q.p)[0] ?? 0;
    const unmixAt = (c: number, a: number): number => Math.min(255, Math.max(0, Math.round(cb[c] + ((P[c] - cb[c]) * 255) / a)));
    // FRONT's colour is clamped to 0..255, so a pixel the two colours cannot mix at that coverage (a painted line darker or
    // lighter than both) would miss the painting: FRONT's coverage rises to the least that brings the composite within half
    // the contrast floor of it (at full coverage it is the painting).
    const miss = (a: number): number => Math.max(...[0, 1, 2].map((c) => Math.abs(Math.round((unmixAt(c, a) * a + cb[c] * (255 - a)) / 255) - P[c])));
    let alpha = alphaOf[k];
    if (alpha > 0 && alpha < 255) while (alpha < 255 && 2 * miss(alpha) > EDGE_CONTRAST) alpha++;
    if (alpha >= 255 - OPAQUE_ALPHA_ABOVE) alpha = 255;
    const unmix = (c: number): number => unmixAt(c, alpha);
    readDecision?.(q, alpha);
    if (allocation !== undefined && q.behind >= 0) {
      const { target, reason } = paintingReceiverAt(allocation, q.p);
      const affected = target < 0 ? [] : [...new Set([target, q.front, q.behind].filter(i => i >= target))];
      const event = { p: q.p, front: q.front, behind: q.behind, target, affected, status: 'refused', reason };
      events.push(event);
      if (target < 0) return;
      if (affected.some(i => !options.editable[i] || options.keep?.[i]?.data[q.p] === 1 || options.feathered?.[i]?.data[q.p] === 1) ||
        affected.some(i => i !== target && options.movingPair?.(i, target) === true)) {
        event.reason = 'protected-receiver';
        return;
      }
      if (target === q.front) {
        if (alpha === 0) {
          plan(q.front, q.p, P[0], P[1], P[2], 255);
          event.status = 'front-zero';
          return;
        }
        event.status = 'front-unmix';
      } else {
        plan(target, q.p, P[0], P[1], P[2], 255);
        for (const i of affected) if (i !== target) plan(i, q.p, 0, 0, 0, 0);
        event.status = 'assigned';
        return;
      }
    }
    // Busy ground: a BEHIND raise outside BEHIND's own support is refused in `plan`, so FRONT is not lowered there either —
    // FRONT keeps the coverage it had, and a seam whose two supports do not overlap is never left transparent.
    // The refused BEHIND raise below is the one counted in `skipped.support`.
    const behindRefused = busy && q.behind >= 0 && alpha < 255 && parts[q.behind].data[s + 3] < 255 && !supports(q.behind, q.p);
    const keepFront = behindRefused && alpha < parts[q.front].data[s + 3];
    if (keepFront) {
      // FRONT keeps its coverage: nothing is planned for it here.
    } else if (alpha === 0) plan(q.front, q.p, 0, 0, 0, 0);
    else if (alpha === 255) plan(q.front, q.p, P[0], P[1], P[2], 255);
    else plan(q.front, q.p, unmix(0), unmix(1), unmix(2), alpha,
      visibility === undefined ? undefined : [visibility.union(0, behindRgb), alphaMaterials![k]]);
    if (q.behind >= 0 && alpha < 255) {
      if (alpha === 0) plan(q.behind, q.p, P[0], P[1], P[2], 255);
      else plan(q.behind, q.p, cb[0], cb[1], cb[2], 255, [behindRgb, 0]);
      fills[q.behind].set(q.p, q.front);
    }
  });

  const fallback = planCleanFallback(events, parts, planned, existing, write, visibility);
  guardEdgePieces(parts, srcr, planned, fills, write, skipped, busy, supports, allocation !== undefined, visibility);
  settleAllocation(events, parts, srcr, planned, fallback, write, visibility, reading);
  const changed = parts.map(() => newMask(W, H));
  planned.forEach((writes, i) => {
    const d = parts[i].data;
    for (const [p, v] of writes) {
      d.set(v, p * 4);
      if (visibility !== undefined) visibility.write(parts[i], p, materials![i].get(p)!);
      changed[i].data[p] = 1;
    }
  });
  const restore = restorePaintingEdges(parts, srcr, options, changed, coverage);
  planned.forEach((writes, i) => {
    for (const p of writes.keys()) options.written?.(i, p);
  });
  for (const [p, front] of restore) if (!planned[front].has(p)) options.written?.(front, p);
  for (const event of events) options.allocationEvent?.({ ...event, affected: [...event.affected] });

  if (reading !== undefined && allocation !== undefined && existing !== undefined) {
    readCoverageTransfers(events, parts, W, reading, allocation, existing);
  }
  return { changed, resolved, unseparated, skipped, ...(reading === undefined ? {} : { allocation: reading }) };
}
