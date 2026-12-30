import { edgeLength } from './length.ts';
import { IDLE_FPS } from './motion.ts';
import type { ProposedSingleTrack } from './propose-output.ts';
import { pyFixed, pyIntList } from './pyfmt.ts';
import { pyRound as roundTo } from './round.ts';

/**
 * The drafted idle's length, in frames at {@link IDLE_FPS} (issue #252): 40
 * frames, 40/12 s. The reference drafted a 4 s idle; HQ calibrated the breath
 * over 40 frames at 12 fps, and a duration of a whole number of frames is what
 * `check`'s loop compares frame 0 with (issue #244).
 */
export const IDLE_FRAMES = 40;
/** {@link IDLE_FRAMES} in seconds: 3.3333333333333335 as a double, the time rigc's last frame is read at within `TIME_SLACK`. */
export const IDLE_SECONDS = IDLE_FRAMES / IDLE_FPS;
/**
 * The idle the reference drafted, in seconds. Every drafted track's period is
 * written against it (4 s: one cycle per idle; 2 s: two) and scaled by
 * `IDLE_SECONDS / REFERENCE_IDLE_SECONDS` when the proposal is returned, so
 * each keeps its number of cycles per idle — the loader refuses a period that
 * does not divide the idle (`CONFIG_PERIOD_DIVIDES_DURATION`). The scale is
 * 10/12 = 0.8333333333333334, and 4 and 2 times it are 40/12 and 20/12 to the
 * last bit, since only a power of two multiplies it.
 */
export const REFERENCE_IDLE_SECONDS = 4;
/**
 * The breath's travel, peak to peak, as a fraction of the torso (issue #252):
 * HQ's calibration, about 2.5 %. Issue #252 took the torso as the `topwear`
 * part's height; on the trailer's seated character that is 267 px, and the
 * reference's fixed 2.6 px peak to peak (amplitude 1.3, the base 1.3 so the
 * chest rises from its setup pose and returns) was 0.97 % of it, read by its
 * owner as a still paper doll; the production scene rig that replaced it
 * breathes 6.4 px, 2.4 %. Issue #270 measures the torso as the trunk the rig
 * has instead — the neck bone to the hip bone, {@link breathTrack} — because a
 * garment's box is not the body: `scarf`'s sweater runs to the thighs (690 px)
 * and breathed 2.9 times as deep as `demo`.
 */
export const BREATH_FRACTION = 0.025;
/** The breath's amplitude the reference drafted on every figure, kept only where the trunk has no length to scale by. */
export const REFERENCE_BREATH_AMP = 1.3;

/**
 * The drafted breath (issues #252, #270): `chest` `translatey`, its travel peak
 * to peak {@link BREATH_FRACTION} of the torso's length — the distance from the
 * `neck` bone's origin to the `hip` bone's, as the proposal writes them (so the
 * figure can be recomputed from proposal.json): the run the chest is placed
 * half way along and the trunk segments are laid along (issue #243), whichever
 * rule placed the two ends (joints, the face and bottomwear, the waist, or the
 * figure's proportion — the hip's own note names it). Amplitude half of it to
 * two decimals, and the base the amplitude. When neck and hip are one point the
 * trunk has no length to take a fraction of, and inventing one is not done: the
 * track keeps the reference's amplitude, {@link REFERENCE_BREATH_AMP}, and the
 * note says so.
 */
export function breathTrack(neck: readonly [number, number], hip: readonly [number, number]): { track: ProposedSingleTrack; note: string } {
  const length = edgeLength(hip[0] - neck[0], hip[1] - neck[1]);
  const run = `neck ${pyIntList(neck)} -> hip ${pyIntList(hip)}`;
  if (length === 0) {
    const a = REFERENCE_BREATH_AMP;
    return {
      track: { bone: 'chest', prop: 'translatey', amp: a, period: REFERENCE_IDLE_SECONDS, phase: 0.0, base: a },
      note: `breath: ${run} are one point, so the trunk has no length to take a fraction of: chest translatey keeps the reference's amplitude ${a} (${pyFixed(2 * a, 2)} px peak to peak), not ${pyFixed(BREATH_FRACTION * 100, 1)} % of a torso — scale it to the figure`,
    };
  }
  const amp = roundTo((BREATH_FRACTION * length) / 2, 2);
  return {
    track: { bone: 'chest', prop: 'translatey', amp, period: REFERENCE_IDLE_SECONDS, phase: 0.0, base: amp },
    note: `breath: chest translatey ${pyFixed(2 * amp, 2)} px peak to peak (amp ${pyFixed(amp, 2)}, base ${pyFixed(amp, 2)}) = ${pyFixed(BREATH_FRACTION * 100, 1)} % of the torso's length, ${pyFixed(length, 1)} px (${run}), once per ${IDLE_FRAMES}-frame idle at ${IDLE_FPS} fps`,
  };
}
