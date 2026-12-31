import { bindDepthRun, type DepthBinding, type DeferredDepthSource } from './depthsheets.ts';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { decodePngBytes } from './raster/png.ts';
import { type LayerTagReading, layerTagRequirement, readHiddenTag, readLayerTag } from './tags.ts';
import { checkHiddenOf, opaque } from './layers-common.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { Raster } from './raster/types.ts';
import type { HiddenLayer, Layer, LayerSet } from './layers-model.ts';

function isInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v);
}

function describe(v: unknown): string {
  return v === undefined ? 'absent' : JSON.stringify(v);
}

// ---------------------------------------------------------------------------
// the wrapper form
// ---------------------------------------------------------------------------

const MANIFEST_KEYS = ['prefix', 'timestamp', 'layers', 'width', 'height', 'source'] as const;
const MANIFEST_REQUIRED = ['layers', 'width', 'height'] as const;
const LAYER_KEYS = ['name', 'filename', 'left', 'top', 'right', 'bottom', 'depth_median', 'depth_filename'] as const;
const LAYER_REQUIRED = ['name', 'filename', 'left', 'top', 'right', 'bottom', 'depth_median'] as const;
const EXPORT_SOURCE_FORMATS = ['psd', 'wrapper-directory', 'layers.json'] as const;
export const EXPORT_COMMAND = 'rig-parts layers --export';

export interface LayerExportSource {
  path: string;
  sha256: string;
  format: typeof EXPORT_SOURCE_FORMATS[number];
  parts_version: string;
  command: typeof EXPORT_COMMAND;
}

function checkExportSource(value: unknown, manifestPath: string, problems: Problem[]): void {
  const refuse = (field: string, detail: string): void => {
    problems.push({ code: 'LAYERS_EXPORT_SOURCE', object: `${manifestPath} field "${field}"`, detail });
  };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse('source', `is ${describe(value)}; an object is required`);
    return;
  }
  const source = value as Record<string, unknown>;
  const fields = {
    path: 'a non-empty string',
    sha256: '64 lowercase hexadecimal digits',
    format: `one of ${EXPORT_SOURCE_FORMATS.join(', ')}`,
    parts_version: 'a non-empty string',
    command: JSON.stringify(EXPORT_COMMAND),
  } satisfies Record<keyof LayerExportSource, string>;
  for (const key of Object.keys(source)) {
    if (!Object.hasOwn(fields, key)) refuse(`source.${key}`, `is unknown; known keys are ${Object.keys(fields).join(', ')}`);
  }
  const invalid = (key: keyof LayerExportSource): void => {
    refuse(`source.${key}`, `${Object.hasOwn(source, key) ? `is ${describe(source[key])}` : 'is absent'}; required: ${fields[key]}`);
  };
  if (!Object.hasOwn(source, 'path') || typeof source.path !== 'string' || source.path.length === 0) invalid('path');
  if (!Object.hasOwn(source, 'sha256') || typeof source.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(source.sha256)) invalid('sha256');
  if (!Object.hasOwn(source, 'format') || typeof source.format !== 'string' || !(EXPORT_SOURCE_FORMATS as readonly string[]).includes(source.format)) invalid('format');
  if (!Object.hasOwn(source, 'parts_version') || typeof source.parts_version !== 'string' || source.parts_version.length === 0) invalid('parts_version');
  if (!Object.hasOwn(source, 'command') || source.command !== EXPORT_COMMAND) invalid('command');
}

export interface WrapperManifestReading {
  path: string;
  sha256: string;
  givenAsDirectory: boolean;
}

/** Optional capture of consumed files for a primary assemble input. Paths retain their reader spelling. */
export interface WrapperReadings {
  manifest?: WrapperManifestReading;
  /** The validated manifest names a PSD as its immediate export source. */
  exportedFromPsd?: true;
  pngs: Array<{ path: string; sha256: string }>;
}

/**
 * What the wrapper form's `depth_median` may be, as a refusal quotes it. A
 * See-through run writes a number; an input with no depth — a PSD exported by
 * `layers --export` (issue #359) — writes `null` for every drawn layer, and
 * its draw order is then the manifest's order, back to front, exactly as a
 * PSD's is its stacking order. A depth is never invented for it.
 */
