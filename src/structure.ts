import { type ConfigConstraint, CONSTRAINT_FOLLOWS, contourRegionsOf, explicitWeightRows, parseConfig, parseProposalSections, type Point, regionBone, ROOT_BONE, type SkeletonSections, weightsABone } from './config.ts';
/**
 * A structural comparison of two skeletons (issue #85).
 *
 * `propose --compare` (`compare()` in `src/propose.ts`) is a distance table:
 * per bone two `BoneEntry` lists share by name, the distance between their
 * origins. A changed parent, a changed tip and a renamed bone are invisible
 * to it, by its own definition. This module reads the rest — parents, tips,
 * lengths, directions, required bones and roles — through an explicit bone
 * map, and `rig-parts compare` prints it. `compare()` is not touched.
 *
 * ## The inputs, told apart by what they state
 *
 * - a **rig.json**: an object whose `spec` is `rigc-rig/1`, read by
 *   rig-c's own `parseRigSpec` (its refusal is quoted, not rewritten);
 * - a **config**: an object with a `key`, read by the full config loader;
 * - a **proposal**: an object with `bones` and no `key` or `spec`, as
 *   `propose` writes it, read by `parseProposalSections` (the loader's rules
 *   for bones, meshes, regions and motion, and for the constraints
 *   `propose --cloth` writes).
 *
 * Anything else is refused by name. A file's name is never read.
 *
 * ## One normal form, by stated rules
 *
 * Per bone: its name, its parent, its origin and — where it has one — its
 * tip, in one frame with x right and y down.
 *
 * - From a config or a proposal: the bones as written, in rig px, y down.
 *   A chain `c` is the links `c0 .. cn`; link k's tip is the next point, the
 *   last link's the chain's `tip`. A single bone's tip is its `tip`, when it
 *   states one. `root` is every rig's bone and no config's: it is in the form,
 *   with no position, because a config states none for it.
 * - From a rig.json: each bone's world position through rigc's exact frame
 *   transforms (`src/coords.ts`), and its tip the origin carried `length`
 *   along the bone's own x axis (`toWorld(frame, length, 0)`). A rig that
 *   states a stage (`skeleton.width` and `skeleton.height`, numbers) is brought
 *   into rig px through it: rigc defines the stage as the working area the art
 *   was painted in, with `x`/`y` its bottom-left corner in the world (default
 *   0, rigc's own default), so a world point is the rig pixel
 *   `(wx - stage.x, cropToSpineY(wy - stage.y, stage.height))` — the y flip
 *   through its one door. A rig with no stage stays in its world, y turned
 *   down through the same door at height 0.
 * - A bone whose tip is its origin has no tip: its tip, length and direction
 *   say SKIP with that reason, never 0. A rig bone with `from` takes its
 *   position from a cut manifest, which is not read here: it and everything
 *   under it have no position, said so.
 *
 * ## Frames: stated, never fitted
 *
 * Two sides in rig px are in one frame — unless both state a rig scale and
 * the two differ. A rig with no stage is in a frame nothing here relates to
 * rig px. Where the frames are not related the geometric rows — origin, tip,
 * the length difference, direction — say SKIP "frames not related"; parents,
 * required bones and roles still run. A bone map may declare the frame — a
 * scale and an offset the author wrote, `right = scale * left + offset` in the
 * two normal forms — and then that is the relation. Nothing is fitted.
 *
 * ## Pairing: equal names, or the map, never resemblance
 *
 * With no map a bone pairs with the bone of the same name on the other side.
 * A map (`spine-parts-bonemap/1`) that lists `pairs` is the whole pairing:
 * a bone in no pair is listed as unmapped by name.
 *
 * ## What fails
 *
 * A bone the map's `required` list names that is not present on both sides
 * through the pairing. Every other row is a figure: no bar on a distance, an
 * angle or a role count is set here.
 *
 * Pure but for reading the three files it is handed.
 */
import { existsSync, readFileSync } from 'node:fs';
import { CompileError } from '@rig-c/core/errors';
import { parseRigSpec, RIG_SPEC_VERSION, type RigBone as RigcBone, type RigSpec as RigcSpec, splitRigSkin } from '@rig-c/core/rig';
import { computeExactFrameTransforms, cropToSpineY, toWorld } from './coords.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import {
  BONE_ROLES, type BoneMap, type Figure, type NormalBone, type PairRow, type ParentVerdict,
  type RoleOf, type SideFrame, type Skeleton, type StructureComparison, compareStructure, parseBoneMap, roleCounts,
} from './structure-comparison.ts';

