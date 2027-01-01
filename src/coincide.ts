import { checkRow, type CheckRowLabels } from './checkrow.ts';
import { cropToSpineY } from './coords.ts';
/** Report-only missing support and setup seam transmission observations on the native setup grid (#998, #1634). */
import { refuseIfAny } from './errors.ts';
import { connectedComponents } from './raster/components.ts';
import { assertBinary, type Mask } from './raster/types.ts';

export const COINCIDE_LINE = 'PART_SUPPORT_REPORT';
export const SETUP_SEAM_TRANSMISSION_LINE = 'SETUP_SEAM_TRANSMISSION';
export const SUPPORT_GRID_CODE = 'CHECK_SUPPORT_GRID';
export type SupportBox = [number, number, number, number];
/** Independent stage-grid witness, supplied by the producer. Never derive it
 * from the final alpha or from the part's cropped PNG rectangle. */
export interface SupportDomain {
  part: string;
  mask: Mask;
  provenance: { kind: 'cut-polygon' | 'limb-capsule'; entry: string };
}
export interface UnavailableSupportDomain { part: string; reason: string }
export type SupportDomainReading = SupportDomain | UnavailableSupportDomain;
export interface SupportPart { name: string; mask: Mask }
export interface SupportPair {
  front: string;
  back: string;
  status: 'measured' | 'unavailable';
  reason?: string;
  boundary_length_px: number | null;
  /** Bounds of the shared unit segments, exclusive far edge. */
  box: SupportBox | null;
  /** Missing cells in B's domain under F, a candidate bound, not inferred art. */
  continuation_candidate_area_px: number | null;
}
export interface RawSupportPair {
  front: string;
  back: string;
  boundary_length_px: number;
  /** Bounds of shared unit segments and overlapping cells. */
  box: SupportBox;
  overlap_area_px: number;
  classification: 'ownership unknown, unclassified';
}
export interface UnownedReading {
  status: 'measured' | 'unavailable';
  reason?: string;
  area_px: number | null;
  regions: Array<{ box: SupportBox; area_px: number }>;
}
export interface SupportReport {
  status: 'REPORTED' | 'WARN' | 'UNCLASSIFIED';
  grid: [number, number];
  alpha: 'alpha >= 128';
  pair_registration: string;
  unowned_registration: string;
  boundary: '4-neighbour unit pixel-cell edges, exact coincidence';
  pairs: SupportPair[];
  raw_pairs: RawSupportPair[];
  coverage: { measured: number; total: number };
  unowned: UnownedReading;
  reason?: string;
}

export interface MaskBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function maskBounds(width: number, height: number, mask: Mask): MaskBounds {
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (mask.data[y * width + x] === 0) continue;
    left = Math.min(left, x); top = Math.min(top, y);
    right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
  }
  return { left, top, right, bottom };
}

/**
 * Shared 4-neighbour unit pixel-cell edge geometry: calls `onSharedEdge(x, y, dx, dy)`
 * for each unit lattice segment from `(x, y)` to `(x + dx, y + dy)` where one
 * orthogonally adjacent cell is inside `over` only and the other is inside `under`
 * only, and `onOverlap?.(x, y)` for each cell inside both.
 */
export function walkSharedPairGeometry(
  width: number, height: number, under: Mask, underBounds: MaskBounds, over: Mask, overBounds: MaskBounds,
  onSharedEdge: (x: number, y: number, dx: number, dy: number) => void,
  onOverlap?: (x: number, y: number) => void,
): void {
  if (underBounds.right === 0 || overBounds.right === 0) return;
  const rawEdge = (a: number, b: number, x: number, y: number, dx: number, dy: number): void => {
    if (under.data[a] !== 0 && under.data[b] === 0 && over.data[a] === 0 && over.data[b] !== 0) {
      onSharedEdge(x, y, dx, dy);
    }
  };
  // Intersect occupied boxes before visiting pixels. The one-cell halo
  // includes touching boxes and both directions of each shared edge.
  const left = Math.max(0, underBounds.left - 1, overBounds.left - 1), top = Math.max(0, underBounds.top - 1, overBounds.top - 1);
  const right = Math.min(width, underBounds.right + 1, overBounds.right + 1), bottom = Math.min(height, underBounds.bottom + 1, overBounds.bottom + 1);
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const p = y * width + x;
    if (onOverlap !== undefined && under.data[p] !== 0 && over.data[p] !== 0) onOverlap(x, y);
    if (x + 1 < width) { rawEdge(p, p + 1, x + 1, y, 0, 1); rawEdge(p + 1, p, x + 1, y, 0, 1); }
    if (y + 1 < height) { rawEdge(p, p + width, x, y + 1, 1, 0); rawEdge(p + width, p, x, y + 1, 1, 0); }
  }
}

