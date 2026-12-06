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
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { documentPageLookup, readModel, type ModelPageRegion } from '@rig-c/core/core';
import { CandidateAtlasError, CandidatePairError, CoreInputError, loadCandidate, PoserChoiceError, projector, renderFrame, SpineRuntimeError, throughPoser, type Piece, type Quad, type Viewport } from '@rig-c/core/render-shared';
import { deformSliderCombinationProblem, type RigStop } from '@rig-c/core/rig';
import partsPackage from '../package.json' with { type: 'json' };
import { checkStage, gateThroughRigc, type Log } from './build.ts';
import { ACCEPTABLE_BARS, barsNotMet, barsSummary, CHECK_SPEC, type CheckReport, COMPOSE_PREVIEW_LOOP_SEAM_DETAIL, DEFAULT_PACK_SHAPE, DEFAULT_PAGE_EDGES, IDLE_FPS, LOOP_SEAM_BAR_UNMET, type LoopSeamRequest, MOTION_SEAM_LINE, type PackMode, parsePageSize, requirementsNotPass, type RigcRunner } from './check.ts';
import { COMPOSE_SEAMS_CORE, COMPOSE_SEAMS_DIR, COMPOSE_SEAMS_OFF, type ComposeSeamRequest, writeComposeSeams } from './compose-seams.ts';
import { CONSTRAINT_BONE_FIELDS, editorReceiptProblems, ROOT_BONE } from './config.ts';
import { cropToSpineY } from './coords.ts';
import { failLine, PartsError, type Problem, refuseIfAny } from './errors.ts';
import { physicsOnlyClips } from './physics-clips.ts';
import { readParts } from './parts.ts';
import { missingReceipts, readEditorReceipts, type EditorReceipts } from './editreceipt.ts';
import { edgeLength } from './length.ts';
import type { MotionSpec } from './motion.ts';
import { decodePngBytes } from './raster/png.ts';
import type { Raster } from './raster/types.ts';
import { clearComposeRun, COMPOSE_RUN_FILE, COMPOSE_RUN_SPEC, type ComposeRun, type RunStampFileEntry } from './runstamp.ts';
import { readRequirements, type RequirementsFile } from './requirements.ts';
import { OFFSET_PLACES, rigJsonText, type RigSpec } from './rig.ts';
import { pyRound } from './round.ts';
import {
  FORCE_PHYSICS_TRACK_PROPERTIES, isSceneBoneProperty, mergeSceneAnimations, readSceneAnimations, readSceneCamera, repeatSceneAnimations, resolveSceneCamera,
  sceneBoneContext, sceneClipLoopProblems, sceneDrivenTakes, sceneRepeatCurveProblems, sceneRepeatSourceLoopProblems,
  UNSCALED_PHYSICS_TRACK_PROPERTIES,
  type ResolvedSceneCamera, type ResolvedSceneCameraTrack, type SceneAnimations, type SceneCamera, type SceneCameraSample,
  type SceneChannelAudit, type SceneDrivenTake, type ScenePlacementPivot,
} from './sceneclips.ts';
import { repeatSceneKeys, type SceneRepeatSeam } from './scenerepeat.ts';

/** The scene file's `spec`. */
export const SCENE_SPEC = 'spine-parts-scene/1';

/** `scene.json`'s `spec`: what `compose` writes beside its outputs. */
export const SCENE_REPORT_SPEC = 'spine-parts-scene-report/1';
export const SCENE_CAMERA_REPORT_SPEC = 'spine-parts-scene-report/2';

/** The file `compose` writes beside `rig/` and `check/`. */
export const SCENE_REPORT_FILE = 'scene.json';

export const COMPOSE_REFUSAL_SPEC = 'rig-compose-refusal/1';
export const COMPOSE_REFUSAL_FILE = 'compose-refusal.json';

/** Between a character's id and a name it owns. */
export const PREFIX_SEP = ':';

/** Between a character's id and an image file it owns — see the module comment for why not {@link PREFIX_SEP}. */
export const IMAGE_SEP = '.';

/** The plate's bone, slot and attachment name, and its image file. */
export const PLATE = 'plate';
export const PLATE_IMAGE = 'plate.png';

const PLACEMENT_BONE = 'placement';

/** What the author says the plate's pixels are. Recorded; judged by nothing. */
export const PROVENANCES = ['observed', 'generated', 'unknown'] as const;
export type Provenance = (typeof PROVENANCES)[number];

/** Every path `compose` writes under `--out`, relative — and so every path it clears first. */
export const COMPOSE_OWNS: readonly string[] = ['rig', 'check', SCENE_REPORT_FILE, COMPOSE_RUN_FILE, COMPOSE_REFUSAL_FILE, COMPOSE_SEAMS_DIR];

/** `<id>:<name>`. */
export function prefixed(id: string, name: string): string {
  return `${id}${PREFIX_SEP}${name}`;
}

/** `<id>.<file>`. */
export function imageName(id: string, file: string): string {
  return `${id}${IMAGE_SEP}${file}`;
}

// ---------------------------------------------------------------------------
// the scene file
// ---------------------------------------------------------------------------

export interface SceneCharacter {
  id: string;
  /** As written, and resolved against the scene file's directory. */
  build: string;
  buildDir: string;
  offset: [number, number];
  /** {@link SceneCharacter.scale}: the character's size on the canvas, 1 (as built) when the file leaves it out (issue #197). */
  scale: number;
  /** Allow placed part bounds to cross the canvas edge (issue #1491). */
  canvas_clip?: true;
  /** Add a character-local translation target for scene-authored motion. */
  placement_pivot?: true;
  /** Total number of source idle periods within the declared scene idle. */
  idle_repeats?: number;
  /** Physics-only clips carried into idle by whole periods, or explicitly left beside it. */
  with_idle?: Record<string, number | false>;
  /** The bars this character's own check may have failed and still be taken (issue #203), as the file lists them; empty when it lists none. */
  accept: string[];
}

export interface ScenePlate {
  image: string;
  imagePath: string;
  provenance: Provenance;
  editor_receipts?: EditorReceipts;
  note: string | null;
}

/** An opt-in layer. at is the image top-left in canvas pixels, y down; no scale. */
export interface NamedScenePlate extends ScenePlate {
  name: string;
  at: [number, number];
  opaque_backdrop?: boolean;
}

/** Separate from character image names; collisions are still refused before emission. */
export function plateImageName(index: number): string {
  return `scene-plate.${index}.png`;
}

export interface SceneFile {
  path: string;
  /** Hash of the exact bytes parsed by loadScene, before any gate runs. */
  sha256: string;
  canvas: { width: number; height: number };
  plate: ScenePlate | null;
  plates?: NamedScenePlate[];
  animations?: SceneAnimations;
  repeats?: Record<string, number>;
  camera?: SceneCamera;
  characters: SceneCharacter[];
  order: string[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function show(v: unknown): string {
  const s = JSON.stringify(v);
  return s === undefined ? String(v) : s.length > 80 ? `${s.slice(0, 77)}...` : s;
}

/** An annotation (`note`, `*_note`, a string) or a project's record (`x-…`, any value): read by nothing, as in the config and the requirements file. */
function freeKey(key: string, value: unknown): boolean {
  if (key.length > 2 && key.startsWith('x-')) return true;
  return (key === 'note' || key.endsWith('_note')) && typeof value === 'string';
}

/**
 * Why `id` cannot be a character's id, or null. Empty, or holding the
 * {@link PREFIX_SEP} — settled in #74: a prefixed name splits at its first
 * colon, so an id holding one would read as another. And, because an id
 * begins an image file's name ({@link imageName}), a `/` or `\` or a leading
 * `.` — the rule `parts.json` holds a part name to.
 */
export function idProblem(id: string): string | null {
  if (id === '') return 'is empty; an id names its character in every prefixed name, so one is required';
  if (id.includes(PREFIX_SEP)) return `holds "${PREFIX_SEP}", which separates an id from the name it prefixes, so "${id}${PREFIX_SEP}x" would not read back as one id and one name`;
  if (/[\\/]/.test(id) || id.startsWith('.')) return `begins every image file of its character ("${id}${IMAGE_SEP}<file>.png"), so a "/", a "\\" or a leading "." is refused, as in a part name`;
  return null;
}

/**
 * `SCENE_ACCEPT_KNOWN` for every name of an accept list (`--accept`, or a
 * character's `accept`) that is not one of {@link ACCEPTABLE_BARS}: the gate
 * is named as rig-c's and never accepted, anything else as no bar `check`
 * holds a build to (issue #203).
 */
export function acceptProblems(names: readonly string[], where: string): Problem[] {
  const out: Problem[] = [];
  names.forEach((n, i) => {
    if (ACCEPTABLE_BARS.includes(n)) return;
    const at = `${where}[${i}]`;
    if (n === 'gate') out.push({ code: 'SCENE_ACCEPT_KNOWN', object: at, detail: `is "gate", rig-c's gate, which is never accepted — a build rig-c refused is not a rig; one of ${ACCEPTABLE_BARS.join(', ')} is required` });
    else out.push({ code: 'SCENE_ACCEPT_KNOWN', object: at, detail: `is ${show(n)}, which names no bar check holds a build to; one of ${ACCEPTABLE_BARS.join(', ')} (as check's summary names them) is required` });
  });
  return out;
}

/**
 * Read and shape-check a scene file. Every problem is collected before one
 * refusal: the file, `spec`, `canvas` (two positive integers), `plate`
 * (optional, with required `image` and `provenance` and optional `note`
 * and `editor_receipts` with the shared ledger shape), `characters` (at
 * least one; each `id`, `build`, `offset`), `order` (a list of strings), and
 * any key the format does not read. Resolving the ids and slots `order`
 * names is {@link composeScene}'s, which has the builds.
 */
export function loadScene(path: string): SceneFile {
  return parseScene(readSceneSource(path));
}

type SceneSource = { at: string; bytes: Buffer; sha256: string } | { problem: Problem };

function readSceneSource(path: string): SceneSource {
  const at = resolve(path);
  if (!existsSync(at) || !statSync(at).isFile()) {
    return { problem: { code: 'SCENE_FILE', object: at, detail: `no such file; a ${SCENE_SPEC} file is required` } };
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(at);
  } catch (err) {
    return { problem: { code: 'SCENE_FILE', object: at, detail: `${(err as Error).message}; a JSON object is required` } };
  }
  return { at, bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
}

function parseScene(source: SceneSource): SceneFile {
  if ('problem' in source) throw new PartsError([source.problem]);
  const { at, bytes, sha256 } = source;
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString('utf8'));
  } catch (err) {
    refuseIfAny([{ code: 'SCENE_FILE', object: at, detail: `${(err as Error).message}; a JSON object is required` }]);
  }
  if (!isRecord(raw)) refuseIfAny([{ code: 'SCENE_FILE', object: at, detail: `is ${show(raw)}; a JSON object is required` }]);
  const o = raw as Record<string, unknown>;
  const { camera: rawCamera, ...fields } = o;
  const base = dirname(at);
  const problems: Problem[] = [];
  const fail = (code: string, object: string, detail: string): void => {
    problems.push({ code, object, detail });
  };
  const known = (obj: Record<string, unknown>, where: string, keys: readonly string[]): void => {
    for (const [k, v] of Object.entries(obj)) {
      if (!keys.includes(k) && !freeKey(k, v)) fail('SCENE_KEY_KNOWN', `${where}.${k}`, `is a key ${SCENE_SPEC} does not read; it reads ${keys.join(', ')} (and "note", "…_note" strings and "x-…" records, which nothing reads)`);
    }
  };
  const sceneKeys = ['spec', 'canvas', 'plate', 'plates', 'characters', 'order', 'animations'];
  if ('repeats' in o) sceneKeys.push('repeats');
  known(fields, 'scene', sceneKeys);
  if (o.spec !== SCENE_SPEC) fail('SCENE_SPEC', 'scene.spec', `is ${show(o.spec)}; "${SCENE_SPEC}" is required`);

  // canvas
  let canvas = { width: 0, height: 0 };
  if (!('canvas' in o)) fail('SCENE_FIELD_PRESENT', 'scene.canvas', 'is absent and required; {"width": W, "height": H}, the shared stage in canvas px');
  else if (!isRecord(o.canvas)) fail('SCENE_FIELD_TYPE', 'scene.canvas', `is ${show(o.canvas)}; {"width": W, "height": H} is required`);
  else {
    known(o.canvas, 'scene.canvas', ['width', 'height']);
    for (const k of ['width', 'height'] as const) {
      const v = o.canvas[k];
      if (!(k in o.canvas)) fail('SCENE_FIELD_PRESENT', `scene.canvas.${k}`, 'is absent and required; a positive integer of canvas px');
      else if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) fail('SCENE_FIELD_TYPE', `scene.canvas.${k}`, `is ${show(v)}; a positive integer of canvas px is required`);
      else canvas = { ...canvas, [k]: v };
    }
  }

  // plate
  let plate: ScenePlate | null = null;
  if ('plate' in o) {
    const p = o.plate;
    if (!isRecord(p)) fail('SCENE_FIELD_TYPE', 'scene.plate', `is ${show(p)}; {"image": "<png>", "provenance": ${PROVENANCES.map((x) => `"${x}"`).join(' | ')}} is required when the key is present`);
    else {
      known(p, 'scene.plate', ['image', 'provenance', 'note', 'editor_receipts']);
      if ('editor_receipts' in p) {
        problems.push(...editorReceiptProblems(p.editor_receipts, 'scene.plate.editor_receipts').map((problem) => ({ ...problem, code: 'SCENE_EDITOR_RECEIPT' })));
      }
      const image = p.image;
      const prov = p.provenance;
      if (!('image' in p)) fail('SCENE_FIELD_PRESENT', 'scene.plate.image', 'is absent and required; the plate PNG, relative to the scene file');
      else if (typeof image !== 'string' || image === '') fail('SCENE_FIELD_TYPE', 'scene.plate.image', `is ${show(image)}; a path is required`);
      if (!('provenance' in p)) fail('SCENE_FIELD_PRESENT', 'scene.plate.provenance', `is absent and required; one of ${PROVENANCES.join(', ')} — what the plate's pixels are, which the author states and nothing judges`);
      else if (typeof prov !== 'string' || !(PROVENANCES as readonly string[]).includes(prov)) fail('SCENE_PLATE_PROVENANCE', 'scene.plate.provenance', `is ${show(prov)}; one of ${PROVENANCES.join(', ')} is required`);
      if (typeof image === 'string' && image !== '' && typeof prov === 'string' && (PROVENANCES as readonly string[]).includes(prov)) {
        plate = { image, imagePath: resolve(base, image), provenance: prov as Provenance, ...('editor_receipts' in p ? { editor_receipts: p.editor_receipts as EditorReceipts } : {}), note: typeof p.note === 'string' ? p.note : null };
      }
    }
  }

