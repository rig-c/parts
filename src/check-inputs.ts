import { isRecord, sidecarProblem, readFrameSet } from './check-motion.ts';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { unsafeSegmentReason } from './outputpaths.ts';
import { dirname, join, resolve } from 'node:path';
import type { Problem } from './errors.ts';
import { IDLE_FPS } from './motion.ts';
import type { PartsFile } from './parts.ts';
import type { RigSpec as RigcRigSpec } from '@rig-c/core/rig';
import { expandStops } from '@rig-c/core/stop';
import type { Raster } from './raster/types.ts';
import type { ResolvedComposedCharacter } from './check-character.ts';

export const IDLE_MAX_PX = 640;
export const STILL_FPS = 10;

/** The caller's RGBA seam bar and maximum number of warm-up loops. */
export type LoopSeamRequest = { channelDelta: number; pixelsAbove: number; cap: number };
export const COMPOSE_PREVIEW_LOOP_SEAM_DETAIL = 'found=preview, required=default or no-extremes. The check.json loop_seam record binds the first and wrap PNG paths and hashes under check/idle_frames/, which preview removes.';
export const LOOP_SEAM_SPEC = 'rigc-loop-seam/1';
export const LOOP_SEAM_BAR_UNMET = 'LOOP_SEAM_BAR_UNMET';
const LOOP_SEAM_FILE = 'loop-seam.json';
const LOOP_WRAP_FILE = 'loop-wrap.png';

interface LoopSeamPixels {
  differingPixels: number;
  maxChannelDelta: number;
  pixelsAbove: number;
}

interface LoopSeamEndpoint {
  time: number;
  path: string;
  sha256: string;
}

/** Core's met report for the shipped idle take, preserved as read. */
export interface LoopSeamReport extends LoopSeamPixels {
  spec: typeof LOOP_SEAM_SPEC;
  animation: 'idle';
  period: number;
  fps: number;
  viewport: Viewport;
  status: 'met';
  warmup: number;
  bar: Pick<LoopSeamRequest, 'channelDelta' | 'pixelsAbove'>;
  cap: number;
  first: LoopSeamEndpoint & { time: 0 };
  wrap: LoopSeamEndpoint & { encoding: 'png' };
  series: Array<LoopSeamPixels & { warmup: number }>;
}

// ---------------------------------------------------------------------------
// inputs
// ---------------------------------------------------------------------------

export interface StageBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What `--parts` is, said once for the refusals and the help. */
export const PARTS_HOME_SENTENCE = '--parts names the directory holding parts.json and parts/, not parts/ itself (after build, that is build\'s --out, whose rig is <out>/rig); without --parts it is --rig';

/**
 * What `check` does without `--parts` when the rig directory holds no
 * `parts.json` (issue #77), said once for the help and the SKIP lines.
 */
export const NO_PARTS_SENTENCE = 'without --parts, a rig directory holding no parts.json is measured without one: the seam and every line that reads parts.json say SKIP, by name — unless the directory above --rig holds parts.json (build\'s layout), which is refused naming it';

/**
 * What the painting `--source` names is compared with (issue #77), for the
 * refusals and the help: assemble's own resample of it onto the rig canvas.
 */
export const SOURCE_SENTENCE = '--source names the painting the rig was made from: the stage size itself, or any size assemble takes to the stage (width and height each the painting\'s times one rig_scale, truncated — parts.json\'s scale_rig_per_source when parts.json is read), resampled onto the stage as assemble resamples it (lanczos3, alpha dropped)';

/** The painting `--source` names, read and checked against the stage before anything is built. */
export interface SourceInput {
  path: string;
  painting: Raster;
}

