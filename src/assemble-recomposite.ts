import type { PlanEntry } from './config.ts';
import type { Problem } from './errors.ts';
import { CORE_ALPHA, OPAQUE_ALPHA_ABOVE } from './layers.ts';
import type { RecompositeRecord, SceneRecord } from './parts.ts';
import { alphaComposite, type Components, connectedComponents, fillHoles, type Mask, newMask, newRaster, type Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { ERROR_LIMIT, WITHIN_LIMIT, COVERED_ALPHA, SILHOUETTE_LIMIT, maxDiff } from './assemble-pixels.ts';
import { paintedFigure, type PlacedPart } from './assemble-seam.ts';

// ---------------------------------------------------------------------------
// the recomposite
// ---------------------------------------------------------------------------

export interface RecompositeFigures {
  /** Mean over pixels of the mean-channel |recomposite - painting|. */
  meanAbs: number;
  /** Fraction of pixels whose mean-channel difference is <= `WITHIN_LIMIT`. */
  within: number;
  /** Pixels whose max-channel difference is > `ERROR_LIMIT`. */
  errorPx: number;
  /** Of those, the ones no part covers (no part has alpha above `COVERED_ALPHA`). */
  uncoveredErrorPx: number;
  /** The 8-connected components of the uncovered error pixels: how many there are … */
  holeCount: number;
  /** … and the largest `HOLES_LISTED` of them, largest first (`uncoveredHoles`). */
  holes: RecompositeHole[];
}

/** How many uncovered holes the assemble summary and `parts.json` list, largest first. */
export const HOLES_LISTED = 5;

/** A part beside an uncovered hole: how many of its covered pixels touch the hole. */
export interface HoleBorder {
  part: string;
  px: number;
}

/** One 8-connected component of the uncovered error pixels, in rig pixels (y down, origin top-left). */
export interface RecompositeHole {
  px: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Every part bordering the hole, most border pixels first, then plan order; empty when it borders none. */
  borders: HoleBorder[];
}

/** The parts composited in plan order onto opaque white, as `PIL.Image.alpha_composite` does it. */
export function recomposite(parts: PlacedPart[], W: number, H: number): Raster {
  let can = newRaster(W, H);
  can.data.fill(255);
  for (const { record: p, image } of parts) can = alphaComposite(can, image, p.x, p.y);
  return can;
}

/** Per rig pixel: 1 where some part has alpha above `COVERED_ALPHA`. */
export function coveredMask(parts: PlacedPart[], W: number, H: number): Uint8Array {
  const covered = new Uint8Array(W * H);
  for (const { record: p, image } of parts) {
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (image.data[(y * p.w + x) * 4 + 3] > COVERED_ALPHA) covered[(p.y + y) * W + p.x + x] = 1;
  }
  return covered;
}

/** Per rig pixel: 1 where the recomposite's max-channel difference from the painting is above `ERROR_LIMIT` — and, with `inside` (a scene, issue #242), the pixel is the figure's. */
export function errorMask(can: Raster, srcr: Raster, inside: Uint8Array | null = null, threshold = ERROR_LIMIT): Uint8Array {
  const n = srcr.width * srcr.height;
  const err = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    if (inside !== null && inside[p] === 0) continue;
    let m = 0;
    for (let c = 0; c < 3; c++) m = Math.max(m, Math.abs(can.data[p * 4 + c] - srcr.data[p * 4 + c]));
    if (m > threshold) err[p] = 1;
  }
  return err;
}

/**
 * The uncovered error pixels as holes: every 8-connected component of the
 * pixels whose recomposite differs from the painting by more than
 * `ERROR_LIMIT` (max channel) and that no part covers (alpha above
 * `COVERED_ALPHA`) — the pixels `uncoveredErrorPx` counts, so the components'
 * areas sum to it.
 *
 * ⚖️ Invariant: a hole's box is its pixels' bounding box; its `borders` are
 * the parts with a covered pixel 8-adjacent to one of its pixels, each with
 * the number of such pixels it covers (a pixel two parts cover counts for
 * both), most first and then in plan order. Holes are sorted by area, largest
 * first, then by the box's top row and left column, so the order is a
 * function of the pixels and not of a labelling scan. 8-connectivity is the
 * reference's own for blobs (`cv2.connectedComponentsWithStats(…, 8)` in
 * ghost clean-up): a hole joined only at a corner is one hole.
 *
 * This is not in the reference, whose report stopped at the count. The count
 * cannot say where to look; a box and the parts round it can.
 */
