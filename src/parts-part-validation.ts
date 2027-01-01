/** Validate the base drawing records and references between them. */
import { checkPaintingExtensionCount, checkProvenance } from './parts-provenance.ts';
import { show, LIMB_KEY } from './parts-records.ts';
import { COUNT_KEYS, CUT_FROM_KEY, FRINGE_KEY, readFrom, VISIBILITY_KEYS } from './parts-schema.ts';
import { checkSourceOverlaps, checkSourceVisibility } from './parts-source-states.ts';
import { checkPartBox, checkPartSourceStateMap, type PartsFailure } from './parts-boundary.ts';

export function checkVisibilityFields(r: Record<string, unknown>, label: string, fail: PartsFailure): number {
  const held = VISIBILITY_KEYS.filter((k) => k in r);
  if (held.length > 0 && held.length < VISIBILITY_KEYS.length) {
    fail('PARTS_FIELD_PRESENT', `${label} fields ${VISIBILITY_KEYS.map((k) => `"${k}"`).join(', ')}`, `only ${held.join(', ')} present; all three (assemble writes them) or none (the reference's record) is required`);
  }
  return held.length;
}

export function checkBasePart(r: Record<string, unknown>, label: string, partNames: readonly unknown[], index: number,
    size: readonly number[] | null, visibilityFields: number, hasReplacement: boolean, fail: PartsFailure): void {
  const from = typeof r.from === 'string' ? readFrom(r.from) : null;
  if (from === null) fail('PARTS_FROM_KNOWN', `${label} field "from"`, `is ${show(r.from)}; "<full|head>:<v3 tag>", "<full|head>:author:<label>" for a layer the author made, or "painting:<the part's own name>" for a patch, is required`);
  else if (from.run === 'painting' && from.patch !== r.name) {
    fail('PARTS_FROM_KNOWN', `${label} field "from"`, `is ${show(r.from)}; a patch's provenance names the patch itself, so "painting:${String(r.name)}" is required`);
  }
  for (const k of COUNT_KEYS) {
    if (k in r && !(Number.isInteger(r[k]) && (r[k] as number) >= 0)) fail('PARTS_FIELD_TYPE', `${label} field "${k}"`, `is ${show(r[k])}; a non-negative integer is required`);
  }
  const count = (k: string): number | null => (Number.isInteger(r[k]) && (r[k] as number) >= 0 ? (r[k] as number) : null);
  const assemblyOpaque = count('assembly_opaque_px');
  if ('assembly_opaque_px' in r && (!hasReplacement || assemblyOpaque === null || !Number.isSafeInteger(assemblyOpaque) ||
      (typeof r.w === 'number' && typeof r.h === 'number' && assemblyOpaque > r.w * r.h))) {
    fail('PARTS_FIELD_TYPE', label + ' assembly_opaque_px', 'requires a replacement record and an original opaque count within the crop');
  }
  if ('provenance' in r) checkProvenance(r.provenance, assemblyOpaque ?? r.opaque_px, label + ' provenance', fail, 'depth' in r, { name: r.name, w: r.w, h: r.h });
  checkPaintingExtensionCount(r, label, fail);
  if ('source_visibility' in r) checkSourceVisibility(r.source_visibility, r.opaque_px, label, fail);
  if ('source_state_map' in r) checkPartSourceStateMap(r, label, fail);
  if ('source_overlaps' in r) checkSourceOverlaps(r.source_overlaps, r, partNames, index, label, fail);
  const [op, vis, occ, vnp] = ['opaque_px', 'visible_px', 'occluded_px', 'visible_not_projected_px'].map(count);
  if (visibilityFields === VISIBILITY_KEYS.length && op !== null && vis !== null && occ !== null && vnp !== null) {
    if (vis + occ !== op) fail('PARTS_COUNTS_ADD_UP', `${label}`, `visible_px ${vis} + occluded_px ${occ} = ${vis + occ}; opaque_px ${op} is required`);
    if (vnp > vis) fail('PARTS_COUNTS_ADD_UP', `${label}`, `visible_not_projected_px ${vnp} is above visible_px ${vis}; at most visible_px is required`);
  }
  if (from !== null && from.run === 'painting' && op !== null) {
    // A patch is 100 % source: every count is opaque_px or 0 (module doc).
    const whole = ['visible_px', 'projected_core_px', 'source_px_taken'].filter((k) => k in r && count(k) !== (k === 'visible_px' ? op : assemblyOpaque ?? op));
    const none = ['occluded_px', 'visible_not_projected_px', 'refused_drift_px', 'merged_px'].filter((k) => k in r && count(k) !== 0);
    if (whole.length > 0 || none.length > 0) {
      const said = [...whole.map((k) => `${k} ${show(r[k])} (${assemblyOpaque === null || k === 'visible_px' ? 'opaque_px' : 'assembly_opaque_px'} ${k === 'visible_px' ? op : assemblyOpaque ?? op} required)`), ...none.map((k) => `${k} ${show(r[k])} (0 required)`)].join(', ');
      fail('PARTS_COUNTS_ADD_UP', `${label}`, `is a painting patch (${String(r.from)}), which is 100 % source; ${said}`);
    }
  }
  if (FRINGE_KEY in r) {
    const list = r[FRINGE_KEY];
    const ok =
      Array.isArray(list) &&
      list.length > 0 &&
      list.every((q) => typeof q === 'object' && q !== null && !Array.isArray(q) && Object.keys(q).join(',') === 'part,px' && typeof q.part === 'string' && q.part !== r.name && Number.isInteger(q.px) && q.px > 0);
    if (!ok) fail('PARTS_FIELD_TYPE', `${label} field "${FRINGE_KEY}"`, `is ${show(list)}; a non-empty list of {"part": <another part's name>, "px": <a count above 0>} is required (the field is absent when no fringe was pushed back)`);
  }
  checkPartBox(r, label, size, fail);
}

