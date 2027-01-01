import { SEAM_PX_LEVEL, SEAM_PX_LEVEL_HIGH } from './check-motion-frames.ts';
import { checkRow } from './checkrow.ts';
import { diagnosticSegment } from './outputpaths.ts';
import { newRaster, type Raster } from './raster/types.ts';
import type { ScaleTranslate } from './raster/warp.ts';
import type { Viewport } from './check-inputs.ts';
import type { SeamFigures } from './check-pixels.ts';

/** Where `check` writes the seam pictures, under `--out` (issue #202): one per row of {@link SeamPairRow}, named by its rank and its two parts. */
export const SEAM_DIR = 'seam';

/** What a seam row names in place of a part when the counted pixel's sample reads fewer than two parts' art. */
export const SEAM_NO_ART = '(no art)';

/**
 * One row of `check.json`'s `seam_pairs` (issue #202): the pixels the seam bar
 * counts (max-channel |d| over {@link SEAM_PX_LEVEL}) that one pair of parts
 * answers for, on the setup-pose still — the one frame the bar reads.
 *
 * A counted frame pixel is answered for by the parts whose art (alpha above
 * 0) lies under the composite's own sample of it: the frame pixel's centre
 * carried back to rig pixels by the inverse of {@link SeamFigures.map}, and
 * the 2x2 rig pixels the bilinear warp reads there (`floor(u)`, `floor(u) +
 * 1` by `floor(v)`, `floor(v) + 1`, those inside the rig). Of those parts the
 * two drawn last (parts.json's order is the draw order) are the pair, lower
 * first; where only one part's art lies there it is named first and the
 * second is {@link SEAM_NO_ART}, and where none does both are.
 * `frame_box` is the counted pixels' bounding box in frame pixels, inclusive,
 * `[x0, y0, x1, y1]`; `rig_box` the bounding box of the rig pixels those
 * samples read, in the rig pixels of `parts.json`, `cuts[].polygon` and the
 * patches.
 *
 * `cut` is written only when the two parts come from one layer (the same
 * parts.json `from`, as a cut's base and piece do, `assemble.cuts`): `from`
 * is that layer, and `differing_copies_px` how many of the row's counted
 * pixels have, among the rig pixels their sample reads, one that both parts
 * hold (alpha above 0 in each — a cut's band) in a different colour (any of
 * R, G, B unequal). It is what the seam bar sees of a cut's band (issue #202):
 * the band is not excluded, because the two copies are not one drawing — the
 * piece shows the painting where it is seen and the base keeps the layer's
 * colour under it — and the upper part's resampled edge shows the lower
 * part's copy. The pair's other counted pixels on a cut line are the same
 * resampling where the art changes colour across the line; this count does
 * not name them.
 */
export interface SeamPairRow {
  parts: [string, string];
  px_over_40: number;
  px_over_80: number;
  frame_box: [number, number, number, number];
  rig_box: [number, number, number, number];
  cut?: { from: string; differing_copies_px: number };
  /** Counted sample centres outside the authored source; clamped rig_box is not source provenance there. */
  outside_authored_px?: number;
  picture: string;
}

/** A part's art in rig pixels: where it is, its image and the layer it comes from (parts.json's `from`). */
export interface PlacedAlpha {
  name: string;
  from: string;
  x: number;
  y: number;
  image: Raster;
}

/** Actual included source-grid sample support, independent of RGB error. */
export interface SeamPopulationCounts {
  whole_sample_px: number;
  scope_sample_px: number;
  inherited_sample_px: number;
}

export interface SeamPopulation {
  basis: 'reference-alpha/top-two-of-2x2';
  measured_sample_px: number;
  pair_count: number;
  pairs: Array<SeamPopulationCounts & { parts: [string, string] }>;
  single_art: Array<SeamPopulationCounts & { part: string }>;
  no_reference_art: SeamPopulationCounts;
}

interface SeamReferenceSample {
  first: number; second: number; u0: number; v0: number;
  rx0: number; ry0: number; rx1: number; ry1: number;
  read: Array<[number, number]>;
}

