import type { StageBox } from './check.ts';
import { cropToSpineY } from './coords.ts';
import { edgeLength } from './length.ts';
import type { BoneWorld } from './instruments-world.ts';

// ---------------------------------------------------------------------------
// swing: how far a band of a part's art travels
// ---------------------------------------------------------------------------

/** One attachment on one frame as `rigc-geometry/1` writes it: rest vertices (the setup pose's bones, no deform), posed vertices (world, y up) and triangles. */
export interface PosedTriangles {
  rest: readonly number[];
  posed: readonly number[];
  triangles: readonly number[];
}

/** A part's art on the stage: its box's top-left in stage px and, per pixel, 1 where it is art. */
export interface ArtMask {
  x: number;
  y: number;
  width: number;
  height: number;
  data: Uint8Array;
}

/** How far each half of a part's box sees its art travel, in rig px (world units); null where frame 0 shows no art in that half. */
export interface HalfTravels {
  root: number | null;
  tip: number | null;
}

/** Where a chain's tip lies from its root on the screen (issue #231). */
export type Toward = 'down' | 'up' | 'left' | 'right';

/**
 * Which way a vector in the world (y up) runs (issue #231), read along
 * whichever axis it runs further on — `down`/`up` when |dy| > |dx|,
 * `left`/`right` when |dx| > |dy|. Null when it runs as far on both, which
 * includes the zero vector. `check` holds a part the scene declares `rises` to
 * it: the last link of the chain carrying it, at the setup pose, must read
 * `up` (issue #322; until then the vector was the first link's origin to the
 * last's).
 */
export function chainToward(dx: number, dy: number): Toward | null {
  if (Math.abs(dy) > Math.abs(dx)) return dy < 0 ? 'down' : 'up';
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return null;
}

/** A polygon as x, y pairs. */
type Polygon = number[];

/** Sutherland-Hodgman against one half-plane: keeps a x + b y + c >= 0. */
function clipHalfPlane(poly: Polygon, a: number, b: number, c: number): Polygon {
  const out: Polygon = [];
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    const x1 = poly[2 * i];
    const y1 = poly[2 * i + 1];
    const x2 = poly[2 * j];
    const y2 = poly[2 * j + 1];
    const d1 = a * x1 + b * y1 + c;
    const d2 = a * x2 + b * y2 + c;
    if (d1 >= 0) out.push(x1, y1);
    if (d1 >= 0 !== d2 >= 0) {
      const t = d1 / (d1 - d2);
      out.push(x1 + t * (x2 - x1), y1 + t * (y2 - y1));
    }
  }
  return out;
}

/** A polygon clipped to the rectangle x0 <= x <= x1, y0 <= y <= y1. */
function clipRect(poly: Polygon, x0: number, y0: number, x1: number, y1: number): Polygon {
  let p = clipHalfPlane(poly, 1, 0, -x0);
  if (p.length >= 6) p = clipHalfPlane(p, -1, 0, x1);
  if (p.length >= 6) p = clipHalfPlane(p, 0, 1, -y0);
  if (p.length >= 6) p = clipHalfPlane(p, 0, -1, y1);
  return p;
}

/** A polygon's area and first moments (shoelace), signed by its winding: [A, A cx, A cy]. */
function polygonMoments(poly: Polygon): [number, number, number] {
  let a = 0;
  let mx = 0;
  let my = 0;
  const n = poly.length / 2;
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    const cr = poly[2 * i] * poly[2 * j + 1] - poly[2 * j] * poly[2 * i + 1];
    a += cr;
    mx += (poly[2 * i] + poly[2 * j]) * cr;
    my += (poly[2 * i + 1] + poly[2 * j + 1]) * cr;
  }
  return [a / 2, mx / 6, my / 6];
}

/**
 * The art of one attachment cut by its rest triangles, frame-independent:
 * for each triangle, every piece of an art pixel's square inside it, as the
 * barycentric coordinates (l1, l2 per corner) of the piece's corners, and the
 * triangle's art area and the barycentric coordinates of its art centroid.
 */
interface ArtPieces {
  /** Per triangle: the art area inside it at rest (rig px²), and its centroid as (l1, l2). */
  area: Float64Array;
  centroid: Float64Array;
  /** Per triangle: its pieces, each a flat list of (l1, l2) corner pairs. */
  pieces: Polygon[][];
}

