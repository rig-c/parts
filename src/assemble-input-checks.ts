/** Validate direct stage inputs that have bypassed the config and PNG readers. */
import type { AssembleInput } from './assemble-readings.ts';
import { partNameOk } from './config-check.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import type { Raster } from './raster/types.ts';

export function checkAssemblePlan(plan: AssembleInput['plan']): void {
  const at = 'assemble.plan';
  if (!Array.isArray(plan)) {
    throw new PartsError([{ code: 'CONFIG_FIELD_TYPE', object: at, detail: 'an array of [part name, "full" | "head", tag] rows is required' }]);
  }
  const problems: Problem[] = [];
  for (let i = 0; i < plan.length; i++) {
    const row: unknown = Object.hasOwn(plan, i) ? plan[i] : undefined;
    const object = `${at}[${i}]`;
    if (!Array.isArray(row) || row.length !== 3 || ![0, 1, 2].every(k => Object.hasOwn(row, k))) {
      problems.push({ code: 'CONFIG_FIELD_TYPE', object, detail: 'an own row of three own entries [part name, "full" | "head", tag] is required' });
      continue;
    }
    const [name, run, tag] = row as [unknown, unknown, unknown];
    if (typeof name !== 'string' || !partNameOk(name) || name.includes('\0') || !name.isWellFormed()) {
      problems.push({ code: 'CONFIG_PART_NAME', object, detail: `got ${typeof name === 'string' ? JSON.stringify(name) : typeof name}; a non-empty Unicode part filename without a slash, leading dot or NUL is required` });
    }
    if (run !== 'full' && run !== 'head') {
      problems.push({ code: 'CONFIG_FIELD_TYPE', object: `${object} run`, detail: `got ${typeof run === 'string' ? JSON.stringify(run) : typeof run}; "full" or "head" is required` });
    }
    if (typeof tag !== 'string' || tag.length === 0) {
      problems.push({ code: 'CONFIG_FIELD_TYPE', object: `${object} tag`, detail: 'a non-empty layer tag is required' });
    }
  }
  refuseIfAny(problems);
}

function hasRgbaGrid(image: Raster | null | undefined): boolean {
  if (image == null) return false;
  const { width, height, data } = image;
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1) return false;
  const bytes = width * height * 4;
  return Number.isSafeInteger(bytes) && data instanceof Uint8ClampedArray && data.length === bytes;
}

export function checkAssembleSource(source: Raster | null | undefined): void {
  if (hasRgbaGrid(source)) return;
  const found = source == null ? 'absent' : `${source.width}x${source.height} with ${source.data?.length ?? 'no'} RGBA bytes`;
  throw new PartsError([{
    code: 'ASSEMBLE_RIG_SIZE', object: 'assemble.source',
    detail: `is ${found}; a positive integer grid with exactly four clamped RGBA bytes per pixel is required`,
  }]);
}

export function checkDecodedOccluders(decoded: AssembleInput['occluders'], source: Raster): void {
  if (decoded === undefined) return;
  const at = 'assemble.occluders';
  if (!Array.isArray(decoded)) {
    throw new PartsError([{ code: 'CONFIG_FIELD_TYPE', object: at, detail: 'an array of declarations with their decoded RGBA images is required' }]);
  }
  const problems: Problem[] = [];
  for (let i = 0; i < decoded.length; i++) {
    const entry: NonNullable<AssembleInput['occluders']>[number] | undefined = decoded[i];
    const object = `${at}[${i}]`;
    if (!Object.hasOwn(decoded, i) || entry == null || typeof entry !== 'object' ||
        !Object.hasOwn(entry, 'declaration') || entry.declaration == null || typeof entry.declaration !== 'object') {
      problems.push({ code: 'CONFIG_FIELD_TYPE', object, detail: 'an own entry with its occluder declaration and decoded image is required' });
      continue;
    }
    const { image, declaration } = entry;
    if (!Object.hasOwn(entry, 'image') || !hasRgbaGrid(image) || image.width !== source.width || image.height !== source.height) {
      const found = image == null ? 'absent' : `${image.width}x${image.height} with ${image.data?.length ?? 'no'} RGBA bytes`;
      problems.push({
        code: 'ASSEMBLE_OCCLUDER_GRID', object: `${object}.image`,
        detail: `is ${found}; an own decoded ${source.width}x${source.height} painting grid with four clamped RGBA bytes per pixel is required`,
      });
    }
    for (const key of ['grow', 'guard'] as const) {
      const radius = declaration[key];
      if (radius !== undefined && (!Object.hasOwn(declaration, key) || !Number.isInteger(radius) || radius < 0)) {
        problems.push({ code: 'CONFIG_FIELD_TYPE', object: `${object}.declaration.${key}`,
          detail: `got ${String(radius)}; an own non-negative integer radius in rig pixels is required` });
      }
    }
  }
  refuseIfAny(problems);
}