export {
  BONE_ROLES, BONEMAP_SPEC, FRAMES_NOT_RELATED, type BoneMap, type BoneRole, type DeclaredFrame,
  type Figure, type FrameRelation, type NormalBone, type PairRow, type ParentVerdict, type RequiredMiss,
  type RoleOf, type SideFrame, type Skeleton, type SkeletonForm, type StructureComparison,
  compareStructure, parseBoneMap, relateFrames, roleCounts,
} from './structure-comparison.ts';

function push(m: Map<string, string[]>, key: string, what: string): void {
  const list = m.get(key);
  if (list === undefined) m.set(key, [what]);
  else if (!list.includes(what)) list.push(what);
}

function firstAnd(list: readonly string[]): string {
  return list.length === 1 ? list[0] : `${list[0]} (+${list.length - 1} more)`;
}

/**
 * The roles of a config's or a proposal's bones, `root` included. A config's
 * `constraints` (issue #92) are read as {@link rigRoles} reads a rig spec's:
 * the bone an ik follows (`target`) or a transform reads (`source`) is a
 * `target`, first in precedence. The loader has resolved every name; a
 * proposal carries no constraints.
 */
export function configRoles(s: SkeletonSections & { constraints?: readonly ConfigConstraint[] }): Map<string, RoleOf> {
  const names: string[] = [ROOT_BONE];
  const chains = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  for (const e of s.bones) {
    if ('chain' in e) {
      const links = e.points.map((_, k) => `${e.chain}${k}`);
      chains.set(e.chain, links);
      links.forEach((l, k) => {
        names.push(l);
        push(children, k === 0 ? e.parent : links[k - 1], l);
      });
    } else {
      names.push(e.name);
      push(children, e.parent, e.name);
    }
  }
  const bound = new Map<string, string[]>();
  for (const [part, m] of Object.entries(s.meshes)) {
    if ('explicit' in m) {
      for (const row of explicitWeightRows(m)) for (const w of row) push(bound, w.bone, `meshes.${part}.explicit.weights`);
      continue;
    }
    m.segments.forEach((sp, i) => {
      const at = `meshes.${part}.segments[${i}]`;
      if (typeof sp === 'string') for (const b of chains.get(sp) ?? [sp]) push(bound, b, at);
      else push(bound, sp[0], at);
    });
    // A contour mesh's region bone is weighted to, like a segment's (issue #84; including contour.bust, issue #475).
    if ('contour' in m) {
      const explicitCount = (m.contour.regions ?? []).length;
      contourRegionsOf(m.contour).forEach((rg, i) => push(bound, rg.bone, i < explicitCount ? `meshes.${part}.contour.regions[${i}]` : `meshes.${part}.contour.bust`));
    }
    if ('auto' in m) (m.auto.regions ?? []).forEach((rg, i) => {
        // A density-only region binds no bone (issue #155).
        if (weightsABone(rg)) push(bound, rg.bone, `meshes.${part}.auto.regions[${i}]`);
      });
  }
  for (const [part, bone] of Object.entries(s.regions)) push(bound, regionBone(bone), `regions.${part}`);
  for (const [part, st] of Object.entries(s.motion.blink?.still ?? {})) push(bound, st.bone, `motion.blink.still.${part}`);
  const keyed = new Map<string, string[]>();
  s.motion.tracks.forEach((t, i) => {
    if ('chain' in t) for (const l of chains.get(t.chain) ?? []) push(keyed, l, `motion.tracks[${i}]`);
    else push(keyed, t.bone, `motion.tracks[${i}]`);
  });
  s.motion.blink?.eyes.forEach((b, i) => push(keyed, b, `motion.blink.eyes[${i}]`));
  s.motion.blink?.brows?.forEach((b, i) => push(keyed, b, `motion.blink.brows[${i}]`));
  const targets = new Map<string, string[]>();
  for (const c of s.constraints ?? []) {
    const field = CONSTRAINT_FOLLOWS[c.type];
    const followed = field === undefined ? undefined : c[field];
    if (typeof followed !== 'string') continue;
    push(targets, followed, field === 'target' ? `the target of ik constraint "${c.name}"` : `the source of transform constraint "${c.name}" (4.2's target)`);
  }
  const out = new Map<string, RoleOf>();
  for (const n of names) {
    const t = targets.get(n);
    const b = bound.get(n);
    const k = keyed.get(n);
    const c = children.get(n);
    if (t !== undefined) out.set(n, { role: 'target', why: firstAnd(t) });
    else if (b !== undefined) out.set(n, { role: 'deforms', why: `bound by ${firstAnd(b)}` });
    else if (k !== undefined) out.set(n, { role: 'control', why: `binds nothing; keyed by ${firstAnd(k)}` });
    else if (c !== undefined) out.set(n, { role: 'control', why: `binds nothing; parents ${firstAnd(c)}` });
    else out.set(n, { role: 'unclassified', why: 'binds nothing, is keyed by nothing and parents nothing' });
  }
  return out;
}

