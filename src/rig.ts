/**
 * The rig stage: a character config and its assembled parts in, a rig spec
 * and a motion spec in rig-c's format out.
 *
 *     config (bones, meshes, regions, motion) + parts.json + parts/*.png
 *       -> images/*.png, rig.json, motion.json, mesh_report.json
 *
 * Everything written is something rig-c takes verbatim; no rigc
 * generator is used. What is authored:
 *
 * - **Bones**, unscaled, at the config's landmarks. A chain
 *   `{chain: "c", points: [p0 .. pn]}` becomes the bones `c0 .. cn`, each the
 *   parent of the next. `root` sits at the bottom centre of the rig canvas.
 *   Each chain link is **turned along its chain** (issue #73): `rotation` is
 *   the direction from its origin to the next link's — the last link's to
 *   the chain's `tip` — in Spine degrees (counter-clockwise, y up, local to
 *   the parent; measured through rigc with a one-bone spec), and `length` is
 *   that distance, so a physics constraint a consumer adds finds a lever
 *   (spine-core's solver reads `bone.data.length`). Under `idleKeys: 'ctl'`
 *   the link's control carries the turn and the length and the link sits at
 *   local rotation 0 under it; under `direct` the link carries them. Every
 *   other bone keeps world rotation 0 — one whose parent is a link is turned
 *   back. Nothing moves: a child's `x, y`, a weight's bind `x, y` and a
 *   region's `x, y` are the landmark carried into the turned frame as written
 *   (rigc's inverse, `src/coords.ts`), a region on a turned bone is turned
 *   back upright by `rotation`, and {@link flattenRig} gives the unturned
 *   numbers the reference wrote. A key the turn would re-aim — a translate
 *   key under a turned parent, a scale or shear key on a turned bone — is
 *   refused (`RIG_KEY_FRAME_UNTURNED`); rotate keys mean what they meant.
 *   A single bone with a `tip` is turned the same way (issue #239): its
 *   `rotation` is the direction from its origin to its tip and its `length`
 *   that distance, the segment its weights are already measured along, so a
 *   `tip` the config states is never accepted and ignored. A tip on its own
 *   origin has no direction and is refused (`RIG_TIP_DISTINCT`).
 * - **The face's axis** (issue #239). The five face bones a blink or an
 *   expression scales or translates, {@link FACE_BONES}, take the eye line's
 *   angle as their world rotation, so the blink's `scaley` squashes across
 *   the eye line and not across the page's horizontal on a tilted head. The
 *   line exists when parts.json holds the parts tagged `eyewhite-r` and
 *   `eyewhite-l` (the first of each, a cut's piece not counted — the parts
 *   `propose` stands `eye_r` and `eye_l` on) and config.bones declares both
 *   eye bones; it runs through the two eye bones' origins, read from the
 *   image-left one to the image-right one, so the angle is always the
 *   measured one, inside (−90°, 90°), which tag is which side does not enter
 *   it, and it is the line rigc's A51 draws. With one eyewhite or none, an
 *   eye bone missing, or two eye bones in one column, there is no line:
 *   {@link FaceAxis} says why and the face bones
 *   keep the page's axes. A face bone with its own `tip` takes the tip. A
 *   bone under a face bone that nothing else turns keeps its parent's axis,
 *   so a key on it means the face's axis too; the face bones' controls carry
 *   the turn as a link's do. Regions on these bones are turned back as every
 *   region is, so the setup pose is the same picture; a scale key on a face
 *   bone, and a translate key on a bone under one, mean the face's axes and
 *   are not refused. A translate key on a face bone itself still moves it
 *   along its parent's (the head's) axes — Spine's rule, which turning the
 *   bone does not change. With a line the rig spec also declares
 *   `invariants.axes` (rig-c 2.40.0): one entry, {@link FACE_AXIS_NAME},
 *   through `eye_r` and `eye_l`, holding the turned bones and their controls,
 *   which rigc's `A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS` checks. Its
 *   tolerance is measured on the bones as rigc emits them (see where it is
 *   written), the float floor; with no line no entry is written. A face bone
 *   with its own `tip` along the line is held too (issue #258), in a second
 *   entry, {@link FACE_TIPS_AXIS_NAME}: one whose tip lies within the
 *   whole-pixel rounding bound ({@link tipRoundingBound}) of the line is
 *   listed, its tolerance measured the same way, and one further off is its
 *   own axis, named with its gap in `FaceAxis.tipOff` — never silent. The
 *   roll the face bones stand on has one derivation, `src/headframe.ts`'s
 *   `eyeLineDegrees`, which `propose`'s head frame reads too (issue #250).
 * - **Meshes** over the parts named in `meshes`: a square lattice (`src/mesh.ts`)
 *   weighted by distance to the mesh's candidate segments (`src/weights.ts`),
 *   written in rigc's by-name `weights` form. The slot's bone is the first
 *   segment's bone. A mesh whose entry says `contour` (issue #84) is
 *   `src/contour.ts`'s mesh over the padded image instead, each vertex
 *   weighted by `src/localweights.ts` (its regions' bones by their declared
 *   falloff, the rest by the same segments), every refusal collected with the
 *   others; a lattice mesh writes what it always wrote.
 * - **Regions** for the parts named in `regions`: the image centred where the
 *   part sits, offset from its bone. A part named in `motion.blink.still` is
 *   two regions cut at its row: the rows from `row` down on the part's own
 *   slot and bone (they blink), the rows above on `<part>_still` and the
 *   entry's `bone`, drawn right after it (they do not). The cut row must carry
 *   no art: cut through art, each piece is resampled against its own
 *   transparent edge and the render changes at rest — measured on the demo
 *   example, 36 px of the setup pose (max 7 levels) — while a clear-row cut
 *   changes no pixel outside the blink (issue #26, `RG16`). A `painting:`
 *   patch (`assemble.patches`) is always a region. With declared limbs, an
 *   exclusively bound rider joins its limb's slot block (issue #646), keeping
 *   that limb's internal draw order; other patches keep the parts order.
 * - **The idle** and, under `idleKeys: 'ctl'` (the default), its control
 *   bones (`src/motion.ts`). Under `idleKeys: 'direct'` the keys stay on the
 *   bones the meshes are weighted to, no `<bone>_ctl` is added, and the rig
 *   spec declares `invariants.idleDrivesMeshes` with
 *   {@link IDLE_DRIVES_MESHES_WHY} — rig-c 1.3.0's statement that this
 *   idle deforms meshes on purpose, which `A15_IDLE_NO_MESH_BONE_KEYS` then
 *   reports as a SKIP with its cost instead of refusing each bone. The
 *   declaration is written only when the idle keys at least one mesh-driving
 *   bone: rigc refuses a declaration that switches nothing off.
 * - **Constraints**, only when the config has `constraints` (issue #92):
 *   handed to rigc as `rig.json`'s `constraints`, in the order written, each
 *   as written but its records and annotations. Nothing here solves or
 *   validates them; rigc's gate does, and a field it refuses is its refusal,
 *   in its words (`RIG_RIGC_GREEN`) — a two-bone ik whose child the idle
 *   keys through a control included (rig-c 2.15.0, issue #103). Every
 *   bone a constraint follows is declared detached from the bones it drives
 *   ({@link detachedRules}, `invariants.detached`, rigc's `A25`). Without the
 *   field, no byte of any output moves.
 * - **The turn control**, only when the config has `turn` (issue #251,
 *   `src/turn.ts`, {@link applyTurn}): a bone `turn` under `root` nothing
 *   keys, a leaf twin of every bone a carried part binds, and one transform
 *   constraint per part carrying its twins `fraction · turn.x` in world x,
 *   after the config's own constraints. Without the field nothing is added.
 * - **A bone's `inherit`**, only where config.bones declares one (issue
 *   #348): rig-c's mode name, written to that bone in rig.json as declared.
 *   The bone's setup rotation is then the turn from where rig-c's own poser
 *   puts it with a local rotation of 0 — under a mode that drops the parent's
 *   rotation that is not the parent's turn — so the bone still stands
 *   upright, or along its tip, at the setup pose. Where the idle gives the
 *   bone a control, the mode goes on the control, the bone that hangs from the
 *   declared parent, and the bone under it inherits normally: the idle's keys
 *   moved onto the control still turn the bone. Without the field no byte of
 *   any output moves.
 *
 * Every part image is padded by {@link PAD} transparent pixels on each side
 * before it is meshed or placed, and the padded image is what `images/`
 * holds: a lattice vertex on the part's own edge would otherwise sit on the
 * texture's edge, where filtering samples outside the art.
 *
 * Coordinates in the config and in parts.json are rig pixels, y down. The one
 * y flip goes through `src/coords.ts` (rig-c's `cropToSpineY`); x is
 * measured from the canvas centre, which is where `root` stands.
 *
 * Pure: the caller reads the files and writes the outputs; nothing here
 * touches the disk, and the same inputs give the same bytes (key order is the
 * order the objects are built in, and every number is rounded by `pyRound`).
 */
