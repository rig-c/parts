import type { RigSkinConstraintKey } from '@rig-c/core/rig';
import type { Point } from './config-model-skeleton.ts';

export interface SingleTrack {
  bone: string;
  prop: SingleProp;
  amp: number;
  period: number;
  phase: number;
  base?: number;
}

export interface ChainTrack {
  chain: string;
  amps: number[];
  period: number;
  phase: number;
  lag: number;
}

export type Track = SingleTrack | ChainTrack;

/**
 * A region part the blink moves, cut at a rig row: the rows above `row` are
 * drawn by a second slot `<part>_still` on `bone`, which the blink does not
 * key, and the rows from `row` down stay on the part's own slot and blink.
 * For an eyelash layer that also carries the eyelid crease (issue #26).
 */
export interface BlinkStill {
  row: number;
  bone: string;
}

/**
 * The idle's authored blinks. `eyes` names at least one bone; `brows` and
 * `brow_drop` are stated together or not at all, and a stated `brows` names
 * at least one bone — rigc refuses a group with no members, and a
 * `brow_drop` with no brows is a value nothing reads. A figure with no eye
 * bone has no blink: leave `blink` out (`CONFIG_BLINK_GROUP_MEMBERS`).
 */
export interface Blink {
  t: number;
  /** Further authored times, strictly increasing after t; omitted for one blink. */
  more?: number[];
  eyes: string[];
  brows?: string[];
  squash: number;
  brow_drop?: number;
  still?: Record<string, BlinkStill>;
}

export interface Motion {
  duration: number;
  tracks: Track[];
  blink?: Blink;
  /**
   * A file in rig-c's motion-spec shape whose `animations` are written beside
   * the idle (issue #183), its path relative to the config file's directory.
   * Absent, `motion.json` holds the idle alone.
   */
  animations_from?: string;
}

/** The motion-spec version a file `motion.animations_from` names must state: rig-c's, the one `motion.json` states. */
export const ANIMATIONS_FROM_SPEC = 'rigc-motion/1';

/**
 * The animations `motion.animations_from` names, as read: `table` is the file's
 * `animations` object itself, each animation untouched, in the order
 * `JSON.parse` gives its keys (the file's order, except that a name that is an
 * array index, `"0"` to `"4294967294"`, comes first, in numeric order — the
 * JavaScript object's own key order, which no writer here can change).
 */
export interface AnimationsFrom {
  /** The file, resolved against the config's directory. */
  file: string;
  table: Record<string, unknown>;
}

/**
 * One entry of `config.constraints`: a constraint in rig-c's rig-spec
 * shape. The loader vouches for `type`, `name` and the bone names in the
 * fields {@link CONSTRAINT_BONE_FIELDS} lists; every other field is carried
 * unread and is rigc's to accept or refuse.
 */
export interface ConfigConstraint {
  type: RigSkinConstraintKey;
  name: string;
  [field: string]: unknown;
}

/**
 * One entry of `config.stops` (issue #404): rig-c's `RigStop` (`rig-c` 2.56.0),
 * a cloth chain's rotation clamped against a leg bone so the skirt cannot swing
 * into the leg. `chain` names a chain declared in `config.bones`; `links` is
 * the stopped links along it (when omitted, every link of `chain` in link
 * order); `against` is the leg bone the point rides on; `at` is `[x, y]` in
 * `against`'s local space; `inward` and `outward` are the first link's clamp
 * bounds in degrees (positive away from `against`), and `lower` the lower
 * links' bounds when more than one link is stopped.
 */
export interface ConfigStop {
  chain: string;
  links?: string[];
  against: string;
  at: Point;
  inward: number;
  outward: number;
  lower?: { inward: number; outward: number };
}

/** The single-value bone properties a sine track may drive — rigc's one-channel bone timelines. */
export const SINGLE_PROPS = ['rotate', 'translatex', 'translatey', 'scalex', 'scaley', 'shearx', 'sheary'] as const;
export type SingleProp = (typeof SINGLE_PROPS)[number];
