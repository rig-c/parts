import { checkRow, checkSlotRow } from './checkrow.ts';
import { type JointContactReading } from './jointcontact.ts';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { type SeamPoseAtWorst } from './motionseampose.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { isRecord, readJson } from './check-motion-frames.ts';
import { MOTION_SEAM_LINE } from './check-motion-bars.ts';

// ---------------------------------------------------------------------------
// the seam over every animation (issue #493; the line is {@link MOTION_SEAM_LINE}'s)
// ---------------------------------------------------------------------------



/** The seam reading's scratch build and renders, under `--out`; removed before the stage returns. */
export const MOTION_SEAM_SCRATCH = '_seam_motion';
export const MOTION_SEAM_DIR = 'seam_motion';

/** rig-c's seam reading: the file it writes in each set's directory, and its format tag. */
export const SEAM_READING_FILE = 'seam.json';
export const SEAM_READING_SPEC = 'rigc-seam/1';

/** The floor as the console and `check.json` state it. */
export const MOTION_SEAM_FLOOR = "a frame opens when its gap or its ghost holds more cells than its box is long (rig-c's cell, its box's longer side) — thicker than one cell; a crack one cell deep is the half-opacity cut moving by less than a cell, and is not reported";

/** One declared pair: the two slots, and every declaration that names it. */
export interface MotionSeamPair {
  /** `"<a>|<b>"`, the two slots in the order declared first. */
  pair: string;
  a: string;
  b: string;
  declared: string[];
  /** Explicit limb joint labels or a proven body root's bone; never inferred for arbitrary seams. */
  joints?: string[];
  /** Why the pair is not read: a slot `rig.json` does not have. */
  unread?: string;
  /** Issue #686: segment-zero provenance and its immediate named body carrier. */
  root?: { limb: string; bone: string; parent: string };
}

/** Stock setup-only seam rows: banded > 0, not distance or mesh influence, proves alpha overlap. */
export interface MotionRootSetupRow {
  pair: string;
  drawn: number;
  banded: number;
  status: 'read' | 'skip';
}

/** Eligible, readable setup drawings with no overlap band: not a measured root. */
export interface MotionUnmeasuredRoot {
  limb: string;
  bone: string;
  parent: string;
  part: string;
  candidates: string[];
  reason: string;
}

export interface MotionSeamSelection {
  pairs: MotionSeamPair[];
  unmeasuredRoots: MotionUnmeasuredRoot[];
}

/** One pair in one animation, as the floor reads rigc's file. */
export interface MotionSeamRow {
  pair: string;
  animation: string;
  /** Report-only core connectivity, independent of raw counts and verdicts. */
  joint_contact?: JointContactReading;
  /** rigc's: `skip` when no frame has a band to read — nothing measured, not a seam that held. */
  status: 'read' | 'skip';
  /** Frames both slots draw, and of those the frames read (rigc's `drawn`, `banded`). */
  drawn: number;
  banded: number;
  /** The frames over the floor, ascending: the warning's frames. */
  opens: number[];
  /** Beside `opens`: gapOpen plus UNDER-owned ghost on roots; legacy maximum elsewhere. */
  px: number[];
  /** Maximum gated/warned count over the unchanged one-cell floor. */
  max_px: number;
  /** The frames rigc names open whose every opening is one cell thick: under the floor, not reported. */
  under_floor: number[];
  /** New roots only: the worst above-floor hit, retaining rigc's cell and world box. */
  worst?: MotionSeamHit & { kind: 'gap' | 'ghost' | 'gapOpen' | 'underGhost' | 'gapOpen+underGhost' };
  /** Exact stock partitions and the resolved UNDER owner, retained even below the floor. */
  cells?: MotionRootCells[];
  /** Same-render posed evidence on every played non-root WARN. */
  pose_at_worst?: SeamPoseAtWorst;
}

