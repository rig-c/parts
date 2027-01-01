// Read coverage against the same crop masks the projection stage uses to merge layers.
import type { CropEdge, Extend, PlanEntry, Run } from './config.ts';
import { CORE_ALPHA, implausibleRules, type LayerFigures } from './layers.ts';
import { connectedComponents, dilate, erode, type Mask, newMask, type Raster } from './raster/index.ts';
import {
  CORE_KERNEL,
  DRIFT_LIMIT,
  CROP_PROBE_ROWS,
  CROP_SEED_ROWS,
  CROP_SEED_COLUMNS,
  CROP_PROBE_ALPHA,
  PROPOSE_MIN_PX,
  COVERED_ALPHA,
} from './assemble-pixels.ts';
import type { Frame } from './assemble-geometry.ts';
import { belowCrop, cropBounds, beyondCrop } from './assemble-projection.ts';

/** Informational line registered by the authoring rule ledger. */
export const CROP_CLIPPED_LINE = 'ASSEMBLE_CROP_CLIPPED';

/** Name uncovered full-run support outside each head part's crop; no raster writes. */
export function cropClippedLines(plan: readonly PlanEntry[], extend: readonly Extend[], rigOf: (run: Run, tag: string) => Raster | null, frame: Frame): string[] {
  const lines: string[] = [];
  const box = cropBounds(frame);
  const covered = planCoverage(plan, extend, (run, tag) => rigOf(run, tag)!, frame.headBottom, box);
  for (const [name, run, tag] of plan) {
    if (run !== 'head') continue;
    const extra = rigOf('full', tag), part = rigOf('head', tag);
    if (extra === null || part === null) continue;
    const legacy = belowCrop(part, extra, frame.headBottom);
    const counts: Record<CropEdge, number> = { left: 0, right: 0, top: 0, bottom: 0 };
    let total = 0, legacyPx = 0;
    for (let y = 0; y < extra.height; y++) {
      const top = y + 0.5 < box[1], bottom = y + 0.5 >= box[3];
      const row = y * extra.width;
      for (let x = 0; x < extra.width; x++) {
        const p = row + x;
        if (extra.data[p * 4 + 3] < 128 || covered[p] === 1) continue;
        const left = x + 0.5 < box[0], right = x + 0.5 >= box[2];
        if (!left && !right && !top && !bottom) continue;
        total++;
        if (left) counts.left++;
        if (right) counts.right++;
        if (top) counts.top++;
        if (bottom) counts.bottom++;
        if (legacy.data[p] === 1) legacyPx++;
      }
    }
    if (total > 0) lines.push(`  ${CROP_CLIPPED_LINE}: part "${name}" (full:${tag}) has ${total} uncovered px at alpha >= 128 outside the head crop; edges ${Object.entries(counts).filter(([, n]) => n > 0).map(([e, n]) => `${e} ${n}`).join(', ')}; legacy extend_below_crop selects ${legacyPx}/${total} (bottom seeded components only; side/top require explicit edges)`);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// refused bodies: a part whose layer is not what the painting shows (issue #255)
// ---------------------------------------------------------------------------

/** A part whose `DRIFT_LIMIT` refusals hold a body, and which parts the draw order puts there. */
export interface DriftBodies {
  /** An explicit part list enabled the yield reading for this part. */
  scopedYield?: true;
  /** The part, and its `<run>:<tag>`. */
  part: string;
  from: string;
  /** The part's `refused_drift_px`, in a body or not. */
  refusedPx: number;
  /** Original refused front pixels cleared under the opt-in; absent when it is off. */
  yieldedPx?: number;
  /** The bar the bodies were held to (`bodyMinPx`, the uncovered line's). */
  minPx: number;
  /** The bodies, largest first (`bodiesOf`). */
  bodies: UncoveredBody[];
  /**
   * Over every pixel of the bodies, the part that holds it in the draw order
   * — the top-most at alpha >= `CORE_ALPHA`, as the seam pass reads a holder
   * (`seamCandidates`) — with its pixel count, most first, then by name.
   */
  holders: Array<{ part: string; px: number }>;
  /**
   * Over every pixel of the bodies, the top-most part drawn behind `part` at
   * alpha >= `CORE_ALPHA` whose colour is within `DRIFT_LIMIT` of the painting
   * (issue #351), with its pixel count, most first, then by name.
   */
  behind?: Array<{ part: string; px: number }>;
}

/**
 * A part's refused bodies that another part holds in the draw order (issue
 * #255) or that a part drawn behind it matches within `DRIFT_LIMIT` of the
 * painting (issue #351).
 *
 * ⚖️ Invariant: `refused` is the part's projection core pixels whose layer
 * colour is more than `DRIFT_LIMIT` off the painting (`projectSource`'s
 * `refusedMask`, cut to the part's region); its bodies are `bodiesOf(refused,
 * minPx)` — the pixels that survive a `BODY_KERNEL` opening, in 8-connected
 * components of at least `minPx` — the same reading of "a body" as an
 * uncovered layer's, and the stage passes the same bar (`bodyMinPx`).
 * `holderAt` is, per rig pixel, the index into `names` of the top-most part
 * at alpha >= `CORE_ALPHA` in draw order (-1: none), as the seam pass reads a
 * holder. `behindAt` (optional) is, per rig pixel, the index into `names` of
 * the top-most part drawn behind `part` at alpha >= `CORE_ALPHA` whose colour
 * is within `DRIFT_LIMIT` of the painting (-1: none). The result is non-null
 * also retained for a nonzero opt-in `yieldedPx`, including refusals smaller than the body bar; otherwise exactly when the bodies hold a pixel whose holder is another part or whose
 * `behindAt` names a part drawn behind `part` that matches the painting.
 */
export function driftBodies(part: string, from: string, refused: Mask, minPx: number, holderAt: Int32Array, names: readonly string[], behindAt?: Int32Array, yieldedPx?: number): DriftBodies | null {
  let refusedPx = 0;
  for (let p = 0; p < refused.data.length; p++) refusedPx += refused.data[p];
  if (refusedPx === 0) return null;
  const { bodies, pixels } = bodiesWithPixels(refused, minPx);
  if (bodies.length === 0 && (yieldedPx ?? 0) === 0) return null;
  const count = new Map<string, number>();
  const behindCount = new Map<string, number>();
  for (let p = 0; p < pixels.data.length; p++) {
    if (pixels.data[p] === 0) continue;
    if (holderAt[p] >= 0) {
      const n = names[holderAt[p]];
      count.set(n, (count.get(n) ?? 0) + 1);
    }
    if (behindAt !== undefined && behindAt[p] >= 0) {
      const b = names[behindAt[p]];
      if (b !== part) behindCount.set(b, (behindCount.get(b) ?? 0) + 1);
    }
  }
  const hasFront = [...count.keys()].some((n) => n !== part);
  if (!hasFront && behindCount.size === 0 && (yieldedPx ?? 0) === 0) return null;
  const holders = [...count.entries()].map(([q, px]) => ({ part: q, px })).sort((a, b) => b.px - a.px || (a.part < b.part ? -1 : a.part > b.part ? 1 : 0));
  const behind = [...behindCount.entries()].map(([q, px]) => ({ part: q, px })).sort((a, b) => b.px - a.px || (a.part < b.part ? -1 : a.part > b.part ? 1 : 0));
  return { part, from, refusedPx, minPx, bodies, holders, ...(behind.length > 0 ? { behind } : {}), ...(yieldedPx === undefined ? {} : { yieldedPx }) };
}

/**
 * One `drift` line under the `uncovered` lines: the part, its refused pixels,
 * their bodies, and the parts the plan's draw order puts on them —
 * `drift: "topwear" refuses 196 px of full:topwear (its colour more than 90
 * off the painting, max channel), in a body of 196 px at 16,12 14x14 (at
 * least 150 px past a 5x5 opening); by the plan's draw order "face" holds 196
 * px of it (the top-most part at alpha >= 250), "face" drawn in front of
 * "topwear"; informational: no gate reads this. Swapping the plan order of the
 * parts named here can clear it (when only the front one differs from the
 * painting) or move it to the other part (when both do): swap, rebuild and read
 * this line again; if it moves, removing it needs different input layers. At
 * rest, the seam pass repaints the holder's pixels that pass its rule from the
 * painting`.
 * When `behind` is non-empty (issue #351), names the part(s) drawn behind
 * `part` whose colour is within `DRIFT_LIMIT` of the painting.
 */
export function driftLine(d: DriftBodies): string {
  const total = d.bodies.reduce((a, b) => a + b.px, 0);
  const big = d.bodies[0];
  const held = d.bodies.length === 0 ? 'no body at this bar' : d.bodies.length > 1 ? `${d.bodies.length} bodies of ${total} px, the largest ${big.px} px at ${bodyBox(big)}` : `a body of ${big.px} px at ${bodyBox(big)}`;
  const others = d.holders.filter((h) => h.part !== d.part).map((h) => `"${h.part}"`);
  const frontClause = others.length > 0 ? `, ${others.join(', ')} drawn in front of "${d.part}"` : '';
  const behindClause =
    d.behind !== undefined && d.behind.length > 0
      ? `; the painting is within ${DRIFT_LIMIT} of ${d.behind.map((h) => `"${h.part}" (${h.px} px at alpha >= ${CORE_ALPHA}, drawn behind "${d.part}")`).join(', ')}`
      : '';
  return (
    `drift: "${d.part}" refuses ${d.refusedPx} px of ${d.from} (its colour more than ${DRIFT_LIMIT} off the painting, max channel), in ${held} (at least ${fmtPx(d.minPx)} px past a ${BODY_KERNEL}x${BODY_KERNEL} opening); ` +
    `by the plan's draw order ${d.holders.map((h) => `"${h.part}" holds ${h.px} px`).join(', ')} of it (the top-most part at alpha >= ${CORE_ALPHA})${frontClause}${behindClause}; ` +
    "informational: no gate reads this. Swapping the plan order of the parts named here can clear it (when only the front one differs from the painting) or move it to the other part (when both do): swap, rebuild and read this line again; if it moves, removing it needs different input layers. At rest, the seam pass repaints the holder's pixels that pass its rule from the painting" +
    (d.yieldedPx === undefined
      ? '; set assemble.yield_refused: true to yield original refused front pixels and their connected non-core rims only where the top-most opaque behind holder matches the painting, before considering a cut'
      : `; yielded ${d.yieldedPx} px to top-most opaque behind holders matching the painting (${d.scopedYield ? 'listed in assemble.yield_refused' : 'assemble.yield_refused: true'}; alpha only)`)
  );
}

/** A rig-pixel bar as the lines print it: a whole number as it is, otherwise to one decimal. */
function fmtPx(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

// ---------------------------------------------------------------------------
// uncovered bodies: a full-run layer the plan leaves out (issue #233)
// ---------------------------------------------------------------------------

/**
 * The kernel that separates a body from a seam: a full-run pixel no planned
 * part covers counts toward a body only where it survives an opening (erode,
 * then dilate) by this square. It is `CORE_KERNEL`, the stage's own measure of
 * "a few pixels wide": the two runs' silhouettes of one layer differ by a band
 * that narrow all along their outline (the full run is resampled up, the head
 * run down), and that band, joined end to end, is one long component that
 * holds no hair.
 */
export const BODY_KERNEL = CORE_KERNEL;

/**
 * The smallest uncovered body, in rig pixels: `PROPOSE_MIN_PX` full-run pixels
 * carried into the rig by the full run's map (each run pixel spans `k * k`
 * rig pixels, `k = fullK * rig_scale`). It is the bar below which the proposer
 * drops a whole tag as too small to be a part, so a body under it is one the
 * proposer would not have made a part of had it been a layer of its own.
 */
export function bodyMinPx(frame: Frame, minPx = PROPOSE_MIN_PX): number {
  return minPx * (frame.fullK * frame.S) ** 2;
}

/** One 8-connected body of a full-run layer that no planned part covers, rig pixels (y down, origin top-left). */
export interface UncoveredBody {
  px: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A full-run layer whose uncovered bodies the plan leaves out, and the rule that left them out. */
export interface UncoveredLayer {
  /** The full-run tag. */
  tag: string;
  /** Its bodies, largest first (then top row, then left column); each at least `bodyMinPx`. */
  bodies: UncoveredBody[];
  /** The rule that skipped it (`skippedBy`). */
  rule: string;
}

/**
 * The bodies of `mask`: its pixels that survive an opening by `BODY_KERNEL`,
 * as 8-connected components of at least `minPx` pixels, largest first, then by
 * the box's top row and left column.
 */
export function bodiesOf(mask: Mask, minPx: number): UncoveredBody[] {
  return bodiesWithPixels(mask, minPx).bodies;
}

/** `bodiesOf`, and the mask of every pixel that lies in one of the bodies it returns. */
export function bodiesWithPixels(mask: Mask, minPx: number): { bodies: UncoveredBody[]; pixels: Mask } {
  const opened = dilate(erode(mask, BODY_KERNEL), BODY_KERNEL);
  for (let p = 0; p < opened.data.length; p++) if (mask.data[p] === 0) opened.data[p] = 0;
  const cc = connectedComponents(opened, 8);
  const keep = cc.stats.map((s, l) => l > 0 && s.area > 0 && s.area >= minPx);
  const all = cc.stats.filter((_s, l) => keep[l]);
  all.sort((a, b) => b.area - a.area || a.top - b.top || a.left - b.left);
  const pixels = newMask(mask.width, mask.height);
  for (let p = 0; p < pixels.data.length; p++) if (keep[cc.labels[p]]) pixels.data[p] = 1;
  return { bodies: all.map((s) => ({ px: s.area, x: s.left, y: s.top, w: s.width, h: s.height })), pixels };
}

/** A body's box as the hole lines print one: `x,y wxh`. */
export function bodyBox(b: UncoveredBody): string {
  return `${b.x},${b.y} ${b.w}x${b.h}`;
}

/**
 * Which rule left the full-run layer `tag` out of the plan's coverage, in
 * words that name it. `headPart` is the head-run part's rig raster when the
 * plan takes `tag` from the head run; `why` is the proposer's reason for not
 * proposing an extend entry, when the caller is the proposer.
 *
 * ⚖️ Invariant: the legacy path has four cases, decided in this order — the
 * plan takes no part from `tag`; it takes one from the head run and no
 * `extend_below_crop` entry continues that part from the full run's `tag`;
 * an entry does, and the head-run part has no pixel of alpha above
 * `CROP_PROBE_ALPHA` on the probe row (`headBottom - CROP_PROBE_ROWS`), so
 * `belowCrop` seeds nothing; or it reaches the line and the body is not one
 * of the components `belowCrop` seeds. Explicit-edge entries instead name
 * their declared edges and alpha threshold; they do not use bottom seeding.
 */
export function skippedBy(tag: string, plan: readonly PlanEntry[], extend: readonly Extend[], headPart: Raster | null, headBottom: number, why: string | null): string {
  const entry = plan.find((e) => e[2] === tag);
  if (entry === undefined) return `the plan takes no part from "${tag}"`;
  const part = entry[0];
  const taken = `${part} takes the head run's "${tag}"`;
  if (!extend.some((e) => e.part === part && e.run === 'full' && e.tag === tag)) {
    return `${taken}, and no extend_below_crop entry continues it from the full run${why === null ? '' : ` (${why})`}`;
  }
  const explicit = extend.filter(e => e.part === part && e.run === 'full' && e.tag === tag && e.edges !== undefined);
  if (explicit.length > 0) {
    const edges = [...new Set(explicit.flatMap(e => e.edges ?? []))];
    return `${taken}; extend_below_crop edges [${edges.join(', ')}] copy full-run pixels at alpha >= 128 beyond the declared crop edges only; this body remains outside their coverage`;
  }
  const probe = headBottom - CROP_PROBE_ROWS;
  let reaches = false;
  if (headPart !== null && probe >= 0 && probe < headPart.height) {
    for (let x = 0; x < headPart.width && !reaches; x++) if (headPart.data[(probe * headPart.width + x) * 4 + 3] > CROP_PROBE_ALPHA) reaches = true;
  }
  if (!reaches) {
    return `${taken}; extend_below_crop continues a head-run part only from the columns where it reaches the head crop's bottom line (alpha above ${CROP_PROBE_ALPHA} on rig row ${probe}), and ${part} reaches it nowhere`;
  }
  return `${taken}; extend_below_crop continues only the full-run components that touch rig rows ${headBottom}..${headBottom + CROP_SEED_ROWS - 1} within ${CROP_SEED_COLUMNS} columns of where ${part} reaches the head crop's bottom line, and this body is not one of them`;
}

/**
 * The full-run layers holding a body no planned part covers. `covered` is 1
 * where some planned part has alpha above `COVERED_ALPHA` (the recomposite's
 * own "covered"); `fullRig` maps each full-run tag to its rig raster. A layer
 * is a candidate when no plan entry takes its tag from the full run and it
 * crosses no plausibility rule (a layer that does is noted by the proposer
 * and refused as a part by `layers`, so it is no continuation). Its body
 * pixels are its alpha-above-`COVERED_ALPHA` pixels where `covered` is 0;
 * `bodiesOf` keeps the bodies of at least `minPx`. Layers in the full run's
 * draw order.
 */
export function uncoveredLayers(
  fullRig: ReadonlyArray<{ tag: string; rig: Raster }>,
  covered: Uint8Array,
  plan: readonly PlanEntry[],
  extend: readonly Extend[],
  figures: readonly LayerFigures[],
  headRig: (tag: string) => Raster | null,
  headBottom: number,
  minPx: number,
  why: (tag: string) => string | null,
): UncoveredLayer[] {
  const out: UncoveredLayer[] = [];
  for (const { tag, rig } of fullRig) {
    if (plan.some((e) => e[1] === 'full' && e[2] === tag)) continue;
    const f = figures.find((x) => x.name === tag);
    if (f !== undefined && implausibleRules(f).length > 0) continue;
    const mask = newMask(rig.width, rig.height);
    let any = false;
    for (let p = 0; p < covered.length; p++) {
      if (covered[p] === 0 && rig.data[p * 4 + 3] > COVERED_ALPHA) {
        mask.data[p] = 1;
        any = true;
      }
    }
    if (!any) continue;
    const bodies = bodiesOf(mask, minPx);
    if (bodies.length === 0) continue;
    const entry = plan.find((e) => e[2] === tag);
    out.push({ tag, bodies, rule: skippedBy(tag, plan, extend, entry !== undefined && entry[1] === 'head' ? headRig(tag) : null, headBottom, why(tag)) });
  }
  return out;
}

/**
 * Where the plan's parts cover the rig before any pixel is projected: 1 where
 * some plan entry's layer, warped into the rig (`layerToRig`), has alpha above
 * `COVERED_ALPHA`, or where an `extend_below_crop` entry's `belowCrop`
 * selection copies such a pixel into its part. Projection never changes alpha,
 * so this is the stage's own coverage less what `growRim`'s ring, the fringe
 * push-back and the seam override add or clear along an outline — a pixel
 * wide, below any body (`BODY_KERNEL`).
 */
export function planCoverage(plan: readonly PlanEntry[], extend: readonly Extend[], rigOf: (run: Run, tag: string) => Raster, headBottom: number, box?: readonly number[]): Uint8Array {
  let covered: Uint8Array | null = null;
  const mark = (r: Raster, sel: Mask | null): void => {
    if (covered === null) covered = new Uint8Array(r.width * r.height);
    for (let p = 0; p < covered.length; p++) if (r.data[p * 4 + 3] > COVERED_ALPHA && (sel === null || sel.data[p] === 1)) covered[p] = 1;
  };
  for (const [name, run, tag] of plan) {
    const part = rigOf(run, tag);
    mark(part, null);
    for (const e of extend) {
      if (e.part !== name) continue;
      const extra = rigOf(e.run, e.tag);
      mark(extra, e.edges === undefined ? belowCrop(part, extra, headBottom) : beyondCrop(extra, box!, e.edges));
    }
  }
  return covered ?? new Uint8Array(0);
}

/** A full-run layer the recomposite's uncovered error lies on in a body (`uncoveredErrorLayers`). */
export interface UncoveredErrorLayer {
  /** The layer, its uncovered error bodies, and the rule that skipped it. */
  layer: UncoveredLayer;
  /** Every uncovered error pixel under the layer's alpha above `COVERED_ALPHA`, in a body or not … */
  errorPx: number;
  /** … of the recomposite's `uncoveredErrorPx`. */
  of: number;
}

/**
 * The full-run layers the plan does not take from the full run that the
 * recomposite's uncovered error lies on in a body.
 *
 * ⚖️ Invariant: exactly `uncoveredLayers` with "covered" widened to every
 * pixel that is covered or is not an error pixel — so a layer is listed when
 * its uncovered ERROR pixels hold a body of at least `minPx` (`bodiesOf`), the
 * proposer's bar for an uncovered layer applied to what the recomposite shows.
 * `covered` and `err` are the recomposite's own masks (`coveredMask`,
 * `errorMask`). Draw order of the full run.
 *
 * Not "a layer holding most of the uncovered error": on the public examples'
 * proposed plans the seam scatter along every outline outweighs a missing
 * lock (the pull request that added this has the figures), so a majority
 * test would stay silent exactly where the proposer's note fires.
 */
export function uncoveredErrorLayers(
  fullRig: ReadonlyArray<{ tag: string; rig: Raster }>,
  covered: Uint8Array,
  err: Uint8Array,
  of: number,
  plan: readonly PlanEntry[],
  extend: readonly Extend[],
  figures: readonly LayerFigures[],
  headRig: (tag: string) => Raster | null,
  headBottom: number,
  minPx: number,
): UncoveredErrorLayer[] {
  if (of === 0) return [];
  const quiet = new Uint8Array(covered.length);
  for (let p = 0; p < quiet.length; p++) quiet[p] = covered[p] === 1 || err[p] === 0 ? 1 : 0;
  return uncoveredLayers(fullRig, quiet, plan, extend, figures, headRig, headBottom, minPx, () => null).map((layer) => {
    const rig = (fullRig.find((l) => l.tag === layer.tag) as { rig: Raster }).rig;
    let n = 0;
    for (let p = 0; p < err.length; p++) if (quiet[p] === 0 && rig.data[p * 4 + 3] > COVERED_ALPHA) n++;
    return { layer, errorPx: n, of };
  });
}

/**
 * One `uncovered` line under the hole lines: the layer, its share of the
 * uncovered error, its bodies, and the rule that skipped it — `uncovered: 240
 * of the 240 uncovered error px lie on the full run's "back hair", in a body
 * of 240 px at 36,22 8x30; hair_back takes the head run's "back hair"; …`.
 */
export function uncoveredLine(d: UncoveredErrorLayer, scene: string | null = null): string {
  const u = d.layer;
  const total = u.bodies.reduce((a, b) => a + b.px, 0);
  const big = u.bodies[0];
  const held = u.bodies.length > 1 ? `${u.bodies.length} bodies of ${total} px, the largest ${big.px} px at ${bodyBox(big)}` : `a body of ${big.px} px at ${bodyBox(big)}`;
  return `${scene === null ? '' : `${scene}: `}uncovered: ${d.errorPx} of the ${d.of} uncovered error px lie on the full run's "${u.tag}", in ${held}; ${u.rule}`;
}