/** The existing 2x2 reference attribution; no posed ownership or anatomical pair is inferred. */
function seamReferenceAttribution(parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport) {
  const [W, H] = rigSize;
  // Each rig pixel's two topmost parts with art there (-1 for none): the top two of a union of pixels are among each pixel's own top two.
  const top = new Int32Array(W * H).fill(-1);
  const next = new Int32Array(W * H).fill(-1);
  parts.forEach((part, k) => {
    const img = part.image;
    for (let j = 0; j < img.height; j++) {
      const v = part.y + j;
      if (v < 0 || v >= H) continue;
      for (let i = 0; i < img.width; i++) {
        const u = part.x + i;
        if (u < 0 || u >= W || img.data[(j * img.width + i) * 4 + 3] === 0) continue;
        const q = v * W + u;
        next[q] = top[q];
        top[q] = k;
      }
    }
  });
  const sample: SeamReferenceSample = { first: -1, second: -1, u0: 0, v0: 0, rx0: 0, ry0: 0, rx1: 0, ry1: 0, read: [] };
  return (p: number, map: ScaleTranslate, details = false): SeamReferenceSample => {
    const fx = p % vp.pixelWidth, fy = Math.floor(p / vp.pixelWidth);
    const { sx, sy, tx, ty } = map;
    const u0 = Math.floor((fx - tx) / sx), v0 = Math.floor((fy - ty) / sy);
    let first = -1, second = -1;
    const read = sample.read; read.length = 0;
    let rx0 = Infinity, ry0 = Infinity, rx1 = -Infinity, ry1 = -Infinity;
    for (let dv = 0; dv < 2; dv++) {
      for (let du = 0; du < 2; du++) {
        const u = u0 + du, v = v0 + dv;
        if (u < 0 || u >= W || v < 0 || v >= H) continue;
        if (details) read.push([u, v]);
        rx0 = Math.min(rx0, u); ry0 = Math.min(ry0, v);
        rx1 = Math.max(rx1, u); ry1 = Math.max(ry1, v);
        for (let layer = 0; layer < 2; layer++) {
          const k = layer === 0 ? top[v * W + u] : next[v * W + u];
          if (k < 0 || k === first || k === second) continue;
          if (k > first) { second = first; first = k; }
          else if (k > second) second = k;
        }
      }
    }
    if (rx1 < rx0) {
      rx0 = rx1 = Math.min(Math.max(u0, 0), W - 1);
      ry0 = ry1 = Math.min(Math.max(v0, 0), H - 1);
    }
    sample.first = first; sample.second = second; sample.u0 = u0; sample.v0 = v0;
    sample.rx0 = rx0; sample.ry0 = ry0; sample.rx1 = rx1; sample.ry1 = ry1;
    return sample;
  };
}

/**
 * Observe only cells the existing seam loop actually includes. The callback has
 * no RGB argument: membership cannot be selected from threshold-error pixels.
 * Source-grid background is a bucket, not a fabricated two-part pair. Counted
 * residuals still use their old NO_ART attribution, boxes and pictures.
 */
export function createSeamPopulation(parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport, scope?: Uint8Array) {
  const at = seamReferenceAttribution(parts, rigSize, vp);
  const counts = (): SeamPopulationCounts => ({ whole_sample_px: 0, scope_sample_px: 0, inherited_sample_px: 0 });
  const pairs = new Map<number, Map<number, SeamPopulationCounts & { parts: [string, string] }>>();
  const singles = new Map<number, SeamPopulationCounts & { part: string }>();
  const noArt = counts();
  let measured = 0;
  return {
    observe: (p: number, map: ScaleTranslate): void => {
      const { first: b, second: a } = at(p, map);
      let row: SeamPopulationCounts;
      if (a >= 0) {
        let lower = pairs.get(b);
        if (lower === undefined) { lower = new Map(); pairs.set(b, lower); }
        let pair = lower.get(a);
        if (pair === undefined) { pair = { parts: [parts[a].name, parts[b].name], ...counts() }; lower.set(a, pair); }
        row = pair;
      } else if (b >= 0) {
        let single = singles.get(b);
        if (single === undefined) { single = { part: parts[b].name, ...counts() }; singles.set(b, single); }
        row = single;
      } else row = noArt;
      measured++; row.whole_sample_px++;
      if (scope === undefined || scope[p] !== 0) row.scope_sample_px++;
      else row.inherited_sample_px++;
    },
    finish: (): SeamPopulation => {
      const rows = [...pairs.entries()].sort(([a], [b]) => a - b)
        .flatMap(([, lower]) => [...lower.entries()].sort(([a], [b]) => a - b).map(([, row]) => ({ ...row })));
      return { basis: 'reference-alpha/top-two-of-2x2', measured_sample_px: measured,
        pair_count: rows.length, pairs: rows.map(row => ({ ...row, ...checkRow('seam_scope.population.pairs', 'pair', false, row.parts) })),
        single_art: [...singles.entries()].sort(([a], [b]) => a - b).map(([, row]) => ({ ...row, ...checkRow('seam_scope.population.single_art', 'part', false, [row.part]) })),
        no_reference_art: { ...noArt } };
    },
    rows: (seam: SeamFigures) => seamPairRowsFrom(seam, parts, rigSize, vp, at),
  };
}

