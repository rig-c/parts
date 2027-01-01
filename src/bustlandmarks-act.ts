import { createHash } from 'node:crypto';
import { SHA256_PATTERN } from './editreceipt.ts';
import type { Problem } from './errors.ts';

/** The chest-landmarks act schema this command reads; another act version is refused by name. */
export const BUST_LANDMARKS_ACT_SCHEMA = 'rig-review/act@9';
/** Issue #1539: the comment-only act schema, read for its one `chest-landmarks` carrier. */
export const BUST_LANDMARKS_COMMENT_ACT_SCHEMA = 'rig-review/act@10';
/** The two act schemas, as every refusal of the act names them. */
const ACCEPTED_ACTS = `${BUST_LANDMARKS_ACT_SCHEMA} or ${BUST_LANDMARKS_COMMENT_ACT_SCHEMA}`;
/** The act schemas a provenance record may name. */
export type ActSchema = typeof BUST_LANDMARKS_ACT_SCHEMA | typeof BUST_LANDMARKS_COMMENT_ACT_SCHEMA;
/** A model file as Review names one: a path and its sha256. */
export interface ModelFile { path: string; sha256: string }

/** The keys of a row's `edit.bust`: Parts' own `meshes.<part>.contour.bust` shorthand. */
const BUST_KEYS = ['apex_r', 'apex_l', 'cleavage', 'alpha', 'clearance', 'bone_r', 'bone_l', 'spacing'] as const;
export type Shape = { alpha: number; clearance: number; spacing: number; bone_r: string; bone_l: string };
export type Point = [number, number];

/** The landmarks file, in the key order `propose --bust-landmarks` documents. */
export interface BustLandmarksFile {
  apex_r: Point;
  apex_l: Point;
  cleavage?: Point;
}

export interface ChestRow {
  /** Where the act holds the rows: `value.chestLandmarks`, or `value.carriers[k].chestLandmarks` in a comment-only act. */
  base: string;
  index: number;
  slot: string;
  skin: string;
  attachment: string;
  hash: string;
  frame: { width: number; height: number };
  landmarks: BustLandmarksFile;
  shape: Partial<Shape>;
  sha256: string;
}

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A value as JSON, with a number JSON cannot hold (1e999 reads as Infinity) written as itself, never as null. */
export const show = (v: unknown): string => {
  const text = JSON.stringify(v, (_key, x: unknown) => typeof x === 'number' && !Number.isFinite(x) ? `\u0000${String(x)}\u0000` : x);
  return text === undefined ? 'absent' : text.replace(/"\\u0000(-?Infinity|NaN)\\u0000"/g, '$1');
};
/** True when a value holds a number that is not finite, anywhere inside it. */
const nonFinite = (v: unknown): boolean => typeof v === 'number' ? !Number.isFinite(v) : Array.isArray(v) && v.some(nonFinite);
/** The error code of a failed file operation, or UNKNOWN. */
export const errorCode = (error: unknown): string => isObject(error) && typeof error.code === 'string' ? error.code : 'UNKNOWN';
/** The rule the row digest is checked by: Review's request digest, a copy of its canonical JSON. */
const DIGEST_RULE = 'sha256 (lowercase hex) of JSON.stringify of the row\'s edit with object keys sorted recursively and array order kept';
/** Review's canonical JSON for the row digest: object keys sorted recursively by `Object.keys(v).sort()`, array order kept. */
const canonicalJson = (value: unknown): string => {
  const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted)
    : isObject(v) ? Object.fromEntries(Object.keys(v).sort().map(key => [key, sorted(v[key])])) : v;
  return JSON.stringify(sorted(value));
};
export const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
export const isPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && Object.hasOwn(v, 0) && Object.hasOwn(v, 1) && v.every(n => typeof n === 'number' && Number.isFinite(n));
export const isName = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && !v.includes('\0') && v.isWellFormed();

export const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Decode JSON without replacing damaged UTF-8 with another identifier. */
export function decodeBustJson(bytes: Uint8Array): unknown {
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { throw new SyntaxError('invalid UTF-8'); }
  return JSON.parse(text);
}

/** The scalar bounds that the config reader holds for contour.bust. */
export function bustShapeNumberRequirement(key: 'alpha' | 'clearance' | 'spacing', value: unknown): string | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'a finite number';
  if (key === 'alpha' && !(value > 0 && value < 1)) return 'a core ratio in (0, 1)';
  if (key === 'spacing' && value <= 0) return 'a number above 0';
  return undefined;
}