  // Named layers are opt-in; keep the legacy plate reader and its bytes intact.
  const plates: NamedScenePlate[] = [];
  if ('plates' in o) {
    if (!Array.isArray(o.plates)) fail('SCENE_FIELD_TYPE', 'scene.plates', `is ${show(o.plates)}; a list of named plates is required`);
    else {
      const seen = new Map<string, number>();
      o.plates.forEach((p, i) => {
        const where = `scene.plates[${i}]`;
        if (!isRecord(p)) { fail('SCENE_FIELD_TYPE', where, `is ${show(p)}; {name, image, provenance, at} is required`); return; }
        known(p, where, ['name', 'image', 'provenance', 'at', 'opaque_backdrop', 'editor_receipts', 'note']);
        for (const key of ['name', 'image', 'provenance']) {
          if (!(key in p)) fail('SCENE_FIELD_PRESENT', `${where}.${key}`, 'is absent and required');
          else if (typeof p[key] !== 'string' || p[key] === '') fail('SCENE_FIELD_TYPE', `${where}.${key}`, `is ${show(p[key])}; a nonempty string is required`);
        }
        if (typeof p.name === 'string' && p.name !== '') {
          const first = seen.get(p.name);
          if (first !== undefined) fail('SCENE_PLATE_NAME_UNIQUE', `${where}.name`, `is ${show(p.name)}, also declared at scene.plates[${first}]; every plate has one name`);
          else seen.set(p.name, i);
        }
        if (typeof p.provenance === 'string' && !(PROVENANCES as readonly string[]).includes(p.provenance)) fail('SCENE_PLATE_PROVENANCE', `${where}.provenance`, `is ${show(p.provenance)}; one of ${PROVENANCES.join(', ')} is required`);
        const at = p.at;
        const placed = Array.isArray(at) && at.length === 2 && at.every(v => typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v));
        if (!placed) fail('SCENE_PLATE_AT', `${where}.at`, `is ${show(at)}; [x, y], two finite integers locating the image top-left in canvas pixels (y down), is required; negative and outside coordinates are allowed`);
        if ('opaque_backdrop' in p && typeof p.opaque_backdrop !== 'boolean') fail('SCENE_FIELD_TYPE', `${where}.opaque_backdrop`, `is ${show(p.opaque_backdrop)}; a boolean is required`);
        if ('editor_receipts' in p) problems.push(...editorReceiptProblems(p.editor_receipts, `${where}.editor_receipts`).map(problem => ({ ...problem, code: 'SCENE_EDITOR_RECEIPT' })));
        if (typeof p.name === 'string' && p.name !== '' && typeof p.image === 'string' && p.image !== '' && (PROVENANCES as readonly unknown[]).includes(p.provenance) && placed) {
          plates.push({ name: p.name, image: p.image, imagePath: resolve(base, p.image), provenance: p.provenance as Provenance, at: at as [number, number], note: typeof p.note === 'string' ? p.note : null,
            ...('opaque_backdrop' in p ? { opaque_backdrop: p.opaque_backdrop as boolean } : {}),
            ...('editor_receipts' in p ? { editor_receipts: p.editor_receipts as EditorReceipts } : {}) });
        }
      });
    }
  }

  // characters
  const characters: SceneCharacter[] = [];
  if (!('characters' in o)) fail('SCENE_FIELD_PRESENT', 'scene.characters', 'is absent and required; a list of {"id", "build", "offset"}, at least one');
  else if (!Array.isArray(o.characters) || o.characters.length === 0) fail('SCENE_FIELD_TYPE', 'scene.characters', `is ${show(o.characters)}; a list of at least one {"id", "build", "offset"} is required`);
  else {
    const seen = new Map<string, number>();
    o.characters.forEach((c, i) => {
      const where = `scene.characters[${i}]`;
      if (!isRecord(c)) {
        fail('SCENE_FIELD_TYPE', where, `is ${show(c)}; {"id", "build", "offset"} is required`);
        return;
      }
      const keys = ['id', 'build', 'offset', 'scale', 'accept', 'canvas_clip'];
      if ('placement_pivot' in c) keys.push('placement_pivot'); // Keep the default unknown-key diagnostic byte-stable.
      if ('idle_repeats' in c) keys.push('idle_repeats');
      if ('with_idle' in c) keys.push('with_idle');
      known(c, where, keys);
      let ok = true;
      for (const k of ['id', 'build', 'offset']) {
        if (!(k in c)) {
          fail('SCENE_FIELD_PRESENT', `${where}.${k}`, `is absent and required${k === 'offset' ? '; [x, y], the translation from the build\'s rig px to canvas px — (0, 0) is written, never assumed' : ''}`);
          ok = false;
        }
      }
      const id = c.id;
      if ('id' in c && typeof id !== 'string') {
        fail('SCENE_FIELD_TYPE', `${where}.id`, `is ${show(id)}; a string is required`);
        ok = false;
      } else if (typeof id === 'string') {
        const why = idProblem(id);
        if (why !== null) {
          fail('SCENE_ID_FORM', `${where}.id`, `"${id}" ${why}`);
          ok = false;
        }
        const first = seen.get(id);
        if (first !== undefined) {
          fail('SCENE_ID_UNIQUE', `${where}.id`, `is "${id}", the id of scene.characters[${first}] too; an id is the prefix that keeps a name to one character, so each must be unique`);
          ok = false;
        } else seen.set(id, i);
      }
      if ('build' in c && (typeof c.build !== 'string' || c.build === '')) {
        fail('SCENE_FIELD_TYPE', `${where}.build`, `is ${show(c.build)}; the directory a green \`rig-parts build\` wrote (its --out), relative to the scene file, is required`);
        ok = false;
      }
      const off = c.offset;
      if ('offset' in c && !(Array.isArray(off) && off.length === 2 && off.every((v) => typeof v === 'number' && Number.isFinite(v)))) {
        fail('SCENE_FIELD_TYPE', `${where}.offset`, `is ${show(off)}; [x, y], two finite numbers of canvas px, is required`);
        ok = false;
      }
      const sc = c.scale;
      if ('scale' in c && !(typeof sc === 'number' && Number.isFinite(sc) && sc > 0)) {
        fail('SCENE_FIELD_TYPE', `${where}.scale`, `is ${show(sc)}; a positive finite number is required — the character's size on the canvas about its stage's top-left corner, 1 drawing it as built (the default when the key is absent)`);
        ok = false;
      }
      if ('canvas_clip' in c && c.canvas_clip !== true) {
        fail('SCENE_FIELD_TYPE', `${where}.canvas_clip`, `is ${show(c.canvas_clip)}; literal true is required when the key is present — omit it to require containment on the canvas`);
        ok = false;
      }
      if ('placement_pivot' in c && c.placement_pivot !== true) {
        fail('SCENE_FIELD_TYPE', `${where}.placement_pivot`, `is ${show(c.placement_pivot)}. Literal true is required when the key is present`);
        ok = false;
      }
      const repeats = c.idle_repeats;
      if ('idle_repeats' in c && !(typeof repeats === 'number' && Number.isSafeInteger(repeats) && repeats >= 2)) {
        fail('SCENE_REPEAT_COUNT', `${where}.idle_repeats`, `is ${show(repeats)}. Declare a safe integer of 2 or more, or omit the field to use one source period`);
        ok = false;
      }
      let withIdle: SceneCharacter['with_idle'];
      if ('with_idle' in c) {
        if (!isRecord(c.with_idle)) {
          fail('SCENE_FIELD_TYPE', `${where}.with_idle`, `is ${show(c.with_idle)}. An object mapping physics-only clip names to repeat counts or false is required`);
          ok = false;
        } else {
          const entries: Array<[string, number | false]> = [];
          for (const [clip, count] of Object.entries(c.with_idle)) {
            if (count === false || (typeof count === 'number' && Number.isSafeInteger(count) && count >= 1)) entries.push([clip, count]);
            else {
              fail('SCENE_REPEAT_COUNT', `${where}.with_idle[${show(clip)}]`, `is ${show(count)}. A safe integer of 1 or more, or false, is required`);
              ok = false;
            }
          }
          withIdle = Object.fromEntries(entries);
        }
      }
      const acc = c.accept;
      if ('accept' in c) {
        if (!(Array.isArray(acc) && acc.every((v) => typeof v === 'string'))) {
          fail('SCENE_FIELD_TYPE', `${where}.accept`, `is ${show(acc)}; a list of bar names is required — the bars this character's own check may fail and still be composed, one of ${ACCEPTABLE_BARS.join(', ')} each`);
          ok = false;
        } else {
          const named = acceptProblems(acc as string[], `${where}.accept`);
          problems.push(...named);
          if (named.length > 0) ok = false;
        }
      }
      if (ok) characters.push({
        id: id as string,
        build: c.build as string,
        buildDir: resolve(base, c.build as string),
        offset: [(off as number[])[0], (off as number[])[1]],
        scale: 'scale' in c ? (sc as number) : 1,
        accept: 'accept' in c ? [...(acc as string[])] : [],
        ...(c.canvas_clip === true ? { canvas_clip: true } : {}),
        ...(c.placement_pivot === true ? { placement_pivot: true } : {}),
        ...(typeof repeats === 'number' ? { idle_repeats: repeats } : {}),
        ...(withIdle === undefined ? {} : { with_idle: withIdle }),
      });
    });
  }

  // order
  const order: string[] = [];
  if (!('order' in o)) fail('SCENE_FIELD_PRESENT', 'scene.order', 'is absent and required; the declared draw order, back to front: character ids and "<id>:<slot>" entries, every slot once — nothing infers it');
  else if (!Array.isArray(o.order)) fail('SCENE_FIELD_TYPE', 'scene.order', `is ${show(o.order)}; a list of strings is required`);
  else {
    o.order.forEach((e, i) => {
      if (typeof e !== 'string' || e === '') fail('SCENE_FIELD_TYPE', `scene.order[${i}]`, `is ${show(e)}; a character id or "<id>${PREFIX_SEP}<slot>" is required`);
      else order.push(e);
    });
  }
  let animations: SceneAnimations | undefined;
  if ('animations' in o) {
    try { animations = readSceneAnimations(o.animations, at); }
    catch (err) {
      if (!(err instanceof PartsError)) throw err;
      problems.push(...err.problems);
    }
  }
  let camera: SceneCamera | undefined;
  if ('camera' in o) {
    try { camera = readSceneCamera(rawCamera); }
    catch (err) {
      if (!(err instanceof PartsError)) throw err;
      problems.push(...err.problems);
    }
  }
  let repeats: SceneFile['repeats'];
  if ('repeats' in o) {
    if (!isRecord(o.repeats)) fail('SCENE_FIELD_TYPE', 'scene.repeats', `is ${show(o.repeats)}. An object mapping take names to repeat counts is required`);
    else {
      const entries: Array<[string, number]> = [];
      for (const [take, count] of Object.entries(o.repeats)) {
        if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 2) entries.push([take, count]);
        else fail('SCENE_REPEAT_COUNT', `scene.repeats[${show(take)}]`, `is ${show(count)}. A safe integer of 2 or more is required`);
      }
      repeats = Object.fromEntries(entries);
    }
  }
  if (!(isRecord(o.animations) && Object.hasOwn(o.animations, 'idle'))) {
    for (const c of characters) if (c.idle_repeats !== undefined) {
      fail('SCENE_REPEAT_IDLE_REQUIRED', 'scene.animations.idle', `is absent for character ${show(c.id)} with idle_repeats ${c.idle_repeats}. Declare the scene idle and its duration`);
    }
  }
  refuseIfAny(problems);
  return { path: at, sha256, canvas, plate, ...('plates' in o ? { plates } : {}), ...(animations === undefined ? {} : { animations }),
    ...(repeats === undefined ? {} : { repeats }), ...(camera === undefined ? {} : { camera }), characters, order };
}

// ---------------------------------------------------------------------------
// a character's build
// ---------------------------------------------------------------------------

/** Declared part exceptions read from one character build's hash-bound `check/check.json` (issue #1679). */
export interface ForwardedCharacterExceptions {
  build: string;
  not_swinging: string[];
  rises: string[];
  rests: string[];
  not_planted: string[];
}

/** What `compose` reads from one character's `build --out`. */
export interface CharacterBuild {
  id: string;
  dir: string;
  rig: RigSpec;
  motion: MotionSpec;
  /** `parts.json`'s `rig_size`, `scale_rig_per_source`, and the union of its part boxes (rig px, [x0, y0, x1, y1], x1 and y1 exclusive). */
  rigSize: [number, number];
  rigScale: number;
  artBox: [number, number, number, number];
  /** Every image the build's skin names, as `rig/images/<file>` holds it, in the order the skin names them. */
  images: Array<[string, Uint8Array]>;
  /** Build-relative paths and hashes of the JSON and image bytes consumed here. */
  files: RunStampFileEntry[];
  /** Exact parsed input texts for the opted-in pre-emission source gate. */
  repeatSource?: Array<[string, string]>;
  /** `rig/mesh_report.json` when the build holds one, so `compose` forwards contour `region_bones` to `LIMB_ONE_BONE`. */
  meshReport?: Array<Record<string, unknown>>;
  /** Prefixed part exceptions forwarded from the build's hash-bound `check/check.json` when present. */
  forwardedExceptions?: ForwardedCharacterExceptions;
  /** Whether `<build>/parts/` is present alongside `parts.json` so composed `check` can measure the manifest. */
  hasPartsDir: boolean;
  /** The bars its own check failed that were accepted (issue #203), in check's order; empty for a green build. */
  accepted: string[];
}

const BONE_KEYS = ['name', 'parent', 'length', 'rotation', 'x', 'y', 'inherit'];
const SLOT_KEYS = ['name', 'bone', 'attachment'];
const ATTACHMENT_KEYS = ['type', 'path', 'image', 'width', 'height', 'uvs', 'triangles', 'hull', 'weights', 'x', 'y', 'rotation', 'generator'];
const RIG_KEYS = ['spec', 'name', 'images', 'skeleton', 'bones', 'slots', 'skins', 'constraints', 'stops', 'invariants'];
const STOP_KEYS = ['chain', 'links', 'against', 'at', 'inward', 'outward', 'lower'];
const STOP_LOWER_KEYS = ['inward', 'outward'];
const INVARIANT_KEYS = ['idleDrivesMeshes', 'detached', 'axes', 'meshSlots', 'meshTriangles', 'deformMayFold', 'deformSliderCombinations'];
const MOTION_KEYS = ['spec', 'archetype', 'cut', 'easings', 'groups', 'animations'];
const IDLE_KEYS = ['duration', 'loop', 'note', 'tracks', 'deform'];
const TRACK_KEYS = ['bone', 'group', 'physics', 'property', 'keys'];
const KEY_KEYS = ['t', 'v', 'curve', 'ease', 'derive'];
// Only the turn producer's models, not Core's general transform vocabulary.
const DERIVE_KEYS = ['kind', 'degrees', 'depth', 'carried', 'about', 'narrowing'];
const DEFORM_KEYS = ['skin', 'slot', 'attachment', 'keys'];
const DEFORM_KEY_KEYS = ['t', 'vertices', 'transform'];
const TURN_TRANSFORM_KEYS = ['kind', 'degrees', 'depth', 'narrowing'];
type SceneDeform = { skin?: string; slot: string; attachment: string; keys: Array<{ t: number } & Record<string, unknown>> };

/** One animation of a motion.json: the idle, or one beside it as the file `motion.animations_from` named it (issue #183). */
type SceneAnimation = { duration: number; loop?: boolean; note?: string; tracks: MotionSpec['animations']['idle']['tracks']; deform?: SceneDeform[] };

/** Every animation a motion.json holds, the idle first, in its own order. */
function animationsOf(motion: MotionSpec): Record<string, SceneAnimation> {
  return motion.animations as unknown as Record<string, SceneAnimation>;
}

/** Maximum copies of each source searched for a diagnostic hint. Acceptance compares the declared counts directly. */
const WITH_IDLE_DIAGNOSTIC_COPY_LIMIT = 10_000;

type IdleRepeatSearchResult = { found: { idle_repeats: number; with_idle: number } } | { none: 'limit' | 'non_finite' };

interface WithIdleDurationData {
  idle_period: number;
  clip_period: number;
  search: { limit: typeof WITH_IDLE_DIAGNOSTIC_COPY_LIMIT; result: IdleRepeatSearchResult };
}

function compareRepeatDurations(left: number, right: number): -1 | 0 | 1 {
  return left === right ? 0 : left < right ? -1 : 1;
}