export interface CheckInputs {
  rigDir: string;
  rigPath: string;
  motionPath: string;
  partsPath: string;
  partsDir: string;
  rig: Record<string, unknown>;
  motion: Record<string, unknown>;
  /** Null when the rig directory holds no `parts.json` and no `--parts` was named (issue #77); {@link noParts} says why. */
  parts: PartsFile | null;
  /** Why `parts` is null, as the SKIP lines say it; null when `parts.json` or `composedCharacters` was read. */
  noParts: string | null;
  stage: StageBox;
  rootBone: string;
  /** Null when `motion.json` declares no `idle` animation (issue #77); {@link noIdle} says why. */
  idleDuration: number | null;
  /** Why `idleDuration` is null, as the SKIP lines say it; null when there is an idle. */
  noIdle: string | null;
  /** The painting `--source` named, or null without `--source`. */
  source: SourceInput | null;
  /** Character manifests bound against a composed rig (issue #1679). */
  composedCharacters?: ResolvedComposedCharacter[];
}

/** The inputs every line that reads both the parts and the idle takes: both present. */
export type FullInputs = CheckInputs & { parts: PartsFile; idleDuration: number };

/**
 * Whether a painting `w`x`h` can be the one assemble made a `W`x`H` rig canvas
 * from: assemble's `checkGeometry` makes the canvas `trunc(w * S)` x
 * `trunc(h * S)` for `rig_scale` S, so with S known (parts.json's
 * `scale_rig_per_source`) both must come out; with S unknown some S must
 * satisfy both, which is `W h < (H + 1) w` and `H w < (W + 1) h` in integers.
 * The same size is S = 1. Null when it can; otherwise the refusal's detail.
 */
export function sourceSizeProblem(w: number, h: number, stage: StageBox, scale: number | null): string | null {
  const { width: W, height: H } = stage;
  const whole = (v: number): boolean => Number.isInteger(v) && v > 0;
  if (!whole(W) || !whole(H)) return `the stage (rig.json's "skeleton") is ${W}x${H}; whole positive pixel counts are required to compare it with a painting pixel for pixel`;
  if (scale !== null) {
    if (Math.trunc(w * scale) === W && Math.trunc(h * scale) === H) return null;
    return `is ${w}x${h}, which parts.json's scale_rig_per_source ${scale} takes to ${Math.trunc(w * scale)}x${Math.trunc(h * scale)}; the stage is ${W}x${H}, so the painting assemble was given is required`;
  }
  if (W * h < (H + 1) * w && H * w < (W + 1) * h) return null;
  return `is ${w}x${h}; no single rig_scale takes it to the ${W}x${H} stage (assemble truncates width and height times the same scale), so the painting is not this rig's — ${SOURCE_SENTENCE}`;
}

export function resolveStandaloneComposedCharacter(
  rigDir: string,
  home: string,
  slots: ReadonlySet<string>,
  stage: StageBox | null,
  parts: PartsFile,
  problems: Problem[],
): { id: string; offset: [number, number]; scale: number } | null {
  if (parts.parts.length === 0 || parts.parts.every(p => slots.has(p.name))) return null;
  const sceneReportPath = join(dirname(rigDir), 'scene.json');
  if (existsSync(sceneReportPath) && statSync(sceneReportPath).isFile()) {
    try {
      const raw: unknown = JSON.parse(readFileSync(sceneReportPath, 'utf8'));
      if (isRecord(raw) && (raw.spec === 'spine-parts-scene-report/1' || raw.spec === 'spine-parts-scene-report/2') && Array.isArray(raw.characters)) {
        const rows = raw.characters.filter(isRecord).filter(row =>
          typeof row.id === 'string' && Array.isArray(row.offset) && row.offset.length === 2 &&
          typeof row.offset[0] === 'number' && typeof row.offset[1] === 'number' &&
          Array.isArray(row.rig_size) && row.rig_size[0] === parts.rig_size[0] && row.rig_size[1] === parts.rig_size[1] &&
          parts.parts.every(p => slots.has(`${String(row.id)}:${p.name}`)));
        let matched = rows;
        if (matched.length > 1) {
          const sceneDir = typeof raw.scene === 'string' ? dirname(resolve(process.cwd(), raw.scene)) : dirname(rigDir);
          const byBuild = matched.filter(row => typeof row.build === 'string' &&
            (resolve(sceneDir, row.build) === home || resolve(dirname(rigDir), row.build) === home));
          if (byBuild.length === 1) matched = byBuild;
        }
        if (matched.length === 1) {
          const hit = matched[0];
          return {
            id: String(hit.id),
            offset: [Number((hit.offset as unknown[])[0]), Number((hit.offset as unknown[])[1])],
            scale: typeof hit.scale === 'number' && Number.isFinite(hit.scale) && hit.scale > 0 ? hit.scale : 1,
          };
        }
        if (matched.length > 1) {
          problems.push({
            code: 'CHECK_PART_SLOT_PRESENT',
            object: home,
            detail: `matches ${matched.length} characters in ${sceneReportPath} (${matched.map(r => `"${String(r.id)}"`).join(', ')}); give the character's own build directory so its id, offset and scale resolve uniquely`,
          });
          return null;
        }
      }
    } catch { /* Fall through to slot-prefix check below. */ }
  }
  const suffix = `:${parts.parts[0].name}`;
  const prefixes = [...slots].filter((s): s is string => typeof s === 'string' && s.endsWith(suffix))
    .map(s => s.slice(0, -suffix.length))
    .filter(id => id.length > 0 && parts.parts.every(p => slots.has(`${id}:${p.name}`)));
  if (prefixes.length === 1 && stage !== null && stage.width === parts.rig_size[0] && stage.height === parts.rig_size[1]) {
    return { id: prefixes[0], offset: [0, 0], scale: 1 };
  }
  return null;
}

