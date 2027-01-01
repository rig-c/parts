/** Fit decoded occluder masks and measure their ownership in assemble's draw order. */
import type { rigCounters } from './assemble-counts.ts';
import type { DrawSlot } from './assemble-cuts.ts';
import type { Frame } from './assemble-geometry.ts';
import { checkDecodedOccluders } from './assemble-input-checks.ts';
import { occluderCoreMask } from './assemble-layers.ts';
import { visibilityCounts } from './assemble-projection.ts';
import type { AssembleInput } from './assemble-readings.ts';
import type { PlacedPart } from './assemble-seam.ts';
import type { Problem } from './errors.ts';
import { CORE_ALPHA } from './layers.ts';
import { COPIED_ALPHA_ABOVE, OCCLUDER_EMPTY, occluderUnheldWarning, type OccluderDeclaration } from './occluders.ts';
import type { OccluderGrowRecord, OccluderGuardRecord, PartRecord, PAINTING_RUN } from './parts.ts';
import type { growMask as growPlateMask } from './plate.ts';
import type { ProjectRule } from './projectrule.ts';
import { crop, newMask, newRaster, type Mask, type Raster } from './raster/index.ts';

interface PreparedOccluder {
  index: number;
  declaration: OccluderDeclaration;
  coreBefore: Mask;
  copiedMask: Mask;
  guardMask: Mask;
}

interface SlottedOccluder extends PreparedOccluder {
  insertBeforeIdx: number;
}

interface BuiltOccluder {
  index: number;
  insertBeforeIdx: number;
  canvas: Raster;
  placed: PlacedPart;
}

export function prepareOccluders(
  decoded: AssembleInput['occluders'],
  source: Raster,
  { W, H }: Frame,
  growMask: typeof growPlateMask,
) {
  checkDecodedOccluders(decoded, source);
  const occluderGrowRecords: OccluderGrowRecord[] = [];
  const occluderGuardRecords: OccluderGuardRecord[] = [];
  const occluderEntries = (decoded ?? []).map(({ declaration, image }, index) => {
    const { coreBefore, coveredBefore } = occluderCoreMask(image, W, H);
    const grow = declaration.grow ?? 0;
    const guard = declaration.guard ?? 0;
    let copiedMask = coreBefore;
    if (grow > 0) {
      const grown = growMask({ width: W, height: H, inside: coreBefore.data }, grow);
      copiedMask = newMask(W, H);
      copiedMask.data.set(grown.inside);
      let coveredAfter = 0;
      for (let p = 0; p < W * H; p++) if (copiedMask.data[p] === 1) coveredAfter++;
      occluderGrowRecords.push({
        occluder: index,
        image: declaration.image,
        grow,
        covered_px_before: coveredBefore,
        covered_px_after: coveredAfter,
      });
    }
    let guardMask = copiedMask;
    if (guard > 0) {
      if (guard > grow) {
        const guarded = growMask({ width: W, height: H, inside: coreBefore.data }, guard);
        guardMask = newMask(W, H);
        guardMask.data.set(guarded.inside);
      }
      let guardedAfter = 0;
      for (let p = 0; p < W * H; p++) if (guardMask.data[p] === 1) guardedAfter++;
      occluderGuardRecords.push({
        occluder: index,
        image: declaration.image,
        guard,
        guarded_px_before: coveredBefore,
        guarded_px_after: guardedAfter,
      });
    }
    return { index, declaration, coreBefore, copiedMask, guardMask };
  });
  return { occluderEntries, occluderGrowRecords, occluderGuardRecords };
}

export function occluderUnderKeep(entries: readonly PreparedOccluder[], { W, H }: Frame, projectRule: ProjectRule): Map<string, Mask> {
  const occluderUnderKeepByPlanPart = new Map<string, Mask>();
  if (projectRule === 'visible') {
    for (const { declaration, guardMask } of entries) {
      for (const u of declaration.under) {
        let m = occluderUnderKeepByPlanPart.get(u);
        if (m === undefined) {
          m = newMask(W, H);
          occluderUnderKeepByPlanPart.set(u, m);
        }
        for (let p = 0; p < W * H; p++) if (guardMask.data[p] === 1) m.data[p] = 1;
      }
    }
  }
  return occluderUnderKeepByPlanPart;
}

