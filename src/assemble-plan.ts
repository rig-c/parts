import { occluderDrawCycleProblems, orderPlanForOccluders } from './occluders.ts';
import { type CropEdge, type Extend, type PlanEntry, type Run } from './config.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import {
  CORE_ALPHA,
  figuresPhrase,
  implausibleRules,
  type LayerFigures,
  layerFigures,
  type LayerSet,
  OPAQUE_ALPHA_ABOVE,
  ruleSummary,
} from './layers.ts';
import { type Raster } from './raster/index.ts';
import { ARM_MERGED_SPLIT_TAGS, AUTHOR_NO_ROLE, readAuthorTag } from './tags.ts';
import { PROPOSE_MIN_PX } from './assemble-pixels.ts';
import { type Geometry, padSingleRun, checkGeometry } from './assemble-geometry.ts';
import {
  placeLayer,
  type RunLayer,
  runLayers,
  applyArmSplit,
  splitMergedArmRunsWithNotes,
  layerToRig,
  fullLayerToHead,
  prepareHeadFace,
  PROPOSE_ALIAS,
  aliasOf,
} from './assemble-layers.ts';
import { cropBounds } from './assemble-projection.ts';
import { BODY_KERNEL, bodyMinPx, type UncoveredLayer, bodyBox, uncoveredLayers, planCoverage } from './assemble-bodies.ts';
import { checkSingleRun } from './assemble-runs.ts';

/**
 * The proposer's note for an uncovered layer: the layer, its pixel count and
 * largest body, the rule that skipped it, and the continuations — the plan is
 * not changed, because which one fits (the full run's resolution for the whole
 * part, or a second part behind it) is the author's to choose.
 */
export function uncoveredNote(u: UncoveredLayer, plan: readonly PlanEntry[], minPx: number): string {
  const total = u.bodies.reduce((a, b) => a + b.px, 0);
  const big = u.bodies[0];
  const held =
    u.bodies.length > 1 ? `${u.bodies.length} bodies of ${total} rig px, the largest ${big.px} px at ${bodyBox(big)},` : `a body of ${big.px} rig px at ${bodyBox(big)}`;
  const entry = plan.find((e) => e[2] === u.tag);
  const fix =
    entry === undefined
      ? `take it as a part: ["${aliasOf(u.tag)}", "full", "${u.tag}"]`
      : `take ${entry[0]} from the full run (["${entry[0]}", "full", "${u.tag}"]), or add the full-run layer as a second part drawn just behind ${entry[0]}`;
  return `${u.tag}: the full run's layer holds ${held} that no planned part covers (a body: at least ${fmt0(minPx)} rig px past a ${BODY_KERNEL}x${BODY_KERNEL} opening); ${u.rule} -> ${fix}`;
}

// ---------------------------------------------------------------------------
// --propose-plan
// ---------------------------------------------------------------------------

/**
 * The tags the reference proposes from the HEAD run. Its own set, kept
 * verbatim — it is not `src/tags.ts`'s head group: it adds the hair and the
 * neck, and it holds only the split forms of the eye, brow and ear tags, and
 * neither `eyewear` nor `nose`. So an unsplit `eyebrow`, or `eyewear`, is
 * proposed from the full run.
 */
export const PROPOSE_HEAD_TAGS: readonly string[] = [
  'back hair',
  'front hair',
  'face',
  'ears-r',
  'ears-l',
  'headwear',
  'earwear',
  'mouth',
  'neck',
  'eyewhite-r',
  'eyewhite-l',
  'irides-r',
  'irides-l',
  'eyelash-r',
  'eyelash-l',
  'eyebrow-r',
  'eyebrow-l',
];

/** #869: two-run full rows are body rows or head fallbacks, regardless of part spelling.
 * Within one band the run's depth order survives; the bands encode the proposer's roles.
 */
export function fullPlanBand(tag: string): number {
  if (tag === 'back hair') return 0;
  if (!PROPOSE_HEAD_TAGS.includes(tag)) return 1;
  if (tag === 'headwear' || tag === 'earwear') return 2;
  if (tag === 'face') return 3;
  if (tag === 'front hair') return 5;
  return 4;
}

