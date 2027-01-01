import type { parseConfig } from './config.ts';
import { depthMapFail as fail, type NumericMap } from './depthmaps.ts';
import { PartsError } from './errors.ts';
import type { PartSet } from './propose.ts';
import { object, type DepthRecipe, type Obj, type Placement } from './depthworkflow-recipe.ts';
import { checkPlacementScale, placementSamples } from './depthworkflow-placement.ts';

export function placeDepthParts(
  set: PartSet, names: ReadonlySet<string>, map: NumericMap, raw: Obj,
  config: ReturnType<typeof parseConfig>, recipe: DepthRecipe, place: Omit<Placement, 'scale'> & { scale: unknown },
) {
  const body = config.turn?.body;
  if (body === undefined || !Object.hasOwn(recipe.groups, 'body')) {
    return fail('DEPTH_PLACE_GROUP', 'config.turn.body', 'requires a declared 2.5D body turn and a body depth recipe group');
  }
  const firstSurface = Object.entries(body.roles).find(([, role]) => role === 'surface')?.[0];
  if (firstSurface !== place.anchor || !Object.hasOwn(recipe.parts, place.anchor) || recipe.parts[place.anchor].group !== 'body') {
    return fail('DEPTH_PLACE_ANCHOR', 'place.anchor', `names "${place.anchor}"; required the first body surface (${JSON.stringify(firstSurface)}) declared in recipe.parts for the body group`);
  }
  const reliefs = new Map(Object.entries(recipe.parts).filter(([, p]) => p.group === 'body').map(([name, p]) => [name, p.relief]));
  const selected = new Set(reliefs.keys());
  const groupProblems = [...selected].filter(part => !Object.hasOwn(body.roles, part)).map(part => ({
    code: 'DEPTH_GROUP_BINDING', object: part, detail: 'declares the body group; register the part in config.turn.body.roles',
  }));
  for (const [part, role] of Object.entries(body.roles)) if (role === 'unit') {
    selected.add(part);
    if (!names.has(part)) groupProblems.push({
      code: 'DEPTH_PART_RESOLVES', object: part, detail: 'is declared as a body turn unit but names no assembled part; use exact parts.json names',
    });
  }
  for (const part of place.round ?? []) if (!selected.has(part)) groupProblems.push({
    code: 'DEPTH_PLACE_ROUND', object: `place.round, part ${JSON.stringify(part)}`, detail: 'must resolve to a body recipe part or a body turn unit',
  });
  if (groupProblems.length) throw new PartsError(groupProblems);
  const samples = placementSamples(set, map, reliefs, place, selected);
  const scale = checkPlacementScale(place.scale, samples, reliefs);
  const anchorMedian = samples.find(p => p.part === place.anchor)!.rawMedian;
  const anchorZ = recipe.parts[place.anchor].median, sign = place.near === 'white' ? 1 : -1;
  const pivot = typeof place.pivot === 'number' ? place.pivot : 0;
  const parts = samples.map(({ rawMedian, rawP5, rawP95, ...sample }) => {
    const rigMedian = sample.part === place.anchor ? anchorZ : anchorZ + sign * ((rawMedian - anchorMedian) * scale);
    const impliedRelief = reliefs.has(sample.part) ? (rawP95 - rawP5) * scale : null;
    if (!Number.isFinite(rigMedian) || (impliedRelief !== null && !Number.isFinite(impliedRelief))) return fail('DEPTH_PLACE_SCALE', `part "${sample.part}"`, 'placed median or implied relief overflows; declare a representable scale and anchor median');
    return { ...sample, rawMedian, rawP5, rawP95, rigMedian, impliedRelief };
  });
  const bodyGroup = recipe.groups.body;
  const unitRows = parts.filter(({ part }) => body.roles[part] === 'unit');
  const turn = object(raw.turn, 'config.turn'), rawBody = object(turn.body, 'config.turn.body');
  rawBody.pivot = pivot;
  bodyGroup.pivot = pivot;
  if (unitRows.length) {
    // The body producer projects these world depths against the first surface.
    const unitDepths = { ...(body.unitDepths ?? config.turn?.unitDepths), ...bodyGroup.unitDepths,
      ...Object.fromEntries(unitRows.map(({ part, rigMedian }) => [part, rigMedian])) };
    rawBody.unitDepths = unitDepths;
    // depth-apply applies a recipe's authored override after reading the rig config.
    if (bodyGroup.unitDepths !== undefined) bodyGroup.unitDepths = unitDepths;
  }
  for (const { part, rigMedian } of parts) if (reliefs.has(part)) recipe.parts[part].median = rigMedian;
  recipe.place = { ...place, scale };
  return { scale, pivot, parts };
}
