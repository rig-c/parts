/** Scene-authored clips use final names and Core's motion parser and poser. */
import { CompileError } from '@rig-c/core/errors';
import { parseMotionSpec, type MotionSpec as CoreMotion } from '@rig-c/core/motion';
import { CoreInputError, poseRawAnimation, readModel, type RawPose } from '@rig-c/core/core';
import { PartsError, refuseIfAny, type Problem } from './errors.ts';
import type { MotionSpec } from './motion.ts';
import type { RigSpec } from './rig.ts';
import { repeatSceneKeys, type SceneRepeatSeam } from './scenerepeat.ts';
import type { ResolvedSceneCamera } from './sceneclips-camera.ts';
import { sourceCurveSeamProblems } from './sceneclips-seams.ts';
import { checkSceneFields } from './sceneclips-input.ts';

export { readSceneCamera, resolveSceneCamera, type SceneCameraSample, type SceneCameraKey, type SceneCamera,
  type ResolvedSceneCameraTrack, type ResolvedSceneCamera } from './sceneclips-camera.ts';
export { sceneRepeatCurveProblems } from './sceneclips-seams.ts';

export type SceneAnimations = CoreMotion['animations'];

export interface SceneDrivenTake {
  view: boolean;
  timelines: string[];
}

/** Local bone axes written by each Spine 4.x timeline property. */
export const SCENE_BONE_AXES: Readonly<Record<string, readonly string[]>> = {
  translate: ['x', 'y'],
  translatex: ['x'],
  translatey: ['y'],
  scale: ['scaleX', 'scaleY'],
  scalex: ['scaleX'],
  scaley: ['scaleY'],
  shear: ['shearX', 'shearY'],
  shearx: ['shearX'],
  sheary: ['shearY'],
  rotate: ['rotation'],
  inherit: ['inherit'],
};

export function isSceneBoneProperty(property: string): boolean {
  return Object.hasOwn(SCENE_BONE_AXES, property);
}

type SceneTrack = SceneAnimations[string]['tracks'][number];

export const UNSCALED_PHYSICS_TRACK_PROPERTIES: readonly string[] = ['inertia', 'strength', 'damping', 'mass', 'mix', 'reset'];
export const FORCE_PHYSICS_TRACK_PROPERTIES: readonly string[] = ['wind', 'gravity'];

function trackTargets(track: SceneTrack, groups: MotionSpec['groups']): string[] {
  const direct = track.bone ?? track.slot ?? track.physics ?? track.path ?? track.slider;
  if (direct !== undefined) return [direct];
  return track.group !== undefined && Object.hasOwn(groups, track.group) ? groups[track.group] : [];
}

function trackFamily(track: SceneTrack): 'bone' | 'slot' | 'physics' | 'path' | 'slider' {
  if (track.physics !== undefined) return 'physics';
  if (track.path !== undefined) return 'path';
  if (track.slider !== undefined) return 'slider';
  if (track.group !== undefined && (UNSCALED_PHYSICS_TRACK_PROPERTIES.includes(track.property) ||
    FORCE_PHYSICS_TRACK_PROPERTIES.includes(track.property))) return 'physics';
  if (track.bone !== undefined) return 'bone';
  if (isSceneBoneProperty(track.property)) return 'bone';
  return 'slot'; // Core validates that the property belongs to this family.
}

function timelineName(name: string): string {
  return name.replaceAll('%', '%25').replaceAll(' ', '%20').replaceAll('.', '%2E').replaceAll('/', '%2F');
}

