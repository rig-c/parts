import { isPlainObject, type Json } from './config-check.ts';
import { isSkeletonName, type PosePoints, scaledPoints } from './skeleton.ts';

/**
 * Issue #490: the control skeleton `config.generation.control.skeleton` names,
 * with its points on the `generation.latent` canvas (`[w, h]`, x right, y down).
 */
export interface ControlSkeleton {
  latent: readonly [number, number];
  points: PosePoints;
}

const controlSkeletons = new WeakMap<object, ControlSkeleton>();

function resolveControlSkeleton(gen: Json, pose: ControlPose | null): ControlSkeleton | undefined {
  if (!isPlainObject(gen) || !isPlainObject(gen.control)) return undefined;
  const l = gen.latent;
  if (!(Array.isArray(l) && l.length === 2 && typeof l[0] === 'number' && typeof l[1] === 'number' && l[0] > 0 && l[1] > 0)) return undefined;
  const latent: readonly [number, number] = [l[0], l[1]];
  if (pose !== null) return { latent, points: pose.points };
  const skel = gen.control.skeleton;
  if (isSkeletonName(skel)) return { latent, points: scaledPoints(skel, latent[0], latent[1]) };
  return undefined;
}

/**
 * Return the {@link ControlSkeleton} resolved for a loaded or parsed config
 * (`loadEarlyConfig`, `loadConfig`, `parseEarlyConfig`, `parseConfig`), or
 * computed from an inline `generation.control.skeleton` built-in when present.
 */
export function controlSkeletonOf(cfg: object): ControlSkeleton | undefined {
  const cached = controlSkeletons.get(cfg);
  if (cached !== undefined) return cached;
  const gen = (cfg as { generation?: unknown }).generation;
  return resolveControlSkeleton(gen, null);
}

/** Clone a config and its already resolved control pose, without reading a relative file again. */
export function cloneConfig<T extends object>(cfg: T): T {
  const clone = structuredClone(cfg);
  const skeleton = controlSkeletonOf(cfg);
  if (skeleton !== undefined) controlSkeletons.set(clone, structuredClone(skeleton));
  return clone;
}

/**
 * A pose file `generation.control.skeleton` names, as read (issue #198): its
 * 18 body-18 keypoints, in the pixels of the `generation.latent` canvas the
 * file states, drawn as given.
 */
export interface ControlPose {
  /** The file, resolved against the config's directory. */
  file: string;
  points: PosePoints;
}

/** Keep file-backed poses with the config that was validated against their canvas. */
export function rememberControlSkeleton(config: object, generation: Json, pose: ControlPose | null): void {
  const skeleton = resolveControlSkeleton(generation, pose);
  if (skeleton !== undefined) controlSkeletons.set(config, skeleton);
}
