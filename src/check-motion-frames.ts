import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { unsafeSegmentReason } from './outputpaths.ts';
import { basename, dirname, join, resolve } from 'node:path';
import { cropToSpineY } from './coords.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { readPng } from './raster/png.ts';
import { newFloatImage, type Raster } from './raster/types.ts';
import { type ScaleTranslate, warpAffine } from './raster/warp.ts';
import type { StageBox, Viewport, FrameSet, SeamFigures, JudgementLine, InputFileRecord } from './check.ts';

// ---------------------------------------------------------------------------
// the bars
// ---------------------------------------------------------------------------

/** Seam: mean max-channel |d| over the frame, in levels of 255, at most this. */
export const SEAM_MEAN_BAR = 1.0;
/**
 * Seam: pixels whose max-channel |d| exceeds {@link SEAM_PX_LEVEL}, at most
 * this many **rig** pixels — the frame count divided by s², s the frame scale
 * the setup-pose still renders at (issue #216). The frame holds s² pixels per
 * rig pixel, so a stack that parts from the render over a fixed area of the
 * rig reads s² times as many frame pixels: on the public sample a part moved
 * 2 rig px read 400, 891 and 1,560 frame px over 40 at s = 1.0, 1.5 and 2.0,
 * and 400, 396 and 390 divided by s²; the uncut sample 3, 3 and 7 frame px
 * [measured for issue #216, a scratch run, not tracked]. At s = 1 the bar is
 * the reference's frame count.
 */
export const SEAM_PX_BAR = 50;
export const SEAM_PX_LEVEL = 40;
/** Seam: the second, reported-only level. */
export const SEAM_PX_LEVEL_HIGH = 80;
/** The throwaway setup-pose animation: one key at 0 and one at this time, rendered at this rate. */
export const STILL_DURATION = 0.1;
/** The geometry export's file name inside a frame set directory, and the format tag it carries. */
export const GEOMETRY_FILE = 'geometry.json';
export const GEOMETRY_SPEC = 'rigc-geometry/1';

export const PLACEMENT_BONE_NAME = 'placement';

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function readJson(path: string, problems: Problem[]): Record<string, unknown> | null {
  if (!existsSync(path)) {
    problems.push({ code: 'CHECK_INPUT_PRESENT', object: path, detail: 'no such file; the rig directory holds rig.json, motion.json, parts.json and parts/' });
    return null;
  }
  try {
    const v: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (isRecord(v)) return v;
    problems.push({ code: 'CHECK_INPUT_IS_JSON', object: path, detail: `holds ${JSON.stringify(v)?.slice(0, 40)}; an object is required` });
  } catch (err) {
    problems.push({ code: 'CHECK_INPUT_IS_JSON', object: path, detail: `does not parse as JSON: ${(err as Error).message}` });
  }
  return null;
}

export function sidecarProblem(object: string, detail: string): never {
  refuseIfAny([{ code: 'FRAMES_SIDECAR', object, detail }]);
  throw new Error('unreachable');
}

