import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ACCEPTABLE_BARS } from './check.ts';
import { editorReceiptProblems } from './config.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import { type EditorReceipts } from './editreceipt.ts';
import { readSceneAnimations, readSceneCamera, type SceneAnimations, type SceneCamera } from './sceneclips.ts';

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

export const PLACEMENT_BONE = 'placement';

/** What the author says the plate's pixels are. Recorded; judged by nothing. */
export const PROVENANCES = ['observed', 'generated', 'unknown'] as const;
export type Provenance = (typeof PROVENANCES)[number];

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

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function show(v: unknown): string {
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

export type SceneSource = { at: string; bytes: Buffer; sha256: string } | { problem: Problem };

export function readSceneSource(path: string): SceneSource {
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

export function parseScene(source: SceneSource): SceneFile {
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
  if (Object.hasOwn(o, 'repeats')) sceneKeys.push('repeats');
  known(fields, 'scene', sceneKeys);
  if (!Object.hasOwn(o, 'spec') || o.spec !== SCENE_SPEC) fail('SCENE_SPEC', 'scene.spec', `is ${show(o.spec)}; "${SCENE_SPEC}" is required`);

  // canvas
  let canvas = { width: 0, height: 0 };
  if (!Object.hasOwn(o, 'canvas')) fail('SCENE_FIELD_PRESENT', 'scene.canvas', 'is absent and required; {"width": W, "height": H}, the shared stage in canvas px');
  else if (!isRecord(o.canvas)) fail('SCENE_FIELD_TYPE', 'scene.canvas', `is ${show(o.canvas)}; {"width": W, "height": H} is required`);
  else {
    known(o.canvas, 'scene.canvas', ['width', 'height']);
    for (const k of ['width', 'height'] as const) {
      const v = o.canvas[k];
      if (!Object.hasOwn(o.canvas, k)) fail('SCENE_FIELD_PRESENT', `scene.canvas.${k}`, 'is absent and required; a positive integer of canvas px');
      else if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) fail('SCENE_FIELD_TYPE', `scene.canvas.${k}`, `is ${show(v)}; a positive integer of canvas px is required`);
      else canvas = { ...canvas, [k]: v };
    }
  }

  // plate
  let plate: ScenePlate | null = null;
  if (Object.hasOwn(o, 'plate')) {
    const p = o.plate;
    if (!isRecord(p)) fail('SCENE_FIELD_TYPE', 'scene.plate', `is ${show(p)}; {"image": "<png>", "provenance": ${PROVENANCES.map((x) => `"${x}"`).join(' | ')}} is required when the key is present`);
    else {
      known(p, 'scene.plate', ['image', 'provenance', 'note', 'editor_receipts']);
      if (Object.hasOwn(p, 'editor_receipts')) {
        problems.push(...editorReceiptProblems(p.editor_receipts, 'scene.plate.editor_receipts').map((problem) => ({ ...problem, code: 'SCENE_EDITOR_RECEIPT' })));
      }
      const image = p.image;
      const prov = p.provenance;
      if (!Object.hasOwn(p, 'image')) fail('SCENE_FIELD_PRESENT', 'scene.plate.image', 'is absent and required; the plate PNG, relative to the scene file');
      else if (typeof image !== 'string' || image === '') fail('SCENE_FIELD_TYPE', 'scene.plate.image', `is ${show(image)}; a path is required`);
      if (!Object.hasOwn(p, 'provenance')) fail('SCENE_FIELD_PRESENT', 'scene.plate.provenance', `is absent and required; one of ${PROVENANCES.join(', ')} — what the plate's pixels are, which the author states and nothing judges`);
      else if (typeof prov !== 'string' || !(PROVENANCES as readonly string[]).includes(prov)) fail('SCENE_PLATE_PROVENANCE', 'scene.plate.provenance', `is ${show(prov)}; one of ${PROVENANCES.join(', ')} is required`);
      if (typeof image === 'string' && image !== '' && typeof prov === 'string' && (PROVENANCES as readonly string[]).includes(prov)) {
        plate = { image, imagePath: resolve(base, image), provenance: prov as Provenance, ...(Object.hasOwn(p, 'editor_receipts') ? { editor_receipts: p.editor_receipts as EditorReceipts } : {}), note: Object.hasOwn(p, 'note') && typeof p.note === 'string' ? p.note : null };
      }
    }
  }

  // Named layers are opt-in; keep the legacy plate reader and its bytes intact.
  const plates: NamedScenePlate[] = [];
  if (Object.hasOwn(o, 'plates')) {
    if (!Array.isArray(o.plates)) fail('SCENE_FIELD_TYPE', 'scene.plates', `is ${show(o.plates)}; a list of named plates is required`);
    else {
      const seen = new Map<string, number>();
      o.plates.forEach((p, i) => {
        const where = `scene.plates[${i}]`;
        if (!isRecord(p)) { fail('SCENE_FIELD_TYPE', where, `is ${show(p)}; {name, image, provenance, at} is required`); return; }
        known(p, where, ['name', 'image', 'provenance', 'at', 'opaque_backdrop', 'editor_receipts', 'note']);
        for (const key of ['name', 'image', 'provenance']) {
          if (!Object.hasOwn(p, key)) fail('SCENE_FIELD_PRESENT', `${where}.${key}`, 'is absent and required');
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
        if (Object.hasOwn(p, 'opaque_backdrop') && typeof p.opaque_backdrop !== 'boolean') fail('SCENE_FIELD_TYPE', `${where}.opaque_backdrop`, `is ${show(p.opaque_backdrop)}; a boolean is required`);
        if (Object.hasOwn(p, 'editor_receipts')) problems.push(...editorReceiptProblems(p.editor_receipts, `${where}.editor_receipts`).map(problem => ({ ...problem, code: 'SCENE_EDITOR_RECEIPT' })));
        if (typeof p.name === 'string' && p.name !== '' && typeof p.image === 'string' && p.image !== '' && (PROVENANCES as readonly unknown[]).includes(p.provenance) && placed) {
          plates.push({ name: p.name, image: p.image, imagePath: resolve(base, p.image), provenance: p.provenance as Provenance, at: at as [number, number], note: Object.hasOwn(p, 'note') && typeof p.note === 'string' ? p.note : null,
            ...(Object.hasOwn(p, 'opaque_backdrop') ? { opaque_backdrop: p.opaque_backdrop as boolean } : {}),
            ...(Object.hasOwn(p, 'editor_receipts') ? { editor_receipts: p.editor_receipts as EditorReceipts } : {}) });
        }
      });
    }
  }

  // characters
  const characters: SceneCharacter[] = [];
  if (!Object.hasOwn(o, 'characters')) fail('SCENE_FIELD_PRESENT', 'scene.characters', 'is absent and required; a list of {"id", "build", "offset"}, at least one');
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
      if (Object.hasOwn(c, 'placement_pivot')) keys.push('placement_pivot'); // Keep the default unknown-key diagnostic byte-stable.
      if (Object.hasOwn(c, 'idle_repeats')) keys.push('idle_repeats');
      if (Object.hasOwn(c, 'with_idle')) keys.push('with_idle');
      known(c, where, keys);
      let ok = true;
      for (const k of ['id', 'build', 'offset']) {
        if (!Object.hasOwn(c, k)) {
          fail('SCENE_FIELD_PRESENT', `${where}.${k}`, `is absent and required${k === 'offset' ? '; [x, y], the translation from the build\'s rig px to canvas px — (0, 0) is written, never assumed' : ''}`);
          ok = false;
        }
      }
      const id = c.id;
      if (Object.hasOwn(c, 'id') && typeof id !== 'string') {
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
      if (Object.hasOwn(c, 'build') && (typeof c.build !== 'string' || c.build === '')) {
        fail('SCENE_FIELD_TYPE', `${where}.build`, `is ${show(c.build)}; the directory a green \`rig-parts build\` wrote (its --out), relative to the scene file, is required`);
        ok = false;
      }
      const off = c.offset;
      if (Object.hasOwn(c, 'offset') && !(Array.isArray(off) && off.length === 2 && off.every((v) => typeof v === 'number' && Number.isFinite(v)))) {
        fail('SCENE_FIELD_TYPE', `${where}.offset`, `is ${show(off)}; [x, y], two finite numbers of canvas px, is required`);
        ok = false;
      }
      const sc = c.scale;
      if (Object.hasOwn(c, 'scale') && !(typeof sc === 'number' && Number.isFinite(sc) && sc > 0)) {
        fail('SCENE_FIELD_TYPE', `${where}.scale`, `is ${show(sc)}; a positive finite number is required — the character's size on the canvas about its stage's top-left corner, 1 drawing it as built (the default when the key is absent)`);
        ok = false;
      }
      if (Object.hasOwn(c, 'canvas_clip') && c.canvas_clip !== true) {
        fail('SCENE_FIELD_TYPE', `${where}.canvas_clip`, `is ${show(c.canvas_clip)}; literal true is required when the key is present — omit it to require containment on the canvas`);
        ok = false;
      }
      if (Object.hasOwn(c, 'placement_pivot') && c.placement_pivot !== true) {
        fail('SCENE_FIELD_TYPE', `${where}.placement_pivot`, `is ${show(c.placement_pivot)}. Literal true is required when the key is present`);
        ok = false;
      }
      const repeats = Object.hasOwn(c, 'idle_repeats') ? c.idle_repeats : undefined;
      if (Object.hasOwn(c, 'idle_repeats') && !(typeof repeats === 'number' && Number.isSafeInteger(repeats) && repeats >= 2)) {
        fail('SCENE_REPEAT_COUNT', `${where}.idle_repeats`, `is ${show(repeats)}. Declare a safe integer of 2 or more, or omit the field to use one source period`);
        ok = false;
      }
      let withIdle: SceneCharacter['with_idle'];
      if (Object.hasOwn(c, 'with_idle')) {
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
      if (Object.hasOwn(c, 'accept')) {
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
        scale: Object.hasOwn(c, 'scale') ? (sc as number) : 1,
        accept: Object.hasOwn(c, 'accept') ? [...(acc as string[])] : [],
        ...(Object.hasOwn(c, 'canvas_clip') && c.canvas_clip === true ? { canvas_clip: true } : {}),
        ...(Object.hasOwn(c, 'placement_pivot') && c.placement_pivot === true ? { placement_pivot: true } : {}),
        ...(typeof repeats === 'number' ? { idle_repeats: repeats } : {}),
        ...(withIdle === undefined ? {} : { with_idle: withIdle }),
      });
    });
  }

  // order
  const order: string[] = [];
  if (!Object.hasOwn(o, 'order')) fail('SCENE_FIELD_PRESENT', 'scene.order', 'is absent and required; the declared draw order, back to front: character ids and "<id>:<slot>" entries, every slot once — nothing infers it');
  else if (!Array.isArray(o.order)) fail('SCENE_FIELD_TYPE', 'scene.order', `is ${show(o.order)}; a list of strings is required`);
  else {
    o.order.forEach((e, i) => {
      if (typeof e !== 'string' || e === '') fail('SCENE_FIELD_TYPE', `scene.order[${i}]`, `is ${show(e)}; a character id or "<id>${PREFIX_SEP}<slot>" is required`);
      else order.push(e);
    });
  }
  let animations: SceneAnimations | undefined;
  if (Object.hasOwn(o, 'animations')) {
    try { animations = readSceneAnimations(o.animations, at); }
    catch (err) {
      if (!(err instanceof PartsError)) throw err;
      problems.push(...err.problems);
    }
  }
  let camera: SceneCamera | undefined;
  if (Object.hasOwn(o, 'camera')) {
    try { camera = readSceneCamera(rawCamera); }
    catch (err) {
      if (!(err instanceof PartsError)) throw err;
      problems.push(...err.problems);
    }
  }
  let repeats: SceneFile['repeats'];
  if (Object.hasOwn(o, 'repeats')) {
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
  if (!(Object.hasOwn(o, 'animations') && isRecord(o.animations) && Object.hasOwn(o.animations, 'idle'))) {
    for (const c of characters) if (c.idle_repeats !== undefined) {
      fail('SCENE_REPEAT_IDLE_REQUIRED', 'scene.animations.idle', `is absent for character ${show(c.id)} with idle_repeats ${c.idle_repeats}. Declare the scene idle and its duration`);
    }
  }
  refuseIfAny(problems);
  return { path: at, sha256, canvas, plate, ...(Object.hasOwn(o, 'plates') ? { plates } : {}), ...(animations === undefined ? {} : { animations }),
    ...(repeats === undefined ? {} : { repeats }), ...(camera === undefined ? {} : { camera }), characters, order };
}
