import { ART_ALPHA } from './mesh.ts';
import { alphaAbove, type Raster } from './raster/types.ts';
import { edgeLength } from './length.ts';
import type { SeamRequirement } from './requirements-schema.ts';
import { stageToWorld } from './requirements-poses.ts';
import { type Poses, type RequirementLine, round6, frameText, notMeasurable } from './requirements-measurements.ts';

// ---------------------------------------------------------------------------
// the seam between two parts (issue #111)
// ---------------------------------------------------------------------------

/** A part's art on the stage: its box's top-left in stage px and, per pixel of the box, 1 where its alpha is above {@link ART_ALPHA}. */
export interface PlacedArt {
  x: number;
  y: number;
  width: number;
  height: number;
  data: Uint8Array;
}

/** The art of a part image placed at `x, y`: alpha above {@link ART_ALPHA}, the threshold every mesh is built from (`src/mesh.ts`). */
export function placedArt(x: number, y: number, img: Raster): PlacedArt {
  const m = alphaAbove(img, ART_ALPHA);
  return { x, y, width: m.width, height: m.height, data: m.data };
}

function artAt(m: PlacedArt, sx: number, sy: number): boolean {
  const x = sx - m.x;
  const y = sy - m.y;
  return x >= 0 && y >= 0 && x < m.width && y < m.height && m.data[y * m.width + x] === 1;
}

/** One seam pair: `[ax, ay, bx, by]`, stage px — a an art pixel of the part, b of the neighbour. */
export type SeamPair = readonly [number, number, number, number];

/**
 * The seam between `part` and `neighbour` at the setup pose: every pair
 * (a, b) of 4-adjacent stage pixels with a an art pixel of `part` and b an art
 * pixel of `neighbour` that is not an art pixel of `part`. Where the two
 * overlap, the pixels both hold are not a seam: the part covers them. Order:
 * a row-major over the part's box, then right, down, left, up. This is the
 * definition `tools/real_compare.ts` measured #109's seam with (`seamPairs`).
 */
export function seamPairs(part: PlacedArt, neighbour: PlacedArt): SeamPair[] {
  const out: SeamPair[] = [];
  const steps: ReadonlyArray<readonly [number, number]> = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  for (let y = 0; y < part.height; y++) {
    for (let x = 0; x < part.width; x++) {
      if (part.data[y * part.width + x] !== 1) continue;
      const ax = part.x + x;
      const ay = part.y + y;
      for (const [dx, dy] of steps) {
        if (artAt(neighbour, ax + dx, ay + dy) && !artAt(part, ax + dx, ay + dy)) out.push([ax, ay, ax + dx, ay + dy]);
      }
    }
  }
  return out;
}

/** One attachment on one frame: its rest vertices (the setup pose's bones, no deform), its posed vertices (world, y up) and its triangles — what `rigc-geometry/1` writes for a region (two triangles) and a mesh alike. */
export interface PosedAttachment {
  rest: readonly number[];
  posed: readonly number[];
  triangles: readonly number[];
}

/**
 * A displacement reader for one attachment: a world point's displacement from
 * rest — the rest triangle holding it (the first in triangle order where two
 * share an edge) and the same barycentric mix of that triangle's posed
 * vertices, less the point — or null when no rest triangle holds it.
 */
