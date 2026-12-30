/** Motion readers and the shared frame, geometry and seam helpers they use. */
import { checkRow } from './checkrow.ts';
import { jointContactReading } from './jointcontact.ts';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { MotionSeamDeclaration } from './motionseams.ts';
import { seamPoseFrame, seamStaticRange } from './motionseampose.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import type { LimbRecord, PartRecord, PartsFile } from './parts.ts';
import { TURN_BONE, turnConstraintName } from './turn.ts';
import { type RigSpec as RigcRigSpec } from '@rig-c/core/rig';
import { expandStops } from '@rig-c/core/stop';
import type { FrameSet, IdleGeometry } from './check.ts';
import { GEOMETRY_FILE, PLACEMENT_BONE_NAME, isRecord, readJson, retainedCheckRenderPlan, retainCheckRender, readFrameSet, round3 } from './check-motion-frames.ts';
import { rigTurnTwin } from './check-motion-limbs.ts';
import { MOTION_SEAM_DIR, SEAM_READING_FILE, SEAM_READING_SPEC, MOTION_SEAM_FLOOR, type MotionSeamPair, type MotionRootSetupRow, type MotionUnmeasuredRoot, type MotionSeamSelection, type MotionSeamRow, type MotionSeamLine, openingOverFloor, frameRuns, type MotionSeamHit, type MotionRootCells, type MotionSeamWorldKind, type MotionSeamWorldRow, type MotionSeamWorld, type MotionSeamWorlds } from './check-motion-cells.ts';
import { boneTrackOf, geometryProblem, readGeometry } from './check-motion-geometry.ts';

export { SEAM_MEAN_BAR, SEAM_PX_BAR, SEAM_PX_LEVEL, SEAM_PX_LEVEL_HIGH, STILL_DURATION, GEOMETRY_FILE, GEOMETRY_SPEC, PLACEMENT_BONE_NAME, isRecord, readJson, sidecarProblem, retainCheckRender, readFrameSet, rigToFrameMap, seamFigures, round3, round6, seamRigPx, seamRigPxText, seamFails, inputFileRecord, skip } from './check-motion-frames.ts';
export * from './check-motion-bars.ts';
export * from './check-motion-folds.ts';
export * from './check-motion-level.ts';
export * from './check-motion-stress.ts';
export * from './check-motion-limbs.ts';
export * from './check-motion-cells.ts';
export * from './check-motion-openings.ts';
export * from './check-motion-geometry.ts';
export * from './check-motion-weights.ts';

/** Complete selection: a valid zero setup band is named separately, never a fabricated pair or PASS. */
export function motionSeamSelectionWith(
  motionSeamProblems: typeof import('./motionseams.ts').motionSeamProblems,
  partsTagged: typeof import('./instruments.ts').partsTagged,
  ROOT_BONE: typeof import('./config.ts').ROOT_BONE,
  parts: PartsFile, seams: ReadonlyArray<{ name: string; part: string; neighbour: string }>, rig?: Record<string, unknown>, readSetup?: (candidates: readonly MotionSeamPair[]) => readonly MotionRootSetupRow[], requirementsMotionSeams?: readonly MotionSeamDeclaration[]): MotionSeamSelection {
  const out: MotionSeamPair[] = [];
  const unmeasuredRoots: MotionUnmeasuredRoot[] = [];
  const add = (a: string, b: string, declared: string, joint?: string): void => {
    const hit = out.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
    if (hit !== undefined) {
      hit.declared.push(declared);
      if (joint !== undefined && !hit.joints?.includes(joint)) (hit.joints ??= []).push(joint);
    } else out.push({ pair: `${a}|${b}`, a, b, declared: [declared], ...(joint === undefined ? {} : { joints: [joint] }) });
  };
  const limbs: string[] = [];
  for (const p of parts.parts) if (p.limb !== undefined && !limbs.includes(p.limb.name)) limbs.push(p.limb.name);
  for (const limb of limbs) {
    const segs = parts.parts.filter((p) => p.limb?.name === limb).sort((x, y) => (x.limb as LimbRecord).segment - (y.limb as LimbRecord).segment);
    for (let i = 1; i < segs.length; i++) {
      const lower = segs[i].limb as LimbRecord;
      add(segs[i - 1].name, segs[i].name, `config.limbs.${limb} segment ${lower.segment}${lower.joint === undefined ? '' : `, joint "${lower.joint}"`}`, lower.joint);
    }
  }
  for (const r of seams) add(r.part, r.neighbour, `requirement "${r.name}" (seam)`);
  if (parts.motion_seams !== undefined) {
    refuseIfAny(motionSeamProblems(parts.motion_seams, new Set(parts.parts.map(p => p.name)), 'parts.json motion_seams', 'CHECK_MOTION_SEAM_DECLARATION'));
    parts.motion_seams.forEach((r, i) => add(r.part, r.neighbour, `motion_seams[${i}]`));
  }
  if (requirementsMotionSeams !== undefined) {
    refuseIfAny(motionSeamProblems(requirementsMotionSeams, new Set(parts.parts.map(p => p.name)), 'requirements.motion_seams', 'REQUIREMENTS_RESOLVES'));
    requirementsMotionSeams.forEach((r, i) => add(r.part, r.neighbour, `requirements.motion_seams[${i}]`));
  }
  const candidates = rig === undefined ? [] : motionRootCandidates(partsTagged, ROOT_BONE, parts, rig);
  const selected: MotionSeamPair[] = [];
  if (candidates.length > 0) {
    const rows = readSetup?.(candidates);
    const problems: Problem[] = [];
    const bad = (object: string, detail: string): void => { problems.push({ code: 'CHECK_MOTION_SEAM_ROOT', object, detail }); };
    if (rows === undefined || rows.length !== candidates.length) {
      bad('body-root setup reading', 'requires one stock setup-only seam row per eligible candidate; found ' + (rows === undefined ? 'no reader' : rows.length) + ', required ' + candidates.length + '; unavailable is not zero overlap');
    } else {
      for (const candidate of candidates) {
        const matches = rows.filter(row => row.pair === candidate.pair);
        const row = matches[0];
        if (matches.length !== 1 || row.drawn !== 1 || (row.banded !== 0 && row.banded !== 1) || row.status !== (row.banded === 1 ? 'read' : 'skip')) {
          bad(candidate.pair, 'requires one setup frame with both drawings present and banded 0/1 matching status skip/read; the stock reading is missing, duplicate or unreadable');
        } else if (row.banded > 0) selected.push(candidate);
      }
    }
    // Missing, duplicate or undrawn data must refuse before a zero-band result exists.
    refuseIfAny(problems);
    for (const candidate of candidates) {
      const root = candidate.root;
      if (root === undefined || selected.some(p => p.root?.limb === root.limb) || unmeasuredRoots.some(p => p.limb === root.limb)) continue;
      const names = candidates.filter(p => p.root?.limb === root.limb).map(p => p.a);
      unmeasuredRoots.push({ ...root, part: candidate.b, candidates: names,
        reason: 'no setup band with ' + names.join('/') + ' — not measured' });
    }
  }
  for (const root of selected) {
    add(root.a, root.b, root.declared[0], root.root?.bone);
    const pair = out.find(p => (p.a === root.a && p.b === root.b) || (p.a === root.b && p.b === root.a));
    if (pair !== undefined) pair.root = root.root;
  }
  return { pairs: out, unmeasuredRoots };
}


