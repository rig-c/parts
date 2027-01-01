import type { StageBox } from './check.ts';
import { cropToSpineY } from './coords.ts';
import { type ArtMask, type PosedTriangles, travelGeometryProblem } from './instruments-travel-input.ts';
/** A polygon as x, y pairs. */
export type Polygon = number[];

/** Sutherland-Hodgman against one half-plane: keeps a x + b y + c >= 0. */
function clipHalfPlane(poly: Polygon, a: number, b: number, c: number, at: string): Polygon {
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
    if (!Number.isFinite(d1) || !Number.isFinite(d2)) travelGeometryProblem(at, `has non-finite clip distances (${d1}, ${d2}); finite distances are required to cut the art`);
    if (d1 >= 0) out.push(x1, y1);
    if (d1 >= 0 !== d2 >= 0) {
      const span = d1 - d2;
      if (!Number.isFinite(span)) travelGeometryProblem(at, `has clip distance span ${span}; a finite span is required to cut the art`);
      const t = d1 / span;
      out.push(x1 + t * (x2 - x1), y1 + t * (y2 - y1));
    }
  }
  return out;
}

/** A polygon clipped to the rectangle x0 <= x <= x1, y0 <= y <= y1. */
export function clipRect(poly: Polygon, x0: number, y0: number, x1: number, y1: number, at: string): Polygon {
  let p = clipHalfPlane(poly, 1, 0, -x0, at);
  if (p.length >= 6) p = clipHalfPlane(p, -1, 0, x1, at);
  if (p.length >= 6) p = clipHalfPlane(p, 0, 1, -y0, at);
  if (p.length >= 6) p = clipHalfPlane(p, 0, -1, y1, at);
  return p;
}

/** A polygon's area and first moments (shoelace), signed by its winding: [A, A cx, A cy]. */
export function polygonMoments(poly: Polygon): [number, number, number] {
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

function artPieces(art: ArtMask, a: PosedTriangles, stage: StageBox, frame: number): ArtPieces {
  const H = stage.height;
  const R = a.rest;
  const T = a.triangles;
  const nt = T.length / 3;
  const area = new Float64Array(nt);
  const centroid = new Float64Array(2 * nt);
  const pieces: Polygon[][] = [];
  if (art.width === 0 || art.height === 0) return { area, centroid, pieces };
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
    const at = `frames[${frame}].rest triangle ${t}`;
    if (!Number.isFinite(det)) travelGeometryProblem(at, `has determinant ${det}; a finite determinant is required to cut the art`);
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
          poly = clipHalfPlane(poly, -(by - ay) * s, (bx - ax) * s, ((by - ay) * ax - (bx - ax) * ay) * s, at);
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
    if (!Number.isFinite(A) || !Number.isFinite(centroid[2 * t]) || !Number.isFinite(centroid[2 * t + 1])) {
      travelGeometryProblem(at, `has art area ${A} and barycentric centroid (${centroid[2 * t]}, ${centroid[2 * t + 1]}); finite moments are required`);
    }
  }
  return { area, centroid, pieces };
}

/** Reuse a cut only when both its rest coordinates and its triangle topology match. */
export function artPieceReader(art: ArtMask, stage: StageBox): (mesh: PosedTriangles, frame: number) => ArtPieces {
  const cut = new Map<readonly number[], Map<readonly number[], ArtPieces>>();
  return (mesh, frame) => {
    let byTriangles = cut.get(mesh.rest);
    if (byTriangles === undefined) {
      byTriangles = new Map();
      cut.set(mesh.rest, byTriangles);
    }
    let pieces = byTriangles.get(mesh.triangles);
    if (pieces === undefined) {
      pieces = artPieces(art, mesh, stage, frame);
      byTriangles.set(mesh.triangles, pieces);
    }
    return pieces;
  };
}