/** Report authored scene addresses on the composed clock. Core validates the targets at the gate. */
export function sceneDrivenTakes(motion: MotionSpec, clips?: SceneAnimations, camera?: ResolvedSceneCamera): Record<string, SceneDrivenTake> {
  return Object.fromEntries(Object.keys(motion.animations).sort().map(name => {
    const clip = clips !== undefined && Object.hasOwn(clips, name) ? clips[name] : undefined;
    const timelines: string[] = [];
    for (const track of clip?.tracks ?? []) {
      const family = trackFamily(track);
      for (const target of trackTargets(track, motion.groups)) timelines.push(`${family} ${timelineName(target)}.${track.property}`);
    }
    for (const family of ['ik', 'transform'] as const) {
      for (const track of clip?.[family] ?? []) timelines.push(`${family} ${timelineName(track.constraint)}`);
    }
    for (const family of ['deform', 'sequence'] as const) {
      for (const track of clip?.[family] ?? []) {
        const target = [track.skin ?? 'default', track.slot, track.attachment].map(timelineName).join('/');
        timelines.push(`${family} ${target}`);
      }
    }
    if (clip?.drawOrder?.length) timelines.push('drawOrder');
    return [name, { view: camera?.tracks.has(name) ?? false, timelines: timelines.sort() }];
  }));
}

export interface ScenePlacementPivot {
  name: string;
  rootBinding?: string;
  field: string;
}

const PLACEMENT_TRANSLATIONS: readonly string[] = ['translate', 'translatex', 'translatey'];

function placementTrackProblems(clips: SceneAnimations, pivots: readonly ScenePlacementPivot[]): Problem[] {
  if (pivots.length === 0) return [];
  const problems: Problem[] = [];
  const targets = new Map<string, ScenePlacementPivot>();
  const unused = new Set(pivots);
  for (const pivot of pivots) {
    targets.set(pivot.name, pivot);
    if (pivot.rootBinding !== undefined) targets.set(pivot.rootBinding, pivot);
  }
  for (const [name, clip] of Object.entries(clips)) for (const [i, track] of clip.tracks.entries()) {
    if (track.bone === undefined) continue;
    const pivot = targets.get(track.bone);
    if (pivot === undefined) continue;
    const onPivot = track.bone === pivot.name;
    if (!onPivot || !PLACEMENT_TRANSLATIONS.includes(track.property)) {
      problems.push({
        code: 'SCENE_PIVOT_TRACK', object: `scene.animations.${name}.tracks[${i}]`,
        detail: `keys ${JSON.stringify(track.bone)} with ${JSON.stringify(track.property)}. ${onPivot
          ? `Its scene motion must use ${PLACEMENT_TRANSLATIONS.join(', ')} in final scene units`
          : `The root binding must stay unkeyed. Key translation on ${JSON.stringify(pivot.name)}`}`,
      });
      unused.delete(pivot); // The track refusal already explains how to key this pivot.
    } else if (track.keys.length > 0) {
      unused.delete(pivot); // Core validates the key values, times, curves and target shape.
    }
  }
  for (const pivot of unused) problems.push({
    code: 'SCENE_PIVOT_UNUSED', object: pivot.field,
    detail: `adds bone ${JSON.stringify(pivot.name)} with no scene translation key. Key it with ${PLACEMENT_TRANSLATIONS.join(', ')} in scene.animations or omit the opt-in`,
  });
  return problems;
}

/** Core owns shape, required numbers, key times and all target families. */
export function readSceneAnimations(raw: unknown, where: string): SceneAnimations {
  checkSceneFields(raw, 'scene.animations');
  try {
    return parseMotionSpec({ spec: 'rigc-motion/1', archetype: 'scene', cut: 'scene', easings: {}, groups: {}, animations: raw }, where).animations;
  } catch (err) {
    if (!(err instanceof CompileError) || err.code === undefined) throw err;
    throw new PartsError([{ code: err.code, object: 'scene.animations', detail: err.message }]);
  }
}

