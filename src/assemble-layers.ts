import { unionTakenSources } from './takesource.ts';
import type { PartVisibility } from './partvisibility.ts';
import { copyDepthMaterial } from './depthsheets.ts';
import { COPIED_ALPHA_ABOVE } from './occluders.ts';
import type { ArmSplit, ControlSkeleton, PlanEntry, Run } from './config.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { CORE_ALPHA, type Layer, type LayerSet, NEAR_WHITE_MIN, OPAQUE_ALPHA_ABOVE } from './layers.ts';
import {
  connectedComponents,
  crop,
  fillHoles,
  type Mask,
  morphClose,
  newFloatImage,
  newMask,
  newRaster,
  type Raster,
  resize,
  warpAffine,
} from './raster/index.ts';
import { type LayerTagReading, readAuthorTag, readLayerTag } from './tags.ts';
import { f32, GHOST_MIN_AREA, GHOST_MIN_FRACTION, CORE_KERNEL, PROPOSE_MIN_PX } from './assemble-pixels.ts';
import { HEAD_FACE_COVERAGE_FLOOR, type Frame } from './assemble-geometry.ts';

// ---------------------------------------------------------------------------
// step 1 — ghost clean-up
// ---------------------------------------------------------------------------

/**
 * Place a layer's pixels on its run's `resolution x resolution` canvas.
 * `readWrapperLayers`/`readPsdLayers` already refused a box outside it.
 */
export function placeLayer(layer: Pick<Layer, 'pixels' | 'left' | 'top'>, resolution: number, visibility?: PartVisibility): Raster {
  const out = newRaster(resolution, resolution);
  const p = layer.pixels;
  for (let y = 0; y < p.height; y++) {
    out.data.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), ((layer.top + y) * resolution + layer.left) * 4);
  }
  visibility?.rows(out, p, 0, 0, p.width, p.height, layer.left, layer.top);
  return out;
}

/**
 * Step 1. See-through writes every tag, and an empty tag still carries a few
 * dozen sub-threshold pixels scattered at the canvas edge.
 *
 * ⚖️ Invariant: afterwards the layer's alpha is non-zero only on the 8-connected
 * components of `alpha > 8` whose area is at least `GHOST_MIN_AREA` and at
 * least `GHOST_MIN_FRACTION` of the largest component's; every other pixel —
 * including every pixel of alpha 8 or less — has alpha 0. Colour channels are
 * untouched. `ghostPx` counts the `alpha > 8` pixels removed. A layer with no
 * `alpha > 8` pixel comes back fully transparent with `ghostPx` 0.
 * (`assemble_parts.py` `clean`.)
 */
export function cleanGhosts(canvas: Raster, visibility?: PartVisibility): { canvas: Raster; ghostPx: number } {
  const { width: w, height: h } = canvas;
  const out: Raster = { width: w, height: h, data: new Uint8ClampedArray(canvas.data) };
  visibility?.clone(canvas, out);
  const m = newMask(w, h);
  let any = false;
  for (let i = 0; i < w * h; i++) {
    if (canvas.data[i * 4 + 3] > OPAQUE_ALPHA_ABOVE) {
      m.data[i] = 1;
      any = true;
    }
  }
  if (!any) {
    for (let i = 0; i < w * h; i++) out.data[i * 4 + 3] = 0;
    return { canvas: out, ghostPx: 0 };
  }
  const cc = connectedComponents(m, 8);
  let big = 0;
  for (let l = 1; l < cc.count; l++) big = Math.max(big, cc.stats[l].area);
  const keep = new Uint8Array(cc.count);
  for (let l = 1; l < cc.count; l++) keep[l] = cc.stats[l].area >= Math.max(GHOST_MIN_AREA, GHOST_MIN_FRACTION * big) ? 1 : 0;
  let ghostPx = 0;
  for (let i = 0; i < w * h; i++) {
    const l = cc.labels[i];
    if (keep[l] === 0) {
      if (m.data[i] === 1) ghostPx++;
      out.data[i * 4 + 3] = 0;
    }
  }
  return { canvas: out, ghostPx };
}

export interface RunLayer {
  tag: string;
  /** The cleaned run-space canvas. */
  canvas: Raster;
  drawOrder: number;
  ghostPx: number;
  /** `alpha > 8` pixels after clean-up, in run pixels. */
  opaqueRunPx: number;
}

/** Every layer of a run, placed and cleaned, in draw order (back to front). */
export function runLayers(set: LayerSet, resolution: number, visibility?: PartVisibility): RunLayer[] {
  return set.layers.map((layer) => {
    const { canvas, ghostPx } = cleanGhosts(placeLayer(layer, resolution, visibility), visibility);
    let opaqueRunPx = 0;
    for (let i = 3; i < canvas.data.length; i += 4) if (canvas.data[i] > OPAQUE_ALPHA_ABOVE) opaqueRunPx++;
    return { tag: layer.name, canvas, drawOrder: layer.drawOrder, ghostPx, opaqueRunPx };
  });
}

/**
 * The integer split column(s) `armSplit` defines on run row `y`: pixels with
 * `x < col` lie on the `handwear-r` side (left of the split in the image) and
 * pixels with `x >= col` lie on the `handwear-l` side.
 */
function splitColumnsAtRow(y: number, armSplit: ArmSplit): number[] {
  if (armSplit.x !== undefined) return [Math.ceil(armSplit.x)];
  const pts = armSplit.line ?? [];
  if (pts.length === 0) return [0];
  const cols: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [xA, yA] = pts[i];
    const [xB, yB] = pts[i + 1];
    if (y < Math.min(yA, yB) || y > Math.max(yA, yB)) continue;
    if (yA === yB) {
      cols.push(Math.ceil(Math.min(xA, xB)));
      if (xA !== xB) cols.push(Math.ceil(Math.max(xA, xB)));
    } else {
      cols.push(Math.ceil(xA + ((y - yA) * (xB - xA)) / (yB - yA)));
    }
  }
  if (cols.length === 0) {
    let minY = pts[0][1];
    let minX = pts[0][0];
    let maxY = pts[0][1];
    let maxX = pts[0][0];
    for (const [px, py] of pts) {
      if (py < minY) {
        minY = py;
        minX = px;
      }
      if (py > maxY) {
        maxY = py;
        maxX = px;
      }
    }
    cols.push(Math.ceil(y < minY ? minX : maxX));
  }
  return [...new Set(cols)].sort((a, b) => a - b);
}

/**
 * Separate an overlapping handwear layer of the full run into `handwear-r` and
 * `handwear-l` along `seethrough.arm_split` (issue #439), placed in the draw
 * order `armSplit.order` declares.
 *
 * Refuses under `ASSEMBLE_ARM_SPLIT_CUTS_ARM` when:
 * - the polyline crosses a single horizontal opaque run at two or more columns;
 * - on a row where the two arms already have separate horizontal opaque runs,
 *   the split falls strictly inside one of those runs;
 * - either resulting arm layer is left with 0 opaque pixels, or an arm is cut
 *   into disconnected components.
 */
