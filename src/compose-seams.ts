import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import corePackage from '@rig-c/core/package.json' with { type: 'json' };
import { decodePng, encodePng } from '@rig-c/core/plate';
import { assertPng } from '@rig-c/core/png';
import { type Frame, loadCandidate, type Plate, type Poser, renderFrame, sampleAnimation, throughPoser, type Viewport } from '@rig-c/core/render-shared';
import { SeamError, seamsOf, type SeamFrame, type SeamHit, type SeamPair } from '@rig-c/core/seam';
import { type CheckReport, MOTION_SEAM_LINE, motionSeamClass, type MotionSeamClass, type MotionSeamPair, openingOverFloor } from './check.ts';
import { PartsError } from './errors.ts';
import { rigJsonText } from './rig.ts';

export const COMPOSE_SEAMS_DIR = 'motion-seams';
export const COMPOSE_SEAMS_REQUEST = 'rig-parts-motion-seams-request/1';
export const COMPOSE_SEAMS_REPORT = 'rig-parts-motion-seams/1';
const INVENTORY_SPEC = 'rig-parts-motion-seams-frames/1';
export const COMPOSE_SEAMS_CORE = corePackage.version;
const COMPOSE_SEAMS_NOT_JUDGED = 'COMPOSE_MOTION_SEAMS_NOT_JUDGED';
export const COMPOSE_SEAMS_OFF = `${COMPOSE_SEAMS_NOT_JUDGED} — bound render frames were not judged; use --motion-seams <request.json>`;

export interface ComposeSeamRequest {
  spec: typeof COMPOSE_SEAMS_REQUEST;
  animation: string;
  fps: number;
  preroll?: number;
  viewport?: [number, number, number, number];
}

interface FrameRow {
  index: number;
  time: number;
  viewport: Viewport;
  path: string;
  sha256: string;
}

interface FrameInventory {
  spec: typeof INVENTORY_SPEC;
  animation: string;
  fps: number;
  duration: number;
  declared_duration: number;
  frame_count: number;
  frames: FrameRow[];
}

type MeasuredHit = Pick<SeamHit, 'px' | 'cell' | 'box'>;
type FrameFinding = 'NONE' | 'OPENING_WARNING' | 'BODY_ROOT_OPENING' | 'REQUIRED_BACKGROUND';
const SKIP_REASONS = ['SLOT_MISSING', 'SLOT_NOT_DRAWN', 'NO_SETUP_BAND', 'CORE_SEAM_UNREADABLE'] as const;
type FrameSkipReason = (typeof SKIP_REASONS)[number];
type FrameReading = { index: number; time: number } & (
  | { status: 'SKIP'; reason: FrameSkipReason; detail?: string }
  | { status: 'MEASURED'; gap: MeasuredHit | null; ghost: MeasuredHit | null;
      gap_open: MeasuredHit | null; gap_covered: MeasuredHit | null;
      root?: MeasuredHit & { under: 'a' | 'b'; under_ghost_px: number };
      finding: FrameFinding }
);

interface PairReading extends SeamPair {
  class: MotionSeamClass;
  declared: string[];
  frames: FrameReading[];
}

interface BundleVerdict {
  status: 'PASS' | 'FAIL' | 'SKIP';
  reason: 'COMPLETE' | 'OPENING' | 'INCOMPLETE' | 'NO_DECLARED_PAIRS';
  measured: number;
  skipped: number;
  warning_frames: number;
  failing_frames: number;
}

type ComposeSeamRefusalCode =
  | 'COMPOSE_MOTION_SEAMS_ANIMATION'
  | 'COMPOSE_MOTION_SEAMS_BINDING'
  | 'COMPOSE_MOTION_SEAMS_BUILD'
  | 'COMPOSE_MOTION_SEAMS_FPS'
  | 'COMPOSE_MOTION_SEAMS_INVENTORY'
  | 'COMPOSE_MOTION_SEAMS_REQUEST'
  | 'COMPOSE_MOTION_SEAMS_SAMPLE';

function refusal(code: ComposeSeamRefusalCode, object: string, detail: string): never {
  throw new PartsError([{ code, object, detail }]);
}

