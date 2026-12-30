import { type BoneEntry, type Point } from './config.ts';
import { drawText, GLYPH_H } from '@rig-c/core/font5x7';
import { morphGradient } from './raster/morph.ts';
import { resize } from './raster/resize.ts';
import { newRaster, type Raster } from './raster/types.ts';
import { npMean, npMedian, npPercentile, pyFixed, pyInt, pyStrList } from './pyfmt.ts';
import { edgeLength } from './length.ts';
import type { PartSet } from './propose.ts';

// ---------------------------------------------------------------------------
// expand, compare and draw
// ---------------------------------------------------------------------------

export interface ExpandedBone {
  parent: string;
  x: number;
  y: number;
}

/** Config bones -> every bone by name (chain links as `<chain><i>`), plus the polylines to draw. */
export function expand(bones: readonly BoneEntry[]): { byName: Map<string, ExpandedBone>; chains: Array<[string, Point[]]> } {
  const byName = new Map<string, ExpandedBone>();
  const chains: Array<[string, Point[]]> = [];
  for (const e of bones) {
    if ('chain' in e) {
      let previous = e.parent;
      e.points.forEach((q, i) => {
        const n = `${e.chain}${i}`;
        byName.set(n, { parent: i === 0 ? e.parent : previous, x: q[0], y: q[1] });
        previous = n;
      });
      chains.push([e.chain, [...e.points, e.tip]]);
    } else {
      byName.set(e.name, { parent: e.parent, x: e.at[0], y: e.at[1] });
      if (e.tip !== undefined) chains.push([e.name, [e.at, e.tip]]);
    }
  }
  return { byName, chains };
}

export interface Comparison {
  rows: Array<[string, number]>;
  onlyConfig: string[];
  onlyProposal: string[];
}

/** Per bone the two share, in the config's order: the distance between the proposal's origin and the config's, in rig px. */
export function compare(proposal: readonly BoneEntry[], config: readonly BoneEntry[]): Comparison {
  const a = expand(proposal).byName;
  const b = expand(config).byName;
  const rows: Array<[string, number]> = [];
  for (const [n, cb] of b) {
    const pb = a.get(n);
    if (pb !== undefined) rows.push([n, edgeLength(pb.x - cb.x, pb.y - cb.y)]);
  }
  return { rows, onlyConfig: [...b.keys()].filter((n) => !a.has(n)), onlyProposal: [...a.keys()].filter((n) => !b.has(n)) };
}

/** The reference's compare printout, line for line. */
export function compareLines(c: Comparison): string[] {
  const out = c.rows.map(([n, v]) => `  ${n.padEnd(12)} ${pyFixed(v, 1).padStart(6)} px`);
  const d = c.rows.map((r) => r[1]);
  if (d.length > 0) {
    out.push(
      `matched ${d.length} bones: median ${pyFixed(npMedian(d), 1)} px, mean ${pyFixed(npMean(d), 1)}, p90 ${pyFixed(npPercentile(d, 90), 1)}, max ${pyFixed(Math.max(...d), 1)}; ` +
        `<=10 px ${d.filter((v) => v <= 10).length}, <=25 px ${d.filter((v) => v <= 25).length}`,
    );
  } else out.push('matched 0 bones: the proposal and the config share no bone name, so there is no distance to state');
  out.push(`in config only (hand-added): ${pyStrList(c.onlyConfig)}`);
  out.push(`in proposal only: ${pyStrList(c.onlyProposal)}`);
  return out;
}

// ---------------------------------------------------------------------------
// the overlay
// ---------------------------------------------------------------------------

const PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [230, 25, 75],
  [60, 180, 75],
  [0, 130, 200],
  [245, 130, 48],
  [145, 30, 180],
  [70, 190, 190],
  [240, 50, 230],
  [128, 128, 0],
];

function setPx(r: Raster, x: number, y: number, c: readonly [number, number, number]): void {
  if (x < 0 || y < 0 || x >= r.width || y >= r.height) return;
  const i = (y * r.width + x) * 4;
  r.data[i] = c[0];
  r.data[i + 1] = c[1];
  r.data[i + 2] = c[2];
  r.data[i + 3] = 255;
}

function text(r: Raster, s: string, x0: number, y0: number, c: readonly [number, number, number]): void {
  const plot = (x: number, y: number): void => setPx(r, x, y, c);
  let x = Math.round(x0);
  const y = Math.round(y0);
  for (const ch of s) {
    if (ch === '_') for (let i = 0; i < 5; i++) plot(x + i, y + GLYPH_H - 1);
    else if (ch !== ' ') drawText(ch, x, y, 1, plot);
    x += 6;
  }
}

