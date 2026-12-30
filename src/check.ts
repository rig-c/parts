import { bindReference } from './check-reference.ts';
import { bindSetup } from './check-setup.ts';
import { bindJudgements } from './check-judgements.ts';
import { bindTexture } from './check-texture.ts';
import { bindComposed } from './check-composed.ts';
import { bindRequirements } from './check-requirements.ts';
import { motionSeamProblems, type MotionSeamDeclaration } from './motionseams.ts';
import {
  type MotionRootSetupRow,
  type StressPlan,
  foldBonesTextWith,
  foldsLineWith,
  levelFeetWith,
  stressPlanWith,
  stressLineWith,
  motionSeamSelectionWith,
  chainsCarryingWith,
  weightStepTextWith,
  edgeBonesTextWith,
  readFigurePairOpeningsWithRenderer,
  SEAM_MEAN_BAR,
  SEAM_PX_BAR,
  SEAM_PX_LEVEL,
  SEAM_PX_LEVEL_HIGH,
  STILL_DURATION,
  GEOMETRY_FILE,
  isRecord,
  readJson,
  sidecarProblem,
  retainCheckRender,
  readFrameSet,
  rigToFrameMap,
  seamFigures,
  round3,
  round6,
  seamRigPxText,
  seamFails,
  FOLD_LINE,
  LEVEL_LINE,
  LIMB_LINE,
  SWEEP_LINE,
  STRESS_LINE,
  MOTION_SEAM_LINE,
  FOLD_RENDER_MAX,
  FOLD_SCRATCH,
  type FoldsLine,
  type FoldingMesh,
  readFoldSets,
  type LevelFoot,
  type LevelLine,
  levelLine,
  STRESS_TAGS,
  STRESS_SCRATCH,
  readStressSets,
  stressAnimations,
  type LimbLine,
  limbLine,
  SWEEP_SCRATCH,
  type SweepJoint,
  sweepJoints,
  sweepAngles,
  sweepAnimationName,
  sweepUnderlay,
  sweepUnread,
  sweepAxis,
  contourStep,
  sweepCopy,
  type SweepLine,
  sweepLine,
  MOTION_SEAM_SCRATCH,
  MOTION_SEAM_DIR,
  type MotionSeamPair,
  type MotionSeamSelection,
  type MotionSeamLine,
  type MotionBackgroundRow,
  MOTION_CELLS_FILE,
  type MotionCellSidecar,
  readMotionSeamBackground,
  motionSeamRequired,
  publishMotionSeamCells,
  motionRootDrawOrderReader,
  type MotionSeamWorldRow,
  motionSeamWorlds,
  readMotionSeamWorldRows,
  publishMotionSeamWorlds,
  readMotionSeams,
  readMotionRootSetup,
  motionSeamLine,
  enrichMotionSeamPoses,
  type FigureOpeningReading,
  inputFileRecord,
  skip,
  boundBones,
  boneTrackOf,
  sameViewport,
  geometryProblem,
  readGeometry,
  attachmentPoses,
} from './check-motion.ts';
export {
  SEAM_MEAN_BAR,
  SEAM_PX_BAR,
  SEAM_PX_LEVEL,
  SEAM_PX_LEVEL_HIGH,
  GEOMETRY_FILE,
  GEOMETRY_SPEC,
  retainCheckRender,
  readFrameSet,
  rigToFrameMap,
  seamFigures,
  seamRigPx,
  seamRigPxText,
  FOLD_LINE,
  LEVEL_LINE,
  LIMB_LINE,
  SWEEP_LINE,
  LEVEL_BAR_DEGREES,
  LEVEL_BAR_SOURCE,
  STRESS_LINE,
  MOTION_SEAM_LINE,
  FOLD_RENDER_MAX,
  type FoldSide,
  type FoldRow,
  type FoldsLine,
  type FoldingMesh,
  readFoldSets,
  meshPhysicsConstraints,
  FOLD_GROUPS_SHOWN,
  FOLD_TRIANGLES_SHOWN,
  type LevelFoot,
  type LevelWorst,
  type LevelRow,
  type LevelLine,
  drawingTurn,
  boneTurn,
  type LevelReading,
  levelLine,
  STRESS_TURNS,
  STRESS_TAGS,
  STRESS_RIGID,
  STRESS_PLACES,
  stressAnimationName,
  readStressSets,
  type StressPart,
  type StressPlan,
  stressAnimations,
  type LimbRow,
  type LimbLine,
  limbLine,
  type SweepJoint,
  sweepJoints,
  sweepAngles,
  sweepAnimationName,
  underlaySlotName,
  sweepUnderlay,
  sweepUnread,
  sweepAxis,
  STEP_REACH_RADII,
  contourStep,
  sweepCopy,
  type SweepPose,
  type SweepRow,
  type SweepLine,
  sweepLine,
  SEAM_READING_FILE,
  SEAM_READING_SPEC,
  MOTION_SEAM_FLOOR,
  type MotionSeamPair,
  type MotionRootSetupRow,
  type MotionUnmeasuredRoot,
  type MotionSeamSelection,
  type MotionSeamRow,
  type MotionSeamLine,
  MOTION_SEAM_REQUIRED_CODE,
  type MotionSeamClass,
  type MotionBackgroundRow,
  type MotionOpenCell,
  type MotionOpenFrame,
  type MotionCellFrame,
  MOTION_CELLS_FILE,
  type MotionCellSidecar,
  type MotionSeamRequired,
  motionSeamClass,
  readMotionSeamBackground,
  motionSeamRequired,
  readMotionSeamCellSidecar,
  publishMotionSeamCells,
  motionSeamRequiredLine,
  openingOverFloor,
  frameRuns,
  type MotionSeamPlant,
  type MotionSeamHit,
  type MotionRootCells,
  type RootDrawOrderReader,
  motionRootDrawOrderReader,
  type MotionSeamWorldKind,
  type MotionSeamWorldRow,
  type MotionSeamWorld,
  type MotionSeamWorlds,
  motionSeamWorlds,
  readMotionSeamWorldRows,
  publishMotionSeamWorlds,
  readMotionSeams,
  readMotionRootSetup,
  motionSeamFinding,
  motionSeamLine,
  enrichMotionSeamPoses,
  motionJointContactLines,
  motionSeamWarnText,
  type FigureOpeningHit,
  type FigureOpeningReading,
  figureOpeningWarnText,
  figureOpeningLines,
  inputFileRecord,
  boneTrackOf,
  readGeometry,
  attachmentPoses,
  streamMotionSeamCellSidecar,
  hashMotionSeamCellSidecar,
  writeMotionSeamCellSidecar,
} from './check-motion.ts';
import { refuseStaleAssembly, type AssemblyRules } from './assembly-reading.ts';
import { checkRow, checkSlotParts, serializeCheckRows } from './checkrow.ts';
import { readSetupFigureMask } from './setupfiguremask.ts';
import { readSetupBackdrop } from './setupbackdrop.ts';
import { COINCIDE_LINE, SETUP_SEAM_TRANSMISSION_LINE, type SetupSeamTransmissionReport, type SupportReport } from './coincide.ts';
import { observeSetupSeamTransmission, observeSupport } from './coincideio.ts';
import {
  SETUP_PAINTING_LINE, SETUP_PAINTING_UNCOVERED_WARNING, UNDECLARED_SETUP_PAINTING_REASON, setupPaintingBounds,
  setupPaintingWarningCount, type SetupPainting, type SetupPaintingLine, type SetupPaintingObservation,
} from './setuppainting.ts';
import { readMaterialSources } from './cutmaterialio.ts';
import { CUT_MATERIAL_LINE, checkJointMaterial, type MaterialLine } from './cutmaterial.ts';
import { ART_JOINT_LINE, artJointLine, type ArtJointLine } from './artjoints.ts';
import {
  BOUNDARY_COLOUR_LINE,
  BOUNDARY_COLOUR_UNMEASURED_CODE,
  BOUNDARY_COLOUR_UNMEASURED_SUFFIX,
  measureBoundaryColour,
  type BoundaryColourMeasured,
} from './boundarycolour.ts';
import { BEHIND_SEAM_LINE, behindTurnAnimations, measureBehindSeams, type BehindSeamsMeasured } from './behindseams.ts';
import { hasSourceStateMaps, measureSourceExposure, readSourceStateMaps, SOURCE_EXPOSURE_LINE, type SourceExposureMeasured } from './sourceexposure.ts';

import { PHYSICS_CONTRIBUTES_LINE, measurePhysicsContribution, physicsLine, type PhysicsContributionLine } from './physicscontrib.ts';

/**
 * The check stage: build a rig through rig-c, gate it under both
 * profiles, render its idle, and measure the two things the gate cannot see —
 * whether the setup pose IS the flat stack of parts (the seam), and whether the
 * idle ends where it began (the loop).
 *
 * ⭐ **This is the one stage that drives a subprocess, and it does not own the
 * spawn.** Every rigc step — build, validate, render — is rig-c's own CLI,
 * never a re-implementation of it, because rigc's gate is the only oracle
 * behind a skeleton (CLAUDE.md, "rig-c's gate is not optional here
 * either"): the spine-core round trip where the runtime resolves beside rigc,
 * rigc's own validator where it does not, and `check.json`'s `rigc_entry` says
 * which ({@link readRigcEntry}). But `src/` is held to no child
 * processes (`TY06`, with `src/comfy/` its one named exception), so the process
 * is injected: `runCheck` takes a {@link RigcRunner}, `cli.ts` hands it one
 * that spawns the binary {@link findRigc} located, and the selftest hands it
 * the same. What this module does with the file system is read inputs and write
 * the outputs listed below; it never reads the clock or the network.
 *
 * Input — a rig directory holding what the rig stage writes:
 * `rig.json`, `motion.json` (with an `idle` animation), `parts.json`, and
 * `parts/<name>.png` for every part (the last two may sit in a directory of
 * their own, `partsHome`). It is a rig SPEC, which `rigc build` compiles, not
 * a compiled skeleton. Since issue #77 the `idle` and `parts.json` may be
 * missing — a rig merged from several rig-parts outputs has neither — and
 * every line that reads the missing one says SKIP with the reason; the
 * painting (`--source`) adds {@link SOURCE_LINE}. The inputs are read only;
 * everything is written under the output directory (the idle's outputs only
 * when there is an idle):
 *
 * | output | what |
 * | --- | --- |
 * | `build/`, `build-report.json` | `rigc build --profile rig-play --pack --page-edges free --pack-shape polygon` (or `pot`, `rect`, when the caller names them; {@link PAGE_EDGES}, {@link PACK_SHAPES}) — the packed atlas is the final artifact, and `build-report.json` beside `build/` holds rigc's own `build-report/1` (`--report`) for that primary packed compile on a failing compile as on a green one (issue #1394) |
 * | `gate_spine-html.txt` | that build's gate lines, verbatim — the one gate: rigc's `build` runs it once over the compile and once over the packed pages on disk, and `rig-play` holds every rule `spine` measures (selftest `CH09`) |
 * | `idle_frames/` | `rigc render --animation idle --fps 12 --max 640 --geometry`: `frames.json` + `idle/f*.png` + `idle/geometry.json` (each mesh's skinned vertices, which `TEXTURE_STRETCH` reads, every attachment's posed triangles, which `TIP_OVER_ROOT` and both halves of `STILL_REGIONS_DARK` read since issues #118 and #123, and every bone's world transform, which the face half reads its head bone from) |
 * | `contact.png` | rigc's own contact sheet of that render, copied out |
 * | `motion_heat.png` | frame 0 in grey with each pixel's largest change across the idle in red |
 * | `extremes/<segment>/extremes.png`, `extremes.json` | core min/max/diff observations at 12 fps, scale 1; static geometry writes a named SKIP and JSON only; `--no-extremes` removes stale diagnostics and runs no extra render |
 * | `check.json` | the figures below and `PASS` |
 * | `requirements/` | under `--requirements` only (issue #93): `as-declared/<animation-segment>/`, and per follow `released/<name-segment>/` and `full/<name-segment>/` — rigc renders with `--geometry` ({@link measureRequirements}) |
 *
 * The acceptance bars are the reference implementation's (`check_rig.py`):
 * both gate summaries `0 failed`; seam mean |d| <= 1.0 of 255 and at most 50
 * pixels differing by more than 40; loop max |d| == 0.
 *
 * Beside them, six judgement lines (issue #11, and #31 for the sixth) measure
 * what used to be left to an eye — `BREATH_VISIBLE`, `BLINK_NO_HOLE`,
 * `CHAIN_LAG`, `TIP_OVER_ROOT`, `STILL_REGIONS_DARK`, `TEXTURE_STRETCH` — from
 * rigc renders of the idle (the whole rig, or a part alone through `--slot`),
 * from the setup still with the blink held shut, from `motion.json` read as
 * sines, or from the skinned mesh vertices the idle render's `--geometry`
 * writes beside its frames (rig-c {@link RIGC_GEOMETRY_VERSION} or later,
 * which `check` asks `rigc --version` for before it builds anything). Each reports SKIP,
 * with the reason, when the rig has nothing for it to read. The instruments
 * are `src/instruments.ts`; the bars are below and in AUTHORING §7. After
 * them, one REPORTED line with no bar, `RECOMPOSITE_HOLES` (issue #25): the
 * uncovered holes `assemble` recorded in `parts.json`'s `recomposite` block,
 * copied into `check.json` because the seam cannot see them — it compares the
 * setup pose with the flat stack of parts, and a pixel no part holds is
 * missing from both. When `motion.json` holds an animation, one more bar,
 * `ANIMATIONS_DO_NOT_FOLD` (issues #320, #333): rigc's own `render --folds`
 * over every animation, the idle included, posed with physics stepping and
 * again with the physics constraints left out (issue #363; {@link FOLD_LINE}). Beside it, where a `footwear` part rides a bone that
 * hangs from another, `FEET_STAY_LEVEL` (issue #348): the same render, with
 * `--geometry`, read for how far each such part's drawing turns while a bone
 * above it is turned ({@link LEVEL_LINE}). The part-alone renders, the shut-eye still, the keyed
 * build and the fold render are scratch (`_isolated/`, `_still/`, `_loop/`,
 * `_folds/`), removed before the stage returns.
 *
 * Where this port deliberately differs from the reference, each written where
 * it applies below: a gate summary is read with a pattern rather than the
 * substring `"0 failed"` (which `"10 failed"` contains); a gate with no summary
 * line is not green (Python's `all()` of nothing is `True`); the seam render's
 * `--max` is the rig canvas's longest side rather than the literal 1216 (which
 * was that for every rig it ever saw); the grey is read from rigc's
 * `frames.json` rather than typed; the crop-to-world map comes from the rig's
 * own stage box through `src/coords.ts` rather than an open-coded `-W/2`; and
 * the last idle frame is refused unless it sits at t = duration (within
 * `TIME_SLACK`, issue #244).
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { argvPathFromOut, diagnosticSegment, diagnosticSiblings } from './outputpaths.ts';
import { basename, delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { measureRecomposite, type RecompositeFigures, recompositeRecord, scenePhrase, sourceInRig, figureSilhouette } from './assemble.ts';

import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { IDLE_FPS, TIME_SLACK } from './motion.ts';
import {
  blinkFigures, type GeometryPose, type MeshRest, blinkTracks, boxLabel, crossingOf, chainFigures, EYE_TAGS,
  eyeBones, FACE_FEATURE_TAGS, FACE_TAGS, FEET_TAGS, breathHeat, frameBox, heatField, partsTagged, regionHeat,
  partWorldBox, setupToFrame, stillReading, stillTolerance, stretchFigures, stretchSeverity, sweptBox, SWING_TAGS,
  topmostIndex, TORSO_TAGS, halfTravels, tipRootBands, chainToward, type Toward,
} from './instruments.ts';
import { type AlternatePartsRecord, FRONT_SUFFIX, partImageReference, type PartRecord, type PartsFile, readParts } from './parts.ts';
import { writtenShares, ARM_SPLIT_MIGRATION, poseRigBonesForDrawn, SETS_FILE } from './rig.ts';
import { contourRegionsOf, ROOT_BONE, loadConfigWithBytes } from './config.ts';

import {
  type MayFold, requirementAnimations, aimLine, contactLine, declareConsumerDriven, followLine, forceMix,
  mutedLine, mutedOnly, placeTargets, rangeLine, readRequirements, type RequirementLine, type RequirementsFile,
  type VisibleSwayRequest, requirementProblem, type RequirementsSummary, requirementsSummary, resolveRequirements,
  rigFacts, placedArt, seamOverMotionRequired, type PosedAttachment, resolveSeams, seamLine, type SeamPair,
  stretchRequirementLine,
} from './requirements.ts';

import { ENVIRONMENT_SPEC, environmentResponse } from '@rig-c/core/environment';

import { readPng, writePng } from './raster/png.ts';
import { type Mask, type Raster } from './raster/types.ts';

import { type ScaleTranslate } from './raster/warp.ts';

import {
  IDLE_MAX_PX,
  STILL_FPS,
  type LoopSeamRequest,
  COMPOSE_PREVIEW_LOOP_SEAM_DETAIL,
  LOOP_SEAM_SPEC,
  LOOP_SEAM_BAR_UNMET,
  type LoopSeamReport,
  type StageBox,
  PARTS_HOME_SENTENCE,
  SOURCE_SENTENCE,
  type SourceInput,
  type CheckInputs,
  type FullInputs,
  sourceSizeProblem,
  resolveStandaloneComposedCharacter,
  type Viewport,
  type FrameSet,
  readLoopSeam,
  type LoopPhysics,
  withoutSliders,
  withoutPhysics,
  loopPhysicsLine,
} from './check-inputs.ts';
export {
  IDLE_MAX_PX,
  type LoopSeamRequest,
  COMPOSE_PREVIEW_LOOP_SEAM_DETAIL,
  LOOP_SEAM_BAR_UNMET,
  type LoopSeamReport,
  type StageBox,
  PARTS_HOME_SENTENCE,
  NO_PARTS_SENTENCE,
  SOURCE_SENTENCE,
  type SourceInput,
  type CheckInputs,
  type FullInputs,
  sourceSizeProblem,
  type Viewport,
  type FrameSet,
  CORE_A09_FRAME,
  float32Step,
  type LoopPhysics,
  withoutPhysics,
  loopPhysicsLine,
} from './check-inputs.ts';
import {
  BLINK_ANIMATION,
  type ReadingSkip,
  tagWords,
  quoteParts,
  BREATH_ANIMATION,
  BREATH_SCRATCH,
  breathTracks,
  heldTrack,
  isBreathTrack,
  type BreathPair,
  NO_TIP_EXCEPTIONS,
  type VisibleSwayReading,
  requireVisibleSwayThreshold,
  type SetupBone,
  type HeadBone,
  type ChainRests,
  NO_CHAIN_RESTS,
} from './check-idle.ts';
export {
  BREATH_TORSO_MEAN_FLOOR,
  BREATH_FEET_MAX_CEILING,
  BLINK_HOLE_BAR,
  BLINK_PATCH_LEVEL,
  CHAIN_LAG_MIN_STEP,
  TIP_RATIO_FLOOR,
  TIP_TRAVEL_FLOOR,
  TIP_REST_RATIO_CEILING,
  BLINK_ANIMATION,
  BREATH_ANIMATION,
  breathTracks,
  type BreathPair,
  type BreathPairRender,
  breathPairProblem,
  type TipUnmeasuredReason,
  type TipExceptions,
  TIP_INSTRUMENT,
  carrierFrame,
  carrierExcitation,
  type VisibleSwayReading,
  visibleSwayCentroidDelta,
  finishVisibleSway,
  requireVisibleSwayThreshold,
  requireVisibleSwayModel,
  type SetupBone,
  type HeadBone,
  readBoneTrack,
  STILL_INSTRUMENT,
  chainLagWindows,
  chainStepDetail,
  type ChainRests,
} from './check-idle.ts';
import {
  type IdleGeometry,
  type WeightStepContext,
  SLIDER_STRETCH_RULE,
  type SliderStretchBinding,
  type SliderStretchProvider,
  type SliderStretchBlock,
  sliderStretchBindings,
} from './check-stretch.ts';
export {
  TEXTURE_STRETCH_CEILING,
  type IdleGeometry,
  type WeightStepContext,
  type SliderStretchBinding,
  type SliderStretchProvider,
  type SliderStretchPeak,
  type SliderStretchPassingDial,
  type SliderStretchRow,
  type SliderStretchBlock,
  sliderStretchBindings,
  sliderStretchLine,
} from './check-stretch.ts';
import {
  type PageEdges,
  type PackShape,
  parsePageSize,
  type PackMode,
  DEFAULT_PACK_MODE,
  packedBuildArgs,
  packedBuildLabel,
  type RigcRunner,
  rigcRanClause,
  type RigcEntryRecord,
  readRigcEntry,
  buildGateLines,
  gateGreen,
  type PackLine,
  parsePackLines,
  packEdgeProblems,
  opaqueShare,
  rigcFailed,
  requireRigcVersion,
} from './check-gate.ts';
export {
  RIGC_GEOMETRY_VERSION,
  SPINEBOY_YARDSTICK,
  PAGE_EDGES,
  type PageEdges,
  DEFAULT_PAGE_EDGES,
  PACK_SHAPES,
  type PackShape,
  DEFAULT_PACK_SHAPE,
  PACK_PAGE_SIZE,
  parsePageSize,
  type PackMode,
  DEFAULT_PACK_MODE,
  GATE_PROFILE,
  packedBuildArgs,
  packedBuildLabel,
  type RigcCall,
  type RigcRunner,
  type RigcSpawn,
  rigcIdentity,
  rigcRanClause,
  rigcRunnerAt,
  causeLines,
  RIGC_ENTRIES,
  type RigcEntry,
  RIGC_ENTRY_VERSION,
  type RigcEntryRecord,
  readRigcEntry,
  buildGateLines,
  measuredRules,
  gateGreen,
  type PackLine,
  parsePackLines,
  packEdgeProblems,
  opaqueShare,
  rigcFailed,
  parseRigcVersion,
  requireRigcVersion,
} from './check-gate.ts';
import {
  type ComposedCharacterInput,
  type ResolvedComposedCharacter,
  type ComposedCharacterCheckFigures,
  type ComposedCharacterReport,
  mergeComposedBarOutcomes,
} from './check-character.ts';
export {
  type ComposedCharacterForwardedExceptions,
  type ComposedCharacterInput,
  type ResolvedComposedCharacter,
  COMPOSED_CHARACTER_BAR_IDS,
  type ComposedCharacterBarId,
  type ComposedCharacterBarOutcomes,
  type ComposedCharacterCheckFigures,
  type ComposedCharacterReport,
} from './check-character.ts';
import {
  maxRgbDiff,
  type SeamFigures,
  type ReferencePlacement,
  resolvePlacedAlpha,
  seamImageSource,
  type SeamEffects,
  SEAM_EFFECT_REASONS,
  seamEffectSelection,
  type SeamStateBounds,
  type OfficialRenderer,
  seamUnionViewport,
  seamCanonicalViewport,
  SeamStacks,
  type SeamScope,
  canonicalDenominator,
  seamReading,
  STILL_DIR,
  SEAM_DIR,
  SEAM_NO_ART,
  type SeamPairRow,
  createSeamPopulation,
  seamPicture,
  seamPairText,
  SOURCE_LINE,
  BLACK_RIG,
  blackRig,
} from './check-pixels.ts';
export {
  maxRgbDiff,
  type SeamFigures,
  splitPartIslands,
  type ReferencePlacement,
  resolvePlacedAlpha,
  placedRigToFrameMap,
  frameToRigMap,
  placedFrameToRigMap,
  type SeamSupportUnavailable,
  seamDrawingSignature,
  seamSourceAttachment,
  type SeamSupport,
  type SeamEffects,
  seamEffectSelection,
  type SeamStateBounds,
  seamUnionViewport,
  seamCanonicalViewport,
  type SeamReading,
  type SeamScope,
  STILL_DIR,
  SEAM_DIR,
  SEAM_NO_ART,
  type SeamPairRow,
  type PlacedAlpha,
  type SeamPopulationCounts,
  type SeamPopulation,
  createSeamPopulation,
  seamPairRows,
  SEAM_MARK,
  SEAM_BOX,
  seamPicture,
  seamPairText,
  SOURCE_LINE,
  SETUP_POSE_COVER,
  blackRig,
} from './check-pixels.ts';
import {
  CLOTH_LINE, type ClothRow, type ClothLine, clothChains, clothRow, clothLine, type CheckEnvironment,
  environmentRefused, readCheckEnvironment, WIND_BAND_LINE, WIND_BAND_SCRATCH, type WindBandLine, readWindBand,
  resolveWindBand, measureWindBand,
} from './check-wind.ts';
export {
  CLOTH_LINE,
  CLOTH_SETTLE_FLOOR,
  CLOTH_FLOOR_TEXT,
  CLOTH_LEVERS_TEXT,
  type ClothRow,
  type ClothLine,
  clothChains,
  clothRow,
  clothLine,
  clothWarnText,
  ENVIRONMENT_RULE,
  type CheckEnvironment,
  readCheckEnvironment,
  environmentLine,
  WIND_BAND_SPEC,
  WIND_BAND_RULE,
  WIND_BAND_LINE,
  WIND_BAND_MAX_STEPS,
  type WindBandSpec,
  type WindBandBreak,
  type WindBandStepReading,
  type WindBandPairRow,
  type WindBandLine,
  type WindBandPlant,
  readWindBand,
  resolveWindBand,
  measureWindBand,
  windBandLines,
} from './check-wind.ts';

/** Loop: frame 0 vs the frame at t = duration, largest |d|, exactly this. */
export const LOOP_MAX_BAR = 0;

