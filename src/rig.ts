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
import { type CharacterConfig, constraintForRig, contourRegionsOf, type ContourSpec, explicitSlotBones, explicitWeightRows, type MeshSpec, type Point, regionBone, ROOT_BONE, weightsABone } from './config.ts';
import { explicitAttachment } from './explicitmesh.ts';
import { foldName, type Problem, refuseIfAny, PartsError } from './errors.ts';
import { eyeLineDegrees } from './headframe.ts';
import { DEFORM_MAY_FOLD_WHY } from './automotion.ts';
import { type ContourChainRibs, contourMesh, type ContourRegion } from './contour.ts';
import { coalesceLimbSlots } from './limbslots.ts';
import { layoutAlias, placeLimbLayouts } from './limblayout.ts';
import { artCoverage, ART_ALPHA, latticeMesh, ONE_LOOP_PASSES } from './mesh.ts';
import { bindFaceSurfaceDeform, CONTROL_SUFFIX, controlledBones, idleMotion, type MotionSpec, moveKeysToControls } from './motion.ts';
import { FRONT_SUFFIX, PAINTING_RUN, type PartsFile, readFrom, tagOf } from './parts.ts';
import { waistPairs, waistBand, waistInfluences } from './waist.ts';
import { remapWaistDeforms, waistBottomMesh, waistBottomLayoutOf, type WaistPivotRequest } from './waistmesh.ts';
import { EYE_GROUP_TAGS } from './propose-measure.ts';
import { alphaAbove, pad, type Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { applyFaceSurfaceDeform, buildDepth25DTurn, FACE_RATED_BAND } from './turn.ts';
import type { CoupledTurnBandReport } from './turnband.ts';
import { turnContourBands } from './turnoverlap.ts';
import { PAD, type MeshAttachment, type RigSpec, type IdleKeys, DEFAULT_IDLE_KEYS, IDLE_DRIVES_MESHES_WHY, type AttachmentSetsFile, type RigOutput } from './rig-model.ts';
import { meshBoundBones, type MeshReport, fixedTriangleRow, rasterAlpha, influenceLattice } from './rig-mesh.ts';
import { HEAD_UP_BONE, EYE_BONES, type Bone, pt, setupFrames } from './rig-frames.ts';
import { spliceFrontSlots, expandAttachmentTracks } from './rig-sets.ts';
import { detachedRules, applyStops, turnSurfaceMeshes, turnNeighbourMeshes } from './rig-turn.ts';
import { checkDirectGeometry, checkIdleTargets } from './rig-direct.ts';
import { checkOwnRigFields } from './rig-own-fields.ts';
import { checkRigConstraints, checkRigDeclarations } from './rig-declarations.ts';
import { resolveRigInputs } from './rig-inputs.ts';
import { HEAD_TURN_ROLL_LIMIT } from './rig-turn-diagnostics.ts';
import { RIG_MOTION_REBIND } from './rig-replay.ts';
import { refuseSharedWaistMotion, withWaistPivot, withWaistSharedCopy } from './rig-waist.ts';
import { bindTurnControl } from './rig-turn-control.ts';
import { buildBaseAttachments } from './rig-base-attachments.ts';
import { buildAlternateAttachments } from './rig-alternate-attachments.ts';
import { bindDepthCarriers } from './rig-depth-carriers.ts';
import type { AutoMeshOps } from './rig-auto-attachment.ts';
import { refinementSteps, replayVerdict } from './autoreplay.ts';
import { autoReductionInput, autoSource, autoVerdict, AUTO_THRESHOLD, DEFORMATION_UNMEASURED, legacyArtCoverage, qualityDocument, type Reducer, residuals, runReduction, sourceWeights, stageBResult, worstRegion, worstResidual } from './automesh.ts';

export { PAD, type RigBone, type WeightEntry, type MeshAttachment, type RegionAttachment, type RigSpec, type DetachedRule, type TurnRow, IDLE_KEYS, type IdleKeys, DEFAULT_IDLE_KEYS, idleKeysOf, isIdleKeys, type RigCommand, IDLE_DRIVES_MESHES_WHY, SETS_SPEC, SETS_FILE, type AttachmentSetsFile, type RigOutput, STILL_SUFFIX } from './rig-model.ts';
export { writtenShares, nothingKeptProblem, latticeShares, roundShares, FORK_SMOOTH_PASSES, FORK_SMOOTH_SELF, FORK_SMOOTH_FLOOR, FORK_SMOOTH_MAX_INFLUENCES, smoothForkShares, meshBoundBones, type MeshReport, type InfluenceMeshReport, INFLUENCE_THRESHOLD, influenceReach, influenceFarthest, influenceReachHolds, influenceReachProblem, type LatticeMeshReport, type ContourMeshReport, type RibsRow, type StrayCleared, type AutoMeshReport, opaqueCount } from './rig-mesh.ts';
export { OFFSET_PLACES, FLAT_PLACES, FACE_BONES, type FaceAxis, type RigAxis, FACE_AXIS_NAME, HEAD_UP_BONE, FACE_TIPS_AXIS_NAME, tipRoundingBound, EYE_BONES } from './rig-frames.ts';
export { poseRigBonesForDrawn, deriveAlternateDrawn, blinkHoldProblems } from './rig-sets.ts';
export { detachedRules, turnNeighbourMeshes } from './rig-turn.ts';
export { rigJsonText, flattenRig } from './rig-flatten.ts';
export { ARM_SPLIT_MIGRATION, ARM_SPLIT_REMEDY } from './rig-inputs.ts';
export { rebindRigMotion } from './rig-replay.ts';
export { withWaistPivot, withWaistSharedCopy } from './rig-waist.ts';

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

const { turnRiderProblems, applyTurn } = bindTurnControl(tagOf, () => FRONT_SUFFIX);
export { applyTurn };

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
  checkDirectGeometry(cfg, parts);
  checkOwnRigFields(cfg);
  checkRigDeclarations(cfg, parts);
  const resolved = resolveRigInputs(cfg, parts, images, from => readFrom(from)?.run === PAINTING_RUN);
  cfg = resolved.cfg;
  const { table, meshSegments, stills } = resolved;
  const { B, chains } = table;
  checkRigConstraints(cfg, B);
  const configuredAlts = cfg.assemble.alternates ?? [];
  const [W, H] = parts.rig_size;
  const CX = W / 2;
  const problems: Problem[] = [];
  const fail = (code: string, object: string, detail: string): void => {
    problems.push({ code, object, detail });
  };
  const motion = idleMotion(cfg, chains);
  checkIdleTargets(motion);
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
  const frames = setupFrames(cfg, parts, table, controls, eyeLine);
  const { bones, faceAxis, line } = frames;
  const waistWeights = { waistBand, waistInfluences };
  const automaticMeshOps: AutoMeshOps = {
    autoReductionInput, autoSource, autoVerdict, legacyArtCoverage, qualityDocument, residuals, sourceWeights,
    stageBResult, worstRegion, worstResidual, AUTO_THRESHOLD, DEFORMATION_UNMEASURED, refinementSteps, replayVerdict,
  };
  const base = buildBaseAttachments(
    { cfg, parts, images, configuredAlts, resolved, frames, motion, CX, H, maxLoopPasses, problems, fail },
    { waistPairs, waistWeights, tagOf, contourRegionsOf, rigContour, weightsABone, reduce, auto: automaticMeshOps, regionBone, explicitAttachment },
  );
  const {
    slots, slotFamilies, skin, meshReport, contourRegionSummaries, contourBandVertices, outImages, depthReferences,
    loopPasses, autoMotion, waist, waistTargets, waistLayouts, waistRegions,
  } = base;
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
  const sets = buildAlternateAttachments(
    { cfg, parts, images, resolved, frames, CX, H, declaredFront, maxLoopPasses, problems, fail },
    base,
    { frontSuffix: FRONT_SUFFIX, rootBone: ROOT_BONE, regionBone, explicitSlotBones, explicitWeightRows, contourRegionsOf, weightsABone, waistWeights },
  );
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
  const generatedMeshBudget = bindDepthCarriers(cfg, parts, frames, finalSlots, skin, stills, fail, { rootBone: ROOT_BONE, regionBone });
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
