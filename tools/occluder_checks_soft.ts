/** Soft-edge occluder grow and guard controls (OC38–OC45). */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseConfig, parseEarlyConfig } from '../src/config.ts';
import { CORE_ALPHA, OPAQUE_ALPHA_ABOVE } from '../src/layers.ts';
import { COPIED_ALPHA_ABOVE, OCCLUDER_UNHELD } from '../src/occluders.ts';
import { readParts } from '../src/parts.ts';
import { readPng } from '../src/raster/png.ts';
import { type Raster } from '../src/raster/types.ts';
import {
  chainConfig,
  GUARD_RING_ALPHA,
  GUARD_RING_OUTER_BOX,
  GUARD_RING_OUTER_PX,
  GUARD_RING_PX,
  GUARD_RING_WIDTH,
  LIMB_RGB,
  OCCLUDER,
  OCCLUDER_SPECK_ALPHA,
  OCCLUDER_SPECK_BOX,
  OCCLUDER_SPECK_PX,
  PARTIAL_OCCLUDER_RGB,
  SIDE,
  SOFT_OVER_INNER_BOX,
  SOFT_OVER_INNER_PX,
  SOFT_OVER_RING_ALPHA,
  SOFT_OVER_RING_PX,
  SOFT_OVER_RING_WIDTH,
  writeSoftOverInputs,
  writeSoftRingInputs,
} from '../fixtures/occluder_chain.ts';
import { type Say, declaration, isInside, placePartAt, refusal, stage } from './occluder_checks_shared.ts';
import type { PartsChecksContext } from './occluder_checks_parts.ts';

