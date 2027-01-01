import type { BoneEntry, Segment } from './config.ts';
import type { RigJoint, RigJoints } from './keypoints.ts';
import type { PartRecord } from './parts.ts';
import type { PartSet } from './propose.ts';
import type { LimbJointOffArtFinding } from './propose-lint.ts';
import {
  along as pointAlong, artDistance as measureArtDistance, artExtent as measureArtExtent, fmtAt as formatPoint,
  said as describeJoint, trunkLineOf as measureTrunkLine, usedAs as describeUse, type TrunkLine,
} from './propose-joints-geometry.ts';
import {
  anklesOffArt as findOffArtAnkles, armsFromJoints as bindArms, legsFromJoints as bindLegs, type JointArm, type LegChain,
} from './propose-joints-limbs.ts';
import { figureLayerOf as pickFigureLayer } from './propose-joints-figure.ts';
import { meshSegmentsOf as resolveMeshSegments } from './propose-joints-mesh.ts';
import { jointNotes as renderJointNotes, type JointNoteFacts } from './propose-joints-notes.ts';
import type { Mask } from './raster/types.ts';
import type { KeypointName } from './skeleton.ts';
import type { Segment as WeightSegment } from './weights.ts';

export function trunkLineOf(neck: readonly [number, number], hip: readonly [number, number]): TrunkLine | null {
  return measureTrunkLine(neck, hip);
}

/** The point `k` px from `p` along the unit direction `d`. */
export function along(p: readonly [number, number], d: readonly [number, number], k: number): [number, number] {
  return pointAlong(p, d, k);
}

/**
 * The extent of a part's art along the unit direction `d`, measured from `o`: the least and the greatest
 * projection onto `d` of its opaque pixels, each taken as the unit square it covers. An axis-aligned box tight on
 * its art therefore projects onto `[1, 0]` as its own left and right edges and onto `[0, 1]` as its top and bottom,
 * the values the vertical drafts read off the box. A part with no opaque pixel is read as its box.
 */
export function artExtent(mask: Mask, p: PartRecord, o: readonly [number, number], d: readonly [number, number]): [number, number] {
  return measureArtExtent(mask, p, o, d);
}

/**
 * How far a wrist joint may lie from a handwear part's art and still be on
 * it: the LINT's own tolerance, the part's mask dilated this many px each way
 * (a `2 * 15 + 1` square). `propose --wrist-snap <px>` (issue #199) extends
 * it for a wrist on no part; it never narrows it.
 */
export const WRIST_ON_PART_PX = 15;

/**
 * The `inherit` a drafted foot bone takes (issue #349): the shin's position and not its rotation or reflection, so
 * the shoe keeps its setup angle while the leg is posed — the mode `FEET_STAY_LEVEL` names (issue #348). The
 * proposer drafts it; which mode a foot takes stays the author's.
 */
export const FOOT_INHERIT = 'noRotationOrReflection';

/**
 * The distance from the pixel holding `at` (truncated, as {@link isOn} reads
 * it) to the nearest pixel of `m`'s art by the larger of the x and y gaps
 * (Chebyshev) — the measure of the dilation that holds a wrist within
 * {@link WRIST_ON_PART_PX}, so a wrist this far off its part is on the part's
 * mask dilated `2 * d + 1`. Infinity on a mask with no art.
 */
export function artDistance(m: Mask, at: readonly [number, number]): number {
  return measureArtDistance(m, at);
}

