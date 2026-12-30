import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  barsNotMet, type CheckReport, checkStatuses, checkSummaryLine, type PackShape, type PageEdges,
  rigcRanClause, type RigcRunner,
} from './check.ts';
import { PartsError, type Problem, problemLine, refuseIfAny } from './errors.ts';
import { rigJsonText } from './rig.ts';
import { readRequirements } from './requirements.ts';
import { type FileTree, type HashRow, type CheckSide, isRecord, sha256, readTree, hashRows } from './remesh-tree.ts';

/** The codes the shared readings below refuse with, by the revising command that runs them (`remesh`, `retune`). */
export const REVISION_CODES = {
  remesh: { inputPresent: 'REMESH_INPUT_PRESENT', inputWritten: 'REMESH_INPUT_WRITTEN', checkHeld: 'REMESH_CHECK_HELD', inputCheckFile: 'REMESH_INPUT_CHECK_FILE', inputCheckBound: 'REMESH_INPUT_CHECK_BOUND', inputCheckMoved: 'REMESH_INPUT_CHECK_MOVED', rigcGreen: 'REMESH_RIGC_GREEN' },
  retune: { inputPresent: 'RETUNE_INPUT_PRESENT', inputWritten: 'RETUNE_INPUT_WRITTEN', checkHeld: 'RETUNE_CHECK_HELD', inputCheckFile: 'RETUNE_INPUT_CHECK_FILE', inputCheckBound: 'RETUNE_INPUT_CHECK_BOUND', inputCheckMoved: 'RETUNE_INPUT_CHECK_MOVED', rigcGreen: 'RETUNE_RIGC_GREEN' },
} as const;

// ---------------------------------------------------------------------------
// the recorded input check (issue #617)
// ---------------------------------------------------------------------------

/** The recorded input check's spec. */
export const INPUT_CHECK_SPEC = 'rig-parts-input-check/1';

/** The recorded input check, written into `--out` under `--record-input-check`, read by `--input-check`. */
export const INPUT_CHECK_FILE = 'input-check.json';

/**
 * Everything the input's `check` reads, as one record: the versions it ran under (this package's, and `rigc
 * --version`'s whole output — the entry line and the Spine runtime beside it decide which validator gates), the pack
 * mode and the requirements file it was given, and every file under the rig directory and the parts directory
 * (`parts.json` and every file under `parts/`) by SHA-256. The directories are named as resolved because `check`'s
 * own text can name them (a rig without an idle is skipped with `motion.json`'s path, `readCheckInputs`), so a check
 * of the same bytes elsewhere is not the same record.
 */
export interface InputCheckBinding {
  versions: { parts: string; rigc: string };
  options: { page_edges: PageEdges; pack_shape: PackShape; page_size?: number; requirements: { path: string; sha256: string } | null };
  rig: { dir: string; files: HashRow[] };
  parts: { dir: string; files: HashRow[] };
}

/** {@link INPUT_CHECK_FILE} (spec {@link INPUT_CHECK_SPEC}): the binding, then the input's check side as the provenance carries it. */
export interface InputCheckRecord extends InputCheckBinding {
  spec: typeof INPUT_CHECK_SPEC;
  check: CheckSide;
}

/** `rigc --version`'s whole output, trimmed, or a refusal under `op`'s rigc code: the record binds the rigc that measured. */
export function rigcVersionText(rigc: RigcRunner, op: 'remesh' | 'retune'): string {
  const v = rigc(['--version']);
  const out = v.out.trim();
  if (v.status !== 0 || out === '') throw new PartsError([{ code: REVISION_CODES[op].rigcGreen, object: 'rigc --version', detail: `exited ${v.status}${rigcRanClause(v)}; the recorded input check binds the rigc that measured it, so its version is required` }]);
  return out;
}

/** The binding of this run's input: what the input's `check` would read now ({@link InputCheckBinding}). */
export function inputCheckBinding(rigAt: string, tree: FileTree, partsDir: string, requirements: string | undefined, pageEdges: PageEdges, packShape: PackShape, versions: { parts: string; rigc: string }, pageSize?: number): InputCheckBinding {
  const partsAt = resolve(partsDir);
  const partsTree: FileTree = new Map();
  const json = join(partsAt, 'parts.json');
  if (existsSync(json) && statSync(json).isFile()) partsTree.set('parts.json', new Uint8Array(readFileSync(json)));
  const pngs = join(partsAt, 'parts');
  if (existsSync(pngs) && statSync(pngs).isDirectory()) for (const [k, b] of readTree(pngs)) partsTree.set(`parts/${k}`, b);
  let req: { path: string; sha256: string } | null = null;
  if (requirements !== undefined) {
    readRequirements(requirements);
    const at = resolve(requirements);
    req = { path: at, sha256: sha256(new Uint8Array(readFileSync(at))) };
  }
  return {
    versions: { parts: versions.parts, rigc: versions.rigc },
    options: { page_edges: pageEdges, pack_shape: packShape, ...(pageSize === undefined ? {} : { page_size: pageSize }), requirements: req },
    rig: { dir: resolve(rigAt), files: hashRows(tree) },
    parts: { dir: partsAt, files: hashRows(new Map([...partsTree].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))) },
  };
}

