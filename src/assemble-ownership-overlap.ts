import { assertCapLedger, capCodeAt, type CapFrom } from './assemble-ownership-cap-ledger.ts';
import type { Built, LimbPart, OtherLimbs } from './assemble-ownership-model.ts';
import type { AssemblyLimb } from './assembly-reading.ts';
import type { BoneEntry } from './config.ts';
import type { Problem } from './errors.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import type { nearestTargetPart, sourceLimbTarget } from './limbownership.ts';
import type { BonePlace, bonePlaces, limbPolyline, polylineDist2 } from './limbs.ts';
import type { CapRecord } from './parts.ts';
import { pyRound } from './round.ts';

// The entry supplies limb geometry so this pixel pass has no runtime dependency on either limb entry.
export interface OwnershipGeometry {
  bonePlaces: typeof bonePlaces;
  limbPolyline: typeof limbPolyline;
  polylineDist2: typeof polylineDist2;
  sourceLimbTarget: typeof sourceLimbTarget;
  nearestTargetPart: typeof nearestTargetPart;
}

function logicalSourceLimb(limb: AssemblyLimb, source: string, groups: ReadonlyMap<string, string>): AssemblyLimb {
  if (!groups.has(source)) return limb;
  const original = groups.get(source);
  return { ...limb, segments: limb.segments.map(s => (groups.get(s.from) ?? s.from) === original ? { ...s, from: source } : s) };
}

/**
 * Issue #609: the overlap band's width — a pixel whose centre's distances to the two limbs' segment lines differ by at
 * most this is equally near both, and goes to the limb drawn in front. Half a pixel: the reach by which `src/limbs.ts`
 * reads a pixel centre as on a line (`limbWidth`: the pixels "whose centre lies within half a pixel of the joint
 * line"), here read on the line of points equally near both.
 */
export const OVERLAP_BAND_PX = 0.5;

/**
 * Issue #609: the share of the overlap at which the two limbs' segment lines run closer than the limb's half-width
 * over most of it — more than half, the plain majority. A straight crossing at angle θ reads cos θ / 2 of its overlap
 * there ({@link skeletonsTooClose}), under half at any angle; only lines that run alongside each other reach it.
 */
export const OVERLAP_TOO_CLOSE_SHARE = 0.5;

/** What one limb segment part kept of a layer of one island that also holds another limb (issue #609). */
export interface SplitCount {
  part: string;
  /** The part the limb took (the segment's `from`). */
  of: string;
  /** The part's own limb. */
  limb: string;
  /** The part's pixels (alpha above `OPAQUE_ALPHA_ABOVE`) kept, and those given to each other limb, in `config.limbs` order. */
  kept: number;
  given: Array<{ limb: string; px: number }>;
  /** Of `kept` and `given`, the pixels in the overlap band ({@link OVERLAP_BAND_PX}), which went to the limb drawn in front: those kept, those given. */
  bandKept: number;
  bandGiven: number;
}

/** A point and its distance to a set of line pieces. */
type LinePt = readonly [number, number];

/** The distance from `p` along the unit normal `n` to the piece `c`–`d` (|t| with `p + t n` on it), or Infinity when the normal line misses it. */
function normalGap(p: LinePt, n: LinePt, c: LinePt, d: LinePt): number {
  const ex = d[0] - c[0];
  const ey = d[1] - c[1];
  const cx = c[0] - p[0];
  const cy = c[1] - p[1];
  const det = ex * n[1] - n[0] * ey;
  const len = Math.sqrt(ex * ex + ey * ey);
  if (Math.abs(det) <= 1e-9 * len) {
    // The piece is parallel to the normal: it meets the normal line only when it lies on it.
    if (Math.abs(cx * n[1] - cy * n[0]) > 1e-9) return Infinity;
    const tc = cx * n[0] + cy * n[1];
    const td = (d[0] - p[0]) * n[0] + (d[1] - p[1]) * n[1];
    return tc * td <= 0 ? 0 : Math.min(Math.abs(tc), Math.abs(td));
  }
  const t = (ex * cy - ey * cx) / det;
  const v = (n[0] * cy - n[1] * cx) / det;
  return v < 0 || v > 1 ? Infinity : Math.abs(t);
}

