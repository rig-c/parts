import type { Plate } from '@rig-c/core/plate';
import type { AttachmentRest, Frame } from '@rig-c/core/render-shared';
import { carry, seamGridOf, type SeamGrid } from '@rig-c/core/seam';
import { DRAWN_ALPHA, drawnCells, drawsAt } from '@rig-c/core/passthrough';

export type BehindSeamsApi = Pick<typeof import('@rig-c/core/render-shared'), 'projector' | 'pageFor' | 'rasterisePiece' | 'renderFrame'>;

type Point = [number, number];
type ContactSupport = { cells: Set<number>; uncounted: Set<number> } | { hole: string } | null;

/** The convex hull of `points`, counter-clockwise, collinear points dropped (core's own rule in its seam module). */
function hullOf(points: Point[]): Point[] {
  const sorted = [...points].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const turn = (o: Point, a: Point, b: Point): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Point[]): Point[] => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length >= 2 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    return out;
  };
  if (sorted.length <= 1) return sorted;
  return [...half(sorted).slice(0, -1), ...half([...sorted].reverse()).slice(0, -1)];
}
/** Whether (qx, qy) lies in the hull, boundary included; a two-point hull is its segment. */
function inHull(h: readonly Point[], qx: number, qy: number): boolean {
  if (h.length === 0) return false;
  if (h.length === 1) return h[0][0] === qx && h[0][1] === qy;
  if (h.length === 2) {
    const [[x0, y0], [x1, y1]] = h;
    if ((x1 - x0) * (qy - y0) - (qx - x0) * (y1 - y0) !== 0) return false;
    return qx >= Math.min(x0, x1) && qx <= Math.max(x0, x1) && qy >= Math.min(y0, y1) && qy <= Math.max(y0, y1);
  }
  for (let i = 0; i < h.length; i++) {
    const [x0, y0] = h[i], [x1, y1] = h[(i + 1) % h.length];
    if ((x1 - x0) * (qy - y0) - (qx - x0) * (y1 - y0) < 0) return false;
  }
  return true;
}

/**
 * Issue #1409: motion support for a pair whose two drawings share no cell at half opacity at setup (no overlap band).
 * A setup contact edge is the shared edge between a cell only `a` draws and a cell only `b` draws at 128/255 or more
 * (core's `drawnCells`). Each edge's two corners are carried to the frame through BOTH members' attachment maps (core's
 * `carry`); the hull of the four images is that edge's sweep. A frame cell is support when its centre lies in a sweep,
 * neither member draws it, and either member's map carries it back onto setup material of `a` or `b` (core's `drawsAt`,
 * the same either-view rule as core's gap). A sweep cell drawn by neither and carried back by neither is `uncounted`:
 * where it shows rear, the count is a lower bound. Null when there is no contact edge and no faint overlap; a named
 * `hole` when a member draws more than one fragment, a clip cuts a member, or the members overlap only below 128/255.
 */
