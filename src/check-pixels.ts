import { SEAM_PX_LEVEL, SEAM_PX_LEVEL_HIGH, isRecord, rigToFrameMap, round3, round6 } from './check-motion.ts';
import { checkRow } from './checkrow.ts';
import { diagnosticSegment } from './outputpaths.ts';
import { dirname, join } from 'node:path';
import { cropToSpineY } from './coords.ts';
import { refuseIfAny } from './errors.ts';
import type { PartRecord } from './parts.ts';
import { ART_ALPHA } from './mesh.ts';
import { connectedComponents } from './raster/components.ts';
import { alphaAbove } from './raster/index.ts';
import { readPng } from './raster/png.ts';
import { newFloatImage, newRaster, type Raster } from './raster/types.ts';
import { type ScaleTranslate, warpAffine } from './raster/warp.ts';
import type { StageBox, Viewport } from './check-inputs.ts';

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

/**
 * Partition a multi-island part's raster into one raster per declared island
 * slot (`<part>`, `<part>__island2..<part>__island<N>`), ordered by descending
 * `alpha > ART_ALPHA` 4-connected component area (tie-broken by ascending
 * row-major label). Anti-aliased fringe pixels (`1 <= alpha <= ART_ALPHA`)
 * propagate from their connected island seed via 4-connected BFS over
 * `alpha > 0`, with any disconnected sub-threshold pixel assigned to the
 * nearest seed centroid so every non-transparent pixel of `image` lands in
 * exactly one island raster.
 */
export function splitPartIslands(image: Raster, count: number): Raster[] {
  if (count <= 1) return [image];
  const { width, height, data } = image;
  const cc = connectedComponents(alphaAbove(image, ART_ALPHA), 4);
  const seeds = cc.stats
    .slice(1)
    .sort((a, b) => b.area - a.area || a.label - b.label)
    .slice(0, count);
  if (seeds.length <= 1) return [image];
  const owner = new Int16Array(width * height).fill(-1);
  const labelToSeed = new Int16Array(cc.count + 1).fill(-1);
  seeds.forEach((s, idx) => {
    labelToSeed[s.label] = idx;
  });
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < width * height; i++) {
    const seedIdx = labelToSeed[cc.labels[i]];
    if (seedIdx >= 0) {
      owner[i] = seedIdx;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const cur = queue[head++];
    const seedIdx = owner[cur];
    const x = cur % width;
    const y = (cur - x) / width;
    if (x > 0) {
      const n = cur - 1;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
    if (x + 1 < width) {
      const n = cur + 1;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
    if (y > 0) {
      const n = cur - width;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
    if (y + 1 < height) {
      const n = cur + width;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
  }
  const out = Array.from({ length: count }, () => newRaster(width, height));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const p = i * 4;
      if (data[p + 3] === 0) continue;
      let idx = owner[i];
      if (idx < 0) {
        let best = 0;
        let bestD2 = Infinity;
        seeds.forEach((s, si) => {
          const dx = x - s.cx;
          const dy = y - s.cy;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = si;
          }
        });
        idx = best;
      }
      out[idx].data.set(data.subarray(p, p + 4), p);
    }
  }
  return out;
}

export interface ReferencePlacement {
  name: string;
  png: string;
  box: PartRecord;
  islandIndex?: number;
  islandCount?: number;
}

export function partIslandSlots(part: string, slotOrder?: readonly string[]): string[] {
  if (slotOrder === undefined || !slotOrder.includes(`${part}__island2`)) return [part];
  const out = [part];
  for (let k = 2; slotOrder.includes(`${part}__island${k}`); k++) {
    out.push(`${part}__island${k}`);
  }
  return out;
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
  }).map(placed => {
    if (Number.isInteger(placed.x) && Number.isInteger(placed.y)) return placed;
    // Explicit anchored placement can be subpixel. Preserve premultiplied edge
    // colour while moving it onto the integer reference grid, never the PNG.
    const { image } = placed, premult = newFloatImage(image.width, image.height, 4);
    for (let i = 0; i < image.width * image.height; i++) {
      const alpha = image.data[i * 4 + 3];
      for (let c = 0; c < 3; c++) premult.data[i * 4 + c] = image.data[i * 4 + c] * alpha / 255;
      premult.data[i * 4 + 3] = alpha;
    }
    const x = Math.floor(placed.x) - 1, y = Math.floor(placed.y) - 1;
    const warped = warpAffine(premult, { sx: 1, sy: 1, tx: placed.x - x, ty: placed.y - y }, image.width + 2, image.height + 2, 'bilinear');
    const shifted = newRaster(warped.width, warped.height);
    for (let i = 0; i < shifted.width * shifted.height; i++) {
      const alpha = warped.data[i * 4 + 3];
      for (let c = 0; c < 3; c++) shifted.data[i * 4 + c] = alpha > 0 ? warped.data[i * 4 + c] * 255 / alpha : 0;
      shifted.data[i * 4 + 3] = alpha;
    }
    return { ...placed, x, y, image: shifted };
  });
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

