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
  PLACEMENT_BONE_NAME,
  isRecord,
  readJson,
  sidecarProblem,
  retainCheckRender,
  readFrameSet,
  rigToFrameMap,
  seamFigures,
  round3,
  round6,
  seamRigPx,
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
  type LevelReading,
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
  setupWorld,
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
  type MotionSeamRequired,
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
  numberArray,
  readGeometry,
  attachmentPoses,
  type StepBinding,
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
import { checkRow, checkSlotRow, checkSlotParts, serializeCheckRows } from './checkrow.ts';
import { readSetupFigureMask } from './setupfiguremask.ts';
import { readSetupBackdrop } from './setupbackdrop.ts';
import { COINCIDE_LINE, SETUP_SEAM_TRANSMISSION_LINE, type SetupSeamTransmissionReport, type SupportReport } from './coincide.ts';
import { observeSetupSeamTransmission, observeSupport } from './coincideio.ts';
import {
  SETUP_PAINTING_LINE,
  SETUP_PAINTING_UNCOVERED_WARNING,
  UNDECLARED_SETUP_PAINTING_REASON,
  setupPaintingBounds,
  setupPaintingLine,
  setupPaintingWarningCount,
  type SetupPainting,
  type SetupPaintingLine,
  type SetupPaintingObservation,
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
import { baseAnchorMoves, type AnchorRegion } from './baseanchor.ts';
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
import { poseSlider, readModel, underNoSkin } from '@rig-c/core/core';
import type { AttachmentRest, Candidate, EnvironmentStep, Viewport as RootCoverageViewport } from '@rig-c/core/render-shared';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { argvPathFromOut, diagnosticSegment, diagnosticSiblings } from './outputpaths.ts';
import { basename, delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { measureRecomposite, type RecompositeFigures, recompositeRecord, scenePhrase, sourceInRig, figureSilhouette } from './assemble.ts';
import { cropToSpineY, toBoneLocal } from './coords.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { framesInside, IDLE_FPS, TIME_SLACK } from './motion.ts';
import {
  blinkFigures,
  type GeometryPose,
  type MeshRest,
  blinkTracks,
  type ArtMask,
  type BoneWorld,
  boxLabel,
  crossingOf,
  type FrameMap,
  chainFigures,
  EYE_TAGS,
  eyeBones,
  FACE_FEATURE_TAGS,
  FACE_TAGS,
  FEET_TAGS,
  breathHeat,
  frameBox,
  heatField,
  partsTagged,
  type PosedTriangles,
  regionHeat,
  partWorldBox,
  type RigRegion,
  setupToFrame,
  stillReading,
  stillTolerance,
  type StretchAt,
  stretchFigures,
  stretchSeverity,
  sweptBox,
  SWING_TAGS,
  topmostIndex,
  TORSO_TAGS,
  halfTravels,
  tipRootBands,
  chainToward,
  type Toward,
  type WorldBox,
} from './instruments.ts';
import { type AlternatePartsRecord, FRONT_SUFFIX, partImageReference, type PartRecord, type PartsFile, readParts } from './parts.ts';
import { writtenShares, ARM_SPLIT_MIGRATION, poseRigBonesForDrawn, type RigBone, SETS_FILE } from './rig.ts';
import { type CharacterConfig, contourRegionsOf, ROOT_BONE, loadConfigWithBytes, type Point } from './config.ts';
import { GRID } from './contour.ts';
import { regionBandSite, regionWeight } from './localweights.ts';
import {
  type MayFold,
  requirementAnimations,
  aimLine,
  contactLine,
  declareConsumerDriven,
  followLine,
  forceMix,
  mutedLine,
  mutedOnly,
  placeTargets,
  type Poses,
  rangeLine,
  readRequirements,
  type RequirementLine,
  type RequirementsFile,
  type VisibleSwayRequest,
  requirementProblem,
  type RequirementsSummary,
  requirementsSummary,
  resolveRequirements,
  rigFacts,
  placedArt,
  seamOverMotionRequired,
  type PosedAttachment,
  resolveSeams,
  type SeamFrame,
  seamLine,
  type SeamPair,
  stretchRequirementLine,
} from './requirements.ts';

import { ENVIRONMENT_SPEC, environmentResponse } from '@rig-c/core/environment';

import { alphaComposite } from './raster/composite.ts';

import { readPng, writePng } from './raster/png.ts';
import { type Mask, newFloatImage, newRaster, type Raster } from './raster/types.ts';

import { type ScaleTranslate, warpAffine } from './raster/warp.ts';
import { edgeLength } from './length.ts';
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
  BREATH_TORSO_MEAN_FLOOR,
  BREATH_FEET_MAX_CEILING,
  BLINK_HOLE_BAR,
  BLINK_PATCH_LEVEL,
  CHAIN_LAG_MIN_STEP,
  TIP_RATIO_FLOOR,
  TIP_TRAVEL_FLOOR,
  TIP_REST_RATIO_CEILING,
  BLINK_ANIMATION,
  type ReadingSkip,
  tagWords,
  quoteParts,
  type Isolate,
  breathForwardedBlock,
  BREATH_ANIMATION,
  BREATH_SCRATCH,
  breathTracks,
  heldTrack,
  isBreathTrack,
  type BreathPair,
  type BreathPairRender,
  breathPairProblem,
  type TorsoBreath,
  type TipUnmeasuredReason,
  type TipExceptions,
  NO_TIP_EXCEPTIONS,
  TIP_INSTRUMENT,
  carrierFrame,
  carrierExcitation,
  type VisibleSwayReading,
  visibleSwayCentroidDelta,
  finishVisibleSway,
  swayRefusal,
  requireVisibleSwayThreshold,
  requireVisibleSwayModel,
  BREATH_PROPS,
  type SetupBone,
  type HeadBone,
  STILL_INSTRUMENT,
  idleDrivenSlots,
  idleSliderDrivenSlots,
  ridesOnly,
  type StillHalf,
  fmt3,
  chainStepDetail,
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
  TEXTURE_STRETCH_CEILING,
  type IdleGeometry,
  stretchAtText,
  type WeightStepContext,
  RIG_RUN_STAMP_FILE,
  RIG_RUN_STAMP_SPEC,
  CONTOUR_GRID_TOLERANCE,
  bandSiteLabel,
  bandTargetShare,
  SLIDER_STRETCH_RULE,
  type SliderStretchBinding,
  type SliderStretchProvider,
  type SliderStretchPeak,
  type SliderStretchRow,
  type SliderStretchBlock,
  sliderStretchBindings,
  sliderStretchRefusal,
  sliderSampleLabel,
  finiteSliderNumber,
  sliderDialGrid,
  type SliderPose,
  sliderMeshGeometry,
  type SliderMeshFacts,
  sliderMeshFacts,
  sliderLastPassingDial,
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
  RIGC_GEOMETRY_VERSION,
  type PageEdges,
  type PackShape,
  parsePageSize,
  type PackMode,
  DEFAULT_PACK_MODE,
  packedBuildArgs,
  packedBuildLabel,
  type RigcCall,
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
  COMPOSED_CHARACTER_BAR_IDS,
  type ComposedCharacterBarOutcomes,
  type ComposedCharacterCheckFigures,
  type ComposedCharacterReport,
  stripCharacterSlotPrefixForSeam,
  unplaceGeometryFile,
  aggregateCharacterBarOutcome,
  mergeComposedBarOutcomes,
  mergeMultiCharacterJudgementDeclarations,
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
  partIslandSlots,
  resolvePlacedAlpha,
  placedRigToFrameMap,
  frameToRigMap,
  placedFrameToRigMap,
  type SeamSupportUnavailable,
  SeamSupportError,
  seamSourceValue,
  seamDrawingSignature,
  seamImageSource,
  seamSourceAttachment,
  type SeamSupport,
  type SeamEffects,
  SEAM_EFFECT_REASONS,
  seamEffectSelection,
  type SeamStateBounds,
  type OfficialRenderer,
  seamUnionViewport,
  seamCanonicalViewport,
  SeamStacks,
  type SeamPlaced,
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
  SETUP_POSE_COVER,
  BLACK_RIG,
  blackRig,
  boxText,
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
  CLOTH_LINE,
  type ClothRow,
  type ClothLine,
  clothChains,
  clothRow,
  clothLine,
  type CheckEnvironment,
  environmentRefused,
  readCheckEnvironment,
  WIND_BAND_LINE,
  WIND_BAND_SCRATCH,
  type WindBandLine,
  readWindBand,
  resolveWindBand,
  measureWindBand,
  sig4,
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

/**
 * The motion heat map: frame 0 as grey, blended 0.6 toward a red channel
 * holding each pixel's largest per-channel change from frame 0 across all
 * frames. The grey is PIL's `convert("L")` (`(19595 R + 38470 G + 7471 B +
 * 0x8000) >> 16`) and the blend is PIL's `Image.blend` (`in1 + alpha * (in2 -
 * in1)` with alpha as float32, fused, truncated) — the reference's two calls,
 * measured byte-exact against the reference's own heat maps (ORACLE_check.md).
 */
export function motionHeat(frames: readonly Raster[]): Raster {
  const f0 = frames[0];
  const n = f0.width * f0.height;
  const d = heatField(frames);
  const alpha = Math.fround(0.6);
  // One rounding, to float32, of the exact `in1 + alpha * (in2 - in1)`: the
  // build of Pillow 12.2.0 measured here contracts the expression to a fused
  // multiply-add. Rounding the product first (two roundings) disagreed with it
  // on 33 of 256 values of in1 at in2 = 0; this form agrees on all 65,536
  // (in1, in2) pairs. The product and sum are exact in float64, so one fround
  // IS the fused result.
  const blend = (a: number, b: number): number => Math.trunc(Math.fround(a + alpha * (b - a)));
  const out = newRaster(f0.width, f0.height);
  for (let p = 0; p < n; p++) {
    const l = (f0.data[p * 4] * 19595 + f0.data[p * 4 + 1] * 38470 + f0.data[p * 4 + 2] * 7471 + 0x8000) >>> 16;
    out.data[p * 4] = blend(l, d[p]);
    out.data[p * 4 + 1] = blend(l, 0);
    out.data[p * 4 + 2] = blend(l, 0);
    out.data[p * 4 + 3] = 255;
  }
  return out;
}

export function basePlacements(parts: PartsFile, slotOrder?: readonly string[]): ReferencePlacement[] {
  return setPlacements(
    parts,
    {
      name: '',
      slots: {},
      records: [],
      ghost_px: {},
      recomposite: parts.recomposite ?? {
        mean_abs: 0,
        within_limit: 0,
        within_share: 1,
        error_limit: 0,
        error_px: 0,
        covered_alpha: 0,
        uncovered_error_px: 0,
        hole_count: 0,
        holes_listed: 0,
        holes: [],
      },
    },
    slotOrder,
  );
}

/**
 * The flat stack of parts over the background, in rig pixels: PIL's
 * `alpha_composite` of every part at its `x, y`, in parts.json order (with
 * multi-island explicit slots placed at their declared `slotOrder` positions
 * when `slotOrder` is supplied), over an opaque canvas of the render's own
 * background colour.
 */
export function flatComposite(parts: PartsFile, partsDir: string, background: readonly [number, number, number, number], slotOrder?: readonly string[]): Raster {
  const [W, H] = parts.rig_size;
  let canvas = newRaster(W, H);
  for (let i = 0; i < W * H; i++) canvas.data.set(background, i * 4);
  for (const p of resolvePlacedAlpha(basePlacements(parts, slotOrder), partsDir)) canvas = alphaComposite(canvas, p.image, p.x, p.y);
  return canvas;
}

/**
 * What an alternate set draws, in draw order (issues #454, #664): `parts.parts`
 * order, hidden slots skipped, covered slots drawn from `alt.records` at their
 * box, uncovered base slots at their base box. A part the set draws on its front
 * slot (`alt.front`) is drawn from its record although `alt.hides` names it (the
 * hide is its base slot's) — with `slotOrder`, the rig's final setup slot names,
 * right after the nearest part slot before `<part>_front` there; without it (or
 * with no such slot), in its own place, as the base slot would draw it. When
 * `slotOrder` names multi-island explicit slots (`<part>__island2..<part>__island<N>`),
 * each island's placement follows its declared slot position in `slotOrder`.
 */
export function setPlacements(parts: PartsFile, alt: AlternatePartsRecord, slotOrder?: readonly string[]): ReferencePlacement[] {
  const hides = new Set(alt.hides ?? []);
  const front = new Set(alt.front ?? []);
  const byName = new Map(alt.records.map((r) => [r.name, r]));
  const partNames = new Set(parts.parts.map((p) => p.name));
  // Each front part the slot order places -> the part it is drawn after.
  const after = new Map<string, string>();
  if (slotOrder !== undefined) {
    for (const p of front) {
      const at = slotOrder.indexOf(`${p}${FRONT_SUFFIX}`);
      for (let j = at - 1; j >= 0; j--) {
        if (partNames.has(slotOrder[j]) && !front.has(slotOrder[j])) {
          after.set(p, slotOrder[j]);
          break;
        }
      }
    }
  }
  const moved = [...after.keys()].sort((a, b) => (slotOrder as readonly string[]).indexOf(`${a}${FRONT_SUFFIX}`) - (slotOrder as readonly string[]).indexOf(`${b}${FRONT_SUFFIX}`));
  type PlacedIslandEntry = ReferencePlacement & { at: number };
  const inlineIslands = new Map<string, PlacedIslandEntry[]>();
  const beforeTarget = new Map<string | null, PlacedIslandEntry[]>();
  if (slotOrder !== undefined) {
    for (const p of parts.parts) {
      if (byName.has(p.name)) continue;
      const islandSlots = partIslandSlots(p.name, slotOrder);
      if (islandSlots.length <= 1) continue;
      const baseIdx = slotOrder.indexOf(p.name);
      for (let k = 1; k < islandSlots.length; k++) {
        const islSlot = islandSlots[k];
        if ((hides.has(p.name) && !front.has(p.name)) || hides.has(islSlot)) continue;
        const at = slotOrder.indexOf(islSlot);
        let reordered = at < baseIdx;
        if (!reordered) {
          for (let j = baseIdx + 1; j < at; j++) {
            if (partNames.has(slotOrder[j]) && !after.has(slotOrder[j])) {
              reordered = true;
              break;
            }
          }
        }
        const entry: PlacedIslandEntry = { name: islSlot, png: partImageReference(p).path, box: p, islandIndex: k, islandCount: islandSlots.length, at };
        if (!reordered) {
          const list = inlineIslands.get(p.name) ?? [];
          list.push(entry);
          inlineIslands.set(p.name, list);
        } else {
          let target: string | null = null;
          for (let j = at + 1; j < slotOrder.length; j++) {
            if (partNames.has(slotOrder[j]) && !after.has(slotOrder[j])) {
              target = slotOrder[j];
              break;
            }
          }
          const list = beforeTarget.get(target) ?? [];
          list.push(entry);
          beforeTarget.set(target, list);
        }
      }
    }
    for (const list of inlineIslands.values()) list.sort((a, b) => a.at - b.at);
    for (const list of beforeTarget.values()) list.sort((a, b) => a.at - b.at);
  }
  const out: ReferencePlacement[] = [];
  const pushIsland = ({ at: _at, ...pl }: PlacedIslandEntry): void => {
    out.push(pl);
  };
  const draw = (name: string, base: PartRecord): void => {
    if (hides.has(name) && !front.has(name)) return;
    const rec = byName.get(name);
    const islandSlots = rec === undefined ? partIslandSlots(name, slotOrder) : [name];
    if (islandSlots.length > 1) {
      out.push({ name, png: partImageReference(base).path, box: base, islandIndex: 0, islandCount: islandSlots.length });
      for (const isl of inlineIslands.get(name) ?? []) pushIsland(isl);
      return;
    }
    out.push({ name, png: rec === undefined ? partImageReference(base).path : partImageReference(rec, alt.name).path, box: rec ?? base });
  };
  const baseOf = new Map(parts.parts.map((p) => [p.name, p]));
  for (const p of parts.parts) {
    if (after.has(p.name)) continue;
    for (const isl of beforeTarget.get(p.name) ?? []) pushIsland(isl);
    draw(p.name, p);
    for (const m of moved) if (after.get(m) === p.name) draw(m, baseOf.get(m) as PartRecord);
  }
  for (const isl of beforeTarget.get(null) ?? []) pushIsland(isl);
  return out;
}

/**
 * Issue #671: why a set made before 1.37.0 can fail its seam after #490's arm
 * split. The set covers a side's sleeve (a part from `full:handwear-<s>`), and
 * the split made that side's `hand_<s>` / `drape_<s>` parts of their own, which
 * the set neither covers nor hides, so the base hand is drawn as well as the
 * hand inside the set's own sleeve art. Returns the hint for the set's seam
 * refusal, or null when nothing of the kind applies.
 */
export function armSplitSetHint(parts: PartsFile, alt: AlternatePartsRecord): string | null {
  const from = new Map(parts.parts.map((p) => [p.name, p.from]));
  const covered = new Set(Object.keys(alt.slots).map((n) => (n.endsWith(FRONT_SUFFIX) ? n.slice(0, -FRONT_SUFFIX.length) : n)));
  const hidden = new Set(alt.hides ?? []);
  const open: string[] = [];
  for (const side of ['r', 'l']) {
    if (![...covered].some((n) => from.get(n) === `full:handwear-${side}`)) continue;
    for (const p of parts.parts) {
      if ((p.from === `full:hand-${side}` || p.from === `full:drape-${side}`) && !covered.has(p.name) && !hidden.has(p.name)) open.push(p.name);
    }
  }
  if (open.length === 0) return null;
  return ` — the set covers a sleeve whose merged arm layer 1.37.0 split (issue #490), and it neither covers nor hides ${open.map((n) => `"${n}"`).join(', ')}, so the base draws ${open.length === 1 ? 'that part' : 'those parts'} beside the set's own art; a set made before 1.37.0 hides it: add ${open.map((n) => `"${n}"`).join(', ')} to the set's hides (see ${ARM_SPLIT_MIGRATION})`;
}

/** Expected placement from the authored rule and base, never the candidate alternate's offset. */
export function baseAnchoredReference(parts: PartsFile, alt: AlternatePartsRecord, rig: Record<string, unknown>, drawn?: Record<string, number>): AlternatePartsRecord {
  if (alt.base_anchor === undefined) return alt;
  const posed = setupWorld(stillRigForSet(rig, alt, drawn ?? alt.drawn));
  const slots = new Map((Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).map(s => [String(s.name), String(s.bone)]));
  const skins = isRecord(rig.skins) && isRecord(rig.skins.default) ? rig.skins.default : {};
  const source = new Map<string, AnchorRegion>(), base = new Map<string, AnchorRegion>();
  for (const record of alt.records) {
    const slot = (alt.front ?? []).includes(record.name) ? `${record.name}${FRONT_SUFFIX}` : record.name;
    const bone = slots.get(slot), frame = bone === undefined ? undefined : posed.get(bone);
    const list = skins[record.name], original = isRecord(list) ? list[record.name] : null;
    if (bone === undefined || frame === undefined) continue;
    const local = toBoneLocal(frame, record.x + record.w / 2 - parts.rig_size[0] / 2, cropToSpineY(record.y + record.h / 2, parts.rig_size[1]));
    source.set(record.name, { bone, x: local[0], y: local[1] });
    if (isRecord(original) && typeof original.x === 'number' && typeof original.y === 'number' && (original.type === undefined || original.type === 'region')) base.set(record.name, { bone, x: original.x, y: original.y });
  }
  const moves = baseAnchorMoves(alt.base_anchor, base, source, posed);
  return { ...alt, records: alt.records.map(record => {
    const move = moves.get(record.name);
    return move === undefined ? record : { ...record, x: record.x + move.world[0], y: record.y - move.world[1] };
  }) };
}

/**
 * The flat stack of parts for an alternate set (issue #454), in the order
 * {@link setPlacements} gives: with `slotOrder`, a front part (issue #664) is
 * stacked where its front slot draws it.
 */
export function flatCompositeForSet(parts: PartsFile, alt: AlternatePartsRecord, partsDir: string, background: readonly [number, number, number, number], slotOrder?: readonly string[]): Raster {
  const [W, H] = parts.rig_size;
  let canvas = newRaster(W, H);
  for (let i = 0; i < W * H; i++) canvas.data.set(background, i * 4);
  for (const p of resolvePlacedAlpha(setPlacements(parts, alt, slotOrder), partsDir)) canvas = alphaComposite(canvas, p.image, p.x, p.y);
  return canvas;
}

/**
 * The setup-pose rig spec with an alternate set applied (issues #454, #465):
 * hidden slots (and `<slot>_still` or `<slot>__island<k>` for any hidden or
 * covered slot) have no setup attachment, covered slots have `alt.slots[slot]`,
 * and when the set carries `drawn` bone rotations its bones are posed at those
 * world rotations so the throwaway still renders the alternate in the pose it
 * was painted in.
 */
export function stillRigForSet(
  rig: Record<string, unknown>,
  alt: AlternatePartsRecord,
  drawn: Readonly<Record<string, number>> | undefined = alt.drawn,
): Record<string, unknown> {
  const hides = new Set(alt.hides ?? []);
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).map((s) => {
    if (!isRecord(s) || typeof s.name !== 'string') return s;
    const stillBase = s.name.endsWith('_still') ? s.name.slice(0, -'_still'.length) : null;
    const islandMatch = /^(.+)__island[2-9]\d*$/.exec(s.name);
    const islandBase = islandMatch !== null ? islandMatch[1] : null;
    if (
      hides.has(s.name) ||
      (stillBase !== null && (hides.has(stillBase) || Object.hasOwn(alt.slots, stillBase))) ||
      (islandBase !== null && (hides.has(islandBase) || Object.hasOwn(alt.slots, islandBase)))
    ) {
      return { ...s, attachment: null };
    }
    if (Object.hasOwn(alt.slots, s.name)) return { ...s, attachment: alt.slots[s.name] };
    return s;
  });
  if (drawn === undefined || Object.keys(drawn).length === 0) return { ...rig, slots };
  const rawBones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).map((b) => ({
    name: String(b.name),
    ...(typeof b.parent === 'string' && b.parent !== '' ? { parent: b.parent } : {}),
    ...(typeof b.length === 'number' ? { length: b.length } : {}),
    ...(typeof b.rotation === 'number' ? { rotation: b.rotation } : {}),
    x: typeof b.x === 'number' ? b.x : 0,
    y: typeof b.y === 'number' ? b.y : 0,
    ...(typeof b.inherit === 'string' ? { inherit: b.inherit as RigBone['inherit'] } : {}),
  }));
  const stops = (Array.isArray(rig.stops) ? rig.stops : []).filter(isRecord).map((s) => ({
    links: Array.isArray(s.links) ? s.links.filter((l): l is string => typeof l === 'string') : [],
  }));
  const bones = poseRigBonesForDrawn(rawBones, drawn, stops);
  const out: Record<string, unknown> = { ...rig, bones, slots };
  if (isRecord(out.invariants)) {
    const { axes: _axes, ...rest } = out.invariants;
    if (Object.keys(rest).length > 0) out.invariants = rest;
    else delete out.invariants;
  }
  return out;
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

/** Observe the actual setup on the declared stage grid. No frame-zero motion,
 * fitted alignment, flat recomposite or duplicate core validation. */
export function measureSetupPainting(build: string, stage: StageBox, source: Raster, declared: SetupPainting, problems: Problem[], backdrop?: Raster, figureMask?: Uint8Array, slotParts?: ReadonlyMap<string, string>): SetupPaintingLine {
  const api = officialRenderer();
  const skeleton = join(build, 'skeleton.json'), atlas = join(build, 'skeleton.atlas');
  const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'), atlasDir: build, label: 'setup versus painting' }, { skeleton, atlas }, undefined);
  const pose = api.throughPoser(candidate.choice, p => api.sampleSetupPose(p, { geometry: true, texture: true })).value[0];
  if (pose === undefined || pose.pieces.some(p => 'source' in p)) {
    refuseIfAny([{ code: 'CHECK_SETUP_PAINTING_MEASURED', object: SETUP_PAINTING_LINE, detail: 'actual textured setup pieces are unavailable or include clipping; no guessed ownership is substituted' }]);
  }
  const W = stage.width, H = stage.height;
  if (!Number.isSafeInteger(W) || !Number.isSafeInteger(H) || W <= 0 || H <= 0) refuseIfAny([{ code: 'CHECK_SETUP_PAINTING_MEASURED', object: SETUP_PAINTING_LINE, detail: 'requires positive integer stage width/height for a native source-grid observation' }]);
  const vp = { minX: stage.x, minY: stage.y, maxX: stage.x + W, maxY: stage.y + H, scale: 1, width: W, height: H };
  const project = api.projector(vp), owners = new Int32Array(W * H).fill(-1);
  pose.pieces.forEach((piece, i) => api.rasterisePiece(api.pageFor(candidate.pages, piece), piece, project, vp, (x, y, _r, _g, _b, a) => { if (a > 0) owners[y * W + x] = i; }));
  // sourceInRig intentionally reads opaque RGB, discarding source alpha before
  // resizing. This optional comparison declares source-over the plate or white:
  // flatten at ORIGINAL source resolution first, so hidden RGB cannot reach
  // Lanczos taps or the figure silhouette. Do not change the legacy helper.
  const whiteSource = newRaster(source.width, source.height);
  for (let p = 0; p < source.width * source.height; p++) {
    for (let c = 0; c < 3; c++) whiteSource.data[p * 4 + c] = Math.round(source.data[p * 4 + c] * source.data[p * 4 + 3] / 255 + (backdrop?.data[p * 4 + c] ?? 255) * (1 - source.data[p * 4 + 3] / 255));
    whiteSource.data[p * 4 + 3] = 255;
  }
  const painting = sourceInRig(whiteSource, W, H);
  const setup = api.renderFrame(pose, candidate.pages, vp, [0, 0, 0, 0]);
  return setupPaintingLine(declared, painting, { width: W, height: H, data: new Uint8ClampedArray(setup.data) }, figureSilhouette(painting).data, owners, pose.pieces.map(p => p.slot), problems, backdrop === undefined ? undefined : sourceInRig(backdrop, W, H), figureMask, slotParts);
}

/** One decoder/poser lifetime per state; retain only finite bounds and identities, never atlas pages or rasters. */
export function seamStateBounds(build: string, state: string): SeamStateBounds {
  try {
    type Renderer = OfficialRenderer;
    const api = officialRenderer();
    if (['loadCandidate', 'throughPoser', 'sampleAnimation'].some(k => typeof api[k as keyof Renderer] !== 'function')) throw new Error('official posed-piece API unavailable');
    const skeleton = join(build, 'skeleton.json'), atlas = join(build, 'skeleton.atlas');
    const skeletonText = readFileSync(skeleton, 'utf8'), atlasText = readFileSync(atlas, 'utf8');
    const loaded = api.loadCandidate({ skeletonText, atlasText, atlasDir: build, label: 'setup seam union' }, { skeleton, atlas }, undefined);
    const frames = api.throughPoser(loaded.choice, poser => api.sampleAnimation(poser, 'still', STILL_FPS, { geometry: true })).value;
    if (frames.length === 0) throw new Error('no actual still frames');
    let bounds: SeamStateBounds['bounds'] = null, pieces = 0;
    const digest = createHash('sha256');
    for (const frame of frames) {
      if (!Number.isSafeInteger(frame.index) || !Number.isFinite(frame.time)) throw new Error('unreadable still identity');
      digest.update(JSON.stringify([frame.index, frame.time]));
      for (const piece of frame.pieces) {
        if (piece.world.length === 0 || piece.world.length % 2 !== 0 || !piece.world.every(Number.isFinite)) throw new Error('unreadable drawn vertices');
        pieces++;
        digest.update(JSON.stringify([piece.slot, piece.world, piece.tint]));
        for (let i = 0; i < piece.world.length; i += 2) {
          const x = piece.world[i], y = piece.world[i + 1];
          if (bounds === null) bounds = { minX: x, minY: y, maxX: x, maxY: y };
          else { bounds.minX = Math.min(bounds.minX, x); bounds.minY = Math.min(bounds.minY, y); bounds.maxX = Math.max(bounds.maxX, x); bounds.maxY = Math.max(bounds.maxY, y); }
        }
      }
    }
    return { ...checkRow('seam_scope.domain.states', 'rig', false, []), state, frames: frames.length, pieces, bounds,
      pose_sha256: digest.digest('hex') };
  } catch {
    refuseIfAny([{ code: 'CHECK_SEAM_DOMAIN', object: 'setup seam union state ' + JSON.stringify(state), detail: 'official selected candidate/still drawn-piece bounds are unavailable; no guessed or empty bounds are substituted' }]);
    throw new Error('unreachable');
  }
}

/**
 * Reference alpha uses the same 2x2 gather as seamPairRows. Actual support is
 * rasterised by the official renderer, never by a copied triangle algorithm.
 * Full ordered stacks retain third-party occlusion and gathering dependencies,
 * including translucent layers; unchanged names alone cannot establish inheritance.
 */
function seamSupport(build: string, rigPath: string, set: FrameSet, placed: readonly SeamPlaced[], stacks: SeamStacks, stage: StageBox): SeamSupport {
  const [W, H] = [set.viewport.pixelWidth, set.viewport.pixelHeight];
  const n = W * H;
  const support: SeamSupport = { reference: new Int32Array(n), posed: new Int32Array(n), referenceDepth: new Uint8Array(n), posedDepth: new Uint8Array(n), drawings: [] };
  const touched = new Int32Array(n);
  const map = rigToFrameMap(stage, stage.height, set.viewport);
  placed.forEach((p, i) => {
    const art = createHash('sha256').update(p.image.data).digest('hex');
    const shape = [p.x, p.y, p.image.width, p.image.height];
    const signature = JSON.stringify(['reference', p.name, shape, art]);
    support.drawings?.push({ scope: 'reference', name: p.name, identity: p.name, order: i, geometry: createHash('sha256').update(JSON.stringify(shape)).digest('hex'), art });
    for (let y = 0; y < p.image.height; y++) for (let x = 0; x < p.image.width; x++) {
      if (p.image.data[(y * p.image.width + x) * 4 + 3] === 0) continue;
      // Each integer source sample gathers its own and the next row/column.
      for (const v of [p.y + y - 1, p.y + y]) for (const u of [p.x + x - 1, p.x + x]) {
        if (u < 0 || v < 0 || u >= stage.width || v >= stage.height) continue;
        const fx = u + map.tx, fy = v + map.ty;
        if (fx < 0 || fy < 0 || fx >= W || fy >= H) continue;
        const q = fy * W + fx;
        if (touched[q] === i + 1) continue;
        touched[q] = i + 1;
        support.reference[q] = stacks.append(support.reference[q], signature);
        support.referenceDepth[q] = Math.min(255, support.referenceDepth[q] + 1);
      }
    }
  });
  let boundary: SeamSupportUnavailable = { code: 'RENDERER_API_UNAVAILABLE' };
  try {
    type Renderer = OfficialRenderer;
    const api = officialRenderer();
    if (['loadCandidate', 'throughPoser', 'sampleAnimation', 'pageFor', 'projector', 'rasterisePiece'].some(k => typeof api[k as keyof Renderer] !== 'function')) throw new SeamSupportError(boundary);
    boundary = { code: 'SOURCE_RIG_UNREADABLE' };
    const sourceRig: unknown = JSON.parse(readFileSync(rigPath, 'utf8'));
    if (!isRecord(sourceRig) || (sourceRig.images !== undefined && typeof sourceRig.images !== 'string')) throw new SeamSupportError(boundary);
    const imageHome = resolve(dirname(rigPath), typeof sourceRig.images === 'string' ? sourceRig.images : '.');
    boundary = { code: 'RASTER_READ_UNAVAILABLE' };
    const skeleton = join(build, 'skeleton.json'), atlas = join(build, 'skeleton.atlas');
    const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'), atlasDir: build, label: 'setup seam effects' }, { skeleton, atlas }, undefined);
    const pose = api.throughPoser(candidate.choice, p => api.sampleAnimation(p, 'still', STILL_FPS, { geometry: true })).value[0];
    boundary = { code: 'POSE_EXPORT_UNREADABLE' };
    const geometry: unknown = JSON.parse(readFileSync(join(set.dir, GEOMETRY_FILE), 'utf8'));
    const captured = isRecord(geometry) && Array.isArray(geometry.frames) ? geometry.frames[0] : null;
    if (pose === undefined || !isRecord(captured) || captured.index !== pose.index || captured.time !== pose.time || JSON.stringify(captured.attachments) !== JSON.stringify(pose.attachments)) throw new SeamSupportError({ code: 'POSE_MISMATCH' });
    const vp: RootCoverageViewport = { minX: set.viewport.x, minY: set.viewport.y, maxX: set.viewport.x + W, maxY: set.viewport.y + H, scale: 1, width: W, height: H };
    const project = api.projector(vp);
    pose.pieces.forEach((piece, i) => {
      if ('source' in piece) throw new SeamSupportError({ code: 'SOURCE_MAPPING_UNSUPPORTED', slot: piece.slot, feature: 'clipping' });
      const page = api.pageFor(candidate.pages, piece);
      const matches = pose.attachments?.filter(a => a.slot === piece.slot) ?? [];
      if (matches.length !== 1) throw new SeamSupportError({ code: 'POSE_ATTACHMENT_MISSING', slot: piece.slot });
      const posed = matches[0], identity = posed.attachment;
      const source = seamSourceAttachment(sourceRig, piece.slot, identity);
      boundary = { code: 'SOURCE_IMAGE_UNREADABLE', slot: piece.slot, attachment: identity };
      const imagePath = resolve(imageHome, String(source.image));
      const own = readPng(imagePath);
      const art = createHash('sha256').update(own.data).digest('hex');
      const signature = seamDrawingSignature({ slot: piece.slot, attachment: identity, source,
        image: { width: own.width, height: own.height, rgba_sha256: art }, vertices: posed.vertices, color: posed.color });
      // Reporting may name a global draw index; it never enters the signature.
      support.drawings?.push({ scope: 'posed', name: piece.slot, identity, order: i,
        geometry: createHash('sha256').update(JSON.stringify(seamSourceValue({ source: Object.fromEntries(Object.entries(source).filter(([key]) => key !== 'image')), vertices: posed.vertices, color: posed.color }))).digest('hex'), art, source_png_sha256: createHash('sha256').update(readFileSync(imagePath)).digest('hex') });
      boundary = { code: 'RASTER_READ_UNAVAILABLE', slot: piece.slot, attachment: identity };
      api.rasterisePiece(page, piece, project, vp, (x, y, _r, _g, _b, alpha) => {
        if (alpha <= 0) return;
        const q = y * W + x;
        // A mesh may emit more than one clipped triangle from the same drawing.
        if (touched[q] === -(i + 1)) return;
        touched[q] = -(i + 1);
        support.posed[q] = stacks.append(support.posed[q], signature);
        support.posedDepth[q] = Math.min(255, support.posedDepth[q] + 1);
      });
    });
  } catch (error) {
    support.unavailable = error instanceof SeamSupportError ? error.reason : boundary;
  }
  return support;
}

/**
 * The setup pose against the painting with `assemble`'s recomposite figures,
 * by `assemble`'s own function (`measureRecomposite`): mean |d| and the share
 * within 8 over the mean channel, error pixels over 40 by the max channel, the
 * uncovered ones where nothing has alpha above 128, and their 8-connected
 * holes — over the stage's W x H pixels, which is assemble's population.
 *
 * What stands in for assemble's two inputs, because the setup pose is what is
 * measured and the parts are not read:
 * - **The recomposite.** assemble composites onto opaque white; rigc renders
 *   onto its opaque `background` (232 grey, rig-c's `BACKGROUND`), so the
 *   frame carries no alpha. A second still of the same pose, every slot tinted
 *   black ({@link blackRig}), is the background times what the art lets
 *   through, channel by channel: `black = bg (1 - a)`. The pose over white is
 *   then `open + (255 - bg) black / bg` — exact for every slot drawn with the
 *   normal blend, which is every slot rig-parts writes.
 * - **The coverage.** assemble's "a part has alpha above 128" becomes "the
 *   setup pose has alpha above 128", the alpha read as `255 (1 - black / bg)`
 *   on the channel that lets most through. Where two translucent parts overlap
 *   the stack's alpha exceeds either part's, so a pixel uncovered here is
 *   uncovered in assemble's reading too, never the reverse.
 *
 * Both are carried from the frame's grid onto the stage's with the seam's map
 * turned round ({@link frameToRigMap}, pixel centre to pixel centre, issue
 * #209), through the same bilinear `warpAffine` in float32, the border reading
 * as no art; then rounded to 8 bits, as assemble's composite is.
 */
export function sourceFigures(open: Raster, black: Raster, vp: Viewport, background: readonly [number, number, number, number], stage: StageBox, srcr: Raster, map?: ScaleTranslate): RecompositeFigures {
  const problems: Problem[] = [];
  for (const [label, f] of [['the setup-pose frame', open], ['the black-tinted setup-pose frame', black]] as const) {
    if (f.width !== vp.pixelWidth || f.height !== vp.pixelHeight) problems.push({ code: 'CHECK_SOURCE_GRID', object: label, detail: `is ${f.width}x${f.height}; frames.json's viewport is ${vp.pixelWidth}x${vp.pixelHeight}` });
  }
  if (background[3] !== 255 || background.slice(0, 3).some((c) => c === 0)) {
    problems.push({ code: 'CHECK_SOURCE_GRID', object: 'the render background', detail: `is ${JSON.stringify(background)}; an opaque background with no channel at 0 is required — the coverage is read as how much of it the black-tinted pose lets through` });
  }
  if (srcr.width !== stage.width || srcr.height !== stage.height) problems.push({ code: 'CHECK_SOURCE_GRID', object: 'the painting on the rig canvas', detail: `is ${srcr.width}x${srcr.height}; the stage is ${stage.width}x${stage.height}` });
  refuseIfAny(problems);
  const [W, H] = [stage.width, stage.height];
  const n = vp.pixelWidth * vp.pixelHeight;
  // Ink = 255 - the pose over white, so the warp's border 0 reads as white paper; channel 3 is the coverage alpha.
  const ink = newFloatImage(vp.pixelWidth, vp.pixelHeight, 4);
  for (let p = 0; p < n; p++) {
    let through = 0;
    for (let c = 0; c < 3; c++) {
      const t = black.data[p * 4 + c] / background[c];
      if (t > through) through = t;
      ink.data[p * 4 + c] = 255 - (open.data[p * 4 + c] + (255 - background[c]) * t);
    }
    ink.data[p * 4 + 3] = 255 * (1 - Math.min(1, through));
  }
  // The seam's map turned round, centre to centre (issue #209).
  const warped = warpAffine(ink, map ?? frameToRigMap(stage, H, vp), W, H, 'bilinear');
  const to8 = (v: number): number => Math.min(255, Math.max(0, Math.round(v)));
  const can = newRaster(W, H);
  const cover = newRaster(W, H);
  for (let p = 0; p < W * H; p++) {
    for (let c = 0; c < 3; c++) can.data[p * 4 + c] = to8(255 - warped.data[p * 4 + c]);
    can.data[p * 4 + 3] = 255;
    cover.data[p * 4 + 3] = to8(warped.data[p * 4 + 3]);
  }
  const record: PartRecord = { name: SETUP_POSE_COVER, from: SETUP_POSE_COVER, x: 0, y: 0, w: W, h: H, opaque_px: 0, projected_core_px: 0, source_px_taken: 0, refused_drift_px: 0, merged_px: 0, seam_override_px: 0 };
  return measureRecomposite(can, srcr, [{ record, image: cover }]);
}

/** {@link sourceFigures} as the line `check.json` carries: assemble's `recomposite` block's figures and limits, the largest hole's box, and what was compared. */
export function sourceLine(fig: RecompositeFigures, painting: Raster, stage: StageBox, vp: Viewport): ReportedLine {
  const r = recompositeRecord(fig);
  return {
    status: 'REPORTED',
    painting_px: `${painting.width}x${painting.height}`,
    stage_px: `${stage.width}x${stage.height}`,
    render_px: `${vp.pixelWidth}x${vp.pixelHeight}`,
    render_scale: Number(vp.scale.toFixed(4)),
    mean_abs: r.mean_abs,
    within_limit: r.within_limit,
    within_share: r.within_share,
    error_limit: r.error_limit,
    error_px: r.error_px,
    covered_alpha: r.covered_alpha,
    uncovered_error_px: r.uncovered_error_px,
    hole_count: r.hole_count,
    largest: r.holes.length === 0 ? null : { px: r.holes[0].px, box: boxText(r.holes[0]) },
  };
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

/** The throwaway copies' specs and builds, under `--out`; removed before the stage returns. */
const REQUIREMENTS_SCRATCH = '_requirements';

/** All known name-derived sibling scopes, before check or requirement writes. */
export function preflightCheckPaths(animations: readonly string[], alternateSets: readonly string[], requirements: RequirementsFile | null, noExtremes = false): void {
  if (!noExtremes) diagnosticSiblings(animations.map(name => ({ name })), 'extremes');
  diagnosticSiblings(animations.map(name => ({ name })), 'retained render sets');
  diagnosticSiblings(alternateSets.map(name => ({ name })), 'alternate set folders');
  if (requirements !== null) {
    const declared = requirementAnimations(requirements.requirements).map(name => ({ name }));
    diagnosticSiblings(declared, 'requirements/as-declared');
    const suffix = typeof requirements.fps === 'number' && requirements.fps !== IDLE_FPS ? `@${requirements.fps}fps` : '';
    diagnosticSiblings(declared.map(({ name }) => ({ name, suffix })), 'requirements retained render sets');
    const follows = requirements.requirements.filter(requirement => requirement.kind === 'follow').map(requirement => ({ name: requirement.name }));
    diagnosticSiblings(follows, 'requirements/released');
    diagnosticSiblings(follows, 'requirements/full');
  }
}

/**
 * Measure every requirement of a file {@link resolveRequirements} has passed.
 * Every pose is rig-c's: each animation a requirement names is rendered
 * once with `--geometry` at the file's fps, from the rig under test's own
 * build — or, when the file places scene targets for it, from a copy with
 * them written in ({@link placeTargets}, built `--profile spine`, as the setup
 * still is) — into `requirements/as-declared/<animation-segment>/`. Each `follow` adds
 * two copies, released and full ({@link forceMix}), the scene targets placed
 * on both, rendered into `requirements/released/<name-segment>/` and
 * `requirements/full/<name-segment>/`. The released copy's constraint is muted
 * throughout, which rig-c's A47 (ik) or A48 (transform) refuses unless
 * the rig declares the mix consumer-driven: when the gate refuses that copy
 * for that constraint and nothing else ({@link mutedOnly}), the copy — never
 * the rig under test — declares it in `invariants.consumerDrivenMix`, rigc's
 * own door, and the line says so. A copy rigc refuses otherwise is refused,
 * `CHECK_RIGC_GREEN`, quoting rigc. Lines go into the returned block; each
 * FAIL and NOT MEASURABLE into `problems`.
 */
export function measureRequirements(inp: CheckInputs, file: RequirementsFile, buildDir: string, out: string, rigc: RigcRunner, problems: Problem[], seams: ReadonlyMap<string, readonly SeamPair[]> = new Map(), render: RigcRunner = rigc): Omit<RequirementsBlock, 'file'> {
  preflightCheckPaths([], [], file, true);
  const reqDir = join(out, REQUIREMENTS_DIR);
  const scratch = join(out, REQUIREMENTS_SCRATCH);
  for (const d of [reqDir, scratch]) rmSync(d, { recursive: true, force: true });
  mkdirSync(reqDir, { recursive: true });
  mkdirSync(scratch, { recursive: true });
  const images = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : inp.rig.images;
  const base = { ...inp.rig, images };
  let copies = 0;
  const buildCopy = (rig: Record<string, unknown>, motion: Record<string, unknown>): { dir: string; call: RigcCall } => {
    const dir = join(scratch, `copy${copies++}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'rig.json'), JSON.stringify(rig));
    writeFileSync(join(dir, 'motion.json'), JSON.stringify(motion));
    return { dir: join(dir, 'build'), call: rigc(['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build'), '--profile', 'spine']) };
  };
  const green = (b: { dir: string; call: RigcCall }, what: string): string => {
    if (b.call.status !== 0) refuseIfAny(rigcFailed(`build (${what})`, b.call, buildGateLines(b.call.out)));
    return b.dir;
  };
  const posesOf = (candidate: string, animation: string, dir: string, label: string): { poses: Poses; geo: IdleGeometry; path: string } => {
    const staged = join(scratch, 'render');
    const r = render(['render', '--candidate', candidate, '--animation', animation, '--fps', String(file.fps), '--max', String(IDLE_MAX_PX), '--geometry', '--out', staged]);
    if (r.status !== 0) refuseIfAny(rigcFailed(`render --animation ${animation} --geometry (${label})`, r, r.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
    retainCheckRender(staged, dir);
    rmSync(staged, { recursive: true, force: true });
    const set = readFrameSet(dir);
    if (set.written !== set.sampled || set.stride !== 1) {
      refuseIfAny([{ code: 'CHECK_REQUIREMENTS_FRAMES', object: `${dir} (${label})`, detail: `rigc sampled ${set.sampled} frame(s) and wrote ${set.written} at stride ${set.stride}; every sampled frame is required, since a requirement holds over all of them` }]);
    }
    const path = join(set.dir, GEOMETRY_FILE);
    const geo = readGeometry(path, set.written);
    if (geo === null) return geometryProblem(path, 'does not exist; `rigc render --geometry` writes it, and every requirement is measured from it');
    const cache = new Map<string, { setup: BoneWorld; frames: BoneWorld[] }>();
    const bone = (name: string): { setup: BoneWorld; frames: BoneWorld[] } => {
      const hit = cache.get(name);
      if (hit !== undefined) return hit;
      const t = boneTrackOf(geo, path, set, name);
      if (typeof t === 'string') return geometryProblem(path, t);
      const v = { setup: t.setup, frames: t.frames };
      cache.set(name, v);
      return v;
    };
    const root = boneTrackOf(geo, path, set, inp.rootBone);
    if (typeof root === 'string') return geometryProblem(path, root);
    return { poses: { label, indices: geo.frames.map((f) => f.index), times: root.times, bone }, geo, path };
  };

  const lines: Record<string, RequirementLine> = {};
  try {
    const placed = new Map<string, { rig: Record<string, unknown>; motion: Record<string, unknown> }>();
    const placedFor = (animation: string): { rig: Record<string, unknown>; motion: Record<string, unknown> } => {
      let p = placed.get(animation);
      if (p === undefined) {
        p = placeTargets(base, inp.motion, file.targets, animation, inp.stage);
        placed.set(animation, p);
      }
      return p;
    };
    const declared = new Map<string, { poses: Poses; geo: IdleGeometry; path: string }>();
    for (const animation of requirementAnimations(file.requirements)) {
      const scene = file.targets.some((t) => t.animation === animation);
      const label = scene ? `as declared, the scene targets of "${animation}" placed` : 'as declared';
      const candidate = scene ? green(buildCopy(placedFor(animation).rig, placedFor(animation).motion), `the rig ${label}`) : buildDir;
      declared.set(animation, posesOf(candidate, animation, join(reqDir, 'as-declared', diagnosticSegment(animation)), label));
    }
    for (const r of file.requirements) {
      const d = declared.get(r.animation) as { poses: Poses; geo: IdleGeometry; path: string };
      const scene = placedFor(r.animation);
      const facts = rigFacts(scene.rig, inp.stage);
      let line: RequirementLine;
      if (r.kind === 'contact') line = contactLine(r, d.poses, facts);
      else if (r.kind === 'aim') line = aimLine(r, d.poses, facts);
      else if (r.kind === 'range') line = rangeLine(r, d.poses, facts);
      // Issue #321: the worst edge's vertices named as CHECK_TEXTURE_STRETCH names them (#314), off the rig this render posed.
      else if (r.kind === 'stretch') line = stretchRequirementLine(r, d.geo.meshes, d.geo.frames, d.poses, (edge) => edgeBonesText(scene.rig, scene.motion, r.slot, r.attachment, edge));
      else if (r.kind === 'seam') {
        const shown = attachmentPoses(d.path, d.poses.indices.length);
        const frames: SeamFrame[] = shown.map((f) => ({ part: f.get(r.part) ?? null, neighbour: f.get(r.neighbour) ?? null }));
        line = seamLine(r, seams.get(r.name) ?? [], frames, d.poses, inp.stage);
      } else {
        const rel = forceMix(scene.rig, scene.motion, r, 0);
        let relBuild = buildCopy(rel.rig, rel.motion);
        let door: string | null = null;
        if (relBuild.call.status !== 0 && mutedOnly(buildGateLines(relBuild.call.out).filter((l) => l.includes('FAIL')).map((l) => l.trim()), r)) {
          relBuild = buildCopy(declareConsumerDriven(rel.rig, r), rel.motion);
          door = `${mutedLine(r).rule} refused the released copy (its mix is 0 throughout), so that copy alone declares ${r.constraint_type} constraint "${r.constraint}" in invariants.consumerDrivenMix`;
        }
        const released = posesOf(green(relBuild, `the released copy of "${r.name}": ${r.constraint_type} constraint "${r.constraint}" ${r.property} mix forced to 0`), r.animation, join(reqDir, 'released', diagnosticSegment(r.name)), 'released');
        const fullCopy = forceMix(scene.rig, scene.motion, r, 1);
        const full = posesOf(green(buildCopy(fullCopy.rig, fullCopy.motion), `the full copy of "${r.name}": ${r.constraint_type} constraint "${r.constraint}" ${r.property} mix forced to 1`), r.animation, join(reqDir, 'full', diagnosticSegment(r.name)), 'full');
        const same = (a: Poses, b: Poses): boolean => a.times.length === b.times.length && a.times.every((t, i) => t === b.times[i] && a.indices[i] === b.indices[i]);
        if (!same(d.poses, released.poses) || !same(d.poses, full.poses)) {
          refuseIfAny([{ code: 'CHECK_REQUIREMENTS_FRAMES', object: `requirement "${r.name}"`, detail: `the as-declared, released and full renders of "${r.animation}" sample frames at [${d.poses.times.join(', ')}], [${released.poses.times.join(', ')}] and [${full.poses.times.join(', ')}] s; the follow is read frame by frame across the three, so the same frames are required` }]);
        }
        line = { ...followLine(r, d.poses, released.poses, full.poses), released_copy: door ?? 'built as forced: rig-c\'s gate passed it with no further declaration' };
      }
      lines[r.name] = { ...line, ...(r.kind === 'seam' ? checkRow('requirements.lines.* (seam)', 'pair', line.status === 'FAIL', [r.part, r.neighbour]) : r.kind === 'stretch' ? checkSlotRow('requirements.lines.* (stretch)', line.status === 'FAIL', r.slot, checkSlotParts(inp.rig, inp.parts?.parts.map(p => p.name) ?? [], inp.parts?.alternates?.map(set => set.name) ?? [])) : checkRow('requirements.lines.* (bone)', 'rig', line.status === 'FAIL', [])) };
      const p = requirementProblem(r, line);
      if (p !== null) problems.push(p);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return { fps: file.fps, summary: requirementsSummary(file, new Map(Object.entries(lines))), lines };
}

// ---------------------------------------------------------------------------
// the judgement lines (issue #11)
// ---------------------------------------------------------------------------

/**
 * `RECOMPOSITE_HOLES`: `parts.json`'s `recomposite` block as a line — the
 * uncovered error pixels, how many holes they make, and the largest hole's box
 * and bordering parts. Read, not measured: the block is what assemble measured
 * on the painting, which check never sees. REPORTED, never FAIL, because no
 * bar for a hole is derivable by the rule the judgement bars follow: both
 * public examples hold hundreds of holes of a few dozen pixels along part
 * edges (453 on demo, the largest 70 px; 259 on sample, the largest 94 px),
 * and whether a hole matters depends on where it is — which the box and the
 * bordering parts say and a count cannot (AUTHORING §7).
 */
export function holesLine(parts: PartsFile): ReportedLine {
  const r = parts.recomposite;
  if (r === undefined) return { status: 'SKIP', reason: 'parts.json has no "recomposite" block (a parts.json the reference wrote has none); re-run assemble, which writes it' };
  return {
    status: 'REPORTED',
    // Issue #242: a scene's figures were read inside the figure, and the line says so first.
    ...(parts.scene === undefined ? {} : { declared_scene: scenePhrase(parts.scene, parts.rig_size[0] * parts.rig_size[1]) }),
    error_px: r.error_px,
    uncovered_error_px: r.uncovered_error_px,
    hole_count: r.hole_count,
    largest: r.holes.length === 0 ? null : { px: r.holes[0].px, box: boxText(r.holes[0]), borders: r.holes[0].borders.map((b) => `${b.part} ${b.px} px`) },
  };
}

/** `RECOMPOSITE_HOLES` for an alternate set (issue #454), carrying its assemble `mean_abs` and hole figures. */
export function altHolesLine(parts: PartsFile, alt: AlternatePartsRecord): ReportedLine {
  const r = alt.recomposite;
  return {
    status: 'REPORTED',
    ...(alt.scene === undefined ? {} : { declared_scene: scenePhrase(alt.scene, parts.rig_size[0] * parts.rig_size[1]) }),
    mean_abs: r.mean_abs,
    error_px: r.error_px,
    uncovered_error_px: r.uncovered_error_px,
    hole_count: r.hole_count,
    largest: r.holes.length === 0 ? null : { px: r.holes[0].px, box: boxText(r.holes[0]), borders: r.holes[0].borders.map((b) => `${b.part} ${b.px} px`) },
  };
}

/**
 * The scene file's three exceptions (issue #231), read against parts.json
 * before anything is built: each name must be a part parts.json lists
 * (`REQUIREMENTS_RESOLVES`), and one the bar it relaxes reads — a `footwear`
 * part for `not_planted` (`REQUIREMENTS_NOT_PLANTED`), a `handwear` or
 * `bottomwear` part for `not_swinging`, `rises` and `rests` (issue #245)
 * (`REQUIREMENTS_TIP_EXCEPTION`): an exception that excepts nothing is a miss,
 * refused by name. With no parts.json every name is refused. Whether a `rises`
 * part's chain does rise is read off the idle's geometry by `TIP_OVER_ROOT`.
 */
export function exceptionProblems(file: Pick<RequirementsFile, 'not_planted' | 'not_swinging' | 'rises' | 'rests' | 'path'>, parts: PartsFile | null, noParts: string | null): Problem[] {
  const out: Problem[] = [];
  // Issue #231: not_swinging and rises name swinging parts, the ones TIP_OVER_ROOT reads; whether a rises part's chain does rise is read off the idle's geometry, in the line. Issue #245: rests too.
  for (const key of ['not_swinging', 'rises', 'rests'] as const) {
    file[key].forEach((name, i) => {
      const object = `${file.path} field "${key}"[${i}]`;
      if (parts === null) {
        out.push({ code: 'REQUIREMENTS_TIP_EXCEPTION', object, detail: `names part "${name}", and the swinging parts are chosen by parts.json's See-through tags, of which none was read: ${noParts ?? 'no parts.json'}` });
        return;
      }
      const rec = parts.parts.find((p) => p.name === name);
      if (rec === undefined) {
        out.push({ code: 'REQUIREMENTS_RESOLVES', object, detail: `names part "${name}", which parts.json does not list; it lists ${parts.parts.map((p) => `"${p.name}"`).join(', ') || 'none'}` });
        return;
      }
      const swing = partsTagged(parts, SWING_TAGS).map((p) => p.name);
      if (!swing.includes(name)) {
        out.push({
          code: 'REQUIREMENTS_TIP_EXCEPTION',
          object,
          detail: `names part "${name}" (from "${rec.from}"), which TIP_OVER_ROOT does not read; only a part from a See-through ${tagWords(SWING_TAGS)} layer is (${swing.map((n) => `"${n}"`).join(', ') || 'none here'}), so declaring it excepts nothing`,
        });
      }
    });
  }
  file.not_planted.forEach((name, i) => {
    const object = `${file.path} field "not_planted"[${i}]`;
    if (parts === null) {
      out.push({ code: 'REQUIREMENTS_NOT_PLANTED', object, detail: `names part "${name}", and the feet are chosen by parts.json's See-through tags, of which none was read: ${noParts ?? 'no parts.json'}` });
      return;
    }
    const rec = parts.parts.find((p) => p.name === name);
    if (rec === undefined) {
      out.push({ code: 'REQUIREMENTS_RESOLVES', object, detail: `names part "${name}", which parts.json does not list; it lists ${parts.parts.map((p) => `"${p.name}"`).join(', ') || 'none'}` });
      return;
    }
    const feet = partsTagged(parts, FEET_TAGS).map((p) => p.name);
    if (!feet.includes(name)) {
      out.push({
        code: 'REQUIREMENTS_NOT_PLANTED',
        object,
        detail: `names part "${name}" (from "${rec.from}"), which is not read as a planted foot; only a part from a See-through ${tagWords(FEET_TAGS)} layer is (${feet.map((n) => `"${n}"`).join(', ') || 'none here'}), so declaring it excepts nothing`,
      });
    }
  });
  return out;
}