function objectOf(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function bytesAt(path: string, code: ComposeSeamRefusalCode): Buffer {
  try {
    return readFileSync(path);
  } catch (err) {
    return refusal(code, path, `requires readable bytes: ${(err as Error).message}`);
  }
}

function jsonOf(bytes: Uint8Array, path: string, code: ComposeSeamRefusalCode): Record<string, unknown> {
  try {
    return objectOf(JSON.parse(Buffer.from(bytes).toString('utf8')));
  } catch (err) {
    return refusal(code, path, `requires JSON: ${(err as Error).message}`);
  }
}

function hash(bytes: string | Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function jsonDigest(value: unknown): string {
  return hash(rigJsonText(value));
}

export function clearComposeSeams(out: string): void {
  rmSync(join(out, COMPOSE_SEAMS_DIR), { recursive: true, force: true });
}

export function readComposeSeamRequest(path: string): ComposeSeamRequest {
  const raw = jsonOf(bytesAt(path, 'COMPOSE_MOTION_SEAMS_REQUEST'), path, 'COMPOSE_MOTION_SEAMS_REQUEST');
  const { spec, animation, fps, preroll, viewport } = raw;
  const extra = Object.keys(raw).filter(key => !['spec', 'animation', 'fps', 'preroll', 'viewport'].includes(key));
  if (extra.length > 0) refusal('COMPOSE_MOTION_SEAMS_REQUEST', path, `has unknown fields ${extra.join(', ')}`);
  if (spec !== COMPOSE_SEAMS_REQUEST || typeof animation !== 'string' || animation.trim() === '') {
    refusal('COMPOSE_MOTION_SEAMS_REQUEST', path, `requires spec "${COMPOSE_SEAMS_REQUEST}" and a literal composed animation name`);
  }
  if (typeof fps !== 'number' || !Number.isFinite(fps) || fps < 1) {
    refusal('COMPOSE_MOTION_SEAMS_FPS', path, `fps is ${JSON.stringify(fps)}; a finite number at least 1 is required`);
  }
  if (preroll !== undefined && (typeof preroll !== 'number' || !Number.isSafeInteger(preroll) || preroll < 1)) {
    refusal('COMPOSE_MOTION_SEAMS_REQUEST', path, `preroll is ${JSON.stringify(preroll)}; omit it or declare a positive whole number of loops`);
  }
  let view: ComposeSeamRequest['viewport'];
  if (viewport !== undefined) {
    if (!Array.isArray(viewport) || viewport.length !== 4 || !viewport.every(v => typeof v === 'number' && Number.isFinite(v)) ||
      !Number.isSafeInteger(viewport[2]) || !Number.isSafeInteger(viewport[3]) || viewport[2] < 1 || viewport[3] < 1) {
      refusal('COMPOSE_MOTION_SEAMS_REQUEST', path, 'viewport requires [x, y, width, height] in world units with positive whole pixel dimensions');
    }
    view = [viewport[0], viewport[1], viewport[2], viewport[3]];
  }
  return { spec, animation, fps, ...(preroll === undefined ? {} : { preroll }), ...(view === undefined ? {} : { viewport: view }) };
}

function openBuild(out: string) {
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
  return { choice, pageFiles, sources, declaration: objectOf(check[MOTION_SEAM_LINE]), declaredDurationOf };
}

function sampleCount(duration: number, request: ComposeSeamRequest): number {
  const steps = duration * request.fps;
  const count = Math.round(steps) + 1;
  const warmSteps = steps * (request.preroll ?? 0);
  if (!Number.isFinite(duration) || duration < 0 || count + Math.ceil(warmSteps) >= 0xffffffff ||
    (request.preroll !== undefined && count < 2)) {
    refusal('COMPOSE_MOTION_SEAMS_FPS', request.animation, `${duration}s at ${request.fps} fps with preroll ${request.preroll ?? 0} cannot fit a Core sample schedule`);
  }
  return count;
}

function framePath(index: number): string {
  return `frames/f${String(index).padStart(4, '0')}.png`;
}

function validateInventory(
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

function hitOf(hit: SeamHit | undefined): MeasuredHit | null {
  return hit === undefined ? null : { px: hit.px, cell: hit.cell, box: hit.box };
}

function frameFinding(
  kind: MotionSeamClass, required: boolean, gap: MeasuredHit | null, ghost: MeasuredHit | null,
  gapOpen: MeasuredHit | null, root: MeasuredHit | undefined,
): FrameFinding {
  if (required && gapOpen !== null) return 'REQUIRED_BACKGROUND';
  if (kind === 'body-root') return root !== undefined && openingOverFloor(root) ? 'BODY_ROOT_OPENING' : 'NONE';
  return [gap, ghost].some(hit => hit !== null && openingOverFloor(hit)) ? 'OPENING_WARNING' : 'NONE';
}

function readFrame(pair: MotionSeamPair, kind: MotionSeamClass, read: ReturnType<typeof seamsOf>[number], frame: SeamFrame, required: boolean): FrameReading {
  const id = { index: frame.index, time: frame.time };
  if (read.banded === 0) return { ...id, status: 'SKIP', reason: read.drawn === 0 ? 'SLOT_NOT_DRAWN' : 'NO_SETUP_BAND' };
  const gap = hitOf(read.gap.worst ?? undefined);
  const ghost = hitOf(read.ghost.worst ?? undefined);
  const gap_open = hitOf(read.gapOpen.worst ?? undefined);
  const gap_covered = hitOf(read.gapCovered.worst ?? undefined);
  let root: (MeasuredHit & { under: 'a' | 'b'; under_ghost_px: number }) | undefined;
  if (pair.root !== undefined) {
    const a = frame.attachments.findIndex(attachment => attachment.slot === pair.a);
    const b = frame.attachments.findIndex(attachment => attachment.slot === pair.b);
    const under = a < b ? 'a' : 'b';
    const underGhost = under === 'a' ? read.ghostA.worst : read.ghostB.worst;
    const under_ghost_px = underGhost?.px ?? 0;
    // Keep the existing visible-gap + lower ghost count against the union of
    // the contributing raw boxes. Visibility changes counts, not the floor.
    const bounds = [gap_open === null ? null : gap, underGhost === null ? null : ghost].filter(hit => hit !== null);
    if (bounds.length > 0) root = {
      px: (gap_open?.px ?? 0) + under_ghost_px, cell: bounds[0].cell,
      box: [Math.min(...bounds.map(h => h.box[0])), Math.min(...bounds.map(h => h.box[1])),
        Math.max(...bounds.map(h => h.box[2])), Math.max(...bounds.map(h => h.box[3]))],
      under, under_ghost_px,
    };
  }
  const finding = frameFinding(kind, required, gap, ghost, gap_open, root);
  return { ...id, status: 'MEASURED', gap, ghost, gap_open, gap_covered, ...(root === undefined ? {} : { root }), finding };
}

function readPairs(
  frames: (Frame & SeamFrame)[], pairs: readonly MotionSeamPair[], required: boolean, poser: Poser, pages: ReadonlyMap<string, Plate>,
): PairReading[] {
  const rest = poser.rest(undefined, frames.map(frame => frame.attachments));
  const slots = new Set(poser.slots.map(slot => slot.name));
  return pairs.map(pair => {
    const names: SeamPair = { a: pair.a, b: pair.b };
    const kind = motionSeamClass(pair);
    const missing = [names.a, names.b].filter(slot => !slots.has(slot));
    return {
      ...names, class: kind, declared: pair.declared,
      frames: frames.map((frame): FrameReading => {
        const { index, time } = frame;
        if (missing.length > 0) return { index, time, status: 'SKIP', reason: 'SLOT_MISSING', detail: missing.join(', ') };
        try {
          const [read] = seamsOf([names], rest, [frame], pages);
          return readFrame(pair, kind, read, frame, required);
        } catch (err) {
          if (!(err instanceof SeamError)) throw err;
          return { index, time, status: 'SKIP', reason: 'CORE_SEAM_UNREADABLE', detail: err.message };
        }
      }),
    };
  });
}

function summarize(pairs: readonly { frames: readonly FrameReading[] }[], required: boolean, unmeasuredRoots: number): BundleVerdict {
  let measured = 0, skipped = 0, warning_frames = 0, failing_frames = 0;
  for (const { frames } of pairs) for (const row of frames) {
    if (row.status === 'SKIP') skipped++;
    else {
      measured++;
      if (row.finding === 'OPENING_WARNING') warning_frames++;
      if (row.finding === 'REQUIRED_BACKGROUND' || row.finding === 'BODY_ROOT_OPENING') failing_frames++;
    }
  }
  const reason = failing_frames > 0 ? 'OPENING' : pairs.length === 0 ? 'NO_DECLARED_PAIRS'
    : skipped > 0 || unmeasuredRoots > 0 ? 'INCOMPLETE' : 'COMPLETE';
  const status = reason === 'OPENING' || (reason !== 'COMPLETE' && required) ? 'FAIL' : reason === 'COMPLETE' ? 'PASS' : 'SKIP';
  return { status, reason, measured, skipped, warning_frames, failing_frames };
}

function readBoundHit(value: unknown, where: string): MeasuredHit | null {
  if (value === null) return null;
  const { px, cell, box } = objectOf(value);
  if (typeof px !== 'number' || !Number.isSafeInteger(px) || px < 1 ||
    typeof cell !== 'number' || !Number.isFinite(cell) || cell <= 0 ||
    !Array.isArray(box) || box.length !== 4 || !box.every(v => typeof v === 'number' && Number.isFinite(v)) ||
    box[0] >= box[2] || box[1] >= box[3]) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', where, 'requires a positive cell count and size with a finite world box, or null for zero cells');
  }
  return { px, cell, box: [box[0], box[1], box[2], box[3]] };
}

function readBoundFrame(value: unknown, index: number, fps: number, kind: MotionSeamClass, required: boolean, where: string): FrameReading {
  const row = objectOf(value);
  const time = index * (1 / fps);
  if (row.index !== index || row.time !== time) refusal('COMPOSE_MOTION_SEAMS_BINDING', where, `requires inventoried frame ${index} at ${time}s`);
  if (row.status === 'SKIP') {
    const reason = SKIP_REASONS.find(code => row.reason === code);
    if (reason === undefined || row.finding !== undefined || (row.detail !== undefined && typeof row.detail !== 'string')) {
      refusal('COMPOSE_MOTION_SEAMS_BINDING', where, `skipped frames require a named reason from [${SKIP_REASONS.join(', ')}] and no finding`);
    }
    return { index, time, status: 'SKIP', reason, ...(row.detail === undefined ? {} : { detail: row.detail }) };
  }
  if (row.status !== 'MEASURED' || row.reason !== undefined) refusal('COMPOSE_MOTION_SEAMS_BINDING', where, 'requires a measured row or a named skip');
  const gap = readBoundHit(row.gap, `${where}.gap`);
  const ghost = readBoundHit(row.ghost, `${where}.ghost`);
  const gap_open = readBoundHit(row.gap_open, `${where}.gap_open`);
  const gap_covered = readBoundHit(row.gap_covered, `${where}.gap_covered`);
  if ((gap_open?.px ?? 0) + (gap_covered?.px ?? 0) !== (gap?.px ?? 0)) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', where, 'gap_open and gap_covered counts must sum to the gap count');
  }
  let root: Extract<FrameReading, { status: 'MEASURED' }>['root'];
  if (row.root !== undefined) {
    const hit = readBoundHit(row.root, `${where}.root`);
    const { under, under_ghost_px } = objectOf(row.root);
    if (kind !== 'body-root' || hit === null || (under !== 'a' && under !== 'b') || typeof under_ghost_px !== 'number' ||
      !Number.isSafeInteger(under_ghost_px) || under_ghost_px < 0 || under_ghost_px > (ghost?.px ?? 0) ||
      hit.px !== (gap_open?.px ?? 0) + under_ghost_px) {
      refusal('COMPOSE_MOTION_SEAMS_BINDING', where, 'body-root counts must match the visible gap and lower-slot ghost counts');
    }
    root = { ...hit, under, under_ghost_px };
  } else if (kind === 'body-root' && gap_open !== null) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', where, 'a visible body-root gap requires its root reading');
  }
  const finding = frameFinding(kind, required, gap, ghost, gap_open, root);
  if (row.finding !== finding) refusal('COMPOSE_MOTION_SEAMS_BINDING', where, `finding ${String(row.finding)} disagrees with the measured cells; expected ${finding}`);
  return { index, time, status: 'MEASURED', gap, ghost, gap_open, gap_covered, ...(root === undefined ? {} : { root }), finding };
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
    const { choice, pageFiles, sources, declaredDurationOf } = openBuild(out);
    if (sources.model_sha256 !== report.figures.build.model_sha256) {
      refusal('COMPOSE_MOTION_SEAMS_BUILD', 'check/build', 'the published packed model must match this compose invocation');
    }
    const { pairs: declared, roots, required: requiredBlock } = report.motionSeam;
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
  const declared: unknown[] = Array.isArray(declaration.pairs) ? declaration.pairs : [];
  const required = declaration.required !== undefined;
  if (!Array.isArray(body.pairs) || pairs.length !== declared.length || body.required !== required) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', path, 'the verdict must cover the declared pairs and required mode in the composed check');
  }
  const unmeasuredRoots = objectOf(declaration.roots).unmeasured ?? [];
  if (!Array.isArray(unmeasuredRoots) || jsonDigest(body.unmeasured_roots) !== jsonDigest(unmeasuredRoots)) {
    refusal('COMPOSE_MOTION_SEAMS_BINDING', path, 'the unmeasured roots must match the composed check');
  }
  const readings = pairs.map((value, i) => {
    const pair = objectOf(value);
    const source = objectOf(declared[i]);
    const origins = source.declared;
    if (typeof source.a !== 'string' || typeof source.b !== 'string' || !Array.isArray(origins) || !origins.every(d => typeof d === 'string') ||
      pair.a !== source.a || pair.b !== source.b || jsonDigest(pair.declared) !== jsonDigest(origins)) {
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
