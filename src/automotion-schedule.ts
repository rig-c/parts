import type { MotionSchedule } from '@rig-c/core/mesh';
import { IDLE_FPS } from './motion.ts';
import type { StimulusPose } from './automotion-case.ts';
import { stimulusAnimationNames } from './automotion-stimulus.ts';

/** The animation the motion gate walks: the idle, the one animation the rig stage writes and `check` renders. */
export const MOTION_ANIMATION = 'idle';
/**
 * The schedule of the motion gate: the idle as `check` renders it (module
 * header). `warmupSteps` is the literal 0 — no other value is ever sent.
 */
export function idleSchedule(): MotionSchedule {
  return {
    frames: [{ animation: MOTION_ANIMATION, fps: IDLE_FPS }],
    phases: ['grid', 'irr'],
    physics: { mode: 'step', dt: 1 / IDLE_FPS, warmupSteps: 0 },
    selection: [],
  };
}
/** The frame id rig-c gives an explicit time 0 of `animation` (`<animation>@explicit@0`, `planSchedule` in rig-c/meshcompare). */
export function explicitFrameId(animation: string): string {
  return `${animation}@explicit@0`;
}

/**
 * `schedule` with the declared bends walked after it: each stimulus animation
 * at time 0. Where the schedule declares a selection (the acceptance loop's),
 * their frames join it — they are read to choose; otherwise every frame stays
 * held out. With no stimulus, the schedule as given.
 */
export function withStimulus(schedule: MotionSchedule, stimulus: readonly StimulusPose[] | null): MotionSchedule {
  if (stimulus === null) return schedule;
  const names = stimulus.flatMap((s) => stimulusAnimationNames(s));
  return {
    ...schedule,
    frames: [...schedule.frames, ...names.map((animation) => ({ animation, times: [0] }))],
    selection: schedule.selection.length === 0 ? schedule.selection : [...schedule.selection, ...names.map(explicitFrameId)],
  };
}
