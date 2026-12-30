import type { LimbSplit } from './config.ts';
import { inDisc, luma601, nearestLimb, otsuDarkMax, polylineDist2, type Pt } from './limbs-geometry.ts';

/** A forearm segment on a shared part, for {@link assignOverlappingHands} (issue #400). */
export interface ForearmShare {
  /** The limb's index in `Object.keys(limbs)`. */
  limb: number;
  /** The forearm segment's index in `limbs[limb].segments`. */
  seg: number;
  /** The elbow bone origin, in rig px. */
  elbow: Pt;
  /** The wrist bone end (`tip`), in rig px. */
  wrist: Pt;
  /** Whether pixel `(x, y)` on `limb` falls on this forearm segment (`segmentOf === seg`). */
  isSeg: (x: number, y: number) => boolean;
}

/**
 * Issue #400: when two forearm segments (`back` and `front`, in `config.limbs`
 * order so `front` is drawn over `back`) share a part, each hand's keypoint
 * region is the disc of radius `r = L / 2` about its wrist (`L` the forearm
 * bone's length), and `back`'s cuff is the line across the forearm at
 * `L - r = L / 2` from `back.elbow`. When the two wrist discs overlap, `back`'s
 * pixels past its cuff (or inside `front`'s hand disc) go to `front`'s forearm
 * in one piece so `back` ends at its cuff; and any 4-connected island on a
 * forearm piece that leaves its own hand's keypoint region goes to the other
 * forearm piece. Mutates `own` and `segOverride` in place.
 */