/**
 * The roles of a rig spec's bones. Every name a constraint, a slot or a
 * weight gives is resolved against the bones, and a miss is refused by name
 * (`STRUCTURE_NAME_RESOLVES`) — the one check made here; the rest of the
 * spec's validity is rigc's, at its build.
 */
export function rigRoles(rig: RigcSpec, where = 'rig.json'): Map<string, RoleOf> {
  const problems: Problem[] = [];
  const bones = new Set(rig.bones.map((b) => b.name));
  const resolve = (name: string, object: string): boolean => {
    if (bones.has(name)) return true;
    problems.push({ code: 'STRUCTURE_NAME_RESOLVES', object: `${where} ${object}`, detail: `names the bone "${name}", which the rig's bones do not declare` });
    return false;
  };
  const targets = new Map<string, string[]>();
  for (const c of rig.constraints ?? []) {
    if (c.type === 'ik' && resolve(c.target, `ik constraint "${c.name}".target`)) push(targets, c.target, `the target of ik constraint "${c.name}"`);
    if (c.type === 'transform' && resolve(c.source, `transform constraint "${c.name}".source`)) push(targets, c.source, `the source of transform constraint "${c.name}" (4.2's target)`);
  }
  const slotBone = new Map(rig.slots.map((s) => [s.name, s.bone]));
  const bound = new Map<string, string[]>();
  const unread: string[] = [];
  for (const [skin, entry] of Object.entries(rig.skins ?? {})) {
    for (const [slot, atts] of Object.entries(splitRigSkin(entry, `${where} skin "${skin}"`).attachments)) {
      const bone = slotBone.get(slot);
      if (bone === undefined) {
        problems.push({ code: 'STRUCTURE_NAME_RESOLVES', object: `${where} skin "${skin}" slot "${slot}"`, detail: `names the slot "${slot}", which the rig's slots do not declare` });
        continue;
      }
      for (const [name, att] of Object.entries(atts)) {
        const at = `skin "${skin}" slot "${slot}" attachment "${name}"`;
        if (att.type === undefined || att.type === 'region') push(bound, bone, `the region ${at}`);
        else if (att.type === 'mesh') {
          if (att.weights !== undefined) {
            att.weights.forEach((v, i) => v.forEach((w, j) => {
              if (resolve(w.bone, `${at}.weights[${i}][${j}].bone`)) push(bound, w.bone, `the weights of mesh ${at}`);
            }));
          } else if (att.generator !== undefined) unread.push(`the generator mesh ${at}`);
          else if (att.boneIndexing === 'raw') unread.push(`the raw-indexed mesh ${at}`);
          else push(bound, bone, `the unweighted mesh ${at}`);
        } else if (att.type === 'linkedmesh') unread.push(`the linked mesh ${at}`);
      }
    }
  }
  refuseIfAny(problems);
  const children = new Map<string, string[]>();
  for (const b of rig.bones) if (b.parent !== undefined) push(children, b.parent, b.name);
  const out = new Map<string, RoleOf>();
  for (const b of rig.bones) {
    const n = b.name;
    const t = targets.get(n);
    const d = bound.get(n);
    const c = children.get(n);
    if (t !== undefined) out.set(n, { role: 'target', why: firstAnd(t) });
    else if (d !== undefined) out.set(n, { role: 'deforms', why: `bound by ${firstAnd(d)}` });
    else if (unread.length > 0) out.set(n, { role: 'unclassified', why: `binds nothing read here, and the rig carries ${firstAnd(unread)}, whose bones are not read` });
    else if (c !== undefined) out.set(n, { role: 'control', why: `binds nothing; parents ${firstAnd(c)}` });
    else out.set(n, { role: 'unclassified', why: 'binds nothing and parents nothing; a rig.json carries no keys (they are in its motion spec), so whether it is keyed is not read' });
  }
  return out;
}