export function applyArmSplit(set: LayerSet, resolution: number, armSplit: ArmSplit, visibility?: PartVisibility): LayerSet {
  const handLayers = set.layers.filter((l) => l.name === 'handwear-r' || l.name === 'handwear-l');
  if (handLayers.length === 0) {
    refuseIfAny([
      {
        code: 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
        object: 'config.seethrough.arm_split',
        detail: `the full run (${set.source}) holds neither "handwear-r" nor "handwear-l"; a handwear layer with opaque pixels on both sides of the split is required`,
      },
    ]);
  }
  const combinedRaw = newRaster(resolution, resolution);
  const scalarOwners = handLayers.some(l => l.depthSheet !== undefined) ? new Int32Array(resolution * resolution).fill(-1) : null;
  for (const [layerIndex, l] of handLayers.entries()) {
    const { canvas } = cleanGhosts(placeLayer(l, resolution, visibility), visibility);
    for (let p = 0; p < resolution * resolution; p++) {
      if (canvas.data[p * 4 + 3] === 0) continue;
      combinedRaw.data.set(canvas.data.subarray(p * 4, p * 4 + 4), p * 4);
      if (scalarOwners !== null) scalarOwners[p] = layerIndex;
      visibility?.copy(combinedRaw, p, canvas);
    }
  }
  const { canvas: combined } = cleanGhosts(combinedRaw, visibility);
  const rightCanvas = newRaster(resolution, resolution);
  const leftCanvas = newRaster(resolution, resolution);
  let firstCutRun: { y: number; rx0: number; rx1: number; col: number } | null = null;
  for (let y = 0; y < resolution; y++) {
    const runs: Array<[number, number]> = [];
    let x = 0;
    while (x < resolution) {
      if (combined.data[(y * resolution + x) * 4 + 3] <= OPAQUE_ALPHA_ABOVE) {
        x++;
        continue;
      }
      const rx0 = x;
      while (x + 1 < resolution && combined.data[(y * resolution + x + 1) * 4 + 3] > OPAQUE_ALPHA_ABOVE) x++;
      runs.push([rx0, x]);
      x++;
    }
    const cols = splitColumnsAtRow(y, armSplit);
    for (const [rx0, rx1] of runs) {
      const cutting = cols.filter((c) => rx0 < c && c <= rx1);
      if (cutting.length >= 2) {
        refuseIfAny([
          {
            code: 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
            object: 'config.seethrough.arm_split',
            detail: `cuts the pixel run x = ${rx0}..${rx1} on run row ${y} at columns ${cutting.join(', ')}, splitting one arm's pixel run into multiple parts; a line that crosses each horizontal pixel run at most once is required`,
          },
        ]);
      }
      if (runs.length >= 2 && cutting.length > 0) {
        refuseIfAny([
          {
            code: 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
            object: 'config.seethrough.arm_split',
            detail: `cuts the pixel run x = ${rx0}..${rx1} on run row ${y} at column ${cutting[0]} into ${rx0}..${cutting[0] - 1} and ${cutting[0]}..${rx1} (row ${y} holds separate arm runs ${runs.map(([a, b]) => `${a}..${b}`).join(', ')}); a split between the arms (${runs[0][1] + 1} <= x <= ${runs[runs.length - 1][0]}) is required so no pixel run of one arm is cut into two parts`,
          },
        ]);
      }
      if (cutting.length === 1 && firstCutRun === null) firstCutRun = { y, rx0, rx1, col: cutting[0] };
    }
    const col = (runs.length === 1 ? cols.find((c) => runs[0][0] < c && c <= runs[0][1]) : undefined) ?? cols[0];
    for (let cx = 0; cx < resolution; cx++) {
      const p = (y * resolution + cx) * 4;
      if (combined.data[p + 3] === 0) continue;
      const dst = cx < col ? rightCanvas : leftCanvas;
      dst.data.set(combined.data.subarray(p, p + 4), p);
      visibility?.copy(dst, p / 4, combined);
    }
  }
  const maskOf = (r: Raster): { mask: Mask; opaque: number; x0: number; y0: number; x1: number; y1: number } => {
    const mask = newMask(resolution, resolution);
    let opaque = 0;
    let x0 = resolution;
    let y0 = resolution;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const a = r.data[(y * resolution + x) * 4 + 3];
        if (a > OPAQUE_ALPHA_ABOVE) {
          mask.data[y * resolution + x] = 1;
          opaque++;
        }
        if (a > 0) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    return { mask, opaque, x0, y0, x1, y1 };
  };
  const mr = maskOf(rightCanvas);
  const ml = maskOf(leftCanvas);
  if (mr.opaque === 0 || ml.opaque === 0) {
    const emptyTag = mr.opaque === 0 ? 'handwear-r' : 'handwear-l';
    const fullTag = mr.opaque === 0 ? 'handwear-l' : 'handwear-r';
    refuseIfAny([
      {
        code: 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
        object: 'config.seethrough.arm_split',
        detail: `leaves "${emptyTag}" with 0 opaque pixels and "${fullTag}" with ${mr.opaque + ml.opaque}; a split that separates the overlapping handwear into two non-empty arm layers is required`,
      },
    ]);
  }
  const ccR = connectedComponents(mr.mask, 8);
  const ccL = connectedComponents(ml.mask, 8);
  for (const [tag, cc] of [
    ['handwear-r', ccR],
    ['handwear-l', ccL],
  ] as const) {
    const comps = cc.count - 1;
    if (comps > 1) {
      const cutNote = firstCutRun !== null ? ` (cutting pixel run x = ${firstCutRun.rx0}..${firstCutRun.rx1} on run row ${firstCutRun.y} at column ${firstCutRun.col})` : '';
      refuseIfAny([
        {
          code: 'ASSEMBLE_ARM_SPLIT_CUTS_ARM',
          object: 'config.seethrough.arm_split',
          detail: `cuts "${tag}" into ${comps} disconnected components${cutNote}; a split that separates the two arms without cutting one arm into two parts is required`,
        },
      ]);
    }
  }
  const refLayer = handLayers.reduce((best, l) => (l.opaquePx > best.opaquePx ? l : best), handLayers[0]);
  const makeLayer = (name: 'handwear-r' | 'handwear-l', canvas: Raster, m: ReturnType<typeof maskOf>): Layer => copyDepthMaterial({
    name,
    tag: readLayerTag(name) as LayerTagReading,
    file: refLayer.file,
    takenLayers: unionTakenSources(handLayers.map(l => l.takenLayers)),
    pixels: visibilityCrop(canvas, m.x0, m.y0, m.x1 - m.x0 + 1, m.y1 - m.y0 + 1, visibility),
    left: m.x0,
    top: m.y0,
    right: m.x1 + 1,
    bottom: m.y1 + 1,
    depth: refLayer.depth,
    drawOrder: 0,
    opaquePx: m.opaque,
  }, handLayers, (x, y) => { const owner = scalarOwners?.[Math.floor(y) * resolution + Math.floor(x)] ?? -1; return owner < 0 ? [] : [{ layer: handLayers[owner], x, y, weight: 1 }]; });
  const byTag = {
    'handwear-r': makeLayer('handwear-r', rightCanvas, mr),
    'handwear-l': makeLayer('handwear-l', leftCanvas, ml),
  };
  const insertAt = set.layers.findIndex((l) => l === refLayer);
  const nextLayers: Layer[] = [];
  set.layers.forEach((l, i) => {
    if (i === insertAt) nextLayers.push(byTag[armSplit.order[0]], byTag[armSplit.order[1]]);
    if (l.name !== 'handwear-r' && l.name !== 'handwear-l') nextLayers.push({ ...l });
  });
  nextLayers.forEach((l, i) => {
    l.drawOrder = i;
  });
  return { ...set, layers: nextLayers };
}

