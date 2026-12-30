import type { MotionSpec } from './motion.ts';
import type { RigOutput } from './rig-model.ts';

// The builder registers a closure per motion. Replay looks up that same identity.
export const RIG_MOTION_REBIND = new WeakMap<MotionSpec, (output: RigOutput) => void>();

/** Rebind the generated turn and the animation merge hook to a settled replay's rig. */
export function rebindRigMotion(output: RigOutput): void {
  RIG_MOTION_REBIND.get(output.motion)?.(output);
}
