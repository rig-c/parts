import { Check, eachDeclared, isPlainObject, show } from './config-check.ts';
import { refuseSharedTargets } from './config-motion.ts';
import type { CharacterConfig } from './config.ts';
import { refuseIfAny } from './errors.ts';
import type { MotionSpec } from './motion.ts';
import type { PartsFile } from './parts.ts';

/** A direct caller can change a parsed config. Check the shapes before the
 * frame walk destructures points and the attachment walk tests mesh keys.
 * Leave non-finite bone numbers to the frame walk's existing diagnostic. */
export function checkDirectGeometry(cfg: CharacterConfig, parts: PartsFile): void {
  const c = new Check();
  const point = (path: string, value: unknown): void => {
    if (!Array.isArray(value) || value.length !== 2 || !Object.hasOwn(value, 0) || !Object.hasOwn(value, 1)) {
      const detail = typeof value === 'string'
        ? `is [${value[0]}, ${value[1]}]; both coordinates must be finite`
        : `is ${show(value)}; a point with two finite coordinates is required`;
      c.fail('RIG_BONE_FINITE', path, detail);
    } else if (value.some(n => Number.isFinite(n) && !Number.isFinite(Math.fround(n)))) {
      c.fail('RIG_BONE_FINITE', path, `is ${show(value)}; both coordinates must fit the runtime's finite float32 range`);
    }
  };
  if (c.array('config.bones', cfg.bones, false)) eachDeclared(c, 'config.bones', cfg.bones, (bone, i) => {
    const at = `config.bones[${i}]`;
    if (!isPlainObject(bone)) {
      c.fail('CONFIG_FIELD_TYPE', at, `is ${show(bone)}; a bone or chain object is required`);
      return;
    }
    for (const key of ['name', 'chain', 'parent', 'points', 'tip', 'at']) {
      if (key in bone && !Object.hasOwn(bone, key)) c.fail('CONFIG_FIELD_PRESENT', `${at}.${key}`, 'is inherited; declare it on the bone itself');
    }
    if ('chain' in bone) {
      if (c.array(`${at}.points`, bone.points, false)) {
        eachDeclared(c, `${at}.points`, bone.points, (p, k) => point(`${at}.points[${k}]`, p));
      }
    } else point(`${at}.at`, bone.at);
    if ('chain' in bone || bone.tip !== undefined) point(`${at}.tip`, bone.tip);
  });
  if (!isPlainObject(cfg.meshes)) c.fail('CONFIG_FIELD_TYPE', 'config.meshes', `is ${show(cfg.meshes)}; a mesh map is required`);
  else for (const [part, mesh] of Object.entries(cfg.meshes)) {
    if (!isPlainObject(mesh)) c.fail('CONFIG_FIELD_TYPE', `config.meshes.${part}`, `is ${show(mesh)}; a mesh object is required`);
  }
  for (const { name, x, y } of parts.parts) {
    if (![x, y].every(n => Number.isFinite(n) && Number.isFinite(Math.fround(n)))) {
      c.fail('PARTS_BOX_INSIDE_RIG', `part "${name}"`, `origin [${x}, ${y}] must fit the runtime's finite float32 range`);
    }
  }
  refuseIfAny(c.problems);
}

/** Check the expanded idle before control renaming. A single track and a
 * chain track can address the same link even with distinct declarations. */
export function checkIdleTargets(motion: MotionSpec): void {
  const c = new Check();
  const claims = new Map<string, string[]>();
  motion.animations.idle.tracks.forEach(({ bone, group, property }, i) => {
    const members = bone !== undefined ? [bone] : group !== undefined ? motion.groups[group] : [];
    for (const name of members) {
      const target = `${name}.${property}`;
      const by = claims.get(target) ?? [];
      by.push(`animations.idle.tracks[${i}]`);
      claims.set(target, by);
    }
  });
  refuseSharedTargets(c, claims);
  refuseIfAny(c.problems);
}