/** Parts are ordered back to front. A boundary segment is counted only when
 * the adjacent F cell is missing from B AND belongs to B's independent domain.
 * No dilation, inferred continuation, limit or gate is applied. */
export function supportReport(
  width: number, height: number, parts: readonly SupportPart[],
  domains: readonly SupportDomainReading[], paintedFigure: Mask | null,
  unavailableReason = 'independent support domain is unavailable',
): SupportReport {
  const check = (mask: Mask): void => {
    assertBinary('support report', mask);
    if (mask.data.length !== width * height || mask.width !== width || mask.height !== height) refuseIfAny([{ code: SUPPORT_GRID_CODE, object: 'support report mask', detail: `is ${mask.width}x${mask.height} with ${mask.data.length} cells; requires ${width}x${height} and ${width * height} cells on the native grid` }]);
  };
  for (const part of parts) check(part.mask);
  for (const domain of domains) if ('mask' in domain) check(domain.mask);
  if (paintedFigure !== null) check(paintedFigure);
  if (new Set(parts.map(p => p.name)).size !== parts.length || new Set(domains.map(d => d.part)).size !== domains.length) throw new Error('support report requires unique part and domain names');
  const bounds = parts.map(part => maskBounds(width, height, part.mask));
  const raw_pairs: RawSupportPair[] = [];
  const pairs: SupportPair[] = [];
  for (let back = 0; back < parts.length; back++) for (let front = back + 1; front < parts.length; front++) {
    const B = parts[back], F = parts[front], domain = domains.find(d => d.part === B.name);
    let rawLength = 0, overlap = 0, rx0 = width, ry0 = height, rx1 = 0, ry1 = 0;
    const include = (x: number, y: number, dx: number, dy: number): void => {
      rx0 = Math.min(rx0, x); ry0 = Math.min(ry0, y);
      rx1 = Math.max(rx1, x + dx); ry1 = Math.max(ry1, y + dy);
    };
    walkSharedPairGeometry(width, height, B.mask, bounds[back], F.mask, bounds[front],
      (x, y, dx, dy) => { rawLength++; include(x, y, dx, dy); },
      (x, y) => { overlap++; include(x, y, 1, 1); });
    if (rawLength > 0 || overlap > 0) raw_pairs.push({ ...checkRow('PART_SUPPORT_REPORT.raw_pairs', 'pair', false, [F.name, B.name]), front: F.name, back: B.name,
      boundary_length_px: rawLength, box: [rx0, ry0, rx1 - rx0, ry1 - ry0], overlap_area_px: overlap,
      classification: 'ownership unknown, unclassified' });
    if (domain === undefined || !('mask' in domain)) {
      pairs.push({ ...checkRow('PART_SUPPORT_REPORT.pairs', 'pair', false, [F.name, B.name]), front: F.name, back: B.name, status: 'unavailable', reason: `${B.name}: ${domain === undefined ? unavailableReason : domain.reason}`, boundary_length_px: null, box: null, continuation_candidate_area_px: null });
      continue;
    }
    let length = 0, area = 0, x0 = width, y0 = height, x1 = 0, y1 = 0;
    const edge = (a: number, b: number, x: number, y: number, dx: number, dy: number): void => {
      if (B.mask.data[a] === 0 || B.mask.data[b] !== 0 || F.mask.data[a] !== 0 || F.mask.data[b] === 0 || domain.mask.data[a] === 0 || domain.mask.data[b] === 0) return;
      length++;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + dx); y1 = Math.max(y1, y + dy);
    };
    const { left, top, right, bottom } = bounds[front]; // Right/down edges can start before the front box.
    for (let y = Math.max(0, top - 1); y < bottom; y++) for (let x = Math.max(0, left - 1); x < right; x++) {
      const p = y * width + x, here = F.mask.data[p];
      if (here !== 0 && domain.mask.data[p] !== 0 && B.mask.data[p] === 0) area++;
      if (x + 1 < width && here !== F.mask.data[p + 1]) { edge(p, p + 1, x + 1, y, 0, 1); edge(p + 1, p, x + 1, y, 0, 1); }
      if (y + 1 < height && here !== F.mask.data[p + width]) { edge(p, p + width, x, y + 1, 1, 0); edge(p + width, p, x, y + 1, 1, 0); }
    }
    pairs.push({ ...checkRow('PART_SUPPORT_REPORT.pairs', 'pair', length > 0, [F.name, B.name]), front: F.name, back: B.name, status: 'measured', boundary_length_px: length,
      box: length === 0 ? null : [x0, y0, x1 - x0, y1 - y0], continuation_candidate_area_px: area });
  }
  const unowned = unownedSupport(width, height, parts, paintedFigure);
  return { status: pairs.some(p => (p.boundary_length_px ?? 0) > 0) || (unowned.area_px ?? 0) > 0 ? 'WARN' : pairs.some(p => p.status === 'measured') ? 'REPORTED' : 'UNCLASSIFIED',
    grid: [width, height], alpha: 'alpha >= 128', pair_registration: 'caller-supplied native masks', unowned_registration: 'caller-supplied native masks', boundary: '4-neighbour unit pixel-cell edges, exact coincidence',
    pairs, raw_pairs, coverage: { measured: pairs.filter(p => p.status === 'measured').length, total: pairs.length }, unowned };
}

