import { depthMapFail as fail } from './depthmaps.ts';
import { PartsError, type Problem } from './errors.ts';
import { object, type DepthRecipe, type Obj } from './depthworkflow-recipe.ts';

export function applyDepthGroups(raw: Obj, recipe: DepthRecipe, selection: string[] | undefined, applied: (group: string) => boolean): Obj {
  const turn = object(raw.turn, 'config.turn');
  // A group left out must not turn: the rig builds a group's turn from its config block, not from its sheets.
  // An applied body group still requires config.turn.body; every such problem is refused at once.
  const turnProblems: Problem[] = [];
  for (const name of Object.keys(recipe.groups)) {
    if (applied(name)) {
      if (name !== 'head' && (turn.body === null || typeof turn.body !== 'object' || Array.isArray(turn.body))) turnProblems.push({ code: 'DEPTH_RECIPE', object: 'config.turn.body', detail: 'requires an object with the documented fields' });
      continue;
    }
    for (const field of name === 'head' ? ['roles', 'depths'] : ['body']) if (turn[field] !== undefined) turnProblems.push({ code: 'DEPTH_GROUP_LEFT_OUT', object: `config.turn.${field}`, detail: `declares the ${name} turn, and depth-apply --groups ${(selection as string[]).join(',')} leaves the recipe's ${name} group out; required no config.turn.${field} in the rig config when the ${name} group is left out, or ${name} named in --groups` });
  }
  if (turnProblems.length) throw new PartsError(turnProblems);
  for (const [name, group] of Object.entries(recipe.groups)) {
    if (!applied(name)) continue;
    const target = name === 'head' ? turn : object(turn.body, 'config.turn.body'); target.pivot = group.pivot;
    if (group.unitDepths !== undefined) target.unitDepths = group.unitDepths;
  }
  return turn;
}

export function requireCompatibleSheets(turn: Obj, recipe: DepthRecipe, applied: (group: string) => boolean, recs: Obj[]): void {
  // A replacement must share near/zScale with every retained part in its actual group.
  for (const [name, g] of Object.entries(recipe.groups)) {
    if (!applied(name)) continue;
    const target = name === 'head' ? turn : object(turn.body, 'config.turn.body'), roles = object(target.roles, `config.turn.${name}.roles`);
    for (const rec of recs) if (Object.hasOwn(roles, String(rec.name)) && rec.depth !== undefined) {
      const d = rec.depth as Obj;
      if (d.near !== g.near || d.zScale !== g.zScale) fail('DEPTH_GROUP_BINDING', String(rec.name), `retained ${name} sheet near=${String(d.near)}, zScale=${String(d.zScale)}; declared group requires ${g.near}, ${g.zScale}; replace or explicitly clear that sheet`);
    }
  }
}
