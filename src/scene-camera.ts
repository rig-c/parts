import type { ModelPageRegion } from '@rig-c/core/core';
import type { Quad, Viewport } from '@rig-c/core/render-shared';
import { cropToSpineY } from './coords.ts';
import { edgeLength } from './length.ts';
import type { Raster } from './raster/types.ts';
import type { RigSpec } from './rig.ts';
import type { ResolvedSceneCameraTrack } from './sceneclips.ts';

type CameraPoint = [number, number];
export type CameraBox = [number, number, number, number];

export interface CameraFrameReport {
  frame: number;
  compiled_time: number;
  authored_time: number;
  pan: CameraPoint;
  zoom: number;
  /** View and posed backdrop corners in scene pixels, x right and y down. */
  view: CameraBox;
  backdrop_quad: CameraPoint[];
  figures: Array<{ id: string; bounds: CameraBox | null; clipped_bounds: CameraBox | null; canvas_clipped: boolean; clip_slots: string[] }>;
}

export interface SceneCameraReport {
  backdrop: string;
  model_sha256: string;
  fps: number;
  coverage: { status: 'PASS'; max_edge_overrun_px: 0; nonopaque_source_texels: 0; nonopaque_output_pixels: 0 };
  tracks: Record<string, { keys: ResolvedSceneCameraTrack['keys']; duration: number; compiled_duration: number; loop: boolean; frames: CameraFrameReport[] }>;
}

export function cameraViewport(stage: RigSpec['skeleton'], { pan, zoom }: { pan: readonly [number, number]; zoom: number }): Viewport | null {
  const { width, height } = stage;
  const cx = stage.x + width / 2 + pan[0];
  const cy = stage.y + cropToSpineY(height / 2 + pan[1], height);
  const halfWidth = width / zoom / 2;
  const halfHeight = height / zoom / 2;
  const minX = cx - halfWidth, maxX = cx + halfWidth;
  const minY = cy - halfHeight, maxY = cy + halfHeight;
  const outputWidth = (maxX - minX) * zoom, outputHeight = (maxY - minY) * zoom;
  if (![minX, maxX, minY, maxY, zoom, outputWidth, outputHeight].every(Number.isFinite) || zoom <= 0 || outputWidth <= 0 || outputHeight <= 0) return null;
  return { minX, minY, maxX, maxY, scale: zoom, width, height };
}

export function cameraPoint(x: number, y: number, stage: RigSpec['skeleton']): CameraPoint {
  return [x - stage.x, cropToSpineY(y - stage.y, stage.height)];
}

export function cameraCorners(view: Viewport): CameraPoint[] {
  const { minX, minY, maxX, maxY } = view;
  return [[minX, minY], [minX, maxY], [maxX, maxY], [maxX, minY]];
}

export function backdropQuad(piece: Quad, region: ModelPageRegion): { corners: CameraPoint[]; determinant: number } | null {
  if (piece.world.length !== 8 || !piece.world.every(Number.isFinite)) return null;
  const [blx, bly, tlx, tly, trx, topRightY, brx, bry] = piece.world;
  const posed: CameraPoint[] = [[blx, bly], [tlx, tly], [trx, topRightY], [brx, bry]];
  // The poser gives the packed quad, whose vertices retain the art's order
  // even when the packing turns it on the page. Extend a trimmed quad into
  // its authored image space so transparent trim is tested as alpha.
  const { offsetX, offsetY, width, height, originalWidth, originalHeight } = region;
  const corners = offsetX === 0 && offsetY === 0 && width === originalWidth && height === originalHeight ? posed :
    ([[0, 0], [0, originalHeight], [originalWidth, originalHeight], [originalWidth, 0]] as CameraPoint[])
      .map(([x, y]): CameraPoint => {
        const u = (x - offsetX) / width, v = (y - offsetY) / height;
        return [blx + u * (brx - blx) + v * (tlx - blx), bly + u * (bry - bly) + v * (tly - bly)];
      });
  const [bottomLeft, topLeft, , bottomRight] = corners;
  const determinant = (bottomRight[0] - bottomLeft[0]) * (topLeft[1] - bottomLeft[1])
    - (bottomRight[1] - bottomLeft[1]) * (topLeft[0] - bottomLeft[0]);
  if (!Number.isFinite(determinant) || determinant === 0 || !corners.flat().every(Number.isFinite)) return null;
  return { corners, determinant };
}

