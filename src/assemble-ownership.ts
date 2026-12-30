// Assign layer islands and cap pixels to limb segments before the stage crops their images.
import type { AssemblyLimb } from './assembly-reading.ts';
import { sourceLimbTarget, nearestTargetPart } from './limbownership.ts';
import type { BoneEntry } from './config.ts';
import type { Problem } from './errors.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import type { CapRecord, LimbRecord } from './parts.ts';
import { type BonePlace, bonePlaces, limbPolyline, polylineDist2 } from './limbs.ts';
import { type Components, connectedComponents, type Mask, newMask, type Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { GHOST_MIN_FRACTION } from './assemble-pixels.ts';
import type { ProjectionStats, MergeTrace } from './assemble-projection.ts';
import type { PlacedPart } from './assemble-seam.ts';

/**
 * Issue #609: the limbs of a layer a subset set names one side of, which the set does not carry, as the set build
 * hands them to {@link assemble}.
 */
export interface OtherLimbs {
  /** Issue #638's test-only pre-fix mutant; absent uses only segments taking the source. No CLI/config field. */
  line?: 'whole-limb';
  /** The config's limbs, by name, that the set does not carry and that take one of `limbIslands`. */
  limbs: Readonly<Record<string, AssemblyLimb>>;
  /**
   * Per limb, its segment bones the set does not place: neither its skeleton names it (`SKELETON_LIMB_BONES`) nor
   * its `drawn`, nor an ancestor of it. Empty: the limb stands where the set's own bones (`bones`) put it.
   */
  unposed: Readonly<Record<string, readonly string[]>>;
  /** Per limb, the rig pixels where the base build's parts of that limb hold art (alpha above `OPAQUE_ALPHA_ABOVE`) at setup. */
  baseArt: Readonly<Record<string, Mask>>;
  /** The base build's parts in draw order (`parts.json`'s order): a later one is drawn in front. */
  drawOrder: readonly string[];
  /** How the set states its pose, for the refusal's words: a `skeleton` file, `drawn` angles, or neither. */
  pose: 'skeleton' | 'drawn' | 'none';
}

/** One base part's cover over one of a subset set's limb parts (issue #587): `part` loses its pixels where `mask` is 1. */
export interface SetExclusion {
  /** The set's part (a limb segment's `part`). */
  part: string;
  /** The base part drawn in front of it that the set does not replace. */
  under: string;
  /** Rig pixels where `under` covers at setup: its PNG's alpha above `OPAQUE_ALPHA_ABOVE`, at its parts.json x, y. */
  mask: Mask;
}

/** What one {@link SetExclusion} took (issue #587): `px` pixels of `part` with alpha above `OPAQUE_ALPHA_ABOVE`, under `under`. */
export interface ExcludedCount {
  part: string;
  under: string;
  px: number;
}

/**
 * Issue #587: what a subset set's limb parts may not take from the set's painting.
 *
 * ⚖️ Invariant: for each of `segmentParts` (the set's limb segment parts, in the order given), one entry per base part
 * drawn after that part in the base's draw order (`base`, the base build's placed parts, which is parts.json's order)
 * whose name is not in `replaced` (the set's covered parts and its hides) and which covers at least one rig pixel: the
 * pixels where that base part's PNG has alpha above `OPAQUE_ALPHA_ABOVE` (the `op=` count's threshold), placed at its
 * parts.json x, y. The set's attachment is drawn in the base slot's place, so a base part drawn after that slot is
 * drawn over the set's art as well, and what the set's painting shows there is that base part, which the base already
 * draws. The set's painting is on the base's canvas (`ASSEMBLE_ALT_CANVAS_SIZE`) at the base's rig_scale, so a rig
 * pixel is the same pixel in both; a skeleton set is held to the base's torso within the registration bar
 * (`ASSEMBLE_ALT_SKELETON_REGISTERED`) and is not moved. A part with no base part in front of it gets no entry.
 */
export function setExclusions(base: readonly PlacedPart[], W: number, H: number, segmentParts: readonly string[], replaced: ReadonlySet<string>): SetExclusion[] {
  const out: SetExclusion[] = [];
  for (const part of segmentParts) {
    const at = base.findIndex((q) => q.record.name === part);
    if (at < 0) continue;
    for (const { record, image } of base.slice(at + 1)) {
      if (replaced.has(record.name)) continue;
      const mask = newMask(W, H);
      let any = false;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const rx = record.x + x;
          const ry = record.y + y;
          if (rx < 0 || ry < 0 || rx >= W || ry >= H || image.data[(y * image.width + x) * 4 + 3] <= OPAQUE_ALPHA_ABOVE) continue;
          mask.data[ry * W + rx] = 1;
          any = true;
        }
      }
      if (any) out.push({ part, under: record.name, mask });
    }
  }
  return out;
}

