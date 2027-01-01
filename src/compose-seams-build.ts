import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { loadCandidate, type Viewport } from '@rig-c/core/render-shared';
import { MOTION_SEAM_LINE } from './check-motion-bars.ts';
import { bytesAt, hash, jsonOf, objectOf, refusal, type ComposeSeamRequest } from './compose-seams-format.ts';

export const INVENTORY_SPEC = 'rig-parts-motion-seams-frames/1';

export interface FrameRow {
  index: number;
  time: number;
  viewport: Viewport;
  path: string;
  sha256: string;
}

export interface FrameInventory {
  spec: typeof INVENTORY_SPEC;
  animation: string;
  fps: number;
  duration: number;
  declared_duration: number;
  frame_count: number;
  frames: FrameRow[];
}

export function openBuild(out: string) {
  const build = join(out, 'check', 'build');
  const model = join(build, 'skeleton.model.json');
  const skeleton = join(build, 'skeleton.json');
  const atlas = join(build, 'skeleton.atlas');
  const checkPath = join(out, 'check', 'check.json');
  const checkBytes = bytesAt(checkPath, 'COMPOSE_MOTION_SEAMS_BUILD');
  const check = jsonOf(checkBytes, checkPath, 'COMPOSE_MOTION_SEAMS_BUILD');
  const modelBytes = bytesAt(model, 'COMPOSE_MOTION_SEAMS_BUILD');
  const model_sha256 = hash(modelBytes);
  if (check.gate_spine_html_green !== true || objectOf(check.build).model_sha256 !== model_sha256) {
    refusal('COMPOSE_MOTION_SEAMS_BUILD', model, `SHA-256 ${model_sha256} must match the model bound to a green gate in ${checkPath}`);
  }
  const modelJson = jsonOf(modelBytes, model, 'COMPOSE_MOTION_SEAMS_BUILD');
  const modelAnimations = Array.isArray(modelJson.animations) ? modelJson.animations : null;
  if (modelAnimations === null) {
    refusal('COMPOSE_MOTION_SEAMS_BUILD', model, `animations is ${JSON.stringify(modelJson.animations)}; an animations array is required`);
  }
  const declaredDurations = new Map<string, number>();
  for (let i = 0; i < modelAnimations.length; i++) {
    const item = modelAnimations[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      refusal('COMPOSE_MOTION_SEAMS_BUILD', model, `animations[${i}] is ${JSON.stringify(item)}; an animation object is required`);
    }
    const entry = item as Record<string, unknown>;
    if (typeof entry.name !== 'string' || entry.name.trim() === '') {
      refusal('COMPOSE_MOTION_SEAMS_BUILD', model, `animations[${i}].name is ${JSON.stringify(entry.name)}; a non-empty animation name is required`);
    }
    if (declaredDurations.has(entry.name)) {
      refusal('COMPOSE_MOTION_SEAMS_BUILD', model, `animations holds duplicate "${entry.name}" entries; one is required`);
    }
    const raw = Object.hasOwn(entry, 'duration') ? entry.duration : undefined;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
      const found = !Object.hasOwn(entry, 'duration') ? 'missing' : typeof raw === 'number' ? String(raw) : JSON.stringify(raw);
      refusal('COMPOSE_MOTION_SEAMS_BUILD', model, `animation "${entry.name}" duration is ${found}; a finite nonnegative number is required`);
    }
    declaredDurations.set(entry.name, raw);
  }
  const declaredDurationOf = (animation: string): number => {
    const found = declaredDurations.get(animation);
    if (found === undefined) {
      return refusal('COMPOSE_MOTION_SEAMS_BUILD', model, `animations must hold one "${animation}" entry; found 0`);
    }
    return found;
  };
  const skeletonBytes = bytesAt(skeleton, 'COMPOSE_MOTION_SEAMS_BUILD');
  const atlasBytes = bytesAt(atlas, 'COMPOSE_MOTION_SEAMS_BUILD');
  const { choice, pageNames } = (() => {
    try {
      const candidate = loadCandidate({
        skeletonText: skeletonBytes.toString('utf8'), atlasText: atlasBytes.toString('utf8'), atlasDir: build, label: 'compose motion seams',
      }, { skeleton, atlas }, 'core');
      return { choice: candidate.choice, pageNames: [...candidate.pages.keys()].sort() };
    } catch (err) {
      return refusal('COMPOSE_MOTION_SEAMS_BUILD', build, `requires one Core-readable packed candidate: ${(err as Error).message}`);
    }
  })();
  if (choice.core === null) refusal('COMPOSE_MOTION_SEAMS_BUILD', build, choice.why);
  // Core's candidate loader exposes decoded pages only. Use the exact
  // buffers hashed below as the source of the render and seam textures.
  const pageFiles = pageNames.map(path => ({ path, bytes: bytesAt(join(build, path), 'COMPOSE_MOTION_SEAMS_BUILD') }));
  const sources = {
    model_sha256,
    skeleton_sha256: hash(skeletonBytes),
    atlas_sha256: hash(atlasBytes),
    pages: pageFiles.map(({ path, bytes }) => ({ path, sha256: hash(bytes) })),
    check_sha256: hash(checkBytes),
    scene_sha256: hash(bytesAt(join(out, 'scene.json'), 'COMPOSE_MOTION_SEAMS_BUILD')),
  };
  const hasDeclaration = Object.hasOwn(check, MOTION_SEAM_LINE);
  return { choice, pageFiles, sources, declaration: hasDeclaration ? objectOf(check[MOTION_SEAM_LINE]) : undefined, declaredDurationOf };
}

