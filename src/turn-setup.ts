import type { RigInvariants } from '@rig-c/core/rig';

export interface Depth25DTurnRig {
  bones: Array<{ name: string; parent?: string; x: number; y: number; rotation?: number; length?: number; inherit?: string }>;
  slots: Array<{ name: string; bone: string; attachment: string | null }>;
  constraints?: Array<Record<string, unknown>>;
  stops?: ReadonlyArray<{ links: readonly string[] }>;
  invariants?: Pick<RigInvariants, 'deformSliderCombinations'>;
}

/** Stop draw bones share their link's setup frame; Core emits them later. */
export function surfaceSetupGraph(rig: Pick<Depth25DTurnRig, 'bones' | 'stops'>) {
  const aliases = new Map<string, string>();
  for (const stop of rig.stops ?? []) for (const link of stop.links) aliases.set(`${link}_d`, link);
  const resolve = (name: string): string => aliases.get(name) ?? name;
  // Like flattenRig: resolve parents as well as weights, without changing the rig.
  const bones = rig.bones.map(b => b.parent === undefined ? b : { ...b, parent: resolve(b.parent) });
  return { bones, resolve };
}
