import type { EditedParts } from './editedparts.ts';
import { hiddenExtentNameProblems, type HiddenExtentDeclaration } from './hiddenextent.ts';
import { occluderFileProblems, type OccluderDeclaration } from './occluders.ts';
import type { SeamRule } from './seamrule.ts';
import { DEFAULT_PROJECT_RULE, type Ground, type ProjectRule } from './projectrule.ts';
import type { TakeDeclaration } from './takeregion.ts';
import { paintingExtensionProblems, type PaintingExtension } from './paintingextension.ts';
import type { EdgeSplit } from './edgesplit.ts';
import type { DepthConfig } from './depthsheets.ts';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, posix, relative, resolve } from 'node:path';
import { validateBones } from './config-bones.ts';
import { validateCloth } from './config-cloth.ts';
import { motionSeamProblems, type MotionSeamDeclaration } from './motionseams.ts';
import { REQUIREMENTS_SPEC, type RequirementsFile } from './requirements.ts';
import { setupPaintingFilePath } from './setuppainting.ts';
import type { ClothRecipes } from './cloth.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { EditorReceipts } from './editreceipt.ts';
import { isSkeletonName, KEYPOINT_NAMES, type KeypointName, SKELETON_NAMES } from './skeleton.ts';
import type { TurnSpec } from './turn.ts';
import { isRecordKey, type Json, Check, show, isPlainObject } from './config-check.ts';
import {
  type RegionSpec,
  type Generation,
  type SeeThrough,
  type Assemble,
  type BoneEntry,
  type MeshSpec,
  type Motion,
  ANIMATIONS_FROM_SPEC,
  type AnimationsFrom,
  type ConfigConstraint,
  type ConfigStop,
  type Limb,
  type WaistDeclaration,
  ROOT_BONE,
} from './config-model.ts';
import { rawRegionBone } from './config-binding.ts';
import { checkConstraints } from './config-constraints.ts';
import {
  attachedParts,
  hasAlternateFaceSet,
  checkFaceAnimationBand,
  checkAnimationSetKeys,
  type TurnReaders,
  checkTurn,
  checkContourBandCovers,
} from './config-turn.ts';
import { repeatedKeys } from './config-json.ts';
import { rememberControlSkeleton, type ControlPose } from './config-control.ts';
import { checkOccluderFiles, readConfigBytes, readConfigFile } from './config-files.ts';
import {
  checkAssembleRules,
  checkHeadBox,
  checkKeepUnderOccluders,
  checkProposedRigScale,
  checkScene,
} from './config-assembly.ts';
import {
  checkCoverage,
  checkGather,
  checkYieldRefused,
  explicitIslandSlotNames,
  finalLayerPartNames,
  type LimbNames,
} from './config-coverage.ts';
import { bustClearanceDetail } from './config-mesh.ts';
import { type ImageReaders, checkGeneration, checkArmSplit, checkDepthConfig } from './config-image-validation.ts';
import {
  type AssemblySourceReaders,
  checkPaintingExtensions,
  checkEdgeSplits,
  checkRequiredHiddenExtent,
  checkOccluders,
  checkTakeLayers,
  checkEditedParts,
  checkEditorReceipts,
} from './config-assembly-sources.ts';
import { type AssemblyPlanReaders, validateAssemblePlan } from './config-assembly-plan.ts';
import { type AlternateReaders, checkAlternates } from './config-alternates.ts';
import type { MeshShapeReaders } from './config-mesh-shape.ts';
import { type MeshReaders, checkMeshes } from './config-mesh-validation.ts';
import { type LimbReaders, checkLimbs } from './config-limb-validation.ts';
import { type IdleReaders, checkMotion, checkStops } from './config-idle-validation.ts';

export { bustClearanceDetail };
export { cloneConfig, controlSkeletonOf, type ControlPose, type ControlSkeleton } from './config-control.ts';
export * from './config-model.ts';
export { type PartBinding, partBoundBones, turnMovingPartPair, ownableBones, turnRidersByBone, explicitBoneNames } from './config-binding.ts';
export { CONSTRAINT_BONE_FIELDS, CONSTRAINT_FOLLOWS, isDoorKey, constraintForRig, stopForRig } from './config-constraints.ts';
export * from './config-json.ts';
export type { TurnSpec } from './turn.ts';

/**
 * The character config: everything character-specific the CPU stages read,
 * plus the optional blocks for the two GPU stages.
 *
 * One file per character, filled in as the loop runs. What a step requires is
 * what that step reads, and {@link CONFIG_REQUIRES} states it once per loader:
 * the full loader, in front of `rig` and `build`, requires `key`, `assemble`,
 * `bones`, `meshes`, `regions` and `motion`; the early doors, in front of the
 * steps that run before `propose` has drafted the rig, require less.
 * `generation` is read only by the optional image-generation adapter; a
 * character whose painting came from anywhere else leaves it out.
 *
 * 🔒 **Every key is known or refused.** An unknown key is refused by name and
 * so is a missing one — a config that half-loads is a rig nobody can reason
 * about. There are two open doors, and both lead nowhere — nothing reads what
 * stands behind them. Annotation: `note`, and any key ending in `_note`, may
 * hold a string anywhere an object is expected. Annotations are how a hand
 * correction records its reason beside the value it corrected, and refusing
 * them would push that reason out of the file. Record: any key beginning with
 * `x-` and at least one character after it may hold any JSON value in the same
 * places (issue #70) — a project's own provenance, such as the gate results of
 * a past build or the seeds a search rejected, kept beside the conditions that
 * made the rig. The record test comes first, so `x-seed_note` is a record. The
 * part-name maps (`meshes`, `regions`, `motion.blink.still`) are not objects
 * in this sense: their keys are part names, and an `x-` key there is a part
 * name like any other. No stage writes a vouched object whole into an output;
 * each writer names its fields (`resolvedSampler` and its kin in
 * `src/graphs.ts`), which is what keeps both doors read by nothing.
 *
 * ⛔ **The generation block is inline.** Configs written for the private
 * reference pointed at a character file and an art-job id elsewhere
 * (`generation.character_file`, `generation.art_job`) and overrode parts of it
 * (`identity_override`, `lora_strength`). None of that resolves outside the
 * tree it was written in, so each of those keys is refused with a message that
 * names what replaces it, rather than as a bare unknown.
 *
 * Coordinates in `bones`, `meshes` and `motion` are RIG pixels, y down, origin
 * top-left — the parts' own space. The y flip to Spine happens once, in
 * `@rig-c/core/transform` (see `src/coords.ts`), when the rig is built.
 *
 * 🔗 **`constraints` is rig-c's, verbatim (issue #92).** An optional list
 * of constraint objects in rig-c's own rig-spec shape (`RigConstraint`:
 * `ik`, `transform`, `path`, `physics`, `slider`), handed to rigc as
 * `rig.json`'s `constraints` in the order written. The loader owns four things
 * and nothing else: the list is a list of objects; each has a `type` rigc's
 * union names and a non-empty `name`, unique within its kind (rigc's identity
 * of a constraint is its kind and its name); every bone a constraint names
 * — the fields {@link CONSTRAINT_BONE_FIELDS} lists, read off rigc's
 * `buildRigConstraint` — is a bone `bones` declares; and a bone a constraint
 * follows does not move with the bones it drives ({@link checkConstraints}).
 * Every other field, its type and its range — an ik's `bones` as a shape
 * included (rig-c 2.15.0, issue #103) — are rigc's to refuse, at the rig
 * stage's gate, in rigc's words. A record
 * (`x-…`) and an annotation (`note`, `…_note`) ride on a constraint as on any
 * object the loader vouches for, and the rig stage leaves them out of what it
 * hands rigc ({@link constraintForRig}).
 *
 * 🧭 **`turn` is this package's (issue #251, `src/turn.ts`).** An optional
 * `{pivot, depths}`: each carried part's See-through `depth_median` and the
 * depth that stays put, both stated — `propose --full/--head` drafts them —
 * from which the rig stage derives every fraction ({@link checkTurn}).
 *
 * 🖼️ **`scene` declares the painting a scene (issue #242).** An optional
 * object, `{}` today: the painting holds the figure and its surroundings (a
 * room, a ground), and See-through's full run holds only the figure. With it,
 * `assemble` reads the recomposite inside the figure and writes the figure's
 * mask, and `check` reads `RECOMPOSITE_HOLES` and the seam that way too, each
 * line saying so first (`src/assemble.ts`, `sceneFigure`). It takes no field
 * because nothing in it is the author's to choose: the figure is derived (the
 * union of the full run's layers), and so is the threshold. A key in it that is
 * not a record or an annotation is refused by name ({@link checkScene}); the
 * object leaves room for a field a later issue gives it.
 *
 * 🔗 **`motion.animations_from` is rig-c's too, verbatim (issue #183).** An
 * optional path, relative to the config file's directory, to a file in
 * rig-c's motion-spec shape whose `animations` are written into `motion.json`
 * beside the idle on every `rig` and `build`, untouched. The loader owns what
 * the merge needs and nothing else ({@link readAnimationsFrom}): the file
 * exists and parses; it is an object holding `spec` ("rigc-motion/1") and an
 * `animations` table of objects, nothing else that would be dropped; no
 * animation is named `idle`; and no key in it is written twice. What an
 * animation holds is rigc's to accept or refuse, at the rig stage's gate. The
 * file is read where the config is read from a path ({@link loadConfig});
 * {@link parseConfig}, which has no path to resolve against, checks only that
 * the field is a non-empty string.
 */