export interface SeamSupportUnavailable {
  code: 'RENDERER_API_UNAVAILABLE' | 'SOURCE_RIG_UNREADABLE' | 'SOURCE_SKIN_UNSUPPORTED' |
    'SOURCE_ATTACHMENT_MISSING' | 'SOURCE_ATTACHMENT_AMBIGUOUS' | 'SOURCE_MAPPING_UNSUPPORTED' |
    'SOURCE_IMAGE_UNREADABLE' | 'POSE_EXPORT_UNREADABLE' | 'POSE_MISMATCH' |
    'POSE_ATTACHMENT_MISSING' | 'RASTER_READ_UNAVAILABLE';
  slot?: string;
  attachment?: string;
  feature?: 'clipping' | 'sequence-or-non-image-attachment';
}

export class SeamSupportError extends Error {
  constructor(readonly reason: SeamSupportUnavailable) { super(reason.code); }
}

/** Sort object keys only; array order is part of UV/topology/weight semantics. */
export function seamSourceValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(seamSourceValue);
  if (isRecord(value)) return Object.fromEntries(Object.keys(value).sort().map(k => [k, seamSourceValue(value[k])]));
  return value;
}

/**
 * One semantic drawing identity, never an atlas or a frame ordinal. Source
 * UVs, triangles, weights and all other declared attachment fields stay in the
 * signature. Only the image path is replaced by its resolved OWN image content;
 * page UVs, packed page bytes, and piece bookkeeping are not arguments.
 */
export function seamDrawingSignature(input: {
  slot: string; attachment: string; source: Record<string, unknown>;
  image: { width: number; height: number; rgba_sha256: string };
  vertices: readonly number[]; color: readonly number[];
}): string {
  const source = Object.fromEntries(Object.entries(input.source).filter(([key]) => key !== 'image'));
  return JSON.stringify(seamSourceValue({ slot: input.slot, attachment: input.attachment, source, image: input.image, vertices: input.vertices, color: input.color }));
}

/** The image mapping supported by seam and boundary-colour source readers. */
export function seamImageSource(source: unknown): source is Record<string, unknown> & { image: string } {
  return isRecord(source) && ['region', 'mesh'].includes(typeof source.type === 'string' ? source.type : 'region') && typeof source.image === 'string' && source.image.length > 0 && source.sequence === undefined;
}

/** Resolve only the actually selected default-skin identity, not a filename suffix. */
export function seamSourceAttachment(rig: Record<string, unknown>, slot: string, attachment: string): Record<string, unknown> {
  const skins = isRecord(rig.skins) ? rig.skins : null;
  const skin = skins !== null && isRecord(skins.default) ? skins.default : null;
  if (skin === null) throw new SeamSupportError({ code: 'SOURCE_SKIN_UNSUPPORTED', slot, attachment });
  const drawings = isRecord(skin[slot]) ? skin[slot] : {};
  const matches = Object.entries(drawings).filter(([key, value]) => isRecord(value) && (typeof value.name === 'string' ? value.name : key) === attachment);
  if (matches.length !== 1) throw new SeamSupportError({ code: matches.length === 0 ? 'SOURCE_ATTACHMENT_MISSING' : 'SOURCE_ATTACHMENT_AMBIGUOUS', slot, attachment });
  const source = matches[0][1];
  if (!seamImageSource(source)) {
    throw new SeamSupportError({ code: 'SOURCE_MAPPING_UNSUPPORTED', slot, attachment, feature: 'sequence-or-non-image-attachment' });
  }
  return source;
}