// ---------------------------------------------------------------------------
// rigc's frames
// ---------------------------------------------------------------------------

export interface Viewport {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  pixelWidth: number;
  pixelHeight: number;
}

export interface FrameSet {
  /** The directory holding the frames. */
  dir: string;
  animation: string | null;
  fps: number;
  sampled: number;
  written: number;
  stride: number;
  /** The last sampled frame's time, as rigc records it. */
  duration: number;
  background: [number, number, number, number];
  viewport: Viewport;
  /** `f<index>.png`, in index order. */
  frames: Array<{ name: string; index: number; image: Raster }>;
}

function readLoopSeamSidecar(path: string): Record<string, unknown> {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    return sidecarProblem(path, `cannot read the JSON sidecar: ${(err as Error).message}`);
  }
  return isRecord(raw) ? raw : sidecarProblem(path, 'a JSON object is required');
}

/**
 * One 60 fps frame (`1 / 60` s): Core's `FRAME` in `a09.ts:18`, the maximum
 * undershoot `A09_ANIMATION_DURATION_MATCHES_SPEC` allows between a declared
 * duration and an animation's packed float32 last-key duration. Core exports it
 * on no named `@rig-c/core` entry; `CK1714` pins it via `rigc validate --cut`.
 */
export const CORE_A09_FRAME = 1 / 60;

/**
 * Binary32 grid spacing `2 ** (floor(log2(|t|)) - 23)` at `t`, matching Core's
 * `float32Step` in `timelines.ts:132-136`, the maximum overshoot `A09` allows
 * past a declared duration. Core exports it on no named `@rig-c/core` entry;
 * `CK1714` pins it via `rigc validate --cut`.
 */
export function float32Step(t: number): number {
  const magnitude = Math.abs(t);
  if (!Number.isFinite(magnitude) || magnitude === 0) return 0;
  return 2 ** (Math.floor(Math.log2(magnitude)) - 23);
}

