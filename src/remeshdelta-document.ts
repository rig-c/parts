/** Shape checks shared by the serialized mesh edit and the in-process act, before replay. */
import { inspect } from 'node:util';
import type { Problem } from './errors.ts';
import { isActArray, isActRecord, isRecord, type Json, type MeshEditOp as EditOp, ownField, type Vec as EditVec } from './remeshdelta-document-fields.ts';
import { meshEditOpProblems } from './remeshdelta-document-ops.ts';
import { appendSourceProblems } from './remeshdelta-document-source.ts';

/** The schema review writes (rig-c/review `src/mesh-edit.ts`, `MESH_EDIT_SCHEMA`). */
export const MESH_EDIT_SCHEMA = 'rig-review-mesh-edit/1';

/** The basis the reader accepts (rig-c/review #100: the editor works in setup space). */
export const MESH_EDIT_BASIS = 'setup';

/** Review's own cap on one attachment's ops (`MESH_EDIT_MAX_OPS`: the draft rides in one form field). */
export const MESH_EDIT_MAX_OPS = 300;

export type Vec = EditVec;
export type MeshEditOp = EditOp;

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

export const isSha256 = (v: unknown): v is string => typeof v === 'string' && v.length === 64 && /^[0-9a-f]+$/.test(v);
const ACT_FIELDS = ['slot', 'skin', 'attachment', 'source', 'basis', 'ops'];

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
  } else if (ownField(value, 'schema') !== MESH_EDIT_SCHEMA) problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} schema`, detail: `is ${JSON.stringify(ownField(value, 'schema'))}; "${MESH_EDIT_SCHEMA}" (rig-c/review's mesh edit) is required` });
  for (const k of ['slot', 'skin', 'attachment']) {
    const name = ownField(value, k);
    if (typeof name !== 'string' || (act && name.length === 0)) problems.push({ code: 'REMESH_DELTA_JSON', object: `${object} ${k}`, detail: `is ${show(name)}; a ${act ? 'non-empty ' : ''}string is required` });
  }
  appendSourceProblems(problems, ownField(value, 'source'), object, act, show, isSha256);
  const basis = ownField(value, 'basis');
  if (basis !== MESH_EDIT_BASIS) {
    problems.push({ code: 'REMESH_DELTA_BASIS', object: `${object} basis`, detail: `is ${show(basis)}; "${MESH_EDIT_BASIS}" is required — the producer binds setup positions, and a delta drawn over a pose (review before rig-c/review #100) is refused rather than posed back` });
  }
  const ops = ownField(value, 'ops');
  if (!Array.isArray(ops)) problems.push({ code: 'REMESH_DELTA_OPS', object: `${object} ops`, detail: `is ${show(ops)}; an array of ops is required` });
  else if (ops.length > MESH_EDIT_MAX_OPS) problems.push({ code: 'REMESH_DELTA_OPS', object: `${object} ops`, detail: `holds ${ops.length} ops; at most ${MESH_EDIT_MAX_OPS} (review's own cap per attachment) are read` });
  else if (act && !isActArray(ops)) problems.push({ code: 'REMESH_DELTA_OPS', object: `${object} ops`, detail: 'must be a dense array of ops' });
  else if (act && ops.length === 0) problems.push({ code: 'REMESH_DELTA_OPS', object: `${object} ops`, detail: 'holds 0 ops; at least 1 is required' });
  else {
    for (const [i, op] of ops.entries()) {
      problems.push(...meshEditOpProblems(op, `${object} ops[${i}]`, act, show));
    }
  }
  return problems;
}