export function assignOverlappingHands(back: ForearmShare, front: ForearmShare, W: number, H: number, own: Int32Array, segOverride: Int32Array): void {
  const dx0 = back.wrist[0] - back.elbow[0];
  const dy0 = back.wrist[1] - back.elbow[1];
  const L0 = Math.sqrt(dx0 * dx0 + dy0 * dy0);
  const dx1 = front.wrist[0] - front.elbow[0];
  const dy1 = front.wrist[1] - front.elbow[1];
  const L1 = Math.sqrt(dx1 * dx1 + dy1 * dy1);
  if (L0 === 0 || L1 === 0) return;
  const r0 = L0 / 2;
  const r1 = L1 / 2;
  const u0x = dx0 / L0;
  const u0y = dy0 / L0;
  const cuff0 = L0 - r0;
  const proj0 = (x: number, y: number): number => (x + 0.5 - back.elbow[0]) * u0x + (y + 0.5 - back.elbow[1]) * u0y;
  const onSeg = (f: ForearmShare, p: number): boolean => own[p] === f.limb && (segOverride[p] === f.seg || (segOverride[p] === -1 && f.isSeg(p % W, Math.floor(p / W))));
  const wristsOverlap = (back.wrist[0] - front.wrist[0]) ** 2 + (back.wrist[1] - front.wrist[1]) ** 2 <= (r0 + r1) ** 2;
  if (wristsOverlap) {
    let cuffHasArt = false;
    for (let y = 0; y < H && !cuffHasArt; y++) {
      for (let x = 0; x < W && !cuffHasArt; x++) {
        if (onSeg(back, y * W + x) && proj0(x, y) <= cuff0) cuffHasArt = true;
      }
    }
    if (cuffHasArt) {
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const p = y * W + x;
          if (onSeg(back, p) && (proj0(x, y) > cuff0 || inDisc(front.wrist, r1, x, y)) && !inDisc(back.elbow, r0 / 2, x, y)) {
            own[p] = front.limb;
            segOverride[p] = front.seg;
          } else if (own[p] === back.limb && inDisc(front.wrist, r1, x, y) && !inDisc(back.elbow, r0, x, y)) {
            own[p] = front.limb;
            segOverride[p] = front.seg;
          }
        }
      }
    }
  }
  const componentsOf = (f: ForearmShare): number[][] => {
    const seen = new Uint8Array(W * H);
    const comps: number[][] = [];
    for (let p = 0; p < W * H; p++) {
      if (seen[p] === 1 || !onSeg(f, p)) continue;
      seen[p] = 1;
      const comp: number[] = [p];
      for (let h = 0; h < comp.length; h++) {
        const q = comp[h];
        const x = q % W;
        const y = (q - x) / W;
        for (const [nx, ny] of [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ]) {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const np = ny * W + nx;
          if (seen[np] === 0 && onSeg(f, np)) {
            seen[np] = 1;
            comp.push(np);
          }
        }
      }
      comps.push(comp);
    }
    return comps;
  };
  const elbowDist2 = (comp: readonly number[], elbow: Pt): number => {
    let best = Infinity;
    for (const p of comp) {
      const x = p % W;
      const y = (p - x) / W;
      const d = (x + 0.5 - elbow[0]) ** 2 + (y + 0.5 - elbow[1]) ** 2;
      if (d < best) best = d;
    }
    return best;
  };
  const backComps = componentsOf(back);
  if (backComps.length > 1) {
    let main = 0;
    let mainD = elbowDist2(backComps[0], back.elbow);
    for (let i = 1; i < backComps.length; i++) {
      const d = elbowDist2(backComps[i], back.elbow);
      if (d < mainD) {
        mainD = d;
        main = i;
      }
    }
    backComps.forEach((comp, i) => {
      if (i === main) return;
      const leavesBack = comp.some((p) => !inDisc(back.wrist, r0, p % W, Math.floor(p / W)));
      const inFront = comp.some((p) => inDisc(front.wrist, r1, p % W, Math.floor(p / W)));
      if (wristsOverlap || leavesBack || inFront) {
        for (const p of comp) {
          own[p] = front.limb;
          segOverride[p] = front.seg;
        }
      }
    });
  }
  const frontComps = componentsOf(front);
  if (frontComps.length > 1) {
    let main = 0;
    let mainD = elbowDist2(frontComps[0], front.elbow);
    for (let i = 1; i < frontComps.length; i++) {
      const d = elbowDist2(frontComps[i], front.elbow);
      if (d < mainD) {
        mainD = d;
        main = i;
      }
    }
    frontComps.forEach((comp, i) => {
      if (i === main) return;
      const leavesFront = comp.some((p) => !inDisc(front.wrist, r1, p % W, Math.floor(p / W)));
      const touchesBack = comp.some((p) => {
        const x = p % W;
        const y = (p - x) / W;
        return (
          (x > 0 && onSeg(back, p - 1)) ||
          (x + 1 < W && onSeg(back, p + 1)) ||
          (y > 0 && onSeg(back, p - W)) ||
          (y + 1 < H && onSeg(back, p + W))
        );
      });
      if (leavesFront && touchesBack) {
        for (const p of comp) {
          own[p] = back.limb;
          segOverride[p] = back.seg;
        }
      }
    });
  }
}

/**
 * Issue #446: the crossing point `[x, y]` (rig px) where two limb polylines `a`
 * and `b` cross in an X, or `null` when they do not cross. Two polylines cross
 * when a segment of `a` and a segment of `b` intersect in their interiors
 * (`0 < ta < 1` and `0 < tb < 1`), or meet at an interior joint vertex while
 * the two polylines' start-to-end chords cross in their interiors.
 */
