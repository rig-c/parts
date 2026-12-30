/** Motion readers and the shared frame, geometry and seam helpers they use. */
import { checkRow, checkSlotRow } from './checkrow.ts';
import { jointContactReading, type JointContactReading } from './jointcontact.ts';
import { createHash } from 'node:crypto';
import type { Candidate, Piece } from '@rig-c/core/render-shared';
import { fillHoles } from './raster/morph.ts';
import { closeSync, copyFileSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { unsafeSegmentReason } from './outputpaths.ts';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { type BoneTransform, computeExactFrameTransforms, cropToSpineY, normaliseDegrees, toBoneLocal } from './coords.ts';
import { capBox, inDisc } from './limbs.ts';
import type { MotionSeamDeclaration } from './motionseams.ts';
import { seamPoseFrame, seamStaticRange, type SeamPoseAtWorst } from './motionseampose.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { GeometryPose, MeshRest, BoneTrack, BoneWorld, StretchAt } from './instruments.ts';
import type { LimbRecord, PartRecord, PartsFile } from './parts.ts';
import { TURN_BONE, turnConstraintName, turnTwin } from './turn.ts';
import type { Point } from './config.ts';
import { influences, meshLimits, type Segment, type Influence, type InfluenceLimits } from './weights.ts';
import type { MayFold, PosedAttachment } from './requirements.ts';
import { RIG_BONE_INHERIT, type RigSpec as RigcRigSpec } from '@rig-c/core/rig';
import { expandStops } from '@rig-c/core/stop';
import { ART_ALPHA } from './mesh.ts';
import { alphaComposite } from './raster/composite.ts';
import { readPng } from './raster/png.ts';
import { newFloatImage, newRaster, type Raster } from './raster/types.ts';
import type { BaseTag } from './tags.ts';
import { type ScaleTranslate, warpAffine } from './raster/warp.ts';
import { edgeLength } from './length.ts';
import type { StageBox, Viewport, FrameSet, LoopPhysics, SeamFigures, JudgementLine, InputFileRecord, IdleGeometry, WeightStepContext } from './check.ts';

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
function retainedCheckRenderPlan(source: string) {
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

/**
 * The bar over every animation, the idle included (issues #320, #333): no mesh
 * triangle turned over against the setup pose on any frame, on rig-c's own
 * reading —
 * `rigc render --folds`, one run over every animation the build holds — and
 * not a reading of this package's. A fold the art means is declared in the
 * requirements file's `may_fold`, by slot and animation with its why, and is
 * named and not held to the bar.
 *
 * ⭐ **Judged with physics on, and read again with the physics constraints left
 * out** (issue #363; before it, only the latter, from the same build as the loop,
 * {@link withoutPhysics}). rig-c's render steps physics by 1/fps
 * from frame 0, so a fold a physics constraint makes is the sampling rate's:
 * on the public `scarf` example `hop` folds `bottomwear` (3 of 308 triangles,
 * frames 7-8) at 12 fps, and at none of 10, 15, 24, 30, 36, 48 and 60 fps;
 * `hair_front` at 6 fps; and nothing at 6, 12 or 24 fps with its 30 physics
 * constraints left out [measured for issue #320, rigc 2.47.1, a scratch run,
 * not tracked]. The keys and weights fold at every rate or at none that the
 * sampling resolves; the rate a consumer steps physics at is the scene's.
 *
 * The idle is read like any other animation (issue #333): `TEXTURE_STRETCH`
 * reads how far the idle's triangles stretch, and a triangle that turns inside
 * out is this bar's. Written whenever the motion holds an animation, so a rig
 * of the idle alone writes it too; on the public examples and the trailer no
 * idle folds, keys only [measured for issue #333, rigc 2.47.1, a scratch run,
 * not tracked].
 */
export const FOLD_LINE = 'ANIMATIONS_DO_NOT_FOLD';

/**
 * The bar over every animation, the idle included, for a `footwear` part that
 * rides a bone hanging from another (issue #348): while a bone above the
 * part's bone is turned, the part's drawing stays within
 * {@link LEVEL_BAR_DEGREES} of its setup pose.
 *
 * ⭐ **What the rig declares, and nothing else.** The feet are the parts
 * parts.json says come from a See-through `footwear` layer (the feet
 * `BREATH_VISIBLE` and `STILL_REGIONS_DARK` read); each one's bone is the bone
 * rig.json's slot of the same name sits on, and "the shin" is whatever bone
 * that bone hangs from, read off rig.json's `parent` — nothing here knows a
 * foot or a shin by name. A part on a bone with no parent (`root`, as on every
 * public example) hangs from nothing, so it is not read; a rig with no such
 * part, or no animation, writes no line, and its check.json keeps the keys it
 * always had.
 *
 * - **Posed**: a frame on which some bone above the part's bone — its parent,
 *   or any bone over that up to the root — has a world rotation other than
 *   its setup pose's, read off the `geometry.json` rig-c's render writes. The
 *   nearest such bone is named, with its turn. No threshold: a frame is posed
 *   or it is not.
 * - **The sole's angle**: the part's drawing has no sole a program can find,
 *   so what is held is the drawing itself — the turn of the least-squares
 *   rotation carrying its setup-pose vertices onto the frame's, both centred,
 *   from the same `geometry.json` ({@link drawingTurn}). For a region, its four
 *   corners turn rigidly with its bone and this is the bone's turn exactly;
 *   for a mesh it is the best rotation the skinned vertices admit. Level is
 *   the setup pose, the painting's own: the check cannot see where the sole is
 *   drawn, and the setup pose is the art as painted.
 * - **The bar** is {@link LEVEL_BAR_DEGREES}, HQ's line — not a figure measured
 *   here, and stated as HQ's wherever it is printed.
 *
 * Read off the fold render ({@link FOLD_LINE}), which then also writes
 * `--geometry`: the same build, with its physics constraints left out, at the
 * same rate. A part no frame poses says SKIP in its row; a line every row of
 * which says SKIP says SKIP and is not counted as measured.
 */
export const LEVEL_LINE = 'FEET_STAY_LEVEL';

/** Issue #349: every limb part rides its one bone ({@link limbLine}). */
export const LIMB_LINE = 'LIMB_ONE_BONE';

/**
 * `SEAM_OVER_RANGE` (issue #360, item 13): the seam bar read with each limb
 * joint bent, not only at rest. Every lower segment `parts.json` records with
 * a `range` — its config segment's, `[min, max]` degrees from rest — is posed
 * at `min`, at the middle `(min + max) / 2` and at `max`, each angle once in
 * that order ({@link sweepAngles}), by a `rotate` key on its bone (rigc's
 * sense: counter-clockwise on screen), one joint per animation, on a throwaway
 * copy of the rig with its physics constraints left out.
 *
 * - **What is compared.** At each pose, two renders of one build on one grid:
 *   the copy as it is, and the copy with the joint's own art drawn under the
 *   limb ({@link sweepUnderlay}) — the limb's parts composited at rest,
 *   inside the cap's disc (`limb.cap.at` and `radius`), one pixel in from
 *   every edge of what is opaque there — as a region on the bone the joint's
 *   bone hangs from, so it does not turn, in a slot just before the limb's
 *   first. Where the bent limb still covers the disc the two are the same
 *   picture; where the bend uncovers it, the second shows the joint's art and
 *   the first what lies behind the limb. At rest the limb's parts cover every
 *   one of those pixels opaquely, and the one-pixel margin is the reach of a
 *   bilinear sample, so the underlay never half-shows at an edge the limb
 *   draws.
 * - **The bar is the rest-pose seam's, unchanged.** {@link seamFigures} on the
 *   pair — the second render as the reference, on the first's own grid, so the
 *   map is the identity — and {@link seamFails}: mean |d| at most
 *   {@link SEAM_MEAN_BAR}, at most {@link SEAM_PX_BAR} rig px over
 *   {@link SEAM_PX_LEVEL}, the count divided by the frame scale squared. No
 *   threshold is new.
 * - **A disc cap is held to its promise** (issue #360, unit B). A joint whose
 *   cap record says `shape: "disc"` (`cap_shape: "disc"` in the config) is
 *   also a FAIL at a pose where any frame pixel of the comparison is over
 *   {@link SEAM_PX_LEVEL}: the disc is the cap's whole claim, so one uncovered
 *   pixel of it is one too many. The level is the seam's; the count's bar is
 *   the card's ("the joint disc holds no background pixel"), not a figure
 *   measured here. Its row says `shape: "disc"`.
 * - **So is a ball** (issue #598). A joint whose cap record says
 *   `shape: "ball"` (`cap_shape: "ball"`, issue #579) is held to the same
 *   rule over the same comparison, and its row says `shape: "ball"`. The
 *   comparison already reads the whole disc — the underlay is the limb's art
 *   at rest inside the disc on both sides of the joint line — and the whole
 *   disc is what a ball writes (its lower half into the lower piece), so the
 *   rule reads both halves: a ball whose lower half the art does not give
 *   shows it at a bend. No row of a rig without `"disc"` or `"ball"` changes.
 * - **Opt-in by construction.** Written only when `parts.json` holds a limb
 *   record with a `range`; a rig without one renders nothing more and writes
 *   what it wrote.
 */
export const SWEEP_LINE = 'SEAM_OVER_RANGE';

/** HQ's line (rig-c/parts#347 ruling 4, issue #348): the sole within ±10 degrees of level while the shin is posed. Not measured here. */
export const LEVEL_BAR_DEGREES = 10;

/** Where the bar comes from, as the line and check.json state it. */
export const LEVEL_BAR_SOURCE = "HQ's line (rig-c/parts#347 ruling 4), not a figure measured here";

/**
 * The bar on a sleeve whose mesh is weighted to a bone off its chain (issue
 * #347). The chain's first link is turned through {@link STRESS_TURNS} on a
 * throwaway copy of the rig; rigc poses each turn and writes its
 * `geometry.json`; the part's worst edge, max(ratio, 1/ratio) against the
 * setup pose ({@link stretchFigures}, the quantity `TEXTURE_STRETCH` reads),
 * must read {@link STRESS_RIGID} at {@link STRESS_PLACES} places. A part
 * weighted to its chain alone turns rigidly with the link, so it reads exactly
 * that; a vertex weighted to a bone the turn does not move is pulled between
 * the two, and the line names that bone — the segment on it in the config's
 * `meshes.<part>.segments`.
 *
 * - **The bar is the rigid reading, not a margin.** Measured for issue #347
 *   (rigc 2.47.1, scratch runs, not tracked): the `handwear_*` parts of
 *   `demo` and of the exam-01 test rig, their chest segment dropped, read
 *   1.0000038 to 1.0000090 over the three turns of each sleeve — float32 bone
 *   arithmetic — and 1.0000 at four places; with the segment, 2.41 to 1498.
 * - **The turns are interim** (issue #347, HQ's ruling 1): ±90° and 180° on
 *   the first link, the card's arm raised, arm across and arm behind the head,
 *   until a config block names each limb and its joint's declared range — the
 *   stress check then poses each limb at its range's ends.
 * - **Which parts: those from a See-through `handwear` layer**
 *   ({@link STRESS_TAGS}) whose weights ride exactly one chain the idle keys
 *   ({@link chainsCarrying}). A part riding two chains (one mesh for both
 *   sleeves) stretches between them by construction when one turns, and is
 *   listed as not read with that reason. The scope is the tag and not every
 *   one-chain part: `reference-demo`'s `hairpin` rides its tassel's chain and
 *   the pin's bone, a pendant the idle swings a few degrees, and reads 23.7
 *   with its tassel turned 180° (issue #347, scratch run) — a figure for the
 *   limbs block to scope, not a defect this line was asked to name.
 */
export const STRESS_LINE = 'STRESS_OFF_CHAIN';

/**
 * `SEAM_OVER_MOTION` (issue #493): every declared neighbour pair read in every
 * animation `motion.json` holds, the idle included, by rig-c's seam reading
 * (`rigc render --seam`, rig-c 2.60.0). Existing internal-joint and explicit-seam pairs remain **warnings, never bars**. Proven body-root pairs are the exception (issue #686): an active-reading tear fails a counted bar. The
 * owner's ruling (2026-10-18): a seam opening in motion may be intentional, so
 * the line names the pair, the animation, the frames and the cells, and moves
 * neither the exit status nor `check: PASS` for those existing pairs; the summary counts their warnings apart from the bars.
 *
 * The pairs are the ones the inputs declare and nothing else: each limb's
 * consecutive segments in `parts.json` (`config.limbs`, the upper and the
 * segment below each joint) and, under `--requirements`, each `seam`
 * requirement's part and neighbour, then proven body-to-segment-zero pairs resolved from hierarchy, slots and provenance. None declared, the line is a SKIP naming
 * why, never a pass, and `check.json` carries no key for it.
 *
 * **The floor** ({@link openingOverFloor}): a frame's gap or ghost is reported
 * when it holds more cells than its box is long — when it is thicker than one
 * cell. rigc counts a cell drawn when the renderer paints its centre at half
 * opacity or more, so a boundary that moves by less than a cell flips the
 * cells along it in or out: a line of cells one deep, scattered or joined,
 * holds at most as many cells as its box's longer side. A hole of any area
 * holds more. The rule types no number; it is read off rigc's own cell and
 * box, and measured, not chosen: on `examples/wind`'s idle rigc names 43
 * openings over its six limb pairs (28 and 15 frames of the two elbows, 1 to
 * 5 cells, boxes up to 17 cells long) and every one is one cell thick; on
 * rig-c's `gallery/walk` its 13 joint cracks of 1 to 3 cells are too; the
 * ghost rig-c's own reading names on a skirt swung clear of a leg (1564 cells
 * in a box 92 long) is far over it.
 */
export const MOTION_SEAM_LINE = 'SEAM_OVER_MOTION';

// ---------------------------------------------------------------------------
// every animation, the idle included, read for folds (issues #320, #333)
// ---------------------------------------------------------------------------

/**
 * The fold render's `--max`, rigc's smallest: `--folds` reads posed vertices
 * in world units, which the frame size does not change (rig-c AUTHORING §8.3),
 * so the frames are drawn as small as rigc draws them and thrown away. On
 * `scarf` the `hop` folds.json was byte-identical at `--max` 16 and 640
 * [measured for issue #320, a scratch run].
 */
export const FOLD_RENDER_MAX = 16;

/** The fold render, under `--out`; removed before the stage returns. */
export const FOLD_SCRATCH = '_folds';

/** One side of a mesh's fold reading (with physics on or off): rigc's figures and its printed line. */
export interface FoldSide {
  /** How many frames show a folded triangle. */
  frames: number;
  /** The frame with the most, the earliest on a tie (rigc's `worst`). */
  worst_frame: number;
  /** How many triangles are folded on that frame. */
  worst_triangles: number;
  /** rigc's printed line for the mesh, verbatim (`rigc render --folds`). */
  line: string;
}

/** One mesh that folds in one animation: rigc's figures, with physics on and off side by side, its physics constraints when only physics folds it, the declaration that takes it if any, and rigc's own line. */
export interface FoldRow {
  animation: string;
  slot: string;
  attachment: string;
  /** How many frames show a folded triangle (the active reading, physics on when the rig has physics). */
  frames: number;
  /** The frame with the most, the earliest on a tie (rigc's `worst`). */
  worst_frame: number;
  /** How many triangles are folded on that frame. */
  worst_triangles: number;
  /** How many triangles the mesh has. */
  triangles: number;
  /** The reading with physics on, or null when the mesh folds only with physics off. */
  physics_on: FoldSide | null;
  /** The reading with physics off, or null when that side found no fold or skipped this animation. */
  physics_off: FoldSide | null;
  /** When physics on found a fold and physics off measured none, the physics constraints on the mesh's bones (`<name> on <bone>`); empty otherwise. */
  physics_constraints: string[];
  /** The `may_fold` entry's why when the requirements file declares this slot and animation; null when nothing does. */
  declared: string | null;
  /** rigc's printed line for the mesh, verbatim (`rigc render --folds`). */
  line: string;
}

/** `check.json`'s `ANIMATIONS_DO_NOT_FOLD`: written whenever the motion holds an animation, the idle included. */
export interface FoldsLine {
  status: 'PASS' | 'FAIL';
  /** Every animation read on the original build, the idle included, in motion.json's order. */
  animations: string[];
  fps: number;
  /** How many physics constraints the rig declares ({@link withoutPhysics}) — stepped in `physics_on` and left out in `physics_off`; 0 when the rig has none. */
  physics_left_out: number;
  /** Animations omitted from the keyed build when stripping physics removed their last timeline. */
  physics_off_skipped?: string[];
  /** Every mesh that folds in an animation read, in that animation's order and rigc's mesh order. */
  folding: FoldRow[];
  /** The rows no `may_fold` entry takes: the bar's figure. */
  folding_undeclared: number;
  /** The `may_fold` entries no row matches, each a FAIL — an exception that excepts nothing. */
  declared_not_folding: Array<{ slot: string; animation: string }>;
  /** The bar: undeclared folds, at most this many. */
  bar: number;
}

/** One folding mesh as the reading states it. */
export interface FoldingMesh {
  slot: string;
  attachment: string;
  triangleCount: number;
  frames: number;
  worstFrame: number;
  worstTriangles: number;
  /** The worst frame's folded triangles, by index into the mesh's triangle table, as rigc lists them (issue #567). */
  worstTriangleList: number[];
  line: string;
}

/** The marker rigc prints before each fold line (`rigc render --folds`). */
const FOLD_PRINTED = /^\s*\.\.\s+folds\s+(.*)$/;

/**
 * The folding meshes of each named animation, read off a `rigc render
 * --folds` run over every animation: `frames.json` names each set's
 * directory, each `folds.json` (`rigc-folds/1`) its meshes, and each folding
 * mesh's line is the one rigc printed for it. Refuses (`CHECK_FOLDS_READ`),
 * every problem at once, a set or file that is missing, a file that is not
 * the animation's or not at the rate asked, a field of the wrong shape, and a
 * folding mesh rigc printed no line for.
 */
export function readFoldSets(dir: string, named: readonly string[], fps: number, printed: string): Map<string, FoldingMesh[]> {
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => {
    problems.push({ code: 'CHECK_FOLDS_READ', object, detail });
  };
  const lines = printed.split('\n').map((l) => FOLD_PRINTED.exec(l)?.[1]).filter((l): l is string => l !== undefined);
  const out = new Map<string, FoldingMesh[]>();
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  for (const name of named) {
    const set = sets.find((x) => x.animation === name);
    if (set === undefined || typeof set.dir !== 'string') {
      bad(join(dir, 'frames.json'), `names no frame set for animation ${JSON.stringify(name)}; \`rigc render --folds\` over the build writes one per animation`);
      continue;
    }
    const path = join(dir, set.dir, 'folds.json');
    const file = readJson(path, problems);
    if (file === null) continue;
    if (file.spec !== 'rigc-folds/1') bad(path, `spec is ${JSON.stringify(file.spec)}; "rigc-folds/1" is required`);
    if (file.animation !== name) bad(path, `animation is ${JSON.stringify(file.animation)}; ${JSON.stringify(name)} is required`);
    if (file.fps !== fps) bad(path, `fps is ${JSON.stringify(file.fps)}; ${fps}, the rate asked for, is required`);
    if (!Array.isArray(file.meshes)) {
      bad(path, `meshes is ${JSON.stringify(file.meshes)?.slice(0, 40)}; an array is required`);
      continue;
    }
    const rows: FoldingMesh[] = [];
    file.meshes.forEach((m, i) => {
      const at = `${path} meshes[${i}]`;
      if (!isRecord(m) || typeof m.slot !== 'string' || typeof m.attachment !== 'string' || typeof m.triangleCount !== 'number' || !Array.isArray(m.frames)) {
        bad(at, 'is not { slot, attachment, triangleCount, frames, worst } as rigc-folds/1 writes it');
        return;
      }
      if (m.worst === null) return;
      const worst = isRecord(m.worst) ? m.worst : null;
      if (worst === null || typeof worst.index !== 'number' || !Array.isArray(worst.triangles)) {
        bad(at, `worst is ${JSON.stringify(m.worst)?.slice(0, 40)}; null or { index, triangles, … } is required`);
        return;
      }
      const list = worst.triangles;
      const notIndex = list.findIndex((t) => typeof t !== 'number' || !Number.isInteger(t) || t < 0);
      if (notIndex >= 0) {
        bad(at, `worst.triangles[${notIndex}] is ${JSON.stringify(list[notIndex])}; a triangle index, a whole number from 0, is required`);
        return;
      }
      const prefix = `${JSON.stringify(name)}: mesh "${m.attachment}" (slot "${m.slot}") folds on `;
      const line = lines.find((l) => l.startsWith(prefix));
      if (line === undefined) {
        bad(at, `folds on ${m.frames.length} frame(s), and rigc printed no line beginning ${prefix.trim()}`);
        return;
      }
      rows.push({ slot: m.slot, attachment: m.attachment, triangleCount: m.triangleCount, frames: m.frames.length, worstFrame: worst.index, worstTriangles: list.length, worstTriangleList: list as number[], line });
    });
    out.set(name, rows);
  }
  refuseIfAny(problems);
  return out;
}

/**
 * The physics constraints on the bones a mesh attachment is bound to (or their
 * ancestors, or `<bone>` when a stopped link is bound as `<bone>_d`), in
 * {@link withoutPhysics} order, formatted `"<name> on <bone>"`.
 */
export function meshPhysicsConstraints(rig: Record<string, unknown>, slot: string, attachment: string, physics: readonly LoopPhysics[]): string[] {
  if (physics.length === 0) return [];
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = isRecord(onSlot[attachment]) ? onSlot[attachment] : null;
  const bound = new Set<string>();
  const addWithAncestors = (start: string): void => {
    for (let b: string | null = start; b !== null && !bound.has(b); b = parent.get(b) ?? null) {
      bound.add(b);
      if (b.endsWith('_d')) bound.add(b.slice(0, -2));
    }
  };
  if (att !== null && Array.isArray(att.weights)) {
    for (const v of att.weights) {
      if (!Array.isArray(v)) continue;
      for (const w of v) if (isRecord(w) && typeof w.bone === 'string' && typeof w.weight === 'number' && w.weight > 0) addWithAncestors(w.bone);
    }
  }
  if (bound.size === 0) {
    const slotRec = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find((s) => s.name === slot);
    if (slotRec !== undefined && typeof slotRec.bone === 'string') addWithAncestors(slotRec.bone);
  }
  const direct = physics.filter((p) => bound.has(p.bone));
  return (direct.length > 0 ? direct : physics).map((p) => `${p.name} on ${p.bone}`);
}

/** How many groups of folded triangles {@link foldBonesText} spells out before it counts the rest (issue #567). */
export const FOLD_GROUPS_SHOWN = 3;
/** How many triangle indices one group lists before it counts the rest (issue #567). */
export const FOLD_TRIANGLES_SHOWN = 6;

/**
 * Issue #567: what the folded triangles of a mesh's worst frame hang on, read off rig.json and motion.json, in the
 * stretch line's shape ({@link edgeBonesText}, issue #314) — so the cause reads off the line rather than off a hand
 * decoding of the weight runs. Each folded triangle's vertices are its three entries in the attachment's `triangles`
 * (rigc names a triangle by that index); each vertex's dominant bone is its largest weight (equal weights in rig.json's
 * order, as {@link edgeBonesText} ranks them); the triangles whose vertices share one set of dominant bones are one
 * group, in the order of their first triangle, the set written in rig.json's bone order. Each group lists its first
 * {@link FOLD_TRIANGLES_SHOWN} triangles and counts the rest, and spells out its first triangle's vertices with
 * {@link edgeBonesText}; the first {@link FOLD_GROUPS_SHOWN} groups are written and the rest counted. An attachment
 * the skin does not hold, a mesh with no triangle table, or a triangle the table does not reach is said rather than
 * guessed.
 */
export function foldBonesTextWith(
  edgeBonesText: typeof import('./check.ts').edgeBonesText,
  weightStepText: typeof import('./check.ts').weightStepText,
  rig: Record<string, unknown>, motion: Record<string, unknown>, slot: string, attachment: string, frame: number, triangles: readonly number[], context?: WeightStepContext): string {
  const head = `at worst frame ${frame}`;
  if (triangles.length === 0) return `${head} rigc lists no folded triangle`;
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = onSlot[attachment];
  if (!isRecord(att)) return `${head} the folded triangles' bones are not read: rig.json's default skin holds no attachment "${attachment}" on slot "${slot}"`;
  const table = att.triangles;
  if (!Array.isArray(table) || !table.every((x) => typeof x === 'number' && Number.isInteger(x) && x >= 0)) return `${head} the folded triangles' bones are not read: rig.json's mesh "${attachment}" holds no triangle table of vertex indices`;
  const count = Math.floor(table.length / 3);
  const outside = triangles.filter((t) => t >= count);
  if (outside.length > 0) return `${head} the folded triangles' bones are not read: rig.json's mesh "${attachment}" lists ${count} triangle(s), and rigc names triangle ${outside.join(', ')}`;
  const verticesOf = (t: number): number[] => [table[3 * t] as number, table[3 * t + 1] as number, table[3 * t + 2] as number];
  const weights = Array.isArray(att.weights) ? att.weights : null;
  if (weights === null || verticesOf(triangles[0]).some((v) => !Array.isArray(weights[v]))) return `${head}, triangle ${triangles[0]} (vertices ${verticesOf(triangles[0]).join(' ')}): ${edgeBonesText(rig, motion, slot, attachment, verticesOf(triangles[0]))}`;
  const order = new Map((Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).map((b, i) => [String(b.name), i]));
  const dominant = (v: number): string | null => {
    const raw = weights[v];
    if (!Array.isArray(raw)) return null;
    const list = raw.filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') as Array<{ bone: string; weight: number }>;
    const top = [...list].sort((a, b) => b.weight - a.weight)[0];
    return top === undefined ? null : top.bone;
  };
  const groups: Array<{ key: string; bones: string[]; triangles: number[] }> = [];
  for (const t of triangles) {
    const vs = verticesOf(t);
    const doms = vs.map(dominant);
    if (doms.some((d) => d === null)) {
      groups.push({ key: `\u0000${t}`, bones: [], triangles: [t] });
      continue;
    }
    const bones = [...new Set(doms as string[])].sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) || (a < b ? -1 : a > b ? 1 : 0));
    const key = bones.join('\u0000');
    const g = groups.find((x) => x.key === key);
    if (g === undefined) groups.push({ key, bones, triangles: [t] });
    else g.triangles.push(t);
  }
  const quoted = (l: readonly string[]): string => l.map((n) => `"${n}"`).join(', ');
  const shown = groups.slice(0, FOLD_GROUPS_SHOWN).map((g) => {
    const first = g.triangles[0];
    const vs = verticesOf(first);
    const more = g.triangles.length - FOLD_TRIANGLES_SHOWN;
    const which = g.triangles.length === 1 ? `triangle ${first}` : `triangles ${g.triangles.slice(0, FOLD_TRIANGLES_SHOWN).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
    const by = g.bones.length === 0 ? '' : ` dominated by ${quoted(g.bones)}`;
    const spelled = g.triangles.length === 1 ? `vertices ${vs.join(' ')}` : `triangle ${first}, vertices ${vs.join(' ')}`;
    const step = weightStepText(rig, slot, attachment, vs, context);
    return `${which}${by} (${spelled}: ${edgeBonesText(rig, motion, slot, attachment, vs)}${step === '' ? '' : `; ${step}`})`;
  });
  const rest = groups.slice(FOLD_GROUPS_SHOWN);
  const restText = rest.length === 0 ? '' : `; … and ${rest.length} more group(s), ${rest.reduce((n, g) => n + g.triangles.length, 0)} triangle(s)`;
  return `${head} the ${triangles.length} folded triangle(s) hang on, by the bone each vertex weighs most: ${shown.join('; ')}${restText}`;
}

/**
 * The fold line (issues #320, #333, #363) from the reading: posed with physics
 * stepping on the render clock (`readings`, and `readingsWithoutPhysics`
 * beside it when the rig declares physics constraints), every folding mesh a
 * row reporting `physics_on` and `physics_off` side by side, a row no
 * `may_fold` entry takes a `CHECK_ANIMATIONS_DO_NOT_FOLD` problem naming the
 * animation, the slot, the physics constraint(s) on its bones and the worst
 * frame when the fold appears only with physics on, and rigc's line, and an
 * entry no row matches a problem of its own — a declaration that excepts
 * nothing. Since issue #567 the problem also names, for the worst frame's
 * folded triangles, the bones their vertices weigh most ({@link foldBonesText},
 * read off `rig` and `motion`).
 */
export function foldsLineWith(
  foldBonesText: typeof import('./check.ts').foldBonesText,
  named: readonly string[],
  fps: number,
  physicsLeftOut: number,
  readings: ReadonlyMap<string, readonly FoldingMesh[]>,
  mayFold: readonly MayFold[],
  requirementsPath: string | null,
  problems: Problem[],
  readingsWithoutPhysics: ReadonlyMap<string, readonly FoldingMesh[]> = readings,
  rig: Record<string, unknown> = {},
  physicsList: readonly LoopPhysics[] = [],
  motion: Record<string, unknown> = {},
  context?: WeightStepContext,
  slotParts?: ReadonlyMap<string, string>,
  physicsOffSkipped: readonly string[] = [],
): FoldsLine {
  const offSkipped = new Set(physicsOffSkipped);
  const toSide = (m: FoldingMesh | undefined): FoldSide | null =>
    m === undefined ? null : { frames: m.frames, worst_frame: m.worstFrame, worst_triangles: m.worstTriangles, line: m.line };
  const folding: FoldRow[] = [];
  // Issue #567: each row's worst triangles, kept beside the row rather than in it, so check.json's row is unchanged.
  const worstOf = new Map<FoldRow, readonly number[]>();
  for (const name of named) {
    const onList = readings.get(name) ?? [];
    const offList = readingsWithoutPhysics.get(name) ?? [];
    const seen = new Set<string>();
    const keys: Array<{ slot: string; attachment: string }> = [];
    for (const m of [...onList, ...offList]) {
      const k = `${m.slot}\0${m.attachment}`;
      if (!seen.has(k)) {
        seen.add(k);
        keys.push({ slot: m.slot, attachment: m.attachment });
      }
    }
    for (const { slot, attachment } of keys) {
      const on = onList.find((m) => m.slot === slot && m.attachment === attachment);
      const off = offList.find((m) => m.slot === slot && m.attachment === attachment);
      const primary = (on ?? off) as FoldingMesh;
      const entry = mayFold.find((e) => e.slot === slot && e.animation === name);
      const onlyPhysicsOn = on !== undefined && off === undefined && !offSkipped.has(name);
      const constraints = onlyPhysicsOn ? meshPhysicsConstraints(rig, slot, attachment, physicsList) : [];
      const row: FoldRow = {
        ...checkSlotRow('ANIMATIONS_DO_NOT_FOLD.folding', entry === undefined, slot, slotParts),
        animation: name,
        slot,
        attachment,
        frames: primary.frames,
        worst_frame: primary.worstFrame,
        worst_triangles: primary.worstTriangles,
        triangles: primary.triangleCount,
        physics_on: toSide(on),
        physics_off: toSide(off),
        physics_constraints: constraints,
        declared: entry === undefined ? null : entry.why,
        line: primary.line,
      };
      folding.push(row);
      worstOf.set(row, primary.worstTriangleList);
    }
  }
  const physics = (name: string): string =>
    physicsLeftOut === 0
      ? ''
      : `, with its ${physicsLeftOut} physics constraint(s) ${offSkipped.has(name) ? 'on' : 'on and off'}`;
  for (const r of folding) {
    if (r.declared !== null) continue;
    const sideClause =
      offSkipped.has(r.animation)
        ? ' (physics off: SKIP — removing physics leaves no timeline)'
        : r.physics_on !== null && r.physics_off === null && physicsLeftOut > 0
        ? ` (physics on: ${r.physics_on.frames} frame(s), worst frame ${r.physics_on.worst_frame} (${r.physics_on.worst_triangles}/${r.triangles} triangle(s)); physics off: 0 frame(s); physics constraint(s) on mesh "${r.attachment}": ${r.physics_constraints.join(', ')})`
        : r.physics_on !== null && r.physics_off !== null && physicsLeftOut > 0
          ? ` (physics on: ${r.physics_on.frames} frame(s), worst frame ${r.physics_on.worst_frame}; physics off: ${r.physics_off.frames} frame(s), worst frame ${r.physics_off.worst_frame})`
          : r.physics_on === null && r.physics_off !== null && physicsLeftOut > 0
            ? ` (physics on: 0 frame(s); physics off: ${r.physics_off.frames} frame(s), worst frame ${r.physics_off.worst_frame})`
            : '';
    problems.push({
      code: `CHECK_${FOLD_LINE}`,
      object: `animation "${r.animation}", mesh "${r.attachment}" (slot "${r.slot}")`,
      detail: `rigc render --folds at ${fps} fps${physics(r.animation)}${sideClause}: ${r.line}; ${foldBonesText(rig, motion, r.slot, r.attachment, r.worst_frame, worstOf.get(r) ?? [], context)}; no triangle turned over against the setup pose is required — a fold the art means is declared in the --requirements file's may_fold, { "slot": "${r.slot}", "animation": "${r.animation}", "why": … }`,
    });
  }
  const declaredNotFolding = mayFold.filter((e) => !folding.some((r) => r.slot === e.slot && r.animation === e.animation)).map((e) => ({ ...checkSlotRow('ANIMATIONS_DO_NOT_FOLD.declared_not_folding', true, e.slot, slotParts), slot: e.slot, animation: e.animation }));
  for (const e of declaredNotFolding) {
    problems.push({
      code: `CHECK_${FOLD_LINE}`,
      object: `${requirementsPath ?? 'the requirements file'} may_fold (slot "${e.slot}", animation "${e.animation}")`,
      detail: `declares a fold, and rigc render --folds at ${fps} fps${physics(e.animation)} reads no folded triangle on slot "${e.slot}" in animation "${e.animation}"; an exception that excepts nothing is taken out of the file`,
    });
  }
  const undeclared = folding.filter((r) => r.declared === null).length;
  return {
    status: undeclared === 0 && declaredNotFolding.length === 0 ? 'PASS' : 'FAIL',
    animations: [...named],
    fps,
    physics_left_out: physicsLeftOut,
    ...(physicsOffSkipped.length === 0 ? {} : { physics_off_skipped: [...physicsOffSkipped] }),
    folding,
    folding_undeclared: undeclared,
    declared_not_folding: declaredNotFolding,
    bar: 0,
  };
}