/**
 * The arms the sleeve chains are placed from, or why the sleeve rule places
 * them instead. An arm is complete when its shoulder, elbow and wrist all
 * have a position (and the shoulder and elbow are two points); a handwear
 * part carries an arm when the wrist lies on its art within the LINT's own
 * tolerance (the mask dilated 15 px each way). The joints are used only when
 * every complete arm's wrist is on exactly one part and every handwear part
 * carries one: a part left to the rule beside parts placed from joints would
 * be read by two rules at once. Sides come from the joints, not from the eye
 * axis, so a figure seen from behind or lying across the axis is paired by
 * where its wrists are. Issue #458: when pre-separated `handwear-r` and
 * `handwear-l` parts cross so that `<s>_wrist` lies on the opaque art of its
 * own side's `handwear-<s>` part and also within 15 px of the opposite side's
 * `handwear-<other>` part, it resolves to its own side's part.
 *
 * Issue #199: a wrist on no part within that tolerance is measured to every
 * part by the same Chebyshev distance ({@link artDistance}). With
 * `wristSnap` (an integer above {@link WRIST_ON_PART_PX}, the CLI's to hold)
 * it is bound to the one nearest part when that part is at most `wristSnap`
 * px away; two parts tied nearest bind neither, as a wrist on two parts
 * does not.
 *
 * Issue #491: when a hanging arm's wrist keypoint falls outside its handwear
 * layer's mask (`elbow[1] > shoulder[1]`, `wrist[1] > elbow[1]`, the elbow lies
 * within {@link WRIST_ON_PART_PX} of that side's handwear part, and the part's
 * bottom extent `bot - 3` reaches at least {@link WRIST_ON_PART_PX} below the
 * elbow — e.g. when a skin-coloured wrist read lands on a light skirt or top
 * layer below a hanging sleeve), the arm binds its handwear part with its
 * chain tip placed at the layer's bottom extent `[bandX(mask, bot - 6), bot - 3]`
 * so `limbs.arm_<s>` cuts at the elbow from the limb chain (`PROPOSE_WRIST_OFF_LAYER`).
 * Otherwise the why names the nearest part and its distance, the tolerance
 * that would have bound it.
 */
export function armsFromJoints(
  P: PartSet,
  hw: readonly PartRecord[],
  joints: RigJoints,
  wristSnap: number | null,
  chainRule = true,
): { arms: JointArm[] | null; why: string | null } {
  return bindArms(P, hw, joints, wristSnap, chainRule, WRIST_ON_PART_PX);
}

/**
 * Issue #517: the ankles of `legs` (each bound to the footwear part `feet[i]`) that lie on none of their leg's art
 * within 1 px along the joint line, read as assemble's cap reads it (`cutLimbs` in `src/assemble.ts`): the line
 * through the ankle across the shin bone's direction (knee -> ankle; the foot bone has no tip), the art each leg's
 * polyline (hip, knee, ankle, as the bones round them) owns by {@link nearestLimb} among the legs taking the same part,
 * in the legwear part and in its footwear part, alpha above {@link OPAQUE_ALPHA_ABOVE}. Empty when every ankle is on it.
 */
export function anklesOffArt(P: PartSet, legs: readonly LegChain[], feet: readonly PartRecord[]): LimbJointOffArtFinding[] {
  return findOffArtAnkles(P, legs, feet);
}

/**
 * Issue #518: a mesh's `segments` resolved to lines on the bones `bones` declares, as the rig stage resolves them
 * (`src/rig.ts`): a chain's name to each of its links, from the link's origin to the next link's or the tip; a single
 * bone to its origin and tip; an explicit `[bone, from, to]` as written. A name with no line resolves to nothing — the
 * rig stage names it (`RIG_SEGMENT_DEFINED`, `RIG_NAME_RESOLVES`).
 */
export function meshSegmentsOf(bones: readonly BoneEntry[], segments: readonly Segment[]): WeightSegment[] {
  return resolveMeshSegments(bones, segments);
}

/**
 * The leg chains a keypoint file drafts for the legwear parts, or why none
 * is drafted (issue #241) — the sleeve's {@link armsFromJoints} for the legs.
 * A leg is complete when its hip, knee and ankle all have a position and the
 * hip and knee are two points; a legwear part carries a leg when the ankle
 * lies on its art within the LINT's own tolerance ({@link WRIST_ON_PART_PX}).
 * The joints are used only when every complete leg's ankle is on exactly one
 * part and every legwear part carries one, as for the sleeves; when a leg is
 * complete and they are not, `why` says so. With no complete leg nothing is
 * drafted and `why` is `null`: the proposal is the one written before the
 * rule existed.
 *
 * Every bound leg gets its own chain, `leg_<side>`, and becomes a limb
 * (issue #349): a part carrying both legs is split between the two limbs by
 * the cut itself (each pixel to the leg whose bones pass nearest it), so the
 * single midpoint chain the mesh needed when the legs touched (issue #241) is
 * not drafted. Each part gets one note saying which and why.
 */
export function legsFromJoints(P: PartSet, lw: readonly PartRecord[], joints: RigJoints): { chains: LegChain[] | null; notes: string[]; why: string | null } {
  return bindLegs(P, lw, joints, WRIST_ON_PART_PX);
}

