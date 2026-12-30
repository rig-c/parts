import { computeWorldTransforms, type BoneTransform } from './coords.ts';
import { coupleTurnBand, type TurnBandDial } from './turnband.ts';
import { type Depth25DTurnRig, surfaceSetupGraph } from './turn-setup.ts';
import { type TurnSpec } from './turn-model.ts';
import type { Depth25DTurnOptions } from './turn-depth.ts';

export type GeneratedTurnDial = TurnBandDial & { dialBone: string; animatedBones: readonly string[] };

/** All endpoint tuples, plus each endpoint pair with the third dial at neutral. */
export function turnDialCombinations(dials: readonly GeneratedTurnDial[]) {
  if (dials.length < 2) return [];
  const tuples = dials.reduce<Array<Array<{ slider: string; value: number }>>>(
    (combinations, { slider, maxDeg }) => combinations.flatMap(inputs =>
      [-maxDeg, 0, maxDeg].map(value => [...inputs, { slider, value }])),
    [[]],
  );
  return tuples.filter(inputs => inputs.filter(({ value }) => value !== 0).length >= 2).map(inputs => ({ inputs }));
}

export interface TurnBandCover {
  part: string;
  index: number;
  name: string;
  bone: string;
  cover: string;
  field: 'head' | 'body';
  canvas: readonly [number, number];
}

export function repairSharedTurnBands(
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