/** Read and validate a complete retained sibling scope without touching outputs. */
export function retainedCheckRenderPlan(source: string) {
  const index = join(source, 'frames.json');
  const bytes = readFileSync(index, 'utf8');
  const raw: unknown = JSON.parse(bytes);
  if (!isRecord(raw) || !Array.isArray(raw.sets)) return sidecarProblem(index, 'requires a frames.json sets array to retain a render');
  // Issue #1367: rig-c's render names each frame-set folder (rig-c/core#1744)
  // and records it under sets[].dir. That value is copied as it is, never
  // rebuilt from the animation's name; it is joined under the output only once
  // it is one safe path segment, and two that one case-insensitive
  // filesystem would make one folder are refused before anything is copied.
  const problems: Problem[] = [];
  const folded = new Map<string, { at: number; dir: string }>();
  const dirs = raw.sets.map((set: unknown, i: number): string => {
    const which = `${index} sets[${i}]` + (isRecord(set) && typeof set.animation === 'string' ? ` (animation ${JSON.stringify(set.animation)})` : '');
    if (!isRecord(set)) {
      problems.push({ code: 'FRAMES_SIDECAR', object: which, detail: 'is not an object; a set record with a "dir" is required to retain a render' });
      return '';
    }
    const why = unsafeSegmentReason(set.dir);
    if (why !== null) {
      problems.push({ code: 'FRAMES_SIDECAR', object: which, detail: `"dir" ${set.dir === undefined ? '' : JSON.stringify(set.dir) + ' '}${why}; one path segment of [A-Za-z0-9_@+.~-], not ending in ".", not a Windows device name and at most 255 characters is required to retain a render, as rigc render records it from rig-c/core#1744 on — Parts copies "dir" as it is and maps nothing` });
      return '';
    }
    const dir = set.dir as string;
    const previous = folded.get(dir.toLowerCase());
    if (previous !== undefined) {
      problems.push({ code: 'FRAMES_SIDECAR', object: which, detail: `"dir" ${JSON.stringify(dir)} and sets[${previous.at}] "dir" ${JSON.stringify(previous.dir)} are one folder ${JSON.stringify(dir.toLowerCase())} on a case-insensitive filesystem; distinct case-folded set directories are required to retain a render` });
    } else folded.set(dir.toLowerCase(), { at: i, dir });
    return dir;
  });
  refuseIfAny(problems);
  return { bytes, dirs };
}

/** Copy a retained render: each set's folder and `frames.json` as rigc wrote them (issue #1367). */
export function retainCheckRender(source: string, target: string): void {
  const { bytes, dirs } = retainedCheckRenderPlan(source);
  mkdirSync(target, { recursive: true });
  // Root sidecars and set-local filenames are fixed renderer protocol names.
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (entry.isFile() && entry.name !== 'frames.json') copyFileSync(join(source, entry.name), join(target, entry.name));
  }
  for (const dir of dirs) cpSync(join(source, dir), join(target, dir), { recursive: true });
  writeFileSync(join(target, 'frames.json'), bytes);
}

/**
 * A frame set as `rigc render` wrote it: either the `--out` directory
 * (`frames.json` plus one set directory) or a set directory whose parent holds
 * `frames.json`. Every figure is read off the sidecar; none is assumed.
 */