/**
 * Only the immediate named carrier is eligible. Slot binding and source provenance
 * establish candidates; stock setup alpha overlap selects all matching drawings.
 * No body provenance means legacy input, not proof of closed body-root seams.
 */
function motionRootCandidates(partsTagged: typeof import('./instruments.ts').partsTagged, ROOT_BONE: typeof import('./config.ts').ROOT_BONE, parts: PartsFile, rig: Record<string, unknown>): MotionSeamPair[] {
  const limbs = [...new Set(parts.parts.flatMap(p => p.limb === undefined ? [] : [p.limb.name]))];
  // Root-free inputs keep the old selector without inspecting irrelevant body bindings.
  if (limbs.length === 0) return [];
  const bodies = partsTagged(parts, ['topwear', 'bottomwear']).filter(p => p.limb === undefined);
  if (bodies.length === 0) return [];
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => { problems.push({ code: 'CHECK_MOTION_SEAM_ROOT', object, detail }); };
  const bones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord);
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord);
  const skin = isRecord(rig.skins) && isRecord(rig.skins.default) ? rig.skins.default : {};
  const binding = (part: PartRecord): Record<string, unknown> | null => {
    const matches = slots.filter(s => s.name === part.name);
    const on = skin[part.name];
    const slot = matches.length === 1 ? matches[0] : null;
    const attachment = slot !== null && typeof slot.attachment === 'string' && isRecord(on) ? on[slot.attachment] : undefined;
    if (parts.parts.filter(p => p.name === part.name).length !== 1 || slot === null || typeof slot.bone !== 'string' || !isRecord(attachment)) {
      bad('part "' + part.name + '"', 'requires one part, one slot of that name and its named setup attachment in the default skin; found ' + matches.length + ' slot(s)');
      return null;
    }
    return slot;
  };
  const carriers = bodies.map(part => ({ part, slot: binding(part) }));
  // Match applyTurn's emitted structure, not a name prefix or a nearby ancestor.
  // Its leaf/control bones have exactly these fields; no transform tolerance is introduced.
  const keys = (record: Record<string, unknown>, wanted: readonly string[]): boolean =>
    Object.keys(record).sort().join(',') === [...wanted].sort().join(',');
  const identity = (bone: Record<string, unknown>, parent: string): boolean =>
    keys(bone, ['name', 'parent', 'x', 'y']) && bone.parent === parent && bone.x === 0 && bone.y === 0;
  const generatedBodyTurn = (part: PartRecord, slot: Record<string, unknown>, parent: string): boolean => {
    const colon = part.name.indexOf(':');
    const prefix = colon < 0 ? '' : part.name.slice(0, colon + 1);
    const stem = colon < 0 ? part.name : part.name.slice(colon + 1);
    const twin = rigTurnTwin(part.name, parent);
    if (slot.bone !== twin) return false;
    const children = bones.filter(bone => bone.name === twin);
    const turnBone = `${prefix}${TURN_BONE}`;
    const controls = bones.filter(bone => bone.name === turnBone);
    const controlOk = colon < 0
      ? controls.length === 1 && identity(controls[0], ROOT_BONE)
      : controls.length === 1 && keys(controls[0], ['name', 'parent', 'x', 'y']) &&
        (controls[0].parent === ROOT_BONE || controls[0].parent === `${prefix}${PLACEMENT_BONE_NAME}` || controls[0].parent === `${prefix}${ROOT_BONE}`);
    if (children.length !== 1 || !identity(children[0], parent) || !controlOk) return false;
    const expectedConstraint = `${prefix}${turnConstraintName(stem)}`;
    const constraints = (Array.isArray(rig.constraints) ? rig.constraints : []).filter(isRecord)
      .filter(constraint => constraint.name === expectedConstraint);
    if (constraints.length !== 1) return false;
    const constraint = constraints[0];
    if (!keys(constraint, ['type', 'name', 'bones', 'source', 'localSource', 'additive', 'properties']) ||
        constraint.type !== 'transform' || constraint.source !== turnBone ||
        constraint.localSource !== true || constraint.additive !== true || !Array.isArray(constraint.bones) ||
        constraint.bones.length === 0 || constraint.bones.some(name => typeof name !== 'string') ||
        new Set(constraint.bones).size !== constraint.bones.length || !constraint.bones.includes(twin)) return false;
    // Every target belongs to this part's generated row, even on a multi-bone body mesh.
    if (!constraint.bones.every(name => {
      const targets = bones.filter(bone => bone.name === name);
      if (targets.length !== 1 || typeof targets[0].parent !== 'string') return false;
      const carrier = targets[0].parent;
      return targets[0].name === rigTurnTwin(part.name, carrier) && identity(targets[0], carrier) &&
        bones.filter(bone => bone.name === carrier).length === 1;
    })) return false;
    const properties = constraint.properties;
    if (!isRecord(properties) || !keys(properties, ['x']) || !isRecord(properties.x) ||
        !keys(properties.x, ['to']) || !isRecord(properties.x.to) || !keys(properties.x.to, ['x']) ||
        !isRecord(properties.x.to.x) || !keys(properties.x.to.x, ['scale'])) return false;
    const fraction = properties.x.to.x.scale;
    // applyTurn emits no row/twin at fraction0; its nonzero fraction is finite, not guessed here.
    return typeof fraction === 'number' && Number.isFinite(fraction) && fraction !== 0;
  };
  const out: MotionSeamPair[] = [];
  for (const limb of limbs) {
    const roots = parts.parts.filter(p => p.limb?.name === limb && p.limb.segment === 0);
    if (roots.length !== 1) {
      bad('config.limbs.' + limb, 'has ' + roots.length + ' segment-zero part(s); exactly one is required to identify its body-root seam');
      continue;
    }
    const root = roots[0];
    const l = root.limb as LimbRecord;
    const object = 'root part "' + root.name + '" (config.limbs.' + limb + ', bone "' + l.bone + '")';
    const named = bones.filter(b => b.name === l.bone);
    if (named.length !== 1 || typeof named[0].parent !== 'string' || bones.filter(b => b.name === named[0].parent).length !== 1) {
      bad(object, 'requires one declared bone and its one named immediate parent in rig.json; found ' + named.length + ' bone(s), parent ' + JSON.stringify(named[0]?.parent));
      continue;
    }
    const parent = named[0].parent;
    const slot = binding(root);
    if (slot === null) continue;
    const twin = rigTurnTwin(root.name, l.bone);
    const twinBones = bones.filter(b => b.name === twin);
    if (slot.bone !== l.bone && !(slot.bone === twin && twinBones.length === 1 && twinBones[0].parent === l.bone)) {
      bad(object, 'slot binds "' + String(slot.bone) + '"; the declared bone "' + l.bone + '" or its named turn child is required');
      continue;
    }
    const eligible = carriers.filter(c => c.slot !== null && (c.slot.bone === parent || generatedBodyTurn(c.part, c.slot, parent)));
    if (eligible.length === 0) {
      bad(object, 'requires a topwear/bottomwear body drawing whose slot binds its immediate parent "' + parent + '" directly or through its verified generated turn child; found none; no nearest, name or mesh-influence fallback');
      continue;
    }
    for (const { part: body } of eligible) out.push({ pair: body.name + '|' + root.name, a: body.name, b: root.name,
      declared: ['config.limbs.' + limb + ' segment 0, body carrier "' + parent + '" from ' + body.from],
      joints: [l.bone], root: { limb, bone: l.bone, parent } });
  }
  refuseIfAny(problems);
  return out;
}

