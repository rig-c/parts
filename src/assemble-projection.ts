import { DEFAULT_PROJECT_RULE, type ProjectRule } from './projectrule.ts';
import { rgbaEqual } from './provenance.ts';
import type { PartVisibility } from './partvisibility.ts';
import type { CropEdge, Extend, PlanEntry, Run } from './config.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { CORE_ALPHA, NEAR_WHITE_MIN, OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { connectedComponents, dilate, erode, gaussianBlur, type Mask, morphClose, newFloatImage, newMask, type Raster } from './raster/index.ts';
import {
  f32,
  CORE_KERNEL,
  DRIFT_LIMIT,
  FEATHER_SIGMA,
  HEAD_WINDOW_INSET,
  CROP_PROBE_ROWS,
  CROP_SEED_ROWS,
  CROP_SEED_COLUMNS,
  CROP_PROBE_ALPHA,
  maxDiff,
} from './assemble-pixels.ts';
import type { Frame } from './assemble-geometry.ts';

// ---------------------------------------------------------------------------
// step 3 — source projection
// ---------------------------------------------------------------------------

export interface ProjectionStats {
  core: number;
  taken: number;
  refused: number;
  /**
   * Where no layer of the run in front of this one (`frontOf`) owns the
   * pixel (`pixelOwners`): the owner is this layer, one behind it, or none. A
   * pixel of this layer with alpha above 8 is VISIBLE exactly where this is
   * set, and OCCLUDED everywhere else.
   */
  clear: Mask;
  /** The pixels counted in `taken`: the accepted set, cut to the core. */
  takenMask: Mask;
  /** The pixels counted in `core`, and in `refused`; null when the layer has no top-most pixel (both counts 0). A cut splits the counts by these. */
  coreMask: Mask | null;
  refusedMask: Mask | null;
}

/** Finish accepted source RGB near an actually yielded core (#841).
 * The caller freezes the Gaussian footprint before clearing any rim, and passes
 * only the original connected support. Recheck material ownership at the write:
 * a copied sample or another derived piece never inherits the source's acceptance.
 * Alpha and the projection counts are unchanged; the callback records RGB writes.
 */
export function finishYieldedProjection(
  image: Raster, source: Raster, projection: ProjectionStats, footprint: Mask,
  support: Int32Array,
  own: { kept: Mask | null; region: Mask | null; merged: Int32Array; ring: Mask; behind: Int32Array },
  changed?: (pixel: number) => void,
): number {
  let finished = 0;
  for (const p of support) {
    if (footprint.data[p] !== 1 || projection.coreMask?.data[p] !== 1 || projection.takenMask.data[p] !== 1 || projection.refusedMask?.data[p] !== 0 || image.data[p * 4 + 3] < CORE_ALPHA || own.behind[p] < 0) continue;
    if (own.kept?.data[p] === 1 || (own.region !== null && own.region.data[p] !== 1) || own.merged[p] >= 0 || own.ring.data[p] !== 0) continue;
    if (maxDiff(image.data, p * 4, source.data, p * 4) === 0) continue;
    for (let c = 0; c < 3; c++) image.data[p * 4 + c] = source.data[p * 4 + c];
    changed?.(p);
    finished++;
  }
  return finished;
}

/**
 * The plan's rank of each layer of one run (issue #255): the index of the
 * last plan entry that takes the layer from this run, or -1 for a layer no
 * plan entry takes (an `extend_below_crop` layer included: its pixels are
 * copied into another part, and it keeps See-through's depth).
 */
export function planRanks(tags: readonly string[], run: Run, plan: readonly PlanEntry[]): number[] {
  return tags.map((tag) => {
    let r = -1;
    plan.forEach(([, ru, tg], i) => {
      if (ru === run && tg === tag) r = i;
    });
    return r;
  });
}

/**
 * Whether layer `o` of a run is in front of layer `i` of the same run: by the
 * plan when both are planned (`rank` >= 0 for both; the later plan entry is
 * drawn in front), by See-through's depth (the run's own order) otherwise.
 * `rank` null is depth throughout, the reference's rule.
 */