/** The idle render the reference makes, and the one issue #1's loop is encoded from. Defined beside the blink it has to see (`src/motion.ts`). */
export { IDLE_FPS };

/** Executable names, in selection order. Bun's rigc.bunx is a companion, never a command. */
function rigcPaths(directory: string, platform: 'win32' | 'posix'): string[] {
  return (platform === 'win32' ? ['rigc', 'rigc.exe'] : ['rigc']).map(name => join(directory, name));
}

/**
 * This package's own rigc under root/node_modules/.bin and nowhere else: no ancestor or PATH.
 * Windows Bun supplies rigc.exe and rigc.bunx; the executable keeps its own launcher's runtime gates.
 * The optional platform argument lets the same discovery controls plant both install shapes.
 */
export function packageRigc(root: string, platform: 'win32' | 'posix' = sep === '\\' ? 'win32' : 'posix'): string {
  const paths = rigcPaths(join(resolve(root), 'node_modules', '.bin'), platform);
  const bin = paths.find(path => existsSync(path));
  if (bin !== undefined) return bin;
  refuseIfAny([
    {
      code: 'CHECK_RIGC_PACKAGE',
      object: paths[0],
      detail: platform === 'win32'
        ? "none of " + paths.join(", ") + " exists; rigc.bunx alone is not executable; this package's own rigc is required here and no ancestor or PATH is searched (bun install puts it there)"
        : `does not exist; this package's own rigc is required here and no other is looked for — not in a directory above ${resolve(root)}, not on PATH (\`bun install\` puts it there)`,
    },
  ]);
  return '';
}

/**
 * Find rigc beside from or its ancestors, then on PATH. Windows also looks for rigc.exe;
 * selecting it does not replace it with a compiler entry or another package's launcher.
 */
export function findRigc(from: string, pathVar: string, platform: 'win32' | 'posix' = sep === '\\' ? 'win32' : 'posix'): string {
  const looked: string[] = [];
  let directories = 0;
  let dir = resolve(from);
  for (;;) {
    directories++;
    for (const bin of rigcPaths(join(dir, 'node_modules', '.bin'), platform)) {
      looked.push(bin);
      if (existsSync(bin)) return bin;
    }
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  const onPath: string[] = [];
  for (const p of pathVar.split(delimiter).filter(s => s !== '')) {
    for (const bin of rigcPaths(p, platform)) {
      onPath.push(bin);
      if (existsSync(bin)) return bin;
    }
  }
  refuseIfAny([
    {
      code: 'CHECK_RIGC_PRESENT',
      object: 'the rig-c CLI `rigc`',
      detail: platform === 'win32'
        ? 'found at none of ' + looked.join(', ') + ' nor PATH candidates [' + onPath.join(', ') + ']; executable shapes rigc, rigc.exe were looked for; rigc.bunx alone is not executable; bun install supplies this dependency'
        : `found at none of ${directories} node_modules/.bin/rigc path(s) from ${resolve(from)} up (nearest ${looked[0]}) nor on PATH; @rig-c/core is this package's dependency — \`bun install\` puts it at node_modules/.bin/rigc`,
    },
  ]);
  return '';
}

/**
 * Read and cross-check the rig directory. Every problem is collected before
 * one refusal. `partsHome` is the directory holding `parts.json` and `parts/`
 * when they do not sit beside `rig.json` — `build` keeps the parts at the top
 * of its output and the rig under `rig/`; absent, it is the rig directory, and
 * there (issue #77) a `parts.json` may be missing: the rig is then measured
 * without parts ({@link NO_PARTS_SENTENCE}). A named `partsHome` with no
 * `parts.json` is refused, as is a missing one whose directory's parent holds
 * `parts.json` — build's layout, where the miss is `--parts` left off. An
 * `idle` may be missing too; an `idle` that is there must have a positive
 * duration. `sourcePath` is `--source`, read and held to the stage here, so a
 * painting that is not this rig's is refused before anything is built.
 */
function validatePartsHomePngs(home: string, parts: PartsFile, problems: Problem[], prefixLabel = ''): void {
  const who = (label: string): string => prefixLabel === '' ? label : `${prefixLabel} ${label}`;
  for (const p of parts.parts) {
    const png = join(home, partImageReference(p).path);
    if (!existsSync(png)) {
      problems.push({ code: 'CHECK_PART_PNG_PRESENT', object: who(`part "${p.name}"`), detail: `${png} does not exist; parts.json lists it` });
      continue;
    }
    const im = readPng(png);
    if (im.width !== p.w || im.height !== p.h) {
      problems.push({ code: 'CHECK_PART_PNG_MATCHES_BOX', object: who(`part "${p.name}"`), detail: `${png} is ${im.width}x${im.height}; parts.json's box is ${p.w}x${p.h}` });
    }
  }
  for (const alt of parts.alternates ?? []) {
    for (const r of alt.records) {
      const png = join(home, partImageReference(r, alt.name).path);
      if (!existsSync(png)) {
        problems.push({ code: 'CHECK_PART_PNG_PRESENT', object: who(`set "${alt.name}" part "${r.name}"`), detail: `${png} does not exist; parts.json lists it` });
        continue;
      }
      const im = readPng(png);
      if (im.width !== r.w || im.height !== r.h) {
        problems.push({ code: 'CHECK_PART_PNG_MATCHES_BOX', object: who(`set "${alt.name}" part "${r.name}"`), detail: `${png} is ${im.width}x${im.height}; parts.json's box is ${r.w}x${r.h}` });
      }
    }
  }
}

export function readCheckInputs(
  rigDir: string,
  partsHome?: string,
  sourcePath?: string,
  set?: string,
  allSets = false,
  characters?: readonly ComposedCharacterInput[],
): CheckInputs {
  const dir = resolve(rigDir);
  const hasComposedList = characters !== undefined && characters.length > 0;
  const named = !hasComposedList && partsHome !== undefined;
  const home = resolve(partsHome ?? rigDir);
  const problems: Problem[] = [];
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    refuseIfAny([{ code: 'CHECK_INPUT_PRESENT', object: dir, detail: 'is not a directory; --rig names the directory holding rig.json and motion.json (and parts.json and parts/, or --parts names where they are)' }]);
  }
  const rigPath = join(dir, 'rig.json');
  const motionPath = join(dir, 'motion.json');
  const partsPath = join(home, 'parts.json');
  const partsDir = join(home, 'parts');
  if (!hasComposedList && home !== dir && (!existsSync(home) || !statSync(home).isDirectory())) {
    refuseIfAny([{ code: 'CHECK_INPUT_PRESENT', object: home, detail: `is not a directory; ${PARTS_HOME_SENTENCE}` }]);
  }
  const rig = readJson(rigPath, problems);
  const motion = readJson(motionPath, problems);
  let parts: PartsFile | null = null;
  let noParts: string | null = null;
  if (!hasComposedList) {
    if (!existsSync(partsPath)) {
      // The usual miss is passing parts/ itself, or leaving --parts off after build; the parent is then named.
      const parent = dirname(home);
      const parentHolds = existsSync(join(parent, 'parts.json'));
      if (named || parentHolds) {
        const hint = parentHolds ? ` — ${parent} holds parts.json, so --parts ${parent} is the directory meant` : '';
        problems.push({
          code: 'CHECK_INPUT_PRESENT',
          object: partsPath,
          detail: `no such file; ${PARTS_HOME_SENTENCE} (the seam check composites the parts parts.json lists)${hint}`,
        });
      } else noParts = 'no parts.json: parts.json does not exist and no --parts was named, so there are no parts to composite and no See-through tags to choose regions by';
    } else {
      try {
        parts = readParts(partsPath);
      } catch (err) {
        if (err instanceof PartsError) problems.push(...err.problems);
        else throw err;
      }
    }
    if (parts !== null) validatePartsHomePngs(home, parts, problems);
  }
  if (!hasComposedList && (set !== undefined || allSets)) {
    if (parts === null) {
      problems.push({
        code: 'CHECK_INPUT_PRESENT',
        object: set !== undefined ? `--set ${set}` : '--all-sets',
        detail: `${partsPath} was not read; alternate sets are read from parts.json's "alternates"`,
      });
    } else {
      const alts = parts.alternates ?? [];
      if (set !== undefined && !alts.some((a) => a.name === set)) {
        problems.push({
          code: 'CHECK_INPUT_PRESENT',
          object: `--set ${set}`,
          detail: `${partsPath} has no alternate set "${set}" in "alternates" (${alts.length === 0 ? 'none declared' : alts.map((a) => `"${a.name}"`).join(', ')})`,
        });
      } else if (allSets && alts.length === 0) {
        problems.push({
          code: 'CHECK_INPUT_PRESENT',
          object: '--all-sets',
          detail: `${partsPath} declares no alternate sets in "alternates"`,
        });
      }
    }
  }
  let stage: StageBox | null = null;
  let rootBone: string | null = null;
  let standaloneComposed: { id: string; offset: [number, number]; scale: number } | null = null;
  const slots = new Set((rig !== null && Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).map((s) => String(s.name)));
  if (rig !== null) {
    const s = rig.skeleton;
    const nums = isRecord(s) && ['x', 'y', 'width', 'height'].every((k) => typeof s[k] === 'number' && Number.isFinite(s[k]));
    if (!nums) {
      problems.push({ code: 'CHECK_RIG_STAGE_PRESENT', object: `${rigPath} field "skeleton"`, detail: `is ${JSON.stringify(s)}; the stage box { x, y, width, height } is required — it is where parts.json's crop pixels sit in Spine's world` });
    } else {
      stage = { x: s.x as number, y: s.y as number, width: s.width as number, height: s.height as number };
    }
    if (!hasComposedList && parts !== null) {
      const problemsBefore = problems.length;
      standaloneComposed = resolveStandaloneComposedCharacter(dir, home, slots, stage, parts, problems);
      if (standaloneComposed === null && problems.length === problemsBefore) {
        if (stage !== null && (stage.width !== parts.rig_size[0] || stage.height !== parts.rig_size[1])) {
          problems.push({
            code: 'CHECK_RIG_STAGE_IS_THE_CANVAS',
            object: `${rigPath} field "skeleton"`,
            detail: `is ${stage.width}x${stage.height}; parts.json's rig_size is ${parts.rig_size[0]}x${parts.rig_size[1]}, and the seam compares the two pixel for pixel`,
          });
        }
        for (const p of parts.parts) {
          if (!slots.has(p.name)) {
            problems.push({
              code: 'CHECK_PART_SLOT_PRESENT',
              object: `part "${p.name}"`,
              detail: `${rigPath} has no slot named "${p.name}"; the rig stage draws every part by the slot of its own name, and the judgement lines render a part alone by that slot`,
            });
          }
        }
      }
    }
    const bones = rig.bones;
    const first: unknown = Array.isArray(bones) ? bones[0] : undefined;
    if (isRecord(first) && typeof first.name === 'string') rootBone = first.name;
    else problems.push({ code: 'CHECK_RIG_ROOT_BONE', object: `${rigPath} field "bones"`, detail: 'has no first bone with a name; the setup-pose render keys the root bone' });
  }
  const composedCharacters: ResolvedComposedCharacter[] = [];
  const readSourceFor = (givenPath: string | undefined, targetStage: StageBox | null, rigScale: number | null): SourceInput | null => {
    if (givenPath === undefined) return null;
    const path = resolve(givenPath);
    let out: SourceInput | null = null;
    if (!existsSync(path) || !statSync(path).isFile()) {
      problems.push({ code: 'CHECK_INPUT_PRESENT', object: path, detail: `no such file; ${SOURCE_SENTENCE}` });
    } else {
      try {
        out = { path, painting: readPng(path) };
      } catch (err) {
        problems.push({ code: 'CHECK_SOURCE_PNG', object: path, detail: `does not read as a PNG: ${(err as Error).message.split('\n')[0]}; ${SOURCE_SENTENCE}` });
      }
    }
    if (out !== null && targetStage !== null) {
      const why = sourceSizeProblem(out.painting.width, out.painting.height, targetStage, rigScale);
      if (why !== null) problems.push({ code: 'CHECK_SOURCE_SIZE', object: `--source ${path}`, detail: why });
    }
    return out;
  };
  if (hasComposedList) {
    for (const c of characters!) {
      const cHome = resolve(c.partsHome);
      const cPartsPath = join(cHome, 'parts.json');
      const cPartsDir = join(cHome, 'parts');
      let cParts: PartsFile | null = null;
      if (!existsSync(cHome) || !statSync(cHome).isDirectory()) {
        problems.push({ code: 'CHECK_INPUT_PRESENT', object: cHome, detail: `is not a directory; ${PARTS_HOME_SENTENCE}` });
        continue;
      }
      if (!existsSync(cPartsPath)) {
        problems.push({ code: 'CHECK_INPUT_PRESENT', object: cPartsPath, detail: `no such file; ${PARTS_HOME_SENTENCE}` });
        continue;
      }
      try {
        cParts = readParts(cPartsPath);
      } catch (err) {
        if (err instanceof PartsError) problems.push(...err.problems);
        else throw err;
      }
      if (cParts === null) continue;
      validatePartsHomePngs(cHome, cParts, problems, `character "${c.id}"`);
      for (const p of cParts.parts) {
        const slotName = `${c.id}:${p.name}`;
        if (rig !== null && !slots.has(slotName)) {
          problems.push({
            code: 'CHECK_PART_SLOT_PRESENT',
            object: `character "${c.id}" part "${p.name}"`,
            detail: `${rigPath} has no slot named "${slotName}"; composed check resolves each character's parts under "<id>:<part>"`,
          });
        }
      }
      const charOrigStage: StageBox = { x: -cParts.rig_size[0] / 2, y: 0, width: cParts.rig_size[0], height: cParts.rig_size[1] };
      const cSource = readSourceFor(c.source, charOrigStage, cParts.scale_rig_per_source);
      composedCharacters.push({
        id: c.id,
        partsHome: cHome,
        partsPath: cPartsPath,
        partsDir: cPartsDir,
        parts: cParts,
        offset: [c.offset[0], c.offset[1]],
        scale: c.scale,
        source: cSource,
        ...(c.forwardedExceptions === undefined ? {} : { forwardedExceptions: c.forwardedExceptions }),
      });
    }
  } else if (standaloneComposed !== null && parts !== null) {
    const charOrigStage: StageBox = { x: -parts.rig_size[0] / 2, y: 0, width: parts.rig_size[0], height: parts.rig_size[1] };
    const cSource = readSourceFor(sourcePath, charOrigStage, parts.scale_rig_per_source);
    composedCharacters.push({
      id: standaloneComposed.id,
      partsHome: home,
      partsPath,
      partsDir,
      parts,
      offset: standaloneComposed.offset,
      scale: standaloneComposed.scale,
      source: cSource,
    });
    parts = null;
    noParts = null;
  }
  let idleDuration: number | null = null;
  let noIdle: string | null = null;
  if (motion !== null) {
    const anims = motion.animations;
    const idle = isRecord(anims) ? anims.idle : undefined;
    if (idle === undefined) {
      noIdle = `no idle: motion.json field "animations" holds ${isRecord(anims) ? `[${Object.keys(anims).join(', ')}]` : JSON.stringify(anims) ?? 'nothing'} and no "idle", so there is no loop to close and no idle frame to read`;
    } else if (!isRecord(idle)) {
      problems.push({ code: 'CHECK_IDLE_PRESENT', object: `${motionPath} animation "idle"`, detail: `is ${JSON.stringify(idle)}; an animation object is required — the loop is measured on it` });
    } else if (!(typeof idle.duration === 'number' && idle.duration > 0)) {
      problems.push({ code: 'CHECK_IDLE_PRESENT', object: `${motionPath} animation "idle" field "duration"`, detail: `is ${JSON.stringify(idle.duration)}; a positive number of seconds is required` });
    } else idleDuration = idle.duration;
  }
  const source: SourceInput | null = hasComposedList || standaloneComposed !== null
    ? null
    : readSourceFor(sourcePath, stage, parts === null ? null : parts.scale_rig_per_source);
  refuseIfAny(problems);
  return {
    rigDir: dir,
    rigPath,
    motionPath,
    partsPath,
    partsDir,
    rig: rig as Record<string, unknown>,
    motion: motion as Record<string, unknown>,
    parts,
    noParts,
    stage: stage as StageBox,
    rootBone: rootBone as string,
    idleDuration,
    noIdle,
    source,
    ...(composedCharacters.length === 0 ? {} : { composedCharacters }),
  };
}

function referenceReaders() {
  return bindReference({ ARM_SPLIT_MIGRATION, FRONT_SUFFIX, heatField, partImageReference, poseRigBonesForDrawn });
}

export function motionHeat(frames: readonly Raster[]): Raster {
  return referenceReaders().motionHeat(frames);
}

export function basePlacements(parts: PartsFile, slotOrder?: readonly string[]): ReferencePlacement[] {
  return referenceReaders().basePlacements(parts, slotOrder);
}

export function flatComposite(parts: PartsFile, partsDir: string, background: readonly [number, number, number, number], slotOrder?: readonly string[]): Raster {
  return referenceReaders().flatComposite(parts, partsDir, background, slotOrder);
}

export function setPlacements(parts: PartsFile, alt: AlternatePartsRecord, slotOrder?: readonly string[]): ReferencePlacement[] {
  return referenceReaders().setPlacements(parts, alt, slotOrder);
}

export function armSplitSetHint(parts: PartsFile, alt: AlternatePartsRecord): string | null {
  return referenceReaders().armSplitSetHint(parts, alt);
}

export function baseAnchoredReference(parts: PartsFile, alt: AlternatePartsRecord, rig: Record<string, unknown>, drawn?: Record<string, number>): AlternatePartsRecord {
  return referenceReaders().baseAnchoredReference(parts, alt, rig, drawn);
}

export function flatCompositeForSet(parts: PartsFile, alt: AlternatePartsRecord, partsDir: string, background: readonly [number, number, number, number], slotOrder?: readonly string[]): Raster {
  return referenceReaders().flatCompositeForSet(parts, alt, partsDir, background, slotOrder);
}

export function stillRigForSet(
  rig: Record<string, unknown>,
  alt: AlternatePartsRecord,
  drawn: Readonly<Record<string, number>> | undefined = alt.drawn,
): Record<string, unknown> {
  return referenceReaders().stillRigForSet(rig, alt, drawn);
}

/** File-only rig-image padding checks after the parts loader has validated each PNG against its record. */
export function boundaryColourSizeProblems(inp: CheckInputs): Problem[] {
  if (inp.parts === null) return [];
  const records = new Map(inp.parts.parts.map(p => [p.name, p]));
  const imagesDir = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : join(inp.rigDir, 'images');
  const problems: Problem[] = [];
  const seen = new Set<string>();
  const skins = isRecord(inp.rig.skins) ? inp.rig.skins : null;
  const skin = skins !== null && isRecord(skins.default) ? skins.default : null;
  if (skin === null) return problems;
  for (const [slot, drawings] of Object.entries(skin)) {
    if (!isRecord(drawings)) continue;
    for (const source of Object.values(drawings)) {
      if (!seamImageSource(source) || seen.has(source.image)) continue;
      const image = source.image;
      seen.add(image);
      const name = image.replace(/\.png$/, ''), record = records.get(name);
      const partPng = record === undefined ? '' : join(dirname(inp.partsDir), partImageReference(record).path), rigPng = join(imagesDir, image);
      if (record === undefined || !existsSync(partPng) || !existsSync(rigPng)) continue;
      let src: Raster, rigImg: Raster;
      try { src = readPng(partPng); rigImg = readPng(rigPng); }
      catch { continue; }
      const dx = rigImg.width - src.width, dy = rigImg.height - src.height;
      const reason = dx !== dy || dx < 0 || dx % 2 !== 0
        ? `the rig image "${image}" is ${rigImg.width}x${rigImg.height}, not parts/${name}.png's ${src.width}x${src.height} with one even pad on every side`
        : null;
      if (reason !== null) problems.push({ code: BOUNDARY_COLOUR_UNMEASURED_CODE, object: `slot "${slot}" (image "${image}")`, detail: `${reason}${BOUNDARY_COLOUR_UNMEASURED_SUFFIX}` });
    }
  }
  return problems;
}
export function officialRenderer(): OfficialRenderer {
  const require = createRequire(import.meta.url);
  const coreRoot = dirname(require.resolve('@rig-c/core/package.json'));
  let runtimePresent = false;
  try { require.resolve('@esotericsoftware/spine-core/package.json', { paths: [coreRoot] }); runtimePresent = true; } catch { /* Optional runtime is absent, as in rigc's launcher. */ }
  if (runtimePresent) require('@rig-c/core/render');
  return require('@rig-c/core/render-shared') as OfficialRenderer;
}

