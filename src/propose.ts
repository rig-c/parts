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
import { type BoneEntry, type CharacterConfig, type ConfigConstraint, type ConfigStop, explicitWeightRows, type Limb, type MeshSpec, parseConfig, type Point, regionBone, type RegionSpec, type SkeletonSections, type PartBinding, turnRidersByBone } from './config.ts';
import { OPAQUE_ALPHA_ABOVE } from './layers.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { PAINTING_RUN, type PartRecord, type PartsFile, partImageReference, readParts } from './parts.ts';
import { readPng } from './raster/png.ts';
import { type Mask, newMask, type Raster } from './raster/types.ts';
import { pyFixed, pyRepr } from './pyfmt.ts';
import { type RigJoints } from './keypoints.ts';
import { draftMotionSeams } from './motionseams.ts';
import { draftClothHoldRow, FORK_SMOOTH_MAX_INFLUENCES, influenceFarthest } from './rig.ts';
import { pyRound as roundTo } from './round.ts';
import { type KeypointName } from './skeleton.ts';
import { configRoles } from './structure.ts';
import { AUTHOR_NO_ROLE, isAuthorTag } from './tags.ts';
import { branchSqueezes, chainSqueezes } from './squeeze.ts';
import { INFLUENCE_RADIUS_CELLS, RECIPE_BACK_HAIR_CHAINS, RECIPE_LENGTH_RATIO, type ClothRecipe, type ClothRecipes, type ClothTarget, CLOTH_TARGETS, draftTrees, isSleeveCloth, type SleeveClothTarget, type TreeChain, type TreeInput } from './cloth.ts';
import { TEXTURE_STRETCH_CEILING } from './check.ts';
import { type GridRule, DEFAULT_GRID_RULE, figureGrid, partGrid, splitFrom, or, center, rnd } from './propose-measure.ts';
import { along, meshSegmentsOf, jointNotes } from './propose-joints.ts';
import { type LimbJointOffArtFinding, type InfluenceRadiusFinding, type DraftLintFinding, type LintResult, lintGeometry } from './propose-lint.ts';
import type { BustDraft } from './propose-bust.ts';
import { lintCoverageWith } from './propose-coverage.ts';
import { checkDraftBoxes } from './propose-garments-input.ts';
import { draftGarments } from './propose-garments.ts';
import { draftHairAndAccessories } from './propose-hair.ts';
import { type BoneBasis, type Placement, type ProposalBasis, placement, konst } from './propose-basis.ts';
import type { Proposal, ProposedChainTrack, ProposedSingleTrack } from './propose-output.ts';
import { breathTrack, IDLE_SECONDS, REFERENCE_IDLE_SECONDS } from './propose-idle.ts';
import { gridNote } from './propose-report.ts';
import { reconstructLimbSources } from './propose-parts.ts';
import { draftTurnFromRuns, type TurnRuns } from './propose-turn.ts';
import type { TurnSpec } from './turn-model.ts';
import { draftBodyFrame } from './propose-body-frame.ts';
import { checkDraftOptions, checkDraftRecords, partRasterProblem } from './propose-draft-input.ts';
import { draftFace } from './propose-face-draft.ts';
import { draftLegs } from './propose-leg-draft.ts';
import { draftContourTorso } from './propose-torso-draft.ts';

export { type TurnRuns, TURN_RUN_APART, TURN_DEPTH_CAVEAT, withTurn } from './propose-turn.ts';
export * from './propose-bust.ts';

