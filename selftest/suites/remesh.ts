import { counter, section } from '../support.ts';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { syntheticPolicy } from '../../fixtures/automesh.ts';
import { withPolicyMotion } from '../../fixtures/automotion.ts';
import {
  DRAFT_COARSE_GRID, DRAFT_CONTOUR_MARK, DRAFT_FIGURE, draftConfig, draftImages, draftParts,
  writeDraftFixture, writeDraftFixtureWithContour,
} from '../../fixtures/meshdraft.ts';
import { block } from '../../fixtures/rig.ts';
import { RIGC_MODEL_DOCUMENT, rigStage } from '../../src/build.ts';
import type { RigcRunner } from '../../src/check.ts';
import { contourTopologyProblems, GRID } from '../../src/contour.ts';
import { type BoneTransform, computeExactFrameTransforms } from '../../src/coords.ts';
import { type PartsError, problemLine } from '../../src/errors.ts';
import type { PartsFile } from '../../src/parts.ts';
import type { Raster } from '../../src/raster/index.ts';
import type { ApplyMeshEditActInput } from '../../src/remesh-api.ts';
import {
  type Built, checkHeldProblems, type CheckSide, deltaFrames, deltaRow, encodeMeshEditPayload, firstDifference, INPUT_CHECK_FILE,
  INPUT_CHECK_SPEC, inputCheckBinding, inputCheckBoundProblems, inputCheckOf, inputCheckText,
  meshEditPayloadSha256, modelAttachmentHash, prepareMeshEditAct, PROVENANCE_FILE, readInputCheck, type RemeshInput, type RemeshPlant,
  type RemeshProvenance, type RemeshResult, remeshStage, requestHeldProblems, targetAttachment, targetProblems,
} from '../../src/remesh.ts';
import {
  applyMeshEdit, type DeltaInput, MESH_EDIT_SCHEMA, type MeshEditActValue, meshEditActProblems,
  type MeshEditDocument, meshEditPositionProblems, readMeshEdit, type Vec,
} from '../../src/remeshdelta.ts';
import { retuneStage } from '../../src/retune.ts';
import { type MeshAttachment, PAD, rigJsonText, type RigSpec } from '../../src/rig.ts';
import { runRemeshGateCopyChecks } from '../../tools/check_revision_chain.ts';
import type { RemeshSuiteDependencies } from '../../selftest.ts';

/**
 * The suite's own reading of what a revision moved, written apart from `src/remesh.ts` so the preserve assertion's
 * mutant has a second reader (issue #495, bar 4): every file's SHA-256, every attachment of `rig.json` and every row of
 * `mesh_report.json` compared, the target's attachment and row skipped. Returns what moved, by name.
 */
function remeshMoves(
  revisionArchiveMoves: RemeshSuiteDependencies['revisionArchiveMoves'],
  inDir: string,
  revDir: string,
  part: string,
): string[] {
  const files = (root: string): Map<string, string> => {
    const out = new Map<string, string>();
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else out.set(p.slice(root.length + 1), createHash('sha256').update(readFileSync(p)).digest('hex'));
      }
    };
    walk(root);
    return out;
  };
  const a = files(inDir);
  const b = files(revDir);
  const moved: string[] = [];
  const archives = revisionArchiveMoves(a, b, PROVENANCE_FILE, moved);
  for (const [k, h] of a) if (k !== 'rig.json' && k !== 'mesh_report.json' && k !== PROVENANCE_FILE && b.get(k) !== h) moved.push(k);
  for (const k of b.keys()) if (!a.has(k) && k !== PROVENANCE_FILE && !archives.has(k)) moved.push(k);
  if (!b.has('rig.json')) return [...moved, 'rig.json'];
  type Skins = Record<string, Record<string, Record<string, unknown>>>;
  const ra = JSON.parse(readFileSync(join(inDir, 'rig.json'), 'utf8')) as Record<string, unknown>;
  const rb = JSON.parse(readFileSync(join(revDir, 'rig.json'), 'utf8')) as Record<string, unknown>;
  for (const k of Object.keys(ra)) if (k !== 'skins' && JSON.stringify(ra[k]) !== JSON.stringify(rb[k])) moved.push(`rig.json ${k}`);
  for (const [skin, slots] of Object.entries(ra.skins as Skins)) {
    for (const [slot, atts] of Object.entries(slots)) {
      for (const [name, att] of Object.entries(atts)) {
        if (skin === 'default' && slot === part && name === part) continue;
        if (JSON.stringify(att) !== JSON.stringify((rb.skins as Skins)[skin]?.[slot]?.[name])) moved.push(`skins.${skin}.${slot}.${name}`);
      }
    }
  }
  const rows = (d: string): Array<Record<string, unknown>> => JSON.parse(readFileSync(join(d, 'mesh_report.json'), 'utf8')) as Array<Record<string, unknown>>;
  const rowsB = rows(revDir);
  for (const r of rows(inDir)) if (r.part !== part && JSON.stringify(r) !== JSON.stringify(rowsB.find((x) => x.part === r.part))) moved.push(`row ${String(r.part)}`);
  return moved;
}

/** Independent encoding of the signed digest domain: sorted object keys, array order, ECMAScript JSON scalars. */
function meshEditDigestBytes(edit: unknown): string {
  const ordered = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(ordered);
    if (typeof value !== 'object' || value === null) return value;
    const obj = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(obj).sort().map((key) => [key, ordered(obj[key])]));
  };
  return JSON.stringify(ordered(edit));
}

function remeshDeltaBoundaryCases(say: ReturnType<typeof counter>['say']): void {
  const input = (): DeltaInput => ({
    part: 'square', box: [PAD, PAD], rigSize: [16, 16],
    world: new Map([['root', { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0, worldRotation: 0 }]]),
    attachment: {
      type: 'mesh', image: 'square.png', width: 8, height: 8, hull: 4,
      uvs: [0, 0, 0, 1, 1, 1, 1, 0], triangles: [0, 1, 2, 0, 2, 3],
      weights: [[-8, 16], [-8, 8], [0, 8], [0, 16]].map(([x, y]) => [{ bone: 'root', x, y, weight: 1 }]),
    },
  });
  const source = { vertexCount: 4, triangleCount: 2, hullLength: 4, hash: '0'.repeat(64) };
  const legacy = (ops: MeshEditDocument['ops']): MeshEditDocument => ({
    schema: MESH_EDIT_SCHEMA, slot: 'square', skin: 'default', attachment: 'square',
    basis: 'setup', units: 'crop px', preview: 'producer retriangulates', source, ops,
  });
  const signed = (ops: MeshEditDocument['ops']): MeshEditActValue => ({
    slot: 'square', skin: 'default', attachment: 'square', basis: 'setup', ops,
    source: { ...source, frame: { width: 16, height: 16 }, positions: [[0, 0], [0, 8], [8, 8], [8, 0]] },
  });
  const split = (a: number, b: number): MeshEditDocument['ops'] => [{ op: 'add', at: [4, 4], onEdge: [a, b] }];
  const move = (x: number): MeshEditDocument['ops'] => [{ op: 'move', v: 0, from: [x, 0], to: [1, 1] }];
  const read = (ops: MeshEditDocument['ops']) => readMeshEdit(JSON.stringify(legacy(ops)), 'edit');
  const apply = (ops: MeshEditDocument['ops'], target = input()) => applyMeshEdit(target, legacy(ops), 'edit');
  const run = (action: () => ReturnType<typeof applyMeshEdit>): string => {
    try {
      const result = action();
      return Array.isArray(result) ? result.map(p => `${p.code} at ${p.object}`).join('; ') : 'replayed';
    } catch (err) {
      return `threw ${err instanceof Error ? err.name : String(err)}`;
    }
  };
  const named = (problems: ReturnType<typeof meshEditActProblems>, code: string, object: string): boolean =>
    problems.length === 1 && problems[0].code === code && problems[0].object === object;

  const distinct = read(split(0, 2));
  const repeated = read(split(0, 0));
  const signedRepeated = meshEditActProblems(signed(split(0, 0)), 'edit');
  say('RM1855_SPLIT_REQUIRES_DISTINCT_ENDPOINTS',
    distinct.doc !== null && meshEditActProblems(signed(split(0, 2)), 'edit').length === 0 &&
      repeated.doc === null && named(repeated.problems, 'REMESH_DELTA_OP', 'edit ops[0]') &&
      named(signedRepeated, 'REMESH_DELTA_OP', 'edit ops[0]'),
    `legacy ${repeated.problems.map(p => p.code).join(', ')}; signed ${signedRepeated.map(p => p.code).join(', ')}`,
    'a split must name two distinct endpoints in either edit form');

  const free = signed([{ op: 'add', at: [2, 3] }]);
  const add = free.ops[0];
  const before = meshEditActProblems(free, 'edit');
  const inherited = Object.getOwnPropertyDescriptor(Object.prototype, 'onEdge');
  let inheritedResult: string;
  try {
    Object.defineProperty(Object.prototype, 'onEdge', {
      configurable: true, get() { throw new Error('read an inherited field'); },
    });
    inheritedResult = meshEditActProblems(free, 'edit').map(p => p.code).join(', ');
  } catch (err) {
    inheritedResult = err instanceof Error ? err.message : String(err);
  } finally {
    if (inherited === undefined) Reflect.deleteProperty(Object.prototype, 'onEdge');
    else Object.defineProperty(Object.prototype, 'onEdge', inherited);
  }
  Object.defineProperty(add, 'onEdge', { value: undefined, enumerable: true });
  const ownUndefined = meshEditActProblems(free, 'edit');
  say('RM1856_SIGNED_SPLIT_FIELD_MUST_BE_OWN_DATA',
    before.length === 0 && inheritedResult === '' && named(ownUndefined, 'REMESH_DELTA_OP', 'edit ops[0]'),
    `inherited ${inheritedResult || 'ignored'}; explicit undefined ${ownUndefined.map(p => p.code).join(', ')}`,
    'a free edit reads only its own optional fields and explicit signed data must have their declared shape');

  const sparse = move(0);
  Reflect.deleteProperty(sparse, 0);
  const opResults = [run(() => apply(sparse)), run(() => apply(move(NaN)))];
  const good = apply(move(0));
  say('RM1857_REPLAY_REQUIRES_DENSE_FINITE_OPS',
    !Array.isArray(good) && good.attachment.uvs[0] === 0.125 && good.attachment.weights[0][0].x === -7 &&
      opResults.every(p => p === 'REMESH_DELTA_OP at edit ops[0]'), opResults.join('; '),
    'a valid move rebinds its vertex and neither a sparse op nor NaN may bypass replay');

  const liveEdge = apply([{ op: 'edge', a: 0, b: 2 }]);
  const deadRefs = [apply([{ op: 'remove', v: 4 }]), apply([{ op: 'edge', a: 4, b: 2 }]), apply([{ op: 'edge', a: 0, b: 4 }])];
  say('RM1861_REMOVE_AND_CONSTRAIN_REQUIRE_LIVE_VERTICES',
    !Array.isArray(liveEdge) && liveEdge.applied.constrained === 1 &&
      deadRefs.every(p => Array.isArray(p) && named(p, 'REMESH_DELTA_OP', 'edit ops[0]') && p[0].detail.includes('vertex 4, which is out of range')),
    deadRefs.map(p => Array.isArray(p) ? p[0]?.detail : 'replayed').join('; '),
    'Removal and both constraint endpoints must resolve before examining the triangle fan or searching for crossing edges.');

  const missing = input();
  Reflect.deleteProperty(missing.attachment.weights, 1);
  const nonfinite = input();
  nonfinite.attachment.weights[0][0].x = NaN;
  const singular = input();
  singular.world = new Map([['root', { a: 0, b: 0, c: 0, d: 1, worldX: 0, worldY: 0, worldRotation: 0 }]]);
  const bindingResults = [missing, nonfinite, singular].map(target => run(() => apply(move(0), target)));
  say('RM1858_REPLAY_NAMES_INVALID_SOURCE_BINDINGS',
    !Array.isArray(good) &&
      bindingResults[0] === 'REMESH_DELTA_SOURCE at rig.json skins.default.square.square weights[1]' &&
      bindingResults[1] === 'REMESH_DELTA_SOURCE at rig.json skins.default.square.square weights[0][0]' &&
      bindingResults[2] === "REMESH_DELTA_SOURCE at square's weights", bindingResults.join('; '),
    'replay compares and rebinds finite coordinates only when the source row and setup frame can supply them');

  const missingIndex = input();
  missingIndex.attachment.triangles[2] = 99;
  const repeatedTriangle = input();
  repeatedTriangle.attachment.triangles = [0, 1, 2, 0, 1, 2];
  const extreme = input();
  extreme.attachment.height = Number.MAX_VALUE;
  const topologyResults = [missingIndex, repeatedTriangle, extreme].map(target => run(() => apply([], target)));
  say('RM1859_REPLAY_CHECKS_TRIANGLE_REFS_AND_GRID_BEFORE_PREDICATES',
    !Array.isArray(good) &&
      topologyResults[0] === 'REMESH_DELTA_TOPOLOGY at rig.json skins.default.square.square triangle 0' &&
      topologyResults[1] === 'REMESH_DELTA_TOPOLOGY at rig.json skins.default.square.square triangle 1' &&
      topologyResults[2] === 'REMESH_DELTA_TOPOLOGY at rig.json skins.default.square.square vertex 1', topologyResults.join('; '),
    'valid source triangles each own one side of an edge and only name live vertices on the bounded predicate grid');

  const orphan = input();
  orphan.attachment.uvs.push(0.5, 0.5);
  orphan.attachment.weights.push([{ bone: 'root', x: -4, y: 12, weight: 1 }]);
  const massless = input();
  for (const [weight] of massless.attachment.weights) weight.weight = 0;
  const removed: MeshEditDocument['ops'] = [{ op: 'remove', v: 4 }];
  const incidence = run(() => apply(removed, orphan));
  const mass = run(() => apply(split(0, 2), massless));
  say('RM1860_REPLAY_REQUIRES_A_VERTEX_FAN_AND_BLEND_MASS',
    run(() => apply([...split(0, 2), ...removed])) === 'replayed' &&
      incidence === 'REMESH_DELTA_OP at edit ops[0]' && mass === 'REMESH_DELTA_OP at edit ops[0]',
    `missing fan ${incidence}; zero mass ${mass}`,
    'a split and removal consume an existing triangle fan and nonzero interpolated shares');
}

