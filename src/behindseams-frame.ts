import type { Plate } from '@rig-c/core/plate';
import type { Frame } from '@rig-c/core/render-shared';
import { seamGridOf, type SeamCell, type SeamGrid } from '@rig-c/core/seam';
import type { MotionSeamPair } from './check.ts';
import { DRAWN_ALPHA } from '@rig-c/core/passthrough';
import { checkRow } from './checkrow.ts';
import { contactSupport, type BehindSeamsApi } from './behindseams-contact.ts';
import { add, colour, distance, material, overWhite } from './behindseams-material.ts';
import {
  NO_PARTS_SETUP_STANDING_REASON,
  IDLE_STANDING_MOTION_READ_REASON,
  IDLE_STANDING_NO_ORACLE_REASON,
  TURN_STANDING_MOTION_READ_REASON,
  TURN_STANDING_NO_ORACLE_REASON,
  CONTACT_MOTION_SUPPORT,
  type BehindSeamsStockPair,
  type BehindSeamsFramesInput,
  type BehindSeamsTurnPose,
  type BehindSeamsSample,
  type BehindSeamsCount,
  type BehindSeamsEndpoint,
  type BehindSeamsUnreadCorridor,
  type BehindSeamsFrame,
} from './behindseams-types.ts';

/**
 * Issue #1403: the most `samples[]` rows one count writes. Per-cell samples are
 * a bounded diagnostic sample; the counts are the measurement. Every count,
 * `px`, `box`, hit, span, run and status is computed from all cells before the
 * list is cut, and a list at or under the cap is written as it was.
 */
export const BEHIND_SAMPLE_CAP = 64;

/** One standing candidate: its measured ordinal, cell, chosen distances, whether it qualified, and the smaller distance. */
interface StandingCandidate { ord: number; k: number; d: [number, number]; q: boolean; m: number }

/**
 * Whether standing candidate `a` ranks worse than `b`. The gate counts a cell
 * when both rear-to-front distances exceed the threshold (`qualifies`), so the
 * smaller of the two is the margin the threshold is compared against: a counted
 * cell ranks first, then the larger smaller-distance, then the earlier measured
 * ordinal. No two candidates tie, so the kept set is one set.
 */
export function standingWorse(a: Pick<StandingCandidate, 'ord' | 'q' | 'm'>, b: Pick<StandingCandidate, 'ord' | 'q' | 'm'>): boolean {
  if (a.q !== b.q) return a.q;
  if (a.m !== b.m) return a.m > b.m;
  return a.ord < b.ord;
}

/**
 * The {@link BEHIND_SAMPLE_CAP} worst standing candidates seen so far, without
 * keeping the others: at most `cap` entries live at once.
 */
export class WorstStanding {
  readonly kept: StandingCandidate[] = [];
  seen = 0;
  constructor(readonly cap: number = BEHIND_SAMPLE_CAP) {}
  offer(k: number, d: [number, number], q: boolean): void {
    const c: StandingCandidate = { ord: this.seen++, k, d, q, m: d[0] < d[1] ? d[0] : d[1] };
    if (this.kept.length < this.cap) { this.kept.push(c); return; }
    let weakest = 0;
    for (let i = 1; i < this.kept.length; i++) if (standingWorse(this.kept[weakest], this.kept[i])) weakest = i;
    if (standingWorse(c, this.kept[weakest])) this.kept[weakest] = c;
  }
  /** The kept candidates in measured order. */
  inOrder(): StandingCandidate[] { return [...this.kept].sort((x, y) => x.ord - y.ord); }
}

/**
 * The positions kept from a list of `n` rows that carry no magnitude: all of
 * them at or under `cap`, otherwise floor(j · n / cap) for j = 0 … cap − 1 —
 * `cap` distinct, increasing positions spread across the list, the first row
 * always among them.
 */
export function evenlySpaced(n: number, cap: number = BEHIND_SAMPLE_CAP): number[] {
  if (n <= cap) return Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: cap }, (_, j) => Math.floor((j * n) / cap));
}