/**
 * The figure layer (issue #577): a figure of one material — a wooden
 * mannequin, a statue, a robot of one finish — reaches See-through as one
 * garment, so no `handwear-*` or `legwear` part carries its limbs and the
 * sleeve and leg rules above draft none. With joints, a limb whose tagged
 * route has **no part** (no handwear part over 500 px for an arm, no legwear
 * part over 500 px for a leg — the floors those rules read) and whose three
 * joints are all given (the completeness {@link armsFromJoints} and
 * {@link legsFromJoints} read) is drafted from the figure layer when one
 * exists:
 *
 * - **the candidates** are the `topwear` parts over 500 px (no cut piece)
 *   whose art holds, within {@link WRIST_ON_PART_PX} px by the larger of the
 *   x and y gaps (the tolerance the two rules bind a wrist or an ankle by),
 *   the origins of `hip`, `chest` and `neck` — the trunk limb's bones — and
 *   every joint of every limb to draft; and, when both legs are drafted, whose
 *   art breaks on the line from `r_knee` to `l_knee` and on the line from
 *   `r_ankle` to `l_ankle` (the reading `PAINTING_LEGS_APART` makes, sampled
 *   by `linePixels`): a garment hung over both legs is one column there, and
 *   would be split into legs it does not have. Only `topwear`: `bottomwear`
 *   would split a skirt into legs, and the head run's tags carry the head;
 * - **and on the art at every cut** (issue #629): the trunk's at `chest` and
 *   `neck`, each arm's at its elbow, each leg's at its knee, read by
 *   assemble's own test (`ASSEMBLE_LIMB_JOINT_ON_ART`, {@link limbRun} on the
 *   joint line) — the 15 px above does not put a joint line on the art;
 * - **not a part a cloth recipe names** (issue #631, `clothNamed`: part name
 *   to the field naming it): it keeps the recipe's mesh, and a note says so;
 *   when only such parts hold the joints, `PROPOSE_FIGURE_LAYER` refuses them
 *   by name — cut into limbs, the recipe's trees would move no artwork;
 * - **one candidate** is the figure layer;
 * - **several**: the one with the most opaque px in the
 *   `(2 x WRIST_ON_PART_PX + 1)`-square about each of those points, summed (the
 *   square the tolerance reads), and two or more tied at the most are refused
 *   by name, `PROPOSE_FIGURE_LAYER` — nothing says which is the figure;
 * - **none**, with some topwear part over 500 px: `part` is null and the note
 *   names, for each, the first point it misses; with no topwear part over
 *   500 px, `null` — nothing is said, and the proposal is the one before the
 *   rule existed.
 *
 * `null` too when no limb qualifies: then no line here runs.
 */
export function figureLayerOf(
  P: PartSet,
  hw: readonly PartRecord[],
  lw: readonly PartRecord[],
  joints: RigJoints,
  trunk: { hip: [number, number]; chest: [number, number]; neck: [number, number] },
  clothNamed: ReadonlyMap<string, string>,
): { part: PartRecord | null; arms: boolean; legs: boolean; note: string; cloth: string[] } | null {
  return pickFigureLayer(P, hw, lw, joints, trunk, clothNamed, WRIST_ON_PART_PX);
}

/** A rig-px point as the notes and LINT lines print it: one decimal place. */
export function fmtAt(p: readonly [number, number]): string {
  return formatPoint(p);
}

/** How a joint is said: its state, where (rig px) when given, and the producer's score when it carries one. */
export function said(n: KeypointName, j: RigJoint): string {
  return describeJoint(n, j);
}

/** What a used joint was used as: given, or the producer's estimate. */
export function usedAs(j: RigJoint): string {
  return describeUse(j);
}

/**
 * The notes `--keypoints` adds, after every note the rules wrote: a header
 * naming the file's person, source and map; one line per joint the proposer
 * could use — used as given for bone X, used as the producer's estimate for
 * bone X, or a rule placing bone X in its stead, with the rule named; the
 * distance from an eye joint to an eye bone measured off its eyewhite, with
 * no bar; and one line naming every other joint and its state, so no joint
 * is left unsaid and none is shown as anything it is not.
 */
export function jointNotes(joints: RigJoints, f: JointNoteFacts): string[] {
  return renderJointNotes(joints, f, WRIST_ON_PART_PX);
}
