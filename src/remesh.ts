/**
 * `rig-parts remesh` (issue #495): re-fit ONE part's mesh of an existing, gated rig under a mesh entry the request
 * declares, and write a new package revision beside the input — every other byte of the input carried over, the
 * input never written. The producer side of a reviewer's mesh request (rig-c/review #45): a reviewer names a part and
 * the bounds, and this package builds the mesh through its own modes and gates, so no mesh byte originates in the
 * review tool.
 *
 * ## The request
 *
 * `--part <name>` and `--mesh <entry.json>`: the entry is what `config.json` would hold at `meshes.<name>` — a
 * lattice (`grid`), an outline (`contour`) or an automatic mesh (`auto`) with the same `r`, `segments`, `rule`,
 * `influences`… — and it is read by the config's own loader, spliced into the author's config, so every refusal it
 * can draw is the config's (`CONFIG_*` at `meshes.<name>`). The declared bounds are that entry's: for `auto` its
 * `sourceBounds`, `targets` (art fit, boundary deviation, smallest angle), `influences`, `budget`, `regions` and its
 * `motion` gate; for `contour` its tolerance, margin, spacing and `maxEdge`; for `grid` its spacing. There is no
 * second vocabulary for them, so there is no second loader.
 *
 * `--delta <mesh-edit.json>` (issue #526), in place of `--mesh`: rig-c/review's mesh edit, ops over the input's own
 * mesh, replayed by `src/remeshdelta.ts`. That path builds no config entry — steps 3 and 4 become the source checks
 * (the edit's counts and `source.hash`, the SHA-256 of the part's entry in rigc's model document over the input) and
 * the replay — and steps 5 to 8 are the same.
 *
 * ## The steps, each one a refusal by name
 *
 * 1. **The input** ({@link readTree}): `--rig` holds `rig.json`, `motion.json`, `mesh_report.json` and `images/`, as
 *    `rig` writes them; `rig.json` and `mesh_report.json` must be the bytes this package's writer prints for what they
 *    parse to (`REMESH_INPUT_WRITTEN`), since the revision is spliced as text. `--out` must not exist
 *    (`REMESH_OUT_FRESH`): a revision is a new folder, and it is never the input.
 * 2. **The target** ({@link targetProblems}): the part is a `mesh` attachment of the input rig and an entry of the
 *    config's `meshes` (`REMESH_TARGET_MESH`); no `linkedmesh` borrows its geometry and no animation keys a `deform`
 *    timeline on it (`REMESH_TARGET_CLOSED`) — either is bound to the vertex list the remesh replaces, so it is
 *    refused rather than left pointing into a mesh it no longer describes.
 * 3. **The baseline** ({@link baselineProblems}): the config as written is built through the rig stage, and that
 *    build must reproduce the input's target — its attachment, its image and its `mesh_report.json` row — and the
 *    input's bones; for an `auto` request, its motion too, since the auto mode's motion gate is measured on the
 *    config's idle (`REMESH_BASELINE_MISMATCH`, naming the first difference). Nothing else is compared: the parts the
 *    config does not reproduce are the accepted repairs a whole rebuild would lose (issue #495's "Why"), and they are
 *    carried over as bytes.
 * 4. **The candidate**: the config with the request spliced in at `meshes.<name>` is built through the rig stage —
 *    every mode's own checks and, for `auto`, its motion gate — and a refusal there is the request's
 *    (`REMESH_CANDIDATE_REFUSED`, quoting each problem, its measured figure with it). The candidate's bones, motion
 *    and target image must be the baseline's (`REMESH_REQUEST_HELD`): a request that adds a control bone or moves a
 *    key is no longer a remesh of one part.
 * 5. **The splice**: the input's `rig.json` with the candidate's attachment at `skins.default.<name>.<name>`, and
 *    its `mesh_report.json` with the candidate's row in the target's place; every other file is the input's bytes.
 * 6. **The preserve assertion** ({@link preservedProblems}): every file but those two byte-identical to the input's;
 *    `rig.json` byte-identical outside the target attachment's text; every other row of `mesh_report.json`
 *    identical (`REMESH_PRESERVED`, naming the file and the part that moved).
 * 7. **The gate and check**: the revision goes through rigc's build gate, as `rig` writes (`REMESH_RIGC_GREEN`), and
 *    through `check` beside the input; every bar the input measured is measured on the revision, and no bar the
 *    input met is failed by it (`REMESH_CHECK_HELD`). `check`'s scope is the revision's scope, and the provenance
 *    quotes check's own physics line ({@link checkScope}) rather than presenting a green check as more than it read.
 *    Under `--input-check <input-check.json>` (issue #617) the input's check is not run again: the record an earlier
 *    `--record-input-check` wrote is reused when every row binding it to what that check reads is this run's
 *    ({@link inputCheckBoundProblems}), and refused by name otherwise (`REMESH_INPUT_CHECK_FILE`,
 *    `REMESH_INPUT_CHECK_BOUND`) before anything is built.
 * 8. **The write**: `--out` receives the revision's files and {@link PROVENANCE_FILE} — spec {@link REMESH_SPEC}:
 *    the request, both versions, every input file's SHA-256, the target before and after, and both checks — with no
 *    path and no clock in it, so a second identical request writes the same bytes.
 *
 * Pure in the sense `src/` is held to: rigc runs as a process, but the process is injected, exactly as
 * `src/build.ts` takes it.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { inspect } from 'node:util';
import { checkStage, gateThroughRigc, type Log, RIGC_MODEL_DOCUMENT, rigStage } from './build.ts';
import {
  type CheckReport, DEFAULT_PACK_SHAPE, DEFAULT_PAGE_EDGES, type PackMode, parsePageSize, rigcRanClause,
  type RigcRunner,
} from './check.ts';
import { loadConfigAndAnimations } from './config.ts';
import { PartsError, problemLine, refuseIfAny } from './errors.ts';
import { scratchConfig } from './meshdraft.ts';
import { type PartsFile } from './parts.ts';
import {
  applyMeshEdit, deltaSourceProblems, deltaTargetProblems, isSha256, meshEditActProblems,
  type MeshEditActValue, meshEditPositionProblems,
} from './remeshdelta.ts';
import { DEFAULT_IDLE_KEYS, type MeshAttachment, rigJsonText, type RigSpec } from './rig.ts';
import {
  REMESH_SPEC, PROVENANCE_FILE, checkScope, type RemeshInput, type ApplyMeshEditActInput, type RemeshPlant,
  type RemeshVersions, type FileTree, type HashRow, type CheckSide, type RemeshProvenance,
  type RemeshResult, type Json, isRecord, sha256, readTree, hashRows, type ParentProvenance,
  provenancePath, carryProvenance, text, bytesOf, encodeMeshEditPayload, meshEditPayloadSha256,
} from './remesh-tree.ts';
import {
  firstDifference, targetAttachment, meshCounts, targetProblems, type Built, readBuilt, rowOf,
  baselineProblems, requestHeldProblems, splice, perturbed, preservedProblems,
} from './remesh-splice.ts';
import {
  INPUT_CHECK_FILE, type InputCheckBinding, inputCheckHashes, inputCheckText, inputCheckReusedLine,
  inputCheckOf, inputCheckMovedProblems, checkSide, checkHeldProblems,
} from './remesh-checks.ts';
import { readMeshRequest, readDeltaRequest, modelAttachmentHash, deltaFrames, inputTreeProblems, pngsOf, textsOf, deltaRow } from './remesh-requests.ts';

export {
  REMESH_SPEC, PROVENANCE_FILE, RIG_TREE_FILES, checkScope, type RemeshInput, type ApplyMeshEditActInput,
  type RemeshPlant, type RemeshVersions, type FileTree, type HashRow, type MeshCounts, type CheckSide,
  type RemeshProvenance, type RemeshResult, sha256, readTree, hashRows, type ParentProvenance,
  carryProvenance, encodeMeshEditPayload, meshEditPayloadSha256,
} from './remesh-tree.ts';
export {
  firstDifference, targetAttachment, meshCounts, targetProblems, type Built, baselineProblems,
  requestHeldProblems, splice, perturbed, preservedProblems,
} from './remesh-splice.ts';
export {
  REVISION_CODES, INPUT_CHECK_SPEC, INPUT_CHECK_FILE, type InputCheckBinding, type InputCheckRecord,
  rigcVersionText, inputCheckBinding, inputCheckHashes, inputCheckText, readInputCheck,
  inputCheckBoundProblems, inputCheckReusedLine, inputCheckOf, inputCheckMovedProblems, checkSide,
  checkHeldProblems,
} from './remesh-checks.ts';
export {
  readMeshRequest, readDeltaRequest, modelAttachmentHash, deltaFrames, inputTreeProblems, GATE_TEXT_FILES,
  pngsOf, textsOf, deltaRow,
} from './remesh-requests.ts';

type ActBinding = Pick<ApplyMeshEditActInput, 'edit' | 'actId' | 'actSourceHash' | 'payloadSha256'>;

interface PreparedMeshEditAct {
  input: Pick<RemeshInput, 'rig' | 'config' | 'parts' | 'part' | 'out'>;
  tree: FileTree;
  act: ActBinding;
}

const PROVENANCE_SPECS = { [PROVENANCE_FILE]: REMESH_SPEC, 'retune.json': 'rig-parts-retune/1' } as const;

function provenanceRecord(bytes: Uint8Array | undefined, source: ParentProvenance['source']): Json | null {
  if (bytes === undefined) return null;
  let value: unknown;
  try { value = JSON.parse(text(bytes)); } catch { return null; }
  return isRecord(value) && value.spec === PROVENANCE_SPECS[source] ? value : null;
}

function revisionBinds(record: Json, rows: HashRow[], source: ParentProvenance['source']): boolean {
  return firstDifference(record.revision, rows.filter(row => row.path !== source)) === null;
}

function storedAct(record: Json | null, actId: string, part: string): Json | null {
  const req = record?.request;
  // Parts writes one editable identity per part: default skin, and slot and attachment both named after the part.
  return record?.spec === REMESH_SPEC && isRecord(req) && req.act_id === actId && req.part === part ? req : null;
}

function refuseAct(object: string, detail: string): never {
  throw new PartsError([{ code: 'REMESH_DELTA_ACT', object, detail }]);
}

function assertActDigest(supplied: string, computed: string): void {
  if (supplied !== computed) throw new PartsError([{ code: 'REMESH_DELTA_DIGEST', object: 'payloadSha256', detail: `is ${supplied}; the canonical edit hashes to ${computed}` }]);
}

function assertStoredAct(req: Json, act: ActBinding, object: string): void {
  if (req.act_source_hash !== act.actSourceHash || req.payload_sha256 !== act.payloadSha256) {
    refuseAct(object, `act "${act.actId}" for "${String(req.part)}" records source hash ${JSON.stringify(req.act_source_hash)} and payload digest ${JSON.stringify(req.payload_sha256)}; received ${act.actSourceHash} and ${act.payloadSha256}; the same act key requires the same binding`);
  }
  if (meshEditActProblems(req.edit, object).length > 0 || meshEditPayloadSha256(req.edit) !== act.payloadSha256) {
    refuseAct(object, `act "${act.actId}" for "${String(req.part)}" does not hold a valid edit matching payload digest ${act.payloadSha256}`);
  }
}

/**
 * A receipt can authorize a replay only over its exact output tree. Follow archived receipts through the
 * hash-bound predecessor trees so a key known to an earlier revision cannot be applied again.
 */