/**
 * Issue #609: whether two limbs' segment lines run closer than `half` (the own limb's half-width) over most of where
 * their art can overlap. The own line is read every 1 px along each of its pieces, from the piece's start; a reading
 * is in the overlap when the other line passes within `2 * half` of it (two limbs of that half-width can meet there),
 * and close when the other line crosses the own limb's normal there within `half` — the gap measured across the
 * limb, as its width is. A crossing at angle θ is close over cos θ / 2 of its overlap; two lines alongside each other
 * less than `half` apart, over all of it.
 */
function skeletonsTooClose(own: readonly LinePt[], other: readonly LinePt[], half: number, polylineDist2: OwnershipGeometry['polylineDist2']): { overlap: number; close: number } {
  let overlap = 0;
  let close = 0;
  for (let i = 0; i + 1 < own.length; i++) {
    const a = own[i];
    const b = own[i + 1];
    const len = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
    if (len === 0) continue;
    const u: LinePt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const n: LinePt = [-u[1], u[0]];
    for (let k = 0; k <= Math.floor(len); k++) {
      const s: LinePt = [a[0] + k * u[0], a[1] + k * u[1]];
      if (Math.sqrt(polylineDist2(other as Array<[number, number]>, s[0], s[1])) >= 2 * half) continue;
      overlap++;
      let gap = Infinity;
      for (let j = 0; j + 1 < other.length; j++) gap = Math.min(gap, normalGap(s, n, other[j], other[j + 1]));
      if (other.length === 1) gap = Math.sqrt((other[0][0] - s[0]) ** 2 + (other[0][1] - s[1]) ** 2);
      if (gap < half) close++;
    }
  }
  return { overlap, close };
}

/**
 * Issue #609: on a layer of one island that the set's limbs take and `others`' limbs take too, give each pixel of the
 * set's limb parts to the limb whose segment line is nearest it, in the set's pose, and keep the set's.
 *
 * ⚖️ Invariant: a limb's segment line is the polyline of its segments taking this source ({@link limbPolyline}:
 * those segments' bone origins, then the last bone's end or the next segment's joint) at `places`, the set's own
 * bones — the set's limb where the set cut it, the other limb where the set
 * placed it (its skeleton's keypoints). A pixel of a part (alpha above 0, where the layer has art) is nearer the
 * other limb when its centre's distance to that limb's line is less than its distance to its own limb's by more than
 * {@link OVERLAP_BAND_PX}; within it, in the overlap band, it goes to the limb whose part there (the part of the
 * segment nearest it) is drawn later in the base's draw order. A pixel given away is cleared (alpha, colour and
 * region). An other limb the set does not place is never put at the base's place: when the layer has art where the
 * base build draws that limb, the layer holds it and the set is refused by name (`ASSEMBLE_ALT_LIMB_POSE`); when it
 * has none, nothing says the layer holds it, and it takes no pixel. Two limbs whose lines run closer than the limb's
 * half-width (the least `cap.radius` of its joints) over more than {@link OVERLAP_TOO_CLOSE_SHARE} of their overlap
 * ({@link skeletonsTooClose}) have no line between them to split by, and are refused by name
 * (`ASSEMBLE_ALT_LIMB_OVERLAP`) rather than cut down the middle.
 */
