import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { type CheckStatus, type PackShape, type PageEdges } from './check.ts';
import { PartsError } from './errors.ts';
import { type DeltaApplied, type DeltaPlant, type MeshEditActValue, type MeshEditDocument } from './remeshdelta.ts';
import { type IdleKeys } from './rig.ts';

/** The provenance file's spec. */
export const REMESH_SPEC = 'rig-parts-remesh/1';

/** The provenance file, at the revision's root beside `rig.json`. */
export const PROVENANCE_FILE = 'remesh.json';

/** The files `rig` writes that a revision must carry (`images/` is read as a folder). */
export const RIG_TREE_FILES = ['rig.json', 'motion.json', 'mesh_report.json'] as const;

/**
 * The scope sentence the provenance carries (rig-c/review #41's addendum): `check`'s own physics line, quoted, so a
 * green check is read with the scope check states for it — and nothing beyond what check states is claimed here.
 */
export function checkScope(physics: string | null): string {
  return physics === null ? 'check states no physics line: the rig declares no physics constraint, or has no idle' : `as check states it: ${physics}`;
}

export interface RemeshInput {
  /** The input revision: the directory `rig` wrote (`rig.json`, `motion.json`, `mesh_report.json`, `images/`). */
  rig: string;
  /** The config the input was built from. */
  config: string;
  /** The directory holding `parts.json` and `parts/` the input was built from. */
  parts: string;
  /** The part to remesh: its slot and its attachment, as the rig stage names both. */
  part: string;
  /** The request's mesh entry: a JSON file holding what `config.json` would hold at `meshes.<part>`. Exactly one of `mesh`, `delta`. */
  mesh?: string;
  /** The request as rig-c/review's mesh edit (`rig-review-mesh-edit/1`, issue #526): ops over the input's own mesh. Exactly one of `mesh`, `delta`. */
  delta?: string;
  /** The new revision's directory; it must not exist. */
  out: string;
  idleKeys?: IdleKeys;
  pageEdges?: PageEdges;
  packShape?: PackShape;
  pageSize?: number;
  requirements?: string;
  /** Issue #617: a {@link INPUT_CHECK_FILE} an earlier run wrote over this input; its check is reused when it is bound to this run's input. */
  inputCheck?: string;
  /** Issue #617: write {@link INPUT_CHECK_FILE} into `out` beside the provenance. Without it, and without `inputCheck`, nothing written moves. */
  recordInputCheck?: boolean;
}

/** The Parts revision and one edit from a finalized act. */
export interface ApplyMeshEditActInput extends Pick<RemeshInput, 'rig' | 'config' | 'parts' | 'part' | 'out'> {
  edit: MeshEditActValue;
  actId: string;
  actSourceHash: string;
  payloadSha256: string;
}

/**
 * Planted faults for the selftest (issue #495, bar 4) — never set by the CLI: `perturb` changes the first uv of the
 * named part's attachment in the revision after the splice, and `skipPreserve` takes the preserve assertion out, so
 * the selftest can show both that the assertion names the part and that its own independent reading does.
 */
export interface RemeshPlant {
  perturb?: string;
  skipPreserve?: boolean;
  /** Issue #526's mutants, handed to the delta's replay (`src/remeshdelta.ts`). */
  delta?: DeltaPlant;
  /** Issue #613's mutant: the setup frames read off `rig.json`'s bones as written, its `stops` not expanded. */
  unexpandedStops?: boolean;
  /** Issue #617's mutant: run just before check-input reads the input, after the first snapshot, to change a file under it. */
  beforeInputCheck?: () => void;
  /** Issue #1256's mutant: hand every non-`images/` entry of the tree to `gateThroughRigc` as text, as before. */
  unfilteredGateTexts?: boolean;
}

/** The versions the provenance names: this package's and the rigc that gated the revision (its `--version` line). */
export interface RemeshVersions {
  parts: string;
  rigc: string;
}

/** A tree of files, by path relative to its root (`/`-separated), sorted by code unit. */
export type FileTree = Map<string, Uint8Array>;

/** One file of a tree, as the provenance lists it. */
export interface HashRow {
  path: string;
  bytes: number;
  sha256: string;
}

/** The counts of one mesh attachment. */
export interface MeshCounts {
  vertices: number;
  triangles: number;
  hull: number;
}

/**
 * One side of the provenance's check block. The first five fields are what the hold ({@link checkHeldProblems})
 * reads; `line` and `status` (issue #541) are what `check` itself reports on the same tree — its last line, whole,
 * and every block's status as `check.json` records it — so a consumer need not run `check` a second time.
 */
