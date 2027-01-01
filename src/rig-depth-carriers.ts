import type { CharacterConfig } from './config.ts';
import { type BoneTransform, normaliseDegrees, toBoneLocal, toWorld } from './coords.ts';
import { CONTROL_SUFFIX } from './motion.ts';
import type { PartsFile } from './parts.ts';
import { BODY_REAR_SHIFT_BONE, BODY_YAW_DIAL_BONE, BODYSHIFT_BONE, FACESHIFT_BONE, PITCH_DIAL_BONE, REAR_SHIFT_BONE, resolveTurnGrid, TURN_GRID_MAX_TRIANGLES_TOTAL, turnSurfaceBone, turnUnitBone, YAW_DIAL_BONE } from './turn.ts';
import { type RigBone, type RigSpec, STILL_SUFFIX } from './rig-model.ts';
import { places, orderParentsFirst, type setupFrames } from './rig-frames.ts';
import type { ReportRigProblem } from './rig-base-attachments.ts';
import type { resolveRigInputs } from './rig-inputs.ts';

/** Rebind setup slots and weights to the carriers used by the generated 2.5D turn. */
export function bindDepthCarriers(
  cfg: CharacterConfig,
  parts: PartsFile,
  { bones, world, turn, spineX, spineY }: ReturnType<typeof setupFrames>,
  finalSlots: RigSpec['slots'],
  skin: RigSpec['skins']['default'],
  stills: ReturnType<typeof resolveRigInputs>['stills'],
  fail: ReportRigProblem,
  { rootBone: ROOT_BONE, regionBone }: {
    rootBone: typeof import('./config.ts').ROOT_BONE;
    regionBone: typeof import('./config.ts').regionBone;
  },
): { meshSlots: number; meshTriangles: number } | null {
  let generatedMeshBudget: { meshSlots: number; meshTriangles: number } | null = null;
  if (cfg.turn?.roles !== undefined || cfg.turn?.body !== undefined) {
    let totalGridTriangles = 0;
    const slotByName = new Map(finalSlots.map((s) => [s.name, s]));

    if (cfg.turn.roles !== undefined) {
      const roles = cfg.turn.roles;
      const headIdx = bones.findIndex((b) => b.name === 'head');
      if (headIdx === -1) {
        fail('RIG_TURN_HEAD_BONE', 'config.turn.roles', 'requires a declared "head" bone in config.bones to parent the 2.5D turn carriers');
      } else {
        const headTransform = world.get('head') as BoneTransform;
        const headTurnDeg = turn.get('head') ?? 0;
        const surfBones: RigBone[] = [];
        const unitMeshBones: RigBone[] = [];
        for (const p of parts.parts) {
          if (roles[p.name] === 'unit' && cfg.meshes[p.name] !== undefined) {
            unitMeshBones.push({ name: turnUnitBone(p.name), parent: FACESHIFT_BONE, x: 0, y: 0 });
            continue;
          }
          if (roles[p.name] !== 'surface' || cfg.meshes[p.name] !== undefined) continue;
          const [cols, rows] = resolveTurnGrid(cfg.turn, p.name);
          totalGridTriangles += 2 * (cols - 1) * (rows - 1);
          const cx = p.x + p.w / 2;
          const cy = p.y + p.h / 2;
          const [lx, ly] = toBoneLocal(headTransform, spineX(cx), spineY(cy));
          const rot = places(normaliseDegrees(-headTurnDeg));
          surfBones.push({
            name: turnSurfaceBone(p.name),
            parent: FACESHIFT_BONE,
            x: places(lx),
            y: places(ly),
            ...(rot === 0 ? {} : { rotation: rot }),
          });
        }
        const hasRear = Object.values(roles).includes('rear');
        const carriers: RigBone[] = [
          { name: FACESHIFT_BONE, parent: 'head', x: 0, y: 0 },
          ...(hasRear ? [{ name: REAR_SHIFT_BONE, parent: 'head', x: 0, y: 0 }] : []),
          ...surfBones,
          ...unitMeshBones,
        ];
        bones.splice(headIdx + 1, 0, ...carriers);
        const existingNames = new Set(bones.map((b) => b.name));
        if (!existingNames.has(YAW_DIAL_BONE)) bones.push({ name: YAW_DIAL_BONE, parent: ROOT_BONE, x: 0, y: 0 });
        if (!existingNames.has(PITCH_DIAL_BONE)) bones.push({ name: PITCH_DIAL_BONE, parent: ROOT_BONE, x: 0, y: 0 });

        const boneByName = new Map(bones.map((b) => [b.name, b]));
        const headCarriers = new Set<string>(carriers.map((b) => b.name));
        const assertNotHeadTurnCarrier = (boneName: string, targetParent: string): void => {
          if (headCarriers.has(boneName)) {
            throw new Error(`turn invariant violated: turn carrier "${boneName}" must never be reparented (target "${targetParent}")`);
          }
        };
        const reparentFromHead = (boneName: string, targetParent: string): void => {
          assertNotHeadTurnCarrier(boneName, targetParent);
          const b = boneByName.get(boneName);
          if (b !== undefined && b.parent === 'head') b.parent = targetParent;
        };
        const rebindPartToCarrier = (part: string, carrierBone: string): void => {
          const sl = slotByName.get(part);
          if (sl !== undefined && sl.bone === 'head') sl.bone = carrierBone;
          const stillSl = slotByName.get(`${part}${STILL_SUFFIX}`);
          if (stillSl !== undefined) {
            if (stillSl.bone === 'head') stillSl.bone = carrierBone;
            else reparentFromHead(stillSl.bone, carrierBone);
          }
          for (const slotEntry of finalSlots) {
            if (slotEntry.name !== part && !slotEntry.name.startsWith(`${part}__island`)) continue;
            if (slotEntry.bone === 'head') slotEntry.bone = carrierBone;
            const atts = skin[slotEntry.name] ?? {};
            for (const att of Object.values(atts)) {
              if (!('type' in att) || att.weights === undefined) continue;
              for (const row of att.weights) {
                for (const w of row) {
                  if (w.bone === 'head') {
                    w.bone = carrierBone;
                  } else {
                    let cur = boneByName.get(w.bone);
                    while (cur !== undefined && cur.parent !== undefined && cur.parent !== 'head' && !headCarriers.has(cur.parent)) {
                      cur = boneByName.get(cur.parent);
                    }
                    if (cur !== undefined && cur.parent === 'head') {
                      assertNotHeadTurnCarrier(cur.name, carrierBone);
                      cur.parent = carrierBone;
                    }
                  }
                }
              }
            }
          }
        };

        const headUnitRootOwner = new Map<string, { part: string; bone: string; rootLabel: string }>();
        const rebindUnitMeshToHeadCarrier = (part: string): void => {
          const unitBone = turnUnitBone(part);
          const bound: string[] = [];
          const addBound = (bName: string): void => {
            if (!bound.includes(bName)) bound.push(bName);
          };
          for (const sl of finalSlots) {
            if (sl.name !== part && !sl.name.startsWith(`${part}__island`)) continue;
            const atts = skin[sl.name] ?? {};
            let hasWeights = false;
            for (const att of Object.values(atts)) {
              if ('type' in att && att.weights !== undefined && att.weights.length > 0) {
                hasWeights = true;
                for (const row of att.weights) {
                  for (const w of row) addBound(w.bone);
                }
              }
            }
            if (!hasWeights) addBound(sl.bone);
          }
          const stillSl = slotByName.get(`${part}${STILL_SUFFIX}`);
          if (stillSl !== undefined) addBound(stillSl.bone);
          const uncarried: string[] = [];
          const sharedRoots = new Set<string>();
          let hasShared = false;
          for (const bName of bound) {
            if (bName === 'head' || bName === unitBone) continue;
            let cur = boneByName.get(bName);
            while (cur !== undefined && cur.parent !== undefined && cur.parent !== 'head' && !headCarriers.has(cur.parent)) {
              cur = boneByName.get(cur.parent);
            }
            if (cur === undefined || cur.parent === undefined || (cur.parent !== 'head' && !headCarriers.has(cur.parent)) || headCarriers.has(cur.name)) {
              uncarried.push(bName);
              continue;
            }
            const rootLabel = cur.name.endsWith(CONTROL_SUFFIX) ? cur.name.slice(0, -CONTROL_SUFFIX.length) : cur.name;
            const owner = headUnitRootOwner.get(cur.name);
            if (owner !== undefined && owner.part !== part) {
              hasShared = true;
              if (!sharedRoots.has(cur.name)) {
                sharedRoots.add(cur.name);
                const sharedDetail =
                  owner.bone === bName
                    ? `bone "${bName}"${bName === owner.rootLabel ? '' : ` (under "${owner.rootLabel}")`}`
                    : `chain root "${owner.rootLabel}" ("${owner.part}" binds "${owner.bone}", "${part}" binds "${bName}")`;
                fail(
                  'CONFIG_TURN_UNIT_MESH_BONES',
                  `config.turn.roles.${part}`,
                  `declares "${part}" as "unit", and config.meshes.${part} shares ${sharedDetail} with "unit" mesh "${owner.part}" (config.turn.roles.${owner.part}); each "unit" mesh reparents its bound chain root under its own "<part>_unit" carrier, so two "unit" meshes cannot share a bone or chain under "head"`,
                );
              }
            } else if (owner === undefined) {
              headUnitRootOwner.set(cur.name, { part, bone: bName, rootLabel });
            }
          }
          if (uncarried.length > 0) {
            fail(
              'CONFIG_TURN_UNIT_MESH_BONES',
              `config.turn.roles.${part}`,
              `declares "${part}" as "unit", and config.meshes.${part} binds bone(s) ${uncarried.map((b) => `"${b}"`).join(', ')} outside the "head" subtree, which cannot be carried by "${unitBone}" under "${FACESHIFT_BONE}"; bind a head "unit" mesh only to "head" or bones and chains under "head"`,
            );
            return;
          }
          if (hasShared) return;
          rebindPartToCarrier(part, unitBone);
        };

        for (const [part, role] of Object.entries(roles)) {
          if (role === 'unit') {
            if (cfg.regions[part] !== undefined) {
              const bName = regionBone(cfg.regions[part]);
              if (bName === 'head') {
                const sl = slotByName.get(part);
                if (sl !== undefined) sl.bone = FACESHIFT_BONE;
              } else {
                reparentFromHead(bName, FACESHIFT_BONE);
              }
              const st = stills[part];
              if (st !== undefined) reparentFromHead(st.bone, FACESHIFT_BONE);
            } else if (cfg.meshes[part] !== undefined) {
              rebindUnitMeshToHeadCarrier(part);
            }
          } else if (role === 'rear' && hasRear) {
            if (cfg.regions[part] !== undefined) {
              const bName = regionBone(cfg.regions[part]);
              if (bName === 'head') {
                const sl = slotByName.get(part);
                if (sl !== undefined) sl.bone = REAR_SHIFT_BONE;
              } else {
                reparentFromHead(bName, REAR_SHIFT_BONE);
              }
            } else if (cfg.meshes[part] !== undefined) {
              rebindPartToCarrier(part, REAR_SHIFT_BONE);
            }
          }
        }
      }
    }

    if (cfg.turn.body !== undefined) {
      const bodySpec = cfg.turn.body;
      const bodyRoles = bodySpec.roles;
      const bodyRoot = bodySpec.bone ?? (bones.some((b) => b.name === 'chest') ? 'chest' : 'hip');
      const bodyIdx = bones.findIndex((b) => b.name === bodyRoot);
      if (bodyIdx === -1) {
        fail('RIG_TURN_HEAD_BONE', 'config.turn.body', `requires a declared "${bodyRoot}" bone in config.bones to parent the 2.5D body turn carriers`);
      } else {
        const bodyTransform = world.get(bodyRoot) as BoneTransform;
        const bodyTurnDeg = turn.get(bodyRoot) ?? 0;
        const surfBones: RigBone[] = [];
        const bodyUnitBones: RigBone[] = [];
        const unitDepths = bodySpec.unitDepths ?? cfg.turn.unitDepths;
        const torsoRoots = new Set<string>([bodyRoot, 'chest', 'hip', `${bodyRoot}${CONTROL_SUFFIX}`, `chest${CONTROL_SUFFIX}`, `hip${CONTROL_SUFFIX}`]);
        const regionUnitCarriers = new Map<string, string>();
        const addBodyUnitCarrier = (slot: string): string => {
          const name = turnUnitBone(slot);
          if (bones.some(b => b.name === name) || bodyUnitBones.some(b => b.name === name)) {
            fail('RIG_TURN_NAME_FREE', `bone "${name}"`, `is the body unit carrier for slot "${slot}", and the rig already has a bone of that name; rename it`);
          } else {
            bodyUnitBones.push({ name, parent: BODYSHIFT_BONE, x: 0, y: 0 });
          }
          return name;
        };
        const addRegionUnitCarrier = (part: string, slot: string, bone: string): void => {
          if (torsoRoots.has(bone) && (unitDepths?.[part] !== undefined || unitDepths?.[bone] !== undefined)) {
            regionUnitCarriers.set(slot, addBodyUnitCarrier(slot));
          }
        };
        for (const p of parts.parts) {
          if (bodyRoles[p.name] === 'unit') {
            if (cfg.meshes[p.name] !== undefined) {
              addBodyUnitCarrier(p.name);
            } else if (cfg.regions[p.name] !== undefined) {
              addRegionUnitCarrier(p.name, p.name, regionBone(cfg.regions[p.name]));
              const still = stills[p.name];
              if (still !== undefined) addRegionUnitCarrier(p.name, `${p.name}${STILL_SUFFIX}`, still.bone);
            }
            continue;
          }
          if (bodyRoles[p.name] !== 'surface' || cfg.meshes[p.name] !== undefined) continue;
          const [cols, rows] = resolveTurnGrid(bodySpec, p.name, cfg.turn);
          totalGridTriangles += 2 * (cols - 1) * (rows - 1);
          const cx = p.x + p.w / 2;
          const cy = p.y + p.h / 2;
          const [lx, ly] = toBoneLocal(bodyTransform, spineX(cx), spineY(cy));
          const rot = places(normaliseDegrees(-bodyTurnDeg));
          surfBones.push({
            name: turnSurfaceBone(p.name),
            parent: BODYSHIFT_BONE,
            x: places(lx),
            y: places(ly),
            ...(rot === 0 ? {} : { rotation: rot }),
          });
        }
        const hasRear = Object.values(bodyRoles).includes('rear');
        const carriers: RigBone[] = [
          { name: BODYSHIFT_BONE, parent: bodyRoot, x: 0, y: 0 },
          ...(hasRear ? [{ name: BODY_REAR_SHIFT_BONE, parent: bodyRoot, x: 0, y: 0 }] : []),
          ...surfBones,
          ...bodyUnitBones,
        ];
        bones.splice(bodyIdx + 1, 0, ...carriers);
        const bodyDialBone = bodySpec.slider ?? BODY_YAW_DIAL_BONE;
        if (!bones.some((b) => b.name === bodyDialBone)) {
          bones.push({ name: bodyDialBone, parent: ROOT_BONE, x: 0, y: 0 });
        }

        const boneByName = new Map(bones.map((b) => [b.name, b]));
        const bodyCarriers = new Set<string>(carriers.map((b) => b.name));
        const assertNotBodyTurnCarrier = (boneName: string, targetParent: string): void => {
          if (bodyCarriers.has(boneName)) {
            throw new Error(`turn invariant violated: turn carrier "${boneName}" must never be reparented (target "${targetParent}")`);
          }
        };
        const headExclusion = new Set<string>(['head', `head${CONTROL_SUFFIX}`, 'neck', `neck${CONTROL_SUFFIX}`, FACESHIFT_BONE, REAR_SHIFT_BONE]);
        const reparentFromTorso = (boneName: string, targetParent: string): void => {
          assertNotBodyTurnCarrier(boneName, targetParent);
          if (torsoRoots.has(boneName) || headExclusion.has(boneName)) return;
          let cur = boneByName.get(boneName);
          while (
            cur !== undefined &&
            cur.parent !== undefined &&
            !torsoRoots.has(cur.parent) &&
            !bodyCarriers.has(cur.parent) &&
            !headExclusion.has(cur.parent)
          ) {
            cur = boneByName.get(cur.parent);
          }
          if (cur !== undefined && cur.parent !== undefined && torsoRoots.has(cur.parent) && !torsoRoots.has(cur.name) && !headExclusion.has(cur.name)) {
            assertNotBodyTurnCarrier(cur.name, targetParent);
            const oldParent = cur.parent;
            if (oldParent !== bodyRoot) {
              const oldTr = world.get(oldParent);
              if (oldTr !== undefined) {
                const [wx, wy] = toWorld(oldTr, cur.x, cur.y);
                const [lx, ly] = toBoneLocal(bodyTransform, wx, wy);
                cur.x = places(lx);
                cur.y = places(ly);
              }
            }
            cur.parent = targetParent;
          }
        };
        const rebindBodyPartToCarrier = (part: string, carrierBone: string): void => {
          const sl = slotByName.get(part);
          if (sl !== undefined && torsoRoots.has(sl.bone)) sl.bone = carrierBone;
          const stillSl = slotByName.get(`${part}${STILL_SUFFIX}`);
          if (stillSl !== undefined) {
            if (torsoRoots.has(stillSl.bone)) stillSl.bone = carrierBone;
            else reparentFromTorso(stillSl.bone, carrierBone);
          }
          for (const slotEntry of finalSlots) {
            if (slotEntry.name !== part && !slotEntry.name.startsWith(`${part}__island`)) continue;
            if (torsoRoots.has(slotEntry.bone)) slotEntry.bone = carrierBone;
            const atts = skin[slotEntry.name] ?? {};
            for (const att of Object.values(atts)) {
              if (!('type' in att) || att.weights === undefined) continue;
              for (const row of att.weights) {
                for (const w of row) {
                  if (torsoRoots.has(w.bone)) {
                    if (w.bone !== bodyRoot) {
                      const oldTr = world.get(w.bone);
                      if (oldTr !== undefined) {
                        const [wx, wy] = toWorld(oldTr, w.x, w.y);
                        const [lx, ly] = toBoneLocal(bodyTransform, wx, wy);
                        w.x = places(lx);
                        w.y = places(ly);
                      }
                    }
                    w.bone = carrierBone;
                  } else {
                    reparentFromTorso(w.bone, carrierBone);
                  }
                }
              }
            }
          }
        };

        const bodyUnitRootOwner = new Map<string, { part: string; bone: string; rootLabel: string }>();
        const rebindBodyUnitMeshToCarrier = (part: string): void => {
          const unitBone = turnUnitBone(part);
          const bound: string[] = [];
          const addBound = (bName: string): void => {
            if (!bound.includes(bName)) bound.push(bName);
          };
          for (const sl of finalSlots) {
            if (sl.name !== part && !sl.name.startsWith(`${part}__island`)) continue;
            const atts = skin[sl.name] ?? {};
            let hasWeights = false;
            for (const att of Object.values(atts)) {
              if ('type' in att && att.weights !== undefined && att.weights.length > 0) {
                hasWeights = true;
                for (const row of att.weights) {
                  for (const w of row) addBound(w.bone);
                }
              }
            }
            if (!hasWeights) addBound(sl.bone);
          }
          const stillSl = slotByName.get(`${part}${STILL_SUFFIX}`);
          if (stillSl !== undefined) addBound(stillSl.bone);
          const uncarried: string[] = [];
          const sharedRoots = new Set<string>();
          let hasShared = false;
          for (const bName of bound) {
            if (headExclusion.has(bName)) {
              uncarried.push(bName);
              continue;
            }
            if (torsoRoots.has(bName) || bName === unitBone) continue;
            let cur = boneByName.get(bName);
            while (
              cur !== undefined &&
              cur.parent !== undefined &&
              !torsoRoots.has(cur.parent) &&
              !bodyCarriers.has(cur.parent) &&
              !headExclusion.has(cur.parent)
            ) {
              cur = boneByName.get(cur.parent);
            }
            if (
              cur === undefined ||
              cur.parent === undefined ||
              (!torsoRoots.has(cur.parent) && !bodyCarriers.has(cur.parent)) ||
              torsoRoots.has(cur.name) ||
              headExclusion.has(cur.name) ||
              bodyCarriers.has(cur.name)
            ) {
              uncarried.push(bName);
              continue;
            }
            const rootLabel = cur.name.endsWith(CONTROL_SUFFIX) ? cur.name.slice(0, -CONTROL_SUFFIX.length) : cur.name;
            const owner = bodyUnitRootOwner.get(cur.name);
            if (owner !== undefined && owner.part !== part) {
              hasShared = true;
              if (!sharedRoots.has(cur.name)) {
                sharedRoots.add(cur.name);
                const sharedDetail =
                  owner.bone === bName
                    ? `bone "${bName}"${bName === owner.rootLabel ? '' : ` (under "${owner.rootLabel}")`}`
                    : `chain root "${owner.rootLabel}" ("${owner.part}" binds "${owner.bone}", "${part}" binds "${bName}")`;
                fail(
                  'CONFIG_TURN_UNIT_MESH_BONES',
                  `config.turn.body.roles.${part}`,
                  `declares "${part}" as "unit", and config.meshes.${part} shares ${sharedDetail} with "unit" mesh "${owner.part}" (config.turn.body.roles.${owner.part}); each "unit" mesh reparents its bound chain root under its own "<part>_unit" carrier, so two "unit" meshes cannot share a bone or chain under "${bodyRoot}"`,
                );
              }
            } else if (owner === undefined) {
              bodyUnitRootOwner.set(cur.name, { part, bone: bName, rootLabel });
            }
          }
          if (uncarried.length > 0) {
            fail(
              'CONFIG_TURN_UNIT_MESH_BONES',
              `config.turn.body.roles.${part}`,
              `declares "${part}" as "unit", and config.meshes.${part} binds bone(s) ${uncarried.map((b) => `"${b}"`).join(', ')} outside the "${bodyRoot}" torso subtree, which cannot be carried by "${unitBone}" under "${BODYSHIFT_BONE}"; bind a body "unit" mesh only to the torso root or bones and chains under it`,
            );
            return;
          }
          if (hasShared) return;
          rebindBodyPartToCarrier(part, unitBone);
        };

        const rebindTorsoRegion = (slot: string, bone: string, carrier: string): void => {
          const sl = slotByName.get(slot);
          if (sl !== undefined) sl.bone = carrier;
          if (bone === bodyRoot) return;
          const oldTr = world.get(bone);
          if (oldTr === undefined) return;
          for (const att of Object.values(skin[slot] ?? {})) {
            if (!('type' in att)) {
              const [wx, wy] = toWorld(oldTr, att.x, att.y);
              const [lx, ly] = toBoneLocal(bodyTransform, wx, wy);
              att.x = places(lx);
              att.y = places(ly);
              if (regionUnitCarriers.get(slot) === carrier) {
                const rotation = places(normaliseDegrees((att.rotation ?? 0) + (turn.get(bone) ?? 0) - bodyTurnDeg));
                if (rotation === 0) delete att.rotation;
                else att.rotation = rotation;
              }
            }
          }
        };
        for (const [part, role] of Object.entries(bodyRoles)) {
          if (role === 'unit') {
            if (cfg.regions[part] !== undefined) {
              const bName = regionBone(cfg.regions[part]);
              if (torsoRoots.has(bName)) {
                rebindTorsoRegion(part, bName, regionUnitCarriers.get(part) ?? BODYSHIFT_BONE);
              } else {
                reparentFromTorso(bName, BODYSHIFT_BONE);
              }
              const st = stills[part];
              if (st !== undefined) {
                const slot = `${part}${STILL_SUFFIX}`;
                const carrier = regionUnitCarriers.get(slot);
                if (carrier !== undefined) rebindTorsoRegion(slot, st.bone, carrier);
                else reparentFromTorso(st.bone, BODYSHIFT_BONE);
              }
            } else if (cfg.meshes[part] !== undefined) {
              rebindBodyUnitMeshToCarrier(part);
            }
          } else if (role === 'rear' && hasRear) {
            if (cfg.regions[part] !== undefined) {
              const bName = regionBone(cfg.regions[part]);
              if (torsoRoots.has(bName)) {
                rebindTorsoRegion(part, bName, BODY_REAR_SHIFT_BONE);
              } else {
                reparentFromTorso(bName, BODY_REAR_SHIFT_BONE);
              }
            } else if (cfg.meshes[part] !== undefined) {
              rebindBodyPartToCarrier(part, BODY_REAR_SHIFT_BONE);
            }
          }
        }
      }
    }

    if (cfg.turn.roles !== undefined || cfg.turn.body !== undefined) {
      bones.splice(0, bones.length, ...orderParentsFirst(new Map(bones.map((b) => [b.name, b]))));
    }

    if (totalGridTriangles > TURN_GRID_MAX_TRIANGLES_TOTAL) {
      fail(
        'RIG_TURN_GRID_BUDGET',
        'config.turn.grid',
        `allocates ${totalGridTriangles} total grid triangles across surface slots, which exceeds the total budget of ${TURN_GRID_MAX_TRIANGLES_TOTAL} triangles`,
      );
    }

    let meshSlots = 0;
    let meshTriangles = 0;
    for (const atts of Object.values(skin)) {
      let slotHasMesh = false;
      for (const att of Object.values(atts)) {
        if (!('type' in att)) continue;
        slotHasMesh = true;
        const tris =
          att.generator?.kind === 'grid'
            ? 2 * (att.generator.cols - 1) * (att.generator.rows - 1)
            : (att.triangles?.length ?? 0) / 3;
        if (tris > meshTriangles) meshTriangles = tris;
      }
      if (slotHasMesh) meshSlots++;
    }
    generatedMeshBudget = { meshSlots, meshTriangles };
  }
  return generatedMeshBudget;
}
