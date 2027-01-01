import { isRecord, rigToFrameMap, round3, round6 } from './check-motion.ts';
import { dirname, join } from 'node:path';
import { cropToSpineY } from './coords.ts';
import { refuseIfAny } from './errors.ts';
import type { PartRecord } from './parts.ts';
import { readPng } from './raster/png.ts';
import type { Raster } from './raster/types.ts';
import type { ScaleTranslate } from './raster/warp.ts';
import type { StageBox, Viewport } from './check-inputs.ts';
import { alignPlacedAlpha, splitPartIslands } from './check-pixels-islands.ts';
import type { PlacedAlpha, SeamPairRow, SeamPopulation } from './check-pixels-population.ts';
import type { SeamEffects, SeamSupportUnavailable } from './check-pixels-support.ts';
import type { SeamStateBounds } from './check-pixels-viewport.ts';

export { partIslandSlots } from './check-pixels-islands.ts';
export { splitPartIslands };
export { SEAM_BOX, SEAM_DIR, SEAM_MARK, SEAM_NO_ART, createSeamPopulation, seamPairRows, seamPairText, seamPicture } from './check-pixels-population.ts';
export type { PlacedAlpha, SeamPairRow, SeamPopulation, SeamPopulationCounts } from './check-pixels-population.ts';
export { SEAM_EFFECT_REASONS, SeamStacks, SeamSupportError, seamDrawingSignature, seamEffectSelection, seamImageSource, seamSourceAttachment, seamSourceValue } from './check-pixels-support.ts';
export type { SeamEffects, SeamSupport, SeamSupportUnavailable } from './check-pixels-support.ts';
export { seamUnionViewport } from './check-pixels-viewport.ts';
export type { SeamStateBounds } from './check-pixels-viewport.ts';

// ---------------------------------------------------------------------------
// pixel measurements
// ---------------------------------------------------------------------------

/** Largest per-channel |a - b| over RGB (alpha dropped, as PIL's `convert("RGB")` does), and the first pixel where it is. */
export function maxRgbDiff(a: Raster, b: Raster): { max: number; x: number; y: number } {
  let max = 0;
  let at = 0;
  for (let p = 0; p < a.width * a.height; p++) {
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(a.data[p * 4 + c] - b.data[p * 4 + c]);
      if (d > max) {
        max = d;
        at = p;
      }
    }
  }
  return { max, x: at % a.width, y: Math.floor(at / a.width) };
}

export interface SeamFigures {
  /** Authored support size for a canonical union; absent for the unchanged auto reading. */
  denominator?: number;
  mean: number;
  over40: number;
  over80: number;
  /**
   * Under a scene (issue #242), the frame pixels on the painting's border that the
   * figures above leave out ({@link seamFigures}): how many there are, and how many
   * of them were over {@link SEAM_PX_LEVEL}. Null when the painting is not a scene.
   */
  border: { framePx: number; over40: number } | null;
  /** The frame pixels {@link over40} counts, by index into the frame, ascending; each one's max-channel |d| is in {@link countedDiff}. */
  counted: number[];
  countedDiff: number[];
  /** The rig-to-frame map the composite was warped by ({@link rigToFrameMap}): frame = (sx u + tx, sy v + ty), pixel index to pixel index, as float32 values. */
  map: { sx: number; sy: number; tx: number; ty: number };
}

export interface ReferencePlacement {
  name: string;
  png: string;
  box: PartRecord;
  islandIndex?: number;
  islandCount?: number;
}

export function resolvePlacedAlpha(placements: readonly ReferencePlacement[], partsDir: string): PlacedAlpha[] {
  const rawCache = new Map<string, Raster>();
  const splitCache = new Map<string, Raster[]>();
  const readRaw = (png: string): Raster => {
    const hit = rawCache.get(png);
    if (hit !== undefined) return hit;
    const img = readPng(join(dirname(partsDir), png));
    rawCache.set(png, img);
    return img;
  };
  return placements.map((pl) => {
    const raw = readRaw(pl.png);
    if (pl.islandCount !== undefined && pl.islandCount > 1 && pl.islandIndex !== undefined) {
      const key = `${pl.png}:${pl.islandCount}`;
      let islands = splitCache.get(key);
      if (islands === undefined) {
        islands = splitPartIslands(raw, pl.islandCount);
        splitCache.set(key, islands);
      }
      return { name: pl.name, from: pl.box.from, x: pl.box.x, y: pl.box.y, image: islands[pl.islandIndex] ?? raw };
    }
    return { name: pl.name, from: pl.box.from, x: pl.box.x, y: pl.box.y, image: raw };
  }).map(alignPlacedAlpha);
}