export interface CharacterConfig {
  /** Explicit shared-waist construction. Absent, no pair is detected or altered. */
  waist?: WaistDeclaration;
  depth?: DepthConfig;
  key: string;
  note?: string;
  generation?: Generation;
  seethrough?: SeeThrough;
  assemble: Assemble;
  /** Limbs cut at their joints (issue #349): absent, no part is cut at a joint and no byte of any output moves. */
  limbs?: Record<string, Limb>;
  bones: BoneEntry[];
  meshes: Record<string, MeshSpec>;
  regions: Record<string, RegionSpec>;
  motion: Motion;
  constraints?: ConfigConstraint[];
  /** Leg stops (issue #404, rig-c 2.56.0's `RigStop`): absent, no stop is added and no byte of any output moves. */
  stops?: ConfigStop[];
  /** The turn control (issue #251, `src/turn.ts`): absent, no control is added and no byte of any output moves. */
  turn?: TurnSpec;
  /** The painting is a scene (issue #242): absent, no byte of any output moves. */
  scene?: SceneSpec;
  /** The cloth and hair recipe `propose --cloth` drafts from (issue #364, `src/cloth.ts`): read by propose only, so no byte of any rig output moves with it. */
  cloth?: ClothRecipes;
  /** The `assemble.rig_scale` (`parts.json`'s `scale_rig_per_source`) `propose` drafted the rig sections at (issue #354): absent on a hand-authored config, held equal to `assemble.rig_scale` when present. */
  proposed_rig_scale?: number;
  /**
   * The requirements file the build's check reads (issue #556), a path relative
   * to the config's directory: `build` reads it when no `--requirements` is
   * given, and refuses a flag naming a file with other bytes. Absent, nothing
   * is read and no byte of any output moves.
   */
  requirements?: string;
  /** Explicit motion observations, propagated to parts.json; absent means no added pair. */
  motion_seams?: MotionSeamDeclaration[];
}

/** `config.scene` (issue #242): the declaration that the painting is a scene. It holds no field today. */
export type SceneSpec = Readonly<Record<string, unknown>>;

/** The loader's config-relative file fields, also used when relocating a config. */
const CONFIG_FILE_FIELDS = {
  requirements: { path: ['requirements'], isFile: (_value: string) => true },
  animations: { path: ['motion', 'animations_from'], isFile: (_value: string) => true },
  skeleton: { path: ['generation', 'control', 'skeleton'], isFile: (value: string) => !isSkeletonName(value) },
} as const;

function configFilePath(field: keyof typeof CONFIG_FILE_FIELDS, base: string, value: string): string | null {
  return CONFIG_FILE_FIELDS[field].isFile(value) ? resolve(base, value) : null;
}

/** A file reference in a parsed config and its setter, excluding built-in names. */
export interface ConfigFileReference {
  at: string;
  value: string;
  set: (value: string) => void;
}

/** Normalized POSIX segments; neither operand is resolved against the cwd. */
function editedPathSegments(path: string): string[] {
  return posix.normalize(path).split('/').filter(p => p !== '' && p !== '.');
}

function editedPathPrefix(from: readonly string[], to: readonly string[]): number {
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;
  return common;
}

/** Same absolute forms the relative-only loader refuses, including Windows forms. */
function editedPathAbsolute(path: string): boolean {
  return isAbsolute(path) || /^(?:[\\/]|[A-Za-z]:[\\/])/.test(path);
}

/** Relative segments for a target representable under dir, including rebased siblings. */
function relativeEditedFile(dir: string, next: string): string {
  const from = editedPathSegments(dir), to = editedPathSegments(next);
  const common = editedPathPrefix(from, to);
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/');
}

/** Enumerate loader and assemble file references, preserving invalid fields for their diagnostics. */
export function configFileReferences(raw: unknown): ConfigFileReference[] {
  const out: ConfigFileReference[] = [];
  for (const field of Object.values(CONFIG_FILE_FIELDS)) {
    let parent = raw;
    for (const key of field.path.slice(0, -1)) parent = isPlainObject(parent) ? parent[key] : undefined;
    const key = field.path[field.path.length - 1];
    if (!isPlainObject(parent)) continue;
    const value = parent[key];
    if (typeof value !== 'string' || value === '' || !field.isFile(value)) continue;
    const target = parent;
    out.push({ at: field.path.join('.'), value, set: (next) => { target[key] = next; } });
  }
  // Issue #1230 / #1237: each declared occluder's image and optional plate directory, array fields the single-path table above cannot name.
  const assemble = isPlainObject(raw) ? raw.assemble : undefined;
  const occluders = isPlainObject(assemble) && Array.isArray(assemble.occluders) ? assemble.occluders : [];
  occluders.forEach((entry: unknown, i: number) => {
    if (!isPlainObject(entry)) return;
    if (typeof entry.image === 'string' && entry.image !== '') {
      out.push({ at: `assemble.occluders[${i}].image`, value: entry.image, set: (next) => { entry.image = next; } });
    }
    if (typeof entry.plate === 'string' && entry.plate !== '') {
      out.push({ at: `assemble.occluders[${i}].plate`, value: entry.plate, set: (next) => { entry.plate = next; } });
    }
  });
  // Issue #1281: receipt files cover this directory without declaring a directory input.
  const edited = isPlainObject(assemble) ? assemble.edited_parts : undefined;
  if (isPlainObject(edited) && typeof edited.dir === 'string' && edited.dir !== '' && Array.isArray(edited.receipts)) {
    const enumerationDir = edited.dir, receipts = edited.receipts;
    receipts.forEach((entry: unknown, i: number) => {
      if (!isPlainObject(entry) || typeof entry.file !== 'string' || entry.file === '') return;
      out.push({ at: `assemble.edited_parts.receipts[${i}].file`, value: posix.join(enumerationDir, entry.file), set: (next) => {
        // Preserve invalid absolute targets for the existing relative-only loader refusal.
        if (editedPathAbsolute(next)) { entry.file = next; return; }
        // A previous setter from this enumeration may have rebased the shared dir.
        const liveDir = edited.dir;
        if (typeof liveDir !== 'string' || liveDir.trim() === '' || editedPathAbsolute(liveDir)) {
          entry.file = next;
          return; // Do not repair invalid dirs or hide their existing loader diagnostics.
        }
        let dir: string = liveDir;
        const from = editedPathSegments(dir), to = editedPathSegments(next);
        if (from.filter(p => p === '..').length > to.filter(p => p === '..').length) {
          const rebased = from.slice(0, editedPathPrefix(from, to)).join('/') || '.';
          for (const sibling of receipts) {
            if (!isPlainObject(sibling) || typeof sibling.file !== 'string' || sibling.file.trim() === '' || editedPathAbsolute(sibling.file)) continue;
            sibling.file = relativeEditedFile(rebased, posix.join(dir, sibling.file));
          }
          edited.dir = rebased;
          dir = rebased;
        }
        entry.file = relativeEditedFile(dir, next);
      } });
    });
  }
  return out;
}

/** A declared check input, with its field and path relative to the config directory. */
export interface CheckFileReference {
  at: string;
  value: string;
}

/**
 * Config references followed by requirements-relative setup images. Pass the
 * real reader's RequirementsFile so its path identifies the declaration's base.
 * Rig/parts-directory inputs and separately supplied CLI inputs are not config
 * references. This function neither reads files nor changes the parsed inputs.
 */
