import { type Problem, refuseIfAny } from './errors.ts';
import type { MotionSeamDeclaration } from './motionseams.ts';
import type { LimbRecord, PartRecord, PartsFile } from './parts.ts';
import { TURN_BONE, turnConstraintName } from './turn-model.ts';
import { PLACEMENT_BONE_NAME, isRecord } from './check-motion-frames.ts';
import { rigTurnTwin } from './check-motion-limbs.ts';
import type { MotionSeamPair, MotionRootSetupRow, MotionUnmeasuredRoot, MotionSeamSelection } from './check-motion-cells-model.ts';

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
    if (!Array.isArray(rows) || rows.length !== candidates.length) {
      bad('body-root setup reading', 'requires one stock setup-only seam row per eligible candidate; found ' + (rows === undefined ? 'no reader' : Array.isArray(rows) ? rows.length : 'no row array') + ', required ' + candidates.length + '; unavailable is not zero overlap');
    } else {
      for (const candidate of candidates) {
        const matches = rows.filter((row: unknown, index): row is Record<string, unknown> =>
          Object.hasOwn(rows, index) && isRecord(row) && Object.hasOwn(row, 'pair') && row.pair === candidate.pair);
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
  const skins = Object.hasOwn(rig, 'skins') ? rig.skins : undefined;
  const skin = isRecord(skins) && Object.hasOwn(skins, 'default') && isRecord(skins.default) ? skins.default : {};
  const binding = (part: PartRecord): Record<string, unknown> | null => {
    const matches = slots.filter(s => s.name === part.name);
    const on = Object.hasOwn(skin, part.name) ? skin[part.name] : undefined;
    const slot = matches.length === 1 ? matches[0] : null;
    const attachment = slot !== null && typeof slot.attachment === 'string' && isRecord(on) && Object.hasOwn(on, slot.attachment) ? on[slot.attachment] : undefined;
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
    const targetNames = constraint.bones;
    if (!keys(constraint, ['type', 'name', 'bones', 'source', 'localSource', 'additive', 'properties']) ||
        constraint.type !== 'transform' || constraint.source !== turnBone ||
        constraint.localSource !== true || constraint.additive !== true || !Array.isArray(targetNames) ||
        targetNames.length === 0 || [...targetNames.keys()].some(index => !Object.hasOwn(targetNames, index) || typeof targetNames[index] !== 'string') ||
        new Set(targetNames).size !== targetNames.length || !targetNames.includes(twin)) return false;
    // Every target belongs to this part's generated row, even on a multi-bone body mesh.
    if (!targetNames.every(name => {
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
