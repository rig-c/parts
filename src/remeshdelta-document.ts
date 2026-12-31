/** Shape checks shared by the serialized mesh edit and the in-process act, before replay. */
import { inspect } from 'node:util';
import type { Problem } from './errors.ts';

/** The schema review writes (rig-c/review `src/mesh-edit.ts`, `MESH_EDIT_SCHEMA`). */
export const MESH_EDIT_SCHEMA = 'rig-review-mesh-edit/1';

/** The basis the reader accepts (rig-c/review #100: the editor works in setup space). */
export const MESH_EDIT_BASIS = 'setup';

/** Review's own cap on one attachment's ops (`MESH_EDIT_MAX_OPS`: the draft rides in one form field). */
export const MESH_EDIT_MAX_OPS = 300;

export type Vec = [number, number];
export type MeshEditOp =
  | { op: 'move'; v: number; from: Vec; to: Vec }
  | { op: 'add'; at: Vec; onEdge?: [number, number] }
  | { op: 'remove'; v: number }
  | { op: 'edge'; a: number; b: number }
  | { op: 'unedge'; a: number; b: number };

export interface MeshEditDocument {
  schema: typeof MESH_EDIT_SCHEMA;
  slot: string;
  skin: string;
  attachment: string;
  source: { vertexCount: number; triangleCount: number; hullLength: number; hash: string };
  units: string;
  basis: string;
  preview: string;
  ops: MeshEditOp[];
}

/** An attachment edit carried by a finalized act. Positions are unrounded crop pixels in vertex order. */
export interface MeshEditActValue {
  slot: string;
  skin: string;
  attachment: string;
  basis: typeof MESH_EDIT_BASIS;
  source: MeshEditDocument['source'] & { frame: { width: number; height: number }; positions: Vec[] };
  ops: MeshEditOp[];
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec = (v: unknown): v is Vec => Array.isArray(v) && v.length === 2 && isNumber(v[0]) && isNumber(v[1]);
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
export const isSha256 = (v: unknown): v is string => typeof v === 'string' && v.length === 64 && /^[0-9a-f]+$/.test(v);
const OP_FIELDS: Record<MeshEditOp['op'], readonly string[]> = { move: ['op', 'v', 'from', 'to'], add: ['op', 'at', 'onEdge'], remove: ['op', 'v'], edge: ['op', 'a', 'b'], unedge: ['op', 'a', 'b'] };
const ACT_FIELDS = ['slot', 'skin', 'attachment', 'source', 'basis', 'ops'];
const ACT_SOURCE_FIELDS = ['vertexCount', 'triangleCount', 'hullLength', 'hash', 'frame', 'positions'];

function ownData(value: object, key: PropertyKey): boolean {
  const desc = Object.getOwnPropertyDescriptor(value, key);
  return desc !== undefined && desc.enumerable === true && Object.hasOwn(desc, 'value');
}

function isActRecord(value: unknown): value is Json {
  if (!isRecord(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return (proto === null || proto === Object.prototype) &&
    Reflect.ownKeys(value).every(key => typeof key === 'string' && ownData(value, key));
}

function isActArray(value: unknown): value is unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || Reflect.ownKeys(value).length !== value.length + 1) return false;
  for (let i = 0; i < value.length; i++) if (!ownData(value, i)) return false;
  return true;
}

function hasFields(value: Json, required: readonly string[]): boolean {
  return Object.keys(value).length === required.length && required.every(k => Object.hasOwn(value, k));
}

const isActVec = (v: unknown): v is Vec => isActArray(v) && isVec(v) && !v.some(n => Object.is(n, -0));
const isRoundedActVec = (v: Vec): boolean => v.every(n => Number(n.toFixed(2)) === n);

/**
 * The document, read and held to its shape: `schema` (`REMESH_DELTA_JSON`), `basis` (`REMESH_DELTA_BASIS`), `ops` an
 * array of at most {@link MESH_EDIT_MAX_OPS} (`REMESH_DELTA_OPS`), each op of a known kind with finite numbers and
 * whole ids (`REMESH_DELTA_OP`). Every problem is collected and thrown once; whether an id is live is the replay's.
 */
export function readMeshEdit(text: string, object: string): { doc: MeshEditDocument | null; problems: Problem[] } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    return { doc: null, problems: [{ code: 'REMESH_DELTA_JSON', object, detail: `does not parse as JSON: ${(err as Error).message}` }] };
  }
  if (!isRecord(value)) return { doc: null, problems: [{ code: 'REMESH_DELTA_JSON', object, detail: `is ${Array.isArray(value) ? 'an array' : JSON.stringify(value)}; one ${MESH_EDIT_SCHEMA} document is required` }] };
  const problems = meshEditProblems(value, object, false);
  return { doc: problems.length === 0 ? (value as unknown as MeshEditDocument) : null, problems };
}

