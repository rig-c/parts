import type { BoneWorld } from './instruments.ts';
import { type CheckInputs, IDLE_MAX_PX } from './check-inputs.ts';
import { GEOMETRY_FILE, attachmentPoses, boneTrackOf, geometryProblem, readFrameSet, readGeometry, retainCheckRender } from './check-motion.ts';
import { IDLE_FPS } from './motion.ts';
import type { IdleGeometry } from './check-stretch.ts';
import type { Poses, RequirementLine, RequirementsFile, SeamFrame, SeamPair } from './requirements.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { RequirementsBlock } from './check.ts';
import { type RigcCall, type RigcRunner, buildGateLines, rigcFailed } from './check-gate.ts';
import { checkRow, checkSlotParts, checkSlotRow } from './checkrow.ts';
import { diagnosticSegment, diagnosticSiblings } from './outputpaths.ts';
import { join, resolve } from 'node:path';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

type RequirementsDependencies = {
  REQUIREMENTS_DIR: typeof import('./check.ts').REQUIREMENTS_DIR;
} & Pick<typeof import('./check.ts'), 'edgeBonesText'>
  & Pick<typeof import('./requirements.ts'), 'aimLine' | 'contactLine' | 'declareConsumerDriven' | 'followLine' | 'forceMix' | 'mutedLine' | 'mutedOnly' | 'placeTargets' | 'rangeLine' | 'requirementAnimations' | 'requirementProblem' | 'requirementsSummary' | 'rigFacts' | 'seamLine' | 'stretchRequirementLine'>;

