import type { Problem } from './errors.ts';
import { pyRound } from './round.ts';
import type { Depth25DTurnOptions } from './turn-depth.ts';
import { buildTurnSurfaceDeforms } from './turn-group-deform.ts';
import { applyTurnOverlapFields } from './turn-group-overlap.ts';
import type {
  Depth25DGroupSpec, TurnAxis, TurnAxisKey, TurnGroupDepths, TurnGroupMotion, TurnGroupTrack, TurnGroupUnits, TurnSurfaceMesh,
} from './turn-group-types.ts';
import { TURN_DIAL_SCALE, turnSurfaceBone } from './turn-model.ts';
import type { Depth25DTurnRig } from './turn-setup.ts';

interface TurnAxisSchedule {
  axis: TurnAxis;
  duration: number;
  keyList: TurnAxisKey[];
}

export function scheduleTurnAxes(
  group: Depth25DGroupSpec,
  problems: Problem[],
): TurnAxisSchedule[] {
  const schedules: TurnAxisSchedule[] = [];
  for (const axis of group.axes) {
    const { animName, kind, maxDeg } = axis;
    const duration = pyRound(2 * maxDeg * TURN_DIAL_SCALE, 6);
    const step = maxDeg / 2;
    const angles = [-maxDeg, -step, 0, step, maxDeg];
    const keyList = angles.map(deg => ({
      t: pyRound((deg + maxDeg) * TURN_DIAL_SCALE, 6),
      deg: pyRound(deg, 6),
    }));
    // Core stores times as float32 and refuses repeated or non-finite key times.
    const storedTimes = keyList.map(key => Math.fround(key.t));
    if (storedTimes.some((t, i) => !Number.isFinite(t) || (i > 0 && t <= storedTimes[i - 1]))) {
      problems.push({
        code: 'RIG_TURN_DIAL_RANGE',
        object: `animation "${animName}"`,
        detail: `states a ${kind} band of ±${maxDeg} degrees, producing key times [${storedTimes.join(', ')}]; the five dial keys require finite, strictly increasing float32 times`,
      });
      continue;
    }
    schedules.push({ axis, duration, keyList });
  }
  return schedules;
}

export function buildTurnAxisAnimation(
  rig: Depth25DTurnRig,
  motion: TurnGroupMotion,
  opts: Depth25DTurnOptions,
  group: Depth25DGroupSpec,
  schedule: TurnAxisSchedule,
  depths: TurnGroupDepths,
  meshesByPart: ReadonlyMap<string, readonly TurnSurfaceMesh[]>,
  units: TurnGroupUnits,
  problems: Problem[],
  startProblems: number,
) {
  const { axis: { kind, animName }, duration, keyList } = schedule;
  const { pivot, surfaceSheets } = depths;
  const { unitBones, orderedUnitDepthMap } = units;
  const rearDepth = pyRound(-group.counter * pivot, 4);
  const hasRear = Object.values(group.roles).includes('rear');
  const prop = kind === 'yaw' ? 'translatex' : 'translatey';
  const tracks: TurnGroupTrack[] = [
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

  const deform = buildTurnSurfaceDeforms(
    rig, group, kind, keyList, depths, meshesByPart, problems, startProblems,
  );
  applyTurnOverlapFields(rig, opts, group, motion, animName, keyList, tracks, deform, surfaceSheets, problems);
  motion.animations[animName] = {
    duration,
    loop: false,
    tracks,
    ...(deform.length > 0 ? { deform } : {}),
  };
  const animatedBones = tracks.flatMap(track => track.bone === undefined ? motion.groups?.[track.group!] ?? [] : [track.bone]);
  return { deform, animatedBones };
}

export function upsertTurnSlider(
  rig: Depth25DTurnRig,
  group: Depth25DGroupSpec,
  name: string,
  animName: string,
  dialBone: string,
  maxDeg: number,
  problems: Problem[],
): string | undefined {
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
}
