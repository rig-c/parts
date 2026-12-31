import { depthMapFail as fail } from './depthmaps.ts';
import { PartsError, type Problem } from './errors.ts';

export type Obj = Record<string, unknown>;
interface PrepareOptions { longSide: number; paddingFraction: number; padding: number }
export interface Group { median?: never; near: 'black' | 'white'; zScale: number; pivot: number; unitDepths?: Record<string, number> }
export interface PartMap { map: string; source: 'depth' | 'normals'; frame: 'part' | 'upscaled' | 'input'; group: string; median: number; relief: number }
export interface Placement { map: string; near: Group['near']; scale: number; anchor: string; pivot?: 'anchor' | number; round?: string[] }
export interface DepthRecipe { spec: 'rig-parts-depth/1'; prepare: PrepareOptions; groups: Record<string, Group>; parts: Record<string, PartMap>; clear: string[]; place?: Placement }

/** Bound diagnostic values; never echo a receipt payload. */
export function bindingFound(value: unknown): string {
  if (value === undefined) return 'absent';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object') return 'object';
  if (typeof value === 'bigint') return 'bigint';
  return JSON.stringify(value)?.slice(0, 96) ?? String(value);
}

export function object(raw: unknown, at: string): Obj {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return fail('DEPTH_RECIPE', at, 'requires an object with the documented fields');
  return raw as Obj;
}
function keys(o: Obj, allowed: readonly string[], at: string): void {
  for (const key of allowed) {
    if (key in o && !Object.hasOwn(o, key)) fail('DEPTH_RECIPE', at + '.' + key, 'is inherited; declare the field on the recipe object itself');
  }
  const unknown = Object.keys(o).filter(k => !allowed.includes(k));
  if (unknown.length) fail('DEPTH_RECIPE', at, `unknown fields ${unknown.join(', ')}; allowed: ${allowed.join(', ')}`);
}
/** Array.every skips holes and also reads inherited elements. */
function names(raw: unknown): raw is string[] {
  if (!Array.isArray(raw)) return false;
  for (let i = 0; i < raw.length; i++) if (!Object.hasOwn(raw, i) || typeof raw[i] !== 'string') return false;
  return new Set(raw).size === raw.length;
}

function describe(raw: unknown): string {
  try { return String(raw); }
  catch { return bindingFound(raw); }
}