export function uncoveredHoles(can: Raster, srcr: Raster, parts: PlacedPart[], inside: Uint8Array | null = null): { count: number; holes: RecompositeHole[] } {
  const { width: W, height: H } = srcr;
  const covered = coveredMask(parts, W, H);
  const err = errorMask(can, srcr, inside);
  const mask = newMask(W, H);
  for (let p = 0; p < W * H; p++) if (err[p] === 1 && covered[p] === 0) mask.data[p] = 1;
  const cc = connectedComponents(mask, 8);
  const all = cc.stats.slice(1).filter((s) => s.area > 0);
  all.sort((a, b) => b.area - a.area || a.top - b.top || a.left - b.left);
  const listed = all.slice(0, HOLES_LISTED);
  const holes = listed.map((s): RecompositeHole => ({ px: s.area, x: s.left, y: s.top, w: s.width, h: s.height, borders: holeBorders(parts, cc, s, W, H, COVERED_ALPHA) }));
  return { count: all.length, holes };
}

/**
 * The parts bordering one labelled component: every part with a pixel of
 * alpha above `above` 8-adjacent to one of the component's pixels, each with
 * the number of such pixels, most first and then in plan order (a pixel two
 * parts hold counts for both). `uncoveredHoles` reads it at `COVERED_ALPHA`,
 * `measurePinholes` (issue #944) at 0.
 */
export function holeBorders(parts: readonly PlacedPart[], cc: Components, s: Components['stats'][number], W: number, H: number, above: number): HoleBorder[] {
  const borders: HoleBorder[] = [];
  parts.forEach(({ record: p, image }) => {
    let n = 0;
    // A part pixel can touch the hole only inside the hole's box grown by one.
    const x0 = Math.max(p.x, s.left - 1);
    const x1 = Math.min(p.x + p.w - 1, s.left + s.width);
    const y0 = Math.max(p.y, s.top - 1);
    const y1 = Math.min(p.y + p.h - 1, s.top + s.height);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (image.data[((y - p.y) * p.w + (x - p.x)) * 4 + 3] <= above) continue;
        let touches = false;
        for (let dy = -1; dy <= 1 && !touches; dy++) {
          for (let dx = -1; dx <= 1 && !touches; dx++) {
            const u = x + dx;
            const v = y + dy;
            if (u >= 0 && u < W && v >= 0 && v < H && cc.labels[v * W + u] === s.label) touches = true;
          }
        }
        if (touches) n++;
      }
    }
    if (n > 0) borders.push({ part: p.name, px: n });
  });
  // Array.prototype.sort is stable, so equal counts keep plan order.
  borders.sort((a, b) => b.px - a.px);
  return borders;
}

/**
 * The pinholes of the flat parts stack at rest (issue #944): every 8-connected
 * component of the stack's openings — the pixels no part has any alpha at
 * (alpha 0 on every part) that the union of the parts' alpha above 0, its
 * holes filled (`fillHoles`), encloses — of which every pixel is painted
 * (`paintedFigure`: the painting differs from its border ring's median by more
 * than `SILHOUETTE_LIMIT`, `figureSilhouette`'s test without its opening and
 * hole fill). An opening with one pixel the painting shows as ground is a
 * deliberate gap (between arm and body, between the legs, inside a hair loop)
 * and is not a pinhole. No size threshold: one pixel is a pinhole.
 *
 * ⚖️ Invariant: each pinhole is a `RecompositeHole` — its box is its pixels'
 * bounding box, its `borders` the parts with a pixel of alpha above 0
 * 8-adjacent to it (`holeBorders`) — and the list is every pinhole, largest
 * first, then by top row and left column, so the order is a function of the
 * pixels. The painting is the rig-sized one assemble reads (`sourceInRig`).
 */
