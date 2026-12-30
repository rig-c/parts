import { type AssemblyLimb } from './assembly-reading.ts';
import { edgeLength } from './length.ts';
import { materialSource, type MaterialSource, materialRows, type MaterialRow, type MaterialEdge } from './cutmaterial.ts';
import { AUTOMATIC_WRITERS as AW, rgbaEqual } from './provenance.ts';
import type { PartVisibility } from './partvisibility.ts';
import { type BoneEntry, type Cut, type PlanEntry } from './config.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { type CapRecord, type LimbRecord } from './parts.ts';
import {
  assignCrossedLimbs,
  assignOverlappingHands,
  type BonePlace,
  bonePlaces,
  capBox,
  coveredRadius,
  type CutPlacement,
  featherWeight,
  halfWidthAbout,
  inDisc,
  jointLine,
  type JointLine,
  jointOffsets,
  limbPolyline,
  limbRun,
  luma601,
  nearestLimb,
  nearestOnLine,
  offLineFigure,
  pastJoint,
  placeCut,
  segmentOf,
} from './limbs.ts';
import { type Mask, newMask, newRaster, type Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import {
  type Built,
  type LimbPart,
  type CapFrom,
  CAP_FROM_LAYER,
  CAP_FROM_IMAGE,
  CAP_FROM_UPPER,
  CAP_FROM_LOWER,
  CAP_FROM_LOWER_KEPT,
} from './assemble-ownership.ts';
import { type DrawSlot } from './assemble-cuts.ts';

// ---------------------------------------------------------------------------
// limbs — a declared limb's parts cut at its joints (issue #349, src/limbs.ts)
// ---------------------------------------------------------------------------

/** What the limbs did to one part they took: its opaque pixels and each segment's share (`limbLines`). */
export interface LimbCount {
  of: string;
  before: number;
  shares: Array<{ part: string; px: number }>;
  /** The joints whose cap this part's segments carry, in `config.limbs` order. */
  joints: Array<{
    limb: string;
    joint: string;
    part: string;
    upper: string;
    cap: CapRecord;
    /** Issue #557: the parts the lower and the upper segment take, the half-width about the joint, and the short pixels within it. */
    from?: string;
    upperFrom?: string;
    half?: number;
    shortInHalf?: number;
  }>;
}

/**
 * What `cut_band` did at a joint (issue #360, item 14), for the `limb cap:`
 * line: the line chosen — its offset from the joint line and a point it
 * passes through — the stroke pixels it crosses, those the joint line
 * crosses, and the split that made a pixel a stroke.
 */
function cutPhrase(k: CapRecord, upper: string, lower: string): string {
  const off = k.cut_offset ?? 0;
  const where = off === 0 ? 'on the joint line' : `${Math.abs(off)} px ${off < 0 ? `before the joint line (toward "${upper}")` : `past the joint line (toward "${lower}")`}`;
  const stroke =
    k.stroke_luma_max === undefined
      ? `no stroke: the ${k.band_px ?? 0} px of the limb's art the band's lines cross hold one luma, so nothing splits from it`
      : `stroke: luma ${k.stroke_luma_max} or below, the Otsu split of the ${k.band_px ?? 0} px of the limb's art the band's lines cross`;
  return `cut_band ${k.cut_band ?? 0}: the cut ${where}, through [${(k.cut_at ?? k.at).join(', ')}], crosses ${k.cut_crossed ?? 0} stroke px; the joint line crosses ${k.joint_crossed ?? 0} (${stroke})`;
}

/**
 * Issue #557: the `LINT` line of a short cap — one whose disc, on the upper
 * side of the cut, holds pixels no layer of the limb gives (`short_px`, by
 * side of the limb's axis: `left` where a pixel centre's offset across the
 * axis is 0 or above, the side toward smaller x when the limb hangs down the
 * rig, `right` the other) — naming the limb, the joint, the part, both
 * figures, the radius and what filled the rest; with the half-disc, how many
 * of them `cap_shape: "disc"` would keep. Null for a cap that is not short.
 */
export function shortCapLint(j: LimbCount['joints'][number]): string | null {
  const k = j.cap;
  if (k.short_px === undefined) return null;
  const n = k.short_px.left + k.short_px.right;
  const where =
    j.from === undefined || j.upperFrom === undefined || j.upperFrom === j.from
      ? `the layer of "${j.from ?? j.part}" has no pixel of the limb`
      : `neither the layer of "${j.from}" nor that of "${j.upperFrom}" has a pixel of the limb`;
  const filled = [
    ...(k.image_px === undefined ? [] : [`${k.image_px} px from ${k.image_layer === undefined ? 'the cap image' : `the hidden-art layer ${k.image_layer}`}`]),
    `${k.layer_px} px from "${j.part}"'s layer`,
    `${k.upper_px ?? 0} px from "${j.upper}"`,
    // Issue #579: under cap_shape "ball", the lower half's written and kept pixels.
    ...(k.shape === 'ball' ? [`on the lower side ${k.lower_px ?? 0} px written, ${k.lower_kept_px ?? 0} px left as painted`] : []),
  ].join(', ');
  const lowerMiss = k.lower_missing_px ?? 0;
  const which =
    lowerMiss === 0
      ? `${n} px of the disc on the upper side of the cut, where ${where}`
      : lowerMiss === n
        ? `${n} px of the disc on the lower side of the cut (cap_shape "ball"), where "${j.part}"'s layer is transparent and no cap image gives a pixel`
        : `${n} px of the disc, ${n - lowerMiss} on the upper side of the cut, where ${where}, and ${lowerMiss} on the lower side (cap_shape "ball"), where "${j.part}"'s layer is transparent and no cap image gives a pixel`;
  const half = j.half ?? 0;
  const disc =
    k.shape !== undefined || j.shortInHalf === undefined
      ? ''
      : j.shortInHalf === 0
        ? `; under cap_shape "disc" the disc is the half-width about the joint, ${half} px, and none of them lies within it`
        : `; under cap_shape "disc" the disc is the half-width about the joint, ${half} px, and ${j.shortInHalf} of them lie within it`;
  return (
    `  LINT "${j.part}" cap at [${k.at[0]}, ${k.at[1]}] (limb "${j.limb}", joint "${j.joint}", radius ${k.radius} px): short_px left ${k.short_px.left}, right ${k.short_px.right}: ` +
    `no layer gives them — ${which}; the rest of the disc is filled, ${filled}${disc}`
  );
}

/**
 * The lines `assemble` prints for the limbs (issue #349), one per part a limb
 * took — `  limb cut: "<of>" opaque <n> = "<part>" <px> + …` — and one per
 * joint, its cap's pixels by where they came from. Empty without limbs.
 */
export function limbLines(counts: readonly LimbCount[]): string[] {
  const out: string[] = [];
  for (const c of counts) {
    out.push(`  limb cut: "${c.of}" opaque ${c.before} = ${c.shares.map((q) => `"${q.part}" ${q.px}`).join(' + ')}`);
    for (const j of c.joints) {
      const k = j.cap;
      const base = k.image_px === undefined ? `${k.layer_px} px from the layer` : `${k.image_px} px from ${k.image_layer === undefined ? 'the cap image' : `the hidden-art layer ${k.image_layer}`}, ${k.layer_px} px from the layer`;
      // Issue #360: what cap_shape "disc" and edge "feather" did, said only when declared, so a limb without them prints what it did.
      // Issue #557: the half-disc says it only when the neighbouring segment gave a pixel, so a full cap prints what it printed.
      const from = k.upper_px === undefined ? base : `${base}, ${k.upper_px} px from "${j.upper}"`;
      const radius =
        k.shape === undefined
          ? `a disc of radius ${k.radius} px (the limb ${k.width} px across the joint line)`
          : `a disc of radius ${k.radius} px (cap_shape "${k.shape}": the joint's distance to the nearer side of the limb, ${k.width} px across the joint line)`;
      // Issue #579: the ball's lower half, counted apart; the missing pixels the line names on the upper side are that side's.
      const lowerMiss = k.lower_missing_px ?? 0;
      const upperMiss = k.missing_px - lowerMiss;
      const paintThem = `paint them into a ${k.box[2]}x${k.box[3]} image whose pixel (i, j) is rig pixel (${k.box[0]} + i, ${k.box[1]} + j), and name it in the segment's "cap"`;
      const shaped = [
        ...(k.shape === 'ball'
          ? [
              `cap_shape "ball": on the lower side of the line ${k.lower_px ?? 0} px written into "${j.part}" from ${k.image_px === undefined ? 'a cap image (none is named)' : k.image_layer === undefined ? 'the cap image' : `the hidden-art layer ${k.image_layer}`} where its layer is transparent (alpha 0), ${k.lower_kept_px ?? 0} px left as painted, ${lowerMiss === 0 ? 'none missing' : `${lowerMiss} px missing — the layer is transparent there and no cap image gives a pixel, and the tool invents none: ${paintThem}`}`,
            ]
          : []),
        ...(k.edge === undefined ? [] : [`edge "feather": ${k.feathered_px ?? 0} px of "${j.upper}" faded across the ${k.feather_radius ?? 0} px about the joint that "${j.part}" covers at every turn`]),
        ...(k.cut_band === undefined ? [] : [cutPhrase(k, j.upper, j.part)]),
      ];
      const miss = upperMiss === 0 ? 'none missing' : `${upperMiss} px missing — the layer has no pixel there (hidden in the painting, or past the limb's outline), and the tool invents none: ${paintThem}`;
      out.push(
        `  limb cap: "${j.limb}" joint "${j.joint}" at [${k.at[0]}, ${k.at[1]}], on "${j.part}": ${radius}, box [${k.box.join(', ')}] — on the upper side of the line ${from}, ${miss}${shaped.map((q) => `; ${q}`).join('')}`,
      );
      const lint = shortCapLint(j);
      if (lint !== null) out.push(lint);
    }
  }
  return out;
}

/**
 * The draw order with the limbs in it (issue #349): each part a limb takes
 * leaves the order, and each limb's parts stand where its first segment's
 * part stood, lowest segment first (drawn behind), so the upper is drawn over
 * the lower at every joint; limbs whose first segment takes one part stand
 * there in `config.limbs` order (or with the `split` covering limb drawn in
 * front, issue #446). Without limbs, `order` as it was.
 */
export function limbOrder(order: readonly DrawSlot[], plan: readonly PlanEntry[], cuts: readonly Cut[], parts: readonly LimbPart[]): DrawSlot[] {
  if (parts.length === 0) return [...order];
  const nameOf = (d: DrawSlot): string | null => ('plan' in d ? plan[d.plan][0] : 'cut' in d ? cuts[d.cut].into : null);
  const taken = new Set(parts.map((q) => q.of));
  const out: DrawSlot[] = [];
  for (const d of order) {
    const n = nameOf(d);
    if (n === null || !taken.has(n)) {
      out.push(d);
      continue;
    }
    const limbs = [...new Set(parts.filter((q) => q.segment === 0 && q.of === n).map((q) => q.limb))].sort(
      (a, b) => (parts.some((q) => q.limb === a && q.of === n && q.covering === true) ? 1 : 0) - (parts.some((q) => q.limb === b && q.of === n && q.covering === true) ? 1 : 0),
    );
    for (const l of limbs) {
      const mine = parts.map((q, i) => ({ q, i })).filter(({ q }) => q.limb === l);
      for (const { i } of [...mine].reverse()) out.push({ limb: i });
    }
  }
  return out;
}

/** The point a joint line moved `offset` px along its axis passes through, to 3 places (issue #360, `cut_band`). */
function shiftedAt(line: JointLine, offset: number): [number, number] {
  return [pyRound(line.at[0] + offset * line.axis[0], 3), pyRound(line.at[1] + offset * line.axis[1], 3)];
}

/**
 * Issue #564: where an `assemble.cuts` entry from a part a limb takes lies
 * against that limb. The segments of a limb that take the part are a run
 * `k0 .. k1` (`CONFIG_LIMB_FROM_RUN` keeps them consecutive), and the run's
 * pixels lie between two joint lines: the line of the joint above `k0` when
 * `k0` sits below one (a joint between two layers), and the line of the joint
 * below `k1` when a segment follows it (the ankle under a shin that takes the
 * legwear). A pixel the cut takes (alpha above 0 in its piece) is outside the
 * run when it lies past the lower line, or not past the upper line and — read
 * after the limbs are cut, with `caps` — outside the disc of that joint's cap,
 * which the run's own layer fills there first. Anything else lies in a
 * segment's band, and the cut is refused: the pixels would leave a segment
 * that holds them, and the bend would open where the layer was cut. Every
 * limb taking the part is read. `past` is the segment a taken pixel lies in
 * when every one lies past the lower line — the one below that joint, or
 * below the deepest joint line all of them are past — and is what the `cut:`
 * line names. Without `caps` the lines alone are read; with them only the
 * discs, for the pixels the lines let through.
 */
export function limbBands(
  cuts: readonly Cut[],
  pieces: ReadonlyArray<Built | null>,
  limbs: Readonly<Record<string, AssemblyLimb>>,
  bones: readonly BoneEntry[],
  W: number,
  H: number,
  caps: ((limb: string, segment: number) => CapRecord | undefined) | null,
  tips?: Record<string, [number, number]>,
): { problems: Problem[]; past: Map<number, { limb: string; joint: string; part: string; bone: string }> } {
  const problems: Problem[] = [];
  const past = new Map<number, { limb: string; joint: string; part: string; bone: string }>();
  const places = bonePlaces(bones, tips);
  const lineAbove = (l: string, k: number): JointLine | null => {
    const segs = limbs[l].segments;
    const up = places.get(segs[k - 1].bone);
    const me = places.get(segs[k].bone);
    if (up === undefined || me === undefined) return null;
    const end = me.end ?? (k + 1 < segs.length ? (places.get(segs[k + 1].bone)?.at ?? null) : null);
    return jointLine(up.at, me.at, end);
  };
  const fmt = (q: readonly number[]): string => `[${q.map((n) => pyRound(n, 3)).join(', ')}]`;
  cuts.forEach((q, i) => {
    const piece = pieces[i];
    if (piece === null) return;
    const taken: number[] = [];
    for (let p = 0; p < W * H; p++) if (piece.r.data[p * 4 + 3] > 0) taken.push(p);
    for (const l of Object.keys(limbs)) {
      const segs = limbs[l].segments;
      const k0 = segs.findIndex((sg) => sg.from === q.from);
      if (k0 < 0) continue;
      let k1 = k0;
      while (k1 + 1 < segs.length && segs[k1 + 1].from === q.from) k1++;
      const upper = k0 > 0 ? lineAbove(l, k0) : null;
      const lower = k1 + 1 < segs.length ? lineAbove(l, k1 + 1) : null;
      // A joint with no line is ASSEMBLE_LIMB_JOINT, refused by cutLimbs by name; nothing is read about it here.
      if ((k0 > 0 && upper === null) || (k1 + 1 < segs.length && lower === null)) continue;
      const cap = caps === null || upper === null ? undefined : caps(l, k0);
      const inside: number[] = [];
      let below = 0;
      for (const p of taken) {
        const x = p % W;
        const y = Math.floor(p / W);
        if (lower !== null && pastJoint(lower, x, y)) {
          below++;
          continue;
        }
        if (upper !== null && !pastJoint(upper, x, y)) {
          if (caps === null || cap === undefined || !inDisc(cap.at, cap.radius, x, y)) continue;
        } else if (caps !== null) continue;
        inside.push(p);
      }
      const object = `config.assemble.cuts[${i}] (part "${q.into}")`;
      const wanted = [
        ...(lower === null ? [] : [`past joint "${String(segs[k1 + 1].joint)}"'s line (through ${fmt(lower.at)}, axis ${fmt(lower.axis)})`]),
        ...(upper === null ? [] : [`before joint "${String(segs[k0].joint)}"'s line (through ${fmt(upper.at)}, axis ${fmt(upper.axis)})${cap === undefined ? '' : ` and outside its cap's disc, radius ${cap.radius} px about ${fmt(cap.at)}`}`]),
      ];
      if (inside.length > 0) {
        const f = inside[0];
        const fx = f % W;
        const fy = Math.floor(f / W);
        let k = k0;
        if (caps === null) {
          for (let ln = k < k1 ? lineAbove(l, k + 1) : null; ln !== null && pastJoint(ln, fx, fy); ln = k < k1 ? lineAbove(l, k + 1) : null) k++;
        }
        const band =
          caps !== null
            ? `the cap of joint "${String(segs[k0].joint)}" on "${segs[k0].part}" (radius ${(cap as CapRecord).radius} px about ${fmt((cap as CapRecord).at)}), which "${q.from}"'s pixels fill there`
            : `the band of "${segs[k].part}"${k > 0 ? ` below joint "${String(segs[k].joint)}"` : ''}${k + 1 < segs.length ? `${k > 0 ? ' and' : ''} above joint "${String(segs[k + 1].joint)}"` : ' to the limb\'s end'}`;
        problems.push({
          code: 'ASSEMBLE_CUT_CROSSES_LIMB',
          object,
          detail: `takes ${inside.length} of its ${taken.length} pixel(s) of "${q.from}" inside limb "${l}", the first at ${fx},${fy}, in ${band}; "${q.from}" is the layer config.limbs.${l} cuts at its joints, and a cut from it may lie only where no segment of the limb holds it — every pixel it takes ${wanted.length === 0 ? `outside the limb, and the limb has no joint before or past its segments that take "${q.from}" (they are all of it), so no pixel is` : wanted.join(', or ')} is required: move the polygon, or give the pixels to a segment of the limb instead`,
        });
      } else if (caps === null && lower !== null && below === taken.length && taken.length > 0) {
        let j = k1 + 1;
        for (let ln = j + 1 < segs.length ? lineAbove(l, j + 1) : null; ln !== null && taken.every((p) => pastJoint(ln as JointLine, p % W, Math.floor(p / W))); ln = j + 1 < segs.length ? lineAbove(l, j + 1) : null) j++;
        if (!past.has(i)) past.set(i, { limb: l, joint: String(segs[j].joint), part: segs[j].part, bone: segs[j].bone });
      }
    }
  });
  return { problems, past };
}

/**
 * Cut every declared limb (module comment of `src/limbs.ts`): each part a limb
 * takes is split among the limbs that take it (nearest polyline), then each
 * limb's share among its segments (the joint lines), and each segment below a
 * joint gets its cap. Every refusal is collected and thrown at once:
 * `ASSEMBLE_LIMB_TAKES` (a limb takes a part with no pixel), `ASSEMBLE_LIMB_JOINT`
 * (no joint line: the upper bone has no length, or the limb folds back on
 * itself), `ASSEMBLE_LIMB_JOINT_ON_ART` (the joint is not on the limb's art,
 * so it has no width), `ASSEMBLE_LIMB_PIXELS` (a segment gets no opaque
 * pixel), `ASSEMBLE_LIMB_CAP_PRESENT`, `ASSEMBLE_LIMB_CAP_SIZE` and
 * `ASSEMBLE_LIMB_CAP_EMPTY` (a cap image the caller did not hand over, not the
 * box's size, or transparent over every cap pixel).
 */
export function cutLimbs(
  limbs: Readonly<Record<string, AssemblyLimb>>,
  bones: readonly BoneEntry[],
  caps: ReadonlyMap<string, Raster>,
  W: number,
  H: number,
  builtOf: (name: string) => Built | null,
  opaqueOf: (r: Raster) => number,
  mergedIn: (b: Built, region: Mask) => number,
  count: (m: Mask | null, region: Mask) => number,
  hiddenOf: (part: string) => HiddenArt | null = () => null,
  readHidden: (layer: string, by: string) => void = () => undefined,
  tips?: Record<string, [number, number]>,
  sourceGroups: ReadonlyMap<string, string> = new Map(),
  emptyTargets?: ReadonlySet<string>,
  visibility?: PartVisibility,
): { parts: LimbPart[]; pieces: Built[]; counts: LimbCount[]; capFrom: Array<CapFrom | null>; material: MaterialRow[]; sources: MaterialSource[] } {
  const logical = (source: string): string => sourceGroups.get(source) ?? source;
  const names = Object.keys(limbs);
  if (names.length === 0) return { parts: [], pieces: [], counts: [], capFrom: [], material: [], sources: [] };
  const problems: Problem[] = [];
  const places = bonePlaces(bones, tips);
  const parts: LimbPart[] = [];
  for (const l of names) {
    const covering = limbs[l].split !== undefined;
    limbs[l].segments.forEach((sg, k) =>
      parts.push({ limb: l, segment: k, part: sg.part, of: sg.from, ...(covering ? { covering: true } : {}), record: { name: l, segment: k, of: logical(sg.from), bone: sg.bone, ...(k === 0 ? {} : { joint: sg.joint as string, ...(sg.range === undefined ? {} : { range: [sg.range[0], sg.range[1]] as [number, number] }) }) } }),
    );
  }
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
        if (line === null) {
          problems.push({
            code: 'ASSEMBLE_LIMB_JOINT',
            object: `config.limbs.${l}.segments[${k}] (joint "${String(sg.joint)}")`,
            detail: `has no joint line: "${segs[k - 1].bone}" at [${up.at.join(', ')}] and "${sg.bone}" at [${me.at.join(', ')}]${end === null ? '' : ` ending at [${end.join(', ')}]`} ${up.at[0] === me.at[0] && up.at[1] === me.at[1] ? 'stand on one point, so the upper bone has no direction' : 'point straight back at each other, so the two directions cancel'}; bones that give the limb an axis at the joint are required`,
          });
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
  const pieces: Array<Built | null> = parts.map(() => null);
  const rasters = parts.map(() => newRaster(W, H));
  const regions = parts.map(() => newMask(W, H));
  /** For each part taken, which limb (index into names) owns each pixel, -1 where it has none. */
  const owners = new Map<string, Int32Array>();
  const counts: LimbCount[] = [];
  // Issue #603: which count of its cap each pixel of a lower segment's cap box was counted in, for the set exclusion.
  const capFrom: Array<CapFrom | null> = parts.map(() => null);
  const jobs: Array<{ src: string; b: Built; on: string[]; own: Int32Array; before: number }> = [];
  for (const src of sources) {
    const b = builtOf(src);
    if (b === null) continue;
    const on = names.filter((l) => limbs[l].segments.some((sg) => logical(sg.from) === logical(src)));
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
        const placed = placeCut(line, sg.cut_band, art, luma, [0, 0, W - 1, H - 1]);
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
    owners.set(src, own);
    const shares = parts.map((q, i) => ({ q, i })).filter(({ q }) => q.of === src);
    const counted = shares.map(({ q, i }) => ({ part: q.part, px: opaqueOf(rasters[i]) }));
    const before = sourceGroups.has(src) ? selectedBefore : wholeBefore;
    const sum = counted.reduce((a, c) => a + c.px, 0);
    if (sum !== before) {
      problems.push({ code: 'ASSEMBLE_COUNTS_ADD_UP', object: `part "${src}" (config.limbs)`, detail: `opaque px: ${before} before the limbs, ${sum} over their parts; equal is required (a bug in the assembler, not in the inputs)` });
    }
    for (const { q, i } of shares) {
      const writers = b.writers?.slice();
      pieces[i] = { ...b, writers, r: rasters[i], region: regions[i], merged: mergedIn(b, regions[i]) };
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
  // The caps, after every part is split, so a cap reads the limb's art in the layer as the painting has it.
  for (const l of names) {
    const segs = limbs[l].segments;
    segs.forEach((sg, k) => {
      if (k === 0) return;
      const line = (lines.get(l) as Array<JointLine | null>)[k] as JointLine;
      const li = names.indexOf(l);
      const upFrom = segs[k - 1].from;
      const art = (x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const p = y * W + x;
        for (const src of new Set([upFrom, sg.from])) {
          const b = builtOf(src);
          if (b !== null && owners.get(src)?.[p] === li && b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) return true;
        }
        return false;
      };
      const sharedArt = (x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= W || y >= H) return false;
        const p = y * W + x;
        for (const src of new Set([upFrom, sg.from])) {
          const b = builtOf(src);
          if (b !== null && b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) return true;
        }
        return false;
      };
      const hasCoverSplit = names.some((other) => other !== l && limbs[other].split !== undefined && limbs[other].segments.some((osg) => osg.from === upFrom || osg.from === sg.from));
      const object = `config.limbs.${l}.segments[${k}] (joint "${String(sg.joint)}", part "${sg.part}")`;
      const run = limbRun(line, art, [0, 0, W - 1, H - 1]) ?? (hasCoverSplit ? limbRun(line, sharedArt, [0, 0, W - 1, H - 1]) : null);
      if (run === null && emptyTargets?.has(sg.part)) return;
      if (run === null) {
        problems.push({
          code: 'ASSEMBLE_LIMB_JOINT_ON_ART',
          object,
          detail: `the joint, "${sg.bone}"'s origin at [${line.at.join(', ')}], lies on none of the limb's art within 1 px along its joint line (${offLineFigure(nearestOnLine(line, art, [0, 0, W - 1, H - 1]))}), so the limb has no width there to size the cap by; a bone origin on the limb's art (alpha above ${OPAQUE_ALPHA_ABOVE}) is required — move the bone onto the joint`,
        });
        return;
      }
      // The width to 3 places (src/round.ts): a measured length, and a radius the line and the record print as read.
      const w3 = pyRound(run[1] - run[0] + 1, 3);
      // Issue #360: under cap_shape "disc" the radius is the half-width about the joint (src/limbs.ts), to 3 places as well.
      // Issue #579: cap_shape "ball" is that disc and its upper half, and its lower half too (below).
      const ball = sg.cap_shape === 'ball';
      const disc = sg.cap_shape === 'disc' || ball;
      const half = halfWidthAbout(run);
      if (disc && half <= 0) {
        problems.push({
          code: 'ASSEMBLE_LIMB_JOINT_ON_ART',
          object,
          detail: `the joint, "${sg.bone}"'s origin at [${line.at.join(', ')}], lies on the edge of the limb's art along its joint line — the run of art reaches ${pyRound(run[1] + 0.5, 3)} px from it one way and ${pyRound(0.5 - run[0], 3)} px the other — so cap_shape "${String(sg.cap_shape)}" has no half-width about it; a bone origin inside the limb's art is required — move the bone onto the joint`,
        });
        return;
      }
      const radius = disc ? pyRound(half, 3) : w3 / 2;
      const box = capBox(line.at, radius);
      const at = parts.findIndex((q) => q.limb === l && q.segment === k);
      const upAt = parts.findIndex((q) => q.limb === l && q.segment === k - 1);
      const upper = rasters[upAt];
      if (sg.hybrid !== undefined) {
        // Geometry only: the band replaces the cap, and never reads hidden fill.
        parts[at].record.cap = { at: [...line.at], width: w3, radius, box, layer_px: 0, missing_px: 0 };
        return;
      }
      // Issue #359: the lower segment's part's hidden-art layer is its cap when the segment names no cap image; with one named, a refusal.
      const hidden = hiddenOf(sg.from);
      if (hidden !== null && sg.cap !== undefined) {
        problems.push({ code: 'ASSEMBLE_HIDDEN_ONE_SOURCE', object: `${object}.cap`, detail: `names ${sg.cap}, and "${sg.from}" also has the hidden-art layer ${hidden.layer}; one source of the cap's art is required — remove cap, or the hidden-art layer` });
        return;
      }
      const img = sg.cap === undefined ? (hidden === null ? null : boxOf(hidden.raster, box[0], box[1], box[2], box[3], visibility)) : (caps.get(`${l}/${k}`) ?? null);
      if (sg.cap !== undefined && img === null) {
        problems.push({ code: 'ASSEMBLE_LIMB_CAP_PRESENT', object: `${object}.cap`, detail: `names ${sg.cap}, and no image was handed to the stage for it; the decoded PNG is required (a caller of assemble() reads the file)` });
        return;
      }
      if (img !== null && (img.width !== box[2] || img.height !== box[3])) {
        problems.push({
          code: 'ASSEMBLE_LIMB_CAP_SIZE',
          object: `${object}.cap`,
          detail: `${String(sg.cap)} is ${img.width}x${img.height}; the cap's box is ${box[2]}x${box[3]} at ${box[0]},${box[1]} (the pixels within ${radius} px of the joint, in rig pixels), and an image of exactly that size is required — its pixel (i, j) is rig pixel (${box[0]} + i, ${box[1]} + j)`,
        });
        return;
      }
      const lower = rasters[at];
      const capWrite = (p: number, data: Uint8ClampedArray, offset: number): void => {
        const ids = (pieces[at] as Built).writers;
        if (ids !== undefined && !rgbaEqual(lower.data, p * 4, data, offset)) ids[p] = AW.limbCap;
      };
      const lowerSrc = builtOf(sg.from) as Built;
      // Issue #360 (cut_band): the cap's pixels are the disc's on the upper side of the cut, wherever it was placed.
      const cut = (cutLines.get(l) as Array<JointLine | null>)[k] as JointLine;
      const placed = placements.get(`${l}/${k}`);
      const ownLower = owners.get(sg.from) as Int32Array;
      let layerPx = 0;
      let imagePx = 0;
      let upperPx = 0;
      let missing = 0;
      // Issue #557: the cap's shortfall by side of the limb's axis (left: across >= 0), and how much of it lies within
      // the half-width about the joint, the disc cap_shape "disc" would keep.
      let shortLeft = 0;
      let shortRight = 0;
      let shortInHalf = 0;
      // Issue #579: the ball's lower half — written from the image where the lower piece's pixel is transparent, kept
      // where the piece has a pixel, missing where neither gives one.
      let lowerPx = 0;
      let lowerKept = 0;
      let lowerMissing = 0;
      const from: CapFrom = { box, codes: new Uint8Array(Math.max(0, box[2]) * Math.max(0, box[3])) };
      const mark = (x: number, y: number, code: number): void => {
        from.codes[(y - box[1]) * box[2] + (x - box[0])] = code;

      };
      for (let y = Math.max(0, box[1]); y < Math.min(H, box[1] + box[3]); y++) {
        for (let x = Math.max(0, box[0]); x < Math.min(W, box[0] + box[2]); x++) {
          if (!inDisc(line.at, radius, x, y)) continue;
          const p = y * W + x;
          const u = img === null ? -1 : ((y - box[1]) * img.width + (x - box[0])) * 4;
          if (pastJoint(cut, x, y)) {
            if (!ball) continue;
            // Transparent is alpha 0, the reading the upper half's fill gives a layer's and the image's pixel: no pixel the
            // lower piece paints, however faint, changes.
            if (lower.data[p * 4 + 3] > 0) {
              lowerKept++;
              mark(x, y, CAP_FROM_LOWER_KEPT);
            } else if (img !== null && img.data[u + 3] > 0) {
              capWrite(p, img.data, u);
              lower.data.set(img.data.subarray(u, u + 4), p * 4);
              visibility?.copy(lower, p, img, u / 4);
              lowerPx++;
              mark(x, y, CAP_FROM_LOWER);
            } else {
              lowerMissing++;
              missing++;
              if (jointOffsets(line, x, y).across >= 0) shortLeft++;
              else shortRight++;
            }
            continue;
          }
          if (img !== null && img.data[u + 3] > 0) {
            capWrite(p, img.data, u);
              lower.data.set(img.data.subarray(u, u + 4), p * 4);
              visibility?.copy(lower, p, img, u / 4);
            imagePx++;
            mark(x, y, CAP_FROM_IMAGE);
          } else if (ownLower[p] === li && lowerSrc.r.data[p * 4 + 3] > 0) {
            capWrite(p, lowerSrc.r.data, p * 4);
            lower.data.set(lowerSrc.r.data.subarray(p * 4, p * 4 + 4), p * 4);
            visibility?.copy(lower, p, lowerSrc.r);
            layerPx++;
            mark(x, y, CAP_FROM_LAYER);
          } else if (upper.data[p * 4 + 3] > 0) {
            // Issue #360: the disc is filled from the art — the upper segment's, where the lower's layer has none.
            // Issue #557: under either shape — the half-disc too takes the neighbouring segment's pixels, so a cap is
            // short only where no layer of the limb gives a pixel.
            capWrite(p, upper.data, p * 4);
            lower.data.set(upper.data.subarray(p * 4, p * 4 + 4), p * 4);
            visibility?.copy(lower, p, upper);
            upperPx++;
            mark(x, y, CAP_FROM_UPPER);
          } else {
            missing++;
            if (jointOffsets(line, x, y).across >= 0) shortLeft++;
            else shortRight++;
            if (inDisc(line.at, half, x, y)) shortInHalf++;
          }
        }
      }
      if (img !== null && imagePx + lowerPx === 0 && hidden === null && !emptyTargets?.has(sg.part)) {
        problems.push({
          code: 'ASSEMBLE_LIMB_CAP_EMPTY',
          object: `${object}.cap`,
          detail: ball
            ? `${String(sg.cap)} gives none of the cap's pixels: it is transparent over the disc's upper half and over every pixel of its lower half where "${sg.part}"'s layer is transparent (cap_shape "ball", issue #579); an image that gives at least one is required — to keep the layer's cap, drop cap`
            : `${String(sg.cap)} is transparent over every one of the cap's pixels; an image that gives at least one is required — to keep the layer's cap, drop cap`,
        });
        return;
      }
      // Issue #360: under edge "feather", the upper piece fades out across the cap, over the lower's opaque pixels only.
      let featheredPx = 0;
      let band = 0;
      if (sg.edge === 'feather') {
        const upperRegion = regions[upAt];
        const upPiece = pieces[upAt] as Built;
        const featheredMask = (upPiece.feathered ??= newMask(W, H));
        band = pyRound(Math.max(0, coveredRadius(line.at, radius, (x, y) => x >= 0 && y >= 0 && x < W && y < H && lower.data[(y * W + x) * 4 + 3] === 255)), 3);
        const fb = capBox(line.at, band);
        for (let y = Math.max(0, fb[1]); y < Math.min(H, fb[1] + fb[3]); y++) {
          for (let x = Math.max(0, fb[0]); x < Math.min(W, fb[0] + fb[2]); x++) {
            if (band === 0 || !inDisc(line.at, band, x, y) || pastJoint(cut, x, y)) continue;
            const p = y * W + x;
            const ua = upper.data[p * 4 + 3];
            if (ua === 0) continue;
            const o = jointOffsets(line, x, y);
            const na = Math.floor(ua * featherWeight(band, o.along, o.across, placed?.offset ?? 0) + 0.5);
            if (na === ua) continue;
            if (na === 0) upper.data.fill(0, p * 4, p * 4 + 4);
            else upper.data[p * 4 + 3] = na;
            visibility?.forgetNative(upper, p);
            // Issue #444: a pixel the feather ramp fades to alpha <= OPAQUE_ALPHA_ABOVE is no longer opaque on the
            // upper piece (its opacity is carried by the lower segment's opaque cap beneath), so it leaves the upper
            // piece's region and its remaining ramp is marked feathered so pushBackFringe does not clear the fade.
            if (na <= OPAQUE_ALPHA_ABOVE) upperRegion.data[p] = 0;
            else featheredMask.data[p] = 1;
            if (upPiece.writers !== undefined) upPiece.writers[p] = AW.limbFeather;
            featheredPx++;
          }
        }
      }
      const cap: CapRecord = {
        at: [line.at[0], line.at[1]],
        width: w3,
        radius,
        box,
        layer_px: layerPx,
        ...(img === null ? {} : { image_px: imagePx }),
        ...(hidden === null ? {} : { image_layer: hidden.layer }),
        missing_px: missing,
        ...(missing === 0 ? {} : { short_px: { left: shortLeft, right: shortRight } }),
        ...(ball
          ? { shape: 'ball' as const, upper_px: upperPx, lower_px: lowerPx, lower_kept_px: lowerKept, lower_missing_px: lowerMissing }
          : disc
            ? { shape: 'disc' as const, upper_px: upperPx }
            : upperPx === 0
              ? {}
              : { upper_px: upperPx }),
        ...(sg.edge === 'feather' ? { edge: 'feather' as const, feather_radius: band, feathered_px: featheredPx } : {}),
        ...(placed === undefined
          ? {}
          : {
              cut_band: sg.cut_band as number,
              cut_offset: placed.offset,
              cut_at: shiftedAt(line, placed.offset),
              cut_crossed: placed.crossed,
              joint_crossed: placed.jointCrossed,
              band_px: placed.bandPx,
              ...(placed.strokeLumaMax === null ? {} : { stroke_luma_max: placed.strokeLumaMax }),
            }),
      };
      if (hidden !== null) readHidden(hidden.layer, `config.limbs.${l}.segments[${k}].cap (part "${sg.part}")`);
      parts[at].record.cap = cap;
      capFrom[at] = from;
      const c = counts.find((q) => q.of === sg.from);
      if (c !== undefined && sg.hybrid === undefined) c.joints.push({ limb: l, joint: String(sg.joint), part: sg.part, upper: segs[k - 1].part, cap, from: sg.from, upperFrom: upFrom, half: pyRound(half, 3), shortInHalf });
    });
  }
  refuseIfAny(problems);
  // Issue #399: transfer the continuous source band after the cut control has
  // measured its joint. Remove its caps: only immutable source pixels enter the band.
  for (const l of names) {
    const segs = limbs[l].segments;
    segs.forEach((sg, k) => {
      if (sg.hybrid === undefined || k === 0) return;
      const object = `config.limbs.${l}.segments[${k}].hybrid`;
      if (sg.from !== segs[k - 1].from) {
        problems.push({ code: 'ASSEMBLE_HYBRID_SOURCE', object, detail: `takes "${sg.from}" below and "${segs[k - 1].from}" above; one continuous source layer is required — select the same layer for both rigid neighbours` });
        return;
      }
      const line = (lines.get(l) as Array<JointLine | null>)[k] as JointLine;
      const source = builtOf(sg.from) as Built;
      const li = names.indexOf(l), own = owners.get(sg.from) as Int32Array;
      const art = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && own[y * W + x] === li && source.r.data[(y * W + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE;
      const run = limbRun(line, art, [0, 0, W - 1, H - 1]);
      if (run === null && emptyTargets?.has(sg.hybrid.part)) return;
      const measuredWidth = run === null ? 0 : 2 * halfWidthAbout(run);
      const width = sg.hybrid.width ?? measuredWidth;
      const upper = places.get(segs[k - 1].bone) as BonePlace;
      const lower = places.get(sg.bone) as BonePlace;
      const reach = (p: readonly number[]): number => Math.abs((p[0] - line.at[0]) * line.axis[0] + (p[1] - line.at[1]) * line.axis[1]);
      const end = lower.end;
      const prev = k > 1 ? segs[k - 1].hybrid?.width : undefined;
      if (run === null || !(width > 0) || end === null || width / 2 >= Math.min(reach(upper.at), reach(end)) || (prev !== undefined && (prev + width) / 2 >= reach(upper.at))) {
        problems.push({ code: 'ASSEMBLE_HYBRID_WIDTH', object, detail: `width ${width} rig px at [${line.at.join(', ')}]; a positive art crossing and a band strictly inside both bone spans, without adjacent-band overlap, are required` });
        return;
      }
      const upAt = parts.findIndex((q) => q.limb === l && q.segment === k - 1 && q.record.band === undefined);
      const loAt = parts.findIndex((q) => q.limb === l && q.segment === k && q.record.band === undefined);
      const earlier = parts.filter((q) => q.limb === l && q.record.band !== undefined);
      const overlap = earlier.find((q) => {
        const h = q.record.band as NonNullable<LimbRecord['band']>;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          if (!art(x, y)) continue;
          const d = Math.abs((x + 0.5 - h.at[0]) * h.axis[0] + (y + 0.5 - h.at[1]) * h.axis[1]);
          if (d <= h.width / 2 + 1 && Math.abs(jointOffsets(line, x, y).along) <= width / 2 + 1) return true;
        }
        return false;
      });
      if (overlap !== undefined) {
        problems.push({ code: 'ASSEMBLE_HYBRID_OVERLAP', object, detail: `overlaps band "${overlap.part}" on source art; disjoint joint bands are required — reduce their widths` });
        return;
      }
      const r = newRaster(W, H), region = newMask(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const p = y * W + x;
        if (own[p] !== li) continue;
        const along = jointOffsets(line, x, y).along;
        // One source pixel of overlap at each boundary keeps bilinear samples
        // opaque. The overlap is wholly bound to the matching rigid carrier.
        if (Math.abs(along) <= width / 2 + 1) {
          r.data.set(source.r.data.subarray(p * 4, p * 4 + 4), p * 4);
          visibility?.copy(r, p, source.r);
          region.data[p] = source.region === null ? 1 : source.region.data[p];
        }
        if (along > -width / 2) { rasters[upAt].data.fill(0, p * 4, p * 4 + 4); regions[upAt].data[p] = 0; }
        if (along < width / 2) { rasters[loAt].data.fill(0, p * 4, p * 4 + 4); regions[loAt].data[p] = 0; }
      }
      const base = parts[loAt].record;
      const geometry = {
        upper: segs[k - 1].bone, width, measured_width: measuredWidth,
        radius: (base.cap as CapRecord).radius,
        at: [...line.at] as [number, number], axis: [...line.axis] as [number, number],
      };
      delete base.cap;
      base.hybrid = { part: sg.hybrid.part, ...geometry };
      capFrom[loAt] = null;
      parts.push({ limb: l, segment: k, part: sg.hybrid.part, of: sg.from, record: { name: l, segment: k, of: base.of, bone: sg.bone, joint: sg.joint, band: geometry } });
      const writers = source.writers?.slice();
      pieces.push({ ...source, writers, r, region, merged: mergedIn(source, region) });
      capFrom.push(null);
      // Existing piece objects refer to the same raster and mask.
      for (const i of [upAt, loAt]) (pieces[i] as Built).merged = mergedIn(pieces[i] as Built, regions[i]);
    });
  }
  refuseIfAny(problems);
  const material: MaterialRow[] = [];
  const sourceReadings: MaterialSource[] = [];
  for (const l of names) limbs[l].segments.forEach((sg, k) => {
    if (k === 0) return;
    const line = (lines.get(l) as Array<JointLine | null>)[k];
    if (line === null) return;
    const lo = parts.findIndex(p => p.part === sg.part);
    const source = [...new Set([limbs[l].segments[k - 1].from, sg.from])].flatMap(name => {
      const b = builtOf(name);
      if (b === null) return [];
      // Match segmentation and cap source ownership, after crossing/hand reassignment.
      // Evidence must never borrow another limb's island or mutate its source raster.
      const image = { ...b.r, data: b.r.data.slice() };
      const owned = owners.get(name), li = names.indexOf(l);
      for (let p = 0; p < W * H; p++) if (owned?.[p] !== li) image.data.fill(0, p * 4, p * 4 + 4);
      return [{ x: 0, y: 0, image }];
    });
    const own = [lo, ...(sg.hybrid === undefined ? [] : [parts.findIndex(p => p.part === sg.hybrid?.part)])].filter(i => i >= 0).map(i => ({ x: 0, y: 0, image: (pieces[i] as Built).r }));
    const t: [number, number] = [-line.axis[1], line.axis[0]], r = edgeLength(W, H);
    const edge: MaterialEdge = { a: [line.at[0] - r * t[0], line.at[1] - r * t[1]], b: [line.at[0] + r * t[0], line.at[1] + r * t[1]], inward: line.axis };
    sourceReadings.push(materialSource(sg.part, [...new Set([limbs[l].segments[k - 1].from, sg.from])], [edge], source));
    material.push(...materialRows(sg.part, undefined, [edge], source, own).map(row => ({ ...row, joint: String(sg.joint) })));
  });
  return { parts, pieces: pieces as Built[], counts, capFrom, material, sources: sourceReadings };
}

/** A part's hidden art in rig space (issue #359): the layer's `<run>:<name>`, and the layer warped as its run's layers are. */
export interface HiddenArt {
  layer: string;
  raster: Raster;
}

/** Pixels over the box, transparent where the box reaches past the image. */
export function boxOf(r: Raster, x0: number, y0: number, w: number, h: number, visibility?: PartVisibility): Raster {
  const out = newRaster(w, h);
  for (let y = 0; y < h; y++) {
    const sy = y0 + y;
    if (sy < 0 || sy >= r.height) continue;
    for (let x = 0; x < w; x++) {
      const sx = x0 + x;
      if (sx < 0 || sx >= r.width) continue;
      out.data.set(r.data.subarray((sy * r.width + sx) * 4, (sy * r.width + sx) * 4 + 4), (y * w + x) * 4);
      visibility?.copy(out, y * w + x, r, sy * r.width + sx);
    }
  }
  return out;
}