/** A line `width` px thick: a square brush stepped along the segment one pixel at a time. */
function line(r: Raster, a: readonly [number, number], b: readonly [number, number], width: number, c: readonly [number, number, number]): void {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))));
  const lo = -Math.floor((width - 1) / 2);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(a[0] + ((b[0] - a[0]) * i) / steps);
    const y = Math.round(a[1] + ((b[1] - a[1]) * i) / steps);
    for (let dy = lo; dy < lo + width; dy++) for (let dx = lo; dx < lo + width; dx++) setPx(r, x + dx, y + dy, c);
  }
}

function dot(r: Raster, cx: number, cy: number): void {
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const d = edgeLength(dx, dy);
      if (d <= 3.5) setPx(r, Math.round(cx) + dx, Math.round(cy) + dy, [255, 0, 0]);
      else if (d <= 4.5) setPx(r, Math.round(cx) + dx, Math.round(cy) + dy, [0, 0, 0]);
    }
  }
}

/** A window of `src`, black where it reaches outside — what PIL's `crop` gives for a box past the edge. */
function cropPadded(src: Raster, x0: number, y0: number, x1: number, y1: number): Raster {
  const out = newRaster(x1 - x0, y1 - y0);
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const sx = x + x0;
      const sy = y + y0;
      const o = (y * out.width + x) * 4;
      out.data[o + 3] = 255;
      if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) continue;
      const i = (sy * src.width + sx) * 4;
      out.data[o] = src.data[i];
      out.data[o + 1] = src.data[i + 1];
      out.data[o + 2] = src.data[i + 2];
    }
  }
  return out;
}

/**
 * The overlay: the painting resized to the rig and blended 55 % over white,
 * every part's outline in a rotating palette, a 50 px grid labelled every
 * 100 px, chains as blue polylines, every bone origin as a red dot with its
 * name, and the title bottom right. `head` is a 2x crop around the `head`
 * bone (300x320 rig px to 600x640), or null when no bone is named `head`.
 *
 * Layout, palette, blend, grid and crop are the reference's; two deviations,
 * both stated: labels are drawn in rig-c's 5x7 bitmap font (upper case)
 * rather than PIL's default font, and thick lines and dots are this module's
 * own raster rather than PIL's `ImageDraw` — the overlay is for reading, and
 * no claim is made that it matches the reference pixel for pixel.
 */
export function drawLandmarks(P: PartSet, source: Raster, bones: readonly BoneEntry[], title: string): { full: Raster; head: Raster | null } {
  const opaque = newRaster(source.width, source.height);
  for (let i = 0; i < source.width * source.height; i++) {
    opaque.data.set(source.data.subarray(i * 4, i * 4 + 3), i * 4);
    opaque.data[i * 4 + 3] = 255;
  }
  const src = resize(opaque, P.W, P.H, 'lanczos3');
  const im = newRaster(P.W, P.H);
  // PIL's Image.blend(white, src, 0.55): in1 + alpha * (in2 - in1) in float32, truncated.
  const alpha = Math.fround(0.55);
  for (let i = 0; i < P.W * P.H; i++) {
    for (let c = 0; c < 3; c++) im.data[i * 4 + c] = Math.trunc(Math.fround(255 + Math.fround(alpha * (src.data[i * 4 + c] - 255))));
    im.data[i * 4 + 3] = 255;
  }
  P.recs.forEach((p, i) => {
    const edge = morphGradient(P.alpha(p), 3);
    const c = PALETTE[i % PALETTE.length];
    for (let j = 0; j < edge.data.length; j++) if (edge.data[j]) setPx(im, j % P.W, Math.floor(j / P.W), c);
  });
  for (let x = 0; x < P.W; x += 50) {
    line(im, [x, 0], [x, P.H], 1, x % 100 ? [200, 200, 200] : [150, 150, 150]);
    if (x % 100 === 0) text(im, String(x), x + 2, 2, [80, 80, 80]);
  }
  for (let y = 0; y < P.H; y += 50) {
    line(im, [0, y], [P.W, y], 1, y % 100 ? [200, 200, 200] : [150, 150, 150]);
    if (y % 100 === 0) text(im, String(y), 2, y + 2, [80, 80, 80]);
  }
  const { byName, chains } = expand(bones);
  for (const [, pts] of chains) for (let k = 1; k < pts.length; k++) line(im, pts[k - 1], pts[k], 2, [0, 90, 255]);
  for (const [n, b] of byName) {
    dot(im, b.x, b.y);
    text(im, n, b.x + 6, b.y - 6, [0, 0, 0]);
  }
  text(im, title, P.W - 260, P.H - 16, [0, 0, 0]);
  const hb = bones.find((b) => 'name' in b && b.name === 'head');
  let headCrop: Raster | null = null;
  if (hb !== undefined && 'name' in hb) {
    const [hx, hy] = hb.at;
    const box = cropPadded(im, pyInt(hx - 150), Math.max(0, pyInt(hy - 190)), pyInt(hx + 150), pyInt(hy + 130));
    headCrop = box.width > 0 && box.height > 0 ? resize(box, 600, 640, 'lanczos3') : null;
  }
  return { full: im, head: headCrop };
}