export function measurePinholes(srcr: Raster, parts: readonly PlacedPart[]): RecompositeHole[] {
  const { width: W, height: H } = srcr;
  const stack = newMask(W, H);
  for (const { record: p, image } of parts) {
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (image.data[(y * p.w + x) * 4 + 3] > 0) stack.data[(p.y + y) * W + p.x + x] = 1;
  }
  const filled = fillHoles(stack);
  const openings = newMask(W, H);
  for (let p = 0; p < W * H; p++) if (filled.data[p] === 1 && stack.data[p] === 0) openings.data[p] = 1;
  const cc = connectedComponents(openings, 8);
  const painted = paintedFigure(srcr);
  const allPainted = new Uint8Array(cc.stats.length).fill(1);
  for (let p = 0; p < W * H; p++) if (cc.labels[p] > 0 && painted[p] === 0) allPainted[cc.labels[p]] = 0;
  const pins = cc.stats.slice(1).filter((s) => s.area > 0 && allPainted[s.label] === 1);
  pins.sort((a, b) => b.area - a.area || a.top - b.top || a.left - b.left);
  return pins.map((s) => ({ px: s.area, x: s.left, y: s.top, w: s.width, h: s.height, borders: holeBorders(parts, cc, s, W, H, 0) }));
}

/**
 * The recomposite's four figures and its holes. With `inside` (a scene, issue
 * #242; {@link sceneFigure}) every one is read over the figure's pixels alone:
 * the mean and the within share are over them, and a pixel outside is neither an
 * error pixel nor a hole's. Without it, over the whole rig, as always.
 */
export function measureRecomposite(can: Raster, srcr: Raster, parts: PlacedPart[], inside: Uint8Array | null = null): RecompositeFigures {
  const { width: W, height: H } = srcr;
  const covered = coveredMask(parts, W, H);
  let sum = 0;
  let within = 0;
  let errorPx = 0;
  let uncoveredErrorPx = 0;
  let read = 0;
  for (let p = 0; p < W * H; p++) {
    if (inside !== null && inside[p] === 0) continue;
    read++;
    let s = 0;
    let m = 0;
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(can.data[p * 4 + c] - srcr.data[p * 4 + c]);
      s += d;
      m = Math.max(m, d);
    }
    const mean = s / 3;
    sum += mean;
    if (mean <= WITHIN_LIMIT) within++;
    if (m > ERROR_LIMIT) {
      errorPx++;
      if (covered[p] === 0) uncoveredErrorPx++;
    }
  }
  const { count, holes } = uncoveredHoles(can, srcr, parts, inside);
  // Over the whole rig `read` is W * H, and the two quotients are the ones they always were.
  return { meanAbs: inside === null ? sum / (W * H) : read === 0 ? 0 : sum / read, within: inside === null ? within / (W * H) : read === 0 ? 0 : within / read, errorPx, uncoveredErrorPx, holeCount: count, holes };
}

/**
 * The figure of a scene painting (issue #242): per rig pixel, 1 where any
 * full-run layer — See-through's decomposition of the whole figure, each layer
 * placed on the rig as the stage places it — has alpha above
 * `OPAQUE_ALPHA_ABOVE` (8), the cut this package already reads a layer's
 * painted pixels by (ghost clean-up, the sheets, every part's opaque count).
 * The threshold is that one, not a new one: a pixel no layer paints is the
 * scene's, and a pixel any layer paints is the figure's, by the same rule that
 * says what a layer holds. The head run is not read: it is a crop of the same
 * figure, inside the full run's.
 */
export function sceneFigure(fullRig: readonly Raster[], W: number, H: number): Uint8Array {
  const inside = new Uint8Array(W * H);
  for (const r of fullRig) for (let p = 0; p < W * H; p++) if (r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE) inside[p] = 1;
  return inside;
}

/** The figure as an image, the mask `assemble` writes beside the recomposite: opaque white where the figure is, opaque black elsewhere. */
export function figureImage(inside: Uint8Array, W: number, H: number): Raster {
  const r = newRaster(W, H);
  for (let p = 0; p < W * H; p++) {
    const v = inside[p] === 1 ? 255 : 0;
    r.data.set([v, v, v, 255], p * 4);
  }
  return r;
}