export function frontOf(o: number, i: number, rank: readonly number[] | null): boolean {
  if (rank !== null && rank[o] >= 0 && rank[i] >= 0) return rank[o] > rank[i];
  return o > i;
}

/**
 * Who owns each rig pixel of one run, for projection (issue #255).
 *
 * ⚖️ Invariant: per pixel, the DEPTH owner is the run's top-most layer with
 * alpha >= `CORE_ALPHA` there (-1: none), the reference's rule. When `rank`
 * is given and the depth owner is a planned layer, the owner is instead the
 * planned layer at alpha >= `CORE_ALPHA` there with the greatest rank: where
 * two planned parts both hold a pixel, the one the plan draws in front takes
 * it, whatever See-through's depth says. A depth owner no plan entry takes is
 * kept — the painting there shows a layer the rig does not draw, and no
 * planned part may take it. Where plan and depth agree the owner is the
 * reference's, pixel for pixel.
 */
export function pixelOwners(rigLayers: readonly Raster[], rank: readonly number[] | null): Int32Array {
  const n = rigLayers.length === 0 ? 0 : rigLayers[0].width * rigLayers[0].height;
  const owner = new Int32Array(n);
  for (let p = 0; p < n; p++) {
    const alpha = p * 4 + 3;
    let depth = rigLayers.length - 1;
    while (depth >= 0 && rigLayers[depth].data[alpha] < CORE_ALPHA) depth--;
    owner[p] = depth;
    if (depth < 0 || rank === null || !(rank[depth] >= 0)) continue;
    let bestRank = rank[depth];
    for (let i = depth - 1; i >= 0; i--) {
      const layerRank = rank[i];
      // Scanning backwards, the earlier layer wins a tie.
      if (!(layerRank >= bestRank) || rigLayers[i].data[alpha] < CORE_ALPHA) continue;
      owner[p] = i;
      bestRank = layerRank;
    }
  }
  return owner;
}

/**
 * Step 3, over one run's layers in draw order. Modifies each rig layer's
 * colour in place and returns its counts.
 *
 * ⚖️ Invariant: a layer's CORE is where it is the pixel's owner
 * (`pixelOwners`: the top-most `alpha >= 250` layer of its own run, or, with
 * `rank`, the planned one the plan draws in front — issue #255, not in the
 * reference, which is the same wherever plan and depth agree), eroded by a
 * 5x5 square. Inside the core, the pixels
 * that agree with the painting (max channel difference <= `DRIFT_LIMIT`),
 * closed by 5x5 and cut back to the core — and, for the head run, kept
 * `HEAD_WINDOW_INSET` pixels inside the head crop — are the ACCEPTED set. The
 * colour becomes `w * painting + (1 - w) * layer`, truncated, with `w` the
 * accepted set blurred by a Gaussian of sigma 1 and zeroed outside the core;
 * outside the core nothing changes, alpha never changes, and occluded pixels
 * keep See-through's synthesis. `core`, `taken` (accepted) and `refused` (core
 * pixels over the drift limit, before closing) are counted.
 * (`assemble_parts.py` `main`, the per-run loop.)
 *
 * With `rule: 'visible'` (NOT in the reference) the core is the top-most
 * `alpha >= 250` set less every pixel within the 5x5 square of a pixel where a
 * layer in front of it (`frontOf`) is the owner — the erosion kept only along a rim with
 * a neighbour in front, where the painting's pixel may be that neighbour's
 * edge. Every other step is the same. Fringe pixels (alpha below 250) are not
 * projected under either rule: the painting there is this layer blended with
 * what is behind it.
 *
 * Both rules return `clear` (no layer in front of this one, by `frontOf`, is the owner) and `takenMask`, the
 * masks the part counts in `parts.json` are derived from; `takenMask` is a
 * subset of the top-most set, and so of `clear`. Issue #637's optional `keep`
 * masks mark own-layer art under a subset set's actual cover (alpha above 8);
 * those pixels are occluded, outside every projection core, and never recoloured.
 */
