import type { StageBox } from './check.ts';
import { PartsError } from './errors.ts';
import type { BoneWorld } from './instruments-world.ts';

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

/** A frame's map from the setup pose into it, carried back into the reference frame: a bone's {@link setupToFrame}, or null for the screen (the identity). */
export type FrameMap = BoneWorld | null;

export function travelGeometryProblem(object: string, detail: string): never {
  throw new PartsError([{ code: 'CHECK_GEOMETRY_FILE', object, detail }]);
}

export function validateRaster({ width, height, data }: Pick<ArtMask, 'width' | 'height' | 'data'>, at: string): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 0 || height < 0 ||
      !(data instanceof Uint8Array) || data.length !== width * height) {
    travelGeometryProblem(at, `is ${width}x${height} with ${data?.length ?? 'no'} samples; an integer pixel box with one byte per pixel is required`);
  }
}

export function validateArt(art: ArtMask, stage: StageBox): void {
  validateRaster(art, 'art');
  const { x, y, width, height } = art;
  if (![x, y, x + width, y + height].every(Number.isSafeInteger)) {
    travelGeometryProblem('art', `has origin (${x}, ${y}) and size ${width}x${height}; its pixel edges must be safe integers`);
  }
  if (![stage.x, stage.y, stage.height].every(Number.isFinite)) {
    travelGeometryProblem('stage', `has origin (${stage.x}, ${stage.y}) and height ${stage.height}; finite world coordinates are required`);
  }
}

export function validateTravelFrames(frames: readonly (PosedTriangles | null)[], maps?: readonly FrameMap[]): void {
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    const at = `frames[${i}]`;
    if (!Object.hasOwn(frames, i) || frame === undefined) travelGeometryProblem(at, 'is missing; a posed mesh or explicit null is required');
    if (frame === null) continue;
    const { rest, posed, triangles } = frame;
    if (!Array.isArray(rest) || rest.length % 2 !== 0) travelGeometryProblem(`${at}.rest`, `has ${rest?.length ?? 'no'} coordinate values; x, y pairs are required`);
    if (!Array.isArray(posed) || posed.length !== rest.length) travelGeometryProblem(`${at}.posed`, `has ${posed?.length ?? 'no'} coordinate values; the rest mesh has ${rest.length}`);
    for (const [field, vertices] of [['rest', rest], ['posed', posed]] as const) {
      for (let j = 0; j < vertices.length; j++) {
        if (!Object.hasOwn(vertices, j) || !Number.isFinite(vertices[j])) {
          travelGeometryProblem(`${at}.${field}[${j}]`, `is ${vertices[j]}; a finite coordinate declared at this index is required`);
        }
      }
    }
    if (!Array.isArray(triangles) || triangles.length % 3 !== 0) travelGeometryProblem(`${at}.triangles`, `has ${triangles?.length ?? 'no'} indices; index triplets are required`);
    for (let j = 0; j < triangles.length; j++) {
      const v = triangles[j];
      if (!Object.hasOwn(triangles, j) || !Number.isInteger(v) || v < 0 || v >= rest.length / 2) {
        travelGeometryProblem(`${at}.triangles[${j}]`, `is ${v}; an index into its ${rest.length / 2} rest vertices is required`);
      }
    }
    if (maps === undefined) continue;
    const map = maps[i];
    const mapAt = `maps[${i}]`;
    if (!Object.hasOwn(maps, i) || map === undefined) travelGeometryProblem(mapAt, `is missing for ${at}; a frame transform or explicit null for the screen is required`);
    if (map === null) continue;
    for (const key of ['a', 'b', 'c', 'd', 'worldX', 'worldY'] as const) {
      if (!Number.isFinite(map[key])) travelGeometryProblem(`${mapAt}.${key}`, `is ${map[key]}; a finite transform entry is required`);
    }
    const det = map.a * map.d - map.b * map.c;
    if (!Number.isFinite(det) || det === 0) travelGeometryProblem(mapAt, `has determinant ${det}; carrying art back requires a finite nonzero determinant`);
  }
}

export function backInto(m: FrameMap, x: number, y: number): [number, number] {
  if (m === null) return [x, y];
  const det = m.a * m.d - m.b * m.c;
  const wx = x - m.worldX;
  const wy = y - m.worldY;
  return [(m.d * wx - m.b * wy) / det, (-m.c * wx + m.a * wy) / det];
}
