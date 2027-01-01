/**
 * `compose` (issue #74): several finished single-character builds bound into
 * one rig, with an optional background plate and a declared draw order
 * between the characters' slots.
 *
 *     scene.json (spine-parts-scene/1) + each character's green `build` --out
 *       -> rig/{rig.json, motion.json, images/}, scene.json, check/
 *
 * ⭐ **The definitions are #74's, settled before this was written** (its
 * comment "Settled before implementation"): the scene file, what refuses, how
 * the result is gated, and what does not move. Nothing here infers an order,
 * an overlap, a scale or a person; the order is the author's, and the plate's
 * provenance is recorded and judged by nothing.
 *
 * What is composed, from each character's `rig/rig.json`, `rig/motion.json`,
 * `rig/images/`, `parts.json` and `check/check.json`:
 *
 * - **Names, totally.** Every bone, slot, attachment (skin entry), constraint
 *   (its name and every bone or slot it names), `stops` entry (its `chain`,
 *   its `links` and its `against`; issue #431), `invariants.detached` bone,
 *   `invariants.axes` entry (its name, its `through` and its `bones`; issue #239),
 *   `invariants.deformSliderCombinations` slider constraint reference,
 *   track (its `bone`, `group` or `physics` constraint target; issue #1485),
 *   group and easing of character `<id>` is renamed `<id>:<name>`
 *   ({@link prefixed}); `root` is the one shared root. A name resolves to
 *   exactly one character, and nothing resolves across characters without its
 *   prefix: a constraint, stop or physics track naming a bone or physics
 *   constraint its own build does not declare is
 *   refused (`SCENE_NAME_PREFIXED` when another character has it,
 *   `SCENE_NAME_RESOLVES` when none does).
 * - **Images are the one name that cannot carry `:`.** rig-c names an
 *   atlas region by its PNG's basename, and an atlas region line holding a
 *   colon is read as a `key: value` line — measured through rig-c 2.15.0
 *   on the demo example renamed `demo:<name>` with images `demo:<file>`:
 *   `A07_ATLAS_TEXT_SHAPE` fails once per region, while the same rig with
 *   images under a `demo/` folder gates green (and draws the page byte for
 *   byte) but keeps the bare basename as the region, so two characters' `face`
 *   would collide. So an image is `<id>.<file>` ({@link imageName}); a
 *   composed image name that two files would take is refused
 *   (`SCENE_IMAGE_NAME_FREE`).
 * - **The offset, once.** A character's `offset` places its rig px on the
 *   canvas by a translation (its rig px are the canvas's px at scale 1, so
 *   every character must share one `rig_scale`). The translation is applied
 *   to what the character places in `root`'s own frame — its first-level
 *   bones (the bones whose parent is `root`), and a region on a slot `root`
 *   carries or a mesh weight bound to `root` (both examples' `shoes` ride
 *   `root`) — and nowhere else: every other offset, weight bind and region
 *   is local to a bone the shift already moved. In Spine's axes it is the
 *   character's stage corner carried to the canvas's ({@link rootShift}),
 *   through `src/coords.ts`. The root is shared, so a character whose idle
 *   keys it, or whose constraint or stop names it, is refused
 *   (`SCENE_ROOT_SHARED`): it would move every character.
 * - **Placement motion (issue #1498).** `characters[].placement_pivot: true`
 *   adds an identity `<id>:placement` above those already placed bones. Direct
 *   root bindings move to an unkeyed `<id>:root` beneath it. Scene tracks key
 *   only translation on the pivot, in final scene units.
 * - **The scale, with the offset (issue #197).** `characters[].scale`, a
 *   positive number and 1 when absent, sizes the character about its stage's
 *   top-left corner: a point p of its root frame lands at `scale * p + shift`
 *   ({@link rootShift}). Every length it carries is scaled exactly where
 *   Spine's own loader multiplies by its `scale` (`SkeletonJson.js`): bone
 *   `x`, `y`, `length`; region `x`, `y` (and its drawn size, through
 *   `scaleX`/`scaleY`); each weight's bind `x`, `y`; the constraints' lengths
 *   ({@link scaledConstraint}); each stop's `at` offset in its `against` bone's
 *   local frame ({@link scaledStop}; issue #431); the translate keys and their curves'
 *   values. Spine also scales the skeleton's `referenceScale`, which the
 *   composed skeleton holds once for every character, so a physics
 *   constraint with a nonzero `wind` or `gravity`, or a physics track keying
 *   `wind` or `gravity` with a nonzero value (issue #1485), cannot be scaled per
 *   character and is refused (`SCENE_SCALE_EXACT`), as is a track property
 *   this module does not know to be a length or not. Dimensionless physics
 *   track properties (`inertia`, `strength`, `damping`, `mass`, `mix`, `reset`)
 *   are not scaled by Spine's loader (`readTimeline1(..., 1)` in
 *   `SkeletonJson.js`) and stay as written. A mesh's `width` and
 *   `height` (its image's, nonessential) stay. At scale 1 nothing is
 *   computed: the bytes are the ones written before the field existed.
 * - **The order.** `order` lists character ids (all of that character's
 *   slots not named elsewhere, in its own order) and prefixed slots; each
 *   slot is drawn exactly once. The plate, if any, is drawn first.
 * - **The plate**: a region on the bone `plate` under `root`, its image at
 *   canvas (0, 0), the canvas's size exactly. Its `provenance` (`observed`,
 *   `generated`, `unknown`) is copied into `scene.json` and nothing reads it.
 * - **The idle**: one `idle` holding every character's tracks. It can play
 *   whole source periods per character when the scene declares `idle_repeats`.
 *   A physics-only clip needs a `with_idle` count at scale 1 or an explicit
 *   `false` at any scale that the character supports.
 *   `scene.repeats` splices scene-authored animation and camera keys.
 * - **A failing bar, by name (issue #203).** A build whose own check is not
 *   green is refused (`SCENE_BUILD_GREEN`) unless every bar it failed is named
 *   in `compose --accept` or the character's `accept` — the two lists are
 *   joined, the command line's applying to every character. The gate, a
 *   declared requirement and a check.json that names no failing bar are never
 *   accepted; a name that is not one of {@link ACCEPTABLE_BARS} is refused
 *   (`SCENE_ACCEPT_KNOWN`). What was accepted is printed and written into
 *   `scene.json`, and the composed rig's own check measures it again: an
 *   accepted failure is for looking at the scene, never a green.
 *
 * Every refusal is collected and thrown at once. A key a build's rig or
 * motion carries that this module does not know is refused rather than
 * copied blind (`SCENE_BUILD_FIELD_KNOWN`): `compose` reads what `build`
 * writes, and a rig written by something else is `check`'s to measure (#77),
 * not this module's to merge.
 *
 * Pure in the sense `src/` is held to: it reads files and returns values; no
 * clock, no randomness, no network, no child process. The rigc gate and the
 * check are run by {@link composeStage} through an injected `RigcRunner`.
 */
import partsPackage from '../package.json' with { type: 'json' };
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Viewport } from '@rig-c/core/render-shared';
import { NotAPngError } from '@rig-c/core/png';
import { checkStage, gateThroughRigc, type Log } from './build.ts';
import { barsSummary, type CheckReport, COMPOSE_PREVIEW_LOOP_SEAM_DETAIL, DEFAULT_PACK_SHAPE, DEFAULT_PAGE_EDGES, IDLE_FPS, LOOP_SEAM_BAR_UNMET, type LoopSeamRequest, MOTION_SEAM_LINE, type PackMode, parsePageSize, type RigcRunner } from './check.ts';
import { COMPOSE_SEAMS_CORE, COMPOSE_SEAMS_DIR, COMPOSE_SEAMS_OFF, type ComposeSeamRequest, writeComposeSeams } from './compose-seams.ts';
import { CONSTRAINT_BONE_FIELDS, ROOT_BONE } from './config.ts';
import { failLine, PartsError, type Problem, refuseIfAny } from './errors.ts';
import { physicsOnlyClips } from './physics-clips.ts';
import { missingReceipts, readEditorReceipts } from './editreceipt.ts';
import { type MotionSpec } from './motion.ts';
import { decodePngBytes } from './raster/png.ts';
import { RasterError } from './raster/types.ts';
import { clearComposeRun, COMPOSE_RUN_FILE, COMPOSE_RUN_SPEC, type ComposeRun } from './runstamp.ts';
import { readRequirements, type RequirementsFile } from './requirements.ts';
import { OFFSET_PLACES, rigJsonText, type RigSpec } from './rig.ts';
import { FORCE_PHYSICS_TRACK_PROPERTIES, UNSCALED_PHYSICS_TRACK_PROPERTIES, isSceneBoneProperty, mergeSceneAnimations, repeatSceneAnimations, resolveSceneCamera, sceneBoneContext, sceneClipLoopProblems, sceneDrivenTakes, sceneRepeatCurveProblems, sceneRepeatSourceLoopProblems, type ResolvedSceneCamera, type SceneAnimations, type SceneChannelAudit, type SceneDrivenTake, type ScenePlacementPivot } from './sceneclips.ts';
import type { SceneRepeatSeam } from './scenerepeat.ts';
import { SCENE_REPORT_SPEC, SCENE_CAMERA_REPORT_SPEC, SCENE_REPORT_FILE, COMPOSE_REFUSAL_SPEC, COMPOSE_REFUSAL_FILE, PREFIX_SEP, IMAGE_SEP, PLATE, PLATE_IMAGE, type Provenance, prefixed, imageName, plateImageName, type SceneFile, acceptProblems, loadScene, PLACEMENT_BONE, isRecord, show, type SceneSource, readSceneSource, parseScene } from './scene-input.ts';
import { type ForwardedCharacterExceptions, type CharacterBuild, readCharacterBuild, type SceneAnimation, animationsOf } from './scene-character.ts';
import { rootShift, scaleProblems, scaledConstraint, scaledStop, sceneStage, describePlacement, calculatePlacement, scaledTrack, scaledBy, sliderInputIsLength } from './scene-transform.ts';
import { type SceneCameraReport, cameraViewport } from './scene-camera.ts';
import { WITH_IDLE_DIAGNOSTIC_COPY_LIMIT, type WithIdleDurationData, compareRepeatDurations, searchIdleRepeats, idleRepeatAdvice } from './scene-idle.ts';
import { type CameraEvidence, CAMERA_MODEL, cameraProblem, packedFileHash, measureSceneCamera } from './scene-camera-audit.ts';
import { checkRequirementPrefixes, findUnprefixedNames } from './scene-names.ts';
import { composeSceneMotion } from './scene-compose-motion.ts';
import { composeSceneRig } from './scene-compose-rig.ts';