export function splitOneIsland(
  geometry: OwnershipGeometry,
  src: string,
  source: Built,
  limbs: Readonly<Record<string, AssemblyLimb>>,
  places: ReadonlyMap<string, BonePlace>,
  parts: readonly LimbPart[],
  pieces: readonly Built[],
  others: OtherLimbs,
  W: number,
  H: number,
  splits: SplitCount[],
  problems: Problem[],
  sourceGroups: ReadonlyMap<string, string>,
): void {
  const { limbPolyline, polylineDist2, sourceLimbTarget } = geometry;
  const mine = parts.map((q, i) => ({ q, i })).filter(({ q }) => q.of === src);
  if (mine.length === 0) return;
  const ownNames = [...new Set(mine.map(({ q }) => q.limb))];
  const otherNames = Object.keys(others.limbs).filter((l) => others.limbs[l].segments.some((sg) => sg.from === src));
  if (otherNames.length === 0) return;
  const owners = ownNames.map((l) => `config.limbs.${l}`).join(' and ');
  const problemsBefore = problems.length;
  let refused = false;
  const posed: string[] = [];
  for (const l of otherNames) {
    const unposed = others.unposed[l] ?? [];
    if (unposed.length === 0) {
      posed.push(l);
      continue;
    }
    const art = others.baseArt[l];
    let on = 0;
    for (let p = 0; p < W * H; p++) if (source.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE && art !== undefined && art.data[p] === 1) on++;
    if (on === 0) continue;
    const baseParts = others.limbs[l].segments.map((sg) => `"${sg.part}"`).join(', ');
    const stated =
      others.pose === 'skeleton'
        ? `its skeleton places none of ${unposed.map((b) => `"${b}"`).join(', ')} (the body-18 table names only the arm and leg bones), nor an ancestor of one`
        : others.pose === 'drawn'
          ? `its drawn names none of ${unposed.map((b) => `"${b}"`).join(', ')}, nor an ancestor of one`
          : `it gives neither skeleton nor drawn, so none of ${unposed.map((b) => `"${b}"`).join(', ')} is placed`;
    problems.push({
      code: 'ASSEMBLE_ALT_LIMB_POSE',
      object: `part "${src}" (${owners}, and config.limbs.${l})`,
      detail: `holds one island (8-connected, alpha above ${OPAQUE_ALPHA_ABOVE}), and ${on} of its px lie where the base build draws ${l} (${baseParts}) at setup, so the layer holds both ${ownNames.join(', ')} and ${l}; the set carries ${ownNames.join(', ')} alone, so each pixel goes to the limb whose segment line is nearest it in the set's pose, and the set does not pose ${l}: ${stated}; its place in the set is never taken from the base's — drawn would need ${unposed.map((b) => `"${b}"`).join(', ')}, which a subset set may not state for a bone it does not cover (CONFIG_SET_COVERS_BONE), so a skeleton file whose keypoints place ${l} is required, or a set that carries ${l}'s parts too, or a layer that holds ${ownNames.join(', ')} alone`,
    });
    refused = true;
  }
  if (refused || posed.length === 0) return;
  // Issue #638: a separate footwear layer belongs to the ankle-to-toe segments, not to a nearby thigh or shin.
  // The same source selection applies to every segment, without reading a part name or a layer tag.
  const taking = (l: string, all: Readonly<Record<string, AssemblyLimb>>): AssemblyLimb => others.line === 'whole-limb'
    ? all[l]
    : { ...all[l], segments: logicalSourceLimb(all[l], src, sourceGroups).segments.filter((sg) => sg.from === src) };
  const polyOf = (l: string, all: Readonly<Record<string, AssemblyLimb>>): Array<[number, number]> =>
    others.line === 'whole-limb' ? limbPolyline(all[l], places) : sourceLimbTarget(logicalSourceLimb(all[l], src, sourceGroups), src, places).line;
  for (const [l, all] of [...ownNames.map((l) => [l, limbs] as const), ...posed.map((l) => [l, others.limbs] as const)]) {
    const selected = taking(l, all);
    const line = polyOf(l, all);
    if (line.length <= selected.segments.length) {
      const bone = selected.segments[selected.segments.length - 1].bone;
      problems.push({
        code: 'ASSEMBLE_ALT_LIMB_POSE',
        object: `config.limbs.${l} (part "${src}", bone "${bone}")`,
        detail: `takes this shared one-island source on a segment with no end: "${bone}" has no tip, so its origin alone cannot place the segment line; an explicit bone tip in the set's pose is required to assign the pixels, never another layer's segment line`,
      });
    }
  }
  if (problems.length > problemsBefore) return;
  // The too-close refusal, per own limb and other limb, on the own limb's half-width.
  for (const own of ownNames) {
    const radii = parts.filter((q) => q.limb === own && q.record.cap !== undefined).map((q) => (q.record.cap as CapRecord).radius);
    for (const l of posed) {
      if (radii.length === 0) {
        problems.push({
          code: 'ASSEMBLE_ALT_LIMB_OVERLAP',
          object: `config.limbs.${own} (part "${src}", and config.limbs.${l})`,
          detail: `takes "${src}", which holds ${own} and ${l} in one island; no joint of ${own} carries a cap, so no half-width is measured to tell whether the two segment lines run apart; a limb of two segments or more is required`,
        });
        continue;
      }
      const half = Math.min(...radii);
      const t = skeletonsTooClose(polyOf(own, limbs), polyOf(l, others.limbs), half, polylineDist2);
      if (t.overlap > 0 && t.close > OVERLAP_TOO_CLOSE_SHARE * t.overlap) {
        problems.push({
          code: 'ASSEMBLE_ALT_LIMB_OVERLAP',
          object: `config.limbs.${own} (part "${src}", and config.limbs.${l})`,
          detail: `takes "${src}", which holds ${own} and ${l} in one island, and in the set's pose ${l}'s segment line runs within ${pyRound(half, 3)} px (${own}'s half-width, the least cap radius of its joints) of ${own}'s, across ${own}, at ${t.close} of the ${t.overlap} readings 1 px apart along ${own}'s line where ${l}'s passes within ${pyRound(2 * half, 3)} px (${pyRound(t.close / t.overlap, 3)}; more than ${OVERLAP_TOO_CLOSE_SHARE} is most); the two limbs lie over each other there, so no line between them says whose a pixel is — a layer that holds ${own} alone, or a set that carries ${l}'s parts too, is required`,
        });
      }
    }
  }
  if (problems.length > problemsBefore) return;
  const drawAt = new Map(others.drawOrder.map((name, i) => [name, i]));
  // Each other limb's pieces, and the part each piece's segment is.
  const otherLines = posed.map((l) => ({ l, line: polyOf(l, others.limbs), segs: taking(l, others.limbs).segments }));
  for (const { q, i } of mine) {
    const piece = pieces[i];
    const ownLine = polyOf(q.limb, limbs);
    const ownAt = drawAt.get(q.part) ?? -1;
    let kept = 0;
    let bandKept = 0;
    let bandGiven = 0;
    const given = new Map<string, number>(posed.map((l) => [l, 0]));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        const a = piece.r.data[p * 4 + 3];
        if (a === 0) continue;
        if (source.r.data[p * 4 + 3] === 0) {
          if (a > OPAQUE_ALPHA_ABOVE) kept++;
          continue;
        }
        const dOwn = Math.sqrt(polylineDist2(ownLine, x + 0.5, y + 0.5));
        let best: { l: string; d: number; part: string } | null = null;
        for (const o of otherLines) {
          // The nearest piece of the other limb's line, and so its segment's part.
          let dk = Infinity;
          let seg = 0;
          for (let k = 0; k + 1 < o.line.length; k++) {
            const d = polylineDist2([o.line[k], o.line[k + 1]], x + 0.5, y + 0.5);
            if (d < dk) {
              dk = d;
              seg = k;
            }
          }
          if (o.line.length === 1) dk = polylineDist2(o.line, x + 0.5, y + 0.5);
          const d = Math.sqrt(dk);
          if (best === null || d < best.d) best = { l: o.l, d, part: o.segs[Math.min(seg, o.segs.length - 1)].part };
        }
        const nearest = best as { l: string; d: number; part: string };
        const inBand = Math.abs(nearest.d - dOwn) <= OVERLAP_BAND_PX;
        const give = inBand ? (drawAt.get(nearest.part) ?? -1) > ownAt : nearest.d < dOwn;
        if (!give) {
          if (a > OPAQUE_ALPHA_ABOVE) {
            kept++;
            if (inBand) bandKept++;
          }
          continue;
        }
        if (a > OPAQUE_ALPHA_ABOVE) {
          given.set(nearest.l, (given.get(nearest.l) ?? 0) + 1);
          if (inBand) bandGiven++;
        }
        piece.r.data.fill(0, p * 4, p * 4 + 4);
        if (piece.region !== null) piece.region.data[p] = 0;
      }
    }
    splits.push({ part: q.part, of: src, limb: q.limb, kept, given: posed.map((l) => ({ limb: l, px: given.get(l) ?? 0 })), bandKept, bandGiven });
  }
}