/** Painted cells outside the supplied actual setup union, including open edges. */
export function unownedSupport(width: number, height: number, parts: readonly SupportPart[], paintedFigure: Mask | null): UnownedReading {
  let unowned: UnownedReading = { status: 'unavailable', reason: 'source painting and its painted silhouette are unavailable; supply --source', area_px: null, regions: [] };
  if (paintedFigure !== null) {
    const missing = paintedFigure.data.slice();
    for (const part of parts) for (let p = 0; p < missing.length; p++) if (part.mask.data[p] !== 0) missing[p] = 0;
    const regions = connectedComponents({ width, height, data: missing }, 4).stats.slice(1).map(s => ({ ...checkRow('PART_SUPPORT_REPORT.unowned.regions', 'rig', true, []), box: [s.left, s.top, s.width, s.height] as SupportBox, area_px: s.area }));
    unowned = { status: 'measured', area_px: regions.reduce((sum, r) => sum + r.area_px, 0), regions };
  }
  return unowned;
}

export function supportLines(report: SupportReport): string[] {
  const classified = report.raw_pairs.filter(raw => report.pairs.some(pair => pair.back === raw.back && pair.front === raw.front && pair.status === 'measured')).length;
  return [`${COINCIDE_LINE}: ${report.status} — ${report.raw_pairs.length} pairs adjacent, ${classified} classified${report.coverage.measured === 0 ? ' (no extent witness)' : ''}; ${report.coverage.measured} of ${report.coverage.total} pairs measured; pairs on ${report.pair_registration}; unowned on ${report.unowned_registration}${report.reason === undefined ? '' : `; ${report.reason}`}`,
    ...report.raw_pairs.map(p => `${COINCIDE_LINE}: back "${p.back}" front "${p.front}" shared boundary ${p.boundary_length_px} px, box ${JSON.stringify(p.box)}, overlap ${p.overlap_area_px} px — ${p.classification}`),
    ...report.pairs.map(p => `${COINCIDE_LINE}: back "${p.back}" front "${p.front}" ${p.status} — ${p.status === 'unavailable' ? p.reason : `boundary ${p.boundary_length_px} px, box ${JSON.stringify(p.box)}, continuation candidate ${p.continuation_candidate_area_px} px`}`),
    `${COINCIDE_LINE}: unowned ${report.unowned.status} — ${report.unowned.status === 'unavailable' ? report.unowned.reason : `${report.unowned.area_px} px, ${report.unowned.regions.length} regions`}`,
    ...report.unowned.regions.map(r => `${COINCIDE_LINE}: unowned box ${JSON.stringify(r.box)}, area ${r.area_px} px`)];
}

export interface SetupSeamPiece {
  slot: string;
  /** Sampled alpha bytes (0..255) on the native setup grid, width * height row-major. */
  alpha: Uint8Array;
}

