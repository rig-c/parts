import { type ConfigConstraint, CONSTRAINT_FOLLOWS, contourRegionsOf, explicitWeightRows, parseConfig, parseProposalSections, regionBone, ROOT_BONE, type SkeletonSections, weightsABone } from './config.ts';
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
import { parseRigSpec, RIG_SPEC_VERSION, type RigSpec as RigcSpec, splitRigSkin } from '@rig-c/core/rig';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import {
  type BoneMap, type RoleOf, type Skeleton, type StructureComparison, compareStructure, parseBoneMap,
} from './structure-comparison.ts';
import { checkRigDeclarations, configSkeleton, rigSkeleton } from './structure-skeleton.ts';

export { structureLines, requiredProblems } from './structure-report.ts';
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
 * proposal can also carry the constraints emitted by the cloth recipe.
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
 * The roles of a rig spec's bones. Resolve the constraint targets, slots
 * and weights used by role inference. Refuse missing names and self-parent
 * references under `STRUCTURE_NAME_RESOLVES`.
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
  for (const b of rig.bones) {
    if (b.parent === b.name) {
      problems.push({ code: 'STRUCTURE_NAME_RESOLVES', object: `${where} bone "${b.name}".parent`, detail: `names itself "${b.name}"; a parent must be declared before its child` });
    }
  }
  const slotBone = new Map<string, string>();
  for (const s of rig.slots) {
    resolve(s.bone, `slot "${s.name}".bone`);
    slotBone.set(s.name, s.bone);
  }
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
    checkRigDeclarations(raw, where);
    let rig: RigcSpec;
    try {
      rig = parseRigSpec(raw, where);
    } catch (err) {
      if (err instanceof CompileError) throw new PartsError([{ code: 'STRUCTURE_RIG_SPEC', object: where, detail: `rig-c's rig spec reader refuses it: ${err.message}` }]);
      throw err;
    }
    return rigSkeleton(rig, where, rigRoles(rig, where));
  }
  if ('key' in raw) {
    try {
      const cfg = parseConfig(raw);
      return configSkeleton(cfg, 'config', `config "${cfg.key}"`, cfg.assemble.rig_scale, configRoles(cfg));
    } catch (err) {
      if (err instanceof PartsError) throw new PartsError(err.problems.map((p) => ({ ...p, object: `${where} ${p.object}` })));
      throw err;
    }
  }
  if ('bones' in raw) {
    try {
      const proposal = parseProposalSections(raw);
      return configSkeleton(proposal, 'proposal', 'proposal', null, configRoles(proposal));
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