// ---------------------------------------------------------------------------
// the feet stay level while a bone above them turns (issue #348)
// ---------------------------------------------------------------------------

/** A `footwear` part on a bone that hangs from another, as rig.json declares it. */
export interface LevelFoot {
  part: string;
  /** The bone the part's slot sits on. */
  bone: string;
  /** That bone's parent in rig.json. */
  hangs_from: string;
}

/** The frame a foot's drawing turned furthest on, among the frames a bone above it was turned. */
export interface LevelWorst {
  animation: string;
  frame: number;
  time: number;
  /** The drawing's turn from its setup pose, degrees, CCW, six places. */
  degrees: number;
  /** The nearest bone above the part's bone that is turned on that frame, and its turn. */
  turned: string;
  turned_degrees: number;
  /** The bones from the part's bone up to `turned`, `turned` left out, each with its inherit mode as rig.json writes it ("normal", rig-c's default, where it writes none). */
  through: Array<{ bone: string; inherit: string }>;
}

export interface LevelRow extends LevelFoot {
  status: 'PASS' | 'FAIL' | 'SKIP';
  /** Frames, over every animation, on which a bone above the part's bone is turned and the part is shown. */
  frames_posed: number;
  worst: LevelWorst | null;
}

/** `check.json`'s `FEET_STAY_LEVEL`. */
export interface LevelLine {
  status: 'PASS' | 'FAIL' | 'SKIP';
  /** Only on a SKIP: why nothing was measured. */
  reason?: string;
  animations: string[];
  fps: number;
  physics_left_out: number;
  bar_degrees: number;
  bar: string;
  feet: LevelRow[];
}

/** The `footwear` parts the line reads (module comment above {@link LEVEL_LINE}), in parts.json's order: each on a slot of its name whose bone has a parent. */
export function levelFeetWith(
  partsTagged: typeof import('./instruments.ts').partsTagged,
  FEET_TAGS: typeof import('./instruments.ts').FEET_TAGS,
  parts: PartsFile, rig: Record<string, unknown>): LevelFoot[] {
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const out: LevelFoot[] = [];
  for (const p of partsTagged(parts, FEET_TAGS)) {
    const slot = slots.find((sl) => sl.name === p.name);
    if (slot === undefined || typeof slot.bone !== 'string') continue;
    const bone = bones.find((b) => b.name === slot.bone);
    if (bone === undefined || typeof bone.parent !== 'string') continue;
    out.push({ part: p.name, bone: slot.bone, hangs_from: bone.parent });
  }
  return out;
}

/**
 * The turn, in degrees CCW (y up), of the least-squares rotation carrying the
 * points `rest` onto `posed` (flat `x, y` lists, one point per pair), both
 * centred on their means: atan2(Σ (r × p), Σ (r · p)). Null when the sums are
 * both 0 — fewer than two distinct points, so no direction to turn.
 */
export function drawingTurn(rest: readonly number[], posed: readonly number[]): number | null {
  const n = rest.length / 2;
  let rx = 0;
  let ry = 0;
  let px = 0;
  let py = 0;
  for (let i = 0; i < n; i++) {
    rx += rest[2 * i];
    ry += rest[2 * i + 1];
    px += posed[2 * i];
    py += posed[2 * i + 1];
  }
  rx /= n;
  ry /= n;
  px /= n;
  py /= n;
  let cross = 0;
  let dot = 0;
  for (let i = 0; i < n; i++) {
    const ax = rest[2 * i] - rx;
    const ay = rest[2 * i + 1] - ry;
    const bx = posed[2 * i] - px;
    const by = posed[2 * i + 1] - py;
    cross += ax * by - ay * bx;
    dot += ax * bx + ay * by;
  }
  if (cross === 0 && dot === 0) return null;
  return (Math.atan2(cross, dot) * 180) / Math.PI;
}

/** A bone's turn from its setup pose to a frame, degrees CCW in (-180, 180], off the two world matrices. */
export function boneTurn(setup: BoneWorld, frame: BoneWorld): number {
  return normaliseDegrees(((Math.atan2(frame.c, frame.a) - Math.atan2(setup.c, setup.a)) * 180) / Math.PI);
}

/** One animation's frames as the fold render wrote them with `--geometry`: the set and its geometry file. */
export interface LevelReading {
  animation: string;
  set: FrameSet;
  geometryPath: string;
}

/**
 * The line from the feet and the readings (module comment above
 * {@link LEVEL_LINE}); each FAIL row adds one `CHECK_FEET_STAY_LEVEL` problem
 * naming the part, its bone, the frame and the bones the turn came through.
 */
export function levelLine(feet: readonly LevelFoot[], rig: Record<string, unknown>, readings: readonly LevelReading[], fps: number, physicsLeftOut: number, problems: Problem[]): LevelLine {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const parentOf = (n: string): string | null => {
    const b = bones.find((x) => x.name === n);
    return b !== undefined && typeof b.parent === 'string' ? b.parent : null;
  };
  const inheritOf = (n: string): string => {
    const b = bones.find((x) => x.name === n);
    return b !== undefined && typeof b.inherit === 'string' ? b.inherit : 'normal';
  };
  const rows: LevelRow[] = feet.map((f) => ({ ...f, status: 'SKIP', frames_posed: 0, worst: null }));
  for (const r of readings) {
    const geo = readGeometry(r.geometryPath, r.set.written);
    if (geo === null) geometryProblem(r.geometryPath, `does not exist; \`rigc render --folds --geometry\` writes it, and ${LEVEL_LINE} is read off it`);
    const shown = attachmentPoses(r.geometryPath, r.set.written);
    const tracks = new Map<string, BoneTrack>();
    const track = (n: string): BoneTrack => {
      const got = tracks.get(n) ?? boneTrackOf(geo, r.geometryPath, r.set, n);
      if (typeof got === 'string') return geometryProblem(r.geometryPath, got);
      tracks.set(n, got);
      return got;
    };
    for (const row of rows) {
      const above: string[] = [];
      for (let b: string | null = row.hangs_from; b !== null; b = parentOf(b)) above.push(b);
      r.set.frames.forEach((_, i) => {
        const turned = above.find((b) => {
          const t = track(b);
          return boneTurn(t.setup, t.frames[i]) !== 0;
        });
        if (turned === undefined) return;
        const at = shown[i].get(row.part);
        if (at === undefined) return;
        const deg = drawingTurn(at.rest, at.posed);
        if (deg === null) return;
        row.frames_posed++;
        const degrees = round6(deg);
        if (row.worst !== null && Math.abs(degrees) <= Math.abs(row.worst.degrees)) return;
        const t = track(turned);
        const through: Array<{ bone: string; inherit: string }> = [];
        for (let b: string | null = row.bone; b !== null && b !== turned; b = parentOf(b)) through.push({ ...checkRow('FEET_STAY_LEVEL.feet[].worst.through', 'rig', false, []), bone: b, inherit: inheritOf(b) });
        row.worst = { animation: r.animation, frame: r.set.frames[i].index, time: t.times[i], degrees, turned, turned_degrees: round6(boneTurn(t.setup, t.frames[i])), through };
      });
    }
  }
  for (const row of rows) {
    if (row.worst === null) continue;
    row.status = Math.abs(row.worst.degrees) > LEVEL_BAR_DEGREES ? 'FAIL' : 'PASS';
  }
  const physics = physicsLeftOut === 0 ? '' : `, its ${physicsLeftOut} physics constraint(s) left out`;
  for (const row of rows) {
    if (row.status !== 'FAIL' || row.worst === null) continue;
    const w = row.worst;
    const how = w.through.map((x) => `"${x.bone}" (inherit ${x.inherit})`).join(', then ');
    problems.push({
      code: `CHECK_${LEVEL_LINE}`,
      object: `footwear part "${row.part}" on bone "${row.bone}" (hangs from "${row.hangs_from}")`,
      detail:
        `in animation "${w.animation}" frame ${w.frame} (t = ${w.time}s, rigc render --folds --geometry at ${fps} fps${physics}), "${w.turned}" is turned ${w.turned_degrees} degrees from its setup pose and the part's drawing ${w.degrees} degrees; ` +
        `within ±${LEVEL_BAR_DEGREES} degrees of level (its setup pose) is required while a bone above it is turned — ${LEVEL_BAR_SOURCE}. ` +
        `The turn reaches the drawing through ${how}: config.bones' "inherit" on "${row.bone}" says what it takes from "${row.hangs_from}" (rig-c's modes, as its table spells them: ${RIG_BONE_INHERIT.join(', ')})`,
    });
  }
  const status: LevelLine['status'] = rows.some((r) => r.status === 'FAIL') ? 'FAIL' : rows.some((r) => r.status === 'PASS') ? 'PASS' : 'SKIP';
  const names = readings.map((r) => r.animation);
  const line: LevelLine = { status, animations: names, fps, physics_left_out: physicsLeftOut, bar_degrees: LEVEL_BAR_DEGREES, bar: LEVEL_BAR_SOURCE, feet: rows.map(row => ({ ...row, ...checkRow('FEET_STAY_LEVEL.feet', 'part', row.status === 'FAIL', [row.part]) })) };
  if (status === 'SKIP') {
    line.reason = names.length === 0 ? 'no animation remains in the physics-off build'
      : `no frame of ${names.map((n) => `"${n}"`).join(', ')} turns a bone above ${rows.map((r) => `"${r.bone}" (which "${r.part}" rides)`).join(', ')}, so no foot was seen while its leg was posed`;
  }
  return line;
}

// ---------------------------------------------------------------------------
// a part on one chain, posed large (issue #347)
// ---------------------------------------------------------------------------


/** The first link's turns, degrees from its setup rotation (issue #347's card: ±90° and 180°), interim until limbs are declared. */
export const STRESS_TURNS: readonly number[] = [90, -90, 180];

/** The parts the line reads (issue #347): from a See-through layer of these tags. */
export const STRESS_TAGS: readonly BaseTag[] = ['handwear'];

/** The reading a part riding its chain rigidly gives: max(ratio, 1/ratio) of 1. */
export const STRESS_RIGID = 1;

/** The places the reading is held to {@link STRESS_RIGID} at: four, where the rigid parts' float32 noise (at most 9.0e-6 measured) rounds away. */
export const STRESS_PLACES = 4;

/** The stress render, under `--out`; removed before the stage returns. */
export const STRESS_SCRATCH = '_stress';

/** The animation one turn of one first link is posed by on the throwaway copy. */
export function stressAnimationName(link: string, turn: number): string {
  return `stress ${link} ${turn}`;
}

/**
 * The stress render's geometry, by animation: `frames.json` names each set's
 * directory and how many frames it wrote, and each `geometry.json` is read by
 * {@link readGeometry}. A set or a file missing is refused
 * (`CHECK_GEOMETRY_FILE`), every one at once.
 */
export function readStressSets(dir: string, named: readonly string[]): Map<string, IdleGeometry> {
  const problems: Problem[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const out = new Map<string, IdleGeometry>();
  for (const name of named) {
    const set = sets.find((x) => x.animation === name);
    if (set === undefined || typeof set.dir !== 'string' || typeof set.written !== 'number') {
      problems.push({ code: 'CHECK_GEOMETRY_FILE', object: join(dir, 'frames.json'), detail: `names no frame set for animation ${JSON.stringify(name)} with its directory and frame count; \`rigc render --geometry\` over the turned copy writes one per animation` });
      continue;
    }
    const path = join(dir, set.dir, GEOMETRY_FILE);
    const geo = readGeometry(path, set.written);
    if (geo === null) problems.push({ code: 'CHECK_GEOMETRY_FILE', object: path, detail: 'does not exist; `rigc render --geometry` writes it, and the stress line reads the part\'s posed mesh from it' });
    else out.set(name, geo);
  }
  refuseIfAny(problems);
  return out;
}

/** A part the line reads: its chain's links from the root, and the bones it is weighted to off that chain, each with how many of its vertices carry it and the largest weight. */
export interface StressPart {
  part: string;
  chain: string[];
  off_chain: Array<{ bone: string; vertices: number; of: number; largest_weight: number }>;
}

/** The parts a handwear tag names that the line reads, and those it does not with the reason. */
export interface StressPlan {
  read: StressPart[];
  notRead: Array<{ part: string; reason: string }>;
}

/**
 * Which handwear parts the line reads (see {@link STRESS_LINE}): a weighted
 * mesh whose bones ride exactly one chain of the idle; for each, the bones
 * off that chain — neither a link nor under one — with their vertex counts
 * and largest weight, read off `rig.json`'s default skin.
 */
export function stressPlanWith(
  chainsCarrying: typeof import('./check.ts').chainsCarrying,
  rig: Record<string, unknown>, motion: Record<string, unknown>, parts: readonly PartRecord[]): StressPlan {
  const read: StressPart[] = [];
  const notRead: StressPlan['notRead'] = [];
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  for (const p of parts) {
    // Issue #349: a limb segment is held to its one bone by LIMB_ONE_BONE, read off rig.json, so it turns rigidly by construction.
    if (p.limb !== undefined) {
      notRead.push({ part: p.name, reason: p.limb.band !== undefined ? `a hybrid joint band (config.limbs.${p.limb.name}), bound to its adjacent carriers by ${LIMB_LINE}; its declared range is read by ${SWEEP_LINE}, with no rigid-stretch promise` : `a limb segment (config.limbs.${p.limb.name}), held to its one bone "${p.limb.bone}" by ${LIMB_LINE}, so it turns rigidly by construction` });
      continue;
    }
    const onSlot = skin[p.name];
    const atts: unknown[] = isRecord(onSlot) ? (isRecord(onSlot[p.name]) ? [onSlot[p.name]] : Object.values(onSlot)) : [];
    const weighted = atts.filter((a): a is Record<string, unknown> & { weights: unknown[] } => isRecord(a) && Array.isArray(a.weights));
    if (weighted.length === 0) {
      notRead.push({ part: p.name, reason: 'it is not a weighted mesh, so it rides one bone whole and cannot stretch' });
      continue;
    }
    const { found } = chainsCarrying(rig, motion, p.name);
    if (found.length !== 1) {
      notRead.push({
        part: p.name,
        reason:
          found.length === 0
            ? 'its weights ride no chain the idle keys, so there is no chain to turn'
            : `its weights ride ${found.length} chains (${found.map((c) => `"${c[0]}"`).join(', ')}): turning one stretches the part toward the other by construction; a part riding one chain is read until a limbs block names each limb`,
      });
      continue;
    }
    const chain = found[0];
    const onChain = (b: string): boolean => {
      const seen = new Set<string>();
      for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
        if (chain.includes(x)) return true;
        seen.add(x);
      }
      return false;
    };
    const off = new Map<string, { vertices: number; largest: number }>();
    let of = 0;
    for (const a of weighted) {
      for (const v of a.weights) {
        of++;
        const ws = (Array.isArray(v) ? v : []).filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') as Array<{ bone: string; weight: number }>;
        for (const w of ws) {
          if (onChain(w.bone) || w.weight <= 0) continue;
          const e = off.get(w.bone) ?? { vertices: 0, largest: 0 };
          e.vertices++;
          e.largest = Math.max(e.largest, w.weight);
          off.set(w.bone, e);
        }
      }
    }
    read.push({ part: p.name, chain, off_chain: [...off].map(([bone, e]) => ({ bone, vertices: e.vertices, of, largest_weight: e.largest })) });
  }
  return { read, notRead };
}

/** The throwaway copy's animations: one per first link and turn, a single `rotate` key at time 0, duration 0. */
export function stressAnimations(plan: StressPlan): Record<string, { duration: number; tracks: Array<{ bone: string; property: string; keys: Array<{ t: number; v: number[] }> }> }> {
  const out: ReturnType<typeof stressAnimations> = {};
  for (const r of plan.read) {
    for (const turn of STRESS_TURNS) out[stressAnimationName(r.chain[0], turn)] = { duration: 0, tracks: [{ bone: r.chain[0], property: 'rotate', keys: [{ t: 0, v: [turn] }] }] };
  }
  return out;
}

