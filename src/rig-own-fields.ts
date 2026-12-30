import { CONSTRAINT_BONE_FIELDS } from './config-constraints.ts';
import type { CharacterConfig } from './config.ts';
import { type Problem, refuseIfAny } from './errors.ts';

/** Parsed JSON is dense. Direct callers can introduce holes that forEach
 * skips or fields that resolution sees but Object.entries will drop. */
export function checkOwnRigFields(cfg: CharacterConfig): void {
  const problems: Problem[] = [];
  const missing = (object: string): void => {
    problems.push({ code: 'CONFIG_FIELD_PRESENT', object, detail: 'is absent or inherited; declare the value on the object itself' });
  };
  const dense = (values: unknown, path: string): void => {
    if (!Array.isArray(values)) return;
    for (let i = 0; i < values.length; i++) if (!Object.hasOwn(values, i)) missing(`${path}[${i}]`);
  };
  dense(cfg.constraints, 'config.constraints');
  if (Array.isArray(cfg.constraints)) cfg.constraints.forEach((entry, i) => {
    if (entry === null || typeof entry !== 'object') return;
    const at = `config.constraints[${i}]`;
    for (const key of ['type', 'name']) if (key in entry && !Object.hasOwn(entry, key)) missing(`${at}.${key}`);
    if (!Object.hasOwn(CONSTRAINT_BONE_FIELDS, entry.type)) return;
    for (const [key, shape] of CONSTRAINT_BONE_FIELDS[entry.type]) {
      if (key in entry && !Object.hasOwn(entry, key)) missing(`${at}.${key}`);
      else if (shape === 'list') dense(entry[key], `${at}.${key}`);
    }
  });
  for (const [part, mesh] of Object.entries(cfg.meshes)) {
    if (!('explicit' in mesh)) continue;
    const at = `config.meshes.${part}.explicit`;
    const { islands } = mesh.explicit;
    dense(islands, `${at}.islands`);
    (islands ?? [mesh.explicit]).forEach(({ weights }, i) => {
      const path = islands === undefined ? `${at}.weights` : `${at}.islands[${i}].weights`;
      dense(weights, path);
      if (Array.isArray(weights)) weights.forEach((row, j) => dense(row, `${path}[${j}]`));
    });
  }
  refuseIfAny(problems);
}
