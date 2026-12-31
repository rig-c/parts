/** The chain links and comparison-only animations for a draft's bend set. */
import type { CharacterConfig, Segment } from './config.ts';

/** The bend set's turn per link, degrees: the fallback Stage C stated, a physics constraint's reach not being derivable from it. */
export const BEND_DEGREES = 15;

/** The chain links a mesh's segments name — every link of a named chain, a named link, the bone of an explicit segment that is a link — in config order. */
export function bendLinks(cfg: Pick<CharacterConfig, 'bones'>, segments: readonly Segment[]): string[] {
  const chains = new Map<string, string[]>();
  for (const b of cfg.bones) if ('chain' in b) chains.set(b.chain, b.points.map((_p, k) => `${b.chain}${k}`));
  const links = new Set([...chains.values()].flat());
  const out: string[] = [];
  const add = (n: string): void => {
    if (!out.includes(n)) out.push(n);
  };
  for (const s of segments) {
    const name = typeof s === 'string' ? s : s[0];
    if (typeof s === 'string' && chains.has(s)) for (const l of chains.get(s) as string[]) add(l);
    else if (links.has(name)) add(name);
  }
  return out;
}

/** The two animations one part's bend set is walked as. */
export function bendAnimationNames(part: string): [string, string] {
  return [`mesh-draft ${part} +${BEND_DEGREES}`, `mesh-draft ${part} -${BEND_DEGREES}`];
}

/** What every bend animation says of itself in the comparison builds' `motion.json`. */
export const BEND_NOTE = `rig-parts mesh-draft: the bend set — every chain link the part's segments name turned by the stated degrees about its joint, walked at time 0 by the gate's comparison only; never written`;

/** Each part's two bend animations: one key at time 0 on every link, `rotate` by +θ or −θ, duration 0. */
export function bendAnimations(sets: ReadonlyArray<{ part: string; links: readonly string[] }>): Record<string, { duration: number; note: string; tracks: Array<{ bone: string; property: string; keys: Array<{ t: number; v: number[] }> }> }> {
  const out: ReturnType<typeof bendAnimations> = {};
  for (const s of sets) {
    if (s.links.length === 0) continue;
    const [plus, minus] = bendAnimationNames(s.part);
    for (const [name, v] of [[plus, BEND_DEGREES], [minus, -BEND_DEGREES]] as const) {
      out[name] = { duration: 0, note: BEND_NOTE, tracks: s.links.map((bone) => ({ bone, property: 'rotate', keys: [{ t: 0, v: [v] }] })) };
    }
  }
  return out;
}