/** #705: ordered contributor identities on the fixed source grid, before residuals. */
export interface SeamSupport {
  reference: Int32Array;
  posed: Int32Array;
  referenceDepth: Uint8Array;
  posedDepth: Uint8Array;
  unavailable?: SeamSupportUnavailable;
  drawings?: Array<{ scope: 'reference' | 'posed'; name: string; identity: string; order: number; geometry: string; art: string; source_png_sha256?: string }>;
}

export interface SeamEffects {
  mask: Uint8Array;
  /** Indices into SEAM_EFFECT_REASONS, used only for the raw pair audit. */
  cellReasons: Uint8Array;
  reasons: { reference_changed: number; posed_changed: number; no_art_or_singleton: number; unavailable: number; inherited: number };
  changes: Array<{ scope: 'reference' | 'posed'; drawing: string; reasons: string[] }>;
}

export const SEAM_EFFECT_REASONS = ['reference_changed', 'posed_changed', 'no_art_or_singleton', 'unavailable', 'inherited'] as const;

/** Exact stack equality proves inheritance; missing/singleton provenance never proves exclusion. */
export function seamEffectSelection(base: SeamSupport, selected: SeamSupport): SeamEffects {
  const n = base.reference.length;
  if ([base.posed, base.referenceDepth, base.posedDepth, selected.reference, selected.posed, selected.referenceDepth, selected.posedDepth].some(a => a.length !== n)) {
    refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the alternate effect grid', detail: 'does not have the base source grid size' }]);
  }
  const mask = new Uint8Array(n), cellReasons = new Uint8Array(n);
  const reasons: SeamEffects['reasons'] = { reference_changed: 0, posed_changed: 0, no_art_or_singleton: 0, unavailable: 0, inherited: 0 };
  // Resolve the audit codes once per grid. The first matching reason owns the cell.
  if (base.unavailable !== undefined || selected.unavailable !== undefined) {
    mask.fill(1);
    cellReasons.fill(SEAM_EFFECT_REASONS.indexOf('unavailable'));
    reasons.unavailable = n;
  } else {
    const reference = SEAM_EFFECT_REASONS.indexOf('reference_changed');
    const posed = SEAM_EFFECT_REASONS.indexOf('posed_changed');
    const singleton = SEAM_EFFECT_REASONS.indexOf('no_art_or_singleton');
    const inherited = SEAM_EFFECT_REASONS.indexOf('inherited');
    for (let q = 0; q < n; q++) {
      if (base.reference[q] !== selected.reference[q]) {
        reasons.reference_changed++;
        cellReasons[q] = reference;
      } else if (base.posed[q] !== selected.posed[q]) {
        reasons.posed_changed++;
        cellReasons[q] = posed;
      } else if (base.referenceDepth[q] < 2 || selected.referenceDepth[q] < 2) {
        reasons.no_art_or_singleton++;
        cellReasons[q] = singleton;
      } else {
        reasons.inherited++;
        cellReasons[q] = inherited;
        continue;
      }
      mask[q] = 1;
    }
  }
  const changes: SeamEffects['changes'] = [];
  const before = base.drawings ?? [], after = selected.drawings ?? [];
  for (const scope of ['reference', 'posed'] as const) {
    const names = [...new Set([...before, ...after].filter(d => d.scope === scope).map(d => d.name))];
    for (const name of names) {
      const b = before.find(d => d.scope === scope && d.name === name), a = after.find(d => d.scope === scope && d.name === name);
      const fields = b === undefined ? ['added'] : a === undefined ? ['hidden/removed'] :
        (['identity', 'order', 'geometry', 'art'] as const).filter(k => b[k] !== a[k]);
      if (fields.length > 0) changes.push({ ...checkRow('seam_scope.changes', 'rig', false, []), scope, drawing: name, reasons: fields });
    }
  }
  return { mask, cellReasons, reasons, changes };
}

/** Public state evidence excludes raw candidate bytes: compiler image paths vary with output location. */
export interface SeamStateBounds {
  state: string;
  frames: number;
  pieces: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  pose_sha256: string;
}

/** The promised read facade (rig-c >=2.69.0 <3); optional Spine registration
 * follows rigc's own package-root resolution. No candidate error selects a
 * different API. Importing check, or constructing a root-free reader, loads none.
 */
