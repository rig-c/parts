import { bezierForChannel, f32 } from '@rig-c/core/compile';
import { CORE_DOCUMENT_SPEC, CoreInputError, poseRawAnimation, readModel } from '@rig-c/core/core';
import { PartsError, refuseIfAny, type Problem } from './errors.ts';
import type { MotionSpec } from './motion.ts';
import { repeatSceneTimeline } from './scenerepeat.ts';
import { curveSeamProblem } from './sceneclips-seams.ts';
import { checkSceneFields } from './sceneclips-input.ts';

export interface SceneCameraSample {
  pan: [number, number];
  zoom: number;
}

export interface SceneCameraKey extends SceneCameraSample {
  t: number;
  ease?: string;
  curve?: number[] | 'stepped';
}

export interface SceneCamera {
  backdrop: string;
  tracks: Record<string, SceneCameraKey[]>;
}

export interface ResolvedSceneCameraTrack {
  /** Authored seconds, pan and zoom, with easings resolved to outgoing absolute curves. */
  keys: Omit<SceneCameraKey, 'ease'>[];
  duration: number;
  loop: boolean;
  /** The source clock for exact per-period coverage phases. */
  period?: number;
  samplePeriod?(time: number): SceneCameraSample;
  /** Sample on the authored clock, including the unwrapped terminal time. */
  sample(time: number): SceneCameraSample;
}

export interface ResolvedSceneCamera {
  backdrop: string;
  tracks: ReadonlyMap<string, ResolvedSceneCameraTrack>;
}

const CAMERA_TRACK = 'SCENE_CAMERA_TRACK';
const CAMERA_LOOP = 'SCENE_CAMERA_LOOP_CLOSES';
const CAMERA_PAN_CURVE_LENGTH = 8;
const CAMERA_CURVE_LENGTH = CAMERA_PAN_CURVE_LENGTH + 4; // Four handles each for pan X, pan Y and reciprocal zoom.

const cameraRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const cameraNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const cameraFloat = (v: unknown): boolean => cameraNumber(v) && Number.isFinite(Math.fround(v));
const cameraTrackField = (name: string): string => `scene.camera.tracks[${JSON.stringify(name)}]`;

function cameraValue(v: unknown): string {
  if (typeof v === 'number') return String(v);
  const json = JSON.stringify(v);
  return json === undefined ? String(v) : json.length > 80 ? `${json.slice(0, 77)}...` : json;
}

function cameraUnknownFields(raw: Record<string, unknown>, allowed: readonly string[], object: string, problems: Problem[]): void {
  for (const field of Object.keys(raw)) if (!allowed.includes(field)) {
    problems.push({ code: CAMERA_TRACK, object: `${object}.${field}`, detail: `is not a camera field. Use ${allowed.join(', ')}` });
  }
}

function usableZoom(zoom: number): boolean {
  const span = 1 / zoom;
  return Number.isFinite(zoom) && zoom > 0 && Number.isFinite(span) && span > 0;
}