/** {@link rigToFrameMap} for a character placed on a composed canvas at `charScale`. Identical to {@link rigToFrameMap} at `charScale === 1`. */
export function placedRigToFrameMap(stage: StageBox, rigH: number, vp: Viewport, charScale = 1, centres = true): ScaleTranslate {
  if (charScale === 1) return rigToFrameMap(stage, rigH, vp, centres);
  const eff = charScale * vp.scale;
  const f = Math.fround;
  const c = centres ? 0.5 * (eff - 1) : 0;
  return { sx: f(eff), sy: f(eff), tx: f((stage.x - vp.x) * vp.scale + c), ty: f((vp.y + vp.height - (stage.y + cropToSpineY(0, charScale * rigH))) * vp.scale + c) };
}

/**
 * {@link rigToFrameMap} turned round, from frame pixel indices to rig pixel
 * indices: u = (frame - t - 0.5 (s - 1)) / s, rounded to float32 as the
 * forward map is. The source line warps the frame onto the stage by it.
 */
export function frameToRigMap(stage: StageBox, rigH: number, vp: Viewport): ScaleTranslate {
  const s = vp.scale;
  const f = Math.fround;
  const c = 0.5 * (s - 1);
  return { sx: f(1 / s), sy: f(1 / s), tx: f(vp.x - stage.x - c / s), ty: f(stage.y + cropToSpineY(0, rigH) - (vp.y + vp.height) - c / s) };
}

/** {@link frameToRigMap} for a character placed on a composed canvas at `charScale`. */
export function placedFrameToRigMap(stage: StageBox, rigH: number, vp: Viewport, charScale = 1): ScaleTranslate {
  if (charScale === 1) return frameToRigMap(stage, rigH, vp);
  const eff = charScale * vp.scale;
  const f = Math.fround;
  const c = 0.5 * (eff - 1);
  return {
    sx: f(1 / eff),
    sy: f(1 / eff),
    tx: f((vp.x - stage.x) / charScale - c / eff),
    ty: f((stage.y + cropToSpineY(0, charScale * rigH) - (vp.y + vp.height)) / charScale - c / eff),
  };
}

/** The promised read facade (rig-c >=2.69.0 <3); optional Spine registration
 * follows rigc's own package-root resolution. No candidate error selects a
 * different API. Importing check, or constructing a root-free reader, loads none.
 */
export type OfficialRenderer = typeof import('@rig-c/core/render-shared');

/** U is a picture, not the mean denominator. Strict outside metadata checks every actual still frame. */
export function seamCanonicalViewport(stage: StageBox, vp: Viewport, sidecar: unknown, expected: Viewport = { ...stage, scale: 1, pixelWidth: stage.width, pixelHeight: stage.height }): Viewport {
  const pinned = isRecord(sidecar) && Object.hasOwn(sidecar, 'pinned') && isRecord(sidecar.pinned) ? sidecar.pinned : null;
  const map = rigToFrameMap(stage, stage.height, expected);
  const keys = ['x', 'y', 'width', 'height', 'scale', 'pixelWidth', 'pixelHeight'] as const;
  if (expected.scale !== 1 || expected.pixelWidth !== expected.width || expected.pixelHeight !== expected.height ||
    ![expected.width, expected.height].every(n => Number.isSafeInteger(n) && n > 0) ||
    ![map.tx, map.ty].every(n => Number.isSafeInteger(n) && Math.fround(n) === n) ||
    keys.some(key => !Object.hasOwn(expected, key) || !Object.hasOwn(vp, key) || vp[key] !== expected[key]) ||
    pinned === null || !Object.hasOwn(pinned, 'by') || pinned.by !== '--viewport' ||
    !Object.hasOwn(pinned, 'outside') || !Array.isArray(pinned.outside) || pinned.outside.length !== 0) {
    refuseIfAny([{ code: 'CHECK_SEAM_DOMAIN', object: 'the source-anchored setup seam', detail: `requires the fixed common union at scale1 and official pinned.outside=[]; viewport ${JSON.stringify(vp)}, pinned ${JSON.stringify(pinned)}; an incomplete or unavailable union cannot pass` }]);
  }
  return expected;
}