function number(raw: unknown, at: string, min: number, inclusive = true): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || (inclusive ? raw < min : raw <= min)) return fail('DEPTH_RECIPE_NUMBER', at, `is ${describe(raw)}; an explicit finite number ${inclusive ? '>=' : '>'} ${min} is required`);
  return raw;
}
function plain(name: string, at: string): void {
  if (!name || name.startsWith('.') || /[\\/]/.test(name) || name.includes('\0')) fail('DEPTH_RECIPE', at, `name "${name}" is not a plain part filename`);
}
export function parseDepthRecipe(raw: unknown): DepthRecipe {
  const { recipe, place } = readDepthRecipe(raw);
  if (place === undefined) return recipe;
  const { scale } = place;
  if (!isPlacementScale(scale)) throw new PartsError([placementScaleProblem(scale)]);
  return { ...recipe, place: { ...place, scale } };
}
export function readDepthRecipe(raw: unknown): { recipe: DepthRecipe; place?: Omit<Placement, 'scale'> & { scale: unknown } } {
  const o = object(raw, 'depth recipe'); keys(o, ['spec', 'prepare', 'groups', 'parts', 'clear', 'place'], 'depth recipe');
  if (o.spec !== 'rig-parts-depth/1') fail('DEPTH_RECIPE', 'spec', 'requires rig-parts-depth/1');
  const p = object(o.prepare, 'prepare'); keys(p, ['longSide', 'paddingFraction', 'padding'], 'prepare');
  const prepare = { longSide: number(p.longSide, 'prepare.longSide', 1), paddingFraction: number(p.paddingFraction, 'prepare.paddingFraction', 0), padding: number(p.padding, 'prepare.padding', 0) };
  if (!Number.isSafeInteger(prepare.longSide) || !Number.isSafeInteger(prepare.padding)) fail('DEPTH_RECIPE_NUMBER', 'prepare', 'longSide and padding must be explicit safe integers');
  const groups: Record<string, Group> = {};
  for (const [name, value] of Object.entries(object(o.groups, 'groups'))) {
    if (!['head', 'body'].includes(name)) fail('DEPTH_RECIPE', `groups.${name}`, 'requires head or body, matching config.turn or config.turn.body');
    const g = object(value, `groups.${name}`); keys(g, ['near', 'zScale', 'pivot', 'unitDepths'], `groups.${name}`);
    if (g.near !== 'white' && g.near !== 'black') fail('DEPTH_RECIPE', `groups.${name}.near`, `is ${describe(g.near)}; explicit white or black is required`);
    const units: [string, number][] = [];
    if (g.unitDepths !== undefined) for (const [part, v] of Object.entries(object(g.unitDepths, `groups.${name}.unitDepths`))) units.push([part, number(v, `groups.${name}.unitDepths.${part}`, -Infinity)]);
    groups[name] = { near: g.near, zScale: number(g.zScale, `groups.${name}.zScale`, 0, false), pivot: number(g.pivot, `groups.${name}.pivot`, -Infinity), ...(g.unitDepths === undefined ? {} : { unitDepths: Object.fromEntries(units) }) };
  }
  // Define own data properties even for a part named "__proto__".
  const entries: [string, PartMap][] = [];
  for (const [name, value] of Object.entries(object(o.parts, 'parts'))) {
    plain(name, `parts.${name}`); const p = object(value, `parts.${name}`); keys(p, ['map', 'source', 'frame', 'group', 'median', 'relief'], `parts.${name}`);
    if (typeof p.map !== 'string' || !p.map) fail('DEPTH_RECIPE', `parts.${name}.map`, 'requires a declared numeric JSON map filename relative to the recipe');
    if (p.source !== 'depth' && p.source !== 'normals') fail('DEPTH_RECIPE', `parts.${name}.source`, 'requires depth or normals');
    if (p.frame !== 'part' && p.frame !== 'upscaled' && p.frame !== 'input') fail('DEPTH_RECIPE', `parts.${name}.frame`, 'requires part, upscaled or input; registration is never inferred from dimensions');
    if (typeof p.group !== 'string' || !Object.hasOwn(groups, p.group)) fail('DEPTH_RECIPE', `parts.${name}.group`, 'must resolve to a declared group');
    entries.push([name, { map: p.map, source: p.source, frame: p.frame, group: p.group, median: number(p.median, `parts.${name}.median`, -Infinity), relief: number(p.relief, `parts.${name}.relief`, 0) }]);
  }
  const parts = Object.fromEntries(entries);
  if (!entries.length) fail('DEPTH_RECIPE', 'parts', 'requires at least one named part');
  if (!names(o.clear)) fail('DEPTH_RECIPE', 'clear', 'requires an explicit array of unique part names, [] when none; no sheet is dropped implicitly');
  for (const name of o.clear) { plain(name, 'clear'); if (Object.hasOwn(parts, name)) fail('DEPTH_RECIPE', `clear.${name}`, 'also has a new map; choose clear or apply'); }
  const recipe: DepthRecipe = { spec: 'rig-parts-depth/1', prepare, groups, parts, clear: o.clear };
  if (o.place === undefined) return { recipe };
  const at = 'place', place = object(o.place, at);
  keys(place, ['map', 'near', 'scale', 'anchor', 'pivot', 'round'], at);
  if (typeof place.map !== 'string' || !place.map.trim()) return fail('DEPTH_RECIPE', 'place.map', 'requires a numeric JSON map in the painting frame');
  if (place.near !== 'black' && place.near !== 'white') return fail('DEPTH_PLACE_NEAR', 'place.near', `is ${bindingFound(place.near)}; declare black or white for the painting map`);
  if (typeof place.anchor !== 'string' || !place.anchor) return fail('DEPTH_PLACE_ANCHOR', 'place.anchor', 'requires the name of the body turn\'s first surface');
  plain(place.anchor, 'place.anchor');
  const pivot = place.pivot === undefined || place.pivot === 'anchor' ? place.pivot : number(place.pivot, 'place.pivot', -Infinity);
  const round = place.round;
  if (round !== undefined && !names(round)) {
    return fail('DEPTH_PLACE_ROUND', 'place.round', 'requires an array of unique recipe part names');
  }
  return { recipe, place: { map: place.map, near: place.near, scale: place.scale, anchor: place.anchor,
    ...(pivot === undefined ? {} : { pivot }), ...(round === undefined ? {} : { round }) } };
}
export function isPlacementScale(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0;
}
export function placementScaleProblem(raw: unknown): Problem {
  return { code: 'DEPTH_PLACE_SCALE', object: 'place.scale', detail: `is ${bindingFound(raw)}; declare a finite number > 0 (rig px per map unit)` };
}

export function groupSelection(recipe: DepthRecipe, groups: readonly string[] | undefined): string[] | undefined {
  if (groups === undefined) return undefined;
  const declared = Object.keys(recipe.groups), has = `the recipe's groups are ${declared.map(g => JSON.stringify(g)).join(', ')}`;
  const problems: Problem[] = [], seen = new Set<string>(), repeated = new Set<string>();
  const refuse = (detail: string): void => { problems.push({ code: 'DEPTH_GROUP_SELECTION', object: 'depth-apply --groups', detail }); };
  if (groups.length === 0) refuse(`found an empty list; required one or more group names, comma-separated; ${has}`);
  for (const name of groups) {
    if (seen.has(name)) { if (!repeated.has(name)) refuse(`found ${JSON.stringify(name)} more than once; required each group named once; ${has}`); repeated.add(name); continue; }
    seen.add(name);
    if (!declared.includes(name)) refuse(`found ${JSON.stringify(name)}, which the recipe does not declare; required a group the recipe declares; ${has}`);
  }
  if (problems.length) throw new PartsError(problems);
  return declared.filter(g => seen.has(g));
}
