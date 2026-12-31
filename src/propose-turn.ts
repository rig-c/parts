/** Read the source depths, resolve riders and apply the drafted turn to the proposal. */
import { type PartBinding } from './config.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { type LayerSet } from './layers.ts';
import { pyRound as roundTo } from './round.ts';
import { TURN_BONE, TURN_CARRIER_TAG, TURN_PLACES, TURN_RIDER_OFFSET, TURN_RIDER_TAGS, turnFractions, turnNearest, turnPivot, turnRiderDepth, type TurnSpec } from './turn-model.ts';
import { splitFrom } from './propose-measure.ts';
import type { Proposal } from './propose-output.ts';
import type { PartSet } from './propose.ts';

/** The See-through runs `propose --full/--head` reads depths from, by run. */
export type TurnRuns = Partial<Record<'full' | 'head', LayerSet>>;

function turnInput(object: string, detail: string): Problem {
  return { code: 'PROPOSE_TURN_INPUT', object, detail };
}

/** A direct LayerSet must resolve each tag once, including in the comparison run. */
function turnRunProblems(runs: TurnRuns): Problem[] {
  const problems: Problem[] = [];
  for (const run of ['full', 'head'] as const) {
    if (!Object.hasOwn(runs, run)) {
      if (run in runs) problems.push(turnInput(run, 'is inherited; supply the run directly'));
      continue;
    }
    const set = runs[run];
    if (set === undefined) continue;
    if (!set || !Object.hasOwn(set, 'layers') || !Array.isArray(set.layers)) {
      problems.push(turnInput(run, 'requires its own layers array'));
      continue;
    }
    const seen = new Map<string, number>();
    for (let i = 0; i < set.layers.length; i++) {
      const at = `${run}.layers[${i}]`;
      const layer = set.layers[i];
      if (!Object.hasOwn(set.layers, i) || !layer || !Object.hasOwn(layer, 'name') || typeof layer.name !== 'string' || !layer.name) {
        problems.push(turnInput(at, 'requires a layer with its own nonempty name'));
        continue;
      }
      const first = seen.get(layer.name);
      if (first !== undefined) problems.push(turnInput(at, `repeats "${layer.name}" from index ${first}; one layer per tag is required`));
      else seen.set(layer.name, i);
      if (!Object.hasOwn(layer, 'tag') || !layer.tag || typeof layer.tag !== 'object') {
        problems.push(turnInput(`${at}.tag`, 'requires its own layer tag reading'));
      }
      if (!Object.hasOwn(layer, 'depth') || (layer.depth !== null && !Number.isFinite(layer.depth))) {
        problems.push(turnInput(`${at}.depth`, `is ${String(layer.depth)}; an explicit finite depth or null is required`));
      }
    }
  }
  return problems;
}

/**
 * Read each part's own run before resolving riders. The caller supplies the
 * painting marker and binding rule so this module needs no stage at runtime.
 */
