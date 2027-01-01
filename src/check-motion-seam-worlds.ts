import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { type Problem, refuseIfAny } from './errors.ts';
import { isRecord, readJson, retainedCheckRenderPlan, retainCheckRender } from './check-motion-frames.ts';
import { MOTION_SEAM_DIR, SEAM_READING_FILE, type MotionSeamPair, type MotionSeamWorldRow, type MotionSeamWorld, type MotionSeamWorlds } from './check-motion-cells-model.ts';
import { readMotionSeams } from './check-motion-seam-reader.ts';

/** No callback and no output for nonphysics; a wind no constraint answers is not measured. */
export function motionSeamWorlds(physics: boolean, answersWind: boolean, read: (world: 'default' | 'still') => MotionSeamWorldRow[]): MotionSeamWorlds | undefined {
  if (!physics) return undefined;
  const world = (wind: [number, number], rows: MotionSeamWorldRow[], reason?: string): MotionSeamWorld => {
    const measured = rows.some(r => r.status === 'read');
    return { wind, gravity: [0, 1], status: measured ? 'REPORTED' : 'SKIP',
      ...(measured ? {} : { reason: reason ?? 'rigc read no band on any frame of any declared pair in any animation' }), rows };
  };
  return {
    default: world([1, 0], read('default')),
    still: answersWind ? world([0, 0], read('still')) : world([0, 0], [], 'no physics constraint answers wind; still air is not separately measurable'),
  };
}

/** The same validated sidecars as the warning, retaining the raw gap and ghost cells. */
export function readMotionSeamWorldRows(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[]): MotionSeamWorldRow[] {
  const rows: MotionSeamWorldRow[] = [];
  readMotionSeams(dir, animations, fps, pairs.map(({ root: _root, ...pair }) => pair), {}, rows);
  return rows;
}


/** Publish complete validated render directories with check.json; roll back if its writer fails. */
export function publishMotionSeamWorlds(out: string, scratch: string, worlds: MotionSeamWorlds, publishCheck: () => void): void {
  const problems: Problem[] = [];
  const names = (['default', 'still'] as const).filter(name => worlds[name].dir !== undefined);
  for (const name of names) {
    const world = worlds[name];
    const home = join(scratch, name);
    if (world.dir !== MOTION_SEAM_DIR + '/' + name) problems.push({ code: 'FRAMES_SIDECAR', object: 'seam world ' + name, detail: 'raw directory reference must be ' + MOTION_SEAM_DIR + '/' + name });
    const manifest = readJson(join(home, 'frames.json'), problems);
    const sets = manifest !== null && Array.isArray(manifest.sets) ? manifest.sets.filter(isRecord) : [];
    for (const animation of new Set(world.rows.map(row => row.animation))) {
      const set = sets.find(item => item.animation === animation);
      const rawDir = set !== undefined && typeof set.dir === 'string' ? set.dir : null;
      const at = rawDir === null ? null : resolve(home, rawDir);
      const rel = at === null ? '..' : relative(home, at);
      if (rawDir === null || isAbsolute(rawDir) || at === null || isAbsolute(rel) || /^\.\.(?:[\\/]|$)/.test(rel) || !existsSync(join(at, SEAM_READING_FILE))) {
        problems.push({ code: 'FRAMES_SIDECAR', object: home, detail: 'animation ' + JSON.stringify(animation) + ' raw dir ' + JSON.stringify(rawDir) + ' must be relative, stay inside its render directory and hold seam.json' });
      }
    }
  }
  refuseIfAny(problems);
  for (const name of names) retainedCheckRenderPlan(join(scratch, name));
  const stage = join(scratch, '_publish');
  const previous = join(scratch, '_previous');
  const kept = join(out, MOTION_SEAM_DIR);
  const check = join(out, 'check.json');
  const previousCheck = existsSync(check) ? readFileSync(check) : null;
  mkdirSync(out, { recursive: true });
  mkdirSync(stage, { recursive: true });
  for (const name of names) retainCheckRender(join(scratch, name), join(stage, name));
  const hadPrevious = existsSync(kept);
  if (hadPrevious) renameSync(kept, previous);
  try {
    renameSync(stage, kept);
    publishCheck();
  } catch (err) {
    rmSync(kept, { recursive: true, force: true });
    if (hadPrevious) renameSync(previous, kept);
    if (previousCheck === null) rmSync(check, { force: true });
    else writeFileSync(check, previousCheck);
    throw err;
  }
  rmSync(previous, { recursive: true, force: true });
}
