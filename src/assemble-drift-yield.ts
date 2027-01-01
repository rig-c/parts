/** Measure refused projection bodies and apply the optional draw-stack yield. */
import type { DrawSlot } from './assemble-cuts.ts';
import { bodyMinPx, driftBodies, type DriftBodies } from './assemble-bodies.ts';
import type { Frame } from './assemble-geometry.ts';
import type { Built } from './assemble-ownership.ts';
import { DRIFT_LIMIT, FEATHER_SIGMA } from './assemble-pixels.ts';
import { finishYieldedProjection } from './assemble-projection.ts';
import type { AssembleInput, DriftYieldReading } from './assemble-readings.ts';
import type { PlacedPart } from './assemble-seam.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { CORE_ALPHA } from './layers.ts';
import type { PartVisibility } from './partvisibility.ts';
import { AUTOMATIC_WRITERS as AW } from './provenance.ts';
import { dilate, gaussianKernelSize, newMask, type Mask, type Raster } from './raster/index.ts';

function selectedYieldParts(value: unknown): ReadonlySet<string> | null {
  if (value === undefined || typeof value === 'boolean') return null;
  const at = 'assemble.yieldRefused';
  if (!Array.isArray(value) || value.length === 0) {
    throw new PartsError([{ code: 'CONFIG_FIELD_TYPE', object: at, detail: 'a boolean or non-empty list of yielding part names is required' }]);
  }
  const names = new Set<string>();
  const problems: Problem[] = [];
  for (let i = 0; i < value.length; i++) {
    const name: unknown = value[i];
    const object = `${at}[${i}]`;
    if (!Object.hasOwn(value, i) || typeof name !== 'string' || name.length === 0) {
      problems.push({ code: 'CONFIG_FIELD_TYPE', object, detail: 'an own non-empty part name is required' });
    } else if (names.has(name)) {
      problems.push({ code: 'CONFIG_PART_UNIQUE', object, detail: `names ${JSON.stringify(name)} again; each yielding part is named once` });
    } else names.add(name);
  }
  refuseIfAny(problems);
  return names;
}

