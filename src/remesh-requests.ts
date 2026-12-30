import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { type BoneTransform, computeExactFrameTransforms } from './coords.ts';
import { type MeshEditDocument, readMeshEdit } from './remeshdelta.ts';
import { type MeshAttachment, meshBoundBones, rigJsonText, type RigSpec } from './rig.ts';
import { pyRound } from './round.ts';
import { type RigSpec as RigcRigSpec } from '@rig-c/core/rig';
import { expandStops } from '@rig-c/core/stop';
import { RIG_TREE_FILES, type FileTree, type Json, isRecord, text } from './remesh-tree.ts';
import { REVISION_CODES } from './remesh-checks.ts';

/** The request's mesh entry, read as JSON; its fields are the config loader's to judge. */
export function readMeshRequest(path: string): { entry: Json; bytes: Uint8Array } {
  if (!existsSync(path)) throw new PartsError([{ code: 'REMESH_MESH_JSON', object: path, detail: 'no such file; the request\'s mesh entry (what config.json would hold at meshes.<part>) is required' }]);
  const bytes = new Uint8Array(readFileSync(path));
  let entry: unknown;
  try {
    entry = JSON.parse(text(bytes));
  } catch (err) {
    throw new PartsError([{ code: 'REMESH_MESH_JSON', object: path, detail: `does not parse as JSON: ${(err as Error).message}` }]);
  }
  if (!isRecord(entry)) throw new PartsError([{ code: 'REMESH_MESH_JSON', object: path, detail: `is ${Array.isArray(entry) ? 'an array' : JSON.stringify(entry)}; an object — one meshes.<part> entry — is required` }]);
  return { entry, bytes };
}

/** The request as rig-c/review's mesh edit (issue #526), read and held to its shape (`src/remeshdelta.ts`). */
export function readDeltaRequest(path: string): { doc: MeshEditDocument; bytes: Uint8Array } {
  if (!existsSync(path)) throw new PartsError([{ code: 'REMESH_DELTA_JSON', object: path, detail: 'no such file; the request\'s mesh edit (rig-c/review\'s rig-review-mesh-edit/1 document) is required' }]);
  const bytes = new Uint8Array(readFileSync(path));
  const { doc, problems } = readMeshEdit(text(bytes), path);
  refuseIfAny(problems);
  return { doc: doc as MeshEditDocument, bytes };
}

/**
 * The hash rig-c/review binds a mesh edit to (`source.hash`): SHA-256 of `JSON.stringify` of the attachment's entry in
 * rigc's model document (`skins[name "default"].attachments.<part>.<part>`), or null when the document holds none.
 */
export function modelAttachmentHash(modelText: string, part: string): string | null {
  const model = JSON.parse(modelText) as { skins?: unknown };
  const skin = Array.isArray(model.skins) ? (model.skins as unknown[]).find((s) => isRecord(s) && s.name === 'default') : undefined;
  const atts = isRecord(skin) && isRecord(skin.attachments) ? skin.attachments : undefined;
  const slot = atts !== undefined && Object.hasOwn(atts, part) && isRecord(atts[part]) ? (atts[part] as Json) : undefined;
  const entry = slot !== undefined && Object.hasOwn(slot, part) ? slot[part] : undefined;
  return entry === undefined ? null : createHash('sha256').update(JSON.stringify(entry)).digest('hex');
}

/**
 * The setup frames a delta's crop px are read through (issue #613): the input's bones as rigc's rig reader reads them.
 * That reader expands `stops` before it resolves a single parent (rig-c's `expandStops`, `src/stop.ts`), and the
 * expansion generates a drawn link `<link>_d` per stopped link that `rig` hangs the next link, and every slot and
 * weight on the link, from — so a rig with stops names parents its own `bones` array does not declare, and evaluating
 * that array as written throws in rig-c's `evaluate`. Here the expansion is rig-c's own call, as `check` makes it for
 * the loop (`withoutPhysics`); a rig without `stops` is the array as written, the same object, so its frames and
 * every byte read through them are what they were. Nothing is reordered: rigc refuses a parent declared after its
 * child (`CE_RIG_BONE_PARENT_ORDER`), so a parent this walk finds after its child, or nowhere, is refused by name
 * (`REMESH_BONE_ORDER`) rather than sorted into an order rigc would not load; and any other throw from the
 * expansion or the evaluation is named with rig-c's own sentence (`REMESH_BONES_POSED`). On the delta path both sit
 * behind rigc's gate over the input, which refuses either first, so reaching one means rigc and its library read the
 * same bones apart. `unexpanded` is the mutant: the bones as written.
 */