/**
 * Apply `seethrough.arm_split`'s draw order to `assemble.plan` (issue #439):
 * a lone `full:handwear-*` row is expanded into `[handwear_r, handwear_l]` in
 * `armSplit.order`, and two `full:handwear-*` rows are ordered as `armSplit.order`
 * declares.
 */
export function armSplitPlan(plan: readonly PlanEntry[], armSplit: ArmSplit | undefined): PlanEntry[] {
  if (armSplit === undefined) return [...plan];
  const fullHwIndices = plan.map((e, i) => (e[1] === 'full' && (e[2] === 'handwear-r' || e[2] === 'handwear-l') ? i : -1)).filter((i) => i >= 0);
  if (fullHwIndices.length === 1) {
    const idx = fullHwIndices[0];
    const [t0, t1] = armSplit.order;
    return [...plan.slice(0, idx), [aliasOf(t0), 'full', t0], [aliasOf(t1), 'full', t1], ...plan.slice(idx + 1)];
  }
  if (fullHwIndices.length === 2) {
    const [i0, i1] = fullHwIndices;
    const e0 = plan[i0];
    const e1 = plan[i1];
    if (e0[2] !== e1[2] && e0[2] !== armSplit.order[0]) {
      const out = [...plan];
      out[i0] = e1;
      out[i1] = e0;
      return out;
    }
  }
  return [...plan];
}

/**
 * Issue #490: the minimum Euclidean RGB distance between the sleeve above the
 * wrist and the non-skin overgarment drape extending more than one forearm
 * length below the wrist for `splitMergedArmRuns` to split the merged
 * `handwear-r` / `handwear-l` layer into `drape-<s>`, `handwear-<s>` and
 * `hand-<s>` instead of refusing with `SEETHROUGH_ARM_RUN_MERGED`.
 *
 * Measured across the 9-standee corpus (issue #490, `forearm = 211.3` run px):
 * the 6 clean standees hold `spanBelowWrist <= 94.9` px (`<= 0.45x` forearm) and
 * the 3 merged standees hold `264.9..425.9` px (`1.25x..2.02x` forearm), placing
 * the `1.0x` forearm threshold inside the `0.45x..1.25x` gap; on the 3 merged
 * standees (`780..4,787` skin hand px vs the `GHOST_MIN_AREA = 40` px floor),
 * the two with distinct sleeve and drape colours measure Euclidean RGB distance
 * `103.6 / 106.9` (`standee-1`) and `215.7 / 236.0` (`standee-2`), while the
 * one whose outer robe shares the sleeve's colour measures `20.8 / 28.2`
 * (`standee-5`), placing `80` between `28.2` and `103.6`.
 */
export const ARM_DRAPE_COLOR_DISTANCE = 80;

function medianChannelRgb(pixels: ReadonlyArray<readonly [number, number, number]>): [number, number, number] | null {
  if (pixels.length === 0) return null;
  const rs = pixels.map((p) => p[0]).sort((a, b) => a - b);
  const gs = pixels.map((p) => p[1]).sort((a, b) => a - b);
  const bs = pixels.map((p) => p[2]).sort((a, b) => a - b);
  const mid = Math.floor(pixels.length / 2);
  return [rs[mid], gs[mid], bs[mid]];
}

