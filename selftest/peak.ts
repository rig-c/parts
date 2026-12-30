import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { familyRows } from '../scripts/selftest_measure.ts';

/** A sampled process identity: PID reuse must not retain the former holder. */
interface SelftestRssRow { pid: number; parent: number; start: string; bytes: number }

/** Sum discovered descendants, retaining an orphan only while its identity is unchanged. */
function selftestFamilyRss(rows: readonly SelftestRssRow[], known: Map<number, string>, excluded: ReadonlyMap<number, string> = new Map()): number {
  return familyRows(rows.filter(row => excluded.get(row.pid) !== row.start), known).reduce((sum, row) => sum + row.bytes, 0);
}

/** Linux /proc status RSS in KiB; shared pages count once per PID.
 * This samples the selftest family, excluding an ancestor package runner. A blocked event
 * loop or a child shorter than 200 ms can be missed; this line is not a memory guard.
 */
/** Node-compatible process.resourceUsage().maxRSS is KiB, not Bun.Subprocess bytes.
 * The own-process kernel high-water mark and the sampled descendants answer different questions.
 * https://nodejs.org/api/process.html#processresourceusage
 */
function selftestPeakFinish(familyText: () => string, write: (text: string) => void = (text) => { process.stderr.write(text); }): () => string {
  let line: string | null = null;
  return (): string => {
    if (line !== null) return line;
    let own = 'self_max_rss_kib=unavailable';
    try { own = 'self_max_rss_kib=' + process.resourceUsage().maxRSS; } catch { /* not supported by every runtime */ }
    line = 'selftest peak (stderr, never tallied): ' + own + '; ' + familyText() + '\n';
    write(line);
    return line;
  };
}
function startSelftestPeak(excluded: ReadonlyMap<number, string> = new Map()): () => string {
  if (process.platform !== 'linux' || !existsSync('/proc/self/stat')) {
    return selftestPeakFinish(() => 'family RSS unavailable; Linux /proc is required');
  }
  const identity = (text: string): readonly [number, string] => {
    const fields = text.slice(text.lastIndexOf(')') + 2).split(/\s+/);
    return [Number(fields[1]), fields[19]];
  };
  const [, rootStart] = identity(readFileSync('/proc/self/stat', 'utf8'));
  const known = new Map<number, string>([[process.pid, rootStart]]);
  let peak = 0;
  let samples = 0;
  let unreadable = 0;
  const sample = (): void => {
    const rows: SelftestRssRow[] = [];
    for (const entry of readdirSync('/proc')) {
      if (!/^\d+$/.test(entry)) continue;
      try {
        const [parent, start] = identity(readFileSync('/proc/' + entry + '/stat', 'utf8'));
        const rss = /^VmRSS:\s+(\d+)\s+kB$/m.exec(readFileSync('/proc/' + entry + '/status', 'utf8'));
        rows.push({ pid: Number(entry), parent, start, bytes: rss === null ? 0 : Number(rss[1]) * 1024 });
      } catch {
        unreadable++;
      }
    }
    peak = Math.max(peak, selftestFamilyRss(rows, known, excluded));
    samples++;
  };
  sample();
  const timer = setInterval(sample, 200);
  timer.unref();
  return selftestPeakFinish(() => {
    clearInterval(timer);
    sample();
    return 'family_rss_bytes=' + peak + '; interval_ms=200; samples=' + samples + '; unreadable_proc_entries=' + unreadable + '; method=linux-proc-status-summed-rss';
  });
}

/** The selftest family's slot budget; this does not change check's raster-union budget. */
const SELFTEST_FAMILY_LIMIT_BYTES = 6 * 1024 ** 3;

interface SelftestPeakVerdict { status: 'pass' | 'fail' | 'skip'; detail: string }

/** Read the emitted receipt, never substitute the parent's maxRSS for its descendants. */
function selftestPeakVerdict(lines: readonly string[], ceiling = SELFTEST_FAMILY_LIMIT_BYTES): SelftestPeakVerdict {
  if (lines.length === 0) return { status: 'skip', detail: 'no family peak receipt; Linux /proc measurement is unavailable' };
  const missing: string[] = [];
  const peaks: number[] = [];
  for (const [i, text] of lines.entries()) {
    const line = text.trim();
    if (/^selftest peak \(stderr, never tallied\): self_max_rss_kib=(?:\d+|unavailable); family RSS unavailable(?:; Linux \/proc is required)?$/.test(line)) {
      missing.push(`receipt ${i + 1}: Linux /proc family RSS unavailable`);
      continue;
    }
    const m = /^selftest peak \(stderr, never tallied\): self_max_rss_kib=(?:\d+|unavailable); family_rss_bytes=(\d+); interval_ms=200; samples=([1-9]\d*); unreadable_proc_entries=\d+; method=linux-proc-status-summed-rss$/.exec(line);
    if (m === null || !Number.isSafeInteger(Number(m[1])) || Number(m[1]) <= 0) return { status: 'fail', detail: `receipt ${i + 1}: malformed or empty family peak line` };
    peaks.push(Number(m[1]));
  }
  const peak = Math.max(0, ...peaks);
  // An unavailable shard cannot conceal a measured failure from another shard.
  if (peak > ceiling) return { status: 'fail', detail: `family_rss_bytes=${peak} exceeds ceiling_bytes=${ceiling}` };
  if (missing.length > 0) return { status: 'skip', detail: missing.join('; ') };
  return { status: 'pass', detail: `family_rss_bytes=${peak} <= ceiling_bytes=${ceiling}; ${peaks.length} measured receipt(s)` };
}

export {
  SELFTEST_FAMILY_LIMIT_BYTES, selftestFamilyRss, selftestPeakFinish, selftestPeakVerdict,
  startSelftestPeak, type SelftestRssRow,
};