function setupReaders() {
  return bindSetup({ figureSilhouette, measureRecomposite, officialRenderer, recompositeRecord, sourceInRig });
}

export function measureSetupPainting(build: string, stage: StageBox, source: Raster, declared: SetupPainting, problems: Problem[], backdrop?: Raster, figureMask?: Uint8Array, slotParts?: ReadonlyMap<string, string>): SetupPaintingLine {
  return setupReaders().measureSetupPainting(build, stage, source, declared, problems, backdrop, figureMask, slotParts);
}

export function seamStateBounds(build: string, state: string): SeamStateBounds {
  return setupReaders().seamStateBounds(build, state);
}

export function sourceFigures(open: Raster, black: Raster, vp: Viewport, background: readonly [number, number, number, number], stage: StageBox, srcr: Raster, map?: ScaleTranslate): RecompositeFigures {
  return setupReaders().sourceFigures(open, black, vp, background, stage, srcr, map);
}

export function sourceLine(fig: RecompositeFigures, painting: Raster, stage: StageBox, vp: Viewport): ReportedLine {
  return setupReaders().sourceLine(fig, painting, stage, vp);
}

// ---------------------------------------------------------------------------
// the stage
// ---------------------------------------------------------------------------

/** One judgement line (issue #11): its status, the figures it measured, and the bars it held them to — or why it measured nothing. */
export type JudgementLine = { status: 'PASS' | 'FAIL'; [figure: string]: unknown } | { status: 'SKIP'; reason: string; [figure: string]: unknown };

/** The judgement lines, in the order check.json and the console carry them. */
export const JUDGEMENT_LINES = ['BREATH_VISIBLE', 'BLINK_NO_HOLE', 'CHAIN_LAG', 'TIP_OVER_ROOT', 'STILL_REGIONS_DARK', 'TEXTURE_STRETCH'] as const;
export type JudgementName = (typeof JUDGEMENT_LINES)[number];

/**
 * A line with no bar (issue #25): it reports figures and can never be a FAIL,
 * so `PASS` does not read it. SKIP, with the reason, when there is nothing to
 * report from.
 */
export type ReportedLine = { status: 'REPORTED'; [figure: string]: unknown } | { status: 'SKIP'; reason: string };

/** The reported lines, after the judgement lines, in the order check.json and the console carry them. */
export const REPORTED_LINES = ['RECOMPOSITE_HOLES'] as const;

export const CHECK_SPEC = 'rig-parts-check/1';

/** The primary packed model document `check` read (`check/build/skeleton.model.json`). */
export interface CheckBuildRecord {
  model_sha256: string;
}

/** The completed check.json, with its version, bar outcomes and build identity first and PASS last. */
export interface CheckFigures {
  spec: typeof CHECK_SPEC;
  bar_outcomes: CheckBarOutcomes;
  /** The primary `check/build/skeleton.model.json` `check` read (issue #1378): provenance, not a bar. */
  build: CheckBuildRecord;
  gate_spine_html_green: boolean;
  /** Which rigc entry gated the build ({@link readRigcEntry}): provenance, not a bar. */
  rigc_entry: RigcEntryRecord;
  /** How the artifact's page was packed: the `--page-edges` and `--pack-shape` rigc was handed, which its pack line was read to agree with ({@link packEdgeProblems}), and `--page-size` when given (issue #1273). Provenance, not a bar. */
  pack_mode: { page_edges: PageEdges; pack_shape: PackShape; page_size?: number };
  /**
   * Written only under `--environment` (issue #538): the `rigc-environment/1` schedule every measured render was posed
   * under — the path as the command line gave it, the sha256 of the bytes read, and how many steps rigc's reader read
   * off them ({@link readCheckEnvironment}). Provenance, not a bar; without the flag no key is written.
   */
  environment?: CheckEnvironment;
  /** The keyed RGB reading, with physics left out where declared. Null when the rig has no idle (issue #77). */
  loop_max_diff: number | null;
  /**
   * Written only when the rig declares a physics constraint (issue #183):
   * each one {@link withoutPhysics} left out of the physics-off frames `loop_max_diff` was
   * read from. With a closed keyed loop and no declared seam bar, the loop outcome is `SKIP` (`physics-omitted`).
   */
  loop_physics?: LoopPhysics[];
  /** Core's met RGBA wrap-seam report for the shipped idle when a loop seam bar was declared (issue #1590). */
  loop_seam?: LoopSeamReport;
  visible_sway?: VisibleSwayReading;
  /** The seam figures: null when there is no parts.json (issue #77); `skipped.seam` then says why. The two counts are frame pixels. */
  seam_mean: number | null;
  seam_px_over_40: number | null;
  seam_px_over_80: number | null;
  /**
   * The frame scale s the setup-pose still rendered at (rigc's viewport
   * scale, to six places), issue #216: the seam bar reads `seam_px_over_40`
   * divided by its square ({@link seamRigPx}). Null with the other three.
   */
  seam_frame_scale: number | null;
  /** Canonical acceptance scope and separately labelled diagnostic/raw readings (#705). */
  seam_scope?: SeamScope;
  /**
   * Written only when `parts.json` declares a scene (issue #242): the frame pixels
   * on the painting's border that the seam figures above leave out, and how many
   * of them were over 40 ({@link seamFigures}). A painting that is not a scene
   * writes the keys it always wrote.
   */
  seam_border?: { frame_px_left_out: number; px_over_40_left_out: number };
  /**
   * Written only when the seam bar fails, or when it was asked for (`check
   * --seam-pairs`), issue #202: the counted pixels split by the pair of parts
   * that answers for each, worst first ({@link SeamPairRow}), each with its
   * picture under {@link SEAM_DIR}. A passing run not asked for it writes the
   * keys it always wrote.
   */
  seam_pairs?: SeamPairRow[];
  BREATH_VISIBLE: JudgementLine;
  BLINK_NO_HOLE: JudgementLine;
  CHAIN_LAG: JudgementLine;
  TIP_OVER_ROOT: JudgementLine;
  STILL_REGIONS_DARK: JudgementLine;
  TEXTURE_STRETCH: JudgementLine;
  /** Texture stretch at the authored slider inputs. Stock check reports these rows as advisories. */
  slider_stretch?: SliderStretchBlock;
  /** Written whenever motion.json holds an animation, the idle included (issues #320, #333): {@link FoldsLine}. */
  [FOLD_LINE]?: FoldsLine;
  /** Written only where a `footwear` part rides a bone with a parent and motion.json holds an animation (issue #348): {@link LevelLine}. */
  [LEVEL_LINE]?: LevelLine;
  /** Written whenever parts.json names a `handwear` part and the motion has an idle (issue #347): {@link STRESS_LINE}. */
  [STRESS_LINE]?: JudgementLine;
  /** Written only where parts.json holds a part a `config.limbs` segment made (issue #349): {@link LimbLine}. */
  [LIMB_LINE]?: LimbLine;
  /** Written only where parts.json holds a limb record with a `range` (issue #360): {@link SweepLine}. */
  [SWEEP_LINE]?: SweepLine;
  [MOTION_SEAM_LINE]?: MotionSeamLine;
  /** Written only when the rig declares a physics constraint and has an idle (issue #501): {@link ClothLine}, a warning, never a bar. */
  [CLOTH_LINE]?: ClothLine;
  /** Written only when it reads a part under physics (issue #1320): {@link PhysicsContributionLine}, a warning, never a bar. */
  [PHYSICS_CONTRIBUTES_LINE]?: PhysicsContributionLine;
  [COINCIDE_LINE]?: SupportReport;
  /** Written only when a painting is registered on the setup grid (issue #1634): {@link SetupSeamTransmissionReport}, REPORTED. */
  [SETUP_SEAM_TRANSMISSION_LINE]?: SetupSeamTransmissionReport;
  RECOMPOSITE_HOLES: ReportedLine;
  /** Issue #933: openings inside the figure over motion across undeclared setup-overlapping layer pairs; omitted when SKIP. */
  figure_openings?: FigureOpeningReading;
  /** Written only under `--source` (issue #77): the setup pose against the painting, REPORTED. */
  SETUP_POSE_VS_SOURCE?: ReportedLine;
  /** Written only under `--wind-band` (issue #590): the steady-wind band each declared seam pair holds, REPORTED. */
  [WIND_BAND_LINE]?: WindBandLine;
  /**
   * Written only when the loop or the seam did not measure the shipped frames (issues #77, #1590): the
   * reason for each, by the name its console line goes by (including when `loop_physics` omitted physics constraints
   * and the physics-off loop closed). The judgement and reported lines carry their own SKIP; these two bars have
   * figures, not a status, so their reasons sit here, and a run that measured both writes the keys it always wrote.
   */
  skipped?: { loop?: string; seam?: string };
  /** Written only under `--set` or `--all-sets` (issue #454): each checked alternate set's setup-pose seam and recomposite figures, keyed by set name. */
  sets?: Record<string, SetCheckFigures>;
  /**
   * Written only by `build` (issue #607): the config it read, the path as `--config` was typed and the sha256 of the
   * bytes its full loader parsed ({@link inputFileRecord}), just before the requirements block. Provenance, not a
   * bar; `check` and `compose` read no config and write no key.
   */
  config?: InputFileRecord;
  /** Written only under `--requirements` (issue #93): the file's fps, the summary, and one line per declared requirement, by name. */
  requirements?: RequirementsBlock;
  /** Issue #880: only when requirements declares fixed_skeleton. */
  [ART_JOINT_LINE]?: ArtJointLine;
  /** Under --source: the declared observation, or an explicit undeclared SKIP. */
  [SETUP_PAINTING_LINE]?: SetupPaintingObservation;
  [CUT_MATERIAL_LINE]?: MaterialLine;
  /** Issue #942: only when requirements declares boundary_colour; undeclared writes no key and prints a SKIP. */
  [BOUNDARY_COLOUR_LINE]?: BoundaryColourMeasured;
  /** Issue #1314: omitted unless behind_seams is declared; undeclared preserves existing check.json bytes. */
  [BEHIND_SEAM_LINE]?: BehindSeamsMeasured;
  [SOURCE_EXPOSURE_LINE]?: SourceExposureMeasured;
  /** Per-character manifest readings on a composed rig (issue #1679), in scene character declaration order. */
  characters?: Record<string, ComposedCharacterCheckFigures>;
  PASS: boolean;
}

/** One alternate set's setup-pose check record under `--set` or `--all-sets` (issue #454). */
export interface SetCheckFigures {
  render_px: string;
  seam_mean: number;
  seam_px_over_40: number;
  seam_px_over_80: number;
  seam_frame_scale: number;
  seam_scope?: SeamScope;
  seam_border?: { frame_px_left_out: number; px_over_40_left_out: number };
  seam_pairs?: SeamPairRow[];
  RECOMPOSITE_HOLES: ReportedLine;
  PASS: boolean;
}

/** `check.json`'s `requirements` block: which file was read, the fps every named animation was sampled at, the summary, and each line by its name, in the file's order. */
export interface RequirementsBlock {
  file: RequirementsFileRecord;
  fps?: number;
  summary: RequirementsSummary;
  lines: Record<string, RequirementLine>;
}

/** The base bars: the gate, the reference's two, then the judgement lines. */
export const BARS = ['gate', 'loop', 'seam', ...JUDGEMENT_LINES] as const;

/**
 * The bars a character's own check may have failed and `compose --accept`
 * still take (issue #203): every bar of {@link BARS} but the gate, which is
 * rig-c's and never accepted, {@link FOLD_LINE} (issue #320) and
 * {@link STRESS_LINE} (issue #347), and the failing body-root bar of
 * {@link MOTION_SEAM_LINE} (issue #686).
 */
export const ACCEPTABLE_BARS: readonly string[] = [...BARS.filter((b) => b !== 'gate'), FOLD_LINE, LEVEL_LINE, STRESS_LINE, LIMB_LINE, SWEEP_LINE, MOTION_SEAM_LINE];

function checkBarIds() {
  return [...BARS, FOLD_LINE, LEVEL_LINE, STRESS_LINE, LIMB_LINE, SWEEP_LINE, ART_JOINT_LINE, CUT_MATERIAL_LINE, SETUP_PAINTING_LINE, BOUNDARY_COLOUR_LINE, BEHIND_SEAM_LINE, MOTION_SEAM_LINE] as const;
}
export type CheckBarId = ReturnType<typeof checkBarIds>[number];

/** Reading-level reasons recorded where the legacy judgement chooses to skip. */
export interface CheckBarSkipReasons {
  BREATH_VISIBLE?: 'no-eligible-region' | 'no-reading';
  BLINK_NO_HOLE?: 'no-eye-parts' | 'no-blink-track' | 'no-reading';
  TIP_OVER_ROOT?: 'no-swing-parts' | 'below-travel-floor' | 'no-reading';
  STILL_REGIONS_DARK?: 'no-eligible-region' | 'no-reading';
  TEXTURE_STRETCH?: 'no-reading' | 'no-meshes' | 'no-visible-meshes';
}

export type CheckBarSkipReason = NonNullable<CheckBarSkipReasons[keyof CheckBarSkipReasons]>
  | 'no-idle' | 'physics-omitted' | 'no-parts' | 'no-comparable-tracks' | 'no-animation' | 'no-hanging-footwear' | 'no-posed-footwear'
  | 'no-handwear' | 'no-readable-binding' | 'no-limb-segments' | 'no-joint-range' | 'undeclared' | 'no-limit'
  | 'no-complete-threshold-reading' | 'no-root-gate' | 'no-complete-root-reading';

export type CheckBarOutcome = { status: 'PASS' | 'FAIL' } | { status: 'SKIP'; reason: CheckBarSkipReason };
export type CheckBarOutcomes = Record<CheckBarId, CheckBarOutcome>;

function lineStatus(line: unknown): unknown {
  return typeof line === 'object' && line !== null ? (line as { status?: unknown }).status : undefined;
}

function seamFigureFailed(fig: Readonly<Record<string, unknown>>): boolean {
  // A check.json written before issue #216 used frame pixels, so absent scale means 1.
  return typeof fig.seam_mean === 'number' && typeof fig.seam_px_over_40 === 'number'
    && seamFails(fig.seam_mean, fig.seam_px_over_40, typeof fig.seam_frame_scale === 'number' ? fig.seam_frame_scale : 1);
}

/** Classify the legacy figures once for both the legacy and versioned views. */
function checkBarStatus(fig: Readonly<Record<string, unknown>>, id: CheckBarId): CheckBarOutcome['status'] {
  switch (id) {
    case 'gate':
      return fig.gate_spine_html_green === true ? 'PASS' : 'FAIL';
    case 'loop': {
      const seam = fig.loop_seam;
      if (seam !== undefined) {
        return fig.loop_max_diff === LOOP_MAX_BAR && isRecord(seam) && seam.spec === LOOP_SEAM_SPEC && seam.status === 'met' ? 'PASS' : 'FAIL';
      }
      if (typeof fig.loop_max_diff !== 'number') return 'SKIP';
      if (fig.loop_max_diff !== LOOP_MAX_BAR) return 'FAIL';
      return Array.isArray(fig.loop_physics) && fig.loop_physics.length > 0 ? 'SKIP' : 'PASS';
    }
    case 'seam':
      if (seamFigureFailed(fig) || (isRecord(fig.sets) && Object.values(fig.sets).some(s => isRecord(s) && seamFigureFailed(s)))) return 'FAIL';
      return typeof fig.seam_mean === 'number' ? 'PASS' : 'SKIP';
    case MOTION_SEAM_LINE: {
      const motion = fig[id];
      if (!isRecord(motion)) return 'SKIP';
      const root = isRecord(motion.roots) ? motion.roots.status : undefined;
      const required = isRecord(motion.required) ? motion.required.status : undefined;
      if (root === 'FAIL' || required === 'FAIL') return 'FAIL';
      return required === 'PASS' || (motion.required === undefined && root === 'PASS') ? 'PASS' : 'SKIP';
    }
    default: {
      const status = lineStatus(fig[id]);
      return status === 'PASS' || status === 'FAIL' ? status : 'SKIP';
    }
  }
}

function checkBarSkipReason(fig: Readonly<Record<string, unknown>>, id: Exclude<CheckBarId, 'gate'>, readings: CheckBarSkipReasons): CheckBarSkipReason {
  const hasIdle = typeof fig.loop_max_diff === 'number';
  const hasParts = typeof fig.seam_mean === 'number';
  const hasAnimation = fig[FOLD_LINE] !== undefined;
  switch (id) {
    case 'loop': return hasIdle ? 'physics-omitted' : 'no-idle';
    case 'seam': return 'no-parts';
    case 'BREATH_VISIBLE':
    case 'BLINK_NO_HOLE':
    case 'TIP_OVER_ROOT':
    case 'STILL_REGIONS_DARK':
      if (!hasIdle) return 'no-idle';
      if (!hasParts) return 'no-parts';
      break;
    case 'TEXTURE_STRETCH':
      if (!hasIdle) return 'no-idle';
      break;
    case 'CHAIN_LAG': return hasIdle ? 'no-comparable-tracks' : 'no-idle';
    case FOLD_LINE: return 'no-animation';
    case LEVEL_LINE: return !hasAnimation ? 'no-animation' : !hasParts ? 'no-parts' : fig[id] === undefined ? 'no-hanging-footwear' : 'no-posed-footwear';
    case STRESS_LINE: return !hasIdle ? 'no-idle' : !hasParts ? 'no-parts' : fig[id] === undefined ? 'no-handwear' : 'no-readable-binding';
    case LIMB_LINE: return hasParts ? 'no-limb-segments' : 'no-parts';
    case SWEEP_LINE: return hasParts ? 'no-joint-range' : 'no-parts';
    case ART_JOINT_LINE: return fig[id] === undefined ? 'undeclared' : 'no-limit';
    case CUT_MATERIAL_LINE:
    case BOUNDARY_COLOUR_LINE:
      return 'undeclared';
    case SETUP_PAINTING_LINE: {
      const painting = fig[id];
      return isRecord(painting) && 'regions' in painting ? 'no-limit' : 'undeclared';
    }
    case BEHIND_SEAM_LINE: return fig[id] === undefined ? 'undeclared' : 'no-complete-threshold-reading';
    case MOTION_SEAM_LINE: {
      if (!hasParts) return 'no-parts';
      const motion = fig[id];
      if (!isRecord(motion) || !isRecord(motion.roots)) return 'no-root-gate';
      return Array.isArray(motion.animations) && motion.animations.length === 0 ? 'no-animation' : 'no-complete-root-reading';
    }
  }
  const reason = readings[id];
  if (reason === undefined) throw new Error(`check bar ${id} skipped without a reading-level reason`);
  return reason;
}

/** The ordered producer view. A degenerate rest edge can fail stretch even when no ratio was read. */
export function checkBarOutcomes(fig: Readonly<Record<string, unknown>>, skipReasons: CheckBarSkipReasons, stretchFailedWithoutReading = false): CheckBarOutcomes {
  return Object.fromEntries(checkBarIds().map(id => {
    const status = id === 'TEXTURE_STRETCH' && stretchFailedWithoutReading ? 'FAIL' : checkBarStatus(fig, id);
    const outcome: CheckBarOutcome = status === 'SKIP' && id !== 'gate'
      ? { status, reason: checkBarSkipReason(fig, id, skipReasons) }
      : { status: status === 'SKIP' ? 'FAIL' : status };
    return [id, outcome];
  })) as CheckBarOutcomes;
}

/**
 * The bars a `check.json`, as `check` writes it, says were not met, in
 * {@link BARS} order: the gate when `gate_spine_html_green` is not true, the
 * loop when its keyed reading fails or its seam evidence has no met verdict, the
 * seam when its figures fail {@link seamFails}, and each judgement line whose
 * status is `FAIL`, then {@link FOLD_LINE} when it is written and `FAIL`
 * (issue #320), then {@link LEVEL_LINE} the same way (issue #348), then {@link STRESS_LINE} likewise (issue #347), then
 * {@link LIMB_LINE} (issue #349), then {@link SWEEP_LINE} (issue #360). A bar that measured nothing (null figures, `SKIP`) is not
 * one of them. Read off the file rather than its problems, because the file is
 * all a finished build leaves (issue #203).
 */
export function barsNotMet(fig: Readonly<Record<string, unknown>>): string[] {
  return checkBarIds().filter(id => id !== SETUP_PAINTING_LINE && checkBarStatus(fig, id) === 'FAIL');
}

/** The declared requirements a `check.json` says were not PASS (FAIL or NOT MEASURABLE), by name, in the file's order; none without a `requirements` block. */
export function requirementsNotPass(fig: Readonly<Record<string, unknown>>): string[] {
  const block = fig.requirements;
  if (typeof block !== 'object' || block === null) return [];
  const lines = (block as { lines?: unknown }).lines;
  if (typeof lines !== 'object' || lines === null) return [];
  return Object.entries(lines as Record<string, unknown>)
    .filter(([, l]) => typeof l !== 'object' || l === null || (l as { status?: unknown }).status !== 'PASS')
    .map(([n]) => n);
}

export interface CheckReport {
  /** Core EXTREMES summaries and named SKIPs; diagnostics, never check.json or a bar. */
  extremes?: string[];
  figures: CheckFigures;
  gateHtml: string[];
  pack: PackLine[];
  /** Opaque share (alpha > 0) of each packed page, by page file name. */
  packOpaque: Array<{ page: string; share: number }>;
  /** Null when the rig has no idle. */
  idle: { frames: number; fps: number; duration: number; lastIndex: number; loopAt: { x: number; y: number } } | null;
  /** The physics line ({@link loopPhysicsLine}); null when the rig declares no physics constraint or has no idle. */
  loopPhysics: string | null;
  /** The canonical seam grid with parts; otherwise the source-only fitted still grid. Null when neither was read. */
  seamViewport: Viewport | null;
  /** Every bar in {@link BARS} that measured, and every one that did not with its reason. */
  bars: { measured: string[]; skipped: Array<{ bar: string; reason: string }> };
  /** Every bar that was not met, one problem each; empty on PASS. */
  problems: Problem[];
  written: string[];
  /** Under `--requirements` only (issue #93): what `check.json`'s `requirements` block holds; null without the flag. */
  requirements: RequirementsBlock | null;
  /**
   * The animations `motion.json` holds beside the idle (issue #183), in its
   * order: built and gated with the rig, measured by nothing here — every bar
   * reads the idle. Empty when the idle is alone.
   */
  besideIdle: string[];
  /** `SEAM_OVER_MOTION` (issue #493): a warning, never a bar — in `check.json` only when a pair is declared; its SKIP is printed either way. */
  motionSeam: MotionSeamLine;
  /** Issue #933: openings inside the figure over motion on undeclared setup-overlapping layer pairs — a warning, never a bar. */
  figureOpenings: FigureOpeningReading;
  /** Issue #942: the boundary colour-step reading; null when undeclared (the SKIP line is printed, nothing written). */
  boundaryColour: BoundaryColourMeasured | null;
  /** Issue #1314: null when undeclared; the console still names SKIP and HOLE. */
  behindSeams: BehindSeamsMeasured | null;
  /** `CLOTH_SETTLES` (issue #501): a warning, never a bar — in `check.json` only when the rig declares a physics constraint and has an idle; its SKIP is printed either way. */
  cloth: ClothLine;
  /** `PHYSICS_CONTRIBUTES` (issue #1320): a warning, never a bar — in `check.json` only when it reads a part under physics; its SKIP is printed either way. */
  physics?: PhysicsContributionLine;
  /** `WIND_BAND` (issue #590): the steady-wind band each declared seam pair holds, written under `--wind-band` only. */
  windBand?: WindBandLine;
  /**
   * Issue #557: the contour step at each pose `SEAM_OVER_RANGE` read, by `<part> <degrees>` ({@link contourStep}) —
   * printed on every row; `check.json` carries it only for a joint whose cap is short ({@link SweepPose}).
   */
  sweepSteps?: Map<string, { left: number; right: number }>;
  /** Additional `no-parts` bar SKIPs printed on the console so console and `bar_outcomes` agree (issue #1679). */
  noPartsBars?: Array<{ bar: CheckBarId; reason: string }>;
  /** Per-character reports when checking bound character manifests against a composed rig (issue #1679). */
  characterReports?: ComposedCharacterReport[];
}

