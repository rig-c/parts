import { EDGE_RADIUS, EDGE_OWNER_ALPHA, EDGE_CONTRAST, type PaintingEdgeOptions, type PaintingEdgeSkips } from './paintingedges-contract.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers-model.ts';
import type { Raster } from './raster/types.ts';

/** Chebyshev distance to the nearest set pixel, capped at `cap` (two-pass, exact for the 8-neighbour metric). */
function chebyshev(set: Uint8Array, W: number, H: number, cap: number): Uint8Array {
  const d = new Uint8Array(W * H).fill(cap);
  for (let p = 0; p < W * H; p++) if (set[p] === 1) d[p] = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      let v = d[p];
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, d[p - 1] + 1);
      if (y > 0) {
        v = Math.min(v, d[p - W] + 1);
        if (x > 0) v = Math.min(v, d[p - W - 1] + 1);
        if (x < W - 1) v = Math.min(v, d[p - W + 1] + 1);
      }
      d[p] = Math.min(v, cap);
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const p = y * W + x;
      let v = d[p];
      if (v === 0) continue;
      if (x < W - 1) v = Math.min(v, d[p + 1] + 1);
      if (y < H - 1) {
        v = Math.min(v, d[p + W] + 1);
        if (x < W - 1) v = Math.min(v, d[p + W + 1] + 1);
        if (x > 0) v = Math.min(v, d[p + W - 1] + 1);
      }
      d[p] = Math.min(v, cap);
    }
  }
  return d;
}

function maxChannel(a: Uint8ClampedArray, i: number, c: readonly number[]): number {
  return Math.max(Math.abs(a[i] - c[0]), Math.abs(a[i + 1] - c[1]), Math.abs(a[i + 2] - c[2]));
}

/** Lower median of a list of integers (sorted copy; deterministic). */
function median(v: number[]): number {
  const s = v.slice().sort((a, b) => a - b);
  return s[(s.length - 1) >> 1];
}

export interface Decision {
  p: number;
  front: number;
  behind: number;
  /** FRONT's coverage read off the painting (0..255, before the ring rule), and FRONT's own alpha there before the step. */
  matte: number;
  own: number;
  /** Which side of See-through's half-coverage line p is on (FRONT-owned or not), and its distance to the other owner. */
  inside: boolean;
  ring: number;
  cb: [number, number, number];
}


