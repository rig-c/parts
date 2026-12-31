import { connectedComponents } from './raster/components.ts';
import { dilate } from './raster/morph.ts';
import { type Mask, newMask } from './raster/types.ts';
import { pyRound } from './round.ts';

/**
 * Issue #445: one visible hair mass on a side (`r`: `x < axis`, `l`: `x >= axis`)
 * of the back-hair part's alpha below the root row.
 */
export interface BackHairMass {
  side: 'r' | 'l';
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  area: number;
  mask: Mask;
}

/**
 * Issue #445: the visible hair masses on one side of the eye axis (`r`: `x < axis`,
 * `l`: `x >= axis`) — 8-connected components of the back-hair part's alpha below
 * the root row (`y > y0`, after any undivided crown rows above `shoulderLine` that
 * bridge continuously across `axis`, with row `y0` attached when a component touches
 * `y0` at `y0 + 1`), merged when an above-shoulder crown/nape remnant sits beside a
 * hanging tail on that side or when two components touch within one grid cell
 * (`grid` px), sorted left-to-right by `minX`.
 */
export function backHairMasses(mask: Mask, side: 'r' | 'l', axis: number, y0: number, shoulderLine: number, grid: number): BackHairMass[] {
  const W = mask.width;
  const H = mask.height;
  const onSide = (x: number): boolean => (side === 'r' ? x < axis : x >= axis);
  const axL = Math.max(0, Math.floor(axis) - 1);
  const axR = Math.min(W - 1, Math.floor(axis));
  let yStart = Math.max(0, y0 + 1);
  const shoulderRow = Math.min(H, Math.floor(shoulderLine));
  while (yStart < shoulderRow && mask.data[yStart * W + axL] !== 0 && mask.data[yStart * W + axR] !== 0) {
    yStart++;
  }
  const hasAnyFrom = (yFrom: number): boolean => {
    for (let y = yFrom; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (onSide(x) && mask.data[y * W + x] !== 0) return true;
      }
    }
    return false;
  };
  if (!hasAnyFrom(yStart)) yStart = Math.max(0, y0 + 1);
  const sub = newMask(W, H);
  for (let y = yStart; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (onSide(x) && mask.data[y * W + x] !== 0) sub.data[y * W + x] = 1;
    }
  }
  const cc = connectedComponents(sub, 8);
  const comps: Array<{ minX: number; maxX: number; minY: number; maxY: number; area: number; mask: Mask }> = [];
  for (let i = 1; i < cc.count; i++) {
    const st = cc.stats[i];
    const m = newMask(W, H);
    let minX = st.left;
    let maxX = st.left + st.width - 1;
    let minY = st.top;
    const maxY = st.top + st.height - 1;
    let area = st.area;
    for (let y = st.top; y <= maxY; y++) {
      for (let x = st.left; x <= maxX; x++) {
        if (cc.labels[y * W + x] === i) m.data[y * W + x] = 1;
      }
    }
    if (yStart === y0 + 1 && minY === y0 + 1 && y0 >= 0 && y0 < H) {
      let touched = false;
      for (let x = 0; x < W; x++) {
        if (!onSide(x) || mask.data[y0 * W + x] === 0) continue;
        if (
          m.data[(y0 + 1) * W + x] !== 0 ||
          (x > 0 && m.data[(y0 + 1) * W + (x - 1)] !== 0) ||
          (x + 1 < W && m.data[(y0 + 1) * W + (x + 1)] !== 0)
        ) {
          m.data[y0 * W + x] = 1;
          touched = true;
        }
      }
      if (touched) {
        for (let x = 1; x < W; x++) {
          if (onSide(x) && mask.data[y0 * W + x] !== 0 && m.data[y0 * W + (x - 1)] !== 0) m.data[y0 * W + x] = 1;
        }
        for (let x = W - 2; x >= 0; x--) {
          if (onSide(x) && mask.data[y0 * W + x] !== 0 && m.data[y0 * W + (x + 1)] !== 0) m.data[y0 * W + x] = 1;
        }
        minY = y0;
        for (let x = 0; x < W; x++) {
          if (m.data[y0 * W + x] !== 0) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            area++;
          }
        }
      }
    }
    comps.push({ minX, maxX, minY, maxY, area, mask: m });
  }
  if (comps.length === 0) return [];
  const par = comps.map((_, i) => i);
  const find = ( idx: number): number => {
    let cur = idx;
    while (par[cur] !== cur) {
      par[cur] = par[par[cur]];
      cur = par[cur];
    }
    return cur;
  };
  const unite = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) par[rb] = ra;
  };
  const dilatedCache = new Map<number, Mask>();
  const dilatedOf = (idx: number): Mask => {
    let d = dilatedCache.get(idx);
    if (d === undefined) {
      d = dilate(comps[idx].mask, Math.max(1, 2 * grid + 1));
      dilatedCache.set(idx, d);
    }
    return d;
  };
  const touchesWithinGrid = (ia: number, ib: number): boolean => {
    const a = comps[ia];
    const b = comps[ib];
    if (a.maxX + grid < b.minX || b.maxX + grid < a.minX || a.maxY + grid < b.minY || b.maxY + grid < a.minY) return false;
    const da = dilatedOf(ia);
    for (let y = b.minY; y <= b.maxY; y++) {
      for (let x = b.minX; x <= b.maxX; x++) {
        if (b.mask.data[y * W + x] !== 0 && da.data[y * W + x] !== 0) return true;
      }
    }
    return false;
  };
  for (let i = 0; i < comps.length; i++) {
    for (let j = i + 1; j < comps.length; j++) {
      if (find(i) !== find(j) && touchesWithinGrid(i, j)) unite(i, j);
    }
  }
  const groups = new Map<number, typeof comps>();
  for (let i = 0; i < comps.length; i++) {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    (groups.get(r) as typeof comps).push(comps[i]);
  }
  const merged: BackHairMass[] = [];
  for (const list of groups.values()) {
    const m = newMask(W, H);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let area = 0;
    for (const c of list) {
      minX = Math.min(minX, c.minX);
      maxX = Math.max(maxX, c.maxX);
      minY = Math.min(minY, c.minY);
      maxY = Math.max(maxY, c.maxY);
      area += c.area;
      for (let y = c.minY; y <= c.maxY; y++) {
        for (let x = c.minX; x <= c.maxX; x++) {
          if (c.mask.data[y * W + x] !== 0) m.data[y * W + x] = 1;
        }
      }
    }
    merged.push({ side, minX, maxX, minY, maxY, area, mask: m });
  }
  const hanging = merged.filter((c) => c.maxY + 1 >= shoulderLine);
  const out = hanging.length > 0 ? hanging : merged;
  for (const h of out) {
    if (h.minY <= y0) {
      for (let y = Math.max(0, y0 - 12); y < h.minY; y++) {
        for (let x = h.minX; x <= h.maxX; x++) {
          if (onSide(x) && mask.data[y * W + x] !== 0) h.mask.data[y * W + x] = 1;
        }
      }
    }
  }
  if (hanging.length === 1 && hanging[0].minY <= y0) {
    const h = hanging[0];
    const upper = merged.filter((c) => c.maxY + 1 < shoulderLine);
    if (upper.length > 0) {
      const a = Math.max(0, y0 - 12);
      const b = Math.min(H, Math.max(0, y0 + 12));
      let uMinX = h.minX;
      let uMaxX = h.maxX;
      for (let yy = a; yy < b; yy++) {
        for (let x = 0; x < W; x++) {
          if (onSide(x) && mask.data[yy * W + x] !== 0) {
            uMinX = Math.min(uMinX, x);
            uMaxX = Math.max(uMaxX, x);
          }
        }
      }
      const rootMid = pyRound(uMinX + 0.5 * (uMaxX - uMinX), 0);
      if (rootMid >= h.minX && rootMid <= h.maxX) {
        for (const u of upper) {
          for (let y = u.minY; y <= u.maxY; y++) {
            for (let x = u.minX; x <= u.maxX; x++) {
              if (u.mask.data[y * W + x] !== 0) h.mask.data[y * W + x] = 1;
            }
          }
        }
        for (let y = Math.max(0, y0 - 12); y < y0; y++) {
          for (let x = 0; x < W; x++) {
            if (onSide(x) && mask.data[y * W + x] !== 0) h.mask.data[y * W + x] = 1;
          }
        }
      }
    }
  }
  out.sort((a, b) => a.minX - b.minX);
  return out;
}

