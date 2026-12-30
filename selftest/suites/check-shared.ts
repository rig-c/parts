import { COINCIDE_LINE } from '../../src/coincide.ts';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { FOLD_LINE, JUDGEMENT_LINES, REPORTED_LINES } from '../../src/check.ts';
import { isDriveRecord } from '../../selftest.ts';

// ---------------------------------------------------------------------------
// check: the whole stage, through the installed rig-c, on a rig authored here
// ---------------------------------------------------------------------------

/** Every file under a directory, relative, sorted — to prove a read-only input stayed read-only. */
function listing(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir).sort()) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) out.push(...listing(p, base));
    else out.push(`${relative(base, p)}:${statSync(p).size}`);
  }
  return out;
}

// Issue #333: the fold bar reads the idle too, so every rig whose motion holds an animation writes it after the judgement lines.
const CHECK_KEYS = ['spec', 'bar_outcomes', 'build', 'gate_spine_html_green', 'rigc_entry', 'pack_mode', 'loop_max_diff', 'seam_mean', 'seam_px_over_40', 'seam_px_over_80', 'seam_frame_scale', 'seam_scope', ...JUDGEMENT_LINES, FOLD_LINE, ...REPORTED_LINES, 'figure_openings', COINCIDE_LINE, 'PASS'];

function summaryMatchesBarOutcomes(line: string, fig: Record<string, unknown> | null): boolean {
  if (!isDriveRecord(fig?.bar_outcomes)) return false;
  const entries = Object.entries(fig.bar_outcomes);
  const measured = entries.filter(([, o]) => isDriveRecord(o) && (o.status === 'PASS' || o.status === 'FAIL')).length;
  const skipped = entries.filter(([, o]) => isDriveRecord(o) && o.status === 'SKIP').map(([id]) => id);
  const tally = /\b(\d+) of (\d+) bar\(s\) measured, (\d+) skipped(?: \(([^)]+)\))?(?=;|$)/.exec(line);
  return tally !== null && measured + skipped.length === entries.length && Number(tally[1]) === measured &&
    Number(tally[2]) === entries.length && Number(tally[3]) === skipped.length && (tally[4] ?? '') === skipped.join(', ');
}

/** The status word and the figures `check` printed for one bar, `<BAR>: PASS — …`, cut to `n` characters. */
function barLine(out: string, bar: string, n = 160): string {
  const l = out.split('\n').find((x) => x.trim().startsWith(`${bar}:`));
  return l === undefined ? `${bar}: absent` : l.trim().slice(0, n);
}

export { CHECK_KEYS, barLine, listing, summaryMatchesBarOutcomes };
