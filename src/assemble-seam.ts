import type { SeamRule } from './seamrule.ts';
import { DEFAULT_GROUND, type Ground, type ProjectRule } from './projectrule.ts';
import type { PartVisibility } from './partvisibility.ts';
import type { Problem } from './errors.ts';
import { CORE_ALPHA, NEAR_WHITE_MIN, OPAQUE_ALPHA_ABOVE } from './layers.ts';
import type { PartRecord } from './parts.ts';
import { connectedComponents, dilate, erode, fillHoles, type Mask, newMask, newRaster, type Raster } from './raster/index.ts';
import { f32, CORE_KERNEL, SEAM_LIMIT, COVERED_ALPHA, SILHOUETTE_BORDER, SILHOUETTE_LIMIT, maxDiff } from './assemble-pixels.ts';
import { sourceInRig } from './assemble-layers.ts';

/** Reuse assembly's rig-sized painting only when its alpha is fully opaque.
 * Transparent inputs retain source-over-white before the Lanczos resize. */
export function sourceSupportFigure(source: Raster, width: number, height: number, opaquePainting?: Raster): Mask {
  let painting = opaquePainting;
  for (let p = 3; painting !== undefined && p < source.data.length; p += 4) if (source.data[p] !== 255) painting = undefined;
  if (painting === undefined) {
    const white = newRaster(source.width, source.height);
    for (let p = 0; p < source.width * source.height; p++) {
      const alpha = source.data[p * 4 + 3] / 255;
      for (let c = 0; c < 3; c++) white.data[p * 4 + c] = Math.round(source.data[p * 4 + c] * alpha + 255 * (1 - alpha));
      white.data[p * 4 + 3] = 255;
    }
    painting = sourceInRig(white, width, height);
  }
  const painted = paintedFigure(painting), figure = figureSilhouette(painting, painted);
  for (let p = 0; p < painted.length; p++) figure.data[p] &= painted[p];
  return figure;
}

// ---------------------------------------------------------------------------
// step 5 — seam override
// ---------------------------------------------------------------------------

/**
 * The figure, as a mask over the rig: the pixels whose colour differs from
 * the median colour of the painting's outer `SILHOUETTE_BORDER`-pixel ring by
 * more than `SILHOUETTE_LIMIT` (max channel), opened twice by a 3x3 square
 * (erode twice, dilate twice) to drop edge noise, with every enclosed hole
 * filled — so a white blouse inside the figure's outline is figure, and the
 * white page round it is not. Computed once, from the painting alone.
 *
 * This is NOT in the reference. It is the input of `seamRule: 'silhouette'`.
 */
export function figureSilhouette(srcr: Raster, painted = paintedFigure(srcr)): Mask {
  const { width: W, height: H } = srcr;
  const fig = newMask(W, H);
  fig.data.set(painted);
  const opened = dilate(dilate(erode(erode(fig, 3), 3), 3), 3);
  return fillHoles(opened);
}

/**
 * `figureSilhouette`'s own per-pixel test, before its opening and its hole
 * fill: 1 where the painting (rig-sized) differs from the median colour of its
 * outer `SILHOUETTE_BORDER`-pixel ring by more than `SILHOUETTE_LIMIT` (max
 * channel). `figureSilhouette` opens and fills this mask; `measurePinholes`
 * (issue #944) reads it as it is, so a pixel the painting shows as ground
 * (between arm and body, between the legs, inside a hair loop) is never
 * "painted".
 */
export function paintedFigure(srcr: Raster): Uint8Array {
  const { width: W, height: H } = srcr;
  const ring: number[][] = [[], [], []];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (y >= SILHOUETTE_BORDER && y < H - SILHOUETTE_BORDER && x >= SILHOUETTE_BORDER && x < W - SILHOUETTE_BORDER) continue;
      for (let c = 0; c < 3; c++) ring[c].push(srcr.data[(y * W + x) * 4 + c]);
    }
  }
  const median = ring.map((v) => {
    const s = [...v].sort((a, b) => a - b);
    const n = s.length;
    return n % 2 === 1 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  });
  const [r, g, b] = median;
  const painted = new Uint8Array(W * H);
  for (let p = 0; p < painted.length; p++) {
    const s = p * 4;
    const d = Math.max(Math.abs(srcr.data[s] - r), Math.abs(srcr.data[s + 1] - g), Math.abs(srcr.data[s + 2] - b));
    if (d > SILHOUETTE_LIMIT) painted[p] = 1;
  }
  return painted;
}