/** #863: prefer suitable head layers; only unusable head candidates may fall back for these tags. */
const HEAD_FALLBACK_TAGS: readonly string[] = ['back hair', 'face', 'front hair'];

export interface PlanProposal {
  plan: PlanEntry[];
  extend_below_crop: Extend[];
  notes: string[];
}

/** Python's `%.0f`: round half to even on the binary value. */
function fmt0(v: number): string {
  const f = Math.floor(v);
  const d = v - f;
  const r = d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;
  return String(r);
}

/**
 * A default `assemble.plan` and `extend_below_crop` from the two runs, with
 * notes on every choice that was not the default.
 *
 * ⚖️ Invariant (`assemble_parts.py` `propose_plan`): a tag is proposable when
 * it is not `nose` and holds at least `PROPOSE_MIN_PX` run pixels of alpha
 * above 8 after ghost clean-up. Head tags (`PROPOSE_HEAD_TAGS`) come from the
 * head run, the rest from the full run. Order, back to front: `back hair`;
 * the body layers in the full run's draw order, with `neck` placed just before
 * the first of topwear, bottomwear or neckwear; then the remaining head layers
 * in the head run's draw order. Missing, below-floor or guard-refused head
 * `back hair`, `face` and `front hair` use a full-run candidate only if it
 * passes the same floor and plausibility guards (#863); back hair stays
 * behind the body, face before head details, front hair in front of the face.
 * A suitable head candidate is retained. Every fallback names the two rig
 * areas and the reason. A `headwear`/`earwear` the head run drops or
 * shrinks (its rig-pixel area below 0.8 of the full run's) is taken from the
 * full run instead, drawn after the body and before the face — noted. `front hair` and
 * `back hair` taken from the head run are extended below the crop from the
 * full run when the full run's layer reaches more than 8 rig pixels below the
 * crop line. A lone `handwear` layer is named `sleeves`.
 *
 * ⚖️ This port's, not the reference's: a layer that crosses a plausibility
 * rule (`implausibleRules` in `src/layers.ts` — mostly translucent, a pale
 * background-coloured haze, or out of proportion with the rest of its run's
 * figure) is neither proposed, nor taken as the head-run fallback, nor extended
 * below the crop, and a note names the layer, its three figures and every rule
 * it crossed with the bar. Those notes come last. [observed] No layer of a
 * public example crosses a rule.
 *
 * ⚖️ This port's too (issue #233): the proposer measures what its own plan
 * leaves uncovered before it prints it. Every plan entry's layer is warped
 * into the rig and every extend entry's `belowCrop` selection added
 * (`planCoverage`); a full-run layer no entry takes from the full run whose
 * uncovered pixels hold a body (`uncoveredLayers`, `bodyMinPx`) gets a note
 * after the reference's, naming the body, the rule that skipped it
 * (`skippedBy`) and the two continuations (`uncoveredNote`). The plan is not
 * changed. [observed] reference-sample's proposal is the reference's byte for
 * byte; demo's, reference-demo's and scarf's each gain one note, on the hair
 * their configs had already corrected by hand.
 *
 * ⚖️ This port's too (issue #256): an author-made layer (`author:<label>`,
 * `src/tags.ts`) is proposed from the run that holds it, at its place in that
 * run's draw order, as the part named by its label, under the same floor and
 * plausibility rules as any layer — its draw position is then the plan's,
 * where the author moves it. A note per such part says it has no tag and so
 * no role. One both runs hold is proposed once, from the full run, and a note
 * says how to take the head run's too. No public example holds one, so no
 * proposal of theirs moves.
 *
 * ⚖️ This port's too (issue #308): every tag a layer of either run holds that
 * no plan row or extend entry takes is named once, with why, run by run
 * (`unplannedNotes`), after the uncovered bodies and before the plausibility
 * drops. The plan is not changed. [observed] On the four public examples the
 * plan, the extend entries and every earlier note are byte for byte as
 * before; each gains one such note per tag left out (demo 6, scarf 9,
 * reference-demo 7, reference-sample 9).
 */
