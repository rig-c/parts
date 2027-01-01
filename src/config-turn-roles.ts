import { type Check, type Json, isPlainObject, isRecordKey, show } from './config-check.ts';
import { checkBoundaryDepths, checkCounter, checkGridField, checkUnitDepthsField, type TurnReaders } from './config-turn-fields.ts';
import type { turnBindingChecks } from './config-turn-bindings.ts';
import {
  BODYSHIFT_BONE, BODY_REAR_SHIFT_BONE, BODY_TURN_ROLES, BODY_YAW_DIAL_BONE, FACESHIFT_BONE, PITCH_DIAL_BONE,
  REAR_SHIFT_BONE, TURN_ROLES, YAW_DIAL_BONE, turnSurfaceBone, turnUnitBone,
} from './turn-model.ts';

type TurnRolesContext = {
  c: Check;
  attached: ReadonlySet<string>;
  bones: ReadonlySet<string>;
  meshParts: ReadonlySet<string>;
  bindings: ReturnType<typeof turnBindingChecks>;
};

export function checkHeadRoles(
  { c, attached, bones, meshParts, bindings }: TurnRolesContext,
  at: string,
  r: Json,
  parts: readonly string[],
): void {
  const { checkSurfaceMeshMode, meshBoundBones, headSubtreeRoot, canCarryHeadUnitBone } = bindings;
  if (!isPlainObject(r) || Object.keys(r).length === 0) {
    c.fail('CONFIG_FIELD_TYPE', `${at}.roles`, `is ${show(r)}; a non-empty object of part name -> ("surface" | "unit" | "rear" | "counter") is required`);
  } else {
    const surfaceParts: string[] = [];
    const unitMeshParts: string[] = [];
    const earParts: string[] = [];
    let hasCounter = false;
    const headUnitRootOwner = new Map<string, { part: string; bone: string }>();
    for (const [part, role] of Object.entries(r)) {
      if (isRecordKey(part)) continue;
      if (!attached.has(part)) {
        c.fail('CONFIG_NAME_RESOLVES', `${at}.roles.${part}`, `names "${part}", which neither config.meshes nor config.regions attaches; a part the rig draws is required`);
      }
      if (typeof role !== 'string' || !(TURN_ROLES as readonly string[]).includes(role)) {
        c.fail('CONFIG_TURN_ROLE_UNKNOWN', `${at}.roles.${part}`, `is ${show(role)}; expected one of ${TURN_ROLES.map((x) => `"${x}"`).join(', ')}`);
      } else {
        if (role === 'surface') {
          surfaceParts.push(part);
          checkSurfaceMeshMode(part, `${at}.roles.${part}`, role);
        } else if (role === 'counter') {
          hasCounter = true;
          const roleAt = `${at}.roles.${part}`;
          if (!meshParts.has(part)) {
            c.fail('CONFIG_TURN_COUNTER_MESH', roleAt, `declares "${part}" as "counter"; a weighted mesh is required`);
          } else {
            checkSurfaceMeshMode(part, roleAt, role);
          }
        }
        if (role === 'unit') {
          if (part === 'ear_r' || part === 'ear_l') earParts.push(part);
          if (meshParts.has(part)) {
            unitMeshParts.push(part);
            if (bones.has('head')) {
              const bound = meshBoundBones(part);
              const uncarried = bound.filter((b) => !canCarryHeadUnitBone(b));
              if (bound.length > 0 && uncarried.length > 0) {
                c.fail(
                  'CONFIG_TURN_UNIT_MESH_BONES',
                  `${at}.roles.${part}`,
                  `declares "${part}" as "unit", and config.meshes.${part} binds bone(s) ${uncarried.map((b) => `"${b}"`).join(', ')} outside the "head" subtree, which cannot be carried by "${turnUnitBone(part)}" under "${FACESHIFT_BONE}"; bind a head "unit" mesh only to "head" or bones and chains under "head"`,
                );
              }
              const reportedRoots = new Set<string>();
              for (const b of bound) {
                if (b === 'head') continue;
                const rootBone = headSubtreeRoot(b);
                if (rootBone === null) continue;
                const owner = headUnitRootOwner.get(rootBone);
                if (owner !== undefined && owner.part !== part) {
                  if (!reportedRoots.has(rootBone)) {
                    reportedRoots.add(rootBone);
                    const sharedDetail =
                      owner.bone === b
                        ? `bone "${b}"${b === rootBone ? '' : ` (under "${rootBone}")`}`
                        : `chain root "${rootBone}" ("${owner.part}" binds "${owner.bone}", "${part}" binds "${b}")`;
                    c.fail(
                      'CONFIG_TURN_UNIT_MESH_BONES',
                      `${at}.roles.${part}`,
                      `declares "${part}" as "unit", and config.meshes.${part} shares ${sharedDetail} with "unit" mesh "${owner.part}" (${at}.roles.${owner.part}); each "unit" mesh reparents its bound chain root under its own "<part>_unit" carrier, so two "unit" meshes cannot share a bone or chain under "head"`,
                    );
                  }
                } else if (owner === undefined) {
                  headUnitRootOwner.set(rootBone, { part, bone: b });
                }
              }
            }
          }
        }
      }
    }
    if (surfaceParts.length === 0 && !hasCounter) {
      c.fail('CONFIG_TURN_SURFACE_REQUIRED', `${at}.roles`, 'declares no part with role "surface" or "counter"; 2.5D head turn requires a surface part (such as "face") or a weighted counter mesh');
    }
    for (const ear of earParts) {
      const earIdx = parts.indexOf(ear);
      for (const surf of surfaceParts.filter((p) => p === 'face')) {
        const surfIdx = parts.indexOf(surf);
        if (earIdx !== -1 && surfIdx !== -1 && earIdx > surfIdx) {
          c.fail(
            'CONFIG_TURN_EAR_DRAW_ORDER',
            `${at}.roles.${ear}`,
            `draws "${ear}" (plan index ${earIdx}) after surface part "${surf}" (plan index ${surfIdx}); place "${ear}" before "${surf}" in config.assemble.plan so the ear is occluded behind the face`,
          );
        }
      }
    }
    if (!bones.has('head')) {
      c.fail('CONFIG_TURN_HEAD_BONE', `${at}.roles`, 'requires a declared "head" bone in config.bones to parent the 2.5D turn carriers');
    }
    for (const reserved of [FACESHIFT_BONE, REAR_SHIFT_BONE, ...surfaceParts.filter((p) => !meshParts.has(p)).map(turnSurfaceBone), ...unitMeshParts.map(turnUnitBone)]) {
      if (bones.has(reserved)) {
        c.fail('CONFIG_TURN_BONE_FREE', `bone "${reserved}"`, `is a carrier bone the rig stage adds under head for config.turn.roles, and config.bones already declares a bone of that name; rename it`);
      }
    }
  }
}