/** Expand scene-authored keys on the composed clock before merging timelines. */
export function repeatSceneAnimations(clips: SceneAnimations | undefined, groups: Readonly<Record<string, string[]>>,
  repeats?: Readonly<Record<string, number>>, repeatSeams?: SceneRepeatSeam[]): SceneAnimations {
  const authored = clips ?? {};
  if (repeats === undefined) return authored;
  const problems: Problem[] = [];
  const expanded = { ...authored };
  for (const [name, count] of Object.entries(repeats)) {
    const field = `scene.repeats[${JSON.stringify(name)}]`;
    const object = `scene.animations.${name}`;
    const clip = Object.hasOwn(authored, name) ? authored[name] : undefined;
    if (clip === undefined || !(clip.duration > 0)) {
      problems.push({ code: 'SCENE_REPEAT_DURATION', object: field,
        detail: `is ${count} and ${object}.duration is ${clip === undefined ? 'absent' : `${clip.duration} s`}. Declare a positive whole take duration` });
      continue;
    }
    const before = problems.length;
    for (const family of ['ik', 'transform', 'sequence', 'drawOrder', 'events'] as const) {
      if ((clip[family]?.length ?? 0) > 0) problems.push({ code: 'SCENE_REPEAT_KEY_SEAM', object: `${object}.${family}`,
        detail: `${field} is ${count}. This declaration splices scene tracks, deforms and camera keys; this timeline has no defined repeat splice` });
    }
    if (problems.length !== before) continue;
    try {
      const capture = repeatSeams === undefined ? undefined : { take: name, into: repeatSeams };
      expanded[name] = repeatSceneKeys({ ...clip, duration: clip.duration / count }, count, clip.duration, groups, object, field, capture);
    } catch (err) {
      if (!(err instanceof PartsError)) throw err;
      problems.push(...err.problems);
    }
  }
  refuseIfAny(problems);
  return expanded;
}

/** Core slider source properties and the bone timeline channels that feed them. */
function sliderInputChannel(source: unknown, property: string): number | null {
  switch (source) {
    case 'rotate': return property === 'rotate' ? 0 : null;
    case 'x': return property === 'translatex' || property === 'translate' ? 0 : null;
    case 'y': return property === 'translatey' ? 0 : property === 'translate' ? 1 : null;
    case 'scaleX': return property === 'scalex' || property === 'scale' ? 0 : null;
    case 'scaleY': return property === 'scaley' ? 0 : property === 'scale' ? 1 : null;
    case 'shearY': return property === 'sheary' ? 0 : property === 'shear' ? 1 : null;
    default: return null; // Core names unsupported slider source properties at its gate.
  }
}

function indexSliderInputs(constraints: RigSpec['constraints']): Map<unknown, NonNullable<RigSpec['constraints']>> {
  const byBone = new Map<unknown, NonNullable<RigSpec['constraints']>>();
  for (const constraint of constraints ?? []) {
    if (constraint.type !== 'slider') continue;
    const bone = constraint.bone;
    const sliders = byBone.get(bone);
    if (sliders === undefined) byBone.set(bone, [constraint]);
    else sliders.push(constraint);
  }
  return byBone;
}