export { SCENE_SPEC, SCENE_REPORT_SPEC, SCENE_CAMERA_REPORT_SPEC, SCENE_REPORT_FILE, COMPOSE_REFUSAL_SPEC, COMPOSE_REFUSAL_FILE, PREFIX_SEP, IMAGE_SEP, PLATE, PLATE_IMAGE, PROVENANCES, type Provenance, prefixed, imageName, type SceneCharacter, type ScenePlate, type NamedScenePlate, plateImageName, type SceneFile, idProblem, acceptProblems, loadScene } from './scene-input.ts';
export { type ForwardedCharacterExceptions, type CharacterBuild, checkBarsFailed, readCharacterBuild } from './scene-character.ts';
export { rootShift, SPINE_PHYSICS_LIMIT_DEFAULT, SPINE_TRANSFORM_TO_MAX_DEFAULT, SPINE_SLIDER_SCALE_DEFAULT, SCALED_TRACK_PROPERTIES, UNSCALED_TRACK_PROPERTIES, type ScenePlacement, queryScenePlacement, scaleProblems, scaledConstraint, scaledStop, sceneStage } from './scene-transform.ts';

export { UNSCALED_PHYSICS_TRACK_PROPERTIES, FORCE_PHYSICS_TRACK_PROPERTIES };

/** Every path `compose` writes under `--out`, relative — and so every path it clears first. */
export const COMPOSE_OWNS: readonly string[] = ['rig', 'check', SCENE_REPORT_FILE, COMPOSE_RUN_FILE, COMPOSE_REFUSAL_FILE, COMPOSE_SEAMS_DIR];

/** One character's row of `scene.json`. */
export interface SceneCharacterReport {
  id: string;
  build: string;
  offset: [number, number];
  /** {@link SceneCharacter.scale}; written only when it is not 1, so a scene that declares none writes the bytes it wrote before the field existed. */
  scale?: number;
  rig_size: [number, number];
  rig_scale: number;
  /** The union of the character's part boxes, placed: canvas px, [x0, y0, x1, y1], x1 and y1 exclusive. */
  bounds: [number, number, number, number];
  canvas_clip?: true;
  /** Intersection of the placed bounds and the canvas, in the same coordinates as bounds. */
  clipped_bounds?: [number, number, number, number];
  /** Final bone name of the opted-in scene translation target. */
  placement_pivot?: string;
  /** {@link rootShift}: what was added to the x and y of everything the character places in root's frame (after its scale), in Spine units (canvas px, y up). */
  shift: [number, number];
  /** What the shift was added to: the first-level bones, the slots on `root` whose regions moved, and the count of mesh weights bound to `root`. */
  shifted: { bones: string[]; root_regions: string[]; root_weights: number };
  bones: number;
  slots: number;
  tracks: number;
  constraints: number;
  idle_duration: number;
  idle_repeats?: number;
  with_idle?: Record<string, number | false>;
  /** The bars the character's own check failed that `--accept` or its `accept` took (issue #203); written only when there are any, so a scene of green builds writes the bytes it wrote before the field existed. */
  accepted?: string[];
}

interface SceneReportV1 {
  spec: typeof SCENE_REPORT_SPEC;
  scene: string;
  canvas: { width: number; height: number };
  rig_name: string;
  pack_mode: { page_edges: string; pack_shape: string; page_size?: number };
  /** `sha256` (issue #1183) is of the plate PNG's bytes as compose read them, so a verdict can bind to them. */
  plate: { image: string; provenance: Provenance; note: string | null; bone: string; slot: string; size: [number, number]; sha256: string; judged_by: 'nothing' } | null;
  plates?: Array<{ name: string; image: string; provenance: Provenance; note: string | null; at: [number, number]; opaque_backdrop: boolean; bone: string; slot: string; size: [number, number]; sha256: string; judged_by: 'nothing' }>;
  characters: SceneCharacterReport[];
  order: { declared: string[]; slots: string[]; judged_by: 'nothing' };
  idle_duration: number;
  scene_driven: Record<string, SceneDrivenTake>;
  repeats?: Record<string, number>;
}

export type SceneReport = SceneReportV1 | (Omit<SceneReportV1, 'spec'> & {
  spec: typeof SCENE_CAMERA_REPORT_SPEC;
  camera: SceneCameraReport;
});

export interface ComposedScene {
  rig: RigSpec;
  motion: MotionSpec;
  /** Every image file of the composed rig, by its composed name: the plate's first, then each character's. */
  images: Array<[string, Uint8Array]>;
  report: SceneReport;
  /** Opt-in declaration retained for pre-emission pose measurement; never serialized. */
  sceneAnimations?: SceneAnimations;
  /** Ownership verdict awaiting Core's validation. */
  sceneChannels?: SceneChannelAudit;
  /** Compiled timeline addresses checked at the final gate; never serialized. */
  repeatSeams: SceneRepeatSeam[];
  sceneCamera?: ResolvedSceneCamera;
  /** Prefixed `<out>/rig/mesh_report.json` rows when any character build carries `rig/mesh_report.json`. */
  meshReport?: Array<Record<string, unknown>>;
  /** Bound character manifests with `<build>/parts/` present for composed `check`. */
  characterManifests: Array<{ id: string; partsHome: string; offset: [number, number]; scale: number; forwardedExceptions?: ForwardedCharacterExceptions }>;
}

