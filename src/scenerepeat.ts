/** Periodic splicing for character motion, scene motion and camera keys. */
import { isDeepStrictEqual } from 'node:util';
import { PartsError } from './errors.ts';

interface Key {
  t: number;
  curve?: unknown;
  ease?: unknown;
}

interface Idle {
  duration: number;
  tracks: Array<{ property: string; bone?: string; slot?: string; group?: string; physics?: string; path?: string; slider?: string; lag?: number; stagger?: number; keys: Key[] }>;
  deform?: Array<{ skin?: string; slot: string; attachment: string; keys: Key[] }>;
}

type TrackFamily = 'bone' | 'slot' | 'physics' | 'path' | 'slider' | 'group';

export interface SceneRepeatSeam {
  take: string;
  object: string;
  timeline: { family: TrackFamily; target: string; property: string }
    | { family: 'deform'; skin: string; slot: string; attachment: string };
  /** The closing key of copy i is at i * stride, including the final key. */
  stride: number;
  count: number;
}

interface SceneRepeatSeamCapture {
  take: string;
  into: SceneRepeatSeam[];
  mapTarget?: (name: string) => string;
}

function refuse(object: string, detail: string): never {
  throw new PartsError([{ code: 'SCENE_REPEAT_KEY_SEAM', object, detail: `${detail}. The source channel must splice without changing its keyed motion or introducing a physics reset` }]);
}

/** A key's outgoing interpolation is separate from the state it supplies. */
function state({ t: _time, curve: _curve, ease: _ease, ...payload }: Key): unknown {
  // With no authored offset, an omitted or trailing zero deform run names setup coordinates.
  if ('vertices' in payload) {
    if (!Array.isArray(payload.vertices)) delete payload.vertices;
    else {
      const run = payload.vertices.slice();
      while (run.length > 0 && run[run.length - 1] === 0) run.pop();
      if (run.length === 0) delete payload.vertices;
      else payload.vertices = run;
    }
  }
  return payload;
}

function atOffset<K extends Key>(key: K, offset: number, time = key.t + offset): K {
  if (offset === 0) return key;
  const curve = key.curve;
  return { ...key, t: time, ...(Array.isArray(curve) ? {
    curve: curve.map((n: number, i) => i % 2 === 0 ? n + offset : n),
  } : {}) };
}

function repeatTimeline<K extends Key>(keys: K[], count: number, period: number, duration: number, object: string,
  clocks: ReadonlyArray<{ target: string; shift: number }>, property?: string, captureCurveSeam?: (stride: number) => void): K[] {
  const first = keys[0], last = keys[keys.length - 1], before = keys[keys.length - 2];
  if (first === undefined) refuse(object, 'has no source keys');
  const startState = state(first), endState = state(last);
  let sharesKey = false;
  for (const { target, shift } of clocks) {
    const start = first.t + shift, end = last.t + shift;
    const clock = `${target} effective first/last key times ${start}/${end} s (lag/stagger ${shift} s, source period ${period} s)`;
    if (property === 'reset') {
      if (!(start > 0 && end < period)) refuse(object, `${clock}; a reset at or outside the boundary cannot be copied across the splice`);
      // A reset is an event, never a state key to coalesce. A float32 collision
      // at either end would move an interior event onto the splice.
      const offset = (count - 1) * period;
      if (Math.fround(offset + start) === Math.fround(offset) || Math.fround(offset + end) === Math.fround(offset + period)) {
        refuse(object, `${clock}; an interior reset reaches the boundary on the float32 clock of the last copy`);
      }
      continue;
    }
    if (start !== 0 || !(end <= period)) refuse(object, `${clock}; a splice needs an explicit start at 0 s and no keys past the source period`);
    if (!isDeepStrictEqual(startState, endState)) {
      refuse(object, `${clock}; the held end ${JSON.stringify(endState)} differs from the start ${JSON.stringify(startState)}`);
    }
    if (end !== period) continue; // The closed state holds through the gap to the next copy.
    sharesKey = true;
    if (before !== undefined && (property === 'inherit' || property === 'attachment' || before.curve === 'stepped' || before.ease === 'stepped') &&
        !isDeepStrictEqual(state(before), endState)) {
      refuse(object, `${clock}; the left limit ${JSON.stringify(state(before))} differs from the boundary key ${JSON.stringify(endState)}`);
    }
  }
  const stride = keys.length - (sharesKey ? 1 : 0);
  if (stride * count + (sharesKey ? 1 : 0) > 0xffffffff) refuse(object, `requires more keys than an array can hold for ${count} copies`);
  const out: K[] = [];
  for (let k = 0; k < count; k++) {
    // The shared key comes from the next copy so its outgoing easing survives.
    // The previous distinct key still carries its own arrival segment.
    const final = k === count - 1;
    const length = final ? keys.length : stride;
    for (let j = 0; j < length; j++) {
      // D + (N - 1) * D can differ from N * D in double arithmetic.
      const terminal = final && sharesKey && j === length - 1 ? duration - clocks[0].shift : undefined;
      out.push(atOffset(keys[j], k * period, terminal));
    }
  }
  if (sharesKey && before !== undefined && (Array.isArray(before.curve) || (typeof before.ease === 'string' && before.ease !== 'stepped'))) {
    captureCurveSeam?.(stride);
  }
  return out;
}