function rgbDist(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function faceMedianRgb(set: LayerSet, resolution: number): [number, number, number] {
  const face = set.layers.find((l) => l.name === 'face');
  if (face === undefined) return [250, 225, 210];
  const { canvas } = cleanGhosts(placeLayer(face, resolution));
  const px: Array<[number, number, number]> = [];
  for (let i = 0; i < resolution * resolution; i++) {
    const a = canvas.data[i * 4 + 3];
    if (a < CORE_ALPHA) continue;
    const r = canvas.data[i * 4];
    const g = canvas.data[i * 4 + 1];
    const b = canvas.data[i * 4 + 2];
    if (Math.min(r, g, b) > NEAR_WHITE_MIN) continue;
    px.push([r, g, b]);
  }
  return medianChannelRgb(px) ?? [250, 225, 210];
}

/**
 * Issue #490: inspect `handwear-r` and `handwear-l` in the full run against the
 * pose keypoints (`generation.control.skeleton`). When an arm layer holds a
 * skin-coloured hand cluster at `<s>_wrist` (`>= GHOST_MIN_AREA` = `40` opaque
 * run px) and its non-skin pixels reach more than `1.0x` the forearm length
 * (`|wrist - elbow|`) below `<s>_wrist`, See-through merged the sleeve, the
 * hand and the overgarment drape into one arm layer.
 *
 * - When the Euclidean RGB distance between the sleeve above the wrist and the
 *   drape below the wrist is at least {@link ARM_DRAPE_COLOR_DISTANCE} (`80`),
 *   splits `handwear-<s>` into three layers in draw order (back to front):
 *   `drape-<s>` (overgarment below the cut), `handwear-<s>` (the sleeve above
 *   the cut) and `hand-<s>` (the skin hand cluster at the wrist).
 * - When that distance is below {@link ARM_DRAPE_COLOR_DISTANCE}, refuses with
 *   `SEETHROUGH_ARM_RUN_MERGED` naming the layer, the span below the wrist vs
 *   the forearm length, the sleeve and drape RGBs and their Euclidean distance.
 */
export function splitMergedArmRunsWithNotes(
  set: LayerSet,
  resolution: number,
  frame: Pick<Frame, 'fullPad' | 'fullPadTop' | 'fullK'>,
  sourceW: number,
  sourceH: number,
  keySkeleton: ControlSkeleton,
  visibility?: PartVisibility,
): { set: LayerSet; notes: string[] } {
  const [latentW, latentH] = keySkeleton.latent;
  const sx = sourceW / latentW;
  const sy = sourceH / latentH;
  const toRun = (pt: readonly [number, number]): { x: number; y: number } => ({
    x: (pt[0] * sx + frame.fullPad) / frame.fullK,
    y: (pt[1] * sy + frame.fullPadTop) / frame.fullK,
  });
  const fRGB = faceMedianRgb(set, resolution);
  const problems: Problem[] = [];
  const notes: string[] = [];
  const replacements = new Map<'handwear-r' | 'handwear-l', Layer[]>();

  for (const s of ['r', 'l'] as const) {
    const tag = `handwear-${s}` as const;
    const hwLayer = set.layers.find((l) => l.name === tag);
    if (hwLayer === undefined) continue;
    const { canvas: cleaned } = cleanGhosts(placeLayer(hwLayer, resolution, visibility), visibility);
    const sh = toRun(keySkeleton.points[`${s}_shoulder`]);
    const el = toRun(keySkeleton.points[`${s}_elbow`]);
    const wr = toRun(keySkeleton.points[`${s}_wrist`]);
    const fdx = wr.x - el.x;
    const fdy = wr.y - el.y;
    const forearm = Math.sqrt(fdx * fdx + fdy * fdy);
    if (!(forearm > 0)) continue;

    // 1. Skin-coloured hand cluster in the wrist window.
    const skinRaw = newMask(resolution, resolution);
    const winX0 = Math.max(0, Math.floor(wr.x - 0.45 * forearm));
    const winX1 = Math.min(resolution - 1, Math.ceil(wr.x + 0.45 * forearm));
    const winY0 = Math.max(0, Math.floor(wr.y - 0.65 * forearm));
    const winY1 = Math.min(resolution - 1, Math.ceil(wr.y + 0.35 * forearm));
    for (let y = winY0; y <= winY1; y++) {
      for (let x = winX0; x <= winX1; x++) {
        const idx = (y * resolution + x) * 4;
        const a = cleaned.data[idx + 3];
        if (a <= OPAQUE_ALPHA_ABOVE) continue;
        const r = cleaned.data[idx];
        const g = cleaned.data[idx + 1];
        const b = cleaned.data[idx + 2];
        if (Math.min(r, g, b) > NEAR_WHITE_MIN) continue;
        const fDist = rgbDist([r, g, b], fRGB);
        const warmOrder = r >= g && g >= b && r - b >= 12 && g - b <= 45;
        if (warmOrder && (fDist < 65 || (r > 145 && g > 95 && b > 55 && r - b <= 95))) {
          skinRaw.data[y * resolution + x] = 1;
        }
      }
    }
    const skinClosed = fillHoles(morphClose(skinRaw, CORE_KERNEL));
    const cc = connectedComponents(skinClosed, 8);
    const keepHand = new Uint8Array(cc.count);
    for (let c = 1; c < cc.count; c++) {
      const st = cc.stats[c];
      if (st.area < GHOST_MIN_AREA) continue;
      const dx = wr.x < st.left ? st.left - wr.x : wr.x > st.left + st.width - 1 ? wr.x - (st.left + st.width - 1) : 0;
      const dy = wr.y < st.top ? st.top - wr.y : wr.y > st.top + st.height - 1 ? wr.y - (st.top + st.height - 1) : 0;
      if (Math.sqrt(dx * dx + dy * dy) <= 0.35 * forearm) keepHand[c] = 1;
    }
    const handMask = newMask(resolution, resolution);
    let handPx = 0;
    let handMinY = resolution;
    let handMaxY = -1;
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const i = y * resolution + x;
        if (keepHand[cc.labels[i]] === 1 && cleaned.data[i * 4 + 3] > OPAQUE_ALPHA_ABOVE) {
          handMask.data[i] = 1;
          handPx++;
          if (y < handMinY) handMinY = y;
          if (y > handMaxY) handMaxY = y;
        }
      }
    }
    if (handPx < GHOST_MIN_AREA) continue;

    // 2. Non-skin span below the wrist vs forearm length.
    let nonSkinMaxY = -1;
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const i = y * resolution + x;
        if (cleaned.data[i * 4 + 3] > OPAQUE_ALPHA_ABOVE && handMask.data[i] === 0) {
          if (y > nonSkinMaxY) nonSkinMaxY = y;
        }
      }
    }
    const spanBelowWrist = nonSkinMaxY - wr.y;
    if (!(spanBelowWrist > forearm)) continue;

    // 3. Sleeve vs drape colour distance.
    const midArmY = Math.round((sh.y + wr.y) / 2);
    const band1Px: Array<[number, number, number]> = [];
    const band2Px: Array<[number, number, number]> = [];
    const drapePx: Array<[number, number, number]> = [];
    const wrFloor = Math.floor(wr.y);
    const drapeStart = Math.floor(wr.y + 0.15 * forearm);
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const i = y * resolution + x;
        if (handMask.data[i] === 1) continue;
        const a = cleaned.data[i * 4 + 3];
        if (a < CORE_ALPHA) continue;
        const r = cleaned.data[i * 4];
        const g = cleaned.data[i * 4 + 1];
        const b = cleaned.data[i * 4 + 2];
        if (Math.min(r, g, b) > NEAR_WHITE_MIN) continue;
        if (y <= wrFloor) {
          if (y < midArmY) band1Px.push([r, g, b]);
          else band2Px.push([r, g, b]);
        } else if (y >= drapeStart) {
          drapePx.push([r, g, b]);
        }
      }
    }
    const c1 = medianChannelRgb(band1Px);
    const c2 = medianChannelRgb(band2Px);
    const drapeRGB = medianChannelRgb(drapePx);
    const d1 = c1 !== null && drapeRGB !== null ? rgbDist(c1, drapeRGB) : 0;
    const d2 = c2 !== null && drapeRGB !== null ? rgbDist(c2, drapeRGB) : 0;
    const bestDist = Math.max(d1, d2);
    const sleeveRGB = (d1 >= d2 ? c1 ?? c2 : c2 ?? c1) ?? [0, 0, 0];
    const drapeShown = drapeRGB ?? [0, 0, 0];

    if (drapeRGB === null || (c1 === null && c2 === null) || bestDist < ARM_DRAPE_COLOR_DISTANCE) {
      problems.push({
        code: 'SEETHROUGH_ARM_RUN_MERGED',
        object: `the full run (${set.source}) layer "${tag}"`,
        detail:
          `merges the sleeve, the hand (${handPx} skin px around ${s}_wrist at (${Math.round(wr.x)}, ${Math.round(wr.y)}), rows y=${handMinY}..${handMaxY}) and the overgarment into one arm layer: non-skin pixels reach y=${nonSkinMaxY}, ${spanBelowWrist.toFixed(1)} px (${(spanBelowWrist / forearm).toFixed(2)}x the forearm length ${forearm.toFixed(1)} px from ${s}_elbow to ${s}_wrist) below ${s}_wrist, and the sleeve above ${s}_wrist (rgb(${sleeveRGB.join(', ')})) and the drape below ${s}_wrist (rgb(${drapeShown.join(', ')})) have Euclidean RGB distance ${bestDist.toFixed(1)} (< ${ARM_DRAPE_COLOR_DISTANCE}); ` +
          `non-skin pixels reaching at most 1.0x the forearm length (${forearm.toFixed(1)} px) below ${s}_wrist, or a sleeve-to-drape Euclidean RGB distance of at least ${ARM_DRAPE_COLOR_DISTANCE} so the stage can split "${tag}" into "drape-${s}", "${tag}" and "hand-${s}", is required — change config.seethrough.seed and re-run comfy seethrough --config <config.json> (or pass --seed <n>), split the merged layer into author: layers in the full run, or cut the overgarment from the sleeve in config.assemble.cuts`,
      });
      continue;
    }

    // 4. Split into drape-<s>, handwear-<s> and hand-<s> (back to front).
    const cutY = Math.max(Math.round(wr.y), handMaxY);
    const elY = Math.round(el.y);
    const drapeCanvas = newRaster(resolution, resolution);
    const sleeveCanvas = newRaster(resolution, resolution);
    const handCanvas = newRaster(resolution, resolution);
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const i = y * resolution + x;
        const p = i * 4;
        if (cleaned.data[p + 3] === 0) continue;
        if (handMask.data[i] === 1) {
          handCanvas.data.set(cleaned.data.subarray(p, p + 4), p);
        } else if (y > cutY) {
          drapeCanvas.data.set(cleaned.data.subarray(p, p + 4), p);
        } else if (d2 < ARM_DRAPE_COLOR_DISTANCE && y > elY) {
          const px: [number, number, number] = [cleaned.data[p], cleaned.data[p + 1], cleaned.data[p + 2]];
          const dst = rgbDist(px, drapeRGB) < rgbDist(px, sleeveRGB) ? drapeCanvas.data : sleeveCanvas.data;
          dst.set(cleaned.data.subarray(p, p + 4), p);
        } else {
          sleeveCanvas.data.set(cleaned.data.subarray(p, p + 4), p);
        }
      }
    }
    const buildSplitLayer = (name: string, canvas: Raster): Layer | null => {
      let opaque = 0;
      let x0 = resolution;
      let y0 = resolution;
      let x1 = -1;
      let y1 = -1;
      for (let y = 0; y < resolution; y++) {
        for (let x = 0; x < resolution; x++) {
          const a = canvas.data[(y * resolution + x) * 4 + 3];
          if (a > OPAQUE_ALPHA_ABOVE) opaque++;
          if (a > 0) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      if (opaque === 0 || x1 < x0) return null;
      visibility?.clone(cleaned, canvas);
      visibility?.forgetNative(canvas); // The split discarded part of the source before the warp.
      return copyDepthMaterial({
        name,
        tag: readLayerTag(name) as LayerTagReading,
        file: hwLayer.file,
        ...(hwLayer.takenLayers === undefined ? {} : { takenLayers: hwLayer.takenLayers }),
        pixels: visibilityCrop(canvas, x0, y0, x1 - x0 + 1, y1 - y0 + 1, visibility),
        left: x0,
        top: y0,
        right: x1 + 1,
        bottom: y1 + 1,
        depth: hwLayer.depth,
        drawOrder: 0,
        opaquePx: opaque,
      }, [hwLayer], (x, y) => [{ layer: hwLayer, x, y, weight: 1 }]);
    };
    const drapeLayer = buildSplitLayer(`drape-${s}`, drapeCanvas);
    const sleeveLayer = buildSplitLayer(tag, sleeveCanvas);
    const handLayer = buildSplitLayer(`hand-${s}`, handCanvas);
    if (drapeLayer !== null && sleeveLayer !== null && handLayer !== null) {
      replacements.set(tag, [drapeLayer, sleeveLayer, handLayer]);
      notes.push(
        `${tag}: merged arm layer (${handPx} skin hand px at ${s}_wrist y=${handMinY}..${handMaxY}, non-skin reaching y=${nonSkinMaxY}, ${(spanBelowWrist / forearm).toFixed(2)}x forearm ${forearm.toFixed(1)} px; sleeve rgb(${sleeveRGB.join(', ')}) vs drape rgb(${drapeRGB.join(', ')}) Euclidean distance ${bestDist.toFixed(1)} >= ${ARM_DRAPE_COLOR_DISTANCE}) -> split into drape-${s} (${drapeLayer.opaquePx} px), ${tag} (${sleeveLayer.opaquePx} px) and hand-${s} (${handLayer.opaquePx} px)`,
      );
    }
  }

  refuseIfAny(problems);
  if (replacements.size === 0) return { set, notes };

  const nextLayers: Layer[] = [];
  for (const l of set.layers) {
    const rep = (l.name === 'handwear-r' || l.name === 'handwear-l') ? replacements.get(l.name) : undefined;
    if (rep !== undefined) nextLayers.push(...rep);
    else nextLayers.push({ ...l });
  }
  nextLayers.forEach((l, i) => {
    l.drawOrder = i;
  });
  return { set: { ...set, layers: nextLayers }, notes };
}

