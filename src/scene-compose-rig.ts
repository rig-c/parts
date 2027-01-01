import type { RigStop } from '@rig-c/core/rig';
import { CONSTRAINT_BONE_FIELDS } from './config-constraints.ts';
import { ROOT_BONE } from './config-model.ts';
import { cropToSpineY } from './coords.ts';
import type { RigSpec } from './rig.ts';
import { pyRound } from './round.ts';
import type { CharacterBuild } from './scene-character.ts';
import type { SceneFile, imageName, isRecord, plateImageName, prefixed } from './scene-input.ts';
import type { ComposedScene, PlateImage } from './scene.ts';
import type { rootShift, scaledBy, scaledConstraint, scaledStop, sliderInputIsLength } from './scene-transform.ts';
import type { ScenePlacementPivot } from './sceneclips.ts';

type Attachment = Record<string, unknown>;

interface SceneRigInput {
  scene: SceneFile;
  name: string;
  stage: RigSpec['skeleton'];
  ready: readonly CharacterBuild[];
  byId: ReadonlyMap<string, CharacterBuild>;
  pivots: ReadonlyMap<string, ScenePlacementPivot>;
  drawn: readonly string[];
  whys: readonly string[];
  plate: PlateImage | null;
  plateLayers: ReadonlyArray<PlateImage | null>;
}

interface SceneRigTransforms {
  PLATE: string;
  PLATE_IMAGE: string;
  OFFSET_PLACES: number;
  prefixed: typeof prefixed;
  boneName: typeof prefixed;
  imageName: typeof imageName;
  plateImageName: typeof plateImageName;
  isRecord: typeof isRecord;
  rootShift: typeof rootShift;
  scaledBy: typeof scaledBy;
  scaledConstraint: typeof scaledConstraint;
  scaledStop: typeof scaledStop;
  sliderInputIsLength: typeof sliderInputIsLength;
}

