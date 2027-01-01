import { boundaryDepthSamplers } from './boundarydepth.ts';
import { computeWorldTransforms, setupToPaintingPoint } from './coords.ts';
import { extendDepthSilhouette, type PartDepthReference } from './depthsheets.ts';
import type { Problem } from './errors.ts';
import { pyRound } from './round.ts';
import type { TurnBandCover } from './turn-dials.ts';
import { levelToDepthZ, sampleUnitPartDepth, type Depth25DTurnOptions } from './turn-depth.ts';
import { surfaceSetupGraph, type Depth25DTurnRig } from './turn-setup.ts';
import type { Depth25DGroupSpec, TurnPart, TurnSurfaceSheet, TurnSurfaceSheets } from './turn-group-types.ts';

export function prepareTurnSurfaceDepths(
  opts: Depth25DTurnOptions,
  group: Depth25DGroupSpec,
  partMap: ReadonlyMap<string, TurnPart>,
  problems: Problem[],
) {
  const { roles } = group;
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
  const surfaceSheets = new Map<string, TurnSurfaceSheet>();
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
    const { depth } = rec;
    const ext = extendDepthSilhouette(scalar, art);
    const padX = Math.floor((ext.width - rec.w) / 2);
    const padY = Math.floor((ext.height - rec.h) / 2);
    const sampleExtAtCrop = (cx: number, cy: number): number => {
      const lx = Math.max(0, Math.min(ext.width - 1, Math.round(cx - rec.x + padX)));
      const ly = Math.max(0, Math.min(ext.height - 1, Math.round(cy - rec.y + padY)));
      return levelToDepthZ(ext.data[(ly * ext.width + lx) * 4], depth);
    };
    const eyeR = group.useEyeLandmarksForZRef ? opts.boneLandmarks.get('eye_r') : undefined;
    const eyeL = group.useEyeLandmarksForZRef ? opts.boneLandmarks.get('eye_l') : undefined;
    let zRef: number;
    if (eyeR !== undefined && eyeL !== undefined) {
      zRef = pyRound(0.5 * (sampleExtAtCrop(eyeR[0], eyeR[1]) + sampleExtAtCrop(eyeL[0], eyeL[1])), 4);
    } else {
      zRef = sampleUnitPartDepth(ext, art, rec.depth);
    }
    surfaceSheets.set(part, { rec: { ...rec, depth }, ext, zRef });
  }
  if (problems.length > startProblems) return undefined;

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
  if (problems.length > startProblems) return undefined;
  return { surfaceSheets, primarySurface, boundarySamples: boundary.samplers };
}

export function resolveTurnBandCoverDepths(
  rig: Depth25DTurnRig,
  opts: Depth25DTurnOptions,
  group: Depth25DGroupSpec,
  bandCovers: readonly TurnBandCover[],
  surfaceSheets: TurnSurfaceSheets,
  pivot: number,
  problems: Problem[],
): Map<string, Map<string, number>> {
  // Issue #1548: resolve declared band covers once per region, at the region bone's setup position,
  // on the cover's extended sheet, requiring full opacity (alpha 255) on the cover's art.
  const bandCoverDepthsByPart = new Map<string, Map<string, number>>();
  if (bandCovers.length === 0) return bandCoverDepthsByPart;
  const field = group.fieldPrefix === 'config.turn' ? 'head' : 'body';
  const setupForCover = surfaceSetupGraph(rig);
  const worldForCover = computeWorldTransforms(setupForCover.bones);
  for (const reg of bandCovers) {
    if (reg.field !== field) continue;
    const at = `config.meshes.${reg.part}.contour.regions[${reg.index}].cover`;
    const coverSheet = surfaceSheets.get(reg.cover);
    if (coverSheet === undefined || group.roles[reg.cover] !== 'surface') {
      problems.push({
        code: 'RIG_TURN_BAND_COVER_SUPPORT',
        object: at,
        detail: `region "${reg.name}" names cover "${reg.cover}" without a prepared surface depth sheet in the ${field} turn group`,
      });
      continue;
    }
    let pt: readonly [number, number] | undefined = opts.boneLandmarks.get(reg.bone);
    if (pt === undefined) {
      const frame = worldForCover.get(reg.bone);
      if (frame !== undefined) {
        const [cx, cy] = setupToPaintingPoint([frame.worldX, frame.worldY], reg.canvas, reg.canvas);
        pt = [pyRound(cx, 4), pyRound(cy, 4)];
      }
    }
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
  return bandCoverDepthsByPart;
}
