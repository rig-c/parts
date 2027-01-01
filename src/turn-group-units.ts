import type { Problem } from './errors.ts';
import { pyRound } from './round.ts';
import { levelToDepthZ, sampleUnitPartDepth, type Depth25DTurnOptions } from './turn-depth.ts';
import { turnUnitBone } from './turn-model.ts';
import { surfaceSetupGraph, type Depth25DTurnRig } from './turn-setup.ts';
import type { Depth25DGroupSpec, TurnGroupUnits, TurnPart, TurnSurfaceSheet } from './turn-group-types.ts';

export function resolveTurnUnits(
  rig: Depth25DTurnRig,
  opts: Depth25DTurnOptions,
  group: Depth25DGroupSpec,
  partMap: ReadonlyMap<string, TurnPart>,
  primarySurface: TurnSurfaceSheet | undefined,
  pivot: number,
  problems: Problem[],
): TurnGroupUnits {
  const { roles } = group;
  // A region can bind a descendant of the direct carrier child or a generated carrier.
  const carrierChildren = new Set(rig.bones.filter(b => b.parent === group.carrierBone).map(b => b.name));
  const unitDepthMap = new Map<string, number>();
  const { unitDepths } = group;
  const ownUnitDepth = (name: string): number | undefined =>
    unitDepths !== undefined && Object.hasOwn(unitDepths, name) ? unitDepths[name] : undefined;
  const isBody = group.fieldPrefix === 'config.turn.body';
  const bodySetup = isBody ? surfaceSetupGraph(rig) : undefined;
  const bodyParents = new Map(bodySetup?.bones.map(b => [b.name, b.parent]));
  const directCarrierChild = (bone: string): string | undefined => {
    let current: string | undefined = bodySetup?.resolve(bone);
    const seen = new Set<string>();
    while (current !== undefined && !seen.has(current)) {
      if (carrierChildren.has(current)) return current;
      seen.add(current);
      current = bodyParents.get(current);
    }
    return undefined;
  };
  const bodyUnitOwners = new Map<string, { part: string; depth: number; explicit: boolean }>();
  const refuseCarrier = (part: string, bone: string, reason: string): void => {
    problems.push({
      code: 'RIG_TURN_BODY_UNIT_CARRIER',
      object: `${group.fieldPrefix}.roles.${part}`,
      detail: `cannot resolve a movable carrier for unit part "${part}" (bone "${bone}"); ${reason}`,
    });
  };

  for (const [part, role] of Object.entries(roles)) {
    if (role !== 'unit') continue;
    const regSpec = Object.hasOwn(opts.regions, part) ? opts.regions[part] : undefined;
    let baseBone: string | undefined;
    const candidateBones: Array<{ bone: string; carrier: string }> = [];
    const explicitPartDepth = ownUnitDepth(part);
    if (regSpec !== undefined) {
      baseBone = typeof regSpec === 'string' ? regSpec : regSpec.bone;
      const stillBone = Object.hasOwn(opts.stills, part) ? opts.stills[part]?.bone : undefined;
      const pieces = [{ bone: baseBone, slot: part }];
      if (stillBone !== undefined) pieces.push({ bone: stillBone, slot: `${part}_still` });
      for (const { bone, slot } of pieces) {
        if (isBody && (explicitPartDepth !== undefined || ownUnitDepth(bone) !== undefined)) {
          const binding = rig.slots.find(s => s.name === slot)?.bone;
          const carrier = binding === undefined ? undefined : directCarrierChild(binding);
          if (carrier === undefined) {
            refuseCarrier(part, bone, binding === undefined
              ? `slot "${slot}" has no emitted bone binding`
              : `slot "${slot}" binds "${binding}", which has no movable ancestor directly under "${group.carrierBone}"`);
          } else {
            candidateBones.push({ bone, carrier });
          }
        } else if (carrierChildren.has(bone)) {
          candidateBones.push({ bone, carrier: bone });
        }
      }
    } else {
      const uBone = turnUnitBone(part);
      if (carrierChildren.has(uBone)) {
        const explicit = isBody && (explicitPartDepth !== undefined || ownUnitDepth(uBone) !== undefined);
        const outside = explicit ? opts.neighbourMeshes?.filter(m => m.part === part)
          .flatMap(m => m.weights).flat().find(w => w.weight > 0 && directCarrierChild(w.bone) !== uBone) : undefined;
        if (outside !== undefined) refuseCarrier(part, outside.bone, `its weighted binding is outside the dedicated carrier "${uBone}" under "${group.carrierBone}"`);
        else candidateBones.push({ bone: uBone, carrier: uBone });
      } else if (isBody && (explicitPartDepth !== undefined || ownUnitDepth(uBone) !== undefined)) {
        refuseCarrier(part, uBone, `the rig has no dedicated unit carrier "${uBone}" under "${group.carrierBone}"`);
      }
    }

    for (const { bone: bName, carrier } of candidateBones) {
      const explicitBoneDepth = ownUnitDepth(bName);
      let resolved: number | null = null;
      if (typeof explicitPartDepth === 'number' && Number.isFinite(explicitPartDepth)) {
        resolved = explicitPartDepth;
      } else if (typeof explicitBoneDepth === 'number' && Number.isFinite(explicitBoneDepth)) {
        resolved = explicitBoneDepth;
      }
      const explicitBodyDepth = isBody && resolved !== null;
      if (explicitBodyDepth && resolved !== null && primarySurface !== undefined) {
        resolved = pivot + (resolved - primarySurface.zRef);
      } else if (resolved === null && primarySurface !== undefined) {
        let pt: readonly [number, number] | undefined =
          opts.boneLandmarks.get(bName) ??
          (baseBone === undefined ? undefined : opts.boneLandmarks.get(baseBone));
        if (pt === undefined && regSpec === undefined) {
          const childPts: Array<readonly [number, number]> = [];
          for (const child of rig.bones) {
            if (child.parent !== bName) continue;
            const bare = child.name.endsWith('_ctl') ? child.name.slice(0, -4) : child.name;
            const cp = opts.boneLandmarks.get(child.name) ?? opts.boneLandmarks.get(bare);
            if (cp !== undefined) childPts.push(cp);
          }
          if (childPts.length > 0) {
            const sx = childPts.reduce((acc, p) => acc + p[0], 0) / childPts.length;
            const sy = childPts.reduce((acc, p) => acc + p[1], 0) / childPts.length;
            pt = [sx, sy];
          } else {
            const partRec = partMap.get(part);
            if (partRec !== undefined) pt = [partRec.x + partRec.w / 2, partRec.y + partRec.h / 2];
          }
        }
        if (pt !== undefined) {
          const { rec, ext, zRef } = primarySurface;
          const padX = Math.floor((ext.width - rec.w) / 2);
          const padY = Math.floor((ext.height - rec.h) / 2);
          const lx = Math.max(0, Math.min(ext.width - 1, Math.round(pt[0] - rec.x + padX)));
          const ly = Math.max(0, Math.min(ext.height - 1, Math.round(pt[1] - rec.y + padY)));
          // The scalar extension has opaque alpha even where the source art
          // supplies no opaque support. Report that extrapolation, not its value.
          if (opts.warnings !== undefined) {
            const art = opts.images.get(rec.name);
            const rawX = pt[0] - rec.x, rawY = pt[1] - rec.y;
            const outside = rawX < 0 || rawY < 0 || rawX > rec.w - 1 || rawY > rec.h - 1;
            const artX = Math.max(0, Math.min(rec.w - 1, lx - padX));
            const artY = Math.max(0, Math.min(rec.h - 1, ly - padY));
            const alpha = art?.data[(artY * rec.w + artX) * 4 + 3];
            if (alpha !== undefined && (outside || alpha !== 255)) {
              opts.warnings.push({
                code: 'RIG_TURN_UNIT_DEPTH_SUPPORT',
                object: `${group.fieldPrefix}.roles.${part}`,
                detail: `unit part "${part}" (bone "${bName}") samples surface "${rec.name}" sheet "${rec.depth.image}" at raw crop [${pt[0]}, ${pt[1]}] (${outside ? 'outside' : 'inside'} source sample bounds [${rec.x}, ${rec.y}]..[${rec.x + rec.w - 1}, ${rec.y + rec.h - 1}]); sampled art [${artX}, ${artY}] has art alpha ${alpha}, expected 255 without clamping; the existing extended scalar sample is retained; author ${group.fieldPrefix}.unitDepths.${part} for an explicit calibrated depth`,
              });
            }
          }
          const zUnit = levelToDepthZ(ext.data[(ly * ext.width + lx) * 4], rec.depth);
          resolved = pyRound(pivot + (zUnit - zRef), 4);
        }
      }
      if (resolved === null) {
        const rec = partMap.get(part);
        const art = opts.images.get(part);
        const scalar = rec?.depth === undefined ? undefined : opts.images.get(rec.depth.image);
        if (rec?.depth !== undefined && art !== undefined && scalar !== undefined) {
          resolved = sampleUnitPartDepth(scalar, art, rec.depth);
        }
      }
      if (resolved === null) {
        problems.push({
          code: 'RIG_TURN_UNIT_DEPTH_REQUIRED',
          object: `${group.fieldPrefix}.roles.${part}`,
          detail: `declares role "unit" for "${part}" (bone "${bName}"), and neither a surface depth sheet nor a part depth sheet nor ${group.fieldPrefix}.unitDepths.${part} provides its depth`,
        });
        continue;
      }
      if (group.checkEarBehindCheek && (bName === 'ear_r' || bName === 'ear_l') && primarySurface !== undefined) {
        const pt = opts.boneLandmarks.get(bName);
        if (pt !== undefined) {
          const { rec, ext, zRef } = primarySurface;
          const padY = Math.floor((ext.height - rec.h) / 2);
          const cheekX = pt[0] < rec.x + rec.w / 2 ? 0 : ext.width - 1;
          const cheekY = Math.max(0, Math.min(ext.height - 1, Math.round(pt[1] - rec.y + padY)));
          const cheekDepth = pyRound(pivot + (levelToDepthZ(ext.data[(cheekY * ext.width + cheekX) * 4], rec.depth) - zRef), 4);
          if (resolved > cheekDepth) {
            problems.push({
              code: 'RIG_TURN_EAR_DEPTH_BEHIND_CHEEK',
              object: `${group.fieldPrefix}.unitDepths.${part}`,
              detail: `places "${bName}" at depth ${pyRound(resolved, 4)}, which is in front of the adjacent cheek edge (${cheekDepth}); an ear depth at or behind ${cheekDepth} is required so the ear recedes behind the cheek`,
            });
            continue;
          }
        }
      }
      if (isBody) {
        const depth = pyRound(resolved, 4);
        const owner = bodyUnitOwners.get(carrier);
        if (owner !== undefined && (owner.explicit || explicitBodyDepth) && owner.depth !== depth) {
          refuseCarrier(part, bName, `carrier "${carrier}" is shared with part "${owner.part}" at effective depth ${owner.depth}, and cannot also move at effective depth ${depth}`);
          continue;
        }
        bodyUnitOwners.set(carrier, { part, depth, explicit: explicitBodyDepth || owner?.explicit === true });
      }
      unitDepthMap.set(carrier, pyRound(resolved, 4));
    }
  }
  // Order unitBones in rig.bones declaration order for determinism.
  const boneIndex = new Map(rig.bones.map((b, i) => [b.name, i]));
  const ordered = [...unitDepthMap.entries()].sort(([a], [b]) => (boneIndex.get(a) ?? 0) - (boneIndex.get(b) ?? 0));
  return { unitBones: ordered.map(([bone]) => bone), orderedUnitDepthMap: Object.fromEntries(ordered) };
}
