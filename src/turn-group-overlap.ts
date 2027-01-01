import { f32 } from '@rig-c/core/compile';
import { evaluateDeformTransform } from '@rig-c/core/deformgen';
import { computeWorldTransforms, toBoneLocalVector, toWorld } from './coords.ts';
import { sampleDepthFloat } from './depthsheets.ts';
import { PartsError, type Problem } from './errors.ts';
import { pyRound } from './round.ts';
import { levelToDepthZ, type Depth25DTurnOptions } from './turn-depth.ts';
import { surfaceSetupGraph, type Depth25DTurnRig } from './turn-setup.ts';
import { sampleTurnTriangleField, turnTriangleCoordinates } from './turnfield.ts';
import type { Depth25DGroupSpec, TurnAxisKey, TurnGroupDeform, TurnGroupMotion, TurnGroupTrack, TurnSurfaceSheets } from './turn-group-types.ts';

export function applyTurnOverlapFields(
  rig: Depth25DTurnRig,
  opts: Depth25DTurnOptions,
  group: Depth25DGroupSpec,
  motion: TurnGroupMotion,
  animName: string,
  keyList: readonly TurnAxisKey[],
  tracks: readonly TurnGroupTrack[],
  deform: TurnGroupDeform[],
  surfaceSheets: TurnSurfaceSheets,
  problems: Problem[],
): void {
  const { roles } = group;
  // Snapshot the emitted fields BEFORE any overlap target is rewritten.
  // Mixed targets never become another target's source by traversal order.
  const targets = opts.surfaceMeshes?.filter(m => m.overlapOwners !== undefined) ?? [];
  if (targets.length === 0) return;
  const setup = surfaceSetupGraph(rig), world = computeWorldTransforms(setup.bones);
  const parents = new Map(setup.bones.map(b => [b.name, b.parent]));
  const field = group.fieldPrefix === 'config.turn' ? 'head' : 'body';
  const supports = [...(opts.surfaceMeshes ?? []), ...(opts.neighbourMeshes ?? [])].filter(m =>
    roles[m.part] !== undefined && (m.groups === undefined || [...m.groups.values()].includes(field)),
  );
  const raw = deform.map(d => ({ ...d, keys: d.keys.map(k => ({ ...k, vertices: k.vertices?.slice() })) }));
  const points = (mesh: typeof supports[number]) => mesh.weights.map(row => {
    let x = 0, y = 0;
    for (const w of row) {
      const frame = world.get(setup.resolve(w.bone));
      if (frame === undefined) return [NaN, NaN];
      const [wx, wy] = toWorld(frame, w.x, w.y);
      x += wx * w.weight;
      y += wy * w.weight;
    }
    return [x, y];
  });
  for (const [ki, { deg }] of keyList.entries()) {
    if (deg === 0) continue;
    // All tracks this producer emits are local translations. Sum their
    // actual emitted world vectors along each binding's ancestor chain.
    const translations = new Map<string, [number, number]>();
    for (const track of tracks) {
      const names = track.bone === undefined ? motion.groups?.[track.group!] : [track.bone];
      if (names === undefined) {
        problems.push({
          code: 'RIG_TURN_SURFACE_OVERLAP_SUPPORT',
          object: `animation "${animName}"`,
          detail: `emitted group "${track.group}" has no resolved bones; an unresolved track is not a zero field`,
        });
        continue;
      }
      for (const bone of names) {
        const object = `animation "${animName}" bone "${bone}"`;
        const key = track.keys[ki], derived = key.derive;
        const depth = typeof derived?.depth === 'number' ? derived.depth : derived?.depth?.[bone];
        const stated = Array.isArray(key.v) ? key.v[0]
          : depth === undefined ? undefined : -(depth - (derived?.carried ?? 0)) * Math.sin(deg * Math.PI / 180);
        if (stated === undefined || !Number.isFinite(stated)) {
          problems.push({
            code: 'RIG_TURN_SURFACE_OVERLAP_SUPPORT', object,
            detail: 'has no finite emitted translation; unresolved depth is not replaced by zero',
          });
          continue;
        }
        const value = f32(stated);
        const parent = parents.get(bone), frame = parent === undefined ? undefined : world.get(setup.resolve(parent));
        if (parent !== undefined && frame === undefined) {
          problems.push({
            code: 'RIG_TURN_SURFACE_OVERLAP_SUPPORT', object,
            detail: `has no resolved parent frame "${parent}"; supply its setup transform`,
          });
          continue;
        }
        const isX = track.property === 'translatex';
        translations.set(bone, frame === undefined ? (isX ? [value, 0] : [0, value])
          : isX ? [frame.a * value, frame.c * value] : [frame.b * value, frame.d * value]);
      }
    }
    const carried = (bone: string): [number, number] => {
      let x = 0, y = 0;
      const seen = new Set<string>();
      for (let b: string | undefined = setup.resolve(bone); b !== undefined && !seen.has(b); b = parents.get(b)) {
        seen.add(b);
        const v = translations.get(b);
        if (v !== undefined) { x += v[0]; y += v[1]; }
      }
      return [x, y];
    };
    const snapshots = supports.map(mesh => {
      const positions = points(mesh);
      const key = raw.find(d => d.slot === mesh.slot && d.attachment === mesh.attachment)?.keys[ki];
      let generated: number[] | undefined;
      if (key?.transform !== undefined && mesh.gridSamples !== undefined) {
        const sheet = surfaceSheets.get(mesh.part);
        if (sheet !== undefined) {
          const depths = mesh.gridSamples.map(([x, y]) =>
            levelToDepthZ(sampleDepthFloat(sheet.ext, x - sheet.rec.x, y - sheet.rec.y), sheet.rec.depth));
          generated = evaluateDeformTransform(
            key.transform, positions.flat(), f32, `turn neighbour "${mesh.slot}/${mesh.attachment}"`, depths,
          ).offsets;
        }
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
    for (const mesh of targets) {
      const { overlapOwners } = mesh;
      if (overlapOwners === undefined) continue;
      const target = deform.find(d => d.slot === mesh.slot && d.attachment === mesh.attachment)?.keys[ki];
      if (target?.vertices === undefined) continue;
      let at = 0;
      const positions = points(mesh);
      for (const [vi, row] of mesh.weights.entries()) {
        const owner = overlapOwners[vi];
        if (owner === undefined) { at += 2 * row.length; continue; }
        const object = `surface mesh "${mesh.slot}/${mesh.attachment}" vertex ${vi}`;
        const encode = (v: readonly number[]) => row.flatMap(w => {
          if (w.weight === 0) return [0, 0];
          const local = toBoneLocalVector(world.get(setup.resolve(w.bone))!, v[0], v[1]);
          return local.map(n => pyRound(n, 6));
        });
        let values: number[] = Array<number>(2 * row.length).fill(0);
        if (owner.group === field) {
          const samples: Array<{ name: string; values: number[] }> = [];
          for (const name of owner.neighbours) {
            const candidates = snapshots.filter(s => s.mesh.part === name);
            const point = positions[vi];
            const covering = candidates.filter(s => turnTriangleCoordinates(s.points, s.triangles, point[0], point[1]) !== null);
            const chosen = covering.length === 0 ? candidates.slice(0, 1) : covering;
            if (chosen.length === 0) problems.push({
              code: 'RIG_TURN_SURFACE_OVERLAP_SUPPORT', object,
              detail: `selected neighbour "${name}" has no existing triangle field; supply actual setup support; target depth is not a fallback`,
            });
            for (const source of chosen) {
              try {
                samples.push({ name: source.label, values: encode(sampleTurnTriangleField(source, point, object)) });
              } catch (error) {
                if (error instanceof PartsError) problems.push(...error.problems);
                else throw error;
              }
            }
          }
          if (samples.length > 0) {
            values = samples[0].values;
            if (samples.some(s => s.values.some((v, i) => v !== values[i]))) problems.push({
              code: 'RIG_TURN_SURFACE_OVERLAP_DEPTH', object,
              detail: `neighbours ${samples.map(s => `"${s.name}"`).join(', ')} require incompatible emitted fields at this setup point; separate the conflicting support or supply coincident fields`,
            });
          }
        }
        target.vertices.splice(at, 2 * row.length, ...values);
        at += 2 * row.length;
      }
    }
  }
  for (let i = deform.length - 1; i >= 0; i--) {
    const entry = deform[i];
    if (targets.some(m => m.slot === entry.slot && m.attachment === entry.attachment) &&
        entry.keys.every(k => k.vertices === undefined || k.vertices.every(v => v === 0))) deform.splice(i, 1);
  }
}
