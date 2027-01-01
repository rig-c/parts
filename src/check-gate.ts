import { coreCompileGuideLine, PartsError, type Problem, refuseIfAny } from './errors.ts';
import type { Raster } from './raster/types.ts';

/** The first rig-c whose `render` writes `geometry.json` (`--geometry`, rig-c 1.4.0's changelog). */
export const RIGC_GEOMETRY_VERSION = '1.4.0';

/** Issue #2's yardstick, measured on the Spine example export `spineboy.png` (alpha > 0). */
export const SPINEBOY_YARDSTICK = '1024x256, 40 region(s), 45.8% opaque (alpha > 0)';

/**
 * What a packed page's edges may be: rig-c's `build --pack --page-edges`,
 * handed to it verbatim (the flag is in rig-c's CLI since 1.4.0, the
 * floor `check` already requires; 1.5.0 made `free` search every width).
 * `pot` is a power of two on both edges; `free` is the least-area page the
 * placement needs, at the cost rigc's help states: region attachments sample
 * within 1 LSB of the loose build rather than exactly.
 *
 * `free` is the default here although rigc's own default is `pot`: the packed
 * page is this package's final artifact, and on the two public examples `free`
 * takes the page from 1024x2048 to 967x1338 (covered 56.3 % -> 91.2 %) and
 * from 512x2048 to 479x1166 (49.7 % -> 93.4 %), rigc 1.5.1, 2.0.3, 2.1.3 and 2.10.1 (`rect`) alike. The cost was
 * measured on the same two builds. Each of the 49 idle frames differs from the
 * `pot` build's, by at most 1 level in any channel (demo 2,373 px, sample 651
 * px over all 49). On sample that moves STILL_REGIONS_DARK's reported
 * screen-space face mean from 11.475 to 11.472; no bar or status moves. The
 * atlas rigc writes says `filter: Linear, Linear` and has no `repeat` line, so
 * a consumer that mipmaps or repeats the page itself is the one that wants
 * `pot`. AUTHORING §5, *Page edges*, holds the tables.
 */
export const PAGE_EDGES = ['pot', 'free'] as const;
export type PageEdges = (typeof PAGE_EDGES)[number];
export const DEFAULT_PAGE_EDGES: PageEdges = 'free';

/**
 * What two packed rectangles may share: rig-c's `build --pack
 * --pack-shape`, handed to it verbatim (in rig-c's CLI since 2.1.0; this
 * package's range starts at 2.15.0). `rect` keeps every region's cell apart;
 * `polygon` packs a region that only meshes draw by its emitted hull, so a
 * neighbour may sit inside its rectangle where the hull is not, with the
 * padding kept between footprints — a region attachment stays its rectangle
 * (rigc's help).
 *
 * `polygon` is the default here although rigc's own default is `rect`, for the
 * reason {@link DEFAULT_PAGE_EDGES} is `free`: the packed page is this
 * package's final artifact, rigc gates the footprints on the pages on disk
 * (`A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP`), and the cost is the class already
 * accepted for `free`. Measured with rig-c 2.1.3, and again with 2.10.1,
 * whose pages, atlases and idle frames are byte-identical to it (the full entry,
 * spine-core 4.3.13 beside it), `rig-parts build` on the two public examples
 * under `--page-edges free`: `polygon` takes demo's page from 967x1338 (91.2 %
 * covered) to 922x1348 (95.0 %), 3.9 % less area, and sample's from 479x1166
 * (93.4 %) to 477x1151 (95.0 %), 1.7 % less. Each of the 49 idle frames at 12
 * fps differs from the `rect` build's by at most 1 level in any channel (demo
 * 2,594 px, sample 740 px over all 49), and no figure in `check.json` but
 * `pack_mode` moves. Under `--page-edges pot` both shapes give the same page
 * size and the same frames. AUTHORING §5, *Pack shape*, holds the tables.
 * `--pack-shape rect` writes the page and atlas rigc 2.0.3 wrote for 0.7.0
 * (measured byte for byte on both examples; selftest `CK53` holds rect to
 * rigc's own rect page).
 */