const emptyCount = (status: BehindSeamsCount['status'] = 'SKIP'): BehindSeamsCount => ({ status, boundary_cells: 0, geometric_px: 0, raw_px: 0, px: 0, box: null, max_spatial_run_cells: 0, samples: [] });
/** Walk each horizontal or vertical run only from its first counted cell. */
function spatialRun(mask: ReadonlySet<number>, width: number, height: number): number {
  let longest = 0;
  const size = width * height;
  for (const k of mask) {
    const x = k % width;
    if (x === 0 || !mask.has(k - 1)) {
      const end = k + (width - x);
      let next = k + 1;
      while (next < end && mask.has(next)) next++;
      longest = Math.max(longest, next - k);
    }
    if (k < width || !mask.has(k - width)) {
      let next = k + width;
      while (next < size && mask.has(next)) next += width;
      longest = Math.max(longest, (next - k) / width);
    }
  }
  return longest;
}
function centre(grid: SeamGrid, k: number): [number, number] {
  return [grid.viewport.minX + (k % grid.viewport.width + 0.5) * grid.cell, grid.viewport.maxY - (Math.floor(k / grid.viewport.width) + 0.5) * grid.cell];
}
function counted(count: BehindSeamsCount, cells: ReadonlySet<number>, grid: SeamGrid, allowance: number): void {
  count.px = cells.size;
  count.status = cells.size > allowance ? 'FAIL' : 'PASS';
  count.max_spatial_run_cells = spatialRun(cells, grid.viewport.width, grid.viewport.height);
  for (const k of cells) {
    const [x, y] = centre(grid, k), d = grid.cell / 2;
    if (count.box === null) count.box = [x - d, y - d, x + d, y + d];
    else count.box = [Math.min(count.box[0], x - d), Math.min(count.box[1], y - d), Math.max(count.box[2], x + d), Math.max(count.box[3], y + d)];
  }
}

/** Issue #1405: the unread reason names each ambiguous owner case that occurs, with
 * both members' composite alpha at one endpoint. The named point is the case's first
 * endpoint in scan order, which is `unread_corridors` order: horizontal corridors top
 * to bottom and left to right, then vertical corridors left to right and top to bottom,
 * the left/top endpoint before the right/bottom one. Counts are distinct endpoint cells;
 * a case with none is omitted. */
export function ambiguousOwnerReason(a: string, b: string, corridors: readonly BehindSeamsUnreadCorridor[], cells: number,
  alpha: (gridX: number, gridY: number) => [number, number]): string {
  const byte = (v: number): string => `${Math.round(v * 255 * 100) / 100}/255`;
  const clauses: string[] = [];
  for (const owner of [0, 3]) {
    const seen = new Set<string>();
    let first: BehindSeamsEndpoint | null = null;
    for (const c of corridors) for (const e of c.endpoints) if (e[4] === owner) { seen.add(`${e[0]},${e[1]}`); first ??= e; }
    if (first === null) continue;
    const [ax, bx] = alpha(first[0], first[1]);
    clauses.push(`${owner === 0 ? `neither "${a}" nor "${b}" reaches` : `both "${a}" and "${b}" reach`} 128/255 at ${seen.size} endpoint cell(s), first at world (${first[2]}, ${first[3]}) ("${a}" ${byte(ax)}, "${b}" ${byte(bx)})`);
  }
  return `standing endpoints include ambiguous half-alpha owners: ${corridors.length} unread corridor(s), ${cells} cell(s); ${clauses.join('; ')}; each endpoint requires exactly one member at 128/255 or more; unread corridors are not zero`;
}

interface Corridor { endpoints: Array<[number, number]> }
export interface RasterCache { full: Plate; hidden: Plate }

