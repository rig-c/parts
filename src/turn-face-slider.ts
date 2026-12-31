import { type Check, isPlainObject } from './config-check.ts';
import { EAR_DEPTH_RANGE } from './turn-model.ts';

interface DeriveSpec {
  kind: 'yaw' | 'pitch';
  degrees: number;
  about?: number;
  depth?: number | Readonly<Record<string, number>>;
  carried?: number | Readonly<Record<string, number>>;
}

export interface SliderKey {
  t: number;
  v?: number[] | Record<string, number[]>;
  derive?: DeriveSpec;
}

export interface SliderTrack {
  bone?: string;
  group?: string;
  property: string;
  keys: SliderKey[];
}

export interface DeformTimelineEntry {
  slot: string;
  attachment: string;
  keys: Array<{ t: number; vertices?: number[] }>;
}

export interface SliderAnimation {
  duration: number;
  tracks: SliderTrack[];
  deform?: DeformTimelineEntry[];
}

/** Validate active slider inputs before cloning tracks or changing the rig. */
export function checkSliders(c: Check, tilt?: SliderAnimation, turn?: SliderAnimation): boolean {
  let active = false;
  const [lo, hi] = EAR_DEPTH_RANGE;
  const earDepth = (path: string, value: unknown): void => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < lo || value > hi) {
      c.fail('CONFIG_TURN_EAR_DEPTH_RANGE', path,
        `is ${String(value)}; an ear depth in [${lo}, ${hi}] (at or behind the head pivot) is required`);
    }
  };
  for (const [name, anim] of [['tilt', tilt], ['turn', turn]] as const) {
    if (anim === undefined) continue;
    const path = `animations.${name}.tracks`;
    if (!c.array(path, anim?.tracks, false)) continue;
    for (let i = 0; i < anim.tracks.length; i++) {
      const track = anim.tracks[i];
      const at = `${path}[${i}]`;
      if (!Object.hasOwn(anim.tracks, i) || !isPlainObject(track)) {
        c.fail('CONFIG_FIELD_PRESENT', at, 'is absent or malformed; a track object is required');
        continue;
      }
      if (!c.array(`${at}.keys`, track.keys, false)) continue;
      const ear = track.group === 'ears' || track.bone === 'ear_r' || track.bone === 'ear_l';
      for (let j = 0; j < track.keys.length; j++) {
        const key = track.keys[j];
        const field = `${at}.keys[${j}]`;
        if (!Object.hasOwn(track.keys, j) || !isPlainObject(key)) {
          c.fail('CONFIG_FIELD_PRESENT', field, 'is absent or malformed; a key object is required');
          continue;
        }
        if (key.derive === undefined) continue;
        active = true;
        if (!isPlainObject(key.derive)) {
          c.fail('CONFIG_FIELD_TYPE', `${field}.derive`, 'requires a derive object');
          continue;
        }
        const depth = key.derive.depth;
        if (!ear || depth === undefined) continue;
        const target = `${field}.derive.depth`;
        if (isPlainObject(depth)) {
          for (const [member, value] of Object.entries(depth)) earDepth(`${target}.${member}`, value);
        } else earDepth(target, depth);
      }
    }
  }
  return active;
}