export const PACK_SHAPES = ['rect', 'polygon'] as const;
export type PackShape = (typeof PACK_SHAPES)[number];
export const DEFAULT_PACK_SHAPE: PackShape = 'polygon';

/** The refusal of a `--page-size` that is not a positive integer (issue #1273). */
export const PACK_PAGE_SIZE = 'PACK_PAGE_SIZE';

/** Parse `--page-size <px>`: a positive integer, handed to rigc verbatim; anything else is refused under {@link PACK_PAGE_SIZE}. */
export function parsePageSize(value: string | number | undefined): number | undefined {
  if (value === undefined) return undefined;
  const shown = typeof value === 'string' ? JSON.stringify(value) : String(value);
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value >= 1) return value;
    throw new PartsError([{ code: PACK_PAGE_SIZE, object: '--page-size', detail: `${shown} found; a positive integer is required` }]);
  }
  const n = Number(value);
  if (/^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(n) && n >= 1) return n;
  throw new PartsError([{ code: PACK_PAGE_SIZE, object: '--page-size', detail: `${shown} found; a positive integer is required` }]);
}

/** How a packed build packs: its `--page-edges`, its `--pack-shape`, and its optional `--page-size`, each handed to rigc verbatim. */
export interface PackMode {
  pageEdges: PageEdges;
  packShape: PackShape;
  pageSize?: number;
}

/** Both defaults, {@link DEFAULT_PAGE_EDGES} and {@link DEFAULT_PACK_SHAPE}. */
export const DEFAULT_PACK_MODE: PackMode = { pageEdges: DEFAULT_PAGE_EDGES, packShape: DEFAULT_PACK_SHAPE };

/**
 * The profile every rigc build this package runs is gated under. rig-c 2.50.0
 * renamed `spine-html` to `rig-play` and runs the same rules under it; the old
 * name was removed in rig-c 3.0.0 (selftest `CK20` holds every stage's build to
 * the new name and verifies the old one is refused).
 */
export const GATE_PROFILE = 'rig-play';

/** The packed build's rigc arguments after `--out <dir>`, as every stage that packs passes them. */
export function packedBuildArgs(mode: PackMode): string[] {
  const pageSize = parsePageSize(mode.pageSize);
  return [
    '--profile',
    GATE_PROFILE,
    '--pack',
    '--page-edges',
    mode.pageEdges,
    '--pack-shape',
    mode.packShape,
    ...(pageSize === undefined ? [] : ['--page-size', String(pageSize)]),
  ];
}

/** The packed build as a label: the rigc command line that was run, after `rigc`. */
export function packedBuildLabel(mode: PackMode): string {
  return `build ${packedBuildArgs(mode).join(' ')}`;
}

// ---------------------------------------------------------------------------
// the rigc process, injected
// ---------------------------------------------------------------------------

export interface RigcCall {
  /** Exit status; a process that did not start is reported by the runner as a non-zero status with the reason in `out`. */
  status: number;
  /** stdout then stderr. */
  out: string;
  /**
   * Which rigc ran the call, as {@link rigcIdentity} words it (`rigc <version> at <path>`), from a runner that knows
   * its binary ({@link rigcRunnerAt}): set on every call that exited non-zero and on every `--version` call, so a
   * refusal quoting the call names the binary and its version (issue #337). Absent from a runner that does not know.
   */
  ran?: string;
}

export type RigcRunner = (args: readonly string[]) => RigcCall;

/** The process primitive {@link rigcRunnerAt} is given: `src/` spawns nothing, so the caller's spawn is injected. */
export type RigcSpawn = (bin: string, args: readonly string[]) => RigcCall;

/**
 * A rigc binary as what it says it is: `rigc <version> at <path>`, the version being the first line `--version`
 * printed — the line `check` prints before it builds (`checkStage`). A `--version` run that exited non-zero or
 * printed nothing is said so, with the path, rather than read as a version.
 */
