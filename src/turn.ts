/** Compile the depth-driven turn groups. Keep the shared turn API available here. */
import { type Problem, refuseIfAny } from './errors.ts';
import { turnOverlapOwners } from './turnoverlap.ts';
import { warnUncoveredBodyTurn } from './turncoverage.ts';
import { type Depth25DTurnRig, surfaceSetupGraph } from './turn-setup.ts';
import { DEFAULT_TURN_PIVOT_25D, DEFAULT_TURN_COUNTER_25D, FACESHIFT_BONE, REAR_SHIFT_BONE, YAW_DIAL_BONE, PITCH_DIAL_BONE, BODYSHIFT_BONE, BODY_REAR_SHIFT_BONE, BODY_YAW_DIAL_BONE, BODY_TURN_ANIM, resolveTurnBands } from './turn-model.ts';
import type { Depth25DTurnOptions } from './turn-depth.ts';
import { type GeneratedTurnDial, type TurnBandCover, turnDialCombinations, repairSharedTurnBands } from './turn-dials.ts';
import { checkTurnInputs } from './turn-input.ts';
import { buildDepth25DTurnGroup } from './turn-group.ts';

export * from './turn-depth.ts';

export * from './turn-model.ts';
export * from './turn-face.ts';
/**
 * Issues #763 & #787: build the 2.5D head-turn (`turn`, `tilt`) and optional
 * body-turn (`body_turn`) animations and slider constraints using Core's native
 * `derive` and `deform` `transform` (`depth: true, narrowing: false`).
 */