// ---------------------------------------------------------------------------
// reading a skeleton
// ---------------------------------------------------------------------------

function same(a: Point, b: Point): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function configSkeleton(s: SkeletonSections & { constraints?: readonly ConfigConstraint[] }, form: 'config' | 'proposal', label: string, rigScale: number | null): Skeleton {
  const bones: NormalBone[] = [
    {
      name: ROOT_BONE,
      parent: null,
      origin: null,
      originWhy: `the ${form} states no position for "${ROOT_BONE}" (the rig stage stands it at the bottom centre of the parts' canvas, whose size the ${form} does not state)`,
      tip: null,
      tipWhy: `the ${form} states no position for "${ROOT_BONE}"`,
    },
  ];
  const add = (name: string, parent: string, origin: Point, tip: Point | undefined, none: string): void => {
    const o: Point = [origin[0], origin[1]];
    if (tip === undefined) bones.push({ name, parent, origin: o, originWhy: null, tip: null, tipWhy: none });
    else if (same(origin, tip)) bones.push({ name, parent, origin: o, originWhy: null, tip: null, tipWhy: `its tip is its origin, [${tip[0]}, ${tip[1]}]: length 0` });
    else bones.push({ name, parent, origin: o, originWhy: null, tip: [tip[0], tip[1]], tipWhy: null });
  };
  for (const e of s.bones) {
    if ('chain' in e) e.points.forEach((q, k) => add(`${e.chain}${k}`, k === 0 ? e.parent : `${e.chain}${k - 1}`, q, k + 1 < e.points.length ? e.points[k + 1] : e.tip, ''));
    else add(e.name, e.parent, e.at, e.tip, 'states no tip');
  }
  const rule = form === 'config' ? `rig px, y down, as the config writes them${rigScale === null ? '' : ` (rig_scale ${rigScale})`}` : 'rig px, y down, as the proposal writes them (a proposal states no rig_scale)';
  return { form, label, frame: { kind: 'rig-px', rule, rigScale }, bones, byName: new Map(bones.map((b) => [b.name, b])), roles: configRoles(s) };
}

