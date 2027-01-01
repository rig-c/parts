/**
 * `rig-parts remesh --delta` (issue #526): the reader of rig-c/review's mesh edit, `rig-review-mesh-edit/1` — a typed
 * list of vertex and edge ops a person drew over one part's mesh in review's Edit Mesh — and the producer half of that
 * loop: the ops replayed, in order, over the input part's own triangulation, retriangulated here (review never
 * retriangulates; its document says "the producer retriangulates"), and written back as a `mesh` attachment in this
 * package's form. Pure: no I/O; `src/remesh.ts` reads the files and splices the result.
 *
 * ## The document
 *
 * `{ schema, slot, skin, attachment, source: { vertexCount, triangleCount, hullLength, hash }, units, basis, preview,
 * ops }` as review writes it (`src/mesh-edit.ts`, `meshEditDocument`). Positions are crop px of the rig canvas, x
 * right, y down: a vertex's crop position is its part-local px (`uv × (width, height)`) plus the part's origin
 * (`parts.json` x − {@link PAD}, y − PAD, the origin `rig` placed the image at). Vertex ids are the attachment's
 * indices; an added vertex takes the next id; a removed id is never reused. `basis` must be `"setup"` (rig-c/review
 * #100): a posed basis would put setup vertices where a pose drew them, so it is refused rather than posed back.
 *
 * ## The ops, as the producer applies them
 *
 * - `move {v, from, to}`: `from` must be the live position (within {@link FROM_TOLERANCE_PX}); the uv and every
 *   binding's bone-local x, y are recomputed from `to` through the setup frames; the shares are kept. Then the
 *   Delaunay condition is restored by edge flips around it, never flipping a hull or constraint edge.
 * - `add {at, onEdge}`: the edge split (two triangles to four; one to two on a hull edge, the hull loop gaining the
 *   vertex), weights the two ends' shares blended by the parameter along the edge; `add {at}` without `onEdge`: the
 *   triangle that holds it split in three (on an edge, as `onEdge`), weights the corners' shares by barycentric blend.
 * - `remove {v}`: the vertex and its triangles dropped and the ring ear-clipped by exact orientation, then flipped;
 *   a hull vertex's two hull neighbours become adjacent.
 * - `edge {a, b}`: a constraint — the edge marked, or made by flipping the edges it crosses (edge recovery); one that
 *   crosses the hull or another constraint is refused.
 * - `unedge {a, b}`: only an edge this delta constrained; the producer owns every other edge of the triangulation.
 *
 * Every op that does not apply is refused by name with its index (`REMESH_DELTA_OP`), and the result is held to the
 * outline rules and the Delaunay count by {@link contourTopologyProblems} and {@link delaunayViolations}
 * (`REMESH_DELTA_TOPOLOGY`) — measured on the result, not trusted from the replay.
 *
 * ## Coordinates
 *
 * Two copies of every position are kept: the exact one (part-local px, a double), which the uv, the bindings and the
 * `from` comparison read, and its snap to {@link GRID} units, which every predicate reads, so orientation and the
 * in-circle test are exact (`src/contour.ts`). A vertex the delta neither moves nor removes keeps its uv pair and its
 * weight entries byte for byte; only its index may change, since the hull loop is written first.
 */
import { inspect } from 'node:util';
import type { BoneTransform } from './coords.ts';
import type { Problem } from './errors.ts';
import { type MeshAttachment, OFFSET_PLACES, PAD, roundShares } from './rig.ts';
import { pyRound } from './round.ts';
import { OpRefused } from './remeshdelta-common.ts';
import { constrainEdge, releaseEdge } from './remeshdelta-constraints.ts';
import { isVec } from './remeshdelta-document-fields.ts';
import { meshEditOpProblems } from './remeshdelta-document-ops.ts';
import { MESH_EDIT_MAX_OPS, type MeshEditActValue, type MeshEditDocument, type Vec } from './remeshdelta-document.ts';
import { createReplayMesh } from './remeshdelta-mesh.ts';
import { placementOps } from './remeshdelta-placement.ts';
import { removeVertex } from './remeshdelta-remove.ts';
import { finishReplay } from './remeshdelta-result.ts';
import { createReplayVertices, vertexPartPosition } from './remeshdelta-vertices.ts';

