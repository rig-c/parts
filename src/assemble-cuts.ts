import type { PartVisibility } from './partvisibility.ts';
import { type Cut, type Patch } from './config.ts';
import { erode, type Mask, newMask, newRaster, type Raster } from './raster/index.ts';

/** One place in the draw order: a plan part, a patch or a cut's new part, by its index in its list. */
export type PlanSlot = { plan: number } | { patch: number } | { cut: number };

/** A slot of the draw order once the limbs are in it (issue #349, {@link limbOrder}). */
export type DrawSlot = PlanSlot | { limb: number };

/**
 * The draw order of plan parts, patches and cuts together, back to front:
 * every `"back"` patch in `patches` order, then every `"back"` cut in `cuts`
 * order; then each plan part preceded by the patches drawn `{before: <that
 * part>}` in `patches` order and then the cuts drawn so in `cuts` order; then
 * every `"front"` patch, then every `"front"` cut. With no cuts it is the
 * order of plan parts and patches it always was. The loader has already
 * refused a `before` that names no plan part.
 */
export function drawOrder(plan: readonly string[], patches: readonly Patch[], cuts: readonly Cut[] = []): PlanSlot[] {
  const out: PlanSlot[] = [];
  const place = (at: (draw: Patch['draw']) => boolean): void => {
    patches.forEach((q, i) => {
      if (at(q.draw)) out.push({ patch: i });
    });
    cuts.forEach((q, i) => {
      if (at(q.draw)) out.push({ cut: i });
    });
  };
  place((d) => d === 'back');
  plan.forEach((name, pi) => {
    place((d) => typeof d === 'object' && d.before === name);
    out.push({ plan: pi });
  });
  place((d) => d === 'front');
  return out;
}

// ---------------------------------------------------------------------------
// cuts — a plan part's pixels taken into a new part by a declared polygon
// ---------------------------------------------------------------------------

/**
 * The rig pixels a polygon holds: pixel `(x, y)` is inside when its centre
 * `(x + 0.5, y + 0.5)` is inside the polygon by the even-odd rule: on each
 * row, the polygon's edges cross the centre line at sorted x, and the centres
 * strictly between the first and second crossing, the third and fourth, …
 * are inside. An edge crosses when exactly one of its ends lies below the
 * line; the vertices are integers and the line is at a half, so no vertex
 * lies on it and a horizontal edge never crosses. A centre exactly on a
 * crossing is outside. Pure arithmetic on the declared integers: the same
 * polygon holds the same pixels on every machine.
 */
export function pixelsInPolygon(polygon: ReadonlyArray<readonly [number, number]>, W: number, H: number): Mask {
  const m = newMask(W, H);
  const n = polygon.length;
  for (let y = 0; y < H; y++) {
    const cy = y + 0.5;
    // The crossings of this row's centre line, sorted; pixels between pairs are inside.
    const xs: number[] = [];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, yi] = polygon[i];
      const [xj, yj] = polygon[j];
      if (yi > cy !== yj > cy) xs.push(xi + ((cy - yi) * (xj - xi)) / (yj - yi));
    }
    if (xs.length === 0) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      // Centres x + 0.5 with xs[k] < x + 0.5 < xs[k + 1]; a centre exactly on a crossing is outside.
      const from = Math.max(0, Math.floor(xs[k] - 0.5) + 1);
      const to = Math.min(W - 1, Math.ceil(xs[k + 1] - 0.5) - 1);
      for (let x = from; x <= to; x++) m.data[y * W + x] = 1;
    }
  }
  return m;
}

