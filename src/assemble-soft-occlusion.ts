/**
 * Soft-occlusion restoration and occluder keep-mask assembly helper extracted
 * from src/assemble.ts. Strictly acyclic leaf: imports nothing from assemble.ts.
 */
import type { PlanEntry } from './config.ts';
import { refuseIfAny } from './errors.ts';
import { type Mask, newMask } from './raster/index.ts';
import { AUTOMATIC_WRITERS as AW, rgbaEqual, type ValueBaseline } from './provenance.ts';
import { CORE_ALPHA } from './layers.ts';
import { type Built } from './assemble-ownership.ts';
import { type DrawSlot } from './assemble-cuts.ts';
import { type PlacedPart } from './assemble-seam.ts';
import { type SoftOcclusionReading } from './assemble-readings.ts';
import type { PartVisibility } from './partvisibility.ts';

export interface SoftOcclusionInput {
  W: number;
  H: number;
  order: readonly DrawSlot[];
  plan: readonly PlanEntry[];
  restoreParts: ReadonlySet<string>;
  restoreKeys: ReadonlySet<string>;
  occluderUnderKeepByPlanPart: ReadonlyMap<string, Mask>;
  limbKeep: ReadonlyArray<Mask | null>;
  valueBaselines: ReadonlyMap<string, ValueBaseline | null>;
  stack: readonly PlacedPart[];
  pieceAt: (d: { plan: number } | { cut: number } | { limb: number }) => { name: string; b: Built };
  rootPlanPartOfSlot: (d: DrawSlot) => string | null;
  visibility?: PartVisibility;
}

export interface SoftOcclusionResult {
  keptRetake: Array<Mask | null>;
  keepInOrder: Array<Mask | null>;
  retakeByName: Map<string, Mask | null>;
  softOcclusion: SoftOcclusionReading[];
}

/**
 * Decide ownership on the final draw stack, after merges, cuts, limb splits
 * and exclusions (#825). Restore only original own-layer samples: no
 * merge/ring, under-fill, cap, patch or authored replacement is borrowed.
 */
export function resolveSoftOcclusion(input: SoftOcclusionInput): SoftOcclusionResult {
  const {
    W, H, order, plan, restoreParts, restoreKeys, occluderUnderKeepByPlanPart,
    limbKeep, valueBaselines, stack, pieceAt, rootPlanPartOfSlot, visibility,
  } = input;
  refuseIfAny([...restoreParts].filter(name => !plan.some(([n]) => n === name)).map(name => ({
    code: 'CONFIG_NAME_RESOLVES',
    object: 'config.assemble.keep_under_occluders',
    detail: `names "${name}"; a source part in assemble.plan is required`,
  })));
  const keptRetake: Array<Mask | null> = order.map(() => null);
  const softOcclusion: SoftOcclusionReading[] = [];
  const keepInOrder = order.map((d, i): Mask | null => {
    const rootPart = rootPlanPartOfSlot(d);
    const occKeep = rootPart === null ? undefined : occluderUnderKeepByPlanPart.get(rootPart);
    const withOccKeep = (base: Mask | null): Mask | null => {
      if (occKeep === undefined) return base;
      const out = newMask(W, H);
      if (base !== null) out.data.set(base.data);
      for (let p = 0; p < W * H; p++) if (occKeep.data[p] === 1) out.data[p] = 1;
      return out;
    };
    const limb = 'limb' in d ? limbKeep[d.limb] : null;
    if ('patch' in d) return withOccKeep(limb);
    const b = pieceAt(d).b, baseline = valueBaselines.get(b.key);
    if (baseline === undefined || baseline === null) return withOccKeep(limb);
    const enabled = restoreKeys.has(b.key);
    const mask = enabled ? newMask(W, H) : limb;
    if (enabled && limb !== null) mask!.data.set(limb.data);
    const restored = enabled ? newMask(W, H) : null;
    const sourcePart = plan.find(([, run, tag]) => `${run}:${tag}` === b.key)?.[0];
    const reading: SoftOcclusionReading = { part: pieceAt(d).name, ...(sourcePart === undefined ? {} : { sourcePart }), from: b.key, changed: 0, kept: 0, front: [] };
    const holders = new Map<string, number>();
    for (let by = 0; by < baseline.image.height; by++) for (let bx = 0; bx < baseline.image.width; bx++) {
      const p = (baseline.y + by) * W + baseline.x + bx;
      if (b.trace.from[p] >= 0 || b.trace.ring.data[p] !== 0 || (b.region !== null && b.region.data[p] === 0)) continue;
      const x = p % W - baseline.x, y = Math.floor(p / W) - baseline.y;
      if (x < 0 || y < 0 || x >= baseline.image.width || y >= baseline.image.height) continue;
      const q = (y * baseline.image.width + x) * 4, raw = baseline.image.data;
      if (raw[q + 3] < CORE_ALPHA || b.r.data[p * 4 + 3] !== raw[q + 3]) continue;
      const writer = b.writers?.[p] ?? 0;
      if (!enabled && (writer !== AW.sourceProjection || rgbaEqual(b.r.data, p * 4, raw, q))) continue;
      if (writer !== AW.sourceProjection && !rgbaEqual(b.r.data, p * 4, raw, q)) continue;
      for (let j = stack.length - 1; j > i; j--) {
        const alpha = stack[j].image.data[p * 4 + 3];
        if (alpha === 0) continue;
        if (alpha < CORE_ALPHA) {
          const different = !rgbaEqual(b.r.data, p * 4, raw, q);
          if (different) reading.changed++;
          if (different || enabled) holders.set(stack[j].record.name, (holders.get(stack[j].record.name) ?? 0) + 1);
          if (enabled) {
            b.r.data.set(raw.subarray(q, q + 4), p * 4);
            visibility?.copy(b.r, p, baseline.image, q / 4);
            mask!.data[p] = 1;
            restored!.data[p] = 1;
            reading.kept++;
          }
        }
        break;
      }
    }
    keptRetake[i] = restored;
    if (reading.changed > 0 || reading.kept > 0) {
      reading.front = [...holders].map(([part, px]) => ({ part, px }));
      softOcclusion.push(reading);
    }
    return withOccKeep(mask);
  });
  const retakeByName = new Map(order.flatMap((d, i) => 'patch' in d ? [] : [[pieceAt(d).name, keptRetake[i]] as const]));
  return { keptRetake, keepInOrder, retakeByName, softOcclusion };
}