export function checkBodyRoles(
  { c, attached, bones, meshParts, bindings }: TurnRolesContext,
  read: TurnReaders,
  bAt: string,
  body: Json,
  pivot: number | null,
  declaredSliders: ReadonlySet<string>,
): void {
  const { checkSurfaceMeshMode, meshBoundBones, bodySubtreeRoot, canCarryBodyUnitBone } = bindings;
  const bo = read.body(c, bAt, body);
  if (bo === null) return;
  if ('boundaryDepths' in bo) checkBoundaryDepths(read, c, attached, `${bAt}.boundaryDepths`, bo.boundaryDepths, bo.roles);
  if ('pivot' in bo) {
    c.number(`${bAt}.pivot`, bo.pivot);
  } else if (pivot === null) {
    c.fail('CONFIG_FIELD_PRESENT', `${bAt}.pivot`, 'is absent and required when config.turn.pivot is not declared');
  }
  checkCounter(c, bAt, bo);
  if ('grid' in bo) checkGridField(c, attached, `${bAt}.grid`, bo.grid);
  if ('unitDepths' in bo) checkUnitDepthsField(c, attached, bones, `${bAt}.unitDepths`, bo.unitDepths);
  if ('bone' in bo) {
    if (c.string(`${bAt}.bone`, bo.bone) && !bones.has(bo.bone as string)) {
      c.fail('CONFIG_NAME_RESOLVES', `${bAt}.bone`, `names "${bo.bone}", which config.bones does not declare`);
    }
  } else if (!bones.has('chest') && !bones.has('hip')) {
    c.fail('CONFIG_TURN_HEAD_BONE', `${bAt}.roles`, 'requires a declared "chest" or "hip" bone (or config.turn.body.bone) in config.bones to parent the 2.5D body turn carriers');
  }
  let sliderName = BODY_YAW_DIAL_BONE;
  if ('slider' in bo) {
    if (c.string(`${bAt}.slider`, bo.slider)) sliderName = bo.slider as string;
  }
  const headSliders = new Set(['yaw', 'pitch', YAW_DIAL_BONE, PITCH_DIAL_BONE]);
  if (declaredSliders.has(sliderName) || headSliders.has(sliderName)) {
    c.fail(
      'CONFIG_TURN_SLIDER_NAME_FREE',
      `${bAt}.slider`,
      `is "${sliderName}", which collides with an existing slider constraint "${sliderName}"; choose a distinct slider name`,
    );
  }
  if (bones.has(sliderName)) {
    c.fail(
      'CONFIG_TURN_BONE_FREE',
      `bone "${sliderName}"`,
      `is the dial bone the rig stage adds under root for config.turn.body, and config.bones already declares a bone of that name; rename it`,
    );
  }
  const br = bo.roles;
  if (!isPlainObject(br) || Object.keys(br).length === 0) {
    c.fail('CONFIG_FIELD_TYPE', `${bAt}.roles`, `is ${show(br)}; a non-empty object of part name -> ("surface" | "unit" | "rear") is required`);
  } else {
    const bodySurfaceParts: string[] = [];
    const bodyUnitMeshParts: string[] = [];
    const bodyRoot = typeof bo.bone === 'string' && bones.has(bo.bone) ? bo.bone : bones.has('chest') ? 'chest' : 'hip';
    const torsoRoots = new Set<string>([bodyRoot, 'chest', 'hip']);
    const headExclusion = new Set<string>(['head', 'neck']);
    const bodyUnitRootOwner = new Map<string, { part: string; bone: string }>();
    for (const [part, role] of Object.entries(br)) {
      if (isRecordKey(part)) continue;
      if (!attached.has(part)) {
        c.fail('CONFIG_NAME_RESOLVES', `${bAt}.roles.${part}`, `names "${part}", which neither config.meshes nor config.regions attaches; a part the rig draws is required`);
      }
      if (typeof role !== 'string' || !(BODY_TURN_ROLES as readonly string[]).includes(role)) {
        c.fail('CONFIG_TURN_ROLE_UNKNOWN', `${bAt}.roles.${part}`, `is ${show(role)}; expected one of ${BODY_TURN_ROLES.map((x) => `"${x}"`).join(', ')}`);
      } else if (role === 'surface') {
        bodySurfaceParts.push(part);
        checkSurfaceMeshMode(part, `${bAt}.roles.${part}`, role);
      } else if (role === 'unit' && meshParts.has(part)) {
        bodyUnitMeshParts.push(part);
        if (bones.has(bodyRoot)) {
          const bound = meshBoundBones(part);
          const uncarried = bound.filter((b) => !canCarryBodyUnitBone(b, torsoRoots, headExclusion));
          if (bound.length > 0 && uncarried.length > 0) {
            c.fail(
              'CONFIG_TURN_UNIT_MESH_BONES',
              `${bAt}.roles.${part}`,
              `declares "${part}" as "unit", and config.meshes.${part} binds bone(s) ${uncarried.map((b) => `"${b}"`).join(', ')} outside the "${bodyRoot}" torso subtree, which cannot be carried by "${turnUnitBone(part)}" under "${BODYSHIFT_BONE}"; bind a body "unit" mesh only to the torso root or bones and chains under it`,
            );
          }
          const reportedRoots = new Set<string>();
          for (const b of bound) {
            if (torsoRoots.has(b)) continue;
            const rootBone = bodySubtreeRoot(b, torsoRoots, headExclusion);
            if (rootBone === null) continue;
            const owner = bodyUnitRootOwner.get(rootBone);
            if (owner !== undefined && owner.part !== part) {
              if (!reportedRoots.has(rootBone)) {
                reportedRoots.add(rootBone);
                const sharedDetail =
                  owner.bone === b
                    ? `bone "${b}"${b === rootBone ? '' : ` (under "${rootBone}")`}`
                    : `chain root "${rootBone}" ("${owner.part}" binds "${owner.bone}", "${part}" binds "${b}")`;
                c.fail(
                  'CONFIG_TURN_UNIT_MESH_BONES',
                  `${bAt}.roles.${part}`,
                  `declares "${part}" as "unit", and config.meshes.${part} shares ${sharedDetail} with "unit" mesh "${owner.part}" (${bAt}.roles.${owner.part}); each "unit" mesh reparents its bound chain root under its own "<part>_unit" carrier, so two "unit" meshes cannot share a bone or chain under "${bodyRoot}"`,
                );
              }
            } else if (owner === undefined) {
              bodyUnitRootOwner.set(rootBone, { part, bone: b });
            }
          }
        }
      }
    }
    if (bodySurfaceParts.length === 0) {
      c.fail('CONFIG_TURN_SURFACE_REQUIRED', `${bAt}.roles`, 'declares no part with role "surface"; at least one surface part is required for 2.5D body turn');
    }
    for (const reserved of [BODYSHIFT_BONE, BODY_REAR_SHIFT_BONE, ...bodySurfaceParts.filter((p) => !meshParts.has(p)).map(turnSurfaceBone), ...bodyUnitMeshParts.map(turnUnitBone)]) {
      if (bones.has(reserved)) {
        c.fail('CONFIG_TURN_BONE_FREE', `bone "${reserved}"`, `is a carrier bone the rig stage adds for config.turn.body.roles, and config.bones already declares a bone of that name; rename it`);
      }
    }
  }
}