export function checkPartRelationships(parts: readonly unknown[], fail: PartsFailure): void {
  const named = new Set(parts.map((p) => (typeof p === 'object' && p !== null ? (p as Record<string, unknown>).name : undefined)));
  parts.forEach((p) => {
    if (typeof p !== 'object' || p === null || !Array.isArray((p as Record<string, unknown>)[FRINGE_KEY])) return;
    const r = p as Record<string, unknown>;
    for (const q of r[FRINGE_KEY] as unknown[]) {
      const held = typeof q === 'object' && q !== null ? (q as Record<string, unknown>).part : undefined;
      if (typeof held === 'string' && !named.has(held)) fail('PARTS_FROM_KNOWN', `part "${String(r.name)}" field "${FRINGE_KEY}"`, `names "${held}", which is no part of this file; the part that holds a pushed-back pixel is one of its parts`);
    }
  });
  // A cut's piece (issue #230) names its base: a part of this file, with the
  // same "<run>:<tag>", that is not itself a piece (a cut of a cut has no
  // single plan part behind it; the config loader refuses one).
  const recs = parts.filter((p): p is Record<string, unknown> => typeof p === 'object' && p !== null && !Array.isArray(p));
  const byName = new Map<unknown, Record<string, unknown>>(recs.map((r) => [r.name, r]));
  // Issue #564: a plan part a limb took is not written itself; its segments are, each naming it (`limb.of`) with its layer.
  const limbOf = new Map<string, Record<string, unknown>>();
  for (const r of recs) {
    const l = r[LIMB_KEY];
    if (typeof l !== 'object' || l === null || Array.isArray(l)) continue;
    const of = (l as Record<string, unknown>).of;
    if (typeof of === 'string' && !limbOf.has(of)) limbOf.set(of, r);
  }
  for (const r of recs) {
    if (!(CUT_FROM_KEY in r)) continue;
    const object = `part "${String(r.name)}" field "${CUT_FROM_KEY}"`;
    const base = r[CUT_FROM_KEY];
    if (typeof base !== 'string' || base === '') {
      fail('PARTS_FIELD_TYPE', object, `is ${show(base)}; the name of the part the cut took it from is required (the field is absent on a part no cut made)`);
      continue;
    }
    const b = byName.get(base);
    const seg = b === undefined ? limbOf.get(base) : undefined;
    if (seg !== undefined) {
      if (seg.from !== r.from) fail('PARTS_CUT_FROM_KNOWN', object, `names "${base}", which limb segment "${String(seg.name)}" was cut from, with from ${show(seg.from)}; this piece's is ${show(r.from)}, and a piece shares its base's layer`);
    } else if (b === undefined) fail('PARTS_CUT_FROM_KNOWN', object, `names "${base}", which is no part of this file and no limb segment's "of"; the plan part the cut took this piece from is required`);
    else if (base === r.name) fail('PARTS_CUT_FROM_KNOWN', object, `names the piece itself; the plan part the cut took it from is required`);
    else if (CUT_FROM_KEY in b) fail('PARTS_CUT_FROM_KNOWN', object, `names "${base}", which is itself a piece (cut from ${show(b[CUT_FROM_KEY])}); a plan part is required, as a cut of a cut has no single layer behind it`);
    else if (b.from !== r.from) fail('PARTS_CUT_FROM_KNOWN', object, `names "${base}", whose from is ${show(b.from)}; this piece's is ${show(r.from)}, and a piece shares its base's layer`);
  }
}