function artPieces(art: ArtMask, a: PosedTriangles, stage: StageBox): ArtPieces {
  const H = stage.height;
  const R = a.rest;
  const T = a.triangles;
  const nt = T.length / 3;
  const area = new Float64Array(nt);
  const centroid = new Float64Array(2 * nt);
  const pieces: Polygon[][] = [];
  // World y of each row edge of the art's box: row v's square spans [wy[v + 1 - y0], wy[v - y0]].
  const wy: number[] = [];
  for (let v = art.y; v <= art.y + art.height; v++) wy.push(stage.y + cropToSpineY(v, H));
  for (let t = 0; t < nt; t++) {
    const i = T[3 * t];
    const j = T[3 * t + 1];
    const k = T[3 * t + 2];
    const x0 = R[2 * i];
    const y0 = R[2 * i + 1];
    const ex1 = R[2 * j] - x0;
    const ey1 = R[2 * j + 1] - y0;
    const ex2 = R[2 * k] - x0;
    const ey2 = R[2 * k + 1] - y0;
    const det = ex1 * ey2 - ex2 * ey1;
    const list: Polygon[] = [];
    pieces.push(list);
    if (det === 0) continue;
    const s = det > 0 ? 1 : -1;
    const xs = [x0, R[2 * j], R[2 * k]];
    const ys = [y0, R[2 * j + 1], R[2 * k + 1]];
    const u0 = Math.max(art.x, Math.floor(Math.min(...xs) - stage.x));
    const u1 = Math.min(art.x + art.width, Math.ceil(Math.max(...xs) - stage.x));
    const yLo = Math.min(...ys);
    const yHi = Math.max(...ys);
    let A = 0;
    let L1 = 0;
    let L2 = 0;
    for (let r = 0; r < art.height; r++) {
      const top = wy[r];
      const bottom = wy[r + 1];
      if (bottom >= yHi || top <= yLo) continue;
      for (let u = u0; u < u1; u++) {
        if (art.data[r * art.width + (u - art.x)] !== 1) continue;
        const left = stage.x + u;
        let poly: Polygon = [left, bottom, left + 1, bottom, left + 1, top, left, top];
        for (let e = 0; e < 3 && poly.length >= 6; e++) {
          const ax = xs[e];
          const ay = ys[e];
          const bx = xs[(e + 1) % 3];
          const by = ys[(e + 1) % 3];
          // inside: (b - a) x (q - a) has the triangle's winding
          poly = clipHalfPlane(poly, -(by - ay) * s, (bx - ax) * s, ((by - ay) * ax - (bx - ax) * ay) * s);
        }
        if (poly.length < 6) continue;
        const [pa, pmx, pmy] = polygonMoments(poly);
        if (pa === 0) continue;
        const bary: Polygon = [];
        for (let q = 0; q < poly.length; q += 2) {
          const dx = poly[q] - x0;
          const dy = poly[q + 1] - y0;
          bary.push((dx * ey2 - ex2 * dy) / det, (ex1 * dy - dx * ey1) / det);
        }
        list.push(bary);
        // The rest pieces are counter-clockwise (y up), so their area is positive.
        A += pa;
        const cx = pmx / pa - x0;
        const cy = pmy / pa - y0;
        L1 += pa * ((cx * ey2 - ex2 * cy) / det);
        L2 += pa * ((ex1 * cy - cx * ey1) / det);
      }
    }
    area[t] = A;
    centroid[2 * t] = A === 0 ? 0 : L1 / A;
    centroid[2 * t + 1] = A === 0 ? 0 : L2 / A;
  }
  return { area, centroid, pieces };
}

/** The fixed world-space rectangles shared by both tip/root readings. */
export function tipRootBands(box: { x: number; y: number; w: number; h: number }, stage: StageBox, toward: 'down' | 'up') {
  const H = stage.height;
  const bx0 = stage.x + box.x;
  const bx1 = stage.x + box.x + box.w;
  const top = stage.y + cropToSpineY(box.y, H);
  const mid = stage.y + cropToSpineY(box.y + box.h / 2, H);
  const bottom = stage.y + cropToSpineY(box.y + box.h, H);
  // Each band is a rectangle of the world, [x0, y0, x1, y1] (y up).
  const upper = [bx0, mid, bx1, top] as const;
  const lower = [bx0, bottom, bx1, mid] as const;
  return toward === 'down' ? { root: upper, tip: lower } : { root: lower, tip: upper };
}

