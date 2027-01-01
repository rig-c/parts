import { type Point } from './config.ts';
import { PartsError } from './errors.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { type PartRecord } from './parts.ts';
import { connectedComponents } from './raster/components.ts';
import { type Mask, newMask, type Raster } from './raster/types.ts';
import { pyFixed, pyInt, pyRound } from './pyfmt.ts';
import type { PartSet } from './propose.ts';

/** The tags whose parts make the eye bones, the blink's `eyes` group. Nothing else does: irides and lashes ride those bones as regions, or `head` on a side with none. */
export const EYE_GROUP_TAGS: readonly string[] = ['eyewhite-r', 'eyewhite-l'];
/** The tags whose parts make the brow bones, the blink's `brows` group. */
export const BROW_GROUP_TAGS: readonly string[] = ['eyebrow-r', 'eyebrow-l'];

/**
 * How a drafted lattice's spacing (`meshes.<part>.grid`) is chosen (issue #265):
 *
 * - `figure`, the default: one spacing for the figure, `round(H / FIGURE_GRID_DIVISOR)` rig px, H the height of the
 *   union of every part's box in parts.json ({@link figureGrid}); a part whose own spacing (the `part` rule) is
 *   already coarser keeps its own. `r` is the `part` rule's either way, so the weights a vertex would take at a point
 *   do not move, only where the vertices are.
 * - `part`: the reference implementation's rule, a tenth of the part's own short side, clamped to 5..36. The
 *   oracle examples (`reference-demo`, `reference-sample`) are proposed under it, because their `proposal.json` holds
 *   this proposer to the reference's.
 */
export type GridRule = 'figure' | 'part';
export const GRID_RULES: readonly GridRule[] = ['figure', 'part'];
export const DEFAULT_GRID_RULE: GridRule = 'figure';

/**
 * The divisor of the figure's spacing: Stage A of issue #265 (docs/evidence/density-survey.md) built every lattice
 * of demo, scarf and the public trailer at round(H / c) for c in {26, 37, 52}; 37 is the coarsest at which every
 * `check` bar passed on all three (c 26 failed scarf's TIP_OVER_ROOT). Calibrated on those three figures only, all
 * of similar size (H 1106, 1108 and 1185 rig px).
 */
export const FIGURE_GRID_DIVISOR = 37;

/** The largest idle displacement Stage A measured at {@link FIGURE_GRID_DIVISOR} against each example's finer lattice, rig px (the trailer's hairpin), which no `check` bar reads. */
export const FIGURE_GRID_IDLE_PX = 1.427;

/** The figure's spacing: the union of every part's box in parts.json, its height H, and round(H / {@link FIGURE_GRID_DIVISOR}). */
export function figureGrid(recs: readonly PartRecord[]): { top: number; bottom: number; height: number; grid: number } {
  const top = Math.min(...recs.map((r) => r.y));
  const bottom = Math.max(...recs.map((r) => r.y + r.h));
  const height = bottom - top;
  return { top, bottom, height, grid: pyInt(pyRound(height / FIGURE_GRID_DIVISOR)) };
}

/** The `part` rule's spacing and the weight falloff `r` both rules draft (the reference's). */
export function partGrid(p: { w: number; h: number }): [number, number] {
  const g = pyInt(Math.min(36, Math.max(5, pyRound(Math.min(p.w, p.h) / 10))));
  return [g, Math.max(3, pyInt(pyRound(g * 0.42)))];
}

export function splitFrom(from: string): [string, string] {
  const i = from.indexOf(':');
  return [from.slice(0, i), from.slice(i + 1)];
}

// ---------------------------------------------------------------------------
// mask measurements, in numpy's slicing semantics
// ---------------------------------------------------------------------------

/** Python's `a[start:stop]` bounds over a length, negative indices included. */
export function pySlice(start: number, stop: number, len: number): [number, number] {
  const norm = (i: number): number => (i < 0 ? Math.max(0, len + i) : Math.min(i, len));
  const s = norm(start);
  const e = norm(stop);
  return [s, Math.max(s, e)];
}

