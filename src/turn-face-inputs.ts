import { type Check, eachDeclared, isPlainObject } from './config-check.ts';
import type { SliderAnimation } from './turn-face-slider.ts';
import { hasDeformWeights } from './turn-face-mesh.ts';
import { surfaceSetupGraph, type Depth25DTurnRig } from './turn-setup.ts';

function checkNumericInput(c: Check, at: string, value: unknown): void {
  if (isPlainObject(value)) {
    for (const [name, member] of Object.entries(value)) c.number(`${at}.${name}`, member);
  } else c.number(at, value);
}

function checkSliderValue(c: Check, at: string, value: unknown): void {
  const vector = (path: string, item: unknown): void => {
    if (c.array(path, item, true)) eachDeclared(c, path, item, (n, i) => { c.number(`${path}[${i}]`, n); });
  };
  if (isPlainObject(value)) {
    for (const [name, member] of Object.entries(value)) vector(`${at}.${name}`, member);
  } else vector(at, value);
}

// structuredClone drops inherited fields. Reject them before replacing either animation.
function ownFields(c: Check, at: string, value: object, fields: readonly string[]): void {
  for (const key of fields) {
    if (key in value && !Object.hasOwn(value, key)) c.fail('CONFIG_FIELD_PRESENT', `${at}.${key}`, 'is inherited; declare it directly or omit it');
  }
}

export function checkSurfaceObjects(c: Check, animations: Record<string, unknown>, skin: Record<string, unknown>): void {
  ownFields(c, 'animations', animations, ['tilt', 'turn']);
  for (const name of ['face', 'hair_front', 'hair_back', 'hairpin']) {
    const slot = Object.hasOwn(skin, name) ? skin[name] : undefined;
    if (slot === undefined) continue;
    const at = `skins.default.${name}`;
    if (!isPlainObject(slot)) c.fail('CONFIG_FIELD_TYPE', at, 'requires a map of attachments');
    else if (Object.hasOwn(slot, name) && slot[name] !== undefined && !isPlainObject(slot[name])) {
      c.fail('CONFIG_FIELD_TYPE', `${at}.${name}`, 'requires a region or mesh attachment object');
    }
  }
}

/** Check the values the legacy surface producer consumes after the slider shape and ear-depth checks. */
export function checkSurfaceKeys(
  c: Check,
  groups: Readonly<Record<string, string[]>> | undefined,
  tilt?: SliderAnimation,
  turn?: SliderAnimation,
): void {
  const referenced = new Set(['features', 'ears']);
  for (const [name, animation] of [['tilt', tilt], ['turn', turn]] as const) {
    if (!Array.isArray(animation?.tracks)) continue;
    const at = `animations.${name}`;
    ownFields(c, at, animation, ['tracks']);
    for (const [i, track] of animation.tracks.entries()) {
      if (!Object.hasOwn(animation.tracks, i) || !isPlainObject(track) || !Array.isArray(track.keys)) continue;
      ownFields(c, `${at}.tracks[${i}]`, track, ['keys', 'group', 'bone', 'property']);
      if (typeof track.group === 'string') referenced.add(track.group);
      const translates = track.property === 'translatex' || track.property === 'translatey';
      const ear = track.group === 'ears' || track.bone === 'ear_r' || track.bone === 'ear_l';
      for (const [j, key] of track.keys.entries()) {
        if (!Object.hasOwn(track.keys, j) || !isPlainObject(key)) continue;
        const path = `${at}.tracks[${i}].keys[${j}]`;
        ownFields(c, path, key, ['t', 'v', 'derive']);
        c.number(`${path}.t`, key.t);
        if (translates && key.v !== undefined) checkSliderValue(c, `${path}.v`, key.v);
        const d = key.derive;
        if (!isPlainObject(d)) continue;
        ownFields(c, `${path}.derive`, d, ['kind', 'degrees', 'depth', 'about', 'carried']);
        if (d.kind !== 'yaw' && d.kind !== 'pitch') {
          c.fail('CONFIG_FIELD_TYPE', `${path}.derive.kind`, `is ${JSON.stringify(d.kind) ?? 'absent'}; "yaw" or "pitch" is required`);
        }
        if (typeof d.degrees === 'number' && !Number.isFinite(d.degrees)) {
          c.fail('CONFIG_FIELD_TYPE', `${path}.derive.degrees`, `is ${d.degrees}; a finite number is required`);
        } else c.number(`${path}.derive.degrees`, d.degrees);
        if (d.about !== undefined) c.number(`${path}.derive.about`, d.about);
        if (!ear && d.depth !== undefined) checkNumericInput(c, `${path}.derive.depth`, d.depth);
        if (d.carried !== undefined) checkNumericInput(c, `${path}.derive.carried`, d.carried);
      }
    }
  }
  if (groups === undefined) return;
  if (!isPlainObject(groups)) {
    c.fail('CONFIG_FIELD_TYPE', 'motion.groups', 'requires an object of group names to member lists');
    return;
  }
  for (const name of referenced) {
    if (!Object.hasOwn(groups, name)) continue;
    const at = `motion.groups.${name}`;
    const members = groups[name];
    if (c.array(at, members, false)) eachDeclared(c, at, members, (member, i) => { c.string(`${at}[${i}]`, member); });
  }
}

/** A weighted attachment must supply the dense influence rows the surface samples. */
export function checkSurfaceWeights(
  c: Check,
  rig: Pick<Depth25DTurnRig, 'bones' | 'stops'>,
  attachments: Readonly<Record<string, Parameters<typeof hasDeformWeights>[0]>>,
): void {
  const setup = surfaceSetupGraph(rig);
  const bones = new Set(setup.bones.map(bone => bone.name));
  for (const [slot, attachment] of Object.entries(attachments)) {
    if (!hasDeformWeights(attachment)) continue;
    const at = `skins.default.${slot}.${slot}.weights`;
    if (!Array.isArray(attachment.weights) || attachment.weights.length === 0) {
      c.fail(slot === 'face' ? 'RIG_TURN_LEGACY_FACE_WEIGHTS' : 'CONFIG_FIELD_TYPE', at, 'has no weight rows; a non-empty weight row per vertex is required');
      continue;
    }
    if (Array.isArray(attachment.uvs) && attachment.uvs.length !== attachment.weights.length * 2) {
      c.fail('CONFIG_FIELD_TYPE', at, `has ${attachment.weights.length} rows for ${attachment.uvs.length} UV coordinates; one row per UV pair is required`);
    }
    eachDeclared(c, at, attachment.weights, (row, i) => {
      const rowAt = `${at}[${i}]`;
      if (!c.array(rowAt, row, true)) return;
      eachDeclared(c, rowAt, row, (influence, j) => {
        const pointAt = `${rowAt}[${j}]`;
        if (!isPlainObject(influence)) {
          c.fail('CONFIG_FIELD_TYPE', pointAt, 'requires a weight object with bone, x, y and weight');
          return;
        }
        const bone = influence.bone;
        if (c.string(`${pointAt}.bone`, bone) && !bones.has(setup.resolve(bone))) {
          c.fail('CONFIG_NAME_RESOLVES', `${pointAt}.bone`, `is ${JSON.stringify(bone)}; a bone with a setup frame is required`);
        }
        for (const key of ['x', 'y', 'weight'] as const) c.number(`${pointAt}.${key}`, influence[key]);
      });
    });
  }
}
