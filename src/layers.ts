/**
 * The input contract: one See-through decomposition as a `LayerSet`.
 *
 * Two readers, one shape. See-through reaches a user by more than one route
 * (README, *See-through routes*), and two of them leave different files:
 *
 * - **the ComfyUI wrapper form** — a `layers.json` manifest beside one RGBA PNG
 *   per layer. The manifest is the wrapper's own: `width`/`height` of the
 *   canvas and, per layer, `name` (the tag), `filename`, the layer's box as
 *   `left`/`top`/`right`/`bottom` in canvas pixels (right and bottom
 *   exclusive: **[observed]** every PNG is exactly `(right-left)x(bottom-top)`),
 *   and `depth_median`, See-through's per-layer depth, where a LARGER value is
 *   further back. `readWrapperLayers` reads it.
 * - **an upstream `.psd`** — one pixel layer per tag, the layer name being the
 *   tag and the PSD stacking order being the draw order. `readPsdLayers`
 *   reads it. ⚠️ No upstream PSD has been measured by this reader yet: it is
 *   written to that stated contract and tested on PSDs the selftest writes, so
 *   it refuses anything outside the contract (hidden layers, non-normal
 *   blending, opacity, clipping, masks, bit depths other than 8) by name rather
 *   than interpreting it.
 *
 * Both return layers in DRAW ORDER, back to front. For the wrapper that is
 * descending `depth_median` with ties kept in manifest order — a stable sort,
 * which is what the reference implementation's `sorted(..., key=-depth)` is —
 * and for a PSD it is the stacking order itself, with `depth` null because a
 * PSD carries none. Every refusal is collected and thrown once, so one run
 * names every missing file.
 *
 * A layer is named by a See-through v3 tag or, for a layer the author made
 * by hand and added to the run (issue #256), by `author:<label>`
 * (`src/tags.ts`, `AUTHOR_PREFIX`): read with `group` "author", it has no
 * role, and its place in the draw order is read like any other layer's.
 */
import { bindDepthRun, type DepthBinding, type SourceDepthSheet } from './depthsheets.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { refuseIfAny } from './errors.ts';
import { encodePngBytes } from './raster/png.ts';
import type { Raster } from './raster/types.ts';
import type { HiddenLayer, LayerSet } from './layers-model.ts';
import { readPsdInput } from './layers-psd.ts';
import { EXPORT_COMMAND, type LayerExportSource, readWrapperLayers, type WrapperReadings } from './layers-wrapper.ts';

export { readPsdLayers, templateLayerNames, templatePsdBytes } from './layers-psd.ts';
export { readWrapperLayers, type WrapperManifestReading, type WrapperReadings } from './layers-wrapper.ts';
export * from './layers-model.ts';
export * from './layers-plausibility.ts';

/** Read whichever form `path` is: a `.psd` file, or a wrapper directory / `layers.json`. */
export function readLayers(path: string, binding?: DepthBinding, readings?: WrapperReadings): LayerSet {
  return readLayerInput(path, binding, readings);
}

function readLayerInput(path: string, binding?: DepthBinding, readings?: WrapperReadings, recordPsd?: (bytes: Buffer) => void): LayerSet {
  if (/\.psd$/i.test(path)) { const set = readPsdInput(path, recordPsd); return binding === undefined ? set : bindDepthRun(set, binding.run, binding.config, binding.base); }
  if (existsSync(path) && (statSync(path).isDirectory() || basename(path) === 'layers.json')) return readWrapperLayers(path, binding, undefined, readings);
  refuseIfAny([
    {
      code: 'LAYERS_INPUT_KIND',
      object: path,
      detail: existsSync(path)
        ? 'is neither a .psd file nor a directory holding layers.json nor a layers.json'
        : 'does not exist; a .psd file or a See-through wrapper output directory is required',
    },
  ]);
  throw new Error('unreachable');
}

// ---------------------------------------------------------------------------
// the export and the template (issue #359)
// ---------------------------------------------------------------------------