/** {@link STRESS_PLACES} places. */
function roundStress(x: number): number {
  const k = 10 ** STRESS_PLACES;
  return Math.round(x * k) / k;
}

/**
 * The line from the renders: `geometry` maps each stress animation to its
 * `geometry.json` read by {@link readGeometry}. Per part and turn, the
 * worst edge of the part's mesh; a reading above {@link STRESS_RIGID} at
 * {@link STRESS_PLACES} places is a `CHECK_STRESS_OFF_CHAIN` problem naming
 * the part, the link and turn, the edge, and the bones off the chain. SKIP,
 * with every part's reason, when no handwear part is read.
 */
export function stressLineWith(
  stretchFigures: typeof import('./instruments.ts').stretchFigures,
  stretchSeverity: typeof import('./instruments.ts').stretchSeverity,
  plan: StressPlan, geometry: (animation: string) => IdleGeometry, problems: Problem[]): JudgementLine {
  if (plan.read.length === 0) return skip(plan.notRead.map((n) => `"${n.part}": ${n.reason}`).join('; '));
  const rows: Array<Record<string, unknown>> = [];
  let worst: { part: string; link: string; turn: number; reading: number } | null = null;
  let failed = false;
  for (const r of plan.read) {
    const poses: Array<Record<string, unknown>> = [];
    for (const turn of STRESS_TURNS) {
      const name = stressAnimationName(r.chain[0], turn);
      const geo = geometry(name);
      const m = stretchFigures(
        geo.meshes.filter((x) => x.slot === r.part),
        geo.frames,
      );
      const seen = m.filter((x) => x.max !== null && x.min !== null);
      if (seen.length === 0) {
        poses.push({ ...checkRow('STRESS_OFF_CHAIN.per_part[].poses', 'part', false, [r.part]), turn, unmeasured: `the "${name}" render shows no mesh on slot "${r.part}"` });
        failed = true;
        problems.push({ code: `CHECK_${STRESS_LINE}`, object: `mesh "${r.part}" with "${r.chain[0]}" turned ${turn}°`, detail: `the "${name}" render shows no mesh on slot "${r.part}", so its stretch was not read; a part not read is not a pass` });
        continue;
      }
      let at: StretchAt | null = null;
      let reading = 0;
      for (const x of seen) {
        for (const s of [x.max as StretchAt, x.min as StretchAt]) {
          const v = stretchSeverity(s.ratio);
          if (v > reading) {
            reading = v;
            at = s;
          }
        }
      }
      const shown = roundStress(reading);
      const a = at as StretchAt;
      poses.push({ ...checkRow('STRESS_OFF_CHAIN.per_part[].poses', 'part', shown > STRESS_RIGID, [r.part]), turn, reading: shown, worst: { triangle: a.triangle, edge: a.edge, ratio: round3(a.ratio) } });
      if (worst === null || reading > worst.reading) worst = { part: r.part, link: r.chain[0], turn, reading };
      if (shown > STRESS_RIGID) {
        failed = true;
        const bones = r.off_chain.length === 0 ? 'no vertex is weighted off the chain, so a bone under the chain or the render moves it' : r.off_chain.map((o) => `"${o.bone}" (${o.vertices} of ${o.of} vertices, largest weight ${round3(o.largest_weight)})`).join(', ');
        problems.push({
          code: `CHECK_${STRESS_LINE}`,
          object: `mesh "${r.part}" with chain link "${r.chain[0]}" turned ${turn}°`,
          detail:
            `its worst edge, triangle ${a.triangle} edge ${a.edge.join('-')}, is ${round3(a.ratio)} times its rest length (max(ratio, 1/ratio) ${shown}); ${STRESS_RIGID.toFixed(STRESS_PLACES)}, the part turning rigidly with its chain, is required — ` +
            `it is weighted off the chain to ${bones}: a segment on ${r.off_chain.length === 1 ? `"${r.off_chain[0].bone}"` : 'each of those bones'} in meshes.${r.part}.segments pins the part while the chain turns; drop it, so the part rides its chain alone`,
        });
      }
    }
    rows.push({ ...checkRow('STRESS_OFF_CHAIN.per_part', 'part', poses.some(p => typeof p.reading === 'number' && p.reading > STRESS_RIGID), [r.part]), part: r.part, link: r.chain[0], links: r.chain.length, off_chain: r.off_chain.map((o) => ({ ...o, ...checkRow('STRESS_OFF_CHAIN.per_part[].off_chain', 'part', false, [r.part]), largest_weight: round3(o.largest_weight) })), poses });
  }
  const w = worst as { part: string; link: string; turn: number; reading: number } | null;
  return {
    status: failed ? 'FAIL' : 'PASS',
    tags: [...STRESS_TAGS],
    turns: [...STRESS_TURNS],
    parts_read: plan.read.length,
    reading: w === null ? null : roundStress(w.reading),
    worst: w === null ? null : { part: w.part, link: w.link, turn: w.turn },
    bar: STRESS_RIGID,
    per_part: rows,
    not_read: plan.notRead.map(r => ({ ...r, ...checkRow('STRESS_OFF_CHAIN.not_read', 'part', false, [r.part]) })),
  };
}

// ---------------------------------------------------------------------------
// a limb segment rides one bone (issue #349)
// ---------------------------------------------------------------------------

/**
 * `LIMB_ONE_BONE` (issue #349): every part a `config.limbs` segment made —
 * `parts.json`'s records that carry `limb` — is bound in `rig.json` to its
 * limb bone alone, with weight 1: a region on a slot whose bone is that bone,
 * or a mesh whose every weight names it. An explicit hybrid band instead
 * requires both recorded adjacent carriers and no third bone (issue #399). A bend is a rotation at the joint,
 * never a deformed mesh, and a second bone is the pin (a puff held by the
 * chest) or the noodle (a forearm blended along a chain) the cut retires.
 * Under `config.turn` a part rides the leaf twin of its bone
 * (`turnTwin`), an identity child, and the twin counts as the bone. Read off
 * `rig.json` and `parts.json` alone: nothing is rendered. Written only when
 * `parts.json` holds a limb part, so a check with none writes what it wrote.
 * The name is {@link LIMB_LINE}.
 */

/** One limb part's row of the line. */
export interface LimbRow {
  part: string;
  limb: string;
  bone: string;
  status: 'PASS' | 'FAIL';
  /** The bones outside the permitted carriers, in rig.json's order; empty on a PASS. */
  others: string[];
  /** Additional carriers declared by this part's contour regions in mesh_report.json. */
  region_bones?: string[];
}

/** `check.json`'s `LIMB_ONE_BONE`. */
export interface LimbLine {
  status: 'PASS' | 'FAIL';
  parts: LimbRow[];
}

export function rigTurnTwin(part: string, bone: string): string {
  const colon = part.indexOf(':');
  if (colon < 0) return turnTwin(part, bone);
  const prefix = part.slice(0, colon + 1);
  const stem = part.slice(colon + 1);
  const boneStem = bone.startsWith(prefix) ? bone.slice(prefix.length) : bone;
  return `${prefix}${turnTwin(stem, boneStem)}`;
}

/** The line from parts.json's limb records and rig.json's slots and skins; each FAIL row adds one `CHECK_LIMB_ONE_BONE` problem naming the part and every second bone. Null when no part is a limb's. */
export function limbLine(parts: PartsFile, rig: Record<string, unknown>, problems: Problem[], meshReport: unknown = []): LimbLine | null {
  const limbParts = parts.parts.filter((p) => p.limb !== undefined);
  if (limbParts.length === 0) return null;
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
  const rows: LimbRow[] = limbParts.map((p) => {
    const l = p.limb as NonNullable<PartRecord['limb']>;
    const regionBones = l.band === undefined && Array.isArray(meshReport)
      ? [...new Set(meshReport.filter(isRecord).filter(row => row.part === p.name && row.mode === 'contour')
        .flatMap(row => Array.isArray(row.regions) ? row.regions.filter(isRecord) : [])
        .flatMap(region => typeof region.bone === 'string' && region.bone.length > 0 ? [region.bone] : []))]
      : [];
    const own = new Set([l.bone, rigTurnTwin(p.name, l.bone), ...regionBones.flatMap(bone => [bone, rigTurnTwin(p.name, bone)]), ...(l.band === undefined ? [] : [l.band.upper, rigTurnTwin(p.name, l.band.upper)])]);
    const slot = slots.find((sl) => sl.name === p.name);
    const bound = slot === undefined ? new Set<string>() : boundBones(rig, p.name);
    const others = [...bound].filter((b) => !own.has(b));
    const fail = others.length > 0 || bound.size === 0 || (l.band !== undefined && (![l.bone, rigTurnTwin(p.name, l.bone)].some((b) => bound.has(b)) || ![l.band.upper, rigTurnTwin(p.name, l.band.upper)].some((b) => bound.has(b))));
    if (fail) {
      problems.push({
        code: `CHECK_${LIMB_LINE}`,
        object: `limb part "${p.name}" (config.limbs.${l.name} segment ${l.segment}, bone "${l.bone}")`,
        detail:
          l.band !== undefined
            ? `binds [${[...bound].join(', ')}]; the band requires both "${l.band.upper}" and "${l.bone}" and no other carrier — re-run rig with the recorded joint band`
            : bound.size === 0
            ? `is bound to no bone in rig.json (no slot of its name, or no attachment); its one bone "${l.bone}", with weight 1, is required`
            : regionBones.length > 0
            ? `is weighted to ${others.map(b => `"${b}"`).join(', ')}; only segment bone "${l.bone}" (or its turn twin) and this part's declared contour region bones [${regionBones.join(', ')}] are permitted`
            : `is weighted to ${others.map((b) => `"${b}"`).join(', ')} besides "${l.bone}"; a limb part rides its one bone with weight 1 — a bend is a rotation at the joint, never a deformed mesh — so a region on "${l.bone}" (config.regions.${p.name}), or a mesh whose segments name "${l.bone}" alone, is required`,
      });
    }
    return { ...checkRow('LIMB_ONE_BONE.parts', 'part', fail, [p.name]), part: p.name, limb: l.name, bone: l.bone, status: fail ? 'FAIL' : 'PASS', others, ...(regionBones.length === 0 ? {} : { region_bones: regionBones }) };
  });
  return { status: rows.some((r) => r.status === 'FAIL') ? 'FAIL' : 'PASS', parts: rows };
}

// ---------------------------------------------------------------------------
// the seam over a joint's declared range (issue #360; the rule is {@link SWEEP_LINE}'s)
// ---------------------------------------------------------------------------

/** The sweep's copy, builds and renders, under `--out`; removed before the stage returns. */
export const SWEEP_SCRATCH = '_sweep';

/** The transparent margin round an underlay image, as `src/rig.ts` gives every part image (its `PAD`), so its edge is sampled against transparency. */
const UNDER_PAD = 4;

/** One joint the line poses: the lower segment's part and its limb record. */
export interface SweepJoint {
  part: string;
  limb: string;
  segment: number;
  joint: string;
  /** The lower segment's bone: the one the bend turns. */
  bone: string;
  range: [number, number];
  at: [number, number];
  radius: number;
  /** Issues #360 and #598: the cap's record says `shape: "disc"` or `"ball"` — the disc is held to no pixel uncovered ({@link sweepLine}). */
  shape?: 'disc' | 'ball';
  /** Issue #557: the upper segment's bone (the limb record one segment up), whose direction the contour step is read across; null when parts.json has none. */
  upperBone?: string | null;
  /** Issue #557: the cap's record carries `short_px` — the step is then written into check.json ({@link SweepPose}). */
  short?: { left: number; right: number };
}

/** Every limb record in `parts.json` that declares a `range`, in `parts.json`'s order. */
export function sweepJoints(parts: PartsFile): SweepJoint[] {
  const out: SweepJoint[] = [];
  for (const p of parts.parts) {
    const l = p.limb;
    if (l === undefined || l.range === undefined || (l.cap === undefined && l.hybrid === undefined) || l.joint === undefined) continue;
    const up = parts.parts.find((q) => q.limb?.name === l.name && q.limb.segment === l.segment - 1)?.limb?.bone ?? null;
    const geometry = l.cap ?? l.hybrid as NonNullable<typeof l.hybrid>;
    out.push({
      part: p.name,
      limb: l.name,
      segment: l.segment,
      joint: l.joint,
      bone: l.bone,
      range: [l.range[0], l.range[1]],
      at: [...geometry.at],
      radius: geometry.radius,
      ...(l.cap?.shape === undefined ? {} : { shape: l.cap.shape }),
      upperBone: up,
      ...(l.cap?.short_px === undefined ? {} : { short: { left: l.cap.short_px.left, right: l.cap.short_px.right } }),
    });
  }
  return out;
}

/** The angles a joint is posed at: the range's two ends and its middle, `[min, (min + max) / 2, max]`, each once, in that order. */
export function sweepAngles(range: readonly [number, number]): number[] {
  const out: number[] = [];
  for (const a of [range[0], (range[0] + range[1]) / 2, range[1]]) if (!out.includes(a)) out.push(a);
  return out;
}

/** The animation one joint at one angle is posed by on the copy. */
export function sweepAnimationName(part: string, degrees: number): string {
  return `seam over range ${part} ${degrees}`;
}

/** The underlay slot of a joint's lower part: `<part>_under`, with one more `_` for each name the rig already holds. */
export function underlaySlotName(part: string, taken: ReadonlySet<string>): string {
  let n = `${part}_under`;
  while (taken.has(n)) n += '_';
  return n;
}

/**
 * The joint's own art at rest (see {@link SWEEP_LINE}): the limb's parts —
 * every `parts.json` record whose `limb.name` is the joint's limb — composited
 * at their boxes in `parts.json`'s order over a transparent canvas, and of that
 * each pixel that, with its eight neighbours, lies inside the cap's disc
 * ({@link inDisc}) at alpha 255, cropped to the cap's box ({@link capBox})
 * and padded by {@link UNDER_PAD}. `box` is the padded image's place in rig
 * px, `px` the pixels it holds.
 */
export function sweepUnderlay(parts: PartsFile, image: (name: string) => Raster, j: SweepJoint): { box: [number, number, number, number]; image: Raster; px: number } {
  const [W, H] = parts.rig_size;
  let canvas = newRaster(W, H);
  for (const p of parts.parts) if (p.limb?.name === j.limb) canvas = alphaComposite(canvas, image(p.name), p.x, p.y);
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && inDisc(j.at, j.radius, x, y) && canvas.data[(y * W + x) * 4 + 3] === 255;
  const [bx, by, bw, bh] = capBox(j.at, j.radius);
  const out = newRaster(bw + 2 * UNDER_PAD, bh + 2 * UNDER_PAD);
  let px = 0;
  for (let y = by; y < by + bh; y++) {
    for (let x = bx; x < bx + bw; x++) {
      let inner = true;
      for (let dy = -1; dy <= 1 && inner; dy++) for (let dx = -1; dx <= 1 && inner; dx++) inner = solid(x + dx, y + dy);
      if (!inner) continue;
      const s = (y * W + x) * 4;
      out.data.set(canvas.data.subarray(s, s + 4), ((y - by + UNDER_PAD) * out.width + (x - bx + UNDER_PAD)) * 4);
      px++;
    }
  }
  return { box: [bx - UNDER_PAD, by - UNDER_PAD, out.width, out.height], image: out, px };
}

/** Why a joint is not read, or null when it is: its bone is not in rig.json with a parent, no slot of rig.json shows one of its limb's parts, or its disc holds no opaque art. */
export function sweepUnread(j: SweepJoint, rig: Record<string, unknown>, limbSlots: readonly string[], underPx: number): string | null {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const own = bones.find((b) => b.name === j.bone);
  if (own === undefined || typeof own.parent !== 'string' || own.parent === '') return `"${j.bone}" is not a bone of rig.json with a parent, so there is no bone the joint's art can stay on while it turns`;
  if (limbSlots.length === 0) return `no slot of rig.json shows a part of limb "${j.limb}", so there is no limb to draw the joint's art under`;
  if (underPx === 0) return `the disc of radius ${j.radius} px about [${j.at.join(', ')}] holds no pixel of limb "${j.limb}"'s parts at rest that is opaque (alpha 255) with its eight neighbours, so a gap the bend opens cannot be seen against the joint's art`;
  return null;
}

/** The setup pose's world transform of every bone `rig.json` declares (rigc's `computeExactFrameTransforms`, through `src/coords.ts`). */
export function setupWorld(rig: Record<string, unknown>): Map<string, BoneTransform> {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const posable: Parameters<typeof computeExactFrameTransforms>[0][number][] = bones.map((b) => ({
    name: String(b.name),
    ...(typeof b.parent === 'string' && b.parent !== '' ? { parent: b.parent } : {}),
    ...Object.fromEntries((['x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY'] as const).filter((k) => typeof b[k] === 'number').map((k) => [k, b[k] as number])),
    ...(typeof b.inherit === 'string' ? { inherit: b.inherit } : {}),
  }));
  return computeExactFrameTransforms(posable);
}

/**
 * Issue #557: the direction the contour step is read across — the upper
 * segment's, from its bone's origin to the joint's bone's origin at the setup
 * pose (the first of the two directions `src/limbs.ts` `jointLine` sums), as a
 * unit vector in rig px, y down: the Spine world's difference with its y
 * turned. The upper segment does not move while the joint bends, so lines
 * across it are the same lines at every pose. Null when either bone is not in
 * `rig.json` or the two origins coincide.
 */
export function sweepAxis(rig: Record<string, unknown>, j: Pick<SweepJoint, 'bone' | 'upperBone'>): [number, number] | null {
  if (j.upperBone === undefined || j.upperBone === null) return null;
  const world = setupWorld(rig);
  const up = world.get(j.upperBone);
  const me = world.get(j.bone);
  if (up === undefined || me === undefined) return null;
  const dx = me.worldX - up.worldX;
  const dy = up.worldY - me.worldY;
  const l = edgeLength(dx, dy);
  return l === 0 ? null : [dx / l, dy / l];
}

/** Issue #557: how far the contour step's lines run out from the axis, in cap radii — past the limb's edge on either side, which lies at one radius. */
export const STEP_REACH_RADII = 2;

/**
 * Issue #557: the contour step at a bent pose — the step the eye sees in the
 * limb's outline where the cut meets it. On the frame `image` (rigc's render,
 * over `background`), lines across the limb perpendicular to `axis` (rig px,
 * unit, y down) at every frame pixel along it from one cap radius before the
 * joint line to one radius past it; on each, from the axis outward on each
 * side, the silhouette's extent: the distance, in rig px, of the first sample
 * whose largest channel lies within {@link SEAM_PX_LEVEL} of the background
 * (samples one frame pixel apart, out to {@link STEP_REACH_RADII} radii; a
 * sample is the frame pixel `map` carries the rig point onto, nearest). The
 * step on a side is the largest change in that extent between two adjacent
 * lines, to 3 places. `left` is the side the cap's `short_px` calls left
 * (across the axis at or above 0, `src/limbs.ts` `jointOffsets`), `right` the
 * other. A straight full limb reads about one frame pixel — the sampling's
 * own; a notch the bend opens in the outline reads its depth.
 */
export function contourStep(image: Raster, background: readonly number[], map: ScaleTranslate, at: readonly [number, number], axis: readonly [number, number], radius: number): { left: number; right: number } {
  const d = 1 / map.sx;
  const across: [number, number] = [-axis[1], axis[0]];
  const solid = (px: number, py: number): boolean => {
    const fx = Math.round(map.sx * (px - 0.5) + map.tx);
    const fy = Math.round(map.sy * (py - 0.5) + map.ty);
    if (fx < 0 || fy < 0 || fx >= image.width || fy >= image.height) return false;
    const o = (fy * image.width + fx) * 4;
    return Math.max(Math.abs(image.data[o] - background[0]), Math.abs(image.data[o + 1] - background[1]), Math.abs(image.data[o + 2] - background[2])) > SEAM_PX_LEVEL;
  };
  const along = Math.floor(radius * map.sx);
  const out = Math.ceil(STEP_REACH_RADII * radius * map.sx);
  const extent = (k: number, side: 1 | -1): number => {
    const cx = at[0] + k * d * axis[0];
    const cy = at[1] + k * d * axis[1];
    let m = 0;
    while (m <= out && solid(cx + side * m * d * across[0], cy + side * m * d * across[1])) m++;
    return m * d;
  };
  const step = (side: 1 | -1): number => {
    let best = 0;
    let prev = extent(-along, side);
    for (let k = -along + 1; k <= along; k++) {
      const e = extent(k, side);
      best = Math.max(best, Math.abs(e - prev));
      prev = e;
    }
    return round3(best);
  };
  return { left: step(1), right: step(-1) };
}

/**
 * The throwaway copy (see {@link SWEEP_LINE}): `rig` with one underlay slot per
 * read joint — a region on the parent of the joint's bone, centred on its box
 * and turned back by that bone's world rotation so it is drawn upright, as
 * `src/rig.ts` places a region (rig-c's frames, through `src/coords.ts`) —
 * just before the first slot of the joint's limb; `motion` with its
 * animations replaced by one per read joint and angle, a `rotate` key on the
 * joint's bone held from 0 to the still's duration. `read[i]` is joint `i`'s
 * underlay, or null when it is not read; `files` the names, less `.png`, the
 * images directory already holds, which a slot's name avoids as it avoids the
 * slots ({@link underlaySlotName}). Returns the copy, the underlay slots (for
 * `--hide`) and their images, each named `<slot>.png`.
 */
export function sweepCopy(
  rig: Record<string, unknown>,
  motion: Record<string, unknown>,
  joints: readonly SweepJoint[],
  read: ReadonlyArray<{ box: [number, number, number, number]; image: Raster } | null>,
  limbSlots: (limb: string) => string[],
  stage: StageBox,
  rigH: number,
  files: ReadonlySet<string> = new Set(),
  charScale = 1,
): { rig: Record<string, unknown>; motion: Record<string, unknown>; slots: string[]; images: Array<[string, Raster]> } {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const world = setupWorld(rig);
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).map((s) => ({ ...s }));
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin: Record<string, unknown> = { ...(isRecord(skins.default) ? skins.default : {}) };
  const taken = new Set([...slots.map((s) => String(s.name)), ...files]);
  const added: string[] = [];
  const images: Array<[string, Raster]> = [];
  const animations: Record<string, unknown> = {};
  joints.forEach((j, i) => {
    const u = read[i];
    if (u === null) return;
    const parent = String((bones.find((b) => b.name === j.bone) as Record<string, unknown>).parent);
    const m = world.get(parent) as BoneTransform;
    const name = underlaySlotName(j.part, taken);
    taken.add(name);
    const [x, y] = toBoneLocal(m, stage.x + charScale * (u.box[0] + u.box[2] / 2), stage.y + charScale * cropToSpineY(u.box[1] + u.box[3] / 2, rigH));
    const turn = normaliseDegrees(-m.worldRotation);
    const scaled = charScale === 1 ? {} : { scaleX: charScale, scaleY: charScale };
    const safeFile = `${name.replaceAll(':', '.')}.png`;
    skin[name] = { [name]: turn === 0 ? { image: safeFile, x, y, ...scaled } : { image: safeFile, x, y, rotation: turn, ...scaled } };
    const mine = new Set(limbSlots(j.limb));
    slots.splice(slots.findIndex((s) => mine.has(String(s.name))), 0, { name, bone: parent, attachment: name });
    added.push(name);
    images.push([safeFile, u.image]);
    for (const a of sweepAngles(j.range)) {
      animations[sweepAnimationName(j.part, a)] = { duration: STILL_DURATION, loop: false, tracks: [{ bone: j.bone, property: 'rotate', keys: [{ t: 0, v: [a] }, { t: STILL_DURATION, v: [a] }] }] };
    }
  });
  return { rig: { ...rig, slots, skins: { ...skins, default: skin } }, motion: { ...motion, animations }, slots: added, images };
}

/** One pose of a joint: the angle from rest and the rest-pose seam's figures read there ({@link SWEEP_LINE}). */
export interface SweepPose {
  degrees: number;
  status: 'PASS' | 'FAIL';
  mean: number;
  px_over_40: number;
  px_over_80: number;
  rig_px_over_40: number;
  /**
   * Issue #557, written only for a joint whose cap record carries `short_px`:
   * the contour step at this pose ({@link contourStep}), rig px, per side of
   * the limb. A reading, never a bar; a full cap's row prints it and writes
   * what it wrote.
   */
  step_px?: { left: number; right: number };
}

/** One joint's row: its limb record, its disc, how many of the joint's own art pixels the disc holds, and each pose — or, not read, why. */
export interface SweepRow {
  part: string;
  limb: string;
  segment: number;
  joint: string;
  bone: string;
  range: [number, number];
  at: [number, number];
  radius: number;
  /** Issues #360 and #598: written only for a joint whose cap is `cap_shape: "disc"` or `"ball"`, held to no pixel over the level in its disc. */
  shape?: 'disc' | 'ball';
  under_px: number;
  status: 'PASS' | 'FAIL';
  poses: SweepPose[];
  unread?: string;
}