/**
 * What one limb segment part kept of a layer that holds more than one island (issue #588): the layer's island count,
 * the joints the kept island lies under, and the part's pixels (alpha above `OPAQUE_ALPHA_ABOVE`) on it and on the
 * islands dropped. Issue #608: `islands` counts the candidates (islands at or above the floor, {@link readIslands});
 * `specks` the islands under it, each of which goes with the candidate nearest it, and `dust` those of them equally
 * near two, which go with none; a joint on no island that was assigned to the nearest within its cap's radius carries
 * `off`, its distance and that radius; `droppedIslands` counts the islands (candidates, and dust specks) the part lost a
 * pixel above `OPAQUE_ALPHA_ABOVE` from.
 */
export interface IslandCount {
  part: string;
  /** The part the limb took (the segment's `from`). */
  of: string;
  islands: number;
  specks: number;
  dust: number;
  /** The floor in pixels: `ISLAND_FLOOR_SHARE` of the largest island's area. */
  floor: number;
  joints: Array<{ bone: string; at: [number, number]; off?: { distance: number; margin: number } }>;
  kept: number;
  dropped: number;
  droppedIslands: number;
}

/**
 * Issue #588: the parts a subset set's limbs take on which the set names one limb side — every `from` of `setLimbs`
 * (in their order, each once) that more of `limbs` (the config's) take than of `setLimbs`. In the base build every
 * limb that takes a part shares its pixels by the nearest polyline, so each limb gets its own side; a set that carries
 * fewer of them puts every pixel of the part on the limbs it carries, both legs of a two-leg layer on one leg.
 */
export function setIslandSources(limbs: Readonly<Record<string, AssemblyLimb>>, setLimbs: Readonly<Record<string, AssemblyLimb>>): string[] {
  const takes = (all: Readonly<Record<string, AssemblyLimb>>, src: string): number => Object.values(all).filter((l) => l.segments.some((sg) => sg.from === src)).length;
  const froms = [...new Set(Object.values(setLimbs).flatMap((l) => l.segments.map((sg) => sg.from)))];
  return froms.filter((src) => takes(limbs, src) > takes(setLimbs, src));
}

/** The rig pixels whose square holds the point `[x, y]` (a pixel's centre is at `x + 0.5`): one, two on an edge, four on a corner. */
function pixelsAt(at: readonly [number, number], W: number, H: number): number[] {
  const along = (v: number, n: number): number[] => (Number.isInteger(v) ? [v - 1, v] : [Math.floor(v)]).filter((i) => i >= 0 && i < n);
  const out: number[] = [];
  for (const y of along(at[1], H)) for (const x of along(at[0], W)) out.push(y * W + x);
  return out;
}

/**
 * Issue #608: the share of a layer's largest island under which an island is a speck, not a candidate for a limb to
 * keep — the ghost clean-up's own share (`GHOST_MIN_FRACTION`, the card's "under 1 %"), over the same islands (8-connected,
 * alpha above `OPAQUE_ALPHA_ABOVE`). A share rather than a pixel count because the islands are read in rig pixels,
 * whose size is the config's `rig_scale`, while the clean-up's `GHOST_MIN_AREA` is a count of run pixels.
 */
export const ISLAND_FLOOR_SHARE = GHOST_MIN_FRACTION;

/** How {@link readIslands} sorted a layer's islands. */
export interface IslandReading {
  /** The candidates' labels, numbered as the LINT and the refusals number them: by area, largest first, then top row, then left column. */
  candidates: number[];
  /** The specks' labels, in the same order. */
  specks: number[];
  /** Per label: the candidate it goes with — itself for a candidate, the nearest candidate for a speck, 0 for a speck equally near two (dust) and for the background. */
  owner: Int32Array;
  /** `share` of the largest island's area, in pixels. */
  floor: number;
}