export function checkFileReferences(raw: unknown, configFile: string, requirements?: RequirementsFile): CheckFileReference[] {
  const base = dirname(resolve(configFile));
  const out = configFileReferences(raw).map(({ at, value }) => ({ at, value: relative(base, resolve(base, value)) }));
  const setup = requirements?.setup_painting;
  for (const key of ['figure_mask', 'backdrop'] as const) {
    const declared = setup?.[key];
    if (declared !== undefined && requirements !== undefined) {
      out.push({ at: `requirements.setup_painting.${key}.path`, value: relative(base, setupPaintingFilePath(requirements.path, declared.path)) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// the loader
// ---------------------------------------------------------------------------

export function loadConfig(path: string): CharacterConfig {
  return loadConfigAndAnimations(path).config;
}

/**
 * The full loader, with the bytes it parsed (issue #607): `build` hashes these
 * into `check.json`'s `config` record, so the digest is of the bytes this read
 * took, not of a later read of the same path.
 */
export function loadConfigWithBytes(path: string): { config: CharacterConfig; bytes: Buffer } {
  const { raw, bytes } = readConfigBytes(path);
  return { config: parseConfigFrom(raw, dirname(resolve(path))).config, bytes };
}

/**
 * The full loader with the file `motion.animations_from` names read beside it,
 * relative to the config's directory: every problem in either is one refusal.
 * `animations` is null when the config names no file.
 */
export function loadConfigAndAnimations(path: string): { config: CharacterConfig; animations: AnimationsFrom | null } {
  return parseConfigFrom(readConfigFile(path), dirname(resolve(path)));
}

// ---------------------------------------------------------------------------
// the early loader — before the rig exists
// ---------------------------------------------------------------------------

/**
 * Which step is reading the config before the rig exists, and so which fields
 * that step requires. The requirement is the caller's to name because it is a
 * fact about the step, not about the file: the same config legitimately lacks
 * `seethrough` when the painting is generated and must carry it when the
 * See-through images are cut.
 *
 * - `paint` — `comfy paint`, the first step of all: `key` and `generation`.
 *   Nothing else exists yet, and nothing else is read.
 * - `layers` — `inputs` and `assemble --propose-plan`: `key`, `seethrough`
 *   (`head_box` absent until `propose --head-box` has run) and
 *   `assemble.rig_scale`.
 * - `assemble` — plain `assemble`: the `layers` door plus `assemble.plan`,
 *   which `--propose-plan` printed, and `extend_below_crop` when present, both
 *   under the full loader's own rules. `bones`, `meshes`, `regions` and
 *   `motion` are drafted by `propose` from the parts this step writes, so
 *   requiring them here is what made a new character need placeholder rig
 *   fields (issue #20).
 *
 * `generation` is checked on every door when present, because that block is
 * complete before any image exists.
 */
export type EarlyDoor = 'paint' | 'layers' | 'assemble';

/** Every loader: the three early doors, and `full` — `parseConfig`, in front of `rig`, `build` and `propose --from-config`/`--compare`. */
export type ConfigDoor = EarlyDoor | 'full' | 'cloth';

/**
 * 🔒 The one statement of what each loader requires, as dotted field paths.
 * The loaders read their required keys from here — the top-level keys are the
 * first segments, `config.assemble`'s the second — and docs/AUTHORING.md §4's
 * table is compared against it by the selftest, so neither the doc nor a
 * loader can state a requirement the other does not.
 */
export const CONFIG_REQUIRES: Readonly<Record<ConfigDoor, readonly string[]>> = {
  paint: ['key', 'generation'],
  layers: ['key', 'seethrough', 'assemble.rig_scale'],
  assemble: ['key', 'seethrough', 'assemble.rig_scale', 'assemble.plan'],
  full: ['key', 'assemble.rig_scale', 'assemble.plan', 'bones', 'meshes', 'regions', 'motion'],
  cloth: ['key', 'cloth'],
};

/** The top-level keys a loader requires, in `CONFIG_REQUIRES` order. */
function topRequired(door: ConfigDoor): string[] {
  return [...new Set(CONFIG_REQUIRES[door].map((f) => f.split('.')[0]))];
}

/** The keys a loader requires inside one top-level section. */
function sectionRequired(door: ConfigDoor, section: string): string[] {
  return CONFIG_REQUIRES[door].filter((f) => f.startsWith(`${section}.`)).map((f) => f.slice(section.length + 1));
}

/** What `comfy paint` reads: the key its files are named for and the generation block it paints from. */
export interface PaintConfig {
  key: string;
  generation: Generation;
}

/**
 * What a character's config holds before its layers exist: a key, the
 * See-through block and the rig scale. `inputs` and `assemble --propose-plan`
 * run at that point, and the full loader would refuse the config for the plan,
 * bones, meshes, regions and motion that are written only after them.
 */
export interface EarlyConfig {
  depth?: DepthConfig;
  key: string;
  seethrough: SeeThrough;
  assemble: { rig_scale: number; seam?: SeamRule; project?: ProjectRule; ground?: Ground; take?: TakeDeclaration[]; editor_receipts?: EditorReceipts; edited_parts?: EditedParts; head_face_underfill?: boolean; yield_refused?: boolean | string[]; stage_map?: boolean; keep_under_occluders?: string[]; require_hidden_extent?: HiddenExtentDeclaration[]; extend_painting?: PaintingExtension[]; occluders?: OccluderDeclaration[]; edge_splits?: EdgeSplit[] };
}

/** What plain `assemble` reads: the early config plus the plan `--propose-plan` printed. */
export interface AssembleConfig {
  /** Existing requirements declaration, shared by standalone assemble and build. */
  requirements?: string;
  depth?: DepthConfig;
  key: string;
  seethrough: SeeThrough;
  assemble: Assemble;
  scene?: SceneSpec;
  /** Issue #349: read with `bones` (the joints are the bones' origins) when present. */
  limbs?: Record<string, Limb>;
  bones?: BoneEntry[];
  /** Issue #791: read with `turn` so `assemble` leaves moving pairs' fringes and seams alone. */
  meshes?: Record<string, MeshSpec>;
  regions?: Record<string, RegionSpec>;
  constraints?: ConfigConstraint[];
  motion?: Motion;
  turn?: TurnSpec;
  motion_seams?: MotionSeamDeclaration[];
  /** Issue #354: the `rig_scale` `propose` drafted the rig sections at, held equal to `assemble.rig_scale` when present. */
  proposed_rig_scale?: number;
}

/**
 * The top-level sections `parseConfig` accepts in `config.json` (issue #948),
 * exported as a runtime tuple so a consumer does not read `src/config.ts` as text.
 */
export const CONFIG_SECTIONS = ['key', 'generation', 'seethrough', 'assemble', 'limbs', 'bones', 'meshes', 'regions', 'motion', 'constraints', 'stops', 'turn', 'scene', 'cloth', 'proposed_rig_scale', 'requirements', 'motion_seams', 'depth', 'waist'] as const;
export type ConfigSection = (typeof CONFIG_SECTIONS)[number];

const TOP_KEYS = CONFIG_SECTIONS;

/**
 * The one partial entry point. It validates exactly what its door requires —
 * with the full loader's own rules for each — plus `generation` whenever it is
 * present. The sections a later step writes may be present and are NOT read or
 * vouched for (for `paint` that is everything but `key` and `generation`; for
 * `layers`, `assemble.plan`, `extend_below_crop`, `patches`, `cuts`, `bones`, `meshes`,
 * `regions` and `motion`; for `assemble`, the last four); a caller that needs
 * them uses {@link parseConfig}. Every other key that is not a record or an
 * annotation is still refused by name, and a retired one
 * (`generation.character_file` and its kin) still with what replaces it: a
 * config is not allowed to be half-known at any stage.
 */
export function parseEarlyConfig(raw: Json, door: 'paint'): PaintConfig;
export function parseEarlyConfig(raw: Json, door: 'layers'): EarlyConfig;
export function parseEarlyConfig(raw: Json, door: 'assemble'): AssembleConfig;
export function parseEarlyConfig(raw: Json, door: EarlyDoor): PaintConfig | EarlyConfig | AssembleConfig {
  return parseEarlyConfigFrom(raw, door, null).config;
}

/** The early loader with, when `base` is the config's directory, the pose file `generation.control.skeleton` names read beside it. */
function parseEarlyConfigFrom(raw: Json, door: EarlyDoor, base: string | null, project?: ProjectRule): { config: PaintConfig | EarlyConfig | AssembleConfig; pose: ControlPose | null } {
  const c = new Check();
  // `generation` is taken out of the generic presence check so its absence can
  // say what the block has to hold, rather than only that it is missing.
  const needed = topRequired(door);
  const required = needed.filter((k) => k !== 'generation');
  const top = c.object('config', raw, required, TOP_KEYS.filter((k) => !required.includes(k)));
  if (top === null) refuseIfAny(c.problems);
  const t = top as Record<string, Json>;
  if ('depth' in t) checkDepthConfig(imageReaders, c, t.depth);
  if ('waist' in t) checkWaistDeclaration(c, t.waist);
  if ('key' in t) c.string('config.key', t.key);
  if ('generation' in t) checkGeneration(imageReaders, c, t.generation);
  else if (needed.includes('generation')) {
    c.fail(
      'CONFIG_FIELD_PRESENT',
      'config.generation',
      `is absent and required; comfy paint generates from it and nothing else — ${GENERATION_REQUIRED.join(', ')}, and pose or control`,
    );
  }
  if (door === 'layers') {
    if ('seethrough' in t) checkSeeThrough(c, t.seethrough);
    if ('assemble' in t) {
      const a = c.object('config.assemble', t.assemble, sectionRequired(door, 'assemble'), ['plan', 'extend_below_crop', 'patches', 'cuts', 'alternates', 'head_face_underfill', 'yield_refused', 'stage_map', 'keep_under_occluders', 'require_hidden_extent', 'extend_painting', 'edge_splits', 'take', 'seam', 'project', 'ground', 'editor_receipts', 'edited_parts', 'occluders']);
      if (a !== null) {
        checkAssembleRules(c, a);
        if ('rig_scale' in a) c.number('config.assemble.rig_scale', a.rig_scale, 'positive');
        if ('head_face_underfill' in a && typeof a.head_face_underfill !== 'boolean') {
          c.fail('CONFIG_FIELD_TYPE', 'config.assemble.head_face_underfill', `is ${show(a.head_face_underfill)}; true or false is required`);
        }
        if ('stage_map' in a && typeof a.stage_map !== 'boolean') {
          c.fail('CONFIG_FIELD_TYPE', 'config.assemble.stage_map', `is ${show(a.stage_map)}; true or false is required`);
        }
        checkKeepUnderOccluders(c, a, null);
        checkRequiredHiddenExtent(assemblySourceReaders, c, a, null);
        checkOccluders(assemblySourceReaders, c, a, null, base === null ? undefined : declarations => occluderFileProblems(declarations, base));
        if ('extend_painting' in a) checkPaintingExtensions(assemblySourceReaders, c, a.extend_painting);
        if ('edge_splits' in a) checkEdgeSplits(assemblySourceReaders, c, a.edge_splits, Array.isArray(a.plan) ? new Set(a.plan.filter((r): r is Json[] => Array.isArray(r) && typeof r[0] === 'string').map(r => r[0] as string)) : null);
        if ('take' in a) checkTakeLayers(assemblySourceReaders, c, a.take, null, a);
        if ('editor_receipts' in a) checkEditorReceipts(assemblySourceReaders, c, a.editor_receipts);
        if ('edited_parts' in a) checkEditedParts(assemblySourceReaders, c, a.edited_parts, a.plan);
        checkYieldRefused(c, a);
      }
    }
  }
  if (door === 'assemble') {
    const busyVisible = isPlainObject(t.assemble) && t.assemble.ground === 'busy' &&
      (project ?? t.assemble.project ?? DEFAULT_PROJECT_RULE) === 'visible';
    if (busyVisible && 'requirements' in t && c.string('config.requirements', t.requirements) && base !== null) checkRequirementsFile(c, configFilePath('requirements', base, t.requirements) as string);
    if ('seethrough' in t) checkSeeThrough(c, t.seethrough);
    const made = 'assemble' in t ? checkAssemble(c, t.assemble, door) : { parts: [], patches: [], cuts: [] };
    if ('assemble' in t) checkOccluderFiles(c, t.assemble, base);
    checkProposedRigScale(c, t);
    if ('scene' in t) checkScene(c, t.scene);
    // Issue #349: the limbs' joints are their bones' origins, so the bones are read with them, and only then.
    let limbs: LimbNames | null = null;
    let names: { bones: Set<string>; chains: Map<string, number>; parents: Map<string, string> } | null = null;
    const hasTips = isPlainObject(t.assemble) && Array.isArray(t.assemble.alternates) && t.assemble.alternates.some((a) => isPlainObject(a) && 'tips' in a);
    if (hasTips && !('bones' in t)) c.fail('CONFIG_FIELD_PRESENT', 'config.bones', 'is absent; alternate tips name declared bones, so assemble reads bones when tips are supplied');
    if (hasTips && 'bones' in t && !('limbs' in t)) names = checkBones(c, t.bones);
    if ('limbs' in t) {
      if (!('bones' in t)) c.fail('CONFIG_FIELD_PRESENT', 'config.bones', 'is absent; config.limbs names bones, and each joint is its bone\'s origin, so assemble reads the bones with the limbs');
      names = 'bones' in t ? checkBones(c, t.bones) : null;
      limbs = checkLimbs(limbReaders, c, t.limbs, made, names);
    }
    if (isPlainObject(t.assemble) && 'alternates' in t.assemble) {
      checkAlternates(alternateReaders, c, t.assemble.alternates, made, limbs, names?.bones ?? null, names?.chains ?? null, t.regions, t.meshes);
    }
    const output = new Set([...made.parts.filter(n => !limbs?.consumed.has(n)), ...made.patches, ...made.cuts, ...(limbs?.parts.keys() ?? [])]);
    if (isPlainObject(t.assemble)) checkYieldRefused(c, t.assemble, new Set([...finalLayerPartNames(made.parts, made.cuts, limbs), ...made.patches]), limbs);
    if (isPlainObject(t.assemble) && 'extend_painting' in t.assemble) checkPaintingExtensions(assemblySourceReaders, c, t.assemble.extend_painting, new Set([...output].filter(n => !made.patches.includes(n) && !limbs?.consumed.has(n))));
    if ('motion_seams' in t) {
      c.problems.push(...motionSeamProblems(t.motion_seams, output, 'config.motion_seams', 'CONFIG_MOTION_SEAM'));
    }
    if ('turn' in t) {
      if ('bones' in t && names === null) names = checkBones(c, t.bones);
      const attached = 'meshes' in t || 'regions' in t ? attachedParts(t.meshes, t.regions) : output;
      const hasAltFace = hasAlternateFaceSet(t.assemble, [...made.parts, ...made.cuts]);
      const declaredSliders = new Set<string>();
      if (Array.isArray(t.constraints)) {
        for (const entry of t.constraints) {
          if (isPlainObject(entry) && entry.type === 'slider' && typeof entry.name === 'string' && entry.name.length > 0) {
            declaredSliders.add(entry.name);
          }
        }
      }
      const meshParts = isPlainObject(t.meshes) ? new Set(Object.keys(t.meshes).filter((k) => !isRecordKey(k))) : new Set<string>();
      checkTurn(turnReaders, c, t.turn, attached, names?.bones ?? new Set(['root', 'head', 'chest', 'hip']), hasAltFace, made.parts, declaredSliders, meshParts);
    }
  }
  if ('cloth' in t) checkCloth(c, t.cloth);
  const pose = base === null ? null : poseBeside(c, t.generation, base);
  refuseIfAny(c.problems);
  const config = raw as PaintConfig | EarlyConfig | AssembleConfig;
  rememberControlSkeleton(config, t.generation, pose);
  return { config, pose };
}

export function loadEarlyConfig(path: string, door: 'paint'): PaintConfig;
export function loadEarlyConfig(path: string, door: 'layers'): EarlyConfig;
export function loadEarlyConfig(path: string, door: 'assemble', project?: ProjectRule): AssembleConfig;
export function loadEarlyConfig(path: string, door: EarlyDoor, project?: ProjectRule): PaintConfig | EarlyConfig | AssembleConfig {
  return parseEarlyConfigFrom(readConfigFile(path), door, dirname(resolve(path)), project).config;
}

/**
 * `comfy paint`'s loader: the `paint` door, and the pose file
 * `generation.control.skeleton` names read beside the config (issue #198).
 * `pose` is null when the control is a built-in skeleton or absent.
 */
export function loadPaintConfig(path: string): { config: PaintConfig; pose: ControlPose | null } {
  const { config, pose } = parseEarlyConfigFrom(readConfigFile(path), 'paint', dirname(resolve(path)));
  return { config: config as PaintConfig, pose };
}

/** The pose file a checked `generation` block's control names, read relative to `base`; null for a built-in, an absent control, or a block already refused. */
function poseBeside(c: Check, gen: Json, base: string): ControlPose | null {
  if (!isPlainObject(gen) || !isPlainObject(gen.control)) return null;
  const skel = gen.control.skeleton;
  if (typeof skel !== 'string' || skel === '') return null;
  const file = configFilePath('skeleton', base, skel);
  if (file === null) return null;
  const l = gen.latent;
  const latent = Array.isArray(l) && l.length === 2 && l.every((n) => typeof n === 'number' && Number.isInteger(n) && n > 0) ? ([l[0], l[1]] as [number, number]) : null;
  return readControlPose(c, file, latent);
}

/**
 * Read the pose file `generation.control.skeleton` names (issue #198), every
 * problem collected in `c`. The file is the built-ins' shape, stated by its
 * fields: `{"width": W, "height": H, "points": {"nose": [x, y], …}}` — the
 * canvas the points are in, which is `generation.latent` (the control image is
 * drawn at the latent size and the points are not scaled), and the 18 body-18
 * keypoints by name, each `[x, y]` in that canvas's pixels, x right, y down.
 *
 * - `CONFIG_FILE_PRESENT`: no such file, or one that cannot be read — the
 *   detail names the built-ins too, since a misspelt built-in lands here.
 * - `CONFIG_IS_JSON`: the text does not parse.
 * - `CONFIG_FIELD_TYPE` / `CONFIG_KEY_KNOWN` / `CONFIG_FIELD_PRESENT`: not an
 *   object; a key besides the three (and the annotation and record doors);
 *   one of the three absent; a size that is not a whole positive pixel count;
 *   a point that is not two finite numbers.
 * - `CONFIG_KEY_UNIQUE`: a key written twice (`JSON.parse` keeps the last).
 * - `CONFIG_POSE_CANVAS`: `width` x `height` is not `generation.latent`.
 * - `CONFIG_POSE_KEYPOINTS`: `points` holds another count than the 18, or a
 *   name that is not body-18; the found and required counts and the names.
 * - `CONFIG_POSE_IN_CANVAS`: a point outside `0 <= x <= width`, `0 <= y <=
 *   height` (continuous canvas coordinates, the edges inside, as
 *   `src/keypoints.ts` reads a joint), named with the canvas size.
 *
 * Returns the pose when this file added no problem, else null.
 */
function readControlPose(c: Check, file: string, latent: [number, number] | null): ControlPose | null {
  const field = 'config.generation.control.skeleton';
  const shape = `${SKELETON_NAMES.map((n) => `"${n}"`).join(' or ')}, or a pose file {"width": W, "height": H, "points": {"nose": [x, y], …the 18 body-18 keypoints}} at a path relative to the config's directory, is required`;
  if (!existsSync(file) || !statSync(file).isFile()) {
    c.fail('CONFIG_FILE_PRESENT', field, `names ${file}, which is neither a built-in skeleton nor a file; ${shape}`);
    return null;
  }
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    c.fail('CONFIG_FILE_PRESENT', field, `names ${file}, which cannot be read: ${(err as Error).message}; ${shape}`);
    return null;
  }
  let raw: Json;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    c.fail('CONFIG_IS_JSON', `${field} (${file})`, `does not parse as JSON: ${(err as Error).message}`);
    return null;
  }
  const before = c.problems.length;
  const at = `${field} (${file})`;
  for (const r of repeatedKeys(text)) {
    c.fail('CONFIG_KEY_UNIQUE', `${at}${r.at === '' ? '' : `.${r.at}`}`, `names "${r.key}" ${r.count === 2 ? 'twice' : `${r.count} times`}; each key once is required — JSON keeps only the last, so every value but the last would be dropped without a word`);
  }
  const o = c.object(at, raw, ['width', 'height', 'points'], []);
  if (o === null) return null;
  const w = 'width' in o && c.int(`${at}.width`, o.width, 1) ? o.width : null;
  const h = 'height' in o && c.int(`${at}.height`, o.height, 1) ? o.height : null;
  if (w !== null && h !== null && latent !== null && (w !== latent[0] || h !== latent[1])) {
    c.fail('CONFIG_POSE_CANVAS', at, `states a ${w}x${h} canvas; generation.latent's ${latent[0]}x${latent[1]} is required — the control image is drawn at the latent size and the points are read in its pixels, not scaled`);
  }
  const points = {} as Record<KeypointName, readonly [number, number]>;
  if ('points' in o) {
    const pts = o.points;
    if (!isPlainObject(pts)) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.points`, `is ${show(pts)}; an object of the 18 body-18 keypoints by name, each [x, y], is required`);
    } else {
      const names = Object.keys(pts);
      const missing = KEYPOINT_NAMES.filter((k) => !(k in pts));
      const unknown = names.filter((k) => !(KEYPOINT_NAMES as readonly string[]).includes(k));
      if (missing.length > 0 || unknown.length > 0) {
        c.fail(
          'CONFIG_POSE_KEYPOINTS',
          `${at}.points`,
          `holds ${names.length} keypoint(s); the ${KEYPOINT_NAMES.length} body-18 keypoints are required, each once (${KEYPOINT_NAMES.join(', ')})${missing.length > 0 ? ` — missing: ${missing.join(', ')}` : ''}${unknown.length > 0 ? ` — not body-18: ${unknown.join(', ')}` : ''}`,
        );
      }
      for (const k of KEYPOINT_NAMES) {
        if (!(k in pts)) continue;
        const v = pts[k];
        if (!(Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n)))) {
          c.fail('CONFIG_FIELD_TYPE', `${at}.points.${k}`, `is ${show(v)}; a point [x, y] in canvas pixels is required`);
          continue;
        }
        const [x, y] = v as [number, number];
        if (w !== null && h !== null && !(x >= 0 && x <= w && y >= 0 && y <= h)) {
          c.fail('CONFIG_POSE_IN_CANVAS', `${at}.points.${k}`, `is [${x}, ${y}]; a point inside the ${w}x${h} canvas is required, 0 <= x <= ${w} and 0 <= y <= ${h}`);
        }
        points[k] = [x, y];
      }
    }
  }
  if (c.problems.length > before) return null;
  return { file, points };
}

/**
 * Validate a parsed config. Every problem found is thrown at once, as one
 * `PartsError`. With no path to resolve against, `motion.animations_from` is
 * checked as a non-empty string and its file is not read ({@link loadConfig} reads it).
 */
export function parseConfig(raw: Json): CharacterConfig {
  return parseConfigFrom(raw, null).config;
}

function parseConfigFrom(raw: Json, base: string | null): { config: CharacterConfig; animations: AnimationsFrom | null } {
  const c = new Check();
  const required = topRequired('full');
  const top = c.object('config', raw, required, TOP_KEYS.filter((k) => !required.includes(k)));
  if (top === null) refuseIfAny(c.problems);
  const t = top as Record<string, Json>;
  if ('depth' in t) checkDepthConfig(imageReaders, c, t.depth);
  if ('waist' in t) checkWaistDeclaration(c, t.waist);
  if ('key' in t) c.string('config.key', t.key);
  if ('generation' in t) checkGeneration(imageReaders, c, t.generation);
  if ('seethrough' in t) checkSeeThrough(c, t.seethrough);
  const { parts, patches, cuts } = 'assemble' in t ? checkAssemble(c, t.assemble, 'full') : { parts: [], patches: [], cuts: [] };
  if ('assemble' in t) checkOccluderFiles(c, t.assemble, base);
  checkProposedRigScale(c, t);
  const names = 'bones' in t ? checkBones(c, t.bones) : { bones: new Set<string>([ROOT_BONE]), chains: new Map<string, number>(), parents: new Map<string, string>() };
  const limbs = 'limbs' in t ? checkLimbs(limbReaders, c, t.limbs, { parts, patches, cuts }, 'bones' in t ? names : null) : null;
  if (isPlainObject(t.assemble) && 'alternates' in t.assemble) {
    checkAlternates(alternateReaders, c, t.assemble.alternates, { parts, patches, cuts }, limbs, names.bones, names.chains, t.regions, t.meshes);
  }
  if (isPlainObject(t.assemble)) {
    const output = finalLayerPartNames(parts, cuts, limbs);
    checkYieldRefused(c, t.assemble, new Set([...output, ...patches]), limbs);
    if ('extend_painting' in t.assemble) checkPaintingExtensions(assemblySourceReaders, c, t.assemble.extend_painting, output);
  }
  if ('meshes' in t) checkMeshes(meshReaders, c, t.meshes, names.bones, names.chains, t.stops);
  if ('regions' in t) checkRegions(c, t.regions, names.bones);
  if ('meshes' in t && 'regions' in t && 'assemble' in t) checkCoverage(c, [...parts, ...cuts], patches, t.meshes, t.regions, limbs);
  if ('motion' in t) checkMotion(idleReaders, c, t.motion, names.bones, names.chains, 'regions' in t ? t.regions : undefined);
  if ('constraints' in t) checkConstraints(c, t.constraints, names.bones, names.parents);
  if ('stops' in t) checkStops(idleReaders, c, t.stops, names.bones, names.chains);
  if ('waist' in t && isPlainObject(t.waist)) {
    for (const field of ['upper', 'lower'] as const) if (typeof t.waist[field] === 'string' && !names.bones.has(t.waist[field])) c.fail('CONFIG_WAIST_BINDING', `config.waist.${field}`, `names ${JSON.stringify(t.waist[field])}; a declared bone is required`);
    for (const [field, map] of [['top', t.meshes], ['bottom', t.regions]] as const) if (typeof t.waist[field] === 'string' && (!isPlainObject(map) || !Object.hasOwn(map, t.waist[field]))) c.fail('CONFIG_WAIST_BINDING', `config.waist.${field}`, `names ${JSON.stringify(t.waist[field])}; ${field === 'top' ? 'a declared mesh' : 'a declared region'} is required`);
    if (typeof t.waist.bone === 'string' && names.bones.has(t.waist.bone)) c.fail('CONFIG_WAIST_NAME_FREE', 'config.waist.bone', `bone ${JSON.stringify(t.waist.bone)} already exists; an unused generated name is required`);
  }
  const attached = attachedParts(t.meshes, t.regions);
  if ('motion_seams' in t) c.problems.push(...motionSeamProblems(t.motion_seams, attached, 'config.motion_seams', 'CONFIG_MOTION_SEAM'));
  const hasAltFace = hasAlternateFaceSet(t.assemble, [...parts, ...cuts]);
  const declaredSliders = new Set<string>();
  if (Array.isArray(t.constraints)) {
    for (const entry of t.constraints) {
      if (isPlainObject(entry) && entry.type === 'slider' && typeof entry.name === 'string' && entry.name.length > 0) {
        declaredSliders.add(entry.name);
      }
    }
  }
  const meshParts = isPlainObject(t.meshes) ? new Set(Object.keys(t.meshes).filter((k) => !isRecordKey(k))) : new Set<string>();
  if ('turn' in t) checkTurn(turnReaders, c, t.turn, attached, names.bones, hasAltFace, parts, declaredSliders, meshParts, t.meshes, names.chains, names.parents);
  checkContourBandCovers(c, t.meshes, t.turn, attached, names.bones, names.chains, names.parents);
  if ('scene' in t) checkScene(c, t.scene);
  if ('cloth' in t) checkCloth(c, t.cloth);
  if ('requirements' in t && c.string('config.requirements', t.requirements) && base !== null) checkRequirementsFile(c, configFilePath('requirements', base, t.requirements) as string);
  const from = isPlainObject(t.motion) ? t.motion.animations_from : undefined;
  const animations = base !== null && typeof from === 'string' && from !== '' ? readAnimationsFrom(c, base, from) : null;
  if (animations !== null) {
    checkFaceAnimationBand(c, animations, hasAltFace, t.turn, attached);
    const baseSlots = new Set<string>([...parts.filter((n) => !(limbs?.consumed.has(n) ?? false)), ...patches, ...cuts, ...(limbs?.parts.keys() ?? [])]);
    checkAnimationSetKeys(c, animations, t.assemble, new Set<string>([...parts, ...patches, ...cuts, ...(limbs?.parts.keys() ?? []), ...explicitIslandSlotNames(baseSlots, t.meshes)]));
  }
  const pose = base === null ? null : poseBeside(c, t.generation, base);
  refuseIfAny(c.problems);
  const config = raw as CharacterConfig;
  rememberControlSkeleton(config, t.generation, pose);
  return { config, animations };
}

/**
 * Issue #556: the file `config.requirements` names is on disk —
 * `CONFIG_FILE_PRESENT` otherwise, as `motion.animations_from`'s. Its shape is
 * the requirements reader's (`src/requirements.ts`), which `build` runs on it
 * before assemble, as on the flag's file.
 */
function checkRequirementsFile(c: Check, file: string): void {
  if (existsSync(file) && statSync(file).isFile()) return;
  c.fail('CONFIG_FILE_PRESENT', 'config.requirements', `names ${file}, which is no such file; a ${REQUIREMENTS_SPEC} file, its path relative to the config's directory, is required`);
}

/**
 * Read the file `motion.animations_from` names (issue #183) and vouch for what
 * merging its animations beside the idle needs, every problem collected in `c`:
 *
 * - `CONFIG_FILE_PRESENT`: no such file, or a file that cannot be read. The
 *   line names the path as typed, the config's directory it was resolved
 *   against and what that gave (issue #569): the path is read beside the
 *   config, not in the working directory, and a reader who cannot see the
 *   disk needs all three to tell which was wrong.
 * - `CONFIG_IS_JSON`: the text does not parse.
 * - `CONFIG_FIELD_TYPE`: the file is not an object, its `spec` is not
 *   "rigc-motion/1", its `animations` is not an object, or an animation in it
 *   is not one. `CONFIG_KEY_KNOWN` / `CONFIG_FIELD_PRESENT`: a key besides
 *   `spec` and `animations` (and the annotation and record doors), or one of
 *   the two absent; an absent `spec` is told the line to write and the whole
 *   file's shape (issue #569), from {@link ANIMATIONS_FROM_SPEC}. rig-c's `easings`, `groups`, `setup`, `physics` and `mix`
 *   are refused rather than dropped: `motion.json`'s own are this package's,
 *   and a table read and not written would be a value lost without a word.
 * - `CONFIG_ANIMATION_NAME_FREE`: an animation named `idle`, the one the
 *   config's own `motion` writes.
 * - `CONFIG_KEY_UNIQUE`: a key written twice in one object of the file.
 *   `JSON.parse` keeps the last and drops the others silently, so the file's
 *   text is read for it ({@link repeatedKeys}).
 *
 * Returns the animations when this file added no problem, else null.
 */
function readAnimationsFrom(c: Check, base: string, from: string): AnimationsFrom | null {
  const field = 'config.motion.animations_from';
  const file = configFilePath('animations', base, from) as string;
  const form = `{"spec": "${ANIMATIONS_FROM_SPEC}", "animations": {"<name>": {"duration": …, "tracks": [...]}}}`;
  const shape = `a file in rig-c's motion-spec shape, ${form}, its path relative to the config's directory`;
  const where = `names ${JSON.stringify(from)}, resolved against the config's directory ${base} (not the working directory) to ${file}`;
  if (!existsSync(file) || !statSync(file).isFile()) {
    c.fail('CONFIG_FILE_PRESENT', field, `${where}, which is no such file; ${shape} is required`);
    return null;
  }
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    c.fail('CONFIG_FILE_PRESENT', field, `${where}, which cannot be read: ${(err as Error).message}; ${shape} is required`);
    return null;
  }
  let raw: Json;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    c.fail('CONFIG_IS_JSON', `${field} (${file})`, `does not parse as JSON: ${(err as Error).message}`);
    return null;
  }
  const before = c.problems.length;
  const at = `${field} (${file})`;
  if (!isPlainObject(raw)) {
    c.fail('CONFIG_FIELD_TYPE', at, `is ${show(raw)}; ${shape} is required`);
    return null;
  }
  for (const r of repeatedKeys(text)) {
    c.fail(
      'CONFIG_KEY_UNIQUE',
      `${at}${r.at === '' ? '' : `.${r.at}`}`,
      `names "${r.key}" ${r.count === 2 ? 'twice' : `${r.count} times`}; each key once is required — JSON keeps only the last, so ${r.at === 'animations' ? 'every animation of that name but the last' : 'every value but the last'} would be dropped without a word`,
    );
  }
  // Both keys are required; `c.object` is given them as optional so an absent
  // `spec` can be told the line to write, in the order `c.object` names them.
  const o = c.object(at, raw, [], ['spec', 'animations']);
  if (o !== null && !('spec' in o)) {
    c.fail('CONFIG_FIELD_PRESENT', `${at}.spec`, `is absent and required: write "spec": "${ANIMATIONS_FROM_SPEC}" beside "animations", the motion-spec version motion.json states — the whole file is ${form}`);
  }
  if (o !== null && !('animations' in o)) c.fail('CONFIG_FIELD_PRESENT', `${at}.animations`, 'is absent and required');
  if (o !== null && 'spec' in o && o.spec !== ANIMATIONS_FROM_SPEC) {
    c.fail('CONFIG_FIELD_TYPE', `${at}.spec`, `is ${show(o.spec)}; "${ANIMATIONS_FROM_SPEC}" is required, the motion-spec version motion.json states`);
  }
  if (o !== null && 'animations' in o) {
    if (!isPlainObject(o.animations)) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.animations`, `is ${show(o.animations)}; a table keyed by animation name is required, {"<name>": {"duration": …, "tracks": [...]}}`);
    } else {
      for (const [name, anim] of Object.entries(o.animations)) {
        if (name === 'idle') {
          c.fail('CONFIG_ANIMATION_NAME_FREE', `${at}.animations.idle`, 'is the idle, which config.motion writes; an animation beside it needs another name');
        } else if (!isPlainObject(anim)) {
          c.fail('CONFIG_FIELD_TYPE', `${at}.animations.${name}`, `is ${show(anim)}; an animation object in rig-c's motion-spec shape is required ({"duration": …, "tracks": [...]}, and what else rigc reads)`);
        }
      }
    }
  }
  if (c.problems.length > before || o === null) return null;
  return { file, table: o.animations as Record<string, unknown> };
}