export function runOccluderSoftChecks(dir: string, say: Say, partsCtx: PartsChecksContext): void {
  const { partHome, pInputs, partialTake, partialCfgWithPart, placePartOnCanvas, compositeStack, frontCanvas, overDx } = partsCtx;
  // Issue #1251 controls (OC38–OC41):
  // OC38: Soft-edge `over` twin (ring width 4 px at alpha 200 = 704 px, inner [52,36,76,92) = 1,344 px at alpha 255).
  const softHome = join(dir, 'occluder-soft-twin');
  rmSync(softHome, { recursive: true, force: true });
  const softInputs = writeSoftOverInputs(softHome);
  const softTake = [{ run: 'full', run_dir: 'orig', st_input: 'painting.png', tags: ['objects'] }];
  const softCfgWithPart = (): Record<string, unknown> => {
    const cfg = chainConfig({
      occluders: [declaration(softInputs.occluderSha, { over: ['front'], part: 'occ_fg' })],
      take: softTake,
    });
    (cfg.regions as Record<string, unknown>).occ_fg = 'root';
    return cfg;
  };
  const placeSoftPartOnCanvas = (outDir: string, partName: string, dx = 0, dy = 0): Raster | null => placePartAt(softHome, outDir, partName, dx, dy);
  const softWithPartRun = stage(softHome, softInputs.plateRunDir, softCfgWithPart(), 'out-soft-with-part');
  const softPartsFile = softWithPartRun.error === null ? readParts(join(softHome, 'out-soft-with-part', 'parts.json')) : null;
  const softPartNames = softPartsFile?.parts.map((pt) => pt.name) ?? [];
  const softStackCanvases = softPartNames
    .map((name) => ({ name, raster: placeSoftPartOnCanvas('out-soft-with-part', name) }))
    .filter((entry): entry is { name: string; raster: Raster } => entry.raster !== null);
  const softOccFgMeta = softPartsFile?.parts.find((pt) => pt.name === 'occ_fg');
  const softOccFgCanvas = placeSoftPartOnCanvas('out-soft-with-part', 'occ_fg');
  const softFrontCanvas = placeSoftPartOnCanvas('out-soft-with-part', 'front');
  const softBehindCanvas = placeSoftPartOnCanvas('out-soft-with-part', 'behind');
  let softRestOverPx = 0;
  let softRestOccPartPx = 0;
  let softRestUnderPx = 0;
  let softPartRingExactPx = 0;
  let softPartOutsideRingPx = 0;
  let softPlantedOldRestUnderPx = 0;
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const p = (y * SIDE + x) * 4;
      const inOcc = isInside(OCCLUDER, x, y);
      const inInner = isInside(SOFT_OVER_INNER_BOX, x, y);
      const occAlpha = softOccFgCanvas?.data[p + 3] ?? 0;
      if (inOcc && !inInner) {
        if (occAlpha === 255) softPartRingExactPx++;
      } else if (occAlpha > 0) {
        softPartOutsideRingPx++;
      }
      if (!inOcc) continue;
      let holder: string | null = null;
      for (let i = softStackCanvases.length - 1; i >= 0; i--) {
        if (softStackCanvases[i].raster.data[p + 3] >= CORE_ALPHA) {
          holder = softStackCanvases[i].name;
          break;
        }
      }
      if (holder === 'front') softRestOverPx++;
      else if (holder === 'occ_fg') softRestOccPartPx++;
      else if (holder === 'behind') softRestUnderPx++;
      // Planted old rule: part subtracts front support at alpha > 128 (`COPIED_ALPHA_ABOVE`), so alpha 200 on the ring excludes `occ_fg`.
      const frontA = softFrontCanvas?.data[p + 3] ?? 0;
      const oldOccPartA = frontA > COPIED_ALPHA_ABOVE ? 0 : 255;
      const behindA = softBehindCanvas?.data[p + 3] ?? 0;
      const oldTopHolder = frontA >= CORE_ALPHA ? 'front' : oldOccPartA >= CORE_ALPHA ? 'occ_fg' : behindA >= CORE_ALPHA ? 'behind' : null;
      if (oldTopHolder === 'behind') softPlantedOldRestUnderPx++;
    }
  }
  const softUnheldWarnings = softWithPartRun.lines.filter((l) => l.includes(OCCLUDER_UNHELD));
  // Bar 6 measurement (report only): moving `front` off the occluder by dx = +36 vacates the 704 ring px, which read `occ_fg` (`PARTIAL_OCCLUDER_RGB`).
  const softPosedOverStack = compositeStack(
    softPartNames
      .map((name) => ({ name, raster: placeSoftPartOnCanvas('out-soft-with-part', name, name === 'front' ? overDx : 0, 0) }))
      .filter((entry): entry is { name: string; raster: Raster } => entry.raster !== null),
  );
  let vacatedSoftRingOccColourPx = 0;
  let vacatedSoftInnerBasePx = 0;
  for (let y = OCCLUDER[1]; y < OCCLUDER[3]; y++) {
    for (let x = OCCLUDER[0]; x < OCCLUDER[2]; x++) {
      const p = (y * SIDE + x) * 4;
      const inInner = isInside(SOFT_OVER_INNER_BOX, x, y);
      if (
        !inInner &&
        softPosedOverStack.data[p] === PARTIAL_OCCLUDER_RGB[0] &&
        softPosedOverStack.data[p + 1] === PARTIAL_OCCLUDER_RGB[1] &&
        softPosedOverStack.data[p + 2] === PARTIAL_OCCLUDER_RGB[2]
      ) {
        vacatedSoftRingOccColourPx++;
      } else if (
        inInner &&
        softPosedOverStack.data[p] === LIMB_RGB[0] &&
        softPosedOverStack.data[p + 1] === LIMB_RGB[1] &&
        softPosedOverStack.data[p + 2] === LIMB_RGB[2]
      ) {
        vacatedSoftInnerBasePx++;
      }
    }
  }
  say('OC38_SOFT_EDGE_OVER_RING_IS_COVERED_BY_OCCLUDER_PART_WITH_ZERO_UNDER_REST_HOLDERS',
     SOFT_OVER_RING_WIDTH === 4 &&
      SOFT_OVER_RING_ALPHA === 200 &&
      SOFT_OVER_INNER_PX === 1344 &&
      SOFT_OVER_RING_PX === 704 &&
      softWithPartRun.error === null &&
      softRestUnderPx === 0 &&
      softRestOverPx === 1344 &&
      softRestOccPartPx === 704 &&
      softUnheldWarnings.length === 0 &&
      softOccFgMeta?.opaque_px === 704 &&
      softPartRingExactPx === 704 &&
      softPartOutsideRingPx === 0 &&
      softPlantedOldRestUnderPx === 704,
    `ring=${SOFT_OVER_RING_PX} (2048-1344); rest holders: behind=${softRestUnderPx} (want 0), front=${softRestOverPx}, occ_fg=${softRestOccPartPx}; UNHELD=${softUnheldWarnings.length}; part_ring_px=${softPartRingExactPx}/${SOFT_OVER_RING_PX} (outside=${softPartOutsideRingPx}); planted old (>128) rest under=${softPlantedOldRestUnderPx}; posed dx=+${overDx} vacated ring occ_colour=${vacatedSoftRingOccColourPx}, inner base=${vacatedSoftInnerBasePx}`);

  // OC39: Speck plants — isolated speck [41,48,44,56) (24 px at alpha 20 in 9..32, 5 px off the x=48 core) produces 0 part px
  // both without grow and under grow 3; under the planted old > 8 footprint it produces 24 part px.
  const speckNoGrowCfg = chainConfig({
    occluders: [declaration(softInputs.speckOccluderSha, { image: 'occluder_speck.png', over: ['front'], part: 'occ_fg' })],
    take: partialTake,
  });
  (speckNoGrowCfg.regions as Record<string, unknown>).occ_fg = 'root';
  writeFileSync(join(partHome, 'occluder_speck.png'), readFileSync(softInputs.speckOccluder));
  const speckNoGrowRun = stage(partHome, pInputs.plateRunDir, speckNoGrowCfg, 'out-speck-no-grow');
  const speckNoGrowCanvas = placePartOnCanvas('out-speck-no-grow', 'occ_fg');
  const speckGrow3Cfg = chainConfig({
    occluders: [declaration(softInputs.speckOccluderSha, { image: 'occluder_speck.png', over: ['front'], part: 'occ_fg', grow: 3 })],
    take: partialTake,
  });
  (speckGrow3Cfg.regions as Record<string, unknown>).occ_fg = 'root';
  const speckGrow3Run = stage(partHome, pInputs.plateRunDir, speckGrow3Cfg, 'out-speck-grow-3');
  const speckGrow3Canvas = placePartOnCanvas('out-speck-grow-3', 'occ_fg');
  const speckRaster = readPng(softInputs.speckOccluder);
  let speckNoGrowPartPx = 0;
  let speckGrow3PartPx = 0;
  let plantedOldGt8SpeckPartPx = 0;
  for (let y = OCCLUDER_SPECK_BOX[1]; y < OCCLUDER_SPECK_BOX[3]; y++) {
    for (let x = OCCLUDER_SPECK_BOX[0]; x < OCCLUDER_SPECK_BOX[2]; x++) {
      const p = (y * SIDE + x) * 4;
      if ((speckNoGrowCanvas?.data[p + 3] ?? 0) > 0) speckNoGrowPartPx++;
      if ((speckGrow3Canvas?.data[p + 3] ?? 0) > 0) speckGrow3PartPx++;
      const occA = speckRaster.data[p + 3];
      const frontA = frontCanvas?.data[p + 3] ?? 0;
      if (occA > OPAQUE_ALPHA_ABOVE && frontA < CORE_ALPHA) plantedOldGt8SpeckPartPx++;
    }
  }
  say('OC39_OCCLUDER_SPECK_BELOW_128_IS_EXCLUDED_FROM_PART_AND_GROW',
    OCCLUDER_SPECK_PX === 24 &&
      OCCLUDER_SPECK_ALPHA === 20 &&
      OCCLUDER[0] - OCCLUDER_SPECK_BOX[2] + 1 === 5 &&
      speckNoGrowRun.error === null &&
      speckGrow3Run.error === null &&
      speckNoGrowPartPx === 0 &&
      speckGrow3PartPx === 0 &&
      plantedOldGt8SpeckPartPx === 24,
    `speck [41,48,44,56) (24 px at alpha 20, 5 px off core x=48): no-grow part_px=${speckNoGrowPartPx} (want 0), grow-3 part_px=${speckGrow3PartPx} (want 0), planted old (>8) part_px=${plantedOldGt8SpeckPartPx} (want 24)`);

  // OC40: Placement (item 3) — when a piece cut from `under` (`behind_cuff`) sits after `front` (`over`) in the plan,
  // `occ_fg` is placed immediately before the first `over` slot (`occ_fg` index 4 < `front` index 5 < `behind_cuff` index 6),
  // with 0 px of `behind_cuff` inside the occluder; planted old placement (after last `under`-derived slot) puts `occ_fg` at index 6 > `front` index 4.
  const placeAfterOverCfg = partialCfgWithPart();
  (placeAfterOverCfg.assemble as Record<string, unknown>).cuts = [
    {
      from: 'behind',
      into: 'behind_cuff',
      polygon: [[84, 64], [112, 64], [112, 112], [84, 112]],
      draw: 'front',
      overlap: 0,
    },
  ];
  (placeAfterOverCfg.regions as Record<string, unknown>).behind_cuff = 'root';
  const placeAfterOverRun = stage(partHome, pInputs.plateRunDir, placeAfterOverCfg, 'out-place-before-over');
  const placeAfterOverParts = placeAfterOverRun.error === null ? readParts(join(partHome, 'out-place-before-over', 'parts.json')) : null;
  const placeOrderNames = placeAfterOverParts?.parts.map((pt) => pt.name) ?? [];
  const placeOccFgIdx = placeOrderNames.indexOf('occ_fg');
  const placeFrontIdx = placeOrderNames.indexOf('front');
  const placeCuffIdx = placeOrderNames.indexOf('behind_cuff');
  const cuffCanvas = placePartOnCanvas('out-place-before-over', 'behind_cuff');
  const pOccRaster = readPng(pInputs.occluder);
  let cuffInsideOccluderPx = 0;
  if (cuffCanvas !== null) {
    for (let p = 0; p < SIDE * SIDE; p++) {
      if (cuffCanvas.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE && pOccRaster.data[p * 4 + 3] > COPIED_ALPHA_ABOVE) {
        cuffInsideOccluderPx++;
      }
    }
  }
  const baseOrderWithoutOccPart = placeOrderNames.filter((n) => n !== 'occ_fg');
  const plantedOldLastUnderIdx = Math.max(baseOrderWithoutOccPart.indexOf('behind'), baseOrderWithoutOccPart.indexOf('behind_cuff'));
  const plantedOldOrder = [...baseOrderWithoutOccPart];
  plantedOldOrder.splice(plantedOldLastUnderIdx + 1, 0, 'occ_fg');
  const plantedOldOccFgIdx = plantedOldOrder.indexOf('occ_fg');
  const plantedOldFrontIdx = plantedOldOrder.indexOf('front');
  say('OC40_OCCLUDER_PART_PLACED_BEFORE_FIRST_OVER_SLOT_WHEN_UNDER_PIECE_SITS_AFTER',
    placeAfterOverRun.error === null &&
      placeOccFgIdx === 4 &&
      placeFrontIdx === 5 &&
      placeCuffIdx === 6 &&
      placeOccFgIdx < placeFrontIdx &&
      cuffInsideOccluderPx === 0 &&
      plantedOldOccFgIdx === 6 &&
      plantedOldFrontIdx === 4 &&
      plantedOldOccFgIdx > plantedOldFrontIdx,
    `order=${placeOrderNames.join('->')} (occ_fg=${placeOccFgIdx} < front=${placeFrontIdx} < behind_cuff=${placeCuffIdx}); cuff_inside_occluder=${cuffInsideOccluderPx}; planted old order=${plantedOldOrder.join('->')} (occ_fg=${plantedOldOccFgIdx} > front=${plantedOldFrontIdx})`);

  // OC41: Grow (item 5) — on OCCLUDER [48,32,80,96) (w=32, h=64, 2,048 px):
  // grow 0 -> 2,048 px and no `occluder_grow`; grow 2 -> (32+4)(64+4) = 2,448 px; grow 3 -> (32+6)(64+6) = 2,660 px;
  // `occluder_grow` round-trips through `readParts`; plants `grow: 1.5`, `grow: -1`, `grow: "2"` refuse `CONFIG_FIELD_TYPE`.
  const growCfg = (grow?: number): Record<string, unknown> => {
    const cfg = chainConfig({
      plan: [['face', 'full', 'face'], ['eye_r', 'full', 'eyewhite-r'], ['eye_l', 'full', 'eyewhite-l'], ['behind', 'full', 'legwear']],
      occluders: [declaration(pInputs.occluderSha, { part: 'occ_fg', ...(grow === undefined ? {} : { grow }) })],
    });
    delete (cfg.regions as Record<string, unknown>).front;
    (cfg.regions as Record<string, unknown>).occ_fg = 'root';
    return cfg;
  };
  const grow0Run = stage(partHome, pInputs.plateRunDir, growCfg(0), 'out-grow-0');
  const grow2Run = stage(partHome, pInputs.plateRunDir, growCfg(2), 'out-grow-2');
  const grow3Run = stage(partHome, pInputs.plateRunDir, growCfg(3), 'out-grow-3');
  const grow0Raw = grow0Run.error === null ? (JSON.parse(readFileSync(join(partHome, 'out-grow-0', 'parts.json'), 'utf8')) as Record<string, unknown>) : null;
  const grow0Parts = grow0Run.error === null ? readParts(join(partHome, 'out-grow-0', 'parts.json')) : null;
  const grow2Parts = grow2Run.error === null ? readParts(join(partHome, 'out-grow-2', 'parts.json')) : null;
  const grow3Parts = grow3Run.error === null ? readParts(join(partHome, 'out-grow-3', 'parts.json')) : null;
  const grow0Occ = grow0Parts?.parts.find((pt) => pt.name === 'occ_fg');
  const grow2Occ = grow2Parts?.parts.find((pt) => pt.name === 'occ_fg');
  const grow3Occ = grow3Parts?.parts.find((pt) => pt.name === 'occ_fg');
  const badGrowPartsPath = join(partHome, 'bad-occluder-grow-parts.json');
  if (grow2Parts !== null) {
    const rawBadGrow = JSON.parse(readFileSync(join(partHome, 'out-grow-2', 'parts.json'), 'utf8')) as { occluder_grow: Array<Record<string, unknown>> };
    rawBadGrow.occluder_grow[0].grow = 0;
    writeFileSync(badGrowPartsPath, JSON.stringify(rawBadGrow));
  }
  const growPartsReaderRefusal = grow2Parts !== null ? refusal(() => readParts(badGrowPartsPath))?.problems.find((pr) => pr.code === 'PARTS_FIELD_TYPE' && pr.object.includes('occluder_grow[0] field "grow"')) : undefined;
  const growFloatProb = refusal(() => parseConfig(chainConfig({ occluders: [declaration(pInputs.occluderSha, { grow: 1.5 })] })))?.problems.find((pr) => pr.code === 'CONFIG_FIELD_TYPE' && pr.object === 'config.assemble.occluders[0].grow');
  const growNegProb = refusal(() => parseConfig(chainConfig({ occluders: [declaration(pInputs.occluderSha, { grow: -1 })] })))?.problems.find((pr) => pr.code === 'CONFIG_FIELD_TYPE' && pr.object === 'config.assemble.occluders[0].grow');
  const growStrProb = refusal(() => parseConfig(chainConfig({ occluders: [declaration(pInputs.occluderSha, { grow: '2' })] })))?.problems.find((pr) => pr.code === 'CONFIG_FIELD_TYPE' && pr.object === 'config.assemble.occluders[0].grow');
  say('OC41_OCCLUDER_GROW_DILATES_CORE_RECORDS_PARTS_JSON_AND_REFUSES_BAD_TYPES',
    grow0Run.error === null &&
      grow2Run.error === null &&
      grow3Run.error === null &&
      grow0Raw !== null &&
      !('occluder_grow' in grow0Raw) &&
      grow0Parts?.occluder_grow === undefined &&
      grow0Occ?.opaque_px === 2048 &&
      grow2Occ?.opaque_px === 2448 &&
      grow3Occ?.opaque_px === 2660 &&
      JSON.stringify(grow2Parts?.occluder_grow) === JSON.stringify([{ occluder: 0, image: 'occluder.png', grow: 2, covered_px_before: 2048, covered_px_after: 2448 }]) &&
      JSON.stringify(grow3Parts?.occluder_grow) === JSON.stringify([{ occluder: 0, image: 'occluder.png', grow: 3, covered_px_before: 2048, covered_px_after: 2660 }]) &&
      growPartsReaderRefusal !== undefined &&
      growFloatProb !== undefined &&
      growNegProb !== undefined &&
      growStrProb !== undefined,
    `w=32,h=64: grow0=${grow0Occ?.opaque_px} (occluder_grow=${grow0Parts?.occluder_grow}), grow2=${grow2Occ?.opaque_px} (${JSON.stringify(grow2Parts?.occluder_grow)}), grow3=${grow3Occ?.opaque_px} (${JSON.stringify(grow3Parts?.occluder_grow)}); plants: float=${growFloatProb?.code}, neg=${growNegProb?.code}, str=${growStrProb?.code}, parts=${growPartsReaderRefusal?.code}`);

  // Issue #1259 controls (OC42–OC45):
  // OC42: Soft outer-ring plant (`writeSoftRingInputs`: core OCCLUDER [48,32,80,96) = 2,048 px at alpha 255;
  // outer ring width R = 2 px -> GUARD_RING_OUTER_BOX [46,30,82,98) = 2,448 px, ring N = 400 px at alpha 64 <= 128).
  // At guard 0 (and absent), the ring on `behind` carries the painting on all N = 400 px; at guard >= R (2 and 3),
  // the ring carries 0 px from the painting (all 400 px keep `LIMB_RGB`). Across every pixel of every part on the
  // 128x128 rig canvas, alpha with guard <= alpha without guard.
  const ringHome = join(dir, 'occluder-soft-ring');
  rmSync(ringHome, { recursive: true, force: true });
  const ringInputs = writeSoftRingInputs(ringHome);
  const ringCfg = (opts: { grow?: number; guard?: number; withPart?: boolean } = {}): Record<string, unknown> => {
    const cfg = chainConfig({
      plan: [['face', 'full', 'face'], ['eye_r', 'full', 'eyewhite-r'], ['eye_l', 'full', 'eyewhite-l'], ['behind', 'full', 'legwear']],
      occluders: [
        declaration(ringInputs.occluderSha, {
          ...(opts.withPart === false ? {} : { part: 'occ_fg' }),
          ...(opts.grow === undefined ? {} : { grow: opts.grow }),
          ...(opts.guard === undefined ? {} : { guard: opts.guard }),
        }),
      ],
    });
    delete (cfg.regions as Record<string, unknown>).front;
    if (opts.withPart !== false) (cfg.regions as Record<string, unknown>).occ_fg = 'root';
    return cfg;
  };
  const placeRingPartOnCanvas = (outDir: string, partName: string): Raster | null => placePartAt(ringHome, outDir, partName);
  const guardAbsentRun = stage(ringHome, ringInputs.plateRunDir, ringCfg(), 'out-guard-absent');
  const guard0Run = stage(ringHome, ringInputs.plateRunDir, ringCfg({ guard: 0 }), 'out-guard-0');
  const guard2Run = stage(ringHome, ringInputs.plateRunDir, ringCfg({ guard: 2 }), 'out-guard-2');
  const guard3Run = stage(ringHome, ringInputs.plateRunDir, ringCfg({ guard: 3 }), 'out-guard-3');
  const countRingPaintingPx = (outDir: string): { paintingPx: number; limbPx: number } => {
    const behind = placeRingPartOnCanvas(outDir, 'behind');
    if (behind === null) return { paintingPx: -1, limbPx: -1 };
    let paintingPx = 0;
    let limbPx = 0;
    for (let y = GUARD_RING_OUTER_BOX[1]; y < GUARD_RING_OUTER_BOX[3]; y++) {
      for (let x = GUARD_RING_OUTER_BOX[0]; x < GUARD_RING_OUTER_BOX[2]; x++) {
        if (isInside(OCCLUDER, x, y)) continue;
        const p = (y * SIDE + x) * 4;
        const r = behind.data[p];
        const g = behind.data[p + 1];
        const b = behind.data[p + 2];
        if (r === LIMB_RGB[0] && g === LIMB_RGB[1] && b === LIMB_RGB[2]) limbPx++;
        else paintingPx++;
      }
    }
    return { paintingPx, limbPx };
  };
  const guard0Ring = countRingPaintingPx('out-guard-0');
  const guard2Ring = countRingPaintingPx('out-guard-2');
  const guard3Ring = countRingPaintingPx('out-guard-3');
  const checkWholeRigAlphaNonIncreasing = (baseDir: string, guardedDir: string): { ok: boolean; maxDiff: number; increasedPx: number } => {
    const basePf = readParts(join(ringHome, baseDir, 'parts.json'));
    const guardedPf = readParts(join(ringHome, guardedDir, 'parts.json'));
    const allNames = new Set([...basePf.parts.map((p) => p.name), ...guardedPf.parts.map((p) => p.name)]);
    let maxDiff = 0;
    let increasedPx = 0;
    for (const name of allNames) {
      const bCan = placeRingPartOnCanvas(baseDir, name);
      const gCan = placeRingPartOnCanvas(guardedDir, name);
      if (bCan === null || gCan === null) return { ok: false, maxDiff: Number.POSITIVE_INFINITY, increasedPx: -1 };
      for (let p = 0; p < SIDE * SIDE; p++) {
        const diff = gCan.data[p * 4 + 3] - bCan.data[p * 4 + 3];
        if (diff > maxDiff) maxDiff = diff;
        if (diff > 0) increasedPx++;
      }
    }
    return { ok: increasedPx === 0 && maxDiff <= 0, maxDiff, increasedPx };
  };
  const alphaGuard2 = guard0Run.error === null && guard2Run.error === null ? checkWholeRigAlphaNonIncreasing('out-guard-0', 'out-guard-2') : { ok: false, maxDiff: 999, increasedPx: 999 };
  const alphaGuard3 = guard0Run.error === null && guard3Run.error === null ? checkWholeRigAlphaNonIncreasing('out-guard-0', 'out-guard-3') : { ok: false, maxDiff: 999, increasedPx: 999 };
  const guardAbsentPartsText = guardAbsentRun.error === null ? readFileSync(join(ringHome, 'out-guard-absent', 'parts.json'), 'utf8') : '';
  const guard0PartsText = guard0Run.error === null ? readFileSync(join(ringHome, 'out-guard-0', 'parts.json'), 'utf8') : 'x';
  say('OC42_OCCLUDER_GUARD_SOFT_RING_BLOCKS_PROJECTION_WITHOUT_INCREASING_ALPHA',
    GUARD_RING_WIDTH === 2 &&
      GUARD_RING_ALPHA === 64 &&
      GUARD_RING_OUTER_PX === 2448 &&
      GUARD_RING_PX === 400 &&
      guardAbsentRun.error === null &&
      guard0Run.error === null &&
      guard2Run.error === null &&
      guard3Run.error === null &&
      guardAbsentPartsText === guard0PartsText &&
      guard0Ring.paintingPx === 400 &&
      guard0Ring.limbPx === 0 &&
      guard2Ring.paintingPx === 0 &&
      guard2Ring.limbPx === 400 &&
      guard3Ring.paintingPx === 0 &&
      guard3Ring.limbPx === 400 &&
      alphaGuard2.ok &&
      alphaGuard3.ok,
    `R=${GUARD_RING_WIDTH}, ring=${GUARD_RING_PX} px (alpha=${GUARD_RING_ALPHA}): guard0 painting_px=${guard0Ring.paintingPx} limb_px=${guard0Ring.limbPx}; guard2 painting_px=${guard2Ring.paintingPx} limb_px=${guard2Ring.limbPx} (alpha_inc=${alphaGuard2.increasedPx}, max_diff=${alphaGuard2.maxDiff}); guard3 painting_px=${guard3Ring.paintingPx} limb_px=${guard3Ring.limbPx} (alpha_inc=${alphaGuard3.increasedPx}, max_diff=${alphaGuard3.maxDiff})`);

  // OC43: guard + grow together on the soft-ring fixture with grow g = 1 < guard G = 2:
  // - under keep = core dilated by G = 2 (2,448 px, 0 painting px on the 400-px ring, vs 204 outer-ring painting px on grow-only g = 1);
  // - occluder part (`occ_fg`) coverage = core dilated by g = 1 ((32+2)*(64+2) = 2,244 px), pixel-for-pixel equal to grow-only g = 1;
  // - UNHELD (when `part` is omitted) is unchanged vs grow-only g = 1 (2,244 rig px, first at 47,31), and guard-only G = 2 is unchanged vs guard 0 (2,048 rig px, first at 48,32).
  const grow1OnlyRun = stage(ringHome, ringInputs.plateRunDir, ringCfg({ grow: 1 }), 'out-grow1-only');
  const grow1Guard2Run = stage(ringHome, ringInputs.plateRunDir, ringCfg({ grow: 1, guard: 2 }), 'out-grow1-guard2');
  const grow1OnlyRing = countRingPaintingPx('out-grow1-only');
  const grow1Guard2Ring = countRingPaintingPx('out-grow1-guard2');
  const grow1OnlyParts = grow1OnlyRun.error === null ? readParts(join(ringHome, 'out-grow1-only', 'parts.json')) : null;
  const grow1Guard2Parts = grow1Guard2Run.error === null ? readParts(join(ringHome, 'out-grow1-guard2', 'parts.json')) : null;
  const grow1OnlyOccMeta = grow1OnlyParts?.parts.find((pt) => pt.name === 'occ_fg');
  const grow1Guard2OccMeta = grow1Guard2Parts?.parts.find((pt) => pt.name === 'occ_fg');
  const grow1OnlyOccCanvas = placeRingPartOnCanvas('out-grow1-only', 'occ_fg');
  const grow1Guard2OccCanvas = placeRingPartOnCanvas('out-grow1-guard2', 'occ_fg');
  let occPartDiffPx = 0;
  if (grow1OnlyOccCanvas !== null && grow1Guard2OccCanvas !== null) {
    for (let i = 0; i < grow1OnlyOccCanvas.data.length; i++) {
      if (grow1OnlyOccCanvas.data[i] !== grow1Guard2OccCanvas.data[i]) occPartDiffPx++;
    }
  } else {
    occPartDiffPx = -1;
  }
  const unheldBaseRun = stage(ringHome, ringInputs.plateRunDir, ringCfg({ withPart: false }), 'out-unheld-base');
  const unheldGuard2Run = stage(ringHome, ringInputs.plateRunDir, ringCfg({ guard: 2, withPart: false }), 'out-unheld-guard2');
  const unheldGrow1Run = stage(ringHome, ringInputs.plateRunDir, ringCfg({ grow: 1, withPart: false }), 'out-unheld-grow1');
  const unheldGrow1Guard2Run = stage(ringHome, ringInputs.plateRunDir, ringCfg({ grow: 1, guard: 2, withPart: false }), 'out-unheld-grow1-guard2');
  const unheldBaseLines = unheldBaseRun.lines.filter((l) => l.includes(OCCLUDER_UNHELD));
  const unheldGuard2Lines = unheldGuard2Run.lines.filter((l) => l.includes(OCCLUDER_UNHELD));
  const unheldGrow1Lines = unheldGrow1Run.lines.filter((l) => l.includes(OCCLUDER_UNHELD));
  const unheldGrow1Guard2Lines = unheldGrow1Guard2Run.lines.filter((l) => l.includes(OCCLUDER_UNHELD));
  say('OC43_OCCLUDER_GUARD_AND_GROW_TOGETHER_KEEP_DILATED_BY_MAX_WHILE_PART_AND_UNHELD_FOLLOW_GROW',
    grow1OnlyRun.error === null &&
      grow1Guard2Run.error === null &&
      unheldBaseRun.error === null &&
      unheldGuard2Run.error === null &&
      unheldGrow1Run.error === null &&
      unheldGrow1Guard2Run.error === null &&
      grow1OnlyRing.paintingPx === 204 &&
      grow1Guard2Ring.paintingPx === 0 &&
      grow1Guard2Ring.limbPx === 400 &&
      grow1OnlyOccMeta?.opaque_px === 2244 &&
      grow1Guard2OccMeta?.opaque_px === 2244 &&
      occPartDiffPx === 0 &&
      JSON.stringify(grow1Guard2Parts?.occluder_grow) === JSON.stringify([{ occluder: 0, image: 'occluder.png', grow: 1, covered_px_before: 2048, covered_px_after: 2244 }]) &&
      JSON.stringify(grow1Guard2Parts?.occluder_guard) === JSON.stringify([{ occluder: 0, image: 'occluder.png', guard: 2, guarded_px_before: 2048, guarded_px_after: 2448 }]) &&
      unheldBaseLines.length === 1 &&
      unheldBaseLines[0].includes('2048 rig px') &&
      JSON.stringify(unheldGuard2Lines) === JSON.stringify(unheldBaseLines) &&
      unheldGrow1Lines.length === 1 &&
      unheldGrow1Lines[0].includes('2244 rig px') &&
      unheldGrow1Lines[0].includes('first at 47,31') &&
      JSON.stringify(unheldGrow1Guard2Lines) === JSON.stringify(unheldGrow1Lines),
    `g=1,G=2: grow1_only ring_painting_px=${grow1OnlyRing.paintingPx} (outer 1-px ring), grow1+guard2 ring_painting_px=${grow1Guard2Ring.paintingPx}; occ_fg opaque=${grow1Guard2OccMeta?.opaque_px} (diff_bytes=${occPartDiffPx}); unheld(g=1)=${unheldGrow1Lines[0] ?? 'none'}, unheld(g=1,G=2)=${unheldGrow1Guard2Lines[0] ?? 'none'}`);

  // OC44: Refusal plants — `guard: 1.5`, `guard: -1`, `guard: "2"` each refuse `CONFIG_FIELD_TYPE` naming `config.assemble.occluders[0].guard`
  // at every config door; a `parts.json` `occluder_guard` with `guard: 0` refuses `PARTS_FIELD_TYPE`.
  const guardDoors = [parseConfig, (raw: Record<string, unknown>) => parseEarlyConfig(raw, 'assemble'), (raw: Record<string, unknown>) => parseEarlyConfig(raw, 'layers')];
  const guardFloatProbs = guardDoors.map((read) => refusal(() => read(chainConfig({ occluders: [declaration(ringInputs.occluderSha, { guard: 1.5 })] })))?.problems.find((pr) => pr.code === 'CONFIG_FIELD_TYPE' && pr.object === 'config.assemble.occluders[0].guard'));
  const guardNegProbs = guardDoors.map((read) => refusal(() => read(chainConfig({ occluders: [declaration(ringInputs.occluderSha, { guard: -1 })] })))?.problems.find((pr) => pr.code === 'CONFIG_FIELD_TYPE' && pr.object === 'config.assemble.occluders[0].guard'));
  const guardStrProbs = guardDoors.map((read) => refusal(() => read(chainConfig({ occluders: [declaration(ringInputs.occluderSha, { guard: '2' })] })))?.problems.find((pr) => pr.code === 'CONFIG_FIELD_TYPE' && pr.object === 'config.assemble.occluders[0].guard'));
  const badGuardPartsPath = join(ringHome, 'bad-occluder-guard-parts.json');
  const guard2Parts = guard2Run.error === null ? readParts(join(ringHome, 'out-guard-2', 'parts.json')) : null;
  if (guard2Parts !== null) {
    const rawBadGuard = JSON.parse(readFileSync(join(ringHome, 'out-guard-2', 'parts.json'), 'utf8')) as { occluder_guard: Array<Record<string, unknown>> };
    rawBadGuard.occluder_guard[0].guard = 0;
    writeFileSync(badGuardPartsPath, JSON.stringify(rawBadGuard));
  }
  const guardPartsReaderRefusal = guard2Parts !== null ? refusal(() => readParts(badGuardPartsPath))?.problems.find((pr) => pr.code === 'PARTS_FIELD_TYPE' && pr.object.includes('occluder_guard[0] field "guard"')) : undefined;
  say('OC44_OCCLUDER_GUARD_REFUSES_BAD_CONFIG_AND_PARTS_TYPES',
    guardFloatProbs.every((p) => p !== undefined) &&
      guardNegProbs.every((p) => p !== undefined) &&
      guardStrProbs.every((p) => p !== undefined) &&
      guardPartsReaderRefusal !== undefined,
    `float=${guardFloatProbs[0]?.code}@${guardFloatProbs[0]?.object}, neg=${guardNegProbs[0]?.code}@${guardNegProbs[0]?.object}, str=${guardStrProbs[0]?.code}@${guardStrProbs[0]?.object}, parts=${guardPartsReaderRefusal?.code}@${guardPartsReaderRefusal?.object}`);

  // OC45: `occluder_guard` round-trips through `readParts`; absent when `guard` is 0 or omitted;
  // when `guard <= grow` (`grow: 3, guard: 2`), the record is still written and `guarded_px_after` (2,660) equals the grow-only under keep's count.
  const grow3OnlyRingRun = stage(ringHome, ringInputs.plateRunDir, ringCfg({ grow: 3 }), 'out-grow3-only');
  const grow3Guard2RingRun = stage(ringHome, ringInputs.plateRunDir, ringCfg({ grow: 3, guard: 2 }), 'out-grow3-guard2');
  const guard0Raw = guard0Run.error === null ? (JSON.parse(readFileSync(join(ringHome, 'out-guard-0', 'parts.json'), 'utf8')) as Record<string, unknown>) : null;
  const guard0Parts = guard0Run.error === null ? readParts(join(ringHome, 'out-guard-0', 'parts.json')) : null;
  const guard3Parts = guard3Run.error === null ? readParts(join(ringHome, 'out-guard-3', 'parts.json')) : null;
  const grow3OnlyRingParts = grow3OnlyRingRun.error === null ? readParts(join(ringHome, 'out-grow3-only', 'parts.json')) : null;
  const grow3Guard2RingParts = grow3Guard2RingRun.error === null ? readParts(join(ringHome, 'out-grow3-guard2', 'parts.json')) : null;
  const grow3OnlyBehindBytes = grow3OnlyRingRun.error === null ? readFileSync(join(ringHome, 'out-grow3-only', 'parts', 'behind.png')) : null;
  const grow3Guard2BehindBytes = grow3Guard2RingRun.error === null ? readFileSync(join(ringHome, 'out-grow3-guard2', 'parts', 'behind.png')) : null;
  const grow3OnlyOccBytes = grow3OnlyRingRun.error === null ? readFileSync(join(ringHome, 'out-grow3-only', 'parts', 'occ_fg.png')) : null;
  const grow3Guard2OccBytes = grow3Guard2RingRun.error === null ? readFileSync(join(ringHome, 'out-grow3-guard2', 'parts', 'occ_fg.png')) : null;
  say('OC45_OCCLUDER_GUARD_ROUND_TRIPS_OMITS_WHEN_ZERO_AND_RECORDS_NO_OP_UNDER_GROW',
    grow3OnlyRingRun.error === null &&
      grow3Guard2RingRun.error === null &&
      guard0Raw !== null &&
      !('occluder_guard' in guard0Raw) &&
      guard0Parts?.occluder_guard === undefined &&
      JSON.stringify(guard2Parts?.occluder_guard) === JSON.stringify([{ occluder: 0, image: 'occluder.png', guard: 2, guarded_px_before: 2048, guarded_px_after: 2448 }]) &&
      JSON.stringify(guard3Parts?.occluder_guard) === JSON.stringify([{ occluder: 0, image: 'occluder.png', guard: 3, guarded_px_before: 2048, guarded_px_after: 2660 }]) &&
      JSON.stringify(grow3OnlyRingParts?.occluder_grow) === JSON.stringify([{ occluder: 0, image: 'occluder.png', grow: 3, covered_px_before: 2048, covered_px_after: 2660 }]) &&
      grow3OnlyRingParts?.occluder_guard === undefined &&
      JSON.stringify(grow3Guard2RingParts?.occluder_grow) === JSON.stringify([{ occluder: 0, image: 'occluder.png', grow: 3, covered_px_before: 2048, covered_px_after: 2660 }]) &&
      JSON.stringify(grow3Guard2RingParts?.occluder_guard) === JSON.stringify([{ occluder: 0, image: 'occluder.png', guard: 2, guarded_px_before: 2048, guarded_px_after: 2660 }]) &&
      grow3OnlyBehindBytes !== null &&
      grow3Guard2BehindBytes !== null &&
      Buffer.compare(grow3OnlyBehindBytes, grow3Guard2BehindBytes) === 0 &&
      grow3OnlyOccBytes !== null &&
      grow3Guard2OccBytes !== null &&
      Buffer.compare(grow3OnlyOccBytes, grow3Guard2OccBytes) === 0,
    `guard0=${guard0Parts?.occluder_guard}, guard2=${JSON.stringify(guard2Parts?.occluder_guard)}, guard3=${JSON.stringify(guard3Parts?.occluder_guard)}, grow3+guard2=${JSON.stringify(grow3Guard2RingParts?.occluder_guard)} (grow3 covered_after=${grow3OnlyRingParts?.occluder_grow?.[0]?.covered_px_after})`);
}
