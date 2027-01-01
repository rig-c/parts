import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { rigcFailed, rigcRanClause, type RigcRunner } from './check-gate.ts';
import type { CheckInputs, withoutPhysics } from './check-inputs.ts';
import { FOLD_RENDER_MAX, foldsLineWith, readFoldSets, type FoldingMesh, type FoldsLine } from './check-motion-folds.ts';
import { GEOMETRY_FILE, isRecord, readFrameSet, readJson } from './check-motion-frames.ts';
import { levelLine, type LevelFoot, type LevelLine } from './check-motion-level.ts';
import type { WeightStepContext } from './check-stretch.ts';
import { checkSlotParts } from './checkrow.ts';
import { PartsError, refuseIfAny, type Problem } from './errors.ts';
import { IDLE_FPS } from './motion.ts';
import { diagnosticSegment, diagnosticSiblings } from './outputpaths.ts';
import type { AlternatePartsRecord } from './parts.ts';
import type { RequirementsFile } from './requirements.ts';

interface AnimationFoldOptions {
  inp: CheckInputs;
  animationNames: readonly string[];
  buildDir: string;
  foldDir: string;
  feet: readonly LevelFoot[];
  stripped: ReturnType<typeof withoutPhysics>;
  keyedBuild: (what: string) => string;
  measured: RigcRunner;
  rigc: RigcRunner;
  checkedAlt: AlternatePartsRecord | undefined;
  reqFile: Pick<RequirementsFile, 'may_fold' | 'path'> | null;
  config: WeightStepContext['config'];
  omitExtremes: boolean;
  foldBonesText: Parameters<typeof foldsLineWith>[0];
  foldProblems: Problem[];
  levelProblems: Problem[];
}