/** `check.json`'s `SEAM_OVER_RANGE`: the frame scale the counts are divided by (null when no joint was read), the physics constraints left out, the bar, and one row per joint. */
export interface SweepLine {
  status: 'PASS' | 'FAIL';
  frame_scale: number | null;
  physics_left_out: number;
  bar: { mean: number; rig_px_over_40: number; level: number };
  joints: SweepRow[];
}

/**
 * The line from the renders: `frames(animation)` gives the pose's two frame
 * sets, with the joints' art under the limb (`under`) and without it (`bare`).
 * Every set is on one grid over one background, or the line is refused
 * (`CHECK_SEAM_OVER_RANGE`): the figures compare them pixel for pixel. Each
 * pose that fails {@link seamFails}, and each joint not read, adds one
 * `CHECK_SEAM_OVER_RANGE` problem naming the joint and the angle.
 */
export function sweepLine(
  joints: readonly SweepJoint[],
  underPx: readonly number[],
  unread: ReadonlyArray<string | null>,
  frames: (animation: string) => { under: FrameSet; bare: FrameSet },
  physicsLeftOut: number,
  problems: Problem[],
  step: (j: SweepJoint, bare: FrameSet) => { left: number; right: number } | null = () => null,
  printed: Map<string, { left: number; right: number }> = new Map(),
  charScale = 1,
): SweepLine {
  const seen: { grid: FrameSet | null } = { grid: null };
  const rows: SweepRow[] = joints.map((j, i) => {
    const object = (at: string): string => `joint "${j.joint}" (config.limbs.${j.limb} segment ${j.segment}, part "${j.part}", bone "${j.bone}") ${at}`;
    const head = { part: j.part, limb: j.limb, segment: j.segment, joint: j.joint, bone: j.bone, range: j.range, at: j.at, radius: j.radius, ...(j.shape === undefined ? {} : { shape: j.shape }), under_px: underPx[i] };
    const why = unread[i];
    if (why !== null) {
      problems.push({ code: `CHECK_${SWEEP_LINE}`, object: object(`over its range [${j.range.join(', ')}]`), detail: `is not read: ${why}; a joint not read is not a pass` });
      return { ...head, ...checkRow('SEAM_OVER_RANGE.joints', 'part', false, [j.part]), status: 'FAIL', poses: [], unread: why };
    }
    const poses: SweepPose[] = sweepAngles(j.range).map((a) => {
      const { under, bare } = frames(sweepAnimationName(j.part, a));
      for (const s of [under, bare]) {
        const first: FrameSet = seen.grid ?? s;
        if (!sameViewport(first.viewport, s.viewport) || first.background.join(',') !== s.background.join(',')) {
          refuseIfAny([
            {
              code: `CHECK_${SWEEP_LINE}`,
              object: `the render of "${sweepAnimationName(j.part, a)}"${s === under ? '' : ' with the underlays hidden'}`,
              detail: `is on ${JSON.stringify(s.viewport)} over ${JSON.stringify(s.background)}; the sweep's first render is on ${JSON.stringify(first.viewport)} over ${JSON.stringify(first.background)}, and the two renders of a pose are compared pixel for pixel`,
            },
          ]);
        }
        seen.grid = first;
      }
      const vp = bare.viewport;
      const f = seamFigures(under.frames[0].image, bare.frames[0].image, { x: 0, y: 0, width: vp.pixelWidth, height: vp.pixelHeight }, vp, bare.background, { sx: 1, sy: 1, tx: 0, ty: 0 });
      const mean = round3(f.mean);
      const scale = round6(charScale * vp.scale);
      // Issues #360 and #598: a disc or ball cap promises the disc covered at every pose, so one pixel over the level there is a FAIL of its own.
      const discFail = j.shape !== undefined && f.over40 > 0 && !seamFails(mean, f.over40, scale);
      const fail = seamFails(mean, f.over40, scale) || discFail;
      if (discFail) {
        problems.push({
          code: `CHECK_${SWEEP_LINE}`,
          object: object(`bent ${a}°`),
          detail:
            `${f.over40} frame px over ${SEAM_PX_LEVEL} (${f.over80} over ${SEAM_PX_LEVEL_HIGH}) at frame scale ${scale}, mean |d| ${mean}/255, against the same pose with the joint's own art drawn under the limb (${underPx[i]} px, the disc of radius ${j.radius} px about [${j.at.join(', ')}]); ` +
            `the cap is cap_shape "${j.shape}", which promises the disc covered at every pose${j.shape === 'ball' ? ', on both sides of the joint line' : ''} — no pixel of it over ${SEAM_PX_LEVEL}, under the rest-pose seam's bar as well — and the bend shows what lies behind the limb there: a cap pixel the art did not give ("limb cap:" counts them as missing), or a pixel cleared from "${j.part}" after assemble wrote it`,
        });
      } else if (fail) {
        problems.push({
          code: `CHECK_${SWEEP_LINE}`,
          object: object(`bent ${a}°`),
          detail:
            `mean |d| ${mean}/255 and ${f.over40} frame px over ${SEAM_PX_LEVEL} (${f.over80} over ${SEAM_PX_LEVEL_HIGH}) at frame scale ${scale}, ${seamRigPxText(f.over40, scale)} rig px (the count / s²), against the same pose with the joint's own art drawn under the limb (${underPx[i]} px, the disc of radius ${j.radius} px about [${j.at.join(', ')}]); ` +
            `mean <= ${SEAM_MEAN_BAR.toFixed(1)} and <= ${SEAM_PX_BAR} rig px over ${SEAM_PX_LEVEL} are required, the rest-pose seam's bar — the bend uncovers the joint, and a cap that covers the turn (the limb's art within that radius on the upper side of the joint line, carried by "${j.part}") keeps it covered`,
        });
      }
      // Issue #557: the contour step on the bent frame — a reading, recorded only where the cap is short.
      const st = step(j, bare);
      if (st !== null) printed.set(`${j.part} ${a}`, st);
      return { ...checkRow('SEAM_OVER_RANGE.joints[].poses', 'part', fail, [j.part]), degrees: a, status: fail ? 'FAIL' : 'PASS', mean, px_over_40: f.over40, px_over_80: f.over80, rig_px_over_40: Number(seamRigPxText(f.over40, scale)), ...(st === null || j.short === undefined ? {} : { step_px: st }) };
    });
    return { ...head, ...checkRow('SEAM_OVER_RANGE.joints', 'part', poses.some(p => p.status === 'FAIL'), [j.part]), status: poses.some((p) => p.status === 'FAIL') ? 'FAIL' : 'PASS', poses };
  });
  const g = seen.grid;
  return {
    status: rows.some((r) => r.status === 'FAIL') ? 'FAIL' : 'PASS',
    frame_scale: g === null ? null : round6(charScale * g.viewport.scale),
    physics_left_out: physicsLeftOut,
    bar: { mean: SEAM_MEAN_BAR, rig_px_over_40: SEAM_PX_BAR, level: SEAM_PX_LEVEL },
    joints: rows,
  };
}

// ---------------------------------------------------------------------------
// the seam over every animation (issue #493; the line is {@link MOTION_SEAM_LINE}'s)
// ---------------------------------------------------------------------------



/** The seam reading's scratch build and renders, under `--out`; removed before the stage returns. */
export const MOTION_SEAM_SCRATCH = '_seam_motion';
export const MOTION_SEAM_DIR = 'seam_motion';

/** rig-c's seam reading: the file it writes in each set's directory, and its format tag. */
export const SEAM_READING_FILE = 'seam.json';
export const SEAM_READING_SPEC = 'rigc-seam/1';

/** The floor as the console and `check.json` state it. */
export const MOTION_SEAM_FLOOR = "a frame opens when its gap or its ghost holds more cells than its box is long (rig-c's cell, its box's longer side) — thicker than one cell; a crack one cell deep is the half-opacity cut moving by less than a cell, and is not reported";

/** One declared pair: the two slots, and every declaration that names it. */
export interface MotionSeamPair {
  /** `"<a>|<b>"`, the two slots in the order declared first. */
  pair: string;
  a: string;
  b: string;
  declared: string[];
  /** Explicit limb joint labels or a proven body root's bone; never inferred for arbitrary seams. */
  joints?: string[];
  /** Why the pair is not read: a slot `rig.json` does not have. */
  unread?: string;
  /** Issue #686: segment-zero provenance and its immediate named body carrier. */
  root?: { limb: string; bone: string; parent: string };
}

/** Stock setup-only seam rows: banded > 0, not distance or mesh influence, proves alpha overlap. */
export interface MotionRootSetupRow {
  pair: string;
  drawn: number;
  banded: number;
  status: 'read' | 'skip';
}

/** Eligible, readable setup drawings with no overlap band: not a measured root. */
export interface MotionUnmeasuredRoot {
  limb: string;
  bone: string;
  parent: string;
  part: string;
  candidates: string[];
  reason: string;
}

export interface MotionSeamSelection {
  pairs: MotionSeamPair[];
  unmeasuredRoots: MotionUnmeasuredRoot[];
}

/** One pair in one animation, as the floor reads rigc's file. */
export interface MotionSeamRow {
  pair: string;
  animation: string;
  /** Report-only core connectivity, independent of raw counts and verdicts. */
  joint_contact?: JointContactReading;
  /** rigc's: `skip` when no frame has a band to read — nothing measured, not a seam that held. */
  status: 'read' | 'skip';
  /** Frames both slots draw, and of those the frames read (rigc's `drawn`, `banded`). */
  drawn: number;
  banded: number;
  /** The frames over the floor, ascending: the warning's frames. */
  opens: number[];
  /** Beside `opens`: gapOpen plus UNDER-owned ghost on roots; legacy maximum elsewhere. */
  px: number[];
  /** Maximum gated/warned count over the unchanged one-cell floor. */
  max_px: number;
  /** The frames rigc names open whose every opening is one cell thick: under the floor, not reported. */
  under_floor: number[];
  /** New roots only: the worst above-floor hit, retaining rigc's cell and world box. */
  worst?: MotionSeamHit & { kind: 'gap' | 'ghost' | 'gapOpen' | 'underGhost' | 'gapOpen+underGhost' };
  /** Exact stock partitions and the resolved UNDER owner, retained even below the floor. */
  cells?: MotionRootCells[];
  /** Same-render posed evidence on every played non-root WARN. */
  pose_at_worst?: SeamPoseAtWorst;
}

/** Existing pairs warn; new body roots alone can FAIL. Unavailable readings are named SKIP, never measured zero. */
export interface MotionSeamLine {
  status: 'WARN' | 'CLEAR' | 'SKIP' | 'FAIL';
  reason?: string;
  fps: number;
  floor: string;
  pairs: MotionSeamPair[];
  animations: string[];
  /** Existing non-root rows with a frame over the floor: the WARN lines. */
  warnings: number;
  rows: MotionSeamRow[];
  /** Physics-only reference worlds (issue #591); do not participate in warnings or bars. */
  worlds?: MotionSeamWorlds;
  /** Selected body-root pairs and named zero-band roots; existing internal seams remain warnings. */
  roots?: { status: 'PASS' | 'FAIL' | 'SKIP'; mode: 'gap-open+under-ghost'; ghost_owner: 'resolved-draw-order'; pairs: string[]; failed: number; reason?: string; unmeasured?: MotionUnmeasuredRoot[] };
  /** Issue #941: written only under the requirements file's `seam_over_motion.required: true` ({@link motionSeamRequired}). */
  required?: MotionSeamRequired;
}

/** Issue #941: the refusal's code — background on a frame of a declared pair, or a pair or line not measured, under `seam_over_motion.required`. */
export const MOTION_SEAM_REQUIRED_CODE = 'CHECK_SEAM_OVER_MOTION_REQUIRED';

/** The class a declared pair is named by in the required bar: a proven body root, a limb joint below segment 0, or a declaration (`seam` requirement, `motion_seams`). */
export type MotionSeamClass = 'body-root' | 'internal-joint' | 'explicit';

/** Issue #941: one pair in one animation as the background bar read it — every frame of the set, by rigc's `gapOpen`. */
export interface MotionBackgroundRow {
  pair: string;
  animation: string;
  /** Frames in the set: every frame `i / fps`, `i = 0..round(duration * fps)` (frames.json `sampled`, stride 1). */
  frames: number;
  status: 'read' | 'skip';
  drawn: number;
  banded: number;
  /** rigc's `gapOpen` hits with a cell: background inside the carried setup-overlap band, alpha 0 in the whole skeleton composite. */
  hits: Array<MotionSeamHit & { time: number; cells?: MotionOpenCell[] }>;
}

/** Setup slot names are retained verbatim; classification uses the manifest's witnessed slot mapping. */
export interface MotionOpenCell {
  x: number;
  y: number;
  setupTop: string | null;
  setupUnder: string | null;
  class: 'figure' | 'background' | 'other';
}

export interface MotionOpenFrame extends MotionSeamHit {
  animation: string;
  time: number;
  classes: { figure: number; background: number; other: number };
  cells_index: number;
}

export interface MotionCellFrame extends MotionSeamHit {
  pair: string;
  animation: string;
  time: number;
  cells: MotionOpenCell[];
}

export const MOTION_CELLS_FILE = 'seam-cells.json';
export interface MotionCellSidecar {
  spec: 'rig-parts-seam-cells/1';
  frames: MotionCellFrame[];
}

/** Issue #941: `SEAM_OVER_MOTION`'s `required` block. The bar is 0 background cells on every frame read; it never SKIPs. */
export interface MotionSeamRequired {
  status: 'PASS' | 'FAIL';
  mode: 'gap-open';
  bar_px: 0;
  /** Every declared pair, its class, and the frames read over every animation. */
  pairs: Array<{ pair: string; class: MotionSeamClass; frames: number; background_frames: number; max_px: number; open_frames?: MotionOpenFrame[] }>;
  /** How many refusals the bar added. */
  failed: number;
  cells?: { path: string; sha256: string };
}

/** A declared pair's class: a proven root first, then a limb joint, otherwise its explicit declaration. */
export function motionSeamClass(p: MotionSeamPair): MotionSeamClass {
  if (p.root !== undefined) return 'body-root';
  return p.declared.some((d) => d.startsWith('config.limbs.')) ? 'internal-joint' : 'explicit';
}

/**
 * Issue #941: every pair's `gapOpen` over every frame of one `rigc render --seam` run, beside {@link readMotionSeams}
 * (which keeps its own reading). Refuses (`FRAMES_SIDECAR`), every problem at once, a set that is not every frame at
 * the rate asked (stride 1, written = sampled), a file that is not the animation's or the rate's, a pair out of the
 * flag's order, and a `gapOpen` of the wrong shape — unavailable is never a measured zero.
 */
export function readMotionSeamBackground(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], cellSlots?: ReadonlyMap<string, string>): MotionBackgroundRow[] {
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => { problems.push({ code: 'FRAMES_SIDECAR', object, detail }); };
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const rows: MotionBackgroundRow[] = [];
  for (const animation of animations) {
    const set = sets.find((x) => x.animation === animation);
    if (set === undefined || typeof set.dir !== 'string') { bad(join(dir, 'frames.json'), `names no frame set for animation ${JSON.stringify(animation)}; \`rigc render --seam\` over the build writes one per animation`); continue; }
    if (set.fps !== fps || set.stride !== 1 || typeof set.sampled !== 'number' || set.written !== set.sampled || !Number.isSafeInteger(set.sampled) || set.sampled < 1) {
      bad(join(dir, 'frames.json') + ' set ' + JSON.stringify(animation), `is fps ${JSON.stringify(set.fps)}, sampled ${JSON.stringify(set.sampled)}, written ${JSON.stringify(set.written)}, stride ${JSON.stringify(set.stride)}; every frame at ${fps} fps (stride 1, written = sampled) is required — a sample is not every frame`);
      continue;
    }
    const path = join(dir, set.dir, SEAM_READING_FILE);
    const file = readJson(path, problems);
    if (file === null) continue;
    if (file.spec !== SEAM_READING_SPEC || file.animation !== animation || file.fps !== fps) { bad(path, `is ${JSON.stringify(file.spec)} for ${JSON.stringify(file.animation)} at ${JSON.stringify(file.fps)} fps; "${SEAM_READING_SPEC}" for ${JSON.stringify(animation)} at ${fps} fps is required`); continue; }
    const read = Array.isArray(file.pairs) ? file.pairs : [];
    if (read.length !== pairs.length) bad(path, `holds ${read.length} pair(s); the ${pairs.length} asked for, in the flag's order, are required`);
    pairs.forEach((want, i) => {
      const p = read[i];
      const at = `${path} pairs[${i}]`;
      if (!isRecord(p) || p.a !== want.a || p.b !== want.b) { bad(at, `is ${JSON.stringify(isRecord(p) ? `${String(p.a)}|${String(p.b)}` : p)}; "${want.pair}", the flag's entry ${i}, is required`); return; }
      const open = p.gapOpen;
      const frames = isRecord(open) && Array.isArray(open.frames) ? open.frames : null;
      if (cellSlots !== undefined) {
        for (const kind of ['gapOpen', 'gapCovered'] as const) {
          const reading = p[kind];
          if (!isRecord(reading) || !Array.isArray(reading.frames)) { bad(`${at} ${kind}`, 'requires frames when --seam-cells was requested'); continue; }
          if (kind === 'gapCovered') for (const [index, hit] of reading.frames.entries()) readMotionOpenCells(hit, `${at} ${kind}.frames[${index}]`, cellSlots, bad);
          if (reading.worst !== null) readMotionOpenCells(reading.worst, `${at} ${kind}.worst`, cellSlots, bad);
        }
      }
      const hits = frames === null ? [] : frames.flatMap((h) => isRecord(h) && Number.isSafeInteger(h.index) && typeof h.index === 'number' && h.index >= 0 && h.index < (set.sampled as number) &&
        Number.isSafeInteger(h.px) && typeof h.px === 'number' && h.px > 0 && typeof h.cell === 'number' && h.cell > 0 && typeof h.time === 'number' && Number.isFinite(h.time) &&
        Array.isArray(h.box) && h.box.length === 4 && h.box.every((v) => typeof v === 'number' && Number.isFinite(v))
        ? [{ index: h.index, px: h.px, cell: h.cell, time: h.time, box: [h.box[0], h.box[1], h.box[2], h.box[3]] as [number, number, number, number],
          ...(cellSlots === undefined ? {} : { cells: readMotionOpenCells(h, `${at} gapOpen frame ${h.index}`, cellSlots, bad) }) }] : []);
      if ((p.status !== 'read' && p.status !== 'skip') || typeof p.drawn !== 'number' || typeof p.banded !== 'number' || frames === null || hits.length !== frames.length || new Set(hits.map((h) => h.index)).size !== hits.length) {
        bad(`${at} gapOpen`, 'requires { frames: [{ index, time, px > 0, cell, box }…] } on every pair, one hit per frame, as rigc-seam/1 writes it from rig-c 2.69.0 — unavailable is not zero background');
        return;
      }
      rows.push({ pair: want.pair, animation, frames: set.sampled as number, status: p.status, drawn: p.drawn, banded: p.banded, hits });
    });
  }
  refuseIfAny(problems);
  return rows;
}

/** Unavailable cell evidence is refused before any report is emitted. */
function readMotionOpenCells(hit: unknown, at: string, slots: ReadonlyMap<string, string>, bad: (object: string, detail: string) => void): MotionOpenCell[] {
  if (!isRecord(hit) || !Number.isSafeInteger(hit.px) || typeof hit.px !== 'number' || hit.px <= 0 || !Array.isArray(hit.cells) || hit.cells.length !== hit.px) {
    bad(at, 'requires cells.length === px > 0 when --seam-cells was requested; unavailable is not zero');
    return [];
  }
  const cells: MotionOpenCell[] = [];
  for (const [index, cell] of hit.cells.entries()) {
    if (!isRecord(cell) || typeof cell.x !== 'number' || !Number.isFinite(cell.x) || typeof cell.y !== 'number' || !Number.isFinite(cell.y) ||
        !(cell.setupTop === null || typeof cell.setupTop === 'string' && cell.setupTop.length > 0) ||
        !(cell.setupUnder === null || typeof cell.setupUnder === 'string' && cell.setupUnder.length > 0) ||
        cell.setupTop === null && cell.setupUnder !== null || cell.setupTop !== null && cell.setupTop === cell.setupUnder) {
      bad(`${at}.cells[${index}]`, `requires finite world-centre x/y and distinct setup slot names or null (a null top requires null under); found ${JSON.stringify(cell)}`);
      continue;
    }
    cells.push({ ...checkSlotRow('seam_cells.frames[].cells', false, cell.setupTop ?? '', slots),
      x: cell.x, y: cell.y, setupTop: cell.setupTop, setupUnder: cell.setupUnder, class: cell.setupTop === null ? 'background' : slots.has(cell.setupTop) ? 'figure' : 'other' });
  }
  return cells;
}

/**
 * Issue #941: the bar `seam_over_motion.required: true` declares — 0 background cells (rigc's `gapOpen`: gap cells
 * inside the carried setup-overlap band where the whole skeleton composite has alpha 0) on every frame of every
 * animation, for every declared pair: body-root, internal-joint and explicit. No floor, no sample. A line or a pair
 * that measured nothing is refused too, since a SKIP is never a pass. Problems are pushed, one per pair and
 * animation (with its worst frame) and one per pair or line not measured; the block is returned.
 */
export function motionSeamRequired(line: MotionSeamLine, rows: readonly MotionBackgroundRow[], requirements: string, problems: Problem[], cellEvidence: MotionCellSidecar = { spec: 'rig-parts-seam-cells/1', frames: [] }): MotionSeamRequired {
  const before = problems.length;
  const why = `${requirements} declares seam_over_motion.required: true, so 0 background px is required on every frame of every declared seam pair`;
  const refuse = (object: string, detail: string): void => { problems.push({ code: MOTION_SEAM_REQUIRED_CODE, object, detail }); };
  if (line.status === 'SKIP' && line.rows.length === 0 && line.pairs.every((p) => p.unread === undefined)) {
    refuse(MOTION_SEAM_LINE, `is SKIP — ${String(line.reason)}; nothing was measured, which is not a pass: ${why}. Declare the pairs (config.limbs, config.motion_seams, a --requirements seam) and an animation, or drop the declaration`);
  }
  const out: MotionSeamRequired['pairs'] = [];
  for (const p of line.pairs) {
    const cls = motionSeamClass(p);
    const label = `${cls} seam "${p.pair}"`;
    let frames = 0;
    let open = 0;
    let max = 0;
    const openFrames: MotionOpenFrame[] = [];
    if (p.unread !== undefined) refuse(label, `is not read — ${p.unread}; ${why}`);
    else for (const animation of line.animations) {
      const r = rows.find((x) => x.pair === p.pair && x.animation === animation);
      if (r === undefined || r.status !== 'read' || r.banded === 0) {
        refuse(`${label} in "${animation}"`, `${r === undefined ? 'has no returned reading' : `rigc read no band on any of the ${r.drawn} frame(s) both slots draw (status ${r.status})`}; not measured is not a pass: ${why}`);
        continue;
      }
      frames += r.frames;
      open += r.hits.length;
      if (r.hits.length === 0) continue;
      for (const hit of r.hits) if (hit.cells !== undefined) {
        const cellsIndex = cellEvidence.frames.length;
        cellEvidence.frames.push({ ...checkRow('seam_cells.frames', 'pair', false, [p.a, p.b]), pair: p.pair,
          animation, index: hit.index, time: hit.time, px: hit.px, cell: hit.cell, box: hit.box, cells: hit.cells });
        const classes = motionCellClasses(hit.cells);
        openFrames.push({ ...checkRow('SEAM_OVER_MOTION.required.pairs[].open_frames', 'pair', false, [p.a, p.b]),
          animation, index: hit.index, time: hit.time, px: hit.px, cell: hit.cell, box: hit.box, classes, cells_index: cellsIndex });
      }
      const worst = r.hits.reduce((b, h) => (h.px > b.px || (h.px === b.px && h.index < b.index) ? h : b));
      max = Math.max(max, worst.px);
      refuse(`${label} in "${animation}" at frame ${worst.index} (t = ${worst.time}s)`,
        `background on ${r.hits.length} of ${r.frames} frame(s) read ${frameRuns(r.hits.map((h) => h.index))}: found ${worst.px} px (rigc gapOpen cells of ${worst.cell} world units, world box [${worst.box.join(', ')}]) on the worst frame, 0 required; ${why}`);
    }
    out.push({ ...checkRow('SEAM_OVER_MOTION.required.pairs', 'pair', open > 0, [p.a, p.b]), pair: p.pair, class: cls, frames, background_frames: open, max_px: max,
      ...(openFrames.length === 0 ? {} : { open_frames: openFrames }) });
  }
  const failed = problems.length - before;
  return { status: failed === 0 ? 'PASS' : 'FAIL', mode: 'gap-open', bar_px: 0, pairs: out, failed,
    ...(cellEvidence.frames.length === 0 ? {} : { cells: { path: MOTION_CELLS_FILE, sha256: hashMotionSeamCellSidecar(cellEvidence) } }) };
}

/** The inline partition counts the same cells as the sidecar, including unresolved setup slots. */
function motionCellClasses(cells: readonly MotionOpenCell[]): MotionOpenFrame['classes'] {
  const counts = { figure: 0, background: 0, other: 0 };
  for (const cell of cells) counts[cell.class]++;
  return counts;
}