/** Assemble the validated rig, image list and character bindings in scene order. */
export function composeSceneRig(input: SceneRigInput, transforms: SceneRigTransforms): Pick<ComposedScene, 'rig' | 'images' | 'meshReport' | 'characterManifests'> {
  const { scene, name, stage, ready, byId, pivots, drawn, whys, plate, plateLayers } = input;
  const { PLATE, PLATE_IMAGE, OFFSET_PLACES, prefixed, boneName, imageName, plateImageName, isRecord,
    rootShift, scaledBy, scaledConstraint, scaledStop, sliderInputIsLength } = transforms;
  const { canvas } = scene;
  const layers = scene.plates ?? [];
  // A first-level bone's x or y plus its character's shift, at the places the rig stage writes an offset to
  // (OFFSET_PLACES); a shift of 0 leaves the number as written, so a character at its own stage moves no byte.
  const shifted = (v: number, d: number): number => {
    if (d === 0) return v;
    const r = pyRound(v + d, OFFSET_PLACES);
    return r === 0 ? 0 : r;
  };
  // A point of root's own frame at a character's scale s (issue #197): s * v + d, rounded once; at s 1 exactly shifted().
  const placed = (v: number, d: number, s: number): number => {
    if (s === 1) return shifted(v, d);
    const r = pyRound(s * v + d, OFFSET_PLACES);
    return r === 0 ? 0 : r;
  };
  const bones: RigSpec['bones'] = [{ name: ROOT_BONE, x: 0, y: 0 }];
  const slotDefs = new Map<string, RigSpec['slots'][number]>();
  const skin: Record<string, Record<string, Attachment>> = {};
  const images: Array<[string, Uint8Array]> = [];
  if (scene.plate !== null && plate !== null) {
    bones.push({ name: PLATE, parent: ROOT_BONE, x: 0, y: 0 });
    // The image's centre, canvas (W/2, H/2), in the plate bone's frame (the root's, unturned).
    skin[PLATE] = { [PLATE]: { image: PLATE_IMAGE, x: stage.x + canvas.width / 2, y: cropToSpineY(canvas.height / 2, canvas.height) } };
    images.push([PLATE_IMAGE, plate.bytes]);
  }
  layers.forEach((p, i) => {
    const img = plateLayers[i] as PlateImage;
    bones.push({ name: p.name, parent: ROOT_BONE, x: 0, y: 0 });
    skin[p.name] = { [p.name]: { image: plateImageName(i), x: stage.x + p.at[0] + img.width / 2, y: cropToSpineY(p.at[1] + img.height / 2, canvas.height) } };
    slotDefs.set(p.name, { name: p.name, bone: p.name, attachment: p.name });
    images.push([plateImageName(i), img.bytes]);
  });
  const constraints: Array<Record<string, unknown>> = [];
  const stops: RigStop[] = [];
  const detached: NonNullable<NonNullable<RigSpec['invariants']>['detached']> = [];
  const axes: NonNullable<NonNullable<RigSpec['invariants']>['axes']> = [];
  const combinations: NonNullable<NonNullable<RigSpec['invariants']>['deformSliderCombinations']> = [];
  const meshReports: Array<Record<string, unknown>> = [];
  let anyMeshReport = false;
  const characterManifests: ComposedScene['characterManifests'] = [];
  scene.characters.forEach((c) => {
    const b = byId.get(c.id) as CharacterBuild;
    const id = c.id;
    const s = c.scale;
    const [dx, dy] = rootShift(b.rig.skeleton, stage, c.offset, s);
    const pivot = pivots.get(id);
    const rootBinding = pivot?.rootBinding ?? ROOT_BONE;
    const mapBone = (bone: string): string => bone === ROOT_BONE ? rootBinding : boneName(id, bone);
    if (b.hasPartsDir) characterManifests.push({
      id,
      partsHome: b.dir,
      offset: [c.offset[0], c.offset[1]],
      scale: s,
      ...(b.forwardedExceptions === undefined ? {} : { forwardedExceptions: b.forwardedExceptions }),
    });
    if (b.meshReport !== undefined) {
      anyMeshReport = true;
      for (const row of b.meshReport) {
        meshReports.push({
          ...row,
          part: prefixed(id, String(row.part)),
          ...(Array.isArray(row.bones) ? { bones: row.bones.map(bn => typeof bn === 'string' ? mapBone(bn) : bn) } : {}),
          ...(Array.isArray(row.regions) ? { regions: row.regions.map(reg => isRecord(reg) && typeof reg.bone === 'string' ? { ...reg, bone: mapBone(reg.bone) } : reg) } : {}),
          ...(isRecord(row.reach) && typeof row.reach.nearest === 'string' ? { reach: { ...row.reach, nearest: mapBone(row.reach.nearest) } } : {}),
        });
      }
    }
    if (pivot !== undefined) {
      bones.push({ name: pivot.name, parent: ROOT_BONE, x: 0, y: 0 });
      if (pivot.rootBinding !== undefined) bones.push({ name: pivot.rootBinding, parent: pivot.name, x: 0, y: 0 });
    }
    // At a scale other than 1 every length the character carries is scaled (issue #197): each bone's x, y and length,
    // each region's x, y (and its drawn size, by scaleX/scaleY), each weight's bind x, y, the constraints' lengths
    // (scaledConstraint), each stop's at offset in against's local frame (scaledStop; issue #431) and the translate keys
    // (scaledTrack); what sits in root's own frame is then shifted.
    for (const bone of b.rig.bones) {
      if (bone.name === ROOT_BONE) continue;
      const first = bone.parent === ROOT_BONE;
      const sized = s === 1 ? {} : { x: scaledBy(bone.x, s), y: scaledBy(bone.y, s), ...(bone.length === undefined ? {} : { length: scaledBy(bone.length, s) }) };
      const parent = first ? pivot?.name ?? ROOT_BONE : bone.parent === undefined ? undefined : boneName(id, bone.parent);
      bones.push({ ...bone, name: boneName(id, bone.name), ...(parent === undefined ? {} : { parent }), ...sized, ...(first ? { x: placed(bone.x, dx, s), y: placed(bone.y, dy, s) } : {}) });
    }
    for (const slot of b.rig.slots) {
      const bone = slot.bone === ROOT_BONE ? rootBinding : boneName(id, slot.bone);
      slotDefs.set(prefixed(id, slot.name), { ...slot, name: prefixed(id, slot.name), bone, attachment: slot.attachment === null ? null : prefixed(id, slot.attachment) });
    }
    // Everything the character places in root's own frame moves with it: a region on a slot root carries, and a
    // weight bound to root. Every other offset is local to a bone the shift already moved.
    const slotBone = new Map(b.rig.slots.map((s) => [s.name, s.bone]));
    for (const [slot, atts] of Object.entries(b.rig.skins.default)) {
      const out: Record<string, Attachment> = {};
      const onRoot = slotBone.get(slot) === ROOT_BONE;
      for (const [name, att] of Object.entries(atts as unknown as Record<string, Attachment>)) {
        const a: Attachment = {
          ...att,
          ...(typeof att.path === 'string' ? { path: imageName(id, att.path) } : {}),
          image: imageName(id, att.image as string),
        };
        if (isRecord(att.generator) && isRecord(att.generator.depth)) {
          a.generator = { ...att.generator, depth: { ...att.generator.depth, image: imageName(id, att.generator.depth.image as string) } };
        }
        if (Array.isArray(att.weights)) {
          a.weights = (att.weights as Array<Array<Record<string, unknown>>>).map((v) =>
            v.map((w) =>
              w.bone === ROOT_BONE
                ? { ...w, bone: rootBinding, x: placed(w.x as number, dx, s), y: placed(w.y as number, dy, s) }
                : { ...w, bone: boneName(id, w.bone as string), ...(s === 1 ? {} : { x: scaledBy(w.x as number, s), y: scaledBy(w.y as number, s) }) },
            ),
          );
        } else if (onRoot) {
          a.x = placed(att.x as number, dx, s);
          a.y = placed(att.y as number, dy, s);
        } else if (s !== 1) {
          if (typeof att.x === 'number') a.x = scaledBy(att.x, s);
          if (typeof att.y === 'number') a.y = scaledBy(att.y, s);
        }
        // A region's drawn size: rigc reads its width and height off the PNG, so the scale rides on scaleX/scaleY, which
        // a build never writes (ATTACHMENT_KEYS); a mesh's width and height are its image's, nonessential, and stay.
        if (s !== 1 && !Array.isArray(att.weights)) {
          a.scaleX = s;
          a.scaleY = s;
        }
        out[prefixed(id, name)] = a;
      }
      skin[prefixed(id, slot)] = out;
    }
    for (const [file, bytes] of b.images) images.push([imageName(id, file), bytes]);
    for (const con of b.rig.constraints ?? []) {
      const type = con.type as keyof typeof CONSTRAINT_BONE_FIELDS;
      const out: Record<string, unknown> = { ...scaledConstraint(con as Record<string, unknown>, s), name: prefixed(id, String(con.name)) };
      for (const [field, arity] of CONSTRAINT_BONE_FIELDS[type] ?? []) {
        if (!(field in con)) continue;
        out[field] = arity === 'one' ? boneName(id, con[field] as string) : (con[field] as string[]).map((n) => boneName(id, n));
      }
      if (type === 'path' && typeof con.slot === 'string') out.slot = prefixed(id, con.slot);
      if (type === 'slider' && typeof con.animation === 'string') out.animation = con.animation === 'idle' ? 'idle' : prefixed(id, con.animation);
      constraints.push(out);
    }
    for (const st of b.rig.stops ?? []) {
      const scaled = scaledStop(st, s);
      stops.push({
        ...scaled,
        chain: prefixed(id, st.chain),
        links: st.links.map((l) => boneName(id, l)),
        against: boneName(id, st.against),
      });
    }
    for (const d of b.rig.invariants?.detached ?? []) detached.push({ ...d, bone: boneName(id, d.bone), notUnder: boneName(id, d.notUnder) });
    // An axis entry's name is unique within one rig, and two characters each carry a "face": the name is prefixed too.
    for (const ax of b.rig.invariants?.axes ?? []) axes.push({ name: prefixed(id, ax.name), through: [boneName(id, ax.through[0]), boneName(id, ax.through[1])], bones: ax.bones.map((n) => boneName(id, n)), tolerance: ax.tolerance });
    for (const { inputs } of b.rig.invariants?.deformSliderCombinations ?? []) {
      combinations.push({ inputs: inputs.map(({ slider, value }) => {
        const constraint = b.rig.constraints?.find(con => con.type === 'slider' && con.name === slider);
        return { slider: prefixed(id, slider), value: sliderInputIsLength(constraint) ? scaledBy(value, s) : value };
      }) });
    }
  });
  const slots: RigSpec['slots'] = [];
  if (scene.plate !== null && plate !== null) slots.push({ name: PLATE, bone: PLATE, attachment: PLATE });
  for (const s of drawn) slots.push(slotDefs.get(s) as RigSpec['slots'][number]);

  const rig: RigSpec = { spec: 'rigc-rig/1', name, images: 'images', skeleton: stage, bones, slots, skins: { default: skin as unknown as RigSpec['skins']['default'] } };
  if (constraints.length > 0) rig.constraints = constraints;
  if (stops.length > 0) rig.stops = stops;
  const invariants: NonNullable<RigSpec['invariants']> = {};
  if (whys.length === 1) invariants.idleDrivesMeshes = { why: whys[0] };
  if (detached.length > 0) invariants.detached = detached;
  if (axes.length > 0) invariants.axes = axes;
  const mayFold = ready.flatMap(b => (b.rig.invariants?.deformMayFold ?? []).map(e => ({ ...e, slot: prefixed(b.id, e.slot) })));
  if (mayFold.length > 0) invariants.deformMayFold = mayFold;
  if (combinations.length > 0) invariants.deformSliderCombinations = combinations;
  const meshCounts = (b: CharacterBuild): { meshSlots: number; meshTriangles: number } => {
    let meshSlots = 0, meshTriangles = 0;
    for (const atts of Object.values(b.rig.skins.default)) {
      let mesh = false;
      for (const att of Object.values(atts)) if ('type' in att && att.type === 'mesh') {
        mesh = true;
        const triangles = att.generator?.kind === 'grid' ? 2 * (att.generator.cols - 1) * (att.generator.rows - 1) : att.triangles.length / 3;
        meshTriangles = Math.max(meshTriangles, triangles);
      }
      if (mesh) meshSlots++;
    }
    return { meshSlots, meshTriangles };
  };
  for (const field of ['meshSlots', 'meshTriangles'] as const) if (ready.some(b => b.rig.invariants?.[field] !== undefined)) {
    const values = ready.map(b => b.rig.invariants?.[field] ?? meshCounts(b)[field]);
    invariants[field] = field === 'meshSlots' ? values.reduce((a, b) => a + b, 0) : Math.max(...values);
  }
  if (Object.keys(invariants).length > 0) rig.invariants = invariants;
  return { rig, images, characterManifests, ...(anyMeshReport ? { meshReport: meshReports } : {}) };
}
