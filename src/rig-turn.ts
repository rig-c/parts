import { type CharacterConfig, type ConfigConstraint, type ConfigStop } from './config.ts';
import { CONSTRAINT_FOLLOWS, stopForRig } from './config-constraints.ts';
import { RUNTIME_PI } from '@rig-c/core/core';
import { computeWorldTransforms, cropToSpineY, paintingToSetupPoint, setupToPaintingPoint, toBoneLocal } from './coords.ts';
import { PartsError } from './errors.ts';
import { type RigStop } from '@rig-c/core/rig';
import { f32 } from '@rig-c/core/compile';
import { bindWeightedVertices, buildGridMesh } from '@rig-c/core/mesh';
import { type PartsFile } from './parts.ts';
import { type Raster } from './raster/index.ts';
import { buildDepth25DTurn, type Depth25DTurnOptions } from './turn.ts';
import { PAD, type RigBone, type RigSpec, type DetachedRule, STILL_SUFFIX } from './rig-model.ts';

/**
 * `invariants.detached` for a config's constraints (issue #92): for each
 * constraint that follows a bone — an ik's `target`, a transform's `source`
 * — one rule per bone it drives, `{bone: <followed>, notUnder: <driven>}`,
 * in constraint order and then `bones` order, each pair once. rig-c's
 * `A25_DETACHED_BONE_PARENTAGE` fails a rule whose `bone` is a descendant of
 * its `notUnder` (rig-c 2.10.1, `src/assertions/bodies/a25.ts`):
 * measured on the rig fixture, a target declared detached and parented under
 * the link it drives fails the gate under both `--idle-keys` values, and the
 * same rig with nothing declared gates green with `A25` a SKIP. The loader
 * refuses that parentage first (`CONFIG_CONSTRAINT_TARGET_DETACHED`); the
 * declaration is what keeps it measured on the built rig, which a consumer
 * composes into a scene. Empty when no constraint follows a bone.
 */
export function detachedRules(constraints: readonly ConfigConstraint[]): DetachedRule[] {
  const out: DetachedRule[] = [];
  const seen = new Set<string>();
  constraints.forEach((c, i) => {
    const field = CONSTRAINT_FOLLOWS[c.type];
    if (field === undefined) return;
    const followed = c[field];
    const driven = c.bones;
    if (typeof followed !== 'string' || !Array.isArray(driven)) return;
    for (const b of driven) {
      if (typeof b !== 'string' || seen.has(`${followed}\u0000${b}`)) continue;
      seen.add(`${followed}\u0000${b}`);
      out.push({ bone: followed, notUnder: b, why: `rig-parts: "${followed}" is the ${field} of ${c.type} constraint "${c.name}" (config.constraints[${i}]), and "${b}" is a bone it drives; under it, driving it would move what it follows` });
    }
  });
  return out;
}
/**
 * Re-parent every bone that hangs from a stopped link onto that link's drawn
 * link `<link>_d`, move slots and mesh weights from a stopped link onto
 * `<link>_d`, and return `rig.json`'s `stops` array (issue #404). At the setup
 * pose `<link>_d` has the same world origin and rotation as `<link>`, so every
 * local offset and bind coordinate is unchanged.
 */
