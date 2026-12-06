import { refuseStaleAssembly, type AssemblyRules } from './assembly-reading.ts';
import { checkRow, checkSlotRow, checkSlotParts, serializeCheckRows, type CheckRowLabels } from './checkrow.ts';
import { readSetupFigureMask } from './setupfiguremask.ts';
import { readSetupBackdrop } from './setupbackdrop.ts';
import { COINCIDE_LINE, SETUP_SEAM_TRANSMISSION_LINE, type SetupSeamTransmissionReport, type SupportReport } from './coincide.ts';
import { observeSetupSeamTransmission, observeSupport } from './coincideio.ts';
import { SETUP_PAINTING_LINE, SETUP_PAINTING_UNCOVERED_WARNING, UNDECLARED_SETUP_PAINTING_REASON, setupPaintingBounds, setupPaintingLine, setupPaintingWarningCount, type SetupPainting, type SetupPaintingLine, type SetupPaintingObservation } from './setuppainting.ts';
import { readMaterialSources } from './cutmaterialio.ts';
import { CUT_MATERIAL_LINE, checkJointMaterial, type MaterialLine } from './cutmaterial.ts';
import { ART_JOINT_LINE, artJointLine, type ArtJointLine } from './artjoints.ts';
import { BOUNDARY_COLOUR_LINE, BOUNDARY_COLOUR_UNMEASURED_CODE, BOUNDARY_COLOUR_UNMEASURED_SUFFIX, measureBoundaryColour, type BoundaryColourMeasured } from './boundarycolour.ts';
import { BEHIND_SEAM_LINE, behindTurnAnimations, measureBehindSeams, type BehindSeamsMeasured } from './behindseams.ts';
import { hasSourceStateMaps, measureSourceExposure, readSourceStateMaps, SOURCE_EXPOSURE_LINE, type SourceExposureMeasured } from './sourceexposure.ts';
import { baseAnchorMoves, type AnchorRegion } from './baseanchor.ts';
import { PHYSICS_CONTRIBUTES_LINE, measurePhysicsContribution, physicsLine, type PhysicsContributionLine } from './physicscontrib.ts';
import { FORCE_PHYSICS_TRACK_PROPERTIES, isSceneBoneProperty, UNSCALED_PHYSICS_TRACK_PROPERTIES } from './sceneclips.ts';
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
import { jointContactReading, type JointContactReading } from './jointcontact.ts';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { poseSlider, readModel, underNoSkin } from '@rig-c/core/core';
import type { AttachmentPose, AttachmentRest, Candidate, EnvironmentStep, Piece, Viewport as RootCoverageViewport } from '@rig-c/core/render-shared';
import { fillHoles } from './raster/morph.ts';
import { closeSync, copyFileSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { argvPathFromOut, diagnosticSegment, diagnosticSiblings, unsafeSegmentReason } from './outputpaths.ts';
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { measureRecomposite, type RecompositeFigures, recompositeRecord, scenePhrase, sourceInRig, figureSilhouette } from './assemble.ts';
import { type BoneTransform, computeExactFrameTransforms, cropToSpineY, normaliseDegrees, toBoneLocal } from './coords.ts';
import { capBox, inDisc } from './limbs.ts';
import { motionSeamProblems, type MotionSeamDeclaration } from './motionseams.ts';
import { seamPoseFrame, seamStaticRange, type SeamPoseAtWorst } from './motionseampose.ts';
import { coreCompileGuideLine, failLine, PartsError, type Problem, refuseIfAny } from './errors.ts';
import { framesInside, IDLE_FPS, TIME_SLACK } from './motion.ts';
import {
  blinkFigures,
  type GeometryPose,
  type MeshRest,
  blinkTracks,
  type ArtMask,
  type BoneTrack,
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
  type PixelBox,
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
  type ChainEdge,
  type WorldBox,
} from './instruments.ts';
import { type AlternatePartsRecord, FRONT_SUFFIX, type LimbRecord, partImageReference, type PartRecord, type PartsFile, readParts } from './parts.ts';
import { ARM_SPLIT_MIGRATION, poseRigBonesForDrawn, type RigBone, SETS_FILE, writtenShares } from './rig.ts';
import { TURN_BONE, turnConstraintName, turnTwin } from './turn.ts';
import { type CharacterConfig, contourRegionsOf, ROOT_BONE, loadConfigWithBytes, type Point } from './config.ts';
import { GRID } from './contour.ts';
import { regionBandSite, regionWeight, type RegionBandSite } from './localweights.ts';
import { influences, meshLimits, type Segment, type Influence, type InfluenceLimits } from './weights.ts';
import {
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
  type MayFold,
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
import { RIG_BONE_INHERIT, type RigSpec as RigcRigSpec } from '@rig-c/core/rig';
import { expandStops } from '@rig-c/core/stop';
import { ENVIRONMENT_SPEC, EnvironmentError, environmentResponse, readEnvironmentSchedule } from '@rig-c/core/environment';
import { ART_ALPHA } from './mesh.ts';
import { connectedComponents } from './raster/components.ts';
import { alphaComposite } from './raster/composite.ts';
import { alphaAbove } from './raster/index.ts';
import { readPng, writePng } from './raster/png.ts';
import { type Mask, newFloatImage, newRaster, type Raster } from './raster/types.ts';
import type { BaseTag } from './tags.ts';
import { type ScaleTranslate, warpAffine } from './raster/warp.ts';
import { edgeLength } from './length.ts';

// ---------------------------------------------------------------------------
// the bars
// ---------------------------------------------------------------------------

/** Seam: mean max-channel |d| over the frame, in levels of 255, at most this. */
export const SEAM_MEAN_BAR = 1.0;
/**
 * Seam: pixels whose max-channel |d| exceeds {@link SEAM_PX_LEVEL}, at most
 * this many **rig** pixels — the frame count divided by s², s the frame scale
 * the setup-pose still renders at (issue #216). The frame holds s² pixels per
 * rig pixel, so a stack that parts from the render over a fixed area of the
 * rig reads s² times as many frame pixels: on the public sample a part moved
 * 2 rig px read 400, 891 and 1,560 frame px over 40 at s = 1.0, 1.5 and 2.0,
 * and 400, 396 and 390 divided by s²; the uncut sample 3, 3 and 7 frame px
 * [measured for issue #216, a scratch run, not tracked]. At s = 1 the bar is
 * the reference's frame count.
 */
export const SEAM_PX_BAR = 50;
export const SEAM_PX_LEVEL = 40;
/** Seam: the second, reported-only level. */
export const SEAM_PX_LEVEL_HIGH = 80;
/** Loop: frame 0 vs the frame at t = duration, largest |d|, exactly this. */
export const LOOP_MAX_BAR = 0;

/** The idle render the reference makes, and the one issue #1's loop is encoded from. Defined beside the blink it has to see (`src/motion.ts`). */
export { IDLE_FPS };
export const IDLE_MAX_PX = 640;
/** The throwaway setup-pose animation: one key at 0 and one at this time, rendered at this rate. */
const STILL_DURATION = 0.1;
const STILL_FPS = 10;

/** The caller's RGBA seam bar and maximum number of warm-up loops. */
export type LoopSeamRequest = { channelDelta: number; pixelsAbove: number; cap: number };
export const COMPOSE_PREVIEW_LOOP_SEAM_DETAIL = 'found=preview, required=default or no-extremes. The check.json loop_seam record binds the first and wrap PNG paths and hashes under check/idle_frames/, which preview removes.';
const LOOP_SEAM_SPEC = 'rigc-loop-seam/1';
export const LOOP_SEAM_BAR_UNMET = 'LOOP_SEAM_BAR_UNMET';
const LOOP_SEAM_FILE = 'loop-seam.json';
const LOOP_WRAP_FILE = 'loop-wrap.png';

interface LoopSeamPixels {
  differingPixels: number;
  maxChannelDelta: number;
  pixelsAbove: number;
}

interface LoopSeamEndpoint {
  time: number;
  path: string;
  sha256: string;
}

/** Core's met report for the shipped idle take, preserved as read. */
export interface LoopSeamReport extends LoopSeamPixels {
  spec: typeof LOOP_SEAM_SPEC;
  animation: 'idle';
  period: number;
  fps: number;
  viewport: Viewport;
  status: 'met';
  warmup: number;
  bar: Pick<LoopSeamRequest, 'channelDelta' | 'pixelsAbove'>;
  cap: number;
  first: LoopSeamEndpoint & { time: 0 };
  wrap: LoopSeamEndpoint & { encoding: 'png' };
  series: Array<LoopSeamPixels & { warmup: number }>;
}

/**
 * The judgement lines' bars (issue #11). Each is derived from the two public
 * examples by one stated rule, and AUTHORING §7 quotes what each example
 * measures beside it: a floor is half the weaker example's figure, a ceiling
 * twice the worse one's, so the weaker example clears every bar by a factor of
 * two; a bar the model itself fixes (a still part does not move, a lag is
 * above 0, a hole is 0 pixels) is that value, not a margin. The still regions'
 * bar is the model's too — nothing moves — read up to the arithmetic's own
 * rounding (`stillTolerance` in `src/instruments.ts`, issue #123).
 */
export const BREATH_TORSO_MEAN_FLOOR = 3.809;
export const BREATH_FEET_MAX_CEILING = 0;
export const BLINK_HOLE_BAR = 0;
/** The reported colour-patch level: the seam's own "differs by more than 40". */
export const BLINK_PATCH_LEVEL = SEAM_PX_LEVEL;
/** The smallest lag the reading resolves, in cycles: phases are written to three places. */
export const CHAIN_LAG_MIN_STEP = 0.001;
export const TIP_RATIO_FLOOR = 1.4725;
/** Issue #994 sets half a rig pixel as the floor on the larger half travel. */
export const TIP_TRAVEL_FLOOR = 0.5;
/**
 * Issue #245: the bar a part the scene declares `rests` is held to — its tip
 * half travels no further than its root half, tip / root <= 1, read at the
 * line's precision (three places), and with a root that does not move, a tip
 * that does not either. The declaration's own relation fixes it ("the tip's
 * motion no greater than the root's"), a value the model fixes and not a
 * margin: no example declares `rests`, so the floor-and-ceiling rule above
 * has no figure to halve or double.
 */
export const TIP_REST_RATIO_CEILING = 1;
/**
 * `TEXTURE_STRETCH`'s ceiling on max(ratio, 1/ratio) (issue #31): the worse
 * example's figure (demo, 1.388) squared. The ceiling rule is "twice the worse
 * one's", and it is applied to the quantity whose zero means "nothing
 * happened", as it is for heat: for an edge ratio that is |ln r|, so twice
 * |ln 1.388| is ln(1.388²). Doubling the ratio itself (2.776) was rejected —
 * its zero is not at 1, and it would pass an edge drawn at 2.7 times its rest
 * length, the mutant the line exists to catch included.
 */
export const TEXTURE_STRETCH_CEILING = 1.926544;

/** The first rig-c whose `render` writes `geometry.json` (`--geometry`, rig-c 1.4.0's changelog). */
export const RIGC_GEOMETRY_VERSION = '1.4.0';
/** The geometry export's file name inside a frame set directory, and the format tag it carries. */
export const GEOMETRY_FILE = 'geometry.json';
export const GEOMETRY_SPEC = 'rigc-geometry/1';

/** Issue #2's yardstick, measured on the Spine example export `spineboy.png` (alpha > 0). */
export const SPINEBOY_YARDSTICK = '1024x256, 40 region(s), 45.8% opaque (alpha > 0)';

/**
 * What a packed page's edges may be: rig-c's `build --pack --page-edges`,
 * handed to it verbatim (the flag is in rig-c's CLI since 1.4.0, the
 * floor `check` already requires; 1.5.0 made `free` search every width).
 * `pot` is a power of two on both edges; `free` is the least-area page the
 * placement needs, at the cost rigc's help states: region attachments sample
 * within 1 LSB of the loose build rather than exactly.
 *
 * `free` is the default here although rigc's own default is `pot`: the packed
 * page is this package's final artifact, and on the two public examples `free`
 * takes the page from 1024x2048 to 967x1338 (covered 56.3 % -> 91.2 %) and
 * from 512x2048 to 479x1166 (49.7 % -> 93.4 %), rigc 1.5.1, 2.0.3, 2.1.3 and 2.10.1 (`rect`) alike. The cost was
 * measured on the same two builds. Each of the 49 idle frames differs from the
 * `pot` build's, by at most 1 level in any channel (demo 2,373 px, sample 651
 * px over all 49). On sample that moves STILL_REGIONS_DARK's reported
 * screen-space face mean from 11.475 to 11.472; no bar or status moves. The
 * atlas rigc writes says `filter: Linear, Linear` and has no `repeat` line, so
 * a consumer that mipmaps or repeats the page itself is the one that wants
 * `pot`. AUTHORING §5, *Page edges*, holds the tables.
 */
export const PAGE_EDGES = ['pot', 'free'] as const;
export type PageEdges = (typeof PAGE_EDGES)[number];
export const DEFAULT_PAGE_EDGES: PageEdges = 'free';

/**
 * What two packed rectangles may share: rig-c's `build --pack
 * --pack-shape`, handed to it verbatim (in rig-c's CLI since 2.1.0; this
 * package's range starts at 2.15.0). `rect` keeps every region's cell apart;
 * `polygon` packs a region that only meshes draw by its emitted hull, so a
 * neighbour may sit inside its rectangle where the hull is not, with the
 * padding kept between footprints — a region attachment stays its rectangle
 * (rigc's help).
 *
 * `polygon` is the default here although rigc's own default is `rect`, for the
 * reason {@link DEFAULT_PAGE_EDGES} is `free`: the packed page is this
 * package's final artifact, rigc gates the footprints on the pages on disk
 * (`A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP`), and the cost is the class already
 * accepted for `free`. Measured with rig-c 2.1.3, and again with 2.10.1,
 * whose pages, atlases and idle frames are byte-identical to it (the full entry,
 * spine-core 4.3.13 beside it), `rig-parts build` on the two public examples
 * under `--page-edges free`: `polygon` takes demo's page from 967x1338 (91.2 %
 * covered) to 922x1348 (95.0 %), 3.9 % less area, and sample's from 479x1166
 * (93.4 %) to 477x1151 (95.0 %), 1.7 % less. Each of the 49 idle frames at 12
 * fps differs from the `rect` build's by at most 1 level in any channel (demo
 * 2,594 px, sample 740 px over all 49), and no figure in `check.json` but
 * `pack_mode` moves. Under `--page-edges pot` both shapes give the same page
 * size and the same frames. AUTHORING §5, *Pack shape*, holds the tables.
 * `--pack-shape rect` writes the page and atlas rigc 2.0.3 wrote for 0.7.0
 * (measured byte for byte on both examples; selftest `CK53` holds rect to
 * rigc's own rect page).
 */
export const PACK_SHAPES = ['rect', 'polygon'] as const;
export type PackShape = (typeof PACK_SHAPES)[number];
export const DEFAULT_PACK_SHAPE: PackShape = 'polygon';

/** The refusal of a `--page-size` that is not a positive integer (issue #1273). */
export const PACK_PAGE_SIZE = 'PACK_PAGE_SIZE';

/** Parse `--page-size <px>`: a positive integer, handed to rigc verbatim; anything else is refused under {@link PACK_PAGE_SIZE}. */
export function parsePageSize(value: string | number | undefined): number | undefined {
  if (value === undefined) return undefined;
  const shown = typeof value === 'string' ? JSON.stringify(value) : String(value);
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value >= 1) return value;
    throw new PartsError([{ code: PACK_PAGE_SIZE, object: '--page-size', detail: `${shown} found; a positive integer is required` }]);
  }
  const n = Number(value);
  if (/^[1-9][0-9]*$/.test(value) && Number.isSafeInteger(n) && n >= 1) return n;
  throw new PartsError([{ code: PACK_PAGE_SIZE, object: '--page-size', detail: `${shown} found; a positive integer is required` }]);
}

/** How a packed build packs: its `--page-edges`, its `--pack-shape`, and its optional `--page-size`, each handed to rigc verbatim. */
export interface PackMode {
  pageEdges: PageEdges;
  packShape: PackShape;
  pageSize?: number;
}

/** Both defaults, {@link DEFAULT_PAGE_EDGES} and {@link DEFAULT_PACK_SHAPE}. */
export const DEFAULT_PACK_MODE: PackMode = { pageEdges: DEFAULT_PAGE_EDGES, packShape: DEFAULT_PACK_SHAPE };

/**
 * The profile every rigc build this package runs is gated under. rig-c 2.50.0
 * renamed `spine-html` to `rig-play` and runs the same rules under it; the old
 * name was removed in rig-c 3.0.0 (selftest `CK20` holds every stage's build to
 * the new name and verifies the old one is refused).
 */
export const GATE_PROFILE = 'rig-play';

/** The packed build's rigc arguments after `--out <dir>`, as every stage that packs passes them. */
export function packedBuildArgs(mode: PackMode): string[] {
  const pageSize = parsePageSize(mode.pageSize);
  return [
    '--profile',
    GATE_PROFILE,
    '--pack',
    '--page-edges',
    mode.pageEdges,
    '--pack-shape',
    mode.packShape,
    ...(pageSize === undefined ? [] : ['--page-size', String(pageSize)]),
  ];
}

/** The packed build as a label: the rigc command line that was run, after `rigc`. */
export function packedBuildLabel(mode: PackMode): string {
  return `build ${packedBuildArgs(mode).join(' ')}`;
}

// ---------------------------------------------------------------------------
// the rigc process, injected
// ---------------------------------------------------------------------------

export interface RigcCall {
  /** Exit status; a process that did not start is reported by the runner as a non-zero status with the reason in `out`. */
  status: number;
  /** stdout then stderr. */
  out: string;
  /**
   * Which rigc ran the call, as {@link rigcIdentity} words it (`rigc <version> at <path>`), from a runner that knows
   * its binary ({@link rigcRunnerAt}): set on every call that exited non-zero and on every `--version` call, so a
   * refusal quoting the call names the binary and its version (issue #337). Absent from a runner that does not know.
   */
  ran?: string;
}

export type RigcRunner = (args: readonly string[]) => RigcCall;

/** The process primitive {@link rigcRunnerAt} is given: `src/` spawns nothing, so the caller's spawn is injected. */
export type RigcSpawn = (bin: string, args: readonly string[]) => RigcCall;

/**
 * A rigc binary as what it says it is: `rigc <version> at <path>`, the version being the first line `--version`
 * printed — the line `check` prints before it builds (`checkStage`). A `--version` run that exited non-zero or
 * printed nothing is said so, with the path, rather than read as a version.
 */
export function rigcIdentity(bin: string, version: RigcCall): string {
  const first = version.out.trim().split('\n')[0] ?? '';
  if (version.status === 0 && first !== '') return `rigc ${first} at ${bin}`;
  return `rigc (\`--version\` exited ${version.status}${first === '' ? ' and printed nothing' : `, printing ${JSON.stringify(first)}`}) at ${bin}`;
}

/** The clause a refusal quoting a rigc call ends with: which rigc ran it ({@link RigcCall.ran}), or nothing when the runner did not say. */
export function rigcRanClause(call: { ran?: string }): string {
  return call.ran === undefined ? '' : `; ${call.ran} ran it`;
}

/**
 * The runner every stage is given (issue #337): `bin` spawned through `spawn`, each call that exited non-zero, and
 * each `--version` call, carrying {@link RigcCall.ran}. The identity is read once per runner, off its first
 * `--version` call or, when a call fails before any, off one `--version` run then — so a green run spawns nothing
 * extra, and a failure names the binary and version that produced it rather than leaving the reader to guess
 * which rigc a path resolved to.
 */
export function rigcRunnerAt(bin: string, spawn: RigcSpawn): RigcRunner {
  let identity: string | null = null;
  return (args) => {
    const call = spawn(bin, args);
    const version = args.length === 1 && args[0] === '--version';
    if (version) {
      const own = rigcIdentity(bin, call);
      identity ??= own;
      return { ...call, ran: own };
    }
    if (call.status === 0) return call;
    identity ??= rigcIdentity(bin, spawn(bin, ['--version']));
    return { ...call, ran: identity };
  };
}

/** A line in which a rigc run that stopped says why: Bun's own `error: …`, rigc's `rigc <command>: …` refusals, a `usage: …` line. */
const CAUSE = /^(error: |rigc[\w -]*: |usage: )/;

/**
 * What a rigc run that exited non-zero said about why, for a refusal whose own
 * filter (FAIL lines, the assertion summary) matched nothing: every line that
 * names a cause, or, when none does, the last three non-empty lines. Measured
 * against rig-c 2.0.3: its `cli.ts` run by path without
 * `@esotericsoftware/spine-core` beside it dies at import with one
 * `error: Cannot find module '@esotericsoftware/spine-core' from …` line, and its
 * core entry refuses `validate` with one `rigc validate: …` line, neither of
 * which a gate filter reads. The last lines and not the first are the fallback
 * because `rigc build` prints its header and inputs before it can stop. Empty
 * only when the run printed nothing at all.
 */
export function causeLines(out: string): string[] {
  const lines = out.split('\n').map((l) => l.trim()).filter((l) => l !== '');
  const named = lines.filter((l) => CAUSE.test(l));
  return named.length > 0 ? named : lines.slice(-3);
}

/** The two entries rig-c's launcher (`bin/rigc.cjs`, rig-c 2.0.0 and later) runs. */
export const RIGC_ENTRIES = ['cli.ts', 'cli_core.ts'] as const;
export type RigcEntry = (typeof RIGC_ENTRIES)[number];

/** The first rig-c whose `--version` names the entry that ran (its launcher's stderr line; rig-c 2.0.0's changelog, issue #1061 there). */
export const RIGC_ENTRY_VERSION = '2.0.0';

/**
 * Which rigc entry gated the build, as `check.json` records it: `cli.ts`, the
 * spine-core round trip, with the runtime's version; `cli_core.ts`, rigc's own
 * validator over its model document, with no runtime (`spine_core` null).
 */
export interface RigcEntryRecord {
  entry: RigcEntry;
  spine_core: string | null;
}

/** The launcher's two `entry:` lines, whole, as rig-c 2.0.3's `bin/rigc.cjs` writes them. */
const ENTRY_FULL = /^entry: cli\.ts — @esotericsoftware\/spine-core (\S+) present$/;
const ENTRY_CORE = /^entry: cli_core\.ts — @esotericsoftware\/spine-core absent — /;

/**
 * The entry a `rigc --version` run names. A run with no `entry:` line is a
 * rigc older than {@link RIGC_ENTRY_VERSION}, or not rigc's launcher, and is
 * refused `CHECK_RIGC_ENTRY`; an `entry:` line in neither form above is refused
 * `CHECK_RIGC_ENTRY_READS`, naming the line — a third entry is not read as
 * either of the two.
 */
export function readRigcEntry(versionOut: string): RigcEntryRecord {
  const lines = versionOut.split('\n').map((l) => l.trim());
  const line = lines.find((l) => l.startsWith('entry:'));
  if (line === undefined) {
    refuseIfAny([
      {
        code: 'CHECK_RIGC_ENTRY',
        object: '`rigc --version`',
        detail: `printed ${JSON.stringify(versionOut.trim())} and no \`entry:\` line; rig-c ${RIGC_ENTRY_VERSION} or later is required — its launcher names the entry that ran, and check.json records which one gated the build (\`bun install\` puts this package's own rig-c at node_modules/.bin/rigc)`,
      },
    ]);
  }
  const at = line as string;
  const full = ENTRY_FULL.exec(at);
  if (full !== null) return { entry: 'cli.ts', spine_core: full[1] };
  if (ENTRY_CORE.test(at)) return { entry: 'cli_core.ts', spine_core: null };
  refuseIfAny([
    {
      code: 'CHECK_RIGC_ENTRY_READS',
      object: `rigc's entry line ${JSON.stringify(at)}`,
      detail: 'reads as neither "entry: cli.ts — @esotericsoftware/spine-core <version> present" nor "entry: cli_core.ts — @esotericsoftware/spine-core absent — …"; one of the two is required',
    },
  ]);
  throw new Error('unreachable');
}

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

// ---------------------------------------------------------------------------
// inputs
// ---------------------------------------------------------------------------

export interface StageBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What `--parts` is, said once for the refusals and the help. */
export const PARTS_HOME_SENTENCE = '--parts names the directory holding parts.json and parts/, not parts/ itself (after build, that is build\'s --out, whose rig is <out>/rig); without --parts it is --rig';

/**
 * What `check` does without `--parts` when the rig directory holds no
 * `parts.json` (issue #77), said once for the help and the SKIP lines.
 */
export const NO_PARTS_SENTENCE = 'without --parts, a rig directory holding no parts.json is measured without one: the seam and every line that reads parts.json say SKIP, by name — unless the directory above --rig holds parts.json (build\'s layout), which is refused naming it';

/**
 * What the painting `--source` names is compared with (issue #77), for the
 * refusals and the help: assemble's own resample of it onto the rig canvas.
 */
export const SOURCE_SENTENCE = '--source names the painting the rig was made from: the stage size itself, or any size assemble takes to the stage (width and height each the painting\'s times one rig_scale, truncated — parts.json\'s scale_rig_per_source when parts.json is read), resampled onto the stage as assemble resamples it (lanczos3, alpha dropped)';

const PLACEMENT_BONE_NAME = 'placement';

/** The painting `--source` names, read and checked against the stage before anything is built. */
export interface SourceInput {
  path: string;
  painting: Raster;
}

/** Prefixed part exceptions forwarded from one character build's hash-bound `check/check.json` (issue #1679). */
export interface ComposedCharacterForwardedExceptions {
  build: string;
  not_swinging: string[];
  rises: string[];
  rests: string[];
  not_planted: string[];
}

/** One character's manifest bound to a composed rig for `check`. */
export interface ComposedCharacterInput {
  id: string;
  partsHome: string;
  offset: [number, number];
  scale: number;
  source?: string;
  forwardedExceptions?: ComposedCharacterForwardedExceptions;
}

export interface ResolvedComposedCharacter {
  id: string;
  partsHome: string;
  partsPath: string;
  partsDir: string;
  parts: PartsFile;
  offset: [number, number];
  scale: number;
  source: SourceInput | null;
  forwardedExceptions?: ComposedCharacterForwardedExceptions;
}

export interface CheckInputs {
  rigDir: string;
  rigPath: string;
  motionPath: string;
  partsPath: string;
  partsDir: string;
  rig: Record<string, unknown>;
  motion: Record<string, unknown>;
  /** Null when the rig directory holds no `parts.json` and no `--parts` was named (issue #77); {@link noParts} says why. */
  parts: PartsFile | null;
  /** Why `parts` is null, as the SKIP lines say it; null when `parts.json` or `composedCharacters` was read. */
  noParts: string | null;
  stage: StageBox;
  rootBone: string;
  /** Null when `motion.json` declares no `idle` animation (issue #77); {@link noIdle} says why. */
  idleDuration: number | null;
  /** Why `idleDuration` is null, as the SKIP lines say it; null when there is an idle. */
  noIdle: string | null;
  /** The painting `--source` named, or null without `--source`. */
  source: SourceInput | null;
  /** Character manifests bound against a composed rig (issue #1679). */
  composedCharacters?: ResolvedComposedCharacter[];
}

/** The inputs every line that reads both the parts and the idle takes: both present. */
export type FullInputs = CheckInputs & { parts: PartsFile; idleDuration: number };

/**
 * Whether a painting `w`x`h` can be the one assemble made a `W`x`H` rig canvas
 * from: assemble's `checkGeometry` makes the canvas `trunc(w * S)` x
 * `trunc(h * S)` for `rig_scale` S, so with S known (parts.json's
 * `scale_rig_per_source`) both must come out; with S unknown some S must
 * satisfy both, which is `W h < (H + 1) w` and `H w < (W + 1) h` in integers.
 * The same size is S = 1. Null when it can; otherwise the refusal's detail.
 */
export function sourceSizeProblem(w: number, h: number, stage: StageBox, scale: number | null): string | null {
  const { width: W, height: H } = stage;
  const whole = (v: number): boolean => Number.isInteger(v) && v > 0;
  if (!whole(W) || !whole(H)) return `the stage (rig.json's "skeleton") is ${W}x${H}; whole positive pixel counts are required to compare it with a painting pixel for pixel`;
  if (scale !== null) {
    if (Math.trunc(w * scale) === W && Math.trunc(h * scale) === H) return null;
    return `is ${w}x${h}, which parts.json's scale_rig_per_source ${scale} takes to ${Math.trunc(w * scale)}x${Math.trunc(h * scale)}; the stage is ${W}x${H}, so the painting assemble was given is required`;
  }
  if (W * h < (H + 1) * w && H * w < (W + 1) * h) return null;
  return `is ${w}x${h}; no single rig_scale takes it to the ${W}x${H} stage (assemble truncates width and height times the same scale), so the painting is not this rig's — ${SOURCE_SENTENCE}`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function readJson(path: string, problems: Problem[]): Record<string, unknown> | null {
  if (!existsSync(path)) {
    problems.push({ code: 'CHECK_INPUT_PRESENT', object: path, detail: 'no such file; the rig directory holds rig.json, motion.json, parts.json and parts/' });
    return null;
  }
  try {
    const v: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (isRecord(v)) return v;
    problems.push({ code: 'CHECK_INPUT_IS_JSON', object: path, detail: `holds ${JSON.stringify(v)?.slice(0, 40)}; an object is required` });
  } catch (err) {
    problems.push({ code: 'CHECK_INPUT_IS_JSON', object: path, detail: `does not parse as JSON: ${(err as Error).message}` });
  }
  return null;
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

function resolveStandaloneComposedCharacter(
  rigDir: string,
  home: string,
  slots: ReadonlySet<string>,
  stage: StageBox | null,
  parts: PartsFile,
  problems: Problem[],
): { id: string; offset: [number, number]; scale: number } | null {
  if (parts.parts.length === 0 || parts.parts.every(p => slots.has(p.name))) return null;
  const sceneReportPath = join(dirname(rigDir), 'scene.json');
  if (existsSync(sceneReportPath) && statSync(sceneReportPath).isFile()) {
    try {
      const raw: unknown = JSON.parse(readFileSync(sceneReportPath, 'utf8'));
      if (isRecord(raw) && (raw.spec === 'spine-parts-scene-report/1' || raw.spec === 'spine-parts-scene-report/2') && Array.isArray(raw.characters)) {
        const rows = raw.characters.filter(isRecord).filter(row =>
          typeof row.id === 'string' && Array.isArray(row.offset) && row.offset.length === 2 &&
          typeof row.offset[0] === 'number' && typeof row.offset[1] === 'number' &&
          Array.isArray(row.rig_size) && row.rig_size[0] === parts.rig_size[0] && row.rig_size[1] === parts.rig_size[1] &&
          parts.parts.every(p => slots.has(`${String(row.id)}:${p.name}`)));
        let matched = rows;
        if (matched.length > 1) {
          const sceneDir = typeof raw.scene === 'string' ? dirname(resolve(process.cwd(), raw.scene)) : dirname(rigDir);
          const byBuild = matched.filter(row => typeof row.build === 'string' &&
            (resolve(sceneDir, row.build) === home || resolve(dirname(rigDir), row.build) === home));
          if (byBuild.length === 1) matched = byBuild;
        }
        if (matched.length === 1) {
          const hit = matched[0];
          return {
            id: String(hit.id),
            offset: [Number((hit.offset as unknown[])[0]), Number((hit.offset as unknown[])[1])],
            scale: typeof hit.scale === 'number' && Number.isFinite(hit.scale) && hit.scale > 0 ? hit.scale : 1,
          };
        }
        if (matched.length > 1) {
          problems.push({
            code: 'CHECK_PART_SLOT_PRESENT',
            object: home,
            detail: `matches ${matched.length} characters in ${sceneReportPath} (${matched.map(r => `"${String(r.id)}"`).join(', ')}); give the character's own build directory so its id, offset and scale resolve uniquely`,
          });
          return null;
        }
      }
    } catch { /* Fall through to slot-prefix check below. */ }
  }
  const suffix = `:${parts.parts[0].name}`;
  const prefixes = [...slots].filter((s): s is string => typeof s === 'string' && s.endsWith(suffix))
    .map(s => s.slice(0, -suffix.length))
    .filter(id => id.length > 0 && parts.parts.every(p => slots.has(`${id}:${p.name}`)));
  if (prefixes.length === 1 && stage !== null && stage.width === parts.rig_size[0] && stage.height === parts.rig_size[1]) {
    return { id: prefixes[0], offset: [0, 0], scale: 1 };
  }
  return null;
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

// ---------------------------------------------------------------------------
// gate lines
// ---------------------------------------------------------------------------

/**
 * The `here:` line rig-c's core entry (`cli_core.ts`, 2.0.0 and later)
 * prints after its assertion summary, saying which rules ran and that the
 * spine-core round trip did not; `cli.ts` prints none.
 */
const HERE_LINE = /^\.\.\s+here: /;

/**
 * `check_rig.py`'s filter for the build: summary, stats and pack lines, and
 * anything that failed — and, under rigc's core entry, its `here:` line, so the
 * gate file says which validator ran.
 */
export function buildGateLines(out: string): string[] {
  return out
    .split('\n')
    .filter((l) => (l.trim().startsWith('..') && (l.includes(' assertions: ') || l.includes('pages=') || l.includes('pack:') || HERE_LINE.test(l.trim()))) || l.includes('FAIL') || l.includes('compile error'))
    .map(coreCompileGuideLine);
}

/**
 * The rules a rigc run measured — every `PASS` and `FAIL` line's rule name, in
 * the order printed, each once. A SKIP, a PROF line and a summary are not
 * measurements. The selftest's `CH09` compares a build's set with
 * `rigc validate --profile spine`'s on the same build.
 */
export function measuredRules(out: string): string[] {
  const seen: string[] = [];
  for (const m of out.matchAll(/^ {2}(?:PASS|FAIL) {2}([A-Z][A-Z0-9_]*)/gm)) if (!seen.includes(m[1])) seen.push(m[1]);
  return seen;
}

const SUMMARY = /\((\d+) passed, (\d+) failed\)/;

/**
 * Green = rigc exited 0, at least one summary line, and every summary line says
 * `0 failed`. Read with a pattern: the reference's substring test `"0 failed"`
 * is also true of `"10 failed"`, and its `all()` over no summary line is true.
 */
export function gateGreen(status: number, lines: readonly string[]): boolean {
  const summaries = lines.filter((l) => l.includes(' assertions: '));
  return status === 0 && summaries.length > 0 && summaries.every((l) => SUMMARY.exec(l)?.[2] === '0');
}

export interface PackLine {
  line: string;
  page: string;
  width: number;
  height: number;
  regions: number;
  coveredPct: number;
  padding: number;
  /** `free` when the line carries `, page edges free` after the padding, `pot` when it does not — rig-c prints the clause exactly when it packed under `--page-edges free` (its `src/cli/shared.ts`, the pack line). */
  pageEdges: PageEdges;
  /**
   * The line's last clause, `, shape rect` or `, shape polygon`: rig-c
   * 2.1 names the `--pack-shape` it packed under on every pack line, its
   * default included. A line with no shape clause is the 1.5.1–2.0.3 form,
   * from a rigc that had no other shape, and reads as `rect`.
   */
  packShape: PackShape;
}

/** rigc's pack line, whole: the line is this and nothing else, or it is refused. */
const PACK = /^pack: (\S+) (\d+)x(\d+), (\d+) region\(s\), (\d+(?:\.\d+)?)% covered, padding (\d+)(, page edges free)?(?:, shape (rect|polygon))?$/;

/** A pack line that names its shape: the rig-c 2.1 form. */
const PACK_SHAPE_CLAUSE = /, shape (?:rect|polygon)$/;

/**
 * Every pack line among the gate lines — a line that reads `pack:` once its
 * `..` gutter is taken off. Two forms are read, each by name: rig-c
 * 2.1's, which ends `, shape rect` or `, shape polygon`, and the 1.5.1–2.0.3
 * form, which has no shape clause and reads as `rect`; in both,
 * `, page edges free` sits between the padding and the shape or is absent. Any
 * other line (an unknown shape, an unknown suffix, a missing field, the clauses
 * out of order) is refused, `CHECK_PACK_LINE_READS`, naming the line and the
 * form required: a line half-read would lose the field that changed.
 */
export function parsePackLines(lines: readonly string[]): PackLine[] {
  const out: PackLine[] = [];
  const problems: Problem[] = [];
  for (const l of lines) {
    const text = l.trim().replace(/^\.\.\s+/, '');
    if (!text.startsWith('pack:')) continue;
    const m = PACK.exec(text);
    if (m === null) {
      problems.push({
        code: 'CHECK_PACK_LINE_READS',
        object: `rigc's pack line ${JSON.stringify(text)}`,
        detail: 'does not read as "pack: <page> <W>x<H>, <N> region(s), <P>% covered, padding <D>", then ", page edges free" or nothing, then ", shape rect", ", shape polygon" or nothing; that form is required',
      });
      continue;
    }
    out.push({
      line: text,
      page: m[1],
      width: Number(m[2]),
      height: Number(m[3]),
      regions: Number(m[4]),
      coveredPct: Number(m[5]),
      padding: Number(m[6]),
      pageEdges: m[7] === undefined ? 'pot' : 'free',
      packShape: m[8] === 'polygon' ? 'polygon' : 'rect',
    });
  }
  refuseIfAny(problems);
  return out;
}

function powerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

/**
 * Where a pack line disagrees with the pack mode the build was given. The
 * line's own page-edges clause must say the `--page-edges` passed, and a `pot`
 * page must be a power of two on both edges, as rigc's help defines it,
 * `CHECK_PACK_PAGE_EDGES`. By the same rule the line's shape must be the
 * `--pack-shape` passed, `CHECK_PACK_SHAPE` — a line with no shape clause
 * reads as `rect`, so under `polygon` it disagrees. That is the case that
 * matters: rigc 2.0.3 takes `--pack-shape` without a word, packs by
 * rectangles and prints the form with no shape clause (measured), so a rigc
 * older than 2.1.0 first on `PATH` is refused here rather than shipping a
 * rect page as a polygon one. One problem per disagreement; empty is
 * agreement.
 */
export function packEdgeProblems(pack: readonly PackLine[], mode: PackMode): Problem[] {
  const edges = mode.pageEdges;
  const problems: Problem[] = [];
  for (const p of pack) {
    const object = `packed page ${p.page}`;
    if (p.pageEdges !== edges) {
      problems.push({
        code: 'CHECK_PACK_PAGE_EDGES',
        object,
        detail: `rigc's pack line says page edges ${p.pageEdges} (${p.pageEdges === 'free' ? 'it carries ", page edges free"' : 'no ", page edges free" clause'}); the build was run with --page-edges ${edges}, so page edges ${edges} is required`,
      });
    } else if (edges === 'pot' && !(powerOfTwo(p.width) && powerOfTwo(p.height))) {
      problems.push({ code: 'CHECK_PACK_PAGE_EDGES', object, detail: `is ${p.width}x${p.height}; the build was run with --page-edges pot, so a power of two on both edges is required` });
    }
    if (p.packShape !== mode.packShape) {
      problems.push({
        code: 'CHECK_PACK_SHAPE',
        object,
        detail: `rigc's pack line says shape ${p.packShape} (${PACK_SHAPE_CLAUSE.test(p.line) ? `it ends ", shape ${p.packShape}"` : 'no ", shape" clause: the 1.5.1-2.0.3 form, read as rect'}); the build was run with --pack-shape ${mode.packShape}, so shape ${mode.packShape} is required`,
      });
    }
  }
  return problems;
}

/** Share of a page's pixels with alpha above 0 — the measure issue #2's spineboy figure is in. rigc's "covered" is region rectangles, not pixels. */
export function opaqueShare(r: Raster): number {
  let n = 0;
  for (let i = 3; i < r.data.length; i += 4) if (r.data[i] > 0) n++;
  return n / (r.width * r.height);
}

// ---------------------------------------------------------------------------
// rigc's frames
// ---------------------------------------------------------------------------

export interface Viewport {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  pixelWidth: number;
  pixelHeight: number;
}

export interface FrameSet {
  /** The directory holding the frames. */
  dir: string;
  animation: string | null;
  fps: number;
  sampled: number;
  written: number;
  stride: number;
  /** The last sampled frame's time, as rigc records it. */
  duration: number;
  background: [number, number, number, number];
  viewport: Viewport;
  /** `f<index>.png`, in index order. */
  frames: Array<{ name: string; index: number; image: Raster }>;
}

function sidecarProblem(object: string, detail: string): never {
  refuseIfAny([{ code: 'FRAMES_SIDECAR', object, detail }]);
  throw new Error('unreachable');
}

/** Read and validate a complete retained sibling scope without touching outputs. */
function retainedCheckRenderPlan(source: string) {
  const index = join(source, 'frames.json');
  const bytes = readFileSync(index, 'utf8');
  const raw: unknown = JSON.parse(bytes);
  if (!isRecord(raw) || !Array.isArray(raw.sets)) return sidecarProblem(index, 'requires a frames.json sets array to retain a render');
  // Issue #1367: rig-c's render names each frame-set folder (rig-c/core#1744)
  // and records it under sets[].dir. That value is copied as it is, never
  // rebuilt from the animation's name; it is joined under the output only once
  // it is one safe path segment, and two that one case-insensitive
  // filesystem would make one folder are refused before anything is copied.
  const problems: Problem[] = [];
  const folded = new Map<string, { at: number; dir: string }>();
  const dirs = raw.sets.map((set: unknown, i: number): string => {
    const which = `${index} sets[${i}]` + (isRecord(set) && typeof set.animation === 'string' ? ` (animation ${JSON.stringify(set.animation)})` : '');
    if (!isRecord(set)) {
      problems.push({ code: 'FRAMES_SIDECAR', object: which, detail: 'is not an object; a set record with a "dir" is required to retain a render' });
      return '';
    }
    const why = unsafeSegmentReason(set.dir);
    if (why !== null) {
      problems.push({ code: 'FRAMES_SIDECAR', object: which, detail: `"dir" ${set.dir === undefined ? '' : JSON.stringify(set.dir) + ' '}${why}; one path segment of [A-Za-z0-9_@+.~-], not ending in ".", not a Windows device name and at most 255 characters is required to retain a render, as rigc render records it from rig-c/core#1744 on — Parts copies "dir" as it is and maps nothing` });
      return '';
    }
    const dir = set.dir as string;
    const previous = folded.get(dir.toLowerCase());
    if (previous !== undefined) {
      problems.push({ code: 'FRAMES_SIDECAR', object: which, detail: `"dir" ${JSON.stringify(dir)} and sets[${previous.at}] "dir" ${JSON.stringify(previous.dir)} are one folder ${JSON.stringify(dir.toLowerCase())} on a case-insensitive filesystem; distinct case-folded set directories are required to retain a render` });
    } else folded.set(dir.toLowerCase(), { at: i, dir });
    return dir;
  });
  refuseIfAny(problems);
  return { bytes, dirs };
}

/** Copy a retained render: each set's folder and `frames.json` as rigc wrote them (issue #1367). */
export function retainCheckRender(source: string, target: string): void {
  const { bytes, dirs } = retainedCheckRenderPlan(source);
  mkdirSync(target, { recursive: true });
  // Root sidecars and set-local filenames are fixed renderer protocol names.
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    if (entry.isFile() && entry.name !== 'frames.json') copyFileSync(join(source, entry.name), join(target, entry.name));
  }
  for (const dir of dirs) cpSync(join(source, dir), join(target, dir), { recursive: true });
  writeFileSync(join(target, 'frames.json'), bytes);
}

/**
 * A frame set as `rigc render` wrote it: either the `--out` directory
 * (`frames.json` plus one set directory) or a set directory whose parent holds
 * `frames.json`. Every figure is read off the sidecar; none is assumed.
 */
export function readFrameSet(path: string): FrameSet {
  const dir = resolve(path);
  let sidecarPath: string;
  let setName: string | null;
  if (existsSync(join(dir, 'frames.json'))) {
    sidecarPath = join(dir, 'frames.json');
    setName = null;
  } else if (existsSync(join(dirname(dir), 'frames.json'))) {
    sidecarPath = join(dirname(dir), 'frames.json');
    setName = basename(dir);
  } else {
    return sidecarProblem(dir, `neither ${join(dir, 'frames.json')} nor ${join(dirname(dir), 'frames.json')} exists; the fps and the frame count are read from the frames.json \`rigc render\` writes`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(sidecarPath, 'utf8'));
  } catch (err) {
    return sidecarProblem(sidecarPath, `does not parse as JSON: ${(err as Error).message}`);
  }
  if (!isRecord(raw) || !Array.isArray(raw.sets) || !isRecord(raw.viewport) || !Array.isArray(raw.background)) {
    return sidecarProblem(sidecarPath, 'lacks "sets", "viewport" or "background"; a rigc-frames/1 sidecar carries all three');
  }
  const sets = raw.sets.filter(isRecord);
  let set: Record<string, unknown> | undefined;
  if (setName === null) {
    if (sets.length !== 1) return sidecarProblem(sidecarPath, `holds ${sets.length} set(s) [${sets.map((s) => String(s.dir)).join(', ')}]; name one set directory when there is not exactly one`);
    set = sets[0];
  } else {
    set = sets.find((s) => s.dir === setName);
    if (set === undefined) return sidecarProblem(sidecarPath, `has no set "${setName}"; it has [${sets.map((s) => String(s.dir)).join(', ')}]`);
  }
  const num = (o: Record<string, unknown>, k: string, at: string): number => {
    const v = o[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) return sidecarProblem(sidecarPath, `${at} field "${k}" is ${JSON.stringify(v)}; a number is required`);
    return v;
  };
  const vpRaw = raw.viewport;
  const viewport: Viewport = {
    x: num(vpRaw, 'x', 'viewport'),
    y: num(vpRaw, 'y', 'viewport'),
    width: num(vpRaw, 'width', 'viewport'),
    height: num(vpRaw, 'height', 'viewport'),
    scale: num(vpRaw, 'scale', 'viewport'),
    pixelWidth: num(vpRaw, 'pixelWidth', 'viewport'),
    pixelHeight: num(vpRaw, 'pixelHeight', 'viewport'),
  };
  const bg = raw.background;
  if (bg.length !== 4 || !bg.every((v) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 255)) {
    return sidecarProblem(sidecarPath, `"background" is ${JSON.stringify(bg)}; four 8-bit channels are required`);
  }
  const setDir = join(dirname(sidecarPath), String(set.dir));
  if (!existsSync(setDir)) return sidecarProblem(setDir, 'does not exist; frames.json names it');
  const frames = readdirSync(setDir)
    .map((name) => ({ name, m: /^f(\d+)\.png$/.exec(name) }))
    .filter((e) => e.m !== null)
    .map((e) => ({ name: e.name, index: Number((e.m as RegExpExecArray)[1]) }))
    .sort((a, b) => a.index - b.index)
    .map((e) => ({ ...e, image: readPng(join(setDir, e.name)) }));
  const written = num(set, 'written', `set "${String(set.dir)}"`);
  if (frames.length !== written) return sidecarProblem(setDir, `holds ${frames.length} f*.png frame(s); frames.json says ${written} were written`);
  return {
    dir: setDir,
    animation: typeof set.animation === 'string' ? set.animation : null,
    fps: num(set, 'fps', `set "${String(set.dir)}"`),
    sampled: num(set, 'sampled', `set "${String(set.dir)}"`),
    written,
    stride: num(set, 'stride', `set "${String(set.dir)}"`),
    duration: num(set, 'duration', `set "${String(set.dir)}"`),
    background: bg as [number, number, number, number],
    viewport,
    frames,
  };
}

function readLoopSeamSidecar(path: string): Record<string, unknown> {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    return sidecarProblem(path, `cannot read the JSON sidecar: ${(err as Error).message}`);
  }
  return isRecord(raw) ? raw : sidecarProblem(path, 'a JSON object is required');
}

/**
 * One 60 fps frame (`1 / 60` s): Core's `FRAME` in `a09.ts:18`, the maximum
 * undershoot `A09_ANIMATION_DURATION_MATCHES_SPEC` allows between a declared
 * duration and an animation's packed float32 last-key duration. Core exports it
 * on no named `@rig-c/core` entry; `CK1714` pins it via `rigc validate --cut`.
 */
export const CORE_A09_FRAME = 1 / 60;

/**
 * Binary32 grid spacing `2 ** (floor(log2(|t|)) - 23)` at `t`, matching Core's
 * `float32Step` in `timelines.ts:132-136`, the maximum overshoot `A09` allows
 * past a declared duration. Core exports it on no named `@rig-c/core` entry;
 * `CK1714` pins it via `rigc validate --cut`.
 */
export function float32Step(t: number): number {
  const magnitude = Math.abs(t);
  if (!Number.isFinite(magnitude) || magnitude === 0) return 0;
  return 2 ** (Math.floor(Math.log2(magnitude)) - 23);
}

/** Bind Core's report to the retained take before any bar can use it. */
function readLoopSeam(root: string, duration: number, request: LoopSeamRequest): { frames: FrameSet; report: LoopSeamReport } {
  const frameIndexPath = join(root, 'frames.json');
  const frameIndex = readLoopSeamSidecar(frameIndexPath);
  const set: unknown = Array.isArray(frameIndex.sets) && frameIndex.sets.length === 1 ? frameIndex.sets[0] : undefined;
  if (frameIndex.spec !== 'rigc-frames/1' || !isRecord(set) || typeof set.dir !== 'string' || unsafeSegmentReason(set.dir) !== null) {
    return sidecarProblem(frameIndexPath, 'the loop seam requires rigc-frames/1 with one set and a safe "dir" segment');
  }
  const frames = readFrameSet(root);
  const path = join(frames.dir, LOOP_SEAM_FILE);
  const report = readLoopSeamSidecar(path);
  const viewport = report.viewport;
  const period = report.period;
  if (report.spec !== LOOP_SEAM_SPEC || report.status !== 'met') {
    return sidecarProblem(path, `spec ${JSON.stringify(report.spec)}, status ${JSON.stringify(report.status)}; ${LOOP_SEAM_SPEC} with status "met" is required`);
  }
  const spacing = float32Step(duration);
  const expectedLastIndex =
    typeof period === 'number' && Number.isFinite(period) && period > 0 ? Math.round(period * IDLE_FPS) : -1;
  const lastIndex = frames.frames[frames.frames.length - 1]?.index;
  const expectedFramesDuration = expectedLastIndex * (1 / IDLE_FPS);
  if (
    report.animation !== 'idle' ||
    frames.animation !== 'idle' ||
    report.fps !== IDLE_FPS ||
    frames.fps !== IDLE_FPS ||
    typeof period !== 'number' ||
    !Number.isFinite(period) ||
    period <= 0 ||
    duration - period > CORE_A09_FRAME ||
    period - duration > spacing ||
    !Number.isSafeInteger(expectedLastIndex) ||
    frames.sampled !== expectedLastIndex + 1 ||
    lastIndex !== expectedLastIndex ||
    frames.duration !== expectedFramesDuration
  ) {
    return sidecarProblem(
      path,
      `report animation ${JSON.stringify(report.animation)}, fps ${JSON.stringify(report.fps)}, period ${JSON.stringify(period)}; ` +
        `frames.json animation ${JSON.stringify(frames.animation)}, fps ${frames.fps}, sampled ${frames.sampled} (last index ${JSON.stringify(lastIndex)}), duration ${frames.duration}s; ` +
        `both must name idle at ${IDLE_FPS} fps, keep period within [${duration - CORE_A09_FRAME}, ${duration + spacing}]s of declared ${duration}s, ` +
        `and match expected last frame ${expectedLastIndex} (${expectedLastIndex + 1} sampled, duration ${expectedFramesDuration}s)`,
    );
  }
  if (!isRecord(viewport) || (Object.keys(frames.viewport) as Array<keyof Viewport>).some(key => viewport[key] !== frames.viewport[key])) {
    return sidecarProblem(path, `viewport ${JSON.stringify(viewport)} must match frames.json viewport ${JSON.stringify(frames.viewport)}`);
  }
  const bar = report.bar;
  const { channelDelta, pixelsAbove, cap } = request;
  if (!isRecord(bar) || bar.channelDelta !== channelDelta || bar.pixelsAbove !== pixelsAbove || report.cap !== cap) {
    return sidecarProblem(path, `bar ${JSON.stringify(bar)}, cap ${JSON.stringify(report.cap)}; the requested bar is ${channelDelta},${pixelsAbove} with cap ${cap}`);
  }
  const whole = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max;
  const warmup = report.warmup;
  if (!whole(warmup, cap) || set.preroll !== (warmup === 0 ? undefined : warmup)) {
    return sidecarProblem(path, `warmup ${JSON.stringify(warmup)} must be within 0..${cap} and match frames.json preroll ${JSON.stringify(set.preroll)} (absent at zero)`);
  }
  const total = frames.viewport.pixelWidth * frames.viewport.pixelHeight;
  const pixelFigures = (row: unknown): row is Record<string, unknown> & LoopSeamPixels =>
    isRecord(row) && whole(row.differingPixels, total) && whole(row.maxChannelDelta, 255) &&
    whole(row.pixelsAbove, row.differingPixels) && (row.maxChannelDelta > 0) === (row.differingPixels > 0) &&
    (row.maxChannelDelta > channelDelta) === (row.pixelsAbove > 0);
  const series = report.series;
  if (!Array.isArray(series) || series.length !== warmup + 1 ||
      !series.every((row: unknown, index) => pixelFigures(row) && row.warmup === index && (row.pixelsAbove <= pixelsAbove) === (index === warmup))) {
    return sidecarProblem(path, `series must record each warm-up from 0 through ${warmup}, with the selected take the first to meet ${pixelsAbove} px over ${channelDelta}`);
  }
  const selected: unknown = series[warmup];
  if (!pixelFigures(report) || !pixelFigures(selected) || report.differingPixels !== selected.differingPixels ||
      report.maxChannelDelta !== selected.maxChannelDelta || report.pixelsAbove !== selected.pixelsAbove) {
    return sidecarProblem(path, `pixel figures must match the selected series entry at warm-up ${warmup}`);
  }
  if (frames.frames[0]?.name !== 'f0000.png') {
    return sidecarProblem(frameIndexPath, `the shipped idle starts at ${JSON.stringify(frames.frames[0]?.name)}; f0000.png is required`);
  }
  for (const [label, name, time] of [['first', 'f0000.png', 0], ['wrap', LOOP_WRAP_FILE, period]] as const) {
    const endpoint = report[label];
    const relativePath = `${set.dir}/${name}`;
    if (!isRecord(endpoint) || endpoint.path !== relativePath || endpoint.time !== time || (label === 'wrap' && endpoint.encoding !== 'png')) {
      return sidecarProblem(path, `${label} endpoint ${JSON.stringify(endpoint)} must name ${relativePath} at t = ${time}s${label === 'wrap' ? ' with png encoding' : ''}`);
    }
    let bytes: Buffer;
    try {
      bytes = readFileSync(join(frames.dir, name));
    } catch (err) {
      return sidecarProblem(path, `cannot read the ${label} endpoint ${relativePath}: ${(err as Error).message}`);
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (endpoint.sha256 !== sha256) {
      return sidecarProblem(path, `${label} endpoint ${relativePath} has SHA-256 ${sha256}; the report names ${JSON.stringify(endpoint.sha256)}`);
    }
  }
  return { frames, report: report as unknown as LoopSeamReport };
}

// ---------------------------------------------------------------------------
// the keyed loop: physics left out (issue #183)
// ---------------------------------------------------------------------------

/** A physics constraint the loop's frames leave out, as the `loop:` physics line names it. */
export interface LoopPhysics {
  name: string;
  bone: string;
  /** Where it was declared: rig.json's `constraints`, or motion.json's `physics` table. */
  in: 'rig.json' | 'motion.json';
}

/**
 * A throwaway copy of `rig` whose accompanying `motion` replaces `animations`
 * with a synthetic set (`still`, `blink_shut`, `stress ...`, `sweep ...`) omits
 * any `slider` constraint whose target animation is not in that set and the
 * tuples that refer to those removed sliders.
 */
function withoutSliders(rig: Record<string, unknown>, animations: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(rig.constraints)) return rig;
  const removed = new Set<string>();
  const kept = rig.constraints.filter((c) => {
    if (!isRecord(c) || c.type !== 'slider' || typeof c.animation !== 'string' || c.animation in animations) return true;
    if (typeof c.name === 'string') removed.add(c.name);
    return false;
  });
  if (kept.length === rig.constraints.length) return rig;
  const out: Record<string, unknown> = { ...rig };
  if (kept.length > 0) out.constraints = kept;
  else delete out.constraints;
  if (isRecord(rig.invariants) && Array.isArray(rig.invariants.deformSliderCombinations)) {
    const { deformSliderCombinations, ...invariants } = rig.invariants;
    const retained = deformSliderCombinations.filter(tuple => !isRecord(tuple) || !Array.isArray(tuple.inputs) ||
      !tuple.inputs.some(input => isRecord(input) && typeof input.slider === 'string' && removed.has(input.slider)));
    if (retained.length > 0) out.invariants = { ...invariants, deformSliderCombinations: retained };
    else if (Object.keys(invariants).length > 0) out.invariants = invariants;
    else delete out.invariants;
  }
  return out;
}

/**
 * The rig spec and motion spec with every physics constraint left out, and
 * the constraints it left out; null when there is none, so a rig without one
 * is measured from the very build and render it always was.
 *
 * rig-c's render resets physics at frame 0 and steps it by 1/fps (its
 * `spinePoser`), so a constraint still moving at the idle's duration makes
 * the last frame differ from the first by what the simulation is doing, not by
 * what the keys say. `CHECK_LOOP_CLOSES` measures the keys: a rig-c
 * `constraints` entry of `type` `"physics"` and every entry of motion.json's
 * `physics` table are dropped, with what names them only to activate or key
 * them — a skin's `physics` list, and an animation track whose target is a
 * `physics` constraint. A named animation beside the idle is dropped if this
 * removes its last timeline. The idle still has to pass the keyed build's
 * gate. The line naming what was left out reports it.
 */
export function withoutPhysics(rig: Record<string, unknown>, motion: Record<string, unknown>): { rig: Record<string, unknown>; motion: Record<string, unknown>; physics: LoopPhysics[]; droppedAnimations: string[] } | null {
  const physics: LoopPhysics[] = [];
  const constraints = Array.isArray(rig.constraints) ? rig.constraints : null;
  if (constraints !== null) {
    for (const c of constraints) if (isRecord(c) && c.type === 'physics') physics.push({ name: String(c.name), bone: String(c.bone), in: 'rig.json' });
  }
  const table = isRecord(motion.physics) ? motion.physics : null;
  if (table !== null) for (const [name, e] of Object.entries(table)) physics.push({ name, bone: isRecord(e) ? String(e.bone) : '', in: 'motion.json' });
  if (physics.length === 0) return null;
  const expanded = Array.isArray(rig.stops) ? (expandStops(rig as unknown as RigcRigSpec, 'rig.json') as unknown as Record<string, unknown>) : rig;
  const r: Record<string, unknown> = { ...expanded };
  delete r.stops;
  if (Array.isArray(r.constraints)) {
    const kept = r.constraints.filter((c) => !(isRecord(c) && c.type === 'physics'));
    if (kept.length > 0) r.constraints = kept;
    else delete r.constraints;
  }
  if (isRecord(rig.skins)) {
    r.skins = Object.fromEntries(Object.entries(rig.skins).map(([skin, entry]) => {
      if (!isRecord(entry) || !('physics' in entry)) return [skin, entry];
      return [skin, Object.fromEntries(Object.entries(entry).filter(([k]) => k !== 'physics'))];
    }));
  }
  const m: Record<string, unknown> = { ...motion };
  delete m.physics;
  const droppedAnimations: string[] = [];
  if (isRecord(motion.animations)) {
    m.animations = Object.fromEntries(Object.entries(motion.animations).flatMap(([name, a]): Array<[string, unknown]> => {
      if (!isRecord(a) || !Array.isArray(a.tracks)) return [[name, a]];
      const tracks = a.tracks.filter((t) => !(isRecord(t) && 'physics' in t));
      if (tracks.length === a.tracks.length) return [[name, a]];
      const hasOtherTimeline = [a.ik, a.transform, a.deform, a.sequence, a.drawOrder, a.events]
        .some(timeline => Array.isArray(timeline) && timeline.length > 0);
      if (name !== 'idle' && tracks.length === 0 && !hasOtherTimeline) {
        droppedAnimations.push(name);
        return [];
      }
      return [[name, { ...a, tracks }]];
    }));
  }
  return { rig: r, motion: m, physics, droppedAnimations };
}

/** The one line naming what {@link withoutPhysics} left out of the loop's frames: reported, not judged. */
export function loopPhysicsLine(physics: readonly LoopPhysics[], droppedAnimations: readonly string[] = []): string {
  const dropped = droppedAnimations.length === 0 ? ''
    : `; physics-only animation(s) omitted from the keyed build: ${droppedAnimations.map(name => JSON.stringify(name)).join(', ')}`;
  return `loop physics: ${physics.length} physics constraint(s) left out of the loop's frames, reported, not judged — ${physics.map((p) => `"${p.name}" on bone "${p.bone}" (${p.in})`).join(', ')}${dropped}`;
}

// ---------------------------------------------------------------------------
// pixel measurements
// ---------------------------------------------------------------------------

/** Largest per-channel |a - b| over RGB (alpha dropped, as PIL's `convert("RGB")` does), and the first pixel where it is. */
export function maxRgbDiff(a: Raster, b: Raster): { max: number; x: number; y: number } {
  let max = 0;
  let at = 0;
  for (let p = 0; p < a.width * a.height; p++) {
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(a.data[p * 4 + c] - b.data[p * 4 + c]);
      if (d > max) {
        max = d;
        at = p;
      }
    }
  }
  return { max, x: at % a.width, y: Math.floor(at / a.width) };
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

export interface SeamFigures {
  /** Authored support size for a canonical union; absent for the unchanged auto reading. */
  denominator?: number;
  mean: number;
  over40: number;
  over80: number;
  /**
   * Under a scene (issue #242), the frame pixels on the painting's border that the
   * figures above leave out ({@link seamFigures}): how many there are, and how many
   * of them were over {@link SEAM_PX_LEVEL}. Null when the painting is not a scene.
   */
  border: { framePx: number; over40: number } | null;
  /** The frame pixels {@link over40} counts, by index into the frame, ascending; each one's max-channel |d| is in {@link countedDiff}. */
  counted: number[];
  countedDiff: number[];
  /** The rig-to-frame map the composite was warped by ({@link rigToFrameMap}): frame = (sx u + tx, sy v + ty), pixel index to pixel index, as float32 values. */
  map: { sx: number; sy: number; tx: number; ty: number };
}

/**
 * Partition a multi-island part's raster into one raster per declared island
 * slot (`<part>`, `<part>__island2..<part>__island<N>`), ordered by descending
 * `alpha > ART_ALPHA` 4-connected component area (tie-broken by ascending
 * row-major label). Anti-aliased fringe pixels (`1 <= alpha <= ART_ALPHA`)
 * propagate from their connected island seed via 4-connected BFS over
 * `alpha > 0`, with any disconnected sub-threshold pixel assigned to the
 * nearest seed centroid so every non-transparent pixel of `image` lands in
 * exactly one island raster.
 */
export function splitPartIslands(image: Raster, count: number): Raster[] {
  if (count <= 1) return [image];
  const { width, height, data } = image;
  const cc = connectedComponents(alphaAbove(image, ART_ALPHA), 4);
  const seeds = cc.stats
    .slice(1)
    .sort((a, b) => b.area - a.area || a.label - b.label)
    .slice(0, count);
  if (seeds.length <= 1) return [image];
  const owner = new Int16Array(width * height).fill(-1);
  const labelToSeed = new Int16Array(cc.count + 1).fill(-1);
  seeds.forEach((s, idx) => {
    labelToSeed[s.label] = idx;
  });
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < width * height; i++) {
    const seedIdx = labelToSeed[cc.labels[i]];
    if (seedIdx >= 0) {
      owner[i] = seedIdx;
      queue[tail++] = i;
    }
  }
  while (head < tail) {
    const cur = queue[head++];
    const seedIdx = owner[cur];
    const x = cur % width;
    const y = (cur - x) / width;
    if (x > 0) {
      const n = cur - 1;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
    if (x + 1 < width) {
      const n = cur + 1;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
    if (y > 0) {
      const n = cur - width;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
    if (y + 1 < height) {
      const n = cur + width;
      if (owner[n] < 0 && data[n * 4 + 3] > 0) {
        owner[n] = seedIdx;
        queue[tail++] = n;
      }
    }
  }
  const out = Array.from({ length: count }, () => newRaster(width, height));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const p = i * 4;
      if (data[p + 3] === 0) continue;
      let idx = owner[i];
      if (idx < 0) {
        let best = 0;
        let bestD2 = Infinity;
        seeds.forEach((s, si) => {
          const dx = x - s.cx;
          const dy = y - s.cy;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = si;
          }
        });
        idx = best;
      }
      out[idx].data.set(data.subarray(p, p + 4), p);
    }
  }
  return out;
}

export interface ReferencePlacement {
  name: string;
  png: string;
  box: PartRecord;
  islandIndex?: number;
  islandCount?: number;
}

function partIslandSlots(part: string, slotOrder?: readonly string[]): string[] {
  if (slotOrder === undefined || !slotOrder.includes(`${part}__island2`)) return [part];
  const out = [part];
  for (let k = 2; slotOrder.includes(`${part}__island${k}`); k++) {
    out.push(`${part}__island${k}`);
  }
  return out;
}

export function resolvePlacedAlpha(placements: readonly ReferencePlacement[], partsDir: string): PlacedAlpha[] {
  const rawCache = new Map<string, Raster>();
  const splitCache = new Map<string, Raster[]>();
  const readRaw = (png: string): Raster => {
    const hit = rawCache.get(png);
    if (hit !== undefined) return hit;
    const img = readPng(join(dirname(partsDir), png));
    rawCache.set(png, img);
    return img;
  };
  return placements.map((pl) => {
    const raw = readRaw(pl.png);
    if (pl.islandCount !== undefined && pl.islandCount > 1 && pl.islandIndex !== undefined) {
      const key = `${pl.png}:${pl.islandCount}`;
      let islands = splitCache.get(key);
      if (islands === undefined) {
        islands = splitPartIslands(raw, pl.islandCount);
        splitCache.set(key, islands);
      }
      return { name: pl.name, from: pl.box.from, x: pl.box.x, y: pl.box.y, image: islands[pl.islandIndex] ?? raw };
    }
    return { name: pl.name, from: pl.box.from, x: pl.box.x, y: pl.box.y, image: raw };
  }).map(placed => {
    if (Number.isInteger(placed.x) && Number.isInteger(placed.y)) return placed;
    // Explicit anchored placement can be subpixel. Preserve premultiplied edge
    // colour while moving it onto the integer reference grid, never the PNG.
    const { image } = placed, premult = newFloatImage(image.width, image.height, 4);
    for (let i = 0; i < image.width * image.height; i++) {
      const alpha = image.data[i * 4 + 3];
      for (let c = 0; c < 3; c++) premult.data[i * 4 + c] = image.data[i * 4 + c] * alpha / 255;
      premult.data[i * 4 + 3] = alpha;
    }
    const x = Math.floor(placed.x) - 1, y = Math.floor(placed.y) - 1;
    const warped = warpAffine(premult, { sx: 1, sy: 1, tx: placed.x - x, ty: placed.y - y }, image.width + 2, image.height + 2, 'bilinear');
    const shifted = newRaster(warped.width, warped.height);
    for (let i = 0; i < shifted.width * shifted.height; i++) {
      const alpha = warped.data[i * 4 + 3];
      for (let c = 0; c < 3; c++) shifted.data[i * 4 + c] = alpha > 0 ? warped.data[i * 4 + c] * 255 / alpha : 0;
      shifted.data[i * 4 + 3] = alpha;
    }
    return { ...placed, x, y, image: shifted };
  });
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

/**
 * The map from rig (crop) pixel indices to frame pixel indices that the seam
 * and the source line warp by: frame = (sx u + tx, sy v + ty).
 *
 * Crop pixel (u, v) covers world x from stage.x + u to stage.x + u + 1 (y
 * through `cropToSpineY`, the one door), and world (wx, wy) is the frame's
 * continuous position ((wx - vp.x) s, (vp.y + vp.height - wy) s). rig-c's
 * renderer samples at pixel centres (`x + 0.5`), and cv2's `warpAffine` (which
 * `src/raster/warp.ts` reproduces) maps index to index with no half-pixel
 * offset, so the centre of crop pixel u, at continuous u + 0.5, lands at frame
 * index s (u + 0.5) + t - 0.5 = s u + t + 0.5 (s - 1) (issue #209). Measured
 * through rig-c's own `render`: a one-pixel column and row on a rig rendered
 * at s = 1.0069, 1.3889, 1.5046 and 2.0023 sit within 0.042 frame px of this
 * map on both axes and 0.499 px off the map without the 0.5 (s - 1) term at
 * s = 2.0023 [measured for issue #209, a scratch rig, not tracked]. At s = 1
 * the term is 0 and the map is the reference's.
 *
 * The reference hands cv2 the matrix as float32 (`np.float32([[...]])`), and
 * that quantisation moves a sample row across a 1/32-pixel step: in float64 one
 * row of one rig's 1216-row frame (C1 in ORACLE_check.md) sampled differently
 * and the unrounded mean drifted 3.1e-4. The map is rounded to float32 the same
 * way. ⚠️ The reference has no centre term, so from issue #209 this map
 * mirrors the reference — and ORACLE_check.md's figures are matched — at
 * s = 1 only; above or below it the reference laid the composite 0.5 (s - 1)
 * frame px off the render on each axis.
 *
 * `centres` false drops the term: the reference's map, kept so the `check`
 * suite can plant it (issue #209). Every caller in `src/` leaves it true.
 */
export function rigToFrameMap(stage: StageBox, rigH: number, vp: Viewport, centres = true): ScaleTranslate {
  const s = vp.scale;
  const f = Math.fround;
  const c = centres ? 0.5 * (s - 1) : 0;
  return { sx: f(s), sy: f(s), tx: f((stage.x - vp.x) * s + c), ty: f((vp.y + vp.height - (stage.y + cropToSpineY(0, rigH))) * s + c) };
}

/** {@link rigToFrameMap} for a character placed on a composed canvas at `charScale`. Identical to {@link rigToFrameMap} at `charScale === 1`. */
export function placedRigToFrameMap(stage: StageBox, rigH: number, vp: Viewport, charScale = 1, centres = true): ScaleTranslate {
  if (charScale === 1) return rigToFrameMap(stage, rigH, vp, centres);
  const eff = charScale * vp.scale;
  const f = Math.fround;
  const c = centres ? 0.5 * (eff - 1) : 0;
  return { sx: f(eff), sy: f(eff), tx: f((stage.x - vp.x) * vp.scale + c), ty: f((vp.y + vp.height - (stage.y + cropToSpineY(0, charScale * rigH))) * vp.scale + c) };
}

/**
 * {@link rigToFrameMap} turned round, from frame pixel indices to rig pixel
 * indices: u = (frame - t - 0.5 (s - 1)) / s, rounded to float32 as the
 * forward map is. The source line warps the frame onto the stage by it.
 */
export function frameToRigMap(stage: StageBox, rigH: number, vp: Viewport): ScaleTranslate {
  const s = vp.scale;
  const f = Math.fround;
  const c = 0.5 * (s - 1);
  return { sx: f(1 / s), sy: f(1 / s), tx: f(vp.x - stage.x - c / s), ty: f(stage.y + cropToSpineY(0, rigH) - (vp.y + vp.height) - c / s) };
}

/** {@link frameToRigMap} for a character placed on a composed canvas at `charScale`. */
export function placedFrameToRigMap(stage: StageBox, rigH: number, vp: Viewport, charScale = 1): ScaleTranslate {
  if (charScale === 1) return frameToRigMap(stage, rigH, vp);
  const eff = charScale * vp.scale;
  const f = Math.fround;
  const c = 0.5 * (eff - 1);
  return {
    sx: f(1 / eff),
    sy: f(1 / eff),
    tx: f((vp.x - stage.x) / charScale - c / eff),
    ty: f((stage.y + cropToSpineY(0, charScale * rigH) - (vp.y + vp.height)) / charScale - c / eff),
  };
}

/**
 * The seam figures: the setup-pose frame vs the flat composite carried onto the
 * frame's pixel grid.
 *
 * The map is {@link rigToFrameMap}: a scale by s and a translate, from rig
 * pixel indices to frame pixel indices, centre to centre. It is warped with
 * `src/raster/warp.ts` (cv2's bilinear `warpAffine`, which is also what the
 * reference's `INTER_AREA` flag gets from cv2 — see that file) in float32.
 * cv2's `borderValue` is the background; this warp's border is 0, so the
 * composite is warped as `(pixel - background)` and the background added back,
 * which is the same linear sum. The per-pixel figure is the largest channel
 * |d|, as in the reference.
 *
 * `map` is for the controls alone (the `check` suite plants the map without
 * the centre term, issue #209); every caller in `src/` leaves it to the default.
 *
 * `scene` (issue #242; `parts.json`'s `scene` block): the painting is a scene,
 * and a figure cut by its frame has an edge there that no part meets. A frame
 * pixel whose bilinear sample of the composite reads the painting's outermost
 * row or column, or past it — its two-by-two footprint, `floor(u)` and
 * `floor(u) + 1` with `u = (x - tx) / sx`, reaching column 0 or `W - 1` or
 * beyond, and the same for rows — is on the painting's border, and is not
 * counted: not in the mean, not over either level. How many such pixels there
 * were, and how many of them were over {@link SEAM_PX_LEVEL}, is returned
 * (`border`) for the line to say.
 */
export function seamFigures(
  composite: Raster,
  frame: Raster,
  stage: StageBox,
  vp: Viewport,
  background: readonly [number, number, number, number],
  map: ScaleTranslate = rigToFrameMap(stage, composite.height, vp),
  scene = false,
  effect?: Uint8Array,
  sourceGrid = false,
  observe?: (pixel: number, map: ScaleTranslate) => void,
): SeamFigures {
  const [W, H] = [composite.width, composite.height];
  const src = newFloatImage(W, H, 3);
  for (let p = 0; p < W * H; p++) for (let c = 0; c < 3; c++) src.data[p * 3 + c] = composite.data[p * 4 + c] - background[c];
  const warped = warpAffine(src, map, vp.pixelWidth, vp.pixelHeight, 'bilinear');
  if (frame.width !== vp.pixelWidth || frame.height !== vp.pixelHeight) {
    refuseIfAny([{ code: 'CHECK_SEAM_FRAME_SIZE', object: 'the setup-pose frame', detail: `is ${frame.width}x${frame.height}; frames.json's viewport is ${vp.pixelWidth}x${vp.pixelHeight}` }]);
  }
  let sum = 0;
  let over40 = 0;
  let over80 = 0;
  let borderPx = 0;
  let borderOver40 = 0;
  const counted: number[] = [];
  const countedDiff: number[] = [];
  const n = vp.pixelWidth * vp.pixelHeight;
  if (effect !== undefined && effect.length !== n) refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the effect mask', detail: 'does not have the source grid size' }]);
  // Issue #242: on a scene, the frame columns and rows whose composite sample reaches the painting's border.
  const onEdge = (i: number, t: number, s: number, size: number): boolean => {
    const k = Math.floor((i - t) / s);
    return k <= 0 || k + 1 >= size - 1;
  };
  // Original authored border, evaluated on its own cells, not on union padding.
  let authoredA = W * H;
  if (sourceGrid) {
    if (vp.scale !== 1 || ![map.tx, map.ty].every(x => Number.isSafeInteger(x) && Math.fround(x) === x))
      refuseIfAny([{ code: 'CHECK_SEAM_DOMAIN', object: 'the source-grid sample map', detail: 'requires exact integer offsets at scale 1' }]);
    if (scene) {
      authoredA = 0;
      for (let v = 0; v < H; v++) for (let u = 0; u < W; u++)
        if (!onEdge(u, 0, 1, W) && !onEdge(v, 0, 1, H)) authoredA++;
    }
  }
  const edgeCol = scene ? Array.from({ length: vp.pixelWidth }, (_, x) => onEdge(x, map.tx, map.sx, W)) : null;
  const edgeRow = scene ? Array.from({ length: vp.pixelHeight }, (_, y) => onEdge(y, map.ty, map.sy, H)) : null;
  for (let p = 0; p < n; p++) {
    const u = p % vp.pixelWidth - map.tx, v = Math.floor(p / vp.pixelWidth) - map.ty;
    const excluded = sourceGrid && scene
      ? u < 0 || v < 0 || u >= W || v >= H || onEdge(u, 0, 1, W) || onEdge(v, 0, 1, H)
      : edgeCol !== null && edgeRow !== null && (edgeCol[p % vp.pixelWidth] || edgeRow[Math.floor(p / vp.pixelWidth)]);
    if (!excluded && (effect === undefined || effect[p] !== 0)) observe?.(p, map);
    let m = 0;
    for (let c = 0; c < 3; c++) {
      const w = Math.fround(warped.data[p * 3 + c] + background[c]);
      const d = Math.abs(w - frame.data[p * 4 + c]);
      if (d > m) m = d;
    }
    if (excluded) {
      borderPx++;
      if (m > SEAM_PX_LEVEL) borderOver40++;
      continue;
    }
    if (effect !== undefined && effect[p] === 0) continue;
    sum += m;
    if (m > SEAM_PX_LEVEL) {
      over40++;
      counted.push(p);
      countedDiff.push(m);
    }
    if (m > SEAM_PX_LEVEL_HIGH) over80++;
  }
  const denominator = sourceGrid ? authoredA : n - borderPx;
  if (denominator <= 0) refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the seam mean denominator', detail: 'has no source cells after the declared scene-border exclusion' }]);
  return { ...(sourceGrid ? { denominator } : {}), mean: sum / denominator, over40, over80, border: scene ? { framePx: borderPx, over40: borderOver40 } : null, counted, countedDiff, map };
}

export interface SeamSupportUnavailable {
  code: 'RENDERER_API_UNAVAILABLE' | 'SOURCE_RIG_UNREADABLE' | 'SOURCE_SKIN_UNSUPPORTED' |
    'SOURCE_ATTACHMENT_MISSING' | 'SOURCE_ATTACHMENT_AMBIGUOUS' | 'SOURCE_MAPPING_UNSUPPORTED' |
    'SOURCE_IMAGE_UNREADABLE' | 'POSE_EXPORT_UNREADABLE' | 'POSE_MISMATCH' |
    'POSE_ATTACHMENT_MISSING' | 'RASTER_READ_UNAVAILABLE';
  slot?: string;
  attachment?: string;
  feature?: 'clipping' | 'sequence-or-non-image-attachment';
}

class SeamSupportError extends Error {
  constructor(readonly reason: SeamSupportUnavailable) { super(reason.code); }
}

/** Sort object keys only; array order is part of UV/topology/weight semantics. */
function seamSourceValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(seamSourceValue);
  if (isRecord(value)) return Object.fromEntries(Object.keys(value).sort().map(k => [k, seamSourceValue(value[k])]));
  return value;
}

/**
 * One semantic drawing identity, never an atlas or a frame ordinal. Source
 * UVs, triangles, weights and all other declared attachment fields stay in the
 * signature. Only the image path is replaced by its resolved OWN image content;
 * page UVs, packed page bytes, and piece bookkeeping are not arguments.
 */
export function seamDrawingSignature(input: {
  slot: string; attachment: string; source: Record<string, unknown>;
  image: { width: number; height: number; rgba_sha256: string };
  vertices: readonly number[]; color: readonly number[];
}): string {
  const source = Object.fromEntries(Object.entries(input.source).filter(([key]) => key !== 'image'));
  return JSON.stringify(seamSourceValue({ slot: input.slot, attachment: input.attachment, source, image: input.image, vertices: input.vertices, color: input.color }));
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

/** The image mapping supported by seam and boundary-colour source readers. */
function seamImageSource(source: unknown): source is Record<string, unknown> & { image: string } {
  return isRecord(source) && ['region', 'mesh'].includes(typeof source.type === 'string' ? source.type : 'region') && typeof source.image === 'string' && source.image.length > 0 && source.sequence === undefined;
}

/** Resolve only the actually selected default-skin identity, not a filename suffix. */
export function seamSourceAttachment(rig: Record<string, unknown>, slot: string, attachment: string): Record<string, unknown> {
  const skins = isRecord(rig.skins) ? rig.skins : null;
  const skin = skins !== null && isRecord(skins.default) ? skins.default : null;
  if (skin === null) throw new SeamSupportError({ code: 'SOURCE_SKIN_UNSUPPORTED', slot, attachment });
  const drawings = isRecord(skin[slot]) ? skin[slot] : {};
  const matches = Object.entries(drawings).filter(([key, value]) => isRecord(value) && (typeof value.name === 'string' ? value.name : key) === attachment);
  if (matches.length !== 1) throw new SeamSupportError({ code: matches.length === 0 ? 'SOURCE_ATTACHMENT_MISSING' : 'SOURCE_ATTACHMENT_AMBIGUOUS', slot, attachment });
  const source = matches[0][1];
  if (!seamImageSource(source)) {
    throw new SeamSupportError({ code: 'SOURCE_MAPPING_UNSUPPORTED', slot, attachment, feature: 'sequence-or-non-image-attachment' });
  }
  return source;
}

/** #705: ordered contributor identities on the fixed source grid, before residuals. */
export interface SeamSupport {
  reference: Int32Array;
  posed: Int32Array;
  referenceDepth: Uint8Array;
  posedDepth: Uint8Array;
  unavailable?: SeamSupportUnavailable;
  drawings?: Array<{ scope: 'reference' | 'posed'; name: string; identity: string; order: number; geometry: string; art: string; source_png_sha256?: string }>;
}

export interface SeamEffects {
  mask: Uint8Array;
  /** Indices into SEAM_EFFECT_REASONS, used only for the raw pair audit. */
  cellReasons: Uint8Array;
  reasons: { reference_changed: number; posed_changed: number; no_art_or_singleton: number; unavailable: number; inherited: number };
  changes: Array<{ scope: 'reference' | 'posed'; drawing: string; reasons: string[] }>;
}

const SEAM_EFFECT_REASONS = ['reference_changed', 'posed_changed', 'no_art_or_singleton', 'unavailable', 'inherited'] as const;

/** Exact stack equality proves inheritance; missing/singleton provenance never proves exclusion. */
export function seamEffectSelection(base: SeamSupport, selected: SeamSupport): SeamEffects {
  const n = base.reference.length;
  if ([base.posed, base.referenceDepth, base.posedDepth, selected.reference, selected.posed, selected.referenceDepth, selected.posedDepth].some(a => a.length !== n)) {
    refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the alternate effect grid', detail: 'does not have the base source grid size' }]);
  }
  const mask = new Uint8Array(n), cellReasons = new Uint8Array(n);
  const reasons: SeamEffects['reasons'] = { reference_changed: 0, posed_changed: 0, no_art_or_singleton: 0, unavailable: 0, inherited: 0 };
  for (let q = 0; q < n; q++) {
    const reason: keyof typeof reasons = base.unavailable !== undefined || selected.unavailable !== undefined ? 'unavailable'
      : base.reference[q] !== selected.reference[q] ? 'reference_changed'
      : base.posed[q] !== selected.posed[q] ? 'posed_changed'
      : Math.min(base.referenceDepth[q], selected.referenceDepth[q]) < 2 ? 'no_art_or_singleton' : 'inherited';
    reasons[reason]++;
    cellReasons[q] = SEAM_EFFECT_REASONS.indexOf(reason);
    if (reason !== 'inherited') mask[q] = 1;
  }
  const changes: SeamEffects['changes'] = [];
  const before = base.drawings ?? [], after = selected.drawings ?? [];
  for (const scope of ['reference', 'posed'] as const) {
    const names = [...new Set([...before, ...after].filter(d => d.scope === scope).map(d => d.name))];
    for (const name of names) {
      const b = before.find(d => d.scope === scope && d.name === name), a = after.find(d => d.scope === scope && d.name === name);
      const fields = b === undefined ? ['added'] : a === undefined ? ['hidden/removed'] :
        (['identity', 'order', 'geometry', 'art'] as const).filter(k => b[k] !== a[k]);
      if (fields.length > 0) changes.push({ ...checkRow('seam_scope.changes', 'rig', false, []), scope, drawing: name, reasons: fields });
    }
  }
  return { mask, cellReasons, reasons, changes };
}

/** Public state evidence excludes raw candidate bytes: compiler image paths vary with output location. */
export interface SeamStateBounds {
  state: string;
  frames: number;
  pieces: number;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  pose_sha256: string;
}

/** The promised read facade (rig-c >=2.69.0 <3); optional Spine registration
 * follows rigc's own package-root resolution. No candidate error selects a
 * different API. Importing check, or constructing a root-free reader, loads none.
 */
type OfficialRenderer = typeof import('@rig-c/core/render-shared');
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

/** Source-relative integer lattice: odd-width canvases keep their half-integer world origin. */
export function seamUnionViewport(stage: StageBox, states: readonly Pick<SeamStateBounds, 'state' | 'bounds'>[]): Viewport {
  const bad = (detail: string): never => { refuseIfAny([{ code: 'CHECK_SEAM_DOMAIN', object: 'the common setup-seam union', detail }]); throw new Error('unreachable'); };
  if (![stage.x, stage.y, stage.width, stage.height].every(Number.isFinite) ||
    !Number.isSafeInteger(stage.width) || !Number.isSafeInteger(stage.height) || stage.width <= 0 || stage.height <= 0 || states.length === 0) return bad('requires finite authored bounds and actual state readings');
  let minX = stage.x, minY = stage.y, maxX = stage.x + stage.width, maxY = stage.y + stage.height;
  if (![maxX, maxY].every(Number.isFinite)) return bad('authored endpoints are not finite');
  for (const state of states) {
    const b = state.bounds;
    if (b === null) continue; // Actual empty drawn roster; the authored stage remains in U.
    if (![b.minX, b.minY, b.maxX, b.maxY].every(Number.isFinite) || b.maxX < b.minX || b.maxY < b.minY) return bad('state ' + JSON.stringify(state.state) + ' has unavailable finite bounds');
    minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY); maxX = Math.max(maxX, b.maxX); maxY = Math.max(maxY, b.maxY);
  }
  const left = Math.floor(minX - stage.x), bottom = Math.floor(minY - stage.y);
  const right = Math.ceil(maxX - stage.x), top = Math.ceil(maxY - stage.y);
  const width = right - left, height = top - bottom;
  const x = stage.x + left, y = stage.y + bottom;
  if (![left, bottom, right, top, width, height, -left, top - stage.height].every(n => Number.isSafeInteger(n) && Math.fround(n) === n) ||
    width <= 0 || height <= 0 || x > minX || y > minY || x + width < maxX || y + height < maxY ||
    x - stage.x !== left || y - stage.y !== bottom || x + width - stage.x !== right || y + height - stage.y !== top) return bad('union endpoints/offsets cannot preserve the exact finite source-relative float32 sample map');
  const cells = width * height, authored = stage.width * stage.height;
  // Known live lower bound: two RGBA still frames (8U), RGB Float32 warp (12U),
  // RGB Float32 source (12D). Refuse before these alone exceed the existing6GiB
  // execution guard (#677/#705); this is not a claim that other heap/atlas work fits that guard.
  const knownBytes = 20 * cells + 12 * authored;
  if (!Number.isSafeInteger(cells) || !Number.isSafeInteger(knownBytes) || knownBytes > 6 * 1024 ** 3) return bad('union ' + width + 'x' + height + ' requires at least ' + knownBytes + ' known raster bytes, beyond the existing 6 GiB execution budget');
  return { x, y, width, height, scale: 1, pixelWidth: width, pixelHeight: height };
}

/** U is a picture, not the mean denominator. Strict outside metadata checks every actual still frame. */
export function seamCanonicalViewport(stage: StageBox, vp: Viewport, sidecar: unknown, expected: Viewport = { ...stage, scale: 1, pixelWidth: stage.width, pixelHeight: stage.height }): Viewport {
  const pinned = isRecord(sidecar) && isRecord(sidecar.pinned) ? sidecar.pinned : null;
  const map = rigToFrameMap(stage, stage.height, expected);
  if (![map.tx, map.ty].every(n => Number.isSafeInteger(n) && Math.fround(n) === n) ||
    Object.keys(expected).some(k => vp[k as keyof Viewport] !== expected[k as keyof Viewport]) || pinned?.by !== '--viewport' || !Array.isArray(pinned.outside) || pinned.outside.length !== 0) {
    refuseIfAny([{ code: 'CHECK_SEAM_DOMAIN', object: 'the source-anchored setup seam', detail: `requires the fixed common union at scale1 and official pinned.outside=[]; viewport ${JSON.stringify(vp)}, pinned ${JSON.stringify(pinned)}; an incomplete or unavailable union cannot pass` }]);
  }
  return expected;
}

/** Collision-free interning: a stack is its exact preceding stack and drawing identity. */
class SeamStacks {
  private readonly signatures = new Map<string, number>();
  private readonly links = new Map<string, number>();
  append(previous: number, signature: string): number {
    let drawing = this.signatures.get(signature);
    if (drawing === undefined) { drawing = this.signatures.size + 1; this.signatures.set(signature, drawing); }
    const key = `${previous},${drawing}`;
    let id = this.links.get(key);
    if (id === undefined) {
      id = this.links.size + 1;
      if (id > 0x7fffffff) refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the contributor stack', detail: 'exceeds the signed 32-bit index domain' }]);
      this.links.set(key, id);
    }
    return id;
  }
}

type SeamPlaced = PlacedAlpha & { png?: string };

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

export interface SeamReading {
  mean: number;
  display_mean: number;
  denominator_px: number;
  px_over_40: number;
  px_over_80: number;
  frame_scale: number;
  viewport: Viewport;
}

export interface SeamScope {
  mode: 'source-grid/base' | 'source-grid/affected-set';
  domain?: { viewport: Viewport; authored: StageBox; numerator: 'whole-union' | 'authored-scene-interior'; states: SeamStateBounds[] };
  denominator_px: number;
  /** The unchanged auto-fitted reading is diagnostic, never another acceptance bar. */
  auto_frame_raw: SeamReading;
  /** All canonical residuals, including inherited ones, before selecting effects. */
  whole: SeamReading;
  effects?: SeamEffects['reasons'];
  changes?: SeamEffects['changes'];
  unavailable?: SeamSupportUnavailable;
  /** Every actually observed pre-threshold reference contributor category, not error-only rows. */
  population?: SeamPopulation;
  whole_pairs?: Array<Omit<SeamPairRow, 'picture'>>;
  pairs?: Array<{ parts: [string, string]; whole_px_over_40: number; affected_px_over_40: number; inherited_px_over_40: number; reasons: Partial<SeamEffects['reasons']> }>;
}

function canonicalDenominator(seam: SeamFigures): number {
  const denominator = seam.denominator;
  if (denominator === undefined) {
    refuseIfAny([{ code: 'CHECK_SEAM_SUPPORT', object: 'the canonical seam denominator', detail: 'the fixed authored support was not read' }]);
    throw new Error('unreachable');
  }
  return denominator;
}

function seamReading(seam: SeamFigures, viewport: Viewport, charScale = 1): SeamReading {
  return { mean: seam.mean, display_mean: round3(seam.mean), denominator_px: seam.denominator ?? viewport.pixelWidth * viewport.pixelHeight - (seam.border?.framePx ?? 0), px_over_40: seam.over40, px_over_80: seam.over80, frame_scale: charScale === 1 ? viewport.scale : round6(charScale * viewport.scale), viewport };
}

/**
 * Where `check --keep-stills` leaves the setup-pose still under `--out`
 * (issue #209): rigc's own render directory as `render` wrote it —
 * `frames.json` (the canonical viewport the seam maps by, and the
 * background) and the set directory beside it — so a reader compares against
 * the frame the bars read rather than rebuilding it. Removed at the start of
 * every run, so it is on disk only after a run that asked for it.
 */
export const STILL_DIR = 'setup_still';

/** Where `check` writes the seam pictures, under `--out` (issue #202): one per row of {@link SeamPairRow}, named by its rank and its two parts. */
export const SEAM_DIR = 'seam';

/** What a seam row names in place of a part when the counted pixel's sample reads fewer than two parts' art. */
export const SEAM_NO_ART = '(no art)';

/**
 * One row of `check.json`'s `seam_pairs` (issue #202): the pixels the seam bar
 * counts (max-channel |d| over {@link SEAM_PX_LEVEL}) that one pair of parts
 * answers for, on the setup-pose still — the one frame the bar reads.
 *
 * A counted frame pixel is answered for by the parts whose art (alpha above
 * 0) lies under the composite's own sample of it: the frame pixel's centre
 * carried back to rig pixels by the inverse of {@link SeamFigures.map}, and
 * the 2x2 rig pixels the bilinear warp reads there (`floor(u)`, `floor(u) +
 * 1` by `floor(v)`, `floor(v) + 1`, those inside the rig). Of those parts the
 * two drawn last (parts.json's order is the draw order) are the pair, lower
 * first; where only one part's art lies there it is named first and the
 * second is {@link SEAM_NO_ART}, and where none does both are.
 * `frame_box` is the counted pixels' bounding box in frame pixels, inclusive,
 * `[x0, y0, x1, y1]`; `rig_box` the bounding box of the rig pixels those
 * samples read, in the rig pixels of `parts.json`, `cuts[].polygon` and the
 * patches.
 *
 * `cut` is written only when the two parts come from one layer (the same
 * parts.json `from`, as a cut's base and piece do, `assemble.cuts`): `from`
 * is that layer, and `differing_copies_px` how many of the row's counted
 * pixels have, among the rig pixels their sample reads, one that both parts
 * hold (alpha above 0 in each — a cut's band) in a different colour (any of
 * R, G, B unequal). It is what the seam bar sees of a cut's band (issue #202):
 * the band is not excluded, because the two copies are not one drawing — the
 * piece shows the painting where it is seen and the base keeps the layer's
 * colour under it — and the upper part's resampled edge shows the lower
 * part's copy. The pair's other counted pixels on a cut line are the same
 * resampling where the art changes colour across the line; this count does
 * not name them.
 */
export interface SeamPairRow {
  parts: [string, string];
  px_over_40: number;
  px_over_80: number;
  frame_box: [number, number, number, number];
  rig_box: [number, number, number, number];
  cut?: { from: string; differing_copies_px: number };
  /** Counted sample centres outside the authored source; clamped rig_box is not source provenance there. */
  outside_authored_px?: number;
  picture: string;
}

/** A part's art in rig pixels: where it is, its image and the layer it comes from (parts.json's `from`). */
export interface PlacedAlpha {
  name: string;
  from: string;
  x: number;
  y: number;
  image: Raster;
}

/** Actual included source-grid sample support, independent of RGB error. */
export interface SeamPopulationCounts {
  whole_sample_px: number;
  scope_sample_px: number;
  inherited_sample_px: number;
}

export interface SeamPopulation {
  basis: 'reference-alpha/top-two-of-2x2';
  measured_sample_px: number;
  pair_count: number;
  pairs: Array<SeamPopulationCounts & { parts: [string, string] }>;
  single_art: Array<SeamPopulationCounts & { part: string }>;
  no_reference_art: SeamPopulationCounts;
}

interface SeamReferenceSample {
  first: number; second: number; u0: number; v0: number;
  rx0: number; ry0: number; rx1: number; ry1: number;
  read: Array<[number, number]>;
}

/** The existing 2x2 reference attribution; no posed ownership or anatomical pair is inferred. */
function seamReferenceAttribution(parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport) {
  const [W, H] = rigSize;
  // Each rig pixel's two topmost parts with art there (-1 for none): the top two of a union of pixels are among each pixel's own top two.
  const top = new Int32Array(W * H).fill(-1);
  const next = new Int32Array(W * H).fill(-1);
  parts.forEach((part, k) => {
    const img = part.image;
    for (let j = 0; j < img.height; j++) {
      const v = part.y + j;
      if (v < 0 || v >= H) continue;
      for (let i = 0; i < img.width; i++) {
        const u = part.x + i;
        if (u < 0 || u >= W || img.data[(j * img.width + i) * 4 + 3] === 0) continue;
        const q = v * W + u;
        next[q] = top[q];
        top[q] = k;
      }
    }
  });
  const sample: SeamReferenceSample = { first: -1, second: -1, u0: 0, v0: 0, rx0: 0, ry0: 0, rx1: 0, ry1: 0, read: [] };
  return (p: number, map: ScaleTranslate, details = false): SeamReferenceSample => {
    const fx = p % vp.pixelWidth, fy = Math.floor(p / vp.pixelWidth);
    const { sx, sy, tx, ty } = map;
    const u0 = Math.floor((fx - tx) / sx), v0 = Math.floor((fy - ty) / sy);
    let first = -1, second = -1;
    const read = sample.read; read.length = 0;
    let rx0 = Infinity, ry0 = Infinity, rx1 = -Infinity, ry1 = -Infinity;
    for (let dv = 0; dv < 2; dv++) {
      for (let du = 0; du < 2; du++) {
        const u = u0 + du, v = v0 + dv;
        if (u < 0 || u >= W || v < 0 || v >= H) continue;
        if (details) read.push([u, v]);
        rx0 = Math.min(rx0, u); ry0 = Math.min(ry0, v);
        rx1 = Math.max(rx1, u); ry1 = Math.max(ry1, v);
        for (let layer = 0; layer < 2; layer++) {
          const k = layer === 0 ? top[v * W + u] : next[v * W + u];
          if (k < 0 || k === first || k === second) continue;
          if (k > first) { second = first; first = k; }
          else if (k > second) second = k;
        }
      }
    }
    if (rx1 < rx0) {
      rx0 = rx1 = Math.min(Math.max(u0, 0), W - 1);
      ry0 = ry1 = Math.min(Math.max(v0, 0), H - 1);
    }
    sample.first = first; sample.second = second; sample.u0 = u0; sample.v0 = v0;
    sample.rx0 = rx0; sample.ry0 = ry0; sample.rx1 = rx1; sample.ry1 = ry1;
    return sample;
  };
}

/**
 * Observe only cells the existing seam loop actually includes. The callback has
 * no RGB argument: membership cannot be selected from threshold-error pixels.
 * Source-grid background is a bucket, not a fabricated two-part pair. Counted
 * residuals still use their old NO_ART attribution, boxes and pictures.
 */
export function createSeamPopulation(parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport, scope?: Uint8Array) {
  const at = seamReferenceAttribution(parts, rigSize, vp);
  const counts = (): SeamPopulationCounts => ({ whole_sample_px: 0, scope_sample_px: 0, inherited_sample_px: 0 });
  const pairs = new Map<number, Map<number, SeamPopulationCounts & { parts: [string, string] }>>();
  const singles = new Map<number, SeamPopulationCounts & { part: string }>();
  const noArt = counts();
  let measured = 0;
  return {
    observe: (p: number, map: ScaleTranslate): void => {
      const { first: b, second: a } = at(p, map);
      let row: SeamPopulationCounts;
      if (a >= 0) {
        let lower = pairs.get(b);
        if (lower === undefined) { lower = new Map(); pairs.set(b, lower); }
        let pair = lower.get(a);
        if (pair === undefined) { pair = { parts: [parts[a].name, parts[b].name], ...counts() }; lower.set(a, pair); }
        row = pair;
      } else if (b >= 0) {
        let single = singles.get(b);
        if (single === undefined) { single = { part: parts[b].name, ...counts() }; singles.set(b, single); }
        row = single;
      } else row = noArt;
      measured++; row.whole_sample_px++;
      if (scope === undefined || scope[p] !== 0) row.scope_sample_px++;
      else row.inherited_sample_px++;
    },
    finish: (): SeamPopulation => {
      const rows = [...pairs.entries()].sort(([a], [b]) => a - b)
        .flatMap(([, lower]) => [...lower.entries()].sort(([a], [b]) => a - b).map(([, row]) => ({ ...row })));
      return { basis: 'reference-alpha/top-two-of-2x2', measured_sample_px: measured,
        pair_count: rows.length, pairs: rows.map(row => ({ ...row, ...checkRow('seam_scope.population.pairs', 'pair', false, row.parts) })),
        single_art: [...singles.entries()].sort(([a], [b]) => a - b).map(([, row]) => ({ ...row, ...checkRow('seam_scope.population.single_art', 'part', false, [row.part]) })),
        no_reference_art: { ...noArt } };
    },
    rows: (seam: SeamFigures) => seamPairRowsFrom(seam, parts, rigSize, vp, at),
  };
}

/**
 * Split only counted error pixels into the existing diagnostic rows, worst
 * first; population metadata does not create zero-error boxes or pictures.
 */
export function seamPairRows(seam: SeamFigures, parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport): Array<{ row: SeamPairRow; pixels: number[] }> {
  return seamPairRowsFrom(seam, parts, rigSize, vp, seamReferenceAttribution(parts, rigSize, vp));
}

function seamPairRowsFrom(seam: SeamFigures, parts: readonly PlacedAlpha[], rigSize: readonly [number, number], vp: Viewport, attribution: ReturnType<typeof seamReferenceAttribution>): Array<{ row: SeamPairRow; pixels: number[] }> {
  const [W, H] = rigSize;
  // A part's pixel at rig (u, v) as an offset into its image, or -1 where it holds no art.
  const at = (k: number, u: number, v: number): number => {
    const part = parts[k];
    const i = u - part.x;
    const j = v - part.y;
    if (i < 0 || j < 0 || i >= part.image.width || j >= part.image.height) return -1;
    const o = (j * part.image.width + i) * 4;
    return part.image.data[o + 3] === 0 ? -1 : o;
  };
  const differ = (a: number, b: number, u: number, v: number): boolean => {
    const oa = at(a, u, v);
    const ob = at(b, u, v);
    if (oa < 0 || ob < 0) return false;
    const da = parts[a].image.data;
    const db = parts[b].image.data;
    return da[oa] !== db[ob] || da[oa + 1] !== db[ob + 1] || da[oa + 2] !== db[ob + 2];
  };
  interface Acc { a: number; b: number; over40: number; over80: number; f: [number, number, number, number]; r: [number, number, number, number]; pixels: number[]; differing: number; outside: number }
  const byPair = new Map<string, Acc>();
  seam.counted.forEach((p, idx) => {
    const fx = p % vp.pixelWidth;
    const fy = Math.floor(p / vp.pixelWidth);
    const { u0, v0, first, second, read, rx0, ry0, rx1, ry1 } = attribution(p, seam.map, true);
    const a = second;
    const b = first;
    const key = `${a},${b}`;
    let acc = byPair.get(key);
    if (acc === undefined) {
      acc = { a, b, over40: 0, over80: 0, f: [fx, fy, fx, fy], r: [rx0, ry0, rx1, ry1], pixels: [], differing: 0, outside: 0 };
      byPair.set(key, acc);
    }
    if (a >= 0 && parts[a].from === parts[b].from && read.some(([u, v]) => differ(a, b, u, v))) acc.differing++;
    acc.over40++;
    if (u0 < 0 || v0 < 0 || u0 >= W || v0 >= H) acc.outside++;
    acc.pixels.push(p);
    if (seam.countedDiff[idx] > SEAM_PX_LEVEL_HIGH) acc.over80++;
    acc.f = [Math.min(acc.f[0], fx), Math.min(acc.f[1], fy), Math.max(acc.f[2], fx), Math.max(acc.f[3], fy)];
    acc.r = [Math.min(acc.r[0], rx0), Math.min(acc.r[1], ry0), Math.max(acc.r[2], rx1), Math.max(acc.r[3], ry1)];
  });
  const name = (k: number): string => (k < 0 ? SEAM_NO_ART : parts[k].name);
  const sorted = [...byPair.values()].sort((x, y) => y.over40 - x.over40 || x.b - y.b || x.a - y.a);
  const width = String(sorted.length).length;
  return sorted.map((acc, i) => {
    // A part over no other art is named first, then SEAM_NO_ART.
    const pair: [string, string] = acc.a < 0 ? [name(acc.b), SEAM_NO_ART] : [name(acc.a), name(acc.b)];
    const file = diagnosticSegment(`${String(i + 1).padStart(Math.max(2, width), '0')}_${pair.map((n) => (n === SEAM_NO_ART ? 'no-art' : n)).join('_')}`, '.png');
    const subjects = pair.filter(p => p !== SEAM_NO_ART);
    const cut = acc.a >= 0 && parts[acc.a].from === parts[acc.b].from ? { cut: { from: parts[acc.a].from, differing_copies_px: acc.differing } } : {};
    return { row: { ...checkRow('seam_pairs', subjects.length === 0 ? 'rig' : subjects.length === 1 ? 'part' : 'pair', false, subjects), parts: pair, px_over_40: acc.over40,
        ...(acc.outside > 0 ? { outside_authored_px: acc.outside } : {}), px_over_80: acc.over80, frame_box: acc.f, rig_box: acc.r, ...cut, picture: `${SEAM_DIR}/${file}` }, pixels: acc.pixels };
  });
}

/** The marks a seam picture draws: the counted pixels of its pair, and the box round them. */
export const SEAM_MARK: readonly [number, number, number] = [255, 0, 255];
export const SEAM_BOX: readonly [number, number, number] = [0, 255, 255];

/**
 * A seam row's picture: the setup-pose frame with the pair's counted pixels
 * painted {@link SEAM_MARK} and the rectangle one pixel outside its
 * `frame_box` drawn {@link SEAM_BOX} where it falls inside the frame. Every
 * other pixel is the frame's own, opaque. `pixels` are the row's counted
 * pixels, by index into the frame.
 */
export function seamPicture(frame: Raster, row: SeamPairRow, pixels: readonly number[]): Raster {
  const out = newRaster(frame.width, frame.height);
  out.data.set(frame.data);
  for (let p = 0; p < frame.width * frame.height; p++) out.data[p * 4 + 3] = 255;
  const paint = (x: number, y: number, rgb: readonly [number, number, number]): void => {
    if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) return;
    out.data.set(rgb, (y * frame.width + x) * 4);
  };
  const [x0, y0, x1, y1] = row.frame_box;
  for (let x = x0 - 1; x <= x1 + 1; x++) {
    paint(x, y0 - 1, SEAM_BOX);
    paint(x, y1 + 1, SEAM_BOX);
  }
  for (let y = y0 - 1; y <= y1 + 1; y++) {
    paint(x0 - 1, y, SEAM_BOX);
    paint(x1 + 1, y, SEAM_BOX);
  }
  for (const p of pixels) paint(p % frame.width, Math.floor(p / frame.width), SEAM_MARK);
  return out;
}

/** Python's `round(x, 3)` for the figures written: to three places, on the value's exact decimal expansion. */
function round3(x: number): number {
  return Number(x.toFixed(3));
}

/** Python's `round(x, 6)` for the frame scale written: to six places, on the value's exact decimal expansion. */
function round6(x: number): number {
  return Number(x.toFixed(6));
}

/** The seam's count in rig pixels (issue #216): the frame pixels over {@link SEAM_PX_LEVEL} divided by the square of the frame scale. */
export function seamRigPx(over40: number, scale: number): number {
  return over40 / (scale * scale);
}

/** {@link seamRigPx} as the console and the refusal print it, to two places. */
export function seamRigPxText(over40: number, scale: number): string {
  return seamRigPx(over40, scale).toFixed(2);
}

/**
 * The seam bar, on the figures as check.json writes them: the mean (rounded
 * to three places) over {@link SEAM_MEAN_BAR}, or more than
 * {@link SEAM_PX_BAR} rig pixels over {@link SEAM_PX_LEVEL} — the frame count
 * over the square of the written frame scale (issue #216).
 */
function seamFails(mean: number, over40: number, scale: number): boolean {
  return mean > SEAM_MEAN_BAR || seamRigPx(over40, scale) > SEAM_PX_BAR;
}

/** A seam row as the console prints it: the pair, the frame, the counts, both boxes and the picture. */
export function seamPairText(row: SeamPairRow): string {
  const q = (n: string): string => (n === SEAM_NO_ART ? n : `"${n}"`);
  const box = (b: readonly number[]): string => `x ${b[0]}..${b[2]}, y ${b[1]}..${b[3]}`;
  const cut =
    row.cut === undefined
      ? ''
      : `; one layer cut in two (both from ${row.cut.from}): ${row.cut.differing_copies_px} of these px read a pixel both parts hold in different colours. Along a cut line the render draws the upper part's resampled edge over the lower part's own resampled copy, so it parts from the flat stack where the two copies differ and where the art changes colour across the line; a wider cuts[].overlap moves neither, a polygon edge through art of one colour on both sides, in both copies, does`;
  return `${q(row.parts[0])} / ${q(row.parts[1])} at the setup pose: ${row.px_over_40} px over ${SEAM_PX_LEVEL} (${row.px_over_80} over ${SEAM_PX_LEVEL_HIGH}), frame box ${box(row.frame_box)}, rig box ${box(row.rig_box)}, picture ${row.picture}${cut}`;
}

// ---------------------------------------------------------------------------
// the setup pose against the painting (issue #77)
// ---------------------------------------------------------------------------

/** The line `--source` adds: the setup pose against the painting, with assemble's recomposite figures. */
export const SOURCE_LINE = 'SETUP_POSE_VS_SOURCE';

/** The name the setup pose's coverage goes by where assemble's measure names a part. */
export const SETUP_POSE_COVER = '(setup pose)';

/** The throwaway rig whose every slot is tinted black, rendered beside the setup-pose still: the coverage the opaque render does not carry. */
const BLACK_RIG = 'rig_black.json';

/**
 * The rig with every slot tinted black (`color` `000000` with the slot's own
 * alpha kept, and `dark` `000000` where the slot has one), so the setup pose
 * drawn from it is the render's background times what the art lets through.
 */
export function blackRig(rig: Record<string, unknown>): Record<string, unknown> {
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).map((s) => {
    if (!isRecord(s)) return s;
    const alpha = typeof s.color === 'string' && s.color.length === 8 ? s.color.slice(6) : 'ff';
    return { ...s, color: `000000${alpha}`, ...(s.dark === undefined ? {} : { dark: '000000' }) };
  });
  return { ...rig, slots };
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

export const COMPOSED_CHARACTER_BAR_IDS = [
  'seam',
  'BREATH_VISIBLE',
  'BLINK_NO_HOLE',
  'TIP_OVER_ROOT',
  'STILL_REGIONS_DARK',
  'FEET_STAY_LEVEL',
  'STRESS_OFF_CHAIN',
  'LIMB_ONE_BONE',
  'SEAM_OVER_RANGE',
  'SEAM_OVER_MOTION',
] as const;

export type ComposedCharacterBarId = (typeof COMPOSED_CHARACTER_BAR_IDS)[number];
export type ComposedCharacterBarOutcomes = Record<ComposedCharacterBarId, CheckBarOutcome>;

/** Per-character manifest figures recorded under `check.json`'s `characters.<id>` on a composed rig (issue #1679). */
export interface ComposedCharacterCheckFigures {
  offset: [number, number];
  scale?: number;
  bar_outcomes: ComposedCharacterBarOutcomes;
  seam_mean: number | null;
  seam_px_over_40: number | null;
  seam_px_over_80: number | null;
  seam_frame_scale: number | null;
  seam_scope?: SeamScope;
  seam_border?: { frame_px_left_out: number; px_over_40_left_out: number };
  seam_pairs?: SeamPairRow[];
  BREATH_VISIBLE: JudgementLine;
  BLINK_NO_HOLE: JudgementLine;
  TIP_OVER_ROOT: JudgementLine;
  STILL_REGIONS_DARK: JudgementLine;
  [LEVEL_LINE]?: LevelLine;
  [STRESS_LINE]?: JudgementLine;
  [LIMB_LINE]?: LimbLine;
  [SWEEP_LINE]?: SweepLine;
  [MOTION_SEAM_LINE]?: MotionSeamLine;
  [PHYSICS_CONTRIBUTES_LINE]?: PhysicsContributionLine;
  RECOMPOSITE_HOLES: ReportedLine;
  SETUP_POSE_VS_SOURCE?: ReportedLine;
  skipped?: { seam?: string };
}

export interface ComposedCharacterReport {
  id: string;
  offset: [number, number];
  scale: number;
  figures: ComposedCharacterCheckFigures;
  seamViewport: Viewport | null;
  motionSeam: MotionSeamLine;
  backgroundRows: MotionBackgroundRow[];
  physics: PhysicsContributionLine;
  sweepSteps: Map<string, { left: number; right: number }>;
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

/**
 * The bar over every animation, the idle included (issues #320, #333): no mesh
 * triangle turned over against the setup pose on any frame, on rig-c's own
 * reading —
 * `rigc render --folds`, one run over every animation the build holds — and
 * not a reading of this package's. A fold the art means is declared in the
 * requirements file's `may_fold`, by slot and animation with its why, and is
 * named and not held to the bar.
 *
 * ⭐ **Judged with physics on, and read again with the physics constraints left
 * out** (issue #363; before it, only the latter, from the same build as the loop,
 * {@link withoutPhysics}). rig-c's render steps physics by 1/fps
 * from frame 0, so a fold a physics constraint makes is the sampling rate's:
 * on the public `scarf` example `hop` folds `bottomwear` (3 of 308 triangles,
 * frames 7-8) at 12 fps, and at none of 10, 15, 24, 30, 36, 48 and 60 fps;
 * `hair_front` at 6 fps; and nothing at 6, 12 or 24 fps with its 30 physics
 * constraints left out [measured for issue #320, rigc 2.47.1, a scratch run,
 * not tracked]. The keys and weights fold at every rate or at none that the
 * sampling resolves; the rate a consumer steps physics at is the scene's.
 *
 * The idle is read like any other animation (issue #333): `TEXTURE_STRETCH`
 * reads how far the idle's triangles stretch, and a triangle that turns inside
 * out is this bar's. Written whenever the motion holds an animation, so a rig
 * of the idle alone writes it too; on the public examples and the trailer no
 * idle folds, keys only [measured for issue #333, rigc 2.47.1, a scratch run,
 * not tracked].
 */
export const FOLD_LINE = 'ANIMATIONS_DO_NOT_FOLD';

/**
 * The bar over every animation, the idle included, for a `footwear` part that
 * rides a bone hanging from another (issue #348): while a bone above the
 * part's bone is turned, the part's drawing stays within
 * {@link LEVEL_BAR_DEGREES} of its setup pose.
 *
 * ⭐ **What the rig declares, and nothing else.** The feet are the parts
 * parts.json says come from a See-through `footwear` layer (the feet
 * `BREATH_VISIBLE` and `STILL_REGIONS_DARK` read); each one's bone is the bone
 * rig.json's slot of the same name sits on, and "the shin" is whatever bone
 * that bone hangs from, read off rig.json's `parent` — nothing here knows a
 * foot or a shin by name. A part on a bone with no parent (`root`, as on every
 * public example) hangs from nothing, so it is not read; a rig with no such
 * part, or no animation, writes no line, and its check.json keeps the keys it
 * always had.
 *
 * - **Posed**: a frame on which some bone above the part's bone — its parent,
 *   or any bone over that up to the root — has a world rotation other than
 *   its setup pose's, read off the `geometry.json` rig-c's render writes. The
 *   nearest such bone is named, with its turn. No threshold: a frame is posed
 *   or it is not.
 * - **The sole's angle**: the part's drawing has no sole a program can find,
 *   so what is held is the drawing itself — the turn of the least-squares
 *   rotation carrying its setup-pose vertices onto the frame's, both centred,
 *   from the same `geometry.json` ({@link drawingTurn}). For a region, its four
 *   corners turn rigidly with its bone and this is the bone's turn exactly;
 *   for a mesh it is the best rotation the skinned vertices admit. Level is
 *   the setup pose, the painting's own: the check cannot see where the sole is
 *   drawn, and the setup pose is the art as painted.
 * - **The bar** is {@link LEVEL_BAR_DEGREES}, HQ's line — not a figure measured
 *   here, and stated as HQ's wherever it is printed.
 *
 * Read off the fold render ({@link FOLD_LINE}), which then also writes
 * `--geometry`: the same build, with its physics constraints left out, at the
 * same rate. A part no frame poses says SKIP in its row; a line every row of
 * which says SKIP says SKIP and is not counted as measured.
 */
export const LEVEL_LINE = 'FEET_STAY_LEVEL';

/** Issue #349: every limb part rides its one bone ({@link limbLine}). */
export const LIMB_LINE = 'LIMB_ONE_BONE';

/**
 * `SEAM_OVER_RANGE` (issue #360, item 13): the seam bar read with each limb
 * joint bent, not only at rest. Every lower segment `parts.json` records with
 * a `range` — its config segment's, `[min, max]` degrees from rest — is posed
 * at `min`, at the middle `(min + max) / 2` and at `max`, each angle once in
 * that order ({@link sweepAngles}), by a `rotate` key on its bone (rigc's
 * sense: counter-clockwise on screen), one joint per animation, on a throwaway
 * copy of the rig with its physics constraints left out.
 *
 * - **What is compared.** At each pose, two renders of one build on one grid:
 *   the copy as it is, and the copy with the joint's own art drawn under the
 *   limb ({@link sweepUnderlay}) — the limb's parts composited at rest,
 *   inside the cap's disc (`limb.cap.at` and `radius`), one pixel in from
 *   every edge of what is opaque there — as a region on the bone the joint's
 *   bone hangs from, so it does not turn, in a slot just before the limb's
 *   first. Where the bent limb still covers the disc the two are the same
 *   picture; where the bend uncovers it, the second shows the joint's art and
 *   the first what lies behind the limb. At rest the limb's parts cover every
 *   one of those pixels opaquely, and the one-pixel margin is the reach of a
 *   bilinear sample, so the underlay never half-shows at an edge the limb
 *   draws.
 * - **The bar is the rest-pose seam's, unchanged.** {@link seamFigures} on the
 *   pair — the second render as the reference, on the first's own grid, so the
 *   map is the identity — and {@link seamFails}: mean |d| at most
 *   {@link SEAM_MEAN_BAR}, at most {@link SEAM_PX_BAR} rig px over
 *   {@link SEAM_PX_LEVEL}, the count divided by the frame scale squared. No
 *   threshold is new.
 * - **A disc cap is held to its promise** (issue #360, unit B). A joint whose
 *   cap record says `shape: "disc"` (`cap_shape: "disc"` in the config) is
 *   also a FAIL at a pose where any frame pixel of the comparison is over
 *   {@link SEAM_PX_LEVEL}: the disc is the cap's whole claim, so one uncovered
 *   pixel of it is one too many. The level is the seam's; the count's bar is
 *   the card's ("the joint disc holds no background pixel"), not a figure
 *   measured here. Its row says `shape: "disc"`.
 * - **So is a ball** (issue #598). A joint whose cap record says
 *   `shape: "ball"` (`cap_shape: "ball"`, issue #579) is held to the same
 *   rule over the same comparison, and its row says `shape: "ball"`. The
 *   comparison already reads the whole disc — the underlay is the limb's art
 *   at rest inside the disc on both sides of the joint line — and the whole
 *   disc is what a ball writes (its lower half into the lower piece), so the
 *   rule reads both halves: a ball whose lower half the art does not give
 *   shows it at a bend. No row of a rig without `"disc"` or `"ball"` changes.
 * - **Opt-in by construction.** Written only when `parts.json` holds a limb
 *   record with a `range`; a rig without one renders nothing more and writes
 *   what it wrote.
 */
export const SWEEP_LINE = 'SEAM_OVER_RANGE';

/** HQ's line (rig-c/parts#347 ruling 4, issue #348): the sole within ±10 degrees of level while the shin is posed. Not measured here. */
export const LEVEL_BAR_DEGREES = 10;

/** Where the bar comes from, as the line and check.json state it. */
export const LEVEL_BAR_SOURCE = "HQ's line (rig-c/parts#347 ruling 4), not a figure measured here";

/**
 * The bar on a sleeve whose mesh is weighted to a bone off its chain (issue
 * #347). The chain's first link is turned through {@link STRESS_TURNS} on a
 * throwaway copy of the rig; rigc poses each turn and writes its
 * `geometry.json`; the part's worst edge, max(ratio, 1/ratio) against the
 * setup pose ({@link stretchFigures}, the quantity `TEXTURE_STRETCH` reads),
 * must read {@link STRESS_RIGID} at {@link STRESS_PLACES} places. A part
 * weighted to its chain alone turns rigidly with the link, so it reads exactly
 * that; a vertex weighted to a bone the turn does not move is pulled between
 * the two, and the line names that bone — the segment on it in the config's
 * `meshes.<part>.segments`.
 *
 * - **The bar is the rigid reading, not a margin.** Measured for issue #347
 *   (rigc 2.47.1, scratch runs, not tracked): the `handwear_*` parts of
 *   `demo` and of the exam-01 test rig, their chest segment dropped, read
 *   1.0000038 to 1.0000090 over the three turns of each sleeve — float32 bone
 *   arithmetic — and 1.0000 at four places; with the segment, 2.41 to 1498.
 * - **The turns are interim** (issue #347, HQ's ruling 1): ±90° and 180° on
 *   the first link, the card's arm raised, arm across and arm behind the head,
 *   until a config block names each limb and its joint's declared range — the
 *   stress check then poses each limb at its range's ends.
 * - **Which parts: those from a See-through `handwear` layer**
 *   ({@link STRESS_TAGS}) whose weights ride exactly one chain the idle keys
 *   ({@link chainsCarrying}). A part riding two chains (one mesh for both
 *   sleeves) stretches between them by construction when one turns, and is
 *   listed as not read with that reason. The scope is the tag and not every
 *   one-chain part: `reference-demo`'s `hairpin` rides its tassel's chain and
 *   the pin's bone, a pendant the idle swings a few degrees, and reads 23.7
 *   with its tassel turned 180° (issue #347, scratch run) — a figure for the
 *   limbs block to scope, not a defect this line was asked to name.
 */
export const STRESS_LINE = 'STRESS_OFF_CHAIN';

/** The base bars: the gate, the reference's two, then the judgement lines. */
export const BARS = ['gate', 'loop', 'seam', ...JUDGEMENT_LINES] as const;

/**
 * `SEAM_OVER_MOTION` (issue #493): every declared neighbour pair read in every
 * animation `motion.json` holds, the idle included, by rig-c's seam reading
 * (`rigc render --seam`, rig-c 2.60.0). Existing internal-joint and explicit-seam pairs remain **warnings, never bars**. Proven body-root pairs are the exception (issue #686): an active-reading tear fails a counted bar. The
 * owner's ruling (2026-10-18): a seam opening in motion may be intentional, so
 * the line names the pair, the animation, the frames and the cells, and moves
 * neither the exit status nor `check: PASS` for those existing pairs; the summary counts their warnings apart from the bars.
 *
 * The pairs are the ones the inputs declare and nothing else: each limb's
 * consecutive segments in `parts.json` (`config.limbs`, the upper and the
 * segment below each joint) and, under `--requirements`, each `seam`
 * requirement's part and neighbour, then proven body-to-segment-zero pairs resolved from hierarchy, slots and provenance. None declared, the line is a SKIP naming
 * why, never a pass, and `check.json` carries no key for it.
 *
 * **The floor** ({@link openingOverFloor}): a frame's gap or ghost is reported
 * when it holds more cells than its box is long — when it is thicker than one
 * cell. rigc counts a cell drawn when the renderer paints its centre at half
 * opacity or more, so a boundary that moves by less than a cell flips the
 * cells along it in or out: a line of cells one deep, scattered or joined,
 * holds at most as many cells as its box's longer side. A hole of any area
 * holds more. The rule types no number; it is read off rigc's own cell and
 * box, and measured, not chosen: on `examples/wind`'s idle rigc names 43
 * openings over its six limb pairs (28 and 15 frames of the two elbows, 1 to
 * 5 cells, boxes up to 17 cells long) and every one is one cell thick; on
 * rig-c's `gallery/walk` its 13 joint cracks of 1 to 3 cells are too; the
 * ghost rig-c's own reading names on a skirt swung clear of a leg (1564 cells
 * in a box 92 long) is far over it.
 */
export const MOTION_SEAM_LINE = 'SEAM_OVER_MOTION';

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

// ---------------------------------------------------------------------------
// every animation, the idle included, read for folds (issues #320, #333)
// ---------------------------------------------------------------------------

/**
 * The fold render's `--max`, rigc's smallest: `--folds` reads posed vertices
 * in world units, which the frame size does not change (rig-c AUTHORING §8.3),
 * so the frames are drawn as small as rigc draws them and thrown away. On
 * `scarf` the `hop` folds.json was byte-identical at `--max` 16 and 640
 * [measured for issue #320, a scratch run].
 */
export const FOLD_RENDER_MAX = 16;

/** The fold render, under `--out`; removed before the stage returns. */
const FOLD_SCRATCH = '_folds';

/** One side of a mesh's fold reading (with physics on or off): rigc's figures and its printed line. */
export interface FoldSide {
  /** How many frames show a folded triangle. */
  frames: number;
  /** The frame with the most, the earliest on a tie (rigc's `worst`). */
  worst_frame: number;
  /** How many triangles are folded on that frame. */
  worst_triangles: number;
  /** rigc's printed line for the mesh, verbatim (`rigc render --folds`). */
  line: string;
}

/** One mesh that folds in one animation: rigc's figures, with physics on and off side by side, its physics constraints when only physics folds it, the declaration that takes it if any, and rigc's own line. */
export interface FoldRow {
  animation: string;
  slot: string;
  attachment: string;
  /** How many frames show a folded triangle (the active reading, physics on when the rig has physics). */
  frames: number;
  /** The frame with the most, the earliest on a tie (rigc's `worst`). */
  worst_frame: number;
  /** How many triangles are folded on that frame. */
  worst_triangles: number;
  /** How many triangles the mesh has. */
  triangles: number;
  /** The reading with physics on, or null when the mesh folds only with physics off. */
  physics_on: FoldSide | null;
  /** The reading with physics off, or null when that side found no fold or skipped this animation. */
  physics_off: FoldSide | null;
  /** When physics on found a fold and physics off measured none, the physics constraints on the mesh's bones (`<name> on <bone>`); empty otherwise. */
  physics_constraints: string[];
  /** The `may_fold` entry's why when the requirements file declares this slot and animation; null when nothing does. */
  declared: string | null;
  /** rigc's printed line for the mesh, verbatim (`rigc render --folds`). */
  line: string;
}

/** `check.json`'s `ANIMATIONS_DO_NOT_FOLD`: written whenever the motion holds an animation, the idle included. */
export interface FoldsLine {
  status: 'PASS' | 'FAIL';
  /** Every animation read on the original build, the idle included, in motion.json's order. */
  animations: string[];
  fps: number;
  /** How many physics constraints the rig declares ({@link withoutPhysics}) — stepped in `physics_on` and left out in `physics_off`; 0 when the rig has none. */
  physics_left_out: number;
  /** Animations omitted from the keyed build when stripping physics removed their last timeline. */
  physics_off_skipped?: string[];
  /** Every mesh that folds in an animation read, in that animation's order and rigc's mesh order. */
  folding: FoldRow[];
  /** The rows no `may_fold` entry takes: the bar's figure. */
  folding_undeclared: number;
  /** The `may_fold` entries no row matches, each a FAIL — an exception that excepts nothing. */
  declared_not_folding: Array<{ slot: string; animation: string }>;
  /** The bar: undeclared folds, at most this many. */
  bar: number;
}

/** One folding mesh as the reading states it. */
export interface FoldingMesh {
  slot: string;
  attachment: string;
  triangleCount: number;
  frames: number;
  worstFrame: number;
  worstTriangles: number;
  /** The worst frame's folded triangles, by index into the mesh's triangle table, as rigc lists them (issue #567). */
  worstTriangleList: number[];
  line: string;
}

/** The marker rigc prints before each fold line (`rigc render --folds`). */
const FOLD_PRINTED = /^\s*\.\.\s+folds\s+(.*)$/;

/**
 * The folding meshes of each named animation, read off a `rigc render
 * --folds` run over every animation: `frames.json` names each set's
 * directory, each `folds.json` (`rigc-folds/1`) its meshes, and each folding
 * mesh's line is the one rigc printed for it. Refuses (`CHECK_FOLDS_READ`),
 * every problem at once, a set or file that is missing, a file that is not
 * the animation's or not at the rate asked, a field of the wrong shape, and a
 * folding mesh rigc printed no line for.
 */
export function readFoldSets(dir: string, named: readonly string[], fps: number, printed: string): Map<string, FoldingMesh[]> {
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => {
    problems.push({ code: 'CHECK_FOLDS_READ', object, detail });
  };
  const lines = printed.split('\n').map((l) => FOLD_PRINTED.exec(l)?.[1]).filter((l): l is string => l !== undefined);
  const out = new Map<string, FoldingMesh[]>();
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  for (const name of named) {
    const set = sets.find((x) => x.animation === name);
    if (set === undefined || typeof set.dir !== 'string') {
      bad(join(dir, 'frames.json'), `names no frame set for animation ${JSON.stringify(name)}; \`rigc render --folds\` over the build writes one per animation`);
      continue;
    }
    const path = join(dir, set.dir, 'folds.json');
    const file = readJson(path, problems);
    if (file === null) continue;
    if (file.spec !== 'rigc-folds/1') bad(path, `spec is ${JSON.stringify(file.spec)}; "rigc-folds/1" is required`);
    if (file.animation !== name) bad(path, `animation is ${JSON.stringify(file.animation)}; ${JSON.stringify(name)} is required`);
    if (file.fps !== fps) bad(path, `fps is ${JSON.stringify(file.fps)}; ${fps}, the rate asked for, is required`);
    if (!Array.isArray(file.meshes)) {
      bad(path, `meshes is ${JSON.stringify(file.meshes)?.slice(0, 40)}; an array is required`);
      continue;
    }
    const rows: FoldingMesh[] = [];
    file.meshes.forEach((m, i) => {
      const at = `${path} meshes[${i}]`;
      if (!isRecord(m) || typeof m.slot !== 'string' || typeof m.attachment !== 'string' || typeof m.triangleCount !== 'number' || !Array.isArray(m.frames)) {
        bad(at, 'is not { slot, attachment, triangleCount, frames, worst } as rigc-folds/1 writes it');
        return;
      }
      if (m.worst === null) return;
      const worst = isRecord(m.worst) ? m.worst : null;
      if (worst === null || typeof worst.index !== 'number' || !Array.isArray(worst.triangles)) {
        bad(at, `worst is ${JSON.stringify(m.worst)?.slice(0, 40)}; null or { index, triangles, … } is required`);
        return;
      }
      const list = worst.triangles;
      const notIndex = list.findIndex((t) => typeof t !== 'number' || !Number.isInteger(t) || t < 0);
      if (notIndex >= 0) {
        bad(at, `worst.triangles[${notIndex}] is ${JSON.stringify(list[notIndex])}; a triangle index, a whole number from 0, is required`);
        return;
      }
      const prefix = `${JSON.stringify(name)}: mesh "${m.attachment}" (slot "${m.slot}") folds on `;
      const line = lines.find((l) => l.startsWith(prefix));
      if (line === undefined) {
        bad(at, `folds on ${m.frames.length} frame(s), and rigc printed no line beginning ${prefix.trim()}`);
        return;
      }
      rows.push({ slot: m.slot, attachment: m.attachment, triangleCount: m.triangleCount, frames: m.frames.length, worstFrame: worst.index, worstTriangles: list.length, worstTriangleList: list as number[], line });
    });
    out.set(name, rows);
  }
  refuseIfAny(problems);
  return out;
}

/**
 * The physics constraints on the bones a mesh attachment is bound to (or their
 * ancestors, or `<bone>` when a stopped link is bound as `<bone>_d`), in
 * {@link withoutPhysics} order, formatted `"<name> on <bone>"`.
 */
export function meshPhysicsConstraints(rig: Record<string, unknown>, slot: string, attachment: string, physics: readonly LoopPhysics[]): string[] {
  if (physics.length === 0) return [];
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = isRecord(onSlot[attachment]) ? onSlot[attachment] : null;
  const bound = new Set<string>();
  const addWithAncestors = (start: string): void => {
    for (let b: string | null = start; b !== null && !bound.has(b); b = parent.get(b) ?? null) {
      bound.add(b);
      if (b.endsWith('_d')) bound.add(b.slice(0, -2));
    }
  };
  if (att !== null && Array.isArray(att.weights)) {
    for (const v of att.weights) {
      if (!Array.isArray(v)) continue;
      for (const w of v) if (isRecord(w) && typeof w.bone === 'string' && typeof w.weight === 'number' && w.weight > 0) addWithAncestors(w.bone);
    }
  }
  if (bound.size === 0) {
    const slotRec = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find((s) => s.name === slot);
    if (slotRec !== undefined && typeof slotRec.bone === 'string') addWithAncestors(slotRec.bone);
  }
  const direct = physics.filter((p) => bound.has(p.bone));
  return (direct.length > 0 ? direct : physics).map((p) => `${p.name} on ${p.bone}`);
}

/** How many groups of folded triangles {@link foldBonesText} spells out before it counts the rest (issue #567). */
export const FOLD_GROUPS_SHOWN = 3;
/** How many triangle indices one group lists before it counts the rest (issue #567). */
export const FOLD_TRIANGLES_SHOWN = 6;

/**
 * Issue #567: what the folded triangles of a mesh's worst frame hang on, read off rig.json and motion.json, in the
 * stretch line's shape ({@link edgeBonesText}, issue #314) — so the cause reads off the line rather than off a hand
 * decoding of the weight runs. Each folded triangle's vertices are its three entries in the attachment's `triangles`
 * (rigc names a triangle by that index); each vertex's dominant bone is its largest weight (equal weights in rig.json's
 * order, as {@link edgeBonesText} ranks them); the triangles whose vertices share one set of dominant bones are one
 * group, in the order of their first triangle, the set written in rig.json's bone order. Each group lists its first
 * {@link FOLD_TRIANGLES_SHOWN} triangles and counts the rest, and spells out its first triangle's vertices with
 * {@link edgeBonesText}; the first {@link FOLD_GROUPS_SHOWN} groups are written and the rest counted. An attachment
 * the skin does not hold, a mesh with no triangle table, or a triangle the table does not reach is said rather than
 * guessed.
 */
export function foldBonesText(rig: Record<string, unknown>, motion: Record<string, unknown>, slot: string, attachment: string, frame: number, triangles: readonly number[], context?: WeightStepContext): string {
  const head = `at worst frame ${frame}`;
  if (triangles.length === 0) return `${head} rigc lists no folded triangle`;
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = onSlot[attachment];
  if (!isRecord(att)) return `${head} the folded triangles' bones are not read: rig.json's default skin holds no attachment "${attachment}" on slot "${slot}"`;
  const table = att.triangles;
  if (!Array.isArray(table) || !table.every((x) => typeof x === 'number' && Number.isInteger(x) && x >= 0)) return `${head} the folded triangles' bones are not read: rig.json's mesh "${attachment}" holds no triangle table of vertex indices`;
  const count = Math.floor(table.length / 3);
  const outside = triangles.filter((t) => t >= count);
  if (outside.length > 0) return `${head} the folded triangles' bones are not read: rig.json's mesh "${attachment}" lists ${count} triangle(s), and rigc names triangle ${outside.join(', ')}`;
  const verticesOf = (t: number): number[] => [table[3 * t] as number, table[3 * t + 1] as number, table[3 * t + 2] as number];
  const weights = Array.isArray(att.weights) ? att.weights : null;
  if (weights === null || verticesOf(triangles[0]).some((v) => !Array.isArray(weights[v]))) return `${head}, triangle ${triangles[0]} (vertices ${verticesOf(triangles[0]).join(' ')}): ${edgeBonesText(rig, motion, slot, attachment, verticesOf(triangles[0]))}`;
  const order = new Map((Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).map((b, i) => [String(b.name), i]));
  const dominant = (v: number): string | null => {
    const raw = weights[v];
    if (!Array.isArray(raw)) return null;
    const list = raw.filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') as Array<{ bone: string; weight: number }>;
    const top = [...list].sort((a, b) => b.weight - a.weight)[0];
    return top === undefined ? null : top.bone;
  };
  const groups: Array<{ key: string; bones: string[]; triangles: number[] }> = [];
  for (const t of triangles) {
    const vs = verticesOf(t);
    const doms = vs.map(dominant);
    if (doms.some((d) => d === null)) {
      groups.push({ key: `\u0000${t}`, bones: [], triangles: [t] });
      continue;
    }
    const bones = [...new Set(doms as string[])].sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) || (a < b ? -1 : a > b ? 1 : 0));
    const key = bones.join('\u0000');
    const g = groups.find((x) => x.key === key);
    if (g === undefined) groups.push({ key, bones, triangles: [t] });
    else g.triangles.push(t);
  }
  const quoted = (l: readonly string[]): string => l.map((n) => `"${n}"`).join(', ');
  const shown = groups.slice(0, FOLD_GROUPS_SHOWN).map((g) => {
    const first = g.triangles[0];
    const vs = verticesOf(first);
    const more = g.triangles.length - FOLD_TRIANGLES_SHOWN;
    const which = g.triangles.length === 1 ? `triangle ${first}` : `triangles ${g.triangles.slice(0, FOLD_TRIANGLES_SHOWN).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
    const by = g.bones.length === 0 ? '' : ` dominated by ${quoted(g.bones)}`;
    const spelled = g.triangles.length === 1 ? `vertices ${vs.join(' ')}` : `triangle ${first}, vertices ${vs.join(' ')}`;
    const step = weightStepText(rig, slot, attachment, vs, context);
    return `${which}${by} (${spelled}: ${edgeBonesText(rig, motion, slot, attachment, vs)}${step === '' ? '' : `; ${step}`})`;
  });
  const rest = groups.slice(FOLD_GROUPS_SHOWN);
  const restText = rest.length === 0 ? '' : `; … and ${rest.length} more group(s), ${rest.reduce((n, g) => n + g.triangles.length, 0)} triangle(s)`;
  return `${head} the ${triangles.length} folded triangle(s) hang on, by the bone each vertex weighs most: ${shown.join('; ')}${restText}`;
}

/**
 * The fold line (issues #320, #333, #363) from the reading: posed with physics
 * stepping on the render clock (`readings`, and `readingsWithoutPhysics`
 * beside it when the rig declares physics constraints), every folding mesh a
 * row reporting `physics_on` and `physics_off` side by side, a row no
 * `may_fold` entry takes a `CHECK_ANIMATIONS_DO_NOT_FOLD` problem naming the
 * animation, the slot, the physics constraint(s) on its bones and the worst
 * frame when the fold appears only with physics on, and rigc's line, and an
 * entry no row matches a problem of its own — a declaration that excepts
 * nothing. Since issue #567 the problem also names, for the worst frame's
 * folded triangles, the bones their vertices weigh most ({@link foldBonesText},
 * read off `rig` and `motion`).
 */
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
  const offSkipped = new Set(physicsOffSkipped);
  const toSide = (m: FoldingMesh | undefined): FoldSide | null =>
    m === undefined ? null : { frames: m.frames, worst_frame: m.worstFrame, worst_triangles: m.worstTriangles, line: m.line };
  const folding: FoldRow[] = [];
  // Issue #567: each row's worst triangles, kept beside the row rather than in it, so check.json's row is unchanged.
  const worstOf = new Map<FoldRow, readonly number[]>();
  for (const name of named) {
    const onList = readings.get(name) ?? [];
    const offList = readingsWithoutPhysics.get(name) ?? [];
    const seen = new Set<string>();
    const keys: Array<{ slot: string; attachment: string }> = [];
    for (const m of [...onList, ...offList]) {
      const k = `${m.slot}\0${m.attachment}`;
      if (!seen.has(k)) {
        seen.add(k);
        keys.push({ slot: m.slot, attachment: m.attachment });
      }
    }
    for (const { slot, attachment } of keys) {
      const on = onList.find((m) => m.slot === slot && m.attachment === attachment);
      const off = offList.find((m) => m.slot === slot && m.attachment === attachment);
      const primary = (on ?? off) as FoldingMesh;
      const entry = mayFold.find((e) => e.slot === slot && e.animation === name);
      const onlyPhysicsOn = on !== undefined && off === undefined && !offSkipped.has(name);
      const constraints = onlyPhysicsOn ? meshPhysicsConstraints(rig, slot, attachment, physicsList) : [];
      const row: FoldRow = {
        ...checkSlotRow('ANIMATIONS_DO_NOT_FOLD.folding', entry === undefined, slot, slotParts),
        animation: name,
        slot,
        attachment,
        frames: primary.frames,
        worst_frame: primary.worstFrame,
        worst_triangles: primary.worstTriangles,
        triangles: primary.triangleCount,
        physics_on: toSide(on),
        physics_off: toSide(off),
        physics_constraints: constraints,
        declared: entry === undefined ? null : entry.why,
        line: primary.line,
      };
      folding.push(row);
      worstOf.set(row, primary.worstTriangleList);
    }
  }
  const physics = (name: string): string =>
    physicsLeftOut === 0
      ? ''
      : `, with its ${physicsLeftOut} physics constraint(s) ${offSkipped.has(name) ? 'on' : 'on and off'}`;
  for (const r of folding) {
    if (r.declared !== null) continue;
    const sideClause =
      offSkipped.has(r.animation)
        ? ' (physics off: SKIP — removing physics leaves no timeline)'
        : r.physics_on !== null && r.physics_off === null && physicsLeftOut > 0
        ? ` (physics on: ${r.physics_on.frames} frame(s), worst frame ${r.physics_on.worst_frame} (${r.physics_on.worst_triangles}/${r.triangles} triangle(s)); physics off: 0 frame(s); physics constraint(s) on mesh "${r.attachment}": ${r.physics_constraints.join(', ')})`
        : r.physics_on !== null && r.physics_off !== null && physicsLeftOut > 0
          ? ` (physics on: ${r.physics_on.frames} frame(s), worst frame ${r.physics_on.worst_frame}; physics off: ${r.physics_off.frames} frame(s), worst frame ${r.physics_off.worst_frame})`
          : r.physics_on === null && r.physics_off !== null && physicsLeftOut > 0
            ? ` (physics on: 0 frame(s); physics off: ${r.physics_off.frames} frame(s), worst frame ${r.physics_off.worst_frame})`
            : '';
    problems.push({
      code: `CHECK_${FOLD_LINE}`,
      object: `animation "${r.animation}", mesh "${r.attachment}" (slot "${r.slot}")`,
      detail: `rigc render --folds at ${fps} fps${physics(r.animation)}${sideClause}: ${r.line}; ${foldBonesText(rig, motion, r.slot, r.attachment, r.worst_frame, worstOf.get(r) ?? [], context)}; no triangle turned over against the setup pose is required — a fold the art means is declared in the --requirements file's may_fold, { "slot": "${r.slot}", "animation": "${r.animation}", "why": … }`,
    });
  }
  const declaredNotFolding = mayFold.filter((e) => !folding.some((r) => r.slot === e.slot && r.animation === e.animation)).map((e) => ({ ...checkSlotRow('ANIMATIONS_DO_NOT_FOLD.declared_not_folding', true, e.slot, slotParts), slot: e.slot, animation: e.animation }));
  for (const e of declaredNotFolding) {
    problems.push({
      code: `CHECK_${FOLD_LINE}`,
      object: `${requirementsPath ?? 'the requirements file'} may_fold (slot "${e.slot}", animation "${e.animation}")`,
      detail: `declares a fold, and rigc render --folds at ${fps} fps${physics(e.animation)} reads no folded triangle on slot "${e.slot}" in animation "${e.animation}"; an exception that excepts nothing is taken out of the file`,
    });
  }
  const undeclared = folding.filter((r) => r.declared === null).length;
  return {
    status: undeclared === 0 && declaredNotFolding.length === 0 ? 'PASS' : 'FAIL',
    animations: [...named],
    fps,
    physics_left_out: physicsLeftOut,
    ...(physicsOffSkipped.length === 0 ? {} : { physics_off_skipped: [...physicsOffSkipped] }),
    folding,
    folding_undeclared: undeclared,
    declared_not_folding: declaredNotFolding,
    bar: 0,
  };
}

// ---------------------------------------------------------------------------
// the feet stay level while a bone above them turns (issue #348)
// ---------------------------------------------------------------------------

/** A `footwear` part on a bone that hangs from another, as rig.json declares it. */
export interface LevelFoot {
  part: string;
  /** The bone the part's slot sits on. */
  bone: string;
  /** That bone's parent in rig.json. */
  hangs_from: string;
}

/** The frame a foot's drawing turned furthest on, among the frames a bone above it was turned. */
export interface LevelWorst {
  animation: string;
  frame: number;
  time: number;
  /** The drawing's turn from its setup pose, degrees, CCW, six places. */
  degrees: number;
  /** The nearest bone above the part's bone that is turned on that frame, and its turn. */
  turned: string;
  turned_degrees: number;
  /** The bones from the part's bone up to `turned`, `turned` left out, each with its inherit mode as rig.json writes it ("normal", rig-c's default, where it writes none). */
  through: Array<{ bone: string; inherit: string }>;
}

export interface LevelRow extends LevelFoot {
  status: 'PASS' | 'FAIL' | 'SKIP';
  /** Frames, over every animation, on which a bone above the part's bone is turned and the part is shown. */
  frames_posed: number;
  worst: LevelWorst | null;
}

/** `check.json`'s `FEET_STAY_LEVEL`. */
export interface LevelLine {
  status: 'PASS' | 'FAIL' | 'SKIP';
  /** Only on a SKIP: why nothing was measured. */
  reason?: string;
  animations: string[];
  fps: number;
  physics_left_out: number;
  bar_degrees: number;
  bar: string;
  feet: LevelRow[];
}

/** The `footwear` parts the line reads (module comment above {@link LEVEL_LINE}), in parts.json's order: each on a slot of its name whose bone has a parent. */
export function levelFeet(parts: PartsFile, rig: Record<string, unknown>): LevelFoot[] {
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const out: LevelFoot[] = [];
  for (const p of partsTagged(parts, FEET_TAGS)) {
    const slot = slots.find((sl) => sl.name === p.name);
    if (slot === undefined || typeof slot.bone !== 'string') continue;
    const bone = bones.find((b) => b.name === slot.bone);
    if (bone === undefined || typeof bone.parent !== 'string') continue;
    out.push({ part: p.name, bone: slot.bone, hangs_from: bone.parent });
  }
  return out;
}

/**
 * The turn, in degrees CCW (y up), of the least-squares rotation carrying the
 * points `rest` onto `posed` (flat `x, y` lists, one point per pair), both
 * centred on their means: atan2(Σ (r × p), Σ (r · p)). Null when the sums are
 * both 0 — fewer than two distinct points, so no direction to turn.
 */
export function drawingTurn(rest: readonly number[], posed: readonly number[]): number | null {
  const n = rest.length / 2;
  let rx = 0;
  let ry = 0;
  let px = 0;
  let py = 0;
  for (let i = 0; i < n; i++) {
    rx += rest[2 * i];
    ry += rest[2 * i + 1];
    px += posed[2 * i];
    py += posed[2 * i + 1];
  }
  rx /= n;
  ry /= n;
  px /= n;
  py /= n;
  let cross = 0;
  let dot = 0;
  for (let i = 0; i < n; i++) {
    const ax = rest[2 * i] - rx;
    const ay = rest[2 * i + 1] - ry;
    const bx = posed[2 * i] - px;
    const by = posed[2 * i + 1] - py;
    cross += ax * by - ay * bx;
    dot += ax * bx + ay * by;
  }
  if (cross === 0 && dot === 0) return null;
  return (Math.atan2(cross, dot) * 180) / Math.PI;
}

/** A bone's turn from its setup pose to a frame, degrees CCW in (-180, 180], off the two world matrices. */
export function boneTurn(setup: BoneWorld, frame: BoneWorld): number {
  return normaliseDegrees(((Math.atan2(frame.c, frame.a) - Math.atan2(setup.c, setup.a)) * 180) / Math.PI);
}

/** One animation's frames as the fold render wrote them with `--geometry`: the set and its geometry file. */
export interface LevelReading {
  animation: string;
  set: FrameSet;
  geometryPath: string;
}

/**
 * The line from the feet and the readings (module comment above
 * {@link LEVEL_LINE}); each FAIL row adds one `CHECK_FEET_STAY_LEVEL` problem
 * naming the part, its bone, the frame and the bones the turn came through.
 */
export function levelLine(feet: readonly LevelFoot[], rig: Record<string, unknown>, readings: readonly LevelReading[], fps: number, physicsLeftOut: number, problems: Problem[]): LevelLine {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const parentOf = (n: string): string | null => {
    const b = bones.find((x) => x.name === n);
    return b !== undefined && typeof b.parent === 'string' ? b.parent : null;
  };
  const inheritOf = (n: string): string => {
    const b = bones.find((x) => x.name === n);
    return b !== undefined && typeof b.inherit === 'string' ? b.inherit : 'normal';
  };
  const rows: LevelRow[] = feet.map((f) => ({ ...f, status: 'SKIP', frames_posed: 0, worst: null }));
  for (const r of readings) {
    const geo = readGeometry(r.geometryPath, r.set.written);
    if (geo === null) geometryProblem(r.geometryPath, `does not exist; \`rigc render --folds --geometry\` writes it, and ${LEVEL_LINE} is read off it`);
    const shown = attachmentPoses(r.geometryPath, r.set.written);
    const tracks = new Map<string, BoneTrack>();
    const track = (n: string): BoneTrack => {
      const got = tracks.get(n) ?? boneTrackOf(geo, r.geometryPath, r.set, n);
      if (typeof got === 'string') return geometryProblem(r.geometryPath, got);
      tracks.set(n, got);
      return got;
    };
    for (const row of rows) {
      const above: string[] = [];
      for (let b: string | null = row.hangs_from; b !== null; b = parentOf(b)) above.push(b);
      r.set.frames.forEach((_, i) => {
        const turned = above.find((b) => {
          const t = track(b);
          return boneTurn(t.setup, t.frames[i]) !== 0;
        });
        if (turned === undefined) return;
        const at = shown[i].get(row.part);
        if (at === undefined) return;
        const deg = drawingTurn(at.rest, at.posed);
        if (deg === null) return;
        row.frames_posed++;
        const degrees = round6(deg);
        if (row.worst !== null && Math.abs(degrees) <= Math.abs(row.worst.degrees)) return;
        const t = track(turned);
        const through: Array<{ bone: string; inherit: string }> = [];
        for (let b: string | null = row.bone; b !== null && b !== turned; b = parentOf(b)) through.push({ ...checkRow('FEET_STAY_LEVEL.feet[].worst.through', 'rig', false, []), bone: b, inherit: inheritOf(b) });
        row.worst = { animation: r.animation, frame: r.set.frames[i].index, time: t.times[i], degrees, turned, turned_degrees: round6(boneTurn(t.setup, t.frames[i])), through };
      });
    }
  }
  for (const row of rows) {
    if (row.worst === null) continue;
    row.status = Math.abs(row.worst.degrees) > LEVEL_BAR_DEGREES ? 'FAIL' : 'PASS';
  }
  const physics = physicsLeftOut === 0 ? '' : `, its ${physicsLeftOut} physics constraint(s) left out`;
  for (const row of rows) {
    if (row.status !== 'FAIL' || row.worst === null) continue;
    const w = row.worst;
    const how = w.through.map((x) => `"${x.bone}" (inherit ${x.inherit})`).join(', then ');
    problems.push({
      code: `CHECK_${LEVEL_LINE}`,
      object: `footwear part "${row.part}" on bone "${row.bone}" (hangs from "${row.hangs_from}")`,
      detail:
        `in animation "${w.animation}" frame ${w.frame} (t = ${w.time}s, rigc render --folds --geometry at ${fps} fps${physics}), "${w.turned}" is turned ${w.turned_degrees} degrees from its setup pose and the part's drawing ${w.degrees} degrees; ` +
        `within ±${LEVEL_BAR_DEGREES} degrees of level (its setup pose) is required while a bone above it is turned — ${LEVEL_BAR_SOURCE}. ` +
        `The turn reaches the drawing through ${how}: config.bones' "inherit" on "${row.bone}" says what it takes from "${row.hangs_from}" (rig-c's modes, as its table spells them: ${RIG_BONE_INHERIT.join(', ')})`,
    });
  }
  const status: LevelLine['status'] = rows.some((r) => r.status === 'FAIL') ? 'FAIL' : rows.some((r) => r.status === 'PASS') ? 'PASS' : 'SKIP';
  const names = readings.map((r) => r.animation);
  const line: LevelLine = { status, animations: names, fps, physics_left_out: physicsLeftOut, bar_degrees: LEVEL_BAR_DEGREES, bar: LEVEL_BAR_SOURCE, feet: rows.map(row => ({ ...row, ...checkRow('FEET_STAY_LEVEL.feet', 'part', row.status === 'FAIL', [row.part]) })) };
  if (status === 'SKIP') {
    line.reason = names.length === 0 ? 'no animation remains in the physics-off build'
      : `no frame of ${names.map((n) => `"${n}"`).join(', ')} turns a bone above ${rows.map((r) => `"${r.bone}" (which "${r.part}" rides)`).join(', ')}, so no foot was seen while its leg was posed`;
  }
  return line;
}

// ---------------------------------------------------------------------------
// a part on one chain, posed large (issue #347)
// ---------------------------------------------------------------------------


/** The first link's turns, degrees from its setup rotation (issue #347's card: ±90° and 180°), interim until limbs are declared. */
export const STRESS_TURNS: readonly number[] = [90, -90, 180];

/** The parts the line reads (issue #347): from a See-through layer of these tags. */
export const STRESS_TAGS: readonly BaseTag[] = ['handwear'];

/** The reading a part riding its chain rigidly gives: max(ratio, 1/ratio) of 1. */
export const STRESS_RIGID = 1;

/** The places the reading is held to {@link STRESS_RIGID} at: four, where the rigid parts' float32 noise (at most 9.0e-6 measured) rounds away. */
export const STRESS_PLACES = 4;

/** The stress render, under `--out`; removed before the stage returns. */
const STRESS_SCRATCH = '_stress';

/** The animation one turn of one first link is posed by on the throwaway copy. */
export function stressAnimationName(link: string, turn: number): string {
  return `stress ${link} ${turn}`;
}

/**
 * The stress render's geometry, by animation: `frames.json` names each set's
 * directory and how many frames it wrote, and each `geometry.json` is read by
 * {@link readGeometry}. A set or a file missing is refused
 * (`CHECK_GEOMETRY_FILE`), every one at once.
 */
export function readStressSets(dir: string, named: readonly string[]): Map<string, IdleGeometry> {
  const problems: Problem[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const out = new Map<string, IdleGeometry>();
  for (const name of named) {
    const set = sets.find((x) => x.animation === name);
    if (set === undefined || typeof set.dir !== 'string' || typeof set.written !== 'number') {
      problems.push({ code: 'CHECK_GEOMETRY_FILE', object: join(dir, 'frames.json'), detail: `names no frame set for animation ${JSON.stringify(name)} with its directory and frame count; \`rigc render --geometry\` over the turned copy writes one per animation` });
      continue;
    }
    const path = join(dir, set.dir, GEOMETRY_FILE);
    const geo = readGeometry(path, set.written);
    if (geo === null) problems.push({ code: 'CHECK_GEOMETRY_FILE', object: path, detail: 'does not exist; `rigc render --geometry` writes it, and the stress line reads the part\'s posed mesh from it' });
    else out.set(name, geo);
  }
  refuseIfAny(problems);
  return out;
}

/** A part the line reads: its chain's links from the root, and the bones it is weighted to off that chain, each with how many of its vertices carry it and the largest weight. */
export interface StressPart {
  part: string;
  chain: string[];
  off_chain: Array<{ bone: string; vertices: number; of: number; largest_weight: number }>;
}

/** The parts a handwear tag names that the line reads, and those it does not with the reason. */
export interface StressPlan {
  read: StressPart[];
  notRead: Array<{ part: string; reason: string }>;
}

/**
 * Which handwear parts the line reads (see {@link STRESS_LINE}): a weighted
 * mesh whose bones ride exactly one chain of the idle; for each, the bones
 * off that chain — neither a link nor under one — with their vertex counts
 * and largest weight, read off `rig.json`'s default skin.
 */
export function stressPlan(rig: Record<string, unknown>, motion: Record<string, unknown>, parts: readonly PartRecord[]): StressPlan {
  const read: StressPart[] = [];
  const notRead: StressPlan['notRead'] = [];
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  for (const p of parts) {
    // Issue #349: a limb segment is held to its one bone by LIMB_ONE_BONE, read off rig.json, so it turns rigidly by construction.
    if (p.limb !== undefined) {
      notRead.push({ part: p.name, reason: p.limb.band !== undefined ? `a hybrid joint band (config.limbs.${p.limb.name}), bound to its adjacent carriers by ${LIMB_LINE}; its declared range is read by ${SWEEP_LINE}, with no rigid-stretch promise` : `a limb segment (config.limbs.${p.limb.name}), held to its one bone "${p.limb.bone}" by ${LIMB_LINE}, so it turns rigidly by construction` });
      continue;
    }
    const onSlot = skin[p.name];
    const atts: unknown[] = isRecord(onSlot) ? (isRecord(onSlot[p.name]) ? [onSlot[p.name]] : Object.values(onSlot)) : [];
    const weighted = atts.filter((a): a is Record<string, unknown> & { weights: unknown[] } => isRecord(a) && Array.isArray(a.weights));
    if (weighted.length === 0) {
      notRead.push({ part: p.name, reason: 'it is not a weighted mesh, so it rides one bone whole and cannot stretch' });
      continue;
    }
    const { found } = chainsCarrying(rig, motion, p.name);
    if (found.length !== 1) {
      notRead.push({
        part: p.name,
        reason:
          found.length === 0
            ? 'its weights ride no chain the idle keys, so there is no chain to turn'
            : `its weights ride ${found.length} chains (${found.map((c) => `"${c[0]}"`).join(', ')}): turning one stretches the part toward the other by construction; a part riding one chain is read until a limbs block names each limb`,
      });
      continue;
    }
    const chain = found[0];
    const onChain = (b: string): boolean => {
      const seen = new Set<string>();
      for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
        if (chain.includes(x)) return true;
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
    read.push({ part: p.name, chain, off_chain: [...off].map(([bone, e]) => ({ bone, vertices: e.vertices, of, largest_weight: e.largest })) });
  }
  return { read, notRead };
}

/** The throwaway copy's animations: one per first link and turn, a single `rotate` key at time 0, duration 0. */
export function stressAnimations(plan: StressPlan): Record<string, { duration: number; tracks: Array<{ bone: string; property: string; keys: Array<{ t: number; v: number[] }> }> }> {
  const out: ReturnType<typeof stressAnimations> = {};
  for (const r of plan.read) {
    for (const turn of STRESS_TURNS) out[stressAnimationName(r.chain[0], turn)] = { duration: 0, tracks: [{ bone: r.chain[0], property: 'rotate', keys: [{ t: 0, v: [turn] }] }] };
  }
  return out;
}

/** {@link STRESS_PLACES} places. */
function roundStress(x: number): number {
  const k = 10 ** STRESS_PLACES;
  return Math.round(x * k) / k;
}

/**
 * The line from the renders: `geometry` maps each stress animation to its
 * `geometry.json` read by {@link readGeometry}. Per part and turn, the
 * worst edge of the part's mesh; a reading above {@link STRESS_RIGID} at
 * {@link STRESS_PLACES} places is a `CHECK_STRESS_OFF_CHAIN` problem naming
 * the part, the link and turn, the edge, and the bones off the chain. SKIP,
 * with every part's reason, when no handwear part is read.
 */
export function stressLine(plan: StressPlan, geometry: (animation: string) => IdleGeometry, problems: Problem[]): JudgementLine {
  if (plan.read.length === 0) return skip(plan.notRead.map((n) => `"${n.part}": ${n.reason}`).join('; '));
  const rows: Array<Record<string, unknown>> = [];
  let worst: { part: string; link: string; turn: number; reading: number } | null = null;
  let failed = false;
  for (const r of plan.read) {
    const poses: Array<Record<string, unknown>> = [];
    for (const turn of STRESS_TURNS) {
      const name = stressAnimationName(r.chain[0], turn);
      const geo = geometry(name);
      const m = stretchFigures(
        geo.meshes.filter((x) => x.slot === r.part),
        geo.frames,
      );
      const seen = m.filter((x) => x.max !== null && x.min !== null);
      if (seen.length === 0) {
        poses.push({ ...checkRow('STRESS_OFF_CHAIN.per_part[].poses', 'part', false, [r.part]), turn, unmeasured: `the "${name}" render shows no mesh on slot "${r.part}"` });
        failed = true;
        problems.push({ code: `CHECK_${STRESS_LINE}`, object: `mesh "${r.part}" with "${r.chain[0]}" turned ${turn}°`, detail: `the "${name}" render shows no mesh on slot "${r.part}", so its stretch was not read; a part not read is not a pass` });
        continue;
      }
      let at: StretchAt | null = null;
      let reading = 0;
      for (const x of seen) {
        for (const s of [x.max as StretchAt, x.min as StretchAt]) {
          const v = stretchSeverity(s.ratio);
          if (v > reading) {
            reading = v;
            at = s;
          }
        }
      }
      const shown = roundStress(reading);
      const a = at as StretchAt;
      poses.push({ ...checkRow('STRESS_OFF_CHAIN.per_part[].poses', 'part', shown > STRESS_RIGID, [r.part]), turn, reading: shown, worst: { triangle: a.triangle, edge: a.edge, ratio: round3(a.ratio) } });
      if (worst === null || reading > worst.reading) worst = { part: r.part, link: r.chain[0], turn, reading };
      if (shown > STRESS_RIGID) {
        failed = true;
        const bones = r.off_chain.length === 0 ? 'no vertex is weighted off the chain, so a bone under the chain or the render moves it' : r.off_chain.map((o) => `"${o.bone}" (${o.vertices} of ${o.of} vertices, largest weight ${round3(o.largest_weight)})`).join(', ');
        problems.push({
          code: `CHECK_${STRESS_LINE}`,
          object: `mesh "${r.part}" with chain link "${r.chain[0]}" turned ${turn}°`,
          detail:
            `its worst edge, triangle ${a.triangle} edge ${a.edge.join('-')}, is ${round3(a.ratio)} times its rest length (max(ratio, 1/ratio) ${shown}); ${STRESS_RIGID.toFixed(STRESS_PLACES)}, the part turning rigidly with its chain, is required — ` +
            `it is weighted off the chain to ${bones}: a segment on ${r.off_chain.length === 1 ? `"${r.off_chain[0].bone}"` : 'each of those bones'} in meshes.${r.part}.segments pins the part while the chain turns; drop it, so the part rides its chain alone`,
        });
      }
    }
    rows.push({ ...checkRow('STRESS_OFF_CHAIN.per_part', 'part', poses.some(p => typeof p.reading === 'number' && p.reading > STRESS_RIGID), [r.part]), part: r.part, link: r.chain[0], links: r.chain.length, off_chain: r.off_chain.map((o) => ({ ...o, ...checkRow('STRESS_OFF_CHAIN.per_part[].off_chain', 'part', false, [r.part]), largest_weight: round3(o.largest_weight) })), poses });
  }
  const w = worst as { part: string; link: string; turn: number; reading: number } | null;
  return {
    status: failed ? 'FAIL' : 'PASS',
    tags: [...STRESS_TAGS],
    turns: [...STRESS_TURNS],
    parts_read: plan.read.length,
    reading: w === null ? null : roundStress(w.reading),
    worst: w === null ? null : { part: w.part, link: w.link, turn: w.turn },
    bar: STRESS_RIGID,
    per_part: rows,
    not_read: plan.notRead.map(r => ({ ...r, ...checkRow('STRESS_OFF_CHAIN.not_read', 'part', false, [r.part]) })),
  };
}

// ---------------------------------------------------------------------------
// a limb segment rides one bone (issue #349)
// ---------------------------------------------------------------------------

/**
 * `LIMB_ONE_BONE` (issue #349): every part a `config.limbs` segment made —
 * `parts.json`'s records that carry `limb` — is bound in `rig.json` to its
 * limb bone alone, with weight 1: a region on a slot whose bone is that bone,
 * or a mesh whose every weight names it. An explicit hybrid band instead
 * requires both recorded adjacent carriers and no third bone (issue #399). A bend is a rotation at the joint,
 * never a deformed mesh, and a second bone is the pin (a puff held by the
 * chest) or the noodle (a forearm blended along a chain) the cut retires.
 * Under `config.turn` a part rides the leaf twin of its bone
 * (`turnTwin`), an identity child, and the twin counts as the bone. Read off
 * `rig.json` and `parts.json` alone: nothing is rendered. Written only when
 * `parts.json` holds a limb part, so a check with none writes what it wrote.
 * The name is {@link LIMB_LINE}.
 */

/** One limb part's row of the line. */
export interface LimbRow {
  part: string;
  limb: string;
  bone: string;
  status: 'PASS' | 'FAIL';
  /** The bones outside the permitted carriers, in rig.json's order; empty on a PASS. */
  others: string[];
  /** Additional carriers declared by this part's contour regions in mesh_report.json. */
  region_bones?: string[];
}

/** `check.json`'s `LIMB_ONE_BONE`. */
export interface LimbLine {
  status: 'PASS' | 'FAIL';
  parts: LimbRow[];
}

function rigTurnTwin(part: string, bone: string): string {
  const colon = part.indexOf(':');
  if (colon < 0) return turnTwin(part, bone);
  const prefix = part.slice(0, colon + 1);
  const stem = part.slice(colon + 1);
  const boneStem = bone.startsWith(prefix) ? bone.slice(prefix.length) : bone;
  return `${prefix}${turnTwin(stem, boneStem)}`;
}

/** The line from parts.json's limb records and rig.json's slots and skins; each FAIL row adds one `CHECK_LIMB_ONE_BONE` problem naming the part and every second bone. Null when no part is a limb's. */
export function limbLine(parts: PartsFile, rig: Record<string, unknown>, problems: Problem[], meshReport: unknown = []): LimbLine | null {
  const limbParts = parts.parts.filter((p) => p.limb !== undefined);
  if (limbParts.length === 0) return null;
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
  const rows: LimbRow[] = limbParts.map((p) => {
    const l = p.limb as NonNullable<PartRecord['limb']>;
    const regionBones = l.band === undefined && Array.isArray(meshReport)
      ? [...new Set(meshReport.filter(isRecord).filter(row => row.part === p.name && row.mode === 'contour')
        .flatMap(row => Array.isArray(row.regions) ? row.regions.filter(isRecord) : [])
        .flatMap(region => typeof region.bone === 'string' && region.bone.length > 0 ? [region.bone] : []))]
      : [];
    const own = new Set([l.bone, rigTurnTwin(p.name, l.bone), ...regionBones.flatMap(bone => [bone, rigTurnTwin(p.name, bone)]), ...(l.band === undefined ? [] : [l.band.upper, rigTurnTwin(p.name, l.band.upper)])]);
    const slot = slots.find((sl) => sl.name === p.name);
    const bound = slot === undefined ? new Set<string>() : boundBones(rig, p.name);
    const others = [...bound].filter((b) => !own.has(b));
    const fail = others.length > 0 || bound.size === 0 || (l.band !== undefined && (![l.bone, rigTurnTwin(p.name, l.bone)].some((b) => bound.has(b)) || ![l.band.upper, rigTurnTwin(p.name, l.band.upper)].some((b) => bound.has(b))));
    if (fail) {
      problems.push({
        code: `CHECK_${LIMB_LINE}`,
        object: `limb part "${p.name}" (config.limbs.${l.name} segment ${l.segment}, bone "${l.bone}")`,
        detail:
          l.band !== undefined
            ? `binds [${[...bound].join(', ')}]; the band requires both "${l.band.upper}" and "${l.bone}" and no other carrier — re-run rig with the recorded joint band`
            : bound.size === 0
            ? `is bound to no bone in rig.json (no slot of its name, or no attachment); its one bone "${l.bone}", with weight 1, is required`
            : regionBones.length > 0
            ? `is weighted to ${others.map(b => `"${b}"`).join(', ')}; only segment bone "${l.bone}" (or its turn twin) and this part's declared contour region bones [${regionBones.join(', ')}] are permitted`
            : `is weighted to ${others.map((b) => `"${b}"`).join(', ')} besides "${l.bone}"; a limb part rides its one bone with weight 1 — a bend is a rotation at the joint, never a deformed mesh — so a region on "${l.bone}" (config.regions.${p.name}), or a mesh whose segments name "${l.bone}" alone, is required`,
      });
    }
    return { ...checkRow('LIMB_ONE_BONE.parts', 'part', fail, [p.name]), part: p.name, limb: l.name, bone: l.bone, status: fail ? 'FAIL' : 'PASS', others, ...(regionBones.length === 0 ? {} : { region_bones: regionBones }) };
  });
  return { status: rows.some((r) => r.status === 'FAIL') ? 'FAIL' : 'PASS', parts: rows };
}

// ---------------------------------------------------------------------------
// the seam over a joint's declared range (issue #360; the rule is {@link SWEEP_LINE}'s)
// ---------------------------------------------------------------------------

/** The sweep's copy, builds and renders, under `--out`; removed before the stage returns. */
const SWEEP_SCRATCH = '_sweep';

/** The transparent margin round an underlay image, as `src/rig.ts` gives every part image (its `PAD`), so its edge is sampled against transparency. */
const UNDER_PAD = 4;

/** One joint the line poses: the lower segment's part and its limb record. */
export interface SweepJoint {
  part: string;
  limb: string;
  segment: number;
  joint: string;
  /** The lower segment's bone: the one the bend turns. */
  bone: string;
  range: [number, number];
  at: [number, number];
  radius: number;
  /** Issues #360 and #598: the cap's record says `shape: "disc"` or `"ball"` — the disc is held to no pixel uncovered ({@link sweepLine}). */
  shape?: 'disc' | 'ball';
  /** Issue #557: the upper segment's bone (the limb record one segment up), whose direction the contour step is read across; null when parts.json has none. */
  upperBone?: string | null;
  /** Issue #557: the cap's record carries `short_px` — the step is then written into check.json ({@link SweepPose}). */
  short?: { left: number; right: number };
}

/** Every limb record in `parts.json` that declares a `range`, in `parts.json`'s order. */
export function sweepJoints(parts: PartsFile): SweepJoint[] {
  const out: SweepJoint[] = [];
  for (const p of parts.parts) {
    const l = p.limb;
    if (l === undefined || l.range === undefined || (l.cap === undefined && l.hybrid === undefined) || l.joint === undefined) continue;
    const up = parts.parts.find((q) => q.limb?.name === l.name && q.limb.segment === l.segment - 1)?.limb?.bone ?? null;
    const geometry = l.cap ?? l.hybrid as NonNullable<typeof l.hybrid>;
    out.push({
      part: p.name,
      limb: l.name,
      segment: l.segment,
      joint: l.joint,
      bone: l.bone,
      range: [l.range[0], l.range[1]],
      at: [...geometry.at],
      radius: geometry.radius,
      ...(l.cap?.shape === undefined ? {} : { shape: l.cap.shape }),
      upperBone: up,
      ...(l.cap?.short_px === undefined ? {} : { short: { left: l.cap.short_px.left, right: l.cap.short_px.right } }),
    });
  }
  return out;
}

/** The angles a joint is posed at: the range's two ends and its middle, `[min, (min + max) / 2, max]`, each once, in that order. */
export function sweepAngles(range: readonly [number, number]): number[] {
  const out: number[] = [];
  for (const a of [range[0], (range[0] + range[1]) / 2, range[1]]) if (!out.includes(a)) out.push(a);
  return out;
}

/** The animation one joint at one angle is posed by on the copy. */
export function sweepAnimationName(part: string, degrees: number): string {
  return `seam over range ${part} ${degrees}`;
}

/** The underlay slot of a joint's lower part: `<part>_under`, with one more `_` for each name the rig already holds. */
export function underlaySlotName(part: string, taken: ReadonlySet<string>): string {
  let n = `${part}_under`;
  while (taken.has(n)) n += '_';
  return n;
}

/**
 * The joint's own art at rest (see {@link SWEEP_LINE}): the limb's parts —
 * every `parts.json` record whose `limb.name` is the joint's limb — composited
 * at their boxes in `parts.json`'s order over a transparent canvas, and of that
 * each pixel that, with its eight neighbours, lies inside the cap's disc
 * ({@link inDisc}) at alpha 255, cropped to the cap's box ({@link capBox})
 * and padded by {@link UNDER_PAD}. `box` is the padded image's place in rig
 * px, `px` the pixels it holds.
 */
export function sweepUnderlay(parts: PartsFile, image: (name: string) => Raster, j: SweepJoint): { box: [number, number, number, number]; image: Raster; px: number } {
  const [W, H] = parts.rig_size;
  let canvas = newRaster(W, H);
  for (const p of parts.parts) if (p.limb?.name === j.limb) canvas = alphaComposite(canvas, image(p.name), p.x, p.y);
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < W && y < H && inDisc(j.at, j.radius, x, y) && canvas.data[(y * W + x) * 4 + 3] === 255;
  const [bx, by, bw, bh] = capBox(j.at, j.radius);
  const out = newRaster(bw + 2 * UNDER_PAD, bh + 2 * UNDER_PAD);
  let px = 0;
  for (let y = by; y < by + bh; y++) {
    for (let x = bx; x < bx + bw; x++) {
      let inner = true;
      for (let dy = -1; dy <= 1 && inner; dy++) for (let dx = -1; dx <= 1 && inner; dx++) inner = solid(x + dx, y + dy);
      if (!inner) continue;
      const s = (y * W + x) * 4;
      out.data.set(canvas.data.subarray(s, s + 4), ((y - by + UNDER_PAD) * out.width + (x - bx + UNDER_PAD)) * 4);
      px++;
    }
  }
  return { box: [bx - UNDER_PAD, by - UNDER_PAD, out.width, out.height], image: out, px };
}

/** Why a joint is not read, or null when it is: its bone is not in rig.json with a parent, no slot of rig.json shows one of its limb's parts, or its disc holds no opaque art. */
export function sweepUnread(j: SweepJoint, rig: Record<string, unknown>, limbSlots: readonly string[], underPx: number): string | null {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const own = bones.find((b) => b.name === j.bone);
  if (own === undefined || typeof own.parent !== 'string' || own.parent === '') return `"${j.bone}" is not a bone of rig.json with a parent, so there is no bone the joint's art can stay on while it turns`;
  if (limbSlots.length === 0) return `no slot of rig.json shows a part of limb "${j.limb}", so there is no limb to draw the joint's art under`;
  if (underPx === 0) return `the disc of radius ${j.radius} px about [${j.at.join(', ')}] holds no pixel of limb "${j.limb}"'s parts at rest that is opaque (alpha 255) with its eight neighbours, so a gap the bend opens cannot be seen against the joint's art`;
  return null;
}

/** The setup pose's world transform of every bone `rig.json` declares (rigc's `computeExactFrameTransforms`, through `src/coords.ts`). */
function setupWorld(rig: Record<string, unknown>): Map<string, BoneTransform> {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const posable: Parameters<typeof computeExactFrameTransforms>[0][number][] = bones.map((b) => ({
    name: String(b.name),
    ...(typeof b.parent === 'string' && b.parent !== '' ? { parent: b.parent } : {}),
    ...Object.fromEntries((['x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY'] as const).filter((k) => typeof b[k] === 'number').map((k) => [k, b[k] as number])),
    ...(typeof b.inherit === 'string' ? { inherit: b.inherit } : {}),
  }));
  return computeExactFrameTransforms(posable);
}

/**
 * Issue #557: the direction the contour step is read across — the upper
 * segment's, from its bone's origin to the joint's bone's origin at the setup
 * pose (the first of the two directions `src/limbs.ts` `jointLine` sums), as a
 * unit vector in rig px, y down: the Spine world's difference with its y
 * turned. The upper segment does not move while the joint bends, so lines
 * across it are the same lines at every pose. Null when either bone is not in
 * `rig.json` or the two origins coincide.
 */
export function sweepAxis(rig: Record<string, unknown>, j: Pick<SweepJoint, 'bone' | 'upperBone'>): [number, number] | null {
  if (j.upperBone === undefined || j.upperBone === null) return null;
  const world = setupWorld(rig);
  const up = world.get(j.upperBone);
  const me = world.get(j.bone);
  if (up === undefined || me === undefined) return null;
  const dx = me.worldX - up.worldX;
  const dy = up.worldY - me.worldY;
  const l = edgeLength(dx, dy);
  return l === 0 ? null : [dx / l, dy / l];
}

/** Issue #557: how far the contour step's lines run out from the axis, in cap radii — past the limb's edge on either side, which lies at one radius. */
export const STEP_REACH_RADII = 2;

/**
 * Issue #557: the contour step at a bent pose — the step the eye sees in the
 * limb's outline where the cut meets it. On the frame `image` (rigc's render,
 * over `background`), lines across the limb perpendicular to `axis` (rig px,
 * unit, y down) at every frame pixel along it from one cap radius before the
 * joint line to one radius past it; on each, from the axis outward on each
 * side, the silhouette's extent: the distance, in rig px, of the first sample
 * whose largest channel lies within {@link SEAM_PX_LEVEL} of the background
 * (samples one frame pixel apart, out to {@link STEP_REACH_RADII} radii; a
 * sample is the frame pixel `map` carries the rig point onto, nearest). The
 * step on a side is the largest change in that extent between two adjacent
 * lines, to 3 places. `left` is the side the cap's `short_px` calls left
 * (across the axis at or above 0, `src/limbs.ts` `jointOffsets`), `right` the
 * other. A straight full limb reads about one frame pixel — the sampling's
 * own; a notch the bend opens in the outline reads its depth.
 */
export function contourStep(image: Raster, background: readonly number[], map: ScaleTranslate, at: readonly [number, number], axis: readonly [number, number], radius: number): { left: number; right: number } {
  const d = 1 / map.sx;
  const across: [number, number] = [-axis[1], axis[0]];
  const solid = (px: number, py: number): boolean => {
    const fx = Math.round(map.sx * (px - 0.5) + map.tx);
    const fy = Math.round(map.sy * (py - 0.5) + map.ty);
    if (fx < 0 || fy < 0 || fx >= image.width || fy >= image.height) return false;
    const o = (fy * image.width + fx) * 4;
    return Math.max(Math.abs(image.data[o] - background[0]), Math.abs(image.data[o + 1] - background[1]), Math.abs(image.data[o + 2] - background[2])) > SEAM_PX_LEVEL;
  };
  const along = Math.floor(radius * map.sx);
  const out = Math.ceil(STEP_REACH_RADII * radius * map.sx);
  const extent = (k: number, side: 1 | -1): number => {
    const cx = at[0] + k * d * axis[0];
    const cy = at[1] + k * d * axis[1];
    let m = 0;
    while (m <= out && solid(cx + side * m * d * across[0], cy + side * m * d * across[1])) m++;
    return m * d;
  };
  const step = (side: 1 | -1): number => {
    let best = 0;
    let prev = extent(-along, side);
    for (let k = -along + 1; k <= along; k++) {
      const e = extent(k, side);
      best = Math.max(best, Math.abs(e - prev));
      prev = e;
    }
    return round3(best);
  };
  return { left: step(1), right: step(-1) };
}

/**
 * The throwaway copy (see {@link SWEEP_LINE}): `rig` with one underlay slot per
 * read joint — a region on the parent of the joint's bone, centred on its box
 * and turned back by that bone's world rotation so it is drawn upright, as
 * `src/rig.ts` places a region (rig-c's frames, through `src/coords.ts`) —
 * just before the first slot of the joint's limb; `motion` with its
 * animations replaced by one per read joint and angle, a `rotate` key on the
 * joint's bone held from 0 to the still's duration. `read[i]` is joint `i`'s
 * underlay, or null when it is not read; `files` the names, less `.png`, the
 * images directory already holds, which a slot's name avoids as it avoids the
 * slots ({@link underlaySlotName}). Returns the copy, the underlay slots (for
 * `--hide`) and their images, each named `<slot>.png`.
 */
export function sweepCopy(
  rig: Record<string, unknown>,
  motion: Record<string, unknown>,
  joints: readonly SweepJoint[],
  read: ReadonlyArray<{ box: [number, number, number, number]; image: Raster } | null>,
  limbSlots: (limb: string) => string[],
  stage: StageBox,
  rigH: number,
  files: ReadonlySet<string> = new Set(),
  charScale = 1,
): { rig: Record<string, unknown>; motion: Record<string, unknown>; slots: string[]; images: Array<[string, Raster]> } {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const world = setupWorld(rig);
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).map((s) => ({ ...s }));
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin: Record<string, unknown> = { ...(isRecord(skins.default) ? skins.default : {}) };
  const taken = new Set([...slots.map((s) => String(s.name)), ...files]);
  const added: string[] = [];
  const images: Array<[string, Raster]> = [];
  const animations: Record<string, unknown> = {};
  joints.forEach((j, i) => {
    const u = read[i];
    if (u === null) return;
    const parent = String((bones.find((b) => b.name === j.bone) as Record<string, unknown>).parent);
    const m = world.get(parent) as BoneTransform;
    const name = underlaySlotName(j.part, taken);
    taken.add(name);
    const [x, y] = toBoneLocal(m, stage.x + charScale * (u.box[0] + u.box[2] / 2), stage.y + charScale * cropToSpineY(u.box[1] + u.box[3] / 2, rigH));
    const turn = normaliseDegrees(-m.worldRotation);
    const scaled = charScale === 1 ? {} : { scaleX: charScale, scaleY: charScale };
    const safeFile = `${name.replaceAll(':', '.')}.png`;
    skin[name] = { [name]: turn === 0 ? { image: safeFile, x, y, ...scaled } : { image: safeFile, x, y, rotation: turn, ...scaled } };
    const mine = new Set(limbSlots(j.limb));
    slots.splice(slots.findIndex((s) => mine.has(String(s.name))), 0, { name, bone: parent, attachment: name });
    added.push(name);
    images.push([safeFile, u.image]);
    for (const a of sweepAngles(j.range)) {
      animations[sweepAnimationName(j.part, a)] = { duration: STILL_DURATION, loop: false, tracks: [{ bone: j.bone, property: 'rotate', keys: [{ t: 0, v: [a] }, { t: STILL_DURATION, v: [a] }] }] };
    }
  });
  return { rig: { ...rig, slots, skins: { ...skins, default: skin } }, motion: { ...motion, animations }, slots: added, images };
}

/** One pose of a joint: the angle from rest and the rest-pose seam's figures read there ({@link SWEEP_LINE}). */
export interface SweepPose {
  degrees: number;
  status: 'PASS' | 'FAIL';
  mean: number;
  px_over_40: number;
  px_over_80: number;
  rig_px_over_40: number;
  /**
   * Issue #557, written only for a joint whose cap record carries `short_px`:
   * the contour step at this pose ({@link contourStep}), rig px, per side of
   * the limb. A reading, never a bar; a full cap's row prints it and writes
   * what it wrote.
   */
  step_px?: { left: number; right: number };
}

/** One joint's row: its limb record, its disc, how many of the joint's own art pixels the disc holds, and each pose — or, not read, why. */
export interface SweepRow {
  part: string;
  limb: string;
  segment: number;
  joint: string;
  bone: string;
  range: [number, number];
  at: [number, number];
  radius: number;
  /** Issues #360 and #598: written only for a joint whose cap is `cap_shape: "disc"` or `"ball"`, held to no pixel over the level in its disc. */
  shape?: 'disc' | 'ball';
  under_px: number;
  status: 'PASS' | 'FAIL';
  poses: SweepPose[];
  unread?: string;
}

/** `check.json`'s `SEAM_OVER_RANGE`: the frame scale the counts are divided by (null when no joint was read), the physics constraints left out, the bar, and one row per joint. */
export interface SweepLine {
  status: 'PASS' | 'FAIL';
  frame_scale: number | null;
  physics_left_out: number;
  bar: { mean: number; rig_px_over_40: number; level: number };
  joints: SweepRow[];
}

/**
 * The line from the renders: `frames(animation)` gives the pose's two frame
 * sets, with the joints' art under the limb (`under`) and without it (`bare`).
 * Every set is on one grid over one background, or the line is refused
 * (`CHECK_SEAM_OVER_RANGE`): the figures compare them pixel for pixel. Each
 * pose that fails {@link seamFails}, and each joint not read, adds one
 * `CHECK_SEAM_OVER_RANGE` problem naming the joint and the angle.
 */
export function sweepLine(
  joints: readonly SweepJoint[],
  underPx: readonly number[],
  unread: ReadonlyArray<string | null>,
  frames: (animation: string) => { under: FrameSet; bare: FrameSet },
  physicsLeftOut: number,
  problems: Problem[],
  step: (j: SweepJoint, bare: FrameSet) => { left: number; right: number } | null = () => null,
  printed: Map<string, { left: number; right: number }> = new Map(),
  charScale = 1,
): SweepLine {
  const seen: { grid: FrameSet | null } = { grid: null };
  const rows: SweepRow[] = joints.map((j, i) => {
    const object = (at: string): string => `joint "${j.joint}" (config.limbs.${j.limb} segment ${j.segment}, part "${j.part}", bone "${j.bone}") ${at}`;
    const head = { part: j.part, limb: j.limb, segment: j.segment, joint: j.joint, bone: j.bone, range: j.range, at: j.at, radius: j.radius, ...(j.shape === undefined ? {} : { shape: j.shape }), under_px: underPx[i] };
    const why = unread[i];
    if (why !== null) {
      problems.push({ code: `CHECK_${SWEEP_LINE}`, object: object(`over its range [${j.range.join(', ')}]`), detail: `is not read: ${why}; a joint not read is not a pass` });
      return { ...head, ...checkRow('SEAM_OVER_RANGE.joints', 'part', false, [j.part]), status: 'FAIL', poses: [], unread: why };
    }
    const poses: SweepPose[] = sweepAngles(j.range).map((a) => {
      const { under, bare } = frames(sweepAnimationName(j.part, a));
      for (const s of [under, bare]) {
        const first: FrameSet = seen.grid ?? s;
        if (!sameViewport(first.viewport, s.viewport) || first.background.join(',') !== s.background.join(',')) {
          refuseIfAny([
            {
              code: `CHECK_${SWEEP_LINE}`,
              object: `the render of "${sweepAnimationName(j.part, a)}"${s === under ? '' : ' with the underlays hidden'}`,
              detail: `is on ${JSON.stringify(s.viewport)} over ${JSON.stringify(s.background)}; the sweep's first render is on ${JSON.stringify(first.viewport)} over ${JSON.stringify(first.background)}, and the two renders of a pose are compared pixel for pixel`,
            },
          ]);
        }
        seen.grid = first;
      }
      const vp = bare.viewport;
      const f = seamFigures(under.frames[0].image, bare.frames[0].image, { x: 0, y: 0, width: vp.pixelWidth, height: vp.pixelHeight }, vp, bare.background, { sx: 1, sy: 1, tx: 0, ty: 0 });
      const mean = round3(f.mean);
      const scale = round6(charScale * vp.scale);
      // Issues #360 and #598: a disc or ball cap promises the disc covered at every pose, so one pixel over the level there is a FAIL of its own.
      const discFail = j.shape !== undefined && f.over40 > 0 && !seamFails(mean, f.over40, scale);
      const fail = seamFails(mean, f.over40, scale) || discFail;
      if (discFail) {
        problems.push({
          code: `CHECK_${SWEEP_LINE}`,
          object: object(`bent ${a}°`),
          detail:
            `${f.over40} frame px over ${SEAM_PX_LEVEL} (${f.over80} over ${SEAM_PX_LEVEL_HIGH}) at frame scale ${scale}, mean |d| ${mean}/255, against the same pose with the joint's own art drawn under the limb (${underPx[i]} px, the disc of radius ${j.radius} px about [${j.at.join(', ')}]); ` +
            `the cap is cap_shape "${j.shape}", which promises the disc covered at every pose${j.shape === 'ball' ? ', on both sides of the joint line' : ''} — no pixel of it over ${SEAM_PX_LEVEL}, under the rest-pose seam's bar as well — and the bend shows what lies behind the limb there: a cap pixel the art did not give ("limb cap:" counts them as missing), or a pixel cleared from "${j.part}" after assemble wrote it`,
        });
      } else if (fail) {
        problems.push({
          code: `CHECK_${SWEEP_LINE}`,
          object: object(`bent ${a}°`),
          detail:
            `mean |d| ${mean}/255 and ${f.over40} frame px over ${SEAM_PX_LEVEL} (${f.over80} over ${SEAM_PX_LEVEL_HIGH}) at frame scale ${scale}, ${seamRigPxText(f.over40, scale)} rig px (the count / s²), against the same pose with the joint's own art drawn under the limb (${underPx[i]} px, the disc of radius ${j.radius} px about [${j.at.join(', ')}]); ` +
            `mean <= ${SEAM_MEAN_BAR.toFixed(1)} and <= ${SEAM_PX_BAR} rig px over ${SEAM_PX_LEVEL} are required, the rest-pose seam's bar — the bend uncovers the joint, and a cap that covers the turn (the limb's art within that radius on the upper side of the joint line, carried by "${j.part}") keeps it covered`,
        });
      }
      // Issue #557: the contour step on the bent frame — a reading, recorded only where the cap is short.
      const st = step(j, bare);
      if (st !== null) printed.set(`${j.part} ${a}`, st);
      return { ...checkRow('SEAM_OVER_RANGE.joints[].poses', 'part', fail, [j.part]), degrees: a, status: fail ? 'FAIL' : 'PASS', mean, px_over_40: f.over40, px_over_80: f.over80, rig_px_over_40: Number(seamRigPxText(f.over40, scale)), ...(st === null || j.short === undefined ? {} : { step_px: st }) };
    });
    return { ...head, ...checkRow('SEAM_OVER_RANGE.joints', 'part', poses.some(p => p.status === 'FAIL'), [j.part]), status: poses.some((p) => p.status === 'FAIL') ? 'FAIL' : 'PASS', poses };
  });
  const g = seen.grid;
  return {
    status: rows.some((r) => r.status === 'FAIL') ? 'FAIL' : 'PASS',
    frame_scale: g === null ? null : round6(charScale * g.viewport.scale),
    physics_left_out: physicsLeftOut,
    bar: { mean: SEAM_MEAN_BAR, rig_px_over_40: SEAM_PX_BAR, level: SEAM_PX_LEVEL },
    joints: rows,
  };
}

// ---------------------------------------------------------------------------
// the seam over every animation (issue #493; the line is {@link MOTION_SEAM_LINE}'s)
// ---------------------------------------------------------------------------



/** The seam reading's scratch build and renders, under `--out`; removed before the stage returns. */
const MOTION_SEAM_SCRATCH = '_seam_motion';
const MOTION_SEAM_DIR = 'seam_motion';

/** rig-c's seam reading: the file it writes in each set's directory, and its format tag. */
export const SEAM_READING_FILE = 'seam.json';
export const SEAM_READING_SPEC = 'rigc-seam/1';

/** The floor as the console and `check.json` state it. */
export const MOTION_SEAM_FLOOR = "a frame opens when its gap or its ghost holds more cells than its box is long (rig-c's cell, its box's longer side) — thicker than one cell; a crack one cell deep is the half-opacity cut moving by less than a cell, and is not reported";

/** One declared pair: the two slots, and every declaration that names it. */
export interface MotionSeamPair {
  /** `"<a>|<b>"`, the two slots in the order declared first. */
  pair: string;
  a: string;
  b: string;
  declared: string[];
  /** Explicit limb joint labels or a proven body root's bone; never inferred for arbitrary seams. */
  joints?: string[];
  /** Why the pair is not read: a slot `rig.json` does not have. */
  unread?: string;
  /** Issue #686: segment-zero provenance and its immediate named body carrier. */
  root?: { limb: string; bone: string; parent: string };
}

/** Stock setup-only seam rows: banded > 0, not distance or mesh influence, proves alpha overlap. */
export interface MotionRootSetupRow {
  pair: string;
  drawn: number;
  banded: number;
  status: 'read' | 'skip';
}

/** Eligible, readable setup drawings with no overlap band: not a measured root. */
export interface MotionUnmeasuredRoot {
  limb: string;
  bone: string;
  parent: string;
  part: string;
  candidates: string[];
  reason: string;
}

export interface MotionSeamSelection {
  pairs: MotionSeamPair[];
  unmeasuredRoots: MotionUnmeasuredRoot[];
}

/** One pair in one animation, as the floor reads rigc's file. */
export interface MotionSeamRow {
  pair: string;
  animation: string;
  /** Report-only core connectivity, independent of raw counts and verdicts. */
  joint_contact?: JointContactReading;
  /** rigc's: `skip` when no frame has a band to read — nothing measured, not a seam that held. */
  status: 'read' | 'skip';
  /** Frames both slots draw, and of those the frames read (rigc's `drawn`, `banded`). */
  drawn: number;
  banded: number;
  /** The frames over the floor, ascending: the warning's frames. */
  opens: number[];
  /** Beside `opens`: gapOpen plus UNDER-owned ghost on roots; legacy maximum elsewhere. */
  px: number[];
  /** Maximum gated/warned count over the unchanged one-cell floor. */
  max_px: number;
  /** The frames rigc names open whose every opening is one cell thick: under the floor, not reported. */
  under_floor: number[];
  /** New roots only: the worst above-floor hit, retaining rigc's cell and world box. */
  worst?: MotionSeamHit & { kind: 'gap' | 'ghost' | 'gapOpen' | 'underGhost' | 'gapOpen+underGhost' };
  /** Exact stock partitions and the resolved UNDER owner, retained even below the floor. */
  cells?: MotionRootCells[];
  /** Same-render posed evidence on every played non-root WARN. */
  pose_at_worst?: SeamPoseAtWorst;
}

/** Existing pairs warn; new body roots alone can FAIL. Unavailable readings are named SKIP, never measured zero. */
export interface MotionSeamLine {
  status: 'WARN' | 'CLEAR' | 'SKIP' | 'FAIL';
  reason?: string;
  fps: number;
  floor: string;
  pairs: MotionSeamPair[];
  animations: string[];
  /** Existing non-root rows with a frame over the floor: the WARN lines. */
  warnings: number;
  rows: MotionSeamRow[];
  /** Physics-only reference worlds (issue #591); do not participate in warnings or bars. */
  worlds?: MotionSeamWorlds;
  /** Selected body-root pairs and named zero-band roots; existing internal seams remain warnings. */
  roots?: { status: 'PASS' | 'FAIL' | 'SKIP'; mode: 'gap-open+under-ghost'; ghost_owner: 'resolved-draw-order'; pairs: string[]; failed: number; reason?: string; unmeasured?: MotionUnmeasuredRoot[] };
  /** Issue #941: written only under the requirements file's `seam_over_motion.required: true` ({@link motionSeamRequired}). */
  required?: MotionSeamRequired;
}

/** Issue #941: the refusal's code — background on a frame of a declared pair, or a pair or line not measured, under `seam_over_motion.required`. */
export const MOTION_SEAM_REQUIRED_CODE = 'CHECK_SEAM_OVER_MOTION_REQUIRED';

/** The class a declared pair is named by in the required bar: a proven body root, a limb joint below segment 0, or a declaration (`seam` requirement, `motion_seams`). */
export type MotionSeamClass = 'body-root' | 'internal-joint' | 'explicit';

/** Issue #941: one pair in one animation as the background bar read it — every frame of the set, by rigc's `gapOpen`. */
export interface MotionBackgroundRow {
  pair: string;
  animation: string;
  /** Frames in the set: every frame `i / fps`, `i = 0..round(duration * fps)` (frames.json `sampled`, stride 1). */
  frames: number;
  status: 'read' | 'skip';
  drawn: number;
  banded: number;
  /** rigc's `gapOpen` hits with a cell: background inside the carried setup-overlap band, alpha 0 in the whole skeleton composite. */
  hits: Array<MotionSeamHit & { time: number; cells?: MotionOpenCell[] }>;
}

/** Setup slot names are retained verbatim; classification uses the manifest's witnessed slot mapping. */
export interface MotionOpenCell {
  x: number;
  y: number;
  setupTop: string | null;
  setupUnder: string | null;
  class: 'figure' | 'background' | 'other';
}

export interface MotionOpenFrame extends MotionSeamHit {
  animation: string;
  time: number;
  classes: { figure: number; background: number; other: number };
  cells_index: number;
}

export interface MotionCellFrame extends MotionSeamHit {
  pair: string;
  animation: string;
  time: number;
  cells: MotionOpenCell[];
}

export const MOTION_CELLS_FILE = 'seam-cells.json';
export interface MotionCellSidecar {
  spec: 'rig-parts-seam-cells/1';
  frames: MotionCellFrame[];
}

/** Issue #941: `SEAM_OVER_MOTION`'s `required` block. The bar is 0 background cells on every frame read; it never SKIPs. */
export interface MotionSeamRequired {
  status: 'PASS' | 'FAIL';
  mode: 'gap-open';
  bar_px: 0;
  /** Every declared pair, its class, and the frames read over every animation. */
  pairs: Array<{ pair: string; class: MotionSeamClass; frames: number; background_frames: number; max_px: number; open_frames?: MotionOpenFrame[] }>;
  /** How many refusals the bar added. */
  failed: number;
  cells?: { path: string; sha256: string };
}

/** A declared pair's class: a proven root first, then a limb joint, otherwise its explicit declaration. */
export function motionSeamClass(p: MotionSeamPair): MotionSeamClass {
  if (p.root !== undefined) return 'body-root';
  return p.declared.some((d) => d.startsWith('config.limbs.')) ? 'internal-joint' : 'explicit';
}

/**
 * Issue #941: every pair's `gapOpen` over every frame of one `rigc render --seam` run, beside {@link readMotionSeams}
 * (which keeps its own reading). Refuses (`FRAMES_SIDECAR`), every problem at once, a set that is not every frame at
 * the rate asked (stride 1, written = sampled), a file that is not the animation's or the rate's, a pair out of the
 * flag's order, and a `gapOpen` of the wrong shape — unavailable is never a measured zero.
 */
export function readMotionSeamBackground(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], cellSlots?: ReadonlyMap<string, string>): MotionBackgroundRow[] {
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => { problems.push({ code: 'FRAMES_SIDECAR', object, detail }); };
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const rows: MotionBackgroundRow[] = [];
  for (const animation of animations) {
    const set = sets.find((x) => x.animation === animation);
    if (set === undefined || typeof set.dir !== 'string') { bad(join(dir, 'frames.json'), `names no frame set for animation ${JSON.stringify(animation)}; \`rigc render --seam\` over the build writes one per animation`); continue; }
    if (set.fps !== fps || set.stride !== 1 || typeof set.sampled !== 'number' || set.written !== set.sampled || !Number.isSafeInteger(set.sampled) || set.sampled < 1) {
      bad(join(dir, 'frames.json') + ' set ' + JSON.stringify(animation), `is fps ${JSON.stringify(set.fps)}, sampled ${JSON.stringify(set.sampled)}, written ${JSON.stringify(set.written)}, stride ${JSON.stringify(set.stride)}; every frame at ${fps} fps (stride 1, written = sampled) is required — a sample is not every frame`);
      continue;
    }
    const path = join(dir, set.dir, SEAM_READING_FILE);
    const file = readJson(path, problems);
    if (file === null) continue;
    if (file.spec !== SEAM_READING_SPEC || file.animation !== animation || file.fps !== fps) { bad(path, `is ${JSON.stringify(file.spec)} for ${JSON.stringify(file.animation)} at ${JSON.stringify(file.fps)} fps; "${SEAM_READING_SPEC}" for ${JSON.stringify(animation)} at ${fps} fps is required`); continue; }
    const read = Array.isArray(file.pairs) ? file.pairs : [];
    if (read.length !== pairs.length) bad(path, `holds ${read.length} pair(s); the ${pairs.length} asked for, in the flag's order, are required`);
    pairs.forEach((want, i) => {
      const p = read[i];
      const at = `${path} pairs[${i}]`;
      if (!isRecord(p) || p.a !== want.a || p.b !== want.b) { bad(at, `is ${JSON.stringify(isRecord(p) ? `${String(p.a)}|${String(p.b)}` : p)}; "${want.pair}", the flag's entry ${i}, is required`); return; }
      const open = p.gapOpen;
      const frames = isRecord(open) && Array.isArray(open.frames) ? open.frames : null;
      if (cellSlots !== undefined) {
        for (const kind of ['gapOpen', 'gapCovered'] as const) {
          const reading = p[kind];
          if (!isRecord(reading) || !Array.isArray(reading.frames)) { bad(`${at} ${kind}`, 'requires frames when --seam-cells was requested'); continue; }
          if (kind === 'gapCovered') for (const [index, hit] of reading.frames.entries()) readMotionOpenCells(hit, `${at} ${kind}.frames[${index}]`, cellSlots, bad);
          if (reading.worst !== null) readMotionOpenCells(reading.worst, `${at} ${kind}.worst`, cellSlots, bad);
        }
      }
      const hits = frames === null ? [] : frames.flatMap((h) => isRecord(h) && Number.isSafeInteger(h.index) && typeof h.index === 'number' && h.index >= 0 && h.index < (set.sampled as number) &&
        Number.isSafeInteger(h.px) && typeof h.px === 'number' && h.px > 0 && typeof h.cell === 'number' && h.cell > 0 && typeof h.time === 'number' && Number.isFinite(h.time) &&
        Array.isArray(h.box) && h.box.length === 4 && h.box.every((v) => typeof v === 'number' && Number.isFinite(v))
        ? [{ index: h.index, px: h.px, cell: h.cell, time: h.time, box: [h.box[0], h.box[1], h.box[2], h.box[3]] as [number, number, number, number],
          ...(cellSlots === undefined ? {} : { cells: readMotionOpenCells(h, `${at} gapOpen frame ${h.index}`, cellSlots, bad) }) }] : []);
      if ((p.status !== 'read' && p.status !== 'skip') || typeof p.drawn !== 'number' || typeof p.banded !== 'number' || frames === null || hits.length !== frames.length || new Set(hits.map((h) => h.index)).size !== hits.length) {
        bad(`${at} gapOpen`, 'requires { frames: [{ index, time, px > 0, cell, box }…] } on every pair, one hit per frame, as rigc-seam/1 writes it from rig-c 2.69.0 — unavailable is not zero background');
        return;
      }
      rows.push({ pair: want.pair, animation, frames: set.sampled as number, status: p.status, drawn: p.drawn, banded: p.banded, hits });
    });
  }
  refuseIfAny(problems);
  return rows;
}

/** Unavailable cell evidence is refused before any report is emitted. */
function readMotionOpenCells(hit: unknown, at: string, slots: ReadonlyMap<string, string>, bad: (object: string, detail: string) => void): MotionOpenCell[] {
  if (!isRecord(hit) || !Number.isSafeInteger(hit.px) || typeof hit.px !== 'number' || hit.px <= 0 || !Array.isArray(hit.cells) || hit.cells.length !== hit.px) {
    bad(at, 'requires cells.length === px > 0 when --seam-cells was requested; unavailable is not zero');
    return [];
  }
  const cells: MotionOpenCell[] = [];
  for (const [index, cell] of hit.cells.entries()) {
    if (!isRecord(cell) || typeof cell.x !== 'number' || !Number.isFinite(cell.x) || typeof cell.y !== 'number' || !Number.isFinite(cell.y) ||
        !(cell.setupTop === null || typeof cell.setupTop === 'string' && cell.setupTop.length > 0) ||
        !(cell.setupUnder === null || typeof cell.setupUnder === 'string' && cell.setupUnder.length > 0) ||
        cell.setupTop === null && cell.setupUnder !== null || cell.setupTop !== null && cell.setupTop === cell.setupUnder) {
      bad(`${at}.cells[${index}]`, `requires finite world-centre x/y and distinct setup slot names or null (a null top requires null under); found ${JSON.stringify(cell)}`);
      continue;
    }
    cells.push({ ...checkSlotRow('seam_cells.frames[].cells', false, cell.setupTop ?? '', slots),
      x: cell.x, y: cell.y, setupTop: cell.setupTop, setupUnder: cell.setupUnder, class: cell.setupTop === null ? 'background' : slots.has(cell.setupTop) ? 'figure' : 'other' });
  }
  return cells;
}

/**
 * Issue #941: the bar `seam_over_motion.required: true` declares — 0 background cells (rigc's `gapOpen`: gap cells
 * inside the carried setup-overlap band where the whole skeleton composite has alpha 0) on every frame of every
 * animation, for every declared pair: body-root, internal-joint and explicit. No floor, no sample. A line or a pair
 * that measured nothing is refused too, since a SKIP is never a pass. Problems are pushed, one per pair and
 * animation (with its worst frame) and one per pair or line not measured; the block is returned.
 */
export function motionSeamRequired(line: MotionSeamLine, rows: readonly MotionBackgroundRow[], requirements: string, problems: Problem[], cellEvidence: MotionCellSidecar = { spec: 'rig-parts-seam-cells/1', frames: [] }): MotionSeamRequired {
  const before = problems.length;
  const why = `${requirements} declares seam_over_motion.required: true, so 0 background px is required on every frame of every declared seam pair`;
  const refuse = (object: string, detail: string): void => { problems.push({ code: MOTION_SEAM_REQUIRED_CODE, object, detail }); };
  if (line.status === 'SKIP' && line.rows.length === 0 && line.pairs.every((p) => p.unread === undefined)) {
    refuse(MOTION_SEAM_LINE, `is SKIP — ${String(line.reason)}; nothing was measured, which is not a pass: ${why}. Declare the pairs (config.limbs, config.motion_seams, a --requirements seam) and an animation, or drop the declaration`);
  }
  const out: MotionSeamRequired['pairs'] = [];
  for (const p of line.pairs) {
    const cls = motionSeamClass(p);
    const label = `${cls} seam "${p.pair}"`;
    let frames = 0;
    let open = 0;
    let max = 0;
    const openFrames: MotionOpenFrame[] = [];
    if (p.unread !== undefined) refuse(label, `is not read — ${p.unread}; ${why}`);
    else for (const animation of line.animations) {
      const r = rows.find((x) => x.pair === p.pair && x.animation === animation);
      if (r === undefined || r.status !== 'read' || r.banded === 0) {
        refuse(`${label} in "${animation}"`, `${r === undefined ? 'has no returned reading' : `rigc read no band on any of the ${r.drawn} frame(s) both slots draw (status ${r.status})`}; not measured is not a pass: ${why}`);
        continue;
      }
      frames += r.frames;
      open += r.hits.length;
      if (r.hits.length === 0) continue;
      for (const hit of r.hits) if (hit.cells !== undefined) {
        const cellsIndex = cellEvidence.frames.length;
        cellEvidence.frames.push({ ...checkRow('seam_cells.frames', 'pair', false, [p.a, p.b]), pair: p.pair,
          animation, index: hit.index, time: hit.time, px: hit.px, cell: hit.cell, box: hit.box, cells: hit.cells });
        const classes = motionCellClasses(hit.cells);
        openFrames.push({ ...checkRow('SEAM_OVER_MOTION.required.pairs[].open_frames', 'pair', false, [p.a, p.b]),
          animation, index: hit.index, time: hit.time, px: hit.px, cell: hit.cell, box: hit.box, classes, cells_index: cellsIndex });
      }
      const worst = r.hits.reduce((b, h) => (h.px > b.px || (h.px === b.px && h.index < b.index) ? h : b));
      max = Math.max(max, worst.px);
      refuse(`${label} in "${animation}" at frame ${worst.index} (t = ${worst.time}s)`,
        `background on ${r.hits.length} of ${r.frames} frame(s) read ${frameRuns(r.hits.map((h) => h.index))}: found ${worst.px} px (rigc gapOpen cells of ${worst.cell} world units, world box [${worst.box.join(', ')}]) on the worst frame, 0 required; ${why}`);
    }
    out.push({ ...checkRow('SEAM_OVER_MOTION.required.pairs', 'pair', open > 0, [p.a, p.b]), pair: p.pair, class: cls, frames, background_frames: open, max_px: max,
      ...(openFrames.length === 0 ? {} : { open_frames: openFrames }) });
  }
  const failed = problems.length - before;
  return { status: failed === 0 ? 'PASS' : 'FAIL', mode: 'gap-open', bar_px: 0, pairs: out, failed,
    ...(cellEvidence.frames.length === 0 ? {} : { cells: { path: MOTION_CELLS_FILE, sha256: hashMotionSeamCellSidecar(cellEvidence) } }) };
}

/** The inline partition counts the same cells as the sidecar, including unresolved setup slots. */
function motionCellClasses(cells: readonly MotionOpenCell[]): MotionOpenFrame['classes'] {
  const counts = { figure: 0, background: 0, other: 0 };
  for (const cell of cells) counts[cell.class]++;
  return counts;
}

/** Refuse broken evidence links and partitions rather than silently consuming partial evidence. */
export function readMotionSeamCellSidecar(dir: string, required: MotionSeamRequired, chunkBytes = 8 * 1024 * 1024): MotionCellSidecar | null {
  if (required.cells === undefined) return null;
  const bad = (object: string, detail: string): never => {
    refuseIfAny([{ code: 'FRAMES_SIDECAR', object, detail }]);
    throw new Error('unreachable');
  };
  const reference = required.cells;
  if (reference.path !== MOTION_CELLS_FILE || !/^[a-f0-9]{64}$/.test(reference.sha256)) bad('SEAM_OVER_MOTION.required.cells', 'requires relative seam-cells.json path and a SHA-256 digest');
  const path = join(dir, reference.path);
  // Streamed frame-by-frame scan: hashes file chunks without building one whole-file
  // string, verifies the canonical rig-parts-seam-cells/1 frame layout, and summarizes
  // each frame's cells as it streams through the file.
  const summaries = scanMotionSeamCellSidecarFile(path, reference.sha256, bad, chunkBytes);
  const seen = new Set<number>();
  for (const pair of required.pairs) for (const frame of pair.open_frames ?? []) {
    const at = `${path} frames[${frame.cells_index}]`;
    const summary = Number.isSafeInteger(frame.cells_index) && frame.cells_index >= 0 ? summaries[frame.cells_index] : undefined;
    const read = summary?.frame;
    if (summary === undefined || read === undefined || seen.has(frame.cells_index) ||
        read.pair !== pair.pair || read.animation !== frame.animation || read.index !== frame.index || read.time !== frame.time || read.px !== frame.px || read.cell !== frame.cell ||
        JSON.stringify(read.box) !== JSON.stringify(frame.box) || summary.cellsLength !== frame.px) {
      bad(at, 'requires one matching pair-frame with cells.length === gapOpen px; unavailable is not zero');
      continue;
    }
    seen.add(frame.cells_index);
    if (!summary.cellsValid) {
      bad(at, 'requires finite world centres, setup names and figure/background/other classes');
    }
    const classes = summary.classes;
    // Every cell in the sidecar frame was checked and tallied during the streamed
    // scan before its cell array was replaced by an on-demand slice reader, so
    // peak string length and retained heap stay bounded by a single frame.
    if (!frame.classes || !Object.values(frame.classes).every(n => Number.isSafeInteger(n) && n >= 0) ||
        frame.classes.figure + frame.classes.background + frame.classes.other !== frame.px ||
        frame.classes.figure !== classes.figure || frame.classes.background !== classes.background || frame.classes.other !== classes.other) {
      bad(at, `inline figure/background/other counts ${JSON.stringify(frame.classes)} must sum to gapOpen px ${frame.px} and match sidecar ${JSON.stringify(classes)}`);
    }
  }
  if (seen.size !== summaries.length) {
    bad(path, `has ${summaries.length} frame(s); inline rows reference ${seen.size} distinct frame(s)`);
  }
  // Every cell and its pair/frame identity was checked above after the digest matched.
  return {
    spec: 'rig-parts-seam-cells/1',
    frames: summaries.map(s => s.frame),
  };
}

/** Publish check.json and its cell evidence together, restoring previous bytes on refusal. */
export function publishMotionSeamCells(dir: string, required: MotionSeamRequired | undefined, evidence: MotionCellSidecar, publish: () => void, onChunk?: (chunk: string, index: number) => void): void {
  const path = join(dir, MOTION_CELLS_FILE), check = join(dir, 'check.json');
  const previous = existsSync(path) ? readFileSync(path) : null;
  const previousCheck = existsSync(check) ? readFileSync(check) : null;
  try {
    if (required?.cells !== undefined) {
      writeMotionSeamCellSidecar(path, evidence, onChunk);
      readMotionSeamCellSidecar(dir, required);
    }
    publish();
    if (required?.cells === undefined) rmSync(path, { force: true });
  } catch (error) {
    if (previous === null) rmSync(path, { force: true });
    else writeFileSync(path, previous);
    if (previousCheck === null) rmSync(check, { force: true });
    else writeFileSync(check, previousCheck);
    throw error;
  }
}

/** Issue #941: the console line for the required block. */
export function motionSeamRequiredLine(r: MotionSeamRequired): string {
  const frames = r.pairs.reduce((n, p) => n + p.frames, 0);
  const classes = (['body-root', 'internal-joint', 'explicit'] as const).map((c) => `${r.pairs.filter((p) => p.class === c).length} ${c}`).join(', ');
  return `${MOTION_SEAM_LINE} required: ${r.status} — ${r.pairs.length} declared pair(s) (${classes}), ${frames} pair-frame(s) read, every frame of every animation: ${r.failed === 0 ? '0 background px on every frame' : `${r.failed} refusal(s)`}, bar 0 px (rigc gapOpen, no floor; seam_over_motion.required: true)`;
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

/** Complete selection: a valid zero setup band is named separately, never a fabricated pair or PASS. */
export function motionSeamSelection(parts: PartsFile, seams: ReadonlyArray<{ name: string; part: string; neighbour: string }>, rig?: Record<string, unknown>, readSetup?: (candidates: readonly MotionSeamPair[]) => readonly MotionRootSetupRow[], requirementsMotionSeams?: readonly MotionSeamDeclaration[]): MotionSeamSelection {
  const out: MotionSeamPair[] = [];
  const unmeasuredRoots: MotionUnmeasuredRoot[] = [];
  const add = (a: string, b: string, declared: string, joint?: string): void => {
    const hit = out.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
    if (hit !== undefined) {
      hit.declared.push(declared);
      if (joint !== undefined && !hit.joints?.includes(joint)) (hit.joints ??= []).push(joint);
    } else out.push({ pair: `${a}|${b}`, a, b, declared: [declared], ...(joint === undefined ? {} : { joints: [joint] }) });
  };
  const limbs: string[] = [];
  for (const p of parts.parts) if (p.limb !== undefined && !limbs.includes(p.limb.name)) limbs.push(p.limb.name);
  for (const limb of limbs) {
    const segs = parts.parts.filter((p) => p.limb?.name === limb).sort((x, y) => (x.limb as LimbRecord).segment - (y.limb as LimbRecord).segment);
    for (let i = 1; i < segs.length; i++) {
      const lower = segs[i].limb as LimbRecord;
      add(segs[i - 1].name, segs[i].name, `config.limbs.${limb} segment ${lower.segment}${lower.joint === undefined ? '' : `, joint "${lower.joint}"`}`, lower.joint);
    }
  }
  for (const r of seams) add(r.part, r.neighbour, `requirement "${r.name}" (seam)`);
  if (parts.motion_seams !== undefined) {
    refuseIfAny(motionSeamProblems(parts.motion_seams, new Set(parts.parts.map(p => p.name)), 'parts.json motion_seams', 'CHECK_MOTION_SEAM_DECLARATION'));
    parts.motion_seams.forEach((r, i) => add(r.part, r.neighbour, `motion_seams[${i}]`));
  }
  if (requirementsMotionSeams !== undefined) {
    refuseIfAny(motionSeamProblems(requirementsMotionSeams, new Set(parts.parts.map(p => p.name)), 'requirements.motion_seams', 'REQUIREMENTS_RESOLVES'));
    requirementsMotionSeams.forEach((r, i) => add(r.part, r.neighbour, `requirements.motion_seams[${i}]`));
  }
  const candidates = rig === undefined ? [] : motionRootCandidates(parts, rig);
  const selected: MotionSeamPair[] = [];
  if (candidates.length > 0) {
    const rows = readSetup?.(candidates);
    const problems: Problem[] = [];
    const bad = (object: string, detail: string): void => { problems.push({ code: 'CHECK_MOTION_SEAM_ROOT', object, detail }); };
    if (rows === undefined || rows.length !== candidates.length) {
      bad('body-root setup reading', 'requires one stock setup-only seam row per eligible candidate; found ' + (rows === undefined ? 'no reader' : rows.length) + ', required ' + candidates.length + '; unavailable is not zero overlap');
    } else {
      for (const candidate of candidates) {
        const matches = rows.filter(row => row.pair === candidate.pair);
        const row = matches[0];
        if (matches.length !== 1 || row.drawn !== 1 || (row.banded !== 0 && row.banded !== 1) || row.status !== (row.banded === 1 ? 'read' : 'skip')) {
          bad(candidate.pair, 'requires one setup frame with both drawings present and banded 0/1 matching status skip/read; the stock reading is missing, duplicate or unreadable');
        } else if (row.banded > 0) selected.push(candidate);
      }
    }
    // Missing, duplicate or undrawn data must refuse before a zero-band result exists.
    refuseIfAny(problems);
    for (const candidate of candidates) {
      const root = candidate.root;
      if (root === undefined || selected.some(p => p.root?.limb === root.limb) || unmeasuredRoots.some(p => p.limb === root.limb)) continue;
      const names = candidates.filter(p => p.root?.limb === root.limb).map(p => p.a);
      unmeasuredRoots.push({ ...root, part: candidate.b, candidates: names,
        reason: 'no setup band with ' + names.join('/') + ' — not measured' });
    }
  }
  for (const root of selected) {
    add(root.a, root.b, root.declared[0], root.root?.bone);
    const pair = out.find(p => (p.a === root.a && p.b === root.b) || (p.a === root.b && p.b === root.a));
    if (pair !== undefined) pair.root = root.root;
  }
  return { pairs: out, unmeasuredRoots };
}


/**
 * Only the immediate named carrier is eligible. Slot binding and source provenance
 * establish candidates; stock setup alpha overlap selects all matching drawings.
 * No body provenance means legacy input, not proof of closed body-root seams.
 */
function motionRootCandidates(parts: PartsFile, rig: Record<string, unknown>): MotionSeamPair[] {
  const limbs = [...new Set(parts.parts.flatMap(p => p.limb === undefined ? [] : [p.limb.name]))];
  // Root-free inputs keep the old selector without inspecting irrelevant body bindings.
  if (limbs.length === 0) return [];
  const bodies = partsTagged(parts, ['topwear', 'bottomwear']).filter(p => p.limb === undefined);
  if (bodies.length === 0) return [];
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => { problems.push({ code: 'CHECK_MOTION_SEAM_ROOT', object, detail }); };
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
  const skin = isRecord(rig.skins) && isRecord(rig.skins.default) ? rig.skins.default : {};
  const binding = (part: PartRecord): Record<string, unknown> | null => {
    const matches = slots.filter(s => s.name === part.name);
    const on = skin[part.name];
    const slot = matches.length === 1 ? matches[0] : null;
    const attachment = slot !== null && typeof slot.attachment === 'string' && isRecord(on) ? on[slot.attachment] : undefined;
    if (parts.parts.filter(p => p.name === part.name).length !== 1 || slot === null || typeof slot.bone !== 'string' || !isRecord(attachment)) {
      bad('part "' + part.name + '"', 'requires one part, one slot of that name and its named setup attachment in the default skin; found ' + matches.length + ' slot(s)');
      return null;
    }
    return slot;
  };
  const carriers = bodies.map(part => ({ part, slot: binding(part) }));
  // Match applyTurn's emitted structure, not a name prefix or a nearby ancestor.
  // Its leaf/control bones have exactly these fields; no transform tolerance is introduced.
  const keys = (record: Record<string, unknown>, wanted: readonly string[]): boolean =>
    Object.keys(record).sort().join(',') === [...wanted].sort().join(',');
  const identity = (bone: Record<string, unknown>, parent: string): boolean =>
    keys(bone, ['name', 'parent', 'x', 'y']) && bone.parent === parent && bone.x === 0 && bone.y === 0;
  const generatedBodyTurn = (part: PartRecord, slot: Record<string, unknown>, parent: string): boolean => {
    const colon = part.name.indexOf(':');
    const prefix = colon < 0 ? '' : part.name.slice(0, colon + 1);
    const stem = colon < 0 ? part.name : part.name.slice(colon + 1);
    const twin = rigTurnTwin(part.name, parent);
    if (slot.bone !== twin) return false;
    const children = bones.filter(bone => bone.name === twin);
    const turnBone = `${prefix}${TURN_BONE}`;
    const controls = bones.filter(bone => bone.name === turnBone);
    const controlOk = colon < 0
      ? controls.length === 1 && identity(controls[0], ROOT_BONE)
      : controls.length === 1 && keys(controls[0], ['name', 'parent', 'x', 'y']) &&
        (controls[0].parent === ROOT_BONE || controls[0].parent === `${prefix}${PLACEMENT_BONE_NAME}` || controls[0].parent === `${prefix}${ROOT_BONE}`);
    if (children.length !== 1 || !identity(children[0], parent) || !controlOk) return false;
    const expectedConstraint = `${prefix}${turnConstraintName(stem)}`;
    const constraints = (Array.isArray(rig.constraints) ? rig.constraints : []).filter(isRecord)
      .filter(constraint => constraint.name === expectedConstraint);
    if (constraints.length !== 1) return false;
    const constraint = constraints[0];
    if (!keys(constraint, ['type', 'name', 'bones', 'source', 'localSource', 'additive', 'properties']) ||
        constraint.type !== 'transform' || constraint.source !== turnBone ||
        constraint.localSource !== true || constraint.additive !== true || !Array.isArray(constraint.bones) ||
        constraint.bones.length === 0 || constraint.bones.some(name => typeof name !== 'string') ||
        new Set(constraint.bones).size !== constraint.bones.length || !constraint.bones.includes(twin)) return false;
    // Every target belongs to this part's generated row, even on a multi-bone body mesh.
    if (!constraint.bones.every(name => {
      const targets = bones.filter(bone => bone.name === name);
      if (targets.length !== 1 || typeof targets[0].parent !== 'string') return false;
      const carrier = targets[0].parent;
      return targets[0].name === rigTurnTwin(part.name, carrier) && identity(targets[0], carrier) &&
        bones.filter(bone => bone.name === carrier).length === 1;
    })) return false;
    const properties = constraint.properties;
    if (!isRecord(properties) || !keys(properties, ['x']) || !isRecord(properties.x) ||
        !keys(properties.x, ['to']) || !isRecord(properties.x.to) || !keys(properties.x.to, ['x']) ||
        !isRecord(properties.x.to.x) || !keys(properties.x.to.x, ['scale'])) return false;
    const fraction = properties.x.to.x.scale;
    // applyTurn emits no row/twin at fraction0; its nonzero fraction is finite, not guessed here.
    return typeof fraction === 'number' && Number.isFinite(fraction) && fraction !== 0;
  };
  const out: MotionSeamPair[] = [];
  for (const limb of limbs) {
    const roots = parts.parts.filter(p => p.limb?.name === limb && p.limb.segment === 0);
    if (roots.length !== 1) {
      bad('config.limbs.' + limb, 'has ' + roots.length + ' segment-zero part(s); exactly one is required to identify its body-root seam');
      continue;
    }
    const root = roots[0];
    const l = root.limb as LimbRecord;
    const object = 'root part "' + root.name + '" (config.limbs.' + limb + ', bone "' + l.bone + '")';
    const named = bones.filter(b => b.name === l.bone);
    if (named.length !== 1 || typeof named[0].parent !== 'string' || bones.filter(b => b.name === named[0].parent).length !== 1) {
      bad(object, 'requires one declared bone and its one named immediate parent in rig.json; found ' + named.length + ' bone(s), parent ' + JSON.stringify(named[0]?.parent));
      continue;
    }
    const parent = named[0].parent;
    const slot = binding(root);
    if (slot === null) continue;
    const twin = rigTurnTwin(root.name, l.bone);
    const twinBones = bones.filter(b => b.name === twin);
    if (slot.bone !== l.bone && !(slot.bone === twin && twinBones.length === 1 && twinBones[0].parent === l.bone)) {
      bad(object, 'slot binds "' + String(slot.bone) + '"; the declared bone "' + l.bone + '" or its named turn child is required');
      continue;
    }
    const eligible = carriers.filter(c => c.slot !== null && (c.slot.bone === parent || generatedBodyTurn(c.part, c.slot, parent)));
    if (eligible.length === 0) {
      bad(object, 'requires a topwear/bottomwear body drawing whose slot binds its immediate parent "' + parent + '" directly or through its verified generated turn child; found none; no nearest, name or mesh-influence fallback');
      continue;
    }
    for (const { part: body } of eligible) out.push({ pair: body.name + '|' + root.name, a: body.name, b: root.name,
      declared: ['config.limbs.' + limb + ' segment 0, body carrier "' + parent + '" from ' + body.from],
      joints: [l.bone], root: { limb, bone: l.bone, parent } });
  }
  refuseIfAny(problems);
  return out;
}

/** A frame's opening of one kind over the floor ({@link MOTION_SEAM_FLOOR}): more cells than its box, in cells, is long. */
export function openingOverFloor(hit: { px: number; cell: number; box: readonly [number, number, number, number] }): boolean {
  const long = Math.round(Math.max(hit.box[2] - hit.box[0], hit.box[3] - hit.box[1]) / hit.cell);
  return hit.px > long;
}

/** Frame indices as runs, `[0-6, 8, 13]`: the form rigc prints a frame list in. */
export function frameRuns(frames: readonly number[]): string {
  const runs: string[] = [];
  for (let i = 0; i < frames.length; ) {
    let j = i;
    while (j + 1 < frames.length && frames[j + 1] === frames[j] + 1) j++;
    runs.push(i === j ? String(frames[i]) : `${frames[i]}-${frames[j]}`);
    i = j + 1;
  }
  return `[${runs.join(', ')}]`;
}

/**
 * A planted defect, for the suite's mutants only (`SO` controls in `selftest.ts`). Every caller in `src/` passes none.
 */
export interface MotionSeamPlant {
  /** Report every frame rigc names open, the one-cell cracks included: the floor removed. */
  noFloor?: true;
  /** Print the line's head and none of its WARN lines: the warning suppressed. */
  silent?: true;
}


/** One raw opening in rigc cells; actual raw frame time is read separately for coverage. */
export interface MotionSeamHit {
  index: number;
  px: number;
  cell: number;
  box: [number, number, number, number];
}

/** Per-frame body-root metric, using only stock partition counts. */
export interface MotionRootCells {
  index: number;
  gap: number;
  gapOpen: number;
  gapCovered: number;
  ghostA: number;
  ghostB: number;
  under: 'a' | 'b' | null;
  underGhost: number;
  overGhost: number;
  counted: number;
  /** Original raw-kind box floor, never the narrowed partition box. */
  floor?: number;
  floor_box?: MotionSeamHit['box'];
}
export type RootDrawOrderReader = (pair: MotionSeamPair, animation: string, index: number, time: number | undefined) => 'a' | 'b';

/** Geometry attachments are the stock poser's resolved draw order on that frame, back to front. */
export function motionRootDrawOrderReader(rendered: string): RootDrawOrderReader {
  const animations = new Map<string, Map<number, { time: number; slots: string[] }>>();
  return (pair, animation, index, time) => {
    const fail = (detail: string): never => {
      refuseIfAny([{ code: 'FRAMES_SIDECAR', object: pair.pair + ' in ' + animation + ' frame ' + index,
        detail: 'body-root resolved draw order unavailable: ' + detail }]);
      throw new Error('unreachable');
    };
    let frames = animations.get(animation);
    if (frames === undefined) {
      const problems: Problem[] = [];
      const sidecar = readJson(join(rendered, 'frames.json'), problems);
      const set = Array.isArray(sidecar?.sets) ? sidecar.sets.find(v => isRecord(v) && v.animation === animation) : undefined;
      if (!isRecord(set) || typeof set.dir !== 'string' || isAbsolute(set.dir) || set.dir.split(/[\\/]/).includes('..')) return fail('local animation directory required');
      const geometry = readJson(join(rendered, set.dir, GEOMETRY_FILE), problems);
      refuseIfAny(problems);
      if (geometry?.animation !== animation || !Array.isArray(geometry.frames)) return fail('same-animation geometry required');
      frames = new Map();
      for (const value of geometry.frames) {
        if (!isRecord(value) || !Number.isInteger(value.index) || typeof value.time !== 'number' || !Number.isFinite(value.time) ||
          !Array.isArray(value.attachments) || value.attachments.some(v => !isRecord(v) || typeof v.slot !== 'string')) return fail('finite frame identity and attachment roster required');
        const slots = value.attachments.map(v => String((v as Record<string, unknown>).slot));
        if (new Set(slots).size !== slots.length || frames.has(Number(value.index))) return fail('duplicate frame or slot');
        frames.set(Number(value.index), { time: value.time, slots });
      }
      animations.set(animation, frames);
    }
    const frame = frames.get(index);
    if (frame === undefined || frame.time !== time) return fail('raw and geometry frame time differ');
    const a = frame.slots.indexOf(pair.a), b = frame.slots.indexOf(pair.b);
    if (a < 0 || b < 0 || a === b) return fail('both named pair slots required exactly once');
    return a < b ? 'a' : 'b';
  };
}
export interface MotionSeamWorldKind {
  max_px: number;
  worst: MotionSeamHit | null;
}
/** Raw gap and ghost readings, including cells under the warning floor. */
export interface MotionSeamWorldRow {
  pair: string;
  animation: string;
  status: 'read' | 'skip';
  drawn: number;
  banded: number;
  gap: MotionSeamWorldKind;
  ghost: MotionSeamWorldKind;
}
export interface MotionSeamWorld {
  wind: [number, number];
  gravity: [number, number];
  status: 'REPORTED' | 'SKIP';
  reason?: string;
  /** Complete rigc render directory, relative to check.json; absent when not rendered. */
  dir?: string;
  rows: MotionSeamWorldRow[];
}
export interface MotionSeamWorlds {
  default: MotionSeamWorld;
  still: MotionSeamWorld;
}

/** No callback and no output for nonphysics; a wind no constraint answers is not measured. */
export function motionSeamWorlds(physics: boolean, answersWind: boolean, read: (world: 'default' | 'still') => MotionSeamWorldRow[]): MotionSeamWorlds | undefined {
  if (!physics) return undefined;
  const world = (wind: [number, number], rows: MotionSeamWorldRow[], reason?: string): MotionSeamWorld => {
    const measured = rows.some(r => r.status === 'read');
    return { wind, gravity: [0, 1], status: measured ? 'REPORTED' : 'SKIP',
      ...(measured ? {} : { reason: reason ?? 'rigc read no band on any frame of any declared pair in any animation' }), rows };
  };
  return {
    default: world([1, 0], read('default')),
    still: answersWind ? world([0, 0], read('still')) : world([0, 0], [], 'no physics constraint answers wind; still air is not separately measurable'),
  };
}

/** The same validated sidecars as the warning, retaining the raw gap and ghost cells. */
export function readMotionSeamWorldRows(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[]): MotionSeamWorldRow[] {
  const rows: MotionSeamWorldRow[] = [];
  readMotionSeams(dir, animations, fps, pairs.map(({ root: _root, ...pair }) => pair), {}, rows);
  return rows;
}


/** Publish complete validated render directories with check.json; roll back if its writer fails. */
export function publishMotionSeamWorlds(out: string, scratch: string, worlds: MotionSeamWorlds, publishCheck: () => void): void {
  const problems: Problem[] = [];
  const names = (['default', 'still'] as const).filter(name => worlds[name].dir !== undefined);
  for (const name of names) {
    const world = worlds[name];
    const home = join(scratch, name);
    if (world.dir !== MOTION_SEAM_DIR + '/' + name) problems.push({ code: 'FRAMES_SIDECAR', object: 'seam world ' + name, detail: 'raw directory reference must be ' + MOTION_SEAM_DIR + '/' + name });
    const manifest = readJson(join(home, 'frames.json'), problems);
    const sets = manifest !== null && Array.isArray(manifest.sets) ? manifest.sets.filter(isRecord) : [];
    for (const animation of new Set(world.rows.map(row => row.animation))) {
      const set = sets.find(item => item.animation === animation);
      const rawDir = set !== undefined && typeof set.dir === 'string' ? set.dir : null;
      const at = rawDir === null ? null : resolve(home, rawDir);
      const rel = at === null ? '..' : relative(home, at);
      if (rawDir === null || isAbsolute(rawDir) || at === null || isAbsolute(rel) || /^\.\.(?:[\\/]|$)/.test(rel) || !existsSync(join(at, SEAM_READING_FILE))) {
        problems.push({ code: 'FRAMES_SIDECAR', object: home, detail: 'animation ' + JSON.stringify(animation) + ' raw dir ' + JSON.stringify(rawDir) + ' must be relative, stay inside its render directory and hold seam.json' });
      }
    }
  }
  refuseIfAny(problems);
  for (const name of names) retainedCheckRenderPlan(join(scratch, name));
  const stage = join(scratch, '_publish');
  const previous = join(scratch, '_previous');
  const kept = join(out, MOTION_SEAM_DIR);
  const check = join(out, 'check.json');
  const previousCheck = existsSync(check) ? readFileSync(check) : null;
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  for (const name of names) retainCheckRender(join(scratch, name), join(stage, name));
  const hadPrevious = existsSync(kept);
  if (hadPrevious) renameSync(kept, previous);
  try {
    renameSync(stage, kept);
    publishCheck();
  } catch (err) {
    rmSync(kept, { recursive: true, force: true });
    if (hadPrevious) renameSync(previous, kept);
    if (previousCheck === null) rmSync(check, { force: true });
    else writeFileSync(check, previousCheck);
    throw err;
  }
  rmSync(previous, { recursive: true, force: true });
}

type SeamHitRead = MotionSeamHit;

/**
 * The rows of one `rigc render --seam` run over every animation: `frames.json`
 * names each set's directory, each `seam.json` (`rigc-seam/1`) its pairs in
 * the flag's order. Refuses (`FRAMES_SIDECAR`), every problem at once, a set or
 * file that is missing, a file that is not the animation's or not at the rate
 * asked, a pair out of the flag's order, and a field of the wrong shape.
 */
export function readMotionSeams(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], plant: MotionSeamPlant = {}, worldRows?: MotionSeamWorldRow[], drawOrderReader?: RootDrawOrderReader): MotionSeamRow[] {
  return readSeamRows(dir, animations, fps, pairs, plant, worldRows, false, drawOrderReader);
}

/** The same stock seam reader, restricted to one canonical setup-only frame. */
export function readMotionRootSetup(dir: string, fps: number, pairs: readonly MotionSeamPair[]): MotionRootSetupRow[] {
  const problems: Problem[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const set = sets[0];
  if (sidecar?.spec !== 'rigc-frames/1' || sets.length !== 1 || set.animation !== null || set.fps !== fps ||
    set.sampled !== 1 || set.written !== 1 || set.stride !== 1 || set.duration !== 0 || typeof set.dir !== 'string' ||
    isAbsolute(set.dir) || set.dir.split(/[\\/]/).includes('..')) {
    problems.push({ code: 'FRAMES_SIDECAR', object: join(dir, 'frames.json'),
      detail: 'requires exactly one stock setup-only set: animation null, sampled/written/stride 1, duration 0, the requested fps and a local directory; unavailable is not zero overlap' });
  }
  refuseIfAny(problems);
  const rows = readSeamRows(dir, ['setup'], fps, pairs, {}, undefined, true);
  for (const row of rows) if (row.drawn !== 1 || (row.banded !== 0 && row.banded !== 1) || row.status !== (row.banded === 1 ? 'read' : 'skip')) {
    problems.push({ code: 'FRAMES_SIDECAR', object: row.pair,
      detail: 'setup seam requires both drawings on its one frame, banded 0/1 and matching skip/read; an absent drawing is not zero overlap' });
  }
  refuseIfAny(problems);
  return rows.map(({ pair, drawn, banded, status }) => ({ pair, drawn, banded, status }));
}

function readSeamRows(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], plant: MotionSeamPlant = {}, worldRows?: MotionSeamWorldRow[], setup = false, drawOrderReader?: RootDrawOrderReader): MotionSeamRow[] {
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => {
    problems.push({ code: 'FRAMES_SIDECAR', object, detail });
  };
  const rows: MotionSeamRow[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const nums = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === 'number');
  const hitOf = (h: unknown): SeamHitRead | null =>
    isRecord(h) && typeof h.index === 'number' && typeof h.px === 'number' && typeof h.cell === 'number' && h.cell > 0 && nums(h.box) && h.box.length === 4 ? { index: h.index, px: h.px, cell: h.cell, box: [h.box[0], h.box[1], h.box[2], h.box[3]] } : null;
  for (const animation of animations) {
    const rawAnimation = setup ? null : animation;
    const set = sets.find((x) => x.animation === rawAnimation);
    if (set === undefined || typeof set.dir !== 'string') {
      bad(join(dir, 'frames.json'), `names no frame set for animation ${JSON.stringify(animation)}; \`rigc render --seam\` over the build writes one per animation`);
      continue;
    }
    const path = join(dir, set.dir, SEAM_READING_FILE);
    const file = readJson(path, problems);
    if (file === null) continue;
    if (file.spec !== SEAM_READING_SPEC) bad(path, `spec is ${JSON.stringify(file.spec)}; "${SEAM_READING_SPEC}" is required`);
    if (file.animation !== rawAnimation) bad(path, `animation is ${JSON.stringify(file.animation)}; ${JSON.stringify(rawAnimation)} is required`);
    if (file.fps !== fps) bad(path, `fps is ${JSON.stringify(file.fps)}; ${fps}, the rate asked for, is required`);
    const read = Array.isArray(file.pairs) ? file.pairs : [];
    if (read.length !== pairs.length) bad(path, `holds ${read.length} pair(s); the ${pairs.length} asked for, in the flag's order, are required`);
    pairs.forEach((want, i) => {
      const p = read[i];
      const at = `${path} pairs[${i}]`;
      if (!isRecord(p) || p.a !== want.a || p.b !== want.b) {
        bad(at, `is ${JSON.stringify(isRecord(p) ? `${String(p.a)}|${String(p.b)}` : p)}; "${want.pair}", the flag's entry ${i}, is required`);
        return;
      }
      if ((p.status !== 'read' && p.status !== 'skip') || typeof p.drawn !== 'number' || typeof p.banded !== 'number' || !nums(p.opens)) {
        bad(at, 'is not { a, b, drawn, banded, status, opens, maxPx, gap, ghost } as rigc-seam/1 writes it');
        return;
      }
      const over = new Map<number, number>();
      let rootWorst: MotionSeamRow['worst'];
      let warnWorst: MotionSeamRow['worst'];
      const rootFrames = new Set<number>();
      const cells: MotionRootCells[] = [];
      const kinds: Record<'gap' | 'ghost', MotionSeamWorldKind> = { gap: { max_px: 0, worst: null }, ghost: { max_px: 0, worst: null } };
      for (const kind of ['gap', 'ghost'] as const) {
        const k = p[kind];
        const frames = isRecord(k) && Array.isArray(k.frames) ? k.frames.map(hitOf) : null;
        if (frames === null || frames.some((h) => h === null)) {
          bad(`${at} ${kind}`, 'is not { frames: [{ index, px, cell, box }…], spans, worst } as rigc-seam/1 writes it');
          return;
        }
        const hits = frames as SeamHitRead[];

        const worst = hits.reduce<MotionSeamHit | null>((best, h) => best === null || h.px > best.px || (h.px === best.px && h.index < best.index) ? h : best, null);
        kinds[kind] = { max_px: worst?.px ?? 0, worst };
        // Existing internal pairs retain their original maximum-kind warning and floor.
        for (const h of hits) if (want.root === undefined && (plant.noFloor === true || openingOverFloor(h))) {
          over.set(h.index, Math.max(over.get(h.index) ?? 0, h.px));
          if (warnWorst === undefined || h.px > warnWorst.px || (h.px === warnWorst.px && h.index < warnWorst.index)) warnWorst = { ...h, kind };
        }
      }
      if (want.root !== undefined && !setup) {
        const partitions = new Map<string, SeamHitRead[]>();
        for (const name of ['gap', 'ghost', 'gapOpen', 'gapCovered', 'ghostA', 'ghostB']) {
          const value = p[name];
          const hits = isRecord(value) && Array.isArray(value.frames) ? value.frames.map(hitOf) : null;
          if (hits === null || hits.some(h => h === null)) { bad(at + ' ' + name, 'requires stock per-frame cell partitions from rig-c >=2.69.0'); return; }
          if (new Set(hits.map(h => h?.index)).size !== hits.length || hits.some(h => h === null || !Number.isSafeInteger(h.index) || h.index < 0 || !Number.isSafeInteger(h.px) || h.px <= 0 || !Number.isFinite(h.cell) || !h.box.every(Number.isFinite) || h.box[2] <= h.box[0] || h.box[3] <= h.box[1])) {
            bad(at + ' ' + name, 'requires unique nonnegative frame indices, positive whole counts and finite boxes'); return;
          }
          if (!isRecord(value) || !Array.isArray(value.frames) || value.frames.some(v => !isRecord(v) || typeof v.time !== 'number' || !Number.isFinite(v.time) || v.time < 0)) {
            bad(at + ' ' + name, 'requires the actual finite stock frame time'); return;
          }
          partitions.set(name, hits as SeamHitRead[]);
        }
        const rawHits = (name: string): SeamHitRead[] => {
          const value = p[name];
          return isRecord(value) && Array.isArray(value.frames) ? value.frames.map(hitOf).filter((h): h is SeamHitRead => h !== null) : [];
        };
        for (const hits of partitions.values()) for (const h of hits) rootFrames.add(h.index);
        for (const index of [...rootFrames].sort((a, b) => a - b)) {
          const hit = (name: string): SeamHitRead | undefined => partitions.get(name)?.find(h => h.index === index);
          const count = (name: string): number => hit(name)?.px ?? 0;
          if (count('gapOpen') + count('gapCovered') !== count('gap') || count('ghostA') + count('ghostB') !== count('ghost')) {
            bad(at + ' frame ' + index, 'gapOpen + gapCovered must equal gap and ghostA + ghostB must equal ghost'); continue;
          }
          const raw = [...rawHits('gap'), ...rawHits('ghost')].find(h => h.index === index);
          const source = ['gap', 'ghost'].flatMap(name => {
            const value = p[name]; return isRecord(value) && Array.isArray(value.frames) ? value.frames.filter(v => isRecord(v) && v.index === index) : [];
          })[0];
          const time = isRecord(source) && typeof source.time === 'number' ? source.time : undefined;
          const coherent = [...partitions].every(([name, hits]) => {
            const h = hits.find(h => h.index === index);
            if (h === undefined) return true;
            const value = p[name];
            const record = isRecord(value) && Array.isArray(value.frames) ? value.frames.find(v => isRecord(v) && v.index === index) : undefined;
            return isRecord(record) && record.time === time && h.cell === raw?.cell;
          });
          if (!coherent) { bad(at + ' frame ' + index, 'all raw and partition hits must share the actual frame time and stock cell size'); continue; }

          if (count('ghost') > 0 && drawOrderReader === undefined) { bad(at + ' frame ' + index, 'resolved per-frame draw-order reader required for ghost ownership'); continue; }
          const under = count('ghost') > 0 ? drawOrderReader?.(want, animation, index, time) ?? null : null;
          const underHit = under === null ? undefined : hit(under === 'a' ? 'ghostA' : 'ghostB');
          // Visibility changes the count, not the existing raw kind's floor.
          // With both kinds contributing, their original raw boxes are united.
          const counted = count('gapOpen') + (underHit?.px ?? 0);
          const bounds = [count('gapOpen') > 0 ? hit('gap') : undefined, underHit === undefined ? undefined : hit('ghost')].filter((h): h is SeamHitRead => h !== undefined);
          const cell = raw?.cell ?? 0;
          const box: MotionSeamHit['box'] | undefined = bounds.length === 0 ? undefined : [Math.min(...bounds.map(h => h.box[0])), Math.min(...bounds.map(h => h.box[1])), Math.max(...bounds.map(h => h.box[2])), Math.max(...bounds.map(h => h.box[3]))];
          const floor = box === undefined ? undefined : Math.round(Math.max(box[2] - box[0], box[3] - box[1]) / cell);
          cells.push({ index, gap: count('gap'), gapOpen: count('gapOpen'), gapCovered: count('gapCovered'), ghostA: count('ghostA'), ghostB: count('ghostB'),
            under, underGhost: underHit?.px ?? 0, overGhost: count('ghost') - (underHit?.px ?? 0), counted,
            ...(box === undefined ? {} : { floor, floor_box: box }) });
          if (box === undefined || raw === undefined) continue;
          const h = { index, px: counted, cell, box };
          if (plant.noFloor === true || openingOverFloor(h)) {
            over.set(index, counted);
            if (rootWorst === undefined || counted > rootWorst.px || (counted === rootWorst.px && index < rootWorst.index)) rootWorst = { ...h, kind: underHit === undefined ? 'gapOpen' : hit('gapOpen') === undefined ? 'underGhost' : 'gapOpen+underGhost' };
          }
        }
      }
      const contact = setup ? undefined : jointContactReading(p.jointContact, want.joints ?? [], set.written ?? set.sampled, at, problems);
      if (contact === null) return;
      worldRows?.push({ ...checkRow('SEAM_OVER_MOTION.worlds.*.rows', 'pair', false, [want.a, want.b]), pair: want.pair, animation, status: p.status, drawn: p.drawn, banded: p.banded, gap: kinds.gap, ghost: kinds.ghost });
      const opens = [...over.keys()].sort((x, y) => x - y);
      rows.push({
        ...checkRow('SEAM_OVER_MOTION.rows', 'pair', motionSeamFinding(want.root !== undefined, p.status, p.banded, opens.length), [want.a, want.b]),
        pair: want.pair,
        animation,
        ...(setup ? {} : { joint_contact: contact === undefined ? undefined : { ...contact, reasons: contact.reasons.map(r => ({ ...r, ...checkRow('SEAM_OVER_MOTION.rows[].joint_contact.reasons', 'pair', false, [want.a, want.b]) })) } }),
        status: p.status,
        drawn: p.drawn,
        banded: p.banded,
        opens,
        px: opens.map((f) => over.get(f) ?? 0),
        max_px: opens.reduce((m, f) => Math.max(m, over.get(f) ?? 0), 0),
        under_floor: (want.root === undefined ? p.opens : [...rootFrames].filter(f => cells.some(c => c.index === f && c.counted > 0))).filter((f) => !over.has(f)),
        ...(rootWorst === undefined ? {} : { worst: rootWorst }),
        ...(warnWorst === undefined || setup ? {} : { worst: warnWorst }),
        ...(want.root === undefined ? {} : { cells: cells.map(r => ({ ...r, ...checkRow('SEAM_OVER_MOTION.rows[].cells', 'pair', false, [want.a, want.b]) })) }),
      });
    });
  }
  refuseIfAny(problems);
  return rows;
}

/** Share the existing non-root warning and active root failure predicates. */
export function motionSeamFinding(root: boolean, status: string, banded: number, opens: number): boolean {
  return opens > 0 && (!root || (status === 'read' && banded > 0));
}

/** Only active proven roots gate gapOpen plus UNDER-owned ghost; existing warnings/floor are unchanged. */
export function motionSeamLine(pairs: MotionSeamPair[], animations: string[], fps: number, rows: MotionSeamRow[], reason?: string, problems: Problem[] = [], unmeasuredRoots: readonly MotionUnmeasuredRoot[] = []): MotionSeamLine {
  const roots = pairs.filter(p => p.root !== undefined);
  const rootNames = new Set(roots.map(p => p.pair));
  const warnings = rows.filter((r) => !rootNames.has(r.pair) && r.opens.length > 0).length;
  const failed = rows.filter(r => rootNames.has(r.pair) && r.status === 'read' && r.banded > 0 && r.opens.length > 0);
  for (const row of failed) {
    const h = row.worst;
    problems.push({ code: 'CHECK_SEAM_OVER_MOTION', object: 'body-root seam "' + row.pair + '" in "' + row.animation + '"',
      detail: h === undefined
        ? 'opens on frames ' + frameRuns(row.opens) + ', max ' + row.max_px + ' cells; no above-floor root hit metadata was returned'
        : h.kind + ' at frame ' + h.index + ' (t = ' + h.index / fps + 's): ' + h.px + ' cells, cell ' + h.cell + ', world box [' + h.box.join(', ') + ']; at most ' + Math.round(Math.max(h.box[2] - h.box[0], h.box[3] - h.box[1]) / h.cell) + ' cells, the unchanged one-cell floor, is required' });
  }
  const missing = roots.flatMap(p => animations.length === 0 ? ['"' + p.pair + '": no animation'] : animations.flatMap(a => {
    const row = rows.find(r => r.pair === p.pair && r.animation === a);
    return row?.status === 'read' && row.banded > 0 ? [] : ['"' + p.pair + '" in "' + a + '": ' + (p.unread ?? (row === undefined ? 'no returned reading' : 'no band on any frame'))];
  }));
  const unmeasured = unmeasuredRoots.map(root => ({ ...root, ...checkRow('SEAM_OVER_MOTION.roots.unmeasured', 'part', false, [root.part]), candidates: [...root.candidates] }));
  const rootReasons = [...missing, ...unmeasured.map(root => 'root pair for ' + root.limb + ': ' + root.reason)];
  const rootGate: MotionSeamLine['roots'] = roots.length === 0 && unmeasured.length === 0 ? undefined : {
    status: failed.length > 0 ? 'FAIL' : rootReasons.length > 0 || reason !== undefined ? 'SKIP' : 'PASS',
    mode: 'gap-open+under-ghost', ghost_owner: 'resolved-draw-order',
    pairs: roots.map(p => p.pair), failed: failed.length,
    ...(rootReasons.length === 0 && reason === undefined ? {} : { reason: unmeasured.length === 0 ? (reason ?? missing.join('; ')) : [reason, ...rootReasons].filter(r => r !== undefined).join('; ') }),
    ...(unmeasured.length === 0 ? {} : { unmeasured }),
  };
  const read = rows.some((r) => r.status === 'read' && r.banded > 0);
  const legacySkipWhy =
    reason ??
    (pairs.length === 0 && unmeasured.length > 0 ? rootGate?.reason : undefined) ??
    (read
      ? undefined
      : pairs.every((p) => p.unread !== undefined)
        ? `no declared pair is read: ${pairs.map((p) => `"${p.pair}" ${String(p.unread)}`).join('; ')}`
        : `rigc read no band on any frame of any declared pair in any animation — nothing measured, which is not a seam that held`);
  // The renderer reader requires one row per animation for every pair with both slots available.
  const partial = pairs.some(p => p.unread !== undefined) || rows.some(r => r.status === 'skip' || r.banded <= 0);
  const status = rootGate?.status === 'FAIL' ? 'FAIL'
    : legacySkipWhy !== undefined ? 'SKIP' : warnings > 0 ? 'WARN' : partial ? 'SKIP' : 'CLEAR';
  return {
    status,
    ...(status === 'SKIP' ? { reason: legacySkipWhy ?? 'one or more declared pair/animation readings are unmeasured' } : {}),
    fps,
    floor: MOTION_SEAM_FLOOR,
    pairs: pairs.map(p => ({ ...p, ...checkRow('SEAM_OVER_MOTION.pairs', 'pair', false, [p.a, p.b]) })),
    animations,
    warnings,
    rows: rows.map(r => {
      const pair = pairs.find(p => p.pair === r.pair);
      const unique = pair !== undefined && pairs.filter(p => p.pair === r.pair).every(p => p.a === pair.a && p.b === pair.b);
      return { ...r, ...checkRow('SEAM_OVER_MOTION.rows', unique ? 'pair' : 'rig', motionSeamFinding(rootNames.has(r.pair), r.status, r.banded, r.opens.length), unique ? [pair.a, pair.b] : []) };
    }),
    ...(rootGate === undefined ? {} : { roots: rootGate }),
  };
}

/** Enrich active non-root WARNs only, using the SAME seam render and raw hit time. */
export function enrichMotionSeamPoses(dir: string, rig: Record<string, unknown>, parts: PartsFile | null, pairs: readonly MotionSeamPair[], rows: MotionSeamRow[]): void {
  const wanted = rows.filter(row => row.opens.length > 0 && pairs.some(pair => pair.pair === row.pair && pair.root === undefined));
  if (wanted.length === 0) return;
  const problems: Problem[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  refuseIfAny(problems);
  const sets = Array.isArray(sidecar?.sets) ? sidecar.sets.filter(isRecord) : [];
  // Slots/weights already bind drawn stop links; resolve their ancestry in the same graph rig-c compiles.
  const expanded = Array.isArray(rig.stops) ? (expandStops(rig as unknown as RigcRigSpec, 'rig.json') as unknown as Record<string, unknown>) : rig;
  const bones = (Array.isArray(expanded.bones) ? expanded.bones : []).filter(isRecord);
  const skin = isRecord(rig.skins) && isRecord(rig.skins.default) ? rig.skins.default : {};
  const cache = new Map<string, { geometry: Record<string, unknown>; seam: Record<string, unknown>; cohort: FrameSet; parsed: IdleGeometry }>();
  for (const row of wanted) {
    const h = row.worst;
    if (h === undefined) geometryProblem(row.pair, 'above-floor WARN has no worst raw hit');
    const matches = sets.filter(set => set.animation === row.animation);
    const set = matches[0];
    if (matches.length !== 1 || typeof set.dir !== 'string' || isAbsolute(set.dir) || set.dir.split(/[\\/]/).includes('..')) geometryProblem(row.animation, 'one local same-animation frame set required for WARN pose');
    let data = cache.get(row.animation);
    if (data === undefined) {
      const geometry = readJson(join(dir, String(set.dir), GEOMETRY_FILE), problems);
      const seam = readJson(join(dir, String(set.dir), SEAM_READING_FILE), problems);
      refuseIfAny(problems);
      if (geometry === null || seam === null || !Array.isArray(geometry.frames) || geometry.frames.length !== set.written) geometryProblem(row.animation, 'stock seam geometry frame count differs from frames.json');
      const cohort = readFrameSet(join(dir, String(set.dir)));
      const parsed = readGeometry(join(dir, String(set.dir), GEOMETRY_FILE), cohort.written);
      if (parsed === null) geometryProblem(row.animation, 'same-render geometry is missing');
      data = { geometry, seam, cohort, parsed };
      cache.set(row.animation, data);
    }
    const rawPairs = Array.isArray(data.seam.pairs) ? data.seam.pairs.filter(isRecord) : [];
    const pair = pairs.find(p => p.pair === row.pair);
    const raw = rawPairs.find(p => p.a === pair?.a && p.b === pair?.b);
    const kind = raw?.[h.kind];
    const hits = isRecord(kind) && Array.isArray(kind.frames) ? kind.frames.filter(isRecord) : [];
    const hitsAt = hits.filter(hit => hit.index === h.index && hit.px === h.px && hit.cell === h.cell && JSON.stringify(hit.box) === JSON.stringify(h.box));
    const time = hitsAt[0]?.time;
    if (hitsAt.length !== 1 || typeof time !== 'number' || !Number.isFinite(time)) geometryProblem(row.pair, 'one matching worst raw hit with actual finite time required');
    const rawFrames = (data.geometry.frames as unknown[]).filter(isRecord);
    const frame = rawFrames.find(f => f.index === h.index);
    const shown = Array.isArray(frame?.attachments) ? frame.attachments.filter(isRecord) : [];
    const carriers = new Set<string>();
    for (const name of [pair?.a, pair?.b]) {
      const active = shown.filter(a => a.slot === name);
      const onValue = typeof name === 'string' ? skin[name] : undefined;
      const on = isRecord(onValue) ? onValue : {};
      const attachment = active.length === 1 && typeof active[0].attachment === 'string' ? on[active[0].attachment] : undefined;
      if (!isRecord(attachment)) geometryProblem(row.pair, `slot "${String(name)}": active default-skin drawing unavailable at worst frame`);
      if (Array.isArray(attachment.weights)) {
        const weights = attachment.weights.flatMap(v => Array.isArray(v) ? v.filter(isRecord) : []);
        for (const w of weights) if (typeof w.bone === 'string' && typeof w.weight === 'number' && w.weight > 0) carriers.add(w.bone);
      } else {
        const slot = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find(sl => sl.name === name);
        if (typeof slot?.bone !== 'string') geometryProblem(row.pair, `slot "${String(name)}": no declared bone`);
        carriers.add(slot.bone);
      }
    }
    if (carriers.size === 0) geometryProblem(row.pair, 'no positive-weight or rigid carrier at worst frame');
    const ancestry = new Set<string>();
    for (const carrier of carriers) {
      const seen = new Set<string>();
      let next: string | undefined = carrier;
      while (next !== undefined) {
        if (seen.has(next)) geometryProblem(row.pair, `cycle in carrier path at "${next}"`);
        seen.add(next);
        ancestry.add(next);
        const named = bones.filter(b => b.name === next);
        if (named.length !== 1) geometryProblem(row.pair, `carrier "${next}": one declared bone required`);
        next = typeof named[0].parent === 'string' ? named[0].parent : undefined;
      }
    }
    const joints = bones.filter(b => typeof b.name === 'string' && ancestry.has(b.name)).map(b => {
      const ranges = parts?.parts.flatMap(p => {
        const limb = p.limb;
        return limb !== undefined && limb.bone === b.name && limb.range !== undefined ? [limb.range] : [];
      }) ?? [];
      return { bone: String(b.name), parent: typeof b.parent === 'string' ? b.parent : null,
        inherit: typeof b.inherit === 'string' ? b.inherit : 'normal', ...seamStaticRange(ranges) };
    });
    for (const joint of joints) {
      const track = boneTrackOf(data.parsed, join(dir, String(set.dir), GEOMETRY_FILE), data.cohort, joint.bone);
      if (typeof track === 'string') geometryProblem(row.pair, track);
    }
    row.pose_at_worst = seamPoseFrame(data.geometry, row.animation, h.index, time, data.cohort, joints);
  }
}

/** One informational line per observed pair/animation; missing readings are named SKIP. */
export function motionJointContactLines(line: MotionSeamLine): string[] {
  if (line.rows.length === 0) return ['JOINT_CONTACT: SKIP — ' + (line.reason ?? 'no sampled pair/animation reading')];
  const lines = line.rows.map(row => {
    const c = row.joint_contact;
    const head = 'JOINT_CONTACT: "' + row.pair + '" in "' + row.animation + '"';
    if (c === undefined || c.status === 'SKIP') return head + ': SKIP — ' + (c?.reason ?? 'no contact observation');
    return head + ', joint ' + (c.joints.length === 0 ? 'unavailable' : c.joints.map(n => JSON.stringify(n)).join(', ')) +
      ': joined ' + c.joined + ', separated ' + c.separated + ', unavailable ' + c.unavailable + ' frame(s)' +
      (c.reasons.length === 0 ? '' : '; ' + c.reasons.map(r => r.reason + (r.frames === undefined ? '' : ' on frames ' + frameRuns(r.frames))).join('; ')) + '; report only';
  });
  for (const pair of line.pairs) if (!line.rows.some(row => row.pair === pair.pair)) lines.push('JOINT_CONTACT: "' + pair.pair + '": SKIP — ' + (pair.unread ?? line.reason ?? 'no sampled animation'));
  return lines;
}

/** One warning as the console prints it (issue #493's form, the floor's clause after it). */
export function motionSeamWarnText(r: MotionSeamRow): string {
  const pose = r.pose_at_worst;
  const evidence = pose === undefined ? '' : `; worst frame ${pose.index} (t = ${pose.time}s), ${pose.joints.map(j => `bone "${j.bone}" parent ${JSON.stringify(j.parent)} world ${j.world_x_axis_degrees === null ? 'unavailable' : round3(j.world_x_axis_degrees) + 'deg'}; relative setup axis ${j.parent_relative_setup_axis_delta_degrees_mod360 === null ? 'unavailable' : round3(j.parent_relative_setup_axis_delta_degrees_mod360) + 'deg modulo360'}, static range ${JSON.stringify(j.static_range)} (${j.comparison}${j.reason === undefined ? '' : ': ' + j.reason})`).join(' | ')}`;
  return `WARN seam "${r.pair}" opens on ${r.opens.length} frame(s) ${frameRuns(r.opens)} max ${r.max_px} px in "${r.animation}" — over the one-cell floor${r.under_floor.length === 0 ? '' : `, ${r.under_floor.length} more frame(s) one cell thick not reported`}${evidence}`;
}

/**
 * Issue #933: one undeclared setup-overlapping layer pair that opens a transparent hole inside the figure (`fillHoles(alpha > 0)`)
 * over motion, where the hole was covered at setup (`setupAlpha > 0`) and exceeds the one-cell thickness floor of the pair's
 * setup overlap box. Names the pair, the part under and the part above in draw order, the animation and worst frame, and the
 * size found against the size allowed.
 */
export interface FigureOpeningHit {
  pair: string;
  under: string;
  above: string;
  animation: string;
  frame: number;
  time: number;
  opens: number[];
  cell: number;
  found_cells: number;
  allowed_cells: number;
  box: [number, number, number, number];
}

/** Issue #933: the all-frames reading of opened alpha inside the figure across undeclared setup-overlapping layer pairs. */
export interface FigureOpeningReading {
  status: 'WARN' | 'CLEAR' | 'SKIP';
  reason?: string;
  fps: number;
  cell: number;
  pairs: number;
  animations: string[];
  warnings: number;
  openings: FigureOpeningHit[];
}

const QUAD_TRIANGLES: readonly number[] = [0, 1, 2, 0, 2, 3];

function rasterizePieceAlphaMask(
  cand: Candidate,
  piece: Piece,
  gw: number,
  gh: number,
  xMin: number,
  yMax: number,
  cell: number,
  out: Uint8Array,
): void {
  const page = cand.pages.get(piece.page);
  const alpha = piece.tint[3];
  if (page === undefined || alpha <= 0) return;
  const tris = piece.kind === 'region' ? QUAD_TRIANGLES : piece.triangles;
  const verts = piece.world;
  const uvs = piece.uvs;
  const pw = page.width;
  const ph = page.height;
  const pdata = page.data;
  for (let t = 0; t + 2 < tris.length; t += 3) {
    const i0 = tris[t];
    const i1 = tris[t + 1];
    const i2 = tris[t + 2];
    const x0 = (verts[i0 * 2] - xMin) / cell;
    const y0 = (yMax - verts[i0 * 2 + 1]) / cell;
    const x1 = (verts[i1 * 2] - xMin) / cell;
    const y1 = (yMax - verts[i1 * 2 + 1]) / cell;
    const x2 = (verts[i2 * 2] - xMin) / cell;
    const y2 = (yMax - verts[i2 * 2 + 1]) / cell;
    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(gw - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(gh - 1, Math.ceil(Math.max(y0, y1, y2)));
    const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    if (Math.abs(denom) < 1e-12) continue;
    const invDenom = 1 / denom;
    const u0 = uvs[i0 * 2];
    const v0 = uvs[i0 * 2 + 1];
    const u1 = uvs[i1 * 2];
    const v1 = uvs[i1 * 2 + 1];
    const u2 = uvs[i2 * 2];
    const v2 = uvs[i2 * 2 + 1];
    const dy12 = y1 - y2;
    const dx21 = x2 - x1;
    const dy20 = y2 - y0;
    const dx02 = x0 - x2;
    for (let py = minY; py <= maxY; py++) {
      const cy = py + 0.5 - y2;
      const rowOff = py * gw;
      const w0Base = dx21 * cy;
      const w1Base = dx02 * cy;
      for (let px = minX; px <= maxX; px++) {
        if (out[rowOff + px] === 1) continue;
        const cx = px + 0.5 - x2;
        const w0 = (dy12 * cx + w0Base) * invDenom;
        const w1 = (dy20 * cx + w1Base) * invDenom;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const u = w0 * u0 + w1 * u1 + w2 * u2;
        const v = w0 * v0 + w1 * v1 + w2 * v2;
        const tx = Math.max(0, Math.min(pw - 1, Math.floor(u * pw)));
        const ty = Math.max(0, Math.min(ph - 1, Math.floor(v * ph)));
        const a = pdata[(ty * pw + tx) * 4 + 3] * alpha;
        if (a > ART_ALPHA) out[rowOff + px] = 1;
      }
    }
  }
}

/**
 * Issue #933: read openings inside the figure over motion across every undeclared setup-overlapping layer pair (`a|b`).
 * A gap already transparent at the setup pose (`setupUnion === 0`, such as a deliberate gap between arm and body) is art
 * and is excluded, and a pocket closed only by a third part is excluded by requiring the opened cells to lie inside the
 * hole-filled union of the pair's own posed drawings (`fillHoles(a_t ∪ b_t)`). Only cells covered by both layers of a pair
 * at frame 0 that become transparent interior holes inside both the posed figure silhouette and `fillHoles(a_t ∪ b_t)` above
 * the pair's one-cell thickness floor are reported, naming the part above (`above`), the frame, the size found and the size
 * allowed in grid cells.
 */
export function readFigurePairOpenings(
  buildDir: string,
  animationNames: readonly string[],
  declaredPairs: ReadonlySet<string> = new Set(),
  fps = IDLE_FPS,
): FigureOpeningReading {
  if (animationNames.length === 0) {
    return { status: 'SKIP', reason: 'motion.json holds no animation, so there is no motion to read', fps, cell: 0, pairs: 0, animations: [], warnings: 0, openings: [] };
  }
  const skelPath = join(buildDir, 'skeleton.json');
  const atlasPath = join(buildDir, 'skeleton.atlas');
  if (!existsSync(skelPath)) {
    return { status: 'SKIP', reason: 'skeleton.json was not written', fps, cell: 0, pairs: 0, animations: [...animationNames], warnings: 0, openings: [] };
  }
  const api = officialRenderer();
  const cand = api.loadCandidate(
    {
      skeletonText: readFileSync(skelPath, 'utf8'),
      atlasText: existsSync(atlasPath) ? readFileSync(atlasPath, 'utf8') : null,
      atlasDir: buildDir,
      label: buildDir,
    },
    { skeleton: skelPath, atlas: atlasPath },
    undefined,
  );
  const openings: FigureOpeningHit[] = [];
  let maxPairs = 0;
  let firstCell = 0;
  for (const anim of animationNames) {
    const sampledFrames = api.throughPoser(cand.choice, (poser) => api.sampleAnimation(poser, anim, fps)).value;
    if (sampledFrames.length === 0) continue;
    let xMin = Infinity;
    let yMin = Infinity;
    let xMax = -Infinity;
    let yMax = -Infinity;
    for (const f of sampledFrames) {
      for (const p of f.pieces) {
        for (let i = 0; i + 1 < p.world.length; i += 2) {
          const x = p.world[i];
          const y = p.world[i + 1];
          if (x < xMin) xMin = x;
          if (x > xMax) xMax = x;
          if (y < yMin) yMin = y;
          if (y > yMax) yMax = y;
        }
      }
    }
    if (!Number.isFinite(xMin) || xMax <= xMin || yMax <= yMin) continue;
    const pad = 4;
    xMin -= pad;
    yMin -= pad;
    xMax += pad;
    yMax += pad;
    const vpW = xMax - xMin;
    const vpH = yMax - yMin;
    const cell = Math.max(0.5, Math.max(vpW, vpH) / 512);
    const cellRounded = round3(cell);
    if (firstCell === 0) firstCell = cellRounded;
    const gw = Math.max(1, Math.ceil(vpW / cell));
    const gh = Math.max(1, Math.ceil(vpH / cell));
    const f0 = sampledFrames[0];
    const slotOrder: string[] = [];
    const setupMasks = new Map<string, Uint8Array>();
    const setupUnion = new Uint8Array(gw * gh);
    for (const p of f0.pieces) {
      let m = setupMasks.get(p.slot);
      if (m === undefined) {
        m = new Uint8Array(gw * gh);
        setupMasks.set(p.slot, m);
        slotOrder.push(p.slot);
      }
      rasterizePieceAlphaMask(cand, p, gw, gh, xMin, yMax, cell, m);
    }
    for (const m of setupMasks.values()) {
      for (let i = 0; i < gw * gh; i++) if (m[i] === 1) setupUnion[i] = 1;
    }
    interface PairSetup {
      pair: string;
      under: string;
      above: string;
      mu: Uint8Array;
      mv: Uint8Array;
      box: [number, number, number, number];
      allowed_cells: number;
      opens: number[];
      worstFrame: number;
      worstTime: number;
      worstCells: number;
    }
    const pairSetups: PairSetup[] = [];
    for (let u = 0; u < slotOrder.length; u++) {
      const under = slotOrder[u];
      const mu = setupMasks.get(under)!;
      for (let v = u + 1; v < slotOrder.length; v++) {
        const above = slotOrder[v];
        const pair = [under, above].sort().join('|');
        if (declaredPairs.has(pair)) continue;
        const mv = setupMasks.get(above)!;
        let hasOverlap = false;
        let bx0 = gw;
        let by0 = gh;
        let bx1 = -1;
        let by1 = -1;
        for (let py = 0; py < gh; py++) {
          const rowOff = py * gw;
          for (let px = 0; px < gw; px++) {
            const idx = rowOff + px;
            if (mu[idx] === 1 && mv[idx] === 1) {
              hasOverlap = true;
              if (px < bx0) bx0 = px;
              if (px > bx1) bx1 = px;
              if (py < by0) by0 = py;
              if (py > by1) by1 = py;
            }
          }
        }
        if (!hasOverlap) continue;
        const box: [number, number, number, number] = [
          round3(xMin + bx0 * cell),
          round3(yMax - (by1 + 1) * cell),
          round3(xMin + (bx1 + 1) * cell),
          round3(yMax - by0 * cell),
        ];
        const allowed_cells = Math.round(Math.max(box[2] - box[0], box[3] - box[1]) / cell);
        pairSetups.push({ pair, under, above, mu, mv, box, allowed_cells, opens: [], worstFrame: -1, worstTime: 0, worstCells: 0 });
      }
    }
    if (pairSetups.length > maxPairs) maxPairs = pairSetups.length;
    if (pairSetups.length === 0) continue;
    const frameUnion = new Uint8Array(gw * gh);
    const pairUnion = new Uint8Array(gw * gh);
    const openedCells = new Int32Array(gw * gh);
    for (let fi = 1; fi < sampledFrames.length; fi++) {
      frameUnion.fill(0);
      const fr = sampledFrames[fi];
      for (const p of fr.pieces) {
        rasterizePieceAlphaMask(cand, p, gw, gh, xMin, yMax, cell, frameUnion);
      }
      const filled = fillHoles({ width: gw, height: gh, data: frameUnion });
      let openedCount = 0;
      for (let idx = 0; idx < gw * gh; idx++) {
        if (frameUnion[idx] === 0 && filled.data[idx] === 1 && setupUnion[idx] === 1) {
          openedCells[openedCount++] = idx;
        }
      }
      if (openedCount === 0) continue;
      let frameSlotMasks: Map<string, Uint8Array> | null = null;
      const slotMaskAtFrame = (slot: string): Uint8Array => {
        if (frameSlotMasks === null) frameSlotMasks = new Map<string, Uint8Array>();
        let m = frameSlotMasks.get(slot);
        if (m !== undefined) return m;
        m = new Uint8Array(gw * gh);
        for (const p of fr.pieces) {
          if (p.slot === slot) rasterizePieceAlphaMask(cand, p, gw, gh, xMin, yMax, cell, m);
        }
        frameSlotMasks.set(slot, m);
        return m;
      };
      for (const ps of pairSetups) {
        if (openedCount <= ps.allowed_cells) continue;
        const mu = ps.mu;
        const mv = ps.mv;
        let preFound = 0;
        for (let k = 0; k < openedCount; k++) {
          const idx = openedCells[k];
          if (mu[idx] === 1 && mv[idx] === 1) preFound++;
        }
        if (preFound <= ps.allowed_cells) continue;
        const fmu = slotMaskAtFrame(ps.under);
        const fmv = slotMaskAtFrame(ps.above);
        for (let i = 0; i < gw * gh; i++) pairUnion[i] = fmu[i] | fmv[i];
        const pairFilled = fillHoles({ width: gw, height: gh, data: pairUnion }).data;
        let found = 0;
        for (let k = 0; k < openedCount; k++) {
          const idx = openedCells[k];
          if (mu[idx] === 1 && mv[idx] === 1 && pairFilled[idx] === 1) found++;
        }
        if (found > ps.allowed_cells) {
          ps.opens.push(fr.index);
          if (found > ps.worstCells) {
            ps.worstCells = found;
            ps.worstFrame = fr.index;
            ps.worstTime = round3(fr.time);
          }
        }
      }
    }
    for (const ps of pairSetups) {
      if (ps.opens.length > 0) {
        openings.push({
          ...checkRow('figure_openings.openings', 'pair', true, [ps.under, ps.above]),
          pair: ps.pair,
          under: ps.under,
          above: ps.above,
          animation: anim,
          frame: ps.worstFrame,
          time: ps.worstTime,
          opens: ps.opens,
          cell: cellRounded,
          found_cells: ps.worstCells,
          allowed_cells: ps.allowed_cells,
          box: ps.box,
        });
      }
    }
  }
  if (maxPairs === 0) {
    return {
      status: 'SKIP',
      reason: 'no undeclared layer pair shares a cell at the setup pose, so there is no pair to read',
      fps,
      cell: firstCell,
      pairs: 0,
      animations: [...animationNames],
      warnings: 0,
      openings: [],
    };
  }
  return {
    status: openings.length > 0 ? 'WARN' : 'CLEAR',
    fps,
    cell: firstCell,
    pairs: maxPairs,
    animations: [...animationNames],
    warnings: openings.length,
    openings,
  };
}

/** Issue #933: one console warning line for an undeclared layer pair opening inside the figure over motion. */
export function figureOpeningWarnText(h: FigureOpeningHit): string {
  const spanW = Math.max(1, Math.round(h.box[2] - h.box[0]));
  const spanH = Math.max(1, Math.round(h.box[3] - h.box[1]));
  return `WARN opening "${h.pair}" above "${h.above}" (under "${h.under}") on ${h.opens.length} frame(s) ${frameRuns(h.opens)}, worst frame ${h.frame} (t = ${h.time}s) in "${h.animation}": found ${h.found_cells} cell(s), <= ${h.allowed_cells} cell(s) allowed in ${spanW}x${spanH} world units at ${h.cell} world units/cell — transparent opening inside the figure over motion on an undeclared layer pair (not a bar)`;
}

/** Issue #933: the console lines for undeclared layer pair openings inside the figure over motion. */
export function figureOpeningLines(reading: FigureOpeningReading): string[] {
  if (reading.status === 'SKIP') return [`figure_openings: SKIP — ${String(reading.reason)}`];
  const head = `figure_openings: ${reading.status} — ${reading.pairs} undeclared setup-overlapping pair(s) in ${reading.animations.length} animation(s) (${reading.animations.join(', ')}) at ${reading.fps} fps (cell ${reading.cell} world units): ${reading.warnings} warning(s), never a bar`;
  return [head, ...reading.openings.map(figureOpeningWarnText)];
}

// ---------------------------------------------------------------------------
// cloth that comes to rest on the idle (issue #501; the line is {@link CLOTH_LINE}'s)
// ---------------------------------------------------------------------------

/**
 * `CLOTH_SETTLES` (issue #501): every physics chain read by its tip on the
 * idle as `check` renders it (physics on, rigc's default environment) — a
 * **warning, never a bar**. The owner's ruling: cloth at rest while the
 * character stands can be intended, so the line names the chain, the time its
 * tip comes to rest and the floor, and moves neither the exit status nor
 * `check: PASS`; the summary counts it apart from the bars.
 *
 * Why it exists: `CHAIN_LAG` reads the idle's keyed chains off `motion.json`
 * and `TIP_OVER_ROOT` the idle's posed parts, and neither reads what a
 * physics constraint does with a chain nothing above it moves. A skirt hung
 * from `hip` under an idle that keys only the breath is pushed by rigc's
 * reset at frame 0 and then comes to rest, and every bar passes.
 *
 * A chain is a physics leaf — a bone carrying a physics constraint (rig.json's
 * `constraints` or motion.json's `physics`) with no such bone under it — and
 * the physics bones above it, as far as the run of them goes. Its tip is the
 * leaf's end (origin plus `length` along its world x axis), or its origin when
 * the leaf has no length. Its speed between two frames is the tip's distance
 * over their time; it **settles** at the first frame from which every speed
 * to the idle's last frame is under {@link CLOTH_SETTLE_FLOOR}, and the line
 * warns when one does — that is, before the loop's length is out.
 */
export const CLOTH_LINE = 'CLOTH_SETTLES';

/**
 * The floor, rig px per second — half the slowest tip a keyed bone drives on
 * the public examples, the repository's floor rule (half the weaker figure).
 * Measured for issue #501 with this port's build of each example (rig-c
 * 2.60.0, `check`'s idle at 12 fps, physics on): over the 31 physics chains an
 * idle key drives — a keyed bone at or above the leaf (`demo` 12,
 * `reference-sample` 1, `scarf` 11, `wind` 7) — the slowest frame-to-frame tip
 * speed is `scarf`'s `skirt_l2`, 0.03388; the ten no key drives (`wind`'s
 * skirt, its eight trees and its swing, and `reference-sample`'s `hip_jiggle`)
 * fall under half of it, from 0 s (`hip_jiggle`, which never moves) to 2.75 s
 * on a 3.333 s idle, and end at 0.0025 rig px/s or less. `reference-demo`
 * declares no physics constraint.
 */
export const CLOTH_SETTLE_FLOOR = 0.01694;

/** The floor as the console and `check.json` state it. */
export const CLOTH_FLOOR_TEXT = `a chain settles at the first frame from which its tip moves slower than ${CLOTH_SETTLE_FLOOR} rig px/s to the idle's last frame — half the slowest tip an idle key drives on the public examples (scarf's skirt_l2, 0.03388 rig px/s)`;

/** The consumer's two levers, as the console and `check.json` state them. */
export const CLOTH_LEVERS_TEXT = "a chain at rest moves again when the world or the body does: an environment at render (rigc render --environment, wind and gravity in time; AUTHORING §3, What moves them, has a worked schedule) or a consumer's animation that moves the bone it hangs from; the drafted idle keys no hip (rig-c/parts#502)";

/** One physics chain as the line reads it. */
export interface ClothRow {
  /** The leaf: the physics bone with no physics bone under it. */
  tip: string;
  /** The topmost physics bone of the run the leaf ends. */
  root: string;
  /** Physics bones from root to tip. */
  links: number;
  /** What was tracked: the leaf's end, or its origin when it has no `length`. */
  point: 'end' | 'origin';
  /** The time of the frame from which the tip stays under the floor; null when it never does. */
  settles_at: number | null;
  /** The fastest and slowest frame-to-frame speeds of the point, rig px/s, four significant figures. */
  max_rig_px_per_s: number;
  min_rig_px_per_s: number;
}

/** The line: `WARN` with a chain that settles, `CLEAR` with none, `SKIP` with no chain or no idle. */
export interface ClothLine {
  status: 'WARN' | 'CLEAR' | 'SKIP';
  reason?: string;
  fps: number;
  frames: number;
  duration: number;
  floor_rig_px_per_s: number;
  floor: string;
  levers: string;
  /** Rows that settle: the WARN lines. */
  warnings: number;
  rows: ClothRow[];
}

/**
 * The physics chains of a rig, leaf by leaf in rig.json's bone order: each
 * bone a physics constraint names with no such bone under it, and how far up
 * the run of physics bones above it goes.
 */
export function clothChains(rig: Record<string, unknown>, physics: readonly LoopPhysics[]): Array<{ tip: string; root: string; links: number; length: number }> {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const length = new Map(bones.map((b) => [String(b.name), typeof b.length === 'number' && Number.isFinite(b.length) ? b.length : 0]));
  const held = new Set(physics.map((p) => p.bone));
  const above = (b: string, a: string): boolean => {
    const seen = new Set<string>();
    for (let p = parent.get(b) ?? null; p !== null && !seen.has(p); p = parent.get(p) ?? null) {
      if (p === a) return true;
      seen.add(p);
    }
    return false;
  };
  const out: Array<{ tip: string; root: string; links: number; length: number }> = [];
  for (const b of bones.map((x) => String(x.name))) {
    if (!held.has(b) || [...held].some((o) => o !== b && above(o, b))) continue;
    let root = b;
    let links = 1;
    for (let p = parent.get(b) ?? null; p !== null && held.has(p); p = parent.get(p) ?? null) {
      root = p;
      links++;
    }
    out.push({ tip: b, root, links, length: length.get(b) ?? 0 });
  }
  return out;
}

/** One chain's row off its leaf's bone track: the point, the speeds, and when it settles under the floor. */
export function clothRow(chain: { tip: string; root: string; links: number; length: number }, track: BoneTrack, floor: number = CLOTH_SETTLE_FLOOR): ClothRow {
  const L = chain.length;
  const pts = track.frames.map((w) => [w.worldX + L * w.a, w.worldY + L * w.c]);
  const speeds: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const dt = track.times[i] - track.times[i - 1];
    speeds.push(dt > 0 ? edgeLength(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) / dt : Infinity);
  }
  let s = speeds.length;
  while (s > 0 && speeds[s - 1] < floor) s--;
  return {
    ...checkRow('CLOTH_SETTLES.rows', 'rig', speeds.length > 0 && s < speeds.length, []),
    tip: chain.tip,
    root: chain.root,
    links: chain.links,
    point: L > 0 ? 'end' : 'origin',
    settles_at: speeds.length > 0 && s < speeds.length ? round3(track.times[s]) : null,
    max_rig_px_per_s: speeds.length === 0 ? 0 : sig4(Math.max(...speeds)),
    min_rig_px_per_s: speeds.length === 0 ? 0 : sig4(Math.min(...speeds)),
  };
}

/** The line from its rows: WARN when a chain settles, CLEAR when none does, SKIP with the reason when nothing was read. */
export function clothLine(rows: ClothRow[], fps: number, frames: number, duration: number, reason?: string): ClothLine {
  const warnings = rows.filter((r) => r.settles_at !== null).length;
  return {
    status: reason !== undefined ? 'SKIP' : warnings > 0 ? 'WARN' : 'CLEAR',
    ...(reason === undefined ? {} : { reason }),
    fps,
    frames,
    duration: round3(duration),
    floor_rig_px_per_s: CLOTH_SETTLE_FLOOR,
    floor: CLOTH_FLOOR_TEXT,
    levers: CLOTH_LEVERS_TEXT,
    warnings,
    rows,
  };
}

/** One warning as the console prints it. */
export function clothWarnText(r: ClothRow, duration: number): string {
  const chain = r.links === 1 ? `"${r.tip}"` : `"${r.root}" .. "${r.tip}"`;
  return `WARN chain ${chain} (${r.links} physics link(s)) settles at ${r.settles_at ?? ''} s of the ${round3(duration)} s idle — its tip's ${r.point} under ${CLOTH_SETTLE_FLOOR} rig px/s from there to the last frame (fastest on the idle ${r.max_rig_px_per_s} rig px/s)`;
}

/**
 * One `CHECK_RIGC_GREEN` per line that says why `rigc <what>` was not green:
 * its FAIL and compile-error lines, or, when there are none, {@link causeLines}.
 * A run that printed nothing is still one problem, never none.
 */
export function rigcFailed(what: string, call: RigcCall, lines: readonly string[]): Problem[] {
  const named = lines.filter((l) => l.includes('FAIL') || l.includes('compile error'));
  const quoted = (named.length > 0 ? named.map((l) => l.trim()) : causeLines(call.out)).map(coreCompileGuideLine);
  const object = `\`rigc ${what}\``;
  const ran = rigcRanClause(call);
  if (quoted.length === 0) return [{ code: 'CHECK_RIGC_GREEN', object, detail: `exit ${call.status}, and it printed nothing${ran}` }];
  return quoted.map((l) => ({ code: 'CHECK_RIGC_GREEN', object, detail: `exit ${call.status}: ${l}${ran}` }));
}

// ---------------------------------------------------------------------------
// the world the readings are taken in (issue #538)
// ---------------------------------------------------------------------------

/** The refusal of a schedule `check --environment` names: rigc's reader's sentence, or rigc render's, verbatim. */
export const ENVIRONMENT_RULE = 'CHECK_ENVIRONMENT';

/** What `check.json` records of the schedule under `--environment`: provenance, not a bar. */
export interface CheckEnvironment {
  /** The path as the command line gave it — never resolved, so the record holds no directory the caller did not type. */
  path: string;
  /** The sha256 of the file's bytes as read, the bytes rigc's reader read. */
  sha256: string;
  /** How many steps rigc's reader read off it. */
  steps: number;
}

function environmentRefused(given: string, sentence: string): PartsError {
  return new PartsError([{ code: ENVIRONMENT_RULE, object: given, detail: sentence }]);
}

/**
 * `--environment <file>` read once, before anything is built (issue #538): the file's bytes hashed and handed to
 * rig-c's own reader, `readEnvironmentSchedule` (`@rig-c/core/environment`), which refuses every malformed schedule
 * — a `spec` other than {@link ENVIRONMENT_SPEC}, a key it does not read, no step, a `t` that is not finite, at or
 * above 0 and after the step before, a `wind` or `gravity` that is not a pair of finite numbers, a step that changes
 * nothing — by entry, field, the value found and the value required. Nothing here reads the schedule's meaning: its
 * sentence is carried as {@link ENVIRONMENT_RULE}'s detail, verbatim, and a path with no file at it is worded as
 * `rigc render --environment` words it. What a well-formed schedule cannot do to this rig — move a rig with no
 * physics constraint, change a half no constraint answers, fall after the last frame drawn — is rigc render's to
 * refuse, and {@link runCheck} carries that sentence the same way.
 */
export function readCheckEnvironment(given: string): CheckEnvironment {
  const path = resolve(given);
  if (!existsSync(path) || !statSync(path).isFile()) throw environmentRefused(given, `--environment ${given}: nothing at ${path} — it takes a schedule file { "spec": "${ENVIRONMENT_SPEC}", "steps": [...] }`);
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (err) {
    throw environmentRefused(given, `--environment ${given}: not readable — ${(err as Error).message}`);
  }
  try {
    const steps = readEnvironmentSchedule(bytes.toString('utf8'), given);
    return { path: given, sha256: createHash('sha256').update(bytes).digest('hex'), steps: steps.length };
  } catch (err) {
    if (err instanceof EnvironmentError) throw environmentRefused(given, err.message);
    throw err;
  }
}

/** The line `check` prints under `--environment`, beside rigc's identity: which schedule, by path and digest, and which renders it poses. */
export function environmentLine(env: CheckEnvironment): string {
  return `environment: ${env.path}, ${ENVIRONMENT_SPEC}, ${env.steps} step(s), sha256 ${env.sha256.slice(0, 16)} — every render a bar or a warning reads with the physics on is posed under it; the physics-off, setup-pose and loop renders are not`;
}

// ---------------------------------------------------------------------------
// the steady-wind seam band (issue #590)
// ---------------------------------------------------------------------------

/** The spec id of a `--wind-band` file (issue #590). */
export const WIND_BAND_SPEC = 'rig-parts-wind-band/1';
/** The refusal rule of `--wind-band` (issue #590). */
export const WIND_BAND_RULE = 'CHECK_WIND_BAND';
/** The reported line `--wind-band` writes to `check.json` and the console (issue #590). */
export const WIND_BAND_LINE = 'WIND_BAND';
/** Maximum number of steps `(max - min) / step` a `--wind-band` sweep may take. */
export const WIND_BAND_MAX_STEPS = 64;

const WIND_BAND_KEYS = ['spec', 'min', 'max', 'step', 'fps', 'max_gap', 'max_ghost', 'pairs'] as const;
const WIND_BAND_SCRATCH = '_wind_band';

/** Parsed `--wind-band <spec.json>` specification (issue #590). Every field is required; nothing falls back. */
export interface WindBandSpec {
  path: string;
  sha256: string;
  min: number;
  max: number;
  step: number;
  steps: number[];
  fps: number;
  max_gap: number;
  max_ghost: number;
  pairs: Array<{ pair: string; a: string; b: string }>;
}

/** First step where a seam pair exceeds `max_gap` or `max_ghost` below or above its holding band. */
export interface WindBandBreak {
  x: number;
  kind: 'gap' | 'ghost';
  px: number;
  bar: number;
  animation: string;
  frame: number;
}

/** Per-step steady-wind seam reading for one pair across all animations. */
export interface WindBandStepReading {
  x: number;
  holds: boolean;
  gap_max_px: number;
  ghost_max_px: number;
}

/** One declared seam pair's steady-wind band and worst readings across the swept range. */
export interface WindBandPairRow {
  pair: string;
  a: string;
  b: string;
  holds_all: boolean;
  holds_from: number | null;
  holds_to: number | null;
  first_break_below: WindBandBreak | null;
  first_break_above: WindBandBreak | null;
  worst_gap: { x: number; px: number; animation: string; frame: number | null };
  worst_ghost: { x: number; px: number; animation: string; frame: number | null };
  steps: WindBandStepReading[];
}

/** `check.json`'s `WIND_BAND` block (issue #590): REPORTED, never a bar. */
export interface WindBandLine {
  status: 'REPORTED';
  spec: typeof WIND_BAND_SPEC;
  path: string;
  sha256: string;
  steady_wind_only: true;
  gravity: [0, 1];
  min: number;
  max: number;
  step: number;
  steps: number[];
  fps: number;
  animations: string[];
  max_gap: number;
  max_ghost: number;
  holds_from: number | null;
  holds_to: number | null;
  pairs_holding_all: number;
  pairs: WindBandPairRow[];
}

/** Planted mutants for negative controls on `WIND_BAND`. */
export interface WindBandPlant {
  /** Mutant: ignore gap/ghost bar violations so every step is reported as holding. */
  ignoreBreaks?: boolean;
  /** Mutant: suppress per-pair breaking console lines. */
  silentPairs?: boolean;
}

/**
 * Read and validate `--wind-band <spec.json>` before anything is built (issue #590).
 * Every field (`spec`, `min`, `max`, `step`, `fps`, `max_gap`, `max_ghost`, `pairs`) is
 * required; nothing falls back to `SEAM_OVER_MOTION`'s pairs, floor or fps.
 */
export function readWindBand(given: string): WindBandSpec {
  const path = resolve(given);
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new PartsError([
      {
        code: WIND_BAND_RULE,
        object: given,
        detail: `--wind-band ${given}: nothing at ${path} — it takes a wind-band spec { "spec": "${WIND_BAND_SPEC}", ${WIND_BAND_KEYS.slice(1).map((k) => `"${k}"`).join(', ')} }`,
      },
    ]);
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (err) {
    throw new PartsError([{ code: WIND_BAND_RULE, object: given, detail: `--wind-band ${given}: not readable — ${(err as Error).message}` }]);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString('utf8'));
  } catch (err) {
    throw new PartsError([{ code: WIND_BAND_RULE, object: given, detail: `does not parse as JSON — ${(err as Error).message}; a ${WIND_BAND_SPEC} object is required` }]);
  }
  if (!isRecord(raw)) {
    throw new PartsError([{ code: WIND_BAND_RULE, object: given, detail: `is ${Array.isArray(raw) ? 'an array' : typeof raw}; a ${WIND_BAND_SPEC} JSON object is required` }]);
  }
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => {
    problems.push({ code: WIND_BAND_RULE, object, detail });
  };
  for (const k of Object.keys(raw)) {
    if (!(WIND_BAND_KEYS as readonly string[]).includes(k)) {
      bad(`${given} "${k}"`, `unknown key; ${WIND_BAND_SPEC} takes ${WIND_BAND_KEYS.join(', ')}`);
    }
  }
  for (const k of WIND_BAND_KEYS) {
    if (!Object.hasOwn(raw, k)) {
      bad(`${given} "${k}"`, `is missing; ${WIND_BAND_SPEC} requires every field (${WIND_BAND_KEYS.join(', ')}) and guesses none`);
    }
  }
  if (Object.hasOwn(raw, 'spec') && raw.spec !== WIND_BAND_SPEC) {
    bad(`${given} "spec"`, `is ${JSON.stringify(raw.spec)}; "${WIND_BAND_SPEC}" is required`);
  }
  const finite = (k: 'min' | 'max' | 'step'): number | null => {
    if (!Object.hasOwn(raw, k)) return null;
    const v = raw[k];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      bad(`${given} "${k}"`, `is ${JSON.stringify(v)}; a finite number is required`);
      return null;
    }
    return v;
  };
  const min = finite('min');
  const max = finite('max');
  const step = finite('step');
  const steps: number[] = [];
  if (min !== null && max !== null && min >= max) {
    bad(`${given} "min".."max"`, `min is ${min} and max is ${max}; min < max is required`);
  }
  if (step !== null && step <= 0) {
    bad(`${given} "step"`, `is ${step}; a positive number (> 0) is required`);
  }
  if (min !== null && max !== null && step !== null && min < max && step > 0) {
    const rawCount = (max - min) / step;
    const count = Math.round(rawCount);
    if (!Number.isFinite(rawCount) || Math.abs(rawCount - count) > 1e-6) {
      bad(`${given} "step"`, `(max - min) / step is ${rawCount}; an integer number of steps (within 1e-6) is required so the sweep lands on max ${max}`);
    } else if (count < 1 || count > WIND_BAND_MAX_STEPS) {
      bad(`${given} "step"`, `sweeps ${count} step(s) (${count + 1} wind points); between 1 and ${WIND_BAND_MAX_STEPS} steps is required`);
    } else {
      for (let k = 0; k <= count; k++) steps.push(k === count ? round6(max) : round6(min + k * step));
    }
  }
  if (Object.hasOwn(raw, 'fps')) {
    if (typeof raw.fps !== 'number' || !Number.isInteger(raw.fps) || raw.fps < 1) {
      bad(`${given} "fps"`, `is ${JSON.stringify(raw.fps)}; a positive integer (>= 1) is required`);
    }
  }
  for (const k of ['max_gap', 'max_ghost'] as const) {
    if (!Object.hasOwn(raw, k)) continue;
    const v = raw[k];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
      bad(`${given} "${k}"`, `is ${JSON.stringify(v)}; a non-negative integer (>= 0) is required`);
    }
  }
  const pairs: Array<{ pair: string; a: string; b: string }> = [];
  if (Object.hasOwn(raw, 'pairs')) {
    if (!Array.isArray(raw.pairs) || raw.pairs.length === 0) {
      bad(`${given} "pairs"`, `is ${JSON.stringify(raw.pairs)}; a non-empty array of "<a>|<b>" or "<a>:<b>" slot pairs is required`);
    } else {
      const seen = new Set<string>();
      raw.pairs.forEach((entry, i) => {
        const at = `${given} pairs[${i}]`;
        if (typeof entry !== 'string') {
          bad(at, `is ${JSON.stringify(entry)}; a string "<a>|<b>" or "<a>:<b>" naming two distinct slots is required`);
          return;
        }
        const m = /^([^|:]+)[|:]([^|:]+)$/.exec(entry);
        const a = m?.[1]?.trim() ?? '';
        const b = m?.[2]?.trim() ?? '';
        if (m === null || a === '' || b === '' || a !== m[1] || b !== m[2] || a === b) {
          bad(at, `is ${JSON.stringify(entry)}; "<a>|<b>" or "<a>:<b>" naming two distinct non-empty slots is required`);
          return;
        }
        const canon = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (seen.has(canon)) {
          bad(at, `names "${a}|${b}", which duplicates an earlier pair in pairs`);
          return;
        }
        seen.add(canon);
        pairs.push({ pair: `${a}|${b}`, a, b });
      });
    }
  }
  refuseIfAny(problems);
  return {
    path: given,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    min: min as number,
    max: max as number,
    step: step as number,
    steps,
    fps: raw.fps as number,
    max_gap: raw.max_gap as number,
    max_ghost: raw.max_ghost as number,
    pairs,
  };
}

function rigAnswersWind(rig: Record<string, unknown>, motion: Record<string, unknown>): boolean {
  const constraints = Array.isArray(rig.constraints) ? rig.constraints.filter(isRecord) : [];
  for (const c of constraints) {
    if (c.type === 'physics' && typeof c.wind === 'number' && c.wind !== 0) return true;
  }
  if (isRecord(motion.physics)) {
    for (const e of Object.values(motion.physics)) {
      if (isRecord(e) && typeof e.wind === 'number' && e.wind !== 0) return true;
    }
  }
  if (isRecord(motion.animations)) {
    for (const a of Object.values(motion.animations)) {
      const tracks = isRecord(a) && Array.isArray(a.tracks) ? a.tracks.filter(isRecord) : [];
      for (const t of tracks) {
        if ('physics' in t && t.property === 'wind' && Array.isArray(t.keys) && t.keys.length > 0) return true;
      }
    }
  }
  return false;
}

/**
 * Resolve every slot in `wb.pairs` against `rig.json`, check that `motion.json` holds at least one animation,
 * and check that the rig declares a wind-responsive physics constraint before `rigc build` runs (issue #590).
 */
export function resolveWindBand(wb: WindBandSpec, inp: Pick<CheckInputs, 'rig' | 'rigPath' | 'motion' | 'motionPath'>): void {
  const problems: Problem[] = [];
  const slotList = (Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((s) => String(s.name));
  const slotSet = new Set(slotList);
  for (const p of wb.pairs) {
    const missing = [p.a, p.b].filter((n) => !slotSet.has(n));
    if (missing.length > 0) {
      problems.push({
        code: WIND_BAND_RULE,
        object: `${wb.path} pair "${p.pair}"`,
        detail: `names ${missing.map((n) => `slot "${n}"`).join(' and ')}, which ${inp.rigPath} does not have (slots: ${slotList.join(', ')})`,
      });
    }
  }
  if (!(isRecord(inp.motion.animations) && Object.keys(inp.motion.animations).length > 0)) {
    problems.push({
      code: WIND_BAND_RULE,
      object: wb.path,
      detail: `${inp.motionPath} holds no animation, so check renders no frame a wind-band sweep could pose`,
    });
  }
  if (withoutPhysics(inp.rig, inp.motion) === null) {
    problems.push({
      code: WIND_BAND_RULE,
      object: wb.path,
      detail: `${inp.rigPath} declares no physics constraint, so no wind moves anything in it`,
    });
  } else if (!rigAnswersWind(inp.rig, inp.motion)) {
    problems.push({
      code: WIND_BAND_RULE,
      object: wb.path,
      detail: `no physics constraint in ${inp.rigPath} or ${inp.motionPath} answers wind (every constraint has wind 0), so a wind sweep moves nothing in it`,
    });
  }
  refuseIfAny(problems);
}

function holdingSpan(holdsAt: readonly boolean[], steps: readonly number[]): { start: number; end: number } | null {
  const runs: Array<{ start: number; end: number }> = [];
  let i = 0;
  while (i < holdsAt.length) {
    if (!holdsAt[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < holdsAt.length && holdsAt[j + 1]) j++;
    runs.push({ start: i, end: j });
    i = j + 1;
  }
  if (runs.length === 0) return null;
  const distToDefault = (r: { start: number; end: number }): number => {
    const lo = steps[r.start];
    const hi = steps[r.end];
    return 1 >= lo && 1 <= hi ? 0 : Math.min(Math.abs(1 - lo), Math.abs(1 - hi));
  };
  return [...runs].sort((a, b) => distToDefault(a) - distToDefault(b) || (b.end - b.start) - (a.end - a.start) || a.start - b.start)[0];
}

/**
 * Sweep steady wind `wind: [x, 0], gravity: [0, 1]` at `t = 0` across `wb.steps` through `rigc render --seam`
 * (`--max 16`) and compute the holding band of each pair and of the rig overall (issue #590).
 */
export function measureWindBand(
  wb: WindBandSpec,
  buildDir: string,
  scratchDir: string,
  animationNames: readonly string[],
  rigc: RigcRunner,
  plant: WindBandPlant = {},
): WindBandLine {
  rmSync(scratchDir, { recursive: true, force: true });
  mkdirSync(scratchDir, { recursive: true });
  const list = wb.pairs.map((p) => `${p.a}:${p.b}`).join(',');
  const seamPairs: MotionSeamPair[] = wb.pairs.map((p) => ({ ...p, declared: [wb.path] }));
  const stepRows: MotionSeamWorldRow[][] = [];
  for (let idx = 0; idx < wb.steps.length; idx++) {
    const x = wb.steps[idx];
    const schedulePath = join(scratchDir, `step_${idx}.json`);
    const renderDir = join(scratchDir, `render_${idx}`);
    writeFileSync(schedulePath, JSON.stringify({ spec: ENVIRONMENT_SPEC, steps: [{ t: 0, wind: [x, 0], gravity: [0, 1] }] }));
    const rendered = rigc(['render', '--candidate', buildDir, '--seam', list, '--fps', String(wb.fps), '--max', String(FOLD_RENDER_MAX), '--environment', schedulePath, '--out', renderDir]);
    if (rendered.status !== 0) {
      refuseIfAny(rigcFailed(`render --seam (wind-band x = ${x})`, rendered, rendered.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
    }
    const rows = readMotionSeamWorldRows(renderDir, animationNames, wb.fps, seamPairs);
    rmSync(renderDir, { recursive: true, force: true });
    if (idx === 0) {
      const unbandedProblems: Problem[] = [];
      for (const p of wb.pairs) {
        if (!rows.some((r) => r.pair === p.pair && r.status === 'read' && r.banded > 0)) {
          unbandedProblems.push({
            code: WIND_BAND_RULE,
            object: `${wb.path} pair "${p.pair}"`,
            detail: `rigc read no seam band on any frame of ${animationNames.join(', ')}; the two slots share no setup-pose alpha overlap band to measure`,
          });
        }
      }
      refuseIfAny(unbandedProblems);
    }
    stepRows.push(rows);
  }

  const pairRows: WindBandPairRow[] = wb.pairs.map((p) => {
    const perStep = wb.steps.map((x, idx) => {
      const rows = stepRows[idx].filter((r) => r.pair === p.pair);
      let gapPx = 0;
      let gapAnim = animationNames[0] ?? 'idle';
      let gapFrame: number | null = null;
      let ghostPx = 0;
      let ghostAnim = animationNames[0] ?? 'idle';
      let ghostFrame: number | null = null;
      for (const r of rows) {
        if (r.gap.max_px > gapPx || (r.gap.max_px === gapPx && gapFrame === null && r.gap.worst !== null)) {
          gapPx = r.gap.max_px;
          gapAnim = r.animation;
          gapFrame = r.gap.worst?.index ?? null;
        }
        if (r.ghost.max_px > ghostPx || (r.ghost.max_px === ghostPx && ghostFrame === null && r.ghost.worst !== null)) {
          ghostPx = r.ghost.max_px;
          ghostAnim = r.animation;
          ghostFrame = r.ghost.worst?.index ?? null;
        }
      }
      const holds = plant.ignoreBreaks === true ? true : gapPx <= wb.max_gap && ghostPx <= wb.max_ghost;
      return { x, holds, gapPx, gapAnim, gapFrame, ghostPx, ghostAnim, ghostFrame };
    });

    const breakAt = (idx: number): WindBandBreak => {
      const s = perStep[idx];
      const gapOver = s.gapPx - wb.max_gap;
      const ghostOver = s.ghostPx - wb.max_ghost;
      const kind: 'gap' | 'ghost' = s.gapPx > wb.max_gap && (s.ghostPx <= wb.max_ghost || gapOver >= ghostOver) ? 'gap' : 'ghost';
      return {
        x: s.x,
        kind,
        px: kind === 'gap' ? s.gapPx : s.ghostPx,
        bar: kind === 'gap' ? wb.max_gap : wb.max_ghost,
        animation: kind === 'gap' ? s.gapAnim : s.ghostAnim,
        frame: (kind === 'gap' ? s.gapFrame : s.ghostFrame) ?? 0,
      };
    };

    const span = holdingSpan(perStep.map((s) => s.holds), wb.steps);
    const holdsAll = perStep.every((s) => s.holds);
    const worstGap = perStep.reduce((best, s) => (s.gapPx > best.gapPx ? s : best), perStep[0]);
    const worstGhost = perStep.reduce((best, s) => (s.ghostPx > best.ghostPx ? s : best), perStep[0]);

    return {
      ...checkRow('WIND_BAND.pairs', 'pair', !holdsAll, [p.a, p.b]),
      pair: p.pair,
      a: p.a,
      b: p.b,
      holds_all: holdsAll,
      holds_from: span === null ? null : wb.steps[span.start],
      holds_to: span === null ? null : wb.steps[span.end],
      first_break_below: span !== null && span.start > 0 ? breakAt(span.start - 1) : null,
      first_break_above: span === null ? breakAt(0) : span.end < wb.steps.length - 1 ? breakAt(span.end + 1) : null,
      worst_gap: { x: worstGap.x, px: worstGap.gapPx, animation: worstGap.gapAnim, frame: worstGap.gapFrame },
      worst_ghost: { x: worstGhost.x, px: worstGhost.ghostPx, animation: worstGhost.ghostAnim, frame: worstGhost.ghostFrame },
      steps: perStep.map((s) => ({ ...checkRow('WIND_BAND.pairs[].steps', 'pair', !s.holds, [p.a, p.b]), x: s.x, holds: s.holds, gap_max_px: s.gapPx, ghost_max_px: s.ghostPx })),
    };
  });

  const allHoldAt = wb.steps.map((_, idx) => pairRows.every((p) => p.steps[idx].holds));
  const overallSpan = holdingSpan(allHoldAt, wb.steps);

  return {
    status: 'REPORTED',
    spec: WIND_BAND_SPEC,
    path: wb.path,
    sha256: wb.sha256,
    steady_wind_only: true,
    gravity: [0, 1],
    min: wb.min,
    max: wb.max,
    step: wb.step,
    steps: wb.steps,
    fps: wb.fps,
    animations: [...animationNames],
    max_gap: wb.max_gap,
    max_ghost: wb.max_ghost,
    holds_from: overallSpan === null ? null : wb.steps[overallSpan.start],
    holds_to: overallSpan === null ? null : wb.steps[overallSpan.end],
    pairs_holding_all: pairRows.filter((p) => p.holds_all).length,
    pairs: pairRows,
  };
}

/**
 * Console lines for `WIND_BAND` (issue #590): one summary line with the steady-wind band and the count of pairs that
 * hold throughout, plus one `WIND_BAND:` line per pair that breaks inside the swept range.
 */
export function windBandLines(line: WindBandLine, plant: WindBandPlant = {}): string[] {
  const bandText =
    line.holds_from === null || line.holds_to === null
      ? `none of [${line.min}, ${line.max}]`
      : `[${line.holds_from}, ${line.holds_to}] of [${line.min}, ${line.max}]`;
  const summary =
    `${WIND_BAND_LINE}: ${line.status} — steady wind [x, 0], gravity [0, 1] at t = 0 over [${line.min}, ${line.max}] step ${line.step} (${line.steps.length} step(s) at ${line.fps} fps across ${line.animations.join(', ')}; bars gap <= ${line.max_gap}, ghost <= ${line.max_ghost}; steady wind only, does not measure gusts): ` +
    `band ${bandText}; ${line.pairs_holding_all}/${line.pairs.length} pair(s) hold throughout`;
  if (plant.silentPairs === true) return [summary];
  const breaking = line.pairs
    .filter((p) => !p.holds_all)
    .map((p) => {
      const pairBand = p.holds_from === null || p.holds_to === null ? 'holds nowhere' : `holds [${p.holds_from}, ${p.holds_to}]`;
      const fmtBreak = (dir: 'below' | 'above', b: WindBandBreak | null): string | null =>
        b === null ? null : `first break ${dir} at x = ${b.x} (${b.kind} ${b.px} > ${b.bar} in "${b.animation}" frame ${b.frame})`;
      const breaks = [fmtBreak('below', p.first_break_below), fmtBreak('above', p.first_break_above)].filter((s): s is string => s !== null).join('; ');
      return `${WIND_BAND_LINE}: pair "${p.pair}" — ${pairBand}; ${breaks}; worst gap ${p.worst_gap.px} at x = ${p.worst_gap.x}, worst ghost ${p.worst_ghost.px} at x = ${p.worst_ghost.x}`;
    });
  return [summary, ...breaking];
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

/** The {@link InputFileRecord} of `bytes`, recorded as `recorded`: the one place a record's digest is taken. */
export function inputFileRecord(bytes: Uint8Array, recorded: string): InputFileRecord {
  return { path: recorded, sha256: createHash('sha256').update(bytes).digest('hex') };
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

function boxText(h: { x: number; y: number; w: number; h: number }): string {
  return `${h.x},${h.y} ${h.w}x${h.h}`;
}

/** The throwaway animation that holds the blink tracks at their closed value, rendered beside the setup-pose still. */
export const BLINK_ANIMATION = 'blink_shut';

function skip(reason: string): Extract<JudgementLine, { status: 'SKIP' }> {
  return { status: 'SKIP', reason };
}

type ReadingSkip<Id extends keyof CheckBarSkipReasons> = (reason: string, code: NonNullable<CheckBarSkipReasons[Id]>) => ReturnType<typeof skip>;

function tagWords(tags: readonly BaseTag[]): string {
  return tags.map((t) => `"${t}"`).join(' or ');
}

function quoteParts(ps: readonly PartRecord[]): string {
  return ps.map((p) => `"${p.name}"`).join(', ');
}

type Isolate = (label: string, ps: readonly PartRecord[]) => FrameSet;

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

function breathForwardedBlock(declared: readonly string[], forwardedNotPlanted?: Readonly<Record<string, string>>): Record<string, unknown> {
  const entries = declared
    .filter((n) => forwardedNotPlanted?.[n] !== undefined)
    .map((n) => [n, forwardedNotPlanted![n]] as const);
  return entries.length === 0 ? {} : { forwarded_from_build: { not_planted: Object.fromEntries(entries) } };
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

/** The throwaway animation BREATH_VISIBLE adds beside the idle (issue #411): the idle with its breath tracks held at rest; a trailing `_` is added while the rig already has an animation of the name. */
export const BREATH_ANIMATION = 'idle_without_breath';
/** Where BREATH_VISIBLE's copy is built and rendered, under the stage's scratch; removed before the stage returns. */
const BREATH_SCRATCH = 'breath';

/** The idle track properties that make up the breath on a breath bone (issue #411): it moves and it swells; the drafted breath is `chest` `translatey` and `scalex` (src/propose.ts). */
const BREATH_TRACK_PROPS: readonly string[] = ['translate', 'translatex', 'translatey', 'scale', 'scalex', 'scaley'];

/**
 * The breath's tracks (issue #411), in the idle's order: the breath bones are
 * every bone an idle track translates ({@link BREATH_PROPS}, issue #262), and
 * their breath tracks every idle track that translates or scales one of them
 * ({@link BREATH_TRACK_PROPS}). A track that turns a breath bone, a group's
 * track and every track on another bone are not the breath. Empty when no
 * idle track translates a bone.
 */
export function breathTracks(motion: Record<string, unknown>): Array<{ bone: string; property: string }> {
  const anims = isRecord(motion.animations) ? motion.animations : {};
  const idle = isRecord(anims.idle) ? anims.idle : {};
  const tracks = (Array.isArray(idle.tracks) ? idle.tracks : []).filter(isRecord).filter((t) => typeof t.bone === 'string' && typeof t.property === 'string');
  const bones = new Set(tracks.filter((t) => BREATH_PROPS.includes(String(t.property))).map((t) => String(t.bone)));
  return tracks.filter((t) => bones.has(String(t.bone)) && BREATH_TRACK_PROPS.includes(String(t.property))).map((t) => ({ bone: String(t.bone), property: String(t.property) }));
}

/**
 * A breath track held at rest (issue #411): the setup pose's value — 0 for a translate, 1 for a scale, one per axis
 * the track's first key gives — at its first and last key times, no curve. That is the track removed, as the bone
 * stands without it, while the idle stays keyed to its end: a dropped track could leave the idle's last key before
 * its duration, which rigc refuses. (Held at its first key instead, the bone would stand offset from frame 0 on and
 * the physics under it would answer that start, which is not the idle without its breath.)
 */
function heldTrack(t: Record<string, unknown>): Record<string, unknown> {
  const keys = (Array.isArray(t.keys) ? t.keys : []).filter(isRecord);
  if (keys.length === 0) return t;
  const first = keys[0];
  const last = keys[keys.length - 1];
  const rest = String(t.property).startsWith('scale') ? 1 : 0;
  const v = (Array.isArray(first.v) ? first.v : [first.v]).map(() => rest);
  return { ...t, keys: keys.length === 1 ? [{ t: first.t, v }] : [{ t: first.t, v }, { t: last.t, v }] };
}

function isBreathTrack(t: Record<string, unknown>, tracks: ReadonlyArray<{ bone: string; property: string }>): boolean {
  return tracks.some((b) => b.bone === t.bone && b.property === t.property);
}

/** The torso rendered alone twice from one build (issue #411): the idle (`with`) and the idle less its breath tracks (`without`), and those tracks as `bone property`. */
export interface BreathPair {
  with: FrameSet;
  without: FrameSet;
  tracks: string[];
}

/** Renders {@link BreathPair} for the torso parts; null when the idle has no breath track. */
export type BreathPairRender = (ps: readonly PartRecord[]) => BreathPair | null;

/**
 * Why the two renders of a {@link BreathPair} cannot be compared pixel for
 * pixel, or null when they can: one grid (the viewport), one background, the
 * same number of frames, each of one size. Both come from one build, so a
 * difference is rigc's, refused by name (`CHECK_BREATH_VISIBLE`) rather than
 * read.
 */
export function breathPairProblem(pair: BreathPair): Problem | null {
  const a = pair.with;
  const b = pair.without;
  const size = (s: FrameSet): string => [...new Set(s.frames.map((f) => `${f.image.width}x${f.image.height}`))].join(',');
  if (sameViewport(a.viewport, b.viewport) && a.background.join(',') === b.background.join(',') && a.frames.length === b.frames.length && size(a) === size(b) && !size(a).includes(',')) return null;
  return {
    code: 'CHECK_BREATH_VISIBLE',
    object: `the torso's two idle renders (with and without the breath tracks ${pair.tracks.join(', ')})`,
    detail: `are ${a.frames.length} frame(s) of ${size(a)} on ${JSON.stringify(a.viewport)} over ${JSON.stringify(a.background)} and ${b.frames.length} frame(s) of ${size(b)} on ${JSON.stringify(b.viewport)} over ${JSON.stringify(b.background)}; the breath is read pixel for pixel between them, which needs one grid, one background and one frame count`,
  };
}

/** The torso half's reading (issue #411): the breath's heat mean over the box, the whole idle's beside it, and the breath tracks; `none` when the idle has no breath track. */
type TorsoBreath = { box: PixelBox; mean: number; whole: number; tracks: string[] } | { none: string; mean: number } | { skip: true };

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

/** Typed per-row reason recorded alongside `unmeasured` in `TIP_OVER_ROOT.parts[]` (issue #1696). */
export type TipUnmeasuredReason =
  | 'declared_not_swinging'
  | 'limb_segment'
  | 'hybrid_band'
  | 'no_attachment'
  | 'empty_half'
  | 'below_travel_floor';

/** The scene file's exceptions to `TIP_OVER_ROOT` (issues #231, #245), and the file they were read from, which a refusal names. */
export interface TipExceptions {
  path: string;
  not_swinging: readonly string[];
  rises: readonly string[];
  rests: readonly string[];
  forwardedFrom?: {
    not_swinging?: Readonly<Record<string, string>>;
    rises?: Readonly<Record<string, string>>;
    rests?: Readonly<Record<string, string>>;
  };
}

const NO_TIP_EXCEPTIONS: TipExceptions = { path: '', not_swinging: [], rises: [], rests: [] };

/**
 * What `TIP_OVER_ROOT` is measured with, written into its line (issue #118):
 * the idle's posed geometry, not a render of the part. Until #118 the line
 * read rendered pixels — figures in frame px under `root_px`/`tip_px` — so an
 * old and a new check.json are told apart by this key and by the units in
 * the field names. Issue #987: the halves are read in the frame of the bone
 * the part hangs from ({@link hangBone}), the world reading beside them
 * (`world_*`), so the key names the frame too.
 */
export const TIP_INSTRUMENT = 'geometry, carrier frame';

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

/**
 * Each idle frame's posed vertices mapped into the setup place of `bone` (issue #987): world point p on frame i
 * goes to setup(bone) · frame_i(bone)⁻¹ · p, so what the bone's own motion carries is taken out and what moves
 * against it is left. Identity when `bone` is null; null when the geometry does not record the bone on every frame.
 */
export function carrierFrame(geo: IdleGeometry | null, bone: string | null): ((i: number, posed: readonly number[]) => number[]) | null {
  if (bone === null) return (_i, posed) => posed.slice();
  if (geo === null) return null;
  const world = (bs: unknown): BoneWorld | null => {
    const b = Array.isArray(bs) ? bs.filter(isRecord).find((x) => x.name === bone) : undefined;
    if (b === undefined) return null;
    const f = [b.a, b.b, b.c, b.d, b.worldX, b.worldY];
    if (!f.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
    return { a: b.a as number, b: b.b as number, c: b.c as number, d: b.d as number, worldX: b.worldX as number, worldY: b.worldY as number };
  };
  const s = world(geo.setupBones);
  const fs = geo.frameBones.map(world);
  if (s === null || fs.some((f) => f === null || f.a * f.d - f.b * f.c === 0)) return null;
  return (i, posed) => {
    const m = fs[i] as BoneWorld;
    const det = m.a * m.d - m.b * m.c;
    const out = posed.slice();
    for (let j = 0; j + 1 < out.length; j += 2) {
      const dx = posed[j] - m.worldX;
      const dy = posed[j + 1] - m.worldY;
      const lx = (m.d * dx - m.b * dy) / det;
      const ly = (-m.c * dx + m.a * dy) / det;
      out[j] = s.a * lx + s.b * ly + s.worldX;
      out[j + 1] = s.c * lx + s.d * ly + s.worldY;
    }
    return out;
  };
}

/**
 * Root-to-carrier excitation measured from the idle's world transforms, never
 * from keys: inherited and physics motion count too. Origin travel and both
 * affine basis columns use the travel reading's round3 zeroing. A stationary
 * origin alone does not prove a stationary carrier. Null means incomplete or
 * unusable transforms or ancestry, not a static chain. The driver is the
 * nearest measured moving bone to the carrier, not an attribution to a key.
 */
export function carrierExcitation(rig: Record<string, unknown>, geo: IdleGeometry | null, bone: string | null): { chain: string[]; driver: string | null } | null {
  if (bone === null || geo === null || geo.frames.length < 2 || geo.frameBones.length !== geo.frames.length) return null;
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const chain: string[] = [];
  for (let at: string | null = bone; at !== null;) {
    if (chain.includes(at)) return null;
    const matches = bones.filter(b => b.name === at);
    if (matches.length !== 1) return null;
    const parent: unknown = matches[0].parent;
    if (parent !== undefined && typeof parent !== 'string') return null;
    chain.push(at);
    at = typeof parent === 'string' ? parent : null;
  }
  chain.reverse();
  const fields = ['worldX', 'worldY', 'a', 'c', 'b', 'd'] as const;
  const world = (rows: unknown, name: string): BoneWorld | null => {
    const matches = Array.isArray(rows) ? rows.filter(isRecord).filter(b => b.name === name) : [];
    if (matches.length !== 1) return null;
    const b = matches[0];
    if (!fields.every(key => typeof b[key] === 'number' && Number.isFinite(b[key]))) return null;
    const m = b as unknown as BoneWorld;
    const det = m.a * m.d - m.b * m.c;
    return Number.isFinite(det) && det !== 0 ? m : null;
  };
  let driver: string | null = null;
  for (const name of chain) {
    if (world(geo.setupBones, name) === null) return null;
    const frames = geo.frameBones.map(rows => world(rows, name));
    if (frames.some(m => m === null)) return null;
    const span = (key: typeof fields[number]): number => {
      const values = frames.map(m => (m as BoneWorld)[key]);
      return Math.max(...values) - Math.min(...values);
    };
    if ([edgeLength(span('worldX'), span('worldY')), edgeLength(span('a'), span('c')), edgeLength(span('b'), span('d'))].some(travel => round3(travel) !== 0)) driver = name;
  }
  return { chain, driver };
}

type VisibleSwaySubject = Pick<VisibleSwayRequest, 'character' | 'part' | 'slot' | 'attachment'>;
type SwayBands = ReturnType<typeof tipRootBands>;
type SwayAlpha = { data: ArrayLike<number> };
type SwaySkip = 'missing_idle' | 'missing_link' | 'attachment_not_drawn' | 'no_visible_regions';
export type VisibleSwayReading = {
  spec: 'rig-parts-visible-sway/1';
  metric: 'peak_to_peak_tip_minus_root_x';
  unit: 'output_px';
  comparator: 'gte';
  subject: VisibleSwaySubject;
  model_sha256: string;
  clip: 'idle';
  threshold_px: number;
  sampling: {
    start_s: number; end_s: number; fps: number; viewport: Viewport;
    physics: 'on' | 'off'; preroll: number; frames_sha256: string;
  } | null;
  frames_measured: number;
  frames_excluded: number;
} & ({ status: 'PASS' | 'FAIL'; excursion_px: number } | { status: 'SKIP'; reason: SwaySkip });

/** Read source-over visible alpha on Core's fixed output grid. The rigid two-band
 * control moves one opaque mesh by 0, 0.5 and 1 output px. Its relative centroid
 * reads 0.5, 1 and 0.5 px respectively (Core 3.13.0, VS02): sampling alone can
 * move the last reading at subpixel offsets. The integer control is exactly 0.
 */
export function visibleSwayCentroidDelta(alone: SwayAlpha, front: SwayAlpha, bands: SwayBands, viewport: RootCoverageViewport, project: (x: number, y: number) => [number, number]): number | null {
  const centroid = ([left, bottom, right, top]: SwayBands['root']): number | null => {
    const [x0, y0] = project(left, top);
    const [x1, y1] = project(right, bottom);
    let mass = 0, moment = 0;
    // Pixel centres in half-open projected bands. The shared row at the midpoint
    // can vote only once. The +0.5 in each centroid cancels in their difference.
    for (let y = Math.max(0, Math.ceil(y0 - 0.5)); y < Math.min(viewport.height, Math.ceil(y1 - 0.5)); y++) {
      for (let x = Math.max(0, Math.ceil(x0 - 0.5)); x < Math.min(viewport.width, Math.ceil(x1 - 0.5)); x++) {
        const i = 4 * (y * viewport.width + x) + 3;
        const alpha = alone.data[i] * (255 - front.data[i]);
        mass += alpha;
        moment += x * alpha;
      }
    }
    return mass === 0 ? null : moment / mass;
  };
  const tip = centroid(bands.tip);
  const root = centroid(bands.root);
  return tip === null || root === null ? null : tip - root;
}

export function finishVisibleSway(values: readonly (number | null)[], threshold: number, reason: SwaySkip): Pick<VisibleSwayReading, 'frames_measured' | 'frames_excluded'>
  & ({ status: 'PASS' | 'FAIL'; excursion_px: number } | { status: 'SKIP'; reason: SwaySkip }) {
  const samples = values.filter((x): x is number => x !== null);
  const counts = { frames_measured: samples.length, frames_excluded: values.length - samples.length };
  if (samples.length === 0) return { ...counts, status: 'SKIP', reason };
  let min = samples[0], max = min;
  for (const value of samples) {
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const excursion_px = max - min;
  return { ...counts, status: excursion_px >= threshold ? 'PASS' : 'FAIL', excursion_px };
}

function swayRefusal(code: string, object: string, detail: string): never {
  throw new PartsError([{ code, object, detail }]);
}

/** VS02 measured this rigid subpixel excursion on Core 3.13.0, in output pixels. */
const VISIBLE_SWAY_RASTER_RESIDUAL_PX = 0.5;

export function requireVisibleSwayThreshold(threshold: number): void {
  if (threshold <= VISIBLE_SWAY_RASTER_RESIDUAL_PX) {
    swayRefusal('CHECK_VISIBLE_SWAY_THRESHOLD', 'requirements.visible_sway.threshold_px',
      `found ${threshold} output px; required > ${VISIBLE_SWAY_RASTER_RESIDUAL_PX} output px (VS02 rigid raster control)`);
  }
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

export function requireVisibleSwayModel(expected: string, actual: string): void {
  if (expected !== actual) swayRefusal('CHECK_VISIBLE_SWAY_TAKE', 'packed idle', `model SHA-256 is ${actual}; expected ${expected} from the exact check build`);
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
 * The bones a part's attachments are bound to in the default skin (issue #231): a mesh's weights, or its slot's
 * bone for an attachment that carries no weights.
 */
function boundBones(rig: Record<string, unknown>, part: string, attachmentKey?: string): Set<string> {
  const slot = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find((sl) => sl.name === part);
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = skin[part];
  const atts = !isRecord(onSlot) ? [] : attachmentKey !== undefined ? [onSlot[attachmentKey]]
    : isRecord(onSlot[part]) ? [onSlot[part]] : Object.values(onSlot);
  const bound = new Set<string>();
  for (const a of atts) {
    if (isRecord(a) && Array.isArray(a.weights)) for (const v of a.weights) for (const w of Array.isArray(v) ? v : []) if (isRecord(w) && typeof w.bone === 'string') bound.add(w.bone);
    if (!(isRecord(a) && Array.isArray(a.weights)) && slot !== undefined && typeof slot.bone === 'string') bound.add(slot.bone);
  }
  return bound;
}

/** The idle track properties that move a bone without turning it: the breath is one of these (issue #262). */
const BREATH_PROPS: readonly string[] = ['translate', 'translatex', 'translatey'];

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

/** A bone at the setup pose off the idle's geometry: its world origin, and its world x axis (a, c) when the file gives it. */
export interface SetupBone {
  x: number;
  y: number;
  a?: number;
  c?: number;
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

/**
 * The chains that carry a part (issues #231, #245): the bones its attachments
 * are bound to in the default skin ({@link boundBones}); the leaves among them
 * — those with no other of them below — each walked up the bone tree to the
 * first link of a chain `CHAIN_LAG` reads ({@link chainFigures}: two or more
 * rotate-keyed links, each under the one before at one period). Each chain is
 * its links' names from the root, once, in the order the leaves find them.
 */
export function chainsCarrying(rig: Record<string, unknown>, motion: Record<string, unknown>, part: string): { found: string[][]; bound: Set<string> } {
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).filter((b) => typeof b.name === 'string');
  const parent = new Map(bones.map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const bound = boundBones(rig, part);
  const under = (b: string, anc: string): boolean => {
    const seen = new Set<string>();
    for (let x = parent.get(b) ?? null; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
      if (x === anc) return true;
      seen.add(x);
    }
    return false;
  };
  const leaves = [...bound].filter((b) => ![...bound].some((o) => o !== b && under(o, b)));
  const chains = chainFigures(rig, motion).chains.filter((c) => c.length >= 2);
  const chainOf = new Map<string, string[]>();
  for (const c of chains) for (const l of c) chainOf.set(l.bone, c.map((x) => x.bone));
  const found: string[][] = [];
  for (const leaf of leaves) {
    const seen = new Set<string>();
    for (let b: string | null = leaf; b !== null && !seen.has(b); b = parent.get(b) ?? null) {
      seen.add(b);
      const c = chainOf.get(b);
      if (c !== undefined) {
        if (!found.some((f) => f[0] === c[0])) found.push(c);
        break;
      }
    }
  }
  return { found, bound };
}

/**
 * The bone the face is measured in the frame of (issue #33): the bone every
 * `face`-tagged part's slot rides in rig.json — which is the bone the config's
 * `regions.<part>` (or, for a mesh, its first segment) names for it, carried
 * into the rig spec by the rig stage. Never a bone found by its name.
 */
export type HeadBone = { bone: string } | { none: string };

export function headBoneOf(inp: Pick<FullInputs, 'rig' | 'parts'>): HeadBone {
  const face = partsTagged(inp.parts, FACE_TAGS);
  if (face.length === 0) return { none: `no part comes from a See-through ${tagWords(FACE_TAGS)} layer` };
  const slotBone = new Map((Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord).map((sl) => [String(sl.name), typeof sl.bone === 'string' ? sl.bone : null]));
  const bones = [...new Set(face.map((p) => slotBone.get(p.name) ?? null))];
  if (bones.length === 1 && bones[0] !== null) return { bone: bones[0] };
  return { none: `the face parts ride ${face.map((p) => `"${p.name}" on ${JSON.stringify(slotBone.get(p.name) ?? null)}`).join(', ')}; the head frame is one bone's, so they must share a slot bone` };
}

/**
 * One bone's world transform at the setup pose and on every frame of a set,
 * off the geometry {@link readGeometry} read beside those frames. A string
 * (the reason) when the set has no geometry file; a `CHECK_GEOMETRY_FILE`
 * refusal when the file disagrees with the frames it sits beside in what the
 * face half needs and the stretch does not read: the viewport (the transforms
 * would be carried onto another grid), the frame indices, the bone on the
 * setup pose and on every frame with six finite numbers, and each frame's time.
 */
export function boneTrackOf(geo: IdleGeometry | null, path: string, set: FrameSet, bone: string): BoneTrack | string {
  if (geo === null) return `${path} does not exist, so no bone's per-frame transform is known (rigc render writes it with --geometry)`;
  const gv = geo.viewport;
  const vp = set.viewport;
  const keys: Array<keyof Viewport> = ['x', 'y', 'width', 'height', 'scale', 'pixelWidth', 'pixelHeight'];
  const off = keys.filter((k) => gv?.[k] !== vp[k]);
  if (off.length > 0) return geometryProblem(path, `viewport ${off.map((k) => `${k} ${JSON.stringify(gv?.[k])}`).join(', ')}; the frames.json beside it says ${off.map((k) => `${k} ${vp[k]}`).join(', ')} — the transforms would be carried onto another grid`);
  const world = (bones: unknown, at: string): BoneWorld => {
    const b = Array.isArray(bones) ? bones.filter(isRecord).find((x) => x.name === bone) : undefined;
    if (b === undefined) return geometryProblem(path, `${at} has no bone "${bone}"`);
    const f = ['a', 'b', 'c', 'd', 'worldX', 'worldY'] as const;
    const bad = f.filter((k) => typeof b[k] !== 'number' || !Number.isFinite(b[k]));
    if (bad.length > 0) return geometryProblem(path, `${at} bone "${bone}" field(s) ${bad.map((k) => `"${k}" ${JSON.stringify(b[k])}`).join(', ')}; finite numbers are required`);
    return { a: b.a as number, b: b.b as number, c: b.c as number, d: b.d as number, worldX: b.worldX as number, worldY: b.worldY as number };
  };
  if (geo.frames.length !== set.frames.length || geo.frames.some((f, i) => f.index !== set.frames[i].index)) {
    return geometryProblem(path, `holds frame(s) [${geo.frames.map((f) => String(f.index)).join(', ')}]; the set holds [${set.frames.map((f) => f.index).join(', ')}]`);
  }
  const badTime = geo.times.findIndex((t) => typeof t !== 'number' || !Number.isFinite(t));
  if (badTime >= 0) return geometryProblem(path, `frame ${String(geo.frames[badTime].index)} field "time" is ${JSON.stringify(geo.times[badTime])}; a number of seconds is required`);
  return { bone, setup: world(geo.setupBones, 'setup'), frames: geo.frameBones.map((bs, i) => world(bs, `frame ${String(geo.frames[i].index)}`)), times: geo.times as number[] };
}

/** {@link readGeometry} then {@link boneTrackOf}, for a frame set's own `geometry.json`. */
export function readBoneTrack(set: FrameSet, bone: string): BoneTrack | string {
  const path = join(set.dir, GEOMETRY_FILE);
  return boneTrackOf(readGeometry(path, set.written), path, set, bone);
}

/**
 * What `STILL_REGIONS_DARK` is measured with, written into each half (issue
 * #123): the idle's posed geometry, not its frames. Until #123 the face half
 * compared a heat mean in the head's frame with twice the resampler's own and
 * the feet half a screen-space heat mean with a ceiling, both read off the
 * idle's pixels, so an old and a new check.json are told apart by this key.
 */
export const STILL_INSTRUMENT = 'geometry';

/** Four significant figures: a figure that may be a rounding residue near 1e-12 keeps its size rather than reading 0. */
function sig4(x: number): number {
  return x === 0 ? 0 : Number(x.toPrecision(4));
}

/**
 * The slots the idle moves on purpose, by slot rather than by bone: every slot
 * a `deform` or `sequence` entry or a slot-targeted track of the idle names.
 * A still-set candidate rides the head bone alone, so a bone track cannot move
 * it relative to that bone; what can is a key on the slot itself.
 */
function idleDrivenSlots(motion: Record<string, unknown>): Set<string> {
  const anims = isRecord(motion.animations) ? motion.animations : {};
  const groups = isRecord(motion.groups) ? motion.groups : {};
  const idle = isRecord(anims.idle) ? anims.idle : {};
  const named = new Set<string>();
  for (const key of ['deform', 'sequence', 'tracks']) {
    const list = idle[key];
    if (!Array.isArray(list)) continue;
    for (const t of list) {
      if (!isRecord(t)) continue;
      if (typeof t.slot === 'string') named.add(t.slot);
      else if (key === 'tracks' && typeof t.group === 'string' && typeof t.property === 'string' &&
               !isSceneBoneProperty(t.property) && !UNSCALED_PHYSICS_TRACK_PROPERTIES.includes(t.property) &&
               !FORCE_PHYSICS_TRACK_PROPERTIES.includes(t.property) && Array.isArray(groups[t.group])) {
        for (const m of groups[t.group] as unknown[]) if (typeof m === 'string') named.add(m);
      }
    }
  }
  return named;
}

function sliderChannelsForProperty(prop: string): ReadonlyArray<{ prop: string; idx: number; rest: number }> {
  switch (prop) {
    case 'rotate': return [{ prop: 'rotate', idx: 0, rest: 0 }];
    case 'x': return [{ prop: 'translatex', idx: 0, rest: 0 }, { prop: 'translate', idx: 0, rest: 0 }];
    case 'y': return [{ prop: 'translatey', idx: 0, rest: 0 }, { prop: 'translate', idx: 1, rest: 0 }];
    case 'scaleX':
    case 'scalex': return [{ prop: 'scalex', idx: 0, rest: 1 }, { prop: 'scale', idx: 0, rest: 1 }];
    case 'scaleY':
    case 'scaley': return [{ prop: 'scaley', idx: 0, rest: 1 }, { prop: 'scale', idx: 1, rest: 1 }];
    case 'shearX':
    case 'shearx': return [{ prop: 'shearx', idx: 0, rest: 0 }, { prop: 'shear', idx: 0, rest: 0 }];
    case 'shearY':
    case 'sheary': return [{ prop: 'sheary', idx: 0, rest: 0 }, { prop: 'shear', idx: 1, rest: 0 }];
    default: return [];
  }
}

function animKeysBoneChannelAwayFromRest(
  anim: Record<string, unknown>,
  groups: Record<string, unknown>,
  bone: string,
  sliderProp: string,
): boolean {
  const channels = sliderChannelsForProperty(sliderProp);
  if (channels.length === 0 || !Array.isArray(anim.tracks)) return false;
  for (const rawTrack of anim.tracks) {
    if (!isRecord(rawTrack) || typeof rawTrack.property !== 'string' || !Array.isArray(rawTrack.keys)) continue;
    const direct = rawTrack.bone === bone;
    const viaGroup = !direct && typeof rawTrack.group === 'string' && Array.isArray(groups[rawTrack.group]) &&
      (groups[rawTrack.group] as unknown[]).includes(bone);
    if (!direct && !viaGroup) continue;
    for (const ch of channels) {
      if (rawTrack.property !== ch.prop) continue;
      for (const k of rawTrack.keys) {
        if (!isRecord(k)) continue;
        if (direct) {
          if (Array.isArray(k.v) && typeof k.v[ch.idx] === 'number' && k.v[ch.idx] !== ch.rest) return true;
          if (typeof k.v === 'number' && ch.idx === 0 && k.v !== ch.rest) return true;
          if (isRecord(k.derive) && typeof k.derive.degrees === 'number' && k.derive.degrees !== 0) return true;
        } else {
          if (Array.isArray(k.v) && typeof k.v[ch.idx] === 'number' && k.v[ch.idx] !== ch.rest) return true;
          if (isRecord(k.v)) {
            const mv = k.v[bone];
            if (Array.isArray(mv) && typeof mv[ch.idx] === 'number' && mv[ch.idx] !== ch.rest) return true;
            if (typeof mv === 'number' && ch.idx === 0 && mv !== ch.rest) return true;
          }
          if (isRecord(k.derive) && typeof k.derive.degrees === 'number' && k.derive.degrees !== 0) {
            if (typeof k.derive.depth === 'number' || (isRecord(k.derive.depth) && typeof k.derive.depth[bone] === 'number')) return true;
          }
        }
      }
    }
  }
  return false;
}

/**
 * Slots driven on the idle through a slider constraint whose input bone channel
 * the idle keys away from rest (issue #1679), mapped to the dial bone(s) that drive each.
 */
function idleSliderDrivenSlots(rig: Record<string, unknown>, motion: Record<string, unknown>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const anims = isRecord(motion.animations) ? motion.animations : {};
  const groups = isRecord(motion.groups) ? motion.groups : {};
  const idle = isRecord(anims.idle) ? anims.idle : null;
  if (idle === null) return out;
  const sliders = (Array.isArray(rig.constraints) ? rig.constraints : []).filter(isRecord).filter(
    (c) => c.type === 'slider' && typeof c.bone === 'string' && typeof c.animation === 'string' && c.mix !== 0 && c.scale !== 0,
  );
  for (const c of sliders) {
    const dialBone = c.bone as string;
    const animName = c.animation as string;
    const sliderProp = typeof c.property === 'string' ? c.property : 'rotate';
    if (!animKeysBoneChannelAwayFromRest(idle, groups, dialBone, sliderProp)) continue;
    const target = isRecord(anims[animName]) ? anims[animName] : null;
    if (target === null) continue;
    const addSlot = (slot: string): void => {
      const list = out.get(slot);
      if (list === undefined) out.set(slot, [dialBone]);
      else if (!list.includes(dialBone)) list.push(dialBone);
    };
    for (const key of ['deform', 'sequence', 'tracks'] as const) {
      const list = target[key];
      if (!Array.isArray(list)) continue;
      for (const entry of list) {
        if (!isRecord(entry)) continue;
        if (typeof entry.slot === 'string') addSlot(entry.slot);
        else if (key === 'tracks' && typeof entry.group === 'string' && typeof entry.property === 'string' &&
                 !isSceneBoneProperty(entry.property) && !UNSCALED_PHYSICS_TRACK_PROPERTIES.includes(entry.property) &&
                 !FORCE_PHYSICS_TRACK_PROPERTIES.includes(entry.property) && Array.isArray(groups[entry.group])) {
          for (const m of groups[entry.group] as unknown[]) if (typeof m === 'string') addSlot(m);
        }
      }
    }
  }
  return out;
}

/**
 * Whether every attachment the default skin gives a slot is carried by one
 * bone alone: a region or an unweighted mesh on a slot of that bone, or a mesh
 * whose every weight names it.
 */
function ridesOnly(rig: Record<string, unknown>, slot: string, slotBone: string | undefined, bone: string): boolean {
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const atts = isRecord(skin[slot]) ? Object.values(skin[slot]) : [];
  if (atts.length === 0) return false;
  return atts.every((a) => {
    if (!isRecord(a)) return false;
    const type = a.type ?? 'region';
    if (type === 'region') return slotBone === bone;
    if (type !== 'mesh') return false;
    if (!Array.isArray(a.weights)) return slotBone === bone;
    return a.weights.every((v) => Array.isArray(v) && v.length > 0 && v.every((w) => isRecord(w) && w.bone === bone));
  });
}

/** One half's figures (issue #123): the still set's displacement in the reference frame, its tolerance, and the reported crossings. */
interface StillHalf {
  figures: Record<string, unknown>;
  over: Array<{ slot: string; max: number; frame: number }>;
  rms: number;
  tolerance: number;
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

function fmt3(x: number): string {
  return x.toFixed(3);
}

/** A phase in cycles carried into [0, 1) at three decimals, so 0.9995 prints 0.000 and not 1.000. */
function phase3(x: number): number {
  const r = round3((((x % 1) + 1) % 1));
  return r >= 1 ? 0 : r;
}

/**
 * The child phases whose step from `parent` passes the floor: a step from {@link CHAIN_LAG_MIN_STEP} to 1/4 inclusive,
 * which, the step being read modulo half a cycle, is two windows a half cycle apart. Each is carried into [0, 1) and
 * split where it crosses the cycle's end, so every window printed is one an author can type.
 */
export function chainLagWindows(parent: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const half of [0, 0.5]) {
    const lo = phase3(parent + half + CHAIN_LAG_MIN_STEP);
    const hi = phase3(parent + half + 0.25);
    if (lo <= hi) out.push([lo, hi]);
    else out.push([lo, 1], [0, hi]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/**
 * Issue #580: the detail of a step refusal. The step alone ("-0.230") read as advice to raise the phase or flip the
 * amplitude's sign, neither of which moves it until the phase has gone half a cycle; so the line says the raw phases
 * it read, that the step is their difference folded into (-1/4, 1/4] (a sine's sign is half a cycle, so a sign flip
 * does not change it), and the child phases that would pass for this parent.
 */
export function chainStepDetail(e: Pick<ChainEdge, 'parent' | 'child' | 'step' | 'parentPhase' | 'childPhase'>): string {
  const windows = chainLagWindows(e.parentPhase)
    .map(([lo, hi]) => (hi === 1 ? `[${fmt3(lo)}, 1)` : `[${fmt3(lo)}, ${fmt3(hi)}]`))
    .join(' or ');
  return (
    `phase step ${fmt3(e.step)} cycle(s); >= ${CHAIN_LAG_MIN_STEP} is required — a link must lag the one above it. ` +
    `Phases read: "${e.parent}" ${fmt3(phase3(e.parentPhase))}, "${e.child}" ${fmt3(phase3(e.childPhase))} (a negative amplitude is read as amplitude > 0 at phase + 0.5); ` +
    `the step is their difference, ${fmt3(phase3(e.childPhase - e.parentPhase))}, folded into (-1/4, 1/4] cycle, since a sine's sign is half a cycle — so flipping an amplitude's sign does not change it. ` +
    `To pass, the child's phase is the parent's + ${CHAIN_LAG_MIN_STEP} to + 0.25, modulo 0.5: here a "${e.child}" phase in ${windows} (its "phase", or the "lag" on the chain track)`
  );
}

/** The scene file's `rests` parts as `CHAIN_LAG` reads them (issue #245), and the file they were read from. */
export interface ChainRests {
  path: string;
  rests: readonly string[];
}

const NO_CHAIN_RESTS: ChainRests = { path: '', rests: [] };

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

function sameViewport(a: Viewport, b: Viewport): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.scale === b.scale && a.pixelWidth === b.pixelWidth && a.pixelHeight === b.pixelHeight;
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

// ---------------------------------------------------------------------------
// texture stretch (issue #31): rigc's geometry export
// ---------------------------------------------------------------------------

/** `major.minor.patch` of a `rigc --version` line, or null when it holds none. */
export function parseRigcVersion(out: string): [number, number, number] | null {
  const m = /^\s*(\d+)\.(\d+)\.(\d+)/.exec(out);
  return m === null ? null : [Number(m[1]), Number(m[2]), Number(m[3])];
}

/**
 * Refuse, before anything is built, a rigc older than
 * {@link RIGC_GEOMETRY_VERSION}: its `render` has no `--geometry`, so the idle
 * render would fail on the flag after the build had run, and
 * the refusal would name a flag rather than the version that lacks it.
 * Returns what `--version` printed, stdout then stderr, which is where
 * {@link readRigcEntry} reads the entry.
 */
export function requireRigcVersion(rigc: RigcRunner): string {
  const v = rigc(['--version']);
  const got = v.status === 0 ? parseRigcVersion(v.out) : null;
  const need = parseRigcVersion(RIGC_GEOMETRY_VERSION) as [number, number, number];
  const below = got !== null && (got[0] - need[0] || got[1] - need[1] || got[2] - need[2]) < 0;
  if (got === null || below) {
    refuseIfAny([
      {
        code: 'CHECK_RIGC_VERSION',
        object: '`rigc --version`',
        detail: `${got === null ? `exit ${v.status}, printed ${JSON.stringify(v.out.trim().split('\n')[0] ?? '')} — no version` : `is ${got.join('.')}`}${rigcRanClause(v)}; rig-c ${RIGC_GEOMETRY_VERSION} or later is required — its \`render --geometry\` writes the skinned mesh vertices TEXTURE_STRETCH is measured from (\`bun install\` puts this package's own rig-c at node_modules/.bin/rigc)`,
      },
    ]);
  }
  return v.out;
}

export interface IdleGeometry {
  meshes: MeshRest[];
  frames: GeometryPose[];
  /** The rest, carried as read for {@link boneTrackOf}, which checks what it uses: the viewport, the setup pose's and each frame's `bones`, each frame's `time`. */
  viewport: Record<string, unknown> | null;
  setupBones: unknown;
  frameBones: unknown[];
  times: unknown[];
}

function geometryProblem(object: string, detail: string): never {
  refuseIfAny([{ code: 'CHECK_GEOMETRY_FILE', object, detail }]);
  throw new Error('unreachable');
}

function numberArray(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'number' && Number.isFinite(x));
}

/**
 * The mesh half of a `rigc-geometry/1` file: every `rest` entry of kind
 * `mesh`, and each frame's attachments. Null when the file does not exist
 * (the line then says SKIP, naming it); a file that exists and does not hold
 * `frames` frames of well-formed vertices is refused naming what is wrong,
 * because a figure read off a half-written export would be a wrong number
 * printed as a measurement.
 */
export function readGeometry(path: string, frames: number): IdleGeometry | null {
  if (!existsSync(path)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    return geometryProblem(path, `does not parse as JSON: ${(err as Error).message}`);
  }
  if (!isRecord(raw) || raw.spec !== GEOMETRY_SPEC) return geometryProblem(path, `"spec" is ${JSON.stringify(isRecord(raw) ? raw.spec : raw)?.slice(0, 40)}; ${JSON.stringify(GEOMETRY_SPEC)} is required`);
  if (!Array.isArray(raw.rest) || !Array.isArray(raw.frames)) return geometryProblem(path, 'lacks "rest" or "frames"; a rigc-geometry/1 file carries both');
  if (raw.frames.length !== frames) return geometryProblem(path, `holds ${raw.frames.length} frame(s); the frame set beside it wrote ${frames}`);
  const meshes: MeshRest[] = [];
  for (const [i, r] of raw.rest.entries()) {
    if (!isRecord(r) || r.kind !== 'mesh') continue;
    const at = `rest[${i}] (slot ${JSON.stringify(r.slot)}, attachment ${JSON.stringify(r.attachment)})`;
    if (typeof r.slot !== 'string' || typeof r.attachment !== 'string') return geometryProblem(path, `${at} has no string "slot" and "attachment"`);
    if (!numberArray(r.vertices) || r.vertices.length % 2 !== 0) return geometryProblem(path, `${at} "vertices" is not an even-length array of finite numbers`);
    const n = r.vertices.length / 2;
    const tri = r.triangles;
    if (!numberArray(tri) || tri.length % 3 !== 0 || !tri.every((x) => Number.isInteger(x) && x >= 0 && x < n)) return geometryProblem(path, `${at} "triangles" is not index triplets into its ${n} vertices`);
    meshes.push({ slot: r.slot, attachment: r.attachment, vertices: r.vertices, triangles: tri });
  }
  const want = new Map(meshes.map((m) => [`${m.slot}\u0000${m.attachment}`, m.vertices.length]));
  const poses: GeometryPose[] = [];
  for (const [i, f] of raw.frames.entries()) {
    if (!isRecord(f) || typeof f.index !== 'number' || !Array.isArray(f.attachments)) return geometryProblem(path, `frames[${i}] has no "index" or "attachments"`);
    const attachments: GeometryPose['attachments'][number][] = [];
    for (const a of f.attachments) {
      if (!isRecord(a) || typeof a.slot !== 'string' || typeof a.attachment !== 'string') continue;
      const n = want.get(`${a.slot}\u0000${a.attachment}`);
      if (n === undefined) continue;
      if (!numberArray(a.vertices) || a.vertices.length !== n) {
        return geometryProblem(path, `frame ${f.index} mesh "${a.slot}" attachment "${a.attachment}" has ${Array.isArray(a.vertices) ? a.vertices.length : 'no'} vertex number(s); its rest entry has ${n}`);
      }
      attachments.push({ slot: a.slot, attachment: a.attachment, vertices: a.vertices });
    }
    poses.push({ index: f.index, attachments });
  }
  return {
    meshes,
    frames: poses,
    viewport: isRecord(raw.viewport) ? raw.viewport : null,
    setupBones: isRecord(raw.setup) ? raw.setup.bones : undefined,
    frameBones: raw.frames.map((f) => (isRecord(f) ? f.bones : undefined)),
    times: raw.frames.map((f) => (isRecord(f) ? f.time : undefined)),
  };
}

/**
 * Every attachment a `rigc-geometry/1` file shows, frame by frame, keyed by
 * its slot: the posed vertices with the rest vertices and triangles of the
 * same slot and attachment — regions and meshes alike, which a seam
 * requirement reads (issue #111). Read only for a `seam` requirement, so a
 * run without one reads the file exactly as before ({@link readGeometry}).
 * A file that is not a whole export of `frames` frames — a rest entry without
 * well-formed vertices and triangles, a frame showing an attachment with no
 * rest entry or another vertex count — is refused naming what is wrong.
 */
export function attachmentPoses(path: string, frames: number): Array<Map<string, PosedAttachment>> {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    return geometryProblem(path, `does not read as JSON: ${(err as Error).message}`);
  }
  if (!isRecord(raw) || !Array.isArray(raw.rest) || !Array.isArray(raw.frames)) return geometryProblem(path, 'lacks "rest" or "frames"; a rigc-geometry/1 file carries both');
  if (raw.frames.length !== frames) return geometryProblem(path, `holds ${raw.frames.length} frame(s); the frame set beside it wrote ${frames}`);
  const rest = new Map<string, { vertices: number[]; triangles: number[] }>();
  for (const [i, r] of raw.rest.entries()) {
    if (!isRecord(r) || typeof r.slot !== 'string' || typeof r.attachment !== 'string') return geometryProblem(path, `rest[${i}] has no string "slot" and "attachment"`);
    const at = `rest[${i}] (slot ${JSON.stringify(r.slot)}, attachment ${JSON.stringify(r.attachment)})`;
    if (!numberArray(r.vertices) || r.vertices.length % 2 !== 0) return geometryProblem(path, `${at} "vertices" is not an even-length array of finite numbers`);
    const n = r.vertices.length / 2;
    const tri = r.triangles;
    if (!numberArray(tri) || tri.length % 3 !== 0 || !tri.every((x) => Number.isInteger(x) && x >= 0 && x < n)) return geometryProblem(path, `${at} "triangles" is not index triplets into its ${n} vertices`);
    rest.set(`${r.slot}\u0000${r.attachment}`, { vertices: r.vertices, triangles: tri });
  }
  return raw.frames.map((f, i) => {
    if (!isRecord(f) || !Array.isArray(f.attachments)) return geometryProblem(path, `frames[${i}] has no "attachments"`);
    const shown = new Map<string, PosedAttachment>();
    for (const a of f.attachments) {
      if (!isRecord(a) || typeof a.slot !== 'string' || typeof a.attachment !== 'string') return geometryProblem(path, `frames[${i}] holds an attachment with no string "slot" and "attachment"`);
      const r = rest.get(`${a.slot}\u0000${a.attachment}`);
      if (r === undefined) return geometryProblem(path, `frames[${i}] shows slot "${a.slot}" attachment "${a.attachment}", which "rest" has no entry for`);
      if (!numberArray(a.vertices) || a.vertices.length !== r.vertices.length) return geometryProblem(path, `frames[${i}] slot "${a.slot}" attachment "${a.attachment}" has ${Array.isArray(a.vertices) ? a.vertices.length : 'no'} vertex number(s); its rest entry has ${r.vertices.length}`);
      shown.set(a.slot, { rest: r.vertices, posed: a.vertices, triangles: r.triangles });
    }
    return shown;
  });
}

function stretchAtText(s: { triangle: number; vertices: readonly number[]; edge: readonly number[]; frame: number }): string {
  return `triangle ${s.triangle} (vertices ${s.vertices.join(' ')}), edge ${s.edge.join('-')}, idle frame ${s.frame}`;
}

/** Config provenance is optional for standalone check and older generated rigs. */
export interface WeightStepContext {
  config?: InputFileRecord;
  stage?: StageBox;
  rigDir?: string;
}

type StepBinding = { bone: string; x: number; y: number; weight: number };

const RIG_RUN_STAMP_FILE = 'run.json';
const RIG_RUN_STAMP_SPEC = 'rig-run/1';
const CONTOUR_GRID_TOLERANCE = 1e-2;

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

function bandSiteLabel(site: RegionBandSite): string {
  if (site === 'band') return 'inside the band';
  if (site === 'cutoff') return 'at its cutoff';
  return site === 'region' ? 'inside the region' : 'outside the band';
}

function bandTargetShare(part: string, targetBone: string, bindings: readonly StepBinding[]): number {
  const twin = rigTurnTwin(part, targetBone);
  const stopped = `${targetBone}_d`;
  let share = 0;
  for (const b of bindings) {
    if (b.bone === targetBone || b.bone === twin || b.bone === stopped) share += b.weight;
  }
  return round6(share);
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

/** Recover only a replay that reproduces every written share on the named vertices. */
function weightCutReplay(rig: Record<string, unknown>, part: string, rows: ReadonlyMap<number, StepBinding[]>, context?: WeightStepContext): { raw: Map<number, Influence[]>; limits: InfluenceLimits } | null {
  if (context?.config === undefined || context.stage === undefined) return null;
  try {
    const loaded = loadConfigWithBytes(context.config.path);
    if (inputFileRecord(loaded.bytes, context.config.path).sha256 !== context.config.sha256) return null;
    const mesh = loaded.config.meshes[part];
    if (mesh === undefined || !('grid' in mesh || 'contour' in mesh) || (mesh.rule !== undefined && mesh.rule !== 'distance')) return null;
    const named = new Map<string, Segment[]>();
    const chains = new Map<string, Segment[]>();
    for (const bone of loaded.config.bones) {
      if ('chain' in bone) {
        const chain = bone.points.map((point, i): Segment => ({ bone: `${bone.chain}${i}`, a: point, b: bone.points[i + 1] ?? bone.tip }));
        chains.set(bone.chain, chain);
        for (const segment of chain) named.set(segment.bone, [segment]);
      } else if (bone.tip !== undefined) named.set(bone.name, [{ bone: bone.name, a: bone.at, b: bone.tip }]);
    }
    const segments: Segment[] = [];
    for (const entry of mesh.segments) {
      if (typeof entry !== 'string') segments.push({ bone: entry[0], a: entry[1], b: entry[2] });
      else {
        const found = chains.get(entry) ?? named.get(entry);
        if (found === undefined) return null;
        segments.push(...found);
      }
    }
    const transforms = setupWorld(rig);
    const limits = meshLimits(mesh.influences);
    const raw = new Map<number, Influence[]>();
    for (const [vertex, bindings] of rows) {
      const first = bindings[0];
      if (first === undefined) return null;
      const transform = transforms.get(first.bone);
      if (transform === undefined) return null;
      const point: Point = [transform.a * first.x + transform.b * first.y + transform.worldX - context.stage.x,
        cropToSpineY(transform.c * first.x + transform.d * first.y + transform.worldY - context.stage.y, context.stage.height)];
      const cut = influences(point, segments, mesh.r, limits, mesh.exponent);
      const written = writtenShares({ influences: cut, region: -1, g: 0 }, limits.floor);
      const actual = new Map(bindings.map((binding) => [binding.bone, binding.weight]));
      if (written.length !== actual.size || written.some((binding) => actual.get(binding.bone) !== binding.weight)) return null;
      raw.set(vertex, influences(point, segments, mesh.r, { maxInfluences: Number.MAX_SAFE_INTEGER, minWeight: 0 }, mesh.exponent));
    }
    return { raw, limits };
  } catch {
    // A missing, stale or unsupported config cannot prove the cause of emitted weights.
    return null;
  }
}

/** Show the first differing bone per edge in written-share order; a cut cause needs a matching production replay. */
export function weightStepText(rig: Record<string, unknown>, slot: string, attachment: string, vertices: readonly number[], context?: WeightStepContext): string {
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = onSlot[attachment];
  if (!isRecord(att) || !Array.isArray(att.weights)) return '';
  const rows = new Map<number, StepBinding[]>();
  for (const vertex of vertices) {
    const row = att.weights[vertex];
    if (!Array.isArray(row) || row.some((binding) => !isRecord(binding) || typeof binding.bone !== 'string' ||
      typeof binding.x !== 'number' || typeof binding.y !== 'number' || typeof binding.weight !== 'number')) return '';
    rows.set(vertex, (row as StepBinding[]).filter((binding) => binding.weight > 0));
  }
  const steps: Array<{ a: number; b: number; bone: string; aShare: number; bShare: number }> = [];
  const ordered = [...rows.keys()];
  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      const a = ordered[i], b = ordered[j];
      const left = new Map(rows.get(a)!.map((binding) => [binding.bone, binding.weight]));
      const right = new Map(rows.get(b)!.map((binding) => [binding.bone, binding.weight]));
      for (const bone of new Set([...left.keys(), ...right.keys()])) {
        if (left.has(bone) !== right.has(bone)) {
          steps.push({ a, b, bone, aShare: left.get(bone) ?? 0, bShare: right.get(bone) ?? 0 });
          break;
        }
      }
    }
  }
  if (steps.length === 0) return '';
  const replay = weightCutReplay(rig, slot, rows, context);
  let madeByCut = false;
  const text = steps.map((step) => {
    const observed = `edge ${step.a}-${step.b} bone "${step.bone}": vertex ${step.a} share ${step.aShare}, vertex ${step.b} share ${step.bShare}`;
    if (replay === null) return observed;
    const missing = step.aShare === 0 ? step.a : step.b;
    const raw = replay.raw.get(missing)!;
    const rank = raw.findIndex((binding) => binding.bone === step.bone);
    if (rank < 0 || raw[rank].weight <= 0) return observed;
    const before = `pre-cut share ${round6(raw[rank].weight)} on vertex ${missing}`;
    if (rank >= replay.limits.maxInfluences) {
      madeByCut = true;
      return `${observed}, made by the influence cut (maxInfluences ${replay.limits.maxInfluences}; ${before})`;
    }
    const total = raw.slice(0, replay.limits.maxInfluences).reduce((sum, binding) => sum + binding.weight, 0);
    const capped = raw[rank].weight / total;
    if ((replay.limits.floor ?? 'cut') === 'cut' && capped < replay.limits.minWeight) {
      madeByCut = true;
      return `${observed}, made by the influence cut (floor ${replay.limits.minWeight}; capped share ${round6(capped)}; ${before})`;
    }
    return `${observed}, replayed floor "${replay.limits.floor ?? 'cut'}"; ${before}`;
  });
  const fix = `meshes.${slot}.influences {"maxInfluences": null, "floor": "continuous"}`;
  const remedy = replay === null ? `; pre-cut shares unavailable; if the influence cut made this step: ${fix}` : madeByCut ? `; use ${fix}` : '';
  return `weight step ${text.join('; ')}${remedy}`;
}

/**
 * Issue #314: what a failing edge's two vertices hang on, read off rig.json and motion.json — so the cause reads off
 * the line rather than off a hand decoding of the weight runs. Each vertex's bones from the default skin's weights,
 * the largest two by weight (equal weights in rig.json's order), with how many it has; then every bone named, grouped
 * by the idle chain it hangs on — the nearest link at or above it of a chain `CHAIN_LAG` reads
 * ({@link chainFigures}: two or more rotate-keyed links at one period), each chain named once, by its first link — and
 * the bones on none. A mesh with no weights rides its slot's bone, and an attachment the skin does not hold, or a
 * vertex its weights do not reach, is said rather than guessed.
 */
export function edgeBonesText(rig: Record<string, unknown>, motion: Record<string, unknown>, slot: string, attachment: string, edge: readonly number[]): string {
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const skin = isRecord(skins.default) ? skins.default : {};
  const onSlot = isRecord(skin[slot]) ? skin[slot] : {};
  const att = onSlot[attachment];
  if (!isRecord(att)) return `its weights are not read: rig.json's default skin holds no attachment "${attachment}" on slot "${slot}"`;
  if (!Array.isArray(att.weights)) {
    const sl = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find((x) => x.name === slot);
    return `the mesh carries no weights, so vertex ${edge.join(' and vertex ')} ride slot "${slot}"'s bone ${sl !== undefined && typeof sl.bone === 'string' ? `"${sl.bone}"` : '(rig.json names none)'}`;
  }
  const weights = att.weights;
  const missing = edge.filter((v) => !Array.isArray(weights[v]));
  if (missing.length > 0) return `its weights are not read: rig.json's mesh "${attachment}" weights ${weights.length} vertices, and vertex ${missing.join(' and ')} is not among them`;
  const named: string[] = [];
  const parts = edge.map((v, i) => {
    const list = (weights[v] as unknown[]).filter(isRecord).filter((w) => typeof w.bone === 'string' && typeof w.weight === 'number') as Array<{ bone: string; weight: number }>;
    const top = [...list].sort((a, b) => b.weight - a.weight).slice(0, 2);
    for (const w of top) if (!named.includes(w.bone)) named.push(w.bone);
    const shown = top.map((w) => `"${w.bone}" ${w.weight}`).join(', ');
    return `${i === 0 ? `vertex ${v} is weighted to` : `vertex ${v} to`} ${shown}${list.length > 2 ? ` (the largest 2 of ${list.length})` : ''}`;
  });
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const parent = new Map(bones.filter((b) => typeof b.name === 'string').map((b) => [String(b.name), typeof b.parent === 'string' ? b.parent : null]));
  const firstLink = new Map<string, string>();
  for (const c of chainFigures(rig, motion).chains) if (c.length >= 2) for (const l of c) firstLink.set(l.bone, c[0].bone);
  const carries = new Map<string, string[]>();
  const none: string[] = [];
  for (const b of named) {
    let chain: string | null = null;
    const seen = new Set<string>();
    for (let x: string | null = b; x !== null && !seen.has(x); x = parent.get(x) ?? null) {
      const f = firstLink.get(x);
      if (f !== undefined) {
        chain = f;
        break;
      }
      seen.add(x);
    }
    if (chain === null) none.push(b);
    else carries.set(chain, [...(carries.get(chain) ?? []), b]);
  }
  const quoted = (l: readonly string[]): string => l.map((n) => `"${n}"`).join(', ');
  const chains =
    carries.size === 0
      ? 'none of these bones hangs on a chain of the idle'
      : `on the idle's chains, ${[...carries].map(([c, l]) => `the chain from "${c}" carries ${quoted(l)}`).join(' and ')}${none.length === 0 ? '' : `, and ${quoted(none)} ${none.length === 1 ? 'hangs' : 'hang'} on none`}`;
  return `${parts.join(' and ')}; ${chains}`;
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

const SLIDER_STRETCH_RULE = 'CHECK_SLIDER_STRETCH';
const SLIDER_STRETCH_SAMPLES = 13;

export interface SliderStretchBinding {
  slider: string;
  clip: string;
  bone?: unknown;
  from?: unknown;
  max?: unknown;
}

export type SliderStretchProvider = (candidate: Candidate, binding: SliderStretchBinding, dial: number) => {
  attachments: readonly AttachmentPose[];
  time: number;
};

export interface SliderStretchPeak {
  severity: number;
  gate: number;
  dial_value: number;
  sample: number;
  clip_frame: number | null;
  clip_time_s: number;
  slot: string;
  attachment: string;
  triangle: number;
  vertices: StretchAt['vertices'];
  edge: StretchAt['edge'];
  area_share: number;
  on_hull: boolean;
}

export interface SliderStretchPassingDial {
  lower: number | null;
  upper: number | null;
}

export interface SliderStretchRow {
  slider: string;
  clip: string;
  status: 'PASS' | 'FAIL' | 'SKIP';
  range: [number, number] | null;
  sample_count: number;
  last_passing_dial?: SliderStretchPassingDial;
  peak?: SliderStretchPeak;
  reason?: string;
}

export interface SliderStretchBlock {
  fps: number;
  limit: number;
  rows: Array<SliderStretchRow & CheckRowLabels>;
}

/** Read authored endpoints before the compiler fills in defaults. */
export function sliderStretchBindings(rig: Record<string, unknown>): SliderStretchBinding[] {
  const bindings: SliderStretchBinding[] = [];
  if (!Array.isArray(rig.constraints)) return bindings;
  for (const c of rig.constraints) {
    if (!isRecord(c) || c.type !== 'slider' || typeof c.name !== 'string' || typeof c.animation !== 'string') continue;
    bindings.push({ slider: c.name, clip: c.animation,
      ...(Object.hasOwn(c, 'bone') ? { bone: c.bone } : {}),
      ...(Object.hasOwn(c, 'from') ? { from: c.from } : {}),
      ...(Object.hasOwn(c, 'max') ? { max: c.max } : {}) });
  }
  return bindings;
}

function sliderStretchObject(binding: Pick<SliderStretchBinding, 'slider' | 'clip'>): string {
  return `slider-applied clip ${JSON.stringify(binding.clip)} via dial ${JSON.stringify(binding.slider)}`;
}

function sliderStretchRefusal(api: OfficialRenderer, err: unknown): string {
  if (err instanceof PartsError) {
    const [first] = err.problems;
    return err.problems.length === 1 && first?.code === SLIDER_STRETCH_RULE ? first.detail : err.message;
  }
  if (err instanceof api.CandidateAtlasError || err instanceof api.CandidatePairError || err instanceof api.CoreInputError ||
    err instanceof api.PoserChoiceError || err instanceof api.SlotSubsetError || err instanceof api.SpineRuntimeError) return err.message;
  throw err;
}

function sliderSampleLabel(sample: number, dial: number): string {
  return `sample ${sample}, dial ${dial}`;
}

function finiteSliderNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sliderDialGrid([from, max]: [number, number]): number[] {
  const span = max - from;
  return Array.from({ length: SLIDER_STRETCH_SAMPLES }, (_, i) => {
    const last = SLIDER_STRETCH_SAMPLES - 1;
    if (i === 0) return from;
    if (i === last) return max;
    const t = i / last;
    return Number.isFinite(span) ? from + span * t : from * (1 - t) + max * t;
  });
}

type SliderPose = ReturnType<SliderStretchProvider> & { sample: number; dial: number };

function sliderMeshGeometry(mesh: AttachmentRest, pose: AttachmentPose): string | undefined {
  const { vertices, triangles } = mesh;
  if (!numberArray(vertices) || vertices.length % 2 !== 0 || vertices.length !== pose.vertices.length ||
    !numberArray(triangles) || triangles.length % 3 !== 0 || !triangles.every(i => Number.isInteger(i) && i >= 0 && 2 * i < vertices.length)) {
    return 'requires finite setup vertices matching the posed vertex count and triangle triplets indexing those vertices';
  }
  // Finite vertices can still yield an overflowing length. The shared extrema
  // alone cannot detect a NaN ratio between finite readings of other edges.
  for (let i = 0; i < triangles.length; i += 3) {
    const triangle = triangles.slice(i, i + 3);
    for (let edge = 0; edge < 3; edge++) {
      const a = triangle[edge], b = triangle[(edge + 1) % 3];
      if ([vertices, pose.vertices].some(v => !Number.isFinite(edgeLength(v[2 * a] - v[2 * b], v[2 * a + 1] - v[2 * b + 1])))) {
        return `triangle ${i / 3} edge ${a}-${b} has a non-finite setup or posed length`;
      }
    }
  }
}

interface SliderMeshFacts {
  triangle: (index: number) => { area_share: number; on_hull: boolean };
}

function sliderMeshFacts(mesh: MeshRest): SliderMeshFacts | null {
  const { vertices: v, triangles: t } = mesh;
  const twiceAreas: number[] = [];
  const edgeUses = new Map<string, number>();
  const edgeKey = (p: number, q: number) => `${Math.min(p, q)},${Math.max(p, q)}`;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i], b = t[i + 1], c = t[i + 2];
    const twice = Math.abs((v[2 * b] - v[2 * a]) * (v[2 * c + 1] - v[2 * a + 1]) - (v[2 * b + 1] - v[2 * a + 1]) * (v[2 * c] - v[2 * a]));
    if (!Number.isFinite(twice)) return null;
    twiceAreas.push(twice);
    for (const key of new Set([edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)])) {
      edgeUses.set(key, (edgeUses.get(key) ?? 0) + 1);
    }
  }
  const totalTwiceArea = twiceAreas.reduce((sum, area) => sum + area, 0);
  if (!Number.isFinite(totalTwiceArea) || totalTwiceArea <= 0) return null;
  return {
    triangle: index => {
      const i = 3 * index;
      const a = t[i], b = t[i + 1], c = t[i + 2];
      return {
        area_share: round6(twiceAreas[index] / totalTwiceArea),
        on_hull: [edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)].some(key => edgeUses.get(key) === 1),
      };
    },
  };
}

function sliderLastPassingDial(dials: readonly number[], passes: (sample: number) => boolean): SliderStretchPassingDial {
  const mid = (dials.length - 1) / 2;
  if (!passes(mid)) return { lower: null, upper: null };
  const norm = (d: number) => d === 0 ? 0 : d;
  let lower = norm(dials[mid]);
  for (let i = mid - 1; i >= 0 && passes(i); i--) lower = norm(dials[i]);
  let upper = norm(dials[mid]);
  for (let i = mid + 1; i < dials.length && passes(i); i++) upper = norm(dials[i]);
  return { lower, upper };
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

function sliderPassingText(value: number | null, bound: number | undefined): string {
  if (value === null) return 'none (midpoint fails)';
  return value === bound ? `${value} (range end)` : String(value);
}

export function sliderStretchLine(row: SliderStretchRow, advisory = false): string {
  const object = sliderStretchObject(row);
  const { last_passing_dial: reach, peak, range, reason, sample_count: samples } = row;
  const coverage = samples === SLIDER_STRETCH_SAMPLES ? String(samples) : `${samples} of ${SLIDER_STRETCH_SAMPLES}`;
  const grid = range === null || row.status === 'SKIP' ? '' : `${coverage} dial samples in [${range.join(', ')}]`;
  const reachClause = reach === undefined ? '' :
    `, last passing dial lower ${sliderPassingText(reach.lower, range?.[0])}, upper ${sliderPassingText(reach.upper, range?.[1])}`;
  const reading = peak === undefined ? grid :
    `peak ${peak.severity.toFixed(6)}x (gate ${peak.gate.toFixed(3)}x, limit ${TEXTURE_STRETCH_CEILING}x), ${grid}, ` +
    `dial ${peak.dial_value}, sample ${peak.sample}, clip frame ${peak.clip_frame ?? 'off-grid'} at ${peak.clip_time_s.toFixed(6)} s, ` +
    `mesh ${JSON.stringify(peak.slot)} attachment ${JSON.stringify(peak.attachment)}, triangle ${peak.triangle} (vertices ${peak.vertices.join(' ')}), ` +
    `edge ${peak.edge.join('-')}, area share ${peak.area_share.toFixed(6)}, ${peak.on_hull ? 'hull' : 'interior'}${reachClause}`;
  const detail = [reading, reason].filter(Boolean).join('; ');
  if (row.status === 'FAIL' && !advisory) return failLine({ code: SLIDER_STRETCH_RULE, object, detail });
  const level = row.status === 'FAIL' ? 'WARN' : row.status;
  return `  ${level}  ${SLIDER_STRETCH_RULE}: ${object} — ${detail}`;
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

/**
 * Issue #1406: stream `seam-cells.json` (`rig-parts-seam-cells/1`) frame by frame so peak
 * JS string length is a single frame while emitting the exact bytes `serializeCheckRows` writes.
 */
export function streamMotionSeamCellSidecar(evidence: MotionCellSidecar, sink: (chunk: string) => void): void {
  if (evidence.frames.length === 0) {
    sink(`{\n "spec": ${JSON.stringify(evidence.spec)},\n "frames": [`);
    sink(']\n}\n');
    return;
  }
  sink(`{\n "spec": ${JSON.stringify(evidence.spec)},\n "frames": [\n`);
  for (let i = 0; i < evidence.frames.length; i++) {
    const suffix = i + 1 < evidence.frames.length ? ',\n' : '\n';
    sink(`  ${JSON.stringify(evidence.frames[i], null, 1).replaceAll('\n', '\n  ')}${suffix}`);
  }
  sink(' ]\n}\n');
}

/** Compute the SHA-256 of the streamed `seam-cells.json` chunks without building a whole-document string. */
export function hashMotionSeamCellSidecar(evidence: MotionCellSidecar): string {
  const hash = createHash('sha256');
  streamMotionSeamCellSidecar(evidence, (chunk) => { hash.update(chunk); });
  return hash.digest('hex');
}

/** Write `seam-cells.json` chunk by chunk through one file descriptor; `onChunk` supports mid-stream failure controls. */
export function writeMotionSeamCellSidecar(path: string, evidence: MotionCellSidecar, onChunk?: (chunk: string, index: number) => void): void {
  const fd = openSync(path, 'w');
  let index = 0;
  try {
    streamMotionSeamCellSidecar(evidence, (chunk) => {
      writeSync(fd, chunk);
      onChunk?.(chunk, index++);
    });
  } finally {
    closeSync(fd);
  }
}

interface StreamedSidecarFrameSummary {
  frame: MotionCellFrame;
  cellsLength: number | null;
  cellsValid: boolean;
  classes: { figure: number; background: number; other: number };
}

function summarizeStreamedFrame(path: string, parsed: Record<string, unknown>, startOffset: number, endOffset: number): StreamedSidecarFrameSummary {
  const cells = Array.isArray(parsed.cells) ? parsed.cells : null;
  let cellsValid = cells !== null;
  const classes = { figure: 0, background: 0, other: 0 };
  if (cells !== null) {
    for (const cell of cells) {
      if (!isRecord(cell) || typeof cell.x !== 'number' || !Number.isFinite(cell.x) || typeof cell.y !== 'number' || !Number.isFinite(cell.y) ||
          !(cell.setupTop === null || typeof cell.setupTop === 'string' && cell.setupTop.length > 0) ||
          !(cell.setupUnder === null || typeof cell.setupUnder === 'string' && cell.setupUnder.length > 0) ||
          !['figure', 'background', 'other'].includes(String(cell.class))) cellsValid = false;
      else classes[cell.class as MotionOpenCell['class']]++;
    }
  }
  const frame = { ...parsed } as unknown as MotionCellFrame;
  Object.defineProperty(frame, 'cells', {
    enumerable: true,
    configurable: true,
    get(): MotionOpenCell[] {
      const slice = Buffer.allocUnsafe(endOffset - startOffset);
      const fd = openSync(path, 'r');
      try { readSync(fd, slice, 0, slice.length, startOffset); }
      finally { closeSync(fd); }
      const loaded = (JSON.parse(slice.toString('utf8')) as { cells: MotionOpenCell[] }).cells;
      Object.defineProperty(frame, 'cells', { value: loaded, enumerable: true, configurable: true, writable: true });
      return loaded;
    },
  });
  return { frame, cellsLength: cells === null ? null : cells.length, cellsValid, classes };
}

/**
 * Single-pass streamed reader for `seam-cells.json`: hashes raw byte chunks without allocating
 * a whole-file string or buffer, verifies the canonical streamed frame layout, and summarizes
 * each frame's cells one frame at a time.
 */
function scanMotionSeamCellSidecarFile(path: string, expectedSha256: string, bad: (object: string, detail: string) => never, chunkBytes = 8 * 1024 * 1024): StreamedSidecarFrameSummary[] {
  let fd: number;
  try { fd = openSync(path, 'r'); }
  catch { return bad(path, 'referenced cell sidecar is missing or unreadable; unavailable is not zero'); }
  const hash = createHash('sha256');
  const step = Math.max(1, Math.floor(chunkBytes));
  const buf = Buffer.allocUnsafe(step);
  let totalBytes = 0;
  let state: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 = 0;
  let failure: 'json' | 'layout' | null = null;
  let carry: Buffer = Buffer.alloc(0);
  let carryStartOffset = 0;
  let frameChunks: Buffer[] = [];
  let frameStartOffset = 0;
  let frameBytes = 0;
  const summaries: StreamedSidecarFrameSummary[] = [];
  try {
    for (;;) {
      let n: number;
      try { n = readSync(fd, buf, 0, buf.length, totalBytes); }
      catch { return bad(path, 'referenced cell sidecar is missing or unreadable; unavailable is not zero'); }
      if (n === 0) break;
      const raw = buf.subarray(0, n);
      hash.update(raw);
      const rawStartOffset = totalBytes;
      totalBytes += n;
      if (failure !== null) continue;
      const chunk = carry.length === 0 ? raw : Buffer.concat([carry, raw]);
      const chunkBaseOffset = carry.length === 0 ? rawStartOffset : carryStartOffset;
      let lineStart = 0;
      while (lineStart < chunk.length && failure === null) {
        if (state === 4) {
          const runStart = lineStart;
          let closedFrame = false;
          while (lineStart < chunk.length) {
            const nl = chunk.indexOf(0x0a, lineStart);
            if (nl === -1) break;
            if (nl - lineStart >= 3 && chunk[lineStart] === 0x20 && chunk[lineStart + 1] === 0x20 && chunk[lineStart + 2] === 0x20) {
              if (frameBytes + (nl + 1 - runStart) > 0x7fff_ff00) { failure = 'layout'; closedFrame = true; break; }
              lineStart = nl + 1;
              continue;
            }
            if (lineStart > runStart) {
              const piece = Buffer.from(chunk.subarray(runStart, lineStart));
              frameChunks.push(piece);
              frameBytes += piece.length;
            }
            const closeLine = chunk.subarray(lineStart, nl).toString('utf8');
            const closeLineFileOffset = chunkBaseOffset + lineStart;
            lineStart = nl + 1;
            if (closeLine !== '  },' && closeLine !== '  }') { failure = 'layout'; closedFrame = true; break; }
            frameChunks.push(Buffer.from('  }'));
            const frameEndOffset = closeLineFileOffset + 3;
            const frameText = Buffer.concat(frameChunks).toString('utf8');
            frameChunks = [];
            frameBytes = 0;
            let parsed: unknown;
            try { parsed = JSON.parse(frameText) as unknown; }
            catch { failure = 'json'; closedFrame = true; break; }
            if (!isRecord(parsed) || `  ${JSON.stringify(parsed, null, 1).replaceAll('\n', '\n  ')}` !== frameText) {
              failure = 'layout';
              closedFrame = true;
              break;
            }
            summaries.push(summarizeStreamedFrame(path, parsed, frameStartOffset, frameEndOffset));
            state = closeLine === '  },' ? 3 : 5;
            closedFrame = true;
            break;
          }
          if (!closedFrame) {
            if (lineStart > runStart) {
              const piece = Buffer.from(chunk.subarray(runStart, lineStart));
              frameChunks.push(piece);
              frameBytes += piece.length;
              if (frameBytes > 0x7fff_ff00) failure = 'layout';
            }
            break;
          }
        } else {
          const nl = chunk.indexOf(0x0a, lineStart);
          if (nl === -1) break;
          const lineFileOffset = chunkBaseOffset + lineStart;
          const line = chunk.subarray(lineStart, nl).toString('utf8');
          lineStart = nl + 1;
          if (state === 0) {
            if (line === '{') state = 1;
            else failure = 'layout';
          } else if (state === 1) {
            if (line === ' "spec": "rig-parts-seam-cells/1",') state = 2;
            else failure = 'layout';
          } else if (state === 2) {
            if (line === ' "frames": []') state = 6;
            else if (line === ' "frames": [') state = 3;
            else failure = 'layout';
          } else if (state === 3) {
            if (line === '  {') {
              frameChunks = [Buffer.from('  {\n')];
              frameBytes = 4;
              frameStartOffset = lineFileOffset;
              state = 4;
            } else failure = 'layout';
          } else if (state === 5) {
            if (line === ' ]') state = 6;
            else failure = 'layout';
          } else if (state === 6) {
            if (line === '}') state = 7;
            else failure = 'layout';
          } else {
            failure = 'layout';
          }
        }
      }
      if (failure === null) {
        if (lineStart < chunk.length) {
          carry = Buffer.from(chunk.subarray(lineStart));
          carryStartOffset = chunkBaseOffset + lineStart;
          if (carry.length > 4 * 1024 * 1024) failure = 'layout';
        } else {
          carry = Buffer.alloc(0);
          carryStartOffset = totalBytes;
        }
      }
    }
  } finally {
    closeSync(fd);
  }
  const digest = hash.digest('hex');
  if (digest !== expectedSha256) bad(path, `SHA-256 is ${digest}; required ${expectedSha256}`);
  if (failure !== null || state !== 7 || carry.length !== 0) {
    if (totalBytes <= 4 * 1024 * 1024) {
      let value: unknown;
      try { value = JSON.parse(readFileSync(path, 'utf8')) as unknown; }
      catch { return bad(path, 'requires a JSON rig-parts-seam-cells/1 document'); }
      if (!isRecord(value) || value.spec !== 'rig-parts-seam-cells/1' || !Array.isArray(value.frames)) {
        return bad(path, 'requires rig-parts-seam-cells/1 frames');
      }
      return bad(path, 'requires canonical rig-parts-seam-cells/1 streamed frame layout');
    }
    if (failure === 'json') return bad(path, 'requires a JSON rig-parts-seam-cells/1 document');
    return bad(path, 'requires canonical rig-parts-seam-cells/1 streamed frame layout');
  }
  return summaries;
}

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

function stripCharacterSlotPrefixForSeam(
  rig: Record<string, unknown>,
  motion: Record<string, unknown>,
  id: string,
): { rig: Record<string, unknown>; motion: Record<string, unknown>; unprefixSlot: (name: string) => string } {
  const prefix = `${id}:`;
  const unprefixSlot = (name: string): string => name.startsWith(prefix) ? name.slice(prefix.length) : name;
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).map(s =>
    isRecord(s) && typeof s.name === 'string' ? { ...s, name: unprefixSlot(s.name) } : s);
  const skins = isRecord(rig.skins) ? rig.skins : {};
  const defaultSkin = isRecord(skins.default)
    ? Object.fromEntries(Object.entries(skins.default).map(([slot, drawings]) => [unprefixSlot(slot), drawings]))
    : skins.default;
  const constraints = Array.isArray(rig.constraints)
    ? rig.constraints.map(con =>
        isRecord(con) && con.type === 'path' && typeof con.slot === 'string'
          ? { ...con, slot: unprefixSlot(con.slot) }
          : con)
    : undefined;
  let invariants = rig.invariants;
  if (isRecord(rig.invariants) && rig.invariants.deformMayFold !== undefined) {
    if (Array.isArray(rig.invariants.deformMayFold)) {
      invariants = {
        ...rig.invariants,
        deformMayFold: rig.invariants.deformMayFold.map(e =>
          isRecord(e) && typeof e.slot === 'string' ? { ...e, slot: unprefixSlot(e.slot) } : e),
      };
    } else if (isRecord(rig.invariants.deformMayFold)) {
      invariants = {
        ...rig.invariants,
        deformMayFold: Object.fromEntries(Object.entries(rig.invariants.deformMayFold).map(([sl, v]) => [unprefixSlot(sl), v])),
      };
    }
  }
  const seamRig: Record<string, unknown> = {
    ...rig,
    slots,
    skins: { ...skins, default: defaultSkin },
    ...(constraints === undefined ? {} : { constraints }),
    ...(invariants === undefined ? {} : { invariants }),
  };

  const slotGroups = new Set<string>();
  const rawAnims = isRecord(motion.animations) ? motion.animations : {};
  for (const anim of Object.values(rawAnims)) {
    if (!isRecord(anim) || !Array.isArray(anim.tracks)) continue;
    for (const tr of anim.tracks) {
      if (!isRecord(tr) || typeof tr.group !== 'string' || typeof tr.property !== 'string') continue;
      if (!isSceneBoneProperty(tr.property) &&
          !UNSCALED_PHYSICS_TRACK_PROPERTIES.includes(tr.property) &&
          !FORCE_PHYSICS_TRACK_PROPERTIES.includes(tr.property)) {
        slotGroups.add(tr.group);
      }
    }
  }
  const groups = isRecord(motion.groups)
    ? Object.fromEntries(Object.entries(motion.groups).map(([g, members]) => [
        g,
        slotGroups.has(g) && Array.isArray(members) ? members.map(m => typeof m === 'string' ? unprefixSlot(m) : m) : members,
      ]))
    : undefined;
  const mapSlotRecord = (rec: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.entries(rec).map(([k, v]) => [unprefixSlot(k), v]));
  const animations: Record<string, unknown> = {};
  for (const [animName, anim] of Object.entries(rawAnims)) {
    if (!isRecord(anim)) {
      animations[animName] = anim;
      continue;
    }
    const tracks = Array.isArray(anim.tracks)
      ? anim.tracks.map(tr => {
          if (!isRecord(tr)) return tr;
          if (typeof tr.slot === 'string') return { ...tr, slot: unprefixSlot(tr.slot) };
          if (typeof tr.group === 'string' && slotGroups.has(tr.group) && Array.isArray(tr.keys)) {
            return {
              ...tr,
              keys: tr.keys.map(k => !isRecord(k) ? k : {
                ...k,
                ...(isRecord(k.v) ? { v: mapSlotRecord(k.v) } : {}),
                ...(isRecord(k.derive) && isRecord(k.derive.depth) ? { derive: { ...k.derive, depth: mapSlotRecord(k.derive.depth) } } : {}),
              }),
            };
          }
          return tr;
        })
      : anim.tracks;
    const deform = Array.isArray(anim.deform)
      ? anim.deform.map(d => isRecord(d) && typeof d.slot === 'string' ? { ...d, slot: unprefixSlot(d.slot) } : d)
      : undefined;
    const sequence = Array.isArray(anim.sequence)
      ? anim.sequence.map(sq => isRecord(sq) && typeof sq.slot === 'string' ? { ...sq, slot: unprefixSlot(sq.slot) } : sq)
      : undefined;
    animations[animName] = {
      ...anim,
      tracks,
      ...(deform === undefined ? {} : { deform }),
      ...(sequence === undefined ? {} : { sequence }),
    };
  }
  const seamMotion: Record<string, unknown> = {
    ...motion,
    ...(groups === undefined ? {} : { groups }),
    animations,
  };
  return { rig: seamRig, motion: seamMotion, unprefixSlot };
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

function unplaceGeometryFile(srcPath: string, destPath: string, shiftX: number, shiftY: number, scale: number): void {
  const raw: unknown = JSON.parse(readFileSync(srcPath, 'utf8'));
  if (!isRecord(raw)) {
    copyFileSync(srcPath, destPath);
    return;
  }
  const mapVerts = (vs: unknown): unknown => {
    if (!Array.isArray(vs)) return vs;
    return vs.map((v, i) => typeof v === 'number' ? ((i % 2 === 0 ? v - shiftX : v - shiftY) / scale) : v);
  };
  const mapBones = (bs: unknown): unknown => {
    if (!Array.isArray(bs)) return bs;
    return bs.map(b => isRecord(b) && typeof b.worldX === 'number' && typeof b.worldY === 'number'
      ? { ...b, worldX: (b.worldX - shiftX) / scale, worldY: (b.worldY - shiftY) / scale }
      : b);
  };
  const out: Record<string, unknown> = {
    ...raw,
    ...(Array.isArray(raw.rest)
      ? { rest: raw.rest.map(r => isRecord(r) ? { ...r, vertices: mapVerts(r.vertices) } : r) }
      : {}),
    ...(isRecord(raw.setup)
      ? { setup: { ...raw.setup, bones: mapBones(raw.setup.bones) } }
      : {}),
    ...(Array.isArray(raw.frames)
      ? {
          frames: raw.frames.map(f => isRecord(f)
            ? {
                ...f,
                bones: mapBones(f.bones),
                ...(Array.isArray(f.attachments)
                  ? { attachments: f.attachments.map(a => isRecord(a) ? { ...a, vertices: mapVerts(a.vertices) } : a) }
                  : {}),
              }
            : f),
        }
      : {}),
  };
  writeFileSync(destPath, JSON.stringify(out));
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

const SILENT_SKIP_REASONS = new Set<CheckBarSkipReason>([
  'no-hanging-footwear',
  'no-handwear',
  'no-limb-segments',
  'no-joint-range',
  'no-root-gate',
  'undeclared',
  'no-animation',
]);

function aggregateCharacterBarOutcome(outcomes: readonly CheckBarOutcome[]): CheckBarOutcome {
  if (outcomes.some(o => o.status === 'FAIL')) return { status: 'FAIL' };
  if (outcomes.some(o => o.status === 'PASS')) return { status: 'PASS' };
  const skips = outcomes.filter((o): o is Extract<CheckBarOutcome, { status: 'SKIP' }> => o.status === 'SKIP');
  if (skips.some(o => o.reason === 'no-reading') && skips.some(o => o.reason === 'below-travel-floor')) {
    return { status: 'SKIP', reason: 'no-reading' };
  }
  const reading = skips.find(o => o.reason === 'below-travel-floor' || o.reason === 'no-reading');
  if (reading !== undefined) return reading;
  const loud = skips.find(o => !SILENT_SKIP_REASONS.has(o.reason));
  if (loud !== undefined) return loud;
  return outcomes[0];
}

function mergeComposedBarOutcomes(base: CheckBarOutcomes, reports: readonly ComposedCharacterReport[]): CheckBarOutcomes {
  const out: CheckBarOutcomes = { ...base };
  for (const id of COMPOSED_CHARACTER_BAR_IDS) {
    out[id] = aggregateCharacterBarOutcome(reports.map(r => r.figures.bar_outcomes[id]));
  }
  if (base[MOTION_SEAM_LINE].status === 'FAIL') out[MOTION_SEAM_LINE] = { status: 'FAIL' };
  return out;
}

function mergeMultiCharacterJudgementDeclarations(
  id: 'BREATH_VISIBLE' | 'TIP_OVER_ROOT' | 'STILL_REGIONS_DARK',
  chosen: JudgementLine,
  reports: readonly ComposedCharacterReport[],
): JudgementLine {
  if (reports.length <= 1) return chosen;
  const stringArr = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  const strMap = (v: unknown): Record<string, string> => isRecord(v)
    ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'))
    : {};
  const strArrMap = (v: unknown): Record<string, string[]> => isRecord(v)
    ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every(x => typeof x === 'string')))
    : {};
  if (id === 'TIP_OVER_ROOT') {
    const notSwinging = [...new Set(reports.flatMap(r => stringArr(r.figures.TIP_OVER_ROOT.declared_not_swinging)))];
    const rises = [...new Set(reports.flatMap(r => stringArr(r.figures.TIP_OVER_ROOT.declared_rises)))];
    const rests = [...new Set(reports.flatMap(r => stringArr(r.figures.TIP_OVER_ROOT.declared_rests)))];
    const fwdNs: Record<string, string> = {};
    const fwdRi: Record<string, string> = {};
    const fwdRe: Record<string, string> = {};
    for (const r of reports) {
      const f = isRecord(r.figures.TIP_OVER_ROOT.forwarded_from_build) ? r.figures.TIP_OVER_ROOT.forwarded_from_build : {};
      Object.assign(fwdNs, strMap(f.not_swinging));
      Object.assign(fwdRi, strMap(f.rises));
      Object.assign(fwdRe, strMap(f.rests));
    }
    const fwdMap = {
      ...(Object.keys(fwdNs).length === 0 ? {} : { not_swinging: fwdNs }),
      ...(Object.keys(fwdRi).length === 0 ? {} : { rises: fwdRi }),
      ...(Object.keys(fwdRe).length === 0 ? {} : { rests: fwdRe }),
    };
    if (notSwinging.length === 0 && rises.length === 0 && rests.length === 0 && Object.keys(fwdMap).length === 0) return chosen;
    const { status: _s, reason: _r, declared_not_swinging: _a, declared_rises: _b, declared_rests: _c, forwarded_from_build: _d, ...rest } = chosen;
    const extra = {
      ...(notSwinging.length === 0 ? {} : { declared_not_swinging: notSwinging }),
      ...(rises.length === 0 ? {} : { declared_rises: rises }),
      ...(rests.length === 0 ? {} : { declared_rests: rests }),
      ...(Object.keys(fwdMap).length === 0 ? {} : { forwarded_from_build: fwdMap }),
      ...rest,
    };
    return chosen.status === 'SKIP' ? { status: 'SKIP', reason: chosen.reason, ...extra } : { status: chosen.status, ...extra };
  }
  if (id === 'BREATH_VISIBLE') {
    const notPlanted = [...new Set(reports.flatMap(r => stringArr(r.figures.BREATH_VISIBLE.declared_not_planted)))];
    const fwdNp: Record<string, string> = {};
    for (const r of reports) {
      const f = isRecord(r.figures.BREATH_VISIBLE.forwarded_from_build) ? r.figures.BREATH_VISIBLE.forwarded_from_build : {};
      Object.assign(fwdNp, strMap(f.not_planted));
    }
    if (notPlanted.length === 0 && Object.keys(fwdNp).length === 0) return chosen;
    const { status: _s, reason: _r, declared_not_planted: _a, forwarded_from_build: _b, ...rest } = chosen;
    const extra = {
      ...(notPlanted.length === 0 ? {} : { declared_not_planted: notPlanted }),
      ...(Object.keys(fwdNp).length === 0 ? {} : { forwarded_from_build: { not_planted: fwdNp } }),
      ...rest,
    };
    return chosen.status === 'SKIP' ? { status: 'SKIP', reason: chosen.reason, ...extra } : { status: chosen.status, ...extra };
  }
  const allSliderDriven: Record<string, string[]> = {};
  const allNotPlanted: string[] = [];
  const allFwdNp: Record<string, string> = {};
  for (const r of reports) {
    const st = r.figures.STILL_REGIONS_DARK;
    if (isRecord(st.face)) Object.assign(allSliderDriven, strArrMap(st.face.slider_driven_slots));
    if (isRecord(st.feet)) {
      for (const n of stringArr(st.feet.declared_not_planted)) if (!allNotPlanted.includes(n)) allNotPlanted.push(n);
      const ff = isRecord(st.feet.forwarded_from_build) ? st.feet.forwarded_from_build : {};
      Object.assign(allFwdNp, strMap(ff.not_planted));
    }
  }
  if (Object.keys(allSliderDriven).length === 0 && allNotPlanted.length === 0 && Object.keys(allFwdNp).length === 0) return chosen;
  const nextFace = isRecord(chosen.face) && Object.keys(allSliderDriven).length > 0
    ? { ...chosen.face, slider_driven_slots: allSliderDriven }
    : chosen.face;
  const nextFeet = isRecord(chosen.feet) && (allNotPlanted.length > 0 || Object.keys(allFwdNp).length > 0)
    ? (() => {
        const { declared_not_planted: _a, forwarded_from_build: _b, ...fRest } = chosen.feet;
        return {
          ...(allNotPlanted.length === 0 ? {} : { declared_not_planted: allNotPlanted }),
          ...(Object.keys(allFwdNp).length === 0 ? {} : { forwarded_from_build: { not_planted: allFwdNp } }),
          ...fRest,
        };
      })()
    : chosen.feet;
  return {
    ...chosen,
    ...(nextFace === undefined ? {} : { face: nextFace }),
    ...(nextFeet === undefined ? {} : { feet: nextFeet }),
  };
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