function readCameraKeys(raw: unknown, object: string, problems: Problem[]): SceneCameraKey[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    problems.push({ code: CAMERA_TRACK, object, detail: `is ${cameraValue(raw)}. A nonempty list of { t, pan, zoom } keys is required` });
    return [];
  }
  const keys: SceneCameraKey[] = [];
  let previous = -Infinity;
  for (const [i, key] of raw.entries()) {
    const at = `${object}[${i}]`;
    if (!cameraRecord(key)) {
      problems.push({ code: CAMERA_TRACK, object: at, detail: `is ${cameraValue(key)}. An object with t, pan and zoom is required` });
      continue;
    }
    const before = problems.length;
    cameraUnknownFields(key, ['t', 'pan', 'zoom', 'ease', 'curve'], at, problems);
    const { t, pan, zoom, ease, curve } = key;
    const validTime = cameraNumber(t) && (i === 0 ? t === 0 : t > previous && t > 0);
    if (!validTime) problems.push({ code: CAMERA_TRACK, object: `${at}.t`, detail: `is ${cameraValue(t)} s. ${i === 0
      ? 'The first key must be at exactly 0 s'
      : `Each subsequent key must be at a finite positive time strictly after the previous key (${previous} s)`}` });
    if (cameraNumber(t)) previous = t;

    const validPan = Array.isArray(pan) && pan.length === 2 && cameraNumber(pan[0]) && cameraNumber(pan[1]);
    if (!validPan) problems.push({ code: CAMERA_TRACK, object: `${at}.pan`, detail: `is ${cameraValue(pan)}. Two finite scene pixel offsets [x, y] are required` });
    const validZoom = cameraNumber(zoom) && usableZoom(zoom);
    if (!validZoom) problems.push({ code: CAMERA_TRACK, object: `${at}.zoom`, detail: `is ${cameraValue(zoom)}. Positive finite zoom and reciprocal zoom are required` });

    if (ease !== undefined && (typeof ease !== 'string' || ease.length === 0)) {
      problems.push({ code: CAMERA_TRACK, object: `${at}.ease`, detail: `is ${cameraValue(ease)}. Use a nonempty easing name or "stepped"` });
    }
    if (curve !== undefined && curve !== 'stepped' && !(Array.isArray(curve) && curve.length === CAMERA_CURVE_LENGTH && [...curve].every(cameraFloat))) {
      problems.push({ code: CAMERA_TRACK, object: `${at}.curve`, detail: `is ${cameraValue(curve)}. Use "stepped" or ${CAMERA_CURVE_LENGTH} finite numbers at float32 precision` });
    }
    if (ease !== undefined && curve !== undefined) {
      problems.push({ code: CAMERA_TRACK, object: at, detail: 'carries both ease and curve. Use one outgoing curve declaration' });
    } else if (i === raw.length - 1 && (curve !== undefined || ease !== undefined)) {
      problems.push({ code: CAMERA_TRACK, object: at, detail: 'carries an outgoing easing or curve. The terminal key has no following segment' });
    }
    if (problems.length === before && validTime && validPan && validZoom) {
      keys.push({ t, pan: [pan[0], pan[1]], zoom, ...(typeof ease === 'string' ? { ease } : {}),
        ...(curve === 'stepped' || Array.isArray(curve) ? { curve: Array.isArray(curve) ? [...curve] : curve } : {}) });
    }
  }
  return keys;
}

/** Read the declaration before the scene's composed take names and easings are available. */
export function readSceneCamera(raw: unknown): SceneCamera {
  checkSceneFields(raw, 'scene.camera');
  if (!cameraRecord(raw)) {
    throw new PartsError([{ code: CAMERA_TRACK, object: 'scene.camera', detail: `is ${cameraValue(raw)}. A { backdrop, tracks } object is required` }]);
  }
  const problems: Problem[] = [];
  cameraUnknownFields(raw, ['backdrop', 'tracks'], 'scene.camera', problems);
  const backdrop = typeof raw.backdrop === 'string' ? raw.backdrop : '';
  if (backdrop.length === 0) problems.push({ code: 'SCENE_CAMERA_BACKDROP', object: 'scene.camera.backdrop', detail: `is ${cameraValue(raw.backdrop)}. Name the legacy plate or a declared plate` });
  const tracks: Array<[string, SceneCameraKey[]]> = [];
  if (cameraRecord(raw.tracks)) {
    for (const [name, keys] of Object.entries(raw.tracks)) tracks.push([name, readCameraKeys(keys, cameraTrackField(name), problems)]);
    if (tracks.length === 0) problems.push({ code: CAMERA_TRACK, object: 'scene.camera.tracks', detail: 'is empty. Name at least one composed take and its camera keys' });
  } else {
    problems.push({ code: CAMERA_TRACK, object: 'scene.camera.tracks', detail: `is ${cameraValue(raw.tracks)}. An object mapping take names to key lists is required` });
  }
  refuseIfAny(problems);
  return { backdrop, tracks: Object.fromEntries(tracks) };
}