/** Columns (sorted) holding a set pixel in rows `mask[r0:r1]`. */
export function colsAny(m: Mask, r0: number, r1: number): number[] {
  const [a, b] = pySlice(r0, r1, m.height);
  const hit = new Uint8Array(m.width);
  for (let y = a; y < b; y++) for (let x = 0; x < m.width; x++) if (m.data[y * m.width + x]) hit[x] = 1;
  const out: number[] = [];
  for (let x = 0; x < m.width; x++) if (hit[x]) out.push(x);
  return out;
}

/** Rows (sorted) holding a set pixel. */
export function rowsAny(m: Mask): number[] {
  const out: number[] = [];
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      if (m.data[y * m.width + x]) {
        out.push(y);
        break;
      }
    }
  }
  return out;
}

export function sideOf(xs: number[], side: 'r' | 'l', axis: number): number[] {
  return side === 'r' ? xs.filter((x) => x < axis) : xs.filter((x) => x >= axis);
}

/**
 * The x of the mask in a horizontal band at y (`half` rows each way): the
 * column-count centroid, or `frac` of the way between the band's edges. `null`
 * when the band is empty — the reference's `None`.
 */
export function bandX(m: Mask, y: number, opts: { half?: number; frac?: number; side?: 'r' | 'l'; axis?: number } = {}): number | null {
  const half = opts.half ?? 12;
  const y0 = Math.max(0, pyInt(y - half));
  const y1 = pyInt(y + half);
  const [a, b] = pySlice(y0, y1, m.height);
  const counts = new Float64Array(m.width);
  for (let yy = a; yy < b; yy++) for (let x = 0; x < m.width; x++) counts[x] += m.data[yy * m.width + x];
  let xs: number[] = [];
  for (let x = 0; x < m.width; x++) if (counts[x] > 0) xs.push(x);
  if (opts.side !== undefined) xs = sideOf(xs, opts.side, opts.axis as number);
  if (xs.length === 0) return null;
  if (opts.frac === undefined) {
    let num = 0;
    let den = 0;
    for (const x of xs) {
      num += x * counts[x];
      den += counts[x];
    }
    return num / den;
  }
  return xs[0] + opts.frac * (xs[xs.length - 1] - xs[0]);
}

/** Python's `v or fallback` on a float that may be `None`: 0.0 is falsy there, and so it is here. */
export function or(v: number | null, fallback: number): number {
  return v === null || v === 0 ? fallback : v;
}

export function center(p: PartRecord): [number, number] {
  return [p.x + p.w / 2, p.y + p.h / 2];
}

export function rnd(p: readonly [number, number]): Point {
  return [pyRound(p[0]), pyRound(p[1])];
}

export function isOn(m: Mask, x: number, y: number): boolean {
  const xi = pyInt(x);
  const yi = pyInt(y);
  return yi >= 0 && yi < m.height && xi >= 0 && xi < m.width && m.data[yi * m.width + xi] === 1;
}

export function union(a: Mask, b: Mask): Mask {
  const out = newMask(a.width, a.height);
  for (let i = 0; i < out.data.length; i++) out.data[i] = a.data[i] | b.data[i];
  return out;
}

// ---------------------------------------------------------------------------
// the torso, read off the figure
// ---------------------------------------------------------------------------

/**
 * The hip may not sit above this fraction of the figure's height, measured
 * from its top. Below it the proposer takes `bottomwear`'s top edge as the
 * waist; above it that edge is the collar of a long robe and the waist is read
 * off the silhouette. `lint` holds any config to the same line. The published
 * examples' hips sit at 0.436 (`demo`) and 0.342 (`sample`) of their figures;
 * a figure four heads tall has its whole head in the top quarter.
 */
export const HIP_MIN_FRACTION = 0.25;

/** A row is a waist when the torso there is at most this fraction of the shoulders' width (the examples' torsos narrow to 0.648 of their shoulders in `demo` and 0.710 in `sample`). */
export const WAIST_MAX_OF_SHOULDERS = 0.8;