export function displacementOf(a: PosedAttachment): (w: readonly [number, number]) => [number, number] | null {
  const cell = 8;
  const buckets = new Map<string, number[]>();
  const X = (i: number): number => a.rest[2 * i];
  const Y = (i: number): number => a.rest[2 * i + 1];
  for (let t = 0; t < a.triangles.length / 3; t++) {
    const ix = [a.triangles[3 * t], a.triangles[3 * t + 1], a.triangles[3 * t + 2]];
    const [i0, i1] = [Math.floor(Math.min(...ix.map(X)) / cell), Math.floor(Math.max(...ix.map(X)) / cell)];
    const [j0, j1] = [Math.floor(Math.min(...ix.map(Y)) / cell), Math.floor(Math.max(...ix.map(Y)) / cell)];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const list = buckets.get(`${i},${j}`);
        if (list === undefined) buckets.set(`${i},${j}`, [t]);
        else list.push(t);
      }
    }
  }
  // (v - u) x (w - u): twice the signed area of u, v, w.
  const cross = (ux: number, uy: number, vx: number, vy: number, wx: number, wy: number): number => (vx - ux) * (wy - uy) - (vy - uy) * (wx - ux);
  return (w) => {
    for (const t of buckets.get(`${Math.floor(w[0] / cell)},${Math.floor(w[1] / cell)}`) ?? []) {
      const [p, q, r] = [a.triangles[3 * t], a.triangles[3 * t + 1], a.triangles[3 * t + 2]];
      const area = cross(X(p), Y(p), X(q), Y(q), X(r), Y(r));
      const lp = cross(X(q), Y(q), X(r), Y(r), w[0], w[1]) / area;
      const lq = cross(X(r), Y(r), X(p), Y(p), w[0], w[1]) / area;
      const lr = cross(X(p), Y(p), X(q), Y(q), w[0], w[1]) / area;
      if (lp >= 0 && lq >= 0 && lr >= 0) {
        const x = lp * a.posed[2 * p] + lq * a.posed[2 * q] + lr * a.posed[2 * r];
        const y = lp * a.posed[2 * p + 1] + lq * a.posed[2 * q + 1] + lr * a.posed[2 * r + 1];
        return [x - w[0], y - w[1]];
      }
    }
    return null;
  };
}

/** One frame of a seam: the attachment the part's slot and the neighbour's slot show on it, or null where the slot shows none. */
export interface SeamFrame {
  part: PosedAttachment | null;
  neighbour: PosedAttachment | null;
}

/**
 * `seam` (issue #111): per frame, each seam pair's opening — the distance
 * between the part's displacement at a's centre and the neighbour's at b's
 * centre ({@link displacementOf}), stage px: how far the two sides of the seam
 * moved apart or across — and the largest over every pair and frame, with its
 * pair and its frame. A pair is not read on a frame where either side's pixel
 * lies outside its attachment's rest geometry or its slot shows nothing
 * (counted, never read as 0); a frame on which no pair reads is not
 * measurable, and with none left the requirement is. The opening is an upper
 * bound on any gap: what shows there depends on what is drawn under the seam.
 * Stage pixel centres go to the world through the stage box and the one y door
 * ({@link stageToWorld}).
 */
export function seamLine(r: SeamRequirement, pairs: readonly SeamPair[], frames: readonly SeamFrame[], p: Poses, stage: { x: number; y: number; height: number }): RequirementLine {
  const wa = pairs.map(([ax, ay]) => stageToWorld([ax + 0.5, ay + 0.5], stage));
  const wb = pairs.map(([, , bx, by]) => stageToWorld([bx + 0.5, by + 0.5], stage));
  let worst = -1;
  let wi = 0;
  let wp = 0;
  let unread = 0;
  const unmeasured: number[] = [];
  for (let i = 0; i < p.times.length; i++) {
    const f = frames[i];
    const dP = f.part === null ? null : displacementOf(f.part);
    const dN = f.neighbour === null ? null : displacementOf(f.neighbour);
    let read = 0;
    for (let k = 0; k < pairs.length; k++) {
      const da = dP === null ? null : dP(wa[k]);
      const db = da === null || dN === null ? null : dN(wb[k]);
      if (da === null || db === null) {
        unread++;
        continue;
      }
      read++;
      const o = edgeLength(da[0] - db[0], da[1] - db[1]);
      if (o > worst) {
        worst = o;
        wi = i;
        wp = k;
      }
    }
    if (read === 0) unmeasured.push(p.indices[i]);
  }
  const of = `the seam between part "${r.part}" and part "${r.neighbour}"`;
  if (worst < 0) {
    return notMeasurable('seam', r.animation, `on every one of the ${p.times.length} frame(s) no seam pair reads: each pair's pixel lies outside its attachment's rest geometry, or its slot shows nothing`, { of, pairs: pairs.length, frames: p.times.length });
  }
  const [ax, ay, bx, by] = pairs[wp];
  return {
    kind: 'seam',
    animation: r.animation,
    status: worst <= r.within_px ? 'PASS' : 'FAIL',
    of,
    pairs: pairs.length,
    frames: p.times.length - unmeasured.length,
    frames_not_measurable: unmeasured,
    pair_frames_unread: unread,
    largest_px: round6(worst),
    at: frameText(p, wi),
    pair: `"${r.part}" pixel ${ax},${ay} against "${r.neighbour}" pixel ${bx},${by}`,
    within_px: r.within_px,
  };
}