/** Existing pairs warn; new body roots alone can FAIL. Unavailable readings are named SKIP, never measured zero. */
export interface MotionSeamLine {
  status: 'WARN' | 'CLEAR' | 'SKIP' | 'FAIL';
  reason?: string;
  fps: number;
  floor: string;
  pairs: MotionSeamPair[];
  animations: string[];
  /** Existing non-root rows with a frame over the floor: the WARN lines. */
  warnings: number;
  rows: MotionSeamRow[];
  /** Physics-only reference worlds (issue #591); do not participate in warnings or bars. */
  worlds?: MotionSeamWorlds;
  /** Selected body-root pairs and named zero-band roots; existing internal seams remain warnings. */
  roots?: { status: 'PASS' | 'FAIL' | 'SKIP'; mode: 'gap-open+under-ghost'; ghost_owner: 'resolved-draw-order'; pairs: string[]; failed: number; reason?: string; unmeasured?: MotionUnmeasuredRoot[] };
  /** Issue #941: written only under the requirements file's `seam_over_motion.required: true` ({@link motionSeamRequired}). */
  required?: MotionSeamRequired;
}

/** Issue #941: the refusal's code — background on a frame of a declared pair, or a pair or line not measured, under `seam_over_motion.required`. */
export const MOTION_SEAM_REQUIRED_CODE = 'CHECK_SEAM_OVER_MOTION_REQUIRED';

/** The class a declared pair is named by in the required bar: a proven body root, a limb joint below segment 0, or a declaration (`seam` requirement, `motion_seams`). */
export type MotionSeamClass = 'body-root' | 'internal-joint' | 'explicit';

/** Issue #941: one pair in one animation as the background bar read it — every frame of the set, by rigc's `gapOpen`. */
export interface MotionBackgroundRow {
  pair: string;
  animation: string;
  /** Frames in the set: every frame `i / fps`, `i = 0..round(duration * fps)` (frames.json `sampled`, stride 1). */
  frames: number;
  status: 'read' | 'skip';
  drawn: number;
  banded: number;
  /** rigc's `gapOpen` hits with a cell: background inside the carried setup-overlap band, alpha 0 in the whole skeleton composite. */
  hits: Array<MotionSeamHit & { time: number; cells?: MotionOpenCell[] }>;
}

/** Setup slot names are retained verbatim; classification uses the manifest's witnessed slot mapping. */
export interface MotionOpenCell {
  x: number;
  y: number;
  setupTop: string | null;
  setupUnder: string | null;
  class: 'figure' | 'background' | 'other';
}

export interface MotionOpenFrame extends MotionSeamHit {
  animation: string;
  time: number;
  classes: { figure: number; background: number; other: number };
  cells_index: number;
}

export interface MotionCellFrame extends MotionSeamHit {
  pair: string;
  animation: string;
  time: number;
  cells: MotionOpenCell[];
}

export const MOTION_CELLS_FILE = 'seam-cells.json';
export interface MotionCellSidecar {
  spec: 'rig-parts-seam-cells/1';
  frames: MotionCellFrame[];
}

/** Issue #941: `SEAM_OVER_MOTION`'s `required` block. The bar is 0 background cells on every frame read; it never SKIPs. */
export interface MotionSeamRequired {
  status: 'PASS' | 'FAIL';
  mode: 'gap-open';
  bar_px: 0;
  /** Every declared pair, its class, and the frames read over every animation. */
  pairs: Array<{ pair: string; class: MotionSeamClass; frames: number; background_frames: number; max_px: number; open_frames?: MotionOpenFrame[] }>;
  /** How many refusals the bar added. */
  failed: number;
  cells?: { path: string; sha256: string };
}

/** A declared pair's class: a proven root first, then a limb joint, otherwise its explicit declaration. */
export function motionSeamClass(p: MotionSeamPair): MotionSeamClass {
  if (p.root !== undefined) return 'body-root';
  return p.declared.some((d) => d.startsWith('config.limbs.')) ? 'internal-joint' : 'explicit';
}

/**
 * Issue #941: every pair's `gapOpen` over every frame of one `rigc render --seam` run, beside {@link readMotionSeams}
 * (which keeps its own reading). Refuses (`FRAMES_SIDECAR`), every problem at once, a set that is not every frame at
 * the rate asked (stride 1, written = sampled), a file that is not the animation's or the rate's, a pair out of the
 * flag's order, and a `gapOpen` of the wrong shape — unavailable is never a measured zero.
 */