export {
  isSha256, MESH_EDIT_BASIS, MESH_EDIT_MAX_OPS, MESH_EDIT_SCHEMA, meshEditActProblems, readMeshEdit,
  type MeshEditActValue, type MeshEditDocument, type MeshEditOp, type Vec,
} from './remeshdelta-document.ts';

/**
 * How far `move.from` may sit from the live position, in crop px: the uv is written to 6 places, which moves a
 * vertex by up to 2.5e-4 px on the parts measured (the public demo's 9 meshes, 1,192 vertices), so 1e-3 holds every
 * honest `from` and refuses a delta drawn over another mesh. The same tolerance holds the input's own bindings to
 * the position its uv states ({@link applyMeshEdit}'s reading of the part's origin).
 */
export const FROM_TOLERANCE_PX = 1e-3;

/** The input the replay reads: the part's attachment, where `rig` placed it, and the setup frames of the rig's bones. */
export interface DeltaInput {
  part: string;
  attachment: MeshAttachment;
  /** `parts.json`'s box corner (x, y) for the part: the image sits at (x − PAD, y − PAD). */
  box: Vec;
  /** `parts.json`'s `rig_size`. */
  rigSize: Vec;
  /** Every bone's setup frame, as `computeExactFrameTransforms` gives it over `rig.json`'s bones. */
  world: ReadonlyMap<string, BoneTransform>;
}

/** Planted faults for the selftest (issue #526) — never set by the CLI. */
export interface DeltaPlant {
  /** A move keeps its bindings' x, y (the bone-local recompute skipped). */
  skipBind?: boolean;
  /** The output keeps id order instead of writing the hull loop first. */
  skipHullOrder?: boolean;
  /** The result's topology gate is skipped. */
  skipTopology?: boolean;
}

export interface DeltaApplied {
  ops: number;
  moved: number;
  added: number;
  removed: number;
  constrained: number;
}

export interface DeltaResult {
  attachment: MeshAttachment;
  counts: { vertices: number; triangles: number; hull: number };
  applied: DeltaApplied;
  /** Source ids the delta neither moved nor removed: their uv pair and weight entries are the input's bytes. */
  untouched: number[];
  /** Interior edges not locally Delaunay, before and after (constraint edges not asked). */
  delaunay: { before: number; after: number };
  /** The output index of every live id, in id order (removed ids absent). */
  index: Array<[number, number]>;
}

const placed6 = (v: number): number => {
  const r = pyRound(v, OFFSET_PLACES);
  return r === 0 ? 0 : r;
};

/**
 * The source checks a document is held to before any op is replayed: it names this part's attachment in the default
 * skin, and its source counts are this attachment's (`REMESH_DELTA_SOURCE`, naming the field and both figures).
 */
export function deltaTargetProblems(doc: Pick<MeshEditDocument, 'slot' | 'skin' | 'attachment'>, part: string, object: string): Problem[] {
  const out: Problem[] = [];
  for (const k of ['slot', 'attachment'] as const) if (doc[k] !== part) out.push({ code: 'REMESH_DELTA_SOURCE', object: `${object} ${k}`, detail: `is "${doc[k]}"; the delta must name --part "${part}", whose slot and attachment the rig stage names after the part` });
  if (doc.skin !== 'default') out.push({ code: 'REMESH_DELTA_SOURCE', object: `${object} skin`, detail: `is "${doc.skin}"; this package writes every mesh into the default skin, so "default" is required` });
  return out;
}

export function deltaSourceProblems(doc: Pick<MeshEditDocument, 'source' | 'slot' | 'skin' | 'attachment'>, part: string, att: MeshAttachment, object: string): Problem[] {
  const out = deltaTargetProblems(doc, part, object);
  const counts: Array<[string, number, number]> = [
    ['vertexCount', doc.source.vertexCount, att.uvs.length / 2],
    ['triangleCount', doc.source.triangleCount, att.triangles.length / 3],
    ['hullLength', doc.source.hullLength, att.hull],
  ];
  for (const [k, said, is] of counts) if (said !== is) out.push({ code: 'REMESH_DELTA_SOURCE', object: `${object} source.${k}`, detail: `is ${said}; the input's ${part} has ${is} — the delta was drawn over another mesh` });
  return out;
}