/** Append timelines without changing existing idle payloads or character physics. */
export function mergeSceneAnimations(rig: RigSpec, motion: MotionSpec, clips: SceneAnimations, pivots: readonly ScenePlacementPivot[] = []): SceneChannelAudit {
  const problems = placementTrackProblems(clips, pivots);
  const audit: SceneChannelAudit = { problems: [] };
  const animations = motion.animations as unknown as SceneAnimations;
  let sliderInputs: ReturnType<typeof indexSliderInputs> | undefined;
  for (const [name, clip] of Object.entries(clips)) {
    const existing = Object.hasOwn(animations, name) ? animations[name] : undefined;
    if (existing !== undefined && name !== 'idle') {
      problems.push({ code: 'SCENE_ANIMATION_NAME_FREE', object: `scene.animations.${name}`, detail: `already names an imported animation; only idle may be extended` });
      continue;
    }
    if (existing !== undefined && clip.duration !== existing.duration) {
      problems.push({ code: 'SCENE_DURATION_AGREES', object: `scene.animations.${name}.duration`, detail: `is ${clip.duration}; composed idle declares ${existing.duration}; equal durations are required, without retiming` });
      continue;
    }
    // Bounds belong to the actual final slider, never to a guessed dial-name list.
    // Core resolves an omitted `from` to zero. The editor's `max` is authored.
    for (const track of clip.tracks) {
      if (track.group !== undefined && (!Object.hasOwn(motion.groups, track.group) || !Array.isArray(motion.groups[track.group]))) {
        problems.push({ code: 'CE_COMPILE_ANIMATION_GROUP_UNKNOWN', object: `scene.animations.${name}`,
          detail: `animation "${name}": unknown group "${track.group}"; an own declared group is required` });
        continue;
      }
      const targets = trackFamily(track) === 'bone' ? trackTargets(track, motion.groups) : [];
      for (const bone of targets) for (const slider of (sliderInputs ??= indexSliderInputs(rig.constraints)).get(bone) ?? []) {
        if (slider.bone !== bone) continue;
        const channel = sliderInputChannel(slider.property, track.property);
        if (channel === null) continue;
        const from = slider.from === undefined ? 0 : slider.from, max = slider.max;
        if (typeof from !== 'number' || !Number.isFinite(from) || typeof max !== 'number' || !Number.isFinite(max) || from > max) {
          problems.push({ code: 'SCENE_DIAL_RANGE_DECLARED', object: `scene.animations.${name} bone "${bone}" slider "${String(slider.name)}"`, detail: `has no readable declared range: from ${String(from)}, max ${String(max)}; declare an ordered range with finite max before keying this dial` });
          continue;
        }
        for (const key of track.keys) {
          if (key.derive !== undefined) {
            problems.push({ code: 'SCENE_DIAL_KEY_DECLARED', object: `scene.animations.${name} bone "${bone}" slider "${String(slider.name)}" key t=${key.t}`,
              detail: `uses derive on the slider's ${String(slider.property)} input; declare an explicit numeric v in [${from}, ${max}] so its own bounds can be checked` });
            continue;
          }
          const value = key.v !== null && typeof key.v === 'object' && !Array.isArray(key.v) ? key.v[bone] : key.v;
          if (!Array.isArray(value)) continue; // Core refuses missing/malformed values; derived slider inputs were refused above.
          const v = value[channel];
          if (typeof v === 'number' && (v < from || v > max)) problems.push({
            code: 'SCENE_DIAL_KEY_RANGE', object: `scene.animations.${name} bone "${bone}" slider "${String(slider.name)}" key t=${key.t}`,
            detail: `value ${v} is outside declared range [${from}, ${max}]`,
          });
        }
      }
    }
    audit.problems.push(...sharedBoneAxes(name, clip, existing, motion.groups));
    if (existing === undefined) Object.defineProperty(animations, name, { value: structuredClone(clip), enumerable: true, configurable: true, writable: true });
    else {
      // Core rejects overlapping property claims after expansion, including group/bone collisions.
      // Keep the existing idle metadata; every timeline collection is appended in producer order.
      for (const field of ['tracks', 'deform', 'ik', 'transform', 'sequence', 'events', 'drawOrder'] as const) {
        const added = clip[field];
        if (added !== undefined) Object.assign(existing, { [field]: [...(existing[field] ?? []), ...structuredClone(added)] });
      }
    }
  }
  refuseIfAny(problems);
  const writers = characterConstraintWriters(rig, motion.groups, animations);
  for (const [name, clip] of Object.entries(clips)) {
    const bones = boneProperties(clip, motion.groups);
    for (const [bone, properties] of bones) for (const constraint of writers.get(bone) ?? []) {
      const keys = [...properties].map(p => JSON.stringify(p)).join(', ');
      audit.problems.push({
        code: 'SCENE_CHANNEL_SHARED', object: `scene.animations.${name} bone ${JSON.stringify(bone)}`,
        detail: `the scene producer keys ${keys}; the character producer's ${constraint} writes this bone`,
      });
    }
  }
  return audit;
}

