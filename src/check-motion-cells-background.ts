import { join } from 'node:path';
import { checkSlotRow } from './checkrow.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { isRecord, readJson } from './check-motion-frames.ts';
import { SEAM_READING_FILE, SEAM_READING_SPEC, type MotionBackgroundRow, type MotionOpenCell, type MotionSeamPair } from './check-motion-cells-model.ts';
import { localSeamSetDir, seamPairProblems, stockSeamCounts, stockSeamHit } from './check-motion-seam-input.ts';

/**
 * Issue #941: every pair's `gapOpen` over every frame of one `rigc render --seam` run, beside `readMotionSeams`
 * (which keeps its own reading). Refuses (`FRAMES_SIDECAR`), every problem at once, a set that is not every frame at
 * the rate asked (stride 1, written = sampled), a file that is not the animation's or the rate's, a pair out of the
 * flag's order, and a `gapOpen` of the wrong shape — unavailable is never a measured zero.
 */
export function readMotionSeamBackground(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], cellSlots?: ReadonlyMap<string, string>): MotionBackgroundRow[] {
  const problems: Problem[] = seamPairProblems(pairs);
  refuseIfAny(problems);
  const bad = (object: string, detail: string): void => { problems.push({ code: 'FRAMES_SIDECAR', object, detail }); };
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const rows: MotionBackgroundRow[] = [];
  for (const animation of animations) {
    const matches = sets.filter(x => x.animation === animation);
    const set = matches[0];
    if (set === undefined || typeof set.dir !== 'string') { bad(join(dir, 'frames.json'), `names no frame set for animation ${JSON.stringify(animation)}; \`rigc render --seam\` over the build writes one per animation`); continue; }
    if (matches.length !== 1 || !localSeamSetDir(set.dir)) {
      bad(join(dir, 'frames.json'), `animation ${JSON.stringify(animation)} requires one frame set with a relative local directory; found ${matches.length} set(s), directory ${JSON.stringify(set.dir)}`);
      continue;
    }
    if (set.fps !== fps || set.stride !== 1 || typeof set.sampled !== 'number' || set.written !== set.sampled || !Number.isSafeInteger(set.sampled) || set.sampled < 1) {
      bad(join(dir, 'frames.json') + ' set ' + JSON.stringify(animation), `is fps ${JSON.stringify(set.fps)}, sampled ${JSON.stringify(set.sampled)}, written ${JSON.stringify(set.written)}, stride ${JSON.stringify(set.stride)}; every frame at ${fps} fps (stride 1, written = sampled) is required — a sample is not every frame`);
      continue;
    }
    const path = join(dir, set.dir, SEAM_READING_FILE);
    const file = readJson(path, problems);
    if (file === null) continue;
    if (file.spec !== SEAM_READING_SPEC || file.animation !== animation || file.fps !== fps) { bad(path, `is ${JSON.stringify(file.spec)} for ${JSON.stringify(file.animation)} at ${JSON.stringify(file.fps)} fps; "${SEAM_READING_SPEC}" for ${JSON.stringify(animation)} at ${fps} fps is required`); continue; }
    const read = Array.isArray(file.pairs) ? file.pairs : [];
    if (read.length !== pairs.length) bad(path, `holds ${read.length} pair(s); the ${pairs.length} asked for, in the flag's order, are required`);
    pairs.forEach((want, i) => {
      const p = read[i];
      const at = `${path} pairs[${i}]`;
      if (!isRecord(p) || p.a !== want.a || p.b !== want.b) { bad(at, `is ${JSON.stringify(isRecord(p) ? `${String(p.a)}|${String(p.b)}` : p)}; "${want.pair}", the flag's entry ${i}, is required`); return; }
      const open = p.gapOpen;
      const frames = isRecord(open) && Array.isArray(open.frames) ? open.frames : null;
      if (cellSlots !== undefined) {
        for (const kind of ['gapOpen', 'gapCovered'] as const) {
          const reading = p[kind];
          if (!isRecord(reading) || !Array.isArray(reading.frames)) { bad(`${at} ${kind}`, 'requires frames when --seam-cells was requested'); continue; }
          if (kind === 'gapCovered') for (const [index, hit] of reading.frames.entries()) readMotionOpenCells(hit, `${at} ${kind}.frames[${index}]`, cellSlots, bad);
          if (reading.worst !== null) readMotionOpenCells(reading.worst, `${at} ${kind}.worst`, cellSlots, bad);
        }
      }
      const sampled = set.sampled as number;
      const hits = frames === null ? [] : frames.flatMap((value: unknown) => {
        const hit = stockSeamHit(value);
        if (hit === null || hit.index >= sampled || !isRecord(value) ||
            typeof value.time !== 'number' || !Number.isFinite(value.time) || value.time < 0) return [];
        return [{ index: hit.index, px: hit.px, cell: hit.cell, time: value.time, box: hit.box,
          ...(cellSlots === undefined ? {} : { cells: readMotionOpenCells(value, `${at} gapOpen frame ${hit.index}`, cellSlots, bad) }) }];
      });
      if (!stockSeamCounts(p) || p.drawn > sampled || frames === null || hits.length !== frames.length || new Set(hits.map((h) => h.index)).size !== hits.length) {
        bad(`${at} gapOpen`, 'requires { frames: [{ index, time, px > 0, cell, box }…] } on every pair, one hit per frame, as rigc-seam/1 writes it from rig-c 2.69.0 — unavailable is not zero background');
        return;
      }
      rows.push({ pair: want.pair, animation, frames: sampled, status: p.status, drawn: p.drawn, banded: p.banded, hits });
    });
  }
  refuseIfAny(problems);
  return rows;
}

/** Unavailable cell evidence is refused before any report is emitted. */
function readMotionOpenCells(hit: unknown, at: string, slots: ReadonlyMap<string, string>, bad: (object: string, detail: string) => void): MotionOpenCell[] {
  if (!isRecord(hit) || !Number.isSafeInteger(hit.px) || typeof hit.px !== 'number' || hit.px <= 0 || !Array.isArray(hit.cells) || hit.cells.length !== hit.px) {
    bad(at, 'requires cells.length === px > 0 when --seam-cells was requested; unavailable is not zero');
    return [];
  }
  const cells: MotionOpenCell[] = [];
  for (const [index, cell] of hit.cells.entries()) {
    if (!isRecord(cell) || typeof cell.x !== 'number' || !Number.isFinite(cell.x) || typeof cell.y !== 'number' || !Number.isFinite(cell.y) ||
        !(cell.setupTop === null || typeof cell.setupTop === 'string' && cell.setupTop.length > 0) ||
        !(cell.setupUnder === null || typeof cell.setupUnder === 'string' && cell.setupUnder.length > 0) ||
        cell.setupTop === null && cell.setupUnder !== null || cell.setupTop !== null && cell.setupTop === cell.setupUnder) {
      bad(`${at}.cells[${index}]`, `requires finite world-centre x/y and distinct setup slot names or null (a null top requires null under); found ${JSON.stringify(cell)}`);
      continue;
    }
    cells.push({ ...checkSlotRow('seam_cells.frames[].cells', false, cell.setupTop ?? '', slots),
      x: cell.x, y: cell.y, setupTop: cell.setupTop, setupUnder: cell.setupUnder, class: cell.setupTop === null ? 'background' : slots.has(cell.setupTop) ? 'figure' : 'other' });
  }
  return cells;
}
