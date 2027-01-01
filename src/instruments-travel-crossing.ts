import type { StageBox } from './check.ts';
import { cropToSpineY } from './coords.ts';
import { edgeLength } from './length.ts';
import { artPieceReader, clipRect, polygonMoments, type Polygon } from './instruments-travel-geometry.ts';
import { type ArtMask, type FrameMap, type PosedTriangles, backInto, validateArt, validateTravelFrames, travelGeometryProblem, validateRaster } from './instruments-travel-input.ts';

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
  validateArt(art, stage);
  validateTravelFrames(frames, maps);
  validateRaster(region, 'region');
  const { width: W, height: H } = region;
  if (W === 0 || H === 0) return null;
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
  const piecesFor = artPieceReader(art, stage);
  let out: Crossing | null = null;
  frames.forEach((a, k) => {
    if (a === null) return;
    const pc = piecesFor(a, k);
    const P = a.posed;
    const T = a.triangles;
    let area = 0;
    let depth = 0;
    for (let t = 0; t < pc.area.length; t++) {
      if (pc.area[t] === 0) continue;
      const [px, py] = backInto(maps[k], P[2 * T[3 * t]], P[2 * T[3 * t] + 1]);
      const [qx, qy] = backInto(maps[k], P[2 * T[3 * t + 1]], P[2 * T[3 * t + 1] + 1]);
      const [sx, sy] = backInto(maps[k], P[2 * T[3 * t + 2]], P[2 * T[3 * t + 2] + 1]);
      const at = `frames[${k}].posed triangle ${t}`;
      if (![px, py, qx, qy, sx, sy].every(Number.isFinite)) {
        travelGeometryProblem(at, `maps to (${px}, ${py}), (${qx}, ${qy}), (${sx}, ${sy}); finite vertices in the reference frame are required`);
      }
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
        if (![bx0, bx1, by0, by1].every(Number.isFinite)) travelGeometryProblem(at, `has art piece bounds (${bx0}, ${bx1}, ${by0}, ${by1}); finite bounds are required`);
        // Only region pixels can contribute, even when a posed piece spans far beyond them.
        const u0 = Math.max(0, Math.floor(bx0 - stage.x));
        const u1 = Math.min(W - 1, Math.floor(bx1 - stage.x));
        const v0 = Math.max(0, Math.floor(cropToSpineY(by1 - stage.y, H)));
        const v1 = Math.min(H - 1, Math.floor(cropToSpineY(by0 - stage.y, H)));
        for (let u = u0; u <= u1; u++) {
          for (let v = v0; v <= v1; v++) {
            if (!inR(u, v)) continue;
            const sx0 = stage.x + u;
            const sy1 = stage.y + cropToSpineY(v, H);
            const c = clipRect(poly, sx0, sy1 - 1, sx0 + 1, sy1, at);
            if (c.length < 6) continue;
            const pa = Math.abs(polygonMoments(c)[0]);
            if (pa === 0) continue;
            area += pa;
            for (let q = 0; q < c.length; q += 2) depth = Math.max(depth, depthAt(c[q], c[q + 1]));
          }
        }
      }
    }
    if (!Number.isFinite(area) || !Number.isFinite(depth)) travelGeometryProblem(`frames[${k}]`, `has crossing area ${area} and depth ${depth}; finite readings are required`);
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
