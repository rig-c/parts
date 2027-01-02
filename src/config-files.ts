import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, posix } from 'node:path';
import { type Check, isPlainObject, type Json, show } from './config-check.ts';
import type { ControlPose } from './config-control.ts';
import { repeatedKeys } from './config-json.ts';
import { ANIMATIONS_FROM_SPEC, type AnimationsFrom } from './config-model.ts';
import { SHA256_PATTERN } from './editreceipt.ts';
import { refuseIfAny } from './errors.ts';
import { type OccluderDeclaration, occluderFileProblems } from './occluders.ts';
import { REQUIREMENTS_SPEC } from './requirements.ts';
import { KEYPOINT_NAMES, type KeypointName, SKELETON_NAMES } from './skeleton.ts';

function isRegularFile(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Normalized POSIX segments; neither operand is resolved against the cwd. */
export function editedPathSegments(path: string): string[] {
  return posix.normalize(path).split('/').filter(p => p !== '' && p !== '.');
}

export function editedPathPrefix(from: readonly string[], to: readonly string[]): number {
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;
  return common;
}

/** Same absolute forms the relative-only loader refuses, including Windows forms. */
export function editedPathAbsolute(path: string): boolean {
  return isAbsolute(path) || /^(?:[\\/]|[A-Za-z]:[\\/])/.test(path);
}

/** Relative segments for a target representable under dir, including rebased siblings. */
export function relativeEditedFile(dir: string, next: string): string {
  const from = editedPathSegments(dir), to = editedPathSegments(next);
  const common = editedPathPrefix(from, to);
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/');
}

/** The pose file a checked `generation` block's control names, read relative to `base`; null for a built-in, an absent control, or a block already refused. */
export function poseBesideFile(
  c: Check,
  gen: Json,
  file: string,
  readObject: (c: Check, at: string, raw: Json) => Record<string, Json> | null,
): ControlPose | null {
  if (!isPlainObject(gen) || !isPlainObject(gen.control)) return null;
  const l = gen.latent;
  const latent = Array.isArray(l) && l.length === 2 &&
    Object.hasOwn(l, 0) && Object.hasOwn(l, 1) &&
    l.every((n) => typeof n === 'number' && Number.isInteger(n) && n > 0)
    ? ([l[0], l[1]] as [number, number])
    : null;
  return readControlPose(c, file, latent, readObject);
}

/**
 * Read the pose file `generation.control.skeleton` names (issue #198), every
 * problem collected in `c`. The file is the built-ins' shape, stated by its
 * fields: `{"width": W, "height": H, "points": {"nose": [x, y], …}}`.
 */
export function readControlPose(
  c: Check,
  file: string,
  latent: [number, number] | null,
  readObject: (c: Check, at: string, raw: Json) => Record<string, Json> | null,
): ControlPose | null {
  const field = 'config.generation.control.skeleton';
  const shape = `${SKELETON_NAMES.map((n) => `"${n}"`).join(' or ')}, or a pose file {"width": W, "height": H, "points": {"nose": [x, y], …the 18 body-18 keypoints}} at a path relative to the config's directory, is required`;
  if (!isRegularFile(file)) {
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
  const o = readObject(c, at, raw);
  if (o === null) return null;
  const w = Object.hasOwn(o, 'width') && c.int(`${at}.width`, o.width, 1) ? o.width : null;
  const h = Object.hasOwn(o, 'height') && c.int(`${at}.height`, o.height, 1) ? o.height : null;
  if (w !== null && h !== null && latent !== null && (w !== latent[0] || h !== latent[1])) {
    c.fail('CONFIG_POSE_CANVAS', at, `states a ${w}x${h} canvas; generation.latent's ${latent[0]}x${latent[1]} is required — the control image is drawn at the latent size and the points are read in its pixels, not scaled`);
  }
  const points = {} as Record<KeypointName, readonly [number, number]>;
  if (Object.hasOwn(o, 'points')) {
    const pts = o.points;
    if (!isPlainObject(pts)) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.points`, `is ${show(pts)}; an object of the 18 body-18 keypoints by name, each [x, y], is required`);
    } else {
      const names = Object.keys(pts);
      const missing = KEYPOINT_NAMES.filter((k) => !Object.hasOwn(pts, k));
      const unknown = names.filter((k) => !(KEYPOINT_NAMES as readonly string[]).includes(k));
      if (missing.length > 0 || unknown.length > 0) {
        c.fail(
          'CONFIG_POSE_KEYPOINTS',
          `${at}.points`,
          `holds ${names.length} keypoint(s); the ${KEYPOINT_NAMES.length} body-18 keypoints are required, each once (${KEYPOINT_NAMES.join(', ')})${missing.length > 0 ? ` — missing: ${missing.join(', ')}` : ''}${unknown.length > 0 ? ` — not body-18: ${unknown.join(', ')}` : ''}`,
        );
      }
      for (const k of KEYPOINT_NAMES) {
        if (!Object.hasOwn(pts, k)) continue;
        const v = pts[k];
        if (!(Array.isArray(v) && v.length === 2 &&
          Object.hasOwn(v, 0) && Object.hasOwn(v, 1) &&
          v.every((n) => typeof n === 'number' && Number.isFinite(n)))) {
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

/** Issue #556: the file `config.requirements` names is on disk — `CONFIG_FILE_PRESENT` otherwise. */
export function checkRequirementsFile(c: Check, file: string): void {
  if (isRegularFile(file)) return;
  c.fail('CONFIG_FILE_PRESENT', 'config.requirements', `names ${file}, which is no such file; a ${REQUIREMENTS_SPEC} file, its path relative to the config's directory, is required`);
}

/** Read the file `motion.animations_from` names (issue #183) and validate it into `c`. */
export function readAnimationsFromFile(
  c: Check,
  base: string,
  from: string,
  file: string,
  readObject: (c: Check, at: string, raw: Json) => Record<string, Json> | null,
): AnimationsFrom | null {
  const field = 'config.motion.animations_from';
  const form = `{"spec": "${ANIMATIONS_FROM_SPEC}", "animations": {"<name>": {"duration": …, "tracks": [...]}}}`;
  const shape = `a file in rig-c's motion-spec shape, ${form}, its path relative to the config's directory`;
  const where = `names ${JSON.stringify(from)}, resolved against the config's directory ${base} (not the working directory) to ${file}`;
  if (!isRegularFile(file)) {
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
  const o = readObject(c, at, raw);
  if (o !== null && !Object.hasOwn(o, 'spec')) {
    c.fail('CONFIG_FIELD_PRESENT', `${at}.spec`, `is absent and required: write "spec": "${ANIMATIONS_FROM_SPEC}" beside "animations", the motion-spec version motion.json states — the whole file is ${form}`);
  }
  if (o !== null && !Object.hasOwn(o, 'animations')) c.fail('CONFIG_FIELD_PRESENT', `${at}.animations`, 'is absent and required');
  if (o !== null && Object.hasOwn(o, 'spec') && o.spec !== ANIMATIONS_FROM_SPEC) {
    c.fail('CONFIG_FIELD_TYPE', `${at}.spec`, `is ${show(o.spec)}; "${ANIMATIONS_FROM_SPEC}" is required, the motion-spec version motion.json states`);
  }
  if (o !== null && Object.hasOwn(o, 'animations')) {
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

/** The file's bytes as read and as parsed JSON, or a refusal naming why not. Every loader reads through it. */
export function readConfigBytes(path: string): { raw: Json; bytes: Buffer } {
  if (!existsSync(path)) refuseIfAny([{ code: 'CONFIG_FILE_PRESENT', object: path, detail: 'no such file' }]);
  const bytes = readFileSync(path);
  const text = bytes.toString('utf8');
  let raw: Json;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    refuseIfAny([{ code: 'CONFIG_IS_JSON', object: path, detail: `does not parse as JSON: ${(err as Error).message}` }]);
  }
  // Check the original spelling before the last occurrence silently wins.
  refuseIfAny(repeatedKeys(text).map(({ at, key, count }) => ({
    code: 'CONFIG_KEY_UNIQUE',
    object: at === '' ? 'config' : `config.${at}`,
    detail: `names ${JSON.stringify(key)} ${count} times in ${path}; each key must occur once — JSON keeps only the last value`,
  })));
  return { raw, bytes };
}

/** The file as parsed JSON, or a refusal naming why not. */
export function readConfigFile(path: string): Json {
  return readConfigBytes(path).raw;
}

/** The occluder files, at the doors that know the config's directory but read the plan elsewhere. */
export function checkOccluderFiles(c: Check, assemble: Json, base: string | null): void {
  if (base === null || !isPlainObject(assemble) || !Array.isArray(assemble.occluders)) return;
  const declarations = (assemble.occluders as Json[]).flatMap((d): OccluderDeclaration[] => {
    if (!isPlainObject(d) || typeof d.image !== 'string' || d.image === '' || typeof d.sha256 !== 'string' || !SHA256_PATTERN.test(d.sha256)) return [];
    const plate = 'plate' in d && typeof d.plate === 'string' && d.plate !== '' ? { plate: d.plate } : {};
    return [{ image: d.image, sha256: d.sha256, under: [], rgb_within: 0, ...plate }];
  });
  c.problems.push(...occluderFileProblems(declarations, base));
}