/**
 * 📐 The horizontal influence reach of one back-hair tree in mesh grid cells: 4
 * (2 grid cells on each side of the trunk, issue #461).
 *
 * Under the segment weight rule `w = 1 / (d + r)^2` (`src/weights.ts`) with
 * `partGrid`'s falloff `r ≈ 0.42 * grid` and cutoff `MIN_WEIGHT = 0.03`, a
 * tree's weight relative to `d = 0` (`(r / (d + r))^2`) drops to `MIN_WEIGHT`
 * at `d = (1 / sqrt(0.03) - 1) * r = 4.7735 * 0.42 * grid = 2.0049 * grid ≈ 2 * grid`
 * on each side of the trunk — a horizontal span of `4 * grid` per tree. Beyond
 * that span a single tree leaves outer columns weighted to the static `head`
 * segment while adjacent columns move with the tree, stretching the triangles
 * across the boundary.
 */
export const BACK_HAIR_TREE_REACH_CELLS = 4;

/**
 * Opaque pixel count of a visible hair mass `m` along its own root row `m.minY`
 * (issue #461).
 */
export function backHairMassRootWidth(m: BackHairMass): number {
  const W = m.mask.width;
  const H = m.mask.height;
  if (m.minY < 0 || m.minY >= H) return 0;
  let w = 0;
  for (let x = m.minX; x <= m.maxX; x++) {
    if (m.mask.data[m.minY * W + x] !== 0) w++;
  }
  return w > 0 ? w : m.maxX - m.minX + 1;
}

/**
 * Number of trees placed inside one visible hair mass `m` on a `grid` px mesh
 * (issue #461): `max(1, floor(w / (4 * grid)) + 1)` where `w` is the mass's
 * root-row opaque width ({@link backHairMassRootWidth}).
 *
 * A narrow mass (`w < 4 * grid`) gets 1 tree; a wide undivided tail spanning
 * `4 * grid <= w < 8 * grid` gets 2 trees; `8 * grid <= w < 12 * grid` gets 3.
 */
export function backHairMassTrees(m: BackHairMass, grid: number): number {
  const step = Math.max(1, BACK_HAIR_TREE_REACH_CELLS * grid);
  const w = backHairMassRootWidth(m);
  return Math.max(1, Math.floor(w / step) + 1);
}
