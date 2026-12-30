import { type AssemblyLimb } from './assembly-reading.ts';
import { type PartVisibility } from './partvisibility.ts';
import { type Cut, type Extend, type PlanEntry, type Run } from './config.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { type LayerSet, OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { SINGLE_RUN_FACE_TAGS, type Frame } from './assemble-geometry.ts';
import { placeLayer, layerToRig } from './assemble-layers.ts';
import { type PlacedPart } from './assemble-seam.ts';
import { type HiddenArt } from './assemble-limbs.ts';

/** A hidden-art layer of a run (issue #359) and what read it: `cuts[i].under`, or a limb segment's cap; none is said. */
export interface HiddenArtUse {
  /** `<run>:<layer>:hidden`. */
  layer: string;
  readBy: string[];
}

/**
 * The hidden art each part may read (issue #359, `HIDDEN_SUFFIX` in
 * `src/tags.ts`), by part name: a plan part takes the hidden-art layer of
 * the layer its row takes, from the same run, and a cut's piece takes its
 * base's. The layer is placed and warped into the rig exactly as its run's
 * drawn layers are (`placeLayer`, `layerToRig`) — no ghost clean-up, because
 * it is the artist's own art, not See-through's.
 */
export function hiddenArtByPart(plan: readonly PlanEntry[], cuts: readonly Cut[], sets: { full: LayerSet; head: LayerSet }, frame: Frame, resolution: number, visibility?: PartVisibility): Map<string, HiddenArt> {
  const out = new Map<string, HiddenArt>();
  const warped = new Map<string, HiddenArt>();
  for (const [name, run, tag] of plan) {
    const h = sets[run].hidden.find((x) => x.of === tag);
    if (h === undefined) continue;
    const key = `${run}:${h.name}`;
    let art = warped.get(key);
    if (art === undefined) {
      art = { layer: key, raster: layerToRig(placeLayer(h, resolution, visibility), frame, run, visibility) };
      warped.set(key, art);
    }
    out.set(name, art);
  }
  for (const q of cuts) {
    const art = out.get(q.from);
    if (art !== undefined) out.set(q.into, art);
  }
  return out;
}

/**
 * One line per hidden-art layer (issue #359), in the runs' order:
 * `  hidden art: full:topwear:hidden -> cuts[0].under (part "tail")`, or,
 * read by nothing, the two places that would read it. No line when the runs
 * hold none, so an input without one prints what it printed before.
 */
export function hiddenLines(uses: readonly HiddenArtUse[]): string[] {
  return uses.map((u) =>
    u.readBy.length > 0
      ? `  hidden art: ${u.layer} -> ${u.readBy.join(', ')}`
      : `  hidden art: ${u.layer} -> read by nothing: no cut takes a piece of its layer's part and no limb segment below a joint takes that part, so it fills no under and no cap`,
  );
}

function tagsOf(set: LayerSet): Set<string> {
  return new Set(set.layers.map((l) => l.name));
}

/**
 * Refuse, by name, every plan and extend entry whose tag its run does not
 * hold. Collected before any pixel work.
 */
export function checkPlanAgainstRuns(plan: PlanEntry[], extend: Extend[], full: LayerSet, head: LayerSet): void {
  const tags = { full: tagsOf(full), head: tagsOf(head) };
  const problems: Problem[] = [];
  const known = (run: Run): string => [...tags[run]].sort().join(', ');
  plan.forEach(([name, run, tag], i) => {
    if (!tags[run].has(tag)) {
      problems.push({
        code: 'ASSEMBLE_PLAN_TAG_IN_RUN',
        object: `config.assemble.plan[${i}] (part "${name}")`,
        detail: `takes ${run}:${tag}; the ${run} run has no layer "${tag}" — it holds ${known(run)}`,
      });
    }
  });
  extend.forEach((e, i) => {
    if (!tags[e.run].has(e.tag)) {
      problems.push({
        code: 'ASSEMBLE_EXTEND_TAG_IN_RUN',
        object: `config.assemble.extend_below_crop[${i}] (part "${e.part}")`,
        detail: `takes ${e.run}:${e.tag}; the ${e.run} run has no layer "${e.tag}" — it holds ${known(e.run)}`,
      });
    }
  });
  refuseIfAny(problems);
}

