import { existsSync, readFileSync } from 'node:fs';
import { initializeCanvas, type Layer as PsdLayer, readPsd, writePsd } from 'ag-psd';
import { BODY_TAGS, HEAD_TAGS, type LayerTagReading, layerTagRequirement, readHiddenTag, readLayerTag, SPLIT_TAGS } from './tags.ts';
import { checkHiddenOf, opaque } from './layers-common.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { Raster } from './raster/types.ts';
import type { HiddenLayer, Layer, LayerSet } from './layers-model.ts';

// ---------------------------------------------------------------------------
// the PSD form
// ---------------------------------------------------------------------------

let canvasStubbed = false;

/** The image-data shape ag-psd asks its factory for, named off ag-psd's own signature rather than a DOM lib. */
type PsdImageData = ReturnType<NonNullable<Parameters<typeof initializeCanvas>[1]>>;

/**
 * ag-psd decodes into `ImageData` objects and asks a canvas factory for them,
 * even with `useImageData`. There is no canvas here and none is wanted, so the
 * factory hands back a plain `{ width, height, data }` and the canvas
 * constructor throws: a code path that needed a real canvas would be one that
 * rasterises something (a text layer, a composite), which this reader refuses
 * anyway.
 */
function stubCanvas(): void {
  if (canvasStubbed) return;
  initializeCanvas(
    () => {
      throw new Error('rig-parts reads PSD pixel data only; this PSD asked for a canvas');
    },
    (width: number, height: number) =>
      ({ width, height, data: new Uint8ClampedArray(width * height * 4), colorSpace: 'srgb' }) as PsdImageData,
  );
  canvasStubbed = true;
}

/** PSD colour mode 3 is RGB, the only one See-through writes and the only one read here. */
const PSD_RGB = 3;

export function readPsdLayers(path: string): LayerSet {
  return readPsdInput(path);
}