/** What one cut did, counted when it was made: the from part's opaque pixels before, what it kept, what the cut took. */
export interface CutCount {
  from: string;
  into: string;
  /** The from part's `alpha > 8` pixels before any of its cuts. */
  before: number;
  /** What the from part kept after all its cuts; the same on every cut of one part. */
  kept: number;
  /** What this cut took. */
  taken: number;
  /** Of `taken`, the band the from part keeps as well (`cutBand`); counted in neither `kept` nor `before` twice. */
  band: number;
  /** With `under` only (issue #193): the base pixels filled from the under image (`fillUnder`); absent without it. */
  under?: number;
  /** Filled pixels with final alpha above the opaque threshold (report-only). */
  underOpaque?: number;
  /** With `under` only: the removed pixels the image left empty (its alpha below the alpha removed); `under + underEmpty` is the removed count. */
  underEmpty?: number;
  /** With `under_fill: "colour"` only (issue #360): the `under` pixels took the image's colour at the alpha the cut removed; absent without it. */
  underFill?: 'colour';
  /** Issue #564, only on a cut from a part a limb takes, lying past the limb: the joint it lies past and the segment below it, with its bone. */
  limb?: { limb: string; joint: string; part: string; bone: string };
}

/**
 * The cut lines the assemble stage prints, one per plan part with cuts, in
 * the `pixels:` line's shape: `  cut: "<from>" opaque <before> = "<from>"
 * <kept> + "<into>" <taken> …`. Empty without cuts, so a config with none
 * prints what it printed before. With a cut of `under_fill: "colour"`
 * (issue #360) the filled count says how many of its pixels took the colour
 * only; without one the line is issue #193's.
 */
export function cutLines(cuts: readonly CutCount[]): string[] {
  const byFrom = new Map<string, CutCount[]>();
  for (const c of cuts) byFrom.set(c.from, [...(byFrom.get(c.from) ?? []), c]);
  return [...byFrom.entries()].map(([from, cs]) => {
    const colour = cs.some((c) => c.underFill === 'colour') ? ` (${cs.reduce((a, c) => a + (c.underFill === 'colour' ? (c.under ?? 0) : 0), 0)} colour only, at the alpha the cut removed)` : '';
    return (
      `  cut: "${from}" opaque ${cs[0].before} = "${from}" ${cs[0].kept} + ${cs.map((c) => `"${c.into}" ${c.taken}`).join(' + ')}; band ${cs.reduce((a, c) => a + c.band, 0)} px held by both` +
      (cs.some((c) => c.under !== undefined) ? `; under ${cs.reduce((a, c) => a + (c.under ?? 0), 0)} px filled${colour}, ${cs.reduce((a, c) => a + (c.underEmpty ?? 0), 0)} px left empty` : '') +
      cs.map((c) => (c.limb === undefined ? '' : `; "${c.into}" lies past joint "${c.limb.joint}" of limb "${c.limb.limb}", in the band of "${c.limb.part}" on bone "${c.limb.bone}"`)).join('')
    );
  });
}

/**
 * The box a cut's `under` image covers (issue #193): the polygon's bounding
 * box in rig pixels, its corners the polygon's least and greatest x and y —
 * the image is `x1 - x0` by `y1 - y0` and its pixel `(i, j)` is rig pixel
 * `(x0 + i, y0 + j)`. Every pixel the polygon holds lies in it: a pixel is
 * held by its centre, and the centres inside lie strictly between the
 * extreme vertices.
 */
