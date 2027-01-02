/**
 * Pure tally, gutter-word, long-line, and case-prefix accounting helpers
 * extracted from selftest.ts.
 */

/**
 * The gutter words a case line reports under. `PASS` and `FAIL` are a case
 * that looked at something; `SKIP` and `INFO` are a suite saying it did not
 * run, which is a HOLE and never a pass, so they are seen and not counted.
 * Anything else at a two-space indent is refused by `tallyFaults`: a scanner
 * that stops recognising case lines goes quiet, not red, unless it refuses
 * what it does not know.
 */
export const VERDICT_GUTTER: readonly string[] = ['PASS', 'FAIL'];
export const QUIET_GUTTER: readonly string[] = ['SKIP', 'INFO'];
export const FAIL_GUTTER = 'FAIL';

export function gutterWord(line: string): string | null {
  const match = /^ {2}([A-Z]+)(?: |$)/.exec(line);
  return match === null ? null : match[1];
}

export function caseName(line: string): string | null {
  const match = /^ {2}[A-Z]+ {2}(\S+)/.exec(line);
  return match === null ? null : match[1].replace(/:$/, '');
}

/** A case name's prefix (issue #516): the capitals before its first digit, `IF` of `IF01_…`; null for a name with no number after its capitals (`SUITE_CRASHED[…]`). */
export function casePrefix(name: string): string | null {
  const m = /^([A-Z]+)\d/.exec(name);
  return m === null ? null : m[1];
}

export function isSectionHeader(line: string): boolean {
  return /^── .+ ──$/.test(line);
}

export interface SuiteSkip {
  name: string;
  reason: string;
  hole: boolean;
}

export function parseSkipLine(line: string, suiteKey: string): SuiteSkip {
  const body = line.replace(/^ {2}SKIP */, '').trim();
  const m = /^([A-Za-z0-9_-]+): (.*)$/.exec(body);
  if (m !== null && (m[1] === suiteKey || casePrefix(m[1]) !== null)) {
    return { name: m[1], reason: m[2], hole: false };
  }
  return { name: suiteKey, reason: body, hole: false };
}

export interface SuiteBlock {
  key: string;
  ran: boolean;
  controls: number;
  quiet: number;
  headers: number;
  fails: number;
  /** The failure count the suite handed back; a suite that did not run hands back none and failed nothing. */
  returned: number;
  names: readonly string[];
  skips: readonly SuiteSkip[];
}

/**
 * The longest line, in UTF-8 bytes, a run may print to stdout (issue #977). The v2.4.0 release log read through
 * `gh run view --log` (gh 2.65.0) stopped at AL09's 108,398-byte detail line in both release runs — every line after it,
 * the run-tally suite, the peak and the green summary, then npm's own refusal, was missing from what gh printed, while
 * the job's log (`gh api repos/<repo>/actions/jobs/<id>/logs`) held all of it. gh had read past a 20,564-byte line in the
 * same step. [Inference] gh splits a log with Go's `bufio.Scanner`, whose default token limit is 64 KiB, and stops
 * without an error at a longer line. Half of that leaves room for the prefixes a log reader adds to every line.
 */
export const PRINTED_LINE_LIMIT = 32 * 1024;

/** One line over {@link PRINTED_LINE_LIMIT}: the suite printing it, the last case named before it, and its size. */
export interface LongLine {
  key: string;
  after: string;
  bytes: number;
}

/** Where a run printed a line no log reader can be trusted to read past (issue #977). Empty is agreement. */
export function longLineFaults(lines: readonly LongLine[]): string[] {
  return lines.map(
    (l) =>
      `the suite "${l.key || '(none)'}" printed a ${l.bytes}-byte line${l.after === '' ? '' : ` after ${l.after}`}, over the ${PRINTED_LINE_LIMIT}-byte limit; a log reader that stops at a long line (gh run view --log stopped at one of 108,398 bytes in release run 41621926246) drops every line after it, the verdict included, so shorten what that case prints`,
  );
}

export class RunTally {
  readonly blocks: SuiteBlock[] = [];
  readonly gutter = new Map<string, number>();
  /** Every printed line over {@link PRINTED_LINE_LIMIT} bytes (issue #977). */
  readonly longLines: LongLine[] = [];
  private lastCase = '';
  private readonly named: string[] = [];
  private readonly skipped: SuiteSkip[] = [];
  private activeKey = '';
  private activeSkipStart = 0;
  private controlLines = 0;
  private failLines = 0;
  private quietLines = 0;
  private headerLines = 0;

