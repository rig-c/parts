// Assign layer islands and cap pixels to limb segments before the stage crops their images.
import type { CapFrom } from './assemble-ownership-cap-ledger.ts';
import { keepSourceIslands, readIslands, type IslandCount } from './assemble-ownership-islands.ts';
import type { Built, LimbPart, OtherLimbs } from './assemble-ownership-model.ts';
import { assignSourceTransparentCaps, splitOneIsland, type SplitCount } from './assemble-ownership-overlap.ts';
import type { AssemblyLimb } from './assembly-reading.ts';
import type { BoneEntry } from './config.ts';
import type { Problem } from './errors.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { sourceLimbTarget, nearestTargetPart } from './limbownership.ts';
import { bonePlaces, limbPolyline, polylineDist2 } from './limbs.ts';
import { connectedComponents, newMask } from './raster/index.ts';

export {
  type CapFrom, CAP_FROM_LAYER, CAP_FROM_IMAGE, CAP_FROM_UPPER, CAP_FROM_LOWER, CAP_FROM_LOWER_KEPT, excludeCapPixel,
} from './assemble-ownership-cap-ledger.ts';
export { type ExcludedCount, type SetExclusion, setExclusions } from './assemble-ownership-exclusions.ts';
export { type IslandCount, type IslandReading, ISLAND_FLOOR_SHARE, readIslands, setIslandSources } from './assemble-ownership-islands.ts';
export type { Built, LimbPart, OtherLimbs } from './assemble-ownership-model.ts';
export { OVERLAP_BAND_PX, OVERLAP_TOO_CLOSE_SHARE, type SplitCount } from './assemble-ownership-overlap.ts';
export { capOwnershipLines, excludedLines, islandLines, splitLines } from './assemble-ownership-reports.ts';

const geometry = { bonePlaces, limbPolyline, polylineDist2, sourceLimbTarget, nearestTargetPart };

/** Keep the island under each segment's joints, or split a shared single island by the posed lines. */
export function keepJointIslands(
  sources: readonly string[],
  limbs: Readonly<Record<string, AssemblyLimb>>,
  bones: readonly BoneEntry[],
  parts: readonly LimbPart[],
  pieces: readonly Built[],
  sourceOf: (name: string) => Built | null,
  W: number,
  H: number,
  floorShare: number,
  others?: OtherLimbs,
  tips?: Record<string, [number, number]>,
  sourceGroups: ReadonlyMap<string, string> = new Map(),
): { counts: IslandCount[]; splits: SplitCount[]; problems: Problem[] } {
  const counts: IslandCount[] = [];
  const splits: SplitCount[] = [];
  const problems: Problem[] = [];
  const places = bonePlaces(bones, tips);
  for (const src of sources) {
    const b = sourceOf(src);
    if (b === null) continue;
    const m = newMask(W, H);
    for (let p = 0; p < W * H; p++) m.data[p] = b.r.data[p * 4 + 3] > OPAQUE_ALPHA_ABOVE ? 1 : 0;
    const cc = connectedComponents(m, 8);
    const reading = readIslands(cc, W, H, floorShare);
    const n = reading.candidates.length;
    if (n < 2) {
      // Issue #609: one island may hold both limbs, overlapping; the island rule cannot part them, the segment lines can.
      if (n === 1 && others !== undefined) splitOneIsland(geometry, src, b, limbs, places, parts, pieces, others, W, H, splits, problems, sourceGroups);
      continue;
    }
    keepSourceIslands(src, cc, reading, W, H, floorShare, limbs, places, parts, pieces, counts, problems);
  }
  return { counts, splits, problems };
}

/**
 * Assign only live, source-transparent cap pixels after the existing source-art
 * assignment. Both the nearest-line and island doors leave such pixels without
 * a source verdict. Cap origin is provenance, never proof of ownership.
 */
export function assignCapOwnership(
  sources: readonly string[], limbs: Readonly<Record<string, AssemblyLimb>>, bones: readonly BoneEntry[],
  parts: readonly LimbPart[], pieces: readonly Built[], sourceOf: (name: string) => Built | null,
  capFrom: ReadonlyArray<CapFrom | null>, W: number, H: number, others?: OtherLimbs, tips?: Record<string, [number, number]>,
  sourceGroups: ReadonlyMap<string, string> = new Map(),
): { counts: SplitCount[]; problems: Problem[] } {
  return assignSourceTransparentCaps(geometry, sources, limbs, bones, parts, pieces, sourceOf, capFrom, W, H, others, tips, sourceGroups);
}