function searchIdleRepeats(idlePeriod: number, clipPeriod: number): IdleRepeatSearchResult {
  if (!(Number.isFinite(idlePeriod) && idlePeriod > 0 && Number.isFinite(clipPeriod) && clipPeriod > 0)) return { none: 'non_finite' };
  let idleCount = 1;
  let clipCount = 1;
  while (idleCount <= WITH_IDLE_DIAGNOSTIC_COPY_LIMIT && clipCount <= WITH_IDLE_DIAGNOSTIC_COPY_LIMIT) {
    const idleDuration = idleCount * idlePeriod;
    const clipDuration = clipCount * clipPeriod;
    if (!Number.isFinite(idleDuration) || !Number.isFinite(clipDuration)) return { none: 'non_finite' };
    // Only the smaller product can catch the other, so the first match has the least idle count and then clip count.
    const order = compareRepeatDurations(idleDuration, clipDuration);
    if (order === 0) return { found: { idle_repeats: idleCount, with_idle: clipCount } };
    if (order < 0) idleCount++;
    else clipCount++;
  }
  return { none: 'limit' };
}

function idleRepeatAdvice(name: string, data: WithIdleDurationData, scenePeriodMatchesIdle: boolean): string {
  const { idle_period: idlePeriod, clip_period: clipPeriod, search } = data;
  if ('found' in search.result) {
    const { idle_repeats: idleCount, with_idle: clipCount } = search.result.found;
    const idleDuration = idleCount * idlePeriod;
    const clipField = `with_idle.${name}: ${clipCount}`;
    const unknownScenePeriod = "Cannot name a scene.repeats count because the scene's own period is not declared.";
    if (idleCount === 1) {
      const sceneAdvice = scenePeriodMatchesIdle
        ? `Omit scene.repeats.idle and keep scene.animations.idle.duration: ${idleDuration} (camera terminal key ${idleDuration} s).`
        : unknownScenePeriod;
      return `Omit idle_repeats and write ${clipField} (${idleDuration} s). ${sceneAdvice}`;
    }
    if (scenePeriodMatchesIdle) {
      return `Write idle_repeats: ${idleCount}, ${clipField}, scene.repeats.idle: ${idleCount}, and scene.animations.idle.duration: ${idleDuration} ` +
        `(composed camera terminal key ${idleDuration} s, authored terminal key stays at ${idlePeriod} s).`;
    }
    return `Write idle_repeats: ${idleCount} and ${clipField} (${idleDuration} s). ${unknownScenePeriod}`;
  }
  const limit = String(search.limit).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `No pair within ${limit} copies of each for source idle ${idlePeriod} s and source clip ${clipPeriod} s. ` +
    'Retime the clip at its source in motion.animations_from, change the source idle\'s motion.duration, or declare false.';
}

function readJson(path: string, what: string, problems: Problem[], consumed: (bytes: Uint8Array) => void): unknown {
  if (!existsSync(path)) {
    problems.push({ code: 'SCENE_BUILD_PRESENT', object: path, detail: `no such file; ${what}` });
    return undefined;
  }
  try {
    const bytes = readFileSync(path);
    const parsed: unknown = JSON.parse(bytes.toString('utf8'));
    consumed(bytes);
    return parsed;
  } catch (err) {
    problems.push({ code: 'SCENE_BUILD_PRESENT', object: path, detail: `${(err as Error).message}; ${what}` });
    return undefined;
  }
}

function readCharacterParts(c: SceneCharacter, problems: Problem[], consumed: (bytes: Uint8Array) => void = () => {}): unknown {
  const path = join(c.buildDir, 'parts.json');
  const parts = readJson(path, "assemble's parts.json, which holds the rig_scale and the art's place", problems, consumed);
  // Legacy scene records keep their existing checks; a declared package raster
  // goes through the same file binding reader as rig, check, sheet and propose.
  if (isRecord(parts) && 'painting_in_rig' in parts) {
    try { readParts(path); }
    catch (err) {
      if (!(err instanceof PartsError)) throw err;
      problems.push(...err.problems);
    }
  }
  return parts;
}

// Compose measures the boxes after reading the rig and motion files, so this
// stays separate from the parts and painting reads above.
function measureCharacterParts(parts: unknown, who: string, problems: Problem[]) {
  if (parts === undefined) return null;
  const p = isRecord(parts) ? parts : {};
  const list = Array.isArray(p.parts) ? (p.parts as unknown[]).filter(isRecord) : [];
  if (typeof p.scale_rig_per_source !== 'number' || !Array.isArray(p.rig_size) || list.length === 0) {
    problems.push({ code: 'SCENE_BUILD_PRESENT', object: `${who} parts.json`, detail: 'needs scale_rig_per_source, rig_size and at least one part; assemble writes all three' });
    return null;
  }
  const rigSize: CharacterBuild['rigSize'] = [Number(p.rig_size[0]), Number(p.rig_size[1])];
  const xs = list.map((q) => Number(q.x));
  const ys = list.map((q) => Number(q.y));
  const artBox: CharacterBuild['artBox'] = [Math.min(...xs), Math.min(...ys), Math.max(...list.map((q) => Number(q.x) + Number(q.w))), Math.max(...list.map((q) => Number(q.y) + Number(q.h)))];
  return { rigSize, rigScale: p.scale_rig_per_source, artBox, list };
}

/**
 * The bars a character's `check/check.json` says failed: on a versioned
 * {@link CHECK_SPEC} report, the declared `bar_outcomes` ids whose outcome
 * status is `'FAIL'` in the report's order (issue #1373); on a report without
 * that spec, {@link barsNotMet}'s legacy figure reading.
 */
export function checkBarsFailed(ck: Readonly<Record<string, unknown>>): string[] {
  if (ck.spec === CHECK_SPEC) {
    const outcomes = isRecord(ck.bar_outcomes) ? ck.bar_outcomes : {};
    return Object.entries(outcomes)
      .filter(([, outcome]) => isRecord(outcome) && outcome.status === 'FAIL')
      .map(([id]) => id);
  }
  return barsNotMet(ck);
}

/**
 * Read one character's build, collecting every problem: the files `build`
 * writes (`SCENE_BUILD_PRESENT`), its own check green (`SCENE_BUILD_GREEN`:
 * `check/check.json` with `PASS` and `gate_spine_html_green` both true — a
 * build stopped at check has a check.json saying so), and every key of its
 * rig and motion one this module knows (`SCENE_BUILD_FIELD_KNOWN`).
 *
 * `accept` (issue #203) is `compose --accept`, joined with the character's own
 * `accept`: a check that is not green is taken when every bar it failed is
 * named in that join, its gate green and every declared requirement PASS;
 * otherwise it is `SCENE_BUILD_GREEN`, naming the bars not accepted. When the
 * report declares `spec: "rig-parts-check/1"`, the failing bars are read from
 * `bar_outcomes` ({@link checkBarsFailed}, issue #1373); without that spec,
 * from {@link barsNotMet}. Without an accept list the refusal reads as it
 * always did.
 */