/** Refuse broken evidence links and partitions rather than silently consuming partial evidence. */
export function readMotionSeamCellSidecar(dir: string, required: MotionSeamRequired, chunkBytes = 8 * 1024 * 1024): MotionCellSidecar | null {
  if (required.cells === undefined) return null;
  const bad = (object: string, detail: string): never => {
    refuseIfAny([{ code: 'FRAMES_SIDECAR', object, detail }]);
    throw new Error('unreachable');
  };
  const reference = required.cells;
  if (reference.path !== MOTION_CELLS_FILE || !/^[a-f0-9]{64}$/.test(reference.sha256)) bad('SEAM_OVER_MOTION.required.cells', 'requires relative seam-cells.json path and a SHA-256 digest');
  const path = join(dir, reference.path);
  // Streamed frame-by-frame scan: hashes file chunks without building one whole-file
  // string, verifies the canonical rig-parts-seam-cells/1 frame layout, and summarizes
  // each frame's cells as it streams through the file.
  const summaries = scanMotionSeamCellSidecarFile(path, reference.sha256, bad, chunkBytes);
  const seen = new Set<number>();
  for (const pair of required.pairs) for (const frame of pair.open_frames ?? []) {
    const at = `${path} frames[${frame.cells_index}]`;
    const summary = Number.isSafeInteger(frame.cells_index) && frame.cells_index >= 0 ? summaries[frame.cells_index] : undefined;
    const read = summary?.frame;
    if (summary === undefined || read === undefined || seen.has(frame.cells_index) ||
        read.pair !== pair.pair || read.animation !== frame.animation || read.index !== frame.index || read.time !== frame.time || read.px !== frame.px || read.cell !== frame.cell ||
        JSON.stringify(read.box) !== JSON.stringify(frame.box) || summary.cellsLength !== frame.px) {
      bad(at, 'requires one matching pair-frame with cells.length === gapOpen px; unavailable is not zero');
      continue;
    }
    seen.add(frame.cells_index);
    if (!summary.cellsValid) {
      bad(at, 'requires finite world centres, setup names and figure/background/other classes');
    }
    const classes = summary.classes;
    // Every cell in the sidecar frame was checked and tallied during the streamed
    // scan before its cell array was replaced by an on-demand slice reader, so
    // peak string length and retained heap stay bounded by a single frame.
    if (!frame.classes || !Object.values(frame.classes).every(n => Number.isSafeInteger(n) && n >= 0) ||
        frame.classes.figure + frame.classes.background + frame.classes.other !== frame.px ||
        frame.classes.figure !== classes.figure || frame.classes.background !== classes.background || frame.classes.other !== classes.other) {
      bad(at, `inline figure/background/other counts ${JSON.stringify(frame.classes)} must sum to gapOpen px ${frame.px} and match sidecar ${JSON.stringify(classes)}`);
    }
  }
  if (seen.size !== summaries.length) {
    bad(path, `has ${summaries.length} frame(s); inline rows reference ${seen.size} distinct frame(s)`);
  }
  // Every cell and its pair/frame identity was checked above after the digest matched.
  return {
    spec: 'rig-parts-seam-cells/1',
    frames: summaries.map(s => s.frame),
  };
}

/** Publish check.json and its cell evidence together, restoring previous bytes on refusal. */
export function publishMotionSeamCells(dir: string, required: MotionSeamRequired | undefined, evidence: MotionCellSidecar, publish: () => void, onChunk?: (chunk: string, index: number) => void): void {
  const path = join(dir, MOTION_CELLS_FILE), check = join(dir, 'check.json');
  const previous = existsSync(path) ? readFileSync(path) : null;
  const previousCheck = existsSync(check) ? readFileSync(check) : null;
  try {
    if (required?.cells !== undefined) {
      writeMotionSeamCellSidecar(path, evidence, onChunk);
      readMotionSeamCellSidecar(dir, required);
    }
    publish();
    if (required?.cells === undefined) rmSync(path, { force: true });
  } catch (error) {
    if (previous === null) rmSync(path, { force: true });
    else writeFileSync(path, previous);
    if (previousCheck === null) rmSync(check, { force: true });
    else writeFileSync(check, previousCheck);
    throw error;
  }
}

/** Issue #941: the console line for the required block. */
export function motionSeamRequiredLine(r: MotionSeamRequired): string {
  const frames = r.pairs.reduce((n, p) => n + p.frames, 0);
  const classes = (['body-root', 'internal-joint', 'explicit'] as const).map((c) => `${r.pairs.filter((p) => p.class === c).length} ${c}`).join(', ');
  return `${MOTION_SEAM_LINE} required: ${r.status} — ${r.pairs.length} declared pair(s) (${classes}), ${frames} pair-frame(s) read, every frame of every animation: ${r.failed === 0 ? '0 background px on every frame' : `${r.failed} refusal(s)`}, bar 0 px (rigc gapOpen, no floor; seam_over_motion.required: true)`;
}

/** Complete selection: a valid zero setup band is named separately, never a fabricated pair or PASS. */
export function motionSeamSelectionWith(
  motionSeamProblems: typeof import('./motionseams.ts').motionSeamProblems,
  partsTagged: typeof import('./instruments.ts').partsTagged,
  ROOT_BONE: typeof import('./config.ts').ROOT_BONE,
  parts: PartsFile, seams: ReadonlyArray<{ name: string; part: string; neighbour: string }>, rig?: Record<string, unknown>, readSetup?: (candidates: readonly MotionSeamPair[]) => readonly MotionRootSetupRow[], requirementsMotionSeams?: readonly MotionSeamDeclaration[]): MotionSeamSelection {
  const out: MotionSeamPair[] = [];
  const unmeasuredRoots: MotionUnmeasuredRoot[] = [];
  const add = (a: string, b: string, declared: string, joint?: string): void => {
    const hit = out.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
    if (hit !== undefined) {
      hit.declared.push(declared);
      if (joint !== undefined && !hit.joints?.includes(joint)) (hit.joints ??= []).push(joint);
    } else out.push({ pair: `${a}|${b}`, a, b, declared: [declared], ...(joint === undefined ? {} : { joints: [joint] }) });
  };
  const limbs: string[] = [];
  for (const p of parts.parts) if (p.limb !== undefined && !limbs.includes(p.limb.name)) limbs.push(p.limb.name);
  for (const limb of limbs) {
    const segs = parts.parts.filter((p) => p.limb?.name === limb).sort((x, y) => (x.limb as LimbRecord).segment - (y.limb as LimbRecord).segment);
    for (let i = 1; i < segs.length; i++) {
      const lower = segs[i].limb as LimbRecord;
      add(segs[i - 1].name, segs[i].name, `config.limbs.${limb} segment ${lower.segment}${lower.joint === undefined ? '' : `, joint "${lower.joint}"`}`, lower.joint);
    }
  }
  for (const r of seams) add(r.part, r.neighbour, `requirement "${r.name}" (seam)`);
  if (parts.motion_seams !== undefined) {
    refuseIfAny(motionSeamProblems(parts.motion_seams, new Set(parts.parts.map(p => p.name)), 'parts.json motion_seams', 'CHECK_MOTION_SEAM_DECLARATION'));
    parts.motion_seams.forEach((r, i) => add(r.part, r.neighbour, `motion_seams[${i}]`));
  }
  if (requirementsMotionSeams !== undefined) {
    refuseIfAny(motionSeamProblems(requirementsMotionSeams, new Set(parts.parts.map(p => p.name)), 'requirements.motion_seams', 'REQUIREMENTS_RESOLVES'));
    requirementsMotionSeams.forEach((r, i) => add(r.part, r.neighbour, `requirements.motion_seams[${i}]`));
  }
  const candidates = rig === undefined ? [] : motionRootCandidates(partsTagged, ROOT_BONE, parts, rig);
  const selected: MotionSeamPair[] = [];
  if (candidates.length > 0) {
    const rows = readSetup?.(candidates);
    const problems: Problem[] = [];
    const bad = (object: string, detail: string): void => { problems.push({ code: 'CHECK_MOTION_SEAM_ROOT', object, detail }); };
    if (rows === undefined || rows.length !== candidates.length) {
      bad('body-root setup reading', 'requires one stock setup-only seam row per eligible candidate; found ' + (rows === undefined ? 'no reader' : rows.length) + ', required ' + candidates.length + '; unavailable is not zero overlap');
    } else {
      for (const candidate of candidates) {
        const matches = rows.filter(row => row.pair === candidate.pair);
        const row = matches[0];
        if (matches.length !== 1 || row.drawn !== 1 || (row.banded !== 0 && row.banded !== 1) || row.status !== (row.banded === 1 ? 'read' : 'skip')) {
          bad(candidate.pair, 'requires one setup frame with both drawings present and banded 0/1 matching status skip/read; the stock reading is missing, duplicate or unreadable');
        } else if (row.banded > 0) selected.push(candidate);
      }
    }
    // Missing, duplicate or undrawn data must refuse before a zero-band result exists.
    refuseIfAny(problems);
    for (const candidate of candidates) {
      const root = candidate.root;
      if (root === undefined || selected.some(p => p.root?.limb === root.limb) || unmeasuredRoots.some(p => p.limb === root.limb)) continue;
      const names = candidates.filter(p => p.root?.limb === root.limb).map(p => p.a);
      unmeasuredRoots.push({ ...root, part: candidate.b, candidates: names,
        reason: 'no setup band with ' + names.join('/') + ' — not measured' });
    }
  }
  for (const root of selected) {
    add(root.a, root.b, root.declared[0], root.root?.bone);
    const pair = out.find(p => (p.a === root.a && p.b === root.b) || (p.a === root.b && p.b === root.a));
    if (pair !== undefined) pair.root = root.root;
  }
  return { pairs: out, unmeasuredRoots };
}


/**
 * Only the immediate named carrier is eligible. Slot binding and source provenance
 * establish candidates; stock setup alpha overlap selects all matching drawings.
 * No body provenance means legacy input, not proof of closed body-root seams.
 */
function motionRootCandidates(partsTagged: typeof import('./instruments.ts').partsTagged, ROOT_BONE: typeof import('./config.ts').ROOT_BONE, parts: PartsFile, rig: Record<string, unknown>): MotionSeamPair[] {
  const limbs = [...new Set(parts.parts.flatMap(p => p.limb === undefined ? [] : [p.limb.name]))];
  // Root-free inputs keep the old selector without inspecting irrelevant body bindings.
  if (limbs.length === 0) return [];
  const bodies = partsTagged(parts, ['topwear', 'bottomwear']).filter(p => p.limb === undefined);
  if (bodies.length === 0) return [];
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => { problems.push({ code: 'CHECK_MOTION_SEAM_ROOT', object, detail }); };
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
  const skin = isRecord(rig.skins) && isRecord(rig.skins.default) ? rig.skins.default : {};
  const binding = (part: PartRecord): Record<string, unknown> | null => {
    const matches = slots.filter(s => s.name === part.name);
    const on = skin[part.name];
    const slot = matches.length === 1 ? matches[0] : null;
    const attachment = slot !== null && typeof slot.attachment === 'string' && isRecord(on) ? on[slot.attachment] : undefined;
    if (parts.parts.filter(p => p.name === part.name).length !== 1 || slot === null || typeof slot.bone !== 'string' || !isRecord(attachment)) {
      bad('part "' + part.name + '"', 'requires one part, one slot of that name and its named setup attachment in the default skin; found ' + matches.length + ' slot(s)');
      return null;
    }
    return slot;
  };
  const carriers = bodies.map(part => ({ part, slot: binding(part) }));
  // Match applyTurn's emitted structure, not a name prefix or a nearby ancestor.
  // Its leaf/control bones have exactly these fields; no transform tolerance is introduced.
  const keys = (record: Record<string, unknown>, wanted: readonly string[]): boolean =>
    Object.keys(record).sort().join(',') === [...wanted].sort().join(',');
  const identity = (bone: Record<string, unknown>, parent: string): boolean =>
    keys(bone, ['name', 'parent', 'x', 'y']) && bone.parent === parent && bone.x === 0 && bone.y === 0;
  const generatedBodyTurn = (part: PartRecord, slot: Record<string, unknown>, parent: string): boolean => {
    const colon = part.name.indexOf(':');
    const prefix = colon < 0 ? '' : part.name.slice(0, colon + 1);
    const stem = colon < 0 ? part.name : part.name.slice(colon + 1);
    const twin = rigTurnTwin(part.name, parent);
    if (slot.bone !== twin) return false;
    const children = bones.filter(bone => bone.name === twin);
    const turnBone = `${prefix}${TURN_BONE}`;
    const controls = bones.filter(bone => bone.name === turnBone);
    const controlOk = colon < 0
      ? controls.length === 1 && identity(controls[0], ROOT_BONE)
      : controls.length === 1 && keys(controls[0], ['name', 'parent', 'x', 'y']) &&
        (controls[0].parent === ROOT_BONE || controls[0].parent === `${prefix}${PLACEMENT_BONE_NAME}` || controls[0].parent === `${prefix}${ROOT_BONE}`);
    if (children.length !== 1 || !identity(children[0], parent) || !controlOk) return false;
    const expectedConstraint = `${prefix}${turnConstraintName(stem)}`;
    const constraints = (Array.isArray(rig.constraints) ? rig.constraints : []).filter(isRecord)
      .filter(constraint => constraint.name === expectedConstraint);
    if (constraints.length !== 1) return false;
    const constraint = constraints[0];
    if (!keys(constraint, ['type', 'name', 'bones', 'source', 'localSource', 'additive', 'properties']) ||
        constraint.type !== 'transform' || constraint.source !== turnBone ||
        constraint.localSource !== true || constraint.additive !== true || !Array.isArray(constraint.bones) ||
        constraint.bones.length === 0 || constraint.bones.some(name => typeof name !== 'string') ||
        new Set(constraint.bones).size !== constraint.bones.length || !constraint.bones.includes(twin)) return false;
    // Every target belongs to this part's generated row, even on a multi-bone body mesh.
    if (!constraint.bones.every(name => {
      const targets = bones.filter(bone => bone.name === name);
      if (targets.length !== 1 || typeof targets[0].parent !== 'string') return false;
      const carrier = targets[0].parent;
      return targets[0].name === rigTurnTwin(part.name, carrier) && identity(targets[0], carrier) &&
        bones.filter(bone => bone.name === carrier).length === 1;
    })) return false;
    const properties = constraint.properties;
    if (!isRecord(properties) || !keys(properties, ['x']) || !isRecord(properties.x) ||
        !keys(properties.x, ['to']) || !isRecord(properties.x.to) || !keys(properties.x.to, ['x']) ||
        !isRecord(properties.x.to.x) || !keys(properties.x.to.x, ['scale'])) return false;
    const fraction = properties.x.to.x.scale;
    // applyTurn emits no row/twin at fraction0; its nonzero fraction is finite, not guessed here.
    return typeof fraction === 'number' && Number.isFinite(fraction) && fraction !== 0;
  };
  const out: MotionSeamPair[] = [];
  for (const limb of limbs) {
    const roots = parts.parts.filter(p => p.limb?.name === limb && p.limb.segment === 0);
    if (roots.length !== 1) {
      bad('config.limbs.' + limb, 'has ' + roots.length + ' segment-zero part(s); exactly one is required to identify its body-root seam');
      continue;
    }
    const root = roots[0];
    const l = root.limb as LimbRecord;
    const object = 'root part "' + root.name + '" (config.limbs.' + limb + ', bone "' + l.bone + '")';
    const named = bones.filter(b => b.name === l.bone);
    if (named.length !== 1 || typeof named[0].parent !== 'string' || bones.filter(b => b.name === named[0].parent).length !== 1) {
      bad(object, 'requires one declared bone and its one named immediate parent in rig.json; found ' + named.length + ' bone(s), parent ' + JSON.stringify(named[0]?.parent));
      continue;
    }
    const parent = named[0].parent;
    const slot = binding(root);
    if (slot === null) continue;
    const twin = rigTurnTwin(root.name, l.bone);
    const twinBones = bones.filter(b => b.name === twin);
    if (slot.bone !== l.bone && !(slot.bone === twin && twinBones.length === 1 && twinBones[0].parent === l.bone)) {
      bad(object, 'slot binds "' + String(slot.bone) + '"; the declared bone "' + l.bone + '" or its named turn child is required');
      continue;
    }
    const eligible = carriers.filter(c => c.slot !== null && (c.slot.bone === parent || generatedBodyTurn(c.part, c.slot, parent)));
    if (eligible.length === 0) {
      bad(object, 'requires a topwear/bottomwear body drawing whose slot binds its immediate parent "' + parent + '" directly or through its verified generated turn child; found none; no nearest, name or mesh-influence fallback');
      continue;
    }
    for (const { part: body } of eligible) out.push({ pair: body.name + '|' + root.name, a: body.name, b: root.name,
      declared: ['config.limbs.' + limb + ' segment 0, body carrier "' + parent + '" from ' + body.from],
      joints: [l.bone], root: { limb, bone: l.bone, parent } });
  }
  refuseIfAny(problems);
  return out;
}

/** A frame's opening of one kind over the floor ({@link MOTION_SEAM_FLOOR}): more cells than its box, in cells, is long. */
export function openingOverFloor(hit: { px: number; cell: number; box: readonly [number, number, number, number] }): boolean {
  const long = Math.round(Math.max(hit.box[2] - hit.box[0], hit.box[3] - hit.box[1]) / hit.cell);
  return hit.px > long;
}

/** Frame indices as runs, `[0-6, 8, 13]`: the form rigc prints a frame list in. */
export function frameRuns(frames: readonly number[]): string {
  const runs: string[] = [];
  for (let i = 0; i < frames.length; ) {
    let j = i;
    while (j + 1 < frames.length && frames[j + 1] === frames[j] + 1) j++;
    runs.push(i === j ? String(frames[i]) : `${frames[i]}-${frames[j]}`);
    i = j + 1;
  }
  return `[${runs.join(', ')}]`;
}

/**
 * A planted defect, for the suite's mutants only (`SO` controls in `selftest.ts`). Every caller in `src/` passes none.
 */
export interface MotionSeamPlant {
  /** Report every frame rigc names open, the one-cell cracks included: the floor removed. */
  noFloor?: true;
  /** Print the line's head and none of its WARN lines: the warning suppressed. */
  silent?: true;
}


/** One raw opening in rigc cells; actual raw frame time is read separately for coverage. */
export interface MotionSeamHit {
  index: number;
  px: number;
  cell: number;
  box: [number, number, number, number];
}

/** Per-frame body-root metric, using only stock partition counts. */
export interface MotionRootCells {
  index: number;
  gap: number;
  gapOpen: number;
  gapCovered: number;
  ghostA: number;
  ghostB: number;
  under: 'a' | 'b' | null;
  underGhost: number;
  overGhost: number;
  counted: number;
  /** Original raw-kind box floor, never the narrowed partition box. */
  floor?: number;
  floor_box?: MotionSeamHit['box'];
}
export type RootDrawOrderReader = (pair: MotionSeamPair, animation: string, index: number, time: number | undefined) => 'a' | 'b';

/** Geometry attachments are the stock poser's resolved draw order on that frame, back to front. */
export function motionRootDrawOrderReader(rendered: string): RootDrawOrderReader {
  const animations = new Map<string, Map<number, { time: number; slots: string[] }>>();
  return (pair, animation, index, time) => {
    const fail = (detail: string): never => {
      refuseIfAny([{ code: 'FRAMES_SIDECAR', object: pair.pair + ' in ' + animation + ' frame ' + index,
        detail: 'body-root resolved draw order unavailable: ' + detail }]);
      throw new Error('unreachable');
    };
    let frames = animations.get(animation);
    if (frames === undefined) {
      const problems: Problem[] = [];
      const sidecar = readJson(join(rendered, 'frames.json'), problems);
      const set = Array.isArray(sidecar?.sets) ? sidecar.sets.find(v => isRecord(v) && v.animation === animation) : undefined;
      if (!isRecord(set) || typeof set.dir !== 'string' || isAbsolute(set.dir) || set.dir.split(/[\\/]/).includes('..')) return fail('local animation directory required');
      const geometry = readJson(join(rendered, set.dir, GEOMETRY_FILE), problems);
      refuseIfAny(problems);
      if (geometry?.animation !== animation || !Array.isArray(geometry.frames)) return fail('same-animation geometry required');
      frames = new Map();
      for (const value of geometry.frames) {
        if (!isRecord(value) || !Number.isInteger(value.index) || typeof value.time !== 'number' || !Number.isFinite(value.time) ||
          !Array.isArray(value.attachments) || value.attachments.some(v => !isRecord(v) || typeof v.slot !== 'string')) return fail('finite frame identity and attachment roster required');
        const slots = value.attachments.map(v => String((v as Record<string, unknown>).slot));
        if (new Set(slots).size !== slots.length || frames.has(Number(value.index))) return fail('duplicate frame or slot');
        frames.set(Number(value.index), { time: value.time, slots });
      }
      animations.set(animation, frames);
    }
    const frame = frames.get(index);
    if (frame === undefined || frame.time !== time) return fail('raw and geometry frame time differ');
    const a = frame.slots.indexOf(pair.a), b = frame.slots.indexOf(pair.b);
    if (a < 0 || b < 0 || a === b) return fail('both named pair slots required exactly once');
    return a < b ? 'a' : 'b';
  };
}
export interface MotionSeamWorldKind {
  max_px: number;
  worst: MotionSeamHit | null;
}
/** Raw gap and ghost readings, including cells under the warning floor. */
export interface MotionSeamWorldRow {
  pair: string;
  animation: string;
  status: 'read' | 'skip';
  drawn: number;
  banded: number;
  gap: MotionSeamWorldKind;
  ghost: MotionSeamWorldKind;
}
export interface MotionSeamWorld {
  wind: [number, number];
  gravity: [number, number];
  status: 'REPORTED' | 'SKIP';
  reason?: string;
  /** Complete rigc render directory, relative to check.json; absent when not rendered. */
  dir?: string;
  rows: MotionSeamWorldRow[];
}
export interface MotionSeamWorlds {
  default: MotionSeamWorld;
  still: MotionSeamWorld;
}

/** No callback and no output for nonphysics; a wind no constraint answers is not measured. */
export function motionSeamWorlds(physics: boolean, answersWind: boolean, read: (world: 'default' | 'still') => MotionSeamWorldRow[]): MotionSeamWorlds | undefined {
  if (!physics) return undefined;
  const world = (wind: [number, number], rows: MotionSeamWorldRow[], reason?: string): MotionSeamWorld => {
    const measured = rows.some(r => r.status === 'read');
    return { wind, gravity: [0, 1], status: measured ? 'REPORTED' : 'SKIP',
      ...(measured ? {} : { reason: reason ?? 'rigc read no band on any frame of any declared pair in any animation' }), rows };
  };
  return {
    default: world([1, 0], read('default')),
    still: answersWind ? world([0, 0], read('still')) : world([0, 0], [], 'no physics constraint answers wind; still air is not separately measurable'),
  };
}

/** The same validated sidecars as the warning, retaining the raw gap and ghost cells. */
export function readMotionSeamWorldRows(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[]): MotionSeamWorldRow[] {
  const rows: MotionSeamWorldRow[] = [];
  readMotionSeams(dir, animations, fps, pairs.map(({ root: _root, ...pair }) => pair), {}, rows);
  return rows;
}


/** Publish complete validated render directories with check.json; roll back if its writer fails. */
export function publishMotionSeamWorlds(out: string, scratch: string, worlds: MotionSeamWorlds, publishCheck: () => void): void {
  const problems: Problem[] = [];
  const names = (['default', 'still'] as const).filter(name => worlds[name].dir !== undefined);
  for (const name of names) {
    const world = worlds[name];
    const home = join(scratch, name);
    if (world.dir !== MOTION_SEAM_DIR + '/' + name) problems.push({ code: 'FRAMES_SIDECAR', object: 'seam world ' + name, detail: 'raw directory reference must be ' + MOTION_SEAM_DIR + '/' + name });
    const manifest = readJson(join(home, 'frames.json'), problems);
    const sets = manifest !== null && Array.isArray(manifest.sets) ? manifest.sets.filter(isRecord) : [];
    for (const animation of new Set(world.rows.map(row => row.animation))) {
      const set = sets.find(item => item.animation === animation);
      const rawDir = set !== undefined && typeof set.dir === 'string' ? set.dir : null;
      const at = rawDir === null ? null : resolve(home, rawDir);
      const rel = at === null ? '..' : relative(home, at);
      if (rawDir === null || isAbsolute(rawDir) || at === null || isAbsolute(rel) || /^\.\.(?:[\\/]|$)/.test(rel) || !existsSync(join(at, SEAM_READING_FILE))) {
        problems.push({ code: 'FRAMES_SIDECAR', object: home, detail: 'animation ' + JSON.stringify(animation) + ' raw dir ' + JSON.stringify(rawDir) + ' must be relative, stay inside its render directory and hold seam.json' });
      }
    }
  }
  refuseIfAny(problems);
  for (const name of names) retainedCheckRenderPlan(join(scratch, name));
  const stage = join(scratch, '_publish');
  const previous = join(scratch, '_previous');
  const kept = join(out, MOTION_SEAM_DIR);
  const check = join(out, 'check.json');
  const previousCheck = existsSync(check) ? readFileSync(check) : null;
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  for (const name of names) retainCheckRender(join(scratch, name), join(stage, name));
  const hadPrevious = existsSync(kept);
  if (hadPrevious) renameSync(kept, previous);
  try {
    renameSync(stage, kept);
    publishCheck();
  } catch (err) {
    rmSync(kept, { recursive: true, force: true });
    if (hadPrevious) renameSync(previous, kept);
    if (previousCheck === null) rmSync(check, { force: true });
    else writeFileSync(check, previousCheck);
    throw err;
  }
  rmSync(previous, { recursive: true, force: true });
}