/** Check after Core's gate so its existing property and input refusals take precedence. */
export interface SceneChannelAudit {
  problems: Problem[];
}

function boneProperties(clip: SceneAnimations[string] | undefined, groups: MotionSpec['groups']): Map<string, Set<string>> {
  const bones = new Map<string, Set<string>>();
  for (const track of clip?.tracks ?? []) {
    if (trackFamily(track) !== 'bone') continue;
    for (const bone of trackTargets(track, groups)) {
      const properties = bones.get(bone) ?? new Set<string>();
      properties.add(track.property);
      bones.set(bone, properties);
    }
  }
  return bones;
}

function sharedBoneAxes(name: string, clip: SceneAnimations[string], existing: SceneAnimations[string] | undefined,
  groups: MotionSpec['groups']): Problem[] {
  const problems: Problem[] = [];
  const character = boneProperties(existing, groups);
  for (const [bone, properties] of boneProperties(clip, groups)) {
    const object = `scene.animations.${name} bone ${JSON.stringify(bone)}`;
    for (const scene of properties) {
      if (!isSceneBoneProperty(scene)) {
        problems.push({ code: 'SCENE_BONE_PROPERTY_UNKNOWN', object,
          detail: `the scene producer keys ${JSON.stringify(scene)}; the Spine 4.x axes table covers ${Object.keys(SCENE_BONE_AXES).join(', ')}` });
        continue;
      }
      for (const other of character.get(bone) ?? []) {
        if (scene === other || !isSceneBoneProperty(other)) continue;
        const axes = SCENE_BONE_AXES[scene].filter(axis => SCENE_BONE_AXES[other].includes(axis));
        if (axes.length > 0) problems.push({
          code: 'SCENE_CHANNEL_SHARED', object,
          detail: `the scene producer's ${JSON.stringify(scene)} and the character producer's ${JSON.stringify(other)} both key ${axes.join(', ')}`,
        });
      }
    }
  }
  return problems;
}

function characterConstraintWriters(rig: RigSpec, groups: MotionSpec['groups'], animations: SceneAnimations): Map<string, string[]> {
  const writers = new Map<string, string[]>();
  const register = (family: string, name: unknown, bones: readonly unknown[]): void => {
    for (const bone of bones) {
      if (typeof bone !== 'string') continue;
      const constraints = writers.get(bone) ?? [];
      constraints.push(`${family} constraint ${JSON.stringify(name)}`);
      writers.set(bone, constraints);
    }
  };
  for (const constraint of rig.constraints ?? []) {
    switch (constraint.type) {
      case 'ik': case 'transform': case 'path':
        if (Array.isArray(constraint.bones)) register(constraint.type, constraint.name, constraint.bones);
        break;
      case 'physics':
        register('physics', constraint.name, [constraint.bone]);
        break;
      case 'slider': {
        // The dial is an input. The slider writes the bones keyed by its referenced animation.
        const name = constraint.animation;
        if (typeof name === 'string' && Object.hasOwn(animations, name)) {
          register('slider', constraint.name, [...boneProperties(animations[name], groups).keys()]);
        }
        break;
      }
    }
  }
  return writers;
}

/** Add character context to Core's existing unknown-bone sentence, without changing its code. */
export function sceneBoneContext(line: string, ids: readonly string[]): string {
  const bone = /keys unknown bone "([^"]+)"/.exec(line)?.[1];
  const id = bone === undefined ? undefined : ids.find(id => bone.startsWith(`${id}:`));
  return id === undefined ? line : `${line}; character "${id}" declares no bone "${bone}"`;
}

/** Time and fired events are not pose state. Geometry includes alpha, deforms and invisible bones. */
export function scenePoseState(pose: RawPose): string {
  return JSON.stringify({ bones: pose.bones, slots: pose.slots, drawOrder: pose.drawOrder, drawn: pose.drawn, clips: pose.clips, clipped: pose.clipped });
}

interface PoseDifference {
  path: Array<string | number>;
  start: unknown;
  end: unknown;
}