export function limbCrossing(a: readonly Pt[], b: readonly Pt[]): Pt | null {
  if (a.length < 2 || b.length < 2) return null;
  const segHit = (p0: Pt, p1: Pt, q0: Pt, q1: Pt): { at: Pt; ta: number; tb: number } | null => {
    const dax = p1[0] - p0[0];
    const day = p1[1] - p0[1];
    const dbx = q1[0] - q0[0];
    const dby = q1[1] - q0[1];
    const denom = dax * dby - day * dbx;
    if (Math.abs(denom) <= 1e-9) return null;
    const rx = q0[0] - p0[0];
    const ry = q0[1] - p0[1];
    const ta = (rx * dby - ry * dbx) / denom;
    const tb = (rx * day - ry * dax) / denom;
    if (ta < -1e-6 || ta > 1 + 1e-6 || tb < -1e-6 || tb > 1 + 1e-6) return null;
    return { at: [p0[0] + ta * dax, p0[1] + ta * day], ta, tb };
  };
  const chordHit = segHit(a[0], a[a.length - 1], b[0], b[b.length - 1]);
  if (chordHit === null || chordHit.ta <= 1e-6 || chordHit.ta >= 1 - 1e-6 || chordHit.tb <= 1e-6 || chordHit.tb >= 1 - 1e-6) return null;
  for (let i = 0; i + 1 < a.length; i++) {
    for (let j = 0; j + 1 < b.length; j++) {
      const hit = segHit(a[i], a[i + 1], b[j], b[j + 1]);
      if (hit !== null) return hit.at;
    }
  }
  return chordHit.at;
}

/** The point on polyline `pts` nearest `(x, y)`. */
function closestOnPolyline(pts: readonly Pt[], x: number, y: number): Pt {
  if (pts.length === 1) return [pts[0][0], pts[0][1]];
  let bestD = Infinity;
  let best: Pt = [pts[0][0], pts[0][1]];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i];
    const dx = pts[i + 1][0] - ax;
    const dy = pts[i + 1][1] - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
    const qx = ax + t * dx;
    const qy = ay + t * dy;
    const d = (x - qx) ** 2 + (y - qy) ** 2;
    if (d < bestD) {
      bestD = d;
      best = [qx, qy];
    }
  }
  return best;
}

/**
 * Issue #446: assign pixels of a shared part `r` between the covering limb
 * (`coverIdx`, polyline `coverPoly`, declaring `split`) and the covered limb(s)
 * (`underIndices`, polylines `underPolys`). Mutates `own` in place.
 */