export function projectSource(rigLayers: Raster[], srcr: Raster, frame: Frame, run: Run, rule: ProjectRule = DEFAULT_PROJECT_RULE, rank: readonly number[] | null = null, keep: ReadonlyArray<Mask | null> | null = null, changed?: (layer: number, rigPixel: number) => void, observeOwners?: (owner: ArrayLike<number>) => void, visibility?: PartVisibility): ProjectionStats[] {
  const { W, H } = frame;
  const owner = pixelOwners(rigLayers, rank);
  observeOwners?.(owner);
  const inFront = (o: number, i: number): boolean => frontOf(o, i, rank);
  let win: Mask | null = null;
  if (run === 'head') {
    win = newMask(W, H);
    const [bx0, by0, bx1, by1] = frame.headBox;
    const x0 = Math.max(0, Math.trunc(bx0 * frame.S) + HEAD_WINDOW_INSET);
    const y0 = Math.max(0, Math.trunc(by0 * frame.S) + HEAD_WINDOW_INSET);
    const x1 = Math.min(W, Math.trunc(bx1 * frame.S) - HEAD_WINDOW_INSET);
    const y1 = Math.min(H, Math.trunc(by1 * frame.S) - HEAD_WINDOW_INSET);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) win.data[y * W + x] = 1;
  }
  return rigLayers.map((r, i) => {
    const top = newMask(W, H);
    const clear = newMask(W, H);
    const takenMask = newMask(W, H);
    let anyTop = false;
    for (let p = 0; p < W * H; p++) {
      if (keep?.[i]?.data[p] !== 1 && (owner[p] === -1 || owner[p] === i || !inFront(owner[p], i))) clear.data[p] = 1;
      if (keep?.[i]?.data[p] !== 1 && owner[p] === i && r.data[p * 4 + 3] >= CORE_ALPHA) {
        top.data[p] = 1;
        anyTop = true;
      }
    }
    if (!anyTop) return { core: 0, taken: 0, refused: 0, clear, takenMask, coreMask: null, refusedMask: null };
    let core: Mask;
    if (rule === 'core') core = erode(top, CORE_KERNEL);
    else {
      const front = newMask(W, H);
      for (let p = 0; p < W * H; p++) if (owner[p] >= 0 && owner[p] !== i && inFront(owner[p], i)) front.data[p] = 1;
      const rim = dilate(front, CORE_KERNEL);
      core = newMask(W, H);
      for (let p = 0; p < W * H; p++) if (top.data[p] === 1 && rim.data[p] === 0) core.data[p] = 1;
    }
    const ok = newMask(W, H);
    const refusedMask = newMask(W, H);
    let coreN = 0;
    let refused = 0;
    for (let p = 0; p < W * H; p++) {
      if (core.data[p] === 0) continue;
      coreN++;
      if (maxDiff(r.data, p * 4, srcr.data, p * 4) <= DRIFT_LIMIT) ok.data[p] = 1;
      else {
        refused++;
        refusedMask.data[p] = 1;
      }
    }
    const closed = morphClose(ok, CORE_KERNEL);
    const okf = newFloatImage(W, H, 1);
    let taken = 0;
    for (let p = 0; p < W * H; p++) {
      const v = closed.data[p] === 1 && core.data[p] === 1 && (win === null || win.data[p] === 1) ? 1 : 0;
      okf.data[p] = v;
      takenMask.data[p] = v;
      taken += v;
    }
    const blurred = gaussianBlur(okf, FEATHER_SIGMA);
    for (let p = 0; p < W * H; p++) {
      if (core.data[p] === 0) continue;
      const w = blurred.data[p];
      const rest = f32(1 - w);
      let different = false;
      for (let c = 0; c < 3; c++) {
        const v = f32(f32(w * srcr.data[p * 4 + c]) + f32(rest * r.data[p * 4 + c]));
        const next = Math.trunc(v < 0 ? 0 : v > 255 ? 255 : v);
        different ||= next !== r.data[p * 4 + c];
        r.data[p * 4 + c] = next;
      }
      if (w !== 0) visibility?.painting(r, p, 'rgb', rest !== 0);
      if (different) changed?.(i, p);
    }
    return { core: coreN, taken, refused, clear, takenMask, coreMask: core, refusedMask };
  });
}