export function cameraEdgeOverruns(view: CameraPoint[], corners: CameraPoint[], determinant: number): Array<{ side: string; overrun: number }> {
  // The viewport and Core's posed corners arrive by different double-precision
  // calculations. Cancel the rounding of flush coordinates before measuring
  // distance. Packed opacity still uses the unmodified viewport and geometry.
  const precision = 4 * Number.EPSILON * Math.max(1, ...[...view, ...corners].flat().map(Math.abs));
  return ['left', 'top', 'right', 'bottom'].map((side, i) => {
    const [x, y] = corners[i];
    const [nextX, nextY] = corners[(i + 1) % corners.length];
    const dx = nextX - x, dy = nextY - y;
    // The region order is bottom-left, top-left, top-right, bottom-right in
    // art space. The determinant keeps the outside sign under reflections.
    const distances = view.map(([vx, vy]) => dx * (vy - y) - dy * (vx - x));
    const overrun = Math.max(0, ...distances.map(d => Math.sign(determinant) * d)) / edgeLength(dx, dy);
    return { side, overrun: overrun <= precision ? 0 : overrun };
  });
}

/** Test the loose art's nonzero bilinear support against the entire inverse view. */
export function nonopaqueSourceTexel(art: Raster, view: Viewport, window: CameraPoint[], quad: CameraPoint[], det: number): { x: number; y: number; alpha: number } | null {
  const [bottomLeft, topLeft, , bottomRight] = quad;
  const [ox, oy] = bottomLeft;
  const [ax, ay] = [bottomRight[0] - ox, bottomRight[1] - oy];
  const [bx, by] = [topLeft[0] - ox, topLeft[1] - oy];
  const artWindow = window.map(([x, y]) => {
    const dx = x - ox, dy = y - oy;
    return [(dx * by - dy * bx) / det * art.width, cropToSpineY((ax * dy - ay * dx) / det * art.height, art.height)];
  });
  const x0 = Math.min(...artWindow.map(p => p[0])), x1 = Math.max(...artWindow.map(p => p[0]));
  const y0 = Math.min(...artWindow.map(p => p[1])), y1 = Math.max(...artWindow.map(p => p[1]));
  // A texel center contributes at distances strictly below one texel. A
  // clamped image-edge tap obeys the same bound on this in-image view.
  // Test the four separating axes in art and world coordinates so rotated
  // views do not count defects in empty corners of the bounding box.
  const radiusX = Math.abs(ax / art.width) + Math.abs(bx / art.height);
  const radiusY = Math.abs(ay / art.width) + Math.abs(by / art.height);
  for (let y = Math.max(0, Math.floor(y0 - 1)); y < Math.min(art.height, Math.ceil(y1 + 1)); y++) {
    for (let x = Math.max(0, Math.floor(x0 - 1)); x < Math.min(art.width, Math.ceil(x1 + 1)); x++) {
      const alpha = art.data[(y * art.width + x) * 4 + 3];
      if (alpha === 255 || x + 1.5 <= x0 || x - 0.5 >= x1 || y + 1.5 <= y0 || y - 0.5 >= y1) continue;
      const s = (x + 0.5) / art.width;
      const t = cropToSpineY(y + 0.5, art.height) / art.height;
      const wx = ox + s * ax + t * bx, wy = oy + s * ay + t * by;
      if (wx + radiusX > view.minX && wx - radiusX < view.maxX && wy + radiusY > view.minY && wy - radiusY < view.maxY) return { x, y, alpha };
    }
  }
  return null;
}