/** Read folds and foot angles at the idle rate, with the physics-on and keyed candidates kept distinct. */
export function renderAnimationFolds(options: AnimationFoldOptions): { folds: FoldsLine; level: LevelLine | null; extremesFrames: unknown } {
  const { inp, animationNames, buildDir, foldDir, feet, stripped, keyedBuild, measured, rigc, checkedAlt,
    reqFile, config, omitExtremes, foldBonesText, foldProblems, levelProblems } = options;
  let folds: FoldsLine;
  let level: LevelLine | null = null;
  let extremesFrames: unknown = null;
  const fps = IDLE_FPS;
  const subsetFoldSlots =
    checkedAlt !== undefined && checkedAlt.parts !== undefined
      ? (() => {
          const baseSet = new Set<string>([...Object.keys(checkedAlt.slots), ...(checkedAlt.hides ?? [])]);
          for (const sl of (Array.isArray(inp.rig.slots) ? inp.rig.slots : []).filter(isRecord)) {
            if (typeof sl.name !== 'string') continue;
            const m = /^(.+)__island[2-9]\d*$/.exec(sl.name);
            if (m !== null && baseSet.has(m[1])) baseSet.add(sl.name);
          }
          return baseSet;
        })()
      : null;
  const filterFolds = (map: Map<string, FoldingMesh[]>): Map<string, FoldingMesh[]> => {
    if (subsetFoldSlots === null) return map;
    const filtered = new Map<string, FoldingMesh[]>();
    for (const [anim, list] of map.entries()) {
      filtered.set(anim, list.filter((m) => subsetFoldSlots.has(m.slot)));
    }
    return filtered;
  };
  const mayFoldForRun =
    reqFile === null
      ? []
      : subsetFoldSlots === null
        ? reqFile.may_fold
        : reqFile.may_fold.filter((e) => subsetFoldSlots.has(e.slot));
  try {
    // Issue #348: with a foot to read, the keyed render writes each animation's geometry as well.
    const geometry = feet.length > 0 ? ['--geometry'] : [];
    if (stripped === null) {
      const fr = measured(['render', '--candidate', buildDir, '--folds', ...geometry, '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--out', foldDir]);
      if (fr.status !== 0) refuseIfAny(rigcFailed(`render --folds${geometry.map((g) => ` ${g}`).join('')} --fps ${fps}`, fr, fr.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
      const readings = filterFolds(readFoldSets(foldDir, animationNames, fps, fr.out));
      folds = foldsLineWith(foldBonesText, animationNames, fps, 0, readings, mayFoldForRun, reqFile === null ? null : reqFile.path, foldProblems, readings, inp.rig, [], inp.motion, { config, stage: inp.stage }, checkSlotParts(inp.rig, inp.parts?.parts.map(p => p.name) ?? [], inp.parts?.alternates?.map(set => set.name) ?? []));
      if (feet.length > 0) {
        const sets = readJson(join(foldDir, 'frames.json'), []);
        const listed = sets !== null && Array.isArray(sets.sets) ? sets.sets.filter(isRecord) : [];
        const levelReadings = animationNames.map((name) => {
          const dir = join(foldDir, String((listed.find((x) => x.animation === name) as Record<string, unknown>).dir));
          return { animation: name, set: readFrameSet(dir), geometryPath: join(dir, GEOMETRY_FILE) };
        });
        level = levelLine(feet, inp.rig, levelReadings, fps, 0, levelProblems);
      }
    } else {
      const onDir = join(foldDir, 'on');
      const offDir = join(foldDir, 'off');
      const frOn = measured(['render', '--candidate', buildDir, '--folds', '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--out', onDir]);
      if (frOn.status !== 0) refuseIfAny(rigcFailed(`render --folds --fps ${fps}`, frOn, frOn.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
      const readingsOn = filterFolds(readFoldSets(onDir, animationNames, fps, frOn.out));
      const keyedNames = isRecord(stripped.motion.animations) ? Object.keys(stripped.motion.animations) : [];
      let readingsOff = new Map<string, FoldingMesh[]>();
      if (keyedNames.length > 0) {
        // The physics-off half takes no schedule (issue #538): its candidate declares no physics constraint, so no
        // world moves it, and rigc render refuses a schedule on it by name.
        const frOff = rigc(['render', '--candidate', keyedBuild('the animations with their physics constraint(s) left out'), '--folds', ...geometry, '--fps', String(fps), '--max', String(FOLD_RENDER_MAX), '--out', offDir]);
        if (frOff.status !== 0) refuseIfAny(rigcFailed(`render --folds${geometry.map((g) => ` ${g}`).join('')} --fps ${fps} (physics constraint(s) left out)`, frOff, frOff.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
        readingsOff = filterFolds(readFoldSets(offDir, keyedNames, fps, frOff.out));
      }
      folds = foldsLineWith(foldBonesText, animationNames, fps, stripped.physics.length, readingsOn, mayFoldForRun, reqFile === null ? null : reqFile.path, foldProblems, readingsOff, inp.rig, stripped.physics, inp.motion, { config, stage: inp.stage }, checkSlotParts(inp.rig, inp.parts?.parts.map(p => p.name) ?? [], inp.parts?.alternates?.map(set => set.name) ?? []), stripped.droppedAnimations);
      if (feet.length > 0) {
        const sets = keyedNames.length === 0 ? null : readJson(join(offDir, 'frames.json'), []);
        const listed = sets !== null && Array.isArray(sets.sets) ? sets.sets.filter(isRecord) : [];
        const levelReadings = keyedNames.map((name) => {
          const dir = join(offDir, String((listed.find((x) => x.animation === name) as Record<string, unknown>).dir));
          return { animation: name, set: readFrameSet(dir), geometryPath: join(dir, GEOMETRY_FILE) };
        });
        level = levelLine(feet, inp.rig, levelReadings, fps, stripped.physics.length, levelProblems);
      }
    }
    if (!omitExtremes) extremesFrames = readJson(join(stripped === null ? foldDir : join(foldDir, 'on'), 'frames.json'), []);
  } finally {
    rmSync(foldDir, { recursive: true, force: true });
  }
  return { folds, level, extremesFrames };
}

/**
 * Issue #829: observations only. The fitted world box belongs to rigc; changing
 * its grid to one pixel per world unit makes the panels native, without a
 * second framing implementation. Each animation is rendered separately to
 * release its sampled poses before the next. Only the two observation files
 * survive; core's extremes-only mode omits ordinary frames and contact sheets.
 */
export function renderExtremes(build: string, out: string, animations: readonly string[], frames: unknown, frameSets: unknown, render: RigcRunner): string[] {
  if (animations.length === 0) return ['EXTREMES SKIP: CHECK_EXTREMES_NO_ANIMATIONS — no animation in motion.json'];
  diagnosticSiblings(animations.map(name => ({ name })), 'extremes');
  const scratch = join(out, '_extremes');
  const dest = join(out, 'extremes');
  try {
    if (!isRecord(frames) || !isRecord(frames.viewport)) throw new Error('the existing render has no fitted viewport');
    const vp = frames.viewport;
    for (const key of ['x', 'y', 'width', 'height']) {
      const value = vp[key];
      if (typeof value !== 'number' || !Number.isFinite(value) || ((key === 'width' || key === 'height') && value <= 0)) throw new Error(`fitted viewport.${key} is ${JSON.stringify(value)}`);
    }
    mkdirSync(scratch, { recursive: true });
    const grid = join(scratch, 'native.json');
    writeFileSync(grid, JSON.stringify({ spec: 'rigc-frames/1', viewport: { ...vp, scale: 1, pixelWidth: Math.max(1, Math.round(vp.width as number)), pixelHeight: Math.max(1, Math.round(vp.height as number)) } }));
    const lines: string[] = [];
    for (const animation of animations) {
      const target = join(dest, diagnosticSegment(animation));
      const rendered = join(scratch, 'render');
      const call = render(['render', '--candidate', build, '--animation', animation, '--fps', String(IDLE_FPS), '--viewport-from', grid, '--extremes-only', '--out', rendered]);
      if (call.status !== 0) throw new Error(`render --extremes-only ${JSON.stringify(animation)} exited ${call.status}: ${call.out.trim()}${rigcRanClause(call)}`);
      const summaries = call.out.split('\n').map(line => line.trim().replace(/^\.\.\s+/, '')).filter(line => line.startsWith('EXTREMES '));
      if (summaries.length === 0) throw new Error(`render --extremes-only ${JSON.stringify(animation)} printed no EXTREMES summary`);
      // The earlier ordinary render already named every animation's directory.
      // Observation-only renders deliberately write no new frames.json index.
      const sets = isRecord(frameSets) && Array.isArray(frameSets.sets) ? frameSets.sets.filter(isRecord).filter(row => row.animation === animation) : [];
      const dir = sets.length === 1 ? sets[0].dir : undefined;
      if (typeof dir !== 'string' || dir.length === 0 || isAbsolute(dir) || dir.split(/[\\/]/).includes('..')) throw new Error(`the existing render has no local set for ${JSON.stringify(animation)}`);
      const source = join(rendered, dir);
      const observation: unknown = JSON.parse(readFileSync(join(source, 'extremes.json'), 'utf8'));
      if (!isRecord(observation) || observation.animation !== animation) throw new Error(`render --extremes-only has no set for ${JSON.stringify(animation)}`);
      mkdirSync(target, { recursive: true });
      copyFileSync(join(source, 'extremes.json'), join(target, 'extremes.json'));
      if (existsSync(join(source, 'extremes.png'))) copyFileSync(join(source, 'extremes.png'), join(target, 'extremes.png'));
      lines.push(...summaries);
      rmSync(rendered, { recursive: true, force: true });
    }
    return lines;
  } catch (err) {
    // Invalid destination names are input refusals. Other diagnostic failures
    // leave the measured bars unchanged and mark the observation unavailable.
    rmSync(dest, { recursive: true, force: true });
    if (err instanceof PartsError && err.problems.some(problem => problem.code === 'DIAGNOSTIC_PATH_SEGMENT')) throw err;
    return [`EXTREMES SKIP: CHECK_EXTREMES_RENDER_FAILED — ${err instanceof Error ? err.message : String(err)}`];
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