/**
 * Issue #996: the share of the border ring that `paintedFigure`'s own one-colour
 * test reads as figure — the ring's pixels (the outer `SILHOUETTE_BORDER` rig
 * pixels) whose `paintedFigure` value is 1, over the ring's pixel count. A plain
 * ground reads near 0; a ground of many colours, or a figure crossing the
 * border, reads more.
 */
export function groundRingShare(srcr: Raster, painted = paintedFigure(srcr)): number {
  const { width: W, height: H } = srcr;
  let ring = 0;
  let figure = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (y >= SILHOUETTE_BORDER && y < H - SILHOUETTE_BORDER && x >= SILHOUETTE_BORDER && x < W - SILHOUETTE_BORDER) continue;
      ring++;
      figure += painted[y * W + x];
    }
  }
  return ring === 0 ? 0 : figure / ring;
}

/**
 * Share of the border ring that paintedFigure's own one-colour test reads as figure. Plain grounds measured at most 0.001 and the busy fixtures 0.464; 0.02 sits near the geometric middle of that gap, an order of magnitude from each side. A figure crossing the border counts too, so the WARN names both causes and leaves the ground as declared.
 */
export const GROUND_RING_SHARE_LIMIT = 0.02;

/**
 * Issue #996: the WARN for a ground declared or defaulted `plain` whose border ring
 * is not one colour (more than {@link GROUND_RING_SHARE_LIMIT} of it reads as
 * figure). Report-level only: it never changes the ground and never refuses. Null
 * when the ground is declared `busy` or the share is at or under the limit, and under
 * `project: core`: only the visible rule's paintingEdges reads the ground, so under
 * core the declaration changes nothing and there is nothing to warn about.
 */
export function groundWarning(share: number, ground: Ground | undefined, rule: ProjectRule): Problem | null {
  if (rule !== 'visible' || (ground ?? DEFAULT_GROUND) !== 'plain' || share <= GROUND_RING_SHARE_LIMIT) return null;
  const pct = (100 * share).toFixed(1);
  return { code: 'ASSEMBLE_GROUND_PLAIN', object: 'config.assemble.ground', detail: `${pct} % of the border ring is not one colour: either the ground is not plain or the figure crosses the border; if it is the ground, declare assemble.ground: busy` };
}

export interface PlacedPart {
  /** Verified edited PNG bytes; emit verbatim rather than encoding image again. */
  encodedBytes?: Uint8Array;
  depthImage?: Raster;
  /** Issue #1473: the per-texel source-state map, written as `record.source_state_map.image`; present exactly when that is. */
  sourceStates?: Raster;
  record: PartRecord;
  image: Raster;
}

/** The seam pass's view of a stack of parts, before anything is recoloured (`seamCandidates`). */
export interface SeamCandidates {
  /** Per rig pixel: the index of the top-most part with alpha above 0 there, or -1. */
  top: Int32Array;
  /** Per rig pixel: the index of the top-most part with alpha >= `CORE_ALPHA` there, or -1. */
  holder: Int32Array;
  /** Per rig pixel: 1 where the seam rule admits the pixel as a candidate (`seamOverride`'s invariant). */
  cand: Uint8Array;
}

/**
 * The candidates of the seam pass over `parts` in draw order, exactly as
 * `seamOverride` defines them (its invariant): the flat composite on white,
 * in float as the reference composites; a candidate differs from the
 * painting by more than `SEAM_LIMIT` (max channel), is covered by some part
 * (alpha > 0) and is admitted by the rule. Also returned: which part is the
 * top-most cover of each pixel, and which is the top-most at alpha >=
 * `CORE_ALPHA` — the part that holds the pixel.
 */