export function splitMergedArmRuns(
  set: LayerSet,
  resolution: number,
  frame: Pick<Frame, 'fullPad' | 'fullPadTop' | 'fullK'>,
  sourceW: number,
  sourceH: number,
  keySkeleton: ControlSkeleton,
  visibility?: PartVisibility,
): LayerSet {
  return splitMergedArmRunsWithNotes(set, resolution, frame, sourceW, sourceH, keySkeleton, visibility).set;
}

/**
 * Issue #490: when `splitMergedArmRuns` split `full:handwear-<s>` into
 * `drape-<s>`, `handwear-<s>` and `hand-<s>`, expand a lone `full:handwear-<s>`
 * row in `assemble.plan` (when `drape-<s>` and `hand-<s>` are not already in
 * `plan`) into `[["drape_<s>", "full", "drape-<s>"], [name, "full", "handwear-<s>"], ["hand_<s>", "full", "hand-<s>"]]`.
 */
export function mergedArmSplitPlan(plan: readonly PlanEntry[], full: LayerSet): PlanEntry[] {
  const fullTags = new Set(full.layers.map((l) => l.name));
  const plannedFullTags = new Set(plan.filter(([, run]) => run === 'full').map(([, , tag]) => tag));
  const out: PlanEntry[] = [];
  for (const entry of plan) {
    const [name, run, tag] = entry;
    if (run === 'full' && (tag === 'handwear-r' || tag === 'handwear-l')) {
      const s = tag === 'handwear-r' ? 'r' : 'l';
      const drapeTag = `drape-${s}`;
      const handTag = `hand-${s}`;
      if (fullTags.has(drapeTag) && fullTags.has(handTag) && !plannedFullTags.has(drapeTag) && !plannedFullTags.has(handTag)) {
        out.push([aliasOf(drapeTag), 'full', drapeTag], [name, 'full', tag], [aliasOf(handTag), 'full', handTag]);
        continue;
      }
    }
    out.push(entry);
  }
  return out;
}