/** The number of SHA-256 rows a binding holds: every rig file, every parts file, and the requirements file when there is one. */
export function inputCheckHashes(b: InputCheckBinding): number {
  return b.rig.files.length + b.parts.files.length + (b.options.requirements === null ? 0 : 1);
}

/** {@link INPUT_CHECK_FILE}'s text: the binding and the side, in the spec's key order. */
export function inputCheckText(b: InputCheckBinding, side: CheckSide): string {
  const record: InputCheckRecord = { spec: INPUT_CHECK_SPEC, versions: b.versions, options: b.options, rig: b.rig, parts: b.parts, check: canonicalSide(side) };
  return rigJsonText(record);
}

/** A check side with its keys in the provenance's order, so a side read back writes the bytes a measured one does. */
function canonicalSide(s: CheckSide): CheckSide {
  return { pass: s.pass, measured: [...s.measured], not_met: [...s.not_met], skipped: s.skipped.map((x) => ({ bar: x.bar, reason: x.reason })), physics: s.physics, line: s.line, status: { ...s.status } };
}

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');
const isRows = (v: unknown): v is HashRow[] => Array.isArray(v) && v.every((r) => isRecord(r) && typeof r.path === 'string' && typeof r.bytes === 'number' && typeof r.sha256 === 'string');

/**
 * Read {@link INPUT_CHECK_FILE} and hold it to its spec's shape; every field that is not of it is named in one
 * refusal under `op`'s file code. Nothing in it is trusted past its shape: its binding is {@link inputCheckBoundProblems}'s.
 */
export function readInputCheck(path: string, op: 'remesh' | 'retune'): InputCheckRecord {
  const code = REVISION_CODES[op].inputCheckFile;
  const fail = (object: string, detail: string): Problem => ({ code, object, detail });
  if (!existsSync(path) || !statSync(path).isFile()) throw new PartsError([fail(path, `no such file; --input-check takes the ${INPUT_CHECK_FILE} an earlier ${op} --record-input-check wrote over the same input`)]);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new PartsError([fail(path, `does not parse as JSON: ${(err as Error).message}`)]);
  }
  if (!isRecord(raw)) throw new PartsError([fail(path, `holds ${JSON.stringify(raw)?.slice(0, 40)}; one ${INPUT_CHECK_SPEC} object is required`)]);
  if (raw.spec !== INPUT_CHECK_SPEC) throw new PartsError([fail(`${path} field "spec"`, `is ${JSON.stringify(raw.spec) ?? 'absent'}; "${INPUT_CHECK_SPEC}" is required`)]);
  const out: Problem[] = [];
  const field = (name: string, ok: boolean, want: string): void => {
    if (!ok) out.push(fail(`${path} field "${name}"`, `is not ${want}`));
  };
  const v = raw.versions;
  field('versions', isRecord(v) && typeof v.parts === 'string' && typeof v.rigc === 'string', '{ parts, rigc } as strings');
  const o = raw.options;
  const req = isRecord(o) ? o.requirements : undefined;
  const psOk = isRecord(o) && (!Object.hasOwn(o, 'page_size') || o.page_size === undefined || (typeof o.page_size === 'number' && Number.isSafeInteger(o.page_size) && o.page_size >= 1));
  field('options', isRecord(o) && typeof o.page_edges === 'string' && typeof o.pack_shape === 'string' && psOk && (req === null || (isRecord(req) && typeof req.path === 'string' && typeof req.sha256 === 'string')), '{ page_edges, pack_shape, page_size?: integer >= 1, requirements: null or { path, sha256 } }');
  for (const k of ['rig', 'parts'] as const) {
    const t = raw[k];
    field(k, isRecord(t) && typeof t.dir === 'string' && isRows(t.files), '{ dir, files: [{ path, bytes, sha256 }] }');
  }
  const c = raw.check;
  const ok =
    isRecord(c) &&
    typeof c.pass === 'boolean' &&
    isStrings(c.measured) &&
    isStrings(c.not_met) &&
    Array.isArray(c.skipped) &&
    c.skipped.every((x) => isRecord(x) && typeof x.bar === 'string' && typeof x.reason === 'string') &&
    (c.physics === null || typeof c.physics === 'string') &&
    typeof c.line === 'string' &&
    isRecord(c.status) &&
    Object.values(c.status).every((x) => typeof x === 'string');
  field('check', ok, 'a check side { pass, measured, not_met, skipped, physics, line, status } as remesh.json carries one');
  refuseIfAny(out);
  return raw as unknown as InputCheckRecord;
}