/**
 * What a single run (issue #359, no `--head`) is held to, every refusal at
 * once:
 *
 * - `ASSEMBLE_SINGLE_RUN_FACE`: the run holds no layer with an opaque pixel
 *   for one of {@link SINGLE_RUN_FACE_TAGS} — the parts the head run exists
 *   to separate. One problem per tag missing.
 * - `ASSEMBLE_SINGLE_RUN_PLAN`: a plan row takes the head run, or an
 *   `extend_below_crop` entry continues a part below a head crop. There is
 *   no head run and no crop; every row takes `full`.
 *
 * `plan` and `extend` are null for `--propose-plan`, which writes them.
 */
export function checkSingleRun(full: LayerSet, plan: readonly PlanEntry[] | null, extend: readonly Extend[] | null): void {
  const problems: Problem[] = [];
  for (const tag of SINGLE_RUN_FACE_TAGS) {
    const l = full.layers.find((x) => x.name === tag);
    if (l === undefined || l.opaquePx === 0) {
      problems.push({
        code: 'ASSEMBLE_SINGLE_RUN_FACE',
        object: `the full run (${full.source})`,
        detail: `${l === undefined ? `holds no layer "${tag}"` : `holds a layer "${tag}" with no opaque pixel (alpha above ${OPAQUE_ALPHA_ABOVE})`}; with no --head, one run must hold the face parts — ${SINGLE_RUN_FACE_TAGS.join(', ')}, each painted — or a head run (--head) is required`,
      });
    }
  }
  (plan ?? []).forEach(([name, run], i) => {
    if (run === 'head') problems.push({ code: 'ASSEMBLE_SINGLE_RUN_PLAN', object: `config.assemble.plan[${i}] (part "${name}")`, detail: 'takes the head run, and with no --head there is none; "full" is required — the one run holds every layer' });
  });
  (extend ?? []).forEach((e, i) => {
    problems.push({ code: 'ASSEMBLE_SINGLE_RUN_PLAN', object: `config.assemble.extend_below_crop[${i}] (part "${e.part}")`, detail: 'continues a part below the head crop, and with no --head there is no crop; no extend_below_crop entry is required — remove it' });
  });
  refuseIfAny(problems);
}

/** All output pieces that consume a taken source, including cut-to-limb paths.
 * Painting patches have no source-part edge in the supported Patch schema. */
export function regionTakeTargets(names: readonly string[], cuts: readonly Cut[], limbs: Readonly<Record<string, AssemblyLimb>> = {}): ReadonlySet<string> {
  const targets = new Set(names);
  const edges = cuts.map(c => ({ from: c.from, into: c.into }));
  for (const limb of Object.values(limbs)) for (const [index, segment] of limb.segments.entries()) {
    edges.push({ from: segment.from, into: segment.part });
    // A lower cap can copy the upper segment's source art.
    if (index > 0) edges.push({ from: limb.segments[index - 1].from, into: segment.part });
    if (segment.hybrid !== undefined) edges.push({ from: segment.from, into: segment.hybrid.part });
  }
  // Set iteration visits newly added descendants and terminates on cycles.
  for (const source of targets) for (const edge of edges) if (edge.from === source) targets.add(edge.into);
  return targets;
}

/** Retain neighbour pixels and their matching records after every coupled edit. */
export function retainRegionNeighbours(placed: PlacedPart[], before: readonly PlacedPart[], targets: ReadonlySet<string>): void {
  const originals = new Map(before.map(p => [p.record.name, p]));
  for (let i = 0; i < placed.length; i++) {
    if (targets.has(placed[i].record.name)) continue;
    const original = originals.get(placed[i].record.name);
    if (original === undefined) throw new PartsError([{
      code: 'ASSEMBLE_REGION_TAKE_CONTAINMENT', object: `part "${placed[i].record.name}"`,
      detail: 'has no pre-take counterpart; unchanged neighbour pixels and their measurements are required',
    }]);
    placed[i] = original;
  }
  if (before.some(p => !targets.has(p.record.name) && !placed.some(q => q.record.name === p.record.name))) throw new PartsError([{
    code: 'ASSEMBLE_REGION_TAKE_CONTAINMENT', object: 'config.assemble.take',
    detail: 'removed a non-target part; unchanged neighbour pixels and their measurements are required',
  }]);
}
