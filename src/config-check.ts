import type { Problem } from './errors.ts';
import type { Point } from './config-model.ts';

/** Keys from the private reference era, each with what replaces it. */
const RETIRED: Record<string, Record<string, string>> = {
  generation: {
    character_file:
      'pointed at a character file outside this tree; write its values inline instead — generation.checkpoint, generation.loras, generation.trigger, generation.identity and generation.sampler',
    art_job: 'named a job record outside this tree; put the costume words themselves in generation.costume and where they came from in generation.costume_note',
    identity_override: 'overrode the character file\'s identity; with the values inline, write the identity you want in generation.identity',
    lora_strength: 'overrode every LoRA\'s strength; with the values inline, set generation.loras[i].strength on each',
    seed0: 'recorded where a seed search started; the chosen seed is generation.seed, and the search belongs in generation.seed_note, or as a structured record in generation.x-seeds_tried',
    seeds_tried: 'recorded the seeds a search tried; the chosen seed is generation.seed, and the search belongs in generation.seed_note, or as a structured record in generation.x-seeds_tried',
  },
};

/**
 * A project's own record: a key beginning `x-` with at least one character
 * after it, holding any JSON value, read by nothing. `X-`, `x_` and a bare
 * `x-` are not record names, so a typo of one is still refused by name.
 */
export function isRecordKey(key: string): boolean {
  return key.length > 2 && key.startsWith('x-');
}

/** What every refusal of a key the schema does not know adds after its own sentence: the two doors. */
export const DOORS = 'a project\'s own record goes under a key beginning "x-" (any JSON, read by nothing), a remark under note or <name>_note (a string)';

export type Json = unknown;

export class Check {
  readonly problems: Problem[] = [];

  fail(code: string, object: string, detail: string): void {
    this.problems.push({ code, object, detail });
  }

  /** An object with exactly these keys (plus records and annotations); returns it, or null after refusing. */
  object(path: string, v: Json, required: readonly string[], optional: readonly string[]): Record<string, Json> | null {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      this.fail('CONFIG_FIELD_TYPE', path, `is ${show(v)}; an object is required`);
      return null;
    }
    const o = v as Record<string, Json>;
    const section = path.replace(/^config\.?/, '');
    for (const key of Object.keys(o)) {
      if (required.includes(key) || optional.includes(key)) continue;
      if (isRecordKey(key)) continue;
      if (key === 'note' || key.endsWith('_note')) {
        if (typeof o[key] !== 'string') {
          this.fail('CONFIG_FIELD_TYPE', `${path}.${key}`, `is ${show(o[key])}; an annotation is a string — a structured record goes under a key beginning "x-" (any JSON, read by nothing)`);
        }
        continue;
      }
      const retired = Object.hasOwn(RETIRED, section) && Object.hasOwn(RETIRED[section], key) ? RETIRED[section][key] : undefined;
      if (retired !== undefined) this.fail('CONFIG_KEY_RETIRED', `${path}.${key}`, retired);
      else this.fail('CONFIG_KEY_KNOWN', `${path}.${key}`, `is not a field here; known: ${[...required, ...optional].join(', ')} — ${DOORS}`);
    }
    for (const key of required) if (!Object.hasOwn(o, key)) this.fail('CONFIG_FIELD_PRESENT', `${path}.${key}`, 'is absent and required');
    // Downstream validators use the in operator. An inherited option would
    // otherwise be consumed even though it disappears on a JSON round trip.
    for (const key of optional) {
      if (key in o && !Object.hasOwn(o, key)) this.fail('CONFIG_FIELD_PRESENT', `${path}.${key}`, 'is inherited; declare it on this object or omit it');
    }
    return o;
  }

  string(path: string, v: Json, nonEmpty = true): v is string {
    if (typeof v === 'string' && (!nonEmpty || v !== '')) return true;
    this.fail('CONFIG_FIELD_TYPE', path, `is ${show(v)}; ${nonEmpty ? 'a non-empty string' : 'a string'} is required`);
    return false;
  }

  number(path: string, v: Json, rule: 'any' | 'positive' | 'non-negative' | 'unit' = 'any'): v is number {
    const ok =
      typeof v === 'number' &&
      Number.isFinite(v) &&
      (rule === 'any' || (rule === 'positive' ? v > 0 : rule === 'non-negative' ? v >= 0 : v >= 0 && v <= 1));
    if (!ok) {
      const need = { any: 'a finite number', positive: 'a number above 0', 'non-negative': 'a number at or above 0', unit: 'a number in [0, 1]' }[rule];
      this.fail('CONFIG_FIELD_TYPE', path, `is ${show(v)}; ${need} is required`);
    }
    return ok;
  }

  int(path: string, v: Json, min: number): v is number {
    if (typeof v === 'number' && Number.isInteger(v) && v >= min) return true;
    this.fail('CONFIG_FIELD_TYPE', path, `is ${show(v)}; an integer at or above ${min} is required`);
    return false;
  }

  point(path: string, v: Json): v is Point {
    if (Array.isArray(v) && v.length === 2 && Object.hasOwn(v, 0) && Object.hasOwn(v, 1) && v.every((n) => typeof n === 'number' && Number.isFinite(n))) return true;
    this.fail('CONFIG_FIELD_TYPE', path, `is ${show(v)}; a point [x, y] in rig pixels is required`);
    return false;
  }

  array(path: string, v: Json, nonEmpty: boolean): v is Json[] {
    if (Array.isArray(v) && (!nonEmpty || v.length > 0)) return true;
    this.fail('CONFIG_FIELD_TYPE', path, `is ${show(v)}; ${nonEmpty ? 'a non-empty array' : 'an array'} is required`);
    return false;
  }
}

export function show(v: Json): string {
  if (v === undefined) return 'absent';
  const s = JSON.stringify(v);
  return s.length > 80 ? `${s.slice(0, 77)}...` : s;
}

/** A part name becomes a file name (`parts/<name>.png`) and a Spine slot name, so it may not be a path. */
export function partNameOk(name: string): boolean {
  return name !== '' && !name.startsWith('.') && !/[\\/]/.test(name);
}

export function isPlainObject(v: Json): v is Record<string, Json> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Array.forEach skips holes and can read inherited entries. Neither is a declared list entry. */
export function eachDeclared(c: Check, path: string, list: Json[], visit: (entry: Json, index: number) => void): void {
  for (let i = 0; i < list.length; i++) {
    if (!Object.hasOwn(list, i)) {
      c.fail('CONFIG_FIELD_PRESENT', `${path}[${i}]`, 'is absent and required');
      continue;
    }
    visit(list[i], i);
  }
}
