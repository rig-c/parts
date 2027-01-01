import type { AssemblyLimb } from './assembly-reading.ts';
import type { DrawSlot } from './assemble-cuts.ts';
import { fillLimbCaps, type HiddenArt } from './assemble-limbs-caps.ts';
import { transferHybridBands } from './assemble-limbs-hybrid.ts';
import { limbInputProblems } from './assemble-limbs-inputs.ts';
import type { LimbCount } from './assemble-limbs-report.ts';
import { splitLimbSegments } from './assemble-limbs-segments.ts';
import type { CapFrom } from './assemble-ownership-cap-ledger.ts';
import type { Built, LimbPart } from './assemble-ownership-model.ts';
import type { BoneEntry, Cut, PlanEntry } from './config.ts';
import { materialSource, materialRows, type MaterialSource, type MaterialRow, type MaterialEdge } from './cutmaterial.ts';
import { refuseIfAny } from './errors.ts';
import { edgeLength } from './length.ts';
import { bonePlaces } from './limbs-bones.ts';
import type { JointLine } from './limbs-geometry.ts';
import type { PartVisibility } from './partvisibility.ts';
import type { Mask, Raster } from './raster/types.ts';

export { limbBands } from './assemble-limbs-bands.ts';
export { boxOf, type HiddenArt } from './assemble-limbs-caps.ts';
export { limbLines, shortCapLint, type LimbCount } from './assemble-limbs-report.ts';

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
  refuseIfAny(limbInputProblems(limbs));
  const places = bonePlaces(bones, tips);
  const parts: LimbPart[] = [];
  for (const l of names) {
    const covering = limbs[l].split !== undefined;
    limbs[l].segments.forEach((sg, k) =>
      parts.push({ limb: l, segment: k, part: sg.part, of: sg.from, ...(covering ? { covering: true } : {}), record: { name: l, segment: k, of: logical(sg.from), bone: sg.bone, ...(k === 0 ? {} : { joint: sg.joint as string, ...(sg.range === undefined ? {} : { range: [sg.range[0], sg.range[1]] as [number, number] }) }) } }),
    );
  }
  const split = splitLimbSegments(limbs, names, places, parts, W, H, builtOf, opaqueOf, mergedIn, count, logical, sourceGroups, emptyTargets, visibility);
  const capFrom = fillLimbCaps(limbs, names, parts, split, caps, W, H, builtOf, hiddenOf, readHidden, emptyTargets, visibility);
  transferHybridBands(limbs, names, places, parts, split, capFrom, W, H, builtOf, mergedIn, emptyTargets, visibility);
  const { lines, owners, pieces, counts } = split;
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
    const own = [lo, ...(sg.hybrid === undefined ? [] : [parts.findIndex(p => p.part === sg.hybrid?.part)])].filter(i => i >= 0).map(i => ({ x: 0, y: 0, image: pieces[i].r }));
    const t: [number, number] = [-line.axis[1], line.axis[0]], r = edgeLength(W, H);
    const edge: MaterialEdge = { a: [line.at[0] - r * t[0], line.at[1] - r * t[1]], b: [line.at[0] + r * t[0], line.at[1] + r * t[1]], inward: line.axis };
    sourceReadings.push(materialSource(sg.part, [...new Set([limbs[l].segments[k - 1].from, sg.from])], [edge], source));
    material.push(...materialRows(sg.part, undefined, [edge], source, own).map(row => ({ ...row, joint: String(sg.joint) })));
  });
  return { parts, pieces, counts, capFrom, material, sources: sourceReadings };
}