/** What a scene declaration says first on each recomposite line (issue #242): where it was read, and the figure's size against the rig's. */
export function scenePhrase(s: SceneRecord, rigPx: number): string {
  return `inside the figure (config.scene: the union of the full run's layers at alpha above ${s.figure_alpha_above}, ${s.figure_px} of ${rigPx} rig px)`;
}

/** The error map's colour for an uncovered error pixel: no part is there, so the page shows through. */
export const MAP_UNCOVERED: readonly [number, number, number] = [255, 0, 0];
/** … for a covered error pixel: a part is there, in a colour more than `ERROR_LIMIT` off the painting's. */
export const MAP_MISMATCHED: readonly [number, number, number] = [0, 0, 255];

/**
 * The error map, `recomposite_error_rig.png`: the rig canvas, opaque, with
 * every uncovered error pixel `MAP_UNCOVERED` (red), every covered error pixel
 * `MAP_MISMATCHED` (blue), and every other pixel the painting in grey, dimmed
 * to the top quarter of the range — `192 + floor(luma / 4)`, luma the integer
 * BT.601 `(299 R + 587 G + 114 B + 500) / 1000` truncated.
 *
 * Why the painting dimmed rather than transparent: the map is read at contact-
 * sheet size, and a red blob on nothing says a hole exists but not where on
 * the figure it is; on a faint grey figure it sits between the legs it falls
 * between. Why grey and light: no pixel of the dimmed painting can be either
 * flag colour (a grey has equal channels, and at 192..255 it is lighter than
 * both), so the two colours mean exactly the two masks. Integer arithmetic
 * only, so the bytes are deterministic.
 */
export function recompositeErrorMap(can: Raster, srcr: Raster, parts: PlacedPart[], inside: Uint8Array | null = null): Raster {
  const { width: W, height: H } = srcr;
  const covered = coveredMask(parts, W, H);
  const err = errorMask(can, srcr, inside);
  const map = newRaster(W, H);
  for (let p = 0; p < W * H; p++) {
    const s = p * 4;
    let rgb: readonly [number, number, number];
    if (err[p] === 1) rgb = covered[p] === 0 ? MAP_UNCOVERED : MAP_MISMATCHED;
    else {
      const luma = Math.floor((299 * srcr.data[s] + 587 * srcr.data[s + 1] + 114 * srcr.data[s + 2] + 500) / 1000);
      const g = 192 + Math.floor(luma / 4);
      rgb = [g, g, g];
    }
    map.data[s] = rgb[0];
    map.data[s + 1] = rgb[1];
    map.data[s + 2] = rgb[2];
    map.data[s + 3] = 255;
  }
  return map;
}

export function figuresLine(f: RecompositeFigures, scene: string | null = null): string {
  return (
    `${scene === null ? '' : `${scene}: `}recomposite vs source: mean |d|=${f.meanAbs.toFixed(2)}, within ${WITHIN_LIMIT}: ${(100 * f.within).toFixed(1)}%, ` +
    `error px > ${ERROR_LIMIT}: ${f.errorPx}, uncovered error px: ${f.uncoveredErrorPx}`
  );
}

/** Issue #944: the name of `assemble`'s pinhole bar — its console line and its refusal. */
export const PINHOLES_RULE = 'ASSEMBLE_PINHOLES';

/** Issue #944: what a pinhole is, said once for the line and the refusal. */
const PINHOLE_IS = `an 8-connected opening of the flat parts stack — alpha 0 on every part, enclosed by the parts' alpha above 0 — whose every pixel the painting shows as figure, more than ${SILHOUETTE_LIMIT} off its border ring's median (max channel)`;

/**
 * Issue #944: one `ASSEMBLE_PINHOLES` refusal per pinhole, largest first — the
 * pinhole's box, its pixel count and the parts bordering it, against the bar
 * of 0 the requirements file `requirements` declares required.
 */
