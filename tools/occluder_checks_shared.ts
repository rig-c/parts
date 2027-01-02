/** Shared helpers and fixtures for declared-occluder checks (`tools/check_occluders.ts`). */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assembleStage } from '../src/build.ts';
import { PartsError } from '../src/errors.ts';
import { OCCLUDER_COLOUR_COPIED } from '../src/occluders.ts';
import { readParts } from '../src/parts.ts';
import {
  PLATE_GRAPH_IDS,
  PLATE_MASK_FILE,
  PLATE_OUTPUT_FILE,
  PLATE_RECEIPT_FILE,
  PLATE_RECEIPT_SPEC,
  type PlateReceipt,
  receiptPath,
  receiptText,
  sha256,
} from '../src/plate.ts';
import { encodePngBytes, readPng } from '../src/raster/png.ts';
import { newRaster, type Raster } from '../src/raster/types.ts';
import { SIDE } from '../fixtures/occluder_chain.ts';

export type Say = (name: string, pass: boolean, detail: string) => void;

export function refusal(run: () => unknown): PartsError | null {
  try { run(); return null; } catch (error) {
    if (error instanceof PartsError) return error;
    throw error;
  }
}

export const declaration = (sha: string, extra: Record<string, unknown> = {}): Record<string, unknown> =>
  ({ image: 'occluder.png', sha256: sha, under: ['behind'], rgb_within: 20, ...extra });

/** Write a valid `rig-parts-plate-receipt/1` occluder plate directory on disk so unit controls need no ComfyUI box. */
export function writeSyntheticOccluderPlate(
  plateDir: string,
  opts: { paintingFile: string; occluderFile: string; plateBytes?: Uint8Array },
): { plateBytes: Uint8Array; plateSha: string; maskSha: string; receiptSha: string; paintingSha: string; occluderSha: string } {
  mkdirSync(plateDir, { recursive: true });
  const maskRaster = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let i = 0; i < SIDE * SIDE; i++) { maskRaster[i * 4 + 3] = 255; }
  const maskBytes = encodePngBytes({ width: SIDE, height: SIDE, data: maskRaster });
  const plateBytes = opts.plateBytes ?? maskBytes;
  writeFileSync(join(plateDir, PLATE_MASK_FILE), maskBytes);
  writeFileSync(join(plateDir, PLATE_OUTPUT_FILE), plateBytes);
  const maskSha = sha256(maskBytes);
  const plateSha = sha256(plateBytes);
  const paintingSha = sha256(new Uint8Array(readFileSync(opts.paintingFile)));
  const occluderSha = sha256(new Uint8Array(readFileSync(opts.occluderFile)));
  const receipt: PlateReceipt = {
    spec: PLATE_RECEIPT_SPEC,
    mode: 'occluder',
    painting: { path: receiptPath(plateDir, opts.paintingFile), sha256: paintingSha },
    occluder: { path: receiptPath(plateDir, opts.occluderFile), sha256: occluderSha },
    mask: { source: 'occluder', from: receiptPath(plateDir, opts.occluderFile), path: PLATE_MASK_FILE, sha256: maskSha },
    model: { name: 'synthetic.safetensors', checkpoint_sha256: 'a'.repeat(64), checkpoint_sha256_from: 'declared' },
    params: { grow: 6, holes: true },
    graph: PLATE_GRAPH_IDS.core,
    gpu: 'synthetic',
    output: { path: PLATE_OUTPUT_FILE, sha256: plateSha },
  };
  const receiptBytes = new Uint8Array(Buffer.from(receiptText(receipt), 'utf8'));
  writeFileSync(join(plateDir, PLATE_RECEIPT_FILE), receiptBytes);
  return { plateBytes, plateSha, maskSha, receiptSha: sha256(receiptBytes), paintingSha, occluderSha };
}

export function stage(
  home: string,
  full: string,
  cfg: Record<string, unknown>,
  out: string,
  head: string | null = null,
): { lines: string[]; error: PartsError | null } {
  writeFileSync(join(home, 'config.json'), JSON.stringify(cfg));
  const lines: string[] = [];
  const error = refusal(() => assembleStage(
    { config: join(home, 'config.json'), source: join(home, 'painting.png'), full, head, project: 'visible' },
    { partsJson: join(home, out, 'parts.json'), partsDir: join(home, out, 'parts'), recomposite: join(home, out, 'recomposite.png'), errorMap: join(home, out, 'error.png') },
    (l) => lines.push(l),
  ));
  return { lines, error };
}

export const copied = (lines: readonly string[]): string[] => lines.filter((l) => l.includes(OCCLUDER_COLOUR_COPIED));

export const isInside = (box: readonly number[], x: number, y: number): boolean => x >= box[0] && x < box[2] && y >= box[1] && y < box[3];

export const DEFAULT_TAKE = [{ run: 'full', run_dir: 'orig', st_input: 'painting.png', tags: ['objects'] }];
export const DEFAULT_REQ_HIDDEN = [{ part: 'behind', occluder: 'front' }];

export function placeCropOnCanvas(crop: Raster, x: number, y: number): Raster {
  const canvas = newRaster(SIDE, SIDE);
  if (crop.width <= 0 || crop.height <= 0 || !Number.isFinite(x) || !Number.isFinite(y)) return canvas;
  const left = Math.max(0, -x);
  const right = Math.min(crop.width, SIDE - x);
  const rowBytes = (right - left) * 4;
  if (rowBytes <= 0) return canvas;
  const top = Math.max(0, -y);
  const bottom = Math.min(crop.height, SIDE - y);
  for (let row = top; row < bottom; row++) {
    const src = (row * crop.width + left) * 4;
    const dst = ((row + y) * SIDE + (left + x)) * 4;
    canvas.data.set(crop.data.subarray(src, src + rowBytes), dst);
  }
  return canvas;
}

export function placePartAt(home: string, outDir: string, partName: string, dx = 0, dy = 0): Raster | null {
  const pJsonPath = join(home, outDir, 'parts.json');
  const pPngPath = join(home, outDir, 'parts', `${partName}.png`);
  if (!existsSync(pJsonPath) || !existsSync(pPngPath)) return null;
  const pf = readParts(pJsonPath);
  const meta = pf.parts.find((pt) => pt.name === partName);
  if (!meta) return null;
  return placeCropOnCanvas(readPng(pPngPath), meta.x + dx, meta.y + dy);
}
