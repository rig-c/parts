import type { StageBox } from './check.ts';
import { edgeLength } from './length.ts';
import { artPieceReader } from './instruments-travel-geometry.ts';
import { type ArtMask, type FrameMap, type PosedTriangles, backInto, validateArt, validateTravelFrames, travelGeometryProblem } from './instruments-travel-input.ts';

/**
 * How many floating-point roundings stand between the rig and one coordinate
 * of a displacement {@link stillReading} returns, on its longest path. Every
 * number on it is a double: rigc's core poser (`@rig-c/core/core`,
 * rig-c 2.15.0) reads a vertex's local coordinates and weights through
 * `Math.fround` and does the arithmetic in doubles, and `geometry.json` carries
 * those doubles. The float32 inputs are the same numbers in the rest vertex and
 * in the posed one, so they cancel. Per coordinate:
 *
 * - rigc's rest vertex, `a x + b y + worldX` (a mesh wholly on one bone
 *   multiplies by its weight 1 and adds the product to 0, both exact): 2
 *   products and 2 sums, **4**;
 * - the posed vertex, the same way, **4**;
 * - {@link setupToFrame}: each entry of the map takes the setup determinant
 *   (3), one division by it (1) and a two-term product sum (3), 7 roundings
 *   relative to the entry; the map's translation `worldX - (a sx + b sy)` adds
 *   4 to those, **11**;
 * - carrying the posed vertex back through the map ({@link stillReading}):
 *   the translation taken off (1), the map's determinant (3), `d wx - b wy`
 *   (3) and the division (1), with the entries' 7, **15**;
 * - the difference with the rest vertex, **1**.
 *
 * That is 35. Each rounding is at most the unit roundoff u = 2^-53 of a
 * quantity no larger than a two-term sum of entries times coordinates,
 * 2 M^2 C (M the largest matrix entry, at least 1; C the largest coordinate),
 * and 2 u C <= 2 ulp(C). So one coordinate is off by at most 70 M^2 ulp(C),
 * and a displacement, the length of two of them, by sqrt(2) times that
 * ({@link stillTolerance}). It is a numerical tolerance and nothing else: no
 * visual allowance is in it.
 */
export const STILL_ROUNDINGS = 35;

/** The spacing of doubles at `x` (> 0): 2^(e - 52) for 2^e <= x < 2^(e + 1). */
export function ulpOf(x: number): number {
  let e = Math.floor(Math.log2(x));
  if (2 ** e > x) e--;
  if (2 ** (e + 1) <= x) e++;
  return 2 ** (e - 52);
}

/** The largest displacement the arithmetic alone can produce ({@link STILL_ROUNDINGS}): sqrt(2) x 2 x 35 x M^2 x ulp(C), with M and C at least 1. */
export function stillTolerance(coordMax: number, entryMax: number): number {
  const m = Math.max(1, entryMax);
  return Math.SQRT2 * 2 * STILL_ROUNDINGS * m * m * ulpOf(Math.max(1, coordMax));
}

/** What {@link stillReading} measures of one slot. */
export interface StillReading {
  /** The largest displacement of any point of its art, rig px, and the frame (index into the set) it is on; null when no frame shows the slot. */
  max: number | null;
  frame: number | null;
  /** Over the frames that show it and each rest triangle with art: that art's area times its centroid's squared displacement, summed, and the areas summed — the RMS's two halves. */
  sumSq: number;
  weight: number;
  /** The largest |coordinate| of its rest and posed vertices, for {@link stillTolerance}. */
  coordMax: number;
}

/**
 * How far one slot's art moves relative to a reference frame over the frames
 * (issue #123): on each frame every vertex of the attachment the slot shows is
 * carried back through that frame's map — the reference bone's
 * {@link setupToFrame}, or the screen for null — and compared with its rest
 * position, the setup pose's. Inside a rest triangle the displacement is
 * affine, so its largest length over the art is reached at a corner of an art
 * piece ({@link artPieces}: each art pixel's square cut by the triangle); the
 * RMS weights each triangle's art centroid by its art area. A slot its
 * reference bone carries rigidly reads its arithmetic's rounding and nothing
 * else ({@link stillTolerance}). No render grid enters it.
 */
export function stillReading(art: ArtMask, stage: StageBox, frames: ReadonlyArray<PosedTriangles | null>, maps: readonly FrameMap[]): StillReading {
  validateArt(art, stage);
  validateTravelFrames(frames, maps);
  const piecesFor = artPieceReader(art, stage);
  let max: number | null = null;
  let frame: number | null = null;
  let sumSq = 0;
  let weight = 0;
  let coordMax = 0;
  frames.forEach((a, k) => {
    if (a === null) return;
    const pc = piecesFor(a, k);
    const n = a.rest.length / 2;
    const d = new Float64Array(2 * n);
    for (let v = 0; v < n; v++) {
      const [qx, qy] = backInto(maps[k], a.posed[2 * v], a.posed[2 * v + 1]);
      d[2 * v] = qx - a.rest[2 * v];
      d[2 * v + 1] = qy - a.rest[2 * v + 1];
      if (!Number.isFinite(d[2 * v]) || !Number.isFinite(d[2 * v + 1])) {
        travelGeometryProblem(`frames[${k}].posed vertex ${v}`, `has displacement (${d[2 * v]}, ${d[2 * v + 1]}); finite displacement in the reference frame is required`);
      }
      coordMax = Math.max(coordMax, Math.abs(a.rest[2 * v]), Math.abs(a.rest[2 * v + 1]), Math.abs(a.posed[2 * v]), Math.abs(a.posed[2 * v + 1]));
    }
    const T = a.triangles;
    let fmax = 0;
    for (let t = 0; t < pc.area.length; t++) {
      if (pc.area[t] === 0) continue;
      const i = T[3 * t];
      const j = T[3 * t + 1];
      const l = T[3 * t + 2];
      const x0 = d[2 * i];
      const y0 = d[2 * i + 1];
      const e1x = d[2 * j] - x0;
      const e1y = d[2 * j + 1] - y0;
      const e2x = d[2 * l] - x0;
      const e2y = d[2 * l + 1] - y0;
      for (const bary of pc.pieces[t]) {
        for (let q = 0; q < bary.length; q += 2) fmax = Math.max(fmax, edgeLength(x0 + bary[q] * e1x + bary[q + 1] * e2x, y0 + bary[q] * e1y + bary[q + 1] * e2y));
      }
      const cx = x0 + pc.centroid[2 * t] * e1x + pc.centroid[2 * t + 1] * e2x;
      const cy = y0 + pc.centroid[2 * t] * e1y + pc.centroid[2 * t + 1] * e2y;
      sumSq += pc.area[t] * (cx * cx + cy * cy);
      weight += pc.area[t];
    }
    if (!Number.isFinite(fmax) || !Number.isFinite(sumSq) || !Number.isFinite(weight)) {
      travelGeometryProblem(`frames[${k}]`, `has maximum displacement ${fmax}, cumulative squared reading ${sumSq} and area ${weight}; finite still readings are required`);
    }
    if (max === null || fmax > max) {
      max = fmax;
      frame = k;
    }
  });
  return { max, frame, sumSq, weight, coordMax };
}