export function readCharacterBuild(c: SceneCharacter, problems: Problem[], accept: readonly string[] = [], checkBuild = true): CharacterBuild | null {
  const before = problems.length;
  const dir = c.buildDir;
  const who = `character "${c.id}" (${c.build})`;
  const files: RunStampFileEntry[] = [];
  const repeatSource: Array<[string, string]> = [];
  const repeating = c.idle_repeats !== undefined;
  const consumed = (path: string, bytes: Uint8Array): void => {
    files.push({ path, sha256: createHash('sha256').update(bytes).digest('hex') });
    if (repeating && (path === 'rig/rig.json' || path === 'rig/motion.json')) {
      const text = Buffer.from(bytes).toString('utf8');
      if (!Buffer.from(text).equals(bytes)) problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${path}`, detail: 'is not UTF-8; the source gate must read the exact input bytes' });
      repeatSource.push([path.slice('rig/'.length), text]);
    }
  };
  const json = (path: string, what: string): unknown => readJson(join(dir, path), what, problems, bytes => consumed(path, bytes));
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    const required = checkBuild ? 'the --out of a green `rig-parts build`' : 'a directory holding parts.json and rig/';
    problems.push({ code: 'SCENE_BUILD_PRESENT', object: who, detail: `${dir} is not a directory; ${required} is required` });
    return null;
  }
  const check = checkBuild ? json('check/check.json', "the build's own check; a build that ran its check writes it") : undefined;
  const joined = new Set([...accept, ...c.accept]);
  let accepted: string[] = [];
  let forwardedExceptions: ForwardedCharacterExceptions | undefined;
  if (check !== undefined) {
    const ck = isRecord(check) ? check : {};
    const stringList = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : [];
    const tipObj = isRecord(ck.TIP_OVER_ROOT) ? ck.TIP_OVER_ROOT : {};
    const breathObj = isRecord(ck.BREATH_VISIBLE) ? ck.BREATH_VISIBLE : {};
    const stillObj = isRecord(ck.STILL_REGIONS_DARK) ? ck.STILL_REGIONS_DARK : {};
    const stillFeetObj = isRecord(stillObj.feet) ? stillObj.feet : {};
    const notSwinging = stringList(tipObj.declared_not_swinging).map(n => prefixed(c.id, n));
    const rises = stringList(tipObj.declared_rises).map(n => prefixed(c.id, n));
    const rests = stringList(tipObj.declared_rests).map(n => prefixed(c.id, n));
    const notPlanted = [...new Set([...stringList(breathObj.declared_not_planted), ...stringList(stillFeetObj.declared_not_planted)])].map(n => prefixed(c.id, n));
    if (notSwinging.length > 0 || rises.length > 0 || rests.length > 0 || notPlanted.length > 0) {
      forwardedExceptions = {
        build: c.build,
        not_swinging: notSwinging,
        rises,
        rests,
        not_planted: notPlanted,
      };
    }
    if ((ck.PASS !== true || ck.gate_spine_html_green !== true) && joined.size > 0) {
      const failed = checkBarsFailed(ck);
      const reqs = requirementsNotPass(ck);
      const not = failed.filter((b) => !joined.has(b));
      if (not.length === 0 && reqs.length === 0 && failed.length > 0) accepted = failed;
      else {
        const why = [
          ...(not.length === 0 ? [] : [`${not.join(', ')} ${not.length === 1 ? 'is' : 'are'} not accepted${not.includes('gate') ? ' (the gate never is)' : ''}`]),
          ...(reqs.length === 0 ? [] : [`declared requirement(s) ${reqs.map((r) => `"${r}"`).join(', ')} not PASS, which no accept list takes`]),
          ...(failed.length === 0 && reqs.length === 0 ? ['it names no failing bar, so there is nothing an accept list could name'] : []),
        ];
        problems.push({
          code: 'SCENE_BUILD_GREEN',
          object: who,
          detail: `check/check.json says PASS ${show(ck.PASS)}, gate_spine_html_green ${show(ck.gate_spine_html_green)}, the bar(s) not met ${failed.length === 0 ? 'none' : failed.join(', ')}; accepted ${[...joined].join(', ')}, and ${why.join('; ')} — a build whose own check fails only accepted bars is required`,
        });
      }
    } else if (ck.PASS !== true || ck.gate_spine_html_green !== true) {
      problems.push({
        code: 'SCENE_BUILD_GREEN',
        object: who,
        detail: `check/check.json says PASS ${show(ck.PASS)}, gate_spine_html_green ${show(ck.gate_spine_html_green)}; a build whose own check is green on both is required — compose binds finished characters, it does not finish them`,
      });
    }
  }
  const parts = readCharacterParts(c, problems, bytes => consumed('parts.json', bytes));
  const rigRaw = json('rig/rig.json', "the rig stage's rig.json");
  const motionRaw = json('rig/motion.json', "the rig stage's motion.json");
  let meshReport: Array<Record<string, unknown>> | undefined;
  if (existsSync(join(dir, 'rig', 'mesh_report.json'))) {
    const rawReport = json('rig/mesh_report.json', "the rig stage's mesh_report.json");
    if (rawReport !== undefined) {
      if (!Array.isArray(rawReport) || rawReport.some(row => !isRecord(row) || typeof row.part !== 'string')) {
        problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} rig/mesh_report.json`, detail: `is ${show(rawReport)}; an array of mesh report rows with string "part" is required` });
      } else meshReport = rawReport;
    }
  }
  const hasPartsDir = existsSync(join(dir, 'parts')) && statSync(join(dir, 'parts')).isDirectory();
  const unknown = (where: string, obj: unknown, keys: readonly string[]): void => {
    if (!isRecord(obj)) {
      problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}`, detail: `is ${show(obj)}; an object is required` });
      return;
    }
    for (const k of Object.keys(obj)) {
      if (!keys.includes(k)) problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.${k}`, detail: `is a key compose does not know how to prefix or place (it knows ${keys.join(', ')}); what build writes is composed, and a key nobody prefixes could name a bone of the wrong character` });
    }
  };
  const measured = measureCharacterParts(parts, who, problems);
  if (measured !== null && check !== undefined && isRecord(check) && isRecord(check.TIP_OVER_ROOT) &&
      check.TIP_OVER_ROOT.status === 'SKIP' && check.TIP_OVER_ROOT.declared_not_swinging === undefined &&
      typeof check.TIP_OVER_ROOT.reason === 'string') {
    const tipSkipReason = check.TIP_OVER_ROOT.reason;
    const legacyNotSwinging = measured.list
      .map((q) => (typeof q.name === 'string' ? q.name : ''))
      .filter((name) => name !== '' && tipSkipReason.includes(`${name}: declared not swinging by `))
      .map((name) => prefixed(c.id, name));
    if (legacyNotSwinging.length > 0) {
      forwardedExceptions = {
        build: c.build,
        not_swinging: legacyNotSwinging,
        rises: forwardedExceptions?.rises ?? [],
        rests: forwardedExceptions?.rests ?? [],
        not_planted: forwardedExceptions?.not_planted ?? [],
      };
    }
  }
  const images: Array<[string, Uint8Array]> = [];
  if (rigRaw !== undefined) {
    unknown('rig.json', rigRaw, RIG_KEYS);
    const r = rigRaw as Record<string, unknown>;
    if (isRecord(r)) {
      const bones = Array.isArray(r.bones) ? r.bones : [];
      bones.forEach((b, i) => unknown(`rig.json bones[${i}]`, b, BONE_KEYS));
      const root = bones[0] as Record<string, unknown> | undefined;
      if (root === undefined || root.name !== ROOT_BONE || root.x !== 0 || root.y !== 0 || Object.keys(root).length !== 3) {
        problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} rig.json bones[0]`, detail: `is ${show(root)}; {"name": "${ROOT_BONE}", "x": 0, "y": 0}, as the rig stage writes it, is required — the composed root is shared, so a character's root must carry no transform of its own` });
      }
      (Array.isArray(r.slots) ? r.slots : []).forEach((s, i) => unknown(`rig.json slots[${i}]`, s, SLOT_KEYS));
      if ('stops' in r) {
        if (!Array.isArray(r.stops)) {
          problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} rig.json stops`, detail: `is ${show(r.stops)}; an array of stop entries is required` });
        } else {
          r.stops.forEach((st, i) => {
            const where = `rig.json stops[${i}]`;
            unknown(where, st, STOP_KEYS);
            if (!isRecord(st)) return;
            if (typeof st.chain !== 'string' || st.chain === '') {
              problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.chain`, detail: `is ${show(st.chain)}; a non-empty chain name is required` });
            }
            if (!(Array.isArray(st.links) && st.links.length > 0 && st.links.every((l) => typeof l === 'string' && l !== ''))) {
              problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.links`, detail: `is ${show(st.links)}; a non-empty list of bone names is required` });
            }
            if (!('against' in st)) {
              problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.against`, detail: 'is absent; a bone name is required' });
            }
            if (!(Array.isArray(st.at) && st.at.length === 2 && st.at.every((n) => typeof n === 'number' && Number.isFinite(n)))) {
              problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.at`, detail: `is ${show(st.at)}; [x, y], two finite numbers in against's local frame, is required` });
            }
            const checkBounds = (bWhere: string, bObj: Record<string, unknown>): void => {
              const inOk = typeof bObj.inward === 'number' && Number.isFinite(bObj.inward);
              const outOk = typeof bObj.outward === 'number' && Number.isFinite(bObj.outward);
              if (!inOk) problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${bWhere}.inward`, detail: `is ${show(bObj.inward)}; a finite number of degrees is required` });
              if (!outOk) problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${bWhere}.outward`, detail: `is ${show(bObj.outward)}; a finite number of degrees is required` });
              if (inOk && outOk && (bObj.inward as number) > (bObj.outward as number)) {
                problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${bWhere}.inward`, detail: `is ${String(bObj.inward)}, above outward ${String(bObj.outward)}; inward <= outward is required` });
              }
            };
            checkBounds(where, st);
            if ('lower' in st) {
              unknown(`${where}.lower`, st.lower, STOP_LOWER_KEYS);
              if (isRecord(st.lower)) checkBounds(`${where}.lower`, st.lower);
              if (Array.isArray(st.links) && st.links.length === 1) {
                problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.lower`, detail: `is ${show(st.lower)} on a 1-link stop; lower holds the links below the first, so leave lower out when links has 1 bone` });
              }
            } else if (Array.isArray(st.links) && st.links.length > 1) {
              problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}.lower`, detail: `is absent and required when the stop holds ${st.links.length} links (more than 1); state lower: { inward, outward } for the links below the first` });
            }
          });
        }
      }
      if (isRecord(r.invariants)) {
        unknown('rig.json invariants', r.invariants, INVARIANT_KEYS);
        for (const key of ['meshSlots', 'meshTriangles']) if (key in r.invariants && !(typeof r.invariants[key] === 'number' && Number.isSafeInteger(r.invariants[key]) && r.invariants[key] >= 0)) {
          problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} rig.json invariants.${key}`, detail: `is ${show(r.invariants[key])}; a non-negative integer mesh budget is required` });
        }
        if ('deformMayFold' in r.invariants) {
          if (!Array.isArray(r.invariants.deformMayFold)) unknown('rig.json invariants.deformMayFold', r.invariants.deformMayFold, []);
          else r.invariants.deformMayFold.forEach((entry, i) => unknown(`rig.json invariants.deformMayFold[${i}]`, entry, ['slot', 'why']));
        }
        const combinationProblem = deformSliderCombinationProblem(r.invariants.deformSliderCombinations, 'rig.json invariants.deformSliderCombinations');
        if (combinationProblem !== undefined) {
          problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: who, detail: combinationProblem });
        }
      }
      const skins = isRecord(r.skins) ? r.skins : {};
      unknown('rig.json skins', skins, ['default']);
      const seen = new Set<string>();
      for (const [slot, atts] of Object.entries(isRecord(skins.default) ? skins.default : {})) {
        for (const [name, att] of Object.entries(isRecord(atts) ? atts : {})) {
          unknown(`rig.json skins.default.${slot}.${name}`, att, ATTACHMENT_KEYS);
          const at = `rig.json skins.default.${slot}.${name}`;
          let depthImage: unknown;
          if (isRecord(att) && 'generator' in att) {
            const g = att.generator;
            unknown(`${at}.generator`, g, ['kind', 'cols', 'rows', 'depth']);
            const shape = (field: string, detail: string): void => { problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${at}.generator.${field}`, detail }); };
            if (isRecord(g)) {
              if (g.kind !== 'grid') shape('kind', `is ${show(g.kind)}; only the rig producer's depth grid is supported`);
              for (const key of ['cols', 'rows']) if (!(typeof g[key] === 'number' && Number.isSafeInteger(g[key]) && g[key] >= 2)) shape(key, `is ${show(g[key])}; an integer grid count of at least two is required`);
              unknown(`${at}.generator.depth`, g.depth, ['image', 'near', 'zScale']);
              if (isRecord(g.depth)) {
                depthImage = g.depth.image;
                if (typeof depthImage !== 'string' || depthImage === '') shape('depth.image', `is ${show(depthImage)}; a depth PNG name is required`);
                if (g.depth.near !== 'white' && g.depth.near !== 'black') shape('depth.near', `is ${show(g.depth.near)}; white or black is required`);
                if (!(typeof g.depth.zScale === 'number' && Number.isFinite(g.depth.zScale) && g.depth.zScale > 0)) shape('depth.zScale', `is ${show(g.depth.zScale)}; a positive finite depth scale is required`);
              }
            }
          }
          for (const file of [isRecord(att) ? att.image : undefined, depthImage]) {
            if (typeof file !== 'string' || seen.has(file)) continue;
            seen.add(file);
            const png = join(dir, 'rig', 'images', file);
            if (!existsSync(png)) problems.push({ code: 'SCENE_BUILD_PRESENT', object: `${who} skins.default.${slot}.${name}`, detail: `names the image "${file}", and ${png} does not exist` });
            else {
              const bytes = new Uint8Array(readFileSync(png));
              images.push([file, bytes]);
              consumed(`rig/images/${file}`, bytes);
            }
          }
        }
      }
    }
  }
  if (motionRaw !== undefined) {
    unknown('motion.json', motionRaw, MOTION_KEYS);
    const m = motionRaw as Record<string, unknown>;
    if (isRecord(m)) {
      const anims = isRecord(m.animations) ? m.animations : {};
      // Every animation beside the idle (motion.animations_from, issue #183) is read with the idle's own key lists,
      // so each name it carries is one compose prefixes; its loop is the file's, not the rig stage's.
      for (const [n, a] of Object.entries(anims)) {
        if (n === 'idle') continue;
        unknown(`motion.json animations.${n}`, a, IDLE_KEYS);
        const tracks = isRecord(a) && Array.isArray(a.tracks) ? a.tracks : [];
        tracks.forEach((t, i) => {
          unknown(`motion.json animations.${n}.tracks[${i}]`, t, TRACK_KEYS);
          const keys = isRecord(t) && Array.isArray(t.keys) ? t.keys : [];
          keys.forEach((k, j) => unknown(`motion.json animations.${n}.tracks[${i}].keys[${j}]`, k, KEY_KEYS));
        });
      }
      if (isRecord(anims.idle)) {
        unknown('motion.json animations.idle', anims.idle, IDLE_KEYS);
        if (anims.idle.loop !== true && !repeating) problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} motion.json animations.idle.loop`, detail: `is ${show(anims.idle.loop)}; the rig stage writes true` });
        const tracks = Array.isArray(anims.idle.tracks) ? anims.idle.tracks : [];
        tracks.forEach((t, i) => {
          unknown(`motion.json animations.idle.tracks[${i}]`, t, repeating ? [...TRACK_KEYS, 'lag', 'stagger'] : TRACK_KEYS);
          const keys = isRecord(t) && Array.isArray(t.keys) ? t.keys : [];
          keys.forEach((k, j) => unknown(`motion.json animations.idle.tracks[${i}].keys[${j}]`, k, KEY_KEYS));
        });
      } else problems.push({ code: 'SCENE_BUILD_PRESENT', object: `${who} motion.json animations.idle`, detail: 'is absent; the rig stage writes one idle, which the scene holds every character\'s tracks in' });
    }
  }
  if (isRecord(motionRaw) && isRecord(motionRaw.animations)) {
    const shape = (where: string, detail: string): void => { problems.push({ code: 'SCENE_BUILD_FIELD_KNOWN', object: `${who} ${where}`, detail }); };
    const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const turn = (v: unknown, at: string, model: 'derive' | 'transform'): void => {
      unknown(at, v, model === 'derive' ? DERIVE_KEYS : TURN_TRANSFORM_KEYS);
      if (!isRecord(v)) return;
      if (v.kind !== 'yaw' && v.kind !== 'pitch') shape(`${at}.kind`, `is ${show(v.kind)}; the turn producer's yaw or pitch is required`);
      if (!finite(v.degrees)) shape(`${at}.degrees`, `is ${show(v.degrees)}; finite degrees are required`);
      if (model === 'derive') {
        if (!finite(v.depth) && !(isRecord(v.depth) && Object.values(v.depth).every(finite))) shape(`${at}.depth`, `is ${show(v.depth)}; a finite depth or a map of bone to finite depth is required`);
        for (const k of ['carried', 'about']) if (k in v && !finite(v[k])) shape(`${at}.${k}`, `is ${show(v[k])}; a finite length is required`);
      } else if (v.depth !== true) shape(`${at}.depth`, `is ${show(v.depth)}; the turn producer's depth: true is required`);
      if ('narrowing' in v && typeof v.narrowing !== 'boolean') shape(`${at}.narrowing`, `is ${show(v.narrowing)}; a boolean is required`);
    };
    for (const [name, anim] of Object.entries(motionRaw.animations)) {
      if (!isRecord(anim)) continue;
      const at = `motion.json animations.${name}`;
      for (const [i, tr] of (Array.isArray(anim.tracks) ? anim.tracks : []).entries()) {
        if (!isRecord(tr) || !Array.isArray(tr.keys)) continue;
        for (const [j, key] of tr.keys.entries()) if (isRecord(key) && 'derive' in key) {
          const where = `${at}.tracks[${i}].keys[${j}]`;
          turn(key.derive, `${where}.derive`, 'derive');
          if ('v' in key) shape(where, 'carries both v and derive; one source of values is required');
        }
      }
      if (!('deform' in anim)) continue;
      if (!Array.isArray(anim.deform)) { shape(`${at}.deform`, `is ${show(anim.deform)}; a list of turn deform timelines is required`); continue; }
      for (const [i, deform] of anim.deform.entries()) {
        const where = `${at}.deform[${i}]`;
        unknown(where, deform, DEFORM_KEYS);
        if (!isRecord(deform)) continue;
        for (const k of ['slot', 'attachment']) if (typeof deform[k] !== 'string' || deform[k] === '') shape(`${where}.${k}`, `is ${show(deform[k])}; a non-empty name is required`);
        if (!Array.isArray(deform.keys)) { shape(`${where}.keys`, `is ${show(deform.keys)}; a list of turn deform keys is required`); continue; }
        for (const [j, key] of deform.keys.entries()) {
          const keyAt = `${where}.keys[${j}]`;
          unknown(keyAt, key, repeating && name === 'idle' ? [...DEFORM_KEY_KEYS, 'ease', 'curve'] : DEFORM_KEY_KEYS);
          if (!isRecord(key)) continue;
          if (!finite(key.t)) shape(`${keyAt}.t`, `is ${show(key.t)}; a finite time is required`);
          if ('vertices' in key && !(Array.isArray(key.vertices) && key.vertices.every(finite))) shape(`${keyAt}.vertices`, `is ${show(key.vertices)}; finite offset pairs are required`);
          if ('transform' in key) turn(key.transform, `${keyAt}.transform`, 'transform');
          if ('vertices' in key && 'transform' in key) shape(keyAt, 'carries both vertices and transform; one source of offsets is required');
        }
      }
    }
  }
  if (problems.length > before || measured === null) return null;
  const { rigSize, rigScale, artBox } = measured;
  files.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return {
    id: c.id, dir, rig: rigRaw as RigSpec, motion: motionRaw as MotionSpec, rigSize, rigScale, artBox, images, files, hasPartsDir, accepted,
    ...(meshReport === undefined ? {} : { meshReport }),
    ...(forwardedExceptions === undefined ? {} : { forwardedExceptions }),
    ...(repeating ? { repeatSource } : {}),
  };
}

// ---------------------------------------------------------------------------
// composing
// ---------------------------------------------------------------------------

/**
 * The translation, in Spine's axes, that carries a character's first-level
 * bones from its own stage to the canvas: its stage's top-left corner
 * (`skeleton.x`, `skeleton.y + height`) is placed at canvas px `offset`,
 * whose Spine point is (`canvas.x + offset[0]`, `cropToSpineY(offset[1], H)`).
 * Zero for a character at (0, 0) on a canvas of its own stage's size.
 */
export function rootShift(stage: RigSpec['skeleton'], scene: RigSpec['skeleton'], offset: readonly [number, number], scale = 1): [number, number] {
  // At scale 1 the expressions are the ones this function always computed (1 * v is v in float64, but the code says so).
  if (scale === 1) {
    const dx = scene.x + offset[0] - stage.x;
    const dy = scene.y + cropToSpineY(offset[1], scene.height) - (stage.y + cropToSpineY(0, stage.height));
    return [dx, dy];
  }
  // A point p of the character's root frame lands at scale * p + shift, so its stage corner c lands at scale * c +
  // shift, which must be the canvas point of offset: shift = corner on the canvas - scale * c.
  const dx = scene.x + offset[0] - scale * stage.x;
  const dy = scene.y + cropToSpineY(offset[1], scene.height) - scale * (stage.y + cropToSpineY(0, stage.height));
  return [dx, dy];
}

// ---------------------------------------------------------------------------
// a character's scale (issue #197)
// ---------------------------------------------------------------------------

/**
 * Spine's own defaults for the two scaled fields whose default is not 0 —
 * `SkeletonJson.js` (spine-core 4.3), `getValue(constraintMap, "limit", 5000)`
 * on a physics constraint, `getValue(toEntry, "max", 1)` on a transform
 * constraint's `to` entry, and `getValue(constraintMap, "scale", 1)` on a
 * slider. An absent field loads as the default times the loader's scale (or
 * over it), so a scaled character writes that product: leaving the key out
 * would load the unscaled default.
 */
export const SPINE_PHYSICS_LIMIT_DEFAULT = 5000;
export const SPINE_TRANSFORM_TO_MAX_DEFAULT = 1;
export const SPINE_SLIDER_SCALE_DEFAULT = 1;

/** A bone track's properties whose values are lengths (`readTimeline1/2(..., scale)` in `SkeletonJson.js`), and the ones that are not. */
export const SCALED_TRACK_PROPERTIES: readonly string[] = ['translate', 'translatex', 'translatey'];
export const UNSCALED_TRACK_PROPERTIES: readonly string[] = ['rotate', 'scale', 'scalex', 'scaley', 'shear', 'shearx', 'sheary', 'inherit'];

/**
 * A physics track's properties (`SkeletonJson.js:1063-1094`): the six rate/ratio/event
 * timelines Spine loads with `scale = 1` and steps independently of `referenceScale`
 * (bone `length` is already scaled by `characters[].scale` at {@link composeScene}),
 * and the two force timelines (`wind`, `gravity`) whose values Spine multiplies by
 * `referenceScale` in translation (`wind * f`, `gravity * f`) and by `length / referenceScale`
 * in rotation (`(ax * sn + ay * c) * (l / f)`), so a nonzero keyed force on a scaled
 * character cannot be reproduced by a single timeline value when the constraint drives
 * both or when `referenceScale` is shared across characters (issue #1485; see {@link physicsForce}).
 */
export { UNSCALED_PHYSICS_TRACK_PROPERTIES, FORCE_PHYSICS_TRACK_PROPERTIES };

/** The two properties a transform constraint or a slider reads or drives in length (`propertyScale` in `SkeletonJson.js`). */
function lengthProperty(name: string): boolean {
  return name === 'x' || name === 'y';
}

/** A value scaled by `s`, at the places the rig stage writes an offset to; `s` 1 leaves the number as written. */
function scaledBy(v: number, s: number): number {
  if (s === 1) return v;
  const r = pyRound(v * s, OFFSET_PLACES);
  return r === 0 ? 0 : r;
}

/** One character's placed part bounds in canvas pixels, with y down. */
export interface ScenePlacement {
  id: string;
  /** [x0, y0, x1, y1], with x1 and y1 exclusive. */
  bounds: [number, number, number, number];
  overflow: boolean;
  clip: 'unused' | 'empty' | 'ok';
}