export interface SetupSeamTransmissionRow extends CheckRowLabels {
  under: string;
  over: string;
  longest_lighter_run_px: number;
  lighter_px: number;
  world_box: [number, number, number, number];
  edge_length_px: number;
  sampled_px: number;
  painting_eligible_px: number;
  darker_px: number;
  worst_transmission: number;
}

export interface SetupSeamTransmissionReport {
  status: 'REPORTED';
  rows: SetupSeamTransmissionRow[];
}

interface LatticeSegment {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  mx2: number;
  my2: number;
}

function sharesEndpoint(a: LatticeSegment, b: LatticeSegment): boolean {
  return (
    (a.x0 === b.x0 && a.y0 === b.y0) ||
    (a.x0 === b.x1 && a.y0 === b.y1) ||
    (a.x1 === b.x0 && a.y1 === b.y0) ||
    (a.x1 === b.x1 && a.y1 === b.y1)
  );
}

function longestLighterRunPx(
  width: number, height: number, segments: readonly LatticeSegment[],
  lighterSamples: readonly number[], sampleSeg: Int32Array,
): number {
  if (lighterSamples.length === 0) return 0;
  const occupied = new Uint8Array(segments.length);
  for (const p of lighterSamples) {
    const px = p % width, py = Math.floor(p / width);
    const cx2 = 2 * px + 1, cy2 = 2 * py + 1;
    let bestSeg = 0, bestD2 = Infinity;
    for (let s = 0; s < segments.length; s++) {
      const dx2 = cx2 - segments[s].mx2, dy2 = cy2 - segments[s].my2;
      const d2 = dx2 * dx2 + dy2 * dy2;
      if (d2 < bestD2) { bestD2 = d2; bestSeg = s; }
    }
    sampleSeg[p] = bestSeg;
    occupied[bestSeg] = 1;
  }
  const adj: number[][] = Array.from({ length: segments.length }, () => []);
  for (const p of lighterSamples) {
    const px = p % width, py = Math.floor(p / width);
    const sa = sampleSeg[p];
    const y0 = Math.max(0, py - 1), y1 = Math.min(height - 1, py + 1);
    const x0 = Math.max(0, px - 1), x1 = Math.min(width - 1, px + 1);
    for (let ny = y0; ny <= y1; ny++) for (let nx = x0; nx <= x1; nx++) {
      if (nx === px && ny === py) continue;
      const sb = sampleSeg[ny * width + nx];
      if (sb < 0 || sa === sb || !sharesEndpoint(segments[sa], segments[sb])) continue;
      if (!adj[sa].includes(sb)) adj[sa].push(sb);
      if (!adj[sb].includes(sa)) adj[sb].push(sa);
    }
  }
  for (const p of lighterSamples) sampleSeg[p] = -1;
  let best = 1;
  const compSeen = new Uint8Array(segments.length);
  const visited = new Uint8Array(segments.length);
  const inReach = new Uint8Array(segments.length);
  for (let root = 0; root < segments.length; root++) {
    if (occupied[root] === 0 || compSeen[root] !== 0) continue;
    const comp: number[] = [root];
    compSeen[root] = 1;
    for (let head = 0; head < comp.length; head++) {
      for (const nb of adj[comp[head]]) {
        if (compSeen[nb] === 0) { compSeen[nb] = 1; comp.push(nb); }
      }
    }
    if (comp.length <= best) continue;
    if (comp.every(v => adj[v].length <= 2)) { best = comp.length; continue; }
    const dfs = (u: number, runLen: number): void => {
      if (runLen > best) best = runLen;
      if (best === comp.length) return;
      const next = adj[u].filter(w => visited[w] === 0);
      if (next.length === 0) return;
      if (next.length === 1) {
        const w = next[0];
        visited[w] = 1;
        dfs(w, runLen + 1);
        visited[w] = 0;
        return;
      }
      const reach: number[] = [];
      for (const w of next) { inReach[w] = 1; reach.push(w); }
      for (let head = 0; head < reach.length; head++) {
        for (const nb of adj[reach[head]]) {
          if (visited[nb] === 0 && inReach[nb] === 0) { inReach[nb] = 1; reach.push(nb); }
        }
      }
      let deadEnds = 0;
      for (const r of reach) {
        let deg = 0;
        for (const nb of adj[r]) if (nb === u || inReach[nb] === 1) deg++;
        if (deg <= 1) deadEnds++;
      }
      for (const r of reach) inReach[r] = 0;
      if (runLen + reach.length - Math.max(0, deadEnds - 1) <= best) return;
      for (const w of next) {
        visited[w] = 1;
        dfs(w, runLen + 1);
        visited[w] = 0;
        if (best === comp.length) return;
      }
    };
    for (const start of comp) {
      if (best === comp.length) break;
      visited[start] = 1;
      dfs(start, 1);
      visited[start] = 0;
    }
  }
  return best;
}

