import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildGateLines, packedBuildArgs, packedBuildLabel, rigcFailed, type PackMode, type RigcRunner } from './check-gate.ts';
import { IDLE_MAX_PX, LOOP_SEAM_BAR_UNMET, readLoopSeam, type CheckInputs, type FrameSet, type LoopSeamRequest, type LoopSeamReport, type withoutPhysics } from './check-inputs.ts';
import { readFrameSet } from './check-motion-frames.ts';
import { PartsError, refuseIfAny } from './errors.ts';
import { IDLE_FPS, TIME_SLACK } from './motion.ts';

/** Build without physics on first use, sharing the candidate between the loop and fold readings. */
export function lazyKeyedBuild(
  inp: Pick<CheckInputs, 'rig' | 'rigDir'>,
  stripped: ReturnType<typeof withoutPhysics>,
  buildDir: string,
  loopDir: string,
  mode: PackMode,
  rigc: RigcRunner,
): (what: string) => string {
  let keyed: string | null = null;
  return (what: string): string => {
    if (stripped === null) return buildDir;
    if (keyed !== null) return keyed;
    mkdirSync(loopDir, { recursive: true });
    const images = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : inp.rig.images;
    writeFileSync(join(loopDir, 'rig.json'), JSON.stringify({ ...stripped.rig, images }));
    writeFileSync(join(loopDir, 'motion.json'), JSON.stringify(stripped.motion));
    const lb = rigc(['build', '--rig', join(loopDir, 'rig.json'), '--motion', join(loopDir, 'motion.json'), '--out', join(loopDir, 'build'), ...packedBuildArgs(mode)]);
    if (lb.status !== 0) refuseIfAny(rigcFailed(`${packedBuildLabel(mode)} (${what})`, lb, buildGateLines(lb.out)));
    keyed = join(loopDir, 'build');
    return keyed;
  };
}

export function renderPackedIdle(
  measured: RigcRunner,
  buildDir: string,
  idleDir: string,
  duration: number,
  loopSeam: LoopSeamRequest | undefined,
): { idle: FrameSet; evidence: LoopSeamReport | null } {
  const seamArgs = loopSeam === undefined ? [] :
    ['--loop-seam-bar', `${loopSeam.channelDelta},${loopSeam.pixelsAbove}`, '--loop-seam-cap', String(loopSeam.cap)];
  const render = measured(['render', '--candidate', buildDir, '--animation', 'idle', '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--geometry', '--out', idleDir, ...seamArgs]);
  if (render.status !== 0) {
    if (loopSeam !== undefined) {
      const unmet = render.out.split(/\r?\n/).map(line => line.replace(/^rigc: /, '')).find(line => line.startsWith(`${LOOP_SEAM_BAR_UNMET}:`));
      if (unmet !== undefined) throw new PartsError([{ code: LOOP_SEAM_BAR_UNMET, object: 'idle', detail: `  loop: FAIL — ${unmet}` }]);
    }
    refuseIfAny(rigcFailed('render --animation idle --geometry', render, render.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
  }
  const checked = loopSeam === undefined ? null : readLoopSeam(idleDir, duration, loopSeam);
  const idle = checked?.frames ?? readFrameSet(idleDir);
  const last = idle.frames[idle.frames.length - 1];
  // Issue #244: the last frame's time and the duration are compared within TIME_SLACK, not with `!==` — a whole
  // number of frames (40/12 s) is not exact in binary, and rigc writes its last frame at 40 * (1/12), one ulp off.
  if (last === undefined || idle.stride !== 1 || idle.written !== idle.sampled || Math.abs(idle.duration - duration) > TIME_SLACK || last.index !== idle.sampled - 1) {
    const end = last === undefined ? 'no last frame' : `the last at t = ${idle.duration}s`;
    refuseIfAny([
      {
        code: 'CHECK_LOOP_LAST_FRAME_AT_DURATION',
        object: `idle frame ${last?.name ?? '(none)'}`,
        detail: `rigc sampled ${idle.sampled} frame(s), wrote ${idle.written} at stride ${idle.stride}, ${end}; the loop compares frame 0 with the frame at the idle's duration, ${duration}s, so a duration that is a whole number of 1/${IDLE_FPS} s ticks (within ${TIME_SLACK} s) and every frame written are required`,
      },
    ]);
  }
  return { idle, evidence: checked?.report ?? null };
}

export function renderKeyedLoop(
  rigc: RigcRunner,
  keyedBuild: (what: string) => string,
  loopDir: string,
  idle: FrameSet,
): FrameSet {
  const last = idle.frames[idle.frames.length - 1];
  const what = 'the idle with its physics constraint(s) left out';
  const selected = last.index === 0 ? [0] : [0, last.index];
  const framesAt = selected.join(',');
  const lr = rigc(['render', '--candidate', keyedBuild(what), '--animation', 'idle', '--fps', String(IDLE_FPS), '--max', String(IDLE_MAX_PX), '--frames-at', framesAt, '--out', join(loopDir, 'frames')]);
  if (lr.status !== 0) refuseIfAny(rigcFailed(`render --animation idle --frames-at ${framesAt} (${what})`, lr, lr.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
  const kept = readFrameSet(join(loopDir, 'frames'));
  const keptFirst = kept.frames[0];
  const keptLast = kept.frames[kept.frames.length - 1];
  if (kept.stride !== 1 || kept.sampled !== idle.sampled || kept.written !== selected.length || keptFirst?.index !== 0 || keptLast?.index !== last.index) {
    refuseIfAny([
      {
        code: 'CHECK_LOOP_LAST_FRAME_AT_DURATION',
        object: `idle frame ${keptLast?.name ?? last.name} (${what})`,
        detail: `rigc sampled ${kept.sampled} frame(s), wrote ${kept.written} at stride ${kept.stride}; the idle as written ends at ${last.name}, and the loop compares frame 0 with that frame`,
      },
    ]);
  }
  return kept;
}