export function seamCandidates(parts: PlacedPart[], srcr: Raster, rule: SeamRule, silhouette: Mask | null): SeamCandidates {
  const { width: W, height: H } = srcr;
  const top = new Int32Array(W * H).fill(-1);
  const holder = new Int32Array(W * H).fill(-1);
  const can = new Float64Array(W * H * 3).fill(255);
  parts.forEach(({ record: p, image }, i) => {
    for (let y = 0; y < p.h; y++) {
      for (let x = 0; x < p.w; x++) {
        const s = (y * p.w + x) * 4;
        const d = (p.y + y) * W + p.x + x;
        const alpha = image.data[s + 3];
        if (alpha > 0) top[d] = i;
        if (alpha >= CORE_ALPHA) holder[d] = i;
        const a = f32(alpha / 255);
        const one = f32(1 - a);
        for (let c = 0; c < 3; c++) can[d * 3 + c] = can[d * 3 + c] * one + f32(image.data[s + c] * a);
      }
    }
  });
  const cand = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) {
    if (top[p] < 0) continue;
    const s = p * 4;
    let d = 0;
    for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(can[p * 3 + c] - srcr.data[s + c]));
    if (!(d > SEAM_LIMIT)) continue;
    const painted = Math.min(srcr.data[s], srcr.data[s + 1], srcr.data[s + 2]) <= NEAR_WHITE_MIN;
    const admitted = rule === 'near-white' ? painted : painted || (silhouette !== null && silhouette.data[p] === 1);
    if (admitted) cand[p] = 1;
  }
  return { top, holder, cand };
}

/** Pixels of one part's fringe that `pushBackFringe` cleared, counted by the part that holds them. */
export interface FringePushed {
  /** The part drawn beneath, at alpha >= `CORE_ALPHA`, that the painting shows there. */
  part: string;
  px: number;
}

/** The art mask the contour mesher reads (alpha above 8), and its 4-connected islands. */
function artIslands(image: Raster): { labels: Int32Array; count: number; core: Uint8Array; area: Int32Array } {
  const n = image.width * image.height;
  const art = newMask(image.width, image.height);
  for (let q = 0; q < n; q++) if (image.data[q * 4 + 3] > OPAQUE_ALPHA_ABOVE) art.data[q] = 1;
  const cc = connectedComponents(art, 4);
  const core = new Uint8Array(cc.count);
  const area = new Int32Array(cc.count);
  for (let q = 0; q < n; q++) {
    const l = cc.labels[q];
    if (l === 0) continue;
    area[l]++;
    if (image.data[q * 4 + 3] >= CORE_ALPHA) core[l] = 1;
  }
  return { labels: cc.labels, count: cc.count, core, area };
}

/** One pixel `pushBackFringe` cleared: its index in the part's box, its RGBA before, its holder's index in the stack, and whether it is still clear. */
interface Cleared {
  q: number;
  rgba: number[];
  h: number;
  on: boolean;
}

/**
 * `pushBackFringe`'s after-step on one part: clearing a fringe never splits
 * an island of the part's art. The art is the contour mesher's reading —
 * alpha above 8, 4-connected (`src/contour.ts`, `CONTOUR_ONE_ISLAND`) — and
 * the islands before the clearing are the part's islands with every cleared
 * pixel put back.
 *
 * ⚖️ Invariant: afterwards every island the part had before is at most one
 * island. Where the clearing left one in several pieces, the largest piece
 * (by area; the first in scan order on a tie) stays, and each other piece is
 * either
 * - a CRUMB — every pixel below `CORE_ALPHA`, and every pixel either held
 *   by some part at alpha >= `CORE_ALPHA` (`holderAt` >= 0) or not covering
 *   (alpha <= `COVERED_ALPHA`), so clearing it uncovers nothing — which is
 *   cleared too: a piece of the same fringe, cut off from its part. Its
 *   pixels are counted against the holder of the first cleared pixel beside
 *   it, the clearing that cut it off; or
 * - anything else (it holds a pixel at alpha >= `CORE_ALPHA`, or a covering
 *   pixel nothing holds), in which case every cleared pixel 4-adjacent to it
 *   is put back as it was.
 * Repeated until no island is split: the pieces were joined only through
 * cleared pixels, and each round clears a crumb or puts a pixel back, so the
 * loop ends.
 * So the part's island count never rises, and `CONTOUR_ONE_ISLAND` reads
 * the islands it read before. Without the bridge put back, the clearing cut a
 * 7 px piece of opaque art off demo's `sleeves` (the pull request that added
 * this step); a fringe cleared along a long edge leaves a crumb wherever the
 * edge was two pixels wide, and selftest `AS47` plants both.
 */