  /** Count what one `console.log` printed, line by line. */
  observe(printed: string): void {
    for (const line of printed.split('\n')) {
      // A UTF-8 byte count is at most three per UTF-16 unit, so only a line this long can be over the limit.
      if (line.length * 3 > PRINTED_LINE_LIMIT) {
        const bytes = Buffer.byteLength(line, 'utf8');
        if (bytes > PRINTED_LINE_LIMIT) this.longLines.push({ key: this.activeKey, after: this.lastCase, bytes });
      }
      if (isSectionHeader(line)) {
        this.headerLines++;
        continue;
      }
      const word = gutterWord(line);
      if (word === null) {
        if (line.includes('This is a HOLE in this run') && this.skipped.length > this.activeSkipStart) {
          this.skipped[this.skipped.length - 1].hole = true;
        }
        continue;
      }
      this.gutter.set(word, (this.gutter.get(word) ?? 0) + 1);
      if (VERDICT_GUTTER.includes(word)) {
        this.controlLines++;
        const name = caseName(line);
        if (name !== null) {
          this.named.push(name);
          this.lastCase = name;
        }
        if (word === FAIL_GUTTER) this.failLines++;
      } else if (QUIET_GUTTER.includes(word)) {
        this.quietLines++;
        if (word === 'SKIP') this.skipped.push(parseSkipLine(line, this.activeKey));
      }
    }
  }

  /** Run one suite. It hands back its failure count, or `null` to say it had nothing to measure. */
  of(key: string, suite: () => number | null): number | null {
    const controls = this.controlLines;
    const quiet = this.quietLines;
    const headers = this.headerLines;
    const fails = this.failLines;
    const named = this.named.length;
    const skipStart = this.skipped.length;
    const prevKey = this.activeKey;
    const prevSkipStart = this.activeSkipStart;
    this.activeKey = key;
    this.activeSkipStart = skipStart;
    // A suite that throws is a named FAIL, not a stack trace that ends the run:
    // the crash is printed as a case line so the floor and the verdict see it.
    let value: number | null;
    try {
      value = suite();
    } catch (err) {
      console.log(`  FAIL  SUITE_CRASHED[${key}]: ${(err as Error).stack ?? String(err)}`);
      value = (this.failLines - fails);
    } finally {
      this.activeKey = prevKey;
      this.activeSkipStart = prevSkipStart;
    }
    const ran = value !== null;
    const skips = this.skipped.slice(skipStart).map((s) => ({
      name: s.name || key,
      reason: s.reason,
      hole: s.hole || (!ran && !s.reason.startsWith('not run — ')),
    }));
    this.blocks.push({
      key,
      ran,
      controls: this.controlLines - controls,
      quiet: this.quietLines - quiet,
      headers: this.headerLines - headers,
      fails: this.failLines - fails,
      returned: value ?? 0,
      names: this.named.slice(named),
      skips,
    });
    return value;
  }

  get total(): number {
    return this.controlLines;
  }

  get failures(): number {
    return this.blocks.reduce((sum, b) => sum + b.returned, 0);
  }

  /** What the summary may say about one suite. Throws rather than print a number nobody produced. */
  countOf(key: string): number {
    const block = this.blocks.find((b) => b.key === key);
    if (block === undefined) throw new Error(`selftest summary: no suite ran under the key "${key}"`);
    if (block.controls === 0) throw new Error(`selftest summary: the suite "${key}" printed no case line`);
    return block.controls;
  }
}

/** Shared by the live tally and the pre-check's static supplement. */
export function casePrefixFaults(blocks: readonly Pick<SuiteBlock, 'key' | 'names'>[]): string[] {
  const faults: string[] = [];
  const owners = new Map<string, Map<string, string>>();
  for (const b of blocks) {
    for (const n of b.names) {
      const p = casePrefix(n);
      if (p === null) continue;
      const by = owners.get(p) ?? new Map<string, string>();
      if (!by.has(b.key)) by.set(b.key, n);
      owners.set(p, by);
    }
  }
  for (const [p, by] of owners) {
    if (by.size < 2) continue;
    faults.push(`the case prefix "${p}" is printed by ${by.size} suites — ${[...by].map(([k, n]) => `${k} (first ${n.split('_')[0]})`).join(', ')}; one prefix belongs to one suite, so rename the cases of every suite but one`);
  }
  return faults;
}
