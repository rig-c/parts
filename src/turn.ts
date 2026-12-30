/** Compile the depth-driven turn groups. Keep the shared turn API available here. */
import { boundaryDepthSamplers, type BoundaryDepths } from './boundarydepth.ts';
import { computeWorldTransforms, setupToPaintingPoint, toBoneLocalVector, toWorld, type BoneTransform } from './coords.ts';
import { extendDepthSilhouette, sampleDepthFloat, type PartDepthReference } from './depthsheets.ts';
import { PartsError, type Problem, refuseIfAny } from './errors.ts';
import type { Raster } from './raster/index.ts';
import { pyRound } from './round.ts';
import { turnOverlapOwners } from './turnoverlap.ts';
import { coupleTurnBand, type CoupledTurnBandReport, type TurnBandDial } from './turnband.ts';
import { sampleTurnTriangleField, turnTriangleCoordinates } from './turnfield.ts';
import { f32 } from '@rig-c/core/compile';
import { warnUncoveredBodyTurn } from './turncoverage.ts';
import { evaluateDeformTransform } from '@rig-c/core/deformgen';
import { type Depth25DTurnRig, surfaceSetupGraph } from './turn-setup.ts';
import { type TurnRole, DEFAULT_TURN_PIVOT_25D, DEFAULT_TURN_COUNTER_25D, FACESHIFT_BONE, REAR_SHIFT_BONE, YAW_DIAL_BONE, PITCH_DIAL_BONE, BODYSHIFT_BONE, BODY_REAR_SHIFT_BONE, BODY_YAW_DIAL_BONE, BODY_TURN_ANIM, TURN_DIAL_SCALE, turnSurfaceBone, turnUnitBone, type TurnSpec, resolveTurnBands } from './turn-model.ts';

export * from './turn-model.ts';
export * from './turn-face.ts';

/** Convert an 8-bit grey level `0..255` to a scalar depth in `[0, zScale]` using `ref.near` and `ref.zScale`. */
export function levelToDepthZ(level: number, ref: PartDepthReference): number {
  const u = ref.near === 'white' ? level / 255 : (255 - level) / 255;
  return u * ref.zScale;
}

/**
 * Sample a `'unit'` part's single scalar depth from its unpadded depth sheet
 * (`scalar`) over opaque art texels (`alpha >= 128`, falling back to `alpha > 0`).
 */
export function sampleUnitPartDepth(scalar: Raster, art: Raster, ref: PartDepthReference): number {
  const levels: number[] = [];
  const total = scalar.width * scalar.height;
  for (let i = 0; i < total; i++) {
    if (art.data[i * 4 + 3] >= 128) levels.push(scalar.data[i * 4]);
  }
  if (levels.length === 0) {
    for (let i = 0; i < total; i++) {
      if (art.data[i * 4 + 3] > 0) levels.push(scalar.data[i * 4]);
    }
  }
  if (levels.length === 0) return 0;
  levels.sort((a, b) => a - b);
  const mid = Math.floor(levels.length / 2);
  const medLevel = levels.length % 2 === 1 ? levels[mid] : 0.5 * (levels[mid - 1] + levels[mid]);
  return pyRound(levelToDepthZ(medLevel, ref), 4);
}

export interface Depth25DTurnOptions {
  /** Report-only diagnostics; never serialized into the rig or motion. */
  warnings?: Problem[];
  coupledTurnBands?: Map<string, CoupledTurnBandReport[]>;
  turn: TurnSpec;
  parts: ReadonlyArray<{ name: string; x: number; y: number; w: number; h: number; depth?: PartDepthReference }>;
  images: ReadonlyMap<string, Raster>;
  regions: Readonly<Record<string, string | { bone: string; gather?: false }>>;
  stills: Readonly<Record<string, { row: number; bone: string }>>;
  boneLandmarks: ReadonlyMap<string, readonly [number, number]>;
  hasAlternateFaceSet: boolean;
  /** Each part's declared contour regions in config order; a vertex a region weights keeps its blended field (#1543, #1548). */
  contourBands?: Readonly<Record<string, ReadonlyArray<{ name: string; bone: string; cover?: string }>>>;
  /** Existing weighted attachments; offsets are emitted per binding, never per UV. */
  surfaceMeshes?: ReadonlyArray<{
    part: string;
    slot: string;
    attachment: string;
    weights: ReadonlyArray<ReadonlyArray<{ bone: string; x: number; y: number; weight: number }>>;
    canvas: readonly [number, number];
    /** Existing setup topology resolves neighbour islands without a part-wide bbox. */
    triangles?: readonly number[];
    /** Core-generated grid sample positions, support only; never authored bindings. */
    gridSamples?: ReadonlyArray<readonly [number, number]>;
    /** Derived only from existing setup alpha overlap; never an authored switch. */
    overlapOwners?: ReadonlyArray<{ group: 'head' | 'body'; neighbours: readonly string[] } | undefined>;
    /** Every attachment of a part containing a blended mesh carries its own group mask. */
    groups?: ReadonlyMap<string, 'head' | 'body'>;
    /** The declared region index that supplied each contour vertex's band. */
    contourBandVertices?: ReadonlyArray<number | undefined>;
    /** Declared contour regions on this part, to refuse an other-group band that weights no vertex (#1543, #1548). */
    contourRegions?: ReadonlyArray<{
      index: number;
      name: string;
      shape: 'circle' | 'polygon';
      bone: string;
      weightedVertices: number;
      cover?: string;
    }>;
  }>;
  /** Final weighted unit/rear drawings are support only, never surface targets. */
  neighbourMeshes?: Depth25DTurnOptions['surfaceMeshes'];
  /** Shown setup geometry for coverage diagnostics only; never a role opt-in. */
  coverageMeshes?: Depth25DTurnOptions['surfaceMeshes'];
}