// ---------------------------------------------------------------------------
// step 4 — merge below the head crop
// ---------------------------------------------------------------------------

/**
 * The pixels of `extra` (a full-run layer in rig space) that continue `part`
 * below the crop line.
 *
 * ⚖️ Invariant: the result is every 8-connected component of `extra`'s
 * `alpha > 8` pixels at or below row `headBottom` that has a pixel in rows
 * `headBottom .. headBottom + 5` within `CROP_SEED_COLUMNS` columns of a column
 * where `part` has alpha above 128 on row `headBottom - 2`. Whole components,
 * so a long lock keeps its own outline to the tip. Empty when `part` does not
 * reach the line or `extra` has nothing below it.
 * (`assemble_parts.py` `below_crop`.)
 */
export function belowCrop(part: Raster, extra: Raster, headBottom: number): Mask {
  const { width: W, height: H } = part;
  const sel = newMask(W, H);
  const below = newMask(W, H);
  let anyBelow = false;
  for (let y = Math.max(0, headBottom); y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (extra.data[(y * W + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE) {
        below.data[y * W + x] = 1;
        anyBelow = true;
      }
    }
  }
  const probe = headBottom - CROP_PROBE_ROWS;
  const near = new Uint8Array(W);
  let anyCol = false;
  for (let x = 0; x < W; x++) {
    if (part.data[(probe * W + x) * 4 + 3] > CROP_PROBE_ALPHA) {
      anyCol = true;
      for (let c = Math.max(0, x - CROP_SEED_COLUMNS); c <= Math.min(W - 1, x + CROP_SEED_COLUMNS); c++) near[c] = 1;
    }
  }
  if (!anyCol || !anyBelow) return sel;
  const cc = connectedComponents(below, 8);
  const chosen = new Uint8Array(cc.count);
  for (let y = Math.max(0, headBottom); y < Math.min(H, headBottom + CROP_SEED_ROWS); y++) {
    for (let x = 0; x < W; x++) {
      const l = cc.labels[y * W + x];
      if (l > 0 && near[x] === 1) chosen[l] = 1;
    }
  }
  for (let p = 0; p < W * H; p++) if (chosen[cc.labels[p]] === 1 && extra.data[p * 4 + 3] > 0) sel.data[p] = 1;
  return sel;
}

/** The declared crop rectangle, in rig pixels; the legacy inset bottom is separate. */
export function cropBounds(frame: Pick<Frame, 'headBox' | 'S'>): [number, number, number, number] {
  return frame.headBox.map(v => v * frame.S) as [number, number, number, number];
}

/** Copy full-run alpha >= 128 only where pixel centres lie outside the half-open crop. */
export function beyondCrop(extra: Raster, box: readonly number[], edges: readonly CropEdge[]): Mask {
  const sel = newMask(extra.width, extra.height);
  const [left, top, right, bottom] = box;
  for (let y = 0; y < extra.height; y++) for (let x = 0; x < extra.width; x++) {
    const p = y * extra.width + x;
    if (extra.data[p * 4 + 3] < 128) continue;
    const cx = x + 0.5, cy = y + 0.5;
    if (edges.some(edge => edge === 'left' ? cx < left : edge === 'right' ? cx >= right : edge === 'top' ? cy < top : cy >= bottom)) sel.data[p] = 1;
  }
  return sel;
}

/** Keep the original merge byte-for-byte when no explicit edge is declared. */
export function mergeCropEntries(part: Raster, extras: Raster[], front: Mask, srcr: Raster, frame: Frame, entries: Extend[], trace: MergeTrace, changed: (rigPixel: number, stage: 'extend' | 'growRim') => void): number {
  if (entries.every(e => e.edges === undefined)) return mergeBelowCrop(part, extras, front, srcr, frame.headBottom, trace, changed);
  let merged = 0;
  entries.forEach((entry, e) => {
    if (entry.edges === undefined) {
      const local: MergeTrace = { from: new Int32Array(part.width * part.height).fill(-1), ring: newMask(part.width, part.height) };
      merged = mergeBelowCrop(part, [extras[e]], front, srcr, frame.headBottom, local, changed);
      for (let p = 0; p < local.from.length; p++) if (local.from[p] >= 0) { trace.from[p] = e; trace.ring.data[p] = local.ring.data[p]; }
      trace.lastSel = local.lastSel;
      trace.lastRing = local.lastRing;
      return;
    }
    const sel = beyondCrop(extras[e], cropBounds(frame), entry.edges);
    merged = 0;
    for (let p = 0; p < sel.data.length; p++) {
      if (sel.data[p] === 0) continue;
      if (!rgbaEqual(part.data, p * 4, extras[e].data, p * 4)) changed(p, 'extend');
      part.data.set(extras[e].data.subarray(p * 4, p * 4 + 4), p * 4);
      trace.from[p] = e;
      trace.ring.data[p] = 0;
      merged++;
    }
    trace.lastSel = sel;
    trace.lastRing = newMask(part.width, part.height);
  });
  return merged;
}

/**
 * Close the half-pixel seam round a merged-in piece: the full run's silhouette
 * is a few pixels narrower than the painting, and a renderer's sub-pixel
 * resample shows the layer beneath along that edge.
 *
 * ⚖️ Invariant: the RING is the 3x3 dilation of `sel`'s `alpha >= 250` pixels,
 * restricted to pixels where `part` has alpha below 250, the painting is not
 * near-white (min channel <= 235) and no later plan part covers
 * (`front`, alpha >= 128). Every ring pixel takes the painting's colour at
 * alpha 255, so the flat composite there equals the painting; the count is
 * returned. Nothing changes when `sel` is empty. When `touched` is given,
 * every ring pixel written is set in it.
 * (`assemble_parts.py` `grow_rim`.)
 */
export function growRim(part: Raster, sel: Mask, srcr: Raster, front: Mask | null, touched?: Mask): number {
  const { width: W, height: H } = part;
  const core = newMask(W, H);
  let anySel = false;
  for (let p = 0; p < W * H; p++) {
    if (sel.data[p] === 1) {
      anySel = true;
      if (part.data[p * 4 + 3] >= CORE_ALPHA) core.data[p] = 1;
    }
  }
  if (!anySel) return 0;
  const ring = dilate(core, 3);
  let grown = 0;
  for (let p = 0; p < W * H; p++) {
    if (ring.data[p] === 0 || part.data[p * 4 + 3] >= CORE_ALPHA) continue;
    const s = p * 4;
    if (Math.min(srcr.data[s], srcr.data[s + 1], srcr.data[s + 2]) > NEAR_WHITE_MIN) continue;
    if (front !== null && front.data[p] === 1) continue;
    part.data[s] = srcr.data[s];
    part.data[s + 1] = srcr.data[s + 1];
    part.data[s + 2] = srcr.data[s + 2];
    part.data[s + 3] = 255;
    if (touched !== undefined) touched.data[p] = 1;
    grown++;
  }
  return grown;
}

/**
 * Step 4 for one part. Modifies `part` in place and returns `merged_px`.
 *
 * ⚖️ Invariant: for each `extend_below_crop` entry naming this part, the
 * `belowCrop` pixels are copied from the extend layer (colour and alpha), then
 * `growRim` closes their seam against the later plan parts. `merged_px` is the
 * copied pixels plus the ring of the LAST such entry — the reference assigns
 * rather than adds, and that is kept (a part with one entry, the only case the
 * reference's corpus has, is unaffected).
 *
 * When `trace` is given, every pixel an entry wrote (copied or ring) has
 * `trace.from` set to that entry's index in `extras`, a later entry
 * overwriting an earlier one — the layer whose run says whether the pixel is
 * visible — and `trace.ring` set when the last write was the ring's.
 */
export function mergeBelowCrop(part: Raster, extras: Raster[], front: Mask, srcr: Raster, headBottom: number, trace?: MergeTrace, changed?: (rigPixel: number, stage: 'extend' | 'growRim') => void): number {
  let merged = 0;
  extras.forEach((extra, e) => {
    const sel = belowCrop(part, extra, headBottom);
    let copied = 0;
    for (let p = 0; p < sel.data.length; p++) {
      if (sel.data[p] === 0) continue;
      copied++;
      if (!rgbaEqual(part.data, p * 4, extra.data, p * 4)) changed?.(p, 'extend');
      part.data.set(extra.data.subarray(p * 4, p * 4 + 4), p * 4);
      if (trace !== undefined) {
        trace.from[p] = e;
        trace.ring.data[p] = 0;
      }
    }
    const ring = newMask(part.width, part.height);
    merged = copied + growRim(part, sel, srcr, front, ring);
    if (trace !== undefined) {
      trace.lastSel = sel;
      trace.lastRing = ring;
      for (let p = 0; p < ring.data.length; p++) {
        if (ring.data[p] === 1) {
          changed?.(p, 'growRim');
          trace.from[p] = e;
          trace.ring.data[p] = 1;
        }
      }
    }
  });
  return merged;
}

/** Which extend entry last wrote each pixel (-1: none), and whether that write was the ring's. */
export interface MergeTrace {
  from: Int32Array;
  ring: Mask;
  /**
   * The last entry's copied pixels and its ring: `merged_px` is their two
   * counts added (the reference assigns per entry), so a cut splits it by
   * where these lie. Absent when no entry ran.
   */
  lastSel?: Mask;
  lastRing?: Mask;
}

export interface VisibilityCounts {
  visible_px: number;
  occluded_px: number;
  visible_not_projected_px: number;
  /** The part's projected pixels, the part layer's and any a merge copied in. */
  projected: number;
}

/**
 * The visibility counts of one part, from the masks its pixels were made
 * with, refusing — as a bug, not a report — when they do not add up.
 *
 * ⚖️ Invariant: `opaque` is the part's `alpha > 8` pixels; `visible` the pixels
 * set in `visible`; `occluded` the opaque pixels NOT set in it; `projected` the
 * pixels set in `projected`. Required: `visible + occluded = opaque` (so every
 * visible pixel is opaque) and every projected pixel is visible;
 * `visible_not_projected = visible - projected`. The assembler builds
 * `visible` as the opaque pixels no later layer of their run is in front of,
 * and `projected` as the accepted set of `projectSource`, so both hold by
 * construction and a refusal here names a mask that escaped its definition.
 */
export function visibilityCounts(object: string, part: Raster, visible: Mask, projected: Mask): VisibilityCounts {
  const n = part.width * part.height;
  let opaque = 0;
  let vis = 0;
  let occ = 0;
  let proj = 0;
  let projHidden = 0;
  for (let p = 0; p < n; p++) {
    const o = part.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE;
    if (o) opaque++;
    if (visible.data[p] === 1) vis++;
    else if (o) occ++;
    if (projected.data[p] === 1) {
      proj++;
      if (visible.data[p] !== 1) projHidden++;
    }
  }
  const problems: Problem[] = [];
  if (vis + occ !== opaque) {
    problems.push({
      code: 'ASSEMBLE_COUNTS_ADD_UP',
      object,
      detail: `visible ${vis} + occluded ${occ} = ${vis + occ}, opaque (alpha above ${OPAQUE_ALPHA_ABOVE}) ${opaque}; equal is required — the visible mask holds ${vis + occ - opaque} pixel(s) that are not opaque (a bug in the assembler, not in the inputs)`,
    });
  }
  if (projHidden > 0) {
    problems.push({
      code: 'ASSEMBLE_COUNTS_ADD_UP',
      object,
      detail: `${projHidden} of ${proj} projected pixel(s) are not visible; projected <= visible, pixel by pixel, is required — a pixel a later layer covers was taken from the painting (a bug in the assembler, not in the inputs)`,
    });
  }
  refuseIfAny(problems);
  return { visible_px: vis, occluded_px: occ, visible_not_projected_px: vis - proj, projected: proj };
}
