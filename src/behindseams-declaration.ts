import type { Problem } from './errors.ts';

export const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const freeKey = (k: string, v: unknown): boolean => (k.startsWith('x-') && k.length > 2 && record(v)) || ((k === 'note' || k.endsWith('_note')) && typeof v === 'string');
export const keyOf = (a: string, b: string): string => JSON.stringify(a < b ? [a, b] : [b, a]);

/** Shape only. Missing T is a valid undeclared reading, never an invented default. */
export function behindSeamsProblems(value: unknown, at: string): Problem[] {
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => { problems.push({ code: 'REQUIREMENTS_FIELD', object, detail }); };
  const block = (v: unknown, where: string, pair: boolean): void => {
    if (!record(v)) { bad(where, `is ${JSON.stringify(v)}; requires a behind_seams record with an authored threshold and optional allowance/pair overrides`); return; }
    const fields = pair ? ['part', 'neighbour', 'threshold', 'allowance'] : ['threshold', 'allowance', 'pairs', 'turn'];
    for (const k of fields) if (k in v && !Object.hasOwn(v, k)) bad(`${where}.${k}`, 'is inherited; requires an own field on the declaration');
    for (const k of Object.keys(v)) if (!fields.includes(k) && !freeKey(k, v[k])) bad(`${where}.${k}`, 'is not a field this block reads (threshold, allowance, pairs, turn; pair entries name part and neighbour; note or *_note as a string; x-<name> as a record)');
    if (!pair && 'turn' in v && v.turn !== true) bad(`${where}.turn`, 'requires true to read the rig\'s declared turn range endpoints and corners; omit to retain setup/idle only; no ranges are supplied here');
    if ('threshold' in v && (typeof v.threshold !== 'number' || !Number.isInteger(v.threshold) || v.threshold < 0 || v.threshold > 255)) bad(`${where}.threshold`, `is ${JSON.stringify(v.threshold)}; requires an authored integer from 0 through 255; no threshold is derived from the art`);
    if ('allowance' in v && (typeof v.allowance !== 'number' || !Number.isSafeInteger(v.allowance) || v.allowance < 0)) bad(`${where}.allowance`, `is ${JSON.stringify(v.allowance)}; requires a nonnegative safe integer count of seam cells`);
    if (pair) {
      for (const name of ['part', 'neighbour']) if (typeof v[name] !== 'string' || (v[name] as string).trim().length === 0) bad(`${where}.${name}`, 'requires a nonempty named member of a selected motion seam pair');
      if (typeof v.part === 'string' && v.part === v.neighbour) bad(where, `names the same part ${JSON.stringify(v.part)} twice; two different members are required`);
    }
  };
  block(value, at, false);
  if (record(value) && 'pairs' in value) {
    if (!Array.isArray(value.pairs)) bad(`${at}.pairs`, 'requires an array of {part, neighbour, threshold?, allowance?} overrides');
    else {
      const seen = new Set<string>();
      for (let i = 0; i < value.pairs.length; i++) {
        if (!Object.hasOwn(value.pairs, i)) { bad(`${at}.pairs[${i}]`, 'requires an own pair entry at this index'); continue; }
        const p: unknown = value.pairs[i];
        block(p, `${at}.pairs[${i}]`, true);
        if (record(p) && typeof p.part === 'string' && typeof p.neighbour === 'string') {
          const key = keyOf(p.part, p.neighbour);
          if (seen.has(key)) bad(`${at}.pairs[${i}]`, `duplicates pair ${JSON.stringify(p.part + '|' + p.neighbour)}; reversed members name the same pair`);
          seen.add(key);
        }
      }
    }
  }
  return problems;
}