/** Bind cyclic stage dependencies only when the caller starts a reading. */
export function bindRequirements({
  REQUIREMENTS_DIR, aimLine, contactLine, declareConsumerDriven, edgeBonesText, followLine, forceMix, mutedLine,
  mutedOnly, placeTargets, rangeLine, requirementAnimations, requirementProblem, requirementsSummary, rigFacts,
  seamLine, stretchRequirementLine,
}: RequirementsDependencies) {
  /** The throwaway copies' specs and builds, under `--out`; removed before the stage returns. */
  const REQUIREMENTS_SCRATCH = '_requirements';

  /** All known name-derived sibling scopes, before check or requirement writes. */
  function preflightCheckPaths(animations: readonly string[], alternateSets: readonly string[], requirements: RequirementsFile | null, noExtremes = false): void {
    if (!noExtremes) diagnosticSiblings(animations.map(name => ({ name })), 'extremes');
    diagnosticSiblings(animations.map(name => ({ name })), 'retained render sets');
    diagnosticSiblings(alternateSets.map(name => ({ name })), 'alternate set folders');
    if (requirements !== null) {
      const declared = requirementAnimations(requirements.requirements).map(name => ({ name }));
      diagnosticSiblings(declared, 'requirements/as-declared');
      const suffix = typeof requirements.fps === 'number' && requirements.fps !== IDLE_FPS ? `@${requirements.fps}fps` : '';
      diagnosticSiblings(declared.map(({ name }) => ({ name, suffix })), 'requirements retained render sets');
      const follows = requirements.requirements.filter(requirement => requirement.kind === 'follow').map(requirement => ({ name: requirement.name }));
      diagnosticSiblings(follows, 'requirements/released');
      diagnosticSiblings(follows, 'requirements/full');
    }
  }

  /**
   * Measure every requirement of a file {@link resolveRequirements} has passed.
   * Every pose is rig-c's: each animation a requirement names is rendered
   * once with `--geometry` at the file's fps, from the rig under test's own
   * build — or, when the file places scene targets for it, from a copy with
   * them written in ({@link placeTargets}, built `--profile spine`, as the setup
   * still is) — into `requirements/as-declared/<animation-segment>/`. Each `follow` adds
   * two copies, released and full ({@link forceMix}), the scene targets placed
   * on both, rendered into `requirements/released/<name-segment>/` and
   * `requirements/full/<name-segment>/`. The released copy's constraint is muted
   * throughout, which rig-c's A47 (ik) or A48 (transform) refuses unless
   * the rig declares the mix consumer-driven: when the gate refuses that copy
   * for that constraint and nothing else ({@link mutedOnly}), the copy — never
   * the rig under test — declares it in `invariants.consumerDrivenMix`, rigc's
   * own door, and the line says so. A copy rigc refuses otherwise is refused,
   * `CHECK_RIGC_GREEN`, quoting rigc. Lines go into the returned block; each
   * FAIL and NOT MEASURABLE into `problems`.
   */
  function measureRequirements(inp: CheckInputs, file: RequirementsFile, buildDir: string, out: string, rigc: RigcRunner, problems: Problem[], seams: ReadonlyMap<string, readonly SeamPair[]> = new Map(), render: RigcRunner = rigc): Omit<RequirementsBlock, 'file'> {
    preflightCheckPaths([], [], file, true);
    const reqDir = join(out, REQUIREMENTS_DIR);
    const scratch = join(out, REQUIREMENTS_SCRATCH);
    for (const d of [reqDir, scratch]) rmSync(d, { recursive: true, force: true });
    mkdirSync(reqDir, { recursive: true });
    mkdirSync(scratch, { recursive: true });
    const images = typeof inp.rig.images === 'string' ? resolve(inp.rigDir, inp.rig.images) : inp.rig.images;
    const base = { ...inp.rig, images };
    let copies = 0;
    const buildCopy = (rig: Record<string, unknown>, motion: Record<string, unknown>): { dir: string; call: RigcCall } => {
      const dir = join(scratch, `copy${copies++}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'rig.json'), JSON.stringify(rig));
      writeFileSync(join(dir, 'motion.json'), JSON.stringify(motion));
      return { dir: join(dir, 'build'), call: rigc(['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build'), '--profile', 'spine']) };
    };
    const green = (b: { dir: string; call: RigcCall }, what: string): string => {
      if (b.call.status !== 0) refuseIfAny(rigcFailed(`build (${what})`, b.call, buildGateLines(b.call.out)));
      return b.dir;
    };
    const posesOf = (candidate: string, animation: string, dir: string, label: string): { poses: Poses; geo: IdleGeometry; path: string } => {
      const staged = join(scratch, 'render');
      const r = render(['render', '--candidate', candidate, '--animation', animation, '--fps', String(file.fps), '--max', String(IDLE_MAX_PX), '--geometry', '--out', staged]);
      if (r.status !== 0) refuseIfAny(rigcFailed(`render --animation ${animation} --geometry (${label})`, r, r.out.split('\n').filter((l) => l.includes('FAIL') || l.includes('rigc:'))));
      retainCheckRender(staged, dir);
      rmSync(staged, { recursive: true, force: true });
      const set = readFrameSet(dir);
      if (set.written !== set.sampled || set.stride !== 1) {
        refuseIfAny([{ code: 'CHECK_REQUIREMENTS_FRAMES', object: `${dir} (${label})`, detail: `rigc sampled ${set.sampled} frame(s) and wrote ${set.written} at stride ${set.stride}; every sampled frame is required, since a requirement holds over all of them` }]);
      }
      const path = join(set.dir, GEOMETRY_FILE);
      const geo = readGeometry(path, set.written);
      if (geo === null) return geometryProblem(path, 'does not exist; `rigc render --geometry` writes it, and every requirement is measured from it');
      const cache = new Map<string, { setup: BoneWorld; frames: BoneWorld[] }>();
      const bone = (name: string): { setup: BoneWorld; frames: BoneWorld[] } => {
        const hit = cache.get(name);
        if (hit !== undefined) return hit;
        const t = boneTrackOf(geo, path, set, name);
        if (typeof t === 'string') return geometryProblem(path, t);
        const v = { setup: t.setup, frames: t.frames };
        cache.set(name, v);
        return v;
      };
      const root = boneTrackOf(geo, path, set, inp.rootBone);
      if (typeof root === 'string') return geometryProblem(path, root);
      return { poses: { label, indices: geo.frames.map((f) => f.index), times: root.times, bone }, geo, path };
    };

    const lines: Record<string, RequirementLine> = {};
    try {
      const placed = new Map<string, { rig: Record<string, unknown>; motion: Record<string, unknown> }>();
      const placedFor = (animation: string): { rig: Record<string, unknown>; motion: Record<string, unknown> } => {
        let p = placed.get(animation);
        if (p === undefined) {
          p = placeTargets(base, inp.motion, file.targets, animation, inp.stage);
          placed.set(animation, p);
        }
        return p;
      };
      const declared = new Map<string, { poses: Poses; geo: IdleGeometry; path: string }>();
      for (const animation of requirementAnimations(file.requirements)) {
        const scene = file.targets.some((t) => t.animation === animation);
        const label = scene ? `as declared, the scene targets of "${animation}" placed` : 'as declared';
        const candidate = scene ? green(buildCopy(placedFor(animation).rig, placedFor(animation).motion), `the rig ${label}`) : buildDir;
        declared.set(animation, posesOf(candidate, animation, join(reqDir, 'as-declared', diagnosticSegment(animation)), label));
      }
      for (const r of file.requirements) {
        const d = declared.get(r.animation) as { poses: Poses; geo: IdleGeometry; path: string };
        const scene = placedFor(r.animation);
        const facts = rigFacts(scene.rig, inp.stage);
        let line: RequirementLine;
        if (r.kind === 'contact') line = contactLine(r, d.poses, facts);
        else if (r.kind === 'aim') line = aimLine(r, d.poses, facts);
        else if (r.kind === 'range') line = rangeLine(r, d.poses, facts);
        // Issue #321: the worst edge's vertices named as CHECK_TEXTURE_STRETCH names them (#314), off the rig this render posed.
        else if (r.kind === 'stretch') line = stretchRequirementLine(r, d.geo.meshes, d.geo.frames, d.poses, (edge) => edgeBonesText(scene.rig, scene.motion, r.slot, r.attachment, edge));
        else if (r.kind === 'seam') {
          const shown = attachmentPoses(d.path, d.poses.indices.length);
          const frames: SeamFrame[] = shown.map((f) => ({ part: f.get(r.part) ?? null, neighbour: f.get(r.neighbour) ?? null }));
          line = seamLine(r, seams.get(r.name) ?? [], frames, d.poses, inp.stage);
        } else {
          const rel = forceMix(scene.rig, scene.motion, r, 0);
          let relBuild = buildCopy(rel.rig, rel.motion);
          let door: string | null = null;
          if (relBuild.call.status !== 0 && mutedOnly(buildGateLines(relBuild.call.out).filter((l) => l.includes('FAIL')).map((l) => l.trim()), r)) {
            relBuild = buildCopy(declareConsumerDriven(rel.rig, r), rel.motion);
            door = `${mutedLine(r).rule} refused the released copy (its mix is 0 throughout), so that copy alone declares ${r.constraint_type} constraint "${r.constraint}" in invariants.consumerDrivenMix`;
          }
          const released = posesOf(green(relBuild, `the released copy of "${r.name}": ${r.constraint_type} constraint "${r.constraint}" ${r.property} mix forced to 0`), r.animation, join(reqDir, 'released', diagnosticSegment(r.name)), 'released');
          const fullCopy = forceMix(scene.rig, scene.motion, r, 1);
          const full = posesOf(green(buildCopy(fullCopy.rig, fullCopy.motion), `the full copy of "${r.name}": ${r.constraint_type} constraint "${r.constraint}" ${r.property} mix forced to 1`), r.animation, join(reqDir, 'full', diagnosticSegment(r.name)), 'full');
          const same = (a: Poses, b: Poses): boolean => a.times.length === b.times.length && a.times.every((t, i) => t === b.times[i] && a.indices[i] === b.indices[i]);
          if (!same(d.poses, released.poses) || !same(d.poses, full.poses)) {
            refuseIfAny([{ code: 'CHECK_REQUIREMENTS_FRAMES', object: `requirement "${r.name}"`, detail: `the as-declared, released and full renders of "${r.animation}" sample frames at [${d.poses.times.join(', ')}], [${released.poses.times.join(', ')}] and [${full.poses.times.join(', ')}] s; the follow is read frame by frame across the three, so the same frames are required` }]);
          }
          line = { ...followLine(r, d.poses, released.poses, full.poses), released_copy: door ?? 'built as forced: rig-c\'s gate passed it with no further declaration' };
        }
        lines[r.name] = { ...line, ...(r.kind === 'seam' ? checkRow('requirements.lines.* (seam)', 'pair', line.status === 'FAIL', [r.part, r.neighbour]) : r.kind === 'stretch' ? checkSlotRow('requirements.lines.* (stretch)', line.status === 'FAIL', r.slot, checkSlotParts(inp.rig, inp.parts?.parts.map(p => p.name) ?? [], inp.parts?.alternates?.map(set => set.name) ?? [])) : checkRow('requirements.lines.* (bone)', 'rig', line.status === 'FAIL', [])) };
        const p = requirementProblem(r, line);
        if (p !== null) problems.push(p);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
    return { fps: file.fps, summary: requirementsSummary(file, new Map(Object.entries(lines))), lines };
  }

  return { preflightCheckPaths, measureRequirements };
}
