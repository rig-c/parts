/**
 * Command-line flag parsing, partial-run verdict, and machine-readable summary
 * JSON helpers extracted from selftest.ts.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { RunTally } from './tally.ts';

/** The arguments that run one shard of the units and write its record, and that merge every shard's record into one run (issue #395). */
export const SHARD_FLAG = '--shard';
export const RECORD_FLAG = '--record';
export const MERGE_FLAG = '--merge';

/** `--only <suite>[,<suite>…]` (issue #500): a PARTIAL run of the named suites, which exits 2 when green and is never a verdict. */
export const ONLY_FLAG = '--only';
/** EX_USAGE distinguishes refused arguments from a green partial run (2) and a red run (1). */
export const SELFTEST_USAGE_EXIT = 64;
export const CORPUS_FLAG = '--corpus';

/** `--summary-json <file>` (issue #725): write a machine-readable summary derived from the same RunTally that prints the console summary. */
export const SUMMARY_JSON_FLAG = '--summary-json';
export const SUMMARY_JSON_SPEC = 'rig-selftest-summary/1';
export const SUMMARY_JSON_TOOL = 'rig-parts';

export type SummarySuiteStatus = 'pass' | 'fail' | 'hole' | 'skipped';

export interface SummarySuiteEntry {
  suite: string;
  ran: boolean;
  controls: number;
  passed: number;
  failed: number;
  skipped: number;
  status: SummarySuiteStatus;
  reason: string | null;
}

export interface SummarySkipEntry {
  suite: string;
  name: string;
  reason: string;
  hole: boolean;
}

export interface SummaryHoleEntry {
  suite: string;
  name: string;
  reason: string;
}

export interface SelftestSummaryJson {
  spec: string;
  tool: string;
  exit: 0 | 1 | 2;
  partial: boolean;
  only: string[] | null;
  faults: string[];
  totals: {
    suites: number;
    ran: number;
    skipped_suites: number;
    controls: number;
    passed: number;
    failed: number;
    skipped: number;
    holes: number;
  };
  suites: SummarySuiteEntry[];
  skips: SummarySkipEntry[];
  holes: SummaryHoleEntry[];
}

/**
 * Every flag the parent run reads, and the value it takes (issue #500). Each takes exactly one value, and nothing else
 * may stand on the command line: an unknown flag, a stray word, a flag given twice or one with no value is refused by
 * name before any suite starts. Until then the parent read the flags it knew and ignored the rest, so `--suite
 * assemble` and `--only tree` each ran every suite for the length of a whole run and said nothing about the word it had
 * dropped. `--suite-worker` is not here: it is the worker's own command line, which `workerMain` reads.
 */
export const RUN_FLAGS: ReadonlyArray<readonly [string, string]> = [
  [CORPUS_FLAG, '<dir>'],
  [SHARD_FLAG, '<name>'],
  [RECORD_FLAG, '<file>'],
  [MERGE_FLAG, '<dir>'],
  [ONLY_FLAG, '<suite>[,<suite>…]'],
  [SUMMARY_JSON_FLAG, '<file>'],
];

/** The flags, as the refusal lists them. */
export function runFlagsText(flags: ReadonlyArray<readonly [string, string]>): string {
  return flags.map(([f, v]) => `${f} ${v}`).join(', ');
}

/**
 * The parent run's command line read against `flags` (issue #500): each flag's value, or every refusal it holds — a
 * flag that is not one of them, a word that follows no flag, a flag given twice, a flag with no value. Nothing is read
 * generously, because whatever a guess decided would decide which suites a verdict covers.
 */
export function readRunArgs(argv: readonly string[], flags: ReadonlyArray<readonly [string, string]>): Map<string, string> | string[] {
  const values = new Map<string, string>();
  const refusals: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    const known = flags.some(([f]) => f === token);
    if (!known) {
      refusals.push(token.startsWith('-') ? `${JSON.stringify(token)} is no flag of this run` : `${JSON.stringify(token)} follows no flag; this run takes no positional argument`);
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.trim() === '' || value.startsWith('--')) {
      refusals.push(`${token} needs a value`);
      continue;
    }
    i++;
    if (values.has(token)) refusals.push(`${token} was given twice`);
    else values.set(token, value);
  }
  return refusals.length > 0 ? refusals : values;
}

/**
 * The suites `--only` names (issue #500), or every refusal it holds: an empty name between its commas, a name given
 * twice, a name that is no suite of this run — which lists the suites, since the caller who misspelt one needs the
 * spelling. `suites` is the run's registry, `SUITES` and the tally's own suite, so no second list of names is kept
 * beside it.
 */