/**
 * The console tally of the same outcomes written to check.json. PASS and
 * FAIL count as measured, and each SKIP is named in report order.
 */
export function barsSummary(outcomes: CheckBarOutcomes): string {
  const entries = Object.entries(outcomes);
  const skipped = entries.filter(([, outcome]) => outcome.status === 'SKIP').map(([id]) => id);
  return `${entries.length - skipped.length} of ${entries.length} bar(s) measured, ${skipped.length} skipped${skipped.length === 0 ? '' : ` (${skipped.join(', ')})`}`;
}

/** The summary's warning clause: each warning line that read something, named, with the warnings they printed together, and `PHYSICS_CONTRIBUTES` (issue #1320) and `SETUP_PAINTING_MOSTLY_UNCOVERED` only when they printed one (issue #1421); empty when none read. */
export function warningsClause(r: Pick<CheckReport, 'motionSeam' | 'cloth' | 'figures'>): string {
  const read = [...(r.motionSeam.status === 'SKIP' || (r.motionSeam.roots !== undefined && r.motionSeam.pairs.every(p => p.root !== undefined)) ? [] : [{ name: MOTION_SEAM_LINE, n: r.motionSeam.warnings }]), ...(r.cloth.status === 'SKIP' ? [] : [{ name: CLOTH_LINE, n: r.cloth.warnings }]), ...((r.figures[PHYSICS_CONTRIBUTES_LINE]?.warnings ?? 0) === 0 ? [] : [{ name: PHYSICS_CONTRIBUTES_LINE, n: r.figures[PHYSICS_CONTRIBUTES_LINE]?.warnings ?? 0 }]), ...(setupPaintingWarningCount(r.figures[SETUP_PAINTING_LINE]) === 0 ? [] : [{ name: SETUP_PAINTING_UNCOVERED_WARNING, n: setupPaintingWarningCount(r.figures[SETUP_PAINTING_LINE]) }])];
  const sliders = r.figures.slider_stretch;
  let sliderTally = '';
  if (sliders !== undefined) {
    const counts = { PASS: 0, FAIL: 0, SKIP: 0 };
    for (const row of sliders.rows) counts[row.status]++;
    if (counts.FAIL > 0) read.push({ name: SLIDER_STRETCH_RULE, n: counts.FAIL });
    sliderTally = `; ${SLIDER_STRETCH_RULE} advisory rows: ${counts.PASS} PASS, ${counts.FAIL} FAIL, ${counts.SKIP} SKIP`;
  }
  const warnings = read.length === 0 ? '' : `; ${read.reduce((a, x) => a + x.n, 0)} warning(s) (${read.map((x) => x.name).join(', ')}, not a bar)`;
  return warnings + sliderTally;
}

/**
 * The last line `check` prints, whole and as printed (`check: PASS; …` or `check: FAIL — …; …`), issue #541: the
 * one place it is composed. `check` prints it from here, and `remesh.json` / `retune.json` carry it from here
 * ({@link CheckReport} in, no clock, no path), so a consumer matching the carried line against a `check` run's stdout
 * compares the same composer's output twice.
 */
export function checkSummaryLine(r: Pick<CheckReport, 'figures' | 'problems' | 'requirements' | 'motionSeam' | 'cloth'>): string {
  const reqNotPass = r.requirements === null ? 0 : r.requirements.summary.declared - r.requirements.summary.pass;
  const notMet = r.requirements === null ? `${r.problems.length} bar(s) not met` : `${r.problems.length - reqNotPass} bar(s) not met, ${reqNotPass} declared requirement(s) not PASS`;
  return `${r.figures.PASS ? 'check: PASS' : `check: FAIL — ${notMet}`}; ${barsSummary(r.figures.bar_outcomes)}${warningsClause(r)}`;
}

/** A block's status as {@link checkStatuses} reads it off `check.json`. */
export type CheckStatus = 'PASS' | 'FAIL' | 'SKIP' | 'WARN' | 'CLEAR' | 'REPORTED' | 'UNCLASSIFIED';

/**
 * Every block's status as `check.json` records it (issue #541), read off the figures object `check.json` is written
 * from, in the file's order, one entry per block the file holds. The three bars with figures and no `status` key are
 * read the way {@link checkBarStatus} reads the file: `gate` PASS when `gate_spine_html_green` is true, else FAIL (it is
 * never skipped); `loop` reads the keyed result and any declared seam verdict, and skips a closed physics-off
 * loop without seam evidence or a rig with no idle (issue #1590). `seam` SKIP when `seam_mean` is null and no set failed, otherwise FAIL when
 * {@link barsNotMet} names it and PASS when it does not. Every other block carries its own `status` key and is copied:
 * the judgement lines, then {@link FOLD_LINE}, {@link LEVEL_LINE}, {@link STRESS_LINE}, {@link LIMB_LINE},
 * {@link SWEEP_LINE}, {@link MOTION_SEAM_LINE}, {@link CLOTH_LINE}, {@link PHYSICS_CONTRIBUTES_LINE}, the reported lines, {@link SOURCE_LINE} and
 * {@link WIND_BAND_LINE}, each where the file writes it. The `requirements` block's lines are not bars and are not read here.
 */
export function checkStatuses(fig: Omit<CheckFigures, 'spec' | 'bar_outcomes' | 'build'>): Record<string, CheckStatus> {
  const raw = fig as unknown as Record<string, unknown>;
  const out: Record<string, CheckStatus> = { gate: checkBarStatus(raw, 'gate'), loop: checkBarStatus(raw, 'loop'), seam: checkBarStatus(raw, 'seam') };
  for (const n of JUDGEMENT_LINES) out[n] = fig[n].status;
  for (const n of [FOLD_LINE, LEVEL_LINE, STRESS_LINE, LIMB_LINE, SWEEP_LINE, MOTION_SEAM_LINE, CLOTH_LINE, PHYSICS_CONTRIBUTES_LINE, ...REPORTED_LINES, 'figure_openings', SOURCE_LINE, WIND_BAND_LINE, COINCIDE_LINE, SETUP_SEAM_TRANSMISSION_LINE, ART_JOINT_LINE, SETUP_PAINTING_LINE, BOUNDARY_COLOUR_LINE, BEHIND_SEAM_LINE, SOURCE_EXPOSURE_LINE, CUT_MATERIAL_LINE] as const) {
    const l = fig[n];
    if (l !== undefined) out[n] = l.status;
  }
  return out;
}

/**
 * The one line `check` prints when `motion.json` holds animations beside the
 * idle (issue #183), or null when it holds none, so a rig of the idle alone
 * prints what it printed before.
 */
export function besideIdleLine(names: readonly string[], level = false, skipsKeyedAnimations = false): string | null {
  if (names.length === 0) return null;
  const readers = level ? `${FOLD_LINE} reads each for folds and ${LEVEL_LINE} for how far the feet turn${skipsKeyedAnimations ? ' in the remaining keyed animations' : ''}` : `${FOLD_LINE} reads each for folds`;
  return `beside the idle: ${names.length} animation(s), ${names.join(', ')} — built and gated by rigc with the rig; ${readers}, every other bar here reads the idle`;
}

// These dependencies reach check through rig or requirements. Supply them at
// call time so the motion readers can load independently of the check stage.
export function foldBonesText(rig: Record<string, unknown>, motion: Record<string, unknown>, slot: string, attachment: string, frame: number, triangles: readonly number[], context?: WeightStepContext): string {
  return foldBonesTextWith(edgeBonesText, weightStepText, rig, motion, slot, attachment, frame, triangles, context);
}

export function foldsLine(
  named: readonly string[],
  fps: number,
  physicsLeftOut: number,
  readings: ReadonlyMap<string, readonly FoldingMesh[]>,
  mayFold: readonly MayFold[],
  requirementsPath: string | null,
  problems: Problem[],
  readingsWithoutPhysics: ReadonlyMap<string, readonly FoldingMesh[]> = readings,
  rig: Record<string, unknown> = {},
  physicsList: readonly LoopPhysics[] = [],
  motion: Record<string, unknown> = {},
  context?: WeightStepContext,
  slotParts?: ReadonlyMap<string, string>,
  physicsOffSkipped: readonly string[] = [],
): FoldsLine {
  return foldsLineWith(foldBonesText, named, fps, physicsLeftOut, readings, mayFold, requirementsPath, problems, readingsWithoutPhysics, rig, physicsList, motion, context, slotParts, physicsOffSkipped);
}

export function levelFeet(parts: PartsFile, rig: Record<string, unknown>): LevelFoot[] {
  return levelFeetWith(partsTagged, FEET_TAGS, parts, rig);
}

export function stressPlan(rig: Record<string, unknown>, motion: Record<string, unknown>, parts: readonly PartRecord[]): StressPlan {
  return stressPlanWith(chainsCarrying, rig, motion, parts);
}

export function stressLine(plan: StressPlan, geometry: (animation: string) => IdleGeometry, problems: Problem[]): JudgementLine {
  return stressLineWith(stretchFigures, stretchSeverity, plan, geometry, problems);
}

/**
 * The neighbour pairs the inputs declare, in their order: each limb's
 * consecutive segments (`parts.json`'s limb records, by segment), then each
 * `seam` requirement's part and neighbour, then explicit parts and requirements motion_seams, then proven roots when rig.json is supplied. A pair named twice, in either
 * order, is one pair with both declarations.
 */
export function motionSeamPairs(parts: PartsFile, seams: ReadonlyArray<{ name: string; part: string; neighbour: string }>, rig?: Record<string, unknown>, readSetup?: (candidates: readonly MotionSeamPair[]) => readonly MotionRootSetupRow[], requirementsMotionSeams?: readonly MotionSeamDeclaration[]): MotionSeamPair[] {
  return motionSeamSelection(parts, seams, rig, readSetup, requirementsMotionSeams).pairs;
}

export function motionSeamSelection(parts: PartsFile, seams: ReadonlyArray<{ name: string; part: string; neighbour: string }>, rig?: Record<string, unknown>, readSetup?: (candidates: readonly MotionSeamPair[]) => readonly MotionRootSetupRow[], requirementsMotionSeams?: readonly MotionSeamDeclaration[]): MotionSeamSelection {
  return motionSeamSelectionWith(motionSeamProblems, partsTagged, ROOT_BONE, parts, seams, rig, readSetup, requirementsMotionSeams);
}

export function chainsCarrying(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string): { found: string[][]; bound: Set<string> } {
  return chainsCarryingWith(chainFigures, rig, motion, part);
}

export function weightStepText(rig: Record<string, unknown>, slot: string, attachment: string, vertices: readonly number[], context?: WeightStepContext): string {
  return weightStepTextWith(loadConfigWithBytes, writtenShares, rig, slot, attachment, vertices, context);
}

export function edgeBonesText(rig: Record<string, unknown>, motion: Record<string, unknown>, slot: string, attachment: string, edge: readonly number[]): string {
  return edgeBonesTextWith(chainFigures, rig, motion, slot, attachment, edge);
}

export function readFigurePairOpenings(
  buildDir: string,
  animationNames: readonly string[],
  declaredPairs: ReadonlySet<string> = new Set(),
  fps = IDLE_FPS,
): FigureOpeningReading {
  return readFigurePairOpeningsWithRenderer(officialRenderer, buildDir, animationNames, declaredPairs, fps);
}

/**
 * Issue #829: observations only. The fitted world box belongs to rigc; changing
 * its grid to one pixel per world unit makes the panels native, without a
 * second framing implementation. Each animation is rendered separately to
 * release its sampled poses before the next. Only the two observation files
 * survive; core's extremes-only mode omits ordinary frames and contact sheets.
 */
