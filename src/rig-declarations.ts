import { Check } from './config-check.ts';
import { checkConstraints } from './config-constraints.ts';
import type { CharacterConfig } from './config.ts';
import { refuseIfAny } from './errors.ts';
import type { PartsFile } from './parts.ts';
import type { Bone } from './rig-frames.ts';

/** Direct callers can change parsed declarations before rigging. Check the
 * fields consumed by name or copied verbatim before resolution loses them. */
export function checkRigDeclarations(cfg: CharacterConfig, parts: PartsFile): void {
  const c = new Check();
  cfg.bones.forEach((bone, i) => {
    if ('chain' in bone) c.string(`config.bones[${i}].chain`, bone.chain);
    else c.string(`config.bones[${i}].name`, bone.name);
  });
  for (const { name } of parts.parts) {
    for (const field of ['regions', 'meshes'] as const) {
      if (name in cfg[field] && !Object.hasOwn(cfg[field], name)) {
        c.fail('RIG_PART_ATTACHED', `part "${name}"`, `config.${field}.${name} is inherited; declare the attachment on the object itself`);
      }
    }
  }
  for (const [part, mesh] of Object.entries(cfg.meshes)) {
    if (!('explicit' in mesh)) continue;
    const { explicit } = mesh;
    (explicit.islands ?? [explicit]).forEach(({ weights, uvs }, i) => {
      const island = explicit.islands === undefined ? '' : `.islands[${i}]`;
      const at = `config.meshes.${part}.explicit${island}.weights`;
      if (!c.array(at, weights, true)) return;
      if (uvs && weights.length !== uvs.length / 2) {
        c.fail('CONFIG_EXPLICIT_SHAPE', at, `has ${weights.length} rows for ${uvs.length / 2} vertices; one row per vertex is required`);
      }
      weights.forEach((row, j) => {
        if (!c.array(`${at}[${j}]`, row, true)) return;
        row.forEach((w, k) => {
          const entry = `${at}[${j}][${k}]`;
          const value = c.object(entry, w, ['bone', 'x', 'y', 'weight'], []);
          if (!value) return;
          c.string(`${entry}.bone`, value.bone);
          for (const key of ['x', 'y', 'weight']) c.number(`${entry}.${key}`, value[key]);
        });
      });
    });
  }
  refuseIfAny(c.problems);
}

/** Use the resolved chain links before control and turn bones are added. */
export function checkRigConstraints(cfg: CharacterConfig, bones: ReadonlyMap<string, Bone>): void {
  if (cfg.constraints === undefined) return;
  const c = new Check();
  const parents = new Map<string, string>();
  for (const [name, bone] of bones) if (bone.parent !== null) parents.set(name, bone.parent);
  checkConstraints(c, cfg.constraints, new Set(bones.keys()), parents);
  refuseIfAny(c.problems);
}
