/** Deterministic parts.json serialization, shared by in-memory and on-disk writers. */
import { orderedBaseAnchor } from './baseanchor.ts';
import { OCCLUDER_GROW_KEYS, OCCLUDER_GUARD_KEYS, OCCLUDER_PLATE_KEYS, orderedOwnership } from './parts-occluders.ts';
import { orderedProvenance } from './parts-provenance.ts';
import { CAP_KEYS, HOLE_KEYS, LIMB_KEY, LIMB_KEYS, RECOMPOSITE_KEYS, SINGLE_RUN_PAD_KEYS } from './parts-records.ts';
import { FRINGE_KEY, PART_KEYS, SCENE_KEYS } from './parts-schema.ts';
import { orderedSourceOverlap, orderedSourceVisibility } from './parts-source-states.ts';
import type { CapRecord, HybridBandRecord, LimbRecord, PartRecord, PartsFile, RecompositeRecord, SceneRecord, SingleRunPad } from './parts.ts';
import type { PixelProvenance } from './provenance.ts';
import { KEYPOINT_NAMES, type PosePoints } from './skeleton.ts';
import type { TakenLayerSource } from './takesource.ts';

/** The limb record with its keys in the fixed order, so two runs write the same bytes. */
function orderedLimb(l: LimbRecord): Record<string, unknown> {
  const cap = l.cap === undefined ? undefined : Object.fromEntries(CAP_KEYS.filter((k) => (l.cap as CapRecord)[k] !== undefined).map((k) => [k, (l.cap as CapRecord)[k]]));
  const band = (value: HybridBandRecord & { part?: string }): Record<string, unknown> => Object.fromEntries(
    (['part', 'upper', 'width', 'measured_width', 'radius', 'at', 'axis'] as const).filter((k) => value[k] !== undefined).map((k) => [k, value[k]]));
  const values = { ...l, cap, ...(l.hybrid === undefined ? {} : { hybrid: band(l.hybrid) }), ...(l.band === undefined ? {} : { band: band(l.band) }) };
  return Object.fromEntries(LIMB_KEYS.filter((k) => values[k] !== undefined).map((k) => [k, values[k]]));
}

function orderedTakenSource(source: TakenLayerSource): TakenLayerSource {
  const transport = source.transport;
  const split = source.split;
  return {
    run: source.run, tag: source.tag, run_dir: source.run_dir, st_input: source.st_input,
    prompt_id: source.prompt_id, seed: source.seed, support_px: source.support_px,
    checked_px: source.checked_px, differing_px: source.differing_px,
    ...(transport === undefined ? {} : { transport: {
      crop: transport.crop, donor_canvas: transport.donor_canvas,
      target_canvas: transport.target_canvas, scale: transport.scale,
      translate: transport.translate, filter: transport.filter,
      input_rgba_sha256: transport.input_rgba_sha256,
      before_rgba_sha256: transport.before_rgba_sha256,
      after_rgba_sha256: transport.after_rgba_sha256,
    } }),
    ...(split === undefined ? {} : { split: {
      occluder: split.occluder, image: split.image, sha256: split.sha256,
      covered_px: split.covered_px, visible_px: split.visible_px,
    } }),
  };
}

function serializePartList(parts: readonly PartRecord[]): Array<Record<string, unknown>> {
  return parts.map((p) =>
    Object.fromEntries(PART_KEYS.filter((k) => p[k] !== undefined).map((k) => [k, k === FRINGE_KEY ? (p.fringe_pushed_back ?? []).map((q) => ({ part: q.part, px: q.px })) : k === LIMB_KEY ? orderedLimb(p.limb as LimbRecord) : k === 'taken_layers' ? p.taken_layers?.map(orderedTakenSource) : k === 'provenance' ? orderedProvenance(p.provenance as PixelProvenance) : k === 'source_visibility' ? orderedSourceVisibility(p.source_visibility!) : k === 'source_overlaps' ? p.source_overlaps!.map(orderedSourceOverlap) : k === 'source_state_map' ? { image: p.source_state_map!.image, sha256: p.source_state_map!.sha256 } : p[k]])),
  );
}

function serializeRecomposite(r: RecompositeRecord): Record<string, unknown> {
  return {
    ...Object.fromEntries(RECOMPOSITE_KEYS.filter((k) => k !== 'holes').map((k) => [k, r[k]])),
    holes: r.holes.map((h) => ({ ...Object.fromEntries(HOLE_KEYS.filter((k) => k !== 'borders').map((k) => [k, h[k]])), borders: h.borders.map((b) => ({ part: b.part, px: b.px })) })),
  };
}

