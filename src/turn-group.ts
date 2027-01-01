import type { Problem } from './errors.ts';
import { pyRound } from './round.ts';
import type { Depth25DTurnOptions } from './turn-depth.ts';
import type { GeneratedTurnDial, TurnBandCover } from './turn-dials.ts';
import { buildTurnAxisAnimation, scheduleTurnAxes, upsertTurnSlider } from './turn-group-animation.ts';
import { resolveTurnDeformMeshes } from './turn-group-deform.ts';
import { prepareTurnSurfaceDepths, resolveTurnBandCoverDepths } from './turn-group-depth.ts';
import type { Depth25DGroupSpec } from './turn-group-types.ts';
import { resolveTurnUnits } from './turn-group-units.ts';
import { TURN_DIAL_SCALE } from './turn-model.ts';
import type { Depth25DTurnRig } from './turn-setup.ts';

export function buildDepth25DTurnGroup(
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
  const partMap = new Map(opts.parts.map((p) => [p.name, p]));
  const startProblems = problems.length;
  const prepared = prepareTurnSurfaceDepths(opts, group, partMap, problems);
  if (prepared === undefined) return [];
  const { surfaceSheets, primarySurface, boundarySamples } = prepared;
  const pivot = pyRound(group.pivot, 4);
  const bandCoverDepths = resolveTurnBandCoverDepths(rig, opts, group, bandCovers, surfaceSheets, pivot, problems);
  if (problems.length > startProblems) return [];

  const units = resolveTurnUnits(rig, opts, group, partMap, primarySurface, pivot, problems);
  if (problems.length > startProblems) return [];

  const depths = { surfaceSheets, boundarySamples, bandCoverDepths, pivot };
  const meshesByPart = resolveTurnDeformMeshes(opts, depths, problems);
  const schedules = scheduleTurnAxes(group, problems);
  if (problems.length > startProblems) return [];

  const { unitBones } = units;
  if (unitBones.length > 0) {
    motion.groups ??= {};
    motion.groups[group.unitGroupName] = unitBones;
  }

  rig.constraints ??= [];
  const dials: GeneratedTurnDial[] = [];
  for (const schedule of schedules) {
    const { axis } = schedule;
    const { deform, animatedBones } = buildTurnAxisAnimation(
      rig, motion, opts, group, schedule, depths, meshesByPart, units, problems, startProblems,
    );
    const slider = upsertTurnSlider(rig, group, axis.sliderName, axis.animName, axis.dialBone, axis.maxDeg, problems);
    if (slider !== undefined) dials.push({
      slider, maxDeg: axis.maxDeg, scale: TURN_DIAL_SCALE, dialBone: axis.dialBone, deform, animatedBones,
      group: group.fieldPrefix === 'config.turn' ? 'head' : 'body',
    });
  }
  return dials;
}