/**
 * A planted defect, for the suite's mutants only (`SO` controls in `selftest.ts`). Every caller in `src/` passes none.
 */
export interface MotionSeamPlant {
  /** Report every frame rigc names open, the one-cell cracks included: the floor removed. */
  noFloor?: true;
  /** Print the line's head and none of its WARN lines: the warning suppressed. */
  silent?: true;
}

export type RootDrawOrderReader = (pair: MotionSeamPair, animation: string, index: number, time: number | undefined) => 'a' | 'b';

/** Geometry attachments are the stock poser's resolved draw order on that frame, back to front. */
export function motionRootDrawOrderReader(rendered: string): RootDrawOrderReader {
  const animations = new Map<string, Map<number, { time: number; slots: string[] }>>();
  return (pair, animation, index, time) => {
    const fail = (detail: string): never => {
      refuseIfAny([{ code: 'FRAMES_SIDECAR', object: pair.pair + ' in ' + animation + ' frame ' + index,
        detail: 'body-root resolved draw order unavailable: ' + detail }]);
      throw new Error('unreachable');
    };
    let frames = animations.get(animation);
    if (frames === undefined) {
      const problems: Problem[] = [];
      const sidecar = readJson(join(rendered, 'frames.json'), problems);
      const set = Array.isArray(sidecar?.sets) ? sidecar.sets.find(v => isRecord(v) && v.animation === animation) : undefined;
      if (!isRecord(set) || typeof set.dir !== 'string' || isAbsolute(set.dir) || set.dir.split(/[\\/]/).includes('..')) return fail('local animation directory required');
      const geometry = readJson(join(rendered, set.dir, GEOMETRY_FILE), problems);
      refuseIfAny(problems);
      if (geometry?.animation !== animation || !Array.isArray(geometry.frames)) return fail('same-animation geometry required');
      frames = new Map();
      for (const value of geometry.frames) {
        if (!isRecord(value) || !Number.isInteger(value.index) || typeof value.time !== 'number' || !Number.isFinite(value.time) ||
          !Array.isArray(value.attachments) || value.attachments.some(v => !isRecord(v) || typeof v.slot !== 'string')) return fail('finite frame identity and attachment roster required');
        const slots = value.attachments.map(v => String((v as Record<string, unknown>).slot));
        if (new Set(slots).size !== slots.length || frames.has(Number(value.index))) return fail('duplicate frame or slot');
        frames.set(Number(value.index), { time: value.time, slots });
      }
      animations.set(animation, frames);
    }
    const frame = frames.get(index);
    if (frame === undefined || frame.time !== time) return fail('raw and geometry frame time differ');
    const a = frame.slots.indexOf(pair.a), b = frame.slots.indexOf(pair.b);
    if (a < 0 || b < 0 || a === b) return fail('both named pair slots required exactly once');
    return a < b ? 'a' : 'b';
  };
}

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

