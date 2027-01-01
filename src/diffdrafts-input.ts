import type { Problem } from './errors.ts';
import type { DiffDraftSideInput } from './diffdrafts-contract.ts';
import type { Raster } from './raster/types.ts';

export function hasOwnFields(value: unknown, keys: readonly string[]): boolean {
  return typeof value === 'object' && value !== null && keys.every(key => Object.hasOwn(value, key));
}

export function rasterMatches(image: Raster, width: number, height: number): boolean {
  const length = width * height * 4;
  return hasOwnFields(image, ['width', 'height', 'data']) && image.width === width && image.height === height &&
    Number.isSafeInteger(length) && image.data instanceof Uint8ClampedArray && image.data.length === length;
}

export function validRigSize(size: readonly [number, number]): boolean {
  return Array.isArray(size) && size.length === 2 && Object.hasOwn(size, 0) && Object.hasOwn(size, 1) &&
    size.every(d => Number.isSafeInteger(d) && d > 0);
}

function validHash(hash: string): boolean {
  return typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash);
}

export function validateSideInput(side: DiffDraftSideInput, label: 'left' | 'right', problems: Problem[]): void {
  const fail = (object: string, detail: string): void => { problems.push({ code: 'DIFF_DRAFTS_INPUT', object, detail }); };
  if (!hasOwnFields(side, ['rigSize', 'partsSha256', 'compositeSha256', 'parts', 'recomposite'])) {
    fail(label, 'a side with own rigSize, partsSha256, compositeSha256, parts and recomposite is required');
    return;
  }
  if (!validRigSize(side.rigSize)) {
    fail(`${label}.rig_size`, 'an own pair of positive safe integer canvas dimensions [width, height] is required');
    return;
  }
  const [W, H] = side.rigSize;
  if (!validHash(side.partsSha256)) {
    fail(`${label}.parts_sha256`, `is ${JSON.stringify(side.partsSha256)}; 64 lowercase hex characters are required`);
  }
  if (!validHash(side.compositeSha256)) {
    fail(`${label}.composite_sha256`, `is ${JSON.stringify(side.compositeSha256)}; 64 lowercase hex characters are required`);
  }
  if (!rasterMatches(side.recomposite, W, H)) {
    fail(`${label} recomposite_rig.png`, `a ${W}x${H} RGBA raster matching rig_size is required`);
  }
  if (!Array.isArray(side.parts)) {
    fail(`${label}.parts`, 'an array of part entries is required');
    return;
  }
  const seen = new Set<string>();
  for (let i = 0; i < side.parts.length; i++) {
    const object = `${label}.parts[${i}]`;
    if (!Object.hasOwn(side.parts, i)) {
      fail(object, 'an own part entry is required');
      continue;
    }
    const entry = side.parts[i];
    if (!hasOwnFields(entry, ['record', 'sha256', 'image']) || !hasOwnFields(entry.record, ['name', 'x', 'y', 'w', 'h'])) {
      fail(object, 'a part entry with own record (name, x, y, w, h), sha256 and image is required');
      continue;
    }
    const p = entry.record;
    const dup = seen.has(p.name);
    if (
      typeof p.name !== 'string' || p.name === '' || dup || !validHash(entry.sha256) ||
      ![p.x, p.y, p.w, p.h].every(Number.isSafeInteger) ||
      p.x < 0 || p.y < 0 || p.w < 1 || p.h < 1 || p.x + p.w > W || p.y + p.h > H ||
      !rasterMatches(entry.image, p.w, p.h)
    ) {
      fail(`${label} part "${p.name}"`,
        `box ${p.x},${p.y} ${p.w}x${p.h}, sha256 ${JSON.stringify(entry.sha256)}, duplicate name ${dup}; ` +
        `a unique nonempty name, 64-hex sha256 and an in-canvas matching RGBA box on ${W}x${H} are required`);
    }
    seen.add(p.name);
  }
}