export function sampleCount(duration: number, request: ComposeSeamRequest): number {
  const steps = duration * request.fps;
  const count = Math.round(steps) + 1;
  const warmSteps = steps * (request.preroll ?? 0);
  if (!Number.isFinite(duration) || duration < 0 || count + Math.ceil(warmSteps) >= 0xffffffff ||
    (request.preroll !== undefined && count < 2)) {
    refusal('COMPOSE_MOTION_SEAMS_FPS', request.animation, `${duration}s at ${request.fps} fps with preroll ${request.preroll ?? 0} cannot fit a Core sample schedule`);
  }
  return count;
}

export function framePath(index: number): string {
  return `frames/f${String(index).padStart(4, '0')}.png`;
}

export function validateInventory(
  dir: string, inventory: Record<string, unknown>, request: ComposeSeamRequest, duration: number,
  declaredDuration: number, requireDeclared = false,
): void {
  if (inventory.fps !== request.fps) refusal('COMPOSE_MOTION_SEAMS_FPS', 'inventory.json', `has ${String(inventory.fps)} fps; consumer requires ${request.fps} fps`);
  const count = sampleCount(duration, request);
  const frames: unknown[] = Array.isArray(inventory.frames) ? inventory.frames : [];
  if (inventory.spec !== INVENTORY_SPEC || inventory.animation !== request.animation || inventory.duration !== duration ||
    inventory.frame_count !== count || frames.length !== count) {
    refusal('COMPOSE_MOTION_SEAMS_INVENTORY', 'inventory.json', `requires "${request.animation}" with ${count} frames at ${request.fps} fps (packed duration ${duration}s); found ${frames.length} rows`);
  }
  const hasDeclared = Object.hasOwn(inventory, 'declared_duration');
  if ((requireDeclared && !hasDeclared) || (hasDeclared && inventory.declared_duration !== declaredDuration)) {
    const found = hasDeclared ? JSON.stringify(inventory.declared_duration) : 'missing';
    refusal('COMPOSE_MOTION_SEAMS_INVENTORY', 'inventory.json', `declared_duration is ${found}; model "${request.animation}" declares ${declaredDuration}s`);
  }
  let files: string[];
  try {
    files = readdirSync(join(dir, 'frames')).sort();
  } catch (err) {
    return refusal('COMPOSE_MOTION_SEAMS_INVENTORY', 'frames/', `requires the frame directory: ${(err as Error).message}`);
  }
  const expected = frames.map((_, i) => framePath(i).slice('frames/'.length)).sort();
  if (files.length !== expected.length || files.some((name, i) => name !== expected[i])) {
    refusal('COMPOSE_MOTION_SEAMS_INVENTORY', 'frames/', `found ${files.length} entries; the exact ${count} named frame PNGs are required`);
  }
  frames.forEach((value, index) => {
    const row = objectOf(value);
    const path = framePath(index);
    const time = index * (1 / request.fps);
    if (row.path !== path || row.index !== index || row.time !== time) {
      refusal('COMPOSE_MOTION_SEAMS_INVENTORY', path, `requires frame ${index} at ${time}s; found ${String(row.path)} frame ${String(row.index)} at ${String(row.time)}s`);
    }
    const actual = hash(bytesAt(join(dir, path), 'COMPOSE_MOTION_SEAMS_INVENTORY'));
    if (row.sha256 !== actual) refusal('COMPOSE_MOTION_SEAMS_INVENTORY', path, `bytes have SHA-256 ${actual}; inventory requires ${String(row.sha256)}`);
  });
}