export function rigcIdentity(bin: string, version: RigcCall): string {
  const first = version.out.trim().split('\n')[0] ?? '';
  if (version.status === 0 && first !== '') return `rigc ${first} at ${bin}`;
  return `rigc (\`--version\` exited ${version.status}${first === '' ? ' and printed nothing' : `, printing ${JSON.stringify(first)}`}) at ${bin}`;
}

/** The clause a refusal quoting a rigc call ends with: which rigc ran it ({@link RigcCall.ran}), or nothing when the runner did not say. */
export function rigcRanClause(call: { ran?: string }): string {
  return call.ran === undefined ? '' : `; ${call.ran} ran it`;
}

/**
 * The runner every stage is given (issue #337): `bin` spawned through `spawn`, each call that exited non-zero, and
 * each `--version` call, carrying {@link RigcCall.ran}. The identity is read once per runner, off its first
 * `--version` call or, when a call fails before any, off one `--version` run then — so a green run spawns nothing
 * extra, and a failure names the binary and version that produced it rather than leaving the reader to guess
 * which rigc a path resolved to.
 */
export function rigcRunnerAt(bin: string, spawn: RigcSpawn): RigcRunner {
  let identity: string | null = null;
  return (args) => {
    const call = spawn(bin, args);
    const version = args.length === 1 && args[0] === '--version';
    if (version) {
      const own = rigcIdentity(bin, call);
      identity ??= own;
      return { ...call, ran: own };
    }
    if (call.status === 0) return call;
    identity ??= rigcIdentity(bin, spawn(bin, ['--version']));
    return { ...call, ran: identity };
  };
}

/** A line in which a rigc run that stopped says why: Bun's own `error: …`, rigc's `rigc <command>: …` refusals, a `usage: …` line. */
const CAUSE = /^(error: |rigc[\w -]*: |usage: )/;

/**
 * What a rigc run that exited non-zero said about why, for a refusal whose own
 * filter (FAIL lines, the assertion summary) matched nothing: every line that
 * names a cause, or, when none does, the last three non-empty lines. Measured
 * against rig-c 2.0.3: its `cli.ts` run by path without
 * `@esotericsoftware/spine-core` beside it dies at import with one
 * `error: Cannot find module '@esotericsoftware/spine-core' from …` line, and its
 * core entry refuses `validate` with one `rigc validate: …` line, neither of
 * which a gate filter reads. The last lines and not the first are the fallback
 * because `rigc build` prints its header and inputs before it can stop. Empty
 * only when the run printed nothing at all.
 */
export function causeLines(out: string): string[] {
  const lines = out.split('\n').map((l) => l.trim()).filter((l) => l !== '');
  const named = lines.filter((l) => CAUSE.test(l));
  return named.length > 0 ? named : lines.slice(-3);
}

/** The two entries rig-c's launcher (`bin/rigc.cjs`, rig-c 2.0.0 and later) runs. */
export const RIGC_ENTRIES = ['cli.ts', 'cli_core.ts'] as const;
export type RigcEntry = (typeof RIGC_ENTRIES)[number];

/** The first rig-c whose `--version` names the entry that ran (its launcher's stderr line; rig-c 2.0.0's changelog, issue #1061 there). */
export const RIGC_ENTRY_VERSION = '2.0.0';

/**
 * Which rigc entry gated the build, as `check.json` records it: `cli.ts`, the
 * spine-core round trip, with the runtime's version; `cli_core.ts`, rigc's own
 * validator over its model document, with no runtime (`spine_core` null).
 */
export interface RigcEntryRecord {
  entry: RigcEntry;
  spine_core: string | null;
}

/** The launcher's two `entry:` lines, whole, as rig-c 2.0.3's `bin/rigc.cjs` writes them. */
const ENTRY_FULL = /^entry: cli\.ts — @esotericsoftware\/spine-core (\S+) present$/;
const ENTRY_CORE = /^entry: cli_core\.ts — @esotericsoftware\/spine-core absent — /;

