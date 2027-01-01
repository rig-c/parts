import type { SkeletonName } from './skeleton.ts';

export interface Lora {
  name: string;
  strength: number;
  strength_clip?: number;
}

export interface Sampler {
  steps: number;
  cfg: number;
  sampler: string;
  scheduler: string;
}

export interface Control {
  /**
   * A built-in skeleton's name, or the path of a pose file relative to the
   * config's directory (issue #198; {@link readControlPose} reads it). A
   * string that is not a built-in name is a path.
   */
  skeleton: SkeletonName | string;
  strength: number;
  end_percent: number;
  model?: string;
}

export interface Generation {
  checkpoint: string;
  loras: Lora[];
  trigger: string;
  identity: string;
  sampler: Sampler;
  costume: string;
  negative_extra: string;
  pose?: string;
  style: string;
  negative_pose: string;
  latent: [number, number];
  seed: number;
  control?: Control;
}

export type ArmSplitTag = 'handwear-r' | 'handwear-l';
export const ARM_SPLIT_TAGS: readonly ArmSplitTag[] = ['handwear-r', 'handwear-l'];

/**
 * Issue #439: an optional declaration on `config.seethrough` that separates
 * overlapping arms in the full run into `handwear-r` (smaller image x, the
 * character's right as they face the viewer) and `handwear-l` (larger image x,
 * the character's left) in the draw order `order` states, back to front.
 * Exactly one of `x` (an integer column on the full run's canvas) or `line`
 * (a polyline of at least two `[x, y]` integer points on the full run's
 * canvas) is given.
 */
export interface ArmSplit {
  x?: number;
  line?: Array<[number, number]>;
  order: ['handwear-r', 'handwear-l'] | ['handwear-l', 'handwear-r'];
}

export interface SeeThrough {
  /** Square crop `[x0, y0, x1, y1]` in source pixels for the second, head-only run. */
  head_box?: [number, number, number, number];
  /** Issue #439: arm separation when both arms overlap in the full run. */
  arm_split?: ArmSplit;
  resolution: number;
  steps?: number;
  seed?: number;
  offload?: boolean;
}