/**
 * A `topwear` part hangs below the hip when its box reaches this many face
 * heights below the hip's y: above it, the topwear rule reads a bodice that
 * stops at the waist and drafts no robe chains (the reference's line). Issue
 * #402 reads the same line for a skirt held inside `topwear` (a dress), so
 * the two rules cannot disagree about which topwear hangs.
 */
export const TOPWEAR_HANGS_FACE_HEIGHTS = 0.25;

/**
 * Issue #402: the note naming a `topwear` part shaped like a skirt — its box
 * hanging {@link TOPWEAR_HANGS_FACE_HEIGHTS} face heights past the hip, and
 * its art wider across its last 24 rows than in the 24-row band at the hip
 * (the band the robe rule reads) — or null when it is not. The cloth recipe
 * finds a skirt by the `bottomwear` tag alone, and the shape cannot tell a
 * dress from an outer robe over a skirt, so the proposer drafts nothing on
 * the strength of it: the note names the part, its art's rows below the hip
 * and the field, `cloth.bottomwear.part`, by which the author declares it.
 */
export function skirtInsideNote(p: PartRecord, mask: Mask, hipY: number, fh: number): string | null {
  const bot = p.y + p.h;
  const line = hipY + TOPWEAR_HANGS_FACE_HEIGHTS * fh;
  if (bot < line) return null;
  const span = (xs: number[]): number => (xs.length === 0 ? 0 : xs[xs.length - 1] - xs[0] + 1);
  const atHip = span(colsAny(mask, pyInt(hipY) - 12, pyInt(hipY) + 12));
  const atBottom = span(colsAny(mask, bot - 24, bot));
  if (!(atBottom > atHip)) return null;
  const hipRow = pyRound(hipY);
  let last = bot - 1;
  while (last > p.y && colsAny(mask, last, last + 1).length === 0) last--;
  return (
    `${p.name} (${p.from}): shaped like a skirt — its art's rows ${hipRow + 1} to ${last} lie below hip (y ${hipRow}), past hip + ${TOPWEAR_HANGS_FACE_HEIGHTS} face heights (y ${pyFixed(line, 1)}), and it is wider across its last 24 rows (${atBottom} px) than in the 24-row band at the hip (${atHip} px); ` +
    `the cloth recipe finds a skirt by the bottomwear tag alone, so it drafted no skirt trees on ${p.name}, and the topwear rule drafts it instead. If See-through returned the skirt inside it (a dress), declare config.cloth.bottomwear.part: "${p.name}", and the bottomwear recipe's trees hang from hip over its art below the hip`
  );
}

/**
 * One handwear blob is clasped hands, not two sleeves, when it is at most this
 * fraction of the shoulders' width: two sleeves that hang from the shoulders
 * are at least as wide as them (the examples' one-blob sleeves are 1.506 and
 * 1.580 shoulder widths).
 */
export const CLASPED_MAX_OF_SHOULDERS = 0.5;

/** ... and when its centre is within this fraction of the shoulders' width of the eye axis. */
export const CLASPED_AXIS_OF_SHOULDERS = 0.25;

/**
 * The tags whose layers make the torso's silhouette: the body without hair,
 * hands, head parts, tail, wings or held objects — the layers whose width at
 * a row is the body's width there.
 */
export const TORSO_TAGS = ['neck', 'neckwear', 'topwear', 'bottomwear', 'legwear', 'footwear'] as const;

/** The first and last rows holding any part's pixel. */
export function figureExtent(P: PartSet): { top: number; bot: number } {
  // The layers' figure: a patch adds none of its own, so adding one moves no bone.
  let fig = newMask(P.W, P.H);
  for (const p of P.layered()) fig = union(fig, P.alpha(p));
  const ys = rowsAny(fig);
  return { top: ys[0], bot: ys[ys.length - 1] };
}

/** Merge each torso part's first and last set pixels per row (-1 on an empty row). */
export function torsoRows(P: PartSet): { lo: Int32Array; hi: Int32Array } {
  const lo = new Int32Array(P.H).fill(-1);
  const hi = new Int32Array(P.H).fill(-1);
  for (const p of P.layered()) {
    if (!(TORSO_TAGS as readonly string[]).includes(splitFrom(p.from)[1])) continue;
    const { data } = P.alpha(p);
    const end = p.x + p.w;
    for (let y = p.y; y < p.y + p.h; y++) {
      const row = y * P.W;
      let first = p.x;
      while (first < end && !data[row + first]) first++;
      if (first >= end) continue;
      let last = end - 1;
      while (last > first && !data[row + last]) last--;
      if (lo[y] < 0 || first < lo[y]) lo[y] = first;
      if (last > hi[y]) hi[y] = last;
    }
  }
  return { lo, hi };
}