/** Read one `<base>[i]` row; every problem it has is pushed, and null returned when any is. */
function readRow(raw: unknown, index: number, problems: Problem[], base: string): ChestRow | null {
  const at = `${base}[${index}]`;
  const before = problems.length;
  const fail = (object: string, detail: string): void => { problems.push({ code: 'BUST_LANDMARKS_ROW', object, detail }); };
  if (!isObject(raw)) {
    fail(at, `is ${show(raw)}; an object with edit and sha256 is required`);
    return null;
  }
  const digest = raw.sha256;
  const edit = raw.edit;
  if (typeof digest !== 'string' || !SHA256_PATTERN.test(digest)) fail(`${at}.sha256`, `is ${show(digest)}; 64 lowercase hex digits are required`);
  else if (isObject(edit)) {
    const computed = sha256(canonicalJson(edit));
    if (computed !== digest) fail(`${at}.sha256`, `is "${digest}"; "${computed}" is required, the digest of this row's edit by ${DIGEST_RULE} (Review's request digest): the edit is not the one the digest names`);
  }
  if (!isObject(edit)) {
    fail(`${at}.edit`, `is ${show(edit)}; an object with slot, skin, attachment, basis, source and bust is required`);
    return null;
  }
  for (const key of ['slot', 'skin', 'attachment'] as const) {
    if (!isName(edit[key])) fail(`${at}.edit.${key}`, `is ${show(edit[key])}; a non-empty name is required`);
  }
  if (edit.basis !== 'setup') fail(`${at}.edit.basis`, `is ${show(edit.basis)}; "setup" is required: the points are setup-pose rig px`);
  const source = edit.source;
  let frame: { width: number; height: number } | null = null;
  if (!isObject(source)) fail(`${at}.edit.source`, `is ${show(source)}; an object with hash and frame is required`);
  else {
    if (typeof source.hash !== 'string' || !SHA256_PATTERN.test(source.hash)) fail(`${at}.edit.source.hash`, `is ${show(source.hash)}; 64 lowercase hex digits are required`);
    const f = source.frame;
    if (!isObject(f) || !positive(f.width) || !positive(f.height)) fail(`${at}.edit.source.frame`, `is ${show(f)}; {width, height} in positive finite rig px is required`);
    else frame = { width: f.width, height: f.height };
  }
  const bust = edit.bust;
  const shape: Partial<Shape> = {};
  if (!isObject(bust)) fail(`${at}.edit.bust`, `is ${show(bust)}; an object with apex_r, apex_l and optional cleavage is required`);
  else {
    for (const key of Object.keys(bust)) {
      if (!(BUST_KEYS as readonly string[]).includes(key)) fail(`${at}.edit.bust.${key}`, `is unknown; contour.bust takes ${BUST_KEYS.join(', ')}`);
    }
    for (const key of ['apex_r', 'apex_l', 'cleavage'] as const) {
      if (key === 'cleavage' && !Object.hasOwn(bust, key)) continue;
      if (!isPoint(bust[key])) fail(`${at}.edit.bust.${key}`, `is ${show(bust[key])}${nonFinite(bust[key]) ? ', a coordinate that is not finite' : ''}; a finite [x, y] point in rig px is required`);
    }
    for (const key of ['alpha', 'clearance', 'spacing'] as const) {
      if (!Object.hasOwn(bust, key)) continue;
      const n = bust[key];
      const need = bustShapeNumberRequirement(key, n);
      if (need !== undefined) fail(`${at}.edit.bust.${key}`, `is ${show(n)}${nonFinite(n) ? ', not finite' : ''}; ${need} is required`);
      else shape[key] = n as number;
    }
    for (const key of ['bone_r', 'bone_l'] as const) {
      if (!Object.hasOwn(bust, key)) continue;
      const name = bust[key];
      if (!isName(name)) fail(`${at}.edit.bust.${key}`, `is ${show(name)}; a non-empty bone name is required`);
      else shape[key] = name;
    }
  }
  if (problems.length > before || !isObject(bust) || frame === null || !isObject(source)) return null;
  const landmarks: BustLandmarksFile = { apex_r: [...(bust.apex_r as Point)], apex_l: [...(bust.apex_l as Point)] };
  if (Object.hasOwn(bust, 'cleavage')) landmarks.cleavage = [...(bust.cleavage as Point)];
  return {
    base, index, slot: edit.slot as string, skin: edit.skin as string, attachment: edit.attachment as string,
    hash: source.hash as string, frame, landmarks, shape, sha256: digest as string,
  };
}

