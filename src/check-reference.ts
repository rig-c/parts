import type { AlternatePartsRecord, PartRecord, PartsFile } from './parts.ts';
import { type AnchorRegion, baseAnchorMoves } from './baseanchor.ts';
import { type Raster, newRaster } from './raster/types.ts';
import { type ReferencePlacement, partIslandSlots, resolvePlacedAlpha } from './check-pixels.ts';
import type { RigBone } from './rig.ts';
import { alphaComposite } from './raster/composite.ts';
import { cropToSpineY, toBoneLocal } from './coords.ts';
import { isRecord, setupWorld } from './check-motion.ts';

type ReferenceDependencies = {
  ARM_SPLIT_MIGRATION: typeof import('./rig.ts').ARM_SPLIT_MIGRATION;
  FRONT_SUFFIX: typeof import('./parts.ts').FRONT_SUFFIX;
  poseRigBonesForDrawn: typeof import('./rig.ts').poseRigBonesForDrawn;
  partImageReference: typeof import('./parts.ts').partImageReference;
  heatField: typeof import('./instruments.ts').heatField;
};

/** Bind cyclic stage dependencies only when the caller starts a reading. */
export function bindReference({ ARM_SPLIT_MIGRATION, FRONT_SUFFIX, heatField, partImageReference, poseRigBonesForDrawn }: ReferenceDependencies) {
  /**
   * The motion heat map: frame 0 as grey, blended 0.6 toward a red channel
   * holding each pixel's largest per-channel change from frame 0 across all
   * frames. The grey is PIL's `convert("L")` (`(19595 R + 38470 G + 7471 B +
   * 0x8000) >> 16`) and the blend is PIL's `Image.blend` (`in1 + alpha * (in2 -
   * in1)` with alpha as float32, fused, truncated) — the reference's two calls,
   * measured byte-exact against the reference's own heat maps (ORACLE_check.md).
   */
  function motionHeat(frames: readonly Raster[]): Raster {
    const f0 = frames[0];
    const n = f0.width * f0.height;
    const d = heatField(frames);
    const alpha = Math.fround(0.6);
    // One rounding, to float32, of the exact `in1 + alpha * (in2 - in1)`: the
    // build of Pillow 12.2.0 measured here contracts the expression to a fused
    // multiply-add. Rounding the product first (two roundings) disagreed with it
    // on 33 of 256 values of in1 at in2 = 0; this form agrees on all 65,536
    // (in1, in2) pairs. The product and sum are exact in float64, so one fround
    // IS the fused result.
    const blend = (a: number, b: number): number => Math.trunc(Math.fround(a + alpha * (b - a)));
    const out = newRaster(f0.width, f0.height);
    for (let p = 0; p < n; p++) {
      const l = (f0.data[p * 4] * 19595 + f0.data[p * 4 + 1] * 38470 + f0.data[p * 4 + 2] * 7471 + 0x8000) >>> 16;
      out.data[p * 4] = blend(l, d[p]);
      out.data[p * 4 + 1] = blend(l, 0);
      out.data[p * 4 + 2] = blend(l, 0);
      out.data[p * 4 + 3] = 255;
    }
    return out;
  }

  function basePlacements(parts: PartsFile, slotOrder?: readonly string[]): ReferencePlacement[] {
    return setPlacements(
      parts,
      {
        name: '',
        slots: {},
        records: [],
        ghost_px: {},
        recomposite: parts.recomposite ?? {
          mean_abs: 0,
          within_limit: 0,
          within_share: 1,
          error_limit: 0,
          error_px: 0,
          covered_alpha: 0,
          uncovered_error_px: 0,
          hole_count: 0,
          holes_listed: 0,
          holes: [],
        },
      },
      slotOrder,
    );
  }

  /**
   * The flat stack of parts over the background, in rig pixels: PIL's
   * `alpha_composite` of every part at its `x, y`, in parts.json order (with
   * multi-island explicit slots placed at their declared `slotOrder` positions
   * when `slotOrder` is supplied), over an opaque canvas of the render's own
   * background colour.
   */
  function flatComposite(parts: PartsFile, partsDir: string, background: readonly [number, number, number, number], slotOrder?: readonly string[]): Raster {
    const [W, H] = parts.rig_size;
    let canvas = newRaster(W, H);
    for (let i = 0; i < W * H; i++) canvas.data.set(background, i * 4);
    for (const p of resolvePlacedAlpha(basePlacements(parts, slotOrder), partsDir)) canvas = alphaComposite(canvas, p.image, p.x, p.y);
    return canvas;
  }

  /**
   * What an alternate set draws, in draw order (issues #454, #664): `parts.parts`
   * order, hidden slots skipped, covered slots drawn from `alt.records` at their
   * box, uncovered base slots at their base box. A part the set draws on its front
   * slot (`alt.front`) is drawn from its record although `alt.hides` names it (the
   * hide is its base slot's) — with `slotOrder`, the rig's final setup slot names,
   * right after the nearest part slot before `<part>_front` there; without it (or
   * with no such slot), in its own place, as the base slot would draw it. When
   * `slotOrder` names multi-island explicit slots (`<part>__island2..<part>__island<N>`),
   * each island's placement follows its declared slot position in `slotOrder`.
   */
  function setPlacements(parts: PartsFile, alt: AlternatePartsRecord, slotOrder?: readonly string[]): ReferencePlacement[] {
    const hides = new Set(alt.hides ?? []);
    const front = new Set(alt.front ?? []);
    const byName = new Map(alt.records.map((r) => [r.name, r]));
    const partNames = new Set(parts.parts.map((p) => p.name));
    // Each front part the slot order places -> the part it is drawn after.
    const after = new Map<string, string>();
    if (slotOrder !== undefined) {
      for (const p of front) {
        const at = slotOrder.indexOf(`${p}${FRONT_SUFFIX}`);
        for (let j = at - 1; j >= 0; j--) {
          if (partNames.has(slotOrder[j]) && !front.has(slotOrder[j])) {
            after.set(p, slotOrder[j]);
            break;
          }
        }
      }
    }
    const moved = [...after.keys()].sort((a, b) => (slotOrder as readonly string[]).indexOf(`${a}${FRONT_SUFFIX}`) - (slotOrder as readonly string[]).indexOf(`${b}${FRONT_SUFFIX}`));
    type PlacedIslandEntry = ReferencePlacement & { at: number };
    const inlineIslands = new Map<string, PlacedIslandEntry[]>();
    const beforeTarget = new Map<string | null, PlacedIslandEntry[]>();
    if (slotOrder !== undefined) {
      for (const p of parts.parts) {
        if (byName.has(p.name)) continue;
        const islandSlots = partIslandSlots(p.name, slotOrder);
        if (islandSlots.length <= 1) continue;
        const baseIdx = slotOrder.indexOf(p.name);
        for (let k = 1; k < islandSlots.length; k++) {
          const islSlot = islandSlots[k];
          if ((hides.has(p.name) && !front.has(p.name)) || hides.has(islSlot)) continue;
          const at = slotOrder.indexOf(islSlot);
          let reordered = at < baseIdx;
          if (!reordered) {
            for (let j = baseIdx + 1; j < at; j++) {
              if (partNames.has(slotOrder[j]) && !after.has(slotOrder[j])) {
                reordered = true;
                break;
              }
            }
          }
          const entry: PlacedIslandEntry = { name: islSlot, png: partImageReference(p).path, box: p, islandIndex: k, islandCount: islandSlots.length, at };
          if (!reordered) {
            const list = inlineIslands.get(p.name) ?? [];
            list.push(entry);
            inlineIslands.set(p.name, list);
          } else {
            let target: string | null = null;
            for (let j = at + 1; j < slotOrder.length; j++) {
              if (partNames.has(slotOrder[j]) && !after.has(slotOrder[j])) {
                target = slotOrder[j];
                break;
              }
            }
            const list = beforeTarget.get(target) ?? [];
            list.push(entry);
            beforeTarget.set(target, list);
          }
        }
      }
      for (const list of inlineIslands.values()) list.sort((a, b) => a.at - b.at);
      for (const list of beforeTarget.values()) list.sort((a, b) => a.at - b.at);
    }
    const out: ReferencePlacement[] = [];
    const pushIsland = ({ at: _at, ...pl }: PlacedIslandEntry): void => {
      out.push(pl);
    };
    const draw = (name: string, base: PartRecord): void => {
      if (hides.has(name) && !front.has(name)) return;
      const rec = byName.get(name);
      const islandSlots = rec === undefined ? partIslandSlots(name, slotOrder) : [name];
      if (islandSlots.length > 1) {
        out.push({ name, png: partImageReference(base).path, box: base, islandIndex: 0, islandCount: islandSlots.length });
        for (const isl of inlineIslands.get(name) ?? []) pushIsland(isl);
        return;
      }
      out.push({ name, png: rec === undefined ? partImageReference(base).path : partImageReference(rec, alt.name).path, box: rec ?? base });
    };
    const baseOf = new Map(parts.parts.map((p) => [p.name, p]));
    for (const p of parts.parts) {
      if (after.has(p.name)) continue;
      for (const isl of beforeTarget.get(p.name) ?? []) pushIsland(isl);
      draw(p.name, p);
      for (const m of moved) if (after.get(m) === p.name) draw(m, baseOf.get(m) as PartRecord);
    }
    for (const isl of beforeTarget.get(null) ?? []) pushIsland(isl);
    return out;
  }

  /**
   * Issue #671: why a set made before 1.37.0 can fail its seam after #490's arm
   * split. The set covers a side's sleeve (a part from `full:handwear-<s>`), and
   * the split made that side's `hand_<s>` / `drape_<s>` parts of their own, which
   * the set neither covers nor hides, so the base hand is drawn as well as the
   * hand inside the set's own sleeve art. Returns the hint for the set's seam
   * refusal, or null when nothing of the kind applies.
   */
  function armSplitSetHint(parts: PartsFile, alt: AlternatePartsRecord): string | null {
    const from = new Map(parts.parts.map((p) => [p.name, p.from]));
    const covered = new Set(Object.keys(alt.slots).map((n) => (n.endsWith(FRONT_SUFFIX) ? n.slice(0, -FRONT_SUFFIX.length) : n)));
    const hidden = new Set(alt.hides ?? []);
    const open: string[] = [];
    for (const side of ['r', 'l']) {
      if (![...covered].some((n) => from.get(n) === `full:handwear-${side}`)) continue;
      for (const p of parts.parts) {
        if ((p.from === `full:hand-${side}` || p.from === `full:drape-${side}`) && !covered.has(p.name) && !hidden.has(p.name)) open.push(p.name);
      }
    }
    if (open.length === 0) return null;
    return ` — the set covers a sleeve whose merged arm layer 1.37.0 split (issue #490), and it neither covers nor hides ${open.map((n) => `"${n}"`).join(', ')}, so the base draws ${open.length === 1 ? 'that part' : 'those parts'} beside the set's own art; a set made before 1.37.0 hides it: add ${open.map((n) => `"${n}"`).join(', ')} to the set's hides (see ${ARM_SPLIT_MIGRATION})`;
  }

  /** Expected placement from the authored rule and base, never the candidate alternate's offset. */
  function baseAnchoredReference(parts: PartsFile, alt: AlternatePartsRecord, rig: Record<string, unknown>, drawn?: Record<string, number>): AlternatePartsRecord {
    if (alt.base_anchor === undefined) return alt;
    const posed = setupWorld(stillRigForSet(rig, alt, drawn ?? alt.drawn));
    const slots = new Map((Array.isArray(rig.slots) ? rig.slots : []).filter(isRecord).map(s => [String(s.name), String(s.bone)]));
    const skins = isRecord(rig.skins) && isRecord(rig.skins.default) ? rig.skins.default : {};
    const source = new Map<string, AnchorRegion>(), base = new Map<string, AnchorRegion>();
    for (const record of alt.records) {
      const slot = (alt.front ?? []).includes(record.name) ? `${record.name}${FRONT_SUFFIX}` : record.name;
      const bone = slots.get(slot), frame = bone === undefined ? undefined : posed.get(bone);
      const list = skins[record.name], original = isRecord(list) ? list[record.name] : null;
      if (bone === undefined || frame === undefined) continue;
      const local = toBoneLocal(frame, record.x + record.w / 2 - parts.rig_size[0] / 2, cropToSpineY(record.y + record.h / 2, parts.rig_size[1]));
      source.set(record.name, { bone, x: local[0], y: local[1] });
      if (isRecord(original) && typeof original.x === 'number' && typeof original.y === 'number' && (original.type === undefined || original.type === 'region')) base.set(record.name, { bone, x: original.x, y: original.y });
    }
    const moves = baseAnchorMoves(alt.base_anchor, base, source, posed);
    return { ...alt, records: alt.records.map(record => {
      const move = moves.get(record.name);
      return move === undefined ? record : { ...record, x: record.x + move.world[0], y: record.y - move.world[1] };
    }) };
  }

  /**
   * The flat stack of parts for an alternate set (issue #454), in the order
   * {@link setPlacements} gives: with `slotOrder`, a front part (issue #664) is
   * stacked where its front slot draws it.
   */
  function flatCompositeForSet(parts: PartsFile, alt: AlternatePartsRecord, partsDir: string, background: readonly [number, number, number, number], slotOrder?: readonly string[]): Raster {
    const [W, H] = parts.rig_size;
    let canvas = newRaster(W, H);
    for (let i = 0; i < W * H; i++) canvas.data.set(background, i * 4);
    for (const p of resolvePlacedAlpha(setPlacements(parts, alt, slotOrder), partsDir)) canvas = alphaComposite(canvas, p.image, p.x, p.y);
    return canvas;
  }

  /**
   * The setup-pose rig spec with an alternate set applied (issues #454, #465):
   * hidden slots (and `<slot>_still` or `<slot>__island<k>` for any hidden or
   * covered slot) have no setup attachment, covered slots have `alt.slots[slot]`,
   * and when the set carries `drawn` bone rotations its bones are posed at those
   * world rotations so the throwaway still renders the alternate in the pose it
   * was painted in.
   */
  function stillRigForSet(
    rig: Record<string, unknown>,
    alt: AlternatePartsRecord,
    drawn: Readonly<Record<string, number>> | undefined = alt.drawn,
  ): Record<string, unknown> {
    const hides = new Set(alt.hides ?? []);
    const slots = (Array.isArray(rig.slots) ? rig.slots : []).map((s) => {
      if (!isRecord(s) || typeof s.name !== 'string') return s;
      const stillBase = s.name.endsWith('_still') ? s.name.slice(0, -'_still'.length) : null;
      const islandMatch = /^(.+)__island[2-9]\d*$/.exec(s.name);
      const islandBase = islandMatch !== null ? islandMatch[1] : null;
      if (
        hides.has(s.name) ||
        (stillBase !== null && (hides.has(stillBase) || Object.hasOwn(alt.slots, stillBase))) ||
        (islandBase !== null && (hides.has(islandBase) || Object.hasOwn(alt.slots, islandBase)))
      ) {
        return { ...s, attachment: null };
      }
      if (Object.hasOwn(alt.slots, s.name)) return { ...s, attachment: alt.slots[s.name] };
      return s;
    });
    if (drawn === undefined || Object.keys(drawn).length === 0) return { ...rig, slots };
    const rawBones = (Array.isArray(rig.bones) ? rig.bones : []).filter(isRecord).map((b) => ({
      name: String(b.name),
      ...(typeof b.parent === 'string' && b.parent !== '' ? { parent: b.parent } : {}),
      ...(typeof b.length === 'number' ? { length: b.length } : {}),
      ...(typeof b.rotation === 'number' ? { rotation: b.rotation } : {}),
      x: typeof b.x === 'number' ? b.x : 0,
      y: typeof b.y === 'number' ? b.y : 0,
      ...(typeof b.inherit === 'string' ? { inherit: b.inherit as RigBone['inherit'] } : {}),
    }));
    const stops = (Array.isArray(rig.stops) ? rig.stops : []).filter(isRecord).map((s) => ({
      links: Array.isArray(s.links) ? s.links.filter((l): l is string => typeof l === 'string') : [],
    }));
    const bones = poseRigBonesForDrawn(rawBones, drawn, stops);
    const out: Record<string, unknown> = { ...rig, bones, slots };
    if (isRecord(out.invariants)) {
      const { axes: _axes, ...rest } = out.invariants;
      if (Object.keys(rest).length > 0) out.invariants = rest;
      else delete out.invariants;
    }
    return out;
  }

  return {
    motionHeat, basePlacements, flatComposite, setPlacements, armSplitSetHint, baseAnchoredReference,
    flatCompositeForSet, stillRigForSet,
  };
}