/**
 * Issue #608: a layer's islands sorted into candidates and specks.
 *
 * ⚖️ Invariant: an island is a candidate when its area is at least `share` times the largest island's — the
 * inequality `cleanGhosts` keeps a component by — and a speck otherwise. A speck goes with the candidate nearest it:
 * the one holding the pixel whose centre is nearest a centre of the speck's (squared distances, which are integers);
 * equally near two, it goes with none. A speck beside a leg is the leg's whichever side of it the joints are, and one
 * nearer the other leg is the other leg's; none is a candidate a joint could choose. `share` is
 * {@link ISLAND_FLOOR_SHARE} but in the selftest's mutant, which reads the floor off (0) to show what it decides.
 */
export function readIslands(cc: Components, W: number, H: number, share: number): IslandReading {
  const order = cc.stats.slice(1).sort((a, c) => c.area - a.area || a.top - c.top || a.left - c.left);
  const big = order.length === 0 ? 0 : order[0].area;
  const floor = share * big;
  const candidates = order.filter((st) => st.area >= floor).map((st) => st.label);
  const specks = order.filter((st) => st.area < floor).map((st) => st.label);
  const owner = new Int32Array(cc.count);
  for (const l of candidates) owner[l] = l;
  if (specks.length > 0) {
    // The nearest pixel of a set to a point outside it is on the set's edge (a step toward the point from any other
    // pixel of it lands on one of its pixels, nearer), so only the candidates' edge pixels are read.
    const isSpeck = new Uint8Array(cc.count);
    for (const l of specks) isSpeck[l] = 1;
    const edge: Array<[number, number, number]> = [];
    const speckPx = new Map<number, Array<[number, number]>>(specks.map((l) => [l, []]));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const l = cc.labels[y * W + x];
        if (l === 0) continue;
        if (isSpeck[l] === 1) {
          speckPx.get(l)?.push([x, y]);
          continue;
        }
        const inside = (u: number, v: number): boolean => u >= 0 && v >= 0 && u < W && v < H && cc.labels[v * W + u] === l;
        if (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) edge.push([x, y, l]);
      }
    }
    for (const s of specks) {
      let best = Infinity;
      let to = 0;
      for (const [ex, ey, l] of edge) {
        for (const [sx, sy] of speckPx.get(s) ?? []) {
          const d = (ex - sx) ** 2 + (ey - sy) ** 2;
          if (d < best) {
            best = d;
            to = l;
          } else if (d === best && l !== to) {
            to = 0;
          }
        }
      }
      owner[s] = to;
    }
  }
  return { candidates, specks, owner, floor };
}

/** The squared distance from the point `at` to the nearest pixel centre of island `label` (Infinity for none). */
function squaredDistanceTo(cc: Components, W: number, label: number, at: readonly [number, number]): number {
  const st = cc.stats[label];
  let best = Infinity;
  for (let y = st.top; y < st.top + st.height; y++) {
    for (let x = st.left; x < st.left + st.width; x++) {
      if (cc.labels[y * W + x] !== label) continue;
      const d = (x + 0.5 - at[0]) ** 2 + (y + 0.5 - at[1]) ** 2;
      if (d < best) best = d;
    }
  }
  return best;
}

/**
 * Issue #588: on each of `sources` that holds more than one island, keep in every limb segment part cut from it the
 * island its joints fall on, and clear the rest (alpha, colour and region).
 *
 * ⚖️ Invariant: an island is an 8-connected component of the part's pixels with alpha above `OPAQUE_ALPHA_ABOVE` —
 * the ghost clean-up's own rule (`cleanGhosts`); a pixel at or below it is on no island and is kept. Issue #608: an
 * island under `floorShare` of the largest is a speck, which goes with its nearest candidate ({@link readIslands}); the
 * rule runs on a source of two candidates or more, so a speck never makes a layer of one leg a layer of two. A
 * segment's joints are its bone's origin and, when a segment follows it, the next segment's bone's origin (a bone's
 * tip is no joint: the limb ends there), placed by `bones` — the set's bones, posed or placed as its cut. A joint is
 * on the island of a pixel whose square holds the point (a speck's pixel puts it on that speck's candidate); with
 * 8-connectivity the pixels that share a point are one island, so a joint is on one island or on none. A joint on
 * none goes to the candidate whose nearest pixel centre lies within the radius of the cap cut at that joint (the
 * lower segment's `cap.radius`, its disc's own reach, the inequality `inDisc` reads) when exactly one does; with none
 * within it, two within it, or no cap at the joint (a limb's first joint carries none), `ASSEMBLE_ALT_LIMB_ISLAND`
 * names the joint, the distances and the radius. A segment whose joints fall on two islands names no island to keep
 * either, and is refused rather than guessed. A source with one candidate is left as cut and counted nowhere, so a
 * set whose layer holds its one leg writes what it wrote before. A pixel the limbs wrote where the source is
 * transparent (a `cap_shape: "ball"` lower half from the cap image) is on no island and kept.
 */