/** Source alpha intersection, not an art classifier. One opaque texel can carry a second contour. */
export interface HeadGarmentOverlap { part: string; layer: string; px: number; box: [number, number, number, number] }

/** #812: register full garments onto the declared crop; count only planned source pairs. */
export function headGarmentOverlaps(full: LayerSet, head: LayerSet, g: Geometry, plan: readonly PlanEntry[]): HeadGarmentOverlap[] {
  if (g.single === true) return [];
  const frame = checkGeometry(g, { full, head });
  const garments = plan.filter(([, run, tag]) => run === 'full' && ['topwear', 'neckwear', 'collar'].includes(tag));
  // Reuse each registered garment across head rows while keeping plan order and repeated pairs.
  const projectedGarments = new Map<string, Raster>();
  const out: HeadGarmentOverlap[] = [];
  for (const [part, run, tag] of plan) {
    if (run !== 'head') continue;
    const layer = head.layers.find(l => l.name === tag);
    if (layer === undefined) continue;
    const a = placeLayer(layer, g.resolution);
    for (const [, , name] of garments) {
      let b = projectedGarments.get(name);
      if (b === undefined) {
        const garment = full.layers.find(l => l.name === name);
        if (garment === undefined) continue;
        b = fullLayerToHead(placeLayer(garment, g.resolution), frame, g.resolution);
        projectedGarments.set(name, b);
      }
      let px = 0, left = g.resolution, top = g.resolution, right = 0, bottom = 0;
      for (let y = 0; y < g.resolution; y++) for (let x = 0; x < g.resolution; x++) {
        const k = (y * g.resolution + x) * 4 + 3;
        if (a.data[k] < CORE_ALPHA || b.data[k] < CORE_ALPHA) continue;
        px++; left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
      }
      if (px > 0) out.push({ part, layer: name, px, box: [left, top, right, bottom] });
    }
  }
  return out;
}

export const HEAD_GARMENT_WARNING = 'PLAN_HEAD_GARMENT_OVERLAP';

export function headGarmentWarning(w: HeadGarmentOverlap): string {
  return `WARN  ${HEAD_GARMENT_WARNING}: part "${w.part}" (head run) overlaps full-run layer "${w.layer}" — ${w.px} opaque crop px (alpha >= ${CORE_ALPHA}), box [${w.box.join(', ')}] (right/bottom exclusive, head-canvas px); take this part from the full run, then inspect the source and rebuild (AUTHORING: A neck that moves on its own)`;
}

