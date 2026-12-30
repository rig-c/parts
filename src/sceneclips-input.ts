import { PartsError } from './errors.ts';

/** Core reads fields directly, while take maps enumerate own names. Require
 * the same JSON containers for both so a prototype cannot supply or hide a take. */
export function checkSceneFields(raw: unknown, object: string): void {
  const seen = new Set<object>();
  function visit(value: unknown, path: string): void {
    if (value === null || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    const proto = Object.getPrototypeOf(value);
    if (proto !== null && proto !== (Array.isArray(value) ? Array.prototype : Object.prototype)) {
      throw new PartsError([{ code: 'SCENE_FIELD_TYPE', object: path,
        detail: 'has a custom prototype. Declare scene fields as own properties on JSON objects and arrays' }]);
    }
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) {
        const item: unknown = value[i];
        if (typeof item === 'object') visit(item, `${path}[${i}]`);
      }
    } else {
      for (const [key, item] of Object.entries(value)) visit(item, `${path}[${JSON.stringify(key)}]`);
    }
  }
  visit(raw, object);
}
