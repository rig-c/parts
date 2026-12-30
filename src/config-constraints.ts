import { RIG_SKIN_CONSTRAINT_KEYS, type RigConstraint, type RigSkinConstraintKey, type RigStop } from '@rig-c/core/rig';
import { isRecordKey, type Json, type Check, show } from './config-check.ts';
import { type ConfigConstraint, type ConfigStop, ROOT_BONE } from './config-model.ts';

/** The fields of one constraint kind, as rig-c's interface for that kind declares them. */
type ConstraintField<K extends RigSkinConstraintKey> = Exclude<keyof Extract<RigConstraint, { type: K }>, number | symbol>;

/**
 * 🔒 The bone-bearing fields of each of rig-c's five constraint kinds,
 * and whether each holds one bone name or a list of them — the one table this
 * package keeps of rigc's constraint shapes, and only of the fields that name
 * a bone. Read off `buildRigConstraint` in rig-c 2.10.1
 * (`src/compile.ts`), where each is resolved with its `needBone` (the ik's
 * `bones` and `target`, the transform's `bones` and `source`, the path's
 * `bones`, the physics constraint's `bone`, the slider's optional `bone`); a
 * path's `slot` names a slot and a slider's `animation` an animation, which
 * rigc resolves. rigc exports no such table. Each field name is typed
 * against rigc's own interface for its kind, so a rigc release that renames
 * one breaks the typecheck by name, and the selftest holds every name to
 * rigc's `RIG_KEYS` at run time (`CF66`).
 */
export const CONSTRAINT_BONE_FIELDS: { readonly [K in RigSkinConstraintKey]: ReadonlyArray<readonly [ConstraintField<K>, 'one' | 'list']> } = {
  ik: [['bones', 'list'], ['target', 'one']],
  transform: [['bones', 'list'], ['source', 'one']],
  path: [['bones', 'list']],
  physics: [['bone', 'one']],
  slider: [['bone', 'one']],
};

/**
 * The bone a constraint follows, by kind — an ik's `target`, a transform's
 * `source` (rigc: "4.2 called this target") — or none. It is what makes a
 * bone a `target` in `src/structure.ts`'s roles, and the bone the rig stage
 * declares `invariants.detached` for.
 */
export const CONSTRAINT_FOLLOWS: Readonly<Partial<Record<RigSkinConstraintKey, 'target' | 'source'>>> = { ik: 'target', transform: 'source' };

/** Whether a key on a vouched object is the loader's own door — a record or an annotation — that nothing reads. */
export function isDoorKey(key: string): boolean {
  return isRecordKey(key) || key === 'note' || key.endsWith('_note');
}

/**
 * A constraint as the rig stage hands it to rigc: every field the config
 * wrote, in the order written, but the records (`x-…`) and annotations
 * (`note`, `…_note`) the loader let ride on it — they are read by nothing,
 * and rigc refuses a key it does not read. No rigc constraint field is a
 * record or an annotation name (`CF66` holds that to rigc's `RIG_KEYS`), so
 * nothing rigc would read is left out.
 */
export function constraintForRig(c: ConfigConstraint): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(c)) if (!isDoorKey(key)) out[key] = value;
  return out;
}

/**
 * A stop as the rig stage hands it to rigc (issue #404): its fields in
 * `RigStop` order, `links` expanded from `chain` when omitted, and any records
 * (`x-…`) or annotations (`note`, `…_note`) left out.
 */
export function stopForRig(s: ConfigStop, links: readonly string[]): RigStop {
  return {
    chain: s.chain,
    links: [...links],
    against: s.against,
    at: [s.at[0], s.at[1]],
    inward: s.inward,
    outward: s.outward,
    ...(s.lower === undefined ? {} : { lower: { inward: s.lower.inward, outward: s.lower.outward } }),
  };
}

/**
 * `config.constraints` (issue #92): rig-c's own constraint shapes, read
 * for the four things this package owns and nothing else (see the module
 * comment). What each refusal is for:
 *
 * - `CONFIG_FIELD_TYPE` / `CONFIG_FIELD_PRESENT`: not a list, an entry not an
 *   object, a `type` or `name` absent, a `name` not a non-empty string, an
 *   annotation not a string, a bone field holding something that is not a
 *   name (or a list of names).
 * - `CONFIG_CONSTRAINT_TYPE_KNOWN`: a `type` rigc's union does not name.
 *   rigc refuses it too; the stage whose input is wrong is this one.
 * - `CONFIG_CONSTRAINT_NAME_UNIQUE`: two constraints of one kind under one
 *   name. rigc resolves a constraint by its kind and its name
 *   (`SkeletonData.findConstraint(name, type)`), so an ik and a transform may
 *   share a name and two iks may not — the identity rigc keeps.
 * - `CONFIG_NAME_RESOLVES`: a bone a constraint names that `bones` does not
 *   declare, naming the constraint, the field and the name, with the bones
 *   that exist.
 * - `CONFIG_CONSTRAINT_TARGET_DETACHED`: the bone an ik follows (`target`)
 *   or a transform reads (`source`) is one of the bones it drives or sits
 *   under one, so driving them moves the bone they follow. A scene target is
 *   a bone parented to `root`. The rig stage declares the same fact for rigc
 *   (`invariants.detached`, rigc's `A25`), so the gate holds the built rig to
 *   it too. rigc does not refuse this parentage undeclared: measured through
 *   rig-c 2.15.0 on the rig fixture, an ik over `hem0` following `hem1`
 *   and a transform over `hem0` reading `hem1` each gate green with nothing
 *   declared.
 *
 * Every other field — `mix`, `properties`, a path's `slot`, a slider's
 * `animation` — and every value of it is rigc's, refused at the rig stage's
 * gate in rigc's words. So is an ik's `bones` as a shape (issue #103): from
 * rig-c 2.15.0 its rig-spec parser refuses an ik over more than two
 * bones, or over a pair whose second bone is not the first's child, by name
 * (firejune/rigc#1205); this loader refused both itself while rigc's gate
 * passed them (issue #92), and no longer does.
 */