type SeamHitRead = MotionSeamHit;

/**
 * The rows of one `rigc render --seam` run over every animation: `frames.json`
 * names each set's directory, each `seam.json` (`rigc-seam/1`) its pairs in
 * the flag's order. Refuses (`FRAMES_SIDECAR`), every problem at once, a set or
 * file that is missing, a file that is not the animation's or not at the rate
 * asked, a pair out of the flag's order, and a field of the wrong shape.
 */
export function readMotionSeams(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], plant: MotionSeamPlant = {}, worldRows?: MotionSeamWorldRow[], drawOrderReader?: RootDrawOrderReader): MotionSeamRow[] {
  return readSeamRows(dir, animations, fps, pairs, plant, worldRows, false, drawOrderReader);
}

/** The same stock seam reader, restricted to one canonical setup-only frame. */
export function readMotionRootSetup(dir: string, fps: number, pairs: readonly MotionSeamPair[]): MotionRootSetupRow[] {
  const problems: Problem[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const set = sets[0];
  if (sidecar?.spec !== 'rigc-frames/1' || sets.length !== 1 || set.animation !== null || set.fps !== fps ||
    set.sampled !== 1 || set.written !== 1 || set.stride !== 1 || set.duration !== 0 || typeof set.dir !== 'string' ||
    isAbsolute(set.dir) || set.dir.split(/[\\/]/).includes('..')) {
    problems.push({ code: 'FRAMES_SIDECAR', object: join(dir, 'frames.json'),
      detail: 'requires exactly one stock setup-only set: animation null, sampled/written/stride 1, duration 0, the requested fps and a local directory; unavailable is not zero overlap' });
  }
  refuseIfAny(problems);
  const rows = readSeamRows(dir, ['setup'], fps, pairs, {}, undefined, true);
  for (const row of rows) if (row.drawn !== 1 || (row.banded !== 0 && row.banded !== 1) || row.status !== (row.banded === 1 ? 'read' : 'skip')) {
    problems.push({ code: 'FRAMES_SIDECAR', object: row.pair,
      detail: 'setup seam requires both drawings on its one frame, banded 0/1 and matching skip/read; an absent drawing is not zero overlap' });
  }
  refuseIfAny(problems);
  return rows.map(({ pair, drawn, banded, status }) => ({ pair, drawn, banded, status }));
}

function readSeamRows(dir: string, animations: readonly string[], fps: number, pairs: readonly MotionSeamPair[], plant: MotionSeamPlant = {}, worldRows?: MotionSeamWorldRow[], setup = false, drawOrderReader?: RootDrawOrderReader): MotionSeamRow[] {
  const problems: Problem[] = [];
  const bad = (object: string, detail: string): void => {
    problems.push({ code: 'FRAMES_SIDECAR', object, detail });
  };
  const rows: MotionSeamRow[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  const sets = sidecar !== null && Array.isArray(sidecar.sets) ? sidecar.sets.filter(isRecord) : [];
  const nums = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === 'number');
  const hitOf = (h: unknown): SeamHitRead | null =>
    isRecord(h) && typeof h.index === 'number' && typeof h.px === 'number' && typeof h.cell === 'number' && h.cell > 0 && nums(h.box) && h.box.length === 4 ? { index: h.index, px: h.px, cell: h.cell, box: [h.box[0], h.box[1], h.box[2], h.box[3]] } : null;
  for (const animation of animations) {
    const rawAnimation = setup ? null : animation;
    const set = sets.find((x) => x.animation === rawAnimation);
    if (set === undefined || typeof set.dir !== 'string') {
      bad(join(dir, 'frames.json'), `names no frame set for animation ${JSON.stringify(animation)}; \`rigc render --seam\` over the build writes one per animation`);
      continue;
    }
    const path = join(dir, set.dir, SEAM_READING_FILE);
    const file = readJson(path, problems);
    if (file === null) continue;
    if (file.spec !== SEAM_READING_SPEC) bad(path, `spec is ${JSON.stringify(file.spec)}; "${SEAM_READING_SPEC}" is required`);
    if (file.animation !== rawAnimation) bad(path, `animation is ${JSON.stringify(file.animation)}; ${JSON.stringify(rawAnimation)} is required`);
    if (file.fps !== fps) bad(path, `fps is ${JSON.stringify(file.fps)}; ${fps}, the rate asked for, is required`);
    const read = Array.isArray(file.pairs) ? file.pairs : [];
    if (read.length !== pairs.length) bad(path, `holds ${read.length} pair(s); the ${pairs.length} asked for, in the flag's order, are required`);
    pairs.forEach((want, i) => {
      const p = read[i];
      const at = `${path} pairs[${i}]`;
      if (!isRecord(p) || p.a !== want.a || p.b !== want.b) {
        bad(at, `is ${JSON.stringify(isRecord(p) ? `${String(p.a)}|${String(p.b)}` : p)}; "${want.pair}", the flag's entry ${i}, is required`);
        return;
      }
      if ((p.status !== 'read' && p.status !== 'skip') || typeof p.drawn !== 'number' || typeof p.banded !== 'number' || !nums(p.opens)) {
        bad(at, 'is not { a, b, drawn, banded, status, opens, maxPx, gap, ghost } as rigc-seam/1 writes it');
        return;
      }
      const over = new Map<number, number>();
      let rootWorst: MotionSeamRow['worst'];
      let warnWorst: MotionSeamRow['worst'];
      const rootFrames = new Set<number>();
      const cells: MotionRootCells[] = [];
      const kinds: Record<'gap' | 'ghost', MotionSeamWorldKind> = { gap: { max_px: 0, worst: null }, ghost: { max_px: 0, worst: null } };
      for (const kind of ['gap', 'ghost'] as const) {
        const k = p[kind];
        const frames = isRecord(k) && Array.isArray(k.frames) ? k.frames.map(hitOf) : null;
        if (frames === null || frames.some((h) => h === null)) {
          bad(`${at} ${kind}`, 'is not { frames: [{ index, px, cell, box }…], spans, worst } as rigc-seam/1 writes it');
          return;
        }
        const hits = frames as SeamHitRead[];

        const worst = hits.reduce<MotionSeamHit | null>((best, h) => best === null || h.px > best.px || (h.px === best.px && h.index < best.index) ? h : best, null);
        kinds[kind] = { max_px: worst?.px ?? 0, worst };
        // Existing internal pairs retain their original maximum-kind warning and floor.
        for (const h of hits) if (want.root === undefined && (plant.noFloor === true || openingOverFloor(h))) {
          over.set(h.index, Math.max(over.get(h.index) ?? 0, h.px));
          if (warnWorst === undefined || h.px > warnWorst.px || (h.px === warnWorst.px && h.index < warnWorst.index)) warnWorst = { ...h, kind };
        }
      }
      if (want.root !== undefined && !setup) {
        const partitions = new Map<string, SeamHitRead[]>();
        for (const name of ['gap', 'ghost', 'gapOpen', 'gapCovered', 'ghostA', 'ghostB']) {
          const value = p[name];
          const hits = isRecord(value) && Array.isArray(value.frames) ? value.frames.map(hitOf) : null;
          if (hits === null || hits.some(h => h === null)) { bad(at + ' ' + name, 'requires stock per-frame cell partitions from rig-c >=2.69.0'); return; }
          if (new Set(hits.map(h => h?.index)).size !== hits.length || hits.some(h => h === null || !Number.isSafeInteger(h.index) || h.index < 0 || !Number.isSafeInteger(h.px) || h.px <= 0 || !Number.isFinite(h.cell) || !h.box.every(Number.isFinite) || h.box[2] <= h.box[0] || h.box[3] <= h.box[1])) {
            bad(at + ' ' + name, 'requires unique nonnegative frame indices, positive whole counts and finite boxes'); return;
          }
          if (!isRecord(value) || !Array.isArray(value.frames) || value.frames.some(v => !isRecord(v) || typeof v.time !== 'number' || !Number.isFinite(v.time) || v.time < 0)) {
            bad(at + ' ' + name, 'requires the actual finite stock frame time'); return;
          }
          partitions.set(name, hits as SeamHitRead[]);
        }
        const rawHits = (name: string): SeamHitRead[] => {
          const value = p[name];
          return isRecord(value) && Array.isArray(value.frames) ? value.frames.map(hitOf).filter((h): h is SeamHitRead => h !== null) : [];
        };
        for (const hits of partitions.values()) for (const h of hits) rootFrames.add(h.index);
        for (const index of [...rootFrames].sort((a, b) => a - b)) {
          const hit = (name: string): SeamHitRead | undefined => partitions.get(name)?.find(h => h.index === index);
          const count = (name: string): number => hit(name)?.px ?? 0;
          if (count('gapOpen') + count('gapCovered') !== count('gap') || count('ghostA') + count('ghostB') !== count('ghost')) {
            bad(at + ' frame ' + index, 'gapOpen + gapCovered must equal gap and ghostA + ghostB must equal ghost'); continue;
          }
          const raw = [...rawHits('gap'), ...rawHits('ghost')].find(h => h.index === index);
          const source = ['gap', 'ghost'].flatMap(name => {
            const value = p[name]; return isRecord(value) && Array.isArray(value.frames) ? value.frames.filter(v => isRecord(v) && v.index === index) : [];
          })[0];
          const time = isRecord(source) && typeof source.time === 'number' ? source.time : undefined;
          const coherent = [...partitions].every(([name, hits]) => {
            const h = hits.find(h => h.index === index);
            if (h === undefined) return true;
            const value = p[name];
            const record = isRecord(value) && Array.isArray(value.frames) ? value.frames.find(v => isRecord(v) && v.index === index) : undefined;
            return isRecord(record) && record.time === time && h.cell === raw?.cell;
          });
          if (!coherent) { bad(at + ' frame ' + index, 'all raw and partition hits must share the actual frame time and stock cell size'); continue; }

          if (count('ghost') > 0 && drawOrderReader === undefined) { bad(at + ' frame ' + index, 'resolved per-frame draw-order reader required for ghost ownership'); continue; }
          const under = count('ghost') > 0 ? drawOrderReader?.(want, animation, index, time) ?? null : null;
          const underHit = under === null ? undefined : hit(under === 'a' ? 'ghostA' : 'ghostB');
          // Visibility changes the count, not the existing raw kind's floor.
          // With both kinds contributing, their original raw boxes are united.
          const counted = count('gapOpen') + (underHit?.px ?? 0);
          const bounds = [count('gapOpen') > 0 ? hit('gap') : undefined, underHit === undefined ? undefined : hit('ghost')].filter((h): h is SeamHitRead => h !== undefined);
          const cell = raw?.cell ?? 0;
          const box: MotionSeamHit['box'] | undefined = bounds.length === 0 ? undefined : [Math.min(...bounds.map(h => h.box[0])), Math.min(...bounds.map(h => h.box[1])), Math.max(...bounds.map(h => h.box[2])), Math.max(...bounds.map(h => h.box[3]))];
          const floor = box === undefined ? undefined : Math.round(Math.max(box[2] - box[0], box[3] - box[1]) / cell);
          cells.push({ index, gap: count('gap'), gapOpen: count('gapOpen'), gapCovered: count('gapCovered'), ghostA: count('ghostA'), ghostB: count('ghostB'),
            under, underGhost: underHit?.px ?? 0, overGhost: count('ghost') - (underHit?.px ?? 0), counted,
            ...(box === undefined ? {} : { floor, floor_box: box }) });
          if (box === undefined || raw === undefined) continue;
          const h = { index, px: counted, cell, box };
          if (plant.noFloor === true || openingOverFloor(h)) {
            over.set(index, counted);
            if (rootWorst === undefined || counted > rootWorst.px || (counted === rootWorst.px && index < rootWorst.index)) rootWorst = { ...h, kind: underHit === undefined ? 'gapOpen' : hit('gapOpen') === undefined ? 'underGhost' : 'gapOpen+underGhost' };
          }
        }
      }
      const contact = setup ? undefined : jointContactReading(p.jointContact, want.joints ?? [], set.written ?? set.sampled, at, problems);
      if (contact === null) return;
      worldRows?.push({ ...checkRow('SEAM_OVER_MOTION.worlds.*.rows', 'pair', false, [want.a, want.b]), pair: want.pair, animation, status: p.status, drawn: p.drawn, banded: p.banded, gap: kinds.gap, ghost: kinds.ghost });
      const opens = [...over.keys()].sort((x, y) => x - y);
      rows.push({
        ...checkRow('SEAM_OVER_MOTION.rows', 'pair', motionSeamFinding(want.root !== undefined, p.status, p.banded, opens.length), [want.a, want.b]),
        pair: want.pair,
        animation,
        ...(setup ? {} : { joint_contact: contact === undefined ? undefined : { ...contact, reasons: contact.reasons.map(r => ({ ...r, ...checkRow('SEAM_OVER_MOTION.rows[].joint_contact.reasons', 'pair', false, [want.a, want.b]) })) } }),
        status: p.status,
        drawn: p.drawn,
        banded: p.banded,
        opens,
        px: opens.map((f) => over.get(f) ?? 0),
        max_px: opens.reduce((m, f) => Math.max(m, over.get(f) ?? 0), 0),
        under_floor: (want.root === undefined ? p.opens : [...rootFrames].filter(f => cells.some(c => c.index === f && c.counted > 0))).filter((f) => !over.has(f)),
        ...(rootWorst === undefined ? {} : { worst: rootWorst }),
        ...(warnWorst === undefined || setup ? {} : { worst: warnWorst }),
        ...(want.root === undefined ? {} : { cells: cells.map(r => ({ ...r, ...checkRow('SEAM_OVER_MOTION.rows[].cells', 'pair', false, [want.a, want.b]) })) }),
      });
    });
  }
  refuseIfAny(problems);
  return rows;
}

/** Share the existing non-root warning and active root failure predicates. */
export function motionSeamFinding(root: boolean, status: string, banded: number, opens: number): boolean {
  return opens > 0 && (!root || (status === 'read' && banded > 0));
}

/** Only active proven roots gate gapOpen plus UNDER-owned ghost; existing warnings/floor are unchanged. */
export function motionSeamLine(pairs: MotionSeamPair[], animations: string[], fps: number, rows: MotionSeamRow[], reason?: string, problems: Problem[] = [], unmeasuredRoots: readonly MotionUnmeasuredRoot[] = []): MotionSeamLine {
  const roots = pairs.filter(p => p.root !== undefined);
  const rootNames = new Set(roots.map(p => p.pair));
  const warnings = rows.filter((r) => !rootNames.has(r.pair) && r.opens.length > 0).length;
  const failed = rows.filter(r => rootNames.has(r.pair) && r.status === 'read' && r.banded > 0 && r.opens.length > 0);
  for (const row of failed) {
    const h = row.worst;
    problems.push({ code: 'CHECK_SEAM_OVER_MOTION', object: 'body-root seam "' + row.pair + '" in "' + row.animation + '"',
      detail: h === undefined
        ? 'opens on frames ' + frameRuns(row.opens) + ', max ' + row.max_px + ' cells; no above-floor root hit metadata was returned'
        : h.kind + ' at frame ' + h.index + ' (t = ' + h.index / fps + 's): ' + h.px + ' cells, cell ' + h.cell + ', world box [' + h.box.join(', ') + ']; at most ' + Math.round(Math.max(h.box[2] - h.box[0], h.box[3] - h.box[1]) / h.cell) + ' cells, the unchanged one-cell floor, is required' });
  }
  const missing = roots.flatMap(p => animations.length === 0 ? ['"' + p.pair + '": no animation'] : animations.flatMap(a => {
    const row = rows.find(r => r.pair === p.pair && r.animation === a);
    return row?.status === 'read' && row.banded > 0 ? [] : ['"' + p.pair + '" in "' + a + '": ' + (p.unread ?? (row === undefined ? 'no returned reading' : 'no band on any frame'))];
  }));
  const unmeasured = unmeasuredRoots.map(root => ({ ...root, ...checkRow('SEAM_OVER_MOTION.roots.unmeasured', 'part', false, [root.part]), candidates: [...root.candidates] }));
  const rootReasons = [...missing, ...unmeasured.map(root => 'root pair for ' + root.limb + ': ' + root.reason)];
  const rootGate: MotionSeamLine['roots'] = roots.length === 0 && unmeasured.length === 0 ? undefined : {
    status: failed.length > 0 ? 'FAIL' : rootReasons.length > 0 || reason !== undefined ? 'SKIP' : 'PASS',
    mode: 'gap-open+under-ghost', ghost_owner: 'resolved-draw-order',
    pairs: roots.map(p => p.pair), failed: failed.length,
    ...(rootReasons.length === 0 && reason === undefined ? {} : { reason: unmeasured.length === 0 ? (reason ?? missing.join('; ')) : [reason, ...rootReasons].filter(r => r !== undefined).join('; ') }),
    ...(unmeasured.length === 0 ? {} : { unmeasured }),
  };
  const read = rows.some((r) => r.status === 'read' && r.banded > 0);
  const legacySkipWhy =
    reason ??
    (pairs.length === 0 && unmeasured.length > 0 ? rootGate?.reason : undefined) ??
    (read
      ? undefined
      : pairs.every((p) => p.unread !== undefined)
        ? `no declared pair is read: ${pairs.map((p) => `"${p.pair}" ${String(p.unread)}`).join('; ')}`
        : `rigc read no band on any frame of any declared pair in any animation — nothing measured, which is not a seam that held`);
  // The renderer reader requires one row per animation for every pair with both slots available.
  const partial = pairs.some(p => p.unread !== undefined) || rows.some(r => r.status === 'skip' || r.banded <= 0);
  const status = rootGate?.status === 'FAIL' ? 'FAIL'
    : legacySkipWhy !== undefined ? 'SKIP' : warnings > 0 ? 'WARN' : partial ? 'SKIP' : 'CLEAR';
  return {
    status,
    ...(status === 'SKIP' ? { reason: legacySkipWhy ?? 'one or more declared pair/animation readings are unmeasured' } : {}),
    fps,
    floor: MOTION_SEAM_FLOOR,
    pairs: pairs.map(p => ({ ...p, ...checkRow('SEAM_OVER_MOTION.pairs', 'pair', false, [p.a, p.b]) })),
    animations,
    warnings,
    rows: rows.map(r => {
      const pair = pairs.find(p => p.pair === r.pair);
      const unique = pair !== undefined && pairs.filter(p => p.pair === r.pair).every(p => p.a === pair.a && p.b === pair.b);
      return { ...r, ...checkRow('SEAM_OVER_MOTION.rows', unique ? 'pair' : 'rig', motionSeamFinding(rootNames.has(r.pair), r.status, r.banded, r.opens.length), unique ? [pair.a, pair.b] : []) };
    }),
    ...(rootGate === undefined ? {} : { roots: rootGate }),
  };
}

/** Enrich active non-root WARNs only, using the SAME seam render and raw hit time. */
export function enrichMotionSeamPoses(dir: string, rig: Record<string, unknown>, parts: PartsFile | null, pairs: readonly MotionSeamPair[], rows: MotionSeamRow[]): void {
  const wanted = rows.filter(row => row.opens.length > 0 && pairs.some(pair => pair.pair === row.pair && pair.root === undefined));
  if (wanted.length === 0) return;
  const problems: Problem[] = [];
  const sidecar = readJson(join(dir, 'frames.json'), problems);
  refuseIfAny(problems);
  const sets = Array.isArray(sidecar?.sets) ? sidecar.sets.filter(isRecord) : [];
  // Slots/weights already bind drawn stop links; resolve their ancestry in the same graph rig-c compiles.
  const expanded = Array.isArray(rig.stops) ? (expandStops(rig as unknown as RigcRigSpec, 'rig.json') as unknown as Record<string, unknown>) : rig;
  const bones = (Array.isArray(expanded.bones) ? expanded.bones : []).filter(isRecord);
  const skin = isRecord(rig.skins) && isRecord(rig.skins.default) ? rig.skins.default : {};
  const cache = new Map<string, { geometry: Record<string, unknown>; seam: Record<string, unknown>; cohort: FrameSet; parsed: IdleGeometry }>();
  for (const row of wanted) {
    const h = row.worst;
    if (h === undefined) geometryProblem(row.pair, 'above-floor WARN has no worst raw hit');
    const matches = sets.filter(set => set.animation === row.animation);
    const set = matches[0];
    if (matches.length !== 1 || typeof set.dir !== 'string' || isAbsolute(set.dir) || set.dir.split(/[\\/]/).includes('..')) geometryProblem(row.animation, 'one local same-animation frame set required for WARN pose');
    let data = cache.get(row.animation);
    if (data === undefined) {
      const geometry = readJson(join(dir, String(set.dir), GEOMETRY_FILE), problems);
      const seam = readJson(join(dir, String(set.dir), SEAM_READING_FILE), problems);
      refuseIfAny(problems);
      if (geometry === null || seam === null || !Array.isArray(geometry.frames) || geometry.frames.length !== set.written) geometryProblem(row.animation, 'stock seam geometry frame count differs from frames.json');
      const cohort = readFrameSet(join(dir, String(set.dir)));
      const parsed = readGeometry(join(dir, String(set.dir), GEOMETRY_FILE), cohort.written);
      if (parsed === null) geometryProblem(row.animation, 'same-render geometry is missing');
      data = { geometry, seam, cohort, parsed };
      cache.set(row.animation, data);
    }
    const rawPairs = Array.isArray(data.seam.pairs) ? data.seam.pairs.filter(isRecord) : [];
    const pair = pairs.find(p => p.pair === row.pair);
    const raw = rawPairs.find(p => p.a === pair?.a && p.b === pair?.b);
    const kind = raw?.[h.kind];
    const hits = isRecord(kind) && Array.isArray(kind.frames) ? kind.frames.filter(isRecord) : [];
    const hitsAt = hits.filter(hit => hit.index === h.index && hit.px === h.px && hit.cell === h.cell && JSON.stringify(hit.box) === JSON.stringify(h.box));
    const time = hitsAt[0]?.time;
    if (hitsAt.length !== 1 || typeof time !== 'number' || !Number.isFinite(time)) geometryProblem(row.pair, 'one matching worst raw hit with actual finite time required');
    const rawFrames = (data.geometry.frames as unknown[]).filter(isRecord);
    const frame = rawFrames.find(f => f.index === h.index);
    const shown = Array.isArray(frame?.attachments) ? frame.attachments.filter(isRecord) : [];
    const carriers = new Set<string>();
    for (const name of [pair?.a, pair?.b]) {
      const active = shown.filter(a => a.slot === name);
      const onValue = typeof name === 'string' ? skin[name] : undefined;
      const on = isRecord(onValue) ? onValue : {};
      const attachment = active.length === 1 && typeof active[0].attachment === 'string' ? on[active[0].attachment] : undefined;
      if (!isRecord(attachment)) geometryProblem(row.pair, `slot "${String(name)}": active default-skin drawing unavailable at worst frame`);
      if (Array.isArray(attachment.weights)) {
        const weights = attachment.weights.flatMap(v => Array.isArray(v) ? v.filter(isRecord) : []);
        for (const w of weights) if (typeof w.bone === 'string' && typeof w.weight === 'number' && w.weight > 0) carriers.add(w.bone);
      } else {
        const slot = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).find(sl => sl.name === name);
        if (typeof slot?.bone !== 'string') geometryProblem(row.pair, `slot "${String(name)}": no declared bone`);
        carriers.add(slot.bone);
      }
    }
    if (carriers.size === 0) geometryProblem(row.pair, 'no positive-weight or rigid carrier at worst frame');
    const ancestry = new Set<string>();
    for (const carrier of carriers) {
      const seen = new Set<string>();
      let next: string | undefined = carrier;
      while (next !== undefined) {
        if (seen.has(next)) geometryProblem(row.pair, `cycle in carrier path at "${next}"`);
        seen.add(next);
        ancestry.add(next);
        const named = bones.filter(b => b.name === next);
        if (named.length !== 1) geometryProblem(row.pair, `carrier "${next}": one declared bone required`);
        next = typeof named[0].parent === 'string' ? named[0].parent : undefined;
      }
    }
    const joints = bones.filter(b => typeof b.name === 'string' && ancestry.has(b.name)).map(b => {
      const ranges = parts?.parts.flatMap(p => {
        const limb = p.limb;
        return limb !== undefined && limb.bone === b.name && limb.range !== undefined ? [limb.range] : [];
      }) ?? [];
      return { bone: String(b.name), parent: typeof b.parent === 'string' ? b.parent : null,
        inherit: typeof b.inherit === 'string' ? b.inherit : 'normal', ...seamStaticRange(ranges) };
    });
    for (const joint of joints) {
      const track = boneTrackOf(data.parsed, join(dir, String(set.dir), GEOMETRY_FILE), data.cohort, joint.bone);
      if (typeof track === 'string') geometryProblem(row.pair, track);
    }
    row.pose_at_worst = seamPoseFrame(data.geometry, row.animation, h.index, time, data.cohort, joints);
  }
}

