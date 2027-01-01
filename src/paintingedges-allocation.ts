import { OPAQUE_ALPHA_ABOVE } from './layers-model.ts';
import type { PaintingReceivers } from './paintingowner.ts';
import type { PartVisibility } from './partvisibility.ts';
import type { Raster } from './raster/types.ts';
import type { PaintingAllocationReading } from './paintingedges-contract.ts';

export type EdgeRGBA = readonly [number, number, number, number];
export type EdgeWrite = (part: number, pixel: number, rgba: EdgeRGBA, material?: readonly [number, number]) => void;

export interface EdgeAllocationEvent {
  p: number;
  front: number;
  behind: number;
  target: number;
  affected: number[];
  status: string;
  reason: string;
}

interface ExistingEdges { parts: Raster[]; defects: Uint8Array }

export function planCleanFallback(
  events: EdgeAllocationEvent[], parts: Raster[], planned: Array<Map<number, EdgeRGBA>>,
  existing: ExistingEdges | undefined, write: EdgeWrite, visibility: PartVisibility | undefined,
): Array<{ p: number; part: number; desired: readonly number[] }> {
  const n = parts.length;
  // Clean refusals belong to the same plan as allocations, before its one
  // applied piece guard. A scratch legacy evaluation supplies the predicate.
  const fallback: Array<{ p: number; part: number; desired: readonly number[] }> = [];
  for (const event of events) {
    if (event.status !== 'refused' || existing === undefined || existing.defects[event.p] === 1) continue;
    for (let i = 0; i < n; i++) {
      const rgba = existing.parts[i].data.subarray(event.p * 4, event.p * 4 + 4);
      const pre = parts[i].data.subarray(event.p * 4, event.p * 4 + 4);
      if (pre.every((v, c) => v === rgba[c])) planned[i].delete(event.p);
      else {
        write(i, event.p, [rgba[0], rgba[1], rgba[2], rgba[3]], visibility?.sample(existing.parts[i], event.p));
        fallback.push({ p: event.p, part: i, desired: Array.from(rgba) });
      }
    }
  }
  return fallback;
}

export function settleAllocation(
  events: EdgeAllocationEvent[], parts: Raster[], srcr: Raster, planned: Array<Map<number, EdgeRGBA>>,
  fallback: ReturnType<typeof planCleanFallback>, write: EdgeWrite, visibility: PartVisibility | undefined,
  reading: PaintingAllocationReading | undefined,
): void {
  const effective = (part: number, p: number): ArrayLike<number> => planned[part].get(p) ?? parts[part].data.subarray(p * 4, p * 4 + 4);
  if (reading !== undefined) {
    for (const row of fallback) {
      const rgba = effective(row.part, row.p);
      if (row.desired.some((v, c) => v !== rgba[c])) reading.fallbackHeld++;
    }
  }
  const refused = new Map<string, number>();
  for (const event of events) {
    const offset = event.p * 4;
    const desired = [srcr.data[offset], srcr.data[offset + 1], srcr.data[offset + 2], 255];
    if (event.status === 'assigned') {
      const held = event.affected.filter(i => {
        const expected = i === event.target ? desired : [0, 0, 0, 0];
        const rgba = effective(i, event.p);
        return expected.some((v, c) => v !== rgba[c]);
      });
      if (held.length > 0) {
        if (!held.includes(event.target) && event.target === event.behind && held.every(i => i === event.front)) {
          // Keep the original FRONT colour at the least coverage that preserves
          // the guarded art bridge. BEHIND already carries its accepted own P.
          const front = parts[event.front].data;
          write(event.front, event.p, [front[offset], front[offset + 1], front[offset + 2], OPAQUE_ALPHA_ABOVE + 1],
            [visibility?.sample(parts[event.front], event.p)[0] ?? 0, 0]);
          event.status = 'retained-front';
        } else {
          for (const i of event.affected) planned[i].delete(event.p);
          event.status = 'refused';
          event.reason = 'piece-guard-allocation-held';
        }
      }
    } else if (event.status === 'front-zero') {
      const rgba = effective(event.front, event.p);
      if (desired.some((v, c) => v !== rgba[c])) {
        planned[event.front].delete(event.p);
        event.status = 'refused';
        event.reason = 'front-owner-zero-coverage-held';
      }
    }
    if (event.status === 'refused' && reading !== undefined) {
      refused.set(event.reason, (refused.get(event.reason) ?? 0) + 1);
    }
  }
  if (reading !== undefined) reading.refused = Object.fromEntries(refused);
}

export function readCoverageTransfers(
  events: EdgeAllocationEvent[], parts: Raster[], width: number, reading: PaintingAllocationReading,
  allocation: PaintingReceivers, existing: ExistingEdges,
): void {
  const W = width;
  // The legacy FRONT surface was moved to an accepted BEHIND owner. Read the
  // applied output, including restoration: a held clear is never a transfer.
  const groups = new Map<string, PaintingAllocationReading['coverageTransfers'][number]>();
  for (const event of events) {
    const { p, front, target } = event;
    if (event.status !== 'assigned' || target >= front ||
      existing.parts[front].data[p * 4 + 3] === 0 || parts[front].data[p * 4 + 3] !== 0 ||
      parts[target].data[p * 4 + 3] === 0) continue;
    const key = `${front}/${target}`;
    let row = groups.get(key);
    if (row === undefined) {
      row = { front: allocation.receiverNames[front], receiver: allocation.receiverNames[target],
        owner: allocation.names[allocation.pixels[p]], pixels: { count: 0, spans: [] } };
      groups.set(key, row);
    }
    const x = p % W, y = Math.floor(p / W), previous = row.pixels.spans.at(-1);
    if (previous !== undefined && previous[0] === y && previous[2] === x) previous[2]++;
    else row.pixels.spans.push([y, x, x + 1]);
    row.pixels.count++;
  }
  reading.coverageTransfers = [...groups.values()];
}
