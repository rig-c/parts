/**
 * The propose stage: bone origins, mesh candidate lists, regions and a default
 * idle, read off the assembled parts — and the overlay a person or an agent
 * corrects them against.
 *
 * ⭐ **Roles come from each part's See-through tag** (`parts.json` `from`),
 * never from the part's name. A plan may call the skirt layer anything; what
 * makes it the skirt is that it came from `bottomwear`. The rules, by tag:
 *
 * - `face` (head run first) -> `hip`/`chest`/`neck`/`head` — with no face
 *   part, a box derived from the head run's `front hair`/`back hair` and
 *   `neck`, said in a note (issue #76); `eyewhite-r/-l`
 *   -> `eye_r`/`eye_l`, the blink's `eyes` group — no eyewhite, no blink, and
 *   no eyebrow, no `brows` in it, each said in a note (issue #35); `irides-*`
 *   and `eyelash-*` ride their side's eye bone, or `head` with a note when
 *   that side has no eyewhite (issue #45); `mouth` -> `mouth` at the centroid of its biggest blob
 *   (stray pixels inflate a box); `eyebrow-*` -> `brow_r`/`brow_l` by POSITION
 *   left or right of the eye axis, never by tag, because the head run has been
 *   observed to swap the two brow tags.
 * - `bottomwear` -> `hip` at its top edge + three skirt chains — unless that
 *   hip would sit above `HIP_MIN_FRACTION` of the figure's height (a long
 *   robe tagged `bottomwear` starts at the collar): then `hip` is the waist,
 *   the narrowest torso row between the shoulder line and the figure's
 *   middle, and 0.32 of the figure height when no row narrows enough.
 *   Without `bottomwear`, start with the same waist rule. With
 *   `cloth.bottomwear.part` naming a dress (issue #402), a `bottomwear` part
 *   lying on the dress's tree links rides them (issue #416), by the rule a
 *   layer on a tail does (below), and gets no trees of its own.
 * - `topwear` -> two outer-robe chains, only when it hangs below the hip line;
 *   a side whose link falls off the art is dropped.
 * - `handwear-*` -> two blobs: one sleeve chain per blob, its mesh taking that
 *   chain and nothing else (issue #347: a chest stub at the shoulder pinned the
 *   puff to the torso, so the part stretched when the chain turned; without it the
 *   part rides its chain rigidly); one blob: both chains and the chest
 *   midline, split at the eye axis — unless the blob is clasped hands (at the
 *   axis and at most half the shoulders' width), which ride `hip` as a region.
 * - `front hair` -> three fringe chains + one lock chain per strand that hangs
 *   0.3 face heights below the chin. The fringe chains are the reference's
 *   template turned into the head's frame (issue #249): columns along the
 *   eye line's perpendicular ({@link headRollOf}), each rooted on the part's
 *   own art, and a note saying they are a template, not the part's locks.
 * - `back hair` -> one `bun` bone if it ends above the shoulders, else two
 *   hanging chains.
 * - `headwear` / `earwear` -> the biggest layer of the tag gets a rigid bone
 *   and a pendant chain where the part narrows (dropped if any chain point is
 *   off the art); any other layer of the tag rides the head as a region. A
 *   layer with hanging strands ({@link Strand}) gets one pendulum chain per
 *   strand instead of the single pendant chain, and one note naming every
 *   strand and what became of it — a strand left without a chain is never
 *   silent (issue #24). Under the `back hair` cloth recipe (issue #391) a
 *   layer of either tag lying on a drafted tail rides the links it overlaps
 *   instead: its pixels over the tail's art are each given to the nearest span
 *   of the back hair's mesh (`tailOverlap`, `src/cloth.ts`), and when one is a
 *   link the part's mesh takes those spans as its segments and no rule above
 *   runs for it; a note names each span with its pixel count.
 * - anything no rule claims rides its nearest trunk bone as a region —
 *   including every part from an author-made layer (`<run>:author:<label>`,
 *   issue #256), which is no See-through tag and so has no role: no rule
 *   reads it, and its note says the bone is the config's to name — and
 *   every `painting:` patch (`assemble.patches`), which has no tag,
 *   so no rule above ever reads it: it is never a mesh or a chain, it moves
 *   no bone the rules place, and the note says the bone is the config's to
 *   name in `regions.<name>`. A cut's piece (`assemble.cuts`, recorded with
 *   `cut_from`) goes the same way (issue #230): it shares its base's tag, and
 *   the rules that run once per part of a tag would name the base's bones and
 *   chains a second time. The one exception is the sleeve rule, which names
 *   its chains by side and takes a cut sleeve as a blob of its own (#199). A
 *   `parts.json` sharing a layer between parts with no `cut_from` (an
 *   assemble before 1.6.0) is refused, `PROPOSE_CUT_FROM_RECORDED`.
 *
 * What it cannot know is written into `notes` when it guessed, and otherwise
 * left to the person correcting: things hidden inside a layer (a sash tail
 * painted into the skirt), hair that is none of the shapes above, whether an
 * accessory swings.
 *
 * Port of the reference `landmarks.py` (`propose`, `expand`, `lint`,
 * `compare`, `draw`). Every rule, constant and evaluation order is the
 * reference's, including three Python behaviours `src/pyfmt.ts` reproduces
 * (`round` to even, `or` treating 0.0 as missing, negative slice starts).
 * Seven departures, each stated where it happens: a missing face is refused
 * rather than crashing — unless the head run's hair and neck are there, when
 * the face box is derived from them by measured ratios and a note says so
 * (issue #76, {@link faceBoxOf}); the eye regions are keyed by the eyewhite
 * part's own name rather than by the literal `eyewhite_r`; the long-robe hip,
 * the clasped-hands region (issues #22, #23), an eyeless side's irides and
 * lashes on `head` (issue #45) and the face-less fallback, which fire on
 * neither published example — both proposals are byte-identical with and
 * without them; and `lint`'s two torso lines, which the reference did not
 * have. An eighth is opt-in and the reference had nothing like it: external
 * keypoints (`propose --keypoints`, issue #75, `src/keypoints.ts`). Given a
 * person's joints, a joint with a position places `neck`, `hip` (the midpoint
 * of the two hip joints), the chest (its rule, along neck -> hip) and each
 * sleeve chain (shoulder -> elbow, tip at the wrist) as given; a joint without
 * one leaves the bone to the rule above, and a note per joint says which. The
 * eye bones, `head` and the face box are measurements off the parts and are
 * never moved by a joint. `lint` then reads the torso and the sleeves by the
 * relations the joints declare instead of by screen y. Without joints every
 * value, note and LINT line is the one written before the option existed.
 * One rule runs only with joints (issue #241): a `legwear` part holding the
 * ankle of a leg whose hip, knee and ankle are given is meshed on a leg chain
 * (hip -> knee, tip at the ankle; one per leg, or one through the midpoints
 * when the part's art does not separate the legs — {@link legsFromJoints}),
 * where without them it rides `hip` as a region. A limb whose tagged route has
 * no part at all — no handwear or no legwear part over 500 px — is drafted from
 * the one `topwear` part that holds its joints, the figure layer of a figure of
 * one material, with the trunk a limb on it too (issue #577,
 * {@link figureLayerOf}). And with a joint at either
 * end of the trunk (issue #243), the trunk parts' fixed segments run along
 * neck -> hip, the line the chest is placed on, instead of down the screen
 * ({@link trunkLineOf}).
 * One departure moves every published proposal, the reference's own two
 * included (issue #249): the reference stood the fringe's three columns on
 * the page and rooted them 13 px below the part's box, which on a tilted head
 * put them on a hat above the hair and across the locks; here they stand in
 * the head's frame and are rooted 13 px below the art on each column, and
 * `lint` names a fringe link that does not lean with the head.
 *
 * The idle departs from the reference's too (issue #252): it is
 * {@link IDLE_FRAMES} frames at 12 fps rather than 4 s, every period scaled
 * with it, and the chest's breath travels {@link BREATH_FRACTION} of the torso's
 * length, neck to hip ({@link breathTrack}; issue #270), rather than a fixed 1.3 px amplitude, so
 * no tracked proposal is the reference's output any more in its `motion`.
 *
 * Issue #86 adds what the proposer and lint looked at, and changes nothing
 * they wrote: {@link proposeWithBasis} records, at each placement, what the
 * bone rests on ({@link BoneBasis}; `basis.json`, `src/diagnostics.ts`), and
 * {@link lint} returns per bone which checks read it or why none did
 * ({@link BoneCoverage}), with the roles `src/structure.ts` derives.
 *
 * Coordinates are rig pixels, y down, origin top-left — the parts' own space.
 */
import { ART_ALPHA, dustOf, isDust } from './mesh.ts';
import { type BoneEntry, type CharacterConfig, type ConfigConstraint, type ConfigStop, type ContourBustSpec, type ContourSpec, explicitWeightRows, type Limb, type MeshSpec, type PartBinding, parseConfig, type Point, regionBone, type RegionSpec, type Segment, type SkeletonSections, turnRidersByBone } from './config.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { type LayerSet, OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { PAINTING_RUN, type PartRecord, type PartsFile, partImageReference, readParts } from './parts.ts';
import { connectedComponents } from './raster/components.ts';
import { dilate } from './raster/morph.ts';
import { readPng } from './raster/png.ts';
import { alphaAbove, type Mask, newMask, newRaster, type Raster } from './raster/types.ts';
import { npMean, pyFixed, pyIntList, pyRepr } from './pyfmt.ts';
import { type RigJoints } from './keypoints.ts';
import { IDLE_FPS } from './motion.ts';
import { draftMotionSeams, type MotionSeamDeclaration } from './motionseams.ts';
import { draftClothHoldRow, FORK_SMOOTH_MAX_INFLUENCES, influenceFarthest } from './rig.ts';
import { pyRound as roundTo } from './round.ts';
import { type KeypointName } from './skeleton.ts';
import { configRoles } from './structure.ts';
import { AUTHOR_NO_ROLE, isAuthorTag } from './tags.ts';
import { TURN_BONE, TURN_CARRIER_TAG, TURN_PLACES, TURN_RIDER_OFFSET, TURN_RIDER_TAGS, turnFractions, turnNearest, turnPivot, turnRiderDepth, type TurnSpec } from './turn.ts';
import { edgeLength } from './length.ts';
import { bonePlaces, jointLine, limbPolyline, nearestLimb, offLineFigure, segmentOf } from './limbs.ts';
import { type BranchSqueezeFinding, branchSqueezes, chainSqueezes } from './squeeze.ts';
import { INFLUENCE_RADIUS_CELLS, RECIPE_BACK_HAIR_CHAINS, RECIPE_LENGTH_RATIO, type ClothRecipe, type ClothRecipes, type ClothTarget, CLOTH_TARGETS, draftTrees, isSleeveCloth, type SleeveClothTarget, type TreeChain, type TreeInput } from './cloth.ts';
import { TEXTURE_STRETCH_CEILING } from './check.ts';
import { EYE_GROUP_TAGS, BROW_GROUP_TAGS, type GridRule, DEFAULT_GRID_RULE, FIGURE_GRID_DIVISOR, FIGURE_GRID_IDLE_PX, figureGrid, partGrid, splitFrom, or, center, rnd, isOn, HIP_MIN_FRACTION, WAIST_MAX_OF_SHOULDERS, TORSO_TAGS, figureExtent, torsoRows, shoulderOf, waistOf, TAG_REGION, faceBoxOf } from './propose-measure.ts';
import { trunkLineOf, along, WRIST_ON_PART_PX, FOOT_INHERIT, artDistance, anklesOffArt, meshSegmentsOf, legsFromJoints, fmtAt, usedAs, jointNotes } from './propose-joints.ts';
import { FRINGE_STEP_PX, headFrameNotes, lashStills } from './propose-head.ts';
import { type SqueezeLintFinding, type LimbJointOffArtFinding, type InfluenceRadiusFinding, type DraftLintFinding, type LintFinding, type LintBasis, type LintResult, lintGeometry } from './propose-lint.ts';
import { type BustDraft, bustCleavage, readBustLandmarks } from './propose-bust.ts';
import { lintCoverageWith } from './propose-coverage.ts';
import { draftGarments } from './propose-garments.ts';
import { draftHairAndAccessories } from './propose-hair.ts';
import { type BasisJoint, type BoneBasis, type FrameBasis, type FrameKey, type Placement, type ProposalBasis, placement, konst } from './propose-basis.ts';

export * from './propose-bust.ts';

export { EYE_GROUP_TAGS, BROW_GROUP_TAGS, type GridRule, GRID_RULES, DEFAULT_GRID_RULE, FIGURE_GRID_DIVISOR, FIGURE_GRID_IDLE_PX, figureGrid, partGrid, HIP_MIN_FRACTION, WAIST_MAX_OF_SHOULDERS, TOPWEAR_HANGS_FACE_HEIGHTS, CLASPED_MAX_OF_SHOULDERS, CLASPED_AXIS_OF_SHOULDERS, TORSO_TAGS, type Strand, PENDANT_NARROW, PENDANT_MIN_ROWS, STRAND_ASPECT, STRAND_SHARE, STRAND_LINK_AT, STRAND_AMPS, hangingStrands, type FacelessRatios, FACELESS_RATIOS, FACELESS_HAIR_TAGS, type FaceBox, faceBoxOf } from './propose-measure.ts';
export { WRIST_ON_PART_PX, FOOT_INHERIT } from './propose-joints.ts';
export { LASH_ABOVE_SHARE_BAR, LASH_PAIR_RATIO_BAR, FRONTAL_REFERENCE, headRollOf, FRINGE_STEP_PX, headFrameNotes } from './propose-head.ts';
export { type OffArtFinding, type OffLockFinding, type HipAboveChestFinding, type HipTooHighFinding, type ChestNotBetweenFinding, type HipNotPastChestFinding, type HipNearerNeckFinding, type ChainNotAdvancingFinding, type SqueezeLintFinding, HAND_MIN_OF_OTHER, type NearEmptyHandFinding, type BackHairMassesFinding, type OverlappingArmsFinding, type CrossedLimbsFinding, type StopTouchAboveRootFinding, type LimbJointOffArtFinding, type InfluenceRadiusFinding, type ChainLeftBehindFinding, type DraftLintFinding, type LintFinding, type LintBasis, type LintResult, type CoverageOutcome, COVERAGE_OUTCOMES, type BoneCoverage, coverageOutcome } from './propose-lint.ts';
export { type ExpandedBone, expand, type Comparison, compare, compareLines, drawLandmarks } from './propose-landmarks.ts';
export { contourRegionsOf, deriveBustRegions } from './config.ts';
export { draftMotionSeams } from './motionseams.ts';

// ---------------------------------------------------------------------------
// the output shape — config-shaped, key order as the reference writes it
// ---------------------------------------------------------------------------

export interface ProposedSingleTrack {
  bone: string;
  prop: 'rotate' | 'translatey' | 'scalex';
  amp: number;
  period: number;
  phase: number;
  base?: number;
}

export interface ProposedChainTrack {
  chain: string;
  amps: number[];
  period: number;
  phase: number;
  lag: number;
}

/** `brows` and `brow_drop` are absent together when no eyebrow part exists: rigc refuses a group with no members. */
export interface ProposedBlink {
  t: number;
  eyes: string[];
  brows?: string[];
  squash: number;
  brow_drop?: number;
  still?: Record<string, { row: number; bone: string }>;
}

/**
 * The drafted idle's length, in frames at {@link IDLE_FPS} (issue #252): 40
 * frames, 40/12 s. The reference drafted a 4 s idle; HQ calibrated the breath
 * over 40 frames at 12 fps, and a duration of a whole number of frames is what
 * `check`'s loop compares frame 0 with (issue #244).
 */
