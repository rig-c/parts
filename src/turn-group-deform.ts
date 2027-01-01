import { computeWorldTransforms, setupToPaintingPoint, toBoneLocalVector, toWorld } from './coords.ts';
import { sampleDepthFloat } from './depthsheets.ts';
import type { Problem } from './errors.ts';
import { pyRound } from './round.ts';
import { levelToDepthZ, type Depth25DTurnOptions } from './turn-depth.ts';
import { BODY_REAR_SHIFT_BONE, BODYSHIFT_BONE, FACESHIFT_BONE, REAR_SHIFT_BONE } from './turn-model.ts';
import { surfaceSetupGraph, type Depth25DTurnRig } from './turn-setup.ts';
import type { Depth25DGroupSpec, TurnAxisKey, TurnAxisKind, TurnGroupDeform, TurnGroupDepths, TurnSurfaceMesh } from './turn-group-types.ts';

export function resolveTurnDeformMeshes(
  opts: Depth25DTurnOptions,
  depths: TurnGroupDepths,
  problems: Problem[],
): Map<string, TurnSurfaceMesh[]> {
  const meshesByPart = new Map<string, TurnSurfaceMesh[]>();
  const attachmentsBySlot = new Map<string, Set<string>>();
  for (const part of depths.surfaceSheets.keys()) {
    const meshes = opts.surfaceMeshes?.filter(m => m.part === part) ?? [];
    // Boundary projection uses the generated grid support only when no authored mesh supplies it.
    if (meshes.length === 0 && depths.boundarySamples.has(part)) {
      meshes.push(...(opts.neighbourMeshes?.filter(m => m.part === part && m.gridSamples !== undefined) ?? []));
    }
    meshesByPart.set(part, meshes);
    for (const mesh of meshes) {
      let attachments = attachmentsBySlot.get(mesh.slot);
      if (attachments === undefined) {
        attachments = new Set();
        attachmentsBySlot.set(mesh.slot, attachments);
      }
      const object = `turn mesh "${mesh.slot}/${mesh.attachment}"`;
      if (attachments.has(mesh.attachment)) {
        problems.push({
          code: 'RIG_TURN_SURFACE_MESH_ATTACHMENT',
          object,
          detail: `part "${part}" repeats a deform target; each slot and attachment pair requires one sampling mesh per turn group`,
        });
        continue;
      }
      attachments.add(mesh.attachment);
      // Each vertex and each influence consumes a fixed offset position in the deform timeline.
      for (let i = 0; i < mesh.weights.length; i++) {
        const row = mesh.weights[i];
        if (!Object.hasOwn(mesh.weights, i) || !Array.isArray(row)) {
          problems.push({
            code: 'RIG_TURN_SURFACE_MESH_BINDINGS',
            object: `${object} vertex ${i}`,
            detail: 'has no influence array; every sampled vertex requires a row of named bindings',
          });
          continue;
        }
        for (let j = 0; j < row.length; j++) {
          const influence = row[j];
          if (!Object.hasOwn(row, j) || influence === null || typeof influence !== 'object') {
            problems.push({
              code: 'RIG_TURN_SURFACE_MESH_BINDINGS',
              object: `${object} vertex ${i} influence ${j}`,
              detail: 'has no binding record; every influence position requires a named binding',
            });
          } else if (!Number.isFinite(influence.x) || !Number.isFinite(influence.y)) {
            problems.push({
              code: 'RIG_TURN_SURFACE_MESH_BINDINGS',
              object: `${object} vertex ${i} influence ${j}`,
              detail: `binds "${influence.bone}" at [${influence.x}, ${influence.y}]; finite local coordinates are required to sample its setup position`,
            });
          }
        }
      }
    }
  }
  return meshesByPart;
}

export function buildTurnSurfaceDeforms(
  rig: Depth25DTurnRig,
  group: Depth25DGroupSpec,
  kind: TurnAxisKind,
  keyList: readonly TurnAxisKey[],
  depths: TurnGroupDepths,
  meshesByPart: ReadonlyMap<string, readonly TurnSurfaceMesh[]>,
  problems: Problem[],
  startProblems: number,
): TurnGroupDeform[] {
  const { roles, counter } = group;
  const { surfaceSheets, boundarySamples, bandCoverDepths, pivot } = depths;
  const deform: TurnGroupDeform[] = [];
  for (const [part, { rec, ext, zRef }] of surfaceSheets) {
    const role = roles[part];
    const boundarySample = boundarySamples.get(part);
    const authored = meshesByPart.get(part) ?? [];
    if (boundarySample !== undefined && authored.length === 0) problems.push({ code: 'RIG_TURN_BOUNDARY_DEPTH', object: `${group.fieldPrefix}.boundaryDepths.${part}`, detail: 'has no resolved grid sampling topology; supply the generated grid support' });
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
        const coverDepths = bandCoverDepths.get(part);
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
  return deform;
}