// ---------------------------------------------------------------------------
// step 2 — resample into rig space
// ---------------------------------------------------------------------------

/** The run-to-rig map: `rig = k * run + (tx, ty)`, in float32 as the reference's `np.float32` matrix holds it. */
export function runMap(frame: Frame, run: Run): { k: number; sx: number; tx: number; ty: number } {
  if (run === 'full') {
    const k = frame.fullK * frame.S;
    // A portrait painting's top pad is 0, and its ty is the reference's literal 0 rather than f32(-0).
    return { k, sx: f32(k), tx: f32(-frame.fullPad * frame.S), ty: frame.fullPadTop === 0 ? 0 : f32(-frame.fullPadTop * frame.S) };
  }
  const k = frame.headK * frame.S;
  return { k, sx: f32(k), tx: f32(frame.headBox[0] * frame.S), ty: f32(frame.headBox[1] * frame.S) };
}

/**
 * Step 2. Warp a run-space layer into the `W x H` rig, premultiplied.
 *
 * ⚖️ Invariant: the result is `cv2.warpAffine` of the premultiplied layer
 * through `runMap` — bicubic when the map enlarges (`k >= 1`), and the
 * reference's `INTER_AREA` otherwise, which `warpAffine` answers with its
 * bilinear filter (`src/raster/warp.ts` measured that) — clipped to 0..255,
 * un-premultiplied, and truncated to 8 bits. Premultiplying and
 * un-premultiplying are done in float32, as numpy does them on a float32
 * array. A layer with no non-zero alpha maps to a fully transparent rig layer
 * without being warped: every tap would read 0.
 * (`assemble_parts.py` `to_rig`.)
 */
export function layerToRig(canvas: Raster, frame: Frame, run: Run, visibility?: PartVisibility): Raster {
  const { W, H } = frame;
  const n = canvas.width * canvas.height;
  let any = false;
  for (let i = 0; i < n && !any; i++) if (canvas.data[i * 4 + 3] !== 0) any = true;
  if (!any) return newRaster(W, H);
  const pre = newFloatImage(canvas.width, canvas.height, 4);
  for (let i = 0; i < n; i++) {
    const a = canvas.data[i * 4 + 3];
    const af = f32(a / 255);
    for (let c = 0; c < 3; c++) pre.data[i * 4 + c] = f32(canvas.data[i * 4 + c] * af);
    pre.data[i * 4 + 3] = a;
  }
  const m = runMap(frame, run);
  const map = { sx: m.sx, sy: m.sx, tx: m.tx, ty: m.ty };
  const filter = m.k < 1 ? 'bilinear' : 'bicubic';
  const wr = warpAffine(pre, map, W, H, filter);
  const out = newRaster(W, H);
  const eps = f32(1e-3);
  const clip = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let i = 0; i < W * H; i++) {
    const a = f32(clip(wr.data[i * 4 + 3]));
    for (let c = 0; c < 3; c++) {
      const v = f32(clip(wr.data[i * 4 + c]));
      out.data[i * 4 + c] = a > 0 ? Math.trunc(clip(f32(f32(v * 255) / Math.max(a, eps)))) : 0;
    }
    out.data[i * 4 + 3] = Math.trunc(a);
  }
  visibility?.warp(canvas, out, map, filter, undefined, run === 'full' ? frame : undefined);
  return out;
}

/**
 * Resample an occluder image (on the painting's grid) onto the `W x H` rig grid
 * by nearest centre (`alpha > COPIED_ALPHA_ABOVE`), before any `grow`.
 */
export function occluderCoreMask(image: Raster, W: number, H: number): { coreBefore: Mask; coveredBefore: number } {
  const coreBefore = newMask(W, H);
  if (W === 0 || H === 0) return { coreBefore, coveredBefore: 0 };
  const { width, height, data } = image;
  // Every destination row uses the same source columns.
  const srcColumns = new Float64Array(W);
  for (let x = 0; x < W; x++) srcColumns[x] = Math.min(width - 1, Math.floor((x + 0.5) * width / W));
  let coveredBefore = 0;
  for (let y = 0; y < H; y++) {
    const srcRow = Math.min(height - 1, Math.floor((y + 0.5) * height / H)) * width;
    for (let x = 0; x < W; x++) {
      const a = data[(srcRow + srcColumns[x]) * 4 + 3];
      const p = y * W + x;
      if (a > COPIED_ALPHA_ABOVE) {
        coreBefore.data[p] = 1;
        coveredBefore++;
      }
    }
  }
  return { coreBefore, coveredBefore };
}

/**
 * Issue #1251: place a layer on the rig grid, warping an occluder-split layer's
 * base and donor runs through {@link layerToRig} separately and picking between
 * them on the rig grid using the occluder's boolean core (`alpha > 128`, before
 * any `grow`) so resampling never blends base and donor across the occluder edge.
 */
export function layerToRigSplit(
  layer: Layer,
  resolution: number,
  frame: Frame,
  run: Run,
  occluderCoreMasks: readonly Mask[],
  cleaned = false,
  visibility?: PartVisibility,
): Raster {
  const toRig = (l: Layer): Raster => {
    const placed = placeLayer(l, resolution, visibility);
    if (!cleaned) visibility?.forgetNative(placed);
    return layerToRig(cleaned ? cleanGhosts(placed, visibility).canvas : placed, frame, run, visibility);
  };
  const split = layer.occluderSplit;
  const mask = split === undefined ? undefined : occluderCoreMasks[split.occluder];
  if (split === undefined || layer.pixels !== split.merged || mask === undefined) return toRig(layer);
  // Ghost clean-up reads the merged layer, as before the split moved to the rig grid: a donor fragment joined to the
  // base across the occluder edge is one component there. What the merged clean-up drops is dropped from both sides.
  const kept = cleaned ? cleanGhosts(placeLayer(layer, resolution)).canvas : null;
  const sideToRig = (l: Layer): Raster => {
    const placed = placeLayer(l, resolution, visibility);
    visibility?.forgetNative(placed);
    if (kept !== null) for (let p = 0; p < resolution * resolution; p++) if (kept.data[p * 4 + 3] === 0) placed.data[p * 4 + 3] = 0;
    return layerToRig(placed, frame, run, visibility);
  };
  const baseRig = sideToRig(split.base);
  const donorRig = sideToRig(split.donor);
  const out = newRaster(frame.W, frame.H);
  for (let p = 0; p < frame.W * frame.H; p++) {
    const src = mask.data[p] === 1 ? baseRig : donorRig;
    out.data.set(src.data.subarray(p * 4, p * 4 + 4), p * 4);
    visibility?.copy(out, p, src);
  }
  return out;
}