/** Capture the exact PSD or manifest bytes consumed by the export's read. */
export function readLayersForExport(path: string, partsVersion: string): { set: LayerSet; source: LayerExportSource } {
  const readings: WrapperReadings = { pngs: [] };
  let psdSha256: string | undefined;
  const set = readLayerInput(path, undefined, readings, (bytes) => {
    psdSha256 = createHash('sha256').update(bytes).digest('hex');
  });
  const manifest = readings.manifest;
  const sha256 = psdSha256 ?? manifest?.sha256;
  if (sha256 === undefined) throw new Error('layers export read did not capture its source bytes');
  const format = set.form === 'psd' ? 'psd' : manifest?.givenAsDirectory ? 'wrapper-directory' : 'layers.json';
  return { set, source: { path, sha256, format, parts_version: partsVersion, command: EXPORT_COMMAND } };
}

/**
 * The file a layer is exported to: its index in the manifest, zero-padded to
 * the width of the last index (at least two digits), then its name with every
 * character other than a letter, a digit, `-` and `_` written `_`. The index
 * makes the name unique (`author:a b` and `author:a_b` would otherwise meet),
 * and the manifest, not the file name, says which layer a file is.
 */
export function exportFileName(index: number, count: number, name: string): string {
  const width = Math.max(2, String(Math.max(0, count - 1)).length);
  return `${String(index).padStart(width, '0')}_${name.replace(/[^A-Za-z0-9_-]/g, '_')}.png`;
}