export function serializeParts(file: PartsFile): string {
  const ordered = {
    rig_size: file.rig_size,
    scale_rig_per_source: file.scale_rig_per_source,
    ...(file.painting_in_rig === undefined ? {} : { painting_in_rig: {
      path: file.painting_in_rig.path, sha256: file.painting_in_rig.sha256, resample: file.painting_in_rig.resample,
    } }),
    parts: serializePartList(file.parts),
    ...(file.assembly_config === undefined ? {} : { assembly_config: { sha256: file.assembly_config.sha256, fields: file.assembly_config.fields.map(({ name, sha256 }) => ({ name, sha256 })) } }),
    ...(file.replacement_record === undefined ? {} : { replacement_record: file.replacement_record }),
    ...(file.cut_ownership === undefined ? {} : { cut_ownership: orderedOwnership(file.cut_ownership) }),
    ...(file.motion_seams === undefined ? {} : { motion_seams: file.motion_seams.map(({ part, neighbour }) => ({ part, neighbour })) }),
    ghost_px: Object.fromEntries(Object.keys(file.ghost_px).sort().map((k) => [k, file.ghost_px[k]])),
    ...(file.recomposite === undefined ? {} : { recomposite: serializeRecomposite(file.recomposite) }),
    ...(file.scene === undefined ? {} : { scene: Object.fromEntries(SCENE_KEYS.map((k) => [k, (file.scene as SceneRecord)[k]])) }),
    ...(file.occluder_plates === undefined ? {} : { occluder_plates: file.occluder_plates.map((p) => Object.fromEntries(OCCLUDER_PLATE_KEYS.map((k) => [k, p[k]]))) }),
    ...(file.occluder_grow === undefined ? {} : { occluder_grow: file.occluder_grow.map((g) => Object.fromEntries(OCCLUDER_GROW_KEYS.map((k) => [k, g[k]]))) }),
    ...(file.occluder_guard === undefined ? {} : { occluder_guard: file.occluder_guard.map((g) => Object.fromEntries(OCCLUDER_GUARD_KEYS.map((k) => [k, g[k]]))) }),
    ...(file.single_run_pad === undefined ? {} : { single_run_pad: Object.fromEntries(SINGLE_RUN_PAD_KEYS.map((k) => [k, (file.single_run_pad as SingleRunPad)[k]])) }),
    ...(file.alternates === undefined
      ? {}
      : {
          alternates: file.alternates.map((a) => ({
            name: a.name,
            ...(a.base_anchor === undefined ? {} : { base_anchor: orderedBaseAnchor(a.base_anchor) }),
            ...(a.parts === undefined ? {} : { parts: a.parts }),
            ...(a.hides === undefined ? {} : { hides: a.hides }),
            ...(a.front === undefined ? {} : { front: a.front }),
            slots: a.slots,
            records: serializePartList(a.records),
            ...(a.cut_ownership === undefined ? {} : { cut_ownership: orderedOwnership(a.cut_ownership) }),
            ghost_px: Object.fromEntries(Object.keys(a.ghost_px).sort().map((k) => [k, a.ghost_px[k]])),
            recomposite: serializeRecomposite(a.recomposite),
            ...(a.scene === undefined ? {} : { scene: Object.fromEntries(SCENE_KEYS.map((k) => [k, (a.scene as SceneRecord)[k]])) }),
            ...(a.single_run_pad === undefined ? {} : { single_run_pad: Object.fromEntries(SINGLE_RUN_PAD_KEYS.map((k) => [k, (a.single_run_pad as SingleRunPad)[k]])) }),
            ...(a.skeleton === undefined ? {} : { skeleton: Object.fromEntries(KEYPOINT_NAMES.map((k) => [k, (a.skeleton as PosePoints)[k]])) }),
            ...(a.drawn === undefined ? {} : { drawn: a.drawn }),
            ...(a.focus === undefined ? {} : { focus: a.focus }),
            ...(a.focus_source_size === undefined ? {} : { focus_source_size: a.focus_source_size }),
            ...(a.tips_source_size === undefined ? {} : { tips_source_size: a.tips_source_size }),
            ...(a.tips === undefined ? {} : { tips: Object.fromEntries(Object.keys(a.tips).sort().map((bone) => [bone, (a.tips as Record<string, [number, number]>)[bone]])) }),
            ...(a.drawnLength === undefined ? {} : { drawnLength: a.drawnLength }),
            ...(a.registration === undefined ? {} : { registration: { offset: a.registration.offset, scale: a.registration.scale } }),
          })),
        }),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}