/**
 * How far the art in each half of a part's box travels over the frames
 * (issue #118): the centroid of the art's AREA inside the half — a fixed
 * band of the stage, the box's upper or lower half, cut at h / 2 — on each
 * frame, and the largest distance of that centroid from frame 0's, in rig px.
 *
 * It is the figure `check` read off a render of the part alone until #118 (a
 * binary-coverage centroid per half of the frame box, frame px), taken in its
 * continuous limit from the posed geometry instead. A centroid rather than
 * the band's heat, as before: heat is texture times motion, and the question
 * is how far the cloth moves. It is a proxy for displacement, not a
 * displacement — art crossing a half's fixed edge moves the centroid too, by
 * design: a band fixed on the stage is the definition. Every art pixel's square (art = the
 * part's alpha above the threshold its mesh is built from) is cut by the
 * attachment's rest triangles, carried by each triangle's own affine map to
 * its posed vertices — the map the runtime draws the texture with — and
 * clipped to the band, exactly (polygon clipping, no sampling). No render
 * grid enters it, so the figure does not change with `--max`, and a travel
 * well under one frame pixel is measured as exactly as a large one.
 *
 * Art outside every rest triangle is not drawn by the runtime and is not
 * counted. A frame on which the slot shows nothing (null) is skipped; a half
 * with no art on frame 0 is null. Each distinct rest attachment is cut once.
 *
 * `toward` is where the tip is from the root (issue #231): `down` — the upper
 * half is the root's and the lower the tip's, the reading before #231 and the
 * default — or `up`, the two swapped, for a part the scene declares `rises`.
 */
export function halfTravels(art: ArtMask, box: { x: number; y: number; w: number; h: number }, stage: StageBox, frames: ReadonlyArray<PosedTriangles | null>, toward: 'down' | 'up' = 'down'): HalfTravels {
  const bands = tipRootBands(box, stage, toward);
  const cut = new Map<readonly number[], ArtPieces>();
  const centroidIn = (a: PosedTriangles, x0: number, y0: number, x1: number, y1: number): [number, number] | null => {
    let pc = cut.get(a.rest);
    if (pc === undefined) {
      pc = artPieces(art, a, stage);
      cut.set(a.rest, pc);
    }
    const P = a.posed;
    const T = a.triangles;
    let A = 0;
    let MX = 0;
    let MY = 0;
    for (let t = 0; t < pc.area.length; t++) {
      if (pc.area[t] === 0) continue;
      const i = T[3 * t];
      const j = T[3 * t + 1];
      const k = T[3 * t + 2];
      const px = P[2 * i];
      const py = P[2 * i + 1];
      const e1x = P[2 * j] - px;
      const e1y = P[2 * j + 1] - py;
      const e2x = P[2 * k] - px;
      const e2y = P[2 * k + 1] - py;
      const xmin = Math.min(px, px + e1x, px + e2x);
      const xmax = Math.max(px, px + e1x, px + e2x);
      const ymin = Math.min(py, py + e1y, py + e2y);
      const ymax = Math.max(py, py + e1y, py + e2y);
      if (xmax <= x0 || xmin >= x1 || ymax <= y0 || ymin >= y1) continue;
      const R = a.rest;
      const restDet = (R[2 * j] - R[2 * i]) * (R[2 * k + 1] - R[2 * i + 1]) - (R[2 * k] - R[2 * i]) * (R[2 * j + 1] - R[2 * i + 1]);
      const posedDet = e1x * e2y - e2x * e1y;
      // The posed area of a rest area: |posed det / rest det| times it.
      const scale = Math.abs(posedDet / restDet);
      if (xmin >= x0 && xmax <= x1 && ymin >= y0 && ymax <= y1) {
        const w = pc.area[t] * scale;
        const l1 = pc.centroid[2 * t];
        const l2 = pc.centroid[2 * t + 1];
        A += w;
        MX += w * (px + l1 * e1x + l2 * e2x);
        MY += w * (py + l1 * e1y + l2 * e2y);
        continue;
      }
      for (const bary of pc.pieces[t]) {
        const poly: Polygon = [];
        for (let q = 0; q < bary.length; q += 2) poly.push(px + bary[q] * e1x + bary[q + 1] * e2x, py + bary[q] * e1y + bary[q + 1] * e2y);
        const c = clipRect(poly, x0, y0, x1, y1);
        if (c.length < 6) continue;
        const [pa, pmx, pmy] = polygonMoments(c);
        // A triangle the pose turns over winds its pieces the other way; what is drawn is the area either way.
        const sg = pa < 0 ? -1 : 1;
        A += sg * pa;
        MX += sg * pmx;
        MY += sg * pmy;
      }
    }
    return A > 0 ? [MX / A, MY / A] : null;
  };
  const travel = (band: readonly [number, number, number, number]): number | null => {
    const first = frames[0];
    const c0 = first === null ? null : centroidIn(first, ...band);
    if (c0 === null) return null;
    let max = 0;
    for (const f of frames) {
      const c = f === null ? null : centroidIn(f, ...band);
      if (c === null) continue;
      max = Math.max(max, edgeLength(c[0] - c0[0], c[1] - c0[1]));
    }
    return max;
  };
  return { root: travel(bands.root), tip: travel(bands.tip) };
}