const cameraChannels = (key: SceneCameraKey): [number, number, number] => [key.pan[0], key.pan[1], 1 / key.zoom];

/** Match the compiled bone timeline's stored time on the eased path. Off-grid
 * times use the lower adjacent float32 when nearest rounding would go up.
 */
function cameraStoredTime(time: number): number {
  const named = f32(time);
  const nearest = Math.fround(time);
  if (named === time || nearest <= time || !Number.isFinite(nearest)) return named;
  const bits = new DataView(new ArrayBuffer(4));
  bits.setFloat32(0, nearest);
  bits.setUint32(0, bits.getUint32(0) - 1);
  return f32(bits.getFloat32(0));
}

/** Lower three camera channels onto two independent root translations. Their
 * unrounded world coordinates are Core's evaluated channel values directly.
 * The document is synthetic and stays in memory. Its digest is a field the
 * parser requires, and the camera report binds the actual packed model separately.
 */
function cameraCoreSampler(keys: ResolvedSceneCameraTrack['keys'], times: number[], duration: number, object: string): ResolvedSceneCameraTrack['sample'] {
  const name = 'camera';
  const doc = readModel(JSON.stringify({
    spec: CORE_DOCUMENT_SPEC, referenceScale: 1, stage: null,
    bones: [{ name: 'pan' }, { name: 'span' }], slots: [], skins: [], constraints: [], events: [],
    animations: [{ name, duration, slots: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [],
      bones: [
        { name: 'pan', timelines: [{ name: 'translate', keys: keys.map((key, i) => ({
          time: times[i], x: f32(key.pan[0]), y: f32(key.pan[1]),
          curve: Array.isArray(key.curve) ? key.curve.slice(0, CAMERA_PAN_CURVE_LENGTH) : key.curve,
        })) }] },
        { name: 'span', timelines: [{ name: 'translatex', keys: keys.map((key, i) => ({
          time: times[i], value: f32(1 / key.zoom),
          curve: Array.isArray(key.curve) ? key.curve.slice(CAMERA_PAN_CURVE_LENGTH) : key.curve,
        })) }] },
      ] }],
    editorOrder: { skins: [], animations: [name] },
    images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: [], meshes: [], physics: [], deformTransforms: [], trackDerivations: [], rig: {},
    pages: [], spine: { sha256: '0'.repeat(64) },
  }), object);
  return time => {
    try {
      const pose = poseRawAnimation(doc, name, time === 0 ? [] : [time]).at(-1);
      if (pose === undefined) throw new CoreInputError('Core returned no camera pose');
      const [pan, span] = pose.bones;
      return checkCameraSample([pan.worldX, pan.worldY], 1 / span.worldX, time, object);
    } catch (err) {
      if (!(err instanceof CoreInputError)) throw err;
      throw new PartsError([{ code: CAMERA_TRACK, object, detail: `cannot evaluate the eased camera at t=${time} s. ${err.message}` }]);
    }
  };
}

function checkCameraSample(pan: [number, number], zoom: number, time: number, object: string): SceneCameraSample {
  if (!pan.every(Number.isFinite) || !usableZoom(zoom)) {
    throw new PartsError([{ code: CAMERA_TRACK, object, detail: `evaluates at t=${time} s to pan [${pan.join(', ')}] and zoom ${zoom}. A finite pan and a finite positive window are required` }]);
  }
  return { pan, zoom };
}

function cameraLoopProblem(first: SceneCameraSample, last: SceneCameraSample, duration: number, object: string, phase: string): Problem | null {
  if (first.pan[0] === last.pan[0] && first.pan[1] === last.pan[1] && first.zoom === last.zoom) return null;
  return { code: CAMERA_LOOP, object, detail: `${phase} start at t=0 s has pan [${first.pan.join(', ')}] and zoom ${first.zoom}. End at t=${duration} s has pan [${last.pan.join(', ')}] and zoom ${last.zoom}. A looping camera requires exact equality` };
}