export function placeOccluders({
  frame, entries, order, rootPlanPartOfSlot, stack, onRig, srcr, paintingRun, measureBox, emptyTargets,
}: {
  frame: Frame;
  entries: readonly PreparedOccluder[];
  order: readonly DrawSlot[];
  rootPlanPartOfSlot: (slot: DrawSlot) => string | null;
  stack: readonly PlacedPart[];
  onRig: (part: PlacedPart) => Raster;
  srcr: Raster;
  paintingRun: typeof PAINTING_RUN;
  measureBox: ReturnType<typeof rigCounters>['measureBox'];
  emptyTargets: ReadonlySet<string> | undefined;
}) {
  const { W, H } = frame;
  const stackCanvases = entries.length === 0 ? [] : stack.map(onRig);
  const occluderWithSlot = entries.map((entry) => {
    let lastUnderIdx = -1;
    let firstOverIdx = -1;
    order.forEach((d, idx) => {
      const root = rootPlanPartOfSlot(d);
      if (root === null) return;
      if (entry.declaration.under.includes(root)) lastUnderIdx = idx;
      if (firstOverIdx < 0 && (entry.declaration.over?.includes(root) ?? false)) firstOverIdx = idx;
    });
    const insertBeforeIdx = firstOverIdx >= 0 ? firstOverIdx : lastUnderIdx + 1;
    return { ...entry, insertBeforeIdx };
  });
  const builtOccluderParts: BuiltOccluder[] = [];
  const problems: Problem[] = [];
  for (const entry of [...occluderWithSlot].filter((e) => e.declaration.part !== undefined).sort((a, b) => b.insertBeforeIdx - a.insertBeforeIdx || b.index - a.index)) {
    const partName = entry.declaration.part!;
    const occCanvas = newRaster(W, H);
    const occVisible = newMask(W, H);
    const occProjected = newMask(W, H);
    for (let p = 0; p < W * H; p++) {
      if (entry.copiedMask.data[p] !== 1) continue;
      let heldInFront = false;
      for (let j = entry.insertBeforeIdx; j < stackCanvases.length; j++) {
        if (stackCanvases[j].data[p * 4 + 3] >= CORE_ALPHA) {
          heldInFront = true;
          break;
        }
      }
      if (!heldInFront) {
        for (const frontOcc of builtOccluderParts) {
          if ((frontOcc.insertBeforeIdx > entry.insertBeforeIdx || (frontOcc.insertBeforeIdx === entry.insertBeforeIdx && frontOcc.index > entry.index)) && frontOcc.canvas.data[p * 4 + 3] >= CORE_ALPHA) {
            heldInFront = true;
            break;
          }
        }
      }
      if (heldInFront) continue;
      occCanvas.data.set(srcr.data.subarray(p * 4, p * 4 + 3), p * 4);
      occCanvas.data[p * 4 + 3] = 255;
      occVisible.data[p] = 1;
      occProjected.data[p] = 1;
    }
    const { x0, y0, x1, y1, opaque } = measureBox(occCanvas);
    if (opaque === 0 && emptyTargets?.has(partName)) {
      builtOccluderParts.push({
        index: entry.index,
        insertBeforeIdx: entry.insertBeforeIdx,
        canvas: occCanvas,
        placed: {
          record: {
            name: partName, from: `${paintingRun}:${partName}`, x: 0, y: 0, w: 1, h: 1,
            opaque_px: 0, visible_px: 0, occluded_px: 0, projected_core_px: 0,
            source_px_taken: 0, visible_not_projected_px: 0, refused_drift_px: 0,
            merged_px: 0, seam_override_px: 0,
          },
          image: newRaster(1, 1),
        },
      });
      continue;
    }
    if (opaque === 0) {
      problems.push({
        code: OCCLUDER_EMPTY,
        object: `config.assemble.occluders[${entry.index}].part (part "${partName}")`,
        detail: `has 0 rig pixels of occluder "${entry.declaration.image}" (alpha > ${COPIED_ALPHA_ABOVE}) after excluding the held pixels (alpha >= ${CORE_ALPHA}) of parts drawn in front of it; omit config.assemble.occluders[${entry.index}].part when front parts already hold the entire occluder at rest`,
      });
      continue;
    }
    const vc = visibilityCounts(`part "${partName}" (${paintingRun}:${partName})`, occCanvas, occVisible, occProjected);
    const record: PartRecord = {
      name: partName,
      from: `${paintingRun}:${partName}`,
      x: x0,
      y: y0,
      w: x1 - x0 + 1,
      h: y1 - y0 + 1,
      opaque_px: opaque,
      visible_px: vc.visible_px,
      occluded_px: vc.occluded_px,
      projected_core_px: opaque,
      source_px_taken: opaque,
      visible_not_projected_px: vc.visible_not_projected_px,
      refused_drift_px: 0,
      merged_px: 0,
      seam_override_px: 0,
    };
    builtOccluderParts.push({
      index: entry.index,
      insertBeforeIdx: entry.insertBeforeIdx,
      canvas: occCanvas,
      placed: { record, image: crop(occCanvas, x0, y0, record.w, record.h) },
    });
  }
  builtOccluderParts.sort((a, b) => a.insertBeforeIdx - b.insertBeforeIdx || a.index - b.index);
  return { occluderWithSlot, builtOccluderParts, problems };
}

export function measureUnheldOccluders(
  occluderWithSlot: readonly SlottedOccluder[],
  builtOccluderParts: readonly BuiltOccluder[],
  placed: readonly PlacedPart[],
  onRig: (part: PlacedPart) => Raster,
  { W, H }: Frame,
): string[] {
  const occluderUnheldWarnings: string[] = [];
  if (occluderWithSlot.some((e) => e.declaration.part === undefined)) {
    const placedCanvases = placed.map(onRig);
    for (const entry of occluderWithSlot) {
      if (entry.declaration.part !== undefined) continue;
      const frontStart = entry.insertBeforeIdx + builtOccluderParts.filter((o) => o.insertBeforeIdx < entry.insertBeforeIdx || (o.insertBeforeIdx === entry.insertBeforeIdx && o.index < entry.index)).length;
      let unheldPx = 0;
      let firstP = -1;
      for (let p = 0; p < W * H; p++) {
        if (entry.copiedMask.data[p] !== 1) continue;
        let held = false;
        for (let j = frontStart; j < placedCanvases.length; j++) {
          if (placedCanvases[j].data[p * 4 + 3] >= CORE_ALPHA) {
            held = true;
            break;
          }
        }
        if (!held) {
          if (firstP < 0) firstP = p;
          unheldPx++;
        }
      }
      if (unheldPx > 0) {
        occluderUnheldWarnings.push(occluderUnheldWarning(entry.index, entry.declaration.image, entry.declaration.under, unheldPx, [firstP % W, Math.floor(firstP / W)], CORE_ALPHA));
      }
    }
  }
  return occluderUnheldWarnings;
}