export function pinholeProblems(pinholes: readonly RecompositeHole[], requirements: string): Problem[] {
  return pinholes.map((h, i) => ({
    code: PINHOLES_RULE,
    object: `pinhole ${i + 1} of ${pinholes.length} at ${holeBox(h)}`,
    detail:
      `is ${h.px} px ${h.borders.length === 0 ? 'bordering no part' : `between ${h.borders.map((b) => `"${b.part}" ${b.px} px`).join(', ')}`} — ${PINHOLE_IS}; ` +
      `${requirements} declares pinholes.required: true, so 0 pinholes are required. Cover it from a layer that holds its pixels (AUTHORING, Source before scissors), or drop the declaration and the bar reports SKIP`,
  }));
}

/**
 * Issue #944: the `ASSEMBLE_PINHOLES` line under the hole lines. `null` is the
 * bar not declared — SKIP with the reason and the declaration remedy, never a
 * pass; an empty list is the declared bar met. A non-empty list never reaches
 * here: it was refused (`pinholeProblems`). Alternate sets are not measured, and
 * the PASS line names them.
 */
export function pinholesLine(pinholes: readonly RecompositeHole[] | null, alternates: readonly string[]): string {
  if (pinholes === null) return `${PINHOLES_RULE}: SKIP — not measured, not a pass: no requirements file declares pinholes.required: true; declare {"pinholes": {"required": true}} in the --requirements file (config.requirements under build) to refuse every pinhole, ${PINHOLE_IS}`;
  if (pinholes.length > 0) throw new Error(`pinholesLine: ${pinholes.length} pinhole(s) reached the PASS line; pinholeProblems refuses them`);
  return `${PINHOLES_RULE}: PASS — 0 pinholes in the base set's flat parts stack, bar 0 (pinholes.required: true)${alternates.length === 0 ? '' : `; alternate set(s) ${alternates.map((a) => `"${a}"`).join(', ')} not measured`}; a pinhole is ${PINHOLE_IS}`;
}

/** A hole's box as the part lines and refusals print a box: `x,y wxh`. */
export function holeBox(h: RecompositeHole): string {
  return `${h.x},${h.y} ${h.w}x${h.h}`;
}

/**
 * The hole lines under `figuresLine`: the count, then one line per listed
 * hole — `uncovered hole 1: 2340 px at 412,1088 30x78 (between "legwear_r"
 * 120 px, "legwear_l" 96 px)`, or `(borders no part)`.
 */
export function holeLines(f: RecompositeFigures, scene: string | null = null): string[] {
  const head = `${scene === null ? '' : `${scene}: `}uncovered holes (8-connected): ${f.holeCount}${f.holeCount > f.holes.length ? `, the largest ${f.holes.length} listed` : ''}`;
  return [
    head,
    ...f.holes.map(
      (h, i) =>
        `  uncovered hole ${i + 1}: ${h.px} px at ${holeBox(h)} (${h.borders.length === 0 ? 'borders no part' : `between ${h.borders.map((b) => `"${b.part}" ${b.px} px`).join(', ')}`})`,
    ),
  ];
}

/** One kind of uncovered error pixel (issue #351): total pixel count, 8-connected component count, and largest component box. */
export interface HoleKindSummary {
  px: number;
  count: number;
  largest: { px: number; x: number; y: number; w: number; h: number } | null;
}

/**
 * The partition of uncovered error pixels into two disjoint causes (issue #351):
 * - `noLayer`: pixels where no See-through layer in either run has `alpha > OPAQUE_ALPHA_ABOVE` (an `assemble.patches` box from the painting is the only repair).
 * - `betweenLayers`: pixels where at least one See-through layer has `alpha > OPAQUE_ALPHA_ABOVE`, but no placed part covers the pixel at `alpha > COVERED_ALPHA`.
 */
export interface HoleKinds {
  noLayer: HoleKindSummary;
  betweenLayers: HoleKindSummary;
}

function summarizeKindMask(mask: Mask): HoleKindSummary {
  let px = 0;
  for (let p = 0; p < mask.data.length; p++) px += mask.data[p];
  if (px === 0) return { px: 0, count: 0, largest: null };
  const cc = connectedComponents(mask, 8);
  const all = cc.stats.slice(1).filter((s) => s.area > 0);
  all.sort((a, b) => b.area - a.area || a.top - b.top || a.left - b.left);
  const s = all[0];
  return { px, count: all.length, largest: s === undefined ? null : { px: s.area, x: s.left, y: s.top, w: s.width, h: s.height } };
}