/**
 * The entry a `rigc --version` run names. A run with no `entry:` line is a
 * rigc older than {@link RIGC_ENTRY_VERSION}, or not rigc's launcher, and is
 * refused `CHECK_RIGC_ENTRY`; an `entry:` line in neither form above is refused
 * `CHECK_RIGC_ENTRY_READS`, naming the line — a third entry is not read as
 * either of the two.
 */
export function readRigcEntry(versionOut: string): RigcEntryRecord {
  const lines = versionOut.split('\n').map((l) => l.trim());
  const line = lines.find((l) => l.startsWith('entry:'));
  if (line === undefined) {
    refuseIfAny([
      {
        code: 'CHECK_RIGC_ENTRY',
        object: '`rigc --version`',
        detail: `printed ${JSON.stringify(versionOut.trim())} and no \`entry:\` line; rig-c ${RIGC_ENTRY_VERSION} or later is required — its launcher names the entry that ran, and check.json records which one gated the build (\`bun install\` puts this package's own rig-c at node_modules/.bin/rigc)`,
      },
    ]);
  }
  const at = line as string;
  const full = ENTRY_FULL.exec(at);
  if (full !== null) return { entry: 'cli.ts', spine_core: full[1] };
  if (ENTRY_CORE.test(at)) return { entry: 'cli_core.ts', spine_core: null };
  refuseIfAny([
    {
      code: 'CHECK_RIGC_ENTRY_READS',
      object: `rigc's entry line ${JSON.stringify(at)}`,
      detail: 'reads as neither "entry: cli.ts — @esotericsoftware/spine-core <version> present" nor "entry: cli_core.ts — @esotericsoftware/spine-core absent — …"; one of the two is required',
    },
  ]);
  throw new Error('unreachable');
}

// ---------------------------------------------------------------------------
// gate lines
// ---------------------------------------------------------------------------

/**
 * The `here:` line rig-c's core entry (`cli_core.ts`, 2.0.0 and later)
 * prints after its assertion summary, saying which rules ran and that the
 * spine-core round trip did not; `cli.ts` prints none.
 */
const HERE_LINE = /^\.\.\s+here: /;

/**
 * `check_rig.py`'s filter for the build: summary, stats and pack lines, and
 * anything that failed — and, under rigc's core entry, its `here:` line, so the
 * gate file says which validator ran.
 */
export function buildGateLines(out: string): string[] {
  return out
    .split('\n')
    .filter((l) => (l.trim().startsWith('..') && (l.includes(' assertions: ') || l.includes('pages=') || l.includes('pack:') || HERE_LINE.test(l.trim()))) || l.includes('FAIL') || l.includes('compile error'))
    .map(coreCompileGuideLine);
}

/**
 * The rules a rigc run measured — every `PASS` and `FAIL` line's rule name, in
 * the order printed, each once. A SKIP, a PROF line and a summary are not
 * measurements. The selftest's `CH09` compares a build's set with
 * `rigc validate --profile spine`'s on the same build.
 */
export function measuredRules(out: string): string[] {
  const seen: string[] = [];
  for (const m of out.matchAll(/^ {2}(?:PASS|FAIL) {2}([A-Z][A-Z0-9_]*)/gm)) if (!seen.includes(m[1])) seen.push(m[1]);
  return seen;
}

const SUMMARY = /\((\d+) passed, (\d+) failed\)/;

/**
 * Green = rigc exited 0, at least one summary line, and every summary line says
 * `0 failed`. Read with a pattern: the reference's substring test `"0 failed"`
 * is also true of `"10 failed"`, and its `all()` over no summary line is true.
 */
export function gateGreen(status: number, lines: readonly string[]): boolean {
  const summaries = lines.filter((l) => l.includes(' assertions: '));
  return status === 0 && summaries.length > 0 && summaries.every((l) => SUMMARY.exec(l)?.[2] === '0');
}

