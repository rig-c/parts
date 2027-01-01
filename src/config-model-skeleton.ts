import type { RigBoneInherit } from '@rig-c/core/rig';

export type Point = [number, number];

/** A rigid binding; the object form can keep an exclusive rider in authored order (#680). */
export type RegionSpec = string | { bone: string; gather?: false };

/** Read a declared region binding without changing the authored representation. */
export function regionBone(region: RegionSpec): string {
  return typeof region === 'string' ? region : region.bone;
}

export interface SingleBone {
  name: string;
  parent: string;
  at: Point;
  tip?: Point;
  /**
   * What the bone takes from its parent's transform (issue #348): one of rig-c's
   * own mode names (`RIG_BONE_INHERIT`, rig-c's `RigBone.inherit`), passed to
   * rig.json as written. Absent, rig.json carries no `inherit` and the bone
   * takes the parent's whole transform (rig-c's default, `normal`). A spelling
   * outside rig-c's table is refused by name (`CONFIG_BONE_INHERIT`): the
   * runtime would fold the first letter, and this loader folds and maps nothing.
   */
  inherit?: RigBoneInherit;
}

export interface ChainBones {
  /** The links are named `<chain>0`, `<chain>1`, … in `points` order. */
  chain: string;
  parent: string;
  points: Point[];
  tip: Point;
  /** Expanded link name -> rig-c inherit mode (issue #369); absent links keep normal inheritance. */
  link_inherit?: Record<string, RigBoneInherit>;
}

export type BoneEntry = SingleBone | ChainBones;

/** A chain name, a bone name, or an explicit segment `[bone, from, to]`. */
export type Segment = string | [string, Point, Point];

/** The bone every rig has and no config declares. */
export const ROOT_BONE = 'root';
