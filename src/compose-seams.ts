import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng, encodePng } from '@rig-c/core/plate';
import { assertPng } from '@rig-c/core/png';
import { type Frame, renderFrame, sampleAnimation, throughPoser, type Viewport } from '@rig-c/core/render-shared';
import type { SeamFrame } from '@rig-c/core/seam';
import type { CheckReport } from './check.ts';
import { motionSeamClass, type MotionSeamPair } from './check-motion-cells.ts';
import { PartsError } from './errors.ts';
import { rigJsonText } from './rig.ts';
import { framePath, INVENTORY_SPEC, openBuild, sampleCount, validateInventory, type FrameInventory, type FrameRow } from './compose-seams-build.ts';
import {
  COMPOSE_SEAMS_CORE, COMPOSE_SEAMS_DIR, COMPOSE_SEAMS_REPORT, bytesAt, hash, jsonOf, objectOf, parseComposeSeamRequest, refusal, type ComposeSeamRequest,
} from './compose-seams-format.ts';
import { readBoundFrame, readPairs, summarize, validateDeclaredPairs } from './compose-seams-reading.ts';

export {
  COMPOSE_SEAMS_CORE, COMPOSE_SEAMS_DIR, COMPOSE_SEAMS_OFF, COMPOSE_SEAMS_REPORT, COMPOSE_SEAMS_REQUEST,
  readComposeSeamRequest, type ComposeSeamRequest,
} from './compose-seams-format.ts';

function jsonDigest(value: unknown): string {
  return hash(rigJsonText(value));
}

export function clearComposeSeams(out: string): void {
  rmSync(join(out, COMPOSE_SEAMS_DIR), { recursive: true, force: true });
}

export function writeComposeSeams(
  out: string, request: ComposeSeamRequest,
  report: {
    motionSeam: Pick<CheckReport['motionSeam'], 'pairs' | 'roots' | 'required'>;
    figures: { build: { model_sha256: string } };
  },
  viewOf: (time: number, duration: number) => Viewport,
) {
  const dir = join(out, COMPOSE_SEAMS_DIR);
  try {
    parseComposeSeamRequest(request, 'motion seams request');
    const { pairs: declared, roots, required: requiredBlock } = report.motionSeam;
    validateDeclaredPairs(declared, 'check.json');
    const { choice, pageFiles, sources, declaredDurationOf } = openBuild(out);
    if (sources.model_sha256 !== report.figures.build.model_sha256) {
      refusal('COMPOSE_MOTION_SEAMS_BUILD', 'check/build', 'the published packed model must match this compose invocation');
    }
    const required = requiredBlock !== undefined;
    const unmeasured_roots = roots?.unmeasured ?? [];
    const pages = new Map(pageFiles.map(({ path, bytes }) => {
      try {
        assertPng(bytes, path);
        return [path, decodePng(bytes)] as const;
      } catch (err) {
        return refusal('COMPOSE_MOTION_SEAMS_BUILD', path, `requires a readable packed PNG: ${(err as Error).message}`);
      }
    }));
    mkdirSync(join(dir, 'frames'), { recursive: true });
    const { value } = throughPoser(choice, poser => {
      const take = poser.animations.find(take => take.name === request.animation);
      if (take === undefined) refusal('COMPOSE_MOTION_SEAMS_ANIMATION', request.animation, `the composed build holds [${poser.animations.map(a => a.name).join(', ')}]`);
      const declaredDuration = declaredDurationOf(request.animation);
      const duration = take.duration;
      const count = sampleCount(duration, request);
      const frames = sampleAnimation(poser, request.animation, request.fps, { geometry: true, preroll: request.preroll });
      if (frames.length !== count) refusal('COMPOSE_MOTION_SEAMS_SAMPLE', request.animation, `Core returned ${frames.length} frames; expected ${count}`);
      if (!frames.every((frame): frame is Frame & SeamFrame => frame.attachments !== undefined)) {
        refusal('COMPOSE_MOTION_SEAMS_SAMPLE', request.animation, 'Core geometry is required on every sampled frame');
      }
      const rows = frames.map((frame): FrameRow => {
        const path = framePath(frame.index);
        const viewport = viewOf(frame.time, duration);
        const png = renderFrame(frame, pages, viewport, [0, 0, 0, 0]);
        const data = encodePng(png.width, png.height, png.data);
        writeFileSync(join(dir, path), data);
        return { index: frame.index, time: frame.time, viewport, path, sha256: hash(data) };
      });
      const inventory: FrameInventory = { spec: INVENTORY_SPEC, animation: request.animation, fps: request.fps,
        duration, declared_duration: declaredDuration, frame_count: frames.length, frames: rows };
      const pairs = readPairs(frames, declared, required, poser, pages);
      return { inventory, pairs };
    });
    const { inventory, pairs } = value;
    const inventoryText = rigJsonText(inventory);
    writeFileSync(join(dir, 'inventory.json'), inventoryText);
    const inventoryFile = join(dir, 'inventory.json');
    const inventoryBytes = bytesAt(inventoryFile, 'COMPOSE_MOTION_SEAMS_INVENTORY');
    validateInventory(dir, jsonOf(inventoryBytes, inventoryFile, 'COMPOSE_MOTION_SEAMS_INVENTORY'), request, inventory.duration, inventory.declared_duration, true);
    const body = {
      spec: COMPOSE_SEAMS_REPORT, core: COMPOSE_SEAMS_CORE, animation: request.animation, fps: request.fps,
      frame_count: inventory.frame_count, request_sha256: jsonDigest(request), sources, inventory_sha256: hash(inventoryBytes),
      required, unmeasured_roots, pairs, verdict: summarize(pairs, required, unmeasured_roots.length),
    };
    writeFileSync(join(dir, 'report.json'), rigJsonText({ ...body, binding_sha256: jsonDigest(body) }));
    return body;
  } catch (err) {
    clearComposeSeams(out);
    if (err instanceof PartsError) throw err;
    return refusal('COMPOSE_MOTION_SEAMS_SAMPLE', request.animation, (err as Error).message);
  }
}