interface TorsoRow {
  y: number;
  width: number;
  cx: number;
}

function rowAt(t: { lo: Int32Array; hi: Int32Array }, y: number): TorsoRow | null {
  return t.lo[y] < 0 ? null : { y, width: t.hi[y] - t.lo[y] + 1, cx: (t.lo[y] + t.hi[y]) / 2 };
}

/** The widest torso row within one face height below the neck (the first, on a tie): the shoulder line. */
export function shoulderOf(t: { lo: Int32Array; hi: Int32Array }, neckY: number, fh: number): TorsoRow | null {
  let best: TorsoRow | null = null;
  for (let y = Math.max(0, Math.ceil(neckY)); y <= Math.min(t.lo.length - 1, Math.floor(neckY + fh)); y++) {
    const r = rowAt(t, y);
    if (r !== null && (best === null || r.width > best.width)) best = r;
  }
  return best;
}

/**
 * The narrowest torso row from the shoulder line down to `bandEnd` (the
 * figure's middle: below it legs are narrower than any waist — the sample's
 * legs are 89 px wide at y 1046, its waist 125 px at y 435), when it is a waist at all.
 */
export function waistOf(t: { lo: Int32Array; hi: Int32Array }, shoulders: TorsoRow, bandEnd: number): TorsoRow | null {
  let best: TorsoRow | null = null;
  for (let y = shoulders.y; y <= Math.min(t.lo.length - 1, Math.floor(bandEnd)); y++) {
    const r = rowAt(t, y);
    if (r !== null && (best === null || r.width < best.width)) best = r;
  }
  return best !== null && best.width <= WAIST_MAX_OF_SHOULDERS * shoulders.width ? best : null;
}

/**
 * The note saying the handwear is clasped hands, or `null` when it is not:
 * every handwear part together is ONE connected component over 500 px (the
 * floor the sleeve rule applies to a part), at most
 * `CLASPED_MAX_OF_SHOULDERS` of the shoulder width wide, centred within
 * `CLASPED_AXIS_OF_SHOULDERS` of it of the eye axis. No shoulder line
 * measured -> `null`, and the sleeve rule runs as before.
 */
export function claspedOf(P: PartSet, hw: readonly PartRecord[], shoulders: TorsoRow | null, axis: number): string | null {
  if (shoulders === null) return null;
  let mask = newMask(P.W, P.H);
  for (const p of hw) mask = union(mask, P.alpha(p));
  const cc = connectedComponents(mask, 8);
  const blobs = cc.stats.slice(1).filter((st) => st.area > 500);
  if (blobs.length !== 1) return null;
  const b = blobs[0];
  const cx = b.left + b.width / 2;
  if (b.width > CLASPED_MAX_OF_SHOULDERS * shoulders.width || Math.abs(cx - axis) > CLASPED_AXIS_OF_SHOULDERS * shoulders.width) return null;
  return (
    `handwear is one blob (${hw.map((p) => p.name).join(', ')}) ${b.width}x${b.height} px centred at x=${pyFixed(cx, 0)}: ` +
    `at most ${CLASPED_MAX_OF_SHOULDERS} of the shoulder width (${shoulders.width} px at y=${shoulders.y}) and within ${CLASPED_AXIS_OF_SHOULDERS} of it of the eye axis x=${pyFixed(axis, 0)}, ` +
    'so clasped hands: a region on hip, no sleeve chains (sleeves painted inside another layer move with it)'
  );
}