type CalculatedPlacement = Pick<ScenePlacement, 'bounds' | 'overflow'> & (
  | { clip: 'nonfinite'; problem: Problem }
  | { clip: 'unused' }
  | { clip: 'empty' }
  | { clip: 'ok'; clippedBounds: ScenePlacement['bounds'] }
);

function describePlacement(c: SceneCharacter, [x0, y0, x1, y1]: CharacterBuild['artBox'], bounds: ScenePlacement['bounds']): string {
  const s = c.scale;
  return `its parts' boxes (rig px [${x0}, ${y0}, ${x1}, ${y1}]) at offset [${c.offset.join(', ')}]${s === 1 ? '' : ` and scale ${s}`} cover canvas px [${bounds.join(', ')}]`;
}

function calculatePlacement(c: SceneCharacter, i: number, artBox: CharacterBuild['artBox'], canvas: SceneFile['canvas']): CalculatedPlacement {
  const [x0, y0, x1, y1] = artBox;
  const s = c.scale;
  const bounds: ScenePlacement['bounds'] = [scaledBy(x0, s) + c.offset[0], scaledBy(y0, s) + c.offset[1], scaledBy(x1, s) + c.offset[0], scaledBy(y1, s) + c.offset[1]];
  const overflow = bounds[0] < 0 || bounds[1] < 0 || bounds[2] > canvas.width || bounds[3] > canvas.height;
  if (!bounds.every(Number.isFinite)) {
    return { bounds, overflow, clip: 'nonfinite', problem: {
      code: 'SCENE_CHARACTER_CLIP_BOUNDS',
      object: `scene.characters[${i}] "${c.id}"`,
      detail: `${describePlacement(c, artBox, bounds)}; canvas_clip requires four finite bounds`,
    } };
  }
  if (!overflow) return { bounds, overflow, clip: 'unused' };
  const left = Math.max(0, bounds[0]);
  const top = Math.max(0, bounds[1]);
  const right = Math.min(canvas.width, bounds[2]);
  const bottom = Math.min(canvas.height, bounds[3]);
  if (left >= right || top >= bottom) return { bounds, overflow, clip: 'empty' };
  return { bounds, overflow, clip: 'ok', clippedBounds: [left, top, right, bottom] };
}

/** Read a scene and its assembled character parts for placement preflight. */
export function queryScenePlacement(scenePath: string): ScenePlacement[] {
  const scene = loadScene(scenePath);
  const problems: Problem[] = [];
  const artBoxes = scene.characters.map(c => {
    const before = problems.length;
    const parts = readCharacterParts(c, problems);
    const measured = measureCharacterParts(parts, `character "${c.id}" (${c.build})`, problems);
    return problems.length === before ? measured?.artBox : undefined;
  });
  const rows: ScenePlacement[] = [];
  scene.characters.forEach((c, i) => {
    const artBox = artBoxes[i];
    if (artBox === undefined) return;
    const placement = calculatePlacement(c, i, artBox, scene.canvas);
    if (placement.clip === 'nonfinite') problems.push(placement.problem);
    else rows.push({ id: c.id, bounds: placement.bounds, overflow: placement.overflow, clip: placement.clip });
  });
  refuseIfAny(problems);
  return rows;
}

/** A nonzero `wind` or `gravity` on a physics constraint: Spine multiplies it by the skeleton-wide `referenceScale` (translation) and by bone length over it (rotation), so no per-constraint value reproduces a scaled character. */
function physicsForce(con: Record<string, unknown>): string[] {
  return ['wind', 'gravity'].filter((k) => typeof con[k] === 'number' && con[k] !== 0);
}

/**
 * Why a character at `scale` other than 1 cannot be written exactly, each a
 * `SCENE_SCALE_EXACT` problem: a track whose property this module does not
 * know to be a length or not, a key whose `v` is neither a list of numbers
 * nor a map of them, a physics constraint carrying a wind or a gravity
 * (see {@link physicsForce}), and a physics track keying `wind` or `gravity`
 * with a nonzero key or curve value (issue #1485). Nothing when `scale` is 1.
 */
export function scaleProblems(c: SceneCharacter, b: CharacterBuild): Problem[] {
  if (c.scale === 1) return [];
  const out: Problem[] = [];
  const who = `character "${c.id}" at scale ${c.scale}`;
  for (const [an, anim] of Object.entries(animationsOf(b.motion))) {
    anim.tracks.forEach((t, k) => {
      const where = `${who} motion.json animations.${an}.tracks[${k}]`;
      const tr = t as unknown as Record<string, unknown>;
      const prop = String(t.property);
      const isPhysics = 'physics' in tr;
      if (isPhysics) {
        if (!UNSCALED_PHYSICS_TRACK_PROPERTIES.includes(prop) && !FORCE_PHYSICS_TRACK_PROPERTIES.includes(prop)) {
          out.push({ code: 'SCENE_SCALE_EXACT', object: `${where}.property`, detail: `is ${show(t.property)}, which compose does not know to be a scale-free physics timeline or a force; it leaves ${UNSCALED_PHYSICS_TRACK_PROPERTIES.join(', ')} and refuses nonzero ${FORCE_PHYSICS_TRACK_PROPERTIES.join(', ')} — compose this character at scale 1, or rebuild it at another assemble.rig_scale` });
          return;
        }
        if (FORCE_PHYSICS_TRACK_PROPERTIES.includes(prop)) {
          const nonzero = (t.keys as unknown as Array<Record<string, unknown>>).some((key) => {
            const v = key.v;
            const hasNonzero = (xs: unknown): boolean => Array.isArray(xs) && xs.some((n) => typeof n === 'number' && n !== 0);
            const curveNonzero = Array.isArray(key.curve) && (key.curve as unknown[]).some((n, i) => i % 2 === 1 && typeof n === 'number' && n !== 0);
            return hasNonzero(v) || (isRecord(v) && Object.values(v).some(hasNonzero)) || curveNonzero;
          });
          if (nonzero) {
            out.push({
              code: 'SCENE_SCALE_EXACT',
              object: `${where} (physics "${String(tr.physics)}" ${prop})`,
              detail: `keys ${prop} with a nonzero value; Spine applies ${prop} times the skeleton's referenceScale to the bone's position and times its length over referenceScale to its rotation, and the composed skeleton has one referenceScale for every character, so no value written here draws the character at ${c.scale} — compose it at scale 1, or rebuild it at another assemble.rig_scale`,
            });
          }
        }
        return;
      }
      if (!SCALED_TRACK_PROPERTIES.includes(prop) && !UNSCALED_TRACK_PROPERTIES.includes(prop)) {
        out.push({ code: 'SCENE_SCALE_EXACT', object: `${where}.property`, detail: `is ${show(t.property)}, which compose does not know to be a length or not; it scales ${SCALED_TRACK_PROPERTIES.join(', ')} and leaves ${UNSCALED_TRACK_PROPERTIES.join(', ')} — compose this character at scale 1, or rebuild it at another assemble.rig_scale` });
        return;
      }
      if (!SCALED_TRACK_PROPERTIES.includes(prop)) return;
      (t.keys as unknown as Array<Record<string, unknown>>).forEach((key, j) => {
        const v = key.v;
        const numbers = (x: unknown): boolean => Array.isArray(x) && x.every((n) => typeof n === 'number');
        if (!isRecord(key.derive) && !numbers(v) && !(isRecord(v) && Object.values(v).every(numbers))) {
          out.push({ code: 'SCENE_SCALE_EXACT', object: `${where}.keys[${j}].v`, detail: `is ${show(v)}; a ${prop} key's value is a length, which compose scales in a list of numbers or a map of member to list, and this is neither` });
        }
      });
    });
  }
  for (const [slot, atts] of Object.entries(b.rig.skins.default)) for (const [name, att] of Object.entries(atts)) {
    if ('generator' in att) out.push({ code: 'SCENE_SCALE_EXACT', object: `${who} rig.json skins.default.${slot}.${name}.generator`, detail: 'is an image-sized depth grid; scaling its bone offsets and zScale does not scale its generated bind geometry — compose it at scale 1, or rebuild it at another assemble.rig_scale' });
  }
  (b.rig.constraints ?? []).forEach((con, k) => {
    const forces = con.type === 'physics' ? physicsForce(con as Record<string, unknown>) : [];
    if (forces.length > 0) {
      out.push({
        code: 'SCENE_SCALE_EXACT',
        object: `${who} rig.json constraints[${k}] (physics "${String(con.name)}")`,
        detail: `declares ${forces.map((f) => `${f} ${String((con as Record<string, unknown>)[f])}`).join(' and ')}; Spine applies it times the skeleton's referenceScale to the bone's position and times its length over referenceScale to its rotation, and the composed skeleton has one referenceScale for every character, so no value written here draws the character at ${c.scale} — compose it at scale 1, or rebuild it at another assemble.rig_scale`,
      });
    }
  });
  return out;
}

/**
 * A constraint of a character at scale `s`, its every length scaled as
 * Spine's own loader scales a skeleton (`SkeletonJson.readSkeletonData`, the
 * `* scale` sites): an ik's `softness`; a transform's `x`, `y`, and in its
 * `properties` a length `from`'s `offset`, a length `to`'s `offset` and
 * `max`, and each `to`'s `scale` by the to-unit over the from-unit; a path's
 * `position` under `positionMode` Fixed and its `spacing` under `spacingMode`
 * Length (the default) or Fixed; a physics `limit`; a slider driven by a
 * bone's `x` or `y`: its `from` scaled and its `scale` divided. An absent
 * field whose Spine default is not 0 is written as that default scaled. Every
 * other field — mixes, degrees, ratios, physics rates — is not a length and
 * is copied. `s` 1 returns `con` as given.
 */
export function scaledConstraint(con: Record<string, unknown>, s: number): Record<string, unknown> {
  if (s === 1) return con;
  const out: Record<string, unknown> = { ...con };
  const len = (k: string): void => {
    if (typeof out[k] === 'number') out[k] = scaledBy(out[k] as number, s);
  };
  const lower = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback).toLowerCase();
  switch (con.type) {
    case 'ik':
      len('softness');
      break;
    case 'transform': {
      len('x');
      len('y');
      if (isRecord(con.properties)) {
        const props: Record<string, unknown> = {};
        for (const [from, entry] of Object.entries(con.properties)) {
          if (!isRecord(entry)) {
            props[from] = entry;
            continue;
          }
          const fs = lengthProperty(from) ? s : 1;
          const e: Record<string, unknown> = { ...entry };
          if (typeof e.offset === 'number') e.offset = scaledBy(e.offset, fs);
          if (isRecord(entry.to)) {
            const tos: Record<string, unknown> = {};
            for (const [to, te] of Object.entries(entry.to)) {
              if (!isRecord(te)) {
                tos[to] = te;
                continue;
              }
              const ts = lengthProperty(to) ? s : 1;
              const t: Record<string, unknown> = { ...te };
              if (typeof t.offset === 'number') t.offset = scaledBy(t.offset, ts);
              if (ts !== 1) t.max = scaledBy(typeof t.max === 'number' ? t.max : SPINE_TRANSFORM_TO_MAX_DEFAULT, ts);
              if (ts !== fs) t.scale = scaledBy(typeof t.scale === 'number' ? t.scale : 1, ts / fs);
              tos[to] = t;
            }
            e.to = tos;
          }
          props[from] = e;
        }
        out.properties = props;
      }
      break;
    }
    case 'path':
      if (lower(con.positionMode, 'percent') === 'fixed') len('position');
      if (['length', 'fixed'].includes(lower(con.spacingMode, 'length'))) len('spacing');
      break;
    case 'physics':
      out.limit = scaledBy(typeof con.limit === 'number' ? con.limit : SPINE_PHYSICS_LIMIT_DEFAULT, s);
      break;
    case 'slider':
      if (sliderInputIsLength(con)) {
        len('from');
        len('max');
        out.scale = scaledBy(typeof con.scale === 'number' ? con.scale : SPINE_SLIDER_SCALE_DEFAULT, 1 / s);
      }
      break;
  }
  return out;
}

/** A bone-driven slider's input may be a length, just like its mapping's `from`. */
function sliderInputIsLength(con: Record<string, unknown> | undefined): boolean {
  return typeof con?.bone === 'string' && typeof con.property === 'string' && lengthProperty(con.property);
}

/** A stop of a character at scale `s` (issue #431): its `at` offset in `against`'s local frame scaled by `s`, its degree bounds unchanged; `s` 1 returns `stop` as given. */
export function scaledStop(stop: RigStop, s: number): RigStop {
  if (s === 1) return stop;
  return { ...stop, at: [scaledBy(stop.at[0], s), scaledBy(stop.at[1], s)] };
}

/** A bone track's keys at scale `s`: a length property's values, and its curve's value control points, scaled; any other track as given. */
function scaledTrack<T extends { property: string; keys: unknown[] }>(t: T, s: number): T {
  if (s === 1 || !SCALED_TRACK_PROPERTIES.includes(t.property)) return t;
  const list = (v: unknown): unknown => (Array.isArray(v) ? v.map((n) => scaledBy(n as number, s)) : v);
  const keys = (t.keys as Array<Record<string, unknown>>).map((k) => {
    const out: Record<string, unknown> = { ...k, v: isRecord(k.v) ? Object.fromEntries(Object.entries(k.v).map(([m, x]) => [m, list(x)])) : list(k.v) };
    if (isRecord(k.derive)) {
      const d = { ...k.derive };
      for (const field of ['depth', 'carried', 'about']) {
        const v = d[field];
        if (typeof v === 'number') d[field] = scaledBy(v, s);
        else if (isRecord(v)) d[field] = Object.fromEntries(Object.entries(v).map(([name, n]) => [name, scaledBy(n as number, s)]));
      }
      out.derive = d;
    }
    // A raw curve is four numbers per channel, (time, value, time, value): the values are at the odd places.
    if (Array.isArray(k.curve)) out.curve = (k.curve as number[]).map((n, i) => (i % 2 === 1 ? scaledBy(n, s) : n));
    return out;
  });
  return { ...t, keys };
}

/** The composed rig's stage: the canvas, x measured from its centre and y up from its bottom, as the rig stage writes a character's. */
export function sceneStage(canvas: SceneFile['canvas']): RigSpec['skeleton'] {
  return { x: -canvas.width / 2, y: 0, width: canvas.width, height: canvas.height };
}

type CameraPoint = [number, number];
type CameraBox = [number, number, number, number];

interface CameraFrameReport {
  frame: number;
  compiled_time: number;
  authored_time: number;
  pan: CameraPoint;
  zoom: number;
  /** View and posed backdrop corners in scene pixels, x right and y down. */
  view: CameraBox;
  backdrop_quad: CameraPoint[];
  figures: Array<{ id: string; bounds: CameraBox | null; clipped_bounds: CameraBox | null; canvas_clipped: boolean; clip_slots: string[] }>;
}

interface SceneCameraReport {
  backdrop: string;
  model_sha256: string;
  fps: number;
  coverage: { status: 'PASS'; max_edge_overrun_px: 0; nonopaque_source_texels: 0; nonopaque_output_pixels: 0 };
  tracks: Record<string, { keys: ResolvedSceneCameraTrack['keys']; duration: number; compiled_duration: number; loop: boolean; frames: CameraFrameReport[] }>;
}