/** A `{path, sha256}` model file, or null when the value is not one. */
export const modelFile = (v: unknown): ModelFile | null =>
  isObject(v) && isName(v.path) && typeof v.sha256 === 'string' && SHA256_PATTERN.test(v.sha256) ? { path: v.path, sha256: v.sha256 } : null;

/** The act as read: its schema and id, the rows, and with a comment-only act the chest carrier's `file`. */
interface ReadAct { schema: ActSchema; actId: string; rows: ChestRow[]; carrierFile?: ModelFile }

/** Read the act's envelope and rows: every problem pushed, the rows that read returned. */
export function readAct(bytes: Buffer | string, path: string, problems: Problem[]): ReadAct | null {
  if (typeof bytes === 'string') {
    problems.push({ code: 'BUST_LANDMARKS_ACT', object: path, detail: `is not readable (${bytes}); a ${ACCEPTED_ACTS} JSON file is required` });
    return null;
  }
  let raw: unknown;
  try { raw = decodeBustJson(bytes); }
  catch (error) {
    problems.push({ code: 'BUST_LANDMARKS_ACT', object: path, detail: `does not parse as JSON (${error instanceof Error ? error.message : String(error)}); a ${ACCEPTED_ACTS} JSON file is required` });
    return null;
  }
  if (!isObject(raw)) {
    problems.push({ code: 'BUST_LANDMARKS_ACT', object: path, detail: `is ${show(raw)}; a ${ACCEPTED_ACTS} act object is required` });
    return null;
  }
  const before = problems.length;
  const schema = raw.schema;
  if (schema !== BUST_LANDMARKS_ACT_SCHEMA && schema !== BUST_LANDMARKS_COMMENT_ACT_SCHEMA) {
    problems.push({ code: 'BUST_LANDMARKS_ACT', object: `${path} schema`, detail: `is ${show(schema)}; "${BUST_LANDMARKS_ACT_SCHEMA}" (the chest-landmarks act) or "${BUST_LANDMARKS_COMMENT_ACT_SCHEMA}" (the comment-only act with a chest-landmarks carrier) is required` });
  }
  if (!isName(raw.actId)) problems.push({ code: 'BUST_LANDMARKS_ACT', object: `${path} actId`, detail: `is ${show(raw.actId)}; a non-empty act id is required` });
  const value = raw.value;
  let base = 'value.chestLandmarks';
  let list: unknown = isObject(value) ? value.chestLandmarks : undefined;
  let carrierFile: ModelFile | undefined;
  if (schema === BUST_LANDMARKS_COMMENT_ACT_SCHEMA) {
    const carrier = chestCarrier(raw, path, problems);
    if (carrier === null) return null;
    base = `value.carriers[${carrier.index}].chestLandmarks`;
    list = carrier.rows;
    carrierFile = carrier.file ?? undefined;
  }
  if (!Array.isArray(list) || list.length === 0) {
    problems.push({ code: 'BUST_LANDMARKS_ACT', object: `${path} ${base}`, detail: `is ${Array.isArray(list) ? 'an empty list' : show(list)}; one chest-landmarks row is required` });
    return null;
  }
  const rows = list.map((item, index) => readRow(item, index, problems, base)).filter((row): row is ChestRow => row !== null);
  if (problems.length > before || carrierFile === undefined && schema === BUST_LANDMARKS_COMMENT_ACT_SCHEMA) return null;
  return { schema: schema as ActSchema, actId: raw.actId as string, rows, ...(carrierFile === undefined ? {} : { carrierFile }) };
}

/**
 * Issue #1539: the one `chest-landmarks` carrier of a comment-only act, its rows and its `file` bound to the act's
 * `source.model`. None is `BUST_LANDMARKS_NO_CHEST_CARRIER`; a `file` that is missing, malformed or not the model
 * the act is bound to is `BUST_LANDMARKS_CARRIER_FILE` (`file` null then, the rows still read so every problem is
 * named at once). Other carriers (mesh edits) are not read.
 */