export function underBox(polygon: ReadonlyArray<readonly [number, number]>): { x0: number; y0: number; w: number; h: number } {
  const xs = polygon.map((q) => q[0]);
  const ys = polygon.map((q) => q[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x0, y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}

/**
 * Issue #1230: the fill mask on the painting's grid (`sourceW x sourceH`) for a
 * cut piece `piece` (in rig space, `polygon ∩ from alpha > 0`, including the
 * overlap band): opaque white `[255, 255, 255, 255]` where a painting pixel
 * whose sampled rig pixel has `alpha > 0` (identity at `rig_scale: 1`), and
 * transparent `[0, 0, 0, 0]` everywhere else.
 */
export function cutFillMask(piece: Raster, sourceW: number, sourceH: number): Raster {
  const { width: W, height: H } = piece;
  // Issue #1230: each painting pixel reads the rig pixel it samples, so the mask covers the
  // piece's whole footprint on the painting grid at any rig_scale (a forward rig -> painting
  // mapping leaves gaps whenever the rig is smaller than the painting).
  const rigX = (sx: number): number => Math.min(W - 1, Math.floor((sx + 0.5) * W / sourceW));
  const rigY = (sy: number): number => Math.min(H - 1, Math.floor((sy + 0.5) * H / sourceH));
  const mask = newRaster(sourceW, sourceH);
  for (let sy = 0; sy < sourceH; sy++) {
    const ry = rigY(sy);
    for (let sx = 0; sx < sourceW; sx++) {
      if (piece.data[(ry * W + rigX(sx)) * 4 + 3] === 0) continue;
      const q = (sy * sourceW + sx) * 4;
      mask.data[q] = 255;
      mask.data[q + 1] = 255;
      mask.data[q + 2] = 255;
      mask.data[q + 3] = 255;
    }
  }
  return mask;
}

/**
 * Fill the base where a cut removed its pixels (issue #193). The removed
 * pixels are those the piece holds (alpha above 0) and the band does not —
 * the pixels the cut cleared in the base. At each, when the under image's
 * alpha is at least the alpha the cut removed there, the base takes the
 * image's pixel, colour and alpha (filled); otherwise the base stays cleared
 * there (left empty): a transparent pixel is the author's "nothing lies under
 * here", and a pixel less opaque than the layer was is not half-filled. That
 * is the only place the image is read: its pixels over the band, over pixels
 * the layer never had, and over the box outside the polygon change nothing.
 * `filled + empty` is the removed count.
 *
 * With `fill` `"colour"` (issue #360, `cuts[].under_fill`) the same pixels are
 * filled and left empty, and a filled pixel takes the image's colour at the
 * alpha the cut removed there instead of the image's alpha: the part's alpha
 * is the uncut layer's wherever the image fills, so its silhouette does not
 * grow over a soft edge an opaque image covers.
 */
export function fillUnder(base: Raster, piece: Raster, band: Mask, under: Raster, box: { x0: number; y0: number }, fill?: 'colour', visibility?: PartVisibility): { filled: number; empty: number } {
  const W = base.width;
  let filled = 0;
  let empty = 0;
  for (let p = 0; p < W * base.height; p++) {
    const a = piece.data[p * 4 + 3];
    if (a === 0 || band.data[p] === 1) continue;
    const u = ((Math.floor(p / W) - box.y0) * under.width + (p % W) - box.x0) * 4;
    if (under.data[u + 3] < a) {
      empty++;
      continue;
    }
    if (fill === 'colour') {
      base.data.set(under.data.subarray(u, u + 3), p * 4);
      base.data[p * 4 + 3] = a;
      visibility?.copy(base, p, piece, p, 'alpha');
      visibility?.copy(base, p, under, u / 4, 'rgb');
    } else {
      base.data.set(under.data.subarray(u, u + 4), p * 4);
      visibility?.copy(base, p, under, u / 4);
    }
    filled++;
  }
  return { filled, empty };
}

/**
 * A cut's band (issue #170, `overlap`): the polygon's pixels within `overlap`
 * rig px of its edge, distance read as Chebyshev distance — a pixel of the
 * polygon is in the band when the `(2 * overlap + 1)`-square centred on it
 * holds a pixel the polygon does not, i.e. the polygon's mask less its
 * `erode` by that square (`cv2.erode`'s border: the rig's edge is not the
 * polygon's edge). Empty at `overlap` 0. The base part keeps its pixels there
 * as well as the piece, so the piece's resampled edge has art under it.
 */
export function cutBand(polygonMask: Mask, overlap: number): Mask {
  const band = newMask(polygonMask.width, polygonMask.height);
  if (overlap === 0) return band;
  const inner = erode(polygonMask, 2 * overlap + 1);
  for (let p = 0; p < band.data.length; p++) band.data[p] = polygonMask.data[p] === 1 && inner.data[p] === 0 ? 1 : 0;
  return band;
}