export type OfficialRenderer = typeof import('@rig-c/core/render-shared');

/** Source-relative integer lattice: odd-width canvases keep their half-integer world origin. */
export function seamUnionViewport(stage: StageBox, states: readonly Pick<SeamStateBounds, 'state' | 'bounds'>[]): Viewport {
  const bad = (detail: string): never => { refuseIfAny([{ code: 'CHECK_SEAM_DOMAIN', object: 'the common setup-seam union', detail }]); throw new Error('unreachable'); };
  if (![stage.x, stage.y, stage.width, stage.height].every(Number.isFinite) ||
    !Number.isSafeInteger(stage.width) || !Number.isSafeInteger(stage.height) || stage.width <= 0 || stage.height <= 0 || states.length === 0) return bad('requires finite authored bounds and actual state readings');
  let minX = stage.x, minY = stage.y, maxX = stage.x + stage.width, maxY = stage.y + stage.height;
  if (![maxX, maxY].every(Number.isFinite)) return bad('authored endpoints are not finite');
  for (const state of states) {
    const b = state.bounds;
    if (b === null) continue; // Actual empty drawn roster; the authored stage remains in U.
    if (![b.minX, b.minY, b.maxX, b.maxY].every(Number.isFinite) || b.maxX < b.minX || b.maxY < b.minY) return bad('state ' + JSON.stringify(state.state) + ' has unavailable finite bounds');
    minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY); maxX = Math.max(maxX, b.maxX); maxY = Math.max(maxY, b.maxY);
  }
  const left = Math.floor(minX - stage.x), bottom = Math.floor(minY - stage.y);
  const right = Math.ceil(maxX - stage.x), top = Math.ceil(maxY - stage.y);
  const width = right - left, height = top - bottom;
  const x = stage.x + left, y = stage.y + bottom;
  if (![left, bottom, right, top, width, height, -left, top - stage.height].every(n => Number.isSafeInteger(n) && Math.fround(n) === n) ||
    width <= 0 || height <= 0 || x > minX || y > minY || x + width < maxX || y + height < maxY ||
    x - stage.x !== left || y - stage.y !== bottom || x + width - stage.x !== right || y + height - stage.y !== top) return bad('union endpoints/offsets cannot preserve the exact finite source-relative float32 sample map');
  const cells = width * height, authored = stage.width * stage.height;
  // Known live lower bound: two RGBA still frames (8U), RGB Float32 warp (12U),
  // RGB Float32 source (12D). Refuse before these alone exceed the existing6GiB
  // execution guard (#677/#705); this is not a claim that other heap/atlas work fits that guard.
  const knownBytes = 20 * cells + 12 * authored;
  if (!Number.isSafeInteger(cells) || !Number.isSafeInteger(knownBytes) || knownBytes > 6 * 1024 ** 3) return bad('union ' + width + 'x' + height + ' requires at least ' + knownBytes + ' known raster bytes, beyond the existing 6 GiB execution budget');
  return { x, y, width, height, scale: 1, pixelWidth: width, pixelHeight: height };
}

/** U is a picture, not the mean denominator. Strict outside metadata checks every actual still frame. */
export function seamCanonicalViewport(stage: StageBox, vp: Viewport, sidecar: unknown, expected: Viewport = { ...stage, scale: 1, pixelWidth: stage.width, pixelHeight: stage.height }): Viewport {
  const pinned = isRecord(sidecar) && isRecord(sidecar.pinned) ? sidecar.pinned : null;
  const map = rigToFrameMap(stage, stage.height, expected);
  if (![map.tx, map.ty].every(n => Number.isSafeInteger(n) && Math.fround(n) === n) ||
    Object.keys(expected).some(k => vp[k as keyof Viewport] !== expected[k as keyof Viewport]) || pinned?.by !== '--viewport' || !Array.isArray(pinned.outside) || pinned.outside.length !== 0) {
    refuseIfAny([{ code: 'CHECK_SEAM_DOMAIN', object: 'the source-anchored setup seam', detail: `requires the fixed common union at scale1 and official pinned.outside=[]; viewport ${JSON.stringify(vp)}, pinned ${JSON.stringify(pinned)}; an incomplete or unavailable union cannot pass` }]);
  }
  return expected;
}

