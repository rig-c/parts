import { RIG_BONE_INHERIT } from '@rig-c/core/rig';
import { ROOT_BONE } from './config-model.ts';
import { type Check, type Json, eachDeclared, isPlainObject, show } from './config-check.ts';

/** Field lists live at the loader so the stability check can read them. */
type BonesReaders = Record<'chain' | 'bone',
  (path: string, value: Json) => Record<string, Json> | null>;

/** Returns every bone name (root and chain links included), each chain's link count, and each declared bone's parent as written. */
export function validateBones(c: Check, v: Json, read: BonesReaders): { bones: Set<string>; chains: Map<string, number>; parents: Map<string, string> } {
  const bones = new Set<string>([ROOT_BONE]);
  const chains = new Map<string, number>();
  const parents = new Map<string, string>();
  if (!c.array('config.bones', v, true)) return { bones, chains, parents };
  // Not `declare`: Bun strips `declare(...)` as a TypeScript ambient declaration
  // while tsc accepts it as a call, so the call vanished at run time with both
  // gates green. Measured, not assumed — the selftest has a control for it.
  const addBone = (name: string, at: string): void => {
    if (name === ROOT_BONE) c.fail('CONFIG_BONE_UNIQUE', at, `declares "${ROOT_BONE}", which every rig already has`);
    else if (bones.has(name)) c.fail('CONFIG_BONE_UNIQUE', at, `declares the bone "${name}" a second time`);
    bones.add(name);
  };
  eachDeclared(c, 'config.bones', v, (entry, i) => {
    const at = `config.bones[${i}]`;
    const isChain = typeof entry === 'object' && entry !== null && 'chain' in entry;
    if (isChain) {
      const b = read.chain(at, entry);
      if (b === null) return;
      if ('parent' in b && c.string(`${at}.parent`, b.parent) && !bones.has(b.parent)) {
        c.fail('CONFIG_NAME_RESOLVES', `${at}.parent`, `names "${b.parent}", which is not "${ROOT_BONE}" or a bone declared above it; parents come first`);
      }
      if ('tip' in b) c.point(`${at}.tip`, b.tip);
      if (!c.string(`${at}.chain`, b.chain)) return;
      const name = b.chain;
      if (chains.has(name)) c.fail('CONFIG_BONE_UNIQUE', `${at}.chain`, `declares the chain "${name}" a second time`);
      if ('points' in b && c.array(`${at}.points`, b.points, true)) {
        const points = b.points as Json[];
        eachDeclared(c, `${at}.points`, points, (pt, k) => c.point(`${at}.points[${k}]`, pt));
        points.forEach((_, k) => addBone(`${name}${k}`, `${at} link ${k}`));
        points.forEach((_, k) => {
          if (k > 0) parents.set(`${name}${k}`, `${name}${k - 1}`);
          else if (typeof b.parent === 'string' && !parents.has(`${name}0`)) parents.set(`${name}0`, b.parent);
        });
        chains.set(name, points.length);
        if ('link_inherit' in b) {
          const path = `${at}.link_inherit`;
          const links = points.map((_, k) => `${name}${k}`);
          if (!isPlainObject(b.link_inherit)) {
            c.fail('CONFIG_FIELD_TYPE', path, `is ${show(b.link_inherit)}; an object mapping this chain's expanded link names to rig-c inherit modes is required`);
          } else {
            for (const [link, mode] of Object.entries(b.link_inherit)) {
              const field = `${path}.${link}`;
              if (!links.includes(link)) c.fail('CONFIG_NAME_RESOLVES', field, `names "${link}", which is not a link of chain "${name}"; its declared links are ${links.map((n) => `"${n}"`).join(', ')}`);
              if (c.string(field, mode) && !(RIG_BONE_INHERIT as readonly string[]).includes(mode)) {
                c.fail('CONFIG_BONE_INHERIT', field, `is ${show(mode)}; one of rig-c's inherit modes, spelled as its table spells them, is required — ${RIG_BONE_INHERIT.join(', ')} (rig-c's RigBone.inherit; nothing here folds a case or maps a name)`);
              }
            }
          }
        }
      }
      return;
    }
    const b = read.bone(at, entry);
    if (b === null) return;
    // Issue #348: rig-c's own mode names, as its table spells them; nothing is folded, mapped or defaulted.
    if ('inherit' in b && c.string(`${at}.inherit`, b.inherit) && !(RIG_BONE_INHERIT as readonly string[]).includes(b.inherit)) {
      c.fail(
        'CONFIG_BONE_INHERIT',
        `${at}.inherit`,
        `is ${show(b.inherit)}; one of rig-c's inherit modes, spelled as its table spells them, is required — ${RIG_BONE_INHERIT.join(', ')} (rig-c's RigBone.inherit; nothing here folds a case or maps a name)`,
      );
    }
    if ('parent' in b && c.string(`${at}.parent`, b.parent) && !bones.has(b.parent)) {
      c.fail('CONFIG_NAME_RESOLVES', `${at}.parent`, `names "${b.parent}", which is not "${ROOT_BONE}" or a bone declared above it; parents come first`);
    }
    if ('at' in b) c.point(`${at}.at`, b.at);
    if ('tip' in b) c.point(`${at}.tip`, b.tip);
    if ('name' in b && c.string(`${at}.name`, b.name)) {
      addBone(b.name, `${at}.name`);
      if (typeof b.parent === 'string' && !parents.has(b.name)) parents.set(b.name, b.parent);
    }
  });
  return { bones, chains, parents };
}