export function proposePlan(full0: LayerSet, head0: LayerSet, g: Geometry, minPx = PROPOSE_MIN_PX): PlanProposal {
  const frame = checkGeometry(g, { full: full0, head: head0 });
  if (g.occluderDeclarations !== undefined && g.occluderDeclarations.length > 0) {
    refuseIfAny(occluderDrawCycleProblems(g.occluderDeclarations));
  }
  // Issue #366: one run's file, padded to the resolution square as the stage pads it.
  const fullPadded = g.single === true ? padSingleRun(full0, frame, g.resolution) : full0;
  // Issue #439: when seethrough.arm_split is declared, split the full run's overlapping handwear into handwear-r and handwear-l.
  const fullArmSplit = g.armSplit === undefined ? fullPadded : applyArmSplit(fullPadded, g.resolution, g.armSplit);
  // Issue #490: when generation.control.skeleton is present, split merged arm layers (or refuse when sleeve and drape share one colour).
  const mergedSplit = g.keySkeleton === undefined ? { set: fullArmSplit, notes: [] as string[] } : splitMergedArmRunsWithNotes(fullArmSplit, g.resolution, frame, g.sourceW, g.sourceH, g.keySkeleton);
  const full = mergedSplit.set;
  const fullLayers = runLayers(full, g.resolution);
  const fullFigures = layerFigures(full);
  // A hollow head face must not block a usable full-run candidate before selection (#863).
  // Preserve every other preparation refusal, and preserve this one when the full candidate fails.
  let headFaceRefusal: Problem | null = null;
  let headFacePrep = { head: g.single === true ? full : head0, underfillPx: 0, underfillNote: null as string | null };
  if (g.single !== true) {
    try {
      headFacePrep = prepareHeadFace(full, head0, frame, g.resolution, g.headFaceUnderfill === true, minPx);
    } catch (err) {
      const face = fullLayers.find(l => l.tag === 'face');
      const f = fullFigures.find(l => l.name === 'face');
      if (!(err instanceof PartsError) || err.problems.length !== 1 || err.problems[0].code !== 'SEETHROUGH_HEAD_RUN_HOLLOW' ||
          face === undefined || face.opaqueRunPx < minPx || f === undefined || implausibleRules(f).length > 0) throw err;
      headFaceRefusal = err.problems[0];
    }
  }
  const head = headFacePrep.head;
  const runs = { full: fullLayers, head: runLayers(head, g.resolution) };
  const find = (run: Run, tag: string): RunLayer | undefined => runs[run].find((l) => l.tag === tag);
  const figures: Record<Run, LayerFigures[]> = { full: fullFigures, head: layerFigures(head) };
  const dropNotes: string[] = [];
  const noted = new Set<string>();
  /** The plausibility rules `run:tag` crosses; the first time a consulted layer crosses any, a note says so. */
  const implausible = (run: Run, tag: string, what: string): boolean => {
    const f = figures[run].find((x) => x.name === tag);
    const rules = f === undefined ? [] : implausibleRules(f);
    if (f === undefined || rules.length === 0) return false;
    if (!noted.has(`${run}:${tag}`)) {
      noted.add(`${run}:${tag}`);
      dropNotes.push(`${tag}: ${run} run layer ${figuresPhrase(f)} -> ${what} by ${rules.map((r) => `${r} (${ruleSummary(r)})`).join(', ')}`);
    }
    return true;
  };
  const ok = (run: Run, tag: string): boolean => {
    const l = find(run, tag);
    const floor = ARM_MERGED_SPLIT_TAGS.some((p) => tag === `${p}-r` || tag === `${p}-l`) ? 1 : minPx;
    return tag !== 'nose' && !(run === 'head' && tag === 'face' && headFaceRefusal !== null) &&
      l !== undefined && l.opaqueRunPx >= floor && !implausible(run, tag, 'not proposed');
  };
  const body = runs.full.filter((l) => fullPlanBand(l.tag) === 1 && ok('full', l.tag)).map((l) => l.tag);
  // Issue #256: an author-made layer is proposed from the run that holds it, at its place in that run's draw order,
  // like any layer; one both runs hold is proposed once, from the full run when the full run's is proposed, and the note says so.
  const authorBoth = runs.head.filter((l) => readAuthorTag(l.tag) !== null && body.includes(l.tag)).map((l) => l.tag);
  const heads = runs.head.filter((l) => (PROPOSE_HEAD_TAGS.includes(l.tag) || (readAuthorTag(l.tag) !== null && !authorBoth.includes(l.tag))) && ok('head', l.tag)).map((l) => l.tag);
  const fallback = new Set(HEAD_FALLBACK_TAGS.filter(t => !ok('head', t) && ok('full', t)));
  // Full-run back hair stays behind the body; face precedes head details, front hair follows the face.
  if (fallback.has('back hair')) heads.unshift('back hair');
  if (fallback.has('face')) heads.unshift('face');
  if (fallback.has('front hair')) heads.push('front hair');
  const headRun = (t: string): Run => fallback.has(t) ? 'full' : 'head';
  const hw = body.filter((t) => t.startsWith('handwear'));
  const plan: PlanEntry[] = [];
  const drop = (t: string): void => {
    const i = heads.indexOf(t);
    if (i >= 0) heads.splice(i, 1);
  };
  if (heads.includes('back hair')) {
    plan.push([PROPOSE_ALIAS['back hair'], headRun('back hair'), 'back hair']);
    drop('back hair');
  }
  let neckDone = !heads.includes('neck');
  for (const t of body) {
    if (!neckDone && (t === 'topwear' || t === 'bottomwear' || t === 'neckwear')) {
      plan.push(['neck', 'head', 'neck']);
      drop('neck');
      neckDone = true;
    }
    plan.push([t.startsWith('handwear') && hw.length === 1 ? 'sleeves' : aliasOf(t), 'full', t]);
  }
  const notes: string[] = [...mergedSplit.notes, ...(headFacePrep.underfillNote === null ? [] : [headFacePrep.underfillNote])];
  const headArea = (frame.headK * frame.S) ** 2;
  const fullArea = (frame.fullK * frame.S) ** 2;
  for (const t of HEAD_FALLBACK_TAGS) {
    if (!fallback.has(t)) continue;
    const hl = find('head', t);
    const hp = (hl?.opaqueRunPx ?? 0) * headArea;
    const fp = (find('full', t)?.opaqueRunPx ?? 0) * fullArea;
    const f = figures.head.find(l => l.name === t);
    const reason = t === 'face' && headFaceRefusal !== null
      ? `${headFaceRefusal.code}: ${headFaceRefusal.detail}`
      : hl === undefined ? 'missing layer'
      : hl.opaqueRunPx < minPx ? `${hl.opaqueRunPx} run px below ${minPx} (PROPOSE_MIN_PX)`
      : (f === undefined ? [] : implausibleRules(f)).join(', ');
    const draw = t === 'back hair' ? 'behind the body and face' : t === 'face' ? 'before head details and front hair' : 'in front of the face';
    notes.push(`${t}: head run ${fmt0(hp)} rig px (${reason}); full run ${fmt0(fp)} rig px -> full-run layer, drawn ${draw}`);
  }
  // Keep the full run's order inside the accessory band, including mixed donors.
  for (const { tag: t } of runs.full.filter(l => fullPlanBand(l.tag) === 2)) {
    const hl = find('head', t);
    const fl = find('full', t);
    const hp = hl !== undefined ? hl.opaqueRunPx * headArea : 0;
    const fp = fl !== undefined ? fl.opaqueRunPx * fullArea : 0;
    if (ok('full', t) && hp < 0.8 * fp) {
      drop(t);
      plan.push([PROPOSE_ALIAS[t], 'full', t]);
      notes.push(`${t}: head run ${fmt0(hp)} rig px < 0.8 x full run ${fmt0(fp)} -> full-run layer, drawn behind the face`);
    }
  }
  for (const t of heads) plan.push([aliasOf(t), headRun(t), t]);
  for (const split of g.occluderSplitParts ?? []) {
    const row = plan.find(([, run, tag]) => run === split.run && tag === split.tag);
    if (row === undefined) {
      notes.push(`assemble.take occluder split "${split.part}" (${split.run}:${split.tag}) matched no proposed row`);
    } else if (row[0] !== split.part) {
      if (plan.some((r) => r !== row && r[0] === split.part)) {
        notes.push(`assemble.take occluder split "${split.part}" (${split.run}:${split.tag}): the name is already a proposed row, so the row stays "${row[0]}"`);
      } else {
        notes.push(`${split.tag}: proposed as "${split.part}", the part its occluder-split take declares`);
        row[0] = split.part;
      }
    }
  }
  const occluderTakenTags: Record<string, string> = { ...g.occluderTakenTags };
  for (const l of [...full0.layers, ...head0.layers]) {
    if (l.takenLayers !== undefined && l.takenLayers.length > 0) occluderTakenTags[l.name] = l.name;
  }
  notes.push(...orderPlanForOccluders(plan, g.occluderDeclarations, Object.keys(occluderTakenTags).length > 0 ? occluderTakenTags : undefined));
  for (const [part, run, tag] of plan) {
    if (readAuthorTag(tag) !== null) notes.push(`${tag}: ${AUTHOR_NO_ROLE}; proposed as "${part}" from the ${run} run, at its place in that run's draw order`);
  }
  for (const tag of authorBoth) {
    notes.push(`${tag}: the head run holds a layer of this name too, and the proposer drafts one part per author-made layer, from the full run; to take the head run's as well, add ["<a part name>", "head", "${tag}"] to the plan`);
  }
  const extend: Extend[] = [];
  /** A hair tag the proposer did not continue below the crop: how far its full-run layer reaches, rig px (null: no opaque row). */
  const reaches = new Map<string, number | null>();
  for (const t of ['front hair', 'back hair']) {
    const fl = find('full', t);
    if (fl === undefined || !plan.some((p) => p[1] === 'head' && p[2] === t)) continue;
    if (implausible('full', t, 'not extended below the crop')) continue;
    let last = -1;
    const n = g.resolution;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (fl.canvas.data[(y * n + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE) {
          last = y;
          break;
        }
      }
    }
    // The run row maps to the rig as the warp maps it: k * row, less the top pad in rig px.
    const reach = (last + 1) * frame.fullK * frame.S - frame.fullPadTop * frame.S;
    if (last >= 0 && reach > frame.headBottom + 8) extend.push({ part: PROPOSE_ALIAS[t], run: 'full', tag: t });
    else reaches.set(t, last < 0 ? null : reach);
  }
  // What the plan leaves uncovered (issue #233): a full-run layer whose body no planned part covers is named, never dropped in silence.
  const rigs = new Map<string, Raster>();
  const rigOf = (run: Run, tag: string): Raster => {
    const key = `${run}:${tag}`;
    let r = rigs.get(key);
    if (r === undefined) {
      r = layerToRig((find(run, tag) as RunLayer).canvas, frame, run);
      rigs.set(key, r);
    }
    return r;
  };
  // Explicit edges use the actual crop rectangle, never the legacy inset line.
  const box = cropBounds(frame);
  const edgeReaches = new Map<string, Record<CropEdge, number>>();
  for (const [name, run, tag] of plan) {
    if (run !== 'head' || !['front hair', 'back hair'].includes(tag) || find('full', tag) === undefined || noted.has(`full:${tag}`)) continue;
    const extra = rigOf('full', tag);
    const reach: Record<CropEdge, number> = { left: 0, right: 0, top: 0, bottom: 0 };
    for (let y = 0; y < extra.height; y++) for (let x = 0; x < extra.width; x++) {
      if (extra.data[(y * extra.width + x) * 4 + 3] < 128) continue;
      reach.left = Math.max(reach.left, box[0] - (x + 0.5));
      reach.right = Math.max(reach.right, x + 0.5 - box[2]);
      reach.top = Math.max(reach.top, box[1] - (y + 0.5));
      reach.bottom = Math.max(reach.bottom, y + 0.5 - box[3]);
    }
    edgeReaches.set(tag, reach);
    const edges = (['left', 'right', 'top'] as const).filter(edge => reach[edge] > 8);
    // Legacy bottom entries retain their inset line, seeding, rim and order.
    // Side/top continuation is additive; it never replaces that entry.
    if (edges.length > 0) extend.push({ part: name, run: 'full', tag, edges });
  }
  const covered = planCoverage(plan, extend, rigOf, frame.headBottom, box);
  const minBody = bodyMinPx(frame, minPx);
  const why = (tag: string): string => {
    const edge = edgeReaches.get(tag);
    if (edge !== undefined && (edge.left > 8 || edge.right > 8 || edge.top > 8)) return `the proposer continues ${tag} beyond each crop edge only when its full-run alpha >= 128 reaches more than 8 rig px beyond it; reaches ${Object.entries(edge).map(([name, px]) => `${name} ${px} rig px`).join(', ')}`;
    if (!reaches.has(tag)) return 'the proposer continues only front hair and back hair below the head crop';
    const r = reaches.get(tag);
    return `the proposer continues ${tag} only when its full-run layer reaches more than 8 rig px below the crop line, rig row ${frame.headBottom}; it reaches ${r === null || r === undefined ? 'no row' : `rig row ${fmt0(r)}`}`;
  };
  const left =
    covered.length === 0
      ? []
      : uncoveredLayers(
          runs.full.filter((l) => l.opaqueRunPx > 0).map((l) => ({ tag: l.tag, rig: rigOf('full', l.tag) })),
          covered,
          plan,
          extend,
          figures.full,
          (tag) => rigOf('head', tag),
          frame.headBottom,
          minBody,
          why,
        );
  const bodyNotes = left.map((u) => uncoveredNote(u, plan, minBody));
  const unplanned = unplannedNotes(runs, plan, extend, noted, figures, minPx, (run, tag) => (find(run, tag)?.opaqueRunPx ?? 0) * (run === 'head' ? headArea : fullArea), new Set(left.map((u) => u.tag)));
  // The reference's notes, then the uncovered bodies, then the layers in no row (issue #308), then the plausibility drops — a drop note is last, as it was.
  return { plan, extend_below_crop: extend, notes: [...notes, ...bodyNotes, ...unplanned, ...dropNotes, ...headGarmentOverlaps(full, head, g, plan).map(headGarmentWarning)] };
}

