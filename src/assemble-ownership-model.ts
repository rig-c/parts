import type { AssemblyLimb } from './assembly-reading.ts';
import type { ProjectionStats, MergeTrace } from './assemble-projection.ts';
import type { LimbRecord } from './parts.ts';
import type { Mask, Raster } from './raster/index.ts';

/**
 * Issue #609: the limbs of a layer a subset set names one side of, which the set does not carry, as the set build
 * hands them to {@link assemble}.
 */
export interface OtherLimbs {
  /** Issue #638's test-only pre-fix mutant; absent uses only segments taking the source. No CLI/config field. */
  line?: 'whole-limb';
  /** The config's limbs, by name, that the set does not carry and that take one of `limbIslands`. */
  limbs: Readonly<Record<string, AssemblyLimb>>;
  /**
   * Per limb, its segment bones the set does not place: neither its skeleton names it (`SKELETON_LIMB_BONES`) nor
   * its `drawn`, nor an ancestor of it. Empty: the limb stands where the set's own bones (`bones`) put it.
   */
  unposed: Readonly<Record<string, readonly string[]>>;
  /** Per limb, the rig pixels where the base build's parts of that limb hold art (alpha above `OPAQUE_ALPHA_ABOVE`) at setup. */
  baseArt: Readonly<Record<string, Mask>>;
  /** The base build's parts in draw order (`parts.json`'s order): a later one is drawn in front. */
  drawOrder: readonly string[];
  /** How the set states its pose, for the refusal's words: a `skeleton` file, `drawn` angles, or neither. */
  pose: 'skeleton' | 'drawn' | 'none';
}

/** One layer's part as the stage builds it, before it is placed: its key, pixels, projection figures, merge trace and, when the layer is cut, the rig pixels it owns. */
export interface Built {
  /** Report-only last writer at each rig coordinate; never read by raster arithmetic. */
  writers?: Int32Array;
  key: string;
  r: Raster;
  st: ProjectionStats;
  extendKeys: string[];
  trace: MergeTrace;
  merged: number;
  /** The rig pixels this piece of the layer owns when the layer is cut, null when it is not: the counts are split by it. */
  region: Mask | null;
  /** The rig pixels on an upper limb segment whose alpha `edge: "feather"` scaled down (issue #444). */
  feathered?: Mask;
}

/** One part a limb segment makes, in `config.limbs` order (limb, then segment). */
export interface LimbPart {
  limb: string;
  segment: number;
  part: string;
  /** The part whose pixels it takes. */
  of: string;
  /** Issue #446: true when this limb declares `split` and covers the other limb(s) taking `of`. */
  covering?: boolean;
  record: LimbRecord;
}