/** The four sections `propose` drafts and a config carries: what a skeleton comparison reads of either. */
export interface SkeletonSections {
  bones: BoneEntry[];
  meshes: Record<string, MeshSpec>;
  regions: Record<string, RegionSpec>;
  motion: Motion;
}

/**
 * A `proposal.json` as `propose` writes it — `bones`, `meshes`, `regions`,
 * `motion` and `notes` (strings), `limbs` when `propose --keypoints` drafted
 * them (issue #349), `constraints` when `propose --cloth` did (issue #364;
 * both read here since issue #372, whose `wind` example tracks such a
 * proposal), and `proposed_rig_scale` (issue #354) — under the full loader's own rules for those sections (issue
 * #85). There is no plan to hold the meshes, regions and limbs against, so
 * the coverage rule (every plan part exactly one of a mesh or a region) is
 * not run, and a limb segment's `from` is held to no plan part (the parts
 * the limbs take are the ones they name); `propose` held its proposal to
 * both before writing (`checkProposal`). A key the loader would not take is
 * refused by name, as in a config. Refusals name the fields `proposal.…`.
 */
export function parseProposalSections(raw: Json): SkeletonSections & { limbs?: Record<string, Limb>; constraints?: ConfigConstraint[]; stops?: ConfigStop[]; proposed_rig_scale?: number; motion_seams?: MotionSeamDeclaration[] } {
  const c = new Check();
  const top = c.object('config', raw, ['bones', 'meshes', 'regions', 'motion'], ['notes', 'limbs', 'constraints', 'stops', 'proposed_rig_scale', 'motion_seams']);
  if (top !== null) {
    const names = 'bones' in top ? checkBones(c, top.bones) : { bones: new Set<string>([ROOT_BONE]), chains: new Map<string, number>(), parents: new Map<string, string>() };
    if ('limbs' in top) {
      const taken = isPlainObject(top.limbs)
        ? Object.values(top.limbs).flatMap((l) => (isPlainObject(l) && Array.isArray(l.segments) ? l.segments.flatMap((sg) => (isPlainObject(sg) && typeof sg.from === 'string' ? [sg.from] : [])) : []))
        : [];
      checkLimbs(limbReaders, c, top.limbs, { parts: [...new Set(taken)], patches: [], cuts: [] }, names, false);
    }
    if ('meshes' in top) checkMeshes(meshReaders, c, top.meshes, names.bones, names.chains, top.stops);
    if ('regions' in top) checkRegions(c, top.regions, names.bones);
    if ('motion_seams' in top) c.problems.push(...motionSeamProblems(top.motion_seams, attachedParts(top.meshes, top.regions), 'config.motion_seams', 'CONFIG_MOTION_SEAM'));
    if ('motion' in top) checkMotion(idleReaders, c, top.motion, names.bones, names.chains, 'regions' in top ? top.regions : undefined);
    if ('constraints' in top) checkConstraints(c, top.constraints, names.bones, names.parents);
    if ('stops' in top) checkStops(idleReaders, c, top.stops, names.bones, names.chains);
    if ('proposed_rig_scale' in top) c.number('config.proposed_rig_scale', top.proposed_rig_scale, 'positive');
    if ('notes' in top && c.array('config.notes', top.notes, false)) (top.notes as Json[]).forEach((n, i) => c.string(`config.notes[${i}]`, n, false));
  }
  refuseIfAny(c.problems.map((p) => ({ ...p, object: p.object.replace(/^config\b/, 'proposal') })));
  return raw as SkeletonSections & { limbs?: Record<string, Limb>; constraints?: ConfigConstraint[]; stops?: ConfigStop[]; proposed_rig_scale?: number; motion_seams?: MotionSeamDeclaration[] };
}