/** The feet a line holds still (issue #231): the `footwear` parts less those the scene file declares not planted, and the declared ones, in parts.json's order. */
function plantedFeet(parts: PartsFile, notPlanted: readonly string[]): { all: PartRecord[]; held: PartRecord[]; declared: string[] } {
  const all = partsTagged(parts, FEET_TAGS);
  return { all, held: all.filter((p) => !notPlanted.includes(p.name)), declared: all.filter((p) => notPlanted.includes(p.name)).map((p) => p.name) };
}

/** The sentence a feet half carries when every footwear part is declared not planted (issue #231). */
function noneHeldText(declared: readonly string[], forwardedFrom?: Readonly<Record<string, string>>): string {
  const hasForwarded = declared.some((n) => forwardedFrom?.[n] !== undefined);
  if (!hasForwarded) {
    return `every ${tagWords(FEET_TAGS)} part (${declared.map((n) => `"${n}"`).join(', ')}) is declared not planted by the scene file's not_planted, so there are no feet to hold still`;
  }
  const listed = declared.map((n) => {
    const srcBuild = forwardedFrom?.[n];
    return srcBuild !== undefined
      ? `"${n}" (forwarded from build "${srcBuild}" check/check.json)`
      : `"${n}" (scene requirements)`;
  });
  return `every ${tagWords(FEET_TAGS)} part (${listed.join(', ')}) is declared not planted, so there are no feet to hold still`;
}