/** Bind Core's report to the retained take before any bar can use it. */
export function readLoopSeam(root: string, duration: number, request: LoopSeamRequest): { frames: FrameSet; report: LoopSeamReport } {
  const frameIndexPath = join(root, 'frames.json');
  const frameIndex = readLoopSeamSidecar(frameIndexPath);
  const set: unknown = Array.isArray(frameIndex.sets) && frameIndex.sets.length === 1 ? frameIndex.sets[0] : undefined;
  if (frameIndex.spec !== 'rigc-frames/1' || !isRecord(set) || typeof set.dir !== 'string' || unsafeSegmentReason(set.dir) !== null) {
    return sidecarProblem(frameIndexPath, 'the loop seam requires rigc-frames/1 with one set and a safe "dir" segment');
  }
  const frames = readFrameSet(root);
  const path = join(frames.dir, LOOP_SEAM_FILE);
  const report = readLoopSeamSidecar(path);
  const viewport = report.viewport;
  const period = report.period;
  if (report.spec !== LOOP_SEAM_SPEC || report.status !== 'met') {
    return sidecarProblem(path, `spec ${JSON.stringify(report.spec)}, status ${JSON.stringify(report.status)}; ${LOOP_SEAM_SPEC} with status "met" is required`);
  }
  const spacing = float32Step(duration);
  const expectedLastIndex =
    typeof period === 'number' && Number.isFinite(period) && period > 0 ? Math.round(period * IDLE_FPS) : -1;
  const lastIndex = frames.frames[frames.frames.length - 1]?.index;
  const expectedFramesDuration = expectedLastIndex * (1 / IDLE_FPS);
  if (
    report.animation !== 'idle' ||
    frames.animation !== 'idle' ||
    report.fps !== IDLE_FPS ||
    frames.fps !== IDLE_FPS ||
    typeof period !== 'number' ||
    !Number.isFinite(period) ||
    period <= 0 ||
    duration - period > CORE_A09_FRAME ||
    period - duration > spacing ||
    !Number.isSafeInteger(expectedLastIndex) ||
    frames.sampled !== expectedLastIndex + 1 ||
    lastIndex !== expectedLastIndex ||
    frames.duration !== expectedFramesDuration
  ) {
    return sidecarProblem(
      path,
      `report animation ${JSON.stringify(report.animation)}, fps ${JSON.stringify(report.fps)}, period ${JSON.stringify(period)}; ` +
        `frames.json animation ${JSON.stringify(frames.animation)}, fps ${frames.fps}, sampled ${frames.sampled} (last index ${JSON.stringify(lastIndex)}), duration ${frames.duration}s; ` +
        `both must name idle at ${IDLE_FPS} fps, keep period within [${duration - CORE_A09_FRAME}, ${duration + spacing}]s of declared ${duration}s, ` +
        `and match expected last frame ${expectedLastIndex} (${expectedLastIndex + 1} sampled, duration ${expectedFramesDuration}s)`,
    );
  }
  if (!isRecord(viewport) || (Object.keys(frames.viewport) as Array<keyof Viewport>).some(key => viewport[key] !== frames.viewport[key])) {
    return sidecarProblem(path, `viewport ${JSON.stringify(viewport)} must match frames.json viewport ${JSON.stringify(frames.viewport)}`);
  }
  const bar = report.bar;
  const { channelDelta, pixelsAbove, cap } = request;
  if (!isRecord(bar) || bar.channelDelta !== channelDelta || bar.pixelsAbove !== pixelsAbove || report.cap !== cap) {
    return sidecarProblem(path, `bar ${JSON.stringify(bar)}, cap ${JSON.stringify(report.cap)}; the requested bar is ${channelDelta},${pixelsAbove} with cap ${cap}`);
  }
  const whole = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max;
  const warmup = report.warmup;
  if (!whole(warmup, cap) || set.preroll !== (warmup === 0 ? undefined : warmup)) {
    return sidecarProblem(path, `warmup ${JSON.stringify(warmup)} must be within 0..${cap} and match frames.json preroll ${JSON.stringify(set.preroll)} (absent at zero)`);
  }
  const total = frames.viewport.pixelWidth * frames.viewport.pixelHeight;
  const pixelFigures = (row: unknown): row is Record<string, unknown> & LoopSeamPixels =>
    isRecord(row) && whole(row.differingPixels, total) && whole(row.maxChannelDelta, 255) &&
    whole(row.pixelsAbove, row.differingPixels) && (row.maxChannelDelta > 0) === (row.differingPixels > 0) &&
    (row.maxChannelDelta > channelDelta) === (row.pixelsAbove > 0);
  const series = report.series;
  if (!Array.isArray(series) || series.length !== warmup + 1 ||
      !series.every((row: unknown, index) => pixelFigures(row) && row.warmup === index && (row.pixelsAbove <= pixelsAbove) === (index === warmup))) {
    return sidecarProblem(path, `series must record each warm-up from 0 through ${warmup}, with the selected take the first to meet ${pixelsAbove} px over ${channelDelta}`);
  }
  const selected: unknown = series[warmup];
  if (!pixelFigures(report) || !pixelFigures(selected) || report.differingPixels !== selected.differingPixels ||
      report.maxChannelDelta !== selected.maxChannelDelta || report.pixelsAbove !== selected.pixelsAbove) {
    return sidecarProblem(path, `pixel figures must match the selected series entry at warm-up ${warmup}`);
  }
  if (frames.frames[0]?.name !== 'f0000.png') {
    return sidecarProblem(frameIndexPath, `the shipped idle starts at ${JSON.stringify(frames.frames[0]?.name)}; f0000.png is required`);
  }
  for (const [label, name, time] of [['first', 'f0000.png', 0], ['wrap', LOOP_WRAP_FILE, period]] as const) {
    const endpoint = report[label];
    const relativePath = `${set.dir}/${name}`;
    if (!isRecord(endpoint) || endpoint.path !== relativePath || endpoint.time !== time || (label === 'wrap' && endpoint.encoding !== 'png')) {
      return sidecarProblem(path, `${label} endpoint ${JSON.stringify(endpoint)} must name ${relativePath} at t = ${time}s${label === 'wrap' ? ' with png encoding' : ''}`);
    }
    let bytes: Buffer;
    try {
      bytes = readFileSync(join(frames.dir, name));
    } catch (err) {
      return sidecarProblem(path, `cannot read the ${label} endpoint ${relativePath}: ${(err as Error).message}`);
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (endpoint.sha256 !== sha256) {
      return sidecarProblem(path, `${label} endpoint ${relativePath} has SHA-256 ${sha256}; the report names ${JSON.stringify(endpoint.sha256)}`);
    }
  }
  return { frames, report: report as unknown as LoopSeamReport };
}

// ---------------------------------------------------------------------------
// the keyed loop: physics left out (issue #183)
// ---------------------------------------------------------------------------

/** A physics constraint the loop's frames leave out, as the `loop:` physics line names it. */
export interface LoopPhysics {
  name: string;
  bone: string;
  /** Where it was declared: rig.json's `constraints`, or motion.json's `physics` table. */
  in: 'rig.json' | 'motion.json';
}

/**
 * A throwaway copy of `rig` whose accompanying `motion` replaces `animations`
 * with a synthetic set (`still`, `blink_shut`, `stress ...`, `sweep ...`) omits
 * any `slider` constraint whose target animation is not in that set and the
 * tuples that refer to those removed sliders.
 */
export function withoutSliders(rig: Record<string, unknown>, animations: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(rig.constraints)) return rig;
  const removed = new Set<string>();
  const kept = rig.constraints.filter((c) => {
    if (!isRecord(c) || c.type !== 'slider' || typeof c.animation !== 'string' || c.animation in animations) return true;
    if (typeof c.name === 'string') removed.add(c.name);
    return false;
  });
  if (kept.length === rig.constraints.length) return rig;
  const out: Record<string, unknown> = { ...rig };
  if (kept.length > 0) out.constraints = kept;
  else delete out.constraints;
  if (isRecord(rig.invariants) && Array.isArray(rig.invariants.deformSliderCombinations)) {
    const { deformSliderCombinations, ...invariants } = rig.invariants;
    const retained = deformSliderCombinations.filter(tuple => !isRecord(tuple) || !Array.isArray(tuple.inputs) ||
      !tuple.inputs.some(input => isRecord(input) && typeof input.slider === 'string' && removed.has(input.slider)));
    if (retained.length > 0) out.invariants = { ...invariants, deformSliderCombinations: retained };
    else if (Object.keys(invariants).length > 0) out.invariants = invariants;
    else delete out.invariants;
  }
  return out;
}

