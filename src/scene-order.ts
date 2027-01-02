/**
 * Draw-order resolution for `composeScene`: expands character ids and
 * validates that every character slot and named plate is drawn exactly once.
 */
import { type CharacterBuild } from './scene-character.ts';
import { type NamedScenePlate, PREFIX_SEP, prefixed, show } from './scene-input.ts';

export interface ResolveSceneOrderInput {
  order: readonly string[];
  ids: readonly string[];
  ready: readonly CharacterBuild[];
  layers: readonly NamedScenePlate[];
  layerNames: ReadonlySet<string>;
  refusedLayerNames: ReadonlySet<string>;
  generatedBones: ReadonlySet<string>;
  fail: (code: string, object: string, detail: string) => void;
}

export interface SceneOrderResult {
  slotsOf: Map<string, string[]>;
  drawn: string[];
}

export function resolveSceneOrder(input: ResolveSceneOrderInput): SceneOrderResult {
  const { order, ids, ready, layers, layerNames, refusedLayerNames, generatedBones, fail } = input;
  const slotsOf = new Map(ready.map((b) => [b.id, b.rig.slots.map((s) => s.name)]));
  const explicit = new Map<string, number>();
  const idAt = new Map<string, number>();
  const layerAt = new Map<string, number>();
  order.forEach((e, i) => {
    const at = `scene.order[${i}]`;
    const isCharOrSlot = ids.includes(e) || (e.includes(PREFIX_SEP) && ids.includes(e.slice(0, e.indexOf(PREFIX_SEP))));
    if (layerNames.has(e) && !(refusedLayerNames.has(e) && isCharOrSlot)) {
      const first = layerAt.get(e);
      if (first !== undefined) fail('SCENE_ORDER_ONCE', at, `names the plate ${show(e)} again (first at scene.order[${first}]); every plate slot is drawn exactly once`);
      else layerAt.set(e, i);
      return;
    }
    const cut = e.indexOf(PREFIX_SEP);
    if (cut < 0) {
      if (!ids.includes(e)) {
        fail('SCENE_ORDER_RESOLVES', at, `is "${e}", which names no character; the ids are ${ids.map((x) => `"${x}"`).join(', ')}, and a slot is written "<id>${PREFIX_SEP}<slot>"`);
        return;
      }
      const first = idAt.get(e);
      if (first !== undefined) fail('SCENE_ORDER_ONCE', at, `names the character "${e}" again (first at scene.order[${first}]); its slots would be drawn twice — each slot is drawn exactly once`);
      else idAt.set(e, i);
      return;
    }
    const id = e.slice(0, cut);
    const slot = e.slice(cut + 1);
    if (!ids.includes(id)) {
      fail('SCENE_ORDER_RESOLVES', at, `is "${e}", whose id "${id}" names no character; the ids are ${ids.map((x) => `"${x}"`).join(', ')}`);
      return;
    }
    const own = slotsOf.get(id);
    if (own === undefined) return;
    if (!own.includes(slot)) {
      if (layerNames.has(e) && generatedBones.has(e)) return; // The plate collision already names this entry.
      fail('SCENE_ORDER_RESOLVES', at, `is "${e}"; character "${id}" has no slot "${slot}" — its slots are ${own.map((s) => `"${s}"`).join(', ')}`);
      return;
    }
    const first = explicit.get(e);
    if (first !== undefined) fail('SCENE_ORDER_ONCE', at, `names the slot "${e}" again (first at scene.order[${first}]); each slot is drawn exactly once`);
    else explicit.set(e, i);
  });
  for (const id of ids) {
    const own = slotsOf.get(id);
    if (own === undefined || idAt.has(id)) continue;
    const missing = own.filter((s) => !explicit.has(prefixed(id, s)));
    if (missing.length > 0) {
      fail('SCENE_ORDER_COMPLETE', `scene.order (character "${id}")`, `names ${missing.length} of the ${own.length} slot(s) of "${id}" nowhere: ${missing.map((s) => `"${prefixed(id, s)}"`).join(', ')}; every slot is drawn exactly once — name "${id}" (its remaining slots, in its own order) or each slot`);
    }
  }
  for (const p of layers) {
    if (Object.hasOwn(p, 'name') && typeof p.name === 'string' && !refusedLayerNames.has(p.name) && !layerAt.has(p.name)) {
      fail('SCENE_ORDER_COMPLETE', 'scene.order', `names plate ${show(p.name)} nowhere; every plate slot is drawn exactly once`);
    }
  }
  const drawn: string[] = [];
  for (const e of order) {
    if (layerNames.has(e)) { drawn.push(e); continue; }
    if (e.includes(PREFIX_SEP)) {
      if (explicit.has(e)) drawn.push(e);
      continue;
    }
    for (const s of slotsOf.get(e) ?? []) if (!explicit.has(prefixed(e, s))) drawn.push(prefixed(e, s));
  }
  return { slotsOf, drawn };
}