export interface PackLine {
  line: string;
  page: string;
  width: number;
  height: number;
  regions: number;
  coveredPct: number;
  padding: number;
  /** `free` when the line carries `, page edges free` after the padding, `pot` when it does not — rig-c prints the clause exactly when it packed under `--page-edges free` (its `src/cli/shared.ts`, the pack line). */
  pageEdges: PageEdges;
  /**
   * The line's last clause, `, shape rect` or `, shape polygon`: rig-c
   * 2.1 names the `--pack-shape` it packed under on every pack line, its
   * default included. A line with no shape clause is the 1.5.1–2.0.3 form,
   * from a rigc that had no other shape, and reads as `rect`.
   */
  packShape: PackShape;
}

/** rigc's pack line, whole: the line is this and nothing else, or it is refused. */
const PACK = /^pack: (\S+) (\d+)x(\d+), (\d+) region\(s\), (\d+(?:\.\d+)?)% covered, padding (\d+)(, page edges free)?(?:, shape (rect|polygon))?$/;

/** A pack line that names its shape: the rig-c 2.1 form. */
const PACK_SHAPE_CLAUSE = /, shape (?:rect|polygon)$/;

/**
 * Every pack line among the gate lines — a line that reads `pack:` once its
 * `..` gutter is taken off. Two forms are read, each by name: rig-c
 * 2.1's, which ends `, shape rect` or `, shape polygon`, and the 1.5.1–2.0.3
 * form, which has no shape clause and reads as `rect`; in both,
 * `, page edges free` sits between the padding and the shape or is absent. Any
 * other line (an unknown shape, an unknown suffix, a missing field, the clauses
 * out of order) is refused, `CHECK_PACK_LINE_READS`, naming the line and the
 * form required: a line half-read would lose the field that changed.
 */
export function parsePackLines(lines: readonly string[]): PackLine[] {
  const out: PackLine[] = [];
  const problems: Problem[] = [];
  for (const l of lines) {
    const text = l.trim().replace(/^\.\.\s+/, '');
    if (!text.startsWith('pack:')) continue;
    const m = PACK.exec(text);
    if (m === null) {
      problems.push({
        code: 'CHECK_PACK_LINE_READS',
        object: `rigc's pack line ${JSON.stringify(text)}`,
        detail: 'does not read as "pack: <page> <W>x<H>, <N> region(s), <P>% covered, padding <D>", then ", page edges free" or nothing, then ", shape rect", ", shape polygon" or nothing; that form is required',
      });
      continue;
    }
    out.push({
      line: text,
      page: m[1],
      width: Number(m[2]),
      height: Number(m[3]),
      regions: Number(m[4]),
      coveredPct: Number(m[5]),
      padding: Number(m[6]),
      pageEdges: m[7] === undefined ? 'pot' : 'free',
      packShape: m[8] === 'polygon' ? 'polygon' : 'rect',
    });
  }
  refuseIfAny(problems);
  return out;
}

function powerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

/**
 * Where a pack line disagrees with the pack mode the build was given. The
 * line's own page-edges clause must say the `--page-edges` passed, and a `pot`
 * page must be a power of two on both edges, as rigc's help defines it,
 * `CHECK_PACK_PAGE_EDGES`. By the same rule the line's shape must be the
 * `--pack-shape` passed, `CHECK_PACK_SHAPE` — a line with no shape clause
 * reads as `rect`, so under `polygon` it disagrees. That is the case that
 * matters: rigc 2.0.3 takes `--pack-shape` without a word, packs by
 * rectangles and prints the form with no shape clause (measured), so a rigc
 * older than 2.1.0 first on `PATH` is refused here rather than shipping a
 * rect page as a polygon one. One problem per disagreement; empty is
 * agreement.
 */