function renderExtremes(build: string, out: string, animations: readonly string[], frames: unknown, frameSets: unknown, render: RigcRunner): string[] {
  if (animations.length === 0) return ['EXTREMES SKIP: CHECK_EXTREMES_NO_ANIMATIONS — no animation in motion.json'];
  diagnosticSiblings(animations.map(name => ({ name })), 'extremes');
  const scratch = join(out, '_extremes');
  const dest = join(out, 'extremes');
  try {
    if (!isRecord(frames) || !isRecord(frames.viewport)) throw new Error('the existing render has no fitted viewport');
    const vp = frames.viewport;
    for (const key of ['x', 'y', 'width', 'height']) {
      const value = vp[key];
      if (typeof value !== 'number' || !Number.isFinite(value) || ((key === 'width' || key === 'height') && value <= 0)) throw new Error(`fitted viewport.${key} is ${JSON.stringify(value)}`);
    }
    mkdirSync(scratch, { recursive: true });
    const grid = join(scratch, 'native.json');
    writeFileSync(grid, JSON.stringify({ spec: 'rigc-frames/1', viewport: { ...vp, scale: 1, pixelWidth: Math.max(1, Math.round(vp.width as number)), pixelHeight: Math.max(1, Math.round(vp.height as number)) } }));
    const lines: string[] = [];
    for (const animation of animations) {
      const target = join(dest, diagnosticSegment(animation));
      const rendered = join(scratch, 'render');
      const call = render(['render', '--candidate', build, '--animation', animation, '--fps', String(IDLE_FPS), '--viewport-from', grid, '--extremes-only', '--out', rendered]);
      if (call.status !== 0) throw new Error(`render --extremes-only ${JSON.stringify(animation)} exited ${call.status}: ${call.out.trim()}${rigcRanClause(call)}`);
      const summaries = call.out.split('\n').map(line => line.trim().replace(/^\.\.\s+/, '')).filter(line => line.startsWith('EXTREMES '));
      if (summaries.length === 0) throw new Error(`render --extremes-only ${JSON.stringify(animation)} printed no EXTREMES summary`);
      // The earlier ordinary render already named every animation's directory.
      // Observation-only renders deliberately write no new frames.json index.
      const sets = isRecord(frameSets) && Array.isArray(frameSets.sets) ? frameSets.sets.filter(isRecord).filter(row => row.animation === animation) : [];
      const dir = sets.length === 1 ? sets[0].dir : undefined;
      if (typeof dir !== 'string' || dir.length === 0 || isAbsolute(dir) || dir.split(/[\\/]/).includes('..')) throw new Error(`the existing render has no local set for ${JSON.stringify(animation)}`);
      const source = join(rendered, dir);
      const observation: unknown = JSON.parse(readFileSync(join(source, 'extremes.json'), 'utf8'));
      if (!isRecord(observation) || observation.animation !== animation) throw new Error(`render --extremes-only has no set for ${JSON.stringify(animation)}`);
      mkdirSync(target, { recursive: true });
      copyFileSync(join(source, 'extremes.json'), join(target, 'extremes.json'));
      if (existsSync(join(source, 'extremes.png'))) copyFileSync(join(source, 'extremes.png'), join(target, 'extremes.png'));
      lines.push(...summaries);
      rmSync(rendered, { recursive: true, force: true });
    }
    return lines;
  } catch (err) {
    // Invalid destination names are input refusals. Other diagnostic failures
    // leave the measured bars unchanged and mark the observation unavailable.
    rmSync(dest, { recursive: true, force: true });
    if (err instanceof PartsError && err.problems.some(problem => problem.code === 'DIAGNOSTIC_PATH_SEGMENT')) throw err;
    return [`EXTREMES SKIP: CHECK_EXTREMES_RENDER_FAILED — ${err instanceof Error ? err.message : String(err)}`];
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Run the whole check. Refuses (throws a PartsError) when the inputs are
 * unreadable or a rigc step that everything after it depends on is red — the
 * gate file is written first, so the refusal's evidence is on disk. Otherwise
 * it measures everything it can read, writes every output including
 * `check.json`, and returns the report; `report.problems` names each bar that
 * was not met, and `figures.PASS` is true exactly when it is empty. `mode`
 * reaches rigc's `--page-edges` and `--pack-shape` verbatim, a pack line that
 * disagrees with either is refused (`CHECK_PACK_PAGE_EDGES`,
 * `CHECK_PACK_SHAPE`), and `check.json` records it as `pack_mode`.
 *
 * What it can read (issue #77): the gate always runs, on whatever the spec
 * declares. Without `parts.json` ({@link readCheckInputs}) the seam, the four
 * judgement lines that choose regions by tag and `RECOMPOSITE_HOLES` say SKIP
 * with the reason; without an `idle` the loop and every line that reads idle
 * frames say SKIP, and no idle is rendered (no `idle_frames/`, `contact.png`
 * or `motion_heat.png`). A declared `loopSeam` requires a positive idle and
 * binds Core's met wrap-seam report to the shipped render. The keyed reading
 * still runs. `source` (`--source`) adds {@link SOURCE_LINE}.
 * Compose preview reads the stock idle render as scratch and omits the idle diagnostics.
 *
 * `requirements` (`--requirements`, issue #93) is read with the rig directory
 * and resolved against it before anything is built ({@link readRequirements},
 * {@link resolveRequirements}); after every line above, each declared
 * requirement is measured ({@link measureRequirements}) into `requirements/`,
 * `check.json` gains its `requirements` block, and every FAIL and NOT
 * MEASURABLE is a problem. Without it nothing here reads, writes or prints
 * anything it did not before.
 */
export function runCheck(
  rigDir: string,
  outDir: string,
  rigc: RigcRunner,
  partsHome?: string,
  mode: PackMode = DEFAULT_PACK_MODE,
  source?: string,
  requirements?: string,
  seamPairsAsked = false,
  keepStills = false,
  set?: string,
  allSets = false,
  environment?: string,
  _requirementsAs: string | undefined = requirements,
  config?: InputFileRecord,
  windBand?: string,
  noExtremes = false,
  supportSource?: string,
  supportFigure?: Mask,
  assemblyRules?: AssemblyRules,
  loopSeam?: LoopSeamRequest,
  previewIdle = false,
  characters?: readonly ComposedCharacterInput[],
): CheckReport {
  const { seamSupport } = setupReaders();
  const { breathLine, tipLine, blinkLine, measureVisibleSway } = judgementReaders();
  const { prefixCharacterParts, runComposedCharacters } = bindComposed({
    EYE_TAGS, ROOT_BONE, basePlacements, blinkLine, blinkTracks, breathLine, checkBarOutcomes, eyeBones,
    flatComposite, holesLine, levelFeet, motionSeamSelection, officialRenderer, partImageReference, partsTagged,
    placedArt, seamStateBounds, sourceFigures, sourceInRig, sourceLine, stillLine, stressLine, stressPlan, tipLine,
  });
  const out = resolve(outDir);
  if (loopSeam !== undefined || previewIdle) rmSync(join(out, 'check.json'), { force: true });
  if (previewIdle && loopSeam !== undefined) throw new PartsError([{
    code: 'COMPOSE_PREVIEW_REQUIRED_CHECK',
    object: '--loop-seam-bar',
    detail: COMPOSE_PREVIEW_LOOP_SEAM_DETAIL,
  }]);
  const pageSize = parsePageSize(mode.pageSize);
  let inp: CheckInputs;
  let reqFile: RequirementsFile | null = null;
  let reqRecord: RequirementsFileRecord | null = null;
  let seams: Map<string, SeamPair[]> | null = null;
  // Every reader collects every problem; one refusal names every set.
  const refused: Problem[] = [];
  const take = <T>(read: () => T): T | null => {
    try {
      return read();
    } catch (err) {
      if (!(err instanceof PartsError)) throw err;
      refused.push(...err.problems);
      return null;
    }
  };
  const readInputs = (): CheckInputs => {
    const inputs = readCheckInputs(rigDir, partsHome, source, set, allSets, characters);
    if (loopSeam !== undefined && inputs.idleDuration === null) {
      throw new PartsError([{ code: 'CHECK_IDLE_PRESENT', object: `${inputs.motionPath} animation "idle"`, detail: `--loop-seam-bar requires an idle with positive duration; ${inputs.noIdle}` }]);
    }
    if (config !== undefined && inputs.parts !== null) refuseStaleAssembly(config.path, inputs.parts, undefined, assemblyRules);
    return inputs;
  };
  let setupBackdrop: Raster | undefined;
  let setupFigureMask: Uint8Array | undefined;
  // Issue #538: the schedule is read once, first, by rigc's own reader; refused, nothing is built or written.
  const env = environment === undefined ? null : take(() => readCheckEnvironment(environment));
  // Issue #590: the steady-wind band spec is read and resolved before anything is built or written.
  const wb = windBand === undefined ? null : take(() => readWindBand(windBand));
  if (requirements === undefined) {
    const got = take(readInputs);
    if (got !== null && wb !== null) take(() => resolveWindBand(wb, got));
    refuseIfAny(refused);
    inp = got as CheckInputs;
  } else {
    const got = take(readInputs);
    reqFile = take(() => readRequirements(requirements));
    if (got === null || reqFile === null) {
      if (got !== null && wb !== null) take(() => resolveWindBand(wb, got));
      refuseIfAny(refused);
    }
    reqRecord = requirementsFileRecord(requirements, argvPathFromOut(requirements, outDir, process.cwd()));
    inp = got as CheckInputs;
    const file = reqFile as RequirementsFile;
    const ready = inp;
    const reqParts: PartsFile | null = ready.parts !== null ? ready.parts : (ready.composedCharacters?.length ?? 0) > 0
      ? {
          ...ready.composedCharacters![0].parts,
          parts: ready.composedCharacters!.flatMap(c => prefixCharacterParts(c.parts, c.id, ready.rig).parts),
        }
      : null;
    const reqPartsDirMap = new Map<string, string>();
    for (const c of ready.composedCharacters ?? []) {
      for (const p of c.parts.parts) reqPartsDirMap.set(`${c.id}:${p.name}`, c.partsDir);
    }
    take(() => resolveRequirements(file, ready.rig, ready.motion, ready.rootBone));
    if (file.setup_painting !== undefined) take(() => {
      refuseIfAny(setupPaintingBounds(file.setup_painting as SetupPainting, ready.stage.width, ready.stage.height));
      if (ready.source === null) refuseIfAny([{ code: 'CHECK_SETUP_PAINTING_SOURCE', object: 'requirements.setup_painting', detail: 'requires --source naming the painting; the assembled composite is not an independent source painting' }]);
      setupBackdrop = readSetupBackdrop(file.setup_painting as SetupPainting, requirements, ready.source?.painting ?? null);
      setupFigureMask = readSetupFigureMask(file.setup_painting as SetupPainting, requirements, ready.source?.painting ?? null, ready.stage.width, ready.stage.height);
    });
    // Issue #942: a declared boundary_colour reads parts.json's pieces and the idle; without either it cannot be taken.
    if (file.boundary_colour !== undefined) take(() => refuseIfAny([
      ...(ready.parts === null ? [{ code: BOUNDARY_COLOUR_UNMEASURED_CODE, object: 'requirements.boundary_colour', detail: `requires parts.json and its parts/ PNGs, the rig's own pieces the step is measured against: ${ready.noParts ?? 'none was read'}; an untaken reading is never a pass` }] : []),
      ...(ready.idleDuration === null ? [{ code: BOUNDARY_COLOUR_UNMEASURED_CODE, object: 'requirements.boundary_colour', detail: `requires an idle animation, whose every frame is measured: ${ready.noIdle ?? 'none was read'}; an untaken reading is never a pass` }] : []),
    ]));
    if (file.boundary_colour !== undefined && ready.parts !== null && ready.idleDuration !== null) {
      take(() => refuseIfAny(boundaryColourSizeProblems(ready)));
    }
    take(() => refuseIfAny(exceptionProblems(file, reqParts, ready.noParts)));
    // A seam's pairs are read off parts.json's art (issue #111); both resolvers' problems are named in one refusal.
    if (file.requirements.some((r) => r.kind === 'seam') || file.motion_seams !== undefined) {
      const parts = reqParts;
      seams = take(() => resolveSeams(file, parts === null ? null : parts.parts.map((p) => p.name), ready.noParts, (n) => {
        const rec = (parts as PartsFile).parts.find((p) => p.name === n) as PartRecord;
        const ready = { partsDir: reqPartsDirMap.get(n) ?? inp.partsDir };
        return placedArt(rec.x, rec.y, readPng(join(dirname(ready.partsDir), partImageReference(rec).path)));
      }));
    }
    if (wb !== null) take(() => resolveWindBand(wb, ready));
    refuseIfAny(refused);
  }
  const visibleSwayRequest = reqFile?.visible_sway;
  if (visibleSwayRequest !== undefined) {
    rmSync(join(out, 'check.json'), { force: true });
    requireVisibleSwayThreshold(visibleSwayRequest.threshold_px);
  }
  const visibleSwayTarget = visibleSwayRequest === undefined ? undefined
    : resolveVisibleSwaySubject(inp, visibleSwayRequest, reqFile?.rises ?? []);
  // Issue #1473: every source-state map is verified before anything is built; a rig without one reads nothing here.
  if (hasSourceStateMaps(inp.parts)) readSourceStateMaps(inp.parts as PartsFile, inp.partsDir);
  // Issue #538: a motion with no animation gives check no render a schedule could pose — every frame it reads would be
  // the setup still's — so the flag is refused rather than recorded over readings it did not move.
  if (env !== null && !(isRecord(inp.motion.animations) && Object.keys(inp.motion.animations).length > 0)) {
    throw environmentRefused(env.path, `${inp.motionPath} holds no animation, so check renders no frame a schedule could pose — the setup-pose stills take none; rigc render reads a schedule only over an animation's frames`);
  }
  // Read source support before rendering; no output/sidecar for undeclared builds.
  if (reqFile?.cut_material !== undefined && (set !== undefined || allSets)) refuseIfAny([{code: 'CHECK_CUT_MATERIAL_MEASURED', object: 'cut_material', detail: 'source evidence binds base assembly only; run check on its base parts without --set/--all-sets; alternate-set coverage requires its own original source instrument'}]);
  const cutMaterialProblems: Problem[] = [];
  const cutMaterial = reqFile?.cut_material === undefined ? null : checkJointMaterial(reqFile.cut_material, inp.parts, name => readPng(join(dirname(inp.partsDir), partImageReference((inp.parts as PartsFile).parts.find(p => p.name === name) as PartRecord).path)), cutMaterialProblems, inp.parts === null ? undefined : readMaterialSources(dirname(inp.partsDir), inp.parts));
  const animationNames = isRecord(inp.motion.animations) ? Object.keys(inp.motion.animations) : [];
  const selectedAlts = inp.parts === null || (set === undefined && !allSets) ? []
    : allSets ? inp.parts.alternates ?? [] : (inp.parts.alternates ?? []).filter(alt => alt.name === set);
  const omitExtremes = noExtremes || previewIdle;
  preflightCheckPaths(animationNames, selectedAlts.map(alt => alt.name), reqFile, omitExtremes);
  // A measured material failure is a check bar; unavailable data is a refusal.
  const rigcEntry = readRigcEntry(requireRigcVersion(rigc));
  /**
   * Issue #538: a render whose frames a bar or a warning reads, with the physics on — posed under the schedule when
   * `--environment` names one (the path as given; rigc reads the file the same way). A refusal rigc render prints of
   * the schedule against this rig (its `--environment <path>:` line) is carried as {@link ENVIRONMENT_RULE}, verbatim;
   * any other failure is the call site's to name. Without the flag it is `rigc`, and no argument moves.
   */
  const measured: RigcRunner =
    env === null
      ? rigc
      : (args) => {
          const call = rigc([...args, '--environment', env.path]);
          if (call.status !== 0) {
            const said = call.out.split('\n').map((l) => l.trim()).find((l) => l.startsWith(`rigc: --environment ${env.path}: `));
            if (said !== undefined) throw environmentRefused(env.path, `${said.slice('rigc: '.length)}${rigcRanClause(call)}`);
          }
          return call;
        };
  const outExisted = existsSync(out);
  mkdirSync(out, { recursive: true });
  const buildDir = join(out, 'build'), buildReportPath = join(out, BUILD_REPORT_FILE);
  const idleDir = join(out, 'idle_frames');
  const stillDir = join(out, '_still');
  const isoDir = join(out, '_isolated');
  const loopDir = join(out, '_loop');
  const seamDir = join(out, SEAM_DIR);
  const keptDir = join(out, STILL_DIR);
  const foldDir = join(out, FOLD_SCRATCH);
  const seamMotionDir = join(out, MOTION_SEAM_SCRATCH);
  const windBandDir = join(out, WIND_BAND_SCRATCH);
  for (const d of [join(out, 'extremes'), join(out, '_extremes'), buildDir, buildReportPath, idleDir, stillDir, isoDir, loopDir, seamDir, keptDir, join(out, 'setup_still_auto'), foldDir, seamMotionDir, windBandDir]) rmSync(d, { recursive: true, force: true });
  if (previewIdle) {
    for (const name of ['contact.png', 'motion_heat.png']) rmSync(join(out, name), { force: true });
  }
  const written: string[] = [];
  const write = (name: string, data: string): void => {
    writeFileSync(join(out, name), data);
    written.push(name);
  };

  try {
  // 1. build, packed, under the policy profile
  const build = rigc(['build', '--rig', inp.rigPath, '--motion', inp.motionPath, '--out', buildDir, '--report', buildReportPath, ...packedBuildArgs(mode)]);
  const gateHtml = buildGateLines(build.out);
  write('gate_spine-html.txt', `${gateHtml.join('\n')}\n`); if (existsSync(buildReportPath)) written.push(BUILD_REPORT_FILE);
  if (build.status !== 0) refuseIfAny(rigcFailed(packedBuildLabel(mode), build, gateHtml));
  const pack = parsePackLines(gateHtml);
  refuseIfAny(packEdgeProblems(pack, mode));
  const packOpaque = pack.filter((p) => existsSync(join(buildDir, p.page))).map((p) => ({ page: p.page, share: opaqueShare(readPng(join(buildDir, p.page))) }));
  const modelSha256 = createHash('sha256').update(readFileSync(join(buildDir, 'skeleton.model.json'))).digest('hex');

  // 2. no second gate: `rigc validate --profile spine` of this build measured no rule the build's own two passes
  // had not (14 of the build's 23 on the demo, rigc 1.5.1 and 2.0.3 alike; selftest CH09 holds it), and on rigc's
  // core entry — an install without spine-core — `validate` is refused outright
  const htmlGreen = gateGreen(build.status, gateHtml);

  // What each line reads, and why it cannot when it cannot (issue #77).
  const full: FullInputs | null = inp.parts !== null && inp.idleDuration !== null ? { ...inp, parts: inp.parts, idleDuration: inp.idleDuration } : null;
  const lacking = [inp.noParts, inp.noIdle].filter((r): r is string => r !== null).join('; ');
  const problems: Problem[] = [];
  const skipReasons: CheckBarSkipReasons = {};
  const readingSkip = <Id extends keyof CheckBarSkipReasons>(id: Id): ReadingSkip<Id> => (reason, code) => {
    skipReasons[id] = code;
    return skip(reason);
  };

  // 3. the idle, the loop, the heat — only when there is an idle
  let idle: FrameSet | null = null;
  let loop: { max: number; x: number; y: number } | null = null;
  let loopSet: FrameSet | null = null;
  let loopPhysics: LoopPhysics[] | null = null;
  let loopSeamEvidence: LoopSeamReport | null = null;
  // The keyed build (issues #183, #320): with a physics constraint, the same rig and motion with every one left out,
  // built once the same way for the loop and the physics-off reading of the remaining animations.
  const stripped = withoutPhysics(inp.rig, inp.motion);
  let keyed: string | null = null;
  const keyedBuild = (what: string): string => {
    if (stripped === null) return buildDir;
    if (keyed !== null) return keyed;
    mkdirSync(loopDir, { recursive: true });
    const images = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : inp.rig.images;
    writeFileSync(join(loopDir, 'rig.json'), JSON.stringify({ ...stripped.rig, images }));
    writeFileSync(join(loopDir, 'motion.json'), JSON.stringify(stripped.motion));
    const lb = rigc(['build', '--rig', join(loopDir, 'rig.json'), '--motion', join(loopDir, 'motion.json'), '--out', join(loopDir, 'build'), ...packedBuildArgs(mode)]);
    if (lb.status !== 0) refuseIfAny(rigcFailed(`${packedBuildLabel(mode)} (${what})`, lb, buildGateLines(lb.out)));
    keyed = join(loopDir, 'build');
    return keyed;
  };
  const named = animationNames.filter((n) => n !== 'idle');
  // Issue #590: steady-wind seam band sweep, only under --wind-band; run before idle/still renders so a refusal
  // on an unbanded pair writes nothing.
  let windBandRead: WindBandLine | null = null;
  if (wb !== null) {
    try {
      windBandRead = { ...measureWindBand(wb, buildDir, windBandDir, animationNames, rigc), path: argvPathFromOut(wb.path, outDir, process.cwd()) };
    } catch (err) {
      rmSync(windBandDir, { recursive: true, force: true });
      for (const p of [join(out, 'gate_spine-html.txt'), buildReportPath]) rmSync(p, { force: true });
      rmSync(buildDir, { recursive: true, force: true });
      if (!outExisted) rmSync(out, { recursive: true, force: true });
      throw err;
    } finally {
      rmSync(windBandDir, { recursive: true, force: true });
    }
  }
  let extremesFrames: unknown = null;
  let folds: FoldsLine | null = null;
  const foldProblems: Problem[] = [];
  // Issue #348: the feet the level line reads, off parts.json and rig.json; none, and nothing below moves.
  const feet = inp.parts === null ? [] : levelFeet(inp.parts, inp.rig);
  let level: LevelLine | null = null;
  // Issue #349: the limb parts' bones, off rig.json and parts.json; none, and nothing is written.
  const limbProblems: Problem[] = [];
  const meshReportPath = join(inp.rigDir, 'mesh_report.json');
  let meshReport: unknown = [];
  if (inp.parts?.parts.some(part => part.limb !== undefined) && existsSync(meshReportPath)) {
    try {
      meshReport = JSON.parse(readFileSync(meshReportPath, 'utf8')) as unknown;
    } catch (err) {
      refuseIfAny([{ code: 'CHECK_INPUT_IS_JSON', object: meshReportPath, detail: `does not parse as JSON: ${(err as Error).message}` }]);
    }
    if (!Array.isArray(meshReport)) refuseIfAny([{ code: 'CHECK_INPUT_IS_JSON', object: meshReportPath, detail: 'an array of per-part mesh reports is required' }]);
  }
  let limbs = inp.parts === null ? null : limbLine(inp.parts, inp.rig, limbProblems, meshReport);
  const levelProblems: Problem[] = [];
  try {
    if (inp.idleDuration !== null) {
      const seamArgs = loopSeam === undefined ? [] :
        ['--loop-seam-bar', `${loopSeam.channelDelta},${loopSeam.pixelsAbove}`, '--loop-seam-cap', String(loopSeam.cap)];
      const render = measured(['render', '--candidate', buildDir, '--animation', 'idle', '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--geometry', '--out', idleDir, ...seamArgs]);
      if (render.status !== 0) {
        if (loopSeam !== undefined) {
          const unmet = render.out.split(/\r?\n/).map(line => line.replace(/^rigc: /, '')).find(line => line.startsWith(`${LOOP_SEAM_BAR_UNMET}:`));
          if (unmet !== undefined) throw new PartsError([{ code: LOOP_SEAM_BAR_UNMET, object: 'idle', detail: `  loop: FAIL — ${unmet}` }]);
        }
        refuseIfAny(rigcFailed('render --animation idle --geometry', render, render.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
      }
      const checked = loopSeam === undefined ? null : readLoopSeam(idleDir, inp.idleDuration, loopSeam);
      idle = checked?.frames ?? readFrameSet(idleDir);
      const last = idle.frames[idle.frames.length - 1];
      // Issue #244: the last frame's time and the duration are compared within TIME_SLACK, not with `!==` — a whole
      // number of frames (40/12 s) is not exact in binary, and rigc writes its last frame at 40 * (1/12), one ulp off.
      if (idle.stride !== 1 || idle.written !== idle.sampled || Math.abs(idle.duration - inp.idleDuration) > TIME_SLACK || last.index !== idle.sampled - 1) {
        refuseIfAny([
          {
            code: 'CHECK_LOOP_LAST_FRAME_AT_DURATION',
            object: `idle frame ${last.name}`,
            detail: `rigc sampled ${idle.sampled} frame(s), wrote ${idle.written} at stride ${idle.stride}, the last at t = ${idle.duration}s; the loop compares frame 0 with the frame at the idle's duration, ${inp.idleDuration}s, so a duration that is a whole number of 1/${IDLE_FPS} s ticks (within ${TIME_SLACK} s) and every frame written are required`,
          },
        ]);
      }
      loopSeamEvidence = checked?.report ?? null;
      const contact = join(idle.dir, 'contact.png');
      if (!previewIdle && existsSync(contact)) {
        copyFileSync(contact, join(out, 'contact.png'));
        written.push('contact.png');
      }
      loop = maxRgbDiff(idle.frames[0].image, last.image);
      loopSet = idle;
      // The keyed loop (issues #183, #1704): with a physics constraint, the same rig and motion with every one left out,
      // built the same way and rendered at frames 0 and last.index only, is what frame 0 and the frame at the duration
      // are read from.
      if (stripped !== null) {
        loopPhysics = stripped.physics;
        const what = 'the idle with its physics constraint(s) left out';
        const selected = last.index === 0 ? [0] : [0, last.index];
        const framesAt = selected.join(',');
        const lr = rigc(['render', '--candidate', keyedBuild(what), '--animation', 'idle', '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--frames-at', framesAt, '--out', join(loopDir, 'frames')]);
        if (lr.status !== 0) refuseIfAny(rigcFailed(`render --animation idle --frames-at ${framesAt} (${what})`, lr, lr.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
        const kept = readFrameSet(join(loopDir, 'frames'));
        const keptFirst = kept.frames[0];
        const keptLast = kept.frames[kept.frames.length - 1];
        if (kept.stride !== 1 || kept.sampled !== idle.sampled || kept.written !== selected.length || keptFirst?.index !== 0 || keptLast?.index !== last.index) {
          refuseIfAny([
            {
              code: 'CHECK_LOOP_LAST_FRAME_AT_DURATION',
              object: `idle frame ${keptLast?.name ?? last.name} (${what})`,
              detail: `rigc sampled ${kept.sampled} frame(s), wrote ${kept.written} at stride ${kept.stride}; the idle as written ends at ${last.name}, and the loop compares frame 0 with that frame`,
            },
          ]);
        }
        loop = maxRgbDiff(keptFirst.image, keptLast.image);
        loopSet = kept;
      }
      if (!previewIdle) {
        const idleImages = idle.frames.map((f) => f.image);
        writePng(join(out, 'motion_heat.png'), motionHeat(idleImages));
        written.push('motion_heat.png');
      }
    }

    // 3a. every animation, the idle included, read for folds by rigc (issues #320, #333, #363) — only when there is one; at
    // the idle's rate whatever --requirements says, so a requirements file moves only what it declares (CK78), with physics on and off
    if (animationNames.length > 0) {
      const fps = IDLE_FPS;
      const checkedAlt = set !== undefined && !allSets && inp.parts !== null ? (inp.parts.alternates ?? []).find((a) => a.name === set) : undefined;
      const subsetFoldSlots =
        checkedAlt !== undefined && checkedAlt.parts !== undefined
          ? (() => {
              const baseSet = new Set<string>([...Object.keys(checkedAlt.slots), ...(checkedAlt.hides ?? [])]);
              for (const sl of (Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord)) {
                if (typeof sl.name !== 'string') continue;
                const m = /^(.+)__island[2-9]\d*$/.exec(sl.name);
                if (m !== null && baseSet.has(m[1])) baseSet.add(sl.name);
              }
              return baseSet;
            })()
          : null;
      const filterFolds = (map: Map<string, FoldingMesh[]>): Map<string, FoldingMesh[]> => {
        if (subsetFoldSlots === null) return map;
        const filtered = new Map<string, FoldingMesh[]>();
        for (const [anim, list] of map.entries()) {
          filtered.set(anim, list.filter((m) => subsetFoldSlots.has(m.slot)));
        }
        return filtered;
      };
      const mayFoldForRun =
        reqFile === null
          ? []
          : subsetFoldSlots === null
            ? reqFile.may_fold
            : reqFile.may_fold.filter((e) => subsetFoldSlots.has(e.slot));
      try {
        // Issue #348: with a foot to read, the keyed render writes each animation's geometry as well.
        const geometry = feet.length > 0 ? ['--geometry'] : [];
        if (stripped === null) {
          const fr = measured(['render', '--candidate', buildDir, '--folds', ...geometry, '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--out', foldDir]);
          if (fr.status !== 0) refuseIfAny(rigcFailed(`render --folds${geometry.map((g) => ` ${g}`).join('')} --fps ${fps}`, fr, fr.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
          const readings = filterFolds(readFoldSets(foldDir, animationNames, fps, fr.out));
          folds = foldsLine(animationNames, fps, 0, readings, mayFoldForRun, reqFile === null ? null : reqFile.path, foldProblems, readings, inp.rig, [], inp.motion, { config, stage: inp.stage }, checkSlotParts(inp.rig, inp.parts?.parts.map(p => p.name) ?? [], inp.parts?.alternates?.map(set => set.name) ?? []));
          if (feet.length > 0) {
            const sets = readJson(join(foldDir, 'frames.json'), []);
            const listed = sets !== null && Array.isArray(sets.sets) ? sets.sets.filter(isRecord) : [];
            const levelReadings = animationNames.map((name) => {
              const dir = join(foldDir, String((listed.find((x) => x.animation === name) as Record<string, unknown>).dir));
              return { animation: name, set: readFrameSet(dir), geometryPath: join(dir, GEOMETRY_FILE) };
            });
            level = levelLine(feet, inp.rig, levelReadings, fps, 0, levelProblems);
          }
        } else {
          const onDir = join(foldDir, 'on');
          const offDir = join(foldDir, 'off');
          const frOn = measured(['render', '--candidate', buildDir, '--folds', '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--out', onDir]);
          if (frOn.status !== 0) refuseIfAny(rigcFailed(`render --folds --fps ${fps}`, frOn, frOn.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
          const readingsOn = filterFolds(readFoldSets(onDir, animationNames, fps, frOn.out));
          const keyedNames = isRecord(stripped.motion.animations) ? Object.keys(stripped.motion.animations) : [];
          let readingsOff = new Map<string, FoldingMesh[]>();
          if (keyedNames.length > 0) {
            // The physics-off half takes no schedule (issue #538): its candidate declares no physics constraint, so no
            // world moves it, and rigc render refuses a schedule on it by name.
            const frOff = rigc(['render', '--candidate', keyedBuild('the animations with their physics constraint(s) left out'), '--folds', ...geometry, '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--out', offDir]);
            if (frOff.status !== 0) refuseIfAny(rigcFailed(`render --folds${geometry.map((g) => ` ${g}`).join('')} --fps ${fps} (physics constraint(s) left out)`, frOff, frOff.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
            readingsOff = filterFolds(readFoldSets(offDir, keyedNames, fps, frOff.out));
          }
          folds = foldsLine(animationNames, fps, stripped.physics.length, readingsOn, mayFoldForRun, reqFile === null ? null : reqFile.path, foldProblems, readingsOff, inp.rig, stripped.physics, inp.motion, { config, stage: inp.stage }, checkSlotParts(inp.rig, inp.parts?.parts.map(p => p.name) ?? [], inp.parts?.alternates?.map(set => set.name) ?? []), stripped.droppedAnimations);
          if (feet.length > 0) {
            const sets = keyedNames.length === 0 ? null : readJson(join(offDir, 'frames.json'), []);
            const listed = sets !== null && Array.isArray(sets.sets) ? sets.sets.filter(isRecord) : [];
            const levelReadings = keyedNames.map((name) => {
              const dir = join(offDir, String((listed.find((x) => x.animation === name) as Record<string, unknown>).dir));
              return { animation: name, set: readFrameSet(dir), geometryPath: join(dir, GEOMETRY_FILE) };
            });
            level = levelLine(feet, inp.rig, levelReadings, fps, stripped.physics.length, levelProblems);
          }
        }
        if (!omitExtremes) extremesFrames = readJson(join(stripped === null ? foldDir : join(foldDir, 'on'), 'frames.json'), []);
      } finally {
        rmSync(foldDir, { recursive: true, force: true });
      }
    }
  } finally {
    rmSync(loopDir, { recursive: true, force: true });
    if (loopSeam !== undefined && loopSeamEvidence === null) rmSync(idleDir, { recursive: true, force: true });
  }

  // 3b. the parts a judgement reads alone: each rendered by its own slots, on the whole rig's grid
  const isolated = (label: string, ps: readonly PartRecord[]): FrameSet => {
    const dir = join(isoDir, label);
    const r = measured(['render', '--candidate', buildDir, '--animation', 'idle', '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--slot', ps.map((p) => p.name).join(','), '--out', dir]);
    if (r.status !== 0) refuseIfAny(rigcFailed(`render --animation idle --slot ${ps.map((p) => p.name).join(',')}`, r, r.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
    return readFrameSet(dir);
  };
  // Issue #411: the breath alone — a throwaway copy of the build carrying, beside every animation, the idle with its
  // breath tracks held at rest; the torso rendered alone in both idles, from that one build, so the two share a grid.
  const breathPair = (ps: readonly PartRecord[]): BreathPair | null => {
    const tracks = breathTracks(inp.motion);
    if (tracks.length === 0) return null;
    const dir = join(isoDir, BREATH_SCRATCH);
    const anims = isRecord(inp.motion.animations) ? inp.motion.animations : {};
    const idleAnim = isRecord(anims.idle) ? anims.idle : {};
    let name = BREATH_ANIMATION;
    while (name in anims) name = `${name}_`;
    // Each breath track held at rest over its own span: the idle without the breath, still keyed to its end, which rigc
    // requires of an animation's last key.
    const kept = (Array.isArray(idleAnim.tracks) ? idleAnim.tracks : []).map((t) => (isRecord(t) && isBreathTrack(t, tracks) ? heldTrack(t) : t));
    mkdirSync(dir, { recursive: true });
    const images = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : inp.rig.images;
    writeFileSync(join(dir, 'rig.json'), JSON.stringify({ ...inp.rig, images }));
    writeFileSync(join(dir, 'motion.json'), JSON.stringify({ ...inp.motion, animations: { ...anims, [name]: { ...idleAnim, tracks: kept } } }));
    const b = rigc(['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build'), ...packedBuildArgs(mode)]);
    if (b.status !== 0) refuseIfAny(rigcFailed(`${packedBuildLabel(mode)} (BREATH_VISIBLE's copy, the idle beside it with its breath tracks held at rest)`, b, buildGateLines(b.out)));
    const slots = ps.map((p) => p.name).join(',');
    const render = (animation: string, label: string): FrameSet => {
      const r = measured(['render', '--candidate', join(dir, 'build'), '--animation', animation, '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--slot', slots, '--out', join(dir, label)]);
      if (r.status !== 0) refuseIfAny(rigcFailed(`render --animation ${animation} --slot ${slots} (BREATH_VISIBLE's copy)`, r, r.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
      return readFrameSet(join(dir, label));
    };
    return { with: render('idle', 'with'), without: render(name, 'without'), tracks: tracks.map((t) => `${t.bone} ${t.property}`) };
  };
  // Issue #231: the footwear parts the scene file declares not planted; none without --requirements or the field.
  const notPlanted = reqFile === null ? [] : reqFile.not_planted;
  let breath: JudgementLine = skip(lacking);
  let tip: JudgementLine = skip(lacking);
  if (full !== null) {
    try {
      breath = breathLine(full, isolated, breathPair, problems, notPlanted, readingSkip('BREATH_VISIBLE'));
      if (idle !== null) tip = tipLine(full, join(idle.dir, GEOMETRY_FILE), idle.written, problems, reqFile === null ? NO_TIP_EXCEPTIONS : { path: reqFile.path, not_swinging: reqFile.not_swinging, rises: reqFile.rises, rests: reqFile.rests }, readingSkip('TIP_OVER_ROOT'));
    } finally {
      rmSync(isoDir, { recursive: true, force: true });
    }
  }
  let chain: JudgementLine = skip(inp.noIdle ?? '');
  let stretch: JudgementLine = skip(inp.noIdle ?? '');
  let stretchFailedWithoutReading = false;
  let still: JudgementLine = skip(lacking);
  let idleGeometry: IdleGeometry | null = null;
  if (idle !== null) {
    chain = chainLine(inp, problems, reqFile === null ? NO_CHAIN_RESTS : { path: reqFile.path, rests: reqFile.rests });
    // One reader for the one geometry file: the stretch reads its meshes, the still regions every slot and the head bone.
    const geometryPath = join(idle.dir, GEOMETRY_FILE);
    const geometry = readGeometry(geometryPath, idle.written);
    idleGeometry = geometry;
    const beforeStretch = problems.length;
    stretch = stretchLine(geometry, GEOMETRY_FILE, problems, { ...inp, config }, checkSlotParts(inp.rig, inp.parts?.parts.map(p => p.name) ?? [], inp.parts?.alternates?.map(set => set.name) ?? []), readingSkip('TEXTURE_STRETCH'));
    stretchFailedWithoutReading = stretch.status === 'SKIP' && problems.length > beforeStretch;
    if (full !== null) still = stillLine(full, idle, geometry, geometryPath, problems, notPlanted, readingSkip('STILL_REGIONS_DARK'));
  }
  const sliderStretch = readSliderStretch(buildDir, sliderStretchBindings(inp.rig));

  // 3c. a sleeve on one chain, its first link turned large (issue #347): a throwaway copy, physics left out, posed by rigc
  let stress: JudgementLine | null = null;
  const stressProblems: Problem[] = [];
  const stressTagged = full === null || idle === null ? [] : partsTagged(full.parts, STRESS_TAGS);
  if (stressTagged.length > 0) {
    const plan = stressPlan(inp.rig, inp.motion, stressTagged);
    const stressDir = join(out, STRESS_SCRATCH);
    rmSync(stressDir, { recursive: true, force: true });
    try {
      if (plan.read.length > 0) {
        mkdirSync(stressDir, { recursive: true });
        const base = stripped === null ? inp.rig : stripped.rig;
        const images = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : inp.rig.images;
        const stressAnims = stressAnimations(plan);
        writeFileSync(join(stressDir, 'rig.json'), JSON.stringify({ ...withoutSliders(base, stressAnims), images }));
        writeFileSync(join(stressDir, 'motion.json'), JSON.stringify({ ...(stripped === null ? inp.motion : stripped.motion), animations: stressAnims }));
        const sb = rigc(['build', '--rig', join(stressDir, 'rig.json'), '--motion', join(stressDir, 'motion.json'), '--out', join(stressDir, 'build'), '--profile', 'spine']);
        if (sb.status !== 0) refuseIfAny(rigcFailed(`build (${STRESS_LINE}'s turned copy)`, sb, buildGateLines(sb.out)));
        const sr = rigc(['render', '--candidate', join(stressDir, 'build'), '--fps', String(IDLE_FPS), '--max', String(FOLD_RENDER_MAX), '--geometry', '--out', join(stressDir, 'render')]);
        if (sr.status !== 0) refuseIfAny(rigcFailed(`render --geometry (${STRESS_LINE}'s turned copy)`, sr, sr.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
      }
      const sets = plan.read.length > 0 ? readStressSets(join(stressDir, 'render'), Object.keys(stressAnimations(plan))) : new Map<string, IdleGeometry>();
      stress = stressLine(plan, (a) => sets.get(a) as IdleGeometry, stressProblems);
    } finally {
      rmSync(stressDir, { recursive: true, force: true });
    }
  }

  // 3d. each limb joint with a declared range, bent to its ends and middle (issue #360): a throwaway copy with the
  // joints' own art under the limbs, physics left out, rendered twice by rigc on one grid — none without a range
  let sweep: SweepLine | null = null;
  const sweepProblems: Problem[] = [];
  const sweepSteps = new Map<string, { left: number; right: number }>();
  const joints = inp.parts === null ? [] : sweepJoints(inp.parts);
  if (joints.length > 0) {
    const parts = inp.parts as PartsFile;
    const sweepDir = join(out, SWEEP_SCRATCH);
    rmSync(sweepDir, { recursive: true, force: true });
    try {
      const base = stripped === null ? inp.rig : stripped.rig;
      const slotNames = (Array.isArray(base.slots) ? base.slots : []).filter(isRecord).map((s) => String(s.name));
      const limbSlots = (limb: string): string[] => {
        const mine = new Set(parts.parts.filter((p) => p.limb?.name === limb).map((p) => p.name));
        return slotNames.filter((n) => mine.has(n));
      };
      const pngs = new Map<string, Raster>();
      const png = (name: string): Raster => {
        const hit = pngs.get(name);
        if (hit !== undefined) return hit;
        const r = readPng(join(dirname(inp.partsDir), partImageReference(parts.parts.find((p) => p.name === name) as PartRecord).path));
        pngs.set(name, r);
        return r;
      };
      const under = joints.map((j) => sweepUnderlay(parts, png, j));
      const unread = joints.map((j, i) => sweepUnread(j, base, limbSlots(j.limb), under[i].px));
      const imagesFrom = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : null;
      const imagesDir = join(sweepDir, 'images');
      mkdirSync(imagesDir, { recursive: true });
      if (imagesFrom !== null && existsSync(imagesFrom)) cpSync(imagesFrom, imagesDir, { recursive: true });
      const files = new Set(readdirSync(imagesDir).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -'.png'.length)));
      const copy = sweepCopy(base, stripped === null ? inp.motion : stripped.motion, joints, under.map((u, i) => (unread[i] === null ? u : null)), limbSlots, inp.stage, parts.rig_size[1], files);
      const sets = new Map<string, { under: FrameSet; bare: FrameSet }>();
      if (copy.slots.length > 0) {
        for (const [file, image] of copy.images) writePng(join(imagesDir, file), image);
        const sweepAnims = isRecord(copy.motion.animations) ? copy.motion.animations : {};
        writeFileSync(join(sweepDir, 'rig.json'), JSON.stringify({ ...withoutSliders(copy.rig, sweepAnims), images: imagesDir }));
        writeFileSync(join(sweepDir, 'motion.json'), JSON.stringify(copy.motion));
        const sb = rigc(['build', '--rig', join(sweepDir, 'rig.json'), '--motion', join(sweepDir, 'motion.json'), '--out', join(sweepDir, 'build'), '--profile', 'spine']);
        if (sb.status !== 0) refuseIfAny(rigcFailed(`build (${SWEEP_LINE}'s bent copy)`, sb, buildGateLines(sb.out)));
        // The stage is the parts' canvas wherever parts.json is read (CHECK_RIG_STAGE_IS_THE_CANVAS), so this is its longest side, as the setup-pose still's.
        const maxSide = Math.ceil(Math.max(inp.stage.width, inp.stage.height));
        for (const [label, hide] of [['under', []], ['bare', ['--hide', copy.slots.join(',')]]] as const) {
          const r = rigc(['render', '--candidate', join(sweepDir, 'build'), '--fps', String(STILL_FPS), '--max', String(maxSide), ...hide, '--out', join(sweepDir, label)]);
          if (r.status !== 0) refuseIfAny(rigcFailed(`render (${SWEEP_LINE}'s bent copy${hide.length === 0 ? '' : ', the underlays hidden'})`, r, r.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
        }
        const named = (label: string, animation: string): FrameSet => {
          const sidecar = join(sweepDir, label, 'frames.json');
          const raw = readJson(sidecar, []);
          const listed = raw !== null && Array.isArray(raw.sets) ? raw.sets.filter(isRecord) : [];
          const s = listed.find((x) => x.animation === animation);
          if (s === undefined || typeof s.dir !== 'string') return sidecarProblem(sidecar, `names no frame set for animation ${JSON.stringify(animation)}; \`rigc render\` over ${SWEEP_LINE}'s bent copy writes one per animation`);
          return readFrameSet(join(sweepDir, label, s.dir));
        };
        joints.forEach((j, i) => {
          if (unread[i] !== null) return;
          for (const a of sweepAngles(j.range)) {
            const name = sweepAnimationName(j.part, a);
            sets.set(name, { under: named('under', name), bare: named('bare', name) });
          }
        });
      }
      // Issue #557: the contour step, read across the upper segment on each bent frame without the underlays.
      const axes = joints.map((j) => sweepAxis(base, j));
      const stepOf = (j: SweepJoint, bare: FrameSet): { left: number; right: number } | null => {
        const axis = axes[joints.indexOf(j)];
        return axis === null ? null : contourStep(bare.frames[0].image, bare.background, rigToFrameMap(inp.stage, parts.rig_size[1], bare.viewport), j.at, axis, j.radius);
      };
      sweep = sweepLine(joints, under.map((u) => u.px), unread, (a) => sets.get(a) as { under: FrameSet; bare: FrameSet }, stripped === null ? 0 : stripped.physics.length, sweepProblems, stepOf, sweepSteps);
    } finally {
      rmSync(sweepDir, { recursive: true, force: true });
    }
  }

  // 3e. Existing neighbour pairs warn (issue #493); proven body-root tears alone gate (issue #686).
  // Read the build as played at the idle's rate; unavailable data is named SKIP.
  let motionSeam: MotionSeamLine;
  const motionRootProblems: Problem[] = [];
  // Issue #941: under seam_over_motion.required, the same render's gapOpen on every frame of every declared pair.
  const seamRequired = seamOverMotionRequired(reqFile);
  const behindDeclared = reqFile?.behind_seams;
  let behindPairs: readonly MotionSeamPair[] = [];
  let behindStockDir: string | null = null;
  let backgroundRows: MotionBackgroundRow[] = [];
  const motionCellEvidence: MotionCellSidecar = { spec: 'rig-parts-seam-cells/1', frames: [] };
  {
    const fps = IDLE_FPS;
    const seamReqs = reqFile === null || seams === null ? [] : reqFile.requirements.flatMap((r) => (r.kind === 'seam' && seams?.has(r.name) === true ? [{ name: r.name, part: r.part, neighbour: r.neighbour }] : []));
    const selection: MotionSeamSelection = inp.parts === null ? { pairs: [], unmeasuredRoots: [] } : motionSeamSelection(inp.parts, seamReqs, inp.rig, candidates => {
      // The stock reader's band is setup alpha overlap, not an inferred distance.
      // A static motion copy changes only animations; the accepted candidate and
      // authored motion remain intact. Root-free inputs never enter this path.
      const setupDir = join(out, '_seam_root_setup');
      rmSync(setupDir, { recursive: true, force: true });
      mkdirSync(setupDir, { recursive: true });
      try {
        let candidate = buildDir;
        if (isRecord(inp.motion.animations) && Object.keys(inp.motion.animations).length > 0) {
          const motion = join(setupDir, 'motion.json');
          writeFileSync(motion, JSON.stringify({ ...inp.motion, animations: {} }));
          candidate = join(setupDir, 'build');
          const compiled = rigc(['build', '--rig', inp.rigPath, '--motion', motion, '--out', candidate, ...packedBuildArgs(mode)]);
          if (compiled.status !== 0) refuseIfAny(rigcFailed('build (body-root setup observation)', compiled, buildGateLines(compiled.out)));
          const problems: Problem[] = [];
          const original = readJson(join(buildDir, 'skeleton.json'), problems);
          const setup = readJson(join(candidate, 'skeleton.json'), problems);
          const changed = ['bones', 'slots', 'skins', 'ik', 'transform', 'path', 'physics'].filter(key =>
            JSON.stringify(original?.[key]) !== JSON.stringify(setup?.[key]));
          const pages = parsePackLines(compiled.out.split('\n')).map(page => page.page);
          if (original === null || setup === null || !isRecord(setup.animations) || Object.keys(setup.animations).length > 0 || changed.length > 0 ||
            JSON.stringify(pages) !== JSON.stringify(pack.map(page => page.page)) ||
            pages.some(page => !existsSync(join(candidate, page)) || !readFileSync(join(buildDir, page)).equals(readFileSync(join(candidate, page))))) {
            problems.push({ code: 'CHECK_MOTION_SEAM_ROOT', object: 'stock setup observation',
              detail: 'requires unchanged default bones/slots/skins/constraints and atlas PNG bytes, with no animation; differing default fields: ' + changed.join(', ') });
          }
          refuseIfAny(problems);
        }
        const renderDir = join(setupDir, 'render');
        const list = candidates.map(pair => pair.a + ':' + pair.b).join(',');
        const rendered = rigc(['render', '--candidate', candidate, '--seam', list, '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--out', renderDir]);
        if (rendered.status !== 0) refuseIfAny(rigcFailed('render --seam (body-root setup observation)', rendered, rendered.out.split('\n').filter(line => line.includes('FAIL') || line.includes('rigc:'))));
        return readMotionRootSetup(renderDir, fps, candidates);
      } finally { rmSync(setupDir, { recursive: true, force: true }); }
    }, reqFile?.motion_seams);
    const { pairs, unmeasuredRoots } = selection;
    behindPairs = pairs;
    const slotNames = new Set((Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((sl) => String(sl.name)));
    for (const p of pairs) {
      const missing = [p.a, p.b].filter((n) => !slotNames.has(n));
      if (missing.length > 0) p.unread = `names ${missing.map((n) => `slot "${n}"`).join(' and ')}, which rig.json does not have`;
    }
    const read = pairs.filter((p) => p.unread === undefined);
    if (inp.parts === null) motionSeam = motionSeamLine([], animationNames, fps, [], inp.noParts ?? 'no parts.json');
    else if (pairs.length === 0) motionSeam = motionSeamLine([], animationNames, fps, [], unmeasuredRoots.length === 0
      ? 'no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts'
      : undefined, motionRootProblems, unmeasuredRoots);
    else if (animationNames.length === 0) motionSeam = motionSeamLine(pairs, [], fps, [], 'motion.json holds no animation to read the declared pairs in', motionRootProblems, unmeasuredRoots);
    else if (read.length === 0) motionSeam = motionSeamLine(pairs, animationNames, fps, [], undefined, motionRootProblems, unmeasuredRoots);
    else {
      rmSync(seamMotionDir, { recursive: true, force: true });
      {
        const list = read.map((p) => `${p.a}:${p.b}`).join(',');
        const activeDest = stripped === null ? seamMotionDir : join(seamMotionDir, env === null ? 'default' : 'active');
        const renderedWorlds = new Set<'default' | 'still'>();
        const hasRoots = read.some(p => p.root !== undefined);
        const r = measured(['render', '--candidate', buildDir, '--seam', list, ...(seamRequired || behindDeclared !== undefined ? ['--seam-cells'] : []), '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--geometry', '--out', activeDest]);
        if (r.status !== 0) refuseIfAny(rigcFailed(`render --seam ${list} --fps ${fps}`, r, r.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
        behindStockDir = activeDest;
        const activeWorldRows: MotionSeamWorldRow[] = [];
        motionSeam = motionSeamLine(pairs, animationNames, fps, readMotionSeams(activeDest, animationNames, fps, read, {}, stripped !== null && env === null ? activeWorldRows : undefined, hasRoots ? motionRootDrawOrderReader(activeDest) : undefined), undefined, motionRootProblems, unmeasuredRoots);
        if (seamRequired) backgroundRows = readMotionSeamBackground(activeDest, animationNames, fps, read,
          checkSlotParts(inp.rig, inp.parts?.parts.map(p => p.name) ?? [], inp.parts?.alternates?.map(set => set.name) ?? []));
        enrichMotionSeamPoses(activeDest, inp.rig, inp.parts, pairs, motionSeam.rows);
        if (stripped !== null) {
          const response = environmentResponse(readFileSync(join(buildDir, 'skeleton.json'), 'utf8'));
          motionSeam.worlds = motionSeamWorlds(true, response.wind.length > 0, world => {
            if (world === 'default' && env === null) { renderedWorlds.add(world); return activeWorldRows; }
            const dest = join(seamMotionDir, world);
            const args = ['render', '--candidate', buildDir, '--seam', list, '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--out', dest];
            if (world === 'still') {
              const schedule = join(seamMotionDir, 'still.json');
              writeFileSync(schedule, JSON.stringify({ spec: ENVIRONMENT_SPEC, steps: [{ t: 0, wind: [0, 0] }] }));
              args.push('--environment', schedule);
            }
            // These reference worlds are independent of the caller's --environment.
            const rendered = rigc(args);
            if (rendered.status !== 0) refuseIfAny(rigcFailed('render --seam (' + world + ' reference world)', rendered, rendered.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
            const rows = readMotionSeamWorldRows(dest, animationNames, fps, read);
            renderedWorlds.add(world);
            return rows;
          });
          for (const world of renderedWorlds) {
            const reading = motionSeam.worlds?.[world];
            if (reading !== undefined) reading.dir = MOTION_SEAM_DIR + '/' + world;
          }
        }
      }
    }
  }
  if (seamRequired && reqFile !== null && (inp.composedCharacters?.length ?? 0) === 0) {
    motionSeam.required = motionSeamRequired(motionSeam, backgroundRows, reqFile.path, motionRootProblems, motionCellEvidence);
  }
  const declaredPairKeys = new Set(motionSeam.pairs.map((p) => [p.a, p.b].sort().join('|')));
  let figureOpenings: FigureOpeningReading =
    inp.parts === null
      ? { status: 'SKIP', reason: inp.noParts ?? 'no parts.json', fps: IDLE_FPS, cell: 0, pairs: 0, animations: [], warnings: 0, openings: [] }
      : readFigurePairOpenings(buildDir, animationNames, declaredPairKeys, IDLE_FPS);

  // 3f. every physics chain read by its tip on the idle as rendered above, physics on (issue #501): a warning, never a
  // bar; SKIP, named, with no idle or no physics constraint
  let cloth: ClothLine;
  if (idle === null) cloth = clothLine([], IDLE_FPS, 0, 0, inp.noIdle ?? 'no idle');
  else if (stripped === null) cloth = clothLine([], idle.fps, idle.frames.length, idle.duration, "the rig declares no physics constraint (rig.json's constraints, motion.json's physics), so there is no chain to read");
  else {
    const geometryPath = join(idle.dir, GEOMETRY_FILE);
    const rows: ClothRow[] = [];
    let unread: string | undefined;
    for (const c of clothChains(inp.rig, stripped.physics)) {
      const track = boneTrackOf(idleGeometry, idleGeometry === null ? GEOMETRY_FILE : geometryPath, idle, c.tip);
      if (typeof track === 'string') {
        unread = track;
        break;
      }
      rows.push(clothRow(c, track));
    }
    cloth = unread === undefined ? clothLine(rows, idle.fps, idle.frames.length, idle.duration) : clothLine([], idle.fps, idle.frames.length, idle.duration, unread);
  }

  // 3g. every part under physics, the same compile posed with physics on and off over the idle (issue #1320): a
  // warning, never a bar; SKIP, named, with no idle, no parts or no physics constraint
  let physics: PhysicsContributionLine;
  if (idle === null) physics = physicsLine([], IDLE_FPS, 0, 'none', "rig-c's default environment", inp.noIdle ?? 'no idle');
  else if (full === null) physics = physicsLine([], IDLE_FPS, 0, 'none', "rig-c's default environment", inp.noParts ?? 'no parts.json');
  else {
    const rest = attachmentPoses(join(idle.dir, GEOMETRY_FILE), idle.written)[0] ?? new Map<string, PosedAttachment>();
    physics = measurePhysicsContribution(officialRenderer(), buildDir, inp.rig, inp.motion, full.parts.parts.map((p) => ({
      name: p.name, w: p.w, h: p.h, bound: boundBones(inp.rig, p.name), rest: rest.get(p.name) === undefined ? undefined : { vertices: (rest.get(p.name) as PosedAttachment).rest, triangles: (rest.get(p.name) as PosedAttachment).triangles },
      art: () => placedArt(p.x, p.y, readPng(join(dirname(inp.partsDir), partImageReference(p).path))),
    })), inp.stage, idle.fps);
  }

  // 4. the setup pose as a one-key throwaway animation — the seam reads it against the parts, the source line against
  // the painting — and, beside it, the same pose with the eyes shut
  let seam: SeamFigures | null = null;
  let seamScope: SeamScope | undefined;
  const seamStacks = new SeamStacks();
  let seamPairs: SeamPairRow[] | null = null;
  let seamViewport: Viewport | null = null;
  let blink: JudgementLine = skip(lacking);
  let sourceRead: ReportedLine | null = null;
  const setsFigures: Record<string, SetCheckFigures> = {};
  // Issue #671: a failing set's hint, read with its seam; never written to check.json.
  const setHints = new Map<string, string>();
  const fixedSkeleton = reqFile?.fixed_skeleton;
  let artJoints: ArtJointLine | null = null;
  let partSupport: SupportReport | null = null;
  let setupPainting: SetupPaintingObservation | null = inp.source !== null && reqFile?.setup_painting === undefined
    ? { status: 'SKIP', reason: UNDECLARED_SETUP_PAINTING_REASON } : null;
  if (inp.parts !== null || inp.source !== null || fixedSkeleton !== undefined) {
    try {
      mkdirSync(stillDir, { recursive: true });
      const images = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : inp.rig.images;
      const eyes = full === null ? [] : partsTagged(full.parts, EYE_TAGS);
      const slotBone = new Map((Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((sl) => [String(sl.name), String(sl.bone)]));
      const shut = full === null ? [] : blinkTracks(inp.motion, eyeBones(inp.rig, eyes.map((p) => slotBone.get(p.name) ?? '')));
      const animations: Record<string, unknown> = {
        still: { duration: STILL_DURATION, loop: false, tracks: [{ bone: inp.rootBone, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: STILL_DURATION, v: [0] }] }] },
      };
      if (eyes.length > 0 && shut.length > 0) {
        animations[BLINK_ANIMATION] = {
          duration: STILL_DURATION,
          loop: false,
          tracks: shut.filter((b, i) => shut.findIndex(a => JSON.stringify(a.target) === JSON.stringify(b.target)) === i).map((b) => ({ ...b.target, property: 'scaley', keys: [{ t: 0, v: [b.closed] }, { t: STILL_DURATION, v: [b.closed] }] })),
        };
      }
      const stillRig = { ...withoutSliders(inp.rig, animations), images };
      writeFileSync(join(stillDir, 'rig.json'), JSON.stringify(stillRig));
      writeFileSync(join(stillDir, 'motion.json'), JSON.stringify({ ...inp.motion, animations }));
      const sb = rigc(['build', '--rig', join(stillDir, 'rig.json'), '--motion', join(stillDir, 'motion.json'), '--out', join(stillDir, 'build'), '--profile', 'spine']);
      if (sb.status !== 0) refuseIfAny(rigcFailed('build (the setup-pose still)', sb, buildGateLines(sb.out)));
      // The stage is the parts' canvas wherever parts.json is read (CHECK_RIG_STAGE_IS_THE_CANVAS), so this is its longest side.
      const maxSide = Math.ceil(Math.max(inp.stage.width, inp.stage.height));
      const sr = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(maxSide), ...(fixedSkeleton === undefined ? [] : ['--geometry']), '--out', join(stillDir, 'render')]);
      if (sr.status !== 0) refuseIfAny(rigcFailed('render (the setup-pose still)', sr, sr.out.split('\n').filter((l) => l.includes('FAIL'))));
      const stillSet = readFrameSet(join(stillDir, 'render'));
      partSupport = observeSupport(join(stillDir, 'build'), inp, supportSource, supportFigure);
      if (reqFile?.setup_painting !== undefined && inp.source !== null) setupPainting = measureSetupPainting(join(stillDir, 'build'), inp.stage, inp.source.painting, reqFile.setup_painting, problems, setupBackdrop, setupFigureMask, checkSlotParts(inp.rig, inp.parts?.parts.map(p => p.name) ?? [], inp.parts?.alternates?.map(set => set.name) ?? []));
      if (fixedSkeleton !== undefined) {
        const geometryPath = join(stillSet.dir, GEOMETRY_FILE);
        const geometry = readGeometry(geometryPath, stillSet.written);
        artJoints = artJointLine(fixedSkeleton, inp.stage, bone => {
          const track = boneTrackOf(geometry, geometryPath, stillSet, bone);
          if (typeof track === 'string') return geometryProblem(geometryPath, track);
          return track.setup;
        }, problems);
      }
      seamViewport = stillSet.viewport;
      if (keepStills) retainCheckRender(join(stillDir, 'render'), inp.parts === null ? keptDir : join(out, 'setup_still_auto'));
      if (inp.parts !== null) {
        // Stage existing gated files, not decoded pages/poses. No second build or gate.
        const setStillAnimations: Record<string, unknown> = { still: animations.still };
        const setStillBase = { ...withoutSliders(inp.rig, setStillAnimations), images };
        const setsJsonPath = join(inp.rigDir, SETS_FILE);
        const setsJsonRaw = existsSync(setsJsonPath) ? readJson(setsJsonPath, []) : null;
        const setsMap = setsJsonRaw !== null && isRecord(setsJsonRaw.sets) ? setsJsonRaw.sets : null;
        const staged = selectedAlts.map(alt => {
          const entry = setsMap !== null && isRecord(setsMap[alt.name]) ? setsMap[alt.name] as Record<string, unknown> : null;
          const drawn = entry !== null && isRecord(entry.drawn)
            ? Object.fromEntries(Object.entries(entry.drawn).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]))) : alt.drawn;
          const dir = join(stillDir, 'set_' + diagnosticSegment(alt.name));
          mkdirSync(dir, { recursive: true });
          writeFileSync(join(dir, 'rig.json'), JSON.stringify(stillRigForSet(setStillBase, alt, drawn)));
          writeFileSync(join(dir, 'motion.json'), JSON.stringify({ ...inp.motion, animations: setStillAnimations }));
          const built = rigc(['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build'), '--profile', 'spine']);
          if (built.status !== 0) refuseIfAny(rigcFailed(`build (the setup-pose still of set "${alt.name}")`, built, buildGateLines(built.out)));
          return { alt, reference: baseAnchoredReference(inp.parts!, alt, inp.rig, drawn), dir };
        });
        const states: SeamStateBounds[] = [seamStateBounds(join(stillDir, 'build'), 'base')];
        for (const { alt, dir } of staged) states.push(seamStateBounds(join(dir, 'build'), alt.name));
        const union = seamUnionViewport(inp.stage, states);
        const domain = { viewport: union, authored: inp.stage, numerator: inp.parts.scene === undefined ? 'whole-union' as const : 'authored-scene-interior' as const, states };
        const canonical = (build: string, dir: string): FrameSet => {
          const cr = rigc(['render', '--candidate', build, '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(Math.max(union.width, union.height)), '--viewport', [union.x, union.y, union.width, union.height].join(','), '--geometry', '--out', dir]);
          if (cr.status !== 0) refuseIfAny(rigcFailed('render (the source-grid setup seam)', cr, cr.out.split('\n').filter(l => l.includes('FAIL'))));
          const reading = readFrameSet(dir);
          seamCanonicalViewport(inp.stage, reading.viewport, JSON.parse(readFileSync(join(dir, 'frames.json'), 'utf8')) as unknown, union);
          return reading;
        };
        const canonicalSet = canonical(join(stillDir, 'build'), join(stillDir, 'seam'));
        seamViewport = canonicalSet.viewport;
        if (keepStills) retainCheckRender(join(stillDir, 'seam'), keptDir);
        const rigSlotOrder = (Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((sl) => String(sl.name));
        const composite = flatComposite(inp.parts, inp.partsDir, stillSet.background, rigSlotOrder);
        const autoSeam = seamFigures(composite, stillSet.frames[0].image, inp.stage, stillSet.viewport, stillSet.background, undefined, inp.parts.scene !== undefined);
        const placed = resolvePlacedAlpha(basePlacements(inp.parts, rigSlotOrder), inp.partsDir);
        const basePopulation = createSeamPopulation(placed, inp.parts.rig_size, canonicalSet.viewport);
        seam = seamFigures(composite, canonicalSet.frames[0].image, inp.stage, canonicalSet.viewport, canonicalSet.background, undefined, inp.parts.scene !== undefined, undefined, true, basePopulation.observe);
        seamScope = { mode: 'source-grid/base', domain, denominator_px: canonicalDenominator(seam), auto_frame_raw: seamReading(autoSeam, stillSet.viewport), whole: seamReading(seam, canonicalSet.viewport), population: basePopulation.finish() };
        const baseRows = basePopulation.rows(seam);
        seamScope.whole_pairs = baseRows.map(({ row: { picture: _picture, ...raw } }) => raw);
        if (seamPairsAsked || seamFails(round3(seam.mean), seam.over40, 1)) {
          const split = baseRows;
          mkdirSync(seamDir, { recursive: true });
          for (const { row, pixels } of split) writePng(join(out, row.picture), seamPicture(canonicalSet.frames[0].image, row, pixels));
          seamPairs = split.map((x) => x.row);
        }
        if (set !== undefined || allSets) {
          const baseSupport = seamSupport(join(stillDir, 'build'), join(stillDir, 'rig.json'), canonicalSet, placed, seamStacks, inp.stage);
          for (const { alt, reference, dir: setDir } of staged) {
            const asr = rigc(['render', '--candidate', join(setDir, 'build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(setDir, 'render')]);
            if (asr.status !== 0) refuseIfAny(rigcFailed(`render (the setup-pose still of set "${alt.name}")`, asr, asr.out.split('\n').filter((l) => l.includes('FAIL'))));
            const altStillSet = readFrameSet(join(setDir, 'render'));
            if (keepStills) retainCheckRender(join(setDir, 'render'), join(out, 'setup_still_auto', diagnosticSegment(alt.name)));
            const altComposite = flatCompositeForSet(inp.parts, reference, inp.partsDir, altStillSet.background, rigSlotOrder);
            const altCanonical = canonical(join(setDir, 'build'), join(setDir, 'seam'));
            if (keepStills) retainCheckRender(join(setDir, 'seam'), join(keptDir, diagnosticSegment(alt.name)));
            const altPlaced = resolvePlacedAlpha(setPlacements(inp.parts, reference, rigSlotOrder), inp.partsDir);
            const altSupport = seamSupport(join(setDir, 'build'), join(setDir, 'rig.json'), altCanonical, altPlaced, seamStacks, inp.stage);
            const effects = seamEffectSelection(baseSupport, altSupport);
            const autoAltSeam = seamFigures(altComposite, altStillSet.frames[0].image, inp.stage, altStillSet.viewport, altStillSet.background, undefined, alt.scene !== undefined);
            const population = createSeamPopulation(altPlaced, inp.parts.rig_size, altCanonical.viewport, effects.mask);
            const wholeAltSeam = seamFigures(altComposite, altCanonical.frames[0].image, inp.stage, altCanonical.viewport, altCanonical.background, undefined, inp.parts.scene !== undefined, undefined, true, population.observe);
            const altSeam = seamFigures(altComposite, altCanonical.frames[0].image, inp.stage, altCanonical.viewport, altCanonical.background, undefined, inp.parts.scene !== undefined, effects.mask, true);
            const wholeRows = population.rows(wholeAltSeam);
            const altScope: SeamScope = {
              mode: 'source-grid/affected-set', domain, denominator_px: canonicalDenominator(altSeam), population: population.finish(),
              auto_frame_raw: seamReading(autoAltSeam, altStillSet.viewport), whole: seamReading(wholeAltSeam, altCanonical.viewport), effects: effects.reasons, changes: effects.changes,
              ...((baseSupport.unavailable ?? altSupport.unavailable) === undefined ? {} : { unavailable: baseSupport.unavailable ?? altSupport.unavailable }),
              // Raw rows retain every original field except an unwritten picture.
              whole_pairs: wholeRows.map(({ row: { picture: _picture, ...raw } }) => raw),
              pairs: wholeRows.map(({ row, pixels }) => {
                const affected = pixels.filter(q => effects.mask[q] !== 0).length;
                const reasons: Partial<SeamEffects['reasons']> = {};
                for (const q of pixels) { const reason = SEAM_EFFECT_REASONS[effects.cellReasons[q]]; reasons[reason] = (reasons[reason] ?? 0) + 1; }
                const subjects = row.parts.filter(p => p !== SEAM_NO_ART);
                return { ...checkRow('seam_scope.pairs', subjects.length === 0 ? 'rig' : subjects.length === 1 ? 'part' : 'pair', false, subjects), parts: row.parts, whole_px_over_40: row.px_over_40, affected_px_over_40: affected, inherited_px_over_40: row.px_over_40 - affected, reasons };
              }),
            };
            const altMean = round3(altSeam.mean);
            const altScale = 1;
            const altFailed = seamFails(altMean, altSeam.over40, altScale);
            if (altFailed) {
              const hint = armSplitSetHint(inp.parts, alt);
              if (hint !== null) setHints.set(alt.name, hint);
            }
            let altPairs: SeamPairRow[] | null = null;
            if (seamPairsAsked || altFailed) {
              const split = population.rows(altSeam);
              const altSeamDir = join(seamDir, diagnosticSegment(alt.name));
              mkdirSync(altSeamDir, { recursive: true });
              for (const { row, pixels } of split) {
                row.picture = `${SEAM_DIR}/${diagnosticSegment(alt.name)}/${basename(row.picture)}`;
                writePng(join(out, row.picture), seamPicture(altCanonical.frames[0].image, row, pixels));
              }
              altPairs = split.map((x) => x.row);
            }
            setsFigures[alt.name] = {
              render_px: `${altCanonical.viewport.pixelWidth}x${altCanonical.viewport.pixelHeight}`,
              seam_mean: altMean,
              seam_px_over_40: altSeam.over40,
              seam_px_over_80: altSeam.over80,
              seam_frame_scale: altScale,
              seam_scope: altScope,
              ...(altSeam.border === null ? {} : { seam_border: { frame_px_left_out: altSeam.border.framePx, px_over_40_left_out: altSeam.border.over40 } }),
              ...(altPairs === null ? {} : { seam_pairs: altPairs }),
              RECOMPOSITE_HOLES: altHolesLine(inp.parts, alt),
              PASS: !altFailed,
            };
          }
        }
      }
      if (inp.source !== null) {
        // The same pose with every slot tinted black, built with the same animations so rigc fits the same grid.
        writeFileSync(join(stillDir, BLACK_RIG), JSON.stringify(blackRig(stillRig)));
        const kb = rigc(['build', '--rig', join(stillDir, BLACK_RIG), '--motion', join(stillDir, 'motion.json'), '--out', join(stillDir, 'black_build'), '--profile', 'spine']);
        if (kb.status !== 0) refuseIfAny(rigcFailed('build (the setup-pose still, every slot tinted black)', kb, buildGateLines(kb.out)));
        const kr = rigc(['render', '--candidate', join(stillDir, 'black_build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(stillDir, 'black')]);
        if (kr.status !== 0) refuseIfAny(rigcFailed('render (the setup-pose still, every slot tinted black)', kr, kr.out.split('\n').filter((l) => l.includes('FAIL'))));
        const blackSet = readFrameSet(join(stillDir, 'black'));
        if (!sameViewport(stillSet.viewport, blackSet.viewport) || stillSet.background.join(',') !== blackSet.background.join(',')) {
          refuseIfAny([
            {
              code: 'CHECK_SOURCE_GRID',
              object: 'the black-tinted setup-pose still',
              detail: `is on ${JSON.stringify(blackSet.viewport)} over ${JSON.stringify(blackSet.background)}; the setup-pose still is on ${JSON.stringify(stillSet.viewport)} over ${JSON.stringify(stillSet.background)}, and the coverage is read pixel for pixel between the two`,
            },
          ]);
        }
        const srcr = sourceInRig(inp.source.painting, inp.stage.width, inp.stage.height);
        const fig = sourceFigures(stillSet.frames[0].image, blackSet.frames[0].image, stillSet.viewport, stillSet.background, inp.stage, srcr);
        sourceRead = sourceLine(fig, inp.source.painting, inp.stage, stillSet.viewport);
      }
      if (full !== null) {
        const H = full.parts.rig_size[1];
        const blinkSkip = readingSkip('BLINK_NO_HOLE');
        if (eyes.length === 0) blink = blinkSkip(`no part comes from a See-through ${tagWords(EYE_TAGS)} layer, so there is no eye to look behind`, 'no-eye-parts');
        else if (shut.length === 0) blink = blinkSkip(`no idle "scaley" track on the bones of ${quoteParts(eyes)} goes below its first key, so the idle has no blink`, 'no-blink-track');
        else {
          const br = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', BLINK_ANIMATION, '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(stillDir, 'blink')]);
          if (br.status !== 0) refuseIfAny(rigcFailed(`render (the setup pose with the eyes shut, "${BLINK_ANIMATION}")`, br, br.out.split('\n').filter((l) => l.includes('FAIL'))));
          blink = blinkLine(full, eyes, shut, stillSet, readFrameSet(join(stillDir, 'blink')), idle as FrameSet, H, problems);
          if (blink.status === 'SKIP') skipReasons.BLINK_NO_HOLE = 'no-reading';
        }
      }
    } finally {
      rmSync(stillDir, { recursive: true, force: true });
    }
  }

  // Issue #942: the boundary colour step against the rig's own pieces, on the gated build, only when declared.
  const boundaryDeclared = reqFile?.boundary_colour;
  const boundaryColour = boundaryDeclared === undefined || inp.parts === null || inp.idleDuration === null ? null
    : measureBoundaryColour(officialRenderer(), { build: buildDir, stage: inp.stage, parts: inp.parts, partsDir: inp.partsDir, imagesDir: typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : join(inp.rigDir, 'images'), rig: inp.rig, fps: IDLE_FPS }, boundaryDeclared, problems);
  // Read the same accepted build and full seam render. Until active-world and
  // alternate-skin pose binding is implemented, those modes are named unread.
  const behindUnsupported = [
    ...(env === null ? [] : ['--environment active-world pose binding is not measured']),
    ...(set === undefined ? [] : ['--set skin binding is not measured']),
    ...(allSets ? ['--all-sets skin binding is not measured'] : []),
  ];
  let behindSeams: BehindSeamsMeasured | null = null;
  if (behindDeclared !== undefined) {
    const turnDir = join(out, '_behind_seams_turn');
    let turnScratch = false;
    let turnBuild: { build?: string; reason?: string } | undefined;
    try {
      const active = behindDeclared.threshold !== undefined || behindDeclared.pairs?.some(p => p.threshold !== undefined) === true;
      if (behindDeclared.turn === true && active && behindUnsupported.length === 0) {
        const animations = behindTurnAnimations(inp.rig);
        if (Object.keys(animations).length > 0) {
          const original = inp.motion.animations;
          if (original === null || typeof original !== 'object' || Array.isArray(original)) turnBuild = { reason: 'turn copy requires the accepted motion animation record' };
          else if (Object.keys(animations).some(name => Object.hasOwn(original, name))) turnBuild = { reason: 'turn sample animation name collides with an accepted animation; no animation is replaced' };
          else {
            try {
              turnScratch = true;
              rmSync(turnDir, { recursive: true, force: true });
              mkdirSync(turnDir, { recursive: true });
              const images = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : inp.rig.images;
              // Keep setup, constraints and sliders; append only the pose timelines.
              writeFileSync(join(turnDir, 'rig.json'), JSON.stringify({ ...inp.rig, images }));
              writeFileSync(join(turnDir, 'motion.json'), JSON.stringify({ ...inp.motion, animations: { ...original, ...animations } }));
              const build = join(turnDir, 'build');
              const built = rigc(['build', '--rig', join(turnDir, 'rig.json'), '--motion', join(turnDir, 'motion.json'), '--out', build, ...packedBuildArgs(mode)]);
              const errors = buildGateLines(built.out).filter(line => line.includes('FAIL') || line.includes('compile error'));
              const detail = (errors.length > 0 ? errors.join('; ') : built.out.trim() || 'no gate diagnostic returned').slice(0, 1200);
              turnBuild = built.status === 0 ? { build } : { reason: `gated turn copy build refused (exit ${built.status}): ${detail}; no turn sample is available` };
            } catch (e) { turnBuild = { reason: `gated turn copy unavailable: ${e instanceof Error ? e.message : String(e)}` }; }
          }
        }
      }
      const behindSlotOrder = (Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((sl) => String(sl.name));
      behindSeams = measureBehindSeams(officialRenderer(), {
        build: buildDir, rig: inp.rig, pairs: behindPairs, stockDir: behindStockDir, fps: IDLE_FPS,
        recomposite: inp.parts === null ? null : { stage: inp.stage, raster: flatComposite(inp.parts, inp.partsDir, [255, 255, 255, 255], behindSlotOrder) },
        ...(turnBuild === undefined ? {} : { turnBuild }),
        ...(behindUnsupported.length === 0 ? {} : { unsupported: behindUnsupported.join('; ') }),
      }, behindDeclared, problems);
    } finally {
      if (turnScratch) rmSync(turnDir, { recursive: true, force: true });
    }
  }

  // Issue #1473: recorded-hidden and undecided source texels the poses show, where a part carries a map or a limit is declared.
  const exposureDeclared = reqFile?.source_exposure;
  const sourceExposure = exposureDeclared === undefined && !hasSourceStateMaps(inp.parts) ? null
    : measureSourceExposure(officialRenderer(), { build: buildDir, stage: inp.stage, parts: inp.parts, partsDir: inp.partsDir, imagesDir: typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : join(inp.rigDir, 'images'), rig: inp.rig, fps: IDLE_FPS }, exposureDeclared, problems);

  // Issue #1634: setup seam transmission over shared normal-blend pair edges, only when a painting is registered on the setup grid.
  const seamTransmission = observeSetupSeamTransmission(buildDir, inp, reqFile?.setup_painting !== undefined);

  // 5. the scene's declared requirements (issue #93), only under --requirements
  const reqProblems: Problem[] = [];
  const reqBlock = reqFile === null || reqRecord === null ? null : { file: reqRecord, ...measureRequirements(inp, reqFile, buildDir, out, rigc, reqProblems, seams ?? new Map(), measured) };

  const composedList = inp.composedCharacters ?? [];
  let characterReports: ComposedCharacterReport[] | undefined;
  let charactersMap: Record<string, ComposedCharacterCheckFigures> | undefined;
  let composedSeamFrameScale: number | null = null;
  const composedProblems: Problem[] = [];
  if (composedList.length > 0) {
    const composedRes = runComposedCharacters({
      characters: composedList,
      inp,
      out,
      buildDir,
      pack,
      mode,
      rigc,
      measured,
      env,
      idle,
      reqFile,
      seams,
      seamPairsAsked,
      seamRequired,
      motionCellEvidence,
      keepStills,
    });
    characterReports = composedRes.reports;
    charactersMap = composedRes.charactersMap;
    composedProblems.push(...composedRes.problems);
    seam = composedRes.seam;
    seamViewport = composedRes.seamViewport;
    composedSeamFrameScale = composedRes.seamFrameScale;
    seamScope = composedRes.seamScope;
    seamPairs = composedRes.seamPairs;
    breath = composedRes.breath;
    blink = composedRes.blink;
    tip = composedRes.tip;
    still = composedRes.still;
    level = composedRes.level;
    stress = composedRes.stress;
    limbs = composedRes.limbs;
    sweep = composedRes.sweep;
    for (const [k, v] of composedRes.sweepSteps) sweepSteps.set(k, v);
    motionSeam = composedRes.motionSeam;
    physics = composedRes.physics;
    sourceRead = composedRes.sourceRead;
    Object.assign(skipReasons, composedRes.skipReasons);
    const allDeclaredPairKeys = new Set(characterReports.flatMap(cr => cr.motionSeam.pairs.map(p => [p.a, p.b].sort().join('|'))));
    figureOpenings = readFigurePairOpenings(buildDir, animationNames, allDeclaredPairKeys, IDLE_FPS);
  }

  const skipped: { loop?: string; seam?: string } = {};
  if (inp.noIdle !== null) skipped.loop = inp.noIdle;
  else if (loopSeamEvidence === null && loop !== null && loop.max === LOOP_MAX_BAR && loopPhysics !== null && loopPhysics.length > 0) {
    skipped.loop = `physics-on idle frames not measured; ${loopPhysics.length} physics constraint(s) omitted`;
  }
  if (inp.noParts !== null) skipped.seam = inp.noParts;
  const recordedEnv: CheckEnvironment | null = env === null ? null : { ...env, path: argvPathFromOut(env.path, outDir, process.cwd()) };
  const visibleSway = visibleSwayRequest === undefined || visibleSwayTarget === undefined ? undefined
    : measureVisibleSway(inp, buildDir, modelSha256, idleDir, idle, visibleSwayRequest, visibleSwayTarget);
  const readings: Omit<CheckFigures, 'spec' | 'bar_outcomes' | 'build' | 'PASS'> = {
    gate_spine_html_green: htmlGreen,
    rigc_entry: rigcEntry,
    pack_mode: { page_edges: mode.pageEdges, pack_shape: mode.packShape, ...(pageSize === undefined ? {} : { page_size: pageSize }) },
    ...(recordedEnv === null ? {} : { environment: recordedEnv }),
    loop_max_diff: loop === null ? null : loop.max,
    ...(loopPhysics === null ? {} : { loop_physics: loopPhysics.map(row => ({ ...row, ...checkRow('loop_physics', 'rig', false, []) })) }),
    ...(loopSeamEvidence === null ? {} : { loop_seam: loopSeamEvidence }),
    ...(visibleSway === undefined ? {} : { visible_sway: visibleSway }),
    seam_mean: seam === null ? null : round3(seam.mean),
    seam_px_over_40: seam === null ? null : seam.over40,
    seam_px_over_80: seam === null ? null : seam.over80,
    seam_frame_scale: seam === null || seamViewport === null ? null : (composedList.length > 0 ? (composedSeamFrameScale ?? round6(seamViewport.scale)) : round6(seamViewport.scale)),
    ...(seamScope === undefined ? {} : { seam_scope: seamScope }),
    ...(seam === null || seam.border === null ? {} : { seam_border: { frame_px_left_out: seam.border.framePx, px_over_40_left_out: seam.border.over40 } }),
    ...(seamPairs === null ? {} : { seam_pairs: seamPairs }),
    BREATH_VISIBLE: breath,
    BLINK_NO_HOLE: blink,
    CHAIN_LAG: chain,
    TIP_OVER_ROOT: tip,
    STILL_REGIONS_DARK: still,
    TEXTURE_STRETCH: stretch,
    ...(sliderStretch === undefined ? {} : { slider_stretch: sliderStretch }),
    ...(folds === null ? {} : { [FOLD_LINE]: folds }),
    ...(level === null ? {} : { [LEVEL_LINE]: level }),
    ...(stress === null ? {} : { [STRESS_LINE]: stress }),
    ...(limbs === null ? {} : { [LIMB_LINE]: limbs }),
    ...(sweep === null ? {} : { [SWEEP_LINE]: sweep }),
    ...(motionSeam.pairs.length === 0 && motionSeam.roots === undefined && motionSeam.required === undefined ? {} : { [MOTION_SEAM_LINE]: motionSeam }),
    ...(stripped === null || idle === null ? {} : { [CLOTH_LINE]: cloth }),
    ...(physics.status === 'SKIP' ? {} : { [PHYSICS_CONTRIBUTES_LINE]: physics }),
    RECOMPOSITE_HOLES: composedList.length > 0 ? characterReports![0].figures.RECOMPOSITE_HOLES : inp.parts === null ? { status: 'SKIP', reason: inp.noParts ?? '' } : holesLine(inp.parts),
    ...(figureOpenings.status === 'SKIP' ? {} : { figure_openings: figureOpenings }),
    ...(sourceRead === null ? {} : { [SOURCE_LINE]: sourceRead }),
    ...(windBandRead === null ? {} : { [WIND_BAND_LINE]: windBandRead }),
    ...(Object.keys(skipped).length === 0 ? {} : { skipped }),
    ...(Object.keys(setsFigures).length === 0 ? {} : { sets: setsFigures }),
    ...(partSupport === null ? {} : { [COINCIDE_LINE]: partSupport }),
    ...(seamTransmission === null ? {} : { [SETUP_SEAM_TRANSMISSION_LINE]: seamTransmission }),
    ...(config === undefined ? {} : { config }),
    ...(artJoints === null ? {} : { [ART_JOINT_LINE]: artJoints }),
    ...(setupPainting === null ? {} : { [SETUP_PAINTING_LINE]: setupPainting }),
    ...(boundaryColour === null ? {} : { [BOUNDARY_COLOUR_LINE]: boundaryColour }),
    ...(behindSeams === null ? {} : { [BEHIND_SEAM_LINE]: behindSeams }),
    ...(sourceExposure === null ? {} : { [SOURCE_EXPOSURE_LINE]: sourceExposure }),
    ...(cutMaterial === null ? {} : { [CUT_MATERIAL_LINE]: cutMaterial }),
    ...(reqBlock === null ? {} : { requirements: reqBlock }),
    ...(charactersMap === undefined ? {} : { characters: charactersMap }),
  };
  const barProblems: Problem[] = [];
  if (!htmlGreen) barProblems.push(...rigcFailed(packedBuildLabel(mode), build, gateHtml));
  if (loop !== null && idle !== null && loopSet !== null && loop.max !== LOOP_MAX_BAR) {
    const last = idle.frames[idle.frames.length - 1];
    barProblems.push({
      code: 'CHECK_LOOP_CLOSES',
      object: `idle frame f0000.png vs ${last.name} (t = ${idle.duration}s)${loopPhysics === null ? '' : ', its physics constraint(s) left out'}`,
      detail: `max |d| ${loop.max}/255, first at pixel ${loop.x},${loop.y} of ${loopSet.viewport.pixelWidth}x${loopSet.viewport.pixelHeight}; ${LOOP_MAX_BAR} is required — the idle's last key must equal its first`,
    });
  }
  if (composedList.length === 0 && readings.seam_mean !== null && readings.seam_px_over_40 !== null && readings.seam_frame_scale !== null && seamFigureFailed(readings)) {
    const worst = seamPairs === null || seamPairs.length === 0 ? null : seamPairs[0];
    barProblems.push({
      code: 'CHECK_SEAM_WITHIN_BAR',
      object: 'the source-grid setup-pose render vs the flat composite of parts/ (base, judged once)',
      detail:
        `mean |d| ${readings.seam_mean}/255 and ${readings.seam_px_over_40} frame px over ${SEAM_PX_LEVEL} (${readings.seam_px_over_80} over ${SEAM_PX_LEVEL_HIGH}) at frame scale ${readings.seam_frame_scale}, ${seamRigPxText(readings.seam_px_over_40, readings.seam_frame_scale)} rig px (the count / s²); mean <= ${SEAM_MEAN_BAR.toFixed(1)} and <= ${SEAM_PX_BAR} rig px over ${SEAM_PX_LEVEL} are required` +
        (worst === null
          ? `; no pixel is over ${SEAM_PX_LEVEL}, so the mean alone fails and there is no pair to name`
          : `; worst of ${(seamPairs as SeamPairRow[]).length} pair(s): ${seamPairText(worst)} — every pair is a \`seam pair\` line above and a row of check.json's seam_pairs`),
    });
  }
  for (const [setName, setFig] of Object.entries(setsFigures)) {
    if (!setFig.PASS) {
      const worst = setFig.seam_pairs === undefined || setFig.seam_pairs.length === 0 ? null : setFig.seam_pairs[0];
      barProblems.push({
        code: 'CHECK_SEAM_WITHIN_BAR',
        object: `the source-grid setup-pose render of set "${setName}" vs the flat composite of parts/ (affected cells only, base denominator retained)`,
        detail:
          `mean |d| ${setFig.seam_mean}/255 and ${setFig.seam_px_over_40} frame px over ${SEAM_PX_LEVEL} (${setFig.seam_px_over_80} over ${SEAM_PX_LEVEL_HIGH}) at frame scale ${setFig.seam_frame_scale}, ${seamRigPxText(setFig.seam_px_over_40, setFig.seam_frame_scale)} rig px (the count / s²); mean <= ${SEAM_MEAN_BAR.toFixed(1)} and <= ${SEAM_PX_BAR} rig px over ${SEAM_PX_LEVEL} are required` +
          (worst === null
            ? `; no pixel is over ${SEAM_PX_LEVEL}, so the mean alone fails and there is no pair to name`
            : `; worst of ${(setFig.seam_pairs as SeamPairRow[]).length} pair(s): ${seamPairText(worst)}`) +
          (setHints.get(setName) ?? ''),
      });
    }
  }
  const rank = (q: Problem): number => JUDGEMENT_LINES.findIndex((n) => q.code === `CHECK_${n}`);
  problems.sort((a, b) => rank(a) - rank(b));
  problems.unshift(...barProblems);
  problems.push(...composedProblems, ...cutMaterialProblems, ...foldProblems, ...levelProblems, ...stressProblems, ...limbProblems, ...sweepProblems, ...motionRootProblems, ...reqProblems);
  const baseBarOutcomes = checkBarOutcomes(readings, skipReasons, stretchFailedWithoutReading);
  const finalBarOutcomes: CheckBarOutcomes = characterReports === undefined
    ? baseBarOutcomes
    : mergeComposedBarOutcomes(baseBarOutcomes, characterReports);
  const figures: CheckFigures = {
    spec: CHECK_SPEC,
    bar_outcomes: finalBarOutcomes,
    build: { model_sha256: modelSha256 },
    ...readings,
    PASS: problems.length === 0,
  };
  if (previewIdle) rmSync(idleDir, { recursive: true, force: true });
  const publishCheck = (): void => {
    publishMotionSeamCells(out, motionSeam.required, motionCellEvidence, () => write('check.json', serializeCheckRows(figures)));
    if (motionSeam.required?.cells !== undefined) written.push(MOTION_CELLS_FILE);
  };
  if (motionSeam.worlds === undefined) publishCheck();
  else publishMotionSeamWorlds(out, seamMotionDir, motionSeam.worlds, publishCheck);
  const extremes = omitExtremes ? [] : renderExtremes(buildDir, out, animationNames, idle === null ? extremesFrames : readJson(join(idleDir, 'frames.json'), []), extremesFrames, measured);
  if (existsSync(join(out, 'extremes'))) written.push('extremes/');
  const bars: CheckReport['bars'] = { measured: ['gate'], skipped: [] };
  const tally = (bar: string, reason: string | null): void => {
    if (reason === null) bars.measured.push(bar);
    else bars.skipped.push({ bar, reason });
  };
  const noPartsBars: Array<{ bar: CheckBarId; reason: string }> = [];
  tally('loop', skipped.loop ?? null);
  tally('seam', skipped.seam ?? null);
  for (const n of JUDGEMENT_LINES) {
    const l = figures[n];
    tally(n, l.status === 'SKIP' ? l.reason : null);
  }
  // Issues #320, #333: the fold bar is counted where it is written — on every rig whose motion holds an animation.
  if (folds !== null) tally(FOLD_LINE, null);
  if (cutMaterial !== null) tally(CUT_MATERIAL_LINE, null);
  if (artJoints !== null) tally(ART_JOINT_LINE, artJoints.status === 'SKIP' ? (artJoints.reason ?? 'no declared limit') : null);
  if (setupPainting !== null) tally(SETUP_PAINTING_LINE, setupPainting.status === 'SKIP' ? (setupPainting.reason ?? 'no declared limit') : null);
  if (boundaryColour !== null) tally(BOUNDARY_COLOUR_LINE, null);
  if (behindSeams !== null) tally(BEHIND_SEAM_LINE, behindSeams.status === 'SKIP' ? 'HOLE: no complete authored threshold reading; not a pass' : null);
  if (sourceExposure !== null) tally(SOURCE_EXPOSURE_LINE, sourceExposure.status === 'REPORTED' ? 'no declared limit; a measurement, never a pass' : null);
  // Issue #348: the level bar where it is written; a line whose every foot no frame posed says SKIP and is not measured.
  if (level !== null) tally(LEVEL_LINE, level.status === 'SKIP' ? (level.reason ?? '') : null);
  else if (inp.noParts !== null && finalBarOutcomes[LEVEL_LINE].status === 'SKIP' && finalBarOutcomes[LEVEL_LINE].reason === 'no-parts') {
    noPartsBars.push({ bar: LEVEL_LINE, reason: inp.noParts });
    tally(LEVEL_LINE, inp.noParts);
  }
  // Issue #347: the stress bar is counted where it is written — on every rig with a handwear part and an idle.
  if (stress !== null) tally(STRESS_LINE, stress.status === 'SKIP' ? stress.reason : null);
  else if (inp.noParts !== null && finalBarOutcomes[STRESS_LINE].status === 'SKIP' && finalBarOutcomes[STRESS_LINE].reason === 'no-parts') {
    noPartsBars.push({ bar: STRESS_LINE, reason: inp.noParts });
    tally(STRESS_LINE, inp.noParts);
  }
  // Issue #349: the limb bar where it is written; it reads rig.json, so it always measures.
  if (limbs !== null) tally(LIMB_LINE, null);
  else if (inp.noParts !== null && finalBarOutcomes[LIMB_LINE].status === 'SKIP' && finalBarOutcomes[LIMB_LINE].reason === 'no-parts') {
    noPartsBars.push({ bar: LIMB_LINE, reason: inp.noParts });
    tally(LIMB_LINE, inp.noParts);
  }
  // Issue #360: the range bar where it is written; a joint it cannot read fails, so it always measures.
  if (sweep !== null) tally(SWEEP_LINE, null);
  else if (inp.noParts !== null && finalBarOutcomes[SWEEP_LINE].status === 'SKIP' && finalBarOutcomes[SWEEP_LINE].reason === 'no-parts') {
    noPartsBars.push({ bar: SWEEP_LINE, reason: inp.noParts });
    tally(SWEEP_LINE, inp.noParts);
  }
  // Issue #941: the required bar never SKIPs (an unmeasured line or pair is its refusal), so it counts the line measured.
  if (motionSeam.required !== undefined) tally(MOTION_SEAM_LINE, null);
  else if (motionSeam.roots !== undefined) tally(MOTION_SEAM_LINE, motionSeam.roots.status === 'SKIP' ? (motionSeam.roots.reason ?? 'no body-root reading') : null);
  else if (inp.noParts !== null && finalBarOutcomes[MOTION_SEAM_LINE].status === 'SKIP' && finalBarOutcomes[MOTION_SEAM_LINE].reason === 'no-parts') {
    tally(MOTION_SEAM_LINE, inp.noParts);
  }
  return {
    figures,
    gateHtml,
    extremes,
    pack,
    packOpaque,
    idle: idle === null || loop === null ? null : { frames: idle.frames.length, fps: idle.fps, duration: idle.duration, lastIndex: idle.frames[idle.frames.length - 1].index, loopAt: { x: loop.x, y: loop.y } },
    loopPhysics: loopPhysics === null ? null : loopPhysicsLine(loopPhysics, stripped?.droppedAnimations),
    seamViewport,
    bars,
    problems,
    written,
    requirements: reqBlock,
    besideIdle: named,
    motionSeam,
    figureOpenings,
    cloth,
    physics,
    boundaryColour,
    behindSeams,
    ...(sweepSteps.size === 0 ? {} : { sweepSteps }),
    ...(windBandRead === null ? {} : { windBand: windBandRead }),
    ...(noPartsBars.length === 0 ? {} : { noPartsBars }),
    ...(characterReports === undefined ? {} : { characterReports }),
  };
  } finally {
    if (previewIdle) rmSync(idleDir, { recursive: true, force: true });
    rmSync(seamMotionDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// the scene's declared requirements (issue #93)
// ---------------------------------------------------------------------------

/** Where `check` writes the requirement renders, under `--out`: `as-declared/<animation-segment>/`, `released/<name-segment>/`, `full/<name-segment>/`. */
export const REQUIREMENTS_DIR = 'requirements';

/**
 * Issue #556, #1554: the requirements file a check read, first in `check.json`'s
 * `requirements` block — `path` relative to `check`'s `--out` directory by
 * {@link argvPathFromOut} (`<out>/check` under `build`), the sha256 of the
 * bytes read, and the file's top-level keys in its order, so a reader sees
 * what the file asked (a `not_swinging`, a `may_fold`) without opening it.
 */
export interface RequirementsFileRecord {
  path: string;
  sha256: string;
  keys: string[];
}

/** The {@link RequirementsFileRecord} of a file {@link readRequirements} has passed, read at `path` and recorded as `recorded`. */
export function requirementsFileRecord(path: string, recorded: string): RequirementsFileRecord {
  const bytes = readFileSync(resolve(path));
  const raw = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
  return { ...inputFileRecord(bytes, recorded), keys: Object.keys(raw) };
}

/**
 * An input file as `check.json` records it — the path as the caller wrote it,
 * never resolved, then the sha256 of the bytes read — in the order the
 * requirements record (issue #556) opens with; `build`'s `config` record
 * (issue #607) is this and nothing more.
 */
export interface InputFileRecord {
  path: string;
  sha256: string;
}

function requirementReaders() {
  return bindRequirements({
    REQUIREMENTS_DIR, aimLine, contactLine, declareConsumerDriven, edgeBonesText, followLine, forceMix, mutedLine,
    mutedOnly, placeTargets, rangeLine, requirementAnimations, requirementProblem, requirementsSummary, rigFacts,
    seamLine, stretchRequirementLine,
  });
}

export function preflightCheckPaths(animations: readonly string[], alternateSets: readonly string[], requirements: RequirementsFile | null, noExtremes = false): void {
  return requirementReaders().preflightCheckPaths(animations, alternateSets, requirements, noExtremes);
}

export function measureRequirements(inp: CheckInputs, file: RequirementsFile, buildDir: string, out: string, rigc: RigcRunner, problems: Problem[], seams: ReadonlyMap<string, readonly SeamPair[]> = new Map(), render: RigcRunner = rigc): Omit<RequirementsBlock, 'file'> {
  return requirementReaders().measureRequirements(inp, file, buildDir, out, rigc, problems, seams, render);
}

function judgementReaders() {
  return bindJudgements({
    FACE_FEATURE_TAGS, FACE_TAGS, FEET_TAGS, SWING_TAGS, TORSO_TAGS, blinkFigures, boxLabel, breathHeat,
    chainFigures, chainToward, chainsCarrying, crossingOf, frameBox, halfTravels, heatField, officialRenderer,
    partImageReference, partWorldBox, partsTagged, placedArt, regionHeat, scenePhrase, setupToFrame, stillReading,
    stillTolerance, sweptBox, tipRootBands, topmostIndex,
  });
}

export function holesLine(parts: PartsFile): ReportedLine {
  return judgementReaders().holesLine(parts);
}

export function altHolesLine(parts: PartsFile, alt: AlternatePartsRecord): ReportedLine {
  return judgementReaders().altHolesLine(parts, alt);
}

export function exceptionProblems(file: Pick<RequirementsFile, 'not_planted' | 'not_swinging' | 'rises' | 'rests' | 'path'>, parts: PartsFile | null, noParts: string | null): Problem[] {
  return judgementReaders().exceptionProblems(file, parts, noParts);
}

export function hangBone(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string): string | null {
  return judgementReaders().hangBone(rig, motion, part);
}

export function resolveVisibleSwaySubject(inp: Pick<CheckInputs, 'rig' | 'parts' | 'stage' | 'composedCharacters'>, request: VisibleSwayRequest, rises: readonly string[]) {
  return judgementReaders().resolveVisibleSwaySubject(inp, request, rises);
}

export function chainRootsBelowArtClause(
  rig: Record<string, unknown>, motion: Record<string, unknown>, part: Pick<PartRecord, 'name' | 'y' | 'h'>,
  stage: StageBox, setupBones: unknown,
): string | null {
  return judgementReaders().chainRootsBelowArtClause(rig, motion, part, stage, setupBones);
}

export function chainDirection(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string, origins: ReadonlyMap<string, SetupBone>): { toward: Toward; chains: string[] } | { none: string } {
  return judgementReaders().chainDirection(rig, motion, part, origins);
}

export function headBoneOf(inp: Pick<FullInputs, 'rig' | 'parts'>): HeadBone {
  return judgementReaders().headBoneOf(inp);
}

export function stillLine(
  inp: FullInputs,
  idle: FrameSet,
  geo: IdleGeometry | null,
  geometryPath: string,
  problems: Problem[],
  notPlanted: readonly string[] = [],
  skipped: ReadingSkip<'STILL_REGIONS_DARK'> = skip,
  forwardedNotPlanted?: Readonly<Record<string, string>>,
): JudgementLine {
  return judgementReaders().stillLine(inp, idle, geo, geometryPath, problems, notPlanted, skipped, forwardedNotPlanted);
}

export function chainLine(inp: Pick<CheckInputs, 'rig' | 'motion'>, problems: Problem[], declared: ChainRests = NO_CHAIN_RESTS): JudgementLine {
  return judgementReaders().chainLine(inp, problems, declared);
}

function textureReaders() {
  return bindTexture({
    contourRegionsOf, edgeBonesText, loadConfigWithBytes, officialRenderer, stretchFigures, stretchSeverity,
    weightStepText,
  });
}

export function contourBandText(
  rig: Record<string, unknown>,
  slot: string,
  attachment: string,
  edge: readonly number[],
  context?: WeightStepContext,
  slotParts?: ReadonlyMap<string, string>,
): string {
  return textureReaders().contourBandText(rig, slot, attachment, edge, context, slotParts);
}

export function measureTextureStretch(meshes: readonly MeshRest[], frames: readonly GeometryPose[]) {
  return textureReaders().measureTextureStretch(meshes, frames);
}

export function readSliderStretch(buildDir: string, bindings: readonly SliderStretchBinding[], provide?: SliderStretchProvider): SliderStretchBlock | undefined {
  return textureReaders().readSliderStretch(buildDir, bindings, provide);
}

export function stretchLine(geo: IdleGeometry | null, path: string, problems: Problem[], bound?: Pick<CheckInputs, 'rig' | 'motion'> & WeightStepContext, slotParts?: ReadonlyMap<string, string>, skipped: ReadingSkip<'TEXTURE_STRETCH'> = skip): JudgementLine {
  return textureReaders().stretchLine(geo, path, problems, bound, slotParts, skipped);
}

/** The compiler's `build-report/1` (`--report`) written beside `build/` on the primary packed compile (issue #1394). */
export const BUILD_REPORT_FILE = 'build-report.json';