export const IDLE_FRAMES = 40;
/** {@link IDLE_FRAMES} in seconds: 3.3333333333333335 as a double, the time rigc's last frame is read at within `TIME_SLACK`. */
export const IDLE_SECONDS = IDLE_FRAMES / IDLE_FPS;
/**
 * The idle the reference drafted, in seconds. Every drafted track's period is
 * written against it (4 s: one cycle per idle; 2 s: two) and scaled by
 * `IDLE_SECONDS / REFERENCE_IDLE_SECONDS` when the proposal is returned, so
 * each keeps its number of cycles per idle — the loader refuses a period that
 * does not divide the idle (`CONFIG_PERIOD_DIVIDES_DURATION`). The scale is
 * 10/12 = 0.8333333333333334, and 4 and 2 times it are 40/12 and 20/12 to the
 * last bit, since only a power of two multiplies it.
 */
export const REFERENCE_IDLE_SECONDS = 4;
/**
 * The breath's travel, peak to peak, as a fraction of the torso (issue #252):
 * HQ's calibration, about 2.5 %. Issue #252 took the torso as the `topwear`
 * part's height; on the trailer's seated character that is 267 px, and the
 * reference's fixed 2.6 px peak to peak (amplitude 1.3, the base 1.3 so the
 * chest rises from its setup pose and returns) was 0.97 % of it, read by its
 * owner as a still paper doll; the production scene rig that replaced it
 * breathes 6.4 px, 2.4 %. Issue #270 measures the torso as the trunk the rig
 * has instead — the neck bone to the hip bone, {@link breathTrack} — because a
 * garment's box is not the body: `scarf`'s sweater runs to the thighs (690 px)
 * and breathed 2.9 times as deep as `demo`.
 */
export const BREATH_FRACTION = 0.025;
/** The breath's amplitude the reference drafted on every figure, kept only where the trunk has no length to scale by. */
export const REFERENCE_BREATH_AMP = 1.3;

export interface Proposal {
  bones: BoneEntry[];
  meshes: Record<string, MeshSpec>;
  regions: Record<string, string>;
  /** Only under `--keypoints`, where an arm or a leg is drafted from its joints (issue #349): absent otherwise, so a proposal without one is the one written before it. */
  limbs?: Record<string, Limb>;
  /** Source-bound torso/sleeve observations, written only when the structure resolves. */
  motion_seams?: MotionSeamDeclaration[];
  motion: {
    duration: number;
    tracks: Array<ProposedSingleTrack | ProposedChainTrack>;
    /** Absent when no part feeds the `eyes` group ({@link EYE_GROUP_TAGS}): a blink with nothing to blink is not written. */
    blink?: ProposedBlink;
  };
  /** Only with `propose --cloth` (issue #364, `src/cloth.ts`): the physics (and a skirt swing's transforms) of the trees it drafted; absent otherwise, so a proposal without it is the one written before it. */
  constraints?: ConfigConstraint[];
  /** Only with `propose --full`/`--head` (issue #251, {@link draftTurn}); absent otherwise, so a proposal without them is the one written before it. */
  turn?: TurnSpec & { pivot: number; depths: Record<string, number> };
  /** The `assemble.rig_scale` (`parts.json`'s `scale_rig_per_source`) its coordinates were drafted at (issue #354). */
  proposed_rig_scale: number;
  notes: string[];
}

/**
 * Every section of a proposal that is a config section, in the order the
 * proposal writes them: what an author copies into the config (issue #375).
 * `notes` is the proposal's own and is copied nowhere. Three of them are written
 * only on request — `limbs` under `--keypoints`, `constraints` under `--cloth`,
 * `turn` under `--full`/`--head` — and a `limbs` block left behind is refused
 * at the next step, by the name of every part it cuts. {@link checkProposal} reads
 * the proposal through the config loader by this list, the type below refuses a
 * {@link Proposal} key it does not hold, and the selftest's `TY18` holds every
 * paste sentence in the documents to it.
 */
export const PROPOSAL_CONFIG_SECTIONS = ['bones', 'meshes', 'regions', 'limbs', 'motion', 'constraints', 'turn', 'motion_seams', 'proposed_rig_scale'] as const satisfies ReadonlyArray<Exclude<keyof Proposal, 'notes'>>;

/** A {@link Proposal} key that is neither `notes` nor in {@link PROPOSAL_CONFIG_SECTIONS}; `never` while the list is whole. */
type UnlistedProposalSection = Exclude<keyof Proposal, 'notes' | (typeof PROPOSAL_CONFIG_SECTIONS)[number]>;

/** Fails to type-check, naming the key, when a section is added to {@link Proposal} and not to the list. */
export const PROPOSAL_SECTIONS_LISTED: [UnlistedProposalSection] extends [never] ? true : UnlistedProposalSection = true;

export { type BasisKind, BASIS_KINDS, type FrameKey, FRAME_KEYS, type BasisJoint, type BasisConstant, type Placement, type BoneBasis, type FrameBasis, type ProposalBasis } from './propose-basis.ts';

/**
 * The `assemble` section {@link checkProposal} hands the loader, rebuilt from
 * parts.json: every See-through part a plan entry or a cut, every patch a
 * patches entry. Exported so a control can read which part went back as the
 * plan part and which as the piece (issue #230).
 */
export function proposalAssemble(P: PartSet): Record<string, unknown> {
  P = P.beforeLimbs();
  // A patch is not a plan entry; it goes back as the patches entry it came
  // from, so the loader holds it to its own rule (a region, never a mesh).
  // Its box, alpha and draw are the record's own box and placeholders the
  // loader only type-checks: nothing here is written anywhere.
  // A part that shares another's `from` is the piece of an `assemble.cuts`
  // entry (issue #170) — the only way two parts share a layer — and goes back
  // as a cut of its base, its polygon the record's box, a placeholder the
  // loader only type-checks like the patches' fields. The piece names its base
  // (`cut_from`, issue #230); file order cannot, as a piece drawn "back" comes
  // before its base. A file with an unmarked shared layer (an assemble before
  // 1.6.0, which propose refuses) goes back with the first part of the layer
  // as the plan part, as it did before the field.
  const run = P.recs.filter((r) => splitFrom(r.from)[0] !== PAINTING_RUN);
  const painted = P.recs.filter((r) => splitFrom(r.from)[0] === PAINTING_RUN);
  const firstOf = new Map<string, string>();
  for (const r of run) if (r.cut_from === undefined && !firstOf.has(r.from)) firstOf.set(r.from, r.name);
  const baseOf = (r: PartRecord): string => r.cut_from ?? (firstOf.get(r.from) as string);
  const planned = run.filter((r) => r.cut_from === undefined && firstOf.get(r.from) === r.name);
  const pieces = run.filter((r) => r.cut_from !== undefined || firstOf.get(r.from) !== r.name);
  return {
    rig_scale: P.rigScale,
    plan: planned.map((r) => [r.name, ...splitFrom(r.from)]),
    patches: painted.map((r) => ({ name: r.name, box: [r.x, r.y, r.x + r.w, r.y + r.h], alpha: 'box', draw: 'front' })),
    ...(pieces.length === 0
      ? {}
      : {
          cuts: pieces.map((r) => ({
            from: baseOf(r),
            into: r.name,
            polygon: [
              [r.x, r.y],
              [r.x + r.w, r.y],
              [r.x + r.w, r.y + r.h],
            ],
            draw: 'front',
            overlap: 0,
          })),
        }),
  };
}

/**
 * Hold the proposal to the config contract before it is written: it is copied
 * into a config field by field, so a proposal the loader would refuse is a
 * wrong file waiting to be pasted. The plan the loader needs is the parts
 * themselves — `[name, run, tag]` from each part's `from` — so every part must
 * come out as exactly one mesh or one region, every name must resolve, and
 * every chain track must carry one amplitude per link. Throws the loader's own
 * refusals.
 */
export function checkProposal(P: PartSet, p: Proposal): void {
  proposalAsConfig(P, p);
}

/**
 * The config sections of a proposal (or of a config: issue #572 reads `--write-config`'s text through it) parsed as
 * the config loader parses them, beside this part set's `assemble`: what {@link checkProposal} refuses by, and what
 * `propose --cloth` reads its chains' amplitudes off (`chainsLeftBehind`, `src/clothconfig.ts`).
 */
export function proposalAsConfig(P: PartSet, p: { readonly [K in (typeof PROPOSAL_CONFIG_SECTIONS)[number]]?: unknown }): CharacterConfig {
  const sections: Record<string, unknown> = {};
  for (const k of PROPOSAL_CONFIG_SECTIONS) {
    if (!Object.hasOwn(p, k) && k in p) {
      throw new PartsError([{ code: 'CONFIG_FIELD_PRESENT', object: `proposal.${k}`, detail: 'is inherited and would disappear from proposal.json. Declare the section directly on the proposal' }]);
    }
    if (p[k] !== undefined) sections[k] = p[k];
  }
  return parseConfig({ key: 'proposal', assemble: proposalAssemble(P), ...sections });
}

/** Fixed key order, two-space indent, trailing newline: the same inputs write the same bytes. */
export function serializeProposal(p: Proposal): string {
  // JSON would silently substitute null for a non-finite measurement.
  const text = JSON.stringify(p, (key, value: unknown) => {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new PartsError([{ code: 'CONFIG_FIELD_TYPE', object: `proposal field "${key}"`, detail: `is ${value}. A finite number is required before writing proposal.json` }]);
    }
    return value;
  }, 2);
  return `${text}\n`;
}

// ---------------------------------------------------------------------------
// the turn control (issue #251)
// ---------------------------------------------------------------------------

/** The See-through runs `propose --full/--head` reads depths from, by run. */
export type TurnRuns = Partial<Record<'full' | 'head', LayerSet>>;

/**
 * Draft `turn` (issue #251, `src/turn.ts`) from the parts and the See-through
 * runs they came from: each carrier's depth is its layer's `depth_median` —
 * the layer of the run its part was assembled from, named by its tag, a cut's
 * piece its base's — and the pivot is {@link turnPivot} over the parts'
 * `opaque_px`. A `painting:` patch has no layer and so no depth: it is not
 * carried, and a note names it. What a depth cannot be read for is refused by
 * name, every one at once:
 *
 * - `PROPOSE_TURN_RUN_GIVEN`: a part from a run whose layers were not given.
 * - `PROPOSE_TURN_LAYER_PRESENT`: the run given holds no layer of the part's tag.
 * - `PROPOSE_TURN_DEPTH_PRESENT`: the layer carries no depth (a PSD carries none).
 *
 * A rider (issue #271, {@link TURN_RIDER_TAGS}: the eye group, nose, mouth)
 * does not carry its own median: it takes the face part's, offset by
 * {@link turnRiderDepth} by draw order. With no face part, or more than one,
 * the riders keep their own medians and a note says so.
 *
 * A rider by bone (issue #535, {@link turnRidersByBone} over `binds` — the
 * proposal's own `bones`, `meshes` and `regions`, which the CLI passes): a part
 * every ownable bone of which another carried part hosts takes its host's
 * drafted depth, offset by {@link turnRiderDepth} by draw order as the face's
 * riders are, and a note names the host, the bones and its own median. The tag
 * rule is read first: a face rider is never read as a rider by bone, nor as a
 * host. A part bound to two hosts' bones keeps its own median and a note says
 * so. Without `binds` no part is read as a rider by bone — the draft as it was
 * before #535. Every other layer is its own carrier.
 *
 * With no part to carry, or every carried part at one depth (nothing nearer
 * than the pivot), no `turn` is drafted and a note says why. Otherwise one note
 * states the pivot and its rule, the law, and every part's fraction with the
 * depth it came from; one lists where each depth came from; and one line names
 * each carrier the other run places more than {@link TURN_RUN_APART} of the
 * span away.
 */
export function draftTurn(P: PartSet, runs: TurnRuns, binds?: PartBinding): { turn: (TurnSpec & { pivot: number; depths: Record<string, number> }) | null; notes: string[] } {
  P = P.beforeLimbs();
  const problems: Problem[] = [];
  const read: Array<{ part: string; run: 'full' | 'head'; tag: string; base: string | null; own: number; area: number; order: number; piece: boolean }> = [];
  const patches: string[] = [];
  const unread = new Map<string, string[]>();
  const depthless: Array<{ part: string; from: string; set: LayerSet }> = [];
  P.recs.forEach((r, order) => {
    const [run, tag] = splitFrom(r.from);
    if (run === PAINTING_RUN) {
      patches.push(r.name);
      return;
    }
    const set = run === 'full' || run === 'head' ? runs[run] : undefined;
    if (set === undefined) {
      unread.set(run, [...(unread.get(run) ?? []), r.name]);
      return;
    }
    const layer = set.layers.find((l) => l.name === tag);
    if (layer === undefined) {
      problems.push({ code: 'PROPOSE_TURN_LAYER_PRESENT', object: `part "${r.name}" (${r.from})`, detail: `came from the ${run} run's "${tag}" layer, and ${set.source} holds no layer of that name; the run its parts were assembled from is required` });
      return;
    }
    if (layer.depth === null) {
      depthless.push({ part: r.name, from: r.from, set });
      return;
    }
    read.push({ part: r.name, run: run as 'full' | 'head', tag, base: 'base' in layer.tag ? layer.tag.base : null, own: layer.depth, area: r.opaque_px, order, piece: r.cut_from !== undefined });
  });
  for (const [run, names] of unread) {
    problems.push({ code: 'PROPOSE_TURN_RUN_GIVEN', object: `the ${run} run`, detail: `part(s) ${names.map((n) => `"${n}"`).join(', ')} came from it and its layers were not given; --${run} <dir | layers.json> is required to read their depth` });
  }
  // Issue #359: runs that carry no depth at all (a PSD, or an export of one) are skipped by name, never passed and never
  // given an invented depth; a run where some parts' layers carry one and others do not is refused part by part.
  if (problems.length === 0 && read.length === 0 && depthless.length > 0) {
    const sources = [...new Set(depthless.map((d) => d.set.source))];
    return { turn: null, notes: [`turn: SKIP — ${sources.join(', ')} carr${sources.length === 1 ? 'ies' : 'y'} no depth_median (${[...new Set(depthless.map((d) => (d.set.form === 'psd' ? 'a PSD carries none' : 'null on every layer')))].join('; ')}), so no turn control is drafted from ${depthless.length} part(s); the turn orders parts by See-through's per-layer depth, and none was measured — a config.turn written by hand sets one`] };
  }
  for (const d of depthless) {
    problems.push({ code: 'PROPOSE_TURN_DEPTH_PRESENT', object: `part "${d.part}" (${d.from})`, detail: `its layer in ${d.set.source} carries no depth_median (a ${d.set.form} input) while other parts' layers carry one; the turn orders parts by See-through's per-layer depth, so a run that carries one for every part — or for none, which skips the turn — is required` });
  }
  refuseIfAny(problems);
  const notes: string[] = [];
  if (patches.length > 0) {
    notes.push(`turn: painting patch(es) ${patches.map((n) => `"${n}"`).join(', ')} carry no See-through depth and are not carried — each moves only as its bone does, as the pivot depth does; a value in config.turn.depths carries one`);
  }
  // Issue #271: the riders take the face's depth; everything else is its own carrier.
  // An author-made layer (issue #256) has no tag, so it is neither a rider nor the carrier: it carries itself at its own depth.
  const isRider = (x: { base: string | null }): boolean => x.base !== null && TURN_RIDER_TAGS.includes(x.base);
  const faces = read.filter((x) => x.base === TURN_CARRIER_TAG && !x.piece);
  const face = faces.length === 1 ? faces[0] : null;
  const riders = read.filter(isRider);
  if (riders.length > 0 && face === null) {
    notes.push(
      `turn: rider(s) ${riders.map((x) => `"${x.part}"`).join(', ')} keep their own See-through depth_median: ${faces.length === 0 ? `no part comes from a "${TURN_CARRIER_TAG}" layer` : `${faces.length} parts (${faces.map((x) => `"${x.part}"`).join(', ')}) come from a "${TURN_CARRIER_TAG}" layer, and which one carries them cannot be read off the parts`} — a value in config.turn.depths sets one`,
    );
  }
  const tagRider = (x: { base: string | null }): boolean => face !== null && isRider(x);
  const tagRows = read.map((x) => {
    if (!tagRider(x) || face === null) return { ...x, depth: x.own, source: `own, ${x.run}:${x.tag}`, host: null as string | null };
    const above = x.order > face.order;
    return { ...x, depth: turnRiderDepth(face.own, above), source: `"${face.part}" ${above ? '-' : '+'} ${TURN_RIDER_OFFSET}, drawn ${above ? 'above' : 'under'} it; own ${x.run}:${x.tag} ${x.own}`, host: null as string | null };
  });
  // Issue #535: the riders by bone, read after the tag rule over the parts it left their own carriers.
  const byBone = binds === undefined ? null : turnRidersByBone(binds, tagRows.filter((x) => !tagRider(x)).map((x) => ({ part: x.part, area: x.area })));
  const rowOf = new Map(tagRows.map((x) => [x.part, x]));
  const rows = tagRows.map((x) => {
    const ride = byBone?.riders.get(x.part);
    if (ride === undefined) return x;
    const h = rowOf.get(ride.host) as (typeof tagRows)[number];
    const above = x.order > h.order;
    notes.push(
      `turn: "${x.part}" rides "${ride.host}" by bone — every ownable bone it binds (${ride.bones.join(', ')}) is hosted by "${ride.host}", the carried part binding it with the most opaque px — so it is drafted at "${ride.host}"'s depth ${h.depth} ${above ? '-' : '+'} ${TURN_RIDER_OFFSET}, drawn ${above ? 'above' : 'under'} it; own ${x.run}:${x.tag} ${x.own} (issue #535)`,
    );
    return { ...x, depth: turnRiderDepth(h.depth, above), source: `"${ride.host}" by bone ${above ? '-' : '+'} ${TURN_RIDER_OFFSET}, drawn ${above ? 'above' : 'under'} it; own ${x.run}:${x.tag} ${x.own}`, host: ride.host };
  });
  for (const sp of byBone?.split ?? []) {
    notes.push(`turn: "${sp.part}" binds ownable bones hosted by ${sp.hosts.map((h) => `"${h}"`).join(' and ')}, so it rides none of them by bone and keeps its own See-through depth_median — a value in config.turn.depths sets one (issue #535)`);
  }
  const pivot = turnPivot(rows);
  const depths = Object.create(null) as Record<string, number>;
  for (const r of rows) depths[r.part] = r.depth;
  const nearest = turnNearest(depths);
  if (pivot === null || nearest === null) {
    notes.push('turn: no part carries a See-through depth with any opaque pixel, so no turn control is drafted');
    return { turn: null, notes };
  }
  if (!(pivot > nearest.depth)) {
    notes.push(`turn: every carried part lies at depth ${nearest.depth}, so none is nearer than the pivot and no turn control is drafted`);
    return { turn: null, notes };
  }
  const turn = { pivot, depths };
  const fr = turnFractions(turn, rows.map((r) => r.part));
  notes.push(
    `turn: control "${TURN_BONE}" under root, keyed by nothing — its x is the dial. Pivot depth ${pivot}: the mean of the ${rows.length} carried parts' depths weighted by opaque_px, the one depth at which the painted pixels' centroid does not slide (correct it in turn.pivot). ` +
      `Each part travels (pivot - depth) / (pivot - ${nearest.depth}) of the control's x, "${nearest.part}" (nearest) all of it: ${fr.map((f) => `${f.part} ${f.fraction} (depth ${f.depth})`).join(', ')}`,
  );
  notes.push(`turn: where each depth came from — ${rows.map((r) => `${r.part} ${r.depth} (${r.source})`).join('; ')}`);
  // Issue #271: a carrier the other run places elsewhere is named; the run read stays the part's own.
  const span = pivot - nearest.depth;
  for (const r of rows) {
    if ((isRider(r) && face !== null) || r.host !== null) continue;
    const other = r.run === 'full' ? 'head' : 'full';
    const there = runs[other]?.layers.find((l) => l.name === r.tag);
    if (there === undefined || there.depth === null || there.opaquePx === 0 || !(there.depth < 1)) continue;
    if (Math.abs(there.depth - r.own) > TURN_RUN_APART * span) {
      notes.push(`turn: "${r.part}" reads ${r.own} in the ${r.run} run and ${there.depth} in the ${other} run, more than ${TURN_RUN_APART * 100} % of the span ${roundTo(span, TURN_PLACES)} apart; the ${r.run} run it was assembled from is read`);
    }
  }
  notes.push(...TURN_DEPTH_CAVEAT);
  return { turn, notes };
}