export function contactSupport(api: BehindSeamsApi, pair: { a: string; b: string; pair: string }, setup: Frame, frame: Frame,
  input: { rest: readonly AttachmentRest[]; pages: Map<string, Plate> }, grid: SeamGrid, label: string): ContactSupport {
  for (const [where, f] of [['at setup', setup], [`on ${label}`, frame]] as const) for (const slot of [pair.a, pair.b]) {
    const n = f.pieces.filter(p => p.slot === slot).length;
    if (n !== 1) return { hole: `setup contact support requires one drawn fragment per pair member: pair "${pair.pair}" member "${slot}" draws ${n} fragments ${where}; 1 is required; motion-opened is not measured` };
  }
  const piece = (f: Frame, slot: string) => f.pieces.find(p => p.slot === slot)!;
  // A clipped piece's `world` is the clipper's cut, not its attachment's vertices, so the rest triangles cannot index it
  // (core's stock seam refuses the same drawing by name). Checked here, not left to a refusal upstream.
  for (const [where, f] of [['at setup', setup], [`on ${label}`, frame]] as const) for (const slot of [pair.a, pair.b]) {
    const p = piece(f, slot);
    if (p.kind === 'mesh' && p.source !== undefined) return { hole: `setup contact support requires unclipped pair members: pair "${pair.pair}" member "${slot}" is cut by a clip ${where}, so its drawing is no longer its attachment's and cannot be carried through its attachment map; motion-opened is not measured` };
  }
  const sa = piece(setup, pair.a), sb = piece(setup, pair.b), fa = piece(frame, pair.a), fb = piece(frame, pair.b);
  const restOf = (slot: string) => {
    const attachment = frame.attachments?.find(a => a.slot === slot)?.attachment;
    return input.rest.find(r => r.slot === slot && r.attachment === attachment);
  };
  const ra = restOf(pair.a), rb = restOf(pair.b);
  if (ra === undefined || rb === undefined || setup.attachments === undefined) return null;
  const sg = seamGridOf({ a: pair.a, b: pair.b }, input.rest, { ...setup, attachments: setup.attachments }, input.pages);
  if (sg === null) return null;
  const page = (p: Frame['pieces'][number]): Plate => api.pageFor(input.pages, p);
  const sv = sg.viewport, W = sv.width;
  const dA = drawnCells(sa, page(sa), sv), dB = drawnCells(sb, page(sb), sv);
  const own = (k: number): number => (dA[k] ? 1 : 0) | (dB[k] ? 2 : 0);
  const X = (x: number): number => sv.minX + x * sg.cell, Y = (y: number): number => sv.maxY - y * sg.cell;
  const edges: Array<[Point, Point]> = [];
  for (let y = 0; y < sv.height; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x, o = own(k);
    if (o !== 1 && o !== 2) continue;
    if (x + 1 < W) { const q = own(k + 1); if ((q === 1 || q === 2) && q !== o) edges.push([[X(x + 1), Y(y)], [X(x + 1), Y(y + 1)]]); }
    if (y + 1 < sv.height) { const q = own(k + W); if ((q === 1 || q === 2) && q !== o) edges.push([[X(x), Y(y + 1)], [X(x + 1), Y(y + 1)]]); }
  }
  if (edges.length === 0) {
    const faintA = new Uint8Array(sv.width * sv.height), project = api.projector(sv);
    api.rasterisePiece(page(sa), sa, project, sv, (x, y, _r, _g, _b, alpha) => { if (alpha > 0) faintA[y * W + x] = 1; });
    let faint = 0;
    api.rasterisePiece(page(sb), sb, project, sv, (x, y, _r, _g, _b, alpha) => { if (alpha > 0 && faintA[y * W + x] === 1) { faintA[y * W + x] = 2; faint++; } });
    if (faint === 0) return null;
    return { hole: `pair "${pair.pair}" has no overlap band and no setup contact edge: its members overlap only below ${DRAWN_ALPHA}/255 at setup (${faint} cell(s) drawn by both at positive alpha, none by both at ${DRAWN_ALPHA}/255 or more, and no cell drawn by one member alone borders a cell drawn by the other alone); motion-opened is not measured` };
  }
  const sweeps: Point[][] = [];
  for (const [p, q] of edges) {
    const images = [carry(ra.triangles, ra.vertices, fa.world, -1, p[0], p[1]), carry(ra.triangles, ra.vertices, fa.world, -1, q[0], q[1]),
      carry(rb.triangles, rb.vertices, fb.world, -1, p[0], p[1]), carry(rb.triangles, rb.vertices, fb.world, -1, q[0], q[1])];
    if (images.some(v => v === null)) return { hole: `pair "${pair.pair}": a setup contact edge cannot be carried to ${label} because every triangle of a member has collapsed; motion-opened is not measured` };
    sweeps.push(hullOf(images as Point[]));
  }
  const { viewport: v, cell } = grid, cells = new Set<number>(), uncounted = new Set<number>();
  const nowA = drawnCells(fa, page(fa), v), nowB = drawnCells(fb, page(fb), v);
  const material = (at: Point | null): boolean => at !== null && (drawsAt(sa, page(sa), at[0], at[1], cell) || drawsAt(sb, page(sb), at[0], at[1], cell));
  for (let y = 0; y < v.height; y++) for (let x = 0; x < v.width; x++) {
    const k = y * v.width + x;
    if (nowA[k] || nowB[k]) continue;
    const qx = v.minX + (x + 0.5) * cell, qy = v.maxY - (y + 0.5) * cell;
    if (!sweeps.some(h => inHull(h, qx, qy))) continue;
    if (material(carry(ra.triangles, fa.world, ra.vertices, -1, qx, qy)) || material(carry(rb.triangles, fb.world, rb.vertices, -1, qx, qy))) cells.add(k);
    else uncounted.add(k);
  }
  return { cells, uncounted };
}