/**
 * Assign only live, source-transparent cap pixels after the existing source-art
 * assignment. Both the nearest-line and island doors leave such pixels without
 * a source verdict. Cap origin is provenance, never proof of ownership.
 */
export function assignSourceTransparentCaps(
  geometry: OwnershipGeometry,
  sources: readonly string[], limbs: Readonly<Record<string, AssemblyLimb>>, bones: readonly BoneEntry[],
  parts: readonly LimbPart[], pieces: readonly Built[], sourceOf: (name: string) => Built | null,
  capFrom: ReadonlyArray<CapFrom | null>, W: number, H: number, others?: OtherLimbs, tips?: Record<string, [number, number]>,
  sourceGroups: ReadonlyMap<string, string> = new Map(),
): { counts: SplitCount[]; problems: Problem[] } {
  const counts: SplitCount[] = [], problems: Problem[] = [];
  if (others === undefined) return { counts, problems };
  const { bonePlaces, sourceLimbTarget, nearestTargetPart, polylineDist2 } = geometry;
  const places = bonePlaces(bones, tips);
  const drawAt = new Map(others.drawOrder.map((name, i) => [name, i]));
  parts.forEach((q, i) => {
    const from = capFrom[i], source = sourceOf(q.of), piece = pieces[i];
    if (from === null || source === null || !sources.includes(q.of)) return;
    const otherNames = Object.keys(others.limbs).filter((l) => others.limbs[l].segments.some((sg) => sg.from === q.of));
    if (otherNames.length === 0) return;
    const object = `part "${q.part}" source-transparent cap`;
    assertCapLedger(from, object);
    const [bx, by, bw, bh] = from.box;
    const candidates: number[] = [];
    for (let y = Math.max(0, by); y < Math.min(H, by + bh); y++) for (let x = Math.max(0, bx); x < Math.min(W, bx + bw); x++) {
      const p = y * W + x;
      if (piece.r.data[p * 4 + 3] > 0 && source.r.data[p * 4 + 3] === 0 && capCodeAt(from, (y - by) * bw + x - bx, object) !== 0) candidates.push(p);
    }
    if (candidates.length === 0) return;
    const before = problems.length;
    const posed: string[] = [];
    for (const l of otherNames) {
      const unposed = others.unposed[l] ?? [];
      if (unposed.length === 0) { posed.push(l); continue; }
      // Same evidence boundary as #609: without a posed other limb, overlap
      // with its base art requires a pose. No overlap retains the compatible
      // path; the missing limb is never silently placed at its base bones.
      const on = candidates.filter((p) => piece.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE && others.baseArt[l]?.data[p] === 1).length;
      if (on > 0) problems.push({ code: 'ASSEMBLE_ALT_LIMB_POSE', object: `part "${q.part}" (config.limbs.${q.limb}, source-transparent cap, and config.limbs.${l})`,
        detail: `holds ${on} cap pixels where the base draws ${l}, but the set does not pose ${unposed.map((b) => `"${b}"`).join(', ')}; a supplied pose for the other limb is required to assign the cap by its target source segments, never its base place` });
    }
    if (problems.length > before || posed.length === 0) return;
    const own = sourceLimbTarget(logicalSourceLimb(limbs[q.limb], q.of, sourceGroups), q.of, places);
    const other = posed.map((l) => ({ l, target: sourceLimbTarget(logicalSourceLimb(others.limbs[l], q.of, sourceGroups), q.of, places) }));
    for (const { l, target } of [{ l: q.limb, target: own }, ...other]) {
      if (target.missingEndBone !== null) problems.push({ code: 'ASSEMBLE_ALT_LIMB_POSE', object: `config.limbs.${l} (part "${q.part}", source-transparent cap, bone "${target.missingEndBone}")`,
        detail: `takes "${q.of}" on a segment with no supplied end; an explicit bone tip or the following segment's joint in the set's pose is required to assign its cap, never an invented endpoint` });
    }
    if (problems.length > before) return;
    let kept = 0, bandKept = 0, bandGiven = 0;
    const given = new Map(posed.map((l) => [l, 0]));
    for (const p of candidates) {
      const x = p % W + 0.5, y = Math.floor(p / W) + 0.5;
      const dOwn = Math.sqrt(polylineDist2(own.line, x, y));
      let best: { l: string; distance: number; part: string } | null = null;
      for (const o of other) {
        const near = nearestTargetPart(o.target, x, y);
        if (best === null || near.distance < best.distance) best = { l: o.l, ...near };
      }
      if (best === null) continue;
      const inBand = Math.abs(best.distance - dOwn) <= OVERLAP_BAND_PX;
      const give = inBand ? (drawAt.get(best.part) ?? -1) > (drawAt.get(q.part) ?? -1) : best.distance < dOwn;
      const opaque = piece.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE;
      if (!give) {
        if (opaque) { kept++; if (inBand) bandKept++; }
      } else {
        if (opaque) { given.set(best.l, (given.get(best.l) ?? 0) + 1); if (inBand) bandGiven++; }
        piece.r.data.fill(0, p * 4, p * 4 + 4);
        if (piece.region !== null) piece.region.data[p] = 0;
      }
    }
    counts.push({ part: q.part, of: q.of, limb: q.limb, kept, given: posed.map((l) => ({ limb: l, px: given.get(l) ?? 0 })), bandKept, bandGiven });
  });
  return { counts, problems };
}