/** Collision-free interning: a stack is its exact preceding stack and drawing identity. */
export class SeamStacks {
  private readonly signatures = new Map<string, number>();
  private readonly links = new Map<string, number>();
  append(previous: number, signature: string): number {
    let drawing = this.signatures.get(signature);
    if (drawing === undefined) { drawing = this.signatures.size + 1; this.signatures.set(signature, drawing); }
    const key = `${previous},${drawing}`;
    let id = this.links.get(key);
    if (id === undefined) {
      id = this.links.size + 1;
      if (id > 0x7fffffff) refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the contributor stack', detail: 'exceeds the signed 32-bit index domain' }]);
      this.links.set(key, id);
    }
    return id;
  }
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
  if (denominator === undefined) {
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

/** Where `check` writes the seam pictures, under `--out` (issue #202): one per row of {@link SeamPairRow}, named by its rank and its two parts. */
export const SEAM_DIR = 'seam';

/** What a seam row names in place of a part when the counted pixel's sample reads fewer than two parts' art. */
export const SEAM_NO_ART = '(no art)';

/**
 * One row of `check.json`'s `seam_pairs` (issue #202): the pixels the seam bar
 * counts (max-channel |d| over {@link SEAM_PX_LEVEL}) that one pair of parts
 * answers for, on the setup-pose still — the one frame the bar reads.
 *
 * A counted frame pixel is answered for by the parts whose art (alpha above
 * 0) lies under the composite's own sample of it: the frame pixel's centre
 * carried back to rig pixels by the inverse of {@link SeamFigures.map}, and
 * the 2x2 rig pixels the bilinear warp reads there (`floor(u)`, `floor(u) +
 * 1` by `floor(v)`, `floor(v) + 1`, those inside the rig). Of those parts the
 * two drawn last (parts.json's order is the draw order) are the pair, lower
 * first; where only one part's art lies there it is named first and the
 * second is {@link SEAM_NO_ART}, and where none does both are.
 * `frame_box` is the counted pixels' bounding box in frame pixels, inclusive,
 * `[x0, y0, x1, y1]`; `rig_box` the bounding box of the rig pixels those
 * samples read, in the rig pixels of `parts.json`, `cuts[].polygon` and the
 * patches.
 *
 * `cut` is written only when the two parts come from one layer (the same
 * parts.json `from`, as a cut's base and piece do, `assemble.cuts`): `from`
 * is that layer, and `differing_copies_px` how many of the row's counted
 * pixels have, among the rig pixels their sample reads, one that both parts
 * hold (alpha above 0 in each — a cut's band) in a different colour (any of
 * R, G, B unequal). It is what the seam bar sees of a cut's band (issue #202):
 * the band is not excluded, because the two copies are not one drawing — the
 * piece shows the painting where it is seen and the base keeps the layer's
 * colour under it — and the upper part's resampled edge shows the lower
 * part's copy. The pair's other counted pixels on a cut line are the same
 * resampling where the art changes colour across the line; this count does
 * not name them.
 */
export interface SeamPairRow {
  parts: [string, string];
  px_over_40: number;
  px_over_80: number;
  frame_box: [number, number, number, number];
  rig_box: [number, number, number, number];
  cut?: { from: string; differing_copies_px: number };
  /** Counted sample centres outside the authored source; clamped rig_box is not source provenance there. */
  outside_authored_px?: number;
  picture: string;
}

/** A part's art in rig pixels: where it is, its image and the layer it comes from (parts.json's `from`). */
export interface PlacedAlpha {
  name: string;
  from: string;
  x: number;
  y: number;
  image: Raster;
}

/** Actual included source-grid sample support, independent of RGB error. */
export interface SeamPopulationCounts {
  whole_sample_px: number;
  scope_sample_px: number;
  inherited_sample_px: number;
}

export interface SeamPopulation {
  basis: 'reference-alpha/top-two-of-2x2';
  measured_sample_px: number;
  pair_count: number;
  pairs: Array<SeamPopulationCounts & { parts: [string, string] }>;
  single_art: Array<SeamPopulationCounts & { part: string }>;
  no_reference_art: SeamPopulationCounts;
}

interface SeamReferenceSample {
  first: number; second: number; u0: number; v0: number;
  rx0: number; ry0: number; rx1: number; ry1: number;
  read: Array<[number, number]>;
}

/** The existing 2x2 reference attribution; no posed ownership or anatomical pair is inferred. */
function seamReferenceAttribution(parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport) {
  const [W, H] = rigSize;
  // Each rig pixel's two topmost parts with art there (-1 for none): the top two of a union of pixels are among each pixel's own top two.
  const top = new Int32Array(W * H).fill(-1);
  const next = new Int32Array(W * H).fill(-1);
  parts.forEach((part, k) => {
    const img = part.image;
    for (let j = 0; j < img.height; j++) {
      const v = part.y + j;
      if (v < 0 || v >= H) continue;
      for (let i = 0; i < img.width; i++) {
        const u = part.x + i;
        if (u < 0 || u >= W || img.data[(j * img.width + i) * 4 + 3] === 0) continue;
        const q = v * W + u;
        next[q] = top[q];
        top[q] = k;
      }
    }
  });
  const sample: SeamReferenceSample = { first: -1, second: -1, u0: 0, v0: 0, rx0: 0, ry0: 0, rx1: 0, ry1: 0, read: [] };
  return (p: number, map: ScaleTranslate, details = false): SeamReferenceSample => {
    const fx = p % vp.pixelWidth, fy = Math.floor(p / vp.pixelWidth);
    const { sx, sy, tx, ty } = map;
    const u0 = Math.floor((fx - tx) / sx), v0 = Math.floor((fy - ty) / sy);
    let first = -1, second = -1;
    const read = sample.read; read.length = 0;
    let rx0 = Infinity, ry0 = Infinity, rx1 = -Infinity, ry1 = -Infinity;
    for (let dv = 0; dv < 2; dv++) {
      for (let du = 0; du < 2; du++) {
        const u = u0 + du, v = v0 + dv;
        if (u < 0 || u >= W || v < 0 || v >= H) continue;
        if (details) read.push([u, v]);
        rx0 = Math.min(rx0, u); ry0 = Math.min(ry0, v);
        rx1 = Math.max(rx1, u); ry1 = Math.max(ry1, v);
        for (let layer = 0; layer < 2; layer++) {
          const k = layer === 0 ? top[v * W + u] : next[v * W + u];
          if (k < 0 || k === first || k === second) continue;
          if (k > first) { second = first; first = k; }
          else if (k > second) second = k;
        }
      }
    }
    if (rx1 < rx0) {
      rx0 = rx1 = Math.min(Math.max(u0, 0), W - 1);
      ry0 = ry1 = Math.min(Math.max(v0, 0), H - 1);
    }
    sample.first = first; sample.second = second; sample.u0 = u0; sample.v0 = v0;
    sample.rx0 = rx0; sample.ry0 = ry0; sample.rx1 = rx1; sample.ry1 = ry1;
    return sample;
  };
}

/**
 * Observe only cells the existing seam loop actually includes. The callback has
 * no RGB argument: membership cannot be selected from threshold-error pixels.
 * Source-grid background is a bucket, not a fabricated two-part pair. Counted
 * residuals still use their old NO_ART attribution, boxes and pictures.
 */
export function createSeamPopulation(parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport, scope?: Uint8Array) {
  const at = seamReferenceAttribution(parts, rigSize, vp);
  const counts = (): SeamPopulationCounts => ({ whole_sample_px: 0, scope_sample_px: 0, inherited_sample_px: 0 });
  const pairs = new Map<number, Map<number, SeamPopulationCounts & { parts: [string, string] }>>();
  const singles = new Map<number, SeamPopulationCounts & { part: string }>();
  const noArt = counts();
  let measured = 0;
  return {
    observe: (p: number, map: ScaleTranslate): void => {
      const { first: b, second: a } = at(p, map);
      let row: SeamPopulationCounts;
      if (a >= 0) {
        let lower = pairs.get(b);
        if (lower === undefined) { lower = new Map(); pairs.set(b, lower); }
        let pair = lower.get(a);
        if (pair === undefined) { pair = { parts: [parts[a].name, parts[b].name], ...counts() }; lower.set(a, pair); }
        row = pair;
      } else if (b >= 0) {
        let single = singles.get(b);
        if (single === undefined) { single = { part: parts[b].name, ...counts() }; singles.set(b, single); }
        row = single;
      } else row = noArt;
      measured++; row.whole_sample_px++;
      if (scope === undefined || scope[p] !== 0) row.scope_sample_px++;
      else row.inherited_sample_px++;
    },
    finish: (): SeamPopulation => {
      const rows = [...pairs.entries()].sort(([a], [b]) => a - b)
        .flatMap(([, lower]) => [...lower.entries()].sort(([a], [b]) => a - b).map(([, row]) => ({ ...row })));
      return { basis: 'reference-alpha/top-two-of-2x2', measured_sample_px: measured,
        pair_count: rows.length, pairs: rows.map(row => ({ ...row, ...checkRow('seam_scope.population.pairs', 'pair', false, row.parts) })),
        single_art: [...singles.entries()].sort(([a], [b]) => a - b).map(([, row]) => ({ ...row, ...checkRow('seam_scope.population.single_art', 'part', false, [row.part]) })),
        no_reference_art: { ...noArt } };
    },
    rows: (seam: SeamFigures) => seamPairRowsFrom(seam, parts, rigSize, vp, at),
  };
}

/**
 * Split only counted error pixels into the existing diagnostic rows, worst
 * first; population metadata does not create zero-error boxes or pictures.
 */
export function seamPairRows(seam: SeamFigures, parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport): Array<{ row: SeamPairRow; pixels: number[] }> {
  return seamPairRowsFrom(seam, parts, rigSize, vp, seamReferenceAttribution(parts, rigSize, vp));
}

function seamPairRowsFrom(seam: SeamFigures, parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport, attribution: ReturnType<typeof seamReferenceAttribution>): Array<{ row: SeamPairRow; pixels: number[] }> {
  const [W, H] = rigSize;
  // A part's pixel at rig (u, v) as an offset into its image, or -1 where it holds no art.
  const at = (k: number, u: number, v: number): number => {
    const part = parts[k];
    const i = u - part.x;
    const j = v - part.y;
    if (i < 0 || j < 0 || i >= part.image.width || j >= part.image.height) return -1;
    const o = (j * part.image.width + i) * 4;
    return part.image.data[o + 3] === 0 ? -1 : o;
  };
  const differ = (a: number, b: number, u: number, v: number): boolean => {
    const oa = at(a, u, v);
    const ob = at(b, u, v);
    if (oa < 0 || ob < 0) return false;
    const da = parts[a].image.data;
    const db = parts[b].image.data;
    return da[oa] !== db[ob] || da[oa + 1] !== db[ob + 1] || da[oa + 2] !== db[ob + 2];
  };
  interface Acc { a: number; b: number; over40: number; over80: number; f: [number, number, number, number]; r: [number, number, number, number]; pixels: number[]; differing: number; outside: number }
  const byPair = new Map<string, Acc>();
  seam.counted.forEach((p, idx) => {
    const fx = p % vp.pixelWidth;
    const fy = Math.floor(p / vp.pixelWidth);
    const { u0, v0, first, second, read, rx0, ry0, rx1, ry1 } = attribution(p, seam.map, true);
    const a = second;
    const b = first;
    const key = `${a},${b}`;
    let acc = byPair.get(key);
    if (acc === undefined) {
      acc = { a, b, over40: 0, over80: 0, f: [fx, fy, fx, fy], r: [rx0, ry0, rx1, ry1], pixels: [], differing: 0, outside: 0 };
      byPair.set(key, acc);
    }
    if (a >= 0 && parts[a].from === parts[b].from && read.some(([u, v]) => differ(a, b, u, v))) acc.differing++;
    acc.over40++;
    if (u0 < 0 || v0 < 0 || u0 >= W || v0 >= H) acc.outside++;
    acc.pixels.push(p);
    if (seam.countedDiff[idx] > SEAM_PX_LEVEL_HIGH) acc.over80++;
    acc.f = [Math.min(acc.f[0], fx), Math.min(acc.f[1], fy), Math.max(acc.f[2], fx), Math.max(acc.f[3], fy)];
    acc.r = [Math.min(acc.r[0], rx0), Math.min(acc.r[1], ry0), Math.max(acc.r[2], rx1), Math.max(acc.r[3], ry1)];
  });
  const name = (k: number): string => (k < 0 ? SEAM_NO_ART : parts[k].name);
  const sorted = [...byPair.values()].sort((x, y) => y.over40 - x.over40 || x.b - y.b || x.a - y.a);
  const width = String(sorted.length).length;
  return sorted.map((acc, i) => {
    // A part over no other art is named first, then SEAM_NO_ART.
    const pair: [string, string] = acc.a < 0 ? [name(acc.b), SEAM_NO_ART] : [name(acc.a), name(acc.b)];
    const file = diagnosticSegment(`${String(i + 1).padStart(Math.max(2, width), '0')}_${pair.map((n) => (n === SEAM_NO_ART ? 'no-art' : n)).join('_')}`, '.png');
    const subjects = pair.filter(p => p !== SEAM_NO_ART);
    const cut = acc.a >= 0 && parts[acc.a].from === parts[acc.b].from ? { cut: { from: parts[acc.a].from, differing_copies_px: acc.differing } } : {};
    return { row: { ...checkRow('seam_pairs', subjects.length === 0 ? 'rig' : subjects.length === 1 ? 'part' : 'pair', false, subjects), parts: pair, px_over_40: acc.over40,
        ...(acc.outside > 0 ? { outside_authored_px: acc.outside } : {}), px_over_80: acc.over80, frame_box: acc.f, rig_box: acc.r, ...cut, picture: `${SEAM_DIR}/${file}` }, pixels: acc.pixels };
  });
}

/** The marks a seam picture draws: the counted pixels of its pair, and the box round them. */
export const SEAM_MARK: readonly [number, number, number] = [255, 0, 255];
export const SEAM_BOX: readonly [number, number, number] = [0, 255, 255];

/**
 * A seam row's picture: the setup-pose frame with the pair's counted pixels
 * painted {@link SEAM_MARK} and the rectangle one pixel outside its
 * `frame_box` drawn {@link SEAM_BOX} where it falls inside the frame. Every
 * other pixel is the frame's own, opaque. `pixels` are the row's counted
 * pixels, by index into the frame.
 */
export function seamPicture(frame: Raster, row: SeamPairRow, pixels: readonly number[]): Raster {
  const out = newRaster(frame.width, frame.height);
  out.data.set(frame.data);
  for (let p = 0; p < frame.width * frame.height; p++) out.data[p * 4 + 3] = 255;
  const paint = (x: number, y: number, rgb: readonly [number, number, number]): void => {
    if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) return;
    out.data.set(rgb, (y * frame.width + x) * 4);
  };
  const [x0, y0, x1, y1] = row.frame_box;
  for (let x = x0 - 1; x <= x1 + 1; x++) {
    paint(x, y0 - 1, SEAM_BOX);
    paint(x, y1 + 1, SEAM_BOX);
  }
  for (let y = y0 - 1; y <= y1 + 1; y++) {
    paint(x0 - 1, y, SEAM_BOX);
    paint(x1 + 1, y, SEAM_BOX);
  }
  for (const p of pixels) paint(p % frame.width, Math.floor(p / frame.width), SEAM_MARK);
  return out;
}

/** A seam row as the console prints it: the pair, the frame, the counts, both boxes and the picture. */
export function seamPairText(row: SeamPairRow): string {
  const q = (n: string): string => (n === SEAM_NO_ART ? n : `"${n}"`);
  const box = (b: readonly number[]): string => `x ${b[0]}..${b[2]}, y ${b[1]}..${b[3]}`;
  const cut =
    row.cut === undefined
      ? ''
      : `; one layer cut in two (both from ${row.cut.from}): ${row.cut.differing_copies_px} of these px read a pixel both parts hold in different colours. Along a cut line the render draws the upper part's resampled edge over the lower part's own resampled copy, so it parts from the flat stack where the two copies differ and where the art changes colour across the line; a wider cuts[].overlap moves neither, a polygon edge through art of one colour on both sides, in both copies, does`;
  return `${q(row.parts[0])} / ${q(row.parts[1])} at the setup pose: ${row.px_over_40} px over ${SEAM_PX_LEVEL} (${row.px_over_80} over ${SEAM_PX_LEVEL_HIGH}), frame box ${box(row.frame_box)}, rig box ${box(row.rig_box)}, picture ${row.picture}${cut}`;
}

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