export function meshEditActProblems(value: unknown, object: string): Problem[] {
  if (!isActRecord(value)) return [{ code: 'REMESH_DELTA_JSON', object, detail: 'must be one plain mesh edit JSON object with enumerable data fields' }];
  return meshEditProblems(value, object, true);
}

function meshEditProblems(value: Json, object: string, act: boolean): Problem[] {
  const problems: Problem[] = [];
  const show = act ? (v: unknown): string => inspect(v, { depth: 1, breakLength: Infinity, customInspect: false }) : JSON.stringify;
  if (act) {
    // Let the field-specific refusals below name missing required data.
    const extra = Object.keys(value).filter(k => !ACT_FIELDS.includes(k));
    if (extra.length > 0) problems.push({ code: 'REMESH_DELTA_JSON', object, detail: `has keys ${extra.join(', ')}; only ${ACT_FIELDS.join(', ')} are allowed` });
  } else if (value.schema !== MESH_EDIT_SCHEMA) problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} schema`, detail: `is ${JSON.stringify(value.schema)}; "${MESH_EDIT_SCHEMA}" (rig-c/review's mesh edit) is required` });
  for (const k of ['slot', 'skin', 'attachment']) {
    const name = value[k];
    if (typeof name !== 'string' || (act && (!Object.hasOwn(value, k) || name.length === 0))) problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} ${k}`, detail: `is ${show(name)}; a ${act ? 'non-empty ' : ''}string is required` });
  }
  const src = act && !Object.hasOwn(value, 'source') ? undefined : value.source;
  const validId = act ? (v: unknown): v is number => isId(v) && !Object.is(v, -0) : isId;
  if (!isRecord(src) || (act && !isActRecord(src)) || !validId(src.vertexCount) || !validId(src.triangleCount) || !validId(src.hullLength) || (act ? !isSha256(src.hash) : typeof src.hash !== 'string')) {
    const required = act ? 'vertexCount, triangleCount and hullLength must be whole numbers and hash must be 64 lowercase hex digits' : '{ vertexCount, triangleCount, hullLength: whole numbers, hash: a string } is required';
    problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} source`, detail: `is ${show(src)}; ${required}` });
  } else if (act) {
    if (!hasFields(src, ACT_SOURCE_FIELDS)) problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} source`, detail: `has keys ${Object.keys(src).join(', ')}; requires exactly ${ACT_SOURCE_FIELDS.join(', ')}` });
    const { frame, positions } = src;
    if (!isActRecord(frame) || !hasFields(frame, ['width', 'height']) || !isNumber(frame.width) || frame.width <= 0 || !isNumber(frame.height) || frame.height <= 0) {
      problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} source.frame`, detail: `is ${show(frame)}; width and height must each be positive finite numbers` });
    }
    if (!isActArray(positions)) problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} source.positions`, detail: 'must be a dense array of unrounded crop-pixel coordinate pairs in source-vertex order' });
    else if (positions.length !== src.vertexCount) problems.push({ code: 'REMESH_DELTA_SOURCE', object: `${object} source.positions`, detail: `holds ${positions.length} positions; source.vertexCount requires ${src.vertexCount}` });
    else {
      const bad = positions.findIndex(p => !isActVec(p));
      if (bad >= 0) problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} source.positions[${bad}]`, detail: `is ${show(positions[bad])}; two finite coordinates without negative zero are required` });
    }
  }
  if (value.basis !== MESH_EDIT_BASIS || (act && !Object.hasOwn(value, 'basis'))) {
    problems.push({ code: 'REMESH_DELTA_BASIS', object: `${object} basis`, detail: `is ${show(value.basis)}; "${MESH_EDIT_BASIS}" is required — the producer binds setup positions, and a delta drawn over a pose (review before rig-c/review #100) is refused rather than posed back` });
  }
  const ops = act && !Object.hasOwn(value, 'ops') ? undefined : value.ops;
  if (!Array.isArray(ops)) problems.push({ code: 'REMESH_DELTA_OPS', object: `${object} ops`, detail: `is ${show(ops)}; an array of ops is required` });
  else if (ops.length > MESH_EDIT_MAX_OPS) problems.push({ code: 'REMESH_DELTA_OPS', object: `${object} ops`, detail: `holds ${ops.length} ops; at most ${MESH_EDIT_MAX_OPS} (review's own cap per attachment) are read` });
  else if (act && !isActArray(ops)) problems.push({ code: 'REMESH_DELTA_OPS', object: `${object} ops`, detail: 'must be a dense array of ops' });
  else if (act && ops.length === 0) problems.push({ code: 'REMESH_DELTA_OPS', object: `${object} ops`, detail: 'holds 0 ops; at least 1 is required' });
  else {
    const vec = act ? isActVec : isVec;
    for (const [i, op] of ops.entries()) {
      const bad = (why: string): void => {
        problems.push({ code: 'REMESH_DELTA_OP', object: `${object} ops[${i}]`, detail: `${show(op)} ${why}` });
      };
      if (!isRecord(op) || (act && !isActRecord(op))) {
        bad(act ? 'must be a plain JSON object with enumerable data fields' : 'has an unknown op kind ; one of move, add, remove, edge, unedge is required');
        continue;
      }
      if (typeof op.op !== 'string' || !Object.hasOwn(OP_FIELDS, op.op) || (act && !Object.hasOwn(op, 'op'))) {
        bad(`has an unknown op kind ${show(op.op)}; one of move, add, remove, edge, unedge is required`);
        continue;
      }
      const kind = op.op as MeshEditOp['op'];
      const fields = OP_FIELDS[kind];
      const extra = Object.keys(op).filter(k => !fields.includes(k));
      if (extra.length > 0) bad(`carries ${extra.join(', ')}, which a ${kind} op does not take`);
      if (act) {
        const required = kind === 'add' ? ['op', 'at'] : fields;
        const missing = required.filter(k => !Object.hasOwn(op, k));
        if (missing.length > 0) bad(`is missing the required field(s) ${missing.join(', ')}`);
      }
      if (kind === 'move') {
        if (!validId(op.v)) bad('needs a whole vertex id v');
        if (!vec(op.from) || !vec(op.to)) bad('needs finite from and to pairs');
        else if (act && !isRoundedActVec(op.to)) bad('needs a to pair rounded to 0.01 px');
      } else if (kind === 'add') {
        if (!vec(op.at)) bad('needs a finite at pair');
        else if (act && !isRoundedActVec(op.at)) bad('needs an at pair rounded to 0.01 px');
        if ((op.onEdge !== undefined || (act && Object.hasOwn(op, 'onEdge'))) && !(Array.isArray(op.onEdge) && (!act || isActArray(op.onEdge)) && op.onEdge.length === 2 && validId(op.onEdge[0]) && validId(op.onEdge[1]))) bad('needs onEdge as a pair of whole vertex ids, when it is given');
      } else if (kind === 'remove') {
        if (!validId(op.v)) bad('needs a whole vertex id v');
      } else if (!validId(op.a) || !validId(op.b)) bad('needs whole vertex ids a and b');
      else if (op.a === op.b) bad('joins a vertex to itself');
    }
  }
  return problems;
}