function actReplay(tree: FileTree, rig: string, part: string, act: ActBinding, digest: string): RemeshResult | null {
  const sources = [PROVENANCE_FILE, 'retune.json'] as const;
  const roots = sources.flatMap(source => {
    const record = provenanceRecord(tree.get(source), source);
    return record === null ? [] : [{ path: source, source, record }];
  });
  // Without a matching root request or a parent list to follow, no receipt can authorize this act.
  if (!roots.some(({ record }) => {
    if (storedAct(record, act.actId, part) !== null) return true;
    const input = record.input;
    return isRecord(input) && Array.isArray(input.rig) && Array.isArray(input.provenance) && input.provenance.length > 0;
  })) return null;
  const rows = hashRows(tree);
  const current = roots.find(root => revisionBinds(root.record, rows, root.source));
  if (current === undefined) {
    const unbound = roots.find(root => storedAct(root.record, act.actId, part) !== null);
    if (unbound !== undefined) refuseAct(join(rig, unbound.path), `records act "${act.actId}" for "${part}", but its revision hashes do not bind the current rig files`);
    return null;
  }
  const byPath = new Map(rows.map(row => [row.path, row]));
  const pending: Array<{ path: string; record: Json }> = [current];
  const visited = new Set<string>();
  while (pending.length > 0) {
    const { path, record } = pending.pop()!;
    if (visited.has(path)) continue;
    visited.add(path);
    const req = storedAct(record, act.actId, part);
    if (req !== null) {
      const object = join(rig, path);
      assertStoredAct(req, act, object);
      assertActDigest(act.payloadSha256, digest);
      if (path !== current.path) {
        throw new PartsError([{ code: 'REMESH_DELTA_ACT_SUPERSEDED', object: join(rig, current.path),
          detail: `binds the current revision; act "${act.actId}" for "${part}" was applied on an earlier revision recorded at ${path}; replay requires that revision as the input` }]);
      }
      return { provenance: record as unknown as RemeshProvenance, written: [] };
    }
    const input = record.input;
    if (!isRecord(input) || !Array.isArray(input.rig) || !Array.isArray(input.provenance)) continue;
    for (const ref of input.provenance as unknown[]) {
      if (!isRecord(ref) || (ref.source !== PROVENANCE_FILE && ref.source !== 'retune.json') || !isSha256(ref.sha256)) continue;
      const path = provenancePath(ref.source, ref.sha256);
      const archive = byPath.get(path);
      if (ref.path !== path || archive?.sha256 !== ref.sha256 || archive.bytes !== ref.bytes) continue;
      const previousRows = input.rig as HashRow[];
      if (!previousRows.some(row => row?.path === ref.source && row.sha256 === ref.sha256 && row.bytes === ref.bytes)) continue;
      const parent = provenanceRecord(tree.get(path), ref.source);
      if (parent !== null && revisionBinds(parent, previousRows, ref.source)) pending.push({ path, record: parent });
    }
  }
  return null;
}