export { EYE_GROUP_TAGS, BROW_GROUP_TAGS, type GridRule, GRID_RULES, DEFAULT_GRID_RULE, FIGURE_GRID_DIVISOR, FIGURE_GRID_IDLE_PX, figureGrid, partGrid, HIP_MIN_FRACTION, WAIST_MAX_OF_SHOULDERS, TOPWEAR_HANGS_FACE_HEIGHTS, CLASPED_MAX_OF_SHOULDERS, CLASPED_AXIS_OF_SHOULDERS, TORSO_TAGS, type Strand, PENDANT_NARROW, PENDANT_MIN_ROWS, STRAND_ASPECT, STRAND_SHARE, STRAND_LINK_AT, STRAND_AMPS, hangingStrands, type FacelessRatios, FACELESS_RATIOS, FACELESS_HAIR_TAGS, type FaceBox, faceBoxOf } from './propose-measure.ts';
export { WRIST_ON_PART_PX, FOOT_INHERIT } from './propose-joints.ts';
export { LASH_ABOVE_SHARE_BAR, LASH_PAIR_RATIO_BAR, FRONTAL_REFERENCE, headRollOf, FRINGE_STEP_PX, headFrameNotes } from './propose-head.ts';
export { type OffArtFinding, type OffLockFinding, type HipAboveChestFinding, type HipTooHighFinding, type ChestNotBetweenFinding, type HipNotPastChestFinding, type HipNearerNeckFinding, type ChainNotAdvancingFinding, type SqueezeLintFinding, HAND_MIN_OF_OTHER, type NearEmptyHandFinding, type BackHairMassesFinding, type OverlappingArmsFinding, type CrossedLimbsFinding, type StopTouchAboveRootFinding, type LimbJointOffArtFinding, type InfluenceRadiusFinding, type ChainLeftBehindFinding, type DraftLintFinding, type LintFinding, type LintBasis, type LintResult, type CoverageOutcome, COVERAGE_OUTCOMES, type BoneCoverage, coverageOutcome } from './propose-lint.ts';
export { type ExpandedBone, expand, type Comparison, compare, compareLines, drawLandmarks } from './propose-landmarks.ts';
export { contourRegionsOf, deriveBustRegions } from './config.ts';
export { draftMotionSeams } from './motionseams.ts';
export { type ProposedSingleTrack, type ProposedChainTrack, type ProposedBlink, type Proposal, serializeProposal } from './propose-output.ts';
export { IDLE_FRAMES, IDLE_SECONDS, REFERENCE_IDLE_SECONDS, BREATH_FRACTION, REFERENCE_BREATH_AMP, breathTrack } from './propose-idle.ts';
export { gridNote, basisLines, lintLine, branchSqueezeLine } from './propose-report.ts';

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
  return draftTurnFromRuns(P, runs, binds, PAINTING_RUN, turnRidersByBone);
}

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
    const { recs, images } = reconstructLimbSources(this);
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
    const im = this.images.get(p.name);
    const problem = partRasterProblem(p, im);
    if (problem !== null) throw new PartsError([problem]);
    const { data } = im as Raster;
    const m = newMask(this.W, this.H);
    for (let y = 0; y < p.h; y++) {
      for (let x = 0; x < p.w; x++) m.data[(p.y + y) * this.W + p.x + x] = data[(y * p.w + x) * 4 + 3] > OPAQUE_ALPHA_ABOVE ? 1 : 0;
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
  checkDraftOptions(joints, wristSnap, gridRule, cloth, bust);
  checkDraftRecords(P);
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
  // Reject unsafe pixel bounds before limb reconstruction or the torso row walk.
  checkDraftBoxes(P);
  refuseIfAny(P.recs.flatMap((p) => {
    const problem = partRasterProblem(p, P.images.get(p.name));
    return problem === null ? [] : [problem];
  }));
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

  const {
    fx0, fw, fh, ew, eyes, axis, eyeY, frame, jointRef, at, chin, head, neckY, neckAt, neckRule, neckWhy,
    bw, tw, shoulders, hip, hipRule, hipWhy, chestAlong, chest, trunk,
  } = draftBodyFrame(P, joints, notes);
  // Python's `v or fallback`, with the stand-in said when it is taken.
  const orSaid = (v: number | null, fallback: number, why: string, sink: { fallback: string | null }): number => {
    if (v === null || v === 0) sink.fallback = why;
    return or(v, fallback);
  };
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
  const blink = draftFace({ P, B, axis, bones, regions, notes, ew, eyes });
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

  const legPlan = draftLegs({
    P, joints, lwTagged, figPart, figure, jointRef, C, B, bones, regions, consumed, limbs, notes, jointsOffArt,
  });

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
  draftContourTorso({
    P, figPart, fig, tw, chest, neckAt, hip, recipeOf, clothMeshed, bust, bones, records, meshes, limbs, regions, notes, gridR,
  });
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
