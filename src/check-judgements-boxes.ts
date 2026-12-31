import { foldName, type Problem } from './errors.ts';
import type { PartsFile } from './parts.ts';

/** Direct callers can supply in-memory manifests. Check the names and crop
 * boxes before prefixing them or mapping a selected drawing to world bands. */
export function partBoxProblems(file: PartsFile, object: string): Problem[] {
  const problems: Problem[] = [];
  const fail = (at: string, detail: string): void => {
    problems.push({ code: 'PARTS_FIELD_TYPE', object: at, detail });
  };
  if (!Object.hasOwn(file, 'parts') || !Array.isArray(file.parts)) {
    fail(object, 'parts is absent or not an array of part records');
    return problems;
  }
  const size = file.rig_size;
  if (!Object.hasOwn(file, 'rig_size') || !Array.isArray(size) || size.length !== 2 ||
      ![0, 1].every(i => Object.hasOwn(size, i) && Number.isInteger(size[i]) && size[i] > 0)) {
    fail(object, 'rig_size requires a positive integer width and height');
    return problems;
  }
  const seen = new Map<string, number>();
  for (let i = 0; i < file.parts.length; i++) {
    const at = `${object} parts[${i}]`;
    const p = file.parts[i];
    if (!Object.hasOwn(file.parts, i) || p === null || typeof p !== 'object' || Array.isArray(p)) {
      fail(at, 'missing or malformed entry; a part record is required');
      continue;
    }
    if (!Object.hasOwn(p, 'name') || typeof p.name !== 'string' || p.name === '') {
      fail(at, 'an own non-empty string name is required');
    } else {
      const key = foldName(p.name);
      const previous = seen.get(key);
      if (previous === undefined) seen.set(key, i);
      else problems.push({ code: 'PARTS_NAME_UNIQUE', object: at, detail: `"${p.name}" duplicates parts[${previous}]; names must be unique` });
    }
    const bad = (['x', 'y', 'w', 'h'] as const).find(k => !Object.hasOwn(p, k) || !Number.isInteger(p[k]) || p[k] < 0);
    if (bad !== undefined) {
      fail(at, `${bad} is ${Object.hasOwn(p, bad) ? String(p[bad]) : 'absent'}; a non-negative integer is required`);
    } else if (p.w === 0 || p.h === 0 || p.x + p.w > size[0] || p.y + p.h > size[1]) {
      problems.push({ code: 'PARTS_BOX_INSIDE_RIG', object: at,
        detail: `box ${p.x},${p.y} ${p.w}x${p.h}; a non-empty box inside the ${size.join('x')} rig is required` });
    }
  }
  return problems;
}