export function packEdgeProblems(pack: readonly PackLine[], mode: PackMode): Problem[] {
  const edges = mode.pageEdges;
  const problems: Problem[] = [];
  for (const p of pack) {
    const object = `packed page ${p.page}`;
    if (p.pageEdges !== edges) {
      problems.push({
        code: 'CHECK_PACK_PAGE_EDGES',
        object,
        detail: `rigc's pack line says page edges ${p.pageEdges} (${p.pageEdges === 'free' ? 'it carries ", page edges free"' : 'no ", page edges free" clause'}); the build was run with --page-edges ${edges}, so page edges ${edges} is required`,
      });
    } else if (edges === 'pot' && !(powerOfTwo(p.width) && powerOfTwo(p.height))) {
      problems.push({ code: 'CHECK_PACK_PAGE_EDGES', object, detail: `is ${p.width}x${p.height}; the build was run with --page-edges pot, so a power of two on both edges is required` });
    }
    if (p.packShape !== mode.packShape) {
      problems.push({
        code: 'CHECK_PACK_SHAPE',
        object,
        detail: `rigc's pack line says shape ${p.packShape} (${PACK_SHAPE_CLAUSE.test(p.line) ? `it ends ", shape ${p.packShape}"` : 'no ", shape" clause: the 1.5.1-2.0.3 form, read as rect'}); the build was run with --pack-shape ${mode.packShape}, so shape ${mode.packShape} is required`,
      });
    }
  }
  return problems;
}

/** Share of a page's pixels with alpha above 0 — the measure issue #2's spineboy figure is in. rigc's "covered" is region rectangles, not pixels. */
export function opaqueShare(r: Raster): number {
  const { data } = r;
  let n = 0;
  for (let i = 3, end = data.length; i < end; i += 4) n += Number(data[i] > 0);
  return n / (r.width * r.height);
}

/**
 * One `CHECK_RIGC_GREEN` per line that says why `rigc <what>` was not green:
 * its FAIL and compile-error lines, or, when there are none, {@link causeLines}.
 * A run that printed nothing is still one problem, never none.
 */
export function rigcFailed(what: string, call: RigcCall, lines: readonly string[]): Problem[] {
  const named = lines.filter((l) => l.includes('FAIL') || l.includes('compile error'));
  const quoted = (named.length > 0 ? named.map((l) => l.trim()) : causeLines(call.out)).map(coreCompileGuideLine);
  const object = `\`rigc ${what}\``;
  const ran = rigcRanClause(call);
  if (quoted.length === 0) return [{ code: 'CHECK_RIGC_GREEN', object, detail: `exit ${call.status}, and it printed nothing${ran}` }];
  return quoted.map((l) => ({ code: 'CHECK_RIGC_GREEN', object, detail: `exit ${call.status}: ${l}${ran}` }));
}

// ---------------------------------------------------------------------------
// texture stretch (issue #31): rigc's geometry export
// ---------------------------------------------------------------------------

/** `major.minor.patch` of a `rigc --version` line, or null when it holds none. */
export function parseRigcVersion(out: string): [number, number, number] | null {
  const m = /^\s*(\d+)\.(\d+)\.(\d+)/.exec(out);
  return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])];
}

/**
 * Refuse, before anything is built, a rigc older than
 * {@link RIGC_GEOMETRY_VERSION}: its `render` has no `--geometry`, so the idle
 * render would fail on the flag after the build had run, and
 * the refusal would name a flag rather than the version that lacks it.
 * Returns what `--version` printed, stdout then stderr, which is where
 * {@link readRigcEntry} reads the entry.
 */
export function requireRigcVersion(rigc: RigcRunner): string {
  const v = rigc(['--version']);
  const got = v.status === 0 ? parseRigcVersion(v.out) : null;
  const need = parseRigcVersion(RIGC_GEOMETRY_VERSION) as [number, number, number];
  const below = got !== null && (got[0] - need[0] || got[1] - need[1] || got[2] - need[2]) < 0;
  if (got === null || below) {
    refuseIfAny([
      {
        code: 'CHECK_RIGC_VERSION',
        object: '`rigc --version`',
        detail: `${got === null ? `exit ${v.status}, printed ${JSON.stringify(v.out.trim().split('\n')[0] ?? '')} — no version` : `is ${got.join('.')}`}${rigcRanClause(v)}; rig-c ${RIGC_GEOMETRY_VERSION} or later is required — its \`render --geometry\` writes the skinned mesh vertices TEXTURE_STRETCH is measured from (\`bun install\` puts this package's own rig-c at node_modules/.bin/rigc)`,
      },
    ]);
  }
  return v.out;
}