export function holeKinds(err: Uint8Array, covered: Uint8Array, anyLayer: Uint8Array, W: number, H: number): HoleKinds {
  const noLayerMask = newMask(W, H);
  const betweenMask = newMask(W, H);
  for (let p = 0; p < W * H; p++) {
    if (err[p] !== 1 || covered[p] !== 0) continue;
    if (anyLayer[p] === 0) noLayerMask.data[p] = 1;
    else betweenMask.data[p] = 1;
  }
  return { noLayer: summarizeKindMask(noLayerMask), betweenLayers: summarizeKindMask(betweenMask) };
}

/**
 * The summary line under `holeLines` (issue #351): partitions `uncoveredErrorPx`
 * into pixels where no See-through layer has `alpha > 8` (`noLayer`, repaired
 * only by `assemble.patches`) and pixels where a layer has `alpha > 8` (`betweenLayers`).
 */
export function holeKindsLine(k: HoleKinds, scene: string | null = null): string {
  const fmt = (s: HoleKindSummary): string =>
    s.px === 0 || s.largest === null
      ? '0 px'
      : `${s.px} px in ${s.count} component(s) (largest ${s.largest.px} px at ${s.largest.x},${s.largest.y} ${s.largest.w}x${s.largest.h})`;
  return (
    `${scene === null ? '' : `${scene}: `}uncovered error by cause: no layer (alpha <= ${OPAQUE_ALPHA_ABOVE} on every layer; only assemble.patches from the painting can cover): ${fmt(k.noLayer)}; ` +
    `on a layer (alpha > ${OPAQUE_ALPHA_ABOVE} on a layer, below covered alpha ${COVERED_ALPHA} in the parts): ${fmt(k.betweenLayers)}`
  );
}

/** One full-run layer's outer soft rim in `figure_rig.png` (issue #1297). */
export interface FigureRimLayer {
  /** The full-run layer tag. */
  tag: string;
  /** The plan part that takes `full:<tag>` directly, or null when no plan row does. */
  part: string | null;
  /** Layer pixels at alpha `OPAQUE_ALPHA_ABOVE + 1 .. COVERED_ALPHA - 1` (9..127) in the 4-connected exterior of the union `alpha >= CORE_ALPHA` core. */
  rimPx: number;
  /** Those rim pixels whose max absolute RGB channel difference from the painting in the rig is above `ERROR_LIMIT`. */
  farPx: number;
  /** Total pixels of this full-run layer on the rig grid with alpha above `OPAQUE_ALPHA_ABOVE`. */
  maskPx: number;
}

/**
 * What `figure_rig.png` holds beyond the union `alpha >= CORE_ALPHA` core and
 * beyond the emitted parts' support (issue #1297).
 */
export interface FigureMaskReading {
  /** Total pixels in `figure_rig.png` (`inside[p] === 1`, union of full-run layers at alpha above `OPAQUE_ALPHA_ABOVE`). */
  figurePx: number;
  /** Total pixels in the union of full-run layers at alpha >= `CORE_ALPHA` (250). */
  corePx: number;
  /** Union of full-run layer rim pixels (alpha 9..127 in the 4-connected exterior of the union alpha >= 250 core). */
  rimPx: number;
  /** Union of full-run layer far-rim pixels (rim pixels with max-channel RGB difference from the painting in the rig > `ERROR_LIMIT`). */
  farPx: number;
  /** Full-run layers with `rimPx > 0`, largest `rimPx` first (then `farPx`, then `tag`). */
  layers: FigureRimLayer[];
  /** Figure-mask pixels that no emitted part carries at alpha above `OPAQUE_ALPHA_ABOVE` (8), 8-connected. */
  outsideParts: HoleKindSummary;
  /** Pixels in both the union rim and `outsideParts`. */
  alsoInRimPx: number;
  /** Pixels in the union rim or `outsideParts` (overlap counted once). */
  rimOrOutsidePx: number;
}

/**
 * Measure the figure mask's outer soft rim (`alpha 9..127` in the 4-connected
 * exterior of the union `alpha >= CORE_ALPHA` core), its far-rim subset (`max`
 * RGB channel difference from `srcr` > `ERROR_LIMIT`), and the mask pixels
 * outside every emitted part at `alpha > OPAQUE_ALPHA_ABOVE` (issue #1297).
 */
