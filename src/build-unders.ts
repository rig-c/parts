import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { underBox } from './assemble-cuts.ts';
import { sourceInRig } from './assemble-layers.ts';
import { boxOf } from './assemble-limbs-caps.ts';
import type { Cut } from './config.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import type { OccluderPlateRecord } from './parts.ts';
import type { PlateReceipt } from './plate.ts';
import { readPng } from './raster/png.ts';
import type { Raster } from './raster/types.ts';

/** Preserve cut order, including empty slots, when binding plate receipts to their masks. */
export function readCutUnders(
  { PLATE_RECEIPT_FILE, verifyPlateReceipt }: Pick<typeof import('./plate.ts'), 'PLATE_RECEIPT_FILE' | 'verifyPlateReceipt'>,
  configPath: string,
  cuts: readonly Cut[],
  options?: { sourcePath?: string; rigSize?: readonly [number, number]; cutsAt?: string; platesOut?: Array<OccluderPlateRecord | null> },
): Array<Raster | null> {
  const problems: Problem[] = [];
  const base = dirname(resolve(configPath));
  const cutsAt = options?.cutsAt ?? 'config.assemble.cuts';
  const sourceSha = options?.sourcePath !== undefined && existsSync(options.sourcePath) && statSync(options.sourcePath).isFile()
    ? createHash('sha256').update(readFileSync(options.sourcePath)).digest('hex')
    : null;
  if (!Array.isArray(cuts)) throw new PartsError([{ code: 'ASSEMBLE_UNDER_INPUT', object: cutsAt, detail: 'expected an array of cuts' }]);
  const out = Array.from({ length: cuts.length }, (_, i): Raster | null => {
    const q: Cut | undefined = Object.hasOwn(cuts, i) ? cuts[i] : undefined;
    options?.platesOut?.push(null);
    if (typeof q !== 'object' || q === null || Array.isArray(q)) {
      problems.push({ code: 'ASSEMBLE_UNDER_INPUT', object: `${cutsAt}[${i}]`, detail: 'missing or malformed cut; each index must hold its own cut object' });
      return null;
    }
    if (!Object.hasOwn(q, 'under') && 'under' in q) {
      problems.push({ code: 'ASSEMBLE_UNDER_INPUT', object: `${cutsAt}[${i}].under`, detail: 'inherited value; declare the under on this cut or omit it' });
      return null;
    }
    if (q.under === undefined) return null;
    const object = `${cutsAt}[${i}].under` + (typeof q.into === 'string' ? ` (part "${q.into}")` : '');
    const path = typeof q.under === 'object' && q.under !== null && !Array.isArray(q.under) && Object.hasOwn(q.under, 'plate')
      ? q.under.plate : q.under;
    if (typeof path !== 'string' || !path || path.includes('\0')) {
      problems.push({ code: 'ASSEMBLE_UNDER_INPUT', object, detail: `found ${path === null ? 'null' : typeof path}; a nonempty PNG path or an object with its own plate directory path is required, without NUL bytes` });
      return null;
    }
    if (typeof q.under === 'object') {
      const plateRel = path;
      const plateDir = resolve(base, plateRel);
      const receiptFile = join(plateDir, PLATE_RECEIPT_FILE);
      if (!existsSync(receiptFile) || !statSync(receiptFile).isFile()) {
        problems.push({
          code: 'CONFIG_FILE_PRESENT',
          object,
          detail: `names ${plateRel} (${plateDir}), which holds no ${PLATE_RECEIPT_FILE}; a comfy plate --mode occluder output directory relative to the config's directory is required`,
        });
        return null;
      }
      const receiptProblems = verifyPlateReceipt(receiptFile);
      if (receiptProblems.length > 0) {
        problems.push(...receiptProblems);
        return null;
      }
      const receiptBytes = readFileSync(receiptFile);
      const receipt = JSON.parse(receiptBytes.toString('utf8')) as PlateReceipt;
      if (receipt.mode !== 'occluder' || receipt.occluder === undefined) {
        problems.push({
          code: 'PLATE_RECEIPT_KEYS',
          object: `${cutsAt}[${i}].under.plate`,
          detail: `names ${receiptFile} with mode ${JSON.stringify(receipt.mode)}; an occluder plate receipt (mode "occluder") is required for ${object}`,
        });
        return null;
      }
      if (sourceSha !== null && receipt.painting.sha256 !== sourceSha) {
        problems.push({
          code: 'ASSEMBLE_UNDER_PLATE_PAINTING',
          object,
          detail: `cut ${i} ("${q.into}") receipt ${receiptFile} records painting.sha256 ${receipt.painting.sha256}, while --source (${options?.sourcePath}) is ${sourceSha}; re-run rig-parts assemble --emit-fill-masks then rig-parts comfy plate --mode occluder`,
        });
        return null;
      }
      const platePng = readPng(resolve(plateDir, receipt.output.path));
      const [W, H] = options?.rigSize ?? [platePng.width, platePng.height];
      const rigPlate = sourceInRig(platePng, W, H);
      const box = underBox(q.polygon);
      const record: OccluderPlateRecord = {
        receipt: `${plateRel.replace(/\\/g, '/').replace(/\/+$/, '')}/${PLATE_RECEIPT_FILE}`,
        receipt_sha256: createHash('sha256').update(receiptBytes).digest('hex'),
        occluder_sha256: receipt.occluder.sha256,
        painting_sha256: receipt.painting.sha256,
        output_sha256: receipt.output.sha256,
        mask_sha256: receipt.mask.sha256,
      };
      if (options?.platesOut !== undefined) options.platesOut[i] = record;
      return boxOf(rigPlate, box.x0, box.y0, box.w, box.h);
    }
    const file = resolve(base, path);
    if (!existsSync(file) || !statSync(file).isFile()) {
      problems.push({ code: 'ASSEMBLE_UNDER_PRESENT', object, detail: `names ${file}, which is no such file; a PNG of what lies under the piece, its path relative to the config's directory, is required` });
      return null;
    }
    try {
      return readPng(file);
    } catch (err) {
      problems.push({ code: 'ASSEMBLE_UNDER_DECODES', object, detail: `${file}: ${(err as Error).message.split('\n')[0]}; a PNG is required` });
      return null;
    }
  });
  refuseIfAny(problems);
  return out;
}