interface Depth25DGroupSpec {
  fieldPrefix: 'config.turn' | 'config.turn.body';
  roles: Record<string, TurnRole>;
  pivot: number;
  counter: number;
  unitDepths?: Record<string, number>;
  boundaryDepths?: BoundaryDepths;
  carrierBone: string;
  rearCarrierBone: string;
  unitGroupName: string;
  useEyeLandmarksForZRef: boolean;
  checkEarBehindCheek: boolean;
  axes: ReadonlyArray<{
    kind: 'yaw' | 'pitch';
    animName: string;
    sliderName: string;
    dialBone: string;
    maxDeg: number;
  }>;
}

type GeneratedTurnDial = TurnBandDial & { dialBone: string; animatedBones: readonly string[] };

/** All endpoint tuples, plus each endpoint pair with the third dial at neutral. */
function turnDialCombinations(dials: readonly GeneratedTurnDial[]) {
  if (dials.length < 2) return [];
  const tuples = dials.reduce<Array<Array<{ slider: string; value: number }>>>(
    (combinations, { slider, maxDeg }) => combinations.flatMap(inputs =>
      [-maxDeg, 0, maxDeg].map(value => [...inputs, { slider, value }])),
    [[]],
  );
  return tuples.filter(inputs => inputs.filter(({ value }) => value !== 0).length >= 2).map(inputs => ({ inputs }));
}

interface TurnBandCover {
  part: string;
  index: number;
  name: string;
  bone: string;
  cover: string;
  field: 'head' | 'body';
  canvas: readonly [number, number];
}

function repairSharedTurnBands(
  rig: Depth25DTurnRig,
  opts: Depth25DTurnOptions,
  authored: TurnSpec,
  dials: readonly GeneratedTurnDial[],
  combinations: ReturnType<typeof turnDialCombinations>,
): void {
  if (dials.length !== 3 || new Set(dials.map(dial => dial.dialBone)).size !== 3) return;
  const supported = new Set(dials.map(dial => dial.slider));
  for (const constraint of rig.constraints ?? []) {
    // Other sliders can apply arbitrary motion during the combination pose.
    if (constraint.type === 'slider' &&
        (typeof constraint.name !== 'string' || !supported.has(constraint.name) || constraint.loop === true || constraint.skin === true)) return;
  }
  const setup = surfaceSetupGraph(rig);
  const parents = new Map(setup.bones.map(b => [b.name, b.parent]));
  const shown = new Map(rig.slots.map(slot => [slot.name, slot.attachment]));
  const moving = new Set(dials.flatMap(dial => [dial.dialBone, ...dial.animatedBones]).map(setup.resolve));
  for (const stop of rig.stops ?? []) for (const link of stop.links) moving.add(link);
  for (const constraint of rig.constraints ?? []) {
    // The Core combination survey poses with physics reset.
    if (constraint.type === 'physics' || constraint.type === 'slider') continue;
    if (Array.isArray(constraint.bones)) for (const bone of constraint.bones) {
      if (typeof bone === 'string') moving.add(setup.resolve(bone));
    }
  }
  let world: ReturnType<typeof computeWorldTransforms> | undefined;
  for (const mesh of opts.surfaceMeshes ?? []) {
    const bands = opts.contourBands?.[mesh.part] ?? mesh.contourRegions;
    if (!bands?.length || mesh.groups === undefined || new Set(mesh.groups.values()).size !== 2 ||
        shown.get(mesh.slot) !== mesh.attachment) continue;
    const headOwns = authored.roles?.[mesh.part] === 'surface';
    const bodyOwns = authored.body?.roles[mesh.part] === 'surface';
    if (headOwns === bodyOwns) continue;
    const frames = new Map<string, BoneTransform>();
    world ??= computeWorldTransforms(setup.bones);
    for (const { bone } of mesh.weights.flat()) {
      if (frames.has(bone)) continue;
      const resolved = setup.resolve(bone);
      const frame = world.get(resolved);
      if (frame === undefined) break;
      let ancestor: string | undefined = resolved;
      while (ancestor !== undefined && !moving.has(ancestor)) ancestor = parents.get(ancestor);
      if (ancestor !== undefined) break;
      frames.set(bone, frame);
    }
    const reports = coupleTurnBand(mesh, bands, headOwns ? 'body' : 'head', mesh.groups, frames, dials, combinations);
    if (reports.length > 0 && opts.coupledTurnBands !== undefined) {
      const part = opts.coupledTurnBands.get(mesh.part) ?? [];
      part.push(...reports);
      opts.coupledTurnBands.set(mesh.part, part);
    }
  }
}