export function readPsdInput(path: string, recordSource?: (bytes: Buffer) => void): LayerSet {
  const problems: Problem[] = [];
  const refuse = (code: string, object: string, detail: string): void => {
    problems.push({ code, object, detail });
  };
  if (!existsSync(path)) {
    refuse('PSD_FILE_PRESENT', path, 'no such file');
    refuseIfAny(problems);
  }
  stubCanvas();
  let psd;
  try {
    const bytes = readFileSync(path);
    recordSource?.(bytes);
    psd = readPsd(bytes, {
      useImageData: true,
      skipCompositeImageData: true,
      skipThumbnail: true,
      skipLinkedFilesData: true,
    });
  } catch (err) {
    refuse('PSD_PARSES', path, `ag-psd could not read it: ${(err as Error).message}`);
    refuseIfAny(problems);
    throw err;
  }
  if (psd.colorMode !== PSD_RGB) refuse('PSD_IS_RGB8', path, `colour mode ${String(psd.colorMode)}; RGB (3) is required`);
  if (psd.bitsPerChannel !== 8) refuse('PSD_IS_RGB8', path, `${String(psd.bitsPerChannel)} bits per channel; 8 are required`);
  const W = psd.width;
  const H = psd.height;
  const leaves: PsdLayer[] = [];
  const walk = (children: PsdLayer[] | undefined, trail: string): void => {
    for (const layer of children ?? []) {
      const where = `${trail}${layer.name ?? '(unnamed)'}`;
      // A hidden-art layer (issue #359) is never drawn, so it may be switched off in the file; every other layer is drawn.
      const art = layer.children === undefined && readHiddenTag(layer.name ?? '') !== null;
      if (layer.hidden && !art) refuse('PSD_LAYER_PLAIN', `PSD layer "${where}"`, 'is hidden; every layer of a decomposition is drawn (only a hidden-art layer, "<layer>:hidden", may be switched off)');
      if (layer.opacity !== undefined && layer.opacity !== 1) {
        refuse('PSD_LAYER_PLAIN', `PSD layer "${where}"`, `has opacity ${layer.opacity}; 1 is required`);
      }
      if (layer.children !== undefined) {
        if (layer.blendMode !== undefined && layer.blendMode !== 'pass through' && layer.blendMode !== 'normal') {
          refuse('PSD_LAYER_PLAIN', `PSD group "${where}"`, `blends "${layer.blendMode}"; pass through or normal is required`);
        }
        walk(layer.children, `${where}/`);
        continue;
      }
      if (layer.blendMode !== undefined && layer.blendMode !== 'normal') {
        refuse('PSD_LAYER_PLAIN', `PSD layer "${where}"`, `blends "${layer.blendMode}"; normal is required`);
      }
      if (layer.clipping) refuse('PSD_LAYER_PLAIN', `PSD layer "${where}"`, 'is a clipping layer; none is required');
      if (layer.mask !== undefined) refuse('PSD_LAYER_PLAIN', `PSD layer "${where}"`, 'carries a layer mask; none is required');
      leaves.push(layer);
    }
  };
  walk(psd.children, '');
  if (leaves.length === 0) refuse('PSD_HAS_LAYERS', path, 'holds no pixel layer; one per See-through tag is required');
  const seen = new Set<string>();
  const layers: Layer[] = [];
  const hidden: HiddenLayer[] = [];
  leaves.forEach((layer) => {
    const name = layer.name ?? '';
    const hiddenOf = readHiddenTag(name);
    const tag = hiddenOf === null ? readLayerTag(name) : null;
    if (tag === null && hiddenOf === null) {
      refuse('LAYERS_TAG_KNOWN', `PSD layer "${name}"`, layerTagRequirement(name));
      return;
    }
    if (seen.has(name)) {
      refuse('LAYERS_NAME_UNIQUE', `PSD layer "${name}"`, 'appears twice; a tag names one layer');
      return;
    }
    seen.add(name);
    const img = layer.imageData;
    const left = layer.left ?? 0;
    const top = layer.top ?? 0;
    const right = layer.right ?? 0;
    const bottom = layer.bottom ?? 0;
    if (img === undefined || img.width === 0 || img.height === 0) {
      refuse('PSD_LAYER_HAS_PIXELS', `PSD layer "${name}"`, 'carries no pixel data; a painted layer is required');
      return;
    }
    if (left < 0 || top < 0 || right > W || bottom > H) {
      refuse(
        'LAYERS_BBOX_INSIDE_CANVAS',
        `PSD layer "${name}"`,
        `box left ${left} top ${top} right ${right} bottom ${bottom}; a box inside the ${W}x${H} canvas is required`,
      );
      return;
    }
    if (img.width !== right - left || img.height !== bottom - top) {
      refuse('LAYERS_PNG_MATCHES_BBOX', `PSD layer "${name}"`, `pixels are ${img.width}x${img.height}; the layer box is ${right - left}x${bottom - top}`);
      return;
    }
    const pixels: Raster = { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) };
    if (hiddenOf !== null) {
      hidden.push({ name, of: hiddenOf.of, file: null, pixels, left, top, right, bottom, opaquePx: opaque(pixels) });
      return;
    }
    layers.push({
      name,
      tag: tag as LayerTagReading,
      file: null,
      pixels,
      left,
      top,
      right,
      bottom,
      depth: null,
      drawOrder: layers.length,
      opaquePx: opaque(pixels),
    });
  });
  checkHiddenOf(hidden, layers.map((l) => l.name), (l) => `PSD layer "${l}"`, refuse);
  refuseIfAny(problems);
  return { form: 'psd', source: path, canvas: { w: W, h: H }, layers, hidden };
}

/**
 * The layer names `layers --template` writes, bottom first (issue #359): every
 * v3 tag (`src/tags.ts`, 24) less `head` — upstream never emits it as a layer
 * and no stage reads a role from it — with each of the six split tags written
 * as its `-r` and `-l` halves, because the rig reads the halves (the eye bones
 * come from `eyewhite-r` and `eyewhite-l`): 24 − 1 − 6 + 12 = 29 names. The
 * order is a starting stack — back hair, the body, the face, front hair — and
 * not a rule: the file's own order is the draw order.
 */
export function templateLayerNames(): string[] {
  const expand = (t: string): string[] => ((SPLIT_TAGS as readonly string[]).includes(t) ? [`${t}-r`, `${t}-l`] : [t]);
  const body = (BODY_TAGS as readonly string[]).filter((t) => t !== 'head' && t !== 'back hair' && t !== 'front hair');
  return ['back hair', ...body.flatMap(expand), ...(HEAD_TAGS as readonly string[]).flatMap(expand), 'front hair'];
}

/**
 * `layers --template <out.psd> --canvas <W>x<H>`: a PSD of {@link templateLayerNames}'s
 * layers, each empty, on a `W x H` canvas, written by the same library the
 * reader uses. The same canvas writes the same bytes. The reader refuses an
 * empty layer (`PSD_LAYER_HAS_PIXELS`), so the template read back as it is
 * names every layer once: an artist paints into the layers the figure has and
 * deletes the rest.
 */
export function templatePsdBytes(w: number, h: number): Uint8Array {
  stubCanvas();
  const doc = { width: w, height: h, children: templateLayerNames().map((name) => ({ name })) };
  return new Uint8Array(writePsd(doc, { noBackground: true }));
}