export function buildDepth25DTurn(
  rig: Depth25DTurnRig,
  motion: {
    groups?: Record<string, string[]>;
    animations: Record<string, unknown>;
  },
  opts: Depth25DTurnOptions,
): void {
  checkTurnInputs(opts);
  const problems: Problem[] = [];
  const authored = opts.turn;
  const { yaw: yawMax, pitch: pitchMax } = resolveTurnBands(opts.turn);
  // Ownership is derived here, never accepted as an authored producer switch.
  opts = { ...opts, surfaceMeshes: opts.surfaceMeshes?.map(({ overlapOwners: _owners, groups: _groups, ...mesh }) => mesh) };

  // Only a surface opt-in spanning both authored subtrees changes paths (#796).
  // Single-group meshes keep #795's role and bytes, including explicit islands.
  const setup = surfaceSetupGraph(rig);
  const parents = new Map(setup.bones.map((b) => [b.name, b.parent]));
  const bodyRoot = opts.turn.body?.bone ?? (parents.has('chest') ? 'chest' : 'hip');
  const descends = (bone: string, root: string): boolean => {
    const seen = new Set<string>();
    for (let cur: string | undefined = setup.resolve(bone); cur !== undefined && !seen.has(cur); cur = parents.get(cur)) {
      if (cur === root) return true;
      seen.add(cur);
    }
    return false;
  };
  const blended = new Set<string>();
  const classified = opts.surfaceMeshes?.map((mesh) => {
    const groups = new Map<string, 'head' | 'body'>();
    const outside = new Set<string>();
    for (const w of mesh.weights.flat()) {
      if (w.weight <= 0) continue;
      if (descends(w.bone, 'head')) groups.set(w.bone, 'head');
      else if (descends(w.bone, bodyRoot)) groups.set(w.bone, 'body');
      else outside.add(w.bone);
    }
    if (new Set(groups.values()).size === 2) blended.add(mesh.part);
    return { mesh, groups, outside };
  });
  // Issue #1543: an other-group region without cover must weight at least one vertex.
  // Regions declaring cover are checked against their emitted bindings below.
  const checkedBandParts = new Set<string>();
  for (const { mesh } of classified ?? []) {
    if (mesh.contourRegions === undefined || checkedBandParts.has(mesh.part)) continue;
    checkedBandParts.add(mesh.part);
    const headSurface = opts.turn.roles?.[mesh.part] === 'surface';
    const bodySurface = opts.turn.body?.roles[mesh.part] === 'surface';
    if (!headSurface && !bodySurface) continue;
    const partEntries = (classified ?? []).filter((c) => c.mesh.part === mesh.part);
    const totalVertices = partEntries.reduce((sum, c) => sum + c.mesh.weights.length, 0);
    const partGroups = new Set(partEntries.flatMap((c) => [...c.groups.values()]));
    for (const reg of mesh.contourRegions) {
      const regGroup: 'head' | 'body' | null = descends(reg.bone, 'head')
        ? 'head'
        : !descends(bodyRoot, 'head') && descends(reg.bone, bodyRoot)
          ? 'body'
          : null;
      if (regGroup === null) continue;
      const inOtherGroup =
        headSurface && !bodySurface
          ? regGroup === 'body'
          : bodySurface && !headSurface
            ? regGroup === 'head'
            : partGroups.size === 1 && !partGroups.has(regGroup);
      if (!inOtherGroup || reg.weightedVertices > 0 || reg.cover !== undefined) continue;
      problems.push({
        code: 'RIG_TURN_BAND_REACHES_NO_VERTEX',
        object: `config.meshes.${mesh.part}.contour.regions[${reg.index}]`,
        detail: `region ${reg.index} ("${reg.name}") on turn surface part "${mesh.part}" binds bone "${reg.bone}" in the ${regGroup} turn group's subtree and gives 0 of ${totalVertices} vertices a weight above 0 (at least 1 is required); the region ${reg.shape} must overlap "${mesh.part}"'s mesh vertices, or its band must be wider`,
      });
    }
  }
  // Only validated declarations reach the sampler. Cover matches the exact
  // emitted influence name and requires a blended part to emit its other field.
  const bandCovers: TurnBandCover[] = [];
  const ownershipBands = { ...opts.contourBands };
  {
    const partMap = new Map(opts.parts.map((p) => [p.name, p]));
    const stoppedLinks = new Set((rig.stops ?? []).flatMap(s => s.links));
    const groupOf = (bone: string): 'head' | 'body' | null =>
      descends(bone, 'head') ? 'head' : !descends(bodyRoot, 'head') && descends(bone, bodyRoot) ? 'body' : null;
    const bandParts = new Set<string>([
      ...Object.keys(opts.contourBands ?? {}),
      ...(classified ?? []).filter((c) => c.mesh.contourRegions !== undefined).map((c) => c.mesh.part),
    ]);
    for (const part of bandParts) {
      const partEntries = (classified ?? []).filter((c) => c.mesh.part === part);
      const summaries = new Map(partEntries.flatMap(({ mesh }) => (mesh.contourRegions ?? []).map(r => [r.index, r] as const)));
      const bands =
        opts.contourBands?.[part]?.map((b, index) => ({ index, name: b.name, bone: b.bone, cover: b.cover })) ??
        [...summaries.values()];
      if (!bands.some((b) => b.cover !== undefined)) continue;
      // The normal rig path supplies contourBands; direct callers can supply
      // covered declarations via contourRegions and get the same owner exemption.
      ownershipBands[part] ??= bands.filter(b => b.cover !== undefined);
      const headSurface = opts.turn.roles?.[part] === 'surface';
      const bodySurface = opts.turn.body?.roles[part] === 'surface';
      const bandBoneSet = new Set(bands.map((b) => b.bone));
      const nonBandGroups = new Set<'head' | 'body'>();
      for (const entry of partEntries) {
        for (const [b, g] of entry.groups) {
          if (!bandBoneSet.has(b)) nonBandGroups.add(g);
        }
      }
      const coverByBone = new Map<string, string | null>();
      for (const reg of bands) {
        const curCover = reg.cover ?? null;
        const prev = coverByBone.get(reg.bone);
        if (prev !== undefined && prev !== curCover) {
          problems.push({
            code: 'CONFIG_TURN_BAND_COVER',
            object: `config.meshes.${part}.contour.regions[${reg.index}].cover`,
            detail: `disagrees with an earlier contour region on bone "${reg.bone}" (${prev === null ? 'absent' : `"${prev}"`} vs ${curCover === null ? 'absent' : `"${curCover}"`}); regions sharing a control bone on one mesh must agree on cover`,
          });
        } else if (prev === undefined) {
          coverByBone.set(reg.bone, curCover);
        }
        if (reg.cover === undefined) continue;
        const at = `config.meshes.${part}.contour.regions[${reg.index}].cover`;
        const stoppedLink = setup.resolve(reg.bone);
        if (stoppedLinks.has(stoppedLink)) {
          problems.push({
            code: 'CONFIG_TURN_BAND_COVER',
            object: at,
            detail: `region "${reg.name}" declares cover "${reg.cover}" on stopped link "${stoppedLink}"; stops bind the mesh to "${stoppedLink}_d", and cover requires an unstopped control bone`,
          });
          continue;
        }
        if (!headSurface && !bodySurface) {
          problems.push({
            code: 'CONFIG_TURN_BAND_COVER',
            object: at,
            detail: `is "${reg.cover}" on region "${reg.name}" of "${part}", which has no 2.5D turn "surface" role; cover reads a depth sheet only on a turn "surface" part`,
          });
          continue;
        }
        const regGroup = groupOf(reg.bone);
        const inOtherGroup =
          headSurface && !bodySurface
            ? regGroup === 'body'
            : bodySurface && !headSurface
              ? regGroup === 'head'
              : regGroup !== null && nonBandGroups.size === 1 && !nonBandGroups.has(regGroup);
        if (!inOtherGroup || regGroup === null) {
          problems.push({
            code: 'CONFIG_TURN_BAND_COVER',
            object: at,
            detail: `is "${reg.cover}" on region "${reg.name}" (bone "${reg.bone}"), which is ${regGroup === null ? 'outside both 2.5D turn subtrees' : `in "${part}"'s own ${regGroup} turn group`}, so cover would read nothing; bind the region to a bone in the other turn group or remove cover`,
          });
          continue;
        }
        const otherRoles = regGroup === 'head' ? opts.turn.roles : opts.turn.body?.roles;
        const otherPath = regGroup === 'head' ? 'config.turn.roles' : 'config.turn.body.roles';
        const coverRec = partMap.get(reg.cover);
        if (coverRec === undefined) {
          problems.push({
            code: 'CONFIG_TURN_BAND_COVER',
            object: at,
            detail: `names "${reg.cover}", which parts.json does not contain; a declared part with role "surface" in ${otherPath} and a depth sheet is required`,
          });
          continue;
        }
        if (otherRoles?.[reg.cover] !== 'surface') {
          problems.push({
            code: 'CONFIG_TURN_BAND_COVER',
            object: at,
            detail: `names "${reg.cover}", which has role ${otherRoles === undefined || !(reg.cover in otherRoles) ? 'none' : JSON.stringify(otherRoles[reg.cover])} in ${otherPath}; role "surface" in the ${regGroup} turn group is required`,
          });
          continue;
        }
        const coverArt = opts.images.get(reg.cover);
        const coverScalar = coverRec.depth === undefined ? undefined : opts.images.get(coverRec.depth.image);
        if (coverRec.depth === undefined || coverArt === undefined || coverScalar === undefined) {
          problems.push({
            code: 'CONFIG_TURN_BAND_COVER',
            object: at,
            detail: `names "${reg.cover}", which carries no depth sheet in parts.json; run assemble with config.depth or provide "${reg.cover}_depth.png"`,
          });
          continue;
        }
        const binding = partEntries.find(({ groups }) => groups.get(reg.bone) === regGroup);
        if (summaries.get(reg.index)?.weightedVertices === 0 || binding === undefined) {
          problems.push({
            code: 'RIG_TURN_BAND_COVER_SUPPORT',
            object: at,
            detail: `region "${reg.name}" bone "${reg.bone}" gives no mesh vertex a positive influence from the region to carry cover "${reg.cover}"; move the region onto the mesh or widen its band`,
          });
          continue;
        }
        if (!blended.has(part)) {
          problems.push({
            code: 'RIG_TURN_BAND_COVER_SUPPORT',
            object: at,
            detail: `region "${reg.name}" bone "${reg.bone}" cannot carry cover "${reg.cover}"; no attachment of "${part}" has positive bindings in both turn groups to emit the other-group deform`,
          });
          continue;
        }
        bandCovers.push({
          part, index: reg.index, name: reg.name, bone: reg.bone, cover: reg.cover,
          field: regGroup, canvas: binding.mesh.canvas,
        });
      }
    }
  }
  // A part's role covers every island, but each attachment keeps its own mask.
  // Without a blended attachment the explicit role still owns the legacy path.
  const surfaceMeshes = classified?.map(({ mesh, groups, outside }) => {
    if (opts.turn.roles?.[mesh.part] === 'counter' && (blended.has(mesh.part) || opts.turn.body?.roles[mesh.part] !== undefined)) {
      problems.push({
        code: 'RIG_TURN_SURFACE_MESH_GROUPS', object: `counter mesh "${mesh.slot}/${mesh.attachment}"`,
        detail: 'requires a single head turn field; a counter mesh cannot blend head and body bindings or declare a body turn role',
      });
      return mesh;
    }
    if (!blended.has(mesh.part)) return mesh;
    if (opts.turn.roles === undefined || opts.turn.body === undefined || outside.size > 0 || descends(bodyRoot, 'head')) {
      problems.push({
        code: 'RIG_TURN_SURFACE_MESH_GROUPS', object: `surface mesh "${mesh.slot}/${mesh.attachment}"`,
        detail: `belongs to a part with blended head and body bindings${outside.size === 0 ? '' : ` with ungrouped bone(s) ${[...outside].map(b => `"${b}"`).join(', ')}`}; declare both config.turn.roles and config.turn.body with a body root outside head, and bind every influence to one of those subtrees`,
      });
      return mesh;
    }
    // A second declaration cannot ask the same attachment to be both a sampled
    // surface and a unit/rear carrier. No binding is reparented here.
    const roles = [opts.turn.roles[mesh.part], opts.turn.body.roles[mesh.part]];
    if (roles.some(role => role !== undefined && role !== 'surface')) {
      problems.push({ code: 'RIG_TURN_SURFACE_MESH_GROUPS', object: `surface mesh "${mesh.slot}/${mesh.attachment}"`, detail: 'declares a unit/rear role as well as surface across the head and body groups; declare surface in one or both groups so its authored frames are retained' });
      return mesh;
    }
    return { ...mesh, groups };
  });
  refuseIfAny(problems);
  if (blended.size > 0) {
    const owners = turnOverlapOwners(rig, { ...opts, contourBands: ownershipBands }, classified ?? [], blended, problems);
    refuseIfAny(problems);
    const overlapped = surfaceMeshes?.map((mesh, i) => {
      const overlapOwners = owners.get(classified![i].mesh);
      return overlapOwners === undefined ? mesh : { ...mesh, overlapOwners };
    });
    const surfaceRoles = Object.fromEntries([...blended].map(part => [part, 'surface' as const]));
    opts = { ...opts, surfaceMeshes: overlapped, turn: { ...opts.turn,
      roles: { ...opts.turn.roles, ...surfaceRoles },
      body: { ...opts.turn.body!, roles: { ...opts.turn.body!.roles, ...surfaceRoles } },
    } };
  }

  const dials: GeneratedTurnDial[] = [];
  if (opts.turn.roles !== undefined) {
    dials.push(...buildDepth25DTurnGroup(
      rig,
      motion,
      opts,
      {
        fieldPrefix: 'config.turn',
        roles: opts.turn.roles,
        pivot: opts.turn.pivot ?? DEFAULT_TURN_PIVOT_25D,
        counter: opts.turn.counter ?? DEFAULT_TURN_COUNTER_25D,
        unitDepths: opts.turn.unitDepths,
        boundaryDepths: opts.turn.boundaryDepths,
        carrierBone: FACESHIFT_BONE,
        rearCarrierBone: REAR_SHIFT_BONE,
        unitGroupName: 'turn_units',
        useEyeLandmarksForZRef: true,
        checkEarBehindCheek: true,
        axes: [
          { kind: 'yaw', animName: 'turn', sliderName: 'yaw', dialBone: YAW_DIAL_BONE, maxDeg: yawMax },
          { kind: 'pitch', animName: 'tilt', sliderName: 'pitch', dialBone: PITCH_DIAL_BONE, maxDeg: pitchMax },
        ],
      },
      bandCovers,
      problems,
    ));
  }

  if (opts.turn.body !== undefined) {
    const body = opts.turn.body;
    const bodySlider = typeof body.slider === 'string' && body.slider.trim().length > 0 ? body.slider : BODY_YAW_DIAL_BONE;
    dials.push(...buildDepth25DTurnGroup(
      rig,
      motion,
      opts,
      {
        fieldPrefix: 'config.turn.body',
        roles: body.roles,
        pivot: body.pivot ?? opts.turn.pivot ?? DEFAULT_TURN_PIVOT_25D,
        counter: body.counter ?? opts.turn.counter ?? DEFAULT_TURN_COUNTER_25D,
        unitDepths: body.unitDepths ?? opts.turn.unitDepths,
        boundaryDepths: body.boundaryDepths,
        carrierBone: BODYSHIFT_BONE,
        rearCarrierBone: BODY_REAR_SHIFT_BONE,
        unitGroupName: 'body_turn_units',
        useEyeLandmarksForZRef: false,
        checkEarBehindCheek: false,
        axes: [
          { kind: 'yaw', animName: BODY_TURN_ANIM, sliderName: bodySlider, dialBone: bodySlider, maxDeg: yawMax },
        ],
      },
      bandCovers,
      problems,
    ));
  }

  refuseIfAny(problems);
  const combinations = turnDialCombinations(dials);
  if (combinations.length > 0) rig.invariants = { ...rig.invariants, deformSliderCombinations: combinations };
  if (blended.size > 0) repairSharedTurnBands(rig, opts, authored, dials, combinations);
  if (opts.warnings !== undefined) warnUncoveredBodyTurn(rig, motion, opts);
}