export type SeamPlaced = PlacedAlpha & { png?: string };

export interface SeamReading {
  mean: number;
  display_mean: number;
  denominator_px: number;
  px_over_40: number;
  px_over_80: number;
  frame_scale: number;
  viewport: Viewport;
}

export interface SeamScope {
  mode: 'source-grid/base' | 'source-grid/affected-set';
  domain?: { viewport: Viewport; authored: StageBox; numerator: 'whole-union' | 'authored-scene-interior'; states: SeamStateBounds[] };
  denominator_px: number;
  /** The unchanged auto-fitted reading is diagnostic, never another acceptance bar. */
  auto_frame_raw: SeamReading;
  /** All canonical residuals, including inherited ones, before selecting effects. */
  whole: SeamReading;
  effects?: SeamEffects['reasons'];
  changes?: SeamEffects['changes'];
  unavailable?: SeamSupportUnavailable;
  /** Every actually observed pre-threshold reference contributor category, not error-only rows. */
  population?: SeamPopulation;
  whole_pairs?: Array<Omit<SeamPairRow, 'picture'>>;
  pairs?: Array<{ parts: [string, string]; whole_px_over_40: number; affected_px_over_40: number; inherited_px_over_40: number; reasons: Partial<SeamEffects['reasons']> }>;
}

export function canonicalDenominator(seam: SeamFigures): number {
  const denominator = seam.denominator;
  if (!Object.hasOwn(seam, 'denominator') || denominator === undefined || !Number.isSafeInteger(denominator) || denominator <= 0) {
    refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the canonical seam denominator', detail: 'the fixed authored support was not read' }]);
    throw new Error('unreachable');
  }
  return denominator;
}

export function seamReading(seam: SeamFigures, viewport: Viewport, charScale = 1): SeamReading {
  return { mean: seam.mean, display_mean: round3(seam.mean), denominator_px: seam.denominator ?? viewport.pixelWidth * viewport.pixelHeight - (seam.border?.framePx ?? 0), px_over_40: seam.over40, px_over_80: seam.over80, frame_scale: charScale === 1 ? viewport.scale : round6(charScale * viewport.scale), viewport };
}

/**
 * Where `check --keep-stills` leaves the setup-pose still under `--out`
 * (issue #209): rigc's own render directory as `render` wrote it —
 * `frames.json` (the canonical viewport the seam maps by, and the
 * background) and the set directory beside it — so a reader compares against
 * the frame the bars read rather than rebuilding it. Removed at the start of
 * every run, so it is on disk only after a run that asked for it.
 */
export const STILL_DIR = 'setup_still';

// ---------------------------------------------------------------------------
// the setup pose against the painting (issue #77)
// ---------------------------------------------------------------------------

/** The line `--source` adds: the setup pose against the painting, with assemble's recomposite figures. */
export const SOURCE_LINE = 'SETUP_POSE_VS_SOURCE';

/** The name the setup pose's coverage goes by where assemble's measure names a part. */
export const SETUP_POSE_COVER = '(setup pose)';

/** The throwaway rig whose every slot is tinted black, rendered beside the setup-pose still: the coverage the opaque render does not carry. */
export const BLACK_RIG = 'rig_black.json';

/**
 * The rig with every slot tinted black (`color` `000000` with the slot's own
 * alpha kept, and `dark` `000000` where the slot has one), so the setup pose
 * drawn from it is the render's background times what the art lets through.
 */
export function blackRig(rig: Record<string, unknown>): Record<string, unknown> {
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).map((s) => {
    if (!isRecord(s)) return s;
    const alpha = typeof s.color === 'string' && s.color.length === 8 ? s.color.slice(6) : 'ff';
    return { ...s, color: `000000${alpha}`, ...(s.dark === undefined ? {} : { dark: '000000' }) };
  });
  return { ...rig, slots };
}

export function boxText(h: { x: number; y: number; w: number; h: number }): string {
  return `${h.x},${h.y} ${h.w}x${h.h}`;
}