function keepArtWhole(part: PlacedPart, cleared: Cleared[], holderAt: (q: number) => number): void {
  if (cleared.length === 0) return;
  const { image } = part;
  const { width: w, height: h } = image;
  const n = w * h;
  const whole: Raster = { width: w, height: h, data: new Uint8ClampedArray(image.data) };
  for (const c of cleared) whole.data.set(c.rgba, c.q * 4);
  const before = artIslands(whole);
  for (;;) {
    const after = artIslands(image);
    // Per piece: its island before, and whether it is a crumb; per island before: its pieces and the largest.
    const islandOf = new Int32Array(after.count).fill(-1);
    const crumb = new Uint8Array(after.count).fill(1);
    const pieces = new Int32Array(before.count);
    const largest = new Int32Array(before.count).fill(-1);
    for (let q = 0; q < n; q++) {
      const l = after.labels[q];
      if (l === 0) continue;
      if (islandOf[l] < 0) {
        const b = before.labels[q];
        islandOf[l] = b;
        pieces[b]++;
        if (largest[b] < 0 || after.area[l] > after.area[largest[b]]) largest[b] = l;
      }
      const a = image.data[q * 4 + 3];
      if (a >= CORE_ALPHA || (a > COVERED_ALPHA && holderAt(q) < 0)) crumb[l] = 0;
    }
    const split = (l: number): boolean => l > 0 && pieces[islandOf[l]] > 1 && largest[islandOf[l]] !== l;
    const beside = (c: Cleared): number[] => {
      const x = c.q % w;
      const y = (c.q - x) / w;
      return [x > 0 ? c.q - 1 : -1, x < w - 1 ? c.q + 1 : -1, y > 0 ? c.q - w : -1, y < h - 1 ? c.q + w : -1].filter((m) => m >= 0 && split(after.labels[m])).map((m) => after.labels[m]);
    };
    // A crumb is counted against the holder of the first cleared pixel beside it: the clearing that cut it off.
    const cutBy = new Int32Array(after.count).fill(-1);
    for (const c of cleared) if (c.on) for (const l of beside(c)) if (crumb[l] === 1 && cutBy[l] < 0) cutBy[l] = c.h;
    for (let l = 1; l < after.count; l++) if (cutBy[l] < 0) crumb[l] = 0;
    const restore = cleared.filter((c) => c.on && beside(c).some((l) => crumb[l] === 0));
    let changed = 0;
    for (let q = 0; q < n; q++) {
      const l = after.labels[q];
      if (!split(l) || crumb[l] === 0) continue;
      cleared.push({ q, rgba: Array.from(image.data.subarray(q * 4, q * 4 + 4)), h: cutBy[l], on: true });
      image.data.fill(0, q * 4, q * 4 + 4);
      changed++;
    }
    for (const c of restore) {
      image.data.set(c.rgba, c.q * 4);
      c.on = false;
      changed++;
    }
    if (changed === 0) break;
  }
}

/**
 * Step 4b (issue #119), over every part in draw order, before the seam
 * override. Issue #637's optional `keep` masks protect own-layer art under a set cover.
 * Modifies the part images in place and returns, per part, the
 * pixels it cleared, by holder.
 *
 * ⚖️ Invariant: a pixel is PUSHED BACK in a part when, over the stack as it
 * stands (`seamCandidates`): (1) the pixel is a seam candidate — the flat
 * composite differs from the painting by more than `SEAM_LIMIT` (max
 * channel) and the seam rule admits it; (2) this part is drawn after the
 * pixel's HOLDER — the top-most part at alpha >= `CORE_ALPHA` there — with
 * alpha above 0, which makes it a fringe (below `CORE_ALPHA`, or it would be
 * the holder) that the seam override, recolouring only at alpha >=
 * `CORE_ALPHA`, cannot reach; and (3) the holder is in the painting's colour
 * — its own RGB within `SEAM_LIMIT` of the painting's (max channel): the
 * painting shows the holder there. Every such pixel becomes transparent (all
 * four channels 0). Then `keepArtWhole` holds each part's art to the islands
 * it had: a crumb the clearing cut off is cleared too, and a cleared bridge
 * to opaque art is put back. No constant is new: (1) and (2) are the seam
 * override's own candidate set and alpha, (3) is the seam override's own
 * limit, applied to the part the pixel falls back to, and the islands are the
 * contour mesher's reading of the art. Where the holder is itself the top
 * cover, nothing is drawn after it and nothing is cleared: a pixel at alpha
 * >= `CORE_ALPHA` is the seam override's, as before.
 *
 * Why (3) asks for the holder's colour: without it a fringe that is too
 * faint rather than the wrong colour — an earring's edge over hair, where the
 * painting shows the earring — is cleared too, and the seam override then
 * paints the earring's colour onto the hair beneath, which moves with the
 * hair: the sliver this rule exists to remove, moved to the other part.
 * Measured on the public examples (the pull request that closed issue #119):
 * without (3) the holders' `seam_override_px` rose from 47 to 617 on demo's
 * `hair_back` and from 20 to 222 on sample's `bottomwear`; with it, and with
 * the crumbs `keepArtWhole` clears, no part's `seam_override_px` moved by
 * more than 1 on either example under either seam rule.
 *
 * Why it is right to clear rather than to recolour: the holder is opaque
 * there, so no pixel loses cover (`COVERED_ALPHA` is below `CORE_ALPHA`) and
 * no uncovered error pixel appears; and the colour the painting shows there
 * belongs to the holder, which moves with the holder's bones. A fringe
 * recoloured to the painting would carry the holder's colour on the part in
 * front, as a translucent rim that leaves the holder when the two move apart.
 *
 * Left alone: a pixel whose stack composites to within `SEAM_LIMIT` of the
 * painting (an anti-aliased edge that is the painting's edge); a fringe no
 * part holds beneath (the figure's outline over the page — nothing would
 * hold the pixel after it); and every pixel at alpha >= `CORE_ALPHA`, which
 * is the seam override's.
 */