/** Walk the same JSON values the closure gate compares, in producer field/array order.
 * No rounding or epsilon: the existing numeric tolerance is exactly zero.
 */
function firstPoseDifference(start: unknown, end: unknown, path: Array<string | number> = []): PoseDifference | null {
  if (JSON.stringify(start) === JSON.stringify(end)) return null;
  if (Array.isArray(start) && Array.isArray(end)) {
    for (let i = 0; i < Math.max(start.length, end.length); i++) {
      const difference = firstPoseDifference(start[i], end[i], [...path, i]);
      if (difference !== null) return difference;
    }
  } else if (start !== null && end !== null && typeof start === 'object' && typeof end === 'object') {
    const a = start as Record<string, unknown>, b = end as Record<string, unknown>;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const difference = firstPoseDifference(a[key], b[key], [...path, key]);
      if (difference !== null) return difference;
    }
  }
  return { path, start, end };
}

/** Name geometry-only differences too, including invisible slots and clipping. */
function poseDifferenceDetail(start: RawPose, end: RawPose): string {
  const difference = firstPoseDifference(JSON.parse(scenePoseState(start)), JSON.parse(scenePoseState(end)));
  if (difference === null) return 'endpoint sample clocks differ';
  const [family, index, ...fields] = difference.path;
  const i = typeof index === 'number' ? index : -1;
  let object = 'pose', channel = difference.path.map(String).join('.');
  if (family === 'bones') {
    object = `bone ${JSON.stringify(start.bones[i]?.name ?? end.bones[i]?.name)}`;
    channel = fields.map(String).join('.') || 'presence';
  } else if (family === 'slots') {
    object = `slot ${JSON.stringify(start.slots[i]?.[0] ?? end.slots[i]?.[0])}`;
    const [field, ...rest] = fields;
    const channels = ['name', 'attachment', 'r', 'g', 'b', 'a', 'dark', 'path', 'blend'];
    channel = [typeof field === 'number' ? channels[field] : 'presence', ...rest].join('.');
  } else if (family === 'drawOrder') {
    object = `slot ${JSON.stringify(start.drawOrder[i] ?? end.drawOrder[i])}`;
    channel = `drawOrder[${i}]`;
  } else if (family === 'drawn' || family === 'clips' || family === 'clipped') {
    const a = start[family][i], b = end[family][i];
    const slot = (row: typeof a) => row === undefined ? undefined : Array.isArray(row) ? row[0] : row.slot;
    object = `slot ${JSON.stringify(slot(a) ?? slot(b))}`;
    channel = `${family}.${fields.map(String).join('.') || 'presence'}`;
  }
  const value = (v: unknown) => v === undefined ? 'absent' : JSON.stringify(v);
  return `${object} channel ${channel}: start ${value(difference.start)} at t=0; end ${value(difference.end)} at t=${end.trackTime}; tolerance 0 (exact equality)`;
}

/** A throwaway keyed-pose view; simulation is retained in the emitted document. */
export function sceneKeyedModel(modelText: string) {
  const raw = JSON.parse(modelText) as Record<string, unknown>;
  // Remove simulation only from the read view, retaining all non-physics constraints and timelines.
  const constraints = raw.constraints as Array<{ kind: string; name: string }>;
  const physics = constraints.filter(c => c.kind === 'physics').map(c => c.name);
  raw.constraints = constraints.filter(c => c.kind !== 'physics');
  for (const skin of raw.skins as Array<{ constraints?: Record<string, unknown> }>) if (skin.constraints !== undefined) skin.constraints = { ...skin.constraints, physics: [] };
  for (const animation of Object.values(raw.animations as Record<string, { constraints: Record<string, unknown> }>)) animation.constraints = { ...animation.constraints, physics: [] };
  const doc = readModel(JSON.stringify(raw), 'composed scene model');
  return { doc, physics };
}

/** Check at the runtime's stored end, which need not equal the declared double.
 * Keep that clock on the observation view even if a removed physics key set it.
 */