function buildDepth25DTurnGroup(
  rig: Depth25DTurnRig,
  motion: {
    groups?: Record<string, string[]>;
    animations: Record<string, unknown>;
  },
  opts: Depth25DTurnOptions,
  group: Depth25DGroupSpec,
  bandCovers: readonly TurnBandCover[],
  problems: Problem[],
): GeneratedTurnDial[] {
  const { roles } = group;
  const partMap = new Map(opts.parts.map((p) => [p.name, p]));
  const startProblems = problems.length;

  // All turn-bound parts in the group that carry a depth sheet must share one near and one zScale.
  let sharedNear: PartDepthReference['near'] | null = null;
  let sharedZScale: number | null = null;
  let sharedFirstPart: string | null = null;
  for (const part of Object.keys(roles)) {
    const rec = partMap.get(part);
    if (rec?.depth === undefined) continue;
    if (sharedNear === null || sharedZScale === null) {
      sharedNear = rec.depth.near;
      sharedZScale = rec.depth.zScale;
      sharedFirstPart = part;
    } else if (rec.depth.near !== sharedNear || rec.depth.zScale !== sharedZScale) {
      problems.push({
        code: 'RIG_TURN_SHARED_DEPTH_SCALE',
        object: `parts.json part "${part}".depth`,
        detail: `states near="${rec.depth.near}", zScale=${rec.depth.zScale}, which disagrees with "${sharedFirstPart}" (near="${sharedNear}", zScale=${sharedZScale}); all parts bound to one 2.5D turn group must share one near polarity and one zScale so Core's sampled z values are in one coordinate space`,
      });
    }
  }

  // Prepare extended surface sheets and reference depths.
  const surfaceSheets = new Map<
    string,
    {
      rec: { name: string; x: number; y: number; w: number; h: number; depth: PartDepthReference };
      ext: Raster;
      zRef: number;
    }
  >();
  for (const [part, role] of Object.entries(roles)) {
    if (role !== 'surface' && role !== 'counter') continue;
    if (role === 'counter' && !opts.surfaceMeshes?.some(m => m.part === part && m.gridSamples === undefined && m.weights.length > 0)) {
      problems.push({
        code: 'CONFIG_TURN_COUNTER_MESH',
        object: `${group.fieldPrefix}.roles.${part}`,
        detail: `declares "${part}" as "counter"; a weighted mesh is required`,
      });
      continue;
    }
    const rec = partMap.get(part);
    const art = opts.images.get(part);
    const scalar = rec?.depth === undefined ? undefined : opts.images.get(rec.depth.image);
    if (rec === undefined || rec.depth === undefined || art === undefined || scalar === undefined) {
      problems.push({
        code: 'RIG_TURN_SURFACE_DEPTH_REQUIRED',
        object: `${group.fieldPrefix}.roles.${part}`,
        detail: `declares role "${role}" for "${part}", which requires a depth sheet in parts.json; run assemble with config.depth or provide "${part}_depth.png"`,
      });
      continue;
    }
    const ext = extendDepthSilhouette(scalar, art);
    const padX = Math.floor((ext.width - rec.w) / 2);
    const padY = Math.floor((ext.height - rec.h) / 2);
    const sampleExtAtCrop = (cx: number, cy: number): number => {
      const lx = Math.max(0, Math.min(ext.width - 1, Math.round(cx - rec.x + padX)));
      const ly = Math.max(0, Math.min(ext.height - 1, Math.round(cy - rec.y + padY)));
      return levelToDepthZ(ext.data[(ly * ext.width + lx) * 4], rec.depth as PartDepthReference);
    };
    const eyeR = group.useEyeLandmarksForZRef ? opts.boneLandmarks.get('eye_r') : undefined;
    const eyeL = group.useEyeLandmarksForZRef ? opts.boneLandmarks.get('eye_l') : undefined;
    let zRef: number;
    if (eyeR !== undefined && eyeL !== undefined) {
      zRef = pyRound(0.5 * (sampleExtAtCrop(eyeR[0], eyeR[1]) + sampleExtAtCrop(eyeL[0], eyeL[1])), 4);
    } else {
      zRef = sampleUnitPartDepth(ext, art, rec.depth);
    }
    surfaceSheets.set(part, { rec: rec as { name: string; x: number; y: number; w: number; h: number; depth: PartDepthReference }, ext, zRef });
  }
  if (problems.length > startProblems) return [];

  // Counter meshes use the existing surface reference whenever one is present.
  const firstSurface = Object.keys(roles).find(part => roles[part] === 'surface');
  const primarySurface =
    (group.useEyeLandmarksForZRef && roles.face === 'surface' ? surfaceSheets.get('face') : undefined) ??
    (firstSurface === undefined ? undefined : surfaceSheets.get(firstSurface)) ??
    [...surfaceSheets.values()][0];
  // Units already use this anchor. Surfaces must share it too: subtracting
  // each sheet's own eye sample or median erases their relative placement.
  if (primarySurface !== undefined) {
    for (const sheet of surfaceSheets.values()) sheet.zRef = primarySurface.zRef;
  }
  // Resolve on original sheets AFTER choosing the original shared anchor.
  const boundary = boundaryDepthSamplers(group.boundaryDepths, opts.parts, opts.images, group.roles, group.fieldPrefix);
  problems.push(...boundary.problems);
  if (problems.length > startProblems) return [];
  const boundarySamples = boundary.samplers;
  const pivot = pyRound(group.pivot, 4);
  const counter = group.counter;
  const rearDepth = pyRound(-counter * pivot, 4);
  const hasRear = Object.values(roles).includes('rear');

  // Issue #1548: resolve declared band covers once per region, at the region bone's setup position,
  // on the cover's extended sheet, requiring full opacity (alpha 255) on the cover's art.
  const bandCoverDepthsByPart = new Map<string, Map<string, number>>();
  if (bandCovers.length > 0) {
    const field = group.fieldPrefix === 'config.turn' ? 'head' : 'body';
    const setupForCover = surfaceSetupGraph(rig);
    const worldForCover = computeWorldTransforms(setupForCover.bones);
    for (const reg of bandCovers) {
      if (reg.field !== field) continue;
      // Validation requires this group's surface role and input rasters for the cover.
      // The sheet pass has already refused if it could not prepare any declared surface.
      const coverSheet = surfaceSheets.get(reg.cover)!;
      let pt: readonly [number, number] | undefined = opts.boneLandmarks.get(reg.bone);
      if (pt === undefined) {
        const frame = worldForCover.get(reg.bone);
        if (frame !== undefined) {
          const [cx, cy] = setupToPaintingPoint([frame.worldX, frame.worldY], reg.canvas, reg.canvas);
          pt = [pyRound(cx, 4), pyRound(cy, 4)];
        }
      }
      const at = `config.meshes.${reg.part}.contour.regions[${reg.index}].cover`;
      if (pt === undefined) {
        problems.push({
          code: 'RIG_TURN_BAND_COVER_SUPPORT',
          object: at,
          detail: `region "${reg.name}" bone "${reg.bone}" has no resolved setup position to sample cover "${reg.cover}"`,
        });
        continue;
      }
      const { rec: cRec, ext: cExt, zRef: cZRef } = coverSheet;
      const cArt = opts.images.get(cRec.name);
      const padX = Math.floor((cExt.width - cRec.w) / 2);
      const padY = Math.floor((cExt.height - cRec.h) / 2);
      const rawX = pt[0] - cRec.x;
      const rawY = pt[1] - cRec.y;
      const lx = Math.round(rawX + padX);
      const ly = Math.round(rawY + padY);
      const artX = lx - padX;
      const artY = ly - padY;
      const outside =
        rawX < 0 ||
        rawY < 0 ||
        rawX > cRec.w - 1 ||
        rawY > cRec.h - 1 ||
        artX < 0 ||
        artY < 0 ||
        artX >= cRec.w ||
        artY >= cRec.h ||
        lx < 0 ||
        ly < 0 ||
        lx >= cExt.width ||
        ly >= cExt.height;
      const alpha = outside || cArt === undefined ? 0 : cArt.data[(artY * cRec.w + artX) * 4 + 3];
      if (outside || alpha !== 255) {
        problems.push({
          code: 'RIG_TURN_BAND_COVER_SUPPORT',
          object: at,
          detail: outside
            ? `region "${reg.name}" bone "${reg.bone}" setup point [${pt[0]}, ${pt[1]}] lies outside cover "${cRec.name}" bounds [${cRec.x}, ${cRec.y}]..[${cRec.x + cRec.w - 1}, ${cRec.y + cRec.h - 1}] (alpha 0; alpha 255 on "${cRec.name}" is required)`
            : `region "${reg.name}" bone "${reg.bone}" setup point [${pt[0]}, ${pt[1]}] has alpha ${alpha} on cover "${cRec.name}" (texel [${artX}, ${artY}] in [${cRec.x}, ${cRec.y}]..[${cRec.x + cRec.w - 1}, ${cRec.y + cRec.h - 1}]; alpha 255 is required)`,
        });
        continue;
      }
      const zCover = levelToDepthZ(cExt.data[(ly * cExt.width + lx) * 4], cRec.depth);
      let boneDepths = bandCoverDepthsByPart.get(reg.part);
      if (boneDepths === undefined) {
        boneDepths = new Map<string, number>();
        bandCoverDepthsByPart.set(reg.part, boneDepths);
      }
      boneDepths.set(reg.bone, pivot + zCover - cZRef);
    }
    if (problems.length > startProblems) return [];
  }
  // Key one scalar depth per direct carrier child. A region can bind a
  // descendant of that child or a generated carrier instead of its authored bone.
  const carrierChildren = new Set(rig.bones.filter((b) => b.parent === group.carrierBone).map((b) => b.name));
  const unitDepthMap: Record<string, number> = {};
  const unitBones: string[] = [];
  const addUnitBone = (bone: string, depth: number): void => {
    if (!carrierChildren.has(bone)) return;
    if (!unitBones.includes(bone)) unitBones.push(bone);
    unitDepthMap[bone] = pyRound(depth, 4);
  };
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
    const regSpec = opts.regions[part];
    let baseBone: string | undefined;
    const candidateBones: Array<{ bone: string; carrier: string }> = [];
    const explicitPartDepth = group.unitDepths?.[part];
    if (regSpec !== undefined) {
      baseBone = typeof regSpec === 'string' ? regSpec : regSpec.bone;
      const stillBone = opts.stills[part]?.bone;
      const pieces = [{ bone: baseBone, slot: part }];
      if (stillBone !== undefined) pieces.push({ bone: stillBone, slot: `${part}_still` });
      for (const { bone, slot } of pieces) {
        if (isBody && (explicitPartDepth !== undefined || group.unitDepths?.[bone] !== undefined)) {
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
        const explicit = isBody && (explicitPartDepth !== undefined || group.unitDepths?.[uBone] !== undefined);
        const outside = explicit ? opts.neighbourMeshes?.filter(m => m.part === part)
          .flatMap(m => m.weights).flat().find(w => w.weight > 0 && directCarrierChild(w.bone) !== uBone) : undefined;
        if (outside !== undefined) refuseCarrier(part, outside.bone, `its weighted binding is outside the dedicated carrier "${uBone}" under "${group.carrierBone}"`);
        else candidateBones.push({ bone: uBone, carrier: uBone });
      } else if (isBody && (explicitPartDepth !== undefined || group.unitDepths?.[uBone] !== undefined)) {
        refuseCarrier(part, uBone, `the rig has no dedicated unit carrier "${uBone}" under "${group.carrierBone}"`);
      }
    }

    for (const { bone: bName, carrier } of candidateBones) {
      const explicitBoneDepth = group.unitDepths?.[bName];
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
      addUnitBone(carrier, resolved);
    }
  }
  if (problems.length > startProblems) return [];

  // Order unitBones in rig.bones declaration order for determinism.
  const boneIndex = new Map(rig.bones.map((b, i) => [b.name, i]));
  unitBones.sort((a, b) => (boneIndex.get(a) ?? 0) - (boneIndex.get(b) ?? 0));
  const orderedUnitDepthMap: Record<string, number> = {};
  for (const b of unitBones) orderedUnitDepthMap[b] = unitDepthMap[b];

  if (unitBones.length > 0) {
    motion.groups ??= {};
    motion.groups[group.unitGroupName] = unitBones;
  }

  const buildAxisAnim = (kind: 'yaw' | 'pitch', animName: string, maxDeg: number) => {
    const prop = kind === 'yaw' ? 'translatex' : 'translatey';
    const duration = pyRound(2 * maxDeg * TURN_DIAL_SCALE, 6);
    const step = maxDeg / 2;
    const angles = [-maxDeg, -step, 0, step, maxDeg];
    const keyList = angles.map((deg) => ({
      t: pyRound((deg + maxDeg) * TURN_DIAL_SCALE, 6),
      deg: pyRound(deg, 6),
    }));

    const tracks: Array<{
      bone?: string;
      group?: string;
      property: string;
      keys: Array<{
        t: number;
        v?: number[] | Record<string, number[]>;
        derive?: {
          kind: 'yaw' | 'pitch';
          degrees: number;
          about?: number;
          carried?: number;
          depth?: number | Record<string, number>;
          narrowing?: boolean;
        };
      }>;
    }> = [
      {
        bone: group.carrierBone,
        property: prop,
        keys: keyList.map(({ t, deg }) =>
          deg === 0
            ? { t, v: [0] }
            : { t, derive: { kind, degrees: deg, depth: pivot, narrowing: false } },
        ),
      },
    ];
    if (hasRear && rearDepth !== 0) {
      tracks.push({
        bone: group.rearCarrierBone,
        property: prop,
        keys: keyList.map(({ t, deg }) =>
          deg === 0
            ? { t, v: [0] }
            : { t, derive: { kind, degrees: deg, depth: rearDepth, narrowing: false } },
        ),
      });
    }
    for (const [part, { zRef }] of surfaceSheets) {
      if (opts.surfaceMeshes?.some((m) => m.part === part)) continue;
      const surfShift = pyRound(-zRef, 4);
      if (surfShift !== 0) {
        tracks.push({
          bone: turnSurfaceBone(part),
          property: prop,
          keys: keyList.map(({ t, deg }) =>
            deg === 0
              ? { t, v: [0] }
              : { t, derive: { kind, degrees: deg, depth: surfShift, narrowing: false } },
          ),
        });
      }
    }
    if (unitBones.length > 0) {
      tracks.push({
        group: group.unitGroupName,
        property: prop,
        keys: keyList.map(({ t, deg }) =>
          deg === 0
            ? { t, v: [0] }
            : {
                t,
                derive: {
                  kind,
                  degrees: deg,
                  carried: pivot,
                  depth: { ...orderedUnitDepthMap },
                  narrowing: false,
                },
              },
        ),
      });
    }

    const deform: Array<{
      slot: string;
      attachment: string;
      keys: Array<{
        t: number;
        vertices?: number[];
        transform?: {
          kind: 'yaw' | 'pitch';
          degrees: number;
          depth?: boolean;
          narrowing?: boolean;
        };
      }>;
    }> = [];
    for (const [part, { rec, ext, zRef }] of surfaceSheets) {
      const role = roles[part];
      const boundarySample = boundarySamples.get(part);
      const authored = opts.surfaceMeshes?.filter((m) => m.part === part) ?? [];
      // Core grids already expose their exact topology as neighbour support.
      // Only an opted-in grid needs explicit offsets; legacy transforms stay intact.
      if (boundarySample !== undefined && authored.length === 0) {
        authored.push(...(opts.neighbourMeshes?.filter(m => m.part === part && m.gridSamples !== undefined) ?? []));
        if (authored.length === 0) problems.push({ code: 'RIG_TURN_BOUNDARY_DEPTH', object: `${group.fieldPrefix}.boundaryDepths.${part}`, detail: 'has no resolved grid sampling topology; supply the generated grid support' });
      }
      if (authored.length > 0) {
        const setup = surfaceSetupGraph(rig);
        const world = computeWorldTransforms(setup.bones);
        for (const mesh of authored) {
          // An all-zero timeline can overwrite another slider's deform (Core A40).
          // A sibling with no positive binding in this group owns no timeline here.
          const field = group.fieldPrefix === 'config.turn' ? 'head' : 'body';
          const active = mesh.groups === undefined || mesh.weights.some((row, i) => row.some(w => w.weight > 0 && (mesh.overlapOwners?.[i] === undefined ? mesh.groups?.get(w.bone) === field : mesh.overlapOwners[i]?.group === field)));
          const vertices = mesh.weights.map((row, index) => {
            let wx = 0, wy = 0, total = 0;
            for (const w of row) {
              const frame = world.get(setup.resolve(w.bone));
              if (frame === undefined) {
                problems.push({ code: 'RIG_TURN_SURFACE_MESH_BINDINGS', object: `${role} mesh "${mesh.slot}/${mesh.attachment}" vertex ${index}`, detail: `names missing bone "${w.bone}"; every influence must resolve in the final setup` });
                continue;
              }
              // A unit/rear mesh sharing this root would move our bindings too.
              let ancestor = setup.bones.find((b) => b.name === setup.resolve(w.bone));
              while (ancestor !== undefined && mesh.gridSamples === undefined) {
                if ([FACESHIFT_BONE, REAR_SHIFT_BONE, BODYSHIFT_BONE, BODY_REAR_SHIFT_BONE].includes(ancestor.name)) {
                  problems.push({ code: 'RIG_TURN_SURFACE_MESH_BINDINGS', object: `${group.fieldPrefix}.roles.${part}`, detail: `binds "${w.bone}" through turn carrier "${ancestor.name}" shared with another role; ${role} mesh bindings must retain their authored frame` });
                  break;
                }
                ancestor = setup.bones.find((b) => b.name === ancestor?.parent);
              }
              const [x, y] = toWorld(frame, w.x, w.y);
              wx += x * w.weight; wy += y * w.weight; total += w.weight;
            }
            if (!Number.isFinite(total) || Math.abs(total - 1) > 0.0001) {
              problems.push({ code: 'RIG_TURN_SURFACE_MESH_BINDINGS', object: `${role} mesh "${mesh.slot}/${mesh.attachment}" vertex ${index}`, detail: `has influence sum ${total}; weights closing at 1 are required to sample a setup position` });
            }
            const [cx, cy] = setupToPaintingPoint([wx, wy], mesh.canvas, mesh.canvas);
            const point = mesh.gridSamples?.[index] ?? [cx, cy];
            const level = boundarySample?.(point[0], point[1]) ?? sampleDepthFloat(ext, point[0] - rec.x, point[1] - rec.y);
            const z = levelToDepthZ(level, rec.depth);
            // Grid carrier tracks already contribute pivot-zRef once.
            const depth = role === 'counter' ? z - zRef - counter * pivot
              : mesh.gridSamples === undefined ? pivot + z - zRef : z;
            return { row, depth };
          });
          if (problems.length > startProblems || !active) continue;
          const coverDepths = bandCoverDepthsByPart.get(part);
          deform.push({
            slot: mesh.slot,
            attachment: mesh.attachment,
            keys: keyList.map(({ t, deg }) => deg === 0 ? { t } : {
              t,
              // Spine's weighted deform is one bind-space pair per influence.
              // Do not multiply by weight: the runtime performs that sum once.
              vertices: vertices.flatMap(({ row, depth }) => {
                const dOwn = -depth * Math.sin(deg * Math.PI / 180);
                return row.flatMap((w) => {
                  if (mesh.groups !== undefined && (w.weight === 0 || mesh.groups.get(w.bone) !== field)) return [0, 0];
                  const coverDepth = coverDepths?.get(w.bone);
                  const d = coverDepth === undefined ? dOwn : -coverDepth * Math.sin(deg * Math.PI / 180);
                  const frame = world.get(setup.resolve(w.bone))!; // every influence resolved before emitting keys
                  const [x, y] = toBoneLocalVector(frame, kind === 'yaw' ? d : 0, kind === 'pitch' ? d : 0);
                  return [pyRound(x, 6), pyRound(y, 6)];
                });
              }),
            }),
          });
        }
        continue;
      }
      deform.push({
        slot: part,
        attachment: part,
        keys: keyList.map(({ t, deg }) =>
          deg === 0
            ? { t }
            : {
                t,
                transform: {
                  kind,
                  degrees: deg,
                  depth: true,
                  narrowing: false,
                },
              },
        ),
      });
    }

    // Snapshot the emitted fields BEFORE any overlap target is rewritten.
    // Mixed targets never become another target's source by traversal order.
    if (opts.surfaceMeshes?.some(m => m.overlapOwners !== undefined)) {
      const setup = surfaceSetupGraph(rig), world = computeWorldTransforms(setup.bones);
      const parents = new Map(setup.bones.map(b => [b.name, b.parent]));
      const field = group.fieldPrefix === 'config.turn' ? 'head' : 'body';
      const supports = [...(opts.surfaceMeshes ?? []), ...(opts.neighbourMeshes ?? [])];
      const raw = deform.map(d => ({ ...d, keys: d.keys.map(k => ({ ...k, vertices: k.vertices?.slice() })) }));
      const points = (mesh: typeof supports[number]) => mesh.weights.map(row => {
        let x = 0, y = 0;
        for (const w of row) { const frame = world.get(setup.resolve(w.bone)); if (frame === undefined) return [NaN, NaN]; const q = toWorld(frame, w.x, w.y); x += q[0] * w.weight; y += q[1] * w.weight; }
        return [x, y];
      });
      for (const [ki, { deg }] of keyList.entries()) {
        if (deg === 0) continue;
        // All tracks this producer emits are local translations. Sum their
        // actual emitted world vectors along each binding's ancestor chain.
        const translations = new Map<string, [number, number]>();
        for (const track of tracks) {
          const names = track.bone === undefined ? motion.groups?.[track.group!] : [track.bone];
          if (names === undefined) { problems.push({ code: 'RIG_TURN_SURFACE_OVERLAP_SUPPORT', object: `animation "${animName}"`, detail: `emitted group "${track.group}" has no resolved bones; an unresolved track is not a zero field` }); continue; }
          for (const bone of names) {
          const key = track.keys[ki], derived = key.derive;
          const depth = typeof derived?.depth === 'number' ? derived.depth : derived?.depth?.[bone];
          const stated = Array.isArray(key.v) ? key.v[0] : depth === undefined ? undefined : -(depth - (derived?.carried ?? 0)) * Math.sin(deg * Math.PI / 180);
          if (stated === undefined || !Number.isFinite(stated)) { problems.push({ code: 'RIG_TURN_SURFACE_OVERLAP_SUPPORT', object: `animation "${animName}" bone "${bone}"`, detail: 'has no finite emitted translation; unresolved depth is not replaced by zero' }); continue; }
          const value = f32(stated);
          const parent = parents.get(bone), frame = parent === undefined ? undefined : world.get(setup.resolve(parent));
          if (parent !== undefined && frame === undefined) { problems.push({ code: 'RIG_TURN_SURFACE_OVERLAP_SUPPORT', object: `animation "${animName}" bone "${bone}"`, detail: `has no resolved parent frame "${parent}"; supply its setup transform` }); continue; }
          translations.set(bone, frame === undefined ? [track.property === 'translatex' ? value : 0, track.property === 'translatey' ? value : 0]
            : track.property === 'translatex' ? [frame.a * value, frame.c * value] : [frame.b * value, frame.d * value]);
          }
        }
        const carried = (bone: string): [number, number] => {
          let x = 0, y = 0; const seen = new Set<string>();
          for (let b: string | undefined = setup.resolve(bone); b !== undefined && !seen.has(b); b = parents.get(b)) { seen.add(b); const v = translations.get(b); if (v !== undefined) { x += v[0]; y += v[1]; } }
          return [x, y];
        };
        const snapshots = supports.filter(m => roles[m.part] !== undefined && (m.groups === undefined || [...m.groups.values()].includes(field))).map(mesh => {
          const positions = points(mesh), key = raw.find(d => d.slot === mesh.slot && d.attachment === mesh.attachment)?.keys[ki];
          let generated: number[] | undefined;
          if (key?.transform !== undefined && mesh.gridSamples !== undefined) {
            const sheet = surfaceSheets.get(mesh.part);
            if (sheet !== undefined) generated = evaluateDeformTransform(key.transform, positions.flat(), f32, `turn neighbour "${mesh.slot}/${mesh.attachment}"`, mesh.gridSamples.map(([x, y]) => levelToDepthZ(sampleDepthFloat(sheet.ext, x - sheet.rec.x, y - sheet.rec.y), sheet.rec.depth))).offsets;
          }
          let at = 0;
          const vectors = mesh.weights.map((row, vi) => {
            let x = 0, y = 0;
            for (const w of row) {
              const frame = world.get(setup.resolve(w.bone));
              if (frame === undefined) return [NaN, NaN];
              const v = generated === undefined ? [key?.vertices?.[at], key?.vertices?.[at + 1]] : toBoneLocalVector(frame, generated[2 * vi], generated[2 * vi + 1]);
              // Surface fields require an emitted vertex run (or Core's grid
              // transform); absence is never interpreted as target depth.
              if ((roles[mesh.part] === 'surface' || roles[mesh.part] === 'counter') && (v[0] === undefined || v[1] === undefined)) return [NaN, NaN];
              const dx = f32(v[0] ?? 0), dy = f32(v[1] ?? 0), c = carried(w.bone);
              x += (frame.a * dx + frame.b * dy + c[0]) * w.weight;
              y += (frame.c * dx + frame.d * dy + c[1]) * w.weight; at += 2;
            }
            return [x, y];
          });
          return { mesh, label: `${mesh.part}/${mesh.slot}/${mesh.attachment}`, points: positions, triangles: mesh.triangles ?? [], vectors };
        });
        for (const mesh of opts.surfaceMeshes ?? []) {
          if (mesh.overlapOwners === undefined) continue;
          const target = deform.find(d => d.slot === mesh.slot && d.attachment === mesh.attachment)?.keys[ki];
          if (target?.vertices === undefined) continue;
          let at = 0; const positions = points(mesh);
          for (const [vi, row] of mesh.weights.entries()) {
            const owner = mesh.overlapOwners[vi];
            if (owner === undefined) { at += 2 * row.length; continue; }
            const encode = (v: readonly number[]) => row.flatMap(w => { if (w.weight === 0) return [0, 0]; const q = toBoneLocalVector(world.get(setup.resolve(w.bone))!, v[0], v[1]); return q.map(n => pyRound(n, 6)); });
            let values: number[] = Array<number>(2 * row.length).fill(0);
            if (owner.group === field) {
              const samples: Array<{ name: string; values: number[] }> = [];
              for (const name of owner.neighbours) {
                const candidates = snapshots.filter(s => s.mesh.part === name), point = positions[vi];
                const covering = candidates.filter(s => turnTriangleCoordinates(s.points, s.triangles, point[0], point[1]) !== null);
                const chosen = covering.length === 0 ? candidates.slice(0, 1) : covering;
                if (chosen.length === 0) problems.push({ code: 'RIG_TURN_SURFACE_OVERLAP_SUPPORT', object: `surface mesh "${mesh.slot}/${mesh.attachment}" vertex ${vi}`, detail: `selected neighbour "${name}" has no existing triangle field; supply actual setup support; target depth is not a fallback` });
                for (const source of chosen) {
                  try { samples.push({ name: source.label, values: encode(sampleTurnTriangleField(source, point, `surface mesh "${mesh.slot}/${mesh.attachment}" vertex ${vi}`)) }); }
                  catch (e) { if (e instanceof PartsError) problems.push(...e.problems); else throw e; }
                }
              }
              if (samples.length > 0) {
                values = samples[0].values;
                if (samples.some(s => s.values.some((v, i) => v !== values[i]))) problems.push({ code: 'RIG_TURN_SURFACE_OVERLAP_DEPTH', object: `surface mesh "${mesh.slot}/${mesh.attachment}" vertex ${vi}`, detail: `neighbours ${samples.map(s => `"${s.name}"`).join(', ')} require incompatible emitted fields at this setup point; separate the conflicting support or supply coincident fields` });
              }
            }
            target.vertices.splice(at, 2 * row.length, ...values); at += 2 * row.length;
          }
        }
      }
      for (let i = deform.length - 1; i >= 0; i--) if (opts.surfaceMeshes.some(m => m.slot === deform[i].slot && m.attachment === deform[i].attachment && m.overlapOwners !== undefined) && deform[i].keys.every(k => k.vertices === undefined || k.vertices.every(v => v === 0))) deform.splice(i, 1);
    }

    motion.animations[animName] = {
      duration,
      loop: false,
      tracks,
      ...(deform.length > 0 ? { deform } : {}),
    };
    const animatedBones = tracks.flatMap(track => track.bone === undefined ? motion.groups?.[track.group!] ?? [] : [track.bone]);
    return { deform, animatedBones };
  };

  rig.constraints ??= [];
  const upsertSlider = (name: string, animName: string, dialBone: string, maxDeg: number): string | undefined => {
    const colliding = rig.constraints?.find((c) => c.type === 'slider' && c.name === name && c.animation !== animName);
    if (colliding !== undefined) {
      problems.push({
        code: 'CONFIG_TURN_SLIDER_NAME_FREE',
        object: `${group.fieldPrefix}.slider`,
        detail: `is "${name}", which collides with an existing slider constraint "${name}"; choose a distinct slider name`,
      });
      return;
    }
    const existing = rig.constraints?.find((c) => c.type === 'slider' && c.animation === animName);
    if (existing !== undefined && typeof existing.name === 'string') {
      existing.bone = dialBone;
      existing.property = 'rotate';
      existing.from = -maxDeg;
      existing.to = 0;
      existing.scale = TURN_DIAL_SCALE;
      existing.max = maxDeg;
      existing.local = true;
      existing.additive = true;
      existing.mix = 1;
      return existing.name;
    } else {
      rig.constraints?.push({
        name,
        type: 'slider',
        animation: animName,
        bone: dialBone,
        property: 'rotate',
        from: -maxDeg,
        to: 0,
        scale: TURN_DIAL_SCALE,
        max: maxDeg,
        local: true,
        additive: true,
        mix: 1,
      });
      return name;
    }
  };

  const dials: GeneratedTurnDial[] = [];
  for (const axis of group.axes) {
    const { deform, animatedBones } = buildAxisAnim(axis.kind, axis.animName, axis.maxDeg);
    const slider = upsertSlider(axis.sliderName, axis.animName, axis.dialBone, axis.maxDeg);
    if (slider !== undefined) dials.push({
      slider, maxDeg: axis.maxDeg, scale: TURN_DIAL_SCALE, dialBone: axis.dialBone, deform, animatedBones,
      group: group.fieldPrefix === 'config.turn' ? 'head' : 'body',
    });
  }
  return dials;
}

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