/** Read the original stack through the ring rule before planning any writes. */
export function estimateCoverage(parts: Raster[], srcr: Raster, options: PaintingEdgeOptions) {
  const { width: W, height: H } = srcr;
  const { visibility } = options;
  const n = parts.length;
  const R = EDGE_RADIUS;
  const cap = 2 * R + 2;
  const busy = options.ground === 'busy';
  const declaredFigure = busy ? options.declaredFigure : undefined;
  const preSupport = declaredFigure === undefined ? undefined : parts.map(part => {
    const support = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) support[p] = part.data[p * 4 + 3] > 0 ? 1 : 0;
    return support;
  });
  /** A part's support before the step: where its own alpha is above 0. */
  const supports = (i: number, p: number): boolean => parts[i].data[p * 4 + 3] > 0;
  const owner = (n > 0x8000 ? new Int32Array(W * H) : new Int16Array(W * H)).fill(-1);
  for (let p = 0; p < W * H; p++) {
    for (let i = n - 1; i >= 0; i--) {
      if (parts[i].data[p * 4 + 3] > EDGE_OWNER_ALPHA) {
        owner[p] = i;
        break;
      }
    }
  }
  const fill: Array<[number, number]> = [];
  const near: Uint8Array[] = [];
  // A painted pixel no part covers goes to the nearest part (ties to the one drawn in front); farther than the cap, it stays background.
  {
    for (let k = 0; k < n; k++) {
      const set = new Uint8Array(W * H);
      for (let p = 0; p < W * H; p++) if (owner[p] === k) set[p] = 1;
      near.push(chebyshev(set, W, H, cap));
    }
    for (let p = 0; p < W * H; p++) {
      if (owner[p] !== -1 || options.painted[p] !== 1) continue;
      // Busy ground: only where two parts' supports meet, and only to a part whose support holds the pixel.
      if (busy) {
        let holders = 0;
        for (let k = 0; k < n && holders < 2; k++) if (supports(k, p)) holders++;
        if (holders < 2) continue;
      }
      let best = -1;
      let bd = cap;
      for (let k = n - 1; k >= 0; k--) if (near[k][p] < bd && (!busy || supports(k, p))) { best = k; bd = near[k][p]; }
      if (best >= 0) fill.push([p, best]);
    }
    for (const [p, k] of fill) owner[p] = k;
  }
  // Distance to each owner, the background at index n.
  const dist: Uint8Array[] = [];
  for (let k = 0; k <= n; k++) {
    const set = new Uint8Array(W * H);
    const label = k === n ? -1 : k;
    let any = false;
    for (let p = 0; p < W * H; p++) {
      if (owner[p] === label) {
        set[p] = 1;
        any = true;
      }
    }
    dist.push(any ? chebyshev(set, W, H, cap) : new Uint8Array(W * H).fill(cap));
  }
  const distOf = (label: number): Uint8Array => dist[label < 0 ? n : label];
  const skipped: PaintingEdgeSkips = { cover: 0, contrast: 0, locked: 0, noBehind: 0, pieces: 0, mix: 0, support: 0 };
  const decisions: Decision[] = [];
  const locked = new Uint8Array(W * H);
  let resolved = 0;
  let unseparated = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      const a = owner[p];
      // The nearest other owner within R; ties to the one drawn in front (the background is behind every part).
      let b = -2;
      let bd = R + 1;
      for (let k = n; k >= 0; k--) {
        const label = k === n ? -1 : k;
        if (label === a) continue;
        const d = dist[k][p];
        if (d < bd || (d === bd && b !== -2 && label > b)) {
          if (d <= R) {
            b = label;
            bd = d;
          }
        }
      }
      if (b === -2) continue;
      const front = Math.max(a, b);
      const behind = Math.min(a, b);
      // Coverage the two-layer model cannot carry: anything in front of FRONT, or between BEHIND and FRONT.
      let covered = false;
      for (let j = behind + 1; j < n && !covered; j++) if (j !== front && parts[j].data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) covered = true;
      if (covered) {
        skipped.cover++;
        continue;
      }
      if (
        !options.editable[front] ||
        (behind >= 0 && !options.editable[behind]) ||
        options.keep?.[front]?.data[p] === 1 ||
        (behind >= 0 && options.keep?.[behind]?.data[p] === 1) ||
        options.feathered?.[front]?.data[p] === 1 ||
        (behind >= 0 && options.feathered?.[behind]?.data[p] === 1) ||
        (behind >= 0 && options.movingPair?.(front, behind) === true)
      ) {
        locked[p] = 1;
        skipped.locked++;
        continue;
      }
      const df = distOf(front);
      const db = distOf(behind);
      // BEHIND's and FRONT's window pixels farthest from the other: the two sides least likely to be the edge itself.
      let farB = -1;
      let farF = -1;
      const sideB: number[] = [];
      const sideF: number[] = [];
      for (let qy = Math.max(0, y - R); qy <= Math.min(H - 1, y + R); qy++) {
        for (let qx = Math.max(0, x - R); qx <= Math.min(W - 1, x + R); qx++) {
          const q = qy * W + qx;
          if (owner[q] === behind) {
            if (df[q] > farB) {
              farB = df[q];
              sideB.length = 0;
            }
            if (df[q] === farB) sideB.push(q);
          } else if (owner[q] === front) {
            if (db[q] > farF) {
              farF = db[q];
              sideF.length = 0;
            }
            if (db[q] === farF) sideF.push(q);
          }
        }
      }
      if (sideB.length === 0) {
        skipped.noBehind++;
        continue;
      }
      const channel = (c: number): number[] => sideB.map((q) => srcr.data[q * 4 + c]);
      const cb = [median(channel(0)), median(channel(1)), median(channel(2))];
      // The front reference: the window's FRONT-owned pixel farthest from Cb (max channel), first in scan order on a tie.
      let contrast = 0;
      let ref = -1;
      for (let qy = Math.max(0, y - R); qy <= Math.min(H - 1, y + R); qy++) {
        for (let qx = Math.max(0, x - R); qx <= Math.min(W - 1, x + R); qx++) {
          const q = qy * W + qx;
          if (owner[q] !== front) continue;
          const c = maxChannel(srcr.data, q * 4, cb);
          if (c > contrast) {
            contrast = c;
            ref = q;
          }
        }
      }
      // Every pixel's position along Cb -> Cf, as an integer dot product.
      const axis = ref < 0 ? [0, 0, 0] : [0, 1, 2].map((c) => srcr.data[ref * 4 + c] - cb[c]);
      const along = (q: number): number => (srcr.data[q * 4] - cb[0]) * axis[0] + (srcr.data[q * 4 + 1] - cb[1]) * axis[1] + (srcr.data[q * 4 + 2] - cb[2]) * axis[2];
      if (ref < 0 || contrast < EDGE_CONTRAST) {
        skipped.contrast++;
        continue;
      }
      // The trimap: BEHIND's far side reads 0 up to its highest position, FRONT's far side 1 from its lowest.
      // Where the two far sides do not separate along the axis (a side is all edge, or the texture overlaps), Cb and Cf themselves.
      const sideLo = Math.max(...sideB.map(along));
      const sideHi = sideF.length === 0 ? -Infinity : Math.min(...sideF.map(along));
      const separate = sideHi > sideLo;
      if (!separate) unseparated++;
      // Busy ground: a pixel on BEHIND's side is read only where it is a mix of Cb and Cf (its distance, max channel, from
      // the nearest point of the segment Cb..Cf within half the contrast floor); a ground of many colours is not Cb.
      if (busy && a !== front) {
        const ax2 = axis[0] * axis[0] + axis[1] * axis[1] + axis[2] * axis[2];
        const t = Math.min(1, Math.max(0, along(p) / ax2));
        const off = Math.max(...[0, 1, 2].map((c) => Math.abs(srcr.data[p * 4 + c] - (cb[c] + t * axis[c]))));
        if (2 * off > EDGE_CONTRAST) {
          skipped.mix++;
          continue;
        }
      }
      const lo = separate ? sideLo : 0;
      const hi = separate ? sideHi : along(ref);
      resolved++;
      let matte = Math.round((255 * Math.min(hi - lo, Math.max(0, along(p) - lo))) / (hi - lo));
      // On FRONT's side of the line, a colour FRONT itself holds deeper in (within half the contrast floor, and nearer FRONT than
      // BEHIND) is FRONT's interior — a light lining, a highlight — not a mix with BEHIND, however it falls along the axis.
      const gradedSilhouette = behind === -1 && matte >= 16 && matte <= 239;
      if (a === front && matte < 255 && !gradedSilhouette) {
        let dF = Infinity;
        let dFdeep = Infinity;
        for (let qy = Math.max(0, y - R); qy <= Math.min(H - 1, y + R); qy++) {
          for (let qx = Math.max(0, x - R); qx <= Math.min(W - 1, x + R); qx++) {
            const q = qy * W + qx;
            if (q === p || owner[q] !== front) continue;
            const d = Math.max(Math.abs(srcr.data[q * 4] - srcr.data[p * 4]), Math.abs(srcr.data[q * 4 + 1] - srcr.data[p * 4 + 1]), Math.abs(srcr.data[q * 4 + 2] - srcr.data[p * 4 + 2]));
            dF = Math.min(dF, d);
            if (db[q] >= 2) dFdeep = Math.min(dFdeep, d);
          }
        }
        const dOwn = dFdeep === Infinity ? dF : dFdeep;
        let dB = Infinity;
        for (const q of sideB) dB = Math.min(dB, Math.max(Math.abs(srcr.data[q * 4] - srcr.data[p * 4]), Math.abs(srcr.data[q * 4 + 1] - srcr.data[p * 4 + 1]), Math.abs(srcr.data[q * 4 + 2] - srcr.data[p * 4 + 2])));
        if (2 * dOwn <= EDGE_CONTRAST && dOwn < dB) matte = 255;
      }
      const own = parts[front].data[p * 4 + 3];
      decisions.push({ p, front, behind, matte, own, inside: a === front, ring: bd, cb: [cb[0], cb[1], cb[2]] });
    }
  }
  // The ring rule (see the invariant above), resolved ring by ring, the outer ring before the inner one.
  const at = new Int32Array(W * H).fill(-1);
  decisions.forEach((q, k) => { at[q.p] = k; });
  const alphaOf = new Int16Array(decisions.length);
  const alphaMaterials = visibility === undefined ? undefined : new Uint32Array(decisions.length);
  const stage = (q: Decision): number => (q.inside ? 2 * q.ring : 2 * q.ring - 1);
  const order = decisions.map((_, k) => k).sort((u, v) => stage(decisions[u]) - stage(decisions[v]) || u - v);
  /** The greatest coverage already resolved for the same FRONT among p's 8 neighbours on the given side and ring. */
  const neighbours = (q: Decision, inside: boolean, ring: number): [number, number] => {
    let best = 0, material = 0;
    const x = q.p % W;
    const y = (q.p - x) / W;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if ((dx === 0 && dy === 0) || nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = at[ny * W + nx];
        if (j < 0 || decisions[j].front !== q.front || decisions[j].inside !== inside || decisions[j].ring !== ring) continue;
        if (alphaOf[j] > best) {
          best = alphaOf[j];
          material = alphaMaterials?.[j] ?? 0;
        } else if (alphaOf[j] === best && alphaMaterials !== undefined && best > 0) {
          material = visibility!.union(material, alphaMaterials[j]);
        }
      }
    }
    return [best, material];
  };
  for (const k of order) {
    const q = decisions[k];
    let alpha = q.matte, material = 0;
    const take = (other: number, from: number, prefer: boolean): void => {
      if (prefer) { alpha = other; material = from; }
      else if (other === alpha && visibility !== undefined) material = visibility.union(material, from);
    };
    if (q.inside && q.ring > 1) take(q.own, visibility?.sample(parts[q.front], q.p)[1] ?? 0, q.own > alpha);
    else if (q.inside) {
      const [adjacent, from] = neighbours(q, false, 1);
      take(adjacent, from, adjacent > alpha);
      if (busy && q.behind === -1) take(q.own, visibility?.sample(parts[q.front], q.p)[1] ?? 0, q.own > alpha);
    } else if (q.ring > 1) {
      const [adjacent, from] = neighbours(q, false, q.ring - 1);
      take(adjacent, from, adjacent < alpha);
    }
    if (alpha <= OPAQUE_ALPHA_ABOVE) alpha = 0;
    else if (alpha >= 255 - OPAQUE_ALPHA_ABOVE) alpha = 255;
    alphaOf[k] = alpha;
    if (alphaMaterials !== undefined) alphaMaterials[k] = material;
  }
  return { busy, declaredFigure, preSupport, supports, fill, near, cap, skipped, decisions, locked,
    resolved, unseparated, alphaOf, alphaMaterials };
}