/**
 * `--propose-plan` over one run (issue #359): the run is held to
 * {@link checkSingleRun}, proposed as both runs (`proposePlan(full, full)`,
 * whose two maps are one when `g` is {@link singleRunHeadBox}'s), and every
 * row the proposer drafts from the head run is written from the full run —
 * there is no other. No row is dropped and none moves: the plan is the
 * proposer's, in its order. The first note says so, because the notes after
 * it still speak of a head run, meaning this same file.
 */
export function proposeSinglePlan(full: LayerSet, g: Geometry, minPx = PROPOSE_MIN_PX): PlanProposal {
  checkSingleRun(full, null, null);
  const p = proposePlan(full, full, { ...g, single: true }, minPx);
  const plan = p.plan.map(([name, , tag]): PlanEntry => [name, 'full', tag]);
  return {
    plan,
    extend_below_crop: p.extend_below_crop,
    // The proposer's note offering a head-run row for an author-made layer both runs hold is about two runs; with one it offers a row the stage refuses.
    notes: [`one run: no --head, so ${full.source} is read as both runs; every row is written from the full run, and "the head run" in a note below is this same file`, ...p.notes.filter((n) => !n.includes(': the head run holds a layer of this name too'))],
  };
}

/** What every `--propose-plan` note on a layer in no row says its pixel figures are. */
export const UNPLANNED_PX = 'px: run pixels of alpha above 8 after ghost clean-up';

