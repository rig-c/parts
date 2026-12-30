import { type BoneTransform, computeExactFrameTransforms, normaliseDegrees, toWorld } from './coords.ts';
import { type Problem, refuseIfAny } from './errors.ts';
import { type RigBone, type MeshAttachment, type RegionAttachment, type RigSpec } from './rig-model.ts';
import { OFFSET_PLACES, FLAT_PLACES, placed, HEAD_UP_BONE } from './rig-frames.ts';

/**
 * The JSON text of a rig output file. One space of indent, as the reference
 * wrote, and a closing newline; the key order is the order the objects were
 * built in, which `buildRig` fixes.
 */
export function rigJsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 1)}\n`;
}

/**
 * The rig as the reference wrote it: every bone unturned, so each local
 * offset is a plain difference of world positions. Each bone's `x, y`, each
 * weight's bind `x, y` and each region's `x, y` is carried out of its frame as
 * written (rigc's `toWorld`, `src/coords.ts`) and back in as a difference from
 * the frame's origin, at the reference's 3 places; `length` and `rotation` are
 * dropped, and so is `invariants.axes` (issue #239): it holds bones to a
 * line they lie along only when turned, which the flat form undoes, and the
 * reference declared none; and so is {@link HEAD_UP_BONE} (issue #250), a
 * slotless bone that carries only a direction, which the reference never
 * wrote. Everything else is copied.
 *
 * It exists so the reference's outputs stay an oracle: the chain suite and
 * `scripts/rig_oracle.ts` compare `flattenRig(built)` with the reference's
 * `rig.json`. It is the oriented emitter's inverse, and it lives beside it so
 * a change to one is read against the other.
 *
 * ⛔ The flat form cannot draw a turned image. A region whose `rotation` does
 * not cancel its bone's world rotation is refused by name
 * (`FLATTEN_REGION_UPRIGHT`) rather than flattened into an upright one the
 * oriented rig does not draw.
 *
 * A transform constraint that reads its source's **local** rotation and adds
 * it to its targets' local rotations (`localSource`, `localTarget`,
 * `additive`: the cloth recipe's swing, issue #364) reads the source's setup
 * rotation, which the flat form drops; spine-core takes the source's rotation
 * less the `rotate` property's `offset`, so the flat form's offset is the
 * offset less that setup rotation, and the targets turn by the same amount in
 * both forms (issue #372: copied as written, the swing turned every skirt tree
 * 90 degrees in the flat form of the `wind` example). Every other constraint
 * is copied as written.
 *
 * `sense` is the direction rotations are read in: 1, always, but for the
 * planted control that shows a flatten turning the wrong way is caught.
 */
export function flattenRig(rig: RigSpec, sense: 1 | -1 = 1): RigSpec {
  const problems: Problem[] = [];
  const undrawn = new Map<string, string>();
  for (const s of rig.stops ?? []) for (const l of s.links) undrawn.set(`${l}_d`, l);
  const realBone = (n: string): string => undrawn.get(n) ?? n;
  const read = rig.bones.map((b) => ({ ...b, ...(b.parent === undefined ? {} : { parent: realBone(b.parent) }), rotation: (b.rotation ?? 0) * sense }));
  const world = computeExactFrameTransforms(read);
  const turn = new Map<string, number>();
  // A bone with a declared inherit mode (issue #348) is read off rig-c's poser, which honours the mode; every other is the sum, as before.
  for (const b of rig.bones) {
    turn.set(
      b.name,
      b.inherit === undefined
        ? placed((b.parent === undefined ? 0 : (turn.get(realBone(b.parent)) as number)) + (b.rotation ?? 0), OFFSET_PLACES)
        : placed(normaliseDegrees((world.get(b.name) as BoneTransform).worldRotation), OFFSET_PLACES),
    );
  }
  const origin = (bone: string): BoneTransform => world.get(realBone(bone)) as BoneTransform;
  const out = (m: BoneTransform, x: number, y: number): [number, number] => {
    const [wx, wy] = toWorld(m, x, y);
    return [placed(wx - m.worldX, FLAT_PLACES), placed(wy - m.worldY, FLAT_PLACES)];
  };
  // The head's up-axis bone (issue #250) carries only a direction, which the flat form undoes; the reference wrote none.
  const bones: RigBone[] = rig.bones.filter((b) => b.name !== HEAD_UP_BONE).map((b) => {
    if (b.parent === undefined) return { name: b.name, x: b.x, y: b.y };
    const [x, y] = out(origin(b.parent), b.x, b.y);
    return { name: b.name, parent: b.parent, x, y, ...(b.inherit === undefined ? {} : { inherit: b.inherit }) };
  });
  const slotBone = new Map(rig.slots.map((s) => [s.name, s.bone]));
  const skin: RigSpec['skins']['default'] = {};
  for (const [slot, atts] of Object.entries(rig.skins.default)) {
    const bone = slotBone.get(slot) as string;
    const flat: Record<string, MeshAttachment | RegionAttachment> = {};
    for (const [name, att] of Object.entries(atts)) {
      if ('type' in att) {
        flat[name] = { ...att, weights: att.weights.map((v) => v.map((w) => {
          const [x, y] = out(origin(w.bone), w.x, w.y);
          return { bone: w.bone, x, y, weight: w.weight };
        })) };
        continue;
      }
      const left = normaliseDegrees((turn.get(realBone(bone)) as number) + (att.rotation ?? 0));
      if (Math.abs(left) > 1e-6) {
        problems.push({
          code: 'FLATTEN_REGION_UPRIGHT',
          object: `skins.default.${slot}.${name}`,
          detail: `rides "${bone}", turned ${turn.get(realBone(bone))} degrees, with rotation ${att.rotation ?? 'absent'}, so it is drawn turned ${placed(left, OFFSET_PLACES)} degrees; the flat form draws every region upright, so the region's rotation must cancel its bone's turn`,
        });
        continue;
      }
      const [x, y] = out(origin(bone), att.x, att.y);
      flat[name] = { image: att.image, x, y };
    }
    skin[slot] = flat;
  }
  refuseIfAny(problems);
  const flat: RigSpec = { ...rig, bones, skins: { default: skin } };
  if (rig.constraints !== undefined) {
    const setup = new Map(read.map((b) => [b.name, b.rotation]));
    flat.constraints = rig.constraints.map((c) => {
      const props = c.properties as Record<string, Record<string, unknown>> | undefined;
      const rotate = props?.rotate;
      const turned = typeof c.source === 'string' ? (setup.get(c.source) ?? 0) : 0;
      if (c.type !== 'transform' || c.localSource !== true || c.localTarget !== true || c.additive !== true || rotate === undefined || turned === 0) return c;
      const offset = typeof rotate.offset === 'number' ? rotate.offset : 0;
      return { ...c, properties: { ...props, rotate: { ...rotate, offset: placed(offset - turned, OFFSET_PLACES) } } };
    });
  }
  if (rig.stops !== undefined) {
    flat.stops = rig.stops.map((s) => ({ ...s, at: out(origin(s.against), s.at[0], s.at[1]) }));
  }
  if (rig.invariants?.axes !== undefined) {
    const { axes: _axes, ...rest } = rig.invariants;
    if (Object.keys(rest).length > 0) flat.invariants = rest;
    else delete flat.invariants;
  }
  return flat;
}