/** Validate the in-memory request and inspect the input before a build, scratch directory or output is needed. */
export function prepareMeshEditAct(input: ApplyMeshEditActInput): PreparedMeshEditAct | RemeshResult {
  const { rig, config, parts, part, out, actId, actSourceHash, payloadSha256 } = input;
  const show = (value: unknown): string => inspect(value, { depth: 0, customInspect: false, breakLength: Infinity });
  if (typeof actId !== 'string' || actId.trim() === '') refuseAct('actId', `is ${show(actId)}; a non-empty finalized act ID is required`);
  if (!isSha256(actSourceHash)) refuseAct('actSourceHash', `is ${show(actSourceHash)}; the finalized act source hash must be 64 lowercase hex digits`);
  refuseIfAny(meshEditActProblems(input.edit, 'edit'));
  if (!isSha256(payloadSha256)) throw new PartsError([{ code: 'REMESH_DELTA_DIGEST', object: 'payloadSha256', detail: `is ${show(payloadSha256)}; the canonical edit digest must be 64 lowercase hex digits` }]);
  const payload = encodeMeshEditPayload(input.edit);
  const edit = JSON.parse(payload) as MeshEditActValue;
  const act = { edit, actId, actSourceHash, payloadSha256 };
  const digest = sha256(bytesOf(payload));
  const rigAt = resolve(rig);
  if (!existsSync(rigAt) || !statSync(rigAt).isDirectory()) throw new PartsError([{ code: 'REMESH_INPUT_PRESENT', object: rig, detail: 'is not a directory; the input revision is the directory rig writes' }]);
  const tree = readTree(rigAt);
  if (deltaTargetProblems(edit, part, 'edit').length === 0) {
    const replay = actReplay(tree, rig, part, act, digest);
    if (replay !== null) return replay;
  }
  assertActDigest(payloadSha256, digest);
  return { input: { rig, config, parts, part, out }, tree, act };
}