/**
 * The rig spec and motion spec with every physics constraint left out, and
 * the constraints it left out; null when there is none, so a rig without one
 * is measured from the very build and render it always was.
 *
 * rig-c's render resets physics at frame 0 and steps it by 1/fps (its
 * `spinePoser`), so a constraint still moving at the idle's duration makes
 * the last frame differ from the first by what the simulation is doing, not by
 * what the keys say. `CHECK_LOOP_CLOSES` measures the keys: a rig-c
 * `constraints` entry of `type` `"physics"` and every entry of motion.json's
 * `physics` table are dropped, with what names them only to activate or key
 * them — a skin's `physics` list, and an animation track whose target is a
 * `physics` constraint. A named animation beside the idle is dropped if this
 * removes its last timeline. The idle still has to pass the keyed build's
 * gate. The line naming what was left out reports it.
 */
export function withoutPhysics(rig: Record<string, unknown>, motion: Record<string, unknown>): { rig: Record<string, unknown>; motion: Record<string, unknown>; physics: LoopPhysics[]; droppedAnimations: string[] } | null {
  const physics: LoopPhysics[] = [];
  const constraints = Array.isArray(rig.constraints) ? rig.constraints : null;
  if (constraints !== null) {
    for (const c of constraints) if (isRecord(c) && c.type === 'physics') physics.push({ name: String(c.name), bone: String(c.bone), in: 'rig.json' });
  }
  const table = isRecord(motion.physics) ? motion.physics : null;
  if (table !== null) for (const [name, e] of Object.entries(table)) physics.push({ name, bone: isRecord(e) ? String(e.bone) : '', in: 'motion.json' });
  if (physics.length === 0) return null;
  const expanded = Array.isArray(rig.stops) ? (expandStops(rig as unknown as RigcRigSpec, 'rig.json') as unknown as Record<string, unknown>) : rig;
  const r: Record<string, unknown> = { ...expanded };
  delete r.stops;
  if (Array.isArray(r.constraints)) {
    const kept = r.constraints.filter((c) => !(isRecord(c) && c.type === 'physics'));
    if (kept.length > 0) r.constraints = kept;
    else delete r.constraints;
  }
  if (isRecord(rig.skins)) {
    r.skins = Object.fromEntries(Object.entries(rig.skins).map(([skin, entry]) => {
      if (!isRecord(entry) || !('physics' in entry)) return [skin, entry];
      return [skin, Object.fromEntries(Object.entries(entry).filter(([k]) => k !== 'physics'))];
    }));
  }
  const m: Record<string, unknown> = { ...motion };
  delete m.physics;
  const droppedAnimations: string[] = [];
  if (isRecord(motion.animations)) {
    m.animations = Object.fromEntries(Object.entries(motion.animations).flatMap(([name, a]): Array<[string, unknown]> => {
      if (!isRecord(a) || !Array.isArray(a.tracks)) return [[name, a]];
      const tracks = a.tracks.filter((t) => !(isRecord(t) && 'physics' in t));
      if (tracks.length === a.tracks.length) return [[name, a]];
      const hasOtherTimeline = [a.ik, a.transform, a.deform, a.sequence, a.drawOrder, a.events]
        .some(timeline => Array.isArray(timeline) && timeline.length > 0);
      if (name !== 'idle' && tracks.length === 0 && !hasOtherTimeline) {
        droppedAnimations.push(name);
        return [];
      }
      return [[name, { ...a, tracks }]];
    }));
  }
  return { rig: r, motion: m, physics, droppedAnimations };
}

/** The one line naming what {@link withoutPhysics} left out of the loop's frames: reported, not judged. */
export function loopPhysicsLine(physics: readonly LoopPhysics[], droppedAnimations: readonly string[] = []): string {
  const dropped = droppedAnimations.length === 0 ? ''
    : `; physics-only animation(s) omitted from the keyed build: ${droppedAnimations.map(name => JSON.stringify(name)).join(', ')}`;
  return `loop physics: ${physics.length} physics constraint(s) left out of the loop's frames, reported, not judged — ${physics.map((p) => `"${p.name}" on bone "${p.bone}" (${p.in})`).join(', ')}${dropped}`;
}