type SeamHitRead = MotionSeamHit;

/**
 * The rows of one `rigc render --seam` run over every animation: `frames.json`
 * names each set's directory, each `seam.json` (`rigc-seam/1`) its pairs in
 * the flag's order. Refuses (`FRAMES_SIDECAR`), every problem at once, a set or
 * file that is missing, a file that is not the animation's or not at the rate
 * asked, a pair out of the flag's order, and a field of the wrong shape.
 */
export function readMotionSeams(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], plant: MotionSeamPlant = {}, worldRows?: MotionSeamWorldRow[], drawOrderReader?: RootDrawOrderReader): MotionSeamRow[] {
  return readSeamRows(dir, animations, fps, pairs, plant, worldRows, false, drawOrderReader);
}

/** The same stock seam reader, restricted to one canonical setup-only frame. */
export function readMotionRootSetup(dir: string, fps: number, pairs: readonly MotionSeamPair[]): MotionRootSetupRow[] {
  const problems: Problem[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const set = sets[0];
  if (sidecar?.spec !== 'rigc-frames/1' || sets.length !== 1 || set.animation !== null || set.fps !== fps ||
    set.sampled !== 1 || set.written !== 1 || set.stride !== 1 || set.duration !== 0 || typeof set.dir !== 'string' ||
    isAbsolute(set.dir) || set.dir.split(/[\\/]/).includes('..')) {
    problems.push({ code: 'FRAMES_SIDECAR', object: join(dir, 'frames.json'),
      detail: 'requires exactly one stock setup-only set: animation null, sampled/written/stride 1, duration 0, the requested fps and a local directory; unavailable is not zero overlap' });
  }
  refuseIfAny(problems);
  const rows = readSeamRows(dir, ['setup'], fps, pairs, {}, undefined, true);
  for (const row of rows) if (row.drawn !== 1 || (row.banded !== 0 && row.banded !== 1) || row.status !== (row.banded === 1 ? 'read' : 'skip')) {
    problems.push({ code: 'FRAMES_SIDECAR', object: row.pair,
      detail: 'setup seam requires both drawings on its one frame, banded 0/1 and matching skip/read; an absent drawing is not zero overlap' });
  }
  refuseIfAny(problems);
  return rows.map(({ pair, drawn, banded, status }) => ({ pair, drawn, banded, status }));
}

function readSeamRows(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], plant: MotionSeamPlant = {}, worldRows?: MotionSeamWorldRow[], setup = false, drawOrderReader?: RootDrawOrderReader): MotionSeamRow[] {
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => {
    problems.push({ code: 'FRAMES_SIDECAR', object, detail });
  };
  const rows: MotionSeamRow[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const nums = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === 'number');
  const hitOf = (h: unknown): SeamHitRead | null =>
    isRecord(h) && typeof h.index === 'number' && typeof h.px === 'number' && typeof h.cell === 'number' && h.cell > 0 && nums(h.box) && h.box.length === 4 ? { index: h.index, px: h.px, cell: h.cell, box: [h.box[0], h.box[1], h.box[2], h.box[3]] } : null;
  for (const animation of animations) {
    const rawAnimation = setup ? null : animation;
    const set = sets.find((x) => x.animation === rawAnimation);
    if (set === undefined || typeof set.dir !== 'string') {
      bad(join(dir, 'frames.json'), `names no frame set for animation ${JSON.stringify(animation)}; \`rigc render --seam\` over the build writes one per animation`);
      continue;
    }
    const path = join(dir, set.dir, SEAM_READING_FILE);
    const file = readJson(path, problems);
    if (file === null) continue;
    if (file.spec !== SEAM_READING_SPEC) bad(path, `spec is ${JSON.stringify(file.spec)}; "${SEAM_READING_SPEC}" is required`);
    if (file.animation !== rawAnimation) bad(path, `animation is ${JSON.stringify(file.animation)}; ${JSON.stringify(rawAnimation)} is required`);
    if (file.fps !== fps) bad(path, `fps is ${JSON.stringify(file.fps)}; ${fps}, the rate asked for, is required`);
    const read = Array.isArray(file.pairs) ? file.pairs : [];
    if (read.length !== pairs.length) bad(path, `holds ${read.length} pair(s); the ${pairs.length} asked for, in the flag's order, are required`);
    pairs.forEach((want, i) => {
      const p = read[i];
      const at = `${path} pairs[${i}]`;
      if (!isRecord(p) || p.a !== want.a || p.b !== want.b) {
        bad(at, `is ${JSON.stringify(isRecord(p) ? `${String(p.a)}|${String(p.b)}` : p)}; "${want.pair}", the flag's entry ${i}, is required`);
        return;
      }
      if ((p.status !== 'read' && p.status !== 'skip') || typeof p.drawn !== 'number' || typeof p.banded !== 'number' || !nums(p.opens)) {
        bad(at, 'is not { a, b, drawn, banded, status, opens, maxPx, gap, ghost } as rigc-seam/1 writes it');
        return;
      }
      const over = new Map<number, number>();
      let rootWorst: MotionSeamRow['worst'];
      let warnWorst: MotionSeamRow['worst'];
      const rootFrames = new Set<number>();
      const cells: MotionRootCells[] = [];
      const kinds: Record<'gap' | 'ghost', MotionSeamWorldKind> = { gap: { max_px: 0, worst: null }, ghost: { max_px: 0, worst: null } };
      for (const kind of ['gap', 'ghost'] as const) {
        const k = p[kind];
        const frames = isRecord(k) && Array.isArray(k.frames) ? k.frames.map(hitOf) : null;
        if (frames === null || frames.some((h) => h === null)) {
          bad(`${at} ${kind}`, 'is not { frames: [{ index, px, cell, box }…], spans, worst } as rigc-seam/1 writes it');
          return;
        }
        const hits = frames as SeamHitRead[];

        const worst = hits.reduce<MotionSeamHit | null>((best, h) => best === null || h.px > best.px || (h.px === best.px && h.index < best.index) ? h : best, null);
        kinds[kind] = { max_px: worst?.px ?? 0, worst };
        // Existing internal pairs retain their original maximum-kind warning and floor.
        for (const h of hits) if (want.root === undefined && (plant.noFloor === true || openingOverFloor(h))) {
          over.set(h.index, Math.max(over.get(h.index) ?? 0, h.px));
          if (warnWorst === undefined || h.px > warnWorst.px || (h.px === warnWorst.px && h.index < warnWorst.index)) warnWorst = { ...h, kind };
        }
      }
      if (want.root !== undefined && !setup) {
        const partitions = new Map<string, SeamHitRead[]>();
        for (const name of ['gap', 'ghost', 'gapOpen', 'gapCovered', 'ghostA', 'ghostB']) {
          const value = p[name];
          const hits = isRecord(value) && Array.isArray(value.frames) ? value.frames.map(hitOf) : null;
          if (hits === null || hits.some(h => h === null)) { bad(at + ' ' + name, 'requires stock per-frame cell partitions from rig-c >=2.69.0'); return; }
          if (new Set(hits.map(h => h?.index)).size !== hits.length || hits.some(h => h === null || !Number.isSafeInteger(h.index) || h.index < 0 || !Number.isSafeInteger(h.px) || h.px <= 0 || !Number.isFinite(h.cell) || !h.box.every(Number.isFinite) || h.box[2] <= h.box[0] || h.box[3] <= h.box[1])) {
            bad(at + ' ' + name, 'requires unique nonnegative frame indices, positive whole counts and finite boxes'); return;
          }
          if (!isRecord(value) || !Array.isArray(value.frames) || value.frames.some(v => !isRecord(v) || typeof v.time !== 'number' || !Number.isFinite(v.time) || v.time < 0)) {
            bad(at + ' ' + name, 'requires the actual finite stock frame time'); return;
          }
          partitions.set(name, hits as SeamHitRead[]);
        }
        const rawHits = (name: string): SeamHitRead[] => {
          const value = p[name];
          return isRecord(value) && Array.isArray(value.frames) ? value.frames.map(hitOf).filter((h): h is SeamHitRead => h !== null) : [];
        };
        for (const hits of partitions.values()) for (const h of hits) rootFrames.add(h.index);
        for (const index of [...rootFrames].sort((a, b) => a - b)) {
          const hit = (name: string): SeamHitRead | undefined => partitions.get(name)?.find(h => h.index === index);
          const count = (name: string): number => hit(name)?.px ?? 0;
          if (count('gapOpen') + count('gapCovered') !== count('gap') || count('ghostA') + count('ghostB') !== count('ghost')) {
            bad(at + ' frame ' + index, 'gapOpen + gapCovered must equal gap and ghostA + ghostB must equal ghost'); continue;
          }
          const raw = [...rawHits('gap'), ...rawHits('ghost')].find(h => h.index === index);
          const source = ['gap', 'ghost'].flatMap(name => {
            const value = p[name]; return isRecord(value) && Array.isArray(value.frames) ? value.frames.filter(v => isRecord(v) && v.index === index) : [];
          })[0];
          const time = isRecord(source) && typeof source.time === 'number' ? source.time : undefined;
          const coherent = [...partitions].every(([name, hits]) => {
            const h = hits.find(h => h.index === index);
            if (h === undefined) return true;
            const value = p[name];
            const record = isRecord(value) && Array.isArray(value.frames) ? value.frames.find(v => isRecord(v) && v.index === index) : undefined;
            return isRecord(record) && record.time === time && h.cell === raw?.cell;
          });
          if (!coherent) { bad(at + ' frame ' + index, 'all raw and partition hits must share the actual frame time and stock cell size'); continue; }

          if (count('ghost') > 0 && drawOrderReader === undefined) { bad(at + ' frame ' + index, 'resolved per-frame draw-order reader required for ghost ownership'); continue; }
          const under = count('ghost') > 0 ? drawOrderReader?.(want, animation, index, time) ?? null : null;
          const underHit = under === null ? undefined : hit(under === 'a' ? 'ghostA' : 'ghostB');
          // Visibility changes the count, not the existing raw kind's floor.
          // With both kinds contributing, their original raw boxes are united.
          const counted = count('gapOpen') + (underHit?.px ?? 0);
          const bounds = [count('gapOpen') > 0 ? hit('gap') : undefined, underHit === undefined ? undefined : hit('ghost')].filter((h): h is SeamHitRead => h !== undefined);
          const cell = raw?.cell ?? 0;
          const box: MotionSeamHit['box'] | undefined = bounds.length === 0 ? undefined : [Math.min(...bounds.map(h => h.box[0])), Math.min(...bounds.map(h => h.box[1])), Math.max(...bounds.map(h => h.box[2])), Math.max(...bounds.map(h => h.box[3]))];
          const floor = box === undefined ? undefined : Math.round(Math.max(box[2] - box[0], box[3] - box[1]) / cell);
          cells.push({ index, gap: count('gap'), gapOpen: count('gapOpen'), gapCovered: count('gapCovered'), ghostA: count('ghostA'), ghostB: count('ghostB'),
            under, underGhost: underHit?.px ?? 0, overGhost: count('ghost') - (underHit?.px ?? 0), counted,
            ...(box === undefined ? {} : { floor, floor_box: box }) });
          if (box === undefined || raw === undefined) continue;
          const h = { index, px: counted, cell, box };
          if (plant.noFloor === true || openingOverFloor(h)) {
            over.set(index, counted);
            if (rootWorst === undefined || counted > rootWorst.px || (counted === rootWorst.px && index < rootWorst.index)) rootWorst = { ...h, kind: underHit === undefined ? 'gapOpen' : hit('gapOpen') === undefined ? 'underGhost' : 'gapOpen+underGhost' };
          }
        }
      }
      const contact = setup ? undefined : jointContactReading(p.jointContact, want.joints ?? [], set.written ?? set.sampled, at, problems);
      if (contact === null) return;
      worldRows?.push({ ...checkRow('SEAM_OVER_MOTION.worlds.*.rows', 'pair', false, [want.a, want.b]), pair: want.pair, animation, status: p.status, drawn: p.drawn, banded: p.banded, gap: kinds.gap, ghost: kinds.ghost });
      const opens = [...over.keys()].sort((x, y) => x - y);
      rows.push({
        ...checkRow('SEAM_OVER_MOTION.rows', 'pair', motionSeamFinding(want.root !== undefined, p.status, p.banded, opens.length), [want.a, want.b]),
        pair: want.pair,
        animation,
        ...(setup ? {} : { joint_contact: contact === undefined ? undefined : { ...contact, reasons: contact.reasons.map(r => ({ ...r, ...checkRow('SEAM_OVER_MOTION.rows[].joint_contact.reasons', 'pair', false, [want.a, want.b]) })) } }),
        status: p.status,
        drawn: p.drawn,
        banded: p.banded,
        opens,
        px: opens.map((f) => over.get(f) ?? 0),
        max_px: opens.reduce((m, f) => Math.max(m, over.get(f) ?? 0), 0),
        under_floor: (want.root === undefined ? p.opens : [...rootFrames].filter(f => cells.some(c => c.index === f && c.counted > 0))).filter((f) => !over.has(f)),
        ...(rootWorst === undefined ? {} : { worst: rootWorst }),
        ...(warnWorst === undefined || setup ? {} : { worst: warnWorst }),
        ...(want.root === undefined ? {} : { cells: cells.map(r => ({ ...r, ...checkRow('SEAM_OVER_MOTION.rows[].cells', 'pair', false, [want.a, want.b]) })) }),
      });
    });
  }
  refuseIfAny(problems);
  return rows;
}

/** Share the existing non-root warning and active root failure predicates. */
export function motionSeamFinding(root: boolean, status: string, banded: number, opens: number): boolean {
  return opens > 0 && (!root || (status === 'read' && banded > 0));
}

/** Only active proven roots gate gapOpen plus UNDER-owned ghost; existing warnings/floor are unchanged. */
export function motionSeamLine(pairs: MotionSeamPair[], animations: string[], fps: number, rows: MotionSeamRow[], reason?: string, problems: Problem[] = [], unmeasuredRoots: readonly MotionUnmeasuredRoot[] = []): MotionSeamLine {
  const roots = pairs.filter(p => p.root !== undefined);
  const rootNames = new Set(roots.map(p => p.pair));
  const warnings = rows.filter((r) => !rootNames.has(r.pair) && r.opens.length > 0).length;
  const failed = rows.filter(r => rootNames.has(r.pair) && r.status === 'read' && r.banded > 0 && r.opens.length > 0);
  for (const row of failed) {
    const h = row.worst;
    problems.push({ code: 'CHECK_SEAM_OVER_MOTION', object: 'body-root seam "' + row.pair + '" in "' + row.animation + '"',
      detail: h === undefined
        ? 'opens on frames ' + frameRuns(row.opens) + ', max ' + row.max_px + ' cells; no above-floor root hit metadata was returned'
        : h.kind + ' at frame ' + h.index + ' (t = ' + h.index / fps + 's): ' + h.px + ' cells, cell ' + h.cell + ', world box [' + h.box.join(', ') + ']; at most ' + Math.round(Math.max(h.box[2] - h.box[0], h.box[3] - h.box[1]) / h.cell) + ' cells, the unchanged one-cell floor, is required' });
  }
  const missing = roots.flatMap(p => animations.length === 0 ? ['"' + p.pair + '": no animation'] : animations.flatMap(a => {
    const row = rows.find(r => r.pair === p.pair && r.animation === a);
    return row?.status === 'read' && row.banded > 0 ? [] : ['"' + p.pair + '" in "' + a + '": ' + (p.unread ?? (row === undefined ? 'no returned reading' : 'no band on any frame'))];
  }));
  const unmeasured = unmeasuredRoots.map(root => ({ ...root, ...checkRow('SEAM_OVER_MOTION.roots.unmeasured', 'part', false, [root.part]), candidates: [...root.candidates] }));
  const rootReasons = [...missing, ...unmeasured.map(root => 'root pair for ' + root.limb + ': ' + root.reason)];
  const rootGate: MotionSeamLine['roots'] = roots.length === 0 && unmeasured.length === 0 ? undefined : {
    status: failed.length > 0 ? 'FAIL' : rootReasons.length > 0 || reason !== undefined ? 'SKIP' : 'PASS',
    mode: 'gap-open+under-ghost', ghost_owner: 'resolved-draw-order',
    pairs: roots.map(p => p.pair), failed: failed.length,
    ...(rootReasons.length === 0 && reason === undefined ? {} : { reason: unmeasured.length === 0 ? (reason ?? missing.join('; ')) : [reason, ...rootReasons].filter(r => r !== undefined).join('; ') }),
    ...(unmeasured.length === 0 ? {} : { unmeasured }),
  };
  const read = rows.some((r) => r.status === 'read' && r.banded > 0);
  const legacySkipWhy =
    reason ??
    (pairs.length === 0 && unmeasured.length > 0 ? rootGate?.reason : undefined) ??
    (read
      ? undefined
      : pairs.every((p) => p.unread !== undefined)
        ? `no declared pair is read: ${pairs.map((p) => `"${p.pair}" ${String(p.unread)}`).join('; ')}`
        : `rigc read no band on any frame of any declared pair in any animation — nothing measured, which is not a seam that held`);
  // The renderer reader requires one row per animation for every pair with both slots available.
  const partial = pairs.some(p => p.unread !== undefined) || rows.some(r => r.status === 'skip' || r.banded <= 0);
  const status = rootGate?.status === 'FAIL' ? 'FAIL'
    : legacySkipWhy !== undefined ? 'SKIP' : warnings > 0 ? 'WARN' : partial ? 'SKIP' : 'CLEAR';
  return {
    status,
    ...(status === 'SKIP' ? { reason: legacySkipWhy ?? 'one or more declared pair/animation readings are unmeasured' } : {}),
    fps,
    floor: MOTION_SEAM_FLOOR,
    pairs: pairs.map(p => ({ ...p, ...checkRow('SEAM_OVER_MOTION.pairs', 'pair', false, [p.a, p.b]) })),
    animations,
    warnings,
    rows: rows.map(r => {
      const pair = pairs.find(p => p.pair === r.pair);
      const unique = pair !== undefined && pairs.filter(p => p.pair === r.pair).every(p => p.a === pair.a && p.b === pair.b);
      return { ...r, ...checkRow('SEAM_OVER_MOTION.rows', unique ? 'pair' : 'rig', motionSeamFinding(rootNames.has(r.pair), r.status, r.banded, r.opens.length), unique ? [pair.a, pair.b] : []) };
    }),
    ...(rootGate === undefined ? {} : { roots: rootGate }),
  };
}

