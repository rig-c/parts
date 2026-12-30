import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RIGC_MODEL_DOCUMENT } from '../../src/build.ts';
import { type BoneTransform, computeExactFrameTransforms, toWorld } from '../../src/coords.ts';
import { type RigSpec } from '../../src/rig.ts';
import type { GeometryBone, RigSuiteDependencies } from '../../selftest.ts';

interface SetupWorld {
  bones: Map<string, [number, number]>;
  /** Each mesh's skinned vertices, by slot. */
  vertices: Map<string, Array<[number, number]>>;
  /** Each region's centre and the angle it is drawn at (its bone's turn plus its own rotation, in (-180, 180]). */
  regions: Map<string, { at: [number, number]; turn: number }>;
}

/**
 * Where a rig spec puts everything at the setup pose, through rigc's own
 * frames (`src/coords.ts`): every bone origin, every weighted vertex (the
 * weighted sum of its influences carried out of their frames) and every
 * region's centre with the angle it is drawn at.
 */
export function setupWorld(rig: RigSpec, { wrapDegrees }: Pick<RigSuiteDependencies, 'wrapDegrees'>): SetupWorld {
  const world = computeExactFrameTransforms(rig.bones);
  const turn = new Map<string, number>();
  for (const b of rig.bones) turn.set(b.name, (b.parent === undefined ? 0 : (turn.get(b.parent) ?? 0)) + (b.rotation ?? 0));
  const at = (n: string): BoneTransform => world.get(n) as BoneTransform;
  const bones = new Map(rig.bones.map((b) => [b.name, [at(b.name).worldX, at(b.name).worldY] as [number, number]]));
  const slotBone = new Map(rig.slots.map((x) => [x.name, x.bone]));
  const vertices = new Map<string, Array<[number, number]>>();
  const regions = new Map<string, { at: [number, number]; turn: number }>();
  for (const [slot, atts] of Object.entries(rig.skins.default)) {
    for (const att of Object.values(atts)) {
      if ('type' in att) {
        vertices.set(
          slot,
          att.weights.map((v) =>
            v.reduce<[number, number]>(
              (acc, w) => {
                const [x, y] = toWorld(at(w.bone), w.x, w.y);
                return [acc[0] + w.weight * x, acc[1] + w.weight * y];
              },
              [0, 0],
            ),
          ),
        );
      } else {
        const bone = slotBone.get(slot) as string;
        regions.set(slot, { at: toWorld(at(bone), att.x, att.y), turn: wrapDegrees((turn.get(bone) ?? 0) + (att.rotation ?? 0)) });
      }
    }
  }
  return { bones, vertices, regions };
}

/** Everything one setup world puts more than `tol` from where the other does, by name, and the largest distance. */
export function worldGaps(
  a: SetupWorld,
  b: SetupWorld,
  tol: number,
  { wrapDegrees }: Pick<RigSuiteDependencies, 'wrapDegrees'>,
): { max: number; off: string[] } {
  const off: string[] = [];
  let max = 0;
  const gap = (name: string, p: readonly [number, number] | undefined, q: readonly [number, number] | undefined): void => {
    if (p === undefined || q === undefined) {
      off.push(`${name} absent on one side`);
      return;
    }
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    max = Math.max(max, d);
    if (d > tol) off.push(`${name} ${d.toFixed(4)} off`);
  };
  for (const [n, p] of a.bones) gap(`bone ${n}`, p, b.bones.get(n));
  for (const [slot, vs] of a.vertices) vs.forEach((p, i) => gap(`${slot} vertex ${i}`, p, b.vertices.get(slot)?.[i]));
  for (const [slot, r] of a.regions) {
    const o = b.regions.get(slot);
    gap(`region ${slot}`, r.at, o?.at);
    if (o !== undefined && Math.abs(wrapDegrees(r.turn - o.turn)) > 1e-6) off.push(`region ${slot} drawn at ${r.turn} degrees, the other at ${o.turn}`);
  }
  return { max, off };
}

/** The sorted bone names a part's attachment binds in rigc's compiled model document under `buildDir` (issue #536). */
export function modelBoundNames(buildDir: string, part: string): string[] | null {
  const path = join(buildDir, RIGC_MODEL_DOCUMENT);
  if (!existsSync(path)) return null;
  const model = JSON.parse(readFileSync(path, 'utf8')) as { skins: Array<{ name: string; attachments: Record<string, Record<string, { vertices?: { bindings?: Array<Array<{ bone: string }>> } }>> }> };
  const bindings = model.skins.find((s) => s.name === 'default')?.attachments[part]?.[part]?.vertices?.bindings;
  return bindings === undefined ? null : [...new Set(bindings.flatMap((v) => v.map((e) => e.bone)))].sort();
}

/** A bone's world rotation in degrees, `atan2(c, a)`. */
export function worldDeg(b: GeometryBone): number {
  return (Math.atan2(b.c, b.a) * 180) / Math.PI;
}

/** The largest per-frame |difference| between two bones' world rotations, in degrees, the shortest way round. */
export function turnGap(a: Array<Map<string, GeometryBone>>, boneA: string, b: Array<Map<string, GeometryBone>>, boneB: string): number {
  let worst = 0;
  a.forEach((fr, i) => {
    const d = worldDeg(fr.get(boneA) as GeometryBone) - worldDeg(b[i].get(boneB) as GeometryBone);
    worst = Math.max(worst, Math.abs(((((d + 180) % 360) + 360) % 360) - 180));
  });
  return worst;
}