/**
 * One note per tag that a layer of either run holds and no plan row or
 * extend entry takes (issue #308), in the full run's draw order and then the
 * head run's, saying for each run why: it holds no such layer; the proposer
 * takes the tag from the other run only (`PROPOSE_HEAD_TAGS`); its layer is
 * empty, its opaque count below the floor (`PROPOSE_MIN_PX`); it crosses a
 * plausibility rule (that layer's own note, which follows, names its figures);
 * or, for a full-run `headwear` or `earwear`, the head run's was not below 0.8
 * of it in rig px. A tag every holding run of which a plausibility note
 * already names gets no second note. `nose`, which the proposer never plans
 * (the reference's rule), gets a note of its own: the counts, and the row that
 * lets `propose` read the head's pitch, the only reading in this package made
 * off a part tagged `nose` (`headFrameNotes`, `src/propose.ts`). The plan is
 * not changed.
 */
function unplannedNotes(
  runs: Record<Run, RunLayer[]>,
  plan: readonly PlanEntry[],
  extend: readonly Extend[],
  noted: ReadonlySet<string>,
  figures: Record<Run, LayerFigures[]>,
  minPx: number,
  rigPx: (run: Run, tag: string) => number,
  bodies: ReadonlySet<string>,
): string[] {
  const inRow = new Set<string>([...plan.map((p) => p[2]), ...extend.map((e) => e.tag)]);
  const find = (run: Run, tag: string): RunLayer | undefined => runs[run].find((l) => l.tag === tag);
  const floor = minPx === PROPOSE_MIN_PX ? `the proposer's floor of ${minPx} (PROPOSE_MIN_PX, src/assemble.ts)` : `the floor of ${minPx} this proposal was given`;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const { tag } of [...runs.full, ...runs.head]) {
    if (seen.has(tag) || inRow.has(tag)) continue;
    seen.add(tag);
    const held = (['full', 'head'] as const).filter((r) => find(r, tag) !== undefined);
    const body = bodies.has(tag) ? "; the full run's layer holds a body no planned part covers, named in its note above" : '';
    if (tag === 'nose') {
      const counts = (['full', 'head'] as const).map((r) => `${r} run ${find(r, tag)?.opaqueRunPx ?? 'no layer'}${find(r, tag) === undefined ? '' : ' px'}`).join(', ');
      const best = (['head', 'full'] as const).reduce((a, b) => ((find(b, tag)?.opaqueRunPx ?? 0) > (find(a, tag)?.opaqueRunPx ?? 0) ? b : a));
      const most = find(best, tag)?.opaqueRunPx ?? 0;
      const after = plan.some((p) => p[2] === 'face') ? ` after the row that takes "face"` : '';
      const how =
        most === 0
          ? 'neither run\'s layer holds a pixel, so there is no nose part to add'
          : `propose reads the head's pitch (where the nose sits between the eye midpoint and the mouth) only off a part tagged nose, and without one prints "not read: no part tagged nose"; to have it read, add ["nose", "${best}", "nose"] to assemble.plan${after} (the ${best} run's layer holds the more of it) and run assemble and propose again`;
      out.push(`nose: in no plan row — the proposer never plans nose (the reference implementation's rule, which this port keeps); ${counts} (${UNPLANNED_PX}); ${how}${body}`);
      continue;
    }
    if (held.every((r) => noted.has(`${r}:${tag}`))) continue;
    const reason = (run: Run): string => {
      const l = find(run, tag);
      if (l === undefined) return `${run} run: no layer`;
      const px = `${run} run: ${l.opaqueRunPx} px`;
      const headTag = PROPOSE_HEAD_TAGS.includes(tag);
      const fallback = tag === 'headwear' || tag === 'earwear' || HEAD_FALLBACK_TAGS.includes(tag);
      if (run === 'full' && headTag && !fallback) return `${px}, but the proposer takes ${tag} from the head run only (PROPOSE_HEAD_TAGS, src/assemble.ts)`;
      if (run === 'head' && !headTag && readAuthorTag(tag) === null) return `${px}, but the proposer takes ${tag} from the full run only (it is not one of PROPOSE_HEAD_TAGS, src/assemble.ts)`;
      if (l.opaqueRunPx < minPx) return `${px}, empty: below ${floor}`;
      if (noted.has(`${run}:${tag}`)) {
        const f = figures[run].find((x) => x.name === tag) as LayerFigures;
        return `${px}, crosses ${implausibleRules(f).join(', ')} (named with its figures in the note below)`;
      }
      if (run === 'full' && HEAD_FALLBACK_TAGS.includes(tag)) return `${px}, but the proposer retains a suitable head-run layer; full-run fallback requires a missing, below-floor or guard-refused head layer`;
      if (run === 'full' && fallback) {
        return `${px}, but the proposer takes ${tag} from the full run only when the head run's is below 0.8 of it in rig px (head run ${fmt0(rigPx('head', tag))}, full run ${fmt0(rigPx('full', tag))})`;
      }
      throw new Error(`unplannedNotes: no rule left ${run}:${tag} out of the plan, yet no row takes it`);
    };
    out.push(`${tag}: in no plan row — ${(['full', 'head'] as const).map(reason).join('; ')} (${UNPLANNED_PX})${body}`);
  }
  return out;
}
