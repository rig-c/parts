import type { PartRecord } from './parts.ts';
import type { blinkTracks } from './instruments.ts';
import { BLINK_HOLE_BAR, BLINK_PATCH_LEVEL, quoteParts } from './check-idle.ts';
import type { CheckInputs, FrameSet } from './check-inputs.ts';
import { sameViewport, skip } from './check-motion.ts';
import type { JudgementLine } from './check.ts';
import type { Problem } from './errors.ts';
import { framesInside } from './motion.ts';

type Dependencies = Pick<typeof import('./instruments.ts'), 'blinkFigures' | 'boxLabel' | 'frameBox'>;

/** Compare the closed eye with setup inside its projected box. */
export function bindBlink({ blinkFigures, boxLabel, frameBox }: Dependencies) {
  /** (2) The setup pose with the blink tracks held at their closed value, against the setup pose, inside the eye box. */
  function blinkLine(
    inp: CheckInputs,
    eyes: readonly PartRecord[],
    shut: ReturnType<typeof blinkTracks>,
    open: FrameSet,
    closed: FrameSet,
    idle: FrameSet,
    H: number,
    problems: Problem[],
  ): JudgementLine {
    if (!sameViewport(open.viewport, closed.viewport)) return skip(`the closed-eye render's grid ${JSON.stringify(closed.viewport)} is not the setup still's ${JSON.stringify(open.viewport)}, so the two cannot be compared pixel for pixel`);
    const box = frameBox(eyes, H, inp.stage, open.viewport);
    if (box === null) return skip('the eye box falls outside the setup-pose frame');
    const b = blinkFigures(open.frames[0].image, closed.frames[0].image, open.background, box, BLINK_PATCH_LEVEL);
    // Separate closed runs on each eye target before intersecting targets.
    // An open interval between authored blinks must never count as closed.
    const byTarget = new Map<string, typeof shut>();
    for (const track of shut) {
      const key = JSON.stringify(track.target);
      const list = byTarget.get(key) ?? [];
      list.push(track);
      byTarget.set(key, list);
    }
    const targets = [...byTarget.values()];
    let windows = (targets[0] ?? []).map(t => ({ from: t.window[0], to: t.window[1] }));
    for (const target of targets.slice(1)) {
      windows = windows.flatMap(w => target.map(t => ({ from: Math.max(w.from, t.window[0]), to: Math.min(w.to, t.window[1]) })).filter(w => w.from <= w.to));
    }
    windows.sort((a, b) => a.from - b.from || a.to - b.to);
    const perBlink = windows.map(w => framesInside(w.from, w.to, idle.fps, idle.sampled));
    const frames = [...new Set(perBlink.flat())].sort((a, b) => a - b);
    if (b.holePx > BLINK_HOLE_BAR) {
      // A missing common interval must not suppress a measured hole refusal.
      (targets[0] ?? [null]).forEach((_, i) => problems.push({
        code: 'CHECK_BLINK_NO_HOLE',
        object: `the eye box ${boxLabel(box)} (${quoteParts(eyes)}) with the eyes shut${(targets[0]?.length ?? 0) > 1 ? ` at ${i === 0 ? 'blink.t' : `blink.more[${i - 1}]`}` : ''}`,
        detail: `${b.holePx} px show the background where the open eye had art; ${BLINK_HOLE_BAR} is required — the layer under the eye has no art there (See-through left it empty), so a closed eye opens a hole`,
      }));
    }
    return {
      status: b.holePx > BLINK_HOLE_BAR ? 'FAIL' : 'PASS',
      eye_parts: eyes.map((p) => p.name),
      closed: shut.map((s) => `${'bone' in s.target ? `bone ${s.target.bone}` : `group ${s.target.group}`} scaley ${s.closed} from ${s.window[0]}s to ${s.window[1]}s`),
      idle_frames_closed: frames,
      ...(windows.length > 1 ? { idle_frames_closed_per_blink: perBlink } : {}),
      box_px: b.px,
      hole_px: b.holePx,
      hole_bar: BLINK_HOLE_BAR,
      patch_max: b.patchMax,
      patch_px_over_40: b.patchOver,
    };
  }

  return { blinkLine };
}
