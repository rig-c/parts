// Field primitives for the legacy JSON document and the signed in-memory act.
export type Vec = [number, number];
export type MeshEditOp =
  | { op: 'move'; v: number; from: Vec; to: Vec }
  | { op: 'add'; at: Vec; onEdge?: [number, number] }
  | { op: 'remove'; v: number }
  | { op: 'edge'; a: number; b: number }
  | { op: 'unedge'; a: number; b: number };

export type Json = Record<string, unknown>;
export const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const isVec = (v: unknown): v is Vec => Array.isArray(v) && v.length === 2 &&
  Object.hasOwn(v, 0) && Object.hasOwn(v, 1) && isNumber(v[0]) && isNumber(v[1]);
export const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
export const isActId = (v: unknown): v is number => isId(v) && !Object.is(v, -0);

export function ownField(value: Json, key: string): unknown {
  return Object.hasOwn(value, key) ? value[key] : undefined;
}

function ownData(value: object, key: PropertyKey): boolean {
  const desc = Object.getOwnPropertyDescriptor(value, key);
  return desc !== undefined && desc.enumerable === true && Object.hasOwn(desc, 'value');
}

export function isActRecord(value: unknown): value is Json {
  if (!isRecord(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return (proto === null || proto === Object.prototype) &&
    Reflect.ownKeys(value).every(key => typeof key === 'string' && ownData(value, key));
}

export function isActArray(value: unknown): value is unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || Reflect.ownKeys(value).length !== value.length + 1) return false;
  for (let i = 0; i < value.length; i++) if (!ownData(value, i)) return false;
  return true;
}

export function hasFields(value: Json, required: readonly string[]): boolean {
  return Object.keys(value).length === required.length && required.every(k => Object.hasOwn(value, k));
}

export const isActVec = (v: unknown): v is Vec => isActArray(v) && isVec(v) && !v.some(n => Object.is(n, -0));
export const isRoundedActVec = (v: Vec): boolean => v.every(n => Number(n.toFixed(2)) === n);