/**
 * The share of the span (`pivot − nearest`) past which a carrier's two runs
 * are said to disagree: issue #271's judgment line, set before it was measured
 * (from #251's record). It only writes a note; the run read does not change.
 */
export const TURN_RUN_APART = 0.1;

/** The notes beside every drafted turn (issues #251, #271): what a See-through depth is, where it misleads, and that the two runs' axes are not reconciled. */
export const TURN_DEPTH_CAVEAT: readonly string[] = [
  "turn: depth is the See-through layer's median, a carrier's read from the run its part was assembled from and a rider's (eye group, nose, mouth) taken from the face; a seated or forward-reaching limb can read further back than it is (trailer legwear 0.770 sits behind the pivot)",
  "turn: the two runs' depth axes are not reconciled — a linear map cannot reconcile them, since the runs order the shared layers differently (parts#271)",
];

/** The proposal with `turn` written after `motion` and `notes` extended; the proposal itself when `turn` is null. */
export function withTurn(p: Proposal, draft: { turn: (TurnSpec & { pivot: number; depths: Record<string, number> }) | null; notes: string[] }): Proposal {
  // Issue #349: a part a limb takes is not made; each of its limb parts carries its depth instead.
  let turn = draft.turn;
  if (turn !== null && p.limbs !== undefined) {
    const depths: Record<string, number> = {};
    const into = new Map<string, string[]>();
    for (const l of Object.values(p.limbs)) for (const sg of l.segments) into.set(sg.from, [...(into.get(sg.from) ?? []), sg.part]);
    for (const [part, d] of Object.entries(turn.depths)) {
      const parts = into.get(part);
      if (parts === undefined) depths[part] = d;
      else for (const q of parts) depths[q] = d;
    }
    turn = { ...turn, pivot: turn.pivot, depths };
  }
  return { bones: p.bones, meshes: p.meshes, regions: p.regions, ...(p.limbs === undefined ? {} : { limbs: p.limbs }), ...(p.motion_seams === undefined ? {} : { motion_seams: p.motion_seams }), motion: p.motion, ...(p.constraints === undefined ? {} : { constraints: p.constraints }), ...(turn === null ? {} : { turn }), proposed_rig_scale: p.proposed_rig_scale, notes: [...p.notes, ...draft.notes] };
}

// ---------------------------------------------------------------------------
// the parts, as masks
// ---------------------------------------------------------------------------

/** The assembled parts: `parts.json` plus `parts/<name>.png` beside it, every part as a full-canvas mask. */
export class PartSet {
  readonly W: number;
  readonly H: number;
  readonly rigScale: number;
  readonly recs: readonly PartRecord[];
  readonly images: ReadonlyMap<string, Raster>;
  private readonly masks = new Map<string, Mask>();
  private preLimbs: PartSet | null = null;

  constructor(readonly manifest: PartsFile, images: ReadonlyMap<string, Raster>) {
    [this.W, this.H] = manifest.rig_size;
    this.rigScale = manifest.scale_rig_per_source;
    this.recs = manifest.parts;
    this.images = images;
  }

  /**
   * Parts whose `from` tag is exactly `tag`, optionally from one run, in
   * parts.json order. A `painting:` patch has no tag and is never one, and a
   * cut's piece (`cut_from`, issue #230) is not one either unless `pieces` is
   * set: it shares its base's layer, and a rule that runs once per part of a
   * tag would run for its base a second time — the same chains named twice.
   */
  byTag(tag: string, run?: 'full' | 'head', pieces = false): PartRecord[] {
    return this.recs.filter((p) => {
      const [r, t] = splitFrom(p.from);
      return r !== PAINTING_RUN && t === tag && (run === undefined || r === run) && (pieces || p.cut_from === undefined);
    });
  }

  /**
   * The layers more than one part holds with no `cut_from` to tell the piece
   * from its base: a `parts.json` an `assemble` before 1.6.0 wrote with
   * `assemble.cuts`. parts.json is in draw order and a piece drawn `"back"`
   * comes before its base, so which part takes the layer's rule cannot be
   * read off the file. Each entry is the layer and its parts, in file order.
   */
  unmarkedShares(): Array<{ from: string; parts: string[] }> {
    const by = new Map<string, string[]>();
    for (const p of this.layered()) if (p.cut_from === undefined && p.limb === undefined) by.set(p.from, [...(by.get(p.from) ?? []), p.name]);
    return [...by.entries()].filter(([, names]) => names.length > 1).map(([from, parts]) => ({ from, parts }));
  }

  /**
   * Issue #440: limb records (`r.limb !== undefined`) that cannot be reassembled
   * into their pre-limb source parts (`r.limb.of`) — a limb part handed to
   * `propose` on its own or with an incomplete segment chain (fewer than two
   * segments, a segment index missing from `0..n-1`, a lower segment without
   * its `cap` record, or the source part `of` still present beside the limb
   * parts). When every limb in `parts.json` is complete, returns `[]` and
   * {@link beforeLimbs} reconstructs the pre-limb part set.
   */
  standaloneLimbParts(): PartRecord[] {
    const limbed = this.recs.filter((r) => r.limb !== undefined);
    if (limbed.length === 0) return [];
    const nonLimbNames = new Set(this.recs.filter((r) => r.limb === undefined).map((r) => r.name));
    const byLimb = new Map<string, PartRecord[]>();
    for (const r of limbed) {
      const l = r.limb as NonNullable<PartRecord['limb']>;
      byLimb.set(l.name, [...(byLimb.get(l.name) ?? []), r]);
    }
    const badLimbs = new Set<string>();
    const badOf = new Set<string>();
    for (const [name, segs] of byLimb) {
      const sorted = [...segs].sort((a, b) => (a.limb?.segment ?? 0) - (b.limb?.segment ?? 0));
      const complete =
        sorted.length >= 2 &&
        sorted.every((s, i) => {
          const l = s.limb as NonNullable<PartRecord['limb']>;
          return l.segment === i && (i === 0 ? l.cap === undefined : l.cap !== undefined) && !nonLimbNames.has(l.of);
        });
      if (!complete) {
        badLimbs.add(name);
        for (const s of segs) badOf.add((s.limb as NonNullable<PartRecord['limb']>).of);
      }
    }
    return limbed.filter((r) => {
      const l = r.limb as NonNullable<PartRecord['limb']>;
      return badLimbs.has(l.name) || badOf.has(l.of);
    });
  }

