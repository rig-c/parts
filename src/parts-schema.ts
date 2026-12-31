/** Field order, field presence and origin syntax shared by the parts manifest reader and writer. */
import { LIMB_KEY } from './parts-records.ts';
import type { From } from './parts.ts';
import { readLayerTag } from './tags.ts';

export const SCENE_KEYS = ['figure_alpha_above', 'figure_px', 'figure_mask'] as const;
export const PART_KEYS = [
  'name',
  'from',
  'cut_from',
  'taken_layers',
  'x',
  'y',
  'w',
  'h',
  'opaque_px',
  'assembly_opaque_px',
  'source_visibility',
  'source_state_map',
  'source_overlaps',
  'provenance',
  'painting_extension_px',
  'visible_px',
  'occluded_px',
  'projected_core_px',
  'source_px_taken',
  'visible_not_projected_px',
  'refused_drift_px',
  'merged_px',
  'seam_override_px',
  'fringe_pushed_back',
  'limb',
  'depth',
] as const;
/** The one part field that is not a count: a list of `{part, px}`, written only when it is not empty. */
export const FRINGE_KEY = 'fringe_pushed_back';
/** The one part field that names another part: a cut's piece names its base, written only on a piece. */
export const CUT_FROM_KEY = 'cut_from';
export const COUNT_KEYS = PART_KEYS.slice(2).filter((k) => k !== FRINGE_KEY && k !== CUT_FROM_KEY && k !== LIMB_KEY && k !== 'depth' && k !== 'provenance' && k !== 'taken_layers' && k !== 'source_visibility' && k !== 'source_state_map' && k !== 'source_overlaps') as ReadonlyArray<(typeof PART_KEYS)[number]>;
/** The port's own counts: all three or none (none = a record the reference wrote). */
export const VISIBILITY_KEYS = ['visible_px', 'occluded_px', 'visible_not_projected_px'] as const;
export const REQUIRED_KEYS = PART_KEYS.filter((k) => k !== 'assembly_opaque_px' && k !== 'painting_extension_px' && !(VISIBILITY_KEYS as readonly string[]).includes(k) && k !== FRINGE_KEY && k !== CUT_FROM_KEY && k !== LIMB_KEY && k !== 'depth' && k !== 'provenance' && k !== 'taken_layers' && k !== 'source_visibility' && k !== 'source_state_map' && k !== 'source_overlaps');

/** `<run>:<tag>` with run `full` or `head` and a v3 tag or an `author:<label>` (`full:author:hand`), `painting:<patch name>`, or null. */
export function readFrom(from: string): From | null {
  const p = /^painting:(.+)$/.exec(from);
  if (p !== null) return { run: 'painting', patch: p[1] };
  const m = /^(full|head):(.+)$/.exec(from);
  if (m === null || readLayerTag(m[2]) === null) return null;
  return { run: m[1] as 'full' | 'head', tag: m[2] };
}

/** The tag a part came from — a See-through tag, or an author-made layer's `author:<label>`, which no role reader matches — or null for a `painting:` patch (or a `from` that is neither). */
export function tagOf(from: string): string | null {
  const f = readFrom(from);
  return f === null || f.run === 'painting' ? null : f.tag;
}