/**
 * (1) The torso moves while the feet do not: each rendered alone, heat over
 * its own box. The feet are the `footwear` parts less those the scene file
 * declares `not_planted` (issue #231); a declaration is the line's first
 * figure, `declared_not_planted`, so the line never reads as though the feet
 * it names were held still. With every foot declared, the torso is measured
 * and the feet figures are an empty list and null.
 *
 * Issue #323: the two halves are read apart. With no `topwear` part the feet
 * half is still measured, and with no `footwear` part the torso half is; the
 * half that was measured decides the line, and the line says so first —
 * `halves_measured` `1 of 2`, then each half's own status, the unmeasured one
 * `SKIP` with its reason — so a half nobody read never passes by being silent.
 * With neither, the line is the SKIP it was. A run that measured both halves
 * writes the keys it always wrote.
 *
 * Issue #411: the torso half reads the breath alone ({@link torsoBreath}):
 * `torso_heat_mean` is the heat the breath makes, the idle rendered with and
 * without its breath tracks, on the same box and against the same floor.
 * Until #411 it was the whole idle's heat over the box, so a keyed cloth swing
 * or a physics response to the world inside the torso's box passed the bar
 * for a torso that did not breathe.
 */
function breathLine(
  inp: FullInputs,
  isolated: Isolate,
  pair: BreathPairRender,
  problems: Problem[],
  notPlanted: readonly string[],
  skipped: ReadingSkip<'BREATH_VISIBLE'>,
  forwardedNotPlanted?: Readonly<Record<string, string>>,
): JudgementLine {
  const torso = partsTagged(inp.parts, TORSO_TAGS);
  const { all: allFeet, held: feet, declared } = plantedFeet(inp.parts, notPlanted);
  const fwdBlock = breathForwardedBlock(declared, forwardedNotPlanted);
  const noTorso = `no part comes from a See-through ${tagWords(TORSO_TAGS)} layer, so there is no torso to see breathe`;
  const noFeet = `no part comes from a See-through ${tagWords(FEET_TAGS)} layer, so there are no feet to hold still`;
  // Issue #323: a figure without one of the two halves still has the other read; with neither, the SKIP it always was.
  if (torso.length === 0 && feet.length === 0) {
    const declaredWords = declared.map((n) => {
      const srcBuild = forwardedNotPlanted?.[n];
      return srcBuild !== undefined ? `"${n}" (forwarded from build "${srcBuild}" check/check.json)` : `"${n}"`;
    });
    const got = skipped(`${noTorso}${declaredWords.length === 0 ? '' : `; ${declaredWords.join(', ')} declared not planted`}`, 'no-eligible-region');
    return Object.keys(fwdBlock).length === 0
      ? got
      : { ...got, ...(declared.length === 0 ? {} : { declared_not_planted: declared }), ...fwdBlock };
  }
  if (torso.length === 0) return oneHalf(inp, isolated, pair, problems, 'feet', feet, noTorso, declared, skipped, forwardedNotPlanted);
  if (allFeet.length === 0) return oneHalf(inp, isolated, pair, problems, 'torso', torso, noFeet, [], skipped, forwardedNotPlanted);
  const H = inp.parts.rig_size[1];
  const tr = torsoBreath(inp, torso, pair);
  const fs = feet.length === 0 ? null : isolated('feet', feet);
  const fb = fs === null ? null : frameBox(feet, H, inp.stage, fs.viewport);
  if ('skip' in tr || (fs !== null && fb === null)) return skipped(`the ${'skip' in tr ? 'torso' : 'feet'} box falls outside the idle frame`, 'no-reading');
  const fh = fs === null || fb === null ? null : regionHeat(heatField(fs.frames.map((f) => f.image)), fs.viewport.pixelWidth, fb);
  const mean = tr.mean;
  const ok = mean >= BREATH_TORSO_MEAN_FLOOR && (fh === null || fh.max <= BREATH_FEET_MAX_CEILING);
  if (mean < BREATH_TORSO_MEAN_FLOOR) problems.push(torsoProblem(torso, tr, ''));
  if (fh !== null && fb !== null && fh.max > BREATH_FEET_MAX_CEILING) {
    problems.push({
      code: 'CHECK_BREATH_VISIBLE',
      object: `feet ${quoteParts(feet)} rendered alone, frame box ${boxLabel(fb)}${declared.length === 0 ? '' : ` (${declared.map((n) => `"${n}"`).join(', ')} declared not planted)`}`,
      detail: `heat max ${fh.max}/255 over the idle; <= ${BREATH_FEET_MAX_CEILING} is required — the feet move: their slot rides, or their mesh is weighted to, a bone the idle keys`,
    });
  }
  return {
    status: ok ? 'PASS' : 'FAIL',
    ...(declared.length === 0 ? {} : { declared_not_planted: declared }),
    ...fwdBlock,
    torso_parts: torso.map((p) => p.name),
    torso_heat_mean: mean,
    torso_floor: BREATH_TORSO_MEAN_FLOOR,
    feet_parts: feet.map((p) => p.name),
    feet_heat_max: fh === null ? null : fh.max,
    feet_ceiling: BREATH_FEET_MAX_CEILING,
  };
}

/**
 * `BREATH_VISIBLE` with one half to read (issue #323): the torso with no
 * `footwear` part, or the feet with no `topwear` part. The half read decides
 * the line by the bar it always had, its figures under the names they always
 * had; the other half is `SKIP` with `reason`, and the line's first figure,
 * `halves_measured`, says `1 of 2` — after `declared_not_planted` when the scene
 * file declares some of the feet read (issue #231), which stays the first.
 */
function oneHalf(
  inp: FullInputs,
  isolated: Isolate,
  pair: BreathPairRender,
  problems: Problem[],
  half: 'torso' | 'feet',
  ps: readonly PartRecord[],
  reason: string,
  declared: readonly string[],
  skipped: ReadingSkip<'BREATH_VISIBLE'>,
  forwardedNotPlanted?: Readonly<Record<string, string>>,
): JudgementLine {
  const H = inp.parts.rig_size[1];
  const fwdBlock = breathForwardedBlock(declared, forwardedNotPlanted);
  if (half === 'torso') {
    // Issue #411: the torso half is the breath alone.
    const tr = torsoBreath(inp, ps, pair);
    if ('skip' in tr) return skipped(`the ${half} box falls outside the idle frame, and ${reason}`, 'no-reading');
    const mean = tr.mean;
    const ok = mean >= BREATH_TORSO_MEAN_FLOOR;
    if (!ok) problems.push(torsoProblem(ps, tr, `; the feet half not measured: ${reason}`));
    return {
      status: ok ? 'PASS' : 'FAIL',
      halves_measured: '1 of 2',
      torso_status: ok ? 'PASS' : 'FAIL',
      torso_parts: ps.map((p) => p.name),
      torso_heat_mean: mean,
      torso_floor: BREATH_TORSO_MEAN_FLOOR,
      feet_status: 'SKIP',
      feet_reason: reason,
    };
  }
  const fs = isolated(half, ps);
  const box = frameBox(ps, H, inp.stage, fs.viewport);
  if (box === null) return skipped(`the ${half} box falls outside the idle frame, and ${reason}`, 'no-reading');
  const heat = regionHeat(heatField(fs.frames.map((f) => f.image)), fs.viewport.pixelWidth, box);
  const ok = heat.max <= BREATH_FEET_MAX_CEILING;
  if (!ok) {
    problems.push({
      code: 'CHECK_BREATH_VISIBLE',
      object: `feet ${quoteParts(ps)} rendered alone, frame box ${boxLabel(box)}${declared.length === 0 ? '' : ` (${declared.map((n) => `"${n}"`).join(', ')} declared not planted)`}; the torso half not measured: ${reason}`,
      detail: `heat max ${heat.max}/255 over the idle; <= ${BREATH_FEET_MAX_CEILING} is required — the feet move: their slot rides, or their mesh is weighted to, a bone the idle keys`,
    });
  }
  return {
    status: ok ? 'PASS' : 'FAIL',
    ...(declared.length === 0 ? {} : { declared_not_planted: [...declared] }),
    ...fwdBlock,
    halves_measured: '1 of 2',
    torso_status: 'SKIP',
    torso_reason: reason,
    feet_status: ok ? 'PASS' : 'FAIL',
    feet_parts: ps.map((p) => p.name),
    feet_heat_max: heat.max,
    feet_ceiling: BREATH_FEET_MAX_CEILING,
  };
}

/**
 * `BREATH_VISIBLE`'s torso half (issue #411): the breath alone. The breath
 * bones are every bone an idle track translates, and the breath tracks every
 * idle track that translates or scales one of them ({@link breathTracks}).
 * The torso is rendered alone, idle at its rate and size, from one throwaway
 * build carrying every animation of the rig and, beside them, the idle with
 * its breath tracks held at rest ({@link heldTrack}: the bone as it stands
 * without them, the idle still keyed to its end) — so both renders share a
 * grid. Per pixel, the largest
 * |(with_t - with_0) - (without_t - without_0)| over the frames and the RGB
 * channels ({@link breathHeat}), meaned over the torso's frame box. Motion that
 * is not the breath's — a keyed cloth swing, physics answering the world, a
 * head turn — is in both renders and cancels; physics the breath sets moving
 * is counted. The whole idle's heat over the same box, the reading until #411,
 * is carried for the refusal's sentence only.
 *
 * With no breath track the figure is 0, by the definition (the idle with and
 * without its breath is one idle), and the bar fails naming why: a torso with
 * no breath is what the bar exists to find, so it is not a SKIP; nothing is
 * rendered.
 */
function torsoBreath(inp: FullInputs, ps: readonly PartRecord[], pair: BreathPairRender): TorsoBreath {
  const got = pair(ps);
  if (got === null) return { none: 'no idle track translates a bone, so the rig has no breath to read (the breath bones are every bone an idle track translates); whatever else the idle moves is not counted', mean: 0 };
  const grid = breathPairProblem(got);
  if (grid !== null) refuseIfAny([grid]);
  const box = frameBox(ps, inp.parts.rig_size[1], inp.stage, got.with.viewport);
  if (box === null) return { skip: true };
  const width = got.with.viewport.pixelWidth;
  const withFrames = got.with.frames.map((f) => f.image);
  const mean = round3(regionHeat(breathHeat(withFrames, got.without.frames.map((f) => f.image)), width, box).mean);
  const whole = round3(regionHeat(heatField(withFrames), width, box).mean);
  return { box, mean, whole, tracks: got.tracks };
}

/** The torso half's refusal (issue #411): the breath's figure, the tracks it was read from, and the whole idle's beside it. */
function torsoProblem(ps: readonly PartRecord[], tr: Exclude<TorsoBreath, { skip: true }>, tail: string): Problem {
  if ('none' in tr) {
    return { code: 'CHECK_BREATH_VISIBLE', object: `torso ${quoteParts(ps)}${tail}`, detail: `breath heat mean 0/255: ${tr.none}; >= ${BREATH_TORSO_MEAN_FLOOR} is required — key the chest's breath (a translate track on the bone the torso is weighted to)` };
  }
  return {
    code: 'CHECK_BREATH_VISIBLE',
    object: `torso ${quoteParts(ps)} rendered alone, frame box ${boxLabel(tr.box)}${tail}`,
    detail: `breath heat mean ${tr.mean}/255 over the idle — the idle with and without its breath tracks (${tr.tracks.join(', ')}), on one grid; the whole idle reads ${tr.whole} over the box, and what is not the breath's is not counted; >= ${BREATH_TORSO_MEAN_FLOOR} is required — the chest's breath track moves too little, or the torso is not weighted to the bone it keys`,
  };
}

/**
 * The bone a part hangs from (issue #987): the deepest common ancestor-or-self of the bones its attachments are
 * bound to ({@link boundBones}), walked up while it is a link — a bone of a chain `CHAIN_LAG` reads, a bone a
 * physics constraint drives, or a lone swing (a rotate-keyed bone with no child bone but its control twin) — to the first bone that is not, so a chain-hung part is read against the body that
 * carries the chain and not against its own first link (no bone is read by its name). When the common bone is a
 * link's control twin (at its origin, unturned, unscaled, keyed by no idle track), the walk starts from the link; only
 * there, so a body bone that is its own `_ctl`'s twin (`chest`) is where the walk stops. Null when the part is bound to
 * nothing or the walk leaves the tree, and the part is then read in the world.
 */
export function hangBone(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string): string | null {
  return tipHang(rig, motion, part).bone;
}

/** The same walk also identifies a link below the carrier for the art-grid policy. */
function tipHang(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string, attachmentKey?: string): { bone: string | null; onLink: boolean } {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const upFrom = (b: string): string[] => {
    const path: string[] = [];
    for (let x: string | null = b; x !== null && !path.includes(x); x = parent.get(x) ?? null) path.push(x);
    return path;
  };
  const bound = [...boundBones(rig, part, attachmentKey)];
  if (bound.length === 0) return { bone: null, onLink: false };
  const paths = bound.map(upFrom);
  const common = paths[0].find((b) => paths.every((p) => p.includes(b)));
  if (common === undefined) return { bone: null, onLink: false };
  // A link: a bone of a chain CHAIN_LAG reads, or a bone a physics constraint drives. The rig stage keys a chain's
  // `<link>_ctl` and binds the mesh to its child the physics drives, and a physics-only chain has no keys at all, so
  // both are walked up through until the body bone that carries them.
  const links = new Set(chainFigures(rig, motion).chains.filter((c) => c.length >= 2).flatMap((c) => c.map((l) => l.bone)));
  for (const c of Array.isArray(rig.constraints) ? rig.constraints : []) if (isRecord(c) && c.type === 'physics' && typeof c.bone === 'string') links.add(c.bone);
  // Every bone an idle track keys, a group track's members included (as chainFigures reads them); `rotated` keeps
  // the ones a rotate track keys.
  const idle = isRecord(motion.animations) && isRecord(motion.animations.idle) ? motion.animations.idle : {};
  const groups = isRecord(motion.groups) ? motion.groups : {};
  const keyedBones = new Set<string>();
  const rotated = new Set<string>();
  for (const t of (Array.isArray(idle.tracks) ? idle.tracks : []).filter(isRecord)) {
    const targets = typeof t.bone === 'string' ? [t.bone] : typeof t.group === 'string' && Array.isArray(groups[t.group]) ? (groups[t.group] as unknown[]).filter((m): m is string => typeof m === 'string') : [];
    for (const b of targets) {
      keyedBones.add(b);
      if (t.property === 'rotate') rotated.add(b);
    }
  }
  const setup = new Map(bones.map((b) => [String(b.name), b]));
  const children = new Map<string, string[]>();
  for (const [b, pa] of parent) if (pa !== null) children.set(pa, [...(children.get(pa) ?? []), b]);
  const kids = (b: string): string[] => children.get(b) ?? [];
  // At its parent's origin, unturned and unscaled, keyed by no idle track: the parent carries it whole.
  const atOrigin = (b: string): boolean => {
    const r = setup.get(b);
    if (r === undefined || keyedBones.has(b)) return false;
    const zero = (k: string, at: number): boolean => r[k] === undefined || r[k] === at;
    return zero('x', 0) && zero('y', 0) && zero('rotation', 0) && zero('scaleX', 1) && zero('scaleY', 1) && zero('shearX', 0) && zero('shearY', 0);
  };
  // A lone swing (#995): a rotate-keyed bone with no child bones, or whose only child is its control twin with none.
  // That is a bone that is the swing itself, and a one-link chain's control; a rotate-keyed body segment other bones
  // hang under (a pelvis carrying legs) is not one, so a part bound whole to it stays read against it.
  for (const b of rotated) {
    const k = kids(b);
    if (k.length === 0 || (k.length === 1 && atOrigin(k[0]) && kids(k[0]).length === 0)) links.add(b);
  }
  // The rig stage's control twin: a bone at its link's origin, unturned and unscaled, that nothing keys — the link carries it whole.
  const twinOfLink = (b: string): boolean => {
    const pa = parent.get(b) ?? null;
    return pa !== null && links.has(pa) && atOrigin(b);
  };
  const seen = new Set<string>();
  let at: string | null = twinOfLink(common) ? (parent.get(common) ?? null) : common;
  while (at !== null && links.has(at) && !seen.has(at)) {
    seen.add(at);
    at = parent.get(at) ?? null;
  }
  const onLink = paths.some((path) => path.slice(0, at === null ? path.length : path.indexOf(at)).some((b) => links.has(b)));
  return { bone: at, onLink };
}

export function resolveVisibleSwaySubject(inp: Pick<CheckInputs, 'rig' | 'parts' | 'stage' | 'composedCharacters'>, request: VisibleSwayRequest, rises: readonly string[]) {
  const object = 'requirements.visible_sway ' + JSON.stringify(request);
  const fail = (detail: string): never => swayRefusal('CHECK_VISIBLE_SWAY_SUBJECT', object, detail);
  const chars = inp.composedCharacters ?? [];
  const owners = chars.filter(c => c.id === request.character);
  if (chars.length > 0 && owners.length !== 1) fail('requires exactly one composed character by its explicit instance id');
  if (chars.length === 0 && request.character !== undefined) fail('the build has no matching composed character instance');
  const owner = owners[0];
  const parts = owner?.parts ?? inp.parts;
  if (parts === null) return fail('requires a parts manifest for the selected build');
  const matches = parts.parts.filter(p => p.name === request.part);
  if (matches.length !== 1) fail('the selected part is missing or ambiguous in its manifest');
  const [part] = matches;
  const qualified = (name: string): string => owner === undefined ? name : `${owner.id}:${name}`;
  const slot = qualified(request.slot), attachment = qualified(request.attachment), partName = qualified(request.part);
  const slots = Array.isArray(inp.rig.slots) ? inp.rig.slots.filter(isRecord).filter(x => x.name === slot) : [];
  const skins = isRecord(inp.rig.skins) && isRecord(inp.rig.skins.default) ? inp.rig.skins.default : {};
  const drawings = skins[slot];
  if (slots.length !== 1 || !isRecord(drawings)) return fail('the selected slot is missing or ambiguous in the default skin');
  const images = Object.entries(drawings).filter(([key, value]) => isRecord(value) && (value.name ?? key) === attachment);
  if (images.length !== 1) return fail('the selected attachment is missing or ambiguous in the selected slot');
  const [[key, image]] = images;
  const chosen = { skins: { default: { [slot]: { [key]: image } } } };
  const mapped = checkSlotParts(chosen, parts.parts.map(p => qualified(p.name)), parts.alternates?.map(a => a.name));
  if (mapped.get(slot) !== partName) return fail('the selected default-skin attachment does not uniquely draw the selected manifest part');
  const scale = owner?.scale ?? 1;
  const stage = owner === undefined ? inp.stage : {
    x: inp.stage.x + owner.offset[0],
    y: inp.stage.y + cropToSpineY(owner.offset[1] + scale * owner.parts.rig_size[1], inp.stage.height),
    width: scale * owner.parts.rig_size[0],
    height: scale * owner.parts.rig_size[1],
  };
  const box = { x: part.x * scale, y: part.y * scale, w: part.w * scale, h: part.h * scale };
  const toward = rises.includes(partName) || owner?.forwardedExceptions?.rises.includes(partName) ? 'up' : 'down';
  return { slot, attachment, attachmentKey: key, bands: tipRootBands(box, stage, toward) };
}

function measureVisibleSway(inp: CheckInputs, buildDir: string, modelSha256: string, idleDir: string, idle: FrameSet | null,
  request: VisibleSwayRequest, target: ReturnType<typeof resolveVisibleSwaySubject>): VisibleSwayReading {
  const { threshold_px, ...subject } = request;
  const common = { spec: 'rig-parts-visible-sway/1', clip: 'idle', metric: 'peak_to_peak_tip_minus_root_x', unit: 'output_px',
    comparator: 'gte', subject, threshold_px, model_sha256: modelSha256 } as const;
  if (idle === null) return { ...common, sampling: null, ...finishVisibleSway([], threshold_px, 'missing_idle') };

  const model = readFileSync(join(buildDir, 'skeleton.model.json'));
  requireVisibleSwayModel(modelSha256, createHash('sha256').update(model).digest('hex'));
  const sidecar = readFileSync(join(idleDir, 'frames.json'));
  const meta = JSON.parse(sidecar.toString('utf8')) as { spec: string; physicsMode?: 'off'; skin?: string; environment?: EnvironmentStep[];
      preroll?: number; sets: { animation: string; preroll?: number }[]; slots?: string[]; hidden?: string[] };
  if (meta.spec !== 'rigc-frames/1' || meta.sets.length !== 1 || meta.sets[0].animation !== common.clip || meta.slots || meta.hidden) {
    return swayRefusal('CHECK_VISIBLE_SWAY_TAKE', 'idle_frames/frames.json', 'requires the whole packed idle frame set');
  }
  const preroll = meta.sets[0].preroll ?? meta.preroll ?? 0;
  const vp = idle.viewport;
  const viewport = { minX: vp.x, minY: vp.y, maxX: vp.x + vp.width, maxY: vp.y + vp.height, scale: vp.scale, width: vp.pixelWidth, height: vp.pixelHeight };
  const stamp = createHash('sha256').update(sidecar);
  for (const frame of idle.frames) stamp.update(readFileSync(join(idle.dir, frame.name)));
  const sampling = { start_s: 0, end_s: idle.duration, fps: idle.fps, viewport: vp,
    physics: meta.physicsMode ?? 'on', preroll, frames_sha256: stamp.digest('hex') } as const;
  if (!tipHang(inp.rig, inp.motion, target.slot, target.attachmentKey).onLink) {
    return { ...common, sampling, ...finishVisibleSway(idle.frames.map(() => null), threshold_px, 'missing_link') };
  }
  const api = officialRenderer();
  const skeleton = join(buildDir, 'skeleton.json'), atlas = join(buildDir, 'skeleton.atlas');
  const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlas, 'utf8'),
    atlasDir: buildDir, label: 'packed visible sway' }, { skeleton, atlas }, undefined);
  const { value: frames } = api.throughPoser(candidate.choice, poser => api.sampleAnimation(poser, common.clip, idle.fps,
    { geometry: true, preroll: preroll || undefined, physicsMode: meta.physicsMode, skin: meta.skin, environment: meta.environment }));
  if (frames.length !== idle.frames.length || idle.stride !== 1) {
    return swayRefusal('CHECK_VISIBLE_SWAY_TAKE', 'packed idle', `sampled ${frames.length} frames; expected the retained ${idle.frames.length} frames at stride 1`);
  }
  const project = api.projector(viewport);
  let drawn = false;
  const values = frames.map((frame, index) => {
    const retained = idle.frames[index];
    const full = api.renderFrame(frame, candidate.pages, viewport, idle.background);
    if (frame.index !== retained.index || full.width !== retained.image.width || full.height !== retained.image.height
      || !Buffer.from(full.data).equals(Buffer.from(retained.image.data))) {
      return swayRefusal('CHECK_VISIBLE_SWAY_TAKE', retained.name, 'Core render does not match the retained packed idle sample and grid');
    }
    const shown = frame.attachments?.find(x => x.slot === target.slot);
    const ix = frame.pieces.findIndex(p => p.slot === target.slot);
    if (ix < 0 || shown?.attachment !== target.attachment) return null;
    drawn = true;
    const selected = api.renderFrame({ ...frame, pieces: frame.pieces.filter(p => p.slot === target.slot) }, candidate.pages, viewport, [0, 0, 0, 0]);
    const front = api.renderFrame({ ...frame, pieces: frame.pieces.slice(ix + 1).filter(p => p.slot !== target.slot) }, candidate.pages, viewport, [0, 0, 0, 0]);
    return visibleSwayCentroidDelta(selected, front, target.bands, viewport, project);
  });
  return { ...common, sampling, ...finishVisibleSway(values, threshold_px, drawn ? 'no_visible_regions' : 'attachment_not_drawn') };
}

/**
 * (4) Each swinging part's tip travels further than its root: how far the art
 * in the lower half of the part's box travels against the upper half — the
 * centroid of the art's area inside each fixed half, through the posed mesh
 * ({@link halfTravels}) — read off the idle's `geometry.json`. Until issue
 * #118 the halves were read off the part rendered alone at `--max 640`, a
 * binary-coverage centroid per half; every root half on the three examples
 * travels under a frame pixel, where that centroid scatters by up to 0.3 px
 * with the grid, so the ratio was set by the grid.
 *
 * Issue #231: the scene file's `not_swinging` parts are left out, each row
 * saying so, and its `rises` parts are read with the halves swapped once the
 * chain carrying each is measured to rise ({@link chainDirection}; refused by
 * name otherwise); both lists are the line's first figures. Without them the
 * line is the one written before. Issue #322: the chain is read at its last
 * link, and a declared row carries `tip_read`, the reading that let it rise.
 *
 * Issue #245: a part the scene declares `rests` — its tip at rest while its
 * root moves — is measured with the same halves and held to the opposite
 * relation: tip / root at most {@link TIP_REST_RATIO_CEILING}. Its row says
 * so first (`declared: "rests"`), the list is the line's first figure after
 * the other two, and the ceiling follows the floor.
 *
 * Issue #987: the halves are read against the bone the part hangs from
 * ({@link hangBone}, through {@link carrierFrame}), so a chain that trails its
 * body's carry is not scored as a tip that moves less; the row names that bone
 * (`hang_from`) and keeps the world reading (`world_*`). A half that travels 0
 * at the line's precision is 0, so a part that rides its carrier whole reads
 * 0 / 0 and fails, not a ratio of round-off. Issue #994 applies the fixed
 * 0.5 rig px art-grid policy to max(root, tip) of a link part after this guard.
 * Issue #1308 distinguishes a rigid 0 / 0 on a measured static carrier chain
 * with CHECK_CARRIER_NOT_EXCITED; incomplete excitation data keeps the prior
 * failure. Below-floor rows retain their policy and name the measured driver.
 */