/** Layer variants share the original source's segment line for ownership, without changing its pixel source. */
function logicalSourceLimb(limb: AssemblyLimb, source: string, groups: ReadonlyMap<string, string>): AssemblyLimb {
  if (!groups.has(source)) return limb;
  const original = groups.get(source);
  return { ...limb, segments: limb.segments.map(s => (groups.get(s.from) ?? s.from) === original ? { ...s, from: source } : s) };
}

export function keepJointIslands(
  sources: readonly string[],
  limbs: Readonly<Record<string, AssemblyLimb>>,
  bones: readonly BoneEntry[],
  parts: readonly LimbPart[],
  pieces: readonly Built[],
  sourceOf: (name: string) => Built | null,
  W: number,
  H: number,
  floorShare: number,
  others?: OtherLimbs,
  tips?: Record<string, [number, number]>,
  sourceGroups: ReadonlyMap<string, string> = new Map(),
): { counts: IslandCount[]; splits: SplitCount[]; problems: Problem[] } {
  const counts: IslandCount[] = [];
  const splits: SplitCount[] = [];
  const problems: Problem[] = [];
  const places = bonePlaces(bones, tips);
  for (const src of sources) {
    const b = sourceOf(src);
    if (b === null) continue;
    const m = newMask(W, H);
    for (let p = 0; p < W * H; p++) m.data[p] = b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE ? 1 : 0;
    const cc = connectedComponents(m, 8);
    const reading = readIslands(cc, W, H, floorShare);
    const n = reading.candidates.length;
    if (n < 2) {
      // Issue #609: one island may hold both limbs, overlapping; the island rule cannot part them, the segment lines can.
      if (n === 1 && others !== undefined) splitOneIsland(src, b, limbs, places, parts, pieces, others, W, H, splits, problems, sourceGroups);
      continue;
    }
    const numberOf = new Map(reading.candidates.map((l, i) => [l, i + 1]));
    const islandText = (label: number): string => {
      const st = cc.stats[label];
      return `island ${numberOf.get(label)} (${st.area} px at ${st.left},${st.top} ${st.width}x${st.height})`;
    };
    const speckText =
      reading.specks.length === 0
        ? ''
        : `, and ${reading.specks.length} speck${reading.specks.length === 1 ? '' : 's'} under ${pyRound(floorShare * 100, 3)} % of the largest (${pyRound(reading.floor, 3)} px), each with the island nearest it`;
    const all = reading.candidates.map((l) => islandText(l)).join(', ');
    const dust = reading.specks.filter((l) => reading.owner[l] === 0).length;
    parts.forEach((q, i) => {
      if (q.of !== src) return;
      const segs = limbs[q.limb].segments;
      const object = `config.limbs.${q.limb}.segments[${q.segment}] (part "${q.part}")`;
      const jointSegs = [q.segment, ...(q.segment + 1 < segs.length ? [q.segment + 1] : [])];
      const head = `takes "${src}", which holds ${n} islands (8-connected, alpha above ${OPAQUE_ALPHA_ABOVE}): ${all}${speckText}; the set names one of the limbs that take "${src}", so the segment keeps the island its joints fall on`;
      const joints: Array<{ bone: string; at: [number, number]; label: number; off?: { distance: number; margin: number } }> = [];
      for (const k of jointSegs) {
        const bone = segs[k].bone;
        const at = (places.get(bone) as BonePlace).at;
        const rounded: [number, number] = [pyRound(at[0], 3), pyRound(at[1], 3)];
        const where = `"${bone}"'s origin at [${rounded.join(', ')}]`;
        const on = [...new Set(pixelsAt(at, W, H).map((p) => reading.owner[cc.labels[p]]).filter((l) => l > 0))];
        if (on.length > 0) {
          joints.push({ bone, at: rounded, label: on[0] });
          continue;
        }
        // Issue #608: a joint on no island goes to the one candidate within its cap's radius.
        const cap = k === 0 ? undefined : parts.find((r) => r.limb === q.limb && r.segment === k)?.record.cap;
        const d2 = reading.candidates.map((l) => ({ l, d2: squaredDistanceTo(cc, W, l, at) }));
        const figures = d2.map((e) => `island ${numberOf.get(e.l)} at ${pyRound(Math.sqrt(e.d2), 3)} px`).join(', ');
        const stem = `${head}, and its joint ${where} is on none of them — no pixel touching the point has alpha above ${OPAQUE_ALPHA_ABOVE}; the nearest pixel centre of each: ${figures}`;
        const fix = 'a bone origin on its limb\'s art is required (move the bone onto the joint), or a layer that holds this limb alone';
        if (cap === undefined) {
          problems.push({ code: 'ASSEMBLE_ALT_LIMB_ISLAND', object, detail: `${stem}; no cap is cut at this joint (a limb's first joint carries none), so no radius says which island is near enough to be the limb's; ${fix}` });
          return;
        }
        const within = d2.filter((e) => e.d2 <= cap.radius * cap.radius);
        if (within.length !== 1) {
          problems.push({
            code: 'ASSEMBLE_ALT_LIMB_ISLAND',
            object,
            detail: `${stem}; ${within.length === 0 ? 'none lies' : `${within.length} lie`} within the radius of the cap cut at it, ${pyRound(cap.radius, 3)} px, and exactly one is required to take a joint off the art; ${fix}`,
          });
          return;
        }
        joints.push({ bone, at: rounded, label: within[0].l, off: { distance: pyRound(Math.sqrt(within[0].d2), 3), margin: pyRound(cap.radius, 3) } });
      }
      const on = [...new Set(joints.map((j) => j.label))];
      if (on.length > 1) {
        problems.push({
          code: 'ASSEMBLE_ALT_LIMB_ISLAND',
          object,
          detail: `${head}, and they fall on ${on.length}: ${joints.map((j) => `"${j.bone}"'s origin at [${j.at.join(', ')}] ${j.off === undefined ? 'on' : `${j.off.distance} px off, within its cap's radius ${j.off.margin} of`} ${islandText(j.label)}`).join(', ')}; every joint of a segment on one island is required — one stroke of art from joint to joint, or a layer that holds this limb alone`,
        });
        return;
      }
      const keep = on[0];
      const piece = pieces[i];
      let kept = 0;
      let dropped = 0;
      const lost = new Set<number>();
      for (let p = 0; p < W * H; p++) {
        const a = piece.r.data[p * 4 + 3];
        const l = cc.labels[p];
        if (a === 0 || l === 0) continue;
        const o = reading.owner[l];
        if (o === keep) {
          if (a > OPAQUE_ALPHA_ABOVE) kept++;
          continue;
        }
        if (a > OPAQUE_ALPHA_ABOVE) {
          dropped++;
          // A dust speck is an island of its own; any other pixel counts as its candidate's.
          lost.add(o === 0 ? -l : o);
        }
        piece.r.data.fill(0, p * 4, p * 4 + 4);
        if (piece.region !== null) piece.region.data[p] = 0;
      }
      counts.push({
        part: q.part,
        of: src,
        islands: n,
        specks: reading.specks.length,
        dust,
        floor: pyRound(reading.floor, 3),
        joints: joints.map((j) => ({ bone: j.bone, at: j.at, ...(j.off === undefined ? {} : { off: j.off }) })),
        kept,
        dropped,
        droppedIslands: lost.size,
      });
    });
  }
  return { counts, splits, problems };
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
function skeletonsTooClose(own: readonly LinePt[], other: readonly LinePt[], half: number): { overlap: number; close: number } {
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
function splitOneIsland(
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
  sourceGroups: ReadonlyMap<string, string> = new Map(),
): void {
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
      const t = skeletonsTooClose(polyOf(own, limbs), polyOf(l, others.limbs), half);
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
export function assignCapOwnership(
  sources: readonly string[], limbs: Readonly<Record<string, AssemblyLimb>>, bones: readonly BoneEntry[],
  parts: readonly LimbPart[], pieces: readonly Built[], sourceOf: (name: string) => Built | null,
  capFrom: ReadonlyArray<CapFrom | null>, W: number, H: number, others?: OtherLimbs, tips?: Record<string, [number, number]>,
  sourceGroups: ReadonlyMap<string, string> = new Map(),
): { counts: SplitCount[]; problems: Problem[] } {
  const counts: SplitCount[] = [], problems: Problem[] = [];
  if (others === undefined) return { counts, problems };
  const places = bonePlaces(bones, tips);
  const drawAt = new Map(others.drawOrder.map((name, i) => [name, i]));
  parts.forEach((q, i) => {
    const from = capFrom[i], source = sourceOf(q.of), piece = pieces[i];
    if (from === null || source === null || !sources.includes(q.of)) return;
    const otherNames = Object.keys(others.limbs).filter((l) => others.limbs[l].segments.some((sg) => sg.from === q.of));
    if (otherNames.length === 0) return;
    const [bx, by, bw, bh] = from.box;
    const candidates: number[] = [];
    for (let y = Math.max(0, by); y < Math.min(H, by + bh); y++) for (let x = Math.max(0, bx); x < Math.min(W, bx + bw); x++) {
      const p = y * W + x;
      if (from.codes[(y - by) * bw + x - bx] !== 0 && piece.r.data[p * 4 + 3] > 0 && source.r.data[p * 4 + 3] === 0) candidates.push(p);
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

/** Only actual cap reassignments are reported; source-art split counts remain their own stage's. */
export function capOwnershipLines(set: string, counts: readonly SplitCount[]): string[] {
  return counts.filter((c) => c.given.some((g) => g.px > 0)).map((c) =>
    `  LINT set "${set}" ${c.part}: source-transparent cap assigned by target source segments at the set's bones: kept ${c.kept} px, ${c.given.map((g) => `gave ${g.px} px to ${g.limb}`).join(', ')}; overlap band ${OVERLAP_BAND_PX} px, ${c.bandKept} kept and ${c.bandGiven} given by draw order`);
}

/**
 * One `LINT` line per {@link SplitCount} (issue #609), in `config.limbs` order: the part's pixels kept and given to each
 * other limb, each with its share of the part's pixels before the split (3 places), and the overlap band's pixels and
 * which way they went.
 */
export function splitLines(set: string, counts: readonly SplitCount[]): string[] {
  return counts.map((c) => {
    const all = c.kept + c.given.reduce((s, g) => s + g.px, 0);
    const share = (n: number): string => (all === 0 ? '0' : String(pyRound(n / all, 3)));
    const gave = c.given.map((g) => `gave ${g.px} px (${share(g.px)}) to ${g.limb}`).join(', ');
    return `  LINT set "${set}" ${c.part}: ${c.of} holds ${c.limb} and ${c.given.map((g) => g.limb).join(', ')} in one island (8-connected, alpha above ${OPAQUE_ALPHA_ABOVE}), split by the nearest segment line at the set's bones: kept ${c.kept} px (${share(c.kept)}), ${gave}; ${c.bandKept + c.bandGiven} px in the overlap band (nearer one line than the other by ${OVERLAP_BAND_PX} px or less) went to the limb drawn in front, ${c.bandKept} kept and ${c.bandGiven} given`;
  });
}

/**
 * One `LINT` line per {@link IslandCount} (issue #588), in `config.limbs` order. Issue #608: the specks under the floor
 * are named when there are any, a joint taken to the nearest island carries its distance and its cap's radius, and
 * the islands dropped are the ones the part lost a pixel from — `dropped none` when it lost none, never `dropped 1 (0 px)`.
 */
export function islandLines(set: string, counts: readonly IslandCount[]): string[] {
  return counts.map((c) => {
    const specks =
      c.specks === 0
        ? ''
        : `, and ${c.specks} speck${c.specks === 1 ? '' : 's'} under ${pyRound(ISLAND_FLOOR_SHARE * 100, 3)} % of the largest (${c.floor} px), each with the island nearest it${c.dust === 0 ? '' : ` (${c.dust} equally near two, with none)`}`;
    const joints = c.joints.map((j) => `${j.bone} [${j.at.join(', ')}]${j.off === undefined ? '' : ` (${j.off.distance} px off it, within its cap's radius ${j.off.margin})`}`).join(' and ');
    const dropped = c.droppedIslands === 0 ? 'dropped none' : `dropped ${c.droppedIslands} (${c.dropped} px)`;
    return `  LINT set "${set}" ${c.part}: ${c.of} holds ${c.islands} islands (8-connected, alpha above ${OPAQUE_ALPHA_ABOVE})${specks}, kept the one under ${joints} (${c.kept} px), ${dropped}`;
  });
}

/** One `LINT` line per {@link ExcludedCount} that took a pixel (issue #587); none for a count of 0. */
export function excludedLines(set: string, counts: readonly ExcludedCount[]): string[] {
  return counts.filter((c) => c.px > 0).map((c) => `  LINT set "${set}" ${c.part}: ${c.px} px under ${c.under} excluded`);
}

/** One layer's part as the stage builds it, before it is placed: its key, pixels, projection figures, merge trace and, when the layer is cut, the rig pixels it owns. */
export interface Built {
  /** Report-only last writer at each rig coordinate; never read by raster arithmetic. */
  writers?: Int32Array;
  key: string;
  r: Raster;
  st: ProjectionStats;
  extendKeys: string[];
  trace: MergeTrace;
  merged: number;
  /** The rig pixels this piece of the layer owns when the layer is cut, null when it is not: the counts are split by it. */
  region: Mask | null;
  /** The rig pixels on an upper limb segment whose alpha `edge: "feather"` scaled down (issue #444). */
  feathered?: Mask;
}

/** One part a limb segment makes, in `config.limbs` order (limb, then segment). */
export interface LimbPart {
  limb: string;
  segment: number;
  part: string;
  /** The part whose pixels it takes. */
  of: string;
  /** Issue #446: true when this limb declares `split` and covers the other limb(s) taking `of`. */
  covering?: boolean;
  record: LimbRecord;
}

/**
 * Issue #603: which count of a cap record each pixel of its box was counted in — {@link CAP_FROM_LAYER} and the
 * constants after it, 0 where the pixel is off the disc or was counted missing (the cap wrote no pixel there) — the
 * box's pixel (i, j) at `codes[j * box[2] + i]`, rig pixel `(box[0] + i, box[1] + j)`.
 */
export interface CapFrom {
  box: [number, number, number, number];
  codes: Uint8Array;
}
/** Issue #603: a {@link CapFrom} code per count of {@link CapRecord} a pixel the cap wrote or kept was counted in. */
export const CAP_FROM_LAYER = 1;
export const CAP_FROM_IMAGE = 2;
export const CAP_FROM_UPPER = 3;
export const CAP_FROM_LOWER = 4;
export const CAP_FROM_LOWER_KEPT = 5;

/**
 * Issues #603/#637: ownership or set exclusion cleared rig pixel `(x, y)` of a lower segment's part; when the cap wrote or kept it,
 * move it from the count it was in to `excluded_px`, so the record's counts are the PNG's. A pixel off the cap's disc,
 * or one the cap counted missing (it wrote none), changes nothing.
 */
export function excludeCapPixel(cap: CapRecord, from: CapFrom, x: number, y: number): void {
  const [bx, by, bw, bh] = from.box;
  if (x < bx || y < by || x >= bx + bw || y >= by + bh) return;
  const i = (y - by) * bw + (x - bx);
  const code = from.codes[i];
  if (code === 0) return;
  from.codes[i] = 0;
  if (code === CAP_FROM_LAYER) cap.layer_px--;
  else if (code === CAP_FROM_IMAGE) cap.image_px = (cap.image_px as number) - 1;
  else if (code === CAP_FROM_UPPER) {
    cap.upper_px = (cap.upper_px as number) - 1;
    // Without a shape, upper_px is written only above 0 (issue #557).
    if (cap.upper_px === 0 && cap.shape === undefined) delete cap.upper_px;
  }
  else if (code === CAP_FROM_LOWER) cap.lower_px = (cap.lower_px as number) - 1;
  else cap.lower_kept_px = (cap.lower_kept_px as number) - 1;
  cap.excluded_px = (cap.excluded_px ?? 0) + 1;
}
