import type { PlacedPart } from './assemble-seam.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { type Mask, newMask } from './raster/index.ts';

/** One base part's cover over one of a subset set's limb parts (issue #587): `part` loses its pixels where `mask` is 1. */
export interface SetExclusion {
  /** The set's part (a limb segment's `part`). */
  part: string;
  /** The base part drawn in front of it that the set does not replace. */
  under: string;
  /** Rig pixels where `under` covers at setup: its PNG's alpha above `OPAQUE_ALPHA_ABOVE`, at its parts.json x, y. */
  mask: Mask;
}

/** What one {@link SetExclusion} took (issue #587): `px` pixels of `part` with alpha above `OPAQUE_ALPHA_ABOVE`, under `under`. */
export interface ExcludedCount {
  part: string;
  under: string;
  px: number;
}

/**
 * Issue #587: what a subset set's limb parts may not take from the set's painting.
 *
 * ⚖️ Invariant: for each of `segmentParts` (the set's limb segment parts, in the order given), one entry per base part
 * drawn after that part in the base's draw order (`base`, the base build's placed parts, which is parts.json's order)
 * whose name is not in `replaced` (the set's covered parts and its hides) and which covers at least one rig pixel: the
 * pixels where that base part's PNG has alpha above `OPAQUE_ALPHA_ABOVE` (the `op=` count's threshold), placed at its
 * parts.json x, y. The set's attachment is drawn in the base slot's place, so a base part drawn after that slot is
 * drawn over the set's art as well, and what the set's painting shows there is that base part, which the base already
 * draws. The set's painting is on the base's canvas (`ASSEMBLE_ALT_CANVAS_SIZE`) at the base's rig_scale, so a rig
 * pixel is the same pixel in both; a skeleton set is held to the base's torso within the registration bar
 * (`ASSEMBLE_ALT_SKELETON_REGISTERED`) and is not moved. A part with no base part in front of it gets no entry.
 */
export function setExclusions(base: readonly PlacedPart[], W: number, H: number, segmentParts: readonly string[], replaced: ReadonlySet<string>): SetExclusion[] {
  const out: SetExclusion[] = [];
  for (const part of segmentParts) {
    const at = base.findIndex((q) => q.record.name === part);
    if (at < 0) continue;
    for (const { record, image } of base.slice(at + 1)) {
      if (replaced.has(record.name)) continue;
      const mask = newMask(W, H);
      let overlaps = false;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const rx = record.x + x;
          const ry = record.y + y;
          if (rx < 0 || ry < 0 || rx >= W || ry >= H || image.data[(y * image.width + x) * 4 + 3] <= OPAQUE_ALPHA_ABOVE) continue;
          mask.data[ry * W + rx] = 1;
          overlaps = true;
        }
      }
      if (overlaps) out.push({ part, under: record.name, mask });
    }
  }
  return out;
}