/** The wrapper manifest `exportLayers` writes, as text: fixed key order, two-space indent, a trailing newline. */
export function exportManifestText(set: LayerSet, binding?: DepthBinding, source?: LayerExportSource): string {
  set = bindDepthRun(set, binding?.run ?? 'full', binding?.config, binding?.base ?? '');
  const all: Array<{ name: string; left: number; top: number; right: number; bottom: number; depth: number | null; depthSheet?: SourceDepthSheet }> = [
    ...set.layers.map((l) => ({ name: l.name, left: l.left, top: l.top, right: l.right, bottom: l.bottom, depth: l.depth, ...(l.depthSheet === undefined ? {} : { depthSheet: l.depthSheet }) })),
    ...set.hidden.map((h) => ({ name: h.name, left: h.left, top: h.top, right: h.right, bottom: h.bottom, depth: null })),
  ];
  const manifest = {
    width: set.canvas.w,
    height: set.canvas.h,
    layers: all.map((l, i) => ({ name: l.name, filename: exportFileName(i, all.length, l.name), left: l.left, top: l.top, right: l.right, bottom: l.bottom, depth_median: l.depth, ...(l.depthSheet === undefined ? {} : { depth_filename: exportFileName(i, all.length, `${l.name}_depth`) }) })),
    ...(source === undefined ? {} : { source: { path: source.path, sha256: source.sha256, format: source.format, parts_version: source.parts_version, command: source.command } }),
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/**
 * `layers --export <dir> <input>` (issue #359): write a set as the wrapper
 * form — `layers.json` beside one RGBA PNG per layer — so an agent can correct
 * the parse with ordinary file operations and hand the directory back to any
 * command that reads layers. Drawn layers are listed in draw order, back to
 * front, then the hidden-art layers in their own order; `depth_median` is the
 * input's own, so a PSD's is `null` on every layer and the manifest's order is
 * its draw order ({@link readWrapperLayers}). Reading the directory back gives
 * the same layers, boxes, pixels and order as the input's reading (selftest
 * `LW` round trip).
 *
 * Refuses a `dir` that exists and is not an empty directory
 * (`LAYERS_EXPORT_DIR_EMPTY`): a file left there by an earlier export — a
 * `parts/<name>.png` the reader also looks for — could be read in place of
 * the one written now. Writes nothing until that has passed.
 */
export function exportLayers(set: LayerSet, dir: string, binding?: DepthBinding, source?: LayerExportSource): { manifest: string; files: string[] } {
  if (existsSync(dir) && (!statSync(dir).isDirectory() || readdirSync(dir).length > 0)) {
    refuseIfAny([
      {
        code: 'LAYERS_EXPORT_DIR_EMPTY',
        object: dir,
        detail: statSync(dir).isDirectory() ? `holds ${readdirSync(dir).length} entr${readdirSync(dir).length === 1 ? 'y' : 'ies'}; a directory that does not exist yet, or an empty one, is required — a file left there could be read in place of the one written now` : 'is a file; a directory that does not exist yet, or an empty one, is required',
      },
    ]);
  }
  set = bindDepthRun(set, binding?.run ?? 'full', binding?.config, binding?.base ?? '');
  const text = exportManifestText(set, binding, source);
  const entries = (JSON.parse(text) as { layers: Array<{ filename: string }> }).layers;
  const pixels = [...set.layers.map((l) => l.pixels), ...set.hidden.map((h) => h.pixels)];
  mkdirSync(dir, { recursive: true });
  const files = entries.map((e, i) => {
    const path = join(dir, e.filename);
    writeFileSync(path, encodePngBytes(pixels[i]));
    return path;
  });
  set.layers.forEach((l, i) => { if (l.depthSheet !== undefined) { const file = join(dir, exportFileName(i, set.layers.length + set.hidden.length, `${l.name}_depth`)); writeFileSync(file, encodePngBytes(l.depthSheet.pixels)); files.push(file); } });
  const manifest = join(dir, 'layers.json');
  writeFileSync(manifest, text);
  return { manifest, files };
}

/**
 * Where two readings of one decomposition differ, or null when they are the
 * same: the canvas, then each drawn layer in draw order — name, box, depth,
 * pixels byte for byte — then each hidden-art layer. The first difference is
 * named. What the export's round trip is held to (issue #359); the source
 * path, the form and each layer's file are where it was read from, not what
 * it holds, and are not compared.
 */
export function layerSetDiff(a: LayerSet, b: LayerSet): string | null {
  if (a.canvas.w !== b.canvas.w || a.canvas.h !== b.canvas.h) return `canvas ${a.canvas.w}x${a.canvas.h} against ${b.canvas.w}x${b.canvas.h}`;
  const box = (l: { left: number; top: number; right: number; bottom: number }): string => `${l.left},${l.top},${l.right},${l.bottom}`;
  const same = (x: Raster, y: Raster): boolean => x.width === y.width && x.height === y.height && Buffer.from(x.data).equals(Buffer.from(y.data));
  if (a.layers.length !== b.layers.length) return `${a.layers.length} drawn layer(s) against ${b.layers.length}`;
  for (let i = 0; i < a.layers.length; i++) {
    const x = a.layers[i];
    const y = b.layers[i];
    if (x.name !== y.name) return `draw order ${i} is "${x.name}" against "${y.name}"`;
    if (box(x) !== box(y)) return `layer "${x.name}" box ${box(x)} against ${box(y)}`;
    if (x.depth !== y.depth) return `layer "${x.name}" depth ${String(x.depth)} against ${String(y.depth)}`;
    if (!same(x.pixels, y.pixels)) return `layer "${x.name}" pixels differ`;
  }
  if (a.hidden.length !== b.hidden.length) return `${a.hidden.length} hidden-art layer(s) against ${b.hidden.length}`;
  for (let i = 0; i < a.hidden.length; i++) {
    const x = a.hidden[i];
    const y = b.hidden[i];
    if (x.name !== y.name || box(x) !== box(y) || !same(x.pixels, y.pixels)) return `hidden-art layer ${i} "${x.name}" against "${y.name}" (name, box or pixels)`;
  }
  return null;
}

/** The `layers` line for a hidden-art layer (issue #359): whose art it is, its box and pixels, and that it is never drawn. */
export function hiddenLayerLine(h: HiddenLayer): string {
  return `hidden art: layer "${h.name}" — "${h.of}"'s art where it is covered, box ${h.left},${h.top} to ${h.right},${h.bottom}, ${h.opaquePx} opaque px; never drawn and never a part: assemble reads it as the under of a cut and the cap of a limb segment that take "${h.of}"'s part`;
}

/**
 * The line `layers` prints for an input with no depth (issue #359): a PSD, or
 * a wrapper export of one. The one reading of depth in this package is the
 * turn draft (`propose --full/--head`), and it SKIPs such a run — naming it —
 * rather than drafting a turn from depths nobody measured.
 */
export function depthSkipLine(set: LayerSet): string {
  return `SKIP  depth: ${set.source} carries no depth_median (${set.form === 'psd' ? 'a PSD carries none' : 'null on every layer'}); the draw order is the file's own, and the turn draft (propose --full/--head) skips this run`;
}