/**
 * Split only counted error pixels into the existing diagnostic rows, worst
 * first; population metadata does not create zero-error boxes or pictures.
 */
export function seamPairRows(seam: SeamFigures, parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport): Array<{ row: SeamPairRow; pixels: number[] }> {
  return seamPairRowsFrom(seam, parts, rigSize, vp, seamReferenceAttribution(parts, rigSize, vp));
}

function seamPairRowsFrom(seam: SeamFigures, parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport, attribution: ReturnType<typeof seamReferenceAttribution>): Array<{ row: SeamPairRow; pixels: number[] }> {
  const [W, H] = rigSize;
  // A part's pixel at rig (u, v) as an offset into its image, or -1 where it holds no art.
  const at = (k: number, u: number, v: number): number => {
    const part = parts[k];
    const i = u - part.x;
    const j = v - part.y;
    if (i < 0 || j < 0 || i >= part.image.width || j >= part.image.height) return -1;
    const o = (j * part.image.width + i) * 4;
    return part.image.data[o + 3] === 0 ? -1 : o;
  };
  const differ = (a: number, b: number, u: number, v: number): boolean => {
    const oa = at(a, u, v);
    const ob = at(b, u, v);
    if (oa < 0 || ob < 0) return false;
    const da = parts[a].image.data;
    const db = parts[b].image.data;
    return da[oa] !== db[ob] || da[oa + 1] !== db[ob + 1] || da[oa + 2] !== db[ob + 2];
  };
  interface Acc { a: number; b: number; over40: number; over80: number; f: [number, number, number, number]; r: [number, number, number, number]; pixels: number[]; differing: number; outside: number }
  const byPair = new Map<string, Acc>();
  seam.counted.forEach((p, idx) => {
    const fx = p % vp.pixelWidth;
    const fy = Math.floor(p / vp.pixelWidth);
    const { u0, v0, first, second, read, rx0, ry0, rx1, ry1 } = attribution(p, seam.map, true);
    const a = second;
    const b = first;
    const key = `${a},${b}`;
    let acc = byPair.get(key);
    if (acc === undefined) {
      acc = { a, b, over40: 0, over80: 0, f: [fx, fy, fx, fy], r: [rx0, ry0, rx1, ry1], pixels: [], differing: 0, outside: 0 };
      byPair.set(key, acc);
    }
    if (a >= 0 && parts[a].from === parts[b].from && read.some(([u, v]) => differ(a, b, u, v))) acc.differing++;
    acc.over40++;
    if (u0 < 0 || v0 < 0 || u0 >= W || v0 >= H) acc.outside++;
    acc.pixels.push(p);
    if (seam.countedDiff[idx] > SEAM_PX_LEVEL_HIGH) acc.over80++;
    acc.f = [Math.min(acc.f[0], fx), Math.min(acc.f[1], fy), Math.max(acc.f[2], fx), Math.max(acc.f[3], fy)];
    acc.r = [Math.min(acc.r[0], rx0), Math.min(acc.r[1], ry0), Math.max(acc.r[2], rx1), Math.max(acc.r[3], ry1)];
  });
  const name = (k: number): string => (k < 0 ? SEAM_NO_ART : parts[k].name);
  const sorted = [...byPair.values()].sort((x, y) => y.over40 - x.over40 || x.b - y.b || x.a - y.a);
  const width = String(sorted.length).length;
  return sorted.map((acc, i) => {
    // A part over no other art is named first, then SEAM_NO_ART.
    const pair: [string, string] = acc.a < 0 ? [name(acc.b), SEAM_NO_ART] : [name(acc.a), name(acc.b)];
    const file = diagnosticSegment(`${String(i + 1).padStart(Math.max(2, width), '0')}_${pair.map((n) => (n === SEAM_NO_ART ? 'no-art' : n)).join('_')}`, '.png');
    const subjects = pair.filter(p => p !== SEAM_NO_ART);
    const cut = acc.a >= 0 && parts[acc.a].from === parts[acc.b].from ? { cut: { from: parts[acc.a].from, differing_copies_px: acc.differing } } : {};
    return { row: { ...checkRow('seam_pairs', subjects.length === 0 ? 'rig' : subjects.length === 1 ? 'part' : 'pair', false, subjects), parts: pair, px_over_40: acc.over40,
        ...(acc.outside > 0 ? { outside_authored_px: acc.outside } : {}), px_over_80: acc.over80, frame_box: acc.f, rig_box: acc.r, ...cut, picture: `${SEAM_DIR}/${file}` }, pixels: acc.pixels };
  });
}