/** Resolve only declared tracks, against the final take and easing names. */
export function resolveSceneCamera(camera: SceneCamera, motion: MotionSpec, repeats?: Readonly<Record<string, number>>): ResolvedSceneCamera {
  const problems: Problem[] = [];
  const tracks = new Map<string, ResolvedSceneCameraTrack>();
  for (const [name, authored] of Object.entries(camera.tracks)) {
    const object = cameraTrackField(name);
    const take = Object.hasOwn(motion.animations, name) ? motion.animations[name] : undefined;
    if (!cameraRecord(take) || !cameraNumber(take.duration) || take.duration < 0) {
      problems.push({ code: CAMERA_TRACK, object, detail: `requires a composed take named ${JSON.stringify(name)} with a finite nonnegative declared duration` });
      continue;
    }
    const { duration } = take;
    const loop = take.loop === true;
    const count = repeats !== undefined && Object.hasOwn(repeats, name) ? repeats[name] : undefined;
    const period = count === undefined ? duration : duration / count;
    const closedPeriod = loop || count !== undefined;
    const first = authored[0], last = authored.at(-1);
    if (last === undefined || last.t !== period) {
      const found = last === undefined ? 'no key' : `${last.t} s`;
      const detail = count === undefined
        ? `Take ${JSON.stringify(name)} declares ${duration} s and the terminal key must match exactly`
        : `Take ${JSON.stringify(name)} declares ${duration} s and scene.repeats[${JSON.stringify(name)}] is ${count}. The terminal key must match the ${period} s period exactly`;
      problems.push({ code: CAMERA_TRACK, object, detail: `ends at ${found}. ${detail}` });
      continue;
    }
    const before = problems.length;
    if (closedPeriod) {
      const problem = cameraLoopProblem(first, last, period, object, 'Authored');
      if (problem !== null) problems.push(problem);
    }

    const eased = authored.some(key => key.curve !== undefined || key.ease !== undefined);
    const times = authored.map(key => eased ? cameraStoredTime(key.t) : key.t);
    const keys = authored.map((key, i): ResolvedSceneCameraTrack['keys'][number] => {
      const at = `${object}[${i}]`;
      const normalized: ResolvedSceneCameraTrack['keys'][number] = { t: key.t, pan: [...key.pan], zoom: key.zoom };
      const from = cameraChannels(key);
      if (eased && (!Number.isFinite(times[i]) || (i > 0 && times[i] <= times[i - 1])
        || !from.every(cameraFloat) || Math.fround(from[2]) === 0)) {
        problems.push({ code: CAMERA_TRACK, object: at,
          detail: `at t=${key.t} s stores time ${times[i]} s and has channels [${from.join(', ')}]. ` +
            'Eased tracks require strictly increasing float32 times and finite float32 channels with a positive reciprocal zoom',
        });
      }
      if (key.curve === 'stepped' || key.ease === 'stepped') return { ...normalized, curve: 'stepped' };
      if (key.curve !== undefined) return { ...normalized, curve: key.curve.map(f32) };
      if (key.ease === undefined) return normalized;
      const handles = key.ease !== '' && Object.hasOwn(motion.easings, key.ease) ? motion.easings[key.ease] : undefined;
      if (!Array.isArray(handles) || handles.length !== 4 || ![...handles].every(cameraFloat)) {
        problems.push({ code: CAMERA_TRACK, object: `${at}.ease`, detail: `names ${JSON.stringify(key.ease)}. Declare that easing in the composed motion with four finite handles at float32 precision` });
        return normalized;
      }
      const to = cameraChannels(authored[i + 1]);
      if (from.every((v, c) => Math.fround(v) === Math.fround(to[c]))) return { ...normalized, curve: 'stepped' };
      const curve = from.flatMap((v, c) => bezierForChannel(handles, times[i], times[i + 1], v, to[c]));
      if (!curve.every(Number.isFinite)) {
        problems.push({ code: CAMERA_TRACK, object: `${at}.ease`, detail: `easing ${JSON.stringify(key.ease)} produces non-finite absolute handles at t=${key.t} s. Finite float32 handles are required` });
      }
      return { ...normalized, curve };
    });
    if (problems.length !== before) continue;

    let coreSample: ResolvedSceneCameraTrack['sample'] | undefined;
    let coreStart: SceneCameraSample | undefined, coreEnd: SceneCameraSample | undefined;
    if (eased) {
      try {
        coreSample = cameraCoreSampler(keys, times, period, object);
        const storedEnd = Math.fround(times[times.length - 1]);
        coreStart = coreSample(0);
        coreEnd = coreSample(storedEnd);
        if (closedPeriod) {
          const problem = cameraLoopProblem(coreStart, coreEnd, storedEnd, object, 'Core-evaluated');
          if (problem !== null) problems.push(problem);
        }
        if (count !== undefined && problems.length === before) {
          const penultimate = keys.length - 2;
          const curve = keys[penultimate]?.curve;
          if (Array.isArray(curve)) {
            const problem = curveSeamProblem(curve, times[penultimate], times[times.length - 1], storedEnd, object);
            if (problem !== null) problems.push(problem);
          }
        }
      } catch (err) {
        if (err instanceof PartsError) problems.push(...err.problems);
        else if (err instanceof CoreInputError) problems.push({ code: CAMERA_TRACK, object, detail: err.message });
        else throw err;
        continue;
      }
    }
    const easedStart = keys[0].curve !== undefined;
    const easedEnd = keys.at(-2)?.curve !== undefined;
    const easedSeam = closedPeriod && (easedStart || easedEnd);
    const checkTime = (time: number, end: number): void => {
      if (!Number.isFinite(time) || time < 0 || time > end) {
        throw new PartsError([{ code: CAMERA_TRACK, object, detail: `cannot sample t=${time} s. Authored time in [0, ${end}] s is required` }]);
      }
    };
    const samplePeriod = (time: number): SceneCameraSample => {
      checkTime(time, period);
      // At a curved loop seam use both unwrapped Core reads. The linear-only
      // seam uses both authored values, so the two ends share a precision.
      const endpoint = time === 0 && (easedSeam || easedStart) ? coreStart
        : time === period && (easedSeam || easedEnd) ? coreEnd : undefined;
      if (endpoint !== undefined) return { pan: [...endpoint.pan], zoom: endpoint.zoom };
      let low = 0, high = keys.length - 1;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (keys[mid].t <= time) low = mid;
        else high = mid - 1;
      }
      const from = keys[low], to = keys[low + 1];
      if (from.curve !== undefined && coreSample !== undefined) return coreSample(time);
      if (from.t === time || to === undefined) return checkCameraSample([...from.pan], from.zoom, time, object);
      const phase = (time - from.t) / (to.t - from.t);
      const mix = (a: number, b: number): number => a + (b - a) * phase;
      return checkCameraSample([mix(from.pan[0], to.pan[0]), mix(from.pan[1], to.pan[1])], 1 / mix(1 / from.zoom, 1 / to.zoom), time, object);
    };
    if (count === undefined) {
      tracks.set(name, { keys, duration, loop, sample: samplePeriod });
    } else if (problems.length === before) {
      try {
        tracks.set(name, {
          keys: repeatSceneTimeline(keys, count, period, duration, object), duration, loop,
          period, samplePeriod,
          sample(time) {
            checkTime(time, duration);
            if (time === duration) return samplePeriod(period);
            // Locate the splice by its emitted clock, including a quotient
            // that may round to an adjacent integer at a boundary.
            let copy = Math.min(Math.floor(time / period), count - 1);
            if (copy * period > time) copy--;
            else if (copy + 1 < count && (copy + 1) * period <= time) copy++;
            return samplePeriod(Math.min(time - copy * period, period));
          },
        });
      } catch (err) {
        if (!(err instanceof PartsError)) throw err;
        problems.push(...err.problems);
      }
    }
  }
  refuseIfAny(problems);
  return { backdrop: camera.backdrop, tracks };
}