/** The fields every generation block carries; `pose` or `control` is required besides, checked below. */
const GENERATION_REQUIRED = ['checkpoint', 'loras', 'trigger', 'identity', 'sampler', 'costume', 'negative_extra', 'style', 'negative_pose', 'latent', 'seed'] as const;

function checkSeeThrough(c: Check, v: Json): void {
  const s = c.object('config.seethrough', v, ['resolution'], ['steps', 'seed', 'offload', 'head_box', 'arm_split']);
  if (s === null) return;
  const p = 'config.seethrough';
  const res = 'resolution' in s && c.int(`${p}.resolution`, s.resolution, 1) ? (s.resolution as number) : null;
  if ('steps' in s) c.int(`${p}.steps`, s.steps, 1);
  if ('seed' in s) c.int(`${p}.seed`, s.seed, 0);
  if ('offload' in s && typeof s.offload !== 'boolean') c.fail('CONFIG_FIELD_TYPE', `${p}.offload`, `is ${show(s.offload)}; true or false is required`);
  if ('head_box' in s) checkHeadBox(c, `${p}.head_box`, s.head_box);
  if ('arm_split' in s) checkArmSplit(imageReaders, c, `${p}.arm_split`, s.arm_split, res);
}

/** Shared receipt shape validation for config and scene input doors. */
export function editorReceiptProblems(value: unknown, at: string): Problem[] {
  const c = new Check();
  checkEditorReceipts(assemblySourceReaders, c, value, at);
  return c.problems;
}

