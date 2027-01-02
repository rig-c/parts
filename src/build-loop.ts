import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type AnimFrame, EncodeError, encodeApng, encodeIndexedApng, INDEXED_DEFAULTS } from './apng.ts';
import { buildGateLines, IDLE_FPS, IDLE_MAX_PX, maxRgbDiff, packedBuildArgs, packedBuildLabel, type PackMode, readFrameSet, rigcFailed, type RigcRunner } from './check.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { encodeGif } from './gif.ts';
import { type PaletteError } from './palette.ts';
import { type Raster } from './raster/types.ts';
import { rigJsonText } from './rig.ts';
import { type Log } from './build-inputs.ts';

function sameRgba(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * The loop file's format: `apng` is the lossless APNG, the exactness record;
 * `indexed` the colour-type-3 APNG with one shared palette, the README-sized
 * file; `gif` the GIF89a. The CLI picks it from the extension and `--palette`.
 */
export type LoopFormat = 'apng' | 'indexed' | 'gif';

export interface LoopResult {
  bytes: number;
  /** The palette error over every encoded frame; null for the lossless APNG, which has none. */
  error: PaletteError | null;
}

/**
 * The idle `build --loop --lead-in <n>` renders (issue #224's follow-up):
 * `idle` played n + 1 times back to back, of which the loop keeps the last
 * period. rigc's render resets physics at frame 0, so an idle whose rig
 * carries a physics constraint does not end where it starts; played on, a
 * spring the idle drives settles into the idle's period, and the last period
 * of the run is that steady state.
 */
export const LEAD_IN_ANIMATION = 'idle_lead_in';

/** Which frames of a lead-in run the loop keeps: the last of `periods + 1` periods. */
export interface LoopWindow {
  periods: number;
}

const LEAD_IN_ANIMATION_KEYS = ['duration', 'loop', 'note', 'tracks'];

/**
 * `motion` with {@link LEAD_IN_ANIMATION} added: every idle track's keys
 * repeated `periods + 1` times, each copy shifted by one idle duration, its
 * Bezier `curve` times with it, and the key at the end of a copy dropped for
 * the next copy's first key at the same time. Refused by name
 * (`LOOP_LEAD_IN_IDLE`), every problem at once, when the motion has no idle,
 * already has an animation of that name, or the idle is not a loop this can
 * repeat without inventing a value: a field besides duration, loop, note and
 * tracks; a track whose keys do not start at 0 and end at the duration; or one
 * whose last value is not its first.
 */
export function repeatIdle(motion: Record<string, unknown>, periods: number): Record<string, unknown> {
  const problems: Problem[] = [];
  const fail = (object: string, detail: string): void => {
    problems.push({ code: 'LOOP_LEAD_IN_IDLE', object, detail });
  };
  const anims = motion.animations;
  const table = typeof anims === 'object' && anims !== null && !Array.isArray(anims) ? (anims as Record<string, unknown>) : null;
  const idle = table?.idle;
  if (table === null || typeof idle !== 'object' || idle === null || Array.isArray(idle)) {
    fail('motion.json animations.idle', 'is absent; the lead-in repeats the idle');
    refuseIfAny(problems);
  }
  const t = table as Record<string, unknown>;
  const a = idle as Record<string, unknown>;
  if (LEAD_IN_ANIMATION in t) fail(`motion.json animations.${LEAD_IN_ANIMATION}`, 'exists; the lead-in writes an animation of that name and never replaces one');
  for (const k of Object.keys(a)) if (!LEAD_IN_ANIMATION_KEYS.includes(k)) fail(`motion.json animations.idle.${k}`, `is a field the lead-in does not repeat; the idle it repeats holds ${LEAD_IN_ANIMATION_KEYS.join(', ')}`);
  const d = a.duration;
  const validCount = Number.isSafeInteger(periods) && periods >= 1;
  if (!validCount) fail('--lead-in', `is ${periods}; a positive safe integer of idle periods is required`);
  if (typeof d !== 'number' || !Number.isFinite(d) || d <= 0) {
    fail('motion.json animations.idle.duration', `is ${typeof d === 'number' ? String(d) : JSON.stringify(d)}; a positive finite number is required`);
  } else if (validCount && !Number.isFinite(d * (periods + 1))) {
    fail('motion.json animations.idle.duration', `is ${d} s; repeating it ${periods + 1} times must give a finite duration`);
  }
  const tracks = Array.isArray(a.tracks) ? a.tracks : [];
  const duration = d as number;
  const out: unknown[] = [];
  tracks.forEach((track, i) => {
    const tr = track as Record<string, unknown>;
    const keys = Array.isArray(tr.keys) ? (tr.keys as Array<Record<string, unknown>>) : [];
    const at = `motion.json animations.idle.tracks[${i}]`;
    const first = keys[0];
    const last = keys[keys.length - 1];
    if (first === undefined || first.t !== 0 || last.t !== duration) {
      fail(at, `keys run from ${String(first?.t)} to ${String(last?.t)}; a track the lead-in repeats starts at 0 and ends at the duration ${duration}`);
      return;
    }
    if (JSON.stringify(first.v) !== JSON.stringify(last.v)) {
      fail(at, `ends at ${JSON.stringify(last.v)} and starts at ${JSON.stringify(first.v)}; repeated, the idle would jump where one copy meets the next`);
      return;
    }
    if (problems.length > 0) return;
    const repeated: Array<Record<string, unknown>> = [];
    for (let r = 0; r <= periods; r++) {
      const shift = r * duration;
      keys.forEach((k, j) => {
        if (r < periods && j === keys.length - 1) return;
        const moved: Record<string, unknown> = { ...k, t: (k.t as number) + shift };
        if (Array.isArray(k.curve)) moved.curve = (k.curve as number[]).map((c, n) => (n % 2 === 0 ? c + shift : c));
        repeated.push(moved);
      });
    }
    out.push({ ...tr, keys: repeated });
  });
  refuseIfAny(problems);
  return { ...motion, animations: { ...t, [LEAD_IN_ANIMATION]: { duration: duration * (periods + 1), loop: false, tracks: out } } };
}

/**
 * Render {@link LEAD_IN_ANIMATION} of the rig in `rigDir` as `check` renders
 * the idle (the packed build, `IDLE_FPS`, `IDLE_MAX_PX`), every other
 * animation kept so the viewport is fitted as for the idle frames. Writes
 * under `dir` and returns the frame set's directory.
 */
export function leadInFrames(rigDir: string, dir: string, periods: number, rigc: RigcRunner, mode: PackMode): string {
  const rig = JSON.parse(readFileSync(join(rigDir, 'rig.json'), 'utf8')) as Record<string, unknown>;
  const motion = repeatIdle(JSON.parse(readFileSync(join(rigDir, 'motion.json'), 'utf8')) as Record<string, unknown>, periods);
  const images = typeof rig.images === 'string' ? resolve(rigDir, rig.images) : rig.images;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'rig.json'), JSON.stringify({ ...rig, images }));
  writeFileSync(join(dir, 'motion.json'), JSON.stringify(motion));
  const what = `the idle played ${periods + 1} times (${LEAD_IN_ANIMATION})`;
  const b = rigc(['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build'), ...packedBuildArgs(mode)]);
  if (b.status !== 0) refuseIfAny(rigcFailed(`${packedBuildLabel(mode)} (${what})`, b, buildGateLines(b.out)));
  const r = rigc(['render', '--candidate', join(dir, 'build'), '--animation', LEAD_IN_ANIMATION, '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--out', join(dir, 'frames')]);
  if (r.status !== 0) refuseIfAny(rigcFailed(`render --animation ${LEAD_IN_ANIMATION} (${what})`, r, r.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
  return join(dir, 'frames');
}

/** Pixels whose largest RGB channel difference between `a` and `b` is above `level`. */
function pixelsOver(a: Raster, b: Raster, level: number): number {
  let n = 0;
  for (let p = 0; p < a.width * a.height; p++) {
    let m = 0;
    for (let c = 0; c < 3; c++) m = Math.max(m, Math.abs(a.data[p * 4 + c] - b.data[p * 4 + c]));
    if (m > level) n++;
  }
  return n;
}

/**
 * `check`'s `loop:` line (issue #325). With physics constraints in the rig the
 * comparison it reports was made with them left out (issue #183), and the line
 * says so itself rather than leaving it to the `loop physics:` line below: the
 * loop stage compares the frames rendered with them, and on a rig with physics
 * those ends differ although this line reads max |d| 0.
 */
export function loopCheckLine(idle: { frames: number; fps: number; duration: number; lastIndex: number }, max: number | null, physics: number): string {
  const last = String(idle.lastIndex).padStart(4, '0');
  const frames = `idle ${idle.frames} frame(s) at ${idle.fps} fps, f0000 vs f${last} (t = ${idle.duration}s)`;
  if (physics === 0) return `loop: ${frames}: max |d| ${String(max)} (0 required)`;
  if (max === 0) {
    return `loop: SKIP — physics-on frames not measured (${physics} physics constraint(s) omitted, named on the \`loop physics:\` line; rendered with them, the ends need not meet — \`build --loop --lead-in <n>\`); physics-off ${frames}: max |d| 0 (0 required)`;
  }
  return `loop: FAIL — physics-on frames not measured (${physics} physics constraint(s) omitted, named on the \`loop physics:\` line); physics-off ${frames}: max |d| ${String(max)} (0 required)`;
}

/**
 * The loop stage's line when the end frame is not frame 0 (issue #325): the
 * jump as measured (max |d| over R, G and B, and pixels over 40 — the lead-in
 * line's figures), then why. `physics` is how many physics constraints the rig
 * behind the frames holds; `build --loop` knows it from `check`, while
 * `loop --frames` reads frames alone and does not, so its line names both
 * causes. With physics, rigc's render starts every constraint at rest at frame
 * 0, so the idle does not end where it starts, and `--lead-in` is the remedy;
 * with none, the idle itself does not close, which `check`'s `loop:` line
 * measures — under `build`, which stops at that bar, the branch is reached
 * only by a difference the bar does not read.
 */
export function loopJumpLine(lastName: string, max: number, over40: number, physics: number | undefined): string {
  const jump = `${lastName} differs from f0000.png by max |d| ${max}, ${over40} px over 40, so every frame is kept and the loop will jump at the wrap`;
  const remedy = '`build --loop --lead-in <n>` plays the idle n periods ahead and keeps the last (docs/AUTHORING.md §5, *build --loop --lead-in*)';
  if (physics === undefined) {
    return `${jump}; the frames alone do not say why — if their rig holds a physics constraint, rigc's render starts it at rest at frame 0 and ${remedy}; if it holds none, the idle itself does not close, which \`check\`'s \`loop:\` line (CHECK_LOOP_CLOSES) measures`;
  }
  if (physics === 0) {
    return `${jump}: the rig holds no physics constraint, so the idle itself does not close — \`check\`'s \`loop:\` line (CHECK_LOOP_CLOSES) measures the same two frames, and \`--lead-in\`, which settles physics, is not the remedy`;
  }
  return `${jump}: the rig holds ${physics} physics constraint(s), and rigc's render starts every one at rest at frame 0, so the idle does not end where it starts — \`check\`'s \`loop:\` line read its ends with them left out; ${remedy}`;
}

export interface LeadInSeamReading {
  renderAnimation: string;
  fps: number;
  periodFrames: number;
  warmupPeriods: number;
  maxChannelDelta: number;
  differingPixels: number;
  pixelsOver40: number;
  firstBytes: Uint8Array;
  firstSourceFrame: string;
  firstIndex: number;
  wrapBytes: Uint8Array;
  wrapSourceFrame: string;
  wrapIndex: number;
}

export function writeLoopSeamReceipt(out: string, seam: LeadInSeamReading): void {
  const seamDir = join(out, 'loop-seam');
  try {
    const firstSha256 = createHash('sha256').update(seam.firstBytes).digest('hex');
    const wrapSha256 = createHash('sha256').update(seam.wrapBytes).digest('hex');
    const receipt = {
      spec: 'rig-parts-loop-seam/1',
      animation: 'idle',
      render_animation: seam.renderAnimation,
      fps: seam.fps,
      period: seam.periodFrames / seam.fps,
      period_frames: seam.periodFrames,
      warmup_periods: seam.warmupPeriods,
      metric: 'max_rgb_channel_delta',
      unit: 'uint8_channel',
      max_channel_delta: seam.maxChannelDelta,
      differing_pixels: seam.differingPixels,
      pixels_over: { delta: 40, count: seam.pixelsOver40 },
      first: {
        path: 'first.png',
        source_frame: seam.firstSourceFrame,
        index: seam.firstIndex,
        time: seam.firstIndex / seam.fps,
        sha256: firstSha256,
      },
      wrap: {
        path: 'wrap.png',
        source_frame: seam.wrapSourceFrame,
        index: seam.wrapIndex,
        time: seam.wrapIndex / seam.fps,
        sha256: wrapSha256,
      },
    };
    mkdirSync(seamDir, { recursive: true });
    writeFileSync(join(seamDir, 'first.png'), seam.firstBytes);
    writeFileSync(join(seamDir, 'wrap.png'), seam.wrapBytes);
    writeFileSync(join(seamDir, 'receipt.json'), rigJsonText(receipt));
  } catch (err) {
    rmSync(seamDir, { recursive: true, force: true });
    throw err;
  }
}

export function runLoopStage(
  frames: string,
  out: string,
  format: LoopFormat,
  log: Log,
  window?: LoopWindow,
  physics?: number,
  captureSeam = false,
): { result: LoopResult; seam: LeadInSeamReading | null } {
  const set = readFrameSet(frames);
  const images = set.frames.map((fr) => fr.image);
  log(`rig-parts loop: ${set.dir} -> ${out}`);
  log(`  ${images.length} frame(s) ${images[0]?.width ?? 0}x${images[0]?.height ?? 0} at ${set.fps} fps (from frames.json), animation ${set.animation ?? '(none)'}`);
  let used = images;
  let seam: LeadInSeamReading | null = null;
  const lastName = set.frames[set.frames.length - 1]?.name ?? '';
  if (window !== undefined) {
    if (set.animation !== LEAD_IN_ANIMATION) {
      throw new PartsError([{ code: 'LOOP_LEAD_IN_IDLE', object: `${set.dir} animation`, detail: `is ${JSON.stringify(set.animation)}; "${LEAD_IN_ANIMATION}" is required` }]);
    }
    const per = (images.length - 1) / (window.periods + 1);
    if (!Number.isInteger(per) || per < 1) {
      throw new PartsError([{ code: 'LOOP_LEAD_IN_IDLE', object: set.dir, detail: `holds ${images.length} frame(s), which is not ${window.periods + 1} whole period(s) and the end frame; the lead-in keeps the last period` }]);
    }
    const start = window.periods * per;
    const end = start + per;
    const firstFrame = set.frames[start];
    const wrapFrame = set.frames[end];
    const jump = maxRgbDiff(firstFrame.image, wrapFrame.image);
    const over40 = pixelsOver(firstFrame.image, wrapFrame.image, 40);
    used = images.slice(start, end);
    const name = (i: number): string => set.frames[i].name.replace('.png', '');
    log(`  lead-in: ${window.periods} period(s) of the idle played ahead, physics running; ${name(start)}–${name(end - 1)} kept (${per} frame(s), the last period); ${name(end)}, one period after ${name(start)}, differs from it by max |d| ${jump.max}, ${over40} px over 40 — the jump at the wrap`);
    if (captureSeam) {
      seam = {
        renderAnimation: set.animation,
        fps: set.fps,
        periodFrames: per,
        warmupPeriods: window.periods,
        maxChannelDelta: jump.max,
        differingPixels: pixelsOver(firstFrame.image, wrapFrame.image, 0),
        pixelsOver40: over40,
        firstBytes: new Uint8Array(readFileSync(join(set.dir, firstFrame.name))),
        firstSourceFrame: firstFrame.name,
        firstIndex: firstFrame.index,
        wrapBytes: new Uint8Array(readFileSync(join(set.dir, wrapFrame.name))),
        wrapSourceFrame: wrapFrame.name,
        wrapIndex: wrapFrame.index,
      };
    }
  } else if (images.length > 1 && sameRgba(images[0].data, images[images.length - 1].data)) {
    used = images.slice(0, -1);
    log(`  ${lastName} equals f0000.png byte for byte, so it is dropped: the loop wraps onto frame 0, and showing it twice would hold that pose for two ticks`);
  } else if (images.length > 1) {
    const last = images[images.length - 1];
    log(`  ${loopJumpLine(lastName, maxRgbDiff(images[0], last).max, pixelsOver(images[0], last, 40), physics)}`);
  }
  const anim: AnimFrame[] = used.map((image) => ({ image, ticks: 1 }));
  log(`  ${anim.length} frame(s) encoded, ${(anim.length / set.fps).toFixed(3)}s per loop, looping forever`);
  try {
    if (format === 'apng') {
      const { bytes, stats } = encodeApng(anim, set.fps);
      writeFileSync(out, bytes);
      log(`  APNG: ${stats.frames} frame(s) after merging identical neighbours, ${stats.overFrames} of ${Math.max(0, stats.frames - 1)} later frame(s) blended OVER with unchanged pixels cleared, lossless`);
      log(`  wrote ${out}: ${stats.bytes} bytes`);
      return { result: { bytes: stats.bytes, error: null }, seam };
    }
    if (format === 'indexed') {
      const { bytes, stats } = encodeIndexedApng(anim, set.fps);
      writeFileSync(out, bytes);
      log(
        `  indexed APNG: ${stats.frames} frame(s) after merging, ${stats.overFrames} of ${Math.max(0, stats.frames - 1)} later frame(s) blended OVER; ${stats.entries} palette entries (1 transparent, ${stats.entries - 1} cut from ${stats.distinct} distinct), ${stats.bitDepth}-bit, ${INDEXED_DEFAULTS.dither ? 'Floyd–Steinberg dithering' : 'no dithering'}, filter ${INDEXED_DEFAULTS.adaptiveFilter ? 'adaptive' : 'None'}`,
      );
      log(`  ${errorText(stats.all)}`);
      log(`  wrote ${out}: ${stats.bytes} bytes`);
      return { result: { bytes: stats.bytes, error: stats.all }, seam };
    }
    const { bytes, stats } = encodeGif(anim, set.fps);
    writeFileSync(out, bytes);
    log(`  GIF: ${stats.frames} frame(s) after merging, ${stats.colours} palette colour(s) cut from ${stats.distinct} distinct, no dithering`);
    log(`  palette error (per channel, of 255): frame 0 max ${stats.frame0.max}, mean ${stats.frame0.mean.toFixed(3)}; all frames max ${stats.all.max}, mean ${stats.all.mean.toFixed(3)}`);
    log(`  wrote ${out}: ${stats.bytes} bytes`);
    return { result: { bytes: stats.bytes, error: stats.all }, seam };
  } catch (err) {
    if (err instanceof EncodeError) throw new PartsError([{ code: 'LOOP_ENCODE', object: out, detail: err.message }]);
    throw err;
  }
}

/**
 * Encode a rigc frame set as a looping APNG, indexed APNG or GIF and write it.
 * An encoder refusal is a PartsError coded `LOOP_ENCODE`, so it prints like
 * every other. `physics` is how many physics constraints the frames' rig holds,
 * when the caller knows it ({@link loopJumpLine}).
 */
export function loopStage(frames: string, out: string, format: LoopFormat, log: Log, window?: LoopWindow, physics?: number): LoopResult {
  return runLoopStage(frames, out, format, log, window, physics).result;
}

/** A palette error as the loop lines print it: R, G, B per channel over every frame, and alpha. */
function errorText(e: PaletteError): string {
  return `palette error (per channel, of 255, all frames): max ${e.max}, mean ${e.mean.toFixed(3)}; alpha max ${e.alphaMax}`;
}