export interface CheckSide {
  pass: boolean;
  measured: string[];
  not_met: string[];
  skipped: Array<{ bar: string; reason: string }>;
  physics: string | null;
  /** The last line `check` prints ({@link checkSummaryLine}), byte for byte. */
  line: string;
  /** Every block's status as `check.json` records it, in the file's order ({@link checkStatuses}). */
  status: Record<string, CheckStatus>;
}

/** `remesh.json` (spec {@link REMESH_SPEC}). */
export interface RemeshProvenance {
  spec: typeof REMESH_SPEC;
  request:
    | { part: string; mesh: unknown; mesh_sha256: string; idle_keys: IdleKeys; page_edges: PageEdges; pack_shape: PackShape }
    | { part: string; delta: MeshEditDocument; delta_sha256: string; ops: number; applied: Omit<DeltaApplied, 'ops'>; idle_keys: IdleKeys; page_edges: PageEdges; pack_shape: PackShape }
    | { part: string; edit: MeshEditActValue; act_id: string; act_source_hash: string; payload_sha256: string; ops: number; applied: Omit<DeltaApplied, 'ops'>; idle_keys: IdleKeys; page_edges: PageEdges; pack_shape: PackShape };
  versions: RemeshVersions;
  input: { rig: HashRow[]; config_sha256: string; parts_json_sha256: string; provenance?: ParentProvenance[] };
  baseline: { reproduced: string[]; not_compared: string };
  target: { before: MeshCounts; after: MeshCounts };
  preserved: { identical: string[]; spliced: string[] };
  revision: HashRow[];
  check: { input: CheckSide; revision: CheckSide; scope: string };
}

export interface RemeshResult {
  provenance: RemeshProvenance;
  written: string[];
}

export type Json = Record<string, unknown>;

export const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Every file under `root`, by `/`-separated relative path, in code-unit order. */
export function readTree(root: string): FileTree {
  const out: Array<[string, Uint8Array]> = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push([relative(root, p).split(sep).join('/'), new Uint8Array(readFileSync(p))]);
    }
  };
  walk(root);
  out.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return new Map(out);
}

export function hashRows(tree: FileTree): HashRow[] {
  return [...tree].map(([path, bytes]) => ({ path, bytes: bytes.length, sha256: sha256(bytes) }));
}

/** A previous root record, recoverable byte for byte at its content-addressed path (issue #531). */
export interface ParentProvenance extends HashRow { source: 'remesh.json' | 'retune.json' }

export const provenancePath = (source: ParentProvenance['source'], digest: string): string =>
  `provenance/${source.slice(0, -5)}-${digest}.json`;

/** Keep prior records before replacing the current root record; no rig, motion or hold input is changed. */
export function carryProvenance(input: FileTree, revision: FileTree, replacing: 'remesh.json' | 'retune.json'): { revision: FileTree; parents: ParentProvenance[] } {
  const next = new Map(revision), parents: ParentProvenance[] = [];
  for (const source of ['remesh.json', 'retune.json'] as const) {
    const bytes = input.get(source);
    if (bytes === undefined) continue;
    const digest = sha256(bytes), path = provenancePath(source, digest);
    const existing = next.get(path);
    if (existing !== undefined && !bytesEqual(existing, bytes)) {
      throw new PartsError([{ code: replacing === 'remesh.json' ? 'REMESH_PRESERVED' : 'RETUNE_PRESERVED', object: path,
        detail: `already holds ${existing.length} bytes sha256 ${sha256(existing)}; preserving parent ${source} requires ${bytes.length} bytes sha256 ${digest} at that path, so nothing is written` }]);
    }
    next.set(path, bytes);
    parents.push({ source, path, bytes: bytes.length, sha256: digest });
  }
  next.delete(replacing); // The new root record cannot list a hash of itself.
  return { revision: new Map([...next].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)), parents };
}

export const bytesEqual = (a: Uint8Array | null | undefined, b: Uint8Array | null | undefined): boolean => a !== null && a !== undefined && b !== null && b !== undefined && a.length === b.length && a.every((x, i) => x === b[i]);

export const text = (b: Uint8Array): string => new TextDecoder().decode(b);
export const bytesOf = (s: string): Uint8Array => new TextEncoder().encode(s);

/** Canonical act payload bytes as text. The caller supplies a value in the signed JSON domain. */
export function encodeMeshEditPayload(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) =>
    isRecord(entry) ? Object.fromEntries(Object.keys(entry).sort().map(key => [key, entry[key]])) : entry);
}

export function meshEditPayloadSha256(value: unknown): string {
  return sha256(bytesOf(encodeMeshEditPayload(value)));
}