/** One informational line per observed pair/animation; missing readings are named SKIP. */
export function motionJointContactLines(line: MotionSeamLine): string[] {
  if (line.rows.length === 0) return ['JOINT_CONTACT: SKIP — ' + (line.reason ?? 'no sampled pair/animation reading')];
  const lines = line.rows.map(row => {
    const c = row.joint_contact;
    const head = 'JOINT_CONTACT: "' + row.pair + '" in "' + row.animation + '"';
    if (c === undefined || c.status === 'SKIP') return head + ': SKIP — ' + (c?.reason ?? 'no contact observation');
    return head + ', joint ' + (c.joints.length === 0 ? 'unavailable' : c.joints.map(n => JSON.stringify(n)).join(', ')) +
      ': joined ' + c.joined + ', separated ' + c.separated + ', unavailable ' + c.unavailable + ' frame(s)' +
      (c.reasons.length === 0 ? '' : '; ' + c.reasons.map(r => r.reason + (r.frames === undefined ? '' : ' on frames ' + frameRuns(r.frames))).join('; ')) + '; report only';
  });
  for (const pair of line.pairs) if (!line.rows.some(row => row.pair === pair.pair)) lines.push('JOINT_CONTACT: "' + pair.pair + '": SKIP — ' + (pair.unread ?? line.reason ?? 'no sampled animation'));
  return lines;
}

/** One warning as the console prints it (issue #493's form, the floor's clause after it). */
export function motionSeamWarnText(r: MotionSeamRow): string {
  const pose = r.pose_at_worst;
  const evidence = pose === undefined ? '' : `; worst frame ${pose.index} (t = ${pose.time}s), ${pose.joints.map(j => `bone "${j.bone}" parent ${JSON.stringify(j.parent)} world ${j.world_x_axis_degrees === null ? 'unavailable' : round3(j.world_x_axis_degrees) + 'deg'}; relative setup axis ${j.parent_relative_setup_axis_delta_degrees_mod360 === null ? 'unavailable' : round3(j.parent_relative_setup_axis_delta_degrees_mod360) + 'deg modulo360'}, static range ${JSON.stringify(j.static_range)} (${j.comparison}${j.reason === undefined ? '' : ': ' + j.reason})`).join(' | ')}`;
  return `WARN seam "${r.pair}" opens on ${r.opens.length} frame(s) ${frameRuns(r.opens)} max ${r.max_px} px in "${r.animation}" — over the one-cell floor${r.under_floor.length === 0 ? '' : `, ${r.under_floor.length} more frame(s) one cell thick not reported`}${evidence}`;
}
