import { isSceneBoneProperty } from './sceneclips.ts';
import type { Problem } from './errors.ts';
import { type RequirementsFile, type TargetRef, finite, isRecord } from './requirements-schema.ts';
import { safeDirName, bonesOf, constraintsOf, animationsOf, transformDrives, TRANSLATE_PROPERTIES, meshAttachmentsOf } from './requirements-poses.ts';

/** Direct callers can supply holes or inherited rows that JSON cannot encode. Preserve the original index in each refusal. */
export function* declaredRows<T>(rows: readonly T[], field: string, problems: Problem[]): Generator<[number, T]> {
  for (let i = 0; i < rows.length; i++) {
    if (!Object.hasOwn(rows, i) || !isRecord(rows[i])) {
      problems.push({ code: 'REQUIREMENTS_FIELD', object: `${field}[${i}]`, detail: 'has no declared record; an explicit object is required at each index' });
    } else yield [i, rows[i]];
  }
}

export function resolveMotionReferences(file: RequirementsFile, rig: Record<string, unknown>, motion: Record<string, unknown>, rootBone: string, problems: Problem[]): void {
  const unresolved = (object: string, detail: string): void => {
    problems.push({ code: 'REQUIREMENTS_RESOLVES', object, detail });
  };
  const slots = (Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).map(s => s.name);
  const bones = bonesOf(rig);
  const boneNames = bones.map((b) => b.name).filter((n): n is string => typeof n === 'string');
  const anims = animationsOf(motion);
  const animNames = Object.keys(anims);
  const listed = (xs: readonly string[]): string => (xs.length === 0 ? 'none' : xs.map((x) => `"${x}"`).join(', '));
  const animation = (object: string, a: string): boolean => {
    if (!Object.hasOwn(anims, a) || !isRecord(anims[a])) {
      unresolved(object, `names animation "${a}", which motion.json does not declare; it declares ${listed(animNames)}`);
      return false;
    }
    if (!safeDirName(a) || !a.isWellFormed()) {
      unresolved(object, `names animation ${JSON.stringify(a)}, whose name cannot name the directory its frames are written into (well-formed Unicode, no NUL, "/", "\\", ".", "..")`);
      return false;
    }
    return true;
  };
  const bone = (object: string, b: string): boolean => {
    if (boneNames.includes(b)) return true;
    unresolved(object, `names bone "${b}", which rig.json does not declare; it declares ${listed(boneNames)}`);
    return false;
  };
  const target = (object: string, t: TargetRef): void => {
    if ('bone' in t) bone(`${object} target`, t.bone);
  };
  for (const j of file.fixed_skeleton?.joints ?? []) bone(`fixed_skeleton joint "${j.name}"`, j.bone);
  const measured = new Set<string>();
  for (const [, r] of declaredRows(file.requirements, 'requirements', problems)) {
    measured.add(r.animation);
    const object = `requirement "${r.name}" (${r.kind})`;
    animation(object, r.animation);
    if (r.kind === 'contact') {
      bone(object, r.bone);
      target(object, r.target);
    } else if (r.kind === 'aim') {
      bone(object, r.bone);
      target(object, r.target);
    } else if (r.kind === 'range') bone(object, r.bone);
    else if (r.kind === 'seam') {
      for (const [field, name] of [['part', r.part], ['neighbour', r.neighbour]] as const) {
        if (!slots.includes(name)) unresolved(object, `names ${field} "${name}", which rig.json declares no slot for; a part is drawn by the slot of its name`);
      }
    } else if (r.kind === 'follow') {
      bone(object, r.bone);
      const c = constraintsOf(rig).find((x) => x.name === r.constraint && x.type === r.constraint_type);
      if (c === undefined) {
        const declared = constraintsOf(rig)
          .filter((x) => x.type === 'ik' || x.type === 'transform')
          .map((x) => `${String(x.type)} "${String(x.name)}"`);
        unresolved(object, `names ${r.constraint_type} constraint "${r.constraint}", which rig.json does not declare; it declares ${declared.length === 0 ? 'no ik or transform constraint' : declared.join(', ')}`);
        continue;
      }
      const constrained = (Array.isArray(c.bones) ? c.bones : []).filter((b): b is string => typeof b === 'string');
      if (!constrained.includes(r.bone)) {
        problems.push({ code: 'REQUIREMENTS_CONSTRAINT_DRIVES', object, detail: `names bone "${r.bone}", which ${r.constraint_type} constraint "${r.constraint}" does not constrain (its bones: ${listed(constrained)}); a follow measures what the constraint asks of one of its own bones` });
      }
      if (r.constraint_type === 'ik' && r.property !== 'rotate') {
        problems.push({ code: 'REQUIREMENTS_CONSTRAINT_DRIVES', object, detail: `names property "${r.property}" of ik constraint "${r.constraint}"; an ik drives rotate only` });
      }
      if (r.constraint_type === 'transform') {
        const drives = transformDrives(c);
        const ok = r.property === 'rotate' ? drives.has('rotate') : drives.has('x') || drives.has('y');
        if (!ok) {
          problems.push({
            code: 'REQUIREMENTS_CONSTRAINT_DRIVES',
            object,
            detail: `names property "${r.property}" of transform constraint "${r.constraint}", whose properties drive ${listed([...drives].sort())}; ${r.property === 'rotate' ? 'a "to" naming rotate' : 'a "to" naming x or y'} is required — a mix is read only for a property the constraint drives`,
          });
        }
      }
    } else {
      if (!slots.includes(r.slot)) {
        unresolved(object, `names slot "${r.slot}", which rig.json does not declare`);
        continue;
      }
      const meshes = meshAttachmentsOf(rig, r.slot);
      if (typeof meshes === 'string') problems.push({ code: 'REQUIREMENTS_RESOLVES', object, detail: meshes });
      else if (!meshes.includes(r.attachment)) unresolved(object, `names mesh attachment "${r.attachment}" on slot "${r.slot}", which no skin in rig.json declares; its mesh attachments are ${listed(meshes)}`);
    }
  }

  // Issues #320, #333: each declared fold names a slot that holds a mesh and an animation motion.json declares — the idle
  // included, since ANIMATIONS_DO_NOT_FOLD reads every animation.
  for (const [i, m] of declaredRows(file.may_fold, 'may_fold', problems)) {
    const object = `may_fold[${i}] (slot "${m.slot}", animation "${m.animation}")`;
    if (!Object.hasOwn(anims, m.animation) || !isRecord(anims[m.animation])) unresolved(object, `names animation "${m.animation}", which motion.json does not declare; it declares ${listed(animNames)}`);
    if (!slots.includes(m.slot)) {
      unresolved(object, `names slot "${m.slot}", which rig.json does not declare`);
      continue;
    }
    const meshes = meshAttachmentsOf(rig, m.slot);
    if (typeof meshes === 'string') problems.push({ code: 'REQUIREMENTS_RESOLVES', object, detail: meshes });
    else if (meshes.length === 0) problems.push({ code: 'REQUIREMENTS_MAY_FOLD', object, detail: `names slot "${m.slot}", which no skin in rig.json gives a mesh attachment; a region is one quad and cannot fold, so declaring it excepts nothing` });
  }

  const groups = isRecord(motion.groups) ? motion.groups : {};
  const membersOf = (name: unknown): unknown[] => {
    const members = typeof name === 'string' && Object.hasOwn(groups, name) ? groups[name] : undefined;
    return Array.isArray(members) ? members : [];
  };
  const root = bones.find((b) => b.name === rootBone);
  const placed = new Set<string>();
  for (const [i, t] of declaredRows(file.targets, 'targets', problems)) {
    const object = `targets[${i}] (bone "${t.bone}", animation ${JSON.stringify(t.animation)})`;
    const okBone = bone(object, t.bone);
    const okAnim = animation(object, t.animation);
    const key = `${t.bone}\u0000${t.animation}`;
    if (placed.has(key)) problems.push({ code: 'REQUIREMENTS_TARGET', object, detail: 'places the same bone for the same animation as an earlier target; one placement per bone and animation is required' });
    placed.add(key);
    if (okAnim && !measured.has(t.animation)) problems.push({ code: 'REQUIREMENTS_TARGET', object, detail: `no requirement is measured over animation "${t.animation}", so the placement would move nothing that is read` });
    if (!okBone) continue;
    const b = bones.find((x) => x.name === t.bone) as Record<string, unknown>;
    if (t.bone === rootBone) problems.push({ code: 'REQUIREMENTS_TARGET_PARENT', object, detail: `is the root; a scene target is a bone whose parent is the root "${rootBone}"` });
    else if (b.parent !== rootBone) {
      problems.push({ code: 'REQUIREMENTS_TARGET_PARENT', object, detail: `has parent ${JSON.stringify(b.parent)}; the root "${rootBone}" is required — a stage point is not a local offset under a moving parent` });
    }
    const rest: Record<string, number> = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, shearX: 0, shearY: 0 };
    const off = root === undefined ? [] : Object.keys(rest).filter((k) => k in root && root[k] !== rest[k]);
    if (off.length > 0) {
      problems.push({ code: 'REQUIREMENTS_TARGET_PARENT', object, detail: `the root "${rootBone}" is not at rest at the origin (${off.map((k) => `${k} ${JSON.stringify(root?.[k])}`).join(', ')}); a stage point is placed as a root-local position only under a root at rest` });
    }
    if (!okAnim) continue;
    const a = anims[t.animation] as Record<string, unknown>;
    const tracks = (Array.isArray(a.tracks) ? a.tracks : []).filter(isRecord);
    // A slot or physics group may share the root's name. Only a bone timeline moves its frame.
    const keysRoot = tracks.some(tr => tr.bone === rootBone ||
      (typeof tr.property === 'string' && isSceneBoneProperty(tr.property) && membersOf(tr.group).includes(rootBone)));
    if (keysRoot) {
      problems.push({ code: 'REQUIREMENTS_TARGET_PARENT', object, detail: `animation "${t.animation}" keys the root "${rootBone}"; a stage point is placed as a root-local position only under a root the animation does not move` });
    }
    for (const tr of tracks) {
      if (typeof tr.group !== 'string' || !TRANSLATE_PROPERTIES.includes(String(tr.property))) continue;
      if (membersOf(tr.group).includes(t.bone)) {
        problems.push({ code: 'REQUIREMENTS_TARGET', object, detail: `animation "${t.animation}" moves it by group "${tr.group}" ${String(tr.property)}; a placed target's translation is the scene's, so a group track over it is required not to key it` });
      }
    }
    const duration = a.duration;
    if (!Array.isArray(t.points) || t.points.length === 0) {
      problems.push({ code: 'REQUIREMENTS_TARGET', object, detail: 'has no points; a fixed stage point or at least one timed point is required' });
      continue;
    }
    let previous: number | undefined;
    for (const [j, p] of declaredRows(t.points, `targets[${i}].points`, problems)) {
      if (!finite(p.x) || !finite(p.y) || (p.t === null ? t.points.length !== 1 : !finite(p.t) || (previous !== undefined && p.t <= previous))) {
        problems.push({ code: 'REQUIREMENTS_TARGET', object: `${object} points[${j}]`, detail: `has x=${p.x}, y=${p.y}, t=${p.t}; finite coordinates and either one fixed point or strictly increasing finite times are required` });
        continue;
      }
      if (p.t === null) continue;
      previous = p.t;
      if (finite(duration) && (p.t < 0 || p.t > duration)) problems.push({ code: 'REQUIREMENTS_TARGET', object, detail: `has a key at t = ${p.t}s; animation "${t.animation}" runs from 0 to ${duration}s, and a key inside it is required` });
    }
  }
}