export function readBehindFrame(api: BehindSeamsApi, input: BehindSeamsFramesInput, pair: MotionSeamPair, frame: Frame, setup: boolean,
  stock: BehindSeamsStockPair | undefined, threshold: number, allowance: number, unread: (frame: string, reason: string) => void,
  cache: Map<Frame, Map<string, RasterCache>>, pose?: BehindSeamsTurnPose): BehindSeamsFrame {
  const isIdle = !setup && pose === undefined;
  const isTurn = pose !== undefined;
  const plantIdleStanding = isIdle && input.plantMeasureIdleStanding === true;
  const plantTurnStanding = isTurn && input.plantMeasureTurnStanding === true;
  const label = pose !== undefined ? `turn ${pose.name}` : setup ? 'setup' : `idle frame ${frame.index}`;
  const family = pose !== undefined ? 'BEHIND_PART_SEAMS.turn.pairs[].frames' : setup ? 'BEHIND_PART_SEAMS.pairs[].setup' : 'BEHIND_PART_SEAMS.pairs[].frames';
  const row: BehindSeamsFrame = { ...checkRow(family, 'pair', false, [pair.a, pair.b]), animation: pose !== undefined ? 'turn' : setup ? null : 'idle', index: frame.index, time: frame.time, ...(pose === undefined ? {} : { pose: pose.name, values: { ...pose.values }, ...(pose.observed_values === undefined ? {} : { observed_values: pose.observed_values, slider_times: pose.slider_times }) }), behind_slots: [], grid: null, motion_opened: emptyCount(),
    standing: isIdle && !plantIdleStanding ? { ...emptyCount('SKIP'), reason: IDLE_STANDING_NO_ORACLE_REASON } : isTurn && !plantTurnStanding ? { ...emptyCount('SKIP'), reason: TURN_STANDING_NO_ORACLE_REASON } : emptyCount() };
  const fail = (reason: string): BehindSeamsFrame => { unread(label, reason); return row; };
  if (pair.unread !== undefined) return fail(pair.unread);
  if (frame.attachments === undefined) return fail('draw order/whole attachment geometry is unavailable');
  const order = frame.attachments.map(p => p.slot);
  if (new Set(order).size !== order.length || frame.pieces.some(p => !order.includes(p.slot))) return fail('drawn slots have missing or duplicate whole attachments; actual draw order cannot be read');
  const positions = frame.pieces.map(p => order.indexOf(p.slot));
  if (positions.some((p, i) => i > 0 && p < positions[i - 1])) return fail('fragment order disagrees with whole attachment draw order');
  const ia = order.indexOf(pair.a), ib = order.indexOf(pair.b);
  if (ia < 0 || ib < 0 || !frame.pieces.some(p => p.slot === pair.a) || !frame.pieces.some(p => p.slot === pair.b)) return fail('both named front slots must draw on this frame');
  row.behind_slots = order.slice(0, Math.min(ia, ib)).filter(slot => frame.pieces.some(p => p.slot === slot));
  if (row.behind_slots.length === 0) return fail('no eligible slot is drawn strictly behind both pair members (including every fragment)');
  let grid: SeamGrid | null;
  try { grid = seamGridOf({ a: pair.a, b: pair.b }, input.rest, { ...frame, attachments: frame.attachments }, input.pages); }
  catch (e) { return fail(`native seam grid unavailable: ${e instanceof Error ? e.message : String(e)}`); }
  if (grid === null) return fail('native seamGridOf returned no pair grid');
  row.grid = grid;
  const { viewport, cell } = grid, { width, height } = viewport, n = width * height;
  const A = material(n), B = material(n), project = api.projector(viewport);
  try {
    // Ordinary official full/hidden rendering, both transparent and on the SAME
    // native seam grid. No --seam/--hide combination and no PNG nearest sampling.
    let frameCache = cache.get(frame);
    if (frameCache === undefined) { frameCache = new Map(); cache.set(frame, frameCache); }
    const cacheKey = JSON.stringify([grid, row.behind_slots]);
    let rasters = frameCache.get(cacheKey);
    const behind = new Set(row.behind_slots);
    if (rasters === undefined) {
      rasters = { full: api.renderFrame(frame, input.pages, viewport, [0, 0, 0, 0]), hidden: api.renderFrame({ ...frame, pieces: frame.pieces.filter(p => !behind.has(p.slot)) }, input.pages, viewport, [0, 0, 0, 0]) };
      frameCache.set(cacheKey, rasters);
    }
    const measureStanding = plantTurnStanding || plantIdleStanding || (setup && input.recomposite !== undefined && input.recomposite !== null);
    let recompositeDiff: ((k: number) => number) | null = null;
    if (setup) {
      if (input.recomposite === undefined || input.recomposite === null) {
        row.standing = { ...emptyCount('SKIP'), reason: NO_PARTS_SETUP_STANDING_REASON };
        unread(label, NO_PARTS_SETUP_STANDING_REASON);
      } else if (input.plantSkipRecomposite !== true) {
        const recompositePlate = api.renderFrame(input.recomposite, input.pages, viewport, [0, 0, 0, 0]);
        recompositeDiff = (k: number): number => {
          const q = k * 4;
          if (recompositePlate.data[q + 3] === 0) return Infinity;
          return Math.max(
            Math.abs(overWhite(rasters!.full.data, q, 0) - overWhite(recompositePlate.data, q, 0)),
            Math.abs(overWhite(rasters!.full.data, q, 1) - overWhite(recompositePlate.data, q, 1)),
            Math.abs(overWhite(rasters!.full.data, q, 2) - overWhite(recompositePlate.data, q, 2)),
          );
        };
      }
    }
    const corridors = new Map<number, Corridor>();
    const support = new Set<number>();
    const unreadCells = new Set<number>(), unreadCorridors: BehindSeamsUnreadCorridor[] = [];
    const half = DRAWN_ALPHA / 255;
    const low = (k: number): boolean => A.alpha[k] + B.alpha[k] * (1 - A.alpha[k]) < half;
    const owner = (k: number): number => A.alpha[k] >= half ? B.alpha[k] >= half ? 3 : 1 : B.alpha[k] >= half ? 2 : 0;
    if (measureStanding) {
      for (const piece of frame.pieces) if (piece.slot === pair.a || piece.slot === pair.b) {
        api.rasterisePiece(api.pageFor(input.pages, piece), piece, project, viewport, (x, y, r, g, b, alpha) => add(piece.slot === pair.a ? A : B, y * width + x, [r, g, b], alpha / 255));
      }
      // A measured overlap is support even when the opening population is empty.
      for (let k = 0; k < n; k++) if (owner(k) === 3) support.add(k);
      for (const [length, lines, step, start] of [[width, height, 1, width], [height, width, width, 1]]) for (let l = 0; l < lines; l++) {
        let j = 0;
        while (j < length) {
          const k = l * start + j * step;
          if (!low(k)) {
            if (j > 0) { const prev = k - step; if (!low(prev) && owner(prev) > 0 && owner(prev) < 3 && owner(k) > 0 && owner(k) < 3 && owner(prev) !== owner(k)) { support.add(prev); support.add(k); } }
            j++; continue;
          }
          const first = j;
          while (j < length && low(l * start + j * step)) j++;
          if (first === 0 || j === length) continue; // outer silhouette, never a bracketed opening
          const left = l * start + (first - 1) * step, right = l * start + j * step;
          const a = owner(left), b = owner(right);
          if (a === 0 || b === 0 || a === 3 || b === 3) {
            const endpoint = (at: number, owner: number): BehindSeamsEndpoint => [at % width, Math.floor(at / width), ...centre(grid, at), owner];
            const cells: Array<[number, number]> = [];
            for (let t = first; t < j; t++) {
              const at = l * start + t * step;
              if (recompositeDiff !== null && recompositeDiff(at) <= threshold) continue;
              unreadCells.add(at); cells.push(centre(grid, at));
            }
            if (cells.length === 0) continue;
            const kept = evenlySpaced(cells.length, input.sampleCap ?? BEHIND_SAMPLE_CAP).map(i => cells[i]);
            unreadCorridors.push({ ...checkRow('BEHIND_PART_SEAMS.unread_corridors', 'pair', false, [pair.a, pair.b]),
              axis: step === 1 ? 'horizontal' : 'vertical', endpoints: [endpoint(left, a), endpoint(right, b)], cells: kept, cell_count: cells.length,
              ...(cells.length > kept.length ? { cells_omitted: cells.length - kept.length } : {}) });
            continue;
          }
          if (a === b) continue;
          support.add(left); support.add(right);
          const endpoints: [number, number] = a === 1 ? [left, right] : [right, left];
          for (let t = first; t < j; t++) {
            const at = l * start + t * step;
            const c = corridors.get(at) ?? { endpoints: [] };
            c.endpoints.push(endpoints); corridors.set(at, c);
          }
        }
      }
      row.standing.boundary_cells = support.size;
      if (unreadCorridors.length > 0) {
        row.standing.unread_cells = unreadCells.size;
        row.standing.unread_corridors = unreadCorridors;
      }
    }
    let motionReadable = setup;
    const motionCells = new Map<number, SeamCell>();
    let lowerBound = new Set<number>(), contactRead = false;
    if (!setup) {
      const complete = stock !== undefined && stock.frames === input.idle.length && stock.drawn === stock.frames;
      const contact = complete && stock.banded === 0 && input.setup !== null && input.plantNoContact !== true
        ? contactSupport(api, pair, input.setup, frame, input, grid, label) : null;
      if (contact !== null && 'hole' in contact) unread(label, contact.hole);
      else if (contact !== null) {
        // Like stock gapCovered: support cells have positive rendered alpha from some drawing.
        motionReadable = true;
        contactRead = true;
        for (const k of contact.cells) if (rasters.full.data[k * 4 + 3] !== 0) { const [x, y] = centre(grid, k); motionCells.set(k, { x, y, setupTop: null, setupUnder: null }); }
        lowerBound = contact.uncounted;
      } else if (!complete || stock.banded !== stock.frames) unread(label, `stock transported setup-overlap support is unavailable on every ${pose === undefined ? 'idle frame' : 'named turn pose'}; motion-opened is not measured`);
      else {
        motionReadable = true;
        const hits = stock.gapCovered.filter(h => h.index === frame.index);
        if (hits.length > 1) { motionReadable = false; unread(label, 'duplicate stock gapCovered hit for this frame'); }
        for (const hit of hits) {
          if (hit.cell !== cell || hit.time !== frame.time) { motionReadable = false; unread(label, 'stock gapCovered grid side or sample time differs from the native posed grid'); continue; }
          for (const c of hit.cells) {
            const x = Math.round((c.x - viewport.minX) / cell - 0.5), y = Math.round((viewport.maxY - c.y) / cell - 0.5), k = y * width + x;
            const actual = centre(grid, k);
            if (x < 0 || x >= width || y < 0 || y >= height || actual[0] !== c.x || actual[1] !== c.y || motionCells.has(k)) {
              motionReadable = false; unread(label, 'stock gapCovered cell is duplicate or not an exact native seam-grid centre'); continue;
            }
            motionCells.set(k, c);
          }
        }
      }
    }
    const targets = new Set([...corridors.keys(), ...motionCells.keys(), ...lowerBound]);
    const rear = material(n), weights = new Map<number, Map<string, number>>();
    const surviving = new Set<number>(), underflow = new Set<number>();
    for (const piece of frame.pieces) api.rasterisePiece(api.pageFor(input.pages, piece), piece, project, viewport, (x, y, r, g, b, alpha) => {
      const k = y * width + x;
      if (!targets.has(k)) return;
      const a = alpha / 255, keep = 1 - a;
      const w = weights.get(k) ?? new Map<string, number>();
      for (const [name, weight] of w) {
        const next = weight * keep;
        if (weight > 0 && keep > 0 && next === 0) underflow.add(k);
        w.set(name, next);
      }
      if (behind.has(piece.slot)) {
        add(rear, k, [r, g, b], a); w.set(piece.slot, (w.get(piece.slot) ?? 0) + a); surviving.add(k);
      } else {
        rear.alpha[k] *= keep;
        for (let c = 0; c < 3; c++) rear.delta[k * 3 + c] *= keep;
        // Symbolic survival, independent of transparent output-byte rounding.
        if (alpha === 255) surviving.delete(k);
      }
      weights.set(k, w);
    });
    const sample = (k: number, distances: [number, number] | null, counts: boolean): BehindSeamsSample => {
      const [x, y] = centre(grid, k);
      return { ...checkRow('BEHIND_PART_SEAMS.samples', 'pair', false, [pair.a, pair.b]), x, y, rear_rgb: colour(rear, k), rear_weight: rear.alpha[k],
        contributors: row.behind_slots.filter(slot => (weights.get(k)?.get(slot) ?? 0) > 0).map(slot => ({ ...checkRow('BEHIND_PART_SEAMS.contributors', 'pair', false, [pair.a, pair.b]), slot, weight: weights.get(k)!.get(slot)! })), distances, counted: counts };
    };
    const standingHits = new Set<number>(), motionHits = new Set<number>();
    const cap = input.sampleCap ?? BEHIND_SAMPLE_CAP;
    if (measureStanding) {
      let standingUnderflow = false;
      const worstStanding = new WorstStanding(cap);
      for (const [k, corridor] of corridors) {
        if (!surviving.has(k)) continue;
        if (rear.alpha[k] <= 0 || underflow.has(k)) { unread(label, 'positive symbolic rear contribution underflowed its numeric colour weight'); standingUnderflow = true; continue; }
        row.standing.geometric_px++;
        const dr = recompositeDiff === null ? Infinity : recompositeDiff(k);
        let chosen: [number, number] | null = null, raw = false, qualifies = false;
        for (const [a, b] of corridor.endpoints) {
          const d: [number, number] = [distance(rear, k, colour(A, a)), distance(rear, k, colour(B, b))];
          const r = d[0] > 0 && d[1] > 0 && dr > 0, q = d[0] > threshold && d[1] > threshold && dr > threshold;
          if (chosen === null || q && !qualifies || r && !raw) chosen = d;
          raw ||= r; qualifies ||= q;
        }
        if (raw) row.standing.raw_px++;
        if (qualifies) standingHits.add(k);
        worstStanding.offer(k, chosen as [number, number], qualifies);
      }
      row.standing.samples = worstStanding.inOrder().map(c => sample(c.k, c.d, c.q));
      if (worstStanding.seen > cap) row.standing.samples_omitted = worstStanding.seen - cap;
      counted(row.standing, standingHits, grid, allowance);
      // Incomplete coverage cannot certify PASS, but cannot hide a measured failure.
      if (support.size === 0 || unreadCorridors.length > 0 || standingUnderflow) {
        if (row.standing.status !== 'FAIL') row.standing.status = 'SKIP';
        if (unreadCorridors.length > 0) unread(label, ambiguousOwnerReason(pair.a, pair.b, unreadCorridors, unreadCells.size, (x, y) => [A.alpha[y * width + x], B.alpha[y * width + x]]));
        else if (support.size === 0) unread(label, 'no A/B boundary support was measured (no overlap, contact or bracketed corridor)');
      }
    }
    let setupBound = false;
    for (const k of motionCells.keys()) {
      if (rasters.hidden.data[k * 4 + 3] !== 0 || rasters.full.data[k * 4 + 3] === 0 || !surviving.has(k)) continue;
      if (!setupBound) {
        // Stock gapCovered already transports the A/B setup-overlap material.
        // setupTop/setupUnder describe the UNTRANSPORTED world centre and must
        // never be used as a rest-visible mask after a common translation.
        const setupAttachments = input.setup?.attachments;
        const setupOrder = setupAttachments?.map(p => p.slot);
        const setupFront = setupOrder === undefined ? -1 : Math.min(setupOrder.indexOf(pair.a), setupOrder.indexOf(pair.b));
        const sameDrawings = [pair.a, pair.b].every(slot => {
          const restDrawing = setupAttachments?.find(a => a.slot === slot), posedDrawing = frame.attachments!.find(a => a.slot === slot);
          return restDrawing !== undefined && restDrawing.attachment === posedDrawing?.attachment && input.setup!.pieces.some(p => p.slot === slot);
        });
        if (!sameDrawings || setupOrder === undefined || setupFront < 0 || row.behind_slots.some(slot => {
          const at = setupOrder.indexOf(slot);
          return at < 0 || at >= setupFront;
        })) {
          motionReadable = false; unread(label, 'stock transported setup-overlap support cannot be bound to the actually drawn setup pair strictly in front of the complete rear set'); continue;
        }
        setupBound = true;
      }
      if (rear.alpha[k] <= 0 || underflow.has(k)) {
        setupBound = false;
        motionReadable = false; unread(label, 'positive symbolic rear contribution underflowed its numeric colour weight'); continue;
      }
      motionHits.add(k);
    }
    let uncounted = 0;
    for (const k of lowerBound) if (rasters.hidden.data[k * 4 + 3] === 0 && rasters.full.data[k * 4 + 3] !== 0 && surviving.has(k) && rear.alpha[k] > 0) uncounted++;
    // Motion-opened rows carry no distance; keep evenly spaced rows, built only for what is kept.
    const hitCells = [...motionHits];
    row.motion_opened.samples = evenlySpaced(hitCells.length, cap).map(i => sample(hitCells[i], null, true));
    if (hitCells.length > cap) row.motion_opened.samples_omitted = hitCells.length - cap;
    row.motion_opened.boundary_cells = motionCells.size;
    row.motion_opened.geometric_px = motionHits.size; row.motion_opened.raw_px = motionHits.size;
    counted(row.motion_opened, motionHits, grid, allowance);
    if (!motionReadable) row.motion_opened.status = 'SKIP';
    if (contactRead && motionReadable && uncounted > 0) row.motion_opened.lower_bound_cells = uncounted;
    if (contactRead && motionReadable) row.motion_support = CONTACT_MOTION_SUPPORT;
    if (isIdle && !plantIdleStanding) {
      row.standing = {
        ...emptyCount('SKIP'),
        reason: row.motion_opened.status !== 'SKIP' ? IDLE_STANDING_MOTION_READ_REASON : IDLE_STANDING_NO_ORACLE_REASON,
      };
    } else if (isTurn && !plantTurnStanding) {
      row.standing = {
        ...emptyCount('SKIP'),
        reason: row.motion_opened.status !== 'SKIP' ? TURN_STANDING_MOTION_READ_REASON : TURN_STANDING_NO_ORACLE_REASON,
      };
    }
    return { ...row, ...checkRow(family, 'pair', row.standing.status === 'FAIL' || row.motion_opened.status === 'FAIL', [pair.a, pair.b]) };
  } catch (e) { return fail(`official raster/source reading unavailable: ${e instanceof Error ? e.message : String(e)}`); }
}