function checkAssemble(c: Check, v: Json, door: 'assemble' | 'full'): { parts: string[]; patches: string[]; cuts: string[] } {
  return validateAssemblePlan(assemblyPlanReaders, c, v, sectionRequired(door, 'assemble'));
}

function checkBones(c: Check, v: Json): { bones: Set<string>; chains: Map<string, number>; parents: Map<string, string> } {
  return validateBones(c, v, {
    chain: (path, value) => c.object(path, value, ['chain', 'parent', 'points', 'tip'], ['link_inherit']),
    bone: (path, value) => c.object(path, value, ['name', 'parent', 'at'], ['tip', 'inherit']),
  });
}

/** The fields of the distance rule and of the other modes, which an influence mesh does not read (issue #378). */
export const INFLUENCE_FOREIGN_FIELDS = ['r', 'exponent', 'rule', 'influences', 'stray', 'ribs'] as const;

function checkRegions(c: Check, v: Json, bones: Set<string>): void {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) {
    c.fail('CONFIG_FIELD_TYPE', 'config.regions', `is ${show(v)}; an object of part name -> bone name is required`);
    return;
  }
  for (const [part, entry] of Object.entries(v as Record<string, Json>)) {
    const at = `config.regions.${part}`;
    if (isPlainObject(entry)) {
      const o = c.object(at, entry, ['bone'], ['gather']);
      if (o !== null) checkGather(c, at, o);
    }
    const bone = rawRegionBone(entry);
    if (typeof bone !== 'string') c.fail('CONFIG_NAME_RESOLVES', `config.regions.${part}`, `is ${show(bone)}; a bone name is required`);
    // Issue #671: the part and the bone by name, so an entry `propose --only-missing` drafted on a bone the config
    // does not declare says which.
    else if (!bones.has(bone)) c.fail('CONFIG_NAME_RESOLVES', `config.regions.${part}`, `names the bone ${show(bone)} for the part "${part}", which config.bones does not declare; a declared bone is required`);
  }
}