export function deltaFrames(rig: Json, where: string, unexpanded = false): Map<string, BoneTransform> | Problem[] {
  let bones: RigSpec['bones'];
  try {
    bones = (unexpanded || !Array.isArray(rig.stops) ? (rig as unknown as RigSpec) : (expandStops(rig as unknown as RigcRigSpec, where) as unknown as RigSpec)).bones;
  } catch (err) {
    if (!(err instanceof Error)) throw err;
    return [{ code: 'REMESH_BONES_POSED', object: `${where} stops`, detail: `rig-c's expansion refuses them: ${err.message}; the delta's crop px are read through the setup frames of the bones the expansion lays out, so nothing was written` }];
  }
  const at = new Map<string, number>();
  for (const [i, b] of bones.entries()) if (!at.has(b.name)) at.set(b.name, i);
  const out: Problem[] = [];
  const seen = new Set<string>();
  for (const [i, b] of bones.entries()) {
    const parent = b.parent;
    if (parent !== undefined && parent !== '' && !seen.has(parent)) {
      const later = at.get(parent);
      out.push({
        code: 'REMESH_BONE_ORDER',
        object: `${where} bones[${i}] "${b.name}"`,
        detail: `names parent "${parent}", which ${later === undefined ? `no bone declares${Array.isArray(rig.stops) && !unexpanded ? ' after rig-c expands the rig\'s stops' : ''}` : `is declared after it, at bones[${later}]`}; a parent declared before its child is required, as rigc's rig reader resolves it (CE_RIG_BONE_PARENT_ORDER), and nothing was written`,
      });
    }
    seen.add(b.name);
  }
  if (out.length > 0) return out;
  try {
    return computeExactFrameTransforms(bones);
  } catch (err) {
    if (!(err instanceof Error)) throw err;
    return [{ code: 'REMESH_BONES_POSED', object: `${where} bones`, detail: `rig-c cannot pose them at the setup pose: ${err.message}; the delta's crop px are read through those frames, so nothing was written` }];
  }
}

/**
 * Step 1's tree rules: the files `rig` writes are present, and the ones the splice rewrites (`spliced`) are this
 * writer's bytes. `op` names the revising command, whose codes these are (`retune` splices `rig.json` and `motion.json`).
 */
export function inputTreeProblems(tree: FileTree, root: string, op: 'remesh' | 'retune' = 'remesh', spliced: readonly string[] = ['rig.json', 'mesh_report.json']): Problem[] {
  const present = REVISION_CODES[op].inputPresent;
  const writtenCode = REVISION_CODES[op].inputWritten;
  const out: Problem[] = [];
  for (const f of RIG_TREE_FILES) {
    if (!tree.has(f)) out.push({ code: present, object: `${root}/${f}`, detail: 'is absent; the input revision is the directory rig writes — rig.json, motion.json, mesh_report.json and images/' });
  }
  if (![...tree.keys()].some((k) => k.startsWith('images/'))) out.push({ code: present, object: `${root}/images/`, detail: 'holds no image; the input revision is the directory rig writes' });
  for (const f of spliced) {
    const b = tree.get(f);
    if (b === undefined) continue;
    let value: unknown;
    try {
      value = JSON.parse(text(b));
    } catch (err) {
      out.push({ code: writtenCode, object: `${root}/${f}`, detail: `does not parse as JSON: ${(err as Error).message}` });
      continue;
    }
    if (rigJsonText(value) !== text(b)) out.push({ code: writtenCode, object: `${root}/${f}`, detail: 'is not the text this package\'s writer prints for its value; the revision is spliced as text, so an input reformatted by hand cannot be carried over byte for byte' });
  }
  return out;
}

/** The two text files `gateThroughRigc`'s `rigc build` reads (`src/build.ts`), in `readTree` sort order. */
export const GATE_TEXT_FILES = ['motion.json', 'rig.json'] as const;
/** A tree's images as the gate takes them (name under `images/`, bytes). */
export const pngsOf = (tree: FileTree): Array<readonly [string, Uint8Array]> => [...tree].filter(([k]) => k.startsWith('images/')).map(([k, b]) => [k.slice('images/'.length), b] as const);
/** A tree's text inputs for the gate (`rig.json` and `motion.json`; `unfiltered` is the pre-#1256 plant). */
export const textsOf = (tree: FileTree, unfiltered = false): Array<readonly [string, string]> =>
  [...tree].filter(([k]) => (unfiltered ? !k.startsWith('images/') : (GATE_TEXT_FILES as readonly string[]).includes(k))).map(([k, b]) => [k, text(b)] as const);

/**
 * The delta's `mesh_report.json` row (issue #526): the input's row, key for key, with `vertices`, `triangles`, `hull`,
 * `bones` (the sorted set the new weights name, `meshBoundBones` — the reading every rig row takes), `max_influences` and `mean_influences` recomputed from the new
 * attachment and `mode` "delta" (in place, or last when the row had none). Every other key is the input's and
 * describes the mesh the delta was drawn over.
 */
export function deltaRow(row: Json, att: MeshAttachment): Json {
  const n = att.uvs.length / 2;
  const entries = att.weights.reduce((s, w) => s + w.length, 0);
  const fresh: Json = {
    vertices: n,
    triangles: att.triangles.length / 3,
    hull: att.hull,
    bones: meshBoundBones(att),
    max_influences: Math.max(...att.weights.map((w) => w.length)),
    mean_influences: pyRound(entries / n, 2),
    mode: 'delta',
  };
  const out: Json = { ...row };
  for (const k of Object.keys(row)) if (Object.hasOwn(fresh, k)) out[k] = fresh[k];
  if (!Object.hasOwn(out, 'mode')) out.mode = 'delta';
  return out;
}
