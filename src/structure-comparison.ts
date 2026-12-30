import type { Point } from './config.ts';
import { normaliseDegrees } from './coords.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { edgeLength } from './length.ts';

// ---------------------------------------------------------------------------
// the normal form
// ---------------------------------------------------------------------------

export type SkeletonForm = 'config' | 'proposal' | 'rig';

/** The frame a side's normal form is in. `rule` says how it was reached, for the printout. */
export type SideFrame = { kind: 'rig-px'; rule: string; rigScale: number | null } | { kind: 'world'; rule: string };

export interface NormalBone {
  name: string;
  parent: string | null;
  /** x right, y down, in the side's frame; null when the file states no position, with why. */
  origin: Point | null;
  originWhy: string | null;
  /** Null when the bone has no tip — none stated, or length 0 — with why. */
  tip: Point | null;
  tipWhy: string | null;
}

export interface Skeleton {
  form: SkeletonForm;
  /** How the printout names the file's content: `config "demo"`, `proposal`, `rig.json "demo_painting"`. */
  label: string;
  frame: SideFrame;
  /** In the file's order, every parent before its children. */
  bones: NormalBone[];
  byName: Map<string, NormalBone>;
  roles: Map<string, RoleOf>;
}

// ---------------------------------------------------------------------------
// roles (exported: issue #86 reads the same derivation)
// ---------------------------------------------------------------------------

/**
 * A bone's role, read off the spec and never off its name.
 *
 * - `target`: a constraint names it as the bone it follows — an ik
 *   constraint's `target`, a transform constraint's `source` (rigc: "4.2
 *   called this target") — in a rig spec's `constraints` or a config's.
 * - `deforms`: something drawn is bound to it — a mesh weight, a mesh segment
 *   (a config's `meshes.<part>.segments`, a chain naming each link), a region
 *   (a config's `regions`, a `motion.blink.still` piece; a rig's region
 *   attachment on a slot), or an unweighted mesh on a slot.
 * - `control`: binds nothing, and is keyed (a config's `motion`) or parents
 *   other bones.
 * - `unclassified`: what the spec does not settle, with why — a bone that
 *   binds nothing, is keyed by nothing and parents nothing; a rig bone that
 *   binds nothing and parents nothing (a rig.json carries no keys); any bone
 *   not otherwise classified in a rig carrying an attachment whose bones are
 *   not read here (a linked mesh, a generator mesh, raw-indexed weights).
 *
 * Precedence is the list's order: a target that is also bound is a target.
 */
export type BoneRole = 'target' | 'deforms' | 'control' | 'unclassified';

export const BONE_ROLES: readonly BoneRole[] = ['target', 'deforms', 'control', 'unclassified'];