export function pushBackFringe(
  parts: PlacedPart[],
  srcr: Raster,
  rule: SeamRule,
  silhouette: Mask | null,
  feathered: ReadonlyArray<Mask | null> | null = null,
  keep: ReadonlyArray<Mask | null> | null = null,
  turnMovingPair: ((a: string, b: string) => boolean) | null = null,
  restored?: (part: number, rigPixel: number) => void,
): FringePushed[][] {
  const { width: W } = srcr;
  const { holder, cand } = seamCandidates(parts, srcr, rule, silhouette);
  const at = (i: number, d: number): number => {
    const p = parts[i].record;
    const x = (d % W) - p.x;
    const y = Math.floor(d / W) - p.y;
    return x >= 0 && x < p.w && y >= 0 && y < p.h ? (y * p.w + x) * 4 : -1;
  };
  /** The holder shows the painting at rig pixel `d`: it exists and its own colour is within `SEAM_LIMIT` of the painting's. */
  const shows = (d: number): boolean => holder[d] >= 0 && maxDiff(parts[holder[d]].image.data, at(holder[d], d), srcr.data, d * 4) <= SEAM_LIMIT;
  /** Per part, every pixel cleared: its index in the part's box, its colour before, its holder, and whether it is still clear. */
  const cleared: Cleared[][] = parts.map(() => []);
  for (let d = 0; d < cand.length; d++) {
    // Every part drawn after the holder is below CORE_ALPHA there, by the holder's definition; when the holder is the top
    // cover itself the loop below has nothing to clear, and the seam override acts on the pixel as before.
    if (cand[d] === 0 || !shows(d)) continue;
    for (let i = holder[d] + 1; i < parts.length; i++) {
      if (feathered?.[i]?.data[d] === 1 || keep?.[i]?.data[d] === 1) continue;
      if (turnMovingPair !== null && turnMovingPair(parts[i].record.name, parts[holder[d]].record.name)) continue;
      const s = at(i, d);
      if (s < 0) continue;
      const img = parts[i].image.data;
      if (img[s + 3] === 0) continue;
      cleared[i].push({ q: s / 4, rgba: Array.from(img.subarray(s, s + 4)), h: holder[d], on: true });
      img.fill(0, s, s + 4);
    }
  }
  parts.forEach((part, i) => keepArtWhole(part, cleared[i], (q) => {
    const d = (part.record.y + Math.floor(q / part.record.w)) * W + part.record.x + (q % part.record.w);
    const h = holder[d];
    return h >= 0 && turnMovingPair !== null && turnMovingPair(part.record.name, parts[h].record.name) ? -1 : h;
  }));
  const counts: Array<Map<number, number>> = parts.map(() => new Map());
  cleared.forEach((list, i) => {
    for (const c of list) {
      if (c.on) counts[i].set(c.h, (counts[i].get(c.h) ?? 0) + 1);
      else restored?.(i, (parts[i].record.y + Math.floor(c.q / parts[i].record.w)) * W + parts[i].record.x + c.q % parts[i].record.w);
    }
  });
  return counts.map((m) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .map(([h, px]) => ({ part: parts[h].record.name, px })),
  );
}