/**
 * Issue #492: warp a full-run layer (`resolution x resolution`) onto the head
 * run's `resolution x resolution` canvas using the same premultiplied float32
 * `warpAffine` round-trip as {@link layerToRig} (`head = (fullK / headK) * full
 * - (headBox + fullPad) / headK`).
 */
export function fullLayerToHead(
  canvas: Raster,
  frame: Pick<Frame, 'fullK' | 'fullPad' | 'fullPadTop' | 'headBox' | 'headK'>,
  resolution: number,
  visibility?: PartVisibility,
): Raster {
  const n = canvas.width * canvas.height;
  let any = false;
  for (let i = 0; i < n && !any; i++) if (canvas.data[i * 4 + 3] !== 0) any = true;
  if (!any) return newRaster(resolution, resolution);
  const pre = newFloatImage(canvas.width, canvas.height, 4);
  for (let i = 0; i < n; i++) {
    const a = canvas.data[i * 4 + 3];
    const af = f32(a / 255);
    for (let c = 0; c < 3; c++) pre.data[i * 4 + c] = f32(canvas.data[i * 4 + c] * af);
    pre.data[i * 4 + 3] = a;
  }
  const k = frame.fullK / frame.headK;
  const sx = f32(k);
  const tx = f32(-(frame.headBox[0] + frame.fullPad) / frame.headK);
  const ty = frame.fullPadTop === 0 && frame.headBox[1] === 0 ? 0 : f32(-(frame.headBox[1] + frame.fullPadTop) / frame.headK);
  const map = { sx, sy: sx, tx, ty };
  const filter = k < 1 ? 'bilinear' : 'bicubic';
  const wr = warpAffine(pre, map, resolution, resolution, filter);
  const out = newRaster(resolution, resolution);
  const eps = f32(1e-3);
  const clip = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let i = 0; i < resolution * resolution; i++) {
    const a = f32(clip(wr.data[i * 4 + 3]));
    for (let c = 0; c < 3; c++) {
      const v = f32(clip(wr.data[i * 4 + c]));
      out.data[i * 4 + c] = a > 0 ? Math.trunc(clip(f32(f32(v * 255) / Math.max(a, eps)))) : 0;
    }
    out.data[i * 4 + 3] = Math.trunc(a);
  }
  // Underfill reads this warp's RGB even when positive filtered alpha truncates to zero.
  visibility?.warp(canvas, out, map, filter, p => wr.data[p * 4 + 3] > 0);
  return out;
}

/**
 * Issue #492: compare the head run's `face` layer against the full run's
 * hole-filled `face` silhouette on the head canvas (`resolution x resolution`),
 * optionally compositing `full:face` under `head:face` when
 * `config.assemble.head_face_underfill: true` is declared and the head run
 * provides a `face` outline (`opaqueRunPx >= minPx`), and refusing with
 * `SEETHROUGH_HEAD_RUN_HOLLOW` when the head run's `face` covers less than
 * {@link HEAD_FACE_COVERAGE_FLOOR} (`0.75`) of the full run's face silhouette.
 */