function tipLine(inp: FullInputs, geometryPath: string, frames: number, problems: Problem[], excepted: TipExceptions, skipped: ReadingSkip<'TIP_OVER_ROOT'>): JudgementLine {
  const swing = partsTagged(inp.parts, SWING_TAGS);
  if (swing.length === 0) return skipped(`no part comes from a See-through ${tagWords(SWING_TAGS)} layer, so there is no hem or sleeve to swing`, 'no-swing-parts');
  const poses = attachmentPoses(geometryPath, frames);
  const idleGeo = readGeometry(geometryPath, frames);
  // Issue #231: a part declared `rises` is read up only when the chain carrying it does rise, measured at the setup pose.
  // Issue #322: at its last link, the end the tip half is the art of; the row says what was read.
  const risesRead = new Map<string, string>();
  if (excepted.rises.length > 0) {
    const geo = readGeometry(geometryPath, frames);
    const origins = new Map<string, SetupBone>();
    for (const b of Array.isArray(geo?.setupBones) ? geo.setupBones : []) {
      if (isRecord(b) && typeof b.name === 'string' && typeof b.worldX === 'number' && typeof b.worldY === 'number') {
        origins.set(b.name, { x: b.worldX, y: b.worldY, ...(typeof b.a === 'number' && typeof b.c === 'number' ? { a: b.a, c: b.c } : {}) });
      }
    }
    const refused: Problem[] = [];
    excepted.rises.forEach((name, i) => {
      const dir = chainDirection(inp.rig, inp.motion, name, origins);
      if ('toward' in dir && dir.toward === 'up') {
        risesRead.set(name, dir.chains.join('; '));
        return;
      }
      const risesBuild = excepted.forwardedFrom?.rises?.[name];
      refused.push({
        code: 'REQUIREMENTS_TIP_EXCEPTION',
        object: risesBuild !== undefined ? `build "${risesBuild}" check/check.json field "declared_rises"` : `${excepted.path} field "rises"[${i}]`,
        detail: `names part "${name}", whose tip is not up: ${'none' in dir ? dir.none : `its chain runs ${dir.toward} — ${dir.chains.join('; ')}`}; a part declared rises must be carried by a chain whose last link runs up at the setup pose — from its origin along its length, or, a last link with no length, from the link before's origin to its own`,
      });
    });
    refuseIfAny(refused);
  }
  const rows: Array<Record<string, unknown>> = [];
  let measured = 0;
  let failed = false;
  for (const p of swing) {
    if (excepted.not_swinging.includes(p.name)) {
      const fromBuild = excepted.forwardedFrom?.not_swinging?.[p.name];
      const unmeasuredReason: TipUnmeasuredReason = 'declared_not_swinging';
      rows.push({
        ...checkRow('TIP_OVER_ROOT.parts', 'part', false, [p.name]),
        part: p.name,
        ...(fromBuild === undefined ? {} : { forwarded_from_build: fromBuild }),
        unmeasured: fromBuild !== undefined
          ? `declared not swinging by build "${fromBuild}" check/check.json (not_swinging), so it is not held to the bar`
          : "declared not swinging by the scene file's not_swinging, so it is not held to the bar",
        unmeasured_reason: unmeasuredReason,
      });
      continue;
    }
    // Issue #349: a limb segment is rigid on its one bone and turns at its joint; it does not hang, so no tip trails a root.
    if (p.limb !== undefined) {
      const unmeasuredReason: TipUnmeasuredReason = p.limb.band !== undefined ? 'hybrid_band' : 'limb_segment';
      rows.push({ ...checkRow('TIP_OVER_ROOT.parts', 'part', false, [p.name]), part: p.name, unmeasured: p.limb.band !== undefined ? `a hybrid joint band (config.limbs.${p.limb.name}): it bends between adjacent carriers, does not hang, and is not held to the tip-over-root bar` : `a limb segment (config.limbs.${p.limb.name}), rigid on its one bone "${p.limb.bone}": it turns at its joint and does not hang, so it is not held to the bar`, unmeasured_reason: unmeasuredReason });
      continue;
    }
    const rises = excepted.rises.includes(p.name);
    const rests = excepted.rests.includes(p.name);
    const [rootHalf, tipHalf] = rises ? ['lower', 'upper'] : ['upper', 'lower'];
    const art = placedArt(p.x, p.y, readPng(join(dirname(inp.partsDir), partImageReference(p).path)));
    const shown = poses.map((f) => f.get(p.name) ?? null);
    const w = halfTravels(art, p, inp.stage, shown, rises ? 'up' : 'down');
    // Issue #987: the halves are read in the frame of the bone the part hangs from; the world reading rides beside them.
    const hanging = tipHang(inp.rig, inp.motion, p.name);
    const hangFound = hanging.bone;
    const frameOf = carrierFrame(idleGeo, hangFound);
    const hang = frameOf === null ? null : hangFound;
    const toCarrier = frameOf ?? ((_i: number, posed: readonly number[]) => posed.slice());
    const held = shown.map((f, i) => (f === null ? null : { rest: f.rest, triangles: f.triangles, posed: toCarrier(i, f.posed) }));
    const c = hang === null ? w : halfTravels(art, p, inp.stage, held, rises ? 'up' : 'down');
    // A part not declared writes the row it wrote before issue #231; a declared one says which half is its tip's.
    const rowForwardedFrom = (rises ? excepted.forwardedFrom?.rises?.[p.name] : undefined) ?? (rests ? excepted.forwardedFrom?.rests?.[p.name] : undefined);
    const said = {
      ...(rests ? { declared: 'rests' } : {}),
      ...(rises ? { tip_half: tipHalf, tip_read: risesRead.get(p.name) as string } : {}),
      ...(rowForwardedFrom === undefined ? {} : { forwarded_from_build: rowForwardedFrom }),
    };
    if (w.root === null || w.tip === null || c.root === null || c.tip === null) {
      const half = w.root === null || c.root === null ? rootHalf : tipHalf;
      const unmeasuredReason: TipUnmeasuredReason = shown[0] === null ? 'no_attachment' : 'empty_half';
      rows.push({ ...checkRow('TIP_OVER_ROOT.parts', 'part', false, [p.name]), part: p.name, ...said, unmeasured: shown[0] === null ? 'its slot shows no attachment on idle frame 0' : `on idle frame 0 the ${half} half of its box holds no art its attachment draws`, unmeasured_reason: unmeasuredReason });
      continue;
    }
    // Issue #987: a half that does not move against its carrier, read at the line's precision, is 0 and not the
    // arithmetic's residue — a rigid part reads 0 / 0, not a ratio of two round-off figures.
    const t = { root: round3(c.root) === 0 ? 0 : c.root, tip: round3(c.tip) === 0 ? 0 : c.tip };
    const ratio = t.root > 0 ? round3(t.tip / t.root) : null;
    const worldRatio = w.root > 0 ? round3(w.tip / w.root) : null;
    // Issue #245: a resting tip is held to the opposite relation — no further than its root, at the line's precision.
    const rigid = t.root === 0 && t.tip === 0;
    const ok = !rigid && (rests ? (ratio === null ? t.tip === 0 : ratio <= TIP_REST_RATIO_CEILING) : ratio === null ? t.tip > 0 : ratio >= TIP_RATIO_FLOOR);
    rows.push({ ...checkRow('TIP_OVER_ROOT.parts', 'part', !ok && !(!rigid && hanging.onLink && Math.max(c.root, c.tip) < TIP_TRAVEL_FLOOR), [p.name]), part: p.name, ...said, hang_from: hang, root_rig_px: round3(t.root), tip_rig_px: round3(t.tip), ratio, world_root_rig_px: round3(w.root), world_tip_rig_px: round3(w.tip), world_ratio: worldRatio });
    // Structural 0 / 0 stays a failure before the link-only magnitude policy (issue #994).
    if (!rigid && hanging.onLink && Math.max(c.root, c.tip) < TIP_TRAVEL_FLOOR) {
      const excitation = carrierExcitation(inp.rig, idleGeo, hangFound);
      const unmeasuredReason: TipUnmeasuredReason = 'below_travel_floor';
      rows[rows.length - 1] = { ...rows[rows.length - 1], travel_floor_rig_px: TIP_TRAVEL_FLOOR,
        measured_driver: excitation === null ? 'unavailable' : excitation.driver ?? 'none',
        unmeasured: "below half a rig pixel: the motion does not show on the art's own grid",
        unmeasured_reason: unmeasuredReason };
      continue;
    }
    measured++;
    const against = hang === null ? 'in the world' : `against \`${hang}\`, the bone it hangs from`;
    const inWorld = hang === null ? '' : `; in the world ${round3(w.tip)} and ${round3(w.root)}, ratio ${worldRatio ?? 'undefined'}`;
    const travels = `the art in its ${tipHalf} half travels ${round3(t.tip)} rig px and in its ${rootHalf} half ${round3(t.root)} rig px ${against}`;
    const excitation = rigid && hang !== null ? carrierExcitation(inp.rig, idleGeo, hang) : null;
    const stillRemedy = rigid ? `; if this part is meant to stay still, list it in the requirements JSON passed to \`--requirements\` as \`"not_swinging": [${JSON.stringify(p.name)}]\` (remove this part from \`rises\` and \`rests\` if listed there)` : '';
    if (rigid && excitation !== null && excitation.driver === null) {
      failed = true;
      rows[rows.length - 1] = { ...rows[rows.length - 1], carrier_chain: excitation.chain, measured_driver: 'none' };
      problems.push({
        code: 'CHECK_CARRIER_NOT_EXCITED',
        object: `part "${p.name}", box ${p.x},${p.y} ${p.w}x${p.h} rig px, posed by the idle's geometry${rests ? ', declared rests' : ''}${rises ? ', declared rises' : ''}`,
        detail: `${travels}; root-to-carrier chain [${excitation.chain.map(name => `\`${name}\``).join(' > ')}] has no measured world translation or affine motion on the sampled idle frames; a moving carrier or ancestor is required to measure trailing motion — excite that chain and measure again${stillRemedy}`,
      });
    } else if (!ok && rests && !rigid) {
      failed = true;
      problems.push({
        code: 'CHECK_TIP_OVER_ROOT',
        object: `part "${p.name}", box ${p.x},${p.y} ${p.w}x${p.h} rig px, posed by the idle's geometry, declared rests${rises ? ' and rises' : ''}`,
        detail: `${travels} (ratio ${ratio ?? 'undefined: the root does not move'}${inWorld}); the scene file's rests declares its tip at rest, so a ratio <= ${TIP_REST_RATIO_CEILING} is required — the tip swings: the chain's amplitudes grow toward the tip, or the tip of the mesh is weighted to a bone the idle swings; re-check STRESS_OFF_CHAIN after every remedy`,
      });
    } else if (!ok) {
      failed = true;
      // Issue #262: a root the breath carries is named with its carrier, not blamed on the chain.
      // Issue #351: when the breath carries the root and the chain is also below the bar, or when the mesh is weighted
      // off its chain without a breath carrier, name that too instead of only blaming the chain's amplitudes.
      // Issue #987: only a breath under the hang bone moves the root against it; one at or above it is in the frame.
      const carry = breathCarrier(inp.rig, inp.motion, p.name, geometryPath, frames, { art, box: p, stage: inp.stage, shown, toward: rises ? 'up' : 'down', root: t.root, tip: t.tip, hang, toCarrier });
      if (carry !== null) rows[rows.length - 1] = { ...rows[rows.length - 1], carried_by: carry.bone, breath_rig_px: round3(carry.breath), root_without_breath_rig_px: round3(carry.root), tip_without_breath_rig_px: round3(carry.tip) };
      const offChain = carry === null && round3(t.tip) > 0 ? offChainClause(inp.rig, inp.motion, p.name) : null;
      const misplaced = rises || carry !== null || offChain !== null ? null : chainRootsBelowArtClause(inp.rig, inp.motion, p, inp.stage, idleGeo?.setupBones);
      const hangName = hang === null ? 'the bone the part hangs from' : `\`${hang}\`, the bone the part hangs from`;
      const held = carry === null ? '' : `the root travels with the breath (${round3(t.root)} px of ${round3(carry.breath)} px): it is carried by \`${carry.bone}\`, which moves it more than the tip; with \`${carry.keyed}\`'s translate held still the root travels ${round3(carry.root)} rig px and the tip ${round3(carry.tip)}`;
      const heldRatio = carry === null ? '' : `ratio ${carry.root > 0 ? round3(carry.tip / carry.root) : 'undefined: the root moves only with it'}`;
      const chainRemedy = carry === null || carry.link ? '' : breathingSegmentRemedy(inp.rig, inp.motion, p.name, carry.bone, carry.keyed, hangName);
      const why =
        carry === null
          ? `${t.root === 0 && t.tip === 0 && hang !== null ? `nothing in it moves against \`${hang}\`: it rides that bone whole; ` : ''}the chain's amplitudes do not grow toward the tip, or the mesh is not weighted to the chain${offChain === null ? '' : `; ${offChain}`}`
          : carry.link
            ? `${held}, which ${carry.passes ? `the bar passes (${heldRatio})` : `is still below the bar (${heldRatio}, < ${TIP_RATIO_FLOOR})`} — \`${carry.bone}\` is a link of the chain the part hangs on, so its segment stays: key \`${carry.keyed}\`'s translate on ${hangName} or a bone above it, where this reading takes it out, not under it${carry.passes ? '' : ", and grow the chain's amplitudes toward the tip"}`
            : carry.passes
              ? `${held}, which the bar passes (${heldRatio}) — bind the root to ${hangName}, not to \`${carry.bone}\``
              : `${held}, which is still below the bar (${heldRatio}, < ${TIP_RATIO_FLOOR}) — drop the segment on \`${carry.bone}\` from \`meshes.${p.name}.segments\` (or bind the root to ${hangName}, not to \`${carry.bone}\`) and grow the chain's amplitudes toward the tip`;
      problems.push({
        code: 'CHECK_TIP_OVER_ROOT',
        object: `part "${p.name}", box ${p.x},${p.y} ${p.w}x${p.h} rig px, posed by the idle's geometry${rises ? ', declared rises' : ''}`,
        detail: `${travels} (ratio ${ratio ?? (hang === null ? 'undefined: nothing moves' : `undefined: nothing moves against \`${hang}\``)}${inWorld}); a ratio >= ${TIP_RATIO_FLOOR} is required — ${misplaced ?? why}${chainRemedy}${stillRemedy}; re-check STRESS_OFF_CHAIN after every remedy`,
      });
    }
  }
  const declared = {
    ...(excepted.not_swinging.length === 0 ? {} : { declared_not_swinging: swing.filter((p) => excepted.not_swinging.includes(p.name)).map((p) => p.name) }),
    ...(excepted.rises.length === 0 ? {} : { declared_rises: swing.filter((p) => excepted.rises.includes(p.name)).map((p) => p.name) }),
    ...(excepted.rests.length === 0 ? {} : { declared_rests: swing.filter((p) => excepted.rests.includes(p.name)).map((p) => p.name) }),
  };
  const fwdNotSwinging = Object.fromEntries(swing.filter((p) => excepted.forwardedFrom?.not_swinging?.[p.name] !== undefined).map((p) => [p.name, excepted.forwardedFrom!.not_swinging![p.name]]));
  const fwdRises = Object.fromEntries(swing.filter((p) => excepted.forwardedFrom?.rises?.[p.name] !== undefined).map((p) => [p.name, excepted.forwardedFrom!.rises![p.name]]));
  const fwdRests = Object.fromEntries(swing.filter((p) => excepted.forwardedFrom?.rests?.[p.name] !== undefined).map((p) => [p.name, excepted.forwardedFrom!.rests![p.name]]));
  const forwardedMap = {
    ...(Object.keys(fwdNotSwinging).length === 0 ? {} : { not_swinging: fwdNotSwinging }),
    ...(Object.keys(fwdRises).length === 0 ? {} : { rises: fwdRises }),
    ...(Object.keys(fwdRests).length === 0 ? {} : { rests: fwdRests }),
  };
  const forwardedBlock = Object.keys(forwardedMap).length === 0 ? {} : { forwarded_from_build: forwardedMap };
  const figures = { ...declared, ...forwardedBlock, instrument: TIP_INSTRUMENT, parts: rows, ratio_floor: TIP_RATIO_FLOOR,
    ...(excepted.rests.length === 0 ? {} : { rest_ratio_ceiling: TIP_REST_RATIO_CEILING }) };
  if (measured === 0) {
    const reasons = rows.map((r) => {
      const travel = r.travel_floor_rig_px === undefined ? '' : `; root ${String(r.root_rig_px)} rig px, tip ${String(r.tip_rig_px)} rig px, floor ${String(r.travel_floor_rig_px)} rig px; measured driver ${String(r.measured_driver)}`;
      return `${String(r.part)}: ${String(r.unmeasured)}${travel}`;
    });
    const skipCode = rows.length > 0 && rows.every((r) => r.unmeasured_reason === 'below_travel_floor') ? 'below-travel-floor' : 'no-reading';
    return { ...skipped(`none of ${quoteParts(swing)} could be measured: ${reasons.join('; ')}`, skipCode),
      ...figures };
  }
  return { status: failed ? 'FAIL' : 'PASS', ...figures };
}

/**
 * When a failing weighted mesh rides a chain (`chainsCarrying`) and also carries positive weight on a bone off that
 * chain (neither a link nor under one, as {@link stressPlan} reads it), name the off-chain bones and their vertex
 * counts so `CHECK_TIP_OVER_ROOT` does not only blame the chain's amplitudes (issue #351).
 */
function offChainClause(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string): string | null {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = skin[part];
  const atts: unknown[] = isRecord(onSlot) ? (isRecord(onSlot[part]) ? [onSlot[part]] : Object.values(onSlot)) : [];
  const weighted = atts.filter((a): a is Record<string, unknown> & { weights: unknown[] } => isRecord(a) && Array.isArray(a.weights));
  if (weighted.length === 0) return null;
  const { found } = chainsCarrying(rig, motion, part);
  if (found.length === 0) return null;
  const links = new Set(found.flat());
  const onChain = (b: string): boolean => {
    const seen = new Set<string>();
    for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
      if (links.has(x)) return true;
      seen.add(x);
    }
    return false;
  };
  const off = new Map<string, { vertices: number; largest: number }>();
  let of = 0;
  for (const a of weighted) {
    for (const v of a.weights) {
      of++;
      const ws = (Array.isArray(v) ? v : []).filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') as Array<{ bone: string; weight: number }>;
      for (const w of ws) {
        if (onChain(w.bone) || w.weight <= 0) continue;
        const e = off.get(w.bone) ?? { vertices: 0, largest: 0 };
        e.vertices++;
        e.largest = Math.max(e.largest, w.weight);
        off.set(w.bone, e);
      }
    }
  }
  if (off.size === 0) return null;
  const list = [...off].map(([bone, e]) => `"${bone}" (${e.vertices} of ${of} vertices, largest weight ${round3(e.largest)})`).join(', ');
  const drop = off.size === 1 ? `"${[...off.keys()][0]}"` : 'each of those bones';
  return `it is weighted off the chain to ${list} — drop the segment on ${drop} in \`meshes.${part}.segments\`, or grow the chain's amplitudes toward the tip`;
}

/** #752: a failing hanging part whose carrying pivots all sit below its art needs their placement named, not larger angles. */
export function chainRootsBelowArtClause(
  rig: Record<string, unknown>, motion: Record<string, unknown>, part: Pick<PartRecord, 'name' | 'y' | 'h'>,
  stage: StageBox, setupBones: unknown,
): string | null {
  const { found } = chainsCarrying(rig, motion, part.name);
  if (found.length === 0 || !Array.isArray(setupBones)) return null;
  const origins = new Map(setupBones.filter(isRecord).filter((b) => typeof b.name === 'string' && typeof b.worldX === 'number' && typeof b.worldY === 'number').map((b) => [String(b.name), { x: b.worldX as number, y: b.worldY as number }]));
  const roots = found.map((chain) => {
    const at = origins.get(chain[0]);
    return at === undefined ? null : { chain, x: at.x - stage.x, y: cropToSpineY(at.y - stage.y, stage.height) };
  });
  if (roots.some((r) => r === null || !Number.isFinite(r.x) || !Number.isFinite(r.y) || r.y <= part.y + part.h)) return null;
  const placed = roots.filter((r): r is NonNullable<typeof r> => r !== null);
  const list = placed.map((r) => `${r.chain.join(' > ')} at crop [${round3(r.x)}, ${round3(r.y)}]`).join('; ');
  return `the carrying chains' roots are below the art: ${list}; the part's crop y range is ${part.y}..${part.y + part.h} — re-place these chains' \`bones\` \`points\` / \`tip\` across this art, rooting them in its upper half (y ${part.y}..${part.y + part.h / 2}) and ending in its lower half (y ${part.y + part.h / 2}..${part.y + part.h}); \`propose\` on these assembled parts drafts those positions; increasing amplitudes leaves the root positions unchanged`;
}

/**
 * The bone a failing part's root travels with, when that is the breath's (issues #262, #351). The breath is every idle
 * track that translates a bone ({@link BREATH_PROPS}), each read on its own: `K` the bone it keys. Its motion is
 * `K`'s world origin less where `K`'s parent carries `K`'s setup position, frame by frame — what the translate keys
 * add — and the breath's travel is that, less its frame-0 value, at its largest. The part (one weighted mesh; a
 * region is carried whole and cannot stretch) is posed again with that motion taken out of every vertex in
 * proportion to its weight on `K` and the bones under it, and its halves measured as {@link halfTravels} measures
 * them. The root travels with the breath when the breath adds more to the root's travel than to the tip's and the tip
 * moves above 0 at the line's precision (round3); `passes` records whether, held still, the halves pass the bar
 * (tip >= {@link TIP_RATIO_FLOOR} x root). The carrier named is the bone the part is bound to ({@link boundBones}) at
 * or under `K` that no other such bone is above. Null otherwise.
 *
 * Issue #987: the halves are read in the frame of the bone the part hangs from (`m.hang`), so only a breath keyed
 * strictly under that bone is read, and the held pose goes through the same frame (`m.toCarrier`). Before #987 a
 * sleeve whose chain rides `chest` was named carried by the chain's own first link, and the advice told the author to
 * drop that link's segment; the breath on `chest` is now in the frame and carries nothing. `link` says the carrier
 * named is a link of a chain `CHAIN_LAG` reads, whose segment the advice must not tell the author to drop.
 */
