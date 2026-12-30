import { pyRound } from './round.ts';

export type Pt = [number, number];

/** The squared distance from `(x, y)` to the polyline `pts` (one point: to that point). */
export function polylineDist2(pts: readonly Pt[], x: number, y: number): number {
  if (pts.length === 1) return (x - pts[0][0]) ** 2 + (y - pts[0][1]) ** 2;
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i];
    const dx = pts[i + 1][0] - ax;
    const dy = pts[i + 1][1] - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
    const d = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
    if (d < best) best = d;
  }
  return best;
}

/** The index, among `lines`, of the polyline nearest the pixel `(px, py)`'s centre; the first wins a tie. */
export function nearestLimb(lines: ReadonlyArray<readonly Pt[]>, px: number, py: number): number {
  let best = 0;
  let bestD = Infinity;
  lines.forEach((l, i) => {
    const d = polylineDist2(l, px + 0.5, py + 0.5);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** A joint's line: through `at`, perpendicular to the unit `axis` (pointing from the upper segment to the lower). */
export interface JointLine {
  at: Pt;
  axis: Pt;
}

/** The unit vector along `(x, y)`, or null when it has no length. */
function unit(x: number, y: number): Pt | null {
  const l = Math.sqrt(x * x + y * y);
  return l === 0 ? null : [x / l, y / l];
}

/**
 * The joint line between a bone whose origin is `upper` and one whose origin
 * is `at` and whose end is `end` (null: none) — module comment. Null when no
 * axis exists: the upper bone has no length, or the limb folds straight back
 * on itself.
 */
export function jointLine(upper: Pt, at: Pt, end: Pt | null): JointLine | null {
  const u = unit(at[0] - upper[0], at[1] - upper[1]);
  if (u === null) return null;
  const w = end === null ? null : unit(end[0] - at[0], end[1] - at[1]);
  const a = w === null ? u : unit(u[0] + w[0], u[1] + w[1]);
  return a === null ? null : { at, axis: a };
}

/** Whether the pixel `(px, py)`'s centre lies past the line (on the lower segment's side); on the line is not past. */
export function pastJoint(line: JointLine, px: number, py: number): boolean {
  return (px + 0.5 - line.at[0]) * line.axis[0] + (py + 0.5 - line.at[1]) * line.axis[1] > 0;
}

/**
 * The segment, among `first .. last` (consecutive segments taking one part),
 * a pixel belongs to: `first`, moved down one for each joint line in order it
 * is past, stopping at the first it is not. `lines[k]` is the line above
 * segment `k`.
 */
export function segmentOf(lines: ReadonlyArray<JointLine | null>, first: number, last: number, px: number, py: number): number {
  let k = first;
  while (k < last && pastJoint(lines[k + 1] as JointLine, px, py)) k++;
  return k;
}

/**
 * The limb's run of art along a joint line (module comment): the offsets
 * along the line, from the joint, of the first and the last pixel centre of
 * the run through the joint, `[first, last]` with `first <= last`. Null when
 * no pixel of the run lies within 1 px of the joint.
 */
export function limbRun(line: JointLine, art: (x: number, y: number) => boolean, box: readonly [number, number, number, number]): [number, number] | null {
  const [ax, ay] = line.axis;
  const ts: number[] = [];
  for (let y = box[1]; y <= box[3]; y++) {
    for (let x = box[0]; x <= box[2]; x++) {
      const dx = x + 0.5 - line.at[0];
      const dy = y + 0.5 - line.at[1];
      if (Math.abs(dx * ax + dy * ay) > 0.5 || !art(x, y)) continue;
      ts.push(-dx * ay + dy * ax);
    }
  }
  return runOfOffsets(ts);
}

/**
 * The pixel of the limb's art on a joint line nearest the joint (issue #517):
 * among the pixels {@link limbRun} reads (centre within half a pixel of the
 * line), the one whose offset along the line is smallest in size — that
 * distance from the joint, and the pixel; the first in row order wins a tie.
 * Null when the line crosses none of the art. Where {@link limbRun} is null
 * this is how far off the art the joint sits along its own line, the figure
 * `ASSEMBLE_LIMB_JOINT_ON_ART` and propose's `limb-joint-off-art` LINT print.
 */
export function nearestOnLine(line: JointLine, art: (x: number, y: number) => boolean, box: readonly [number, number, number, number]): { distance: number; at: Pt } | null {
  const [ax, ay] = line.axis;
  let best: { distance: number; at: Pt } | null = null;
  for (let y = box[1]; y <= box[3]; y++) {
    for (let x = box[0]; x <= box[2]; x++) {
      const dx = x + 0.5 - line.at[0];
      const dy = y + 0.5 - line.at[1];
      if (Math.abs(dx * ax + dy * ay) > 0.5 || !art(x, y)) continue;
      const d = Math.abs(-dx * ay + dy * ax);
      if (best === null || d < best.distance) best = { distance: d, at: [x, y] };
    }
  }
  return best;
}

/** {@link nearestOnLine}'s figure as the refusal and the LINT word it: the pixel and its distance to 3 places, or that the line crosses none of the art. */
export function offLineFigure(n: { distance: number; at: Pt } | null): string {
  return n === null ? 'the line crosses none of it' : `the nearest of it on that line is the pixel [${n.at.join(', ')}], ${pyRound(n.distance, 3)} px from the joint`;
}

/** The run through 0 of the offsets `ts` along a line ({@link limbRun}): sorted, the nearest within 1 px, grown while neighbours are at most 1.5 apart. Sorts `ts` in place. */
function runOfOffsets(ts: number[]): [number, number] | null {
  if (ts.length === 0) return null;
  ts.sort((a, b) => a - b);
  let near = 0;
  ts.forEach((t, i) => {
    if (Math.abs(t) < Math.abs(ts[near])) near = i;
  });
  if (Math.abs(ts[near]) > 1) return null;
  let lo = near;
  let hi = near;
  while (lo > 0 && ts[lo] - ts[lo - 1] <= 1.5) lo--;
  while (hi + 1 < ts.length && ts[hi + 1] - ts[hi] <= 1.5) hi++;
  return [ts[lo], ts[hi]];
}

/** The limb's width at a joint (module comment): its run's first to last pixel centre, plus one pixel. Null with no run. */
export function limbWidth(line: JointLine, art: (x: number, y: number) => boolean, box: readonly [number, number, number, number]): number | null {
  const r = limbRun(line, art, box);
  return r === null ? null : r[1] - r[0] + 1;
}

/**
 * The limb's half-width about the joint (issue #360, `cap_shape: "disc"`): the
 * distance from the joint to the nearer end of its run, each end half a pixel
 * past its centre — `min(last + 0.5, 0.5 - first)`. Half the width when the
 * joint sits in the middle of the run; less when it sits off it. Zero or below
 * when the joint sits on the run's edge.
 */
export function halfWidthAbout(run: readonly [number, number]): number {
  return Math.min(run[1] + 0.5, 0.5 - run[0]);
}

/** Where a pixel's centre lies from a joint: `along` the axis (above 0 past the line), and `across` it (the run's offset). */
export function jointOffsets(line: JointLine, px: number, py: number): { along: number; across: number } {
  const dx = px + 0.5 - line.at[0];
  const dy = py + 0.5 - line.at[1];
  return { along: dx * line.axis[0] + dy * line.axis[1], across: -dx * line.axis[1] + dy * line.axis[0] };
}

/**
 * The radius the feathered edge fades over (issue #360, `edge: "feather"`):
 * the disc about the joint the lower piece covers at every turn. It is the
 * distance from the joint to the nearest pixel centre the lower piece does not
 * hold at alpha 255 (`opaque` false; searched out to `radius` + 2), less
 * sqrt(2), the farthest a bilinear sample reaches to its four texels — so a
 * pixel within it, turned by any angle about the joint, still samples only
 * the lower's opaque art — and at most `radius`. Zero or below: no pixel is
 * covered at every turn, and nothing is feathered.
 */
export function coveredRadius(at: Pt, radius: number, opaque: (x: number, y: number) => boolean): number {
  const [x0, y0, w, h] = capBox(at, radius + 2);
  let near = radius + 2;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (opaque(x, y)) continue;
      const d = Math.sqrt((x + 0.5 - at[0]) ** 2 + (y + 0.5 - at[1]) ** 2);
      if (d < near) near = d;
    }
  }
  return Math.min(radius, near - Math.SQRT2);
}

/**
 * The feathered edge's weight on the upper piece (issue #360, `edge:
 * "feather"`) at a pixel inside the joint's disc on the upper side of its line:
 * its distance above the line over the disc's height there,
 * `-along / sqrt(radius² - across²)` — 0 on the line, 1 on the disc's arc, so
 * the overlap band fades out across its width. 1 where the disc has no height.
 */
export function featherWeight(radius: number, along: number, across: number, offset = 0): number {
  const h2 = radius * radius - across * across;
  if (h2 <= 0) return 1;
  // Issue #360 (cut_band): with the cut `offset` px along the axis, the fade runs from the cut's line to the arc.
  if (offset !== 0) {
    const span = offset + Math.sqrt(h2);
    return span <= 0 ? 1 : Math.max(0, Math.min(1, (offset - along) / span));
  }
  return Math.max(0, Math.min(1, -along / Math.sqrt(h2)));
}

/** The integer BT.601 luma of a colour, `(299 R + 587 G + 114 B + 500) / 1000` truncated (the one `recompositeErrorMap` reads). */
export function luma601(r: number, g: number, b: number): number {
  return Math.floor((299 * r + 587 * g + 114 * b + 500) / 1000);
}

/**
 * The Otsu split of a luma histogram (`hist[v]` pixels of luma `v`): the
 * largest luma of the dark class, among the splits `luma <= T | luma > T`
 * with a pixel on each side, that maximises the between-class variance
 * `(T's dark sum · n − dark count · total sum)² / (dark count · light count)`
 * (the variance times n², which ranks the splits alike). Compared exactly, in
 * integers; a tie goes to the lower `T`. Null when no split has a pixel on
 * each side — every pixel of one luma — or when every split's variance is 0.
 */
export function otsuDarkMax(hist: ArrayLike<number>): number | null {
  let n = 0;
  let sum = 0;
  for (let v = 0; v < hist.length; v++) {
    n += hist[v];
    sum += v * hist[v];
  }
  const N = BigInt(n);
  const S = BigInt(sum);
  let best: number | null = null;
  let bestNum = 0n;
  let bestDen = 1n;
  let n0 = 0;
  let s0 = 0;
  for (let t = 0; t + 1 < hist.length; t++) {
    n0 += hist[t];
    s0 += t * hist[t];
    const n1 = n - n0;
    if (n0 === 0 || n1 === 0) continue;
    const d = BigInt(s0) * N - BigInt(n0) * S;
    const num = d * d;
    const den = BigInt(n0) * BigInt(n1);
    if (num === 0n) continue;
    if (best === null || num * bestDen > bestNum * den) {
      best = t;
      bestNum = num;
      bestDen = den;
    }
  }
  return best;
}

/** A joint line moved `offset` px along its axis (issue #360, `cut_band`): the same axis, through `at + offset · axis`. */
export function shiftedLine(line: JointLine, offset: number): JointLine {
  return offset === 0 ? line : { at: [line.at[0] + offset * line.axis[0], line.at[1] + offset * line.axis[1]], axis: line.axis };
}

/** One line of a cut's band (issue #360, `cut_band`): its offset along the axis from the joint, and the stroke pixels it crosses. */
export interface CutCandidate {
  offset: number;
  crossed: number;
}

/** Where `cut_band` put the cut (module comment), or why it could not. */
export type CutPlacement =
  | {
      ok: true;
      /** The chosen line's offset along the axis from the joint (above 0: past it, toward the lower segment). */
      offset: number;
      line: JointLine;
      crossed: number;
      /** The stroke pixels the joint line itself crosses. */
      jointCrossed: number;
      /** The Otsu split's dark class's largest luma, or null when the band's art has no split (no stroke). */
      strokeLumaMax: number | null;
      /** The art pixels the band's lines cross, counted once each. */
      bandPx: number;
      candidates: CutCandidate[];
    }
  | { ok: false; offset: number };

/**
 * Place a joint's cut within `band` px of its line (module comment, `cut_band`):
 * every whole offset `-band .. band` is a candidate line; each crosses the
 * art pixels (`art`) whose centre lies within half a pixel of it, across the
 * run of art through its point ({@link limbRun}); the stroke pixels are those
 * at or below the Otsu split of the luma (`luma`) of every pixel the band's
 * lines cross. The fewest stroke pixels wins, then the smaller offset, then the
 * negative one (the upper side). `{ok: false, offset}` names the offset nearest
 * the joint (the negative one on a tie) whose line crosses no run of art: the
 * band reaches past the limb there, and a band of `|offset| - 1` would not.
 */
export function placeCut(
  line: JointLine,
  band: number,
  art: (x: number, y: number) => boolean,
  luma: (x: number, y: number) => number,
  box: readonly [number, number, number, number],
): CutPlacement {
  const W = box[2] - box[0] + 1;
  // One pass over the box: the art within band + 1 px of the joint line, a margin past every candidate's half pixel.
  const near: Array<[number, number]> = [];
  for (let y = box[1]; y <= box[3]; y++) {
    for (let x = box[0]; x <= box[2]; x++) {
      if (Math.abs(jointOffsets(line, x, y).along) <= band + 1 && art(x, y)) near.push([x, y]);
    }
  }
  const crossedBy: Array<number[] | null> = [];
  for (let t = -band; t <= band; t++) {
    const l = shiftedLine(line, t);
    // The pixels limbRun reads on this line, with their offsets across it.
    const on = near.map(([x, y]) => ({ x, y, o: jointOffsets(l, x, y) })).filter((q) => Math.abs(q.o.along) <= 0.5);
    const run = runOfOffsets(on.map((q) => q.o.across));
    crossedBy.push(run === null ? null : on.filter((q) => q.o.across >= run[0] && q.o.across <= run[1]).map((q) => (q.y - box[1]) * W + (q.x - box[0])));
  }
  // A line off the limb's art is no candidate: the one nearest the joint is named (the upper side first on a tie).
  const off = crossedBy.map((px, i) => (px === null ? i - band : null)).filter((t): t is number => t !== null);
  if (off.length > 0) return { ok: false, offset: off.reduce((a, t) => (Math.abs(t) < Math.abs(a) ? t : a)) };
  const lines = crossedBy as number[][];
  const lumaAt = (p: number): number => luma(box[0] + (p % W), box[1] + Math.floor(p / W));
  const seen = new Set<number>();
  const hist = new Array<number>(256).fill(0);
  for (const px of lines) {
    for (const p of px) {
      if (seen.has(p)) continue;
      seen.add(p);
      hist[lumaAt(p)]++;
    }
  }
  const split = otsuDarkMax(hist);
  const candidates = lines.map((px, i) => ({ offset: i - band, crossed: split === null ? 0 : px.filter((p) => lumaAt(p) <= split).length }));
  let best = candidates[band];
  for (const c of candidates) {
    if (c.crossed < best.crossed || (c.crossed === best.crossed && (Math.abs(c.offset) < Math.abs(best.offset) || (Math.abs(c.offset) === Math.abs(best.offset) && c.offset < best.offset)))) best = c;
  }
  return { ok: true, offset: best.offset, line: shiftedLine(line, best.offset), crossed: best.crossed, jointCrossed: candidates[band].crossed, strokeLumaMax: split, bandPx: seen.size, candidates };
}

/** The box `[x, y, w, h]` (rig px) of the pixels whose centre lies within `radius` of `at`: the cap image's size and place. */
export function capBox(at: Pt, radius: number): [number, number, number, number] {
  const x0 = Math.ceil(at[0] - radius - 0.5);
  const y0 = Math.ceil(at[1] - radius - 0.5);
  const x1 = Math.floor(at[0] + radius - 0.5);
  const y1 = Math.floor(at[1] + radius - 0.5);
  return [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

/** Whether the pixel `(px, py)`'s centre lies within `radius` of `at`. */
export function inDisc(at: Pt, radius: number, px: number, py: number): boolean {
  return (px + 0.5 - at[0]) ** 2 + (py + 0.5 - at[1]) ** 2 <= radius * radius;
}