/** The region role of each tag that has one. Brows are overridden by position below. */
export const TAG_REGION: Readonly<Record<string, string>> = {
  face: 'head',
  'ears-r': 'head',
  'ears-l': 'head',
  mouth: 'mouth',
  nose: 'head',
  'irides-r': 'eye_r',
  'irides-l': 'eye_l',
  'eyelash-r': 'eye_r',
  'eyelash-l': 'eye_l',
  'eyewhite-r': 'eye_r',
  'eyewhite-l': 'eye_l',
  'eyebrow-r': 'brow_r',
  'eyebrow-l': 'brow_l',
  footwear: 'root',
};

/**
 * A hanging strand: a connected sub-shape (8-connected) of an accessory's mask,
 * searched below the part's body — in its pendant rows, the run of rows at the
 * bottom narrower than {@link PENDANT_NARROW} of the widest row — or over the
 * whole part when the part is all pendant. It is a strand when it is at least
 * {@link STRAND_ASPECT} times as tall as it is wide, at least
 * {@link STRAND_SHARE} of the part's height, and at least
 * {@link PENDANT_MIN_ROWS} rows tall.
 *
 * Measured on the public examples' two accessories (the sub-shapes this
 * definition reads, height/width): `demo` `hairpin` (head:headwear, 133 rows)
 * has two in its pendant rows, 22/41 = 0.54 and 41/46 = 0.89 (the bows' tips,
 * the second carrying the star dangle); `demo` `earring` (full:earwear, all
 * pendant, 29 rows) has two, 26/25 = 1.04 and 28/26 = 1.08. None reaches 3,
 * so neither proposal changes; `sample` has no headwear or earwear.
 */
export interface Strand {
  /** Column centroid, rig px. */
  x: number;
  /** First and last row, rig px, inclusive. */
  top: number;
  bottom: number;
  /** Bounding-box width, px. */
  width: number;
  /** The strand alone, full canvas. */
  mask: Mask;
}

/** Pendant rows are the rows at the bottom narrower than this share of the widest row — the reference's 35 %. */
export const PENDANT_NARROW = 0.35;
/** A pendant (or strand) shorter than this many rows gets no chain — the reference's tassel floor. */
export const PENDANT_MIN_ROWS = 10;
/** A strand is at least this many times as tall as it is wide. */
export const STRAND_ASPECT = 3;
/** A strand is at least this share of its part's height. */
export const STRAND_SHARE = 0.2;
/** A pendant chain's second link sits this far down it — the reference's tassel. */
export const STRAND_LINK_AT = 0.45;
/** A pendant chain's two link amplitudes, degrees — the reference's tassel, which every strand chain takes. */
export const STRAND_AMPS: readonly [number, number] = [4.0, 7.0];