/**
 * The binding (issue #617): every row of the record against this run's — each version, each option, each directory,
 * and each file by path, size and SHA-256, a row on one side only included. Each difference is one problem naming
 * the record's row, the value it holds and the value this run's input requires; none means the record's check was
 * measured on exactly what this run's check would read.
 */
export function inputCheckBoundProblems(recorded: InputCheckBinding, now: InputCheckBinding, path: string, op: 'remesh' | 'retune'): Problem[] {
  const code = REVISION_CODES[op].inputCheckBound;
  const out: Problem[] = [];
  const moved = (row: string, found: unknown, required: unknown, why: string): void => {
    out.push({ code, object: `${path} ${row}`, detail: `is ${JSON.stringify(found)}; this run's input requires ${JSON.stringify(required)} — ${why}, so the recorded check is not this input's and nothing was written` });
  };
  if (recorded.versions.parts !== now.versions.parts) moved('versions.parts', recorded.versions.parts, now.versions.parts, 'the check was measured by another version of this package');
  if (recorded.versions.rigc !== now.versions.rigc) moved('versions.rigc', recorded.versions.rigc, now.versions.rigc, 'the check was measured under another rigc');
  if (recorded.options.page_edges !== now.options.page_edges) moved('options.page_edges', recorded.options.page_edges, now.options.page_edges, 'the check packed its pages another way');
  if (recorded.options.pack_shape !== now.options.pack_shape) moved('options.pack_shape', recorded.options.pack_shape, now.options.pack_shape, 'the check packed its pages another way');
  if (recorded.options.page_size !== now.options.page_size) moved('options.page_size', recorded.options.page_size ?? 'absent', now.options.page_size ?? 'absent', 'the check packed its pages another way');
  const ra = recorded.options.requirements;
  const rb = now.options.requirements;
  if (ra === null || rb === null) {
    if (ra !== rb) moved('options.requirements', ra, rb, 'the check measured another set of declared requirements');
  } else {
    if (ra.path !== rb.path) moved('options.requirements.path', ra.path, rb.path, 'the check read its requirements from another file');
    if (ra.sha256 !== rb.sha256) moved('options.requirements.sha256', ra.sha256, rb.sha256, 'the check read other requirements bytes');
  }
  for (const k of ['rig', 'parts'] as const) {
    if (recorded[k].dir !== now[k].dir) moved(`${k}.dir`, recorded[k].dir, now[k].dir, `the check read another ${k} directory`);
    const a = new Map(recorded[k].files.map((r) => [r.path, r]));
    const b = new Map(now[k].files.map((r) => [r.path, r]));
    for (const p of [...new Set([...a.keys(), ...b.keys()])].sort()) {
      const x = a.get(p);
      const y = b.get(p);
      const row = `${k}.files "${p}"`;
      if (x === undefined) moved(row, 'absent', y?.sha256, `the input holds ${p} (${y?.bytes} bytes), which the check did not read`);
      else if (y === undefined) moved(row, x.sha256, 'absent', `the check read ${p}, which the input no longer holds`);
      else if (x.sha256 !== y.sha256 || x.bytes !== y.bytes) moved(row, `${x.bytes} bytes sha256 ${x.sha256}`, `${y.bytes} bytes sha256 ${y.sha256}`, `the input's ${p} is not the bytes the check read`);
    }
  }
  return out;
}

/** The line a reused input check prints in place of check-input's lines. */
export function inputCheckReusedLine(path: string, b: InputCheckBinding): string {
  const req = b.options.requirements === null ? 0 : 1;
  return `  check-input: not run — ${path} (${INPUT_CHECK_SPEC}) is bound to this input by ${inputCheckHashes(b)} sha256 row(s) (rig ${b.rig.files.length}, parts ${b.parts.files.length}, requirements ${req}), parts ${b.versions.parts}, rigc ${b.versions.rigc.split('\n')[0]}, page edges ${b.options.page_edges}, pack shape ${b.options.pack_shape}; the input's check side is the recorded one`;
}

/**
 * Steps 1's reading of `--input-check` and `--record-input-check` for both revising commands: the binding of this
 * run's input when either is asked for (one `rigc --version`), and the recorded side when the record is bound to it.
 * Neither asked for, nothing is read and null is returned for both.
 */