  /**
   * Issue #440: when `parts.json` came from an `assemble` run with `config.limbs`
   * (every limb complete, {@link standaloneLimbParts} empty), reconstruct the
   * pre-limb part set so `propose`, `draftTurn`, `checkProposal` and
   * `checkBasis` read the whole layer each limb took in a single run. Without
   * limb records (or when a standalone limb part will be refused by
   * `PROPOSE_LIMB_PARTS`), returns `this`.
   */
  beforeLimbs(): PartSet {
    if (this.preLimbs !== null) return this.preLimbs;
    if (!this.recs.some((r) => r.limb !== undefined) || this.standaloneLimbParts().length > 0) {
      this.preLimbs = this;
      return this;
    }
    const segsByOf = new Map<string, PartRecord[]>();
    const segByLimb = new Map<string, PartRecord>();
    for (const r of this.recs) {
      if (r.limb === undefined) continue;
      segsByOf.set(r.limb.of, [...(segsByOf.get(r.limb.of) ?? []), r]);
      segByLimb.set(`${r.limb.name}:${r.limb.segment}`, r);
    }
    const buildOf = (ofName: string): { rec: PartRecord; raster: Raster } => {
      const segs = segsByOf.get(ofName) as PartRecord[];
      const union = new Uint8Array(this.W * this.H);
      for (const s of segs) {
        const m = this.alpha(s);
        const l = s.limb as NonNullable<PartRecord['limb']>;
        const up = l.segment > 0 ? segByLimb.get(`${l.name}:${l.segment - 1}`) : undefined;
        const dropUpperCap = up !== undefined && up.limb?.of !== ofName && (l.cap?.upper_px ?? 0) > 0 && (l.cap?.layer_px ?? 0) === 0 ? this.alpha(up) : null;
        const box = l.cap?.box;
        for (let y = s.y; y < s.y + s.h; y++) {
          for (let x = s.x; x < s.x + s.w; x++) {
            const p = y * this.W + x;
            if (!m.data[p]) continue;
            if (dropUpperCap !== null && box !== undefined && x >= box[0] && x < box[0] + box[2] && y >= box[1] && y < box[1] + box[3] && dropUpperCap.data[p]) continue;
            union[p] = 1;
          }
        }
      }
      let x0 = this.W;
      let y0 = this.H;
      let x1 = -1;
      let y1 = -1;
      let opaquePx = 0;
      for (let y = 0; y < this.H; y++) {
        for (let x = 0; x < this.W; x++) {
          if (!union[y * this.W + x]) continue;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
          opaquePx++;
        }
      }
      const first = segs[0];
      if (x1 < x0) {
        x0 = first.x;
        y0 = first.y;
        x1 = first.x + first.w - 1;
        y1 = first.y + first.h - 1;
      }
      const w = x1 - x0 + 1;
      const h = y1 - y0 + 1;
      const raster = newRaster(w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (union[(y0 + y) * this.W + x0 + x]) raster.data[(y * w + x) * 4 + 3] = 255;
        }
      }
      const sum = (f: (r: PartRecord) => number): number => segs.reduce((acc, r) => acc + f(r), 0);
      const hasVis = segs.every((r) => r.visible_px !== undefined && r.occluded_px !== undefined);
      const rec: PartRecord = {
        name: ofName,
        from: first.from,
        ...(first.cut_from === undefined ? {} : { cut_from: first.cut_from }),
        x: x0,
        y: y0,
        w,
        h,
        opaque_px: opaquePx,
        ...(hasVis ? { visible_px: sum((r) => r.visible_px as number), occluded_px: sum((r) => r.occluded_px as number) } : {}),
        projected_core_px: sum((r) => r.projected_core_px),
        source_px_taken: sum((r) => r.source_px_taken),
        ...(segs.some((r) => r.visible_not_projected_px !== undefined) ? { visible_not_projected_px: sum((r) => r.visible_not_projected_px ?? 0) } : {}),
        refused_drift_px: sum((r) => r.refused_drift_px),
        merged_px: sum((r) => r.merged_px),
        seam_override_px: sum((r) => r.seam_override_px),
      };
      return { rec, raster };
    };
    const recs: PartRecord[] = [];
    const images = new Map<string, Raster>();
    const emittedOf = new Set<string>();
    for (const r of this.recs) {
      if (r.limb === undefined) {
        recs.push(r);
        const im = this.images.get(r.name);
        if (im !== undefined) images.set(r.name, im);
        continue;
      }
      const seg0 = segByLimb.get(`${r.limb.name}:0`) as PartRecord;
      const rootOf = (seg0.limb as NonNullable<PartRecord['limb']>).of;
      if (emittedOf.has(rootOf)) continue;
      const groupLimbs = new Set(
        this.recs.filter((q) => q.limb !== undefined && q.limb.segment === 0 && q.limb.of === rootOf).map((q) => (q.limb as NonNullable<PartRecord['limb']>).name),
      );
      const minSegByOf = new Map<string, number>();
      for (const q of this.recs) {
        if (q.limb === undefined || !groupLimbs.has(q.limb.name)) continue;
        const prev = minSegByOf.get(q.limb.of);
        if (prev === undefined || q.limb.segment < prev) minSegByOf.set(q.limb.of, q.limb.segment);
      }
      const orderedOfs = [...minSegByOf.entries()].sort((a, b) => a[1] - b[1]).map(([n]) => n);
      for (const ofName of orderedOfs) {
        if (emittedOf.has(ofName)) continue;
        emittedOf.add(ofName);
        const built = buildOf(ofName);
        recs.push(built.rec);
        images.set(ofName, built.raster);
      }
    }
    this.preLimbs = new PartSet({ rig_size: [this.W, this.H], scale_rig_per_source: this.rigScale, ghost_px: {}, parts: recs }, images);
    return this.preLimbs;
  }

  /** The See-through parts: every part but the `painting:` patches. */
  layered(): PartRecord[] {
    return this.recs.filter((p) => splitFrom(p.from)[0] !== PAINTING_RUN);
  }

  /** `byTag(tag, 'head') or byTag(tag)`: the head run's layer when it has one. */
  headFirst(tag: string): PartRecord[] {
    const head = this.byTag(tag, 'head');
    return head.length > 0 ? head : this.byTag(tag);
  }

  /** Full-canvas mask of a part: its PNG's alpha above 8, placed at its box. */
  alpha(p: PartRecord): Mask {
    const cached = this.masks.get(p.name);
    if (cached !== undefined) return cached;
    const im = this.images.get(p.name) as Raster;
    const m = newMask(this.W, this.H);
    for (let y = 0; y < p.h; y++) {
      for (let x = 0; x < p.w; x++) m.data[(p.y + y) * this.W + p.x + x] = im.data[(y * p.w + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE ? 1 : 0;
    }
    this.masks.set(p.name, m);
    return m;
  }
}

/**
 * Read `parts.json` and every PNG it names. A PNG that is absent, or whose size
 * is not its record's box, is refused by name — the reference would have
 * crashed on the second and read garbage on neither.
 */
export function readPartSet(dir: string): PartSet {
  const file = readParts(join(dir, 'parts.json'));
  const problems: Problem[] = [];
  const images = new Map<string, Raster>();
  for (const p of file.parts) {
    const png = join(dir, partImageReference(p).path);
    if (!existsSync(png)) {
      problems.push({ code: 'PROPOSE_PNG_PRESENT', object: `part "${p.name}"`, detail: `${png} does not exist; parts.json names it` });
      continue;
    }
    const im = readPng(png);
    if (im.width !== p.w || im.height !== p.h) {
      problems.push({ code: 'PROPOSE_PNG_MATCHES_BOX', object: `part "${p.name}"`, detail: `parts/${p.name}.png is ${im.width}x${im.height}; its parts.json box is ${p.w}x${p.h}` });
      continue;
    }
    images.set(p.name, im);
  }
  refuseIfAny(problems);
  return new PartSet(file, images);
}

/**
 * Propose bones, meshes, regions and an idle from the parts. With `joints`
 * (`propose --keypoints`, issue #75), a joint the file gives a position is
 * used as given in place of the body-ratio rule for the bone it places, and
 * every joint the proposer could use gets one note saying how it was used or
 * which rule stood in. Bust landmarks are supplied separately through `bust`.
 * Their absence leaves the contour torso with a missing-landmarks note.
 */
export function propose(
  P: PartSet,
  joints?: RigJoints,
  wristSnap: number | null = null,
  gridRule: GridRule = DEFAULT_GRID_RULE,
  cloth: ClothRecipes | null = null,
  chainRule = true,
  bust: BustDraft = {},
): Proposal {
  return proposeWithBasis(P, joints, wristSnap, gridRule, cloth, chainRule, bust).proposal;
}

/**
 * {@link propose}, and beside the proposal what each bone it places rests on
 * (issue #86): recorded at each placement below, from the values that placed
 * it — no bone's value is touched by the recording, and `propose` returns the
 * same proposal, byte for byte, as before the record existed.
 *
 * `wristSnap` (`propose --wrist-snap`, issue #199) is read only with
 * `joints`: see {@link armsFromJoints}. `null` is the built-in tolerance
 * alone, and every value and note is the one written before it existed.
 */
export function proposeWithBasis(
  P: PartSet,
  joints?: RigJoints,
  wristSnap: number | null = null,
  gridRule: GridRule = DEFAULT_GRID_RULE,
  cloth: ClothRecipes | null = null,
  chainRule = true,
  bust: BustDraft = {},
): { proposal: Proposal; basis: ProposalBasis; draftLint: DraftLintFinding[] } {
  if (bust.noBust !== undefined && (bust.noBust.trim().length === 0 || bust.landmarks !== undefined)) {
    throw new PartsError([{ code: 'PROPOSE_BUST_INPUT', object: 'bust draft', detail: 'give either landmarks or a non-blank noBust reason, not both' }]);
  }
  if (bust.landmarks !== undefined) readBustLandmarks(bust.landmarks);
  // Issue #230: a piece is not given its base's rule a second time, which
  // needs to know which part is the piece. A file that cannot say is refused
  // here, and only here: every other reader of parts.json still takes it.
  refuseIfAny(
    P.unmarkedShares().map(({ from, parts }) => ({
      code: 'PROPOSE_CUT_FROM_RECORDED',
      object: `parts ${parts.map((n) => `"${n}"`).join(', ')} (${from})`,
      detail: `share one layer and none of them records cut_from, so which is the plan part and which the piece an assemble.cuts entry took cannot be read off parts.json (it is in draw order, and a piece drawn "back" comes before its base); re-run assemble (1.6.0+) to record cut_from`,
    })),
  );
  // Issue #349, #440: limbs are drafted from the parts before their cut — a complete assemble with config.limbs
  // reconstructs its pre-limb parts here in the same run; a standalone or incomplete limb part handed to propose
  // on its own is refused by name.
  const sleevePartProblem = (tag: SleeveClothTarget, detail: string): never => {
    throw new PartsError([{ code: 'PROPOSE_CLOTH_PART', object: `config.cloth.${JSON.stringify(tag)}.part`, detail }]);
  };
  for (const tag of CLOTH_TARGETS.filter(isSleeveCloth)) {
    const part = cloth?.[tag]?.part;
    if (typeof part !== 'string') continue;
    const cut = P.recs.find((record) => record.limb !== undefined && (record.name === part || record.limb.of === part));
    if (cut !== undefined) sleevePartProblem(tag, `names "${part}", whose art belongs to joint-cut limb "${cut.limb?.name}"; a Form 1 sleeve carrier is required`);
  }
  const limbed = P.standaloneLimbParts();
  refuseIfAny(
    limbed.length === 0
      ? []
      : [
          {
            code: 'PROPOSE_LIMB_PARTS',
            object: `parts ${limbed.map((r) => `"${r.name}"`).join(', ')}`,
            detail: `were cut at their joints by config.limbs (from ${[...new Set(limbed.map((r) => `"${(r.limb as NonNullable<PartRecord['limb']>).of}"`))].join(', ')}), and propose drafts the limbs from the whole layer each limb takes; hand propose the complete assemble output (every segment of each limb, with its cap record) so the source part can be reconstructed in one run, or assemble with config.limbs left out — or read the config's bones with propose --from-config`,
          },
        ],
  );
  P = P.beforeLimbs();
  const bones: BoneEntry[] = [];
  const records: BoneBasis[] = [];
  /** Issue #349: the limbs `--keypoints` drafts, and the parts they take (not made, so not given a mesh or a region). */
  const limbs: Record<string, Limb> = Object.create(null) as Record<string, Limb>;
  /** Issue #517: the ankles left uncut because they lie off their leg's art — LINT lines, handed back beside the proposal. */
  const jointsOffArt: LimbJointOffArtFinding[] = [];
  const consumed = new Set<string>();
  // No prototype: a part may be named anything file-safe, "__proto__" included.
  const meshes = Object.create(null) as Record<string, MeshSpec>;
  const regions = Object.create(null) as Record<string, string>;
  const tracks: Array<ProposedSingleTrack | ProposedChainTrack> = [];
  const notes: string[] = [];

  // The face part's box, or with none one derived from the head run's hair
  // and neck (issue #76), said in the first note.
  const faceBox = faceBoxOf(P);
  const [fx0, fy0, fw, fh] = faceBox.box;
  if (faceBox.note !== null) notes.push(faceBox.note);
  const ew: Record<'r' | 'l', PartRecord | null> = { r: P.byTag('eyewhite-r')[0] ?? null, l: P.byTag('eyewhite-l')[0] ?? null };
  const eyes = new Map<'r' | 'l', [number, number]>();
  for (const s of ['r', 'l'] as const) {
    const p = ew[s];
    if (p !== null) eyes.set(s, center(p));
  }
  const axis = eyes.size === 2 ? ((eyes.get('r') as [number, number])[0] + (eyes.get('l') as [number, number])[0]) / 2 : fx0 + fw / 2;
  const eyeY = eyes.size > 0 ? npMean([...eyes.values()].map((e) => e[1])) : fy0 + 0.5 * fh;
  const eyeParts = (['r', 'l'] as const).flatMap((s) => (ew[s] === null ? [] : [(ew[s] as PartRecord).name]));
  const torsoParts = P.layered().filter((p) => (TORSO_TAGS as readonly string[]).includes(splitFrom(p.from)[1]));
  const frame: Record<FrameKey, FrameBasis> = {
    face_box: { rule: faceBox.note === null ? `the box of ${faceBox.parts[0]}, the face part` : "derived from the head run's hair and neck by the measured ratios (the first note)", parts: faceBox.parts },
    eye_axis: eyes.size === 2 ? { rule: "half way between the centres of the two eyewhites' boxes", parts: eyeParts } : { rule: 'the centre x of the face box (there are not two eyewhites)', parts: faceBox.parts },
    eye_line: eyes.size > 0 ? { rule: "the mean y of the eyewhites' box centres", parts: eyeParts } : { rule: 'half way down the face box (no eyewhite)', parts: faceBox.parts },
    figure: { rule: "the first and last rows holding any layered part's pixel", parts: P.layered().map((p) => p.name) },
    torso: { rule: `per row, the leftmost and rightmost pixel of the layers tagged ${TORSO_TAGS.join(', ')}`, parts: torsoParts.map((p) => p.name) },
  };
  // A joint as the file declared it, for the record.
  const jointRef = (n: KeypointName): BasisJoint => {
    const j = (joints as RigJoints).joints[n];
    return { name: n, state: j.state, listed: j.listed, score: j.score, at: j.at as [number, number] };
  };
  // Python's `v or fallback`, with the stand-in said when it is taken.
  const orSaid = (v: number | null, fallback: number, why: string, sink: { fallback: string | null }): number => {
    if (v === null || v === 0) sink.fallback = why;
    return or(v, fallback);
  };
  const chin = fy0 + fh;
  const head: [number, number] = [axis, fy0 + 0.88 * fh];
  const neckp = P.headFirst('neck');
  let neckY = neckp.length > 0 ? (chin + neckp[0].y + neckp[0].h) / 2 : chin + 0.12 * fh;
  // Issue #75: an observed neck joint is the neck bone, used as given; the
  // rule's y is replaced by the joint's everywhere the rules read the neck.
  const at = (n: KeypointName): [number, number] | null => (joints === undefined ? null : joints.joints[n].at);
  const neckRule = neckp.length > 0 ? `half way from the chin to the bottom of ${neckp[0].name}, on the eye axis` : '0.12 face heights below the chin, on the eye axis';
  const neckJ = at('neck');
  let neckAt: [number, number] = [axis, neckY];
  let neckWhy =
    neckp.length > 0
      ? placement('ratio', `half way from the chin (the face box's bottom) to the bottom of ${neckp[0].name}, on the eye axis`, { parts: [neckp[0].name], frame: ['face_box', 'eye_axis'], constants: [konst('share_chin_to_neck_bottom', 0.5)] })
      : placement('ratio', "0.12 face heights below the chin (the face box's bottom), on the eye axis", { frame: ['face_box', 'eye_axis'], constants: [konst('face_heights_below_chin', 0.12)], fallback: 'no neck part' });
  if (neckJ !== null) {
    neckAt = neckJ;
    neckY = neckJ[1];
    neckWhy = placement('joint', `the neck joint, ${usedAs((joints as RigJoints).joints.neck)}`, { joints: [jointRef('neck')] });
  }
  const bw = P.byTag('bottomwear');
  const tw = P.byTag('topwear');
  const { top: ftop, bot: fbot } = figureExtent(P);
  const torso = torsoRows(P);
  const shoulders = shoulderOf(torso, neckY, fh);
  let hip: [number, number];
  let hipRule = '';
  let hipWhy: Placement;
  const rHipJ = at('r_hip');
  const lHipJ = at('l_hip');
  const hipFromJoints = rHipJ !== null && lHipJ !== null;
  if (rHipJ !== null && lHipJ !== null) {
    hip = [(rHipJ[0] + lHipJ[0]) / 2, (rHipJ[1] + lHipJ[1]) / 2];
    hipWhy = placement('joint', 'the midpoint of the r_hip and l_hip joints — a point between two joints, not a joint', { joints: [jointRef('r_hip'), jointRef('l_hip')] });
  } else if (bw.length > 0 && bw[0].y + 0.14 * fh >= ftop + HIP_MIN_FRACTION * (fbot - ftop)) {
    hip = [bw[0].x + bw[0].w / 2, bw[0].y + 0.14 * fh];
    hipRule = `the top of ${bw[0].name} (bottomwear) + 0.14 face heights`;
    hipWhy = placement('ratio', `the top of ${bw[0].name} (bottomwear) + 0.14 face heights, at the centre x of its box`, { parts: [bw[0].name], frame: ['face_box'], constants: [konst('face_heights_below_top', 0.14)] });
  } else {
    if (bw.length > 0) {
      // A long under-robe starts at the collar: its top edge is not the waist.
      const limit = ftop + HIP_MIN_FRACTION * (fbot - ftop);
      notes.push(
        `hip: ${bw[0].name} (${bw[0].from}) starts at y=${bw[0].y}, so its top + 0.14 face heights (y=${pyFixed(bw[0].y + 0.14 * fh, 0)}) is above ${HIP_MIN_FRACTION} of the figure height (y=${pyFixed(limit, 0)}, figure y ${ftop}..${fbot}): its top edge is not the waist`,
      );
    }
    const waist = shoulders === null ? null : waistOf(torso, shoulders, ftop + 0.5 * (fbot - ftop));
    if (shoulders !== null && waist !== null) {
      hip = [waist.cx, waist.y + 0.14 * fh];
      hipRule = 'the waist (the narrowest torso row) + 0.14 face heights';
      hipWhy = placement('ratio', "the waist — the narrowest torso row from the shoulder line (the widest torso row within one face height below the neck) down to the figure's middle — + 0.14 face heights, at that row's centre x", {
        bones: ['neck'],
        frame: ['torso', 'figure', 'face_box'],
        constants: [konst('face_heights_below_waist', 0.14), konst('waist_max_of_shoulders', WAIST_MAX_OF_SHOULDERS)],
      });
      notes.push(`hip from the waist: silhouette narrowest at y=${waist.y} (width ${waist.width} px, shoulders ${shoulders.width} px at y=${shoulders.y}), hip 0.14 face heights below it`);
    } else if (bw.length === 0) {
      hip = [axis, ftop + 0.32 * (fbot - ftop)];
      hipRule = '0.32 of the figure height, on the eye axis (no bottomwear; no waist found)';
      hipWhy = placement('ratio', '0.32 of the figure height below its top row, on the eye axis', { frame: ['figure', 'eye_axis'], constants: [konst('of_figure_height', 0.32)], fallback: 'no bottomwear part' });
      notes.push('no bottomwear: hip from 0.32 of figure height');
    } else {
      hip = [axis, ftop + 0.32 * (fbot - ftop)];
      hipRule = '0.32 of the figure height, on the eye axis (no waist found)';
      hipWhy = placement('ratio', '0.32 of the figure height below its top row, on the eye axis', { frame: ['figure', 'eye_axis'], constants: [konst('of_figure_height', 0.32)], fallback: 'no waist found' });
      const why =
        shoulders === null
          ? `no torso layer (${TORSO_TAGS.join(', ')}) in the shoulder band y ${pyFixed(neckY, 0)}..${pyFixed(neckY + fh, 0)}`
          : `the silhouette never narrows to ${WAIST_MAX_OF_SHOULDERS} of the shoulders (${shoulders.width} px at y=${shoulders.y}) above the figure's middle, y=${pyFixed(ftop + 0.5 * (fbot - ftop), 0)}`;
      notes.push(`hip from 0.32 of figure height (no waist found: ${why})`);
    }
  }
  // The chest keeps its rule, half way from the neck to the hip; when either
  // end is a joint the half way is taken along the line between them, not
  // down the screen, because the torso need not be upright.
  const chestAlong = neckJ !== null || hipFromJoints;
  const chest: [number, number] = chestAlong ? [(neckAt[0] + hip[0]) / 2, (neckAt[1] + hip[1]) / 2] : [hip[0], neckY + 0.5 * (hip[1] - neckY)];
  if (!hipFromJoints && bw.length === 0) {
    // Lint reads the rounded bone origins in the draft.
    const hipRow = rnd(hip)[1];
    const chestRow = rnd(chest)[1];
    const limit = ftop + HIP_MIN_FRACTION * (fbot - ftop);
    if (hip[1] <= neckY || hipRow <= chestRow || hipRow < limit) {
      refuseIfAny([{
        code: 'PROPOSE_HIP_PLACEMENT',
        object: 'bone "hip"',
        detail: `${hipRule} put hip at y=${hip[1]} and neck is at y=${neckY}; the draft rounds hip to y=${hipRow} and chest to y=${chestRow}. The hip must be below the neck and draft chest, with a draft y of at least ${limit} (${HIP_MIN_FRACTION} of the figure height). Give --keypoints with hip joints, or a bottomwear part`,
      }]);
    }
  }
  // Issue #243: on that same line, neck -> hip, the trunk parts' fixed segments are laid too (neck, topwear,
  // bottomwear; {@link trunkSegments}), not down the screen through the bones' x. Without a joint at either end,
  // today's verticals; with the two ends on one point the line has no direction, and a note says the verticals stay.
  const trunk = chestAlong ? trunkLineOf(neckAt, hip) : null;
  if (chestAlong && trunk === null) {
    notes.push(`trunk segments: neck and hip are one point, ${fmtAt(hip)}, so neck -> hip declares no line; the trunk parts' segments are drafted down the screen, as without keypoints`);
  }
  // Each placement hands its basis with its value: one record per bone, in the order the bones are written.
  const B = (name: string, parent: string, at: readonly [number, number], why: Placement, tip?: readonly [number, number], tipWhy?: Placement): void => {
    bones.push(tip === undefined ? { name, parent, at: rnd(at) } : { name, parent, at: rnd(at), tip: rnd(tip) });
    records.push({ bone: name, entry: name, origin: why, tip: tipWhy ?? null });
  };
  const C = (chain: string, parent: string, pts: ReadonlyArray<readonly [number, number]>, tip: readonly [number, number], why: readonly Placement[], tipWhy: Placement): void => {
    bones.push({ chain, parent, points: pts.map(rnd), tip: rnd(tip) });
    pts.forEach((_, k) => records.push({ bone: `${chain}${k}`, entry: chain, origin: why[k], tip: k === pts.length - 1 ? tipWhy : null }));
  };
  // Issue #364: the trees a cloth recipe drafts, their constraints, and the tags it was used on.
  const clothConstraints: ConfigConstraint[] = [];
  const clothUsed = new Set<ClothTarget>();
  /** Issue #518: each part a recipe meshes, by the target whose recipe drafted its mesh. */
  const clothMeshed = new Map<string, ClothTarget>();
  const clothHeld = new Map<string, { tag: ClothTarget; trunks: TreeChain[] }>();
  const multiPartClaimed = new Set<string>();
  const recipeOf = (tag: ClothTarget): ClothRecipe | null => cloth?.[tag] ?? null;
  const declaredPartsOf = (tag: ClothTarget): { field: 'parts' | 'part'; list: PartRecord[] } | null => {
    const rcp = recipeOf(tag);
    if (rcp === null) return null;
    const raw = rcp.parts !== undefined ? { field: 'parts' as const, names: rcp.parts } : Array.isArray(rcp.part) ? { field: 'part' as const, names: rcp.part } : null;
    if (raw === null) return null;
    const object = `config.cloth.${JSON.stringify(tag)}.${raw.field}`;
    const list: PartRecord[] = [];
    for (const name of raw.names) {
      const q = P.recs.find((x) => x.name === name);
      if (q === undefined) {
        throw new PartsError([{ code: 'PROPOSE_CLOTH_PART', object, detail: `names "${name}", which is no part in parts.json; every part in the list must exist in parts.json` }]);
      }
      if (splitFrom(q.from)[0] === PAINTING_RUN) {
        throw new PartsError([{ code: 'PROPOSE_CLOTH_PART', object, detail: `names "${name}", from ${q.from}; a painting patch has no layer tag and cannot be part of a cloth tree` }]);
      }
      list.push(q);
    }
    return { field: raw.field, list };
  };
  const T = (p: PartRecord | readonly PartRecord[], tag: ClothTarget, r: ClothRecipe, input: TreeInput, rootJoint?: KeypointName): TreeChain[] => {
    const partNames = Array.isArray(p) ? p.map((x) => x.name) : [(p as PartRecord).name];
    const trees = draftTrees(input, r);
    if (r.extent !== undefined) {
      const object = `config.cloth.${JSON.stringify(tag)}.extent`;
      if (trees.length === 0) {
        throw new PartsError([{ code: 'PROPOSE_CLOTH_EXTENT', object, detail: `is ${r.extent}; "${partNames.join(', ')}" has no resolved root-to-tip span` }]);
      }
      for (const tree of trees) {
        const path = [...tree.points, tree.tip];
        for (let i = 1; i < path.length; i++) {
          if (path[i][1] <= path[i - 1][1]) {
            throw new PartsError([{ code: 'PROPOSE_CLOTH_EXTENT', object, detail: `is ${r.extent}; ${tree.chain} link ${i - 1} has no downward span after rounding rows ${path[i - 1][1]} and ${path[i][1]}` }]);
          }
        }
      }
      const byChain = new Map(trees.map((tree) => [tree.chain, tree]));
      const fractions = trees.filter((tree) => tree.last.some(Boolean)).map((tree) => {
        const parent = tree.parent === input.parent ? tree : byChain.get(tree.parent.slice(0, tree.parent.lastIndexOf('_') + 1)) ?? tree;
        return `${tree.chain} ${roundTo((tree.tip[1] - parent.points[0][1]) / (tree.tip[1] - input.rootY), 6)}`;
      });
      notes.push(`${partNames.join(', ')}: ${object} ${r.extent} sets the tree roots from the free end; fractions after row rounding: ${fractions.join(', ')}`);
    }
    const constants = [konst('cloth_chains', input.masses !== undefined ? input.masses.length : (r.chains ?? RECIPE_BACK_HAIR_CHAINS)), konst('cloth_links', r.links), konst('length_ratio', roundTo(r.length_ratio ?? RECIPE_LENGTH_RATIO, 6))];
    const refs = { parts: partNames, bones: [input.parent], constants, ...(rootJoint === undefined ? {} : { joints: [jointRef(rootJoint)] }) };
    for (const t of trees) {
      C(
        t.chain,
        t.parent,
        t.points,
        t.tip,
        t.why.map((w) => placement(rootJoint === undefined ? 'mask' : 'joint', w, refs)),
        placement('mask', t.tipWhy, { parts: partNames, bones: [input.parent], constants }),
      );
    }
    clothUsed.add(tag);
    return trees;
  };
  B('hip', 'root', hip, hipWhy);
  B(
    'chest',
    'hip',
    chest,
    placement('derived', chestAlong ? 'half way from neck to hip, along the line between them' : "at hip's x, half way from neck's y down to hip's y", { bones: ['neck', 'hip'], constants: [konst('share_neck_to_hip', 0.5)] }),
  );
  B('neck', 'chest', neckAt, neckWhy);
  B('head', 'neck', head, placement('ratio', '0.88 face heights below the top of the face box, on the eye axis', { frame: ['face_box', 'eye_axis'], constants: [konst('face_heights_below_top', 0.88)] }));
  for (const s of ['r', 'l'] as const) {
    const e = eyes.get(s);
    if (e !== undefined) {
      B(`eye_${s}`, 'head', e, placement('mask', `the centre of ${(ew[s] as PartRecord).name}'s box`, { parts: [(ew[s] as PartRecord).name] }));
      // The reference keyed this by the literal "eyewhite_<s>"; keyed by the
      // part's own name it is the same entry whenever that is the name, and
      // not a region for a part that does not exist when it is not.
      regions[(ew[s] as PartRecord).name] = `eye_${s}`;
    }
  }
  // Brows by POSITION, not by tag: the head run has swapped the two brow tags
  // and lost one side, and a tag-bound brow bone then sits on the other eye.
  const browOf = new Map<string, string>();
  const bySide = new Map<'r' | 'l', PartRecord[]>();
  for (const b of [...P.byTag('eyebrow-r'), ...P.byTag('eyebrow-l')]) {
    const side = center(b)[0] < axis ? 'r' : 'l';
    if (!bySide.has(side)) bySide.set(side, []);
    (bySide.get(side) as PartRecord[]).push(b);
    browOf.set(b.name, `brow_${side}`);
    if (splitFrom(b.from)[1] !== `eyebrow-${side}`) notes.push(`${b.name} (${b.from}) sits on the ${side} side of the eye axis: bound to brow_${side}`);
  }
  for (const s of ['r', 'l'] as const) {
    const group = bySide.get(s);
    if (group !== undefined) {
      const cs = group.map(center);
      B(
        `brow_${s}`,
        'head',
        [npMean(cs.map((c) => c[0])), npMean(cs.map((c) => c[1]))],
        placement('mask', `the mean of the box centres of the eyebrow parts on the ${s} side of the eye axis`, { parts: group.map((p) => p.name), frame: ['eye_axis'] }),
      );
    }
  }
  const mouth = P.headFirst('mouth');
  if (mouth.length > 0) {
    // The centroid of the biggest blob: stray pixels inflate the box.
    const cc = connectedComponents(P.alpha(mouth[0]), 8);
    if (cc.count > 1) {
      let best = 1;
      for (let i = 2; i < cc.count; i++) if (cc.stats[i].area > cc.stats[best].area) best = i;
      B('mouth', 'head', [cc.stats[best].cx, cc.stats[best].cy], placement('mask', `the centroid of the biggest 8-connected blob of ${mouth[0].name}`, { parts: [mouth[0].name] }));
    } else B('mouth', 'head', center(mouth[0]), placement('mask', `the centre of ${mouth[0].name}'s box`, { parts: [mouth[0].name], fallback: 'its mask has no opaque pixel, so no blob' }));
  }
  // Issue #250: the head's frame, read off the head run once, written as notes. The bar is the line through the eye
  // bones' origins as written here: the one roll the rig turns the face bones to (src/headframe.ts).
  notes.push(...headFrameNotes(P, bones));
  // An eye bone comes only from an eyewhite (EYE_GROUP_TAGS). An iris or a
  // lash on a side with none has no eye bone to ride, and writing its region
  // as `eye_<s>` anyway named a bone that does not exist — refused by the
  // loader as the symptom (`config.regions.<part> — is "eye_r"`), never the
  // cause (issue #45). Such a part rides `head` — the bone the eye bone would
  // hang from and the one the face beside it already rides — so no value is
  // invented, the proposal stays one a person can correct, and the note names
  // the cause.
  const eyeless: string[] = [];
  const eyelessSides = new Set<'r' | 'l'>();
  for (const p of P.layered()) {
    // A cut's piece takes no tag's role (issue #230): it falls to the trunk rule below, which says so.
    if (p.cut_from !== undefined) continue;
    const t = splitFrom(p.from)[1];
    let role: string | undefined = TAG_REGION[t];
    if (browOf.has(p.name)) role = browOf.get(p.name);
    const side = role === 'eye_r' ? 'r' : role === 'eye_l' ? 'l' : null;
    if (side !== null && !eyes.has(side)) {
      role = 'head';
      eyeless.push(`${p.name} (${p.from})`);
      eyelessSides.add(side);
    }
    if (role !== undefined) regions[p.name] = role;
  }
  if (eyeless.length > 0) {
    const sides = (['r', 'l'] as const).filter((s) => eyelessSides.has(s));
    notes.push(
      `no eyewhite part for ${sides.map((s) => `eye_${s}`).join(', ')} (looked for: ${sides.map((s) => `eyewhite-${s}`).join(', ')}): ${eyeless.join(', ')} ${eyeless.length === 1 ? 'is' : 'are'} placed on head as ${eyeless.length === 1 ? 'a region' : 'regions'}, rigid with the head and not blinking — an eye bone comes only from an eyewhite`,
    );
  }
  // A blink group rigc is handed must name a member (rigc refuses `group
  // "eyes" declares no members`), so a group with none is not written, and a
  // blink with no eyes is not written at all: a value with nothing to act on
  // would be invented. Each omission is a note naming the tags looked for.
  const eyeBonesProposed = (['r', 'l'] as const).filter((s) => eyes.has(s)).map((s) => `eye_${s}`);
  const browBonesProposed = (['r', 'l'] as const).filter((s) => bySide.has(s)).map((s) => `brow_${s}`);
  let blink: ProposedBlink | undefined;
  if (eyeBonesProposed.length === 0) {
    const brows = browBonesProposed.length === 0 ? '' : `; ${browBonesProposed.join(', ')} ${browBonesProposed.length === 1 ? 'is' : 'are'} placed and nothing drops ${browBonesProposed.length === 1 ? 'it' : 'them'}`;
    notes.push(`no blink: no eyewhite part (looked for: ${EYE_GROUP_TAGS.join(', ')}), so the blink's eyes group would name no bone${brows}`);
  } else {
    blink = browBonesProposed.length === 0 ? { t: 2.3, eyes: eyeBonesProposed, squash: 0.12 } : { t: 2.3, eyes: eyeBonesProposed, brows: browBonesProposed, squash: 0.12, brow_drop: 1.2 };
    const still = lashStills(P, ew, notes);
    if (Object.keys(still).length > 0) blink.still = still;
    if (browBonesProposed.length === 0) notes.push(`blink without brows: no eyebrow part (looked for: ${BROW_GROUP_TAGS.join(', ')}), so the blink has no brows group and no brow_drop`);
  }
  // Issue #252: the breath's travel is BREATH_FRACTION of the torso, not the reference's fixed 1.3 px amplitude; issue
  // #270: the torso is the neck -> hip run as the two bones are written above, not a garment's height. Its base stays
  // its amplitude (the chest rises from the setup pose and returns). The other three tracks are an angle and a ratio
  // and stay as drafted. A trunk of no length (neck and hip on one point) keeps the reference's amplitude, and a note.
  const writtenAt = (n: string): Point => (bones.find((b) => 'name' in b && b.name === n) as { at: Point }).at;
  const breath = breathTrack(writtenAt('neck'), writtenAt('hip'));
  notes.push(breath.note);
  tracks.push(
    breath.track,
    { bone: 'chest', prop: 'scalex', amp: 0.004, period: 4.0, phase: 0.0, base: 1.004 },
    { bone: 'head', prop: 'rotate', amp: 0.9, period: 4.0, phase: 0.12 },
    { bone: 'neck', prop: 'rotate', amp: 0.35, period: 4.0, phase: 0.08 },
  );

  // Issue #265: the figure's spacing unless the reference's rule is asked for; r is the part rule's either way.
  const fig = figureGrid(P.recs);
  const ownGrid = new Map<string, number>();
  const gridR = (p: PartRecord): [number, number] => {
    const [g, r] = partGrid(p);
    ownGrid.set(p.name, g);
    return [gridRule === 'part' ? g : Math.max(g, fig.grid), r];
  };

  const draft = {
    declaredPartsOf, P, axis, fh, recipeOf, gridR, T, clothConstraints, regions, meshes, clothMeshed,
    multiPartClaimed, notes, B, tracks, orSaid, C, bones,
  };
  draftHairAndAccessories({
    ...draft, neckY, eyeY, head, fx0, fw, clothUsed, chin,
  });

  // ---- neck mesh
  for (const p of P.headFirst('neck')) {
    const [g, r] = gridR(p);
    meshes[p.name] = {
      grid: g,
      r,
      segments: [
        trunk === null ? ['chest', rnd([axis, neckY + 18]), rnd([axis, chest[1]])] : ['chest', rnd(along(neckAt, trunk.u, 18)), rnd(chest)],
        ['head', rnd(head), rnd([axis, head[1] - 50])],
      ],
    };
  }

  const { lwTagged, figPart, figure, sleeveRule, armPlan, sleeveSides, skirtHints } = draftGarments({
    ...draft, PAINTING_RUN, sleevePartProblem, cloth, joints, hip, chest, neckAt, limbs, consumed, shoulders,
    wristSnap, chainRule, at, clothHeld, jointRef, bw, tw, trunk,
  });

  // ---- legs (issue #241)
  // Only with joints: a legwear part whose art holds the ankle of a leg whose hip, knee and ankle are all given is
  // meshed on a leg chain hip -> knee, tip at the ankle; without them no line below runs, and the part stays the
  // region the trunk rule gives it, its note unchanged. No idle track is written for a leg chain: the chain is
  // drafted whatever the pose, and a standing figure's legs are planted — whether they move is the scene's.
  const lw = lwTagged;
  // Issue #577: the figure layer's legs are the leg rule's, on that one part; its note is the figure note above.
  const legPlan =
    joints !== undefined && lw.length > 0
      ? legsFromJoints(P, lw, joints)
      : figPart !== null && figure !== null && figure.legs
        ? { chains: legsFromJoints(P, [figPart], joints as RigJoints).chains, notes: [], why: null }
        : null;
  if (legPlan !== null && legPlan.chains !== null) {
    for (const c of legPlan.chains) {
      const J = (joints as RigJoints).joints;
      const used = (n: KeypointName): Placement => placement('joint', `the ${n} joint, ${usedAs(J[n])}`, { joints: [jointRef(n)] });
      C(c.chain, 'hip', [c.hip, c.knee], c.ankle, [used(`${c.side}_hip`), used(`${c.side}_knee`)], used(`${c.side}_ankle`));
    }
    // Issue #349: each leg is a limb — the thigh on link 0 and the shin on link 1, cut at the knee, and the foot below
    // the ankle on a bone of its own that does not take the shin's rotation, so the shoe stays level (issue #348). The
    // thigh rides its link alone: no hip stub pins it.
    const fw = P.byTag('footwear', undefined, true).filter((q) => q.opaque_px > 500);
    const nearFoot = new Map(fw.map((q) => [q, dilate(P.alpha(q), 2 * WRIST_ON_PART_PX + 1)]));
    // The feet are drafted only when every leg's ankle lies on exactly one footwear part: a shoe layer holding both
    // shoes split between one leg's foot and no other would hand that leg the other shoe.
    const legChains = legPlan.chains;
    const feetOn = legChains.map((c) => fw.filter((q) => isOn(nearFoot.get(q) as Mask, c.ankle[0], c.ankle[1])));
    // Issue #517: and only when every ankle lies on its leg's art along its joint line, as assemble reads it — or the
    // config drafted here is one assemble refuses by ASSEMBLE_LIMB_JOINT_ON_ART. An ankle off it is LINTed, not moved.
    const offArt = fw.length > 0 && feetOn.every((on) => on.length === 1) ? anklesOffArt(P, legChains, feetOn.map((on) => on[0])) : [];
    jointsOffArt.push(...offArt);
    const feetBound = fw.length > 0 && feetOn.every((on) => on.length === 1) && offArt.length === 0;
    legChains.forEach((c, ci) => {
      const s = c.side as 'r' | 'l';
      const J = (joints as RigJoints).joints;
      const segs: Limb['segments'] = [
        { part: `thigh_${s}`, from: c.part.name, bone: `leg_${s}0` },
        { part: `shin_${s}`, from: c.part.name, bone: `leg_${s}1`, joint: 'knee' },
      ];
      regions[`thigh_${s}`] = `leg_${s}0`;
      regions[`shin_${s}`] = `leg_${s}1`;
      consumed.add(c.part.name);
      const on = feetOn[ci];
      let foot = '';
      if (feetBound) {
        B(`foot_${s}`, `leg_${s}1`, c.ankle, placement('joint', `the ${s}_ankle joint, ${usedAs(J[`${s}_ankle`])}`, { joints: [jointRef(`${s}_ankle`)] }));
        (bones[bones.length - 1] as { inherit?: string }).inherit = FOOT_INHERIT;
        segs.push({ part: `foot_${s}`, from: on[0].name, bone: `foot_${s}`, joint: 'ankle' });
        regions[`foot_${s}`] = `foot_${s}`;
        consumed.add(on[0].name);
        foot = `, and foot_${s}, ${on[0].name}'s share below the ankle, on bone foot_${s} at the ${s}_ankle joint under leg_${s}1 with inherit "${FOOT_INHERIT}" — the shoe keeps its setup angle while the leg turns (FEET_STAY_LEVEL)`;
      } else if (offArt.length > 0) {
        foot = `; no foot segment: ${offArt.map((f) => `${f.keypoint} at ${fmtAt(f.at)} lies on none of leg_${f.side}'s art within 1 px along its joint line (${offLineFigure(f.nearest)})`).join('; ')}, so assemble could not size the ankle's cap — every leg's ankle must lie on its leg's art for the feet to be drafted, and ${offArt.length === 1 ? 'its' : 'their'} LINT line${offArt.length === 1 ? ' says' : 's say'} how far off; move the ankle keypoint onto the art and re-run propose`;
      } else if (fw.length > 0) {
        const where = (k: number): string => {
          const o = feetOn[k];
          const g = legChains[k];
          if (o.length > 1) return `${g.side}_ankle lies on the art of ${o.length} footwear parts (${o.map((q) => q.name).join(', ')})`;
          if (o.length === 1) return `${g.side}_ankle lies on ${o[0].name}`;
          const d = fw.map((q) => ({ q, d: artDistance(P.alpha(q), g.ankle) })).sort((a, b) => a.d - b.d)[0];
          return `${g.side}_ankle at ${fmtAt(g.ankle)} lies on the art of no footwear part over 500 px within ${WRIST_ON_PART_PX} px — the nearest is ${d.q.name}, ${d.d} px from its art by the larger of the x and y gaps`;
        };
        foot = `; no foot segment: every leg's ankle must lie on exactly one footwear part for the feet to be drafted, and ${legChains.map((_, k) => where(k)).join('; ')} — move the ankle joint onto the shoe, or write the foot segment and its bone in config by hand`;
      } else foot = '; no foot segment: no footwear part is over 500 px';
      limbs[`leg_${s}`] = { segments: segs };
      notes.push(`limb leg_${s}: ${c.part.name} (${c.part.from}) is cut at the ${s}_knee joint into thigh_${s} on leg_${s}0 and shin_${s} on leg_${s}1, each rigid on its link with weight 1${foot}; the shin carries a cap past the knee`);
    });
    notes.push(...legPlan.notes);
  } else if (legPlan !== null && legPlan.why !== null) {
    notes.push(`${lw.map((p) => p.name).join(', ')}: no leg chain — ${legPlan.why}; the trunk rule places ${lw.length === 1 ? 'it' : 'them'}`);
  }

  // Issue #349: a part a limb takes is not made, so the rule that read its tag first (footwear rides root) gives it nothing.
  for (const name of consumed) {
    delete meshes[name];
    delete regions[name];
  }
  // Anything no rule claimed rides its nearest trunk bone rigidly, so the rig stage never meets an unassigned part.
  for (const p of P.recs) {
    if (!(p.name in meshes) && !(p.name in regions) && !consumed.has(p.name)) {
      const cy = center(p)[1];
      regions[p.name] = cy < neckY ? 'head' : cy < hip[1] ? 'chest' : 'hip';
      if (splitFrom(p.from)[0] === PAINTING_RUN) {
        notes.push(`${p.name} (${p.from}): a painting patch has no tag, so no rule -> region on ${regions[p.name]}, the nearest trunk bone; config.regions.${p.name} is the bone it rides`);
      } else if (isAuthorTag(splitFrom(p.from)[1])) {
        // Issue #256: no rule reads an author-made layer, and none is guessed for it.
        notes.push(`${p.name} (${p.from}): ${AUTHOR_NO_ROLE}; no rule reads it -> region on ${regions[p.name]}, the nearest trunk bone, until config.regions.${p.name} names the bone it rides`);
      } else if (p.cut_from !== undefined) {
        notes.push(
          `${p.name} (${p.from}): a piece an assemble.cuts entry took from ${p.cut_from}, so not given that layer's rule a second time (it would name ${p.cut_from}'s bones and chains again) -> region on ${regions[p.name]}, the nearest trunk bone; config.regions.${p.name} is the bone it rides, and a mesh in config.meshes is the author's to give it`,
        );
      } else notes.push(`${p.name} (${p.from}): no rule -> region on ${regions[p.name]}`);
    }
  }
  if (trunk !== null) {
    const laid = [...P.headFirst('neck'), ...tw, ...bw].filter((p) => !consumed.has(p.name)).map((p) => p.name);
    if (laid.length > 0) {
      notes.push(
        `trunk segments (${laid.join(', ')}): laid along neck -> hip, the line the chest was placed on (${pyFixed((Math.atan2(trunk.u[0], trunk.u[1]) * 180) / Math.PI, 1)} degrees off the screen's downward vertical, positive towards +x): each [bone, from, to] segment the rule drafts down the screen runs along that line instead, and the waist segment across it`,
      );
    }
  }
  // Issue #986: only the chest carrier changes mode. Other garments retain their drafting rules.
  const chestCarriers = figPart === null
    ? tw.filter(p => isOn(P.alpha(p), chest[0], chest[1]))
    : [];
  if (figPart === null && chestCarriers.length > 1) {
    throw new PartsError([{ code: 'PROPOSE_BUST_INPUT', object: 'chest carrier', detail: `chest at ${fmtAt(chest)} lies on ${chestCarriers.map(p => p.name).join(', ')}. Separate the chest-holding topwear so exactly one part covers it` }]);
  }
  const torsoName = figPart === null ? chestCarriers[0]?.name : 'trunk_chest';
  if (torsoName !== undefined) {
    const source = figPart ?? chestCarriers[0];
    const lattice = meshes[torsoName];
    const recipeTag = clothMeshed.get(torsoName);
    if (recipeTag !== undefined && recipeOf(recipeTag)?.influence !== undefined) {
      throw new PartsError([{
        code: 'PROPOSE_BUST_INPUT', object: `config.cloth.${JSON.stringify(recipeTag)}.influence`,
        detail: `declares an influence mesh for chest-holding topwear "${torsoName}". This draft requires a contour torso. Remove influence from this recipe or separate the torso from its cloth part`,
      }]);
    }
    let torsoImage = P.images.get(source.name) as Raster;
    if (figPart !== null) {
      // Read the future trunk segment, using the same ownership and joint cuts as assemble.
      const places = bonePlaces(bones);
      const sharing = Object.entries(limbs).filter(([, limb]) => limb.segments.some(segment => segment.from === source.name));
      const trunkIndex = sharing.findIndex(([name]) => name === 'trunk');
      const polylines = sharing.map(([, limb]) => limbPolyline(limb, places));
      const trunkPoints = polylines[trunkIndex];
      const lines = [null, jointLine(trunkPoints[0], trunkPoints[1], trunkPoints[2]), jointLine(trunkPoints[1], trunkPoints[2], null)];
      const data = new Uint8ClampedArray(torsoImage.data);
      for (let y = 0; y < torsoImage.height; y++) {
        for (let x = 0; x < torsoImage.width; x++) {
          const alpha = (y * torsoImage.width + x) * 4 + 3;
          if (data[alpha] === 0) continue;
          const wx = source.x + x;
          const wy = source.y + y;
          if (nearestLimb(polylines, wx, wy) !== trunkIndex || segmentOf(lines, 0, 2, wx, wy) !== 1) data[alpha] = 0;
        }
      }
      torsoImage = { ...torsoImage, data };
    }
    const dust = dustOf(torsoImage);
    let torsoStray: number | undefined;
    if ('keep' in dust) {
      const cellArea = fig.grid * fig.grid;
      const components = connectedComponents(alphaAbove(torsoImage, ART_ALPHA), 4);
      const islands = components.stats.slice(1).sort((a, b) => b.area - a.area || a.label - b.label);
      const art = islands.reduce((sum, island) => sum + island.area, 0);
      const extra = islands.slice(1);
      // One drafted sampling cell supplies the area policy, not a geometric claim that a smaller island
      // cannot contain a sample point. Dust retains its independent, existing limits.
      if (islands.length === 0 || islands[0].area === islands[1]?.area ||
          extra.some(island => !isDust(island.area, art) && island.area >= cellArea)) {
        throw new PartsError([{ code: 'PROPOSE_TORSO_ISLANDS', object: `chest carrier "${torsoName}"`, detail: `${dust.keep}. Non-dust islands must hold fewer than spacing squared = ${fig.grid} * ${fig.grid} = ${cellArea} art px. Separate the real pieces before drafting a contour torso` }]);
      }
      torsoStray = extra[0]?.area;
      for (const island of extra) {
        if (isDust(island.area, art)) continue;
        const code = 'PROPOSE_TORSO_ISLAND_LEFT_OUT';
        notes.push(`WARN  ${code}: chest carrier "${torsoName}" — ${island.area} art px at box [${source.x + island.left}, ${source.y + island.top}, ${island.width}, ${island.height}] rig px left out of the contour; below spacing squared ${fig.grid} * ${fig.grid} = ${cellArea} art px; contour.stray=${torsoStray}`);
      }
      const small = extra.filter(island => isDust(island.area, art));
      if (small.length > 0) notes.push(`${torsoName}: contour dust rule leaves out ${small.length} island(s), ${small.reduce((sum, island) => sum + island.area, 0)} px; contour.stray=${torsoStray}`);
    } else {
      torsoStray = dust.stray;
      if (dust.stray !== undefined) notes.push(`${torsoName}: contour dust rule leaves out ${dust.dust.length} island(s), ${dust.dust.reduce((sum, pixels) => sum + pixels, 0)} px; contour.stray=${dust.stray}`);
    }
    const [, radius] = gridR(source);
    const segments: Segment[] = lattice !== undefined && 'grid' in lattice ? lattice.segments : [['chest', rnd(neckAt), rnd(hip)]];
    // Same figure formulas as mesh-draft's figureRules (issue #265). Importing meshdraft here would cycle through propose.
    const tolerance = Math.max(1, Math.round(fig.height / 554));
    const contour: ContourSpec = {
      tolerance,
      margin: tolerance,
      spacing: fig.grid,
      maxEdge: fig.grid,
      ...(torsoStray === undefined ? {} : { stray: torsoStray }),
    };
    if (bust.noBust !== undefined) {
      notes.push(`${torsoName}: contour bust omitted for the declared reason: ${bust.noBust}`);
    } else if (bust.landmarks === undefined) {
      throw new PartsError([{ code: 'PROPOSE_BUST_INPUT', object: `chest-holding torso "${torsoName}"`,
        detail: 'needs a declared bust: give --bust-landmarks <file> or --no-bust "<reason>"' }]);
    } else {
      const { apex_r, apex_l } = bust.landmarks;
      const cleavage = bust.landmarks.cleavage ?? bustCleavage(apex_r, apex_l, neckAt, hip);
      const landmarks: ContourBustSpec = { apex_r, apex_l, cleavage };
      contour.bust = landmarks;
      for (const side of ['r', 'l'] as const) {
        const name = `boob_${side}`;
        const apex = landmarks[`apex_${side}`];
        // Unlike ratio placements, declared landmarks retain their subpixel coordinates.
        bones.push({ name, parent: 'chest', at: [apex[0], apex[1]] });
        records.push({ bone: name, entry: name, origin: placement('derived', `declared bust landmark apex_${side} in rig pixels`, {
          parts: [source.name], bones: ['chest'],
        }), tip: null });
      }
      notes.push(`${torsoName}: contour.bust from declared apex_r/apex_l. Cleavage ${bust.landmarks.cleavage === undefined ? 'derived at the apex segment crossing of the neck-to-hip midline' : bust.cleavageFrom ?? 'declared'}. Bones boob_r/boob_l are parented to chest`);
    }
    const chains = new Set(bones.flatMap(b => 'chain' in b
      ? [b.chain, ...b.points.map((_, index) => `${b.chain}${index}`)]
      : []));
    const onChain = segments.some(segment => chains.has(typeof segment === 'string' ? segment : segment[0]));
    meshes[torsoName] = {
      ...(lattice?.fixed_above === undefined ? {} : { fixed_above: lattice.fixed_above }),
      contour,
      r: lattice !== undefined && 'grid' in lattice ? lattice.r : radius,
      segments,
      ...(onChain ? { influences: { maxInfluences: null, floor: 'continuous' as const } } : {}),
    };
    delete regions[torsoName];
    if (onChain) notes.push(`${torsoName}: contour segments name a chain. Drafted influences.maxInfluences=null and floor=continuous to avoid the influence cut's weight step across short outline edges (issue #991)`);
  } else if (bust.landmarks !== undefined) {
    throw new PartsError([{ code: 'PROPOSE_BUST_INPUT', object: 'chest carrier', detail: `no topwear art covers chest at ${fmtAt(chest)}. A chest-holding topwear part is required for the declared bust input` }]);
  }
  if (gridRule === 'figure') {
    const latt = Object.keys(meshes).filter((m) => 'grid' in meshes[m] && ownGrid.has(m));
    if (latt.length > 0) notes.push(gridNote(fig, latt.map((m) => [m, ownGrid.get(m) as number])));
  }
  if (joints !== undefined) {
    notes.push(
      ...jointNotes(joints, {
        neckRule,
        hipRule,
        chest: chestAlong ? { neck: neckAt, hip } : null,
        sleeveRule,
        armWhy: armPlan === null ? null : armPlan.why,
        clothSleeves: sleeveSides,
        legs: legPlan === null ? null : legPlan.chains,
        arms: armPlan === null ? null : armPlan.arms,
        figure: figPart,
        wristSnap,
        eyes: (['r', 'l'] as const).map((s) => {
          const e = eyes.get(s);
          return e === undefined ? null : { bone: `eye_${s}`, part: (ew[s] as PartRecord).name, at: e };
        }),
      }),
    );
  }
  // Issue #252: the idle is IDLE_FRAMES long, and every period drafted against the reference's 4 s idle keeps its
  // cycles per idle (REFERENCE_IDLE_SECONDS).
  const scale = IDLE_SECONDS / REFERENCE_IDLE_SECONDS;
  const idleTracks = tracks.map((tr) => ({ ...tr, period: tr.period * scale }));
  const drafted = Object.keys(limbs).length === 0 ? {} : { limbs };
  // Issue #364: a recipe that drafted nothing is a declaration that says something false about the rig.
  if (cloth !== null) {
    refuseIfAny(
      CLOTH_TARGETS.filter((t) => cloth[t] !== undefined && !clothUsed.has(t)).map((t) => ({
        code: 'PROPOSE_CLOTH_DRAFTED',
        object: `config.cloth."${t}"`,
        detail:
          P.byTag(t).length === 0 && P.headFirst(t).length === 0
            ? t === 'bottomwear' && skirtHints.size > 0
              ? `declares a recipe for "${t}", and no part is tagged "${t}"; leave the recipe out, assemble the layer it is for, or name the part that holds the skirt — ${[...skirtHints.values()].join('; ')}`
              : `declares a recipe for "${t}", and no part is tagged "${t}"; leave the recipe out, or assemble the layer it is for`
            : t === 'back hair'
              ? `declares a recipe for "back hair", and every back hair part ends above the shoulders (0.5 face heights below the neck), which the proposer drafts as a bun bone with no chain; leave the recipe out`
              : `declares a recipe for "${t}", and the proposer drafted no chain on it`,
      })),
    );
    if (clothUsed.has('bottomwear') && legPlan !== null && legPlan.chains !== null) {
      notes.push(
        `stop at the legs: leg chains ${legPlan.chains.map((c) => c.chain).join(', ')} are drafted, and no stop is drafted for the skirt's trees — on the recipe's fixture the environment alone pushed no hem link through a thigh, but a hip the consumer moves can (AUTHORING §3, *Recipe: cloth and hair*); that case is rig-c/core#1413 (open), and until it lands a stop is the author's own constraint network in config.constraints`,
      );
    }
  }
  // Issue #518: a recipe that declares `influence` has the parts it meshes drafted in the influence mode, each at the
  // cell its lattice had, and — unless the recipe states the radius — at the radius INFLUENCE_RADIUS_CELLS cells past
  // the farthest lattice vertex from its nearest link, measured as the rig stage measures it (influenceFarthest).
  const radii: InfluenceRadiusFinding[] = [];
  for (const [name, tag] of clothMeshed) {
    const decl = recipeOf(tag)?.influence;
    const m = meshes[name];
    if (decl === undefined || m === undefined || !('grid' in m)) continue;
    const segments = m.segments;
    const cell = m.grid;
    let radius = decl.radius;
    if (radius === undefined) {
      const rec = P.recs.find((q) => q.name === name) as PartRecord;
      const farthest = influenceFarthest(P.images.get(name) as Raster, rec.x, rec.y, meshSegmentsOf(bones, segments), cell);
      if (farthest === null) {
        notes.push(`${name}: config.cloth.${JSON.stringify(tag)}.influence is declared, and rig-c's segments lattice refuses the part at cell ${cell}, so no radius is measured and it keeps its lattice mesh`);
        continue;
      }
      radius = roundTo(farthest + INFLUENCE_RADIUS_CELLS * cell, 4);
      radii.push({ kind: 'influence-radius', part: name, tag, radius, farthest: roundTo(farthest, 4), cells: INFLUENCE_RADIUS_CELLS, cell });
    }
    // Issue #615: under the recipe's `split.hold_tip` the mesh declares `hold_tip: true`, which the rig stage reads to
    // smooth the held fork as it smooths the lattice's, and `max` is raised to the lattice's smoothing cap
    // (FORK_SMOOTH_MAX_INFLUENCES, 8) as the lattice's `r` is raised to its grid — the rig stage caps the smoothing
    // at the declared max. On wind's bottomwear under a 60-degree hip sway (#615, rigc 2.60.0) the draft folds 41
    // frames at max 6, 23 smoothed at max 6, 3 at max 8 unsmoothed and 0 smoothed at max 8, against the lattice's 5.
    // A declared max above the cap is kept.
    const held = recipeOf(tag)?.split?.hold_tip === true;
    const max = held ? Math.max(decl.max, FORK_SMOOTH_MAX_INFLUENCES) : decl.max;
    meshes[name] = { influence: { cell, radius, across: decl.across, max, shape: decl.shape, ...(held ? { hold_tip: true as const } : {}) }, segments, ...(m.fixed_above === undefined ? {} : { fixed_above: m.fixed_above }) };
  }
  const holdProblems: Problem[] = [];
  for (const [name, { tag, trunks }] of clothHeld) {
    const mesh = meshes[name];
    const fixed = mesh.fixed_above;
    if (fixed === undefined) continue;
    const part = P.recs.find((record) => record.name === name) as PartRecord;
    const held = draftClothHoldRow(part, P.images.get(name) as Raster, mesh, fixed.row);
    const field = `config.cloth.${JSON.stringify(tag)}.${recipeOf(tag)?.extent === undefined ? "part" : "extent"}`;
    if (held === null) {
      holdProblems.push({ code: 'PROPOSE_CLOTH_EXTENT', object: field, detail: `cannot measure the transition of "${name}" on its drafted mesh; choose a smaller mesh cell or a larger extent` });
      continue;
    }
    for (const trunk of trunks) {
      const root = trunk.points[0][1];
      const end = (trunk.points[1] ?? trunk.tip)[1];
      const strip = Math.max(0, held - root);
      notes.push(`${name}: ${trunk.chain} holds ${roundTo(strip, 6)} px below row ${root}; first link spans rows ${root}..${end} (${end - root} px)`);
      if (held >= end) {
        holdProblems.push({ code: 'PROPOSE_CLOTH_EXTENT', object: field, detail: `part "${name}" holds ${roundTo(strip, 6)} px below ${trunk.chain}'s root at row ${root} through row ${roundTo(held, 6)}; first link spans ${end - root} px and ends at row ${end}. Choose a smaller mesh cell or a larger extent` });
      }
    }
  }
  refuseIfAny(holdProblems);
  const constrained = clothConstraints.length === 0 ? {} : { constraints: clothConstraints };
  const motionSeams = draftMotionSeams({ bones, meshes, regions, ...drafted }, P.recs);
  const observed = motionSeams.length === 0 ? {} : { motion_seams: motionSeams };
  return {
    proposal: draftPassingChainSigns(P, { bones, meshes, regions, ...drafted, ...observed, motion: blink === undefined ? { duration: IDLE_SECONDS, tracks: idleTracks } : { duration: IDLE_SECONDS, tracks: idleTracks, blink }, ...constrained, proposed_rig_scale: P.rigScale, notes }),
    basis: { frame, bones: records },
    draftLint: [...jointsOffArt, ...radii],
  };
}

/**
 * Issue #751: a fresh draft need not leave a measured, passing sign choice to its author.
 * The supplied-config lint never calls this. The reader and bar are unchanged; an
 * unread or still-failing alternative stays a LINT, not a guessed correction.
 */
export function draftPassingChainSigns(P: PartSet, proposal: Proposal): Proposal {
  const images = new Map(P.recs.filter((p) => P.images.has(p.name)).map((p) => [p.name, { x: p.x, y: p.y, image: P.images.get(p.name) as Raster }]));
  const key = (f: { mesh: string; a: { chain: string }; b: { chain: string } }): string => JSON.stringify([f.mesh, f.a.chain, f.b.chain]);
  let current = proposal;
  let reading = chainSqueezes(current, images);
  const initial = reading.findings;
  for (const original of initial) {
    const finding = reading.findings.find((f) => key(f) === key(original));
    if (finding === undefined || finding.turned === null || !Number.isFinite(finding.turned) || finding.turned > TEXTURE_STRETCH_CEILING) continue;
    const candidate: Proposal = {
      ...current,
      motion: { ...current.motion, tracks: current.motion.tracks.map((t) => 'chain' in t && t.chain === finding.b.chain ? { ...t, amps: t.amps.map((a) => -a) } : t) },
    };
    // A track can be shared by other pairs/meshes. Accept no new or worsened
    // finding, and do not turn a previously readable pair into an unread one.
    const after = chainSqueezes(candidate, images);
    if (JSON.stringify(after.unread) !== JSON.stringify(reading.unread) || after.findings.some((f) => {
      const before = reading.findings.find((old) => key(old) === key(f));
      return key(f) === key(finding) || before === undefined || f.both.severity > before.both.severity;
    })) continue;
    current = {
      ...candidate,
      notes: [...current.notes, `shared-mesh chain signs: ${finding.a.chain} and ${finding.b.chain} on mesh ${pyRepr(finding.mesh)} were opposed; drafted one sign by reversing ${finding.b.chain}'s amplitudes, keeping their magnitudes and timing: squeeze ${pyFixed(finding.both.severity, 3)} -> ${pyFixed(finding.turned, 3)} (<= ${TEXTURE_STRETCH_CEILING}, check's TEXTURE_STRETCH bar); all shared pairs re-read without a new or worsened finding`],
    };
    reading = after;
  }
  return current;
}

/**
 * The note the `figure` grid rule writes (issue #265): the spacing and where it came from, per lattice part its own
 * spacing and the one drafted, what it costs and what it was calibrated on.
 */
export function gridNote(fig: { top: number; bottom: number; height: number; grid: number }, parts: ReadonlyArray<readonly [string, number]>): string {
  const took = parts.filter(([, g]) => g < fig.grid).map(([m, g]) => `${m} ${g} -> ${fig.grid}`);
  const kept = parts.filter(([, g]) => g >= fig.grid).map(([m, g]) => `${m} ${g}`);
  return (
    `mesh spacing: grid ${fig.grid} = round(H / ${FIGURE_GRID_DIVISOR}), H ${fig.height} rig px the height of every part's box together (rows ${fig.top} to ${fig.bottom}), in place of a tenth of each part's short side (${took.length > 0 ? took.join(', ') : 'none'}; kept, already as coarse: ${kept.length > 0 ? kept.join(', ') : 'none'}); r is the part's own. ` +
    `Calibrated on three figures of similar size (H 1106-1185 rig px, issue #265 Stage A), where every check bar passed at this divisor and the idle moved by up to ${FIGURE_GRID_IDLE_PX} rig px against the finer lattice — no bar reads that. propose --grid-rule part drafts the part's own spacing`
  );
}

/**
 * The drafted breath (issues #252, #270): `chest` `translatey`, its travel peak
 * to peak {@link BREATH_FRACTION} of the torso's length — the distance from the
 * `neck` bone's origin to the `hip` bone's, as the proposal writes them (so the
 * figure can be recomputed from proposal.json): the run the chest is placed
 * half way along and the trunk segments are laid along (issue #243), whichever
 * rule placed the two ends (joints, the face and bottomwear, the waist, or the
 * figure's proportion — the hip's own note names it). Amplitude half of it to
 * two decimals, and the base the amplitude. When neck and hip are one point the
 * trunk has no length to take a fraction of, and inventing one is not done: the
 * track keeps the reference's amplitude, {@link REFERENCE_BREATH_AMP}, and the
 * note says so.
 */
export function breathTrack(neck: readonly [number, number], hip: readonly [number, number]): { track: ProposedSingleTrack; note: string } {
  const length = edgeLength(hip[0] - neck[0], hip[1] - neck[1]);
  const run = `neck ${pyIntList(neck)} -> hip ${pyIntList(hip)}`;
  if (length === 0) {
    const a = REFERENCE_BREATH_AMP;
    return {
      track: { bone: 'chest', prop: 'translatey', amp: a, period: REFERENCE_IDLE_SECONDS, phase: 0.0, base: a },
      note: `breath: ${run} are one point, so the trunk has no length to take a fraction of: chest translatey keeps the reference's amplitude ${a} (${pyFixed(2 * a, 2)} px peak to peak), not ${pyFixed(BREATH_FRACTION * 100, 1)} % of a torso — scale it to the figure`,
    };
  }
  const amp = roundTo((BREATH_FRACTION * length) / 2, 2);
  return {
    track: { bone: 'chest', prop: 'translatey', amp, period: REFERENCE_IDLE_SECONDS, phase: 0.0, base: amp },
    note: `breath: chest translatey ${pyFixed(2 * amp, 2)} px peak to peak (amp ${pyFixed(amp, 2)}, base ${pyFixed(amp, 2)}) = ${pyFixed(BREATH_FRACTION * 100, 1)} % of the torso's length, ${pyFixed(length, 1)} px (${run}), once per ${IDLE_FRAMES}-frame idle at ${IDLE_FPS} fps`,
  };
}

/**
 * Chain links that sit off the art of a mesh they are a candidate for
 * (the part's mask dilated 15 px each way). A chain point in the background
 * still weights by distance, but it is almost always a mis-pick.
 *
 * As in the reference, only CHAIN segments are linted: a string segment names
 * the links `<segment><digits>`, so a single bone named as a segment has none,
 * and an explicit `[bone, from, to]` segment is a line, not an origin.
 *
 * Then the fringe (issue #249): every chain hung from `head` that a head-run
 * `front hair` part's mesh names, its tip no lower than the chin (the face
 * box's bottom centre) along the head's down axis — the eye line's
 * perpendicular, read by {@link headRollOf} — is a lock the head carries,
 * and a link of it that drifts across that axis by more than
 * {@link FRINGE_STEP_PX} plus sqrt(2) px (the template's widest step, and
 * each end rounded to whole px) is named, with its angle and the angle its
 * reach allows. A strand that hangs past the chin hangs with its weight and
 * is not held to the head. With no head frame or no face box, `lockUnread`
 * says why nothing was read.
 *
 * Then the torso, which the reference did not lint: a single bone `hip` that
 * is not below a single bone `chest` (larger y), and a `hip` above
 * `HIP_MIN_FRACTION` of the figure's height (every part's union, top row to
 * bottom row). Either one is a rig whose breath and skirt hang from the
 * shoulders, and a mesh check cannot see it.
 *
 * With `joints` (`--keypoints`, issue #75) the torso is read by the relations
 * the joints declare instead of by screen y, wherever the neck and both hip
 * joints have a position: along the line from the neck joint to the hips'
 * midpoint, the chest must fall strictly between them, the hip past the
 * chest, and the hip nearer the hips than the neck — so a seated or lying
 * figure is held to its own torso, not to "larger y is lower". Each sleeve
 * chain is read along its side's shoulder -> wrist: every link and the tip
 * must fall further along that line than the one before. No relation carries
 * a threshold; each is a definition. The off-art check is unchanged.
 *
 * Issue #86: beside the findings, `coverage` holds one record per bone of the
 * spec — the checks that read it, recorded as each check runs, or why none
 * did (its role, the segment that names it, a region, a mesh naming no part,
 * a torso bone absent, a chain the joints declare no line for). No check is
 * widened: an off-art check on single bones and explicit segments' ends is
 * not run, and the coverage says those bones are not checked.
 */
export function lint(
  P: PartSet,
  spec: { bones: readonly BoneEntry[]; meshes: Readonly<Record<string, MeshSpec>>; regions?: Readonly<Record<string, RegionSpec>>; motion?: SkeletonSections['motion']; constraints?: readonly ConfigConstraint[]; limbs?: Readonly<Record<string, Limb>>; stops?: readonly ConfigStop[] },
  joints?: RigJoints,
  drafted: readonly DraftLintFinding[] = [],
): LintResult {
  const { byName, findings, unknownMeshes, read, readBy, lockUnread, missingTorsoBones, basis } = lintGeometry(P, spec, joints, drafted);
  // Issue #314: every pair of keyed chains a lattice mesh names, swung on the rig stage's own lattice and weights, held
  // to check's TEXTURE_STRETCH bar (src/squeeze.ts). Only with a motion: without one nothing swings.
  const partImages = new Map(P.recs.filter((p) => P.images.has(p.name)).map((p) => [p.name, { x: p.x, y: p.y, image: P.images.get(p.name) as Raster }]));
  const sq = chainSqueezes({ bones: spec.bones, meshes: spec.meshes, motion: spec.motion }, partImages);
  for (const { mesh, a, b } of sq.read) {
    for (const [c, other] of [[a, b], [b, a]]) {
      const e = spec.bones.find((x) => 'chain' in x && x.chain === c);
      if (e !== undefined && 'chain' in e) e.points.forEach((_, i) => readBy(`${c}${i}`, `squeeze with ${other} on mesh ${pyRepr(mesh)}`));
    }
  }
  for (const f of sq.findings) findings.push({ kind: 'squeeze', ...f });
  const squeezeUnread = sq.unread;
  const branchSq = branchSqueezes({ bones: spec.bones, meshes: spec.meshes, constraints: spec.constraints }, partImages);
  const coverage = lintCoverageWith(configRoles, explicitWeightRows, regionBone, spec, byName, read, findings, unknownMeshes, basis);
  return basis === undefined
    ? { findings, unknownMeshes, lockUnread, missingTorsoBones, squeezeUnread, branchSqueezes: branchSq, coverage }
    : { findings, unknownMeshes, lockUnread, missingTorsoBones, squeezeUnread, branchSqueezes: branchSq, basis, coverage };
}

/**
 * The lines `propose --keypoints` prints before its LINT lines: which rule set
 * read the torso and on what basis, and which chains were read against which
 * joints. Without `--keypoints` nothing is printed, and the rule set is the
 * screen's, as it always was.
 */
export function basisLines(b: LintBasis): string[] {
  const out: string[] = [];
  if (b.torso.read) {
    out.push(
      `lint rule set: joints (person "${b.person}") — the torso is read along the line from the neck joint ${fmtAt(b.torso.neck)} to the midpoint of r_hip and l_hip ${fmtAt(b.torso.hips)}: ` +
        'the chest strictly between them, the hip past the chest, and the hip nearer the hips than the neck; the two screen-y torso rules do not run, and the off-art check is unchanged',
    );
  } else out.push(`lint rule set: screen — the torso joints do not declare a line (${b.torso.why}), so the hip is read by screen y as without keypoints; the off-art check is unchanged`);
  for (const c of b.chains) {
    out.push(c.line === null ? `lint chain ${c.chain}: not read against the joints (${c.why})` : `lint chain ${c.chain}: each link and the tip must advance from ${c.joints[0]} ${fmtAt(c.line.from)} toward ${c.joints[1]} ${fmtAt(c.line.to)}`);
  }
  return out;
}

/**
 * The LINT line. The off-art line is the reference's, verbatim:
 * `LINT sleeve_r0 at [335, 330] is off the art of mesh 'sleeves'`; the
 * torso and chain lines keep its shape, `LINT <bone> at [x, y] …`.
 */
export function lintLine(f: LintFinding): string {
  switch (f.kind) {
    case 'chain-left-behind':
      return (
        `LINT ${f.bone} under ${f.above}: amplitude ${f.amp.toFixed(3)} below the link above's ${f.aboveAmp.toFixed(3)} in the keyed chain ${f.chain.join(' > ')}, which check reads only now that the recipe took the idle keys off ${f.above}'s other keyed children (${f.siblings.join(', ')}), ` +
        `so CHECK_CHAIN_LAG refuses the build ("amps" grow toward the tip; check names a bone by its control, <bone>_ctl, where --idle-keys ctl gives it one) — ${f.field} at ${f.aboveAmp.toFixed(3)} or more in size passes; the draft leaves it as keyed, the amplitude is the author's`
      );
    case 'influence-radius':
      return (
        `LINT ${f.part} on mesh ${pyRepr(f.part)}: influence radius ${f.radius} = farthest ${f.farthest} + ${f.cells} × cell ${f.cell} — drafted by config.cloth.${JSON.stringify(f.tag)}.influence, ` +
        `the farthest lattice vertex from its nearest link (the figure RIG_INFLUENCE_REACH holds the radius above) plus ${f.cells} cells; a radius at the floor folds more than the lattice and a larger one is not safer (AUTHORING, influence.radius) — state influence.radius in the recipe to keep your own`
      );
    case 'limb-joint-off-art':
      return (
        `LINT ${f.part} at ${pyIntList(f.at)}, the ${f.keypoint} joint and ${f.link}'s tip, lies on none of ${f.limb}'s art within 1 px along its joint line (${offLineFigure(f.nearest)}), ` +
        `so assemble could not size the ankle's cap (ASSEMBLE_LIMB_JOINT_ON_ART): ${f.limb} is drafted without its ankle cut and ${f.from} stays one part — move the ${f.keypoint} keypoint onto the art of the leg or of ${f.from}, then re-run propose`
      );
    case 'off-art':
      return `LINT ${f.bone} at ${pyIntList(f.at)} is off the art of mesh ${pyRepr(f.mesh)}`;
    case 'off-lock':
      return (
        `LINT ${f.bone} at ${pyIntList(f.from)} runs to ${pyIntList(f.to)} ${pyFixed(f.degrees, 1)} degrees off the head's down axis (the eye line's perpendicular, roll ${pyFixed(f.roll, 1)}), ` +
        (f.limit === null
          ? 'and does not reach down it at all'
          : `more than the ${pyFixed(f.limit, 1)} its reach allows (a drift of ${FRINGE_STEP_PX} px across, the fringe template's widest step, and a pixel's rounding at each end)`) +
        `: a lock of mesh ${pyRepr(f.mesh)} the head carries runs along the head, and this link leaves it`
      );
    case 'hip-not-below-chest':
      return `LINT hip at ${pyIntList(f.hip)} is not below chest at ${pyIntList(f.chest)}: the hip must have the larger y, or breathing and the skirt hang from the shoulders`;
    case 'hip-too-high':
      return `LINT hip at ${pyIntList(f.hip)} is above ${HIP_MIN_FRACTION} of the figure height (figure y ${f.figure.top}..${f.figure.bot}, so hip y must be at least ${pyFixed(f.limit, 1)}): a hip at the shoulders`;
    case 'chest-not-between':
      return `LINT chest at ${pyIntList(f.chest)} is not between the neck joint ${fmtAt(f.neck)} and the midpoint of the hip joints ${fmtAt(f.hips)}: it falls at ${pyFixed(f.t, 2)} of the way from one to the other, and strictly between 0 and 1 is required`;
    case 'hip-not-past-chest':
      return `LINT hip at ${pyIntList(f.hip)} is not past chest at ${pyIntList(f.chest)} on the way from the neck joint to the hip joints (hip at ${pyFixed(f.tHip, 2)}, chest at ${pyFixed(f.tChest, 2)} of the way): breathing and the skirt hang from the wrong end of the torso`;
    case 'hip-nearer-neck':
      return `LINT hip at ${pyIntList(f.hip)} is nearer the neck joint ${fmtAt(f.neck)} (${pyFixed(f.dNeck, 1)} px) than the midpoint of the hip joints ${fmtAt(f.hips)} (${pyFixed(f.dHips, 1)} px): a hip at the shoulders`;
    case 'squeeze':
      return squeezeLine(f);
    case 'near-empty-hand': {
      const why =
        f.basis.kind === 'other-hand'
          ? `${f.basis.share} of ${f.basis.otherPart} (${f.basis.otherFrom}), ${f.basis.otherPx} px`
          : `forearm width ${pyFixed(f.basis.width, 1)} px squared`;
      return `LINT ${f.part} (${f.from}) holds ${f.opaquePx} opaque px while ${f.wrist} at ${fmtAt(f.wristAt)} says a hand is there — below the bar of ${f.bar} px (${why}): the hands may overlap in the other layer and leave finger slivers here`;
    }
    case 'overlapping-arms':
      return `LINT ${f.part} (${f.from}) holds both arms in one ${f.opaquePx} px component (r_wrist at ${fmtAt(f.rAt)}, l_wrist at ${fmtAt(f.lAt)}): declare config.seethrough.arm_split (x or line, and order: ["handwear-r", "handwear-l"] or ["handwear-l", "handwear-r"]) to separate the overlapping arms into two layers`;
    case 'crossed-limbs':
      return `LINT ${f.a} and ${f.b} on ${f.part}${f.from === '' ? '' : ` (${f.from})`} cross at ${fmtAt(f.at)} with no per-limb split: nearest-bone splitting cuts a straight line through the crossing; declare config.limbs.<covering>.split (line: [[x, y], ...] or edge: "painting") on the covering limb so the seam follows the limb`;
    case 'stop-touch-above-root':
      return `LINT stop on ${f.chain} (${f.firstLink} at ${fmtAt(f.rootAt)}) against ${f.against} (at ${fmtAt(f.at)}) places ${f.chain}_touch at ${fmtAt(f.touchAt)}, above ${f.firstLink}'s root (rest ${pyFixed(f.rest, 2)} deg, |rest| + outward ${pyFixed(Math.abs(f.rest) + f.outward, 2)} deg): stop against the descending limb bone below ${f.firstLink}, set links to start at a link below ${f.chain}_touch, or omit the stop on a rising limb`;
    case 'back-hair-masses': {
      const massDesc =
        f.masses.length === 0
          ? 'none'
          : f.masses.map((m, i) => `mass ${i} columns x=${m.minX}..${m.maxX}, y=${m.minY}..${m.maxY}`).join('; ');
      const outDesc =
        f.outside.length === 0
          ? ''
          : `; outside mass columns: ${f.outside.map((o) => `${o.point} at ${pyIntList(o.at)} (outside x=${o.minX}..${o.maxX})`).join(', ')}`;
      return `LINT ${f.trunks.join(', ')} on mesh ${pyRepr(f.mesh)} (side ${f.side}): ${f.trunks.length} tree(s) for ${f.masses.length} visible hair mass(es) (${massDesc})${outDesc} — draft one tree per visible hair mass, rooted at that mass's top row and inside its columns`;
    }
    case 'chain-not-advancing':
      return `LINT ${f.point} at ${pyIntList(f.at)} does not advance from ${f.fromJoint} toward ${f.toJoint}: it falls ${pyFixed(f.t, 1)} px along that line and ${f.previous} ${pyFixed(f.tPrevious, 1)} px, and each must fall further than the one before`;
  }
}

/**
 * The squeeze LINT line (issue #314): the pair and the mesh, the worst edge with both swinging and the bone each of
 * its two vertices rides most, the bar it is held to (check's), each chain swung alone, the tips' distance and the
 * amplitudes, and the remedies whose figure passes the bar — one sign when the amplitudes are opposed, dropping a
 * chain when the other alone passes — or, when none does, that the amplitudes are too large for this lattice.
 */
function squeezeLine(f: SqueezeLintFinding): string {
  const e = f.both.at;
  const C = TEXTURE_STRETCH_CEILING;
  const rides = f.vertices.map((v) => (v.weights.length === 0 ? `vertex ${v.vertex} rides no bone` : `vertex ${v.vertex} rides ${v.weights[0].bone} ${v.weights[0].weight}`)).join(', ');
  const amps = (c: { amps: readonly number[] }): string => `[${c.amps.join(', ')}]`;
  const remedies: string[] = [];
  if (f.turned !== null && f.turned <= C) remedies.push(`give both the same sign (then ${pyFixed(f.turned, 3)})`);
  if (f.aloneA <= C && f.aloneB <= C) remedies.push('drop one chain');
  else if (f.aloneA <= C) remedies.push(`drop ${f.b.chain}, which alone is past the bar too`);
  else if (f.aloneB <= C) remedies.push(`drop ${f.a.chain}, which alone is past the bar too`);
  const said =
    f.turned !== null
      ? `their amplitudes are opposed (${f.a.chain} ${amps(f.a)}, ${f.b.chain} ${amps(f.b)}), so their tips swing towards each other and apart`
      : `their amplitudes are ${f.a.chain} ${amps(f.a)} and ${f.b.chain} ${amps(f.b)}`;
  const remedy = remedies.length > 0 ? remedies.join(', or ') : 'neither one sign nor either chain alone passes the bar: lower the amplitudes';
  return (
    `LINT ${f.a.chain} and ${f.b.chain} on mesh ${pyRepr(f.mesh)} ${e.ratio >= 1 ? 'stretch' : 'squeeze'} it: swung together, every other bone held, ` +
    `edge ${e.edge.join('-')} of triangle ${e.triangle} ${e.ratio >= 1 ? 'opens' : 'closes'} to ${pyFixed(e.ratio, 3)} times its rest length at idle frame ${e.frame} (max(ratio, 1/ratio) ${pyFixed(f.both.severity, 3)}; ` +
    `<= ${C} is required, check's TEXTURE_STRETCH bar) — ${rides}; alone, ${f.a.chain} reads ${pyFixed(f.aloneA, 3)} and ${f.b.chain} ${pyFixed(f.aloneB, 3)}. ` +
    `Their tips are ${pyFixed(f.tipGap, 1)} px apart and ${said}: ${remedy}`
  );
}

/**
 * Issue #403: the note line naming a branch tip's squeezed triangle, the bones (`a` and `b` forked from `parent`),
 * the mechanism (`the weights where two branches' cells meet` and, when present, unequal spring strength on the fork),
 * and the setting (`split.hold_tip: true`) that holds the tip.
 */
export function branchSqueezeLine(f: BranchSqueezeFinding): string {
  const stiff =
    f.strengthA !== null && f.strengthB !== null && f.strengthA !== f.strengthB
      ? ` and unequal spring strength on the fork (${f.a} ${f.strengthA} vs ${f.b} ${f.strengthB})`
      : '';
  return (
    `LINT ${f.a} and ${f.b} (forked from ${f.parent}) on mesh ${pyRepr(f.mesh)} squeeze their tip: triangle ${f.triangle} across edge ${f.edge[0]}-${f.edge[1]} (tips ${pyFixed(f.tipGap, 1)} px apart) ` +
    `is squeezed by the weights where two branches' cells meet (vertex ${f.edge[0]} rides ${f.a} ${pyFixed(f.weightA, 5)}, vertex ${f.edge[1]} rides ${f.b} ${pyFixed(f.weightB, 5)} at r=${f.r} on a ${f.grid} px lattice)${stiff} — ` +
    `set split.hold_tip: true to hold the branch tips (keeps branch strength across the fork and raises r to grid)`
  );
}