function storedIdleLoopDifference(modelText: string): { difference: string | null; duration: number } {
  const full = readModel(modelText, 'gated idle model');
  const idle = full.animations.find(a => a.name === 'idle');
  const { doc } = sceneKeyedModel(modelText);
  const keyed = doc.animations.find(a => a.name === 'idle');
  if (idle === undefined || keyed === undefined) return { difference: 'gated model has no idle', duration: 0 };
  const { duration, declared } = idle.timelines;
  const clock = `declared duration ${declared} s, stored end ${duration} s`;
  if (!(duration > 0)) return { difference: `idle has no positive playback period (${clock})`, duration };
  keyed.timelines.duration = duration;
  const [start, end] = poseRawAnimation(doc, 'idle', [duration]);
  if (start?.animationTime !== 0 || end?.trackTime !== duration || end.animationTime !== duration) {
    return { difference: `non-wrapping sample phases are ${start?.animationTime} s and ${end?.animationTime} s (${clock})`, duration };
  }
  return { difference: scenePoseState(start) === scenePoseState(end) ? null : `${poseDifferenceDetail(start, end)} (${clock})`, duration };
}

export function sceneRepeatSourceLoopProblems(modelText: string, object: string): Problem[] {
  let difference: string | null;
  try {
    const result = storedIdleLoopDifference(modelText);
    difference = result.difference;
    if (difference === null) return sourceCurveSeamProblems(modelText, result.duration, object);
  }
  catch (err) {
    if (!(err instanceof CoreInputError)) throw err;
    difference = err.message;
  }
  return [{
    code: 'SCENE_REPEAT_SOURCE_LOOP_CLOSES', object,
    detail: `${difference}; repeating requires a closed source idle`,
  }];
}

/** Measure the actual gated poses at both endpoints, without wrapping duration to zero.
 * Physics is omitted from this posed-value check, and physics-on frames are not measured here;
 * the gated/emitted motion and physics constraints are never edited.
 */
export function sceneClipLoopProblems(modelText: string, clips: SceneAnimations, repeatedIdle = false): Problem[] {
  try {
    const { doc, physics } = sceneKeyedModel(modelText);
    const problems: Problem[] = [];
    for (const [name, clip] of Object.entries(clips)) {
      const poses = poseRawAnimation(doc, name, [clip.duration]);
      if (poses.length !== 2 || poses[0].animationTime !== 0 || poses[1].trackTime !== clip.duration || scenePoseState(poses[0]) !== scenePoseState(poses[1])) {
        const difference = poses.length !== 2
          ? `pose sample count ${poses.length}; required 2 at t=0 and t=${clip.duration}`
          : poses[0].animationTime !== 0 || poses[1].trackTime !== clip.duration
            ? `pose sample clocks start ${poses[0].animationTime}, end ${poses[1].trackTime}; required 0 and ${clip.duration}; tolerance 0 (exact equality)`
            : poseDifferenceDetail(poses[0], poses[1]);
        problems.push({ code: 'SCENE_ANIMATION_LOOP_CLOSES', object: `scene.animations.${name}`, detail: `${difference}; identical posed endpoint values with physics omitted are required (physics omitted: ${physics.join(', ') || 'none'}; physics-on frames not measured)` });
      } else if (name === 'idle' && repeatedIdle) {
        const { difference } = storedIdleLoopDifference(modelText);
        if (difference !== null) problems.push({ code: 'SCENE_ANIMATION_LOOP_CLOSES', object: 'scene.animations.idle', detail: `${difference}; identical posed endpoint values with physics omitted are required (physics omitted: ${physics.join(', ') || 'none'}; physics-on frames not measured)` });
      }
    }
    return problems;
  } catch (err) {
    if (!(err instanceof CoreInputError)) throw err;
    return [{ code: 'SCENE_ANIMATION_POSE_READABLE', object: 'scene.animations', detail: err.message }];
  }
}