/**
 * Step 5, over every part in plan order. Modifies the part images in place and
 * sets each record's `seam_override_px`.
 *
 * ⚖️ Invariant: over the flat composite of the parts on white (float, as the
 * reference composites), a CANDIDATE is a pixel differing from the painting by
 * more than `SEAM_LIMIT` (max channel) that some part covers (alpha > 0) and
 * that the rule admits — `near-white` (the reference's): the painting's min
 * channel is <= 235; `silhouette`: that, OR the pixel is inside
 * `figureSilhouette` — so a near-white painting pixel is protected only
 * outside the figure, which is the background the reference's guard exists
 * to protect. (Replacing the whiteness test by the silhouette outright was
 * measured and rejected: the opened mask loses figure-edge pixels the
 * whiteness test admits, and error px rose on eight of ten oracle
 * characters — ORACLE_assemble.md.)
 * Each candidate is recoloured to the painting's colour in the TOP-MOST part
 * covering it, and only where that part's alpha is >= 250; alpha never
 * changes. Candidates are chosen once, before any recolouring. Issue #637's
 * optional `keep` masks, indexed by part in rig space, preserve own-layer art
 * under a subset set's actual cover instead of recolouring it to the painting.
 * (`assemble_parts.py` `main`, "5. seam override".)
 */
interface RegionSeamDecisions {
  record?: Map<string, Uint8Array>;
  baseline?: ReadonlyMap<string, Uint8Array>;
  support?: ReadonlyMap<string, Mask>;
}

export function seamOverride(
  parts: PlacedPart[],
  srcr: Raster,
  rule: SeamRule,
  silhouette: Mask | null,
  keep: ReadonlyArray<Mask | null> | null = null,
  turnMovingPair: ((a: string, b: string) => boolean) | null = null,
  written?: (part: number, rigPixel: number) => void,
  decisions?: RegionSeamDecisions,
  visibility?: PartVisibility,
): void {
  const { width: W } = srcr;
  const { top, cand } = seamCandidates(parts, srcr, rule, silhouette);
  const r = (CORE_KERNEL - 1) >> 1;
  parts.forEach(({ record: p, image }, i) => {
    const movingPeers =
      turnMovingPair === null
        ? []
        : parts.map((_, j) => j).filter((j) => j !== i && turnMovingPair(p.name, parts[j].record.name));
    const decided = decisions?.record === undefined ? undefined : new Uint8Array(srcr.width * srcr.height);
    if (decided !== undefined) decisions!.record!.set(p.name, decided);
    const baseline = decisions?.baseline?.get(p.name), support = decisions?.support?.get(p.from);
    let n = 0;
    for (let y = 0; y < p.h; y++) {
      for (let x = 0; x < p.w; x++) {
        const rx = p.x + x;
        const ry = p.y + y;
        const d = ry * W + rx;
        const s = (y * p.w + x) * 4;
        let admitted = !(keep?.[i]?.data[d] === 1 || cand[d] === 0 || top[d] !== i || image.data[s + 3] < CORE_ALPHA);
        if (admitted &&
          movingPeers.some((j) => {
            const pj = parts[j].record;
            const imgJ = parts[j].image.data;
            const x0 = Math.max(pj.x, rx - r);
            const x1 = Math.min(pj.x + pj.w - 1, rx + r);
            const y0 = Math.max(pj.y, ry - r);
            const y1 = Math.min(pj.y + pj.h - 1, ry + r);
            for (let ny = y0; ny <= y1; ny++) {
              for (let nx = x0; nx <= x1; nx++) {
                if (imgJ[((ny - pj.y) * pj.w + (nx - pj.x)) * 4 + 3] > 0) return true;
              }
            }
            return false;
          })
        ) admitted = false;
        if (baseline !== undefined && support !== undefined && support.data[d] === 0) admitted = baseline[d] === 1;
        if (!admitted) continue;
        if (decided !== undefined) decided[d] = 1;
        const different = image.data[s] !== srcr.data[d * 4] || image.data[s + 1] !== srcr.data[d * 4 + 1] || image.data[s + 2] !== srcr.data[d * 4 + 2];
        image.data[s] = srcr.data[d * 4];
        image.data[s + 1] = srcr.data[d * 4 + 1];
        image.data[s + 2] = srcr.data[d * 4 + 2];
        visibility?.painting(image, s / 4, 'rgb');
        if (different) written?.(i, d);
        n++;
      }
    }
    p.seam_override_px = n;
  });
}