/**
 * Setup seam transmission reading (#1634): for every ordered (under, over) pair
 * of normal-blend drawn pieces, measures shared alpha>=128 unit lattice edges,
 * the <=2 px Euclidean band around their midpoints, raw pair transmission,
 * lighter/darker samples against local painting luminance variation, and the
 * longest non-repeating lighter segment run.
 */
export function setupSeamTransmission(
  stage: { x: number; y: number; width: number; height: number },
  pieces: readonly SetupSeamPiece[],
  composite: { width: number; height: number; data: ArrayLike<number> },
  painting: { width: number; height: number; data: ArrayLike<number> },
): SetupSeamTransmissionReport {
  const W = stage.width, H = stage.height, n = W * H;
  if (!Number.isSafeInteger(W) || !Number.isSafeInteger(H) || W <= 0 || H <= 0 ||
    composite.width !== W || composite.height !== H || composite.data.length !== n * 4 ||
    painting.width !== W || painting.height !== H || painting.data.length !== n * 4 ||
    pieces.some(piece => piece.alpha.length !== n)) {
    throw new Error(`setup seam transmission requires ${W}x${H} composite, painting and piece alpha grids`);
  }
  const compLum = new Float64Array(n);
  const paintLum = new Float64Array(n);
  const paintOpaque = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const q = p * 4;
    compLum[p] = 0.2126 * composite.data[q] + 0.7152 * composite.data[q + 1] + 0.0722 * composite.data[q + 2];
    paintLum[p] = 0.2126 * painting.data[q] + 0.7152 * painting.data[q + 1] + 0.0722 * painting.data[q + 2];
    if (painting.data[q + 3] === 255) paintOpaque[p] = 1;
  }
  const eligible = new Uint8Array(n);
  const pixelState = new Int8Array(n);
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - 1), y1 = Math.min(H - 1, y + 1);
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (paintOpaque[p] === 0) continue;
      const x0 = Math.max(0, x - 1), x1 = Math.min(W - 1, x + 1);
      let hasOpaqueNeighbour = false, variation = 0;
      const lum = paintLum[p];
      for (let ny = y0; ny <= y1; ny++) for (let nx = x0; nx <= x1; nx++) {
        if (nx === x && ny === y) continue;
        const np = ny * W + nx;
        if (paintOpaque[np] === 0) continue;
        hasOpaqueNeighbour = true;
        const d = Math.abs(lum - paintLum[np]);
        if (d > variation) variation = d;
      }
      if (!hasOpaqueNeighbour) continue;
      eligible[p] = 1;
      const delta = compLum[p] - lum;
      if (delta > variation) pixelState[p] = 1;
      else if (delta < -variation) pixelState[p] = -1;
    }
  }
  const masks: Mask[] = pieces.map(piece => {
    const data = new Uint8Array(n);
    for (let p = 0; p < n; p++) if (piece.alpha[p] >= 128) data[p] = 1;
    return { width: W, height: H, data };
  });
  const bounds = masks.map(mask => maskBounds(W, H, mask));
  const stamp = new Int32Array(n);
  const sampleSeg = new Int32Array(n).fill(-1);
  let pairStamp = 0;
  const zero = (v: number): number => (v === 0 ? 0 : v);
  const rows: SetupSeamTransmissionRow[] = [];
  for (let u = 0; u < pieces.length; u++) for (let o = u + 1; o < pieces.length; o++) {
    const segments: LatticeSegment[] = [];
    walkSharedPairGeometry(W, H, masks[u], bounds[u], masks[o], bounds[o], (x, y, dx, dy) => {
      segments.push({ x0: x, y0: y, x1: x + dx, y1: y + dy, mx2: 2 * x + dx, my2: 2 * y + dy });
    });
    if (segments.length === 0) continue;
    segments.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0 || a.y1 - b.y1 || a.x1 - b.x1);
    pairStamp++;
    const band: number[] = [];
    for (let s = 0; s < segments.length; s++) {
      const seg = segments[s];
      const pxMin = Math.max(0, Math.floor(seg.mx2 / 2 - 2)), pxMax = Math.min(W - 1, Math.ceil(seg.mx2 / 2 + 2));
      const pyMin = Math.max(0, Math.floor(seg.my2 / 2 - 2)), pyMax = Math.min(H - 1, Math.ceil(seg.my2 / 2 + 2));
      for (let py = pyMin; py <= pyMax; py++) {
        const dy2 = 2 * py + 1 - seg.my2;
        const dySq = dy2 * dy2;
        if (dySq > 16) continue;
        for (let px = pxMin; px <= pxMax; px++) {
          const dx2 = 2 * px + 1 - seg.mx2;
          if (dx2 * dx2 + dySq > 16) continue;
          const p = py * W + px;
          if (stamp[p] !== pairStamp) { stamp[p] = pairStamp; band.push(p); }
        }
      }
    }
    let minCellX = W, maxCellX = 0, minCellY = H, maxCellY = 0;
    let painting_eligible_px = 0, lighter_px = 0, darker_px = 0, worstTrans = 0;
    const lighterSamples: number[] = [];
    const underAlpha = pieces[u].alpha, overAlpha = pieces[o].alpha;
    for (let i = 0; i < band.length; i++) {
      const p = band[i];
      const px = p % W, py = Math.floor(p / W);
      if (px < minCellX) minCellX = px;
      if (px + 1 > maxCellX) maxCellX = px + 1;
      if (py < minCellY) minCellY = py;
      if (py + 1 > maxCellY) maxCellY = py + 1;
      const trans = (1 - overAlpha[p] / 255) * (1 - underAlpha[p] / 255);
      if (trans > worstTrans) worstTrans = trans;
      if (eligible[p] === 1) {
        painting_eligible_px++;
        const st = pixelState[p];
        if (st === 1) { lighter_px++; lighterSamples.push(p); }
        else if (st === -1) darker_px++;
      }
    }
    if (lighterSamples.length === 0) continue;
    const longest_lighter_run_px = longestLighterRunPx(W, H, segments, lighterSamples, sampleSeg);
    if (longest_lighter_run_px < 1) continue;
    const under = pieces[u].slot, over = pieces[o].slot;
    const world_box: [number, number, number, number] = [
      zero(stage.x + minCellX),
      zero(stage.y + cropToSpineY(maxCellY, H)),
      zero(stage.x + maxCellX),
      zero(stage.y + cropToSpineY(minCellY, H)),
    ];
    const worstRound = Number(worstTrans.toFixed(6));
    rows.push({
      under,
      over,
      longest_lighter_run_px,
      lighter_px,
      world_box,
      edge_length_px: segments.length,
      sampled_px: band.length,
      painting_eligible_px,
      darker_px,
      worst_transmission: worstRound === 0 ? 0 : worstRound,
      ...checkRow('SETUP_SEAM_TRANSMISSION.rows', 'pair', false, [under, over]),
    });
  }
  rows.sort((a, b) =>
    b.longest_lighter_run_px - a.longest_lighter_run_px ||
    (a.under < b.under ? -1 : a.under > b.under ? 1 : 0) ||
    (a.over < b.over ? -1 : a.over > b.over ? 1 : 0));
  return { status: 'REPORTED', rows };
}

export function setupSeamTransmissionLine(report: SetupSeamTransmissionReport): string {
  if (report.rows.length === 0) return `  REPORTED  ${SETUP_SEAM_TRANSMISSION_LINE}: no shared edge has a lighter run`;
  const top = report.rows[0];
  const [x0, y0, x1, y1] = top.world_box;
  return `  REPORTED  ${SETUP_SEAM_TRANSMISSION_LINE}: under "${top.under}", over "${top.over}" — longest lighter run ${top.longest_lighter_run_px} px, ${top.lighter_px} lighter px, world box [${x0}, ${y0}, ${x1}, ${y1}]; ${top.edge_length_px} shared edge px, ${top.sampled_px} sampled px, worst pair transmission ${top.worst_transmission.toFixed(6)}; ${report.rows.length} pair(s) have a lighter run`;
}
