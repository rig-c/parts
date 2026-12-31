/**
 * The instruments behind `check`'s six judgement lines (issue #11, and #31
 * for texture stretch): what an eye used to be asked about a rendered idle,
 * turned into figures read off rigc's frames, its `geometry.json`,
 * `parts.json` and `motion.json`.
 *
 * Everything here is pure: frames, part records and specs in, figures out.
 * `src/check.ts` owns the rigc renders that produce the frames and the bars
 * the figures are held to.
 *
 * ⭐ **A region is chosen by the See-through tag a part came from, never by a
 * part's name** (`parts.json`'s `from`, read through `src/tags.ts`). The
 * torso is `topwear`, the feet `footwear`, the eyes `eyewhite`, the swinging
 * cloth `handwear` and `bottomwear`, the face `face` less the parts drawn on
 * it (`eyewhite`, `irides`, `eyelash`, `eyebrow`, `mouth`). A part is drawn by
 * the slot of its own name — the rig stage's contract, which `check` holds
 * with `CHECK_PART_SLOT_PRESENT` — so a region's slots follow from its parts.
 *
 * A chain is read off the rig's bone TREE and the idle's rotate tracks, not
 * off link names: a keyed bone's chain parent is its nearest ancestor that is
 * itself keyed, which is also how the control bones `<bone>_ctl` fall into
 * place without being recognised by their suffix.
 */
import { foldName, PartsError } from './errors.ts';
import type { StageBox, Viewport } from './check.ts';
import { cropToSpineY } from './coords.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { type PartRecord, type PartsFile, tagOf } from './parts.ts';
import type { Raster } from './raster/types.ts';
import { type BaseTag, readTag } from './tags.ts';

// ---------------------------------------------------------------------------
// regions, by tag
// ---------------------------------------------------------------------------

/**
 * The v3 base tag a part came from, or null for a `painting:` patch — which no
 * tag classifies, so no region picks it — or a `from` that is neither
 * (readParts already refused that).
 */
export function baseTagOf(p: PartRecord): BaseTag | null {
  const t = tagOf(p.from);
  return t === null ? null : (readTag(t)?.base ?? null);
}

export function partsTagged(parts: PartsFile, tags: readonly BaseTag[]): PartRecord[] {
  return parts.parts.filter((p) => {
    const t = baseTagOf(p);
    return t !== null && tags.includes(t);
  });
}

export const TORSO_TAGS: readonly BaseTag[] = ['topwear'];
export const FEET_TAGS: readonly BaseTag[] = ['footwear'];
export const EYE_TAGS: readonly BaseTag[] = ['eyewhite'];
export const SWING_TAGS: readonly BaseTag[] = ['handwear', 'bottomwear'];
export const FACE_TAGS: readonly BaseTag[] = ['face'];
/** Drawn on the face and moved by the blink or the mouth: left out of the face-outline region. */
export const FACE_FEATURE_TAGS: readonly BaseTag[] = ['eyewhite', 'irides', 'eyelash', 'eyebrow', 'mouth'];

/** A box in frame pixels, half-open: x0 <= x < x1, y0 <= y < y1, clipped to the frame. */
export interface PixelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Frame pixel x of rig (crop) pixel column u: crop -> world through the stage box, world -> frame through the viewport. */
function frameX(u: number, stage: StageBox, vp: Viewport): number {
  return (stage.x + u - vp.x) * vp.scale;
}

/** Frame pixel y of rig (crop) pixel row v; world y goes through `cropToSpineY`, the one door. */
function frameY(v: number, H: number, stage: StageBox, vp: Viewport): number {
  return (vp.y + vp.height - (stage.y + cropToSpineY(v, H))) * vp.scale;
}

