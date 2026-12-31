import { type ClothRecipe, type ClothTarget } from './cloth.ts';
import { PartsError } from './errors.ts';
import type { DraftContext } from './propose-basis.ts';

/** Direct callers can supply a PartSet without passing through the manifest reader.
 * Check before walking pixel columns: beyond the safe integer range x++ can stall. */
export function checkDraftBoxes({ recs, W, H }: DraftContext['P']): void {
  for (const { name, x, y, w, h } of recs) {
    if (![x, y, w, h].every(Number.isSafeInteger) || x < 0 || y < 0 || w < 1 || h < 1 || x + w > W || y + h > H) {
      throw new PartsError([{
        code: 'PARTS_BOX_INSIDE_RIG', object: `part "${name}"`,
        detail: `box ${x},${y} ${w}x${h}; a non-empty box inside the ${W}x${H} rig is required`,
      }]);
    }
  }
}

/** Check the values iterated by the cloth passes when propose receives an in-memory recipe. */
export function checkDraftRecipe(tag: ClothTarget, recipe: ClothRecipe | null): void {
  if (recipe === null) return;
  const path = `config.cloth.${JSON.stringify(tag)}`;
  const fail = (field: string, detail: string, code = 'CONFIG_FIELD_TYPE'): never => {
    throw new PartsError([{ code, object: path + field, detail }]);
  };
  if (typeof recipe !== 'object' || Array.isArray(recipe)) fail('', `is ${typeof recipe}; a cloth recipe object is required`);
  for (const key of ['links', 'chains'] as const) {
    const n = recipe[key];
    if (key === 'chains' && tag === 'back hair' && n === undefined) continue;
    if (!Object.hasOwn(recipe, key) || !Number.isSafeInteger(n) || (n ?? 0) < 1) {
      fail(`.${key}`, `found ${n}; an own positive integer is required`);
    }
  }
  for (const key of ['wind', 'gravity'] as const) {
    const pair = recipe[key];
    if (!Object.hasOwn(recipe, key) || !Array.isArray(pair) || pair.length !== 2) {
      fail(`.${key}`, `found ${String(pair)}; an own [root, tip] pair is required`);
    }
    for (const i of [0, 1]) {
      if (!Object.hasOwn(pair, i) || !Number.isFinite(pair[i]) || pair[i] < 0) {
        fail(`.${key}[${i}]`, `found ${pair[i]}; an own finite response at or above 0 is required`);
      }
    }
  }
  if (recipe.part !== undefined && recipe.parts !== undefined) {
    fail('.parts', 'is declared beside part; declare either parts or part, not both', 'CONFIG_CLOTH_PARTS_UNIQUE');
  }
  for (const key of ['part', 'parts'] as const) {
    const value = recipe[key];
    if (value === undefined) continue;
    if (!Object.hasOwn(recipe, key)) fail(`.${key}`, 'is inherited; declare the part names on this recipe');
    if (key === 'part' && typeof value === 'string' && value.length > 0) continue;
    if (!Array.isArray(value) || value.length === 0) return fail(`.${key}`, `found ${String(value)}; a non-empty list of part names is required`);
    const seen = new Set<string>();
    for (let i = 0; i < value.length; i++) {
      const name = value[i];
      if (!Object.hasOwn(value, i) || typeof name !== 'string' || name.length === 0) {
        fail(`.${key}[${i}]`, `found ${String(name)}; a part name is required`);
      }
      if (seen.has(name)) fail(`.${key}[${i}]`, `repeats "${name}"; name each part once from root to tip`, 'CONFIG_CLOTH_PARTS_UNIQUE');
      seen.add(name);
    }
  }
}
