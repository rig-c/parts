/**
 * The motion gate of the automatic mesh mode (issue #126, item 3): a reduced
 * mesh is written only when it moves like the mesh it was reduced from, on the
 * rig's own idle, measured by rig-c's `compareMeshesInMotion`
 * (`@rig-c/core/meshcompare`, 2.29.x) and held to the bounds the author wrote in
 * `meshes.<part>.auto.motion` (`AutoMotionSpec`, `src/config.ts`).
 *
 * ## What is compared
 *
 * - **The reference** is the rig with the part's unreduced, gated source mesh
 *   — the alpha >= 1 contour mesh `autoSource` returns, with the triangles and
 *   UVs `reduceMesh` was handed and its source weights, bound exactly as the
 *   reduced mesh is ({@link AutoMotionCase.reference}). **The candidate** is the
 *   rig the stage writes, with the reduced mesh. The two are one `RigSpec` with
 *   that one attachment swapped and nothing else; rig-c's allowlist
 *   (`COMPARE_INPUTS_DIFFER`) refuses anything else, and its refusal is carried
 *   here by code.
 * - Both go through rig-c's `build` under the same gate — the candidate
 *   packed, as the stage writes it, the reference compiled without packing
 *   (issue #135: the comparison allowlists atlas layout, and nothing reads a
 *   reference's pages) — and the comparison reads each build's
 *   `skeleton.model.json` as text. The builds run in the rig stage
 *   (`src/build.ts`), the one place this package runs rigc; this module is
 *   handed the two texts and stays pure.
 *
 * ## The schedule ({@link idleSchedule})
 *
 * The idle exactly as `check` renders it (`rigc render --animation idle --fps
 * IDLE_FPS`): the animation `idle` at {@link IDLE_FPS} fps over its whole
 * duration, physics reset at time 0 and stepped by `1 / IDLE_FPS` — the
 * render's step (rig-c's `render_core`) — with `warmupSteps: 0`, the only
 * value rig-c accepts (P10). Two phases: `grid`, the frames the render
 * draws, and `irr`, each frame interval's `IRR_OFFSET` past them, which the
 * render never selects. **Nothing here chooses a candidate by motion** — the
 * candidate is the one `reduceMesh` returned on geometry alone (item 2) — so
 * `selection` is empty and every frame is held out from selection by
 * construction. The one place a candidate is chosen by motion is the
 * acceptance loop (`src/autoreplay.ts`), which runs only after this gate
 * refused the full result: it chooses on the `grid` frames and declares them
 * `selection` in its final comparison, so its irr frames are the held-out ones.
 *
 * ## Stimulus ({@link motionStimulus})
 *
 * A comparison over frames that do not deform the part reads 0 and would pass
 * over nothing. Every bone the part binds moving by one affine map (a key on
 * an ancestor they share, or on the one bone a single-bone part binds) carries
 * every sample of both meshes to the same point — a barycentric combination
 * commutes with an affine map — so it is not a stimulus. The part is
 * stimulated when the idle keys, with changing values, a bone that is (or is
 * an ancestor of) some of the bound bones but not all of them; otherwise it is
 * refused `AUTO_MESH_NO_STIMULUS` before anything is compiled. Constraints are
 * not read: a part only a constraint would move is refused, never passed —
 * unless its author declares the motion (below).
 *
 * ## A declared stimulus ({@link stimulusAnimations}, issue #196)
 *
 * A part only a physics constraint moves (a tie, a strand, a hem) has no idle
 * key that deforms it. Its author may declare `meshes.<part>.auto.stimulus`:
 * `{ chain, degrees }`, or a list of them. Each declaration is two poses —
 * every link of the chain rotated by +degrees, and by −degrees, about its own
 * joint (a rotate key of that value on the link, which Spine adds to the setup
 * rotation; the links inherit, so the chain curls) — written as two one-key
 * animations of duration 0 into the motion of the builds the comparison reads
 * (the reference's and a candidate's built from the written rig with them
 * added; never into the motion the stage writes), and walked at the explicit
 * time 0: right after the physics reset, so the pose is the declared bend
 * itself and no physics step has moved it. Those frames are appended to every
 * schedule the gate and its acceptance loop walk; where a schedule declares a
 * selection (the search's), they are selection — read to choose — and
 * otherwise held out as every frame is. The idle is walked as before, so where
 * idle keys also deform the part both are measured. A declared link counts as
 * a stimulus by the rule above exactly as a keyed bone does; nothing is
 * derived from the constraint.
 *
 * ## Acceptance ({@link motionVerdict})
 *
 * `motionRequired: true`. The part is kept only when the candidate's
 * `accepted` is true (its geometry section and its motion section both
 * `pass`). Otherwise `AUTO_MESH_MOTION` names every gated row that did not
 * pass with its value, bound and worst frame; a refusal by rig-c of the
 * comparison's input — `COMPARE_REFERENCE_FAILS` included — is
 * `AUTO_MESH_MOTION_INPUT` carrying its code.
 *
 * Pure: no clock, no randomness, nothing read or written.
 */

/** The `why` written into `invariants.deformMayFold` for a part whose `motion.deformMayFold` is true. */
export const DEFORM_MAY_FOLD_WHY = 'rig-parts: the author set meshes.<part>.auto.motion.deformMayFold, so the motion gate lists this slot\'s folds rather than refusing them';

export type { AutoMotionCase, AutoSearch, ReplayCandidate, StimulusPose } from './automotion-case.ts';
export { explicitFrameId, idleSchedule, MOTION_ANIMATION, withStimulus } from './automotion-schedule.ts';
export { noStimulusProblem, STIMULUS_NOTE, stimulusAnimationNames, stimulusAnimations, stimulusMotion } from './automotion-stimulus.ts';
export { motionStimulus, movingKeyedBones } from './automotion-keyed.ts';
export { CANDIDATE_ID, motionInput, prepareComparison, REFERENCE_ID, runComparison, runPreparedComparison } from './automotion-comparison.ts';
export { failingRows, localRow, motionClause, motionDeformation, motionDocument, motionRowText, motionVerdict, readingPlace, sourceSelfFailure, type MotionDeformation, type MotionResidual } from './automotion-report.ts';