export function measureProjectionDrift({
  frame, stack, order, pieceAt, srcr, keptRetake, writersInOrder, yieldRefused, visibility,
}: {
  frame: Frame;
  stack: readonly PlacedPart[];
  order: readonly DrawSlot[];
  pieceAt: (slot: Exclude<DrawSlot, { patch: number }>) => { name: string; b: Built };
  srcr: Raster;
  keptRetake: readonly (Mask | null)[];
  writersInOrder: readonly Int32Array[];
  yieldRefused: AssembleInput['yieldRefused'];
  visibility?: PartVisibility;
}) {
  const { W, H } = frame;
  const yieldSelection = selectedYieldParts(yieldRefused);
  // Issue #255: a part's drift refusals in a body, and who holds the body in the draw order (the push-back clears
  // only fringe below CORE_ALPHA; these are the holders before the opt-in yield, and the seam override only recolours).
  const holderAt = new Int32Array(W * H).fill(-1);
  stack.forEach(({ image }, i) => {
    for (let p = 0; p < W * H; p++) if (image.data[p * 4 + 3] >= CORE_ALPHA) holderAt[p] = i;
  });
  const stackNames = stack.map((q) => q.record.name);
  const drift: DriftBodies[] = [];
  const yields = new Map<string, { mask: Mask; reading: DriftYieldReading }>();
  order.forEach((d, orderIdx) => {
    if ('patch' in d) return;
    const { name, b } = pieceAt(d);
    const yieldPart = yieldRefused === true || yieldSelection?.has(name) === true;
    if (b.st.refusedMask === null) return;
    const refused = newMask(W, H);
    for (let p = 0; p < W * H; p++) if (b.st.refusedMask.data[p] === 1 && (b.region === null || b.region.data[p] === 1)) refused.data[p] = 1;
    const behindAt = new Int32Array(W * H).fill(-1);
    for (let j = 0; j < orderIdx; j++) {
      const under = stack[j].image.data;
      for (let p = 0; p < W * H; p++) {
        if (under[p * 4 + 3] < CORE_ALPHA) continue;
        // The opt-in resolves the actual exposed opaque holder before comparing its colour.
        // Keep the legacy matching-holder diagnostic unchanged when the setting is off.
        if (yieldPart) { behindAt[p] = j; continue; }
        const dMax = Math.max(
          Math.abs(under[p * 4] - srcr.data[p * 4]),
          Math.abs(under[p * 4 + 1] - srcr.data[p * 4 + 1]),
          Math.abs(under[p * 4 + 2] - srcr.data[p * 4 + 2]),
        );
        if (dMax <= DRIFT_LIMIT) behindAt[p] = j;
      }
    }
    if (yieldPart) {
      for (let p = 0; p < W * H; p++) {
        if (behindAt[p] < 0) continue;
        const under = stack[behindAt[p]].image.data;
        const dMax = Math.max(
          Math.abs(under[p * 4] - srcr.data[p * 4]),
          Math.abs(under[p * 4 + 1] - srcr.data[p * 4 + 1]),
          Math.abs(under[p * 4 + 2] - srcr.data[p * 4 + 2]),
        );
        if (dMax > DRIFT_LIMIT) behindAt[p] = -1;
      }
    }
    // The refusal belongs to b.key. A copied/ring replacement cannot inherit that source's refusal.
    // "Front" is relative to behindAt, not the fixed global top holder: another run may cover this source.
    let yielded = 0;
    if (yieldPart) {
      const mask = newMask(W, H);
      const reading: DriftYieldReading = { part: name, from: b.key, refusedCandidates: 0, yielded: 0, yieldedRim: 0, yieldedTaken: 0, skipped: { merge: 0, ring: 0, notOpaque: 0, noMatchingBehind: 0 }, originalGlobalHolderWouldSkip: 0, originalHolders: [], finalHolders: [] };
      const holders = new Map<string | null, number>();
      for (let p = 0; p < W * H; p++) {
        if (refused.data[p] !== 1) continue;
        reading.refusedCandidates++;
        if (keptRetake[orderIdx]?.data[p] === 1) { reading.preserved = (reading.preserved ?? 0) + 1; continue; }
        if (b.trace.from[p] >= 0) { reading.skipped.merge++; continue; }
        if (b.trace.ring.data[p] !== 0) { reading.skipped.ring++; continue; }
        if (b.r.data[p * 4 + 3] < CORE_ALPHA) { reading.skipped.notOpaque++; continue; }
        if (behindAt[p] < 0) { reading.skipped.noMatchingBehind++; continue; }
        if (holderAt[p] !== orderIdx) reading.originalGlobalHolderWouldSkip++;
        const holder = holderAt[p] < 0 ? null : stackNames[holderAt[p]];
        holders.set(holder, (holders.get(holder) ?? 0) + 1);
        mask.data[p] = 1;
        if (b.st.takenMask.data[p] === 1) reading.yieldedTaken++;
        b.r.data[p * 4 + 3] = 0;
        yielded++;
      }
      if (yielded > 0) {
        // The same finite support as projectSource's Gaussian: only original
        // yielded cores seed this neighbourhood, never a subsequently cleared rim.
        const finish = dilate(mask, gaussianKernelSize(FEATHER_SIGMA));
        // Connectivity reads the original part support, including the opaque
        // band outside the eroded projection core. Only non-core rim pixels
        // may additionally yield: traversing an opaque pixel never clears it.
        // Merge/ring replacements, kept samples and another piece's region
        // cannot connect a rim to this source's refused body.
        const seen = new Uint8Array(W * H), queue = new Int32Array(W * H);
        let end = 0;
        for (let p = 0; p < W * H; p++) if (mask.data[p] === 1) { seen[p] = 1; queue[end++] = p; }
        for (let at = 0; at < end; at++) {
          const p = queue[at], x = p % W, y = Math.floor(p / W);
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx >= W || ny < 0 || ny >= H) continue;
            const q = ny * W + nx;
            if (seen[q] === 1) continue;
            seen[q] = 1;
            const alpha = b.r.data[q * 4 + 3];
            if (alpha === 0 || (b.region !== null && b.region.data[q] === 0) || keptRetake[orderIdx]?.data[q] === 1 || b.trace.from[q] >= 0 || b.trace.ring.data[q] !== 0) continue;
            queue[end++] = q;
            if (alpha >= CORE_ALPHA || behindAt[q] < 0) continue;
            const holder = holderAt[q] < 0 ? null : stackNames[holderAt[q]];
            holders.set(holder, (holders.get(holder) ?? 0) + 1);
            if (holderAt[q] !== orderIdx) reading.originalGlobalHolderWouldSkip++;
            mask.data[q] = 1;
            if (b.st.takenMask.data[q] === 1) reading.yieldedTaken++;
            b.r.data[q * 4 + 3] = 0;
            reading.yieldedRim++;
            yielded++;
          }
        }
        const finished = finishYieldedProjection(b.r, srcr, b.st, finish, queue.subarray(0, end),
          { kept: keptRetake[orderIdx], region: b.region, merged: b.trace.from, ring: b.trace.ring, behind: behindAt },
          p => { writersInOrder[orderIdx][p] = AW.sourceProjection; visibility?.painting(b.r, p, 'rgb'); });
        if (finished > 0) reading.finishedProjection = finished;
      }
      reading.yielded = yielded;
      reading.originalHolders = [...holders].map(([part, px]) => ({ part, px }));
      yields.set(name, { mask, reading });
    }
    const found = driftBodies(name, b.key, refused, bodyMinPx(frame), holderAt, stackNames, behindAt, yieldPart ? yielded : undefined);
    if (found !== null) drift.push(yieldPart && yieldSelection !== null ? { ...found, scopedYield: true } : found);
  });
  if (yieldRefused === true || yields.size > 0) {
    const finalAt = new Int32Array(W * H).fill(-1);
    stack.forEach(({ image }, i) => { for (let p = 0; p < W * H; p++) if (image.data[p * 4 + 3] >= CORE_ALPHA) finalAt[p] = i; });
    for (const { mask, reading } of yields.values()) {
      const holders = new Map<string | null, number>();
      for (let p = 0; p < W * H; p++) if (mask.data[p] === 1) {
        const part = finalAt[p] < 0 ? null : stackNames[finalAt[p]];
        holders.set(part, (holders.get(part) ?? 0) + 1);
      }
      reading.finalHolders = [...holders].map(([part, px]) => ({ part, px }));
    }
  }
  return { drift, yields, yieldSelection };
}