/** Enrich active non-root WARNs only, using the SAME seam render and raw hit time. */
export function enrichMotionSeamPoses(dir: string, rig: Record<string, unknown>, parts: PartsFile | null, pairs: readonly MotionSeamPair[], rows: MotionSeamRow[]): void {
  const wanted = rows.filter(row => row.opens.length > 0 && pairs.some(pair => pair.pair === row.pair && pair.root === undefined));
  if (wanted.length === 0) return;
  const problems: Problem[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  refuseIfAny(problems);
  const sets = Array.isArray(sidecar?.sets) ? sidecar.sets.filter(isRecord) : [];
  // Slots/weights already bind drawn stop links; resolve their ancestry in the same graph rig-c compiles.
  const expanded = Array.isArray(rig.stops) ? (expandStops(rig as unknown as RigcRigSpec, 'rig.json') as unknown as Record<string, unknown>) : rig;
  const bones = (Array.isArray(expanded.bones) ? expanded.bones : []).filter(isRecord);
  const skin = isRecord(rig.skins) && isRecord(rig.skins.default) ? rig.skins.default : {};
  const cache = new Map<string, { geometry: Record<string, unknown>; seam: Record<string, unknown>; cohort: FrameSet; parsed: IdleGeometry }>();
  for (const row of wanted) {
    const h = row.worst;
    if (h === undefined) geometryProblem(row.pair, 'above-floor WARN has no worst raw hit');
    const matches = sets.filter(set => set.animation === row.animation);
    const set = matches[0];
    if (matches.length !== 1 || typeof set.dir !== 'string' || isAbsolute(set.dir) || set.dir.split(/[\\/]/).includes('..')) geometryProblem(row.animation, 'one local same-animation frame set required for WARN pose');
    let data = cache.get(row.animation);
    if (data === undefined) {
      const geometry = readJson(join(dir, String(set.dir), GEOMETRY_FILE), problems);
      const seam = readJson(join(dir, String(set.dir), SEAM_READING_FILE), problems);
      refuseIfAny(problems);
      if (geometry === null || seam === null || !Array.isArray(geometry.frames) || geometry.frames.length !== set.written) geometryProblem(row.animation, 'stock seam geometry frame count differs from frames.json');
      const cohort = readFrameSet(join(dir, String(set.dir)));
      const parsed = readGeometry(join(dir, String(set.dir), GEOMETRY_FILE), cohort.written);
      if (parsed === null) geometryProblem(row.animation, 'same-render geometry is missing');
      data = { geometry, seam, cohort, parsed };
      cache.set(row.animation, data);
    }
    const rawPairs = Array.isArray(data.seam.pairs) ? data.seam.pairs.filter(isRecord) : [];
    const pair = pairs.find(p => p.pair === row.pair);
    const raw = rawPairs.find(p => p.a === pair?.a && p.b === pair?.b);
    const kind = raw?.[h.kind];
    const hits = isRecord(kind) && Array.isArray(kind.frames) ? kind.frames.filter(isRecord) : [];
    const hitsAt = hits.filter(hit => hit.index === h.index && hit.px === h.px && hit.cell === h.cell && JSON.stringify(hit.box) === JSON.stringify(h.box));
    const time = hitsAt[0]?.time;
    if (hitsAt.length !== 1 || typeof time !== 'number' || !Number.isFinite(time)) geometryProblem(row.pair, 'one matching worst raw hit with actual finite time required');
    const rawFrames = (data.geometry.frames as unknown[]).filter(isRecord);
    const frame = rawFrames.find(f => f.index === h.index);
    const shown = Array.isArray(frame?.attachments) ? frame.attachments.filter(isRecord) : [];
    const carriers = new Set<string>();
    for (const name of [pair?.a, pair?.b]) {
      const active = shown.filter(a => a.slot === name);
      const onValue = typeof name === 'string' ? skin[name] : undefined;
      const on = isRecord(onValue) ? onValue : {};
      const attachment = active.length === 1 && typeof active[0].attachment === 'string' ? on[active[0].attachment] : undefined;
      if (!isRecord(attachment)) geometryProblem(row.pair, `slot "${String(name)}": active default-skin drawing unavailable at worst frame`);
      if (Array.isArray(attachment.weights)) {
        const weights = attachment.weights.flatMap(v => Array.isArray(v) ? v.filter(isRecord) : []);
        for (const w of weights) if (typeof w.bone === 'string' && typeof w.weight === 'number' && w.weight > 0) carriers.add(w.bone);
      } else {
        const slot = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find(sl => sl.name === name);
        if (typeof slot?.bone !== 'string') geometryProblem(row.pair, `slot "${String(name)}": no declared bone`);
        carriers.add(slot.bone);
      }
    }
    if (carriers.size === 0) geometryProblem(row.pair, 'no positive-weight or rigid carrier at worst frame');
    const ancestry = new Set<string>();
    for (const carrier of carriers) {
      const seen = new Set<string>();
      let next: string | undefined = carrier;
      while (next !== undefined) {
        if (seen.has(next)) geometryProblem(row.pair, `cycle in carrier path at "${next}"`);
        seen.add(next);
        ancestry.add(next);
        const named = bones.filter(b => b.name === next);
        if (named.length !== 1) geometryProblem(row.pair, `carrier "${next}": one declared bone required`);
        next = typeof named[0].parent === 'string' ? named[0].parent : undefined;
      }
    }
    const joints = bones.filter(b => typeof b.name === 'string' && ancestry.has(b.name)).map(b => {
      const ranges = parts?.parts.flatMap(p => {
        const limb = p.limb;
        return limb !== undefined && limb.bone === b.name && limb.range !== undefined ? [limb.range] : [];
      }) ?? [];
      return { bone: String(b.name), parent: typeof b.parent === 'string' ? b.parent : null,
        inherit: typeof b.inherit === 'string' ? b.inherit : 'normal', ...seamStaticRange(ranges) };
    });
    for (const joint of joints) {
      const track = boneTrackOf(data.parsed, join(dir, String(set.dir), GEOMETRY_FILE), data.cohort, joint.bone);
      if (typeof track === 'string') geometryProblem(row.pair, track);
    }
    row.pose_at_worst = seamPoseFrame(data.geometry, row.animation, h.index, time, data.cohort, joints);
  }
}

/** One informational line per observed pair/animation; missing readings are named SKIP. */
export function motionJointContactLines(line: MotionSeamLine): string[] {
  if (line.rows.length === 0) return ['JOINT_CONTACT: SKIP — ' + (line.reason ?? 'no sampled pair/animation reading')];
  const lines = line.rows.map(row => {
    const c = row.joint_contact;
    const head = 'JOINT_CONTACT: "' + row.pair + '" in "' + row.animation + '"';
    if (c === undefined || c.status === 'SKIP') return head + ': SKIP — ' + (c?.reason ?? 'no contact observation');
    return head + ', joint ' + (c.joints.length === 0 ? 'unavailable' : c.joints.map(n => JSON.stringify(n)).join(', ')) +
      ': joined ' + c.joined + ', separated ' + c.separated + ', unavailable ' + c.unavailable + ' frame(s)' +
      (c.reasons.length === 0 ? '' : '; ' + c.reasons.map(r => r.reason + (r.frames === undefined ? '' : ' on frames ' + frameRuns(r.frames))).join('; ')) + '; report only';
  });
  for (const pair of line.pairs) if (!line.rows.some(row => row.pair === pair.pair)) lines.push('JOINT_CONTACT: "' + pair.pair + '": SKIP — ' + (pair.unread ?? line.reason ?? 'no sampled animation'));
  return lines;
}

/** One warning as the console prints it (issue #493's form, the floor's clause after it). */
export function motionSeamWarnText(r: MotionSeamRow): string {
  const pose = r.pose_at_worst;
  const evidence = pose === undefined ? '' : `; worst frame ${pose.index} (t = ${pose.time}s), ${pose.joints.map(j => `bone "${j.bone}" parent ${JSON.stringify(j.parent)} world ${j.world_x_axis_degrees === null ? 'unavailable' : round3(j.world_x_axis_degrees) + 'deg'}; relative setup axis ${j.parent_relative_setup_axis_delta_degrees_mod360 === null ? 'unavailable' : round3(j.parent_relative_setup_axis_delta_degrees_mod360) + 'deg modulo360'}, static range ${JSON.stringify(j.static_range)} (${j.comparison}${j.reason === undefined ? '' : ': ' + j.reason})`).join(' | ')}`;
  return `WARN seam "${r.pair}" opens on ${r.opens.length} frame(s) ${frameRuns(r.opens)} max ${r.max_px} px in "${r.animation}" — over the one-cell floor${r.under_floor.length === 0 ? '' : `, ${r.under_floor.length} more frame(s) one cell thick not reported`}${evidence}`;
}

/**
 * Issue #933: one undeclared setup-overlapping layer pair that opens a transparent hole inside the figure (`fillHoles(alpha > 0)`)
 * over motion, where the hole was covered at setup (`setupAlpha > 0`) and exceeds the one-cell thickness floor of the pair's
 * setup overlap box. Names the pair, the part under and the part above in draw order, the animation and worst frame, and the
 * size found against the size allowed.
 */
export interface FigureOpeningHit {
  pair: string;
  under: string;
  above: string;
  animation: string;
  frame: number;
  time: number;
  opens: number[];
  cell: number;
  found_cells: number;
  allowed_cells: number;
  box: [number, number, number, number];
}

/** Issue #933: the all-frames reading of opened alpha inside the figure across undeclared setup-overlapping layer pairs. */
export interface FigureOpeningReading {
  status: 'WARN' | 'CLEAR' | 'SKIP';
  reason?: string;
  fps: number;
  cell: number;
  pairs: number;
  animations: string[];
  warnings: number;
  openings: FigureOpeningHit[];
}

const QUAD_TRIANGLES: readonly number[] = [0, 1, 2, 0, 2, 3];

function rasterizePieceAlphaMask(
  cand: Candidate,
  piece: Piece,
  gw: number,
  gh: number,
  xMin: number,
  yMax: number,
  cell: number,
  out: Uint8Array,
): void {
  const page = cand.pages.get(piece.page);
  const alpha = piece.tint[3];
  if (page === undefined || alpha <= 0) return;
  const tris = piece.kind === 'region' ? QUAD_TRIANGLES : piece.triangles;
  const verts = piece.world;
  const uvs = piece.uvs;
  const pw = page.width;
  const ph = page.height;
  const pdata = page.data;
  for (let t = 0; t + 2 < tris.length; t += 3) {
    const i0 = tris[t];
    const i1 = tris[t + 1];
    const i2 = tris[t + 2];
    const x0 = (verts[i0 * 2] - xMin) / cell;
    const y0 = (yMax - verts[i0 * 2 + 1]) / cell;
    const x1 = (verts[i1 * 2] - xMin) / cell;
    const y1 = (yMax - verts[i1 * 2 + 1]) / cell;
    const x2 = (verts[i2 * 2] - xMin) / cell;
    const y2 = (yMax - verts[i2 * 2 + 1]) / cell;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(gw - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(gh - 1, Math.ceil(Math.max(y0, y1, y2)));
    const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    if (Math.abs(denom) < 1e-12) continue;
    const invDenom = 1 / denom;
    const u0 = uvs[i0 * 2];
    const v0 = uvs[i0 * 2 + 1];
    const u1 = uvs[i1 * 2];
    const v1 = uvs[i1 * 2 + 1];
    const u2 = uvs[i2 * 2];
    const v2 = uvs[i2 * 2 + 1];
    const dy12 = y1 - y2;
    const dx21 = x2 - x1;
    const dy20 = y2 - y0;
    const dx02 = x0 - x2;
    for (let py = minY; py <= maxY; py++) {
      const cy = py + 0.5 - y2;
      const rowOff = py * gw;
      const w0Base = dx21 * cy;
      const w1Base = dx02 * cy;
      for (let px = minX; px <= maxX; px++) {
        if (out[rowOff + px] === 1) continue;
        const cx = px + 0.5 - x2;
        const w0 = (dy12 * cx + w0Base) * invDenom;
        const w1 = (dy20 * cx + w1Base) * invDenom;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const u = w0 * u0 + w1 * u1 + w2 * u2;
        const v = w0 * v0 + w1 * v1 + w2 * v2;
        const tx = Math.max(0, Math.min(pw - 1, Math.floor(u * pw)));
        const ty = Math.max(0, Math.min(ph - 1, Math.floor(v * ph)));
        const a = pdata[(ty * pw + tx) * 4 + 3] * alpha;
        if (a > ART_ALPHA) out[rowOff + px] = 1;
      }
    }
  }
}

/**
 * Issue #933: read openings inside the figure over motion across every undeclared setup-overlapping layer pair (`a|b`).
 * A gap already transparent at the setup pose (`setupUnion === 0`, such as a deliberate gap between arm and body) is art
 * and is excluded, and a pocket closed only by a third part is excluded by requiring the opened cells to lie inside the
 * hole-filled union of the pair's own posed drawings (`fillHoles(a_t ∪ b_t)`). Only cells covered by both layers of a pair
 * at frame 0 that become transparent interior holes inside both the posed figure silhouette and `fillHoles(a_t ∪ b_t)` above
 * the pair's one-cell thickness floor are reported, naming the part above (`above`), the frame, the size found and the size
 * allowed in grid cells.
 */
export function readFigurePairOpeningsWithRenderer(
  officialRenderer: () => typeof import('@rig-c/core/render-shared'),
  buildDir: string,
  animationNames: readonly string[],
  declaredPairs: ReadonlySet<string>,
  fps: number,
): FigureOpeningReading {
  if (animationNames.length === 0) {
    return { status: 'SKIP', reason: 'motion.json holds no animation, so there is no motion to read', fps, cell: 0, pairs: 0, animations: [], warnings: 0, openings: [] };
  }
  const skelPath = join(buildDir, 'skeleton.json');
  const atlasPath = join(buildDir, 'skeleton.atlas');
  if (!existsSync(skelPath)) {
    return { status: 'SKIP', reason: 'skeleton.json was not written', fps, cell: 0, pairs: 0, animations: [...animationNames], warnings: 0, openings: [] };
  }
  const api = officialRenderer();
  const cand = api.loadCandidate(
    {
      skeletonText: readFileSync(skelPath, 'utf8'),
      atlasText: existsSync(atlasPath) ? readFileSync(atlasPath, 'utf8') : null,
      atlasDir: buildDir,
      label: buildDir,
    },
    { skeleton: skelPath, atlas: atlasPath },
    undefined,
  );
  const openings: FigureOpeningHit[] = [];
  let maxPairs = 0;
  let firstCell = 0;
  for (const anim of animationNames) {
    const sampledFrames = api.throughPoser(cand.choice, (poser) => api.sampleAnimation(poser, anim, fps)).value;
    if (sampledFrames.length === 0) continue;
    let xMin = Infinity;
    let yMin = Infinity;
    let xMax = -Infinity;
    let yMax = -Infinity;
    for (const f of sampledFrames) {
      for (const p of f.pieces) {
        for (let i = 0; i + 1 < p.world.length; i += 2) {
          const x = p.world[i];
          const y = p.world[i + 1];
          if (x < xMin) xMin = x;
          if (x > xMax) xMax = x;
          if (y < yMin) yMin = y;
          if (y > yMax) yMax = y;
        }
      }
    }
    if (!Number.isFinite(xMin) || xMax <= xMin || yMax <= yMin) continue;
    const pad = 4;
    xMin -= pad;
    yMin -= pad;
    xMax += pad;
    yMax += pad;
    const vpW = xMax - xMin;
    const vpH = yMax - yMin;
    const cell = Math.max(0.5, Math.max(vpW, vpH) / 512);
    const cellRounded = round3(cell);
    if (firstCell === 0) firstCell = cellRounded;
    const gw = Math.max(1, Math.ceil(vpW / cell));
    const gh = Math.max(1, Math.ceil(vpH / cell));
    const f0 = sampledFrames[0];
    const slotOrder: string[] = [];
    const setupMasks = new Map<string, Uint8Array>();
    const setupUnion = new Uint8Array(gw * gh);
    for (const p of f0.pieces) {
      let m = setupMasks.get(p.slot);
      if (m === undefined) {
        m = new Uint8Array(gw * gh);
        setupMasks.set(p.slot, m);
        slotOrder.push(p.slot);
      }
      rasterizePieceAlphaMask(cand, p, gw, gh, xMin, yMax, cell, m);
    }
    for (const m of setupMasks.values()) {
      for (let i = 0; i < gw * gh; i++) if (m[i] === 1) setupUnion[i] = 1;
    }
    interface PairSetup {
      pair: string;
      under: string;
      above: string;
      mu: Uint8Array;
      mv: Uint8Array;
      box: [number, number, number, number];
      allowed_cells: number;
      opens: number[];
      worstFrame: number;
      worstTime: number;
      worstCells: number;
    }
    const pairSetups: PairSetup[] = [];
    for (let u = 0; u < slotOrder.length; u++) {
      const under = slotOrder[u];
      const mu = setupMasks.get(under)!;
      for (let v = u + 1; v < slotOrder.length; v++) {
        const above = slotOrder[v];
        const pair = [under, above].sort().join('|');
        if (declaredPairs.has(pair)) continue;
        const mv = setupMasks.get(above)!;
        let hasOverlap = false;
        let bx0 = gw;
        let by0 = gh;
        let bx1 = -1;
        let by1 = -1;
        for (let py = 0; py < gh; py++) {
          const rowOff = py * gw;
          for (let px = 0; px < gw; px++) {
            const idx = rowOff + px;
            if (mu[idx] === 1 && mv[idx] === 1) {
              hasOverlap = true;
              if (px < bx0) bx0 = px;
              if (px > bx1) bx1 = px;
              if (py < by0) by0 = py;
              if (py > by1) by1 = py;
            }
          }
        }
        if (!hasOverlap) continue;
        const box: [number, number, number, number] = [
          round3(xMin + bx0 * cell),
          round3(yMax - (by1 + 1) * cell),
          round3(xMin + (bx1 + 1) * cell),
          round3(yMax - by0 * cell),
        ];
        const allowed_cells = Math.round(Math.max(box[2] - box[0], box[3] - box[1]) / cell);
        pairSetups.push({ pair, under, above, mu, mv, box, allowed_cells, opens: [], worstFrame: -1, worstTime: 0, worstCells: 0 });
      }
    }
    if (pairSetups.length > maxPairs) maxPairs = pairSetups.length;
    if (pairSetups.length === 0) continue;
    const frameUnion = new Uint8Array(gw * gh);
    const pairUnion = new Uint8Array(gw * gh);
    const openedCells = new Int32Array(gw * gh);
    for (let fi = 1; fi < sampledFrames.length; fi++) {
      frameUnion.fill(0);
      const fr = sampledFrames[fi];
      for (const p of fr.pieces) {
        rasterizePieceAlphaMask(cand, p, gw, gh, xMin, yMax, cell, frameUnion);
      }
      const filled = fillHoles({ width: gw, height: gh, data: frameUnion });
      let openedCount = 0;
      for (let idx = 0; idx < gw * gh; idx++) {
        if (frameUnion[idx] === 0 && filled.data[idx] === 1 && setupUnion[idx] === 1) {
          openedCells[openedCount++] = idx;
        }
      }
      if (openedCount === 0) continue;
      let frameSlotMasks: Map<string, Uint8Array> | null = null;
      const slotMaskAtFrame = (slot: string): Uint8Array => {
        if (frameSlotMasks === null) frameSlotMasks = new Map<string, Uint8Array>();
        let m = frameSlotMasks.get(slot);
        if (m !== undefined) return m;
        m = new Uint8Array(gw * gh);
        for (const p of fr.pieces) {
          if (p.slot === slot) rasterizePieceAlphaMask(cand, p, gw, gh, xMin, yMax, cell, m);
        }
        frameSlotMasks.set(slot, m);
        return m;
      };
      for (const ps of pairSetups) {
        if (openedCount <= ps.allowed_cells) continue;
        const mu = ps.mu;
        const mv = ps.mv;
        let preFound = 0;
        for (let k = 0; k < openedCount; k++) {
          const idx = openedCells[k];
          if (mu[idx] === 1 && mv[idx] === 1) preFound++;
        }
        if (preFound <= ps.allowed_cells) continue;
        const fmu = slotMaskAtFrame(ps.under);
        const fmv = slotMaskAtFrame(ps.above);
        for (let i = 0; i < gw * gh; i++) pairUnion[i] = fmu[i] | fmv[i];
        const pairFilled = fillHoles({ width: gw, height: gh, data: pairUnion }).data;
        let found = 0;
        for (let k = 0; k < openedCount; k++) {
          const idx = openedCells[k];
          if (mu[idx] === 1 && mv[idx] === 1 && pairFilled[idx] === 1) found++;
        }
        if (found > ps.allowed_cells) {
          ps.opens.push(fr.index);
          if (found > ps.worstCells) {
            ps.worstCells = found;
            ps.worstFrame = fr.index;
            ps.worstTime = round3(fr.time);
          }
        }
      }
    }
    for (const ps of pairSetups) {
      if (ps.opens.length > 0) {
        openings.push({
          ...checkRow('figure_openings.openings', 'pair', true, [ps.under, ps.above]),
          pair: ps.pair,
          under: ps.under,
          above: ps.above,
          animation: anim,
          frame: ps.worstFrame,
          time: ps.worstTime,
          opens: ps.opens,
          cell: cellRounded,
          found_cells: ps.worstCells,
          allowed_cells: ps.allowed_cells,
          box: ps.box,
        });
      }
    }
  }
  if (maxPairs === 0) {
    return {
      status: 'SKIP',
      reason: 'no undeclared layer pair shares a cell at the setup pose, so there is no pair to read',
      fps,
      cell: firstCell,
      pairs: 0,
      animations: [...animationNames],
      warnings: 0,
      openings: [],
    };
  }
  return {
    status: openings.length > 0 ? 'WARN' : 'CLEAR',
    fps,
    cell: firstCell,
    pairs: maxPairs,
    animations: [...animationNames],
    warnings: openings.length,
    openings,
  };
}

/** Issue #933: one console warning line for an undeclared layer pair opening inside the figure over motion. */
export function figureOpeningWarnText(h: FigureOpeningHit): string {
  const spanW = Math.max(1, Math.round(h.box[2] - h.box[0]));
  const spanH = Math.max(1, Math.round(h.box[3] - h.box[1]));
  return `WARN opening "${h.pair}" above "${h.above}" (under "${h.under}") on ${h.opens.length} frame(s) ${frameRuns(h.opens)}, worst frame ${h.frame} (t = ${h.time}s) in "${h.animation}": found ${h.found_cells} cell(s), <= ${h.allowed_cells} cell(s) allowed in ${spanW}x${spanH} world units at ${h.cell} world units/cell — transparent opening inside the figure over motion on an undeclared layer pair (not a bar)`;
}

/** Issue #933: the console lines for undeclared layer pair openings inside the figure over motion. */
export function figureOpeningLines(reading: FigureOpeningReading): string[] {
  if (reading.status === 'SKIP') return [`figure_openings: SKIP — ${String(reading.reason)}`];
  const head = `figure_openings: ${reading.status} — ${reading.pairs} undeclared setup-overlapping pair(s) in ${reading.animations.length} animation(s) (${reading.animations.join(', ')}) at ${reading.fps} fps (cell ${reading.cell} world units): ${reading.warnings} warning(s), never a bar`;
  return [head, ...reading.openings.map(figureOpeningWarnText)];
}

/** The {@link InputFileRecord} of `bytes`, recorded as `recorded`: the one place a record's digest is taken. */
export function inputFileRecord(bytes: Uint8Array, recorded: string): InputFileRecord {
  return { path: recorded, sha256: createHash('sha256').update(bytes).digest('hex') };
}

export function skip(reason: string): Extract<JudgementLine, { status: 'SKIP' }> {
  return { status: 'SKIP', reason };
}

/**
 * The bones a part's attachments are bound to in the default skin (issue #231): a mesh's weights, or its slot's
 * bone for an attachment that carries no weights.
 */
export function boundBones(rig: Record<string, unknown>, part: string, attachmentKey?: string): Set<string> {
  const slot = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find((sl) => sl.name === part);
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = skin[part];
  const atts = !isRecord(onSlot) ? [] : attachmentKey !== undefined ? [onSlot[attachmentKey]]
    : isRecord(onSlot[part]) ? [onSlot[part]] : Object.values(onSlot);
  const bound = new Set<string>();
  for (const a of atts) {
    if (isRecord(a) && Array.isArray(a.weights)) for (const v of a.weights) for (const w of Array.isArray(v) ? v : []) if (isRecord(w) && typeof w.bone === 'string') bound.add(w.bone);
    if (!(isRecord(a) && Array.isArray(a.weights)) && slot !== undefined && typeof slot.bone === 'string') bound.add(slot.bone);
  }
  return bound;
}

/**
 * The chains that carry a part (issues #231, #245): the bones its attachments
 * are bound to in the default skin ({@link boundBones}); the leaves among them
 * — those with no other of them below — each walked up the bone tree to the
 * first link of a chain `CHAIN_LAG` reads ({@link chainFigures}: two or more
 * rotate-keyed links, each under the one before at one period). Each chain is
 * its links' names from the root, once, in the order the leaves find them.
 */
export function chainsCarryingWith(
  chainFigures: typeof import('./instruments.ts').chainFigures,
  rig: Record<string, unknown>, motion: Record<string, unknown>, part: string): { found: string[][]; bound: Set<string> } {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const bound = boundBones(rig, part);
  const under = (b: string, anc: string): boolean => {
    const seen = new Set<string>();
    for (let x = parent.get(b) ?? null; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
      if (x === anc) return true;
      seen.add(x);
    }
    return false;
  };
  const leaves = [...bound].filter((b) => ![...bound].some((o) => o !== b && under(o, b)));
  const chains = chainFigures(rig, motion).chains.filter((c) => c.length >= 2);
  const chainOf = new Map<string, string[]>();
  for (const c of chains) for (const l of c) chainOf.set(l.bone, c.map((x) => x.bone));
  const found: string[][] = [];
  for (const leaf of leaves) {
    const seen = new Set<string>();
    for (let b: string | null = leaf; b !== null && !seen.has(b); b = parent.get(b) ?? null) {
      seen.add(b);
      const c = chainOf.get(b);
      if (c !== undefined) {
        if (!found.some((f) => f[0] === c[0])) found.push(c);
        break;
      }
    }
  }
  return { found, bound };
}

/**
 * One bone's world transform at the setup pose and on every frame of a set,
 * off the geometry {@link readGeometry} read beside those frames. A string
 * (the reason) when the set has no geometry file; a `CHECK_GEOMETRY_FILE`
 * refusal when the file disagrees with the frames it sits beside in what the
 * face half needs and the stretch does not read: the viewport (the transforms
 * would be carried onto another grid), the frame indices, the bone on the
 * setup pose and on every frame with six finite numbers, and each frame's time.
 */
export function boneTrackOf(geo: IdleGeometry | null, path: string, set: FrameSet, bone: string): BoneTrack | string {
  if (geo === null) return `${path} does not exist, so no bone's per-frame transform is known (rigc render writes it with --geometry)`;
  const gv = geo.viewport;
  const vp = set.viewport;
  const keys: Array<keyof Viewport> = ['x', 'y', 'width', 'height', 'scale', 'pixelWidth', 'pixelHeight'];
  const off = keys.filter((k) => gv?.[k] !== vp[k]);
  if (off.length > 0) return geometryProblem(path, `viewport ${off.map((k) => `${k} ${JSON.stringify(gv?.[k])}`).join(', ')}; the frames.json beside it says ${off.map((k) => `${k} ${vp[k]}`).join(', ')} — the transforms would be carried onto another grid`);
  const world = (bones: unknown, at: string): BoneWorld => {
    const b = Array.isArray(bones) ? bones.filter(isRecord).find((x) => x.name === bone) : undefined;
    if (b === undefined) return geometryProblem(path, `${at} has no bone "${bone}"`);
    const f = ['a', 'b', 'c', 'd', 'worldX', 'worldY'] as const;
    const bad = f.filter((k) => typeof b[k] !== 'number' || !Number.isFinite(b[k]));
    if (bad.length > 0) return geometryProblem(path, `${at} bone "${bone}" field(s) ${bad.map((k) => `"${k}" ${JSON.stringify(b[k])}`).join(', ')}; finite numbers are required`);
    return { a: b.a as number, b: b.b as number, c: b.c as number, d: b.d as number, worldX: b.worldX as number, worldY: b.worldY as number };
  };
  if (geo.frames.length !== set.frames.length || geo.frames.some((f, i) => f.index !== set.frames[i].index)) {
    return geometryProblem(path, `holds frame(s) [${geo.frames.map((f) => String(f.index)).join(', ')}]; the set holds [${set.frames.map((f) => f.index).join(', ')}]`);
  }
  const badTime = geo.times.findIndex((t) => typeof t !== 'number' || !Number.isFinite(t));
  if (badTime >= 0) return geometryProblem(path, `frame ${String(geo.frames[badTime].index)} field "time" is ${JSON.stringify(geo.times[badTime])}; a number of seconds is required`);
  return { bone, setup: world(geo.setupBones, 'setup'), frames: geo.frameBones.map((bs, i) => world(bs, `frame ${String(geo.frames[i].index)}`)), times: geo.times as number[] };
}

export function sameViewport(a: Viewport, b: Viewport): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.scale === b.scale && a.pixelWidth === b.pixelWidth && a.pixelHeight === b.pixelHeight;
}

export function geometryProblem(object: string, detail: string): never {
  refuseIfAny([{ code: 'CHECK_GEOMETRY_FILE', object, detail }]);
  throw new Error('unreachable');
}

export function numberArray(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'number' && Number.isFinite(x));
}

/**
 * The mesh half of a `rigc-geometry/1` file: every `rest` entry of kind
 * `mesh`, and each frame's attachments. Null when the file does not exist
 * (the line then says SKIP, naming it); a file that exists and does not hold
 * `frames` frames of well-formed vertices is refused naming what is wrong,
 * because a figure read off a half-written export would be a wrong number
 * printed as a measurement.
 */
