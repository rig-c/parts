import { depthMapFail as fail, alphaSupport } from './depthmaps.ts';
import type { DepthRecipe } from './depthworkflow-recipe.ts';
import { encodePngBytes } from './raster/png.ts';
import { resize } from './raster/resize.ts';
import { newRaster, type Raster } from './raster/types.ts';

export interface PreparedPart { part: string; crop: number[]; sourceSha256: string; input: string; inputSha256: string; size: number[]; upscaled: number[]; upscale: number; padding: number; inputSize: number[] }
export interface Prepared { spec: 'rig-parts-depth-inputs/1'; partsSha256: string; recipeSha256: string; background: number; alpha: number; parts: PreparedPart[] }

const PNG_MAX_DIMENSION = 0x7fff_ffff;

export function prepareDepthImage(art: Raster, { longSide, paddingFraction, padding }: DepthRecipe['prepare'], name: string): {
  bytes: Uint8Array; size: number[]; upscaled: number[]; upscale: number; padding: number; inputSize: number[];
} {
  const upscale = Math.max(1, Math.ceil(longSide / Math.max(art.width, art.height)));
  const w = art.width * upscale, h = art.height * upscale;
  const pad = Math.floor(Math.max(w, h) * paddingFraction) + padding;
  const width = w + pad * 2, height = h + pad * 2;
  if (width > PNG_MAX_DIMENSION || height > PNG_MAX_DIMENSION || !Number.isSafeInteger(height * (width * 4 + 1))) {
    fail('DEPTH_RECIPE_NUMBER', name, `prepare produces ${width}x${height}; reduce longSide or padding to fit PNG dimensions and a representable RGBA scanline buffer`);
  }

  const big = resize(art, w, h, 'lanczos3'), input = newRaster(width, height);
  for (let i = 0; i < input.width * input.height; i++) input.data.set([128, 128, 128, 255], i * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, j = ((y + pad) * input.width + x + pad) * 4, a = big.data[i + 3];
    for (let c = 0; c < 3; c++) input.data[j + c] = Math.floor((big.data[i + c] * a + 128 * (255 - a) + 127) / 255);
  }
  if (!alphaSupport(art).some(Boolean)) fail('DEPTH_MAP_SUPPORT', name, 'has no alpha>=128 pixels; a supported part is required');
  return { bytes: encodePngBytes(input), size: [art.width, art.height], upscaled: [w, h], upscale, padding: pad, inputSize: [width, height] };
}