function cameraViewport(stage: RigSpec['skeleton'], { pan, zoom }: { pan: readonly [number, number]; zoom: number }): Viewport | null {
  const { width, height } = stage;
  const cx = stage.x + width / 2 + pan[0];
  const cy = stage.y + cropToSpineY(height / 2 + pan[1], height);
  const halfWidth = width / zoom / 2;
  const halfHeight = height / zoom / 2;
  const minX = cx - halfWidth, maxX = cx + halfWidth;
  const minY = cy - halfHeight, maxY = cy + halfHeight;
  const outputWidth = (maxX - minX) * zoom, outputHeight = (maxY - minY) * zoom;
  if (![minX, maxX, minY, maxY, zoom, outputWidth, outputHeight].every(Number.isFinite) || zoom <= 0 || outputWidth <= 0 || outputHeight <= 0) return null;
  return { minX, minY, maxX, maxY, scale: zoom, width, height };
}

function cameraPoint(x: number, y: number, stage: RigSpec['skeleton']): CameraPoint {
  return [x - stage.x, cropToSpineY(y - stage.y, stage.height)];
}

function cameraCorners(view: Viewport): CameraPoint[] {
  const { minX, minY, maxX, maxY } = view;
  return [[minX, minY], [minX, maxY], [maxX, maxY], [maxX, minY]];
}

function backdropQuad(piece: Quad, region: ModelPageRegion): { corners: CameraPoint[]; determinant: number } | null {
  if (piece.world.length !== 8 || !piece.world.every(Number.isFinite)) return null;
  const [blx, bly, tlx, tly, trx, topRightY, brx, bry] = piece.world;
  const posed: CameraPoint[] = [[blx, bly], [tlx, tly], [trx, topRightY], [brx, bry]];
  // The poser gives the packed quad, whose vertices retain the art's order
  // even when the packing turns it on the page. Extend a trimmed quad into
  // its authored image space so transparent trim is tested as alpha.
  const { offsetX, offsetY, width, height, originalWidth, originalHeight } = region;
  const corners = offsetX === 0 && offsetY === 0 && width === originalWidth && height === originalHeight ? posed :
    ([[0, 0], [0, originalHeight], [originalWidth, originalHeight], [originalWidth, 0]] as CameraPoint[])
      .map(([x, y]): CameraPoint => {
        const u = (x - offsetX) / width, v = (y - offsetY) / height;
        return [blx + u * (brx - blx) + v * (tlx - blx), bly + u * (bry - bly) + v * (tly - bly)];
      });
  const [bottomLeft, topLeft, , bottomRight] = corners;
  const determinant = (bottomRight[0] - bottomLeft[0]) * (topLeft[1] - bottomLeft[1])
    - (bottomRight[1] - bottomLeft[1]) * (topLeft[0] - bottomLeft[0]);
  if (!Number.isFinite(determinant) || determinant === 0 || !corners.flat().every(Number.isFinite)) return null;
  return { corners, determinant };
}

function cameraEdgeOverruns(view: CameraPoint[], corners: CameraPoint[], determinant: number): Array<{ side: string; overrun: number }> {
  // The viewport and Core's posed corners arrive by different double-precision
  // calculations. Cancel the rounding of flush coordinates before measuring
  // distance. Packed opacity still uses the unmodified viewport and geometry.
  const precision = 4 * Number.EPSILON * Math.max(1, ...[...view, ...corners].flat().map(Math.abs));
  return ['left', 'top', 'right', 'bottom'].map((side, i) => {
    const [x, y] = corners[i];
    const [nextX, nextY] = corners[(i + 1) % corners.length];
    const dx = nextX - x, dy = nextY - y;
    // The region order is bottom-left, top-left, top-right, bottom-right in
    // art space. The determinant keeps the outside sign under reflections.
    const distances = view.map(([vx, vy]) => dx * (vy - y) - dy * (vx - x));
    const overrun = Math.max(0, ...distances.map(d => Math.sign(determinant) * d)) / edgeLength(dx, dy);
    return { side, overrun: overrun <= precision ? 0 : overrun };
  });
}

/** Test the loose art's nonzero bilinear support against the entire inverse view. */
function nonopaqueSourceTexel(art: Raster, view: Viewport, window: CameraPoint[], quad: CameraPoint[], det: number): { x: number; y: number; alpha: number } | null {
  const [bottomLeft, topLeft, , bottomRight] = quad;
  const [ox, oy] = bottomLeft;
  const [ax, ay] = [bottomRight[0] - ox, bottomRight[1] - oy];
  const [bx, by] = [topLeft[0] - ox, topLeft[1] - oy];
  const artWindow = window.map(([x, y]) => {
    const dx = x - ox, dy = y - oy;
    return [(dx * by - dy * bx) / det * art.width, cropToSpineY((ax * dy - ay * dx) / det * art.height, art.height)];
  });
  const x0 = Math.min(...artWindow.map(p => p[0])), x1 = Math.max(...artWindow.map(p => p[0]));
  const y0 = Math.min(...artWindow.map(p => p[1])), y1 = Math.max(...artWindow.map(p => p[1]));
  // A texel center contributes at distances strictly below one texel. A
  // clamped image-edge tap obeys the same bound on this in-image view.
  // Test the four separating axes in art and world coordinates so rotated
  // views do not count defects in empty corners of the bounding box.
  const radiusX = Math.abs(ax / art.width) + Math.abs(bx / art.height);
  const radiusY = Math.abs(ay / art.width) + Math.abs(by / art.height);
  for (let y = Math.max(0, Math.floor(y0 - 1)); y < Math.min(art.height, Math.ceil(y1 + 1)); y++) {
    for (let x = Math.max(0, Math.floor(x0 - 1)); x < Math.min(art.width, Math.ceil(x1 + 1)); x++) {
      const alpha = art.data[(y * art.width + x) * 4 + 3];
      if (alpha === 255 || x + 1.5 <= x0 || x - 0.5 >= x1 || y + 1.5 <= y0 || y - 0.5 >= y1) continue;
      const s = (x + 0.5) / art.width;
      const t = cropToSpineY(y + 0.5, art.height) / art.height;
      const wx = ox + s * ax + t * bx, wy = oy + s * ay + t * by;
      if (wx + radiusX > view.minX && wx - radiusX < view.maxX && wy + radiusY > view.minY && wy - radiusY < view.maxY) return { x, y, alpha };
    }
  }
  return null;
}