/** An accessory's opaque pixels per row, and where its pendant rows start (`j`, part rows) and how many there are. */
export function pendantRows(P: PartSet, p: PartRecord): { rows: number[]; j: number; pendH: number } {
  const im = P.images.get(p.name) as Raster;
  const rows: number[] = [];
  for (let y = 0; y < p.h; y++) {
    let n = 0;
    for (let x = 0; x < p.w; x++) n += im.data[(y * p.w + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE ? 1 : 0;
    rows.push(n);
  }
  const wmax = Math.max(...rows);
  // The pendant: the longest run of rows at the bottom whose width is under 35 % of the widest row.
  const narrow = rows.map((n) => n < PENDANT_NARROW * wmax);
  let j = rows.length - 1;
  while (j > 0 && narrow[j - 1] && rows[j - 1] > 0) j--;
  return { rows, j, pendH: rows.length - j };
}

/** The strands of `p` in its rows from `fromRow` down, left to right. See {@link Strand}. */
export function hangingStrands(P: PartSet, p: PartRecord, fromRow: number): Strand[] {
  const im = P.images.get(p.name) as Raster;
  const local = newMask(p.w, p.h);
  for (let y = fromRow; y < p.h; y++) for (let x = 0; x < p.w; x++) local.data[y * p.w + x] = im.data[(y * p.w + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE ? 1 : 0;
  const cc = connectedComponents(local, 8);
  const out: Strand[] = [];
  for (let i = 1; i < cc.count; i++) {
    const st = cc.stats[i];
    if (st.height < STRAND_ASPECT * st.width || st.height < STRAND_SHARE * p.h || st.height < PENDANT_MIN_ROWS) continue;
    const mask = newMask(P.W, P.H);
    for (let y = st.top; y < st.top + st.height; y++) {
      for (let x = st.left; x < st.left + st.width; x++) if (cc.labels[y * p.w + x] === i) mask.data[(p.y + y) * P.W + p.x + x] = 1;
    }
    out.push({ x: p.x + st.cx, top: p.y + st.top, bottom: p.y + st.top + st.height - 1, width: st.width, mask });
  }
  // Stable: two strands at one x keep their scan order.
  return out.sort((a, b) => a.x - b.x);
}

/** The one note a part with strands gets: every strand's figures, and which chain each got or why none. */
export function strandNote(p: PartRecord, strands: readonly Strand[], chained: readonly string[], dropped: readonly Strand[], why: string): string {
  const n = strands.length;
  const at = `x=${strands.map((s) => pyFixed(s.x, 0)).join(',')}, y ${strands.map((s) => `${s.top}-${s.bottom}`).join(',')}, width ${strands.map((s) => s.width).join(',')}`;
  const head = `${p.name} (${p.from}): ${n} hanging strand${n === 1 ? '' : 's'} at ${at}`;
  if (chained.length === 0) return `${head} -- no chain proposed (${why})`;
  const made = `pendulum chain${chained.length === 1 ? '' : 's'} ${chained.join(', ')}`;
  if (dropped.length === 0) return `${head} -> ${made}`;
  return `${head} -> ${made}; no chain proposed at x=${dropped.map((s) => pyFixed(s.x, 0)).join(',')} (${why})`;
}

// ---------------------------------------------------------------------------
// the face box, or one derived from the head run when no face part exists (issue #76)
// ---------------------------------------------------------------------------

/**
 * The ratios the face-less fallback derives a face box with. `L`, the span,
 * runs from the top of the head run's hair ({@link FACELESS_HAIR_TAGS}, the
 * highest of them) to the top of its `neck`. Measured on the two public
 * examples' assembled parts (`examples/<key>/expected/parts.json`; demo: hair
 * top y 67, neck top y 191, face 361,80 109x133; sample: hair top y 80, neck
 * top y 194, face 368,98 94x121) — a sample of two; the mean of the two, to
 * three places, is used:
 *
 * - `heightOfSpan` — face height / L: demo 133/124 = 1.073, sample
 *   121/114 = 1.061.
 * - `topOfSpan` — (face top − hair top) / L: demo 13/124 = 0.105, sample
 *   18/114 = 0.158.
 * - `widthOfHeight` — face width / face height: demo 109/133 = 0.820,
 *   sample 94/121 = 0.777.
 *
 * The box is centred on the neck part's centre x (demo 417 against the face's
 * 415.5, sample 411 against 415). Rejected for the top: the union of every
 * head-run part, which the demo's headwear lifts to y 20 — its face height /
 * span is 0.778 there against the sample's 1.061.
 */
export interface FacelessRatios {
  heightOfSpan: number;
  topOfSpan: number;
  widthOfHeight: number;
}

/** The measured means; see {@link FacelessRatios}. */
export const FACELESS_RATIOS: Readonly<FacelessRatios> = { heightOfSpan: 1.067, topOfSpan: 0.131, widthOfHeight: 0.798 };

/** The head-run tags the face-less fallback reads the top of the head from. */
export const FACELESS_HAIR_TAGS: readonly string[] = ['front hair', 'back hair'];

/** The rules a face's features feed, by the tags each reads: the fallback note names each whose tags are all absent. */
const FACE_FEATURE_RULES: ReadonlyArray<readonly [readonly string[], string]> = [
  [EYE_GROUP_TAGS, 'the eye bones, the eye axis, the blink and its still pieces'],
  [BROW_GROUP_TAGS, 'the brow bones'],
  [['mouth'], 'the mouth bone'],
];

/** A face box `[x0, y0, w, h]` in rig px, and the note saying how it was derived (`null` when it is the face part's own box). */
export interface FaceBox {
  box: [number, number, number, number];
  note: string | null;
  /** The parts the box was read off: the face part, or the hair and neck it was derived from. */
  parts: string[];
}

/**
 * The face box every rule scales by: the head run's `face` part (the full
 * run's when the head run has none), as the reference read it; or, with no
 * face part at all, one derived from the head run's hair and neck by
 * `ratios` ({@link FACELESS_RATIOS}), with a note naming what it read, what
 * it derived and which face-reading rules have nothing to read. Refuses
 * `PROPOSE_FACE_PRESENT` when there is neither a face part nor what the
 * fallback reads — never a box from nothing.
 */
export function faceBoxOf(P: PartSet, ratios: Readonly<FacelessRatios> = FACELESS_RATIOS): FaceBox {
  const faces = P.headFirst('face');
  if (faces.length > 0) return { box: [faces[0].x, faces[0].y, faces[0].w, faces[0].h], note: null, parts: [faces[0].name] };
  const hair = P.layered().filter((p) => splitFrom(p.from)[0] === 'head' && FACELESS_HAIR_TAGS.includes(splitFrom(p.from)[1]));
  const neck = P.byTag('neck', 'head');
  const refuse = (why: string): never => {
    const tags = [...new Set(P.recs.map((p) => p.from))].join(', ');
    throw new PartsError([
      {
        code: 'PROPOSE_FACE_PRESENT',
        object: 'parts.json',
        detail:
          `holds no part from a "face" layer (found: ${tags}); head, neck, the eye axis and the face height every other rule scales by all come from it, ` +
          `and the face-less fallback, which derives a face box from the head run's hair (${FACELESS_HAIR_TAGS.map((t) => `"${t}"`).join(' or ')}) and its "neck", cannot: ${why}`,
      },
    ]);
  };
  if (hair.length === 0 && neck.length === 0) refuse('the head run has neither');
  if (hair.length === 0) refuse(`the head run has a neck (${neck[0].name}) but no hair part`);
  if (neck.length === 0) refuse(`the head run has hair (${hair.map((p) => p.name).join(', ')}) but no "neck" part`);
  const n = neck[0];
  const top = Math.min(...hair.map((p) => p.y));
  const span = n.y - top;
  if (span <= 0) refuse(`the hair's top, y=${top}, is not above the top of ${n.name}, y=${n.y}, so there is no span to scale`);
  const fh = ratios.heightOfSpan * span;
  const fw = ratios.widthOfHeight * fh;
  const cx = n.x + n.w / 2;
  const box: [number, number, number, number] = [cx - fw / 2, top + ratios.topOfSpan * span, fw, fh];
  const nothing = FACE_FEATURE_RULES.filter(([ts]) => ts.every((t) => P.byTag(t).length === 0)).map(([ts, rule]) => `${rule} (no ${ts.join(' or ')} part)`);
  const note =
    `no face part: face box derived from the head run's hair (${hair.map((p) => p.name).join(', ')}; top y=${top}) and neck (${n.name}; top y=${n.y}, centre x=${pyFixed(cx, 1)}), a span of ${span} px — ` +
    `height ${ratios.heightOfSpan} of the span, top ${ratios.topOfSpan} of it below the hair's top, width ${ratios.widthOfHeight} of the height, centred on the neck: ` +
    `x ${pyFixed(box[0], 1)}, y ${pyFixed(box[1], 1)}, ${pyFixed(fw, 1)}x${pyFixed(fh, 1)} (ratios measured on the two public examples); ` +
    'head, neck, the eye line when there is no eyewhite and every face-height scale are read off this guess, so correct those bones against the overlay' +
    (nothing.length === 0 ? '' : `; nothing to read for ${nothing.join(', ')}`) +
    // Measured: the sample with only its face removed opens 587 px behind its shut eyes, the demo 0 (its hair is under them).
    (EYE_GROUP_TAGS.some((t) => P.byTag(t).length > 0) ? "; the blink shuts the eyes over no face part, so check's BLINK_NO_HOLE says whether anything shows through" : '');
  return { box, note, parts: [...hair.map((p) => p.name), n.name] };
}

export const SIDES = [
  ['r', 1],
  ['l', -1],
] as const;