export function readGeometry(path: string, frames: number): IdleGeometry | null {
  if (!existsSync(path)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    return geometryProblem(path, `does not parse as JSON: ${(err as Error).message}`);
  }
  if (!isRecord(raw) || raw.spec !== GEOMETRY_SPEC) return geometryProblem(path, `"spec" is ${JSON.stringify(isRecord(raw) ? raw.spec : raw)?.slice(0, 40)}; ${JSON.stringify(GEOMETRY_SPEC)} is required`);
  if (!Array.isArray(raw.rest) || !Array.isArray(raw.frames)) return geometryProblem(path, 'lacks "rest" or "frames"; a rigc-geometry/1 file carries both');
  if (raw.frames.length !== frames) return geometryProblem(path, `holds ${raw.frames.length} frame(s); the frame set beside it wrote ${frames}`);
  const meshes: MeshRest[] = [];
  for (const [i, r] of raw.rest.entries()) {
    if (!isRecord(r) || r.kind !== 'mesh') continue;
    const at = `rest[${i}] (slot ${JSON.stringify(r.slot)}, attachment ${JSON.stringify(r.attachment)})`;
    if (typeof r.slot !== 'string' || typeof r.attachment !== 'string') return geometryProblem(path, `${at} has no string "slot" and "attachment"`);
    if (!numberArray(r.vertices) || r.vertices.length % 2 !== 0) return geometryProblem(path, `${at} "vertices" is not an even-length array of finite numbers`);
    const n = r.vertices.length / 2;
    const tri = r.triangles;
    if (!numberArray(tri) || tri.length % 3 !== 0 || !tri.every((x) => Number.isInteger(x) && x >= 0 && x < n)) return geometryProblem(path, `${at} "triangles" is not index triplets into its ${n} vertices`);
    meshes.push({ slot: r.slot, attachment: r.attachment, vertices: r.vertices, triangles: tri });
  }
  const want = new Map(meshes.map((m) => [`${m.slot}\u0000${m.attachment}`, m.vertices.length]));
  const poses: GeometryPose[] = [];
  for (const [i, f] of raw.frames.entries()) {
    if (!isRecord(f) || typeof f.index !== 'number' || !Array.isArray(f.attachments)) return geometryProblem(path, `frames[${i}] has no "index" or "attachments"`);
    const attachments: GeometryPose['attachments'][number][] = [];
    for (const a of f.attachments) {
      if (!isRecord(a) || typeof a.slot !== 'string' || typeof a.attachment !== 'string') continue;
      const n = want.get(`${a.slot}\u0000${a.attachment}`);
      if (n === undefined) continue;
      if (!numberArray(a.vertices) || a.vertices.length !== n) {
        return geometryProblem(path, `frame ${f.index} mesh "${a.slot}" attachment "${a.attachment}" has ${Array.isArray(a.vertices) ? a.vertices.length : 'no'} vertex number(s); its rest entry has ${n}`);
      }
      attachments.push({ slot: a.slot, attachment: a.attachment, vertices: a.vertices });
    }
    poses.push({ index: f.index, attachments });
  }
  return {
    meshes,
    frames: poses,
    viewport: isRecord(raw.viewport) ? raw.viewport : null,
    setupBones: isRecord(raw.setup) ? raw.setup.bones : undefined,
    frameBones: raw.frames.map((f) => (isRecord(f) ? f.bones : undefined)),
    times: raw.frames.map((f) => (isRecord(f) ? f.time : undefined)),
  };
}

/**
 * Every attachment a `rigc-geometry/1` file shows, frame by frame, keyed by
 * its slot: the posed vertices with the rest vertices and triangles of the
 * same slot and attachment — regions and meshes alike, which a seam
 * requirement reads (issue #111). Read only for a `seam` requirement, so a
 * run without one reads the file exactly as before ({@link readGeometry}).
 * A file that is not a whole export of `frames` frames — a rest entry without
 * well-formed vertices and triangles, a frame showing an attachment with no
 * rest entry or another vertex count — is refused naming what is wrong.
 */
export function attachmentPoses(path: string, frames: number): Array<Map<string, PosedAttachment>> {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    return geometryProblem(path, `does not read as JSON: ${(err as Error).message}`);
  }
  if (!isRecord(raw) || !Array.isArray(raw.rest) || !Array.isArray(raw.frames)) return geometryProblem(path, 'lacks "rest" or "frames"; a rigc-geometry/1 file carries both');
  if (raw.frames.length !== frames) return geometryProblem(path, `holds ${raw.frames.length} frame(s); the frame set beside it wrote ${frames}`);
  const rest = new Map<string, { vertices: number[]; triangles: number[] }>();
  for (const [i, r] of raw.rest.entries()) {
    if (!isRecord(r) || typeof r.slot !== 'string' || typeof r.attachment !== 'string') return geometryProblem(path, `rest[${i}] has no string "slot" and "attachment"`);
    const at = `rest[${i}] (slot ${JSON.stringify(r.slot)}, attachment ${JSON.stringify(r.attachment)})`;
    if (!numberArray(r.vertices) || r.vertices.length % 2 !== 0) return geometryProblem(path, `${at} "vertices" is not an even-length array of finite numbers`);
    const n = r.vertices.length / 2;
    const tri = r.triangles;
    if (!numberArray(tri) || tri.length % 3 !== 0 || !tri.every((x) => Number.isInteger(x) && x >= 0 && x < n)) return geometryProblem(path, `${at} "triangles" is not index triplets into its ${n} vertices`);
    rest.set(`${r.slot}\u0000${r.attachment}`, { vertices: r.vertices, triangles: tri });
  }
  return raw.frames.map((f, i) => {
    if (!isRecord(f) || !Array.isArray(f.attachments)) return geometryProblem(path, `frames[${i}] has no "attachments"`);
    const shown = new Map<string, PosedAttachment>();
    for (const a of f.attachments) {
      if (!isRecord(a) || typeof a.slot !== 'string' || typeof a.attachment !== 'string') return geometryProblem(path, `frames[${i}] holds an attachment with no string "slot" and "attachment"`);
      const r = rest.get(`${a.slot}\u0000${a.attachment}`);
      if (r === undefined) return geometryProblem(path, `frames[${i}] shows slot "${a.slot}" attachment "${a.attachment}", which "rest" has no entry for`);
      if (!numberArray(a.vertices) || a.vertices.length !== r.vertices.length) return geometryProblem(path, `frames[${i}] slot "${a.slot}" attachment "${a.attachment}" has ${Array.isArray(a.vertices) ? a.vertices.length : 'no'} vertex number(s); its rest entry has ${r.vertices.length}`);
      shown.set(a.slot, { rest: r.vertices, posed: a.vertices, triangles: r.triangles });
    }
    return shown;
  });
}

export type StepBinding = { bone: string; x: number; y: number; weight: number };

/** Recover only a replay that reproduces every written share on the named vertices. */
function weightCutReplay(loadConfigWithBytes: typeof import('./config.ts').loadConfigWithBytes, writtenShares: typeof import('./rig.ts').writtenShares, rig: Record<string, unknown>, part: string, rows: ReadonlyMap<number, StepBinding[]>, context?: WeightStepContext): { raw: Map<number, Influence[]>; limits: InfluenceLimits } | null {
  if (context?.config === undefined || context.stage === undefined) return null;
  try {
    const loaded = loadConfigWithBytes(context.config.path);
    if (inputFileRecord(loaded.bytes, context.config.path).sha256 !== context.config.sha256) return null;
    const mesh = loaded.config.meshes[part];
    if (mesh === undefined || !('grid' in mesh || 'contour' in mesh) || (mesh.rule !== undefined && mesh.rule !== 'distance')) return null;
    const named = new Map<string, Segment[]>();
    const chains = new Map<string, Segment[]>();
    for (const bone of loaded.config.bones) {
      if ('chain' in bone) {
        const chain = bone.points.map((point, i): Segment => ({ bone: `${bone.chain}${i}`, a: point, b: bone.points[i + 1] ?? bone.tip }));
        chains.set(bone.chain, chain);
        for (const segment of chain) named.set(segment.bone, [segment]);
      } else if (bone.tip !== undefined) named.set(bone.name, [{ bone: bone.name, a: bone.at, b: bone.tip }]);
    }
    const segments: Segment[] = [];
    for (const entry of mesh.segments) {
      if (typeof entry !== 'string') segments.push({ bone: entry[0], a: entry[1], b: entry[2] });
      else {
        const found = chains.get(entry) ?? named.get(entry);
        if (found === undefined) return null;
        segments.push(...found);
      }
    }
    const transforms = setupWorld(rig);
    const limits = meshLimits(mesh.influences);
    const raw = new Map<number, Influence[]>();
    for (const [vertex, bindings] of rows) {
      const first = bindings[0];
      if (first === undefined) return null;
      const transform = transforms.get(first.bone);
      if (transform === undefined) return null;
      const point: Point = [transform.a * first.x + transform.b * first.y + transform.worldX - context.stage.x,
        cropToSpineY(transform.c * first.x + transform.d * first.y + transform.worldY - context.stage.y, context.stage.height)];
      const cut = influences(point, segments, mesh.r, limits, mesh.exponent);
      const written = writtenShares({ influences: cut, region: -1, g: 0 }, limits.floor);
      const actual = new Map(bindings.map((binding) => [binding.bone, binding.weight]));
      if (written.length !== actual.size || written.some((binding) => actual.get(binding.bone) !== binding.weight)) return null;
      raw.set(vertex, influences(point, segments, mesh.r, { maxInfluences: Number.MAX_SAFE_INTEGER, minWeight: 0 }, mesh.exponent));
    }
    return { raw, limits };
  } catch {
    // A missing, stale or unsupported config cannot prove the cause of emitted weights.
    return null;
  }
}

/** Show the first differing bone per edge in written-share order; a cut cause needs a matching production replay. */
export function weightStepTextWith(
  loadConfigWithBytes: typeof import('./config.ts').loadConfigWithBytes,
  writtenShares: typeof import('./rig.ts').writtenShares,
  rig: Record<string, unknown>, slot: string, attachment: string, vertices: readonly number[], context?: WeightStepContext): string {
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = onSlot[attachment];
  if (!isRecord(att) || !Array.isArray(att.weights)) return '';
  const rows = new Map<number, StepBinding[]>();
  for (const vertex of vertices) {
    const row = att.weights[vertex];
    if (!Array.isArray(row) || row.some((binding) => !isRecord(binding) || typeof binding.bone !== 'string' ||
      typeof binding.x !== 'number' || typeof binding.y !== 'number' || typeof binding.weight !== 'number')) return '';
    rows.set(vertex, (row as StepBinding[]).filter((binding) => binding.weight > 0));
  }
  const steps: Array<{ a: number; b: number; bone: string; aShare: number; bShare: number }> = [];
  const ordered = [...rows.keys()];
  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      const a = ordered[i], b = ordered[j];
      const left = new Map(rows.get(a)!.map((binding) => [binding.bone, binding.weight]));
      const right = new Map(rows.get(b)!.map((binding) => [binding.bone, binding.weight]));
      for (const bone of new Set([...left.keys(), ...right.keys()])) {
        if (left.has(bone) !== right.has(bone)) {
          steps.push({ a, b, bone, aShare: left.get(bone) ?? 0, bShare: right.get(bone) ?? 0 });
          break;
        }
      }
    }
  }
  if (steps.length === 0) return '';
  const replay = weightCutReplay(loadConfigWithBytes, writtenShares, rig, slot, rows, context);
  let madeByCut = false;
  const text = steps.map((step) => {
    const observed = `edge ${step.a}-${step.b} bone "${step.bone}": vertex ${step.a} share ${step.aShare}, vertex ${step.b} share ${step.bShare}`;
    if (replay === null) return observed;
    const missing = step.aShare === 0 ? step.a : step.b;
    const raw = replay.raw.get(missing)!;
    const rank = raw.findIndex((binding) => binding.bone === step.bone);
    if (rank < 0 || raw[rank].weight <= 0) return observed;
    const before = `pre-cut share ${round6(raw[rank].weight)} on vertex ${missing}`;
    if (rank >= replay.limits.maxInfluences) {
      madeByCut = true;
      return `${observed}, made by the influence cut (maxInfluences ${replay.limits.maxInfluences}; ${before})`;
    }
    const total = raw.slice(0, replay.limits.maxInfluences).reduce((sum, binding) => sum + binding.weight, 0);
    const capped = raw[rank].weight / total;
    if ((replay.limits.floor ?? 'cut') === 'cut' && capped < replay.limits.minWeight) {
      madeByCut = true;
      return `${observed}, made by the influence cut (floor ${replay.limits.minWeight}; capped share ${round6(capped)}; ${before})`;
    }
    return `${observed}, replayed floor "${replay.limits.floor ?? 'cut'}"; ${before}`;
  });
  const fix = `meshes.${slot}.influences {"maxInfluences": null, "floor": "continuous"}`;
  const remedy = replay === null ? `; pre-cut shares unavailable; if the influence cut made this step: ${fix}` : madeByCut ? `; use ${fix}` : '';
  return `weight step ${text.join('; ')}${remedy}`;
}

/**
 * Issue #314: what a failing edge's two vertices hang on, read off rig.json and motion.json — so the cause reads off
 * the line rather than off a hand decoding of the weight runs. Each vertex's bones from the default skin's weights,
 * the largest two by weight (equal weights in rig.json's order), with how many it has; then every bone named, grouped
 * by the idle chain it hangs on — the nearest link at or above it of a chain `CHAIN_LAG` reads
 * ({@link chainFigures}: two or more rotate-keyed links at one period), each chain named once, by its first link — and
 * the bones on none. A mesh with no weights rides its slot's bone, and an attachment the skin does not hold, or a
 * vertex its weights do not reach, is said rather than guessed.
 */
export function edgeBonesTextWith(
  chainFigures: typeof import('./instruments.ts').chainFigures,
  rig: Record<string, unknown>, motion: Record<string, unknown>, slot: string, attachment: string, edge: readonly number[]): string {
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = onSlot[attachment];
  if (!isRecord(att)) return `its weights are not read: rig.json's default skin holds no attachment "${attachment}" on slot "${slot}"`;
  if (!Array.isArray(att.weights)) {
    const sl = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find((x) => x.name === slot);
    return `the mesh carries no weights, so vertex ${edge.join(' and vertex ')} ride slot "${slot}"'s bone ${sl !== undefined && typeof sl.bone === 'string' ? `"${sl.bone}"` : '(rig.json names none)'}`;
  }
  const weights = att.weights;
  const missing = edge.filter((v) => !Array.isArray(weights[v]));
  if (missing.length > 0) return `its weights are not read: rig.json's mesh "${attachment}" weights ${weights.length} vertices, and vertex ${missing.join(' and ')} is not among them`;
  const named: string[] = [];
  const parts = edge.map((v, i) => {
    const list = (weights[v] as unknown[]).filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') as Array<{ bone: string; weight: number }>;
    const top = [...list].sort((a, b) => b.weight - a.weight).slice(0, 2);
    for (const w of top) if (!named.includes(w.bone)) named.push(w.bone);
    const shown = top.map((w) => `"${w.bone}" ${w.weight}`).join(', ');
    return `${i === 0 ? `vertex ${v} is weighted to` : `vertex ${v} to`} ${shown}${list.length > 2 ? ` (the largest 2 of ${list.length})` : ''}`;
  });
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const parent = new Map(bones.filter((b) => typeof b.name === 'string').map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const firstLink = new Map<string, string>();
  for (const c of chainFigures(rig, motion).chains) if (c.length >= 2) for (const l of c) firstLink.set(l.bone, c[0].bone);
  const carries = new Map<string, string[]>();
  const none: string[] = [];
  for (const b of named) {
    let chain: string | null = null;
    const seen = new Set<string>();
    for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
      const f = firstLink.get(x);
      if (f !== undefined) {
        chain = f;
        break;
      }
      seen.add(x);
    }
    if (chain === null) none.push(b);
    else carries.set(chain, [...(carries.get(chain) ?? []), b]);
  }
  const quoted = (l: readonly string[]): string => l.map((n) => `"${n}"`).join(', ');
  const chains =
    carries.size === 0
      ? 'none of these bones hangs on a chain of the idle'
      : `on the idle's chains, ${[...carries].map(([c, l]) => `the chain from "${c}" carries ${quoted(l)}`).join(' and ')}${none.length === 0 ? '' : `, and ${quoted(none)} ${none.length === 1 ? 'hangs' : 'hang'} on none`}`;
  return `${parts.join(' and ')}; ${chains}`;
}

/**
 * Issue #1406: stream `seam-cells.json` (`rig-parts-seam-cells/1`) frame by frame so peak
 * JS string length is a single frame while emitting the exact bytes `serializeCheckRows` writes.
 */
export function streamMotionSeamCellSidecar(evidence: MotionCellSidecar, sink: (chunk: string) => void): void {
  if (evidence.frames.length === 0) {
    sink(`{\n "spec": ${JSON.stringify(evidence.spec)},\n "frames": [`);
    sink(']\n}\n');
    return;
  }
  sink(`{\n "spec": ${JSON.stringify(evidence.spec)},\n "frames": [\n`);
  for (let i = 0; i < evidence.frames.length; i++) {
    const suffix = i + 1 < evidence.frames.length ? ',\n' : '\n';
    sink(`  ${JSON.stringify(evidence.frames[i], null, 1).replaceAll('\n', '\n  ')}${suffix}`);
  }
  sink(' ]\n}\n');
}

/** Compute the SHA-256 of the streamed `seam-cells.json` chunks without building a whole-document string. */
export function hashMotionSeamCellSidecar(evidence: MotionCellSidecar): string {
  const hash = createHash('sha256');
  streamMotionSeamCellSidecar(evidence, (chunk) => { hash.update(chunk); });
  return hash.digest('hex');
}

/** Write `seam-cells.json` chunk by chunk through one file descriptor; `onChunk` supports mid-stream failure controls. */
export function writeMotionSeamCellSidecar(path: string, evidence: MotionCellSidecar, onChunk?: (chunk: string, index: number) => void): void {
  const fd = openSync(path, 'w');
  let index = 0;
  try {
    streamMotionSeamCellSidecar(evidence, (chunk) => {
      writeSync(fd, chunk);
      onChunk?.(chunk, index++);
    });
  } finally {
    closeSync(fd);
  }
}

interface StreamedSidecarFrameSummary {
  frame: MotionCellFrame;
  cellsLength: number | null;
  cellsValid: boolean;
  classes: { figure: number; background: number; other: number };
}

function summarizeStreamedFrame(path: string, parsed: Record<string, unknown>, startOffset: number, endOffset: number): StreamedSidecarFrameSummary {
  const cells = Array.isArray(parsed.cells) ? parsed.cells : null;
  let cellsValid = cells !== null;
  const classes = { figure: 0, background: 0, other: 0 };
  if (cells !== null) {
    for (const cell of cells) {
      if (!isRecord(cell) || typeof cell.x !== 'number' || !Number.isFinite(cell.x) || typeof cell.y !== 'number' || !Number.isFinite(cell.y) ||
          !(cell.setupTop === null || typeof cell.setupTop === 'string' && cell.setupTop.length > 0) ||
          !(cell.setupUnder === null || typeof cell.setupUnder === 'string' && cell.setupUnder.length > 0) ||
          !['figure', 'background', 'other'].includes(String(cell.class))) cellsValid = false;
      else classes[cell.class as MotionOpenCell['class']]++;
    }
  }
  const frame = { ...parsed } as unknown as MotionCellFrame;
  Object.defineProperty(frame, 'cells', {
    enumerable: true,
    configurable: true,
    get(): MotionOpenCell[] {
      const slice = Buffer.allocUnsafe(endOffset - startOffset);
      const fd = openSync(path, 'r');
      try { readSync(fd, slice, 0, slice.length, startOffset); }
      finally { closeSync(fd); }
      const loaded = (JSON.parse(slice.toString('utf8')) as { cells: MotionOpenCell[] }).cells;
      Object.defineProperty(frame, 'cells', { value: loaded, enumerable: true, configurable: true, writable: true });
      return loaded;
    },
  });
  return { frame, cellsLength: cells === null ? null : cells.length, cellsValid, classes };
}

/**
 * Single-pass streamed reader for `seam-cells.json`: hashes raw byte chunks without allocating
 * a whole-file string or buffer, verifies the canonical streamed frame layout, and summarizes
 * each frame's cells one frame at a time.
 */
function scanMotionSeamCellSidecarFile(path: string, expectedSha256: string, bad: (object: string, detail: string) => never, chunkBytes = 8 * 1024 * 1024): StreamedSidecarFrameSummary[] {
  let fd: number;
  try { fd = openSync(path, 'r'); }
  catch { return bad(path, 'referenced cell sidecar is missing or unreadable; unavailable is not zero'); }
  const hash = createHash('sha256');
  const step = Math.max(1, Math.floor(chunkBytes));
  const buf = Buffer.allocUnsafe(step);
  let totalBytes = 0;
  let state: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 = 0;
  let failure: 'json' | 'layout' | null = null;
  let carry: Buffer = Buffer.alloc(0);
  let carryStartOffset = 0;
  let frameChunks: Buffer[] = [];
  let frameStartOffset = 0;
  let frameBytes = 0;
  const summaries: StreamedSidecarFrameSummary[] = [];
  try {
    for (;;) {
      let n: number;
      try { n = readSync(fd, buf, 0, buf.length, totalBytes); }
      catch { return bad(path, 'referenced cell sidecar is missing or unreadable; unavailable is not zero'); }
      if (n === 0) break;
      const raw = buf.subarray(0, n);
      hash.update(raw);
      const rawStartOffset = totalBytes;
      totalBytes += n;
      if (failure !== null) continue;
      const chunk = carry.length === 0 ? raw : Buffer.concat([carry, raw]);
      const chunkBaseOffset = carry.length === 0 ? rawStartOffset : carryStartOffset;
      let lineStart = 0;
      while (lineStart < chunk.length && failure === null) {
        if (state === 4) {
          const runStart = lineStart;
          let closedFrame = false;
          while (lineStart < chunk.length) {
            const nl = chunk.indexOf(0x0a, lineStart);
            if (nl === -1) break;
            if (nl - lineStart >= 3 && chunk[lineStart] === 0x20 && chunk[lineStart + 1] === 0x20 && chunk[lineStart + 2] === 0x20) {
              if (frameBytes + (nl + 1 - runStart) > 0x7fff_ff00) { failure = 'layout'; closedFrame = true; break; }
              lineStart = nl + 1;
              continue;
            }
            if (lineStart > runStart) {
              const piece = Buffer.from(chunk.subarray(runStart, lineStart));
              frameChunks.push(piece);
              frameBytes += piece.length;
            }
            const closeLine = chunk.subarray(lineStart, nl).toString('utf8');
            const closeLineFileOffset = chunkBaseOffset + lineStart;
            lineStart = nl + 1;
            if (closeLine !== '  },' && closeLine !== '  }') { failure = 'layout'; closedFrame = true; break; }
            frameChunks.push(Buffer.from('  }'));
            const frameEndOffset = closeLineFileOffset + 3;
            const frameText = Buffer.concat(frameChunks).toString('utf8');
            frameChunks = [];
            frameBytes = 0;
            let parsed: unknown;
            try { parsed = JSON.parse(frameText) as unknown; }
            catch { failure = 'json'; closedFrame = true; break; }
            if (!isRecord(parsed) || `  ${JSON.stringify(parsed, null, 1).replaceAll('\n', '\n  ')}` !== frameText) {
              failure = 'layout';
              closedFrame = true;
              break;
            }
            summaries.push(summarizeStreamedFrame(path, parsed, frameStartOffset, frameEndOffset));
            state = closeLine === '  },' ? 3 : 5;
            closedFrame = true;
            break;
          }
          if (!closedFrame) {
            if (lineStart > runStart) {
              const piece = Buffer.from(chunk.subarray(runStart, lineStart));
              frameChunks.push(piece);
              frameBytes += piece.length;
              if (frameBytes > 0x7fff_ff00) failure = 'layout';
            }
            break;
          }
        } else {
          const nl = chunk.indexOf(0x0a, lineStart);
          if (nl === -1) break;
          const lineFileOffset = chunkBaseOffset + lineStart;
          const line = chunk.subarray(lineStart, nl).toString('utf8');
          lineStart = nl + 1;
          if (state === 0) {
            if (line === '{') state = 1;
            else failure = 'layout';
          } else if (state === 1) {
            if (line === ' "spec": "rig-parts-seam-cells/1",') state = 2;
            else failure = 'layout';
          } else if (state === 2) {
            if (line === ' "frames": []') state = 6;
            else if (line === ' "frames": [') state = 3;
            else failure = 'layout';
          } else if (state === 3) {
            if (line === '  {') {
              frameChunks = [Buffer.from('  {\n')];
              frameBytes = 4;
              frameStartOffset = lineFileOffset;
              state = 4;
            } else failure = 'layout';
          } else if (state === 5) {
            if (line === ' ]') state = 6;
            else failure = 'layout';
          } else if (state === 6) {
            if (line === '}') state = 7;
            else failure = 'layout';
          } else {
            failure = 'layout';
          }
        }
      }
      if (failure === null) {
        if (lineStart < chunk.length) {
          carry = Buffer.from(chunk.subarray(lineStart));
          carryStartOffset = chunkBaseOffset + lineStart;
          if (carry.length > 4 * 1024 * 1024) failure = 'layout';
        } else {
          carry = Buffer.alloc(0);
          carryStartOffset = totalBytes;
        }
      }
    }
  } finally {
    closeSync(fd);
  }
  const digest = hash.digest('hex');
  if (digest !== expectedSha256) bad(path, `SHA-256 is ${digest}; required ${expectedSha256}`);
  if (failure !== null || state !== 7 || carry.length !== 0) {
    if (totalBytes <= 4 * 1024 * 1024) {
      let value: unknown;
      try { value = JSON.parse(readFileSync(path, 'utf8')) as unknown; }
      catch { return bad(path, 'requires a JSON rig-parts-seam-cells/1 document'); }
      if (!isRecord(value) || value.spec !== 'rig-parts-seam-cells/1' || !Array.isArray(value.frames)) {
        return bad(path, 'requires rig-parts-seam-cells/1 frames');
      }
      return bad(path, 'requires canonical rig-parts-seam-cells/1 streamed frame layout');
    }
    if (failure === 'json') return bad(path, 'requires a JSON rig-parts-seam-cells/1 document');
    return bad(path, 'requires canonical rig-parts-seam-cells/1 streamed frame layout');
  }
  return summaries;
}