function checkRepeatClock(count: number, period: number, duration: number, object: string): void {
  if (!Number.isFinite(Math.fround(duration)) || Math.fround(period) === 0 || Math.fround((count - 1) * period) === Math.fround(duration)) {
    refuse(object, `the source period ${period} s cannot separate ${count} copies on the float32 playback clock at ${duration} s`);
  }
}

export function repeatSceneTimeline<K extends Key>(keys: K[], count: number, period: number, duration: number, object: string): K[] {
  checkRepeatClock(count, period, duration, object);
  return repeatTimeline(keys, count, period, duration, object, [{ target: object, shift: 0 }]);
}

export function repeatSceneKeys<T extends Idle>(idle: T, count: number, duration: number, groups: Readonly<Record<string, string[]>>, object: string,
  sceneRepeatField?: string, capture?: SceneRepeatSeamCapture): T {
  const period = idle.duration;
  checkRepeatClock(count, period, duration, object);
  const recordSeam = (timeline: SceneRepeatSeam['timeline'], where: string, stride: number): void => {
    if (capture !== undefined) capture.into.push({ take: capture.take, object: where, timeline, stride, count });
  };
  const trackClocks = (track: Idle['tracks'][number], where: string) => {
    const sceneTarget = sceneRepeatField === undefined ? undefined : track.slot ?? track.path ?? track.slider;
    const targets = track.group === undefined ? [track.bone ?? track.physics ?? sceneTarget ?? track.property]
      : Object.hasOwn(groups, track.group) ? groups[track.group] : [];
    if (targets.length === 0) refuse(where, `group ${JSON.stringify(track.group)} has no resolved members`);
    return targets.map((name, index) => ({ name, target: JSON.stringify(name), shift: (track.lag ?? 0) + (track.stagger ?? 0) * index }));
  };
  if (sceneRepeatField !== undefined) {
    // A clip's end is the latest effective key across its timelines. Closed
    // state channels can hold through a gap, and resets must stay interior.
    let end = -Infinity;
    for (const [i, track] of idle.tracks.entries()) {
      const key = track.keys.at(-1);
      if (key === undefined) continue;
      for (const { shift } of trackClocks(track, `${object}.tracks[${i}]`)) end = Math.max(end, key.t + shift);
    }
    for (const deform of idle.deform ?? []) {
      const key = deform.keys.at(-1);
      if (key !== undefined) end = Math.max(end, key.t);
    }
    if (end !== -Infinity && end !== period) throw new PartsError([{
      code: 'SCENE_REPEAT_DURATION', object,
      detail: `keys end at ${end} s. ${object}.duration declares ${duration} s and ${sceneRepeatField} is ${count}. The terminal time must match the ${period} s period exactly`,
    }]);
  }
  return {
    ...idle,
    duration,
    tracks: idle.tracks.map((track, i) => {
      const where = `${object}.tracks[${i}]`;
      const clocks = trackClocks(track, where);
      const record = capture === undefined ? undefined : (stride: number): void => {
        const family = (['bone', 'slot', 'physics', 'path', 'slider', 'group'] as const).find(field => track[field] !== undefined);
        if (family === undefined) return; // Core refuses a track with no target before the seam check.
        for (const { name } of clocks) {
          recordSeam({ family, target: capture.mapTarget?.(name) ?? name, property: track.property }, where, stride);
        }
      };
      return { ...track, keys: repeatTimeline(track.keys, count, period, duration, where, clocks, track.property, record) };
    }),
    ...(idle.deform === undefined ? {} : { deform: idle.deform.map((deform, i) => {
      const where = `${object}.deform[${i}]`;
      const clocks = [{ target: `${deform.slot}/${deform.attachment}`, shift: 0 }];
      const record = capture === undefined ? undefined : (stride: number): void => {
        recordSeam({ family: 'deform', skin: deform.skin ?? 'default', slot: deform.slot, attachment: deform.attachment }, where, stride);
      };
      return { ...deform, keys: repeatTimeline(deform.keys, count, period, duration, where, clocks, undefined, record) };
    }) }),
  };
}