export function applyStops(
  stops: readonly ConfigStop[],
  chains: ReadonlyMap<string, readonly string[]>,
  bones: RigBone[],
  slots: RigSpec['slots'],
  skin: RigSpec['skins']['default'],
  alias?: (original: string, emitted: string) => void,
): RigStop[] {
  const out: RigStop[] = [];
  const drawn = new Map<string, string>();
  for (const s of stops) {
    const links = s.links ?? chains.get(s.chain) ?? [];
    for (const l of links) { drawn.set(l, `${l}_d`); alias?.(l, `${l}_d`); }
    out.push(stopForRig(s, links));
  }
  for (const b of bones) {
    const d = b.parent === undefined ? undefined : drawn.get(b.parent);
    if (d !== undefined) b.parent = d;
  }
  for (const s of slots) {
    const d = drawn.get(s.bone);
    if (d !== undefined) s.bone = d;
  }
  for (const atts of Object.values(skin)) {
    for (const att of Object.values(atts)) {
      if (!('type' in att) || att.weights === undefined) continue;
      for (const v of att.weights) {
        for (const w of v) {
          const d = drawn.get(w.bone);
          if (d !== undefined) w.bone = d;
        }
      }
    }
  }
  return out;
}
/** Final named bindings, including explicit islands; grid surfaces keep their Core path. */
export function turnSurfaceMeshes(
  cfg: CharacterConfig,
  rig: RigSpec,
  canvas: readonly [number, number],
  contourRegions?: ReadonlyMap<string, NonNullable<NonNullable<Depth25DTurnOptions['surfaceMeshes']>[number]['contourRegions']>>,
  contourBandVertices?: ReadonlyMap<string, ReadonlyArray<number | undefined>>,
) {
  const meshes = [];
  for (const part of Object.keys(cfg.meshes)) {
    const headRole = cfg.turn?.roles?.[part];
    if (headRole !== 'surface' && headRole !== 'counter' && cfg.turn?.body?.roles?.[part] !== 'surface') continue;
    let firstForPart = true;
    for (const slot of rig.slots) {
      if (slot.name !== part && !slot.name.startsWith(`${part}__island`)) continue;
      for (const [attachment, att] of Object.entries(rig.skins.default[slot.name] ?? {})) {
        if (!('type' in att) || att.weights === undefined || att.weights.length === 0) {
          throw new PartsError([{ code: 'RIG_TURN_SURFACE_MESH_BINDINGS', object: `surface mesh "${slot.name}/${attachment}"`, detail: 'requires an authored weighted mesh with named bindings; a region or unresolved generator cannot carry weighted depth offsets' }]);
        }
        if (attachment !== part && !slot.name.startsWith(`${part}__island`)) {
          throw new PartsError([{ code: 'RIG_TURN_SURFACE_MESH_ATTACHMENT', object: `surface mesh "${slot.name}/${attachment}"`, detail: `requires the base drawing "${part}"; alternate drawings need their own registered depth sampling frame` }]);
        }
        const regionsForPart = firstForPart ? contourRegions?.get(part) : undefined;
        const bandVertices = part === slot.name && part === attachment ? contourBandVertices?.get(part) : undefined;
        firstForPart = false;
        meshes.push({
          part,
          slot: slot.name,
          attachment,
          weights: att.weights,
          triangles: att.triangles,
          canvas,
          ...(regionsForPart === undefined ? {} : { contourRegions: regionsForPart }),
          ...(bandVertices === undefined ? {} : { contourBandVertices: bandVertices }),
        });
      }
    }
  }
  return meshes;
}

