/** Measure camera coverage on the gated model and bind the evidence to its packed files. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { documentPageLookup, readModel } from '@rig-c/core/core';
import { CandidateAtlasError, CandidatePairError, CoreInputError, loadCandidate, PoserChoiceError, projector, renderFrame, SpineRuntimeError, throughPoser, type Piece, type Viewport } from '@rig-c/core/render-shared';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { decodePngBytes } from './raster/png.ts';
import { type ResolvedSceneCamera, type SceneCameraSample } from './sceneclips.ts';
import { type CameraBox, type CameraFrameReport, type SceneCameraReport, cameraViewport, cameraPoint, cameraCorners, backdropQuad, cameraEdgeOverruns, nonopaqueSourceTexel } from './scene-camera.ts';
import type { ComposedScene } from './scene.ts';

interface CameraInputs {
  IDLE_FPS: typeof import('./check.ts').IDLE_FPS;
  PREFIX_SEP: typeof import('./scene-input.ts').PREFIX_SEP;
  PLATE: typeof import('./scene-input.ts').PLATE;
  PLATE_IMAGE: typeof import('./scene-input.ts').PLATE_IMAGE;
  plateImageName: typeof import('./scene-input.ts').plateImageName;
  show: typeof import('./scene-input.ts').show;
}

export interface CameraEvidence {
  report: SceneCameraReport;
  files: ReadonlyMap<string, string>;
}

export const CAMERA_MODEL = 'skeleton.model.json';
const CAMERA_DRAW = { subset: undefined, unclipped: false, texture: false, regionInfo: true };

function cameraFigureBounds(show: typeof import('./scene-input.ts').show, pieces: readonly Piece[], view: Viewport, ids: readonly string[], owners: ReadonlyMap<string, string>, object: string): CameraFrameReport['figures'] {
  const project = projector(view);
  const figures: CameraFrameReport['figures'] = ids.map(id => ({ id, bounds: null, clipped_bounds: null, canvas_clipped: false, clip_slots: [] }));
  const byId = new Map(figures.map(row => [row.id, row]));
  for (const piece of pieces) {
    const id = owners.get(piece.slot);
    const row = id === undefined ? undefined : byId.get(id);
    if (row === undefined) continue;
    if (piece.kind === 'mesh' && piece.source !== undefined) row.clip_slots.push(piece.slot);
    for (let i = 0; i < piece.world.length; i += 2) {
      const [x, y] = project(piece.world[i], piece.world[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) cameraProblem('SCENE_CAMERA_TRACK', object,
        `figure slot ${show(piece.slot)} projects to [${x}, ${y}]; finite output coordinates are required`);
      const b = row.bounds;
      row.bounds = b === null ? [x, y, x, y] : [Math.min(x, b[0]), Math.min(y, b[1]), Math.max(x, b[2]), Math.max(y, b[3])];
    }
  }
  for (const row of figures) if (row.bounds !== null) {
    const [x0, y0, x1, y1] = row.bounds;
    row.canvas_clipped = x0 < 0 || y0 < 0 || x1 > view.width || y1 > view.height;
    const clipped: CameraBox = [Math.max(0, x0), Math.max(0, y0), Math.min(view.width, x1), Math.min(view.height, y1)];
    if (clipped[0] < clipped[2] && clipped[1] < clipped[3]) row.clipped_bounds = clipped;
  }
  return figures;
}

export function cameraProblem(code: string, object: string, detail: string): never {
  throw new PartsError([{ code, object, detail }]);
}

export function packedFileHash(show: typeof import('./scene-input.ts').show, build: string, file: string): string {
  const path = join(build, file);
  if (!existsSync(path)) cameraProblem('SCENE_CAMERA_BACKDROP', 'check/build', `${show(file)} is absent; the camera requires the complete green packed artifact`);
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export function measureSceneCamera(
  { IDLE_FPS, PREFIX_SEP, PLATE, PLATE_IMAGE, plateImageName, show }: CameraInputs,
  build: string, composed: ComposedScene, camera: ResolvedSceneCamera): CameraEvidence {
  const stage = composed.rig.skeleton;
  const ids = composed.report.characters.map(c => c.id);
  const layerNames = new Set([PLATE, ...(composed.report.plates ?? []).map(p => p.slot)]);
  const owners = new Map(composed.rig.slots.filter(s => !layerNames.has(s.name)).map(s => [s.name, s.name.slice(0, s.name.indexOf(PREFIX_SEP))]));
  const slot = camera.backdrop;
  const image = slot === PLATE ? PLATE_IMAGE : plateImageName((composed.report.plates ?? []).findIndex(p => p.slot === slot));
  const bytes = composed.images.find(([file]) => file === image)?.[1];
  if (bytes === undefined) cameraProblem('SCENE_CAMERA_BACKDROP', 'scene.camera.backdrop', `${show(slot)} has no composed plate image; its exact loose pixels are required`);
  const art = decodePngBytes(bytes, image);
  const artHasAlpha = art.data.some((value, i) => i % 4 === 3 && value < 255);
  const region = image.slice(0, -'.png'.length);
  const skel = 'skeleton.json';
  const atlas = 'skeleton.atlas';
  const files = new Map([CAMERA_MODEL, skel, atlas].map(file => [file, packedFileHash(show, build, file)]));
  const skeleton = join(build, skel);
  const atlasPath = join(build, atlas);
  const trackReports: Array<[string, SceneCameraReport['tracks'][string]]> = [];
  const problems: Problem[] = [];
  let object = 'scene.camera.backdrop';
  try {
    const modelPath = join(build, CAMERA_MODEL);
    const packedModel = readModel(readFileSync(modelPath, 'utf8'), modelPath);
    const binding = documentPageLookup(packedModel.pages ?? [])(region);
    if (binding === null || binding.region.originalWidth !== art.width || binding.region.originalHeight !== art.height) {
      cameraProblem('SCENE_CAMERA_BACKDROP', object, `slot ${show(slot)} needs packed region ${show(region)} over its ${art.width}x${art.height} source image`);
    }
    const candidate = loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlasPath, 'utf8'), atlasDir: build, label: 'scene camera' }, { skeleton, atlas: atlasPath }, 'core');
    if (candidate.choice.core === null) cameraProblem('SCENE_CAMERA_BACKDROP', object, `the packed artifact cannot be read by the Core poser: ${candidate.choice.why}`);
    for (const page of candidate.pages.keys()) files.set(page, packedFileHash(show, build, page));
    throughPoser(candidate.choice, poser => {
      for (const [name, track] of camera.tracks) {
        const field = `scene.camera.tracks[${show(name)}]`;
        object = field;
        const compiledDuration = poser.animations.find(animation => animation.name === name)?.duration;
        if (compiledDuration === undefined || !Number.isFinite(compiledDuration) || compiledDuration < 0 || (compiledDuration === 0) !== (track.duration === 0)) {
          problems.push({ code: 'SCENE_CAMERA_TRACK', object: field, detail: `compiled duration ${String(compiledDuration)} s cannot map to the authored ${track.duration} s take` });
          continue;
        }
        const ticks = Math.ceil(track.duration * IDLE_FPS);
        // The poser takes a JavaScript array of times, including the closing pose.
        if (ticks >= 0xffffffff) {
          problems.push({ code: 'SCENE_CAMERA_TRACK', object: field, detail: `authored duration ${track.duration} s cannot fit a ${IDLE_FPS} fps pose schedule with its endpoint` });
          continue;
        }
        const authoredTimes = [0];
        for (let i = 1; i < ticks && i / IDLE_FPS < track.duration; i++) authoredTimes.push(i / IDLE_FPS);
        if (track.duration > 0) authoredTimes.push(track.duration);
        // Keep authored ticks exact, including keys on that grid. Both the camera
        // and the packed pose read the same phase at their own clock precision.
        const times = authoredTimes.map(time => time === track.duration ? compiledDuration : time / track.duration * compiledDuration);
        const { period } = track;
        const periodTicks = period === undefined ? 0 : Math.round(period * IDLE_FPS);
        const totalTicks = Math.round(track.duration * IDLE_FPS);
        const samplePeriod = periodTicks > 0 && periodTicks / IDLE_FPS === period && totalTicks / IDLE_FPS === track.duration &&
          totalTicks % periodTicks === 0 ? track.samplePeriod : undefined;
        const frames: CameraFrameReport[] = [];
        // The track remains unwrapped through the closing pose, with one
        // physics clock stepping the entire schedule, including a short end step.
        poser.animation(name, undefined, IDLE_FPS, times.length - 1, (index, posed) => {
          const time = times[index];
          const authored = authoredTimes[index];
          object = `${field} frame ${index} (t=${time} s, authored ${authored} s)`;
          const fail = (code: string, detail: string): void => { problems.push({ code, object, detail }); };
          let sample: SceneCameraSample;
          try {
            // The player still reads the global i/fps grid. Exact frame phase
            // avoids subtracting two rounded global times on each tiled copy.
            sample = samplePeriod === undefined ? track.sample(authored) :
              samplePeriod(index === times.length - 1 ? periodTicks / IDLE_FPS : (index % periodTicks) / IDLE_FPS);
          }
          catch (err) {
            if (!(err instanceof PartsError)) throw err;
            for (const problem of err.problems) fail(problem.code, problem.detail);
            return;
          }
          const view = cameraViewport(stage, sample);
          if (view === null) {
            fail('SCENE_CAMERA_TRACK', `evaluated pan ${show(sample.pan)} and zoom ${sample.zoom}; a finite, positive, noncollapsed view is required`);
            return;
          }
          const pieces = posed.pieces(CAMERA_DRAW);
          const at = pieces.findIndex(piece => piece.slot === slot);
          const plate = pieces[at];
          const name = show(slot);
          if (plate === undefined) {
            fail('SCENE_CAMERA_BACKDROP', `slot ${name} is absent; its bound region must draw behind the figure`);
            return;
          }
          if (plate.kind !== 'region') {
            fail('SCENE_CAMERA_BACKDROP', `slot ${name} ${plate.source === undefined ? 'draws a mesh' : 'is cut by clipping'}; an uncut bound region is required`);
            return;
          }
          const info = plate.regionInfo;
          if (info === undefined || info.attachment !== slot || info.region !== region || plate.page !== binding.page.name) {
            fail('SCENE_CAMERA_BACKDROP', `slot ${name} draws ${show(info)}; attachment ${name} and packed region ${show(region)} on ${show(binding.page.name)} are required`);
            return;
          }
          const front = pieces.slice(0, at).find(piece => owners.has(piece.slot) && piece.world.length > 0);
          if (front !== undefined) {
            fail('SCENE_CAMERA_BACKDROP', `slot ${name} draws after figure slot ${show(front.slot)}; it must draw behind the figure`);
            return;
          }
          const quad = backdropQuad(plate, binding.region);
          if (quad === null) {
            fail('SCENE_CAMERA_BACKDROP', `slot ${name} has nonfinite or degenerate posed corners; a finite drawable quad is required`);
            return;
          }
          const window = cameraCorners(view);
          const over = cameraEdgeOverruns(window, quad.corners, quad.determinant).filter(edge => edge.overrun !== 0);
          if (over.length > 0) {
            for (const edge of over) fail('SCENE_CAMERA_PLATE_EDGE', `slot ${name} ${edge.side} edge overrun ${edge.overrun} scene px; 0 is required`);
            return;
          }
          const source = artHasAlpha ? nonopaqueSourceTexel(art, view, window, quad.corners, quad.determinant) : null;
          if (source !== null) fail('SCENE_CAMERA_PLATE_ALPHA', `slot ${name} samples source texel [${source.x}, ${source.y}] with alpha ${source.alpha}; 255 is required throughout the view footprint`);
          const backdrop = renderFrame({ index, time, pieces: [plate] }, candidate.pages, view, [0, 0, 0, 0]);
          let nonopaque = 0;
          let minAlpha = 255;
          for (let i = 3; i < backdrop.data.length; i += 4) {
            const alpha = backdrop.data[i];
            if (alpha < 255) nonopaque++;
            minAlpha = Math.min(minAlpha, alpha);
          }
          if (plate.tint[3] !== 1 || nonopaque > 0) {
            fail('SCENE_CAMERA_PLATE_ALPHA', `slot ${name} tint alpha ${plate.tint[3]}, ${nonopaque} nonopaque packed output pixel(s), minimum alpha ${minAlpha}; tint 1 and every pixel 255 are required`);
          }
          const [x0, y0] = cameraPoint(view.minX, view.maxY, stage);
          const [x1, y1] = cameraPoint(view.maxX, view.minY, stage);
          frames.push({
            frame: index, compiled_time: time, authored_time: authored, pan: sample.pan, zoom: sample.zoom,
            view: [x0, y0, x1, y1], backdrop_quad: quad.corners.map(([x, y]) => cameraPoint(x, y, stage)),
            figures: cameraFigureBounds(show, pieces, view, ids, owners, object),
          });
        }, undefined, undefined, times);
        trackReports.push([name, { keys: track.keys, duration: track.duration, compiled_duration: compiledDuration, loop: track.loop, frames }]);
      }
    });
  } catch (err) {
    if (!(err instanceof CandidateAtlasError || err instanceof CandidatePairError || err instanceof CoreInputError || err instanceof PoserChoiceError || err instanceof SpineRuntimeError)) throw err;
    problems.push({ code: 'SCENE_CAMERA_BACKDROP', object, detail: `the packed pose could not be read: ${err.message}` });
  }
  refuseIfAny(problems);
  const modelSha256 = files.get(CAMERA_MODEL)!;
  return {
    files,
    report: {
      backdrop: slot, model_sha256: modelSha256, fps: IDLE_FPS,
      coverage: { status: 'PASS', max_edge_overrun_px: 0, nonopaque_source_texels: 0, nonopaque_output_pixels: 0 },
      tracks: Object.fromEntries(trackReports),
    },
  };
}