/** The marks a seam picture draws: the counted pixels of its pair, and the box round them. */
export const SEAM_MARK: readonly [number, number, number] = [255, 0, 255];
export const SEAM_BOX: readonly [number, number, number] = [0, 255, 255];

/**
 * A seam row's picture: the setup-pose frame with the pair's counted pixels
 * painted {@link SEAM_MARK} and the rectangle one pixel outside its
 * `frame_box` drawn {@link SEAM_BOX} where it falls inside the frame. Every
 * other pixel is the frame's own, opaque. `pixels` are the row's counted
 * pixels, by index into the frame.
 */
export function seamPicture(frame: Raster, row: SeamPairRow, pixels: readonly number[]): Raster {
  const out = newRaster(frame.width, frame.height);
  out.data.set(frame.data);
  for (let p = 0; p < frame.width * frame.height; p++) out.data[p * 4 + 3] = 255;
  const paint = (x: number, y: number, rgb: readonly [number, number, number]): void => {
    if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) return;
    out.data.set(rgb, (y * frame.width + x) * 4);
  };
  const [x0, y0, x1, y1] = row.frame_box;
  for (let x = x0 - 1; x <= x1 + 1; x++) {
    paint(x, y0 - 1, SEAM_BOX);
    paint(x, y1 + 1, SEAM_BOX);
  }
  for (let y = y0 - 1; y <= y1 + 1; y++) {
    paint(x0 - 1, y, SEAM_BOX);
    paint(x1 + 1, y, SEAM_BOX);
  }
  for (const p of pixels) paint(p % frame.width, Math.floor(p / frame.width), SEAM_MARK);
  return out;
}

/** A seam row as the console prints it: the pair, the frame, the counts, both boxes and the picture. */
export function seamPairText(row: SeamPairRow): string {
  const q = (n: string): string => (n === SEAM_NO_ART ? n : `"${n}"`);
  const box = (b: readonly number[]): string => `x ${b[0]}..${b[2]}, y ${b[1]}..${b[3]}`;
  const cut =
    row.cut === undefined
      ? ''
      : `; one layer cut in two (both from ${row.cut.from}): ${row.cut.differing_copies_px} of these px read a pixel both parts hold in different colours. Along a cut line the render draws the upper part's resampled edge over the lower part's own resampled copy, so it parts from the flat stack where the two copies differ and where the art changes colour across the line; a wider cuts[].overlap moves neither, a polygon edge through art of one colour on both sides, in both copies, does`;
  return `${q(row.parts[0])} / ${q(row.parts[1])} at the setup pose: ${row.px_over_40} px over ${SEAM_PX_LEVEL} (${row.px_over_80} over ${SEAM_PX_LEVEL_HIGH}), frame box ${box(row.frame_box)}, rig box ${box(row.rig_box)}, picture ${row.picture}${cut}`;
}
