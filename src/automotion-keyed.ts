import { PartsError } from './errors.ts';
import type { MotionSpec } from './motion.ts';
import type { RigBone } from './rig.ts';

function motionInputProblem(object: string, detail: string): never {
  throw new PartsError([{ code: 'AUTO_MESH_MOTION_INPUT', object, detail }]);
}

function movingTargets(motion: MotionSpec): Map<string, string> {
  const tracks = motion.animations?.idle?.tracks;
  const trackList = 'motion.animations.idle.tracks';
  if (!Array.isArray(tracks)) motionInputProblem(trackList, 'is missing or is not an array; an idle track list is required');
  const out = new Map<string, string>();
  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i];
    const at = `${trackList}[${i}]`;
    if (!Object.hasOwn(tracks, i) || track == null || !Array.isArray(track.keys)) {
      motionInputProblem(at, 'requires a track declared at this index with an array of keys');
    }
    let first: readonly number[] | undefined;
    let moves = false;
    for (let j = 0; j < track.keys.length; j++) {
      const key = track.keys[j];
      const keyAt = `${at}.keys[${j}]`;
      if (!Object.hasOwn(track.keys, j) || key == null || !Array.isArray(key.v)) {
        motionInputProblem(keyAt, 'requires a key declared at this index with an array of values');
      }
      for (let k = 0; k < key.v.length; k++) {
        if (!Object.hasOwn(key.v, k) || !Number.isFinite(key.v[k])) {
          motionInputProblem(`${keyAt}.v[${k}]`, `is ${key.v[k]}; a finite key value declared at this index is required`);
        }
      }
      if (first === undefined) first = key.v;
      else if (key.v.length !== first.length || first.some((v, k) => key.v[k] !== v)) moves = true;
    }
    if (!moves) continue;
    if (track.bone !== undefined) out.set(track.bone, `${at}.bone`);
    if (track.group === undefined) continue;
    const group = motion.groups != null && Object.hasOwn(motion.groups, track.group) ? motion.groups[track.group] : undefined;
    if (!Array.isArray(group)) motionInputProblem(`${at}.group`, `names "${track.group}"; a group declared in motion.groups with an array of bone names is required`);
    for (let j = 0; j < group.length; j++) {
      const bone = group[j];
      const member = `motion.groups[${JSON.stringify(track.group)}][${j}]`;
      if (!Object.hasOwn(group, j) || typeof bone !== 'string') motionInputProblem(member, `is ${bone}; a bone name declared at this index is required`);
      out.set(bone, member);
    }
  }
  return out;
}

/** The bones the idle keys with changing values: each track's bone, and every member of a group a track keys. */
export function movingKeyedBones(motion: MotionSpec): string[] {
  return [...movingTargets(motion).keys()].sort();
}

/**
 * Whether the idle can deform a part bound to `bound` (module header,
 * *Stimulus*): the keyed bones that do, or none. A keyed bone deforms the part
 * when it is, or is an ancestor of, at least one bound bone and not all of
 * them: then those bones move by its key and the others do not. A key that
 * reaches every bound bone (their shared ancestor, the one bone of a
 * single-bone part, or a bound bone every other one hangs from) moves them all
 * by one affine map, which carries both meshes' samples alike. `declared` is
 * the links a declared stimulus turns (issue #196), read by the same rule as
 * a moving key; `keyed` is returned as the idle's own.
 */
export function motionStimulus(bones: readonly RigBone[], motion: MotionSpec, bound: readonly string[], declared: readonly string[] = []): { by: string[]; keyed: string[] } {
  const tree = new Map<string, { parent: string | null; index: number }>();
  for (let i = 0; i < bones.length; i++) {
    const bone = bones[i];
    if (!Object.hasOwn(bones, i) || bone == null) motionInputProblem(`bones[${i}]`, 'is missing; a rig bone is required');
    if (tree.has(bone.name)) motionInputProblem(`bones[${i}].name`, `repeats bone "${bone.name}"; distinct bone names are required`);
    tree.set(bone.name, { parent: bone.parent ?? null, index: i });
  }
  const resolve = (bone: string, at: string) => {
    const node = tree.get(bone);
    if (node === undefined) motionInputProblem(at, `names "${bone}"; a bone declared in the rig is required`);
    return node;
  };
  for (const { parent, index } of tree.values()) {
    if (parent !== null) resolve(parent, `bones[${index}].parent`);
  }
  const targets = movingTargets(motion);
  for (const [bone, at] of targets) resolve(bone, at);
  const movers = new Set(targets.keys());
  for (let i = 0; i < declared.length; i++) {
    resolve(declared[i], `stimulus.links[${i}]`);
    movers.add(declared[i]);
  }
  const reached = new Map<string, number>();
  for (let i = 0; i < bound.length; i++) {
    let at = `boundBones[${i}]`;
    const path = new Set<string>();
    for (let name: string | null = bound[i]; name !== null;) {
      const bone = resolve(name, at);
      if (path.has(name)) motionInputProblem(at, `reaches "${name}" again; bound bone ancestry must be acyclic`);
      path.add(name);
      if (movers.has(name)) reached.set(name, (reached.get(name) ?? 0) + 1);
      name = bone.parent;
      at = `bones[${bone.index}].parent`;
    }
  }
  const by = [...reached].filter(([, count]) => count < bound.length).map(([name]) => name).sort();
  const keyed = [...targets.keys()].sort();
  return { by, keyed };
}