export function inputCheckOf(
  req: { inputCheck?: string; recordInputCheck?: boolean; requirements?: string; parts: string },
  rigAt: string,
  tree: FileTree,
  pageEdges: PageEdges,
  packShape: PackShape,
  partsVersion: string,
  rigc: RigcRunner,
  op: 'remesh' | 'retune',
  pageSize?: number,
): { binding: InputCheckBinding | null; reused: CheckSide | null } {
  if (req.inputCheck === undefined && req.recordInputCheck !== true) return { binding: null, reused: null };
  const recorded = req.inputCheck === undefined ? null : readInputCheck(req.inputCheck, op);
  const binding = inputCheckBinding(rigAt, tree, req.parts, req.requirements, pageEdges, packShape, { parts: partsVersion, rigc: rigcVersionText(rigc, op) }, pageSize);
  if (recorded === null) return { binding, reused: null };
  refuseIfAny(inputCheckBoundProblems(recorded, binding, req.inputCheck as string, op));
  return { binding, reused: canonicalSide(recorded.check) };
}

/**
 * The second snapshot (issue #617): the input as the record's first snapshot read it, hashed again by
 * {@link inputCheckBinding} right after check-input has read it. The two snapshots bracket the check, so a record is
 * written only when the bytes the check measured are the bytes its rows name; a file that moved in between is named
 * with both digests under `op`'s moved code.
 */
export function inputCheckMovedProblems(first: InputCheckBinding, req: { requirements?: string; parts: string }, rigAt: string, op: 'remesh' | 'retune'): Problem[] {
  const code = REVISION_CODES[op].inputCheckMoved;
  const second = inputCheckBinding(rigAt, readTree(rigAt), req.parts, req.requirements, first.options.page_edges, first.options.pack_shape, first.versions, first.options.page_size);
  const out: Problem[] = [];
  const row = (r: HashRow | undefined): string => (r === undefined ? 'absent' : `${r.bytes} bytes sha256 ${r.sha256}`);
  const moved = (object: string, before: string, after: string): void => {
    out.push({ code, object, detail: `was ${before} when the input was first hashed and is ${after} after check-input read it; the check may have measured bytes the record's rows do not name, so neither the record nor the revision is written` });
  };
  const ra = first.options.requirements;
  const rb = second.options.requirements;
  if (ra !== null && rb !== null && ra.sha256 !== rb.sha256) moved(ra.path, `sha256 ${ra.sha256}`, `sha256 ${rb.sha256}`);
  for (const k of ['rig', 'parts'] as const) {
    const a = new Map(first[k].files.map((r) => [r.path, r]));
    const b = new Map(second[k].files.map((r) => [r.path, r]));
    for (const p of [...new Set([...a.keys(), ...b.keys()])].sort()) {
      const x = a.get(p);
      const y = b.get(p);
      if (x === undefined || y === undefined || x.sha256 !== y.sha256 || x.bytes !== y.bytes) moved(join(first[k].dir, p), row(x), row(y));
    }
  }
  return out;
}

/** One side of the check block, read off a check report. */
export function checkSide(r: CheckReport): CheckSide {
  return {
    pass: r.figures.PASS === true,
    measured: [...r.bars.measured],
    not_met: barsNotMet(r.figures as unknown as Record<string, unknown>),
    skipped: r.bars.skipped.map((s) => ({ bar: s.bar, reason: s.reason })),
    physics: r.loopPhysics,
    line: checkSummaryLine(r),
    status: checkStatuses(r.figures),
  };
}

/**
 * Step 7: every bar the input measured is measured on the revision, and no bar the input met is failed by it. `op`
 * names the revising command (`retune` reuses this reading under its own code, `RETUNE_CHECK_HELD`).
 */
export function checkHeldProblems(input: CheckSide, revision: CheckSide, problems: readonly Problem[], op: 'remesh' | 'retune' = 'remesh'): Problem[] {
  const code = REVISION_CODES[op].checkHeld;
  const out: Problem[] = [];
  for (const bar of input.measured) {
    if (!revision.measured.includes(bar)) {
      const why = revision.skipped.find((s) => s.bar === bar)?.reason ?? 'not measured';
      out.push({ code, object: `check bar ${bar}`, detail: `measured on the input and not on the revision (${why}); the revision is held to every bar the input was` });
    }
  }
  for (const bar of revision.not_met) {
    if (input.not_met.includes(bar)) continue;
    const quoted = problems.filter((p) => p.code.includes(bar) || p.object.includes(bar)).map(problemLine);
    out.push({ code, object: `check bar ${bar}`, detail: `met on the input and not on the revision${quoted.length > 0 ? `: ${quoted.join(' | ')}` : ''}; a ${op} may not fail a bar its input meets` });
  }
  return out;
}