export function readOnlyList(value: string, suites: readonly string[]): Set<string> | string[] {
  const seen = new Set<string>();
  const refusals: string[] = [];
  const unknown: string[] = [];
  for (const name of value.split(',')) {
    if (name === '') refusals.push(`${ONLY_FLAG} ${value} holds an empty name between its commas`);
    else if (seen.has(name)) refusals.push(`${ONLY_FLAG} ${value} names the suite "${name}" twice`);
    else if (!suites.includes(name)) unknown.push(name);
    seen.add(name);
  }
  if (unknown.length > 0) refusals.push(`${ONLY_FLAG} names ${unknown.map((n) => `"${n}"`).join(', ')}, which ${unknown.length === 1 ? 'is no suite' : 'are no suites'} of this run; the suites are ${suites.join(', ')}`);
  return refusals.length > 0 ? refusals : seen;
}

/** Print every refusal and exit EX_USAGE, before any suite has started. */
export function refuseArgs(refusals: readonly string[]): never {
  for (const r of refusals) console.error(`selftest: ${r}`);
  console.error(`selftest: the flags are ${runFlagsText(RUN_FLAGS)}; a run with none is the whole run`);
  process.exit(SELFTEST_USAGE_EXIT);
}

/**
 * How a run with `--only` ends (issue #500), or null when it is not partial — no flag, or a flag naming every suite,
 * which is the whole run spelled longhand and ends like one. A partial run never prints the summary: green, its last
 * line says it was partial and names what it skipped, and it exits 2; red, it exits 1 as the whole run would, because
 * a red found in part is a red in the whole.
 */
export function partialVerdict(ran: readonly string[], skipped: readonly string[], cases: number, failures: number): { code: 1 | 2; err: string | null; out: string } | null {
  if (skipped.length === 0) return null;
  const out =
    `rig-parts selftest: PARTIAL run (${ONLY_FLAG}) — not a verdict on the tree. ${ran.length} suite(s) ran [${ran.join(', ')}] over ${cases} case line(s); ` +
    `${skipped.length} suite(s) were not run [${skipped.join(', ')}]. The full verdict belongs to PR CI's sharded run.`;
  return failures > 0 ? { code: 1, err: `rig-parts selftest: ${failures} control(s) failed`, out } : { code: 2, err: null, out };
}

/** Build the machine-readable summary (issue #725) from the same {@link RunTally} that prints the console summary. */
export function buildSummaryJson(
  tally: RunTally,
  only: ReadonlySet<string> | null,
  faults: readonly string[],
  exit: 0 | 1 | 2,
): SelftestSummaryJson {
  const suites: SummarySuiteEntry[] = tally.blocks.map((b) => {
    const passed = b.controls - b.fails;
    const failed = b.fails;
    const skipped = b.skips.length;
    const status: SummarySuiteStatus =
      b.fails > 0 || b.returned > 0
        ? 'fail'
        : b.ran
          ? 'pass'
          : b.skips.some((s) => s.hole)
            ? 'hole'
            : 'skipped';
    const reason = b.ran ? null : (b.skips[0]?.reason ?? null);
    return {
      suite: b.key,
      ran: b.ran,
      controls: b.controls,
      passed,
      failed,
      skipped,
      status,
      reason,
    };
  });
  const skips: SummarySkipEntry[] = tally.blocks.flatMap((b) =>
    b.skips.map((s) => ({
      suite: b.key,
      name: s.name,
      reason: s.reason,
      hole: s.hole,
    })),
  );
  const holes: SummaryHoleEntry[] = skips
    .filter((s) => s.hole)
    .map(({ suite, name, reason }) => ({ suite, name, reason }));
  const ranCount = suites.filter((s) => s.ran).length;
  const skippedSuitesCount = suites.length - ranCount;
  const passedTotal = suites.reduce((sum, s) => sum + s.passed, 0);
  const failedTotal = suites.reduce((sum, s) => sum + s.failed, 0);
  const partial = only !== null && suites.some((s) => !only.has(s.suite));
  return {
    spec: SUMMARY_JSON_SPEC,
    tool: SUMMARY_JSON_TOOL,
    exit,
    partial,
    only: only === null ? null : [...only],
    faults: [...faults],
    totals: {
      suites: suites.length,
      ran: ranCount,
      skipped_suites: skippedSuitesCount,
      controls: tally.total,
      passed: passedTotal,
      failed: failedTotal,
      skipped: skips.length,
      holes: holes.length,
    },
    suites,
    skips,
    holes,
  };
}

export function writeSummaryJson(path: string, doc: SelftestSummaryJson): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
}