// ---------------------------------------------------------------------------
// still: art that keeps its place in a bone's frame (issue #123)
// ---------------------------------------------------------------------------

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

/** A frame's map from the setup pose into it, carried back into the reference frame: a bone's {@link setupToFrame}, or null for the screen (the identity). */
export type FrameMap = BoneWorld | null;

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

function backInto(m: FrameMap, x: number, y: number): [number, number] {
  if (m === null) return [x, y];
  const det = m.a * m.d - m.b * m.c;
  const wx = x - m.worldX;
  const wy = y - m.worldY;
  return [(m.d * wx - m.b * wy) / det, (-m.c * wx + m.a * wy) / det];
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
  const cut = new Map<readonly number[], ArtPieces>();
  let max: number | null = null;
  let frame: number | null = null;
  let sumSq = 0;
  let weight = 0;
  let coordMax = 0;
  frames.forEach((a, k) => {
    if (a === null) return;
    let pc = cut.get(a.rest);
    if (pc === undefined) {
      pc = artPieces(art, a, stage);
      cut.set(a.rest, pc);
    }
    const n = a.rest.length / 2;
    const d = new Float64Array(2 * n);
    for (let v = 0; v < n; v++) {
      const [qx, qy] = backInto(maps[k], a.posed[2 * v], a.posed[2 * v + 1]);
      d[2 * v] = qx - a.rest[2 * v];
      d[2 * v + 1] = qy - a.rest[2 * v + 1];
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
    if (max === null || fmax > max) {
      max = fmax;
      frame = k;
    }
  });
  return { max, frame, sumSq, weight, coordMax };
}

/** A set of the stage's pixels (crop coordinates, y down): 1 where the pixel is in. */
export interface RigRegion {
  width: number;
  height: number;
  data: Uint8Array;
}

/** How far another slot's art reaches into a region — reported, never a bar (issue #123). */
export interface Crossing {
  /** The largest distance from a point of its art inside the region to the region's edge, rig px. */
  depth: number;
  /** The most of the region its art covers on one frame, rig px², and that frame (index into the set). */
  area: number;
  frame: number;
}

/**
 * How far a slot's art swings into `region` (the stage's pixels at the setup
 * pose) in the reference frame: each art piece carried through its posed
 * triangle and back through the frame's map, clipped exactly to the region's
 * pixel squares. Null when it never enters. The depth is read at the corners
 * of the clipped pieces, each inside one rig pixel, so it can fall short of the
 * true depth by at most a pixel's diagonal; a point that starts outside the
 * region and travels s is never deeper than s.
 */
export function crossingOf(art: ArtMask, stage: StageBox, frames: ReadonlyArray<PosedTriangles | null>, maps: readonly FrameMap[], region: RigRegion): Crossing | null {
  const { width: W, height: H } = region;
  const inR = (u: number, v: number): boolean => u >= 0 && u < W && v >= 0 && v < H && region.data[v * W + u] === 1;
  // The region's box in world units, to pass over the triangles nowhere near it.
  let rx0 = Infinity;
  let rx1 = -Infinity;
  let ry0 = Infinity;
  let ry1 = -Infinity;
  for (let v = 0; v < H; v++) {
    for (let u = 0; u < W; u++) {
      if (region.data[v * W + u] !== 1) continue;
      rx0 = Math.min(rx0, stage.x + u);
      rx1 = Math.max(rx1, stage.x + u + 1);
      ry0 = Math.min(ry0, stage.y + cropToSpineY(v + 1, H));
      ry1 = Math.max(ry1, stage.y + cropToSpineY(v, H));
    }
  }
  if (rx0 === Infinity) return null;
  // Distance from a world point to the nearest pixel outside the region: rings of pixels around the one holding it.
  const depthAt = (x: number, y: number): number => {
    const u0 = Math.floor(x - stage.x);
    const v0 = Math.floor(cropToSpineY(y - stage.y, H));
    let best = Infinity;
    for (let r = 0; r - 1 < best; r++) {
      for (let v = v0 - r; v <= v0 + r; v++) {
        for (let u = u0 - r; u <= u0 + r; u++) {
          if (Math.max(Math.abs(u - u0), Math.abs(v - v0)) !== r || inR(u, v)) continue;
          const sx0 = stage.x + u;
          const sy1 = stage.y + cropToSpineY(v, H);
          best = Math.min(best, edgeLength(Math.max(sx0 - x, 0, x - sx0 - 1), Math.max(sy1 - 1 - y, 0, y - sy1)));
        }
      }
    }
    return best;
  };
  const cut = new Map<readonly number[], ArtPieces>();
  let out: Crossing | null = null;
  frames.forEach((a, k) => {
    if (a === null) return;
    let pc = cut.get(a.rest);
    if (pc === undefined) {
      pc = artPieces(art, a, stage);
      cut.set(a.rest, pc);
    }
    const P = a.posed;
    const T = a.triangles;
    let area = 0;
    let depth = 0;
    for (let t = 0; t < pc.area.length; t++) {
      if (pc.area[t] === 0) continue;
      const [px, py] = backInto(maps[k], P[2 * T[3 * t]], P[2 * T[3 * t] + 1]);
      const [qx, qy] = backInto(maps[k], P[2 * T[3 * t + 1]], P[2 * T[3 * t + 1] + 1]);
      const [sx, sy] = backInto(maps[k], P[2 * T[3 * t + 2]], P[2 * T[3 * t + 2] + 1]);
      if (Math.max(px, qx, sx) <= rx0 || Math.min(px, qx, sx) >= rx1 || Math.max(py, qy, sy) <= ry0 || Math.min(py, qy, sy) >= ry1) continue;
      for (const bary of pc.pieces[t]) {
        const poly: Polygon = [];
        for (let q = 0; q < bary.length; q += 2) poly.push(px + bary[q] * (qx - px) + bary[q + 1] * (sx - px), py + bary[q] * (qy - py) + bary[q + 1] * (sy - py));
        let bx0 = Infinity;
        let bx1 = -Infinity;
        let by0 = Infinity;
        let by1 = -Infinity;
        for (let q = 0; q < poly.length; q += 2) {
          bx0 = Math.min(bx0, poly[q]);
          bx1 = Math.max(bx1, poly[q]);
          by0 = Math.min(by0, poly[q + 1]);
          by1 = Math.max(by1, poly[q + 1]);
        }
        for (let u = Math.floor(bx0 - stage.x); u <= Math.floor(bx1 - stage.x); u++) {
          for (let v = Math.floor(cropToSpineY(by1 - stage.y, H)); v <= Math.floor(cropToSpineY(by0 - stage.y, H)); v++) {
            if (!inR(u, v)) continue;
            const sx0 = stage.x + u;
            const sy1 = stage.y + cropToSpineY(v, H);
            const c = clipRect(poly, sx0, sy1 - 1, sx0 + 1, sy1);
            if (c.length < 6) continue;
            const pa = Math.abs(polygonMoments(c)[0]);
            if (pa === 0) continue;
            area += pa;
            for (let q = 0; q < c.length; q += 2) depth = Math.max(depth, depthAt(c[q], c[q + 1]));
          }
        }
      }
    }
    if (area === 0) return;
    if (out === null) out = { depth, area, frame: k };
    else {
      out.depth = Math.max(out.depth, depth);
      if (area > out.area) {
        out.area = area;
        out.frame = k;
      }
    }
  });
  return out;
}