function breathCarrier(
  rig: Record<string, unknown>,
  motion: Record<string, unknown>,
  part: string,
  geometryPath: string,
  frames: number,
  m: {
    art: ArtMask;
    box: { x: number; y: number; w: number; h: number };
    stage: StageBox;
    shown: ReadonlyArray<PosedAttachment | null>;
    toward: 'down' | 'up';
    root: number;
    tip: number;
    hang: string | null;
    toCarrier: (i: number, posed: readonly number[]) => number[];
  },
): { bone: string; keyed: string; breath: number; root: number; tip: number; passes: boolean; link: boolean } | null {
  const anims = isRecord(motion.animations) ? motion.animations : {};
  const idle = isRecord(anims.idle) ? anims.idle : {};
  const keyed = [...new Set((Array.isArray(idle.tracks) ? idle.tracks : []).filter(isRecord).filter((t) => typeof t.bone === 'string' && typeof t.property === 'string' && BREATH_PROPS.includes(t.property)).map((t) => String(t.bone)))];
  if (keyed.length === 0) return null;
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const setupAt = new Map(bones.map((b) => [String(b.name), [typeof b.x === 'number' ? b.x : 0, typeof b.y === 'number' ? b.y : 0] as const]));
  const atOrUnder = (b: string, anc: string): boolean => {
    const seen = new Set<string>();
    for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
      if (x === anc) return true;
      seen.add(x);
    }
    return false;
  };
  // The one weighted mesh the part draws, its weights in the order of the geometry's vertices.
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = skin[part];
  const atts = isRecord(onSlot) ? (isRecord(onSlot[part]) ? [onSlot[part]] : Object.values(onSlot)) : [];
  const first = m.shown[0];
  if (atts.length !== 1 || first === null || first === undefined) return null;
  const att = atts[0];
  if (!isRecord(att) || !Array.isArray(att.weights) || att.weights.length * 2 !== first.rest.length) return null;
  const weights = att.weights.map((v) => (Array.isArray(v) ? v.filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') : []));
  const geo = readGeometry(geometryPath, frames);
  if (geo === null) return null;
  const world = (bs: unknown, name: string): BoneWorld | null => {
    const b = Array.isArray(bs) ? bs.filter(isRecord).find((x) => x.name === name) : undefined;
    if (b === undefined) return null;
    const f = [b.a, b.b, b.c, b.d, b.worldX, b.worldY];
    if (!f.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
    return { a: b.a as number, b: b.b as number, c: b.c as number, d: b.d as number, worldX: b.worldX as number, worldY: b.worldY as number };
  };
  const bound = [...boundBones(rig, part)];
  const links = new Set(chainFigures(rig, motion).chains.filter((c) => c.length >= 2).flatMap((c) => c.map((l) => l.bone)));
  for (const k of keyed) {
    // Issue #987: a breath at or above the hang bone is in the frame the halves are read in, so it carries nothing.
    if (m.hang !== null && (k === m.hang || !atOrUnder(k, m.hang))) continue;
    const under = bound.filter((b) => atOrUnder(b, k));
    const carrier = under.find((b) => !under.some((o) => o !== b && atOrUnder(b, o)));
    if (carrier === undefined) continue;
    // What the translate keys add to K's world origin, frame by frame, less frame 0's.
    const [lx, ly] = setupAt.get(k) ?? [0, 0];
    const pk = parent.get(k) ?? null;
    const added: Array<[number, number] | null> = geo.frameBones.map((bs) => {
      const w = world(bs, k);
      if (w === null) return null;
      const pw = pk === null ? { a: 1, b: 0, c: 0, d: 1, worldX: 0, worldY: 0 } : world(bs, pk);
      if (pw === null) return null;
      return [w.worldX - (pw.a * lx + pw.b * ly + pw.worldX), w.worldY - (pw.c * lx + pw.d * ly + pw.worldY)];
    });
    const a0 = added[0];
    if (a0 === null || added.some((d) => d === null)) continue;
    const delta = (added as Array<[number, number]>).map(([x, y]) => [x - a0[0], y - a0[1]] as const);
    const breath = Math.max(...delta.map(([x, y]) => edgeLength(x, y)));
    if (!(breath > 0)) continue;
    const share = weights.map((v) => v.filter((w) => atOrUnder(String(w.bone), k)).reduce((s, w) => s + (w.weight as number), 0));
    const held = m.shown.map((f, i) => (f === null ? null : { rest: f.rest, triangles: f.triangles, posed: m.toCarrier(i, f.posed.map((v, j) => v - share[j >> 1] * delta[i][j & 1])) }));
    const t = halfTravels(m.art, m.box, m.stage, held, m.toward);
    if (t.root === null || t.tip === null) continue;
    if (!(m.root - t.root > Math.max(0, m.tip - t.tip)) || round3(t.tip) === 0) continue;
    return { bone: carrier, keyed: k, breath, root: t.root, tip: t.tip, passes: t.tip >= TIP_RATIO_FLOOR * t.root, link: links.has(carrier) };
  }
  return null;
}

/** Issue #1358: options for a breathing mesh carrier below one keyed chain link, without guessing a binding. */
function breathingSegmentRemedy(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string, carrier: string, keyed: string, hangName: string): string {
  const { found, bound } = chainsCarrying(rig, motion, part);
  if (found.length !== 1) return '';
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const parent = new Map(bones.filter(b => typeof b.name === 'string').map(b => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const under = (bone: string, ancestor: string): boolean => {
    const seen = new Set<string>();
    for (let at: string | null = bone; at !== null && !seen.has(at); at = parent.get(at) ?? null) {
      if (at === ancestor) return true;
      seen.add(at);
    }
    return false;
  };
  const chain = found[0];
  const at = chain.findLastIndex(link => under(carrier, link));
  if (at < 0) return '';
  const next = chain[at + 1];
  const after = chain[at + 2];
  // Name only an existing bound carrier under the immediate next link, never an inferred control-twin mapping.
  const targets = next === undefined ? [] : [...bound].filter(bone => bone !== carrier && under(bone, next) && (after === undefined || !under(bone, after)));
  const rebind = targets.length === 1
    ? `try rebinding the lower segment on \`${carrier}\` to its existing carrier \`${targets[0]}\` under the next keyed link \`${next}\`, or `
    : '';
  return `; this breathing carrier is inside the keyed chain: binding it to ${hangName} can fail STRESS_OFF_CHAIN while passing TIP_OVER_ROOT; ${rebind}try moving \`${keyed}\`'s translate to ${hangName} or an ancestor; these options must be measured on this rig`;
}

/**
 * Which way the chain carrying a part runs at its tip (issues #231, #322), for
 * a part the scene declares `rises`: the bones its attachments are bound to in
 * the default skin (a mesh's weights, or its slot's bone); the leaves among
 * them — those with no other of them below — walked up the bone tree to the
 * first link of a chain `CHAIN_LAG` reads ({@link chainFigures}: two or more
 * rotate-keyed links, each under the one before at one period). Each chain so
 * found is read at its **last link** ({@link chainToward}), the end
 * `TIP_OVER_ROOT`'s tip half is the art of: from the link's setup-pose origin
 * along its `length` in rig.json on its world x axis — the extent the rig
 * stage turns a link to (issue #73) — or, a last link with no length, from the
 * link before's origin to its own, the last extent the skeleton states. Until
 * #322 it was the first link's origin to the last's, which reads a chain that
 * hangs and then rises — a folded arm — as down, and on a two-link chain read
 * the first link only. `{ none }`, the reason, when no leaf is under a chain,
 * when a last link runs as far across as along, or when the part's chains run
 * different ways.
 */
export function chainDirection(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string, origins: ReadonlyMap<string, SetupBone>): { toward: Toward; chains: string[] } | { none: string } {
  const { found, bound } = chainsCarrying(rig, motion, part);
  const boundText = [...bound].map((b) => `"${b}"`).join(', ') || 'no bone';
  if (found.length === 0) return { none: `it rides no chain: none of the bones it is bound to (${boundText}) is under a chain of rotate-keyed links` };
  const lengths = new Map<string, number>();
  for (const b of (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord)) if (typeof b.name === 'string' && typeof b.length === 'number' && b.length > 0) lengths.set(b.name, b.length);
  const read = found.map((c) => {
    const last = c[c.length - 1];
    const before = c[c.length - 2];
    const label = c.join(' > ');
    const z = origins.get(last);
    const len = lengths.get(last);
    if (z === undefined) return { label, toward: null, text: `${label}: no setup-pose origin for ${last} in the idle's geometry` };
    let dx: number;
    let dy: number;
    let how: string;
    if (len !== undefined) {
      if (z.a === undefined || z.c === undefined) return { label, toward: null, text: `${label}: no setup-pose axis (a, c) for its last link ${last} in the idle's geometry` };
      dx = len * z.a;
      dy = len * z.c;
      how = `its last link ${last}, from its origin along its length ${len},`;
    } else {
      const a = origins.get(before);
      if (a === undefined) return { label, toward: null, text: `${label}: no setup-pose origin for ${before} in the idle's geometry` };
      dx = z.x - a.x;
      dy = z.y - a.y;
      how = `its last link ${last}, which has no length, from ${before}'s origin to its own,`;
    }
    const toward = chainToward(dx, dy);
    return { label, toward, text: `${label}: ${how} ${toward === null ? 'runs as far across as along' : `runs ${toward}`} (${round3(dx)}, ${round3(dy)} world px)` };
  });
  const ways = [...new Set(read.map((r) => r.toward))];
  if (ways.length !== 1 || ways[0] === null) return { none: `its chains do not run one way at the tip: ${read.map((r) => r.text).join('; ')}` };
  return { toward: ways[0], chains: read.map((r) => r.text) };
}

export function headBoneOf(inp: Pick<FullInputs, 'rig' | 'parts'>): HeadBone {
  const face = partsTagged(inp.parts, FACE_TAGS);
  if (face.length === 0) return { none: `no part comes from a See-through ${tagWords(FACE_TAGS)} layer` };
  const slotBone = new Map((Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((sl) => [String(sl.name), typeof sl.bone === 'string' ? sl.bone : null]));
  const bones = [...new Set(face.map((p) => slotBone.get(p.name) ?? null))];
  if (bones.length === 1 && bones[0] !== null) return { bone: bones[0] };
  return { none: `the face parts ride ${face.map((p) => `"${p.name}" on ${JSON.stringify(slotBone.get(p.name) ?? null)}`).join(', ')}; the head frame is one bone's, so they must share a slot bone` };
}

/**
 * (7) Nothing moves that should hold still (issue #123), read off the idle's
 * posed geometry. The face half asks whether the face and the parts drawn
 * over it that the head carries keep their place relative to the head bone —
 * the bone the face's slot rides — over the idle; the feet half whether the
 * feet keep theirs on the screen (they ride the root, which the idle does not
 * key, so the screen is their own frame).
 *
 * The face's still set, derived from the rig and the motion, never from a
 * list: the `face` slots, and every slot drawn after the first of them whose
 * art overlaps a face part's art at the setup pose, whose every attachment the
 * head bone alone carries ({@link ridesOnly}), and which the idle does not key
 * by slot ({@link idleDrivenSlots}, reported as `driven_slots`). The features
 * the blink and the brows move ride bones of their own, so they are not in it.
 * The feet's still set is the `footwear` slots.
 *
 * Each still slot's art is carried through its posed attachment back into the
 * reference frame on every idle frame and compared with its setup position
 * ({@link stillReading}); the figure is the largest displacement, with the RMS
 * beside it, and the bar is the arithmetic's own tolerance
 * ({@link stillTolerance}) — nothing may move. How far another slot's art
 * swings into the region (`face` on top at the setup pose, clear of where the
 * features go; `footwear` on top) is reported per slot, `crossing`, with no
 * bar ({@link crossingOf}). No render grid enters either half.
 */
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
  const slotParts = checkSlotParts(inp.rig, inp.parts.parts.map(p => p.name), inp.parts.alternates?.map(set => set.name) ?? []);
  const face = partsTagged(inp.parts, FACE_TAGS);
  const { all: allFeet, held: feet, declared } = plantedFeet(inp.parts, notPlanted);
  const eligible = face.length > 0 || feet.length > 0;
  if (face.length === 0 && allFeet.length === 0) return skipped(`no part comes from a See-through ${tagWords([...FACE_TAGS, ...FEET_TAGS])} layer, so there is no still region to read`, 'no-eligible-region');
  if (geo === null) return skipped(`${GEOMETRY_FILE} does not exist; \`rigc render --geometry\` (rig-c ${RIGC_GEOMETRY_VERSION} or later) writes it, and the still regions are read off it`, eligible ? 'no-reading' : 'no-eligible-region');
  const H = inp.parts.rig_size[1];
  const W = inp.parts.rig_size[0];
  const poses = attachmentPoses(geometryPath, idle.written);
  const top = topmostIndex(inp.parts, (i) => readPng(join(dirname(inp.partsDir), partImageReference(inp.parts.parts[i]).path)));
  const index = new Map(inp.parts.parts.map((p, i) => [p.name, i]));
  const record = new Map(inp.parts.parts.map((p) => [p.name, p]));
  const slots = (Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((sl) => ({ name: String(sl.name), bone: typeof sl.bone === 'string' ? sl.bone : undefined }));
  const slotBone = new Map(slots.map((sl) => [sl.name, sl.bone]));
  const arts = new Map<string, ArtMask>();
  const artOf = (name: string): ArtMask => {
    let a = arts.get(name);
    if (a === undefined) {
      const p = record.get(name) as PartRecord;
      a = placedArt(p.x, p.y, readPng(join(dirname(inp.partsDir), partImageReference(p).path)));
      arts.set(name, a);
    }
    return a;
  };
  const shownOf = (slot: string): Array<PosedTriangles | null> => poses.map((f) => f.get(slot) ?? null);
  const frameIndex = (k: number | null): number | null => (k === null ? null : idle.frames[k].index);

  /** The still set measured in one frame, and every later slot's crossing into `region`. */
  const half = (still: readonly string[], firstSlot: number, maps: readonly FrameMap[], entryMax: number, coordFloor: number, region: RigRegion): StillHalf => {
    const rows: Array<Record<string, unknown>> = [];
    const over: StillHalf['over'] = [];
    let worst: { slot: string; max: number; frame: number | null } | null = null;
    let sumSq = 0;
    let weight = 0;
    let coordMax = coordFloor;
    const readings = still.map((slot) => ({ slot, r: stillReading(artOf(slot), inp.stage, shownOf(slot), maps) }));
    for (const { r } of readings) coordMax = Math.max(coordMax, r.coordMax);
    const tolerance = stillTolerance(coordMax, entryMax);
    for (const { slot, r } of readings) {
      if (r.max === null) {
        rows.push({ ...checkSlotRow('STILL_REGIONS_DARK.*.still_slots', false, slot, slotParts), slot, unmeasured: 'no idle frame shows it' });
        continue;
      }
      sumSq += r.sumSq;
      weight += r.weight;
      rows.push({ ...checkSlotRow('STILL_REGIONS_DARK.*.still_slots', r.max > tolerance, slot, slotParts), slot, max_rig_px: sig4(r.max), rms_rig_px: sig4(r.weight > 0 ? Math.sqrt(r.sumSq / r.weight) : 0) });
      if (worst === null || r.max > worst.max) worst = { slot, max: r.max, frame: frameIndex(r.frame) };
      if (r.max > tolerance) over.push({ slot, max: r.max, frame: frameIndex(r.frame) as number });
    }
    const crossing: Array<Record<string, unknown>> = [];
    for (const sl of slots.slice(firstSlot + 1)) {
      if (still.includes(sl.name) || !record.has(sl.name)) continue;
      const c = crossingOf(artOf(sl.name), inp.stage, shownOf(sl.name), maps, region);
      // Art that only touches the region within the arithmetic's tolerance has not entered it.
      if (c !== null && c.depth > tolerance) crossing.push({ ...checkSlotRow('STILL_REGIONS_DARK.*.crossing', true, sl.name, slotParts), slot: sl.name, depth_rig_px: round3(c.depth), area_rig_px2: round3(c.area), frame: frameIndex(c.frame) });
    }
    const rms = weight > 0 ? Math.sqrt(sumSq / weight) : 0;
    return {
      figures: {
        instrument: STILL_INSTRUMENT,
        still_slots: rows,
        max_rig_px: worst === null ? null : sig4(worst.max),
        // Where the largest displacement is, only when it is a motion: below the tolerance it is rounding, and its place is noise.
        at: worst === null || worst.max <= tolerance ? null : { slot: worst.slot, frame: worst.frame },
        rms_rig_px: sig4(rms),
        tolerance_rig_px: sig4(tolerance),
        crossing,
      },
      over,
      rms,
      tolerance,
    };
  };
  const regionOf = (idx: ReadonlySet<number>, exclude: readonly WorldBox[]): RigRegion => {
    const data = new Uint8Array(W * H);
    for (let v = 0; v < H; v++) {
      for (let u = 0; u < W; u++) {
        if (!idx.has(top[v * W + u])) continue;
        const x0 = inp.stage.x + u;
        const y1 = inp.stage.y + cropToSpineY(v, H);
        if (exclude.some((e) => x0 + 1 > e.x0 && x0 < e.x1 && y1 > e.y0 && y1 - 1 < e.y1)) continue;
        data[v * W + u] = 1;
      }
    }
    return { width: W, height: H, data };
  };
  const firstOf = (names: readonly string[]): number => Math.min(...names.map((n) => slots.findIndex((sl) => sl.name === n)).filter((i) => i >= 0));

  type FaceHalfResult =
    | { kind: 'measured'; block: Record<string, unknown> }
    | { kind: 'all-driven'; reason: string; block: Record<string, unknown> }
    | { kind: 'unmeasured'; reason: string };

  const faceHalf = (): FaceHalfResult => {
    if (face.length === 0) return { kind: 'unmeasured', reason: `no part comes from a See-through ${tagWords(FACE_TAGS)} layer` };
    const head = headBoneOf(inp);
    if (!('bone' in head)) return { kind: 'unmeasured', reason: `no head bone to measure it in: ${head.none}` };
    const track = boneTrackOf(geo, geometryPath, idle, head.bone);
    if (typeof track === 'string') return { kind: 'unmeasured', reason: track };
    const maps: FrameMap[] = [];
    for (const f of track.frames) {
      const m = setupToFrame(track.setup, f);
      if (m === null) return { kind: 'unmeasured', reason: `the head bone "${head.bone}" has a singular setup transform, so there is no head frame to carry the face into` };
      maps.push(m);
    }
    const entries = [track.setup, ...track.frames];
    const entryMax = Math.max(...entries.map((b) => Math.max(Math.abs(b.a), Math.abs(b.b), Math.abs(b.c), Math.abs(b.d))));
    const coordFloor = Math.max(...entries.map((b) => Math.max(Math.abs(b.worldX), Math.abs(b.worldY))));
    // The features are left out of the region where they go in the head's frame, not only where they sit at rest.
    const features = partsTagged(inp.parts, FACE_FEATURE_TAGS);
    const swept: WorldBox[] = [];
    for (const p of features) {
      const ft = boneTrackOf(geo, geometryPath, idle, slotBone.get(p.name) ?? '');
      if (typeof ft === 'string') return { kind: 'unmeasured', reason: `no track for feature "${p.name}"'s bone: ${ft}` };
      const sb = sweptBox(partWorldBox(p, H, inp.stage), ft, track);
      if (sb === null) return { kind: 'unmeasured', reason: `feature "${p.name}"'s bone or the head bone "${head.bone}" has a singular transform on a frame, so where the feature goes in the head's frame is not known` };
      swept.push(sb);
    }
    const faceNames = face.map((p) => p.name);
    const first = firstOf(faceNames);
    const faceArt = faceNames.map(artOf);
    const overFace = (name: string): boolean => {
      const a = artOf(name);
      return faceArt.some((f) => {
        for (let y = Math.max(a.y, f.y); y < Math.min(a.y + a.height, f.y + f.height); y++) {
          for (let x = Math.max(a.x, f.x); x < Math.min(a.x + a.width, f.x + f.width); x++) if (a.data[(y - a.y) * a.width + x - a.x] === 1 && f.data[(y - f.y) * f.width + x - f.x] === 1) return true;
        }
        return false;
      });
    };
    const directDriven = idleDrivenSlots(inp.motion);
    const sliderDriven = idleSliderDrivenSlots(inp.rig, inp.motion);
    const candidates = [...faceNames];
    for (const sl of slots.slice(first + 1)) {
      if (candidates.includes(sl.name) || !record.has(sl.name) || !ridesOnly(inp.rig, sl.name, sl.bone, head.bone) || !overFace(sl.name)) continue;
      candidates.push(sl.name);
    }
    const driven: string[] = [];
    const still: string[] = [];
    const sliderDrivenRecord: Record<string, string[]> = {};
    for (const name of candidates) {
      const dials = sliderDriven.get(name);
      if (directDriven.has(name) || dials !== undefined) {
        driven.push(name);
        if (dials !== undefined) sliderDrivenRecord[name] = dials;
      } else {
        still.push(name);
      }
    }
    const sliderBlock = Object.keys(sliderDrivenRecord).length === 0 ? {} : { slider_driven_slots: sliderDrivenRecord };
    const h = half(still, first, maps, entryMax, coordFloor, regionOf(new Set(face.map((p) => index.get(p.name) as number)), swept));
    if (still.length === 0) {
      const drivenDesc = driven.map((slot) => {
        const dials = sliderDrivenRecord[slot];
        return dials !== undefined
          ? `"${slot}" (slider dial ${dials.map((d) => `"${d}"`).join(', ')})`
          : `"${slot}" (idle slot track)`;
      }).join(', ');
      const reason = `every face still-set slot is driven on the idle: ${drivenDesc}`;
      return {
        kind: 'all-driven',
        reason,
        block: { parts: faceNames, head_bone: head.bone, unmeasured: reason, driven_slots: driven, ...sliderBlock, crossing: h.figures.crossing },
      };
    }
    for (const o of h.over) {
      problems.push({
        code: 'CHECK_STILL_REGIONS_DARK',
        object: `slot "${o.slot}" of the face's still set (${still.map((n) => `"${n}"`).join(', ')}), in the frame of its head bone "${head.bone}"`,
        detail: `its art moves ${sig4(o.max)} rig px relative to that bone at idle frame ${o.frame} (RMS over the still set ${sig4(h.rms)}); at most ${sig4(h.tolerance)} rig px is required — the arithmetic's own rounding, so nothing may move — a mesh over the face weighted to a bone the head does not carry, or the face mesh deformed by another bone`,
      });
    }
    return { kind: 'measured', block: { parts: faceNames, head_bone: head.bone, ...h.figures, driven_slots: driven, ...sliderBlock } };
  };

  const feetHalf = (): Record<string, unknown> | string => {
    if (allFeet.length === 0) return `no part comes from a See-through ${tagWords(FEET_TAGS)} layer`;
    if (feet.length === 0) return noneHeldText(declared, forwardedNotPlanted);
    const names = feet.map((p) => p.name);
    const h = half(names, firstOf(names), poses.map(() => null), 1, 0, regionOf(new Set(feet.map((p) => index.get(p.name) as number)), []));
    for (const o of h.over) {
      problems.push({
        code: 'CHECK_STILL_REGIONS_DARK',
        object: `slot "${o.slot}" of the feet (${names.map((n) => `"${n}"`).join(', ')}), in screen space`,
        detail: `its art moves ${sig4(o.max)} rig px at idle frame ${o.frame} (RMS over the feet ${sig4(h.rms)}); at most ${sig4(h.tolerance)} rig px is required — the arithmetic's own rounding — something that should hold still moves: a mesh weighted to a swinging bone, or a part that rides the wrong bone`,
      });
    }
    return { parts: names, ...h.figures };
  };

  const f = faceHalf();
  const t = feetHalf();
  const fwdFeetEntries = declared
    .filter((n) => forwardedNotPlanted?.[n] !== undefined)
    .map((n) => [n, forwardedNotPlanted![n]] as const);
  const fwdFeetBlock = fwdFeetEntries.length === 0 ? {} : { forwarded_from_build: { not_planted: Object.fromEntries(fwdFeetEntries) } };
  // Issue #231: a declaration is the feet half's first figure, measured or not.
  const said = declared.length === 0 ? {} : { declared_not_planted: declared, ...fwdFeetBlock };
  if (f.kind === 'unmeasured' && typeof t === 'string') {
    const got = skipped(`face: ${f.reason}; feet: ${t}`, eligible ? 'no-reading' : 'no-eligible-region');
    return Object.keys(fwdFeetBlock).length === 0 ? got : { ...got, feet: { ...said, unmeasured: t } };
  }
  if (f.kind === 'all-driven' && typeof t === 'string') {
    return {
      ...skipped(`face: ${f.reason}; feet: ${t}`, 'no-eligible-region'),
      face: f.block,
      feet: { ...said, unmeasured: t },
    };
  }
  const failed = problems.some((q) => q.code === 'CHECK_STILL_REGIONS_DARK');
  return {
    status: failed ? 'FAIL' : 'PASS',
    face: f.kind === 'unmeasured' ? { unmeasured: f.reason } : f.block,
    feet: typeof t === 'string' ? { ...said, unmeasured: t } : { ...said, ...t },
  };
}

/**
 * (3) Down every chain the phase lags and the amplitude does not shrink, read off motion.json's rotate tracks.
 *
 * Issue #245: a chain that carries a part the scene file declares `rests` ({@link chainsCarrying}) is held to the
 * opposite amplitude relation — non-increasing toward the tip, the tip moving no more than the root, as
 * `TIP_OVER_ROOT` holds the part. The lag is not relaxed: the declaration says how far the tip moves, not when.
 * The declared parts are the line's first figure (`declared_rests`), and the chains they hold, `resting_chains`,
 * follow it; a declared part no chain carries is named in neither. Without the field the line is the one written
 * before.
 */
export function chainLine(inp: Pick<CheckInputs, 'rig' | 'motion'>, problems: Problem[], declared: ChainRests = NO_CHAIN_RESTS): JudgementLine {
  const cf = chainFigures(inp.rig, inp.motion);
  const long = cf.chains.filter((c) => c.length >= 2);
  // Issue #245: each resting chain by its first link, with the declared parts that ride it, in the file's order.
  const resting = new Map<string, string[]>();
  for (const part of declared.rests) {
    for (const c of chainsCarrying(inp.rig, inp.motion, part).found) resting.set(c[0], [...(resting.get(c[0]) ?? []), part]);
  }
  const restingChains = long.filter((c) => resting.has(c[0].bone));
  const said = declared.rests.length === 0 ? {} : { declared_rests: [...declared.rests], resting_chains: restingChains.map((c) => c.map((l) => l.bone).join(' > ')) };
  if (cf.edges.length === 0 && long.length === 0) {
    return skip(`no idle "rotate" track sits under another at the same period${cf.unread.length > 0 ? ` (unread, not sampled sines: ${cf.unread.join(', ')})` : ''}, so there is no chain to lag`);
  }
  const violations: string[] = [];
  for (const e of cf.edges) {
    if (round3(e.step) < CHAIN_LAG_MIN_STEP) {
      const v = `"${e.child}" follows its keyed ancestor "${e.parent}" by ${fmt3(e.step)} cycle(s)`;
      violations.push(v);
      problems.push({ code: 'CHECK_CHAIN_LAG', object: `bone "${e.child}" under "${e.parent}"`, detail: chainStepDetail(e) });
    }
  }
  for (const c of long) {
    const rests = resting.get(c[0].bone);
    for (let i = 1; i < c.length; i++) {
      const a = round3(c[i - 1].reading.amp);
      const b = round3(c[i].reading.amp);
      if (rests !== undefined) {
        if (b > a) {
          violations.push(`"${c[i].bone}" swings ${fmt3(b)} over "${c[i - 1].bone}"'s ${fmt3(a)} in a chain declared resting`);
          problems.push({
            code: 'CHECK_CHAIN_LAG',
            object: `bone "${c[i].bone}" in the chain from "${c[0].bone}", which carries ${rests.map((n) => `"${n}"`).join(', ')}, declared rests by ${declared.path}`,
            detail: `amplitude ${fmt3(b)} above the link above's ${fmt3(a)}; non-increasing down the chain is required — the scene file's rests declares the tip at rest, so it moves no more than the root ("amps" shrink toward the tip)`,
          });
        }
        continue;
      }
      if (b < a) {
        violations.push(`"${c[i].bone}" swings ${fmt3(b)} under "${c[i - 1].bone}"'s ${fmt3(a)}`);
        problems.push({ code: 'CHECK_CHAIN_LAG', object: `bone "${c[i].bone}" in the chain from "${c[0].bone}"`, detail: `amplitude ${fmt3(b)} below the link above's ${fmt3(a)}; non-decreasing down the chain is required — "amps" grow toward the tip` });
      }
    }
  }
  const minStep = cf.edges.length === 0 ? null : round3(Math.min(...cf.edges.map((e) => e.step)));
  return {
    status: violations.length === 0 ? 'PASS' : 'FAIL',
    ...said,
    chains: long.map((c) => `${c.map((l) => l.bone).join(' > ')}: period ${round3(c[0].reading.period)}s, phase ${c.map((l) => fmt3(l.reading.phase)).join(' ')}, amp ${c.map((l) => fmt3(l.reading.amp)).join(' ')}`),
    lags: cf.edges.map((e) => `${e.parent} > ${e.child} ${e.step >= 0 ? '+' : ''}${fmt3(e.step)}`),
    min_step: minStep,
    step_floor: CHAIN_LAG_MIN_STEP,
    other_period: cf.otherPeriod.map((e) => `${e.parent} > ${e.child}`),
    unread: cf.unread,
    first_violation: violations[0] ?? null,
  };
}

/** (2) The setup pose with the blink tracks held at their closed value, against the setup pose, inside the eye box. */
function blinkLine(
  inp: CheckInputs,
  eyes: readonly PartRecord[],
  shut: ReturnType<typeof blinkTracks>,
  open: FrameSet,
  closed: FrameSet,
  idle: FrameSet,
  H: number,
  problems: Problem[],
): JudgementLine {
  if (!sameViewport(open.viewport, closed.viewport)) return skip(`the closed-eye render's grid ${JSON.stringify(closed.viewport)} is not the setup still's ${JSON.stringify(open.viewport)}, so the two cannot be compared pixel for pixel`);
  const box = frameBox(eyes, H, inp.stage, open.viewport);
  if (box === null) return skip('the eye box falls outside the setup-pose frame');
  const b = blinkFigures(open.frames[0].image, closed.frames[0].image, open.background, box, BLINK_PATCH_LEVEL);
  // Separate closed runs on each eye target before intersecting targets.
  // An open interval between authored blinks must never count as closed.
  const byTarget = new Map<string, typeof shut>();
  for (const track of shut) {
    const key = JSON.stringify(track.target);
    const list = byTarget.get(key) ?? [];
    list.push(track);
    byTarget.set(key, list);
  }
  const targets = [...byTarget.values()];
  let windows = (targets[0] ?? []).map(t => ({ from: t.window[0], to: t.window[1] }));
  for (const target of targets.slice(1)) {
    windows = windows.flatMap(w => target.map(t => ({ from: Math.max(w.from, t.window[0]), to: Math.min(w.to, t.window[1]) })).filter(w => w.from <= w.to));
  }
  windows.sort((a, b) => a.from - b.from || a.to - b.to);
  const perBlink = windows.map(w => framesInside(w.from, w.to, idle.fps, idle.sampled));
  const frames = [...new Set(perBlink.flat())].sort((a, b) => a - b);
  if (b.holePx > BLINK_HOLE_BAR) {
    // A missing common interval must not suppress a measured hole refusal.
    (targets[0] ?? [null]).forEach((_, i) => problems.push({
      code: 'CHECK_BLINK_NO_HOLE',
      object: `the eye box ${boxLabel(box)} (${quoteParts(eyes)}) with the eyes shut${(targets[0]?.length ?? 0) > 1 ? ` at ${i === 0 ? 'blink.t' : `blink.more[${i - 1}]`}` : ''}`,
      detail: `${b.holePx} px show the background where the open eye had art; ${BLINK_HOLE_BAR} is required — the layer under the eye has no art there (See-through left it empty), so a closed eye opens a hole`,
    }));
  }
  return {
    status: b.holePx > BLINK_HOLE_BAR ? 'FAIL' : 'PASS',
    eye_parts: eyes.map((p) => p.name),
    closed: shut.map((s) => `${'bone' in s.target ? `bone ${s.target.bone}` : `group ${s.target.group}`} scaley ${s.closed} from ${s.window[0]}s to ${s.window[1]}s`),
    idle_frames_closed: frames,
    ...(windows.length > 1 ? { idle_frames_closed_per_blink: perBlink } : {}),
    box_px: b.px,
    hole_px: b.holePx,
    hole_bar: BLINK_HOLE_BAR,
    patch_max: b.patchMax,
    patch_px_over_40: b.patchOver,
  };
}

/** Load a hash-verified config from an explicit record (`build`) or the rig directory's `rig-run/1` stamp (`check`). */
function loadVerifiedContourConfig(context?: WeightStepContext): CharacterConfig | null {
  if (context === undefined) return null;
  try {
    if (context.config !== undefined) {
      const loaded = loadConfigWithBytes(context.config.path);
      return inputFileRecord(loaded.bytes, context.config.path).sha256 === context.config.sha256 ? loaded.config : null;
    }
    if (context.rigDir !== undefined) {
      const stampPath = join(context.rigDir, RIG_RUN_STAMP_FILE);
      if (!existsSync(stampPath)) return null;
      const stamp: unknown = JSON.parse(readFileSync(stampPath, 'utf8'));
      if (!isRecord(stamp) || stamp.spec !== RIG_RUN_STAMP_SPEC || stamp.command !== 'rig' ||
        !isRecord(stamp.config) || typeof stamp.config.path !== 'string' || typeof stamp.config.sha256 !== 'string' ||
        !Array.isArray(stamp.outputs)) return null;
      const rigEntry = stamp.outputs.find((e): e is Record<string, unknown> => isRecord(e) && e.path === 'rig.json');
      const rigPath = join(context.rigDir, 'rig.json');
      if (rigEntry === undefined || typeof rigEntry.sha256 !== 'string' || !existsSync(rigPath)) return null;
      if (createHash('sha256').update(readFileSync(rigPath)).digest('hex') !== rigEntry.sha256) return null;
      const cfgPath = resolve(realpathSync(context.rigDir), stamp.config.path);
      const loaded = loadConfigWithBytes(cfgPath);
      return inputFileRecord(loaded.bytes, cfgPath).sha256 === stamp.config.sha256 ? loaded.config : null;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Issue #1598: when a vertex of a failing `TEXTURE_STRETCH` edge lies inside a declared contour band (`0 < d < band`)
 * or at its cutoff (`d === band`), name the governing contour band — its region, its target bone, its declared width
 * (`band`), and each vertex's band position and written share — from the verified config declaration and `rig.json`'s
 * weights alone. Empty for every other edge so unrelated failures keep their text byte for byte.
 */
export function contourBandText(
  rig: Record<string, unknown>,
  slot: string,
  attachment: string,
  edge: readonly number[],
  context?: WeightStepContext,
  slotParts?: ReadonlyMap<string, string>,
): string {
  if (context?.stage === undefined || edge.length === 0) return '';
  const cfg = loadVerifiedContourConfig(context);
  if (cfg === null) return '';
  const part = slotParts?.get(slot) ?? slot;
  const meshPart = part in cfg.meshes ? part : slot in cfg.meshes ? slot : null;
  if (meshPart === null) return '';
  const mesh = cfg.meshes[meshPart];
  if (!('contour' in mesh)) return '';
  const regions = contourRegionsOf(mesh.contour);
  if (!regions.some((rg) => rg.band > 0)) return '';
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = onSlot[attachment];
  if (!isRecord(att) || !Array.isArray(att.weights)) return '';
  const transforms = setupWorld(rig);
  const vertices: Array<{ index: number; point: Point; bindings: StepBinding[] }> = [];
  for (const v of edge) {
    const row = att.weights[v];
    if (!Array.isArray(row) || row.length === 0 || row.some((b) => !isRecord(b) || typeof b.bone !== 'string' ||
      typeof b.x !== 'number' || typeof b.y !== 'number' || typeof b.weight !== 'number')) return '';
    const bindings = (row as StepBinding[]).filter((b) => b.weight > 0);
    const first = bindings[0];
    if (first === undefined) return '';
    const transform = transforms.get(first.bone);
    if (transform === undefined) return '';
    const rx = transform.a * first.x + transform.b * first.y + transform.worldX - context.stage.x;
    const ry = cropToSpineY(transform.c * first.x + transform.d * first.y + transform.worldY - context.stage.y, context.stage.height);
    const ux = Math.round(rx * GRID);
    const uy = Math.round(ry * GRID);
    if (!Number.isFinite(ux) || !Number.isFinite(uy) ||
      Math.abs(rx * GRID - ux) > CONTOUR_GRID_TOLERANCE || Math.abs(ry * GRID - uy) > CONTOUR_GRID_TOLERANCE) return '';
    vertices.push({ index: v, point: [ux / GRID, uy / GRID], bindings });
  }
  const explicitCount = mesh.contour.regions?.length ?? 0;
  const clauses: string[] = [];
  for (const [k, reg] of regions.entries()) {
    if (reg.band <= 0) continue;
    const sites = vertices.map((v) => ({ ...v, site: regionBandSite(v.point, reg), share: bandTargetShare(meshPart, reg.bone, v.bindings) }));
    if (!sites.some((s) => s.site === 'band' || s.site === 'cutoff')) continue;
    if (sites.some((s) => {
      if (s.site !== 'band' && s.site !== 'region') return false;
      const g = regionWeight(s.point, reg);
      const effective = k < explicitCount && reg.falloff !== 'linear' && g < 0.5 ? 4 * g * g * (1 - g) : g;
      return effective >= 1e-4 && s.share <= 0;
    })) continue;
    const atField = k < explicitCount ? `meshes.${meshPart}.contour.regions[${k}].band` : `meshes.${meshPart}.contour.bust`;
    const perVertex = sites.map((s) => `vertex ${s.index} is ${bandSiteLabel(s.site)} (share ${s.share})`).join(' and ');
    clauses.push(`contour band region "${reg.name}" (target bone "${reg.bone}", width ${reg.band} px at ${atField}): ${perVertex}, so the band's falloff governs this edge`);
  }
  return clauses.join('; ');
}

/** The stock bar and the clip diagnostic use the same ratios, peak per mesh, rounding and limit. */
export function measureTextureStretch(meshes: readonly MeshRest[], frames: readonly GeometryPose[]) {
  return stretchFigures(meshes, frames).map(mesh => {
    if (mesh.max === null || mesh.min === null) return { mesh, peak: null };
    const sMax = stretchSeverity(mesh.max.ratio);
    const sMin = stretchSeverity(mesh.min.ratio);
    const at = sMin > sMax ? mesh.min : mesh.max;
    const raw = Math.max(sMax, sMin);
    const rounded = round3(raw);
    return { mesh, peak: { at, raw, rounded, exceeds: rounded > TEXTURE_STRETCH_CEILING } };
  });
}

function measureSliderStretch(api: OfficialRenderer, candidate: Candidate, binding: SliderStretchBinding, range: [number, number], provide: SliderStretchProvider): SliderStretchRow {
  const dials = sliderDialGrid(range);
  const poses: SliderPose[] = [];
  const missed = new Set<number>();
  const sampleExceeds = new Set<number>();
  let incomplete: { sample: number; reason: string } | undefined;
  const miss = (sample: number, dial: number, detail: string) => {
    missed.add(sample);
    if (incomplete === undefined || sample < incomplete.sample) incomplete = { sample, reason: `${sliderSampleLabel(sample, dial)}: ${detail}` };
  };
  for (const [sample, dial] of dials.entries()) {
    try {
      const { attachments, time } = provide(candidate, binding, dial);
      if (!finiteSliderNumber(time) || time < 0) {
        miss(sample, dial, `applied clip time is ${String(time)}; requires a finite nonnegative time`);
      } else if (!Array.isArray(attachments) || attachments.some(a => !isRecord(a) || typeof a.slot !== 'string' ||
        typeof a.attachment !== 'string' || !numberArray(a.vertices) || a.vertices.length === 0 || a.vertices.length % 2 !== 0)) {
        miss(sample, dial, `clip time ${time} s: requires named attachment geometry with finite x/y vertex pairs`);
      } else {
        poses.push({ sample, dial, attachments, time });
      }
    } catch (err) {
      miss(sample, dial, sliderStretchRefusal(api, err));
    }
  }

  let peak: SliderStretchPeak | undefined;
  let worstSeverity = 0;
  let exceeds = false;
  if (poses.length > 0) {
    let rest: AttachmentRest[] = [];
    try {
      rest = api.throughPoser(candidate.choice, poser => {
        const setup = poser.setup(undefined).attachments();
        return poser.rest(undefined, [setup, ...poses.map(p => [...p.attachments])]);
      }).value;
    } catch (err) {
      const { sample, dial } = poses[0];
      if (!(err instanceof Error)) throw err;
      miss(sample, dial, `setup geometry: ${err.message}`);
    }
    const byAttachment = new Map(rest.map(mesh => [JSON.stringify([mesh.slot, mesh.attachment]), mesh]));
    const byFacts = new Map<string, SliderMeshFacts | null>();
    for (const { sample, dial, time, attachments } of poses) {
      const meshes: MeshRest[] = [];
      const seen = new Set<string>();
      const unmeasured = (detail: string) => miss(sample, dial, `clip time ${time} s: ${detail}`);
      for (const attachment of attachments) {
        const key = JSON.stringify([attachment.slot, attachment.attachment]);
        const object = `slot ${JSON.stringify(attachment.slot)} attachment ${JSON.stringify(attachment.attachment)}`;
        const mesh = byAttachment.get(key);
        if (seen.has(key) || mesh === undefined) {
          unmeasured(`${object} ${seen.has(key) ? 'appears more than once' : 'has no setup geometry'}`);
          continue;
        }
        seen.add(key);
        if (mesh.kind !== 'mesh') continue;
        const bad = sliderMeshGeometry(mesh, attachment);
        if (bad !== undefined) unmeasured(`${object}: ${bad}`);
        else meshes.push(mesh);
      }
      let measurable = false;
      const figures = measureTextureStretch(meshes, [{ index: sample, attachments }]);
      for (const [meshIndex, { mesh, peak: hit }] of figures.entries()) {
        const restMesh = meshes[meshIndex];
        const object = `mesh ${JSON.stringify(mesh.slot)} attachment ${JSON.stringify(mesh.attachment)}`;
        const degenerate = mesh.degenerate[0];
        if (degenerate !== undefined) unmeasured(`${object} triangle ${degenerate.triangle} edge ${degenerate.edge.join('-')} has zero setup length`);
        if (hit === null) continue;
        const { at, raw, rounded } = hit;
        if (!Number.isFinite(raw) || !Number.isFinite(rounded) || !Number.isFinite(at.ratio) || at.ratio <= 0) {
          unmeasured(`${object} triangle ${at.triangle} edge ${at.edge.join('-')} has no finite stretch severity (ratio ${at.ratio})`);
          continue;
        }
        const key = JSON.stringify([restMesh.slot, restMesh.attachment]);
        let facts = byFacts.get(key);
        if (facts === undefined) {
          facts = sliderMeshFacts(restMesh);
          byFacts.set(key, facts);
        }
        if (facts === null) {
          unmeasured(`${object} has zero or non-finite rest area`);
          continue;
        }
        measurable = true;
        exceeds ||= hit.exceeds;
        if (hit.exceeds) sampleExceeds.add(sample);
        if (peak !== undefined && raw <= worstSeverity) continue;
        worstSeverity = raw;
        const frame = Math.round(time * IDLE_FPS);
        const { area_share, on_hull } = facts.triangle(at.triangle);
        peak = {
          severity: round6(raw), gate: rounded, dial_value: dial === 0 ? 0 : dial, sample,
          clip_frame: Number.isSafeInteger(frame) && Math.abs(time - frame / IDLE_FPS) <= TIME_SLACK ? frame : null,
          clip_time_s: time, slot: mesh.slot, attachment: mesh.attachment, triangle: at.triangle, vertices: at.vertices, edge: at.edge,
          area_share, on_hull,
        };
      }
      if (!measurable) unmeasured('no posed mesh triangle edge could be measured');
    }
  }
  return {
    slider: binding.slider,
    clip: binding.clip,
    status: incomplete !== undefined || exceeds ? 'FAIL' : 'PASS',
    range,
    sample_count: dials.length - missed.size,
    ...(peak === undefined ? {} : {
      last_passing_dial: sliderLastPassingDial(dials, s => !missed.has(s) && !sampleExceeds.has(s)),
      peak,
    }),
    ...(incomplete === undefined ? {} : { reason: incomplete.reason }),
  };
}

/** Measure each slider binding on the pre-gated build. Stock check never votes these rows into its verdict. */
export function readSliderStretch(buildDir: string, bindings: readonly SliderStretchBinding[], provide?: SliderStretchProvider): SliderStretchBlock | undefined {
  if (bindings.length === 0) return undefined;
  const rows: SliderStretchRow[] = [];
  let source: { api: OfficialRenderer; candidate: Candidate; provider: SliderStretchProvider } | { reason: string } | undefined;
  for (const binding of bindings) {
    const { slider, clip, bone, max } = binding;
    const from = finiteSliderNumber(binding.from) ? (binding.from === 0 ? 0 : binding.from) : 0;
    const base = { slider, clip, range: null, sample_count: 0 };
    const bad = (['from', 'max'] as const).find(key => Object.hasOwn(binding, key) && !finiteSliderNumber(binding[key]));
    if (bad !== undefined) {
      rows.push({ ...base, status: 'FAIL', reason: `declared dial bound ${bad} is ${String(binding[bad])}; requires a finite number` });
    } else if (finiteSliderNumber(max) && from > max) {
      rows.push({ ...base, status: 'FAIL', reason: `declared dial range [${from}, ${max === 0 ? 0 : max}] is reversed; requires from <= max` });
    } else if (Object.hasOwn(binding, 'bone') && (typeof bone !== 'string' || bone.length === 0)) {
      rows.push({ ...base, status: 'FAIL', reason: `declared driving bone is ${String(bone)}; requires a bone name` });
    } else if (bone === undefined || !finiteSliderNumber(max)) {
      const reason = bone === undefined ? 'no declared dial range; the slider is time-driven' : 'no declared dial range; declare max to measure texture stretch';
      rows.push({ ...base, status: 'SKIP', reason });
    } else if (from === max) {
      rows.push({ ...base, status: 'SKIP', range: [from, from], reason: `declared dial range [${from}, ${from}] has equal endpoints` });
    } else {
      const range: [number, number] = [from, max === 0 ? 0 : max];
      if (source === undefined) {
        const api = officialRenderer();
        const skeleton = join(buildDir, 'skeleton.json'), atlas = join(buildDir, 'skeleton.atlas');
        if (!existsSync(skeleton)) source = { reason: 'gated skeleton.json is missing' };
        else {
          try {
            const candidate = api.loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: existsSync(atlas) ? readFileSync(atlas, 'utf8') : null,
              atlasDir: buildDir, label: 'slider stretch' }, { skeleton, atlas }, undefined);
            let provider = provide;
            if (provider === undefined) {
              const modelPath = join(buildDir, 'skeleton.model.json');
              const doc = underNoSkin(readModel(readFileSync(modelPath, 'utf8'), modelPath));
              provider = (_candidate, target, value) => {
                const { pose, appliedTime } = poseSlider(doc, target.slider, value);
                return {
                  attachments: pose.drawn.map(({ slot, attachment, vertices, colour }) => ({ slot, attachment, vertices, color: colour })),
                  time: appliedTime,
                };
              };
            }
            source = { api, candidate, provider };
          } catch (err) {
            source = { reason: sliderStretchRefusal(api, err) };
          }
        }
      }
      if ('reason' in source) {
        rows.push({ slider, clip, status: 'FAIL', range, sample_count: 0,
          reason: `${sliderSampleLabel(0, from)}: ${source.reason}` });
      } else {
        rows.push(measureSliderStretch(source.api, source.candidate, binding, range, source.provider));
      }
    }
  }
  return {
    fps: IDLE_FPS,
    limit: TEXTURE_STRETCH_CEILING,
    rows: rows.map(row => ({ ...row, ...checkRow('slider_stretch.rows', 'rig', row.status === 'FAIL', []) })),
  };
}

/**
 * (6) No visible texture stretch: for every mesh triangle, each edge's length
 * in each idle frame over its rest length (the setup pose's bones, no deform —
 * which on both examples is the art's own proportions, the attachment's `uvs`
 * times its size, to 2.4e-5). The figure is the rig's worst max(ratio,
 * 1/ratio); each mesh's largest and smallest ratio, and where, are the detail.
 * SKIP when the render wrote no geometry file or the rig draws no mesh. With
 * `bound`, the rig and motion `check` read, a failing edge's line also names the
 * bones its two vertices hang on and their chains ({@link edgeBonesText}, issue
 * #314).
 */
export function stretchLine(geo: IdleGeometry | null, path: string, problems: Problem[], bound?: Pick<CheckInputs, 'rig' | 'motion'> & WeightStepContext, slotParts?: ReadonlyMap<string, string>, skipped: ReadingSkip<'TEXTURE_STRETCH'> = skip): JudgementLine {
  if (geo === null) return skipped(`${path} does not exist; \`rigc render --geometry\` (rig-c ${RIGC_GEOMETRY_VERSION} or later) writes it, and the skinned mesh vertices are read from it`, 'no-reading');
  if (geo.meshes.length === 0) return skipped('the rig draws no mesh attachment (every slot is a region), so there is no triangle to stretch', 'no-meshes');
  const figures = measureTextureStretch(geo.meshes, geo.frames);
  const rows: Array<Record<string, unknown>> = [];
  let worst: { mesh: (typeof figures)[number]['mesh']; at: StretchAt; severity: number } | null = null;
  let maxAll: number | null = null;
  let minAll: number | null = null;
  let failed = false;
  for (const { mesh: m, peak } of figures) {
    if (m.degenerate.length > 0) {
      failed = true;
      problems.push({
        code: 'CHECK_TEXTURE_STRETCH',
        object: `mesh "${m.slot}" attachment "${m.attachment}"`,
        detail: `${m.degenerate.length} rest edge(s) of length 0, the first triangle ${m.degenerate[0].triangle} edge ${m.degenerate[0].edge.join('-')}; no stretch ratio can be read off an edge with no rest length — two of the mesh's vertices coincide at the setup pose`,
      });
    }
    if (peak === null || m.max === null || m.min === null) {
      rows.push({ ...checkSlotRow('TEXTURE_STRETCH.per_mesh', false, m.slot, slotParts), slot: m.slot, triangles: m.triangles, unmeasured: 'no idle frame shows this attachment' });
      continue;
    }
    const { at, rounded: severity, exceeds } = peak;
    if (worst === null || severity > worst.severity) worst = { mesh: m, at, severity };
    maxAll = maxAll === null ? m.max.ratio : Math.max(maxAll, m.max.ratio);
    minAll = minAll === null ? m.min.ratio : Math.min(minAll, m.min.ratio);
    rows.push({ ...checkSlotRow('TEXTURE_STRETCH.per_mesh', exceeds, m.slot, slotParts), slot: m.slot, triangles: m.triangles, max_ratio: round3(m.max.ratio), max_at: stretchAtText(m.max), min_ratio: round3(m.min.ratio), min_at: stretchAtText(m.min), severity });
    if (exceeds) {
      failed = true;
      const step = bound === undefined ? '' : weightStepText(bound.rig, m.slot, m.attachment, at.edge, bound);
      const band = bound === undefined ? '' : contourBandText(bound.rig, m.slot, m.attachment, at.edge, bound, slotParts);
      problems.push({
        code: 'CHECK_TEXTURE_STRETCH',
        object: `mesh "${m.slot}" ${stretchAtText(at)}`,
        detail: `the edge is ${round3(at.ratio)} times its rest length (max(ratio, 1/ratio) ${severity}); <= ${TEXTURE_STRETCH_CEILING} is required${bound === undefined ? '' : `; ${edgeBonesText(bound.rig, bound.motion, m.slot, m.attachment, at.edge)}${step === '' ? '' : `; ${step}`}${band === '' ? '' : `; ${band}`}`} — the texture on it is ${at.ratio >= 1 ? 'stretched' : 'squeezed'}: the bones this mesh is weighted to move apart (amplitudes too large down a chain), or a vertex blends bones that move against each other`,
      });
    }
  }
  if (worst === null) return skipped(`no idle frame shows any of the rig's ${figures.length} mesh(es): ${figures.map(({ mesh }) => `"${mesh.slot}"`).join(', ')}`, 'no-visible-meshes');
  return {
    status: failed ? 'FAIL' : 'PASS',
    meshes: figures.length,
    triangles: figures.reduce((n, m) => n + m.mesh.triangles, 0),
    frames: geo.frames.length,
    severity: worst.severity,
    severity_ceiling: TEXTURE_STRETCH_CEILING,
    worst: { slot: worst.mesh.slot, triangle: worst.at.triangle, vertices: worst.at.vertices, edge: worst.at.edge, frame: worst.at.frame, ratio: round3(worst.at.ratio) },
    max_ratio: round3(maxAll as number),
    min_ratio: round3(minAll as number),
    per_mesh: rows,
  };
}

/** The compiler's `build-report/1` (`--report`) written beside `build/` on the primary packed compile (issue #1394). */
export const BUILD_REPORT_FILE = 'build-report.json';

// ---------------------------------------------------------------------------
// composed character manifest checks (issue #1679)
// ---------------------------------------------------------------------------

function prefixCharacterParts(parts: PartsFile, id: string, rig: Readonly<Record<string, unknown>>): PartsFile {
  const bones = new Set((Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).map(b => String(b.name)));
  const rootTarget = bones.has(`${id}:${ROOT_BONE}`) ? `${id}:${ROOT_BONE}` : ROOT_BONE;
  const mapBone = (b: string): string => b === ROOT_BONE ? rootTarget : `${id}:${b}`;
  const mapPart = (n: string): string => `${id}:${n}`;
  const mapRecord = (p: PartRecord): PartRecord => ({
    ...p,
    name: mapPart(p.name),
    ...(p.limb === undefined
      ? {}
      : {
          limb: {
            ...p.limb,
            bone: mapBone(p.limb.bone),
            ...(p.limb.band === undefined ? {} : { band: { ...p.limb.band, upper: mapBone(p.limb.band.upper) } }),
          },
        }),
  });
  return {
    ...parts,
    parts: parts.parts.map(mapRecord),
    ...(parts.motion_seams === undefined
      ? {}
      : { motion_seams: parts.motion_seams.map(s => ({ ...s, part: mapPart(s.part), neighbour: mapPart(s.neighbour) })) }),
    ...(parts.alternates === undefined
      ? {}
      : {
          alternates: parts.alternates.map(alt => ({
            ...alt,
            slots: Object.fromEntries(Object.entries(alt.slots).map(([k, v]) => [mapPart(k), mapPart(v)])),
            ...(alt.hides === undefined ? {} : { hides: alt.hides.map(mapPart) }),
            ...(alt.front === undefined ? {} : { front: alt.front.map(mapPart) }),
            ...(alt.parts === undefined ? {} : { parts: alt.parts.map(mapPart) }),
            ...(alt.drawn === undefined ? {} : { drawn: Object.fromEntries(Object.entries(alt.drawn).map(([b, deg]) => [mapBone(b), deg])) }),
            records: alt.records.map(mapRecord),
          })),
        }),
  };
}

function scopeCharacterRig(
  rig: Record<string, unknown>,
  motion: Record<string, unknown>,
  id: string,
): { rig: Record<string, unknown>; motion: Record<string, unknown>; onlyCharacterInRig: boolean } {
  const prefix = `${id}:`;
  const allSlots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
  const onlyCharacterInRig = allSlots.length > 0 && allSlots.every(s => typeof s.name === 'string' && s.name.startsWith(prefix));
  if (onlyCharacterInRig) return { rig, motion, onlyCharacterInRig: true };

  const slots = allSlots.filter(s => typeof s.name === 'string' && s.name.startsWith(prefix));
  const slotNames = new Set(slots.map(s => String(s.name)));
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const defaultSkin = isRecord(skins.default) ? skins.default : {};
  const scopedSkin = Object.fromEntries(Object.entries(defaultSkin).filter(([k]) => slotNames.has(k)));
  const hasMesh = Object.values(scopedSkin).some(drawings =>
    isRecord(drawings) && Object.values(drawings).some(att => isRecord(att) && att.type === 'mesh'));
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord)
    .filter(b => b.name === ROOT_BONE || (typeof b.name === 'string' && b.name.startsWith(prefix)));
  const constraints = (Array.isArray(rig.constraints) ? rig.constraints : []).filter(isRecord)
    .filter(c => typeof c.name === 'string' && c.name.startsWith(prefix));
  const stops = (Array.isArray(rig.stops) ? rig.stops : []).filter(isRecord)
    .filter(st => typeof st.chain === 'string' && st.chain.startsWith(prefix));

  let scopedInvariants: Record<string, unknown> | undefined;
  if (isRecord(rig.invariants)) {
    const inv: Record<string, unknown> = {};
    if (Array.isArray(rig.invariants.detached)) {
      const det = rig.invariants.detached.filter(d => isRecord(d) && typeof d.bone === 'string' && d.bone.startsWith(prefix));
      if (det.length > 0) inv.detached = det;
    }
    if ((rig.invariants.idleDrivesMeshes === true || isRecord(rig.invariants.idleDrivesMeshes)) && hasMesh) {
      inv.idleDrivesMeshes = rig.invariants.idleDrivesMeshes;
    }
    if (Array.isArray(rig.invariants.deformMayFold)) {
      const dmf = rig.invariants.deformMayFold.filter(e => isRecord(e) && typeof e.slot === 'string' && slotNames.has(e.slot));
      if (dmf.length > 0) inv.deformMayFold = dmf;
    } else if (isRecord(rig.invariants.deformMayFold)) {
      const dmf = Object.fromEntries(Object.entries(rig.invariants.deformMayFold).filter(([sl]) => slotNames.has(sl)));
      if (Object.keys(dmf).length > 0) inv.deformMayFold = dmf;
    }
    if (Array.isArray(rig.invariants.axes)) {
      const ax = rig.invariants.axes.filter(a => isRecord(a) && typeof a.name === 'string' && a.name.startsWith(prefix));
      if (ax.length > 0) inv.axes = ax;
    }
    if (Array.isArray(rig.invariants.deformSliderCombinations)) {
      const comb = rig.invariants.deformSliderCombinations.filter(cb =>
        isRecord(cb) && Array.isArray(cb.inputs) && cb.inputs.length > 0 &&
        cb.inputs.every(inp => isRecord(inp) && typeof inp.slider === 'string' && inp.slider.startsWith(prefix)));
      if (comb.length > 0) inv.deformSliderCombinations = comb;
    }
    if (rig.invariants.meshSlots !== undefined || rig.invariants.meshTriangles !== undefined) {
      let meshSlots = 0;
      let meshTriangles = 0;
      for (const drawings of Object.values(scopedSkin)) {
        if (!isRecord(drawings)) continue;
        let slotHasMesh = false;
        for (const att of Object.values(drawings)) {
          if (isRecord(att) && att.type === 'mesh') {
            slotHasMesh = true;
            const gen = isRecord(att.generator) ? att.generator : null;
            const tris = gen !== null && gen.kind === 'grid' && typeof gen.cols === 'number' && typeof gen.rows === 'number'
              ? 2 * (gen.cols - 1) * (gen.rows - 1)
              : Array.isArray(att.triangles) ? att.triangles.length / 3 : 0;
            if (tris > meshTriangles) meshTriangles = tris;
          }
        }
        if (slotHasMesh) meshSlots++;
      }
      if (rig.invariants.meshSlots !== undefined) inv.meshSlots = meshSlots;
      if (rig.invariants.meshTriangles !== undefined) inv.meshTriangles = meshTriangles;
    }
    if (Object.keys(inv).length > 0) scopedInvariants = inv;
  }

  const scopedRig: Record<string, unknown> = {
    ...rig,
    bones,
    slots,
    skins: { ...skins, default: scopedSkin },
    ...(constraints.length === 0 ? {} : { constraints }),
    ...(stops.length === 0 ? {} : { stops }),
  };
  if (constraints.length === 0) delete scopedRig.constraints;
  if (stops.length === 0) delete scopedRig.stops;
  if (scopedInvariants === undefined) delete scopedRig.invariants;
  else scopedRig.invariants = scopedInvariants;

  const rawGroups = isRecord(motion.groups) ? motion.groups : undefined;
  const scopedGroups: Record<string, string[]> = {};
  if (rawGroups !== undefined) {
    for (const [k, v] of Object.entries(rawGroups)) {
      if (!Array.isArray(v)) continue;
      if (k.startsWith(prefix)) {
        scopedGroups[k] = v.filter((m): m is string => typeof m === 'string');
      } else {
        const kept = v.filter((m): m is string => typeof m === 'string' && (m === ROOT_BONE || m.startsWith(prefix)));
        if (kept.length > 0) scopedGroups[k] = kept;
      }
    }
  }
  const keptGroupSet = new Map(Object.entries(scopedGroups).map(([k, v]) => [k, new Set(v)]));
  const easings = isRecord(motion.easings)
    ? Object.fromEntries(Object.entries(motion.easings).filter(([k]) => !k.includes(':') || k.startsWith(prefix)))
    : undefined;
  const rawAnims = isRecord(motion.animations) ? motion.animations : {};
  const scopeTrack = (t: unknown): Record<string, unknown> | null => {
    if (!isRecord(t)) return null;
    if (typeof t.bone === 'string') return t.bone === ROOT_BONE || t.bone.startsWith(prefix) ? t : null;
    if (typeof t.group === 'string') {
      const members = keptGroupSet.get(t.group);
      if (members === undefined) return null;
      if (t.group.startsWith(prefix) || !Array.isArray(t.keys)) return t;
      const filterMap = (rec: Record<string, unknown>): Record<string, unknown> =>
        Object.fromEntries(Object.entries(rec).filter(([m]) => members.has(m)));
      return {
        ...t,
        keys: t.keys.map(k => !isRecord(k) ? k : {
          ...k,
          ...(isRecord(k.v) ? { v: filterMap(k.v) } : {}),
          ...(isRecord(k.derive) && isRecord(k.derive.depth) ? { derive: { ...k.derive, depth: filterMap(k.derive.depth) } } : {}),
        }),
      };
    }
    for (const k of ['slot', 'physics', 'ik', 'transform', 'path', 'slider']) {
      if (typeof t[k] === 'string') return (t[k] as string).startsWith(prefix) ? t : null;
    }
    return null;
  };
  const scopedAnims: Record<string, unknown> = {};
  for (const [animName, anim] of Object.entries(rawAnims)) {
    if (!isRecord(anim)) continue;
    if (animName !== 'idle' && animName.includes(':') && !animName.startsWith(prefix)) continue;
    const tracks = Array.isArray(anim.tracks) ? anim.tracks.map(scopeTrack).filter((tr): tr is Record<string, unknown> => tr !== null) : [];
    const deform = Array.isArray(anim.deform) ? anim.deform.filter(d => isRecord(d) && typeof d.slot === 'string' && slotNames.has(d.slot)) : undefined;
    const sequence = Array.isArray(anim.sequence) ? anim.sequence.filter(sq => isRecord(sq) && typeof sq.slot === 'string' && slotNames.has(sq.slot)) : undefined;
    const hasContent = tracks.length > 0 || (deform !== undefined && deform.length > 0) || (sequence !== undefined && sequence.length > 0);
    if (animName !== 'idle' && !animName.startsWith(prefix) && !hasContent) continue;
    const nextAnim: Record<string, unknown> = { ...anim, tracks };
    if (deform !== undefined) {
      if (deform.length > 0) nextAnim.deform = deform;
      else delete nextAnim.deform;
    }
    if (sequence !== undefined) {
      if (sequence.length > 0) nextAnim.sequence = sequence;
      else delete nextAnim.sequence;
    }
    scopedAnims[animName] = nextAnim;
  }

  const scopedMotion: Record<string, unknown> = {
    ...motion,
    animations: scopedAnims,
  };
  if (rawGroups !== undefined) scopedMotion.groups = scopedGroups;
  if (easings !== undefined) scopedMotion.easings = easings;
  return { rig: scopedRig, motion: scopedMotion, onlyCharacterInRig: false };
}

function unplaceCharacterRig(
  rig: Record<string, unknown>,
  id: string,
  shiftX: number,
  shiftY: number,
  scale: number,
): Record<string, unknown> {
  if (shiftX === 0 && shiftY === 0 && scale === 1) return rig;
  const pivotName = `${id}:${PLACEMENT_BONE_NAME}`;
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).map(b => {
    if (!isRecord(b) || typeof b.name !== 'string' || b.name === ROOT_BONE || b.name === pivotName || b.name === `${id}:${ROOT_BONE}`) return b;
    const first = b.parent === ROOT_BONE || b.parent === pivotName;
    const rawX = typeof b.x === 'number' ? b.x : 0;
    const rawY = typeof b.y === 'number' ? b.y : 0;
    return {
      ...b,
      x: (first ? rawX - shiftX : rawX) / scale,
      y: (first ? rawY - shiftY : rawY) / scale,
      ...(typeof b.length === 'number' ? { length: b.length / scale } : {}),
    };
  });
  return { ...rig, bones };
}

function levelFeetForCharacter(parts: PartsFile, rig: Record<string, unknown>, id: string): LevelFoot[] {
  const carriers = new Set([ROOT_BONE, `${id}:${ROOT_BONE}`, `${id}:${PLACEMENT_BONE_NAME}`]);
  return levelFeet(parts, rig).filter(f => !carriers.has(f.bone));
}

function measureOneComposedCharacter(
  c: ResolvedComposedCharacter,
  ctx: {
    inp: CheckInputs;
    out: string;
    buildDir: string;
    pack: readonly PackLine[];
    mode: PackMode;
    rigc: RigcRunner;
    measured: RigcRunner;
    env: CheckEnvironment | null;
    idle: FrameSet | null;
    reqFile: RequirementsFile | null;
    seams: Map<string, SeamPair[]> | null;
    seamPairsAsked: boolean;
    seamRequired: boolean;
    keepStills: boolean;
    meshReport: unknown;
    multiCharacter: boolean;
  },
): { report: ComposedCharacterReport; problems: Problem[] } {
  const { inp, out, mode, rigc, measured, env, reqFile, seams, seamPairsAsked, seamRequired, keepStills, meshReport, multiCharacter } = ctx;
  const prefParts = prefixCharacterParts(c.parts, c.id, inp.rig);
  const [charW, charH] = prefParts.rig_size;
  const s = c.scale;
  const [ox, oy] = c.offset;
  const charStage: StageBox = {
    x: inp.stage.x + ox,
    y: inp.stage.y + cropToSpineY(oy + s * charH, inp.stage.height),
    width: s * charW,
    height: s * charH,
  };
  const origStage: StageBox = { x: -charW / 2, y: 0, width: charW, height: charH };
  const shiftX = charStage.x - s * origStage.x;
  const shiftY = charStage.y;
  const identityPlacement = s === 1 && ox === 0 && oy === 0 && inp.stage.width === charW && inp.stage.height === charH;

  const { rig: charRig, motion: charMotion, onlyCharacterInRig } = scopeCharacterRig(inp.rig, inp.motion, c.id);
  const charAnimNames = isRecord(charMotion.animations) ? Object.keys(charMotion.animations) : [];
  const charStripped = withoutPhysics(charRig, charMotion);
  const seg = diagnosticSegment(c.id);
  const scratchDir = join(out, `_char_${seg}`);
  rmSync(scratchDir, { recursive: true, force: true });
  mkdirSync(scratchDir, { recursive: true });

  const problems: Problem[] = [];
  const charSkipReasons: CheckBarSkipReasons = {};
  const readingSkip = <Id extends keyof CheckBarSkipReasons>(id: Id): ReadingSkip<Id> => (reason, code) => {
    charSkipReasons[id] = code;
    return skip(reason);
  };
  const lacking = [inp.noIdle].filter((r): r is string => r !== null).join('; ');

  try {
    const images = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : inp.rig.images;
    // The composed idle already supplies the named bones, slots and frame
    // indices. A scoped build is only needed for another raster or animation
    // set. Keep its atlas packing because the raster checks measure pixels.
    const charIdle = ctx.idle;
    let scopedBuild: string | null = null;
    const ensureScopedBuild = (): string => {
      if (onlyCharacterInRig) return ctx.buildDir;
      if (scopedBuild !== null) return scopedBuild;
      const dir = join(scratchDir, 'build');
      const rigFile = join(scratchDir, 'rig.json');
      const motionFile = join(scratchDir, 'motion.json');
      writeFileSync(rigFile, JSON.stringify({ ...charRig, images }));
      writeFileSync(motionFile, JSON.stringify(charMotion));
      const b = rigc(['build', '--rig', rigFile, '--motion', motionFile, '--out', dir, ...packedBuildArgs(mode)]);
      if (b.status !== 0) refuseIfAny(rigcFailed(`${packedBuildLabel(mode)} (character "${c.id}")`, b, buildGateLines(b.out)));
      scopedBuild = dir;
      return dir;
    };

    const scaledParts: PartsFile = s === 1
      ? prefParts
      : { ...prefParts, rig_size: [charStage.width, charStage.height], parts: prefParts.parts.map(p => ({ ...p, x: p.x * s, y: p.y * s, w: p.w * s, h: p.h * s })) };

    const charInputsScaled: FullInputs | null = inp.idleDuration === null ? null : {
      ...inp,
      rig: charRig,
      motion: charMotion,
      partsPath: c.partsPath,
      partsDir: c.partsDir,
      parts: scaledParts,
      noParts: null,
      stage: charStage,
      idleDuration: inp.idleDuration,
      source: c.source,
    };

    const unplacedRig = unplaceCharacterRig(charRig, c.id, shiftX, shiftY, s);
    const charInputsOrig: FullInputs | null = inp.idleDuration === null ? null : {
      ...inp,
      rig: unplacedRig,
      motion: charMotion,
      partsPath: c.partsPath,
      partsDir: c.partsDir,
      parts: prefParts,
      noParts: null,
      stage: origStage,
      idleDuration: inp.idleDuration,
      source: c.source,
    };

    // 1. LIMB_ONE_BONE
    const limbProblems: Problem[] = [];
    const limbs = limbLine(prefParts, charRig, limbProblems, meshReport);

    // 2. FEET_STAY_LEVEL
    const feet = levelFeetForCharacter(prefParts, charRig, c.id);
    let level: LevelLine | null = null;
    const levelProblems: Problem[] = [];
    if (feet.length > 0 && charAnimNames.length > 0) {
      const levelScratch = join(scratchDir, 'level');
      if (charStripped === null && charIdle !== null && charAnimNames.length === 1 && charAnimNames[0] === 'idle') {
        level = levelLine(feet, charRig, [{ animation: 'idle', set: charIdle, geometryPath: join(charIdle.dir, GEOMETRY_FILE) }], IDLE_FPS, 0, levelProblems);
      } else if (charStripped === null) {
        const fr = measured(['render', '--candidate', ensureScopedBuild(), '--folds', '--geometry', '--fps', String(IDLE_FPS), '--max', String(FOLD_RENDER_MAX), '--out', levelScratch]);
        if (fr.status !== 0) refuseIfAny(rigcFailed(`render --folds --geometry --fps ${IDLE_FPS} (character "${c.id}")`, fr, fr.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
        const sets = readJson(join(levelScratch, 'frames.json'), []);
        const listed = sets !== null && Array.isArray(sets.sets) ? sets.sets.filter(isRecord) : [];
        const levelReadings = charAnimNames.map(name => {
          const dir = join(levelScratch, String((listed.find(x => x.animation === name) as Record<string, unknown>).dir));
          return { animation: name, set: readFrameSet(dir), geometryPath: join(dir, GEOMETRY_FILE) };
        });
        level = levelLine(feet, charRig, levelReadings, IDLE_FPS, 0, levelProblems);
      } else {
        const keyedNames = isRecord(charStripped.motion.animations) ? Object.keys(charStripped.motion.animations) : [];
        let levelReadings: LevelReading[] = [];
        if (keyedNames.length > 0) {
          const keyedDir = join(levelScratch, 'keyed');
          mkdirSync(keyedDir, { recursive: true });
          writeFileSync(join(keyedDir, 'rig.json'), JSON.stringify({ ...charStripped.rig, images }));
          writeFileSync(join(keyedDir, 'motion.json'), JSON.stringify(charStripped.motion));
          const kb = rigc(['build', '--rig', join(keyedDir, 'rig.json'), '--motion', join(keyedDir, 'motion.json'), '--out', join(keyedDir, 'build'), '--profile', 'spine']);
          if (kb.status !== 0) refuseIfAny(rigcFailed(`build (character "${c.id}" level physics-off)`, kb, buildGateLines(kb.out)));
          const frOff = rigc(['render', '--candidate', join(keyedDir, 'build'), '--folds', '--geometry', '--fps', String(IDLE_FPS), '--max', String(FOLD_RENDER_MAX), '--out', join(keyedDir, 'render')]);
          if (frOff.status !== 0) refuseIfAny(rigcFailed(`render --folds --geometry (character "${c.id}" level physics-off)`, frOff, frOff.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
          const sets = readJson(join(keyedDir, 'render', 'frames.json'), []);
          const listed = sets !== null && Array.isArray(sets.sets) ? sets.sets.filter(isRecord) : [];
          levelReadings = keyedNames.map(name => {
            const dir = join(keyedDir, 'render', String((listed.find(x => x.animation === name) as Record<string, unknown>).dir));
            return { animation: name, set: readFrameSet(dir), geometryPath: join(dir, GEOMETRY_FILE) };
          });
        }
        level = levelLine(feet, charRig, levelReadings, IDLE_FPS, charStripped.physics.length, levelProblems);
      }
    }

    // 3. BREATH_VISIBLE, TIP_OVER_ROOT, STILL_REGIONS_DARK, PHYSICS_CONTRIBUTES
    const fwd = c.forwardedExceptions;
    const sceneNotPlanted = reqFile === null ? [] : reqFile.not_planted.filter(n => n.startsWith(`${c.id}:`));
    const notPlanted = [...new Set([...(fwd?.not_planted ?? []), ...sceneNotPlanted])];
    const forwardedNotPlanted = fwd === undefined || fwd.not_planted.length === 0
      ? undefined
      : Object.fromEntries(fwd.not_planted.map(n => [n, fwd.build]));
    let breath: JudgementLine = skip(lacking);
    let tip: JudgementLine = skip(lacking);
    let still: JudgementLine = skip(lacking);
    let physics: PhysicsContributionLine = charIdle === null
      ? physicsLine([], IDLE_FPS, 0, 'none', "rig-c's default environment", inp.noIdle ?? 'no idle')
      : physicsLine([], IDLE_FPS, 0, 'none', "rig-c's default environment", 'no physics');

    if (charInputsScaled !== null && charInputsOrig !== null && charIdle !== null) {
      const isoDir = join(scratchDir, 'isolated');
      const isolated = (label: string, ps: readonly PartRecord[]): FrameSet => {
        const dir = join(isoDir, label);
        const r = measured(['render', '--candidate', ensureScopedBuild(), '--animation', 'idle', '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--slot', ps.map(p => p.name).join(','), '--out', dir]);
        if (r.status !== 0) refuseIfAny(rigcFailed(`render --animation idle --slot ${ps.map(p => p.name).join(',')}`, r, r.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
        return readFrameSet(dir);
      };
      const prefix = `${c.id}:`;
      const carrierExclusions = new Set([ROOT_BONE, `${prefix}${ROOT_BONE}`, `${prefix}${PLACEMENT_BONE_NAME}`]);
      const breathPair = (ps: readonly PartRecord[]): BreathPair | null => {
        const tracks = breathTracks(charMotion).filter(t => t.bone.startsWith(prefix) && !carrierExclusions.has(t.bone));
        if (tracks.length === 0) return null;
        const dir = join(isoDir, BREATH_SCRATCH);
        const anims = isRecord(charMotion.animations) ? charMotion.animations : {};
        const idleAnim = isRecord(anims.idle) ? anims.idle : {};
        let name = BREATH_ANIMATION;
        while (name in anims) name = `${name}_`;
        const kept = (Array.isArray(idleAnim.tracks) ? idleAnim.tracks : []).map(t => (isRecord(t) && isBreathTrack(t, tracks) ? heldTrack(t) : t));
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'rig.json'), JSON.stringify({ ...charRig, images }));
        writeFileSync(join(dir, 'motion.json'), JSON.stringify({ ...charMotion, animations: { ...anims, [name]: { ...idleAnim, tracks: kept } } }));
        const b = rigc(['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build'), ...packedBuildArgs(mode)]);
        if (b.status !== 0) refuseIfAny(rigcFailed(`${packedBuildLabel(mode)} (BREATH_VISIBLE's copy, character "${c.id}")`, b, buildGateLines(b.out)));
        const slots = ps.map(p => p.name).join(',');
        const render = (animation: string, label: string): FrameSet => {
          const r = measured(['render', '--candidate', join(dir, 'build'), '--animation', animation, '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--slot', slots, '--out', join(dir, label)]);
          if (r.status !== 0) refuseIfAny(rigcFailed(`render --animation ${animation} --slot ${slots} (BREATH_VISIBLE's copy)`, r, r.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
          return readFrameSet(join(dir, label));
        };
        return { with: render('idle', 'with'), without: render(name, 'without'), tracks: tracks.map(t => `${t.bone} ${t.property}`) };
      };

      breath = breathLine(charInputsScaled, isolated, breathPair, problems, notPlanted, readingSkip('BREATH_VISIBLE'), forwardedNotPlanted);

      const rawGeoPath = join(charIdle.dir, GEOMETRY_FILE);
      let geoPath = rawGeoPath;
      if (!identityPlacement && existsSync(rawGeoPath)) {
        geoPath = join(scratchDir, 'unplaced_geometry.json');
        unplaceGeometryFile(rawGeoPath, geoPath, shiftX, shiftY, s);
      }
      const sceneNotSwinging = reqFile === null ? [] : reqFile.not_swinging.filter(n => n.startsWith(prefix));
      const sceneRises = reqFile === null ? [] : reqFile.rises.filter(n => n.startsWith(prefix));
      const sceneRests = reqFile === null ? [] : reqFile.rests.filter(n => n.startsWith(prefix));
      const mergedNotSwinging = [...new Set([...(fwd?.not_swinging ?? []), ...sceneNotSwinging])];
      const mergedRises = [...new Set([...(fwd?.rises ?? []), ...sceneRises])];
      const mergedRests = [...new Set([...(fwd?.rests ?? []), ...sceneRests])];
      const tipEx: TipExceptions = mergedNotSwinging.length === 0 && mergedRises.length === 0 && mergedRests.length === 0
        ? NO_TIP_EXCEPTIONS
        : {
            path: reqFile?.path ?? `${fwd?.build ?? ''}/check/check.json`,
            not_swinging: mergedNotSwinging,
            rises: mergedRises,
            rests: mergedRests,
            ...(fwd === undefined ? {} : {
              forwardedFrom: {
                ...(fwd.not_swinging.length === 0 ? {} : { not_swinging: Object.fromEntries(fwd.not_swinging.map(n => [n, fwd.build])) }),
                ...(fwd.rises.length === 0 ? {} : { rises: Object.fromEntries(fwd.rises.map(n => [n, fwd.build])) }),
                ...(fwd.rests.length === 0 ? {} : { rests: Object.fromEntries(fwd.rests.map(n => [n, fwd.build])) }),
              },
            }),
          };
      tip = tipLine(charInputsOrig, geoPath, charIdle.written, problems, tipEx, readingSkip('TIP_OVER_ROOT'));
      const unplacedGeo = readGeometry(geoPath, charIdle.written);
      still = stillLine(charInputsOrig, charIdle, unplacedGeo, geoPath, problems, notPlanted, readingSkip('STILL_REGIONS_DARK'), forwardedNotPlanted);

      const rest = attachmentPoses(geoPath, charIdle.written)[0] ?? new Map<string, PosedAttachment>();
      const baseRenderer = officialRenderer();
      const charPhysicsRenderer: typeof baseRenderer = s === 1 && shiftX === 0 && shiftY === 0
        ? baseRenderer
        : {
            ...baseRenderer,
            sampleAnimation: (poser, animation, sampleFps, opts) =>
              baseRenderer.sampleAnimation(poser, animation, sampleFps, opts).map(frame =>
                frame.attachments === undefined
                  ? frame
                  : {
                      ...frame,
                      attachments: frame.attachments.map(att => ({
                        ...att,
                        vertices: att.vertices.map((v, idx) => ((idx % 2 === 0 ? v - shiftX : v - shiftY) / s)),
                      })),
                    }),
          };
      physics = measurePhysicsContribution(charPhysicsRenderer, ctx.buildDir, charRig, charMotion, prefParts.parts.map(p => ({
        name: p.name,
        w: p.w,
        h: p.h,
        bound: boundBones(charRig, p.name),
        rest: rest.get(p.name) === undefined ? undefined : { vertices: (rest.get(p.name) as PosedAttachment).rest, triangles: (rest.get(p.name) as PosedAttachment).triangles },
        art: () => placedArt(p.x, p.y, readPng(join(dirname(c.partsDir), partImageReference(p).path))),
      })), origStage, charIdle.fps);
    }

    // 4. STRESS_OFF_CHAIN
    let stress: JudgementLine | null = null;
    const stressProblems: Problem[] = [];
    const stressTagged = charIdle === null ? [] : partsTagged(prefParts, STRESS_TAGS);
    if (stressTagged.length > 0) {
      const plan = stressPlan(charRig, charMotion, stressTagged);
      const stressDir = join(scratchDir, 'stress');
      if (plan.read.length > 0) {
        mkdirSync(stressDir, { recursive: true });
        const base = charStripped === null ? charRig : charStripped.rig;
        const stressAnims = stressAnimations(plan);
        writeFileSync(join(stressDir, 'rig.json'), JSON.stringify({ ...withoutSliders(base, stressAnims), images }));
        writeFileSync(join(stressDir, 'motion.json'), JSON.stringify({ ...(charStripped === null ? charMotion : charStripped.motion), animations: stressAnims }));
        const sb = rigc(['build', '--rig', join(stressDir, 'rig.json'), '--motion', join(stressDir, 'motion.json'), '--out', join(stressDir, 'build'), '--profile', 'spine']);
        if (sb.status !== 0) refuseIfAny(rigcFailed(`build (${STRESS_LINE}'s turned copy, character "${c.id}")`, sb, buildGateLines(sb.out)));
        const sr = rigc(['render', '--candidate', join(stressDir, 'build'), '--fps', String(IDLE_FPS), '--max', String(FOLD_RENDER_MAX), '--geometry', '--out', join(stressDir, 'render')]);
        if (sr.status !== 0) refuseIfAny(rigcFailed(`render --geometry (${STRESS_LINE}'s turned copy, character "${c.id}")`, sr, sr.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
      }
      const sets = plan.read.length > 0 ? readStressSets(join(stressDir, 'render'), Object.keys(stressAnimations(plan))) : new Map<string, IdleGeometry>();
      stress = stressLine(plan, a => sets.get(a) as IdleGeometry, stressProblems);
    }

    // 5. SEAM_OVER_RANGE
    let sweep: SweepLine | null = null;
    const sweepProblems: Problem[] = [];
    const sweepSteps = new Map<string, { left: number; right: number }>();
    const joints = sweepJoints(prefParts);
    if (joints.length > 0) {
      const sweepDir = join(scratchDir, 'sweep');
      mkdirSync(sweepDir, { recursive: true });
      const base = charStripped === null ? charRig : charStripped.rig;
      const slotNames = (Array.isArray(base.slots) ? base.slots : []).filter(isRecord).map(sl => String(sl.name));
      const limbSlots = (limb: string): string[] => {
        const mine = new Set(prefParts.parts.filter(p => p.limb?.name === limb).map(p => p.name));
        return slotNames.filter(n => mine.has(n));
      };
      const pngs = new Map<string, Raster>();
      const png = (name: string): Raster => {
        const hit = pngs.get(name);
        if (hit !== undefined) return hit;
        const r = readPng(join(dirname(c.partsDir), partImageReference(prefParts.parts.find(p => p.name === name) as PartRecord).path));
        pngs.set(name, r);
        return r;
      };
      const under = joints.map(j => sweepUnderlay(prefParts, png, j));
      const unread = joints.map((j, i) => sweepUnread(j, base, limbSlots(j.limb), under[i].px));
      const imagesFrom = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : null;
      const imagesDir = join(sweepDir, 'images');
      mkdirSync(imagesDir, { recursive: true });
      if (imagesFrom !== null && existsSync(imagesFrom)) cpSync(imagesFrom, imagesDir, { recursive: true });
      const files = new Set(readdirSync(imagesDir).filter(f => f.endsWith('.png')).map(f => f.slice(0, -'.png'.length)));
      const copy = sweepCopy(base, charStripped === null ? charMotion : charStripped.motion, joints, under.map((u, i) => (unread[i] === null ? u : null)), limbSlots, charStage, charH, files, s);
      const sets = new Map<string, { under: FrameSet; bare: FrameSet }>();
      if (copy.slots.length > 0) {
        for (const [file, image] of copy.images) writePng(join(imagesDir, file), image);
        const sweepAnims = isRecord(copy.motion.animations) ? copy.motion.animations : {};
        writeFileSync(join(sweepDir, 'rig.json'), JSON.stringify({ ...withoutSliders(copy.rig, sweepAnims), images: imagesDir }));
        writeFileSync(join(sweepDir, 'motion.json'), JSON.stringify(copy.motion));
        const sb = rigc(['build', '--rig', join(sweepDir, 'rig.json'), '--motion', join(sweepDir, 'motion.json'), '--out', join(sweepDir, 'build'), '--profile', 'spine']);
        if (sb.status !== 0) refuseIfAny(rigcFailed(`build (${SWEEP_LINE}'s bent copy, character "${c.id}")`, sb, buildGateLines(sb.out)));
        const maxSide = Math.ceil(Math.max(charStage.width, charStage.height));
        for (const [label, hide] of [['under', []], ['bare', ['--hide', copy.slots.join(',')]]] as const) {
          const r = rigc(['render', '--candidate', join(sweepDir, 'build'), '--fps', String(STILL_FPS), '--max', String(maxSide), ...hide, '--out', join(sweepDir, label)]);
          if (r.status !== 0) refuseIfAny(rigcFailed(`render (${SWEEP_LINE}'s bent copy, character "${c.id}")`, r, r.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
        }
        const named = (label: string, animation: string): FrameSet => {
          const sidecar = join(sweepDir, label, 'frames.json');
          const raw = readJson(sidecar, []);
          const listed = raw !== null && Array.isArray(raw.sets) ? raw.sets.filter(isRecord) : [];
          const hit = listed.find(x => x.animation === animation);
          if (hit === undefined || typeof hit.dir !== 'string') return sidecarProblem(sidecar, `names no frame set for animation ${JSON.stringify(animation)}`);
          return readFrameSet(join(sweepDir, label, hit.dir));
        };
        joints.forEach((j, i) => {
          if (unread[i] !== null) return;
          for (const a of sweepAngles(j.range)) {
            const name = sweepAnimationName(j.part, a);
            sets.set(name, { under: named('under', name), bare: named('bare', name) });
          }
        });
      }
      const axes = joints.map(j => sweepAxis(base, j));
      const stepOf = (j: SweepJoint, bare: FrameSet): { left: number; right: number } | null => {
        const axis = axes[joints.indexOf(j)];
        return axis === null ? null : contourStep(bare.frames[0].image, bare.background, placedRigToFrameMap(charStage, charH, bare.viewport, s), j.at, axis, j.radius);
      };
      sweep = sweepLine(joints, under.map(u => u.px), unread, a => sets.get(a) as { under: FrameSet; bare: FrameSet }, charStripped === null ? 0 : charStripped.physics.length, sweepProblems, stepOf, sweepSteps, s);
    }

    // 6. SEAM_OVER_MOTION
    let motionSeam: MotionSeamLine;
    let backgroundRows: MotionBackgroundRow[] = [];
    const motionRootProblems: Problem[] = [];
    {
      const fps = IDLE_FPS;
      const prefix = `${c.id}:`;
      // rigc render --seam splits each entry on ":", so slot names holding "<id>:" are
      // stripped on a colon-free slot copy of this character's rig and mapped back 1-to-1.
      const uncolon = stripCharacterSlotPrefixForSeam(charRig, charMotion, c.id);
      let uncolonBuild: { dir: string; pack: readonly PackLine[] } | null = null;
      const ensureUncolonBuild = (): { dir: string; pack: readonly PackLine[] } => {
        if (uncolonBuild !== null) return uncolonBuild;
        const root = join(scratchDir, 'seam_uncolon');
        mkdirSync(root, { recursive: true });
        const dir = join(root, 'build');
        const rigFile = join(root, 'rig.json');
        const motionFile = join(root, 'motion.json');
        writeFileSync(rigFile, JSON.stringify({ ...uncolon.rig, images }));
        writeFileSync(motionFile, JSON.stringify(uncolon.motion));
        const b = rigc(['build', '--rig', rigFile, '--motion', motionFile, '--out', dir, ...packedBuildArgs(mode)]);
        if (b.status !== 0) refuseIfAny(rigcFailed(`${packedBuildLabel(mode)} (seam copy, character "${c.id}")`, b, buildGateLines(b.out)));
        uncolonBuild = { dir, pack: parsePackLines(buildGateLines(b.out)) };
        return uncolonBuild;
      };
      const seamReqs = reqFile === null || seams === null ? [] : reqFile.requirements.flatMap(r =>
        r.kind === 'seam' && seams.has(r.name) && r.part.startsWith(prefix) && r.neighbour.startsWith(prefix)
          ? [{ name: r.name, part: r.part, neighbour: r.neighbour }]
          : []);
      const reqMotionSeams = reqFile?.motion_seams?.filter(r => r.part.startsWith(prefix) && r.neighbour.startsWith(prefix));
      const selection = motionSeamSelection(prefParts, seamReqs, charRig, candidates => {
        const base = ensureUncolonBuild();
        const setupDir = join(scratchDir, 'seam_root_setup');
        rmSync(setupDir, { recursive: true, force: true });
        mkdirSync(setupDir, { recursive: true });
        let candidate = base.dir;
        if (isRecord(uncolon.motion.animations) && Object.keys(uncolon.motion.animations).length > 0) {
          const motionFile = join(setupDir, 'motion.json');
          const rigFile = join(setupDir, 'rig.json');
          writeFileSync(rigFile, JSON.stringify({ ...uncolon.rig, images }));
          writeFileSync(motionFile, JSON.stringify({ ...uncolon.motion, animations: {} }));
          candidate = join(setupDir, 'build');
          const compiled = rigc(['build', '--rig', rigFile, '--motion', motionFile, '--out', candidate, ...packedBuildArgs(mode)]);
          if (compiled.status !== 0) refuseIfAny(rigcFailed(`build (body-root setup observation, character "${c.id}")`, compiled, buildGateLines(compiled.out)));
          const checkProblems: Problem[] = [];
          const original = readJson(join(base.dir, 'skeleton.json'), checkProblems);
          const setup = readJson(join(candidate, 'skeleton.json'), checkProblems);
          const changed = ['bones', 'slots', 'skins', 'ik', 'transform', 'path', 'physics'].filter(key =>
            JSON.stringify(original?.[key]) !== JSON.stringify(setup?.[key]));
          const pages = parsePackLines(compiled.out.split('\n')).map(page => page.page);
          if (original === null || setup === null || !isRecord(setup.animations) || Object.keys(setup.animations).length > 0 || changed.length > 0 ||
            JSON.stringify(pages) !== JSON.stringify(base.pack.map(page => page.page)) ||
            pages.some(page => !existsSync(join(candidate, page)) || !readFileSync(join(base.dir, page)).equals(readFileSync(join(candidate, page))))) {
            checkProblems.push({
              code: 'CHECK_MOTION_SEAM_ROOT',
              object: `character "${c.id}" stock setup observation`,
              detail: 'requires unchanged default bones/slots/skins/constraints and atlas PNG bytes, with no animation; differing default fields: ' + changed.join(', '),
            });
          }
          refuseIfAny(checkProblems);
        }
        const renderDir = join(setupDir, 'render');
        const rawCandidates: MotionSeamPair[] = candidates.map(pair => ({
          ...pair,
          pair: `${uncolon.unprefixSlot(pair.a)}|${uncolon.unprefixSlot(pair.b)}`,
          a: uncolon.unprefixSlot(pair.a),
          b: uncolon.unprefixSlot(pair.b),
        }));
        const list = rawCandidates.map(pair => pair.a + ':' + pair.b).join(',');
        const rendered = rigc(['render', '--candidate', candidate, '--seam', list, '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--out', renderDir]);
        if (rendered.status !== 0) refuseIfAny(rigcFailed(`render --seam (body-root setup observation, character "${c.id}")`, rendered, rendered.out.split('\n').filter(line => line.includes('FAIL') || line.includes('rigc:'))));
        const rawSetupRows = readMotionRootSetup(renderDir, fps, rawCandidates);
        const rawToPref = new Map(rawCandidates.map((rc, idx) => [rc.pair, candidates[idx].pair]));
        return rawSetupRows.map(row => ({ ...row, pair: rawToPref.get(row.pair) ?? row.pair }));
      }, reqMotionSeams);
      const { pairs, unmeasuredRoots } = selection;
      const slotNames = new Set((Array.isArray(charRig.slots) ? charRig.slots : []).filter(isRecord).map(sl => String(sl.name)));
      for (const p of pairs) {
        const missing = [p.a, p.b].filter(n => !slotNames.has(n));
        if (missing.length > 0) p.unread = `names ${missing.map(n => `slot "${n}"`).join(' and ')}, which rig.json does not have`;
      }
      const read = pairs.filter(p => p.unread === undefined);
      if (pairs.length === 0) {
        motionSeam = motionSeamLine([], charAnimNames, fps, [], unmeasuredRoots.length === 0
          ? 'no neighbour pair is declared: parts.json holds no limb segment below a joint (config.limbs) and no --requirements seam names two parts'
          : undefined, motionRootProblems, unmeasuredRoots);
      } else if (charAnimNames.length === 0) {
        motionSeam = motionSeamLine(pairs, [], fps, [], 'motion.json holds no animation to read the declared pairs in', motionRootProblems, unmeasuredRoots);
      } else if (read.length === 0) {
        motionSeam = motionSeamLine(pairs, charAnimNames, fps, [], undefined, motionRootProblems, unmeasuredRoots);
      } else {
        const base = ensureUncolonBuild();
        const activeDest = join(scratchDir, 'seam_motion');
        const rawPairs: MotionSeamPair[] = pairs.map(p => ({
          ...p,
          pair: `${uncolon.unprefixSlot(p.a)}|${uncolon.unprefixSlot(p.b)}`,
          a: uncolon.unprefixSlot(p.a),
          b: uncolon.unprefixSlot(p.b),
        }));
        const rawRead = rawPairs.filter(p => p.unread === undefined);
        const list = rawRead.map(p => `${p.a}:${p.b}`).join(',');
        const hasRoots = rawRead.some(p => p.root !== undefined);
        const r = measured(['render', '--candidate', base.dir, '--seam', list, ...(seamRequired ? ['--seam-cells'] : []), '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--geometry', '--out', activeDest]);
        if (r.status !== 0) refuseIfAny(rigcFailed(`render --seam ${list} --fps ${fps} (character "${c.id}")`, r, r.out.split('\n').filter(l => l.includes('FAIL') || l.includes('rigc:'))));
        const activeWorldRows: MotionSeamWorldRow[] = [];
        const rawRows = readMotionSeams(activeDest, charAnimNames, fps, rawRead, {}, charStripped !== null && env === null ? activeWorldRows : undefined, hasRoots ? motionRootDrawOrderReader(activeDest) : undefined);
        enrichMotionSeamPoses(activeDest, uncolon.rig, prefParts, rawPairs, rawRows);
        const rawToPref = new Map(rawPairs.map((rp, idx) => [rp.pair, pairs[idx]]));
        if (seamRequired) {
          const uncolonSlotParts = checkSlotParts(uncolon.rig, c.parts.parts.map(p => p.name), c.parts.alternates?.map(set => set.name) ?? []);
          const prefSlotParts = checkSlotParts(charRig, prefParts.parts.map(p => p.name), prefParts.alternates?.map(set => set.name) ?? []);
          const rawBgRows = readMotionSeamBackground(activeDest, charAnimNames, fps, rawRead, uncolonSlotParts);
          backgroundRows = rawBgRows.map(row => {
            const prefPair = rawToPref.get(row.pair);
            return {
              ...row,
              pair: prefPair?.pair ?? row.pair,
              hits: row.hits.map(hit => hit.cells === undefined ? hit : {
                ...hit,
                cells: hit.cells.map(cell => {
                  const setupTop = cell.setupTop === null ? null : `${prefix}${cell.setupTop}`;
                  const setupUnder = cell.setupUnder === null ? null : `${prefix}${cell.setupUnder}`;
                  return {
                    ...checkSlotRow('seam_cells.frames[].cells', false, setupTop ?? '', prefSlotParts),
                    x: cell.x,
                    y: cell.y,
                    setupTop,
                    setupUnder,
                    class: setupTop === null ? 'background' : prefSlotParts.has(setupTop) ? 'figure' : 'other',
                  };
                }),
              }),
            };
          });
        }
        const mappedRows = rawRows.map(row => {
          const prefPair = rawToPref.get(row.pair);
          if (prefPair === undefined) return row;
          const subjects = [prefPair.a, prefPair.b];
          return {
            ...row,
            pair: prefPair.pair,
            ...(row.joint_contact === undefined
              ? {}
              : {
                  joint_contact: {
                    ...row.joint_contact,
                    reasons: row.joint_contact.reasons.map(reason => ({
                      ...reason,
                      ...checkRow('SEAM_OVER_MOTION.rows[].joint_contact.reasons', 'pair', false, subjects),
                    })),
                  },
                }),
            ...(row.cells === undefined
              ? {}
              : {
                  cells: row.cells.map(cell => ({
                    ...cell,
                    ...checkRow('SEAM_OVER_MOTION.rows[].cells', 'pair', false, subjects),
                  })),
                }),
          };
        });
        motionSeam = motionSeamLine(pairs, charAnimNames, fps, mappedRows, undefined, motionRootProblems, unmeasuredRoots);
      }
    }

    // 7. Setup pose still: seam, BLINK_NO_HOLE, SETUP_POSE_VS_SOURCE
    const stillDir = join(scratchDir, 'still');
    mkdirSync(stillDir, { recursive: true });
    const eyes = partsTagged(prefParts, EYE_TAGS);
    const slotBone = new Map((Array.isArray(charRig.slots) ? charRig.slots : []).filter(isRecord).map(sl => [String(sl.name), String(sl.bone)]));
    const shut = blinkTracks(charMotion, eyeBones(charRig, eyes.map(p => slotBone.get(p.name) ?? '')));
    const animations: Record<string, unknown> = {
      still: { duration: STILL_DURATION, loop: false, tracks: [{ bone: inp.rootBone, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: STILL_DURATION, v: [0] }] }] },
    };
    if (eyes.length > 0 && shut.length > 0) {
      animations[BLINK_ANIMATION] = {
        duration: STILL_DURATION,
        loop: false,
        tracks: shut.filter((b, i) => shut.findIndex(a => JSON.stringify(a.target) === JSON.stringify(b.target)) === i).map(b => ({ ...b.target, property: 'scaley', keys: [{ t: 0, v: [b.closed] }, { t: STILL_DURATION, v: [b.closed] }] })),
      };
    }
    const stillRig = { ...withoutSliders(charRig, animations), images };
    writeFileSync(join(stillDir, 'rig.json'), JSON.stringify(stillRig));
    writeFileSync(join(stillDir, 'motion.json'), JSON.stringify({ ...charMotion, animations }));
    const sb = rigc(['build', '--rig', join(stillDir, 'rig.json'), '--motion', join(stillDir, 'motion.json'), '--out', join(stillDir, 'build'), '--profile', 'spine']);
    if (sb.status !== 0) refuseIfAny(rigcFailed(`build (the setup-pose still, character "${c.id}")`, sb, buildGateLines(sb.out)));
    const maxSide = Math.ceil(Math.max(1, Math.max(charStage.width, charStage.height)));
    const sr = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(stillDir, 'render')]);
    if (sr.status !== 0) refuseIfAny(rigcFailed(`render (the setup-pose still, character "${c.id}")`, sr, sr.out.split('\n').filter(l => l.includes('FAIL'))));
    const stillSet = readFrameSet(join(stillDir, 'render'));
    if (keepStills && !multiCharacter) retainCheckRender(join(stillDir, 'render'), join(out, 'setup_still_auto'));

    const states: SeamStateBounds[] = [seamStateBounds(join(stillDir, 'build'), 'base')];
    const exactSourceGrid = s === 1 && Number.isSafeInteger(ox) && Number.isSafeInteger(oy) && Number.isSafeInteger(charStage.width) && Number.isSafeInteger(charStage.height);
    let union: Viewport;
    let canonicalSet: FrameSet;
    if (exactSourceGrid) {
      union = seamUnionViewport(charStage, states);
      const cr = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(Math.max(union.width, union.height)), '--viewport', [union.x, union.y, union.width, union.height].join(','), '--geometry', '--out', join(stillDir, 'seam')]);
      if (cr.status !== 0) refuseIfAny(rigcFailed(`render (the source-grid setup seam, character "${c.id}")`, cr, cr.out.split('\n').filter(l => l.includes('FAIL'))));
      canonicalSet = readFrameSet(join(stillDir, 'seam'));
      seamCanonicalViewport(charStage, canonicalSet.viewport, JSON.parse(readFileSync(join(stillDir, 'seam', 'frames.json'), 'utf8')) as unknown, union);
    } else {
      const b = states[0].bounds;
      const minX = Math.min(charStage.x, b?.minX ?? charStage.x);
      const minY = Math.min(charStage.y, b?.minY ?? charStage.y);
      const maxX = Math.max(charStage.x + charStage.width, b?.maxX ?? charStage.x + charStage.width);
      const maxY = Math.max(charStage.y + charStage.height, b?.maxY ?? charStage.y + charStage.height);
      const left = Math.floor(minX - charStage.x);
      const bottom = Math.floor(minY - charStage.y);
      const right = Math.max(left + 1, Math.ceil(maxX - charStage.x));
      const top = Math.max(bottom + 1, Math.ceil(maxY - charStage.y));
      const uw = right - left;
      const uh = top - bottom;
      union = { x: charStage.x + left, y: charStage.y + bottom, width: uw, height: uh, scale: 1, pixelWidth: uw, pixelHeight: uh };
      const cr = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(Math.max(uw, uh)), '--viewport', [union.x, union.y, union.width, union.height].join(','), '--geometry', '--out', join(stillDir, 'seam')]);
      if (cr.status !== 0) refuseIfAny(rigcFailed(`render (the scaled setup seam, character "${c.id}")`, cr, cr.out.split('\n').filter(l => l.includes('FAIL'))));
      canonicalSet = readFrameSet(join(stillDir, 'seam'));
    }
    if (keepStills && !multiCharacter) retainCheckRender(join(stillDir, 'seam'), join(out, STILL_DIR));

    const domain = {
      viewport: canonicalSet.viewport,
      authored: charStage,
      numerator: prefParts.scene === undefined ? 'whole-union' as const : 'authored-scene-interior' as const,
      states,
    };
    const rigSlotOrder = (Array.isArray(charRig.slots) ? charRig.slots : []).filter(isRecord).map(sl => String(sl.name));
    const composite = flatComposite(prefParts, c.partsDir, stillSet.background, rigSlotOrder);
    const autoMap = placedRigToFrameMap(charStage, charH, stillSet.viewport, s);
    const autoSeam = seamFigures(composite, stillSet.frames[0].image, charStage, stillSet.viewport, stillSet.background, autoMap, prefParts.scene !== undefined);
    const placed = resolvePlacedAlpha(basePlacements(prefParts, rigSlotOrder), c.partsDir);
    const basePopulation = createSeamPopulation(placed, prefParts.rig_size, canonicalSet.viewport);
    const canonicalMap = placedRigToFrameMap(charStage, charH, canonicalSet.viewport, s);
    const seam = seamFigures(composite, canonicalSet.frames[0].image, charStage, canonicalSet.viewport, canonicalSet.background, canonicalMap, prefParts.scene !== undefined, undefined, exactSourceGrid, basePopulation.observe);
    const seamFrameScale = round6(s * canonicalSet.viewport.scale);
    const wholeReading = seamReading(seam, canonicalSet.viewport, s);
    const seamScope: SeamScope = {
      mode: 'source-grid/base',
      domain,
      denominator_px: exactSourceGrid ? canonicalDenominator(seam) : wholeReading.denominator_px,
      auto_frame_raw: seamReading(autoSeam, stillSet.viewport, s),
      whole: wholeReading,
      population: basePopulation.finish(),
    };
    const baseRows = basePopulation.rows(seam);
    seamScope.whole_pairs = baseRows.map(({ row: { picture: _picture, ...raw } }) => raw);
    const seamMean = round3(seam.mean);
    const charSeamFailed = seamFails(seamMean, seam.over40, seamFrameScale);
    let seamPairs: SeamPairRow[] | null = null;
    if (seamPairsAsked || charSeamFailed) {
      const pairOutDir = multiCharacter ? join(out, SEAM_DIR, seg) : join(out, SEAM_DIR);
      mkdirSync(pairOutDir, { recursive: true });
      seamPairs = baseRows.map(({ row, pixels }) => {
        const picture = multiCharacter ? `${SEAM_DIR}/${seg}/${basename(row.picture)}` : row.picture;
        const mappedRow = { ...row, picture };
        writePng(join(out, picture), seamPicture(canonicalSet.frames[0].image, mappedRow, pixels));
        return mappedRow;
      });
    }
    if (charSeamFailed) {
      const worst = seamPairs === null || seamPairs.length === 0 ? null : seamPairs[0];
      problems.unshift({
        code: 'CHECK_SEAM_WITHIN_BAR',
        object: `character "${c.id}" setup-pose render vs the flat composite of parts/ (offset [${ox}, ${oy}], scale ${s})`,
        detail:
          `mean |d| ${seamMean}/255 and ${seam.over40} frame px over ${SEAM_PX_LEVEL} (${seam.over80} over ${SEAM_PX_LEVEL_HIGH}) at frame scale ${seamFrameScale}, ${seamRigPxText(seam.over40, seamFrameScale)} rig px (the count / s²); mean <= ${SEAM_MEAN_BAR.toFixed(1)} and <= ${SEAM_PX_BAR} rig px over ${SEAM_PX_LEVEL} are required` +
          (worst === null
            ? `; no pixel is over ${SEAM_PX_LEVEL}, so the mean alone fails and there is no pair to name`
            : `; worst of ${(seamPairs as SeamPairRow[]).length} pair(s): ${seamPairText(worst)}`),
      });
    }

    let sourceRead: ReportedLine | null = null;
    if (c.source !== null) {
      writeFileSync(join(stillDir, BLACK_RIG), JSON.stringify(blackRig(stillRig)));
      const kb = rigc(['build', '--rig', join(stillDir, BLACK_RIG), '--motion', join(stillDir, 'motion.json'), '--out', join(stillDir, 'black_build'), '--profile', 'spine']);
      if (kb.status !== 0) refuseIfAny(rigcFailed(`build (the setup-pose still, black-tinted, character "${c.id}")`, kb, buildGateLines(kb.out)));
      const kr = rigc(['render', '--candidate', join(stillDir, 'black_build'), '--animation', 'still', '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(stillDir, 'black')]);
      if (kr.status !== 0) refuseIfAny(rigcFailed(`render (the setup-pose still, black-tinted, character "${c.id}")`, kr, kr.out.split('\n').filter(l => l.includes('FAIL'))));
      const blackSet = readFrameSet(join(stillDir, 'black'));
      if (!sameViewport(stillSet.viewport, blackSet.viewport) || stillSet.background.join(',') !== blackSet.background.join(',')) {
        refuseIfAny([{ code: 'CHECK_SOURCE_GRID', object: `character "${c.id}" black-tinted setup-pose still`, detail: `is on ${JSON.stringify(blackSet.viewport)} over ${JSON.stringify(blackSet.background)}; the setup-pose still is on ${JSON.stringify(stillSet.viewport)} over ${JSON.stringify(stillSet.background)}` }]);
      }
      const srcr = sourceInRig(c.source.painting, charW, charH);
      const invMap = placedFrameToRigMap(charStage, charH, stillSet.viewport, s);
      const fig = sourceFigures(stillSet.frames[0].image, blackSet.frames[0].image, stillSet.viewport, stillSet.background, origStage, srcr, invMap);
      sourceRead = sourceLine(fig, c.source.painting, origStage, stillSet.viewport);
    }

    let blink: JudgementLine = skip(lacking);
    if (charInputsScaled !== null && charIdle !== null) {
      const scaledEyes = eyes.map(p => ({ ...p, x: p.x * s, y: p.y * s, w: p.w * s, h: p.h * s }));
      const blinkSkip = readingSkip('BLINK_NO_HOLE');
      if (scaledEyes.length === 0) blink = blinkSkip(`no part comes from a See-through ${tagWords(EYE_TAGS)} layer, so there is no eye to look behind`, 'no-eye-parts');
      else if (shut.length === 0) blink = blinkSkip(`no idle "scaley" track on the bones of ${quoteParts(scaledEyes)} goes below its first key, so the idle has no blink`, 'no-blink-track');
      else {
        const br = rigc(['render', '--candidate', join(stillDir, 'build'), '--animation', BLINK_ANIMATION, '--fps', String(STILL_FPS), '--max', String(maxSide), '--out', join(stillDir, 'blink')]);
        if (br.status !== 0) refuseIfAny(rigcFailed(`render (the setup pose with the eyes shut, "${BLINK_ANIMATION}", character "${c.id}")`, br, br.out.split('\n').filter(l => l.includes('FAIL'))));
        blink = blinkLine(charInputsScaled, scaledEyes, shut, stillSet, readFrameSet(join(stillDir, 'blink')), charIdle, charStage.height, problems);
        if (blink.status === 'SKIP') charSkipReasons.BLINK_NO_HOLE = 'no-reading';
      }
    }

    problems.push(...levelProblems, ...stressProblems, ...limbProblems, ...sweepProblems, ...motionRootProblems);

    const charRawForOutcomes: Record<string, unknown> = {
      gate_spine_html_green: true,
      loop_max_diff: charIdle === null ? null : 0,
      seam_mean: seamMean,
      seam_px_over_40: seam.over40,
      seam_px_over_80: seam.over80,
      seam_frame_scale: seamFrameScale,
      BREATH_VISIBLE: breath,
      BLINK_NO_HOLE: blink,
      CHAIN_LAG: { status: 'PASS' },
      TIP_OVER_ROOT: tip,
      STILL_REGIONS_DARK: still,
      TEXTURE_STRETCH: { status: 'PASS' },
      ...(charAnimNames.length === 0 ? {} : { [FOLD_LINE]: { status: 'PASS' } }),
      ...(level === null ? {} : { [LEVEL_LINE]: level }),
      ...(stress === null ? {} : { [STRESS_LINE]: stress }),
      ...(limbs === null ? {} : { [LIMB_LINE]: limbs }),
      ...(sweep === null ? {} : { [SWEEP_LINE]: sweep }),
      ...(motionSeam.pairs.length === 0 && motionSeam.roots === undefined && motionSeam.required === undefined ? {} : { [MOTION_SEAM_LINE]: motionSeam }),
    };
    const fullOutcomes = checkBarOutcomes(charRawForOutcomes, charSkipReasons, false);
    const charBarOutcomes = Object.fromEntries(COMPOSED_CHARACTER_BAR_IDS.map(id => [id, fullOutcomes[id]])) as ComposedCharacterBarOutcomes;

    const charFigures: ComposedCharacterCheckFigures = {
      offset: [ox, oy],
      ...(s === 1 ? {} : { scale: s }),
      bar_outcomes: charBarOutcomes,
      seam_mean: seamMean,
      seam_px_over_40: seam.over40,
      seam_px_over_80: seam.over80,
      seam_frame_scale: seamFrameScale,
      seam_scope: seamScope,
      ...(seam.border === null ? {} : { seam_border: { frame_px_left_out: seam.border.framePx, px_over_40_left_out: seam.border.over40 } }),
      ...(seamPairs === null ? {} : { seam_pairs: seamPairs }),
      BREATH_VISIBLE: breath,
      BLINK_NO_HOLE: blink,
      TIP_OVER_ROOT: tip,
      STILL_REGIONS_DARK: still,
      ...(level === null ? {} : { [LEVEL_LINE]: level }),
      ...(stress === null ? {} : { [STRESS_LINE]: stress }),
      ...(limbs === null ? {} : { [LIMB_LINE]: limbs }),
      ...(sweep === null ? {} : { [SWEEP_LINE]: sweep }),
      ...(motionSeam.pairs.length === 0 && motionSeam.roots === undefined && motionSeam.required === undefined ? {} : { [MOTION_SEAM_LINE]: motionSeam }),
      ...(physics.status === 'SKIP' ? {} : { [PHYSICS_CONTRIBUTES_LINE]: physics }),
      RECOMPOSITE_HOLES: holesLine(prefParts),
      ...(sourceRead === null ? {} : { SETUP_POSE_VS_SOURCE: sourceRead }),
    };

    return {
      report: {
        id: c.id,
        offset: [ox, oy],
        scale: s,
        figures: charFigures,
        seamViewport: canonicalSet.viewport,
        motionSeam,
        backgroundRows,
        physics,
        sweepSteps,
      },
      problems,
    };
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
}

function runComposedCharacters(ctx: {
  characters: readonly ResolvedComposedCharacter[];
  inp: CheckInputs;
  out: string;
  buildDir: string;
  pack: readonly PackLine[];
  mode: PackMode;
  rigc: RigcRunner;
  measured: RigcRunner;
  env: CheckEnvironment | null;
  idle: FrameSet | null;
  reqFile: RequirementsFile | null;
  seams: Map<string, SeamPair[]> | null;
  seamPairsAsked: boolean;
  seamRequired: boolean;
  motionCellEvidence: MotionCellSidecar;
  keepStills: boolean;
}): {
  reports: ComposedCharacterReport[];
  charactersMap: Record<string, ComposedCharacterCheckFigures>;
  problems: Problem[];
  seam: SeamFigures | null;
  seamViewport: Viewport | null;
  seamFrameScale: number | null;
  seamScope: SeamScope | undefined;
  seamPairs: SeamPairRow[] | null;
  breath: JudgementLine;
  blink: JudgementLine;
  tip: JudgementLine;
  still: JudgementLine;
  level: LevelLine | null;
  stress: JudgementLine | null;
  limbs: LimbLine | null;
  sweep: SweepLine | null;
  sweepSteps: Map<string, { left: number; right: number }>;
  motionSeam: MotionSeamLine;
  physics: PhysicsContributionLine;
  sourceRead: ReportedLine | null;
  skipReasons: CheckBarSkipReasons;
} {
  const meshReportPath = join(ctx.inp.rigDir, 'mesh_report.json');
  let meshReport: unknown = [];
  if (existsSync(meshReportPath)) {
    try {
      meshReport = JSON.parse(readFileSync(meshReportPath, 'utf8')) as unknown;
    } catch (err) {
      refuseIfAny([{ code: 'CHECK_INPUT_IS_JSON', object: meshReportPath, detail: `does not parse as JSON: ${(err as Error).message}` }]);
    }
    if (!Array.isArray(meshReport)) refuseIfAny([{ code: 'CHECK_INPUT_IS_JSON', object: meshReportPath, detail: 'an array of per-part mesh reports is required' }]);
  }

  const multiCharacter = ctx.characters.length > 1;
  const reports: ComposedCharacterReport[] = [];
  const problems: Problem[] = [];
  const charactersMap: Record<string, ComposedCharacterCheckFigures> = {};
  const sweepSteps = new Map<string, { left: number; right: number }>();

  for (const c of ctx.characters) {
    const res = measureOneComposedCharacter(c, { ...ctx, meshReport, multiCharacter });
    reports.push(res.report);
    problems.push(...res.problems);
    charactersMap[c.id] = res.report.figures;
    for (const [k, v] of res.report.sweepSteps) sweepSteps.set(k, v);
  }

  const pickJudgement = <Id extends 'BREATH_VISIBLE' | 'BLINK_NO_HOLE' | 'TIP_OVER_ROOT' | 'STILL_REGIONS_DARK'>(id: Id, skipReasons: CheckBarSkipReasons): JudgementLine => {
    const agg = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[id]));
    if (agg.status !== 'SKIP') return reports.find(r => r.figures[id].status === agg.status)!.figures[id];
    const skipReason = agg.reason;
    const chosen = reports.find(r => {
      const o = r.figures.bar_outcomes[id];
      return o.status === 'SKIP' && o.reason === skipReason;
    }) ?? reports[0];
    if (skipReason !== 'no-idle' && skipReason !== 'no-parts') {
      skipReasons[id] = skipReason as NonNullable<CheckBarSkipReasons[Id]>;
    }
    return chosen.figures[id];
  };

  const skipReasons: CheckBarSkipReasons = {};
  const breath = mergeMultiCharacterJudgementDeclarations('BREATH_VISIBLE', pickJudgement('BREATH_VISIBLE', skipReasons), reports);
  const blink = pickJudgement('BLINK_NO_HOLE', skipReasons);
  const tip = mergeMultiCharacterJudgementDeclarations('TIP_OVER_ROOT', pickJudgement('TIP_OVER_ROOT', skipReasons), reports);
  const still = mergeMultiCharacterJudgementDeclarations('STILL_REGIONS_DARK', pickJudgement('STILL_REGIONS_DARK', skipReasons), reports);

  // Seam representative (worst failing character if any failed, else worst rig-px error).
  const worstSeamReport = [...reports].sort((a, b) => {
    const aFail = a.figures.bar_outcomes.seam.status === 'FAIL' ? 1 : 0;
    const bFail = b.figures.bar_outcomes.seam.status === 'FAIL' ? 1 : 0;
    if (aFail !== bFail) return bFail - aFail;
    const aRigPx = seamRigPx(a.figures.seam_px_over_40 ?? 0, a.figures.seam_frame_scale ?? 1);
    const bRigPx = seamRigPx(b.figures.seam_px_over_40 ?? 0, b.figures.seam_frame_scale ?? 1);
    if (aRigPx !== bRigPx) return bRigPx - aRigPx;
    return (b.figures.seam_mean ?? 0) - (a.figures.seam_mean ?? 0);
  })[0];
  const seam: SeamFigures = {
    mean: worstSeamReport.figures.seam_mean ?? 0,
    over40: worstSeamReport.figures.seam_px_over_40 ?? 0,
    over80: worstSeamReport.figures.seam_px_over_80 ?? 0,
    border: worstSeamReport.figures.seam_border === undefined ? null : { framePx: worstSeamReport.figures.seam_border.frame_px_left_out, over40: worstSeamReport.figures.seam_border.px_over_40_left_out },
    counted: [],
    countedDiff: [],
    map: { sx: 1, sy: 1, tx: 0, ty: 0 },
  };
  const seamViewport = worstSeamReport.seamViewport;
  const seamFrameScale = worstSeamReport.figures.seam_frame_scale;
  const seamScope = !multiCharacter ? worstSeamReport.figures.seam_scope : undefined;
  const allSeamPairs = reports.flatMap(r => r.figures.seam_pairs ?? []);
  const seamPairs = allSeamPairs.length > 0 ? allSeamPairs : null;

  // FEET_STAY_LEVEL
  const withLevel = reports.map(r => r.figures[LEVEL_LINE]).filter((l): l is LevelLine => l !== undefined);
  let level: LevelLine | null = null;
  if (withLevel.length === 1) level = withLevel[0];
  else if (withLevel.length > 1) {
    const agg = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[LEVEL_LINE]));
    level = {
      ...withLevel[0],
      status: agg.status,
      ...(agg.status === 'SKIP' ? { reason: withLevel.find(l => l.status === 'SKIP')?.reason ?? agg.reason } : {}),
      animations: [...new Set(withLevel.flatMap(l => l.animations))],
      physics_left_out: withLevel.reduce((n, l) => n + l.physics_left_out, 0),
      feet: withLevel.flatMap(l => l.feet),
    };
    if (agg.status !== 'SKIP') delete (level as { reason?: string }).reason;
  }

  // STRESS_OFF_CHAIN
  const withStress = reports.filter(r => r.figures[STRESS_LINE] !== undefined);
  let stress: JudgementLine | null = null;
  if (withStress.length === 1) stress = withStress[0].figures[STRESS_LINE]!;
  else if (withStress.length > 1) {
    const agg = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[STRESS_LINE]));
    stress = agg.status === 'FAIL'
      ? withStress.find(r => r.figures[STRESS_LINE]!.status === 'FAIL')!.figures[STRESS_LINE]!
      : agg.status === 'PASS'
        ? withStress.find(r => r.figures[STRESS_LINE]!.status === 'PASS')!.figures[STRESS_LINE]!
        : withStress[0].figures[STRESS_LINE]!;
  }

  // LIMB_ONE_BONE
  const withLimbs = reports.map(r => r.figures[LIMB_LINE]).filter((l): l is LimbLine => l !== undefined);
  const limbs: LimbLine | null = withLimbs.length === 0 ? null : {
    status: withLimbs.some(l => l.status === 'FAIL') ? 'FAIL' : 'PASS',
    parts: withLimbs.flatMap(l => l.parts),
  };

  // SEAM_OVER_RANGE
  const withSweep = reports.map(r => r.figures[SWEEP_LINE]).filter((l): l is SweepLine => l !== undefined);
  const sweep: SweepLine | null = withSweep.length === 0 ? null : withSweep.length === 1 ? withSweep[0] : {
    status: withSweep.some(l => l.status === 'FAIL') ? 'FAIL' : 'PASS',
    frame_scale: withSweep[0].frame_scale,
    physics_left_out: withSweep.reduce((n, l) => n + l.physics_left_out, 0),
    bar: withSweep[0].bar,
    joints: withSweep.flatMap(l => l.joints),
  };

  // SEAM_OVER_MOTION
  let motionSeam: MotionSeamLine;
  if (reports.length === 1) motionSeam = reports[0].motionSeam;
  else {
    const allPairs = reports.flatMap(r => r.motionSeam.pairs);
    const allRows = reports.flatMap(r => r.motionSeam.rows);
    const allAnims = [...new Set(reports.flatMap(r => r.motionSeam.animations))];
    const rootsList = reports.map(r => r.motionSeam.roots).filter((rt): rt is NonNullable<MotionSeamLine['roots']> => rt !== undefined);
    const unmeasuredRoots = rootsList.flatMap(rt => rt.unmeasured ?? []);
    if (allPairs.length === 0 && rootsList.length === 0) {
      motionSeam = reports[0].motionSeam;
    } else {
      const dummyProblems: Problem[] = [];
      motionSeam = motionSeamLine(allPairs, allAnims, IDLE_FPS, allRows, undefined, dummyProblems, unmeasuredRoots);
      if (rootsList.length > 0 && motionSeam.roots === undefined) {
        const rootFail = rootsList.some(rt => rt.status === 'FAIL');
        const rootPass = !rootFail && rootsList.some(rt => rt.status === 'PASS');
        motionSeam.roots = {
          ...rootsList[0],
          status: rootFail ? 'FAIL' : rootPass ? 'PASS' : 'SKIP',
          pairs: rootsList.flatMap(rt => rt.pairs),
          failed: rootsList.reduce((n, rt) => n + rt.failed, 0),
          ...(unmeasuredRoots.length === 0 ? {} : { unmeasured: unmeasuredRoots }),
          ...(!rootFail && !rootPass ? { reason: rootsList.find(rt => rt.reason !== undefined)?.reason } : {}),
        };
        if (rootFail || rootPass) delete motionSeam.roots.reason;
      } else if (rootsList.length > 0 && motionSeam.roots !== undefined) {
        // When one character has measured PASS roots and another has unmeasured roots without FAIL, aggregate bar rule says PASS if any character passed and none failed.
        const aggSeamMotion = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[MOTION_SEAM_LINE]));
        if (aggSeamMotion.status === 'PASS' && motionSeam.roots.status === 'SKIP') {
          motionSeam.roots = { ...motionSeam.roots, status: 'PASS' };
          delete motionSeam.roots.reason;
        }
      }
    }
  }
  if (ctx.seamRequired && ctx.reqFile !== null) {
    const allBgRows = reports.flatMap(r => r.backgroundRows);
    const reqBlock = motionSeamRequired(
      reports.length === 1 ? { ...motionSeam } : motionSeam,
      allBgRows,
      ctx.reqFile.path,
      problems,
      ctx.motionCellEvidence,
    );
    motionSeam = { ...motionSeam, required: reqBlock };
    for (const r of reports) {
      const prefix = `${r.id}:`;
      const charReqPairs = reqBlock.pairs.filter(p => p.pair.startsWith(prefix));
      if (charReqPairs.length === 0 && reports.length > 1) continue;
      const charFailed = charReqPairs.reduce((n, p) => n + (p.background_frames > 0 ? 1 : 0), 0) +
        r.motionSeam.pairs.filter(p => p.unread !== undefined).length +
        (reports.length === 1 && reqBlock.pairs.length === 0 ? reqBlock.failed : 0);
      const charReq: MotionSeamRequired = reports.length === 1
        ? reqBlock
        : {
            status: charFailed === 0 ? 'PASS' : 'FAIL',
            mode: 'gap-open',
            bar_px: 0,
            pairs: charReqPairs,
            failed: charFailed,
            ...(charReqPairs.some(p => (p.open_frames?.length ?? 0) > 0) && reqBlock.cells !== undefined ? { cells: reqBlock.cells } : {}),
          };
      r.motionSeam = { ...r.motionSeam, required: charReq };
      r.figures[MOTION_SEAM_LINE] = r.motionSeam;
      r.figures.bar_outcomes[MOTION_SEAM_LINE] = {
        status: r.motionSeam.roots?.status === 'FAIL' || charReq.status === 'FAIL' ? 'FAIL' : 'PASS',
      };
    }
  }

  // PHYSICS_CONTRIBUTES
  const activePhysics = reports.map(r => r.physics).filter(p => p.status !== 'SKIP');
  const physics: PhysicsContributionLine = activePhysics.length === 0
    ? reports[0].physics
    : activePhysics.length === 1
      ? activePhysics[0]
      : physicsLine(
          activePhysics.flatMap(p => p.rows),
          activePhysics[0].fps,
          activePhysics[0].frames,
          activePhysics[0].poser,
          activePhysics[0].world,
        );

  const sourceRead = reports.length === 1 ? (reports[0].figures.SETUP_POSE_VS_SOURCE ?? null) : null;

  return {
    reports,
    charactersMap,
    problems,
    seam,
    seamViewport,
    seamFrameScale,
    seamScope,
    seamPairs,
    breath,
    blink,
    tip,
    still,
    level,
    stress,
    limbs,
    sweep,
    sweepSteps,
    motionSeam,
    physics,
    sourceRead,
    skipReasons,
  };
}
