import type { AssemblyLimb } from './assembly-reading.ts';
import { shiftedAt } from './assemble-limbs-bands.ts';
import type { LimbCount } from './assemble-limbs-report.ts';
import type { Built, LimbPart } from './assemble-ownership.ts';
import { refuseIfAny, type Problem } from './errors.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers-model.ts';
import { limbPolyline, type BonePlace } from './limbs-bones.ts';
import { jointLine, jointOffsets, limbRun, luma601, nearestLimb, placeCut, segmentOf, type CutPlacement, type JointLine } from './limbs-geometry.ts';
import { assignCrossedLimbs, assignOverlappingHands } from './limbs-overlap.ts';
import type { PartVisibility } from './partvisibility.ts';
import { newMask, newRaster, type Mask, type Raster } from './raster/types.ts';

export interface SplitLimbSegments {
  pieces: Built[];
  rasters: Raster[];
  regions: Mask[];
  owners: Map<string, Int32Array>;
  counts: LimbCount[];
  lines: Map<string, Array<JointLine | null>>;
  cutLines: Map<string, Array<JointLine | null>>;
  placements: Map<string, Extract<CutPlacement, { ok: true }>>;
}

export function splitLimbSegments(
  limbs: Readonly<Record<string, AssemblyLimb>>,
  names: readonly string[],
  places: ReadonlyMap<string, BonePlace>,
  parts: readonly LimbPart[],
  W: number,
  H: number,
  builtOf: (name: string) => Built | null,
  opaqueOf: (r: Raster) => number,
  mergedIn: (b: Built, region: Mask) => number,
  count: (m: Mask | null, region: Mask) => number,
  logical: (source: string) => string,
  sourceGroups: ReadonlyMap<string, string>,
  emptyTargets?: ReadonlySet<string>,
  visibility?: PartVisibility,
): SplitLimbSegments {
  const problems: Problem[] = [];
  const polylines = new Map(names.map((l) => [l, limbPolyline(limbs[l], places)]));
  // The joint line above each segment (null above the first).
  const lines = new Map<string, Array<JointLine | null>>();
  for (const l of names) {
    const segs = limbs[l].segments;
    lines.set(
      l,
      segs.map((sg, k) => {
        if (k === 0) return null;
        const up = places.get(segs[k - 1].bone) as BonePlace;
        const me = places.get(sg.bone) as BonePlace;
        const end = me.end ?? (k + 1 < segs.length ? (places.get(segs[k + 1].bone) as BonePlace).at : null);
        const line = jointLine(up.at, me.at, end);
        if (line === null || !line.axis.every(Number.isFinite) || line.axis.every(n => n === 0)) {
          problems.push({
            code: 'ASSEMBLE_LIMB_JOINT',
            object: `config.limbs.${l}.segments[${k}] (joint "${String(sg.joint)}")`,
            detail: `has no joint line: "${segs[k - 1].bone}" at [${up.at.join(', ')}] and "${sg.bone}" at [${me.at.join(', ')}]${end === null ? '' : ` ending at [${end.join(', ')}]`} ${line !== null ? 'give an axis outside the finite geometry of the rig' : up.at[0] === me.at[0] && up.at[1] === me.at[1] ? 'stand on one point, so the upper bone has no direction' : 'point straight back at each other, so the two directions cancel'}; bones that give the limb an axis at the joint are required`,
          });
          return null;
        }
        return line;
      }),
    );
  }
  refuseIfAny(problems);
  // The line each segment's pixels are split by: the joint line, or where cut_band placed the cut (issue #360).
  const cutLines = new Map([...lines].map(([l, ls]) => [l, [...ls]]));
  const placements = new Map<string, Extract<CutPlacement, { ok: true }>>();
  // Each part a limb takes, in the order the limbs first take them.
  const sources = [...new Set(parts.map((q) => q.of))];
  const pieces = new Map<number, Built>();
  const rasters = parts.map(() => newRaster(W, H));
  const regions = parts.map(() => newMask(W, H));
  /** For each part taken, which limb (index into names) owns each pixel, -1 where it has none. */
  const owners = new Map<string, Int32Array>();
  const counts: LimbCount[] = [];
  const jobs: Array<{ src: string; b: Built; on: string[]; own: Int32Array; before: number }> = [];
  for (const src of sources) {
    const b = builtOf(src);
    const on = names.filter((l) => limbs[l].segments.some((sg) => logical(sg.from) === logical(src)));
    if (b === null) {
      problems.push({ code: 'ASSEMBLE_LIMB_TAKES', object: `part "${src}" (config.limbs.${on[0]})`, detail: 'has no built source; supply the part a limb takes before cutting its pixels' });
      continue;
    }
    const own = new Int32Array(W * H).fill(-1);
    const before = opaqueOf(b.r);
    if (before === 0 && !emptyTargets?.has(src)) {
      problems.push({ code: 'ASSEMBLE_LIMB_TAKES', object: `part "${src}" (config.limbs.${on[0]})`, detail: 'has no opaque pixel to cut; a part with art is required — the limb takes its pixels' });
      continue;
    }
    const lns = on.map((l) => polylines.get(l) as Array<[number, number]>);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (b.r.data[p * 4 + 3] === 0) continue;
        own[p] = names.indexOf(on[on.length === 1 ? 0 : nearestLimb(lns, x, y)]);
      }
    }
    // Issue #446: when a covering limb on `src` declares `split` (`line` or `edge: "painting"`), reassign `own` so
    // the covering limb's pixels across the crossing stay on the covering limb and the seam follows the declared split.
    const coverLimb = on.find((l) => limbs[l].split !== undefined);
    if (coverLimb !== undefined && on.length >= 2) {
      const coverIdx = names.indexOf(coverLimb);
      const underNames = on.filter((l) => l !== coverLimb);
      const underIndices = underNames.map((l) => names.indexOf(l));
      const underPolys = underNames.map((l) => polylines.get(l) as Array<[number, number]>);
      assignCrossedLimbs(coverIdx, polylines.get(coverLimb) as Array<[number, number]>, limbs[coverLimb].split as NonNullable<AssemblyLimb['split']>, underIndices, underPolys, b.r, OPAQUE_ALPHA_ABOVE, own);
    }
    owners.set(src, own);
    jobs.push({ src, b, on, own, before });
  }
  // Place every cut on the selected lower source before any source is split.
  // A per-part layer change does not turn a logical elbow into two uncut layers.
  for (const { src, b, on, own } of jobs) {
    // Issue #360 (item 14): each joint of this part that declares cut_band has its cut placed, on the limb's own art.
    for (const l of on) {
      const li = names.indexOf(l);
      limbs[l].segments.forEach((sg, k) => {
        if (k === 0 || sg.cut_band === undefined || sg.from !== src || logical(limbs[l].segments[k - 1].from) !== logical(src)) return;
        const line = (lines.get(l) as Array<JointLine | null>)[k] as JointLine;
        const art = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && own[y * W + x] === li && b.r.data[(y * W + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE;
        const luma = (x: number, y: number): number => luma601(b.r.data[(y * W + x) * 4], b.r.data[(y * W + x) * 4 + 1], b.r.data[(y * W + x) * 4 + 2]);
        // The joint line on no art is ASSEMBLE_LIMB_JOINT_ON_ART at the caps; nothing is placed about it.
        if (limbRun(line, art, [0, 0, W - 1, H - 1]) === null) return;
        // An offset beyond every pixel centre's projection cannot cross art.
        // Include that first guaranteed miss to preserve the nearest-miss refusal for larger bands.
        const reach = Math.max(...[0, W - 1].flatMap(x => [0, H - 1].map(y => Math.abs(jointOffsets(line, x, y).along))));
        const band = Math.min(sg.cut_band, Math.ceil(reach + 1));
        const placed = placeCut(line, band, art, luma, [0, 0, W - 1, H - 1]);
        if (!placed.ok) {
          problems.push({
            code: 'ASSEMBLE_LIMB_CUT_BAND',
            object: `config.limbs.${l}.segments[${k}] (joint "${String(sg.joint)}", part "${sg.part}").cut_band`,
            detail: `is ${sg.cut_band}, and the line ${Math.abs(placed.offset)} px ${placed.offset < 0 ? 'before' : 'past'} the joint line, through [${shiftedAt(line, placed.offset).join(', ')}], crosses none of the limb's art within 1 px of that point — the band reaches past the limb there, and a cut placed off the art is no cut; a band whose every line crosses the limb is required — ${Math.abs(placed.offset) > 1 ? `cut_band ${Math.abs(placed.offset) - 1} or less` : 'leave cut_band out'}`,
          });
          return;
        }
        (cutLines.get(l) as Array<JointLine | null>)[k] = placed.line;
        placements.set(`${l}/${k}`, placed);
      });
    }
  }
  for (const { src, b, on, own, before: wholeBefore } of jobs) {
    let selectedBefore = 0;
    const segOverride = new Int32Array(W * H).fill(-1);
    const segAt = (l: string, x: number, y: number): number => {
      const segs = limbs[l].segments;
      const first = segs.findIndex((sg) => logical(sg.from) === logical(src));
      let last = first;
      while (last + 1 < segs.length && logical(segs[last + 1].from) === logical(src)) last++;
      return segmentOf(cutLines.get(l) as Array<JointLine | null>, first, last, x, y);
    };
    // Issue #400: when two forearm segments share `src` and their hand regions overlap, the overlap goes to the front
    // piece (the limb later in config.limbs) in one piece, and the back piece ends at its cuff.
    const forearms = on.flatMap((l) => {
      const li = names.indexOf(l);
      return limbs[l].segments.flatMap((sg, k) => {
        if (k === 0 || sg.joint !== 'elbow' || logical(sg.from) !== logical(src)) return [];
        const me = places.get(sg.bone) as BonePlace;
        return me.end === null ? [] : [{ limb: li, seg: k, elbow: me.at, wrist: me.end, isSeg: (x: number, y: number): boolean => segAt(l, x, y) === k }];
      });
    });
    for (let i = 0; i < forearms.length; i++) {
      for (let j = i + 1; j < forearms.length; j++) {
        assignOverlappingHands(forearms[i], forearms[j], W, H, own, segOverride);
      }
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (b.r.data[p * 4 + 3] === 0) continue;
        const l = names[own[p]];
        const k = segOverride[p] >= 0 ? segOverride[p] : segAt(l, x, y);
        const at = parts.findIndex((q) => q.limb === l && q.segment === k);
        if (parts[at].of !== src) continue;
        if (b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) selectedBefore++;
        rasters[at].data.set(b.r.data.subarray(p * 4, p * 4 + 4), p * 4);
        visibility?.copy(rasters[at], p, b.r);
        if (b.region === null || b.region.data[p] === 1) regions[at].data[p] = 1;
      }
    }
    const shares = parts.map((q, i) => ({ q, i })).filter(({ q }) => q.of === src);
    const counted = shares.map(({ q, i }) => ({ part: q.part, px: opaqueOf(rasters[i]) }));
    const before = sourceGroups.has(src) ? selectedBefore : wholeBefore;
    const sum = counted.reduce((a, c) => a + c.px, 0);
    if (sum !== before) {
      problems.push({ code: 'ASSEMBLE_COUNTS_ADD_UP', object: `part "${src}" (config.limbs)`, detail: `opaque px: ${before} before the limbs, ${sum} over their parts; equal is required (a bug in the assembler, not in the inputs)` });
    }
    for (const { q, i } of shares) {
      const writers = b.writers?.slice();
      pieces.set(i, { ...b, writers, r: rasters[i], region: regions[i], merged: mergedIn(b, regions[i]) });
      if (count(regions[i], regions[i]) === 0 && opaqueOf(rasters[i]) === 0 && !emptyTargets?.has(q.part)) {
        problems.push({
          code: 'ASSEMBLE_LIMB_PIXELS',
          object: `config.limbs.${q.limb}.segments[${q.segment}] (part "${q.part}")`,
          detail: `takes 0 of "${src}"'s ${before} opaque pixel(s); a segment with art is required — the joint lines through the bones' origins put none of the limb's pixels on this segment, or another limb's polyline lies nearer every one: move the bones onto the limb's art`,
        });
      }
    }
    counts.push({ of: src, before, shares: counted, joints: [] });
  }
  refuseIfAny(problems);
  return { pieces: parts.map((_, i) => pieces.get(i)!), rasters, regions, owners, counts, lines, cutLines, placements };
}
