import { pyRound } from './round.ts';

/** Reading 2's line: the candidate within this many rig px of the lattice over the idle. */
export const IDLE_BOUND_PX = 1;

/** Reading 4's line: the candidate's worst bend sample at most this share above the lattice's. */
export const BEND_WORST_SHARE = 0.1;

/** The author's flag that takes reading 5 off the gate: a candidate holding the four motion readings is drafted whatever its triangles. */
export const MORE_TRIANGLES_FLAG = '--more-triangles';

/** The five readings, in the order the gate reads them. */
export const READINGS = ['bars', 'idle', 'bend inverted', 'bend worst', 'triangles'] as const;
export type Reading = (typeof READINGS)[number];

/** A bend reading: the worst sample against the dense reference, rig px, and the inverted triangles summed over both poses. */
export interface BendFigure {
  worst: number;
  inverted: number;
}

export interface PartReadings {
  /** Every `check` problem laid on the part by {@link partsNamed}: empty when every bar reading it passed. Null when not read. */
  bars: string[] | null;
  /** The candidate's worst idle sample against the lattice, rig px; a string says why it was not measured. */
  idle: number | string;
  /** Null when the part's segments name no chain link (an empty bend set); a string says why it was not measured. */
  bend: { links: string[]; lattice: BendFigure; candidate: BendFigure } | string | null;
  /** Reading 5 (HQ's ruling on #295): the two meshes' triangle counts; a string says why they were not read. */
  triangles: { lattice: number; candidate: number } | string;
}

export interface GateLine {
  reading: Reading;
  pass: boolean;
  text: string;
  /**
   * How far the reading sits from its line: the value read, the line, and `percent` = 100 · (line − value) / line —
   * positive inside the line, negative past it; null when the line is 0. Null for a reading with no number (bars, an
   * empty bend set, a reading not measured).
   */
  margin: { value: number; line: number; percent: number | null } | null;
}

const fx = (v: number): string => String(pyRound(v, 3));

/** A reading's margin to its line ({@link GateLine.margin}), 6 decimals. */
export function marginTo(value: number, line: number): { value: number; line: number; percent: number | null } {
  return { value: pyRound(value, 6), line: pyRound(line, 6), percent: line === 0 ? null : pyRound((100 * (line - value)) / line, 6) };
}

/** The five readings against their lines; `pass` only when every line passes. A reading that was not measured fails: missing is not a pass. */
export function gateVerdict(r: PartReadings, moreTriangles = false): { pass: boolean; lines: GateLine[] } {
  const lines: GateLine[] = [];
  if (r.bars === null) lines.push({ reading: 'bars', pass: false, text: 'not read: the drafted rig was not checked', margin: null });
  else lines.push({ reading: 'bars', pass: r.bars.length === 0, text: r.bars.length === 0 ? 'every check bar reading the part passed' : `${r.bars.length} check problem(s) name the part: ${r.bars.join('; ')}`, margin: null });
  if (typeof r.idle === 'number' && !Number.isFinite(r.idle)) lines.push({ reading: 'idle', pass: false, text: `not measured: idle distance is ${r.idle}; requires a finite reading`, margin: null });
  else if (typeof r.idle === 'string') lines.push({ reading: 'idle', pass: false, text: `not measured: ${r.idle}`, margin: null });
  else lines.push({ reading: 'idle', pass: r.idle <= IDLE_BOUND_PX, text: `${fx(r.idle)} rig px from the lattice over the idle; at most ${IDLE_BOUND_PX} is required`, margin: marginTo(r.idle, IDLE_BOUND_PX) });
  if (r.bend === null) {
    const none = 'the part\'s segments name no chain link, so its bend set is empty and there is nothing to read';
    lines.push({ reading: 'bend inverted', pass: true, text: none, margin: null });
    lines.push({ reading: 'bend worst', pass: true, text: none, margin: null });
  } else if (typeof r.bend === 'string') {
    lines.push({ reading: 'bend inverted', pass: false, text: `not measured: ${r.bend}`, margin: null });
    lines.push({ reading: 'bend worst', pass: false, text: `not measured: ${r.bend}`, margin: null });
  } else {
    const { lattice: l, candidate: c } = r.bend;
    if (![c.inverted, l.inverted].every(Number.isFinite)) lines.push({ reading: 'bend inverted', pass: false, text: `not measured: candidate ${c.inverted}, lattice ${l.inverted}; requires finite inversion counts`, margin: null });
    else lines.push({ reading: 'bend inverted', pass: c.inverted <= l.inverted, text: `${c.inverted} inverted triangle(s) at the bend set against the lattice's ${l.inverted}; no more than the lattice's is required`, margin: marginTo(c.inverted, l.inverted) });
    const line = l.worst * (1 + BEND_WORST_SHARE);
    if (![c.worst, l.worst, line].every(Number.isFinite)) lines.push({ reading: 'bend worst', pass: false, text: `not measured: candidate ${c.worst}, lattice ${l.worst}, limit ${line}; requires finite distances`, margin: null });
    else {
      const share = l.worst > 0 ? ` (${c.worst >= l.worst ? '+' : ''}${fx((100 * (c.worst - l.worst)) / l.worst)} %)` : '';
      lines.push({ reading: 'bend worst', pass: c.worst <= line, text: `worst sample ${fx(c.worst)} rig px from the dense reference at the bend set against the lattice's ${fx(l.worst)}${share}; at most ${fx(line)} (the lattice's + ${BEND_WORST_SHARE * 100} %) is required`, margin: marginTo(c.worst, line) });
    }
  }
  if (typeof r.triangles === 'string') lines.push({ reading: 'triangles', pass: false, text: `not read: ${r.triangles}`, margin: null });
  else if (![r.triangles.candidate, r.triangles.lattice].every(Number.isFinite)) lines.push({ reading: 'triangles', pass: false, text: `not read: candidate ${r.triangles.candidate}, lattice ${r.triangles.lattice}; requires finite triangle counts`, margin: null });
  else if (moreTriangles) {
    const d = r.triangles.candidate - r.triangles.lattice;
    lines.push({ reading: 'triangles', pass: true, text: `${r.triangles.candidate} triangle(s) against the lattice's ${r.triangles.lattice} (${d >= 0 ? '+' : ''}${d}); not a line under ${MORE_TRIANGLES_FLAG}, which accepts a candidate holding the four motion readings whatever its triangles`, margin: marginTo(r.triangles.candidate, r.triangles.lattice) });
  } else lines.push({ reading: 'triangles', pass: r.triangles.candidate <= r.triangles.lattice, text: `${r.triangles.candidate} triangle(s) against the lattice's ${r.triangles.lattice}; no more than the lattice's is required (${MORE_TRIANGLES_FLAG} lifts this line)`, margin: marginTo(r.triangles.candidate, r.triangles.lattice) });
  return { pass: lines.every((x) => x.pass), lines };
}