export function prepareHeadFace(
  full: LayerSet,
  head: LayerSet,
  frame: Pick<Frame, 'fullK' | 'fullPad' | 'fullPadTop' | 'headBox' | 'headK'>,
  resolution: number,
  underfill: boolean,
  minPx = PROPOSE_MIN_PX,
  visibility?: PartVisibility,
): { head: LayerSet; underfillPx: number; underfillNote: string | null } {
  if (full.source !== '' && full.source === head.source) return { head, underfillPx: 0, underfillNote: null };
  const fullFaceLayer = full.layers.find((l) => l.name === 'face');
  if (fullFaceLayer === undefined) return { head, underfillPx: 0, underfillNote: null };
  const cleanedFull = cleanGhosts(placeLayer(fullFaceLayer, resolution, visibility), visibility);
  let fullOpaqueRunPx = 0;
  for (let i = 3; i < cleanedFull.canvas.data.length; i += 4) {
    if (cleanedFull.canvas.data[i] > OPAQUE_ALPHA_ABOVE) fullOpaqueRunPx++;
  }
  if (fullOpaqueRunPx < minPx) return { head, underfillPx: 0, underfillNote: null };

  const warpedFull = fullLayerToHead(cleanedFull.canvas, frame, resolution, visibility);
  const rawFullMask = newMask(resolution, resolution);
  for (let p = 0; p < resolution * resolution; p++) {
    if (warpedFull.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) rawFullMask.data[p] = 1;
  }
  const fullSil = fillHoles(rawFullMask);
  let fullPx = 0;
  let minY = resolution;
  let maxY = -1;
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      if (fullSil.data[y * resolution + x] === 1) {
        fullPx++;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (fullPx < minPx) return { head, underfillPx: 0, underfillNote: null };

  const headFaceLayer = head.layers.find((l) => l.name === 'face');
  const cleanedHead =
    headFaceLayer === undefined
      ? { canvas: newRaster(resolution, resolution), ghostPx: 0 }
      : cleanGhosts(placeLayer(headFaceLayer, resolution, visibility), visibility);
  let headRawOpaquePx = 0;
  for (let i = 3; i < cleanedHead.canvas.data.length; i += 4) {
    if (cleanedHead.canvas.data[i] > OPAQUE_ALPHA_ABOVE) headRawOpaquePx++;
  }

  const measureCoverage = (canvas: Raster): { headOv: number; cov: number; upCov: number; loCov: number } => {
    const midY = (minY + maxY) / 2;
    let fullUpPx = 0;
    let fullLoPx = 0;
    let headOv = 0;
    let headUpOv = 0;
    let headLoOv = 0;
    for (let y = minY; y <= maxY; y++) {
      for (let x = 0; x < resolution; x++) {
        const p = y * resolution + x;
        if (fullSil.data[p] !== 1) continue;
        if (y <= midY) fullUpPx++;
        else fullLoPx++;
        if (canvas.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) {
          headOv++;
          if (y <= midY) headUpOv++;
          else headLoOv++;
        }
      }
    }
    return {
      headOv,
      cov: headOv / fullPx,
      upCov: fullUpPx > 0 ? headUpOv / fullUpPx : 0,
      loCov: fullLoPx > 0 ? headLoOv / fullLoPx : 0,
    };
  };

  const rawStats = measureCoverage(cleanedHead.canvas);
  let activeHead = head;
  let activeCanvas = cleanedHead.canvas;
  let underfillPx = 0;
  let underfillNote: string | null = null;

  if (underfill && headFaceLayer !== undefined && headRawOpaquePx >= minPx) {
    const comp = newRaster(resolution, resolution);
    let compOpaquePx = 0;
    let x0 = resolution;
    let y0 = resolution;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < resolution; y++) {
      for (let x = 0; x < resolution; x++) {
        const p = y * resolution + x;
        const i = p * 4;
        const ta = cleanedHead.canvas.data[i + 3];
        const ua = warpedFull.data[i + 3];
        const a = Math.max(ta, ua);
        if (a === 0) continue;
        const tf = ta / 255;
        for (let c = 0; c < 3; c++) {
          comp.data[i + c] = Math.trunc(cleanedHead.canvas.data[i + c] * tf + warpedFull.data[i + c] * (1 - tf));
        }
        comp.data[i + 3] = a;
        visibility?.underfill(comp, p, cleanedHead.canvas, warpedFull, ta, ua);
        if (ta <= OPAQUE_ALPHA_ABOVE && a > OPAQUE_ALPHA_ABOVE) underfillPx++;
        if (a > OPAQUE_ALPHA_ABOVE) compOpaquePx++;
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
    if (x1 >= x0 && y1 >= y0) {
      activeCanvas = comp;
      const postStats = measureCoverage(comp);
      const replacedLayer: Layer = {
        ...headFaceLayer,
        takenLayers: unionTakenSources([headFaceLayer.takenLayers, fullFaceLayer.takenLayers]),
        pixels: visibilityCrop(comp, x0, y0, x1 - x0 + 1, y1 - y0 + 1, visibility),
        left: x0,
        top: y0,
        right: x1 + 1,
        bottom: y1 + 1,
        opaquePx: compOpaquePx,
      };
      const copiedLayer = copyDepthMaterial(replacedLayer, [headFaceLayer, fullFaceLayer], (x, y) => {
        const ta = cleanedHead.canvas.data[(Math.floor(y) * resolution + Math.floor(x)) * 4 + 3] / 255;
        const sx = f32(frame.fullK / frame.headK), tx = f32(-(frame.headBox[0] + frame.fullPad) / frame.headK), ty = frame.fullPadTop === 0 && frame.headBox[1] === 0 ? 0 : f32(-(frame.headBox[1] + frame.fullPadTop) / frame.headK);
        return [{ layer: headFaceLayer, x, y, weight: ta }, { layer: fullFaceLayer, x: (x - 0.5 - tx) / sx + 0.5, y: (y - 0.5 - ty) / sx + 0.5, weight: 1 - ta }];
      });
      activeHead = {
        ...head,
        layers: head.layers.map((l) => (l.name === 'face' ? copiedLayer : l)),
      };
      if (underfillPx > 0) {
        underfillNote = `face: head_face_underfill composited full:face under head:face on the head canvas, filling ${underfillPx} transparent px (${rawStats.headOv} / ${fullPx} px, ${(rawStats.cov * 100).toFixed(1)}% -> ${postStats.headOv} / ${fullPx} px, ${(postStats.cov * 100).toFixed(1)}%)`;
      }
    }
  }

  const finalStats = activeCanvas === cleanedHead.canvas ? rawStats : measureCoverage(activeCanvas);
  if (finalStats.cov < HEAD_FACE_COVERAGE_FLOOR) {
    const covStr = `${finalStats.headOv} / ${fullPx} px (${(finalStats.cov * 100).toFixed(1)}%, upper half ${(finalStats.upCov * 100).toFixed(1)}%, lower half ${(finalStats.loCov * 100).toFixed(1)}%)`;
    const floorStr = `${(HEAD_FACE_COVERAGE_FLOOR * 100).toFixed(1)}% (HEAD_FACE_COVERAGE_FLOOR = ${HEAD_FACE_COVERAGE_FLOOR})`;
    const detail =
      headFaceLayer === undefined || headRawOpaquePx < minPx
        ? `${headFaceLayer === undefined ? 'holds no layer "face"' : `holds ${headRawOpaquePx} opaque px (alpha > ${OPAQUE_ALPHA_ABOVE}, below PROPOSE_MIN_PX = ${minPx})`}, covering ${covStr} of the full run's "face" silhouette on the head canvas (${fullOpaqueRunPx} full-run px); at least ${floorStr} is required — the head run omitted the face layer (so config.assemble.head_face_underfill cannot supply a jawline); change config.seethrough.seed and re-run comfy seethrough --config <config.json> (or pass --seed <n>)`
        : `covers ${covStr} of the full run's "face" silhouette on the head canvas (${headRawOpaquePx} head-run px vs ${fullOpaqueRunPx} full-run px) — See-through left bare skin inside the face silhouette transparent; at least ${floorStr} is required — change config.seethrough.seed and re-run comfy seethrough --config <config.json> (or pass --seed <n>), or set "head_face_underfill": true in config.assemble to composite full:face under head:face on the head canvas`;
    refuseIfAny([
      {
        code: 'SEETHROUGH_HEAD_RUN_HOLLOW',
        object: `the head run (${head.source}) layer "face"`,
        detail,
      },
    ]);
  }

  return { head: activeHead, underfillPx, underfillNote };
}

/**
 * The painting in rig space: `PIL.Image.resize(..., LANCZOS)` of its RGB, as
 * an opaque raster. (`src/raster/resize.ts` `lanczos3` is PIL's, bit-exact;
 * with alpha 255 its premultiply round trip is the identity.)
 */
export function sourceInRig(source: Raster, W: number, H: number): Raster {
  const rgb: Raster = { width: source.width, height: source.height, data: new Uint8ClampedArray(source.data) };
  for (let i = 3; i < rgb.data.length; i += 4) rgb.data[i] = 255;
  return resize(rgb, W, H, 'lanczos3');
}

export function visibilityCrop(image: Raster, x: number, y: number, w: number, h: number, visibility?: PartVisibility): Raster {
  const result = crop(image, x, y, w, h);
  visibility?.rows(result, image, x, y, w, h);
  return result;
}

/** The part name the reference proposes for a tag; any other tag becomes its own name with spaces and hyphens as underscores. */
export const PROPOSE_ALIAS: Readonly<Record<string, string>> = {
  'back hair': 'hair_back',
  'front hair': 'hair_front',
  footwear: 'shoes',
  'irides-r': 'iris_r',
  'irides-l': 'iris_l',
  'eyelash-r': 'lash_r',
  'eyelash-l': 'lash_l',
  'eyebrow-r': 'brow_r',
  'eyebrow-l': 'brow_l',
  'ears-r': 'ear_r',
  'ears-l': 'ear_l',
  headwear: 'hairpin',
  earwear: 'earring',
};

/** An author-made layer's part is named by its label as the author wrote it (issue #256): the label is already a part name (`authorLabelOk`). */
export function aliasOf(tag: string): string {
  const author = readAuthorTag(tag);
  if (author !== null) return author.label;
  return PROPOSE_ALIAS[tag] ?? tag.replaceAll(' ', '_').replaceAll('-', '_');
}