import { orderedBaseAnchor, baseAnchorMoves, type AnchorRegion } from './baseanchor.ts';
import { padDepthSheet, padTurnDepthSheet, depthSheetProblems, type PartDepthReference } from './depthsheets.ts';
import { type AutoSpec, type CharacterConfig, type ConfigConstraint, constraintForRig, contourRegionsOf, type ContourSpec, explicitSlotBones, explicitWeightRows, type InfluenceMeshSpec, type MeshSpec, type Point, regionBone, type RibsSpec, ROOT_BONE, turnRidersByBone, type WeightRule, weightsABone } from './config.ts';
import { explicitAttachment } from './explicitmesh.ts';
import { type BoneTransform, computeExactFrameTransforms, cropToSpineY, normaliseDegrees, paintingToSetupPoint, toBoneLocal, toWorld } from './coords.ts';
import { foldName, type Problem, refuseIfAny, PartsError } from './errors.ts';
import { eyeLineDegrees } from './headframe.ts';
import { type EntrySegment, influenceShares, type MeshQualityReport, type MeshReductionInput, type ReducedMesh, type SegmentsLattice, type Termination } from '@rig-c/core/mesh';
import { amplitudeRow, partAmplitude, withAmplitude } from './autoamplitude.ts';
import { residualRow, slotEnvelope, withSkinning } from './autoenvelope.ts';
import { type AutoMotionCase, type AutoSearch, DEFORM_MAY_FOLD_WHY, type StimulusPose, stimulusAnimationNames } from './automotion.ts';
import { refinementSteps, replayVerdict } from './autoreplay.ts';
import { autoReductionInput, autoSource, autoVerdict, AUTO_THRESHOLD, DEFORMATION_UNMEASURED, legacyArtCoverage, qualityDocument, type Reducer, residuals, runReduction, sourceWeights, type StageBOptIns, stageBResult, worstRegion, worstResidual } from './automesh.ts';
import { type ContourChainRibs, contourMesh, type ContourRegion } from './contour.ts';
import { localInfluences } from './localweights.ts';
import { edgeLength } from './length.ts';
import { skeletonLimbJoints } from './limbs.ts';
import { coalesceLimbSlots } from './limbslots.ts';
import { layoutAlias, placeLimbLayouts } from './limblayout.ts';
import { artCoverage, ART_ALPHA, latticeCells, latticeMesh, latticeStray, ONE_LOOP_PASSES, type LatticeMesh } from './mesh.ts';
import { bindFaceSurfaceDeform, CONTROL_SUFFIX, controlledBones, idleMotion, type MotionSpec, moveKeysToControls } from './motion.ts';
import { type AlternateSetMap, FRONT_SUFFIX, PAINTING_RUN, type PartsFile, readFrom, tagOf } from './parts.ts';
import { waistPairs, waistBand, waistInfluences } from './waist.ts';
import { pivotWaistMesh, preserveWaistRest, refineWaistMesh, remapWaistDeforms, sharedWaistCopy, storedWorld, waistBottomMesh, waistBottomLayoutOf, type WaistMapping, type WaistPivotRequest } from './waistmesh.ts';
import { readTag } from './tags.ts';
import { EYE_GROUP_TAGS } from './propose.ts';
import { alphaAbove, crop, pad, type Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { boneHeat, type HeatDust, heatInfluences, HEAT_LIMITS, heatRow, latticeSilhouette, tracedSilhouette } from './heat.ts';
import { applyFaceSurfaceDeform, BODY_REAR_SHIFT_BONE, BODY_YAW_DIAL_BONE, BODYSHIFT_BONE, buildDepth25DTurn, type Depth25DTurnOptions, FACE_RATED_BAND, FACESHIFT_BONE, PITCH_DIAL_BONE, REAR_SHIFT_BONE, resolveTurnGrid, TURN_BONE, TURN_CARRIER_TAG, TURN_GRID_MAX_TRIANGLES_PER_SLOT, TURN_GRID_MAX_TRIANGLES_TOTAL, TURN_PLACES, TURN_RIDER_APART, TURN_RIDER_TAGS, turnRiderDepth, type TurnSpec, turnConstraintName, turnFractions, turnNearest, turnSurfaceBone, turnTwin, turnUnitBone, YAW_DIAL_BONE } from './turn.ts';
import { type CoupledTurnBandReport } from './turnband.ts';
import { DISTANCE_EXPONENT, type Influence, influences, type InfluenceLimits, type MeshInfluences, meshLimits, type Segment } from './weights.ts';
import { turnContourBands } from './turnoverlap.ts';
import { PAD, type RigBone, type WeightEntry, type MeshAttachment, type RegionAttachment, type RigSpec, type DetachedRule, type TurnRow, type IdleKeys, DEFAULT_IDLE_KEYS, IDLE_DRIVES_MESHES_WHY, SETS_SPEC, type AttachmentSetsFile, type RigOutput, STILL_SUFFIX } from './rig-model.ts';
import { writtenShares, nothingKeptProblem, latticeShares, roundShares, smoothForkShares, meshBoundBones, type MeshReport, type InfluenceMeshReport, influenceReach, fixedTriangleRow, rasterAlpha, influenceLattice, influenceReachHolds, influenceReachProblem, type ContourMeshReport, ribsRow, type StrayCleared, type AutoMeshReport, limbBandShares } from './rig-mesh.ts';
import { places, HEAD_UP_BONE, EYE_BONES, type Bone, pt, orderParentsFirst, setupFrames } from './rig-frames.ts';
import { poseRigBonesForDrawn, deriveAlternateDrawn, spliceFrontSlots, expandAttachmentTracks } from './rig-sets.ts';
import { detachedRules, applyStops, turnSurfaceMeshes, turnNeighbourMeshes } from './rig-turn.ts';
import { resolveRigInputs } from './rig-inputs.ts';

export { PAD, type RigBone, type WeightEntry, type MeshAttachment, type RegionAttachment, type RigSpec, type DetachedRule, type TurnRow, IDLE_KEYS, type IdleKeys, DEFAULT_IDLE_KEYS, idleKeysOf, isIdleKeys, type RigCommand, IDLE_DRIVES_MESHES_WHY, SETS_SPEC, SETS_FILE, type AttachmentSetsFile, type RigOutput, STILL_SUFFIX } from './rig-model.ts';
export { writtenShares, nothingKeptProblem, latticeShares, roundShares, FORK_SMOOTH_PASSES, FORK_SMOOTH_SELF, FORK_SMOOTH_FLOOR, FORK_SMOOTH_MAX_INFLUENCES, smoothForkShares, meshBoundBones, type MeshReport, type InfluenceMeshReport, INFLUENCE_THRESHOLD, influenceReach, influenceFarthest, influenceReachHolds, influenceReachProblem, type LatticeMeshReport, type ContourMeshReport, type RibsRow, type StrayCleared, type AutoMeshReport, opaqueCount } from './rig-mesh.ts';
export { OFFSET_PLACES, FLAT_PLACES, FACE_BONES, type FaceAxis, type RigAxis, FACE_AXIS_NAME, HEAD_UP_BONE, FACE_TIPS_AXIS_NAME, tipRoundingBound, EYE_BONES } from './rig-frames.ts';
export { poseRigBonesForDrawn, deriveAlternateDrawn, blinkHoldProblems } from './rig-sets.ts';
export { detachedRules, turnNeighbourMeshes } from './rig-turn.ts';
export { rigJsonText, flattenRig } from './rig-flatten.ts';
export { ARM_SPLIT_MIGRATION, ARM_SPLIT_REMEDY } from './rig-inputs.ts';

/**
 * Issue #903: midpoint of absolute setup eye-line rolls measured on the public
 * controls (maximum 4.864514437760526 degrees across the five parts examples,
 * dancer and the head-turn demo) and three-quarter (32.106255955117845 degrees).
 * This separates those inputs; it is not an anatomical or visual-quality bar.
 */
const HEAD_TURN_ROLL_LIMIT = (4.864514437760526 + 32.106255955117845) / 2;

/**
 * The eye line (issue #239). It exists when parts.json holds an eye on each
 * side — the first part tagged `eyewhite-r` and the first tagged `eyewhite-l`
 * (a cut's piece is neither), the parts `propose` stands `eye_r` and `eye_l`
 * on — and config.bones declares both eye bones. Its angle is read off the
 * two eye bones' origins as the config writes them, image-left to
 * image-right, in Spine's axes through the one y flip: the very line rigc's
 * A51 draws through those bones, so the face bones stand on what the gate
 * measures (the eyewhites' unrounded centres would sit up to a rounding off
 * it — demo's half pixel was 0.47 degrees), and a moved eye bone moves the
 * line with it. Null with the reason when an eyewhite or an eye bone is
 * missing, or when the two eye bones share a column, so the line has no
 * left-to-right direction to read.
 */
export function eyeLine(parts: PartsFile, eyeBones: ReadonlyMap<string, Point>): { degrees: number; parts: [string, string] } | { degrees: null; parts: string[]; none: string } {
  const H = parts.rig_size[1];
  const found = EYE_GROUP_TAGS.map((tag) => ({ tag, part: parts.parts.find((p) => tagOf(p.from) === tag && p.cut_from === undefined) }));
  const have = found.flatMap((f) => (f.part === undefined ? [] : [f.part]));
  if (have.length < 2) {
    const missing = found.filter((f) => f.part === undefined).map((f) => f.tag);
    return { degrees: null, parts: have.map((p) => p.name), none: `parts.json holds no part tagged ${missing.join(' or ')} (a cut's piece is not counted), so there is no eye line` };
  }
  const names = have.map((p) => p.name);
  const absent = EYE_BONES.filter((n) => !eyeBones.has(n));
  if (absent.length > 0) return { degrees: null, parts: names, none: `config.bones declares no single bone ${absent.join(' or ')}, so there is no pair of eye bones for the eye line to run through` };
  const [a, b] = EYE_BONES.map((n) => eyeBones.get(n) as Point);
  if (a[0] === b[0]) return { degrees: null, parts: names, none: `${EYE_BONES[0]} ${pt(a)} and ${EYE_BONES[1]} ${pt(b)} share the column x = ${a[0]}, so the eye line has no left-to-right direction to read` };
  // The one derivation of the roll (issue #250): propose's head frame reads the same function on the same origins.
  return { degrees: eyeLineDegrees(a, b, H), parts: [names[0], names[1]] };
}

/** A fraction as the turn refusals print it: signed, 4 places. */
function signed4(v: number): string {
  const r = pyRound(v, 4);
  return `${r >= 0 ? '+' : '-'}${Math.abs(r).toFixed(4)}`;
}

/**
 * Issue #535: `CONFIG_TURN_RIDER_DEPTH` — an authored `turn.depths` entry for a
 * rider by bone ({@link turnRidersByBone}: a part every ownable bone of which
 * another carried part hosts, the host being the one binding it with the most
 * `opaque_px`) whose fraction differs from its host's by more than
 * {@link TURN_RIDER_APART} of the dial: the ornament would float off what it is
 * pinned to. Read here, not by the config loader, because the host is chosen by
 * `opaque_px`, which only parts.json holds. The candidates are the parts
 * `turn.depths` carries, in parts.json order; a face rider (issue #271: a part
 * from an eye-group, nose or mouth layer beside exactly one part from a `face`
 * layer) is read by its tag, never by its bones, as `propose` reads it.
 */
function turnRiderProblems(turn: TurnSpec, cfg: CharacterConfig, recs: PartsFile['parts']): Problem[] {
  if (turn.depths === undefined || turn.pivot === undefined) return [];
  const depths = turn.depths;
  const pivot = turn.pivot;
  const baseOf = (from: string): string | null => {
    const t = tagOf(from);
    return t === null ? null : (readTag(t)?.base ?? null);
  };
  const faces = recs.filter((r) => baseOf(r.from) === TURN_CARRIER_TAG && r.cut_from === undefined);
  const tagRider = (from: string): boolean => {
    const b = baseOf(from);
    return faces.length === 1 && b !== null && TURN_RIDER_TAGS.includes(b);
  };
  const carried = recs.filter((r) => Object.hasOwn(depths, r.name) && !tagRider(r.from));
  const { riders } = turnRidersByBone(cfg, carried.map((r) => ({ part: r.name, area: r.opaque_px })));
  if (riders.size === 0) return [];
  const nearest = turnNearest(depths);
  if (nearest === null) return [];
  const span = pivot - nearest.depth;
  const order = recs.map((r) => r.name);
  const frac = new Map(turnFractions(turn, order).map((f) => [f.part, f.fraction]));
  const problems: Problem[] = [];
  for (const [part, ride] of riders) {
    const fp = frac.get(part) as number;
    const fh = frac.get(ride.host) as number;
    const diff = Math.abs(fp - fh);
    if (!(diff > TURN_RIDER_APART)) continue;
    const above = order.indexOf(part) > order.indexOf(ride.host);
    const want = pyRound(turnRiderDepth(depths[ride.host], above), TURN_PLACES + 3);
    problems.push({
      code: 'CONFIG_TURN_RIDER_DEPTH',
      object: `config.turn.depths.${part}`,
      detail:
        `is ${depths[part]}, fraction ${signed4(fp)} of the dial; "${part}" rides "${ride.host}" by bone — every ownable bone it binds (${ride.bones.join(', ')}) is hosted by "${ride.host}", the carried part binding it with the most opaque px — ` +
        `whose depth ${depths[ride.host]} travels ${signed4(fh)}: the difference ${pyRound(diff, 4)} is more than ${TURN_RIDER_APART} of pivot − nearest (${pivot} − ${nearest.depth} = ${pyRound(span, TURN_PLACES)}), so at the dial's x the part leaves what it rides by ${pyRound(diff, 4)} of it; ` +
        `the host's depth ${above ? '−' : '+'} 0.001 (${want}, drawn ${above ? 'above' : 'under'} it) is required, or redraft the turn with propose --full/--head`,
    });
  }
  return problems;
}

/**
 * The turn control (issue #251, `src/turn.ts`), added to a built rig in place:
 * the control {@link TURN_BONE} under `root` at its origin, nothing keying it;
 * for each part `config.turn.depths` lists, in parts.json order, a leaf twin of
 * every bone the part's slots bind (its region's bone, a blink.still piece's
 * bone, a mesh's slot bone and every bone its weights name), in `bones`
 * declaration order (issue #746) — an identity child,
 * x 0, y 0, no rotation, so its world transform is its bone's exactly and every
 * idle key, physics step or constraint on the bone reaches it — the part's
 * slots and weights moved onto the twins, and one transform constraint per part
 * that adds `fraction · turn.x` to each twin's world x (`localSource`, read
 * off the control's local x; world target; `additive`).
 *
 * Why its own twins and not the `<bone>_ctl` controls: a control is a parent,
 * keyed by the idle, and carries every part on its bone and every bone under
 * it, so it cannot hold two parts at two depths; a leaf twin per part and bone
 * moves that part and nothing else, and nothing else keys or constrains it. A
 * mesh moves as a whole because its weights sum to 1 and every twin it binds
 * moves by the same world offset.
 *
 * At rest the control's x is 0, so each constraint adds `0 · fraction` to
 * world x. At rest: with `turn` declared, no pixel differs by more than 1
 * level at dial 0 (not byte-identical; the cause is float noise in the
 * identity child bones, and the constraints add nothing); without `turn`,
 * byte-identical. The constraints come
 * after the config's own, so a physics constraint on a bone has run before its
 * twin is moved. A part at the pivot depth (fraction 0) gets no twin and no
 * constraint. A name the turn needs that is taken is refused by name
 * (`RIG_TURN_NAME_FREE`).
 */
export function applyTurn(
  turn: TurnSpec,
  order: readonly string[],
  bones: RigBone[],
  slots: RigSpec['slots'],
  skin: RigSpec['skins']['default'],
  constraints: readonly ConfigConstraint[],
  frontSlots: ReadonlySet<string> = new Set(),
  slotFamilies: ReadonlyMap<string, readonly string[]> = new Map(),
  stops: ReadonlyArray<{ links: readonly string[] }> | null = null,
  orderByDeclaration: boolean = true,
): { constraints: Array<Record<string, unknown>>; detached: DetachedRule[]; rows: TurnRow[] } {
  const problems: Problem[] = [];
  const undrawn = new Map<string, string>();
  for (const s of stops ?? []) for (const l of s.links) undrawn.set(`${l}_d`, l);
  const boneOrder = new Map(bones.map((b, i) => [b.name, i * 2]));
  const orderOf = (b: string): number => {
    const direct = boneOrder.get(b);
    if (direct !== undefined) return direct;
    const base = undrawn.get(b);
    const baseIdx = base === undefined ? undefined : boneOrder.get(base);
    if (baseIdx === undefined) throw new Error(`applyTurn: bound bone "${b}" is not in bones`);
    return baseIdx + 1;
  };
  const taken = new Set(bones.map((b) => b.name));
  const transforms = new Set(constraints.filter((c) => c.type === 'transform').map((c) => c.name));
  if (taken.has(TURN_BONE)) problems.push({ code: 'RIG_TURN_NAME_FREE', object: `bone "${TURN_BONE}"`, detail: 'is the control the rig stage adds for config.turn, and the rig already has a bone of that name; rename it' });
  const rows: TurnRow[] = [];
  for (const f of turnFractions(turn, order)) {
    const row: TurnRow = { ...f, twins: [] };
    rows.push(row);
    if (f.fraction === 0) continue;
    const family = new Set(slotFamilies.get(f.part) ?? [f.part]);
    // A declared front slot (issue #664) rides its part; a part merely named `<part>_front` is a part of its own.
    const mine = slots.filter((sl) => family.has(sl.name) || sl.name === `${f.part}${STILL_SUFFIX}` || (sl.name === `${f.part}${FRONT_SUFFIX}` && frontSlots.has(sl.name)));
    const bound: string[] = [];
    const bind = (b: string): void => {
      if (!bound.includes(b)) bound.push(b);
    };
    for (const sl of mine) {
      bind(sl.bone);
      for (const att of Object.values(skin[sl.name] ?? {})) if ('type' in att && att.weights !== undefined) for (const v of att.weights) for (const w of v) bind(w.bone);
    }
    for (const b of bound) orderOf(b);
    if (orderByDeclaration) bound.sort((a, b) => orderOf(a) - orderOf(b));
    for (const b of bound) {
      const twin = turnTwin(f.part, b);
      if (taken.has(twin)) problems.push({ code: 'RIG_TURN_NAME_FREE', object: `bone "${twin}"`, detail: `is the twin that carries part "${f.part}" on "${b}" under config.turn, and the rig already has a bone of that name; rename it` });
      taken.add(twin);
      row.twins.push({ bone: b, twin });
    }
    const cname = turnConstraintName(f.part);
    if (transforms.has(cname)) problems.push({ code: 'RIG_TURN_NAME_FREE', object: `transform constraint "${cname}"`, detail: `is the constraint that carries part "${f.part}" under config.turn, and config.constraints already names a transform constraint so; rename it` });
  }
  refuseIfAny(problems);
  bones.push({ name: TURN_BONE, parent: ROOT_BONE, x: 0, y: 0 });
  const out: Array<Record<string, unknown>> = [];
  const detached: DetachedRule[] = [];
  for (const row of rows) {
    if (row.twins.length === 0) continue;
    const family = new Set(slotFamilies.get(row.part) ?? [row.part]);
    const twinOf = new Map(row.twins.map((t) => [t.bone, t.twin]));
    for (const t of row.twins) bones.push({ name: t.twin, parent: t.bone, x: 0, y: 0 });
    for (const sl of slots) {
      if (!family.has(sl.name) && sl.name !== `${row.part}${STILL_SUFFIX}` && !(sl.name === `${row.part}${FRONT_SUFFIX}` && frontSlots.has(sl.name))) continue;
      sl.bone = twinOf.get(sl.bone) as string;
      const atts = skin[sl.name] ?? {};
      for (const [k, att] of Object.entries(atts)) {
        if ('type' in att && att.weights !== undefined) atts[k] = { ...att, weights: att.weights.map((v) => v.map((w) => ({ ...w, bone: twinOf.get(w.bone) as string }))) };
      }
    }
    const cname = turnConstraintName(row.part);
    out.push({ type: 'transform', name: cname, bones: row.twins.map((t) => t.twin), source: TURN_BONE, localSource: true, additive: true, properties: { x: { to: { x: { scale: row.fraction } } } } });
    for (const t of row.twins) {
      detached.push({ bone: TURN_BONE, notUnder: t.twin, why: `rig-parts: "${TURN_BONE}" is the source of transform constraint "${cname}" (config.turn, issue #251), and "${t.twin}" is a bone it drives; under it, driving it would move what it follows` });
    }
  }
  return { constraints: out, detached, rows };
}

function rigContour(p: PartsFile['parts'][number], img: Raster, spec: ContourSpec, ribs: ContourChainRibs[]) {
  const ox = p.x - PAD;
  const oy = p.y - PAD;
  const regions: ContourRegion[] = contourRegionsOf(spec).map((rg) =>
    rg.shape === 'circle'
      ? { name: rg.name, shape: 'circle', cx: rg.cx - ox, cy: rg.cy - oy, r: rg.r, spacing: rg.spacing, band: rg.band }
      : { name: rg.name, shape: 'polygon', points: rg.points.map(([x, y]) => [x - ox, y - oy]), spacing: rg.spacing, band: rg.band },
  );
  return contourMesh(p.name, { width: img.width, height: img.height, alpha: rasterAlpha(img) }, {
    threshold: ART_ALPHA, tolerance: spec.tolerance, margin: spec.margin, spacing: spec.spacing,
    ...(spec.maxEdge === undefined ? {} : { maxEdge: spec.maxEdge }), budget: spec.budget, stray: spec.stray,
    ...(spec.bridges === undefined ? {} : { bridges: spec.bridges }), regions, ...(ribs.length === 0 ? {} : { ribs }),
  });
}

/** The transition the same topology will need when rig binds the proposed mesh. */
export function draftClothHoldRow(p: PartsFile['parts'][number], image: Raster, mesh: MeshSpec, row: number): number | null {
  const img = pad(image, PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
  const oy = p.y - PAD;
  if ('influence' in mesh) {
    try {
      const m = influenceLattice(img, rasterAlpha(img), mesh.influence.cell);
      return fixedTriangleRow(row, oy, m.points, m.triangles);
    } catch {
      return null;
    }
  }
  if ('contour' in mesh) {
    const m = rigContour(p, img, mesh.contour, []);
    return Array.isArray(m) ? null : fixedTriangleRow(row, oy, m.vertices, m.triangles);
  }
  if ('grid' in mesh) {
    const m = latticeMesh(p.name, alphaAbove(img, ART_ALPHA), mesh.grid);
    return 'code' in m ? null : fixedTriangleRow(row, oy, m.vertices, m.triangles);
  }
  return null;
}

const RIG_MOTION_REBIND = new WeakMap<MotionSpec, (output: RigOutput) => void>();

/** Rebind the generated turn and the animation merge hook to a settled replay's rig. */
export function rebindRigMotion(output: RigOutput): void {
  RIG_MOTION_REBIND.get(output.motion)?.(output);
}

/**
 * Build the rig. `images` holds every parts.json part's PNG by part name.
 * Every problem found is thrown at once, as one `PartsError`. `reduce` runs each
 * automatic part's reduction, `runReduction` unless a caller hands one that
 * reuses a reduction it already ran on the same input (issue #135).
 */
export function buildWaistPairSource(
  cfg: CharacterConfig,
  parts: PartsFile,
  images: ReadonlyMap<string, Raster>,
  maxLoopPasses: number = ONE_LOOP_PASSES,
  idleKeys: IdleKeys = DEFAULT_IDLE_KEYS,
  reduce: Reducer = runReduction,
  turnOrderByDeclaration: boolean = true,
): RigOutput {
  const resolved = resolveRigInputs(cfg, parts, images, from => readFrom(from)?.run === PAINTING_RUN);
  cfg = resolved.cfg;
  const { table, meshSegments, meshSegmentEntries, stills } = resolved;
  const { B, chains, chainLines } = table;
  const configuredAlts = cfg.assemble.alternates ?? [];
  const [W, H] = parts.rig_size;
  const CX = W / 2;
  const problems: Problem[] = [];
  const fail = (code: string, object: string, detail: string): void => {
    problems.push({ code, object, detail });
  };
  const motion = idleMotion(cfg, chains);
  const meshBones = new Set<string>();
  for (const segs of meshSegments.values()) for (const s of segs) meshBones.add(s.bone);
  // A contour region's control bone is weighted to like a segment's bone (issue #84), so the idle's keys on it move
  // to its control under `ctl` as theirs do. A config with no contour region adds nothing here.
  for (const m of Object.values(cfg.meshes)) if ('contour' in m) for (const rg of contourRegionsOf(m.contour)) meshBones.add(rg.bone);
  for (const m of Object.values(cfg.meshes)) if ('auto' in m) for (const rg of m.auto.regions ?? []) if (weightsABone(rg)) meshBones.add(rg.bone);
  for (const m of Object.values(cfg.meshes)) if ('explicit' in m) for (const row of explicitWeightRows(m)) for (const w of row) meshBones.add(w.bone);
  // Accepted final bindings may already name a stop's drawn link. Its source link still needs the idle control.
  for (const stop of cfg.stops ?? []) for (const link of stop.links ?? chains.get(stop.chain) ?? []) {
    if (meshBones.has(`${link}_d`)) meshBones.add(link);
  }
  const meshKeyed = controlledBones(motion, meshBones);
  const controls = idleKeys === 'ctl' ? meshKeyed : [];
  for (const k of controls) {
    const ctl = `${k}${CONTROL_SUFFIX}`;
    if (B.has(ctl)) {
      fail('RIG_CONTROL_NAME_FREE', `bone "${k}"`, `is keyed by the idle and weighted to by a mesh, so it needs the control bone "${ctl}", and config.bones already declares a bone of that name`);
    }
  }
  // The face's up-axis bone is the rig stage's (issue #250): a config bone of that name would be shadowed.
  if (B.has(HEAD_UP_BONE)) fail('RIG_HEAD_UP_NAME_FREE', `bone "${HEAD_UP_BONE}"`, `is the bone the rig stage adds under head to carry the face's up axis (issue #250), and config.bones already declares a bone of that name; rename it`);
  // A two-bone ik over a link and its child link stops being one when the
  // child gets a control: `<child>_ctl` stands between them. rig-c 2.15.0
  // refuses that pair by name (issue #103); the rig stage adds the flag to
  // rigc's line (`ctlRemedies`, src/build.ts).
  refuseIfAny(problems);
  for (const k of controls) {
    const { inherit, ...b } = B.get(k) as Bone;
    const ctl = `${k}${CONTROL_SUFFIX}`;
    // Issue #348: the declared mode belongs to the bone hanging from the declared parent, which is now the control.
    B.set(ctl, { name: ctl, parent: b.parent, x: b.x, y: b.y, ...(inherit === undefined ? {} : { inherit }) });
    B.set(k, { ...b, parent: ctl });
  }
  moveKeysToControls(motion, controls);
  const { spineX, spineY, turn, bones, world, faceAxis, line } = setupFrames(cfg, parts, table, controls, eyeLine);

  // ---- attachments -------------------------------------------------------
  const slots: RigSpec['slots'] = [];
  const slotFamilies = new Map<string, string[]>();
  const pendingIslandSlots: Array<{ part: string; index: number; prevSlot: string; before?: string; row: RigSpec['slots'][number] }> = [];
  const addSlots = (part: string, ...rows: RigSpec['slots']): void => {
    slots.push(...rows);
    slotFamilies.set(part, [...(slotFamilies.get(part) ?? []), ...rows.map((s) => s.name)]);
  };
  const skin: RigSpec['skins']['default'] = {};
  const meshReport: MeshReport[] = [];
  const contourRegionSummaries = new Map<string, NonNullable<NonNullable<Depth25DTurnOptions['surfaceMeshes']>[number]['contourRegions']>>();
  const contourBandVertices = new Map<string, Array<number | undefined>>();
  const outImages: Array<[string, Raster]> = [];
  const depthReferences: NonNullable<RigOutput['depthReferences']> = [];
  const emitDepth = (part: string, reference: PartDepthReference, scalar: Raster): void => {
    const prev = outImages.find(([file]) => foldName(file) === foldName(reference.image)); if (prev !== undefined) {
      fail('DEPTH_SHEET_UNAMBIGUOUS', reference.image, `part "${part}" sheet "${reference.image}" and "${prev[0]}" collides with an emitted asset; choose noncolliding part/sheet names`);
      return;
    }
    const art = images.get(part);
    const isTurnPart = cfg.turn?.roles?.[part] !== undefined || cfg.turn?.body?.roles?.[part] !== undefined;
    const image =
      isTurnPart && art !== undefined && art.width === scalar.width && art.height === scalar.height
        ? padTurnDepthSheet(scalar, art, PAD)
        : padDepthSheet(scalar, PAD);
    outImages.push([reference.image, image]);
    depthReferences.push({ part, size: [image.width, image.height], depth: reference });
  };

  const loopPasses: Record<string, number> = {};
  const autoMotion: AutoMotionCase[] = [];
  const waistTargets = new Map<string, WaistMapping>();
  const waistLayouts = new Map<string, { slot: string; lm: LatticeMesh; origin: [number, number] }>();
  const waistRegions = new Map<string, { slot: string; region: RegionAttachment; origin: [number, number]; size: [number, number]; bones: RigBone[] }>();
  const waistOld = (lm: LatticeMesh, file: string, w: number, h: number, ox: number, oy: number, segsAt: (y: number) => readonly Segment[], r: number, limits: InfluenceLimits, exponent: number, frames: ReadonlyMap<string, BoneTransform>): MeshAttachment => ({
    type: 'mesh', image: file, width: w, height: h, triangles: lm.triangles, hull: lm.hull,
    uvs: lm.vertices.flatMap(([x, y]) => [pyRound(x / w, 6), pyRound(y / h, 6)]),
    weights: lm.vertices.map(([x, y]) => {
      const shares = influences([x + ox, y + oy], segsAt(y + oy), r, limits, exponent);
      const rounded = limits.floor === 'continuous' ? roundShares(shares) : latticeShares(shares);
      return rounded.map(({ bone, weight }) => { const p = toBoneLocal(frames.get(bone) as BoneTransform, spineX(x + ox), spineY(y + oy)); return { bone, x: places(p[0]), y: places(p[1]), weight }; });
    }),
  });
  // A region's centre in its bone's setup frame; on a turned bone the image
  // is turned back by the bone's world rotation, so it is drawn upright.
  const region = (image: string, bone: string, cx: number, cy: number): RegionAttachment => {
    const [x, y] = toBoneLocal(world.get(bone) as BoneTransform, spineX(cx), spineY(cy));
    const deg = turn.get(bone) as number;
    return deg === 0 ? { image, x: places(x), y: places(y) } : { image, x: places(x), y: places(y), rotation: places(normaliseDegrees(-deg)) };
  };
  // issue #188: the chains a mesh declared ribs on, in the order its segments name them, each chain's points and tip
  // carried into the part image by the same translation as every other position. No ribs declared, none.
  const chainRibs = (segments: ReadonlyArray<string | readonly [string, Point, Point]>, ribs: RibsSpec | undefined, ox: number, oy: number): ContourChainRibs[] => {
    if (ribs === undefined) return [];
    const named = [...new Set(segments.filter((sp): sp is string => typeof sp === 'string'))];
    return named.flatMap((chain) => {
      const line = chainLines.get(chain);
      const declared = ribs[chain];
      if (line === undefined || declared === undefined) return [];
      return [{ chain, points: line.map(([x, y]) => [x - ox, y - oy] as [number, number]), stations: declared.stations }];
    });
  };
  // Issue #417: on a declared dress (a topwear mesh carrying chest, hip and hip-rooted skirt tree chains, as
  // cloth.bottomwear.part drafts), skirt tree links carry no weight on vertices above the hip line (wy < hip.y): the
  // bodice is weighted by the torso's own bones (chest, hip, and any local region like a bust) at any influences cap;
  // below the hip line nothing changes.
  const hipChainLinks = new Set<string>();
  for (const links of chains.values()) {
    for (const l of links) {
      let cur: string | null = B.get(l)?.parent ?? null;
      while (cur !== null && cur !== 'hip' && cur !== 'chest') cur = B.get(cur)?.parent ?? null;
      if (cur === 'hip') hipChainLinks.add(l);
    }
  }
  const dressSegsAt = (p: PartsFile['parts'][number], segs: Segment[], heldRow?: number): ((wy: number) => Segment[]) => {
    const fixed = cfg.meshes[p.name]?.fixed_above;
    const hold = fixed === undefined ? null : segs.filter((s) => fixed.bones.includes(s.bone));
    const legacy = legacyDressSegsAt(p, segs);
    return (wy) => fixed !== undefined && hold !== null && wy <= (heldRow ?? fixed.row) ? hold : legacy(wy);
  };
  const legacyDressSegsAt = (p: PartsFile['parts'][number], segs: Segment[]): ((wy: number) => Segment[]) => {
    const hipBone = B.get('hip');
    if (hipBone === undefined) return () => segs;
    const isDress =
      tagOf(p.from) === 'topwear' &&
      segs.some((s) => s.bone === 'chest') &&
      segs.some((s) => s.bone === 'hip') &&
      segs.some((s) => hipChainLinks.has(s.bone));
    if (!isDress) return () => segs;
    const torso = segs.filter((s) => !hipChainLinks.has(s.bone));
    if (torso.length === 0) return () => segs;
    return (wy: number): Segment[] => (wy < hipBone.y ? torso : segs);
  };
  const waist = cfg.waist === undefined ? { pairs: new Map<string, import('./waist.ts').WaistPair>(), problems: [] } : waistPairs(parts.parts.filter((p) => p.name === cfg.waist!.top || p.name === cfg.waist!.bottom), cfg, meshSegments, B);
  problems.push(...waist.problems);
  refuseIfAny(problems);
  // A contour mesh (issue #84): `src/contour.ts` over the padded image, every refusal collected with the others;
  // the weights by `src/localweights.ts`; slot, uvs, bind positions and by-name weights written as the lattice's.
  // The config's region numbers are rig px; the part image's are rig px less (p.x − PAD, p.y − PAD) — a
  // translation, so every length (tolerance, margin, spacing, band, r) is the same number in both.
  const contourAttachment = (
    p: PartsFile['parts'][number],
    img: Raster,
    file: string,
    spec: ContourSpec,
    r: number,
    exponent: number | undefined,
    segs: Segment[],
    rule: WeightRule,
    ribSpec: { segments: ReadonlyArray<string | readonly [string, Point, Point]>; ribs?: RibsSpec },
    declared: MeshInfluences | undefined,
    out: Problem[],
  ): { attachment: MeshAttachment; report: ContourMeshReport } | null => {
    const limits = meshLimits(declared);
    const ox = p.x - PAD;
    const oy = p.y - PAD;
    const w = img.width;
    const h = img.height;
    const regions = contourRegionsOf(spec);
    const explicitRegions = spec.regions?.length ?? 0;
    // The shorthand appends its derived circles, which keep the legacy ramp.
    const weightRegions = spec.bust === undefined ? regions : regions.map((rg, index) =>
      index < explicitRegions ? rg : { ...rg, falloff: 'linear' as const },
    );
    const ribs = chainRibs(ribSpec.segments, ribSpec.ribs, ox, oy);
    const cm = rigContour(p, img, spec, ribs);
    if (Array.isArray(cm)) {
      out.push(...cm);
      return null;
    }
    // issue #161: under rule "heat", the field over the silhouette the outline was traced from (art above 8, holes
    // filled, grown by the margin), and every vertex's segment shares read off it instead of the distance rule.
    const heat = rule === 'heat' ? boneHeat(`config.meshes.${p.name}`, tracedSilhouette(cm.mask, ART_ALPHA, spec.margin), segs, ox, oy) : null;
    if (Array.isArray(heat)) {
      out.push(...heat);
      return null;
    }
    const fixed = cfg.meshes[p.name]?.fixed_above;
    const heldRow = fixed === undefined ? undefined : fixedTriangleRow(fixed.row, oy, cm.vertices, cm.triangles);
    const segsAt = dressSegsAt(p, segs, heldRow);
    const weights: WeightEntry[][] = [];
    const reached = regions.map(() => 0);
    const whole = regions.map(() => 0);
    const weighted = regions.map(() => 0);
    const bandVertices: Array<number | undefined> = [];
    let infl = 0;
    let maxInfl = 0;
    let overlapped = false;
    let emptied: { vertex: number; at: Point; capped: Influence[] } | null = null;
    let emptiedMore = 0;
    cm.vertices.forEach(([vx, vy], vi) => {
      const wx = vx + ox;
      const wy = vy + oy;
      const vSegs = segsAt(wy);
      const li = localInfluences([wx, wy], vSegs, r, weightRegions, limits, exponent ?? DISTANCE_EXPONENT, heat === null ? undefined : heatInfluences(heat, [vx, vy], limits), 'contour');
      if ('first' in li) {
        if (!overlapped) {
          let bustHint = '';
          if (spec.bust !== undefined) {
            const need: number[] = [];
            for (const rg of [regions[li.first], regions[li.second]]) {
              if (rg.name === 'bust_r' || rg.name === 'bust_l') {
                const apex = rg.name === 'bust_r' ? spec.bust.apex_r : spec.bust.apex_l;
                const d = edgeLength(spec.bust.cleavage[0] - apex[0], spec.bust.cleavage[1] - apex[1]);
                const dist = edgeLength(wx - apex[0], wy - apex[1]);
                need.push(pyRound(d - dist, 2));
              }
            }
            if (need.length > 0) {
              bustHint = ` (contour.bust.clearance >= ${Math.min(...need)} clears vertex ${vi})`;
            }
          }
          out.push({
            code: 'RIG_CONTOUR_REGIONS_OVERLAP',
            object: `config.meshes.${p.name}.contour.regions`,
            detail: `vertex ${vi} at rig (${wx}, ${wy}) takes weight ${pyRound(li.g1, 5)} from region "${regions[li.first].name}" and ${pyRound(li.g2, 5)} from region "${regions[li.second].name}"; each vertex may be reached by one region's falloff (its region and band) — move the regions apart or narrow a band${bustHint}`,
          });
        }
        overlapped = true;
        return;
      }
      if (li.influences.length === 0) {
        // issue #284: a declared cut that keeps no bone (nothingKeptProblem says when that can be); a region's bone would be kept.
        if (emptied === null) emptied = { vertex: vi, at: [wx, wy], capped: heat === null ? influences([wx, wy], vSegs, r, { maxInfluences: limits.maxInfluences, minWeight: 0 }, exponent ?? DISTANCE_EXPONENT) : heatInfluences(heat, [vx, vy], { maxInfluences: limits.maxInfluences, minWeight: 0 }) };
        else emptiedMore++;
        return;
      }
      if (li.region >= 0) {
        reached[li.region]++;
        if (li.g >= 1) whole[li.region]++;
      }
      const shares = writtenShares(li, limits.floor);
      if (li.region >= 0 && shares.some((s) => s.bone === regions[li.region].bone && s.weight > 0)) {
        weighted[li.region]++;
        if (li.region < explicitRegions && regions[li.region].falloff !== 'linear') bandVertices[vi] = li.region;
      }
      const ent: WeightEntry[] = shares.map(({ bone, weight }) => {
        const [x, y] = toBoneLocal(world.get(bone) as BoneTransform, spineX(wx), spineY(wy));
        return { bone, x: places(x), y: places(y), weight };
      });
      weights.push(ent);
      infl += ent.length;
      maxInfl = Math.max(maxInfl, ent.length);
    });
    if (overlapped) return null;
    if (emptied !== null) {
      out.push(nothingKeptProblem(p.name, limits.floor, emptied, emptiedMore));
      return null;
    }
    const uvs: number[] = [];
    for (const [x, y] of cm.vertices) uvs.push(pyRound(x / w, 6), pyRound(y / h, 6));
    const bones = new Set(segs.map((s) => s.bone));
    for (const rg of regions) bones.add(rg.bone);
    if (explicitRegions > 0) {
      // Keep an empty map entry for all-linear contours so the solver uses
      // the authored opt-out instead of inferring regions from bone names.
      contourBandVertices.set(p.name, bandVertices);
      contourRegionSummaries.set(
        p.name,
        regions.slice(0, explicitRegions).map((rg, index) => ({
          index,
          name: rg.name,
          shape: rg.shape,
          bone: rg.bone,
          weightedVertices: weighted[index],
          ...(rg.cover === undefined ? {} : { cover: rg.cover }),
        })),
      );
    }
    const rep = cm.report;
    return {
      attachment: { type: 'mesh', image: file, width: w, height: h, uvs, triangles: cm.triangles, hull: cm.hull, weights },
      report: {
        part: p.name,
        vertices: cm.vertices.length,
        triangles: cm.triangles.length / 3,
        hull: cm.hull,
        bones: [...bones].sort(),
        max_influences: maxInfl,
        mean_influences: pyRound(infl / cm.vertices.length, 2),
        art_coverage: pyRound(rep.coveredArtPixels / (rep.artPixels + rep.strayPixels + (rep.bridges?.faint ?? []).reduce((t, f) => t + f.art, 0)), 5),
        mode: 'contour',
        ...(exponent === undefined ? {} : { exponent }),
        ...(declared === undefined ? {} : { influences: declared }),
        ...(ribSpec.ribs === undefined ? {} : { ribs: ribsRow(ribSpec.ribs, cm.ribs ?? []) }),
        params: { tolerance: spec.tolerance, margin: spec.margin, spacing: spec.spacing, ...(spec.maxEdge === undefined ? {} : { maxEdge: spec.maxEdge }), budget: spec.budget ?? null, stray: spec.stray ?? null, ...(spec.bridges === undefined ? {} : { bridges: spec.bridges }) },
        contour: rep,
        regions: regions.map((rg, k) => ({ name: rg.name, bone: rg.bone, reached: reached[k], whole: whole[k] })),
        ...(heat === null ? {} : { heat: heatRow(heat) }),
      },
    };
  };
  // An influence mesh (issue #378): rig-c's segments lattice and its influence pull, both computed by rig-c's own
  // promised functions (`buildSegmentsLattice`, `segmentDistance`, `influenceShares`, rig-c/core#1450) in the padded
  // part's pixels — the frame the generator reads — and written as explicit weights, bound exactly as a lattice
  // vertex is. Before any share is taken the radius is held to the farthest vertex's nearest link
  // (`RIG_INFLUENCE_REACH`): a vertex no link reaches would be refused by rig-c's own rule, and the figure that
  // fixes it is that distance.
  const influenceAttachment = (
    p: PartsFile['parts'][number],
    img: Raster,
    file: string,
    spec: InfluenceMeshSpec,
    segs: readonly Segment[],
    entries: readonly number[],
    out: Problem[],
  ): { attachment: MeshAttachment; report: InfluenceMeshReport } | null => {
    const ox = p.x - PAD;
    const oy = p.y - PAD;
    const w = img.width;
    const h = img.height;
    const at = `config.meshes.${p.name}.influence`;
    const alpha = rasterAlpha(img);
    let lattice: SegmentsLattice;
    try {
      lattice = influenceLattice(img, alpha, spec.influence.cell);
    } catch (err) {
      out.push({ code: 'RIG_INFLUENCE_LATTICE', object: `${at}.cell`, detail: `rig-c's segments lattice refused part "${p.name}" at cell ${spec.influence.cell}: ${(err as Error).message}` });
      return null;
    }
    const names = [...new Set(segs.map((s) => s.bone))];
    const index = new Map(names.map((n, k) => [n, k]));
    const local: EntrySegment[] = segs.map((s, k) => ({ bone: index.get(s.bone) as number, entry: entries[k], a: [s.a[0] - ox, s.a[1] - oy], b: [s.b[0] - ox, s.b[1] - oy] }));
    const reach = influenceReach(lattice.points, local, names);
    if (!influenceReachHolds(spec.influence.radius, reach.distance)) {
      out.push(influenceReachProblem(p.name, spec.influence.radius, reach, ox, oy));
      return null;
    }
    const weights: WeightEntry[][] = [];
    let infl = 0;
    let maxInfl = 0;
    let capped = 0;
    let widest = 0;
    const pulled: Influence[][] = [];
    for (const [vi, [x, y]] of lattice.points.entries()) {
      const r = influenceShares([x, y], local, spec.influence);
      if ('nearest' in r) {
        // Not reached after the reach check passed: a defect here, not an input to word.
        throw new Error(`influenceAttachment: vertex ${vi} of "${p.name}" is reached by no link after the radius held`);
      }
      if (r.inReach > spec.influence.max) capped++;
      widest = Math.max(widest, r.inReach);
      pulled.push(r.weights.map((e) => ({ bone: names[e.control ?? 0], weight: e.weight })));
    }
    // Issue #615: `hold_tip: true`, declared on the mesh (propose writes it from the recipe's `split.hold_tip`), smooths
    // the pulled shares by the lattice's held-fork passes, capped at the declared `max`; absent, the shares are rig-c's.
    const shares = spec.influence.hold_tip === true ? smoothForkShares(pulled, lattice.triangles, spec.influence.max) : pulled;
    const fixed = cfg.meshes[p.name]?.fixed_above;
    const heldRow = fixed === undefined ? undefined : fixedTriangleRow(fixed.row, oy, lattice.points, lattice.triangles);
    const segsAt = dressSegsAt(p, [...segs], heldRow);
    for (const [vi, [x, y]] of lattice.points.entries()) {
      const wx = x + ox;
      const wy = y + oy;
      const row = heldRow !== undefined && wy <= heldRow
        ? roundShares(influences([wx, wy], segsAt(wy), spec.influence.cell, { maxInfluences: spec.influence.max, minWeight: 0 }))
        : shares[vi];
      const ent: WeightEntry[] = row.map(({ bone, weight }) => {
        const [bx, by] = toBoneLocal(world.get(bone) as BoneTransform, spineX(wx), spineY(wy));
        return { bone, x: places(bx), y: places(by), weight };
      });
      weights.push(ent);
      infl += ent.length;
      maxInfl = Math.max(maxInfl, ent.length);
    }
    const vertices = lattice.points.map(([x, y]) => [x, y] as Point);
    const n = vertices.length;
    return {
      attachment: { type: 'mesh', image: file, width: w, height: h, uvs: lattice.uvs, triangles: lattice.triangles, hull: lattice.hullVertices, weights },
      report: {
        part: p.name,
        vertices: n,
        triangles: lattice.triangles.length / 3,
        hull: lattice.hullVertices,
        bones: [...names].sort(),
        max_influences: maxInfl,
        mean_influences: pyRound(infl / n, 2),
        art_coverage: pyRound(artCoverage({ vertices, triangles: lattice.triangles }, alphaAbove(img, ART_ALPHA)), 5),
        mode: 'influence',
        influence: { ...spec.influence },
        reach: { farthest: pyRound(reach.distance, 4), at: [pyRound(reach.at[0] + ox, 4), pyRound(reach.at[1] + oy, 4)], nearest: reach.bone, capped, widest },
        lattice: { ...lattice.report },
      },
    };
  };
  // An automatic mesh (issue #126, item 2): the contour source at alpha 1 and above, rig-c's reduceMesh, and
  // the result used only when accepted (`src/automesh.ts`). Its weights are rig-c's by name — a survivor's are
  // the source's bit for bit, an inserted vertex's interpolated — rounded by roundShares (the author's minWeight
  // replaces the 0.03 floor that makes the lattice's rounding safe, so every vertex closes on its heaviest entry)
  // and bound exactly as a contour vertex is.
  const boneOrder = bones.map((b) => b.name);
  // What the amplitude derivation reads (src/autoamplitude.ts), named here because autoAttachment's own `bones` and `motion` shadow them.
  const rigBones = bones;
  const idle = motion;
  // Each bone's setup joint in crop px (src/autoenvelope.ts reads it as the pivot of the skinning envelope), off the
  // rig's bones as written: x back across the root, y through the one door — cropToSpineY is its own inverse (y ↦ H − y).
  const joints = new Map<string, readonly [number, number]>(bones.map((b) => {
    const m = world.get(b.name) as BoneTransform;
    return [b.name, [m.worldX + CX, cropToSpineY(m.worldY, H)] as const];
  }));
  const autoAttachment = (
    p: PartsFile['parts'][number],
    img: Raster,
    file: string,
    spec: AutoSpec,
    r: number,
    exponent: number | undefined,
    segs: Segment[],
    rule: WeightRule,
    ribSpec: { segments: ReadonlyArray<string | readonly [string, Point, Point]>; ribs?: RibsSpec },
    out: Problem[],
  ): { attachment: MeshAttachment; report: AutoMeshReport; motion: AutoMotionCase } | null => {
    const ox = p.x - PAD;
    const oy = p.y - PAD;
    const w = img.width;
    const h = img.height;
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = img.data[i * 4 + 3];
    const mask = { width: w, height: h, alpha };
    const object = `config.meshes.${p.name}.auto`;
    const regions = spec.regions ?? [];
    // issue #196: the declared bends, as a list, each chain's links resolved (the loader held each chain to the segments).
    const segmentChains = ribSpec.segments.filter((x): x is string => typeof x === 'string' && chains.has(x));
    const stimulus: StimulusPose[] | null =
      spec.stimulus === undefined ? null : (Array.isArray(spec.stimulus) ? spec.stimulus : [spec.stimulus]).map((x) => ({ chain: x.chain, degrees: x.degrees, links: [...(chains.get(x.chain) ?? [])] }));
    const source = autoSource(p.name, mask, spec, chainRibs(ribSpec.segments, ribSpec.ribs, ox, oy));
    if (Array.isArray(source)) {
      out.push(...source.map((q) => ({ ...q, detail: `${q.detail} (the automatic mode's source, at alpha ${AUTO_THRESHOLD} and above)` })));
      return null;
    }
    // One mask for every reader of the part (issue #172): under a declared `source.stray` the islands the trace left
    // out are cleared from the art the reduction, its source bounds, the coverage and the motion gate read — the mask
    // `contourMesh` traced. Nothing left out, it is `mask` itself, so a part without stray reads what it always read.
    // The image written for the part is not touched (the reason is in docs/AUTHORING.md's `stray` row).
    const art = source.mask;
    // issue #161: under rule "heat", the field over the silhouette the source was traced from (the same mask, at the
    // automatic mode's alpha 1 and above, holes filled, grown by source.margin).
    const heat = rule === 'heat' ? boneHeat(`config.meshes.${p.name}`, tracedSilhouette(art, AUTO_THRESHOLD - 1, spec.source.margin), segs, ox, oy) : null;
    if (Array.isArray(heat)) {
      out.push(...heat);
      return null;
    }
    const sw = sourceWeights(source.vertices, ox, oy, segs, r, spec, exponent ?? DISTANCE_EXPONENT, heat, dressSegsAt(p, segs));
    if ('overlap' in sw) {
      out.push({
        code: 'RIG_CONTOUR_REGIONS_OVERLAP',
        object: `${object}.regions`,
        detail: `source vertex ${sw.vertex} at rig (${sw.at[0]}, ${sw.at[1]}) takes weight ${pyRound(sw.overlap.g1, 5)} from region "${regions[sw.overlap.first].name}" and ${pyRound(sw.overlap.g2, 5)} from region "${regions[sw.overlap.second].name}"; each vertex may be reached by one region's falloff (its region and band) — move the regions apart or narrow a band`,
      });
      return null;
    }
    // rig-c's allocation rows read an amplitude this package derives from its own idle (issue #126 Q2), with the
    // author's gradation or null (rig-c 2.29.0, rigc#1291); sent whenever every track term is derived
    // (src/autoamplitude.ts). The same amplitude goes on the motion gate's comparison (src/automotion.ts).
    const amplitude = partAmplitude({ bones: rigBones, motion: idle, constraints: cfg.constraints?.length ?? 0 }, sw.weights, spec.motion);
    // issue #126 (rig-c 2.31.0, rigc#1295): the skinning residual as a per-step veto, only when the author set
    // motion.residual — its envelope derived from the same idle (src/autoenvelope.ts), the reference the lowest common
    // ancestor of the slot's bone and every bound bone (issue #165; the slot's bone itself when every bound bone hangs
    // below it, Q4). A part whose envelope stops is sent nothing: the veto is not applied and the comparison decides alone.
    const residualSpec = spec.motion?.residual;
    const envelope = residualSpec === undefined ? null : slotEnvelope({ bones: rigBones, joints, motion: idle, constraints: cfg.constraints ?? [] }, segs[0].bone, sw.weights.flatMap((v) => v.map((e) => e.bone)), [ox, oy]);
    const input: MeshReductionInput = withSkinning(withAmplitude(autoReductionInput({ part: p.name, mask: art, ox, oy, spec, source, weights: sw.weights, boneOrder }), amplitude), envelope?.derivation ?? null, residualSpec?.maxResidual);
    const ran = reduce(object, input);
    if ('code' in ran) {
      out.push(ran);
      return null;
    }
    const verdict = autoVerdict(object, ran);
    if (!verdict.accepted) {
      out.push(verdict.problem);
      return null;
    }
    // One binding for the result and for the source the motion gate compares it with: rounded by roundShares, bound in each bone's frame.
    const bind = (points: ReadonlyArray<readonly [number, number]>, lists: ReadonlyArray<ReadonlyArray<{ bone: string; weight: number }>>) => {
      const weights: WeightEntry[][] = [];
      let infl = 0;
      let maxInfl = 0;
      let droppedAtFivePlaces = 0;
      const boundTo = regions.map(() => 0);
      points.forEach(([vx, vy], vi) => {
        const wx = vx + ox;
        const wy = vy + oy;
        const list = lists[vi];
        const shares = roundShares(list);
        droppedAtFivePlaces += list.length - shares.length;
        regions.forEach((rg, k) => {
          if (weightsABone(rg) && shares.some((s) => s.bone === rg.bone)) boundTo[k]++;
        });
        const ent: WeightEntry[] = shares.map(({ bone, weight }) => {
          const [x, y] = toBoneLocal(world.get(bone) as BoneTransform, spineX(wx), spineY(wy));
          return { bone, x: places(x), y: places(y), weight };
        });
        weights.push(ent);
        infl += ent.length;
        maxInfl = Math.max(maxInfl, ent.length);
      });
      return { weights, infl, maxInfl, droppedAtFivePlaces, boundTo };
    };
    // The reference of the motion gate (src/automotion.ts): the source exactly as reduceMesh was handed it — its UVs, its
    // triangles in that winding, its hull — and its own weights, bound as the result's are.
    const srcBound = bind(source.vertices, sw.weights);
    const reference: MeshAttachment = { type: 'mesh', image: file, width: w, height: h, uvs: [...input.source.uvs], triangles: [...input.source.triangles], hull: input.source.hull, weights: srcBound.weights };
    const reached = regions.map(() => 0);
    const whole = regions.map(() => 0);
    if ('local' in sw) {
      for (const li of sw.local) {
        if (li.region < 0) continue;
        reached[li.region]++;
        if (li.g >= 1) whole[li.region]++;
      }
    }
    const bones = new Set(segs.map((s) => s.bone));
    for (const rg of regions) if (weightsABone(rg)) bones.add(rg.bone);
    const pro = input.protect;
    // The attachment and the row of one accepted mesh and the report it came with: the full result's, or a replay's (src/autoreplay.ts).
    // The Stage B opt-ins the author set, echoed after `preset` only when set (rigc#1271): a part that sets none writes the row it always wrote.
    const stageB: StageBOptIns = {
      ...(spec.boundaryRuns === undefined ? {} : { boundaryRuns: { maxVertices: spec.boundaryRuns.maxVertices } }),
      ...(spec.retriangulate === undefined ? {} : { retriangulate: spec.retriangulate }),
      ...(spec.removalOrder === undefined ? {} : { removalOrder: spec.removalOrder }),
    };
    // What the declared stray cleared, against the part's art at alpha 1 and above with the cleared islands counted in.
    const strayCleared: StrayCleared = { islands: source.report.strayIslands, pixels: source.report.strayPixels, art_pixels: source.report.artPixels + source.report.strayPixels };
    const rowOf = (mesh: ReducedMesh, report: MeshQualityReport): { attachment: MeshAttachment; row: AutoMeshReport } => {
      const { weights, infl, maxInfl, droppedAtFivePlaces, boundTo } = bind(mesh.points, mesh.weights as Array<Array<{ bone: string; weight: number }>>);
      const candidate = report.candidates[0];
      const rows = residuals(report);
      return {
        attachment: { type: 'mesh', image: file, width: w, height: h, uvs: [...mesh.uvs], triangles: [...mesh.triangles], hull: mesh.hull, weights },
        row: {
          part: p.name,
          vertices: mesh.points.length,
          triangles: mesh.triangles.length / 3,
          hull: mesh.hull,
          bones: [...bones].sort(),
          max_influences: maxInfl,
          mean_influences: pyRound(infl / mesh.points.length, 2),
          art_coverage: pyRound(legacyArtCoverage(art, mesh.points, mesh.triangles), 5),
          mode: 'auto',
          ...(exponent === undefined ? {} : { exponent }),
          ...(ribSpec.ribs === undefined ? {} : { ribs: ribsRow(ribSpec.ribs, source.ribs ?? []) }),
          settings: {
            threshold: input.art.threshold,
            source: { tolerance: spec.source.tolerance, margin: spec.source.margin, spacing: spec.source.spacing, stray: spec.source.stray ?? null },
            sourceBounds: input.sourceBounds,
            targets: { artFit: input.targets.artFit, maxBoundaryDeviation: input.targets.maxBoundaryDeviation, minAngle: input.targets.minAngle ?? null },
            protect: { hull: pro.hull, vertices: pro.vertices, edges: pro.edges, regionBoundaries: pro.regionBoundaries, weightJump: pro.weightJump, influences: pro.influences },
            influences: input.influences as { maxInfluences: number; minWeight: number },
            budget: input.budget,
            minArtSamples: input.minArtSamples,
            regions: regions.map((rg, k) => ({
              name: rg.name,
              bone: weightsABone(rg) ? rg.bone : null,
              band: weightsABone(rg) ? rg.band : null,
              maxEdgeLength: rg.maxEdgeLength,
              transition: rg.transition,
              grade: rg.grade,
              minArtSamples: rg.minArtSamples,
              approximation: input.targets.regions[k].approximation,
            })),
            preset: null,
            ...stageB,
            // rig-c's own echo of the amplitude it read (`effective.motionAmplitude`, rigc#1287/#1291), only when one was sent.
            ...(report.effective.motionAmplitude === undefined || report.effective.motionAmplitude === null ? {} : { motionAmplitude: report.effective.motionAmplitude }),
          },
          source: { contour: source.report, counts: report.sourceCounts },
          ...(spec.source.stray === undefined ? {} : { stray_cleared: strayCleared }),
          result: { counts: mesh.counts, removedVertices: candidate.changes?.removedVertices ?? 0, insertedVertices: candidate.changes?.insertedVertices ?? 0, ...stageBResult(report, stageB) },
          residuals: rows,
          worst_residual: worstResidual(rows),
          worst_region: worstRegion(rows),
          motion_amplitude: amplitudeRow(amplitude),
          ...(stimulus === null ? {} : { stimulus: stimulus.map((x) => ({ chain: x.chain, degrees: x.degrees, links: [...x.links], animations: stimulusAnimationNames(x) })) }),
          ...(residualSpec === undefined || envelope === null ? {} : { skinning_residual: residualRow(residualSpec.maxResidual, envelope.reference, envelope.derivation, report, segs[0].bone) }),
          termination: report.termination as Termination,
          weights: { sharesDroppedOnGrid: candidate.changes?.sharesDroppedOnGrid ?? 0, sharesPruned: candidate.changes?.sharesPruned ?? 0, droppedAtFivePlaces },
          ...(heat === null ? {} : { heat: heatRow(heat) }),
          regions: regions.map((rg, k) => ({ name: rg.name, bone: weightsABone(rg) ? rg.bone : null, reached: reached[k], whole: whole[k], bound_in_result: boundTo[k] })),
          deformation: DEFORMATION_UNMEASURED,
          quality_report: qualityDocument(report),
        },
      };
    };
    const changes = ran.report.candidates[0]?.changes;
    const acceptedAt = [...(changes?.acceptedAt ?? [])];
    const search: AutoSearch = {
      acceptedAt,
      inserted: refinementSteps(acceptedAt),
      replay: (step) => {
        const replayed = reduce(object, { ...input, stopAfterAccepted: step });
        if ('code' in replayed) return replayed;
        const v = replayVerdict(object, step, acceptedAt, replayed);
        if (!v.accepted) return v.problem;
        return { ...rowOf(v.mesh, replayed.report), candidatesTried: v.candidatesTried };
      },
    };
    const motion: AutoMotionCase = {
      part: p.name,
      object,
      motion: spec.motion,
      reference,
      mask: art,
      sourceBounds: input.sourceBounds,
      artFit: input.targets.artFit,
      minArtSamples: input.minArtSamples,
      regions: input.targets.regions.map((rg, k) => ({ name: rg.name, polygon: rg.polygon.map(([x, y]) => [x, y] as [number, number]), minArtSamples: regions[k].minArtSamples })),
      boundBones: [...new Set(srcBound.weights.flatMap((v) => v.map((e) => e.bone)))].sort(),
      segmentChains,
      stimulus,
      amplitude: 'amplitude' in amplitude ? amplitude.amplitude : null,
      search,
    };
    const full = rowOf(verdict.mesh, ran.report);
    return { motion, attachment: full.attachment, report: full.row };
  };
  for (const p of parts.parts) {
    const img = pad(images.get(p.name) as Raster, PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
    const file = `${p.name}.png`;
    const artIndex = outImages.length;
    outImages.push([file, img]);
    const scalar = p.depth === undefined ? undefined : images.get(p.depth.image);
    if (p.depth !== undefined) {
      if (scalar === undefined) fail('DEPTH_SHEET_PRESENT', p.depth.image, `part "${p.name}" declares a sheet; the unpadded source sheet must be handed to buildRig`);
      else {
        problems.push(...depthSheetProblems(scalar, [p.w, p.h], p.depth.image));
        const hit = parts.parts.find(q => foldName(`${q.name}.png`) === foldName(p.depth!.image)); if (hit !== undefined) fail('DEPTH_SHEET_UNAMBIGUOUS', p.depth.image, `part "${p.name}" sheet "${p.depth.image}" and part "${hit.name}" ("${hit.name}.png") collides with artwork; use noncolliding part names`);
        else if (cfg.meshes[p.name] !== undefined || stills[p.name] === undefined) emitDepth(p.name, p.depth, scalar);
      }
    }

    const headRole = cfg.turn?.roles?.[p.name];
    const isHeadSurface = headRole === 'surface';
    const isBodySurface = cfg.turn?.body?.roles?.[p.name] === 'surface';
    const headSampled = isHeadSurface || headRole === 'counter';
    if (headSampled || isBodySurface) {
      const role = headSampled ? headRole : 'surface';
      const roleField = headSampled ? `config.turn.roles.${p.name}` : `config.turn.body.roles.${p.name}`;
      if (cfg.meshes[p.name] !== undefined && configuredAlts.some((a) => (a.parts === undefined || a.parts.includes(p.name)) && !(a.hides ?? []).includes(p.name))) {
        fail('RIG_TURN_SURFACE_MESH_ATTACHMENT', roleField, `declares an alternate drawing for ${role} mesh "${p.name}"; alternate drawings need their own registered depth sampling frame`);
        continue;
      }
      if (p.depth === undefined || scalar === undefined) {
        fail(
          'RIG_TURN_SURFACE_DEPTH_REQUIRED',
          roleField,
          `declares role "${role}" for "${p.name}", which requires a depth sheet in parts.json; run assemble with config.depth or provide "${p.name}_depth.png"`,
        );
        for (const [mPart, mSpec] of Object.entries(cfg.meshes)) {
          if ('contour' in mSpec && mSpec.contour.regions !== undefined) {
            mSpec.contour.regions.forEach((rg, ri) => {
              if (rg.cover === p.name) {
                fail(
                  'CONFIG_TURN_BAND_COVER',
                  `config.meshes.${mPart}.contour.regions[${ri}].cover`,
                  `names "${p.name}", which carries no depth sheet in parts.json; run assemble with config.depth or provide "${p.name}_depth.png"`,
                );
              }
            });
          }
        }
        continue;
      }
    }

    const mesh = cfg.meshes[p.name];
    if (mesh === undefined) {
      if (isHeadSurface || isBodySurface) {
        const [cols, rows] = isHeadSurface
          ? resolveTurnGrid(cfg.turn!, p.name)
          : resolveTurnGrid(cfg.turn!.body!, p.name, cfg.turn);
        const triCount = 2 * (cols - 1) * (rows - 1);
        const gridField = isHeadSurface ? `config.turn.grid (${p.name})` : `config.turn.body.grid (${p.name})`;
        if (triCount > TURN_GRID_MAX_TRIANGLES_PER_SLOT) {
          fail(
            'RIG_TURN_GRID_BUDGET',
            gridField,
            `specifies a ${cols}x${rows} grid (${triCount} triangles), which exceeds the per-slot budget of ${TURN_GRID_MAX_TRIANGLES_PER_SLOT} triangles`,
          );
          continue;
        }
        const surfBone = turnSurfaceBone(p.name);
        const { sources: _sources, ...coreDepth } = p.depth!;
        const gridAtt: Omit<MeshAttachment, 'uvs' | 'triangles' | 'hull' | 'weights'> = {
          type: 'mesh',
          image: file,
          width: img.width,
          height: img.height,
          generator: {
            kind: 'grid',
            cols,
            rows,
            depth: coreDepth,
          },
        };
        skin[p.name] = {
          [p.name]: gridAtt as MeshAttachment,
        };
        addSlots(p.name, { name: p.name, bone: surfBone, attachment: p.name });
        continue;
      }
      const bone = B.get(regionBone(cfg.regions[p.name])) as Bone;
      const cx = p.x + p.w / 2;
      const st = stills[p.name];
      if (st !== undefined) {
        // The part cut at st.row: the lower piece keeps the part's slot and
        // blinks; the upper one is drawn right after it, by <part>_still on
        // st.bone. Each piece sits exactly where its rows sat in the part.
        const src = images.get(p.name) as Raster;
        const r = st.row - p.y;
        const still = `${p.name}${STILL_SUFFIX}`;
        const stillFile = `${still}.png`;
        const lower = pad(crop(src, 0, r, p.w, p.h - r), PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
        const upper = pad(crop(src, 0, 0, p.w, r), PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
        const sb = B.get(st.bone) as Bone;
        outImages[artIndex] = [file, lower];
        outImages.push([stillFile, upper]);
        if (p.depth !== undefined && scalar !== undefined) {
          // The SAME source row r as the art; each drawing owns a distinct
          // padded scalar grid, while original-source provenance stays intact.
          emitDepth(p.name, p.depth, crop(scalar, 0, r, p.w, p.h - r));
          emitDepth(still, { ...p.depth, image: `${still}_depth.png` }, crop(scalar, 0, 0, p.w, r));
        }

        const cyLow = st.row + (p.h - r) / 2;
        const cyUp = p.y + r / 2;
        skin[p.name] = { [p.name]: region(file, bone.name, cx, cyLow) };
        waistRegions.set(p.name, { slot: p.name, region: skin[p.name][p.name] as RegionAttachment, origin: [p.x - PAD, st.row - PAD], size: [lower.width, lower.height], bones });
        skin[still] = { [still]: region(stillFile, sb.name, cx, cyUp) };
        addSlots(p.name, { name: p.name, bone: bone.name, attachment: p.name }, { name: still, bone: sb.name, attachment: still });
        continue;
      }
      const cy = p.y + p.h / 2;
      skin[p.name] = { [p.name]: region(file, bone.name, cx, cy) };
      waistRegions.set(p.name, { slot: p.name, region: skin[p.name][p.name] as RegionAttachment, origin: [p.x - PAD, p.y - PAD], size: [img.width, img.height], bones });
      addSlots(p.name, { name: p.name, bone: bone.name, attachment: p.name });
      continue;
    }
    if ('explicit' in mesh) {
      const row = explicitAttachment(p, images.get(p.name) as Raster, parts.rig_size, mesh);
      if (Array.isArray(row)) { problems.push(...row); continue; }
      for (const isl of row.islandSlots) skin[isl.slot] = { [isl.slot]: isl.attachment };
      const first = row.islandSlots[0];
      addSlots(p.name, { name: first.slot, bone: first.bone, attachment: first.slot });
      for (let i = 1; i < row.islandSlots.length; i++) {
        const isl = row.islandSlots[i];
        pendingIslandSlots.push({
          part: p.name,
          index: i,
          prevSlot: row.islandSlots[i - 1].slot,
          before: isl.before,
          row: { name: isl.slot, bone: isl.bone, attachment: isl.slot },
        });
      }
      meshReport.push(row.report);
      continue;
    }
    const segs = meshSegments.get(p.name) as Segment[];
    if ('auto' in mesh) {
      const row = autoAttachment(p, img, file, mesh.auto, mesh.r, mesh.exponent, segs, mesh.rule ?? 'distance', mesh, problems);
      if (row === null) continue;
      skin[p.name] = { [p.name]: row.attachment };
      addSlots(p.name, { name: p.name, bone: segs[0].bone, attachment: p.name });
      meshReport.push(row.report);
      autoMotion.push(row.motion);
      continue;
    }
    if ('contour' in mesh) {
      const row = contourAttachment(p, img, file, mesh.contour, mesh.r, mesh.exponent, segs, mesh.rule ?? 'distance', mesh, mesh.influences, problems);
      if (row === null) continue;
      skin[p.name] = { [p.name]: row.attachment };
      addSlots(p.name, { name: p.name, bone: segs[0].bone, attachment: p.name });
      meshReport.push(row.report);
      continue;
    }
    if ('influence' in mesh) {
      const row = influenceAttachment(p, img, file, mesh, segs, meshSegmentEntries.get(p.name) as number[], problems);
      if (row === null) continue;
      skin[p.name] = { [p.name]: row.attachment };
      addSlots(p.name, { name: p.name, bone: segs[0].bone, attachment: p.name });
      meshReport.push(row.report);
      continue;
    }
    const allArt = alphaAbove(img, ART_ALPHA);
    // issue #303: under a declared `stray`, the islands it leaves out are cleared from the art the lattice and its heat
    // silhouette are built over; absent, `art` is `allArt` itself and nothing downstream moves.
    const stray = mesh.stray === undefined ? null : latticeStray(allArt, mesh.stray);
    const art = stray === null ? allArt : stray.art;
    const ox = p.x - PAD;
    const oy = p.y - PAD;
    const pair = waist.pairs.get(p.name);
    const band = pair === undefined ? null : waistBand(pair, art, (B.get(pair.upper) as Bone).y - oy);
    if (band !== null && 'code' in band) { problems.push(band); continue; }
    const originalLm = latticeMesh(p.name, art, mesh.grid, maxLoopPasses);
    const lm = band === null || 'code' in originalLm ? originalLm : refineWaistMesh(originalLm, [band.anchor, band.plateau, band.hem]);
    if ('code' in lm) {
      problems.push(lm);
      continue;
    }
    loopPasses[p.name] = lm.passes;
    // issue #161: under rule "heat", the field over the lattice's art (alpha above 8) with its holes filled.
    // issue #303: an island no bone reaches is worded against the lattice's own `stray` when it is dust.
    const dust = (): HeatDust => {
      const read = stray ?? latticeStray(allArt, 0);
      return { field: `config.meshes.${p.name}.stray`, declared: mesh.stray ?? null, artPixels: read.artPixels, largest: read.largest };
    };
    const heat = mesh.rule === 'heat' ? boneHeat(`config.meshes.${p.name}`, latticeSilhouette(art), segs, ox, oy, HEAT_LIMITS, dust) : null;
    if (Array.isArray(heat)) {
      problems.push(...heat);
      continue;
    }
    const w = img.width;
    const h = img.height;
    const weights: WeightEntry[][] = [];
    let infl = 0;
    let maxInfl = 0;
    // issue #284: the mesh's declared cap and floor form, or DEFAULT_LIMITS itself when it declares none.
    const limits: InfluenceLimits = meshLimits(mesh.influences);
    const fixed = mesh.fixed_above;
    const heldRow = fixed === undefined ? undefined : fixedTriangleRow(fixed.row, oy, lm.vertices, lm.triangles);
    const segsAt = dressSegsAt(p, segs, heldRow);
    let emptied: { vertex: number; at: Point; capped: Influence[] } | null = null;
    let emptiedMore = 0;
    const rawShares: Influence[][] = [];
    for (const [vi, [vx0, vy0]] of lm.vertices.entries()) {
      const wx = vx0 + ox;
      const wy = vy0 + oy;
      const vSegs = segsAt(wy);
      const hybrid = limbBandShares(p, [wx, wy]);
      const shares = hybrid ?? (band !== null ? waistInfluences([wx, wy], vy0, band, vSegs, mesh.r, limits, mesh.exponent ?? DISTANCE_EXPONENT) : heat === null ? influences([wx, wy], vSegs, mesh.r, limits, mesh.exponent ?? DISTANCE_EXPONENT) : heatInfluences(heat, [vx0, vy0], limits));
      if ('code' in shares) { problems.push(shares); continue; }
      if (shares.length === 0) {
        // issue #284: a declared cut that keeps no bone (nothingKeptProblem says when that can be).
        if (emptied === null) emptied = { vertex: vi, at: [wx, wy], capped: heat === null ? influences([wx, wy], vSegs, mesh.r, { maxInfluences: limits.maxInfluences, minWeight: 0 }, mesh.exponent ?? DISTANCE_EXPONENT) : heatInfluences(heat, [vx0, vy0], { maxInfluences: limits.maxInfluences, minWeight: 0 }) };
        else emptiedMore++;
        continue;
      }
      rawShares.push(hybrid !== null || limits.floor === 'continuous' ? roundShares(shares) : latticeShares(shares));
    }
    if (emptied !== null) {
      problems.push(nothingKeptProblem(p.name, limits.floor, emptied, emptiedMore));
      continue;
    }
    if (rawShares.length !== lm.vertices.length) continue; // named waist binding problems already collected
    const allChainLinks = new Set([...chains.values()].flat());
    const forkCounts = new Map<string, number>();
    for (const sp of mesh.segments) {
      if (typeof sp !== 'string') continue;
      const links = chains.get(sp);
      const par = links !== undefined && links.length > 0 ? (B.get(links[0])?.parent ?? null) : null;
      if (par !== null && allChainLinks.has(par)) forkCounts.set(par, (forkCounts.get(par) ?? 0) + 1);
    }
    const heldFork = band === null && heat === null && mesh.r >= mesh.grid && mesh.influences === undefined && [...forkCounts.values()].some((c) => c >= 2);
    const finalShares = heldFork ? smoothForkShares(rawShares, lm.triangles) : rawShares;
    for (const [vi, [vx0, vy0]] of lm.vertices.entries()) {
      const wx = vx0 + ox;
      const wy = vy0 + oy;
      const row = heldRow !== undefined && wy <= heldRow ? rawShares[vi] : finalShares[vi];
      const ent: WeightEntry[] = row.map(({ bone, weight }) => {
        const [x, y] = toBoneLocal(world.get(bone) as BoneTransform, spineX(wx), spineY(wy));
        return { bone, x: places(x), y: places(y), weight };
      });
      weights.push(ent);
      infl += ent.length;
      maxInfl = Math.max(maxInfl, ent.length);
    }
    const uvs: number[] = [];
    for (const [x, y] of lm.vertices) uvs.push(pyRound(x / w, 6), pyRound(y / h, 6));
    skin[p.name] = { [p.name]: { type: 'mesh', image: file, width: w, height: h, uvs, triangles: lm.triangles, hull: lm.hull, weights } };
    if (band !== null && !('code' in originalLm)) {
      const att = skin[p.name][p.name] as MeshAttachment;
      const old = waistOld(originalLm, file, w, h, ox, oy, segsAt, mesh.r, limits, mesh.exponent ?? DISTANCE_EXPONENT, world);
      waistTargets.set(`default/${p.name}/${p.name}`, preserveWaistRest(old, originalLm, att, lm, storedWorld(bones), band.anchor));
      waistLayouts.set(p.name, { slot: p.name, lm, origin: [ox, oy] });
    }
    addSlots(p.name, { name: p.name, bone: segs[0].bone, attachment: p.name });
    meshReport.push({
      part: p.name,
      vertices: lm.vertices.length,
      triangles: lm.triangles.length / 3,
      hull: lm.hull,
      bones: [...new Set(segs.map((s) => s.bone))].sort(),
      max_influences: maxInfl,
      mean_influences: pyRound(infl / lm.vertices.length, 2),
      art_coverage: pyRound(artCoverage(lm, allArt), 5),
      grid: mesh.grid,
      ...(mesh.exponent === undefined ? {} : { exponent: mesh.exponent }),
      ...(mesh.influences === undefined ? {} : { influences: mesh.influences }),
      ...(stray === null ? {} : { stray: mesh.stray as number, stray_cleared: { islands: stray.islands, pixels: stray.pixels, art_pixels: stray.artPixels } }),
      ...(heat === null ? {} : { heat: heatRow(heat) }),
    });
  }
  const basePartNames = new Set(parts.parts.map((p) => p.name));
  for (const item of pendingIslandSlots) {
    if (item.before !== undefined) {
      if (item.before === item.part || !basePartNames.has(item.before)) {
        fail(
          'RIG_NAME_RESOLVES',
          `config.meshes.${item.part}.explicit.islands[${item.index}].before`,
          `names "${item.before}", which is ${item.before === item.part ? `the part "${item.part}" itself` : 'not a part slot in the rig'}; name another part slot in the rig`,
        );
        continue;
      }
      const targetIdx = slots.findIndex((s) => s.name === item.before);
      slots.splice(targetIdx, 0, item.row);
    } else {
      const prevIdx = slots.findIndex((s) => s.name === item.prevSlot);
      slots.splice(prevIdx + 1, 0, item.row);
    }
    slotFamilies.set(item.part, [...(slotFamilies.get(item.part) ?? []), item.row.name]);
  }
  refuseIfAny(problems);
  // ---- front slots (issue #664) ------------------------------------------
  // Only when a limb declares `front`: each named segment part gets `<part>_front` on its base slot's bone, showing
  // nothing at setup. They ride with every slot through stops and turn, but stay out of the limb closure (#646) and
  // are placed after their target's family once the setup order is final.
  const frontSlots: RigSpec['slots'] = [];
  const frontTargets: Array<{ slot: string; after: string; at: string }> = [];
  for (const [limbName, limb] of Object.entries(cfg.limbs ?? {})) {
    if (limb.front === undefined) continue;
    for (const part of limb.front.parts) {
      const at = `config.limbs.${limbName}.front`;
      const base = slots.find((sl) => sl.name === part);
      if (base === undefined) {
        fail('RIG_NAME_RESOLVES', `${at}.parts`, `names "${part}", which has no slot in the base rig; a front slot rides its segment's base slot bone`);
        continue;
      }
      frontSlots.push({ name: `${part}${FRONT_SUFFIX}`, bone: base.bone, attachment: null });
      frontTargets.push({ slot: `${part}${FRONT_SUFFIX}`, after: limb.front.after, at });
    }
  }
  refuseIfAny(problems);
  // Only declared front slots are front slots: a part authored as `<part>_front` is an ordinary part (review of #667).
  const declaredFront = new Set(frontSlots.map((sl) => sl.name));
  // ---- alternate painting sets (issues #454, #465) ------------------------
  // Only when `parts.alternates` is present: each alternate set's `<set>_<part>`
  // attachments are added to `skins.default[<part>]` on the existing bones and
  // slots before `applyStops` and `applyTurn`, so stopped links and turn twins
  // carry the alternate attachments alongside the base ones. When the alternate
  // carries a skeleton read (`alt.skeleton`) or explicit `drawn` angles, its
  // attachments are bound in the posed bone frames (`altWorld`) and `sets.json`
  // records `drawn` so a retarget does not pose the art a second time.
  let sets: AttachmentSetsFile | undefined;
  if (parts.alternates !== undefined && parts.alternates.length > 0) {
    const setEntries: Record<string, AlternateSetMap> = {};
    for (const [altIdx, alt] of parts.alternates.entries()) {
      for (const [bone, tip] of Object.entries(alt.tips ?? {})) {
        if (bone === ROOT_BONE || !B.has(bone)) fail('RIG_NAME_RESOLVES', `parts.json alternates[${altIdx}].tips.${bone}`, `names "${bone}", which config.bones does not declare; re-run assemble with declared bone names`);
        if (!Array.isArray(tip) || tip.length !== 2 || !tip.every((n) => typeof n === 'number' && Number.isFinite(n))) {
          fail('RIG_ALT_TIP_POINT', `parts.json alternates[${altIdx}].tips.${bone}`, 'requires a finite [x, y] endpoint in rig-crop pixels');
        }
      }
      // Issue #664: one segment is drawn by one slot of a set, its base slot or its front slot, never both.
      for (const slotName of Object.keys(alt.slots)) {
        if (declaredFront.has(`${slotName}${FRONT_SUFFIX}`) && Object.hasOwn(alt.slots, `${slotName}${FRONT_SUFFIX}`)) {
          fail('RIG_SET_FRONT_BOTH', `parts.json alternates[${altIdx}] (set "${alt.name}") part "${slotName}"`, `maps both slot "${slotName}" and its front slot "${slotName}${FRONT_SUFFIX}"; a set draws a segment on its base slot or on its front slot, not both — re-run assemble`);
        }
      }
      const altFront = new Set(alt.front ?? []);
      refuseIfAny(problems);
      const explicitDrawn = alt.drawn;
      const isSubsetSet = alt.parts !== undefined;
      let coveredBones: Set<string> | null = null;
      if (isSubsetSet) {
        coveredBones = new Set<string>();
        for (const slotName of Object.keys(alt.slots)) {
          const pName = declaredFront.has(slotName) && altFront.has(slotName.slice(0, -FRONT_SUFFIX.length)) ? slotName.slice(0, -FRONT_SUFFIX.length) : slotName;
          if (pName in cfg.regions) coveredBones.add(regionBone(cfg.regions[pName]));
          for (const s of meshSegments.get(pName) ?? []) coveredBones.add(s.bone);
          const m = cfg.meshes[pName];
          if (m !== undefined) {
            if ('explicit' in m) {
              if (m.explicit.islands !== undefined) for (const bName of explicitSlotBones(m)) coveredBones.add(bName);
              for (const row of explicitWeightRows(m)) for (const w of row) coveredBones.add(w.bone);
            }
            if ('contour' in m) for (const rg of contourRegionsOf(m.contour)) coveredBones.add(rg.bone);
            if ('auto' in m) for (const rg of m.auto.regions ?? []) if (weightsABone(rg)) coveredBones.add(rg.bone);
          }
        }
      }
      if (explicitDrawn !== undefined) {
        for (const boneName of Object.keys(explicitDrawn)) {
          if (!B.has(boneName)) {
            fail('RIG_NAME_RESOLVES', `parts.json alternates[${altIdx}].drawn.${boneName}`, `names the bone "${boneName}", which config.bones does not declare`);
          } else if (coveredBones !== null && !coveredBones.has(boneName)) {
            const coveredList = [...coveredBones].map((b) => `"${b}"`).join(', ') || 'none';
            fail(
              'RIG_SET_COVERS_BONE',
              `config.assemble.alternates[${altIdx}].drawn.${boneName}`,
              `names "${boneName}", which alternate set "${alt.name}" does not cover (covered bones: ${coveredList}); a subset set may state drawn angles only for the bones its covered parts ride`,
            );
          }
        }
      }
      refuseIfAny(problems);
      const rawDerived = alt.skeleton === undefined ? undefined : deriveAlternateDrawn(alt.skeleton, B, turn, CX, H);
      const derived =
        rawDerived === undefined
          ? undefined
          : coveredBones === null
            ? rawDerived
            : Object.fromEntries(Object.entries(rawDerived).filter(([k]) => coveredBones.has(k)));
      const drawn: Record<string, number> | undefined =
        (derived === undefined || Object.keys(derived).length === 0) && explicitDrawn === undefined
          ? undefined
          : {
              ...(derived ?? {}),
              ...Object.fromEntries(Object.entries(explicitDrawn ?? {}).map(([k, v]) => [k, places(normaliseDegrees(v))])),
            };
      const posedBones = drawn === undefined ? null : poseRigBonesForDrawn(bones, drawn);
      const altWorld = posedBones === null ? world : computeExactFrameTransforms(posedBones);
      const altTurn = new Map<string, number>();
      if (posedBones !== null) {
        for (const b of posedBones) {
          altTurn.set(b.name, places(normaliseDegrees((altWorld.get(b.name) as BoneTransform).worldRotation)));
        }
      } else {
        for (const [k, v] of turn) altTurn.set(k, v);
      }
      const altRegion = (image: string, bone: string, cx: number, cy: number): RegionAttachment => {
        const [x, y] = toBoneLocal(altWorld.get(bone) as BoneTransform, spineX(cx), spineY(cy));
        const deg = altTurn.get(bone) as number;
        return deg === 0 ? { image, x: places(x), y: places(y) } : { image, x: places(x), y: places(y), rotation: places(normaliseDegrees(-deg)) };
      };
      for (const p of alt.records) {
        const attName = `${alt.name}_${p.name}`;
        const rawImg = images.get(attName);
        if (rawImg === undefined) continue;
        // Issue #664: a part the set draws on its front slot files its attachment under that slot; bones are shared.
        const skinSlot = altFront.has(p.name) ? `${p.name}${FRONT_SUFFIX}` : p.name;
        skin[skinSlot] ??= {};
        const img = pad(rawImg, PAD, PAD, PAD, PAD, [0, 0, 0, 0]);
        const file = `${attName}.png`;
        outImages.push([file, img]);
        if (p.depth !== undefined) {
          const scalar = images.get(p.depth.image);
          if (scalar === undefined) fail('DEPTH_SHEET_PRESENT', p.depth.image, `alternate "${attName}" requires its declared source sheet`);
          else { problems.push(...depthSheetProblems(scalar, [p.w, p.h], p.depth.image)); emitDepth(attName, p.depth, scalar); }
        }

        const mesh = cfg.meshes[p.name];
        if (mesh === undefined) {
          const bone = B.get(regionBone(cfg.regions[p.name])) as Bone;
          skin[skinSlot][attName] = altRegion(file, bone.name, p.x + p.w / 2, p.y + p.h / 2);
          waistRegions.set(attName, { slot: skinSlot, region: skin[skinSlot][attName] as RegionAttachment, origin: [p.x - PAD, p.y - PAD], size: [img.width, img.height], bones: posedBones ?? bones });
          continue;
        }
        if ('explicit' in mesh) {
          fail('RIG_EXPLICIT_ALTERNATE', `config.meshes.${p.name}.explicit`, `set "${alt.name}" replaces this part; an accepted payload is bound to one image and region, not alternate artwork or bind poses — use a generated mesh for this alternate part`);
          continue;
        }
        const fullSegs = meshSegments.get(p.name) as Segment[];
        const explicitSegments = new Map(fullSegs.map((s, k) => [s, typeof mesh.segments[(meshSegmentEntries.get(p.name) as number[])[k]] !== 'string']));
        const baseAtt = skin[p.name]?.[p.name];
        const baseBones = baseAtt !== undefined && 'type' in baseAtt ? new Set((baseAtt.weights ?? []).flatMap((v) => v.map((e) => e.bone))) : null;
        const filteredSegs = baseBones !== null && baseBones.size > 0 ? fullSegs.filter((s) => baseBones.has(s.bone)) : fullSegs;
        let segs = waist.pairs.has(p.name) ? fullSegs : filteredSegs.length > 0 ? filteredSegs : fullSegs;
        let waistSegs = segs;
        if (drawn !== undefined) {
          const movePt = (bone: string, pt0: Point): Point => {
            const m0 = world.get(bone) as BoneTransform;
            const m1 = altWorld.get(bone) as BoneTransform;
            const [lx, ly] = toBoneLocal(m0, spineX(pt0[0]), spineY(pt0[1]));
            const [wx, wy] = toWorld(m1, lx, ly);
            return [wx + CX, cropToSpineY(wy, H)];
          };
          const pt = (q: readonly [number, number]): Point => [q[0], q[1]];
          const skSegs: Map<string, readonly [Point, Point]> | null =
            alt.skeleton === undefined ? null : new Map(skeletonLimbJoints(alt.skeleton).map(([bone, a, b]) => [bone, [pt(a), pt(b)] as const]));
          segs = segs.map((s) => {
            const skPair = skSegs?.get(s.bone);
            const moved = skPair !== undefined ? { bone: s.bone, a: skPair[0], b: skPair[1] } : { bone: s.bone, a: movePt(s.bone, s.a), b: movePt(s.bone, s.b) };
            explicitSegments.set(moved, explicitSegments.get(s) === true);
            return moved;
          });
        }
        if (alt.tips !== undefined) {
          segs = segs.map((s) => {
            // Coordinate tuples are independent authored geometry. Only a named
            // bone/chain endpoint takes the explicit alternate tip.
            const explicit = explicitSegments.get(s) === true;
            const end = alt.tips?.[s.bone];
            return explicit || end === undefined ? s : { ...s, b: [end[0], end[1]] };
          });
        }
        waistSegs = segs;
        // Select against final endpoints, retaining each original entry's
        // tuple/named provenance through the preceding pose and base filters.
        if (drawn !== undefined) {
          const nonSkirt = segs.filter((s) => !hipChainLinks.has(s.bone));
          if (nonSkirt.length > 0) segs = nonSkirt;
          const yOverlapping = segs.filter((s) => Math.max(s.a[1], s.b[1]) >= p.y && Math.min(s.a[1], s.b[1]) <= p.y + p.h);
          segs = yOverlapping.length > 0 ? yOverlapping : [segs[0]];
        }
        const allArt = alphaAbove(img, ART_ALPHA);
        const strayVal = 'auto' in mesh ? mesh.auto.source.stray : 'contour' in mesh ? mesh.contour.stray : 'influence' in mesh ? undefined : mesh.stray;
        const stray = strayVal === undefined ? null : latticeStray(allArt, strayVal);
        const art = stray === null ? allArt : stray.art;
        const grid = 'grid' in mesh ? mesh.grid : 28;
        const r = 'r' in mesh ? mesh.r : 80;
        const ox = p.x - PAD;
        const oy = p.y - PAD;
        const pair = waist.pairs.get(p.name);
        const band = pair === undefined ? null : waistBand(pair, art, cropToSpineY((altWorld.get(pair.upper) as BoneTransform).worldY, H) - oy);
        if (band !== null && 'code' in band) { problems.push(band); continue; }
        if (band !== null) segs = waistSegs;
        const originalLm = latticeMesh(attName, art, grid, maxLoopPasses);
        const lm = band === null || 'code' in originalLm ? originalLm : refineWaistMesh(originalLm, [band.anchor, band.plateau, band.hem]);
        if ('code' in lm) {
          if (band !== null) { problems.push(lm); continue; }
          skin[skinSlot][attName] = altRegion(file, segs[0].bone, p.x + p.w / 2, p.y + p.h / 2);
          continue;
        }
        const w = img.width;
        const h = img.height;
        const limits: InfluenceLimits = meshLimits('influences' in mesh ? mesh.influences : undefined);
        const fixed = mesh.fixed_above;
        const heldRow = fixed === undefined ? undefined : fixedTriangleRow(fixed.row, oy, lm.vertices, lm.triangles);
        const segsAt = dressSegsAt(p, segs, heldRow);
        const exponent = ('exponent' in mesh ? mesh.exponent : undefined) ?? DISTANCE_EXPONENT;
        let touchesArt: boolean[] | null = null;
        if (band === null && drawn !== undefined && limits.maxInfluences === 1) {
          const lc = latticeCells(art, grid);
          touchesArt = lm.vertices.map(([vx0, vy0]) => {
            const ii = Math.round(vx0 / grid);
            const jj = Math.round(vy0 / grid);
            for (const di of [-1, 0]) {
              for (const dj of [-1, 0]) {
                const ci = ii + di;
                const cj = jj + dj;
                if (ci >= 0 && ci < lc.nx && cj >= 0 && cj < lc.ny && lc.cells.data[cj * lc.nx + ci] === 1) return true;
              }
            }
            return false;
          });
        }
        const rawShares: Influence[][] = [];
        for (const [vx0, vy0] of lm.vertices) {
          const wx = vx0 + ox;
          const wy = vy0 + oy;
          const vSegs = segsAt(wy);
          const hybrid = limbBandShares(p, [wx, wy]);
          let shares = hybrid ?? (band === null ? influences([wx, wy], vSegs, r, limits, exponent) : waistInfluences([wx, wy], vy0, band, vSegs, r, limits, exponent));
          if ('code' in shares) { problems.push(shares); continue; }
          if (shares.length === 0 && band === null) {
            shares = influences([wx, wy], vSegs, Infinity, { maxInfluences: 1, minWeight: 0 }, exponent);
          }
          rawShares.push(hybrid !== null || limits.floor === 'continuous' ? roundShares(shares) : latticeShares(shares));
        }
        if (rawShares.length !== lm.vertices.length) continue;
        if (touchesArt !== null) {
          let firstArtBone: string | null = null;
          for (let vi = 0; vi < lm.vertices.length; vi++) {
            if (touchesArt[vi] && rawShares[vi].length > 0) {
              firstArtBone = rawShares[vi][0].bone;
              break;
            }
          }
          if (firstArtBone !== null) {
            for (let vi = 0; vi < lm.vertices.length; vi++) {
              if (!touchesArt[vi]) rawShares[vi] = [{ bone: firstArtBone, weight: 1 }];
            }
          }
        }
        const weights: WeightEntry[][] = [];
        for (const [vi, [vx0, vy0]] of lm.vertices.entries()) {
          const wx = vx0 + ox;
          const wy = vy0 + oy;
          const ent: WeightEntry[] = rawShares[vi].map(({ bone, weight }) => {
            const [x, y] = toBoneLocal(altWorld.get(bone) as BoneTransform, spineX(wx), spineY(wy));
            return { bone, x: places(x), y: places(y), weight };
          });
          weights.push(ent);
        }
        const uvs: number[] = [];
        for (const [x, y] of lm.vertices) uvs.push(pyRound(x / w, 6), pyRound(y / h, 6));
        skin[skinSlot][attName] = { type: 'mesh', image: file, width: w, height: h, uvs, triangles: lm.triangles, hull: lm.hull, weights };
        if (band !== null && !('code' in originalLm)) {
          const att = skin[skinSlot][attName] as MeshAttachment;
          const old = waistOld(originalLm, file, w, h, ox, oy, segsAt, r, limits, exponent, altWorld);
          waistTargets.set(`default/${skinSlot}/${attName}`, preserveWaistRest(old, originalLm, att, lm, storedWorld(posedBones ?? bones), band.anchor));
          waistLayouts.set(attName, { slot: skinSlot, lm, origin: [ox, oy] });
        }
      }
      if (alt.base_anchor !== undefined) {
        const baseRegions = new Map<string, AnchorRegion>(), altRegions = new Map<string, AnchorRegion>();
        for (const p of alt.records) {
          if (cfg.meshes[p.name] !== undefined || cfg.regions[p.name] === undefined) continue;
          const bone = regionBone(cfg.regions[p.name]), slot = altFront.has(p.name) ? `${p.name}${FRONT_SUFFIX}` : p.name;
          const original = skin[p.name]?.[p.name], art = skin[slot]?.[`${alt.name}_${p.name}`];
          if (original !== undefined && !('type' in original)) baseRegions.set(p.name, { bone, x: original.x, y: original.y });
          if (art !== undefined && !('type' in art)) altRegions.set(p.name, { bone, x: art.x, y: art.y });
        }
        const moves = baseAnchorMoves(alt.base_anchor, baseRegions, altRegions, altWorld);
        for (const [name, move] of moves) {
          const slot = altFront.has(name) ? `${name}${FRONT_SUFFIX}` : name;
          const attachment = skin[slot][`${alt.name}_${name}`] as RegionAttachment;
          skin[slot][`${alt.name}_${name}`] = { ...attachment, x: places(attachment.x + move.local[0]), y: places(attachment.y + move.local[1]) };
        }
      }
      const slotMap: Record<string, string> = {};
      for (const [slotName, att] of Object.entries(alt.slots)) slotMap[slotName] = att;
      const hideList: string[] = [];
      for (const h of alt.hides ?? []) {
        for (const member of slotFamilies.get(h) ?? [h]) {
          if (!hideList.includes(member)) hideList.push(member);
        }
        if (stills[h] !== undefined && !hideList.includes(`${h}${STILL_SUFFIX}`)) hideList.push(`${h}${STILL_SUFFIX}`);
      }
      for (const slotName of Object.keys(alt.slots)) {
        if (stills[slotName] !== undefined && !hideList.includes(`${slotName}${STILL_SUFFIX}`)) hideList.push(`${slotName}${STILL_SUFFIX}`);
      }
      const coversFace = Object.hasOwn(slotMap, 'face');
      setEntries[alt.name] = {
        slots: slotMap,
        ...(alt.base_anchor === undefined ? {} : { base_anchor: orderedBaseAnchor(alt.base_anchor) }),
        ...(alt.focus === undefined ? {} : { focus: paintingToSetupPoint(alt.focus, alt.focus_source_size as [number, number], parts.rig_size) }),
        ...(hideList.length > 0 ? { hides: hideList } : {}),
        ...(drawn === undefined ? {} : { drawn }),
        ...(alt.drawnLength === undefined ? {} : { drawnLength: { ...alt.drawnLength } }),
        ...(alt.registration === undefined ? {} : { registration: { offset: [alt.registration.offset[0], alt.registration.offset[1]], scale: alt.registration.scale } }),
        ...(coversFace && cfg.turn !== undefined ? { threshold: { ...FACE_RATED_BAND } } : {}),
      };
    }
    const anyCoversFace = Object.values(setEntries).some((e) => Object.hasOwn(e.slots, 'face'));
    sets = {
      spec: SETS_SPEC,
      ...(anyCoversFace ? { threshold: { ...FACE_RATED_BAND } } : {}),
      sets: setEntries,
    };
  }
  refuseIfAny(problems);
  // The bottom follows the explicitly selected top attachment, including subset/alternate sets.
  // Derived attachment names are local to the existing slot/set contract, never a new config field.
  const waistRegionTargets = new Set<string>();
  const freeAttachment = (slot: string, prefix: string): string => { let n = prefix; while (skin[slot][n] !== undefined) n += '_'; return n; };
  for (const pair of waist.pairs.values()) {
    const convert = (topSlot: string, topName: string, bottomSlot: string, bottomName: string, destination: string): void => {
      const layout = waistLayouts.get(topName), source = waistRegions.get(bottomName);
      if (layout === undefined || source === undefined || layout.slot !== topSlot || source.slot !== bottomSlot) { fail('RIG_WAIST_SET_BINDING', `pair "${pair.top}"/"${pair.bottom}"`, `attachments "${topName}"/"${bottomName}" do not carry their declared mesh/region source geometry`); return; }
      const top = skin[topSlot][topName] as MeshAttachment;
      const bottom = waistBottomMesh(top, layout.lm, layout.origin, source.region, source.origin, source.size, pair.lower, source.bones);
      skin[bottomSlot][destination] = bottom;
      if (bottomSlot === pair.bottom && destination === pair.bottom) {
        const driver = cfg.meshes[pair.top];
        const image = outImages.find(([name])=> name === bottom.image)?.[1];
        const shape = waistBottomLayoutOf(bottom);
        if (driver !== undefined && 'grid' in driver && image !== undefined && shape !== undefined) meshReport.push({ part:pair.bottom,vertices:bottom.weights.length,triangles:bottom.triangles.length/3,hull:bottom.hull,bones:[...new Set(bottom.weights.flatMap((ws)=>ws.map((w)=>w.bone)))].sort(),max_influences:Math.max(...bottom.weights.map((ws)=>ws.length)),mean_influences:pyRound(bottom.weights.reduce((n,ws)=>n+ws.length,0)/bottom.weights.length,2),art_coverage:pyRound(artCoverage(shape,alphaAbove(image,ART_ALPHA)),5),grid:driver.grid });
      }
      waistRegionTargets.add(`default/${bottomSlot}/${destination}`);
    };
    convert(pair.top, pair.top, pair.bottom, pair.bottom, pair.bottom);
    for (const [setName, entry] of Object.entries(sets?.sets ?? {})) {
      const selected = (part: string): { slot: string; attachment: string } | null => {
        const front = `${part}${FRONT_SUFFIX}`;
        if (entry.slots[front] !== undefined && !entry.hides?.includes(front)) return { slot: front, attachment: entry.slots[front] };
        return entry.hides?.includes(part) ? null : { slot: part, attachment: entry.slots[part] ?? part };
      };
      const top = selected(pair.top), bottom = selected(pair.bottom);
      if (bottom === null) continue;
      if (top === null) {
        const source = waistRegions.get(bottom.attachment);
        if (source !== undefined) {
          const name = freeAttachment(bottom.slot, `${setName}_${pair.bottom}_rigid`);
          skin[bottom.slot][name] = source.region; entry.slots[bottom.slot] = name;
        }
        continue;
      }
      if (top.slot === pair.top && top.attachment === pair.top && bottom.slot === pair.bottom && bottom.attachment === pair.bottom) continue;
      const destination = bottom.attachment === pair.bottom ? freeAttachment(bottom.slot, `${setName}_${pair.bottom}_waist`) : bottom.attachment;
      convert(top.slot, top.attachment, bottom.slot, bottom.attachment, destination);
      entry.slots[bottom.slot] = destination;
    }
  }
  refuseIfAny(problems);
  const waistBindingsBeforeRebind = new Map([...waistTargets].map(([name, map]) => [name, JSON.stringify(map.current.weights)]));
  const hasAlternateFaceSet = sets !== undefined && Object.values(sets.sets).some((e) => Object.hasOwn(e.slots, 'face'));
  // Read every base/alternate binding before rebinds; publish only the slot
  // permutation below, after stops/turn have used the original enumeration.
  const ungathered = [
    ...Object.entries(cfg.meshes).filter(([, spec]) => spec.gather === false).map(([part]) => ({ part, object: `config.meshes.${part}.gather`, slots: slotFamilies.get(part) ?? [part] })),
    ...Object.entries(cfg.regions).filter(([, spec]) => typeof spec !== 'string' && spec.gather === false).map(([part]) => ({ part, object: `config.regions.${part}.gather`, slots: slotFamilies.get(part) ?? [part] })),
  ];
  // Accepted explicit weights already name drawn stop links. Resolve only the
  // declared aliases for ownership before applyStops, without rebinding them
  // or adding these lookup-only entries to the emitted bone graph.
  const ownershipBones = cfg.stops === undefined ? bones : [...bones, ...cfg.stops.flatMap(s =>
    (s.links ?? chains.get(s.chain) ?? []).map(link => ({ name: `${link}_d`, parent: link, x: 0, y: 0 })))];
  const limbLayout = coalesceLimbSlots(cfg.limbs, ownershipBones, slots, skin, ungathered);
  const explicitLayout = placeLimbLayouts(cfg.limbs, ownershipBones, limbLayout, skin, slotFamilies);
  // ---- leg stops (issue #404) --------------------------------------------
  // Only when the config has `stops`: each link after the first (and any bone hanging from a stopped link) hangs
  // from the drawn link `<link>_d` above it, and slots and weights on a stopped link bind `<link>_d`.
  const rebound = frontSlots.length === 0 ? slots : [...slots, ...frontSlots];
  const stops = cfg.stops === undefined ? null : applyStops(cfg.stops, chains, bones, rebound, skin, (original, emitted) => layoutAlias(explicitLayout.plan, original, emitted));
  for (const [part, mesh] of Object.entries(cfg.meshes)) if ('explicit' in mesh) {
    const defaultBone = typeof mesh.segments[0] === 'string' ? mesh.segments[0] : mesh.segments[0][0];
    if (mesh.explicit.islands !== undefined) {
      mesh.explicit.islands.forEach((isl, i) => {
        const att = skin[isl.slot]?.[isl.slot];
        const slotEntry = slots.find((s) => s.name === isl.slot);
        const expectedBone = isl.bone ?? defaultBone;
        const weightsChanged =
          att !== undefined &&
          'type' in att &&
          JSON.stringify(att.weights) !== JSON.stringify(isl.weights.map(row => row.map(w => ({ bone: w.bone, x: w.x, y: w.y, weight: w.weight }))));
        const boneChanged = slotEntry !== undefined && slotEntry.bone !== expectedBone;
        if (weightsChanged || boneChanged) {
          fail('RIG_EXPLICIT_BINDING', `config.meshes.${part}.explicit.islands[${i}].weights`, 'the declared stops would change these accepted bindings; supply the accepted final emitted bone names and bind coordinates, or use a generated mesh; no payload is normalized');
        }
      });
      continue;
    }
    const att = skin[part]?.[part];
    const slotEntry = slots.find((s) => s.name === part);
    const weightsChanged =
      att !== undefined &&
      'type' in att &&
      JSON.stringify(att.weights) !== JSON.stringify((mesh.explicit.weights ?? []).map(row => row.map(w => ({ bone: w.bone, x: w.x, y: w.y, weight: w.weight }))));
    const boneChanged = slotEntry !== undefined && slotEntry.bone !== defaultBone;
    if (weightsChanged || boneChanged) {
      fail('RIG_EXPLICIT_BINDING', `config.meshes.${part}.explicit.weights`, 'the declared stops would change these accepted bindings; supply the accepted final emitted bone names and bind coordinates, or use a generated mesh; no payload is normalized');
    }
  }
  // ---- the turn control (issue #251) -------------------------------------
  // Only when the config has `turn`: every other build adds nothing here, so no byte moves.
  if (cfg.turn !== undefined) refuseIfAny(turnRiderProblems(cfg.turn, cfg, parts.parts));
  const turned = cfg.turn === undefined || cfg.turn.roles !== undefined || cfg.turn.depths === undefined ? null : applyTurn(cfg.turn, parts.parts.map((p) => p.name), bones, rebound, skin, cfg.constraints ?? [], declaredFront, slotFamilies, stops, turnOrderByDeclaration);
  for (const row of turned?.rows ?? []) for (const t of row.twins) layoutAlias(explicitLayout.plan, t.bone, t.twin);
  const finalSlots = frontSlots.length === 0 ? explicitLayout.slots : spliceFrontSlots(explicitLayout.slots, frontSlots, frontTargets, slotFamilies);
  let generatedMeshBudget: { meshSlots: number; meshTriangles: number } | null = null;
  if (cfg.turn?.roles !== undefined || cfg.turn?.body !== undefined) {
    let totalGridTriangles = 0;
    const slotByName = new Map(finalSlots.map((s) => [s.name, s]));

    if (cfg.turn.roles !== undefined) {
      const roles = cfg.turn.roles;
      const headIdx = bones.findIndex((b) => b.name === 'head');
      if (headIdx === -1) {
        fail('RIG_TURN_HEAD_BONE', 'config.turn.roles', 'requires a declared "head" bone in config.bones to parent the 2.5D turn carriers');
      } else {
        const headTransform = world.get('head') as BoneTransform;
        const headTurnDeg = turn.get('head') ?? 0;
        const surfBones: RigBone[] = [];
        const unitMeshBones: RigBone[] = [];
        for (const p of parts.parts) {
          if (roles[p.name] === 'unit' && cfg.meshes[p.name] !== undefined) {
            unitMeshBones.push({ name: turnUnitBone(p.name), parent: FACESHIFT_BONE, x: 0, y: 0 });
            continue;
          }
          if (roles[p.name] !== 'surface' || cfg.meshes[p.name] !== undefined) continue;
          const [cols, rows] = resolveTurnGrid(cfg.turn, p.name);
          totalGridTriangles += 2 * (cols - 1) * (rows - 1);
          const cx = p.x + p.w / 2;
          const cy = p.y + p.h / 2;
          const [lx, ly] = toBoneLocal(headTransform, spineX(cx), spineY(cy));
          const rot = places(normaliseDegrees(-headTurnDeg));
          surfBones.push({
            name: turnSurfaceBone(p.name),
            parent: FACESHIFT_BONE,
            x: places(lx),
            y: places(ly),
            ...(rot === 0 ? {} : { rotation: rot }),
          });
        }
        const hasRear = Object.values(roles).includes('rear');
        const carriers: RigBone[] = [
          { name: FACESHIFT_BONE, parent: 'head', x: 0, y: 0 },
          ...(hasRear ? [{ name: REAR_SHIFT_BONE, parent: 'head', x: 0, y: 0 }] : []),
          ...surfBones,
          ...unitMeshBones,
        ];
        bones.splice(headIdx + 1, 0, ...carriers);
        const existingNames = new Set(bones.map((b) => b.name));
        if (!existingNames.has(YAW_DIAL_BONE)) bones.push({ name: YAW_DIAL_BONE, parent: ROOT_BONE, x: 0, y: 0 });
        if (!existingNames.has(PITCH_DIAL_BONE)) bones.push({ name: PITCH_DIAL_BONE, parent: ROOT_BONE, x: 0, y: 0 });

        const boneByName = new Map(bones.map((b) => [b.name, b]));
        const headCarriers = new Set<string>(carriers.map((b) => b.name));
        const assertNotHeadTurnCarrier = (boneName: string, targetParent: string): void => {
          if (headCarriers.has(boneName)) {
            throw new Error(`turn invariant violated: turn carrier "${boneName}" must never be reparented (target "${targetParent}")`);
          }
        };
        const reparentFromHead = (boneName: string, targetParent: string): void => {
          assertNotHeadTurnCarrier(boneName, targetParent);
          const b = boneByName.get(boneName);
          if (b !== undefined && b.parent === 'head') b.parent = targetParent;
        };
        const rebindPartToCarrier = (part: string, carrierBone: string): void => {
          const sl = slotByName.get(part);
          if (sl !== undefined && sl.bone === 'head') sl.bone = carrierBone;
          const stillSl = slotByName.get(`${part}${STILL_SUFFIX}`);
          if (stillSl !== undefined) {
            if (stillSl.bone === 'head') stillSl.bone = carrierBone;
            else reparentFromHead(stillSl.bone, carrierBone);
          }
          for (const slotEntry of finalSlots) {
            if (slotEntry.name !== part && !slotEntry.name.startsWith(`${part}__island`)) continue;
            if (slotEntry.bone === 'head') slotEntry.bone = carrierBone;
            const atts = skin[slotEntry.name] ?? {};
            for (const att of Object.values(atts)) {
              if (!('type' in att) || att.weights === undefined) continue;
              for (const row of att.weights) {
                for (const w of row) {
                  if (w.bone === 'head') {
                    w.bone = carrierBone;
                  } else {
                    let cur = boneByName.get(w.bone);
                    while (cur !== undefined && cur.parent !== undefined && cur.parent !== 'head' && !headCarriers.has(cur.parent)) {
                      cur = boneByName.get(cur.parent);
                    }
                    if (cur !== undefined && cur.parent === 'head') {
                      assertNotHeadTurnCarrier(cur.name, carrierBone);
                      cur.parent = carrierBone;
                    }
                  }
                }
              }
            }
          }
        };

        const headUnitRootOwner = new Map<string, { part: string; bone: string; rootLabel: string }>();
        const rebindUnitMeshToHeadCarrier = (part: string): void => {
          const unitBone = turnUnitBone(part);
          const bound: string[] = [];
          const addBound = (bName: string): void => {
            if (!bound.includes(bName)) bound.push(bName);
          };
          for (const sl of finalSlots) {
            if (sl.name !== part && !sl.name.startsWith(`${part}__island`)) continue;
            const atts = skin[sl.name] ?? {};
            let hasWeights = false;
            for (const att of Object.values(atts)) {
              if ('type' in att && att.weights !== undefined && att.weights.length > 0) {
                hasWeights = true;
                for (const row of att.weights) {
                  for (const w of row) addBound(w.bone);
                }
              }
            }
            if (!hasWeights) addBound(sl.bone);
          }
          const stillSl = slotByName.get(`${part}${STILL_SUFFIX}`);
          if (stillSl !== undefined) addBound(stillSl.bone);
          const uncarried: string[] = [];
          const sharedRoots = new Set<string>();
          let hasShared = false;
          for (const bName of bound) {
            if (bName === 'head' || bName === unitBone) continue;
            let cur = boneByName.get(bName);
            while (cur !== undefined && cur.parent !== undefined && cur.parent !== 'head' && !headCarriers.has(cur.parent)) {
              cur = boneByName.get(cur.parent);
            }
            if (cur === undefined || cur.parent === undefined || (cur.parent !== 'head' && !headCarriers.has(cur.parent)) || headCarriers.has(cur.name)) {
              uncarried.push(bName);
              continue;
            }
            const rootLabel = cur.name.endsWith(CONTROL_SUFFIX) ? cur.name.slice(0, -CONTROL_SUFFIX.length) : cur.name;
            const owner = headUnitRootOwner.get(cur.name);
            if (owner !== undefined && owner.part !== part) {
              hasShared = true;
              if (!sharedRoots.has(cur.name)) {
                sharedRoots.add(cur.name);
                const sharedDetail =
                  owner.bone === bName
                    ? `bone "${bName}"${bName === owner.rootLabel ? '' : ` (under "${owner.rootLabel}")`}`
                    : `chain root "${owner.rootLabel}" ("${owner.part}" binds "${owner.bone}", "${part}" binds "${bName}")`;
                fail(
                  'CONFIG_TURN_UNIT_MESH_BONES',
                  `config.turn.roles.${part}`,
                  `declares "${part}" as "unit", and config.meshes.${part} shares ${sharedDetail} with "unit" mesh "${owner.part}" (config.turn.roles.${owner.part}); each "unit" mesh reparents its bound chain root under its own "<part>_unit" carrier, so two "unit" meshes cannot share a bone or chain under "head"`,
                );
              }
            } else if (owner === undefined) {
              headUnitRootOwner.set(cur.name, { part, bone: bName, rootLabel });
            }
          }
          if (uncarried.length > 0) {
            fail(
              'CONFIG_TURN_UNIT_MESH_BONES',
              `config.turn.roles.${part}`,
              `declares "${part}" as "unit", and config.meshes.${part} binds bone(s) ${uncarried.map((b) => `"${b}"`).join(', ')} outside the "head" subtree, which cannot be carried by "${unitBone}" under "${FACESHIFT_BONE}"; bind a head "unit" mesh only to "head" or bones and chains under "head"`,
            );
            return;
          }
          if (hasShared) return;
          rebindPartToCarrier(part, unitBone);
        };

        for (const [part, role] of Object.entries(roles)) {
          if (role === 'unit') {
            if (cfg.regions[part] !== undefined) {
              const bName = regionBone(cfg.regions[part]);
              if (bName === 'head') {
                const sl = slotByName.get(part);
                if (sl !== undefined) sl.bone = FACESHIFT_BONE;
              } else {
                reparentFromHead(bName, FACESHIFT_BONE);
              }
              const st = stills[part];
              if (st !== undefined) reparentFromHead(st.bone, FACESHIFT_BONE);
            } else if (cfg.meshes[part] !== undefined) {
              rebindUnitMeshToHeadCarrier(part);
            }
          } else if (role === 'rear' && hasRear) {
            if (cfg.regions[part] !== undefined) {
              const bName = regionBone(cfg.regions[part]);
              if (bName === 'head') {
                const sl = slotByName.get(part);
                if (sl !== undefined) sl.bone = REAR_SHIFT_BONE;
              } else {
                reparentFromHead(bName, REAR_SHIFT_BONE);
              }
            } else if (cfg.meshes[part] !== undefined) {
              rebindPartToCarrier(part, REAR_SHIFT_BONE);
            }
          }
        }
      }
    }

    if (cfg.turn.body !== undefined) {
      const bodySpec = cfg.turn.body;
      const bodyRoles = bodySpec.roles;
      const bodyRoot = bodySpec.bone ?? (bones.some((b) => b.name === 'chest') ? 'chest' : 'hip');
      const bodyIdx = bones.findIndex((b) => b.name === bodyRoot);
      if (bodyIdx === -1) {
        fail('RIG_TURN_HEAD_BONE', 'config.turn.body', `requires a declared "${bodyRoot}" bone in config.bones to parent the 2.5D body turn carriers`);
      } else {
        const bodyTransform = world.get(bodyRoot) as BoneTransform;
        const bodyTurnDeg = turn.get(bodyRoot) ?? 0;
        const surfBones: RigBone[] = [];
        const bodyUnitBones: RigBone[] = [];
        const unitDepths = bodySpec.unitDepths ?? cfg.turn.unitDepths;
        const torsoRoots = new Set<string>([bodyRoot, 'chest', 'hip', `${bodyRoot}${CONTROL_SUFFIX}`, `chest${CONTROL_SUFFIX}`, `hip${CONTROL_SUFFIX}`]);
        const regionUnitCarriers = new Map<string, string>();
        const addBodyUnitCarrier = (slot: string): string => {
          const name = turnUnitBone(slot);
          if (bones.some(b => b.name === name) || bodyUnitBones.some(b => b.name === name)) {
            fail('RIG_TURN_NAME_FREE', `bone "${name}"`, `is the body unit carrier for slot "${slot}", and the rig already has a bone of that name; rename it`);
          } else {
            bodyUnitBones.push({ name, parent: BODYSHIFT_BONE, x: 0, y: 0 });
          }
          return name;
        };
        const addRegionUnitCarrier = (part: string, slot: string, bone: string): void => {
          if (torsoRoots.has(bone) && (unitDepths?.[part] !== undefined || unitDepths?.[bone] !== undefined)) {
            regionUnitCarriers.set(slot, addBodyUnitCarrier(slot));
          }
        };
        for (const p of parts.parts) {
          if (bodyRoles[p.name] === 'unit') {
            if (cfg.meshes[p.name] !== undefined) {
              addBodyUnitCarrier(p.name);
            } else if (cfg.regions[p.name] !== undefined) {
              addRegionUnitCarrier(p.name, p.name, regionBone(cfg.regions[p.name]));
              const still = stills[p.name];
              if (still !== undefined) addRegionUnitCarrier(p.name, `${p.name}${STILL_SUFFIX}`, still.bone);
            }
            continue;
          }
          if (bodyRoles[p.name] !== 'surface' || cfg.meshes[p.name] !== undefined) continue;
          const [cols, rows] = resolveTurnGrid(bodySpec, p.name, cfg.turn);
          totalGridTriangles += 2 * (cols - 1) * (rows - 1);
          const cx = p.x + p.w / 2;
          const cy = p.y + p.h / 2;
          const [lx, ly] = toBoneLocal(bodyTransform, spineX(cx), spineY(cy));
          const rot = places(normaliseDegrees(-bodyTurnDeg));
          surfBones.push({
            name: turnSurfaceBone(p.name),
            parent: BODYSHIFT_BONE,
            x: places(lx),
            y: places(ly),
            ...(rot === 0 ? {} : { rotation: rot }),
          });
        }
        const hasRear = Object.values(bodyRoles).includes('rear');
        const carriers: RigBone[] = [
          { name: BODYSHIFT_BONE, parent: bodyRoot, x: 0, y: 0 },
          ...(hasRear ? [{ name: BODY_REAR_SHIFT_BONE, parent: bodyRoot, x: 0, y: 0 }] : []),
          ...surfBones,
          ...bodyUnitBones,
        ];
        bones.splice(bodyIdx + 1, 0, ...carriers);
        const bodyDialBone = bodySpec.slider ?? BODY_YAW_DIAL_BONE;
        if (!bones.some((b) => b.name === bodyDialBone)) {
          bones.push({ name: bodyDialBone, parent: ROOT_BONE, x: 0, y: 0 });
        }

        const boneByName = new Map(bones.map((b) => [b.name, b]));
        const bodyCarriers = new Set<string>(carriers.map((b) => b.name));
        const assertNotBodyTurnCarrier = (boneName: string, targetParent: string): void => {
          if (bodyCarriers.has(boneName)) {
            throw new Error(`turn invariant violated: turn carrier "${boneName}" must never be reparented (target "${targetParent}")`);
          }
        };
        const headExclusion = new Set<string>(['head', `head${CONTROL_SUFFIX}`, 'neck', `neck${CONTROL_SUFFIX}`, FACESHIFT_BONE, REAR_SHIFT_BONE]);
        const reparentFromTorso = (boneName: string, targetParent: string): void => {
          assertNotBodyTurnCarrier(boneName, targetParent);
          if (torsoRoots.has(boneName) || headExclusion.has(boneName)) return;
          let cur = boneByName.get(boneName);
          while (
            cur !== undefined &&
            cur.parent !== undefined &&
            !torsoRoots.has(cur.parent) &&
            !bodyCarriers.has(cur.parent) &&
            !headExclusion.has(cur.parent)
          ) {
            cur = boneByName.get(cur.parent);
          }
          if (cur !== undefined && cur.parent !== undefined && torsoRoots.has(cur.parent) && !torsoRoots.has(cur.name) && !headExclusion.has(cur.name)) {
            assertNotBodyTurnCarrier(cur.name, targetParent);
            const oldParent = cur.parent;
            if (oldParent !== bodyRoot) {
              const oldTr = world.get(oldParent);
              if (oldTr !== undefined) {
                const [wx, wy] = toWorld(oldTr, cur.x, cur.y);
                const [lx, ly] = toBoneLocal(bodyTransform, wx, wy);
                cur.x = places(lx);
                cur.y = places(ly);
              }
            }
            cur.parent = targetParent;
          }
        };
        const rebindBodyPartToCarrier = (part: string, carrierBone: string): void => {
          const sl = slotByName.get(part);
          if (sl !== undefined && torsoRoots.has(sl.bone)) sl.bone = carrierBone;
          const stillSl = slotByName.get(`${part}${STILL_SUFFIX}`);
          if (stillSl !== undefined) {
            if (torsoRoots.has(stillSl.bone)) stillSl.bone = carrierBone;
            else reparentFromTorso(stillSl.bone, carrierBone);
          }
          for (const slotEntry of finalSlots) {
            if (slotEntry.name !== part && !slotEntry.name.startsWith(`${part}__island`)) continue;
            if (torsoRoots.has(slotEntry.bone)) slotEntry.bone = carrierBone;
            const atts = skin[slotEntry.name] ?? {};
            for (const att of Object.values(atts)) {
              if (!('type' in att) || att.weights === undefined) continue;
              for (const row of att.weights) {
                for (const w of row) {
                  if (torsoRoots.has(w.bone)) {
                    if (w.bone !== bodyRoot) {
                      const oldTr = world.get(w.bone);
                      if (oldTr !== undefined) {
                        const [wx, wy] = toWorld(oldTr, w.x, w.y);
                        const [lx, ly] = toBoneLocal(bodyTransform, wx, wy);
                        w.x = places(lx);
                        w.y = places(ly);
                      }
                    }
                    w.bone = carrierBone;
                  } else {
                    reparentFromTorso(w.bone, carrierBone);
                  }
                }
              }
            }
          }
        };

        const bodyUnitRootOwner = new Map<string, { part: string; bone: string; rootLabel: string }>();
        const rebindBodyUnitMeshToCarrier = (part: string): void => {
          const unitBone = turnUnitBone(part);
          const bound: string[] = [];
          const addBound = (bName: string): void => {
            if (!bound.includes(bName)) bound.push(bName);
          };
          for (const sl of finalSlots) {
            if (sl.name !== part && !sl.name.startsWith(`${part}__island`)) continue;
            const atts = skin[sl.name] ?? {};
            let hasWeights = false;
            for (const att of Object.values(atts)) {
              if ('type' in att && att.weights !== undefined && att.weights.length > 0) {
                hasWeights = true;
                for (const row of att.weights) {
                  for (const w of row) addBound(w.bone);
                }
              }
            }
            if (!hasWeights) addBound(sl.bone);
          }
          const stillSl = slotByName.get(`${part}${STILL_SUFFIX}`);
          if (stillSl !== undefined) addBound(stillSl.bone);
          const uncarried: string[] = [];
          const sharedRoots = new Set<string>();
          let hasShared = false;
          for (const bName of bound) {
            if (headExclusion.has(bName)) {
              uncarried.push(bName);
              continue;
            }
            if (torsoRoots.has(bName) || bName === unitBone) continue;
            let cur = boneByName.get(bName);
            while (
              cur !== undefined &&
              cur.parent !== undefined &&
              !torsoRoots.has(cur.parent) &&
              !bodyCarriers.has(cur.parent) &&
              !headExclusion.has(cur.parent)
            ) {
              cur = boneByName.get(cur.parent);
            }
            if (
              cur === undefined ||
              cur.parent === undefined ||
              (!torsoRoots.has(cur.parent) && !bodyCarriers.has(cur.parent)) ||
              torsoRoots.has(cur.name) ||
              headExclusion.has(cur.name) ||
              bodyCarriers.has(cur.name)
            ) {
              uncarried.push(bName);
              continue;
            }
            const rootLabel = cur.name.endsWith(CONTROL_SUFFIX) ? cur.name.slice(0, -CONTROL_SUFFIX.length) : cur.name;
            const owner = bodyUnitRootOwner.get(cur.name);
            if (owner !== undefined && owner.part !== part) {
              hasShared = true;
              if (!sharedRoots.has(cur.name)) {
                sharedRoots.add(cur.name);
                const sharedDetail =
                  owner.bone === bName
                    ? `bone "${bName}"${bName === owner.rootLabel ? '' : ` (under "${owner.rootLabel}")`}`
                    : `chain root "${owner.rootLabel}" ("${owner.part}" binds "${owner.bone}", "${part}" binds "${bName}")`;
                fail(
                  'CONFIG_TURN_UNIT_MESH_BONES',
                  `config.turn.body.roles.${part}`,
                  `declares "${part}" as "unit", and config.meshes.${part} shares ${sharedDetail} with "unit" mesh "${owner.part}" (config.turn.body.roles.${owner.part}); each "unit" mesh reparents its bound chain root under its own "<part>_unit" carrier, so two "unit" meshes cannot share a bone or chain under "${bodyRoot}"`,
                );
              }
            } else if (owner === undefined) {
              bodyUnitRootOwner.set(cur.name, { part, bone: bName, rootLabel });
            }
          }
          if (uncarried.length > 0) {
            fail(
              'CONFIG_TURN_UNIT_MESH_BONES',
              `config.turn.body.roles.${part}`,
              `declares "${part}" as "unit", and config.meshes.${part} binds bone(s) ${uncarried.map((b) => `"${b}"`).join(', ')} outside the "${bodyRoot}" torso subtree, which cannot be carried by "${unitBone}" under "${BODYSHIFT_BONE}"; bind a body "unit" mesh only to the torso root or bones and chains under it`,
            );
            return;
          }
          if (hasShared) return;
          rebindBodyPartToCarrier(part, unitBone);
        };

        const rebindTorsoRegion = (slot: string, bone: string, carrier: string): void => {
          const sl = slotByName.get(slot);
          if (sl !== undefined) sl.bone = carrier;
          if (bone === bodyRoot) return;
          const oldTr = world.get(bone);
          if (oldTr === undefined) return;
          for (const att of Object.values(skin[slot] ?? {})) {
            if (!('type' in att)) {
              const [wx, wy] = toWorld(oldTr, att.x, att.y);
              const [lx, ly] = toBoneLocal(bodyTransform, wx, wy);
              att.x = places(lx);
              att.y = places(ly);
              if (regionUnitCarriers.get(slot) === carrier) {
                const rotation = places(normaliseDegrees((att.rotation ?? 0) + (turn.get(bone) ?? 0) - bodyTurnDeg));
                if (rotation === 0) delete att.rotation;
                else att.rotation = rotation;
              }
            }
          }
        };
        for (const [part, role] of Object.entries(bodyRoles)) {
          if (role === 'unit') {
            if (cfg.regions[part] !== undefined) {
              const bName = regionBone(cfg.regions[part]);
              if (torsoRoots.has(bName)) {
                rebindTorsoRegion(part, bName, regionUnitCarriers.get(part) ?? BODYSHIFT_BONE);
              } else {
                reparentFromTorso(bName, BODYSHIFT_BONE);
              }
              const st = stills[part];
              if (st !== undefined) {
                const slot = `${part}${STILL_SUFFIX}`;
                const carrier = regionUnitCarriers.get(slot);
                if (carrier !== undefined) rebindTorsoRegion(slot, st.bone, carrier);
                else reparentFromTorso(st.bone, BODYSHIFT_BONE);
              }
            } else if (cfg.meshes[part] !== undefined) {
              rebindBodyUnitMeshToCarrier(part);
            }
          } else if (role === 'rear' && hasRear) {
            if (cfg.regions[part] !== undefined) {
              const bName = regionBone(cfg.regions[part]);
              if (torsoRoots.has(bName)) {
                rebindTorsoRegion(part, bName, BODY_REAR_SHIFT_BONE);
              } else {
                reparentFromTorso(bName, BODY_REAR_SHIFT_BONE);
              }
            } else if (cfg.meshes[part] !== undefined) {
              rebindBodyPartToCarrier(part, BODY_REAR_SHIFT_BONE);
            }
          }
        }
      }
    }

    if (cfg.turn.roles !== undefined || cfg.turn.body !== undefined) {
      bones.splice(0, bones.length, ...orderParentsFirst(new Map(bones.map((b) => [b.name, b]))));
    }

    if (totalGridTriangles > TURN_GRID_MAX_TRIANGLES_TOTAL) {
      fail(
        'RIG_TURN_GRID_BUDGET',
        'config.turn.grid',
        `allocates ${totalGridTriangles} total grid triangles across surface slots, which exceeds the total budget of ${TURN_GRID_MAX_TRIANGLES_TOTAL} triangles`,
      );
    }

    let meshSlots = 0;
    let meshTriangles = 0;
    for (const atts of Object.values(skin)) {
      let slotHasMesh = false;
      for (const att of Object.values(atts)) {
        if (!('type' in att)) continue;
        slotHasMesh = true;
        const tris =
          att.generator?.kind === 'grid'
            ? 2 * (att.generator.cols - 1) * (att.generator.rows - 1)
            : (att.triangles?.length ?? 0) / 3;
        if (tris > meshTriangles) meshTriangles = tris;
      }
      if (slotHasMesh) meshSlots++;
    }
    generatedMeshBudget = { meshSlots, meshTriangles };
  }
  // issue #536: every row names the bones the emitted attachment binds, read once the turn and the stops have
  // rebound the weights; a rig with neither rebinds nothing, so this reads back the names each row already holds.
  for (const row of meshReport) {
    const m = cfg.meshes[row.part];
    if (m !== undefined && 'explicit' in m && m.explicit.islands !== undefined) {
      const bound = new Set<string>();
      for (const isl of m.explicit.islands) {
        const att = skin[isl.slot]?.[isl.slot];
        if (att !== undefined && 'type' in att) for (const b of meshBoundBones(att)) bound.add(b);
      }
      row.bones = [...bound].sort();
      continue;
    }
    const att = skin[row.part]?.[row.part];
    if (att !== undefined && 'type' in att) row.bones = meshBoundBones(att);
  }
  // Check the complete namespace: an alternate's art can arrive after a base
  // sheet (or a still asset) with the same filename. Never let write order
  // decide which drawing or measurement survives on disk.
  const assetIndices = new Map<string, number>();
  outImages.forEach(([file], index) => {
    const previous = assetIndices.get(foldName(file));
    if (previous !== undefined) fail('DEPTH_SHEET_UNAMBIGUOUS', file, `output assets[${previous}] ("${outImages[previous][0]}") and [${index}] ("${file}") require the same filename; choose distinct base, still, alternate and sheet names`);
    else assetIndices.set(foldName(file), index);
  });
  refuseIfAny(problems);
  const name = `${cfg.key}_painting`;
  const rig: RigSpec = {
    spec: 'rigc-rig/1',
    name,
    images: 'images',
    skeleton: { x: -CX, y: 0, width: W, height: H },
    bones,
    slots: finalSlots,
    skins: { default: skin },
  };
  if (cfg.constraints !== undefined) rig.constraints = cfg.constraints.map(constraintForRig);
  if (turned !== null) rig.constraints = [...(rig.constraints ?? []), ...turned.constraints];
  if (stops !== null) rig.stops = stops;
  const detached = [...detachedRules(cfg.constraints ?? []), ...(turned?.detached ?? [])];
  if (idleKeys === 'direct' && meshKeyed.length > 0) rig.invariants = { idleDrivesMeshes: { why: IDLE_DRIVES_MESHES_WHY } };
  if (detached.length > 0) rig.invariants = { ...rig.invariants, detached };
  // issue #126 item 3: an automatic part whose author set motion.deformMayFold — written only then, so no other rig moves.
  const mayFold = autoMotion.filter((c) => c.motion?.deformMayFold === true).map((c) => ({ slot: c.part, why: DEFORM_MAY_FOLD_WHY }));
  if (mayFold.length > 0) rig.invariants = { ...rig.invariants, deformMayFold: mayFold };
  // issue #239: the face's line, written only when the face bones were turned to one, so no other rig moves.
  const axes = [faceAxis.axis, faceAxis.tipAxis].flatMap((x) => (x === null ? [] : [x]));
  if (axes.length > 0) rig.invariants = { ...rig.invariants, axes };
  if (generatedMeshBudget !== null) {
    rig.invariants = { ...rig.invariants, ...generatedMeshBudget };
  }
  const faceImg = outImages.find(([k]) => k === 'face.png')?.[1];
  const facePart = parts.parts.find((p) => p.name === 'face');
  const partAreas: Record<string, number> = {};
  for (const p of parts.parts) partAreas[p.name] = p.opaque_px;
  const boneLandmarks = new Map<string, readonly [number, number]>();
  for (const [bName, bEntry] of B) {
    boneLandmarks.set(bName, [bEntry.x, bEntry.y]);
  }
  const turnWarnings: Problem[] = [];
  if ((cfg.turn?.depths !== undefined || cfg.turn?.roles !== undefined) && line.degrees !== null && Math.abs(line.degrees) > HEAD_TURN_ROLL_LIMIT) {
    const faces = parts.parts.filter(p => tagOf(p.from) === 'face' && p.cut_from === undefined).map(p => p.name);
    const names = faces.length === 0 ? line.parts : faces;
    turnWarnings.push({
      code: 'RIG_TURN_HEAD_ROLL',
      object: `${names.length === 1 ? 'part' : 'parts'} ${names.map(n => `"${n}"`).join(', ')}`,
      detail: `setup eye-line roll ${pyRound(line.degrees, 6)} degrees (Spine, counter-clockwise), absolute ${pyRound(Math.abs(line.degrees), 6)} exceeds limit ${pyRound(HEAD_TURN_ROLL_LIMIT, 6)} degrees; read through authored ${EYE_BONES.join(' and ')} origins on ${line.parts.map(n => `"${n}"`).join(' and ')} (an eye-origin proxy, not painting detection); the declared head turn uses upright yaw/pitch axes on an already rolled head; inspect the neck at both turn extremes; warning only, no pose or output changed`,
    });
  }
  const hasDepthTurn = cfg.turn?.roles !== undefined || cfg.turn?.body !== undefined;
  const generateTurn = (target: RigSpec, targetMotion: MotionSpec, report: MeshReport[], warnings?: Problem[]): void => {
    if (!hasDepthTurn || cfg.turn === undefined) return;
    const coupledTurnBands = new Map<string, CoupledTurnBandReport[]>();
    const emitted = new Map(outImages);
    buildDepth25DTurn(target, targetMotion, {
      warnings,
      coupledTurnBands,
      turn: cfg.turn,
      parts: parts.parts,
      images,
      contourBands: turnContourBands(cfg.meshes),
      regions: cfg.regions,
      stills,
      boneLandmarks,
      hasAlternateFaceSet,
      surfaceMeshes: turnSurfaceMeshes(cfg, target, parts.rig_size, contourRegionSummaries, contourBandVertices),
      neighbourMeshes: turnNeighbourMeshes(cfg, target, parts, emitted),
      coverageMeshes: warnings === undefined || cfg.turn.body === undefined ? undefined : turnNeighbourMeshes(cfg, target, parts, emitted, true),
    });
    for (const [i, row] of report.entries()) {
      const bands = coupledTurnBands.get(row.part);
      if (bands === undefined && row.coupled_turn_bands === undefined) continue;
      const { coupled_turn_bands: _previous, ...rest } = row;
      report[i] = bands === undefined ? rest : { ...rest, coupled_turn_bands: bands };
    }
  };
  const bindMotion = (target: RigSpec, targetMotion: MotionSpec, report: MeshReport[]): void => bindFaceSurfaceDeform(targetMotion, (merged) => {
    if (cfg.waist !== undefined) refuseSharedWaistMotion(merged, cfg.waist.top, cfg.waist.bone);
    remapWaistDeforms(merged, waistTargets, waistRegionTargets, waistBindingsBeforeRebind);
    expandSetAttachmentKeys(target, sets, merged);
    // Generated 2.5D axes keep their precedence over same-named imports.
    generateTurn(target, merged, report);
    if (cfg.turn?.roles === undefined && (cfg.turn === undefined || cfg.turn.body === undefined || cfg.turn.depths !== undefined)) {
      applyFaceSurfaceDeform(target, merged, {
        imageWidth: faceImg?.width,
        imageHeight: faceImg?.height,
        opaqueWidth: facePart?.w,
        opaqueHeight: facePart?.h,
        overrides: cfg.turn?.deform,
        hasAlternateFaceSet,
        turn: cfg.turn,
        partAreas,
        requireTurn: true,
      });
    }
    if (sets !== undefined && (merged.animations.turn !== undefined || merged.animations.tilt !== undefined)) {
      for (const entry of Object.values(sets.sets)) {
        if (Object.hasOwn(entry.slots, 'face')) {
          entry.threshold = { ...FACE_RATED_BAND };
        }
      }
    }
  });
  generateTurn(rig, motion, meshReport, turnWarnings);
  bindMotion(rig, motion, meshReport);
  if (hasDepthTurn) {
    RIG_MOTION_REBIND.set(motion, (output) => {
      const { rig: target, motion: source, meshReport: report } = output;
      const reboundMotion = { ...source, groups: { ...source.groups }, animations: { ...source.animations } };
      generateTurn(target, reboundMotion, report);
      bindMotion(target, reboundMotion, report);
      output.motion = reboundMotion;
    });
  }
  return {
    rig,
    motion,
    meshReport,
    images: outImages,
    ...(depthReferences.length === 0 ? {} : { depthReferences }),
    controls,
    meshKeyed,
    idleKeys,
    loopPasses,
    autoMotion,
    faceAxis,
    turn: turned?.rows ?? null,
    ...(turnWarnings.length === 0 ? {} : { turnWarnings }),
    ...(sets === undefined ? {} : { sets }),
    ...(explicitLayout.plan === undefined ? {} : { layout: explicitLayout.plan }),
  };
}

/**
 * Issue #473: expand `{"t": …, "set": "<name>" | null}` keys on slot attachment
 * tracks in `merged.animations` into `{"t": …, "v": "<attachment>" | null}`
 * keys against `rig.slots` and `sets.json`. When no key carries `"set"`, nothing
 * is touched and no byte moves.
 */
export function expandSetAttachmentKeys(rig: RigSpec, sets: AttachmentSetsFile | undefined, merged: MotionSpec): void {
  expandAttachmentTracks(FRONT_SUFFIX, rig, sets, merged);
}

/** Explicit candidate stage: preserve the ordinary builder and all original topwear bytes. */
export function withWaistPivot(output: RigOutput, request: WaistPivotRequest): RigOutput {
  const old = output.rig.skins.default[request.bottom]?.[request.bottom];
  const top = output.rig.skins.default[request.top]?.[request.top];
  const oldLm = old !== undefined && 'type' in old ? waistBottomLayoutOf(old) : undefined;
  const bottomImage = output.images.find(([name]) => name === old?.image)?.[1];
  const topImage = output.images.find(([name]) => name === top?.image)?.[1];
  if (old === undefined || !('type' in old) || top === undefined || !('type' in top) || oldLm === undefined || topImage === undefined || bottomImage === undefined) throw new PartsError([{ code: 'RIG_WAIST_PIVOT_SOURCE', object: 'waist candidate', detail: `paired mesh source/layout/images "${request.top}"/"${request.bottom}" required from the original builder` }]);
  if (output.rig.constraints?.length || output.turn !== null || output.rig.stops !== undefined) throw new PartsError([{ code: 'RIG_WAIST_PIVOT_FRAME', object: 'waist candidate', detail: 'requires the original unconstrained, unturned, unstopped source graph; no existing graph is rewritten' }]);
  const pivot = pivotWaistMesh(old, oldLm, alphaAbove(topImage, ART_ALPHA), alphaAbove(bottomImage, ART_ALPHA), output.rig.bones, request);
  return { ...output, rig: { ...output.rig, bones: [...output.rig.bones, pivot.bone], constraints: [pivot.constraint],
    invariants: { ...output.rig.invariants, detached: [...(output.rig.invariants?.detached ?? []), { bone: request.lower, notUnder: request.bone, why: 'explicit rotation-only waist follows the original lower frame without driving its source' }] },
    skins: { default: { ...output.rig.skins.default, [request.bottom]: { ...output.rig.skins.default[request.bottom], [request.bottom]: pivot.mesh } } } },
    meshReport: output.meshReport.map((row) => row.part !== request.bottom ? row : { ...row, vertices: pivot.mesh.weights.length, triangles: pivot.mesh.triangles.length / 3, hull: pivot.mesh.hull, bones: [request.bone, request.lower].sort(), max_influences: Math.max(...pivot.mesh.weights.map((ws) => ws.length)), mean_influences: pyRound(pivot.mesh.weights.reduce((n, ws) => n + ws.length, 0) / pivot.mesh.weights.length, 2) }) };
}

/** Explicit supplied-output stage. The bottom, existing graph, art and motion remain identical. */
export function withWaistSharedCopy<T extends Pick<RigOutput, 'rig' | 'motion' | 'images' | 'meshReport'>>(output: T, request: WaistPivotRequest): T {
  const top=output.rig.skins.default[request.top]?.[request.top],bottom=output.rig.skins.default[request.bottom]?.[request.bottom];
  const topImage=output.images.find(([name])=>name===top?.image)?.[1],bottomImage=output.images.find(([name])=>name===bottom?.image)?.[1];
  const refuse=(code:string,detail:string):never=>{throw new PartsError([{code,object:'shared waist copy',detail}]);};
  if(top===undefined||!('type'in top)||bottom===undefined||!('type'in bottom)||!topImage||!bottomImage)refuse('RIG_WAIST_COPY_SOURCE',`original paired meshes and images "${request.top}"/"${request.bottom}" required`);
  const W=output.rig.bones.find(b=>b.name===request.bone),c=output.rig.constraints?.find(c=>c.name===request.constraint),props=c?.properties as Record<string,{to?:Record<string,unknown>}>|undefined;
  if(!W||W.parent!==request.upper||!c||output.rig.constraints?.length!==1||c.type!=='transform'||c.source!==request.lower||JSON.stringify(c.bones)!==JSON.stringify([request.bone])||!props?.rotate?.to?.rotate||Object.keys(props).join()!=='rotate'||Object.keys(props.rotate.to).join()!=='rotate'||(c.mixRotate??1)!==1||['mixX','mixY','mixScaleX','mixScaleY','mixShearY'].some(k=>(c[k]??0)!==0)||c.localSource===true||c.localTarget===true||c.additive===true||output.rig.stops!==undefined)refuse('RIG_WAIST_COPY_FRAME','requires the existing upper-parented, world rotate-only waist frame; no graph or motion rewrite');
  refuseSharedWaistMotion(output.motion, request.top, request.bone);
  const copy=sharedWaistCopy(top as MeshAttachment,alphaAbove(topImage!,ART_ALPHA),alphaAbove(bottomImage!,ART_ALPHA),output.rig.bones,request);
  return {...output,rig:{...output.rig,skins:{...output.rig.skins,default:{...output.rig.skins.default,[request.top]:{...output.rig.skins.default[request.top],[request.top]:copy.mesh}}}},meshReport:output.meshReport.map(row=>row.part!==request.top?row:{...row,vertices:copy.mesh.weights.length,triangles:copy.mesh.triangles.length/3,hull:copy.mesh.hull,bones:[...new Set(copy.mesh.weights.flatMap(ws=>ws.map(w=>w.bone)))].sort(),max_influences:Math.max(...copy.mesh.weights.map(ws=>ws.length)),mean_influences:pyRound(copy.mesh.weights.reduce((sum,ws)=>sum+ws.length,0)/copy.mesh.weights.length,2)})};
}

/** Reuse the accepted pair, pivot and shared-copy stages only on an explicit declaration. */
export function buildRig(...input: Parameters<typeof buildWaistPairSource>): RigOutput {
  const [cfg, parts] = input;
  const declaration = cfg.waist;
  if (declaration === undefined) return buildWaistPairSource(...input);
  const refuse = (detail: string): never => { throw new PartsError([{ code: 'RIG_WAIST_DECLARATION', object: 'config.waist', detail }]); };
  const top = parts.parts.find((p) => p.name === declaration.top), bottom = parts.parts.find((p) => p.name === declaration.bottom);
  if (top === undefined || bottom === undefined || tagOf(top.from) !== 'topwear' || tagOf(bottom.from) !== 'bottomwear') refuse(`requires topwear mesh "${declaration.top}" and rigid bottomwear "${declaration.bottom}" with matching source provenance`);
  if (parts.alternates?.length || cfg.assemble.alternates?.length || top!.limb !== undefined || bottom!.limb !== undefined) refuse('the accepted construction requires one base drawing pair without alternate or limb-owned replacements');
  const source = buildWaistPairSource(...input);
  const paired = source.rig.skins.default[declaration.bottom]?.[declaration.bottom];
  if (paired === undefined || !('type' in paired) || waistBottomLayoutOf(paired) === undefined) refuse(`the declared pair "${declaration.top}"/"${declaration.bottom}" did not produce a shared two-bone distance field`);
  const binding = regionBone(cfg.regions[declaration.bottom]);
  const meshSpec = cfg.meshes[declaration.top];
  const named = meshSpec?.segments.map((segment) => typeof segment === 'string' ? segment : segment[0]);
  if (binding !== declaration.lower || named === undefined || named.length !== 2 || !named.includes(declaration.lower) || !named.includes(declaration.upper)) refuse(`requires exactly the declared upper/lower segment bones "${declaration.upper}"/"${declaration.lower}" and the bottom bound to lower`);
  const request: WaistPivotRequest = { ...declaration, topOrigin: [top!.x - PAD, top!.y - PAD], bottomOrigin: [bottom!.x - PAD, bottom!.y - PAD], canvas: parts.rig_size };
  return withWaistSharedCopy(withWaistPivot(source, request), request);
}

/** Imported tracks cannot silently change the accepted shared frame or its old-topology deforms. */
function refuseSharedWaistMotion(motion: MotionSpec, top: string, bone: string): void {
  const refuse = (code: string, detail: string): never => { throw new PartsError([{ code, object: 'shared waist copy', detail }]); };
  const record=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
  for(const [animation,entry]of Object.entries(motion.animations)){
    const value:unknown=entry;
    if(record(value)&&Array.isArray(value.deform))for(const track of value.deform){
    if(!record(track)||String(track.skin??'default')!=='default'||track.slot!==top||track.attachment!==top||!Array.isArray(track.keys))continue;
    for(const key of track.keys)if(record(key)&&(key.transform!==undefined||(key.vertices!==undefined&&key.vertices!==null&&(!Array.isArray(key.vertices)||key.vertices.some(v=>typeof v!=='number'||!Number.isFinite(v)||v!==0)))))refuse('RIG_WAIST_COPY_DEFORM',`animation "${animation}" top deform at ${String(key.t)} has no proved per-bone transfer into the new waist support; retain its original numeric field or supply a representable composition`);
    }
  }

  for (const [animation, entry] of Object.entries(motion.animations)) {
    const value: unknown = entry;
    if (record(value) && Array.isArray(value.tracks) && value.tracks.some((track) => record(track) && track.bone === bone)) refuse('RIG_WAIST_MOTION', `animation "${animation}" drives generated waist bone "${bone}"; original tracks must retain their authored targets`);
  }
}
