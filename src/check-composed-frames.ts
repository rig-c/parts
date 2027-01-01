import { join } from 'node:path';
import { isRecord, readFrameSet, readJson, sidecarProblem } from './check-motion-frames.ts';
import { unsafeSegmentReason } from './outputpaths.ts';
import type { FrameSet } from './check-inputs.ts';

/** Resolve each animation by its declared renderer set, before reading its frames. */
export function composedFrameDirectory(root: string): (animation: string) => string {
  const path = join(root, 'frames.json');
  const problems: Parameters<typeof readJson>[1] = [];
  const raw = readJson(path, problems);
  if (raw === null) return sidecarProblem(path, problems.map(p => p.detail).join('; '));
  if (!Object.hasOwn(raw, 'sets') || !Array.isArray(raw.sets)) return sidecarProblem(path, 'requires a frames.json sets array');
  const sets: readonly unknown[] = raw.sets;
  const names = new Map<string, string>();
  const dirs = new Map<string, string>();
  for (const [i, set] of sets.entries()) {
    if (!Object.hasOwn(sets, i) || !isRecord(set) || !Object.hasOwn(set, 'animation') ||
      (set.animation !== null && typeof set.animation !== 'string')) {
      return sidecarProblem(path, `sets[${i}] requires an animation name or null`);
    }
    const dir = Object.hasOwn(set, 'dir') ? set.dir : undefined;
    const reason = unsafeSegmentReason(dir);
    if (typeof dir !== 'string' || reason !== null) {
      return sidecarProblem(path, `sets[${i}] dir ${JSON.stringify(dir)} ${reason}; one safe path segment is required`);
    }
    const folded = dir.toLowerCase();
    const previous = dirs.get(folded);
    if (previous !== undefined) {
      return sidecarProblem(path, `set directories ${JSON.stringify(previous)} and ${JSON.stringify(dir)} resolve to the same case-folded folder`);
    }
    dirs.set(folded, dir);
    if (set.animation === null) continue;
    if (names.has(set.animation)) return sidecarProblem(path, `names more than one frame set for animation ${JSON.stringify(set.animation)}`);
    names.set(set.animation, dir);
  }
  return animation => {
    const dir = names.get(animation);
    if (dir === undefined) return sidecarProblem(path, `names no frame set for animation ${JSON.stringify(animation)}`);
    return join(root, dir);
  };
}

/** The setup lines measure actual pixels from the first returned frame. */
export function readComposedStill(dir: string): FrameSet {
  const set = readFrameSet(dir);
  if (set.frames.length === 0) return sidecarProblem(dir, 'the composed pixel reading requires at least one rendered frame; found zero');
  return set;
}