/**
 * The frame-pixel box covering the union of parts' rig boxes: every frame
 * pixel any of them touches (floor of the near edge, ceil of the far one),
 * clipped to the frame. Null for no part or a box entirely off the frame.
 *
 * {@link frameX} and {@link frameY} carry pixel EDGES, continuous positions,
 * so they take no `0.5 (s - 1)` term: that term belongs to a map between
 * pixel indices, centre to centre (`rigToFrameMap` in check.ts, issue #209).
 * Rig pixel u's left edge is frame position s (stage.x + u - vp.x), and the
 * frame pixel holding it is that position's floor.
 */
export function frameBox(ps: readonly PartRecord[], rigH: number, stage: StageBox, vp: Viewport): PixelBox | null {
  if (ps.length === 0) return null;
  const x0 = Math.max(0, Math.floor(Math.min(...ps.map((p) => frameX(p.x, stage, vp)))));
  const x1 = Math.min(vp.pixelWidth, Math.ceil(Math.max(...ps.map((p) => frameX(p.x + p.w, stage, vp)))));
  const y0 = Math.max(0, Math.floor(Math.min(...ps.map((p) => frameY(p.y, rigH, stage, vp)))));
  const y1 = Math.min(vp.pixelHeight, Math.ceil(Math.max(...ps.map((p) => frameY(p.y + p.h, rigH, stage, vp)))));
  return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
}

export function boxLabel(b: PixelBox): string {
  return `${b.x0},${b.y0} ${b.x1 - b.x0}x${b.y1 - b.y0}`;
}

/**
 * Which part is on top at every rig pixel of the flat stack: the index (in
 * parts.json order) of the last part whose alpha there is above
 * `OPAQUE_ALPHA_ABOVE`, or -1. `alphaOf(i)` is part i's PNG.
 */