function chestCarrier(raw: Record<string, unknown>, path: string, problems: Problem[]): { index: number; rows: unknown; file: ModelFile | null } | null {
  const value = raw.value;
  const carriers = isObject(value) ? value.carriers : undefined;
  if (carriers !== undefined && !Array.isArray(carriers)) {
    problems.push({ code: 'BUST_LANDMARKS_ACT', object: `${path} value.carriers`, detail: `is ${show(carriers)}; a list of carriers is required` });
    return null;
  }
  const list = carriers ?? [];
  const chest = list.flatMap((c: unknown, index) => isObject(c) && c.kind === 'chest-landmarks' ? [{ index, carrier: c }] : []);
  if (chest.length === 0) {
    const found = !isObject(value) ? `value is ${show(value)}` : carriers === undefined ? 'has no carriers'
      : `has ${list.length === 0 ? 'an empty carrier list' : `carriers of kind ${list.map((c: unknown) => show(isObject(c) ? c.kind : c)).join(', ')}`} and none of kind "chest-landmarks"`;
    problems.push({
      code: 'BUST_LANDMARKS_NO_CHEST_CARRIER', object: `${path} value.carriers`,
      detail: `act ${show(raw.actId)} (${BUST_LANDMARKS_COMMENT_ACT_SCHEMA}) ${found}; one value.carriers[] entry of kind "chest-landmarks", with chestLandmarks rows and a file equal to source.model, is required: the comment-only act carries the chest points only there (a mesh-edits carrier is not this command's)`,
    });
    return null;
  }
  if (chest.length > 1) {
    problems.push({ code: 'BUST_LANDMARKS_ACT', object: `${path} value.carriers`, detail: `has ${chest.length} carriers of kind "chest-landmarks" (value.carriers[${chest.map(c => c.index).join('], [')}]); one is required, as Review writes each carrier kind at most once` });
    return null;
  }
  const { index, carrier } = chest[0];
  const at = `${path} value.carriers[${index}].file`;
  const file = modelFile(carrier.file);
  const model = isObject(raw.source) ? modelFile(raw.source.model) : null;
  const before = problems.length;
  if (file === null) problems.push({ code: 'BUST_LANDMARKS_CARRIER_FILE', object: at, detail: `is ${show(carrier.file)}; {path, sha256}, a non-empty path and 64 lowercase hex digits, is required: the model file the points were placed on` });
  if (model === null) {
    const found = isObject(raw.source) ? raw.source.model : raw.source;
    problems.push({ code: 'BUST_LANDMARKS_CARRIER_FILE', object: `${path} source.model`, detail: `is ${show(found)}; {path, sha256}, a non-empty path and 64 lowercase hex digits, is required: the chest carrier's file is bound to the model the act was made on` });
  }
  if (file !== null && model !== null && (file.path !== model.path || file.sha256 !== model.sha256)) {
    const differs = [file.path === model.path ? '' : 'path', file.sha256 === model.sha256 ? '' : 'sha256'].filter(Boolean).join(' and ');
    problems.push({ code: 'BUST_LANDMARKS_CARRIER_FILE', object: at, detail: `is ${show(file)}; source.model ${show(model)} is required (the ${differs} differ${differs.includes(' and ') ? '' : 's'}): the points were placed on another model file than the one the act is bound to` });
  }
  return { index, rows: carrier.chestLandmarks, file: problems.length > before ? null : file };
}

/** One chest row: the landmarks file names no part, and `propose` drafts one chest carrier, so one row is required. */
export function oneRow(rows: readonly ChestRow[], problems: Problem[]): ChestRow | null {
  if (rows.length === 1) return rows[0];
  const base = rows[0]?.base ?? 'value.chestLandmarks';
  const bySlot = new Map<string, number[]>();
  for (const row of rows) bySlot.set(row.slot, [...(bySlot.get(row.slot) ?? []), row.index]);
  for (const [slot, indices] of bySlot) {
    if (indices.length > 1) {
      problems.push({ code: 'BUST_LANDMARKS_PART_ROWS', object: `slot "${slot}"`, detail: `has ${indices.length} rows (${base}[${indices.join('], [')}]); one row per part is required` });
    }
  }
  if (bySlot.size > 1) {
    problems.push({ code: 'BUST_LANDMARKS_ROWS', object: base, detail: `names ${bySlot.size} parts (${[...bySlot.keys()].map(s => `"${s}"`).join(', ')}); one chest row is required, because propose drafts one chest carrier and the landmarks file names no part` });
  }
  return null;
}