export interface RoleOf {
  role: BoneRole;
  /** What in the spec made it so — or, for `unclassified`, what the spec leaves open. */
  why: string;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// ---------------------------------------------------------------------------
// the bone map
// ---------------------------------------------------------------------------

export const BONEMAP_SPEC = 'spine-parts-bonemap/1';

const BONEMAP_KEYS = ['spec', 'pairs', 'required', 'frame', 'note'] as const;

/** A frame the map's author declared: a left point lands at `scale * p + offset` in the right's normal form. */
export interface DeclaredFrame {
  scale: number;
  offset: Point;
}

export interface BoneMap {
  /** Null: no `pairs`, so bones pair by equal name. */
  pairs: Array<[string, string]> | null;
  /** Left names that must be present on both sides through the pairing. */
  required: string[];
  frame: DeclaredFrame | null;
}

/**
 * The map file. Every problem is collected and thrown once. Each pair's left
 * name must be a left bone and its right name a right bone (a name on the
 * other side only is named as such); each name pairs once. `required` names
 * left bones — one that is absent is the comparison's FAIL, not the map's
 * refusal. With a side that did not read (`null`), its names are not
 * resolved; the shape is still checked.
 */
export function parseBoneMap(raw: unknown, where: string, left: Skeleton | null, right: Skeleton | null): BoneMap {
  const problems: Problem[] = [];
  const fail = (object: string, detail: string, code = 'STRUCTURE_MAP_FIELD'): void => {
    problems.push({ code, object: `${where} ${object}`, detail });
  };
  if (!isObject(raw)) {
    fail('', `is ${JSON.stringify(raw)}; a JSON object with "spec": "${BONEMAP_SPEC}" is required`);
    throw new PartsError(problems);
  }
  if (Object.getPrototypeOf(raw) !== null && Object.getPrototypeOf(raw) !== Object.prototype) {
    fail('', 'has a custom prototype; a JSON object with its own map fields is required');
    throw new PartsError(problems);
  }
  for (const k of Object.keys(raw)) {
    if (!(BONEMAP_KEYS as readonly string[]).includes(k)) fail(k, `is not a field of a bone map; known: ${BONEMAP_KEYS.join(', ')}`, 'STRUCTURE_MAP_KEY_KNOWN');
  }
  if (raw.spec !== BONEMAP_SPEC) fail('spec', `is ${raw.spec === undefined ? 'absent' : JSON.stringify(raw.spec)}; "${BONEMAP_SPEC}" is required`);
  if ('note' in raw && typeof raw.note !== 'string') fail('note', `is ${JSON.stringify(raw.note)}; a string is required`);
  let pairs: Array<[string, string]> | null = null;
  if ('pairs' in raw) {
    if (!Array.isArray(raw.pairs)) fail('pairs', `is ${JSON.stringify(raw.pairs)}; an array of [left name, right name] is required`);
    else {
      pairs = [];
      const seen: [Map<string, number>, Map<string, number>] = [new Map(), new Map()];
      for (let i = 0; i < raw.pairs.length; i++) {
        const p: unknown = Object.hasOwn(raw.pairs, i) ? raw.pairs[i] : undefined;
        if (!(Array.isArray(p) && p.length === 2 && Object.hasOwn(p, 0) && Object.hasOwn(p, 1) && typeof p[0] === 'string' && typeof p[1] === 'string')) {
          fail(`pairs[${i}]`, `is ${JSON.stringify(p)}; [left name, right name], two strings, is required`);
          continue;
        }
        const pair: [string, string] = [p[0], p[1]];
        ([0, 1] as const).forEach((s) => {
          const side = s === 0 ? 'left' : 'right';
          const own = s === 0 ? left : right;
          const other = s === 0 ? right : left;
          const name = pair[s];
          if (own !== null && !own.byName.has(name)) {
            const there = other !== null && other.byName.has(name) ? `; it is a bone of the ${s === 0 ? 'right' : 'left'} side, and a pair is [left, right]` : '; it is not a bone of either side';
            fail(`pairs[${i}][${s}]`, `names "${name}", which is not a bone of the ${side} skeleton (${own.label})${there}`, 'STRUCTURE_MAP_RESOLVES');
          }
          const first = seen[s].get(name);
          if (first !== undefined) fail(`pairs[${i}][${s}]`, `names the ${side} bone "${name}", which pairs[${first}] already pairs; each bone pairs once`, 'STRUCTURE_MAP_ONE_TO_ONE');
          else seen[s].set(name, i);
        });
        pairs.push(pair);
      }
    }
  }
  const required: string[] = [];
  if ('required' in raw) {
    if (!Array.isArray(raw.required)) fail('required', `is ${JSON.stringify(raw.required)}; an array of left bone names is required`);
    else {
      for (let i = 0; i < raw.required.length; i++) {
        const n: unknown = Object.hasOwn(raw.required, i) ? raw.required[i] : undefined;
        if (typeof n !== 'string' || n === '') fail(`required[${i}]`, `is ${JSON.stringify(n)}; a bone name is required`);
        else if (required.includes(n)) fail(`required[${i}]`, `names "${n}" a second time`);
        else required.push(n);
      }
    }
  }
  let frame: DeclaredFrame | null = null;
  if ('frame' in raw) {
    const f = raw.frame;
    if (!isObject(f)) fail('frame', `is ${JSON.stringify(f)}; {"scale": <number above 0>, "offset": [x, y]} is required`);
    else {
      for (const k of Object.keys(f)) if (k !== 'scale' && k !== 'offset') fail(`frame.${k}`, 'is not a field of a declared frame; known: scale, offset', 'STRUCTURE_MAP_KEY_KNOWN');
      const scaleOk = Object.hasOwn(f, 'scale') && typeof f.scale === 'number' && Number.isFinite(f.scale) && f.scale > 0;
      if (!scaleOk) fail('frame.scale', `is ${f.scale === undefined ? 'absent' : JSON.stringify(f.scale)}; a number above 0, written by the map's author, is required — none is assumed`);
      const o = Object.hasOwn(f, 'offset') ? f.offset : undefined;
      const offsetOk = Array.isArray(o) && o.length === 2 && Object.hasOwn(o, 0) && Object.hasOwn(o, 1) && Number.isFinite(o[0]) && Number.isFinite(o[1]);
      if (!offsetOk) fail('frame.offset', `is ${o === undefined ? 'absent' : JSON.stringify(o)}; [x, y], two numbers written by the map's author, is required — none is assumed`);
      if (scaleOk && offsetOk) frame = { scale: f.scale as number, offset: [(o as number[])[0], (o as number[])[1]] };
    }
  }
  refuseIfAny(problems);
  return { pairs, required, frame };
}

// ---------------------------------------------------------------------------
// the comparison
// ---------------------------------------------------------------------------

export type FrameRelation = { kind: 'shared'; why: string } | { kind: 'declared'; scale: number; offset: Point; why: string } | { kind: 'none'; why: string };

export const FRAMES_NOT_RELATED = 'frames not related';

/** How two sides' frames are related: by the map's declaration, by both being rig px, or not at all. */
export function relateFrames(left: Skeleton, right: Skeleton, declared: DeclaredFrame | null): FrameRelation {
  if (declared !== null) {
    return { kind: 'declared', scale: declared.scale, offset: declared.offset, why: `declared by the map: right = ${declared.scale} * left + [${declared.offset[0]}, ${declared.offset[1]}]` };
  }
  const l = left.frame;
  const r = right.frame;
  if (l.kind === 'rig-px' && r.kind === 'rig-px') {
    if (l.rigScale !== null && r.rigScale !== null && l.rigScale !== r.rigScale) {
      return { kind: 'none', why: `${FRAMES_NOT_RELATED}: both are rig px, at rig_scale ${l.rigScale} and ${r.rigScale}, so their pixels are not one size, and the map declares no frame` };
    }
    return { kind: 'shared', why: 'related: both are rig px, y down' };
  }
  const which = l.kind === 'world' && r.kind === 'world' ? 'both sides are each in their own world' : `the ${l.kind === 'world' ? 'left' : 'right'} side is in its world, the other in rig px`;
  return { kind: 'none', why: `${FRAMES_NOT_RELATED}: ${which}, no rule the files state relates them, and the map declares no frame` };
}

/** A figure, or SKIP with why. */
export type Figure = { value: number } | { skip: string };

export type ParentVerdict =
  | { kind: 'roots' }
  | { kind: 'same'; left: string; right: string }
  /** The left parent pairs with the right bone's ancestor at `depth` (2 = grandparent); `between` are right bones in no pair. */
  | { kind: 'inserted-right'; left: string; right: string; depth: number; between: string[] }
  /** The right parent pairs with the left bone's ancestor at `depth`; `between` are left bones in no pair. */
  | { kind: 'inserted-left'; left: string; right: string; depth: number; between: string[] }
  /** `mapped` is the left parent through the pairing (null when it pairs with nothing); `right` the right parent. */
  | { kind: 'different'; left: string | null; mapped: string | null; right: string | null }
  | { kind: 'not-mapped'; left: string };

export interface PairRow {
  left: string;
  right: string;
  origin: Figure;
  parent: ParentVerdict;
  tip: Figure;
  /** Each side's length in its own units (null with no tip), and right minus left through the frame. */
  length: { left: number | null; right: number | null; difference: Figure };
  /** Right's direction minus left's, degrees in (-180, 180], positive clockwise as drawn (y down). */
  direction: Figure;
}

export interface RequiredMiss {
  bone: string;
  why: string;
}

export interface StructureComparison {
  left: Skeleton;
  right: Skeleton;
  relation: FrameRelation;
  pairing: 'name' | 'map';
  rows: PairRow[];
  unmappedLeft: string[];
  unmappedRight: string[];
  required: string[];
  missing: RequiredMiss[];
}

function sideReasons(l: string | null, r: string | null): string | null {
  const parts = [l === null ? null : `left: ${l}`, r === null ? null : `right: ${r}`].filter((s): s is string => s !== null);
  return parts.length === 0 ? null : parts.join('; ');
}

function parentVerdict(l: NormalBone, r: NormalBone, left: Skeleton, right: Skeleton, fwd: Map<string, string>, inv: Map<string, string>): ParentVerdict {
  const lp = l.parent;
  const rp = r.parent;
  if (lp === null && rp === null) return { kind: 'roots' };
  if (lp === null || rp === null) return { kind: 'different', left: lp, mapped: lp === null ? null : (fwd.get(lp) ?? null), right: rp };
  const m = fwd.get(lp);
  if (m === rp) return { kind: 'same', left: lp, right: rp };
  // A bone inserted between, on either side: walk up from the parent over
  // bones in no pair; the first paired ancestor must be the other's parent.
  const insertedUnder = (start: string, side: Skeleton, paired: Map<string, string>, want: string): { depth: number; between: string[] } | null => {
    const between: string[] = [];
    let at: string | null = start;
    while (at !== null && !paired.has(at)) {
      between.push(at);
      at = side.byName.get(at)?.parent ?? null;
    }
    return at === want && between.length > 0 ? { depth: between.length + 1, between } : null;
  };
  if (m !== undefined) {
    const ins = insertedUnder(rp, right, inv, m);
    if (ins !== null) return { kind: 'inserted-right', left: lp, right: m, ...ins };
  }
  const mi = inv.get(rp);
  if (mi !== undefined) {
    const ins = insertedUnder(lp, left, fwd, mi);
    if (ins !== null) return { kind: 'inserted-left', left: mi, right: rp, ...ins };
  }
  if (m === undefined) return { kind: 'not-mapped', left: lp };
  return { kind: 'different', left: lp, mapped: m, right: rp };
}

function direction(o: Point, t: Point): number {
  return (Math.atan2(t[1] - o[1], t[0] - o[0]) * 180) / Math.PI;
}

function pairRow(l: NormalBone, r: NormalBone, left: Skeleton, right: Skeleton, rel: FrameRelation, fwd: Map<string, string>, inv: Map<string, string>): PairRow {
  const scale = rel.kind === 'declared' ? rel.scale : 1;
  const offset: Point = rel.kind === 'declared' ? rel.offset : [0, 0];
  const carry = (p: Point): Point => [scale * p[0] + offset[0], scale * p[1] + offset[1]];
  const geometric = (lw: string | null, rw: string | null): string | null => {
    const sides = sideReasons(lw, rw);
    if (rel.kind === 'none') return sides === null ? FRAMES_NOT_RELATED : `${FRAMES_NOT_RELATED}; ${sides}`;
    return sides;
  };
  const originWhy = geometric(l.originWhy, r.originWhy);
  const origin: Figure = originWhy !== null || l.origin === null || r.origin === null ? { skip: originWhy ?? '' } : { value: edgeLength(carry(l.origin)[0] - r.origin[0], carry(l.origin)[1] - r.origin[1]) };
  const tipWhy = geometric(l.tipWhy, r.tipWhy);
  const lo = l.origin;
  const ro = r.origin;
  const lt = l.tip;
  const rt = r.tip;
  const both = lo !== null && ro !== null && lt !== null && rt !== null;
  const tip: Figure = tipWhy !== null || !both ? { skip: tipWhy ?? '' } : { value: edgeLength(carry(lt)[0] - rt[0], carry(lt)[1] - rt[1]) };
  const ll = lo !== null && lt !== null ? edgeLength(lt[0] - lo[0], lt[1] - lo[1]) : null;
  const rl = ro !== null && rt !== null ? edgeLength(rt[0] - ro[0], rt[1] - ro[1]) : null;
  const difference: Figure = tipWhy !== null || ll === null || rl === null ? { skip: tipWhy ?? '' } : { value: rl - scale * ll };
  const dir: Figure = tipWhy !== null || !both ? { skip: tipWhy ?? '' } : { value: normaliseDegrees(direction(ro, rt) - direction(lo, lt)) };
  return { left: l.name, right: r.name, origin, parent: parentVerdict(l, r, left, right, fwd, inv), tip, length: { left: ll, right: rl, difference }, direction: dir };
}

/** The comparison of two skeletons through a map (or equal names), every row a figure or a SKIP with why. */
export function compareStructure(left: Skeleton, right: Skeleton, map: BoneMap | null): StructureComparison {
  const relation = relateFrames(left, right, map?.frame ?? null);
  const pairs: Array<[string, string]> = map?.pairs ?? left.bones.filter((b) => right.byName.has(b.name)).map((b): [string, string] => [b.name, b.name]);
  const fwd = new Map(pairs);
  const inv = new Map(pairs.map(([a, b]) => [b, a]));
  // Rows in the left file's order, so a reader walks the left skeleton top down.
  const rows = left.bones
    .filter((b) => fwd.has(b.name))
    .map((b) => pairRow(b, right.byName.get(fwd.get(b.name) as string) as NormalBone, left, right, relation, fwd, inv));
  const required = map?.required ?? [];
  const missing: RequiredMiss[] = [];
  for (const n of required) {
    if (!left.byName.has(n)) missing.push({ bone: n, why: `is not a bone of the left skeleton (${left.label})` });
    else if (!fwd.has(n)) missing.push({ bone: n, why: map === null || map.pairs === null ?`is not a bone of the right skeleton (${right.label}), and with no pairs in the map only an equal name pairs` : 'is a bone of the left skeleton, and the map pairs it with nothing' });
    else if (!right.byName.has(fwd.get(n) as string)) missing.push({ bone: n, why: `pairs with "${fwd.get(n)}", which is not a bone of the right skeleton (${right.label})` });
  }
  return {
    left,
    right,
    relation,
    pairing: map === null || map.pairs === null ? 'name' : 'map',
    rows,
    unmappedLeft: left.bones.filter((b) => !fwd.has(b.name)).map((b) => b.name),
    unmappedRight: right.bones.filter((b) => !inv.has(b.name)).map((b) => b.name),
    required,
    missing,
  };
}

/** The roles a skeleton carries, counted, in `BONE_ROLES` order. */
export function roleCounts(s: Skeleton): Record<BoneRole, number> {
  const out: Record<BoneRole, number> = { target: 0, deforms: 0, control: 0, unclassified: 0 };
  for (const r of s.roles.values()) out[r.role]++;
  return out;
}