function runRemeshCases(
  {
    checkSideDrift, codes, draftPathFixture, readJsonFile, refusals, REMESH_GRID_REQUEST,
    revisionRowsAgree, runCli, suiteRigc, temp, treeDigest, writeRigFixture,
  }: RemeshSuiteDependencies,
  remeshMoves: (inDir: string, revDir: string, part: string) => string[],
): number {
  section('remesh: one part of a gated rig re-fitted under a requested entry, every other byte kept, a new revision (issue #495)');
  const { say, bad } = counter();
  remeshDeltaBoundaryCases(say);
  const root = temp('remesh');
  const rigc = suiteRigc();
  const runner: RigcRunner = (args) => {
    const r = spawnSync(rigc, [...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
    return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };
  const versions = { parts: 'selftest', rigc: 'selftest' };
  try {
    // The input: the mesh-draft fixture with its mark meshed as an outline, so the rig holds two meshes — the strip, the
    // target, and the mark, its neighbour — built by the rig stage as `rig` writes it.
    const fx = writeDraftFixtureWithContour(join(root, 'fx'), DRAFT_COARSE_GRID);
    const input = join(root, 'input');
    rigStage({ config: fx.config, parts: fx.parts, out: input }, runner, join(root, 'input-gate'), () => {});
    const request = (name: string, entry: unknown): string => {
      const p = join(root, `${name}.json`);
      writeFileSync(p, `${JSON.stringify(entry)}\n`);
      return p;
    };
    const stage = (name: string, mesh: string, over: Partial<RemeshInput> = {}, plant: RemeshPlant = {}): { e: PartsError | null; out: string; log: string[]; r: RemeshResult | null } => {
      const out = join(root, `out-${name}`);
      const log: string[] = [];
      let r: RemeshResult | null = null;
      const e = refusals(() => (r = remeshStage({ rig: input, config: fx.config, parts: fx.parts, part: 'strip', mesh, out, ...over }, runner, rigc, versions, join(root, `scratch-${name}`), (l) => log.push(l), plant)));
      return { e, out: over.out ?? out, log, r };
    };
    const inputDigest = treeDigest(input);
    const strip = (dir: string): string => JSON.stringify((JSON.parse(readFileSync(join(dir, 'rig.json'), 'utf8')) as { skins: { default: Record<string, Record<string, unknown>> } }).skins.default.strip.strip);

    const paths34 = draftPathFixture(join(root, 'paths34'));
    const pathRun34 = stage('paths34', request('paths34-grid', REMESH_GRID_REQUEST), { config: paths34.config, parts: paths34.parts });
    say(
      'RM34_RELATIVE_CONFIG_FILES_SURVIVE_THE_REMESH_REBUILD',
      pathRun34.e === null && existsSync(join(pathRun34.out, PROVENANCE_FILE)),
      `stage ${pathRun34.e?.problems.map(problemLine).join(' | ') ?? 'green'}; ${pathRun34.log.slice(-3).join(' | ')}`,
      'issue #997: requirements, imported animations and a control pose resolve beside the source config through remesh',
    );

    // RM01 — the positive control, through the CLI: the strip re-fitted on a lattice of 12, everything else the input's.
    const gridReq = request('grid', REMESH_GRID_REQUEST);
    const out1 = join(root, 'cli-out');
    const run1 = runCli(['remesh', '--rig', input, '--config', fx.config, '--parts', fx.parts, '--part', 'strip', '--mesh', gridReq, '--out', out1]);
    const moves1 = existsSync(out1) ? remeshMoves(input, out1, 'strip') : ['nothing written'];
    const prov1 = readJsonFile(join(out1, PROVENANCE_FILE)) as RemeshProvenance | null;
    const hashLines1 = run1.out.split('\n').filter((l) => /^ {2}\S+ +[0-9a-f]{16} {3}[0-9a-f]{16}/.test(l));
    say(
      'RM01_A_GRID_REQUEST_REMESHES_THE_STRIP_AND_EVERY_OTHER_BYTE_IS_THE_INPUTS',
      run1.status === 0 &&
        moves1.length === 0 &&
        strip(out1) !== strip(input) &&
        prov1?.target.before.triangles !== prov1?.target.after.triangles &&
        prov1?.check.revision.pass === true &&
        prov1.check.input.measured.join() === prov1.check.revision.measured.join() &&
        hashLines1.length === readdirSync(input).length - 1 + readdirSync(join(input, 'images')).length &&
        hashLines1.filter((l) => l.endsWith('(spliced)')).length === 2 &&
        run1.out.includes('the revision: exit 0') &&
        treeDigest(input) === inputDigest,
      `exit ${run1.status}; moved outside the strip: ${moves1.join(', ') || 'nothing'}; strip t ${prov1?.target.before.triangles} -> ${prov1?.target.after.triangles}; check ${prov1?.check.revision.pass} over ${prov1?.check.revision.measured.length} bar(s); ${hashLines1.length} hash line(s), ${hashLines1.filter((l) => l.endsWith('(spliced)')).length} spliced`,
      'issue #495 bar 1: the target\'s mesh changes, every other file is byte-identical to the input (read here by the suite\'s own hashes, not the stage\'s), rigc\'s gate and check are green with the input\'s bars, the hash table is printed, and the input is untouched',
    );

    // Issue #531: the first revision is the next input, with a config reproducing its requested lattice.
    const chainConfig = JSON.parse(readFileSync(fx.config, 'utf8')) as { meshes: Record<string, unknown> };
    chainConfig.meshes.strip = REMESH_GRID_REQUEST;
    const chainConfigPath = join(root, 'fx', 'config-chain.json');
    writeFileSync(chainConfigPath, JSON.stringify(chainConfig));
    const chainA = stage('chain-a', gridReq, { rig: out1, config: chainConfigPath, recordInputCheck: true });
    const chainB = stage('chain-b', gridReq, { rig: out1, config: chainConfigPath, recordInputCheck: true });
    say('RM698_A_REMESH_OF_A_REVISION_RECOVERS_THE_PARENT_AND_HASHES_THE_WRITTEN_TREE_DETERMINISTICALLY',
      run1.status === 0 && chainA.e === null && chainB.e === null && revisionRowsAgree(chainA.out, PROVENANCE_FILE, out1) && treeDigest(chainA.out) === treeDigest(chainB.out),
      `canonical RM01 exit ${run1.status}; second runs ${codes(chainA.e)} / ${codes(chainB.e)}; written rows and parent agree ${revisionRowsAgree(chainA.out, PROVENANCE_FILE, out1)}; repeat identical ${treeDigest(chainA.out) === treeDigest(chainB.out)}`,
      'issue #531: actual gated remesh-of-remesh with a recorded input check, independent disk hashes and raw parent bytes, two identical requests');

    // RM02 — bounds that cannot be met: an auto entry whose smallest angle no triangle reaches.
    const tight = syntheticPolicy(DRAFT_FIGURE.spacing);
    const angleReq = request('angle', { auto: { ...withPolicyMotion(tight), targets: { ...tight.targets, minAngle: 59 } }, r: 8, segments: ['tail'] });
    const s2 = stage('angle', angleReq);
    const p2 = s2.e?.problems ?? [];
    say(
      'RM02_BOUNDS_THAT_CANNOT_BE_MET_ARE_REFUSED_BY_NAME_WITH_THE_MEASURED_FIGURE_AND_THE_INPUT_IS_UNTOUCHED',
      p2.length >= 1 && p2.every((p) => p.code === 'REMESH_CANDIDATE_REFUSED') && /MQ_MIN_ANGLE[^0-9]*[0-9.]+ against >= 59/.test(p2[0].detail) && !existsSync(s2.out) && treeDigest(input) === inputDigest,
      `${p2.map(problemLine).join(' | ').slice(0, 400)}; out written: ${existsSync(s2.out)}`,
      'issue #495 bar 2: the producer\'s own refusal reaches the requester with its code and the figure it measured, nothing is written, and the input\'s bytes are as they were',
    );

    // RM03 — the provenance, and the same request twice.
    const a3 = stage('twice-a', gridReq);
    const b3 = stage('twice-b', gridReq);
    const prov3 = a3.r === null ? null : (a3.r as RemeshResult).provenance;
    const inHashes = treeDigest(input).split('\n').map((l) => l.split(' '));
    const provHashes = prov3?.input.rig.map((r) => [r.path, r.sha256]) ?? [];
    say(
      'RM03_THE_PROVENANCE_NAMES_THE_INPUT_HASHES_AND_THE_REQUEST_AND_A_SECOND_REQUEST_WRITES_THE_SAME_BYTES',
      a3.e === null &&
        b3.e === null &&
        treeDigest(a3.out) === treeDigest(b3.out) &&
        JSON.stringify(provHashes) === JSON.stringify(inHashes) &&
        prov3 !== null &&
        'mesh' in prov3.request &&
        JSON.stringify(prov3.request.mesh) === JSON.stringify(REMESH_GRID_REQUEST) &&
        prov3.request.mesh_sha256 === createHash('sha256').update(readFileSync(gridReq)).digest('hex') &&
        prov3.request.part === 'strip' &&
        prov3.versions.parts === 'selftest' &&
        prov3.input.config_sha256 === createHash('sha256').update(readFileSync(fx.config)).digest('hex') &&
        !readFileSync(join(a3.out, PROVENANCE_FILE), 'utf8').includes(root),
      `${codes(a3.e)} / ${codes(b3.e)}; trees equal: ${treeDigest(a3.out) === treeDigest(b3.out)}; ${provHashes.length} input hash(es) against the suite's ${inHashes.length}; a path in the provenance: ${existsSync(join(a3.out, PROVENANCE_FILE)) && readFileSync(join(a3.out, PROVENANCE_FILE), 'utf8').includes(root)}`,
      'issue #495 bar 3: the provenance carries each input file\'s SHA-256 (held here to the suite\'s own), the request as read and its hash, and the versions; it holds no path and no clock, so two runs of one request into two directories write the same bytes',
    );

    // RM04 — the mutant: a neighbour perturbed after the splice, with the preserve assertion on, and with it taken out.
    const on4 = stage('perturb-on', gridReq, {}, { perturb: 'mark' });
    const off4 = stage('perturb-off', gridReq, {}, { perturb: 'mark', skipPreserve: true });
    const moves4 = off4.e === null ? remeshMoves(input, off4.out, 'strip') : ['nothing written'];
    say(
      'RM04_A_PERTURBED_NEIGHBOUR_IS_NAMED_BY_THE_ASSERTION_AND_WITH_THE_ASSERTION_OFF_BY_THE_SUITES_OWN_READING',
      on4.e !== null &&
        on4.e.problems.length === 1 &&
        on4.e.problems[0].code === 'REMESH_PRESERVED' &&
        on4.e.problems[0].object === 'rig.json skins.default.mark.mark' &&
        !existsSync(on4.out) &&
        off4.e === null &&
        moves4.join() === 'skins.default.mark.mark' &&
        moves1.length === 0,
      `assertion on: ${on4.e === null ? 'written' : on4.e.problems.map(problemLine).join(' | ').slice(0, 240)}; assertion off: ${codes(off4.e)}, the suite reads ${moves4.join(', ') || 'nothing'} moved (and nothing on RM01's revision)`,
      'issue #495 bar 4: a neighbour moved inside the revision is refused by name before anything is written; with the assertion planted out, the suite\'s second reader still names that part, and it names nothing on the clean revision — so neither reader is the only gate',
    );

    // RM05 — an auto request: the producer's reduction and motion gate, the motion compared in the baseline.
    const autoReq = request('auto', { auto: withPolicyMotion(syntheticPolicy(DRAFT_FIGURE.spacing)), r: 8, segments: ['tail'] });
    const s5 = stage('auto', autoReq);
    const row5 = s5.e === null ? (JSON.parse(readFileSync(join(s5.out, 'mesh_report.json'), 'utf8')) as Array<Record<string, unknown>>).find((r) => r.part === 'strip') : undefined;
    say(
      'RM05_AN_AUTO_REQUEST_GOES_THROUGH_THE_REDUCTION_AND_ITS_MOTION_GATE_WITH_THE_MOTION_REPRODUCED_FIRST',
      s5.e === null && row5?.mode === 'auto' && 'motion_report' in row5 && (s5.r as RemeshResult | null)?.provenance.baseline.reproduced.includes('motion.json') === true && remeshMoves(input, s5.out, 'strip').length === 0,
      `${codes(s5.e)}; strip row mode ${String(row5?.mode)}, motion report ${row5 !== undefined && 'motion_report' in row5}; baseline ${(s5.r as RemeshResult | null)?.provenance.baseline.reproduced.join(', ') ?? 'none'}`,
      'an auto entry is built by the rig stage itself — rig-c\'s reduceMesh and the motion gate against its source — and since that gate reads the config\'s idle, the baseline must reproduce the input\'s motion first',
    );

    // RM06 — the baseline: the target the config does not reproduce is refused; a neighbour it does not reproduce is carried.
    const nudged = (dir: string, part: string): string => {
      cpSync(input, dir, { recursive: true });
      const rig = JSON.parse(readFileSync(join(dir, 'rig.json'), 'utf8')) as { skins: { default: Record<string, Record<string, { uvs: number[] }>> } };
      rig.skins.default[part][part].uvs[0] += 1 / 1024;
      writeFileSync(join(dir, 'rig.json'), rigJsonText(rig));
      return dir;
    };
    const target6 = nudged(join(root, 'in-target'), 'strip');
    const t6 = stage('target-nudged', gridReq, { rig: target6 });
    const repaired6 = nudged(join(root, 'in-repaired'), 'mark');
    const r6 = stage('repair', gridReq, { rig: repaired6 });
    say(
      'RM06_A_TARGET_THE_CONFIG_DOES_NOT_REPRODUCE_IS_REFUSED_AND_A_NEIGHBOUR_IT_DOES_NOT_REPRODUCE_IS_CARRIED_OVER',
      t6.e !== null &&
        t6.e.problems.length === 1 &&
        t6.e.problems[0].code === 'REMESH_BASELINE_MISMATCH' &&
        t6.e.problems[0].object === 'rig.json skins.default.strip.strip' &&
        t6.e.problems[0].detail.includes('uvs[0]') &&
        !existsSync(t6.out) &&
        r6.e === null &&
        remeshMoves(repaired6, r6.out, 'strip').length === 0 &&
        remeshMoves(input, r6.out, 'strip').join() === 'skins.default.mark.mark',
      `target nudged: ${t6.e === null ? 'written' : t6.e.problems.map(problemLine).join(' | ').slice(0, 260)}; neighbour nudged: ${codes(r6.e)}, the revision holds the input's mark, which the config's own build does not`,
      'issue #495\'s "Why": a whole rebuild loses a repair the config does not reproduce. The baseline is held only on the target and the bones; every other part is carried over as the input\'s bytes, the repair included',
    );

    // RM07 — the closure: a linked mesh borrowing the strip, a deform timeline on it, a target that is not a mesh.
    const closed = (dir: string, edit: (rig: Record<string, unknown>, motion: Record<string, unknown>) => void): string => {
      cpSync(input, dir, { recursive: true });
      const rig = JSON.parse(readFileSync(join(dir, 'rig.json'), 'utf8')) as Record<string, unknown>;
      const motion = JSON.parse(readFileSync(join(dir, 'motion.json'), 'utf8')) as Record<string, unknown>;
      edit(rig, motion);
      writeFileSync(join(dir, 'rig.json'), rigJsonText(rig));
      writeFileSync(join(dir, 'motion.json'), rigJsonText(motion));
      return dir;
    };
    const linked7 = stage('linked', gridReq, {
      rig: closed(join(root, 'in-linked'), (rig) => {
        ((rig.skins as Record<string, Record<string, Record<string, unknown>>>).default.mark as Record<string, unknown>).mark_link = { type: 'linkedmesh', source: 'strip', slot: 'strip' };
      }),
    });
    const deform7 = stage('deform', gridReq, {
      rig: closed(join(root, 'in-deform'), (_rig, motion) => {
        (motion.animations as Record<string, Record<string, unknown>>).idle.deform = [{ slot: 'strip', attachment: 'strip', keys: [{ t: 0 }] }];
      }),
    });
    const noMesh7 = stage('no-mesh', gridReq, { part: 'nowhere' });
    const otherDeform = targetProblems({ skins: { default: { strip: { strip: { type: 'mesh' } } } } }, { animations: { idle: { deform: [{ slot: 'mark', attachment: 'mark', keys: [] }] } } }, { strip: {} }, 'strip');
    const region7 = targetProblems({ skins: { default: { strip: { strip: { type: 'region' } } } } }, {}, { strip: {} }, 'strip');
    say(
      'RM07_A_LINKED_MESH_OR_A_DEFORM_TIMELINE_ON_THE_TARGET_AND_A_TARGET_THAT_IS_NO_MESH_ARE_REFUSED_BY_NAME',
      linked7.e?.problems.map((p) => `${p.code} ${p.object}`).join() === 'REMESH_TARGET_CLOSED rig.json skins.default.mark.mark_link' &&
        deform7.e?.problems.map((p) => `${p.code} ${p.object}`).join() === 'REMESH_TARGET_CLOSED motion.json animations.idle.deform[0]' &&
        noMesh7.e?.problems.map((p) => p.code).join() === 'REMESH_TARGET_MESH,REMESH_TARGET_MESH' &&
        otherDeform.length === 0 &&
        region7.map((p) => p.code).join() === 'REMESH_TARGET_MESH' &&
        region7[0].detail.startsWith('is a region attachment') &&
        [linked7, deform7, noMesh7].every((s) => !existsSync(s.out)),
      `linked: ${codes(linked7.e)}; deform: ${codes(deform7.e)}; no such part: ${codes(noMesh7.e)}; a deform on another part: ${otherDeform.length} problem(s); a region: ${region7.map(problemLine).join('')}`,
      'rig-c/review #41\'s addendum: a linked mesh or a deform timeline is indexed into the vertex list the remesh replaces, so the request is refused rather than producing a partial revision; the same timeline on another part is no closure of this one',
    );

    const namedMesh = { type: 'mesh' };
    const namedSlots = { constructor: { constructor: namedMesh } };
    const namedRig = { skins: { default: namedSlots } };
    const absentConfig = targetProblems(namedRig, {}, {}, 'constructor');
    const declaredConfig = targetProblems(namedRig, {}, { constructor: {} }, 'constructor');
    const modelHash = (attachments: object) =>
      modelAttachmentHash(JSON.stringify({ skins: [{ name: 'default', attachments }] }), 'constructor');
    const emptySlot = { constructor: {} };
    say(
      'RM1803_RESOLVE_ONLY_DECLARED_MESH_AND_ATTACHMENT_NAMES',
      absentConfig.length === 1 && absentConfig[0].code === 'REMESH_TARGET_MESH' &&
        absentConfig[0].object === 'config meshes.constructor' && declaredConfig.length === 0 &&
        targetAttachment(namedRig, 'constructor') === namedMesh &&
        targetAttachment({ skins: { default: emptySlot } }, 'constructor') === undefined &&
        modelHash(emptySlot) === null && modelHash(namedSlots) === createHash('sha256').update(JSON.stringify(namedMesh)).digest('hex'),
      `absent config ${absentConfig.map(problemLine).join()}, declared ${declaredConfig.length}`,
      'Only a declared attachment supplies a model hash. An inherited config entry cannot authorize a remesh.',
    );
    const extras = { ['__proto__']: {}, constructor: 'kept', mode: 'old' };
    const revisedRow = deltaRow(extras, JSON.parse(strip(input)) as MeshAttachment);
    say(
      'RM1804_PRESERVE_JSON_KEYS_THAT_ALSO_NAME_PROTOTYPE_PROPERTIES',
      firstDifference(extras, { constructor: 'kept', mode: 'old' })?.includes('absent') === true &&
        firstDifference(extras, JSON.parse(JSON.stringify(extras))) === null &&
        Object.hasOwn(revisedRow, '__proto__') && revisedRow['__proto__'] === extras['__proto__'] &&
        Object.entries(revisedRow).find(([key]) => key === 'constructor')?.[1] === 'kept' && revisedRow.mode === 'delta',
      JSON.stringify(revisedRow),
      'A report row keeps its own extension fields when the delta replaces mesh counts and mode.',
    );

    // RM08 — the input, the out and the request, each refused before anything is built.
    mkdirSync(join(root, 'taken'), { recursive: true });
    const taken8 = stage('taken', gridReq, { out: join(root, 'taken') });
    const inside8 = stage('inside', gridReq, { out: join(input, 'revision') });
    const loose = join(root, 'in-loose');
    cpSync(input, loose, { recursive: true });
    writeFileSync(join(loose, 'rig.json'), `${JSON.stringify(JSON.parse(readFileSync(join(input, 'rig.json'), 'utf8')), null, 2)}\n`);
    const loose8 = stage('loose', gridReq, { rig: loose });
    const bare = join(root, 'in-bare');
    cpSync(input, bare, { recursive: true });
    rmSync(join(bare, 'motion.json'));
    const bare8 = stage('bare', gridReq, { rig: bare });
    const notJson8 = stage('not-json', request('not-json-src', 0).replace('not-json-src', 'missing'));
    const array8 = stage('array', request('array', [REMESH_GRID_REQUEST]));
    const twoModes8 = stage('two-modes', request('two-modes', { ...REMESH_GRID_REQUEST, contour: { tolerance: 1, margin: 1, spacing: 11 } }));
    const quiet = [inside8, loose8, bare8, notJson8, array8, twoModes8].every((s) => !existsSync(s.out)) && readdirSync(join(root, 'taken')).length === 0 && treeDigest(input) === inputDigest;
    say(
      'RM08_A_TAKEN_OR_INSIDE_OUT_A_REFORMATTED_OR_PARTIAL_INPUT_AND_A_REQUEST_THAT_IS_NO_ENTRY_ARE_REFUSED_BY_NAME',
      taken8.e?.problems[0]?.code === 'REMESH_OUT_FRESH' &&
        inside8.e?.problems[0]?.code === 'REMESH_OUT_FRESH' &&
        loose8.e?.problems.map((p) => p.code).join() === 'REMESH_INPUT_WRITTEN' &&
        bare8.e?.problems.map((p) => p.code).join() === 'REMESH_INPUT_PRESENT' &&
        notJson8.e?.problems.map((p) => p.code).join() === 'REMESH_MESH_JSON' &&
        array8.e?.problems.map((p) => p.code).join() === 'REMESH_MESH_JSON' &&
        (twoModes8.e?.problems ?? []).length > 0 &&
        (twoModes8.e?.problems ?? []).every((p) => p.code.startsWith('CONFIG_') && p.object.startsWith('config.meshes.strip')) &&
        quiet,
      `taken ${codes(taken8.e)}; inside ${codes(inside8.e)}; reformatted ${codes(loose8.e)}; no motion ${codes(bare8.e)}; no file ${codes(notJson8.e)}; an array ${codes(array8.e)}; two modes ${codes(twoModes8.e)}; nothing written, the input untouched: ${quiet}`,
      'a revision is a new directory, spliced as text from the files rig wrote, and the request is one meshes entry the config loader judges — each is refused by name before rigc runs, and nothing is written',
    );

    // RM09 — what a request may not move, and what check may not lose, read off the two functions.
    const built = (bones: unknown, motionText: string, image: number): Built => ({ rig: { bones }, rigText: '', motionText, report: [], image: new Uint8Array([image]) });
    const same9 = requestHeldProblems(built([{ name: 'a' }], '{"k":1}', 1), built([{ name: 'a' }], '{"k":1}', 1), 'strip');
    const moved9 = requestHeldProblems(built([{ name: 'a' }], '{"k":1}', 1), built([{ name: 'a' }, { name: 'a_ctl' }], '{"k":2}', 2), 'strip');
    const side = (measured: string[], notMet: string[]): CheckSide => ({ pass: notMet.length === 0, measured, not_met: notMet, skipped: [], physics: null, line: '', status: {} });
    const held9 = checkHeldProblems(side(['gate', 'loop'], []), side(['gate', 'loop'], []), []);
    const lost9 = checkHeldProblems(side(['gate', 'loop'], []), side(['gate'], ['gate']), []);
    const kept9 = checkHeldProblems(side(['gate', 'loop'], ['loop']), side(['gate', 'loop'], ['loop']), []);
    say(
      'RM09_A_REQUEST_THAT_MOVES_A_BONE_A_KEY_OR_THE_IMAGE_AND_A_CHECK_THAT_LOSES_A_BAR_ARE_REFUSED_BY_NAME',
      same9.length === 0 &&
        moved9.map((p) => p.object).join() === `rig.json bones,motion.json,images/strip.png` &&
        moved9.every((p) => p.code === 'REMESH_REQUEST_HELD') &&
        held9.length === 0 &&
        lost9.map((p) => `${p.code} ${p.object}`).join() === 'REMESH_CHECK_HELD check bar loop,REMESH_CHECK_HELD check bar gate' &&
        kept9.length === 0,
      `request: unchanged ${same9.length}, moved ${moved9.map((p) => p.object).join(', ')}; check: held ${held9.length}, lost ${lost9.map((p) => p.object).join(', ')}, failing on both ${kept9.length}`,
      'a remesh changes one part\'s mesh: a request that adds a control bone, moves a key or redraws the part is no remesh, and the revision is held to every bar its input measured and met — a bar the input already failed is the input\'s, not the request\'s',
    );

    // RM10 — the flags.
    const noMesh = runCli(['remesh', '--rig', input, '--config', fx.config, '--parts', fx.parts, '--part', 'strip', '--out', join(root, 'usage')]);
    const unknown = runCli(['remesh', '--rig', input, '--config', fx.config, '--parts', fx.parts, '--part', 'strip', '--mesh', gridReq, '--out', join(root, 'usage'), '--grid', '9']);
    say(
      'RM10_REMESH_WITHOUT_MESH_OR_WITH_A_FLAG_IT_DOES_NOT_TAKE_IS_A_USAGE_ERROR',
      noMesh.status === 2 && noMesh.out.includes('USAGE: remesh needs exactly one of --mesh, --delta') && unknown.status === 2 && unknown.out.includes('remesh does not take "--grid"; it takes --rig, --config, --parts, --part, --mesh, --delta, --out, --requirements, --idle-keys, --page-edges, --pack-shape, --page-size') && !existsSync(join(root, 'usage')),
      `${noMesh.out.split('\n')[0].trim()} | ${unknown.out.split('\n')[0].trim()}`,
      'the bounds are the entry\'s own fields, so the command takes no bound as a flag: a grid, a tolerance or a target is written in the --mesh file',
    );

    // ---- issue #526: --delta, rig-c/review's mesh edit (rig-review-mesh-edit/1) replayed over the strip ----
    // The strip's lattice (grid 10, image 24x408 at (8, 6) in the rig canvas: parts.json's (12, 10) less the pad of 4)
    // writes its hull first: ids 0..85, the loop (0,0) → (20,0) → (20,408) → (0,408) → (0,10) in part px; 86..125 are
    // the interior column at x 10, y 10..400. The ids below are read off that layout and held to it first.
    type StripAtt = { uvs: number[]; triangles: number[]; hull: number; weights: Array<Array<{ bone: string; x: number; y: number; weight: number }>> };
    const stripOf = (dir: string): StripAtt => (JSON.parse(readFileSync(join(dir, 'rig.json'), 'utf8')) as { skins: { default: Record<string, Record<string, StripAtt>> } }).skins.default.strip.strip;
    const inStrip = stripOf(input);
    const px = (a: StripAtt, i: number): [number, number] => [Math.round(a.uvs[2 * i] * 24 * GRID) / GRID, Math.round(a.uvs[2 * i + 1] * 408 * GRID) / GRID];
    const layout = [[100, 10, 150], [110, 10, 250], [86, 10, 10], [87, 10, 20], [56, 0, 300], [35, 20, 330], [20, 20, 180], [21, 20, 190], [60, 0, 260]].every(([i, x, y]) => px(inStrip, i).join() === `${x},${y}`) && inStrip.hull === 86 && inStrip.uvs.length === 252;
    // The suite's own source.hash: rigc's build over the input, the strip's entry in its model document, hashed as review does.
    const stripModelHash = (rig: string, out: string): string => {
      const built = runner(['build', '--rig', join(rig, 'rig.json'), '--motion', join(rig, 'motion.json'), '--out', out]);
      if (built.status !== 0) throw new Error(`strip model build exited ${built.status}: ${built.out.slice(0, 1000)}`);
      const modelSkins = (JSON.parse(readFileSync(join(out, RIGC_MODEL_DOCUMENT), 'utf8')) as { skins: Array<{ name: string; attachments: Record<string, Record<string, unknown>> }> }).skins;
      return createHash('sha256').update(JSON.stringify(modelSkins.find((s) => s.name === 'default')?.attachments.strip.strip)).digest('hex');
    };
    const sourceHash = stripModelHash(input, join(root, 'hash-build'));
    const deltaDoc = (ops: unknown[], over: Record<string, unknown> = {}): Record<string, unknown> => ({
      schema: 'rig-review-mesh-edit/1',
      slot: 'strip',
      skin: 'default',
      attachment: 'strip',
      source: { vertexCount: 126, triangleCount: 164, hullLength: 86, hash: sourceHash },
      units: 'crop px, x right, y down; vertex ids are source indices, added vertices take the next id in op order, removed ids are not reused',
      basis: 'setup',
      preview: 'preview only — the producer retriangulates; the ops are a request over the original triangulation, not a mesh',
      ops,
      ...over,
    });
    const dStage = (name: string, doc: Record<string, unknown>, over: Partial<RemeshInput> = {}, plant: RemeshPlant = {}): { e: PartsError | null; out: string; log: string[]; r: RemeshResult | null } => {
      const out = join(root, `out-${name}`);
      const log: string[] = [];
      let r: RemeshResult | null = null;
      const delta = request(`delta-${name}`, doc);
      const e = refusals(() => (r = remeshStage({ rig: input, config: fx.config, parts: fx.parts, part: 'strip', delta, out, ...over }, runner, rigc, versions, join(root, `scratch-${name}`), (l) => log.push(l), plant)));
      return { e, out: over.out ?? out, log, r };
    };
    // Crop px = part px + (8, 6). The four ops: vertex 100 moved by (+1.5, -2); interior edge 86-87 split at its middle;
    // interior vertex 110 removed; a constraint from hull vertex 56 (left, y 300) to 35 (right, y 330), which crosses
    // the interior column between 116 and 117 and no vertex.
    const FOUR_OPS = [
      { op: 'move', v: 100, from: [18, 156], to: [19.5, 154] },
      { op: 'add', at: [18, 21], onEdge: [86, 87] },
      { op: 'remove', v: 110 },
      { op: 'edge', a: 56, b: 35 },
    ] satisfies ApplyMeshEditActInput['edit']['ops'];
    // Vertex 100's bindings by hand: both links point down the canvas (world rotation -90), so their local x runs down
    // the crop and local y to the right: a crop move of (+1.5, -2) is local (-2, +1.5) — tail1 (11, -2) -> (9, -0.5),
    // tail0 (144, -2) -> (142, -0.5); the shares are kept.
    const MOVED_100 = '[{"bone":"tail1","x":9,"y":-0.5,"weight":0.78627},{"bone":"tail0","x":142,"y":-0.5,"weight":0.21373}]';
    const uvKey = (a: StripAtt, i: number): string => JSON.stringify([a.uvs[2 * i], a.uvs[2 * i + 1]]);
    const findUv = (a: StripAtt, u: number, v: number): number => {
      for (let i = 0; i < a.uvs.length / 2; i++) if (Math.abs(a.uvs[2 * i] - u) < 1e-6 && Math.abs(a.uvs[2 * i + 1] - v) < 1e-6) return i;
      return -1;
    };
    const movedBinding = (a: StripAtt): string => {
      const i = findUv(a, 11.5 / 24, 148 / 408);
      return i < 0 ? 'absent' : JSON.stringify(a.weights[i]);
    };

    // Review #952's worked vector predates the signed positions clause, so it is outside
    // the accepted edit shape. The frame and explicit positions are illustrative digest data.
    const draftVector = {
      slot: 'mesh', skin: 'default', attachment: 'mesh', basis: 'setup',
      source: {
        vertexCount: 4, triangleCount: 2, hullLength: 4,
        hash: '576344044f966225f8e77ebf91bdbbc22b4408ab6b5c449283c2383d6f5b30c0',
        frame: { width: 80, height: 64 },
      },
      ops: [
        { op: 'move', v: 2, from: [58.3, 22.000000000000004], to: [58.5, 21.25] },
        { op: 'add', at: [48, 32], onEdge: [1, 2] },
        { op: 'edge', a: 0, b: 4 },
      ],
    };
    const signedVector = {
      ...draftVector,
      source: { ...draftVector.source, positions: [[38, 42], [38, 22], [58.3, 22.000000000000004], [58, 42]] },
    };
    const draftBytes = meshEditDigestBytes(draftVector);
    const signedBytes = meshEditDigestBytes(signedVector);
    const digestText = (bytes: string): string => createHash('sha256').update(bytes, 'utf8').digest('hex');
    const draftDigest = digestText(draftBytes);
    const signedDigest = digestText(signedBytes);
    const productionDraftDigest = meshEditPayloadSha256(draftVector);
    const productionSignedDigest = meshEditPayloadSha256(signedVector);
    const swappedVector = { ...signedVector, source: { ...signedVector.source, positions: [...signedVector.source.positions].reverse() } };
    const swappedDigest = digestText(meshEditDigestBytes(swappedVector));
    say(
      'RM36_DRAFT_AND_SIGNED_MESH_EDIT_DIGESTS_HAVE_FIXED_BYTES_AND_HOLD_POSITION_ORDER',
      Buffer.byteLength(draftBytes) === 381 &&
        draftDigest === '5dc2eb0f2d51839764117b86deca3026c8a7ac2dce75b5948731fd11a4e4bda7' &&
        Buffer.byteLength(signedBytes) === 445 &&
        signedDigest === '00a3c311ea13ba5123f9351a64df1e616508be413e2e0388e48dfd205d768235' &&
        encodeMeshEditPayload(draftVector) === draftBytes && productionDraftDigest === draftDigest &&
        encodeMeshEditPayload(signedVector) === signedBytes && productionSignedDigest === signedDigest &&
        swappedDigest !== signedDigest && meshEditPayloadSha256(swappedVector) === swappedDigest,
      `draft ${Buffer.byteLength(draftBytes)} bytes ${draftDigest} (production ${productionDraftDigest}); signed ${Buffer.byteLength(signedBytes)} bytes ${signedDigest} (production ${productionSignedDigest})`,
      'issue #1159 and review #952: the production codec and an independent encoder agree on the published draft vector and on the signed vector with ordered positions',
    );

    // RM11 — the positive control, through the CLI.
    const doc11 = request('delta-cli', deltaDoc(FOUR_OPS));
    const out11 = join(root, 'cli-delta');
    const run11 = runCli(['remesh', '--rig', input, '--config', fx.config, '--parts', fx.parts, '--part', 'strip', '--delta', doc11, '--out', out11]);
    const prov11 = readJsonFile(join(out11, PROVENANCE_FILE)) as RemeshProvenance | null;
    const req11 = prov11 !== null && 'delta' in prov11.request ? prov11.request : null;
    const counts11 = run11.out.split('\n').filter((l) => /^ {2}strip: v=/.test(l) || /^ {2}delta: /.test(l)).map((l) => l.trim());
    const out11Strip = existsSync(out11) ? stripOf(out11) : null;
    say(
      'RM11_A_FOUR_OP_MESH_EDIT_IS_REPLAYED_OVER_THE_STRIP_AND_THE_REVISION_IS_GATED_AND_CHECKED',
      layout &&
        run11.status === 0 &&
        req11 !== null &&
        req11.ops === 4 &&
        JSON.stringify(req11.applied) === '{"moved":1,"added":1,"removed":1,"constrained":1}' &&
        req11.delta_sha256 === createHash('sha256').update(readFileSync(doc11)).digest('hex') &&
        run11.out.includes('the revision: exit 0') &&
        prov11?.check.revision.pass === true &&
        prov11.check.input.measured.join() === prov11.check.revision.measured.join() &&
        remeshMoves(input, out11, 'strip').length === 0 &&
        out11Strip !== null &&
        movedBinding(out11Strip) === MOVED_100 &&
        treeDigest(input) === inputDigest,
      `layout as written: ${layout}; exit ${run11.status}; ${counts11.join(' | ')}; request ops ${req11?.ops}, applied ${JSON.stringify(req11?.applied)}; check ${prov11?.check.revision.pass} over ${prov11?.check.revision.measured.length} bar(s), the input's ${prov11?.check.input.measured.length}; vertex 100 binds ${out11Strip === null ? 'nothing written' : movedBinding(out11Strip)}`,
      'issue #526 bar 1: a move, a split, a removal and a constraint are replayed over the input part\'s own mesh, the moved vertex rebound through the setup frames (held here to the hand figure), every other file the input\'s, rigc\'s gate green and check measuring the bars it measured on the input',
    );

    // Issue #1159: the in-process API reads the same generated strip, with an independently encoded edit.
    const { applyMeshEditAct } = require('../../src/remesh-api.ts') as typeof import('../../src/remesh-api.ts');
    const stripPositions = (a: StripAtt): Array<[number, number]> => Array.from({ length: a.uvs.length / 2 }, (_, i) => [
      8 + 24 * a.uvs[2 * i], 6 + 408 * a.uvs[2 * i + 1],
    ]);
    const positions = stripPositions(inStrip);
    const sourcePosition = (pairs: Vec[], uvs = inStrip.uvs) => meshEditPositionProblems({
      attachment: { ...JSON.parse(strip(input)) as MeshAttachment, uvs }, box: [8 + PAD, 6 + PAD],
    }, pairs, 'strip');
    const badPositions = [
      sourcePosition(new Array<Vec>(1)), sourcePosition([[NaN, positions[0][1]]]),
      sourcePosition(positions, [NaN, 0]), sourcePosition([[String(positions[0][0]), positions[0][1]] as unknown as Vec]),
    ];
    say('RM1835_SOURCE_COORDINATES', sourcePosition(positions).length === 0 && badPositions.every(p =>
      p.length === 1 && p[0].code === 'REMESH_DELTA_SOURCE' && p[0].object === 'strip source.positions[0]'),
    JSON.stringify(badPositions), 'A missing or non-finite coordinate cannot establish a match within the position tolerance.');
    // An unrounded positive reading within 1e-3 px exercises the tolerance as well as exact positions.
    positions[0][0] += 0.0005;
    const edit: ApplyMeshEditActInput['edit'] = {
      slot: 'strip', skin: 'default', attachment: 'strip', basis: 'setup',
      source: { vertexCount: 126, triangleCount: 164, hullLength: 86, hash: sourceHash, frame: { width: 40, height: 420 }, positions },
      ops: FOUR_OPS,
    };
    const actId = 'act-strip-1159';
    const actSourceHash = digestText('synthetic review source for the strip');
    const actStage = (
      name: string, value: unknown, over: Partial<Omit<ApplyMeshEditActInput, 'edit'>> = {},
    ): { e: PartsError | null; out: string; r: RemeshResult | null } => {
      const out = over.out ?? join(root, `out-act-${name}`);
      let r: RemeshResult | null = null;
      const e = refusals(() => {
        r = applyMeshEditAct({
          rig: input, config: fx.config, parts: fx.parts, part: 'strip', out,
          edit: value as ApplyMeshEditActInput['edit'], actId, actSourceHash,
          payloadSha256: digestText(meshEditDigestBytes(value)), ...over,
        });
      });
      return { e, out, r };
    };
    const actRefused = (s: ReturnType<typeof actStage>, code: string, where: RegExp = /./): boolean =>
      s.e?.problems.length === 1 && s.e.problems[0].code === code && where.test(s.e.problems[0].object) && !existsSync(s.out);
    const payloadSha256 = digestText(meshEditDigestBytes(edit));
    const unboundRig = join(root, 'unbound-act-receipt');
    const unboundReceipt = join(unboundRig, PROVENANCE_FILE);
    mkdirSync(unboundRig);
    writeFileSync(join(unboundRig, 'rig.json'), '{}');
    writeFileSync(unboundReceipt, JSON.stringify({
      spec: 'rig-parts-remesh/1',
      request: { part: 'strip', act_id: actId, act_source_hash: actSourceHash, payload_sha256: payloadSha256, edit },
      revision: [],
    }));
    const unboundInput = {
      rig: unboundRig, config: fx.config, parts: fx.parts, part: 'strip', out: join(root, 'out-unbound-receipt'),
      edit, actId, actSourceHash, payloadSha256,
    };
    const sameUnbound = refusals(() => prepareMeshEditAct(unboundInput));
    const otherUnbound = prepareMeshEditAct({ ...unboundInput, actId: 'unrelated-act-1871' });
    say(
      'RM1871_UNBOUND_RECEIPT_WITHOUT_PARENTS_REFUSES_ONLY_ITS_OWN_ACT',
      sameUnbound?.problems.length === 1 &&
        sameUnbound.problems[0].code === 'REMESH_DELTA_ACT' &&
        sameUnbound.problems[0].object === unboundReceipt &&
        sameUnbound.problems[0].detail === `records act "${actId}" for "strip", but its revision hashes do not bind the current rig files` &&
        'tree' in otherUnbound && otherUnbound.tree.has(PROVENANCE_FILE) && !existsSync(unboundInput.out),
      `recorded act: ${codes(sameUnbound)}; unrelated act: ${'tree' in otherUnbound ? 'prepared' : 'replayed'}`,
      'A receipt without parents can still claim the requested act and must bind its rig before it can authorize replay.',
    );
    const appliedAct = actStage('applied', edit);
    const apiRecord = readJsonFile(join(appliedAct.out, PROVENANCE_FILE));
    const apiRequest = apiRecord?.request as Record<string, unknown> | undefined;
    const withoutRemeshRecord = (tree: string): string =>
      tree.split('\n').filter((line) => !line.startsWith(`${PROVENANCE_FILE} `)).join('\n');
    const legacyRows = withoutRemeshRecord(treeDigest(out11));
    const actRows = withoutRemeshRecord(treeDigest(appliedAct.out));
    const parity = run11.status === 0 && appliedAct.r !== null && actRows === legacyRows;
    say(
      'RM37_AN_IN_MEMORY_MESH_EDIT_ACT_GATES_WRITES_PROVENANCE_AND_MATCHES_THE_LEGACY_RIG_BYTES',
      layout && parity && apiRequest !== undefined && !('delta_sha256' in apiRequest) && !('delta' in apiRequest) &&
        apiRequest.act_id === actId && apiRequest.act_source_hash === actSourceHash && apiRequest.payload_sha256 === payloadSha256 &&
        meshEditDigestBytes(apiRequest.edit) === meshEditDigestBytes(edit) &&
        appliedAct.r?.provenance.check.revision.pass === true &&
        revisionRowsAgree(appliedAct.out, PROVENANCE_FILE, input) && treeDigest(input) === inputDigest,
      `API ${codes(appliedAct.e)}; CLI exit ${run11.status}; matching rig files ${parity ? actRows.split('\n').length : 'no'}; provenance keys ${Object.keys(apiRequest ?? {}).join(', ')}`,
      'issue #1159: the in-memory edit takes the same gated replay as RM11, with act provenance and byte-identical files outside its new provenance record',
    );

    const current = treeDigest(appliedAct.out);
    const currentStrip = appliedAct.r === null ? null : stripOf(appliedAct.out);
    const currentRig = { rig: appliedAct.out };
    const replayAct = appliedAct.r === null ? null : actStage('replay', edit, currentRig);
    say(
      'RM38_REPLAY_OF_THE_SAME_ACT_RETURNS_THE_CURRENT_REVISION_WITHOUT_WRITING',
      replayAct !== null && replayAct.r !== null &&
        replayAct.r.written.length === 0 && !existsSync(replayAct.out) &&
        JSON.stringify(replayAct.r.provenance) === JSON.stringify(apiRecord) &&
        treeDigest(appliedAct.out) === current && treeDigest(input) === inputDigest,
      replayAct === null ? `no current revision: ${codes(appliedAct.e)}` :
        `replay ${codes(replayAct.e)}; wrote ${replayAct.r?.written.length ?? 'no result'}; out exists ${existsSync(replayAct.out)}; unchanged ${treeDigest(appliedAct.out) === current}`,
      'issue #1159: matching act identity and digest return the current revision byte for byte without emitting another one',
    );

    const staleAct = currentStrip === null ? null : actStage(
      'stale', { ...edit, source: { ...edit.source, positions: stripPositions(currentStrip) } },
      { ...currentRig, actId: 'act-strip-stale-1159' },
    );
    say(
      'RM39_A_NEW_ACT_WITH_A_STALE_SOURCE_HASH_IS_REFUSED_WITHOUT_WRITING',
      staleAct !== null && actRefused(staleAct, 'REMESH_DELTA_SOURCE', /source\.hash$/) &&
        treeDigest(appliedAct.out) === current && treeDigest(input) === inputDigest,
      staleAct === null ? `no current revision: ${codes(appliedAct.e)}` : `stale act ${codes(staleAct.e)}; out exists ${existsSync(staleAct.out)}`,
      'issue #1159: with the current positions and unchanged counts, a different act id carrying the old attachment hash is refused by name',
    );

    const changedPositions = positions.map((xy, i): [number, number] => {
      if (i === 86) return [20, 19];
      if (i === 87) return [22, 26];
      return xy;
    });
    const addAndEdge = FOUR_OPS.filter((op) => op.op === 'add' || op.op === 'edge');
    const posedAct = actStage('posed', { ...edit, source: { ...edit.source, positions: changedPositions }, ops: addAndEdge });
    const posedProblem = posedAct.e?.problems[0];
    const posedMessage = posedProblem === undefined ? '' : `${posedProblem.object}: ${posedProblem.detail}`;
    const wrongFrameAct = actStage('frame', {
      ...edit, source: { ...edit.source, frame: { width: 41, height: 420 } },
      ops: [{ op: 'edge', a: 56, b: 999 }],
    });
    const frameMessage = wrongFrameAct.e?.problems[0]?.detail ?? '';
    say(
      'RM40_SOURCE_POSITIONS_AND_RIG_FRAME_REFUSE_A_POSED_ADD_AND_EDGE_BEFORE_WRITING',
      actRefused(posedAct, 'REMESH_DELTA_SOURCE') && /(?:vertex\s+|positions\[)86\b/.test(posedMessage) &&
        /\b20(?:\.0+)?\s*,\s*19(?:\.0+)?\b/.test(posedMessage) && /\b18(?:\.\d+)?\s*,\s*16(?:\.\d+)?\b/.test(posedMessage) &&
        !/(?:vertex\s+|positions\[)87\b/.test(posedMessage) &&
        actRefused(wrongFrameAct, 'REMESH_DELTA_SOURCE', /source\.frame/) &&
        /(?:^|\D)41(?!\d)/.test(frameMessage) && /(?:^|\D)40(?!\d)/.test(frameMessage) &&
        treeDigest(input) === inputDigest,
      `positions: ${posedMessage || 'written'}; frame: ${codes(wrongFrameAct.e)} ${frameMessage}; outputs exist ${existsSync(posedAct.out)} / ${existsSync(wrongFrameAct.out)}`,
      'issue #1159: the first posed vertex names its index and both crop positions; a mismatched frame is reported before the out-of-range edge can replay',
    );

    const draftAct = actStage('draft-shape', draftVector, { payloadSha256: draftDigest });
    const draftProblems = draftAct.e?.problems ?? [];
    const draftRefused = draftProblems.every((p) => p.code === 'REMESH_DELTA_JSON') &&
      draftProblems.some((p) => p.object.endsWith('source.positions')) && !existsSync(draftAct.out);
    const malformedActs = [
      [actStage('basis', { ...edit, basis: 'idle@0.5' }), 'REMESH_DELTA_BASIS', /basis$/],
      [actStage('ops', { ...edit, ops: Array.from({ length: 301 }, () => FOUR_OPS[0]) }), 'REMESH_DELTA_OPS', /ops$/],
      [actStage('positions', { ...edit, source: { ...edit.source, positions: positions.slice(1) } }), 'REMESH_DELTA_SOURCE', /source\.positions$/],
      [actStage('bad-op', { ...edit, ops: [FOUR_OPS[0], { op: 'split', v: 3 }] }), 'REMESH_DELTA_OP', /ops\[1\]$/],
      [actStage('range', { ...edit, ops: [FOUR_OPS[0], { op: 'remove', v: 999 }] }), 'REMESH_DELTA_OP', /ops\[1\]$/],
      [actStage('from', { ...edit, ops: [{ op: 'move', v: 100, from: [18, 157], to: [19.5, 154] }] }), 'REMESH_DELTA_OP', /ops\[0\]$/],
    ] as const;
    say(
      'RM41_THE_TYPED_API_KEEPS_LEGACY_REFUSAL_CODES_AND_OP_INDICES',
      draftRefused && malformedActs.every(([s, code, where]) => actRefused(s, code, where)) && treeDigest(input) === inputDigest,
      [draftAct, ...malformedActs.map(([s]) => s)].map((s) => codes(s.e)).join(' | '),
      'issue #1159: the draft-shaped value, a posed basis, too many ops, incomplete positions, malformed op kind, out-of-range id and incorrect move.from are refused by name',
    );

    const tamperedPositions = positions.map((xy, i): [number, number] => i === 0 ? [xy[0] + 0.0001, xy[1]] : xy);
    const wrongDigestAct = actStage(
      'digest', { ...edit, source: { ...edit.source, positions: tamperedPositions } }, { payloadSha256 },
    );
    const conflictingAct = appliedAct.r === null ? null : actStage(
      'identity', { ...edit, source: { ...edit.source, positions: tamperedPositions } }, currentRig,
    );
    say(
      'RM42_THE_ACT_DIGEST_BINDS_POSITIONS_AND_AN_APPLIED_ACT_ID_CANNOT_CHANGE_PAYLOAD',
      actRefused(wrongDigestAct, 'REMESH_DELTA_DIGEST', /^payloadSha256$/) &&
        conflictingAct !== null && actRefused(conflictingAct, 'REMESH_DELTA_ACT') &&
        treeDigest(input) === inputDigest && treeDigest(appliedAct.out) === current,
      `supplied digest ${codes(wrongDigestAct.e)}; same id with a different valid digest ${conflictingAct === null ? 'no current revision' : codes(conflictingAct.e)}`,
      'issue #1159: a sub-tolerance position change still changes the payload digest, and a new payload on an already applied act id must be refused',
    );

    // Bind a new move to RM37's actual output. The vertex keeps its neighbours and moves
    // a further quarter pixel right, from crop (19.5, 154) to (19.75, 154).
    const movedId = currentStrip === null ? -1 : findUv(currentStrip, 11.5 / 24, 148 / 408);
    const laterPositions = currentStrip === null ? [] : stripPositions(currentStrip);
    const laterAct = movedId < 0 ? null : actStage('later', {
      ...edit,
      source: { ...edit.source, positions: laterPositions, hash: stripModelHash(appliedAct.out, join(root, 'hash-build-later')) },
      ops: [{ op: 'move', v: movedId, from: laterPositions[movedId], to: [19.75, 154] }],
    }, {
      ...currentRig, actId: 'act-strip-later-1159', actSourceHash: digestText('synthetic review source for the next strip revision'),
    });
    const laterTree = laterAct?.r ? treeDigest(laterAct.out) : null;
    const laterRig = laterTree === null || laterAct === null ? null : { rig: laterAct.out };
    const superseded = laterRig === null ? null : actStage('superseded', edit, laterRig);
    const earlierConflict = laterRig === null ? null : actStage('earlier-conflict', edit, {
      ...laterRig, actSourceHash: digestText('conflicting source for the earlier act'),
    });
    say(
      'RM43_EARLIER_ACT_REFUSES_AS_SUPERSEDED_OR_AS_A_BINDING_CONFLICT_ON_THE_LATER_REVISION',
      laterAct !== null && laterAct.r !== null &&
        findUv(stripOf(laterAct.out), 11.75 / 24, 148 / 408) >= 0 &&
        revisionRowsAgree(laterAct.out, PROVENANCE_FILE, appliedAct.out) &&
        superseded !== null && actRefused(superseded, 'REMESH_DELTA_ACT_SUPERSEDED') &&
        superseded.e?.problems[0].object === join(laterAct.out, PROVENANCE_FILE) &&
        earlierConflict !== null && actRefused(earlierConflict, 'REMESH_DELTA_ACT') &&
        treeDigest(laterAct.out) === laterTree && treeDigest(appliedAct.out) === current && treeDigest(input) === inputDigest,
      `later act ${laterAct === null ? 'no moved vertex' : codes(laterAct.e)}; old binding ${superseded === null ? 'no later revision' : codes(superseded.e)}; conflict ${earlierConflict === null ? 'no later revision' : codes(earlierConflict.e)}`,
      'issue #1159: the current receipt names the superseded act before any write, and a different source hash for the earlier key remains a binding conflict',
    );

    // RM12 — refusals by name, each before anything is written.
    const cheap = (name: string, doc: Record<string, unknown>): ReturnType<typeof dStage> => dStage(name, doc);
    const basis12 = cheap('basis', deltaDoc(FOUR_OPS, { basis: 'idle@0.5' }));
    const ops12 = cheap('ops', deltaDoc(Array.from({ length: 301 }, () => ({ op: 'remove', v: 110 }))));
    const kind12 = cheap('kind', deltaDoc([{ op: 'move', v: 100, from: [18, 156], to: [19.5, 154] }, { op: 'split', v: 3 }]));
    const range12 = cheap('range', deltaDoc([{ op: 'move', v: 100, from: [18, 156], to: [19.5, 154] }, { op: 'remove', v: 999 }]));
    const from12 = cheap('from', deltaDoc([{ op: 'move', v: 100, from: [18, 157], to: [19.5, 154] }]));
    const unedge12 = cheap('unedge', deltaDoc([{ op: 'unedge', a: 86, b: 87 }]));
    const count12 = cheap('count', deltaDoc(FOUR_OPS, { source: { vertexCount: 125, triangleCount: 164, hullLength: 86, hash: sourceHash } }));
    const hash12 = cheap('hash', deltaDoc(FOUR_OPS, { source: { vertexCount: 126, triangleCount: 164, hullLength: 86, hash: '0'.repeat(64) } }));
    const regionFx = writeDraftFixture(join(root, 'fx-region'), DRAFT_COARSE_GRID);
    const regionIn = join(root, 'input-region');
    rigStage({ config: regionFx.config, parts: regionFx.parts, out: regionIn }, runner, join(root, 'input-region-gate'), () => {});
    const regionDigest = treeDigest(regionIn);
    const region12 = dStage('region', deltaDoc([], { slot: 'mark', attachment: 'mark' }), { rig: regionIn, config: regionFx.config, parts: regionFx.parts, part: 'mark' });
    const both12 = runCli(['remesh', '--rig', input, '--config', fx.config, '--parts', fx.parts, '--part', 'strip', '--mesh', gridReq, '--delta', doc11, '--out', join(root, 'usage-both')]);
    const neither12 = runCli(['remesh', '--rig', input, '--config', fx.config, '--parts', fx.parts, '--part', 'strip', '--out', join(root, 'usage-neither')]);
    const one = (s: ReturnType<typeof dStage>, code: string, object: RegExp, detail: RegExp): boolean => s.e !== null && s.e.problems.length === 1 && s.e.problems[0].code === code && object.test(s.e.problems[0].object) && detail.test(s.e.problems[0].detail) && !existsSync(s.out);
    const checks12: Array<[string, boolean, ReturnType<typeof dStage> | null]> = [
      ['basis', one(basis12, 'REMESH_DELTA_BASIS', /basis$/, /"idle@0\.5"; "setup" is required/), basis12],
      ['301 ops', one(ops12, 'REMESH_DELTA_OPS', /ops$/, /holds 301 ops; at most 300/), ops12],
      ['unknown kind', one(kind12, 'REMESH_DELTA_OP', /ops\[1\]$/, /unknown op kind "split"/), kind12],
      ['id out of range', one(range12, 'REMESH_DELTA_OP', /ops\[1\]$/, /vertex 999, which is out of range/), range12],
      ['from mismatch', one(from12, 'REMESH_DELTA_OP', /ops\[0\]$/, /from does not match/), from12],
      ['unedge of a triangulation edge', one(unedge12, 'REMESH_DELTA_OP', /ops\[0\]$/, /this delta did not constrain; the producer owns the triangulation/), unedge12],
      ['source count', one(count12, 'REMESH_DELTA_SOURCE', /source\.vertexCount$/, /is 125; the input's strip has 126/), count12],
      ['source hash', one(hash12, 'REMESH_DELTA_SOURCE', /source\.hash$/, /hashes to [0-9a-f]{16}…/), hash12],
      ['part not meshed', region12.e !== null && region12.e.problems.some((p) => p.code === 'REMESH_TARGET_MESH' && p.detail.startsWith('is a region attachment')) && !existsSync(region12.out) && treeDigest(regionIn) === regionDigest, region12],
      ['--mesh and --delta', both12.status === 2 && both12.out.includes('USAGE: remesh needs exactly one of --mesh, --delta') && !existsSync(join(root, 'usage-both')), null],
      ['neither', neither12.status === 2 && neither12.out.includes('USAGE: remesh needs exactly one of --mesh, --delta') && !existsSync(join(root, 'usage-neither')), null],
    ];
    say(
      'RM12_A_MESH_EDIT_THAT_DOES_NOT_APPLY_IS_REFUSED_BY_NAME_WITH_ITS_OP_INDEX_AND_NOTHING_IS_WRITTEN',
      checks12.every(([, ok]) => ok) && treeDigest(input) === inputDigest,
      checks12.map(([what, ok, s]) => `${what}: ${ok ? '' : 'NOT AS REQUIRED '}${s === null ? 'usage, exit 2' : s.e === null ? 'written' : s.e.problems.map((p) => `${p.code} ${p.object.split(' ').slice(-1)[0]}`).join(', ')}`).join('; '),
      'issue #526 bar 2: a posed basis, an op kind review does not write, an id no vertex holds, a from that is not the live position, an unedge of an edge the producer owns, a source that is not this mesh and a part that is no mesh are each refused by rule and op index, and no request is both --mesh and --delta or neither',
    );

    // RM13 — determinism.
    const a13 = dStage('det-a', deltaDoc(FOUR_OPS));
    const b13 = dStage('det-b', deltaDoc(FOUR_OPS));
    const rows13 = (d: string): string => treeDigest(d).split('\n').map((l) => `${l.split(' ')[0]} ${l.split(' ')[1].slice(0, 12)}`).join(', ');
    say(
      'RM13_THE_SAME_MESH_EDIT_TWICE_WRITES_THE_SAME_BYTES',
      a13.e === null && b13.e === null && treeDigest(a13.out) === treeDigest(b13.out) && !readFileSync(join(a13.out, PROVENANCE_FILE), 'utf8').includes(root),
      `${codes(a13.e)} / ${codes(b13.e)}; trees equal: ${a13.e === null && b13.e === null && treeDigest(a13.out) === treeDigest(b13.out)}; ${a13.e === null ? rows13(a13.out) : ''}`,
      'issue #526 bar 3: the replay reads no clock, no path and no iteration order of its own, so two runs write every file byte for byte the same',
    );

    // RM14 — bar 4, read by the suite: every source vertex the delta neither moved (100) nor removed (110) keeps its uv
    // pair and weight entries byte for byte, found in the revision by its uv pair (indices move: the hull goes first).
    const kept14 = out11Strip === null ? [] : Array.from({ length: 126 }, (_, i) => i).filter((i) => i !== 100 && i !== 110);
    const lost14 = out11Strip === null ? ['nothing written'] : kept14.filter((i) => {
      const j = Array.from({ length: out11Strip.uvs.length / 2 }, (_, k) => k).find((k) => uvKey(out11Strip, k) === uvKey(inStrip, i));
      return j === undefined || JSON.stringify(out11Strip.weights[j]) !== JSON.stringify(inStrip.weights[i]);
    }).map(String);
    say(
      'RM14_EVERY_UNTOUCHED_VERTEX_KEEPS_ITS_UV_PAIR_AND_WEIGHT_ENTRIES_BYTE_FOR_BYTE',
      kept14.length === 124 && lost14.length === 0,
      `${kept14.length} untouched source vertex(es) read by the suite; changed or absent: ${lost14.join(', ') || 'none'}`,
      'issue #526 bar 4: the delta touches only what it names — the suite reads the input and the revision itself, matching vertices by their uv text, not through the module\'s own untouched list',
    );

    // RM15 — the hull: a split of hull edge 20-21 (right side, y 180..190) and the removal of hull vertex 60 (left, y 260).
    const hullWalk = (a: StripAtt): string => {
      const uses = new Map<string, number>();
      for (let t = 0; t < a.triangles.length; t += 3) {
        for (let k = 0; k < 3; k++) {
          const [p, q] = [a.triangles[t + k], a.triangles[t + ((k + 1) % 3)]];
          const key = p < q ? `${p}:${q}` : `${q}:${p}`;
          uses.set(key, (uses.get(key) ?? 0) + 1);
        }
      }
      const boundary = [...uses].filter(([, n]) => n === 1).map(([k]) => k);
      const loop = Array.from({ length: a.hull }, (_, i) => (i < (i + 1) % a.hull ? `${i}:${(i + 1) % a.hull}` : `${(i + 1) % a.hull}:${i}`));
      const verts = Array.from({ length: a.uvs.length / 2 }, (_, i) => px(a, i));
      const topo = contourTopologyProblems('strip', verts, a.triangles, a.hull);
      return loop.every((k) => boundary.includes(k)) && boundary.length === a.hull && topo.length === 0 ? 'simple loop' : `${boundary.length} boundary edge(s), ${loop.filter((k) => !boundary.includes(k)).length} loop pair(s) not on the boundary, ${topo.map((p) => p.code).join(',') || 'topology clean'}`;
    };
    const add15 = dStage('hull-add', deltaDoc([{ op: 'add', at: [28, 191], onEdge: [20, 21] }]));
    const rem15 = dStage('hull-remove', deltaDoc([{ op: 'remove', v: 60 }]));
    const hullOf = (s: ReturnType<typeof dStage>): string => (s.e === null ? `hull ${stripOf(s.out).hull}, ${hullWalk(stripOf(s.out))}, ${s.log.find((l) => l.includes('the revision: exit')) ?? ''}` : codes(s.e));
    say(
      'RM15_A_SPLIT_HULL_EDGE_AND_A_REMOVED_HULL_VERTEX_KEEP_THE_HULL_ONE_SIMPLE_LOOP_WRITTEN_FIRST',
      add15.e === null && rem15.e === null && stripOf(add15.out).hull === 87 && stripOf(rem15.out).hull === 85 && hullWalk(stripOf(add15.out)) === 'simple loop' && hullWalk(stripOf(rem15.out)) === 'simple loop' && [add15, rem15].every((s) => s.log.some((l) => l.includes('the revision: exit 0'))),
      `split ${hullOf(add15)}; removal ${hullOf(rem15)}`,
      'rigc reads the hull as the first `hull` vertices in loop order: a vertex added on a hull edge joins the loop between its ends, a removed hull vertex leaves its neighbours adjacent, and the suite walks the boundary itself',
    );

    // RM16 — the mutants: the bone-local recompute skipped on move, and the hull renumber skipped (with the module's
    // topology gate on, and taken out so the next reader is seen).
    const bind16 = dStage('mut-bind', deltaDoc(FOUR_OPS), {}, { delta: { skipBind: true } });
    const order16 = dStage('mut-order', deltaDoc([{ op: 'add', at: [28, 191], onEdge: [20, 21] }]), {}, { delta: { skipHullOrder: true } });
    const bare16 = dStage('mut-order-bare', deltaDoc([{ op: 'add', at: [28, 191], onEdge: [20, 21] }]), {}, { delta: { skipHullOrder: true, skipTopology: true } });
    const bindRead = bind16.e === null ? movedBinding(stripOf(bind16.out)) : codes(bind16.e);
    const bareRead = bare16.e === null ? hullWalk(stripOf(bare16.out)) : bare16.e.problems.map((p) => `${p.code} ${p.detail.slice(0, 160)}`).join(' | ');
    say(
      'RM16_A_MOVE_THAT_SKIPS_THE_REBIND_AND_AN_OUTPUT_THAT_SKIPS_THE_HULL_ORDER_ARE_CAUGHT',
      bind16.e === null && bindRead !== MOVED_100 &&
        order16.e !== null && order16.e.problems.every((p) => p.code === 'REMESH_DELTA_TOPOLOGY') && !existsSync(order16.out) &&
        (bare16.e !== null ? !existsSync(bare16.out) : bareRead !== 'simple loop'),
      `rebind skipped: written, vertex 100 binds ${bindRead} (RM11 requires ${MOVED_100}); hull order skipped: ${order16.e === null ? 'written' : order16.e.problems.map((p) => `${p.code} ${p.detail.slice(0, 140)}`).join(' | ')}; and with the topology gate out: ${bareRead}`,
      'a gate nobody has seen fail is not a gate: the rebind is held by RM11\'s hand figure (rigc cannot see a binding that is merely wrong), and the hull order by the replay\'s own topology gate — and behind it by the next reader',
    );

    // RM17 — issue #541 through the shared checkSide: RM01's remesh.json against a separate `check` on each tree, by CLI.
    const check17 = (rig: string, name: string): { status: number; out: string; fig: unknown } => {
      const o = join(root, `check-${name}`);
      const run = runCli(['check', '--rig', rig, '--parts', fx.parts, '--out', o]);
      return { ...run, fig: readJsonFile(join(o, 'check.json')) };
    };
    const rev17 = check17(out1, 'rm17-revision');
    const in17 = check17(input, 'rm17-input');
    const side17 = prov1?.check.revision;
    const driftRev17 = side17 === undefined ? ['no remesh.json'] : checkSideDrift(side17, rev17.out, rev17.fig);
    const driftIn17 = prov1 === null ? ['no remesh.json'] : checkSideDrift(prov1.check.input, in17.out, in17.fig);
    const keys17 = existsSync(join(out1, PROVENANCE_FILE)) ? (JSON.parse(readFileSync(join(out1, PROVENANCE_FILE), 'utf8')) as { check: { input: Record<string, unknown>; revision: Record<string, unknown> } }).check : null;
    const order17 = 'pass,measured,not_met,skipped,physics,line,status';
    say(
      'RM17_REMESH_JSON_CARRIES_THE_CHECK_LINE_AND_EVERY_BLOCKS_STATUS_A_SEPARATE_CHECK_ON_THE_SAME_TREE_REPORTS',
      rev17.status === 0 &&
        in17.status === 0 &&
        driftRev17.length === 0 &&
        driftIn17.length === 0 &&
        side17?.line.startsWith('check: PASS; ') === true &&
        Object.keys(keys17?.input ?? {}).join() === order17 &&
        Object.keys(keys17?.revision ?? {}).join() === order17,
      `revision: check exit ${rev17.status}, carried ${JSON.stringify(side17?.line ?? null)}, ${driftRev17.length} difference(s)${driftRev17.length === 0 ? '' : `: ${driftRev17.join(' | ')}`}; statuses ${side17 === undefined ? 'none' : Object.entries(side17.status).map(([k, st]) => `${k} ${st}`).join(', ')}; input: check exit ${in17.status}, ${driftIn17.length} difference(s)${driftIn17.length === 0 ? '' : `: ${driftIn17.join(' | ')}`}; key order ${Object.keys(keys17?.revision ?? {}).join(',')}`,
      'issue #541: remesh carries check\'s last line and every block\'s status through the checkSide retune shares, on both sides, equal to a separate check of the same tree (the mutants are RN09\'s, on the same reader)',
    );

    // RM18 — issue #536's bar: one package with `turn` (the contour fixture, strip at depth 0.6 and mark at 0.2 under
    // pivot 0.5, so both parts are carried), its mark — a contour mesh — revised by a delta of no ops, so the part is
    // unchanged. The whole-rig build's row (mode contour), the delta row and the mark's bindings in rigc's compile of
    // the input (skeleton.model.json) name one list, turn_mark_body by hand (the mark's one segment is on body); before
    // the fix the contour row named body, the template bone, and the delta row the twin.
    const tc = draftConfig(DRAFT_COARSE_GRID);
    tc.meshes = { ...(tc.meshes as Record<string, unknown>), mark: DRAFT_CONTOUR_MARK };
    tc.regions = {};
    tc.turn = { pivot: 0.5, depths: { strip: 0.6, mark: 0.2 } };
    const tfx = writeRigFixture(join(root, 'fx-turn'), tc, draftImages(), draftParts());
    const tInput = join(root, 'input-turn');
    rigStage({ config: tfx.config, parts: tfx.parts, out: tInput }, runner, join(root, 'input-turn-gate'), () => {});
    const tBuild = join(root, 'turn-build');
    runner(['build', '--rig', join(tInput, 'rig.json'), '--motion', join(tInput, 'motion.json'), '--out', tBuild]);
    const tModel = existsSync(join(tBuild, RIGC_MODEL_DOCUMENT)) ? (JSON.parse(readFileSync(join(tBuild, RIGC_MODEL_DOCUMENT), 'utf8')) as { skins: Array<{ name: string; attachments: Record<string, Record<string, { uvs: number[]; triangles: number[]; hull: number; vertices: { bindings: Array<Array<{ bone: string }>> } }>> }> }) : null;
    const tMark = tModel?.skins.find((sk) => sk.name === 'default')?.attachments.mark?.mark;
    const markBound = tMark === undefined ? null : [...new Set(tMark.vertices.bindings.flatMap((v) => v.map((e) => e.bone)))].sort();
    const tDelta = request('delta-turn', {
      ...deltaDoc([], { slot: 'mark', attachment: 'mark' }),
      source: tMark === undefined ? {} : { vertexCount: tMark.uvs.length / 2, triangleCount: tMark.triangles.length / 3, hullLength: tMark.hull, hash: createHash('sha256').update(JSON.stringify(tMark)).digest('hex') },
    });
    const tOut = join(root, 'out-turn');
    const e18 = refusals(() => remeshStage({ rig: tInput, config: tfx.config, parts: tfx.parts, part: 'mark', delta: tDelta, out: tOut }, runner, rigc, versions, join(root, 'scratch-turn'), () => {}));
    const markRow = (d: string): { mode?: string; bones?: string[] } | undefined => ((readJsonFile(join(d, 'mesh_report.json')) as unknown as Array<{ part: string; mode?: string; bones?: string[] }> | null) ?? []).find((r) => r.part === 'mark');
    const wholeRow = markRow(tInput);
    const deltaRow18 = existsSync(tOut) ? markRow(tOut) : undefined;
    say(
      'RM18_UNDER_A_TURN_THE_CONTOUR_ROW_AND_THE_DELTA_ROW_OF_AN_UNCHANGED_PART_NAME_THE_BONES_THE_MODEL_BINDS',
      e18 === null &&
        wholeRow?.mode === 'contour' &&
        deltaRow18?.mode === 'delta' &&
        JSON.stringify(markBound) === JSON.stringify(['turn_mark_body']) &&
        JSON.stringify(wholeRow.bones) === JSON.stringify(markBound) &&
        JSON.stringify(deltaRow18.bones) === JSON.stringify(markBound),
      `${codes(e18)}; whole-rig row (mode ${wholeRow?.mode}) ${JSON.stringify(wholeRow?.bones)}; delta row (mode ${deltaRow18?.mode}) ${JSON.stringify(deltaRow18?.bones)}; skeleton.model.json bindings ${JSON.stringify(markBound)}`,
      'issue #536 bar: a consumer diffing two reports of one package sees a bone change only when the binding changed — the whole-rig build and remesh --delta name the same bones for an unchanged part, and they are the bones rigc compiles the binding to',
    );

    // RM20 — issue #613: a delta over a rig with `stops`. `rig` hangs the next link of a stopped chain, and the skirt's
    // weights, from the drawn link `<link>_d`, which rigc's reader generates by expanding `stops` and `rig.json`'s own
    // bones never declare. The fixture is the stop rig's (RG490: two legs, a skirt on two 2-link chains held off the
    // legs). By hand from the config: every skirt link stands on a vertical line, so its setup
    // frame turns 270 (y up) and its drawn link stands on the same frame; a crop move of (+1, 0) — one pixel right — is
    // local (0, +1) in such a frame (local x runs down the crop, local y to the right), so each binding of the moved
    // vertex keeps its x and its share and gains 1 in y. The crop position is the part's box less PAD plus uv x size.
    // The mutant reads the frames off the bones as written: before the fix that threw uncaught in rig-c's evaluate.
    const sRec = (name: string, from: string, x: number, y: number, w: number, h: number): PartsFile['parts'][number] => ({ name, from, x, y, w, h, opaque_px: w * h, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 });
    const sParts: PartsFile = { rig_size: [120, 160], scale_rig_per_source: 1, parts: [sRec('leg_r', 'full:legwear', 32, 80, 20, 64), sRec('leg_l', 'full:author:leg_l', 68, 80, 20, 64), sRec('skirt', 'full:bottomwear', 24, 70, 72, 68)], ghost_px: {} };
    const sImages = new Map<string, Raster>([['leg_r', block(20, 64)], ['leg_l', block(20, 64)], ['skirt', block(72, 68)]]);
    const sConfig = {
      key: 'stop_remesh',
      assemble: { rig_scale: 1, plan: [['leg_r', 'full', 'legwear'], ['leg_l', 'full', 'author:leg_l'], ['skirt', 'full', 'bottomwear']] },
      bones: [
        { name: 'hip', parent: 'root', at: [60, 72] },
        { chain: 'leg_r', parent: 'hip', points: [[42, 80], [42, 112]], tip: [42, 140] },
        { chain: 'leg_l', parent: 'hip', points: [[78, 80], [78, 112]], tip: [78, 140] },
        { chain: 'skirt_r', parent: 'hip', points: [[34, 78], [34, 108]], tip: [34, 134] },
        { chain: 'skirt_l', parent: 'hip', points: [[86, 78], [86, 108]], tip: [86, 134] },
      ],
      meshes: { leg_r: { grid: 8, r: 8, segments: ['leg_r'] }, leg_l: { grid: 8, r: 8, segments: ['leg_l'] }, skirt: { grid: 8, r: 10, segments: ['skirt_r', 'skirt_l', ['hip', [34, 74], [86, 74]]] } },
      regions: {},
      // A stop holds a link a constraint swings (rigc refuses one nothing writes), so the skirt keeps RG490's physics.
      constraints: [
        { name: 'skirt_r0_physics', type: 'physics', bone: 'skirt_r0', rotate: 1, inertia: 0.5, strength: 60, damping: 0.85, wind: 2, gravity: 5, mass: 1, mix: 1 },
        { name: 'skirt_r1_physics', type: 'physics', bone: 'skirt_r1', rotate: 1, inertia: 0.5, strength: 40, damping: 0.85, wind: 8, gravity: 15, mass: 1, mix: 1 },
        { name: 'skirt_l0_physics', type: 'physics', bone: 'skirt_l0', rotate: 1, inertia: 0.5, strength: 60, damping: 0.85, wind: -2, gravity: 5, mass: 1, mix: 1 },
        { name: 'skirt_l1_physics', type: 'physics', bone: 'skirt_l1', rotate: 1, inertia: 0.5, strength: 40, damping: 0.85, wind: -8, gravity: 15, mass: 1, mix: 1 },
      ],
      stops: [
        { chain: 'skirt_r', against: 'leg_r0', at: [54, 0], inward: 0, outward: 60, lower: { inward: 0, outward: 30 } },
        { chain: 'skirt_l', against: 'leg_l0', at: [54, 0], inward: 0, outward: 60, lower: { inward: 0, outward: 30 } },
      ],
      motion: { duration: 2, tracks: [{ bone: 'hip', prop: 'translatex', amp: 16, period: 2, phase: 0 }] },
    };
    const sfx = writeRigFixture(join(root, 'fx-stops'), sConfig, sImages, sParts);
    const sInput = join(root, 'input-stops');
    const sRigE = refusals(() => rigStage({ config: sfx.config, parts: sfx.parts, out: sInput }, runner, join(root, 'input-stops-gate'), () => {}));
    type SkirtAtt = StripAtt & { width: number; height: number };
    const sRig = existsSync(join(sInput, 'rig.json')) ? (JSON.parse(readFileSync(join(sInput, 'rig.json'), 'utf8')) as { bones: RigSpec['bones']; stops?: unknown; skins: { default: Record<string, Record<string, SkirtAtt>> } }) : null;
    const sNames = new Set((sRig?.bones ?? []).map((b) => b.name));
    const r1Parent20 = sRig?.bones.find((b) => b.name === 'skirt_r1')?.parent;
    const DRAWN = ['skirt_r0_d', 'skirt_r1_d', 'skirt_l0_d', 'skirt_l1_d'];
    let asWritten20 = 'no rig';
    if (sRig !== null) {
      try {
        computeExactFrameTransforms(sRig.bones);
        asWritten20 = 'posed';
      } catch (err) {
        asWritten20 = `threw: ${(err as Error).message}`;
      }
    }
    const frames20 = sRig === null ? null : deltaFrames(sRig as unknown as Record<string, unknown>, 'rig.json');
    const fr = (n: string): BoneTransform | undefined => (frames20 === null || Array.isArray(frames20) ? undefined : frames20.get(n));
    const drawnOnLink = DRAWN.every((d) => {
      const a = fr(d);
      const b = fr(d.slice(0, -2));
      return a !== undefined && b !== undefined && a.worldX === b.worldX && a.worldY === b.worldY && Math.abs(a.worldRotation - 270) < 1e-9 && Math.abs(b.worldRotation - 270) < 1e-9;
    });
    const sSkirt = sRig?.skins.default.skirt?.skirt;
    const sv = sSkirt === undefined ? -1 : sSkirt.weights.findIndex((w) => w.length > 0 && w.every((e) => DRAWN.includes(e.bone)));
    const sBuild = join(root, 'stops-build');
    runner(['build', '--rig', join(sInput, 'rig.json'), '--motion', join(sInput, 'motion.json'), '--out', sBuild]);
    const sModel = existsSync(join(sBuild, RIGC_MODEL_DOCUMENT)) ? (JSON.parse(readFileSync(join(sBuild, RIGC_MODEL_DOCUMENT), 'utf8')) as { skins: Array<{ name: string; attachments: Record<string, Record<string, unknown>> }> }) : null;
    const sHash = createHash('sha256').update(JSON.stringify(sModel?.skins.find((sk) => sk.name === 'default')?.attachments.skirt?.skirt ?? null)).digest('hex');
    const sFrom: [number, number] = sSkirt === undefined || sv < 0 ? [0, 0] : [24 - PAD + sSkirt.uvs[2 * sv] * sSkirt.width, 70 - PAD + sSkirt.uvs[2 * sv + 1] * sSkirt.height];
    const sDelta = request('delta-stops', {
      ...deltaDoc([{ op: 'move', v: sv, from: sFrom, to: [sFrom[0] + 1, sFrom[1]] }], { slot: 'skirt', attachment: 'skirt' }),
      source: sSkirt === undefined ? {} : { vertexCount: sSkirt.uvs.length / 2, triangleCount: sSkirt.triangles.length / 3, hullLength: sSkirt.hull, hash: sHash },
    });
    const sStage = (name: string, plant: RemeshPlant = {}): { e: PartsError | null; out: string; r: RemeshResult | null } => {
      const out = join(root, `out-${name}`);
      let r: RemeshResult | null = null;
      const e = refusals(() => (r = remeshStage({ rig: sInput, config: sfx.config, parts: sfx.parts, part: 'skirt', delta: sDelta, out }, runner, rigc, versions, join(root, `scratch-${name}`), () => {}, plant)));
      return { e, out, r };
    };
    const sDigest = existsSync(sInput) ? treeDigest(sInput) : '';
    const fixed20 = sStage('stops');
    const mutant20 = sStage('stops-mutant', { unexpandedStops: true });
    const sOut = existsSync(fixed20.out) ? (JSON.parse(readFileSync(join(fixed20.out, 'rig.json'), 'utf8')) as typeof sRig) : null;
    const before20 = sSkirt === undefined || sv < 0 ? [] : sSkirt.weights[sv];
    const after20 = sOut?.skins.default.skirt?.skirt?.weights[sv] ?? [];
    const rebound20 = before20.length > 0 && after20.length === before20.length && before20.every((b, i) => after20[i].bone === b.bone && after20[i].weight === b.weight && Math.abs(after20[i].x - b.x) <= 0.001 && Math.abs(after20[i].y - (b.y + 1)) <= 0.001);
    const m20 = mutant20.e?.problems ?? [];
    const mutantNamed = m20.length > 0 && m20.every((p) => p.code === 'REMESH_BONE_ORDER') && m20.some((p) => /bones\[\d+\] "skirt_r1"$/.test(p.object) && p.detail.startsWith('names parent "skirt_r0_d", which no bone declares')) && !existsSync(mutant20.out);
    say(
      'RM20_A_DELTA_OVER_A_RIG_WITH_STOPS_READS_ITS_FRAMES_AS_RIGC_EXPANDS_THEM_AND_IS_WRITTEN_GATED_AND_CHECKED',
      sRigE === null &&
        Array.isArray(sRig?.stops) &&
        r1Parent20 === 'skirt_r0_d' &&
        !sNames.has('skirt_r0_d') &&
        asWritten20 === 'threw: bone "skirt_r1" names parent "skirt_r0_d", which is not declared before it' &&
        drawnOnLink &&
        sv >= 0 &&
        fixed20.e === null &&
        fixed20.r !== null &&
        (fixed20.r as RemeshResult).provenance.check.revision.pass === (fixed20.r as RemeshResult).provenance.check.input.pass &&
        (fixed20.r as RemeshResult).provenance.check.revision.measured.join() === (fixed20.r as RemeshResult).provenance.check.input.measured.join() &&
        rebound20 &&
        remeshMoves(sInput, fixed20.out, 'skirt').length === 0 &&
        mutantNamed &&
        treeDigest(sInput) === sDigest,
      `rig ${sRigE === null ? 'written' : sRigE.problems.map(problemLine).join(' | ').slice(0, 600)}; skirt_r1 hangs from ${r1Parent20}, declared in rig.json: ${sNames.has('skirt_r0_d')}; the bones as written to rig-c's evaluate: ${asWritten20}; drawn links on their links' frames at 270: ${drawnOnLink}; vertex ${sv} ${JSON.stringify(before20)} -> ${JSON.stringify(after20)}; remesh ${codes(fixed20.e)}, check ${fixed20.r === null ? 'not run' : `input ${(fixed20.r as RemeshResult).provenance.check.input.pass ? 'PASS' : `FAIL (${(fixed20.r as RemeshResult).provenance.check.input.not_met.join(', ')})`}, revision ${(fixed20.r as RemeshResult).provenance.check.revision.pass ? 'PASS' : `FAIL (${(fixed20.r as RemeshResult).provenance.check.revision.not_met.join(', ')})`} over ${(fixed20.r as RemeshResult).provenance.check.revision.measured.length} bar(s)`}; mutant (stops not expanded): ${m20.map((p) => `${p.code} ${p.object} ${p.detail.slice(0, 60)}`).join(' | ') || 'written'}`,
      'issue #613 bar 1: rigc expands stops before it resolves a parent, so the input rigc gated green is posed the same way here, and a mesh edit on such a rig is built, check measuring on the revision what it measured on the input — before the fix the remesh exited 1 on an uncaught rig-c error; the bindings are held to the hand figure, since rigc cannot see a binding that is merely wrong',
    );

    // RM21 — issue #613's refusals, read off deltaFrames, the frames the delta path reads: a child declared before its
    // parent, a parent no bone declares, a two-bone cycle (whose first bone's parent is declared after it), a bone inherit
    // rig-c resolves to no mode, and stops rig-c's expansion refuses — each named, none thrown. Beside them: a rig in
    // order without stops is posed exactly as rig-c poses its bones as written, so no byte read through it moves; and
    // through the stage, a child declared before its parent never reaches the frames, since rigc's gate over the input
    // refuses it first by its own rule. The mutant: the same bones handed to rig-c's evaluate as written throw.
    const bn = (name: string, parent?: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ name, ...(parent === undefined ? {} : { parent }), x: 0, y: 10, ...extra });
    const rigOf = (bones: unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> => ({ bones, ...extra });
    const fp = (rig: Record<string, unknown>): string => {
      let v: ReturnType<typeof deltaFrames> | string;
      try {
        v = deltaFrames(rig, 'rig.json');
      } catch (err) {
        v = `threw ${(err as Error).message}`;
      }
      return typeof v === 'string' ? v : Array.isArray(v) ? v.map((p) => `${p.code} ${p.object} — ${p.detail}`).join(' | ') : 'frames';
    };
    const raw = (bones: unknown[]): string => {
      try {
        computeExactFrameTransforms(bones as RigSpec['bones']);
        return 'posed';
      } catch (err) {
        return `threw ${(err as Error).message}`;
      }
    };
    const fwd = [bn('root'), bn('b', 'c'), bn('c', 'root')];
    const gone = [bn('root'), bn('b', 'nowhere')];
    const cyc = [bn('root'), bn('a', 'b'), bn('b', 'a')];
    const inh = [bn('root'), bn('b', 'root', { inherit: 'sideways' })];
    const ORDER_TAIL = "; a parent declared before its child is required, as rigc's rig reader resolves it (CE_RIG_BONE_PARENT_ORDER), and nothing was written";
    const cases21: Array<[string, string, string]> = [
      ['child before parent', fp(rigOf(fwd)), `REMESH_BONE_ORDER rig.json bones[1] "b" — names parent "c", which is declared after it, at bones[2]${ORDER_TAIL}`],
      ['missing parent', fp(rigOf(gone)), `REMESH_BONE_ORDER rig.json bones[1] "b" — names parent "nowhere", which no bone declares${ORDER_TAIL}`],
      ['cycle', fp(rigOf(cyc)), `REMESH_BONE_ORDER rig.json bones[1] "a" — names parent "b", which is declared after it, at bones[2]${ORDER_TAIL}`],
      ['inherit', fp(rigOf(inh)), 'REMESH_BONES_POSED rig.json bones — rig-c cannot pose them at the setup pose: bone "b" inherit is "sideways", which the runtime resolves to no mode; the delta\'s crop px are read through those frames, so nothing was written'],
    ];
    const badStops = fp(rigOf([bn('root'), bn('b', 'root')], { stops: [{ chain: 's', links: ['nowhere'], against: 'b', at: [0, 0], inward: 0, outward: 1 }] }));
    const raws21 = [raw(fwd), raw(gone), raw(cyc)];
    const plain = [bn('root'), bn('a', 'root', { rotation: 30 }), bn('b', 'a', { rotation: -15, scaleX: 2 })];
    const plainFrames = deltaFrames(rigOf(plain), 'rig.json');
    const plainRaw = computeExactFrameTransforms(plain as unknown as RigSpec['bones']);
    const same21 = !Array.isArray(plainFrames) && [...plainRaw].every(([k, t]) => JSON.stringify(plainFrames.get(k)) === JSON.stringify(t)) && plainFrames.size === plainRaw.size;
    // Through the stage: the strip input with tail1_ctl declared before tail0, its parent, rewritten in the writer's text.
    const swapIn = join(root, 'input-swapped');
    cpSync(input, swapIn, { recursive: true });
    const swapRig = JSON.parse(readFileSync(join(swapIn, 'rig.json'), 'utf8')) as { bones: Array<{ name: string; parent?: string }> };
    const i0 = swapRig.bones.findIndex((b) => b.name === 'tail0');
    const i1 = swapRig.bones.findIndex((b) => b.name === 'tail1_ctl');
    const swapped = i0 >= 0 && i1 === i0 + 1 && swapRig.bones[i1].parent === 'tail0';
    if (swapped) [swapRig.bones[i0], swapRig.bones[i1]] = [swapRig.bones[i1], swapRig.bones[i0]];
    writeFileSync(join(swapIn, 'rig.json'), rigJsonText(swapRig));
    const swap21 = dStage('swapped', deltaDoc([{ op: 'remove', v: 110 }]), { rig: swapIn });
    const swapLine = swap21.e?.problems.map((p) => `${p.code} ${p.detail}`).join(' | ') ?? 'written';
    say(
      'RM21_A_BONE_THE_FRAMES_CANNOT_POSE_IS_REFUSED_BY_NAME_AND_A_RIG_IN_ORDER_IS_POSED_AS_WRITTEN',
      cases21.every(([, got, want]) => got === want) &&
        badStops.startsWith('REMESH_BONES_POSED rig.json stops — rig-c\'s expansion refuses them: ') && badStops.includes('"nowhere"') &&
        raws21.every((r) => r.startsWith('threw bone "')) &&
        same21 &&
        swapped &&
        swap21.e !== null && swap21.e.problems.length === 1 && swap21.e.problems[0].code === 'REMESH_RIGC_GREEN' && swapLine.includes('bone "tail1_ctl" names parent "tail0", which is not declared before it') && !existsSync(swap21.out),
      `${cases21.map(([what, got, want]) => `${what}: ${got === want ? 'named' : `got ${got.slice(0, 160)}`}`).join('; ')}; bad stops: ${badStops.slice(0, 140)}; the same bones to rig-c's evaluate as written: ${raws21.map((r) => r.slice(0, 70)).join(' / ')}; in order without stops posed as written: ${same21}; through the stage, tail1 before tail0 (swapped ${swapped}, bones ${swapRig.bones.map((b) => b.name).join(',')}): ${swapLine.slice(0, 200)}`,
      'issue #613 bar 2: an uncaught throw is a remesh that exits 1 with no line to act on; nothing is sorted into an order rigc would refuse to load, and a rig already in order is read exactly as before',
    );

    // ---- issue #617: --record-input-check writes the input's check once, --input-check reuses it when it is bound ----
    // RM30 — the positive control, through the CLI: RM01's request again with --record-input-check, then once more with
    // that record as --input-check. The record run writes RM01's files apart from the recorded-check hash row and the record; the reuse run prints the line in
    // place of every [check-input] line and writes RM01's files apart from the recorded-check hash row byte for byte, its check.input included. The number of
    // rows is counted here off the disk: every file under the input, parts.json, every file under parts/.
    const remeshArgs = ['remesh', '--rig', input, '--config', fx.config, '--parts', fx.parts, '--part', 'strip', '--mesh', gridReq];
    const rec30 = join(root, 'rec30');
    const runRec30 = runCli([...remeshArgs, '--out', rec30, '--record-input-check']);
    const record30 = join(rec30, INPUT_CHECK_FILE);
    const reuse30 = join(root, 'reuse30');
    const runReuse30 = runCli([...remeshArgs, '--out', reuse30, '--input-check', record30]);
    const filesUnder = (d: string): number => (existsSync(d) ? treeDigest(d).split('\n').length : 0);
    const rows30 = filesUnder(input) + 1 + filesUnder(join(fx.parts, 'parts'));
    const line30 = `  check-input: not run — ${record30} (${INPUT_CHECK_SPEC}) is bound to this input by ${rows30} sha256 row(s) (rig ${filesUnder(input)}, parts ${rows30 - filesUnder(input)}, requirements 0)`;
    const withoutRecord = (d: string): string => {
      const doc = readJsonFile(join(d, PROVENANCE_FILE)) as { revision: Array<{ path: string }> } | null;
      if (doc === null) return 'absent';
      doc.revision = doc.revision.filter((row) => row.path !== INPUT_CHECK_FILE);
      const hash = createHash('sha256').update(rigJsonText(doc)).digest('hex');
      return treeDigest(d).split('\n').filter((l) => !l.startsWith(`${INPUT_CHECK_FILE} `)).map((l) => l.startsWith(`${PROVENANCE_FILE} `) ? `${PROVENANCE_FILE} ${hash}` : l).join('\n');
    };
    const checkInputSpan = (dir: string): string => {
      if (!existsSync(join(dir, PROVENANCE_FILE))) return 'absent';
      const t = readFileSync(join(dir, PROVENANCE_FILE), 'utf8');
      const i = t.indexOf('"input": {', t.indexOf('"check": {'));
      return t.slice(i, t.indexOf('"revision": {', i));
    };
    const rec30Json = readJsonFile(record30) as { spec?: string; rig?: { dir: string }; check?: unknown } | null;
    say(
      'RM30_A_RECORDED_INPUT_CHECK_BOUND_TO_THE_INPUT_IS_REUSED_AND_THE_REVISION_IS_THE_ONE_A_MEASURED_RUN_WRITES',
      runRec30.status === 0 &&
        withoutRecord(rec30) === treeDigest(out1) && revisionRowsAgree(rec30, PROVENANCE_FILE, input) &&
        rec30Json?.spec === INPUT_CHECK_SPEC &&
        rec30Json.rig?.dir === resolve(input) &&
        JSON.stringify(rec30Json.check) === JSON.stringify(prov1?.check.input) &&
        runRec30.out.includes('[check-input]') &&
        runReuse30.status === 0 &&
        treeDigest(reuse30) === treeDigest(out1) &&
        checkInputSpan(reuse30) === checkInputSpan(out1) &&
        checkInputSpan(out1).startsWith('"input": {') &&
        runReuse30.out.includes(line30) &&
        !runReuse30.out.includes('[check-input]') &&
        runReuse30.out.includes('[check-revision]') &&
        !run1.out.includes('check-input: not run') &&
        !run1.out.includes(INPUT_CHECK_FILE) &&
        treeDigest(input) === inputDigest,
      `record run: exit ${runRec30.status}, ${filesUnder(rec30)} file(s), RM01's files apart from the recorded-check hash row ${withoutRecord(rec30) === treeDigest(out1) ? 'byte for byte' : 'NOT byte for byte'}, the record's check ${JSON.stringify(rec30Json?.check) === JSON.stringify(prov1?.check.input) ? 'is' : 'is NOT'} RM01's check.input; reuse run: exit ${runReuse30.status}, the line ${runReuse30.out.includes(line30) ? 'printed' : `NOT printed (wanted ${JSON.stringify(line30)})`}, ${runReuse30.out.split('\n').filter((l) => l.startsWith('[check-input]')).length} [check-input] line(s), files ${treeDigest(reuse30) === treeDigest(out1) ? "RM01's byte for byte" : "NOT RM01's"}, check.input text ${checkInputSpan(reuse30) === checkInputSpan(out1) ? `identical (${checkInputSpan(out1).length} chars)` : 'differs'}`,
      'issue #617 bars 1 and 4: a strip of candidates against one inspected rig measures the input once; the reuse writes what a measured run writes, and a run without either flag prints and writes what it did before',
    );

    // RM31 — a record that is not this input's is refused by name before anything is built, nothing written: one byte of
    // an input image changed (on a copy of the input, the record's rig.dir pointed at the copy, so that byte is the only
    // difference), a row missing, another rig-parts version (the stage's "selftest" against the CLI's), another rigc (its
    // --version output with a line added), and a requirements file the record was not measured with.
    const input31 = join(root, 'input31');
    cpSync(input, input31, { recursive: true });
    const plantRecord = (name: string, edit: (r: Record<string, unknown>) => void): string => {
      const r = JSON.parse(readFileSync(record30, 'utf8')) as Record<string, unknown>;
      edit(r);
      const at = join(root, `${name}.json`);
      writeFileSync(at, `${JSON.stringify(r, null, 2)}\n`);
      return at;
    };
    const record31 = plantRecord('record31', (r) => ((r.rig as { dir: string }).dir = resolve(input31)));
    const pngAt = join(input31, 'images', 'strip.png');
    const before31 = readFileSync(pngAt);
    const flipped = new Uint8Array(before31);
    flipped[flipped.length - 1] ^= 1;
    writeFileSync(pngAt, flipped);
    const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
    const runByte31 = runCli(['remesh', '--rig', input31, '--config', fx.config, '--parts', fx.parts, '--part', 'strip', '--mesh', gridReq, '--out', join(root, 'out31-byte'), '--input-check', record31]);
    const byteLine = `REMESH_INPUT_CHECK_BOUND: ${record31} rig.files "images/strip.png" — is "${before31.length} bytes sha256 ${sha(before31)}"; this run's input requires "${flipped.length} bytes sha256 ${sha(flipped)}"`;
    const failLines = (out: string): string[] => out.split('\n').filter((l) => l.startsWith('  FAIL  '));
    const recordedParts = (JSON.parse(readFileSync(record30, 'utf8')) as { versions: { parts: string } }).versions.parts;
    const noRow = plantRecord('record31-row', (r) => {
      const rig = r.rig as { files: Array<{ path: string }> };
      rig.files = rig.files.filter((f) => f.path !== 'motion.json');
    });
    const reqs31 = join(root, 'reqs31.json');
    writeFileSync(reqs31, `${JSON.stringify({ spec: 'spine-parts-requirements/1', fps: 12, requirements: [] })}\n`);
    const added: RigcRunner = (args) => {
      const r = runner(args);
      return args[0] === '--version' ? { ...r, out: `${r.out.trim()}\nplanted: a second rigc\n` } : r;
    };
    const direct31 = (name: string, over: Partial<RemeshInput>, run: RigcRunner, partsVersion: string): { e: PartsError | null; out: string; log: string[] } => {
      const out = join(root, `out31-${name}`);
      const log: string[] = [];
      const e = refusals(() => remeshStage({ rig: input, config: fx.config, parts: fx.parts, part: 'strip', mesh: gridReq, out, ...over }, run, rigc, { parts: partsVersion, rigc: 'selftest' }, join(root, `scratch31-${name}`), (l) => log.push(l)));
      return { e, out, log };
    };
    const recordPs1024 = plantRecord('record31-ps1024', (r) => {
      const o = r.options as Record<string, unknown>;
      r.options = { page_edges: o.page_edges, pack_shape: o.pack_shape, page_size: 1024, requirements: o.requirements };
    });
    const cases31: Array<[string, { e: PartsError | null; out: string; log: string[] }, string]> = [
      ['another rig-parts', direct31('version', { inputCheck: record30 }, runner, 'selftest'), `REMESH_INPUT_CHECK_BOUND ${record30} versions.parts`],
      ['another rigc', direct31('rigc', { inputCheck: record30 }, added, recordedParts), `REMESH_INPUT_CHECK_BOUND ${record30} versions.rigc`],
      ['a row missing', direct31('row', { inputCheck: noRow }, runner, recordedParts), `REMESH_INPUT_CHECK_BOUND ${noRow} rig.files "motion.json"`],
      ['a requirements file', direct31('reqs', { inputCheck: record30, requirements: reqs31 }, runner, recordedParts), `REMESH_INPUT_CHECK_BOUND ${record30} options.requirements`],
      ['page_size 1024 vs 2048', direct31('ps-1024-2048', { inputCheck: recordPs1024, pageSize: 2048 }, runner, recordedParts), `REMESH_INPUT_CHECK_BOUND ${recordPs1024} options.page_size`],
      ['page_size absent vs 1024', direct31('ps-absent-1024', { inputCheck: record30, pageSize: 1024 }, runner, recordedParts), `REMESH_INPUT_CHECK_BOUND ${record30} options.page_size`],
      ['page_size 1024 vs absent', direct31('ps-1024-absent', { inputCheck: recordPs1024 }, runner, recordedParts), `REMESH_INPUT_CHECK_BOUND ${recordPs1024} options.page_size`],
    ];
    const named31 = (c: { e: PartsError | null }): string => c.e?.problems.map((p) => `${p.code} ${p.object}`).join(' | ') ?? 'written';
    say(
      'RM31_A_RECORD_OF_ANOTHER_BYTE_ROW_VERSION_RIGC_OR_REQUIREMENTS_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_BUILT',
      runByte31.status === 1 &&
        failLines(runByte31.out).length === 1 &&
        failLines(runByte31.out)[0] === `  FAIL  ${byteLine} — the input's images/strip.png is not the bytes the check read, so the recorded check is not this input's and nothing was written (see rig-parts guide REMESH_INPUT_CHECK_BOUND)` &&
        !runByte31.out.includes('baseline') &&
        !existsSync(join(root, 'out31-byte')) &&
        cases31.every(([, c, want]) => named31(c) === want && c.log.length === 0 && !existsSync(c.out)) &&
        (cases31[0][1].e?.problems[0].detail.startsWith(`is ${JSON.stringify(recordedParts)}; this run's input requires "selftest"`) ?? false) &&
        (cases31[1][1].e?.problems[0].detail.includes('planted: a second rigc') ?? false) &&
        (cases31[2][1].e?.problems[0].detail.startsWith('is "absent"; this run\'s input requires "') ?? false) &&
        (cases31[3][1].e?.problems[0].detail.startsWith(`is null; this run's input requires {"path":${JSON.stringify(resolve(reqs31))},"sha256":"`) ?? false) &&
        (cases31[4][1].e?.problems[0].detail.startsWith('is 1024; this run\'s input requires 2048 — the check packed its pages another way') ?? false) &&
        (cases31[5][1].e?.problems[0].detail.startsWith('is "absent"; this run\'s input requires 1024 — the check packed its pages another way') ?? false) &&
        (cases31[6][1].e?.problems[0].detail.startsWith('is 1024; this run\'s input requires "absent" — the check packed its pages another way') ?? false) &&
        treeDigest(input) === inputDigest,
      `one byte: exit ${runByte31.status}, ${failLines(runByte31.out).map((l) => l.trim().slice(0, 220)).join(' | ')}; ${cases31.map(([what, c]) => `${what}: ${named31(c)} (${c.log.length} line(s) logged, ${existsSync(c.out) ? 'WRITTEN' : 'nothing written'})`).join('; ')}`,
      'issue #617 bar 2: a record is reused only when every file the input check reads, the requirements it was given and both versions are this run\'s — anything else is a check of another input, named by its row with the value recorded and the value required',
    );

    // RM32 — the flags and the file: --input-check twice or without a value and --record-input-check twice are usage
    // errors (exit 2); a path that is no file, a file that is no JSON, another spec and a check side of another shape are
    // REMESH_INPUT_CHECK_FILE (exit 1), each before anything is built; nothing is written.
    const u32 = join(root, 'usage32');
    const twice32 = runCli([...remeshArgs, '--out', u32, '--input-check', record30, '--input-check', record30]);
    const bare32 = runCli([...remeshArgs, '--out', u32, '--input-check']);
    const switch32 = runCli([...remeshArgs, '--out', u32, '--record-input-check', '--record-input-check']);
    const missing32 = join(root, 'no-record.json');
    const nojson32 = join(root, 'record32.txt');
    writeFileSync(nojson32, 'not a record\n');
    const spec32 = plantRecord('record32-spec', (r) => (r.spec = 'rig-parts-remesh/1'));
    const side32 = plantRecord('record32-side', (r) => delete (r.check as Record<string, unknown>).line);
    const psZero32 = plantRecord('record32-ps0', (r) => ((r.options as Record<string, unknown>).page_size = 0));
    const psStr32 = plantRecord('record32-ps-str', (r) => ((r.options as Record<string, unknown>).page_size = '1024'));
    const readPsZero = refusals(() => readInputCheck(psZero32, 'remesh'));
    const readPsStr = refusals(() => readInputCheck(psStr32, 'remesh'));
    const files32: Array<[string, string, string]> = [
      ['no file', missing32, `  FAIL  REMESH_INPUT_CHECK_FILE: ${missing32} — no such file; `],
      ['no JSON', nojson32, `  FAIL  REMESH_INPUT_CHECK_FILE: ${nojson32} — does not parse as JSON: `],
      ['another spec', spec32, `  FAIL  REMESH_INPUT_CHECK_FILE: ${spec32} field "spec" — is "rig-parts-remesh/1"; "${INPUT_CHECK_SPEC}" is required`],
      ['a side without its line', side32, `  FAIL  REMESH_INPUT_CHECK_FILE: ${side32} field "check" — is not a check side`],
    ];
    const fileRuns32 = files32.map(([what, at, want]) => [what, runCli([...remeshArgs, '--out', u32, '--input-check', at]), want] as const);
    say(
      'RM32_THE_INPUT_CHECK_FLAGS_TWICE_OR_WITHOUT_A_VALUE_ARE_USAGE_AND_A_FILE_THAT_IS_NO_RECORD_IS_REFUSED_BY_NAME',
      twice32.status === 2 &&
        twice32.out.includes('USAGE: --input-check is given twice') &&
        bare32.status === 2 &&
        bare32.out.includes('USAGE: --input-check needs a value') &&
        switch32.status === 2 &&
        switch32.out.includes('USAGE: --record-input-check is given twice') &&
        fileRuns32.every(([, r, want]) => r.status === 1 && failLines(r.out).length === 1 && failLines(r.out)[0].startsWith(want) && !r.out.includes('baseline')) &&
        readPsZero?.problems.length === 1 &&
        readPsZero.problems[0].code === 'REMESH_INPUT_CHECK_FILE' &&
        readPsZero.problems[0].object === `${psZero32} field "options"` &&
        readPsStr?.problems.length === 1 &&
        readPsStr.problems[0].code === 'REMESH_INPUT_CHECK_FILE' &&
        readPsStr.problems[0].object === `${psStr32} field "options"` &&
        !existsSync(u32),
      `${[twice32, bare32, switch32].map((r) => `exit ${r.status} ${r.out.split('\n')[0].trim()}`).join(' | ')}; ${fileRuns32.map(([what, r]) => `${what}: exit ${r.status} ${failLines(r.out).map((l) => l.trim().slice(0, 160)).join(' / ')}`).join('; ')}; page_size 0: ${readPsZero?.problems.map(problemLine).join(' | ')}; page_size "1024": ${readPsStr?.problems.map(problemLine).join(' | ')}`,
      'issue #617 bar 5: the flag is held as every other file flag of the command is — a usage error for the line, a named refusal for the file — and a record that is not of its spec\'s shape is never read as a check',
    );

    // RM33 — the two snapshots bracket the check (issue #617, review P2): a copy of the input whose motion.json gains a
    // trailing newline after the first snapshot and before check-input reads it (the stage's test-only hook) is refused
    // by name with both digests, computed here, and neither the record nor the revision is written.
    const input33 = join(root, 'input33');
    cpSync(input, input33, { recursive: true });
    const motion33 = join(input33, 'motion.json');
    const before33 = readFileSync(motion33);
    const after33 = Buffer.concat([before33, Buffer.from('\n')]);
    const out33 = join(root, 'out33');
    const e33 = refusals(() => remeshStage({ rig: input33, config: fx.config, parts: fx.parts, part: 'strip', mesh: gridReq, out: out33, recordInputCheck: true }, runner, rigc, versions, join(root, 'scratch33'), () => {}, { beforeInputCheck: () => writeFileSync(motion33, after33) }));
    const sha33 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
    const want33 = `REMESH_INPUT_CHECK_MOVED ${join(resolve(input33), 'motion.json')} — was ${before33.length} bytes sha256 ${sha33(before33)} when the input was first hashed and is ${after33.length} bytes sha256 ${sha33(after33)} after check-input read it`;
    const got33 = e33?.problems.map((p) => `${p.code} ${p.object} — ${p.detail}`) ?? [];
    say(
      'RM33_A_FILE_THAT_MOVES_BETWEEN_THE_FIRST_SNAPSHOT_AND_CHECK_INPUT_IS_REFUSED_BY_NAME_AND_NO_RECORD_IS_WRITTEN',
      got33.length === 1 && got33[0].startsWith(want33) && !existsSync(out33) && treeDigest(input) === inputDigest,
      `${got33.map((l) => l.slice(0, 260)).join(' | ') || 'written'}; ${existsSync(out33) ? 'WRITTEN' : 'nothing written'}`,
      'issue #617 (review P2): a record pairs its rows with the check measured from them only when the input is the same before and after the check read it; otherwise a later reuse would skip a check on bytes the check never saw',
    );
    // RM35 — issue #1273: inputCheckBinding / inputCheckText / inputCheckBoundProblems / readInputCheck / inputCheckOf bind
    // options.page_size when --page-size is given, omit it when not (so inputCheckText bytes are unchanged against a record
    // without the flag), and refuse mismatches and invalid page_size shapes by name.
    const parsed30 = readInputCheck(record30, 'remesh');
    const text30 = readFileSync(record30, 'utf8');
    const legacyText30 = rigJsonText({
      spec: INPUT_CHECK_SPEC,
      versions: parsed30.versions,
      options: { page_edges: parsed30.options.page_edges, pack_shape: parsed30.options.pack_shape, requirements: parsed30.options.requirements },
      rig: parsed30.rig,
      parts: parsed30.parts,
      check: parsed30.check,
    });
    const bindAbsent35 = inputCheckOf({ inputCheck: record30, parts: fx.parts }, resolve(input), new Map(parsed30.rig.files.map((f) => [f.path, new Uint8Array(readFileSync(join(input, f.path)))])), parsed30.options.page_edges, parsed30.options.pack_shape, recordedParts, runner, 'remesh');
    const bindPs1024 = inputCheckBinding(resolve(input), new Map(parsed30.rig.files.map((f) => [f.path, new Uint8Array(readFileSync(join(input, f.path)))])), fx.parts, undefined, parsed30.options.page_edges, parsed30.options.pack_shape, parsed30.versions, 1024);
    const recPs1024At = join(root, 'record35-ps1024.json');
    writeFileSync(recPs1024At, inputCheckText(bindPs1024, parsed30.check));
    const parsedPs1024 = readInputCheck(recPs1024At, 'remesh');
    const boundSamePs35 = inputCheckOf({ inputCheck: recPs1024At, parts: fx.parts }, resolve(input), new Map(parsed30.rig.files.map((f) => [f.path, new Uint8Array(readFileSync(join(input, f.path)))])), parsed30.options.page_edges, parsed30.options.pack_shape, recordedParts, runner, 'remesh', 1024);
    const reusePsStage35 = direct31('ps-reuse-1024', { inputCheck: recPs1024At, pageSize: 1024 }, runner, recordedParts);
    const boundProbSame35 = inputCheckBoundProblems(parsedPs1024, bindPs1024, recPs1024At, 'remesh');
    const boundProbAbsent35 = inputCheckBoundProblems(parsed30, bindAbsent35.binding!, record30, 'remesh');
    const boundProb1024v2048 = inputCheckBoundProblems(parsedPs1024, { ...bindPs1024, options: { ...bindPs1024.options, page_size: 2048 } }, recPs1024At, 'remesh');
    const boundProbAbsentv1024 = inputCheckBoundProblems(parsed30, bindPs1024, record30, 'remesh');
    const boundProb1024vAbsent = inputCheckBoundProblems(parsedPs1024, bindAbsent35.binding!, recPs1024At, 'remesh');
    const retunePsErr35 = refusals(() => retuneStage({ rig: input, config: fx.config, parts: fx.parts, out: join(root, 'out35-retune-ps'), inputCheck: recPs1024At, pageSize: 2048 }, runner, rigc, { parts: recordedParts, rigc: 'selftest' }, join(root, 'scratch35-retune'), () => {}));
    say(
      'RM35_INPUT_CHECK_BINDS_PAGE_SIZE_WHEN_GIVEN_AND_PRESERVES_EXACT_BYTES_WHEN_OMITTED',
      !Object.hasOwn(parsed30.options, 'page_size') &&
        Object.keys(parsed30.options).join(',') === 'page_edges,pack_shape,requirements' &&
        inputCheckText(bindAbsent35.binding!, parsed30.check) === text30 &&
        text30 === legacyText30 &&
        boundProbAbsent35.length === 0 &&
        Object.keys(parsedPs1024.options).join(',') === 'page_edges,pack_shape,page_size,requirements' &&
        parsedPs1024.options.page_size === 1024 &&
        boundProbSame35.length === 0 &&
        boundSamePs35.reused !== null &&
        reusePsStage35.e === null &&
        reusePsStage35.log.some((l) => l.startsWith(`  check-input: not run — ${recPs1024At} (${INPUT_CHECK_SPEC}) is bound to this input`)) &&
        !reusePsStage35.log.some((l) => l.startsWith('[check-input]')) &&
        boundProb1024v2048.length === 1 &&
        boundProb1024v2048[0].object === `${recPs1024At} options.page_size` &&
        boundProb1024v2048[0].detail.startsWith('is 1024; this run\'s input requires 2048 — the check packed its pages another way') &&
        boundProbAbsentv1024.length === 1 &&
        boundProbAbsentv1024[0].object === `${record30} options.page_size` &&
        boundProbAbsentv1024[0].detail.startsWith('is "absent"; this run\'s input requires 1024 — the check packed its pages another way') &&
        boundProb1024vAbsent.length === 1 &&
        boundProb1024vAbsent[0].object === `${recPs1024At} options.page_size` &&
        boundProb1024vAbsent[0].detail.startsWith('is 1024; this run\'s input requires "absent" — the check packed its pages another way') &&
        retunePsErr35?.problems.length === 1 &&
        retunePsErr35.problems[0].code === 'RETUNE_INPUT_CHECK_BOUND' &&
        retunePsErr35.problems[0].object === `${recPs1024At} options.page_size` &&
        readPsZero?.problems[0].object === `${psZero32} field "options"` &&
        readPsStr?.problems[0].object === `${psStr32} field "options"`,
      `absent keys=${Object.keys(parsed30.options).join(',')} bytes=${inputCheckText(bindAbsent35.binding!, parsed30.check) === legacyText30 ? 'unchanged' : 'MOVED'}; with 1024 keys=${Object.keys(parsedPs1024.options).join(',')} reuse=${reusePsStage35.e === null ? 'green' : reusePsStage35.e.problems.map(problemLine).join(' | ')}; negatives=${[boundProb1024v2048[0], boundProbAbsentv1024[0], boundProb1024vAbsent[0], retunePsErr35?.problems[0]].map((p) => (p ? `${p.code} ${p.object}` : 'MISS')).join(' / ')}`,
      'issue #1273: input-check.json records options.page_size only when --page-size was given and binds it across remesh and retune',
    );
    runRemeshGateCopyChecks(join(root, 'gate-1256'), (name, ok, detail) =>
      say(name, ok, detail, 'issue #1256: gateThroughRigc receives only rig.json, motion.json and images/; nested files in --rig are preserved byte-for-byte without ENOENT'),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return bad();
}

export function runRemeshSuite(deps: RemeshSuiteDependencies): number {
  return runRemeshCases(deps, remeshMoves.bind(undefined, deps.revisionArchiveMoves));
}
