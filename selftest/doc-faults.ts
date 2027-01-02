/**
 * Pure Markdown/guide fault readers for paste sites, fold lines, and seam
 * documentation extracted from selftest.ts.
 */
import { foldsLines } from '../src/build.ts';
import { barsNotMet, FOLD_LINE, type FoldsLine, SEAM_PX_BAR, SEAM_PX_LEVEL } from '../src/check.ts';

/** The README's paste line before issue #375, verbatim: four sections, no `limbs`. RL04 plants it. */
export const OLD_README_PASTE_LINE = '#       correct it, copy bones/meshes/regions/motion into config.json';

/**
 * Issue #568: every `ANIMATIONS_DO_NOT_FOLD` head line a tracked Markdown file
 * quotes (CHANGELOG.md is history and is not read), against the line
 * {@link foldsLines} — the console's own formatter — prints for the same
 * figures: status, animations, rate, physics constraints, counts. A quoted
 * line that names a folding mesh is not rebuilt (its rows are rigc's words) and
 * is a fault, as is one this reader cannot take apart. Returns how many lines
 * were read and one sentence per fault.
 */
export function foldDocLineFaults(docs: ReadonlyArray<readonly [string, string]>): { read: number; faults: string[] } {
  const head = new RegExp(`^${FOLD_LINE}: (PASS|FAIL) — (\\d+) animation\\(s\\) read by rigc render --folds at (\\d+) fps(.*?) \\(([^()]*)\\): (\\d+) folding mesh\\(es\\), (\\d+) not declared in may_fold \\(<= (\\d+)\\)$`);
  const faults: string[] = [];
  let read = 0;
  for (const [f, t] of docs) {
    if (!f.endsWith('.md') || f === 'CHANGELOG.md') continue;
    t.split('\n').forEach((raw, i) => {
      const at = raw.indexOf(`${FOLD_LINE}: `);
      if (at === -1 || !/^(PASS|FAIL) — /.test(raw.slice(at + FOLD_LINE.length + 2))) return;
      read += 1;
      const quoted = raw.slice(at).trimEnd();
      const m = head.exec(quoted);
      if (m === null) {
        faults.push(`${f}:${i + 1} quotes a ${FOLD_LINE} line this reader cannot take apart: ${quoted}`);
        return;
      }
      const physics = /^, with its (\d+) physics constraint\(s\) on and off$/.exec(m[4]);
      const line: FoldsLine = {
        status: m[1] === 'PASS' ? 'PASS' : 'FAIL',
        animations: m[5].split(', '),
        fps: Number(m[3]),
        physics_left_out: m[4] === '' ? 0 : physics === null ? -1 : Number(physics[1]),
        folding: [],
        folding_undeclared: Number(m[7]),
        declared_not_folding: [],
        bar: Number(m[8]),
      };
      if (Number(m[6]) !== 0) faults.push(`${f}:${i + 1} quotes ${m[6]} folding mesh(es); a quoted line with rows is not rebuilt`);
      else if (line.physics_left_out === -1) faults.push(`${f}:${i + 1} says "${m[4].slice(2)}" where the line says how many physics constraints it read on and off: ${quoted}`);
      else if (foldsLines(line)[0] !== quoted) faults.push(`${f}:${i + 1} quotes "${quoted}"; the console prints "${foldsLines(line)[0]}" for the same figures`);
    });
  }
  return { read, faults };
}

/** The seam bullet and its actual line in a supplied document (issue #640). */
export function seamDocBullet(text: string): { text: string; line: number } {
  const at = text.indexOf('- **seam**: the setup-pose render against the flat composite');
  const end = at < 0 ? -1 : text.indexOf('\n- **loop**', at);
  return { text: at < 0 ? '' : text.slice(at, end < 0 ? undefined : end), line: at < 0 ? 1 : text.slice(0, at).split('\n').length };
}

/** CK99/CK108 hold this reader on generated input; TY21 supplies the real guide. */
export function seamDocFaults(file: string, text: string): string[] {
  const bullet = seamDocBullet(text);
  const words = ['--seam-pairs', 'seam_pairs', 'check/seam/', 'differing_copies_px', '**not**', 'excluded', 'setup-pose still', `at most ${SEAM_PX_BAR} **rig** pixels over ${SEAM_PX_LEVEL}`, '`seam_frame_scale`'];
  const countLine = bullet.text.split('\n').findIndex((line) => line.includes('at most') && line.includes('pixels over'));
  const faultLine = bullet.line + Math.max(0, countLine);
  const faults = words.every((word) => bullet.text.includes(word)) ? [] : [`${file}:${faultLine} stale seam bar: must name its still, pair counts/picture, counted band and rig-pixel scale`];
  const lines = text.split('\n'), pair = lines.findIndex((line) => line.includes('Each pair is a console line `seam pair'));
  if (pair < 0 || !lines.slice(pair, pair + 4).join('\n').includes('**magenta = a counted pixel**')) faults.push(`${file}:${pair < 0 ? 1 : pair + 1} seam pair legend must say magenta = a counted pixel beside its console line`);
  return faults;
}

/** CK106 holds this reader on a generated check file; TY22 supplies tracked example records. */
export function seamExampleFaults(file: string, text: string): string[] {
  const lines = text.split('\n'), scaleLine = lines.findIndex((line) => /"seam_frame_scale[^"\s]*"\s*:/.test(line));
  const line = scaleLine < 0 ? Math.max(1, lines.findIndex((row) => row.includes('"seam_mean"')) + 1) : scaleLine + 1;
  let f: Record<string, unknown>;
  try { f = JSON.parse(text) as Record<string, unknown>; } catch { return [`${file}:1 check record is not JSON`]; }
  if (f === null || typeof f !== 'object' || Array.isArray(f)) return [`${file}:1 check record must be an object`];
  const scale = f.seam_frame_scale, count = f.seam_px_over_40, keys = Object.keys(f), at = keys.indexOf('seam_mean');
  return f.PASS === true && typeof scale === 'number' && Math.abs(scale - 1) < 0.1 && typeof count === 'number' && count <= SEAM_PX_BAR && barsNotMet(f).length === 0 &&
    keys.slice(at, at + 4).join(',') === 'seam_mean,seam_px_over_40,seam_px_over_80,seam_frame_scale' ? []
    : [`${file}:${line} stale seam verdict: PASS, near-one seam_frame_scale after the three seam figures, and green rig/frame-pixel bars are required`];
}