export function assignCrossedLimbs(
  coverIdx: number,
  coverPoly: readonly Pt[],
  split: LimbSplit,
  underIndices: readonly number[],
  underPolys: ReadonlyArray<readonly Pt[]>,
  r: { width: number; height: number; data: ArrayLike<number> },
  opaqueAlphaAbove: number,
  own: Int32Array,
): void {
  if (underIndices.length === 0 || coverPoly.length === 0) return;
  const W = r.width;
  const H = r.height;
  const nearestOwn = new Int32Array(own);
  const underOf = (x: number, y: number): number => underIndices[underIndices.length === 1 ? 0 : nearestLimb(underPolys, x, y)];

  if (split.line !== undefined) {
    const line = split.line;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (r.data[p * 4 + 3] === 0) continue;
        const px = x + 0.5;
        const py = y + 0.5;
        const c = closestOnPolyline(coverPoly, px, py);
        const dx = px - c[0];
        const dy = py - c[1];
        const dP = Math.sqrt(dx * dx + dy * dy);
        if (dP <= 1e-9) {
          own[p] = coverIdx;
          continue;
        }
        const ux = dx / dP;
        const uy = dy / dP;
        let hitPos: number | null = null;
        let hitNeg: number | null = null;
        for (let j = 0; j + 1 < line.length; j++) {
          const sx = line[j + 1][0] - line[j][0];
          const sy = line[j + 1][1] - line[j][1];
          const denom = ux * sy - uy * sx;
          if (Math.abs(denom) <= 1e-9) continue;
          const rx = line[j][0] - c[0];
          const ry = line[j][1] - c[1];
          const s = (rx * sy - ry * sx) / denom;
          const v = (rx * uy - ry * ux) / denom;
          if (v < -1e-6 || v > 1 + 1e-6) continue;
          if (s > 1e-6 && (hitPos === null || s < hitPos)) hitPos = s;
          else if (s < -1e-6 && (hitNeg === null || -s < hitNeg)) hitNeg = -s;
        }
        if (hitPos !== null) {
          own[p] = dP <= hitPos + 1e-9 ? coverIdx : underOf(x, y);
        } else if (hitNeg !== null) {
          own[p] = dP <= hitNeg + 1e-9 ? coverIdx : underOf(x, y);
        }
      }
    }
    return;
  }

  const hist = new Array<number>(256).fill(0);
  for (let p = 0; p < W * H; p++) {
    if (r.data[p * 4 + 3] > opaqueAlphaAbove) {
      hist[luma601(r.data[p * 4], r.data[p * 4 + 1], r.data[p * 4 + 2])]++;
    }
  }
  const strokeLumaMax = otsuDarkMax(hist);

  const hasGapAlong = (c: Pt, px: number, py: number, dP: number): boolean => {
    const steps = Math.max(1, Math.ceil(dP * 2));
    const dx = px - c[0];
    const dy = py - c[1];
    for (let s = 0; s <= steps; s++) {
      const sx = Math.min(W - 1, Math.max(0, Math.floor(c[0] + (dx * s) / steps)));
      const sy = Math.min(H - 1, Math.max(0, Math.floor(c[1] + (dy * s) / steps)));
      if (r.data[(sy * W + sx) * 4 + 3] <= opaqueAlphaAbove) return true;
    }
    return false;
  };

  let maxUncrossedHalfWidth = 0;
  let maxFallbackHalfWidth = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (r.data[p * 4 + 3] <= opaqueAlphaAbove || nearestOwn[p] !== coverIdx) continue;
      const px = x + 0.5;
      const py = y + 0.5;
      const c = closestOnPolyline(coverPoly, px, py);
      const dP = Math.sqrt((px - c[0]) ** 2 + (py - c[1]) ** 2);
      if (hasGapAlong(c, px, py, dP)) continue;
      if (dP > maxFallbackHalfWidth) maxFallbackHalfWidth = dP;
      const dUnder = Math.sqrt(Math.min(...underPolys.map((up) => polylineDist2(up, px, py))));
      if (dUnder > dP + 1.5 && dP > maxUncrossedHalfWidth) maxUncrossedHalfWidth = dP;
    }
  }
  if (maxUncrossedHalfWidth === 0) maxUncrossedHalfWidth = maxFallbackHalfWidth;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (r.data[p * 4 + 3] === 0) continue;
      const px = x + 0.5;
      const py = y + 0.5;
      const c = closestOnPolyline(coverPoly, px, py);
      const dx = px - c[0];
      const dy = py - c[1];
      const dP = Math.sqrt(dx * dx + dy * dy);
      if (dP <= 0.5) {
        own[p] = coverIdx;
        continue;
      }
      const steps = Math.max(1, Math.ceil(dP * 2));
      let hitGap = false;
      let seenFill = false;
      let inStroke = false;
      let exitedStroke = false;
      for (let s = 0; s <= steps; s++) {
        const sx = Math.min(W - 1, Math.max(0, Math.floor(c[0] + (dx * s) / steps)));
        const sy = Math.min(H - 1, Math.max(0, Math.floor(c[1] + (dy * s) / steps)));
        const sp = sy * W + sx;
        if (r.data[sp * 4 + 3] <= opaqueAlphaAbove) {
          hitGap = true;
          break;
        }
        if (strokeLumaMax !== null) {
          const l = luma601(r.data[sp * 4], r.data[sp * 4 + 1], r.data[sp * 4 + 2]);
          if (l > strokeLumaMax) {
            if (inStroke) {
              exitedStroke = true;
              break;
            }
            seenFill = true;
          } else if (seenFill) {
            inStroke = true;
          }
        }
      }
      if (hitGap) {
        own[p] = nearestOwn[p];
      } else if (strokeLumaMax !== null) {
        own[p] = !exitedStroke && dP <= maxUncrossedHalfWidth + 1e-6 ? coverIdx : underOf(x, y);
      } else {
        own[p] = dP <= maxUncrossedHalfWidth + 1e-6 ? coverIdx : underOf(x, y);
      }
    }
  }
}