export function draftTurnFromRuns(
  P: PartSet, runs: TurnRuns, binds: PartBinding | undefined,
  PAINTING_RUN: typeof import('./parts.ts').PAINTING_RUN,
  turnRidersByBone: typeof import('./config.ts').turnRidersByBone,
): { turn: (TurnSpec & { pivot: number; depths: Record<string, number> }) | null; notes: string[] } {
  refuseIfAny(turnRunProblems(runs));
  P = P.beforeLimbs();
  const problems: Problem[] = [];
  const read: Array<{ part: string; run: 'full' | 'head'; tag: string; base: string | null; own: number; area: number; order: number; piece: boolean }> = [];
  const patches: string[] = [];
  const unread = new Map<string, string[]>();
  const depthless: Array<{ part: string; from: string; set: LayerSet }> = [];
  P.recs.forEach((r, order) => {
    const [run, tag] = splitFrom(r.from);
    if (run === PAINTING_RUN) {
      patches.push(r.name);
      return;
    }
    const set = run === 'full' || run === 'head' ? runs[run] : undefined;
    if (set === undefined) {
      unread.set(run, [...(unread.get(run) ?? []), r.name]);
      return;
    }
    const layer = set.layers.find((l) => l.name === tag);
    if (layer === undefined) {
      problems.push({ code: 'PROPOSE_TURN_LAYER_PRESENT', object: `part "${r.name}" (${r.from})`, detail: `came from the ${run} run's "${tag}" layer, and ${set.source} holds no layer of that name; the run its parts were assembled from is required` });
      return;
    }
    if (layer.depth === null) {
      depthless.push({ part: r.name, from: r.from, set });
      return;
    }
    read.push({ part: r.name, run: run as 'full' | 'head', tag, base: 'base' in layer.tag ? layer.tag.base : null, own: layer.depth, area: r.opaque_px, order, piece: r.cut_from !== undefined });
  });
  for (const [run, names] of unread) {
    problems.push({ code: 'PROPOSE_TURN_RUN_GIVEN', object: `the ${run} run`, detail: `part(s) ${names.map((n) => `"${n}"`).join(', ')} came from it and its layers were not given; --${run} <dir | layers.json> is required to read their depth` });
  }
  // Issue #359: runs that carry no depth at all (a PSD, or an export of one) are skipped by name, never passed and never
  // given an invented depth; a run where some parts' layers carry one and others do not is refused part by part.
  if (problems.length === 0 && read.length === 0 && depthless.length > 0) {
    const sources = [...new Set(depthless.map((d) => d.set.source))];
    return { turn: null, notes: [`turn: SKIP — ${sources.join(', ')} carr${sources.length === 1 ? 'ies' : 'y'} no depth_median (${[...new Set(depthless.map((d) => (d.set.form === 'psd' ? 'a PSD carries none' : 'null on every layer')))].join('; ')}), so no turn control is drafted from ${depthless.length} part(s); the turn orders parts by See-through's per-layer depth, and none was measured — a config.turn written by hand sets one`] };
  }
  for (const d of depthless) {
    problems.push({ code: 'PROPOSE_TURN_DEPTH_PRESENT', object: `part "${d.part}" (${d.from})`, detail: `its layer in ${d.set.source} carries no depth_median (a ${d.set.form} input) while other parts' layers carry one; the turn orders parts by See-through's per-layer depth, so a run that carries one for every part — or for none, which skips the turn — is required` });
  }
  refuseIfAny(problems);
  const notes: string[] = [];
  if (patches.length > 0) {
    notes.push(`turn: painting patch(es) ${patches.map((n) => `"${n}"`).join(', ')} carry no See-through depth and are not carried — each moves only as its bone does, as the pivot depth does; a value in config.turn.depths carries one`);
  }
  // Issue #271: the riders take the face's depth; everything else is its own carrier.
  // An author-made layer (issue #256) has no tag, so it is neither a rider nor the carrier: it carries itself at its own depth.
  const isRider = (x: { base: string | null }): boolean => x.base !== null && TURN_RIDER_TAGS.includes(x.base);
  const faces = read.filter((x) => x.base === TURN_CARRIER_TAG && !x.piece);
  const face = faces.length === 1 ? faces[0] : null;
  const riders = read.filter(isRider);
  if (riders.length > 0 && face === null) {
    notes.push(
      `turn: rider(s) ${riders.map((x) => `"${x.part}"`).join(', ')} keep their own See-through depth_median: ${faces.length === 0 ? `no part comes from a "${TURN_CARRIER_TAG}" layer` : `${faces.length} parts (${faces.map((x) => `"${x.part}"`).join(', ')}) come from a "${TURN_CARRIER_TAG}" layer, and which one carries them cannot be read off the parts`} — a value in config.turn.depths sets one`,
    );
  }
  const tagRider = (x: { base: string | null }): boolean => face !== null && isRider(x);
  const tagRows = read.map((x) => {
    if (!tagRider(x) || face === null) return { ...x, depth: x.own, source: `own, ${x.run}:${x.tag}`, host: null as string | null };
    const above = x.order > face.order;
    return { ...x, depth: turnRiderDepth(face.own, above), source: `"${face.part}" ${above ? '-' : '+'} ${TURN_RIDER_OFFSET}, drawn ${above ? 'above' : 'under'} it; own ${x.run}:${x.tag} ${x.own}`, host: null as string | null };
  });
  // Issue #535: the riders by bone, read after the tag rule over the parts it left their own carriers.
  const byBone = binds === undefined ? null : turnRidersByBone(binds, tagRows.filter((x) => !tagRider(x)).map((x) => ({ part: x.part, area: x.area })));
  const rowOf = new Map(tagRows.map((x) => [x.part, x]));
  const rows = tagRows.map((x) => {
    const ride = byBone?.riders.get(x.part);
    if (ride === undefined) return x;
    const h = rowOf.get(ride.host) as (typeof tagRows)[number];
    const above = x.order > h.order;
    notes.push(
      `turn: "${x.part}" rides "${ride.host}" by bone — every ownable bone it binds (${ride.bones.join(', ')}) is hosted by "${ride.host}", the carried part binding it with the most opaque px — so it is drafted at "${ride.host}"'s depth ${h.depth} ${above ? '-' : '+'} ${TURN_RIDER_OFFSET}, drawn ${above ? 'above' : 'under'} it; own ${x.run}:${x.tag} ${x.own} (issue #535)`,
    );
    return { ...x, depth: turnRiderDepth(h.depth, above), source: `"${ride.host}" by bone ${above ? '-' : '+'} ${TURN_RIDER_OFFSET}, drawn ${above ? 'above' : 'under'} it; own ${x.run}:${x.tag} ${x.own}`, host: ride.host };
  });
  for (const sp of byBone?.split ?? []) {
    notes.push(`turn: "${sp.part}" binds ownable bones hosted by ${sp.hosts.map((h) => `"${h}"`).join(' and ')}, so it rides none of them by bone and keeps its own See-through depth_median — a value in config.turn.depths sets one (issue #535)`);
  }
  const pivot = turnPivot(rows);
  const depths = Object.create(null) as Record<string, number>;
  for (const r of rows) depths[r.part] = r.depth;
  const nearest = turnNearest(depths);
  if (pivot === null || nearest === null) {
    notes.push('turn: no part carries a See-through depth with any opaque pixel, so no turn control is drafted');
    return { turn: null, notes };
  }
  if (!Number.isFinite(pivot) || !Number.isFinite(pivot - nearest.depth)) {
    refuseIfAny([turnInput('turn.pivot', `pivot ${pivot} and nearest depth ${nearest.depth} require a finite weighted mean and span`)]);
  }
  if (!(pivot > nearest.depth)) {
    notes.push(`turn: every carried part lies at depth ${nearest.depth}, so none is nearer than the pivot and no turn control is drafted`);
    return { turn: null, notes };
  }
  const turn = { pivot, depths };
  const fr = turnFractions(turn, rows.map((r) => r.part));
  refuseIfAny(fr.filter(f => !Number.isFinite(f.fraction)).map(f =>
    turnInput(`turn.depths[${f.part}]`, `depth ${f.depth} gives fraction ${f.fraction}; a finite fraction is required`)));
  notes.push(
    `turn: control "${TURN_BONE}" under root, keyed by nothing — its x is the dial. Pivot depth ${pivot}: the mean of the ${rows.length} carried parts' depths weighted by opaque_px, the one depth at which the painted pixels' centroid does not slide (correct it in turn.pivot). ` +
      `Each part travels (pivot - depth) / (pivot - ${nearest.depth}) of the control's x, "${nearest.part}" (nearest) all of it: ${fr.map((f) => `${f.part} ${f.fraction} (depth ${f.depth})`).join(', ')}`,
  );
  notes.push(`turn: where each depth came from — ${rows.map((r) => `${r.part} ${r.depth} (${r.source})`).join('; ')}`);
  // Issue #271: a carrier the other run places elsewhere is named; the run read stays the part's own.
  const span = pivot - nearest.depth;
  for (const r of rows) {
    if ((isRider(r) && face !== null) || r.host !== null) continue;
    const other = r.run === 'full' ? 'head' : 'full';
    const there = runs[other]?.layers.find((l) => l.name === r.tag);
    if (there === undefined || there.depth === null || there.opaquePx === 0 || !(there.depth < 1)) continue;
    if (Math.abs(there.depth - r.own) > TURN_RUN_APART * span) {
      notes.push(`turn: "${r.part}" reads ${r.own} in the ${r.run} run and ${there.depth} in the ${other} run, more than ${TURN_RUN_APART * 100} % of the span ${roundTo(span, TURN_PLACES)} apart; the ${r.run} run it was assembled from is read`);
    }
  }
  notes.push(...TURN_DEPTH_CAVEAT);
  return { turn, notes };
}

