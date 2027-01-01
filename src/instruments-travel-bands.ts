import type { StageBox } from './check.ts';
import { cropToSpineY } from './coords.ts';
import { edgeLength } from './length.ts';
import { artPieceReader, clipRect, polygonMoments, type Polygon } from './instruments-travel-geometry.ts';
import { type ArtMask, type PosedTriangles, validateArt, validateTravelFrames, travelGeometryProblem } from './instruments-travel-input.ts';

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
/** The fixed world-space rectangles shared by both tip/root readings. */
export function tipRootBands(box: { x: number; y: number; w: number; h: number }, stage: StageBox, toward: 'down' | 'up') {
  const H = stage.height;
  const bx0 = stage.x + box.x;
  const bx1 = stage.x + box.x + box.w;
  const top = stage.y + cropToSpineY(box.y, H);
  const mid = stage.y + cropToSpineY(box.y + box.h / 2, H);
  const bottom = stage.y + cropToSpineY(box.y + box.h, H);
  if (![bx0, bx1, top, mid, bottom].every(Number.isFinite)) travelGeometryProblem('tip/root bands', `have world edges (${bx0}, ${bx1}, ${top}, ${mid}, ${bottom}); finite band edges are required`);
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
  validateArt(art, stage);
  validateTravelFrames(frames);
  const bands = tipRootBands(box, stage, toward);
  const piecesFor = artPieceReader(art, stage);
  const centroidIn = (a: PosedTriangles, frame: number, x0: number, y0: number, x1: number, y1: number): [number, number] | null => {
    const pc = piecesFor(a, frame);
    const at = `frames[${frame}]`;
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
      if (![xmin, xmax, ymin, ymax].every(Number.isFinite)) travelGeometryProblem(at, `posed triangle ${t} has bounds (${xmin}, ${xmax}, ${ymin}, ${ymax}); finite bounds are required`);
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
        const c = clipRect(poly, x0, y0, x1, y1, at);
        if (c.length < 6) continue;
        const [pa, pmx, pmy] = polygonMoments(c);
        // A triangle the pose turns over winds its pieces the other way; what is drawn is the area either way.
        const sg = pa < 0 ? -1 : 1;
        A += sg * pa;
        MX += sg * pmx;
        MY += sg * pmy;
      }
    }
    if (!Number.isFinite(A) || !Number.isFinite(MX) || !Number.isFinite(MY)) {
      travelGeometryProblem(at, `has band area ${A} and moments (${MX}, ${MY}); finite moments are required to measure its centroid`);
    }
    return A > 0 ? [MX / A, MY / A] : null;
  };
  const travel = (band: readonly [number, number, number, number]): number | null => {
    const first = frames[0] ?? null;
    const c0 = first === null ? null : centroidIn(first, 0, ...band);
    if (c0 === null) return null;
    let max = 0;
    for (const [i, f] of frames.entries()) {
      const c = f === null ? null : centroidIn(f, i, ...band);
      if (c === null) continue;
      const distance = edgeLength(c[0] - c0[0], c[1] - c0[1]);
      if (!Number.isFinite(distance)) travelGeometryProblem(`frames[${i}]`, `has band travel ${distance}; a finite distance from frame 0 is required`);
      max = Math.max(max, distance);
    }
    return max;
  };
  return { root: travel(bands.root), tip: travel(bands.tip) };
}