const partOrigin = ([x, y]: Vec): Vec => [x - PAD, y - PAD];

/** Name the first position that misses, even when an independent count check has already found a difference. */
export function meshEditPositionProblems(input: Pick<DeltaInput, 'attachment' | 'box'>, positions: readonly Vec[], object: string): Problem[] {
  const { attachment } = input;
  const [ox, oy] = partOrigin(input.box);
  const available = Math.min(positions.length, attachment.uvs.length / 2);
  for (let i = 0; i < available; i++) {
    const [px, py] = vertexPartPosition(attachment, i);
    const pair = positions[i];
    if (!Object.hasOwn(positions, i) || !Array.isArray(pair) || pair.length !== 2 ||
        !Object.hasOwn(pair, 0) || !Object.hasOwn(pair, 1) ||
        typeof pair[0] !== 'number' || typeof pair[1] !== 'number') {
      return [{ code: 'REMESH_DELTA_SOURCE', object: `${object} source.positions[${i}]`,
        detail: `vertex ${i} requires a pair of finite crop coordinates` }];
    }
    const [x, y] = pair;
    const wantedX = px + ox;
    const wantedY = py + oy;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(wantedX) || !Number.isFinite(wantedY) ||
        Math.abs(x - wantedX) > FROM_TOLERANCE_PX || Math.abs(y - wantedY) > FROM_TOLERANCE_PX) {
      return [{ code: 'REMESH_DELTA_SOURCE', object: `${object} source.positions[${i}]`,
        detail: `vertex ${i} is (${x}, ${y}); this input requires (${wantedX}, ${wantedY}) within ${FROM_TOLERANCE_PX} px` }];
    }
  }
  return [];
}

/**
 * The replay: the document's ops over the input's mesh, in order, and the result held to the outline and Delaunay
 * rules. Returns the problems (the first op that does not apply ends the replay, since every later op reads its
 * state) or the new attachment.
 */
export function applyMeshEdit(input: DeltaInput, doc: MeshEditDocument | MeshEditActValue, object: string, plant: DeltaPlant = {}): DeltaResult | Problem[] {
  const { part, attachment: att } = input;
  if (!isVec(input.box)) {
    return [{ code: 'REMESH_DELTA_SOURCE', object: `parts.json part "${part}"`, detail: 'requires a pair of finite box coordinates' }];
  }
  const ops = doc.ops;
  if (!Array.isArray(ops) || ops.length > MESH_EDIT_MAX_OPS) {
    return [{ code: 'REMESH_DELTA_OPS', object: `${object} ops`, detail: `requires an array of at most ${MESH_EDIT_MAX_OPS} ops` }];
  }
  let opIndex: number | undefined;
  try {
    const vertices = createReplayVertices(input, partOrigin(input.box), FROM_TOLERANCE_PX, placed6, roundShares);
    const mesh = createReplayMesh(att.triangles, att.hull, vertices.X, vertices.Y, vertices.object);
    const before = mesh.violations();
    const { move, add } = placementOps(mesh, vertices, plant.skipBind === true);
    for (let i = 0; i < ops.length; i++) {
      opIndex = i;
      const op = Object.hasOwn(ops, i) ? ops[i] : undefined;
      const at = `${object} ops[${i}]`;
      const problems = meshEditOpProblems(op, at, false, value => inspect(value, { depth: 1, breakLength: Infinity, customInspect: false }));
      if (problems.length > 0 || op === undefined) return problems;
      switch (op.op) {
        case 'move': move(op); break;
        case 'add': add(op); break;
        case 'remove': removeVertex(mesh, vertices, op.v); break;
        case 'edge': constrainEdge(mesh, vertices, op.a, op.b); break;
        case 'unedge': releaseEdge(mesh, vertices, op.a, op.b); break;
      }
    }
    opIndex = undefined;
    return finishReplay(part, att, mesh, vertices, before, ops.length, plant);
  } catch (err) {
    if (!(err instanceof OpRefused)) throw err;
    if (opIndex === undefined) return [{ code: err.code, object: err.at, detail: err.why }];
    return [{ code: err.code, object: err.at === '' ? `${object} ops[${opIndex}]` : err.at, detail: `${JSON.stringify(ops[opIndex])} ${err.why}` }];
  }
}