function checkCloth(c: Check, v: Json): void {
  return validateCloth(c, v, {
    recipe: (path, value) => c.object(path, value, ['links', 'wind', 'gravity'], ['chains', 'split', 'length_ratio', 'strength', 'damping', 'alternate_damping', 'translate', 'swing', 'part', 'parts', 'influence', 'extent']),
    split: (path, value) => c.object(path, value, ['at', 'into'], ['hold_tip']),
    influence: (path, value) => c.object(path, value, ['across', 'max', 'shape'], ['radius']),
    strength: (path, value) => c.object(path, value, ['trunk', 'branch', 'edge'], []),
    swing: (path, value) => c.object(path, value, ['scales'], []),
  });
}

/**
 * `propose --cloth`'s loader (issue #364): the `cloth` door — `key` and
 * `cloth`, under the full loader's rules for each — and nothing else read.
 * Every other key must still be one a config knows.
 */
export function loadClothConfig(path: string): { key: string; cloth: ClothRecipes } {
  const raw = readConfigFile(path);
  const c = new Check();
  const required = topRequired('cloth');
  const top = c.object('config', raw, required, TOP_KEYS.filter((k) => !required.includes(k)));
  if (top === null) refuseIfAny(c.problems);
  const t = top as Record<string, Json>;
  if ('depth' in t) checkDepthConfig(imageReaders, c, t.depth);
  if ('waist' in t) checkWaistDeclaration(c, t.waist);
  if ('key' in t) c.string('config.key', t.key);
  if ('cloth' in t) checkCloth(c, t.cloth);
  refuseIfAny(c.problems);
  return raw as { key: string; cloth: ClothRecipes };
}

// Keep the turn schema beside the other object key lists read by TY14.
const turnReaders: TurnReaders = {
  roles: (c, path, value) => c.object(path, value, ['roles'], ['pivot', 'depths', 'counter', 'grid', 'unitDepths', 'boundaryDepths', 'head', 'deform', 'band', 'radius', 'surface', 'body']),
  bodyOnly: (c, path, value) => c.object(path, value, ['body'], ['pivot', 'depths', 'roles', 'counter', 'grid', 'unitDepths', 'boundaryDepths', 'head', 'deform', 'band', 'radius', 'surface']),
  depths: (c, path, value) => c.object(path, value, ['pivot', 'depths'], ['roles', 'counter', 'grid', 'unitDepths', 'boundaryDepths', 'head', 'deform', 'band', 'radius', 'surface', 'body']),
  boundary: (c, path, value) => c.object(path, value, ['neighbour', 'band'], []),
  body: (c, path, value) => c.object(path, value, ['roles'], ['pivot', 'bone', 'slider', 'counter', 'grid', 'unitDepths', 'boundaryDepths']),
  surface: (c, path, value) => c.object(path, value, [], ['radius']),
  head: (c, path, value) => c.object(path, value, [], ['pivot', 'radius']),
  band: (c, path, value) => c.object(path, value, [], ['yaw', 'pitch']),
};

/** The operation has no implicit selector, fitted position or tuning coefficient. */
function checkWaistDeclaration(c: Check, raw: Json): void {
  const fields = ['top', 'bottom', 'upper', 'lower', 'bone', 'constraint'] as const;
  const o = c.object('config.waist', raw, ['top', 'bottom', 'upper', 'lower', 'bone', 'constraint'], []);
  if (o === null) return;
  for (const field of fields) if (field in o) c.string(`config.waist.${field}`, o[field]);
  for (const [a, b] of [['top', 'bottom'], ['upper', 'lower']] as const) if (typeof o[a] === 'string' && o[a] === o[b]) c.fail('CONFIG_WAIST_BINDING', `config.waist.${a}`, `matches ${b} ${JSON.stringify(o[b])}; two distinct names are required`);
}

// Keep object key lists at the loader entry for TY14's field inventory.
// Validators invoke the readers where each shape is checked, preserving problem order.
const imageReaders: ImageReaders = {
  generation: (c, value) => c.object('config.generation', value, GENERATION_REQUIRED, ['pose', 'control']),
  lora: (c, path, value) => c.object(path, value, ['name', 'strength'], ['strength_clip']),
  sampler: (c, path, value) => c.object(path, value, ['steps', 'cfg', 'sampler', 'scheduler'], []),
  control: (c, path, value) => c.object(path, value, ['skeleton', 'strength', 'end_percent'], ['model']),
  armSplit: (c, path, value) => c.object(path, value, ['order'], ['x', 'line']),
  depth: (c, value) => c.object('config.depth', value, [], ['zScale', 'full', 'head']),
  depthSheet: (c, path, value) => c.object(path, value, ['image'], ['near', 'zScale']),
  depthRun: (c, path, value) => c.object(path, value, [], ['layers', 'atlas']),
};