function cameraFigureBounds(pieces: readonly Piece[], view: Viewport, ids: readonly string[], owners: ReadonlyMap<string, string>, object: string): CameraFrameReport['figures'] {
  const project = projector(view);
  const figures: CameraFrameReport['figures'] = ids.map(id => ({ id, bounds: null, clipped_bounds: null, canvas_clipped: false, clip_slots: [] }));
  const byId = new Map(figures.map(row => [row.id, row]));
  for (const piece of pieces) {
    const id = owners.get(piece.slot);
    const row = id === undefined ? undefined : byId.get(id);
    if (row === undefined) continue;
    if (piece.kind === 'mesh' && piece.source !== undefined) row.clip_slots.push(piece.slot);
    for (let i = 0; i < piece.world.length; i += 2) {
      const [x, y] = project(piece.world[i], piece.world[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) cameraProblem('SCENE_CAMERA_TRACK', object,
        `figure slot ${show(piece.slot)} projects to [${x}, ${y}]; finite output coordinates are required`);
      const b = row.bounds;
      row.bounds = b === null ? [x, y, x, y] : [Math.min(x, b[0]), Math.min(y, b[1]), Math.max(x, b[2]), Math.max(y, b[3])];
    }
  }
  for (const row of figures) if (row.bounds !== null) {
    const [x0, y0, x1, y1] = row.bounds;
    row.canvas_clipped = x0 < 0 || y0 < 0 || x1 > view.width || y1 > view.height;
    const clipped: CameraBox = [Math.max(0, x0), Math.max(0, y0), Math.min(view.width, x1), Math.min(view.height, y1)];
    if (clipped[0] < clipped[2] && clipped[1] < clipped[3]) row.clipped_bounds = clipped;
  }
  return figures;
}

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

interface CameraEvidence {
  report: SceneCameraReport;
  files: ReadonlyMap<string, string>;
}

const CAMERA_MODEL = 'skeleton.model.json';
const CAMERA_DRAW = { subset: undefined, unclipped: false, texture: false, regionInfo: true };

function cameraProblem(code: string, object: string, detail: string): never {
  throw new PartsError([{ code, object, detail }]);
}

function packedFileHash(build: string, file: string): string {
  const path = join(build, file);
  if (!existsSync(path)) cameraProblem('SCENE_CAMERA_BACKDROP', 'check/build', `${show(file)} is absent; the camera requires the complete green packed artifact`);
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function measureSceneCamera(build: string, composed: ComposedScene, camera: ResolvedSceneCamera): CameraEvidence {
  const stage = composed.rig.skeleton;
  const ids = composed.report.characters.map(c => c.id);
  const layerNames = new Set([PLATE, ...(composed.report.plates ?? []).map(p => p.slot)]);
  const owners = new Map(composed.rig.slots.filter(s => !layerNames.has(s.name)).map(s => [s.name, s.name.slice(0, s.name.indexOf(PREFIX_SEP))]));
  const slot = camera.backdrop;
  const image = slot === PLATE ? PLATE_IMAGE : plateImageName((composed.report.plates ?? []).findIndex(p => p.slot === slot));
  const bytes = composed.images.find(([file]) => file === image)?.[1];
  if (bytes === undefined) cameraProblem('SCENE_CAMERA_BACKDROP', 'scene.camera.backdrop', `${show(slot)} has no composed plate image; its exact loose pixels are required`);
  const art = decodePngBytes(bytes, image);
  const artHasAlpha = art.data.some((value, i) => i % 4 === 3 && value < 255);
  const region = image.slice(0, -'.png'.length);
  const skel = 'skeleton.json';
  const atlas = 'skeleton.atlas';
  const files = new Map([CAMERA_MODEL, skel, atlas].map(file => [file, packedFileHash(build, file)]));
  const skeleton = join(build, skel);
  const atlasPath = join(build, atlas);
  const trackReports: Array<[string, SceneCameraReport['tracks'][string]]> = [];
  const problems: Problem[] = [];
  let object = 'scene.camera.backdrop';
  try {
    const modelPath = join(build, CAMERA_MODEL);
    const packedModel = readModel(readFileSync(modelPath, 'utf8'), modelPath);
    const binding = documentPageLookup(packedModel.pages ?? [])(region);
    if (binding === null || binding.region.originalWidth !== art.width || binding.region.originalHeight !== art.height) {
      cameraProblem('SCENE_CAMERA_BACKDROP', object, `slot ${show(slot)} needs packed region ${show(region)} over its ${art.width}x${art.height} source image`);
    }
    const candidate = loadCandidate({ skeletonText: readFileSync(skeleton, 'utf8'), atlasText: readFileSync(atlasPath, 'utf8'), atlasDir: build, label: 'scene camera' }, { skeleton, atlas: atlasPath }, 'core');
    if (candidate.choice.core === null) cameraProblem('SCENE_CAMERA_BACKDROP', object, `the packed artifact cannot be read by the Core poser: ${candidate.choice.why}`);
    for (const page of candidate.pages.keys()) files.set(page, packedFileHash(build, page));
    throughPoser(candidate.choice, poser => {
      for (const [name, track] of camera.tracks) {
        const field = `scene.camera.tracks[${show(name)}]`;
        object = field;
        const compiledDuration = poser.animations.find(animation => animation.name === name)?.duration;
        if (compiledDuration === undefined || !Number.isFinite(compiledDuration) || compiledDuration < 0 || (compiledDuration === 0) !== (track.duration === 0)) {
          problems.push({ code: 'SCENE_CAMERA_TRACK', object: field, detail: `compiled duration ${String(compiledDuration)} s cannot map to the authored ${track.duration} s take` });
          continue;
        }
        const ticks = Math.ceil(track.duration * IDLE_FPS);
        // The poser takes a JavaScript array of times, including the closing pose.
        if (ticks >= 0xffffffff) {
          problems.push({ code: 'SCENE_CAMERA_TRACK', object: field, detail: `authored duration ${track.duration} s cannot fit a ${IDLE_FPS} fps pose schedule with its endpoint` });
          continue;
        }
        const authoredTimes = [0];
        for (let i = 1; i < ticks && i / IDLE_FPS < track.duration; i++) authoredTimes.push(i / IDLE_FPS);
        if (track.duration > 0) authoredTimes.push(track.duration);
        // Keep authored ticks exact, including keys on that grid. Both the camera
        // and the packed pose read the same phase at their own clock precision.
        const times = authoredTimes.map(time => time === track.duration ? compiledDuration : time / track.duration * compiledDuration);
        const { period } = track;
        const periodTicks = period === undefined ? 0 : Math.round(period * IDLE_FPS);
        const totalTicks = Math.round(track.duration * IDLE_FPS);
        const samplePeriod = periodTicks > 0 && periodTicks / IDLE_FPS === period && totalTicks / IDLE_FPS === track.duration &&
          totalTicks % periodTicks === 0 ? track.samplePeriod : undefined;
        const frames: CameraFrameReport[] = [];
        // The track remains unwrapped through the closing pose, with one
        // physics clock stepping the entire schedule, including a short end step.
        poser.animation(name, undefined, IDLE_FPS, times.length - 1, (index, posed) => {
          const time = times[index];
          const authored = authoredTimes[index];
          object = `${field} frame ${index} (t=${time} s, authored ${authored} s)`;
          const fail = (code: string, detail: string): void => { problems.push({ code, object, detail }); };
          let sample: SceneCameraSample;
          try {
            // The player still reads the global i/fps grid. Exact frame phase
            // avoids subtracting two rounded global times on each tiled copy.
            sample = samplePeriod === undefined ? track.sample(authored) :
              samplePeriod(index === times.length - 1 ? periodTicks / IDLE_FPS : (index % periodTicks) / IDLE_FPS);
          }
          catch (err) {
            if (!(err instanceof PartsError)) throw err;
            for (const problem of err.problems) fail(problem.code, problem.detail);
            return;
          }
          const view = cameraViewport(stage, sample);
          if (view === null) {
            fail('SCENE_CAMERA_TRACK', `evaluated pan ${show(sample.pan)} and zoom ${sample.zoom}; a finite, positive, noncollapsed view is required`);
            return;
          }
          const pieces = posed.pieces(CAMERA_DRAW);
          const at = pieces.findIndex(piece => piece.slot === slot);
          const plate = pieces[at];
          const name = show(slot);
          if (plate === undefined) {
            fail('SCENE_CAMERA_BACKDROP', `slot ${name} is absent; its bound region must draw behind the figure`);
            return;
          }
          if (plate.kind !== 'region') {
            fail('SCENE_CAMERA_BACKDROP', `slot ${name} ${plate.source === undefined ? 'draws a mesh' : 'is cut by clipping'}; an uncut bound region is required`);
            return;
          }
          const info = plate.regionInfo;
          if (info === undefined || info.attachment !== slot || info.region !== region || plate.page !== binding.page.name) {
            fail('SCENE_CAMERA_BACKDROP', `slot ${name} draws ${show(info)}; attachment ${name} and packed region ${show(region)} on ${show(binding.page.name)} are required`);
            return;
          }
          const front = pieces.slice(0, at).find(piece => owners.has(piece.slot) && piece.world.length > 0);
          if (front !== undefined) {
            fail('SCENE_CAMERA_BACKDROP', `slot ${name} draws after figure slot ${show(front.slot)}; it must draw behind the figure`);
            return;
          }
          const quad = backdropQuad(plate, binding.region);
          if (quad === null) {
            fail('SCENE_CAMERA_BACKDROP', `slot ${name} has nonfinite or degenerate posed corners; a finite drawable quad is required`);
            return;
          }
          const window = cameraCorners(view);
          const over = cameraEdgeOverruns(window, quad.corners, quad.determinant).filter(edge => edge.overrun !== 0);
          if (over.length > 0) {
            for (const edge of over) fail('SCENE_CAMERA_PLATE_EDGE', `slot ${name} ${edge.side} edge overrun ${edge.overrun} scene px; 0 is required`);
            return;
          }
          const source = artHasAlpha ? nonopaqueSourceTexel(art, view, window, quad.corners, quad.determinant) : null;
          if (source !== null) fail('SCENE_CAMERA_PLATE_ALPHA', `slot ${name} samples source texel [${source.x}, ${source.y}] with alpha ${source.alpha}; 255 is required throughout the view footprint`);
          const backdrop = renderFrame({ index, time, pieces: [plate] }, candidate.pages, view, [0, 0, 0, 0]);
          let nonopaque = 0;
          let minAlpha = 255;
          for (let i = 3; i < backdrop.data.length; i += 4) {
            const alpha = backdrop.data[i];
            if (alpha < 255) nonopaque++;
            minAlpha = Math.min(minAlpha, alpha);
          }
          if (plate.tint[3] !== 1 || nonopaque > 0) {
            fail('SCENE_CAMERA_PLATE_ALPHA', `slot ${name} tint alpha ${plate.tint[3]}, ${nonopaque} nonopaque packed output pixel(s), minimum alpha ${minAlpha}; tint 1 and every pixel 255 are required`);
          }
          const [x0, y0] = cameraPoint(view.minX, view.maxY, stage);
          const [x1, y1] = cameraPoint(view.maxX, view.minY, stage);
          frames.push({
            frame: index, compiled_time: time, authored_time: authored, pan: sample.pan, zoom: sample.zoom,
            view: [x0, y0, x1, y1], backdrop_quad: quad.corners.map(([x, y]) => cameraPoint(x, y, stage)),
            figures: cameraFigureBounds(pieces, view, ids, owners, object),
          });
        }, undefined, undefined, times);
        trackReports.push([name, { keys: track.keys, duration: track.duration, compiled_duration: compiledDuration, loop: track.loop, frames }]);
      }
    });
  } catch (err) {
    if (!(err instanceof CandidateAtlasError || err instanceof CandidatePairError || err instanceof CoreInputError || err instanceof PoserChoiceError || err instanceof SpineRuntimeError)) throw err;
    problems.push({ code: 'SCENE_CAMERA_BACKDROP', object, detail: `the packed pose could not be read: ${err.message}` });
  }
  refuseIfAny(problems);
  const modelSha256 = files.get(CAMERA_MODEL)!;
  return {
    files,
    report: {
      backdrop: slot, model_sha256: modelSha256, fps: IDLE_FPS,
      coverage: { status: 'PASS', max_edge_overrun_px: 0, nonopaque_source_texels: 0, nonopaque_output_pixels: 0 },
      tracks: Object.fromEntries(trackReports),
    },
  };
}

type Attachment = Record<string, unknown>;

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
  const { canvas } = scene;
  const stage = sceneStage(canvas);
  const ready = builds.filter((b): b is CharacterBuild => b !== null);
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
    if (!(Array.isArray(p.at) && p.at.length === 2 && p.at.every(v => Number.isFinite(v) && Number.isInteger(v)))) fail('SCENE_PLATE_AT', `${where}.at`, `is ${show(p.at)}; two finite integers of canvas pixels locating the image top-left are required`);
    const img = plateLayers[i];
    if (img === undefined || img === null) {
      fail('SCENE_PLATE_PRESENT', `${where}.image`, 'has no decoded PNG; an image with its own dimensions is required');
      return;
    }
    const raster = decodePngBytes(img.bytes, `${where}.image`);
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
      if (b.motion.groups[group]?.includes(PLACEMENT_BONE)) check(PLACEMENT_BONE, `motion.json groups.${group}`);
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
        const members = typeof t.bone === 'string' ? [t.bone] : typeof t.physics === 'string' ? [t.physics] : typeof t.group === 'string' ? b.motion.groups[t.group] : undefined;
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
        if (b.rig.skins.default[d.slot]?.[d.attachment] === undefined) missing(`${at}.attachment`, `names "${d.attachment}" on slot "${d.slot}", which this character's default skin does not hold`);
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
      if (typeof con.animation !== 'string' || !(con.animation in anims)) missing(`rig.json constraints[${i}].animation`, `names ${show(con.animation)}, which this character's motion does not declare; an animation of its own is required`);
    }
  }
  // The root is shared: a character that drives it would move every character.
  for (const b of ready) {
    const where = `character "${b.id}"`;
    for (const [an, anim] of Object.entries(animationsOf(b.motion))) anim.tracks.forEach((t, k) => {
      const tr = t as unknown as Record<string, unknown>;
      const members = typeof tr.group === 'string' ? (b.motion.groups[tr.group] ?? []) : [];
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

  // ---- the rig ----------------------------------------------------------------
  const P = (id: string, n: string): string => (n === ROOT_BONE ? n : prefixed(id, n));
  // A first-level bone's x or y plus its character's shift, at the places the rig stage writes an offset to
  // (OFFSET_PLACES); a shift of 0 leaves the number as written, so a character at its own stage moves no byte.
  const shifted = (v: number, d: number): number => {
    if (d === 0) return v;
    const r = pyRound(v + d, OFFSET_PLACES);
    return r === 0 ? 0 : r;
  };
  // A point of root's own frame at a character's scale s (issue #197): s * v + d, rounded once; at s 1 exactly shifted().
  const placed = (v: number, d: number, s: number): number => {
    if (s === 1) return shifted(v, d);
    const r = pyRound(s * v + d, OFFSET_PLACES);
    return r === 0 ? 0 : r;
  };
  const bones: RigSpec['bones'] = [{ name: ROOT_BONE, x: 0, y: 0 }];
  const slotDefs = new Map<string, RigSpec['slots'][number]>();
  const skin: Record<string, Record<string, Attachment>> = {};
  const images: Array<[string, Uint8Array]> = [];
  if (scene.plate !== null && plate !== null) {
    bones.push({ name: PLATE, parent: ROOT_BONE, x: 0, y: 0 });
    // The image's centre, canvas (W/2, H/2), in the plate bone's frame (the root's, unturned).
    skin[PLATE] = { [PLATE]: { image: PLATE_IMAGE, x: stage.x + canvas.width / 2, y: cropToSpineY(canvas.height / 2, canvas.height) } };
    images.push([PLATE_IMAGE, plate.bytes]);
  }
  layers.forEach((p, i) => {
    const img = plateLayers[i] as PlateImage;
    bones.push({ name: p.name, parent: ROOT_BONE, x: 0, y: 0 });
    skin[p.name] = { [p.name]: { image: plateImageName(i), x: stage.x + p.at[0] + img.width / 2, y: cropToSpineY(p.at[1] + img.height / 2, canvas.height) } };
    slotDefs.set(p.name, { name: p.name, bone: p.name, attachment: p.name });
    images.push([plateImageName(i), img.bytes]);
  });
  const constraints: Array<Record<string, unknown>> = [];
  const stops: RigStop[] = [];
  const detached: NonNullable<NonNullable<RigSpec['invariants']>['detached']> = [];
  const axes: NonNullable<NonNullable<RigSpec['invariants']>['axes']> = [];
  const combinations: NonNullable<NonNullable<RigSpec['invariants']>['deformSliderCombinations']> = [];
  const meshReports: Array<Record<string, unknown>> = [];
  let anyMeshReport = false;
  const characterManifests: Array<{ id: string; partsHome: string; offset: [number, number]; scale: number; forwardedExceptions?: ForwardedCharacterExceptions }> = [];
  scene.characters.forEach((c) => {
    const b = byId.get(c.id) as CharacterBuild;
    const id = c.id;
    const s = c.scale;
    const [dx, dy] = rootShift(b.rig.skeleton, stage, c.offset, s);
    const pivot = pivots.get(id);
    const rootBinding = pivot?.rootBinding ?? ROOT_BONE;
    const mapBone = (bone: string): string => bone === ROOT_BONE ? rootBinding : P(id, bone);
    if (b.hasPartsDir) characterManifests.push({
      id,
      partsHome: b.dir,
      offset: [c.offset[0], c.offset[1]],
      scale: s,
      ...(b.forwardedExceptions === undefined ? {} : { forwardedExceptions: b.forwardedExceptions }),
    });
    if (b.meshReport !== undefined) {
      anyMeshReport = true;
      for (const row of b.meshReport) {
        meshReports.push({
          ...row,
          part: prefixed(id, String(row.part)),
          ...(Array.isArray(row.bones) ? { bones: row.bones.map(bn => typeof bn === 'string' ? mapBone(bn) : bn) } : {}),
          ...(Array.isArray(row.regions) ? { regions: row.regions.map(reg => isRecord(reg) && typeof reg.bone === 'string' ? { ...reg, bone: mapBone(reg.bone) } : reg) } : {}),
          ...(isRecord(row.reach) && typeof row.reach.nearest === 'string' ? { reach: { ...row.reach, nearest: mapBone(row.reach.nearest) } } : {}),
        });
      }
    }
    if (pivot !== undefined) {
      bones.push({ name: pivot.name, parent: ROOT_BONE, x: 0, y: 0 });
      if (pivot.rootBinding !== undefined) bones.push({ name: pivot.rootBinding, parent: pivot.name, x: 0, y: 0 });
    }
    // At a scale other than 1 every length the character carries is scaled (issue #197): each bone's x, y and length,
    // each region's x, y (and its drawn size, by scaleX/scaleY), each weight's bind x, y, the constraints' lengths
    // (scaledConstraint), each stop's at offset in against's local frame (scaledStop; issue #431) and the translate keys
    // (scaledTrack); what sits in root's own frame is then shifted.
    for (const bone of b.rig.bones) {
      if (bone.name === ROOT_BONE) continue;
      const first = bone.parent === ROOT_BONE;
      const sized = s === 1 ? {} : { x: scaledBy(bone.x, s), y: scaledBy(bone.y, s), ...(bone.length === undefined ? {} : { length: scaledBy(bone.length, s) }) };
      const parent = first ? pivot?.name ?? ROOT_BONE : bone.parent === undefined ? undefined : P(id, bone.parent);
      bones.push({ ...bone, name: P(id, bone.name), ...(parent === undefined ? {} : { parent }), ...sized, ...(first ? { x: placed(bone.x, dx, s), y: placed(bone.y, dy, s) } : {}) });
    }
    for (const slot of b.rig.slots) {
      const bone = slot.bone === ROOT_BONE ? rootBinding : P(id, slot.bone);
      slotDefs.set(prefixed(id, slot.name), { ...slot, name: prefixed(id, slot.name), bone, attachment: slot.attachment === null ? null : prefixed(id, slot.attachment) });
    }
    // Everything the character places in root's own frame moves with it: a region on a slot root carries, and a
    // weight bound to root. Every other offset is local to a bone the shift already moved.
    const slotBone = new Map(b.rig.slots.map((s) => [s.name, s.bone]));
    for (const [slot, atts] of Object.entries(b.rig.skins.default)) {
      const out: Record<string, Attachment> = {};
      const onRoot = slotBone.get(slot) === ROOT_BONE;
      for (const [name, att] of Object.entries(atts as unknown as Record<string, Attachment>)) {
        const a: Attachment = {
          ...att,
          ...(typeof att.path === 'string' ? { path: imageName(id, att.path) } : {}),
          image: imageName(id, att.image as string),
        };
        if (isRecord(att.generator) && isRecord(att.generator.depth)) {
          a.generator = { ...att.generator, depth: { ...att.generator.depth, image: imageName(id, att.generator.depth.image as string) } };
        }
        if (Array.isArray(att.weights)) {
          a.weights = (att.weights as Array<Array<Record<string, unknown>>>).map((v) =>
            v.map((w) =>
              w.bone === ROOT_BONE
                ? { ...w, bone: rootBinding, x: placed(w.x as number, dx, s), y: placed(w.y as number, dy, s) }
                : { ...w, bone: P(id, w.bone as string), ...(s === 1 ? {} : { x: scaledBy(w.x as number, s), y: scaledBy(w.y as number, s) }) },
            ),
          );
        } else if (onRoot) {
          a.x = placed(att.x as number, dx, s);
          a.y = placed(att.y as number, dy, s);
        } else if (s !== 1) {
          if (typeof att.x === 'number') a.x = scaledBy(att.x, s);
          if (typeof att.y === 'number') a.y = scaledBy(att.y, s);
        }
        // A region's drawn size: rigc reads its width and height off the PNG, so the scale rides on scaleX/scaleY, which
        // a build never writes (ATTACHMENT_KEYS); a mesh's width and height are its image's, nonessential, and stay.
        if (s !== 1 && !Array.isArray(att.weights)) {
          a.scaleX = s;
          a.scaleY = s;
        }
        out[prefixed(id, name)] = a;
      }
      skin[prefixed(id, slot)] = out;
    }
    for (const [file, bytes] of b.images) images.push([imageName(id, file), bytes]);
    for (const con of b.rig.constraints ?? []) {
      const type = con.type as keyof typeof CONSTRAINT_BONE_FIELDS;
      const out: Record<string, unknown> = { ...scaledConstraint(con as Record<string, unknown>, s), name: prefixed(id, String(con.name)) };
      for (const [field, arity] of CONSTRAINT_BONE_FIELDS[type] ?? []) {
        if (!(field in con)) continue;
        out[field] = arity === 'one' ? P(id, con[field] as string) : (con[field] as string[]).map((n) => P(id, n));
      }
      if (type === 'path' && typeof con.slot === 'string') out.slot = prefixed(id, con.slot);
      if (type === 'slider' && typeof con.animation === 'string') out.animation = con.animation === 'idle' ? 'idle' : prefixed(id, con.animation);
      constraints.push(out);
    }
    for (const st of b.rig.stops ?? []) {
      const scaled = scaledStop(st, s);
      stops.push({
        ...scaled,
        chain: prefixed(id, st.chain),
        links: st.links.map((l) => P(id, l)),
        against: P(id, st.against),
      });
    }
    for (const d of b.rig.invariants?.detached ?? []) detached.push({ ...d, bone: P(id, d.bone), notUnder: P(id, d.notUnder) });
    // An axis entry's name is unique within one rig, and two characters each carry a "face": the name is prefixed too.
    for (const ax of b.rig.invariants?.axes ?? []) axes.push({ name: prefixed(id, ax.name), through: [P(id, ax.through[0]), P(id, ax.through[1])], bones: ax.bones.map((n) => P(id, n)), tolerance: ax.tolerance });
    for (const { inputs } of b.rig.invariants?.deformSliderCombinations ?? []) {
      combinations.push({ inputs: inputs.map(({ slider, value }) => {
        const constraint = b.rig.constraints?.find(con => con.type === 'slider' && con.name === slider);
        return { slider: prefixed(id, slider), value: sliderInputIsLength(constraint) ? scaledBy(value, s) : value };
      }) });
    }
  });
  const slots: RigSpec['slots'] = [];
  if (scene.plate !== null && plate !== null) slots.push({ name: PLATE, bone: PLATE, attachment: PLATE });
  for (const s of drawn) slots.push(slotDefs.get(s) as RigSpec['slots'][number]);

  const name = ids.join('+');
  const rig: RigSpec = { spec: 'rigc-rig/1', name, images: 'images', skeleton: stage, bones, slots, skins: { default: skin as unknown as RigSpec['skins']['default'] } };
  if (constraints.length > 0) rig.constraints = constraints;
  if (stops.length > 0) rig.stops = stops;
  const invariants: NonNullable<RigSpec['invariants']> = {};
  if (whys.length === 1) invariants.idleDrivesMeshes = { why: whys[0] };
  if (detached.length > 0) invariants.detached = detached;
  if (axes.length > 0) invariants.axes = axes;
  const mayFold = ready.flatMap(b => (b.rig.invariants?.deformMayFold ?? []).map(e => ({ ...e, slot: prefixed(b.id, e.slot) })));
  if (mayFold.length > 0) invariants.deformMayFold = mayFold;
  if (combinations.length > 0) invariants.deformSliderCombinations = combinations;
  const meshCounts = (b: CharacterBuild): { meshSlots: number; meshTriangles: number } => {
    let meshSlots = 0, meshTriangles = 0;
    for (const atts of Object.values(b.rig.skins.default)) {
      let mesh = false;
      for (const att of Object.values(atts)) if ('type' in att && att.type === 'mesh') {
        mesh = true;
        const triangles = att.generator?.kind === 'grid' ? 2 * (att.generator.cols - 1) * (att.generator.rows - 1) : att.triangles.length / 3;
        meshTriangles = Math.max(meshTriangles, triangles);
      }
      if (mesh) meshSlots++;
    }
    return { meshSlots, meshTriangles };
  };
  for (const field of ['meshSlots', 'meshTriangles'] as const) if (ready.some(b => b.rig.invariants?.[field] !== undefined)) {
    const values = ready.map(b => b.rig.invariants?.[field] ?? meshCounts(b)[field]);
    invariants[field] = field === 'meshSlots' ? values.reduce((a, b) => a + b, 0) : Math.max(...values);
  }
  if (Object.keys(invariants).length > 0) rig.invariants = invariants;

  // ---- the motion ---------------------------------------------------------------
  const easings: MotionSpec['easings'] = {};
  const groups: MotionSpec['groups'] = {};
  const tracks: MotionSpec['animations']['idle']['tracks'] = [];
  const idleDeform: SceneDeform[] = [];
  const repeatSeams: SceneRepeatSeam[] = [];
  // Every animation beside a character's idle rides along under its character's prefix (issue #183).
  // A with_idle count also folds the declared physics clip into the composed idle (#1615).
  const beside: Record<string, SceneAnimation> = {};
  const notes = new Set(ready.map((b) => b.motion.animations.idle.note));
  for (const [i, c] of scene.characters.entries()) {
    const b = byId.get(c.id) as CharacterBuild;
    const id = c.id;
    for (const [k, v] of Object.entries(b.motion.easings)) easings[prefixed(id, k)] = v;
    for (const [k, v] of Object.entries(b.motion.groups)) groups[prefixed(id, k)] = v.map((n) => P(id, n));
    const prefixTrack = (t: MotionSpec['animations']['idle']['tracks'][number], literalStepped = false): MotionSpec['animations']['idle']['tracks'][number] => {
      const tr = { ...t } as Record<string, unknown>;
      if (typeof tr.bone === 'string') tr.bone = P(id, tr.bone);
      if (typeof tr.group === 'string') tr.group = prefixed(id, tr.group);
      if (typeof tr.physics === 'string') tr.physics = prefixed(id, tr.physics);
      const memberMap = (v: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(v).map(([n, value]) => [P(id, n), value]));
      tr.keys = (t.keys as unknown as Array<Record<string, unknown>>).map((k) => ({
        ...k,
        ...(typeof k.ease === 'string' && !(literalStepped && k.ease === 'stepped') ? { ease: prefixed(id, k.ease) } : {}),
        ...(isRecord(k.v) ? { v: memberMap(k.v) } : {}),
        ...(isRecord(k.derive) ? { derive: { ...k.derive, ...(isRecord(k.derive.depth) ? { depth: memberMap(k.derive.depth) } : {}) } } : {}),
      }));
      return tr as unknown as MotionSpec['animations']['idle']['tracks'][number];
    };
    const deforms = (a: SceneAnimation, repeatedIdle = false): { deform?: SceneDeform[] } => a.deform === undefined ? {} : { deform: a.deform.map((d) => ({
      ...d, slot: prefixed(id, d.slot), attachment: prefixed(id, d.attachment),
      // default is the one shared skin, not a per-character name.
      keys: d.keys.map((k) => ({ ...k,
        ...(repeatedIdle && typeof k.ease === 'string' && k.ease !== 'stepped' ? { ease: prefixed(id, k.ease) } : {}),
        ...(Array.isArray(k.vertices) && c.scale !== 1 ? { vertices: k.vertices.map((v) => scaledBy(v as number, c.scale)) } : {}),
      })),
    })) };
    const animations = animationsOf(b.motion);
    let idle = animations.idle;
    const repeats = c.idle_repeats;
    if (repeats !== undefined) {
      const object = `scene.characters[${i}] motion.json animations.idle`;
      verifyRepeatSource?.(b, object);
      idle = repeatSceneKeys(idle, repeats, idleDuration, b.motion.groups, object);
    }
    for (const t of idle.tracks) tracks.push(scaledTrack(prefixTrack(t, repeats !== undefined), c.scale));
    idleDeform.push(...(deforms(idle, repeats !== undefined).deform ?? []));
    for (const [n, a] of Object.entries(animations)) if (n !== 'idle') {
      const source = foldedClips.get(id)?.get(n);
      const count = c.with_idle?.[n];
      const declared = c.with_idle !== undefined && Object.hasOwn(c.with_idle, n);
      beside[prefixed(id, n)] = { ...a, tracks: a.tracks.map(t => scaledTrack(prefixTrack(t, declared), c.scale)), ...deforms(a) };
      if (source === undefined || typeof count !== 'number') continue;
      const object = `scene.characters[${i}].with_idle[${JSON.stringify(n)}]`;
      const folded = repeatSceneKeys(source, count, idleDuration, b.motion.groups, object, undefined, {
        take: 'idle', into: repeatSeams, mapTarget: name => prefixed(id, name),
      });
      for (const t of folded.tracks) tracks.push(prefixTrack(t, true));
    }
  }
  const note = notes.size === 1 ? [...notes][0] : ready.map((b) => `${b.id}: ${b.motion.animations.idle.note}`).join(' | ');
  const motion: MotionSpec = { spec: 'rigc-motion/1', archetype: name, cut: name, easings, groups, animations: { idle: { duration: idleDuration, loop: true, note, tracks, ...(idleDeform.length === 0 ? {} : { deform: idleDeform }) }, ...beside } };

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
    order: { declared: [...scene.order], slots: slots.map((s) => s.name), judged_by: 'nothing' },
    idle_duration: idleDuration,
    scene_driven: sceneDrivenTakes(motion, sceneAnimations, sceneCamera),
    ...(scene.repeats === undefined ? {} : { repeats: { ...scene.repeats } }),
  };
  return {
    rig, motion, images, report, repeatSeams, characterManifests,
    ...(anyMeshReport ? { meshReport: meshReports } : {}),
    ...(sceneAnimations === undefined ? {} : { sceneAnimations }),
    ...(sceneCamera === undefined ? {} : { sceneCamera }),
    ...(sceneChannels === undefined ? {} : { sceneChannels }),
  };
}

// ---------------------------------------------------------------------------
// requirements across characters
// ---------------------------------------------------------------------------

/**
 * `SCENE_NAME_PREFIXED` for a `--requirements` file read against the composed
 * rig: a bone, constraint, slot or attachment the file names that the composed
 * rig does not hold, but that some character holds under that bare name, is
 * refused naming the prefixed names it could have meant. Any other miss is
 * left to `check`'s own `REQUIREMENTS_RESOLVES`, which names it in its words.
 */
export function requirementPrefixProblems(file: RequirementsFile, builds: readonly CharacterBuild[], plate: boolean, plates: readonly string[] = []): Problem[] {
  const out: Problem[] = [];
  const bare = {
    bone: (b: CharacterBuild) => b.rig.bones.map((x) => x.name).filter((n) => n !== ROOT_BONE),
    constraint: (b: CharacterBuild) => (b.rig.constraints ?? []).map((c) => String(c.name)),
    slot: (b: CharacterBuild) => b.rig.slots.map((s) => s.name),
    attachment: (b: CharacterBuild) => Object.values(b.rig.skins.default).flatMap((a) => Object.keys(a)),
  } as const;
  // What the composed rig will hold, by kind: each character's names under its prefix, and the shared root and plate.
  const own = (kind: keyof typeof bare): Set<string> => new Set([...builds.flatMap((b) => bare[kind](b).map((n) => prefixed(b.id, n))), ...(kind === 'bone' ? [ROOT_BONE] : []), ...(plate && kind !== 'constraint' ? [PLATE] : []), ...(kind !== 'constraint' ? plates : [])]);
  const kinds = {
    bone: { have: own('bone'), bare: bare.bone },
    constraint: { have: own('constraint'), bare: bare.constraint },
    slot: { have: own('slot'), bare: bare.slot },
    attachment: { have: own('attachment'), bare: bare.attachment },
  } as const;
  const look = (kind: keyof typeof kinds, name: unknown, where: string): void => {
    if (typeof name !== 'string' || kinds[kind].have.has(name)) return;
    const who = builds.filter((b) => kinds[kind].bare(b).includes(name)).map((b) => b.id);
    if (who.length === 0) return;
    out.push({
      code: 'SCENE_NAME_PREFIXED',
      object: `${file.path} ${where}`,
      detail: `names the ${kind} "${name}", which the composed rig holds only with a character's prefix: ${who.map((x) => `"${prefixed(x, name)}"`).join(' or ')}; a name crosses characters only with its prefix`,
    });
  };
  file.targets.forEach((t, i) => look('bone', t.bone, `targets[${i}].bone`));
  for (const r of file.requirements) {
    const at = `requirement "${r.name}"`;
    if ('bone' in r) look('bone', r.bone, `${at} bone`);
    if ('target' in r && 'bone' in r.target) look('bone', r.target.bone, `${at} target.bone`);
    if (r.kind === 'follow') look('constraint', r.constraint, `${at} constraint`);
    if (r.kind === 'stretch') {
      look('slot', r.slot, `${at} slot`);
      look('attachment', r.attachment, `${at} attachment`);
    }
    if (r.kind === 'seam') {
      look('slot', r.part, `${at} part`);
      look('slot', r.neighbour, `${at} neighbour`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// what is left unprefixed
// ---------------------------------------------------------------------------

/**
 * Every name in a composed rig and motion that is neither `root`, the plate's
 * (when `plate`), nor prefixed by one of `ids` — the grep the prefix-totality
 * control runs over what `compose` wrote. Each entry is `<where> "<name>"`.
 * Images are held to `<id>.` the same way.
 */
export function unprefixedNames(rig: RigSpec, motion: MotionSpec, ids: readonly string[], plate: boolean, plates: readonly string[] = [], sceneAnimations: readonly string[] = []): string[] {
  const bad: string[] = [];
  const hasPrefix = (n: unknown): boolean => typeof n === 'string' && ids.some((id) => n.startsWith(`${id}${PREFIX_SEP}`) && n.length > id.length + 1);
  const ok = (n: string, allowPlate: boolean): boolean => n === ROOT_BONE || (allowPlate && ((plate && n === PLATE) || plates.includes(n))) || hasPrefix(n);
  const name = (where: string, n: unknown, allowPlate = true): void => {
    if (typeof n !== 'string' || !ok(n, allowPlate)) bad.push(`${where} ${show(n)}`);
  };
  for (const b of rig.bones) {
    name('bone', b.name);
    if (b.parent !== undefined) name(`bone ${b.name} parent`, b.parent);
  }
  for (const s of rig.slots) {
    name('slot', s.name);
    name(`slot ${s.name} bone`, s.bone);
    // Issue #664: a front slot shows nothing at setup; null names nothing.
    if (s.attachment !== null) name(`slot ${s.name} attachment`, s.attachment);
  }
  for (const [slot, atts] of Object.entries(rig.skins.default)) {
    name('skin slot', slot);
    for (const [a, att] of Object.entries(atts)) {
      name(`skin ${slot} attachment`, a);
      const img = (att as unknown as Attachment).image;
      if (typeof img !== 'string' || !((plate && img === PLATE_IMAGE) || plates.some((_, i) => img === plateImageName(i)) || ids.some((id) => img.startsWith(`${id}${IMAGE_SEP}`)))) bad.push(`skin ${slot} ${a} image ${show(img)}`);
      const generator = (att as unknown as Attachment).generator;
      if (isRecord(generator) && isRecord(generator.depth)) {
        const image = generator.depth.image;
        if (typeof image !== 'string' || !ids.some(id => image.startsWith(`${id}${IMAGE_SEP}`))) bad.push(`skin ${slot} ${a} depth image ${show(image)}`);
      }
      const w = (att as unknown as Attachment).weights;
      if (Array.isArray(w)) for (const v of w as Array<Array<{ bone: string }>>) for (const e of v) name(`skin ${slot} ${a} weight bone`, e.bone, false);
    }
  }
  for (const c of rig.constraints ?? []) {
    name('constraint', c.name, false);
    for (const [field, arity] of CONSTRAINT_BONE_FIELDS[c.type as keyof typeof CONSTRAINT_BONE_FIELDS] ?? []) {
      const v = c[field];
      if (arity === 'one') name(`constraint ${String(c.name)} ${field}`, v, false);
      else if (Array.isArray(v)) for (const n of v) name(`constraint ${String(c.name)} ${field}`, n, false);
    }
    if (c.type === 'path') name(`constraint ${String(c.name)} slot`, c.slot, false);
    if (c.type === 'slider' && c.animation !== 'idle') name(`constraint ${String(c.name)} animation`, c.animation, false);
  }
  for (const s of rig.stops ?? []) {
    name('stop chain', s.chain, false);
    for (const l of s.links) name(`stop ${s.chain} link`, l, false);
    name(`stop ${s.chain} against`, s.against, false);
  }
  for (const entry of rig.invariants?.deformMayFold ?? []) name('invariants.deformMayFold slot', entry.slot, false);
  for (const { inputs } of rig.invariants?.deformSliderCombinations ?? []) {
    for (const { slider } of inputs) if (!hasPrefix(slider)) bad.push(`invariants.deformSliderCombinations slider ${show(slider)}`);
  }
  for (const d of rig.invariants?.detached ?? []) {
    name('invariants.detached bone', d.bone, false);
    name('invariants.detached notUnder', d.notUnder, false);
  }
  for (const ax of rig.invariants?.axes ?? []) {
    name('invariants.axes name', ax.name, false);
    for (const n of [...ax.through, ...ax.bones]) name(`invariants.axes ${ax.name} bone`, n, false);
  }
  for (const k of Object.keys(motion.easings)) name('easing', k, false);
  for (const [g, members] of Object.entries(motion.groups)) {
    name('group', g, false);
    for (const m of members) name(`group ${g} member`, m, false);
  }
  for (const [animation, a] of Object.entries(animationsOf(motion))) for (const t of a.tracks) {
    const tr = t as unknown as Record<string, unknown>;
    if ('bone' in tr) name('track bone', tr.bone, sceneAnimations.includes(animation));
    if ('group' in tr) name('track group', tr.group, false);
    if ('physics' in tr) name('track physics', tr.physics, false);
    for (const k of (tr.keys as Array<Record<string, unknown>>) ?? []) {
      if (typeof k.ease === 'string') name('key ease', k.ease, false);
      for (const map of [k.v, isRecord(k.derive) ? k.derive.depth : undefined]) if (isRecord(map)) for (const member of Object.keys(map)) name('key member', member, false);
    }
  }
  for (const [animation, a] of Object.entries(animationsOf(motion))) {
    if (animation !== 'idle' && !sceneAnimations.includes(animation)) name('animation', animation, false);
    for (const d of a.deform ?? []) {
      name('deform slot', d.slot, false);
      name('deform attachment', d.attachment, false);
      if (d.skin !== undefined && d.skin !== 'default') bad.push(`deform skin ${show(d.skin)}`);
    }
  }
  return bad;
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
          gated.camera = measureSceneCamera(build, composed, camera);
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
        const found = packedFileHash(build, file);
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

