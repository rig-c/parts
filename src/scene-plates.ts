/**
 * Plate validation for `composeScene`: checks the legacy backdrop size,
 * camera backdrop reference, reserved and unique named plate ids, `[x, y]`
 * placement integers, PNG decoding, declared-vs-decoded dimensions, and
 * alpha / `opaque_backdrop` size requirements.
 */
import { NotAPngError } from '@rig-c/core/png';
import { type Problem } from './errors.ts';
import { decodePngBytes } from './raster/png.ts';
import { RasterError } from './raster/types.ts';
import { type NamedScenePlate, type SceneFile, show } from './scene-input.ts';

export interface PlateImageLike {
  bytes: Uint8Array;
  width: number;
  height: number;
}

export interface ValidateScenePlatesInput {
  scene: SceneFile;
  plate: PlateImageLike | null;
  hasLegacyPlate: boolean;
  layers: readonly NamedScenePlate[];
  layerNames: ReadonlySet<string>;
  plateLayers: ReadonlyArray<PlateImageLike | null>;
  stage: { width: number; height: number };
  reserved: ReadonlySet<string>;
  plateToken: string;
  fail: (code: string, object: string, detail: string) => void;
}

export function validateScenePlates(input: ValidateScenePlatesInput): Set<string> {
  const { scene, plate, hasLegacyPlate, layers, layerNames, plateLayers, stage, reserved, plateToken, fail } = input;
  const { canvas } = scene;
  if (hasLegacyPlate && plate !== null && (plate.width !== canvas.width || plate.height !== canvas.height)) {
    fail('SCENE_PLATE_SIZE', `scene.plate.image (${scene.plate!.image})`, `is ${plate.width}x${plate.height}; the canvas's size, ${canvas.width}x${canvas.height}, is required — the plate is drawn at canvas (0, 0) and is never scaled`);
  }

  const camera = Object.hasOwn(scene, 'camera') ? scene.camera : undefined;
  if (camera !== undefined && !(camera.backdrop === plateToken ? hasLegacyPlate : layerNames.has(camera.backdrop))) {
    fail('SCENE_CAMERA_BACKDROP', 'scene.camera.backdrop', `selects ${show(camera.backdrop)}; the legacy plate or a declared named plate is required`);
  }

  const refusedLayerNames = new Set<string>();
  const seenLayerNames = new Set<string>();
  layers.forEach((p, i) => {
    const name = Object.hasOwn(p, 'name') ? p.name : undefined;
    const where = `scene.plates[${i}] (${show(name)})`;
    if (typeof name !== 'string' || name === '') {
      fail('SCENE_FIELD_TYPE', `${where}.name`, `is ${show(name)}; a non-empty plate name is required`);
      return;
    }
    if (reserved.has(name)) {
      refusedLayerNames.add(name);
      fail('SCENE_PLATE_NAME_FREE', `${where}.name`, `is ${show(name)}, reserved by the shared root, legacy plate, character id, bone, slot or animation; a distinct name is required`);
    }
    if (seenLayerNames.has(name)) {
      refusedLayerNames.add(name);
      fail('SCENE_PLATE_NAME_UNIQUE', `${where}.name`, `is ${show(name)}, already declared; every plate has one name`);
    } else {
      seenLayerNames.add(name);
    }
    const at = Object.hasOwn(p, 'at') ? p.at : undefined;
    if (!(Array.isArray(at) && at.length === 2 &&
      Object.hasOwn(at, 0) && Object.hasOwn(at, 1) && Number.isInteger(at[0]) && Number.isInteger(at[1]))) {
      fail('SCENE_PLATE_AT', `${where}.at`, `is ${show(at)}; two finite integers of canvas pixels locating the image top-left are required`);
    }
    const img = Object.hasOwn(plateLayers, i) ? plateLayers[i] : undefined;
    if (img === undefined || img === null) {
      fail('SCENE_PLATE_PRESENT', `${where}.image`, 'has no decoded PNG; an image with its own dimensions is required');
      return;
    }
    let raster: ReturnType<typeof decodePngBytes>;
    try {
      raster = decodePngBytes(img.bytes, `${where}.image`);
    } catch (err) {
      if (!(err instanceof NotAPngError) && !(err instanceof RasterError)) throw err;
      fail('SCENE_PLATE_PRESENT', `${where}.image`, `${err.message}; a PNG is required`);
      return;
    }
    if (raster.width !== img.width || raster.height !== img.height) fail('SCENE_PLATE_SIZE', `${where}.image`, `decoded ${raster.width}x${raster.height}, declared ${img.width}x${img.height}; the image dimensions must agree`);
    const transparent = raster.data.some((v, k) => k % 4 === 3 && v < 255);
    if (!transparent) {
      const opaqueBackdrop = Object.hasOwn(p, 'opaque_backdrop') && p.opaque_backdrop === true;
      if (!opaqueBackdrop) fail('SCENE_PLATE_ALPHA', `${where}.image`, `is opaque in every texel; a layer must use alpha below 255 unless this layer explicitly declares opaque_backdrop: true; A19_OVERLAY_PNGS_HAVE_ALPHA remains enabled`);
      // Core 3.8.0 a19.ts:38-39,64-69: no named rig-spec base plate;
      // both attachment dimensions must meet the stage, which sceneStage makes the canvas.
      else if (img.width < stage.width || img.height < stage.height) fail('SCENE_PLATE_BACKDROP_SIZE', `${where}.image`, `is an opaque backdrop of ${img.width}x${img.height}; width >= ${stage.width} and height >= ${stage.height} (the ${canvas.width}x${canvas.height} canvas stage) are required by rigc A19's size inference; use transparency or a sufficiently sized backdrop`);
    }
  });
  return refusedLayerNames;
}

export type { Problem };