export function topmostIndex(parts: PartsFile, alphaOf: (i: number) => Raster): Int32Array {
  const size = parts?.rig_size;
  if (!Array.isArray(size) || size.length !== 2 || ![0, 1].every(i => Object.hasOwn(size, i) && Number.isSafeInteger(size[i]) && size[i] > 0) ||
      !Number.isSafeInteger(size[0] * size[1]) || !Array.isArray(parts.parts)) {
    throw new PartsError([{ code: 'PARTS_FIELD_TYPE', object: 'topmostIndex', detail: `got rig_size ${size?.[0]}x${size?.[1]}, parts ${typeof parts?.parts}; require two positive integer dimensions and an array of parts` }]);
  }
  const [W, H] = size;
  const names = new Map<string, number>();
  for (let i = 0; i < parts.parts.length; i++) {
    const p = parts.parts[i];
    const object = `parts[${i}]`;
    if (!Object.hasOwn(parts.parts, i) || !p || !Object.hasOwn(p, 'name') || typeof p.name !== 'string' || !p.name) {
      throw new PartsError([{ code: 'PARTS_FIELD_TYPE', object, detail: `got ${typeof p} with name ${typeof p?.name}; require an own record with a non-empty name` }]);
    }
    const key = foldName(p.name);
    if (names.has(key)) {
      throw new PartsError([{ code: 'PARTS_NAME_UNIQUE', object, detail: `"${p.name}" repeats parts[${names.get(key)}]; require distinct part names` }]);
    }
    names.set(key, i);
    if (!(['x', 'y', 'w', 'h'] as const).every(k => Object.hasOwn(p, k) && Number.isSafeInteger(p[k])) ||
        p.x < 0 || p.y < 0 || p.w < 1 || p.h < 1 || p.x + p.w > W || p.y + p.h > H) {
      throw new PartsError([{ code: 'PARTS_BOX_INSIDE_RIG', object, detail: `box ${p.x},${p.y} ${p.w}x${p.h}; require a non-empty integer box inside the ${W}x${H} rig` }]);
    }
  }
  let top: Int32Array;
  try {
    top = new Int32Array(W * H).fill(-1);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new PartsError([{ code: 'PARTS_FIELD_TYPE', object: 'rig_size', detail: `${W}x${H} exceeds the available index grid; require one Int32 per pixel` }]);
  }
  parts.parts.forEach((p, i) => {
    const im = alphaOf(i);
    if (im?.width !== p.w || im.height !== p.h || !(im.data instanceof Uint8ClampedArray) || im.data.length !== p.w * p.h * 4) {
      throw new PartsError([{ code: 'PARTS_FIELD_TYPE', object: `parts[${i}] "${p.name}"`, detail: `image is ${im?.width}x${im?.height} with ${im?.data?.length} bytes; require ${p.w}x${p.h} with four RGBA bytes per pixel` }]);
    }
    for (let y = 0; y < p.h; y++) {
      for (let x = 0; x < p.w; x++) if (im.data[(y * p.w + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE) top[(p.y + y) * W + p.x + x] = i;
    }
  });
  return top;
}

export * from './instruments-heat.ts';

export interface RegionHeat {
  /** Pixels measured. */
  px: number;
  mean: number;
  max: number;
}

/** Heat over a box, or over the pixels of `mask` inside it. */
export function regionHeat(heat: Uint8Array, width: number, box: PixelBox, mask?: Uint8Array): RegionHeat {
  let px = 0;
  let sum = 0;
  let max = 0;
  for (let y = box.y0; y < box.y1; y++) {
    for (let x = box.x0; x < box.x1; x++) {
      const i = y * width + x;
      if (mask !== undefined && mask[i] === 0) continue;
      px++;
      sum += heat[i];
      if (heat[i] > max) max = heat[i];
    }
  }
  return { px, mean: px === 0 ? 0 : sum / px, max };
}

export * from './instruments-travel.ts';
export * from './instruments-tracks.ts';

export interface BlinkFigures {
  /** Pixels in the box that show the background with the eyes closed and showed art with them open. */
  holePx: number;
  /** Of the box's pixels with the eyes closed, the largest max-channel distance to the nearest colour the open-eye box holds. */
  patchMax: number;
  /** How many exceed `patchLevel`. */
  patchOver: number;
  px: number;
}

/**
 * The closed-eye frame against the open-eye frame on the same grid, inside
 * the eye box. A hole is background where there was art — the rasteriser
 * paints the background exactly where nothing is drawn. A colour patch is a
 * pixel far from every colour the open eye's box held; that half is a
 * reported figure, not a bar (see AUTHORING §7).
 */
export function blinkFigures(open: Raster, closed: Raster, bg: readonly number[], box: PixelBox, patchLevel: number): BlinkFigures {
  const w = open.width;
  const isBg = (r: Raster, i: number): boolean => r.data[i] === bg[0] && r.data[i + 1] === bg[1] && r.data[i + 2] === bg[2];
  const colours = new Map<number, [number, number, number]>();
  for (let y = box.y0; y < box.y1; y++) {
    for (let x = box.x0; x < box.x1; x++) {
      const i = (y * w + x) * 4;
      colours.set((open.data[i] << 16) | (open.data[i + 1] << 8) | open.data[i + 2], [open.data[i], open.data[i + 1], open.data[i + 2]]);
    }
  }
  const palette = [...colours.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  let holePx = 0;
  let patchMax = 0;
  let patchOver = 0;
  let px = 0;
  for (let y = box.y0; y < box.y1; y++) {
    for (let x = box.x0; x < box.x1; x++) {
      const i = (y * w + x) * 4;
      px++;
      if (isBg(closed, i) && !isBg(open, i)) holePx++;
      let near = 255;
      for (const c of palette) {
        const d = Math.max(Math.abs(closed.data[i] - c[0]), Math.abs(closed.data[i + 1] - c[1]), Math.abs(closed.data[i + 2] - c[2]));
        if (d < near) near = d;
        if (near === 0) break;
      }
      if (near > patchMax) patchMax = near;
      if (near > patchLevel) patchOver++;
    }
  }
  return { holePx, patchMax, patchOver, px };
}

/** An edge's length: {@link edgeLength} of `src/length.ts` (issues #270, #279), re-exported where the stretch reader first used it. */
export { edgeLength } from './length.ts';
export * from './instruments-stretch.ts';

export * from './instruments-world.ts';
