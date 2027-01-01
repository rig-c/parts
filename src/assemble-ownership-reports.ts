import type { ExcludedCount } from './assemble-ownership-exclusions.ts';
import { ISLAND_FLOOR_SHARE, type IslandCount } from './assemble-ownership-islands.ts';
import { OVERLAP_BAND_PX, type SplitCount } from './assemble-ownership-overlap.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { pyRound } from './round.ts';

/** Only actual cap reassignments are reported; source-art split counts remain their own stage's. */
export function capOwnershipLines(set: string, counts: readonly SplitCount[]): string[] {
  return counts.filter((c) => c.given.some((g) => g.px > 0)).map((c) =>
    `  LINT set "${set}" ${c.part}: source-transparent cap assigned by target source segments at the set's bones: kept ${c.kept} px, ${c.given.map((g) => `gave ${g.px} px to ${g.limb}`).join(', ')}; overlap band ${OVERLAP_BAND_PX} px, ${c.bandKept} kept and ${c.bandGiven} given by draw order`);
}

/**
 * One `LINT` line per {@link SplitCount} (issue #609), in `config.limbs` order: the part's pixels kept and given to each
 * other limb, each with its share of the part's pixels before the split (3 places), and the overlap band's pixels and
 * which way they went.
 */
export function splitLines(set: string, counts: readonly SplitCount[]): string[] {
  return counts.map((c) => {
    const all = c.kept + c.given.reduce((s, g) => s + g.px, 0);
    const share = (n: number): string => (all === 0 ? '0' : String(pyRound(n / all, 3)));
    const gave = c.given.map((g) => `gave ${g.px} px (${share(g.px)}) to ${g.limb}`).join(', ');
    return `  LINT set "${set}" ${c.part}: ${c.of} holds ${c.limb} and ${c.given.map((g) => g.limb).join(', ')} in one island (8-connected, alpha above ${OPAQUE_ALPHA_ABOVE}), split by the nearest segment line at the set's bones: kept ${c.kept} px (${share(c.kept)}), ${gave}; ${c.bandKept + c.bandGiven} px in the overlap band (nearer one line than the other by ${OVERLAP_BAND_PX} px or less) went to the limb drawn in front, ${c.bandKept} kept and ${c.bandGiven} given`;
  });
}

/**
 * One `LINT` line per {@link IslandCount} (issue #588), in `config.limbs` order. Issue #608: the specks under the floor
 * are named when there are any, a joint taken to the nearest island carries its distance and its cap's radius, and
 * the islands dropped are the ones the part lost a pixel from — `dropped none` when it lost none, never `dropped 1 (0 px)`.
 */
export function islandLines(set: string, counts: readonly IslandCount[]): string[] {
  return counts.map((c) => {
    const specks =
      c.specks === 0
        ? ''
        : `, and ${c.specks} speck${c.specks === 1 ? '' : 's'} under ${pyRound(ISLAND_FLOOR_SHARE * 100, 3)} % of the largest (${c.floor} px), each with the island nearest it${c.dust === 0 ? '' : ` (${c.dust} equally near two, with none)`}`;
    const joints = c.joints.map((j) => `${j.bone} [${j.at.join(', ')}]${j.off === undefined ? '' : ` (${j.off.distance} px off it, within its cap's radius ${j.off.margin})`}`).join(' and ');
    const dropped = c.droppedIslands === 0 ? 'dropped none' : `dropped ${c.droppedIslands} (${c.dropped} px)`;
    return `  LINT set "${set}" ${c.part}: ${c.of} holds ${c.islands} islands (8-connected, alpha above ${OPAQUE_ALPHA_ABOVE})${specks}, kept the one under ${joints} (${c.kept} px), ${dropped}`;
  });
}

/** One `LINT` line per {@link ExcludedCount} that took a pixel (issue #587); none for a count of 0. */
export function excludedLines(set: string, counts: readonly ExcludedCount[]): string[] {
  return counts.filter((c) => c.px > 0).map((c) => `  LINT set "${set}" ${c.part}: ${c.px} px under ${c.under} excluded`);
}