export function checkConstraints(c: Check, v: Json, bones: Set<string>, parents: Map<string, string>): void {
  const p = 'config.constraints';
  if (!c.array(p, v, false)) return;
  const kinds = RIG_SKIN_CONSTRAINT_KEYS as readonly string[];
  const declared = [...bones].join(', ');
  const seen = new Map<string, number>();
  // A bone's parents as the config writes them, nearest first.
  const above = (bone: string): string[] => {
    const out: string[] = [];
    for (let up = parents.get(bone); up !== undefined && !out.includes(up); up = parents.get(up)) out.push(up);
    return out;
  };
  (v as Json[]).forEach((entry, i) => {
    const at = `${p}[${i}]`;
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      c.fail('CONFIG_FIELD_TYPE', at, `is ${show(entry)}; a constraint object in rig-c's rig-spec shape is required ({"type": …, "name": …, and that kind's fields})`);
      return;
    }
    const o = entry as Record<string, Json>;
    for (const key of Object.keys(o)) {
      if (!isRecordKey(key) && (key === 'note' || key.endsWith('_note')) && typeof o[key] !== 'string') {
        c.fail('CONFIG_FIELD_TYPE', `${at}.${key}`, `is ${show(o[key])}; an annotation is a string — a structured record goes under a key beginning "x-" (any JSON, read by nothing)`);
      }
    }
    let kind: RigSkinConstraintKey | null = null;
    if (!('type' in o)) c.fail('CONFIG_FIELD_PRESENT', `${at}.type`, `is absent and required; one of ${kinds.join(', ')}`);
    else if (typeof o.type !== 'string' || !kinds.includes(o.type)) {
      c.fail('CONFIG_CONSTRAINT_TYPE_KNOWN', `${at}.type`, `is ${show(o.type)}; one of ${kinds.join(', ')} is required — rig-c's rig-spec constraint kinds, spelled as rigc spells them`);
    } else kind = o.type as RigSkinConstraintKey;
    if (!('name' in o)) c.fail('CONFIG_FIELD_PRESENT', `${at}.name`, 'is absent and required; a constraint is found by its kind and its name');
    else if (c.string(`${at}.name`, o.name) && kind !== null) {
      const id = `${kind} ${o.name}`;
      const first = seen.get(id);
      if (first !== undefined) {
        c.fail(
          'CONFIG_CONSTRAINT_NAME_UNIQUE',
          `${at}.name`,
          `names the ${kind} constraint "${o.name}" again (first at constraints[${first}]); a constraint is found by its kind and its name, so two of one kind may not share one (an ik and a transform may: rig-c's identity of a constraint)`,
        );
      } else seen.set(id, i);
    }
    if (kind === null) return;
    const label = typeof o.name === 'string' && o.name !== '' ? `${kind} constraint "${o.name}"` : `the ${kind} constraint`;
    // The bone names, field by field, resolved against the declared bones.
    const named = new Map<string, string[]>();
    for (const [field, arity] of CONSTRAINT_BONE_FIELDS[kind]) {
      if (!(field in o)) continue;
      const value = o[field];
      const fat = `${at}.${field}`;
      if (arity === 'one') {
        if (typeof value !== 'string') {
          c.fail('CONFIG_FIELD_TYPE', fat, `is ${show(value)}; ${label} names a bone here, and a bone name is required`);
        } else if (!bones.has(value)) {
          c.fail('CONFIG_NAME_RESOLVES', fat, `names "${value}", which config.bones does not declare (${label}); the bones that exist: ${declared}`);
        } else named.set(field, [value]);
        continue;
      }
      if (!Array.isArray(value) || !value.every((n) => typeof n === 'string')) {
        c.fail('CONFIG_FIELD_TYPE', fat, `is ${show(value)}; ${label} names bones here, and a list of bone names is required`);
        continue;
      }
      const list = value as string[];
      list.forEach((n, k) => {
        if (!bones.has(n)) c.fail('CONFIG_NAME_RESOLVES', `${fat}[${k}]`, `names "${n}", which config.bones does not declare (${label}); the bones that exist: ${declared}`);
      });
      if (list.every((n) => bones.has(n))) named.set(field, list);
    }
    const driven = named.get('bones');
    const follows = CONSTRAINT_FOLLOWS[kind];
    const target = follows === undefined ? undefined : named.get(follows)?.[0];
    if (follows !== undefined && target !== undefined && driven !== undefined) {
      const line = [target, ...above(target)];
      const hit = driven.find((b) => line.includes(b));
      if (hit !== undefined) {
        const where = hit === target ? `is "${target}", which ${label} also drives` : `is "${target}", which sits under "${hit}" (${line.slice(0, line.indexOf(hit) + 1).join(' < ')}), a bone ${label} drives`;
        c.fail(
          'CONFIG_CONSTRAINT_TARGET_DETACHED',
          `${at}.${follows}`,
          `${where}; the bone a constraint follows must not move with the bones it drives, or driving them moves what they follow — a scene target is a bone parented to "${ROOT_BONE}"`,
        );
      }
    }
  });
}