/** Re-read the packed build and all named PNGs before returning the attested verdict. */
export function verifyComposeSeams(out: string, request: ComposeSeamRequest) {
  parseComposeSeamRequest(request, 'motion seams request');
  const dir = join(out, COMPOSE_SEAMS_DIR);
  const path = join(dir, 'report.json');
  const { binding_sha256, ...body } = jsonOf(bytesAt(path, 'COMPOSE_MOTION_SEAMS_BINDING'), path, 'COMPOSE_MOTION_SEAMS_BINDING');
  if (body.fps !== request.fps) refusal('COMPOSE_MOTION_SEAMS_FPS', path, `has ${String(body.fps)} fps; consumer requires ${request.fps} fps`);
  if (body.spec !== COMPOSE_SEAMS_REPORT || body.core !== COMPOSE_SEAMS_CORE || body.animation !== request.animation ||
    body.request_sha256 !== jsonDigest(request) || binding_sha256 !== jsonDigest(body)) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', path, 'the report, consumer request and binding digest must agree');
  }
  const file = join(dir, 'inventory.json');
  const inventoryBytes = bytesAt(file, 'COMPOSE_MOTION_SEAMS_INVENTORY');
  const inventory = jsonOf(inventoryBytes, file, 'COMPOSE_MOTION_SEAMS_INVENTORY');
  if (inventory.fps !== request.fps) refusal('COMPOSE_MOTION_SEAMS_FPS', file, `has ${String(inventory.fps)} fps; consumer requires ${request.fps} fps`);
  if (body.inventory_sha256 !== hash(inventoryBytes) || body.frame_count !== inventory.frame_count) {
    refusal('COMPOSE_MOTION_SEAMS_INVENTORY', file, `inventory bytes and frame count must match ${path}`);
  }
  const { choice, sources, declaration, declaredDurationOf } = openBuild(out);
  if (jsonDigest(body.sources) !== jsonDigest(sources)) refusal('COMPOSE_MOTION_SEAMS_BUILD', path, 'the packed build, scene and check bytes must match the report');
  const { value: duration } = throughPoser(choice, poser => poser.animations.find(take => take.name === request.animation)?.duration);
  if (duration === undefined) refusal('COMPOSE_MOTION_SEAMS_ANIMATION', request.animation, 'the packed build must hold the bound take');
  const declaredDuration = declaredDurationOf(request.animation);
  validateInventory(dir, inventory, request, duration, declaredDuration);
  const pairs: unknown[] = Array.isArray(body.pairs) ? body.pairs : [];
  let declared: unknown[] = [];
  if (declaration !== undefined) {
    validateDeclaredPairs(declaration.pairs, 'check.json');
    declared = declaration.pairs;
  }
  const required = declaration?.required !== undefined;
  if (!Array.isArray(body.pairs) || pairs.length !== declared.length || body.required !== required) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', path, 'the verdict must cover the declared pairs and required mode in the composed check');
  }
  const unmeasuredRoots = objectOf(declaration?.roots).unmeasured ?? [];
  if (!Array.isArray(unmeasuredRoots) || jsonDigest(body.unmeasured_roots) !== jsonDigest(unmeasuredRoots)) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', path, 'the unmeasured roots must match the composed check');
  }
  const readings = pairs.map((value, i) => {
    const pair = objectOf(value);
    const source = objectOf(declared[i]);
    if (pair.a !== source.a || pair.b !== source.b || jsonDigest(pair.declared) !== jsonDigest(source.declared)) {
      refusal('COMPOSE_MOTION_SEAMS_BINDING', path, `pairs[${i}] must match the literal names and declarations in the composed check`);
    }
    const kind = motionSeamClass(source as unknown as MotionSeamPair);
    if (pair.class !== kind) refusal('COMPOSE_MOTION_SEAMS_BINDING', path, `pairs[${i}] class ${String(pair.class)} disagrees with the composed check class ${kind}`);
    const frames: unknown[] = Array.isArray(pair.frames) ? pair.frames : [];
    if (frames.length !== inventory.frame_count) refusal('COMPOSE_MOTION_SEAMS_BINDING', path, `pairs[${i}] must cover every inventoried frame in order`);
    return { frames: frames.map((frame, index) =>
      readBoundFrame(frame, index, request.fps, kind, required, `${path} pairs[${i}].frames[${index}]`)) };
  });
  const verdict = summarize(readings, required, unmeasuredRoots.length);
  if (jsonDigest(body.verdict) !== jsonDigest(verdict)) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', path, `the aggregate verdict disagrees with validated rows: expected ${JSON.stringify(verdict)}`);
  }
  return { status: verdict.status, reason: verdict.reason, frameCount: inventory.frame_count, bindingSha256: binding_sha256 };
}