const assemblySourceReaders: AssemblySourceReaders = {
  hiddenExtentNameProblems,
  paintingExtensionProblems,
  paintingExtension: (c, path, value) => c.object(path, value, ['part', 'band', 'max_distance'], ['min_held_alpha', 'order']),
  edgeSplit: (c, path, value) => c.object(path, value, ['over', 'under', 'band'], []),
  hiddenExtent: (c, path, value) => c.object(path, value, ['part', 'occluder'], []),
  occluder: (c, path, value) => c.object(path, value, ['image', 'sha256', 'under', 'rgb_within'], ['over', 'plate', 'part', 'grow', 'guard']),
  occluderTake: (c, path, value) => c.object(path, value, ['run', 'run_dir', 'st_input', 'part', 'tag', 'occluder'], ['crop']),
  partTake: (c, path, value) => c.object(path, value, ['run', 'run_dir', 'st_input', 'part', 'seed'], ['reference', 'crop']),
  tagTake: (c, path, value) => c.object(path, value, ['run', 'run_dir', 'st_input', 'tags'], ['crop']),
  takeCrop: (c, path, value) => c.object(path, value, ['box', 'resample'], []),
  takeReference: (c, path, value) => c.object(path, value, ['sha256'], ['source', 'painting']),
  editedParts: (c, path, value) => c.object(path, value, ['dir', 'receipts'], []),
  editedPartReceipt: (c, path, value) => c.object(path, value, ['part', 'file', 'sha256', 'from_sha256'], ['editor', 'producer']),
  editorReceipts: (c, path, value) => c.object(path, value, ['receipts'], ['required', 'trace_parts']),
  editorReceipt: (c, path, value) => c.object(path, value, ['file', 'sha256', 'from_sha256', 'editor'], []),
};

const assemblyPlanReaders: AssemblyPlanReaders = {
  sources: assemblySourceReaders,
  assemble: (c, value, required) => c.object('config.assemble', value, required.filter((k) => k !== 'plan'), ['plan', 'extend_below_crop', 'patches', 'cuts', 'alternates', 'head_face_underfill', 'yield_refused', 'stage_map', 'keep_under_occluders', 'require_hidden_extent', 'extend_painting', 'edge_splits', 'take', 'seam', 'project', 'ground', 'editor_receipts', 'edited_parts', 'occluders']),
  extendBelowCrop: (c, path, value) => c.object(path, value, ['part', 'run', 'tag'], ['edges']),
  cut: (c, path, value) => c.object(path, value, ['from', 'into', 'polygon', 'draw', 'overlap'], ['under', 'under_fill']),
  cutUnder: (c, path, value) => c.object(path, value, ['plate'], []),
  cutDraw: (c, path, value) => c.object(path, value, ['before'], []),
  patch: (c, path, value) => c.object(path, value, ['name', 'box', 'alpha', 'draw'], []),
  patchDraw: (c, path, value) => c.object(path, value, ['before'], []),
};

const alternateReaders: AlternateReaders = {
  cuts: assemblyPlanReaders,
  alternate: (c, path, value) => c.object(path, value, ['name'], ['source', 'full', 'head', 'parts', 'hides', 'head_box', 'cuts', 'skeleton', 'anchor', 'drawn', 'tips', 'front', 'layers', 'focus', 'base_anchor']),
};

const meshShapeReaders: MeshShapeReaders = {
  contour: (c, path, value) => c.object(path, value, ['tolerance', 'margin', 'spacing'], ['maxEdge', 'budget', 'stray', 'bridges', 'regions', 'bust']),
  contourRegion: (c, path, value, own) => c.object(path, value, ['name', 'shape', 'bone', 'spacing', 'band', ...own], ['cover', 'falloff']),
  bust: (c, path, value) => c.object(path, value, ['apex_r', 'apex_l', 'cleavage'], ['alpha', 'clearance', 'bone_r', 'bone_l', 'spacing']),
  automatic: (c, path, value) => c.object(path, value, ['source', 'sourceBounds', 'targets', 'influences', 'budget', 'minArtSamples', 'motion'], ['protect', 'regions', 'boundaryRuns', 'retriangulate', 'removalOrder', 'stimulus']),
  boundaryRuns: (c, path, value) => c.object(path, value, ['maxVertices'], []),
  autoMotion: (c, path, value) => c.object(path, value, ['maxLocalDeformation'], ['maxStretch', 'minStretch', 'deformMayFold', 'gradation', 'selection', 'residual']),
  residual: (c, at, m) => c.object(`${at}.motion.residual`, m.residual, ['maxResidual'], []),
  selection: (c, path, value) => c.object(path, value, ['policy', 'maxProbes'], []),
  autoSource: (c, path, value) => c.object(path, value, ['tolerance', 'margin', 'spacing'], ['stray']),
  fit: (c, path, value) => c.object(path, value, ['minCoverage', 'maxOvershoot', 'maxUndercut'], []),
  targets: (c, path, value) => c.object(path, value, ['artFit', 'maxBoundaryDeviation'], ['minAngle']),
  autoInfluences: (c, path, value) => c.object(path, value, ['maxInfluences', 'minWeight'], []),
  budget: (c, at, o) => c.object(`${at}.budget`, o.budget, ['maxCandidates'], []),
  autoRegion: (c, path, value, own) => c.object(path, value, ['name', 'shape', 'maxEdgeLength', 'transition', 'grade', 'minArtSamples', ...own], ['bone', 'band']),
  protect: (c, path, value) => c.object(path, value, [], ['hull', 'vertices', 'edges', 'regionBoundaries', 'weightJump', 'influences']),
  shapeFields: (shape) => {
    const own = shape === 'circle' ? ['cx', 'cy', 'r'] : shape === 'polygon' ? ['points'] : [];
    return own;
  },
};

const meshReaders: MeshReaders = {
  shape: meshShapeReaders,
  foreignInfluenceFields: INFLUENCE_FOREIGN_FIELDS,
  mesh: (c, path, value) => c.object(path, value, [], ['grid', 'r', 'segments', 'contour', 'auto', 'exponent', 'rule', 'ribs', 'influences', 'stray', 'influence', 'gather', 'explicit', 'fixed_above']),
  fixedAbove: (c, path, value) => c.object(path, value, ['row', 'bones'], []),
  vertexWeight: (c, path, value) => c.object(path, value, ['bone', 'x', 'y', 'weight'], []),
  explicit: (c, path, value) => c.object(path, value, ['image_sha256', 'region_sha256'], ['uvs', 'triangles', 'hull', 'weights', 'islands']),
  island: (c, path, value) => c.object(path, value, ['slot', 'uvs', 'triangles', 'hull', 'weights'], ['bone', 'before']),
  influence: (c, path, value) => c.object(path, value, ['cell', 'radius', 'across', 'max', 'shape'], ['hold_tip']),
  stimulus: (c, path, value) => c.object(path, value, ['chain', 'degrees'], []),
  influenceLimit: (c, path, value) => c.object(path, value, [], ['maxInfluences', 'floor']),
  rib: (c, path, value) => c.object(path, value, ['stations'], []),
};

const limbReaders: LimbReaders = {
  limb: (c, path, value) => c.object(path, value, ['segments'], ['split', 'layout', 'front']),
  split: (c, path, value) => c.object(path, value, [], ['line', 'edge']),
  segment: (c, path, value) => c.object(path, value, ['part', 'from', 'bone'], ['joint', 'range', 'cap', 'edge', 'cap_shape', 'cut_band', 'hybrid']),
  hybrid: (c, path, value) => c.object(path, value, ['part'], ['width']),
  front: (c, path, value) => c.object(path, value, ['parts', 'after'], []),
  layout: (c, path, value) => c.object(path, value, [], ['before', 'after', 'parts']),
  layoutTarget: (c, path, value) => c.object(path, value, [], ['limb', 'part']),
};

const idleReaders: IdleReaders = {
  blinkStill: (c, path, value) => c.object(path, value, ['row', 'bone'], []),
  motion: (c, value) => c.object('config.motion', value, ['duration', 'tracks'], ['blink', 'animations_from']),
  chainTrack: (c, path, value) => c.object(path, value, ['chain', 'amps', 'period', 'phase', 'lag'], []),
  singleTrack: (c, path, value) => c.object(path, value, ['bone', 'prop', 'amp', 'period', 'phase'], ['base']),
  blink: (c, path, value) => c.object(path, value, ['t', 'eyes', 'squash'], ['brows', 'brow_drop', 'still', 'more']),
  stop: (c, path, value) => c.object(path, value, ['chain', 'against', 'at', 'inward', 'outward'], ['links', 'lower']),
  stopLower: (c, path, value) => c.object(path, value, ['inward', 'outward'], []),
};
