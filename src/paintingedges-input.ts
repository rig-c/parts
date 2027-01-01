import type { PaintingEdgeOptions } from './paintingedges-contract.ts';
import { checkEdgeReceivers } from './paintingedges-receivers.ts';
import { type Mask, type Raster, RasterError } from './raster/types.ts';

function checkCanvas(r: Raster | Mask, name: string, channels: 1 | 4): void {
  for (const key of ['width', 'height', 'data'] as const) {
    if (r == null || !Object.hasOwn(r, key)) throw new RasterError(`paintingEdges: ${name} requires its own ${key}`);
  }
  const { width, height, data } = r;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 0 || height < 0) {
    throw new RasterError(`paintingEdges: ${name} size ${width}x${height} requires non-negative integer dimensions`);
  }
  const length = width * height * channels;
  const bytes = channels === 4 ? Uint8ClampedArray : Uint8Array;
  if (!(data instanceof bytes) || data.length !== length) {
    throw new RasterError(`paintingEdges: ${name}.data has length ${data?.length}, expected ${bytes.name} of length ${length}`);
  }
}

/** Validate before cloning, reading coverage or firing a writer. Empty canvases are valid rasters. */
export function checkEdgeInputs(parts: Raster[], source: Raster, options: PaintingEdgeOptions): void {
  checkCanvas(source, 'source', 4);
  const { width: W, height: H } = source;
  if (!Array.isArray(parts)) throw new RasterError('paintingEdges: parts must be an array of full canvases');
  if (options == null || !Object.hasOwn(options, 'painted') || !(options.painted instanceof Uint8Array) || options.painted.length !== W * H) {
    throw new RasterError(`paintingEdges: expected own painted Uint8Array of length ${W * H}, got ${options?.painted?.length}`);
  }
  if (!Object.hasOwn(options, 'editable') || !Array.isArray(options.editable)) {
    throw new RasterError('paintingEdges: expected own editable array with a boolean for each part');
  }
  for (const key of ['owner', 'figure', 'declaredFigure', 'keep', 'feathered', 'movingPair', 'ground', 'written', 'visibility', 'allocationEvent'] as const) {
    if (key in options && !Object.hasOwn(options, key)) throw new RasterError(`paintingEdges: ${key} requires an own field`);
  }
  for (const key of ['keep', 'feathered'] as const) {
    const list = options[key];
    if (list === undefined) continue;
    if (!Array.isArray(list) || list.length > parts.length) {
      throw new RasterError(`paintingEdges: ${key} requires a mask array of at most ${parts.length} entries, got length ${list?.length}`);
    }
    for (let i = 0; i < list.length; i++) {
      if (i in list && !Object.hasOwn(list, i)) throw new RasterError(`paintingEdges: ${key}[${i}] requires an own entry`);
    }
  }
  if (options.owner !== undefined) checkEdgeReceivers(options.owner, parts.length, W * H);
  const mask = (m: Mask, name: string): void => {
    checkCanvas(m, name, 1);
    if (m.width !== W || m.height !== H) throw new RasterError(`paintingEdges: ${name} is ${m.width}x${m.height}, expected ${W}x${H}`);
  };
  for (const key of ['figure', 'declaredFigure'] as const) {
    const m = options[key];
    if (m !== undefined) mask(m, key);
  }
  for (let i = 0; i < parts.length; i++) {
    if (!Object.hasOwn(parts, i)) throw new RasterError(`paintingEdges: part ${i} is absent, expected a full canvas`);
    const r = parts[i];
    checkCanvas(r, `part ${i}`, 4);
    if (r.width !== W || r.height !== H) throw new RasterError(`paintingEdges: part ${i} is ${r.width}x${r.height}; the rig canvas ${W}x${H} is required (place a cropped part on it first)`);
    if (!Object.hasOwn(options.editable, i) || typeof options.editable[i] !== 'boolean') {
      throw new RasterError(`paintingEdges: editable[${i}] requires an own boolean, got ${options.editable[i]}`);
    }
    for (const key of ['keep', 'feathered'] as const) {
      const m = options[key]?.[i];
      if (m != null) mask(m, `${key}[${i}]`);
    }
  }
}
