import { rawRegionBone } from './config-binding.ts';
import { type Check, isPlainObject, type Json, show } from './config-check.ts';

/** What the loader read off `config.limbs` (issue #349): each limb part with its bone, and each part a limb takes, with the first limb taking it. */
export interface LimbNames {
  parts: Map<string, { bone: string; at: string; band?: { limb: string; upper: string } }>;
  consumed: Map<string, string>;
  chains: Map<string, { parts: string[]; bones: string[]; froms: string[] }>;
  /** Issue #664: each segment part a limb's `front.parts` names -> that limb. */
  front: Map<string, string>;
}

export function finalLayerPartNames(parts: readonly string[], cuts: readonly string[], limbs: LimbNames | null): Set<string> {
  return new Set([...parts, ...cuts].filter(name => !limbs?.consumed.has(name)).concat([...(limbs?.parts.keys() ?? [])]));
}

export function checkYieldRefused(c: Check, assemble: Record<string, Json>, outputs?: Set<string>, limbs?: LimbNames | null): void {
  const value = assemble.yield_refused;
  if (!('yield_refused' in assemble) || typeof value === 'boolean') return;
  const at = 'config.assemble.yield_refused';
  if (!Array.isArray(value)) {
    c.fail('CONFIG_FIELD_TYPE', at, `is ${show(value)}; true, false or a list of final yielding part names is required`);
    return;
  }
  if (value.length === 0) c.fail('CONFIG_FIELD_TYPE', at, 'is []; use false or omit the key to disable yield');
  const names = outputs === undefined ? undefined : new Set(outputs);
  if (names !== undefined && Array.isArray(assemble.alternates)) {
    for (const alternate of assemble.alternates.filter(isPlainObject)) {
      if (!Array.isArray(alternate.cuts)) continue;
      for (const cut of alternate.cuts.filter(isPlainObject)) if (typeof cut.into === 'string') names.add(cut.into);
    }
  }
  const seen = new Set<string>();
  for (const [i, name] of value.entries()) {
    const entry = `${at}[${i}]`;
    if (!c.string(entry, name)) continue;
    if (seen.has(name)) c.fail('CONFIG_PART_UNIQUE', entry, `names ${show(name)} again; each yielding part is named once`);
    seen.add(name);
    if (names !== undefined && !names.has(name)) {
      const limb = limbs?.consumed.get(name);
      const segments = limb === undefined ? [] : limbs?.chains.get(limb)?.parts ?? [];
      const detail = limb === undefined
        ? 'a final output part name is required (source tags and aliases are not accepted)'
        : `config.limbs.${limb} consumes it; list its final segment parts instead (${segments.map(part => show(part)).join(', ')})`;
      c.fail('CONFIG_NAME_RESOLVES', entry, `names ${show(name)}; ${detail}`);
    }
  }
}

export function explicitIslandSlotNames(baseSlots: ReadonlySet<string>, meshes: Json): string[] {
  if (!isPlainObject(meshes)) return [];
  const out: string[] = [];
  for (const [part, spec] of Object.entries(meshes)) {
    if (!baseSlots.has(part) || !isPlainObject(spec) || !isPlainObject(spec.explicit) || !Array.isArray(spec.explicit.islands)) continue;
    for (let i = 1; i < spec.explicit.islands.length; i++) {
      const isl = spec.explicit.islands[i];
      const slot = isPlainObject(isl) && typeof isl.slot === 'string' && isl.slot !== '' ? isl.slot : `${part}__island${i + 1}`;
      out.push(slot);
    }
  }
  return out;
}

/** Only false opts out; remove the key for the historical gathering rule. */
export function checkGather(c: Check, at: string, entry: Record<string, Json>): void {
  if ('gather' in entry && entry.gather !== false) c.fail('CONFIG_FIELD_TYPE', `${at}.gather`, `is ${show(entry.gather)}; false is required to keep a limb rider at its authored draw position — remove gather for normal gathering`);
}

/**
 * Every plan part — and every cut's piece, which the caller lists with them —
 * is exactly one of a mesh or a region, every patch is a region, and every
 * mesh or region is one of those parts or a patch.
 */
export function checkCoverage(c: Check, made: string[], patches: string[], meshes: Json, regions: Json, limbs: LimbNames | null = null): void {
  const m = typeof meshes === 'object' && meshes !== null ? Object.keys(meshes) : [];
  const r = typeof regions === 'object' && regions !== null ? Object.keys(regions) : [];
  // Issue #349: a part a limb takes is cut into the limb's parts and is not made itself; the limb's parts are.
  const parts = limbs === null ? made : [...made.filter((n) => !limbs.consumed.has(n)), ...limbs.parts.keys()];
  if (limbs !== null) {
    for (const name of [...m, ...r]) {
      const by = limbs.consumed.get(name);
      if (by !== undefined) {
        c.fail('CONFIG_NAME_RESOLVES', `config.${m.includes(name) ? 'meshes' : 'regions'}.${name}`, `names "${name}", which config.limbs.${by} cuts into its parts at the joints, so no part of that name is made — attach the limb's parts instead`);
      }
    }
    for (const [part, seg] of limbs.parts) {
      if (seg.band !== undefined) continue;
      const bone = isPlainObject(regions) ? rawRegionBone(regions[part]) : undefined;
      if (typeof bone === 'string' && bone !== seg.bone) {
        c.fail('CONFIG_LIMB_BONE', `config.regions.${part}`, `is "${bone}"; "${part}" is ${seg.at}, which rides "${seg.bone}" with weight 1, so config.regions.${part} "${seg.bone}" is required`);
      }
    }
  }
  for (const patch of patches) {
    if (m.includes(patch)) c.fail('CONFIG_PART_ATTACHED', `part "${patch}"`, `is an assemble.patches entry and has a meshes entry; a patch is a region — drop config.meshes.${patch} and name its bone in config.regions.${patch}`);
    else if (!r.includes(patch)) c.fail('CONFIG_PART_ATTACHED', `part "${patch}"`, `is an assemble.patches entry with no regions entry; a patch is a region, so config.regions.${patch} naming its bone is required`);
  }
  for (const part of parts) {
    const inM = m.includes(part);
    const inR = r.includes(part);
    if (limbs?.parts.get(part)?.band !== undefined) {
      if (inM || inR) c.fail('CONFIG_PART_ATTACHED', `part "${part}"`, 'is a generated hybrid band; remove its mesh/region entry — the joint supplies its two-carrier attachment');
      continue;
    }
    if (!inM && !inR) c.fail('CONFIG_PART_ATTACHED', `part "${part}"`, 'has neither a meshes entry nor a regions entry; exactly one is required');
    if (inM && inR) c.fail('CONFIG_PART_ATTACHED', `part "${part}"`, 'has both a meshes entry and a regions entry; exactly one is required');
  }
  for (const name of [...m, ...r]) {
    if (!parts.includes(name) && !patches.includes(name) && !(limbs?.consumed.has(name) ?? false)) {
      c.fail('CONFIG_NAME_RESOLVES', `config.${m.includes(name) ? 'meshes' : 'regions'}.${name}`, 'names a part that neither assemble.plan nor assemble.patches makes (nor an assemble.cuts entry, nor config.limbs)');
    }
  }
}