/**
 * The share of the span (`pivot − nearest`) past which a carrier's two runs
 * are said to disagree: issue #271's judgment line, set before it was measured
 * (from #251's record). It only writes a note; the run read does not change.
 */
export const TURN_RUN_APART = 0.1;

/** The notes beside every drafted turn (issues #251, #271): what a See-through depth is, where it misleads, and that the two runs' axes are not reconciled. */
export const TURN_DEPTH_CAVEAT: readonly string[] = [
  "turn: depth is the See-through layer's median, a carrier's read from the run its part was assembled from and a rider's (eye group, nose, mouth) taken from the face; a seated or forward-reaching limb can read further back than it is (trailer legwear 0.770 sits behind the pivot)",
  "turn: the two runs' depth axes are not reconciled — a linear map cannot reconcile them, since the runs order the shared layers differently (parts#271)",
];

/** The proposal with `turn` written after `motion` and `notes` extended; the proposal itself when `turn` is null. */
export function withTurn(p: Proposal, draft: { turn: (TurnSpec & { pivot: number; depths: Record<string, number> }) | null; notes: string[] }): Proposal {
  // Issue #349: a part a limb takes is not made; each of its limb parts carries its depth instead.
  let turn = draft.turn;
  if (turn !== null && p.limbs !== undefined) {
    const depths: Record<string, number> = {};
    const into = new Map<string, string[]>();
    for (const l of Object.values(p.limbs)) for (const sg of l.segments) into.set(sg.from, [...(into.get(sg.from) ?? []), sg.part]);
    for (const [part, d] of Object.entries(turn.depths)) {
      const parts = into.get(part);
      if (parts === undefined) depths[part] = d;
      else for (const q of parts) depths[q] = d;
    }
    turn = { ...turn, pivot: turn.pivot, depths };
  }
  return { bones: p.bones, meshes: p.meshes, regions: p.regions, ...(p.limbs === undefined ? {} : { limbs: p.limbs }), ...(p.motion_seams === undefined ? {} : { motion_seams: p.motion_seams }), motion: p.motion, ...(p.constraints === undefined ? {} : { constraints: p.constraints }), ...(turn === null ? {} : { turn }), proposed_rig_scale: p.proposed_rig_scale, notes: [...p.notes, ...draft.notes] };
}