/** The plate image's bytes and size, read by the caller. */
export interface PlateImage {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/**
 * Validate the shapes the composition walks. Direct callers can supply
 * sparse arrays and inherited fields that a JSON scene cannot express.
 */
function compositionFields(scene: SceneFile): Problem[] {
  const problems: Problem[] = [];
  const invalid = (object: string, detail: string): void => {
    problems.push({ code: 'SCENE_FIELD_TYPE', object, detail });
  };
  if (!Object.hasOwn(scene, 'canvas') || !isRecord(scene.canvas)) {
    invalid('scene.canvas', 'requires its own canvas with width and height in pixels');
  } else for (const key of ['width', 'height'] as const) {
    const value = scene.canvas[key];
    if (!Object.hasOwn(scene.canvas, key)) {
      problems.push({ code: 'SCENE_FIELD_PRESENT', object: `scene.canvas.${key}`, detail: 'is absent or inherited; a positive integer of canvas px is required' });
    } else if (typeof value !== 'number') {
      invalid(`scene.canvas.${key}`, `is ${String(value)}; a positive integer of canvas px is required`);
    }
  }
  if (!Object.hasOwn(scene, 'order') || !Array.isArray(scene.order)) {
    invalid('scene.order', 'requires its own list of character ids and prefixed slots');
  } else for (let i = 0; i < scene.order.length; i++) {
    if (!Object.hasOwn(scene.order, i) || typeof scene.order[i] !== 'string' || scene.order[i] === '') {
      invalid(`scene.order[${i}]`, 'requires an explicit character id or prefixed slot name');
    }
  }
  if (!Object.hasOwn(scene, 'characters') || !Array.isArray(scene.characters) || scene.characters.length === 0) {
    invalid('scene.characters', 'requires its own nonempty list of characters');
  } else for (let i = 0; i < scene.characters.length; i++) {
    const c = scene.characters[i];
    const where = `scene.characters[${i}]`;
    if (!Object.hasOwn(scene.characters, i) || !isRecord(c)) {
      invalid(where, 'requires an explicit character');
      continue;
    }
    const { offset } = c;
    if (!Object.hasOwn(c, 'offset') || !Array.isArray(offset) || offset.length !== 2 ||
      !Object.hasOwn(offset, 0) || !Object.hasOwn(offset, 1) || typeof offset[0] !== 'number' || typeof offset[1] !== 'number') {
      invalid(`${where}.offset`, 'requires an explicit [x, y] of two finite numbers in canvas pixels');
    }
    if (!Object.hasOwn(c, 'scale') || typeof c.scale !== 'number') {
      invalid(`${where}.scale`, 'requires its own positive finite number');
    }
  }
  if (scene.plates !== undefined) {
    if (!Object.hasOwn(scene, 'plates') || !Array.isArray(scene.plates)) {
      invalid('scene.plates', 'requires its own list of named plates');
    } else for (let i = 0; i < scene.plates.length; i++) {
      if (!Object.hasOwn(scene.plates, i) || !isRecord(scene.plates[i])) {
        invalid(`scene.plates[${i}]`, 'requires an explicit named plate');
      }
    }
  }
  return problems;
}

/** The members of a group declared by this character's source motion. */
function sourceGroup(motion: MotionSpec, name: string): readonly string[] | undefined {
  const groups = motion.groups;
  return Object.hasOwn(groups, name) && Array.isArray(groups[name]) ? groups[name] : undefined;
}

/**
 * Compose the scene from its characters' builds. `builds` holds every
 * character the scene names, in its order, or null where its build could not
 * be read (its problems already collected in `problems`): what can be checked
 * without it — the order's ids, the other characters — still is, so one run
 * names everything. Throws one PartsError holding `problems` and every
 * problem found here.
 */
export function composeScene(
  scene: SceneFile,
  builds: ReadonlyArray<CharacterBuild | null>,
  plate: PlateImage | null,
  problems: Problem[],
  mode: PackMode = { pageEdges: DEFAULT_PAGE_EDGES, packShape: DEFAULT_PACK_SHAPE },
  requirements: RequirementsFile | null = null,
  plateLayers: ReadonlyArray<PlateImage | null> = [],
  verifyRepeatSource?: (build: CharacterBuild, object: string) => void,
): ComposedScene {
  const pageSize = parsePageSize(mode.pageSize);
  const fail = (code: string, object: string, detail: string): void => {
    problems.push({ code, object, detail });
  };
  const fields = compositionFields(scene);
  if (fields.length > 0) refuseIfAny([...problems, ...fields]);
  const { canvas } = scene;
  const stage = sceneStage(canvas);
  const ready = builds.filter((b, i): b is CharacterBuild => Object.hasOwn(builds, i) && b != null);
  const byId = new Map(ready.map((b) => [b.id, b]));
  const ids = scene.characters.map((c) => c.id);
  const pivots = new Map<string, ScenePlacementPivot>();
  const generatedBones = new Set<string>();
  scene.characters.forEach((c, i) => {
    if (c.placement_pivot !== true) return;
    const name = prefixed(c.id, PLACEMENT_BONE);
    generatedBones.add(name);
    const b = byId.get(c.id);
    if (b === undefined) return;
    const field = `scene.characters[${i}].placement_pivot`;
    if (b.rig.bones.some(bone => bone.name === PLACEMENT_BONE)) {
      fail('SCENE_PIVOT_NAME_FREE', field, `would emit bone ${show(name)}, already taken by source bone ${show(PLACEMENT_BONE)}. Rename that source bone or omit the opt-in`);
    }
    const bindsRoot = b.rig.slots.some(slot => slot.bone === ROOT_BONE) || Object.values(b.rig.skins.default).some(atts =>
      Object.values(atts).some(att => 'weights' in att && att.weights.some(vertex => vertex.some(weight => weight.bone === ROOT_BONE))));
    const rootBinding = bindsRoot ? prefixed(c.id, ROOT_BONE) : undefined;
    if (rootBinding !== undefined) generatedBones.add(rootBinding);
    pivots.set(c.id, { name, rootBinding, field });
  });

  // ---- the plate ----------------------------------------------------------
  if (scene.plate !== null && plate !== null && (plate.width !== canvas.width || plate.height !== canvas.height)) {
    fail('SCENE_PLATE_SIZE', `scene.plate.image (${scene.plate.image})`, `is ${plate.width}x${plate.height}; the canvas's size, ${canvas.width}x${canvas.height}, is required — the plate is drawn at canvas (0, 0) and is never scaled`);
  }

  const layers = scene.plates ?? [];
  const layerNames = new Set(layers.map(p => p.name));
  if (scene.camera !== undefined && !(scene.camera.backdrop === PLATE ? scene.plate !== null : layerNames.has(scene.camera.backdrop))) {
    fail('SCENE_CAMERA_BACKDROP', 'scene.camera.backdrop', `selects ${show(scene.camera.backdrop)}; the legacy plate or a declared named plate is required`);
  }
  const reserved = new Set([ROOT_BONE, PLATE, 'idle', ...ids, ...generatedBones, ...ready.flatMap(b => [
    ...b.rig.bones.map(x => prefixed(b.id, x.name)),
    ...b.rig.slots.map(x => prefixed(b.id, x.name)),
    ...Object.keys(b.motion.animations).map(n => prefixed(b.id, n)),
  ])]);
  const refusedLayerNames = new Set<string>();
  layers.forEach((p, i) => {
    const where = `scene.plates[${i}] (${show(p.name)})`;
    if (reserved.has(p.name)) {
      refusedLayerNames.add(p.name);
      fail('SCENE_PLATE_NAME_FREE', `${where}.name`, `is ${show(p.name)}, reserved by the shared root, legacy plate, character id, bone, slot or animation; a distinct name is required`);
    }
    if (layers.findIndex(q => q.name === p.name) !== i) {
      refusedLayerNames.add(p.name);
      fail('SCENE_PLATE_NAME_UNIQUE', `${where}.name`, `is ${show(p.name)}, already declared; every plate has one name`);
    }
    const { at } = p;
    if (!(Object.hasOwn(p, 'at') && Array.isArray(at) && at.length === 2 &&
      Object.hasOwn(at, 0) && Object.hasOwn(at, 1) && Number.isInteger(at[0]) && Number.isInteger(at[1]))) {
      fail('SCENE_PLATE_AT', `${where}.at`, `is ${show(at)}; two finite integers of canvas pixels locating the image top-left are required`);
    }
    const img = Object.hasOwn(plateLayers, i) ? plateLayers[i] : undefined;
    if (img === undefined || img === null) {
      fail('SCENE_PLATE_PRESENT', `${where}.image`, 'has no decoded PNG; an image with its own dimensions is required');
      return;
    }
    let raster: ReturnType<typeof decodePngBytes>;
    try {
      raster = decodePngBytes(img.bytes, `${where}.image`);
    } catch (err) {
      if (!(err instanceof NotAPngError) && !(err instanceof RasterError)) throw err;
      fail('SCENE_PLATE_PRESENT', `${where}.image`, `${err.message}; a PNG is required`);
      return;
    }
    if (raster.width !== img.width || raster.height !== img.height) fail('SCENE_PLATE_SIZE', `${where}.image`, `decoded ${raster.width}x${raster.height}, declared ${img.width}x${img.height}; the image dimensions must agree`);
    const transparent = raster.data.some((v, k) => k % 4 === 3 && v < 255);
    if (!transparent) {
      if (p.opaque_backdrop !== true) fail('SCENE_PLATE_ALPHA', `${where}.image`, `is opaque in every texel; a layer must use alpha below 255 unless this layer explicitly declares opaque_backdrop: true; A19_OVERLAY_PNGS_HAVE_ALPHA remains enabled`);
      // Core 3.8.0 a19.ts:38-39,64-69: no named rig-spec base plate;
      // both attachment dimensions must meet the stage, which sceneStage makes the canvas.
      else if (img.width < stage.width || img.height < stage.height) fail('SCENE_PLATE_BACKDROP_SIZE', `${where}.image`, `is an opaque backdrop of ${img.width}x${img.height}; width >= ${stage.width} and height >= ${stage.height} (the ${canvas.width}x${canvas.height} canvas stage) are required by rigc A19's size inference; use transparency or a sufficiently sized backdrop`);
    }
  });

  // ---- one rig_scale, one scene idle clock ---------------------------------
  const scales = ready.map((b) => `"${b.id}" ${b.rigScale}`);
  if (new Set(ready.map((b) => b.rigScale)).size > 1) {
    fail('SCENE_RIG_SCALE_AGREES', 'scene.characters', `were built at assemble.rig_scale ${scales.join(', ')} (parts.json's scale_rig_per_source); one rig_scale is required — offsets are canvas px and a character's rig px are canvas px at scale 1, and a character's scale (characters[].scale) sizes it on the canvas but does not make two rig_scales one`);
  }
  const durations = ready.map((b) => b.motion.animations.idle.duration);
  const hasRepeats = scene.characters.some(c => c.idle_repeats !== undefined);
  const clip = scene.animations?.idle;
  const idleDuration = hasRepeats ? clip?.duration ?? 0 : durations[0];
  const sceneIdleRepeat = scene.repeats !== undefined && Object.hasOwn(scene.repeats, 'idle') ? scene.repeats.idle : undefined;
  const sceneIdleClock = sceneIdleRepeat === undefined ? 'scene.animations.idle.duration' : `scene.animations.idle.duration for scene.repeats["idle"]: ${sceneIdleRepeat}`;
  const idleClockFields: string[] = [];
  const importedIdleMismatches: Array<{ field: string; found: number; problem: Problem }> = [];
  if (hasRepeats) scene.characters.forEach((c, i) => {
    if (clip === undefined) {
      if (c.idle_repeats !== undefined) fail('SCENE_REPEAT_IDLE_REQUIRED', 'scene.animations.idle', `is absent for character ${show(c.id)} with idle_repeats ${c.idle_repeats}. Declare the scene idle and its duration`);
      return;
    }
    const idle = byId.get(c.id)?.motion.animations.idle;
    if (idle === undefined) return;
    const count = c.idle_repeats ?? 1;
    const period = idle.duration;
    const field = `scene.characters[${i}].idle_repeats`;
    if (c.idle_repeats !== undefined) idleClockFields.push(`${field} for character ${show(c.id)} implies ${count * period} s (${count} × ${period} s)`);
    if (!Number.isFinite(period) || period <= 0 || !Number.isFinite(idleDuration) || idleDuration <= 0 || compareRepeatDurations(idleDuration, count * period) !== 0) {
      const problem = { code: 'SCENE_REPEAT_DURATION', object: 'scene.animations.idle.duration',
        detail: `is ${idleDuration} s for character ${show(c.id)}. Its ${period} s idle repeated ${count} times requires exactly ${count * period} s (tolerance 0 s)` };
      problems.push(problem);
      importedIdleMismatches.push({ field, found: count * period, problem });
    }
    if (c.idle_repeats !== undefined && idle.loop !== true) {
      fail('SCENE_REPEAT_SOURCE_LOOP_CLOSES', `scene.characters[${i}] motion.json animations.idle`, `loop is ${show(idle.loop)}; repeating requires a closed source idle with loop: true`);
    }
  });
  else if (new Set(durations).size > 1) {
    fail('SCENE_DURATION_AGREES', 'scene.characters', `have idles of ${ready.map((b, i) => `"${b.id}" ${durations[i]} s`).join(', ')}; one idle holds every character's tracks, so one duration is required — rebuild with one motion.duration`);
  }

  const foldedClips = new Map<string, Map<string, SceneAnimation>>();
  const withIdleClockFields: string[] = [];
  for (const [i, c] of scene.characters.entries()) {
    const character = `scene.characters[${i}]`;
    const declarations = c.with_idle ?? {};
    if (c.scale !== 1 && Object.values(declarations).some(count => typeof count === 'number')) {
      fail('SCENE_SCALE_EXACT', `${character}.with_idle`, `character ${show(c.id)} has scale ${c.scale}. with_idle applies at scale 1 only`);
    }
    const b = byId.get(c.id);
    if (b === undefined) continue;
    const animations = animationsOf(b.motion);
    const physicsClips = new Map(physicsOnlyClips(b.motion).map(row => [row.name, row]));
    const clips = new Map<string, SceneAnimation>();
    for (const { name, constraints } of physicsClips.values()) {
      if (!Object.hasOwn(declarations, name)) {
        const count = constraints.length;
        const advice = c.scale === 1
          ? 'Declare its whole-period repeat count to carry it into idle or false to play idle without it'
          : `At scale ${c.scale}, declare false to play idle without it. A repeat count applies at scale 1 only`;
        fail('SCENE_PHYSICS_CLIP_DECLARED', `${character}.with_idle[${JSON.stringify(name)}]`,
          `character ${show(c.id)} carries physics-only clip ${show(name)} keying ${count} physics constraint${count === 1 ? '' : 's'}. ${advice}`);
      }
    }
    for (const [name, count] of Object.entries(declarations)) {
      const object = `${character}.with_idle[${JSON.stringify(name)}]`;
      const source = name !== 'idle' && Object.hasOwn(animations, name) ? animations[name] : undefined;
      const physicsClip = physicsClips.get(name);
      if (source === undefined || physicsClip === undefined) {
        fail('SCENE_PHYSICS_CLIP_ONLY', object, `character ${show(c.id)} ${source === undefined ? 'has no clip beside idle named' : 'has a clip with other timelines or no physics keys named'} ${show(name)}. Name a clip beside idle with only physics-constraint tracks`);
        continue;
      }
      if (count === false || c.scale !== 1) continue;
      const period = physicsClip.duration;
      const foldedDuration = count * period;
      if (Number.isFinite(foldedDuration)) withIdleClockFields.push(`${object} for character ${show(c.id)} implies ${foldedDuration} s (${count} × ${period} s)`);
      const sourceIdle = animations.idle.duration;
      if (!Number.isFinite(foldedDuration) || foldedDuration <= 0 || compareRepeatDurations(idleDuration, foldedDuration) !== 0) {
        const idleField = c.idle_repeats === undefined ? `character ${show(c.id)}'s source idle` : `${character}.idle_repeats: ${c.idle_repeats} (implies ${c.idle_repeats * sourceIdle} s)`;
        const sceneField = clip === undefined ? '' : ` ${sceneIdleClock} declares ${clip.duration} s.`;
        const data: WithIdleDurationData = {
          idle_period: sourceIdle,
          clip_period: period,
          search: { limit: WITH_IDLE_DIAGNOSTIC_COPY_LIMIT, result: searchIdleRepeats(sourceIdle, period) },
        };
        const advice = idleRepeatAdvice(name, data, sceneIdleRepeat === undefined && clip?.duration === sourceIdle);
        const problem: Problem & { data: WithIdleDurationData } = {
          code: 'SCENE_WITH_IDLE_DURATION', object,
          detail: `character ${show(c.id)} clip ${show(name)} at ${count} × ${period} s implies ${foldedDuration} s. The played idle is ${idleDuration} s with ${idleField}.${sceneField} ${advice}`,
          data,
        };
        problems.push(problem);
        continue;
      }
      clips.set(name, source);
    }
    foldedClips.set(c.id, clips);
  }
  for (const mismatch of importedIdleMismatches) {
    const opts = [
      ...(sceneIdleRepeat === undefined ? [] : [`${sceneIdleClock} declares ${idleDuration} s`]),
      ...withIdleClockFields,
    ];
    if (opts.length > 0) mismatch.problem.detail += `. ${mismatch.field} implies ${mismatch.found} s. ${opts.join('. ')}.`;
  }
  idleClockFields.push(...withIdleClockFields);

  // ---- placed bounds --------------------------------------------------------
  const rows: SceneCharacterReport[] = [];
  scene.characters.forEach((c, i) => {
    const b = byId.get(c.id);
    if (b === undefined) return;
    const s = c.scale;
    const placed = calculatePlacement(c, i, b.artBox, canvas);
    const { bounds, overflow } = placed;
    const where = `scene.characters[${i}] "${c.id}"`;
    const placement = describePlacement(c, b.artBox, bounds);
    let clippedBounds: SceneCharacterReport['clipped_bounds'];
    if (c.canvas_clip === true) {
      if (placed.clip === 'nonfinite') {
        problems.push(placed.problem);
      } else if (placed.clip === 'unused') {
        fail('SCENE_CHARACTER_CLIP_UNUSED', where, `${placement}, entirely within the ${canvas.width}x${canvas.height} canvas; canvas_clip requires overflow past at least one edge`);
      } else if (placed.clip === 'empty') {
        fail('SCENE_CHARACTER_CLIP_EMPTY', where, `${placement}; canvas_clip requires positive intersection width and height on the ${canvas.width}x${canvas.height} canvas`);
      } else {
        clippedBounds = placed.clippedBounds;
      }
    } else if (overflow) {
      fail(
        'SCENE_CHARACTER_INSIDE_CANVAS',
        where,
        `${placement}, which leaves the ${canvas.width}x${canvas.height} canvas; 0 <= x0, 0 <= y0, x1 <= ${canvas.width} and y1 <= ${canvas.height} are required`,
      );
    }
    problems.push(...scaleProblems(c, b));
    const shift = rootShift(b.rig.skeleton, stage, c.offset, s);
    const pivot = pivots.get(c.id);
    rows.push({
      id: c.id,
      build: c.build,
      offset: [...c.offset],
      ...(s === 1 ? {} : { scale: s }),
      rig_size: [...b.rigSize],
      rig_scale: b.rigScale,
      bounds,
      ...(clippedBounds === undefined ? {} : { canvas_clip: true, clipped_bounds: clippedBounds }),
      ...(pivot === undefined ? {} : { placement_pivot: pivot.name }),
      shift,
      shifted: {
        bones: b.rig.bones.filter((x) => x.parent === ROOT_BONE).map((x) => prefixed(c.id, x.name)),
        root_regions: b.rig.slots.filter((s) => s.bone === ROOT_BONE && Object.values(b.rig.skins.default[s.name] ?? {}).some((a) => !('weights' in a))).map((s) => prefixed(c.id, s.name)),
        root_weights: Object.values(b.rig.skins.default).flatMap((atts) => Object.values(atts)).reduce((n, a) => n + ('weights' in a ? a.weights.flat().filter((w) => w.bone === ROOT_BONE).length : 0), 0),
      },
      bones: b.rig.bones.length - 1 + (pivot === undefined ? 0 : 1) + (pivot?.rootBinding === undefined ? 0 : 1),
      slots: b.rig.slots.length,
      tracks: b.motion.animations.idle.tracks.length,
      constraints: b.rig.constraints?.length ?? 0,
      idle_duration: b.motion.animations.idle.duration,
      ...(c.idle_repeats === undefined ? {} : { idle_repeats: c.idle_repeats }),
      ...(c.with_idle === undefined ? {} : { with_idle: { ...c.with_idle } }),
      ...(b.accepted.length === 0 ? {} : { accepted: [...b.accepted] }),
    });
  });

  // ---- the order ------------------------------------------------------------
  const slotsOf = new Map(ready.map((b) => [b.id, b.rig.slots.map((s) => s.name)]));
  const explicit = new Map<string, number>();
  const idAt = new Map<string, number>();
  const layerAt = new Map<string, number>();
  scene.order.forEach((e, i) => {
    const at = `scene.order[${i}]`;
    const isCharOrSlot = ids.includes(e) || (e.includes(PREFIX_SEP) && ids.includes(e.slice(0, e.indexOf(PREFIX_SEP))));
    if (layerNames.has(e) && !(refusedLayerNames.has(e) && isCharOrSlot)) {
      const first = layerAt.get(e);
      if (first !== undefined) fail('SCENE_ORDER_ONCE', at, `names the plate ${show(e)} again (first at scene.order[${first}]); every plate slot is drawn exactly once`);
      else layerAt.set(e, i);
      return;
    }
    const cut = e.indexOf(PREFIX_SEP);
    if (cut < 0) {
      if (!ids.includes(e)) {
        fail('SCENE_ORDER_RESOLVES', at, `is "${e}", which names no character; the ids are ${ids.map((x) => `"${x}"`).join(', ')}, and a slot is written "<id>${PREFIX_SEP}<slot>"`);
        return;
      }
      const first = idAt.get(e);
      if (first !== undefined) fail('SCENE_ORDER_ONCE', at, `names the character "${e}" again (first at scene.order[${first}]); its slots would be drawn twice — each slot is drawn exactly once`);
      else idAt.set(e, i);
      return;
    }
    const id = e.slice(0, cut);
    const slot = e.slice(cut + 1);
    if (!ids.includes(id)) {
      fail('SCENE_ORDER_RESOLVES', at, `is "${e}", whose id "${id}" names no character; the ids are ${ids.map((x) => `"${x}"`).join(', ')}`);
      return;
    }
    const own = slotsOf.get(id);
    if (own === undefined) return;
    if (!own.includes(slot)) {
      if (layerNames.has(e) && generatedBones.has(e)) return; // The plate collision already names this entry.
      fail('SCENE_ORDER_RESOLVES', at, `is "${e}"; character "${id}" has no slot "${slot}" — its slots are ${own.map((s) => `"${s}"`).join(', ')}`);
      return;
    }
    const first = explicit.get(e);
    if (first !== undefined) fail('SCENE_ORDER_ONCE', at, `names the slot "${e}" again (first at scene.order[${first}]); each slot is drawn exactly once`);
    else explicit.set(e, i);
  });
  for (const id of ids) {
    const own = slotsOf.get(id);
    if (own === undefined || idAt.has(id)) continue;
    const missing = own.filter((s) => !explicit.has(prefixed(id, s)));
    if (missing.length > 0) {
      fail('SCENE_ORDER_COMPLETE', `scene.order (character "${id}")`, `names ${missing.length} of the ${own.length} slot(s) of "${id}" nowhere: ${missing.map((s) => `"${prefixed(id, s)}"`).join(', ')}; every slot is drawn exactly once — name "${id}" (its remaining slots, in its own order) or each slot`);
    }
  }
  for (const p of layers) if (!refusedLayerNames.has(p.name) && !layerAt.has(p.name)) fail('SCENE_ORDER_COMPLETE', 'scene.order', `names plate ${show(p.name)} nowhere; every plate slot is drawn exactly once`);
  const drawn: string[] = [];
  for (const e of scene.order) {
    if (layerNames.has(e)) { drawn.push(e); continue; }
    if (e.includes(PREFIX_SEP)) {
      if (explicit.has(e)) drawn.push(e);
      continue;
    }
    for (const s of slotsOf.get(e) ?? []) if (!explicit.has(prefixed(e, s))) drawn.push(prefixed(e, s));
  }

  // ---- names: within a character, every name its own ------------------------
  const bonesOf = new Map(ready.map((b) => [b.id, new Set(b.rig.bones.map((x) => x.name))]));
  const owners = (name: string, own: string): string[] => ready.filter((b) => b.id !== own && (bonesOf.get(b.id)?.has(name) ?? false)).map((b) => b.id);
  const ownBone = (id: string, name: unknown, where: string): void => {
    if (typeof name !== 'string') {
      fail('SCENE_NAME_RESOLVES', where, `is ${show(name)}; a bone name is required`);
      return;
    }
    if (bonesOf.get(id)?.has(name) ?? false) return;
    const other = owners(name, id);
    if (other.length > 0) {
      fail('SCENE_NAME_PREFIXED', where, `names the bone "${name}", which character "${id}" does not declare and ${other.map((x) => `"${x}"`).join(', ')} does${other.length > 1 ? ' each' : ''}; a name crosses characters only with its prefix — ${other.map((x) => `"${prefixed(x, name)}"`).join(' or ')} — and a build's constraint may name only its own bones`);
    } else fail('SCENE_NAME_RESOLVES', where, `names the bone "${name}", which no character of the scene declares`);
  };
  const physicsOf = new Map(ready.map((b) => [b.id, new Set((b.rig.constraints ?? []).filter((c) => c.type === 'physics' && typeof c.name === 'string').map((c) => String(c.name)))]));
  const physicsOwners = (name: string, own: string): string[] => ready.filter((b) => b.id !== own && (physicsOf.get(b.id)?.has(name) ?? false)).map((b) => b.id);
  const ownPhysics = (id: string, name: unknown, where: string): void => {
    if (typeof name !== 'string' || name === '') {
      fail('SCENE_NAME_RESOLVES', where, `is ${show(name)}; a physics constraint name is required`);
      return;
    }
    if (physicsOf.get(id)?.has(name) ?? false) return;
    const other = physicsOwners(name, id);
    if (other.length > 0) {
      fail('SCENE_NAME_PREFIXED', where, `names the physics constraint "${name}", which character "${id}" does not declare and ${other.map((x) => `"${x}"`).join(', ')} does${other.length > 1 ? ' each' : ''}; a name crosses characters only with its prefix — ${other.map((x) => `"${prefixed(x, name)}"`).join(' or ')} — and a build's track may name only its own physics constraints`);
    } else fail('SCENE_NAME_RESOLVES', where, `names the physics constraint "${name}", which no character of the scene declares`);
  };
  // A generated pivot must not resolve an undeclared source bone reference.
  // Group members can also be slots or physics constraints, depending on the property.
  const sceneBoneGroups = new Set<string>();
  if (pivots.size > 0) for (const clip of Object.values(scene.animations ?? {})) for (const track of clip.tracks) {
    if (track.group !== undefined && isSceneBoneProperty(track.property)) sceneBoneGroups.add(track.group);
  }
  for (const b of ready) if (pivots.has(b.id) && !bonesOf.get(b.id)?.has(PLACEMENT_BONE)) {
    const check = (name: unknown, where: string): void => {
      if (name === PLACEMENT_BONE) ownBone(b.id, name, `character "${b.id}" ${where}`);
    };
    for (const [i, bone] of b.rig.bones.entries()) check(bone.parent, `rig.json bones[${i}].parent`);
    for (const [i, slot] of b.rig.slots.entries()) check(slot.bone, `rig.json slots[${i}].bone`);
    for (const [slot, atts] of Object.entries(b.rig.skins.default)) for (const [name, att] of Object.entries(atts)) {
      if ('weights' in att && att.weights.some(vertex => vertex.some(weight => weight.bone === PLACEMENT_BONE))) {
        check(PLACEMENT_BONE, `rig.json skins.default.${slot}.${name}.weights`);
      }
    }
    const boneGroups = new Set(Object.keys(b.motion.groups).filter(group => sceneBoneGroups.has(prefixed(b.id, group))));
    for (const [name, anim] of Object.entries(animationsOf(b.motion))) for (const [i, track] of anim.tracks.entries()) {
      check(track.bone, `motion.json animations.${name}.tracks[${i}].bone`);
      if (track.group !== undefined && isSceneBoneProperty(track.property)) boneGroups.add(track.group);
    }
    for (const group of boneGroups) {
      if (sourceGroup(b.motion, group)?.includes(PLACEMENT_BONE)) check(PLACEMENT_BONE, `motion.json groups.${group}`);
    }
  }
  for (const b of ready) {
    (b.rig.constraints ?? []).forEach((con, k) => {
      const type = con.type as keyof typeof CONSTRAINT_BONE_FIELDS;
      const where = `character "${b.id}" rig.json constraints[${k}] (${String(con.type)} "${String(con.name)}")`;
      for (const [field, arity] of CONSTRAINT_BONE_FIELDS[type] ?? []) {
        if (!(field in con)) continue;
        const v = con[field];
        if (arity === 'one') ownBone(b.id, v, `${where}.${field}`);
        else if (Array.isArray(v)) v.forEach((n, j) => ownBone(b.id, n, `${where}.${field}[${j}]`));
        else ownBone(b.id, v, `${where}.${field}`);
      }
      if (type === 'path' && typeof con.slot === 'string' && !(slotsOf.get(b.id) ?? []).includes(con.slot)) {
        fail('SCENE_NAME_RESOLVES', `${where}.slot`, `names the slot "${con.slot}", which character "${b.id}" does not declare`);
      }
    });
    (b.rig.stops ?? []).forEach((st, k) => {
      const where = `character "${b.id}" rig.json stops[${k}] (stop "${String(st.chain)}")`;
      st.links.forEach((n, j) => ownBone(b.id, n, `${where}.links[${j}]`));
      ownBone(b.id, st.against, `${where}.against`);
    });
    for (const [k, d] of (b.rig.invariants?.detached ?? []).entries()) {
      ownBone(b.id, d.bone, `character "${b.id}" rig.json invariants.detached[${k}].bone`);
      ownBone(b.id, d.notUnder, `character "${b.id}" rig.json invariants.detached[${k}].notUnder`);
    }
    for (const [k, ax] of (b.rig.invariants?.axes ?? []).entries()) {
      ax.through.forEach((n, j) => ownBone(b.id, n, `character "${b.id}" rig.json invariants.axes[${k}].through[${j}]`));
      ax.bones.forEach((n, j) => ownBone(b.id, n, `character "${b.id}" rig.json invariants.axes[${k}].bones[${j}]`));
    }
  }
  // Turn names are resolved before any output or call to Core, including map keys.
  for (const b of ready) {
    const anims = animationsOf(b.motion);
    const missing = (where: string, detail: string): void => { fail('SCENE_NAME_RESOLVES', `character "${b.id}" ${where}`, detail); };
    for (const [name, anim] of Object.entries(anims)) {
      for (const [i, tr] of anim.tracks.entries()) {
        const t = tr as unknown as Record<string, unknown>;
        if ('physics' in t) ownPhysics(b.id, t.physics, `character "${b.id}" motion.json animations.${name}.tracks[${i}].physics`);
        const group = typeof t.group === 'string' ? sourceGroup(b.motion, t.group) : undefined;
        if (typeof t.group === 'string' && group === undefined) {
          missing(`motion.json animations.${name}.tracks[${i}].group`, `names ${show(t.group)}; an explicitly declared group of this character is required`);
        }
        const members = typeof t.bone === 'string' ? [t.bone] : typeof t.physics === 'string' ? [t.physics] : group;
        for (const [j, key] of (t.keys as Array<Record<string, unknown>>).entries()) {
          const at = `motion.json animations.${name}.tracks[${i}].keys[${j}]`;
          const maps: Array<[string, unknown]> = [['v', key.v], ['derive.depth', isRecord(key.derive) ? key.derive.depth : undefined]];
          for (const [field, map] of maps) if (isRecord(map)) for (const member of Object.keys(map)) {
            if ('physics' in t) ownPhysics(b.id, member, `character "${b.id}" ${at}.${field}.${member}`);
            else ownBone(b.id, member, `character "${b.id}" ${at}.${field}.${member}`);
            if (members === undefined || !members.includes(member)) missing(`${at}.${field}.${member}`, `names "${member}", which is not a member of this track's target; a named member of that target is required`);
          }
        }
      }
      for (const [i, d] of (anim.deform ?? []).entries()) {
        const at = `motion.json animations.${name}.deform[${i}]`;
        if (d.skin !== undefined && d.skin !== 'default') missing(`${at}.skin`, `names ${show(d.skin)}; the composed rig shares only the default skin`);
        if (!(slotsOf.get(b.id) ?? []).includes(d.slot)) missing(`${at}.slot`, `names "${d.slot}", which this character does not declare`);
        const skin = b.rig.skins.default;
        const attachments = Object.hasOwn(skin, d.slot) ? skin[d.slot] : undefined;
        if (attachments === undefined || !Object.hasOwn(attachments, d.attachment) || attachments[d.attachment] === undefined) {
          missing(`${at}.attachment`, `names "${d.attachment}" on slot "${d.slot}", which this character's default skin does not hold`);
        }
      }
    }
    for (const [i, entry] of (b.rig.invariants?.deformMayFold ?? []).entries()) {
      if (!(slotsOf.get(b.id) ?? []).includes(entry.slot)) missing(`rig.json invariants.deformMayFold[${i}].slot`, `names ${show(entry.slot)}, which this character does not declare`);
    }
    for (const [i, combination] of (b.rig.invariants?.deformSliderCombinations ?? []).entries()) {
      for (const [j, { slider }] of combination.inputs.entries()) {
        if (!(b.rig.constraints ?? []).some(con => con.type === 'slider' && con.name === slider)) {
          missing(`rig.json invariants.deformSliderCombinations[${i}].inputs[${j}].slider`, `names ${show(slider)}; this character must declare a slider constraint with that name`);
        }
      }
    }
    for (const [i, con] of (b.rig.constraints ?? []).entries()) if (con.type === 'slider') {
      if (typeof con.animation !== 'string' || !Object.hasOwn(anims, con.animation)) missing(`rig.json constraints[${i}].animation`, `names ${show(con.animation)}, which this character's motion does not declare; an animation of its own is required`);
    }
  }
  // The root is shared: a character that drives it would move every character.
  for (const b of ready) {
    const where = `character "${b.id}"`;
    for (const [an, anim] of Object.entries(animationsOf(b.motion))) anim.tracks.forEach((t, k) => {
      const tr = t as unknown as Record<string, unknown>;
      const members = typeof tr.group === 'string' ? sourceGroup(b.motion, tr.group) ?? [] : [];
      if (tr.bone === ROOT_BONE || members.includes(ROOT_BONE)) {
        fail('SCENE_ROOT_SHARED', `${where} motion.json animations.${an}.tracks[${k}]`, `keys "${ROOT_BONE}"${typeof tr.group === 'string' ? ` through the group "${tr.group}"` : ''} (${String(tr.property)}); the scene's root is shared by every character, so a key on it would move them all — key a bone of the character's own`);
      }
    });
    (b.rig.constraints ?? []).forEach((con, k) => {
      const named = (CONSTRAINT_BONE_FIELDS[con.type as keyof typeof CONSTRAINT_BONE_FIELDS] ?? []).flatMap(([field]) => {
        const v = con[field];
        return Array.isArray(v) ? v : [v];
      });
      if (named.includes(ROOT_BONE)) fail('SCENE_ROOT_SHARED', `${where} rig.json constraints[${k}] (${String(con.type)} "${String(con.name)}")`, `names "${ROOT_BONE}", which the scene shares by every character; a constraint on it, or following it, would reach every character — name a bone of the character's own`);
    });
    (b.rig.stops ?? []).forEach((st, k) => {
      if ([...st.links, st.against].includes(ROOT_BONE)) {
        fail('SCENE_ROOT_SHARED', `${where} rig.json stops[${k}] (stop "${String(st.chain)}")`, `names "${ROOT_BONE}", which the scene shares by every character; a stop on it, or against it, would reach every character — name a bone of the character's own`);
      }
    });
  }
  const whys = [...new Set(ready.map((b) => b.rig.invariants?.idleDrivesMeshes?.why).filter((w): w is string => w !== undefined))];
  if (whys.length > 1) {
    fail('SCENE_INVARIANT_AGREES', 'invariants.idleDrivesMeshes', `is declared with ${whys.length} different whys across the characters (${whys.map(show).join(', ')}); the composed rig declares it once, so one why is required`);
  }

  // ---- image names ------------------------------------------------------------
  const taken = new Map<string, string>();
  if (scene.plate !== null) taken.set(PLATE_IMAGE, 'the plate');
  layers.forEach((p, i) => taken.set(plateImageName(i), `plate ${show(p.name)}`));
  for (const b of ready) {
    for (const [file] of b.images) {
      const n = imageName(b.id, file);
      const who = taken.get(n);
      if (who !== undefined) fail('SCENE_IMAGE_NAME_FREE', `character "${b.id}" image "${file}"`, `composes to the image "${n}", which ${who} already takes; rig-c names an atlas region by its PNG's basename, so two files may not share one — rename an id`);
      else taken.set(n, `character "${b.id}" image "${file}"`);
    }
  }
  if (requirements !== null) problems.push(...requirementPrefixProblems(requirements, ready, scene.plate !== null, [...layerNames]));
  refuseIfAny(problems);

  // Preserve findings from the placement and order passes before refusing
  // numeric inputs that escaped their comparisons or unreported failed reads.
  for (const key of ['width', 'height'] as const) {
    const value = canvas[key];
    if (!Number.isInteger(value) || value < 1) fail('SCENE_FIELD_TYPE', `scene.canvas.${key}`, `is ${value}; a positive integer of canvas px is required`);
  }
  scene.characters.forEach((c, i) => {
    const where = `scene.characters[${i}]`;
    const [x, y] = c.offset;
    if (!Number.isFinite(x) || !Number.isFinite(y)) fail('SCENE_FIELD_TYPE', `${where}.offset`, `is [${x}, ${y}]; two finite numbers of canvas px are required`);
    if (!Number.isFinite(c.scale) || c.scale <= 0) fail('SCENE_FIELD_TYPE', `${where}.scale`, `is ${c.scale}; a positive finite number is required`);
    if (!byId.has(c.id)) fail('SCENE_BUILD_PRESENT', where, `has no loaded build for character ${show(c.id)}; a character build is required`);
  });
  if (scene.plate !== null && plate === null) {
    fail('SCENE_PLATE_PRESENT', `scene.plate.image (${scene.plate.image})`, 'has no decoded PNG; a PNG of the canvas size is required');
  }
  refuseIfAny(problems);

  const name = ids.join('+');
  const boneName = (id: string, n: string): string => n === ROOT_BONE ? n : prefixed(id, n);
  const { rig, images, characterManifests, meshReport } = composeSceneRig(
    { scene, name, stage, ready, byId, pivots, drawn, whys, plate, plateLayers },
    { PLATE, PLATE_IMAGE, OFFSET_PLACES, prefixed, boneName, imageName, plateImageName, isRecord,
      rootShift, scaledBy, scaledConstraint, scaledStop, sliderInputIsLength },
  );
  const { motion, repeatSeams } = composeSceneMotion(
    { name, characters: scene.characters, ready, byId, idleDuration, foldedClips, verifyRepeatSource },
    { prefixed, boneName, isRecord, animationsOf, scaledBy, scaledTrack },
  );
  const { groups } = motion;

  if (scene.animations !== undefined) {
    const declaredBones = new Set(rig.bones.map(bone => bone.name));
    const undeclaredPivots = new Map<string, string>();
    for (const c of scene.characters) {
      const bone = prefixed(c.id, PLACEMENT_BONE);
      if (c.placement_pivot !== true && !declaredBones.has(bone)) undeclaredPivots.set(bone, c.id);
    }
    for (const [animation, clip] of Object.entries(scene.animations)) for (const [i, track] of clip.tracks.entries()) {
      const group = track.group;
      const members = group !== undefined && isSceneBoneProperty(track.property) && Object.hasOwn(groups, group) ? groups[group] : [];
      const targets = track.bone === undefined ? members : [track.bone];
      for (const bone of new Set(targets)) {
        const id = undeclaredPivots.get(bone);
        if (id === undefined) continue;
        const via = group === undefined ? '' : ` through group ${show(group)}`;
        fail('SCENE_PIVOT_DECLARED', `scene.animations.${animation}.tracks[${i}]`,
          `keys bone ${show(bone)}${via}; declare "placement_pivot": true on character ${show(id)}`);
      }
    }
    refuseIfAny(problems);
  }
  let sceneAnimations = scene.animations;
  let sceneCamera: ResolvedSceneCamera | undefined;
  let sceneChannels: SceneChannelAudit | undefined;
  try {
    if (scene.repeats !== undefined) {
      const repeated = repeatSceneAnimations(scene.animations, motion.groups, scene.repeats, repeatSeams);
      if (scene.animations !== undefined) sceneAnimations = repeated;
    }
    if (sceneAnimations !== undefined || pivots.size > 0) sceneChannels = mergeSceneAnimations(rig, motion, sceneAnimations ?? {}, [...pivots.values()]);
    if (scene.camera !== undefined) sceneCamera = resolveSceneCamera(scene.camera, motion, scene.repeats);
  } catch (err) {
    if (!(err instanceof PartsError) || sceneIdleRepeat === undefined || idleClockFields.length === 0) throw err;
    throw new PartsError(err.problems.map(problem => {
      if (!['SCENE_REPEAT_DURATION', 'SCENE_CAMERA_TRACK', 'SCENE_DURATION_AGREES'].includes(problem.code) ||
        !['scene.animations.idle', 'scene.animations["idle"]', 'scene.camera.tracks["idle"]', 'scene.repeats["idle"]'].some(field => problem.object.startsWith(field))) return problem;
      return { ...problem, detail: `${problem.detail} ${idleClockFields.join('. ')}.` };
    }));
  }
  if (sceneCamera !== undefined) {
    for (const [name, track] of sceneCamera.tracks) for (const key of track.keys) {
      if (cameraViewport(stage, key) === null) fail('SCENE_CAMERA_TRACK', `scene.camera.tracks[${show(name)}]`,
        `key at ${key.t} s has pan ${show(key.pan)} and zoom ${key.zoom}; a finite, positive, noncollapsed view is required`);
    }
    refuseIfAny(problems);
  }

  const report: SceneReport = {
    spec: SCENE_REPORT_SPEC,
    scene: scene.path,
    canvas: { ...canvas },
    rig_name: name,
    pack_mode: { page_edges: mode.pageEdges, pack_shape: mode.packShape, ...(pageSize === undefined ? {} : { page_size: pageSize }) },
    plate: scene.plate === null || plate === null ? null : { image: scene.plate.image, provenance: scene.plate.provenance, note: scene.plate.note, bone: PLATE, slot: PLATE, size: [plate.width, plate.height], sha256: createHash('sha256').update(plate.bytes).digest('hex'), judged_by: 'nothing' },
    ...(scene.plates === undefined ? {} : { plates: layers.map((p, i) => {
      const img = plateLayers[i] as PlateImage;
      return { name: p.name, image: p.image, provenance: p.provenance, note: p.note, at: [...p.at] as [number, number], opaque_backdrop: p.opaque_backdrop === true, bone: p.name, slot: p.name, size: [img.width, img.height] as [number, number], sha256: createHash('sha256').update(img.bytes).digest('hex'), judged_by: 'nothing' as const };
    }) }),
    characters: rows,
    order: { declared: [...scene.order], slots: rig.slots.map((s) => s.name), judged_by: 'nothing' },
    idle_duration: idleDuration,
    scene_driven: sceneDrivenTakes(motion, sceneAnimations, sceneCamera),
    ...(scene.repeats === undefined ? {} : { repeats: { ...scene.repeats } }),
  };
  return {
    rig, motion, images, report, repeatSeams, characterManifests,
    ...(meshReport === undefined ? {} : { meshReport }),
    ...(sceneAnimations === undefined ? {} : { sceneAnimations }),
    ...(sceneCamera === undefined ? {} : { sceneCamera }),
    ...(sceneChannels === undefined ? {} : { sceneChannels }),
  };
}

/**
 * `SCENE_NAME_PREFIXED` for a `--requirements` file read against the composed
 * rig: a bone, constraint, slot or attachment the file names that the composed
 * rig does not hold, but that some character holds under that bare name, is
 * refused naming the prefixed names it could have meant. Any other miss is
 * left to `check`'s own `REQUIREMENTS_RESOLVES`, which names it in its words.
 */
export function requirementPrefixProblems(file: RequirementsFile, builds: readonly CharacterBuild[], plate: boolean, plates: readonly string[] = []): Problem[] {
  return checkRequirementPrefixes({ ROOT_BONE, PLATE, prefixed }, file, builds, plate, plates);
}

/**
 * Every name in a composed rig and motion that is neither `root`, the plate's
 * (when `plate`), nor prefixed by one of `ids` — the grep the prefix-totality
 * control runs over what `compose` wrote. Each entry is `<where> "<name>"`.
 * Images are held to `<id>.` the same way.
 */
export function unprefixedNames(rig: RigSpec, motion: MotionSpec, ids: readonly string[], plate: boolean, plates: readonly string[] = [], sceneAnimations: readonly string[] = []): string[] {
  return findUnprefixedNames({ ROOT_BONE, CONSTRAINT_BONE_FIELDS, PREFIX_SEP, IMAGE_SEP, PLATE, PLATE_IMAGE, plateImageName, isRecord, show, animationsOf }, rig, motion, ids, plate, plates, sceneAnimations);
}

// ---------------------------------------------------------------------------
// the stage
// ---------------------------------------------------------------------------

function readSceneComposition(scene: SceneFile, mode: PackMode, accept: readonly string[], checkBuilds: boolean, requirementsPath?: string, verifyRepeatSource?: (build: CharacterBuild, object: string) => void) {
  const problems: Problem[] = acceptProblems(accept, '--accept');
  const builds = scene.characters.map((c) => readCharacterBuild(c, problems, accept, checkBuilds));
  let plate: PlateImage | null = null;
  if (scene.plate !== null) {
    const ledger = readEditorReceipts(scene.plate.editor_receipts, scene.path, 'scene.plate.editor_receipts', 'scene file');
    const receiptCodes: Readonly<Record<string, string>> = {
      ASSEMBLE_EDITOR_RECEIPT_FILE: 'SCENE_EDITOR_RECEIPT_FILE',
      ASSEMBLE_EDITOR_RECEIPT_SHA256: 'SCENE_EDITOR_RECEIPT_SHA256',
      ASSEMBLE_EDITOR_RECEIPT_MISSING: 'SCENE_EDITOR_RECEIPT_MISSING',
    };
    const receiptProblems = [...ledger.problems, ...missingReceipts(ledger, [{ object: 'scene.plate.image', path: scene.plate.imagePath }])];
    problems.push(...receiptProblems.map((problem) => ({ ...problem, code: receiptCodes[problem.code] ?? problem.code })));
    const where = `scene.plate.image (${scene.plate.image})`;
    if (!existsSync(scene.plate.imagePath)) problems.push({ code: 'SCENE_PLATE_PRESENT', object: where, detail: `${scene.plate.imagePath} does not exist; a PNG of the canvas's size is required` });
    else {
      try {
        const bytes = new Uint8Array(readFileSync(scene.plate.imagePath));
        const r = decodePngBytes(bytes, scene.plate.imagePath);
        plate = { bytes, width: r.width, height: r.height };
      } catch (err) {
        problems.push({ code: 'SCENE_PLATE_PRESENT', object: where, detail: `${(err as Error).message}; a PNG is required` });
      }
    }
  }
  const plateLayers = (scene.plates ?? []).map((p, i): PlateImage | null => {
    const where = `scene.plates[${i}]`;
    const ledger = readEditorReceipts(p.editor_receipts, scene.path, `${where}.editor_receipts`, 'scene file');
    const codes: Readonly<Record<string, string>> = { ASSEMBLE_EDITOR_RECEIPT_FILE: 'SCENE_EDITOR_RECEIPT_FILE', ASSEMBLE_EDITOR_RECEIPT_SHA256: 'SCENE_EDITOR_RECEIPT_SHA256', ASSEMBLE_EDITOR_RECEIPT_MISSING: 'SCENE_EDITOR_RECEIPT_MISSING' };
    problems.push(...[...ledger.problems, ...missingReceipts(ledger, [{ object: `${where}.image`, path: p.imagePath }])].map(problem => ({ ...problem, code: codes[problem.code] ?? problem.code })));
    try {
      const bytes = new Uint8Array(readFileSync(p.imagePath));
      const r = decodePngBytes(bytes, `${where}.image`);
      return { bytes, width: r.width, height: r.height };
    } catch (err) {
      problems.push({ code: 'SCENE_PLATE_PRESENT', object: `${where}.image (${p.image})`, detail: `${(err as Error).message}; a PNG is required` });
      return null;
    }
  });
  let req: RequirementsFile | null = null;
  if (requirementsPath !== undefined) {
    try {
      req = readRequirements(requirementsPath);
    } catch (err) {
      if (!(err instanceof PartsError)) throw err;
      problems.push(...err.problems);
    }
  }
  const composed = composeScene(scene, builds, plate, problems, mode, req, plateLayers, verifyRepeatSource);
  return { builds, plate, plateLayers, composed };
}

/** Read the declared composition before character checks. The diagnostic gates its own scratch candidate. */
export function readSceneForClipStretch(scenePath: string, mode: PackMode):
  Pick<ComposedScene, 'rig' | 'motion' | 'images'> & { explicitlyPlayed: ReadonlySet<string> } {
  const scene = loadScene(scenePath);
  const { composed: { rig, motion, images } } = readSceneComposition(scene, mode, [], false);
  const explicitlyPlayed = new Set([...Object.keys(scene.animations ?? {}), ...Object.keys(scene.camera?.tracks ?? {})]);
  for (const character of scene.characters) {
    for (const clip of Object.keys(character.with_idle ?? {})) explicitlyPlayed.add(prefixed(character.id, clip));
  }
  return { rig, motion, images, explicitlyPlayed };
}

/**
 * Everything before the compose gate: read the scene, every character's
 * checked build (with `compose --accept`, issue #203), plates and requirements,
 * then compose the scene and bind the inputs in the run record.
 */
export function composeFromFiles(scenePath: string, requirementsPath?: string, mode: PackMode = { pageEdges: DEFAULT_PAGE_EDGES, packShape: DEFAULT_PACK_SHAPE }, accept: readonly string[] = [], verifyRepeatSource?: (build: CharacterBuild, object: string) => void): ComposedScene & { runRecord: ComposeRun } {
  return composeLoadedScene(loadScene(scenePath), scenePath, mode, accept, requirementsPath, verifyRepeatSource);
}

function composeLoadedScene(scene: SceneFile, scenePath: string, mode: PackMode, accept: readonly string[], requirementsPath?: string, verifyRepeatSource?: (build: CharacterBuild, object: string) => void): ComposedScene & { runRecord: ComposeRun } {
  const { builds, plate, plateLayers, composed } = readSceneComposition(scene, mode, accept, true, requirementsPath, verifyRepeatSource);
  const runRecord: ComposeRun = {
    spec: COMPOSE_RUN_SPEC,
    parts_version: partsPackage.version,
    scene: { path: scenePath, sha256: scene.sha256 },
    characters: composed.report.characters.map(c => ({
      id: c.id,
      build: c.build,
      files: builds.find(b => b?.id === c.id)!.files,
      ...(c.clipped_bounds === undefined ? {} : { placement: { canvas_clip: true as const, bounds: c.bounds, clipped_bounds: c.clipped_bounds } }),
    }))
      .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    plate: scene.plate === null || plate === null ? null : { path: scene.plate.image, sha256: createHash('sha256').update(plate.bytes).digest('hex') },
    plates: (scene.plates ?? []).map((p, i) => ({ name: p.name, path: p.image, sha256: createHash('sha256').update(plateLayers[i]!.bytes).digest('hex') }))
      .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  };
  return { ...composed, runRecord };
}

export interface ComposeInput {
  scene: string;
  out: string;
  /** The packed builds' `--page-size`; rigc's default when absent (issue #1352). */
  pageSize?: number;
  requirements?: string;
  /** Declared RGBA loop seam bar and warm-up cap for the composed idle render (issue #1590). */
  loopSeam?: LoopSeamRequest;
  /** Render and judge the same frames on the published, gated composed build. */
  motionSeams?: ComposeSeamRequest;
  /** The selected output profile, absent for the full diagnostics (issue #1610). */
  outputProfile?: ComposeRun['output_profile'];
  /** `--accept`: the bars every character's own check may fail and still be composed (issue #203). */
  accept?: readonly string[];
}

export interface ComposeRunners {
  rig: RigcRunner;
  check: RigcRunner;
  checkBin: string;
  /** A directory the gate may stage in; emptied before and after. */
  scratch: string;
}

export type ComposeStage = 'compose' | 'check' | 'motion-seams';

export interface ComposeResult {
  stoppedAt: ComposeStage | null;
  composed: ComposedScene | null;
  check: CheckReport | null;
}

type ComposePreviewWithLoopSeam = ComposeInput & { outputProfile: 'preview'; loopSeam: LoopSeamRequest };
type PreviewRefusalPrinter = (err: PartsError) => void;

/** This combination refuses before the CLI needs to resolve rigc. */
export function isComposePreviewWithLoopSeam(input: ComposeInput): input is ComposePreviewWithLoopSeam {
  return input.outputProfile === 'preview' && input.loopSeam !== undefined;
}

/** Clear prior refusal evidence before prevalidation or a new stage run. */
export function clearComposeRefusal(out: string): void {
  rmSync(join(out, COMPOSE_REFUSAL_FILE), { force: true });
}

/**
 * Load the scene and every build, compose, gate the result through rig-c
 * exactly as `rig` and `build` gate theirs ({@link gateThroughRigc}: `build
 * --profile rig-play --pack`, the compile and the packed pages on disk),
 * write `rig/` and `scene.json` only when that is green, then run `check` over
 * the composed rig (it reads a rig it did not build, #77; `--requirements`
 * forwarded, #93). Lines go to `log` under `[compose]` and `[check]`, as
 * `build` prints its stages. The paths {@link COMPOSE_OWNS} names are cleared
 * first. A crash that is not a refusal is rethrown.
 */
export function composeStage(input: ComposeInput, run: ComposeRunners, log: Log): ComposeResult;
/** CLI preview preflight uses its own refusal printer and needs no rigc runners. */
export function composeStage(input: ComposePreviewWithLoopSeam, run: PreviewRefusalPrinter, log: Log): ComposeResult;
export function composeStage(input: ComposeInput, run: ComposeRunners | PreviewRefusalPrinter, log: Log): ComposeResult {
  // Clear before even option validation: a refused rerun cannot retain an earlier receipt.
  clearComposeRun(input.out);
  clearComposeRefusal(input.out);
  const prefix = (stage: ComposeStage): Log => (line) => log(`[${stage}] ${line}`);
  const say = prefix('compose');
  // Keep the bytes read for parsing, including when parsing or a later gate refuses.
  let source: SceneSource | undefined;
  const readSource = (): SceneSource => source ??= readSceneSource(input.scene);
  const refused = (stage: ComposeStage, err: unknown, composed: ComposedScene | null = null, print?: PreviewRefusalPrinter): ComposeResult => {
    if (!(err instanceof PartsError)) throw err;
    const read = readSource();
    // A preflight refusal can precede the read. Keep it first and explain a missing digest in the same finding stream.
    const refusal = 'problem' in read && !err.problems.includes(read.problem)
      ? new PartsError([...err.problems, read.problem])
      : err;
    const count = refusal.problems.length;
    writeFileSync(join(input.out, COMPOSE_REFUSAL_FILE), rigJsonText({
      spec: COMPOSE_REFUSAL_SPEC,
      parts_version: partsPackage.version,
      scene: { path: input.scene, sha256: 'problem' in read ? null : read.sha256 },
      stage,
      count,
      findings: refusal.problems.map(problem => ({
        code: problem.code,
        object: problem.object,
        detail: problem.detail,
        data: problem.code === 'SCENE_WITH_IDLE_DURATION' && 'data' in problem ? problem.data ?? null : null,
      })),
    }));
    if (stage === 'motion-seams') {
      for (const problem of refusal.problems) say(failLine(problem));
      log('compose: stopped at motion-seams; the composed rig and its check were written');
    } else if (print !== undefined) print(refusal);
    else {
      const p = prefix(stage);
      for (const x of refusal.problems) {
        if (x.code === LOOP_SEAM_BAR_UNMET) log(x.detail);
        else p(failLine(x));
      }
      p(`refused: ${count} problem(s)`);
      log(`compose: stopped at ${stage}; nothing ${stage === 'compose' ? 'was written' : 'after the check was written'}`);
    }
    return { stoppedAt: stage, composed, check: null };
  };
  const pageSize = parsePageSize(input.pageSize);
  mkdirSync(input.out, { recursive: true });
  for (const p of COMPOSE_OWNS) rmSync(join(input.out, p), { recursive: true, force: true });
  if (isComposePreviewWithLoopSeam(input)) {
    const err = new PartsError([{ code: 'COMPOSE_PREVIEW_REQUIRED_CHECK', object: '--loop-seam-bar', detail: COMPOSE_PREVIEW_LOOP_SEAM_DETAIL }]);
    return refused('compose', err, null, typeof run === 'function' ? run : undefined);
  }
  if (typeof run === 'function') throw new Error('composeStage requires rigc runners for this input');
  if (input.motionSeams !== undefined) {
    const version = run.rig(['--version']);
    const found = version.out.trim().split('\n')[0];
    if (version.status !== 0 || found !== COMPOSE_SEAMS_CORE) {
      return refused('compose', new PartsError([{
        code: 'COMPOSE_MOTION_SEAMS_CORE', object: 'rigc --version',
        detail: `exit ${version.status}, printed ${show(found)}; ${COMPOSE_SEAMS_CORE} is required to gate the bound render`,
      }]));
    }
  }
  const mode: PackMode = { pageEdges: DEFAULT_PAGE_EDGES, packShape: DEFAULT_PACK_SHAPE, ...(pageSize === undefined ? {} : { pageSize }) };
  log(`rig-parts compose: ${input.scene} -> ${input.out}, page edges ${mode.pageEdges}, pack shape ${mode.packShape}`);
  let composed: ReturnType<typeof composeFromFiles>;
  try {
    composed = composeLoadedScene(parseScene(readSource()), input.scene, mode, input.accept ?? [], input.requirements, (b, object) => {
      if (b.repeatSource === undefined) throw new Error(`${object}: missing source gate inputs`);
      const [source] = gateThroughRigc(b.images, b.repeatSource, run.rig, run.scratch, null, build => {
        refuseIfAny(sceneRepeatSourceLoopProblems(readFileSync(join(build, 'skeleton.model.json'), 'utf8'), object));
      });
      if (source.status !== 0) refuseIfAny([{
        code: 'COMPOSE_RIGC_GREEN', object,
        detail: `rigc source ${source.label} exited ${source.status}${source.lines.length > 0 ? `: ${source.lines.map(line => line.trim()).join(' | ')}` : ', and it printed nothing'}; exit 0 is required before anything is written, and nothing was`,
      }]);
    });
  } catch (err) {
    return refused('compose', err);
  }
  const r = composed.report;
  r.scene = input.scene;
  const namedPlates = r.plates ?? [];
  const plateClause =
    r.plate !== null && namedPlates.length > 0
      ? `, plate ${r.plate.image} (provenance ${r.plate.provenance}, judged by nothing), ${namedPlates.length} named plate(s): ${namedPlates.map((p) => p.name).join(', ')}`
      : r.plate !== null
        ? `, plate ${r.plate.image} (provenance ${r.plate.provenance}, judged by nothing)`
        : namedPlates.length > 0
          ? `, ${namedPlates.length} named plate(s): ${namedPlates.map((p) => p.name).join(', ')}`
          : ', no plate';
  say(`${r.characters.length} character(s) on a ${r.canvas.width}x${r.canvas.height} canvas, rig "${r.rig_name}"${plateClause}`);
  for (const c of r.characters) {
    const clipped = c.clipped_bounds === undefined ? '' : `; clipped bounds [${c.clipped_bounds.join(', ')}]`;
    say(`  ${c.id}: ${c.build} at offset [${c.offset.join(', ')}], scale ${c.scale ?? 1}, bounds [${c.bounds.join(', ')}], shift [${c.shift.join(', ')}] on ${c.shifted.bones.length} first-level bone(s), ${c.shifted.root_regions.length} region(s) on root and ${c.shifted.root_weights} weight(s) bound to root; ${c.bones} bone(s), ${c.slots} slot(s), ${c.tracks} track(s), ${c.constraints} constraint(s), rig_scale ${c.rig_scale}, idle ${c.idle_duration} s${c.accepted === undefined ? '' : `; its own check FAILED ${c.accepted.join(', ')}, accepted — the scene is for looking, not shipping`}${clipped}`);
    for (const [clip, count] of Object.entries(c.with_idle ?? {})) {
      say(`    ${prefixed(c.id, clip)} ${count === false ? 'plays beside idle only (with_idle: false)' : `carried into idle for ${count} source period${count === 1 ? '' : 's'} and retained beside it`}`);
    }
  }
  say(`  order (declared, judged by nothing): ${r.order.declared.join(', ')} -> ${r.order.slots.length} slot(s), back to front`);
  const texts: Array<[string, string]> = [
    ['rig.json', rigJsonText(composed.rig)],
    ['motion.json', rigJsonText(composed.motion)],
  ];
  const camera = composed.sceneCamera;
  const gated: { camera?: CameraEvidence } = {};
  let gate: ReturnType<typeof gateThroughRigc>;
  try {
    const { sceneAnimations: clips, repeatSeams, sceneChannels } = composed;
    const checkMotion = (build: string): void => {
      refuseIfAny(sceneChannels?.problems ?? []);
      if (clips === undefined && repeatSeams.length === 0) return;
      const modelText = readFileSync(join(build, CAMERA_MODEL), 'utf8');
      refuseIfAny(sceneRepeatCurveProblems(modelText, repeatSeams));
      if (clips !== undefined) refuseIfAny(sceneClipLoopProblems(modelText, clips, r.characters.some(c => c.idle_repeats !== undefined)));
    };
    if (camera === undefined) {
      gate = gateThroughRigc(composed.images, texts, run.rig, run.scratch, mode, clips === undefined && repeatSeams.length === 0 ? undefined : checkMotion);
    } else {
      // Core binds the model to skeleton.json, whose image path is relative
      // to the build. Mirror check's rig/ and check/build/ in gate scratch.
      const scratch = join(run.scratch, 'rig');
      const build = join(run.scratch, 'check', 'build');
      rmSync(run.scratch, { recursive: true, force: true });
      try {
        const packed: RigcRunner = args => run.rig(args.map((arg, i) => args[i - 1] === '--out' ? build : arg));
        gate = gateThroughRigc(composed.images, texts, packed, scratch, mode, () => {
          checkMotion(build);
          gated.camera = measureSceneCamera({ IDLE_FPS, PREFIX_SEP, PLATE, PLATE_IMAGE, plateImageName, show }, build, composed, camera);
        });
      } finally {
        rmSync(run.scratch, { recursive: true, force: true });
      }
    }
  } catch (err) { return refused('compose', err); }
  if (composed.sceneAnimations !== undefined) for (const g of gate) {
    g.lines = g.lines.map(line => sceneBoneContext(line, composed.report.characters.map(c => c.id)));
  }
  for (const g of gate) {
    say(`  rigc ${g.label}: exit ${g.status}`);
    for (const l of g.lines) say(`    ${l.trim()}`);
  }
  const red = gate.filter((g) => g.status !== 0);
  if (red.length > 0) {
    return refused(
      'compose',
      new PartsError(
        red.map((g) => ({
          code: 'COMPOSE_RIGC_GREEN',
          object: `rigc ${g.label}`,
          detail: `exited ${g.status}${g.lines.length > 0 ? `: ${g.lines.map((l) => l.trim()).join(' | ')}` : ', and it printed nothing'}; exit 0 is required before anything is written, and nothing was`,
        })),
      ),
    );
  }
  const rigDir = join(input.out, 'rig');
  mkdirSync(join(rigDir, 'images'), { recursive: true });
  for (const [file, bytes] of composed.images) writeFileSync(join(rigDir, 'images', file), bytes);
  for (const [file, text] of texts) writeFileSync(join(rigDir, file), text);
  if (composed.meshReport !== undefined) writeFileSync(join(rigDir, 'mesh_report.json'), rigJsonText(composed.meshReport));
  const reportPath = join(input.out, SCENE_REPORT_FILE);
  const wroteRig = `wrote ${join(rigDir, 'rig.json')}, motion.json${composed.meshReport === undefined ? '' : ', mesh_report.json'} and ${composed.images.length} image(s) under ${join(rigDir, 'images')}`;
  if (gated.camera === undefined) {
    writeFileSync(reportPath, rigJsonText(r));
    say(`${wroteRig}, and ${reportPath}`);
  }
  const stage = r.characters.some(c => c.canvas_clip === true) ? composed.rig.skeleton : undefined;
  let checkRigc = run.check;
  if (stage !== undefined) {
    const viewport = [stage.x, stage.y, stage.width, stage.height].join(',');
    checkRigc = args => run.check(args[0] === 'render' && !args.includes('--viewport') && !args.includes('--viewport-from')
      ? [...args, '--viewport', viewport]
      : args);
  }
  let cameraBound = false;
  let cameraBindingFailed = false;
  const evidence = gated.camera;
  if (evidence !== undefined) {
    const build = resolve(input.out, 'check', 'build');
    const stock = checkRigc;
    checkRigc = args => {
      const result = stock(args);
      if (result.status !== 0 || args[0] !== 'build' || args[args.indexOf('--out') + 1] !== build) return result;
      cameraBindingFailed = true;
      for (const [file, expected] of evidence.files) {
        const found = packedFileHash(show, build, file);
        if (found !== expected) cameraProblem('SCENE_CAMERA_BACKDROP', 'check/build', `${show(file)} has SHA-256 ${found}; expected ${expected} from the green camera audit`);
      }
      cameraBindingFailed = false;
      cameraBound = true;
      return result;
    };
  }
  const writeCameraReport = (): void => {
    if (evidence === undefined || !cameraBound) return;
    const { repeats, ...base } = r;
    composed.report = { ...base, spec: SCENE_CAMERA_REPORT_SPEC, camera: evidence.report, ...(repeats === undefined ? {} : { repeats }) };
    writeFileSync(reportPath, rigJsonText(composed.report));
    say(`${wroteRig}, and ${reportPath}`);
  };
  const preview = input.outputProfile === 'preview';
  const noExtremes = input.outputProfile !== undefined;
  const checkLog: Log = line => {
    const suffix = input.motionSeams === undefined && line.startsWith(`  ${MOTION_SEAM_LINE}:`) ? `; ${COMPOSE_SEAMS_OFF}` : '';
    log(`[check] ${line}${suffix}`);
  };
  if (noExtremes) {
    const flag = preview ? '--output-profile preview' : '--no-extremes';
    checkLog(`  extremes: SKIP — ${flag} omits the extra diagnostic renders`);
  }
  if (preview) checkLog('  idle diagnostics: SKIP — --output-profile preview omits idle_frames/, contact.png and motion_heat.png');
  let report: CheckReport;
  try {
    report = checkStage({
      rig: rigDir, out: join(input.out, 'check'), pageEdges: mode.pageEdges, packShape: mode.packShape,
      ...(composed.characterManifests.length === 0 ? {} : { characters: composed.characterManifests }),
      ...(pageSize === undefined ? {} : { pageSize }),
      ...(input.requirements === undefined ? {} : { requirements: input.requirements }),
      ...(input.loopSeam === undefined ? {} : { loopSeam: input.loopSeam }),
      ...(noExtremes ? { noExtremes: true } : {}),
      ...(preview ? { previewIdle: true } : {}),
    }, checkRigc, run.checkBin, checkLog);
  } catch (err) {
    if (cameraBindingFailed) {
      for (const p of COMPOSE_OWNS) rmSync(join(input.out, p), { recursive: true, force: true });
      return refused('compose', err);
    }
    writeCameraReport();
    return refused('check', err, composed);
  }
  if (evidence !== undefined && (!cameraBound || report.figures.build.model_sha256 !== evidence.report.model_sha256)) {
    for (const p of COMPOSE_OWNS) rmSync(join(input.out, p), { recursive: true, force: true });
    return refused('compose', new PartsError([{ code: 'SCENE_CAMERA_BACKDROP', object: 'check/build', detail: 'the checked model did not bind to the green camera audit; an exact packed artifact match is required' }]));
  }
  writeCameraReport();
  if (input.motionSeams !== undefined) {
    const request = input.motionSeams;
    const track = camera?.tracks.get(request.animation);
    const viewport = request.viewport;
    const canvas = composed.rig.skeleton;
    const frameView = (time: number, duration: number): Viewport => {
      if (viewport !== undefined) {
        const [x, y, width, height] = viewport;
        return { minX: x, minY: y, maxX: x + width, maxY: y + height, scale: 1, width, height };
      }
      const authored = duration === 0 || time >= duration ? track?.duration ?? 0 : time / duration * (track?.duration ?? 0);
      const view = cameraViewport(canvas, track?.sample(authored) ?? { pan: [0, 0], zoom: 1 });
      if (view === null) throw new PartsError([{ code: 'COMPOSE_MOTION_SEAMS_VIEWPORT', object: request.animation,
        detail: `frame at ${time}s requires a finite, positive view` }]);
      return view;
    };
    try {
      const { animation, fps, frame_count, verdict } = writeComposeSeams(input.out, request, report, frameView);
      say(`  bound motion seams: ${verdict.status} — ${show(animation)} at ${fps} fps, ${frame_count} frame(s), ${verdict.measured} measured, ${verdict.skipped} skipped, ${verdict.failing_frames} failing pair/frame(s); wrote ${join(input.out, COMPOSE_SEAMS_DIR, 'report.json')}`);
    } catch (err) {
      return { ...refused('motion-seams', err, composed), check: report };
    }
  }
  // Issue #203: a character taken with an accepted failing bar never makes the scene green, even when the composed
  // rig's check passes or skips that bar.
  const taken = r.characters.filter((c) => c.accepted !== undefined).map((c) => `"${c.id}" (${(c.accepted as string[]).join(', ')})`);
  const acceptedLine = taken.length === 0 ? '' : `; accepted failing bar(s) of ${taken.join(', ')} — not green, whatever the composed check reads`;
  if (!report.figures.PASS) {
    log(`compose: stopped at check; ${report.problems.length} bar(s) or requirement(s) not met (the composed rig and scene.json are written, as build writes its rig before its check)${acceptedLine}`);
    return { stoppedAt: 'check', composed, check: report };
  }
  if (taken.length > 0) {
    log(`compose: stopped at check; the composed rig's check is PASS${acceptedLine} (the composed rig and scene.json are written; the scene is for looking, not shipping)`);
    return { stoppedAt: 'check', composed, check: report };
  }
  const runRecord = input.outputProfile === undefined ? composed.runRecord : { ...composed.runRecord, output_profile: input.outputProfile };
  writeFileSync(join(input.out, COMPOSE_RUN_FILE), rigJsonText(runRecord));
  const verdict = preview ? 'PREVIEW — checks met;' : noExtremes ? 'NO EXTREMES — checks met;' : 'PASS —';
  log(`compose: ${verdict} ${barsSummary(report.figures.bar_outcomes)}; the packed atlas under ${join(input.out, 'check', 'build')} is the artifact`);
  return { stoppedAt: null, composed, check: report };
}