interface Stage {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rigSkeleton(rig: RigcSpec, where: string): Skeleton {
  const roles = rigRoles(rig, where);
  const h = rig.skeleton;
  const stage: Stage | null = typeof h?.width === 'number' && typeof h.height === 'number' ? { x: h.x ?? 0, y: h.y ?? 0, width: h.width, height: h.height } : null;
  const frame: SideFrame =
    stage === null
      ? {
          kind: 'world',
          rule:
            h?.width === null
              ? 'its world, y turned down: the rig declares no stage (skeleton width and height null), so nothing relates it to rig px'
              : 'its world, y turned down: the rig states no stage (no skeleton.width and skeleton.height; rigc would take one from a cut manifest, which is not read here), so nothing relates it to rig px',
        }
      : {
          kind: 'rig-px',
          rule: `rig px, y down, through the stage (skeleton x ${stage.x}, y ${stage.y}, ${stage.width}x${stage.height}): x - (${stage.x}), cropToSpineY(y - (${stage.y}), ${stage.height})`,
          rigScale: null,
        };
  const toNormal = (wx: number, wy: number): Point => (stage === null ? [wx, cropToSpineY(wy, 0)] : [wx - stage.x, cropToSpineY(wy - stage.y, stage.height)]);
  const world = computeExactFrameTransforms(rig.bones);
  const unstated = new Map<string, string>();
  const bones: NormalBone[] = rig.bones.map((b: RigcBone) => {
    const parent = b.parent ?? null;
    const above = parent === null ? undefined : unstated.get(parent);
    const why = b.from !== undefined ? 'takes its position from a cut manifest (bone.from), which is not read here' : above !== undefined ? `sits under "${parent}", whose position is not stated here` : undefined;
    if (why !== undefined) {
      unstated.set(b.name, why);
      return { name: b.name, parent, origin: null, originWhy: why, tip: null, tipWhy: why };
    }
    const m = world.get(b.name);
    if (m === undefined) throw new Error(`structure: rigc's frame transforms hold no "${b.name}"`);
    const origin = toNormal(m.worldX, m.worldY);
    const length = b.length ?? 0;
    if (length === 0) {
      return { name: b.name, parent, origin, originWhy: null, tip: null, tipWhy: b.length === undefined ? 'states no length (rigc\'s default, 0)' : 'length 0' };
    }
    const [tx, ty] = toWorld(m, length, 0);
    const tip = toNormal(tx, ty);
    if (same(origin, tip)) return { name: b.name, parent, origin, originWhy: null, tip: null, tipWhy: `length ${length} carries its tip nowhere in the world (its frame is scaled to 0)` };
    return { name: b.name, parent, origin, originWhy: null, tip, tipWhy: null };
  });
  return { form: 'rig', label: `rig.json "${rig.name}"`, frame, bones, byName: new Map(bones.map((b) => [b.name, b])), roles };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * A parsed file as a skeleton, told apart by what it states (see the module
 * comment). `where` names the file in a refusal. Throws one `PartsError`
 * with every problem.
 */
export function readSkeleton(raw: unknown, where: string): Skeleton {
  if (!isObject(raw)) {
    throw new PartsError([{ code: 'STRUCTURE_FORM', object: where, detail: `is ${Array.isArray(raw) ? 'an array' : JSON.stringify(raw)}; a rig.json, a config or a proposal (a JSON object) is required` }]);
  }
  // The readers below accept parsed JSON. Inherited fields cannot be declarations in a file.
  const inherited = (value: unknown): boolean => isObject(value) && Object.getPrototypeOf(value) !== null && Object.getPrototypeOf(value) !== Object.prototype;
  if (inherited(raw)) {
    throw new PartsError([{ code: 'STRUCTURE_FORM', object: where, detail: 'has a custom prototype; a JSON object with its own skeleton fields is required' }]);
  }
  if (Array.isArray(raw.bones)) {
    const problems: Problem[] = [];
    for (let i = 0; i < raw.bones.length; i++) {
      if ((i in raw.bones && !Object.hasOwn(raw.bones, i)) || inherited(raw.bones[i])) {
        problems.push({ code: 'STRUCTURE_FORM', object: `${where} bones[${i}]`, detail: 'uses inherited data; a bone with its own fields is required' });
      }
    }
    refuseIfAny(problems);
  }
  if ('spec' in raw) {
    if (raw.spec !== RIG_SPEC_VERSION) {
      throw new PartsError([{ code: 'STRUCTURE_FORM', object: `${where} spec`, detail: `is ${JSON.stringify(raw.spec)}; a skeleton file that states a spec is a rig.json, "${RIG_SPEC_VERSION}" (a config or a proposal states none)` }]);
    }
    let rig: RigcSpec;
    try {
      rig = parseRigSpec(raw, where);
    } catch (err) {
      if (err instanceof CompileError) throw new PartsError([{ code: 'STRUCTURE_RIG_SPEC', object: where, detail: `rig-c's rig spec reader refuses it: ${err.message}` }]);
      throw err;
    }
    return rigSkeleton(rig, where);
  }
  if ('key' in raw) {
    try {
      const cfg = parseConfig(raw);
      return configSkeleton(cfg, 'config', `config "${cfg.key}"`, cfg.assemble.rig_scale);
    } catch (err) {
      if (err instanceof PartsError) throw new PartsError(err.problems.map((p) => ({ ...p, object: `${where} ${p.object}` })));
      throw err;
    }
  }
  if ('bones' in raw) {
    try {
      return configSkeleton(parseProposalSections(raw), 'proposal', 'proposal', null);
    } catch (err) {
      if (err instanceof PartsError) throw new PartsError(err.problems.map((p) => ({ ...p, object: `${where} ${p.object}` })));
      throw err;
    }
  }
  throw new PartsError([
    { code: 'STRUCTURE_FORM', object: where, detail: `states none of "spec" (a rig.json), "key" (a config) or "bones" (a proposal); its keys are ${JSON.stringify(Object.keys(raw))}` },
  ]);
}

// ---------------------------------------------------------------------------
// the printout
// ---------------------------------------------------------------------------

/** Three places; a figure, not a rounding of a bar — every figure is printed and none is judged. */
function f3(v: number): string {
  return v.toFixed(3);
}

function signed(v: number): string {
  const s = v.toFixed(3);
  return s.startsWith('-') ? s : `+${s}`;
}

function figure(f: Figure, unit: string, sign = false): string {
  return 'value' in f ? `${sign ? signed(f.value) : f3(f.value)} ${unit}` : `SKIP (${f.skip})`;
}

function parentText(p: ParentVerdict): string {
  switch (p.kind) {
    case 'roots':
      return 'parent: both roots';
    case 'same':
      return p.left === p.right ? `parent same: ${p.left}` : `parent same: ${p.left} -> ${p.right}`;
    case 'inserted-right':
      return `parent ${p.left}${p.left === p.right ? '' : ` -> ${p.right}`} is the right's ancestor at depth ${p.depth}, ${p.between.join(', ')} between (in no pair)`;
    case 'inserted-left':
      return `parent ${p.right}${p.left === p.right ? '' : ` (left ${p.left})`} is the left's ancestor at depth ${p.depth}, ${p.between.join(', ')} between (in no pair)`;
    case 'different':
      return `parent DIFFERENT: left ${p.left ?? '(none: a root)'}${p.left !== null && p.mapped !== null && p.mapped !== p.left ? ` -> ${p.mapped}` : ''}, right ${p.right ?? '(none: a root)'}`;
    case 'not-mapped':
      return `parent NOT MAPPED: the left parent ${p.left} is in no pair`;
  }
}

function rowLine(r: PairRow): string {
  const name = r.left === r.right ? r.left : `${r.left} -> ${r.right}`;
  const cells = [`origin ${figure(r.origin, 'px')}`, parentText(r.parent)];
  const tipSkip = 'skip' in r.tip && 'skip' in r.direction && 'skip' in r.length.difference && r.length.left === null && r.length.right === null;
  if (tipSkip && 'skip' in r.tip) cells.push(`tip, length, direction SKIP (${r.tip.skip})`);
  else {
    cells.push(`tip ${figure(r.tip, 'px')}`);
    const ll = r.length.left === null ? '-' : f3(r.length.left);
    const rl = r.length.right === null ? '-' : f3(r.length.right);
    cells.push(`length ${ll} -> ${rl}, difference ${figure(r.length.difference, 'px', true)}`);
    cells.push(`direction ${figure(r.direction, 'deg', true)}`);
  }
  return `  ${name}: ${cells.join(' · ')}`;
}

function summary(label: string, rows: PairRow[], pick: (r: PairRow) => Figure, unit: string, abs: boolean): string {
  let n = 0;
  let skip = 0;
  let max = -1;
  let at = '';
  for (const r of rows) {
    const f = pick(r);
    if ('skip' in f) {
      skip++;
      continue;
    }
    n++;
    const v = abs ? Math.abs(f.value) : f.value;
    if (v > max) {
      max = v;
      at = r.left === r.right ? r.left : `${r.left} -> ${r.right}`;
    }
  }
  return `  ${label}: ${n} measured${n > 0 ? `, max ${abs ? '|difference| ' : ''}${f3(max)} ${unit} (${at})` : ''}, ${skip} SKIP`;
}

function roleLine(side: 'left' | 'right', s: Skeleton): string[] {
  const c = roleCounts(s);
  const out = [`  roles, ${side} (${s.label}): ${BONE_ROLES.map((r) => `${c[r]} ${r}`).join(', ')}`];
  for (const [n, r] of s.roles) if (r.role === 'unclassified') out.push(`    unclassified ${n}: ${r.why}`);
  return out;
}

/** The comparison as printed lines; the CLI adds the FAIL lines for missing required bones. */
export function structureLines(c: StructureComparison): string[] {
  const out: string[] = [];
  out.push(`  left: ${c.left.label}, ${c.left.bones.length} bone(s); ${c.left.frame.rule}`);
  out.push(`  right: ${c.right.label}, ${c.right.bones.length} bone(s); ${c.right.frame.rule}`);
  out.push(`  frames: ${c.relation.why}${c.relation.kind === 'none' ? '; origin, tip, the length difference and direction say SKIP, and parents, required bones and roles still run' : ''}`);
  out.push(c.pairing === 'name' ? `  pairing: by equal name, ${c.rows.length} pair(s); nothing pairs by resemblance` : `  pairing: by the map's pairs only, ${c.rows.length} pair(s); a bone in no pair is listed below`);
  for (const r of c.rows) out.push(rowLine(r));
  out.push(summary('origin', c.rows, (r) => r.origin, 'px', false));
  const k = (kind: ParentVerdict['kind']): number => c.rows.filter((r) => r.parent.kind === kind).length;
  out.push(
    `  parent: ${k('same')} same, ${k('inserted-right') + k('inserted-left')} with a bone between (in no pair), ${k('different')} DIFFERENT, ${k('not-mapped')} NOT MAPPED, ${k('roots')} both roots`,
  );
  out.push(summary('tip', c.rows, (r) => r.tip, 'px', false));
  out.push(summary('length', c.rows, (r) => r.length.difference, 'px', true));
  out.push(summary('direction', c.rows, (r) => r.direction, 'deg', true));
  out.push(`  unmapped on the left (${c.unmappedLeft.length}): ${c.unmappedLeft.join(', ') || '-'}`);
  out.push(`  unmapped on the right (${c.unmappedRight.length}): ${c.unmappedRight.join(', ') || '-'}`);
  out.push(
    c.required.length === 0
      ? '  required: none named (a map\'s "required" lists them)'
      : c.missing.length === 0
        ? `  required: ${c.required.length} named, every one present on both sides through the pairing`
        : `  required: ${c.required.length} named, ${c.missing.length} missing (FAIL lines below)`,
  );
  out.push(...roleLine('left', c.left), ...roleLine('right', c.right));
  const lc = roleCounts(c.left);
  const rc = roleCounts(c.right);
  const differ = lc.control !== rc.control || lc.target !== rc.target;
  out.push(`  controls: left ${lc.control}, right ${rc.control}; targets: left ${lc.target}, right ${rc.target} — ${differ ? 'the counts differ; reported, not failed' : 'the counts agree'}`);
  return out;
}

/** The FAIL problems of a comparison: one per required bone missing. */
export function requiredProblems(c: StructureComparison, mapWhere: string): Problem[] {
  return c.missing.map((m) => ({ code: 'STRUCTURE_REQUIRED_PRESENT', object: `bone "${m.bone}"`, detail: `is required by ${mapWhere}, and ${m.why}; it must be present on both sides through the pairing` }));
}

// ---------------------------------------------------------------------------
// the files
// ---------------------------------------------------------------------------

function readJson(path: string, problems: Problem[]): unknown {
  if (!existsSync(path)) {
    problems.push({ code: 'STRUCTURE_FILE_PRESENT', object: path, detail: 'no such file' });
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    problems.push({ code: 'STRUCTURE_FILE_IS_JSON', object: path, detail: `does not parse as JSON: ${(err as Error).message}` });
    return undefined;
  }
}

/**
 * Read the two skeletons and the map, collecting every problem across the
 * three files, and compare. Throws one `PartsError` naming them all.
 */
export function loadComparison(leftPath: string, rightPath: string, mapPath: string | null): StructureComparison {
  const problems: Problem[] = [];
  const side = (path: string): Skeleton | null => {
    const before = problems.length;
    const raw = readJson(path, problems);
    if (problems.length > before) return null;
    try {
      return readSkeleton(raw, path);
    } catch (err) {
      if (err instanceof PartsError) {
        problems.push(...err.problems);
        return null;
      }
      throw err;
    }
  };
  const left = side(leftPath);
  const right = side(rightPath);
  let map: BoneMap | null = null;
  if (mapPath !== null) {
    const before = problems.length;
    const raw = readJson(mapPath, problems);
    if (problems.length === before) {
      try {
        map = parseBoneMap(raw, mapPath, left, right);
      } catch (err) {
        if (err instanceof PartsError) problems.push(...err.problems);
        else throw err;
      }
    }
  }
  refuseIfAny(problems);
  return compareStructure(left as Skeleton, right as Skeleton, map);
}