export function readMotionSeamBackground(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], cellSlots?: ReadonlyMap<string, string>): MotionBackgroundRow[] {
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => { problems.push({ code: 'FRAMES_SIDECAR', object, detail }); };
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const rows: MotionBackgroundRow[] = [];
  for (const animation of animations) {
    const set = sets.find((x) => x.animation === animation);
    if (set === undefined || typeof set.dir !== 'string') { bad(join(dir, 'frames.json'), `names no frame set for animation ${JSON.stringify(animation)}; \`rigc render --seam\` over the build writes one per animation`); continue; }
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
      const hits = frames === null ? [] : frames.flatMap((h) => isRecord(h) && Number.isSafeInteger(h.index) && typeof h.index === 'number' && h.index >= 0 && h.index < (set.sampled as number) &&
        Number.isSafeInteger(h.px) && typeof h.px === 'number' && h.px > 0 && typeof h.cell === 'number' && h.cell > 0 && typeof h.time === 'number' && Number.isFinite(h.time) &&
        Array.isArray(h.box) && h.box.length === 4 && h.box.every((v) => typeof v === 'number' && Number.isFinite(v))
        ? [{ index: h.index, px: h.px, cell: h.cell, time: h.time, box: [h.box[0], h.box[1], h.box[2], h.box[3]] as [number, number, number, number],
          ...(cellSlots === undefined ? {} : { cells: readMotionOpenCells(h, `${at} gapOpen frame ${h.index}`, cellSlots, bad) }) }] : []);
      if ((p.status !== 'read' && p.status !== 'skip') || typeof p.drawn !== 'number' || typeof p.banded !== 'number' || frames === null || hits.length !== frames.length || new Set(hits.map((h) => h.index)).size !== hits.length) {
        bad(`${at} gapOpen`, 'requires { frames: [{ index, time, px > 0, cell, box }…] } on every pair, one hit per frame, as rigc-seam/1 writes it from rig-c 2.69.0 — unavailable is not zero background');
        return;
      }
      rows.push({ pair: want.pair, animation, frames: set.sampled as number, status: p.status, drawn: p.drawn, banded: p.banded, hits });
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

/**
 * Issue #941: the bar `seam_over_motion.required: true` declares — 0 background cells (rigc's `gapOpen`: gap cells
 * inside the carried setup-overlap band where the whole skeleton composite has alpha 0) on every frame of every
 * animation, for every declared pair: body-root, internal-joint and explicit. No floor, no sample. A line or a pair
 * that measured nothing is refused too, since a SKIP is never a pass. Problems are pushed, one per pair and
 * animation (with its worst frame) and one per pair or line not measured; the block is returned.
 */
export function motionSeamRequired(line: MotionSeamLine, rows: readonly MotionBackgroundRow[], requirements: string, problems: Problem[], cellEvidence: MotionCellSidecar = { spec: 'rig-parts-seam-cells/1', frames: [] }): MotionSeamRequired {
  const before = problems.length;
  const why = `${requirements} declares seam_over_motion.required: true, so 0 background px is required on every frame of every declared seam pair`;
  const refuse = (object: string, detail: string): void => { problems.push({ code: MOTION_SEAM_REQUIRED_CODE, object, detail }); };
  if (line.status === 'SKIP' && line.rows.length === 0 && line.pairs.every((p) => p.unread === undefined)) {
    refuse(MOTION_SEAM_LINE, `is SKIP — ${String(line.reason)}; nothing was measured, which is not a pass: ${why}. Declare the pairs (config.limbs, config.motion_seams, a --requirements seam) and an animation, or drop the declaration`);
  }
  const out: MotionSeamRequired['pairs'] = [];
  for (const p of line.pairs) {
    const cls = motionSeamClass(p);
    const label = `${cls} seam "${p.pair}"`;
    let frames = 0;
    let open = 0;
    let max = 0;
    const openFrames: MotionOpenFrame[] = [];
    if (p.unread !== undefined) refuse(label, `is not read — ${p.unread}; ${why}`);
    else for (const animation of line.animations) {
      const r = rows.find((x) => x.pair === p.pair && x.animation === animation);
      if (r === undefined || r.status !== 'read' || r.banded === 0) {
        refuse(`${label} in "${animation}"`, `${r === undefined ? 'has no returned reading' : `rigc read no band on any of the ${r.drawn} frame(s) both slots draw (status ${r.status})`}; not measured is not a pass: ${why}`);
        continue;
      }
      frames += r.frames;
      open += r.hits.length;
      if (r.hits.length === 0) continue;
      for (const hit of r.hits) if (hit.cells !== undefined) {
        const cellsIndex = cellEvidence.frames.length;
        cellEvidence.frames.push({ ...checkRow('seam_cells.frames', 'pair', false, [p.a, p.b]), pair: p.pair,
          animation, index: hit.index, time: hit.time, px: hit.px, cell: hit.cell, box: hit.box, cells: hit.cells });
        const classes = motionCellClasses(hit.cells);
        openFrames.push({ ...checkRow('SEAM_OVER_MOTION.required.pairs[].open_frames', 'pair', false, [p.a, p.b]),
          animation, index: hit.index, time: hit.time, px: hit.px, cell: hit.cell, box: hit.box, classes, cells_index: cellsIndex });
      }
      const worst = r.hits.reduce((b, h) => (h.px > b.px || (h.px === b.px && h.index < b.index) ? h : b));
      max = Math.max(max, worst.px);
      refuse(`${label} in "${animation}" at frame ${worst.index} (t = ${worst.time}s)`,
        `background on ${r.hits.length} of ${r.frames} frame(s) read ${frameRuns(r.hits.map((h) => h.index))}: found ${worst.px} px (rigc gapOpen cells of ${worst.cell} world units, world box [${worst.box.join(', ')}]) on the worst frame, 0 required; ${why}`);
    }
    out.push({ ...checkRow('SEAM_OVER_MOTION.required.pairs', 'pair', open > 0, [p.a, p.b]), pair: p.pair, class: cls, frames, background_frames: open, max_px: max,
      ...(openFrames.length === 0 ? {} : { open_frames: openFrames }) });
  }
  const failed = problems.length - before;
  return { status: failed === 0 ? 'PASS' : 'FAIL', mode: 'gap-open', bar_px: 0, pairs: out, failed,
    ...(cellEvidence.frames.length === 0 ? {} : { cells: { path: MOTION_CELLS_FILE, sha256: hashMotionSeamCellSidecar(cellEvidence) } }) };
}

/** The inline partition counts the same cells as the sidecar, including unresolved setup slots. */
function motionCellClasses(cells: readonly MotionOpenCell[]): MotionOpenFrame['classes'] {
  const counts = { figure: 0, background: 0, other: 0 };
  for (const cell of cells) counts[cell.class]++;
  return counts;
}

/** Refuse broken evidence links and partitions rather than silently consuming partial evidence. */
export function readMotionSeamCellSidecar(dir: string, required: MotionSeamRequired, chunkBytes = 8 * 1024 * 1024): MotionCellSidecar | null {
  if (required.cells === undefined) return null;
  const bad = (object: string, detail: string): never => {
    refuseIfAny([{ code: 'FRAMES_SIDECAR', object, detail }]);
    throw new Error('unreachable');
  };
  const reference = required.cells;
  if (reference.path !== MOTION_CELLS_FILE || !/^[a-f0-9]{64}$/.test(reference.sha256)) bad('SEAM_OVER_MOTION.required.cells', 'requires relative seam-cells.json path and a SHA-256 digest');
  const path = join(dir, reference.path);
  // Streamed frame-by-frame scan: hashes file chunks without building one whole-file
  // string, verifies the canonical rig-parts-seam-cells/1 frame layout, and summarizes
  // each frame's cells as it streams through the file.
  const summaries = scanMotionSeamCellSidecarFile(path, reference.sha256, bad, chunkBytes);
  const seen = new Set<number>();
  for (const pair of required.pairs) for (const frame of pair.open_frames ?? []) {
    const at = `${path} frames[${frame.cells_index}]`;
    const summary = Number.isSafeInteger(frame.cells_index) && frame.cells_index >= 0 ? summaries[frame.cells_index] : undefined;
    const read = summary?.frame;
    if (summary === undefined || read === undefined || seen.has(frame.cells_index) ||
        read.pair !== pair.pair || read.animation !== frame.animation || read.index !== frame.index || read.time !== frame.time || read.px !== frame.px || read.cell !== frame.cell ||
        JSON.stringify(read.box) !== JSON.stringify(frame.box) || summary.cellsLength !== frame.px) {
      bad(at, 'requires one matching pair-frame with cells.length === gapOpen px; unavailable is not zero');
      continue;
    }
    seen.add(frame.cells_index);
    if (!summary.cellsValid) {
      bad(at, 'requires finite world centres, setup names and figure/background/other classes');
    }
    const classes = summary.classes;
    // Every cell in the sidecar frame was checked and tallied during the streamed
    // scan before its cell array was replaced by an on-demand slice reader, so
    // peak string length and retained heap stay bounded by a single frame.
    if (!frame.classes || !Object.values(frame.classes).every(n => Number.isSafeInteger(n) && n >= 0) ||
        frame.classes.figure + frame.classes.background + frame.classes.other !== frame.px ||
        frame.classes.figure !== classes.figure || frame.classes.background !== classes.background || frame.classes.other !== classes.other) {
      bad(at, `inline figure/background/other counts ${JSON.stringify(frame.classes)} must sum to gapOpen px ${frame.px} and match sidecar ${JSON.stringify(classes)}`);
    }
  }
  if (seen.size !== summaries.length) {
    bad(path, `has ${summaries.length} frame(s); inline rows reference ${seen.size} distinct frame(s)`);
  }
  // Every cell and its pair/frame identity was checked above after the digest matched.
  return {
    spec: 'rig-parts-seam-cells/1',
    frames: summaries.map(s => s.frame),
  };
}

/** Publish check.json and its cell evidence together, restoring previous bytes on refusal. */
export function publishMotionSeamCells(dir: string, required: MotionSeamRequired | undefined, evidence: MotionCellSidecar, publish: () => void, onChunk?: (chunk: string, index: number) => void): void {
  const path = join(dir, MOTION_CELLS_FILE), check = join(dir, 'check.json');
  const previous = existsSync(path) ? readFileSync(path) : null;
  const previousCheck = existsSync(check) ? readFileSync(check) : null;
  try {
    if (required?.cells !== undefined) {
      writeMotionSeamCellSidecar(path, evidence, onChunk);
      readMotionSeamCellSidecar(dir, required);
    }
    publish();
    if (required?.cells === undefined) rmSync(path, { force: true });
  } catch (error) {
    if (previous === null) rmSync(path, { force: true });
    else writeFileSync(path, previous);
    if (previousCheck === null) rmSync(check, { force: true });
    else writeFileSync(check, previousCheck);
    throw error;
  }
}

/** Issue #941: the console line for the required block. */
export function motionSeamRequiredLine(r: MotionSeamRequired): string {
  const frames = r.pairs.reduce((n, p) => n + p.frames, 0);
  const classes = (['body-root', 'internal-joint', 'explicit'] as const).map((c) => `${r.pairs.filter((p) => p.class === c).length} ${c}`).join(', ');
  return `${MOTION_SEAM_LINE} required: ${r.status} — ${r.pairs.length} declared pair(s) (${classes}), ${frames} pair-frame(s) read, every frame of every animation: ${r.failed === 0 ? '0 background px on every frame' : `${r.failed} refusal(s)`}, bar 0 px (rigc gapOpen, no floor; seam_over_motion.required: true)`;
}

/** A frame's opening of one kind over the floor ({@link MOTION_SEAM_FLOOR}): more cells than its box, in cells, is long. */
export function openingOverFloor(hit: { px: number; cell: number; box: readonly [number, number, number, number] }): boolean {
  const long = Math.round(Math.max(hit.box[2] - hit.box[0], hit.box[3] - hit.box[1]) / hit.cell);
  return hit.px > long;
}

/** Frame indices as runs, `[0-6, 8, 13]`: the form rigc prints a frame list in. */
export function frameRuns(frames: readonly number[]): string {
  const runs: string[] = [];
  for (let i = 0; i < frames.length; ) {
    let j = i;
    while (j + 1 < frames.length && frames[j + 1] === frames[j] + 1) j++;
    runs.push(i === j ? String(frames[i]) : `${frames[i]}-${frames[j]}`);
    i = j + 1;
  }
  return `[${runs.join(', ')}]`;
}

/** One raw opening in rigc cells; actual raw frame time is read separately for coverage. */
export interface MotionSeamHit {
  index: number;
  px: number;
  cell: number;
  box: [number, number, number, number];
}

/** Per-frame body-root metric, using only stock partition counts. */
export interface MotionRootCells {
  index: number;
  gap: number;
  gapOpen: number;
  gapCovered: number;
  ghostA: number;
  ghostB: number;
  under: 'a' | 'b' | null;
  underGhost: number;
  overGhost: number;
  counted: number;
  /** Original raw-kind box floor, never the narrowed partition box. */
  floor?: number;
  floor_box?: MotionSeamHit['box'];
}

export interface MotionSeamWorldKind {
  max_px: number;
  worst: MotionSeamHit | null;
}
/** Raw gap and ghost readings, including cells under the warning floor. */
export interface MotionSeamWorldRow {
  pair: string;
  animation: string;
  status: 'read' | 'skip';
  drawn: number;
  banded: number;
  gap: MotionSeamWorldKind;
  ghost: MotionSeamWorldKind;
}
export interface MotionSeamWorld {
  wind: [number, number];
  gravity: [number, number];
  status: 'REPORTED' | 'SKIP';
  reason?: string;
  /** Complete rigc render directory, relative to check.json; absent when not rendered. */
  dir?: string;
  rows: MotionSeamWorldRow[];
}
export interface MotionSeamWorlds {
  default: MotionSeamWorld;
  still: MotionSeamWorld;
}

/**
 * Issue #1406: stream `seam-cells.json` (`rig-parts-seam-cells/1`) frame by frame so peak
 * JS string length is a single frame while emitting the exact bytes `serializeCheckRows` writes.
 */
export function streamMotionSeamCellSidecar(evidence: MotionCellSidecar, sink: (chunk: string) => void): void {
  if (evidence.frames.length === 0) {
    sink(`{\n "spec": ${JSON.stringify(evidence.spec)},\n "frames": [`);
    sink(']\n}\n');
    return;
  }
  sink(`{\n "spec": ${JSON.stringify(evidence.spec)},\n "frames": [\n`);
  for (let i = 0; i < evidence.frames.length; i++) {
    const suffix = i + 1 < evidence.frames.length ? ',\n' : '\n';
    sink(`  ${JSON.stringify(evidence.frames[i], null, 1).replaceAll('\n', '\n  ')}${suffix}`);
  }
  sink(' ]\n}\n');
}

/** Compute the SHA-256 of the streamed `seam-cells.json` chunks without building a whole-document string. */
export function hashMotionSeamCellSidecar(evidence: MotionCellSidecar): string {
  const hash = createHash('sha256');
  streamMotionSeamCellSidecar(evidence, (chunk) => { hash.update(chunk); });
  return hash.digest('hex');
}

/** Write `seam-cells.json` chunk by chunk through one file descriptor; `onChunk` supports mid-stream failure controls. */
export function writeMotionSeamCellSidecar(path: string, evidence: MotionCellSidecar, onChunk?: (chunk: string, index: number) => void): void {
  const fd = openSync(path, 'w');
  let index = 0;
  try {
    streamMotionSeamCellSidecar(evidence, (chunk) => {
      writeSync(fd, chunk);
      onChunk?.(chunk, index++);
    });
  } finally {
    closeSync(fd);
  }
}

interface StreamedSidecarFrameSummary {
  frame: MotionCellFrame;
  cellsLength: number | null;
  cellsValid: boolean;
  classes: { figure: number; background: number; other: number };
}

function summarizeStreamedFrame(path: string, parsed: Record<string, unknown>, startOffset: number, endOffset: number): StreamedSidecarFrameSummary {
  const cells = Array.isArray(parsed.cells) ? parsed.cells : null;
  let cellsValid = cells !== null;
  const classes = { figure: 0, background: 0, other: 0 };
  if (cells !== null) {
    for (const cell of cells) {
      if (!isRecord(cell) || typeof cell.x !== 'number' || !Number.isFinite(cell.x) || typeof cell.y !== 'number' || !Number.isFinite(cell.y) ||
          !(cell.setupTop === null || typeof cell.setupTop === 'string' && cell.setupTop.length > 0) ||
          !(cell.setupUnder === null || typeof cell.setupUnder === 'string' && cell.setupUnder.length > 0) ||
          !['figure', 'background', 'other'].includes(String(cell.class))) cellsValid = false;
      else classes[cell.class as MotionOpenCell['class']]++;
    }
  }
  const frame = { ...parsed } as unknown as MotionCellFrame;
  Object.defineProperty(frame, 'cells', {
    enumerable: true,
    configurable: true,
    get(): MotionOpenCell[] {
      const slice = Buffer.allocUnsafe(endOffset - startOffset);
      const fd = openSync(path, 'r');
      try { readSync(fd, slice, 0, slice.length, startOffset); }
      finally { closeSync(fd); }
      const loaded = (JSON.parse(slice.toString('utf8')) as { cells: MotionOpenCell[] }).cells;
      Object.defineProperty(frame, 'cells', { value: loaded, enumerable: true, configurable: true, writable: true });
      return loaded;
    },
  });
  return { frame, cellsLength: cells === null ? null : cells.length, cellsValid, classes };
}

/**
 * Single-pass streamed reader for `seam-cells.json`: hashes raw byte chunks without allocating
 * a whole-file string or buffer, verifies the canonical streamed frame layout, and summarizes
 * each frame's cells one frame at a time.
 */
function scanMotionSeamCellSidecarFile(path: string, expectedSha256: string, bad: (object: string, detail: string) => never, chunkBytes = 8 * 1024 * 1024): StreamedSidecarFrameSummary[] {
  let fd: number;
  try { fd = openSync(path, 'r'); }
  catch { return bad(path, 'referenced cell sidecar is missing or unreadable; unavailable is not zero'); }
  const hash = createHash('sha256');
  const step = Math.max(1, Math.floor(chunkBytes));
  const buf = Buffer.allocUnsafe(step);
  let totalBytes = 0;
  let state: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 = 0;
  let failure: 'json' | 'layout' | null = null;
  let carry: Buffer = Buffer.alloc(0);
  let carryStartOffset = 0;
  let frameChunks: Buffer[] = [];
  let frameStartOffset = 0;
  let frameBytes = 0;
  const summaries: StreamedSidecarFrameSummary[] = [];
  try {
    for (;;) {
      let n: number;
      try { n = readSync(fd, buf, 0, buf.length, totalBytes); }
      catch { return bad(path, 'referenced cell sidecar is missing or unreadable; unavailable is not zero'); }
      if (n === 0) break;
      const raw = buf.subarray(0, n);
      hash.update(raw);
      const rawStartOffset = totalBytes;
      totalBytes += n;
      if (failure !== null) continue;
      const chunk = carry.length === 0 ? raw : Buffer.concat([carry, raw]);
      const chunkBaseOffset = carry.length === 0 ? rawStartOffset : carryStartOffset;
      let lineStart = 0;
      while (lineStart < chunk.length && failure === null) {
        if (state === 4) {
          const runStart = lineStart;
          let closedFrame = false;
          while (lineStart < chunk.length) {
            const nl = chunk.indexOf(0x0a, lineStart);
            if (nl === -1) break;
            if (nl - lineStart >= 3 && chunk[lineStart] === 0x20 && chunk[lineStart + 1] === 0x20 && chunk[lineStart + 2] === 0x20) {
              if (frameBytes + (nl + 1 - runStart) > 0x7fff_ff00) { failure = 'layout'; closedFrame = true; break; }
              lineStart = nl + 1;
              continue;
            }
            if (lineStart > runStart) {
              const piece = Buffer.from(chunk.subarray(runStart, lineStart));
              frameChunks.push(piece);
              frameBytes += piece.length;
            }
            const closeLine = chunk.subarray(lineStart, nl).toString('utf8');
            const closeLineFileOffset = chunkBaseOffset + lineStart;
            lineStart = nl + 1;
            if (closeLine !== '  },' && closeLine !== '  }') { failure = 'layout'; closedFrame = true; break; }
            frameChunks.push(Buffer.from('  }'));
            const frameEndOffset = closeLineFileOffset + 3;
            const frameText = Buffer.concat(frameChunks).toString('utf8');
            frameChunks = [];
            frameBytes = 0;
            let parsed: unknown;
            try { parsed = JSON.parse(frameText) as unknown; }
            catch { failure = 'json'; closedFrame = true; break; }
            if (!isRecord(parsed) || `  ${JSON.stringify(parsed, null, 1).replaceAll('\n', '\n  ')}` !== frameText) {
              failure = 'layout';
              closedFrame = true;
              break;
            }
            summaries.push(summarizeStreamedFrame(path, parsed, frameStartOffset, frameEndOffset));
            state = closeLine === '  },' ? 3 : 5;
            closedFrame = true;
            break;
          }
          if (!closedFrame) {
            if (lineStart > runStart) {
              const piece = Buffer.from(chunk.subarray(runStart, lineStart));
              frameChunks.push(piece);
              frameBytes += piece.length;
              if (frameBytes > 0x7fff_ff00) failure = 'layout';
            }
            break;
          }
        } else {
          const nl = chunk.indexOf(0x0a, lineStart);
          if (nl === -1) break;
          const lineFileOffset = chunkBaseOffset + lineStart;
          const line = chunk.subarray(lineStart, nl).toString('utf8');
          lineStart = nl + 1;
          if (state === 0) {
            if (line === '{') state = 1;
            else failure = 'layout';
          } else if (state === 1) {
            if (line === ' "spec": "rig-parts-seam-cells/1",') state = 2;
            else failure = 'layout';
          } else if (state === 2) {
            if (line === ' "frames": []') state = 6;
            else if (line === ' "frames": [') state = 3;
            else failure = 'layout';
          } else if (state === 3) {
            if (line === '  {') {
              frameChunks = [Buffer.from('  {\n')];
              frameBytes = 4;
              frameStartOffset = lineFileOffset;
              state = 4;
            } else failure = 'layout';
          } else if (state === 5) {
            if (line === ' ]') state = 6;
            else failure = 'layout';
          } else if (state === 6) {
            if (line === '}') state = 7;
            else failure = 'layout';
          } else {
            failure = 'layout';
          }
        }
      }
      if (failure === null) {
        if (lineStart < chunk.length) {
          carry = Buffer.from(chunk.subarray(lineStart));
          carryStartOffset = chunkBaseOffset + lineStart;
          if (carry.length > 4 * 1024 * 1024) failure = 'layout';
        } else {
          carry = Buffer.alloc(0);
          carryStartOffset = totalBytes;
        }
      }
    }
  } finally {
    closeSync(fd);
  }
  const digest = hash.digest('hex');
  if (digest !== expectedSha256) bad(path, `SHA-256 is ${digest}; required ${expectedSha256}`);
  if (failure !== null || state !== 7 || carry.length !== 0) {
    if (totalBytes <= 4 * 1024 * 1024) {
      let value: unknown;
      try { value = JSON.parse(readFileSync(path, 'utf8')) as unknown; }
      catch { return bad(path, 'requires a JSON rig-parts-seam-cells/1 document'); }
      if (!isRecord(value) || value.spec !== 'rig-parts-seam-cells/1' || !Array.isArray(value.frames)) {
        return bad(path, 'requires rig-parts-seam-cells/1 frames');
      }
      return bad(path, 'requires canonical rig-parts-seam-cells/1 streamed frame layout');
    }
    if (failure === 'json') return bad(path, 'requires a JSON rig-parts-seam-cells/1 document');
    return bad(path, 'requires canonical rig-parts-seam-cells/1 streamed frame layout');
  }
  return summaries;
}