export function measureFigureMask(
  inside: Uint8Array,
  fullRig: ReadonlyArray<{ tag: string; rig: Raster }>,
  srcr: Raster,
  parts: readonly PlacedPart[],
  plan: readonly PlanEntry[],
): FigureMaskReading {
  const { width: W, height: H } = srcr;
  const n = W * H;
  let figurePx = 0;
  for (let p = 0; p < n; p++) figurePx += inside[p];
  const core = newMask(W, H);
  for (const { rig } of fullRig) {
    for (let p = 0; p < n; p++) {
      if (rig.data[p * 4 + 3] >= CORE_ALPHA) core.data[p] = 1;
    }
  }
  let corePx = 0;
  for (let p = 0; p < n; p++) corePx += core.data[p];
  const filledCore = fillHoles(core);
  const unionRim = new Uint8Array(n);
  const unionFar = new Uint8Array(n);
  const layers: FigureRimLayer[] = [];
  for (const { tag, rig } of fullRig) {
    let rimPx = 0;
    let farPx = 0;
    let maskPx = 0;
    for (let p = 0; p < n; p++) {
      const a = rig.data[p * 4 + 3];
      if (a > OPAQUE_ALPHA_ABOVE) maskPx++;
      if (filledCore.data[p] === 0 && a > OPAQUE_ALPHA_ABOVE && a < COVERED_ALPHA) {
        rimPx++;
        unionRim[p] = 1;
        if (maxDiff(rig.data, p * 4, srcr.data, p * 4) > ERROR_LIMIT) {
          farPx++;
          unionFar[p] = 1;
        }
      }
    }
    if (rimPx > 0) {
      const part = plan.find(([, run, t]) => run === 'full' && t === tag)?.[0] ?? null;
      layers.push({ tag, part, rimPx, farPx, maskPx });
    }
  }
  layers.sort((a, b) => b.rimPx - a.rimPx || b.farPx - a.farPx || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  let rimPx = 0;
  let farPx = 0;
  for (let p = 0; p < n; p++) {
    rimPx += unionRim[p];
    farPx += unionFar[p];
  }
  const partSupport = new Uint8Array(n);
  for (const { image, record } of parts) {
    for (let y = 0; y < record.h; y++) {
      const ry = record.y + y;
      if (ry < 0 || ry >= H) continue;
      for (let x = 0; x < record.w; x++) {
        const rx = record.x + x;
        if (rx < 0 || rx >= W) continue;
        if (image.data[(y * record.w + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE) partSupport[ry * W + rx] = 1;
      }
    }
  }
  const outsideMask = newMask(W, H);
  let alsoInRimPx = 0;
  let rimOrOutsidePx = 0;
  for (let p = 0; p < n; p++) {
    const out = inside[p] === 1 && partSupport[p] === 0;
    if (out) {
      outsideMask.data[p] = 1;
      if (unionRim[p] === 1) alsoInRimPx++;
    }
    if (unionRim[p] === 1 || out) rimOrOutsidePx++;
  }
  return {
    figurePx,
    corePx,
    rimPx,
    farPx,
    layers,
    outsideParts: summarizeKindMask(outsideMask),
    alsoInRimPx,
    rimOrOutsidePx,
  };
}

/** The `parts.json` `recomposite` block: the four figures, the limits they were measured at, and the listed holes. */
export function recompositeRecord(f: RecompositeFigures): RecompositeRecord {
  return {
    mean_abs: pyRound(f.meanAbs, 3),
    within_limit: WITHIN_LIMIT,
    within_share: pyRound(f.within, 4),
    error_limit: ERROR_LIMIT,
    error_px: f.errorPx,
    covered_alpha: COVERED_ALPHA,
    uncovered_error_px: f.uncoveredErrorPx,
    hole_count: f.holeCount,
    holes_listed: HOLES_LISTED,
    holes: f.holes.map((h) => ({ px: h.px, x: h.x, y: h.y, w: h.w, h: h.h, borders: h.borders.map((b) => ({ part: b.part, px: b.px })) })),
  };
}