/**
 * The stage: steps 1–8 of the module header. Writes `input.out` only when every step is green; refuses with every
 * problem of the first step that found one.
 */
export function remeshStage(input: RemeshInput, rigc: RigcRunner, checkBin: string, versions: RemeshVersions, scratch: string, log: Log, plant: RemeshPlant = {}, preparedAct?: PreparedMeshEditAct): RemeshResult {
  const part = input.part;
  const idleKeys = input.idleKeys ?? DEFAULT_IDLE_KEYS;
  const pageEdges = input.pageEdges ?? DEFAULT_PAGE_EDGES;
  const packShape = input.packShape ?? DEFAULT_PACK_SHAPE;
  const pageSize = parsePageSize(input.pageSize);
  const mode: PackMode = { pageEdges, packShape, ...(pageSize === undefined ? {} : { pageSize }) };
  // 1. The input, the out and the request.
  const outAt = resolve(input.out);
  const rigAt = resolve(input.rig);
  if (existsSync(outAt)) throw new PartsError([{ code: 'REMESH_OUT_FRESH', object: input.out, detail: 'exists; a revision is written into a new directory, never over the input or an earlier revision' }]);
  if (!existsSync(rigAt) || !statSync(rigAt).isDirectory()) throw new PartsError([{ code: 'REMESH_INPUT_PRESENT', object: input.rig, detail: 'is not a directory; the input revision is the directory rig writes' }]);
  if (outAt.startsWith(`${rigAt}${sep}`)) throw new PartsError([{ code: 'REMESH_OUT_FRESH', object: input.out, detail: `is inside the input ${input.rig}; a revision is written beside the input, never into it` }]);
  const tree = preparedAct?.tree ?? readTree(rigAt);
  refuseIfAny(inputTreeProblems(tree, input.rig));
  if (preparedAct === undefined && (input.mesh === undefined) === (input.delta === undefined)) throw new Error('remeshStage: exactly one of mesh, delta is required');
  const recorded = inputCheckOf(input, rigAt, tree, pageEdges, packShape, versions.parts, rigc, 'remesh', pageSize);
  const meshReq = input.mesh === undefined ? null : readMeshRequest(input.mesh);
  const deltaReq = input.delta === undefined ? null : readDeltaRequest(input.delta);
  const configText = readFileSync(input.config, 'utf8');
  const { config: cfg } = loadConfigAndAnimations(input.config);
  const inRig = JSON.parse(text(tree.get('rig.json') as Uint8Array)) as Json;
  const inMotionText = text(tree.get('motion.json') as Uint8Array);
  const inReport = JSON.parse(text(tree.get('mesh_report.json') as Uint8Array)) as Json[];
  // 2. The target.
  refuseIfAny(targetProblems(inRig, JSON.parse(inMotionText) as Json, cfg.meshes, part));
  const before = meshCounts(targetAttachment(inRig, part));
  let candAtt: unknown;
  let candRow: Json;
  let reproduced: string[];
  let deltaRequest: RemeshProvenance['request'] | null = null;
  if (meshReq !== null) {
    const meshPath = input.mesh as string;
    // The request is the config's to judge: spliced in and loaded, before anything is built.
    const candConfig = scratchConfig(input.config, configText, join(scratch, 'candidate'), new Map([[part, meshReq.entry]]));
    loadConfigAndAnimations(candConfig);
    const auto = 'auto' in meshReq.entry;
    const build = (name: string, config: string): Built => {
      const out = join(scratch, name, 'rig');
      rigStage({ config, parts: input.parts, out, idleKeys, pageEdges, packShape, ...(pageSize === undefined ? {} : { pageSize }) }, rigc, join(scratch, name, 'gate'), (l) => log(`[${name}:rig] ${l}`));
      return readBuilt(out, part);
    };
    // 3. The baseline.
    log(`rig-parts remesh: ${part} of ${input.rig}, ${tree.size} file(s); the baseline is the config as written`);
    let base: Built;
    try {
      base = build('baseline', scratchConfig(input.config, configText, join(scratch, 'baseline'), new Map()));
    } catch (err) {
      if (!(err instanceof PartsError)) throw err;
      throw new PartsError(err.problems.map((p) => ({ code: 'REMESH_BASELINE_MISMATCH', object: `${input.config} as written`, detail: `does not build, so it cannot reproduce the input: ${problemLine(p)}` })));
    }
    refuseIfAny(baselineProblems({ rig: inRig, motionText: inMotionText, report: inReport, image: tree.get(`images/${part}.png`) }, base, part, auto));
    log(`  baseline: the config as written reproduces the input's ${part} (attachment, image, report row) and its bones${auto ? ' and motion' : ''}`);
    // 4. The candidate.
    let cand: Built;
    try {
      cand = build('candidate', candConfig);
    } catch (err) {
      if (!(err instanceof PartsError)) throw err;
      throw new PartsError(err.problems.map((p) => ({ code: 'REMESH_CANDIDATE_REFUSED', object: `the request's meshes.${part} (${meshPath})`, detail: `the producer refuses it, nothing is written: ${problemLine(p)}` })));
    }
    refuseIfAny(requestHeldProblems(base, cand, part));
    const row = rowOf(cand.report, part);
    if (row === undefined) throw new Error(`remesh: the candidate build wrote no mesh_report row for "${part}"`);
    candAtt = targetAttachment(cand.rig, part);
    candRow = row;
    reproduced = [`skins.default.${part}.${part}`, `images/${part}.png`, `mesh_report.json row "${part}"`, 'bones', ...(auto ? ['motion.json'] : [])];
  } else {
    // 3–4 on the delta path (issue #526): no config entry to build, so the baseline is the input itself, held to the
    // delta by its source counts and its source.hash, and the candidate is the delta replayed over the input's mesh.
    const act = preparedAct?.act;
    const deltaPath = act === undefined ? input.delta as string : 'edit';
    const doc = act?.edit ?? deltaReq!.doc;
    const inAtt = targetAttachment(inRig, part) as MeshAttachment;
    const sourceProblems = deltaSourceProblems(doc, part, inAtt, deltaPath);
    if (act === undefined) refuseIfAny(sourceProblems);
    log(`rig-parts remesh: ${part} of ${input.rig}, ${tree.size} file(s); the request is a mesh edit of ${doc.ops.length} op(s), the baseline is the input itself`);
    let model = null as string | null;
    const inGate = gateThroughRigc(pngsOf(tree), textsOf(tree, plant.unfilteredGateTexts === true), rigc, join(scratch, 'gate-input'), mode, (dir) => {
      const p = join(dir, RIGC_MODEL_DOCUMENT);
      model = existsSync(p) ? readFileSync(p, 'utf8') : null;
    });
    const gateProblems = inGate.filter((g) => g.status !== 0).map((g) => ({ code: 'REMESH_RIGC_GREEN', object: `rigc ${g.label} over the input`, detail: `exited ${g.status}${g.lines.length > 0 ? `: ${g.lines.map((l) => l.trim()).join(' | ')}` : ''}${rigcRanClause(g)}; the delta's source.hash is read off the input's own build, and nothing was written` }));
    if (gateProblems.length > 0) sourceProblems.push(...gateProblems);
    else if (model === null) sourceProblems.push({ code: 'REMESH_DELTA_SOURCE', object: `rigc's build over the input`, detail: `wrote no ${RIGC_MODEL_DOCUMENT}, so the delta's source.hash cannot be verified; nothing was written` });
    else {
      const hash = modelAttachmentHash(model, part);
      const displayHash = (digest: string): string => act === undefined ? `${digest.slice(0, 16)}…` : digest;
      if (hash !== doc.source.hash) {
        sourceProblems.push({ code: 'REMESH_DELTA_SOURCE', object: `${deltaPath} source.hash`, detail: `is ${displayHash(doc.source.hash)}; the input's ${part} in its ${RIGC_MODEL_DOCUMENT} hashes to ${hash === null ? 'nothing (no such entry)' : displayHash(hash)} — the delta was drawn over another mesh` });
      } else if (sourceProblems.length === 0) {
        log(`  source: ${part}'s entry in the input's ${RIGC_MODEL_DOCUMENT} hashes to ${hash.slice(0, 16)}…, the delta's source.hash; counts v=${before.vertices} t=${before.triangles} hull=${before.hull} as it states`);
      }
    }
    if (act === undefined) refuseIfAny(sourceProblems);
    const partsPath = join(input.parts, 'parts.json');
    let partsFile: PartsFile | undefined;
    try {
      const value = JSON.parse(readFileSync(partsPath, 'utf8')) as PartsFile;
      if (act !== undefined && (!Array.isArray(value?.parts) || !Array.isArray(value.rig_size))) throw new Error('requires a parts array and a rig_size pair');
      partsFile = value;
    } catch (err) {
      if (act === undefined || !(err instanceof Error)) throw err;
      sourceProblems.push({ code: 'REMESH_DELTA_SOURCE', object: partsPath, detail: `cannot read the Parts placement: ${err.message}` });
    }
    const rec = partsFile?.parts.find((p) => p?.name === part);
    if (partsFile !== undefined && rec === undefined) sourceProblems.push({ code: 'REMESH_DELTA_SOURCE', object: `${input.parts}/parts.json`, detail: `names no part "${part}"; its box is where rig placed the image, which the delta's crop px are read against` });
    if (act !== undefined) {
      const { width, height } = act.edit.source.frame;
      const rigFrame = (inRig as unknown as RigSpec).skeleton;
      const partFrame = partsFile?.rig_size;
      if (width !== rigFrame?.width || height !== rigFrame?.height || (partFrame !== undefined && (partFrame.length !== 2 || width !== partFrame[0] || height !== partFrame[1]))) {
        sourceProblems.push({ code: 'REMESH_DELTA_SOURCE', object: 'edit source.frame', detail: `is ${width}×${height} px; requires the input rig size (${rigFrame?.width}×${rigFrame?.height} px)${partFrame === undefined ? '' : ` and Parts placement frame (${partFrame.join('×')} px)`}` });
      }
      if (rec !== undefined) {
        if (Number.isFinite(rec.x) && Number.isFinite(rec.y)) sourceProblems.push(...meshEditPositionProblems({ attachment: inAtt, box: [rec.x, rec.y] }, act.edit.source.positions, deltaPath));
        else sourceProblems.push({ code: 'REMESH_DELTA_SOURCE', object: `${partsPath} part "${part}"`, detail: `has box origin (${rec.x}, ${rec.y}); finite x and y are required` });
      }
    }
    if (partsFile === undefined || rec === undefined || sourceProblems.length > 0) throw new PartsError(sourceProblems);
    const world = deltaFrames(inRig, `${input.rig}/rig.json`, plant.unexpandedStops === true);
    if (Array.isArray(world)) throw new PartsError(world);
    const r = applyMeshEdit({ part, attachment: inAtt, box: [rec.x, rec.y], rigSize: [partsFile.rig_size[0], partsFile.rig_size[1]], world }, doc, deltaPath, plant.delta);
    if (Array.isArray(r)) throw new PartsError(r);
    const row = rowOf(inReport, part);
    if (row === undefined) throw new PartsError([{ code: 'REMESH_DELTA_SOURCE', object: `${input.rig}/mesh_report.json`, detail: `holds no row "${part}"; the delta's row is the input's with its counts recomputed` }]);
    candAtt = r.attachment;
    candRow = deltaRow(row, r.attachment);
    const { ops, ...applied } = r.applied;
    log(`  delta: ${ops} op(s) — moved ${applied.moved}, added ${applied.added}, removed ${applied.removed}, constrained ${applied.constrained}; ${r.untouched.length} source vertex(es) untouched; interior edges not locally Delaunay ${r.delaunay.before} -> ${r.delaunay.after}`);
    reproduced = ['none built: the delta path builds no config entry, so the baseline is the input itself, held to the delta by source.vertexCount, source.triangleCount, source.hullLength and source.hash'];
    const measured = { ops, applied, idle_keys: idleKeys, page_edges: pageEdges, pack_shape: packShape };
    if (act === undefined) {
      const { doc, bytes } = deltaReq!;
      deltaRequest = { part, delta: doc, delta_sha256: sha256(bytes), ...measured };
    } else {
      deltaRequest = { part, edit: act.edit, act_id: act.actId, act_source_hash: act.actSourceHash, payload_sha256: act.payloadSha256, ...measured };
    }
  }
  const after = meshCounts(candAtt);
  // 5–6. The splice and the preserve assertion.
  let revision = splice(tree, part, candAtt, candRow);
  if (plant.perturb !== undefined) revision = perturbed(revision, plant.perturb);
  if (plant.skipPreserve !== true) refuseIfAny(preservedProblems(tree, revision, part));
  const spliced = ['rig.json', 'mesh_report.json'];
  const identical = [...tree.keys()].filter((k) => !spliced.includes(k));
  log(`  ${part}: v=${before.vertices} t=${before.triangles} hull=${before.hull} -> v=${after.vertices} t=${after.triangles} hull=${after.hull}`);
  log(`  preserved: ${identical.filter((p) => p !== PROVENANCE_FILE && !(input.recordInputCheck === true && p === INPUT_CHECK_FILE)).length} file(s) byte-identical to the input; rig.json identical outside skins.default.${part}.${part}; mesh_report.json identical but the "${part}" row`);
  // 7. The gate and check.
  const gate = gateThroughRigc(pngsOf(revision), textsOf(revision, plant.unfilteredGateTexts === true), rigc, join(scratch, 'gate'), mode);
  for (const g of gate) {
    log(`  rigc ${g.label}, the revision: exit ${g.status}`);
    for (const l of g.lines) log(`    ${l.trim()}`);
  }
  refuseIfAny(gate.filter((g) => g.status !== 0).map((g) => ({ code: 'REMESH_RIGC_GREEN', object: `rigc ${g.label} over the revision`, detail: `exited ${g.status}${g.lines.length > 0 ? `: ${g.lines.map((l) => l.trim()).join(' | ')}` : ''}${rigcRanClause(g)}; exit 0 is required before anything is written, and nothing was` })));
  const staged = join(scratch, 'revision');
  for (const [k, b] of revision) {
    mkdirSync(dirname(join(staged, k)), { recursive: true });
    writeFileSync(join(staged, k), b);
  }
  const checkOf = (rig: string, name: string): CheckReport =>
    checkStage({ rig, parts: input.parts, out: join(scratch, name), pageEdges, packShape, ...(pageSize === undefined ? {} : { pageSize }), ...(input.requirements === undefined ? {} : { requirements: input.requirements }) }, rigc, checkBin, (l) => log(`[${name}] ${l}`));
  if (recorded.reused !== null) log(inputCheckReusedLine(input.inputCheck as string, recorded.binding as InputCheckBinding));
  let inSide: CheckSide;
  if (recorded.reused !== null) inSide = recorded.reused;
  else {
    plant.beforeInputCheck?.();
    inSide = checkSide(checkOf(rigAt, 'check-input'));
    if (recorded.binding !== null) refuseIfAny(inputCheckMovedProblems(recorded.binding, input, rigAt, 'remesh'));
  }
  const revCheck = checkOf(staged, 'check-revision');
  const sides = { input: inSide, revision: checkSide(revCheck) };
  refuseIfAny(checkHeldProblems(sides.input, sides.revision, revCheck.problems));
  const scope = checkScope(sides.revision.physics);
  log(`  check: input ${sides.input.pass ? 'PASS' : `FAIL (${sides.input.not_met.join(', ')})`}, revision ${sides.revision.pass ? 'PASS' : `FAIL (${sides.revision.not_met.join(', ')})`}, the same ${sides.revision.measured.length} bar(s) measured; ${scope}`);
  // 8. The write. Previous root records are metadata, preserved separately after the rig hold.
  const lineage = carryProvenance(tree, revision, PROVENANCE_FILE);
  revision = lineage.revision;
  if (input.recordInputCheck === true) revision.set(INPUT_CHECK_FILE, new TextEncoder().encode(inputCheckText(recorded.binding as InputCheckBinding, sides.input)));
  revision = new Map([...revision].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  const provenance: RemeshProvenance = {
    spec: REMESH_SPEC,
    request: deltaRequest ?? { part, mesh: (meshReq as { entry: Json }).entry, mesh_sha256: sha256((meshReq as { bytes: Uint8Array }).bytes), idle_keys: idleKeys, page_edges: pageEdges, pack_shape: packShape },
    versions,
    input: { rig: hashRows(tree), config_sha256: sha256(bytesOf(configText)), parts_json_sha256: sha256(new Uint8Array(readFileSync(join(input.parts, 'parts.json')))), ...(lineage.parents.length === 0 ? {} : { provenance: lineage.parents }) },
    baseline: {
      reproduced,
      not_compared: 'every other attachment, image and report row: carried over from the input as bytes, whether or not the config reproduces it',
    },
    target: { before, after },
    preserved: { identical: identical.filter((p) => p !== PROVENANCE_FILE && !(input.recordInputCheck === true && p === INPUT_CHECK_FILE)), spliced },
    revision: hashRows(revision),
    check: { ...sides, scope },
  };
  const written: string[] = [];
  mkdirSync(outAt, { recursive: true });
  for (const [k, b] of revision) {
    mkdirSync(dirname(join(outAt, k)), { recursive: true });
    writeFileSync(join(outAt, k), b);
    written.push(k);
  }
  writeFileSync(join(outAt, PROVENANCE_FILE), rigJsonText(provenance));
  written.push(PROVENANCE_FILE);
  if (input.recordInputCheck === true) {
    log(`  recorded: the input's check in ${INPUT_CHECK_FILE}, bound by ${inputCheckHashes(recorded.binding as InputCheckBinding)} sha256 row(s); pass it as --input-check to a later remesh or retune of ${input.rig}`);
  }
  log('  file                                     sha256 (input)     sha256 (revision)');
  const inHash = new Map(hashRows(tree).map((r) => [r.path, r.sha256]));
  for (const r of provenance.revision) log(`  ${r.path.padEnd(40)} ${(inHash.get(r.path) ?? 'absent').slice(0, 16)}   ${r.sha256.slice(0, 16)}${inHash.get(r.path) === r.sha256 ? '' : '  (spliced)'}`);
  log(`rig-parts remesh: wrote ${written.length} file(s) under ${input.out}, the provenance in ${PROVENANCE_FILE}`);
  rmSync(staged, { recursive: true, force: true });
  return { provenance, written };
}
