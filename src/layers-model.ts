import type { TakenLayerSource } from './takesource.ts';
import { type DeferredDepthSource, type SourceDepthSheet } from './depthsheets.ts';
import type { Mask, Raster } from './raster/types.ts';
import { type LayerTagReading } from './tags.ts';

/** Alpha strictly above this counts as painted. The reference uses the same cut for its ghost clean-up and its sheets. */
export const OPAQUE_ALPHA_ABOVE = 8;
/** Alpha at or above this is "opaque" for ownership, projection cores and the seam override. `>= 250`, not `== 255`: See-through leaves alpha-254 speckle. */
export const CORE_ALPHA = 250;
/**
 * A pixel whose min channel is above this is "near-white". The assemble stage's
 * rim and seam guard apply it to the painting (`src/assemble.ts` re-exports it
 * from here); `layerFigures` applies the same test to a layer's own colour, so
 * "background-coloured" means one thing in this repository.
 */
export const NEAR_WHITE_MIN = 235;

export interface Layer {
  /** Exact seeded component in the original run canvas; internal, never serialized. */
  regionSelection?: Mask;
  /** Unmerged base and donor layers for an occluder-split take, placed separately on the rig grid; internal, never serialized. */
  occluderSplit?: { occluder: number; base: Layer; donor: Layer; merged: Raster };
  /** Verified donor identities retained through generated splits. */
  takenLayers?: TakenLayerSource[];
  /** As the input names it: a v3 tag, possibly with a `-r`/`-l` side, or an author-made layer's `author:<label>`. */
  name: string;
  tag: LayerTagReading;
  /** The file the pixels came from, or null for a PSD layer. */
  file: string | null;
  /** The layer's own pixels, `(right-left)x(bottom-top)`, straight alpha. */
  pixels: Raster;
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** See-through's `depth_median` (larger = further back), or null where the input carries none. */
  depth: number | null;
  /** Optional scalar source; ordering remains the separate depth_median. */
  depthSheet?: SourceDepthSheet;
  /** An unbound legacy hint; reading art must not touch its file. */
  depthHint?: DeferredDepthSource;
  /** 0 is drawn first (furthest back). */
  drawOrder: number;
  /** Pixels with alpha above `OPAQUE_ALPHA_ABOVE`. */
  opaquePx: number;
}

/**
 * A hidden-art layer (issue #359, `HIDDEN_SUFFIX` in `src/tags.ts`): the art
 * of the layer `of` where something covers it. Never drawn and never a part,
 * so it carries no tag reading, no depth and no draw order.
 */
export interface HiddenLayer {
  /** Legacy hint, retained but never interpreted while depth is inactive. */
  depthHint?: DeferredDepthSource;
  /** `<of>:hidden`. */
  name: string;
  /** The drawn layer of the same input it belongs to. */
  of: string;
  /** The file the pixels came from, or null for a PSD layer. */
  file: string | null;
  pixels: Raster;
  left: number;
  top: number;
  right: number;
  bottom: number;
  opaquePx: number;
}

export interface LayerSet {
  form: 'wrapper' | 'psd';
  /** The manifest or PSD that was read. */
  source: string;
  canvas: { w: number; h: number };
  /** In draw order, back to front. */
  layers: Layer[];
  /** The hidden-art layers (issue #359), in the order the input lists them; empty when it holds none. */
  hidden: HiddenLayer[];
}

/** Bounds in input-canvas pixels, with exclusive right/bottom boundaries. */
export interface OpaqueBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function alphaBox(layer: Pick<Layer, 'pixels' | 'left' | 'top'>, includes: (alpha: number) => boolean): OpaqueBox | null {
  const p = layer.pixels;
  let left = p.width;
  let top = p.height;
  let right = 0;
  let bottom = 0;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      if (!includes(p.data[(y * p.width + x) * 4 + 3])) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  }
  return right === 0 ? null : { left: layer.left + left, top: layer.top + top, right: layer.left + right, bottom: layer.top + bottom };
}

/** Original alpha above the legacy painted-pixel cut (>8), before cleanup or resampling. */
export function layerOpaqueBox(layer: Pick<Layer, 'pixels' | 'left' | 'top'>): OpaqueBox | null {
  return alphaBox(layer, alpha => alpha > OPAQUE_ALPHA_ABOVE);
}

/** Original alpha at or above CORE_ALPHA; not an owned, eroded or resampled projection core. */
export function layerCoreBox(layer: Pick<Layer, 'pixels' | 'left' | 'top'>): OpaqueBox | null {
  return alphaBox(layer, alpha => alpha >= CORE_ALPHA);
}

function bodyBox(set: LayerSet, readBox: (layer: Layer) => OpaqueBox | null): OpaqueBox | null {
  let union: OpaqueBox | null = null;
  for (const layer of set.layers) {
    if (layer.tag.group !== 'body') continue;
    const box = readBox(layer);
    if (box === null) continue;
    union = union === null ? box : {
      left: Math.min(union.left, box.left), top: Math.min(union.top, box.top),
      right: Math.max(union.right, box.right), bottom: Math.max(union.bottom, box.bottom),
    };
  }
  return union;
}

/** Source >8 union of the reader's existing drawn body group, not an anatomical silhouette. */
export function bodyOpaqueBox(set: LayerSet): OpaqueBox | null {
  return bodyBox(set, layerOpaqueBox);
}

/** Source >=CORE_ALPHA union of the same body group; no ownership, erosion or cleanup. */
export function bodyCoreBox(set: LayerSet): OpaqueBox | null {
  return bodyBox(set, layerCoreBox);
}