const DEPTH_RULE = 'a finite number (See-through\'s depth, larger = further back), or null on every drawn layer of an input that carries no depth (the manifest\'s order is then the draw order, back to front)';

/**
 * Read the wrapper form from a directory holding `layers.json`, or from the
 * manifest path itself.
 *
 * A layer's PNG is looked for in the two places the two known layouts put it,
 * and the choice is never silent: `<dir>/<filename>` (the wrapper's own output
 * directory, flat) and `<dir>/parts/<name>.png` (the layout a fetcher that
 * renames by tag writes). One present is used; neither is a refusal naming
 * both; both present with different bytes is a refusal, because picking one
 * would be a guess.
 *
 * ⚠️ An unknown key is refused, in the manifest and in a layer. The wrapper is
 * not this repository's, and a field it adds tomorrow could carry meaning (an
 * order, a scale) that silently ignoring would get wrong — so the reader says
 * which key it does not know and stops.
 */
export function readWrapperLayers(
  path: string, binding?: DepthBinding,
  sealedFiles?: ReadonlyMap<string, Buffer>,
  readings?: WrapperReadings,
): LayerSet {
  const bytesOf = (file: string): Buffer => sealedFiles?.get(file) ?? readFileSync(file);
  const givenAsDirectory = existsSync(path) && statSync(path).isDirectory();
  const manifestPath = givenAsDirectory ? join(path, 'layers.json') : path;
  const dir = dirname(manifestPath);
  const recordDecode = readings === undefined ? undefined : (file: string, sha256: string): void => {
    readings.pngs.push({ path: file, sha256 });
  };
  const problems: Problem[] = [];
  const refuse = (code: string, object: string, detail: string): void => {
    problems.push({ code, object, detail });
  };
  if (!existsSync(manifestPath)) {
    refuse('LAYERS_MANIFEST_PRESENT', manifestPath, 'no such file; a See-through wrapper output directory holds layers.json');
    refuseIfAny(problems);
  }
  let manifest: unknown;
  try {
    const bytes = bytesOf(manifestPath);
    manifest = JSON.parse(bytes.toString('utf8'));
    if (readings !== undefined) {
      readings.manifest = { path: manifestPath, sha256: createHash('sha256').update(bytes).digest('hex'), givenAsDirectory };
    }
  } catch (err) {
    refuse('LAYERS_MANIFEST_IS_JSON', manifestPath, `does not parse as JSON: ${(err as Error).message}`);
    refuseIfAny(problems);
  }
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    refuse('LAYERS_MANIFEST_IS_JSON', manifestPath, `holds ${describe(manifest)}; an object with width, height and layers is required`);
    refuseIfAny(problems);
  }
  const m = manifest as Record<string, unknown>;
  for (const key of Object.keys(m)) {
    if (!(MANIFEST_KEYS as readonly string[]).includes(key)) {
      refuse('LAYERS_KEY_KNOWN', `${manifestPath} key "${key}"`, `is not a wrapper manifest field; known: ${MANIFEST_KEYS.join(', ')}`);
    }
  }
  for (const key of MANIFEST_REQUIRED) {
    if (!Object.hasOwn(m, key)) refuse('LAYERS_FIELD_PRESENT', `${manifestPath} field "${key}"`, 'is absent and required');
  }
  const width = m.width;
  const height = m.height;
  for (const key of ['width', 'height'] as const) {
    if (!Object.hasOwn(m, key)) continue;
    const value = m[key];
    if (!isInt(value) || value < 1) {
      refuse('LAYERS_FIELD_PRESENT', `${manifestPath} field "${key}"`, `is ${describe(value)}; a positive integer is required`);
    } else if (!Number.isSafeInteger(value)) {
      refuse('LAYERS_FIELD_PRESENT', `${manifestPath} field "${key}"`, `is ${value}; a canvas dimension must be at most ${Number.MAX_SAFE_INTEGER}`);
    }
  }
  if (Object.hasOwn(m, 'layers') && !Array.isArray(m.layers)) {
    refuse('LAYERS_FIELD_PRESENT', `${manifestPath} field "layers"`, `is ${describe(m.layers)}; an array is required`);
  }
  const malformedManifest = problems.length > 0;
  if (Object.hasOwn(m, 'source')) {
    const firstProblem = problems.length;
    checkExportSource(m.source, manifestPath, problems);
    if (readings !== undefined && problems.length === firstProblem && (m.source as LayerExportSource).format === 'psd') {
      readings.exportedFromPsd = true;
    }
  }
  if (malformedManifest) refuseIfAny(problems);
  const W = width as number;
  const H = height as number;
  const entries = m.layers as unknown[];
  if (entries.length === 0) refuse('LAYERS_FIELD_PRESENT', `${manifestPath} field "layers"`, 'is empty; at least one layer is required');

  const read: Array<Omit<Layer, 'drawOrder'> & { index: number }> = [];
  const hidden: HiddenLayer[] = [];
  const seen = new Map<string, number>();
  entries.forEach((entry, index) => {
    const at = `${basename(manifestPath)} layers[${index}]`;
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      refuse('LAYERS_FIELD_PRESENT', at, `is ${describe(entry)}; an object is required`);
      return;
    }
    const e = entry as Record<string, unknown>;
    const label = typeof e.name === 'string' ? `layer "${e.name}"` : at;
    let ok = true;
    // Uniqueness first, before any other problem can end this entry's checks:
    // a duplicate beside an entry that is also malformed is still a duplicate.
    if (typeof e.name === 'string') {
      if (seen.has(e.name)) {
        refuse('LAYERS_NAME_UNIQUE', label, `appears at layers[${seen.get(e.name)}] and layers[${index}]; a tag names one layer`);
        ok = false;
      } else seen.set(e.name, index);
    }
    for (const key of Object.keys(e)) {
      if (!(LAYER_KEYS as readonly string[]).includes(key)) {
        refuse('LAYERS_KEY_KNOWN', `${label} key "${key}"`, `is not a wrapper layer field; known: ${LAYER_KEYS.join(', ')}`);
        ok = false;
      }
    }
    for (const key of LAYER_REQUIRED) {
      if (!Object.hasOwn(e, key)) {
        refuse('LAYERS_FIELD_PRESENT', `${label} field "${key}"`, 'is absent and required');
        ok = false;
      }
    }
    if (!ok) return;
    if (typeof e.name !== 'string') {
      refuse('LAYERS_FIELD_PRESENT', `${at} field "name"`, `is ${describe(e.name)}; a tag string is required`);
      return;
    }
    const name = e.name;
    const hiddenOf = readHiddenTag(name);
    const tag = hiddenOf === null ? readLayerTag(name) : null;
    if (tag === null && hiddenOf === null) {
      refuse('LAYERS_TAG_KNOWN', `layer "${name}"`, layerTagRequirement(name));
      ok = false;
    }
    for (const key of ['left', 'top', 'right', 'bottom'] as const) {
      if (!isInt(e[key])) {
        refuse('LAYERS_FIELD_PRESENT', `layer "${name}" field "${key}"`, `is ${describe(e[key])}; an integer is required`);
        ok = false;
      }
    }
    if (hiddenOf !== null) {
      if (e.depth_median !== null) {
        refuse('LAYERS_HIDDEN_NO_DEPTH', `layer "${name}" field "depth_median"`, `is ${describe(e.depth_median)}; a hidden-art layer is never drawn, so it has no depth and null is required`);
        ok = false;
      }
    } else if (e.depth_median !== null && (typeof e.depth_median !== 'number' || !Number.isFinite(e.depth_median))) {
      refuse('LAYERS_FIELD_PRESENT', `layer "${name}" field "depth_median"`, `is ${describe(e.depth_median)}; ${DEPTH_RULE} is required`);
      ok = false;
    }
    if (typeof e.filename !== 'string' || e.filename === '') {
      refuse('LAYERS_FIELD_PRESENT', `layer "${name}" field "filename"`, `is ${describe(e.filename)}; a file name is required`);
      ok = false;
    }
    // Escaping or non-canonical wrapper PNG paths are refused at receipt binding as ASSEMBLE_WRAPPER_PNG_PATH (src/runstamp.ts, issue #1669).
    if (!ok || (tag === null && hiddenOf === null)) return;
    const left = e.left as number;
    const top = e.top as number;
    const right = e.right as number;
    const bottom = e.bottom as number;
    if (left < 0 || top < 0 || right > W || bottom > H || left >= right || top >= bottom) {
      refuse(
        'LAYERS_BBOX_INSIDE_CANVAS',
        `layer "${name}"`,
        `box left ${left} top ${top} right ${right} bottom ${bottom}; a non-empty box inside the ${W}x${H} canvas is required`,
      );
      return;
    }
    const flat = join(dir, e.filename as string);
    const byTag = join(dir, 'parts', `${name}.png`);
    const present = [flat, byTag].filter((p) => existsSync(p));
    if (present.length === 0) {
      refuse('LAYERS_PNG_PRESENT', `layer "${name}"`, `neither ${flat} nor ${byTag} exists; one of them is required`);
      return;
    }
    const bytes: Uint8Array[] = [];
    for (const file of present) {
      try {
        bytes.push(new Uint8Array(bytesOf(file)));
      } catch (err) {
        refuse('LAYERS_PNG_DECODES', `layer "${name}"`, `cannot read ${file} as a PNG: ${(err as Error).message}`);
        return;
      }
    }
    if (bytes.length === 2 && Buffer.compare(Buffer.from(bytes[0]), Buffer.from(bytes[1])) !== 0) {
      refuse('LAYERS_PNG_UNAMBIGUOUS', `layer "${name}"`, `${flat} and ${byTag} both exist with different bytes; exactly one source is required`);
      return;
    }
    let pixels: Raster;
    try {
      pixels = decodePngBytes(bytes[0], present[0]);
    } catch (err) {
      refuse('LAYERS_PNG_DECODES', `layer "${name}"`, (err as Error).message);
      return;
    }
    recordDecode?.(present[0], createHash('sha256').update(bytes[0]).digest('hex'));
    if (pixels.width !== right - left || pixels.height !== bottom - top) {
      refuse(
        'LAYERS_PNG_MATCHES_BBOX',
        `layer "${name}"`,
        `${present[0]} is ${pixels.width}x${pixels.height}; the manifest box is ${right - left}x${bottom - top}`,
      );
      return;
    }
    const depthHint: DeferredDepthSource | undefined = !Object.hasOwn(e, 'depth_filename') ? undefined : {
      filename: e.depth_filename,
      base: dir,
      ...(recordDecode === undefined ? {} : { recordDecode }),
    };
    if (hiddenOf !== null) {
      hidden.push({ name, of: hiddenOf.of, file: present[0], pixels, left, top, right, bottom, opaquePx: opaque(pixels), ...(depthHint === undefined ? {} : { depthHint }) });
      return;
    }
    read.push({
      name,
      tag: tag as LayerTagReading,
      file: present[0],
      pixels,
      ...(depthHint === undefined ? {} : { depthHint }),
      left,
      top,
      right,
      bottom,
      depth: e.depth_median as number | null,
      opaquePx: opaque(pixels),
      index,
    });
  });
  // Issue #359: depth on every drawn layer, or on none — a mix has no one order to draw by.
  const withDepth = read.filter((l) => l.depth !== null);
  if (withDepth.length > 0 && withDepth.length < read.length) {
    const none = read.filter((l) => l.depth === null).map((l) => `"${l.name}"`);
    refuse('LAYERS_DEPTH_ALL_OR_NONE', manifestPath, `${withDepth.length} drawn layer(s) carry a depth_median and ${none.length} carry null (${none.join(', ')}); a number on every drawn layer, or null on every one, is required — a mix has no one draw order`);
  }
  checkHiddenOf(hidden, read.map((l) => l.name), (l) => `layer "${l}"`, refuse);
  refuseIfAny(problems);
  // Stable: Array.prototype.sort is stable, so equal depths keep manifest order — and with no depth at all (every
  // depth null), the manifest's own order is the draw order.
  const ordered = withDepth.length === 0 ? read : [...read].sort((a, b) => (b.depth as number) - (a.depth as number));
  const set: LayerSet = {
    form: 'wrapper',
    source: manifestPath,
    canvas: { w: W, h: H },
    layers: ordered.map(({ index: _index, ...rest }, drawOrder) => ({ ...rest, drawOrder })),
    hidden,
  };
  return binding === undefined ? set : bindDepthRun(set, binding.run, binding.config, binding.base);
}