export function readFrameSet(path: string): FrameSet {
  const dir = resolve(path);
  let sidecarPath: string;
  let setName: string | null;
  if (existsSync(join(dir, 'frames.json'))) {
    sidecarPath = join(dir, 'frames.json');
    setName = null;
  } else if (existsSync(join(dirname(dir), 'frames.json'))) {
    sidecarPath = join(dirname(dir), 'frames.json');
    setName = basename(dir);
  } else {
    return sidecarProblem(dir, `neither ${join(dir, 'frames.json')} nor ${join(dirname(dir), 'frames.json')} exists; the fps and the frame count are read from the frames.json \`rigc render\` writes`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(sidecarPath, 'utf8'));
  } catch (err) {
    return sidecarProblem(sidecarPath, `does not parse as JSON: ${(err as Error).message}`);
  }
  if (!isRecord(raw) || !Array.isArray(raw.sets) || !isRecord(raw.viewport) || !Array.isArray(raw.background)) {
    return sidecarProblem(sidecarPath, 'lacks "sets", "viewport" or "background"; a rigc-frames/1 sidecar carries all three');
  }
  const sets = raw.sets.filter(isRecord);
  let set: Record<string, unknown> | undefined;
  if (setName === null) {
    if (sets.length !== 1) return sidecarProblem(sidecarPath, `holds ${sets.length} set(s) [${sets.map((s) => String(s.dir)).join(', ')}]; name one set directory when there is not exactly one`);
    set = sets[0];
  } else {
    set = sets.find((s) => s.dir === setName);
    if (set === undefined) return sidecarProblem(sidecarPath, `has no set "${setName}"; it has [${sets.map((s) => String(s.dir)).join(', ')}]`);
  }
  const num = (o: Record<string, unknown>, k: string, at: string): number => {
    const v = o[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return sidecarProblem(sidecarPath, `${at} field "${k}" is ${JSON.stringify(v)}; a number is required`);
    return v;
  };
  const vpRaw = raw.viewport;
  const viewport: Viewport = {
    x: num(vpRaw, 'x', 'viewport'),
    y: num(vpRaw, 'y', 'viewport'),
    width: num(vpRaw, 'width', 'viewport'),
    height: num(vpRaw, 'height', 'viewport'),
    scale: num(vpRaw, 'scale', 'viewport'),
    pixelWidth: num(vpRaw, 'pixelWidth', 'viewport'),
    pixelHeight: num(vpRaw, 'pixelHeight', 'viewport'),
  };
  const bg = raw.background;
  if (bg.length !== 4 || !bg.every((v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 255)) {
    return sidecarProblem(sidecarPath, `"background" is ${JSON.stringify(bg)}; four 8-bit channels are required`);
  }
  const setDir = join(dirname(sidecarPath), String(set.dir));
  if (!existsSync(setDir)) return sidecarProblem(setDir, 'does not exist; frames.json names it');
  const frames = readdirSync(setDir)
    .map((name) => ({ name, m: /^f(\d+)\.png$/.exec(name) }))
    .filter((e) => e.m !== null)
    .map((e) => ({ name: e.name, index: Number((e.m as RegExpExecArray)[1]) }))
    .sort((a, b) => a.index - b.index)
    .map((e) => ({ ...e, image: readPng(join(setDir, e.name)) }));
  const written = num(set, 'written', `set "${String(set.dir)}"`);
  if (frames.length !== written) return sidecarProblem(setDir, `holds ${frames.length} f*.png frame(s); frames.json says ${written} were written`);
  return {
    dir: setDir,
    animation: typeof set.animation === 'string' ? set.animation : null,
    fps: num(set, 'fps', `set "${String(set.dir)}"`),
    sampled: num(set, 'sampled', `set "${String(set.dir)}"`),
    written,
    stride: num(set, 'stride', `set "${String(set.dir)}"`),
    duration: num(set, 'duration', `set "${String(set.dir)}"`),
    background: bg as [number, number, number, number],
    viewport,
    frames,
  };
}

/**
 * The map from rig (crop) pixel indices to frame pixel indices that the seam
 * and the source line warp by: frame = (sx u + tx, sy v + ty).
 *
 * Crop pixel (u, v) covers world x from stage.x + u to stage.x + u + 1 (y
 * through `cropToSpineY`, the one door), and world (wx, wy) is the frame's
 * continuous position ((wx - vp.x) s, (vp.y + vp.height - wy) s). rig-c's
 * renderer samples at pixel centres (`x + 0.5`), and cv2's `warpAffine` (which
 * `src/raster/warp.ts` reproduces) maps index to index with no half-pixel
 * offset, so the centre of crop pixel u, at continuous u + 0.5, lands at frame
 * index s (u + 0.5) + t - 0.5 = s u + t + 0.5 (s - 1) (issue #209). Measured
 * through rig-c's own `render`: a one-pixel column and row on a rig rendered
 * at s = 1.0069, 1.3889, 1.5046 and 2.0023 sit within 0.042 frame px of this
 * map on both axes and 0.499 px off the map without the 0.5 (s - 1) term at
 * s = 2.0023 [measured for issue #209, a scratch rig, not tracked]. At s = 1
 * the term is 0 and the map is the reference's.
 *
 * The reference hands cv2 the matrix as float32 (`np.float32([[...]])`), and
 * that quantisation moves a sample row across a 1/32-pixel step: in float64 one
 * row of one rig's 1216-row frame (C1 in ORACLE_check.md) sampled differently
 * and the unrounded mean drifted 3.1e-4. The map is rounded to float32 the same
 * way. ⚠️ The reference has no centre term, so from issue #209 this map
 * mirrors the reference — and ORACLE_check.md's figures are matched — at
 * s = 1 only; above or below it the reference laid the composite 0.5 (s - 1)
 * frame px off the render on each axis.
 *
 * `centres` false drops the term: the reference's map, kept so the `check`
 * suite can plant it (issue #209). Every caller in `src/` leaves it true.
 */
export function rigToFrameMap(stage: StageBox, rigH: number, vp: Viewport, centres = true): ScaleTranslate {
  const s = vp.scale;
  const f = Math.fround;
  const c = centres ? 0.5 * (s - 1) : 0;
  return { sx: f(s), sy: f(s), tx: f((stage.x - vp.x) * s + c), ty: f((vp.y + vp.height - (stage.y + cropToSpineY(0, rigH))) * s + c) };
}

/**
 * The seam figures: the setup-pose frame vs the flat composite carried onto the
 * frame's pixel grid.
 *
 * The map is {@link rigToFrameMap}: a scale by s and a translate, from rig
 * pixel indices to frame pixel indices, centre to centre. It is warped with
 * `src/raster/warp.ts` (cv2's bilinear `warpAffine`, which is also what the
 * reference's `INTER_AREA` flag gets from cv2 — see that file) in float32.
 * cv2's `borderValue` is the background; this warp's border is 0, so the
 * composite is warped as `(pixel - background)` and the background added back,
 * which is the same linear sum. The per-pixel figure is the largest channel
 * |d|, as in the reference.
 *
 * `map` is for the controls alone (the `check` suite plants the map without
 * the centre term, issue #209); every caller in `src/` leaves it to the default.
 *
 * `scene` (issue #242; `parts.json`'s `scene` block): the painting is a scene,
 * and a figure cut by its frame has an edge there that no part meets. A frame
 * pixel whose bilinear sample of the composite reads the painting's outermost
 * row or column, or past it — its two-by-two footprint, `floor(u)` and
 * `floor(u) + 1` with `u = (x - tx) / sx`, reaching column 0 or `W - 1` or
 * beyond, and the same for rows — is on the painting's border, and is not
 * counted: not in the mean, not over either level. How many such pixels there
 * were, and how many of them were over {@link SEAM_PX_LEVEL}, is returned
 * (`border`) for the line to say.
 */
export function seamFigures(
  composite: Raster,
  frame: Raster,
  stage: StageBox,
  vp: Viewport,
  background: readonly [number, number, number, number],
  map: ScaleTranslate = rigToFrameMap(stage, composite.height, vp),
  scene = false,
  effect?: Uint8Array,
  sourceGrid = false,
  observe?: (pixel: number, map: ScaleTranslate) => void,
): SeamFigures {
  const [W, H] = [composite.width, composite.height];
  const src = newFloatImage(W, H, 3);
  for (let p = 0; p < W * H; p++) for (let c = 0; c < 3; c++) src.data[p * 3 + c] = composite.data[p * 4 + c] - background[c];
  const warped = warpAffine(src, map, vp.pixelWidth, vp.pixelHeight, 'bilinear');
  if (frame.width !== vp.pixelWidth || frame.height !== vp.pixelHeight) {
    refuseIfAny([{ code: 'CHECK_SEAM_FRAME_SIZE', object: 'the setup-pose frame', detail: `is ${frame.width}x${frame.height}; frames.json's viewport is ${vp.pixelWidth}x${vp.pixelHeight}` }]);
  }
  let sum = 0;
  let over40 = 0;
  let over80 = 0;
  let borderPx = 0;
  let borderOver40 = 0;
  const counted: number[] = [];
  const countedDiff: number[] = [];
  const n = vp.pixelWidth * vp.pixelHeight;
  if (effect !== undefined && effect.length !== n) refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the effect mask', detail: 'does not have the source grid size' }]);
  // Issue #242: on a scene, the frame columns and rows whose composite sample reaches the painting's border.
  const onEdge = (i: number, t: number, s: number, size: number): boolean => {
    const k = Math.floor((i - t) / s);
    return k <= 0 || k + 1 >= size - 1;
  };
  // Original authored border, evaluated on its own cells, not on union padding.
  let authoredA = W * H;
  if (sourceGrid) {
    if (vp.scale !== 1 || ![map.tx, map.ty].every(x => Number.isSafeInteger(x) && Math.fround(x) === x))
      refuseIfAny([{ code: 'CHECK_SEAM_DOMAIN', object: 'the source-grid sample map', detail: 'requires exact integer offsets at scale 1' }]);
    if (scene) {
      authoredA = 0;
      for (let v = 0; v < H; v++) for (let u = 0; u < W; u++)
        if (!onEdge(u, 0, 1, W) && !onEdge(v, 0, 1, H)) authoredA++;
    }
  }
  const edgeCol = scene ? Array.from({ length: vp.pixelWidth }, (_, x) => onEdge(x, map.tx, map.sx, W)) : null;
  const edgeRow = scene ? Array.from({ length: vp.pixelHeight }, (_, y) => onEdge(y, map.ty, map.sy, H)) : null;
  for (let p = 0; p < n; p++) {
    const u = p % vp.pixelWidth - map.tx, v = Math.floor(p / vp.pixelWidth) - map.ty;
    const excluded = sourceGrid && scene
      ? u < 0 || v < 0 || u >= W || v >= H || onEdge(u, 0, 1, W) || onEdge(v, 0, 1, H)
      : edgeCol !== null && edgeRow !== null && (edgeCol[p % vp.pixelWidth] || edgeRow[Math.floor(p / vp.pixelWidth)]);
    if (!excluded && (effect === undefined || effect[p] !== 0)) observe?.(p, map);
    let m = 0;
    for (let c = 0; c < 3; c++) {
      const w = Math.fround(warped.data[p * 3 + c] + background[c]);
      const d = Math.abs(w - frame.data[p * 4 + c]);
      if (d > m) m = d;
    }
    if (excluded) {
      borderPx++;
      if (m > SEAM_PX_LEVEL) borderOver40++;
      continue;
    }
    if (effect !== undefined && effect[p] === 0) continue;
    sum += m;
    if (m > SEAM_PX_LEVEL) {
      over40++;
      counted.push(p);
      countedDiff.push(m);
    }
    if (m > SEAM_PX_LEVEL_HIGH) over80++;
  }
  const denominator = sourceGrid ? authoredA : n - borderPx;
  if (denominator <= 0) refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the seam mean denominator', detail: 'has no source cells after the declared scene-border exclusion' }]);
  return { ...(sourceGrid ? { denominator } : {}), mean: sum / denominator, over40, over80, border: scene ? { framePx: borderPx, over40: borderOver40 } : null, counted, countedDiff, map };
}

/** Python's `round(x, 3)` for the figures written: to three places, on the value's exact decimal expansion. */
export function round3(x: number): number {
  return Number(x.toFixed(3));
}

/** Python's `round(x, 6)` for the frame scale written: to six places, on the value's exact decimal expansion. */
export function round6(x: number): number {
  return Number(x.toFixed(6));
}

/** The seam's count in rig pixels (issue #216): the frame pixels over {@link SEAM_PX_LEVEL} divided by the square of the frame scale. */
export function seamRigPx(over40: number, scale: number): number {
  return over40 / (scale * scale);
}

/** {@link seamRigPx} as the console and the refusal print it, to two places. */
export function seamRigPxText(over40: number, scale: number): string {
  return seamRigPx(over40, scale).toFixed(2);
}

/**
 * The seam bar, on the figures as check.json writes them: the mean (rounded
 * to three places) over {@link SEAM_MEAN_BAR}, or more than
 * {@link SEAM_PX_BAR} rig pixels over {@link SEAM_PX_LEVEL} — the frame count
 * over the square of the written frame scale (issue #216).
 */
export function seamFails(mean: number, over40: number, scale: number): boolean {
  return mean > SEAM_MEAN_BAR || seamRigPx(over40, scale) > SEAM_PX_BAR;
}

/** The {@link InputFileRecord} of `bytes`, recorded as `recorded`: the one place a record's digest is taken. */
export function inputFileRecord(bytes: Uint8Array, recorded: string): InputFileRecord {
  return { path: recorded, sha256: createHash('sha256').update(bytes).digest('hex') };
}

export function skip(reason: string): Extract<JudgementLine, { status: 'SKIP' }> {
  return { status: 'SKIP', reason };
}