/** Actual shown support; Core's own grid topology is inspection metadata only. */
export function turnNeighbourMeshes(cfg: CharacterConfig, rig: RigSpec, parts: PartsFile, emittedImages: ReadonlyMap<string, Raster>, coverage = false) {
  const meshes: NonNullable<Parameters<typeof buildDepth25DTurn>[2]['neighbourMeshes']>[number][] = [];
  const canvas = parts.rig_size;
  const aliases = new Map<string, string>((rig.stops ?? []).flatMap(s => s.links.map(link => [`${link}_d`, link])));
  const world = computeWorldTransforms(rig.bones.map(b => b.parent === undefined ? b : { ...b, parent: aliases.get(b.parent) ?? b.parent }));
  for (const part of new Set([...Object.keys(cfg.turn?.roles ?? {}), ...Object.keys(cfg.turn?.body?.roles ?? {}), ...(coverage ? parts.parts.map(p => p.name) : [])])) {
    const headRole = cfg.turn?.roles?.[part];
    if (!coverage && cfg.meshes[part] !== undefined && (headRole === 'surface' || headRole === 'counter' || cfg.turn?.body?.roles?.[part] === 'surface')) continue;
    const record = parts.parts.find(p => p.name === part);
    if (record === undefined) continue;
    const split = cfg.regions[part] !== undefined && cfg.motion.blink?.still?.[part] !== undefined
      && [cfg.turn?.roles?.[part], cfg.turn?.body?.roles?.[part]].includes('unit');
    const splitSlots = [part, `${part}${STILL_SUFFIX}`];
    const failSupport = (name: string, detail: string): never => { throw new PartsError([{ code: 'RIG_TURN_SURFACE_OVERLAP_SUPPORT', object: `turn neighbour "${name}"`, detail }]); };
    if (split) for (const name of splitSlots) {
      const shown = rig.slots.find(slot => slot.name === name);
      if (shown === undefined) failSupport(name, 'has no emitted split slot; supply both lower and still slots from the region build');
      else if (shown.attachment !== null && rig.skins.default[name]?.[shown.attachment] === undefined) failSupport(`${name}/${shown.attachment}`, 'has no shown attachment in the default skin; supply the emitted split drawing');
    }
    for (const slot of rig.slots) {
      if (slot.name !== part && !slot.name.startsWith(`${part}__island`) && !(split && slot.name === splitSlots[1])) continue;
      for (const [attachment, att] of Object.entries(rig.skins.default[slot.name] ?? {})) {
        if (attachment !== slot.attachment) continue;
        if ('type' in att && att.weights !== undefined && att.weights.length > 0) { meshes.push({ part, slot: slot.name, attachment, weights: att.weights, triangles: att.triangles, canvas }); continue; }
        const frame = world.get(aliases.get(slot.bone) ?? slot.bone);
        if (frame === undefined) throw new PartsError([{ code: 'RIG_TURN_SURFACE_OVERLAP_SUPPORT', object: `turn neighbour "${slot.name}/${attachment}"`, detail: `has no resolved setup frame for "${slot.bone}"; supply the actual attachment frame` }]);
        if ('type' in att && att.generator?.kind === 'grid') {
          const gen = att.generator, cols = gen.cols, rows = gen.rows;
          const us = Array.from({ length: cols }, (_, i) => i / (cols - 1));
          const vs = Array.from({ length: rows }, (_, i) => i / (rows - 1));
          const geometry = buildGridMesh({ size: [att.width, att.height], us, vs });
          const place = (x: number, y: number): [number, number] => [frame.worldX + x - att.width / 2, frame.worldY + cropToSpineY(y, att.height) - att.height / 2];
          const bound = bindWeightedVertices(geometry, place, { anchor: { name: slot.bone, toBind: (x, y) => toBoneLocal(frame, x, y) }, controls: [] });
          meshes.push({ part, slot: slot.name, attachment, canvas, triangles: geometry.triangles,
            weights: bound.bindings.map(row => row.map(w => ({ bone: w.bone, x: f32(w.x), y: f32(w.y), weight: f32(w.weight) }))),
            gridSamples: geometry.points.map(([x, y]) => setupToPaintingPoint(place(x, y), canvas, canvas)),
          });
        } else if (!('type' in att) && split) {
          const image = emittedImages.get(att.image) ?? failSupport(`${slot.name}/${attachment}`, `has no emitted image "${att.image}"; supply the split region PNG to measure its support`);
          if (!Number.isFinite(att.x) || !Number.isFinite(att.y) || (att.rotation !== undefined && !Number.isFinite(att.rotation))
            || !Number.isSafeInteger(image.width) || !Number.isSafeInteger(image.height) || image.width <= 2 * PAD || image.height <= 2 * PAD) failSupport(`${slot.name}/${attachment}`, `has offsets (${att.x}, ${att.y}), rotation ${att.rotation ?? 0} and image ${image.width}x${image.height}; require finite offsets/rotation and positive integer source dimensions after padding ${PAD} on each side`);
          // Core stores the region offsets/angle as float32. Its region
          // rotation uses RUNTIME_PI, not the bone matrix's y-column angle.
          const angle = f32(att.rotation ?? 0) * RUNTIME_PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
          const x = f32(att.x), y = f32(att.y), halfWidth = image.width / 2 - PAD, halfHeight = image.height / 2 - PAD;
          // Transparent PAD belongs to neither piece's alpha support. Keeping
          // both padded rectangles would let the lower lend its field to the
          // upper rows (and vice versa) beside the cut. Source alpha still
          // decides ownership inside each piece's own emitted crop rectangle.
          const corners = [[-halfWidth, -halfHeight], [-halfWidth, halfHeight], [halfWidth, halfHeight], [halfWidth, -halfHeight]];
          meshes.push({ part, slot: slot.name, attachment, canvas, triangles: [0, 1, 2, 0, 2, 3],
            weights: corners.map(([px, py]) => [{ bone: slot.bone, x: px * cos + x - py * sin, y: py * cos + y + px * sin, weight: 1 }]),
          });
        } else if (!('type' in att)) {
          const points = [[record.x - PAD, record.y - PAD], [record.x - PAD, record.y + record.h + PAD], [record.x + record.w + PAD, record.y + record.h + PAD], [record.x + record.w + PAD, record.y - PAD]];
          meshes.push({ part, slot: slot.name, attachment, canvas, triangles: [0, 1, 2, 0, 2, 3], weights: points.map(p => { const q = paintingToSetupPoint(p, canvas, canvas), local = toBoneLocal(frame, q[0], q[1]); return [{ bone: slot.bone, x: f32(local[0]), y: f32(local[1]), weight: 1 }]; }) });
        } else throw new PartsError([{ code: 'RIG_TURN_SURFACE_OVERLAP_SUPPORT', object: `turn neighbour "${slot.name}/${attachment}"`, detail: 'has neither final weighted geometry nor a supported Core grid; supply actual setup support, not a source rectangle' }]);
      }
    }
  }
  return meshes;
}
